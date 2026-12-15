import * as THREE from 'three';
import { clamp, mm, smoothstep } from '../core/geometryUtils';
import { classifyAssetMaterialGroup, type BuiltThreeFloorPlan } from '../core/sceneCompiler';
import type { CompiledFloorPlan, StudioTheme } from '../core/types';
import {
  PLAN_TEXTURE_LOD_BIAS, createArchitecturalPlanTexture, resolvePlanMarginMm,
  resolvePlanTextureSize, type PlanTextureSize,
} from './blueprintPlanTexture';
import {
  createLaserScanlineController, evaluateBlueprintSoftDissolve, evaluateStandaloneSheetFade,
  smootherstep, wallRise, type LaserScanlineState,
} from './laserScanline3D';

export type ViewDimensionMode = '2d' | '3d';
export type BlueprintMorphStageId =
  | 'plan_2d' | 'normalize_2d' | 'raise_walls' | 'raise_openings' | 'raise_furniture'
  | 'ignite_lighting' | 'ignite_devices' | 'blueprint' | 'extrude_walls'
  | 'assemble_interior' | 'ignite_smart' | 'fold_interior' | 'fold_walls' | 'complete';

export interface BlueprintMorphStatus {
  active: boolean; viewMode: ViewDimensionMode; direction: 'to_3d' | 'to_2d'; progress: number;
  stageId: BlueprintMorphStageId; stageIndex: 1 | 2 | 3 | 4; stageLabel: string;
  smartIgnition: number; annotationOpacity: number;
}

export interface BlueprintMorphController {
  root: THREE.Group;
  enter3D: (theme: StudioTheme, options?: { durationSec?: number; holdPlanSec?: number }) => void;
  exitTo2D: (theme: StudioTheme, fromCamPos: THREE.Vector3, fromTarget: THREE.Vector3, fromFov: number, options?: { durationSec?: number }) => void;
  start: (theme: StudioTheme, durationSec?: number) => void;
  skip: (built: BuiltThreeFloorPlan | null, targetMode?: ViewDimensionMode) => void;
  getPlanCameraPose: () => { pos: THREE.Vector3; target: THREE.Vector3; fov: number };
  isActive: () => boolean;
  getViewMode: () => ViewDimensionMode;
  getStatus: () => BlueprintMorphStatus;
  getLaserScanlineState: () => LaserScanlineState;
  prewarmTextures?: (renderer: THREE.WebGLRenderer, theme: StudioTheme) => number;
  getSheetMeshes?: () => THREE.Mesh[];
  update: (dt: number, theme: StudioTheme, built: BuiltThreeFloorPlan | null, camera: THREE.PerspectiveCamera | null, targetVec: THREE.Vector3 | null, finalCamPos: THREE.Vector3, finalTarget: THREE.Vector3, finalFov: number) => BlueprintMorphStatus;
  applyHeroProgress: (progress: number, theme: StudioTheme, built: BuiltThreeFloorPlan | null, camera: THREE.PerspectiveCamera | null, targetVec: THREE.Vector3 | null, finalCamPos: THREE.Vector3, finalTarget: THREE.Vector3, finalFov: number, options?: { aspect?: number; userOrbitOverride?: boolean; directorCameraLocked?: boolean; pedestalRoot?: THREE.Group | null }) => BlueprintMorphStatus;
  dispose: () => void;
}

interface ItemMorphEntry { itemId: string; baseY: number; tier: 0 | 1 | 2 | 3; wavePos: number; radialWavePos: number; staggerJitter: number; }
export interface FurniturePopInSample { visible: boolean; scaleXZ: number; scaleY: number; offsetY: number; }

const NO_RAYCAST = () => {};
const DEFAULT_ENTER_DURATION_SEC = 1.95, DEFAULT_EXIT_DURATION_SEC = 1.38, HERO_PLAN_LANDSCAPE_LIFT = 0.06;
const PLAN_UV_VERT = `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`;
const NORM_SHEET_FRAG = `uniform sampler2D uMap;uniform float uOpacity,uLodBias;varying vec2 vUv;
void main(){vec4 t=texture2D(uMap,vUv,uLodBias);float a=t.a*uOpacity;if(a<0.004)discard;gl_FragColor=vec4(t.rgb,a);
#include <colorspace_fragment>
}`;

export function computeHeroPlanCameraHeight(spanM: number, aspect: number, fovDeg = 24): number {
  const safeAspect = Math.max(0.38, aspect), isPortrait = safeAspect < 0.92;
  const base = spanM * (isPortrait ? 2.92 : 3.28);
  if (!isPortrait) return base;
  return Math.max(base, (spanM * 1.12) / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg * 0.5)) * safeAspect));
}

