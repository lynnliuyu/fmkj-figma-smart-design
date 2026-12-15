import * as THREE from 'three';
import type { BuiltThreeFloorPlan } from '../core/sceneCompiler';
import type { CompiledFloorPlan, StudioTheme, WhiteModelMaterials } from '../core/types';
import type { BlueprintMorphController } from '../smart/blueprintMorph3D';
import type { SandboxPedestalController, StudioBackdropController } from '../smart/sandboxPedestal3D';
import type { SmartEffectsController, SolarBeamContext } from '../smart/smartEffects3D';
import type { SmartHomeState } from '../smart/smartHomeTypes';

export interface PrewarmMorphSceneInput {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  compiled: CompiledFloorPlan;
  built: BuiltThreeFloorPlan | null;
  blueprintMorph: BlueprintMorphController | null;
  materials: WhiteModelMaterials | null;
  pedestal: SandboxPedestalController | null;
  studioBackdrop: StudioBackdropController | null;
  smartFx: SmartEffectsController | null;
  poweredResidenceFx: { root: THREE.Object3D } | null;
  carHomeFx: { root: THREE.Object3D } | null;
  weatherFx: { root: THREE.Object3D } | null;
  firstPersonCeiling?: { root: THREE.Object3D } | null;
  luxuryStage?: { root: THREE.Object3D; firstPersonOnlyGroup?: THREE.Object3D } | null;
  litSmartState: SmartHomeState;
  darkSmartState: SmartHomeState | null;
  theme: StudioTheme;
  cutWallIds: Set<string>;
  solarBeamCtx: SolarBeamContext;
  showWifiCoverage: boolean;
  holdDarkNow: boolean;
  restoreHero2dPose: boolean;
  targetTranslucentMode: boolean;
  curTranslucentFactor: number;
  isHeroBlend: boolean;
}

export interface PrewarmMorphSceneResult { compileMs: number; prewarmedSettledBatch: boolean; prewarmedTextures: number; }

export const isAnyTransitionMorphActive = (standaloneMorphActive: boolean, heroMorphChanging: boolean): boolean =>
  standaloneMorphActive || heroMorphChanging;

interface SavedVisibilityEntry { obj: THREE.Object3D; visible: boolean; }

function showTemporarily(saved: SavedVisibilityEntry[], obj: THREE.Object3D | null | undefined): void {
  if (!obj) return;
  saved.push({ obj, visible: obj.visible });
  obj.visible = true;
}

