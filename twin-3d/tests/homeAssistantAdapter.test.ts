import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { EntityBindingRegistry } from '../src/eevee/entityBinding';
import {
  HomeAssistantWebSocketTransport,
  haStateToTwinMessages,
  haStatesToTwinMessages,
  twinIntentToHaServiceCalls,
  type EeveeCommandAckMessage,
  type HaEntityState,
  type HaMinimalWebSocket,
  type HomeAssistantTransportStatus,
} from '../src/eevee/homeAssistantAdapter';
import {
  EEVEE_PROTOCOL_VERSION,
  parseEeveeInboundMessage,
  type EeveeOutboundMessage,
} from '../src/eevee/protocol';
import { FloorPlanStudioEngine } from '../src/sdk/FloorPlanStudioEngine';

class FakeHaWebSocket implements HaMinimalWebSocket {
  static instances: FakeHaWebSocket[] = [];

  readyState = 0; // CONNECTING
  sent: Array<Record<string, unknown>> = [];
  closed = false;
  onopen: ((ev: unknown) => unknown) | null = null;
  onmessage: ((ev: { data?: unknown }) => unknown) | null = null;
  onclose: ((ev: unknown) => unknown) | null = null;
  onerror: ((ev: unknown) => unknown) | null = null;

  constructor(public readonly url: string) {
    FakeHaWebSocket.instances.push(this);
  }

  send(data: string): void {
    this.sent.push(JSON.parse(data) as Record<string, unknown>);
  }

  close(): void {
    this.closed = true;
    this.readyState = 3;
  }

  triggerOpen(): void {
    this.readyState = 1;
    this.onopen?.({});
  }

  triggerServerJson(payload: unknown): void {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }

  triggerRawMessage(data: unknown): void {
    this.onmessage?.({ data });
  }

  triggerClose(): void {
    this.readyState = 3;
    this.onclose?.({});
  }
}

function makeIntent(
  command: Extract<EeveeOutboundMessage, { kind: 'twin:device_intent' }>['command'],
  overrides: Partial<Extract<EeveeOutboundMessage, { kind: 'twin:device_intent' }>> = {}
): Extract<EeveeOutboundMessage, { kind: 'twin:device_intent' }> {
  return {
    protocol: EEVEE_PROTOCOL_VERSION,
    kind: 'twin:device_intent',
    requestId: 'req_1',
    timestamp: 1_700_000_000_000,
    command,
    ...overrides,
  };
}

