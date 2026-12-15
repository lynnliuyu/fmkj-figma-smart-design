import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { createWhiteModelMaterials } from '../src/core/materials';
import {
  buildThreeFloorPlan,
  compileFloorPlan,
} from '../src/core/sceneCompiler';
import { REFERENCE_RESIDENCE_PLAN } from '../src/demos/referenceResidence';
import { VILLA_GARAGE_180_PLAN } from '../src/demos/villaGarageResidence';
import { parseEeveeInboundMessage } from '../src/eevee/protocol';
import { getZonePreset } from '../src/presets';
import { FloorPlanStudioEngine } from '../src/sdk/FloorPlanStudioEngine';
import {
  createFirstPersonCeilingController,
  FIRST_PERSON_CEILING_UNDERSIDE_MM,
} from '../src/smart/firstPersonCeiling3D';
import {
  buildTourActCommands,
  evaluateFirstPersonTour,
  resolveFirstPersonTourScript,
  validateTourRouteClearances,
} from '../src/smart/firstPersonTour';
import { createSmartEffectsController } from '../src/smart/smartEffects3D';
import { FirstPersonTourRuntime } from '../src/viewer/firstPersonTourController';

describe('Issue #667: First-Person 6-Act Smart Living Tour', () => {
  const compileCtx = { getAsset: getAssetDefinition, getPreset: getZonePreset };
  const compiled110 = compileFloorPlan(REFERENCE_RESIDENCE_PLAN, compileCtx);
  const compiled180 = compileFloorPlan(VILLA_GARAGE_180_PLAN, compileCtx);

  it('passes millimeter clearance validation with zero closed-door, wall, or furniture collisions on both 110㎡ and 180㎡', () => {
    const script110 = resolveFirstPersonTourScript(compiled110);
    const report110 = validateTourRouteClearances(compiled110, script110, 0.04);
    expect(script110.acts).toHaveLength(6);
    expect(report110.ok).toBe(true);
    expect(report110.closedDoorViolations).toEqual([]);
    expect(report110.wallPenetrations).toEqual([]);
    expect(report110.furnitureCollisions).toEqual([]);
    expect(report110.minWallClearanceMm).toBeGreaterThanOrEqual(250);

    const script180 = resolveFirstPersonTourScript(compiled180);
    const report180 = validateTourRouteClearances(compiled180, script180, 0.04);
    expect(script180.acts).toHaveLength(6);
    expect(report180.ok).toBe(true);
    expect(report180.closedDoorViolations).toEqual([]);
    expect(report180.wallPenetrations).toEqual([]);
    expect(report180.furnitureCollisions).toEqual([]);
    expect(report180.minWallClearanceMm).toBeGreaterThanOrEqual(250);
  });

  it('animates D_ENTRY and D_MASTER smoothly open before traversal and supports continuous syncOpeningStates', () => {
    const script110 = resolveFirstPersonTourScript(compiled110);
    // Act 1 approach: door still closed
    const approach = evaluateFirstPersonTour(script110, 4.1);
    expect(approach.doorOverrides.get('D_ENTRY') ?? 0).toBe(0);
    // Act 2 mid-pass: entry door wide open (> 0.9)
    const entering = evaluateFirstPersonTour(script110, 6.2);
    expect(entering.doorOverrides.get('D_ENTRY') ?? 0).toBeGreaterThan(0.9);
    // Act 5 mid-pass: master bedroom door wide open (> 0.9)
    const masterEnter = evaluateFirstPersonTour(script110, 22.0);
    expect(masterEnter.doorOverrides.get('D_MASTER') ?? 0).toBeGreaterThan(0.9);

    // Continuous angle rotation check on built 3D opening pivot
    const materials = createWhiteModelMaterials('night');
    const built = buildThreeFloorPlan(compiled110, materials);
    try {
      let pivot: THREE.Object3D | undefined;
      built.root.traverse((obj) => {
        if (!pivot && obj.userData?.openingId === 'D_ENTRY' && typeof obj.userData?.openRad === 'number') {
          pivot = obj;
        }
      });
      expect(pivot).toBeDefined();
      const closedRad = Number(pivot?.userData?.closedRad ?? 0);
      const openRad = Number(pivot?.userData?.openRad ?? 0);
      expect(Math.abs(openRad - closedRad)).toBeGreaterThan(0.5);

      built.syncOpeningStates(new Map([['D_ENTRY', 0]]), 1);
      expect(pivot?.rotation.y).toBeCloseTo(closedRad, 4);

      built.syncOpeningStates(new Map([['D_ENTRY', 0.5]]), 1);
      expect(pivot?.rotation.y).toBeCloseTo(closedRad + (openRad - closedRad) * 0.5, 4);

      built.syncOpeningStates(new Map([['D_ENTRY', 1.25]]), 1);
      expect(pivot?.rotation.y).toBeCloseTo(closedRad + (openRad - closedRad) * 1.25, 4);

      // Legacy boolean calls remain 100% compatible
      built.syncOpeningStates(new Map([['D_ENTRY', true]]), 1);
      expect(pivot?.rotation.y).toBeCloseTo(openRad, 4);
    } finally {
      materials.dispose();
    }
  });

  it('orchestrates distinct 6-act smart-home states including localized Act 4 corridor lighting (not whole-house bright)', () => {
    const engine = new FloorPlanStudioEngine({ initialPlan: REFERENCE_RESIDENCE_PLAN });
    const sendSpy = vi.fn();
    engine.connectTransport({
      name: 'test-spy',
      connect: () => {},
      send: sendSpy,
      disconnect: () => {},
    });
    sendSpy.mockClear();

    const beforeSnapshot = structuredClone(engine.getSnapshot().smartState);
    const getLight = (roomId: string) =>
      engine.getSnapshot().smartState.lights.find((l) => l.roomId === roomId);

    // Act 1: Away dark — all lights off, curtains closed, TVs off, locks locked, baseboard off
    engine.applyLocalTourCommands(
      buildTourActCommands('approach_entry', compiled110, engine.getSnapshot().smartState),
    );
    const awayState = engine.getSnapshot().smartState;
    expect(awayState.lights.every((l) => !l.on)).toBe(true);
    expect(awayState.curtains.every((c) => c.openPercent === 0)).toBe(true);
    expect(awayState.tvs.every((tv) => !tv.on)).toBe(true);
    expect(awayState.baseboardStrip.on).toBe(false);
    expect(sendSpy).not.toHaveBeenCalled();

    // Act 2: Welcome home — entry & living/dining lights warm on, curtains opened
    engine.applyLocalTourCommands(
      buildTourActCommands('enter_home', compiled110, engine.getSnapshot().smartState),
    );
    expect(getLight('entrance_art')?.on).toBe(true);
    expect(getLight('living_room')?.on).toBe(true);
    expect(engine.getSnapshot().smartState.curtains.some((c) => c.openPercent >= 70)).toBe(true);

    // Act 3: Seated sofa cinema — TV on, curtains closed, living main light off
    engine.applyLocalTourCommands(
      buildTourActCommands('sofa_cinema', compiled110, engine.getSnapshot().smartState),
    );
    const cinemaState = engine.getSnapshot().smartState;
    expect(getLight('living_room')?.on).toBe(false);
    expect(cinemaState.curtains.every((c) => c.openPercent === 0)).toBe(true);
    expect(cinemaState.tvs.some((tv) => tv.on)).toBe(true);

    // Act 4: Corridor motion lighting — dining/corridor bright (>=80%) while living stays dim (<=15%) and secondary bedroom off
    engine.applyLocalTourCommands(
      buildTourActCommands('corridor_motion', compiled110, engine.getSnapshot().smartState),
    );
    expect(getLight('dining_room')?.on).toBe(true);
    expect(getLight('dining_room')?.brightness).toBeGreaterThanOrEqual(80);
    expect(getLight('living_room')?.brightness ?? 0).toBeLessThanOrEqual(15);
    expect(getLight('bedroom_2')?.on).toBe(false);

    // Act 5: Master bedroom welcome
    engine.applyLocalTourCommands(
      buildTourActCommands('master_welcome', compiled110, engine.getSnapshot().smartState),
    );
    expect(getLight('master_bedroom')?.on).toBe(true);
    expect(getLight('master_bedroom')?.brightness).toBeGreaterThanOrEqual(80);

    // Act 6: Bedtime sleep mode — main lights off, curtains closed, soft 2700K nightlight on
    engine.applyLocalTourCommands(
      buildTourActCommands('bed_sleep', compiled110, engine.getSnapshot().smartState),
    );
    const sleepState = engine.getSnapshot().smartState;
    expect(sleepState.lights.every((l) => !l.on)).toBe(true);
    expect(sleepState.curtains.every((c) => c.openPercent === 0)).toBe(true);
    expect(sleepState.baseboardStrip.on).toBe(true);
    expect(sleepState.baseboardStrip.brightness).toBeLessThanOrEqual(30);

    // Lossless restore to pre-tour smart state without triggering external writeback
    engine.restoreSmartStateSnapshot(beforeSnapshot);
    expect(engine.getSnapshot().smartState.activeScene).toBe(beforeSnapshot.activeScene);
    expect(getLight('living_room')?.on).toBe(
      beforeSnapshot.lights.find((l) => l.roomId === 'living_room')?.on,
    );
    expect(sendSpy).not.toHaveBeenCalled();
    engine.dispose();
  });

  it('builds a single-Draw-Call indoor-only dynamic ceiling hidden by default and shifts no-main lighting flush in FP mode', () => {
    const ceiling180 = createFirstPersonCeilingController(compiled180);
    expect(ceiling180.root.visible).toBe(false);
    expect(ceiling180.isActive()).toBe(false);
    expect(ceiling180.root.children.length).toBeGreaterThanOrEqual(1);
    // Issue #677 建筑级贴墙边吊 + 内凹客餐/主卧灯槽 + 黑框深杯防眩筒灯与 8mm 阴影缝（合批 <= 6 FP-only DCs，俯视 0 DC）
    expect(ceiling180.root.children.length).toBeLessThanOrEqual(6);

    const mesh = ceiling180.root.children[0] as THREE.Mesh;
    expect(mesh).toBeInstanceOf(THREE.Mesh);
    mesh.geometry.computeBoundingBox();
    const box = mesh.geometry.boundingBox!;
    expect(box.max.y).toBeGreaterThan(FIRST_PERSON_CEILING_UNDERSIDE_MM / 1000);
    expect(box.min.y).toBeGreaterThanOrEqual(2.55);

    // Outdoor villa_terrace (x in [8.5, 14.5], z in [1.0, 3.8]) and villa_porch (x in [7.6, 9.7], z in [17.0, 19.0])
    // must NEVER be covered by the indoor ceiling!
    const posAttr = mesh.geometry.getAttribute('position');
    let hasOutdoorCover = false;
    for (let i = 0; i < posAttr.count; i += 3) {
      const cx = (posAttr.getX(i) + posAttr.getX(i + 1) + posAttr.getX(i + 2)) / 3;
      const cz = (posAttr.getZ(i) + posAttr.getZ(i + 1) + posAttr.getZ(i + 2)) / 3;
      const inTerrace = cx > 8.5 && cx < 14.5 && cz > 1.0 && cz < 3.8;
      const inPorch = cx > 7.6 && cx < 9.7 && cz > 17.0 && cz < 19.0;
      if (inTerrace || inPorch) {
        hasOutdoorCover = true;
        break;
      }
    }
    expect(hasOutdoorCover).toBe(false);

    ceiling180.setActive(true);
    expect(ceiling180.root.visible).toBe(true);
    ceiling180.updateTheme('night');
    ceiling180.setActive(false);
    expect(ceiling180.root.visible).toBe(false);
    ceiling180.dispose();

    // Verify smartEffects no-main lighting group shifts down flush to ceiling only in FP mode
    const fx = createSmartEffectsController(compiled110, { heroMode: true });
    const noMain = fx.root.getObjectByName('fx_no_main_lighting');
    expect(noMain?.position.y ?? 0).toBe(0);
    fx.setFirstPersonCeilingMode?.(true);
    expect(noMain?.position.y).toBeLessThan(-0.08);
    fx.setFirstPersonCeilingMode?.(false);
    expect(noMain?.position.y).toBe(0);
    fx.dispose();
  });

  it('drives FirstPersonTourRuntime play/pause/resume/jump/complete/stop with lossless camera restore', () => {
    const runtime = new FirstPersonTourRuntime(compiled110);
    const camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.25, 200);
    camera.position.set(12.5, 14.0, 18.2);
    const target = new THREE.Vector3(6.2, 0.3, 5.4);

    const triggeredActs: string[] = [];
    const entered = vi.fn();
    const exited = vi.fn();
    const hudUpdates: Array<{ status: string; actIndex: number }> = [];

    const callbacks = {
      onHudChange: (hud: { status: string; actIndex: number }) => {
        hudUpdates.push({ status: hud.status, actIndex: hud.actIndex });
      },
      onTriggerActSmartState: (actKey: string) => {
        triggeredActs.push(actKey);
      },
      onEnterTour: entered,
      onExitTour: exited,
    };

    runtime.start(camera, target, callbacks);
    expect(runtime.isActive()).toBe(true);
    expect(runtime.getStatus()).toBe('playing');
    expect(entered).toHaveBeenCalledTimes(1);
    expect(triggeredActs).toEqual(['approach_entry']);

    // Advance into Act 2 (5.2s triggers entry stagger beat; 7.5s completes full living+dining welcome)
    const poseAct2Entry = runtime.step(5.2, callbacks);
    expect(poseAct2Entry.actIndex).toBe(1);
    expect(triggeredActs).toContain('enter_home_entry');
    runtime.step(2.4, callbacks);
    expect(triggeredActs).toContain('enter_home');

    // Pause freezes time
    runtime.pause(callbacks);
    expect(runtime.getStatus()).toBe('paused');
    const pausedTime = runtime.getHudSnapshot().elapsedSec;
    runtime.step(3.0, callbacks);
    expect(runtime.getHudSnapshot().elapsedSec).toBe(pausedTime);

    // Jump directly to Act 3 (sofa_cinema, index 2)
    runtime.jumpToAct(2, callbacks);
    expect(runtime.getHudSnapshot().actIndex).toBe(2);
    expect(triggeredActs).toContain('sofa_cinema');

    // Advance past end to verify completed state
    runtime.resume(callbacks);
    runtime.step(30.0, callbacks);
    expect(runtime.getStatus()).toBe('completed');
    expect(triggeredActs).toContain('bed_sleep');

    // Stop returns exact saved pre-tour camera snapshot for lossless restore
    const restore = runtime.stop(callbacks);
    expect(runtime.isActive()).toBe(false);
    expect(exited).toHaveBeenCalledTimes(1);
    expect(restore).not.toBeNull();
    expect(restore!.pos.x).toBeCloseTo(12.5, 4);
    expect(restore!.pos.y).toBeCloseTo(14.0, 4);
    expect(restore!.pos.z).toBeCloseTo(18.2, 4);
    expect(restore!.target.x).toBeCloseTo(6.2, 4);
    expect(restore!.target.y).toBeCloseTo(0.3, 4);
    expect(restore!.target.z).toBeCloseTo(5.4, 4);
    expect(restore!.fov).toBeCloseTo(34, 4);
    expect(restore!.near).toBeCloseTo(0.25, 4);
    expect(hudUpdates.at(-1)?.status).toBe('idle');
  });

  it('parses eevee:first_person_tour protocol messages cleanly and rejects malformed payloads', () => {
    const startParsed = parseEeveeInboundMessage({
      kind: 'eevee:first_person_tour',
      action: 'start',
    });
    expect(startParsed.ok).toBe(true);
    if (startParsed.ok) {
      expect(startParsed.message).toEqual({ kind: 'eevee:first_person_tour', action: 'start' });
    }

    const jumpParsed = parseEeveeInboundMessage({
      kind: 'eevee:first_person_tour',
      action: 'jump',
      actIndex: 3,
    });
    expect(jumpParsed.ok).toBe(true);
    if (jumpParsed.ok) {
      expect(jumpParsed.message).toEqual({
        kind: 'eevee:first_person_tour',
        action: 'jump',
        actIndex: 3,
      });
    }

    const seekParsed = parseEeveeInboundMessage({
      kind: 'eevee:first_person_tour',
      action: 'seek',
      timeSec: 14.5,
    });
    expect(seekParsed.ok).toBe(true);

    const badParsed = parseEeveeInboundMessage({
      kind: 'eevee:first_person_tour',
      action: 'invalid',
    });
    expect(badParsed.ok).toBe(false);
  });
});
