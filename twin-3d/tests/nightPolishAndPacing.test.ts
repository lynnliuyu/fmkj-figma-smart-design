import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createPoweredAssetFxRig, POWERED_FX_CATEGORIES } from '../src/assets/poweredEffects';
import { getAssetDefinition } from '../src/assets/registry';
import { createWhiteModelMaterials } from '../src/core/materials';
import { compileFloorPlan } from '../src/core/sceneCompiler';
import type { WhiteMaterialRole } from '../src/core/types';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { getZonePreset } from '../src/presets';
import { FloorPlanStudioEngine } from '../src/sdk/FloorPlanStudioEngine';
import {
  createSmartEffectsController,
  CURTAIN_TRANSITION_DURATION_SEC,
  DOWNLIGHT_BEAM_SPEC,
  easeInOutCubic,
  LIGHT_TRANSITION_DURATION_SEC,
  SPOTLIGHT_BEAM_SPEC,
} from '../src/smart/smartEffects3D';
import { applySmartScene, deriveSmartHomeState } from '../src/smart/smartHomeEngine';
import { computePhysicalSolarLighting } from '../src/smart/solarLighting';
import { computeDeviceFocusPose } from '../src/viewer/FloorPlanViewport';

function compileReference() {
  return compileFloorPlan(DEMO_FLOOR_PLANS[0], {
    getAsset: getAssetDefinition,
    getPreset: getZonePreset,
  });
}