export function prewarmMorphScene(input: PrewarmMorphSceneInput): PrewarmMorphSceneResult {
  const {
    renderer, scene, camera, built, blueprintMorph, materials, pedestal, studioBackdrop, smartFx,
    poweredResidenceFx, carHomeFx, weatherFx, firstPersonCeiling, luxuryStage, litSmartState, darkSmartState,
    theme, cutWallIds, solarBeamCtx, showWifiCoverage, holdDarkNow, restoreHero2dPose, targetTranslucentMode,
    curTranslucentFactor, isHeroBlend,
  } = input;

  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const savedVis: SavedVisibilityEntry[] = [];
  let prewarmedSettledBatch = false;
  let prewarmedTextures = 0;

  const savedItemScales: Array<{ group: THREE.Object3D; sx: number; sy: number; sz: number; py: number }> = [];
  const savedOpeningScales: Array<{ group: THREE.Object3D; sx: number; sy: number; sz: number }> = [];
  const floorGroup = built?.architecture.group.getObjectByName('room_floors') ?? null;
  const wallsGroup = built?.architecture.group.getObjectByName('walls_group') ?? null;

  try {
    if ((isHeroBlend || holdDarkNow) && blueprintMorph?.prewarmTextures) {
      prewarmedTextures = blueprintMorph.prewarmTextures(renderer, theme);
    }

    if (built) {
      if (restoreHero2dPose) {
        if (floorGroup) { showTemporarily(savedVis, floorGroup); floorGroup.scale.set(1, 1, 1); floorGroup.updateMatrix(); }
        if (wallsGroup) showTemporarily(savedVis, wallsGroup);
        for (const wh of built.architecture.wallHandles) {
          wh.fullGroup.scale.set(1, 1, 1); wh.fullGroup.updateMatrix();
          wh.cutGroup.scale.set(1, 1, 1); wh.cutGroup.updateMatrix();
          for (const rootGrp of [wh.fullGroup, wh.cutGroup]) {
            for (const child of rootGrp.children) {
              if (child.userData?.openingsGroup === true) {
                showTemporarily(savedVis, child);
                savedOpeningScales.push({ group: child, sx: child.scale.x, sy: child.scale.y, sz: child.scale.z });
                child.scale.set(1, 1, 1); child.updateMatrix();
              }
            }
          }
        }
        for (const { group, resolved } of built.itemGroups.values()) {
          savedItemScales.push({ group, sx: group.scale.x, sy: group.scale.y, sz: group.scale.z, py: group.position.y });
          group.scale.set(1, 1, 1);
          group.position.y = resolved.elevationMm / 1000;
          group.updateMatrix();
        }
        built.architecturalPolish.setMorphState(1, 1);
      }
      if (materials && isHeroBlend && targetTranslucentMode && curTranslucentFactor < 0.99) materials.setTranslucentBlend?.(1);
      if (built.prewarmSettledBatch) { built.prewarmSettledBatch(); prewarmedSettledBatch = true; }
    }

    if (smartFx) {
      showTemporarily(savedVis, smartFx.root);
      smartFx.update(litSmartState, 0, 0, theme, cutWallIds, solarBeamCtx, showWifiCoverage, undefined, { holdDark: false });
    }

    const needFullTransitionWarmup = isHeroBlend || holdDarkNow;
    const wasSettledActive = Boolean(built?.getSettledBatchStats?.().active);

    if (needFullTransitionWarmup && wasSettledActive) built?.setSettledBatchEnabled?.(false);
    for (const obj of [built?.root, pedestal?.root, studioBackdrop?.root, firstPersonCeiling?.root, luxuryStage?.root, luxuryStage?.firstPersonOnlyGroup]) {
      showTemporarily(savedVis, obj);
    }
    const hoverHighlight = scene.getObjectByName('scene_hover_highlight');
    if (hoverHighlight) hoverHighlight.traverse((o) => showTemporarily(savedVis, o));
    if (needFullTransitionWarmup) {
      for (const obj of [blueprintMorph?.root, poweredResidenceFx?.root, carHomeFx?.root, weatherFx?.root]) showTemporarily(savedVis, obj);
      if (blueprintMorph?.getSheetMeshes) for (const sheet of blueprintMorph.getSheetMeshes()) showTemporarily(savedVis, sheet);
    }

    const compileVisibleLayer0 = () => {
      const seenMats = new Set<THREE.Material>();
      const targets: THREE.Object3D[] = [];
      scene.traverseVisible((obj) => {
        if (!obj.layers.test(camera.layers)) return;
        const m = (obj as THREE.Mesh).material;
        if (!m) return;
        const list = Array.isArray(m) ? m : [m];
        let hasNew = false;
        for (let i = 0; i < list.length; i++) if (list[i] && !seenMats.has(list[i])) { seenMats.add(list[i]); hasNew = true; }
        if (hasNew) targets.push(obj);
      });
      for (let i = 0; i < targets.length; i++) {
        const obj = targets[i];
        if (obj.children.length === 0) renderer.compile(obj, camera, scene);
        else {
          const savedChildren = obj.children;
          obj.children = [];
          try { renderer.compile(obj, camera, scene); } finally { obj.children = savedChildren; }
        }
      }
    };

    const prevShadowNeedsUpdate = renderer.shadowMap.needsUpdate;
    const renderWarmup = (bakeShadow: boolean) => {
      try { compileVisibleLayer0(); renderer.shadowMap.needsUpdate = bakeShadow; renderer.render(scene, camera); } catch { /* headless */ }
    };

    if (needFullTransitionWarmup) {
      renderWarmup(true);
      const settledGrp = built?.getSettledBatchGroup?.();
      if (settledGrp) {
        const prevSettledVis = settledGrp.visible;
        settledGrp.visible = true;
        renderWarmup(false);
        settledGrp.visible = prevSettledVis;
      }
      if (materials && isHeroBlend && targetTranslucentMode && curTranslucentFactor < 0.5) {
        materials.setTranslucentBlend?.(curTranslucentFactor);
        renderWarmup(true);
      }
    } else {
      if (!wasSettledActive) built?.setSettledBatchEnabled?.(true);
      renderWarmup(true);
    }
    renderer.shadowMap.needsUpdate = prevShadowNeedsUpdate;
    if (needFullTransitionWarmup && wasSettledActive) built?.setSettledBatchEnabled?.(true);
  } finally {
    if (materials && isHeroBlend) materials.setTranslucentBlend?.(curTranslucentFactor);
    for (let i = savedVis.length - 1; i >= 0; i--) savedVis[i].obj.visible = savedVis[i].visible;
    if (built && restoreHero2dPose) {
      for (const rec of savedOpeningScales) { rec.group.scale.set(rec.sx, rec.sy, rec.sz); rec.group.updateMatrix(); }
      for (const rec of savedItemScales) { rec.group.scale.set(rec.sx, rec.sy, rec.sz); rec.group.position.y = rec.py; rec.group.updateMatrix(); }
      built.architecturalPolish.setMorphState(0, 0);
    }
    if (smartFx) {
      smartFx.root.visible = true;
      if (holdDarkNow) smartFx.update(darkSmartState ?? litSmartState, 0, 0, theme, cutWallIds, solarBeamCtx, showWifiCoverage, undefined, { holdDark: true });
    }
    try { renderer.shadowMap.needsUpdate = false; renderer.render(scene, camera); } catch { /* headless */ }
  }

  const compileMs = Number(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0).toFixed(1));
  return { compileMs, prewarmedSettledBatch, prewarmedTextures };
}
