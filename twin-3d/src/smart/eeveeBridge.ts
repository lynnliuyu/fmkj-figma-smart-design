import { applySecurityArmMode, applySmartScene, recomputeTelemetry } from './smartHomeEngine';
import type { CompiledFloorPlan } from '../core/types';
import type {
  AcDesignMode,
  AcMode,
  LightingDesignMode,
  SecurityArmMode,
  SmartHomeState,
  SmartSceneId,
} from './smartHomeTypes';

/**
 * 预留给 Eevee 项目对接的标准化设备状态增量指令协议
 * 后续 Eevee 后端 / WebSocket / MQTT / Home Assistant 只需推送以下任意一条指令，即可实时驱动 3D 数字孪生状态与光效。
 */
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
  | { type: 'security.hazard'; id: string; triggered: boolean };

/** 纯函数状态归约器：将 Eevee 外部实时事件无副作用应用到 SmartHomeState */
export function applyEeveeCommand(
  state: SmartHomeState,
  cmd: EeveeDeviceCommand,
  compiled: CompiledFloorPlan
): SmartHomeState {
  switch (cmd.type) {
    case 'scene':
      return applySmartScene(state, cmd.sceneId, compiled);
    case 'lighting_design':
      return recomputeTelemetry({
        ...state,
        lightingDesignMode: cmd.mode,
        // 切换为无主灯方案时，若吊顶回型灯槽未开启则自动温和补足主氛围层，避免切换后空间发暗
        lightStrips: state.lightStrips.map((s) =>
          cmd.mode === 'no_main_light' && s.zone === 'ceiling_cove' && !s.on
            ? { ...s, on: true, brightness: Math.max(s.brightness, 72) }
            : s
        ),
      });
    case 'ac_design':
      return recomputeTelemetry({
        ...state,
        acDesignMode: cmd.mode,
      });
    case 'light':
      return recomputeTelemetry({
        ...state,
        activeScene: 'custom',
        lights: state.lights.map((l) =>
          l.id === cmd.id
            ? {
                ...l,
                on: cmd.on ?? l.on,
                brightness: cmd.brightness ?? l.brightness,
                kelvin: cmd.kelvin ?? l.kelvin,
              }
            : l
        ),
      });
    case 'light_strip':
      return recomputeTelemetry({
        ...state,
        activeScene: 'custom',
        lightStrips: state.lightStrips.map((s) =>
          s.id === cmd.id
            ? {
                ...s,
                on: cmd.on ?? s.on,
                brightness: cmd.brightness ?? s.brightness,
                kelvin: cmd.kelvin ?? s.kelvin,
              }
            : s
        ),
      });
    case 'baseboard':
      return recomputeTelemetry({
        ...state,
        activeScene: 'custom',
        baseboardStrip: {
          ...state.baseboardStrip,
          on: cmd.on ?? state.baseboardStrip.on,
          brightness: cmd.brightness ?? state.baseboardStrip.brightness,
        },
      });
    case 'curtain':
      return recomputeTelemetry({
        ...state,
        activeScene: 'custom',
        curtains: state.curtains.map((c) =>
          c.id === cmd.id ? { ...c, openPercent: Math.max(0, Math.min(100, cmd.openPercent)) } : c
        ),
      });
    case 'ac':
      return recomputeTelemetry({
        ...state,
        activeScene: 'custom',
        acs: state.acs.map((a) =>
          a.id === cmd.id
            ? {
                ...a,
                on: cmd.on ?? a.on,
                mode: cmd.mode ?? a.mode,
                targetTemp: cmd.targetTemp ?? a.targetTemp,
              }
            : a
        ),
      });
    case 'floor_heating':
      return recomputeTelemetry({
        ...state,
        activeScene: 'custom',
        floorHeating: state.floorHeating.map((fh) =>
          fh.id === cmd.id
            ? {
                ...fh,
                on: cmd.on ?? fh.on,
                targetTemp:
                  cmd.targetTemp !== undefined
                    ? Math.max(16, Math.min(30, Math.round(cmd.targetTemp)))
                    : fh.targetTemp,
              }
            : fh
        ),
      });
    case 'floor_heating_all':
      return recomputeTelemetry({
        ...state,
        activeScene: 'custom',
        floorHeating: state.floorHeating.map((fh) => ({
          ...fh,
          on: cmd.on,
          targetTemp:
            cmd.targetTemp !== undefined
              ? Math.max(16, Math.min(30, Math.round(cmd.targetTemp)))
              : fh.targetTemp,
        })),
      });
    case 'floor_heating_xray':
      return {
        ...state,
        floorHeatingPipeVisible: cmd.visible,
      };
    case 'tv':
      return recomputeTelemetry({
        ...state,
        activeScene: 'custom',
        tvs: state.tvs.map((t) => (t.id === cmd.id ? { ...t, on: cmd.on } : t)),
      });
    case 'appliance':
      return recomputeTelemetry({
        ...state,
        activeScene: 'custom',
        appliances: state.appliances.map((a) => {
          if (a.id !== cmd.id && a.itemId !== cmd.id) return a;
          const nextOn = cmd.on ?? a.on;
          const nextMode = cmd.mode ?? a.mode;
          return {
            ...a,
            on: nextOn,
            mode: nextMode,
            pm25:
              a.kind === 'air_purifier'
                ? nextOn
                  ? nextMode === 'boost'
                    ? 8
                    : 12
                  : 46
                : a.pm25,
          };
        }),
      });
    case 'security.arm':
      return applySecurityArmMode(state, cmd.armMode);
    case 'security.lock': {
      const targetLock = state.security.locks.find((l) => l.id === cmd.id);
      const openingId = targetLock?.openingId;
      const entryRoomId = targetLock?.roomId;
      // 开锁自动联动入户门扇开启 + 玄关迎宾灯亮起；上锁自动关门
      return recomputeTelemetry({
        ...state,
        activeScene: 'custom',
        lights:
          !cmd.locked && entryRoomId
            ? state.lights.map((l) =>
                l.roomId === entryRoomId || l.roomId === 'entrance_art'
                  ? { ...l, on: true, brightness: Math.max(l.brightness, 82), kelvin: 3000 }
                  : l
              )
            : state.lights,
        lightStrips: !cmd.locked
          ? state.lightStrips.map((s) =>
              s.zone === 'cabinet_under' || s.zone === 'ceiling_cove'
                ? { ...s, on: true, brightness: Math.max(s.brightness, 78) }
                : s
            )
          : state.lightStrips,
        security: {
          ...state.security,
          locks: state.security.locks.map((l) =>
            l.id === cmd.id ? { ...l, locked: cmd.locked } : l
          ),
          contacts: openingId
            ? state.security.contacts.map((c) =>
                c.openingId === openingId ? { ...c, open: !cmd.locked } : c
              )
            : state.security.contacts,
        },
      });
    }
    case 'security.contact':
      return recomputeTelemetry({
        ...state,
        security: {
          ...state.security,
          contacts: state.security.contacts.map((c) =>
            c.id === cmd.id ? { ...c, open: cmd.open } : c
          ),
        },
      });
    case 'security.camera':
      return recomputeTelemetry({
        ...state,
        security: {
          ...state.security,
          cameras: state.security.cameras.map((cam) =>
            cam.id === cmd.id
              ? { ...cam, on: cmd.on, motionDetected: cmd.motionDetected ?? cam.motionDetected }
              : cam
          ),
        },
      });
    case 'security.presence':
      return recomputeTelemetry({
        ...state,
        security: {
          ...state.security,
          presence: state.security.presence.map((p) =>
            p.id === cmd.id ? { ...p, occupied: cmd.occupied } : p
          ),
        },
      });
    case 'security.hazard':
      return recomputeTelemetry({
        ...state,
        security: {
          ...state.security,
          hazards: state.security.hazards.map((h) =>
            h.id === cmd.id ? { ...h, triggered: cmd.triggered } : h
          ),
        },
      });
  }
}
