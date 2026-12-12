import { clamp } from '../core/geometryUtils';
import type { StudioTheme, WeatherType } from '../core/types';
import type { EeveeTransportAdapter } from '../sdk/FloorPlanStudioEngine';
import type { EeveeDeviceCommand } from '../smart/eeveeBridge';
import type { AcMode, SecurityArmMode, SmartSceneId } from '../smart/smartHomeTypes';
import { EntityBindingRegistry } from './entityBinding';
import { EEVEE_PROTOCOL_VERSION, type EeveeInboundMessage, type EeveeOutboundMessage } from './protocol';
import {
  DEFAULT_WS_MAX_QUEUE_SIZE,
  enqueueBounded,
  ReconnectingJsonSocket,
  type MinimalWebSocket,
  type ReconnectingSocketConfig,
} from './transports';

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

export type HomeAssistantTransportStatus = 'connecting' | 'authenticating' | 'ready' | 'reconnecting' | 'closed';
export type HaMinimalWebSocket = MinimalWebSocket;

export interface HomeAssistantWebSocketTransportOptions extends HaTranslatorOptions, ReconnectingSocketConfig {
  accessToken: string;
  maxQueueSize?: number;
  onStatusChange?: (status: HomeAssistantTransportStatus) => void;
  onError?: (error: string) => void;
}

type RoomTelemetryPatch = { tempC?: number; humidityPct?: number; pm25?: number };
type DeviceIntent = Extract<EeveeOutboundMessage, { kind: 'twin:device_intent' }>;

const DEFAULT_ALARM_ENTITY_ID = 'alarm_control_panel.home';
const CONTACT_CLASSES = new Set(['door', 'window', 'opening', 'garage_door']);
const PRESENCE_CLASSES = new Set(['occupancy', 'motion', 'presence', 'moving']);
const HAZARD_CLASSES = new Set(['smoke', 'moisture', 'gas', 'carbon_monoxide', 'safety', 'heat']);

const HA_CLIMATE_MODES: Record<string, { on: boolean; mode?: AcMode }> = {
  off: { on: false },
  cool: { on: true, mode: 'cool' },
  heat: { on: true, mode: 'heat' },
  fan_only: { on: true, mode: 'fan' },
  heat_cool: { on: true, mode: 'cool' },
  auto: { on: true, mode: 'cool' },
  dry: { on: true, mode: 'cool' },
};

const HA_ALARM_MODES: Record<string, SecurityArmMode> = {
  armed_away: 'away_armed',
  armed_home: 'home_armed',
  armed_night: 'home_armed',
  armed_vacation: 'home_armed',
  disarmed: 'disarmed',
};

const HA_WEATHER_MAP: Record<string, { weather: WeatherType; theme?: StudioTheme }> = {
  sunny: { weather: 'clear', theme: 'sunny' },
  'clear-night': { weather: 'clear', theme: 'night' },
  partlycloudy: { weather: 'cloudy' },
  cloudy: { weather: 'cloudy' },
  windy: { weather: 'cloudy' },
  'windy-variant': { weather: 'cloudy' },
  rainy: { weather: 'rain' },
  pouring: { weather: 'rain' },
  lightning: { weather: 'rain' },
  'lightning-rainy': { weather: 'rain' },
  hail: { weather: 'rain' },
  snowy: { weather: 'snow' },
  'snowy-rainy': { weather: 'snow' },
};

const isFin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isUnavailable = (s: string): boolean => s === 'unavailable' || s === 'unknown';
const lowerStr = (v: unknown): string => (typeof v === 'string' ? v.toLowerCase() : '');

const resolveBindingRegistry = (
  bindings?: EntityBindingRegistry | Record<string, string>,
): EntityBindingRegistry | undefined =>
  !bindings ? undefined : bindings instanceof EntityBindingRegistry ? bindings : new EntityBindingRegistry(bindings);

function resolveLightKelvin(attrs: Record<string, unknown>): number | undefined {
  if (isFin(attrs.color_temp_kelvin) && attrs.color_temp_kelvin > 0) return clamp(Math.round(attrs.color_temp_kelvin), 2000, 7000);
  if (isFin(attrs.color_temp) && attrs.color_temp > 0) return clamp(Math.round(1_000_000 / attrs.color_temp), 2000, 7000);
  return undefined;
}

