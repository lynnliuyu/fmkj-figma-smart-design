import { clamp } from '../core/geometryUtils';
import { getOpeningDimensions, getWallGeometry } from '../core/placementSolver';
import { isGarageRoom, isSwimmingPoolRoom } from '../core/poolWaterBuilder';
import { groupLightStripItems } from '../eevee/polylineStripCompiler';
import { clipRayToWallsMm, prepareWallBoxes } from './visibilityGeometry';
import type { CompiledFloorPlan, RoomSpec, RoomType } from '../core/types';
import type {
  AcDesignMode, AcMode, DoorWindowSensorState, HazardSensorState, LightingDesignMode,
  PresenceSensorState, RoomEnvironmentTelemetry, SecurityArmMode, SecurityCameraState,
  SmartAcState, SmartApplianceKind, SmartApplianceState, SmartCurtainState, SmartEvChargerState,
  SmartFloorHeatingZoneState, SmartGarageDoorState, SmartHomeState, SmartLightState,
  SmartLightStripState, SmartLightStripZone, SmartLockState, SmartSceneId, SmartScenePresetMeta,
  SmartSecurityState, SmartTvState, SmartVehicleState,
} from './smartHomeTypes';

export const SMART_SCENE_PRESETS: SmartScenePresetMeta[] = [
  { id: 'home', nameZh: '回家', nameEn: 'HOME', description: '客餐厅暖光 + 暗藏灯带 + 舒适空调 + 居家安防' },
  { id: 'warm_vibe', nameZh: '暖居', nameEn: 'WARM', description: '2700K 全屋暖琥珀氛围：暗藏灯带全开 + 客餐主卧地暖采暖 + 轻掩窗帘' },
  { id: 'soft_glow', nameZh: '柔光', nameEn: 'SOFT', description: '3400K 画廊级奶白柔光：客餐卧书房均衡照度 + 吊顶/床头/柜底柔光带' },
  { id: 'cinema', nameZh: '影院', nameEn: 'CINEMA', description: '低亮暖色观影氛围光 + 电视屏高亮 + 窗帘合拢 + 暖色灯带与墙脚微光' },
  { id: 'bright', nameZh: '全亮', nameEn: 'BRIGHT', description: '全屋中性白光全开 + 窗帘全开' },
  { id: 'night', nameZh: '起夜', nameEn: 'NIGHT', description: '夜间布防 + 2700K 床头与展柜柔光引导 + 卫浴微光' },
  { id: 'away', nameZh: '离家布防', nameEn: 'AWAY', description: '关闭家电 + 门锁反锁 + 保留网络与摄像头开关状态' },
];

const STANDBY_WATTS = 42;
const NO_CURTAIN_ROOMS = new Set<RoomType>(['kitchen', 'bathroom', 'terrace', 'porch', 'laundry', 'utility', 'closet']);
const HEATED_ROOM_TYPES = new Set<RoomType>(['living', 'living_dining', 'dining', 'master_bedroom', 'bedroom', 'study']);
const CABINET_ACCENT_ASSETS = new Set(['sideboard', 'bookshelf', 'art_pedestal', 'kitchen_wall_cabinet', 'kitchen_tall_cabinet', 'kitchen_base_cabinet', 'entry_cabinet', 'mirror_cabinet']);
const BED_ASSETS = new Set(['bed_double', 'bed_single', 'bed_master_king', 'bed_guest_minimal']);

const APPLIANCE_CATALOG: Record<string, { kind: SmartApplianceKind; suffix: string; on: boolean; watts: number; pm25?: number }> = {
  air_purifier: { kind: 'air_purifier', suffix: '空气净化器', on: true, watts: 42, pm25: 12 },
  washer_dryer: { kind: 'washer_dryer', suffix: '洗烘一体机', on: false, watts: 480 },
  range_hood: { kind: 'range_hood', suffix: '智能油烟机', on: false, watts: 220 },
  fridge_double: { kind: 'fridge_double', suffix: '双开门冰箱', on: true, watts: 60 },
  shower_set: { kind: 'shower_set', suffix: '淋浴花洒', on: false, watts: 180 },
  toilet_standard: { kind: 'toilet_standard', suffix: '智能马桶', on: false, watts: 40 },
  wifi_ac_router: { kind: 'network_node', suffix: '网络节点', on: true, watts: 20 },
  wifi_ceiling_ap: { kind: 'network_node', suffix: '网络节点', on: true, watts: 12 },
  wifi_ap_panel: { kind: 'network_node', suffix: '网络节点', on: true, watts: 12 },
  smart_gateway: { kind: 'network_node', suffix: '网络节点', on: true, watts: 12 },
  network_panel: { kind: 'network_node', suffix: '网络节点', on: false, watts: 12 },
};

