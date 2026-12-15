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
  litSmartState: SmartHomeState;
  darkSmartState: SmartHomeState | null;
  theme: StudioTheme;
  cutWallIds: Set<string>;
  solarBeamCtx: SolarBeamContext;
  showWifiCoverage: boolean;
  /** Current hold-dark state (2D or early morph p < 0.72) */
  holdDarkNow: boolean;
  /** Whether the scene is currently hidden/shrunk in Hero 2D pose (p < 0.18) */
  restoreHero2dPose: boolean;
  /** Final 3D translucent mode (true on home hero / translucent glass walls) */
  targetTranslucentMode: boolean;
  /** Current blended translucent factor (0 in early Hero 2D, 1 in settled translucent 3D) */
  curTranslucentFactor: number;
  /** Whether embedHero uses continuous blend */
  isHeroBlend: boolean;
}

export interface PrewarmMorphSceneResult {
  compileMs: number;
  prewarmedSettledBatch: boolean;
  prewarmedTextures: number;
}

/**
 * Pure policy helper: Hero continuous 2D->3D scrub morph should use the same
 * throttled shadow-map cadence as standalone morph (140ms) instead of 50ms (20Hz),
 * preventing ~60 full 2048² shadow bakes during a 3.5s transition.
 */
export function isAnyTransitionMorphActive(
  standaloneMorphActive: boolean,
  heroMorphChanging: boolean
): boolean {
  return standaloneMorphActive || heroMorphChanging;
}

interface SavedVisibilityEntry {
  obj: THREE.Object3D;
  visible: boolean;
}

function showTemporarily(
  saved: SavedVisibilityEntry[],
  obj: THREE.Object3D | null | undefined
): void {
  if (!obj) return;
  saved.push({ obj, visible: obj.visible });
  obj.visible = true;
}

/**
 * Off-critical-path 2D↔3D transition prewarmer (Issue #665):
 * Runs while the loading curtain is up (Hero) or on initial boot (Standalone) to eliminate:
 * 1) Mid-transition `gl.compileShader` freezes when hidden subtrees (`smartEffects`,
 *    `poweredResidenceFx`, `carHomeFx`, `pedestal`, `studioBackdrop`, 2D blueprint sheets)
 *    first flip `visible = true` or when translucent walls flip `transparent: false -> true`;
 * 2) End-of-transition 67–83ms freeze when `settledBatchGroup` synchronously merges
 *    350K–475K triangles on the first frame `p >= 0.985`;
 * 3) First `3D -> 2D` 125ms long task from lazy 4096×4096 blueprint CanvasTexture upload.
 */
