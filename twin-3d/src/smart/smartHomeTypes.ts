import type { AcDesignMode, LightingDesignMode } from '../core/types';
export type { AcDesignMode, LightingDesignMode };

export type SmartSceneId = 'home' | 'warm_vibe' | 'soft_glow' | 'cinema' | 'bright' | 'night' | 'away';
export type AcMode = 'cool' | 'heat' | 'fan';
export type SecurityArmMode = 'disarmed' | 'home_armed' | 'away_armed';
export type SmartLightStripZone = 'ceiling_cove' | 'tv_backdrop' | 'bed_headboard' | 'cabinet_under';
export type VehiclePresenceState = 'parked_home' | 'arriving' | 'departing' | 'away';
export type VehiclePreconditionMode = 'off' | 'cooling' | 'heating';
export type SmartApplianceKind =
  | 'air_purifier' | 'washer_dryer' | 'range_hood' | 'fridge_double'
  | 'shower_set' | 'toilet_standard' | 'network_node';

export interface SmartLightStripState {
  id: string; roomId: string; zone: SmartLightStripZone; name: string;
  on: boolean; brightness: number; kelvin: number; ratedWatts: number;
  itemId?: string; itemIds?: string[]; eeveePointId?: string;
}

export interface SmartLightState {
  id: string; roomId: string; name: string; on: boolean;
  brightness: number; kelvin: number; ratedWatts: number; itemId?: string;
}

export interface SmartCurtainState {
  id: string; roomId: string; openingId: string; name: string; openPercent: number;
}

export interface SmartAcState {
  id: string; roomId: string; name: string; on: boolean;
  mode: AcMode; targetTemp: number; ratedWatts: number; itemId?: string;
}

export interface SmartFloorHeatingZoneState {
  id: string; roomId: string; name: string; on: boolean;
  targetTemp: number; waterTempC: number; ratedWatts: number;
}

export interface SmartTvState {
  id: string; roomId: string; itemId: string; name: string; on: boolean; ratedWatts: number;
}

export interface SmartGarageDoorState {
  id: string; openingId: string; roomId: string; name: string; openPercent: number;
}

export interface SmartEvChargerState {
  id: string; itemId: string; roomId: string; name: string; bayIndex: 1 | 2;
  connected: boolean; charging: boolean; powerKw: number; ratedKw: number;
  socPct: number; targetSocPct: number;
}

export interface SmartVehicleState {
  id: string; itemId: string; roomId: string; name: string; bayIndex: 1 | 2;
  presence: VehiclePresenceState; cabinPrecondition: VehiclePreconditionMode;
  targetCabinTempC: number; headlightsOn: boolean;
}

export interface SmartApplianceState {
  id: string; itemId: string; roomId: string; kind: SmartApplianceKind; name: string;
  on: boolean; mode: 'auto' | 'boost' | 'quiet'; pm25?: number; ratedWatts: number;
}

export interface SmartLockState {
  id: string; roomId: string; openingId: string; name: string; locked: boolean; batteryPct: number; itemId?: string;
}

export interface DoorWindowSensorState {
  id: string; roomId: string; openingId: string; name: string; kind: 'door' | 'window'; open: boolean;
}

export interface SecurityCameraState {
  id: string; roomId: string; name: string; on: boolean;
  positionMm: [number, number]; facingDeg: number; fovDeg: number; rangeMm: number;
  motionDetected: boolean; itemId?: string;
}

export interface PresenceSensorState {
  id: string; roomId: string; name: string; occupied: boolean;
}

export interface HazardSensorState {
  id: string; roomId: string; name: string; kind: 'smoke' | 'water_leak'; triggered: boolean;
}

export interface SmartSecurityState {
  armMode: SecurityArmMode;
  locks: SmartLockState[];
  contacts: DoorWindowSensorState[];
  cameras: SecurityCameraState[];
  presence: PresenceSensorState[];
  hazards: HazardSensorState[];
  activeAlert: { kind: 'intrusion' | 'water_leak' | 'smoke'; message: string; roomId: string } | null;
}

export interface RoomEnvironmentTelemetry {
  roomId: string; roomName: string; tempC: number; humidityPct: number; pm25: number;
}

export interface CommandRejectionInfo {
  commandType: 'vehicle.precondition'; entityId: string; code: 'GARAGE_DOOR_OPEN';
  reason: string; doorOpenPercent: number; timestamp: number;
}

export interface SmartHomeState {
  activeScene: SmartSceneId | 'custom';
  lightingDesignMode: LightingDesignMode;
  acDesignMode: AcDesignMode;
  baseboardStrip: { on: boolean; brightness: number; ratedWatts: number };
  lightStrips: SmartLightStripState[];
  lights: SmartLightState[];
  curtains: SmartCurtainState[];
  acs: SmartAcState[];
  floorHeating: SmartFloorHeatingZoneState[];
  floorHeatingPipeVisible: boolean;
  tvs: SmartTvState[];
  appliances: SmartApplianceState[];
  garageDoors: SmartGarageDoorState[];
  evChargers: SmartEvChargerState[];
  vehicles: SmartVehicleState[];
  lastCommandRejection?: CommandRejectionInfo | null;
  security: SmartSecurityState;
  rooms: Record<string, RoomEnvironmentTelemetry>;
  totalPowerW: number;
  todayEnergyKwh: number;
  hourlyEnergySeries: number[];
}

export interface SmartScenePresetMeta {
  id: SmartSceneId; nameZh: string; nameEn: string; description: string;
}