const SCENE_CURTAIN_PCT: Record<SmartSceneId, number> = { home: 68, warm_vibe: 20, soft_glow: 48, bright: 100, cinema: 0, night: 0, away: 0 };
const SCENE_STRIP_TABLE: Record<SmartSceneId, Partial<Record<SmartLightStripZone, [number, number]>> | 'all_bright' | 'off'> = {
  home: { ceiling_cove: [68, 2900], tv_backdrop: [78, 2700], bed_headboard: [68, 2700], cabinet_under: [76, 2850] },
  warm_vibe: { tv_backdrop: [94, 2700], ceiling_cove: [90, 2800], bed_headboard: [86, 2700], cabinet_under: [92, 2800] },
  soft_glow: { ceiling_cove: [92, 3400], bed_headboard: [84, 3200], cabinet_under: [90, 3400], tv_backdrop: [78, 3300] },
  cinema: { tv_backdrop: [88, 2700], ceiling_cove: [46, 2700], cabinet_under: [40, 2700], bed_headboard: [28, 2700] },
  bright: 'all_bright',
  night: { bed_headboard: [42, 2700], cabinet_under: [34, 2700] },
  away: 'off',
};

const isLiving = (rt?: RoomType): boolean => rt === 'living' || rt === 'living_dining';

export function computeFloorHeatingWaterTemp(on: boolean, targetTemp: number): number {
  return on ? Math.round(clamp(28 + (targetTemp - 16) * 1.45, 34, 48)) : 22;
}

export function recomputeTelemetry(state: SmartHomeState): SmartHomeState {
  let watts = STANDBY_WATTS;
  if (state.baseboardStrip.on) watts += Math.round((state.baseboardStrip.ratedWatts * state.baseboardStrip.brightness) / 100);
  for (const s of state.lightStrips) if (s.on) watts += Math.round((s.ratedWatts * s.brightness) / 100);
  for (const l of state.lights) if (l.on) watts += Math.round((l.ratedWatts * l.brightness) / 100);
  for (const ac of state.acs) {
    if (!ac.on) continue;
    const f = ac.mode === 'fan' ? 0.14 : ac.mode === 'heat' ? 1.12 : 0.92;
    watts += Math.round(ac.ratedWatts * f * clamp(1 + Math.abs(25 - ac.targetTemp) * 0.06, 0.55, 1.25));
  }
  const nextFloorHeating = state.floorHeating.map((fh) => {
    const waterTempC = computeFloorHeatingWaterTemp(fh.on, fh.targetTemp);
    if (fh.on) watts += Math.round(fh.ratedWatts * clamp(0.72 + (fh.targetTemp - 18) * 0.055, 0.5, 1.25));
    return waterTempC === fh.waterTempC ? fh : { ...fh, waterTempC };
  });
  for (const tv of state.tvs) if (tv.on) watts += tv.ratedWatts;
  for (const app of state.appliances) if (app.on) watts += app.ratedWatts * (app.mode === 'boost' ? 1.25 : app.mode === 'quiet' ? 0.55 : 0.85);
  for (const cam of state.security.cameras) if (cam.on) watts += 8;
  for (const ch of state.evChargers) if (ch.charging && ch.powerKw > 0) watts += Math.round(ch.powerKw * 1000);

  let activeAlert: SmartSecurityState['activeAlert'] = null;
  const triggeredHazard = state.security.hazards.find((h) => h.triggered);
  if (triggeredHazard) {
    activeAlert = { kind: triggeredHazard.kind, message: `${triggeredHazard.name} 检测到${triggeredHazard.kind === 'water_leak' ? '渗水' : '烟雾浓度'}异常！`, roomId: triggeredHazard.roomId };
  } else if (state.security.armMode !== 'disarmed') {
    const openContact = state.security.contacts.find((c) => c.open);
    if (openContact) activeAlert = { kind: 'intrusion', message: `布防警戒：${openContact.name} 异常开启！`, roomId: openContact.roomId };
  }

  const nextRooms: Record<string, RoomEnvironmentTelemetry> = {};
  for (const [roomId, env] of Object.entries(state.rooms)) {
    const ac = state.acs.find((a) => a.roomId === roomId);
    const fh = nextFloorHeating.find((f) => f.roomId === roomId);
    let tempC = 25.4, humidityPct = 52;
    if (ac?.on) {
      tempC = Number((ac.targetTemp + (ac.mode === 'cool' ? 0.4 : ac.mode === 'heat' ? -0.3 : 0.8)).toFixed(1));
      humidityPct = ac.mode === 'cool' ? 45 : ac.mode === 'heat' ? 39 : 50;
    } else if (fh?.on) {
      tempC = Number((fh.targetTemp - 0.2).toFixed(1));
      humidityPct = 44;
    } else if (state.lights.some((l) => l.roomId === roomId && l.on)) {
      tempC = 25.1; humidityPct = 50;
    }
    nextRooms[roomId] = { ...env, tempC, humidityPct };
  }

  const roundedWatts = Math.round(watts * 10) / 10;
  return {
    ...state, floorHeating: nextFloorHeating,
    security: { ...state.security, activeAlert }, rooms: nextRooms,
    totalPowerW: roundedWatts, todayEnergyKwh: Number((6.2 + Number(((roundedWatts / 1000) * 1.35).toFixed(1))).toFixed(1)),
  };
}

