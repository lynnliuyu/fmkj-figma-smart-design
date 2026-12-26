import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { createPoweredResidenceFxController } from '../src/assets/poweredEffects';
import { panelFace, standbyFace } from '../src/assets/poweredEffectsPanel';
import { createCyclesLightmapController, createCyclesLightmapSharedUniforms } from '../src/core/cyclesLightmapSystem';
import { disposeObjectGeometries } from '../src/core/geometryUtils';
import { createWhiteModelMaterials } from '../src/core/materials';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import { REFERENCE_RESIDENCE_PLAN } from '../src/demos/referenceResidence';
import { VILLA_GARAGE_180_PLAN } from '../src/demos/villaGarageResidence';
import { getZonePreset } from '../src/presets';
import { createCurtainWeaveTexture } from '../src/smart/curtainDrape3D';
import { createSmartEffectsController } from '../src/smart/smartEffects3D';
import { applySmartScene, deriveSmartHomeState } from '../src/smart/smartHomeEngine';
import { createAnnotationsOverlayController } from '../src/viewer/viewportAnnotationsOverlay';

function compileDemo(planId: 'reference_residence_110' | 'villa_garage_180') {
  const spec = planId === 'villa_garage_180' ? VILLA_GARAGE_180_PLAN : REFERENCE_RESIDENCE_PLAN;
  return compileFloorPlan(spec, { getAsset: getAssetDefinition, getPreset: getZonePreset });
}

function countVisibleLayer0Meshes(root: THREE.Object3D): number {
  let count = 0;
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.visible || !obj.layers.isEnabled(0)) return;
    for (let p = obj.parent; p; p = p.parent) {
      if (!p.visible) return;
    }
    count += 1;
  });
  return count;
}

