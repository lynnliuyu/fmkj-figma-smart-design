import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { createArchitecturalStudioEnvironment, resolveStudioEnvIntensity } from '../core/studioSoftboxEnv';
import {
  createPoweredResidenceFxController, createSceneInteractionFxOverlay, getPoweredFxSpec,
  type PoweredResidenceFxController, type SceneInteractionFxOverlay, type SceneInteractionHostTarget,
} from '../assets/poweredEffects';
import { applyBreathingCameraPose, computeCinemaCameraPose } from '../core/cinemaCameras';
import { disposeObjectGeometries, mm } from '../core/geometryUtils';
import { GLB_ASSET_OVERRIDES, getLoadedGlbCount, type GlbLoadingProgressSnapshot } from '../core/glbAdapter';
import { createWhiteModelMaterials } from '../core/materials';
import { buildThreeFloorPlan, type BuiltThreeFloorPlan, type VehiclePhysicalDoorwayStatus } from '../core/sceneCompiler';
import type {
  CameraPreset, CinemaCameraPresetId, CompiledFloorPlan, ResolvedItem, StudioTheme, WallDisplayMode, WeatherType,
} from '../core/types';
import {
  createBlueprintMorphController, tweenCameraSpherical,
  type BlueprintMorphController, type BlueprintMorphStageId, type ViewDimensionMode,
} from '../smart/blueprintMorph3D';
import { createSandboxPedestal, PEDESTAL_DECK_MARGIN_M, type SandboxPedestalController } from '../smart/sandboxPedestal3D';
import {
  createSmartEffectsController, type SelectedSmartDevice, type SmartEffectsController,
  type SmartInteractiveKind, type SolarBeamContext,
} from '../smart/smartEffects3D';
import type { SmartHomeState } from '../smart/smartHomeTypes';
import { computePhysicalSolarLighting, defaultSolarHourForTheme } from '../smart/solarLighting';
import { createWeatherSystem, type WeatherSystemController } from '../smart/weatherSystem3D';
import { createCarHomeFxController, type CarHomeFxController } from '../smart/vehicleFxShaders';
import {
  computeDeviceFocusPose,
  type DeviceFocusPose,
  type FocusTargetMm,
} from './deviceFocusCamera';
import {
  applyOrbitControlsDirectorLock,
  type NormalizedDirectorCameraPose,
  type SavedOrbitControlsInteractionState,
} from './reelDirector';
import {
  CLIENT_MORPH_WARMUP_MAX_MS,
  MORPH_SHADOW_THROTTLE_MS,
  computeTailGlbRevealBudget,
  resolveTailGlbSwapAction,
  shouldAllowScenePrecompile,
  shouldWarmupBeforeClientMorph,
  summarizeMorphFrameDeltas,
} from './client3dBootPolicy';
import {
  createAdaptiveDprState, createShadowBakeThrottle, evaluateShadowBakeThrottle, resolveRenderQuality,
  shouldEnableSettledBatch, stepAdaptiveDpr, type AdaptiveDprState, type ResolvedQualityConfig,
  type ShadowBakeThrottleState, type ViewportQualityProfile,
} from './viewportPerfPolicy';

export { computeDeviceFocusPose, type DeviceFocusPose, type FocusTargetMm };

export type RenderQualityProfile = ViewportQualityProfile;

export interface SnapshotCaptureResult {
  dataUrl: string;
  width: number;
  height: number;
}

/** 收集单件设备或多段折线灯带同 eeveePointId 全部可见段的 3D 容器，供 #488 微光底环与脉冲同步覆盖整条灯带 */
function collectItemHostTargets(
  built: BuiltThreeFloorPlan | null,
  itemId: string
): SceneInteractionHostTarget {
  if (!built) return null;
  const primary = built.itemGroups.get(itemId);
  if (!primary) return null;
  const ptId = primary.resolved.spec.params?.eeveePointId;
  if (typeof ptId !== 'string' || primary.resolved.asset.id !== 'light_strip_bar') {
    return primary.group;
  }
  const siblings: THREE.Object3D[] = [];
  for (const entry of built.itemGroups.values()) {
    if (
      entry.group.visible &&
      entry.resolved.asset.id === 'light_strip_bar' &&
      entry.resolved.spec.params?.eeveePointId === ptId
    ) {
      siblings.push(entry.group);
    }
  }
  return siblings.length > 1 ? siblings : primary.group;
}

function detectSoftwareWebGLRenderer(renderer: THREE.WebGLRenderer): boolean {
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (!ext) return false;
    const raw = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? '');
    return /SwiftShader|llvmpipe|Software|Microsoft Basic Render/i.test(raw);
  } catch {
    return false;
  }
}

export interface HeroIsoPose {
  pos: THREE.Vector3;
  target: THREE.Vector3;
  fov: number;
}

const HERO_PEDESTAL_MARGIN_M = PEDESTAL_DECK_MARGIN_M;
const HERO_PEDESTAL_BOTTOM_Y = -0.22;
const HERO_PEDESTAL_TOP_Y = -0.052;
const HERO_ISO_FOV_DEG = 32;
/** #468 桌面大视野构图：沙盘外轮廓投影半宽 / 半高占 NDC 的目标比例（1 = 贴满视口边缘） */
export const HERO_ISO_DESKTOP_MAX_HALF_X = 0.88;
export const HERO_ISO_DESKTOP_MAX_HALF_Y = 0.9;

const heroIsoPoseCache = new WeakMap<CompiledFloorPlan, Map<number, HeroIsoPose>>();

/** 组装沙盘底座 8 角 + 全部实墙顶端点（computeHeroIsoPose 与 getHeroBoundsScreenRect 共用唯一真源）。 */
function collectHeroSilhouettePoints(compiled: CompiledFloorPlan): Array<[number, number, number]> {
  const cx = mm(compiled.boundsMm.centerX);
  const cz = mm(compiled.boundsMm.centerY);
  const houseW = mm(compiled.boundsMm.width);
  const houseD = mm(compiled.boundsMm.depth);
  const defaultWallH = mm(compiled.standards.architecture.ceilingHeight);
  const deckHalfW = (houseW + HERO_PEDESTAL_MARGIN_M) * 0.5;
  const deckHalfD = (houseD + HERO_PEDESTAL_MARGIN_M) * 0.5;
  const pts: Array<[number, number, number]> = [
    [cx - deckHalfW, HERO_PEDESTAL_BOTTOM_Y, cz - deckHalfD],
    [cx + deckHalfW, HERO_PEDESTAL_BOTTOM_Y, cz - deckHalfD],
    [cx - deckHalfW, HERO_PEDESTAL_BOTTOM_Y, cz + deckHalfD],
    [cx + deckHalfW, HERO_PEDESTAL_BOTTOM_Y, cz + deckHalfD],
    [cx - deckHalfW, HERO_PEDESTAL_TOP_Y, cz - deckHalfD],
    [cx + deckHalfW, HERO_PEDESTAL_TOP_Y, cz - deckHalfD],
    [cx - deckHalfW, HERO_PEDESTAL_TOP_Y, cz + deckHalfD],
    [cx + deckHalfW, HERO_PEDESTAL_TOP_Y, cz + deckHalfD],
  ];
  if (compiled.spec.walls.length > 0) {
    for (const w of compiled.spec.walls) {
      const h = mm(w.height ?? compiled.standards.architecture.ceilingHeight);
      pts.push([mm(w.start[0]), h, mm(w.start[1])], [mm(w.end[0]), h, mm(w.end[1])]);
    }
  } else {
    const hw = houseW * 0.5;
    const hd = houseD * 0.5;
    pts.push(
      [cx - hw, defaultWallH, cz - hd],
      [cx + hw, defaultWallH, cz - hd],
      [cx - hw, defaultWallH, cz + hd],
      [cx + hw, defaultWallH, cz + hd]
    );
  }
  return pts;
}

function setStandaloneIsoVectors(
  compiled: CompiledFloorPlan,
  outPos: THREE.Vector3,
  outTarget: THREE.Vector3
): void {
  const cx = mm(compiled.boundsMm.centerX);
  const cz = mm(compiled.boundsMm.centerY);
  const span = Math.max(mm(compiled.boundsMm.width), mm(compiled.boundsMm.depth), 6);
  const dist = span * 1.66;
  outPos.set(cx + dist * 0.64, dist * 0.78, cz + dist * 0.74);
  outTarget.set(cx - span * 0.14, 0.12, cz + span * 0.05);
}

function disposeSubsystemRef<T extends { root: THREE.Object3D; dispose: () => void }>(
  scene: THREE.Scene | null,
  ref: React.MutableRefObject<T | null>
): void {
  const inst = ref.current;
  if (!inst) return;
  scene?.remove(inst.root);
  inst.dispose();
  ref.current = null;
}

function disposeBuiltRef(
  scene: THREE.Scene | null,
  ref: React.MutableRefObject<BuiltThreeFloorPlan | null>
): void {
  const built = ref.current;
  if (!built) return;
  scene?.remove(built.root);
  built.disposeDynamicMaterials();
  disposeObjectGeometries(built.root);
  ref.current = null;
}

function buildDarkMorphState(curSmart: SmartHomeState): SmartHomeState {
  return {
    ...curSmart,
    lights: curSmart.lights.map((l) => ({ ...l, on: false })),
    lightStrips: curSmart.lightStrips.map((s) => ({ ...s, on: false })),
    baseboardStrip: { ...curSmart.baseboardStrip, on: false, brightness: 0 },
    acs: curSmart.acs.map((a) => ({ ...a, on: false })),
    floorHeating: curSmart.floorHeating.map((fh) => ({ ...fh, on: false })),
    floorHeatingPipeVisible: false,
    tvs: curSmart.tvs.map((t) => ({ ...t, on: false })),
  };
}

function projectPointToViewport(
  pt: THREE.Vector3,
  camera: THREE.PerspectiveCamera,
  w: number,
  h: number
) {
  const projected = pt.project(camera);
  const x = Number(((projected.x + 1) * 0.5 * w).toFixed(1));
  const y = Number(((1 - projected.y) * 0.5 * h).toFixed(1));
  const inViewport =
    projected.z >= -1 && projected.z <= 1 && x >= 0 && x <= w && y >= 0 && y <= h;
  return { x, y, inViewport };
}

/**
 * 官网首页 embedHero 默认全景相机纯函数（animate 与 cameraPreset === 'iso' 共用唯一真源）。
 */
export function computeHeroIsoPose(
  compiled: CompiledFloorPlan,
  rawViewportAspect: number
): HeroIsoPose {
  const viewportAspect = Math.max(0.38, Number.isFinite(rawViewportAspect) ? rawViewportAspect : 1.6);
  const aspectBucket = Math.round(viewportAspect * 1000);
  let byAspect = heroIsoPoseCache.get(compiled);
  const cached = byAspect?.get(aspectBucket);
  if (cached) return cached;

  const cx = mm(compiled.boundsMm.centerX);
  const cz = mm(compiled.boundsMm.centerY);
  const span = Math.max(mm(compiled.boundsMm.width), mm(compiled.boundsMm.depth), 6);
  const defaultWallH = mm(compiled.standards.architecture.ceilingHeight);
  const isPortrait = viewportAspect < 0.92;
  const isWideDesktop = viewportAspect >= 1.15;

  const dir = new THREE.Vector3(0.65, isPortrait ? 0.66 : 0.64, 0.76).normalize();
  const forward = dir.clone().negate();
  const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3().crossVectors(right, forward).normalize();
  const samplePts = collectHeroSilhouettePoints(compiled);

  // 目标视窗安全区（NDC [-1, 1]，#468 大视野建筑构图，对齐 boss-target-view.png）：
  // - 宽屏桌面（1440×900）：HUD 已改为画廊级无框隐形悬浮，建筑主体不再避让双栏，
  //   沙盘外轮廓横向铺满 ~88% 视宽、纵向 ~90% 视高，四角底座仍完整留在画面内（不裁切建筑边角）。
  // - 竖屏移动端（390×844）：水平近满幅居中，垂直略偏上避开底部控制台。
  const desiredCenterX = isWideDesktop ? 0 : isPortrait ? 0 : -0.012;
  const maxHalfX = isWideDesktop ? HERO_ISO_DESKTOP_MAX_HALF_X : isPortrait ? 0.95 : 0.78;
  const desiredCenterY = isPortrait ? 0.095 : 0.02;
  const maxHalfY = isPortrait ? 0.68 : HERO_ISO_DESKTOP_MAX_HALF_Y;

  const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(HERO_ISO_FOV_DEG * 0.5));
  const target = new THREE.Vector3(cx, defaultWallH * 0.34, cz);
  let dist = span * (isPortrait ? 4.6 : 1.78);

  const camPos = new THREE.Vector3();
  const rel = new THREE.Vector3();

  for (let iter = 0; iter < 5; iter++) {
    camPos.copy(target).addScaledVector(dir, dist);
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let wallMinX = Infinity;
    let wallMaxX = -Infinity;

    for (let i = 0; i < samplePts.length; i++) {
      const p = samplePts[i];
      rel.set(p[0] - camPos.x, p[1] - camPos.y, p[2] - camPos.z);
      const zCam = Math.max(0.5, rel.dot(forward));
      const ndcX = rel.dot(right) / (zCam * tanHalfFov * viewportAspect);
      const ndcY = rel.dot(up) / (zCam * tanHalfFov);
      if (ndcX < minX) minX = ndcX;
      if (ndcX > maxX) maxX = ndcX;
      if (ndcY < minY) minY = ndcY;
      if (ndcY > maxY) maxY = ndcY;
      // 前 8 个为沙盘底座角点，其余为实墙顶端点
      if (i >= 8) {
        if (ndcX < wallMinX) wallMinX = ndcX;
        if (ndcX > wallMaxX) wallMaxX = ndcX;
      }
    }

    // #468 宽屏桌面：以实墙外轮廓（而非含底座的沙盘）水平居中，L 型 / 带车库户型的建筑主体视觉重心落在画面正中
    const centerOnWalls = isWideDesktop && Number.isFinite(wallMinX);
    const curCenterX = centerOnWalls ? (wallMinX + wallMaxX) * 0.5 : (minX + maxX) * 0.5;
    const curCenterY = (minY + maxY) * 0.5;
    const curHalfX = Math.max(0.05, Math.max(maxX - curCenterX, curCenterX - minX));
    const curHalfY = Math.max(0.05, (maxY - minY) * 0.5);

    // 将投影中心精确拉齐至目标画廊中心（向右移画面 => target 沿 -right 平移，即 +right * (cur - desired)）
    target.addScaledVector(right, (curCenterX - desiredCenterX) * dist * tanHalfFov * viewportAspect);
    target.addScaledVector(up, (curCenterY - desiredCenterY) * dist * tanHalfFov);

    const scale = Math.max(curHalfX / maxHalfX, curHalfY / maxHalfY);
    dist = Math.max(span * 0.9, Math.min(span * 7.5, dist * scale));
  }

  const pose: HeroIsoPose = {
    pos: target.clone().addScaledVector(dir, dist),
    target: target.clone(),
    fov: HERO_ISO_FOV_DEG,
  };
  if (!byAspect) {
    byAspect = new Map();
    heroIsoPoseCache.set(compiled, byAspect);
  }
  if (byAspect.size > 32) {
    byAspect.clear();
  }
  byAspect.set(aspectBucket, pose);
  return pose;
}

export interface FloorPlanViewportProps {
  compiled: CompiledFloorPlan;
  smartState: SmartHomeState;
  theme: StudioTheme;
  weather?: WeatherType;
  solarHour?: number;
  translucentMode: boolean;
  wallMode: WallDisplayMode;
  cameraPreset: CameraPreset;
  cameraTrigger: number;
  /** 电影级一键机位预设（全景沙盘 / 客厅黄金角 / 主卧氛围 / 厨卫特写） */
  cinemaCameraPreset?: CinemaCameraPresetId | null;
  /** 递增序号触发电影机位平滑飞镜 */
  cinemaCameraTrigger?: number;
  /** 外部视口可见性（首页滚出 3D 区域时为 false，自动暂停 RAF 渲染循环） */
  viewportActive?: boolean;
  /** 外部 GLB 资源真实加载进度回调 */
  onLoadingProgress?: (snapshot: GlbLoadingProgressSnapshot) => void;
  showEdges: boolean;
  showAnnotations: boolean;
  mepHighlight: boolean;
  showWifiCoverage?: boolean;
  qualityProfile?: RenderQualityProfile;
  layers: {
    architecture: boolean;
    furniture: boolean;
    mep: boolean;
  };
  selectedItemId: string | null;
  selectedSmartDevice?: SelectedSmartDevice | null;
  itemColorOverrides?: Record<string, string>;
  focusPointMm?: FocusTargetMm | null;
  onSelectItem: (item: ResolvedItem | null) => void;
  onSelectSmartDevice?: (device: SelectedSmartDevice | null) => void;
  onSelectRoom?: (roomId: string) => void;
  /** 当前展示维度：'2d' 建筑平面图纸模式 | '3d' 智控空间模式（双向球坐标平滑过渡） */
  viewDimension?: ViewDimensionMode;
  /** 视口内快捷切换 2D / 3D 维度时的回调 */
  onViewDimensionChange?: (mode: ViewDimensionMode) => void;
  /** 递增该序号即可随时重播「2D 平面图 → 3D 智控空间」转换动画 */
  morphTrigger?: number;
  /** 可选自定义转换动画时长（秒），默认进入 1.95s / 退出 1.38s */
  morphDurationSec?: number;
  /** 首次进入或切换户型时自动播放 2D→3D 转换动画（默认 true） */
  autoPlayMorph?: boolean;
  /** 注册高清渲染出图回调（合成天空幕布 + 无 UI 纯净 2K 3D 渲染 PNG） */
  onRegisterExportPng?: (exporter: (() => void) | null) => void;
  /** 注册供 Eevee 宿主调用的无 UI 高清截图捕获函数（直接返回 PNG dataURL，供插入横版方案 PDF） */
  onRegisterCaptureSnapshot?: (
    capturer: ((maxWidth?: number) => SnapshotCaptureResult | null) | null
  ) => void;
  /** 官网首页展厅模式：隐藏底部过渡胶囊、禁用滚轮缩放拦截，允许自由拖拽旋转 3D */
  embedHero?: boolean;
  /** 官网首页连续滚轮演进进度（0..1，null 表示采用常规离散动画） */
  heroProgress?: number | null;
  /** 零 React 重渲染高频进度直通 ref（优先于 heroProgress prop 读取） */
  heroProgressRef?: React.MutableRefObject<number | null>;
  /** 注册外部高频滚轮唤醒函数（触发 rAF 满帧渲染，避免 React setState 卡顿） */
  onRegisterHeroWake?: (wakeFn: (() => void) | null) => void;
  /** 注册导演程序化机位控制回调（传 null 释放导演锁定，零 React 重渲染） */
  onRegisterDirectorCamera?: (
    setter: ((pose: NormalizedDirectorCameraPose | null) => void) | null
  ) => void;
  /** 展厅模式下将未拦截的页面滚轮事件回传宿主实现无缝滚动 */
  onHeroWheel?: (deltaY: number) => void;
  /** 客户端嵌入式待命态：不编译示范屋、不加载示范贴图与 GLB，静待宿主下发真实项目载荷 */
  standby?: boolean;
  /** 客户端收到真实项目后启用短预热窗口（GLB 就绪或 <=900ms 超时 + 单次 precompile 后再淡出遮罩播 2D→3D 动画） */
  warmupBeforeMorph?: boolean;
  /** 通知外层控制黑曜石入场幕布显隐（true=待命/预热中，false=预热完成平滑淡出） */
  onIntroCurtainChange?: (visible: boolean) => void;
  /** 上报车库门 3D 门板当前真实物理开度（0..100），供引擎侧座舱预温安全门禁实时校验 */
  onGarageDoorPhysicalOpenChange?: (openingId: string, openPercent: number) => void;
  /** 上报车辆实时 3D 门洞净空体积占用与到位状态，供引擎侧防早闭与防早报 parked_home */
  onVehicleDoorwayStatusesChange?: (statuses: ReadonlyArray<VehiclePhysicalDoorwayStatus>) => void;
}

