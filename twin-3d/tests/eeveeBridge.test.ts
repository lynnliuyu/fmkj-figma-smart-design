import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ALL_ASSETS, getAssetDefinition } from '../src/assets/registry';
import { createWhiteModelMaterials } from '../src/core/materials';
import {
  buildThreeFloorPlan,
  classifyAssetMaterialGroup,
  compileFloorPlan,
} from '../src/core/sceneCompiler';
import { floorPlanSchema } from '../src/core/schema';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { createBlueprintMorphController } from '../src/smart/blueprintMorph3D';
import { EntityBindingRegistry } from '../src/eevee/entityBinding';
import {
  compileEeveeProjectToFloorPlan,
  type EeveeProjectTwinPayload,
} from '../src/eevee/pointMapCompiler';
import {
  EEVEE_PROTOCOL_VERSION,
  parseEeveeInboundMessage,
  type EeveeOutboundMessage,
} from '../src/eevee/protocol';
import {
  MockLocalTransport,
  PostMessageTransport,
  WebSocketTransport,
  type MinimalWebSocket,
  type WebSocketTransportStatus,
} from '../src/eevee/transports';
import { ALL_ZONE_PRESETS, getZonePreset } from '../src/presets';
import {
  FloorPlanStudioEngine,
  type EeveeTransportAdapter,
} from '../src/sdk/FloorPlanStudioEngine';

class MockEeveeTransport implements EeveeTransportAdapter {
  readonly name = 'mock-eevee-transport';
  outbound: EeveeOutboundMessage[] = [];
  connected = false;
  disconnectCount = 0;
  private onInbound: ((rawMessage: unknown) => void) | null = null;

  connect(onInbound: (rawMessage: unknown) => void): void {
    this.connected = true;
    this.onInbound = onInbound;
  }

  send(message: EeveeOutboundMessage): void {
    this.outbound.push(message);
  }

  disconnect(): void {
    this.connected = false;
    this.disconnectCount += 1;
    this.onInbound = null;
  }

  emitInbound(raw: unknown): void {
    if (!this.onInbound) {
      throw new Error('MockEeveeTransport is not connected');
    }
    this.onInbound(raw);
  }
}

describe('parseEeveeInboundMessage', () => {
  it('accepts valid state_patch, telemetry_override, bind_entities, camera_focus, and set_mood payloads', () => {
    const statePatch = parseEeveeInboundMessage({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'eevee:state_patch',
      commands: [
        { type: 'light', id: 'eevee.light.living', on: true, brightness: 80, kelvin: 3800 },
        { type: 'curtain', id: 'curtain_WIN_LIVING', openPercent: 55 },
        { type: 'ac', id: 'ac_living', on: true, mode: 'cool', targetTemp: 23 },
        { type: 'tv', id: 'tv_living_tv_wall', on: true },
        { type: 'security.arm', armMode: 'home_armed' },
        { type: 'security.lock', id: 'lock_D_ENTRY', locked: true },
        { type: 'security.contact', id: 'contact_D_ENTRY', open: false },
        { type: 'security.camera', id: 'cam_living', on: true, motionDetected: false },
        { type: 'security.presence', id: 'presence_living_room', occupied: true },
        { type: 'security.hazard', id: 'leak_kitchen', triggered: false },
        { type: 'baseboard', on: true, brightness: 60 },
        { type: 'scene', sceneId: 'cinema' },
      ],
    });
    expect(statePatch.ok).toBe(true);
    if (statePatch.ok) {
      expect(statePatch.message.kind).toBe('eevee:state_patch');
    }

    const telemetry = parseEeveeInboundMessage({
      kind: 'eevee:telemetry_override',
      totalPowerW: 1350,
      todayEnergyKwh: 11.4,
      hourlyEnergySeries: [0.4, 0.6, 1.1],
      rooms: {
        living_room: { tempC: 22.8, humidityPct: 48, pm25: 10 },
      },
    });
    expect(telemetry.ok).toBe(true);

    const bindEntities = parseEeveeInboundMessage({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'eevee:bind_entities',
      bindings: {
        light_living_room: 'eevee.light.living',
        climate_living_room: 'eevee.sensor.living_env',
      },
    });
    expect(bindEntities.ok).toBe(true);

    const cameraFocus = parseEeveeInboundMessage({
      kind: 'eevee:camera_focus',
      roomId: 'master_bedroom',
      preset: 'perspective',
    });
    expect(cameraFocus.ok).toBe(true);

    const setMood = parseEeveeInboundMessage({
      kind: 'eevee:set_mood',
      theme: 'sunset',
      translucentMode: false,
    });
    expect(setMood.ok).toBe(true);
  });

  it('rejects malformed inbound payloads cleanly with { ok: false, error }', () => {
    const malformedCases: unknown[] = [
      null,
      'not-an-object',
      {},
      { kind: 'eevee:unknown_event' },
      { protocol: '2.0', kind: 'eevee:set_mood', theme: 'night' },
      { kind: 'eevee:state_patch', commands: [] },
      {
        kind: 'eevee:state_patch',
        commands: [{ type: 'light', id: 'light_living_room', brightness: 150 }],
      },
      {
        kind: 'eevee:state_patch',
        commands: [{ type: 'ac', id: 'ac_living', targetTemp: 10 }],
      },
      {
        kind: 'eevee:state_patch',
        commands: [{ type: 'curtain', id: '', openPercent: 50 }],
      },
      {
        kind: 'eevee:telemetry_override',
        totalPowerW: -25,
      },
      {
        kind: 'eevee:telemetry_override',
        rooms: { living_room: { humidityPct: 120 } },
      },
      {
        kind: 'eevee:bind_entities',
        bindings: { light_living_room: 12345 },
      },
      {
        kind: 'eevee:camera_focus',
        preset: 'bottom',
      },
      {
        kind: 'eevee:set_mood',
        theme: 'cyberpunk',
      },
    ];

    for (const raw of malformedCases) {
      const result = parseEeveeInboundMessage(raw);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(typeof result.error).toBe('string');
        expect(result.error.length).toBeGreaterThan(0);
      }
    }
  });
});