const defaultLightWatts = (room: RoomSpec) =>
  isLiving(room.type) ? 48 : room.type === 'dining' ? 36 : room.type === 'master_bedroom' || room.type === 'bedroom' ? 32 : room.type === 'study' ? 28 : 18;

function findNearestRoom(plan: CompiledFloorPlan, xMm: number, yMm: number): RoomSpec | undefined {
  let bestId: string | undefined, bestDist = Infinity;
  for (const rm of plan.roomMetrics) {
    const d = Math.hypot(rm.centroidMm[0] - xMm, rm.centroidMm[1] - yMm);
    if (d < bestDist) { bestDist = d; bestId = rm.id; }
  }
  return bestId ? plan.spec.rooms.find((r) => r.id === bestId) : undefined;
}

export function deriveSmartHomeState(
  compiled: CompiledFloorPlan, initialScene: SmartSceneId = 'home',
  initialLightingMode?: LightingDesignMode, initialAcMode?: AcDesignMode,
): SmartHomeState {
  const lights: SmartLightState[] = [], lightStrips: SmartLightStripState[] = [], curtains: SmartCurtainState[] = [];
  const acs: SmartAcState[] = [], floorHeating: SmartFloorHeatingZoneState[] = [], tvs: SmartTvState[] = [];
  const garageDoors: SmartGarageDoorState[] = [], evChargers: SmartEvChargerState[] = [], vehicles: SmartVehicleState[] = [];
  const locks: SmartLockState[] = [], contacts: DoorWindowSensorState[] = [], cameras: SecurityCameraState[] = [];
  const presence: PresenceSensorState[] = [], hazards: HazardSensorState[] = [], appliances: SmartApplianceState[] = [];
  const rooms: Record<string, RoomEnvironmentTelemetry> = {};

  const fallbackRoomId = compiled.spec.rooms[0]?.id ?? 'living_room';
  const roomMetricMap = new Map(compiled.roomMetrics.map((m) => [m.id, m]));

  compiled.spec.rooms.forEach((room, idx) => {
    rooms[room.id] = { roomId: room.id, roomName: room.name, tempC: Number((24.2 + (idx % 3) * 0.4).toFixed(1)), humidityPct: room.isWetArea ? 58 : 48 + (idx % 4), pm25: 11 + (idx % 5) };
    const existingFixture = compiled.resolvedItems.find((i) => i.spec.roomId === room.id && (i.asset.id === 'ceiling_light' || i.asset.id === 'pendant_light'));
    const isPool = isSwimmingPoolRoom(room);
    lights.push({
      id: `light_${room.id}`, roomId: room.id,
      name: existingFixture?.spec.label ?? (isPool ? `${room.name}水下氛围灯` : room.type === 'dining' ? `${room.name}主吊灯` : `${room.name}主灯`),
      on: false, brightness: 82, kelvin: isPool ? 4500 : 3200, ratedWatts: defaultLightWatts(room), itemId: existingFixture?.spec.id,
    });
    if (isLiving(room.type) || room.type === 'master_bedroom' || room.type === 'study') {
      presence.push({ id: `presence_${room.id}`, roomId: room.id, name: `${room.name}存在雷达`, occupied: isLiving(room.type) });
    }
    if (room.type === 'kitchen') {
      hazards.push(
        { id: `smoke_${room.id}`, roomId: room.id, name: `${room.name}烟雾哨兵`, kind: 'smoke', triggered: false },
        { id: `leak_${room.id}`, roomId: room.id, name: `${room.name}水槽水浸`, kind: 'water_leak', triggered: false },
      );
    } else if (room.type === 'bathroom' && hazards.filter((h) => h.kind === 'water_leak').length < 2) {
      hazards.push({ id: `leak_${room.id}`, roomId: room.id, name: `${room.name}地面水浸`, kind: 'water_leak', triggered: false });
    }
  });

  const isEeveeProject = compiled.spec.meta.id.startsWith('eevee_') || compiled.resolvedItems.some((i) => typeof i.spec.params?.eeveePointId === 'string');
  const roomTypeById = new Map(compiled.spec.rooms.map((r) => [r.id, r.type]));
  const explicitCameraItems = compiled.resolvedItems.filter((i) => i.asset.id === 'smart_camera' || i.spec.params?.eeveeDeviceType === 'camera');
  const hasExplicitEntryCamera = explicitCameraItems.some((i) => i.spec.id.startsWith('cam_entry') || (i.spec.roomId ? roomTypeById.get(i.spec.roomId) === 'entry' : false));
  const hasExplicitLivingCamera = explicitCameraItems.some((i) => i.spec.id === 'cam_living' || (i.spec.roomId ? isLiving(roomTypeById.get(i.spec.roomId)) : false));
  const preparedWallBoxes = prepareWallBoxes(compiled.spec.walls, compiled.standards);
  const wallMap = new Map(compiled.spec.walls.map((w) => [w.id, w]));
  const boundLockItemByOpeningId = new Map<string, (typeof compiled.resolvedItems)[number]>();
  for (const item of compiled.resolvedItems) {
    if (item.asset.id === 'smart_door_lock' && typeof item.spec.params?.eeveeBoundOpeningId === 'string') {
      const opId = item.spec.params.eeveeBoundOpeningId;
      if (opId && !boundLockItemByOpeningId.has(opId)) boundLockItemByOpeningId.set(opId, item);
    }
  }

  for (const opening of compiled.spec.openings) {
    const wall = wallMap.get(opening.wallId);
    if (!wall) continue;
    const wg = getWallGeometry(wall, compiled.standards);
    const ox = wall.start[0] + wg.tx * opening.offsetAlongWall, oy = wall.start[1] + wg.ty * opening.offsetAlongWall;
    const nearestRoom = findNearestRoom(compiled, ox, oy);
    const roomId = nearestRoom?.id ?? fallbackRoomId;

    if (opening.type === 'entry_door') {
      const boundItem = boundLockItemByOpeningId.get(opening.id);
      locks.push({
        id: `lock_${opening.id}`,
        roomId,
        openingId: opening.id,
        name: boundItem?.spec.label ?? '入户智能门锁',
        locked: true,
        batteryPct: 92,
        ...(boundItem ? { itemId: boundItem.spec.id } : {}),
      });
      contacts.push({ id: `contact_${opening.id}`, roomId, openingId: opening.id, name: '入户门磁', kind: 'door', open: false });
      if (!isEeveeProject && !hasExplicitEntryCamera) {
        const dx = compiled.boundsMm.centerX - ox, dy = compiled.boundsMm.centerY - oy, inv = 1 / (Math.hypot(dx, dy) || 1);
        cameras.push({ id: `cam_entry_${opening.id}`, roomId, name: '玄关看护云台', on: true, positionMm: [ox + dx * inv * 420, oy + dy * inv * 420], facingDeg: (Math.atan2(dx, dy) * 180) / Math.PI, fovDeg: 68, rangeMm: 2700, motionDetected: false });
      }
    } else if (opening.type === 'garage_door') {
      const gr = compiled.spec.rooms.find(isGarageRoom) ?? nearestRoom;
      const gRoomId = gr?.id ?? roomId, gName = gr?.name ?? '车库';
      garageDoors.push({ id: `garage_door_${opening.id}`, openingId: opening.id, roomId: gRoomId, name: `${gName}电动卷帘门`, openPercent: 0 });
      contacts.push({ id: `contact_${opening.id}`, roomId: gRoomId, openingId: opening.id, name: `${gName}卷帘门磁`, kind: 'door', open: false });
    } else if (opening.type === 'interior_door') {
      contacts.push({ id: `contact_${opening.id}`, roomId, openingId: opening.id, name: `${nearestRoom?.name ?? '室内'}房门`, kind: 'door', open: false });
    } else if (opening.type === 'floor_window' || opening.type === 'bay_window' || opening.type === 'standard_window') {
      if (opening.type === 'standard_window' && getOpeningDimensions(opening, compiled.standards).width < 1300) continue;
      if (!nearestRoom || isGarageRoom(nearestRoom) || isSwimmingPoolRoom(nearestRoom) || NO_CURTAIN_ROOMS.has(nearestRoom.type)) continue;
      curtains.push({ id: `curtain_${opening.id}`, roomId: nearestRoom.id, openingId: opening.id, name: `${nearestRoom.name}窗帘`, openPercent: 40 });
      contacts.push({ id: `contact_${opening.id}`, roomId: nearestRoom.id, openingId: opening.id, name: `${nearestRoom.name}窗磁`, kind: 'window', open: false });
    }
  }

  const acRoomSet = new Set<string>();
  const fallbackGarageRoom = compiled.spec.rooms.find(isGarageRoom);

  for (const item of compiled.resolvedItems) {
    const aid = item.asset.id;
    if (aid === 'smart_door_lock') {
      const boundOpeningId = typeof item.spec.params?.eeveeBoundOpeningId === 'string' ? item.spec.params.eeveeBoundOpeningId : '';
      const alreadyExists = boundOpeningId
        ? locks.some((l) => l.openingId === boundOpeningId)
        : locks.some((l) => l.itemId === item.spec.id);
      if (!alreadyExists) {
        const lockRoomId = item.spec.roomId ?? fallbackRoomId;
        const lockId = typeof item.spec.params?.eeveeBoundLockId === 'string' && item.spec.params.eeveeBoundLockId
          ? item.spec.params.eeveeBoundLockId
          : boundOpeningId ? `lock_${boundOpeningId}` : `lock_${item.spec.id}`;
        locks.push({
          id: lockId,
          roomId: lockRoomId,
          openingId: boundOpeningId,
          name: item.spec.label ?? `${roomMetricMap.get(lockRoomId)?.name ?? '室内'}智能门锁`,
          locked: true,
          batteryPct: 92,
          itemId: item.spec.id,
        });
      }
    }
    if (aid === 'smart_camera' || item.spec.params?.eeveeDeviceType === 'camera') {
      const originMm: [number, number] = [item.xMm, item.yMm];
      const roomId = item.spec.roomId ?? fallbackRoomId;
      const rm = roomMetricMap.get(roomId);
      const rawAngle = item.spec.params?.eeveeAngleRad;
      const fovDeg = typeof item.spec.params?.eeveeCoverageAngleDeg === 'number' && item.spec.params.eeveeCoverageAngleDeg >= 10 ? item.spec.params.eeveeCoverageAngleDeg : 84;
      const rangeMm = typeof item.spec.params?.eeveeCoverageRadiusMm === 'number' && item.spec.params.eeveeCoverageRadiusMm >= 300 ? item.spec.params.eeveeCoverageRadiusMm : 5500;
      let facingDeg = 0;
      if (typeof rawAngle === 'number' && Number.isFinite(rawAngle)) {
        const dxB = Math.cos(rawAngle), dyB = Math.sin(rawAngle);
        facingDeg = (Math.atan2(dxB, dyB) * 180) / Math.PI;
        if (Math.abs(rawAngle) < 0.001 && rm) {
          const hitDist = clipRayToWallsMm(originMm, dxB, dyB, 1200, compiled.spec.walls, compiled.standards, preparedWallBoxes);
          const cdx = rm.centroidMm[0] - originMm[0], cdy = rm.centroidMm[1] - originMm[1];
          if (hitDist < 480 && Math.hypot(cdx, cdy) > 250) facingDeg = (Math.atan2(cdx, cdy) * 180) / Math.PI;
        }
      } else if (
        item.spec.placement.mode === 'wall_attach' ||
        (item.spec.placement.mode === 'world' && typeof item.spec.placement.rotationDeg === 'number' && item.spec.placement.rotationDeg !== 0)
      ) {
        facingDeg = (item.rotationRad * 180) / Math.PI;
      } else if (rm) {
        const cdx = rm.centroidMm[0] - originMm[0], cdy = rm.centroidMm[1] - originMm[1];
        facingDeg = Math.hypot(cdx, cdy) > 10 ? (Math.atan2(cdx, cdy) * 180) / Math.PI : 0;
      }
      const camId = item.spec.id.startsWith('cam_') ? item.spec.id : `cam_${item.spec.id}`;
      cameras.push({ id: camId, roomId, name: item.spec.label ?? '智能摄像头', on: true, positionMm: originMm, facingDeg, fovDeg, rangeMm, motionDetected: false, itemId: item.spec.id });
    }
    if (aid === 'ac_wall_indoor' && item.spec.roomId) {
      acRoomSet.add(item.spec.roomId);
      acs.push({ id: `ac_${item.spec.id}`, roomId: item.spec.roomId, name: item.spec.label ?? `${rooms[item.spec.roomId]?.roomName ?? '房间'}空调`, on: false, mode: 'cool', targetTemp: 24, ratedWatts: 880, itemId: item.spec.id });
    } else if (aid === 'tv_wall' && item.spec.roomId) {
      tvs.push({ id: `tv_${item.spec.id}`, roomId: item.spec.roomId, itemId: item.spec.id, name: item.spec.label ?? '客厅智慧屏', on: false, ratedWatts: 185 });
    }
    const appMeta = APPLIANCE_CATALOG[aid];
    if (appMeta) {
      const roomId = item.spec.roomId ?? fallbackRoomId;
      appliances.push({
        id: `appliance_${item.spec.id}`, itemId: item.spec.id, roomId, kind: appMeta.kind,
        name: item.spec.label ?? `${roomMetricMap.get(roomId)?.name ?? '室内'}${appMeta.suffix}`,
        on: appMeta.on, mode: 'auto', ...(appMeta.pm25 !== undefined ? { pm25: appMeta.pm25 } : {}), ratedWatts: appMeta.watts,
      });
    } else if (aid === 'ev_charger_wallbox') {
      const roomId = item.spec.roomId ?? fallbackGarageRoom?.id ?? compiled.spec.rooms[0]?.id ?? 'garage';
      const bayIndex: 1 | 2 = evChargers.length === 0 ? 1 : 2;
      evChargers.push({
        id: `ev_charger_${item.spec.id}`, itemId: item.spec.id, roomId, name: item.spec.label ?? `${bayIndex}号车位智能充电桩`,
        bayIndex, connected: true, charging: false, powerKw: 0,
        ratedKw: typeof item.spec.params?.ratedKw === 'number' ? item.spec.params.ratedKw : 11,
        socPct: bayIndex === 1 ? 68 : 82, targetSocPct: 90,
      });
    } else if (aid === 'car_sedan') {
      const roomId = item.spec.roomId ?? fallbackGarageRoom?.id ?? compiled.spec.rooms[0]?.id ?? 'garage';
      const bayIndex: 1 | 2 = vehicles.length === 0 ? 1 : 2;
      vehicles.push({
        id: `vehicle_${item.spec.id}`, itemId: item.spec.id, roomId, name: item.spec.label ?? `${bayIndex}号位新能源轿跑`,
        bayIndex, presence: 'parked_home', cabinPrecondition: 'off', targetCabinTempC: 24, headlightsOn: false,
      });
    }
  }

  if (!isEeveeProject && !hasExplicitLivingCamera) {
    const lm = compiled.roomMetrics.find((r) => isLiving(r.type));
    if (lm) cameras.push({ id: 'cam_living', roomId: lm.id, name: '客厅全景摄像头', on: true, positionMm: [lm.centroidMm[0] + 1350, lm.centroidMm[1] - 1150], facingDeg: -50, fovDeg: 74, rangeMm: 3200, motionDetected: false });
  }

  for (const room of compiled.spec.rooms) {
    if (!acRoomSet.has(room.id) && (isLiving(room.type) || room.type === 'master_bedroom')) {
      acRoomSet.add(room.id);
      acs.push({ id: `ac_central_${room.id}`, roomId: room.id, name: `${room.name}空调`, on: false, mode: 'cool', targetTemp: 24, ratedWatts: isLiving(room.type) ? 1150 : 780 });
    }
    if (!isSwimmingPoolRoom(room) && HEATED_ROOM_TYPES.has(room.type)) {
      floorHeating.push({
        id: `fh_${room.id}`, roomId: room.id, name: `${room.name}地暖`, on: false, targetTemp: 24, waterTempC: 22,
        ratedWatts: Math.round(clamp((roomMetricMap.get(room.id)?.areaSqm ?? 12) * 46, 320, 1250)),
      });
    }
  }

  const primaryLivingRoomId = compiled.spec.rooms.find((r) => isLiving(r.type))?.id ?? fallbackRoomId;
  lightStrips.push({ id: 'strip_ceiling_cove', roomId: primaryLivingRoomId, zone: 'ceiling_cove', name: '吊顶回型暗藏灯槽', on: true, brightness: 64, kelvin: 3400, ratedWatts: 34 });
  const tvItem = compiled.resolvedItems.find((i) => i.asset.id === 'tv_wall' || i.asset.id === 'tv_console');
  if (tvItem) lightStrips.push({ id: 'strip_tv_backdrop', roomId: tvItem.spec.roomId ?? primaryLivingRoomId, zone: 'tv_backdrop', name: '电视背景墙悬浮灯带', on: true, brightness: 72, kelvin: 3000, ratedWatts: 22 });
  const bedItem = compiled.resolvedItems.find((i) => BED_ASSETS.has(i.asset.id));
  if (bedItem) lightStrips.push({ id: 'strip_bed_headboard', roomId: bedItem.spec.roomId ?? primaryLivingRoomId, zone: 'bed_headboard', name: '卧室床头氛围灯带', on: true, brightness: 58, kelvin: 2800, ratedWatts: 18 });
  const cabItem = compiled.resolvedItems.find((i) => ((i.asset.id === 'wardrobe' || i.asset.id === 'wardrobe_l_corner') && i.spec.params?.showcase === true) || CABINET_ACCENT_ASSETS.has(i.asset.id));
  if (cabItem) lightStrips.push({ id: 'strip_cabinet_under', roomId: cabItem.spec.roomId ?? primaryLivingRoomId, zone: 'cabinet_under', name: '展柜与柜体内置灯带', on: true, brightness: 82, kelvin: 3200, ratedWatts: 36 });
  for (const g of groupLightStripItems(compiled.resolvedItems)) {
    lightStrips.push({
      id: g.stripId, roomId: g.primaryItem.spec.roomId ?? primaryLivingRoomId, zone: 'ceiling_cove',
      name: g.primaryItem.spec.label ?? '线性暗藏灯带', on: true, brightness: 72, kelvin: 3000,
      ratedWatts: Math.round(clamp((g.totalLengthMm / 1000) * 12, 8, 96)),
      itemId: g.primaryItem.spec.id, itemIds: g.items.map((it) => it.spec.id), ...(g.eeveePointId ? { eeveePointId: g.eeveePointId } : {}),
    });
  }

  return applySmartScene({
    activeScene: initialScene,
    lightingDesignMode: initialLightingMode ?? compiled.spec.meta.lightingDesignMode ?? 'main_light',
    acDesignMode: initialAcMode ?? compiled.spec.meta.acDesignMode ?? 'central',
    baseboardStrip: { on: false, brightness: 0, ratedWatts: 0 },
    lightStrips, lights, curtains, acs, floorHeating, floorHeatingPipeVisible: false, tvs, appliances, garageDoors, evChargers, vehicles,
    security: { armMode: 'home_armed', locks, contacts, cameras, presence, hazards, activeAlert: null },
    rooms, totalPowerW: STANDBY_WATTS, todayEnergyKwh: 8.1, hourlyEnergySeries: [0.42, 0.38, 0.55, 0.92, 1.18, 0.86, 1.45, 1.24],
  }, initialScene, compiled);
}

