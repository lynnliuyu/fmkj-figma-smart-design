import { getOpeningDimensions, getWallGeometry } from '../core/placementSolver';
import { isGarageRoom, isSwimmingPoolRoom } from '../core/poolWaterBuilder';
import { groupLightStripItems } from '../eevee/polylineStripCompiler';
import { clipRayToWallsMm, prepareWallBoxes } from './visibilityGeometry';
import type { CompiledFloorPlan, RoomSpec } from '../core/types';
import type {
  AcDesignMode,
  AcMode,
  DoorWindowSensorState,
  HazardSensorState,
  LightingDesignMode,
  PresenceSensorState,
  RoomEnvironmentTelemetry,
  SecurityArmMode,
  SecurityCameraState,
  SmartAcState,
  SmartApplianceState,
  SmartCurtainState,
  SmartEvChargerState,
  SmartFloorHeatingZoneState,
  SmartGarageDoorState,
  SmartHomeState,
  SmartLightState,
  SmartLightStripState,
  SmartLockState,
  SmartSceneId,
  SmartScenePresetMeta,
  SmartSecurityState,
  SmartTvState,
  SmartVehicleState,
} from './smartHomeTypes';

export const SMART_SCENE_PRESETS: SmartScenePresetMeta[] = [
  { id: 'home', nameZh: '回家', nameEn: 'HOME', description: '客餐厅暖光 + 暗藏灯带 + 舒适空调 + 居家安防' },
  { id: 'warm_vibe', nameZh: '暖居', nameEn: 'WARM', description: '2700K 全屋暖琥珀氛围：暗藏灯带全开 + 客餐主卧地暖采暖 + 轻掩窗帘' },
  { id: 'soft_glow', nameZh: '柔光', nameEn: 'SOFT', description: '3400K 画廊级奶白柔光：客餐卧书房均衡照度 + 吊顶/床头/柜底柔光带' },
  { id: 'cinema', nameZh: '影院', nameEn: 'CINEMA', description: '低亮暖色观影氛围光 + 电视屏高亮 + 窗帘合拢 + 暖色灯带与墙脚微光' },
  { id: 'bright', nameZh: '全亮', nameEn: 'BRIGHT', description: '全屋中性白光全开 + 窗帘全开' },
  { id: 'night', nameZh: '起夜', nameEn: 'NIGHT', description: '夜间布防 + 2700K 床头与展柜柔光引导 + 卫浴微光' },
  { id: 'away', nameZh: '离家布防', nameEn: 'AWAY', description: '电器全关 + 门锁反锁 + 摄像头巡航全屋警戒' },
];

const STANDBY_WATTS = 42;

/** 根据采暖开关与目标室温推导地暖盘管供水温度 (°C) */
export function computeFloorHeatingWaterTemp(on: boolean, targetTemp: number): number {
  if (!on) return 22;
  return Math.round(Math.min(48, Math.max(34, 28 + (targetTemp - 16) * 1.45)));
}

/** 计算当前设备状态下的实时总功耗、房间温湿度及安防告警态势 */
export function recomputeTelemetry(state: SmartHomeState): SmartHomeState {
  let watts = STANDBY_WATTS;

  if (state.baseboardStrip.on) {
    watts += Math.round((state.baseboardStrip.ratedWatts * state.baseboardStrip.brightness) / 100);
  }
  for (const strip of state.lightStrips) {
    if (strip.on) watts += Math.round((strip.ratedWatts * strip.brightness) / 100);
  }
  for (const l of state.lights) {
    if (l.on) watts += Math.round((l.ratedWatts * l.brightness) / 100);
  }
  for (const ac of state.acs) {
    if (ac.on) {
      const modeFactor = ac.mode === 'fan' ? 0.14 : ac.mode === 'heat' ? 1.12 : 0.92;
      const tempEffort = Math.min(1.25, Math.max(0.55, 1 + Math.abs(25 - ac.targetTemp) * 0.06));
      watts += Math.round(ac.ratedWatts * modeFactor * tempEffort);
    }
  }
  const nextFloorHeating = state.floorHeating.map((fh) => {
    const waterTempC = computeFloorHeatingWaterTemp(fh.on, fh.targetTemp);
    if (fh.on) {
      const effort = Math.min(1.25, Math.max(0.5, 0.72 + (fh.targetTemp - 18) * 0.055));
      watts += Math.round(fh.ratedWatts * effort);
    }
    return waterTempC === fh.waterTempC ? fh : { ...fh, waterTempC };
  });
  for (const tv of state.tvs) {
    if (tv.on) watts += tv.ratedWatts;
  }
  for (const app of state.appliances) {
    if (app.on) {
      const modeMult = app.mode === 'boost' ? 1.25 : app.mode === 'quiet' ? 0.55 : 0.85;
      watts += app.ratedWatts * modeMult;
    }
  }
  for (const cam of state.security.cameras) {
    if (cam.on) watts += 8;
  }
  for (const ch of state.evChargers) {
    if (ch.charging && ch.powerKw > 0) {
      watts += Math.round(ch.powerKw * 1000);
    }
  }

  // 自动评估安防/环境告警（水浸/烟感 24h 告警；布防态下门窗异常开启触发入侵告警）
  let activeAlert: SmartSecurityState['activeAlert'] = null;
  const triggeredHazard = state.security.hazards.find((h) => h.triggered);
  if (triggeredHazard) {
    activeAlert = {
      kind: triggeredHazard.kind,
      message:
        triggeredHazard.kind === 'water_leak'
          ? `${triggeredHazard.name} 检测到渗水异常！`
          : `${triggeredHazard.name} 检测到烟雾浓度异常！`,
      roomId: triggeredHazard.roomId,
    };
  } else if (state.security.armMode !== 'disarmed') {
    const openContact = state.security.contacts.find((c) => c.open);
    if (openContact) {
      activeAlert = {
        kind: 'intrusion',
        message: `布防警戒：${openContact.name} 异常开启！`,
        roomId: openContact.roomId,
      };
    }
  }

  const nextRooms: Record<string, RoomEnvironmentTelemetry> = {};
  for (const [roomId, env] of Object.entries(state.rooms)) {
    const ac = state.acs.find((a) => a.roomId === roomId);
    const fh = nextFloorHeating.find((f) => f.roomId === roomId);
    const anyLightOn = state.lights.some((l) => l.roomId === roomId && l.on);
    let tempC = 25.4;
    let humidityPct = 52;
    if (ac && ac.on) {
      tempC = Number((ac.targetTemp + (ac.mode === 'cool' ? 0.4 : ac.mode === 'heat' ? -0.3 : 0.8)).toFixed(1));
      humidityPct = ac.mode === 'cool' ? 45 : ac.mode === 'heat' ? 39 : 50;
    } else if (fh && fh.on) {
      tempC = Number((fh.targetTemp - 0.2).toFixed(1));
      humidityPct = 44;
    } else if (anyLightOn) {
      tempC = 25.1;
      humidityPct = 50;
    }
    nextRooms[roomId] = {
      ...env,
      tempC,
      humidityPct,
    };
  }

  const extraKwh = Number(((watts / 1000) * 1.35).toFixed(1));
  return {
    ...state,
    floorHeating: nextFloorHeating,
    security: {
      ...state.security,
      activeAlert,
    },
    rooms: nextRooms,
    totalPowerW: watts,
    todayEnergyKwh: Number((6.2 + extraKwh).toFixed(1)),
  };
}