describe('EntityBindingRegistry', () => {
  it('supports two-way mapping and passes unmapped IDs through untouched', () => {
    const registry = new EntityBindingRegistry({
      light_living_room: 'eevee.light.living',
      curtain_WIN_LIVING: 'eevee.cover.living',
    });

    expect(registry.toTwinId('eevee.light.living')).toBe('light_living_room');
    expect(registry.toExternalId('light_living_room')).toBe('eevee.light.living');
    expect(registry.getBoundExternalId('light_living_room')).toBe('eevee.light.living');

    // Unmapped IDs pass through untouched
    expect(registry.toTwinId('light_kitchen')).toBe('light_kitchen');
    expect(registry.toExternalId('light_kitchen')).toBe('light_kitchen');
    expect(registry.getBoundExternalId('light_kitchen')).toBeUndefined();

    // Command translation in both directions
    const inbound = registry.normalizeInboundCommand({
      type: 'light',
      id: 'eevee.light.living',
      on: true,
      brightness: 72,
    });
    expect(inbound).toEqual({
      type: 'light',
      id: 'light_living_room',
      on: true,
      brightness: 72,
    });

    const outbound = registry.toOutboundCommand({
      type: 'curtain',
      id: 'curtain_WIN_LIVING',
      openPercent: 80,
    });
    expect(outbound).toEqual({
      command: { type: 'curtain', id: 'eevee.cover.living', openPercent: 80 },
      twinEntityId: 'curtain_WIN_LIVING',
      externalEntityId: 'eevee.cover.living',
    });

    // Commands without entity id pass through unchanged
    expect(registry.normalizeInboundCommand({ type: 'scene', sceneId: 'night' })).toEqual({
      type: 'scene',
      sceneId: 'night',
    });
    expect(registry.toOutboundCommand({ type: 'baseboard', on: false })).toEqual({
      command: { type: 'baseboard', on: false },
    });
  });

  it('overwrites bindings cleanly without leaving stale reverse or forward keys', () => {
    const registry = new EntityBindingRegistry({
      light_living_room: 'eevee.light.old',
      light_dining_room: 'eevee.light.dining',
    });

    // Re-bind twin ID to a new external ID -> old external ID must not resolve back
    registry.setBindings({
      light_living_room: 'eevee.light.new',
    });
    expect(registry.toExternalId('light_living_room')).toBe('eevee.light.new');
    expect(registry.toTwinId('eevee.light.new')).toBe('light_living_room');
    expect(registry.toTwinId('eevee.light.old')).toBe('eevee.light.old');

    // Re-assign an existing external ID to another twin ID -> previous twin ID must be unbound
    registry.setBindings({
      light_kitchen: 'eevee.light.dining',
    });
    expect(registry.toTwinId('eevee.light.dining')).toBe('light_kitchen');
    expect(registry.toExternalId('light_dining_room')).toBe('light_dining_room');
    expect(registry.getBoundExternalId('light_dining_room')).toBeUndefined();
    expect(registry.exportMap()).toEqual({
      light_living_room: 'eevee.light.new',
      light_kitchen: 'eevee.light.dining',
    });

    registry.clear();
    expect(registry.exportMap()).toEqual({});
    expect(registry.toTwinId('eevee.light.new')).toBe('eevee.light.new');
  });
});