describe('haStatesToTwinMessages / haStateToTwinMessages', () => {
  it('translates lights and baseboard strip with brightness and color temperature clamping', () => {
    const bindings = {
      light_living_room: 'light.living_main',
      light_bedroom: 'light.bedroom_warm',
      baseboard_strip: 'light.hall_baseboard',
    };

    const msgs = haStatesToTwinMessages(
      [
        {
          entity_id: 'light.living_main',
          state: 'on',
          attributes: { brightness: 128, color_temp_kelvin: 4200, color_temp: 370 },
        },
        {
          entity_id: 'light.bedroom_warm',
          state: 'on',
          attributes: { brightness: 400, color_temp: 370 }, // mireds fallback -> 2703K, brightness -> 100
        },
        {
          entity_id: 'light.cold_extreme',
          state: 'off',
          attributes: { brightness: -5, color_temp_kelvin: 9500 }, // clamped 0 & 7000
        },
        {
          entity_id: 'light.hall_baseboard',
          state: 'on',
          attributes: { brightness: 153 }, // ~60%
        },
        {
          entity_id: 'baseboard_strip',
          state: 'off',
        },
      ],
      { bindings }
    );

    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toEqual({
      protocol: '1.0',
      kind: 'eevee:state_patch',
      commands: [
        { type: 'light', id: 'light.living_main', on: true, brightness: 50, kelvin: 4200 },
        { type: 'light', id: 'light.bedroom_warm', on: true, brightness: 100, kelvin: 2703 },
        { type: 'light', id: 'light.cold_extreme', on: false, brightness: 0, kelvin: 7000 },
        { type: 'baseboard', on: true, brightness: 60 },
        { type: 'baseboard', on: false },
      ],
    });
    expect(parseEeveeInboundMessage(msgs[0]).ok).toBe(true);
  });

  it('translates covers, media players, locks, alarm panels, and cameras', () => {
    const msgs = haStatesToTwinMessages([
      { entity_id: 'cover.living_sheer', state: 'open', attributes: { current_position: 38 } },
      { entity_id: 'cover.bedroom_blackout', state: 'opening' },
      { entity_id: 'cover.study_blind', state: 'closing' },
      { entity_id: 'cover.over_range', state: 'open', attributes: { current_position: 140 } },
      { entity_id: 'media_player.living_tv', state: 'playing' },
      { entity_id: 'media_player.study_tv', state: 'standby' },
      { entity_id: 'lock.front_door', state: 'locked' },
      { entity_id: 'lock.back_door', state: 'unlocking' },
      { entity_id: 'alarm_control_panel.home', state: 'armed_away' },
      { entity_id: 'alarm_control_panel.home', state: 'armed_night' },
      { entity_id: 'alarm_control_panel.home', state: 'disarmed' },
      { entity_id: 'camera.entry', state: 'streaming' },
      { entity_id: 'camera.living', state: 'off' },
    ]);

    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toEqual({
      protocol: '1.0',
      kind: 'eevee:state_patch',
      commands: [
        { type: 'curtain', id: 'cover.living_sheer', openPercent: 38 },
        { type: 'curtain', id: 'cover.bedroom_blackout', openPercent: 100 },
        { type: 'curtain', id: 'cover.study_blind', openPercent: 0 },
        { type: 'curtain', id: 'cover.over_range', openPercent: 100 },
        { type: 'tv', id: 'media_player.living_tv', on: true },
        { type: 'tv', id: 'media_player.study_tv', on: false },
        { type: 'security.lock', id: 'lock.front_door', locked: true },
        { type: 'security.lock', id: 'lock.back_door', locked: false },
        { type: 'security.arm', armMode: 'away_armed' },
        { type: 'security.arm', armMode: 'home_armed' },
        { type: 'security.arm', armMode: 'disarmed' },
        { type: 'security.camera', id: 'camera.entry', on: true },
        { type: 'security.camera', id: 'camera.living', on: false },
      ],
    });
    expect(parseEeveeInboundMessage(msgs[0]).ok).toBe(true);
  });

  it('translates climate entities into both ac commands and room telemetry', () => {
    const msgs = haStatesToTwinMessages(
      [
        {
          entity_id: 'climate.living_ac',
          state: 'fan_only',
          attributes: {
            temperature: 23.5,
            current_temperature: 25.2,
            current_humidity: 49,
          },
        },
        {
          entity_id: 'climate.bedroom_ac',
          state: 'heat',
          attributes: {
            temperature: 34, // clamped to 30
            current_temperature: 19.5,
          },
        },
        {
          entity_id: 'climate.study_ac',
          state: 'heat_cool',
          attributes: {
            temperature: 12, // clamped to 16
          },
        },
        {
          entity_id: 'climate.guest_ac',
          state: 'off',
          attributes: {
            current_temperature: 27.1,
            current_humidity: 120, // clamped to 100
          },
        },
      ],
      {
        bindings: {
          ac_central_living_room: 'climate.living_ac',
          ac_master_bedroom: 'climate.bedroom_ac',
          climate_study: 'climate.study_ac',
        },
      }
    );

    expect(msgs).toHaveLength(2);
    expect(msgs[0]).toEqual({
      protocol: '1.0',
      kind: 'eevee:state_patch',
      commands: [
        { type: 'ac', id: 'climate.living_ac', on: true, mode: 'fan', targetTemp: 23.5 },
        { type: 'ac', id: 'climate.bedroom_ac', on: true, mode: 'heat', targetTemp: 30 },
        { type: 'ac', id: 'climate.study_ac', on: true, mode: 'cool', targetTemp: 16 },
        { type: 'ac', id: 'climate.guest_ac', on: false },
      ],
    });
    expect(msgs[1]).toEqual({
      protocol: '1.0',
      kind: 'eevee:telemetry_override',
      rooms: {
        living_room: { tempC: 25.2, humidityPct: 49 },
        master_bedroom: { tempC: 19.5 },
        'climate.guest_ac': { tempC: 27.1, humidityPct: 100 },
      },
    });
    expect(parseEeveeInboundMessage(msgs[0]).ok).toBe(true);
    expect(parseEeveeInboundMessage(msgs[1]).ok).toBe(true);
  });

  it('classifies binary_sensors by device_class first and falls back to bound twin prefix', () => {
    const msgs = haStatesToTwinMessages(
      [
        {
          entity_id: 'binary_sensor.entry_door',
          state: 'on',
          attributes: { device_class: 'door' },
        },
        {
          entity_id: 'binary_sensor.hall_motion',
          state: 'on',
          attributes: { device_class: 'motion' },
        },
        {
          entity_id: 'binary_sensor.kitchen_leak',
          state: 'on',
          attributes: { device_class: 'moisture' },
        },
        {
          entity_id: 'binary_sensor.custom_window',
          state: 'off',
        },
        {
          entity_id: 'binary_sensor.custom_radar',
          state: 'on',
        },
        {
          entity_id: 'binary_sensor.custom_smoke',
          state: 'on',
        },
        {
          entity_id: 'binary_sensor.unclassified_diag',
          state: 'on',
          attributes: { device_class: 'connectivity' },
        },
      ],
      {
        bindings: {
          contact_WIN_1: 'binary_sensor.custom_window',
          presence_study: 'binary_sensor.custom_radar',
          smoke_kitchen: 'binary_sensor.custom_smoke',
        },
      }
    );

    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toEqual({
      protocol: '1.0',
      kind: 'eevee:state_patch',
      commands: [
        { type: 'security.contact', id: 'binary_sensor.entry_door', open: true },
        { type: 'security.presence', id: 'binary_sensor.hall_motion', occupied: true },
        { type: 'security.hazard', id: 'binary_sensor.kitchen_leak', triggered: true },
        { type: 'security.contact', id: 'binary_sensor.custom_window', open: false },
        { type: 'security.presence', id: 'binary_sensor.custom_radar', occupied: true },
        { type: 'security.hazard', id: 'binary_sensor.custom_smoke', triggered: true },
      ],
    });
  });

  it('translates sensors for room climate (temp/humidity/pm25), power kW->W, and energy', () => {
    const msgs = haStatesToTwinMessages(
      [
        {
          entity_id: 'sensor.home_power',
          state: '1.85',
          attributes: { device_class: 'power', unit_of_measurement: 'kW' },
        },
        {
          entity_id: 'sensor.home_energy',
          state: '14.6',
          attributes: { device_class: 'energy', unit_of_measurement: 'kWh' },
        },
        {
          entity_id: 'sensor.lr_temp',
          state: '24.1',
        },
        {
          entity_id: 'sensor.lr_hum',
          state: '53',
        },
        {
          entity_id: 'sensor.lr_pm25',
          state: '12',
        },
        {
          entity_id: 'sensor.bedroom_env_temp',
          state: '22.4',
          attributes: { device_class: 'temperature' },
        },
        {
          entity_id: 'sensor.random_plug_power',
          state: '120',
          attributes: { device_class: 'power', unit_of_measurement: 'W' },
        },
      ],
      {
        bindings: {
          climate_master_bedroom: 'sensor.bedroom_env_temp',
        },
        wholeHomePowerEntityId: 'sensor.home_power',
        wholeHomeEnergyEntityId: 'sensor.home_energy',
        roomClimateSensors: {
          living_room: {
            temp: 'sensor.lr_temp',
            humidity: 'sensor.lr_hum',
            pm25: 'sensor.lr_pm25',
          },
        },
      }
    );

    expect(msgs).toHaveLength(1);
    expect(msgs[0]).toEqual({
      protocol: '1.0',
      kind: 'eevee:telemetry_override',
      totalPowerW: 1850,
      todayEnergyKwh: 14.6,
      rooms: {
        living_room: { tempC: 24.1, humidityPct: 53, pm25: 12 },
        master_bedroom: { tempC: 22.4 },
      },
    });
    expect(parseEeveeInboundMessage(msgs[0]).ok).toBe(true);

    // Also supports meter_whole_home binding via EntityBindingRegistry
    const registry = new EntityBindingRegistry({
      meter_whole_home: 'sensor.meter_w',
    });
    const meterMsgs = haStateToTwinMessages(
      {
        entity_id: 'sensor.meter_w',
        state: '940',
        attributes: { device_class: 'power', unit_of_measurement: 'W' },
      },
      { bindings: registry }
    );
    expect(meterMsgs).toEqual([
      {
        protocol: '1.0',
        kind: 'eevee:telemetry_override',
        totalPowerW: 940,
      },
    ]);
  });

  it('safely ignores unavailable, unknown, and NaN states without emitting invalid commands', () => {
    const states: HaEntityState[] = [
      { entity_id: 'light.living', state: 'unavailable', attributes: { brightness: 200 } },
      { entity_id: 'light.kitchen', state: 'unknown' },
      { entity_id: 'cover.living', state: 'unavailable' },
      { entity_id: 'cover.bedroom', state: 'unknown' },
      {
        entity_id: 'climate.living',
        state: 'unavailable',
        attributes: { current_temperature: 22 },
      },
      { entity_id: 'lock.entry', state: 'unavailable' },
      { entity_id: 'alarm_control_panel.home', state: 'unknown' },
      {
        entity_id: 'binary_sensor.door',
        state: 'unavailable',
        attributes: { device_class: 'door' },
      },
      {
        entity_id: 'sensor.power',
        state: 'unavailable',
        attributes: { device_class: 'power' },
      },
      {
        entity_id: 'sensor.energy',
        state: '',
        attributes: { device_class: 'energy' },
      },
      {
        entity_id: 'sensor.bad_num',
        state: 'not-a-number',
      },
    ];

    const msgs = haStatesToTwinMessages(states, {
      wholeHomePowerEntityId: 'sensor.power',
      wholeHomeEnergyEntityId: 'sensor.energy',
      roomClimateSensors: { living_room: { temp: 'sensor.bad_num' } },
    });
    expect(msgs).toEqual([]);

    // media_player & camera follow explicit unavailable/unknown -> on: false spec
    const mediaAndCam = haStatesToTwinMessages([
      { entity_id: 'media_player.living_tv', state: 'unavailable' },
      { entity_id: 'camera.entry', state: 'unknown' },
    ]);
    expect(mediaAndCam).toEqual([
      {
        protocol: '1.0',
        kind: 'eevee:state_patch',
        commands: [
          { type: 'tv', id: 'media_player.living_tv', on: false },
          { type: 'security.camera', id: 'camera.entry', on: false },
        ],
      },
    ]);
  });
});