function defaultLightWatts(room: RoomSpec): number {
  if (room.type === 'living' || room.type === 'living_dining') return 48;
  if (room.type === 'dining') return 36;
  if (room.type === 'master_bedroom' || room.type === 'bedroom') return 32;
  if (room.type === 'study') return 28;
  return 18;
}

function findNearestRoom(
  plan: CompiledFloorPlan,
  xMm: number,
  yMm: number
): RoomSpec | undefined {
  let best: RoomSpec | undefined;
  let bestDist = Infinity;
  for (const rm of plan.roomMetrics) {
    const d = Math.hypot(rm.centroidMm[0] - xMm, rm.centroidMm[1] - yMm);
    if (d < bestDist) {
      bestDist = d;
      best = plan.spec.rooms.find((r) => r.id === rm.id);
    }
  }
  return best;
}

/**
 * 零配置全自动推导：从任意编译后的 FloorPlanSpec 自动生成
 * 灯光 + 窗帘 + 空调 + 智慧屏 + 完整智能安防体系（门锁、门窗磁、摄像头视锥、人体存在雷达、烟感/水浸）
 */
export function deriveSmartHomeState(
  compiled: CompiledFloorPlan,
  initialScene: SmartSceneId = 'home',
  initialLightingMode?: LightingDesignMode,
  initialAcMode?: AcDesignMode
): SmartHomeState {
  const lights: SmartLightState[] = [];
  const lightStrips: SmartLightStripState[] = [];
  const curtains: SmartCurtainState[] = [];
  const acs: SmartAcState[] = [];
  const floorHeating: SmartFloorHeatingZoneState[] = [];
  const tvs: SmartTvState[] = [];
  const garageDoors: SmartGarageDoorState[] = [];
  const evChargers: SmartEvChargerState[] = [];
  const vehicles: SmartVehicleState[] = [];
  const locks: SmartLockState[] = [];
  const contacts: DoorWindowSensorState[] = [];
  const cameras: SecurityCameraState[] = [];
  const presence: PresenceSensorState[] = [];
  const hazards: HazardSensorState[] = [];
  const rooms: Record<string, RoomEnvironmentTelemetry> = {};

  // 1. 房间传感、主照明、人体雷达、烟感/水浸
  compiled.spec.rooms.forEach((room, idx) => {
    rooms[room.id] = {
      roomId: room.id,
      roomName: room.name,
      tempC: Number((24.2 + (idx % 3) * 0.4).toFixed(1)),
      humidityPct: room.isWetArea ? 58 : 48 + (idx % 4),
      pm25: 11 + (idx % 5),
    };

    const existingFixture = compiled.resolvedItems.find(
      (i) =>
        i.spec.roomId === room.id &&
        (i.asset.id === 'ceiling_light' || i.asset.id === 'pendant_light')
    );
    const isPool = isSwimmingPoolRoom(room);
    lights.push({
      id: `light_${room.id}`,
      roomId: room.id,
      name:
        existingFixture?.spec.label ??
        (isPool
          ? `${room.name}水下氛围灯`
          : room.type === 'dining'
            ? `${room.name}主吊灯`
            : `${room.name}主灯`),
      on: false,
      brightness: 82,
      kelvin: isPool ? 4500 : 3200,
      ratedWatts: defaultLightWatts(room),
      itemId: existingFixture?.spec.id,
    });

    if (
      room.type === 'living' ||
      room.type === 'living_dining' ||
      room.type === 'master_bedroom' ||
      room.type === 'study'
    ) {
      presence.push({
        id: `presence_${room.id}`,
        roomId: room.id,
        name: `${room.name}存在雷达`,
        occupied: room.type === 'living' || room.type === 'living_dining',
      });
    }

    if (room.type === 'kitchen') {
      hazards.push({
        id: `smoke_${room.id}`,
        roomId: room.id,
        name: `${room.name}烟雾哨兵`,
        kind: 'smoke',
        triggered: false,
      });
      hazards.push({
        id: `leak_${room.id}`,
        roomId: room.id,
        name: `${room.name}水槽水浸`,
        kind: 'water_leak',
        triggered: false,
      });
    } else if (room.type === 'bathroom' && hazards.filter((h) => h.kind === 'water_leak').length < 2) {
      hazards.push({
        id: `leak_${room.id}`,
        roomId: room.id,
        name: `${room.name}地面水浸`,
        kind: 'water_leak',
        triggered: false,
      });
    }
  });

  const isEeveeProject =
    compiled.spec.meta.id.startsWith('eevee_') ||
    compiled.resolvedItems.some((i) => typeof i.spec.params?.eeveePointId === 'string');
  const preparedWallBoxes = prepareWallBoxes(compiled.spec.walls, compiled.standards);
  const roomMetricMap = new Map(compiled.roomMetrics.map((m) => [m.id, m]));

  // 2. 扫描门窗：自动绑定电动窗帘 + 智能入户门锁 + 门窗磁（仅非真实点位示范户型附带玄关演示摄像头）
  const wallMap = new Map(compiled.spec.walls.map((w) => [w.id, w]));
  for (const opening of compiled.spec.openings) {
    const wall = wallMap.get(opening.wallId);
    if (!wall) continue;
    const wg = getWallGeometry(wall, compiled.standards);
    const ox = wall.start[0] + wg.tx * opening.offsetAlongWall;
    const oy = wall.start[1] + wg.ty * opening.offsetAlongWall;
    const nearestRoom = findNearestRoom(compiled, ox, oy);
    const roomId = nearestRoom?.id ?? compiled.spec.rooms[0]?.id ?? 'living_room';

    if (opening.type === 'entry_door') {
      locks.push({
        id: `lock_${opening.id}`,
        roomId,
        openingId: opening.id,
        name: '入户智能门锁',
        locked: true,
        batteryPct: 92,
      });
      contacts.push({
        id: `contact_${opening.id}`,
        roomId,
        openingId: opening.id,
        name: '入户门磁',
        kind: 'door',
        open: false,
      });

      if (!isEeveeProject) {
        // 仅示范户型保留玄关默认广角摄像头（对准入户区域）
        const cx = compiled.boundsMm.centerX;
        const cy = compiled.boundsMm.centerY;
        const dx = cx - ox;
        const dy = cy - oy;
        const camFacing = (Math.atan2(dx, dy) * 180) / Math.PI;
        cameras.push({
          id: `cam_entry_${opening.id}`,
          roomId,
          name: '玄关看护云台',
          on: true,
          positionMm: [ox + (dx / (Math.hypot(dx, dy) || 1)) * 420, oy + (dy / (Math.hypot(dx, dy) || 1)) * 420],
          facingDeg: camFacing,
          fovDeg: 68,
          rangeMm: 2700,
          motionDetected: false,
        });
      }
      continue;
    }

    if (opening.type === 'garage_door') {
      const garageRoom =
        compiled.spec.rooms.find((r) => isGarageRoom(r)) ?? nearestRoom;
      const gRoomId = garageRoom?.id ?? roomId;
      garageDoors.push({
        id: `garage_door_${opening.id}`,
        openingId: opening.id,
        roomId: gRoomId,
        name: `${garageRoom?.name ?? '车库'}电动卷帘门`,
        openPercent: 0,
      });
      contacts.push({
        id: `contact_${opening.id}`,
        roomId: gRoomId,
        openingId: opening.id,
        name: `${garageRoom?.name ?? '车库'}卷帘门磁`,
        kind: 'door',
        open: false,
      });
      continue;
    }

    if (opening.type === 'interior_door') {
      contacts.push({
        id: `contact_${opening.id}`,
        roomId,
        openingId: opening.id,
        name: `${nearestRoom?.name ?? '室内'}房门`,
        kind: 'door',
        open: false,
      });
      continue;
    }

    if (
      opening.type === 'floor_window' ||
      opening.type === 'bay_window' ||
      opening.type === 'standard_window'
    ) {
      const dim = getOpeningDimensions(opening, compiled.standards);
      if (opening.type === 'standard_window' && dim.width < 1300) continue;
      if (
        !nearestRoom ||
        isGarageRoom(nearestRoom) ||
        isSwimmingPoolRoom(nearestRoom) ||
        nearestRoom.type === 'kitchen' ||
        nearestRoom.type === 'bathroom' ||
        nearestRoom.type === 'terrace' ||
        nearestRoom.type === 'porch' ||
        nearestRoom.type === 'laundry' ||
        nearestRoom.type === 'utility' ||
        nearestRoom.type === 'closet'
      ) {
        continue;
      }

      curtains.push({
        id: `curtain_${opening.id}`,
        roomId: nearestRoom.id,
        openingId: opening.id,
        name: `${nearestRoom.name}窗帘`,
        openPercent: 40,
      });

      contacts.push({
        id: `contact_${opening.id}`,
        roomId: nearestRoom.id,
        openingId: opening.id,
        name: `${nearestRoom.name}窗磁`,
        kind: 'window',
        open: false,
      });
    }
  }

  // 2.5 优先读取 Eevee pointMap 真实 `camera` 点位驱动安防摄像头（有真实点位时不叠加假 demo 摄像头）
  for (const item of compiled.resolvedItems) {
    const isRealCam =
      item.asset.id === 'smart_camera' || item.spec.params?.eeveeDeviceType === 'camera';
    if (!isRealCam) continue;

    const originMm: [number, number] = [item.xMm, item.yMm];
    const roomId = item.spec.roomId ?? compiled.spec.rooms[0]?.id ?? 'living_room';
    const roomMetric = roomMetricMap.get(roomId);
    const rawAngle = item.spec.params?.eeveeAngleRad;
    const fovDeg =
      typeof item.spec.params?.eeveeCoverageAngleDeg === 'number' &&
      item.spec.params.eeveeCoverageAngleDeg >= 10
        ? item.spec.params.eeveeCoverageAngleDeg
        : 84;
    const rangeMm =
      typeof item.spec.params?.eeveeCoverageRadiusMm === 'number' &&
      item.spec.params.eeveeCoverageRadiusMm >= 300
        ? item.spec.params.eeveeCoverageRadiusMm
        : 5500;

    let facingDeg = 0;
    if (typeof rawAngle === 'number' && Number.isFinite(rawAngle)) {
      const dxBoard = Math.cos(rawAngle);
      const dyBoard = Math.sin(rawAngle);
      facingDeg = (Math.atan2(dxBoard, dyBoard) * 180) / Math.PI;
      if (Math.abs(rawAngle) < 0.001 && roomMetric) {
        const hitDist = clipRayToWallsMm(
          originMm,
          dxBoard,
          dyBoard,
          1200,
          compiled.spec.walls,
          compiled.standards,
          preparedWallBoxes
        );
        const cdx = roomMetric.centroidMm[0] - originMm[0];
        const cdy = roomMetric.centroidMm[1] - originMm[1];
        if (hitDist < 480 && Math.hypot(cdx, cdy) > 250) {
          facingDeg = (Math.atan2(cdx, cdy) * 180) / Math.PI;
        }
      }
    } else if (roomMetric) {
      const cdx = roomMetric.centroidMm[0] - originMm[0];
      const cdy = roomMetric.centroidMm[1] - originMm[1];
      facingDeg = Math.hypot(cdx, cdy) > 10 ? (Math.atan2(cdx, cdy) * 180) / Math.PI : 0;
    }

    cameras.push({
      id: `cam_${item.spec.id}`,
      roomId,
      name: item.spec.label ?? '智能摄像头',
      on: true,
      positionMm: originMm,
      facingDeg,
      fovDeg,
      rangeMm,
      motionDetected: false,
      itemId: item.spec.id,
    });
  }

  // 仅非 Eevee 真实点位项目的无真实点位示范户型保留默认客厅全景 demo 摄像头
  if (!isEeveeProject) {
    const livingMetric = compiled.roomMetrics.find(
      (r) => r.type === 'living' || r.type === 'living_dining'
    );
    if (livingMetric) {
      cameras.push({
        id: `cam_living`,
        roomId: livingMetric.id,
        name: '客厅全景摄像头',
        on: false,
        positionMm: [livingMetric.centroidMm[0] + 1350, livingMetric.centroidMm[1] - 1150],
        facingDeg: -50,
        fovDeg: 74,
        rangeMm: 3200,
        motionDetected: false,
      });
    }
  }

  // 3. 空调自动发现
  const acRoomSet = new Set<string>();
  for (const item of compiled.resolvedItems) {
    if (item.asset.id === 'ac_wall_indoor' && item.spec.roomId) {
      acRoomSet.add(item.spec.roomId);
      const rName = rooms[item.spec.roomId]?.roomName ?? '房间';
      acs.push({
        id: `ac_${item.spec.id}`,
        roomId: item.spec.roomId,
        name: item.spec.label ?? `${rName}空调`,
        on: false,
        mode: 'cool',
        targetTemp: 24,
        ratedWatts: 880,
        itemId: item.spec.id,
      });
    }
  }
  for (const room of compiled.spec.rooms) {
    if (acRoomSet.has(room.id)) continue;
    if (room.type === 'living' || room.type === 'living_dining' || room.type === 'master_bedroom') {
      acRoomSet.add(room.id);
      acs.push({
        id: `ac_central_${room.id}`,
        roomId: room.id,
        name: `${room.name}空调`,
        on: false,
        mode: 'cool',
        targetTemp: 24,
        ratedWatts: room.type === 'living' || room.type === 'living_dining' ? 1150 : 780,
      });
    }
  }

  // 3.5 全屋水地暖分区自动推导（覆盖客餐、主次卧、多功能房等主要居住区）
  const areaByRoomId = new Map(compiled.roomMetrics.map((m) => [m.id, m.areaSqm]));
  const heatedTypes = new Set(['living', 'living_dining', 'dining', 'master_bedroom', 'bedroom', 'study']);
  for (const room of compiled.spec.rooms) {
    if (isSwimmingPoolRoom(room) || !heatedTypes.has(room.type)) continue;
    const areaSqm = areaByRoomId.get(room.id) ?? 12;
    floorHeating.push({
      id: `fh_${room.id}`,
      roomId: room.id,
      name: `${room.name}地暖`,
      on: false,
      targetTemp: 24,
      waterTempC: 22,
      ratedWatts: Math.round(Math.min(1250, Math.max(320, areaSqm * 46))),
    });
  }

  // 4. 智慧屏电视
  for (const item of compiled.resolvedItems) {
    if (item.asset.id === 'tv_wall' && item.spec.roomId) {
      tvs.push({
        id: `tv_${item.spec.id}`,
        roomId: item.spec.roomId,
        itemId: item.spec.id,
        name: item.spec.label ?? '客厅智慧屏',
        on: false,
        ratedWatts: 185,
      });
    }
  }

  // 5. 建筑级暗藏线性灯带分区自动推导（吊顶灯槽 / 电视背景墙 / 卧室床头 / 厨玄柜底）
  const primaryLivingRoomId =
    compiled.spec.rooms.find((r) => r.type === 'living' || r.type === 'living_dining')?.id ??
    compiled.spec.rooms[0]?.id ??
    'living_room';
  lightStrips.push({
    id: 'strip_ceiling_cove',
    roomId: primaryLivingRoomId,
    zone: 'ceiling_cove',
    name: '吊顶回型暗藏灯槽',
    on: true,
    brightness: 64,
    kelvin: 3400,
    ratedWatts: 34,
  });

  const tvItem = compiled.resolvedItems.find(
    (i) => i.asset.id === 'tv_wall' || i.asset.id === 'tv_console'
  );
  if (tvItem) {
    lightStrips.push({
      id: 'strip_tv_backdrop',
      roomId: tvItem.spec.roomId ?? primaryLivingRoomId,
      zone: 'tv_backdrop',
      name: '电视背景墙悬浮灯带',
      on: true,
      brightness: 72,
      kelvin: 3000,
      ratedWatts: 22,
    });
  }

  const bedItem = compiled.resolvedItems.find(
    (i) =>
      i.asset.id === 'bed_double' ||
      i.asset.id === 'bed_single' ||
      i.asset.id === 'bed_master_king' ||
      i.asset.id === 'bed_guest_minimal'
  );
  if (bedItem) {
    lightStrips.push({
      id: 'strip_bed_headboard',
      roomId: bedItem.spec.roomId ?? primaryLivingRoomId,
      zone: 'bed_headboard',
      name: '卧室床头氛围灯带',
      on: true,
      brightness: 58,
      kelvin: 2800,
      ratedWatts: 18,
    });
  }

  const cabinetAccentItem = compiled.resolvedItems.find(
    (i) =>
      (i.asset.id === 'wardrobe' && i.spec.params?.showcase === true) ||
      (i.asset.id === 'wardrobe_l_corner' && i.spec.params?.showcase === true) ||
      i.asset.id === 'sideboard' ||
      i.asset.id === 'bookshelf' ||
      i.asset.id === 'art_pedestal' ||
      i.asset.id === 'kitchen_wall_cabinet' ||
      i.asset.id === 'kitchen_tall_cabinet' ||
      i.asset.id === 'kitchen_base_cabinet' ||
      i.asset.id === 'entry_cabinet' ||
      i.asset.id === 'mirror_cabinet'
  );
  if (cabinetAccentItem) {
    lightStrips.push({
      id: 'strip_cabinet_under',
      roomId: cabinetAccentItem.spec.roomId ?? primaryLivingRoomId,
      zone: 'cabinet_under',
      name: '展柜与柜体内置灯带',
      on: true,
      brightness: 82,
      kelvin: 3200,
      ratedWatts: 36,
    });
  }

  // 5.1 Eevee 真实灯带点位（支持单点与多段折线 stripPath）：按 eeveePointId 合并为唯一 1 条逻辑灯带，不虚增数量
  for (const stripGroup of groupLightStripItems(compiled.resolvedItems)) {
    lightStrips.push({
      id: stripGroup.stripId,
      roomId: stripGroup.primaryItem.spec.roomId ?? primaryLivingRoomId,
      zone: 'ceiling_cove',
      name: stripGroup.primaryItem.spec.label ?? '线性暗藏灯带',
      on: true,
      brightness: 72,
      kelvin: 3000,
      ratedWatts: Math.max(8, Math.min(96, Math.round((stripGroup.totalLengthMm / 1000) * 12))),
      itemId: stripGroup.primaryItem.spec.id,
      itemIds: stripGroup.items.map((it) => it.spec.id),
      ...(stripGroup.eeveePointId ? { eeveePointId: stripGroup.eeveePointId } : {}),
    });
  }

  // 4.5 扫描交互式智能家电与机电节点（空净 / 洗烘 / 油烟机 / 冰箱 / 卫浴 / 网络）
  const appliances: SmartApplianceState[] = [];
  for (const item of compiled.resolvedItems) {
    const aid = item.asset.id;
    const isApplianceOrDevice =
      aid === 'air_purifier' ||
      aid === 'washer_dryer' ||
      aid === 'range_hood' ||
      aid === 'fridge_double' ||
      aid === 'shower_set' ||
      aid === 'toilet_standard' ||
      aid === 'wifi_ac_router' ||
      aid === 'wifi_ceiling_ap' ||
      aid === 'wifi_ap_panel' ||
      aid === 'smart_gateway' ||
      aid === 'network_panel';
    if (!isApplianceOrDevice) continue;
    const roomId = item.spec.roomId ?? compiled.spec.rooms[0]?.id ?? 'living_room';
    const roomName = compiled.roomMetrics.find((r) => r.id === roomId)?.name ?? '室内';
    if (aid === 'air_purifier') {
      appliances.push({
        id: `appliance_${item.spec.id}`,
        itemId: item.spec.id,
        roomId,
        kind: 'air_purifier',
        name: item.spec.label ?? `${roomName}空气净化器`,
        on: true,
        mode: 'auto',
        pm25: 12,
        ratedWatts: 42,
      });
    } else if (aid === 'washer_dryer') {
      appliances.push({
        id: `appliance_${item.spec.id}`,
        itemId: item.spec.id,
        roomId,
        kind: 'washer_dryer',
        name: item.spec.label ?? `${roomName}洗烘一体机`,
        on: false,
        mode: 'auto',
        ratedWatts: 480,
      });
    } else if (aid === 'range_hood') {
      appliances.push({
        id: `appliance_${item.spec.id}`,
        itemId: item.spec.id,
        roomId,
        kind: 'range_hood',
        name: item.spec.label ?? `${roomName}智能油烟机`,
        on: false,
        mode: 'auto',
        ratedWatts: 220,
      });
    } else if (aid === 'fridge_double') {
      appliances.push({
        id: `appliance_${item.spec.id}`,
        itemId: item.spec.id,
        roomId,
        kind: 'fridge_double',
        name: item.spec.label ?? `${roomName}双开门冰箱`,
        on: true,
        mode: 'auto',
        ratedWatts: 60,
      });
    } else if (aid === 'shower_set') {
      appliances.push({
        id: `appliance_${item.spec.id}`,
        itemId: item.spec.id,
        roomId,
        kind: 'shower_set',
        name: item.spec.label ?? `${roomName}淋浴花洒`,
        on: false,
        mode: 'auto',
        ratedWatts: 180,
      });
    } else if (aid === 'toilet_standard') {
      appliances.push({
        id: `appliance_${item.spec.id}`,
        itemId: item.spec.id,
        roomId,
        kind: 'toilet_standard',
        name: item.spec.label ?? `${roomName}智能马桶`,
        on: false,
        mode: 'auto',
        ratedWatts: 40,
      });
    } else {
      appliances.push({
        id: `appliance_${item.spec.id}`,
        itemId: item.spec.id,
        roomId,
        kind: 'network_node',
        name: item.spec.label ?? `${roomName}网络节点`,
        on: false,
        mode: 'auto',
        ratedWatts: aid === 'wifi_ac_router' ? 20 : 12,
      });
    }
  }

  // 4.6 扫描「人·车·家」壁挂式 EV 充电桩与车库新能源车辆
  const fallbackGarageRoom = compiled.spec.rooms.find((r) => isGarageRoom(r));
  for (const item of compiled.resolvedItems) {
    if (item.asset.id === 'ev_charger_wallbox') {
      const roomId = item.spec.roomId ?? fallbackGarageRoom?.id ?? compiled.spec.rooms[0]?.id ?? 'garage';
      const bayIndex: 1 | 2 = evChargers.length === 0 ? 1 : 2;
      evChargers.push({
        id: `ev_charger_${item.spec.id}`,
        itemId: item.spec.id,
        roomId,
        name: item.spec.label ?? `${bayIndex}号车位智能充电桩`,
        bayIndex,
        connected: true,
        charging: false,
        powerKw: 0,
        ratedKw: typeof item.spec.params?.ratedKw === 'number' ? item.spec.params.ratedKw : 11,
        socPct: bayIndex === 1 ? 68 : 82,
        targetSocPct: 90,
      });
    } else if (item.asset.id === 'car_sedan') {
      const roomId = item.spec.roomId ?? fallbackGarageRoom?.id ?? compiled.spec.rooms[0]?.id ?? 'garage';
      const bayIndex: 1 | 2 = vehicles.length === 0 ? 1 : 2;
      vehicles.push({
        id: `vehicle_${item.spec.id}`,
        itemId: item.spec.id,
        roomId,
        name: item.spec.label ?? `${bayIndex}号位新能源轿跑`,
        bayIndex,
        presence: 'parked_home',
        cabinPrecondition: 'off',
        targetCabinTempC: 24,
        headlightsOn: false,
      });
    }
  }

  const lightingDesignMode: LightingDesignMode =
    initialLightingMode ?? compiled.spec.meta.lightingDesignMode ?? 'main_light';
  const acDesignMode: AcDesignMode =
    initialAcMode ?? compiled.spec.meta.acDesignMode ?? 'central';

  const base: SmartHomeState = {
    activeScene: initialScene,
    lightingDesignMode,
    acDesignMode,
    baseboardStrip: {
      on: false,
      brightness: 0,
      ratedWatts: 0,
    },
    lightStrips,
    lights,
    curtains,
    acs,
    floorHeating,
    floorHeatingPipeVisible: false,
    tvs,
    appliances,
    garageDoors,
    evChargers,
    vehicles,
    security: {
      armMode: 'home_armed',
      locks,
      contacts,
      cameras,
      presence,
      hazards,
      activeAlert: null,
    },
    rooms,
    totalPowerW: STANDBY_WATTS,
    todayEnergyKwh: 8.1,
    hourlyEnergySeries: [0.42, 0.38, 0.55, 0.92, 1.18, 0.86, 1.45, 1.24],
  };

  return applySmartScene(base, initialScene, compiled);
}

