import { clamp } from '../core/geometryUtils';
import type { StudioTheme, WeatherType } from '../core/types';
import type { EeveeTransportAdapter } from '../sdk/FloorPlanStudioEngine';
import type { EeveeDeviceCommand } from '../smart/eeveeBridge';
import type { AcMode, SecurityArmMode, SmartSceneId } from '../smart/smartHomeTypes';
import { EntityBindingRegistry } from './entityBinding';
import { EEVEE_PROTOCOL_VERSION, type EeveeInboundMessage, type EeveeOutboundMessage } from './protocol';

export interface HaEntityState {
  entity_id: string;
  state: string;
  attributes?: Record<string, unknown>;
  last_changed?: string;
  last_updated?: string;
}

export interface HaServiceCall {
  domain: string;
  service: string;
  target?: { entity_id: string | string[] };
  service_data?: Record<string, unknown>;
}

export interface HaRoomClimateSensorMap {
  temp?: string;
  humidity?: string;
  pm25?: string;
}

export interface HaTranslatorOptions {
  bindings?: EntityBindingRegistry | Record<string, string>;
  sceneEntityMap?: Partial<Record<SmartSceneId, string>>;
  alarmEntityId?: string;
  wholeHomePowerEntityId?: string;
  wholeHomeEnergyEntityId?: string;
  roomClimateSensors?: Record<string, HaRoomClimateSensorMap>;
}

export interface EeveeCommandAckMessage {
  protocol?: typeof EEVEE_PROTOCOL_VERSION;
  kind: 'eevee:command_ack';
  requestId: string;
  ok: boolean;
  error?: string;
}

export type HomeAssistantTransportStatus =
  | 'connecting'
  | 'authenticating'
  | 'ready'
  | 'reconnecting'
  | 'closed';

/** 与浏览器原生 WebSocket 及测试 Mock 均兼容的最小 WebSocket 抽象接口 */
export interface HaMinimalWebSocket {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  onopen: ((ev: any) => any) | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  onmessage: ((ev: any) => any) | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  onclose: ((ev: any) => any) | null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  onerror: ((ev: any) => any) | null;
}

export interface HomeAssistantWebSocketTransportOptions extends HaTranslatorOptions {
  url: string;
  accessToken: string;
  reconnect?: boolean;
  initialRetryMs?: number;
  maxRetryMs?: number;
  maxQueueSize?: number;
  onStatusChange?: (status: HomeAssistantTransportStatus) => void;
  onError?: (error: string) => void;
  WebSocketCtor?: new (url: string) => HaMinimalWebSocket;
}

type RoomTelemetryPatch = { tempC?: number; humidityPct?: number; pm25?: number };

const WS_READY_STATE_OPEN = 1;
const DEFAULT_WS_INITIAL_RETRY_MS = 1000;
const DEFAULT_WS_MAX_RETRY_MS = 30_000;
const DEFAULT_WS_MAX_QUEUE_SIZE = 50;
const DEFAULT_ALARM_ENTITY_ID = 'alarm_control_panel.home';

const CONTACT_DEVICE_CLASSES = new Set(['door', 'window', 'opening', 'garage_door']);
const PRESENCE_DEVICE_CLASSES = new Set(['occupancy', 'motion', 'presence', 'moving']);
const HAZARD_DEVICE_CLASSES = new Set([
  'smoke',
  'moisture',
  'gas',
  'carbon_monoxide',
  'safety',
  'heat',
]);

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isUnavailableState(state: string): boolean {
  return state === 'unavailable' || state === 'unknown';
}

function resolveBindingRegistry(
  bindings?: EntityBindingRegistry | Record<string, string>
): EntityBindingRegistry | undefined {
  if (!bindings) return undefined;
  if (bindings instanceof EntityBindingRegistry) return bindings;
  return new EntityBindingRegistry(bindings);
}

function getEntityDomain(entityId: string): string {
  const dotIndex = entityId.indexOf('.');
  return dotIndex > 0 ? entityId.slice(0, dotIndex) : '';
}

function resolveLightKelvin(attrs: Record<string, unknown>): number | undefined {
  if (isFiniteNumber(attrs.color_temp_kelvin) && attrs.color_temp_kelvin > 0) {
    return clamp(Math.round(attrs.color_temp_kelvin), 2000, 7000);
  }
  if (isFiniteNumber(attrs.color_temp) && attrs.color_temp > 0) {
    return clamp(Math.round(1_000_000 / attrs.color_temp), 2000, 7000);
  }
  return undefined;
}

function resolveClimateRoomKey(entityId: string, registry?: EntityBindingRegistry): string {
  const twinId = registry?.toTwinId(entityId);
  if (!twinId || twinId === entityId) return entityId;
  if (twinId.startsWith('climate_')) return twinId.slice('climate_'.length);
  if (twinId.startsWith('ac_central_')) return twinId.slice('ac_central_'.length);
  if (twinId.startsWith('ac_')) return twinId.slice('ac_'.length);
  return entityId;
}