function resolveClimateRoomKey(entityId: string, registry?: EntityBindingRegistry): string {
  const twinId = registry?.toTwinId(entityId);
  if (!twinId || twinId === entityId) return entityId;
  for (const prefix of ['climate_', 'ac_central_', 'ac_']) {
    if (twinId.startsWith(prefix)) return twinId.slice(prefix.length);
  }
  return entityId;
}

function mergeRoomTelemetry(rooms: Record<string, RoomTelemetryPatch>, roomId: string, patch: RoomTelemetryPatch): void {
  if (patch.tempC === undefined && patch.humidityPct === undefined && patch.pm25 === undefined) return;
  rooms[roomId] = {
    ...(rooms[roomId] ?? {}),
    ...(patch.tempC !== undefined ? { tempC: patch.tempC } : {}),
    ...(patch.humidityPct !== undefined ? { humidityPct: patch.humidityPct } : {}),
    ...(patch.pm25 !== undefined ? { pm25: patch.pm25 } : {}),
  };
}

function translateLightEntity(
  entityId: string,
  state: string,
  attrs: Record<string, unknown>,
  registry?: EntityBindingRegistry,
): EeveeDeviceCommand | null {
  if (state !== 'on' && state !== 'off') return null;
  const on = state === 'on';
  const brightness = isFin(attrs.brightness) ? clamp(Math.round((attrs.brightness / 255) * 100), 0, 100) : undefined;
  const twinId = registry?.toTwinId(entityId);
  if (twinId === 'baseboard_strip' || entityId === 'baseboard_strip') {
    return { type: 'baseboard', on, ...(brightness !== undefined ? { brightness } : {}) };
  }
  const kelvin = resolveLightKelvin(attrs);
  const type = twinId?.startsWith('strip_') || entityId.startsWith('strip_') ? 'light_strip' : 'light';
  return { type, id: entityId, on, ...(brightness !== undefined ? { brightness } : {}), ...(kelvin !== undefined ? { kelvin } : {}) };
}

function translateCoverEntity(
  entityId: string,
  state: string,
  attrs: Record<string, unknown>,
  registry?: EntityBindingRegistry,
): EeveeDeviceCommand | null {
  if (isUnavailable(state)) return null;
  const openPercent = isFin(attrs.current_position)
    ? clamp(attrs.current_position, 0, 100)
    : state === 'open' || state === 'opening'
      ? 100
      : state === 'closed' || state === 'closing'
        ? 0
        : undefined;
  if (openPercent === undefined) return null;
  const twinId = registry?.toTwinId(entityId) ?? '';
  const isGarage = lowerStr(attrs.device_class) === 'garage' || twinId.startsWith('garage_door_') || entityId.toLowerCase().includes('garage');
  return { type: isGarage ? 'garage_door' : 'curtain', id: entityId, openPercent };
}

function translateClimateEntity(
  entityId: string,
  state: string,
  attrs: Record<string, unknown>,
  registry: EntityBindingRegistry | undefined,
  rooms: Record<string, RoomTelemetryPatch>,
): EeveeDeviceCommand | null {
  if (isUnavailable(state)) return null;
  const roomPatch: RoomTelemetryPatch = {};
  if (isFin(attrs.current_temperature)) roomPatch.tempC = attrs.current_temperature;
  if (isFin(attrs.current_humidity)) roomPatch.humidityPct = clamp(attrs.current_humidity, 0, 100);
  mergeRoomTelemetry(rooms, resolveClimateRoomKey(entityId, registry), roomPatch);

  const mapped = HA_CLIMATE_MODES[state];
  if (!mapped) return null;
  const targetTemp = isFin(attrs.temperature) ? clamp(attrs.temperature, 16, 30) : undefined;
  return {
    type: 'ac',
    id: entityId,
    on: mapped.on,
    ...(mapped.mode !== undefined ? { mode: mapped.mode } : {}),
    ...(targetTemp !== undefined ? { targetTemp } : {}),
  };
}