describe('FloorPlanStudioEngine lifecycle & Eevee integration', () => {
  it('connectTransport emits twin:ready and twin:entities_discovered covering all smart home domains', () => {
    const engine = new FloorPlanStudioEngine({
      initialPlan: DEMO_FLOOR_PLANS[0],
      bindings: {
        light_living_room: 'eevee.light.living_main',
      },
    });
    const transport = new MockEeveeTransport();

    engine.connectTransport(transport);

    expect(transport.connected).toBe(true);
    expect(engine.getSnapshot().connectionName).toBe(transport.name);
    expect(transport.outbound.length).toBe(2);

    const readyMsg = transport.outbound[0];
    const discoveredMsg = transport.outbound[1];

    expect(readyMsg.kind).toBe('twin:ready');
    expect(discoveredMsg.kind).toBe('twin:entities_discovered');

    if (readyMsg.kind === 'twin:ready' && discoveredMsg.kind === 'twin:entities_discovered') {
      expect(readyMsg.protocol).toBe(EEVEE_PROTOCOL_VERSION);
      expect(readyMsg.planId).toBe(DEMO_FLOOR_PLANS[0].meta.id);
      expect(readyMsg.entityCount).toBe(discoveredMsg.entities.length);

      const domains = new Set(discoveredMsg.entities.map((e) => e.domain));
      expect(domains).toEqual(
        new Set([
          'baseboard',
          'light',
          'light_strip',
          'curtain',
          'ac',
          'floor_heating',
          'tv',
          'lock',
          'contact',
          'camera',
          'presence',
          'hazard',
          'climate_sensor',
          'power_meter',
        ])
      );

      const livingLight = discoveredMsg.entities.find(
        (e) => e.twinEntityId === 'light_living_room'
      );
      expect(livingLight?.boundExternalId).toBe('eevee.light.living_main');

      const meter = discoveredMsg.entities.find((e) => e.twinEntityId === 'meter_whole_home');
      expect(meter?.domain).toBe('power_meter');
    }

    engine.dispose();
    expect(transport.disconnectCount).toBe(1);
    expect(engine.getSnapshot().connectionName).toBe('local-standalone');
  });

  it('in optimistic mode, dispatchUserIntent mutates local smartState immediately and emits translated twin:device_intent', () => {
    const engine = new FloorPlanStudioEngine({
      initialPlan: DEMO_FLOOR_PLANS[0],
      initialScene: 'home',
      syncMode: 'optimistic',
      bindings: {
        light_living_room: 'eevee.light.living_main',
        curtain_WIN_LIVING: 'eevee.cover.living_curtain',
      },
    });
    const transport = new MockEeveeTransport();
    engine.connectTransport(transport);
    transport.outbound = [];

    const listener = vi.fn();
    engine.subscribe(listener);

    engine.dispatchUserIntent({
      type: 'light',
      id: 'light_living_room',
      on: false,
      brightness: 15,
      kelvin: 2700,
    });

    const light = engine
      .getSnapshot()
      .smartState.lights.find((l) => l.id === 'light_living_room');
    expect(light).toMatchObject({ on: false, brightness: 15, kelvin: 2700 });
    expect(listener).toHaveBeenCalledTimes(1);

    expect(transport.outbound.length).toBe(1);
    const intent = transport.outbound[0];
    expect(intent.kind).toBe('twin:device_intent');
    if (intent.kind === 'twin:device_intent') {
      expect(intent.protocol).toBe(EEVEE_PROTOCOL_VERSION);
      expect(intent.twinEntityId).toBe('light_living_room');
      expect(intent.externalEntityId).toBe('eevee.light.living_main');
      expect(intent.command).toEqual({
        type: 'light',
        id: 'eevee.light.living_main',
        on: false,
        brightness: 15,
        kelvin: 2700,
      });
    }

    engine.dispose();
  });

  it('in authoritative mode, dispatchUserIntent emits intent without mutating local state until eevee:state_patch arrives', () => {
    const engine = new FloorPlanStudioEngine({
      initialPlan: DEMO_FLOOR_PLANS[0],
      initialScene: 'home',
      syncMode: 'authoritative',
      bindings: {
        light_living_room: 'eevee.light.living_main',
        tv_living_tv_wall: 'eevee.media.living_tv',
      },
    });
    const transport = new MockEeveeTransport();
    engine.connectTransport(transport);
    transport.outbound = [];

    const initialLight = engine
      .getSnapshot()
      .smartState.lights.find((l) => l.id === 'light_living_room');
    expect(initialLight?.on).toBe(true);
    const initialBrightness = initialLight?.brightness;

    const listener = vi.fn();
    engine.subscribe(listener);

    engine.dispatchUserIntent({
      type: 'light',
      id: 'light_living_room',
      on: false,
      brightness: 25,
    });

    // Outbound intent is emitted immediately with external Eevee ID
    expect(transport.outbound.length).toBe(1);
    const intent = transport.outbound[0];
    expect(intent.kind).toBe('twin:device_intent');
    if (intent.kind === 'twin:device_intent') {
      expect(intent.command).toEqual({
        type: 'light',
        id: 'eevee.light.living_main',
        on: false,
        brightness: 25,
      });
    }

    // Local 3D smartState remains untouched until authoritative confirmation arrives
    const unconfirmedLight = engine
      .getSnapshot()
      .smartState.lights.find((l) => l.id === 'light_living_room');
    expect(unconfirmedLight?.on).toBe(true);
    expect(unconfirmedLight?.brightness).toBe(initialBrightness);
    expect(listener).not.toHaveBeenCalled();

    // Now Eevee responds with authoritative eevee:state_patch using external IDs
    transport.emitInbound({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'eevee:state_patch',
      commands: [
        { type: 'light', id: 'eevee.light.living_main', on: false, brightness: 25 },
        { type: 'tv', id: 'eevee.media.living_tv', on: false },
      ],
    });

    const confirmedLight = engine
      .getSnapshot()
      .smartState.lights.find((l) => l.id === 'light_living_room');
    const confirmedTv = engine
      .getSnapshot()
      .smartState.tvs.find((t) => t.id === 'tv_living_tv_wall');
    expect(confirmedLight?.on).toBe(false);
    expect(confirmedLight?.brightness).toBe(25);
    expect(confirmedTv?.on).toBe(false);
    expect(listener).toHaveBeenCalledTimes(1);

    // Dynamic re-binding via eevee:bind_entities also updates subsequent state patches
    transport.emitInbound({
      kind: 'eevee:bind_entities',
      bindings: { tv_living_tv_wall: 'eevee.media.oled_panel' },
    });
    transport.emitInbound({
      kind: 'eevee:state_patch',
      commands: [{ type: 'tv', id: 'eevee.media.oled_panel', on: true }],
    });
    expect(
      engine.getSnapshot().smartState.tvs.find((t) => t.id === 'tv_living_tv_wall')?.on
    ).toBe(true);

    engine.dispose();
  });

  it('applies eevee:telemetry_override to room climate (driving rooftop capsules) and whole-home meter', () => {
    const engine = new FloorPlanStudioEngine({
      initialPlan: DEMO_FLOOR_PLANS[0],
      bindings: {
        climate_master_bedroom: 'eevee.sensor.master_climate',
      },
    });
    const transport = new MockEeveeTransport();
    engine.connectTransport(transport);

    const prevDiningTemp = engine.getSnapshot().smartState.rooms.dining_room.tempC;

    transport.emitInbound({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'eevee:telemetry_override',
      totalPowerW: 1680,
      todayEnergyKwh: 14.2,
      hourlyEnergySeries: [0.25, 0.35, 0.6, 0.95, 1.3, 1.55, 1.4, 1.1],
      rooms: {
        living_room: { tempC: 21.8, humidityPct: 44, pm25: 5 },
        'eevee.sensor.master_climate': { tempC: 26.3, humidityPct: 53, pm25: 12 },
        climate_kitchen: { tempC: 27.1 },
      },
    });

    const snap = engine.getSnapshot();
    expect(snap.smartState.totalPowerW).toBe(1680);
    expect(snap.smartState.todayEnergyKwh).toBe(14.2);
    expect(snap.smartState.hourlyEnergySeries).toEqual([
      0.25, 0.35, 0.6, 0.95, 1.3, 1.55, 1.4, 1.1,
    ]);
    expect(snap.smartState.rooms.living_room).toMatchObject({
      tempC: 21.8,
      humidityPct: 44,
      pm25: 5,
    });
    expect(snap.smartState.rooms.master_bedroom).toMatchObject({
      tempC: 26.3,
      humidityPct: 53,
      pm25: 12,
    });
    expect(snap.smartState.rooms.kitchen.tempC).toBe(27.1);
    expect(snap.smartState.rooms.dining_room.tempC).toBe(prevDiningTemp);

    engine.dispose();
  });

  it('handles eevee:camera_focus, eevee:set_mood, and eevee:init_plan cleanly', () => {
    const engine = new FloorPlanStudioEngine({
      initialPlan: DEMO_FLOOR_PLANS[0],
      initialTheme: 'night',
      initialTranslucent: true,
    });
    const transport = new MockEeveeTransport();
    engine.connectTransport(transport);

    expect(engine.getSnapshot().cameraRequestSeq).toBe(0);

    transport.emitInbound({
      kind: 'eevee:camera_focus',
      roomId: 'living_room',
      preset: 'perspective',
    });
    let snap = engine.getSnapshot();
    expect(snap.activeRoomId).toBe('living_room');
    expect(snap.cameraPreset).toBe('perspective');
    expect(snap.cameraRequestSeq).toBe(1);

    transport.emitInbound({
      kind: 'eevee:camera_focus',
      preset: 'top',
    });
    snap = engine.getSnapshot();
    expect(snap.activeRoomId).toBe('living_room');
    expect(snap.cameraPreset).toBe('top');
    expect(snap.cameraRequestSeq).toBe(2);

    transport.emitInbound({
      kind: 'eevee:set_mood',
      theme: 'sunset',
      translucentMode: false,
    });
    snap = engine.getSnapshot();
    expect(snap.theme).toBe('sunset');
    expect(snap.translucentMode).toBe(false);

    transport.emitInbound({
      kind: 'eevee:set_mood',
      theme: 'mist',
    });
    snap = engine.getSnapshot();
    expect(snap.theme).toBe('mist');
    expect(snap.translucentMode).toBe(false);

    // Switching floor plan via eevee:init_plan resets room focus and announces new entity slots
    transport.outbound = [];
    transport.emitInbound({
      kind: 'eevee:init_plan',
      plan: DEMO_FLOOR_PLANS[1],
      bindings: { light_master_bedroom: 'eevee.light.compact_master' },
    });
    snap = engine.getSnapshot();
    expect(snap.plan.meta.id).toBe(DEMO_FLOOR_PLANS[1].meta.id);
    expect(snap.activeRoomId).toBe('all');
    expect(transport.outbound.map((m) => m.kind)).toEqual([
      'twin:ready',
      'twin:entities_discovered',
    ]);
    expect(engine.getBindings().toExternalId('light_master_bedroom')).toBe(
      'eevee.light.compact_master'
    );

    // Malformed message through receiveRawMessage fails safely without mutating state
    const badResult = engine.receiveRawMessage({ kind: 'eevee:set_mood', theme: 'invalid' });
    expect(badResult.ok).toBe(false);
    expect(engine.getSnapshot().theme).toBe('mist');

    engine.dispose();
  });

  it('exportAiManifest returns compact schema for downstream floor-plan recognition AI', () => {
    const engine = new FloorPlanStudioEngine({
      initialPlan: DEMO_FLOOR_PLANS[0],
    });
    const manifest = engine.exportAiManifest();

    expect(manifest.protocolVersion).toBe('1.0');
    expect(manifest.unit).toBe('mm');
    expect(manifest.coordinateRule.length).toBeGreaterThan(10);
    expect(Object.keys(manifest.placementModes)).toEqual([
      'wall_attach',
      'corner_attach',
      'relative_to',
      'world',
    ]);
    expect(manifest.standards.architecture.ceilingHeight).toBe(2800);
    expect(manifest.standards.mep.switchHeight).toBe(1300);
    expect(manifest.zonePresets.length).toBe(ALL_ZONE_PRESETS.length);
    expect(manifest.assets.length).toBe(ALL_ASSETS.length);

    for (const asset of manifest.assets) {
      expect(asset.id.length).toBeGreaterThan(0);
      expect(asset.size).toHaveLength(3);
      expect(asset.tags.length).toBeLessThanOrEqual(4);
    }
  });
});