function mergeRoomTelemetry(
  rooms: Record<string, RoomTelemetryPatch>,
  roomId: string,
  patch: RoomTelemetryPatch
): void {
  if (
    patch.tempC === undefined &&
    patch.humidityPct === undefined &&
    patch.pm25 === undefined
  ) {
    return;
  }
  const existing = rooms[roomId];
  rooms[roomId] = {
    ...(existing ?? {}),
    ...(patch.tempC !== undefined ? { tempC: patch.tempC } : {}),
    ...(patch.humidityPct !== undefined ? { humidityPct: patch.humidityPct } : {}),
    ...(patch.pm25 !== undefined ? { pm25: patch.pm25 } : {}),
  };
}

function translateLightEntity(
  entityId: string,
  state: string,
  attrs: Record<string, unknown>,
  registry?: EntityBindingRegistry
): EeveeDeviceCommand | null {
  if (isUnavailableState(state)) return null;
  if (state !== 'on' && state !== 'off') return null;

  const on = state === 'on';
  const brightness = isFiniteNumber(attrs.brightness)
    ? clamp(Math.round((attrs.brightness / 255) * 100), 0, 100)
    : undefined;

  const twinId = registry?.toTwinId(entityId);
  if (twinId === 'baseboard_strip' || entityId === 'baseboard_strip') {
    return {
      type: 'baseboard',
      on,
      ...(brightness !== undefined ? { brightness } : {}),
    };
  }

  const kelvin = resolveLightKelvin(attrs);
  if (twinId?.startsWith('strip_') || entityId.startsWith('strip_')) {
    return {
      type: 'light_strip',
      id: entityId,
      on,
      ...(brightness !== undefined ? { brightness } : {}),
      ...(kelvin !== undefined ? { kelvin } : {}),
    };
  }

  return {
    type: 'light',
    id: entityId,
    on,
    ...(brightness !== undefined ? { brightness } : {}),
    ...(kelvin !== undefined ? { kelvin } : {}),
  };
}

function translateCoverEntity(
  entityId: string,
  state: string,
  attrs: Record<string, unknown>,
  registry?: EntityBindingRegistry
): EeveeDeviceCommand | null {
  if (isUnavailableState(state)) return null;

  let openPercent: number | undefined;
  if (isFiniteNumber(attrs.current_position)) {
    openPercent = clamp(attrs.current_position, 0, 100);
  } else if (state === 'open' || state === 'opening') {
    openPercent = 100;
  } else if (state === 'closed' || state === 'closing') {
    openPercent = 0;
  }

  if (openPercent === undefined) return null;
  const deviceClass =
    typeof attrs.device_class === 'string' ? attrs.device_class.toLowerCase() : '';
  const twinId = registry?.toTwinId(entityId) ?? '';
  if (
    deviceClass === 'garage' ||
    twinId.startsWith('garage_door_') ||
    entityId.toLowerCase().includes('garage')
  ) {
    return {
      type: 'garage_door',
      id: entityId,
      openPercent,
    };
  }
  return {
    type: 'curtain',
    id: entityId,
    openPercent,
  };
}

function translateClimateEntity(
  entityId: string,
  state: string,
  attrs: Record<string, unknown>,
  registry: EntityBindingRegistry | undefined,
  rooms: Record<string, RoomTelemetryPatch>
): EeveeDeviceCommand | null {
  if (isUnavailableState(state)) return null;

  let on: boolean | undefined;
  let mode: AcMode | undefined;

  if (state === 'off') {
    on = false;
  } else if (state === 'cool') {
    on = true;
    mode = 'cool';
  } else if (state === 'heat') {
    on = true;
    mode = 'heat';
  } else if (state === 'fan_only') {
    on = true;
    mode = 'fan';
  } else if (state === 'heat_cool' || state === 'auto' || state === 'dry') {
    on = true;
    mode = 'cool';
  }

  const roomPatch: RoomTelemetryPatch = {};
  if (isFiniteNumber(attrs.current_temperature)) {
    roomPatch.tempC = attrs.current_temperature;
  }
  if (isFiniteNumber(attrs.current_humidity)) {
    roomPatch.humidityPct = clamp(attrs.current_humidity, 0, 100);
  }
  if (roomPatch.tempC !== undefined || roomPatch.humidityPct !== undefined) {
    const roomKey = resolveClimateRoomKey(entityId, registry);
    mergeRoomTelemetry(rooms, roomKey, roomPatch);
  }

  if (on === undefined) return null;

  const targetTemp = isFiniteNumber(attrs.temperature)
    ? clamp(attrs.temperature, 16, 30)
    : undefined;

  return {
    type: 'ac',
    id: entityId,
    on,
    ...(mode !== undefined ? { mode } : {}),
    ...(targetTemp !== undefined ? { targetTemp } : {}),
  };
}