function translateBinarySensorEntity(
  entityId: string,
  state: string,
  attrs: Record<string, unknown>,
  registry?: EntityBindingRegistry,
): EeveeDeviceCommand | null {
  if (state !== 'on' && state !== 'off') return null;
  const active = state === 'on';
  const cls = lowerStr(attrs.device_class);
  const twinId = registry?.toTwinId(entityId) ?? '';
  if (CONTACT_CLASSES.has(cls) || twinId.startsWith('contact_')) return { type: 'security.contact', id: entityId, open: active };
  if (PRESENCE_CLASSES.has(cls) || twinId.startsWith('presence_')) return { type: 'security.presence', id: entityId, occupied: active };
  if (HAZARD_CLASSES.has(cls) || /^(?:hazard_|leak_|smoke_)/.test(twinId)) return { type: 'security.hazard', id: entityId, triggered: active };
  return null;
}

function applySensorTelemetry(
  entityId: string,
  state: string,
  attrs: Record<string, unknown>,
  options: HaTranslatorOptions,
  registry: EntityBindingRegistry | undefined,
  telemetry: { totalPowerW?: number; todayEnergyKwh?: number; rooms: Record<string, RoomTelemetryPatch> },
): void {
  const trimmed = state.trim();
  const val = trimmed ? Number(trimmed) : Number.NaN;
  if (!Number.isFinite(val)) return;

  const cls = lowerStr(attrs.device_class);
  const unit = lowerStr(attrs.unit_of_measurement).trim();
  const twinId = registry?.toTwinId(entityId);

  if (entityId === options.wholeHomePowerEntityId || (twinId === 'meter_whole_home' && cls === 'power')) {
    telemetry.totalPowerW = Math.max(0, unit === 'kw' ? val * 1000 : val);
  }
  if (entityId === options.wholeHomeEnergyEntityId || (twinId === 'meter_whole_home' && cls === 'energy')) {
    telemetry.todayEnergyKwh = Math.max(0, val);
  }

  let matched = false;
  if (options.roomClimateSensors) {
    for (const [roomId, map] of Object.entries(options.roomClimateSensors)) {
      if (map.temp === entityId) { mergeRoomTelemetry(telemetry.rooms, roomId, { tempC: val }); matched = true; }
      if (map.humidity === entityId) { mergeRoomTelemetry(telemetry.rooms, roomId, { humidityPct: clamp(val, 0, 100) }); matched = true; }
      if (map.pm25 === entityId) { mergeRoomTelemetry(telemetry.rooms, roomId, { pm25: Math.max(0, val) }); matched = true; }
    }
  }
  if (!matched && twinId?.startsWith('climate_')) {
    const roomId = twinId.slice('climate_'.length);
    if (cls === 'temperature') mergeRoomTelemetry(telemetry.rooms, roomId, { tempC: val });
    else if (cls === 'humidity') mergeRoomTelemetry(telemetry.rooms, roomId, { humidityPct: clamp(val, 0, 100) });
    else if (cls === 'pm25') mergeRoomTelemetry(telemetry.rooms, roomId, { pm25: Math.max(0, val) });
  }
}