/** 切换安防布防等级 */
export function applySecurityArmMode(
  state: SmartHomeState,
  armMode: SecurityArmMode
): SmartHomeState {
  const nextLocks = state.security.locks.map((l) => ({
    ...l,
    locked: armMode !== 'disarmed' ? true : l.locked,
  }));
  const nextCameras = state.security.cameras.map((cam) => {
    if (armMode === 'away_armed') return { ...cam, on: true };
    if (armMode === 'home_armed') return { ...cam, on: Boolean(cam.itemId) || cam.id.startsWith('cam_entry') };
    return { ...cam, on: false };
  });
  const nextContacts =
    armMode === 'disarmed'
      ? state.security.contacts
      : state.security.contacts.map((c) => ({ ...c, open: false }));

  return recomputeTelemetry({
    ...state,
    security: {
      ...state.security,
      armMode,
      locks: nextLocks,
      cameras: nextCameras,
      contacts: nextContacts,
    },
  });
}

/** 一键应用全屋场景联动（含灯光、窗帘、空调、电视与安防布防联动） */
export function applySmartScene(
  state: SmartHomeState,
  sceneId: SmartSceneId,
  compiled: CompiledFloorPlan
): SmartHomeState {
  const roomTypeMap = new Map(compiled.spec.rooms.map((r) => [r.id, r.type]));
  const poolRoomIds = new Set(
    compiled.spec.rooms.filter((r) => isSwimmingPoolRoom(r)).map((r) => r.id)
  );
  const garageRoomIds = new Set(
    compiled.spec.rooms.filter((r) => isGarageRoom(r)).map((r) => r.id)
  );

  const nextLights = state.lights.map((l) => {
    const rt = roomTypeMap.get(l.roomId);
    const isPool = poolRoomIds.has(l.roomId);
    if (sceneId === 'home') {
      if (isPool) return { ...l, on: true, brightness: 72, kelvin: 4500 };
      const lit =
        rt === 'living' ||
        rt === 'living_dining' ||
        rt === 'dining' ||
        rt === 'entry' ||
        rt === 'master_bedroom';
      return {
        ...l,
        on: lit,
        // 无主灯暖光层次：客餐厅 3000K 主次分明、玄关 2900K 迎宾、主卧 2750K 静谧温润（杜绝大面积发白过曝）
        brightness: rt === 'master_bedroom' ? 54 : rt === 'entry' ? 66 : 74,
        kelvin: rt === 'master_bedroom' ? 2750 : rt === 'entry' ? 2900 : 3000,
      };
    }
    if (sceneId === 'warm_vibe') {
      if (isPool) return { ...l, on: true, brightness: 64, kelvin: 4200 };
      // 暖居氛围：2700K 深邃暖琥珀，仅开核心活动区低照度重点光，让暗藏灯带与明暗层次唱主角
      const lit =
        rt === 'living' ||
        rt === 'living_dining' ||
        rt === 'dining' ||
        rt === 'master_bedroom' ||
        rt === 'entry';
      const b =
        rt === 'dining' ? 56 : rt === 'living' || rt === 'living_dining' ? 46 : rt === 'entry' ? 42 : 34;
      return { ...l, on: lit, brightness: b, kelvin: 2700 };
    }
    if (sceneId === 'soft_glow') {
      if (isPool) return { ...l, on: true, brightness: 76, kelvin: 4500 };
      // 柔光氛围：3300K~3500K 奶白疗愈画廊感，客餐卧与多功能房均保持温和柔亮
      const lit =
        rt === 'living' ||
        rt === 'living_dining' ||
        rt === 'dining' ||
        rt === 'master_bedroom' ||
        rt === 'study' ||
        rt === 'entry';
      const b =
        rt === 'study' ? 72 : rt === 'living' || rt === 'living_dining' ? 66 : rt === 'dining' ? 64 : 54;
      const k = rt === 'master_bedroom' ? 3200 : rt === 'study' ? 3500 : 3400;
      return { ...l, on: lit, brightness: b, kelvin: k };
    }
    if (sceneId === 'cinema') {
      // 家庭影院观影氛围：杜绝全屋熄灭漆黑一片，保留低亮 2700K 暖色观影柔光与动线微光，配合高对比电视屏与灯带
      if (isPool) return { ...l, on: true, brightness: 48, kelvin: 4500 };
      const isLivingZone = rt === 'living' || rt === 'living_dining';
      const isSupportZone = rt === 'entry' || rt === 'dining' || rt === 'hallway';
      return {
        ...l,
        on: isLivingZone || isSupportZone,
        brightness: isLivingZone ? 26 : 24,
        kelvin: 2700,
      };
    }
    if (sceneId === 'bright') {
      return { ...l, on: true, brightness: 96, kelvin: 4500 };
    }
    if (sceneId === 'night') {
      if (isPool) return { ...l, on: true, brightness: 36, kelvin: 4500 };
      return { ...l, on: rt === 'bathroom', brightness: 35, kelvin: 2700 };
    }
    return { ...l, on: false };
  });

  // 影院防全黑兜底：任意自定义户型即便缺少标准客餐/玄关房型，仍保留 1 路低亮暖光避免「灯 0 开」漆黑
  if (sceneId === 'cinema' && nextLights.length > 0 && !nextLights.some((l) => l.on)) {
    const fallbackIdx = nextLights.findIndex((l) => !garageRoomIds.has(l.roomId));
    const idx = fallbackIdx >= 0 ? fallbackIdx : 0;
    nextLights[idx] = { ...nextLights[idx], on: true, brightness: 26, kelvin: 2700 };
  }

  const nextCurtains = state.curtains.map((c) => {
    if (sceneId === 'home') return { ...c, openPercent: 68 };
    if (sceneId === 'warm_vibe') return { ...c, openPercent: 20 };
    if (sceneId === 'soft_glow') return { ...c, openPercent: 48 };
    if (sceneId === 'bright') return { ...c, openPercent: 100 };
    return { ...c, openPercent: 0 };
  });

  const nextAcs = state.acs.map((ac) => {
    const rt = roomTypeMap.get(ac.roomId);
    if (sceneId === 'home') {
      return { ...ac, on: rt === 'living' || rt === 'living_dining', mode: 'cool' as AcMode, targetTemp: 24 };
    }
    if (sceneId === 'warm_vibe') {
      // 暖居模式改由水地暖柔和供暖，关闭制冷空调避免冷热冲突
      return { ...ac, on: false, mode: 'heat' as AcMode, targetTemp: 24 };
    }
    if (sceneId === 'soft_glow') {
      return {
        ...ac,
        on: rt === 'living' || rt === 'living_dining' || rt === 'master_bedroom',
        mode: 'cool' as AcMode,
        targetTemp: 25,
      };
    }
    if (sceneId === 'cinema') {
      return { ...ac, on: rt === 'living' || rt === 'living_dining', mode: 'cool' as AcMode, targetTemp: 23 };
    }
    if (sceneId === 'bright') {
      return { ...ac, on: rt === 'living' || rt === 'living_dining', mode: 'cool' as AcMode, targetTemp: 25 };
    }
    if (sceneId === 'night') {
      return { ...ac, on: rt === 'master_bedroom', mode: 'cool' as AcMode, targetTemp: 26 };
    }
    return { ...ac, on: false };
  });

  const nextFloorHeating = state.floorHeating.map((fh) => {
    const rt = roomTypeMap.get(fh.roomId);
    if (sceneId === 'warm_vibe') {
      const on =
        rt === 'living' ||
        rt === 'living_dining' ||
        rt === 'dining' ||
        rt === 'master_bedroom';
      const targetTemp = rt === 'master_bedroom' ? 23 : 24;
      return {
        ...fh,
        on,
        targetTemp,
        waterTempC: computeFloorHeatingWaterTemp(on, targetTemp),
      };
    }
    return {
      ...fh,
      on: false,
      waterTempC: computeFloorHeatingWaterTemp(false, fh.targetTemp),
    };
  });

  const nextTvs = state.tvs.map((tv) => ({
    ...tv,
    on:
      sceneId === 'cinema' ||
      sceneId === 'home' ||
      sceneId === 'warm_vibe' ||
      sceneId === 'soft_glow',
  }));

  // 无主灯、暖居、家庭影院与起夜场景保留柔和低位踢脚线暖光（影院营造墙脚观影层次，防全黑）
  const nextStrip =
    sceneId === 'home' && state.lightingDesignMode === 'no_main_light'
      ? { ...state.baseboardStrip, on: true, brightness: 36, ratedWatts: 12 }
      : sceneId === 'warm_vibe'
        ? { ...state.baseboardStrip, on: true, brightness: 48, ratedWatts: 16 }
        : sceneId === 'cinema'
          ? { ...state.baseboardStrip, on: true, brightness: 46, ratedWatts: 14 }
          : sceneId === 'night'
            ? { ...state.baseboardStrip, on: true, brightness: 26, ratedWatts: 10 }
            : { ...state.baseboardStrip, on: false, brightness: 0, ratedWatts: 0 };

  const nextAppliances = state.appliances.map((app) => {
    if (sceneId === 'away') {
      return {
        ...app,
        on: false,
        mode: app.kind === 'fridge_double' || app.kind === 'network_node' ? ('quiet' as const) : app.mode,
        pm25: app.kind === 'air_purifier' ? 38 : app.pm25,
      };
    }
    if (app.kind === 'air_purifier') {
      const on =
        sceneId === 'home' ||
        sceneId === 'warm_vibe' ||
        sceneId === 'bright' ||
        sceneId === 'soft_glow';
      return {
        ...app,
        on,
        mode: sceneId === 'night' ? ('quiet' as const) : ('auto' as const),
        pm25: on ? 12 : 34,
      };
    }
    if (app.kind === 'fridge_double') {
      return {
        ...app,
        on: true,
        mode: 'auto' as const,
      };
    }
    if (app.kind === 'toilet_standard') {
      return {
        ...app,
        on: sceneId === 'night',
        mode: sceneId === 'night' ? ('quiet' as const) : ('auto' as const),
      };
    }
    return app;
  });

  const nextLightStrips = state.lightStrips.map((strip) => {
    if (sceneId === 'home') {
      if (strip.zone === 'ceiling_cove') {
        return {
          ...strip,
          on: true,
          brightness: state.lightingDesignMode === 'no_main_light' ? 82 : 68,
          kelvin: 2900,
        };
      }
      if (strip.zone === 'tv_backdrop') {
        return { ...strip, on: true, brightness: 78, kelvin: 2700 };
      }
      if (strip.zone === 'bed_headboard') {
        return { ...strip, on: true, brightness: 68, kelvin: 2700 };
      }
      return { ...strip, on: true, brightness: 76, kelvin: 2850 };
    }
    if (sceneId === 'warm_vibe') {
      if (strip.zone === 'tv_backdrop') return { ...strip, on: true, brightness: 94, kelvin: 2700 };
      if (strip.zone === 'ceiling_cove') return { ...strip, on: true, brightness: 90, kelvin: 2800 };
      if (strip.zone === 'bed_headboard') return { ...strip, on: true, brightness: 86, kelvin: 2700 };
      return { ...strip, on: true, brightness: 92, kelvin: 2800 };
    }
    if (sceneId === 'soft_glow') {
      if (strip.zone === 'ceiling_cove') return { ...strip, on: true, brightness: 92, kelvin: 3400 };
      if (strip.zone === 'bed_headboard') return { ...strip, on: true, brightness: 84, kelvin: 3200 };
      if (strip.zone === 'cabinet_under') return { ...strip, on: true, brightness: 90, kelvin: 3400 };
      return { ...strip, on: true, brightness: 78, kelvin: 3300 };
    }
    if (sceneId === 'cinema') {
      if (strip.zone === 'tv_backdrop') return { ...strip, on: true, brightness: 88, kelvin: 2700 };
      if (strip.zone === 'ceiling_cove') return { ...strip, on: true, brightness: 46, kelvin: 2700 };
      if (strip.zone === 'cabinet_under') return { ...strip, on: true, brightness: 40, kelvin: 2700 };
      if (strip.zone === 'bed_headboard') return { ...strip, on: true, brightness: 28, kelvin: 2700 };
      return { ...strip, on: false };
    }
    if (sceneId === 'bright') {
      return { ...strip, on: true, brightness: 92, kelvin: 4000 };
    }
    if (sceneId === 'night') {
      if (strip.zone === 'bed_headboard') return { ...strip, on: true, brightness: 42, kelvin: 2700 };
      if (strip.zone === 'cabinet_under') return { ...strip, on: true, brightness: 34, kelvin: 2700 };
      return { ...strip, on: false };
    }
    return { ...strip, on: false };
  });

  const targetArm: SecurityArmMode =
    sceneId === 'away' ? 'away_armed' : sceneId === 'night' ? 'home_armed' : 'home_armed';

  const nextPresence = state.security.presence.map((p) => {
    const rt = roomTypeMap.get(p.roomId);
    if (sceneId === 'away') return { ...p, occupied: false };
    if (sceneId === 'night') return { ...p, occupied: rt === 'master_bedroom' };
    return { ...p, occupied: rt === 'living' || rt === 'living_dining' };
  });

  const nextGarageDoors =
    sceneId === 'away'
      ? state.garageDoors.map((gd) => ({ ...gd, openPercent: 0 }))
      : state.garageDoors;

  const nextEvChargers =
    sceneId === 'away'
      ? state.evChargers.map((ch) => ({ ...ch, charging: false, powerKw: 0 }))
      : state.evChargers;

  const nextVehicles =
    sceneId === 'away'
      ? state.vehicles.map((v) => ({
          ...v,
          cabinPrecondition: 'off' as const,
          headlightsOn: false,
        }))
      : state.vehicles;

  const armed = applySecurityArmMode(
    {
      ...state,
      activeScene: sceneId,
      baseboardStrip: nextStrip,
      lightStrips: nextLightStrips,
      lights: nextLights,
      curtains: nextCurtains,
      acs: nextAcs,
      floorHeating: nextFloorHeating,
      tvs: nextTvs,
      appliances: nextAppliances,
      garageDoors: nextGarageDoors,
      evChargers: nextEvChargers,
      vehicles: nextVehicles,
      security: {
        ...state.security,
        presence: nextPresence,
        hazards: state.security.hazards.map((h) => ({ ...h, triggered: false })),
      },
    },
    targetArm
  );

  return { ...armed, activeScene: sceneId };
}

export function kelvinToHex(kelvin: number): number {
  if (kelvin <= 2750) return 0xffc685; // 2700K 琥珀暖金（床头/电视背墙/踢脚线微光）
  if (kelvin <= 2900) return 0xffd19b; // 2850K-2900K 温润暖光（吊顶暗藏灯槽/柜底）
  if (kelvin <= 3150) return 0xffdba8; // 3000K 高级无主灯主光（防眩筒射灯）
  if (kelvin <= 3700) return 0xffe8cb;
  if (kelvin <= 4600) return 0xf8f6f2;
  return 0xe6f2ff;
}