function translateBinarySensorEntity(
  entityId: string,
  state: string,
  attrs: Record<string, unknown>,
  registry?: EntityBindingRegistry
): EeveeDeviceCommand | null {
  if (state !== 'on' && state !== 'off') return null;

  const active = state === 'on';
  const deviceClass =
    typeof attrs.device_class === 'string' ? attrs.device_class.toLowerCase() : '';

  if (CONTACT_DEVICE_CLASSES.has(deviceClass)) {
    return { type: 'security.contact', id: entityId, open: active };
  }
  if (PRESENCE_DEVICE_CLASSES.has(deviceClass)) {
    return { type: 'security.presence', id: entityId, occupied: active };
  }
  if (HAZARD_DEVICE_CLASSES.has(deviceClass)) {
    return { type: 'security.hazard', id: entityId, triggered: active };
  }

  const twinId = registry?.toTwinId(entityId) ?? '';
  if (twinId.startsWith('contact_')) {
    return { type: 'security.contact', id: entityId, open: active };
  }
  if (twinId.startsWith('presence_')) {
    return { type: 'security.presence', id: entityId, occupied: active };
  }
  if (
    twinId.startsWith('hazard_') ||
    twinId.startsWith('leak_') ||
    twinId.startsWith('smoke_')
  ) {
    return { type: 'security.hazard', id: entityId, triggered: active };
  }

  return null;
}

function translateAlarmEntity(state: string): EeveeDeviceCommand | null {
  let armMode: SecurityArmMode | undefined;
  if (state === 'armed_away') {
    armMode = 'away_armed';
  } else if (state === 'armed_home' || state === 'armed_night' || state === 'armed_vacation') {
    armMode = 'home_armed';
  } else if (state === 'disarmed') {
    armMode = 'disarmed';
  }

  return armMode ? { type: 'security.arm', armMode } : null;
}

function applySensorTelemetry(
  entityId: string,
  state: string,
  attrs: Record<string, unknown>,
  options: HaTranslatorOptions,
  registry: EntityBindingRegistry | undefined,
  telemetry: {
    totalPowerW?: number;
    todayEnergyKwh?: number;
    rooms: Record<string, RoomTelemetryPatch>;
  }
): void {
  const trimmed = state.trim();
  if (!trimmed) return;
  const numericValue = Number(trimmed);
  if (!Number.isFinite(numericValue)) return;

  const deviceClass =
    typeof attrs.device_class === 'string' ? attrs.device_class.toLowerCase() : '';
  const unit =
    typeof attrs.unit_of_measurement === 'string' ? attrs.unit_of_measurement.trim() : '';
  const twinId = registry?.toTwinId(entityId);

  if (
    entityId === options.wholeHomePowerEntityId ||
    (twinId === 'meter_whole_home' && deviceClass === 'power')
  ) {
    const watts = unit.toLowerCase() === 'kw' ? numericValue * 1000 : numericValue;
    telemetry.totalPowerW = Math.max(0, watts);
  }

  if (
    entityId === options.wholeHomeEnergyEntityId ||
    (twinId === 'meter_whole_home' && deviceClass === 'energy')
  ) {
    telemetry.todayEnergyKwh = Math.max(0, numericValue);
  }

  let matchedRoomSensor = false;
  if (options.roomClimateSensors) {
    for (const [roomId, sensorMap] of Object.entries(options.roomClimateSensors)) {
      if (sensorMap.temp === entityId) {
        mergeRoomTelemetry(telemetry.rooms, roomId, { tempC: numericValue });
        matchedRoomSensor = true;
      }
      if (sensorMap.humidity === entityId) {
        mergeRoomTelemetry(telemetry.rooms, roomId, {
          humidityPct: clamp(numericValue, 0, 100),
        });
        matchedRoomSensor = true;
      }
      if (sensorMap.pm25 === entityId) {
        mergeRoomTelemetry(telemetry.rooms, roomId, { pm25: Math.max(0, numericValue) });
        matchedRoomSensor = true;
      }
    }
  }

  if (!matchedRoomSensor && twinId && twinId.startsWith('climate_')) {
    const roomId = twinId.slice('climate_'.length);
    if (deviceClass === 'temperature') {
      mergeRoomTelemetry(telemetry.rooms, roomId, { tempC: numericValue });
    } else if (deviceClass === 'humidity') {
      mergeRoomTelemetry(telemetry.rooms, roomId, {
        humidityPct: clamp(numericValue, 0, 100),
      });
    } else if (deviceClass === 'pm25') {
      mergeRoomTelemetry(telemetry.rooms, roomId, { pm25: Math.max(0, numericValue) });
    }
  }
}

/**
 * 批量将 Home Assistant 实体状态数组转换为 3D 孪生入站协议消息。
 * 最多输出 1 条合并后的 `eevee:state_patch` 与 1 条合并后的 `eevee:telemetry_override`。
 */
function mapHaWeatherState(state: string): { weather: WeatherType; theme?: StudioTheme } | null {
  switch (state) {
    case 'sunny':
      return { weather: 'clear', theme: 'sunny' };
    case 'clear-night':
      return { weather: 'clear', theme: 'night' };
    case 'partlycloudy':
    case 'cloudy':
    case 'windy':
    case 'windy-variant':
      return { weather: 'cloudy' };
    case 'rainy':
    case 'pouring':
    case 'lightning':
    case 'lightning-rainy':
    case 'hail':
      return { weather: 'rain' };
    case 'snowy':
    case 'snowy-rainy':
      return { weather: 'snow' };
    default:
      return null;
  }
}