/** 批量将 Home Assistant 实体状态数组转换为 3D 孪生入站协议消息 */
export function haStatesToTwinMessages(
  states: HaEntityState[],
  options: HaTranslatorOptions = {},
): EeveeInboundMessage[] {
  const registry = resolveBindingRegistry(options.bindings);
  const commands: EeveeDeviceCommand[] = [];
  let weatherMood: { weather: WeatherType; theme: StudioTheme } | null = null;
  const telemetry: { totalPowerW?: number; todayEnergyKwh?: number; rooms: Record<string, RoomTelemetryPatch> } = { rooms: {} };

  for (const entity of states) {
    if (!entity || typeof entity.entity_id !== 'string' || typeof entity.state !== 'string') continue;
    const entityId = entity.entity_id;
    const state = entity.state.trim().toLowerCase();
    const attrs = entity.attributes ?? {};
    const dot = entityId.indexOf('.');
    const domain = dot > 0 ? entityId.slice(0, dot) : '';

    if (domain === 'light' || entityId === 'baseboard_strip') {
      const cmd = translateLightEntity(entityId, state, attrs, registry);
      if (cmd) commands.push(cmd);
      continue;
    }

    let cmd: EeveeDeviceCommand | null = null;
    if (domain === 'cover') cmd = translateCoverEntity(entityId, state, attrs, registry);
    else if (domain === 'climate') cmd = translateClimateEntity(entityId, state, attrs, registry, telemetry.rooms);
    else if (domain === 'binary_sensor') cmd = translateBinarySensorEntity(entityId, state, attrs, registry);
    else if (domain === 'alarm_control_panel') {
      const armMode = HA_ALARM_MODES[state];
      if (armMode) cmd = { type: 'security.arm', armMode };
    } else if (domain === 'media_player') {
      cmd = { type: 'tv', id: entityId, on: !['off', 'standby', 'unavailable', 'unknown'].includes(state) };
    } else if (domain === 'camera') {
      cmd = { type: 'security.camera', id: entityId, on: !['off', 'unavailable', 'unknown'].includes(state) };
    } else if (domain === 'lock' && /^(?:un)?lock(?:ed|ing)$/.test(state)) {
      cmd = { type: 'security.lock', id: entityId, locked: state === 'locked' || state === 'locking' };
    } else if (domain === 'switch' && (state === 'on' || state === 'off')) {
      const twinId = registry?.toTwinId(entityId) ?? '';
      if (twinId.startsWith('ev_charger_') || entityId.toLowerCase().includes('ev_charger')) {
        cmd = { type: 'ev_charger', id: entityId, charging: state === 'on', ...(isFin(attrs.power_kw) ? { powerKw: attrs.power_kw } : {}) };
      }
    } else if (domain === 'sensor') {
      applySensorTelemetry(entityId, entity.state, attrs, options, registry, telemetry);
    } else if (domain === 'weather') {
      const mapped = HA_WEATHER_MAP[state];
      if (mapped) weatherMood = { weather: mapped.weather, theme: mapped.theme ?? (attrs.is_daytime === false ? 'night' : 'mist') };
    }
    if (cmd) commands.push(cmd);
  }

  const messages: EeveeInboundMessage[] = [];
  if (commands.length > 0) messages.push({ protocol: EEVEE_PROTOCOL_VERSION, kind: 'eevee:state_patch', commands });
  const hasRooms = Object.keys(telemetry.rooms).length > 0;
  if (telemetry.totalPowerW !== undefined || telemetry.todayEnergyKwh !== undefined || hasRooms) {
    messages.push({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'eevee:telemetry_override',
      ...(telemetry.totalPowerW !== undefined ? { totalPowerW: telemetry.totalPowerW } : {}),
      ...(telemetry.todayEnergyKwh !== undefined ? { todayEnergyKwh: telemetry.todayEnergyKwh } : {}),
      ...(hasRooms ? { rooms: telemetry.rooms } : {}),
    });
  }
  if (weatherMood) messages.push({ protocol: EEVEE_PROTOCOL_VERSION, kind: 'eevee:set_mood', theme: weatherMood.theme, weather: weatherMood.weather });
  return messages;
}

/** 单条 Home Assistant 实体状态转换为 3D 孪生入站消息 */
export function haStateToTwinMessages(state: HaEntityState, options?: HaTranslatorOptions): EeveeInboundMessage[] {
  return haStatesToTwinMessages([state], options);
}

const haCall = (domain: string, service: string, entityId: string, serviceData?: Record<string, unknown>): HaServiceCall => ({
  domain,
  service,
  target: { entity_id: entityId },
  ...(serviceData && Object.keys(serviceData).length > 0 ? { service_data: serviceData } : {}),
});