describe('twinIntentToHaServiceCalls', () => {
  it('translates all controllable 3D intents into Home Assistant service calls', () => {
    const options = {
      bindings: {
        light_living_room: 'light.living_main',
        baseboard_strip: 'light.baseboard_led',
        curtain_WIN_1: 'cover.living_curtain',
        ac_central_living_room: 'climate.living_ac',
        tv_living: 'media_player.living_tv',
        lock_D_ENTRY: 'lock.front_door',
        cam_entry: 'camera.entry_cam',
      },
      alarmEntityId: 'alarm_control_panel.villa',
      sceneEntityMap: {
        cinema: 'scene.movie_night',
      },
    };

    expect(
      twinIntentToHaServiceCalls(
        makeIntent({
          type: 'light',
          id: 'light_living_room',
          on: true,
          brightness: 75,
          kelvin: 3400,
        }),
        options
      )
    ).toEqual([
      {
        domain: 'light',
        service: 'turn_on',
        target: { entity_id: 'light.living_main' },
        service_data: { brightness_pct: 75, color_temp_kelvin: 3400 },
      },
    ]);

    expect(
      twinIntentToHaServiceCalls(
        makeIntent({ type: 'light', id: 'light_living_room', on: false }),
        options
      )
    ).toEqual([
      {
        domain: 'light',
        service: 'turn_off',
        target: { entity_id: 'light.living_main' },
      },
    ]);

    expect(
      twinIntentToHaServiceCalls(
        makeIntent({ type: 'baseboard', on: true, brightness: 45 }),
        options
      )
    ).toEqual([
      {
        domain: 'light',
        service: 'turn_on',
        target: { entity_id: 'light.baseboard_led' },
        service_data: { brightness_pct: 45 },
      },
    ]);

    expect(
      twinIntentToHaServiceCalls(
        makeIntent({ type: 'curtain', id: 'curtain_WIN_1', openPercent: 64.6 }),
        options
      )
    ).toEqual([
      {
        domain: 'cover',
        service: 'set_cover_position',
        target: { entity_id: 'cover.living_curtain' },
        service_data: { position: 65 },
      },
    ]);

    expect(
      twinIntentToHaServiceCalls(
        makeIntent({
          type: 'ac',
          id: 'ac_central_living_room',
          on: true,
          mode: 'fan',
          targetTemp: 24,
        }),
        options
      )
    ).toEqual([
      {
        domain: 'climate',
        service: 'set_hvac_mode',
        target: { entity_id: 'climate.living_ac' },
        service_data: { hvac_mode: 'fan_only' },
      },
      {
        domain: 'climate',
        service: 'set_temperature',
        target: { entity_id: 'climate.living_ac' },
        service_data: { temperature: 24 },
      },
    ]);

    expect(
      twinIntentToHaServiceCalls(
        makeIntent({ type: 'ac', id: 'ac_central_living_room', on: true }),
        options
      )
    ).toEqual([
      {
        domain: 'climate',
        service: 'turn_on',
        target: { entity_id: 'climate.living_ac' },
      },
    ]);

    expect(
      twinIntentToHaServiceCalls(
        makeIntent({ type: 'ac', id: 'ac_central_living_room', on: false }),
        options
      )
    ).toEqual([
      {
        domain: 'climate',
        service: 'turn_off',
        target: { entity_id: 'climate.living_ac' },
      },
    ]);

    expect(
      twinIntentToHaServiceCalls(makeIntent({ type: 'tv', id: 'tv_living', on: true }), options)
    ).toEqual([
      {
        domain: 'media_player',
        service: 'turn_on',
        target: { entity_id: 'media_player.living_tv' },
      },
    ]);

    expect(
      twinIntentToHaServiceCalls(
        makeIntent({ type: 'security.lock', id: 'lock_D_ENTRY', locked: false }),
        options
      )
    ).toEqual([
      {
        domain: 'lock',
        service: 'unlock',
        target: { entity_id: 'lock.front_door' },
      },
    ]);

    expect(
      twinIntentToHaServiceCalls(
        makeIntent({ type: 'security.arm', armMode: 'away_armed' }),
        options
      )
    ).toEqual([
      {
        domain: 'alarm_control_panel',
        service: 'alarm_arm_away',
        target: { entity_id: 'alarm_control_panel.villa' },
      },
    ]);

    expect(
      twinIntentToHaServiceCalls(
        makeIntent({ type: 'security.arm', armMode: 'home_armed' })
      )
    ).toEqual([
      {
        domain: 'alarm_control_panel',
        service: 'alarm_arm_home',
        target: { entity_id: 'alarm_control_panel.home' },
      },
    ]);

    expect(
      twinIntentToHaServiceCalls(
        makeIntent({ type: 'security.camera', id: 'cam_entry', on: false }),
        options
      )
    ).toEqual([
      {
        domain: 'camera',
        service: 'turn_off',
        target: { entity_id: 'camera.entry_cam' },
      },
    ]);

    expect(
      twinIntentToHaServiceCalls(makeIntent({ type: 'scene', sceneId: 'cinema' }), options)
    ).toEqual([
      {
        domain: 'scene',
        service: 'turn_on',
        target: { entity_id: 'scene.movie_night' },
      },
    ]);

    expect(
      twinIntentToHaServiceCalls(makeIntent({ type: 'scene', sceneId: 'night' }), options)
    ).toEqual([]);

    expect(
      twinIntentToHaServiceCalls(
        makeIntent({ type: 'security.contact', id: 'contact_1', open: true }),
        options
      )
    ).toEqual([]);
  });
});