export function applySecurityArmMode(state: SmartHomeState, armMode: SecurityArmMode): SmartHomeState {
  return recomputeTelemetry({
    ...state,
    security: {
      ...state.security, armMode,
      locks: state.security.locks.map((l) => ({ ...l, locked: armMode !== 'disarmed' ? true : l.locked })),
      cameras: armMode === 'disarmed' ? state.security.cameras.map((cam) => ({ ...cam, on: false })) : state.security.cameras,
      contacts: armMode === 'disarmed' ? state.security.contacts : state.security.contacts.map((c) => ({ ...c, open: false })),
    },
  });
}

function sceneLightPatch(l: SmartLightState, sceneId: SmartSceneId, rt: RoomType | undefined, isPool: boolean): SmartLightState {
  if (sceneId === 'bright') return { ...l, on: true, brightness: 96, kelvin: 4500 };
  if (sceneId === 'away') return { ...l, on: false };
  if (sceneId === 'night') return isPool ? { ...l, on: true, brightness: 36, kelvin: 4500 } : { ...l, on: rt === 'bathroom', brightness: 35, kelvin: 2700 };
  if (sceneId === 'cinema') {
    if (isPool) return { ...l, on: true, brightness: 48, kelvin: 4500 };
    const lv = isLiving(rt);
    return { ...l, on: lv || rt === 'entry' || rt === 'dining' || rt === 'hallway', brightness: lv ? 26 : 24, kelvin: 2700 };
  }
  const coreLit = isLiving(rt) || rt === 'dining' || rt === 'entry' || rt === 'master_bedroom';
  if (sceneId === 'home') {
    if (isPool) return { ...l, on: true, brightness: 72, kelvin: 4500 };
    // Issue #778: 归家欢迎分层夜景——客餐/玄关/过厅/主卧/厨房/主卫暖光层次 + 180㎡ 车库 4000K 迎宾柔光 + 户外露台/门廊景观灯（离家 away 仍 100% 熄灭）
    if (rt === 'garage') return { ...l, on: true, brightness: 72, kelvin: 4000 };
    if (rt === 'terrace') return { ...l, on: true, brightness: 66, kelvin: 2800 };
    if (rt === 'porch') return { ...l, on: true, brightness: 60, kelvin: 2800 };
    if (rt === 'hallway') return { ...l, on: true, brightness: 62, kelvin: 2900 };
    if (rt === 'kitchen') return { ...l, on: true, brightness: 66, kelvin: 3050 };
    if (rt === 'bathroom' && l.roomId.includes('master')) return { ...l, on: true, brightness: 70, kelvin: 3050 };
    return {
      ...l,
      on: coreLit,
      brightness: rt === 'master_bedroom' ? 62 : rt === 'entry' ? 72 : isLiving(rt) ? 82 : 76,
      kelvin: rt === 'master_bedroom' ? 2750 : rt === 'entry' ? 2900 : 3000,
    };
  }
  if (sceneId === 'warm_vibe') return isPool ? { ...l, on: true, brightness: 64, kelvin: 4200 } : { ...l, on: coreLit, brightness: rt === 'dining' ? 56 : isLiving(rt) ? 46 : rt === 'entry' ? 42 : 34, kelvin: 2700 };
  if (isPool) return { ...l, on: true, brightness: 76, kelvin: 4500 };
  return { ...l, on: coreLit || rt === 'study', brightness: rt === 'study' ? 72 : isLiving(rt) ? 66 : rt === 'dining' ? 64 : 54, kelvin: rt === 'master_bedroom' ? 3200 : rt === 'study' ? 3500 : 3400 };
}