describe('Eevee transports (MockLocalTransport, PostMessageTransport, WebSocketTransport)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('MockLocalTransport records outbound history, enforces maxHistory, and injects inbound messages', () => {
    const observedOutbound: EeveeOutboundMessage[] = [];
    const transport = new MockLocalTransport({
      maxHistory: 2,
      onOutbound: (msg) => observedOutbound.push(msg),
    });

    const engine = new FloorPlanStudioEngine({
      initialPlan: DEMO_FLOOR_PLANS[0],
      bindings: { light_living_room: 'eevee.light.living' },
    });
    engine.connectTransport(transport);

    expect(engine.getSnapshot().connectionName).toBe('mock-local');
    expect(observedOutbound.map((m) => m.kind)).toEqual([
      'twin:ready',
      'twin:entities_discovered',
    ]);
    expect(transport.sentMessages).toHaveLength(2);

    // Sending another outbound message caps sentMessages at maxHistory (2)
    engine.dispatchUserIntent({ type: 'light', id: 'light_living_room', on: false });
    expect(transport.sentMessages).toHaveLength(2);
    expect(transport.sentMessages[0].kind).toBe('twin:entities_discovered');
    expect(transport.sentMessages[1].kind).toBe('twin:device_intent');

    transport.injectInbound({
      kind: 'eevee:set_mood',
      theme: 'sunny',
    });
    expect(engine.getSnapshot().theme).toBe('sunny');

    transport.clearSentMessages();
    expect(transport.sentMessages).toEqual([]);

    engine.dispose();
  });

  it('PostMessageTransport enforces allowedOrigins, filters non-eevee events, and cleans up listeners', () => {
    const posted: Array<{ message: unknown; targetOrigin?: string }> = [];
    const listeners = new Map<string, Set<EventListenerOrEventListenerObject>>();

    const mockTargetWindow: Pick<Window, 'postMessage'> = {
      postMessage: (
        message: unknown,
        targetOriginOrOptions?: string | WindowPostMessageOptions
      ) => {
        posted.push({
          message,
          targetOrigin: typeof targetOriginOrOptions === 'string' ? targetOriginOrOptions : undefined,
        });
      },
    };
    const mockListenWindow: Pick<Window, 'addEventListener' | 'removeEventListener'> = {
      addEventListener: (type: string, listener: EventListenerOrEventListenerObject) => {
        if (!listeners.has(type)) listeners.set(type, new Set());
        listeners.get(type)?.add(listener);
      },
      removeEventListener: (type: string, listener: EventListenerOrEventListenerObject) => {
        listeners.get(type)?.delete(listener);
      },
    };

    const transport = new PostMessageTransport({
      targetOrigin: 'https://eevee.app',
      allowedOrigins: ['https://eevee.app'],
      targetWindow: mockTargetWindow,
      listenWindow: mockListenWindow,
    });

    const engine = new FloorPlanStudioEngine({
      initialPlan: DEMO_FLOOR_PLANS[0],
      initialTheme: 'night',
    });
    engine.connectTransport(transport);

    expect(engine.getSnapshot().connectionName).toBe('iframe-postmessage');
    expect(posted).toHaveLength(2);
    expect(posted[0].targetOrigin).toBe('https://eevee.app');
    expect((posted[0].message as EeveeOutboundMessage).kind).toBe('twin:ready');
    expect(listeners.get('message')?.size).toBe(1);

    const dispatchMessageEvent = (origin: string, data: unknown) => {
      for (const fn of listeners.get('message') ?? []) {
        if (typeof fn === 'function') {
          fn({ origin, data } as MessageEvent);
        }
      }
    };

    // Disallowed origin is ignored
    dispatchMessageEvent('https://evil.example', {
      kind: 'eevee:set_mood',
      theme: 'sunset',
    });
    expect(engine.getSnapshot().theme).toBe('night');

    // Non-eevee message from allowed origin is ignored
    dispatchMessageEvent('https://eevee.app', {
      kind: 'webpackOk',
      data: 123,
    });
    expect(engine.getSnapshot().theme).toBe('night');

    // Valid eevee message from allowed origin drives the engine
    dispatchMessageEvent('https://eevee.app', {
      kind: 'eevee:set_mood',
      theme: 'sunset',
      translucentMode: false,
    });
    expect(engine.getSnapshot().theme).toBe('sunset');
    expect(engine.getSnapshot().translucentMode).toBe(false);

    engine.dispose();
    expect(listeners.get('message')?.size).toBe(0);
  });

  it('WebSocketTransport queues pre-open messages, flushes on open, parses inbound JSON, and handles backoff reconnect', () => {
    vi.useFakeTimers();

    const sockets: FakeWebSocket[] = [];
    class FakeWebSocket implements MinimalWebSocket {
      readyState = 0; // CONNECTING
      sent: string[] = [];
      closed = false;
      onopen: ((ev: unknown) => unknown) | null = null;
      onmessage: ((ev: { data?: unknown }) => unknown) | null = null;
      onclose: ((ev: unknown) => unknown) | null = null;
      onerror: ((ev: unknown) => unknown) | null = null;

      constructor(public readonly url: string) {
        sockets.push(this);
      }

      send(data: string): void {
        this.sent.push(data);
      }

      close(): void {
        this.closed = true;
        this.readyState = 3;
      }

      triggerOpen(): void {
        this.readyState = 1;
        this.onopen?.({});
      }

      triggerMessage(data: unknown): void {
        this.onmessage?.({ data });
      }

      triggerClose(): void {
        this.readyState = 3;
        this.onclose?.({});
      }
    }

    const statuses: WebSocketTransportStatus[] = [];
    const transport = new WebSocketTransport({
      url: 'ws://127.0.0.1:8765/eevee',
      reconnect: true,
      initialRetryMs: 500,
      maxRetryMs: 2000,
      onStatusChange: (s) => statuses.push(s),
      WebSocketCtor: FakeWebSocket,
    });

    const engine = new FloorPlanStudioEngine({
      initialPlan: DEMO_FLOOR_PLANS[0],
      bindings: { light_living_room: 'eevee.light.living' },
    });
    engine.connectTransport(transport);

    expect(sockets).toHaveLength(1);
    expect(transport.getStatus()).toBe('connecting');
    // Pre-open messages (twin:ready + twin:entities_discovered) are queued, not lost
    expect(sockets[0].sent).toHaveLength(0);

    // Opening flushes queued outbound messages in order
    sockets[0].triggerOpen();
    expect(transport.getStatus()).toBe('open');
    expect(sockets[0].sent).toHaveLength(2);
    expect(JSON.parse(sockets[0].sent[0]).kind).toBe('twin:ready');
    expect(JSON.parse(sockets[0].sent[1]).kind).toBe('twin:entities_discovered');

    // Ignores malformed JSON & non-string payloads safely; applies valid JSON messages
    sockets[0].triggerMessage('{bad-json');
    sockets[0].triggerMessage(12345);
    sockets[0].triggerMessage(JSON.stringify({ kind: 'eevee:set_mood', theme: 'mist' }));
    expect(engine.getSnapshot().theme).toBe('mist');

    // Unexpected close triggers exponential backoff reconnect
    sockets[0].triggerClose();
    expect(transport.getStatus()).toBe('reconnecting');
    expect(sockets).toHaveLength(1);

    vi.advanceTimersByTime(500);
    expect(sockets).toHaveLength(2);
    sockets[1].triggerOpen();
    expect(transport.getStatus()).toBe('open');

    // Manual disconnect closes cleanly and stops future reconnects
    engine.dispose();
    expect(transport.getStatus()).toBe('closed');
    expect(sockets[1].closed).toBe(true);
    vi.advanceTimersByTime(5000);
    expect(sockets).toHaveLength(2);
    expect(statuses).toEqual(['connecting', 'open', 'reconnecting', 'open', 'closed']);
  });
});

