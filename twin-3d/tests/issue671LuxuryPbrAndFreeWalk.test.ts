import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { compileFloorPlan } from '../src/core/sceneCompiler';
import { REFERENCE_RESIDENCE_PLAN } from '../src/demos/referenceResidence';
import { VILLA_GARAGE_180_PLAN } from '../src/demos/villaGarageResidence';
import { getZonePreset } from '../src/presets';
import { FloorPlanStudioEngine } from '../src/sdk/FloorPlanStudioEngine';
import {
  createFirstPersonCeilingController,
  FIRST_PERSON_CEILING_UNDERSIDE_MM,
} from '../src/smart/firstPersonCeiling3D';
import { createFirstPersonLuxuryStageController } from '../src/smart/firstPersonLuxuryStage3D';
import { buildTourActCommands } from '../src/smart/firstPersonTour';
import {
  FirstPersonFreeWalkController,
  resolveFreeWalkRoomJumps,
} from '../src/viewer/firstPersonFreeWalk';
import { FirstPersonTourRuntime } from '../src/viewer/firstPersonTourController';

describe('Issue #671: Luxury Hotel PBR Stage, Recessed Tray Ceiling, Staggered Welcome & Free-Walk Radar', () => {
  const compileCtx = { getAsset: getAssetDefinition, getPreset: getZonePreset };
  const compiled110 = compileFloorPlan(REFERENCE_RESIDENCE_PLAN, compileCtx);
  const compiled180 = compileFloorPlan(VILLA_GARAGE_180_PLAN, compileCtx);

  it('builds batched luxury stage within strict Draw Call budget (<=6 always, <=3 FP-only, 0 FP overhead when inactive)', () => {
    for (const compiled of [compiled110, compiled180]) {
      const stage = createFirstPersonLuxuryStageController(compiled);
      try {
        expect(stage.firstPersonOnlyGroup.visible).toBe(false);
        expect(stage.alwaysGroup.children.length).toBeGreaterThanOrEqual(4);
        expect(stage.alwaysGroup.children.length).toBeLessThanOrEqual(6);
        expect(stage.firstPersonOnlyGroup.children.length).toBeGreaterThanOrEqual(2);
        expect(stage.firstPersonOnlyGroup.children.length).toBeLessThanOrEqual(3);

        expect(stage.alwaysGroup.getObjectByName('luxury_contact_ao_shadows')).toBeInstanceOf(THREE.Mesh);
        expect(stage.alwaysGroup.getObjectByName('luxury_baseboard_trim')).toBeInstanceOf(THREE.Mesh);
        expect(stage.alwaysGroup.getObjectByName('luxury_walnut_fluted_panels')).toBeInstanceOf(THREE.Mesh);
        expect(stage.alwaysGroup.getObjectByName('luxury_morandi_artworks')).toBeInstanceOf(THREE.Mesh);
        expect(stage.alwaysGroup.getObjectByName('luxury_bed_styling')).toBeInstanceOf(THREE.Mesh);
        expect(stage.firstPersonOnlyGroup.getObjectByName('fp_luxury_brass_fixtures')).toBeInstanceOf(THREE.Mesh);
        expect(stage.firstPersonOnlyGroup.getObjectByName('fp_luxury_fixture_globes')).toBeInstanceOf(THREE.Mesh);
        expect(stage.firstPersonOnlyGroup.getObjectByName('fp_twilight_window_sky')).toBeInstanceOf(THREE.Mesh);

        stage.setFirstPersonActive(true);
        expect(stage.firstPersonOnlyGroup.visible).toBe(true);
        stage.updateTheme('night');
        expect(stage.firstPersonOnlyGroup.getObjectByName('fp_twilight_window_sky')?.visible).toBe(true);
        stage.updateTheme('sunny');
        expect(stage.firstPersonOnlyGroup.getObjectByName('fp_twilight_window_sky')?.visible).toBe(false);
        stage.setFirstPersonActive(false);
        expect(stage.firstPersonOnlyGroup.visible).toBe(false);
      } finally {
        stage.dispose();
      }
    }
  });

  it('builds architectural recessed tray ceiling with 2700K cove glow synced to SmartHomeState (<=6 FP-only DCs)', () => {
    const ceiling = createFirstPersonCeilingController(compiled110);
    const engine = new FloorPlanStudioEngine({ initialPlan: REFERENCE_RESIDENCE_PLAN });
    try {
      expect(ceiling.root.visible).toBe(false);
      expect(ceiling.root.children.length).toBeGreaterThanOrEqual(4);
      expect(ceiling.root.children.length).toBeLessThanOrEqual(6);
      const cove = ceiling.root.getObjectByName('first_person_tray_cove_glow') as THREE.Mesh;
      expect(cove).toBeInstanceOf(THREE.Mesh);

      // Away dark state turns cove off
      engine.applyLocalTourCommands(
        buildTourActCommands('approach_entry', compiled110, engine.getSnapshot().smartState),
      );
      ceiling.updateSmartState(engine.getSnapshot().smartState);
      expect(cove.visible).toBe(false);

      // Welcome home turns cove brightly on
      engine.applyLocalTourCommands(
        buildTourActCommands('enter_home', compiled110, engine.getSnapshot().smartState),
      );
      ceiling.updateSmartState(engine.getSnapshot().smartState);
      expect(cove.visible).toBe(true);

      // Villa 180㎡ ceiling AP is safely below 2678mm ceiling underside
      const hallAp = compiled180.resolvedItems.find((i) => i.spec.id === 'hall_wifi_ap');
      expect(hallAp?.elevationMm ?? 0).toBeLessThan(FIRST_PERSON_CEILING_UNDERSIDE_MM);
    } finally {
      ceiling.dispose();
      engine.dispose();
    }
  });

  it('triggers Act 2 room-by-room staggered welcome lighting: entry -> dining -> living', () => {
    const engine = new FloorPlanStudioEngine({ initialPlan: REFERENCE_RESIDENCE_PLAN });
    try {
      const getLight = (roomId: string) =>
        engine.getSnapshot().smartState.lights.find((l) => l.roomId === roomId);

      // Beat 2a: Entry lights bloom first while dining & living remain dark
      engine.applyLocalTourCommands(
        buildTourActCommands('enter_home_entry', compiled110, engine.getSnapshot().smartState),
      );
      expect(getLight('entrance_art')?.on).toBe(true);
      expect(getLight('dining_room')?.on).toBe(false);
      expect(getLight('living_room')?.on).toBe(false);

      // Beat 2b: Dining blooms next while living still waits
      engine.applyLocalTourCommands(
        buildTourActCommands('enter_home_dining', compiled110, engine.getSnapshot().smartState),
      );
      expect(getLight('entrance_art')?.on).toBe(true);
      expect(getLight('dining_room')?.on).toBe(true);
      expect(getLight('living_room')?.on).toBe(false);

      // Beat 2c: Living & curtains complete whole-house welcome
      engine.applyLocalTourCommands(
        buildTourActCommands('enter_home', compiled110, engine.getSnapshot().smartState),
      );
      expect(getLight('living_room')?.on).toBe(true);
    } finally {
      engine.dispose();
    }
  });

  it('supports free-walk WASD locomotion, 360 drag look, wall collision clamping, door auto-open & room quick-jump', () => {
    const fw = new FirstPersonFreeWalkController(compiled110);
    const jumps = resolveFreeWalkRoomJumps(compiled110);
    expect(jumps.map((j) => j.id)).toEqual(['entry', 'living', 'dining', 'master']);

    // Start inside entry looking North
    fw.enterFromPose([4.3, 1.6, 8.35], [4.3, 1.6, 6.5]);
    const p0 = fw.step(0.016);
    expect(p0.doorOverrides.get('D_ENTRY') ?? 0).toBeGreaterThan(0);

    // Hold W to walk forward smoothly
    fw.setKey('KeyW', true);
    let pAfter = p0;
    for (let i = 0; i < 20; i++) pAfter = fw.step(0.03);
    expect(pAfter.position[2]).toBeLessThan(p0.position[2] - 0.35);

    // Drag to rotate 360°
    const yawBefore = pAfter.yawRad;
    fw.applyLookDelta(120, -25);
    const pLook = fw.step(0.016);
    expect(pLook.yawRad).toBeGreaterThan(yawBefore + 0.3);

    // Quick-jump to master bedroom glides smoothly and lands at target
    fw.setKey('KeyW', false);
    const dest = fw.jumpToRoom('master');
    expect(dest?.id).toBe('master');
    let pLand = pLook;
    for (let i = 0; i < 40; i++) pLand = fw.step(0.03);
    expect(pLand.position[0]).toBeCloseTo(dest!.pos[0], 2);
    expect(pLand.position[2]).toBeCloseTo(dest!.pos[2], 2);
    expect(pLand.activeRoomId).toBe('master');
  });

  it('switches FirstPersonTourRuntime cleanly between story and freewalk modes and tracks sleep mood ambient dimming', () => {
    const runtime = new FirstPersonTourRuntime(compiled110);
    const camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.25, 200);
    camera.position.set(12, 13, 17);
    const target = new THREE.Vector3(6, 0.3, 5);
    const cues: string[] = [];
    const callbacks = {
      onHudChange: vi.fn(),
      onTriggerActSmartState: (cue: string) => cues.push(cue),
      onEnterTour: vi.fn(),
      onExitTour: vi.fn(),
    };

    runtime.start(camera, target, callbacks);
    expect(runtime.getMode()).toBe('story');
    expect(runtime.isSleepMoodActive()).toBe(false);

    // Switch to freewalk and jump to master
    runtime.setMode('freewalk', callbacks);
    expect(runtime.getMode()).toBe('freewalk');
    expect(runtime.getHudSnapshot().mode).toBe('freewalk');
    runtime.jumpToRoom('master', callbacks);
    expect(runtime.getHudSnapshot().activeRoomId).toBe('master');
    expect(cues).toContain('master_welcome');

    // Switch back to story and jump to Act 6 sleep mode -> sleep ambient dimming active!
    runtime.jumpToAct(5, callbacks);
    expect(runtime.getMode()).toBe('story');
    expect(runtime.isSleepMoodActive()).toBe(true);

    // Exiting restores cleanly
    const restore = runtime.stop(callbacks);
    expect(restore).not.toBeNull();
    expect(runtime.isSleepMoodActive()).toBe(false);
    expect(runtime.getMode()).toBe('story');
  });
});