export function prewarmMorphScene(input: PrewarmMorphSceneInput): PrewarmMorphSceneResult {
  const {
    renderer,
    scene,
    camera,
    built,
    blueprintMorph,
    materials,
    pedestal,
    studioBackdrop,
    smartFx,
    poweredResidenceFx,
    carHomeFx,
    weatherFx,
    litSmartState,
    darkSmartState,
    theme,
    cutWallIds,
    solarBeamCtx,
    showWifiCoverage,
    holdDarkNow,
    restoreHero2dPose,
    targetTranslucentMode,
    curTranslucentFactor,
    isHeroBlend,
  } = input;

  const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
  const savedVis: SavedVisibilityEntry[] = [];
  let prewarmedSettledBatch = false;
  let prewarmedTextures = 0;

  // Save current item scales/visibility when Hero starts in hidden/shrunk 2D pose
  const savedItemScales: Array<{ group: THREE.Object3D; sx: number; sy: number; sz: number; py: number }> = [];
  const savedOpeningScales: Array<{ group: THREE.Object3D; sx: number; sy: number; sz: number }> = [];
  const floorGroup = built?.architecture.group.getObjectByName('room_floors') ?? null;
  const wallsGroup = built?.architecture.group.getObjectByName('walls_group') ?? null;

  try {
    // 1. Upload active 2D blueprint 4K CanvasTexture + mipmaps to GPU immediately
    if (blueprintMorph?.prewarmTextures) {
      prewarmedTextures = blueprintMorph.prewarmTextures(renderer, theme);
    }

    // 2. Ensure built floorplan is in settled 3D rest pose & settled material state so
    //    `prewarmSettledBatch()` bakes exact settled-3D world matrices and material partitions!
    if (built) {
      if (restoreHero2dPose) {
        if (floorGroup) {
          showTemporarily(savedVis, floorGroup);
          floorGroup.scale.set(1, 1, 1);
        }
        if (wallsGroup) {
          showTemporarily(savedVis, wallsGroup);
        }
        for (const wh of built.architecture.wallHandles) {
          wh.fullGroup.scale.set(1, 1, 1);
          wh.cutGroup.scale.set(1, 1, 1);
          for (const rootGrp of [wh.fullGroup, wh.cutGroup]) {
            for (const child of rootGrp.children) {
              if (child.userData?.openingsGroup === true) {
                showTemporarily(savedVis, child);
                savedOpeningScales.push({ group: child, sx: child.scale.x, sy: child.scale.y, sz: child.scale.z });
                child.scale.set(1, 1, 1);
              }
            }
          }
        }
        for (const { group, resolved } of built.itemGroups.values()) {
          savedItemScales.push({
            group,
            sx: group.scale.x,
            sy: group.scale.y,
            sz: group.scale.z,
            py: group.position.y,
          });
          group.scale.set(1, 1, 1);
          group.position.y = resolved.elevationMm / 1000;
        }
        built.architecturalPolish.setMorphState(1, 1);
      }

      if (materials && isHeroBlend && targetTranslucentMode && curTranslucentFactor < 0.99) {
        materials.setTranslucentBlend?.(1);
      }

      if (built.prewarmSettledBatch) {
        built.prewarmSettledBatch();
        prewarmedSettledBatch = true;
      }
    }

    // 3. Initialize smartEffects in its REAL lit configuration (with real PointLight count)
    //    so every PBR material compiles against the exact runtime NUM_POINT_LIGHTS!
    if (smartFx) {
      showTemporarily(savedVis, smartFx.root);
      smartFx.update(
        litSmartState,
        0,
        0,
        theme,
        cutWallIds,
        solarBeamCtx,
        showWifiCoverage,
        undefined,
        { holdDark: false }
      );
    }

    // 4. Temporarily reveal every hidden subtree (including unbatched source meshes on Layer 0)
    //    and execute real warmup render passes so ANGLE/Metal creates every MTLRenderPipelineState
    //    (main pass + shadow depth pass + unbatched + settledBatch + translucent + 2D blueprint)
    //    off the transition critical path (#665).
    const wasSettledActive = Boolean(built?.getSettledBatchStats?.().active);
    if (wasSettledActive) {
      built?.setSettledBatchEnabled?.(false);
    }

    showTemporarily(savedVis, built?.root);
    showTemporarily(savedVis, pedestal?.root);
    showTemporarily(savedVis, studioBackdrop?.root);
    showTemporarily(savedVis, blueprintMorph?.root);
    if (blueprintMorph?.getSheetMeshes) {
      for (const sheet of blueprintMorph.getSheetMeshes()) {
        showTemporarily(savedVis, sheet);
      }
    }
    showTemporarily(savedVis, poweredResidenceFx?.root);
    showTemporarily(savedVis, carHomeFx?.root);
    showTemporarily(savedVis, weatherFx?.root);

    const prevShadowNeedsUpdate = renderer.shadowMap.needsUpdate;
    const renderWarmup = (bakeShadow: boolean) => {
      try {
        renderer.compile(scene, camera);
        renderer.shadowMap.needsUpdate = bakeShadow;
        renderer.render(scene, camera);
      } catch {
        /* headless WebGL mock */
      }
    };

    // Pass 1: Unbatched meshes + smartFx + 2D sheet + shadow depth PSOs (settled translucent state)
    renderWarmup(true);

    // Pass 2: Settled batch Uber PBR PSOs (if prewarmed)
    const settledGrp = built?.getSettledBatchGroup?.();
    if (settledGrp) {
      const prevSettledVis = settledGrp.visible;
      settledGrp.visible = true;
      renderWarmup(false);
      settledGrp.visible = prevSettledVis;
    }

    // Pass 3: If Hero starts opaque (curTranslucentFactor < 0.5) and blends to translucent at p=0.24,
    // warm opaque rising-wall + shadow depth PSOs now so p=0.17..0.38 has zero Metal PSO stalls!
    if (materials && isHeroBlend && targetTranslucentMode && curTranslucentFactor < 0.5) {
      materials.setTranslucentBlend?.(curTranslucentFactor);
      renderWarmup(true);
    }
    renderer.shadowMap.needsUpdate = prevShadowNeedsUpdate;

    if (wasSettledActive) {
      built?.setSettledBatchEnabled?.(true);
    }
  } finally {
    // Restore translucent blend factor if modified
    if (materials && isHeroBlend) {
      materials.setTranslucentBlend?.(curTranslucentFactor);
    }

    // Restore exact visibility in reverse order
    for (let i = savedVis.length - 1; i >= 0; i--) {
      savedVis[i].obj.visible = savedVis[i].visible;
    }

    // Restore Hero 2D pose if we were hidden/shrunk for 2D start
    if (built && restoreHero2dPose) {
      for (const rec of savedOpeningScales) {
        rec.group.scale.set(rec.sx, rec.sy, rec.sz);
      }
      for (const rec of savedItemScales) {
        rec.group.scale.set(rec.sx, rec.sy, rec.sz);
        rec.group.position.y = rec.py;
      }
      built.architecturalPolish.setMorphState(0, 0);
    }

    // Keep smartFx.root visible (preserving PointLight pool!) while applying holdDark if needed
    if (smartFx) {
      smartFx.root.visible = true;
      if (holdDarkNow) {
        smartFx.update(
          darkSmartState ?? litSmartState,
          0,
          0,
          theme,
          cutWallIds,
          solarBeamCtx,
          showWifiCoverage,
          undefined,
          { holdDark: true }
        );
      }
    }

    // Repaint the clean restored scene into the backbuffer within the same synchronous turn
    // so the browser compositor never presents any temporary warmup frame.
    try {
      renderer.shadowMap.needsUpdate = false;
      renderer.render(scene, camera);
    } catch {
      /* headless WebGL mock */
    }
  }

  const compileMs = Number(((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0).toFixed(1));
  return { compileMs, prewarmedSettledBatch, prewarmedTextures };
}