/** 将 3D 孪生出站控制意图转换为 Home Assistant `call_service` 指令列表 */
export function twinIntentToHaServiceCalls(intent: DeviceIntent, options: HaTranslatorOptions = {}): HaServiceCall[] {
  const registry = resolveBindingRegistry(options.bindings);
  const cmd = intent.command;
  const outId = (cmdId: string): string => {
    const raw = intent.externalEntityId ?? cmdId;
    return registry ? registry.toExternalId(raw) : raw;
  };

  switch (cmd.type) {
    case 'light':
    case 'light_strip': {
      const id = outId(cmd.id);
      if (cmd.on === false) return [haCall('light', 'turn_off', id)];
      const data: Record<string, unknown> = {};
      if (cmd.brightness !== undefined) data.brightness_pct = Math.round(clamp(cmd.brightness, 0, 100));
      if (cmd.kelvin !== undefined) data.color_temp_kelvin = Math.round(clamp(cmd.kelvin, 2000, 7000));
      return [haCall('light', 'turn_on', id, data)];
    }
    case 'baseboard': {
      const id = intent.externalEntityId ?? registry?.toExternalId('baseboard_strip') ?? 'baseboard_strip';
      if (cmd.on === false) return [haCall('light', 'turn_off', id)];
      return [haCall('light', 'turn_on', id, cmd.brightness !== undefined ? { brightness_pct: Math.round(clamp(cmd.brightness, 0, 100)) } : undefined)];
    }
    case 'curtain':
    case 'garage_door':
      return [haCall('cover', 'set_cover_position', outId(cmd.id), { position: Math.round(clamp(cmd.openPercent, 0, 100)) })];
    case 'ac': {
      const id = outId(cmd.id);
      if (cmd.on === false) return [haCall('climate', 'turn_off', id)];
      const calls: HaServiceCall[] = [];
      if (cmd.mode !== undefined) calls.push(haCall('climate', 'set_hvac_mode', id, { hvac_mode: cmd.mode === 'fan' ? 'fan_only' : cmd.mode }));
      else if (cmd.on === true) calls.push(haCall('climate', 'turn_on', id));
      if (cmd.targetTemp !== undefined) calls.push(haCall('climate', 'set_temperature', id, { temperature: clamp(cmd.targetTemp, 16, 30) }));
      return calls;
    }
    case 'floor_heating': {
      const id = outId(cmd.id);
      const calls: HaServiceCall[] = [];
      if (cmd.on !== undefined) calls.push(haCall('climate', 'set_hvac_mode', id, { hvac_mode: cmd.on ? 'heat' : 'off' }));
      if (cmd.targetTemp !== undefined) calls.push(haCall('climate', 'set_temperature', id, { temperature: clamp(cmd.targetTemp, 16, 30) }));
      return calls;
    }
    case 'tv':
      return [haCall('media_player', cmd.on ? 'turn_on' : 'turn_off', outId(cmd.id))];
    case 'security.lock':
      return [haCall('lock', cmd.locked ? 'lock' : 'unlock', outId(cmd.id))];
    case 'security.camera':
      return [haCall('camera', cmd.on ? 'turn_on' : 'turn_off', outId(cmd.id))];
    case 'ev_charger':
      return [haCall('switch', cmd.charging ? 'turn_on' : 'turn_off', outId(cmd.id))];
    case 'security.arm': {
      const id = intent.externalEntityId ?? options.alarmEntityId ?? DEFAULT_ALARM_ENTITY_ID;
      const service = cmd.armMode === 'away_armed' ? 'alarm_arm_away' : cmd.armMode === 'home_armed' ? 'alarm_arm_home' : 'alarm_disarm';
      return [haCall('alarm_control_panel', service, id)];
    }
    case 'scene': {
      const id = options.sceneEntityMap?.[cmd.sceneId];
      return id ? [haCall('scene', 'turn_on', id)] : [];
    }
    default:
      return [];
  }
}

interface PendingIntentTracker {
  requestId: string;
  remaining: number;
  settled: boolean;
}

const isHaEntityStatePayload = (v: unknown): v is HaEntityState =>
  isRec(v) && typeof v.entity_id === 'string' && typeof v.state === 'string';

const extractHaErrorMessage = (error: unknown): string =>
  isRec(error) && typeof error.message === 'string' && error.message.length > 0
    ? error.message
    : 'Home Assistant service call failed';