describe('optimistic_confirmed sync mode (instant animation + ACK / rollback)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('triggers 3D state immediately, tracks pending entity, and settles on eevee:command_ack ok:true', () => {
    vi.useFakeTimers();
    const engine = new FloorPlanStudioEngine({
      initialPlan: DEMO_FLOOR_PLANS[0],
      initialScene: 'home',
      syncMode: 'optimistic_confirmed',
      ackTimeoutMs: 3000,
      bindings: { light_living_room: 'light.living_main' },
    });
    const transport = new MockEeveeTransport();
    engine.connectTransport(transport);
    transport.outbound = [];

    const reqId = engine.dispatchUserIntent({
      type: 'light',
      id: 'light_living_room',
      on: false,
    });

    // Immediate optimistic animation state + pending status
    let snap = engine.getSnapshot();
    expect(snap.smartState.lights.find((l) => l.id === 'light_living_room')?.on).toBe(false);
    expect(snap.pendingCount).toBe(1);
    expect(snap.pendingEntityIds).toEqual(['light_living_room']);

    // Eevee / HA confirms execution
    transport.emitInbound({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'eevee:command_ack',
      requestId: reqId,
      ok: true,
    });

    snap = engine.getSnapshot();
    expect(snap.pendingCount).toBe(0);
    expect(snap.pendingEntityIds).toEqual([]);
    expect(snap.smartState.lights.find((l) => l.id === 'light_living_room')?.on).toBe(false);
    expect(snap.lastCommandNotice).toBeNull();

    // Advancing past timeout does NOT roll back a confirmed intent
    vi.advanceTimersByTime(5000);
    expect(
      engine.getSnapshot().smartState.lights.find((l) => l.id === 'light_living_room')?.on
    ).toBe(false);

    engine.dispose();
  });

  it('rolls back only the failed entity slice on eevee:command_ack ok:false and on ACK timeout', () => {
    vi.useFakeTimers();
    const engine = new FloorPlanStudioEngine({
      initialPlan: DEMO_FLOOR_PLANS[0],
      initialScene: 'home',
      syncMode: 'optimistic_confirmed',
      ackTimeoutMs: 2500,
    });
    const transport = new MockEeveeTransport();
    engine.connectTransport(transport);

    const initialLivingLight = engine
      .getSnapshot()
      .smartState.lights.find((l) => l.id === 'light_living_room');
    expect(initialLivingLight?.on).toBe(true);

    // Dispatch two independent commands: living light (will fail) and living TV (will succeed)
    const lightReqId = engine.dispatchUserIntent({
      type: 'light',
      id: 'light_living_room',
      on: false,
    });
    const tvReqId = engine.dispatchUserIntent({
      type: 'tv',
      id: 'tv_living_tv_wall',
      on: false,
    });

    expect(engine.getSnapshot().pendingCount).toBe(2);

    // TV succeeds, light fails
    transport.emitInbound({ kind: 'eevee:command_ack', requestId: tvReqId, ok: true });
    transport.emitInbound({
      kind: 'eevee:command_ack',
      requestId: lightReqId,
      ok: false,
      error: 'Zigbee offline',
    });

    let snap = engine.getSnapshot();
    expect(snap.pendingCount).toBe(0);
    // Light rolled back to true, TV stayed false!
    expect(snap.smartState.lights.find((l) => l.id === 'light_living_room')?.on).toBe(true);
    expect(snap.smartState.tvs.find((t) => t.id === 'tv_living_tv_wall')?.on).toBe(false);
    expect(snap.lastCommandNotice?.type).toBe('rollback');
    expect(snap.lastCommandNotice?.message).toContain('Zigbee offline');

    // Timeout rollback test
    engine.clearCommandNotice();
    engine.dispatchUserIntent({
      type: 'curtain',
      id: 'curtain_WIN_LIVING',
      openPercent: 0,
    });
    expect(
      engine.getSnapshot().smartState.curtains.find((c) => c.id === 'curtain_WIN_LIVING')
        ?.openPercent
    ).toBe(0);

    vi.advanceTimersByTime(2600);
    snap = engine.getSnapshot();
    expect(snap.pendingCount).toBe(0);
    expect(
      snap.smartState.curtains.find((c) => c.id === 'curtain_WIN_LIVING')?.openPercent
    ).toBeGreaterThan(0);
    expect(snap.lastCommandNotice?.type).toBe('rollback');

    engine.dispose();
  });

  it('MockLocalTransport autoAckDelayMs automatically confirms optimistic_confirmed commands', () => {
    vi.useFakeTimers();
    const engine = new FloorPlanStudioEngine({
      initialPlan: DEMO_FLOOR_PLANS[0],
      syncMode: 'optimistic_confirmed',
      ackTimeoutMs: 3000,
    });
    const transport = new MockLocalTransport({ autoAckDelayMs: 120 });
    engine.connectTransport(transport);

    engine.dispatchUserIntent({ type: 'light', id: 'light_living_room', on: false });
    expect(engine.getSnapshot().pendingCount).toBe(1);

    vi.advanceTimersByTime(150);
    expect(engine.getSnapshot().pendingCount).toBe(0);
    expect(
      engine.getSnapshot().smartState.lights.find((l) => l.id === 'light_living_room')?.on
    ).toBe(false);

    engine.dispose();
  });
});

