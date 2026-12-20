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
  buildCameraWallDistanceLut,
  createCameraFovDynamicBuffers,
  sampleCameraWallDistanceMm,
  updateCameraFovBuffersInPlace,
} from '../src/smart/cameraFovBuffer';
import { createSmartEffectsController } from '../src/smart/smartEffects3D';
import { applySmartScene, deriveSmartHomeState } from '../src/smart/smartHomeEngine';
import type { SmartSceneId } from '../src/smart/smartHomeTypes';
import {
  ADAPTIVE_DOWNGRADE_COOLDOWN_MS,
  ADAPTIVE_UPGRADE_IDLE_MS,
  createAdaptiveDprState,
  createShadowBakeThrottle,
  evaluateShadowBakeThrottle,
  HERO_SHADOW_THROTTLE_MS,
  resolveRenderQuality,
  shouldEnableSettledBatch,
  stepAdaptiveDpr,
} from '../src/viewer/viewportPerfPolicy';

describe('Issue #459: High-FPS tiered DPR, shadow bake throttle, and Tesla <200-tri shadow proxy', () => {
  afterEach(() => {
    resetGlbAdapterForTest();
  });

  it('configures embedHero desktop with constant 1.5 DPR & 2048 crisp shadow map, and mobile with constant 1.25 DPR & 1024 shadow map', () => {
    const heroDesktop = resolveRenderQuality('auto', true, {
      innerWidth: 1440,
      hardwareConcurrency: 8,
      coarsePointer: false,
    });
    expect(heroDesktop.interactiveDpr).toBe(1.5);
    expect(heroDesktop.maxDpr).toBe(1.5);
    expect(heroDesktop.shadowMapSize).toBe(2048);
    expect(heroDesktop.shadowRadius).toBeGreaterThanOrEqual(2.0);
    expect(heroDesktop.idleFps).toBe(0);

    const heroMobile = resolveRenderQuality('auto', true, {
      innerWidth: 390,
      hardwareConcurrency: 4,
      coarsePointer: true,
    });
    expect(heroMobile.interactiveDpr).toBe(1.25);
    expect(heroMobile.maxDpr).toBe(1.25);
    expect(heroMobile.shadowMapSize).toBe(1024);
  });

  it('keeps constant baseline DPR with zero ping-pong resize across interaction/idle cycles and steps down monotonically on 6 consecutive >20ms frames', () => {
    const quality = resolveRenderQuality('auto', true, {
      innerWidth: 1440,
      hardwareConcurrency: 8,
      coarsePointer: false,
    });
    const state = createAdaptiveDprState(2.0, quality, false, true);
    expect(state.currentDpr).toBe(1.5);

    // Alternating interacting <-> idle on fast frames must trigger ZERO DPR resizes (zero WebGL FBO reallocation!)
    let t = 1000;
    for (let cycle = 0; cycle < 4; cycle++) {
      for (let i = 0; i < 10; i++) {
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
      t += ADAPTIVE_UPGRADE_IDLE_MS + 100;
      const idleRes = stepAdaptiveDpr(state, {
        nowMs: t,
        frameCostMs: 6,
        ewmaRenderMs: 6,
        devicePixelRatio: 2.0,
        quality,
        isSoftware: false,
        isInteracting: false,
      });
      expect(idleRes.changed).toBe(false);
      expect(idleRes.nextDpr).toBe(1.5);
    }

    // 6 consecutive frames > 20ms -> one-way monotonic protection 1.5 -> 1.25 -> 1.0 with cooldown
    const expectedLadder = [1.25, 1.0];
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

    // Even after long idle with fast frames, never ping-pongs back up
    t += 10000;
    const afterRecovery = stepAdaptiveDpr(state, {
      nowMs: t,
      frameCostMs: 5,
      ewmaRenderMs: 5,
      devicePixelRatio: 2.0,
      quality,
      isSoftware: false,
      isInteracting: false,
    });
    expect(afterRecovery.changed).toBe(false);
    expect(afterRecovery.nextDpr).toBe(1.0);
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

describe('Issue #464: Camera FOV zero-alloc LUT, zero batch teardown & shader-invariant scene switching', () => {
  it('precomputes 360° wall-clipped polar LUT and updates DynamicDrawUsage camera FOV buffers in-place with sub-degree smoothness', () => {
    const walls = [
      { id: 'w_north', start: [0, 2000] as [number, number], end: [4000, 2000] as [number, number], type: 'exterior' as const },
      { id: 'w_east', start: [4000, 0] as [number, number], end: [4000, 2000] as [number, number], type: 'exterior' as const },
    ];
    const lut = buildCameraWallDistanceLut({
      originMm: [1000, 500],
      rangeMm: 4500,
      walls,
    });
    expect(lut.length).toBe(720);

    // Facing +Y (angle 0): wall is at y=2000 (halfThickness=120 -> inner surface at 1880, dist <= 1500mm)
    const distNorth = sampleCameraWallDistanceMm(lut, 0);
    expect(distNorth).toBeGreaterThan(1000);
    expect(distNorth).toBeLessThanOrEqual(1500);

    // Facing -Y (angle PI): unobstructed open direction -> full range 4500mm
    const distSouth = sampleCameraWallDistanceMm(lut, Math.PI);
    expect(distSouth).toBeCloseTo(4500, 1);

    // Sub-degree interpolation smoothness: 0.2° step changes distance smoothly rather than 1° stair-step
    const buffers = createCameraFovDynamicBuffers(4500, 2.05);
    expect(buffers.sectorPosAttr.usage).toBe(THREE.DynamicDrawUsage);
    expect(buffers.conePosAttr.usage).toBe(THREE.DynamicDrawUsage);

    const initialSectorGeo = buffers.sectorGeo;
    const initialConeGeo = buffers.coneGeo;
    const initialSectorArr = buffers.sectorPosAttr.array;
    const initialConeArr = buffers.conePosAttr.array;

    updateCameraFovBuffersInPlace(buffers, lut, 0.2, 82, 4500, 2.05, 0.045);
    const snapA = buffers.sectorPosAttr.array[3]; // first boundary vertex X
    updateCameraFovBuffersInPlace(buffers, lut, 0.2 + THREE.MathUtils.degToRad(0.25), 82, 4500, 2.05, 0.045);
    const snapB = buffers.sectorPosAttr.array[3];
    expect(Math.abs(snapB - snapA)).toBeGreaterThan(1e-5);

    for (let i = 0; i < 60; i++) {
      updateCameraFovBuffersInPlace(
        buffers,
        lut,
        Math.sin(i * 0.05) * 0.36,
        82,
        4500,
        2.05,
        0.045
      );
    }

    // Strictly zero BufferGeometry / TypedArray replacement across all 60 frames
    expect(buffers.sectorGeo).toBe(initialSectorGeo);
    expect(buffers.coneGeo).toBe(initialConeGeo);
    expect(buffers.sectorPosAttr.array).toBe(initialSectorArr);
    expect(buffers.conePosAttr.array).toBe(initialConeArr);
    buffers.sectorGeo.dispose();
    buffers.coneGeo.dispose();
  });

  it('cruises 180㎡ villa cameras for 180 frames with 0 geometry rebuilds and keeps visible PointLight count constant across all 5 scenes', () => {
    const villaPlan = DEMO_FLOOR_PLANS.find((p) => p.meta.id === 'villa_garage_180')!;
    const compiled = compileFloorPlan(villaPlan, {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    const fx = createSmartEffectsController(compiled, { heroMode: true });

    try {
      let state = deriveSmartHomeState(compiled, 'home');
      expect(state.security.cameras.every(camera => camera.on)).toBe(true);
      const emptyCut = new Set<string>();
      fx.update(state, 0.016, 0, 'night', emptyCut);

      const camIds = state.security.cameras.map((c) => c.id);
      expect(camIds.length).toBeGreaterThan(0);

      const initialGeos = new Map<string, { sector: THREE.BufferGeometry; cone: THREE.BufferGeometry }>();
      for (const camId of camIds) {
        const camGroup = fx.getDeviceObject('camera', camId)!;
        let sectorGeo: THREE.BufferGeometry | null = null;
        let coneGeo: THREE.BufferGeometry | null = null;
        camGroup.traverse((o) => {
          if (o instanceof THREE.LineSegments) coneGeo = o.geometry;
          if (o instanceof THREE.Mesh && o.position.y > 0 && o.position.y < 0.3 && o.geometry.attributes.position?.count === 108) {
            sectorGeo = o.geometry;
          }
        });
        expect(sectorGeo).not.toBeNull();
        expect(coneGeo).not.toBeNull();
        initialGeos.set(camId, { sector: sectorGeo!, cone: coneGeo! });
      }

      const countVisiblePointLights = () => {
        let count = 0;
        fx.root.traverse((o) => {
          if (!(o instanceof THREE.PointLight) || !o.visible) return;
          let p: THREE.Object3D | null = o.parent;
          while (p) {
            if (!p.visible) return;
            p = p.parent;
          }
          count += 1;
        });
        return count;
      };

      const baselinePointLights = countVisiblePointLights();
      expect(baselinePointLights).toBeGreaterThan(0);

      // Cruise 180 frames (3 seconds @ 60fps) across all 5 scenes
      const scenes: SmartSceneId[] = ['home', 'warm_vibe', 'cinema', 'night', 'away'];
      for (let frame = 1; frame <= 180; frame++) {
        if (frame % 36 === 0) {
          const nextScene = scenes[(frame / 36) % scenes.length];
          state = applySmartScene(state, nextScene, compiled);
          expect(state.security.cameras.every(camera => camera.on)).toBe(true);
        }
        fx.update(state, 1 / 60, frame / 60, 'night', emptyCut);
        expect(countVisiblePointLights()).toBe(baselinePointLights);
      }

      expect(fx.getCameraGeoRebuildCount?.()).toBe(0);
      for (const camId of camIds) {
        const camGroup = fx.getDeviceObject('camera', camId)!;
        const expected = initialGeos.get(camId)!;
        let foundSector = false;
        let foundCone = false;
        camGroup.traverse((o) => {
          if (o instanceof THREE.LineSegments && o.geometry === expected.cone) foundCone = true;
          if (o instanceof THREE.Mesh && o.geometry === expected.sector) foundSector = true;
        });
        expect(foundSector).toBe(true);
        expect(foundCone).toBe(true);
      }
    } finally {
      fx.dispose();
    }
  });

  it('keeps static settled batch intact (0 teardowns) across camera flights, solar moves, and door/garage opening animations', () => {
    expect(
      shouldEnableSettledBatch({
        isHeroScrub: true,
        smoothedHeroProgress: 1,
        isMorphRunning: false,
        activeViewMode: '3d',
        selectedItemId: null,
        mepHighlight: false,
        showEdges: false,
        translucentMoving: false,
        activePulseCount: 0,
        glbFadeInCount: 0,
        wallMode: 'full',
      })
    ).toBe(true);

    // Disables when scrubbing back to 2D or switching to cutaway
    expect(
      shouldEnableSettledBatch({
        isHeroScrub: true,
        smoothedHeroProgress: 0.4,
        isMorphRunning: false,
        activeViewMode: '3d',
        selectedItemId: null,
        mepHighlight: false,
        showEdges: false,
        translucentMoving: false,
        activePulseCount: 0,
        glbFadeInCount: 0,
        wallMode: 'full',
      })
    ).toBe(false);
    // Issue #778: cutaway mode also stays batched cleanly (syncCutawayWallAttachments invalidates on cut-wall set change); low mode disables batching
    expect(
      shouldEnableSettledBatch({
        isHeroScrub: true,
        smoothedHeroProgress: 1,
        isMorphRunning: false,
        activeViewMode: '3d',
        selectedItemId: null,
        mepHighlight: false,
        showEdges: false,
        translucentMoving: false,
        activePulseCount: 0,
        glbFadeInCount: 0,
        wallMode: 'cutaway',
      })
    ).toBe(true);
    expect(
      shouldEnableSettledBatch({
        isHeroScrub: true,
        smoothedHeroProgress: 1,
        isMorphRunning: false,
        activeViewMode: '3d',
        selectedItemId: null,
        mepHighlight: false,
        showEdges: false,
        translucentMoving: false,
        activePulseCount: 0,
        glbFadeInCount: 0,
        wallMode: 'low',
      })
    ).toBe(false);

    // Real villa floorplan integration: opening doors & garage doors does NOT tear down settled batch!
    const villaPlan = DEMO_FLOOR_PLANS.find((p) => p.meta.id === 'villa_garage_180')!;
    const compiled = compileFloorPlan(villaPlan, {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    const materials = createWhiteModelMaterials('night');
    const built = buildThreeFloorPlan(compiled, materials, { glbOverrides: {} });
    try {
      built.setSettledBatchEnabled?.(true);
      const before = built.getSettledBatchStats?.();
      expect(before?.active).toBe(true);
      const beforeToggles = before?.toggleCount ?? 0;

      const openMap = new Map<string, number | boolean>();
      for (const op of compiled.spec.openings) {
        if (op.type === 'interior_door' || op.type === 'entry_door' || op.type === 'garage_door') {
          openMap.set(op.id, 1);
        }
      }
      expect(openMap.size).toBeGreaterThan(0);

      let movedAtLeastOnce = false;
      for (let i = 0; i < 30; i++) {
        if (built.syncOpeningStates(openMap, 0.2)) movedAtLeastOnce = true;
      }
      expect(movedAtLeastOnce).toBe(true);

      const after = built.getSettledBatchStats?.();
      expect(after?.active).toBe(true);
      expect((after?.toggleCount ?? 0) - beforeToggles).toBe(0);
    } finally {
      built.disposeDynamicMaterials();
      materials.dispose();
    }
  });
});
