import * as THREE from 'three';
import { mm } from '../core/geometryUtils';
import type { AssetDefinition, DimensionsMm, PoweredFxLifecycleState } from '../core/types';
import {
  buildHoloCornerBracketsGeometry,
  createFootprintContourGlowShaderMaterial,
  createHoloHudRingShaderMaterial,
  OPTICAL_PALETTES,
} from './poweredFxShaders';

/** 渐进启动过渡时长（0.40s，严格落在 0.35–0.45s 区间，告别生硬瞬切） */
export const FX_STARTING_DURATION_SEC = 0.4;
/** 平滑关机衰减时长（0.35s 平滑衰减归零） */
export const FX_STOPPING_DURATION_SEC = 0.35;
/** 点击反馈脉冲波纹时长 */
export const FX_CLICK_PULSE_DURATION_SEC = 0.52;

const NO_RAYCAST = () => {};

function disableRaycast<T extends THREE.Object3D>(obj: T): T {
  obj.raycast = NO_RAYCAST;
  return obj;
}

const REFINED_CHAMPAGNE = new THREE.Color(0xd8c39a);
const REFINED_ICE = new THREE.Color(0xa9d6de);
const REFINED_WHITE = new THREE.Color(0xffffff);
const scratchHsl = { h: 0, s: 0, l: 0 };

/**
 * 交互反馈低饱和色对（#552）：暖色系主题色收敛到克制香槟金，其余收敛到冰青，
 * 只保留约 4 成原色相区分设备类别，告别高饱和刺眼双环。
 */
export function deriveRefinedInteractionColors(accentHex: number): { core: THREE.Color; halo: THREE.Color } {
  const accent = new THREE.Color(accentHex);
  accent.getHSL(scratchHsl);
  const warm = scratchHsl.h > 0.02 && scratchHsl.h < 0.2;
  const halo = accent.clone().lerp(warm ? REFINED_CHAMPAGNE : REFINED_ICE, 0.6);
  const core = halo.clone().lerp(REFINED_WHITE, 0.62);
  return { core, halo };
}

export function easeOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  const inv = 1 - x;
  return 1 - inv * inv * inv;
}

export function easeInOutQuad(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) * 0.5;
}

export interface PoweredAssetFxStateSnapshot {
  hovered: boolean;
  selected: boolean;
  active: boolean;
  pulseActive: boolean;
  /** 0..1 渐进启停缓动包络（0 = 完全待机，0..1 = starting/stopping 缓动，1 = 稳态运行） */
  powerLevel: number;
  /** 统一五态生命周期聚合态 */
  lifecycleState: PoweredFxLifecycleState;
}

export function getLocalBoundsFromSpec(asset: AssetDefinition, sizeMm: DimensionsMm): ModelLocalBounds {
  const w = mm(sizeMm.width);
  const h = mm(sizeMm.height);
  const d = mm(sizeMm.depth);
  const minY = asset.pivotY === 'center' ? -h * 0.5 : asset.pivotY === 'top' ? -h : 0;
  const maxY = minY + h;
  const minZ = asset.pivotZ === 'back' ? 0 : -d * 0.5;
  const maxZ = minZ + d;
  return { w, h, d, minY, maxY, centerY: (minY + maxY) * 0.5, minZ, maxZ, centerZ: (minZ + maxZ) * 0.5 };
}

export interface ModelLocalBounds {
  w: number;
  h: number;
  d: number;
  minY: number;
  maxY: number;
  centerY: number;
  minZ: number;
  maxZ: number;
  centerZ: number;
}

export interface PoweredFxLifecycleStepResult {
  powerLevel: number;
  clickResponse: number;
  pulseProgress: number;
  pulseActive: boolean;
  pulseJustFinished: boolean;
  ramping: boolean;
}

export interface PoweredFxLifecycleTracker {
  setHovered: (hovered: boolean) => void;
  setSelected: (selected: boolean) => void;
  triggerClick: () => void;
  setActive: (active: boolean, immediate?: boolean) => boolean;
  step: (dtSec: number) => PoweredFxLifecycleStepResult;
  getSnapshot: () => PoweredAssetFxStateSnapshot;
  isPowerVisible: () => boolean;
}

/**
 * 统一模型中心五态交互生命周期状态机：
 * `idle` / `hover` / `selected` / `click` / `starting (0.40s 渐进启动)` → `running`（关机 0.35s 平滑归零）
 */
