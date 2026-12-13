import * as THREE from 'three';
import { clamp, mm, smoothstep } from '../core/geometryUtils';
import { getWallGeometry } from '../core/placementSolver';
import { classifyAssetMaterialGroup, type BuiltThreeFloorPlan } from '../core/sceneCompiler';
import type { CompiledFloorPlan, StudioTheme } from '../core/types';
import {
  PLAN_TEXTURE_LOD_BIAS,
  createArchitecturalPlanTexture,
  createCanvas2D,
  resolvePlanMarginMm,
  resolvePlanTextureSize,
  type PlanTextureSize,
} from './blueprintPlanTexture';
import {
  OPTICAL_FLOOR_SWEEP_END,
  createLaserScanlineController,
  wallRise,
  type LaserScanlineState,
} from './laserScanline3D';

export type ViewDimensionMode = '2d' | '3d';

export type BlueprintMorphStageId =
  | 'plan_2d' | 'normalize_2d' | 'raise_walls' | 'raise_openings' | 'raise_furniture'
  | 'ignite_lighting' | 'ignite_devices' | 'blueprint' | 'extrude_walls'
  | 'assemble_interior' | 'ignite_smart' | 'fold_interior' | 'fold_walls' | 'complete';

export interface BlueprintMorphStatus {
  active: boolean;
  /** 当前展示维度（2D 平面图模式 vs 3D 空间模式） */
  viewMode: ViewDimensionMode;
  /** 过渡方向（进 3D 还是退回 2D） */
  direction: 'to_3d' | 'to_2d';
  /** 0..1 当前动画总体进度 */
  progress: number;
  stageId: BlueprintMorphStageId;
  stageIndex: 1 | 2 | 3 | 4;
  stageLabel: string;
  /** 0..1 供智能灯光/灯带/智慧屏在 3D 成型后柔和点亮的包络因子 */
  smartIgnition: number;
  /** 0..1 供房顶 3D 温度标签在 3D 模式淡入、2D 模式隐藏 */
  annotationOpacity: number;
}

export interface BlueprintMorphController {
  root: THREE.Group;
  enter3D: (theme: StudioTheme, options?: { durationSec?: number; holdPlanSec?: number }) => void;
  exitTo2D: (
    theme: StudioTheme,
    fromCamPos: THREE.Vector3,
    fromTarget: THREE.Vector3,
    fromFov: number,
    options?: { durationSec?: number }
  ) => void;
  start: (theme: StudioTheme, durationSec?: number) => void;
  skip: (built: BuiltThreeFloorPlan | null, targetMode?: ViewDimensionMode) => void;
  getPlanCameraPose: () => { pos: THREE.Vector3; target: THREE.Vector3; fov: number };
  isActive: () => boolean;
  getViewMode: () => ViewDimensionMode;
  getStatus: () => BlueprintMorphStatus;
  getLaserScanlineState: () => LaserScanlineState;
  update: (
    dt: number,
    theme: StudioTheme,
    built: BuiltThreeFloorPlan | null,
    camera: THREE.PerspectiveCamera | null,
    targetVec: THREE.Vector3 | null,
    finalCamPos: THREE.Vector3,
    finalTarget: THREE.Vector3,
    finalFov: number
  ) => BlueprintMorphStatus;
  applyHeroProgress: (
    progress: number,
    theme: StudioTheme,
    built: BuiltThreeFloorPlan | null,
    camera: THREE.PerspectiveCamera | null,
    targetVec: THREE.Vector3 | null,
    finalCamPos: THREE.Vector3,
    finalTarget: THREE.Vector3,
    finalFov: number,
    options?: {
      aspect?: number;
      userOrbitOverride?: boolean;
      directorCameraLocked?: boolean;
      pedestalRoot?: THREE.Group | null;
    }
  ) => BlueprintMorphStatus;
  dispose: () => void;
}

interface ItemMorphEntry {
  itemId: string;
  baseY: number;
  tier: 0 | 1 | 2 | 3;
  wavePos: number;
  radialWavePos: number;
  staggerJitter: number;
}

export interface FurniturePopInSample {
  visible: boolean;
  scaleXZ: number;
  scaleY: number;
  offsetY: number;
}

const NO_RAYCAST = () => {};
const DEFAULT_ENTER_DURATION_SEC = 1.95;
const DEFAULT_EXIT_DURATION_SEC = 1.38;
/** 横屏俯视构图上提（× span）：使图纸居于顶栏与底部画廊控制台正中，底部比例尺零遮挡 */
const HERO_PLAN_LANDSCAPE_LIFT = 0.06;

/**
 * 首页 Hero 2D 俯视构图高度（#553 舒展饱满）：
 * 横屏户型饱满舒展且完整避让顶部顶栏与底部控制台（旧 3.5×span 偏小显空），竖屏按宽度适配且不裁切。
 */
export function computeHeroPlanCameraHeight(spanM: number, aspect: number, fovDeg = 24): number {
  const safeAspect = Math.max(0.38, aspect);
  const isPortrait = safeAspect < 0.92;
  const base = spanM * (isPortrait ? 2.92 : 3.28);
  if (!isPortrait) return base;
  const fitY = (spanM * 1.12) / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg * 0.5)) * safeAspect);
  return Math.max(base, fitY);
}
const PLAN_UV_VERT = `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`;

/** 家具「蹦出来（Bouncy Pop-In）」弹性跃出曲线 */
export function evaluateFurniturePopIn(localT: number, tier: 0 | 1 = 1): FurniturePopInSample {
  if (localT <= 0.001) return { visible: false, scaleXZ: 0.0001, scaleY: 0.0001, offsetY: 0 };
  if (localT >= 1) return { visible: true, scaleXZ: 1, scaleY: 1, offsetY: 0 };

  const t = clamp(localT, 0, 1);
  const tierFactor = tier === 0 ? 0.92 : 1.0;

  const baseY = 1 - Math.pow(1 - t, 5);
  const uY = clamp((t - 0.16) / 0.84, 0, 1);
  const scaleY = Math.max(0.0001, baseY + 0.45 * tierFactor * Math.sin(uY * Math.PI * 2.0) * Math.exp(-2.25 * uY) * (1 - uY * uY));

  const baseXZ = 1 - Math.pow(1 - t, 4.5);
  const uXZ = clamp((t - 0.22) / 0.78, 0, 1);
  const scaleXZ = Math.max(0.0001, baseXZ + 0.33 * tierFactor * Math.sin(uXZ * Math.PI * 2.0) * Math.exp(-2.35 * uXZ) * (1 - uXZ * uXZ));

  const hopU = clamp(t / 0.78, 0, 1);
  const subHopU = clamp((t - 0.74) / 0.24, 0, 1);
  const offsetY = Math.max(0, (Math.sin(Math.PI * hopU) * Math.pow(1 - hopU, 0.55) + Math.sin(Math.PI * subHopU) * 0.14) * (tier === 0 ? 0.095 : 0.125));

  return { visible: true, scaleXZ, scaleY, offsetY };
}