export function evaluateFurniturePopIn(localT: number, tier: 0 | 1 = 1): FurniturePopInSample {
  if (localT <= 0.001) return { visible: false, scaleXZ: 0.0001, scaleY: 0.0001, offsetY: 0 };
  if (localT >= 1) return { visible: true, scaleXZ: 1, scaleY: 1, offsetY: 0 };
  const t = clamp(localT, 0, 1), tf = tier === 0 ? 0.92 : 1.0;
  const uY = clamp((t - 0.16) / 0.84, 0, 1), uXZ = clamp((t - 0.22) / 0.78, 0, 1);
  const scaleY = Math.max(0.0001, 1 - Math.pow(1 - t, 5) + 0.45 * tf * Math.sin(uY * Math.PI * 2) * Math.exp(-2.25 * uY) * (1 - uY * uY));
  const scaleXZ = Math.max(0.0001, 1 - Math.pow(1 - t, 4.5) + 0.33 * tf * Math.sin(uXZ * Math.PI * 2) * Math.exp(-2.35 * uXZ) * (1 - uXZ * uXZ));
  const hopU = clamp(t / 0.78, 0, 1), subHopU = clamp((t - 0.74) / 0.24, 0, 1);
  const offsetY = Math.max(0, (Math.sin(Math.PI * hopU) * Math.pow(1 - hopU, 0.55) + Math.sin(Math.PI * subHopU) * 0.14) * (tier === 0 ? 0.095 : 0.125));
  return { visible: true, scaleXZ, scaleY, offsetY };
}

function computeDeterministicStagger(itemId: string, index: number, total: number): number {
  let hash = 2166136261;
  for (let i = 0; i < itemId.length; i++) hash = Math.imul(hash ^ itemId.charCodeAt(i), 16777619);
  return clamp((total > 1 ? index / (total - 1) : 0) * 0.55 + (((hash >>> 0) % 1000) / 1000) * 0.45, 0, 1);
}

const easeInOutCubic = (t: number) => { const x = clamp(t, 0, 1); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
const easeOutCubic = (t: number) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);

const _tmpStartOffset = new THREE.Vector3(), _tmpEndOffset = new THREE.Vector3(), _tmpTarget = new THREE.Vector3(), _tmpOffsetOut = new THREE.Vector3();
const _tmpSphA = new THREE.Spherical(), _tmpSphB = new THREE.Spherical(), _tmpSphCur = new THREE.Spherical();

function snapCameraPose(camera: THREE.PerspectiveCamera | null, targetVec: THREE.Vector3 | null, pos: THREE.Vector3, target: THREE.Vector3, fov: number) {
  if (!camera || !targetVec) return;
  camera.position.copy(pos); targetVec.copy(target); camera.lookAt(target);
  if (Math.abs(camera.fov - fov) > 0.05) { camera.fov = fov; camera.updateProjectionMatrix(); }
}

export function tweenCameraSpherical(
  camera: THREE.PerspectiveCamera, controlsTarget: THREE.Vector3,
  fromPos: THREE.Vector3, fromTarget: THREE.Vector3, fromFov: number,
  toPos: THREE.Vector3, toTarget: THREE.Vector3, toFov: number, t: number,
): void {
  const e = clamp(t, 0, 1);
  _tmpTarget.lerpVectors(fromTarget, toTarget, e);
  _tmpSphA.setFromVector3(_tmpStartOffset.subVectors(fromPos, fromTarget));
  _tmpSphB.setFromVector3(_tmpEndOffset.subVectors(toPos, toTarget));
  const dTheta = Math.atan2(Math.sin(_tmpSphB.theta - _tmpSphA.theta), Math.cos(_tmpSphB.theta - _tmpSphA.theta));
  _tmpSphCur.set(THREE.MathUtils.lerp(_tmpSphA.radius, _tmpSphB.radius, e), THREE.MathUtils.lerp(_tmpSphA.phi, _tmpSphB.phi, e), _tmpSphA.theta + dTheta * e);
  camera.position.copy(_tmpTarget).add(_tmpOffsetOut.setFromSpherical(_tmpSphCur));
  controlsTarget.copy(_tmpTarget); camera.lookAt(_tmpTarget);
  const nextFov = THREE.MathUtils.lerp(fromFov, toFov, e);
  if (Math.abs(camera.fov - nextFov) > 0.05) { camera.fov = nextFov; camera.updateProjectionMatrix(); }
}