describe('HomeAssistantWebSocketTransport', () => {
  afterEach(() => {
    FakeHaWebSocket.instances = [];
    vi.useRealTimers();
  });

  it('completes auth handshake, initial get_states, live state_changed, and single/multi-call command_ack', () => {
    const inbound: unknown[] = [];
    const statuses: HomeAssistantTransportStatus[] = [];

    const transport = new HomeAssistantWebSocketTransport({
      url: 'ws://homeassistant.local:8123/api/websocket',
      accessToken: 'ha_secret_token',
      bindings: {
        light_living_room: 'light.living_main',
        ac_central_living_room: 'climate.living_ac',
      },
      wholeHomePowerEntityId: 'sensor.whole_power',
      onStatusChange: (s) => statuses.push(s),
      WebSocketCtor: FakeHaWebSocket,
    });

    transport.connect((msg) => inbound.push(msg));
    expect(FakeHaWebSocket.instances).toHaveLength(1);
    const ws = FakeHaWebSocket.instances[0];
    expect(ws.url).toBe('ws://homeassistant.local:8123/api/websocket');
    expect(transport.getStatus()).toBe('connecting');

    // Non-intent Eevee handshake messages are ignored; pre-auth intent is queued
    transport.send({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'twin:ready',
      planId: 'p1',
      entityCount: 1,
    });
    transport.send(
      makeIntent(
        { type: 'light', id: 'light.living_main', on: true, brightness: 80 },
        { requestId: 'req_preauth', twinEntityId: 'light_living_room', externalEntityId: 'light.living_main' }
      )
    );
    expect(ws.sent).toHaveLength(0);

    // 1. Server sends auth_required -> client replies with auth
    ws.triggerOpen();
    ws.triggerServerJson({ type: 'auth_required', ha_version: '2026.1.0' });
    expect(ws.sent[0]).toEqual({ type: 'auth', access_token: 'ha_secret_token' });
    expect(transport.getStatus()).toBe('authenticating');

    // 2. Server sends auth_ok -> client requests get_states + subscribe_events + flushes queued intent
    ws.triggerServerJson({ type: 'auth_ok', ha_version: '2026.1.0' });
    expect(transport.getStatus()).toBe('ready');
    expect(ws.sent.slice(1)).toEqual([
      { id: 1, type: 'get_states' },
      { id: 2, type: 'subscribe_events', event_type: 'state_changed' },
      {
        id: 3,
        type: 'call_service',
        domain: 'light',
        service: 'turn_on',
        target: { entity_id: 'light.living_main' },
        service_data: { brightness_pct: 80 },
      },
    ]);

    // 3. Initial get_states response delivers merged state_patch + telemetry_override
    ws.triggerServerJson({
      id: 1,
      type: 'result',
      success: true,
      result: [
        { entity_id: 'light.living_main', state: 'on', attributes: { brightness: 255 } },
        {
          entity_id: 'sensor.whole_power',
          state: '1.2',
          attributes: { device_class: 'power', unit_of_measurement: 'kW' },
        },
      ],
    });
    expect(inbound).toHaveLength(2);
    expect(inbound[0]).toMatchObject({
      kind: 'eevee:state_patch',
      commands: [{ type: 'light', id: 'light.living_main', on: true, brightness: 100 }],
    });
    expect(inbound[1]).toMatchObject({
      kind: 'eevee:telemetry_override',
      totalPowerW: 1200,
    });

    // 4. Queued single call_service ACK succeeds
    ws.triggerServerJson({ id: 3, type: 'result', success: true, result: null });
    expect(inbound[2]).toEqual({
      protocol: '1.0',
      kind: 'eevee:command_ack',
      requestId: 'req_preauth',
      ok: true,
    } satisfies EeveeCommandAckMessage);

    // 5. Subscription ACK + live state_changed event
    ws.triggerServerJson({ id: 2, type: 'result', success: true, result: null });
    ws.triggerServerJson({
      id: 2,
      type: 'event',
      event: {
        event_type: 'state_changed',
        data: {
          entity_id: 'light.living_main',
          new_state: { entity_id: 'light.living_main', state: 'off' },
        },
      },
    });
    expect(inbound[3]).toMatchObject({
      kind: 'eevee:state_patch',
      commands: [{ type: 'light', id: 'light.living_main', on: false }],
    });

    // 6. Multi-call intent (ac mode + targetTemp): ACK only fires once all sub-calls succeed
    transport.send(
      makeIntent(
        { type: 'ac', id: 'climate.living_ac', on: true, mode: 'cool', targetTemp: 22 },
        { requestId: 'req_ac_ok' }
      )
    );
    expect(ws.sent[4]).toMatchObject({ id: 4, domain: 'climate', service: 'set_hvac_mode' });
    expect(ws.sent[5]).toMatchObject({ id: 5, domain: 'climate', service: 'set_temperature' });

    const countBeforeFirstAcResult = inbound.length;
    ws.triggerServerJson({ id: 4, type: 'result', success: true, result: null });
    expect(inbound).toHaveLength(countBeforeFirstAcResult);

    ws.triggerServerJson({ id: 5, type: 'result', success: true, result: null });
    expect(inbound[inbound.length - 1]).toEqual({
      protocol: '1.0',
      kind: 'eevee:command_ack',
      requestId: 'req_ac_ok',
      ok: true,
    });

    // 7. Multi-call intent where first sub-call fails -> immediate ok: false ACK and no duplicate ACK on second result
    transport.send(
      makeIntent(
        { type: 'ac', id: 'climate.living_ac', on: true, mode: 'heat', targetTemp: 26 },
        { requestId: 'req_ac_fail' }
      )
    );
    ws.triggerServerJson({
      id: 6,
      type: 'result',
      success: false,
      error: { code: 'service_not_found', message: 'Climate entity offline' },
    });
    expect(inbound[inbound.length - 1]).toEqual({
      protocol: '1.0',
      kind: 'eevee:command_ack',
      requestId: 'req_ac_fail',
      ok: false,
      error: 'Climate entity offline',
    });
    const countAfterFail = inbound.length;
    ws.triggerServerJson({ id: 7, type: 'result', success: true, result: null });
    expect(inbound).toHaveLength(countAfterFail);

    // 8. Live rebinding via updateBindings
    transport.updateBindings({
      baseboard_strip: 'light.rebound_strip',
    });
    ws.triggerServerJson({
      id: 2,
      type: 'event',
      event: {
        event_type: 'state_changed',
        data: {
          entity_id: 'light.rebound_strip',
          new_state: { entity_id: 'light.rebound_strip', state: 'on', attributes: { brightness: 102 } },
        },
      },
    });
    expect(inbound[inbound.length - 1]).toMatchObject({
      kind: 'eevee:state_patch',
      commands: [{ type: 'baseboard', on: true, brightness: 40 }],
    });

    transport.send(makeIntent({ type: 'baseboard', on: false }, { requestId: 'req_strip' }));
    expect(ws.sent[ws.sent.length - 1]).toEqual({
      id: 8,
      type: 'call_service',
      domain: 'light',
      service: 'turn_off',
      target: { entity_id: 'light.rebound_strip' },
    });

    transport.disconnect();
    expect(transport.getStatus()).toBe('closed');
    expect(ws.closed).toBe(true);
    expect(statuses).toEqual(['connecting', 'authenticating', 'ready', 'closed']);
  });

  it('integrates end-to-end with FloorPlanStudioEngine and updates 3D smartState from HA events', () => {
    const engine = new FloorPlanStudioEngine({
      initialPlan: DEMO_FLOOR_PLANS[0],
      bindings: {
        light_living_room: 'light.living_main',
        climate_living_room: 'climate.living_ac',
      },
    });

    const transport = new HomeAssistantWebSocketTransport({
      url: 'ws://127.0.0.1:8123/api/websocket',
      accessToken: 'token_123',
      WebSocketCtor: FakeHaWebSocket,
    });

    engine.connectTransport(transport);
    const ws = FakeHaWebSocket.instances[0];
    ws.triggerOpen();
    ws.triggerServerJson({ type: 'auth_required' });
    ws.triggerServerJson({ type: 'auth_ok' });

    // Initial get_states updates light & living_room telemetry inside FloorPlanStudioEngine
    ws.triggerServerJson({
      id: 1,
      type: 'result',
      success: true,
      result: [
        {
          entity_id: 'light.living_main',
          state: 'on',
          attributes: { brightness: 128, color_temp_kelvin: 3600 },
        },
        {
          entity_id: 'climate.living_ac',
          state: 'cool',
          attributes: { current_temperature: 23.2, current_humidity: 44 },
        },
      ],
    });

    const snap = engine.getSnapshot();
    const livingLight = snap.smartState.lights.find((l) => l.id === 'light_living_room');
    expect(livingLight).toMatchObject({ on: true, brightness: 50, kelvin: 3600 });
    expect(snap.smartState.rooms.living_room.tempC).toBe(23.2);
    expect(snap.smartState.rooms.living_room.humidityPct).toBe(44);

    // Outbound user intent goes out as HA call_service targeting bound entity_id
    engine.dispatchUserIntent({ type: 'light', id: 'light_living_room', on: false });
    const callMsg = ws.sent[ws.sent.length - 1];
    expect(callMsg).toMatchObject({
      type: 'call_service',
      domain: 'light',
      service: 'turn_off',
      target: { entity_id: 'light.living_main' },
    });

    engine.dispose();
  });

  it('handles reconnect backoff, clean disconnect timer cancellation, malformed JSON, and auth_invalid', () => {
    vi.useFakeTimers();

    const errors: string[] = [];
    const transport = new HomeAssistantWebSocketTransport({
      url: 'ws://127.0.0.1:8123/api/websocket',
      accessToken: 'bad_or_flaky_token',
      reconnect: true,
      initialRetryMs: 400,
      maxRetryMs: 1600,
      onError: (e) => errors.push(e),
      WebSocketCtor: FakeHaWebSocket,
    });

    transport.connect(() => {});
    expect(FakeHaWebSocket.instances).toHaveLength(1);

    // Malformed payloads do not crash
    FakeHaWebSocket.instances[0].triggerOpen();
    FakeHaWebSocket.instances[0].triggerRawMessage('{not-json');
    FakeHaWebSocket.instances[0].triggerRawMessage(42);

    // Unexpected close schedules exponential backoff reconnect
    FakeHaWebSocket.instances[0].triggerClose();
    expect(transport.getStatus()).toBe('reconnecting');
    vi.advanceTimersByTime(400);
    expect(FakeHaWebSocket.instances).toHaveLength(2);

    // Second unexpected close waits 800ms; disconnect() cancels pending timer
    FakeHaWebSocket.instances[1].triggerClose();
    expect(transport.getStatus()).toBe('reconnecting');
    transport.disconnect();
    expect(transport.getStatus()).toBe('closed');
    vi.advanceTimersByTime(5000);
    expect(FakeHaWebSocket.instances).toHaveLength(2);

    // auth_invalid reports error and stops reconnecting
    transport.connect(() => {});
    expect(FakeHaWebSocket.instances).toHaveLength(3);
    FakeHaWebSocket.instances[2].triggerOpen();
    FakeHaWebSocket.instances[2].triggerServerJson({ type: 'auth_required' });
    FakeHaWebSocket.instances[2].triggerServerJson({
      type: 'auth_invalid',
      message: 'Invalid access token',
    });
    expect(errors).toEqual(['Invalid access token']);
    expect(transport.getStatus()).toBe('closed');
    vi.advanceTimersByTime(5000);
    expect(FakeHaWebSocket.instances).toHaveLength(3);
  });
});