/** Home Assistant WebSocket API (`/api/websocket`) 双向通信传输适配器 */
export class HomeAssistantWebSocketTransport implements EeveeTransportAdapter {
  readonly name: string;
  private readonly accessToken: string;
  private readonly maxQueueSize: number;
  private readonly onStatusChange?: (status: HomeAssistantTransportStatus) => void;
  private readonly onError?: (error: string) => void;
  private readonly conn: ReconnectingJsonSocket;

  private translatorOptions: HaTranslatorOptions;
  private bindingsRegistry: EntityBindingRegistry;
  private onInbound: ((rawMessage: unknown) => void) | null = null;
  private status: HomeAssistantTransportStatus = 'closed';
  private authenticated = false;
  private authRejected = false;
  private nextMsgId = 1;
  private getStatesMsgId: number | null = null;
  private subscribeEventsMsgId: number | null = null;
  private readonly pendingIntents: DeviceIntent[] = [];
  private readonly pendingCallMap = new Map<number, PendingIntentTracker>();

  constructor(options: HomeAssistantWebSocketTransportOptions) {
    this.accessToken = options.accessToken;
    this.name = `ha-ws:${options.url}`;
    this.maxQueueSize = Math.max(0, options.maxQueueSize ?? DEFAULT_WS_MAX_QUEUE_SIZE);
    this.onStatusChange = options.onStatusChange;
    this.onError = options.onError;
    this.bindingsRegistry =
      options.bindings instanceof EntityBindingRegistry ? options.bindings : new EntityBindingRegistry(options.bindings);
    this.translatorOptions = {
      bindings: this.bindingsRegistry,
      sceneEntityMap: options.sceneEntityMap,
      alarmEntityId: options.alarmEntityId,
      wholeHomePowerEntityId: options.wholeHomePowerEntityId,
      wholeHomeEnergyEntityId: options.wholeHomeEnergyEntityId,
      roomClimateSensors: options.roomClimateSensors,
    };

    this.conn = new ReconnectingJsonSocket(options, {
      canReconnect: () => !this.authRejected,
      onBeforeOpen: () => this.resetSessionTracking(),
      onSocketDropped: () => this.resetSessionTracking(),
      onConnecting: () => this.setStatus('connecting'),
      onOpen: () => this.setStatus('authenticating'),
      onMessage: (parsed) => { if (isRec(parsed)) this.handleHaMessage(parsed); },
      onReconnecting: () => this.setStatus('reconnecting'),
      onClosed: () => this.setStatus('closed'),
    });
  }

  getStatus(): HomeAssistantTransportStatus {
    return this.status;
  }

  updateBindings(bindings: EntityBindingRegistry | Record<string, string>): void {
    if (bindings instanceof EntityBindingRegistry) {
      this.bindingsRegistry = bindings;
      this.translatorOptions = { ...this.translatorOptions, bindings };
      return;
    }
    this.bindingsRegistry.setBindings(bindings);
  }

  private setStatus(next: HomeAssistantTransportStatus): void {
    if (this.status === next) return;
    this.status = next;
    this.onStatusChange?.(next);
  }

  private resetSessionTracking(): void {
    this.authenticated = false;
    this.getStatesMsgId = null;
    this.subscribeEventsMsgId = null;
    this.pendingCallMap.clear();
  }

  private emitAck(requestId: string, ok: boolean, error?: string): void {
    const ack: EeveeCommandAckMessage = {
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'eevee:command_ack',
      requestId,
      ok,
      ...(error !== undefined ? { error } : {}),
    };
    this.onInbound?.(ack);
  }

  private dispatchIntentOverSocket(intent: DeviceIntent): void {
    const calls = twinIntentToHaServiceCalls(intent, this.translatorOptions);
    if (calls.length === 0) return;

    const tracker: PendingIntentTracker = { requestId: intent.requestId, remaining: calls.length, settled: false };
    for (const call of calls) {
      const id = this.nextMsgId++;
      this.pendingCallMap.set(id, tracker);
      const sent = this.conn.sendJson({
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
          this.emitAck(tracker.requestId, false, 'Failed to send Home Assistant service call');
        }
        return;
      }
    }
  }