export function createPoweredFxLifecycleTracker(stoppingDuration?: number): PoweredFxLifecycleTracker {
  let hovered = false;
  let selected = false;
  let active = false;
  let powerLevel = 0;
  let rampFrom = 0;
  let rampTo = 0;
  let rampElapsed = 0;
  let rampDuration = FX_STARTING_DURATION_SEC;
  let ramping = false;
  let pulseAge = -1;
  let clickResponse = 0;
  const stepResult: PoweredFxLifecycleStepResult = {
    powerLevel: 0,
    clickResponse: 0,
    pulseProgress: -1,
    pulseActive: false,
    pulseJustFinished: false,
    ramping: false,
  };

  const computeLifecycleState = (): PoweredFxLifecycleState => {
    if (pulseAge >= 0) return 'click';
    if (active) {
      return powerLevel < 0.995 ? 'starting' : 'running';
    }
    if (powerLevel > 0.005) return 'starting';
    if (selected) return 'selected';
    if (hovered) return 'hover';
    return 'idle';
  };

  return {
    setHovered(next) {
      hovered = next;
    },
    setSelected(next) {
      selected = next;
    },
    triggerClick() {
      pulseAge = 0;
      clickResponse = 1;
    },
    setActive(next, immediate = false) {
      const changed = active !== next;
      active = next;
      const target = next ? 1 : 0;
      if (immediate) {
        powerLevel = target;
        rampFrom = target;
        rampTo = target;
        rampElapsed = rampDuration;
        ramping = false;
        return changed;
      }
      if (ramping && rampTo === target) {
        return changed;
      }
      if (Math.abs(powerLevel - target) > 1e-4) {
        rampFrom = powerLevel;
        rampTo = target;
        rampElapsed = 0;
        rampDuration = next ? FX_STARTING_DURATION_SEC : stoppingDuration ?? FX_STOPPING_DURATION_SEC;
        ramping = true;
      } else {
        powerLevel = target;
        ramping = false;
      }
      return changed;
    },
    step(dtSec) {
      const safeDt = Number.isFinite(dtSec) && dtSec > 0 ? Math.min(dtSec, 0.1) : 0.016;
      if (ramping) {
        // A dropped frame still counts towards a timed shutdown. Keep bounce integration bounded.
        const rampDt = !active && Number.isFinite(dtSec)
          ? Math.max(safeDt, dtSec) : safeDt;
        rampElapsed = Math.min(rampDuration, rampElapsed + rampDt);
        const rawT = rampDuration > 1e-5 ? rampElapsed / rampDuration : 1;
        const eased = rampTo > rampFrom ? easeOutCubic(rawT) : easeInOutQuad(rawT);
        powerLevel = rampFrom + (rampTo - rampFrom) * eased;
        if (rawT >= 1) {
          powerLevel = rampTo;
          ramping = false;
        }
      }

      let pulseJustFinished = false;
      let pulseProgress = -1;
      if (pulseAge >= 0) {
        pulseAge += safeDt;
        const t = pulseAge / FX_CLICK_PULSE_DURATION_SEC;
        if (t >= 1) {
          pulseAge = -1;
          clickResponse = 0;
          pulseJustFinished = true;
        } else {
          pulseProgress = t;
          clickResponse = Math.pow(1 - t, 1.85);
        }
      } else {
        clickResponse = 0;
      }

      stepResult.powerLevel = powerLevel;
      stepResult.clickResponse = clickResponse;
      stepResult.pulseProgress = pulseProgress;
      stepResult.pulseActive = pulseAge >= 0;
      stepResult.pulseJustFinished = pulseJustFinished;
      stepResult.ramping = ramping;
      return stepResult;
    },
    getSnapshot() {
      return {
        hovered,
        selected,
        active,
        pulseActive: pulseAge >= 0,
        powerLevel,
        lifecycleState: computeLifecycleState(),
      };
    },
    isPowerVisible() {
      return active || powerLevel > 0;
    },
  };
}

// ============================================================================
// 共享模型贴合三层交互视觉构建器（Hover 轻泛光 / Selected 精雕微光底环 + 锚点呼吸环 / Click 脉冲波）
// ============================================================================

export interface ModelInteractionLayers {
  hoverGroup: THREE.Group;
  selectedGroup: THREE.Group;
  pulseGroup: THREE.Group;
  setHoverVisible: (v: boolean) => void;
  setSelectedVisible: (v: boolean) => void;
  triggerClickVisual: (overrideColor?: number) => void;
  updateHover: (elapsedSec: number) => void;
  updateSelected: (elapsedSec: number) => void;
  updatePulse: (progress: number, elapsedSec: number) => void;
  hidePulse: () => void;
}