export function haStatesToTwinMessages(
  states: HaEntityState[],
  options: HaTranslatorOptions = {}
): EeveeInboundMessage[] {
  const registry = resolveBindingRegistry(options.bindings);
  const commands: EeveeDeviceCommand[] = [];
  let weatherMood: { weather: WeatherType; theme: StudioTheme } | null = null;
  const telemetry: {
    totalPowerW?: number;
    todayEnergyKwh?: number;
    rooms: Record<string, RoomTelemetryPatch>;
  } = {
    rooms: {},
  };

  for (const entity of states) {
    if (!entity || typeof entity.entity_id !== 'string' || typeof entity.state !== 'string') {
      continue;
    }

    const entityId = entity.entity_id;
    const state = entity.state.trim().toLowerCase();
    const attrs = entity.attributes ?? {};
    const domain = getEntityDomain(entityId);

    if (domain === 'light' || entityId === 'baseboard_strip') {
      const cmd = translateLightEntity(entityId, state, attrs, registry);
      if (cmd) commands.push(cmd);
      continue;
    }

    switch (domain) {
      case 'cover': {
        const cmd = translateCoverEntity(entityId, state, attrs, registry);
        if (cmd) commands.push(cmd);
        break;
      }
      case 'switch': {
        const twinId = registry?.toTwinId(entityId) ?? '';
        if (
          (state === 'on' || state === 'off') &&
          (twinId.startsWith('ev_charger_') || entityId.toLowerCase().includes('ev_charger'))
        ) {
          const powerKw = isFiniteNumber(attrs.power_kw) ? attrs.power_kw : undefined;
          commands.push({
            type: 'ev_charger',
            id: entityId,
            charging: state === 'on',
            ...(powerKw !== undefined ? { powerKw } : {}),
          });
        }
        break;
      }
      case 'climate': {
        const cmd = translateClimateEntity(entityId, state, attrs, registry, telemetry.rooms);
        if (cmd) commands.push(cmd);
        break;
      }
      case 'media_player': {
        commands.push({
          type: 'tv',
          id: entityId,
          on: !['off', 'standby', 'unavailable', 'unknown'].includes(state),
        });
        break;
      }
      case 'lock': {
        if (
          state === 'locked' ||
          state === 'locking' ||
          state === 'unlocked' ||
          state === 'unlocking'
        ) {
          commands.push({
            type: 'security.lock',
            id: entityId,
            locked: state === 'locked' || state === 'locking',
          });
        }
        break;
      }
      case 'alarm_control_panel': {
        const cmd = translateAlarmEntity(state);
        if (cmd) commands.push(cmd);
        break;
      }
      case 'camera': {
        commands.push({
          type: 'security.camera',
          id: entityId,
          on: !['off', 'unavailable', 'unknown'].includes(state),
        });
        break;
      }
      case 'binary_sensor': {
        const cmd = translateBinarySensorEntity(entityId, state, attrs, registry);
        if (cmd) commands.push(cmd);
        break;
      }
      case 'sensor': {
        applySensorTelemetry(entityId, entity.state, attrs, options, registry, telemetry);
        break;
      }
      case 'weather': {
        const mapped = mapHaWeatherState(state);
        if (mapped) {
          weatherMood = {
            weather: mapped.weather,
            theme: mapped.theme ?? (attrs.is_daytime === false ? 'night' : 'mist'),
          };
        }
        break;
      }
      default:
        break;
    }
  }

  const messages: EeveeInboundMessage[] = [];
  if (commands.length > 0) {
    messages.push({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'eevee:state_patch',
      commands,
    });
  }

  const hasRooms = Object.keys(telemetry.rooms).length > 0;
  if (
    telemetry.totalPowerW !== undefined ||
    telemetry.todayEnergyKwh !== undefined ||
    hasRooms
  ) {
    messages.push({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'eevee:telemetry_override',
      ...(telemetry.totalPowerW !== undefined ? { totalPowerW: telemetry.totalPowerW } : {}),
      ...(telemetry.todayEnergyKwh !== undefined
        ? { todayEnergyKwh: telemetry.todayEnergyKwh }
        : {}),
      ...(hasRooms ? { rooms: telemetry.rooms } : {}),
    });
  }

  if (weatherMood) {
    messages.push({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'eevee:set_mood',
      theme: weatherMood.theme,
      weather: weatherMood.weather,
    });
  }

  return messages;
}

/** 单条 Home Assistant 实体状态转换为 3D 孪生入站消息 */
export function haStateToTwinMessages(
  state: HaEntityState,
  options?: HaTranslatorOptions
): EeveeInboundMessage[] {
  return haStatesToTwinMessages([state], options);
}

function resolveOutboundEntityId(
  intent: Extract<EeveeOutboundMessage, { kind: 'twin:device_intent' }>,
  cmdId: string,
  registry?: EntityBindingRegistry
): string {
  const rawId = intent.externalEntityId ?? cmdId;
  return registry ? registry.toExternalId(rawId) : rawId;
}

function mapAcModeToHaHvacMode(mode: AcMode): string {
  if (mode === 'fan') return 'fan_only';
  return mode;
}