interface ProjectedTag {
  id: string;
  kind: 'rooftop' | 'mep' | 'selected';
  roomId?: string;
  title: string;
  tempText?: string;
  subtitle?: string;
  lit?: boolean;
  acActive?: boolean;
  alert?: boolean;
  anchorX: number;
  anchorY: number;
  labelX: number;
  labelY: number;
}

interface PooledLabelNode {
  el: HTMLElement;
  kind: ProjectedTag['kind'];
  contentKey: string;
  posKey: string;
}

interface PooledSvgNode {
  line: SVGLineElement;
  dot: SVGCircleElement;
  posKey: string;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const ROOFTOP_TYPES = new Set([
  'living',
  'living_dining',
  'master_bedroom',
  'bedroom',
  'study',
  'dining',
  'kitchen',
]);

export const FloorPlanViewport: React.FC<FloorPlanViewportProps> = ({
  compiled, smartState, theme, weather = 'clear', solarHour, translucentMode, wallMode,
  cameraPreset, cameraTrigger, cinemaCameraPreset = null, cinemaCameraTrigger = 0,
  viewportActive = true, onLoadingProgress, showEdges, showAnnotations, mepHighlight,
  showWifiCoverage = true, qualityProfile = 'auto', layers, selectedItemId,
  selectedSmartDevice = null, itemColorOverrides, focusPointMm, onSelectItem,
  onSelectSmartDevice, onSelectRoom, viewDimension = '3d', onViewDimensionChange,
  morphTrigger = 0, morphDurationSec, autoPlayMorph = true, onRegisterExportPng,
  onRegisterCaptureSnapshot, embedHero = false, heroProgress = null, heroProgressRef,
  onRegisterHeroWake, onRegisterDirectorCamera, onHeroWheel,
  standby = false, warmupBeforeMorph = false, onIntroCurtainChange,
  onGarageDoorPhysicalOpenChange, onVehicleDoorwayStatusesChange,
}) => {
  const effectiveSolarHour = solarHour ?? defaultSolarHourForTheme(theme);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgOverlayRef = useRef<SVGSVGElement | null>(null);
  const labelsContainerRef = useRef<HTMLDivElement | null>(null);
  const morphBarRef = useRef<HTMLDivElement | null>(null);

  const [morphHud, setMorphHud] = useState<{
    active: boolean;
    viewMode: ViewDimensionMode;
    direction: 'to_3d' | 'to_2d';
    stageId: BlueprintMorphStageId;
    stageIndex: 1 | 2 | 3 | 4;
    stageLabel: string;
  }>({
    active: false,
    viewMode: viewDimension,
    direction: 'to_3d',
    stageId: viewDimension === '2d' ? 'plan_2d' : 'complete',
    stageIndex: 4,
    stageLabel: '',
  });
  const lastMorphHudKeyRef = useRef<string>(`false:${viewDimension}:complete`);

  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const materialsRef = useRef<ReturnType<typeof createWhiteModelMaterials> | null>(null);
  const builtRef = useRef<BuiltThreeFloorPlan | null>(null);
  const smartEffectsRef = useRef<SmartEffectsController | null>(null);
  const blueprintMorphRef = useRef<BlueprintMorphController | null>(null);
  const darkMorphSmartStateRef = useRef<SmartHomeState | null>(null);
  const pedestalRef = useRef<SandboxPedestalController | null>(null);
  const weatherRef = useRef<WeatherSystemController | null>(null);
  const autoPlayMorphRef = useRef<boolean>(autoPlayMorph);
  autoPlayMorphRef.current = autoPlayMorph;
  const viewDimensionRef = useRef<ViewDimensionMode>(viewDimension);
  const prevViewDimensionRef = useRef<ViewDimensionMode>(viewDimension);
  viewDimensionRef.current = viewDimension;
  const morphDurationRef = useRef<number | undefined>(morphDurationSec);
  morphDurationRef.current = morphDurationSec;
  const lastCamPresetTriggerRef = useRef<{ preset: CameraPreset; trigger: number }>({
    preset: cameraPreset,
    trigger: cameraTrigger,
  });
  const lastCinemaTriggerRef = useRef<number>(cinemaCameraTrigger);
  const cinemaCameraPresetRef = useRef<CinemaCameraPresetId | null>(cinemaCameraPreset);
  cinemaCameraPresetRef.current = cinemaCameraPreset;
  const viewportActiveRef = useRef<boolean>(viewportActive);
  viewportActiveRef.current = viewportActive;
  const containerIntersectingRef = useRef<boolean>(true);
  const resumeRafRef = useRef<(() => void) | null>(null);
  const pauseRafRef = useRef<(() => void) | null>(null);
  const onLoadingProgressRef = useRef(onLoadingProgress);
  onLoadingProgressRef.current = onLoadingProgress;
  const onIntroCurtainChangeRef = useRef(onIntroCurtainChange);
  onIntroCurtainChangeRef.current = onIntroCurtainChange;
  const onGarageDoorPhysicalOpenRef = useRef(onGarageDoorPhysicalOpenChange);
  onGarageDoorPhysicalOpenRef.current = onGarageDoorPhysicalOpenChange;
  const onVehicleDoorwayStatusesRef = useRef(onVehicleDoorwayStatusesChange);
  onVehicleDoorwayStatusesRef.current = onVehicleDoorwayStatusesChange;
  const [glbSwapSeq, setGlbSwapSeq] = useState(0);
  const glbFadeInsRef = useRef<
    Array<{ group: THREE.Group; startMs: number; durationMs: number }>
  >([]);
  const tailGlbRevealQueueRef = useRef<
    Array<{ itemId: string; glbGroup: THREE.Group; fromCache: boolean }>
  >([]);
  const tailGlbDeferredCountRef = useRef<number>(0);
  const morphWarmupActiveRef = useRef<boolean>(false);
  const morphWarmupTimerRef = useRef<number>(0);
  const deferredPrecompileAfterMorphRef = useRef<boolean>(false);
  const deferredPrecompileTimerRef = useRef<number>(0);
  const hasTailGlbSwappedAfterPrecompileRef = useRef<boolean>(false);
  const standbyEnvWarmupTimerRef = useRef<number>(0);
  const sceneBuildCountRef = useRef<number>(0);
  const builtPlanIdsRef = useRef<string[]>([]);
  const precompileCountRef = useRef<number>(0);
  const precompileCountDuringMorphRef = useRef<number>(0);
  const morphFrameDeltasRef = useRef<number[]>([]);
  const wasMorphActiveRef = useRef<boolean>(false);
  const lastMorphFrameNowRef = useRef<number>(0);
  const breathingPermYieldedRef = useRef<boolean>(false);
  const breathingActiveRef = useRef<boolean>(false);
  const breathingBasePosRef = useRef<THREE.Vector3 | null>(null);
  const breathingBaseTargetRef = useRef<THREE.Vector3 | null>(null);
  const cutWallIdsRef = useRef<Set<string>>(new Set());
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const groundPlaneRef = useRef<THREE.Mesh | null>(null);
  const interactionFxRef = useRef<SceneInteractionFxOverlay | null>(null);
  const poweredResidenceFxRef = useRef<PoweredResidenceFxController | null>(null);
  const carHomeFxRef = useRef<CarHomeFxController | null>(null);
  const hoverTipRef = useRef<HTMLDivElement | null>(null);
  const prevSmartStateForPulseRef = useRef<SmartHomeState | null>(null);

  const hemiLightRef = useRef<THREE.HemisphereLight | null>(null);
  const keyLightRef = useRef<THREE.DirectionalLight | null>(null);
  const fillLightRef = useRef<THREE.DirectionalLight | null>(null);
  const rimLightRef = useRef<THREE.DirectionalLight | null>(null);

  const curSolarHourRef = useRef<number>(effectiveSolarHour);
  const smoothedHeroProgressRef = useRef<number>(heroProgressRef?.current ?? heroProgress ?? 0);
  const heroVelocityRef = useRef<number>(0);
  const curTranslucentFactorRef = useRef<number>(
    embedHero &&
      (heroProgressRef?.current ?? heroProgress) !== null &&
      (heroProgressRef?.current ?? heroProgress ?? 0) < 0.38
      ? 0
      : translucentMode
        ? 1
        : 0
  );
  const directorLockedRef = useRef<boolean>(false);
  const savedDirectorControlsStateRef = useRef<SavedOrbitControlsInteractionState | null>(null);
  const camAnimIsDirectorRef = useRef<boolean>(false);
  const setDirectorCameraLock = useCallback((locked: boolean) => {
    directorLockedRef.current = locked;
    const ctrl = controlsRef.current;
    if (!ctrl) return;
    savedDirectorControlsStateRef.current = applyOrbitControlsDirectorLock(
      ctrl,
      locked,
      savedDirectorControlsStateRef.current
    );
  }, []);
  const precompileMsRef = useRef<number | null>(null);
  const heroUserOrbitRef = useRef<boolean>(false);
  const heroResetOrbitOnArriveRef = useRef<boolean>(false);
  const heroFreeExploreRef = useRef<boolean>(false);
  const heroExternalProgressRef = useRef<React.MutableRefObject<number | null> | undefined>(
    heroProgressRef
  );
  heroExternalProgressRef.current = heroProgressRef;
  const qualityCfgRef = useRef<ResolvedQualityConfig>(resolveRenderQuality(qualityProfile, embedHero));
  const envRTRef = useRef<THREE.WebGLRenderTarget | null>(null);
  const isSoftwareRendererRef = useRef<boolean>(false);
  const activeDprRef = useRef<number>(1);
  const adaptiveDprRef = useRef<AdaptiveDprState | null>(null);
  const shadowThrottleRef = useRef<ShadowBakeThrottleState>(createShadowBakeThrottle());
  const isOrbitDraggingRef = useRef<boolean>(false);
  const needsRenderRef = useRef<boolean>(true);
  const shadowsDirtyRef = useRef<boolean>(true);
  const ensureDeferredReadyRef = useRef<(() => void) | null>(null);
  const deferredInitTimerRef = useRef<number>(0);
  const compiledGenRef = useRef<number>(0);
  const activeBurstUntilRef = useRef<number>(
    typeof performance !== 'undefined' ? performance.now() + (embedHero ? 450 : 2500) : 0
  );

  const markNeedsRender = useCallback((burstMs = 0) => {
    needsRenderRef.current = true;
    if (burstMs > 0 && typeof performance !== 'undefined') {
      activeBurstUntilRef.current = Math.max(
        activeBurstUntilRef.current,
        performance.now() + burstMs
      );
    }
  }, []);

  const markShadowsDirty = useCallback(() => {
    shadowsDirtyRef.current = true;
    needsRenderRef.current = true;
  }, []);

  const bumpActivity = useCallback((durationMs = 1100) => {
    needsRenderRef.current = true;
    if (durationMs > 0 && typeof performance !== 'undefined') {
      activeBurstUntilRef.current = Math.max(
        activeBurstUntilRef.current,
        performance.now() + durationMs
      );
    }
  }, []);

  const heroBurstMs = useCallback((activeMs: number) => {
    const liveP = heroExternalProgressRef.current?.current ?? stateRef.current.heroProgress ?? 0;
    return stateRef.current.embedHero && liveP < 0.05 ? 350 : activeMs;
  }, []);

  const latestState = {
    compiled, smartState, theme, weather, solarHour: effectiveSolarHour, translucentMode, wallMode,
    showEdges, showAnnotations, mepHighlight, showWifiCoverage, layers, selectedItemId,
    selectedSmartDevice, focusPointMm, onSelectItem, onSelectSmartDevice, onSelectRoom,
    onViewDimensionChange, embedHero, heroProgress, standby, warmupBeforeMorph,
  };
  const stateRef = useRef(latestState);
  stateRef.current = latestState;

  const ensureStudioEnvReady = useCallback(() => {
    if (envRTRef.current || !rendererRef.current || !sceneRef.current) return false;
    const studioEnv = createArchitecturalStudioEnvironment(rendererRef.current);
    sceneRef.current.environment = studioEnv.texture;
    sceneRef.current.environmentIntensity = resolveStudioEnvIntensity(stateRef.current.theme, 0.28);
    envRTRef.current = studioEnv.renderTarget;
    return true;
  }, []);

  const precompileCurrentScene = useCallback((options?: { force?: boolean }) => {
    if (!rendererRef.current || !sceneRef.current || !cameraRef.current) return;
    const morphActive = Boolean(blueprintMorphRef.current?.isActive());
    const decision = shouldAllowScenePrecompile({
      morphActive,
      warmingUp: morphWarmupActiveRef.current,
      force: options?.force,
    });
    if (!decision.allowNow) {
      if (decision.deferUntilAfterMorph) {
        deferredPrecompileAfterMorphRef.current = true;
      }
      return;
    }
    const t0 = performance.now();
    try { rendererRef.current.compile(sceneRef.current, cameraRef.current); } catch { /* headless */ }
    precompileMsRef.current = Number((performance.now() - t0).toFixed(1));
    precompileCountRef.current += 1;
    if (morphActive) {
      precompileCountDuringMorphRef.current += 1;
    }
    hasTailGlbSwappedAfterPrecompileRef.current = false;
    deferredPrecompileAfterMorphRef.current = false;
  }, []);

  const yieldBreathingAndExit2D = useCallback((exitMorphInStandalone = true) => {
    breathingPermYieldedRef.current = true;
    breathingActiveRef.current = false;
    if (exitMorphInStandalone && !stateRef.current.embedHero && (blueprintMorphRef.current?.isActive() || viewDimensionRef.current === '2d')) {
      blueprintMorphRef.current?.skip(builtRef.current, '3d');
      stateRef.current.onViewDimensionChange?.('3d');
    }
  }, []);

  const camAnimRef = useRef<{
    active: boolean;
    startPos: THREE.Vector3;
    startTarget: THREE.Vector3;
    startFov: number;
    pos: THREE.Vector3;
    target: THREE.Vector3;
    fov: number;
    startTimeMs: number;
    durationMs: number;
  }>({
    active: false,
    startPos: new THREE.Vector3(),
    startTarget: new THREE.Vector3(),
    startFov: 32,
    pos: new THREE.Vector3(),
    target: new THREE.Vector3(),
    fov: 32,
    startTimeMs: 0,
    durationMs: 1180,
  });

  const startCameraFlight = useCallback(
    (destPos: THREE.Vector3, destTarget: THREE.Vector3, destFov: number, durationMs = 1180) => {
      const cam = cameraRef.current;
      const ctrl = controlsRef.current;
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      camAnimRef.current = {
        active: true,
        startPos: cam ? cam.position.clone() : destPos.clone(),
        startTarget: ctrl ? ctrl.target.clone() : destTarget.clone(),
        startFov: cam ? cam.fov : destFov,
        pos: destPos.clone(),
        target: destTarget.clone(),
        fov: destFov,
        startTimeMs: now,
        durationMs,
      };
    },
    []
  );

  // 1. 初始化 Three.js 场景与真实物理日照/天气自适应渲染循环
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const quality = qualityCfgRef.current;
    const scene = new THREE.Scene();
    sceneRef.current = scene;

    let cachedVpW = container.clientWidth || window.innerWidth;
    let cachedVpH = container.clientHeight || window.innerHeight;

    const camera = new THREE.PerspectiveCamera(32, cachedVpW / Math.max(1, cachedVpH), 0.4, 160);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      stencil: false,
      powerPreference: 'high-performance',
    });
    const isSoftware = detectSoftwareWebGLRenderer(renderer);
    isSoftwareRendererRef.current = isSoftware;
    const initialDprState = createAdaptiveDprState(
      window.devicePixelRatio || 1,
      quality,
      isSoftware,
      stateRef.current.embedHero
    );
    adaptiveDprRef.current = initialDprState;
    activeDprRef.current = initialDprState.currentDpr;
    renderer.setPixelRatio(initialDprState.currentDpr);
    renderer.setSize(cachedVpW, cachedVpH);
    renderer.shadowMap.enabled = true;
    // 硬件 GPU 启用 PCFSoftShadowMap 1024² 柔边阴影，仅软件光栅化降级为 PCFShadowMap
    renderer.shadowMap.type = isSoftware ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const ensureEnvironmentReady = () => {
      if (ensureStudioEnvReady()) markNeedsRender();
    };
    if (!stateRef.current.embedHero) {
      if (stateRef.current.standby) {
        standbyEnvWarmupTimerRef.current = window.setTimeout(() => {
          standbyEnvWarmupTimerRef.current = 0;
          if (!disposed) ensureEnvironmentReady();
        }, 16);
      } else {
        ensureEnvironmentReady();
      }
    }

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.065;
    controls.maxPolarAngle = Math.PI / 2 - 0.05;
    controls.minPolarAngle = 0.08;
    controls.minDistance = 0.75;
    controls.maxDistance = 110;
    controlsRef.current = controls;

    const yieldBreathingPermanently = () => {
      breathingPermYieldedRef.current = true;
      breathingActiveRef.current = false;
    };

    const stopAnim = () => {
      isOrbitDraggingRef.current = true;
      camAnimRef.current.active = false;
      yieldBreathingPermanently();
      if (stateRef.current.embedHero && smoothedHeroProgressRef.current >= 0.94) {
        heroUserOrbitRef.current = true;
      }
      const morph = blueprintMorphRef.current;
      if (morph?.isActive()) {
        morph.skip(builtRef.current, morph.getViewMode());
      }
      bumpActivity(2400);
    };
    const onControlEnd = () => {
      isOrbitDraggingRef.current = false;
      bumpActivity(600);
    };
    const onControlChange = () => {
      bumpActivity(1400);
    };
    controls.addEventListener('start', stopAnim);
    controls.addEventListener('end', onControlEnd);
    controls.addEventListener('change', onControlChange);

    const hemi = new THREE.HemisphereLight(0xb4b8c0, 0x16171a, 0.56);
    hemi.position.set(0, 24, 0);
    scene.add(hemi);
    hemiLightRef.current = hemi;

    const keyLight = new THREE.DirectionalLight(0xfafbfc, 0.62);
    keyLight.castShadow = true;
    const effectiveShadowSize = isSoftware ? Math.min(1024, quality.shadowMapSize) : quality.shadowMapSize;
    keyLight.shadow.mapSize.set(effectiveShadowSize, effectiveShadowSize);
    keyLight.shadow.radius = quality.shadowRadius;
    keyLight.shadow.bias = -0.00045;
    keyLight.shadow.normalBias = 0.032;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 68;
    scene.add(keyLight);
    scene.add(keyLight.target);
    keyLightRef.current = keyLight;

    const fillLight = new THREE.DirectionalLight(0xc9d1dc, 0.22);
    fillLight.position.set(-14, 10, -10);
    scene.add(fillLight);
    fillLightRef.current = fillLight;

    const rimLight = new THREE.DirectionalLight(0xffffff, 0.28);
    rimLight.position.set(0, 9, -18);
    scene.add(rimLight);
    rimLightRef.current = rimLight;

    const groundGeo = new THREE.CircleGeometry(34, 48);
    const groundMat = new THREE.ShadowMaterial({ opacity: 0.5 });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.36;
    ground.receiveShadow = true;
    scene.add(ground);
    groundPlaneRef.current = ground;

    const materials = createWhiteModelMaterials(stateRef.current.theme, {
      slimMaterials: stateRef.current.embedHero,
    });
    if (stateRef.current.embedHero) {
      materials.setTranslucentBlend?.(curTranslucentFactorRef.current);
    } else {
      materials.setTranslucentMode(stateRef.current.translucentMode);
    }
    materialsRef.current = materials;

    const raycaster = new THREE.Raycaster();
    // 禁用默认 1m 的 Line 射线容差，防止物体轮廓 LineSegments 在 1 米外误吸点击
    raycaster.params.Line.threshold = 0.01;
    // 允许射线命中 Layer 2 上的隐形交互热区（相机默认仅渲染 Layer 0，零 Draw Call 开销）
    raycaster.layers.enable(2);
    const pointerDownPos = new THREE.Vector2();
    const pointerNdc = new THREE.Vector2();
    const pickablesBuf: THREE.Object3D[] = [];
    let isPointerDragging = false;
    let lastHoverCheckMs = 0;

    const collectPickables = (): THREE.Object3D[] => {
      pickablesBuf.length = 0;
      const smartFx = smartEffectsRef.current;
      if (smartFx) {
        const list = smartFx.getInteractivePickables();
        for (let i = 0; i < list.length; i++) pickablesBuf.push(list[i]);
      }
      const built = builtRef.current;
      if (built) {
        const openList = built.getOpeningPickables();
        for (let i = 0; i < openList.length; i++) pickablesBuf.push(openList[i]);
        const linkedVehicles = stateRef.current.smartState.vehicles;
        for (const { group, resolved } of built.itemGroups.values()) {
          const isLinkedVehicle =
            resolved.asset.id === 'car_sedan' &&
            linkedVehicles.some((v) => v.itemId === resolved.spec.id);
          if (group.visible && (group.userData?.interactiveDevice === true || isLinkedVehicle)) {
            pickablesBuf.push(group);
          }
        }
      }
      const poweredResFx = poweredResidenceFxRef.current;
      if (poweredResFx && poweredResFx.root.visible) {
        pickablesBuf.push(poweredResFx.root);
      }
      return pickablesBuf;
    };

    const resolveRaycastTarget = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      pointerNdc.set(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1
      );
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(collectPickables(), true);
      const built = builtRef.current;

      let ambientFallback:
        | {
            kind: 'smart_device';
            device: SelectedSmartDevice;
          }
        | null = null;

      for (const hit of hits) {
        // 仅允许命中真实 Mesh（实体或设备隐形热区），严格过滤边缘线 LineSegments
        if (!(hit.object instanceof THREE.Mesh)) continue;
        let cur: THREE.Object3D | null = hit.object;
        while (cur) {
          if (cur.userData?.selectableType === 'smart_device' && cur.userData.entityId) {
            const dev: SelectedSmartDevice = {
              kind: cur.userData.deviceKind as SmartInteractiveKind,
              entityId: cur.userData.entityId as string,
              segmentName: cur.userData.segmentName as string | undefined,
              itemId: cur.userData.itemId as string | undefined,
            };
            // 吊顶灯带 / 无主灯 / 地暖等大范围透明热区不抢占其下方真实硬件设备的直点命中
            if (
              dev.kind === 'light_strip' ||
              dev.kind === 'no_main_light' ||
              dev.kind === 'floor_heating' ||
              dev.kind === 'hazard'
            ) {
              if (!ambientFallback) {
                ambientFallback = { kind: 'smart_device' as const, device: dev };
              }
              break;
            }
            return {
              kind: 'smart_device' as const,
              device: dev,
            };
          }
          if (
            cur.userData?.selectableType === 'item' &&
            cur.userData.itemId &&
            built
          ) {
            const entry = built.itemGroups.get(cur.userData.itemId as string);
            const isLinkedVehicle =
              entry?.resolved.asset.id === 'car_sedan' &&
              stateRef.current.smartState.vehicles.some((v) => v.itemId === entry.resolved.spec.id);
            if (
              entry &&
              entry.group.visible &&
              (cur.userData.interactiveDevice === true || isLinkedVehicle)
            ) {
              return { kind: 'item' as const, resolved: entry.resolved };
            }
          }
          cur = cur.parent;
        }
      }
      return ambientFallback;
    };

    // 资产级统一三态交互特效层（高对比发光轮廓框 + 呼吸定位环 + 点击双圈扩散波纹 + 机身闪光 + 弹性微动）
    const interactionFx = createSceneInteractionFxOverlay(scene);
    interactionFxRef.current = interactionFx;
    const openingOpenMap = new Map<string, boolean | number>();
    let openingsAnimating = false;
    let vehiclesAnimating = false;

    const resolveTargetMeta = (
      target: NonNullable<ReturnType<typeof resolveRaycastTarget>>
    ): { hostObj: SceneInteractionHostTarget; accentColor: number; title: string; hint: string } => {
      const built = builtRef.current;
      const smartFx = smartEffectsRef.current;
      const curSmart = stateRef.current.smartState;
      if (target.kind === 'item') {
        const hostObj = collectItemHostTargets(built, target.resolved.spec.id);
        const fallbackTitle = target.resolved.spec.label || target.resolved.asset.nameZh;
        if (target.resolved.asset.id === 'car_sedan') {
          const veh = curSmart.vehicles.find((v) => v.itemId === target.resolved.spec.id);
          return { hostObj, accentColor: 0x22e5a8, title: veh?.name ?? fallbackTitle, hint: '点击打开 3D 车家特写与充能联动' };
        }
        const fxSpec = target.resolved.asset.poweredFx ?? getPoweredFxSpec(target.resolved.asset.id);
        return { hostObj, accentColor: fxSpec?.accentColor ?? 0x38bdf8, title: fallbackTitle, hint: fxSpec?.actionHintZh ?? '点击切换设备状态' };
      }
      const { kind, entityId, itemId } = target.device;
      const opId = entityId.replace(/^(lock|contact|curtain)_/, '');
      const hostObj =
        (itemId ? built?.itemGroups.get(itemId)?.group : null) ??
        built?.architecture.group.getObjectByName(`opening_pivot_${opId}`) ??
        smartFx?.getDeviceObject(kind, entityId) ??
        null;
      const mk = (accentColor: number, title: string, hint: string) => ({ hostObj, accentColor, title, hint });
      if (kind === 'curtain') {
        const c = curSmart.curtains.find((x) => x.id === entityId || x.openingId === entityId);
        return mk(0xfbbf24, c?.name ?? '电动窗帘', c && c.openPercent > 50 ? '点击静音合拢窗帘' : '点击平滑拉开窗帘');
      }
      if (kind === 'lock') {
        const l = curSmart.security.locks.find((x) => x.id === entityId) ?? curSmart.security.locks[0];
        return mk(0x34d399, l?.name ?? '智能入户门锁', l?.locked ? '点击开锁并推开入户门' : '点击关闭并反锁入户门');
      }
      if (kind === 'contact') {
        const ct = curSmart.security.contacts.find((x) => x.id === entityId || x.openingId === entityId);
        return mk(0x34d399, ct?.name ?? '智能门窗', ct?.open ? '点击关闭门窗' : '点击平滑开启门窗');
      }
      if (kind === 'ac_unit') {
        const ac = curSmart.acs.find((x) => x.id === entityId || x.roomId === entityId);
        return mk(ac?.mode === 'heat' ? 0xfb923c : 0x38bdf8, ac?.name ?? '智能空调', ac?.on ? '点击关闭空调送风' : '点击开启空调送风');
      }
      if (kind === 'garage_door') {
        const gd = curSmart.garageDoors.find((d) => d.id === entityId || d.openingId === entityId) ?? curSmart.garageDoors[0];
        return mk(0x22e5a8, gd?.name ?? '电动卷帘车库门', gd && gd.openPercent > 50 ? '点击关闭车库门' : '点击升起车库门');
      }
      if (kind === 'camera') {
        const cam = curSmart.security.cameras.find((c) => c.id === entityId || (itemId && c.itemId === itemId)) ?? curSmart.security.cameras[0];
        return mk(0x22e5a8, cam?.name ?? '智能安防摄像头', cam?.on ? '点击切换隐私休眠并查看特写' : '点击开启扇形巡检扫描');
      }
      if (kind === 'floor_heating') {
        const fh = curSmart.floorHeating.find((f) => f.id === entityId || f.roomId === entityId) ?? curSmart.floorHeating[0];
        return mk(0xfb923c, fh?.name ?? '全屋水地暖分区', fh?.on ? '点击关闭分区地暖' : '点击开启分区地暖');
      }
      if (kind === 'light_strip' || kind === 'no_main_light') {
        return mk(0xfde047, kind === 'light_strip' ? '智能氛围灯带' : '无主灯照明组', '点击切换照明状态');
      }
      return mk(0x38bdf8, '智能用电设备', '点击交互体验');
    };

    const hideHoverTip = () => {
      if (hoverTipRef.current) {
        hoverTipRef.current.style.opacity = '0';
        hoverTipRef.current.style.visibility = 'hidden';
      }
    };

    let tipTitleNode: Element | null = null;
    let tipHintNode: Element | null = null;

    const showHoverTip = (clientX: number, clientY: number, title: string, hint: string) => {
      const tip = hoverTipRef.current;
      const rootEl = containerRef.current;
      if (!tip || !rootEl) return;
      if (!tipTitleNode || !tip.contains(tipTitleNode)) {
        tipTitleNode = tip.querySelector('[data-role="title"]');
        tipHintNode = tip.querySelector('[data-role="hint"]');
      }
      const rect = rootEl.getBoundingClientRect();
      const x = Math.max(12, Math.min(rect.width - 210, clientX - rect.left + 16));
      const y = Math.max(12, Math.min(rect.height - 64, clientY - rect.top - 48));
      if (tipTitleNode) tipTitleNode.textContent = title;
      if (tipHintNode) tipHintNode.textContent = hint;
      tip.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
      tip.style.visibility = 'visible';
      tip.style.opacity = '1';
    };

    const clearHover = (renderMs = 0) => {
      if (interactionFx.getHoverActive()) {
        interactionFx.setHoverTarget(null);
        if (renderMs > 0) markNeedsRender(renderMs);
      }
      hideHoverTip();
    };
    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos.set(e.clientX, e.clientY);
      if (directorLockedRef.current) return;
      isPointerDragging = true;
      yieldBreathingPermanently();
      clearHover();
      bumpActivity(2000);
    };
    const onCanvasWheel = () => {
      if (directorLockedRef.current) return;
      if (!stateRef.current.embedHero || heroFreeExploreRef.current) yieldBreathingPermanently();
    };
    const onPointerLeave = () => clearHover(120);
    const onPointerMove = (e: PointerEvent) => {
      if (isPointerDragging) {
        renderer.domElement.style.cursor = 'grabbing';
        clearHover();
        return;
      }
      const now = performance.now();
      if (now - lastHoverCheckMs < 60) return;
      lastHoverCheckMs = now;
      const target = resolveRaycastTarget(e.clientX, e.clientY);
      renderer.domElement.style.cursor = target ? 'pointer' : 'grab';
      if (target) {
        const meta = resolveTargetMeta(target);
        if (meta.hostObj) {
          interactionFx.setHoverTarget(meta.hostObj, meta.accentColor);
          showHoverTip(e.clientX, e.clientY, meta.title, meta.hint);
          markNeedsRender(220);
          return;
        }
      }
      clearHover(120);
    };
    const onPointerUp = (e: PointerEvent) => {
      isPointerDragging = false;
      renderer.domElement.style.cursor = 'grab';
      if (e.button !== 0 || Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) > 6) return;
      const hit = resolveRaycastTarget(e.clientX, e.clientY);
      if (!hit) {
        stateRef.current.onSelectItem(null);
        stateRef.current.onSelectSmartDevice?.(null);
        return;
      }
      const meta = resolveTargetMeta(hit);
      if (meta.hostObj) {
        builtRef.current?.setSettledBatchEnabled?.(false);
        interactionFx.triggerClickPulse(meta.hostObj, meta.accentColor);
        markNeedsRender(650);
      }
      stateRef.current.onSelectItem(hit.kind === 'item' ? hit.resolved : null);
      stateRef.current.onSelectSmartDevice?.(hit.kind === 'smart_device' ? hit.device : null);
    };
    renderer.domElement.style.cursor = 'grab';
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);
    renderer.domElement.addEventListener('wheel', onCanvasWheel, { passive: true });

    const resizeObserver = new ResizeObserver(() => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0) return;
      cachedVpW = w;
      cachedVpH = h;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      const capDpr = isSoftwareRendererRef.current
        ? 1.0
        : Math.min(window.devicePixelRatio || 1, qualityCfgRef.current.maxDpr);
      activeDprRef.current = Math.min(activeDprRef.current, capDpr);
      renderer.setPixelRatio(activeDprRef.current);
      renderer.setSize(w, h);
      markNeedsRender(600);
    });
    resizeObserver.observe(container);

    // 持久化 DOM 对象池（消除每帧 innerHTML 销毁重建与重复集合分配）
    const labelPool = new Map<string, PooledLabelNode>();
    const svgPool = new Map<string, PooledSvgNode>();
    const activeLabelIds = new Set<string>();
    const activeSvgIds = new Set<string>();
    const tagsBuf: ProjectedTag[] = [];

    const clearOverlayPools = () => {
      for (const node of labelPool.values()) node.el.remove();
      labelPool.clear();
      for (const node of svgPool.values()) {
        node.line.remove();
        node.dot.remove();
      }
      svgPool.clear();
    };

    const tempVec = new THREE.Vector3();
    let lastOverlayCacheKey = '';
    let lastLabelRootOpacity = '';
    let lastLabelRootDisplay = '';

    const updateAnnotationsOverlay = () => {
      const svg = svgOverlayRef.current, labelRoot = labelsContainerRef.current;
      if (!svg || !labelRoot) return;
      const { compiled: curCompiled, smartState: curSmart, showAnnotations: showAnn, mepHighlight: mepHi, selectedItemId: selId } = stateRef.current;
      const setRootVis = (display: string, opacity?: string) => {
        if (lastLabelRootDisplay !== display) { lastLabelRootDisplay = display; labelRoot.style.display = display; }
        if (opacity !== undefined && lastLabelRootOpacity !== opacity) { lastLabelRootOpacity = opacity; labelRoot.style.opacity = opacity; }
      };
      const morphStatus = blueprintMorphRef.current?.getStatus();
      const liveHeroProgress = heroExternalProgressRef.current?.current ?? stateRef.current.heroProgress;
      const isHeroScrub = stateRef.current.embedHero && liveHeroProgress !== null;
      if (morphStatus && (morphStatus.viewMode === '2d' || ((morphStatus.active || isHeroScrub) && morphStatus.annotationOpacity < 0.05))) {
        if (labelPool.size > 0 || svgPool.size > 0) clearOverlayPools();
        setRootVis('none', '0');
        lastOverlayCacheKey = 'hidden';
        return;
      }
      setRootVis('', morphStatus && (morphStatus.active || isHeroScrub) ? morphStatus.annotationOpacity.toFixed(2) : '1');
      if (!showAnn && !selId && !mepHi) {
        if (labelPool.size > 0 || svgPool.size > 0) clearOverlayPools();
        setRootVis('none');
        lastOverlayCacheKey = 'off';
        return;
      }

      const w = cachedVpW, h = cachedVpH;
      let smartSig = `${showAnn ? 1 : 0}|${mepHi ? 1 : 0}|${selId ?? ''}|${curSmart.security.activeAlert?.roomId ?? ''}`;
      if (showAnn && !mepHi) {
        for (const r of curCompiled.roomMetrics) {
          const env = curSmart.rooms[r.id];
          smartSig += `|${r.id}:${env ? env.tempC.toFixed(1) : ''}:${curSmart.lights.some((l) => l.roomId === r.id && l.on) ? 1 : 0}${curSmart.acs.some((a) => a.roomId === r.id && a.on) ? 1 : 0}`;
        }
      }
      const camCacheKey = `${w}x${h}|${camera.position.x.toFixed(3)},${camera.position.y.toFixed(3)},${camera.position.z.toFixed(3)}|${controls.target.x.toFixed(3)},${controls.target.y.toFixed(3)},${controls.target.z.toFixed(3)}|${camera.fov.toFixed(2)}|${smartSig}`;
      if (camCacheKey === lastOverlayCacheKey) return;
      lastOverlayCacheKey = camCacheKey;
      const tags = tagsBuf;
      tags.length = 0;

      const projectPoint = (wx: number, wy: number, wz: number, liftPx: number) => {
        tempVec.set(wx, wy, wz).project(camera);
        if (tempVec.z < -1 || tempVec.z > 1) return null;
        const sx = (tempVec.x * 0.5 + 0.5) * w, sy = (-tempVec.y * 0.5 + 0.5) * h;
        return sx < 36 || sx > w - 36 || sy < 56 || sy > h - 48
          ? null
          : { anchorX: sx, anchorY: sy, labelX: sx, labelY: Math.max(66, sy - liftPx) };
      };

      if (showAnn && !mepHi) {
        for (const r of curCompiled.roomMetrics) {
          const isAlertRoom = curSmart.security.activeAlert?.roomId === r.id;
          if (!ROOFTOP_TYPES.has(r.type) && !isAlertRoom) continue;
          const p = projectPoint(mm(r.centroidMm[0]), mm(Math.min(r.ceilingHeightMm, 2500)) + 0.14, mm(r.centroidMm[1]), 0);
          if (!p) continue;
          const roomEnv = curSmart.rooms[r.id];
          tags.push({
            id: `room_${r.id}`, kind: 'rooftop', roomId: r.id, title: r.name,
            tempText: roomEnv ? `${roomEnv.tempC.toFixed(1)}°` : undefined,
            lit: curSmart.lights.some((l) => l.roomId === r.id && l.on),
            acActive: curSmart.acs.some((a) => a.roomId === r.id && a.on),
            alert: isAlertRoom, ...p,
          });
        }
      }
      if (mepHi) {
        const built = builtRef.current;
        for (const item of curCompiled.resolvedItems) {
          if (item.asset.category !== 'mep' || item.asset.mountType === 'ceiling') continue;
          if (Number(item.spec.params?.eeveeStripSegmentIndex ?? 0) > 0) continue;
          if (built?.itemGroups.get(item.spec.id)?.group.visible === false) continue;
          const p = projectPoint(mm(item.worldCenterMm.x), mm(item.worldCenterMm.y), mm(item.worldCenterMm.z), 44);
          if (p) tags.push({ id: `mep_${item.spec.id}`, kind: 'mep', title: item.spec.label ?? item.asset.nameZh, subtitle: `H=${Math.round(item.elevationMm)}mm`, ...p });
        }
      }
      if (selId) {
        const sel = curCompiled.resolvedItems.find((i) => i.spec.id === selId);
        const p = sel && projectPoint(mm(sel.worldCenterMm.x), mm(sel.worldCenterMm.y + sel.size.height * 0.35), mm(sel.worldCenterMm.z), 52);
        const segCount = Number(sel?.spec.params?.eeveeStripSegmentCount ?? 1);
        const totalLenMm = Number(sel?.spec.params?.eeveeStripLengthMm ?? 0);
        const selSub =
          sel && sel.asset.id === 'light_strip_bar' && totalLenMm > 0
            ? segCount > 1
              ? `${Math.round(totalLenMm)}mm · ${segCount}段`
              : `${Math.round(totalLenMm)}mm`
            : sel
              ? `${sel.size.width}×${sel.size.depth}×${sel.size.height}`
              : '';
        if (sel && p) tags.push({ id: `sel_${sel.spec.id}`, kind: 'selected', title: sel.spec.label ?? sel.asset.nameZh, subtitle: selSub, ...p });
      }

      tags.sort((a, b) => a.labelX - b.labelX);
      for (let i = 1; i < tags.length; i++) {
        for (let j = Math.max(0, i - 3); j < i; j++) {
          if (Math.abs(tags[i].labelX - tags[j].labelX) < 96 && Math.abs(tags[i].labelY - tags[j].labelY) < 34) {
            tags[i].labelY = Math.max(64, tags[j].labelY - 36);
          }
        }
      }

      activeLabelIds.clear();
      activeSvgIds.clear();
      const mkSpan = (cls?: string) => { const s = document.createElement('span'); if (cls) s.className = cls; return s; };
      for (const t of tags) {
        activeLabelIds.add(t.id);
        const qx = isOrbitDraggingRef.current ? Math.round(t.labelX) : Math.round(t.labelX * 2) / 2;
        const qy = isOrbitDraggingRef.current ? Math.round(t.labelY) : Math.round(t.labelY * 2) / 2;
        const posKey = `${qx},${qy}`;
        let pooled = labelPool.get(t.id);
        if (!pooled || pooled.kind !== t.kind) {
          pooled?.el.remove();
          const el = document.createElement(t.kind === 'rooftop' ? 'button' : 'div');
          if (t.kind === 'rooftop') {
            (el as HTMLButtonElement).type = 'button';
            el.dataset.roomId = t.roomId ?? '';
            el.append(mkSpan(), mkSpan('roof-room'), mkSpan('roof-temp'));
          } else {
            el.append(mkSpan('callout-title'), mkSpan('callout-sub'));
          }
          labelRoot.appendChild(el);
          pooled = { el, kind: t.kind, contentKey: '', posKey: '' };
          labelPool.set(t.id, pooled);
        }
        const contentKey = t.kind === 'rooftop'
          ? `r|${t.roomId ?? ''}|${t.title}|${t.tempText ?? ''}|${t.alert ? 1 : 0}|${t.acActive ? 1 : 0}|${t.lit ? 1 : 0}`
          : `c|${t.kind}|${t.title}|${t.subtitle ?? ''}`;
        if (pooled.contentKey !== contentKey) {
          pooled.contentKey = contentKey;
          if (t.kind === 'rooftop') {
            pooled.el.dataset.roomId = t.roomId ?? '';
            const tone = t.alert ? 'alert' : t.acActive ? 'cool' : t.lit ? 'warm' : '';
            pooled.el.className = tone ? `rooftop-temp-pill is-${tone}` : 'rooftop-temp-pill';
            (pooled.el.children[0] as HTMLElement).className = tone ? `roof-dot ${tone}` : 'roof-dot';
            (pooled.el.children[1] as HTMLElement).textContent = t.title;
            const tempSpan = pooled.el.children[2] as HTMLElement;
            tempSpan.textContent = t.tempText ?? '';
            tempSpan.style.display = t.tempText ? '' : 'none';
          } else {
            pooled.el.className = t.kind === 'selected' ? 'callout-pill callout-selected' : 'callout-pill callout-mep';
            (pooled.el.children[0] as HTMLElement).textContent = t.title;
            const subSpan = pooled.el.children[1] as HTMLElement;
            subSpan.textContent = t.subtitle ?? '';
            subSpan.style.display = t.subtitle ? '' : 'none';
          }
        }
        if (pooled.posKey !== posKey) {
          pooled.posKey = posKey;
          pooled.el.style.transform = `translate3d(${qx}px, ${qy}px, 0) translate(-50%, ${t.kind === 'rooftop' ? '-50%' : '-100%'})`;
        }
        if (t.kind !== 'rooftop') {
          activeSvgIds.add(t.id);
          const ax = Math.round(t.anchorX * 2) / 2, ay = Math.round(t.anchorY * 2) / 2;
          const svgPosKey = `${ax},${ay},${qx},${qy}`;
          let svgNode = svgPool.get(t.id);
          if (!svgNode) {
            const line = document.createElementNS(SVG_NS, 'line');
            line.setAttribute('stroke', 'rgba(56, 189, 248, 0.85)');
            line.setAttribute('stroke-width', '1');
            line.setAttribute('stroke-dasharray', '2,2');
            const dot = document.createElementNS(SVG_NS, 'circle');
            dot.setAttribute('r', '3.2');
            dot.setAttribute('fill', '#38bdf8');
            svg.append(line, dot);
            svgNode = { line, dot, posKey: '' };
            svgPool.set(t.id, svgNode);
          }
          if (svgNode.posKey !== svgPosKey) {
            svgNode.posKey = svgPosKey;
            svgNode.line.setAttribute('x1', String(ax)); svgNode.line.setAttribute('y1', String(ay));
            svgNode.line.setAttribute('x2', String(qx)); svgNode.line.setAttribute('y2', String(qy + 12));
            svgNode.dot.setAttribute('cx', String(ax)); svgNode.dot.setAttribute('cy', String(ay));
          }
        }
      }
      for (const [id, node] of labelPool.entries()) { if (!activeLabelIds.has(id)) { node.el.remove(); labelPool.delete(id); } }
      for (const [id, node] of svgPool.entries()) { if (!activeSvgIds.has(id)) { node.line.remove(); node.dot.remove(); svgPool.delete(id); } }
    };

    let rafId = 0;
    let disposed = false;
    let lastCamPosKey = '';
    let frameCounter = 0;
    let rafTickCount = 0;
    let renderedFrames = 0;
    let shadowBakes = 0;
    let dprResizeCount = 0;
    let lastFrameShadowPasses = 0;
    let ewmaRenderMs = 8;
    let prevSmoothedHeroP = -1;
    let prevSolarForShadow = curSolarHourRef.current;
    const startMs = performance.now();
    let prevRenderMs = startMs;

    const finalIsoPosVec = new THREE.Vector3();
    const finalIsoTargetVec = new THREE.Vector3();
    const breathingPosVec = new THREE.Vector3();
    const prevOrbitCamPos = new THREE.Vector3();
    const prevOrbitTarget = new THREE.Vector3();
    const solarBeamCtx: SolarBeamContext = {
      sunDir: new THREE.Vector3(0, 1, 0),
      elevationDeg: 0,
      colorHex: 0xffffff,
      intensity: 0,
      weatherFactor: 1,
    };

    const isPausedByViewport = () => !viewportActiveRef.current || !containerIntersectingRef.current;

    // 只读性能与投影探针（供基准测试、独立验收与相机居中校验采样 WebGL 指标，不改变任何渲染行为）
    const snapshotPerf = () => ({
      drawCalls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      programs: renderer.info.programs?.length ?? 0,
      loadedGlbCount: Math.max(builtRef.current?.getLoadedGlbCount() ?? 0, getLoadedGlbCount()),
      pausedByViewport: isPausedByViewport(),
      rafRunning: rafId !== 0,
      rafTickCount,
      breathingActive: breathingActiveRef.current,
      breathingYielded: breathingPermYieldedRef.current,
      directorCameraLocked: directorLockedRef.current,
      controlsEnabled: controls.enabled,
      activeCinemaPreset: cinemaCameraPresetRef.current ?? 'overview',
      dpr: Number(renderer.getPixelRatio().toFixed(2)),
      configuredMaxDpr: qualityCfgRef.current.maxDpr,
      shadowMapSize: keyLight.shadow.mapSize.x,
      shadowMapType:
        renderer.shadowMap.type === THREE.PCFSoftShadowMap ? 'PCFSoftShadowMap' : 'PCFShadowMap',
      isSoftwareRenderer: isSoftwareRendererRef.current,
      precompileMs: precompileMsRef.current,
      precompileCount: precompileCountRef.current,
      precompileCountDuringMorph: precompileCountDuringMorphRef.current,
      standby: stateRef.current.standby,
      warmingUp: morphWarmupActiveRef.current,
      sceneBuildCount: sceneBuildCountRef.current,
      builtPlanIds: [...builtPlanIdsRef.current],
      tailGlbDeferredCount: tailGlbDeferredCountRef.current,
      tailGlbQueueLength: tailGlbRevealQueueRef.current.length,
      morphActive: Boolean(blueprintMorphRef.current?.isActive()),
      morphProgress: Number((blueprintMorphRef.current?.getStatus().progress ?? 1).toFixed(3)),
      morphFrameStats: summarizeMorphFrameDeltas(morphFrameDeltasRef.current),
      canvasWidth: renderer.domElement.width,
      canvasHeight: renderer.domElement.height,
      renderedFrames,
      shadowBakes,
      shadowPassesPerFrame: lastFrameShadowPasses,
      ewmaRenderMs: Number(ewmaRenderMs.toFixed(1)),
      cameraGeoRebuilds: smartEffectsRef.current?.getCameraGeoRebuildCount?.() ?? 0,
      dprResizeCount,
      settledBatchActive: builtRef.current?.getSettledBatchStats?.().active ?? false,
      settledBatchToggleCount: builtRef.current?.getSettledBatchStats?.().toggleCount ?? 0,
    });

    const perfProbe = {
      snapshot: snapshotPerf,
      get triangles() { return renderer.info.render.triangles; },
      get drawCalls() { return renderer.info.render.calls; },
      get geometries() { return renderer.info.memory.geometries; },
      get textures() { return renderer.info.memory.textures; },
      get loadedGlbCount() { return Math.max(builtRef.current?.getLoadedGlbCount() ?? 0, getLoadedGlbCount()); },
      get pausedByViewport() { return isPausedByViewport(); },
      get renderedFrames() { return renderedFrames; },
      get rafTickCount() { return rafTickCount; },
      get breathingActive() { return breathingActiveRef.current; },
      get breathingYielded() { return breathingPermYieldedRef.current; },
      get activeCinemaPreset() { return cinemaCameraPresetRef.current ?? 'overview'; },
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
        return {
          built: countObj(builtRef.current?.root),
          architecture: countObj(builtRef.current?.architecture.group),
          smartFx: countObj(smartEffectsRef.current?.root),
          poweredResFx: countObj(poweredResidenceFxRef.current?.root),
          pedestal: countObj(pedestalRef.current?.root),
          weather: countObj(weatherRef.current?.root),
          morph: countObj(blueprintMorphRef.current?.root),
        };
      },
      getPoweredFxSnapshot: () => poweredResidenceFxRef.current?.getSnapshot() ?? {},
      getInteractiveItemPoint: (itemId: string) => {
        const entry = builtRef.current?.itemGroups.get(itemId);
        const w = cachedVpW || 1, h = cachedVpH || 1;
        if (!entry?.group.visible) return { itemId, visible: false, x: 0, y: 0, inViewport: false };
        camera.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(entry.group);
        return box.isEmpty() ? { itemId, visible: false, x: 0, y: 0, inViewport: false } : { itemId, visible: true, ...projectPointToViewport(box.getCenter(new THREE.Vector3()), camera, w, h) };
      },
      getSmartDevicePoint: (kind: SmartInteractiveKind, entityId: string) => {
        const built = builtRef.current, smartFx = smartEffectsRef.current;
        const w = cachedVpW || 1, h = cachedVpH || 1;
        const opId = entityId.replace(/^(lock|contact|curtain|garage_door)_/, '');
        const pivot = built?.architecture.group.getObjectByName(`opening_pivot_${opId}`) ?? null;
        const obj = ((kind === 'lock' || kind === 'contact' || kind === 'garage_door') ? pivot : null) ?? smartFx?.getDeviceObject(kind, entityId) ?? pivot;
        if (!obj?.visible) return { kind, entityId, visible: false, x: 0, y: 0, inViewport: false };
        camera.updateMatrixWorld(true);
        obj.updateMatrixWorld(true);
        const box = new THREE.Box3();
        obj.traverse((child) => { if (child instanceof THREE.Mesh && child.visible) box.expandByObject(child); });
        const center = box.isEmpty() ? obj.getWorldPosition(new THREE.Vector3()) : box.getCenter(new THREE.Vector3());
        return { kind, entityId, visible: true, ...projectPointToViewport(center, camera, w, h) };
      },
      getHeroBoundsScreenRect: () => {
        const w = cachedVpW || 1, h = cachedVpH || 1;
        camera.updateMatrixWorld(true);
        const box = new THREE.Box3();
        if (pedestalRef.current?.root) box.expandByObject(pedestalRef.current.root);
        if (builtRef.current?.architecture.group) box.expandByObject(builtRef.current.architecture.group);
        if (box.isEmpty()) return null;
        const xs = [box.min.x, box.max.x], ys = [box.min.y, box.max.y], zs = [box.min.z, box.max.z];
        const corners = xs.flatMap((x) => ys.flatMap((y) => zs.map((z) => new THREE.Vector3(x, y, z))));
        const exactPts = collectHeroSilhouettePoints(stateRef.current.compiled).map(([x, y, z]) => new THREE.Vector3(x, y, z));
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
        return {
          viewport: { width: w, height: h },
          silhouette: projectList(exactPts),
          box3: projectList(corners),
          camera: { pos: r3(camera.position), target: r3(controls.target), fov: Number(camera.fov.toFixed(2)), animActive: camAnimRef.current.active, userOrbit: heroUserOrbitRef.current },
        };
      },
    };
    if (typeof window !== 'undefined') {
      (window as unknown as Record<string, unknown>).__EEVEE_PERF__ = perfProbe;
      (window as unknown as Record<string, unknown>).__TWIN3D_PERF__ = perfProbe;
    }

    let skippedForStandbyOrWarmup = false;

    const animate = () => {
      if (disposed || document.hidden || isPausedByViewport()) {
        rafId = 0;
        return;
      }
      rafId = requestAnimationFrame(animate);
      rafTickCount += 1;

      const now = performance.now();
      const q = qualityCfgRef.current;
      const curState = stateRef.current;
      if (curState.standby || morphWarmupActiveRef.current) {
        skippedForStandbyOrWarmup = true;
        return;
      }
      if (skippedForStandbyOrWarmup) {
        prevRenderMs = now;
        skippedForStandbyOrWarmup = false;
      }
      const morph = blueprintMorphRef.current;
      const liveHeroProgress = heroExternalProgressRef.current?.current ?? curState.heroProgress;
      const isHeroScrub = curState.embedHero && liveHeroProgress !== null;
      const morphActiveNow = !isHeroScrub && Boolean(morph?.isActive());
      const heroScrubMoving =
        isHeroScrub &&
        (Math.abs((liveHeroProgress ?? 0) - smoothedHeroProgressRef.current) >= 0.0001 ||
          Math.abs(heroVelocityRef.current) >= 0.0001);
      const solarMoving = Math.abs(curSolarHourRef.current - curState.solarHour) > 0.008;
      const curPPreview = isHeroScrub ? smoothedHeroProgressRef.current : 1;
      const targetTranslucentFactor = !curState.translucentMode
        ? 0
        : isHeroScrub
          ? (() => {
              const u = Math.max(0, Math.min(1, (curPPreview - 0.24) / 0.14));
              return u * u * (3 - 2 * u);
            })()
          : 1;
      const translucentMoving =
        Math.abs(targetTranslucentFactor - curTranslucentFactorRef.current) > 0.004;
      const heroFxAllowed = !isHeroScrub || smoothedHeroProgressRef.current >= 0.72;
      const weatherAnimating = heroFxAllowed && curState.weather !== 'clear';
      const hasActiveSmartFx =
        heroFxAllowed &&
        (curState.smartState.acs.some((a) => a.on) ||
          curState.smartState.appliances?.some((a) => a.on) ||
          curState.smartState.evChargers?.some((ch) => ch.charging && ch.powerKw > 0) ||
          curState.smartState.garageDoors?.some((gd) => gd.openPercent > 5) ||
          curState.smartState.vehicles?.some(
            (v) =>
              v.presence === 'arriving' ||
              v.presence === 'departing' ||
              v.cabinPrecondition !== 'off' ||
              v.headlightsOn
          ) ||
          curState.smartState.floorHeating.some((f) => f.on) ||
          curState.smartState.floorHeatingPipeVisible ||
          curState.smartState.tvs.some((t) => t.on) ||
          curState.smartState.security.armMode === 'away_armed' ||
          (curState.smartState.security.cameras.some((c) => c.on) &&
            (isHeroScrub ? smoothedHeroProgressRef.current >= 0.72 : viewDimensionRef.current === '3d')) ||
          openingsAnimating ||
          vehiclesAnimating ||
          Boolean(builtRef.current?.hasSwimmingPool) ||
          curState.showWifiCoverage);
      const hasAlert = Boolean(curState.smartState.security.activeAlert);

      // 若用户提前滚动超过 2% 触发了 3D 演进，立即同步拉起延迟初始化的 3D 建筑/环境贴图/智能特效/天气系统，确保零闪现
      if (
        isHeroScrub &&
        ((liveHeroProgress ?? 0) > 0.02 || smoothedHeroProgressRef.current > 0.02) &&
        ensureDeferredReadyRef.current
      ) {
        ensureEnvironmentReady();
        ensureDeferredReadyRef.current();
      }

      const hasGlbFadeIn = glbFadeInsRef.current.length > 0 || tailGlbRevealQueueRef.current.length > 0;
      const canBreathNight =
        curState.theme === 'night' &&
        !directorLockedRef.current &&
        !breathingPermYieldedRef.current &&
        !camAnimRef.current.active &&
        !morphActiveNow &&
        !isPointerDragging &&
        !curState.focusPointMm &&
        (!isHeroScrub
          ? viewDimensionRef.current === '3d'
          : smoothedHeroProgressRef.current >= 0.99 && !heroUserOrbitRef.current);

      // 1. 交互态 / 原生满帧 (60/120fps ProMotion)：拖拽、滚轮演进、弧线飞镜、天光、透明墙与悬停/选中/点击脉冲特效
      const hasInteractionFx =
        interactionFx.getHoverActive() ||
        interactionFx.getSelectedActive() ||
        interactionFx.getActivePulseCount() > 0;
      const isInteractiveActive =
        morphActiveNow ||
        heroScrubMoving ||
        camAnimRef.current.active ||
        solarMoving ||
        translucentMoving ||
        isPointerDragging ||
        hasInteractionFx ||
        hasGlbFadeIn ||
        now < activeBurstUntilRef.current ||
        needsRenderRef.current;

      // 2. 氛围特效态：硬件 GPU 解除 30fps 限帧跑原生 60/120fps 满帧；仅软件光栅化做 30fps 保护；静止态严格 0 FPS
      const isAmbientFxActive = weatherAnimating || hasActiveSmartFx || hasAlert || canBreathNight;

      if (!isInteractiveActive) {
        if (isAmbientFxActive) {
          if (isSoftwareRendererRef.current && now - prevRenderMs < 33) {
            return;
          }
        } else if (q.idleFps <= 0) {
          // 真正按需渲染：静止态（如 0% 平面图或 100% 晴朗无动态特效静态 3D）彻底跳过 renderer.render → 0 FPS / 0 GPU！
          return;
        } else if (q.idleFps < 60) {
          const minIntervalMs = 1000 / q.idleFps;
          if (now - prevRenderMs < minIntervalMs) {
            return;
          }
        }
      }

      needsRenderRef.current = false;
      const dt = Math.min(0.08, Math.max(0.001, (now - prevRenderMs) / 1000));
      const elapsed = (now - startMs) / 1000;
      prevRenderMs = now;
      frameCounter += 1;

      const built = builtRef.current;
      if (built) {
        openingOpenMap.clear();
        for (const c of curState.smartState.security.contacts) {
          openingOpenMap.set(c.openingId, c.open);
        }
        for (const l of curState.smartState.security.locks) {
          if (!openingOpenMap.has(l.openingId)) {
            openingOpenMap.set(l.openingId, !l.locked);
          }
        }
        for (const gd of curState.smartState.garageDoors) {
          openingOpenMap.set(gd.openingId, gd.openPercent / 100);
        }
        openingsAnimating = built.syncOpeningStates(openingOpenMap, Math.min(0.28, dt * 8));
        if (curState.smartState.garageDoors.length > 0 && onGarageDoorPhysicalOpenRef.current) {
          for (const gd of curState.smartState.garageDoors) {
            const actualPct = built.getGarageDoorActualOpenFraction(gd.openingId) * 100;
            onGarageDoorPhysicalOpenRef.current(gd.openingId, actualPct);
          }
        }
        vehiclesAnimating = built.syncVehicleStates(curState.smartState.vehicles, dt, false);
        if (curState.smartState.vehicles.length > 0 && onVehicleDoorwayStatusesRef.current) {
          onVehicleDoorwayStatusesRef.current(built.getVehicleDoorwayStatuses());
        }
        built.syncEvChargerStates(curState.smartState.evChargers, elapsed);
      }
      const cx = mm(curState.compiled.boundsMm.centerX);
      const cz = mm(curState.compiled.boundsMm.centerY);
      const span = Math.max(
        mm(curState.compiled.boundsMm.width),
        mm(curState.compiled.boundsMm.depth),
        6
      );
      const viewportAspect = cachedVpW / Math.max(1, cachedVpH);
      if (isHeroScrub) {
        const heroPose = computeHeroIsoPose(curState.compiled, viewportAspect);
        finalIsoPosVec.copy(heroPose.pos);
        finalIsoTargetVec.copy(heroPose.target);
      } else {
        setStandaloneIsoVectors(curState.compiled, finalIsoPosVec, finalIsoTargetVec);
      }

      let morphSmartIgnition = 1;
      let isMorphRunning = false;
      let activeViewMode: ViewDimensionMode = '3d';
      if (morph && isHeroScrub) {
        const targetP = Math.max(0, Math.min(1, liveHeroProgress ?? 0));
        const x = smoothedHeroProgressRef.current - targetP;
        if (Math.abs(x) < 0.0001 && Math.abs(heroVelocityRef.current) < 0.0001) {
          smoothedHeroProgressRef.current = targetP;
          heroVelocityRef.current = 0;
        } else {
          // 临界阻尼弹簧（C¹ 速度连续、绝不硬截断，彻底消除宿主/iframe 双 rAF 拍频抖动）
          const omega = 16.0;
          const expTerm = Math.exp(-omega * dt);
          const v = heroVelocityRef.current;
          const nextX = (x + (v + omega * x) * dt) * expTerm;
          const nextV = (v - omega * (v + omega * x) * dt) * expTerm;
          smoothedHeroProgressRef.current = Math.max(0, Math.min(1, targetP + nextX));
          heroVelocityRef.current = nextV;
        }
        const curP = smoothedHeroProgressRef.current;
        if (curP < 0.94 && heroUserOrbitRef.current) {
          heroUserOrbitRef.current = false;
        }
        const mStatus = morph.applyHeroProgress(
          curP,
          curState.theme,
          built,
          camera,
          controls.target,
          finalIsoPosVec,
          finalIsoTargetVec,
          32,
          {
            aspect: viewportAspect,
            userOrbitOverride: heroUserOrbitRef.current,
            directorCameraLocked: directorLockedRef.current,
            pedestalRoot: pedestalRef.current?.root ?? null,
          }
        );
        isMorphRunning = false;
        activeViewMode = mStatus.viewMode;
        morphSmartIgnition = mStatus.smartIgnition;
      } else if (morph) {
        const mStatus = morph.update(
          dt,
          curState.theme,
          built,
          directorLockedRef.current ? null : camera,
          directorLockedRef.current ? null : controls.target,
          finalIsoPosVec,
          finalIsoTargetVec,
          32
        );
        isMorphRunning = mStatus.active;
        activeViewMode = mStatus.viewMode;
        morphSmartIgnition = mStatus.smartIgnition;
        if (morphBarRef.current) {
          morphBarRef.current.style.width = `${Math.round(mStatus.progress * 100)}%`;
        }
        const hudKey = `${mStatus.active}:${mStatus.viewMode}:${mStatus.direction}:${mStatus.stageId}`;
        if (hudKey !== lastMorphHudKeyRef.current) {
          lastMorphHudKeyRef.current = hudKey;
          setMorphHud({
            active: mStatus.active,
            viewMode: mStatus.viewMode,
            direction: mStatus.direction,
            stageId: mStatus.stageId,
            stageIndex: mStatus.stageIndex,
            stageLabel: mStatus.stageLabel,
          });
        }
      }

      // 2D 平面图静态模式下禁用旋转、左键改为图纸平移，还原真正 CAD 平面交互；3D 模式恢复自由旋转
      // 官网连续滚轮模式：仅在 3D 展示完整收尾 (p >= 0.96) 解锁完整自由探索（拖拽旋转 + 滚轮缩放 + 平移）
      // 导演锁镜期间严格禁用 OrbitControls（enabled/rotate/zoom/pan 全关），杜绝滚轮或拖拽抢镜
      const isHeroFreeExplore = isHeroScrub && smoothedHeroProgressRef.current >= 0.94;
      heroFreeExploreRef.current = isHeroFreeExplore;
      if (directorLockedRef.current) {
        if (controls.enabled) controls.enabled = false;
        if (controls.enableRotate) controls.enableRotate = false;
        if (controls.enableZoom) controls.enableZoom = false;
        if (controls.enablePan) controls.enablePan = false;
      } else {
        if (!controls.enabled) controls.enabled = true;
        const allowRotateNow = isHeroScrub
          ? isHeroFreeExplore
          : !(!isMorphRunning && activeViewMode === '2d');
        if (controls.enableRotate !== allowRotateNow) {
          controls.enableRotate = allowRotateNow;
          controls.mouseButtons.LEFT = allowRotateNow ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN;
        }
        const allowZoomPanNow = isHeroScrub ? isHeroFreeExplore : true;
        if (controls.enableZoom !== allowZoomPanNow) {
          controls.enableZoom = allowZoomPanNow;
        }
        if (controls.enablePan !== allowZoomPanNow) {
          controls.enablePan = allowZoomPanNow;
        }
      }

      // 球坐标弧线飞镜（easeInOutQuint，绕户型优雅滑行，彻底杜绝直线穿墙）
      if ((!isMorphRunning || camAnimIsDirectorRef.current) && camAnimRef.current.active) {
        const anim = camAnimRef.current;
        const minDur = camAnimIsDirectorRef.current ? 16 : 120;
        const rawT = Math.max(0, Math.min(1, (now - anim.startTimeMs) / Math.max(minDur, anim.durationMs)));
        const easedT =
          rawT < 0.5
            ? 16 * rawT * rawT * rawT * rawT * rawT
            : 1 - Math.pow(-2 * rawT + 2, 5) / 2;
        tweenCameraSpherical(
          camera,
          controls.target,
          anim.startPos,
          anim.startTarget,
          anim.startFov,
          anim.pos,
          anim.target,
          anim.fov,
          easedT
        );
        if (rawT >= 1) {
          if (camAnimIsDirectorRef.current) {
            camera.position.copy(anim.pos);
            controls.target.copy(anim.target);
            if (Math.abs(camera.fov - anim.fov) > 1e-3) {
              camera.fov = anim.fov;
              camera.updateProjectionMatrix();
            }
            camera.lookAt(anim.target);
            camera.updateMatrixWorld(true);
            camAnimIsDirectorRef.current = false;
          }
          anim.active = false;
          if (heroResetOrbitOnArriveRef.current) {
            heroResetOrbitOnArriveRef.current = false;
            heroUserOrbitRef.current = false;
          }
        }
      }

      // 墙面水晶透明平滑插值过渡（0.78 -> 0.94 随墙体成型柔化显现，点击开关同样 ~0.45s 丝滑渐变）
      const transNext =
        Math.abs(targetTranslucentFactor - curTranslucentFactorRef.current) < 0.003
          ? targetTranslucentFactor
          : curTranslucentFactorRef.current +
            (targetTranslucentFactor - curTranslucentFactorRef.current) *
              (1 - Math.exp(-8.5 * dt));
      if (Math.abs(transNext - curTranslucentFactorRef.current) > 0.0005) {
        curTranslucentFactorRef.current = transNext;
        materialsRef.current?.setTranslucentBlend?.(transNext);
      }

      // 采样 2D→3D 入场动画帧间隔，并在动画结束时补烘终帧精影与延后编译尾包 Shader
      if (isMorphRunning) {
        if (!wasMorphActiveRef.current) {
          wasMorphActiveRef.current = true;
          morphFrameDeltasRef.current = [];
          lastMorphFrameNowRef.current = now;
        } else if (lastMorphFrameNowRef.current > 0) {
          if (morphFrameDeltasRef.current.length < 300) {
            morphFrameDeltasRef.current.push(Number((now - lastMorphFrameNowRef.current).toFixed(2)));
          }
          lastMorphFrameNowRef.current = now;
        }
      } else if (wasMorphActiveRef.current) {
        wasMorphActiveRef.current = false;
        lastMorphFrameNowRef.current = 0;
        shadowsDirtyRef.current = true;
        if (
          deferredPrecompileAfterMorphRef.current &&
          hasTailGlbSwappedAfterPrecompileRef.current &&
          tailGlbRevealQueueRef.current.length === 0 &&
          !deferredPrecompileTimerRef.current
        ) {
          deferredPrecompileTimerRef.current = window.setTimeout(() => {
            deferredPrecompileTimerRef.current = 0;
            if (!disposed && !blueprintMorphRef.current?.isActive() && hasTailGlbSwappedAfterPrecompileRef.current) {
              precompileCurrentScene();
            }
          }, 180);
        }
      }

      // 尾包 GLB 按帧限流显影（动画中每帧最多 1 个、动画后每帧最多 2 个），避免多模型同帧上传卡顿
      const tailQueue = tailGlbRevealQueueRef.current;
      if (tailQueue.length > 0) {
        const revealBudget = computeTailGlbRevealBudget(isMorphRunning);
        const count = Math.min(revealBudget, tailQueue.length);
        for (let i = 0; i < count; i++) {
          const item = tailQueue.shift()!;
          item.glbGroup.visible = true;
          if (!isMorphRunning && !item.fromCache) {
            item.glbGroup.scale.set(0.94, 0.88, 0.94);
            glbFadeInsRef.current.push({
              group: item.glbGroup,
              startMs: now,
              durationMs: 260,
            });
          } else {
            item.glbGroup.scale.set(1, 1, 1);
          }
          if (curState.selectedItemId === item.itemId) {
            setGlbSwapSeq((v) => v + 1);
          }
        }
        needsRenderRef.current = true;
        if (tailQueue.length === 0 && !isMorphRunning) {
          shadowsDirtyRef.current = true;
          if (
            deferredPrecompileAfterMorphRef.current &&
            hasTailGlbSwappedAfterPrecompileRef.current &&
            !deferredPrecompileTimerRef.current
          ) {
            deferredPrecompileTimerRef.current = window.setTimeout(() => {
              deferredPrecompileTimerRef.current = 0;
              if (!disposed && !blueprintMorphRef.current?.isActive() && hasTailGlbSwappedAfterPrecompileRef.current) {
                precompileCurrentScene();
              }
            }, 180);
          }
        }
      }

      // 更新外部精模平滑淡入生长（260ms 缓动，缓存命中时跳过零等待；原地压缩零每帧数组分配）
      const fadeList = glbFadeInsRef.current;
      if (fadeList.length > 0) {
        let writeIdx = 0;
        for (let i = 0; i < fadeList.length; i++) {
          const entry = fadeList[i];
          const u = Math.max(0, Math.min(1, (now - entry.startMs) / entry.durationMs));
          if (u < 1) {
            const eased = 1 - Math.pow(1 - u, 3);
            const sXZ = 0.94 + 0.06 * eased;
            entry.group.scale.set(sXZ, 0.88 + 0.12 * eased, sXZ);
            fadeList[writeIdx++] = entry;
          } else {
            entry.group.scale.set(1, 1, 1);
          }
        }
        fadeList.length = writeIdx;
      }

      // 3D 稳态跨件静态合批（Issue #464）：不受相机飞行、太阳光轨或独立门窗/车库门开合影响，切场景与切机位期间零拆散
      if (built) {
        const fullySettled = shouldEnableSettledBatch({
          isHeroScrub,
          smoothedHeroProgress: smoothedHeroProgressRef.current,
          isMorphRunning,
          activeViewMode,
          selectedItemId: curState.selectedItemId,
          mepHighlight: curState.mepHighlight,
          showEdges: curState.showEdges,
          translucentMoving,
          activePulseCount: interactionFx.getActivePulseCount(),
          glbFadeInCount: glbFadeInsRef.current.length + tailGlbRevealQueueRef.current.length,
          wallMode: curState.wallMode,
        });
        built.setSettledBatchEnabled?.(fullySettled);
      }

      // 默认黑夜黄金 45° 极轻缓呼吸感微运镜（用户按下鼠标/触摸/滚轮/点机位按钮后永久让权）
      const shouldBreathNow =
        canBreathNight &&
        !isMorphRunning &&
        activeViewMode === '3d' &&
        !camAnimRef.current.active &&
        !heroUserOrbitRef.current;
      breathingActiveRef.current = shouldBreathNow;
      if (shouldBreathNow) {
        if (!breathingBasePosRef.current || !breathingBaseTargetRef.current) {
          breathingBasePosRef.current = finalIsoPosVec.clone();
          breathingBaseTargetRef.current = finalIsoTargetVec.clone();
        } else {
          breathingBasePosRef.current.copy(finalIsoPosVec);
          breathingBaseTargetRef.current.copy(finalIsoTargetVec);
        }
        applyBreathingCameraPose(
          breathingBasePosRef.current,
          breathingBaseTargetRef.current,
          elapsed,
          breathingPosVec
        );
        camera.position.copy(breathingPosVec);
        controls.target.copy(breathingBaseTargetRef.current);
        camera.lookAt(breathingBaseTargetRef.current);
      } else if (!directorLockedRef.current && (!isHeroScrub || isHeroFreeExplore)) {
        prevOrbitCamPos.copy(camera.position);
        prevOrbitTarget.copy(controls.target);
        controls.update();
        if (
          prevOrbitCamPos.distanceToSquared(camera.position) > 1e-6 ||
          prevOrbitTarget.distanceToSquared(controls.target) > 1e-6
        ) {
          // 惯性阻尼未完全归零时继续按需渲染下一帧，停止后自动归 0 FPS
          needsRenderRef.current = true;
        }
      }

      if (built && curState.wallMode === 'cutaway') {
        const key = `${Math.round(camera.position.x * 2)},${Math.round(camera.position.z * 2)}`;
        if (key !== lastCamPosKey) {
          lastCamPosKey = key;
          const cutWalls = built.architecture.setWallDisplayMode('cutaway', camera.position);
          cutWallIdsRef.current = cutWalls;
          built.syncCutawayWallAttachments(
            cutWalls,
            curState.compiled.standards.architecture.cutawayWallHeight
          );
          shadowsDirtyRef.current = true;
        }
      }

      // 物理太阳/月亮轨迹平滑过渡 + 实时天气光学调制
      const hourDiff = curState.solarHour - curSolarHourRef.current;
      if (Math.abs(hourDiff) > 0.004) {
        curSolarHourRef.current += hourDiff * Math.min(1, dt * 5.2);
      } else {
        curSolarHourRef.current = curState.solarHour;
      }

      const effectiveWeather = heroFxAllowed ? curState.weather : 'clear';
      if (weatherRef.current) {
        weatherRef.current.root.visible = heroFxAllowed && effectiveWeather !== 'clear';
      }
      const weatherOut = weatherRef.current?.update(
        effectiveWeather,
        curState.theme,
        dt,
        elapsed,
        scene
      );
      const lightningFlash = weatherOut?.lightningFlash ?? 0;

      const solar = computePhysicalSolarLighting(curSolarHourRef.current, effectiveWeather);
      const sunDist = span * 1.95;

      // 动态更新太阳/月亮平行光空间位置与真实长短投影（~1.4s 柔和缓动过渡天光色温、曝光与环境反射强度）
      const lightAlpha = renderedFrames === 0 ? 1 : 1 - Math.exp(-2.1 * dt);
      keyLight.position.set(
        cx + solar.sunDir.x * sunDist,
        Math.max(2.1, solar.sunDir.y * sunDist),
        cz + solar.sunDir.z * sunDist
      );
      keyLight.target.position.set(cx, 0, cz);
      keyLight.color.lerp(solar.keyColor, lightAlpha);
      const targetKeyInt = solar.keyIntensity + lightningFlash * 1.9;
      keyLight.intensity += (targetKeyInt - keyLight.intensity) * lightAlpha;

      hemi.color.lerp(solar.hemiSkyColor, lightAlpha);
      hemi.groundColor.lerp(solar.hemiGroundColor, lightAlpha);
      const targetHemiInt = solar.hemiIntensity + lightningFlash * 0.48;
      hemi.intensity += (targetHemiInt - hemi.intensity) * lightAlpha;

      fillLight.color.lerp(solar.fillColor, lightAlpha);
      fillLight.intensity += (solar.fillIntensity - fillLight.intensity) * lightAlpha;
      fillLight.position.set(
        cx - solar.sunDir.x * span * 1.4,
        span * 0.9,
        cz - solar.sunDir.z * span * 1.4
      );

      rimLight.color.lerp(solar.rimColor, lightAlpha);
      rimLight.intensity += (solar.rimIntensity - rimLight.intensity) * lightAlpha;
      rimLight.position.set(
        cx - solar.sunDir.x * span * 1.1,
        span * 0.65,
        cz - solar.sunDir.z * span * 1.5
      );

      const groundMatRef = ground.material as THREE.ShadowMaterial;
      groundMatRef.opacity += (solar.shadowOpacity - groundMatRef.opacity) * lightAlpha;
      renderer.toneMappingExposure += (solar.exposure - renderer.toneMappingExposure) * lightAlpha;
      // 定制建筑棚拍柔光箱环境反射强度：夜景校准至通透克制的 0.28（告别死黑 0.092），呈现雕塑弧面丝绸高光同时守住暗夜暖光反差
      const targetEnvIntensity = resolveStudioEnvIntensity(curState.theme, solar.envIntensity);
      scene.environmentIntensity += (targetEnvIntensity - scene.environmentIntensity) * lightAlpha;
      built?.architecturalPolish.updateTheme(curState.theme);
      built?.architecturalPolish.setWallMode(curState.wallMode);

      pedestalRef.current?.update(curState.theme, curState.weather, elapsed);

      solarBeamCtx.sunDir = solar.sunDir;
      solarBeamCtx.elevationDeg = solar.elevationDeg;
      solarBeamCtx.colorHex = solar.beamColorHex;
      solarBeamCtx.intensity = solar.beamIntensity;
      solarBeamCtx.weatherFactor = solar.weatherFactor;

      const smartFx = smartEffectsRef.current;
      const syncBuiltLive = (st: SmartHomeState) => {
        built?.syncFixtureLights(st.lights, curState.theme, curState.mepHighlight);
        built?.syncEmbeddedLightStrips(st.lightStrips, curState.theme);
        built?.syncPoolWater?.(elapsed, curState.theme, st.lights);
      };
      if (smartFx) {
        const holdDark = activeViewMode === '2d' || ((isMorphRunning || isHeroScrub) && morphSmartIgnition < 0.02);
        smartFx.root.visible = !holdDark;
        const effectiveSmartState = holdDark && darkMorphSmartStateRef.current ? darkMorphSmartStateRef.current : curState.smartState;
        smartFx.update(effectiveSmartState, dt, elapsed, curState.theme, cutWallIdsRef.current, solarBeamCtx, curState.showWifiCoverage);
        syncBuiltLive(effectiveSmartState);
        const allowLateFx = !holdDark && (!isHeroScrub || smoothedHeroProgressRef.current >= 0.88);
        for (const sub of [poweredResidenceFxRef.current, carHomeFxRef.current]) {
          if (!sub) continue;
          sub.root.visible = allowLateFx;
          if (allowLateFx) sub.update(effectiveSmartState, dt, elapsed);
        }
      } else {
        syncBuiltLive(curState.smartState);
      }

      // 更新资产级悬停高亮呼吸 + 点击扩散脉冲与弹性缩放反馈
      if (interactionFx.update(dt, elapsed)) {
        needsRenderRef.current = true;
      }

      // 按需阴影烘焙控制（Issue #459）：
      // - 纯 2D 阶段 (p < 0.18)：0 阴影渲染遍
      // - 连续演进/日照滑轨期间：按 >= 50ms（<= 20 Hz）时间节流，拒绝 60Hz 全屋重绘；停止后自动补烘最后 1 帧精影
      // - 3D 静态 / 360° 轨道旋转 / 纯粒子动画：0 阴影重绘（仅状态变更标脏时重绘 1 次）
      const curPForShadow = isHeroScrub ? smoothedHeroProgressRef.current : 1;
      const heroMorphChanged =
        isHeroScrub &&
        curPForShadow >= 0.18 &&
        Math.abs(curPForShadow - prevSmoothedHeroP) > 0.0005;
      if (heroMorphChanged) {
        prevSmoothedHeroP = curPForShadow;
        shadowsDirtyRef.current = true;
      }
      if (Math.abs(curSolarHourRef.current - prevSolarForShadow) > 0.02) {
        prevSolarForShadow = curSolarHourRef.current;
        shadowsDirtyRef.current = true;
      }

      const isContinuousChange = heroMorphChanged || solarMoving || morphActiveNow;
      const morphProgressNow = morph?.getStatus().progress ?? 1;
      const bakeDecision = evaluateShadowBakeThrottle(shadowThrottleRef.current, {
        nowMs: now,
        shadowsDirty: shadowsDirtyRef.current,
        isContinuousChange,
        skipInPure2D: (curPForShadow < 0.18 && isHeroScrub) || (morphActiveNow && morphProgressNow < 0.12),
        minIntervalMs: morphActiveNow ? MORPH_SHADOW_THROTTLE_MS : undefined,
        minFramesBetweenContinuousBakes:
          isSoftwareRendererRef.current || ewmaRenderMs > 16 ? 3 : morphActiveNow ? 2 : 1,
      });
      let willBakeShadow = false;
      if (bakeDecision.shouldBake) {
        renderer.shadowMap.needsUpdate = true;
        if (bakeDecision.clearDirty) shadowsDirtyRef.current = false;
        shadowBakes += 1;
        willBakeShadow = true;
      } else {
        renderer.shadowMap.needsUpdate = false;
      }
      lastFrameShadowPasses = willBakeShadow ? 1 : 0;

      const tRenderStart = performance.now();
      renderer.render(scene, camera);
      const renderCostMs = performance.now() - tRenderStart;
      renderedFrames += 1;
      ewmaRenderMs = renderedFrames === 1 ? renderCostMs : ewmaRenderMs * 0.88 + renderCostMs * 0.12;

      // 智能分层 DPR + 疾速自适应防卡顿（Issue #459）：
      // - 交互/滚动演进/拖拽期间锁定丝滑 1.5 DPR，绝不在拖拽中途升档闪屏；
      // - 连续 6 帧 > 20ms (<50fps) 立即温和退档（1.75 → 1.5 → 1.25 → 1.0）；
      // - 静止稳态且单帧 < 12ms 后平滑提升至 min(devicePixelRatio, 1.75)。
      if (!adaptiveDprRef.current) {
        adaptiveDprRef.current = createAdaptiveDprState(
          window.devicePixelRatio || 1,
          q,
          isSoftwareRendererRef.current,
          stateRef.current.embedHero
        );
      }
      const isInteractingNow =
        isOrbitDraggingRef.current ||
        heroMorphChanged ||
        solarMoving ||
        morphActiveNow ||
        camAnimRef.current.active ||
        breathingActiveRef.current;
      const dprStep = stepAdaptiveDpr(adaptiveDprRef.current, {
        nowMs: now,
        frameCostMs: renderCostMs,
        ewmaRenderMs,
        devicePixelRatio: window.devicePixelRatio || 1,
        quality: q,
        isSoftware: isSoftwareRendererRef.current,
        isInteracting: isInteractingNow,
      });
      if (dprStep.changed) {
        activeDprRef.current = dprStep.nextDpr;
        dprResizeCount += 1;
        renderer.setPixelRatio(dprStep.nextDpr);
        markNeedsRender(120);
      }

      if (isInteractiveActive || frameCounter % q.overlaySkipFrames === 0) {
        updateAnnotationsOverlay();
      }
    };

    const pauseLoop = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };
    const resumeLoop = () => {
      if (disposed || document.hidden || isPausedByViewport()) return;
      prevRenderMs = performance.now();
      markNeedsRender(600);
      if (!rafId) animate();
    };
    pauseRafRef.current = pauseLoop;
    resumeRafRef.current = resumeLoop;

    const onVisibilityChange = () => {
      if (disposed) return;
      if (document.hidden || isPausedByViewport()) {
        pauseLoop();
      } else {
        resumeLoop();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    // 自身视口相交观察器（嵌入可滚动容器时自动停渲/毫秒恢复）
    let containerObserver: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== 'undefined') {
      containerObserver = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          if (!entry) return;
          const nextVisible = entry.isIntersecting;
          if (containerIntersectingRef.current === nextVisible) return;
          containerIntersectingRef.current = nextVisible;
          if (!nextVisible) {
            pauseLoop();
          } else {
            resumeLoop();
          }
        },
        { threshold: 0.01 }
      );
      containerObserver.observe(container);
    }

    if (!isPausedByViewport()) {
      animate();
    }

    return () => {
      disposed = true;
      pauseLoop();
      pauseRafRef.current = null;
      resumeRafRef.current = null;
      if (deferredInitTimerRef.current) {
        window.clearTimeout(deferredInitTimerRef.current);
        deferredInitTimerRef.current = 0;
      }
      if (morphWarmupTimerRef.current) {
        window.clearTimeout(morphWarmupTimerRef.current);
        morphWarmupTimerRef.current = 0;
      }
      if (deferredPrecompileTimerRef.current) {
        window.clearTimeout(deferredPrecompileTimerRef.current);
        deferredPrecompileTimerRef.current = 0;
      }
      if (standbyEnvWarmupTimerRef.current) {
        window.clearTimeout(standbyEnvWarmupTimerRef.current);
        standbyEnvWarmupTimerRef.current = 0;
      }
      morphWarmupActiveRef.current = false;
      tailGlbRevealQueueRef.current = [];
      ensureDeferredReadyRef.current = null;
      if (typeof window !== 'undefined') {
        delete (window as unknown as Record<string, unknown>).__EEVEE_PERF__;
        delete (window as unknown as Record<string, unknown>).__TWIN3D_PERF__;
      }
      containerObserver?.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      resizeObserver.disconnect();
      interactionFx.dispose();
      interactionFxRef.current = null;
      disposeSubsystemRef(scene, poweredResidenceFxRef);
      disposeSubsystemRef(scene, carHomeFxRef);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      renderer.domElement.removeEventListener('wheel', onCanvasWheel);
      controls.removeEventListener('start', stopAnim);
      controls.removeEventListener('end', onControlEnd);
      controls.removeEventListener('change', onControlChange);
      controls.dispose();
      clearOverlayPools();
      disposeBuiltRef(scene, builtRef);
      disposeSubsystemRef(scene, smartEffectsRef);
      disposeSubsystemRef(scene, blueprintMorphRef);
      disposeSubsystemRef(scene, pedestalRef);
      disposeSubsystemRef(scene, weatherRef);
      groundGeo.dispose();
      groundMat.dispose();
      envRTRef.current?.dispose();
      envRTRef.current = null;
      scene.environment = null;
      materials.dispose();
      renderer.dispose();
      rendererRef.current = null;
      if (renderer.domElement.parentNode === container) container.removeChild(renderer.domElement);
    };
  }, [bumpActivity, markNeedsRender, ensureStudioEnvReady, precompileCurrentScene]);

  // 动态响应外部视口可见性（首页滚离 3D 舞台时即时暂停 RAF，滚回毫秒恢复）
  useEffect(() => {
    viewportActiveRef.current = viewportActive;
    if (!viewportActive) {
      pauseRafRef.current?.();
    } else {
      resumeRafRef.current?.();
    }
  }, [viewportActive]);

  // 动态响应画质档位切换
  useEffect(() => {
    const nextQ = resolveRenderQuality(qualityProfile, embedHero);
    qualityCfgRef.current = nextQ;
    const renderer = rendererRef.current;
    const keyLight = keyLightRef.current;
    if (renderer) {
      const nextDprState = createAdaptiveDprState(
        window.devicePixelRatio || 1,
        nextQ,
        isSoftwareRendererRef.current,
        embedHero
      );
      adaptiveDprRef.current = nextDprState;
      activeDprRef.current = nextDprState.currentDpr;
      renderer.setPixelRatio(nextDprState.currentDpr);
    }
    const targetShadowSize = isSoftwareRendererRef.current
      ? Math.min(1024, nextQ.shadowMapSize)
      : nextQ.shadowMapSize;
    if (keyLight) {
      keyLight.shadow.radius = nextQ.shadowRadius;
      if (keyLight.shadow.mapSize.x !== targetShadowSize) {
        keyLight.shadow.mapSize.set(targetShadowSize, targetShadowSize);
        keyLight.shadow.map?.dispose();
        keyLight.shadow.map = null;
        markShadowsDirty();
      }
    }
    markNeedsRender(900);
  }, [qualityProfile, embedHero, markNeedsRender, markShadowsDirty]);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    const isHeroScrubNow =
      embedHero && (heroExternalProgressRef.current?.current ?? stateRef.current.heroProgress) !== null;
    const allow = !isHeroScrubNow || heroFreeExploreRef.current;
    if (directorLockedRef.current) {
      if (savedDirectorControlsStateRef.current) {
        savedDirectorControlsStateRef.current.enableZoom = allow;
        savedDirectorControlsStateRef.current.enablePan = allow;
      }
      return;
    }
    controls.enableZoom = allow;
    controls.enablePan = allow;
  }, [embedHero]);

  useEffect(() => {
    if (!onRegisterHeroWake) return;
    const wake = () => {
      markNeedsRender(450);
    };
    onRegisterHeroWake(wake);
    return () => {
      onRegisterHeroWake(null);
    };
  }, [onRegisterHeroWake, markNeedsRender]);

  // 注册导演级程序化机位直通口（零 React 重渲染，支持硬切/平滑推轨与锁镜）
  useEffect(() => {
    if (!onRegisterDirectorCamera) return;
    const applyDirectorPose = (pose: NormalizedDirectorCameraPose | null) => {
      if (!pose) {
        setDirectorCameraLock(false);
        if (camAnimRef.current.active && camAnimIsDirectorRef.current) {
          camAnimRef.current.active = false;
        }
        camAnimIsDirectorRef.current = false;
        heroUserOrbitRef.current = false;
        markNeedsRender(300);
        return;
      }
      if (ensureDeferredReadyRef.current) {
        ensureStudioEnvReady();
        ensureDeferredReadyRef.current();
      }
      setDirectorCameraLock(true);
      breathingPermYieldedRef.current = true;
      breathingActiveRef.current = false;
      heroResetOrbitOnArriveRef.current = false;
      if (stateRef.current.embedHero) {
        heroUserOrbitRef.current = true;
      }
      const cam = cameraRef.current;
      const ctrl = controlsRef.current;
      const destPos = new THREE.Vector3(pose.position[0], pose.position[1], pose.position[2]);
      const destTarget = new THREE.Vector3(pose.target[0], pose.target[1], pose.target[2]);
      const destFov = pose.fov ?? cam?.fov ?? 32;
      if (pose.durationMs <= 0) {
        camAnimRef.current.active = false;
        camAnimIsDirectorRef.current = false;
        if (cam && ctrl) {
          cam.position.copy(destPos);
          ctrl.target.copy(destTarget);
          if (Math.abs(cam.fov - destFov) > 1e-3) {
            cam.fov = destFov;
            cam.updateProjectionMatrix();
          }
          cam.lookAt(destTarget);
          cam.updateMatrixWorld(true);
        }
        markNeedsRender(300);
      } else {
        camAnimIsDirectorRef.current = true;
        startCameraFlight(destPos, destTarget, destFov, pose.durationMs);
        bumpActivity(pose.durationMs + 400);
      }
    };
    onRegisterDirectorCamera(applyDirectorPose);
    return () => {
      onRegisterDirectorCamera(null);
    };
  }, [onRegisterDirectorCamera, ensureStudioEnvReady, startCameraFlight, markNeedsRender, bumpActivity, setDirectorCameraLock]);

  const didMountStateSyncRef = useRef<boolean>(false);
  useEffect(() => {
    if (!didMountStateSyncRef.current) {
      didMountStateSyncRef.current = true;
      markNeedsRender(embedHero ? 260 : 1800);
      return;
    }
    const liveHeroP = heroExternalProgressRef.current?.current ?? heroProgress;
    if (embedHero && liveHeroP !== null && liveHeroP < 0.05) {
      // 0% 纯 2D 图纸静止态：宿主初始同步智能状态/天气/时辰不影响 2D 图纸，不打断冷启动也不额外重绘
      return;
    }
    if (embedHero && ensureDeferredReadyRef.current) {
      ensureDeferredReadyRef.current();
    }
    markShadowsDirty();
    markNeedsRender(3500);
  }, [smartState, weather, effectiveSolarHour, heroProgress, embedHero, markNeedsRender, markShadowsDirty]);

  // 2. 重建户型几何体 + 沙盘底座 + 渐进延迟 3D 天气与智能设备特效层（加速首页冷启动）
  useEffect(() => {
    const scene = sceneRef.current;
    const materials = materialsRef.current;
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    const keyLight = keyLightRef.current;
    const ground = groundPlaneRef.current;
    if (!scene || !materials || !camera || !controls || !keyLight) return;

    const myGen = ++compiledGenRef.current;
    if (deferredInitTimerRef.current) {
      window.clearTimeout(deferredInitTimerRef.current);
      deferredInitTimerRef.current = 0;
    }
    if (morphWarmupTimerRef.current) {
      window.clearTimeout(morphWarmupTimerRef.current);
      morphWarmupTimerRef.current = 0;
    }
    if (deferredPrecompileTimerRef.current) {
      window.clearTimeout(deferredPrecompileTimerRef.current);
      deferredPrecompileTimerRef.current = 0;
    }
    morphWarmupActiveRef.current = false;
    deferredPrecompileAfterMorphRef.current = false;
    hasTailGlbSwappedAfterPrecompileRef.current = false;
    tailGlbRevealQueueRef.current = [];
    wasMorphActiveRef.current = false;
    lastMorphFrameNowRef.current = 0;
    ensureDeferredReadyRef.current = null;

    if (standby) {
      onIntroCurtainChangeRef.current?.(true);
      return;
    }

    sceneBuildCountRef.current += 1;
    builtPlanIdsRef.current.push(compiled.spec.meta.id);

    disposeBuiltRef(scene, builtRef);
    disposeSubsystemRef(scene, smartEffectsRef);
    disposeSubsystemRef(scene, blueprintMorphRef);
    disposeSubsystemRef(scene, pedestalRef);
    disposeSubsystemRef(scene, weatherRef);
    disposeSubsystemRef(scene, poweredResidenceFxRef);
    disposeSubsystemRef(scene, carHomeFxRef);

    const isHero = stateRef.current.embedHero;
    const liveInitHeroP = heroExternalProgressRef.current?.current ?? stateRef.current.heroProgress;
    const isHeroScrubInit = isHero && liveInitHeroP !== null;
    const useClientWarmup = shouldWarmupBeforeClientMorph({
      warmupBeforeMorph: stateRef.current.warmupBeforeMorph,
      standby: false,
      isHeroScrub: isHeroScrubInit,
      viewDimension: viewDimensionRef.current,
    });
    const maxAnisotropy = Math.min(16, rendererRef.current?.capabilities.getMaxAnisotropy() ?? 16);
    const blueprintMorph = createBlueprintMorphController(compiled, {
      paperStyle: isHero ? 'apple' : 'warm',
      maxAnisotropy,
      onPhotoLoaded: () => markNeedsRender(120),
    });
    scene.add(blueprintMorph.root);
    blueprintMorphRef.current = blueprintMorph;
    if (isHero && stateRef.current.heroProgress !== null) {
      smoothedHeroProgressRef.current = stateRef.current.heroProgress;
      heroUserOrbitRef.current = false;
    }

    darkMorphSmartStateRef.current = buildDarkMorphState(stateRef.current.smartState);

    const cx = mm(compiled.boundsMm.centerX);
    const cz = mm(compiled.boundsMm.centerY);
    const span = Math.max(mm(compiled.boundsMm.width), mm(compiled.boundsMm.depth), 6);
    // 扩大阴影视锥以完整容纳黄昏低斜阳投射在整块沙盘底座上的长投影
    const halfFrustum = span * 1.18;

    keyLight.target.position.set(cx, 0, cz);
    keyLight.shadow.camera.left = -halfFrustum;
    keyLight.shadow.camera.right = halfFrustum;
    keyLight.shadow.camera.top = halfFrustum;
    keyLight.shadow.camera.bottom = -halfFrustum;
    keyLight.shadow.camera.updateProjectionMatrix();

    const planPose = blueprintMorph.getPlanCameraPose();
    let heavySubsystemsReady = false;
    let glbAlreadyDoneDuringInit = false;
    let warmupFinished = false;

    const finishWarmupAndLaunchMorph = () => {
      if (warmupFinished || compiledGenRef.current !== myGen || !sceneRef.current) return;
      warmupFinished = true;
      if (morphWarmupTimerRef.current) {
        window.clearTimeout(morphWarmupTimerRef.current);
        morphWarmupTimerRef.current = 0;
      }
      morphWarmupActiveRef.current = false;
      const curView = viewDimensionRef.current;
      const shouldPlayMorph = curView === '3d' && autoPlayMorphRef.current;
      if (curView === '2d' || shouldPlayMorph) {
        camera.position.copy(planPose.pos);
        controls.target.copy(planPose.target);
        camera.fov = planPose.fov;
        camAnimRef.current.active = false;
        blueprintMorph.skip(builtRef.current, '2d');
      } else {
        setStandaloneIsoVectors(compiled, camera.position, controls.target);
        camera.fov = 32;
        blueprintMorph.skip(builtRef.current, '3d');
      }
      const allowRot = curView !== '2d';
      if (!directorLockedRef.current) {
        controls.enableRotate = allowRot;
        controls.mouseButtons.LEFT = allowRot ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN;
      } else if (savedDirectorControlsStateRef.current) {
        savedDirectorControlsStateRef.current.enableRotate = allowRot;
      }
      camera.updateProjectionMatrix();
      if (!directorLockedRef.current) {
        controls.update();
      }
      // 在揭开黑曜石幕布与启动动画前执行唯一一次全场景 Shader 预编译（覆盖建筑、GLB、扫描线与智能特效），
      // 彻底消灭动画中途 smartFx/scanline 首次显影触发的 WebGL 懒编译掉帧
      const tempRestores: Array<{ obj: THREE.Object3D; visible: boolean }> = [];
      const markTemporarilyVisible = (rootObj: THREE.Object3D | null | undefined) => {
        if (!rootObj) return;
        rootObj.traverse((node) => {
          if (!node.visible) {
            tempRestores.push({ obj: node, visible: false });
            node.visible = true;
          }
        });
      };
      markTemporarilyVisible(blueprintMorph.root);
      markTemporarilyVisible(smartEffectsRef.current?.root);
      markTemporarilyVisible(poweredResidenceFxRef.current?.root);
      markTemporarilyVisible(carHomeFxRef.current?.root);
      precompileCurrentScene({ force: true });
      for (let i = tempRestores.length - 1; i >= 0; i -= 1) {
        tempRestores[i].obj.visible = tempRestores[i].visible;
      }
      if (shouldPlayMorph) {
        blueprintMorph.skip(builtRef.current, '2d');
      }
      if (rendererRef.current && sceneRef.current && cameraRef.current) {
        try {
          rendererRef.current.shadowMap.needsUpdate = true;
          rendererRef.current.render(sceneRef.current, cameraRef.current);
          shadowsDirtyRef.current = false;
        } catch {
          /* headless */
        }
      }
      if (shouldPlayMorph) {
        morphFrameDeltasRef.current = [];
        lastMorphFrameNowRef.current = 0;
        wasMorphActiveRef.current = false;
        blueprintMorph.enter3D(stateRef.current.theme, {
          durationSec: morphDurationRef.current,
          holdPlanSec: 0.28,
        });
        markNeedsRender(Math.round((morphDurationRef.current ?? 1.95) * 1000) + 1200);
      } else {
        markShadowsDirty();
        markNeedsRender(1200);
      }
      onIntroCurtainChangeRef.current?.(false);
    };

    if (useClientWarmup) {
      morphWarmupActiveRef.current = true;
      onIntroCurtainChangeRef.current?.(true);
    }

    const initHeavySubsystems = () => {
      if (compiledGenRef.current !== myGen || !sceneRef.current) return;
      ensureDeferredReadyRef.current = null;
      if (!builtRef.current) {
        glbFadeInsRef.current = [];
        const built = buildThreeFloorPlan(compiled, materials, {
          skipEdges: isHero && !stateRef.current.showEdges,
          skipCutGroup: isHero && stateRef.current.wallMode === 'full',
          onGlbProgress: (snap) => {
            if (compiledGenRef.current !== myGen) return;
            if (snap.done) {
              if (!heavySubsystemsReady) {
                glbAlreadyDoneDuringInit = true;
              } else if (morphWarmupActiveRef.current) {
                finishWarmupAndLaunchMorph();
              } else if (hasTailGlbSwappedAfterPrecompileRef.current) {
                precompileCurrentScene();
              }
            }
            onLoadingProgressRef.current?.(snap);
          },
          onGlbAssetSwapped: ({ itemId, glbGroup, fromCache }) => {
            if (compiledGenRef.current !== myGen) return;
            const action = resolveTailGlbSwapAction({
              warmingUp: morphWarmupActiveRef.current,
              morphActive: Boolean(blueprintMorphRef.current?.isActive()),
            });
            if (action === 'immediate_silent') {
              glbGroup.visible = true;
              glbGroup.scale.set(1, 1, 1);
              if (stateRef.current.selectedItemId === itemId) {
                setGlbSwapSeq((v) => v + 1);
              }
              return;
            }
            if (action === 'queue_throttled') {
              glbGroup.visible = false;
              tailGlbDeferredCountRef.current += 1;
              hasTailGlbSwappedAfterPrecompileRef.current = true;
              tailGlbRevealQueueRef.current.push({ itemId, glbGroup, fromCache });
              return;
            }
            hasTailGlbSwappedAfterPrecompileRef.current = true;
            // 非缓存首次热替换时平滑缩放淡入（260ms），缓存命中二次打开零等待
            if (!fromCache) {
              glbGroup.scale.set(0.94, 0.88, 0.94);
              glbFadeInsRef.current.push({
                group: glbGroup,
                startMs: typeof performance !== 'undefined' ? performance.now() : Date.now(),
                durationMs: 260,
              });
            }
            if (stateRef.current.selectedItemId === itemId) {
              setGlbSwapSeq((v) => v + 1);
            }
            markShadowsDirty();
            markNeedsRender(480);
          },
        });
        sceneRef.current.add(built.root);
        builtRef.current = built;

        const cutWalls = built.architecture.setWallDisplayMode(
          stateRef.current.wallMode,
          camera.position
        );
        cutWallIdsRef.current = cutWalls;
        built.syncCutawayWallAttachments(cutWalls, compiled.standards.architecture.cutawayWallHeight);
        built.setLightingDesignMode(stateRef.current.smartState.lightingDesignMode);
        built.setAcDesignMode(stateRef.current.smartState.acDesignMode);
        built.setLayerVisibility({ ...stateRef.current.layers, edges: stateRef.current.showEdges });
        built.syncFixtureLights(
          stateRef.current.smartState.lights,
          stateRef.current.theme,
          stateRef.current.mepHighlight
        );
        built.syncEmbeddedLightStrips(
          stateRef.current.smartState.lightStrips,
          stateRef.current.theme
        );
        built.architecturalPolish.updateTheme(stateRef.current.theme);
        built.architecturalPolish.setWallMode(stateRef.current.wallMode);
        if (isHero && smoothedHeroProgressRef.current < 0.18) {
          built.architecturalPolish.setMorphState(0, 0);
          const fg = built.architecture.group.getObjectByName('room_floors');
          if (fg) fg.visible = false;
          const wg = built.architecture.group.getObjectByName('walls_group');
          if (wg) wg.visible = false;
          for (const { group } of built.itemGroups.values()) {
            group.scale.set(0.0001, 0.0001, 0.0001);
          }
        }
      }
      if (!pedestalRef.current) {
        const pedestal = createSandboxPedestal(compiled);
        if (isHero && smoothedHeroProgressRef.current < 0.18) {
          pedestal.root.visible = false;
        }
        sceneRef.current.add(pedestal.root);
        pedestalRef.current = pedestal;
        if (ground) {
          ground.position.set(cx, pedestal.pedestalBottomY - 0.002, cz);
        }
      }
      ensureStudioEnvReady();
      const mountFx = <T extends { root: THREE.Object3D }>(
        ref: React.MutableRefObject<T | null>,
        factory: () => T,
        heroMinP: number
      ) => {
        if (ref.current) return;
        const inst = factory();
        if (isHero && smoothedHeroProgressRef.current < heroMinP) inst.root.visible = false;
        sceneRef.current!.add(inst.root);
        ref.current = inst;
      };
      mountFx(smartEffectsRef, () => createSmartEffectsController(compiled, { heroMode: isHero, qualityTier: qualityCfgRef.current.tier }), 0.72);
      if (builtRef.current) {
        mountFx(poweredResidenceFxRef, () => createPoweredResidenceFxController(compiled, builtRef.current!, smartEffectsRef.current?.root), 0.88);
        mountFx(carHomeFxRef, () => createCarHomeFxController(compiled, builtRef.current!), 0.88);
      }
      mountFx(weatherRef, () => createWeatherSystem(compiled), 0.72);
      heavySubsystemsReady = true;
      if (!useClientWarmup) {
        precompileCurrentScene();
        markShadowsDirty();
        // 若此时仍停留在 0% 纯 2D 图纸静止态，后台预热完成不额外重绘，确保 0% 静止严格 0 FPS
        if (!isHero || smoothedHeroProgressRef.current >= 0.05) {
          markNeedsRender(120);
        }
      }
    };

    const deferAll3D = isHeroScrubInit && liveInitHeroP <= 0.05;
    if (deferAll3D) {
      const pendingExternalCount = compiled.resolvedItems.filter((it) =>
        Boolean(GLB_ASSET_OVERRIDES[it.asset.id])
      ).length;
      onLoadingProgressRef.current?.({
        percent: pendingExternalCount > 0 ? 10 : 100,
        stage: pendingExternalCount > 0 ? '正在启动 3D 引擎' : '正在点亮暗夜无主灯',
        loadedCount: 0,
        totalCount: pendingExternalCount,
        loadedBytes: 0,
        totalBytes: 0,
        done: pendingExternalCount === 0,
        failedCount: 0,
      });
      ensureDeferredReadyRef.current = initHeavySubsystems;
      deferredInitTimerRef.current = window.setTimeout(() => {
        deferredInitTimerRef.current = 0;
        initHeavySubsystems();
      }, 80);
    } else {
      initHeavySubsystems();
    }

    if (useClientWarmup) {
      if (glbAlreadyDoneDuringInit) {
        morphWarmupTimerRef.current = window.setTimeout(finishWarmupAndLaunchMorph, 16);
      } else {
        morphWarmupTimerRef.current = window.setTimeout(
          finishWarmupAndLaunchMorph,
          CLIENT_MORPH_WARMUP_MAX_MS
        );
      }
      return;
    }

    if (isHeroScrubInit || viewDimensionRef.current === '2d' || autoPlayMorphRef.current) {
      camera.position.copy(planPose.pos);
      controls.target.copy(planPose.target);
      camera.fov = planPose.fov;
      camAnimRef.current.active = false;
      const allowRot = !isHeroScrubInit && viewDimensionRef.current !== '2d';
      if (!directorLockedRef.current) {
        controls.enableRotate = allowRot;
        controls.mouseButtons.LEFT = allowRot ? THREE.MOUSE.ROTATE : THREE.MOUSE.PAN;
      } else if (savedDirectorControlsStateRef.current) {
        savedDirectorControlsStateRef.current.enableRotate = allowRot;
      }
      if (!isHeroScrubInit && viewDimensionRef.current === '2d') {
        blueprintMorph.skip(builtRef.current, '2d');
      } else if (!isHeroScrubInit && autoPlayMorphRef.current) {
        blueprintMorph.enter3D(stateRef.current.theme, {
          durationSec: morphDurationRef.current,
          holdPlanSec: 0.55,
        });
      }
    } else {
      setStandaloneIsoVectors(compiled, camera.position, controls.target);
      camera.fov = 32;
      if (!directorLockedRef.current) {
        controls.enableRotate = true;
        controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
      } else if (savedDirectorControlsStateRef.current) {
        savedDirectorControlsStateRef.current.enableRotate = true;
      }
    }
    camera.updateProjectionMatrix();
    if (!isHeroScrubInit && !directorLockedRef.current) {
      controls.update();
    }
    if (stateRef.current.warmupBeforeMorph) {
      onIntroCurtainChangeRef.current?.(false);
    }

    markShadowsDirty();
    markNeedsRender(isHero ? 250 : autoPlayMorphRef.current ? 3200 : 1800);
  }, [compiled, standby, markNeedsRender, markShadowsDirty, ensureStudioEnvReady, precompileCurrentScene]);

  const refreshDarkMorphState = () => {
    darkMorphSmartStateRef.current = buildDarkMorphState(stateRef.current.smartState);
  };

  // 2a. 双向「2D 建筑平面图 ⇄ 3D 智控空间」实时切换（借鉴 wy51ai/floorplan-3d 球坐标平滑进出动画）
  useEffect(() => {
    if (prevViewDimensionRef.current === viewDimension) return;
    prevViewDimensionRef.current = viewDimension;

    const morph = blueprintMorphRef.current;
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!morph || !camera || !controls) return;

    refreshDarkMorphState();
    camAnimRef.current.active = false;
    if (heroExternalProgressRef.current?.current === null && stateRef.current.heroProgress === null) {
      if (ensureDeferredReadyRef.current) {
        ensureStudioEnvReady();
        ensureDeferredReadyRef.current();
      }
      if (pedestalRef.current) {
        pedestalRef.current.root.visible = true;
        pedestalRef.current.root.scale.set(1, 1, 1);
      }
    }

    if (viewDimension === '2d') {
      if (morphWarmupActiveRef.current) {
        if (morphWarmupTimerRef.current) {
          window.clearTimeout(morphWarmupTimerRef.current);
          morphWarmupTimerRef.current = 0;
        }
        morphWarmupActiveRef.current = false;
        const planPose = morph.getPlanCameraPose();
        camera.position.copy(planPose.pos);
        controls.target.copy(planPose.target);
        camera.fov = planPose.fov;
        camera.updateProjectionMatrix();
        morph.skip(builtRef.current, '2d');
        precompileCurrentScene({ force: true });
        onIntroCurtainChangeRef.current?.(false);
        markNeedsRender(600);
        return;
      }
      morph.exitTo2D(stateRef.current.theme, camera.position, controls.target, camera.fov, {
        durationSec: morphDurationRef.current,
      });
      bumpActivity(Math.round((morphDurationRef.current ?? 1.4) * 1000) + 600);
    } else {
      if (morphWarmupActiveRef.current) return;
      if (!directorLockedRef.current) {
        controls.enableRotate = true;
        controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
      }
      morph.enter3D(stateRef.current.theme, {
        durationSec: morphDurationRef.current,
        holdPlanSec: 0.08,
      });
      bumpActivity(Math.round((morphDurationRef.current ?? 1.95) * 1000) + 900);
    }
  }, [viewDimension, bumpActivity, ensureStudioEnvReady, markNeedsRender, precompileCurrentScene]);

  // 2b. 随时手动重播「2D 建筑平面图 → 3D 智控空间」完整演示动画
  useEffect(() => {
    if (morphTrigger <= 0 || morphWarmupActiveRef.current) return;
    const morph = blueprintMorphRef.current;
    const controls = controlsRef.current;
    if (!morph) return;
    refreshDarkMorphState();
    camAnimRef.current.active = false;
    if (heroExternalProgressRef.current?.current === null && stateRef.current.heroProgress === null) {
      if (ensureDeferredReadyRef.current) {
        ensureStudioEnvReady();
        ensureDeferredReadyRef.current();
      }
      if (pedestalRef.current) {
        pedestalRef.current.root.visible = true;
        pedestalRef.current.root.scale.set(1, 1, 1);
      }
    }
    if (controls && !directorLockedRef.current) {
      controls.enableRotate = true;
      controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
    }
    morph.enter3D(stateRef.current.theme, {
      durationSec: morphDurationRef.current,
      holdPlanSec: 0.45,
    });
    bumpActivity(Math.round((morphDurationRef.current ?? 2.4) * 1000) + 900);
  }, [morphTrigger, bumpActivity, ensureStudioEnvReady]);

  // 2b. 同步单件资产自定义配色覆写
  const appliedOverridesRef = useRef<Record<string, string>>({});
  useEffect(() => {
    const built = builtRef.current;
    if (!built) return;
    const nextMap = itemColorOverrides ?? {};
    const prevMap = appliedOverridesRef.current;

    for (const prevId of Object.keys(prevMap)) {
      if (!(prevId in nextMap)) {
        built.setItemColorOverride(prevId, null);
      }
    }
    for (const [id, hex] of Object.entries(nextMap)) {
      built.setItemColorOverride(id, hex);
    }
    appliedOverridesRef.current = { ...nextMap };
    bumpActivity(800);
  }, [itemColorOverrides, compiled, bumpActivity]);

  useEffect(() => {
    materialsRef.current?.setTheme(theme);
    markShadowsDirty(); markNeedsRender(heroBurstMs(1800));
  }, [theme, markShadowsDirty, markNeedsRender, heroBurstMs]);

  useEffect(() => {
    if (!stateRef.current.embedHero) {
      curTranslucentFactorRef.current = translucentMode ? 1 : 0;
      materialsRef.current?.setTranslucentMode(translucentMode);
    }
    markShadowsDirty(); markNeedsRender(heroBurstMs(900));
  }, [translucentMode, markShadowsDirty, markNeedsRender, heroBurstMs]);

  useEffect(() => {
    materialsRef.current?.setMepHighlight(mepHighlight);
    markNeedsRender(heroBurstMs(600));
  }, [mepHighlight, markNeedsRender, heroBurstMs]);

  useEffect(() => {
    const built = builtRef.current, camera = cameraRef.current;
    if (!built || !camera) return;
    const cutWalls = built.architecture.setWallDisplayMode(wallMode, camera.position);
    cutWallIdsRef.current = cutWalls;
    built.syncCutawayWallAttachments(cutWalls, compiled.standards.architecture.cutawayWallHeight);
    markShadowsDirty(); markNeedsRender(heroBurstMs(900));
  }, [wallMode, compiled, markShadowsDirty, markNeedsRender, heroBurstMs]);

  useEffect(() => {
    builtRef.current?.setLayerVisibility({ ...layers, edges: showEdges });
    markShadowsDirty(); markNeedsRender(heroBurstMs(600));
  }, [layers, showEdges, markShadowsDirty, markNeedsRender, heroBurstMs]);

  useEffect(() => {
    builtRef.current?.setLightingDesignMode(smartState.lightingDesignMode);
    markShadowsDirty(); markNeedsRender(heroBurstMs(900));
  }, [smartState.lightingDesignMode, compiled, markShadowsDirty, markNeedsRender, heroBurstMs]);

  useEffect(() => {
    builtRef.current?.setAcDesignMode(smartState.acDesignMode);
    markShadowsDirty(); markNeedsRender(heroBurstMs(900));
  }, [smartState.acDesignMode, compiled, markShadowsDirty, markNeedsRender, heroBurstMs]);

  useEffect(() => {
    markNeedsRender(heroBurstMs(400));
  }, [showAnnotations, showWifiCoverage, markNeedsRender, heroBurstMs]);

  // 4. 相机预设切换（仅当用户主动点击视角按钮时打断 2D→3D 转换动画）
  useEffect(() => {
    const prev = lastCamPresetTriggerRef.current;
    const userTriggered = prev.preset !== cameraPreset || prev.trigger !== cameraTrigger;
    lastCamPresetTriggerRef.current = { preset: cameraPreset, trigger: cameraTrigger };
    if (!userTriggered && (stateRef.current.embedHero || blueprintMorphRef.current?.isActive() || viewDimensionRef.current === '2d')) return;
    if (userTriggered) {
      setDirectorCameraLock(false);
      camAnimIsDirectorRef.current = false;
      yieldBreathingAndExit2D(true);
    }

    const cx = mm(compiled.boundsMm.centerX), cz = mm(compiled.boundsMm.centerY);
    const span = Math.max(mm(compiled.boundsMm.width), mm(compiled.boundsMm.depth), 6);
    if (cameraPreset === 'iso') {
      if (stateRef.current.embedHero) {
        const c = containerRef.current;
        const heroPose = computeHeroIsoPose(compiled, c ? c.clientWidth / Math.max(1, c.clientHeight) : 1.6);
        heroUserOrbitRef.current = true;
        heroResetOrbitOnArriveRef.current = true;
        startCameraFlight(heroPose.pos, heroPose.target, heroPose.fov, 1180);
      } else {
        const destPos = new THREE.Vector3(), destTarget = new THREE.Vector3();
        setStandaloneIsoVectors(compiled, destPos, destTarget);
        startCameraFlight(destPos, destTarget, 32, 1180);
      }
    } else if (cameraPreset === 'perspective') {
      const dist = span * 1.05;
      startCameraFlight(new THREE.Vector3(cx + dist * 0.76, dist * 0.44, cz + dist * 0.84), new THREE.Vector3(cx, 0.55, cz), 46, 1180);
    } else {
      startCameraFlight(new THREE.Vector3(cx, span * 2.68, cz + 0.08), new THREE.Vector3(cx, 0, cz), 22, 1180);
    }
    bumpActivity(2400);
  }, [cameraPreset, cameraTrigger, compiled, bumpActivity, startCameraFlight, yieldBreathingAndExit2D, setDirectorCameraLock]);

  // 4b. 建筑样板间级一键电影机位平滑飞镜
  useEffect(() => {
    if (!cinemaCameraPreset || cinemaCameraTrigger <= 0 || cinemaCameraTrigger === lastCinemaTriggerRef.current) return;
    lastCinemaTriggerRef.current = cinemaCameraTrigger;
    setDirectorCameraLock(false);
    camAnimIsDirectorRef.current = false;
    yieldBreathingAndExit2D(true);
    const c = containerRef.current;
    const overviewOverride = stateRef.current.embedHero ? computeHeroIsoPose(compiled, c ? c.clientWidth / Math.max(1, c.clientHeight) : 1.6) : undefined;
    const pose = computeCinemaCameraPose(compiled, cinemaCameraPreset, { overviewOverride });
    if (stateRef.current.embedHero) {
      heroUserOrbitRef.current = true;
      heroResetOrbitOnArriveRef.current = cinemaCameraPreset === 'overview';
    }
    startCameraFlight(pose.pos, pose.target, pose.fov, pose.durationMs);
    bumpActivity(2400);
  }, [cinemaCameraPreset, cinemaCameraTrigger, compiled, bumpActivity, startCameraFlight, yieldBreathingAndExit2D, setDirectorCameraLock]);

  // 5. 平滑聚焦（球坐标弧线飞镜）
  useEffect(() => {
    if (!focusPointMm || !cameraRef.current) return;
    setDirectorCameraLock(false);
    camAnimIsDirectorRef.current = false;
    yieldBreathingAndExit2D(true);
    if (stateRef.current.embedHero) {
      heroUserOrbitRef.current = true;
      heroResetOrbitOnArriveRef.current = false;
    }
    const focusPose = computeDeviceFocusPose(focusPointMm);
    startCameraFlight(focusPose.pos, focusPose.target, focusPose.fov, focusPose.durationMs);
    bumpActivity(2600);
  }, [focusPointMm, bumpActivity, startCameraFlight, yieldBreathingAndExit2D, setDirectorCameraLock]);

  // 5b. 同步外部控制面板/首页快捷按钮触发的单设备状态变化 → 同步爆发 3D 点击脉冲反馈
  useEffect(() => {
    const prev = prevSmartStateForPulseRef.current;
    prevSmartStateForPulseRef.current = smartState;
    if (prev && prev.activeScene !== smartState.activeScene) {
      // 触发全屋模式/场景时立即锁定当前镜头（停掉呼吸微移），确保相机位置与目标点偏移严格为 0
      breathingPermYieldedRef.current = true;
      breathingActiveRef.current = false;
      return;
    }
    const fx = interactionFxRef.current;
    const built = builtRef.current;
    if (!prev || !fx || !built) return;
    if (embedHero && smoothedHeroProgressRef.current < 0.72) return;

    const pulseTargets: Array<{ obj: SceneInteractionHostTarget; color: number }> = [];
    for (const strip of smartState.lightStrips) {
      if (!strip.itemId) continue;
      const oldStrip = prev.lightStrips.find((s) => s.id === strip.id);
      if (oldStrip && oldStrip.on !== strip.on) {
        const host = collectItemHostTargets(built, strip.itemId);
        if (host) pulseTargets.push({ obj: host, color: 0xf5c77e });
      }
    }
    for (const app of smartState.appliances ?? []) {
      const oldApp = prev.appliances?.find((a) => a.id === app.id);
      if (oldApp && (oldApp.on !== app.on || oldApp.mode !== app.mode)) {
        const entry = built.itemGroups.get(app.itemId);
        if (entry?.group.visible) {
          const spec = entry.resolved.asset.poweredFx ?? getPoweredFxSpec(entry.resolved.asset.id);
          pulseTargets.push({ obj: entry.group, color: spec?.accentColor ?? 0x38bdf8 });
        }
      }
    }
    for (const tv of smartState.tvs) {
      const oldTv = prev.tvs.find((t) => t.id === tv.id);
      if (oldTv && oldTv.on !== tv.on && tv.itemId) {
        const entry = built.itemGroups.get(tv.itemId);
        if (entry?.group.visible) {
          pulseTargets.push({ obj: entry.group, color: 0x818cf8 });
        }
      }
    }
    for (const lock of smartState.security.locks) {
      const oldLock = prev.security.locks.find((l) => l.id === lock.id);
      if (oldLock && oldLock.locked !== lock.locked) {
        const pivot = built.architecture.group.getObjectByName(`opening_pivot_${lock.openingId}`);
        if (pivot) pulseTargets.push({ obj: pivot, color: 0x34d399 });
      }
    }
    for (const curtain of smartState.curtains) {
      const oldC = prev.curtains.find((c) => c.id === curtain.id);
      if (oldC && Math.abs(oldC.openPercent - curtain.openPercent) >= 15) {
        const obj = smartEffectsRef.current?.getDeviceObject('curtain', curtain.id);
        if (obj) pulseTargets.push({ obj, color: 0xfbbf24 });
      }
    }
    for (const gd of smartState.garageDoors) {
      const oldGd = prev.garageDoors.find((d) => d.id === gd.id);
      if (oldGd && Math.abs(oldGd.openPercent - gd.openPercent) >= 10) {
        const pivot = built.architecture.group.getObjectByName(`opening_pivot_${gd.openingId}`);
        if (pivot) pulseTargets.push({ obj: pivot, color: 0x22e5a8 });
      }
    }
    for (const ch of smartState.evChargers) {
      const oldCh = prev.evChargers.find((c) => c.id === ch.id);
      if (oldCh && oldCh.charging !== ch.charging) {
        const entry = built.itemGroups.get(ch.itemId);
        if (entry?.group.visible) pulseTargets.push({ obj: entry.group, color: 0x22e5a8 });
      }
    }
    for (const veh of smartState.vehicles) {
      const oldVeh = prev.vehicles.find((v) => v.id === veh.id);
      if (
        oldVeh &&
        (oldVeh.headlightsOn !== veh.headlightsOn ||
          oldVeh.cabinPrecondition !== veh.cabinPrecondition ||
          oldVeh.presence !== veh.presence)
      ) {
        const entry = built.itemGroups.get(veh.itemId);
        if (entry?.group.visible) pulseTargets.push({ obj: entry.group, color: 0x22e5a8 });
      }
    }

    if (pulseTargets.length > 0 && pulseTargets.length <= 4) {
      built.setSettledBatchEnabled?.(false);
      for (const t of pulseTargets) {
        fx.triggerClickPulse(t.obj, t.color);
      }
      markNeedsRender(650);
    }
  }, [smartState, embedHero, markNeedsRender]);

  // 6. 统一模型中心选中态底环 + 锚点聚焦呼吸环（零穿模、零 Z-fighting，与资产展台 / 官网首页 100% 共用）
  useEffect(() => {
    const fx = interactionFxRef.current;
    const built = builtRef.current;
    if (!fx || !built) return;

    let targetObj: SceneInteractionHostTarget = null;
    let accentColor = 0x38d9ff;
    if (selectedItemId) {
      const entry = built.itemGroups.get(selectedItemId);
      targetObj = collectItemHostTargets(built, selectedItemId);
      if (entry) {
        const spec = entry.resolved.asset.poweredFx ?? getPoweredFxSpec(entry.resolved.asset.id);
        accentColor = spec?.accentColor ?? 0x38d9ff;
      }
    } else if (selectedSmartDevice && smartEffectsRef.current) {
      const { kind, entityId, segmentName } = selectedSmartDevice;
      if (kind === 'garage_door') {
        const opId = entityId.replace(/^garage_door_/, '');
        targetObj = built.architecture.group.getObjectByName(`opening_pivot_${opId}`) ?? null;
        accentColor = 0x22e5a8;
      } else {
        targetObj = smartEffectsRef.current.getDeviceObject(kind, entityId, segmentName);
        accentColor =
          kind === 'curtain' || kind === 'light_strip' || kind === 'no_main_light'
            ? 0xf5c77e
            : kind === 'floor_heating'
              ? 0xfb923c
              : kind === 'camera' || kind === 'lock' || kind === 'contact'
                ? 0x22e5a8
                : 0x38d9ff;
      }
    }

    fx.setSelectedTarget(targetObj, accentColor);
    bumpActivity(targetObj ? 1200 : 600);
  }, [selectedItemId, selectedSmartDevice, compiled, glbSwapSeq, bumpActivity]);

  // 7. 注册高清无 UI 渲染出图（本地下载 PNG + 供 Eevee 宿主通过 postMessage 抓图插入方案 PDF）
  useEffect(() => {
    if (!onRegisterExportPng && !onRegisterCaptureSnapshot) return;

    const captureSnapshot = (maxWidth = 2560): SnapshotCaptureResult | null => {
      const renderer = rendererRef.current;
      const scene = sceneRef.current;
      const camera = cameraRef.current;
      const container = containerRef.current;
      if (!renderer || !scene || !camera || !container) return null;

      const cur = stateRef.current;
      const origW = container.clientWidth || 1280;
      const origH = container.clientHeight || 800;
      const origDpr = renderer.getPixelRatio();

      const safeMaxW = Math.max(640, Math.min(3840, maxWidth));
      const scale = Math.min(2, safeMaxW / Math.max(origW, 1));
      const targetW = Math.round(origW * scale);
      const targetH = Math.round(origH * scale);

      renderer.setPixelRatio(1);
      renderer.setSize(targetW, targetH, false);
      renderer.shadowMap.needsUpdate = true;
      renderer.render(scene, camera);

      const outCanvas = document.createElement('canvas');
      outCanvas.width = targetW;
      outCanvas.height = targetH;
      const ctx = outCanvas.getContext('2d');
      if (ctx) {
        const bgStops: Record<StudioTheme, [string, string, string]> = {
          night: ['#1b1a1e', '#0e0e11', '#050507'],
          mist: ['#8fa3bc', '#6f849f', '#536882'],
          sunny: ['#b4bec8', '#8e9ba8', '#6a7886'],
          sunset: ['#c9804b', '#7c4c34', '#1f1b26'],
        };
        const [c0, c1, c2] = bgStops[cur.theme];
        const grad = ctx.createRadialGradient(
          targetW * 0.52,
          targetH * 0.44,
          targetW * 0.04,
          targetW * 0.52,
          targetH * 0.48,
          targetW * 0.78
        );
        grad.addColorStop(0, c0);
        grad.addColorStop(0.55, c1);
        grad.addColorStop(1, c2);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(renderer.domElement, 0, 0, targetW, targetH);
      }

      // 立即恢复实时视口尺寸与 DPR
      renderer.setPixelRatio(origDpr);
      renderer.setSize(origW, origH, false);
      renderer.render(scene, camera);

      return {
        dataUrl: outCanvas.toDataURL('image/png'),
        width: targetW,
        height: targetH,
      };
    };

    const exportPng = () => {
      const result = captureSnapshot(2560);
      if (!result) return;
      const cur = stateRef.current;
      const a = document.createElement('a');
      a.href = result.dataUrl;
      a.download = `eevee-3d-${cur.theme}-${cur.weather}-${Math.round(cur.solarHour)}h.png`;
      a.click();
    };

    onRegisterExportPng?.(exportPng);
    onRegisterCaptureSnapshot?.(captureSnapshot);
    return () => {
      onRegisterExportPng?.(null);
      onRegisterCaptureSnapshot?.(null);
    };
  }, [onRegisterExportPng, onRegisterCaptureSnapshot]);

  const handleOverlayClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-room-id]');
    const roomId = btn?.dataset.roomId;
    if (roomId && onSelectRoom) {
      onSelectRoom(roomId);
    }
  };

  const handleSkipMorph = () => {
    const morph = blueprintMorphRef.current;
    if (!morph?.isActive()) return;
    const targetMode = morph.getViewMode();
    morph.skip(builtRef.current, targetMode);
    if (targetMode === '2d') {
      const planPose = morph.getPlanCameraPose();
      startCameraFlight(planPose.pos, planPose.target, planPose.fov, 650);
    } else {
      const destPos = new THREE.Vector3();
      const destTarget = new THREE.Vector3();
      setStandaloneIsoVectors(compiled, destPos, destTarget);
      startCameraFlight(destPos, destTarget, 32, 650);
    }
    const nextStage = targetMode === '2d' ? 'plan_2d' : 'complete';
    lastMorphHudKeyRef.current = `false:${targetMode}:${morph.getStatus().direction}:${nextStage}`;
    setMorphHud({
      active: false,
      viewMode: targetMode,
      direction: morph.getStatus().direction,
      stageId: nextStage,
      stageIndex: targetMode === '2d' ? 1 : 4,
      stageLabel: '',
    });
    bumpActivity(1800);
  };

  return (
    <div
      className="viewport-root"
      onWheel={
        embedHero && onHeroWheel
          ? (e) => {
              if (!heroFreeExploreRef.current) {
                onHeroWheel(e.deltaY);
              }
            }
          : undefined
      }
    >
      <div ref={containerRef} className="viewport-canvas" />
      <div
        ref={hoverTipRef}
        className="powered-hover-tip"
        role="tooltip"
        style={{ opacity: 0, visibility: 'hidden' }}
      >
        <span data-role="title" className="powered-hover-tip-title" />
        <span data-role="hint" className="powered-hover-tip-hint" />
      </div>
      <svg ref={svgOverlayRef} className="callout-svg" />
      <div ref={labelsContainerRef} className="callout-layer" onClick={handleOverlayClick} />
      {!embedHero && morphHud.active && (
        <div className="morph-stage-hud glass-pill" role="status" aria-live="polite">
          <span className="morph-stage-dot" />
          <span className="morph-stage-badge">
            {morphHud.direction === 'to_2d' ? '3D → 2D' : '2D → 3D'}
          </span>
          <span className="morph-stage-label">{morphHud.stageLabel}</span>
          <div className="morph-progress-track">
            <div ref={morphBarRef} className="morph-progress-fill" />
          </div>
          <button
            type="button"
            className="morph-skip-btn"
            onClick={handleSkipMorph}
            title="跳过过渡动画"
          >
            跳过
          </button>
        </div>
      )}
      {!embedHero && !morphHud.active && morphHud.viewMode === '2d' && (
        <div className="morph-stage-hud morph-2d-bar glass-pill">
          <span className="morph-stage-badge">2D 建筑平面图</span>
          <span className="morph-stage-hint">拖动平移 · 滚轮缩放 · 快捷键 T</span>
          <button
            type="button"
            className="morph-enter-3d-btn"
            onClick={() => onViewDimensionChange?.('3d')}
          >
            升维进入 3D →
          </button>
        </div>
      )}
    </div>
  );
};