export function buildModelInteractionLayers(
  b: ModelLocalBounds,
  accentColor: number,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T
): ModelInteractionLayers {
  const footprintR = Math.hypot(b.w, b.d) * 0.54;
  const footW = b.w;
  const footD = Math.max(0.25 * b.w, b.d);
  const aspect = THREE.MathUtils.clamp(footW / footD, 0.25, 4.2);
  const cornerRadius = aspect > 1.8 || aspect < 0.55 ? 0.16 : 0.28;
  const specOptical = deriveRefinedInteractionColors(accentColor);
  const pad = Math.min(0.04, Math.max(0.003, Math.min(b.w, b.h, b.d) * 0.09));

  const baseY = b.minY === 0 ? 0.003 : b.minY - Math.min(0.012, b.h * 0.045);
  const makeBrackets = (
    padMult: number,
    frac: number,
    color: THREE.Color | number,
    opacity: number,
    ro: number,
    parent: THREE.Group
  ) => {
    const geo = trackGeo(
      buildHoloCornerBracketsGeometry(b.w + pad * padMult, b.h + pad * padMult, b.d + pad * padMult, frac)
    );
    const mat = trackMat(
      new THREE.LineBasicMaterial({
        color,
        transparent: true,
        opacity,
        depthTest: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    const segs = disableRaycast(new THREE.LineSegments(geo, mat));
    segs.position.set(0, b.centerY, b.centerZ);
    segs.renderOrder = ro;
    parent.add(segs);
    return { mat, segs };
  };

  const makeFloorPlane = (
    w: number,
    d: number,
    mat: THREE.Material,
    ro: number,
    y: number,
    parent: THREE.Group,
    name: string
  ) => {
    const geo = trackGeo(new THREE.PlaneGeometry(w, d));
    geo.rotateX(-Math.PI / 2);
    const mesh = disableRaycast(new THREE.Mesh(geo, trackMat(mat)));
    mesh.position.set(0, y, b.centerZ);
    mesh.renderOrder = ro;
    mesh.name = name;
    parent.add(mesh);
    return mesh;
  };

  // 1. Hover 图层：贴合模型投影轮廓的柔和底座泛光引导 + 轻盈 8 角轮廓角标 + 轻柔基座细环
  const hoverGroup = new THREE.Group();
  hoverGroup.name = 'fx_hover_layer';
  hoverGroup.visible = false;

  const isLargeFootprint = Math.max(footW, footD) > 2.2;
  const hoverContourMat = createFootprintContourGlowShaderMaterial({
    coreColor: specOptical.core.getHex(),
    haloColor: specOptical.halo.getHex(),
    opacity: isLargeFootprint ? 0.35 : 0.78,
    aspect,
    cornerRadius,
    mode: 0,
    intensity: isLargeFootprint ? 0.52 : 0.85,
  });
  makeFloorPlane(footW * (isLargeFootprint ? 1.2 : 1.38), footD * (isLargeFootprint ? 1.18 : 1.38), hoverContourMat, 22, baseY, hoverGroup, 'fx_hover_contour_glow');

  const hoverBracket = makeBrackets(1.8, 0.22, specOptical.core, isLargeFootprint ? 0.28 : 0.62, 24, hoverGroup);

  // 2. Selected 图层：贴合模型投影尺寸的精雕微光底环 + 锚点聚焦呼吸环（零穿模、零 Z-fighting）
  const selectedGroup = new THREE.Group();
  selectedGroup.name = 'fx_selected_layer';
  selectedGroup.visible = false;

  const selectedContourMat = createFootprintContourGlowShaderMaterial({
    coreColor: specOptical.core.getHex(),
    haloColor: specOptical.halo.getHex(),
    opacity: isLargeFootprint ? 0.42 : 0.94,
    aspect,
    cornerRadius,
    mode: 1,
    intensity: isLargeFootprint ? 0.55 : 0.92,
  });
  makeFloorPlane(footW * (isLargeFootprint ? 1.22 : 1.44), footD * (isLargeFootprint ? 1.2 : 1.44), selectedContourMat, 24, baseY, selectedGroup, 'fx_selected_base_ring');

  const anchorRingSize = Math.min(Math.min(footW, footD) * 0.92, footprintR * 1.45);
  const selectedAnchorMat = createHoloHudRingShaderMaterial({
    coreColor: specOptical.core.getHex(),
    haloColor: specOptical.halo.getHex(),
    opacity: 0.8,
    radius1: 0.8,
    thickness1: 0.0045,
    radius2: 0.6,
    thickness2: 0.0034,
    tickCount: 60,
    tickDuty: 0.24,
    rotSpeed1: -0.12,
    rotSpeed2: 0.42,
    sweepArc: 0,
    sweepFill: 0,
    centerDot: 0,
    expandMode: 0,
    intensity: 0.65,
  });
  selectedAnchorMat.polygonOffset = true;
  selectedAnchorMat.polygonOffsetFactor = -4;
  selectedAnchorMat.polygonOffsetUnits = -4;
  const selectedAnchorMesh = makeFloorPlane(
    anchorRingSize,
    anchorRingSize,
    selectedAnchorMat,
    25,
    baseY,
    selectedGroup,
    'fx_selected_anchor_ring'
  );
  const selectedBracket = makeBrackets(2.1, 0.2, specOptical.core, 0.56, 26, selectedGroup);

  // 3. Click 脉冲图层：极细双波微涟漪 + 角标柔和淡入淡出
  const pulseGroup = new THREE.Group();
  pulseGroup.name = 'fx_click_pulse_layer';
  pulseGroup.visible = false;

  const pulseWaveMat = createHoloHudRingShaderMaterial({
    coreColor: specOptical.core.getHex(),
    haloColor: specOptical.halo.getHex(),
    opacity: 0.72,
    thickness1: 0.0052,
    thickness2: 0.0038,
    expandMode: 2,
    intensity: 1.05,
  });
  pulseWaveMat.polygonOffset = true;
  pulseWaveMat.polygonOffsetFactor = -5;
  pulseWaveMat.polygonOffsetUnits = -5;
  makeFloorPlane(footprintR * 3.4, footprintR * 3.4, pulseWaveMat, 27, baseY, pulseGroup, 'fx_click_pulse_wave');

  const pulseFlash = makeBrackets(2.5, 0.26, 0xffffff, 0, 28, pulseGroup);

  return {
    hoverGroup,
    selectedGroup,
    pulseGroup,
    setHoverVisible(v) {
      hoverGroup.visible = v;
    },
    setSelectedVisible(v) {
      selectedGroup.visible = v;
    },
    triggerClickVisual(overrideColor) {
      pulseGroup.visible = true;
      const pal = deriveRefinedInteractionColors(overrideColor ?? accentColor);
      pulseWaveMat.uniforms.uCoreColor.value.copy(pal.core);
      pulseWaveMat.uniforms.uHaloColor.value.copy(pal.halo);
      pulseWaveMat.uniforms.uProgress.value = 0;
      pulseWaveMat.uniforms.uOpacity.value = 0.72;
      pulseFlash.mat.color.copy(pal.core);
      pulseFlash.mat.opacity = 0;
      pulseFlash.segs.scale.setScalar(1.0);
    },
    updateHover(elapsedSec) {
      const breath = 0.5 + 0.5 * Math.sin(elapsedSec * 1.8);
      hoverBracket.mat.opacity = 0.2 + 0.1 * breath;
      hoverContourMat.uniforms.uTime.value = elapsedSec;
      hoverContourMat.uniforms.uOpacity.value = 0.32 + 0.08 * breath;
    },
    updateSelected(elapsedSec) {
      const breath = 0.5 + 0.5 * Math.sin(elapsedSec * 1.6);
      selectedContourMat.uniforms.uTime.value = elapsedSec;
      selectedContourMat.uniforms.uOpacity.value = 0.36 + 0.08 * breath;
      selectedAnchorMat.uniforms.uTime.value = elapsedSec;
      selectedAnchorMat.uniforms.uOpacity.value = 0.32 + 0.1 * breath;
      selectedAnchorMesh.scale.setScalar(0.985 + 0.025 * breath);
      selectedBracket.mat.opacity = 0.18 + 0.1 * breath;
    },
    updatePulse(progress, elapsedSec) {
      pulseWaveMat.uniforms.uProgress.value = progress;
      pulseWaveMat.uniforms.uTime.value = elapsedSec;
      pulseFlash.mat.opacity = 0.4 * THREE.MathUtils.smoothstep(progress, 0, 0.14) * Math.pow(1 - progress, 1.6);
      pulseFlash.segs.scale.setScalar(1 + easeOutCubic(progress) * 0.05);
    },
    hidePulse() {
      pulseGroup.visible = false;
    },
  };
}

// ============================================================================
// 全场景统一五态交互叠加层（供 FloorPlanViewport 住宅 3D 沙盘与官网首页 3D 共用）
// ============================================================================

export type SceneInteractionHostTarget =
  | THREE.Object3D
  | ReadonlyArray<THREE.Object3D>
  | null;

export interface SceneInteractionFxOverlay {
  root: THREE.Group;
  setHoverTarget: (hostObj: SceneInteractionHostTarget, accentColor?: number) => void;
  setSelectedTarget: (hostObj: SceneInteractionHostTarget, accentColor?: number) => void;
  triggerClickPulse: (hostObj: SceneInteractionHostTarget, accentColor?: number) => void;
  update: (dtSec: number, elapsedSec: number) => boolean;
  getHoverActive: () => boolean;
  getSelectedActive: () => boolean;
  getActivePulseCount: () => number;
  dispose: () => void;
}

interface ActiveClickPulse {
  group: THREE.Group;
  waveMat: THREE.ShaderMaterial;
  flashBrackets: THREE.LineSegments;
  flashMat: THREE.LineBasicMaterial;
  baseBracketScale: THREE.Vector3;
  bounceTarget: THREE.Object3D | null;
  origScale: THREE.Vector3;
  age: number;
  duration: number;
}

function isHostArray(
  target: SceneInteractionHostTarget
): target is readonly THREE.Object3D[] {
  return Array.isArray(target);
}

/** 仅统计可见且具备真实颜色写入的实体网格包围盒，避免 Layer 2 隐形热区与特效线撑大投影底环；支持多段折线灯带合组计算 */
function computeSolidObjectBounds(
  hostTarget: THREE.Object3D | ReadonlyArray<THREE.Object3D>,
  targetBox: THREE.Box3,
  scratchBox: THREE.Box3
): boolean {
  const hosts: readonly THREE.Object3D[] = isHostArray(hostTarget) ? hostTarget : [hostTarget];
  targetBox.makeEmpty();
  for (const hostObj of hosts) {
    hostObj.updateWorldMatrix(true, true);
    hostObj.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !obj.visible) return;
      const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      if (!mat || mat.colorWrite === false) return;
      if (obj.raycast !== THREE.Mesh.prototype.raycast) return;
      scratchBox.setFromObject(obj);
      if (!scratchBox.isEmpty()) targetBox.union(scratchBox);
    });
  }
  if (targetBox.isEmpty()) {
    for (const hostObj of hosts) {
      scratchBox.setFromObject(hostObj);
      if (!scratchBox.isEmpty()) targetBox.union(scratchBox);
    }
  }
  return !targetBox.isEmpty();
}