/** 将 3D 孪生出站控制意图转换为 Home Assistant `call_service` 指令列表 */
export function twinIntentToHaServiceCalls(
  intent: Extract<EeveeOutboundMessage, { kind: 'twin:device_intent' }>,
  options: HaTranslatorOptions = {}
): HaServiceCall[] {
  const registry = resolveBindingRegistry(options.bindings);
  const cmd = intent.command;

  switch (cmd.type) {
    case 'lighting_design':
    case 'ac_design':
      return [];

    case 'light':
    case 'light_strip': {
      const entityId = resolveOutboundEntityId(intent, cmd.id, registry);
      if (cmd.on === false) {
        return [{ domain: 'light', service: 'turn_off', target: { entity_id: entityId } }];
      }
      const serviceData: Record<string, unknown> = {};
      if (cmd.brightness !== undefined) {
        serviceData.brightness_pct = Math.round(clamp(cmd.brightness, 0, 100));
      }
      if (cmd.kelvin !== undefined) {
        serviceData.color_temp_kelvin = Math.round(clamp(cmd.kelvin, 2000, 7000));
      }
      return [
        {
          domain: 'light',
          service: 'turn_on',
          target: { entity_id: entityId },
          ...(Object.keys(serviceData).length > 0 ? { service_data: serviceData } : {}),
        },
      ];
    }

    case 'baseboard': {
      const entityId =
        intent.externalEntityId ?? registry?.toExternalId('baseboard_strip') ?? 'baseboard_strip';
      if (cmd.on === false) {
        return [{ domain: 'light', service: 'turn_off', target: { entity_id: entityId } }];
      }
      const serviceData: Record<string, unknown> = {};
      if (cmd.brightness !== undefined) {
        serviceData.brightness_pct = Math.round(clamp(cmd.brightness, 0, 100));
      }
      return [
        {
          domain: 'light',
          service: 'turn_on',
          target: { entity_id: entityId },
          ...(Object.keys(serviceData).length > 0 ? { service_data: serviceData } : {}),
        },
      ];
    }

    case 'curtain': {
      const entityId = resolveOutboundEntityId(intent, cmd.id, registry);
      return [
        {
          domain: 'cover',
          service: 'set_cover_position',
          target: { entity_id: entityId },
          service_data: { position: Math.round(clamp(cmd.openPercent, 0, 100)) },
        },
      ];
    }

    case 'ac': {
      const entityId = resolveOutboundEntityId(intent, cmd.id, registry);
      if (cmd.on === false) {
        return [{ domain: 'climate', service: 'turn_off', target: { entity_id: entityId } }];
      }
      const calls: HaServiceCall[] = [];
      if (cmd.mode !== undefined) {
        calls.push({
          domain: 'climate',
          service: 'set_hvac_mode',
          target: { entity_id: entityId },
          service_data: { hvac_mode: mapAcModeToHaHvacMode(cmd.mode) },
        });
      } else if (cmd.on === true) {
        calls.push({
          domain: 'climate',
          service: 'turn_on',
          target: { entity_id: entityId },
        });
      }
      if (cmd.targetTemp !== undefined) {
        calls.push({
          domain: 'climate',
          service: 'set_temperature',
          target: { entity_id: entityId },
          service_data: { temperature: clamp(cmd.targetTemp, 16, 30) },
        });
      }
      return calls;
    }

    case 'tv': {
      const entityId = resolveOutboundEntityId(intent, cmd.id, registry);
      return [
        {
          domain: 'media_player',
          service: cmd.on ? 'turn_on' : 'turn_off',
          target: { entity_id: entityId },
        },
      ];
    }

    case 'security.lock': {
      const entityId = resolveOutboundEntityId(intent, cmd.id, registry);
      return [
        {
          domain: 'lock',
          service: cmd.locked ? 'lock' : 'unlock',
          target: { entity_id: entityId },
        },
      ];
    }

    case 'security.arm': {
      const entityId =
        intent.externalEntityId ?? options.alarmEntityId ?? DEFAULT_ALARM_ENTITY_ID;
      const service =
        cmd.armMode === 'away_armed'
          ? 'alarm_arm_away'
          : cmd.armMode === 'home_armed'
            ? 'alarm_arm_home'
            : 'alarm_disarm';
      return [
        {
          domain: 'alarm_control_panel',
          service,
          target: { entity_id: entityId },
        },
      ];
    }

    case 'security.camera': {
      const entityId = resolveOutboundEntityId(intent, cmd.id, registry);
      return [
        {
          domain: 'camera',
          service: cmd.on ? 'turn_on' : 'turn_off',
          target: { entity_id: entityId },
        },
      ];
    }

    case 'scene': {
      const sceneEntityId = options.sceneEntityMap?.[cmd.sceneId];
      if (!sceneEntityId) return [];
      return [
        {
          domain: 'scene',
          service: 'turn_on',
          target: { entity_id: sceneEntityId },
        },
      ];
    }

    case 'floor_heating': {
      const entityId = resolveOutboundEntityId(intent, cmd.id, registry);
      const calls: HaServiceCall[] = [];
      if (cmd.on !== undefined) {
        calls.push({
          domain: 'climate',
          service: 'set_hvac_mode',
          target: { entity_id: entityId },
          service_data: { hvac_mode: cmd.on ? 'heat' : 'off' },
        });
      }
      if (cmd.targetTemp !== undefined) {
        calls.push({
          domain: 'climate',
          service: 'set_temperature',
          target: { entity_id: entityId },
          service_data: { temperature: clamp(cmd.targetTemp, 16, 30) },
        });
      }
      return calls;
    }

    case 'garage_door': {
      const entityId = resolveOutboundEntityId(intent, cmd.id, registry);
      return [
        {
          domain: 'cover',
          service: 'set_cover_position',
          target: { entity_id: entityId },
          service_data: { position: Math.round(clamp(cmd.openPercent, 0, 100)) },
        },
      ];
    }

    case 'ev_charger': {
      const entityId = resolveOutboundEntityId(intent, cmd.id, registry);
      return [
        {
          domain: 'switch',
          service: cmd.charging ? 'turn_on' : 'turn_off',
          target: { entity_id: entityId },
        },
      ];
    }

    case 'vehicle.arrive':
    case 'vehicle.depart':
    case 'vehicle.precondition':
    case 'floor_heating_all':
    case 'floor_heating_xray':
    case 'appliance':
    case 'security.contact':
    case 'security.presence':
    case 'security.hazard':
      return [];
  }
}

