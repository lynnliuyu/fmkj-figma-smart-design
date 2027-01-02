import { describe, expect, it } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { compileFloorPlan } from '../src/core/sceneCompiler';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import type { HaEntityState } from '../src/eevee/homeAssistantAdapter';
import {
  buildBoundEntityLiveViews,
  buildHaBindingIndex,
  buildHaServiceCallForBinding,
  haDeltaToDeviceCommands,
  HaHassDeltaTracker,
  isSafeSnapshotUrl,
  parseEeveeHaSnapshot,
  resolveClicked3dTargetToBinding,
} from '../src/ha-card/haCardBridge';
import { getZonePreset } from '../src/presets';
import { deriveSmartHomeState } from '../src/smart/smartHomeEngine';

function buildFixture() {
  const plan = DEMO_FLOOR_PLANS[0];
  const compiled = compileFloorPlan(plan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
  const smartState = deriveSmartHomeState(compiled, 'home');
  const livingLight = smartState.lights[0]!;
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
      { pointId: 'pt_sw_hall', entityId: 'switch.hall_spot', domain: 'switch', room: '客厅', label: '玄关筒灯开关' },
      { pointId: livingCurtain.id, entityId: 'cover.living_curtain', domain: 'cover', room: '客厅', label: '客厅窗帘' },
      { pointId: livingAc.id, entityId: 'climate.living_ac', domain: 'climate', room: '客厅', label: '客厅空调' },
      { pointId: entryLock.id, entityId: 'lock.entry_door', domain: 'lock', room: '玄关', label: '入户门锁' },
      { pointId: contactSensor.id, entityId: 'binary_sensor.front_door', domain: 'binary_sensor', room: '玄关', label: '入户门磁' },
      { pointId: hazardSensor.id, entityId: 'binary_sensor.kitchen_smoke', domain: 'binary_sensor', room: '厨房', label: '厨房烟感' },
    ],
  });
  return { plan, compiled, smartState, index, livingLight, livingCurtain, livingAc, entryLock, contactSensor, hazardSensor };
}