function computeDeterministicStagger(itemId: string, index: number, total: number): number {
  let hash = 2166136261;
  for (let i = 0; i < itemId.length; i++) {
    hash ^= itemId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return clamp((total > 1 ? index / (total - 1) : 0) * 0.55 + (((hash >>> 0) % 1000) / 1000) * 0.45, 0, 1);
}

const easeInOutCubic = (t: number) => {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
const easeOutCubic = (t: number) => {
  const u = 1 - clamp(t, 0, 1);
  return 1 - u * u * u;
};
const easeInOutSine = (t: number) => (1 - Math.cos(Math.PI * clamp(t, 0, 1))) * 0.5;
const easeOutQuint = (t: number) => {
  const u = 1 - clamp(t, 0, 1);
  return 1 - u * u * u * u * u;
};
const easeInOutQuart = (t: number) => {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 8 * x * x * x * x : 1 - Math.pow(-2 * x + 2, 4) * 0.5;
};

const _tmpStartOffset = new THREE.Vector3();
const _tmpEndOffset = new THREE.Vector3();
const _tmpSphA = new THREE.Spherical();
const _tmpSphB = new THREE.Spherical();
const _tmpSphCur = new THREE.Spherical();
const _tmpTarget = new THREE.Vector3();
const _tmpOffsetOut = new THREE.Vector3();

function snapCameraPose(
  camera: THREE.PerspectiveCamera | null,
  targetVec: THREE.Vector3 | null,
  pos: THREE.Vector3,
  target: THREE.Vector3,
  fov: number
): void {
  if (!camera || !targetVec) return;
  camera.position.copy(pos);
  targetVec.copy(target);
  camera.lookAt(target);
  if (Math.abs(camera.fov - fov) > 0.05) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
}

/** 球坐标相机插值：围绕目标点沿球面弧线平滑俯仰与旋转 */
export function tweenCameraSpherical(
  camera: THREE.PerspectiveCamera,
  controlsTarget: THREE.Vector3,
  fromPos: THREE.Vector3,
  fromTarget: THREE.Vector3,
  fromFov: number,
  toPos: THREE.Vector3,
  toTarget: THREE.Vector3,
  toFov: number,
  t: number
): void {
  const e = clamp(t, 0, 1);
  _tmpTarget.lerpVectors(fromTarget, toTarget, e);
  _tmpStartOffset.subVectors(fromPos, fromTarget);
  _tmpEndOffset.subVectors(toPos, toTarget);
  _tmpSphA.setFromVector3(_tmpStartOffset);
  _tmpSphB.setFromVector3(_tmpEndOffset);
  const dTheta = Math.atan2(Math.sin(_tmpSphB.theta - _tmpSphA.theta), Math.cos(_tmpSphB.theta - _tmpSphA.theta));
  _tmpSphCur.set(
    THREE.MathUtils.lerp(_tmpSphA.radius, _tmpSphB.radius, e),
    THREE.MathUtils.lerp(_tmpSphA.phi, _tmpSphB.phi, e),
    _tmpSphA.theta + dTheta * e
  );
  _tmpOffsetOut.setFromSpherical(_tmpSphCur);
  camera.position.copy(_tmpTarget).add(_tmpOffsetOut);
  controlsTarget.copy(_tmpTarget);
  camera.lookAt(_tmpTarget);
  const nextFov = THREE.MathUtils.lerp(fromFov, toFov, e);
  if (Math.abs(camera.fov - nextFov) > 0.05) {
    camera.fov = nextFov;
    camera.updateProjectionMatrix();
  }
}

/** 升维扫光过渡带：暖香槟金柔光（替代旧橙色炫光） */
function createWarmRevealLineTexture(): THREE.CanvasTexture | null {
  const created = createCanvas2D(64, 128);
  if (!created) return null;
  const { canvas, ctx } = created;
  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0.0, 'rgba(214, 186, 128, 0.0)');
  g.addColorStop(0.62, 'rgba(214, 186, 128, 0.1)');
  g.addColorStop(0.88, 'rgba(232, 206, 150, 0.5)');
  g.addColorStop(0.95, 'rgba(255, 244, 222, 0.92)');
  g.addColorStop(1.0, 'rgba(214, 186, 128, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function buildArchitecturalWallInkGeometry(compiled: CompiledFloorPlan): THREE.BufferGeometry {
  const positions: number[] = [];
  for (const wall of compiled.spec.walls) {
    const geo = getWallGeometry(wall, compiled.standards);
    const yM = mm(wall.height ?? (wall.type === 'half' ? geo.height : Math.min(geo.height, 2680)));
    const x0 = mm(wall.start[0]);
    const z0 = mm(wall.start[1]);
    const x1 = mm(wall.end[0]);
    const z1 = mm(wall.end[1]);
    positions.push(x0, yM, z0, x1, yM, z1, x0, 0, z0, x0, yM, z0, x1, 0, z1, x1, yM, z1);
  }
  const buf = new THREE.BufferGeometry();
  buf.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return buf;
}

const NORM_SHEET_FRAG = `
uniform sampler2D uMap;
uniform float uOpacity;
uniform float uDissolve;
uniform vec3 uMistColor;
uniform float uMistStrength;
uniform float uLodBias;
varying vec2 vUv;
void main(){
  vec4 texel=texture2D(uMap,vUv,uLodBias);
  if(texel.a<0.004) discard;
  float diag=vUv.x*0.42+(1.0-vUv.y)*0.58;
  float edge=mix(-0.50,1.50,uDissolve);
  float reveal=1.0-smoothstep(edge-0.48,edge+0.48,diag);
  float mist=exp(-pow((diag-edge)/0.26,2.0))*uMistStrength;
  float alpha=texel.a*reveal*uOpacity;
  if(alpha<0.004) discard;
  gl_FragColor=vec4(mix(texel.rgb,uMistColor,clamp(mist*0.18,0.0,0.22)),alpha);
  #include <colorspace_fragment>
}`;

/** 创建双向「2D 建筑平面图 ⇄ 3D 智控空间」实时转换控制器 */
export function createBlueprintMorphController(
  compiled: CompiledFloorPlan,
  options?: {
    paperStyle?: 'warm' | 'apple';
    maxAnisotropy?: number;
    onPhotoLoaded?: () => void;
    /** 2D 俯视/入场起点的水平左偏系数（默认 0 严格居中，避免收起面板时向左硬偏） */
    planLeftOffsetRatio?: number;
    /** 2D 图纸超采样尺寸（默认按设备能力：桌面 4096 / 移动 2048） */
    planTextureSize?: PlanTextureSize;
  }
): BlueprintMorphController {
  const paperStyle = options?.paperStyle ?? 'warm';
  const maxAnisotropy = Math.max(1, Math.min(16, options?.maxAnisotropy ?? 16));
  const planTextureSize = options?.planTextureSize ?? resolvePlanTextureSize();
  const onPhotoLoaded = options?.onPhotoLoaded;
  const root = new THREE.Group();
  root.name = 'fx_blueprint_morph';
  root.visible = false;

  const trackedGeos: THREE.BufferGeometry[] = [];
  const trackedMats: THREE.Material[] = [];
  const trackedTexs: THREE.Texture[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => (trackedGeos.push(g), g);
  const trackMat = <T extends THREE.Material>(m: T): T => (trackedMats.push(m), m);

  const { boundsMm } = compiled;
  const marginMm = resolvePlanMarginMm(paperStyle);
  const backdrop2d = compiled.spec.meta.backdrop2d;

  let sheetMinXMm = boundsMm.minX - marginMm;
  let sheetMaxXMm = boundsMm.maxX + marginMm;
  let sheetMinYMm = boundsMm.minY - marginMm;
  let sheetMaxYMm = boundsMm.maxY + marginMm;
  let sheetW = mm(sheetMaxXMm - sheetMinXMm);
  let sheetD = mm(sheetMaxYMm - sheetMinYMm);
  let cxM = mm(boundsMm.centerX);
  let czM = mm(boundsMm.centerY);
  let photoUvOffset: [number, number] = [0, 0];
  let photoUvRepeat: [number, number] = [1, 1];

  if (backdrop2d && backdrop2d.sourceWidth > 0 && backdrop2d.sourceHeight > 0) {
    const { sourceWidth: imgW, sourceHeight: imgH } = backdrop2d;
    const cropL = clamp(backdrop2d.cropPx?.left ?? 0, 0, imgW - 1);
    const cropR = clamp(backdrop2d.cropPx?.right ?? imgW, cropL + 1, imgW);
    const cropT = clamp(backdrop2d.cropPx?.top ?? 0, 0, imgH - 1);
    const cropB = clamp(backdrop2d.cropPx?.bottom ?? imgH, cropT + 1, imgH);
    photoUvRepeat = [(cropR - cropL) / imgW, (cropB - cropT) / imgH];
    photoUvOffset = [cropL / imgW, 1 - cropB / imgH];

    const wbPx = backdrop2d.wallBoundsPx;
    if (wbPx && wbPx.east > wbPx.west && wbPx.south > wbPx.north) {
      const wbMm = backdrop2d.wallBoundsMm ?? boundsMm;
      const pxPerMmX = (wbPx.east - wbPx.west) / Math.max(500, wbMm.maxX - wbMm.minX);
      const pxPerMmY = (wbPx.south - wbPx.north) / Math.max(500, wbMm.maxY - wbMm.minY);
      sheetMinXMm = wbMm.minX + (cropL - wbPx.west) / pxPerMmX;
      sheetMaxXMm = wbMm.minX + (cropR - wbPx.west) / pxPerMmX;
      sheetMinYMm = wbMm.minY + (cropT - wbPx.north) / pxPerMmY;
      sheetMaxYMm = wbMm.minY + (cropB - wbPx.north) / pxPerMmY;
      sheetW = mm(sheetMaxXMm - sheetMinXMm);
      sheetD = mm(sheetMaxYMm - sheetMinYMm);
      cxM = mm((sheetMinXMm + sheetMaxXMm) * 0.5);
      czM = mm((sheetMinYMm + sheetMaxYMm) * 0.5);
    } else {
      const aspect = (cropR - cropL) / Math.max(1, cropB - cropT);
      const baseSpanW = boundsMm.width + marginMm * 1.4;
      const baseSpanD = boundsMm.depth + marginMm * 1.4;
      if (baseSpanW / baseSpanD > aspect) {
        sheetD = mm(baseSpanD);
        sheetW = mm(baseSpanD * aspect);
      } else {
        sheetW = mm(baseSpanW);
        sheetD = mm(baseSpanW / aspect);
      }
    }
  }

  const normSheetW = mm(boundsMm.width + marginMm * 2);
  const normSheetD = mm(boundsMm.depth + marginMm * 2);
  const normCxM = mm(boundsMm.centerX);
  const normCzM = mm(boundsMm.centerY);

  let disposed = false;
  const buildPlanTex = (isDarkTheme: boolean) =>
    createArchitecturalPlanTexture(compiled, { isDarkTheme, marginMm, paperStyle, maxAnisotropy, textureSize: planTextureSize });
  let lightPlanTex = paperStyle === 'apple' ? null : buildPlanTex(false);
  if (lightPlanTex) trackedTexs.push(lightPlanTex);
  let darkPlanTex = buildPlanTex(true);
  if (darkPlanTex) trackedTexs.push(darkPlanTex);

  const ensurePlanTex = (isDark: boolean): THREE.CanvasTexture | null => {
    if (isDark) {
      if (!darkPlanTex && !disposed) {
        darkPlanTex = buildPlanTex(true);
        if (darkPlanTex) trackedTexs.push(darkPlanTex);
      }
      return darkPlanTex;
    }
    if (!lightPlanTex && !disposed) {
      lightPlanTex = buildPlanTex(false);
      if (lightPlanTex) trackedTexs.push(lightPlanTex);
    }
    return lightPlanTex;
  };

  let photoPlanTex: THREE.Texture | null = null;

  const makeFlatPlane = (w: number, d: number) => {
    const g = new THREE.PlaneGeometry(w, d);
    g.rotateX(-Math.PI / 2);
    return trackGeo(g);
  };

  const sheetMat = trackMat(
    new THREE.MeshBasicMaterial({
      ...(darkPlanTex ? { map: darkPlanTex } : {}),
      color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, toneMapped: false,
      polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5,
    })
  );

  if (paperStyle !== 'apple' && backdrop2d?.imageUrl && typeof window !== 'undefined' && typeof Image !== 'undefined') {
    const loader = new THREE.TextureLoader();
    loader.setCrossOrigin('anonymous');
    loader.load(backdrop2d.imageUrl, (loadedTex) => {
      if (disposed) {
        loadedTex.dispose();
        return;
      }
      loadedTex.colorSpace = THREE.SRGBColorSpace;
      loadedTex.anisotropy = 8;
      loadedTex.minFilter = THREE.LinearMipmapLinearFilter;
      loadedTex.magFilter = THREE.LinearFilter;
      loadedTex.wrapS = loadedTex.wrapT = THREE.ClampToEdgeWrapping;
      loadedTex.repeat.set(photoUvRepeat[0], photoUvRepeat[1]);
      loadedTex.offset.set(photoUvOffset[0], photoUvOffset[1]);
      loadedTex.needsUpdate = true;
      photoPlanTex = loadedTex;
      trackedTexs.push(loadedTex);
      sheetMat.map = loadedTex;
      sheetMat.needsUpdate = true;
      onPhotoLoaded?.();
    });
  }

  const sheetMesh = new THREE.Mesh(makeFlatPlane(sheetW, sheetD), sheetMat);
  sheetMesh.position.set(cxM, 0.026, czM);
  sheetMesh.renderOrder = 8;
  sheetMesh.raycast = NO_RAYCAST;
  root.add(sheetMesh);

  const normSheetUniforms = {
    uMap: { value: lightPlanTex ?? darkPlanTex },
    uOpacity: { value: 0 },
    uDissolve: { value: 0 },
    uMistColor: { value: new THREE.Color(0xffffff) },
    uMistStrength: { value: 0 },
    uLodBias: { value: PLAN_TEXTURE_LOD_BIAS },
  };
  const normSheetMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: normSheetUniforms, transparent: true, depthWrite: false, toneMapped: false,
      polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6,
      vertexShader: PLAN_UV_VERT, fragmentShader: NORM_SHEET_FRAG,
    })
  );
  const normSheetMesh = new THREE.Mesh(makeFlatPlane(normSheetW, normSheetD), normSheetMat);
  normSheetMesh.position.set(normCxM, 0.031, normCzM);
  normSheetMesh.renderOrder = 9;
  normSheetMesh.visible = false;
  normSheetMesh.raycast = NO_RAYCAST;
  root.add(normSheetMesh);

  const revealTex = createWarmRevealLineTexture();
  if (revealTex) trackedTexs.push(revealTex);
  const revealTrailDepth = Math.max(0.85, sheetD * 0.1);
  const revealMat = trackMat(
    new THREE.MeshBasicMaterial({
      ...(revealTex ? { map: revealTex } : {}),
      color: 0xe2c98f, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    })
  );
  const revealMesh = new THREE.Mesh(makeFlatPlane(sheetW * 0.96, revealTrailDepth), revealMat);
  revealMesh.position.set(cxM, 0.04, czM);
  revealMesh.renderOrder = 10;
  revealMesh.raycast = NO_RAYCAST;
  root.add(revealMesh);

  const inkMat = trackMat(new THREE.LineBasicMaterial({ color: 0xe6d2a4, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
  const inkLines = new THREE.LineSegments(trackGeo(buildArchitecturalWallInkGeometry(compiled)), inkMat);
  inkLines.renderOrder = 9;
  inkLines.raycast = NO_RAYCAST;
  root.add(inkLines);

  const minZmm = boundsMm.minY;
  const depthMm = Math.max(1000, boundsMm.depth);
  const widthMm = Math.max(1000, boundsMm.width);
  const maxRadiusMm = Math.max(1000, Math.hypot(widthMm * 0.5, depthMm * 0.5));
  const totalItems = compiled.resolvedItems.length;
  const itemEntries: ItemMorphEntry[] = compiled.resolvedItems.map((item, idx) => {
    const matGroup = classifyAssetMaterialGroup(item.asset);
    const isLight = item.asset.category === 'mep' && /light/.test(item.asset.id) && !/sensor|switch/.test(item.asset.id);
    const tier: 0 | 1 | 2 | 3 = isLight ? 3 : matGroup === 'device' || item.asset.category === 'mep' ? 2 : matGroup === 'cabinet' || item.asset.category === 'bathroom' ? 0 : 1;
    return {
      itemId: item.spec.id,
      baseY: mm(item.elevationMm),
      tier,
      wavePos: clamp((item.worldCenterMm.z - minZmm) / depthMm, 0, 1),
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

  const spanM = Math.max(mm(boundsMm.width), mm(boundsMm.depth), 6);
  const planLeftOffsetRatio = options?.planLeftOffsetRatio ?? 0;
  const planTarget = new THREE.Vector3(cxM - spanM * planLeftOffsetRatio, 0.0, czM + spanM * 0.005);
  const planCamPos = new THREE.Vector3(planTarget.x, spanM * 3.52, planTarget.z + spanM * 0.24);
  const planFov = 24;

  let active = false;
  let viewMode: ViewDimensionMode = '3d';
  let direction: 'to_3d' | 'to_2d' = 'to_3d';
  let elapsedSec = 0;
  let holdPlanSec = 0;
  let durationSec = DEFAULT_ENTER_DURATION_SEC;

  const exitFromCamPos = planCamPos.clone();
  const exitFromTarget = planTarget.clone();
  let exitFromFov = 32;

  let cachedBuiltRef: BuiltThreeFloorPlan | null = null;
  let cachedFloorGroup: THREE.Object3D | undefined;
  let cachedWallsGroup: THREE.Object3D | undefined;
  let cachedOpeningEntries: Array<{ group: THREE.Object3D; wave: number }> = [];

  const getCachedArchGroups = (built: BuiltThreeFloorPlan) => {
    if (cachedBuiltRef !== built) {
      cachedBuiltRef = built;
      cachedFloorGroup = built.architecture.group.getObjectByName('room_floors');
      cachedWallsGroup = built.architecture.group.getObjectByName('walls_group');
      const openings: Array<{ group: THREE.Object3D; wave: number }> = [];
      for (const wh of built.architecture.wallHandles) {
        const wMeta = wallWaveById.get(wh.wallId) ?? { isExterior: false, wave: 0.5 };
        for (const rootGrp of [wh.fullGroup, wh.cutGroup]) {
          for (const child of rootGrp.children) {
            if (child.userData?.openingsGroup === true) {
              openings.push({ group: child, wave: wMeta.isExterior ? wMeta.wave * 0.55 : 0.45 + wMeta.wave * 0.55 });
            }
          }
        }
      }
      cachedOpeningEntries = openings;
    }
    return { floorGroup: cachedFloorGroup, wallsGroup: cachedWallsGroup, openingEntries: cachedOpeningEntries };
  };

  const setAllWallsScaleY = (built: BuiltThreeFloorPlan, y: number) => {
    for (const wh of built.architecture.wallHandles) {
      wh.fullGroup.scale.set(1, y, 1);
      wh.cutGroup.scale.set(1, y, 1);
    }
  };

  let lastSyncedTheme: StudioTheme | null = null;
  let lastSyncedPhotoTex: THREE.Texture | null = null;

  const syncThemePalette = (theme: StudioTheme) => {
    if (theme === lastSyncedTheme && photoPlanTex === lastSyncedPhotoTex) return;
    lastSyncedTheme = theme;
    lastSyncedPhotoTex = photoPlanTex;
    const isDark = theme === 'night';
    const desiredTex = isDark ? ensurePlanTex(true) : ensurePlanTex(false);
    if (photoPlanTex && paperStyle !== 'apple') {
      if (sheetMat.map !== photoPlanTex) {
        sheetMat.map = photoPlanTex;
        sheetMat.needsUpdate = true;
      }
      sheetMat.color.setHex(isDark ? 0xdcdad4 : theme === 'sunset' ? 0xf6efe6 : 0xffffff);
    } else {
      if (desiredTex && sheetMat.map !== desiredTex) {
        sheetMat.map = desiredTex;
        sheetMat.needsUpdate = true;
      }
      sheetMat.color.setHex(0xffffff);
    }
    // 立体墙体生长建筑墨线：暗夜暖香槟发丝 / 日间石墨墨线
    inkMat.color.setHex(isDark ? 0xe6d2a4 : 0x2e2924);
    revealMat.color.setHex(isDark ? 0xe2c98f : 0xb08d52);
    if (desiredTex && normSheetUniforms.uMap.value !== desiredTex) normSheetUniforms.uMap.value = desiredTex;
    normSheetUniforms.uMistColor.value.setHex(isDark ? 0x111216 : 0xfdfbf7);
  };

  const applyFlat2DPose = (built: BuiltThreeFloorPlan | null, isDark: boolean) => {
    if (built) {
      const { floorGroup, wallsGroup } = getCachedArchGroups(built);
      if (floorGroup) {
        floorGroup.visible = true;
        floorGroup.scale.set(1, 0.001, 1);
      }
      if (wallsGroup) wallsGroup.visible = true;
      setAllWallsScaleY(built, 0.001);
      for (const entry of itemEntries) {
        const rec = built.itemGroups.get(entry.itemId);
        if (!rec) continue;
        rec.group.scale.set(0.0001, 0.0001, 0.0001);
        rec.group.position.y = entry.baseY;
      }
      built.architecturalPolish.setMorphState(0, 0);
    }
    laserScanline.hide();
    root.visible = true;
    const isApple = paperStyle === 'apple';
    sheetMesh.visible = !isApple;
    sheetMat.opacity = isApple ? 0 : isDark ? 0.98 : 0.97;
    normSheetMesh.visible = isApple;
    normSheetUniforms.uDissolve.value = 1;
    normSheetUniforms.uMistStrength.value = 0;
    normSheetUniforms.uOpacity.value = isApple ? 1 : 0;
    revealMesh.visible = inkLines.visible = false;
    revealMat.opacity = inkMat.opacity = 0;
  };

  const applyFull3DPose = (built: BuiltThreeFloorPlan | null) => {
    if (built) {
      const { floorGroup, wallsGroup, openingEntries } = getCachedArchGroups(built);
      if (floorGroup) {
        floorGroup.visible = true;
        floorGroup.scale.set(1, 1, 1);
      }
      if (wallsGroup) wallsGroup.visible = true;
      setAllWallsScaleY(built, 1);
      for (const oe of openingEntries) {
        oe.group.visible = true;
        oe.group.scale.set(1, 1, 1);
      }
      for (const entry of itemEntries) {
        const rec = built.itemGroups.get(entry.itemId);
        if (!rec) continue;
        rec.group.scale.set(1, 1, 1);
        rec.group.position.y = entry.baseY;
      }
      built.architecturalPolish.setMorphState(1, 1);
    }
    laserScanline.hide();
    root.visible = sheetMesh.visible = normSheetMesh.visible = revealMesh.visible = inkLines.visible = false;
    sheetMat.opacity = normSheetUniforms.uOpacity.value = revealMat.opacity = inkMat.opacity = 0;
  };

  const makeStatus = (progress: number, isRunning: boolean, curViewMode: ViewDimensionMode, curDir: 'to_3d' | 'to_2d'): BlueprintMorphStatus => {
    const p = clamp(progress, 0, 1);
    if (!isRunning) {
      return curViewMode === '2d'
        ? { active: false, viewMode: '2d', direction: curDir, progress: 1, stageId: 'plan_2d', stageIndex: 1, stageLabel: '2D 建筑平面图', smartIgnition: 0, annotationOpacity: 0 }
        : { active: false, viewMode: '3d', direction: curDir, progress: 1, stageId: 'complete', stageIndex: 4, stageLabel: '3D 智控空间', smartIgnition: 1, annotationOpacity: 1 };
    }
    if (curDir === 'to_2d') {
      const folding = p < 0.46;
      return {
        active: true, viewMode: '2d', direction: 'to_2d', progress: p,
        stageId: folding ? 'fold_interior' : 'fold_walls', stageIndex: folding ? 1 : 2,
        stageLabel: folding ? '收拢软装与设备' : '回归 2D 建筑平面图',
        smartIgnition: folding ? 1 - smoothstep(0.0, 0.22, p) : 0, annotationOpacity: 0,
      };
    }
    const [stageId, stageIndex, stageLabel, smartIgnition, annotationOpacity]: [BlueprintMorphStageId, 1 | 2 | 3 | 4, string, number, number] =
      p < 0.14 ? ['blueprint', 1, '对齐 2D 建筑平面图', 0, 0]
        : p < 0.5 ? ['extrude_walls', 2, '建筑墙体立面升起', 0, 0]
          : p < 0.8 ? ['assemble_interior', 3, '家居柜体生长就位', smoothstep(0.62, 0.94, p), 0]
            : ['ignite_smart', 4, '注入光影与全屋智控', smoothstep(0.62, 0.94, p), smoothstep(0.84, 0.99, p)];
    return { active: true, viewMode: '3d', direction: 'to_3d', progress: p, stageId, stageIndex, stageLabel, smartIgnition, annotationOpacity };
  };

  let lastStatus: BlueprintMorphStatus = makeStatus(1, false, '3d', 'to_3d');

  const enter3D = (theme: StudioTheme, opts?: { durationSec?: number; holdPlanSec?: number }): void => {
    active = true;
    viewMode = '3d';
    direction = 'to_3d';
    elapsedSec = 0;
    holdPlanSec = Math.max(0, opts?.holdPlanSec ?? 0);
    durationSec = Math.max(0.8, opts?.durationSec ?? DEFAULT_ENTER_DURATION_SEC);
    syncThemePalette(theme);
    root.visible = true;
    lastStatus = makeStatus(0, true, '3d', 'to_3d');
  };

  const exitTo2D = (theme: StudioTheme, fromCamPos: THREE.Vector3, fromTarget: THREE.Vector3, fromFov: number, opts?: { durationSec?: number }): void => {
    active = true;
    viewMode = '2d';
    direction = 'to_2d';
    elapsedSec = 0;
    holdPlanSec = 0;
    durationSec = Math.max(0.6, opts?.durationSec ?? DEFAULT_EXIT_DURATION_SEC);
    exitFromCamPos.copy(fromCamPos);
    exitFromTarget.copy(fromTarget);
    exitFromFov = fromFov;
    syncThemePalette(theme);
    root.visible = true;
    lastStatus = makeStatus(0, true, '2d', 'to_2d');
  };

  const start = (theme: StudioTheme, customDurationSec?: number): void =>
    enter3D(theme, { durationSec: customDurationSec ?? DEFAULT_ENTER_DURATION_SEC, holdPlanSec: 0.45 });

  const skip = (built: BuiltThreeFloorPlan | null, targetMode: ViewDimensionMode = '3d'): void => {
    active = false;
    viewMode = targetMode;
    direction = targetMode === '3d' ? 'to_3d' : 'to_2d';
    elapsedSec = durationSec + holdPlanSec;
    if (targetMode === '2d') applyFlat2DPose(built, sheetMat.map === darkPlanTex);
    else applyFull3DPose(built);
    lastStatus = makeStatus(1, false, targetMode, direction);
  };

  const update = (
    dt: number,
    theme: StudioTheme,
    built: BuiltThreeFloorPlan | null,
    camera: THREE.PerspectiveCamera | null,
    targetVec: THREE.Vector3 | null,
    finalCamPos: THREE.Vector3,
    finalTarget: THREE.Vector3,
    finalFov: number
  ): BlueprintMorphStatus => {
    syncThemePalette(theme);
    const isDark = theme === 'night';
    const sheetFullAlpha = isDark ? 0.98 : 0.97;

    if (!active) {
      if (viewMode === '2d') {
        root.visible = true;
        sheetMat.opacity = sheetFullAlpha;
        laserScanline.hide();
        revealMesh.visible = inkLines.visible = false;
      }
      return lastStatus;
    }

    const totalSec = holdPlanSec + durationSec;
    elapsedSec += Math.min(0.05, Math.max(0.001, dt));

    if (elapsedSec >= totalSec) {
      active = false;
      viewMode = direction === 'to_2d' ? '2d' : '3d';
      if (viewMode === '2d') {
        applyFlat2DPose(built, isDark);
        snapCameraPose(camera, targetVec, planCamPos, planTarget, planFov);
      } else {
        applyFull3DPose(built);
        snapCameraPose(camera, targetVec, finalCamPos, finalTarget, finalFov);
      }
      lastStatus = makeStatus(1, false, viewMode, direction);
      return lastStatus;
    }

    if (direction === 'to_3d' && elapsedSec < holdPlanSec) {
      applyFlat2DPose(built, isDark);
      sheetMat.opacity = smoothstep(0, Math.min(0.18, holdPlanSec * 0.6), elapsedSec) * sheetFullAlpha;
      snapCameraPose(camera, targetVec, planCamPos, planTarget, planFov);
      lastStatus = makeStatus((elapsedSec / Math.max(0.01, holdPlanSec)) * 0.1, true, '3d', 'to_3d');
      return lastStatus;
    }

    const p = clamp(Math.max(0, elapsedSec - holdPlanSec) / durationSec, 0, 1);
    const isApple = paperStyle === 'apple';
    root.visible = true;
    sheetMesh.visible = !isApple;
    normSheetMesh.visible = isApple;
    if (isApple) {
      normSheetUniforms.uDissolve.value = 1;
      normSheetUniforms.uMistStrength.value = 0;
    } else {
      normSheetUniforms.uOpacity.value = 0;
    }

    const arch = built ? getCachedArchGroups(built) : null;
    if (arch?.floorGroup) arch.floorGroup.visible = true;
    if (arch?.wallsGroup) arch.wallsGroup.visible = true;

    if (direction === 'to_3d') {
      if (camera && targetVec) {
        tweenCameraSpherical(camera, targetVec, planCamPos, planTarget, planFov, finalCamPos, finalTarget, finalFov, easeInOutCubic(clamp(p / 0.86, 0, 1)));
      }
      const fadeAlpha = (1 - smoothstep(0.56, 0.84, p)) * sheetFullAlpha;
      if (isApple) {
        normSheetUniforms.uOpacity.value = fadeAlpha;
        normSheetMesh.visible = fadeAlpha > 0.005;
      } else {
        sheetMat.opacity = fadeAlpha;
      }

      const wallPhase = 0.16 + (p - 0.04) * 0.44;
      const wallGrow = smoothstep(0.17, 0.378, wallPhase);
      const floorGrow = easeOutCubic(clamp((p - 0.44) / 0.2, 0, 1));
      if (built) {
        if (arch?.floorGroup) arch.floorGroup.scale.set(1, Math.max(0.001, floorGrow), 1);
        const wallScaleY = Math.max(0.001, wallGrow);
        for (const wall of built.architecture.wallHandles) {
          const meta = wallWaveById.get(wall.wallId);
          const height = Math.max(0.001, meta ? wallRise(wallPhase, meta.isExterior, meta.wave) : wallGrow);
          wall.fullGroup.scale.y = wall.cutGroup.scale.y = height;
        }

        const inkEnv = smoothstep(0.04, 0.16, p) * (1 - smoothstep(0.58, 0.8, p));
        inkLines.visible = inkEnv > 0.01;
        inkLines.scale.set(1, wallScaleY, 1);
        inkMat.opacity = inkEnv * (isDark ? 0.62 : 0.72);

        for (const entry of itemEntries) {
          const rec = built.itemGroups.get(entry.itemId);
          if (!rec) continue;
          const tierStart = entry.tier === 0 ? 0.34 : entry.tier === 1 ? 0.42 : 0.54;
          const localT = clamp((p - (tierStart + (entry.wavePos * 0.65 + entry.staggerJitter * 0.35) * 0.1)) / 0.3, 0, 1);
          if (entry.tier === 0 || entry.tier === 1) {
            const pop = evaluateFurniturePopIn(localT, entry.tier);
            rec.group.scale.set(pop.scaleXZ, pop.scaleY, pop.scaleXZ);
            rec.group.position.y = entry.baseY + pop.offsetY;
          } else {
            const eased = easeOutCubic(localT);
            const sxz = localT <= 0.001 ? 0.0001 : 0.86 + 0.14 * eased;
            rec.group.scale.set(sxz, Math.max(0.0001, eased), sxz);
            rec.group.position.y = entry.baseY;
          }
        }
      }

      // 独立视图入场直接从立体扫光面开始（2D 平面掠光仅用于首页 Hero 节奏）
      laserScanline.update(Math.max(OPTICAL_FLOOR_SWEEP_END, wallPhase + 0.37 * smoothstep(0.48, 1, p)), theme, elapsedSec);
      built?.architecturalPolish.setMorphState(wallGrow, smoothstep(0.32, 0.72, p));

      const revealT = clamp((p - 0.14) / 0.54, 0, 1);
      const revealEnv = smoothstep(0.12, 0.2, p) * (1 - smoothstep(0.6, 0.72, p));
      revealMesh.visible = revealEnv > 0.01;
      revealMesh.position.z = mm(boundsMm.minY - 120 + (boundsMm.depth + 240) * revealT) - revealTrailDepth * 0.45;
      revealMat.opacity = revealEnv * (isDark ? 0.45 : 0.34);

      lastStatus = makeStatus(0.1 + p * 0.9, true, '3d', 'to_3d');
      return lastStatus;
    }

    // 3D → 2D 反向降维折叠
    if (camera && targetVec) {
      tweenCameraSpherical(camera, targetVec, exitFromCamPos, exitFromTarget, exitFromFov, planCamPos, planTarget, planFov, easeInOutCubic(clamp((p - 0.08) / 0.86, 0, 1)));
    }
    const furnBack = 1 - easeInOutCubic(clamp(p / 0.46, 0, 1));
    const wallBack = 1 - easeInOutCubic(clamp((p - 0.16) / 0.58, 0, 1));
    const floorBack = 1 - easeInOutCubic(clamp((p - 0.26) / 0.34, 0, 1));

    if (built) {
      if (arch?.floorGroup) arch.floorGroup.scale.set(1, Math.max(0.001, floorBack), 1);
      const wallScaleY = Math.max(0.001, wallBack);
      setAllWallsScaleY(built, wallScaleY);
      const sy = Math.max(0.0001, furnBack);
      const sxz = furnBack <= 0.005 ? 0.0001 : 0.88 + 0.12 * furnBack;
      for (const entry of itemEntries) {
        const rec = built.itemGroups.get(entry.itemId);
        if (!rec) continue;
        rec.group.scale.set(sxz, sy, sxz);
        rec.group.position.y = entry.baseY;
      }
      const inkEnv = smoothstep(0.14, 0.3, p) * (1 - smoothstep(0.72, 0.9, p));
      inkLines.visible = inkEnv > 0.01;
      inkLines.scale.set(1, wallScaleY, 1);
      inkMat.opacity = inkEnv * (isDark ? 0.56 : 0.68);
    }

    laserScanline.hide();
    built?.architecturalPolish.setMorphState(wallBack, furnBack);
    revealMesh.visible = false;
    revealMat.opacity = 0;
    const foldAlpha = smoothstep(0.42, 0.86, p) * sheetFullAlpha;
    if (isApple) {
      normSheetUniforms.uOpacity.value = foldAlpha;
      normSheetMesh.visible = foldAlpha > 0.005;
    } else {
      sheetMat.opacity = foldAlpha;
    }

    lastStatus = makeStatus(p, true, '2d', 'to_2d');
    return lastStatus;
  };

  const heroPlanTargetVec = new THREE.Vector3();
  const heroPlanPosVec = new THREE.Vector3();
  let lastHeroP = Number.NaN;
  let lastHeroTheme: StudioTheme | null = null;
  let lastHeroAspect = Number.NaN;
  let lastHeroOrbit = false;
  let lastHeroBuilt: BuiltThreeFloorPlan | null = null;
  let lastHeroPedestal: THREE.Group | null = null;

  const applyHeroProgress = (
    rawProgress: number,
    theme: StudioTheme,
    built: BuiltThreeFloorPlan | null,
    camera: THREE.PerspectiveCamera | null,
    targetVec: THREE.Vector3 | null,
    finalCamPos: THREE.Vector3,
    finalTarget: THREE.Vector3,
    finalFov: number,
    opts?: {
      aspect?: number;
      userOrbitOverride?: boolean;
      directorCameraLocked?: boolean;
      pedestalRoot?: THREE.Group | null;
    }
  ): BlueprintMorphStatus => {
    const p = clamp(rawProgress, 0, 1);
    const aspect = Math.max(0.38, opts?.aspect ?? 1.6);
    const allowOrbitOverride =
      Boolean(opts?.directorCameraLocked) || (Boolean(opts?.userOrbitOverride) && p >= 0.94);
    const pedestalRoot = opts?.pedestalRoot ?? null;
    if (
      Math.abs(p - lastHeroP) < 1e-5 && theme === lastHeroTheme &&
      Math.abs(aspect - lastHeroAspect) < 1e-4 && allowOrbitOverride === lastHeroOrbit &&
      built === lastHeroBuilt && pedestalRoot === lastHeroPedestal
    ) {
      return lastStatus;
    }
    lastHeroP = p;
    lastHeroTheme = theme;
    lastHeroAspect = aspect;
    lastHeroOrbit = allowOrbitOverride;
    lastHeroBuilt = built;
    lastHeroPedestal = pedestalRoot;

    active = false;
    direction = 'to_3d';
    viewMode = p < 0.18 ? '2d' : '3d';
    syncThemePalette(theme);
    const isDark = theme === 'night';

    const isPortrait = aspect < 0.92;
    heroPlanTargetVec.set(normCxM, 0, normCzM + spanM * (isPortrait ? 0.05 : HERO_PLAN_LANDSCAPE_LIFT));
    heroPlanPosVec.set(heroPlanTargetVec.x, computeHeroPlanCameraHeight(spanM, aspect, planFov), heroPlanTargetVec.z + spanM * 0.04);

    const camU = clamp((p - 0.18) / 0.74, 0, 1);
    if (camera && targetVec && !allowOrbitOverride) {
      tweenCameraSpherical(camera, targetVec, heroPlanPosVec, heroPlanTargetVec, planFov, finalCamPos, finalTarget, finalFov, camU * camU * camU * (camU * (camU * 6 - 15) + 10));
    }

    if (pedestalRoot) {
      const pedGrow = easeInOutSine(clamp((p - 0.18) / 0.08, 0, 1));
      pedestalRoot.visible = pedGrow > 0.01;
      pedestalRoot.scale.set(1, Math.max(0.01, pedGrow), 1);
    }

    const normFadeOut = 1 - easeInOutSine(clamp((p - 0.34) / 0.16, 0, 1));
    if (paperStyle === 'apple') {
      sheetMesh.visible = false;
      const normShow = normFadeOut > 0.005;
      normSheetMesh.visible = normShow;
      normSheetUniforms.uDissolve.value = 1;
      normSheetUniforms.uMistStrength.value = 0;
      normSheetUniforms.uOpacity.value = normShow
        ? (p < 0.19 ? 1.0 : THREE.MathUtils.lerp(1.0, 0.62, easeInOutSine(clamp((p - 0.19) / 0.14, 0, 1))) * normFadeOut)
        : 0;
    } else {
      const rawVisible = p < 0.165;
      sheetMesh.visible = rawVisible;
      sheetMat.opacity = rawVisible ? (1 - smoothstep(0.13, 0.165, p)) * 0.98 : 0;
      const normShow = p > 0.002 && normFadeOut > 0.005;
      normSheetMesh.visible = normShow;
      normSheetUniforms.uDissolve.value = easeInOutSine(clamp((p - 0.002) / 0.143, 0, 1));
      normSheetUniforms.uMistStrength.value = smoothstep(0.004, 0.03, p) * (1 - smoothstep(0.12, 0.16, p));
      normSheetUniforms.uOpacity.value = normShow
        ? (p < 0.19 ? 0.99 : THREE.MathUtils.lerp(0.99, 0.62, easeInOutSine(clamp((p - 0.19) / 0.14, 0, 1))) * normFadeOut)
        : 0;
    }

    revealMesh.visible = false;
    revealMat.opacity = 0;

    const floorGrow = easeInOutSine(clamp((p - 0.18) / 0.07, 0, 1));
    let maxWallGrow = 0;

    if (built) {
      const { floorGroup, wallsGroup, openingEntries } = getCachedArchGroups(built);
      if (floorGroup) {
        floorGroup.visible = floorGrow > 0.004;
        floorGroup.scale.set(1, Math.max(0.001, floorGrow), 1);
      }

      for (const wh of built.architecture.wallHandles) {
        const meta = wallWaveById.get(wh.wallId) ?? { isExterior: false, wave: 0.5 };
        const wGrow = wallRise(p, meta.isExterior, meta.wave);
        if (wGrow > maxWallGrow) maxWallGrow = wGrow;
        const wScaleY = Math.max(0.001, wGrow);
        wh.fullGroup.scale.set(1, wScaleY, 1);
        wh.cutGroup.scale.set(1, wScaleY, 1);
      }
      if (wallsGroup) wallsGroup.visible = maxWallGrow > 0.004;

      for (const oe of openingEntries) {
        const openT = clamp((p - (0.36 + oe.wave * 0.06)) / 0.08, 0, 1);
        const oeGrow = easeOutQuint(openT);
        oe.group.visible = openT > 0.004;
        const sx = Math.max(0.0001, oeGrow);
        oe.group.scale.set(sx, openT <= 0.004 ? 0.0001 : Math.max(0.0001, 0.85 + 0.15 * oeGrow), sx);
      }

      for (const entry of itemEntries) {
        const rec = built.itemGroups.get(entry.itemId);
        if (!rec) continue;
        const localT =
          entry.tier === 0 ? clamp((p - (0.5 + (entry.radialWavePos * 0.65 + entry.staggerJitter * 0.35) * 0.07)) / 0.06, 0, 1)
            : entry.tier === 1 ? clamp((p - (0.57 + (entry.radialWavePos * 0.62 + entry.staggerJitter * 0.38) * 0.085)) / 0.06, 0, 1)
              : entry.tier === 3 ? clamp((p - (0.72 + entry.radialWavePos * 0.08)) / 0.06, 0, 1)
                : clamp((p - (0.88 + entry.radialWavePos * 0.045)) / 0.045, 0, 1);

        if (p >= 0.99 || localT >= 1) {
          rec.group.scale.set(1, 1, 1);
          rec.group.position.y = entry.baseY;
          continue;
        }
        if (entry.tier === 0 || entry.tier === 1) {
          const pop = evaluateFurniturePopIn(localT, entry.tier);
          rec.group.scale.set(pop.scaleXZ, pop.scaleY, pop.scaleXZ);
          rec.group.position.y = entry.baseY + pop.offsetY;
        } else {
          const eased = easeOutQuint(localT);
          const sxz = localT <= 0.001 ? 0.0001 : 0.9 + 0.1 * eased;
          rec.group.scale.set(sxz, Math.max(0.0001, eased), sxz);
          rec.group.position.y = entry.baseY - (1 - eased) * 0.05;
        }
      }
    }

    const laserState = laserScanline.update(p, theme, p * 4.0);
    built?.architecturalPolish.setMorphState(maxWallGrow, smoothstep(0.42, 0.74, p));

    // 立体墙体生长建筑墨线：随外墙→隔墙错落拔起同步生长，门窗落位后柔和消隐
    const inkEnv = easeInOutSine(clamp((p - 0.17) / 0.05, 0, 1)) * (1 - easeInOutSine(clamp((p - 0.37) / 0.09, 0, 1)));
    inkLines.visible = inkEnv > 0.01;
    inkLines.scale.set(1, Math.max(0.001, easeInOutQuart(clamp((p - 0.17) / 0.2, 0, 1))), 1);
    inkMat.opacity = inkEnv * (isDark ? 0.82 : 0.7);

    root.visible = sheetMesh.visible || normSheetMesh.visible || inkLines.visible || laserState.visible;

    const [stageId, stageIndex, stageLabel]: [BlueprintMorphStageId, 1 | 2 | 3 | 4, string] =
      p < 0.18 ? ['normalize_2d', 1, '原始平面图 → 规范 2D 线稿']
        : p < 0.36 ? ['raise_walls', 2, '外围承重墙与室内隔墙拉升']
          : p < 0.5 ? ['raise_openings', 2, '全屋门窗洞口与玻璃框扇落位']
            : p < 0.72 ? ['raise_furniture', 3, '定制柜体与软装家具逐类浮现']
              : p < 0.88 ? ['ignite_lighting', 4, '2700K–3000K 全屋无主灯光点亮']
                : ['ignite_devices', 4, '智能开关、中控屏与传感设备点位落成'];

    lastStatus = {
      active: false, viewMode, direction: 'to_3d', progress: p, stageId, stageIndex, stageLabel,
      smartIgnition: easeInOutSine(clamp((p - 0.72) / 0.15, 0, 1)),
      annotationOpacity: easeInOutSine(clamp((p - 0.92) / 0.05, 0, 1)),
    };
    return lastStatus;
  };

  const dispose = (): void => {
    disposed = true;
    laserScanline.dispose();
    for (const g of trackedGeos) g.dispose();
    for (const m of trackedMats) m.dispose();
    for (const t of trackedTexs) t.dispose();
    trackedGeos.length = trackedMats.length = trackedTexs.length = 0;
    root.clear();
  };

  return {
    root, enter3D, exitTo2D, start, skip,
    getPlanCameraPose: () => ({ pos: planCamPos.clone(), target: planTarget.clone(), fov: planFov }),
    isActive: () => active,
    getViewMode: () => viewMode,
    getStatus: () => lastStatus,
    getLaserScanlineState: () => laserScanline.getState(),
    update, applyHeroProgress, dispose,
  };
}