interface PendingIntentTracker {
  requestId: string;
  remaining: number;
  settled: boolean;
}

function isHaEntityStatePayload(value: unknown): value is HaEntityState {
  return (
    isRecord(value) &&
    typeof value.entity_id === 'string' &&
    typeof value.state === 'string'
  );
}

function extractHaErrorMessage(error: unknown): string {
  if (isRecord(error) && typeof error.message === 'string' && error.message.length > 0) {
    return error.message;
  }
  return 'Home Assistant service call failed';
}

/**
 * Home Assistant WebSocket API (`/api/websocket`) 双向通信传输适配器。
 * 自动处理 token 鉴权、`get_states` 全量同步、`state_changed` 增量订阅、
 * 3D 控制意图转 `call_service` 以及 `eevee:command_ack` 指令回执。
 */
export class HomeAssistantWebSocketTransport implements EeveeTransportAdapter {
  readonly name: string;

  private readonly url: string;
  private readonly accessToken: string;
  private readonly shouldReconnect: boolean;
  private readonly initialRetryMs: number;
  private readonly maxRetryMs: number;
  private readonly maxQueueSize: number;
  private readonly onStatusChange?: (status: HomeAssistantTransportStatus) => void;
  private readonly onError?: (error: string) => void;
  private readonly webSocketCtor?: new (url: string) => HaMinimalWebSocket;

  private translatorOptions: HaTranslatorOptions;
  private bindingsRegistry: EntityBindingRegistry;

  private socket: HaMinimalWebSocket | null = null;
  private onInbound: ((rawMessage: unknown) => void) | null = null;
  private status: HomeAssistantTransportStatus = 'closed';
  private authenticated = false;
  private manuallyDisconnected = false;
  private authRejected = false;
  private retryAttempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  private nextMsgId = 1;
  private getStatesMsgId: number | null = null;
  private subscribeEventsMsgId: number | null = null;
  private readonly pendingIntents: Array<
    Extract<EeveeOutboundMessage, { kind: 'twin:device_intent' }>
  > = [];
  private readonly pendingCallMap = new Map<number, PendingIntentTracker>();

  constructor(options: HomeAssistantWebSocketTransportOptions) {
    this.url = options.url;
    this.accessToken = options.accessToken;
    this.name = `ha-ws:${options.url}`;
    this.shouldReconnect = options.reconnect !== false;
    this.initialRetryMs = Math.max(0, options.initialRetryMs ?? DEFAULT_WS_INITIAL_RETRY_MS);
    this.maxRetryMs = Math.max(this.initialRetryMs, options.maxRetryMs ?? DEFAULT_WS_MAX_RETRY_MS);
    this.maxQueueSize = Math.max(0, options.maxQueueSize ?? DEFAULT_WS_MAX_QUEUE_SIZE);
    this.onStatusChange = options.onStatusChange;
    this.onError = options.onError;
    this.webSocketCtor = options.WebSocketCtor;

    this.bindingsRegistry =
      options.bindings instanceof EntityBindingRegistry
        ? options.bindings
        : new EntityBindingRegistry(options.bindings);
    this.translatorOptions = {
      bindings: this.bindingsRegistry,
      sceneEntityMap: options.sceneEntityMap,
      alarmEntityId: options.alarmEntityId,
      wholeHomePowerEntityId: options.wholeHomePowerEntityId,
      wholeHomeEnergyEntityId: options.wholeHomeEnergyEntityId,
      roomClimateSensors: options.roomClimateSensors,
    };
  }

  getStatus(): HomeAssistantTransportStatus {
    return this.status;
  }

  /** 动态更新实体绑定映射表，使在线重绑定立即生效 */
  updateBindings(bindings: EntityBindingRegistry | Record<string, string>): void {
    if (bindings instanceof EntityBindingRegistry) {
      this.bindingsRegistry = bindings;
      this.translatorOptions = {
        ...this.translatorOptions,
        bindings: this.bindingsRegistry,
      };
      return;
    }
    this.bindingsRegistry.setBindings(bindings);
  }

