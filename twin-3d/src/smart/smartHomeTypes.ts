import type { AcDesignMode, LightingDesignMode } from '../core/types';

export type { AcDesignMode, LightingDesignMode };

export type SmartSceneId =
  | 'home'
  | 'warm_vibe'
  | 'soft_glow'
  | 'cinema'
  | 'bright'
  | 'night'
  | 'away';

export type AcMode = 'cool' | 'heat' | 'fan';

export type SecurityArmMode = 'disarmed' | 'home_armed' | 'away_armed';

/** 建筑暗藏线性灯带分区类型 */
export type SmartLightStripZone =
  | 'ceiling_cove'
  | 'tv_backdrop'
  | 'bed_headboard'
  | 'cabinet_under';

/** 建筑暗藏线性灯带独立控光状态 */
export interface SmartLightStripState {
  id: string;
  roomId: string;
  zone: SmartLightStripZone;
  name: string;
  on: boolean;
  /** 亮度 10 ~ 100 */
  brightness: number;
  /** 色温 2700K ~ 5000K */
  kelvin: number;
  /** 满载额定功率 (W) */
  ratedWatts: number;
  /** 若由 Eevee pointMap 真实灯带点位投影，关联主段 itemId、全量拐段 itemIds 与点位 ID */
  itemId?: string;
  itemIds?: string[];
  eeveePointId?: string;
}

export interface SmartLightState {
  id: string;
  roomId: string;
  name: string;
  on: boolean;
  /** 亮度 10 ~ 100 */
  brightness: number;
  /** 色温 2700K (暖琥珀) ~ 6000K (冷白) */
  kelvin: number;
  /** 满载额定功率 (W) */
  ratedWatts: number;
  itemId?: string;
}

export interface SmartCurtainState {
  id: string;
  roomId: string;
  openingId: string;
  name: string;
  /** 开合度：0 = 完全关闭，100 = 完全拉开 */
  openPercent: number;
}

export interface SmartAcState {
  id: string;
  roomId: string;
  name: string;
  on: boolean;
  mode: AcMode;
  targetTemp: number;
  ratedWatts: number;
  itemId?: string;
}

/** 全屋水地暖分区温控状态 */
export interface SmartFloorHeatingZoneState {
  id: string;
  roomId: string;
  name: string;
  on: boolean;
  /** 目标室温 16 ~ 30°C */
  targetTemp: number;
  /** 盘管实时供水温度 (°C)，采暖时自动推演在 34~48°C 区间 */
  waterTempC: number;
  /** 等效热负荷/采暖电辅功率 (W) */
  ratedWatts: number;
}

export interface SmartTvState {
  id: string;
  roomId: string;
  itemId: string;
  name: string;
  on: boolean;
  ratedWatts: number;
}

/** 电动分段式卷帘车库门状态 */
export interface SmartGarageDoorState {
  id: string;
  openingId: string;
  roomId: string;
  name: string;
  /** 开合度：0 = 完全关闭，100 = 完全升起收折于顶轨 */
  openPercent: number;
}

/** 壁挂式 EV 智能充电桩状态 */
export interface SmartEvChargerState {
  id: string;
  itemId: string;
  roomId: string;
  name: string;
  bayIndex: 1 | 2;
  connected: boolean;
  charging: boolean;
  /** 实时输出功率 (kW)，支持 7kW / 11kW，停止充电时归 0 */
  powerKw: number;
  /** 额定最大输出功率 (kW) */
  ratedKw: number;
  socPct: number;
  targetSocPct: number;
}

export type VehiclePresenceState = 'parked_home' | 'arriving' | 'departing' | 'away';
export type VehiclePreconditionMode = 'off' | 'cooling' | 'heating';

/** 「人·车·家」智能新能源车辆状态 */
export interface SmartVehicleState {
  id: string;
  itemId: string;
  roomId: string;
  name: string;
  bayIndex: 1 | 2;
  presence: VehiclePresenceState;
  cabinPrecondition: VehiclePreconditionMode;
  targetCabinTempC: number;
  headlightsOn: boolean;
}

export type SmartApplianceKind =
  | 'air_purifier'
  | 'washer_dryer'
  | 'range_hood'
  | 'fridge_double'
  | 'shower_set'
  | 'toilet_standard'
  | 'network_node';

/** 交互式智能家电与机电设备状态（空净 / 洗烘 / 油烟机 / 冰箱 / 卫浴 / 网络节点） */
export interface SmartApplianceState {
  id: string;
  itemId: string;
  roomId: string;
  kind: SmartApplianceKind;
  name: string;
  on: boolean;
  mode: 'auto' | 'boost' | 'quiet';
  pm25?: number;
  ratedWatts: number;
}

