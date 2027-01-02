import { describe, expect, it } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { compileFloorPlan } from '../src/core/sceneCompiler';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import type { HaEntityState } from '../src/eevee/homeAssistantAdapter';
import {
  buildBoundEntityLiveViews,
  buildHaBindingIndex,
  buildHaServiceCallForBinding,
  fetchSnapshotPayloadWithAuthRetry,
  haDeltaToDeviceCommands,
  HaHassDeltaTracker,
  isSafeSnapshotUrl,
  parseEeveeHaSnapshot,
  resolveCardSnapshotUrl,
  resolveClicked3dTargetToBinding,
  sanitizeCardConfig,
} from '../src/ha-card/haCardBridge';
import { getZonePreset } from '../src/presets';
import { deriveSmartHomeState } from '../src/smart/smartHomeEngine';

function buildFixture() {
  const plan = DEMO_FLOOR_PLANS[0];
  const compiled = compileFloorPlan(plan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
  const smartState = deriveSmartHomeState(compiled, 'home');
  const livingLight = smartState.lights[0]!;
  const secondLight = smartState.lights[1]!;
  const livingCurtain = smartState.curtains[0]!;
  const livingAc = smartState.acs[0]!;
  const entryLock = smartState.security.locks[0]!;
  const contactSensor = smartState.security.contacts[0]!;
  const hazardSensor = smartState.security.hazards[0]!;

  const index = buildHaBindingIndex({
    compiled,
    smartState,
    bindings: [
      { pointId: livingLight.id, entityId: 'light.living_main', domain: 'light', room: '客厅', label: '客厅主灯' },
      { pointId: secondLight.id, entityId: 'light.living_main', domain: 'light', room: '客厅', label: '客厅辅助射灯' },
      { pointId: 'pt_sw_hall', entityId: 'switch.hall_spot', domain: 'switch', room: '客厅', label: '玄关筒灯开关' },
      { pointId: livingCurtain.id, entityId: 'cover.living_curtain', domain: 'cover', room: '客厅', label: '客厅窗帘' },
      { pointId: livingAc.id, entityId: 'climate.living_ac', domain: 'climate', room: '客厅', label: '客厅空调' },
      { pointId: entryLock.id, entityId: 'lock.entry_door', domain: 'lock', room: '玄关', label: '入户门锁' },
      { pointId: contactSensor.id, entityId: 'binary_sensor.front_door', domain: 'binary_sensor', room: '玄关', label: '入户门磁' },
      { pointId: hazardSensor.id, entityId: 'binary_sensor.kitchen_smoke', domain: 'binary_sensor', room: '厨房', label: '厨房烟感' },
      { pointId: 'pt_bath_fan', entityId: 'fan.bath_exhaust', domain: 'fan', room: '卫生间', label: '卫生间排风扇' },
      { pointId: 'pt_living_temp', entityId: 'sensor.living_temperature', domain: 'sensor', room: '客厅', label: '客厅温度计' },
    ],
  });
  return { plan, compiled, smartState, index, livingLight, secondLight, livingCurtain, livingAc, entryLock, contactSensor, hazardSensor };
}

describe('haCardBridge (Issue #903 r2 · 跨 PR #905 契约、多点共享实体、鉴权 URL 与差量追踪)', () => {
  it('validates unified Lane 1 snapshot contract, deduplicates by pointId, and resolves project_id URL safely', () => {
    const plan = DEMO_FLOOR_PLANS[0];
    const ok = parseEeveeHaSnapshot({
      version: 1,
      projectId: 'proj-903',
      projectName: '观云府 118㎡',
      updatedAt: '2027-01-02T14:00:00Z',
      floorplan: plan,
      bindings: [
        { pointId: 'p1', entityId: 'light.living_main', domain: 'light', room: '客厅', label: '客厅主灯 A' },
        { pointId: 'p2', entityId: 'not-a-valid-entity', domain: 'light' },
        { pointId: 'p3', entityId: 'light.living_main', domain: 'light', room: '客厅', label: '客厅主灯 B' }, // same entityId, distinct pointId -> MUST be kept!
        { pointId: 'p1', entityId: 'light.other_dup', domain: 'light' }, // duplicate pointId -> deduplicated
      ],
      cardConfig: {
        type: 'custom:eevee-3d-card',
        title: 'Eevee 3D 全屋',
        project_id: 'proj-903',
        sync_url: 'https://should-be-ignored.example.com/secret',
        demandRender: true,
      },
    });

    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.snapshot.projectId).toBe('proj-903');
      expect(ok.snapshot.bindings).toHaveLength(2);
      expect(ok.snapshot.bindings.map((b) => b.pointId)).toEqual(['p1', 'p3']);
      expect(ok.snapshot.cardConfig?.demandRender).toBe(true);
      expect(ok.snapshot.cardConfig?.project_id).toBe('proj-903');
      expect((ok.snapshot.cardConfig as Record<string, unknown>)?.sync_url).toBeUndefined();
    }

    // sanitizeCardConfig ignores sync_url and resolves project_id -> authenticated snapshot API URL
    const sanitized = sanitizeCardConfig({
      type: 'custom:eevee-3d-card',
      project_id: 'proj_villa_180',
      sync_url: 'http://192.168.1.9/api/sync',
      demandRender: true,
    });
    expect(sanitized?.project_id).toBe('proj_villa_180');
    expect((sanitized as Record<string, unknown>)?.sync_url).toBeUndefined();
    expect(resolveCardSnapshotUrl(sanitized!)).toBe('/api/eevee_3d/snapshot?project_id=proj_villa_180');
    expect(resolveCardSnapshotUrl({ project_id: '../evil' })).toBe('/api/eevee_3d/snapshot');

    expect(parseEeveeHaSnapshot({ version: 2, projectId: 'x', projectName: 'y' }).ok).toBe(false);
    expect(parseEeveeHaSnapshot({ version: 1, projectName: 'no id' }).ok).toBe(false);
    expect(parseEeveeHaSnapshot({ version: 1, projectId: 'p', floorplan: { bad: true } }).ok).toBe(false);

    expect(isSafeSnapshotUrl('/api/eevee_3d/snapshot')).toBe(true);
    expect(isSafeSnapshotUrl('https://fmkj.top/api/ha/snapshot.json')).toBe(true);
    expect(isSafeSnapshotUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeSnapshotUrl('file:///etc/passwd')).toBe(false);
    expect(isSafeSnapshotUrl('//evil.example/snap.json')).toBe(false);
    expect(isSafeSnapshotUrl('http://127.0.0.1:8123/snap.json')).toBe(false);
  });

  it('HaHassDeltaTracker ignores unrelated churn and marks disappeared entities unavailable', () => {
    const tracker = new HaHassDeltaTracker();
    tracker.setTrackedEntities(['light.living_main', 'climate.living_ac']);

    const lightOn: HaEntityState = {
      entity_id: 'light.living_main',
      state: 'on',
      attributes: { brightness: 204, color_temp_kelvin: 3200 },
    };
    const acCool: HaEntityState = {
      entity_id: 'climate.living_ac',
      state: 'cool',
      attributes: { temperature: 24, current_temperature: 26.5 },
    };
    const clockTick1: HaEntityState = { entity_id: 'sensor.time', state: '14:01' };
    const clockTick2: HaEntityState = { entity_id: 'sensor.time', state: '14:02' };

    // First snapshot delivers both bound entities
    const first = tracker.diff({ 'light.living_main': lightOn, 'climate.living_ac': acCool, 'sensor.time': clockTick1 });
    expect(first.map((x) => x.entity_id)).toEqual(['light.living_main', 'climate.living_ac']);

    // Unrelated sensor updates + cloned bound object with identical state/attrs -> 0 diff (0 RAF wake!)
    const noChange = tracker.diff({
      'light.living_main': { ...lightOn, attributes: { ...lightOn.attributes } },
      'climate.living_ac': acCool,
      'sensor.time': clockTick2,
    });
    expect(noChange).toHaveLength(0);

    // Brightness change on light -> ONLY light emitted
    const brightnessDelta = tracker.diff({
      'light.living_main': { ...lightOn, attributes: { brightness: 128, color_temp_kelvin: 3200 } },
      'climate.living_ac': acCool,
      'sensor.time': clockTick2,
    });
    expect(brightnessDelta).toHaveLength(1);
    expect(brightnessDelta[0]?.entity_id).toBe('light.living_main');

    // Entity disappears from hass.states -> emits unavailable once, then stays silent until it returns
    const vanished = tracker.diff({ 'climate.living_ac': acCool, 'sensor.time': clockTick2 });
    expect(vanished).toEqual([{ entity_id: 'light.living_main', state: 'unavailable', attributes: {} }]);
    const stillMissing = tracker.diff({ 'climate.living_ac': acCool, 'sensor.time': clockTick2 });
    expect(stillMissing).toHaveLength(0);
  });

  it('fans out one HA entity to multiple bound 3D points and supports all domains including fan & sensor', () => {
    const { index, livingLight, secondLight, livingCurtain, livingAc, entryLock, contactSensor, hazardSensor } = buildFixture();

    // Shared relay entity light.living_main maps to BOTH livingLight and secondLight
    expect(index.getByEntityId('light.living_main')).toHaveLength(2);

    const states: Record<string, HaEntityState> = {
      'light.living_main': { entity_id: 'light.living_main', state: 'on', attributes: { brightness: 204, color_temp_kelvin: 3500 } },
      'switch.hall_spot': { entity_id: 'switch.hall_spot', state: 'off', attributes: {} },
      'cover.living_curtain': { entity_id: 'cover.living_curtain', state: 'open', attributes: { current_position: 72 } },
      'climate.living_ac': { entity_id: 'climate.living_ac', state: 'cool', attributes: { temperature: 23, current_temperature: 25.5 } },
      'lock.entry_door': { entity_id: 'lock.entry_door', state: 'locked', attributes: {} },
      'binary_sensor.front_door': { entity_id: 'binary_sensor.front_door', state: 'on', attributes: { device_class: 'door' } },
      'binary_sensor.kitchen_smoke': { entity_id: 'binary_sensor.kitchen_smoke', state: 'on', attributes: { device_class: 'smoke' } },
      'fan.bath_exhaust': { entity_id: 'fan.bath_exhaust', state: 'on', attributes: { percentage: 60 } },
      'sensor.living_temperature': { entity_id: 'sensor.living_temperature', state: '24.5', attributes: { unit_of_measurement: '°C' } },
    };

    const cmds = haDeltaToDeviceCommands(Object.values(states), index);
    expect(cmds).toEqual(
      expect.arrayContaining([
        { type: 'light', id: livingLight.id, on: true, brightness: 80, kelvin: 3500 },
        { type: 'light', id: secondLight.id, on: true, brightness: 80, kelvin: 3500 },
        { type: 'curtain', id: livingCurtain.id, openPercent: 72 },
        { type: 'ac', id: livingAc.id, on: true, mode: 'cool', targetTemp: 23 },
        { type: 'security.lock', id: entryLock.id, locked: true },
        { type: 'security.contact', id: contactSensor.id, open: true },
        { type: 'security.hazard', id: hazardSensor.id, triggered: true },
      ]),
    );

    // Outbound HA callService payloads
    expect(buildHaServiceCallForBinding(index.getPrimaryByEntityId('light.living_main')!, states['light.living_main'])).toEqual({
      domain: 'light', service: 'turn_off', serviceData: { entity_id: 'light.living_main' },
    });
    expect(
      buildHaServiceCallForBinding(index.getPrimaryByEntityId('light.living_main')!, states['light.living_main'], { type: 'set_brightness', brightnessPct: 60 }),
    ).toEqual({
      domain: 'light', service: 'turn_on', serviceData: { entity_id: 'light.living_main', brightness_pct: 60 },
    });
    expect(buildHaServiceCallForBinding(index.getPrimaryByEntityId('switch.hall_spot')!, states['switch.hall_spot'])).toEqual({
      domain: 'switch', service: 'turn_on', serviceData: { entity_id: 'switch.hall_spot' },
    });
    expect(buildHaServiceCallForBinding(index.getPrimaryByEntityId('fan.bath_exhaust')!, states['fan.bath_exhaust'])).toEqual({
      domain: 'fan', service: 'turn_off', serviceData: { entity_id: 'fan.bath_exhaust' },
    });
    expect(buildHaServiceCallForBinding(index.getPrimaryByEntityId('cover.living_curtain')!, states['cover.living_curtain'])).toEqual({
      domain: 'cover', service: 'close_cover', serviceData: { entity_id: 'cover.living_curtain' },
    });
    expect(
      buildHaServiceCallForBinding(index.getPrimaryByEntityId('climate.living_ac')!, states['climate.living_ac'], { type: 'set_temperature', temperature: 25 }),
    ).toEqual({
      domain: 'climate', service: 'set_temperature', serviceData: { entity_id: 'climate.living_ac', temperature: 25 },
    });
    expect(buildHaServiceCallForBinding(index.getPrimaryByEntityId('lock.entry_door')!, states['lock.entry_door'])).toEqual({
      domain: 'lock', service: 'unlock', serviceData: { entity_id: 'lock.entry_door' },
    });
    // binary_sensor & sensor are strictly read-only
    expect(buildHaServiceCallForBinding(index.getPrimaryByEntityId('binary_sensor.kitchen_smoke')!, states['binary_sensor.kitchen_smoke'])).toBeNull();
    expect(buildHaServiceCallForBinding(index.getPrimaryByEntityId('sensor.living_temperature')!, states['sensor.living_temperature'])).toBeNull();

    // Live views deduplicate shared entity chips and format fan + sensor cleanly
    const views = buildBoundEntityLiveViews(index, states);
    expect(views.filter((v) => v.binding.entityId === 'light.living_main')).toHaveLength(1);
    const smokeView = views.find((v) => v.binding.entityId === 'binary_sensor.kitchen_smoke')!;
    expect(smokeView.alert).toBe(true);
    expect(smokeView.summaryText).toBe('告警触发');
    const fanView = views.find((v) => v.binding.entityId === 'fan.bath_exhaust')!;
    expect(fanView.active).toBe(true);
    expect(fanView.summaryText).toBe('开 · 60%');
    const sensorView = views.find((v) => v.binding.entityId === 'sensor.living_temperature')!;
    expect(sensorView.available).toBe(true);
    expect(sensorView.summaryText).toBe('24.5 °C');

    // 3D click target reverse-lookup
    const clickedLock = resolveClicked3dTargetToBinding({
      item: null,
      smartDevice: { kind: 'lock', entityId: entryLock.id },
      index,
    });
    expect(clickedLock?.entityId).toBe('lock.entry_door');
  });

  it('handles 401 auth race without fallback or infinite loop when hass.fetchWithAuth arrives mid-flight', async () => {
    const validPayload = {
      version: 1,
      projectId: 'proj_race_r3',
      projectName: '首屏鉴权竞态验证',
      updatedAt: '2027-01-02T14:40:00Z',
      floorplan: null,
      bindings: [{ pointId: 'p1', entityId: 'light.living_main', domain: 'light' }],
    };

    // Case 1: unauthenticated fetch launched BEFORE hass.fetchWithAuth arrives; hass arrives BEFORE 401 resolves
    let authFetch: ((path: string, init?: RequestInit) => Promise<Response>) | undefined;
    let authCalls = 0;
    let unauthCalls = 0;

    let resolveUnauth!: (resp: Response) => void;
    const baseFetch = (() => {
      unauthCalls += 1;
      return new Promise<Response>((r) => {
        resolveUnauth = r;
      });
    }) as unknown as typeof fetch;

    const pending = fetchSnapshotPayloadWithAuthRetry({
      url: '/api/eevee_3d/snapshot?project_id=proj_race_r3',
      getFetchWithAuth: () => authFetch,
      baseFetch,
    });

    // Synchronously set hass.fetchWithAuth while unauth fetch is still in flight (exact appendChild -> setConfig -> card.hass race)
    authFetch = async () => {
      authCalls += 1;
      return new Response(JSON.stringify(validPayload), { status: 200 });
    };
    resolveUnauth(new Response('unauthorized', { status: 401 }));

    const res = await pending;
    expect(res.kind).toBe('ok');
    if (res.kind === 'ok') expect(res.snapshot.projectId).toBe('proj_race_r3');
    expect(unauthCalls).toBe(1);
    expect(authCalls).toBe(1);

    // Case 2: if hass.fetchWithAuth itself returns 401, throw immediately with strictly 1 auth call (never loop)
    let badAuthCalls = 0;
    await expect(
      fetchSnapshotPayloadWithAuthRetry({
        url: '/api/eevee_3d/snapshot',
        getFetchWithAuth: () => async () => {
          badAuthCalls += 1;
          return new Response('unauthorized', { status: 401 });
        },
        baseFetch,
      }),
    ).rejects.toThrow('HTTP 401');
    expect(badAuthCalls).toBe(1);

    // Case 3: if hass.fetchWithAuth has still not arrived when 401 returns, defer cleanly for set hass retry
    const deferred = await fetchSnapshotPayloadWithAuthRetry({
      url: '/api/eevee_3d/snapshot',
      getFetchWithAuth: () => undefined,
      baseFetch: (async () => new Response('unauthorized', { status: 401 })) as unknown as typeof fetch,
    });
    expect(deferred).toEqual({ kind: 'needs_auth_retry' });
  });
});