  private setStatus(next: HomeAssistantTransportStatus): void {
    if (this.status === next) return;
    this.status = next;
    this.onStatusChange?.(next);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private resetSessionTracking(): void {
    this.authenticated = false;
    this.getStatesMsgId = null;
    this.subscribeEventsMsgId = null;
    this.pendingCallMap.clear();
  }

  private teardownSocket(): void {
    if (!this.socket) return;
    const prev = this.socket;
    this.socket = null;
    prev.onopen = null;
    prev.onmessage = null;
    prev.onclose = null;
    prev.onerror = null;
    try {
      prev.close();
    } catch {
      // 忽略已关闭 socket 抛出的异常
    }
  }

  private resolveWebSocketCtor(): (new (url: string) => HaMinimalWebSocket) | undefined {
    if (this.webSocketCtor) return this.webSocketCtor;
    return typeof WebSocket !== 'undefined' ? WebSocket : undefined;
  }

  private sendJson(payload: Record<string, unknown>): boolean {
    if (!this.socket || this.socket.readyState !== WS_READY_STATE_OPEN) {
      return false;
    }
    try {
      this.socket.send(JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  private enqueueIntent(
    intent: Extract<EeveeOutboundMessage, { kind: 'twin:device_intent' }>
  ): void {
    if (this.maxQueueSize <= 0) return;
    while (this.pendingIntents.length >= this.maxQueueSize) {
      this.pendingIntents.shift();
    }
    this.pendingIntents.push(intent);
  }

  private dispatchIntentOverSocket(
    intent: Extract<EeveeOutboundMessage, { kind: 'twin:device_intent' }>
  ): void {
    const calls = twinIntentToHaServiceCalls(intent, this.translatorOptions);
    if (calls.length === 0) return;

    const tracker: PendingIntentTracker = {
      requestId: intent.requestId,
      remaining: calls.length,
      settled: false,
    };

    for (const call of calls) {
      const id = this.nextMsgId++;
      this.pendingCallMap.set(id, tracker);

      const sent = this.sendJson({
        id,
        type: 'call_service',
        domain: call.domain,
        service: call.service,
        ...(call.target ? { target: call.target } : {}),
        ...(call.service_data ? { service_data: call.service_data } : {}),
      });

      if (!sent) {
        this.pendingCallMap.delete(id);
        if (!tracker.settled) {
          tracker.settled = true;
          const ack: EeveeCommandAckMessage = {
            protocol: EEVEE_PROTOCOL_VERSION,
            kind: 'eevee:command_ack',
            requestId: tracker.requestId,
            ok: false,
            error: 'Failed to send Home Assistant service call',
          };
          this.onInbound?.(ack);
        }
        return;
      }
    }
  }

  private flushPendingIntents(): void {
    while (
      this.pendingIntents.length > 0 &&
      this.authenticated &&
      this.socket &&
      this.socket.readyState === WS_READY_STATE_OPEN
    ) {
      const next = this.pendingIntents.shift();
      if (next) {
        this.dispatchIntentOverSocket(next);
      }
    }
  }

  private handleHaMessage(msg: Record<string, unknown>): void {
    const type = typeof msg.type === 'string' ? msg.type : '';

    if (type === 'auth_required') {
      this.setStatus('authenticating');
      this.sendJson({ type: 'auth', access_token: this.accessToken });
      return;
    }

    if (type === 'auth_invalid') {
      const errMsg =
        typeof msg.message === 'string' && msg.message.length > 0
          ? msg.message
          : 'Home Assistant authentication failed';
      this.authRejected = true;
      this.onError?.(errMsg);
      this.resetSessionTracking();
      this.teardownSocket();
      this.setStatus('closed');
      return;
    }

    if (type === 'auth_ok') {
      this.authenticated = true;
      this.retryAttempt = 0;
      this.setStatus('ready');

      const getStatesId = this.nextMsgId++;
      this.getStatesMsgId = getStatesId;
      this.sendJson({ id: getStatesId, type: 'get_states' });

      const subId = this.nextMsgId++;
      this.subscribeEventsMsgId = subId;
      this.sendJson({
        id: subId,
        type: 'subscribe_events',
        event_type: 'state_changed',
      });

      this.flushPendingIntents();
      return;
    }

    if (type === 'result' && typeof msg.id === 'number') {
      const id = msg.id;
      const success = msg.success === true;

      if (id === this.getStatesMsgId) {
        this.getStatesMsgId = null;
        if (success && Array.isArray(msg.result)) {
          const states = msg.result.filter(isHaEntityStatePayload);
          const inboundMessages = haStatesToTwinMessages(states, this.translatorOptions);
          for (const inbound of inboundMessages) {
            this.onInbound?.(inbound);
          }
        } else if (!success) {
          this.onError?.(extractHaErrorMessage(msg.error));
        }
        return;
      }

      if (id === this.subscribeEventsMsgId) {
        this.subscribeEventsMsgId = null;
        if (!success) {
          this.onError?.(extractHaErrorMessage(msg.error));
        }
        return;
      }

      const tracker = this.pendingCallMap.get(id);
      if (!tracker) return;
      this.pendingCallMap.delete(id);

      if (tracker.settled) return;

      if (!success) {
        tracker.settled = true;
        const ack: EeveeCommandAckMessage = {
          protocol: EEVEE_PROTOCOL_VERSION,
          kind: 'eevee:command_ack',
          requestId: tracker.requestId,
          ok: false,
          error: extractHaErrorMessage(msg.error),
        };
        this.onInbound?.(ack);
        return;
      }

      tracker.remaining -= 1;
      if (tracker.remaining <= 0) {
        tracker.settled = true;
        const ack: EeveeCommandAckMessage = {
          protocol: EEVEE_PROTOCOL_VERSION,
          kind: 'eevee:command_ack',
          requestId: tracker.requestId,
          ok: true,
        };
        this.onInbound?.(ack);
      }
      return;
    }

    if (type === 'event' && isRecord(msg.event)) {
      const eventType = msg.event.event_type;
      if (eventType !== undefined && eventType !== 'state_changed') {
        return;
      }
      if (isRecord(msg.event.data) && isHaEntityStatePayload(msg.event.data.new_state)) {
        const inboundMessages = haStateToTwinMessages(
          msg.event.data.new_state,
          this.translatorOptions
        );
        for (const inbound of inboundMessages) {
          this.onInbound?.(inbound);
        }
      }
    }
  }

  private scheduleReconnect(): void {
    if (this.manuallyDisconnected || this.authRejected || !this.shouldReconnect) {
      this.setStatus('closed');
      return;
    }

    this.clearReconnectTimer();
    const delayMs = Math.min(this.maxRetryMs, this.initialRetryMs * 2 ** this.retryAttempt);
    this.retryAttempt += 1;
    this.setStatus('reconnecting');

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.manuallyDisconnected && !this.authRejected) {
        this.openSocket(true);
      }
    }, delayMs);
  }

  private openSocket(isReconnect: boolean): void {
    if (this.manuallyDisconnected || this.authRejected) return;

    this.clearReconnectTimer();
    this.resetSessionTracking();
    this.teardownSocket();

    const Ctor = this.resolveWebSocketCtor();
    if (!Ctor) {
      this.setStatus('closed');
      return;
    }

    if (!isReconnect) {
      this.setStatus('connecting');
    }

    let ws: HaMinimalWebSocket;
    try {
      ws = new Ctor(this.url);
    } catch {
      this.scheduleReconnect();
      return;
    }

    this.socket = ws;

    ws.onopen = () => {
      if (this.socket !== ws || this.manuallyDisconnected) return;
      this.setStatus('authenticating');
    };

    ws.onmessage = (event: { data?: unknown }) => {
      if (this.socket !== ws || this.manuallyDisconnected) return;
      if (!event || typeof event.data !== 'string') return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(event.data);
      } catch {
        return;
      }
      if (!isRecord(parsed)) return;
      this.handleHaMessage(parsed);
    };

    ws.onerror = () => {
      // 断线与退避重连统一在 onclose 中处理
    };

    ws.onclose = () => {
      if (this.socket !== ws) return;
      this.socket = null;
      ws.onopen = null;
      ws.onmessage = null;
      ws.onclose = null;
      ws.onerror = null;
      this.resetSessionTracking();

      if (this.manuallyDisconnected || this.authRejected) {
        this.setStatus('closed');
        return;
      }
      this.scheduleReconnect();
    };

    if (ws.readyState === WS_READY_STATE_OPEN && this.status === 'connecting') {
      this.setStatus('authenticating');
    }
  }