/** 智能门锁 */
export interface SmartLockState {
  id: string;
  roomId: string;
  openingId: string;
  name: string;
  locked: boolean;
  batteryPct: number;
}

/** 门窗磁传感器 */
export interface DoorWindowSensorState {
  id: string;
  roomId: string;
  openingId: string;
  name: string;
  kind: 'door' | 'window';
  open: boolean;
}

/** 智能监控摄像头（带 3D 巡航视锥） */
export interface SecurityCameraState {
  id: string;
  roomId: string;
  name: string;
  on: boolean;
  /** 摄像头平面坐标与朝向（mm / 度） */
  positionMm: [number, number];
  facingDeg: number;
  fovDeg: number;
  rangeMm: number;
  motionDetected: boolean;
  /** 若由 Eevee pointMap 投影创建，关联对应的 3D ItemSpec ID */
  itemId?: string;
}

/** 毫米波人体存在传感器 */
export interface PresenceSensorState {
  id: string;
  roomId: string;
  name: string;
  occupied: boolean;
}

/** 环境安全传感器（烟感 / 水浸） */
export interface HazardSensorState {
  id: string;
  roomId: string;
  name: string;
  kind: 'smoke' | 'water_leak';
  triggered: boolean;
}

export interface SmartSecurityState {
  armMode: SecurityArmMode;
  locks: SmartLockState[];
  contacts: DoorWindowSensorState[];
  cameras: SecurityCameraState[];
  presence: PresenceSensorState[];
  hazards: HazardSensorState[];
  /** 当前是否存在安防或环境告警 */
  activeAlert: {
    kind: 'intrusion' | 'water_leak' | 'smoke';
    message: string;
    roomId: string;
  } | null;
}

export interface RoomEnvironmentTelemetry {
  roomId: string;
  roomName: string;
  tempC: number;
  humidityPct: number;
  pm25: number;
}

export interface CommandRejectionInfo {
  commandType: 'vehicle.precondition';
  entityId: string;
  code: 'GARAGE_DOOR_OPEN';
  reason: string;
  doorOpenPercent: number;
  timestamp: number;
}

export interface SmartHomeState {
  activeScene: SmartSceneId | 'custom';
  /** 照明方案参数：有主灯 / 无主灯（无主灯隐藏传统吸顶主灯，改用防眩筒射灯 + 磁吸轨道 + 线性灯带） */
  lightingDesignMode: LightingDesignMode;
  /** 空调方案参数：中央空调（隐藏线性出风口） / 挂机空调（壁挂式分体室内机） */
  acDesignMode: AcDesignMode;
  baseboardStrip: {
    on: boolean;
    brightness: number;
    ratedWatts: number;
  };
  /** 建筑级分区暗藏线性灯带（吊顶回型灯槽 / 电视背景墙 / 卧室床头 / 厨玄柜底） */
  lightStrips: SmartLightStripState[];
  lights: SmartLightState[];
  curtains: SmartCurtainState[];
  acs: SmartAcState[];
  /** 全屋水地暖分区温控列表 */
  floorHeating: SmartFloorHeatingZoneState[];
  /** 是否透视展示全屋地暖盘管铺设走向（开启任意分区采暖时会自动亮显该区热力盘管） */
  floorHeatingPipeVisible: boolean;
  tvs: SmartTvState[];
  /** 全屋交互式智能家电列表（空气净化器 / 洗衣机 / 油烟机） */
  appliances: SmartApplianceState[];
  /** 「人·车·家」电动分段式卷帘车库门列表 */
  garageDoors: SmartGarageDoorState[];
  /** 「人·车·家」壁挂式 EV 充电桩列表 */
  evChargers: SmartEvChargerState[];
  /** 「人·车·家」车库智能新能源车辆列表 */
  vehicles: SmartVehicleState[];
  /** 最近一次被引擎侧安全门禁拒绝的指令（例如车库门未关闭时拒绝座舱预温） */
  lastCommandRejection?: CommandRejectionInfo | null;
  security: SmartSecurityState;
  rooms: Record<string, RoomEnvironmentTelemetry>;
  totalPowerW: number;
  todayEnergyKwh: number;
  hourlyEnergySeries: number[];
}

export interface SmartScenePresetMeta {
  id: SmartSceneId;
  nameZh: string;
  nameEn: string;
  description: string;
}