  private flushPendingIntents(): void {
    while (this.pendingIntents.length > 0 && this.authenticated && this.conn.isOpen) {
      const next = this.pendingIntents.shift();
      if (next) this.dispatchIntentOverSocket(next);
    }
  }

  private handleHaMessage(msg: Record<string, unknown>): void {
    const type = typeof msg.type === 'string' ? msg.type : '';

    if (type === 'auth_required') {
      this.setStatus('authenticating');
      this.conn.sendJson({ type: 'auth', access_token: this.accessToken });
      return;
    }

    if (type === 'auth_invalid') {
      const errMsg = typeof msg.message === 'string' && msg.message.length > 0 ? msg.message : 'Home Assistant authentication failed';
      this.authRejected = true;
      this.onError?.(errMsg);
      this.resetSessionTracking();
      this.conn.teardown();
      this.setStatus('closed');
      return;
    }

    if (type === 'auth_ok') {
      this.authenticated = true;
      this.conn.resetBackoff();
      this.setStatus('ready');
      this.getStatesMsgId = this.nextMsgId++;
      this.conn.sendJson({ id: this.getStatesMsgId, type: 'get_states' });
      this.subscribeEventsMsgId = this.nextMsgId++;
      this.conn.sendJson({ id: this.subscribeEventsMsgId, type: 'subscribe_events', event_type: 'state_changed' });
      this.flushPendingIntents();
      return;
    }

    if (type === 'result' && typeof msg.id === 'number') {
      const success = msg.success === true;
      if (msg.id === this.getStatesMsgId) {
        this.getStatesMsgId = null;
        if (success && Array.isArray(msg.result)) {
          for (const inbound of haStatesToTwinMessages(msg.result.filter(isHaEntityStatePayload), this.translatorOptions)) {
            this.onInbound?.(inbound);
          }
        } else if (!success) this.onError?.(extractHaErrorMessage(msg.error));
        return;
      }
      if (msg.id === this.subscribeEventsMsgId) {
        this.subscribeEventsMsgId = null;
        if (!success) this.onError?.(extractHaErrorMessage(msg.error));
        return;
      }

      const tracker = this.pendingCallMap.get(msg.id);
      if (!tracker) return;
      this.pendingCallMap.delete(msg.id);
      if (tracker.settled) return;
      if (!success) {
        tracker.settled = true;
        this.emitAck(tracker.requestId, false, extractHaErrorMessage(msg.error));
      } else if (--tracker.remaining <= 0) {
        tracker.settled = true;
        this.emitAck(tracker.requestId, true);
      }
      return;
    }

    if (type === 'event' && isRec(msg.event)) {
      if (msg.event.event_type !== undefined && msg.event.event_type !== 'state_changed') return;
      if (isRec(msg.event.data) && isHaEntityStatePayload(msg.event.data.new_state)) {
        for (const inbound of haStateToTwinMessages(msg.event.data.new_state, this.translatorOptions)) {
          this.onInbound?.(inbound);
        }
      }
    }
  }

  connect(onInbound: (rawMessage: unknown) => void): void {
    this.resetSessionTracking();
    this.onInbound = onInbound;
    this.authRejected = false;
    this.nextMsgId = 1;
    this.conn.start();
  }

  send(message: EeveeOutboundMessage): void {
    if (this.conn.isStopped) return;
    if (message.kind === 'twin:entities_discovered') {
      const discovered: Record<string, string> = {};
      for (const slot of message.entities) {
        if (typeof slot.boundExternalId === 'string' && slot.boundExternalId.length > 0) {
          discovered[slot.twinEntityId] = slot.boundExternalId;
        }
      }
      if (Object.keys(discovered).length > 0) this.updateBindings(discovered);
      return;
    }
    if (message.kind !== 'twin:device_intent') return;

    if (this.authenticated && this.conn.isOpen) {
      this.flushPendingIntents();
      this.dispatchIntentOverSocket(message);
      return;
    }
    enqueueBounded(this.pendingIntents, message, this.maxQueueSize);
  }

  disconnect(): void {
    this.resetSessionTracking();
    this.onInbound = null;
    this.pendingIntents.length = 0;
    this.conn.stop();
  }
}