  connect(onInbound: (rawMessage: unknown) => void): void {
    this.clearReconnectTimer();
    this.resetSessionTracking();
    this.teardownSocket();
    this.onInbound = onInbound;
    this.manuallyDisconnected = false;
    this.authRejected = false;
    this.retryAttempt = 0;
    this.nextMsgId = 1;
    this.openSocket(false);
  }

  send(message: EeveeOutboundMessage): void {
    if (this.manuallyDisconnected) return;

    if (message.kind === 'twin:entities_discovered') {
      const discoveredBindings: Record<string, string> = {};
      for (const slot of message.entities) {
        if (typeof slot.boundExternalId === 'string' && slot.boundExternalId.length > 0) {
          discoveredBindings[slot.twinEntityId] = slot.boundExternalId;
        }
      }
      if (Object.keys(discoveredBindings).length > 0) {
        this.updateBindings(discoveredBindings);
      }
      return;
    }

    if (message.kind !== 'twin:device_intent') {
      return;
    }

    if (this.authenticated && this.socket && this.socket.readyState === WS_READY_STATE_OPEN) {
      this.flushPendingIntents();
      this.dispatchIntentOverSocket(message);
      return;
    }

    this.enqueueIntent(message);
  }

  disconnect(): void {
    this.manuallyDisconnected = true;
    this.clearReconnectTimer();
    this.resetSessionTracking();
    this.teardownSocket();
    this.onInbound = null;
    this.pendingIntents.length = 0;
    this.setStatus('closed');
  }
}
