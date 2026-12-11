import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import {
  GLB_ASSET_OVERRIDES,
  loadNormalizedGlbAsset,
  resetGlbAdapterForTest,
  setGlbLoadHandlerForTest,
} from '../src/core/glbAdapter';
import { createWhiteModelMaterials } from '../src/core/materials';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { getZonePreset } from '../src/presets';
import {
  ADAPTIVE_DOWNGRADE_COOLDOWN_MS,
  ADAPTIVE_UPGRADE_IDLE_MS,
  createAdaptiveDprState,
  createShadowBakeThrottle,
  evaluateShadowBakeThrottle,
  HERO_SHADOW_THROTTLE_MS,
  resolveRenderQuality,
  stepAdaptiveDpr,
} from '../src/viewer/viewportPerfPolicy';

describe('Issue #459: High-FPS tiered DPR, shadow bake throttle, and Tesla <200-tri shadow proxy', () => {
  afterEach(() => {
    resetGlbAdapterForTest();
  });

  it('configures embedHero desktop with 1.5 interactive DPR, 1.75 settled max DPR, and 1024 soft shadow map', () => {
    const heroDesktop = resolveRenderQuality('auto', true, {
      innerWidth: 1440,
      hardwareConcurrency: 8,
      coarsePointer: false,
    });
    expect(heroDesktop.interactiveDpr).toBe(1.5);
    expect(heroDesktop.maxDpr).toBe(1.75);
    expect(heroDesktop.shadowMapSize).toBe(1024);
    expect(heroDesktop.shadowRadius).toBeGreaterThanOrEqual(2.4);

    const heroMobile = resolveRenderQuality('auto', true, {
      innerWidth: 390,
      hardwareConcurrency: 4,
      coarsePointer: true,
    });
    expect(heroMobile.interactiveDpr).toBe(1.25);
    expect(heroMobile.maxDpr).toBe(1.5);
    expect(heroMobile.shadowMapSize).toBe(1024);
  });

  it('locks DPR at 1.5 during interaction, promotes to 1.75 when idle <12ms, and steps down on 6 consecutive >20ms frames with debounce', () => {
    const quality = resolveRenderQuality('auto', true, {
      innerWidth: 1440,
      hardwareConcurrency: 8,
      coarsePointer: false,
    });
    const state = createAdaptiveDprState(2.0, quality, false, true);
    expect(state.currentDpr).toBe(1.5);

    // During active interaction with fast frames: stays locked at 1.5 (no mid-drag resize flicker!)
    let t = 1000;
    for (let i = 0; i < 20; i++) {
      t += 16;
      const res = stepAdaptiveDpr(state, {
        nowMs: t,
        frameCostMs: 7,
        ewmaRenderMs: 7,
        devicePixelRatio: 2.0,
        quality,
        isSoftware: false,
        isInteracting: true,
      });
      expect(res.changed).toBe(false);
      expect(res.nextDpr).toBe(1.5);
    }

    // Idle settle with ewmaRenderMs < 12ms -> promotes smoothly once to 1.75 after >= 420ms
    t += 16;
    stepAdaptiveDpr(state, {
      nowMs: t,
      frameCostMs: 8,
      ewmaRenderMs: 8,
      devicePixelRatio: 2.0,
      quality,
      isSoftware: false,
      isInteracting: false,
    });
    t += ADAPTIVE_UPGRADE_IDLE_MS + 20;
    const promoted = stepAdaptiveDpr(state, {
      nowMs: t,
      frameCostMs: 8,
      ewmaRenderMs: 8,
      devicePixelRatio: 2.0,
      quality,
      isSoftware: false,
      isInteracting: false,
    });
    expect(promoted.changed).toBe(true);
    expect(promoted.reason).toBe('settled_promote');
    expect(promoted.nextDpr).toBe(1.75);

    // 6 consecutive frames > 20ms -> immediate gentle step-down 1.75 -> 1.5 -> 1.25 -> 1.0 with cooldown
    const expectedLadder = [1.5, 1.25, 1.0];
    for (const expectedNext of expectedLadder) {
      t += ADAPTIVE_DOWNGRADE_COOLDOWN_MS + 100;
      let lastRes = stepAdaptiveDpr(state, {
        nowMs: t,
        frameCostMs: 25,
        ewmaRenderMs: 22,
        devicePixelRatio: 2.0,
        quality,
        isSoftware: false,
        isInteracting: false,
      });
      for (let k = 1; k < 6; k++) {
        t += 25;
        lastRes = stepAdaptiveDpr(state, {
          nowMs: t,
          frameCostMs: 25,
          ewmaRenderMs: 24,
          devicePixelRatio: 2.0,
          quality,
          isSoftware: false,
          isInteracting: false,
        });
      }
      expect(lastRes.changed).toBe(true);
      expect(lastRes.reason).toBe('downgrade_slow');
      expect(lastRes.nextDpr).toBe(expectedNext);
    }
  });

  it('throttles continuous shadow bakes to <= 20Hz (>= 50ms) and bakes 1 final crisp settle frame, with 0 bakes on static/orbit', () => {
    const throttle = createShadowBakeThrottle();

    // Pure 2D -> 0 bakes
    expect(
      evaluateShadowBakeThrottle(throttle, {
        nowMs: 100,
        shadowsDirty: true,
        isContinuousChange: true,
        skipInPure2D: true,
      }).shouldBake
    ).toBe(false);

    // 60Hz continuous morph for 20 frames (320ms): should bake <= 7 times (never 20!)
    let bakes = 0;
    let now = 200;
    for (let i = 0; i < 20; i++) {
      const dec = evaluateShadowBakeThrottle(throttle, {
        nowMs: now,
        shadowsDirty: true,
        isContinuousChange: true,
        skipInPure2D: false,
        minIntervalMs: HERO_SHADOW_THROTTLE_MS,
      });
      if (dec.shouldBake) bakes += 1;
      now += 16;
    }
    expect(bakes).toBeGreaterThanOrEqual(5);
    expect(bakes).toBeLessThanOrEqual(8);

    // Motion stops -> triggers 1 crisp final settle bake
    const finalBake = evaluateShadowBakeThrottle(throttle, {
      nowMs: now + 16,
      shadowsDirty: false,
      isContinuousChange: false,
      skipInPure2D: false,
    });
    expect(finalBake.shouldBake).toBe(true);

    // Static 3D & pure camera orbit -> 0 bakes
    for (let i = 0; i < 15; i++) {
      now += 16;
      expect(
        evaluateShadowBakeThrottle(throttle, {
          nowMs: now,
          shadowsDirty: false,
          isContinuousChange: false,
          skipInPure2D: false,
        }).shouldBake
      ).toBe(false);
    }
  });

  it('keeps Tesla MeshPhysicalMaterial clearcoat untouched while replacing high-poly castShadow with a <200-tri shadow proxy', async () => {
    const materials = createWhiteModelMaterials('night');
    try {
      setGlbLoadHandlerForTest(async () => {
        const root = new THREE.Group();
        const bodyMat = new THREE.MeshStandardMaterial({ color: 0xdddddd });
        bodyMat.name = 'CarBody';
        const glassMat = new THREE.MeshStandardMaterial({ color: 0x111111 });
        glassMat.name = 'CarGlass';
        const bodyMesh = new THREE.Mesh(new THREE.BoxGeometry(2.05, 1.44, 4.72), [bodyMat, glassMat]);
        bodyMesh.name = 'car_body';
        bodyMesh.position.set(0, 0.72, 0);
        root.add(bodyMesh);
        return root;
      });

      const carGlb = await loadNormalizedGlbAsset(
        GLB_ASSET_OVERRIDES.car_sedan,
        { width: 2050, depth: 4720, height: 1440 },
        'bottom',
        'center',
        materials,
        { assetId: 'car_sedan', itemParams: { bodyColor: '#e4e0d8' } }
      );

      const proxy = carGlb.getObjectByName('car_shadow_proxy') as THREE.Mesh | undefined;
      expect(proxy).toBeInstanceOf(THREE.Mesh);
      expect(proxy!.castShadow).toBe(true);
      expect(proxy!.receiveShadow).toBe(false);
      expect(proxy!.userData.isShadowProxy).toBe(true);
      expect(proxy!.userData.triangleCount).toBeGreaterThan(0);
      expect(proxy!.userData.triangleCount).toBeLessThan(200);
      const proxyMat = proxy!.material as THREE.MeshBasicMaterial;
      expect(proxyMat.colorWrite).toBe(false);
      expect(proxyMat.depthWrite).toBe(false);

      // High-poly visual car_body does NOT cast shadow directly, and keeps clearcoat MeshPhysicalMaterial!
      const bodyObj = carGlb.getObjectByName('car_body') as THREE.Mesh;
      expect(bodyObj.castShadow).toBe(false);
      const mats = Array.isArray(bodyObj.material) ? bodyObj.material : [bodyObj.material];
      const physicalBody = mats.find((m) => m.name === 'CarBody') as THREE.MeshPhysicalMaterial;
      expect(physicalBody).toBeInstanceOf(THREE.MeshPhysicalMaterial);
      expect(physicalBody.clearcoat).toBeCloseTo(1.0, 4);
      expect(physicalBody.side).toBe(THREE.FrontSide);

      // Verify full scene depart disables proxy castShadow and arrive re-enables it
      const villaPlan = DEMO_FLOOR_PLANS.find((p) => p.meta.id === 'villa_garage_180')!;
      const compiled = compileFloorPlan(villaPlan, {
        getAsset: getAssetDefinition,
        getPreset: getZonePreset,
      });
      const built = buildThreeFloorPlan(compiled, materials, {
        glbOverrides: { car_sedan: GLB_ASSET_OVERRIDES.car_sedan },
      });
      await built.glbReadyPromise;

      try {
        const holder = built.itemGroups.get('car_bay_1')!.group;
        const sceneProxy = holder.getObjectByName('car_shadow_proxy') as THREE.Mesh;
        expect(sceneProxy.castShadow).toBe(true);

        built.syncVehicleStates(
          [{ itemId: 'car_bay_1', presence: 'away', headlightsOn: false, cabinPrecondition: 'off' }],
          0.016,
          true
        );
        expect(sceneProxy.castShadow).toBe(false);

        built.syncVehicleStates(
          [{ itemId: 'car_bay_1', presence: 'parked_home', headlightsOn: false, cabinPrecondition: 'off' }],
          0.016,
          true
        );
        expect(sceneProxy.castShadow).toBe(true);
      } finally {
        built.disposeDynamicMaterials();
      }
      for (const m of carGlb.userData.ownedMaterials as THREE.Material[]) m.dispose();
      proxy!.geometry.dispose();
    } finally {
      materials.dispose();
    }
  });
});
