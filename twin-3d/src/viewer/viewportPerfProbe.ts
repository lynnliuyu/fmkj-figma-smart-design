import * as THREE from 'three';
import type { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { PoweredResidenceFxController } from '../assets/poweredEffects';
import { getLoadedGlbCount } from '../core/glbAdapter';
import type { BuiltThreeFloorPlan } from '../core/sceneCompiler';
import type { CinemaCameraPresetId, CompiledFloorPlan } from '../core/types';
import type { BlueprintMorphController } from '../smart/blueprintMorph3D';
import type { SandboxPedestalController } from '../smart/sandboxPedestal3D';
import type { SmartEffectsController, SmartInteractiveKind } from '../smart/smartEffects3D';
import type { WeatherSystemController } from '../smart/weatherSystem3D';
import { summarizeMorphFrameDeltas } from './client3dBootPolicy';
import { collectHeroSilhouettePoints, projectPointToViewport } from './viewportHeroFraming';
import type { ResolvedQualityConfig } from './viewportPerfPolicy';

export interface PerfProbeRuntimeDeps {
  renderer: THREE.WebGLRenderer;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  keyLight: THREE.DirectionalLight;
  getViewportSize: () => { width: number; height: number };
  getCompiled: () => CompiledFloorPlan;
  getStandby: () => boolean;
  getBuilt: () => BuiltThreeFloorPlan | null;
  getSmartEffects: () => SmartEffectsController | null;
  getPoweredResidenceFx: () => PoweredResidenceFxController | null;
  getPedestal: () => SandboxPedestalController | null;
  getWeather: () => WeatherSystemController | null;
  getMorph: () => BlueprintMorphController | null;
  getQualityCfg: () => ResolvedQualityConfig;
  getCounters: () => {
    pausedByViewport: boolean;
    rafRunning: boolean;
    rafTickCount: number;
    renderedFrames: number;
    shadowBakes: number;
    dprResizeCount: number;
    lastFrameShadowPasses: number;
    ewmaRenderMs: number;
    breathingActive: boolean;
    breathingYielded: boolean;
    directorCameraLocked: boolean;
    activeCinemaPreset: CinemaCameraPresetId | 'overview';
    isSoftwareRenderer: boolean;
    precompileMs: number | null;
    precompileCount: number;
    precompileCountDuringMorph: number;
    warmingUp: boolean;
    sceneBuildCount: number;
    builtPlanIds: string[];
    tailGlbDeferredCount: number;
    tailGlbQueueLength: number;
    morphFrameDeltas: number[];
    camAnimActive: boolean;
    heroUserOrbit: boolean;
  };
}

export function createViewportPerfProbe(deps: PerfProbeRuntimeDeps) {
  const { renderer, camera, controls, keyLight } = deps;

  const snapshot = () => {
    const c = deps.getCounters();
    const built = deps.getBuilt();
    const morph = deps.getMorph();
    const settled = built?.getSettledBatchStats?.();
    return {
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      programs: renderer.info.programs?.length ?? 0,
      loadedGlbCount: Math.max(built?.getLoadedGlbCount() ?? 0, getLoadedGlbCount()),
      pausedByViewport: c.pausedByViewport,
      rafRunning: c.rafRunning,
      rafTickCount: c.rafTickCount,
      breathingActive: c.breathingActive,
      breathingYielded: c.breathingYielded,
      directorCameraLocked: c.directorCameraLocked,
      controlsEnabled: controls.enabled,
      activeCinemaPreset: c.activeCinemaPreset,
      dpr: Number(renderer.getPixelRatio().toFixed(2)),
      configuredMaxDpr: deps.getQualityCfg().maxDpr,
      configuredIdleFps: deps.getQualityCfg().idleFps,
      shadowMapSize: keyLight.shadow.mapSize.x,
      shadowMapType:
        renderer.shadowMap.type === THREE.PCFSoftShadowMap ? 'PCFSoftShadowMap' : 'PCFShadowMap',
      isSoftwareRenderer: c.isSoftwareRenderer,
      precompileMs: c.precompileMs,
      precompileCount: c.precompileCount,
      precompileCountDuringMorph: c.precompileCountDuringMorph,
      standby: deps.getStandby(),
      warmingUp: c.warmingUp,
      sceneBuildCount: c.sceneBuildCount,
      builtPlanIds: [...c.builtPlanIds],
      tailGlbDeferredCount: c.tailGlbDeferredCount,
      tailGlbQueueLength: c.tailGlbQueueLength,
      morphActive: Boolean(morph?.isActive()),
      morphProgress: Number((morph?.getStatus().progress ?? 1).toFixed(3)),
      morphFrameStats: summarizeMorphFrameDeltas(c.morphFrameDeltas),
      canvasWidth: renderer.domElement.width,
      canvasHeight: renderer.domElement.height,
      renderedFrames: c.renderedFrames,
      shadowBakes: c.shadowBakes,
      shadowPassesPerFrame: c.lastFrameShadowPasses,
      ewmaRenderMs: Number(c.ewmaRenderMs.toFixed(1)),
      cameraGeoRebuilds: deps.getSmartEffects()?.getCameraGeoRebuildCount?.() ?? 0,
      dprResizeCount: c.dprResizeCount,
      settledBatchActive: settled?.active ?? false,
      settledBatchToggleCount: settled?.toggleCount ?? 0,
      cameraAzimuthDeg: Number(
        (
          (Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z) * 180) /
          Math.PI
        ).toFixed(1)
      ),
    };
  };

  return {
    snapshot,
    get triangles() { return renderer.info.render.triangles; },
    get drawCalls() { return renderer.info.render.calls; },
    get geometries() { return renderer.info.memory.geometries; },
    get textures() { return renderer.info.memory.textures; },
    get loadedGlbCount() { return Math.max(deps.getBuilt()?.getLoadedGlbCount() ?? 0, getLoadedGlbCount()); },
    get pausedByViewport() { return deps.getCounters().pausedByViewport; },
    get renderedFrames() { return deps.getCounters().renderedFrames; },
    get rafTickCount() { return deps.getCounters().rafTickCount; },
    get breathingActive() { return deps.getCounters().breathingActive; },
    get breathingYielded() { return deps.getCounters().breathingYielded; },
    get activeCinemaPreset() { return deps.getCounters().activeCinemaPreset; },
    getSceneBreakdown: () => {
      const countObj = (rootObj: THREE.Object3D | null | undefined) => {
        if (!rootObj) return { meshes: 0, tris: 0 };
        let meshes = 0, tris = 0;
        rootObj.traverse((o) => {
          if (!(o instanceof THREE.Mesh) || !o.visible || !o.layers.isEnabled(0)) return;
          for (let p = o.parent; p; p = p.parent) if (!p.visible) return;
          meshes += 1;
          const g = o.geometry, mult = o instanceof THREE.InstancedMesh ? o.count : 1;
          tris += ((g.index ? g.index.count : g.attributes.position?.count ?? 0) / 3) * mult;
        });
        return { meshes, tris: Math.round(tris) };
      };
      const built = deps.getBuilt();
      return {
        built: countObj(built?.root),
        architecture: countObj(built?.architecture.group),
        smartFx: countObj(deps.getSmartEffects()?.root),
        poweredResFx: countObj(deps.getPoweredResidenceFx()?.root),
        pedestal: countObj(deps.getPedestal()?.root),
        weather: countObj(deps.getWeather()?.root),
        morph: countObj(deps.getMorph()?.root),
      };
    },
    getPoweredFxSnapshot: () => deps.getPoweredResidenceFx()?.getSnapshot() ?? {},
    getInteractiveItemPoint: (itemId: string) => {
      const entry = deps.getBuilt()?.itemGroups.get(itemId);
      const { width: w, height: h } = deps.getViewportSize();
      if (!entry?.group.visible) return { itemId, visible: false, x: 0, y: 0, inViewport: false };
      camera.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(entry.group);
      return box.isEmpty()
        ? { itemId, visible: false, x: 0, y: 0, inViewport: false }
        : { itemId, visible: true, ...projectPointToViewport(box.getCenter(new THREE.Vector3()), camera, w || 1, h || 1) };
    },
    getSmartDevicePoint: (kind: SmartInteractiveKind, entityId: string) => {
      const built = deps.getBuilt(), smartFx = deps.getSmartEffects();
      const { width: w, height: h } = deps.getViewportSize();
      const opId = entityId.replace(/^(lock|contact|curtain|garage_door)_/, '');
      const pivot = built?.architecture.group.getObjectByName(`opening_pivot_${opId}`) ?? null;
      const obj =
        (kind === 'lock' || kind === 'contact' || kind === 'garage_door' ? pivot : null) ??
        smartFx?.getDeviceObject(kind, entityId) ??
        pivot;
      if (!obj?.visible) return { kind, entityId, visible: false, x: 0, y: 0, inViewport: false };
      camera.updateMatrixWorld(true);
      obj.updateMatrixWorld(true);
      const box = new THREE.Box3();
      obj.traverse((child) => { if (child instanceof THREE.Mesh && child.visible) box.expandByObject(child); });
      const center = box.isEmpty() ? obj.getWorldPosition(new THREE.Vector3()) : box.getCenter(new THREE.Vector3());
      return { kind, entityId, visible: true, ...projectPointToViewport(center, camera, w || 1, h || 1) };
    },
    getHeroBoundsScreenRect: () => {
      const { width: rawW, height: rawH } = deps.getViewportSize();
      const w = rawW || 1, h = rawH || 1;
      camera.updateMatrixWorld(true);
      const box = new THREE.Box3();
      const pedestalRoot = deps.getPedestal()?.root;
      const archGroup = deps.getBuilt()?.architecture.group;
      if (pedestalRoot) box.expandByObject(pedestalRoot);
      if (archGroup) box.expandByObject(archGroup);
      if (box.isEmpty()) return null;
      const xs = [box.min.x, box.max.x], ys = [box.min.y, box.max.y], zs = [box.min.z, box.max.z];
      const corners = xs.flatMap((x) => ys.flatMap((y) => zs.map((z) => new THREE.Vector3(x, y, z))));
      const exactPts = collectHeroSilhouettePoints(deps.getCompiled()).map(([x, y, z]) => new THREE.Vector3(x, y, z));
      const projectList = (pts: THREE.Vector3[]) => {
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (const pt of pts) {
          const p = pt.clone().project(camera);
          const sx = (p.x * 0.5 + 0.5) * w, sy = (1 - (p.y * 0.5 + 0.5)) * h;
          if (sx < minX) minX = sx; if (sx > maxX) maxX = sx;
          if (sy < minY) minY = sy; if (sy > maxY) maxY = sy;
        }
        const r1 = (v: number) => Number(v.toFixed(1));
        return { minX: r1(minX), maxX: r1(maxX), minY: r1(minY), maxY: r1(maxY), centerX: r1((minX + maxX) * 0.5), centerY: r1((minY + maxY) * 0.5) };
      };
      const r3 = (v: THREE.Vector3) => [Number(v.x.toFixed(3)), Number(v.y.toFixed(3)), Number(v.z.toFixed(3))];
      const c = deps.getCounters();
      return {
        viewport: { width: w, height: h },
        silhouette: projectList(exactPts),
        box3: projectList(corners),
        camera: { pos: r3(camera.position), target: r3(controls.target), fov: Number(camera.fov.toFixed(2)), animActive: c.camAnimActive, userOrbit: c.heroUserOrbit },
      };
    },
  };
}