export function createBlueprintMorphController(
  compiled: CompiledFloorPlan,
  options?: { paperStyle?: 'warm' | 'apple'; maxAnisotropy?: number; onPhotoLoaded?: () => void; planLeftOffsetRatio?: number; planTextureSize?: PlanTextureSize; lazyPlanTextures?: boolean },
): BlueprintMorphController {
  const paperStyle = options?.paperStyle ?? 'warm', isApple = paperStyle === 'apple';
  const lazyPlanTextures = Boolean(options?.lazyPlanTextures), maxAnisotropy = Math.max(1, Math.min(16, options?.maxAnisotropy ?? 16));
  const planTextureSize = options?.planTextureSize ?? resolvePlanTextureSize(), onPhotoLoaded = options?.onPhotoLoaded;
  const root = new THREE.Group(); root.name = 'fx_blueprint_morph'; root.visible = false;

  const trackedGeos: THREE.BufferGeometry[] = [], trackedMats: THREE.Material[] = [], trackedTexs: THREE.Texture[] = [];
  const tGeo = <T extends THREE.BufferGeometry>(g: T) => (trackedGeos.push(g), g);
  const tMat = <T extends THREE.Material>(m: T) => (trackedMats.push(m), m);

  const { boundsMm } = compiled, marginMm = resolvePlanMarginMm(paperStyle), backdrop2d = compiled.spec.meta.backdrop2d;
  let sheetW = mm(boundsMm.width + marginMm * 2), sheetD = mm(boundsMm.depth + marginMm * 2);
  let cxM = mm(boundsMm.centerX), czM = mm(boundsMm.centerY);
  let photoUvOffset: [number, number] = [0, 0], photoUvRepeat: [number, number] = [1, 1];

  if (backdrop2d && backdrop2d.sourceWidth > 0 && backdrop2d.sourceHeight > 0) {
    const { sourceWidth: imgW, sourceHeight: imgH } = backdrop2d;
    const cL = clamp(backdrop2d.cropPx?.left ?? 0, 0, imgW - 1), cR = clamp(backdrop2d.cropPx?.right ?? imgW, cL + 1, imgW);
    const cT = clamp(backdrop2d.cropPx?.top ?? 0, 0, imgH - 1), cB = clamp(backdrop2d.cropPx?.bottom ?? imgH, cT + 1, imgH);
    photoUvRepeat = [(cR - cL) / imgW, (cB - cT) / imgH];
    photoUvOffset = [cL / imgW, 1 - cB / imgH];
    const wbPx = backdrop2d.wallBoundsPx;
    if (wbPx && wbPx.east > wbPx.west && wbPx.south > wbPx.north) {
      const wbMm = backdrop2d.wallBoundsMm ?? boundsMm;
      const pxX = (wbPx.east - wbPx.west) / Math.max(500, wbMm.maxX - wbMm.minX);
      const pxY = (wbPx.south - wbPx.north) / Math.max(500, wbMm.maxY - wbMm.minY);
      const sMinX = wbMm.minX + (cL - wbPx.west) / pxX, sMaxX = wbMm.minX + (cR - wbPx.west) / pxX;
      const sMinY = wbMm.minY + (cT - wbPx.north) / pxY, sMaxY = wbMm.minY + (cB - wbPx.north) / pxY;
      sheetW = mm(sMaxX - sMinX); sheetD = mm(sMaxY - sMinY); cxM = mm((sMinX + sMaxX) * 0.5); czM = mm((sMinY + sMaxY) * 0.5);
    } else {
      const aspect = (cR - cL) / Math.max(1, cB - cT), bW = boundsMm.width + marginMm * 1.4, bD = boundsMm.depth + marginMm * 1.4;
      if (bW / bD > aspect) { sheetD = mm(bD); sheetW = mm(bD * aspect); } else { sheetW = mm(bW); sheetD = mm(bW / aspect); }
    }
  }

  const normSheetW = mm(boundsMm.width + marginMm * 2), normSheetD = mm(boundsMm.depth + marginMm * 2);
  const normCxM = mm(boundsMm.centerX), normCzM = mm(boundsMm.centerY);

  let disposed = false;
  const buildPlanTex = (isDarkTheme: boolean) => createArchitecturalPlanTexture(compiled, { isDarkTheme, marginMm, paperStyle, maxAnisotropy, textureSize: planTextureSize });
  let lightPlanTex: THREE.CanvasTexture | null = lazyPlanTextures || isApple ? null : buildPlanTex(false);
  if (lightPlanTex) trackedTexs.push(lightPlanTex);
  let darkPlanTex: THREE.CanvasTexture | null = lazyPlanTextures ? null : buildPlanTex(true);
  if (darkPlanTex) trackedTexs.push(darkPlanTex);
  const ensurePlanTex = (isDark: boolean): THREE.CanvasTexture | null => {
    if (isDark) { if (!darkPlanTex && !disposed) { darkPlanTex = buildPlanTex(true); if (darkPlanTex) trackedTexs.push(darkPlanTex); } return darkPlanTex; }
    if (!lightPlanTex && !disposed) { lightPlanTex = buildPlanTex(false); if (lightPlanTex) trackedTexs.push(lightPlanTex); }
    return lightPlanTex;
  };

  let photoPlanTex: THREE.Texture | null = null;
  const makeFlatPlane = (w: number, d: number) => tGeo(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2));

  const sheetMat = tMat(new THREE.MeshBasicMaterial({
    ...(darkPlanTex ? { map: darkPlanTex } : {}), color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5,
  }));
  if (!isApple && backdrop2d?.imageUrl && typeof window !== 'undefined' && typeof Image !== 'undefined') {
    const loader = new THREE.TextureLoader(); loader.setCrossOrigin('anonymous');
    loader.load(backdrop2d.imageUrl, (tex) => {
      if (disposed) { tex.dispose(); return; }
      tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping; tex.repeat.set(photoUvRepeat[0], photoUvRepeat[1]); tex.offset.set(photoUvOffset[0], photoUvOffset[1]); tex.needsUpdate = true;
      photoPlanTex = tex; trackedTexs.push(tex); sheetMat.map = tex; sheetMat.needsUpdate = true; onPhotoLoaded?.();
    });
  }

  const sheetMesh = new THREE.Mesh(makeFlatPlane(sheetW, sheetD), sheetMat);
  sheetMesh.position.set(cxM, 0.026, czM); sheetMesh.renderOrder = 8; sheetMesh.raycast = NO_RAYCAST; root.add(sheetMesh);

  const normSheetUniforms = { uMap: { value: lightPlanTex ?? darkPlanTex }, uOpacity: { value: 0 }, uDissolve: { value: 1 }, uMistStrength: { value: 0 }, uLodBias: { value: PLAN_TEXTURE_LOD_BIAS } };
  const normSheetMat = tMat(new THREE.ShaderMaterial({
    uniforms: normSheetUniforms, transparent: true, depthWrite: false, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6, vertexShader: PLAN_UV_VERT, fragmentShader: NORM_SHEET_FRAG,
  }));
  const normSheetMesh = new THREE.Mesh(makeFlatPlane(normSheetW, normSheetD), normSheetMat);
  normSheetMesh.position.set(normCxM, 0.031, normCzM); normSheetMesh.renderOrder = 9; normSheetMesh.visible = false; normSheetMesh.raycast = NO_RAYCAST; root.add(normSheetMesh);

  const depthMm = Math.max(1000, boundsMm.depth), widthMm = Math.max(1000, boundsMm.width);
  const maxRadiusMm = Math.max(1000, Math.hypot(widthMm * 0.5, depthMm * 0.5)), totalItems = compiled.resolvedItems.length;
  const itemEntries: ItemMorphEntry[] = compiled.resolvedItems.map((item, idx) => {
    const mg = classifyAssetMaterialGroup(item.asset);
    const isLight = item.asset.category === 'mep' && /light/.test(item.asset.id) && !/sensor|switch/.test(item.asset.id);
    const tier: 0 | 1 | 2 | 3 = isLight ? 3 : mg === 'device' || item.asset.category === 'mep' ? 2 : mg === 'cabinet' || item.asset.category === 'bathroom' ? 0 : 1;
    return {
      itemId: item.spec.id, baseY: mm(item.elevationMm), tier,
      wavePos: clamp((item.worldCenterMm.z - boundsMm.minY) / depthMm, 0, 1),
      radialWavePos: clamp(Math.hypot(item.worldCenterMm.x - boundsMm.centerX, item.worldCenterMm.z - boundsMm.centerY) / maxRadiusMm, 0, 1),
      staggerJitter: computeDeterministicStagger(item.spec.id, idx, totalItems),
    };
  });

  const wallWaveById = new Map<string, { isExterior: boolean; wave: number }>();
  let maxWallHeightMm = compiled.standards.architecture.ceilingHeight;
  for (const wall of compiled.spec.walls) {
    const nx = clamp(((wall.start[0] + wall.end[0]) * 0.5 - boundsMm.minX) / widthMm, 0, 1);
    const ny = clamp(((wall.start[1] + wall.end[1]) * 0.5 - boundsMm.minY) / depthMm, 0, 1);
    wallWaveById.set(wall.id, { isExterior: wall.type === 'exterior', wave: clamp(nx * 0.45 + ny * 0.55, 0, 1) });
    if (typeof wall.height === 'number' && wall.height > maxWallHeightMm) maxWallHeightMm = wall.height;
  }

  const laserScanline = createLaserScanlineController(boundsMm, Math.min(maxWallHeightMm, 2720));
  root.add(laserScanline.root);

  const spanM = Math.max(mm(boundsMm.width), mm(boundsMm.depth), 6), planFov = 24;
  const planTarget = new THREE.Vector3(cxM - spanM * (options?.planLeftOffsetRatio ?? 0), 0, czM + spanM * 0.005);
  const planCamPos = new THREE.Vector3(planTarget.x, spanM * 3.52, planTarget.z + spanM * 0.24);

  let active = false, viewMode: ViewDimensionMode = '3d', direction: 'to_3d' | 'to_2d' = 'to_3d';
  let elapsedSec = 0, holdPlanSec = 0, durationSec = DEFAULT_ENTER_DURATION_SEC, exitFromFov = 32;
  const exitFromCamPos = planCamPos.clone(), exitFromTarget = planTarget.clone();

  let cachedBuiltRef: BuiltThreeFloorPlan | null = null, cachedFloorGroup: THREE.Object3D | undefined, cachedWallsGroup: THREE.Object3D | undefined;
  let cachedOpeningEntries: Array<{ group: THREE.Object3D; wave: number }> = [];
  const getCachedArchGroups = (built: BuiltThreeFloorPlan) => {
    if (cachedBuiltRef !== built) {
      cachedBuiltRef = built;
      cachedFloorGroup = built.architecture.group.getObjectByName('room_floors');
      cachedWallsGroup = built.architecture.group.getObjectByName('walls_group');
      cachedOpeningEntries = [];
      for (const wh of built.architecture.wallHandles) {
        const wMeta = wallWaveById.get(wh.wallId) ?? { isExterior: false, wave: 0.5 };
        for (const rootGrp of [wh.fullGroup, wh.cutGroup]) for (const child of rootGrp.children) {
          if (child.userData?.openingsGroup === true) cachedOpeningEntries.push({ group: child, wave: wMeta.isExterior ? wMeta.wave * 0.55 : 0.45 + wMeta.wave * 0.55 });
        }
      }
    }
    return { floorGroup: cachedFloorGroup, wallsGroup: cachedWallsGroup, openingEntries: cachedOpeningEntries };
  };

  const setAllWallsScaleY = (built: BuiltThreeFloorPlan, y: number) => {
    for (const wh of built.architecture.wallHandles) {
      wh.fullGroup.scale.set(1, y, 1); wh.fullGroup.updateMatrix();
      wh.cutGroup.scale.set(1, y, 1); wh.cutGroup.updateMatrix();
    }
  };

  let lastSyncedTheme: StudioTheme | null = null, lastSyncedPhotoTex: THREE.Texture | null = null;
  const syncThemePalette = (theme: StudioTheme) => {
    if (theme === lastSyncedTheme && photoPlanTex === lastSyncedPhotoTex) return;
    lastSyncedTheme = theme; lastSyncedPhotoTex = photoPlanTex;
    const isDark = theme === 'night', desiredTex = ensurePlanTex(isDark);
    if (photoPlanTex && !isApple) {
      if (sheetMat.map !== photoPlanTex) { sheetMat.map = photoPlanTex; sheetMat.needsUpdate = true; }
      sheetMat.color.setHex(isDark ? 0xdcdad4 : theme === 'sunset' ? 0xf6efe6 : 0xffffff);
    } else {
      if (desiredTex && sheetMat.map !== desiredTex) { sheetMat.map = desiredTex; sheetMat.needsUpdate = true; }
      sheetMat.color.setHex(0xffffff);
    }
    if (desiredTex && normSheetUniforms.uMap.value !== desiredTex) normSheetUniforms.uMap.value = desiredTex;
  };

  const setStandaloneSheetAlpha = (alpha: number) => {
    const vis = alpha > 0.005;
    sheetMesh.visible = !isApple && vis; sheetMat.opacity = !isApple && vis ? alpha : 0;
    normSheetMesh.visible = isApple && vis; normSheetUniforms.uOpacity.value = isApple && vis ? alpha : 0;
    root.visible = sheetMesh.visible || normSheetMesh.visible;
  };

  const applyFlat2DPose = (built: BuiltThreeFloorPlan | null, isDark: boolean) => {
    if (built) {
      const { floorGroup, wallsGroup } = getCachedArchGroups(built);
      if (floorGroup) { floorGroup.visible = true; floorGroup.scale.set(1, 0.001, 1); floorGroup.updateMatrix(); }
      if (wallsGroup) wallsGroup.visible = true;
      setAllWallsScaleY(built, 0.001);
      for (const e of itemEntries) {
        const r = built.itemGroups.get(e.itemId);
        if (r) { r.group.scale.set(0.0001, 0.0001, 0.0001); r.group.position.y = e.baseY; r.group.updateMatrix(); }
      }
      built.architecturalPolish.setMorphState(0, 0);
    }
    laserScanline.hide(); normSheetUniforms.uDissolve.value = 1; normSheetUniforms.uMistStrength.value = 0;
    setStandaloneSheetAlpha(isApple ? 1 : isDark ? 0.98 : 0.97);
    root.visible = true;
  };

  const applyFull3DPose = (built: BuiltThreeFloorPlan | null) => {
    if (built) {
      const { floorGroup, wallsGroup, openingEntries } = getCachedArchGroups(built);
      if (floorGroup) { floorGroup.visible = true; floorGroup.scale.set(1, 1, 1); floorGroup.updateMatrix(); }
      if (wallsGroup) wallsGroup.visible = true;
      setAllWallsScaleY(built, 1);
      for (const oe of openingEntries) { oe.group.visible = true; oe.group.scale.set(1, 1, 1); oe.group.updateMatrix(); }
      for (const e of itemEntries) {
        const r = built.itemGroups.get(e.itemId);
        if (r) { r.group.scale.set(1, 1, 1); r.group.position.y = e.baseY; r.group.updateMatrix(); }
      }
      built.architecturalPolish.setMorphState(1, 1);
    }
    laserScanline.hide();
    root.visible = sheetMesh.visible = normSheetMesh.visible = false;
    sheetMat.opacity = normSheetUniforms.uOpacity.value = 0;
  };

  const makeStatus = (progress: number, isRunning: boolean, curMode: ViewDimensionMode, curDir: 'to_3d' | 'to_2d'): BlueprintMorphStatus => {
    const p = clamp(progress, 0, 1);
    if (!isRunning) {
      return curMode === '2d'
        ? { active: false, viewMode: '2d', direction: curDir, progress: 1, stageId: 'plan_2d', stageIndex: 1, stageLabel: '2D 建筑平面图', smartIgnition: 0, annotationOpacity: 0 }
        : { active: false, viewMode: '3d', direction: curDir, progress: 1, stageId: 'complete', stageIndex: 4, stageLabel: '3D 智控空间', smartIgnition: 1, annotationOpacity: 1 };
    }
    if (curDir === 'to_2d') {
      const f = p < 0.46;
      return { active: true, viewMode: '2d', direction: 'to_2d', progress: p, stageId: f ? 'fold_interior' : 'fold_walls', stageIndex: f ? 1 : 2, stageLabel: f ? '收拢软装与设备' : '回归 2D 建筑平面图', smartIgnition: f ? 1 - smoothstep(0, 0.22, p) : 0, annotationOpacity: 0 };
    }
    const [stageId, stageIndex, stageLabel, smartIgnition, annotationOpacity]: [BlueprintMorphStageId, 1 | 2 | 3 | 4, string, number, number] =
      p < 0.14 ? ['blueprint', 1, '对齐 2D 建筑平面图', 0, 0]
      : p < 0.5 ? ['extrude_walls', 2, '建筑墙体立面升起', 0, 0]
      : p < 0.8 ? ['assemble_interior', 3, '家居柜体生长就位', smoothstep(0.62, 0.94, p), 0]
      : ['ignite_smart', 4, '注入光影与全屋智控', smoothstep(0.62, 0.94, p), smoothstep(0.84, 0.99, p)];
    return { active: true, viewMode: '3d', direction: 'to_3d', progress: p, stageId, stageIndex, stageLabel, smartIgnition, annotationOpacity };
  };

  let lastStatus: BlueprintMorphStatus = makeStatus(1, false, '3d', 'to_3d');

  const enter3D: BlueprintMorphController['enter3D'] = (theme, opts) => {
    active = true; viewMode = '3d'; direction = 'to_3d'; elapsedSec = 0;
    holdPlanSec = Math.max(0, opts?.holdPlanSec ?? 0); durationSec = Math.max(0.8, opts?.durationSec ?? DEFAULT_ENTER_DURATION_SEC);
    syncThemePalette(theme); root.visible = true; lastStatus = makeStatus(0, true, '3d', 'to_3d');
  };
  const exitTo2D: BlueprintMorphController['exitTo2D'] = (theme, fromCamPos, fromTarget, fromFov, opts) => {
    active = true; viewMode = '2d'; direction = 'to_2d'; elapsedSec = 0; holdPlanSec = 0;
    durationSec = Math.max(0.6, opts?.durationSec ?? DEFAULT_EXIT_DURATION_SEC);
    exitFromCamPos.copy(fromCamPos); exitFromTarget.copy(fromTarget); exitFromFov = fromFov;
    syncThemePalette(theme); root.visible = true; lastStatus = makeStatus(0, true, '2d', 'to_2d');
  };
  const start = (theme: StudioTheme, customDurationSec?: number) => enter3D(theme, { durationSec: customDurationSec ?? DEFAULT_ENTER_DURATION_SEC, holdPlanSec: 0.45 });
  const skip = (built: BuiltThreeFloorPlan | null, targetMode: ViewDimensionMode = '3d') => {
    active = false; viewMode = targetMode; direction = targetMode === '3d' ? 'to_3d' : 'to_2d'; elapsedSec = durationSec + holdPlanSec;
    if (targetMode === '2d') applyFlat2DPose(built, sheetMat.map === darkPlanTex); else applyFull3DPose(built);
    lastStatus = makeStatus(1, false, targetMode, direction);
  };

  const update: BlueprintMorphController['update'] = (dt, theme, built, camera, targetVec, finalCamPos, finalTarget, finalFov) => {
    syncThemePalette(theme);
    const isDark = theme === 'night', sheetFullAlpha = isDark ? 0.98 : 0.97;
    if (!active) {
      if (viewMode === '2d') { setStandaloneSheetAlpha(isApple ? 1 : sheetFullAlpha); root.visible = true; laserScanline.hide(); }
      return lastStatus;
    }
    const totalSec = holdPlanSec + durationSec;
    elapsedSec += Math.min(0.05, Math.max(0.001, dt));
    if (elapsedSec >= totalSec) {
      active = false; viewMode = direction === 'to_2d' ? '2d' : '3d';
      if (viewMode === '2d') { applyFlat2DPose(built, isDark); snapCameraPose(camera, targetVec, planCamPos, planTarget, planFov); }
      else { applyFull3DPose(built); snapCameraPose(camera, targetVec, finalCamPos, finalTarget, finalFov); }
      return (lastStatus = makeStatus(1, false, viewMode, direction));
    }
    if (direction === 'to_3d' && elapsedSec < holdPlanSec) {
      applyFlat2DPose(built, isDark);
      const holdFade = smoothstep(0, Math.min(0.18, holdPlanSec * 0.6), elapsedSec);
      if (isApple) normSheetUniforms.uOpacity.value = holdFade; else sheetMat.opacity = holdFade * sheetFullAlpha;
      snapCameraPose(camera, targetVec, planCamPos, planTarget, planFov);
      return (lastStatus = makeStatus((elapsedSec / Math.max(0.01, holdPlanSec)) * 0.1, true, '3d', 'to_3d'));
    }

    const p = clamp(Math.max(0, elapsedSec - holdPlanSec) / durationSec, 0, 1);
    normSheetUniforms.uDissolve.value = 1; normSheetUniforms.uMistStrength.value = 0;
    const arch = built ? getCachedArchGroups(built) : null;
    if (arch?.floorGroup) arch.floorGroup.visible = true;
    if (arch?.wallsGroup) arch.wallsGroup.visible = true;

    if (direction === 'to_3d') {
      if (camera && targetVec) tweenCameraSpherical(camera, targetVec, planCamPos, planTarget, planFov, finalCamPos, finalTarget, finalFov, easeInOutCubic(clamp(p / 0.86, 0, 1)));
      setStandaloneSheetAlpha(evaluateStandaloneSheetFade(p, 'to_3d', isApple ? 1 : sheetFullAlpha));
      const wallPhase = 0.16 + (p - 0.04) * 0.44, wallGrow = smootherstep(0.17, 0.378, wallPhase), floorGrow = smootherstep(0.42, 0.64, p);
      if (built) {
        if (arch?.floorGroup) { arch.floorGroup.scale.set(1, Math.max(0.001, floorGrow), 1); arch.floorGroup.updateMatrix(); }
        for (const w of built.architecture.wallHandles) {
          const meta = wallWaveById.get(w.wallId);
          w.fullGroup.scale.y = w.cutGroup.scale.y = Math.max(0.001, meta ? wallRise(wallPhase, meta.isExterior, meta.wave) : wallGrow);
          w.fullGroup.updateMatrix(); w.cutGroup.updateMatrix();
        }
        for (const e of itemEntries) {
          const rec = built.itemGroups.get(e.itemId); if (!rec) continue;
          const ts = e.tier === 0 ? 0.34 : e.tier === 1 ? 0.42 : 0.54;
          const lt = clamp((p - (ts + (e.wavePos * 0.65 + e.staggerJitter * 0.35) * 0.1)) / 0.3, 0, 1);
          if (e.tier === 0 || e.tier === 1) {
            const pop = evaluateFurniturePopIn(lt, e.tier);
            rec.group.scale.set(pop.scaleXZ, pop.scaleY, pop.scaleXZ); rec.group.position.y = e.baseY + pop.offsetY;
          } else {
            const ez = easeOutCubic(lt), sxz = lt <= 0.001 ? 0.0001 : 0.86 + 0.14 * ez;
            rec.group.scale.set(sxz, Math.max(0.0001, ez), sxz); rec.group.position.y = e.baseY;
          }
          rec.group.updateMatrix();
        }
      }
      laserScanline.hide(); built?.architecturalPolish.setMorphState(wallGrow, smoothstep(0.36, 0.72, p));
      return (lastStatus = makeStatus(0.1 + p * 0.9, true, '3d', 'to_3d'));
    }

    if (camera && targetVec) tweenCameraSpherical(camera, targetVec, exitFromCamPos, exitFromTarget, exitFromFov, planCamPos, planTarget, planFov, easeInOutCubic(clamp((p - 0.08) / 0.86, 0, 1)));
    const furnBack = 1 - smootherstep(0, 0.46, p), wallBack = 1 - smootherstep(0.16, 0.74, p), floorBack = 1 - smootherstep(0.28, 0.62, p);
    if (built) {
      if (arch?.floorGroup) { arch.floorGroup.scale.set(1, Math.max(0.001, floorBack), 1); arch.floorGroup.updateMatrix(); }
      setAllWallsScaleY(built, Math.max(0.001, wallBack));
      const sy = Math.max(0.0001, furnBack), sxz = furnBack <= 0.005 ? 0.0001 : 0.88 + 0.12 * furnBack;
      for (const e of itemEntries) {
        const rec = built.itemGroups.get(e.itemId);
        if (rec) { rec.group.scale.set(sxz, sy, sxz); rec.group.position.y = e.baseY; rec.group.updateMatrix(); }
      }
    }
    laserScanline.hide(); built?.architecturalPolish.setMorphState(wallBack, furnBack);
    setStandaloneSheetAlpha(evaluateStandaloneSheetFade(p, 'to_2d', isApple ? 1 : sheetFullAlpha));
    return (lastStatus = makeStatus(p, true, '2d', 'to_2d'));
  };

  const heroPlanTargetVec = new THREE.Vector3(), heroPlanPosVec = new THREE.Vector3();
  let lastHeroP = Number.NaN, lastHeroTheme: StudioTheme | null = null, lastHeroAspect = Number.NaN, lastHeroOrbit = false;
  let lastHeroBuilt: BuiltThreeFloorPlan | null = null, lastHeroPedestal: THREE.Group | null = null;

  const applyHeroProgress: BlueprintMorphController['applyHeroProgress'] = (rawP, theme, built, camera, targetVec, finalCamPos, finalTarget, finalFov, opts) => {
    const p = clamp(rawP, 0, 1), aspect = Math.max(0.38, opts?.aspect ?? 1.6);
    const allowOrbit = Boolean(opts?.directorCameraLocked) || (Boolean(opts?.userOrbitOverride) && p >= 0.94);
    const pedestalRoot = opts?.pedestalRoot ?? null;
    if (Math.abs(p - lastHeroP) < 1e-5 && theme === lastHeroTheme && Math.abs(aspect - lastHeroAspect) < 1e-4 && allowOrbit === lastHeroOrbit && built === lastHeroBuilt && pedestalRoot === lastHeroPedestal) {
      return lastStatus;
    }
    lastHeroP = p; lastHeroTheme = theme; lastHeroAspect = aspect; lastHeroOrbit = allowOrbit; lastHeroBuilt = built; lastHeroPedestal = pedestalRoot;
    active = false; direction = 'to_3d'; viewMode = p < 0.18 ? '2d' : '3d'; syncThemePalette(theme);

    heroPlanTargetVec.set(normCxM, 0, normCzM + spanM * (aspect < 0.92 ? 0.05 : HERO_PLAN_LANDSCAPE_LIFT));
    heroPlanPosVec.set(heroPlanTargetVec.x, computeHeroPlanCameraHeight(spanM, aspect, planFov), heroPlanTargetVec.z + spanM * 0.04);
    if (camera && targetVec && !allowOrbit) tweenCameraSpherical(camera, targetVec, heroPlanPosVec, heroPlanTargetVec, planFov, finalCamPos, finalTarget, finalFov, smootherstep(0.18, 0.92, p));
    if (pedestalRoot) { const pg = smootherstep(0.17, 0.3, p); pedestalRoot.visible = pg > 0.01; pedestalRoot.scale.set(1, Math.max(0.01, pg), 1); }

    const dissolve = evaluateBlueprintSoftDissolve(p, paperStyle);
    sheetMesh.visible = dissolve.rawSheetVisible; sheetMat.opacity = dissolve.rawSheetVisible ? dissolve.rawSheetOpacity : 0;
    normSheetMesh.visible = dissolve.normSheetVisible; normSheetUniforms.uDissolve.value = 1; normSheetUniforms.uMistStrength.value = 0;
    normSheetUniforms.uOpacity.value = dissolve.normSheetVisible ? dissolve.normSheetOpacity : 0;

    const floorReveal = smootherstep(0.17, 0.24, p), floorGrow = smootherstep(0.28, 0.44, p);
    let maxWallGrow = 0;
    if (built) {
      const { floorGroup, wallsGroup, openingEntries } = getCachedArchGroups(built);
      if (floorGroup) { floorGroup.visible = floorReveal > 0.004; floorGroup.scale.set(1, Math.max(0.001, floorGrow), 1); floorGroup.updateMatrix(); }
      for (const wh of built.architecture.wallHandles) {
        const meta = wallWaveById.get(wh.wallId) ?? { isExterior: false, wave: 0.5 };
        const wGrow = wallRise(p, meta.isExterior, meta.wave);
        if (wGrow > maxWallGrow) maxWallGrow = wGrow;
        wh.fullGroup.scale.set(1, Math.max(0.001, wGrow), 1); wh.fullGroup.updateMatrix();
        wh.cutGroup.scale.set(1, Math.max(0.001, wGrow), 1); wh.cutGroup.updateMatrix();
      }
      if (wallsGroup) wallsGroup.visible = maxWallGrow > 0.004;
      for (const oe of openingEntries) {
        const openT = clamp((p - (0.36 + oe.wave * 0.06)) / 0.08, 0, 1), oeGrow = smootherstep(0, 1, openT);
        oe.group.visible = openT > 0.004;
        const sx = Math.max(0.0001, oeGrow);
        oe.group.scale.set(sx, openT <= 0.004 ? 0.0001 : Math.max(0.0001, 0.85 + 0.15 * oeGrow), sx);
        oe.group.updateMatrix();
      }
      for (const e of itemEntries) {
        const rec = built.itemGroups.get(e.itemId); if (!rec) continue;
        const lt = e.tier === 0 ? clamp((p - (0.5 + (e.radialWavePos * 0.65 + e.staggerJitter * 0.35) * 0.07)) / 0.06, 0, 1)
          : e.tier === 1 ? clamp((p - (0.57 + (e.radialWavePos * 0.62 + e.staggerJitter * 0.38) * 0.085)) / 0.06, 0, 1)
          : e.tier === 3 ? clamp((p - (0.72 + e.radialWavePos * 0.08)) / 0.06, 0, 1)
          : clamp((p - (0.88 + e.radialWavePos * 0.045)) / 0.045, 0, 1);
        if (p >= 0.99 || lt >= 1) { rec.group.scale.set(1, 1, 1); rec.group.position.y = e.baseY; rec.group.updateMatrix(); continue; }
        if (e.tier === 0 || e.tier === 1) {
          const pop = evaluateFurniturePopIn(lt, e.tier);
          rec.group.scale.set(pop.scaleXZ, pop.scaleY, pop.scaleXZ); rec.group.position.y = e.baseY + pop.offsetY;
        } else {
          const ez = smootherstep(0, 1, lt), sxz = lt <= 0.001 ? 0.0001 : 0.9 + 0.1 * ez;
          rec.group.scale.set(sxz, Math.max(0.0001, ez), sxz); rec.group.position.y = e.baseY - (1 - ez) * 0.05;
        }
        rec.group.updateMatrix();
      }
    }
    laserScanline.hide();
    built?.architecturalPolish.setMorphState(maxWallGrow, smoothstep(0.5, 0.76, p));
    root.visible = sheetMesh.visible || normSheetMesh.visible;

    const [stageId, stageIndex, stageLabel]: [BlueprintMorphStageId, 1 | 2 | 3 | 4, string] =
      p < 0.18 ? ['normalize_2d', 1, '原始平面图 → 规范 2D 线稿'] : p < 0.36 ? ['raise_walls', 2, '外围承重墙与室内隔墙拉升']
      : p < 0.5 ? ['raise_openings', 2, '全屋门窗洞口与玻璃框扇落位'] : p < 0.72 ? ['raise_furniture', 3, '定制柜体与软装家具逐类浮现']
      : p < 0.88 ? ['ignite_lighting', 4, '2700K–3000K 全屋无主灯光点亮'] : ['ignite_devices', 4, '智能开关、中控屏与传感设备点位落成'];
    return (lastStatus = {
      active: false, viewMode, direction: 'to_3d', progress: p, stageId, stageIndex, stageLabel,
      smartIgnition: smootherstep(0.72, 0.87, p), annotationOpacity: smootherstep(0.92, 0.97, p),
    });
  };

  const prewarmTextures = (renderer: THREE.WebGLRenderer, theme: StudioTheme): number => {
    syncThemePalette(theme);
    const activeTex = theme === 'night' ? darkPlanTex : lightPlanTex;
    if (activeTex && typeof renderer.initTexture === 'function') {
      try { renderer.initTexture(activeTex); return 1; } catch { /* headless WebGL mock */ }
    }
    return 0;
  };

  return {
    root, enter3D, exitTo2D, start, skip,
    getPlanCameraPose: () => ({ pos: planCamPos.clone(), target: planTarget.clone(), fov: planFov }),
    isActive: () => active, getViewMode: () => viewMode, getStatus: () => lastStatus,
    getLaserScanlineState: () => laserScanline.getState(), prewarmTextures,
    getSheetMeshes: () => (isApple ? [normSheetMesh] : [sheetMesh]),
    update, applyHeroProgress,
    dispose() {
      disposed = true; laserScanline.dispose();
      for (const g of trackedGeos) g.dispose(); for (const m of trackedMats) m.dispose(); for (const t of trackedTexs) t.dispose();
      trackedGeos.length = trackedMats.length = trackedTexs.length = 0; root.clear();
    },
  };
}