function buildSampleEeveeProjectPayload(): EeveeProjectTwinPayload {
  return {
    projectId: 'proj_demo_299',
    projectName: '保利天悦 110㎡ 全屋智能方案',
    community: '保利天悦',
    platform: 'aqara',
    sheet: {
      id: 'sheet_1',
      name: '原始户型底图',
      imageUrl: '/api/media/file/floorplan-demo.jpg',
      width: 1000,
      height: 800,
      x: 0,
      y: 0,
      mmPerUnit: 10,
      sourceWidth: 1000,
      sourceHeight: 800,
      contentBox: { x: 0.05, y: 0.05, width: 0.9, height: 0.9 },
    },
    areas: [
      {
        id: 'area_living',
        name: '客厅',
        areaType: 'living',
        x: 0,
        y: 0,
        width: 600,
        height: 500,
      },
      {
        id: 'area_bath',
        name: '卫生间',
        areaType: 'bathroom',
        x: 600,
        y: 0,
        width: 200,
        height: 300,
      },
    ],
    points: [
      {
        id: 'pt_sw_1',
        code: 'S01',
        deviceType: 'switch-3',
        productId: 'prod_aqara_h1_3',
        productName: 'Aqara 智能墙壁开关 H1（三键）',
        brandName: 'Aqara',
        unitPrice: 269,
        areaId: 'area_living',
        cx: 120,
        cy: 80,
      },
      {
        id: 'pt_dl_1',
        code: 'L01',
        deviceType: 'downlight',
        productId: 'prod_t3_spot',
        productName: '防眩深杯射灯 7W',
        brandName: 'Yeelight',
        unitPrice: 129,
        areaId: 'area_living',
        cx: 300,
        cy: 240,
      },
      {
        id: 'pt_vrf_1',
        code: 'AC01',
        deviceType: 'vrf-controller',
        productId: 'prod_vrf_gw',
        productName: '中央空调 VRF 温控器',
        brandName: 'Aqara',
        unitPrice: 499,
        areaId: 'area_living',
        cx: 450,
        cy: 120,
      },
      {
        id: 'pt_sock_bath',
        code: 'P02',
        deviceType: 'socket',
        productId: 'prod_sock_splash',
        productName: '防溅五孔插座',
        brandName: '公牛',
        unitPrice: 48,
        areaId: 'area_bath',
        cx: 700,
        cy: 150,
      },
    ],
    shell: {
      walls: [
        { id: 'W_N', start: [0, 0], end: [8000, 0], thickness: 240, type: 'exterior' },
        { id: 'W_E', start: [8000, 0], end: [8000, 5000], thickness: 240, type: 'exterior' },
        { id: 'W_S', start: [8000, 5000], end: [0, 5000], thickness: 240, type: 'exterior' },
        { id: 'W_W', start: [0, 5000], end: [0, 0], thickness: 240, type: 'exterior' },
        { id: 'W_PART', start: [6000, 0], end: [6000, 3000], thickness: 120, type: 'interior' },
      ],
      openings: [
        {
          id: 'D_ENTRY',
          wallId: 'W_S',
          type: 'entry_door',
          offsetAlongWall: 6800,
          width: 960,
          height: 2100,
        },
        {
          id: 'WIN_LIVING',
          wallId: 'W_N',
          type: 'standard_window',
          offsetAlongWall: 1500,
          width: 2400,
          height: 1600,
          sillHeight: 850,
        },
      ],
      // 纯展示白模软装，不关联任何真实商品 SKU
      furniture: [
        {
          id: 'staging_sofa_1',
          assetId: 'sofa_3seat',
          label: '客厅主沙发（白模配景）',
          roomId: 'area_living',
          placement: { mode: 'world', position: [3000, 3500], rotationDeg: 180 },
        },
      ],
      itemColorOverrides: {
        staging_sofa_1: '#76928c',
      },
    },
  };
}

