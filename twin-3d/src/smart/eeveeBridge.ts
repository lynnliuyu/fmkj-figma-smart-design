import { clamp } from '../core/geometryUtils';
import { applySecurityArmMode, applySmartScene, recomputeTelemetry } from './smartHomeEngine';
import type { CompiledFloorPlan } from '../core/types';
import type {
  AcDesignMode,
  AcMode,
  CommandRejectionInfo,
  LightingDesignMode,
  SecurityArmMode,
  SmartHomeState,
  SmartSceneId,
  SmartSecurityState,
} from './smartHomeTypes';

/** 标准化设备状态增量指令协议（供 Eevee / WebSocket / MQTT / Home Assistant 驱动 3D 数字孪生） */
export type EeveeDeviceCommand =
  | { type: 'scene'; sceneId: SmartSceneId }
  | { type: 'lighting_design'; mode: LightingDesignMode }
  | { type: 'ac_design'; mode: AcDesignMode }
  | { type: 'light'; id: string; on?: boolean; brightness?: number; kelvin?: number }
  | { type: 'light_strip'; id: string; on?: boolean; brightness?: number; kelvin?: number }
  | { type: 'baseboard'; on?: boolean; brightness?: number }
  | { type: 'curtain'; id: string; openPercent: number }
  | { type: 'ac'; id: string; on?: boolean; mode?: AcMode; targetTemp?: number }
  | { type: 'floor_heating'; id: string; on?: boolean; targetTemp?: number }
  | { type: 'floor_heating_all'; on: boolean; targetTemp?: number }
  | { type: 'floor_heating_xray'; visible: boolean }
  | { type: 'tv'; id: string; on: boolean }
  | { type: 'appliance'; id: string; on?: boolean; mode?: 'auto' | 'boost' | 'quiet' }
  | { type: 'security.arm'; armMode: SecurityArmMode }
  | { type: 'security.lock'; id: string; locked: boolean }
  | { type: 'security.contact'; id: string; open: boolean }
  | { type: 'security.camera'; id: string; on: boolean; motionDetected?: boolean }
  | { type: 'security.presence'; id: string; occupied: boolean }
  | { type: 'security.hazard'; id: string; triggered: boolean }
  | { type: 'garage_door'; id: string; openPercent: number }
  | { type: 'ev_charger'; id: string; charging: boolean; powerKw?: number; socPct?: number }
  | { type: 'vehicle.arrive'; id: string }
  | { type: 'vehicle.depart'; id: string }
  | { type: 'vehicle.precondition'; id: string; mode: 'off' | 'cooling' | 'heating'; targetTempC?: number };

const mapById = <T extends { id: string }>(list: T[], id: string, patch: (item: T) => T): T[] =>
  list.map((item) => (item.id === id ? patch(item) : item));

const patchSec = (state: SmartHomeState, patch: Partial<SmartSecurityState>): SmartHomeState =>
  recomputeTelemetry({ ...state, security: { ...state.security, ...patch } });

const clampTemp = (t: number): number => Math.round(clamp(t, 16, 30));

/** 引擎侧硬安全校验：远程备车座舱预温要求车库门逻辑开度与 3D 物理开度均严格为 0% */
export function evaluateVehiclePreconditionSafety(
  state: SmartHomeState,
  vehicleId: string,
  mode: 'off' | 'cooling' | 'heating',
  physicalDoorOpenPctByOpeningId?: ReadonlyMap<string, number>,
): { ok: true } | { ok: false; rejection: CommandRejectionInfo } {
  if (mode === 'off') return { ok: true };
  const targetVehicle = state.vehicles.find((v) => v.id === vehicleId || v.itemId === vehicleId);
  if (!targetVehicle) return { ok: true };

  const roomDoors = state.garageDoors.filter((gd) => gd.roomId === targetVehicle.roomId);
  let maxOpenPct = 0;
  for (const gd of roomDoors.length > 0 ? roomDoors : state.garageDoors) {
    const effectivePct = Math.max(
      clamp(gd.openPercent, 0, 100),
      clamp(physicalDoorOpenPctByOpeningId?.get(gd.openingId) ?? 0, 0, 100),
    );
    if (effectivePct > maxOpenPct) maxOpenPct = effectivePct;
  }

  if (maxOpenPct > 0.05) {
    const roundedPct = Number(maxOpenPct.toFixed(2));
    return {
      ok: false,
      rejection: {
        commandType: 'vehicle.precondition',
        entityId: targetVehicle.id,
        code: 'GARAGE_DOOR_OPEN',
        reason: `已拒绝座舱预温：车库门未关闭（当前开度 ${Math.round(roundedPct)}%），请先将车库门完全关闭至 0%`,
        doorOpenPercent: roundedPct,
        timestamp: Date.now(),
      },
    };
  }
  return { ok: true };
}