describe('haCardBridge (Issue #903 · eevee-3d-card 原生 HA 桥接与零重渲染差量追踪)', () => {
  it('validates unified Lane 1 snapshot contract and rejects malformed/unsafe payloads', () => {
    const plan = DEMO_FLOOR_PLANS[0];
    const ok = parseEeveeHaSnapshot({
      version: 1,
      projectId: 'proj-903',
      projectName: '观云府 118㎡',
      updatedAt: '2027-01-02T14:00:00Z',
      floorplan: plan,
      bindings: [
        { pointId: 'p1', entityId: 'light.living_main', domain: 'light', room: '客厅', label: '客厅主灯' },
        { pointId: 'p2', entityId: 'not-a-valid-entity', domain: 'light' },
        { pointId: 'p3', entityId: 'light.living_main', domain: 'light' }, // duplicate entity deduplicated
      ],
      cardConfig: {
        type: 'custom:eevee-3d-card',
        title: 'Eevee 3D 全屋',
        demandRender: true,
        snapshot_url: '/eevee_3d_static/snapshot.json',
      },
    });

    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.snapshot.projectId).toBe('proj-903');
      expect(ok.snapshot.bindings).toHaveLength(1);
      expect(ok.snapshot.cardConfig?.demandRender).toBe(true);
    }

    expect(parseEeveeHaSnapshot({ version: 2, projectId: 'x', projectName: 'y' }).ok).toBe(false);
    expect(parseEeveeHaSnapshot({ version: 1, projectName: 'no id' }).ok).toBe(false);
    expect(parseEeveeHaSnapshot({ version: 1, projectId: 'p', floorplan: { bad: true } }).ok).toBe(false);

    expect(isSafeSnapshotUrl('/eevee_3d_static/snapshot.json')).toBe(true);
    expect(isSafeSnapshotUrl('https://fmkj.top/api/ha/snapshot.json')).toBe(true);
    expect(isSafeSnapshotUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeSnapshotUrl('file:///etc/passwd')).toBe(false);
    expect(isSafeSnapshotUrl('//evil.example/snap.json')).toBe(false);
    expect(isSafeSnapshotUrl('http://127.0.0.1:8123/snap.json')).toBe(false);
  });

  it('HaHassDeltaTracker ignores unrelated HA entity churn and emits strictly changed bound states', () => {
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
  });

  it('translates all 6 core HA domains (light/switch/cover/climate/lock/binary_sensor) to Three.js commands and reverse service calls', () => {
    const { index, livingLight, livingCurtain, livingAc, entryLock, contactSensor, hazardSensor } = buildFixture();

    const states: Record<string, HaEntityState> = {
      'light.living_main': { entity_id: 'light.living_main', state: 'on', attributes: { brightness: 204, color_temp_kelvin: 3500 } },
      'switch.hall_spot': { entity_id: 'switch.hall_spot', state: 'off', attributes: {} },
      'cover.living_curtain': { entity_id: 'cover.living_curtain', state: 'open', attributes: { current_position: 72 } },
      'climate.living_ac': { entity_id: 'climate.living_ac', state: 'cool', attributes: { temperature: 23, current_temperature: 25.5 } },
      'lock.entry_door': { entity_id: 'lock.entry_door', state: 'locked', attributes: {} },
      'binary_sensor.front_door': { entity_id: 'binary_sensor.front_door', state: 'on', attributes: { device_class: 'door' } },
      'binary_sensor.kitchen_smoke': { entity_id: 'binary_sensor.kitchen_smoke', state: 'on', attributes: { device_class: 'smoke' } },
    };

    const cmds = haDeltaToDeviceCommands(Object.values(states), index);
    expect(cmds).toEqual([
      { type: 'light', id: livingLight.id, on: true, brightness: 80, kelvin: 3500 },
      expect.objectContaining({ on: false }),
      { type: 'curtain', id: livingCurtain.id, openPercent: 72 },
      { type: 'ac', id: livingAc.id, on: true, mode: 'cool', targetTemp: 23 },
      { type: 'security.lock', id: entryLock.id, locked: true },
      { type: 'security.contact', id: contactSensor.id, open: true },
      { type: 'security.hazard', id: hazardSensor.id, triggered: true },
    ]);

    // Outbound HA callService payloads
    expect(buildHaServiceCallForBinding(index.byEntityId.get('light.living_main')!, states['light.living_main'])).toEqual({
      domain: 'light', service: 'turn_off', serviceData: { entity_id: 'light.living_main' },
    });
    expect(
      buildHaServiceCallForBinding(index.byEntityId.get('light.living_main')!, states['light.living_main'], { type: 'set_brightness', brightnessPct: 60 }),
    ).toEqual({
      domain: 'light', service: 'turn_on', serviceData: { entity_id: 'light.living_main', brightness_pct: 60 },
    });
    expect(buildHaServiceCallForBinding(index.byEntityId.get('switch.hall_spot')!, states['switch.hall_spot'])).toEqual({
      domain: 'switch', service: 'turn_on', serviceData: { entity_id: 'switch.hall_spot' },
    });
    expect(buildHaServiceCallForBinding(index.byEntityId.get('cover.living_curtain')!, states['cover.living_curtain'])).toEqual({
      domain: 'cover', service: 'close_cover', serviceData: { entity_id: 'cover.living_curtain' },
    });
    expect(
      buildHaServiceCallForBinding(index.byEntityId.get('climate.living_ac')!, states['climate.living_ac'], { type: 'set_temperature', temperature: 25 }),
    ).toEqual({
      domain: 'climate', service: 'set_temperature', serviceData: { entity_id: 'climate.living_ac', temperature: 25 },
    });
    expect(buildHaServiceCallForBinding(index.byEntityId.get('lock.entry_door')!, states['lock.entry_door'])).toEqual({
      domain: 'lock', service: 'unlock', serviceData: { entity_id: 'lock.entry_door' },
    });
    // binary_sensor is strictly read-only
    expect(buildHaServiceCallForBinding(index.byEntityId.get('binary_sensor.kitchen_smoke')!, states['binary_sensor.kitchen_smoke'])).toBeNull();

    // Live view summaries & alert flags
    const views = buildBoundEntityLiveViews(index, states);
    const smokeView = views.find((v) => v.binding.entityId === 'binary_sensor.kitchen_smoke')!;
    expect(smokeView.alert).toBe(true);
    expect(smokeView.summaryText).toBe('告警触发');

    // 3D click target reverse-lookup
    const clickedLock = resolveClicked3dTargetToBinding({
      item: null,
      smartDevice: { kind: 'lock', entityId: entryLock.id },
      index,
    });
    expect(clickedLock?.entityId).toBe('lock.entry_door');
  });
});