describe('3D WebGL dispose, cutaway batching & hot-path stability', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('disposes InstancedMesh buffers, nested owned resources, and vehicle opacity clones across repeated 110㎡/180㎡ cycles', () => {
    const compiled110 = compileDemo('reference_residence_110');
    const compiled180 = compileDemo('villa_garage_180');
    const instancedDisposeSpy = vi.spyOn(THREE.InstancedMesh.prototype, 'dispose');

    const materials = createWhiteModelMaterials('night');
    const planSequence = [compiled110, compiled180, compiled110, compiled180, compiled110];
    let vehicleInstancedDisposed = 0;

    for (const compiled of planSequence) {
      const built = buildThreeFloorPlan(compiled, materials, {
        glbOverrides: {},
        mepGlbOverrides: {},
      });
      const beforeInstDispose = instancedDisposeSpy.mock.calls.length;

      // Exercise nested owned resource attachment + shared cache guard on a descendant node
      const firstEntry = Array.from(built.itemGroups.values())[0];
      expect(firstEntry).toBeDefined();
      const nestedChild = new THREE.Group();
      const ownedMat = new THREE.MeshStandardMaterial({ color: 0xabcdef });
      const sharedMat = new THREE.MeshStandardMaterial({ color: 0x123456 });
      sharedMat.userData.sharedCachedMaterial = true;
      const ownedTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
      const sharedTex = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1);
      sharedTex.userData.sharedCachedTexture = true;
      const ownedGeo = new THREE.BoxGeometry(0.1, 0.1, 0.1);

      const ownedMatSpy = vi.spyOn(ownedMat, 'dispose');
      const sharedMatSpy = vi.spyOn(sharedMat, 'dispose');
      const ownedTexSpy = vi.spyOn(ownedTex, 'dispose');
      const sharedTexSpy = vi.spyOn(sharedTex, 'dispose');
      const ownedGeoSpy = vi.spyOn(ownedGeo, 'dispose');

      nestedChild.userData.ownedMaterials = [ownedMat, sharedMat];
      nestedChild.userData.ownedTextures = [ownedTex, sharedTex];
      nestedChild.userData.ownedGeometries = [ownedGeo];
      firstEntry.group.children[0]?.add(nestedChild);

      // Exercise vehicle opacity material cloning on 180㎡ villa
      if (compiled.spec.meta.id === 'villa_garage_180') {
        const carItem = compiled.resolvedItems.find((it) => it.asset.id === 'car_sedan');
        if (carItem) {
          built.syncVehicleStates(
            [{ itemId: carItem.spec.id, presence: 'departing', headlightsOn: true, cabinPrecondition: 'off' }],
            0.016,
            true
          );
        }
      }

      built.setSettledBatchEnabled?.(true);
      built.disposeDynamicMaterials();
      disposeObjectGeometries(built.root);
      built.root.clear();

      // Nested owned resources must be disposed exactly once; shared caches must never be disposed
      expect(ownedMatSpy).toHaveBeenCalledTimes(1);
      expect(ownedTexSpy).toHaveBeenCalledTimes(1);
      expect(ownedGeoSpy).toHaveBeenCalledTimes(1);
      expect(sharedMatSpy).not.toHaveBeenCalled();
      expect(sharedTexSpy).not.toHaveBeenCalled();

      if (compiled.spec.meta.id === 'villa_garage_180') {
        expect(instancedDisposeSpy.mock.calls.length).toBeGreaterThan(beforeInstDispose);
        vehicleInstancedDisposed += instancedDisposeSpy.mock.calls.length - beforeInstDispose;
      }

      // Clean up test-only shared stubs
      sharedMat.dispose();
      sharedTex.dispose();
    }

    expect(vehicleInstancedDisposed).toBeGreaterThanOrEqual(2);
    materials.dispose();
  });

  it('batches SmartEffects in cutaway overview mode, handles wall-cut flips cleanly, and disposes switch InstancedMesh', () => {
    const compiled110 = compileDemo('reference_residence_110');
    const smartState = deriveSmartHomeState(compiled110);

    const ctrl = createSmartEffectsController(compiled110, { qualityTier: 'balanced' });
    const cutSouth = new Set(
      compiled110.spec.walls.filter((w) => w.type === 'exterior').slice(0, 2).map((w) => w.id)
    );
    const cutNorth = new Set(
      compiled110.spec.walls.filter((w) => w.type === 'exterior').slice(-2).map((w) => w.id)
    );

    // Overview cutaway mode: unified + arch strip + baseboard + curtain rod batchers must stay active
    ctrl.update(smartState, 0.016, 0.5, 'night', cutSouth, undefined, false);
    expect(countVisibleLayer0Meshes(ctrl.root)).toBeLessThanOrEqual(45);

    // Steady-state frames with identical cutaway topology must converge to low draw-call count and stay stable
    ctrl.update(smartState, 0.016, 1.0, 'night', cutSouth, undefined, false);
    const settledCutawayMeshes = countVisibleLayer0Meshes(ctrl.root);
    expect(settledCutawayMeshes).toBeLessThanOrEqual(24);
    ctrl.update(smartState, 0.016, 1.5, 'night', cutSouth, undefined, false);
    expect(countVisibleLayer0Meshes(ctrl.root)).toBe(settledCutawayMeshes);

    // Flipping cutaway walls & entering/exiting first-person mode must cleanly re-sync without leaks
    ctrl.update(smartState, 0.016, 1.5, 'night', cutNorth, undefined, false);
    expect(countVisibleLayer0Meshes(ctrl.root)).toBeLessThanOrEqual(45);

    ctrl.setFirstPersonCeilingMode?.(true);
    ctrl.update(smartState, 0.016, 2.0, 'night', new Set(), undefined, false);
    ctrl.setFirstPersonCeilingMode?.(false);
    ctrl.update(smartState, 0.016, 2.5, 'night', cutSouth, undefined, false);

    // Collect every InstancedMesh created under SmartEffects (switchKeysInstanced + contactWarnRingInstanced + any locators)
    const instancedMeshes: THREE.InstancedMesh[] = [];
    ctrl.root.traverse((obj) => {
      if (obj instanceof THREE.InstancedMesh) instancedMeshes.push(obj);
    });
    expect(instancedMeshes.length).toBeGreaterThanOrEqual(2);
    const perMeshDisposeSpies = instancedMeshes.map((im) => ({ name: im.name, spy: vi.spyOn(im, 'dispose') }));

    ctrl.dispose();
    for (const entry of perMeshDisposeSpies) {
      expect(entry.spy, `InstancedMesh ${entry.name} must be disposed`).toHaveBeenCalledTimes(1);
    }
    expect(ctrl.root.children.length).toBe(0);
  });

  it('prevents 2x baseboard duplicate batching across cutaway home->away->home and night->sunny->night transitions', () => {
    const compiled110 = compileDemo('reference_residence_110');
    const homeState = deriveSmartHomeState(compiled110);
    const awayState = applySmartScene(homeState, 'away', compiled110);
    const cutSouth = new Set(
      compiled110.spec.walls.filter((w) => w.type === 'exterior').slice(0, 2).map((w) => w.id)
    );

    const ctrl = createSmartEffectsController(compiled110, { qualityTier: 'balanced' });
    const getUnifiedVertexCount = () => {
      let verts = 0;
      const batchRoot = ctrl.root.getObjectByName('fx_unified_render_batch');
      batchRoot?.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          verts += obj.geometry.getAttribute('position')?.count ?? 0;
        }
      });
      return verts;
    };
    const getBaseboardMergedVerts = (bbGroup: THREE.Object3D | undefined) => {
      const merged = bbGroup?.getObjectByName('settled_static_batch');
      let verts = 0;
      merged?.traverse((obj) => {
        if (obj instanceof THREE.Mesh) verts += obj.geometry.getAttribute('position')?.count ?? 0;
      });
      return verts;
    };
    const countBaseboardRawLayer0Meshes = (bbGroup: THREE.Object3D | undefined) => {
      let count = 0;
      const merged = bbGroup?.getObjectByName('settled_static_batch');
      bbGroup?.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        for (let p: THREE.Object3D | null = obj; p; p = p.parent) if (p === merged) return;
        if (obj.layers.isEnabled(0)) count += 1;
      });
      return count;
    };

    // Settle in cutaway night + home mode (baseboard visible)
    ctrl.update(homeState, 0.016, 0.1, 'night', cutSouth, undefined, false);
    ctrl.update(homeState, 0.016, 0.2, 'night', cutSouth, undefined, false);
    const bbGroup = ctrl.root.getObjectByName('fx_baseboard_leds');
    expect(bbGroup?.visible).toBe(true);
    const baseVerts = getUnifiedVertexCount();
    const bbMergedVerts = getBaseboardMergedVerts(bbGroup);
    const baseVisibleMeshes = countVisibleLayer0Meshes(ctrl.root);
    expect(baseVerts).toBeGreaterThan(0);
    expect(bbMergedVerts).toBeGreaterThan(0);
    expect(countBaseboardRawLayer0Meshes(bbGroup)).toBe(0);

    // 1) Transition night -> sunny -> night: baseboard hides in sunny and returns in night with exact 1x vertex count
    for (let i = 0; i < 40; i++) {
      ctrl.update(homeState, 0.08, 0.3 + i * 0.08, 'sunny', cutSouth, undefined, false);
    }
    expect(bbGroup?.visible).toBe(false);
    expect(countBaseboardRawLayer0Meshes(bbGroup)).toBe(0);
    expect(getUnifiedVertexCount()).toBeLessThanOrEqual(baseVerts);

    for (let i = 0; i < 40; i++) {
      ctrl.update(homeState, 0.08, 4.0 + i * 0.08, 'night', cutSouth, undefined, false);
    }
    expect(bbGroup?.visible).toBe(true);
    expect(countBaseboardRawLayer0Meshes(bbGroup)).toBe(0);
    expect(getUnifiedVertexCount()).toBe(baseVerts);
    expect(countVisibleLayer0Meshes(ctrl.root)).toBe(baseVisibleMeshes);

    // 2) Transition home -> away -> home (two full cycles): baseboard never reverts raw meshes to Layer 0 or doubles vertices
    for (let i = 0; i < 40; i++) {
      ctrl.update(awayState, 0.08, 8.0 + i * 0.08, 'night', cutSouth, undefined, false);
    }
    expect(bbGroup?.visible).toBe(false);
    expect(countBaseboardRawLayer0Meshes(bbGroup)).toBe(0);

    for (let i = 0; i < 40; i++) {
      ctrl.update(homeState, 0.08, 12.0 + i * 0.08, 'night', cutSouth, undefined, false);
    }
    expect(bbGroup?.visible).toBe(true);
    expect(countBaseboardRawLayer0Meshes(bbGroup)).toBe(0);
    const homeAfterAwayVerts = getUnifiedVertexCount();
    const homeAfterAwayMeshes = countVisibleLayer0Meshes(ctrl.root);

    // Second away -> home cycle must produce identical vertex & mesh counts (0 growth, 0 duplication)
    for (let i = 0; i < 40; i++) {
      ctrl.update(awayState, 0.08, 16.0 + i * 0.08, 'night', cutSouth, undefined, false);
    }
    expect(bbGroup?.visible).toBe(false);
    expect(countBaseboardRawLayer0Meshes(bbGroup)).toBe(0);

    for (let i = 0; i < 40; i++) {
      ctrl.update(homeState, 0.08, 20.0 + i * 0.08, 'night', cutSouth, undefined, false);
    }
    expect(bbGroup?.visible).toBe(true);
    expect(countBaseboardRawLayer0Meshes(bbGroup)).toBe(0);
    expect(getUnifiedVertexCount()).toBe(homeAfterAwayVerts);
    expect(countVisibleLayer0Meshes(ctrl.root)).toBe(homeAfterAwayMeshes);
    // Baseboard merged geometry itself never grew
    expect(getBaseboardMergedVerts(bbGroup)).toBe(bbMergedVerts);

    ctrl.dispose();
  });

  it('rebuilds Uber PBR static batches on night->sunny theme switches so AC soffit, arch channels, and curtain tracks update colors', () => {
    const compiled110 = compileDemo('reference_residence_110');
    const homeState = deriveSmartHomeState(compiled110);
    // Cut only 1 exterior wall so >= 2 curtain rods remain visible and curtainRodStaticBatch is also exercised
    const cutOneWall = new Set(
      compiled110.spec.walls.filter((w) => w.type === 'exterior').slice(0, 1).map((w) => w.id)
    );

    const ctrl = createSmartEffectsController(compiled110, { qualityTier: 'balanced' });
    const sampleUnifiedPbrAvgLuma = (): number => {
      const batchRoot = ctrl.root.getObjectByName('fx_unified_render_batch');
      let sum = 0;
      let count = 0;
      batchRoot?.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh) || obj.name === 'fx_unified_atlas_additive' || obj.name === 'fx_unified_basic_additive' || obj.name === 'fx_unified_basic_normal') return;
        const col = obj.geometry.getAttribute('color');
        if (!col) return;
        for (let i = 0; i < col.count; i++) {
          sum += col.getX(i) * 0.2126 + col.getY(i) * 0.7152 + col.getZ(i) * 0.0722;
          count += 1;
        }
      });
      return count > 0 ? sum / count : 0;
    };

    const getBatchGroupIds = (parentName: string): number[] => {
      const parent = ctrl.root.getObjectByName(parentName);
      if (!parent) return [];
      return parent.children.filter((c) => c.name === 'settled_static_batch').map((c) => c.id);
    };

    // Settle in night cutaway mode
    ctrl.update(homeState, 0.016, 0.1, 'night', cutOneWall, undefined, false);
    ctrl.update(homeState, 0.016, 0.2, 'night', cutOneWall, undefined, false);
    const nightLuma = sampleUnifiedPbrAvgLuma();
    const nightUnifiedIds = getBatchGroupIds('fx_unified_render_batch');
    const nightAcBatchIds = getBatchGroupIds('fx_ac_units');
    const nightArchBatchIds = getBatchGroupIds('fx_arch_strips');
    const nightCurtainBatchIds = getBatchGroupIds('fx_curtains');
    expect(nightLuma).toBeGreaterThan(0);
    expect(nightCurtainBatchIds.length).toBeGreaterThanOrEqual(2);

    // Switch to sunny daytime: AC soffit, arch channels, curtain rods, and unified PBR batch must all rebuild brighter
    ctrl.update(homeState, 0.016, 0.4, 'sunny', cutOneWall, undefined, false);
    const sunnyLuma = sampleUnifiedPbrAvgLuma();
    expect(getBatchGroupIds('fx_unified_render_batch')).not.toEqual(nightUnifiedIds);
    if (nightAcBatchIds.length > 0) expect(getBatchGroupIds('fx_ac_units')).not.toEqual(nightAcBatchIds);
    if (nightArchBatchIds.length > 0) expect(getBatchGroupIds('fx_arch_strips')).not.toEqual(nightArchBatchIds);
    expect(getBatchGroupIds('fx_curtains')).not.toEqual(nightCurtainBatchIds);
    expect(sunnyLuma).toBeGreaterThan(nightLuma + 0.05);

    // Switching back to night restores dark theme luminance cleanly
    ctrl.update(homeState, 0.016, 0.6, 'night', cutOneWall, undefined, false);
    const restoredNightLuma = sampleUnifiedPbrAvgLuma();
    expect(Math.abs(restoredNightLuma - nightLuma)).toBeLessThan(0.01);

    ctrl.dispose();
  });

  it('never disposes globally cached textures when WhiteModelMaterials disposes across mount/unmount cycles', () => {
    const m1 = createWhiteModelMaterials('night');
    const doorMat1 = m1.get('doorInterior') as THREE.MeshStandardMaterial;
    const doorGrain = doorMat1.map;
    expect(doorGrain).toBeTruthy();

    const grainDisposeSpy = doorGrain ? vi.spyOn(doorGrain, 'dispose') : null;
    const weaveTex = createCurtainWeaveTexture();
    const weaveDisposeSpy = weaveTex ? vi.spyOn(weaveTex, 'dispose') : null;

    // Trigger all material roles including floor presets
    for (const role of [
      'wall', 'floor', 'floorWood', 'floorWet', 'floorGarage', 'floorDeck', 'floorPorch',
      'sofaFabric', 'rugFabric', 'stoneCounter',
    ] as const) {
      m1.get(role);
    }

    m1.dispose();

    // Global cached door grain and curtain weave textures must remain untouched
    if (grainDisposeSpy) expect(grainDisposeSpy).not.toHaveBeenCalled();
    if (weaveDisposeSpy) expect(weaveDisposeSpy).not.toHaveBeenCalled();

    // Subsequent WhiteModelMaterials instance still receives intact cached texture
    const m2 = createWhiteModelMaterials('sunny');
    const doorMat2 = m2.get('doorInterior') as THREE.MeshStandardMaterial;
    expect(doorMat2.map).toBe(doorGrain);
    m2.dispose();
  });

  it('shares a single unit BoxGeometry across compact hit proxies and caches panelFace source canvases safely', () => {
    const compiled110 = compileDemo('reference_residence_110');
    const materials = createWhiteModelMaterials('night');
    const built = buildThreeFloorPlan(compiled110, materials, { glbOverrides: {}, mepGlbOverrides: {} });
    const poweredFx = createPoweredResidenceFxController(compiled110, built);

    const hitProxyMeshes: THREE.Mesh[] = [];
    poweredFx.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.name.startsWith('hit_proxy_')) hitProxyMeshes.push(obj);
    });
    expect(hitProxyMeshes.length).toBeGreaterThanOrEqual(4);
    const uniqueHitGeos = new Set(hitProxyMeshes.map((m) => m.geometry));
    expect(uniqueHitGeos.size).toBe(1);

    poweredFx.dispose();
    built.disposeDynamicMaterials();
    disposeObjectGeometries(built.root);
    materials.dispose();

    // Panel face canvas cache check (when document canvas 2d is available, or null cleanly in headless node)
    const t1 = panelFace(true);
    const t2 = panelFace(true);
    if (t1 && t2) {
      expect(t1).not.toBe(t2);
      expect(t1.image).toBe(t2.image);
      const t2DisposeSpy = vi.spyOn(t2, 'dispose');
      t1.dispose();
      expect(t2DisposeSpy).not.toHaveBeenCalled();
      t2.dispose();
    }
    const s1 = standbyFace('thermostat', 1.0);
    const s2 = standbyFace('thermostat', 1.0);
    if (s1 && s2) {
      expect(s1).not.toBe(s2);
      expect(s1.image).toBe(s2.image);
      s1.dispose();
      s2.dispose();
    }
  });

  it('updates Cycles room light mask reactively on SmartHomeState change and avoids stale state after dispose', () => {
    const compiled110 = compileDemo('reference_residence_110');
    const { uniforms, disposeFallbacks } = createCyclesLightmapSharedUniforms();
    const ctrl = createCyclesLightmapController(compiled110, uniforms, {
      textureLoader: () => Promise.reject(new Error('offline unit test')),
    });

    const homeState = deriveSmartHomeState(compiled110);
    // Steady-state repeated frames with same smartState reference stay clean
    ctrl.update({ dtSec: 0.016, indoorWarmBalance: 1, theme: 'night', smartState: homeState });
    ctrl.update({ dtSec: 0.016, indoorWarmBalance: 1, theme: 'night', smartState: homeState });
    const maskData = uniforms.uRoomLightMask.value.image.data as Uint8Array;
    let maxLitByte = 0;
    for (let i = 0; i < maskData.length; i += 4) {
      if (maskData[i + 2] === 255 && maskData[i] > maxLitByte) maxLitByte = maskData[i];
    }
    expect(maxLitByte).toBeGreaterThan(100);

    // Switching to away scene drops indoor room light mask power toward 0
    const awayState = applySmartScene(homeState, 'away', compiled110);
    for (let step = 0; step < 60; step++) {
      ctrl.update({ dtSec: 0.05, indoorWarmBalance: 1, theme: 'night', smartState: awayState });
    }
    let maxAwayByte = 0;
    for (let i = 0; i < maskData.length; i += 4) {
      if (maskData[i + 2] === 255 && maskData[i] > maxAwayByte) maxAwayByte = maskData[i];
    }
    expect(maxAwayByte).toBeLessThan(8);

    ctrl.dispose();
    disposeFallbacks();
  });

  it('skips forced DOM HUD layout readbacks during active orbit dragging unless viewport dimensions change', () => {
    const compiled110 = compileDemo('reference_residence_110');
    const smartState = deriveSmartHomeState(compiled110);
    const camera = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 100);
    camera.position.set(10, 12, 14);
    camera.lookAt(5, 0, 5);
    camera.updateMatrixWorld(true);

    const querySelector = vi.fn(() => null);
    const origDocument = globalThis.document;
    const origPerfNow = performance.now.bind(performance);
    let fakeNow = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => fakeNow);

    const mockSvg = { innerHTML: '', appendChild: vi.fn() } as unknown as SVGSVGElement;
    const mockLabelRoot = { style: { display: '', opacity: '' }, appendChild: vi.fn() } as unknown as HTMLDivElement;

    const makeMockEl = () => {
      const children: Array<Record<string, unknown>> = [];
      return {
        className: '',
        dataset: {} as Record<string, string>,
        style: {} as Record<string, string>,
        children,
        textContent: '',
        type: '',
        classList: { toggle: vi.fn(), add: vi.fn(), remove: vi.fn() },
        append: vi.fn((...nodes: Array<Record<string, unknown>>) => { children.push(...nodes); }),
        setAttribute: vi.fn(),
        remove: vi.fn(),
      };
    };

    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: {
        querySelector,
        createElement: () => makeMockEl(),
        createElementNS: () => ({ setAttribute: vi.fn(), remove: vi.fn() }),
      },
    });

    try {
      const overlay = createAnnotationsOverlayController();
      const target = new THREE.Vector3(5, 0, 5);

      // Initial call measures HUD insets once
      overlay.update({
        svg: mockSvg, labelRoot: mockLabelRoot, camera, target, compiled: compiled110, smartState,
        built: null, morph: null, viewportW: 1440, viewportH: 900, showAnnotations: true,
        mepHighlight: false, selectedItemId: null, isHeroScrub: false, isOrbitDragging: false,
      });
      const initialQueries = querySelector.mock.calls.length;
      expect(initialQueries).toBeGreaterThan(0);

      // Advance > 1000ms while actively orbit-dragging -> MUST NOT re-query DOM layout!
      fakeNow = 2500;
      camera.position.set(11, 12, 13);
      camera.updateMatrixWorld(true);
      overlay.update({
        svg: mockSvg, labelRoot: mockLabelRoot, camera, target, compiled: compiled110, smartState,
        built: null, morph: null, viewportW: 1440, viewportH: 900, showAnnotations: true,
        mepHighlight: false, selectedItemId: null, isHeroScrub: false, isOrbitDragging: true,
      });
      expect(querySelector.mock.calls.length).toBe(initialQueries);

      // Viewport resize during orbit-dragging MUST still re-measure
      fakeNow = 2600;
      overlay.update({
        svg: mockSvg, labelRoot: mockLabelRoot, camera, target, compiled: compiled110, smartState,
        built: null, morph: null, viewportW: 1280, viewportH: 720, showAnnotations: true,
        mepHighlight: false, selectedItemId: null, isHeroScrub: false, isOrbitDragging: true,
      });
      expect(querySelector.mock.calls.length).toBeGreaterThan(initialQueries);

      overlay.clear();
    } finally {
      Object.defineProperty(globalThis, 'document', { configurable: true, value: origDocument });
      void origPerfNow;
    }
  });

  it('detaches smart_camera fallback removed listener after firing once', () => {
    const camAsset = getAssetDefinition('smart_camera');
    expect(camAsset).toBeDefined();
    const materials = createWhiteModelMaterials('night');
    const host = new THREE.Group();
    const fallback = camAsset!.build({ size: camAsset!.defaultSize, materials, showEdges: false });
    const removeListenerSpy = vi.spyOn(fallback, 'removeEventListener');

    host.add(fallback);
    host.remove(fallback);

    expect(removeListenerSpy).toHaveBeenCalledWith('removed', expect.any(Function));
    disposeObjectGeometries(fallback);
    materials.dispose();
  });
});