/** 纯函数状态归约器：将 Eevee 外部实时事件无副作用应用到 SmartHomeState */
export function applyEeveeCommand(
  state: SmartHomeState,
  cmd: EeveeDeviceCommand,
  compiled: CompiledFloorPlan,
): SmartHomeState {
  switch (cmd.type) {
    case 'scene':
      return applySmartScene(state, cmd.sceneId, compiled);
    case 'lighting_design':
      return recomputeTelemetry({
        ...state,
        lightingDesignMode: cmd.mode,
        lightStrips: state.lightStrips.map((s) =>
          cmd.mode === 'no_main_light' && s.zone === 'ceiling_cove' && !s.on
            ? { ...s, on: true, brightness: Math.max(s.brightness, 72) }
            : s,
        ),
      });
    case 'ac_design':
      return recomputeTelemetry({ ...state, acDesignMode: cmd.mode });
    case 'light':
      return recomputeTelemetry({
        ...state, activeScene: 'custom',
        lights: mapById(state.lights, cmd.id, (l) => ({ ...l, on: cmd.on ?? l.on, brightness: cmd.brightness ?? l.brightness, kelvin: cmd.kelvin ?? l.kelvin })),
      });
    case 'light_strip':
      return recomputeTelemetry({
        ...state, activeScene: 'custom',
        lightStrips: state.lightStrips.map((s) =>
          s.id === cmd.id || s.itemId === cmd.id || (s.eeveePointId && s.eeveePointId === cmd.id)
            ? { ...s, on: cmd.on ?? s.on, brightness: cmd.brightness ?? s.brightness, kelvin: cmd.kelvin ?? s.kelvin }
            : s,
        ),
      });
    case 'baseboard':
      return recomputeTelemetry({
        ...state, activeScene: 'custom',
        baseboardStrip: { ...state.baseboardStrip, on: cmd.on ?? state.baseboardStrip.on, brightness: cmd.brightness ?? state.baseboardStrip.brightness },
      });
    case 'curtain':
      return recomputeTelemetry({
        ...state, activeScene: 'custom',
        curtains: mapById(state.curtains, cmd.id, (c) => ({ ...c, openPercent: clamp(cmd.openPercent, 0, 100) })),
      });
    case 'ac':
      return recomputeTelemetry({
        ...state, activeScene: 'custom',
        acs: mapById(state.acs, cmd.id, (a) => ({ ...a, on: cmd.on ?? a.on, mode: cmd.mode ?? a.mode, targetTemp: cmd.targetTemp ?? a.targetTemp })),
      });
    case 'floor_heating':
      return recomputeTelemetry({
        ...state, activeScene: 'custom',
        floorHeating: mapById(state.floorHeating, cmd.id, (fh) => ({
          ...fh, on: cmd.on ?? fh.on, targetTemp: cmd.targetTemp !== undefined ? clampTemp(cmd.targetTemp) : fh.targetTemp,
        })),
      });
    case 'floor_heating_all':
      return recomputeTelemetry({
        ...state, activeScene: 'custom',
        floorHeating: state.floorHeating.map((fh) => ({
          ...fh, on: cmd.on, targetTemp: cmd.targetTemp !== undefined ? clampTemp(cmd.targetTemp) : fh.targetTemp,
        })),
      });
    case 'floor_heating_xray':
      return { ...state, floorHeatingPipeVisible: cmd.visible };
    case 'tv':
      return recomputeTelemetry({ ...state, activeScene: 'custom', tvs: mapById(state.tvs, cmd.id, (t) => ({ ...t, on: cmd.on })) });
    case 'appliance':
      return recomputeTelemetry({
        ...state, activeScene: 'custom',
        appliances: state.appliances.map((a) => {
          if (a.id !== cmd.id && a.itemId !== cmd.id) return a;
          const nextOn = cmd.on ?? a.on;
          const nextMode = cmd.mode ?? a.mode;
          return { ...a, on: nextOn, mode: nextMode, pm25: a.kind === 'air_purifier' ? (nextOn ? (nextMode === 'boost' ? 8 : 12) : 46) : a.pm25 };
        }),
      });
    case 'security.arm':
      return { ...applySecurityArmMode(state, cmd.armMode), activeScene: 'custom' };
    case 'security.lock': {
      const targetLock = state.security.locks.find((l) => l.id === cmd.id);
      const openingId = targetLock?.openingId;
      const entryRoomId = targetLock?.roomId;
      return recomputeTelemetry({
        ...state, activeScene: 'custom',
        lights: !cmd.locked && entryRoomId
          ? state.lights.map((l) => l.roomId === entryRoomId || l.roomId === 'entrance_art' ? { ...l, on: true, brightness: Math.max(l.brightness, 82), kelvin: 3000 } : l)
          : state.lights,
        lightStrips: !cmd.locked
          ? state.lightStrips.map((s) => s.zone === 'cabinet_under' || s.zone === 'ceiling_cove' ? { ...s, on: true, brightness: Math.max(s.brightness, 78) } : s)
          : state.lightStrips,
        security: {
          ...state.security,
          locks: mapById(state.security.locks, cmd.id, (l) => ({ ...l, locked: cmd.locked })),
          contacts: openingId ? state.security.contacts.map((c) => (c.openingId === openingId ? { ...c, open: !cmd.locked } : c)) : state.security.contacts,
        },
      });
    }
    case 'security.contact':
      return patchSec(state, { contacts: mapById(state.security.contacts, cmd.id, (c) => ({ ...c, open: cmd.open })) });
    case 'security.camera':
      return patchSec(state, { cameras: mapById(state.security.cameras, cmd.id, (cam) => ({ ...cam, on: cmd.on, motionDetected: cmd.motionDetected ?? cam.motionDetected })) });
    case 'security.presence':
      return patchSec(state, { presence: mapById(state.security.presence, cmd.id, (p) => ({ ...p, occupied: cmd.occupied })) });
    case 'security.hazard':
      return patchSec(state, { hazards: mapById(state.security.hazards, cmd.id, (h) => ({ ...h, triggered: cmd.triggered })) });
    case 'garage_door': {
      const clamped = clamp(Math.round(cmd.openPercent * 100) / 100, 0, 100);
      const targetDoor = state.garageDoors.find((gd) => gd.id === cmd.id || gd.openingId === cmd.id);
      const openingId = targetDoor?.openingId;
      const nextVehicles = targetDoor
        ? state.vehicles.map((v) => {
            if (v.roomId !== targetDoor.roomId) return v;
            if (clamped === 0) {
              if (v.presence === 'arriving') return { ...v, presence: 'parked_home' as const, headlightsOn: false };
              if (v.presence === 'departing') return { ...v, presence: 'away' as const, headlightsOn: false };
              return v;
            }
            return v.cabinPrecondition !== 'off' ? { ...v, cabinPrecondition: 'off' as const } : v;
          })
        : state.vehicles;
      return recomputeTelemetry({
        ...state, activeScene: 'custom',
        lastCommandRejection: clamped === 0 && state.lastCommandRejection?.code === 'GARAGE_DOOR_OPEN' ? null : state.lastCommandRejection,
        garageDoors: state.garageDoors.map((gd) => (gd.id === cmd.id || gd.openingId === cmd.id ? { ...gd, openPercent: clamped } : gd)),
        vehicles: nextVehicles,
        security: {
          ...state.security,
          contacts: openingId ? state.security.contacts.map((c) => (c.openingId === openingId ? { ...c, open: clamped > 2 } : c)) : state.security.contacts,
        },
      });
    }
    case 'ev_charger':
      return recomputeTelemetry({
        ...state, activeScene: 'custom',
        evChargers: state.evChargers.map((ch) =>
          ch.id !== cmd.id && ch.itemId !== cmd.id
            ? ch
            : {
                ...ch,
                connected: true,
                charging: cmd.charging,
                powerKw: cmd.charging ? Math.max(0, cmd.powerKw ?? ch.ratedKw ?? 11) : 0,
                socPct: cmd.socPct !== undefined ? Math.round(clamp(cmd.socPct, 0, 100)) : ch.socPct,
              },
        ),
      });
    case 'vehicle.arrive': {
      const targetVehicle = state.vehicles.find((v) => v.id === cmd.id || v.itemId === cmd.id);
      if (!targetVehicle) return state;
      const garageRoomId = targetVehicle.roomId;
      const roomTypeMap = new Map(compiled.spec.rooms.map((r) => [r.id, r.type]));
      const openDoors = new Set([
        ...state.garageDoors.filter((gd) => gd.roomId === garageRoomId).map((gd) => gd.openingId),
        ...compiled.spec.openings.filter((o) => o.type === 'interior_door' && o.id.toLowerCase().includes('garage')).map((o) => o.id),
      ]);
      return recomputeTelemetry({
        ...state, activeScene: 'custom',
        garageDoors: state.garageDoors.map((gd) => (gd.roomId === garageRoomId ? { ...gd, openPercent: 100 } : gd)),
        vehicles: mapById(state.vehicles, targetVehicle.id, (v) => ({ ...v, presence: 'arriving' as const, headlightsOn: true, cabinPrecondition: 'off' as const })),
        lights: state.lights.map((l) => {
          const rt = roomTypeMap.get(l.roomId);
          if (l.roomId === garageRoomId) return { ...l, on: true, brightness: Math.max(l.brightness, 82), kelvin: 3500 };
          if (rt === 'living' || rt === 'living_dining' || rt === 'dining' || rt === 'entry') return { ...l, on: true, brightness: Math.max(l.brightness, 75), kelvin: 3500 };
          return l;
        }),
        lightStrips: state.lightStrips.map((s) =>
          s.zone === 'ceiling_cove' || s.zone === 'cabinet_under' ? { ...s, on: true, brightness: Math.max(s.brightness, 76), kelvin: 3500 } : s,
        ),
        curtains: state.curtains.map((c) => {
          const rt = roomTypeMap.get(c.roomId);
          return rt === 'living' || rt === 'living_dining' || rt === 'dining' ? { ...c, openPercent: 100 } : c;
        }),
        acs: state.acs.map((a) => {
          const rt = roomTypeMap.get(a.roomId);
          return rt === 'living' || rt === 'living_dining' ? { ...a, on: true, mode: 'cool' as const, targetTemp: 24 } : a;
        }),
        security: {
          ...state.security,
          armMode: 'disarmed',
          locks: state.security.locks.map((lk) => ({ ...lk, locked: false })),
          contacts: state.security.contacts.map((c) => (openDoors.has(c.openingId) ? { ...c, open: true } : c)),
          cameras: state.security.cameras.map((cam) => ({ ...cam, on: false })),
        },
      });
    }
    case 'vehicle.depart': {
      const targetVehicle = state.vehicles.find((v) => v.id === cmd.id || v.itemId === cmd.id);
      if (!targetVehicle) return state;
      const garageRoomId = targetVehicle.roomId;
      const garageOpeningIds = new Set(state.garageDoors.filter((gd) => gd.roomId === garageRoomId).map((gd) => gd.openingId));
      return recomputeTelemetry({
        ...state, activeScene: 'custom',
        evChargers: state.evChargers.map((ch) => (ch.roomId === garageRoomId ? { ...ch, charging: false, powerKw: 0 } : ch)),
        garageDoors: state.garageDoors.map((gd) => (gd.roomId === garageRoomId ? { ...gd, openPercent: 100 } : gd)),
        vehicles: mapById(state.vehicles, targetVehicle.id, (v) => ({ ...v, presence: 'departing' as const, headlightsOn: true, cabinPrecondition: 'off' as const })),
        security: {
          ...state.security,
          contacts: state.security.contacts.map((c) => (garageOpeningIds.has(c.openingId) ? { ...c, open: true } : c)),
        },
      });
    }
    case 'vehicle.precondition': {
      const targetVehicle = state.vehicles.find((v) => v.id === cmd.id || v.itemId === cmd.id);
      if (!targetVehicle) return state;
      const safety = evaluateVehiclePreconditionSafety(state, targetVehicle.id, cmd.mode);
      if (!safety.ok) return { ...state, lastCommandRejection: safety.rejection };
      const nextTemp = cmd.targetTempC !== undefined ? clampTemp(cmd.targetTempC) : cmd.mode === 'cooling' ? 22 : 24;
      return recomputeTelemetry({
        ...state, activeScene: 'custom', lastCommandRejection: null,
        vehicles: mapById(state.vehicles, targetVehicle.id, (v) => ({
          ...v,
          presence: v.presence === 'arriving' ? ('parked_home' as const) : v.presence,
          cabinPrecondition: cmd.mode,
          targetCabinTempC: nextTemp,
          headlightsOn: cmd.mode !== 'off',
        })),
      });
    }
  }
}