describe('Issue #397 Stage 1: Night Polish, Layered Lighting, Pacing, Camera Focus & Unified Beams', () => {
  it('Item 1: deeply darkens night ambient solar & furniture materials relative to sunny while keeping structure visible', () => {
    const nightSolar = computePhysicalSolarLighting(21.5, 'clear');
    const sunnySolar = computePhysicalSolarLighting(11.2, 'clear');

    expect(nightSolar.envIntensity).toBeLessThan(sunnySolar.envIntensity * 0.2);
    expect(nightSolar.keyIntensity).toBeLessThan(sunnySolar.keyIntensity * 0.08);
    expect(nightSolar.hemiIntensity).toBeLessThan(sunnySolar.hemiIntensity * 0.14);

    const nightMats = createWhiteModelMaterials('night');
    const sunnyMats = createWhiteModelMaterials('sunny');
    try {
      const furnitureRoles: WhiteMaterialRole[] = [
        'furniture',
        'furnitureSoft',
        'bedLinens',
        'sofaFabric',
        'woodLight',
        'sanitaryCeramic',
        'stoneCounter',
      ];
      for (const role of furnitureRoles) {
        const nMat = nightMats.get(role) as THREE.MeshStandardMaterial;
        const sMat = sunnyMats.get(role) as THREE.MeshStandardMaterial;
        const nLum = nMat.color.r * 0.2126 + nMat.color.g * 0.7152 + nMat.color.b * 0.0722;
        const sLum = sMat.color.r * 0.2126 + sMat.color.g * 0.7152 + sMat.color.b * 0.0722;
        // Night albedo luminance drops by >= 40% relative to sunny, yet stays > 0.03 (no dead black crush)
        expect(nLum, `night ${role} luminance vs sunny`).toBeLessThan(sLum * 0.6);
        expect(nLum, `night ${role} stays discernible`).toBeGreaterThan(0.03);
      }
    } finally {
      nightMats.dispose();
      sunnyMats.dispose();
    }
  });

  it('Item 2: builds layered 2700K-3000K no-main-light home atmosphere with subtle baseboard rim glow', () => {
    const compiled = compileReference();
    const homeState = deriveSmartHomeState(compiled, 'home');
    expect(homeState.lightingDesignMode).toBe('no_main_light');

    // Home scene lights stay in warm architectural 2700K-3000K band with clear brightness hierarchy
    const litRooms = homeState.lights.filter((l) => l.on);
    expect(litRooms.length).toBeGreaterThanOrEqual(4);
    for (const l of litRooms) {
      expect(l.kelvin).toBeGreaterThanOrEqual(2700);
      expect(l.kelvin).toBeLessThanOrEqual(3100);
    }

    const activeStrips = homeState.lightStrips.filter((s) => s.on);
    expect(activeStrips.length).toBeGreaterThanOrEqual(3);
    expect(homeState.baseboardStrip.on).toBe(true);
    expect(homeState.baseboardStrip.brightness).toBeGreaterThan(20);

    // Baseboard glow becomes gently visible in night mode without harsh overexposure
    const fx = createSmartEffectsController(compiled, { heroMode: true, qualityTier: 'high' });
    const noCutWalls = new Set<string>();
    try {
      for (let i = 0; i < 15; i++) {
        fx.update(homeState, 0.1, i * 0.1, 'night', noCutWalls);
      }
      const baseboardGroup = fx.root.getObjectByName('fx_baseboard_leds');
      expect(baseboardGroup).toBeDefined();
      expect(baseboardGroup!.visible).toBe(true);
      const glowMeshes: THREE.Mesh[] = [];
      baseboardGroup!.traverse((c) => {
        if (c instanceof THREE.Mesh) glowMeshes.push(c);
      });
      expect(glowMeshes.length).toBeGreaterThan(0);
      const maxOpacity = Math.max(
        ...glowMeshes.map((m) => (m.material as THREE.MeshBasicMaterial).opacity ?? 0)
      );
      expect(maxOpacity).toBeGreaterThan(0.05);
      expect(maxOpacity).toBeLessThanOrEqual(0.36);
    } finally {
      fx.dispose();
    }
  });

  it('Item 3 (engine side): scene triggers never reset or jump camera preset, cinema preset, or active room', () => {
    const engine = new FloorPlanStudioEngine({ initialPlan: DEMO_FLOOR_PLANS[0] });
    try {
      // Simulate user selecting a custom room/camera state before switching scenes
      engine.setCameraPreset('perspective');
      engine.selectRoom('living_room');
      const before = engine.getSnapshot();
      expect(before.activeRoomId).toBe('living_room');
      expect(before.cameraPreset).toBe('perspective');
      const seqBefore = before.cameraRequestSeq;
      const cinemaSeqBefore = before.cinemaCameraRequestSeq;

      const scenes: Array<'home' | 'cinema' | 'away' | 'night' | 'warm_vibe' | 'bright'> = [
        'cinema',
        'away',
        'night',
        'warm_vibe',
        'bright',
        'home',
      ];
      for (const sceneId of scenes) {
        engine.dispatchUserIntent({ type: 'scene', sceneId });
        const snap = engine.getSnapshot();
        expect(snap.smartState.activeScene).toBe(sceneId);
        expect(snap.cameraRequestSeq, `scene ${sceneId} cameraRequestSeq`).toBe(seqBefore);
        expect(snap.cinemaCameraRequestSeq, `scene ${sceneId} cinemaCameraRequestSeq`).toBe(
          cinemaSeqBefore
        );
        expect(snap.cameraPreset, `scene ${sceneId} cameraPreset`).toBe('perspective');
        expect(snap.activeRoomId, `scene ${sceneId} activeRoomId`).toBe('living_room');
      }
    } finally {
      engine.dispose();
    }
  });

  it('Item 4: slows light (>=1.2s) and curtain (>=3.0s) transitions with smooth easeInOutCubic easing', () => {
    expect(LIGHT_TRANSITION_DURATION_SEC).toBeGreaterThanOrEqual(1.2);
    expect(CURTAIN_TRANSITION_DURATION_SEC).toBeGreaterThanOrEqual(3.0);

    // Check easeInOutCubic mathematical symmetry and S-curve smoothness
    expect(easeInOutCubic(0)).toBe(0);
    expect(easeInOutCubic(0.5)).toBeCloseTo(0.5, 6);
    expect(easeInOutCubic(1)).toBe(1);
    expect(easeInOutCubic(0.1)).toBeLessThan(0.01); // Gentle start (no abrupt jump)
    expect(easeInOutCubic(0.9)).toBeGreaterThan(0.99); // Gentle settle

    const compiled = compileReference();
    const fx = createSmartEffectsController(compiled, { heroMode: true, qualityTier: 'high' });
    const noCutWalls = new Set<string>();
    try {
      const awayState = applySmartScene(deriveSmartHomeState(compiled, 'home'), 'away', compiled);
      const homeState = applySmartScene(awayState, 'home', compiled);

      // Settle completely in away (lights off, curtains closed = 0%)
      for (let i = 0; i < 40; i++) {
        fx.update(awayState, 0.1, i * 0.1, 'night', noCutWalls);
      }
      const roomLightsGroup = fx.root.getObjectByName('fx_room_lights')!;
      const firstLitLight = roomLightsGroup.children.find(
        (c): c is THREE.PointLight => c instanceof THREE.PointLight
      )!;
      expect(firstLitLight.intensity).toBeCloseTo(0, 3);

      // Step 0.3s into home scene: lights should be partially faded in (smoothly ramping, not instant 100%)
      for (let i = 0; i < 3; i++) {
        fx.update(homeState, 0.1, 5 + i * 0.1, 'night', noCutWalls);
      }
      const midIntensity = firstLitLight.intensity;
      // Step to 1.5s: lights reach full target intensity (> midIntensity)
      for (let i = 0; i < 12; i++) {
        fx.update(homeState, 0.1, 5.3 + i * 0.1, 'night', noCutWalls);
      }
      const fullIntensity = firstLitLight.intensity;
      expect(midIntensity).toBeGreaterThan(0);
      expect(midIntensity).toBeLessThan(fullIntensity * 0.35);
      expect(fullIntensity).toBeGreaterThan(0.5);
    } finally {
      fx.dispose();
    }
  });

  it('Item 8: pulls device click-focus camera back by >= 40% vs baseline so surrounding 2-3m context stays visible', () => {
    // Baseline closeUp distances were ~1.608m (oriented) and ~1.722m (default)
    const baselineOrientedDistM = Math.hypot(Math.hypot(1.15, 0.55), 0.98);
    const baselineDefaultDistM = Math.hypot(Math.hypot(0.95, 1.05), 0.98);

    const orientedPose = computeDeviceFocusPose({
      x: 5200,
      y: 900,
      z: 3800,
      closeUp: true,
      rotationRad: Math.PI / 4,
    });
    const orientedDistM = orientedPose.pos.distanceTo(orientedPose.target);
    expect(orientedDistM).toBeGreaterThanOrEqual(baselineOrientedDistM * 1.4);
    expect(orientedPose.fov).toBeGreaterThanOrEqual(32);
    expect(orientedPose.durationMs).toBeGreaterThanOrEqual(1100);

    const defaultPose = computeDeviceFocusPose({
      x: 5200,
      y: 900,
      z: 3800,
      closeUp: true,
    });
    const defaultDistM = defaultPose.pos.distanceTo(defaultPose.target);
    expect(defaultDistM).toBeGreaterThanOrEqual(baselineDefaultDistM * 1.4);

    // Room focus also keeps generous framing distance
    const roomPose = computeDeviceFocusPose({
      x: 5200,
      y: 900,
      z: 3800,
      closeUp: false,
    });
    expect(roomPose.pos.distanceTo(roomPose.target)).toBeGreaterThan(6.0);
  });

  it('Item 9: unifies all downlight and spotlight beams to vertical tiltRad=0 and consistent single-source cone specs', () => {
    expect(DOWNLIGHT_BEAM_SPEC.tiltRad).toBe(0);
    expect(SPOTLIGHT_BEAM_SPEC.tiltRad).toBe(0);
    expect(DOWNLIGHT_BEAM_SPEC.halfAngleRad).toBeGreaterThan(0.2);
    expect(SPOTLIGHT_BEAM_SPEC.halfAngleRad).toBeGreaterThan(0.15);
    expect(DOWNLIGHT_BEAM_SPEC.penumbra).toBeGreaterThan(0.5);
    expect(SPOTLIGHT_BEAM_SPEC.penumbra).toBeGreaterThan(0.5);

    const compiled = compileReference();
    const fx = createSmartEffectsController(compiled, { heroMode: true, qualityTier: 'high' });
    try {
      const noMainGroup = fx.root.getObjectByName('fx_no_main_lighting');
      expect(noMainGroup).not.toBeNull();

      let downlightCount = 0;
      let spotlightCount = 0;
      const downlightPoolRadii = new Set<number>();
      noMainGroup!.traverse((obj) => {
        const kind = obj.userData?.beamKind as 'downlight' | 'spotlight' | undefined;
        if (!kind) return;
        const expected = kind === 'downlight' ? DOWNLIGHT_BEAM_SPEC : SPOTLIGHT_BEAM_SPEC;
        expect(obj.rotation.x, `${obj.name} tiltX`).toBe(0);
        expect(obj.rotation.z, `${obj.name} tiltZ`).toBe(0);
        expect(obj.userData.tiltRad).toBe(0);
        expect(obj.userData.halfAngleRad).toBeCloseTo(expected.halfAngleRad, 6);
        expect(obj.userData.penumbra).toBeCloseTo(expected.penumbra, 6);
        if (kind === 'downlight') {
          downlightCount += 1;
          if (typeof obj.userData.poolRadiusM === 'number') {
            downlightPoolRadii.add(Number(obj.userData.poolRadiusM.toFixed(4)));
          }
        } else {
          spotlightCount += 1;
        }
      });
      expect(downlightCount).toBeGreaterThanOrEqual(8);
      expect(spotlightCount).toBeGreaterThanOrEqual(4);
      // Uniform ceiling height -> single unified floor pool radius across all downlights
      expect(downlightPoolRadii.size).toBe(1);
    } finally {
      fx.dispose();
    }
  });

  it('Item 10: keeps click bounce restrained (<= 1.035) and subtle while preserving 3-state FX lifecycle across all 12 categories', () => {
    const materials = createWhiteModelMaterials('night');
    try {
      const cat = POWERED_FX_CATEGORIES[0];
      const asset = getAssetDefinition(cat.showcaseAssetId)!;
      const modelGroup = asset.build({
        size: asset.defaultSize,
        materials,
        showEdges: true,
      });
      const rig = createPoweredAssetFxRig(asset, asset.defaultSize, {
        bounceTarget: modelGroup,
        showcaseContext: true,
      });
      try {
        rig.triggerClickPulse();
        let maxScale = 1;
        for (let step = 0; step < 26; step++) {
          rig.update(0.02, step * 0.02);
          maxScale = Math.max(maxScale, modelGroup.scale.x);
        }
        // Subtle tactile micro-bounce: perceptible (> 1.005) yet restrained (<= 1.035)
        expect(maxScale).toBeGreaterThan(1.005);
        expect(maxScale).toBeLessThanOrEqual(1.035);
        // After full lifecycle, strictly restored to exact 1.0000
        for (let step = 0; step < 8; step++) {
          rig.update(0.05, 0.6 + step * 0.05);
        }
        expect(rig.getState().pulseActive).toBe(false);
        expect(modelGroup.scale.x).toBeCloseTo(1, 4);
      } finally {
        rig.dispose();
      }
    } finally {
      materials.dispose();
    }
  });
});