export function applySmartScene(state: SmartHomeState, sceneId: SmartSceneId, compiled: CompiledFloorPlan): SmartHomeState {
  const roomTypeMap = new Map(compiled.spec.rooms.map((r) => [r.id, r.type]));
  const poolRoomIds = new Set(compiled.spec.rooms.filter(isSwimmingPoolRoom).map((r) => r.id));
  const garageRoomIds = new Set(compiled.spec.rooms.filter(isGarageRoom).map((r) => r.id));

  const nextLights = state.lights.map((l) => sceneLightPatch(l, sceneId, roomTypeMap.get(l.roomId), poolRoomIds.has(l.roomId)));
  if (sceneId === 'cinema' && nextLights.length > 0 && !nextLights.some((l) => l.on)) {
    const idx = Math.max(0, nextLights.findIndex((l) => !garageRoomIds.has(l.roomId)));
    nextLights[idx] = { ...nextLights[idx], on: true, brightness: 26, kelvin: 2700 };
  }

  const nextAcs = state.acs.map((ac) => {
    const rt = roomTypeMap.get(ac.roomId);
    if (sceneId === 'home') return { ...ac, on: isLiving(rt), mode: 'cool' as AcMode, targetTemp: 24 };
    if (sceneId === 'warm_vibe') return { ...ac, on: false, mode: 'heat' as AcMode, targetTemp: 24 };
    if (sceneId === 'soft_glow') return { ...ac, on: isLiving(rt) || rt === 'master_bedroom', mode: 'cool' as AcMode, targetTemp: 25 };
    if (sceneId === 'cinema') return { ...ac, on: isLiving(rt), mode: 'cool' as AcMode, targetTemp: 23 };
    if (sceneId === 'bright') return { ...ac, on: isLiving(rt), mode: 'cool' as AcMode, targetTemp: 25 };
    if (sceneId === 'night') return { ...ac, on: rt === 'master_bedroom', mode: 'cool' as AcMode, targetTemp: 26 };
    return { ...ac, on: false };
  });

  const nextFloorHeating = state.floorHeating.map((fh) => {
    const rt = roomTypeMap.get(fh.roomId);
    if (sceneId === 'warm_vibe') {
      const on = isLiving(rt) || rt === 'dining' || rt === 'master_bedroom';
      const targetTemp = rt === 'master_bedroom' ? 23 : 24;
      return { ...fh, on, targetTemp, waterTempC: computeFloorHeatingWaterTemp(on, targetTemp) };
    }
    return { ...fh, on: false, waterTempC: computeFloorHeatingWaterTemp(false, fh.targetTemp) };
  });

  const tvOn = sceneId === 'cinema' || sceneId === 'home' || sceneId === 'warm_vibe' || sceneId === 'soft_glow';
  const nextStrip = sceneId === 'home' && state.lightingDesignMode === 'no_main_light'
    ? { ...state.baseboardStrip, on: true, brightness: 36, ratedWatts: 12 }
    : sceneId === 'warm_vibe' ? { ...state.baseboardStrip, on: true, brightness: 48, ratedWatts: 16 }
    : sceneId === 'cinema' ? { ...state.baseboardStrip, on: true, brightness: 46, ratedWatts: 14 }
    : sceneId === 'night' ? { ...state.baseboardStrip, on: true, brightness: 26, ratedWatts: 10 }
    : { ...state.baseboardStrip, on: false, brightness: 0, ratedWatts: 0 };

  const purifierOn = sceneId === 'home' || sceneId === 'warm_vibe' || sceneId === 'bright' || sceneId === 'soft_glow';
  const nextAppliances = state.appliances.map((app) => {
    if (app.kind === 'network_node') return app;
    if (sceneId === 'away') return { ...app, on: false, mode: app.kind === 'fridge_double' ? ('quiet' as const) : app.mode, pm25: app.kind === 'air_purifier' ? 38 : app.pm25 };
    if (app.kind === 'air_purifier') return { ...app, on: purifierOn, mode: sceneId === 'night' ? ('quiet' as const) : ('auto' as const), pm25: purifierOn ? 12 : 34 };
    if (app.kind === 'fridge_double') return { ...app, on: true, mode: 'auto' as const };
    if (app.kind === 'toilet_standard') return { ...app, on: sceneId === 'night', mode: sceneId === 'night' ? ('quiet' as const) : ('auto' as const) };
    return app;
  });

  const stripSpec = SCENE_STRIP_TABLE[sceneId];
  const nextLightStrips = state.lightStrips.map((strip) => {
    if (stripSpec === 'all_bright') return { ...strip, on: true, brightness: 92, kelvin: 4000 };
    if (stripSpec === 'off') return { ...strip, on: false };
    const cfg = stripSpec[strip.zone];
    if (!cfg) return { ...strip, on: false };
    const brightness = sceneId === 'home' && strip.zone === 'ceiling_cove' && state.lightingDesignMode === 'no_main_light' ? 82 : cfg[0];
    return { ...strip, on: true, brightness, kelvin: cfg[1] };
  });

  const armed = applySecurityArmMode({
    ...state, activeScene: sceneId, baseboardStrip: nextStrip, lightStrips: nextLightStrips, lights: nextLights,
    curtains: state.curtains.map((c) => ({ ...c, openPercent: SCENE_CURTAIN_PCT[sceneId] })),
    acs: nextAcs, floorHeating: nextFloorHeating, tvs: state.tvs.map((tv) => ({ ...tv, on: tvOn })), appliances: nextAppliances,
    garageDoors: sceneId === 'away' ? state.garageDoors.map((gd) => ({ ...gd, openPercent: 0 })) : state.garageDoors,
    evChargers: sceneId === 'away' ? state.evChargers.map((ch) => ({ ...ch, charging: false, powerKw: 0 })) : state.evChargers,
    vehicles: sceneId === 'away' ? state.vehicles.map((v) => ({ ...v, cabinPrecondition: 'off' as const, headlightsOn: false })) : state.vehicles,
    security: {
      ...state.security,
      presence: state.security.presence.map((p) => {
        const rt = roomTypeMap.get(p.roomId);
        return { ...p, occupied: sceneId === 'away' ? false : sceneId === 'night' ? rt === 'master_bedroom' : isLiving(rt) };
      }),
      hazards: state.security.hazards.map((h) => ({ ...h, triggered: false })),
    },
  }, sceneId === 'away' ? 'away_armed' : 'home_armed');

  return { ...armed, activeScene: sceneId };
}

export function kelvinToHex(kelvin: number): number {
  if (kelvin <= 2750) return 0xffc685;
  if (kelvin <= 2900) return 0xffd19b;
  if (kelvin <= 3150) return 0xffdba8;
  if (kelvin <= 3700) return 0xffe8cb;
  if (kelvin <= 4600) return 0xf8f6f2;
  return 0xe6f2ff;
}