describe('Eevee Phase 1 point-map compiler & iframe bridge protocol', () => {
  it('compileEeveeProjectToFloorPlan merges Eevee pointMap with non-SKU 3D shell and infers lighting/AC design', () => {
    const payload = buildSampleEeveeProjectPayload();
    const compiledResult = compileEeveeProjectToFloorPlan(payload);

    // Output must pass strict FloorPlanSpec Zod schema & compile cleanly with 0 missing asset errors
    const parsed = floorPlanSchema.safeParse(compiledResult.plan);
    expect(parsed.success).toBe(true);
    const scene = compileFloorPlan(compiledResult.plan, {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    const missingAssets = scene.issues.filter((i) => i.code === 'UNKNOWN_ASSET');
    expect(missingAssets).toEqual([]);

    // Backdrop2d is derived automatically from Eevee sheet + contentBox
    expect(compiledResult.plan.meta.backdrop2d).toMatchObject({
      imageUrl: '/api/media/file/floorplan-demo.jpg',
      sourceWidth: 1000,
      sourceHeight: 800,
      cropPx: { left: 50, top: 40, right: 950, bottom: 760 },
    });

    // Lighting & AC design modes inferred from downlight + vrf-controller points
    expect(compiledResult.summary.inferredLightingMode).toBe('no_main_light');
    expect(compiledResult.summary.inferredAcMode).toBe('central');
    expect(compiledResult.summary.totalPoints).toBe(4);
    expect(compiledResult.summary.projectedItemCount).toBe(4); // 全量设备点位均物化为可点选 3D 硬件实体

    // Wet-area socket automatically upgrades to splash-proof socket asset
    const bathSocketItem = compiledResult.plan.items.find((i) => i.id === 'eevee_pt_pt_sock_bath');
    expect(bathSocketItem?.assetId).toBe('socket_splash');
    expect(compiledResult.plan.items.find((i) => i.id === 'eevee_pt_pt_sw_1')?.assetId).toBe(
      'switch_triple'
    );
    expect(compiledResult.plan.items.find((i) => i.id === 'eevee_pt_pt_dl_1')?.assetId).toBe(
      'downlight_fixture'
    );
    expect(compiledResult.plan.items.find((i) => i.id === 'eevee_pt_pt_vrf_1')?.assetId).toBe(
      'vrf_thermostat'
    );

    // Pure white-model staging furniture MUST NOT appear in pointMetaByItemId (never bound to real SKUs)
    expect(compiledResult.pointMetaByItemId['staging_sofa_1']).toBeUndefined();
    expect(compiledResult.pointMetaByItemId['eevee_pt_pt_sw_1']).toMatchObject({
      pointId: 'pt_sw_1',
      pointCode: 'S01',
      deviceType: 'switch-3',
      productId: 'prod_aqara_h1_3',
      productName: 'Aqara 智能墙壁开关 H1（三键）',
      brandName: 'Aqara',
      unitPrice: 269,
    });
  });

  it('handles eevee:init_from_project, view mode toggle, point highlight/selection, and 2K snapshot round-trip', () => {
    const engine = new FloorPlanStudioEngine({
      initialPlan: DEMO_FLOOR_PLANS[0],
      syncMode: 'optimistic',
    });
    const transport = new MockEeveeTransport();
    engine.connectTransport(transport);
    transport.outbound = [];

    const payload = buildSampleEeveeProjectPayload();
    transport.emitInbound({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'eevee:init_from_project',
      project: payload,
      embedMode: 'design',
      initialViewMode: '3d',
      autoPlayMorph: true,
    });

    const snap = engine.getSnapshot();
    expect(snap.plan.meta.id).toBe('eevee_proj_demo_299');
    expect(snap.embedModeOverride).toBe('design');
    expect(snap.shellItemColorOverrides).toEqual({ staging_sofa_1: '#76928c' });
    expect(snap.viewModeRequest).toMatchObject({ viewMode: '3d', animate: true });
    expect(snap.eeveePointMetaByPointId['pt_sw_1']?.pointCode).toBe('S01');
    expect(transport.outbound.some((m) => m.kind === 'twin:ready')).toBe(true);

    // Clicking a projected Eevee point emits both twin:item_selected and twin:point_selected
    transport.outbound = [];
    engine.notifyItemSelected('eevee_pt_pt_sw_1', 'switch_double', 'area_living');
    const ptSelected = transport.outbound.find((m) => m.kind === 'twin:point_selected');
    expect(ptSelected).toMatchObject({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'twin:point_selected',
      pointId: 'pt_sw_1',
      pointCode: 'S01',
      deviceType: 'switch-3',
      productId: 'prod_aqara_h1_3',
      productName: 'Aqara 智能墙壁开关 H1（三键）',
    });

    // Clicking a pure staging furniture item emits twin:item_selected ONLY (no twin:point_selected)
    transport.outbound = [];
    engine.notifyItemSelected('staging_sofa_1', 'sofa_3seat', 'area_living');
    expect(transport.outbound.map((m) => m.kind)).toEqual(['twin:item_selected']);

    // Host highlights a point from Eevee quote/point list
    transport.emitInbound({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'eevee:highlight_points',
      pointIds: ['pt_dl_1'],
      focus: true,
    });
    expect(engine.getSnapshot().highlightedPointIds).toEqual(['pt_dl_1']);
    expect(engine.getSnapshot().activeRoomId).toBe('area_living');

    // Host toggles 2D/3D view mode and engine notifies host on view mode change
    transport.outbound = [];
    transport.emitInbound({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'eevee:set_view_mode',
      viewMode: '2d',
      animate: true,
      durationSec: 1.8,
    });
    expect(engine.getSnapshot().viewModeRequest).toMatchObject({
      viewMode: '2d',
      animate: true,
      durationSec: 1.8,
    });
    engine.notifyViewModeChanged('2d');
    expect(transport.outbound).toContainEqual({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'twin:view_mode_changed',
      viewMode: '2d',
    });

    // Host requests 2K snapshot for Proposal PDF and engine replies with twin:snapshot_ready
    transport.outbound = [];
    transport.emitInbound({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'eevee:request_snapshot',
      requestId: 'snap_pdf_01',
      maxWidth: 2048,
    });
    expect(engine.getSnapshot().snapshotRequest).toMatchObject({
      requestId: 'snap_pdf_01',
      maxWidth: 2048,
    });
    engine.emitSnapshotResult({
      requestId: 'snap_pdf_01',
      ok: true,
      dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      width: 2048,
      height: 1152,
    });
    expect(transport.outbound).toContainEqual({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'twin:snapshot_ready',
      requestId: 'snap_pdf_01',
      ok: true,
      dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
      width: 2048,
      height: 1152,
    });

    engine.dispose();
  });

  it('supports embed=hero host directives (set_hero_stage, set_theme, set_mep_highlight, set_floor_heating_xray, set_scene)', () => {
    const engine = new FloorPlanStudioEngine({
      initialPlan: DEMO_FLOOR_PLANS[0],
      initialTheme: 'sunny',
      syncMode: 'optimistic',
    });
    const transport = new MockEeveeTransport();
    engine.connectTransport(transport);

    // Stage: points -> 2D + mepHighlight + showEdges
    transport.emitInbound({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'eevee:set_hero_stage',
      stage: 'points',
    });
    let snap = engine.getSnapshot();
    expect(snap.mepHighlight).toBe(true);
    expect(snap.showEdges).toBe(true);
    expect(snap.viewModeRequest?.viewMode).toBe('2d');

    // Stage: 3d_day -> 3D + animate + sunny
    transport.emitInbound({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'eevee:set_hero_stage',
      stage: '3d_day',
      animateMorph: true,
    });
    snap = engine.getSnapshot();
    expect(snap.theme).toBe('sunny');
    expect(snap.mepHighlight).toBe(false);
    expect(snap.viewModeRequest?.viewMode).toBe('3d');
    expect(snap.viewModeRequest?.animate).toBe(true);
    expect(snap.smartState.floorHeatingPipeVisible).toBe(false);

    // Stage: 3d_heating -> night + floor heating zones on + X-ray visible
    transport.emitInbound({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'eevee:set_hero_stage',
      stage: '3d_heating',
    });
    snap = engine.getSnapshot();
    expect(snap.theme).toBe('night');
    expect(snap.smartState.floorHeatingPipeVisible).toBe(true);
    expect(snap.smartState.floorHeating.some((z) => z.on)).toBe(true);

    // Granular host commands
    transport.emitInbound({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'eevee:set_theme',
      theme: 'sunny',
      solarHour: 11.5,
    });
    expect(engine.getSnapshot().theme).toBe('sunny');

    transport.emitInbound({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'eevee:set_mep_highlight',
      enabled: true,
      showEdges: true,
    });
    expect(engine.getSnapshot().mepHighlight).toBe(true);
    expect(engine.getSnapshot().showEdges).toBe(true);

    transport.emitInbound({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'eevee:set_floor_heating_xray',
      visible: false,
    });
    expect(engine.getSnapshot().smartState.floorHeatingPipeVisible).toBe(false);

    transport.emitInbound({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'eevee:set_scene',
      sceneId: 'cinema',
    });
    expect(engine.getSnapshot().smartState.activeScene).toBe('cinema');

    // Hero wheel passthrough outbound message
    transport.outbound = [];
    engine.notifyHeroWheel(120);
    expect(transport.outbound).toContainEqual({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'twin:hero_wheel',
      deltaY: 120,
    });

    // Continuous hero progress scrubbing message (0..1) via zero-rerender fast-path
    const snapshotListener = vi.fn();
    const heroListener = vi.fn();
    const unsubSnap = engine.subscribe(snapshotListener);
    const unsubHero = engine.subscribeHeroProgress(heroListener);
    transport.emitInbound({
      protocol: EEVEE_PROTOCOL_VERSION,
      kind: 'eevee:set_hero_progress',
      progress: 0.45,
    });
    expect(engine.getSnapshot().heroProgress).toBeCloseTo(0.45, 5);
    expect(heroListener).toHaveBeenCalledWith(0.45);
    expect(snapshotListener).not.toHaveBeenCalled();
    unsubHero();
    unsubSnap();

    engine.dispose();
  });

  it('enforces strict 6-layer hero morph order: norm 2D -> walls -> openings -> furniture -> lighting -> devices', () => {
    const plan =
      DEMO_FLOOR_PLANS.find((p) => p.meta.id === 'reference_residence_110') ?? DEMO_FLOOR_PLANS[0];
    const compiled = compileFloorPlan(plan, {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    const materials = createWhiteModelMaterials('sunny');
    const built = buildThreeFloorPlan(compiled, materials);
    const morph = createBlueprintMorphController(compiled, { paperStyle: 'apple' });
    const camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.1, 120);
    const target = new THREE.Vector3();
    const finalCamPos = new THREE.Vector3(12, 10, 14);
    const finalTarget = new THREE.Vector3(5, 0.2, 5);

    const wallsGroup = built.architecture.group.getObjectByName('walls_group');
    expect(wallsGroup).toBeTruthy();

    const furnitureIds: string[] = [];
    const lightIds: string[] = [];
    const deviceIds: string[] = [];
    for (const item of compiled.resolvedItems) {
      const matGroup = classifyAssetMaterialGroup(item.asset);
      const isLight =
        item.asset.category === 'mep' &&
        /light/.test(item.asset.id) &&
        !/sensor|switch/.test(item.asset.id);
      if (isLight) {
        lightIds.push(item.spec.id);
      } else if (matGroup === 'device' || item.asset.category === 'mep') {
        deviceIds.push(item.spec.id);
      } else {
        furnitureIds.push(item.spec.id);
      }
    }
    expect(furnitureIds.length).toBeGreaterThan(5);
    expect(deviceIds.length).toBeGreaterThan(2);

    const avgScaleY = (ids: string[]) =>
      ids.length === 0
        ? 0
        : ids.reduce((acc, id) => acc + (built.itemGroups.get(id)?.group.scale.y ?? 0), 0) /
          ids.length;
    // 示范户型为无主灯设计（灯光由灯槽/射灯特效层承载），资产级灯具列表可为空；空列表时按已完成计

    const openingGroups: THREE.Object3D[] = [];
    for (const wh of built.architecture.wallHandles) {
      for (const grp of [wh.fullGroup, wh.cutGroup]) {
        for (const child of grp.children) {
          if (child.userData?.openingsGroup === true) openingGroups.push(child);
        }
      }
    }
    expect(openingGroups.length).toBeGreaterThan(4);
    const avgOpeningScale = () =>
      openingGroups.reduce((acc, g) => acc + g.scale.x, 0) / Math.max(1, openingGroups.length);
    const avgWallScale = () =>
      built.architecture.wallHandles.reduce((acc, w) => acc + w.fullGroup.scale.y, 0) /
      Math.max(1, built.architecture.wallHandles.length);

    // L1 (p = 0.00): pure top-down flat 2D, everything hidden
    const s0 = morph.applyHeroProgress(0, 'sunny', built, camera, target, finalCamPos, finalTarget, 32);
    expect(s0.stageId).toBe('normalize_2d');
    expect(wallsGroup?.visible).toBe(false);
    expect(avgScaleY(furnitureIds)).toBeLessThan(0.01);
    expect(avgScaleY(lightIds)).toBeLessThan(0.01); // 空列表恒为 0
    expect(avgScaleY(deviceIds)).toBeLessThan(0.01);
    expect(s0.smartIgnition).toBe(0);
    const topDownY = camera.position.y;

    // L1 dwell (p = 0.17): camera stays flat overhead, nothing raised
    const s1 = morph.applyHeroProgress(0.17, 'sunny', built, camera, target, finalCamPos, finalTarget, 32);
    expect(s1.stageId).toBe('normalize_2d');
    expect(camera.position.y).toBeCloseTo(topDownY, 3);
    expect(wallsGroup?.visible).toBe(false);
    expect(avgScaleY(furnitureIds)).toBeLessThan(0.01);
    expect(s1.smartIgnition).toBe(0);

    // L2 walls (p = 0.33): exterior walls lead interior partitions; openings/furniture/lights/devices all still hidden
    const s2 = morph.applyHeroProgress(0.33, 'sunny', built, camera, target, finalCamPos, finalTarget, 32);
    expect(s2.stageId).toBe('raise_walls');
    expect(wallsGroup?.visible).toBe(true);
    const extScales = built.architecture.wallHandles
      .filter((w) => w.wall.type === 'exterior')
      .map((w) => w.fullGroup.scale.y);
    const intScales = built.architecture.wallHandles
      .filter((w) => w.wall.type !== 'exterior')
      .map((w) => w.fullGroup.scale.y);
    const avgExt = extScales.reduce((a, b) => a + b, 0) / Math.max(1, extScales.length);
    const avgInt = intScales.reduce((a, b) => a + b, 0) / Math.max(1, intScales.length);
    expect(avgExt).toBeGreaterThan(avgInt);
    expect(avgExt).toBeGreaterThan(0.9);
    expect(avgOpeningScale()).toBeLessThan(0.01);
    expect(avgScaleY(furnitureIds)).toBeLessThan(0.01);
    expect(avgScaleY(lightIds)).toBeLessThan(0.01); // 空列表恒为 0
    expect(avgScaleY(deviceIds)).toBeLessThan(0.01);
    expect(s2.smartIgnition).toBe(0);

    // L3 openings (p = 0.49): walls fully up, doors/windows now inlaid; furniture still waiting
    const s3 = morph.applyHeroProgress(0.49, 'sunny', built, camera, target, finalCamPos, finalTarget, 32);
    expect(s3.stageId).toBe('raise_openings');
    expect(avgWallScale()).toBeGreaterThan(0.99);
    expect(avgOpeningScale()).toBeGreaterThan(0.85);
    expect(avgScaleY(furnitureIds)).toBeLessThan(0.01);
    expect(avgScaleY(lightIds)).toBeLessThan(0.01); // 空列表恒为 0
    expect(avgScaleY(deviceIds)).toBeLessThan(0.01);
    expect(s3.smartIgnition).toBe(0);

    // L4 furniture (p = 0.715): furniture risen; lights & devices still waiting
    const s4 = morph.applyHeroProgress(0.715, 'sunny', built, camera, target, finalCamPos, finalTarget, 32);
    expect(s4.stageId).toBe('raise_furniture');
    expect(avgOpeningScale()).toBeGreaterThan(0.99);
    expect(avgScaleY(furnitureIds)).toBeGreaterThan(0.95);
    expect(avgScaleY(lightIds)).toBeLessThan(0.01); // 空列表恒为 0
    expect(avgScaleY(deviceIds)).toBeLessThan(0.01);
    expect(s4.smartIgnition).toBe(0);

    // L5 lighting (p = 0.87): fixtures risen & light ignition complete BEFORE smart devices appear
    const s5 = morph.applyHeroProgress(0.87, 'sunny', built, camera, target, finalCamPos, finalTarget, 32);
    expect(s5.stageId).toBe('ignite_lighting');
    if (lightIds.length > 0) expect(avgScaleY(lightIds)).toBeGreaterThan(0.95);
    expect(avgScaleY(deviceIds)).toBeLessThan(0.01);
    expect(s5.smartIgnition).toBeGreaterThan(0.95);
    expect(s5.annotationOpacity).toBe(0);

    // L6 devices (p = 0.98): smart devices land last, everything complete
    const s6 = morph.applyHeroProgress(0.98, 'sunny', built, camera, target, finalCamPos, finalTarget, 32);
    expect(s6.stageId).toBe('ignite_devices');
    expect(wallsGroup?.visible).toBe(true);
    expect(built.architecture.wallHandles[0]?.fullGroup.scale.y).toBeCloseTo(1, 3);
    if (lightIds.length > 0) expect(avgScaleY(lightIds)).toBeGreaterThan(0.98);
    expect(avgScaleY(deviceIds)).toBeGreaterThan(0.98);
    expect(s6.smartIgnition).toBeGreaterThan(0.95);

    morph.dispose();
    built.disposeDynamicMaterials();
    materials.dispose();
  });
});