export function createSceneInteractionFxOverlay(scene: THREE.Scene): SceneInteractionFxOverlay {
  const root = new THREE.Group();
  root.name = 'powered_scene_interaction_fx';
  scene.add(root);

  const tmpBox = new THREE.Box3();
  const scratchBox = new THREE.Box3();
  const tmpCenter = new THREE.Vector3();
  const tmpSize = new THREE.Vector3();

  const unitBracketsGeo = buildHoloCornerBracketsGeometry(1, 1, 1, 0.22);
  const unitPlaneGeo = new THREE.PlaneGeometry(1, 1);
  unitPlaneGeo.rotateX(-Math.PI / 2);

  // ---- Hover 层：贴合投影轮廓的极淡底框 + 发丝级 8 角标（#552 降亮度、低饱和） ----
  const hoverGroup = new THREE.Group();
  hoverGroup.name = 'scene_hover_highlight';
  hoverGroup.visible = false;

  const hoverBracketMat = new THREE.LineBasicMaterial({
    color: OPTICAL_PALETTES.cool.core,
    transparent: true,
    opacity: 0.32,
    depthTest: false,
    blending: THREE.AdditiveBlending,
  });
  const hoverOutline = disableRaycast(new THREE.LineSegments(unitBracketsGeo, hoverBracketMat));
  hoverOutline.renderOrder = 25;
  hoverGroup.add(hoverOutline);

  const hoverContourMat = createFootprintContourGlowShaderMaterial({
    coreColor: OPTICAL_PALETTES.cool.core,
    haloColor: OPTICAL_PALETTES.cool.halo,
    opacity: 0.5,
    mode: 0,
    intensity: 0.62,
  });
  const hoverContour = disableRaycast(new THREE.Mesh(unitPlaneGeo, hoverContourMat));
  hoverContour.name = 'scene_hover_contour_glow';
  hoverContour.renderOrder = 23;
  hoverGroup.add(hoverContour);
  root.add(hoverGroup);

  // ---- Selected 层：极淡投影底环 + 极细建筑全息双层刻度微环（外圈 60 格细刻度慢转、内圈细线轻扫） ----
  const selectedGroup = new THREE.Group();
  selectedGroup.name = 'scene_selected_highlight';
  selectedGroup.visible = false;

  const selectedContourMat = createFootprintContourGlowShaderMaterial({
    coreColor: OPTICAL_PALETTES.cool.core,
    haloColor: OPTICAL_PALETTES.cool.halo,
    opacity: 0.62,
    mode: 1,
    intensity: 0.66,
  });
  const selectedContour = disableRaycast(new THREE.Mesh(unitPlaneGeo, selectedContourMat));
  selectedContour.name = 'scene_selected_base_ring';
  selectedContour.renderOrder = 24;
  selectedGroup.add(selectedContour);

  const selectedAnchorMat = createHoloHudRingShaderMaterial({
    coreColor: OPTICAL_PALETTES.cool.core,
    haloColor: OPTICAL_PALETTES.cool.halo,
    opacity: 0.72,
    radius1: 0.8,
    thickness1: 0.0042,
    radius2: 0.6,
    thickness2: 0.0032,
    tickCount: 60,
    tickDuty: 0.24,
    rotSpeed1: -0.12,
    rotSpeed2: 0.42,
    sweepArc: 0.9,
    sweepFill: 0,
    centerDot: 0.016,
    expandMode: 0,
    intensity: 1.0,
  });
  selectedAnchorMat.polygonOffset = true;
  selectedAnchorMat.polygonOffsetFactor = -4;
  selectedAnchorMat.polygonOffsetUnits = -4;
  const selectedAnchor = disableRaycast(new THREE.Mesh(unitPlaneGeo, selectedAnchorMat));
  selectedAnchor.name = 'scene_selected_anchor_ring';
  selectedAnchor.renderOrder = 25;
  selectedGroup.add(selectedAnchor);

  const selectedBracketMat = new THREE.LineBasicMaterial({
    color: OPTICAL_PALETTES.cool.core,
    transparent: true,
    opacity: 0.3,
    depthTest: false,
    blending: THREE.AdditiveBlending,
  });
  const selectedBrackets = disableRaycast(new THREE.LineSegments(unitBracketsGeo, selectedBracketMat));
  selectedBrackets.name = 'scene_selected_brackets';
  selectedBrackets.renderOrder = 26;
  selectedGroup.add(selectedBrackets);
  root.add(selectedGroup);

  let hoveredHost: SceneInteractionHostTarget = null;
  let selectedHost: SceneInteractionHostTarget = null;
  let selectedAnchorBaseScale = 0.5;
  const activePulses: ActiveClickPulse[] = [];

  const syncFittedContour = (
    mesh: THREE.Mesh,
    mat: THREE.ShaderMaterial,
    center: THREE.Vector3,
    size: THREE.Vector3,
    minY: number,
    yLift: number,
    expandMult: number,
    pal: { core: THREE.Color; halo: THREE.Color },
    baseIntensity: number
  ) => {
    const fw = Math.max(0.24, size.x);
    const fd = Math.max(0.24, size.z);
    const maxSpan = Math.max(fw, fd);
    const isRoomScaleSpan = maxSpan > 1.8;
    // 房间级大跨度多段折线灯带收紧外扩系数贴齐灯槽周界（0.72 * 1.38 ≈ 0.994），避免光环越出房间外墙并保持柔光精致度
    const effectiveExpand = isRoomScaleSpan ? Math.min(expandMult, 1.38) : expandMult;
    const aspect = THREE.MathUtils.clamp(fw / fd, 0.25, 4.2);
    mesh.position.set(center.x, Math.max(0.02, minY + yLift), center.z);
    mesh.scale.set(fw * effectiveExpand, 1, fd * effectiveExpand);
    mat.uniforms.uAspect.value = aspect;
    mat.uniforms.uCornerRadius.value = isRoomScaleSpan
      ? 0.08
      : aspect > 1.8 || aspect < 0.55
        ? 0.16
        : 0.28;
    mat.uniforms.uCoreColor.value.copy(pal.core);
    mat.uniforms.uHaloColor.value.copy(pal.halo);
    mat.uniforms.uIntensity.value = isRoomScaleSpan ? baseIntensity * 0.6 : baseIntensity;
  };

  const setHoverTarget = (hostObj: SceneInteractionHostTarget, accentColor = 0x38d9ff) => {
    hoveredHost = hostObj;
    if (
      !hostObj ||
      (isHostArray(hostObj) && hostObj.length === 0) ||
      !computeSolidObjectBounds(hostObj, tmpBox, scratchBox)
    ) {
      hoverGroup.visible = false;
      return;
    }
    tmpBox.getCenter(tmpCenter);
    tmpBox.getSize(tmpSize);

    const pal = deriveRefinedInteractionColors(accentColor);
    hoverOutline.position.copy(tmpCenter);
    hoverOutline.scale.set(
      Math.max(0.12, tmpSize.x + Math.max(0.024, tmpSize.x * 0.05)),
      Math.max(0.12, tmpSize.y + Math.max(0.024, tmpSize.y * 0.05)),
      Math.max(0.12, tmpSize.z + Math.max(0.024, tmpSize.z * 0.05))
    );
    hoverBracketMat.color.copy(pal.core);
    syncFittedContour(hoverContour, hoverContourMat, tmpCenter, tmpSize, tmpBox.min.y, 0.016, 1.28, pal, 0.62);
    hoverGroup.visible = true;
  };

  const setSelectedTarget = (hostObj: SceneInteractionHostTarget, accentColor = 0x38d9ff) => {
    selectedHost = hostObj;
    if (
      !hostObj ||
      (isHostArray(hostObj) && hostObj.length === 0) ||
      !computeSolidObjectBounds(hostObj, tmpBox, scratchBox)
    ) {
      selectedGroup.visible = false;
      return;
    }
    tmpBox.getCenter(tmpCenter);
    tmpBox.getSize(tmpSize);

    const pal = deriveRefinedInteractionColors(accentColor);
    syncFittedContour(selectedContour, selectedContourMat, tmpCenter, tmpSize, tmpBox.min.y, 0.02, 1.34, pal, 0.66);

    selectedAnchorBaseScale = Math.max(0.4, Math.min(Math.hypot(tmpSize.x, tmpSize.z) * 1.3, 2.2));
    selectedAnchor.position.set(tmpCenter.x, Math.max(0.024, tmpBox.min.y + 0.024), tmpCenter.z);
    selectedAnchor.scale.set(selectedAnchorBaseScale, 1, selectedAnchorBaseScale);
    selectedAnchorMat.uniforms.uCoreColor.value.copy(pal.core);
    selectedAnchorMat.uniforms.uHaloColor.value.copy(pal.halo);

    selectedBrackets.position.copy(tmpCenter);
    selectedBrackets.scale.set(
      Math.max(0.12, tmpSize.x + Math.max(0.03, tmpSize.x * 0.06)),
      Math.max(0.12, tmpSize.y + Math.max(0.03, tmpSize.y * 0.06)),
      Math.max(0.12, tmpSize.z + Math.max(0.03, tmpSize.z * 0.06))
    );
    selectedBracketMat.color.copy(pal.core);
    selectedGroup.visible = true;
  };

  const triggerClickPulse = (hostObj: SceneInteractionHostTarget, accentColor = 0x38d9ff) => {
    if (
      !hostObj ||
      (isHostArray(hostObj) && hostObj.length === 0) ||
      !computeSolidObjectBounds(hostObj, tmpBox, scratchBox)
    ) {
      return;
    }
    tmpBox.getCenter(tmpCenter);
    tmpBox.getSize(tmpSize);

    const pal = deriveRefinedInteractionColors(accentColor);
    const pulseGrp = new THREE.Group();
    const baseR = Math.max(0.2, Math.min(1.65, Math.hypot(tmpSize.x, tmpSize.z) * 0.52));
    // 丝滑微涟漪：极细双波、低强度，扩散半径收窄，告别厚重刺眼的冲击波
    const waveMat = createHoloHudRingShaderMaterial({
      coreColor: pal.core.getHex(),
      haloColor: pal.halo.getHex(),
      opacity: 0.7,
      thickness1: 0.0052,
      thickness2: 0.0038,
      expandMode: 2,
      intensity: 1.05,
    });
    waveMat.polygonOffset = true;
    waveMat.polygonOffsetFactor = -5;
    waveMat.polygonOffsetUnits = -5;
    const waveMesh = disableRaycast(new THREE.Mesh(unitPlaneGeo, waveMat));
    waveMesh.position.set(tmpCenter.x, Math.max(0.03, tmpBox.min.y + 0.026), tmpCenter.z);
    waveMesh.scale.set(baseR * 3.4, 1, baseR * 3.4);
    waveMesh.renderOrder = 27;
    pulseGrp.add(waveMesh);

    const flashMat = new THREE.LineBasicMaterial({
      color: pal.core,
      transparent: true,
      opacity: 0,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    const flashBrackets = disableRaycast(new THREE.LineSegments(unitBracketsGeo, flashMat));
    flashBrackets.position.copy(tmpCenter);
    const baseBracketScale = new THREE.Vector3(
      Math.max(0.12, tmpSize.x + 0.028),
      Math.max(0.12, tmpSize.y + 0.028),
      Math.max(0.12, tmpSize.z + 0.028)
    );
    flashBrackets.scale.copy(baseBracketScale);
    flashBrackets.renderOrder = 28;
    pulseGrp.add(flashBrackets);
    root.add(pulseGrp);

    const singleHost: THREE.Object3D | null = isHostArray(hostObj) ? null : hostObj;
    const canBounce =
      singleHost !== null &&
      singleHost.userData?.selectableType === 'item' &&
      !activePulses.some((p) => p.bounceTarget === singleHost);
    activePulses.push({
      group: pulseGrp,
      waveMat,
      flashBrackets,
      flashMat,
      baseBracketScale,
      bounceTarget: canBounce ? singleHost : null,
      origScale: singleHost ? singleHost.scale.clone() : new THREE.Vector3(1, 1, 1),
      age: 0,
      duration: FX_CLICK_PULSE_DURATION_SEC,
    });
  };

  const cleanupPulse = (p: ActiveClickPulse) => {
    if (p.bounceTarget) p.bounceTarget.scale.copy(p.origScale);
    p.waveMat.dispose();
    p.flashMat.dispose();
    root.remove(p.group);
  };

  const update = (dtSec: number, elapsedSec: number): boolean => {
    const safeDt = Number.isFinite(dtSec) && dtSec > 0 ? Math.min(dtSec, 0.1) : 0.016;
    const safeElapsed = Number.isFinite(elapsedSec) ? elapsedSec : 0;
    let needsRender = false;

    if (hoverGroup.visible && hoveredHost) {
      needsRender = true;
      const breath = 0.5 + 0.5 * Math.sin(safeElapsed * 1.8);
      hoverBracketMat.opacity = 0.24 + 0.12 * breath;
      hoverContourMat.uniforms.uTime.value = safeElapsed;
      hoverContourMat.uniforms.uOpacity.value = 0.38 + 0.08 * breath;
    }

    if (selectedGroup.visible && selectedHost) {
      needsRender = true;
      const breath = 0.5 + 0.5 * Math.sin(safeElapsed * 1.6);
      selectedContourMat.uniforms.uTime.value = safeElapsed;
      selectedContourMat.uniforms.uOpacity.value = 0.44 + 0.08 * breath;
      selectedAnchorMat.uniforms.uTime.value = safeElapsed;
      selectedAnchorMat.uniforms.uOpacity.value = 0.62 + 0.14 * breath;
      const anchorScale = selectedAnchorBaseScale * (0.985 + 0.025 * breath);
      selectedAnchor.scale.set(anchorScale, 1, anchorScale);
      selectedBracketMat.opacity = 0.22 + 0.1 * breath;
    }

    for (let i = activePulses.length - 1; i >= 0; i--) {
      const p = activePulses[i];
      p.age += safeDt;
      const t = p.age / p.duration;
      if (t >= 1) {
        cleanupPulse(p);
        activePulses.splice(i, 1);
        continue;
      }
      needsRender = true;
      p.waveMat.uniforms.uProgress.value = t;
      p.waveMat.uniforms.uTime.value = safeElapsed;
      // 角标从 0 柔和淡入再淡出，不再第一帧满亮跳闪
      p.flashMat.opacity = 0.4 * THREE.MathUtils.smoothstep(t, 0, 0.14) * Math.pow(1 - t, 1.6);
      const expand = 1 + easeOutCubic(t) * 0.05;
      p.flashBrackets.scale.set(
        p.baseBracketScale.x * expand,
        p.baseBracketScale.y * expand,
        p.baseBracketScale.z * expand
      );
      if (p.bounceTarget) {
        const bounce = 1 + Math.sin(t * Math.PI * 1.85) * Math.exp(-t * 4.4) * 0.014;
        p.bounceTarget.scale.set(
          p.origScale.x * bounce,
          p.origScale.y * bounce,
          p.origScale.z * bounce
        );
      }
    }
    return needsRender;
  };

  const dispose = () => {
    for (const p of activePulses) cleanupPulse(p);
    activePulses.length = 0;
    unitBracketsGeo.dispose();
    unitPlaneGeo.dispose();
    hoverBracketMat.dispose();
    hoverContourMat.dispose();
    selectedContourMat.dispose();
    selectedAnchorMat.dispose();
    selectedBracketMat.dispose();
    scene.remove(root);
  };

  return {
    root,
    setHoverTarget,
    setSelectedTarget,
    triggerClickPulse,
    update,
    getHoverActive: () => hoverGroup.visible,
    getSelectedActive: () => selectedGroup.visible,
    getActivePulseCount: () => activePulses.length,
    dispose,
  };
}
