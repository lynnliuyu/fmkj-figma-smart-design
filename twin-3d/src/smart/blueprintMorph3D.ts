import * as THREE from 'three';
import { clamp, mm, smoothstep } from '../core/geometryUtils';
import { getOpeningDimensions, getWallGeometry } from '../core/placementSolver';
import { classifyAssetMaterialGroup, type BuiltThreeFloorPlan } from '../core/sceneCompiler';
import type { CompiledFloorPlan, ResolvedItem, StudioTheme } from '../core/types';
import {
  createLaserScanlineController,
  type LaserScanlineState,
} from './laserScanline3D';

export type ViewDimensionMode = '2d' | '3d';

export type BlueprintMorphStageId =
  | 'plan_2d'
  | 'normalize_2d'
  | 'raise_walls'
  | 'raise_openings'
  | 'raise_furniture'
  | 'ignite_lighting'
  | 'ignite_devices'
  | 'blueprint'
  | 'extrude_walls'
  | 'assemble_interior'
  | 'ignite_smart'
  | 'fold_interior'
  | 'fold_walls'
  | 'complete';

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
  /** 播放 2D 建筑平面图 → 3D 空间升维动画（支持可选开头停顿用于首次展示图纸） */
  enter3D: (
    theme: StudioTheme,
    options?: {
      durationSec?: number;
      holdPlanSec?: number;
    }
  ) => void;
  /** 播放 3D 空间 → 2D 建筑平面图反向折叠降维动画（从当前相机位姿平滑弧线回到正俯视） */
  exitTo2D: (
    theme: StudioTheme,
    fromCamPos: THREE.Vector3,
    fromTarget: THREE.Vector3,
    fromFov: number,
    options?: { durationSec?: number }
  ) => void;
  /** 兼容旧调用：等价于重播 2D → 3D 升维动画 */
  start: (theme: StudioTheme, durationSec?: number) => void;
  /** 跳过当前动画并立即落位到目标维度（默认落位 3D） */
  skip: (built: BuiltThreeFloorPlan | null, targetMode?: ViewDimensionMode) => void;
  /** 直接获取与 2D 平面图重合的正俯视相机目标位姿 */
  getPlanCameraPose: () => { pos: THREE.Vector3; target: THREE.Vector3; fov: number };
  isActive: () => boolean;
  getViewMode: () => ViewDimensionMode;
  getStatus: () => BlueprintMorphStatus;
  /** 返回当前全息激光扫描光带状态（供单测核验扫描高度推进与 100% 建成后零残留） */
  getLaserScanlineState: () => LaserScanlineState;
  /** 每帧调用：驱动 Casa Serra 级建筑图纸、球坐标环绕运镜、墙体/家具顺滑升维或降维折叠 */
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
  /** 官网首页连续滚轮 4 阶段演进（0..1：规范2D扫线 → 家居先升起 → 墙面升起 → 设备与光影点亮） */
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
      pedestalRoot?: THREE.Group | null;
    }
  ) => BlueprintMorphStatus;
  dispose: () => void;
}

interface ItemMorphEntry {
  itemId: string;
  baseY: number;
  /** 按建筑装配顺序分段：0=定制柜体/洁具, 1=软装家具, 2=智能设备/灯具/机电, 3=灯具 */
  tier: 0 | 1 | 2 | 3;
  /** 沿户型纵深的柔和空间错峰序位 (0..1) */
  wavePos: number;
  /** 距离客餐厅中心的径向柔和错峰序位 (0..1)，用于官网波浪式舒展升起 */
  radialWavePos: number;
  /** 确定性单件错峰序位 (0..1)，确保同类家具一件接一件错峰跃出 */
  staggerJitter: number;
}

export interface FurniturePopInSample {
  visible: boolean;
  scaleXZ: number;
  scaleY: number;
  offsetY: number;
}

/**
 * 家具「蹦出来（Bouncy Pop-In）」弹性跃出曲线：
 * - `localT <= 0.001`：完全隐藏；
 * - `0 < localT < 1`：快速弹射并带阻尼回弹与轻微错相挤压拉伸（`scaleY` 峰值约 1.12–1.15、`scaleXZ` 峰值约 1.06–1.09、`offsetY` 向上轻跃 +0.06m ~ +0.10m 且全程 >= 0）；
 * - `localT >= 1`：硬性落定 `visible: true, scaleXZ: 1, scaleY: 1, offsetY: 0`。
 */
export function evaluateFurniturePopIn(localT: number, tier: 0 | 1 = 1): FurniturePopInSample {
  if (localT <= 0.001) {
    return { visible: false, scaleXZ: 0.0001, scaleY: 0.0001, offsetY: 0 };
  }
  if (localT >= 1) {
    return { visible: true, scaleXZ: 1, scaleY: 1, offsetY: 0 };
  }

  const t = clamp(localT, 0, 1);
  const tierFactor = tier === 0 ? 0.92 : 1.0;

  // Y 轴快速弹射 + 阻尼过冲回弹（峰值约 1.12–1.15）
  const baseY = 1 - Math.pow(1 - t, 5);
  const uY = clamp((t - 0.16) / 0.84, 0, 1);
  const springY = Math.sin(uY * Math.PI * 2.0) * Math.exp(-2.25 * uY) * (1 - uY * uY);
  const scaleY = Math.max(0.0001, baseY + 0.45 * tierFactor * springY);

  // XZ 轴轻微错相弹性缩放（挤压拉伸手感，峰值约 1.06–1.09）
  const baseXZ = 1 - Math.pow(1 - t, 4.5);
  const uXZ = clamp((t - 0.22) / 0.78, 0, 1);
  const springXZ = Math.sin(uXZ * Math.PI * 2.0) * Math.exp(-2.35 * uXZ) * (1 - uXZ * uXZ);
  const scaleXZ = Math.max(0.0001, baseXZ + 0.33 * tierFactor * springXZ);

  // 轻盈向上小跃起（全程 >= 0 绝不下穿地板，落地瞬间严丝合缝贴地）
  const hopU = clamp(t / 0.78, 0, 1);
  const primaryHop = Math.sin(Math.PI * hopU) * Math.pow(1 - hopU, 0.55);
  const subHopU = clamp((t - 0.74) / 0.24, 0, 1);
  const subHop = Math.sin(Math.PI * subHopU) * 0.14;
  const hopPeakM = tier === 0 ? 0.095 : 0.125;
  const offsetY = Math.max(0, (primaryHop + subHop) * hopPeakM);

  return {
    visible: true,
    scaleXZ,
    scaleY,
    offsetY,
  };
}

function computeDeterministicStagger(itemId: string, index: number, total: number): number {
  let hash = 2166136261;
  for (let i = 0; i < itemId.length; i++) {
    hash ^= itemId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hashUnit = ((hash >>> 0) % 1000) / 1000;
  const orderUnit = total > 1 ? index / (total - 1) : 0;
  return clamp(orderUnit * 0.55 + hashUnit * 0.45, 0, 1);
}

const DEFAULT_ENTER_DURATION_SEC = 1.95;
const DEFAULT_EXIT_DURATION_SEC = 1.38;

function easeInOutCubic(t: number): number {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function easeOutCubic(t: number): number {
  const u = 1 - clamp(t, 0, 1);
  return 1 - u * u * u;
}

function easeInOutSine(t: number): number {
  const x = clamp(t, 0, 1);
  return (1 - Math.cos(Math.PI * x)) * 0.5;
}

function easeOutQuint(t: number): number {
  const u = 1 - clamp(t, 0, 1);
  return 1 - u * u * u * u * u;
}

function easeInOutQuart(t: number): number {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 8 * x * x * x * x : 1 - Math.pow(-2 * x + 2, 4) * 0.5;
}

/**
 * 球坐标相机插值（借鉴 wy51ai/floorplan-3d 的 camTween）：
 * 围绕目标点沿球面弧线平滑俯仰与旋转，绝不直线穿模，手感极度顺滑。
 */
const _tmpStartOffset = new THREE.Vector3();
const _tmpEndOffset = new THREE.Vector3();
const _tmpSphA = new THREE.Spherical();
const _tmpSphB = new THREE.Spherical();
const _tmpSphCur = new THREE.Spherical();
const _tmpTarget = new THREE.Vector3();
const _tmpOffsetOut = new THREE.Vector3();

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

  let dTheta = _tmpSphB.theta - _tmpSphA.theta;
  dTheta = Math.atan2(Math.sin(dTheta), Math.cos(dTheta));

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

/**
 * 程序化绘制 2048×2048 建筑画册级 2D 建筑平面图纸（融合 Casa Serra 建筑制图美学）：
 * - 温润建筑绘图棉纸 / 深邃曜石石墨图纸双主题
 * - 实心建筑剖切墙体 Poché + 细线门窗 + 90° 开门弧线 + 全屋精细家具平面图例
 * - 结构轴号气泡（A/B/C/D & 1/2/3/4）+ 45° 斜杠建筑尺寸链 + 指北针 + 比例尺 + 建筑图签栏
 */
function createArchitecturalPlanTexture(
  compiled: CompiledFloorPlan,
  isDarkTheme: boolean,
  marginMm: number,
  paperStyle: 'warm' | 'apple' = 'warm',
  maxAnisotropy = 16
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  const isNarrowViewport = typeof window !== 'undefined' && window.innerWidth <= 900;
  const canvasPx = isNarrowViewport ? 1536 : 2048;
  const texSize = 2048;
  canvas.width = canvasPx;
  canvas.height = canvasPx;
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext('2d');
  } catch {
    return null;
  }
  if (!ctx) return null;
  const canvasScale = canvasPx / texSize;
  if (canvasScale !== 1) {
    ctx.scale(canvasScale, canvasScale);
  }

  const { boundsMm, spec, standards, roomMetrics, resolvedItems } = compiled;
  const worldMinX = boundsMm.minX - marginMm;
  const worldMaxX = boundsMm.maxX + marginMm;
  const worldMinY = boundsMm.minY - marginMm;
  const worldMaxY = boundsMm.maxY + marginMm;
  const worldW = Math.max(1000, worldMaxX - worldMinX);
  const worldH = Math.max(1000, worldMaxY - worldMinY);

  const sx = texSize / worldW;
  const sy = texSize / worldH;
  const toX = (xMm: number) => (xMm - worldMinX) * sx;
  const toY = (yMm: number) => (yMm - worldMinY) * sy;

  // Casa Serra 建筑制图配色（暗夜模式采用深石墨剖切墙体 + 克制暖银/香槟细线，彻底杜绝刺眼大白块与白色泛光）
  const palette = isDarkTheme
    ? {
        paper: '#0d0f13',
        paperCenter: '#12151b',
        paperGrain: 'rgba(200, 208, 220, 0.018)',
        gridMinor: 'rgba(180, 190, 206, 0.028)',
        gridMajor: 'rgba(180, 190, 206, 0.06)',
        axisLine: 'rgba(166, 176, 192, 0.2)',
        axisBubbleFill: '#14171e',
        axisBubbleStroke: 'rgba(180, 190, 206, 0.46)',
        axisBubbleText: '#cfd6e2',
        roomFill: 'rgba(26, 30, 38, 0.44)',
        roomWetFill: 'rgba(32, 40, 50, 0.54)',
        roomTileLine: 'rgba(154, 163, 178, 0.065)',
        wallPoche: '#262a33',
        wallPocheInner: '#1e222a',
        wallStroke: '#9aa3b2',
        wallHalfStroke: '#7b8594',
        windowClear: '#0f1218',
        windowStroke: '#c8b89e',
        doorArc: 'rgba(200, 184, 158, 0.46)',
        doorLeaf: '#c8b89e',
        furnFill: 'rgba(24, 28, 36, 0.48)',
        furnStroke: 'rgba(154, 163, 178, 0.44)',
        deviceStroke: 'rgba(200, 184, 158, 0.66)',
        dimLine: 'rgba(162, 172, 188, 0.42)',
        dimText: '#b8c0ce',
        roomTitle: '#cfd6e2',
        roomArea: 'rgba(154, 163, 178, 0.66)',
        accent: '#c8b89e',
        border: 'rgba(154, 163, 178, 0.22)',
      }
    : paperStyle === 'apple'
      ? {
          paper: '#f5f5f7',
          paperCenter: '#ffffff',
          paperGrain: 'rgba(29, 29, 31, 0.014)',
          gridMinor: 'rgba(29, 29, 31, 0.032)',
          gridMajor: 'rgba(29, 29, 31, 0.072)',
          axisLine: 'rgba(29, 29, 31, 0.16)',
          axisBubbleFill: '#ffffff',
          axisBubbleStroke: 'rgba(29, 29, 31, 0.46)',
          axisBubbleText: '#1d1d1f',
          roomFill: 'rgba(255, 255, 255, 0.82)',
          roomWetFill: 'rgba(232, 236, 242, 0.62)',
          roomTileLine: 'rgba(29, 29, 31, 0.055)',
          wallPoche: '#1d1d1f',
          wallPocheInner: '#3a3a3c',
          wallStroke: '#1d1d1f',
          wallHalfStroke: '#6e6e73',
          windowClear: '#ffffff',
          windowStroke: '#1d1d1f',
          doorArc: 'rgba(0, 113, 227, 0.58)',
          doorLeaf: '#0071e3',
          furnFill: 'rgba(245, 245, 247, 0.88)',
          furnStroke: 'rgba(29, 29, 31, 0.62)',
          deviceStroke: 'rgba(0, 113, 227, 0.78)',
          dimLine: 'rgba(29, 29, 31, 0.42)',
          dimText: '#1d1d1f',
          roomTitle: '#1d1d1f',
          roomArea: '#6e6e73',
          accent: '#0071e3',
          border: 'rgba(29, 29, 31, 0.22)',
        }
      : {
          paper: '#ebe6dc',
          paperCenter: '#f4f0e8',
          paperGrain: 'rgba(60, 50, 35, 0.028)',
          gridMinor: 'rgba(30, 32, 36, 0.04)',
          gridMajor: 'rgba(30, 32, 36, 0.085)',
          axisLine: 'rgba(30, 32, 36, 0.2)',
          axisBubbleFill: '#f4f0e8',
          axisBubbleStroke: 'rgba(30, 32, 36, 0.58)',
          axisBubbleText: '#1c1f24',
          roomFill: 'rgba(255, 253, 249, 0.62)',
          roomWetFill: 'rgba(220, 224, 228, 0.5)',
          roomTileLine: 'rgba(30, 32, 36, 0.065)',
          wallPoche: '#1f2329',
          wallPocheInner: '#363b44',
          wallStroke: '#14171c',
          wallHalfStroke: '#4b515c',
          windowClear: '#f4f0e8',
          windowStroke: '#1c1f24',
          doorArc: 'rgba(194, 89, 26, 0.64)',
          doorLeaf: '#b85016',
          furnFill: 'rgba(255, 255, 255, 0.55)',
          furnStroke: 'rgba(28, 31, 36, 0.68)',
          deviceStroke: 'rgba(184, 80, 22, 0.75)',
          dimLine: 'rgba(28, 31, 36, 0.48)',
          dimText: '#1e2228',
          roomTitle: '#14171c',
          roomArea: 'rgba(36, 40, 48, 0.72)',
          accent: '#d95b16',
          border: 'rgba(28, 31, 36, 0.32)',
        };

  const isAppleClean = paperStyle === 'apple';

  // 1. 建筑手工棉纸底色 + 模数方格网 + 双线图纸边框（官网 apple 展厅模式保留 100% 透明底，无方框与外围标尺，无缝融于网页画布）
  if (!isAppleClean) {
    const bgGrad = ctx.createRadialGradient(
      texSize * 0.5,
      texSize * 0.48,
      texSize * 0.05,
      texSize * 0.5,
      texSize * 0.5,
      texSize * 0.72
    );
    bgGrad.addColorStop(0, palette.paperCenter);
    bgGrad.addColorStop(1, palette.paper);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, texSize, texSize);

    // 细微横向棉纸纤维线（极克制，还原 Casa Serra 的建筑纸面手感）
    ctx.strokeStyle = palette.paperGrain;
    ctx.lineWidth = 1;
    for (let y = 8; y < texSize; y += 14) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(texSize, y);
      ctx.stroke();
    }

    // 2. 建筑模数方格网（500mm 细格 + 1000mm 主格）
    const stepMinor = 500;
    const startGridX = Math.floor(worldMinX / stepMinor) * stepMinor;
    const startGridY = Math.floor(worldMinY / stepMinor) * stepMinor;
    ctx.lineWidth = 1;
    for (let gx = startGridX; gx <= worldMaxX; gx += stepMinor) {
      const px = toX(gx);
      ctx.strokeStyle = gx % 1000 === 0 ? palette.gridMajor : palette.gridMinor;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, texSize);
      ctx.stroke();
    }
    for (let gy = startGridY; gy <= worldMaxY; gy += stepMinor) {
      const py = toY(gy);
      ctx.strokeStyle = gy % 1000 === 0 ? palette.gridMajor : palette.gridMinor;
      ctx.beginPath();
      ctx.moveTo(0, py);
      ctx.lineTo(texSize, py);
      ctx.stroke();
    }

    // 3. 精致双线图纸边框
    const padPx = 36;
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 2;
    ctx.strokeRect(padPx, padPx, texSize - padPx * 2, texSize - padPx * 2);
  }

  // 4. 房间底纹与厨卫方砖细网格
  const roomSpecMap = new Map(spec.rooms.map((r) => [r.id, r]));
  for (const room of spec.rooms) {
    if (room.polygon.length < 3) continue;
    ctx.save();
    ctx.beginPath();
    room.polygon.forEach(([px, py], i) => {
      if (i === 0) ctx.moveTo(toX(px), toY(py));
      else ctx.lineTo(toX(px), toY(py));
    });
    ctx.closePath();
    ctx.fillStyle = room.isWetArea ? palette.roomWetFill : palette.roomFill;
    ctx.fill();

    // 厨卫及公区绘制精致建筑地砖细格
    if (room.isWetArea || room.type === 'dining' || room.type === 'living' || room.type === 'entry') {
      ctx.clip();
      const tileStep = room.isWetArea ? 350 : 750;
      ctx.strokeStyle = palette.roomTileLine;
      ctx.lineWidth = 1;
      for (let tx = Math.floor(boundsMm.minX / tileStep) * tileStep; tx <= boundsMm.maxX; tx += tileStep) {
        const px = toX(tx);
        ctx.beginPath();
        ctx.moveTo(px, 0);
        ctx.lineTo(px, texSize);
        ctx.stroke();
      }
      for (let ty = Math.floor(boundsMm.minY / tileStep) * tileStep; ty <= boundsMm.maxY; ty += tileStep) {
        const py = toY(ty);
        ctx.beginPath();
        ctx.moveTo(0, py);
        ctx.lineTo(texSize, py);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // 5. 结构轴线与圆圈轴号气泡（官网 apple 模式不绘外围轴号与标尺，保持纯净悬浮平面）
  if (!isAppleClean) {
    const collectAxisCoords = (coords: number[], minGap: number): number[] => {
      const sorted = [...coords].sort((a, b) => a - b);
      const out: number[] = [];
      for (const v of sorted) {
        if (out.length === 0 || v - out[out.length - 1] >= minGap) {
          out.push(v);
        }
      }
      return out;
    };
    const vWallXs: number[] = [];
    const hWallYs: number[] = [];
    for (const w of spec.walls) {
      if (Math.abs(w.start[0] - w.end[0]) < 80 && Math.abs(w.start[1] - w.end[1]) > 1400) {
        vWallXs.push((w.start[0] + w.end[0]) * 0.5);
      }
      if (Math.abs(w.start[1] - w.end[1]) < 80 && Math.abs(w.start[0] - w.end[0]) > 1400) {
        hWallYs.push((w.start[1] + w.end[1]) * 0.5);
      }
    }
    const axisXs = collectAxisCoords(vWallXs, 1800).slice(0, 6);
    const axisYs = collectAxisCoords(hWallYs, 1800).slice(0, 6);

    const axisTopY = toY(boundsMm.minY - 820);
    const axisLeftX = toX(boundsMm.minX - 820);
    const bubbleR = 22;

    ctx.save();
    ctx.font = '600 20px "JetBrains Mono", Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    axisXs.forEach((axMm, idx) => {
      const xPx = toX(axMm);
      ctx.strokeStyle = palette.axisLine;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([12, 6, 3, 6]);
      ctx.beginPath();
      ctx.moveTo(xPx, axisTopY + bubbleR);
      ctx.lineTo(xPx, toY(boundsMm.maxY + 260));
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = palette.axisBubbleFill;
      ctx.strokeStyle = palette.axisBubbleStroke;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(xPx, axisTopY, bubbleR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = palette.axisBubbleText;
      ctx.fillText(String.fromCharCode(65 + idx), xPx, axisTopY + 1);
    });

    axisYs.forEach((ayMm, idx) => {
      const yPx = toY(ayMm);
      ctx.strokeStyle = palette.axisLine;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([12, 6, 3, 6]);
      ctx.beginPath();
      ctx.moveTo(axisLeftX + bubbleR, yPx);
      ctx.lineTo(toX(boundsMm.maxX + 260), yPx);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = palette.axisBubbleFill;
      ctx.strokeStyle = palette.axisBubbleStroke;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(axisLeftX, yPx, bubbleR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = palette.axisBubbleText;
      ctx.fillText(String(idx + 1), axisLeftX, yPx + 1);
    });
    ctx.restore();
  }

  // 6. 全屋 2D 家具/柜体/设备精细建筑图例
  for (const item of resolvedItems) {
    if (item.asset.mountType === 'ceiling') continue;
    if (item.asset.category === 'mep' && item.asset.id !== 'ac_wall_indoor') continue;
    drawArchitecturalItemFootprint(ctx, item, toX, toY, sx, sy, palette);
  }

  // 7. 实心建筑剖切墙体 Poché（外墙厚重实心填色 + 内墙中等实心 + 半高隔断虚线边框）
  const wallMap = new Map(spec.walls.map((w) => [w.id, w]));
  for (const wall of spec.walls) {
    const geo = getWallGeometry(wall, standards);
    const halfT = geo.thickness * 0.5;
    const nx = geo.normalRight[0];
    const ny = geo.normalRight[1];

    const c0x = toX(wall.start[0] - nx * halfT);
    const c0y = toY(wall.start[1] - ny * halfT);
    const c1x = toX(wall.end[0] - nx * halfT);
    const c1y = toY(wall.end[1] - ny * halfT);
    const c2x = toX(wall.end[0] + nx * halfT);
    const c2y = toY(wall.end[1] + ny * halfT);
    const c3x = toX(wall.start[0] + nx * halfT);
    const c3y = toY(wall.start[1] + ny * halfT);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(c0x, c0y);
    ctx.lineTo(c1x, c1y);
    ctx.lineTo(c2x, c2y);
    ctx.lineTo(c3x, c3y);
    ctx.closePath();

    if (wall.type === 'half') {
      ctx.fillStyle = palette.furnFill;
      ctx.fill();
      ctx.strokeStyle = palette.wallHalfStroke;
      ctx.lineWidth = 2.4;
      ctx.setLineDash([12, 7]);
      ctx.stroke();
    } else {
      ctx.fillStyle = wall.type === 'exterior' ? palette.wallPoche : palette.wallPocheInner;
      ctx.fill();
      ctx.strokeStyle = palette.wallStroke;
      ctx.lineWidth = wall.type === 'exterior' ? 2.6 : 1.8;
      ctx.stroke();
    }
    ctx.restore();
  }

  // 8. 建筑门窗标准图例（实心门扇 + 琥珀暖色 90° 开启虚线弧 + 三线建筑窗扇）
  for (const opening of spec.openings) {
    const wall = wallMap.get(opening.wallId);
    if (!wall) continue;
    const geo = getWallGeometry(wall, standards);
    const dim = getOpeningDimensions(opening, standards);
    const ox = wall.start[0] + geo.tx * opening.offsetAlongWall;
    const oy = wall.start[1] + geo.ty * opening.offsetAlongWall;
    const halfW = dim.width * 0.5;
    const halfT = geo.thickness * 0.5;

    const pStartX = ox - geo.tx * halfW;
    const pStartY = oy - geo.ty * halfW;
    const pEndX = ox + geo.tx * halfW;
    const pEndY = oy + geo.ty * halfW;

    // 挖空洞口墙体填色
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(toX(pStartX - geo.normalRight[0] * (halfT + 18)), toY(pStartY - geo.normalRight[1] * (halfT + 18)));
    ctx.lineTo(toX(pEndX - geo.normalRight[0] * (halfT + 18)), toY(pEndY - geo.normalRight[1] * (halfT + 18)));
    ctx.lineTo(toX(pEndX + geo.normalRight[0] * (halfT + 18)), toY(pEndY + geo.normalRight[1] * (halfT + 18)));
    ctx.lineTo(toX(pStartX + geo.normalRight[0] * (halfT + 18)), toY(pStartY + geo.normalRight[1] * (halfT + 18)));
    ctx.closePath();
    ctx.fillStyle = palette.windowClear;
    ctx.fill();
    ctx.restore();

    if (
      opening.type === 'standard_window' ||
      opening.type === 'bay_window' ||
      opening.type === 'floor_window'
    ) {
      ctx.save();
      ctx.strokeStyle = palette.windowStroke;
      for (const frac of [-0.46, 0, 0.46]) {
        ctx.lineWidth = frac === 0 ? 1.8 : 2.6;
        const nxOff = geo.normalRight[0] * halfT * frac;
        const nyOff = geo.normalRight[1] * halfT * frac;
        ctx.beginPath();
        ctx.moveTo(toX(pStartX + nxOff), toY(pStartY + nyOff));
        ctx.lineTo(toX(pEndX + nxOff), toY(pEndY + nyOff));
        ctx.stroke();
      }
      // 窗洞两端封口线
      ctx.lineWidth = 2.4;
      for (const [ex, ey] of [
        [pStartX, pStartY],
        [pEndX, pEndY],
      ]) {
        ctx.beginPath();
        ctx.moveTo(toX(ex - geo.normalRight[0] * halfT), toY(ey - geo.normalRight[1] * halfT));
        ctx.lineTo(toX(ex + geo.normalRight[0] * halfT), toY(ey + geo.normalRight[1] * halfT));
        ctx.stroke();
      }
      ctx.restore();
    } else if (opening.type === 'entry_door' || opening.type === 'interior_door') {
      const hingeAt = opening.hingeAt ?? 'start';
      const swingSide = opening.swingSide ?? 'right';
      const hingeX = hingeAt === 'start' ? pStartX : pEndX;
      const hingeY = hingeAt === 'start' ? pStartY : pEndY;
      const dirT = hingeAt === 'start' ? 1 : -1;
      const dirN = swingSide === 'right' ? 1 : -1;

      const openTipX = hingeX + geo.normalRight[0] * dirN * dim.width;
      const openTipY = hingeY + geo.normalRight[1] * dirN * dim.width;

      const hx = toX(hingeX);
      const hy = toY(hingeY);
      const rPx = Math.hypot(toX(pEndX) - toX(pStartX), toY(pEndY) - toY(pStartY));
      const aClosed = Math.atan2(
        toY(hingeY + geo.ty * dirT * dim.width) - hy,
        toX(hingeX + geo.tx * dirT * dim.width) - hx
      );
      const aOpen = Math.atan2(toY(openTipY) - hy, toX(openTipX) - hx);
      let delta = aOpen - aClosed;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;

      ctx.save();
      ctx.strokeStyle = palette.doorArc;
      ctx.lineWidth = 2.2;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      ctx.arc(hx, hy, rPx, aClosed, aOpen, delta < 0);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = palette.doorLeaf;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(hx, hy);
      ctx.lineTo(toX(openTipX), toY(openTipY));
      ctx.stroke();
      ctx.restore();
    }
  }

  // 9. 房间名与面积（精致建筑图纸排版）
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const rm of roomMetrics) {
    const room = roomSpecMap.get(rm.id);
    if (!room) continue;
    const rx = toX(rm.centroidMm[0]);
    const ry = toY(rm.centroidMm[1]);
    ctx.font = '700 32px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
    ctx.fillStyle = palette.roomTitle;
    ctx.fillText(rm.name, rx, ry - 16);
    ctx.font = '500 21px "JetBrains Mono", Consolas, monospace';
    ctx.fillStyle = palette.roomArea;
    ctx.fillText(`${rm.areaSqm.toFixed(1)} m²`, rx, ry + 18);
  }
  ctx.restore();

  // 10-11. 外围尺寸标注链、指北针、比例尺与图签栏（官网 apple 模式隐藏，彻底消除外围标尺杂线）
  if (!isAppleClean) {
    const drawArchTick = (x: number, y: number) => {
      ctx!.beginPath();
      ctx!.moveTo(x - 8, y + 8);
      ctx!.lineTo(x + 8, y - 8);
      ctx!.stroke();
    };

    ctx.save();
    ctx.strokeStyle = palette.dimLine;
    ctx.fillStyle = palette.dimText;
    ctx.lineWidth = 1.8;
    ctx.font = '600 22px "JetBrains Mono", Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // 北向总宽尺寸线
    const dimTopY = toY(boundsMm.minY - 460);
    const bx0 = toX(boundsMm.minX);
    const bx1 = toX(boundsMm.maxX);
    ctx.beginPath();
    ctx.moveTo(bx0 - 16, dimTopY);
    ctx.lineTo(bx1 + 16, dimTopY);
    ctx.stroke();
    drawArchTick(bx0, dimTopY);
    drawArchTick(bx1, dimTopY);
    ctx.fillText(
      `${(boundsMm.width / 1000).toFixed(2)} m  (${Math.round(boundsMm.width)})`,
      (bx0 + bx1) * 0.5,
      dimTopY - 22
    );

    // 西向总深尺寸线
    const dimLeftX = toX(boundsMm.minX - 460);
    const by0 = toY(boundsMm.minY);
    const by1 = toY(boundsMm.maxY);
    ctx.beginPath();
    ctx.moveTo(dimLeftX, by0 - 16);
    ctx.lineTo(dimLeftX, by1 + 16);
    ctx.stroke();
    drawArchTick(dimLeftX, by0);
    drawArchTick(dimLeftX, by1);
    ctx.save();
    ctx.translate(dimLeftX - 28, (by0 + by1) * 0.5);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(
      `${(boundsMm.depth / 1000).toFixed(2)} m  (${Math.round(boundsMm.depth)})`,
      0,
      0
    );
    ctx.restore();

    // 11. 建筑指北针（右上角）与四格专业图签栏（左下角，致敬 Casa Serra 建筑施工图签）
    const compassX = texSize - 118;
    const compassY = 126;
    ctx.strokeStyle = palette.axisBubbleStroke;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(compassX, compassY, 34, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = palette.accent;
    ctx.beginPath();
    ctx.moveTo(compassX, compassY - 32);
    ctx.lineTo(compassX + 12, compassY + 12);
    ctx.lineTo(compassX, compassY + 2);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = palette.axisBubbleText;
    ctx.beginPath();
    ctx.moveTo(compassX, compassY - 32);
    ctx.lineTo(compassX - 12, compassY + 12);
    ctx.lineTo(compassX, compassY + 2);
    ctx.closePath();
    ctx.stroke();
    ctx.fillStyle = palette.axisBubbleText;
    ctx.font = '700 20px "JetBrains Mono", Consolas, monospace';
    ctx.fillText('N', compassX, compassY - 48);

    // 右下角 4 格建筑图签栏 + 图形比例尺
    const tbW = 460;
    const tbH = 124;
    const tbX = texSize - tbW - 60;
    const tbY = texSize - tbH - 56;
    ctx.fillStyle = palette.axisBubbleFill;
    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 2;
    ctx.fillRect(tbX, tbY, tbW, tbH);
    ctx.strokeRect(tbX, tbY, tbW, tbH);
    ctx.beginPath();
    ctx.moveTo(tbX, tbY + tbH * 0.5);
    ctx.lineTo(tbX + tbW, tbY + tbH * 0.5);
    ctx.moveTo(tbX + tbW * 0.48, tbY);
    ctx.lineTo(tbX + tbW * 0.48, tbY + tbH);
    ctx.stroke();

    ctx.textAlign = 'left';
    ctx.font = '600 13px "JetBrains Mono", Consolas, monospace';
    ctx.fillStyle = palette.roomArea;
    ctx.fillText('PROJECT', tbX + 16, tbY + 20);
    ctx.fillText('DRAWING', tbX + tbW * 0.48 + 16, tbY + 20);
    ctx.fillText('SCALE', tbX + 16, tbY + tbH * 0.5 + 20);
    ctx.fillText('SHEET', tbX + tbW * 0.48 + 16, tbY + tbH * 0.5 + 20);

    ctx.font = '700 18px "JetBrains Mono", Consolas, monospace';
    ctx.fillStyle = palette.roomTitle;
    ctx.fillText('EEVEE RESIDENCE', tbX + 16, tbY + 44);
    ctx.fillText('GROUND FLOOR PLAN', tbX + tbW * 0.48 + 16, tbY + 44);
    ctx.fillText('1 : 60  ·  MM', tbX + 16, tbY + tbH * 0.5 + 44);
    ctx.fillStyle = palette.accent;
    ctx.fillText('A-101 · 2D ⇄ 3D', tbX + tbW * 0.48 + 16, tbY + tbH * 0.5 + 44);

    // 图形比例尺（图签左侧）
    const sbX = 72;
    const sbY = texSize - 84;
    const oneMeterPx = 1000 * sx;
    ctx.strokeStyle = palette.axisBubbleStroke;
    ctx.lineWidth = 2;
    for (let m = 0; m < 3; m++) {
      ctx.fillStyle = m % 2 === 0 ? palette.wallPoche : palette.axisBubbleFill;
      ctx.fillRect(sbX + m * oneMeterPx * 0.5, sbY, oneMeterPx * 0.5, 10);
      ctx.strokeRect(sbX + m * oneMeterPx * 0.5, sbY, oneMeterPx * 0.5, 10);
    }
    ctx.fillStyle = palette.dimText;
    ctx.font = '600 16px "JetBrains Mono", Consolas, monospace';
    ctx.fillText('0', sbX, sbY - 14);
    ctx.fillText('1.5 m', sbX + oneMeterPx * 1.5 - 24, sbY - 14);
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = Math.max(1, Math.min(16, maxAnisotropy));
  tex.needsUpdate = true;
  return tex;
}

function drawArchitecturalItemFootprint(
  ctx: CanvasRenderingContext2D,
  item: ResolvedItem,
  toX: (mmVal: number) => number,
  toY: (mmVal: number) => number,
  sx: number,
  sy: number,
  palette: {
    furnFill: string;
    furnStroke: string;
    deviceStroke: string;
  }
): void {
  const cx = toX(item.worldCenterMm.x);
  const cy = toY(item.worldCenterMm.z);
  const wPx = Math.max(5, item.size.width * sx);
  const dPx = Math.max(5, item.size.depth * sy);
  const isDevice = classifyAssetMaterialGroup(item.asset) === 'device';

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-item.rotationRad);
  ctx.fillStyle = palette.furnFill;
  ctx.strokeStyle = isDevice ? palette.deviceStroke : palette.furnStroke;
  ctx.lineWidth = isDevice ? 2.4 : 1.8;

  const id = item.asset.id;
  if (
    id.includes('round') ||
    id === 'plant_potted' ||
    id === 'potted_plant' ||
    id === 'courtyard_tree' ||
    id === 'bar_stool' ||
    id === 'floor_lamp'
  ) {
    ctx.beginPath();
    ctx.ellipse(0, 0, wPx * 0.5, dPx * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if (id === 'plant_potted' || id === 'potted_plant' || id === 'courtyard_tree') {
      ctx.beginPath();
      ctx.ellipse(0, 0, wPx * 0.28, dPx * 0.28, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (id === 'bathtub') {
    const r = Math.min(wPx, dPx) * 0.46;
    ctx.beginPath();
    ctx.roundRect(-wPx * 0.5, -dPx * 0.5, wPx, dPx, r);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(0, 0, wPx * 0.38, dPx * 0.34, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (id.startsWith('staircase_')) {
    ctx.fillRect(-wPx * 0.5, -dPx * 0.5, wPx, dPx);
    ctx.strokeRect(-wPx * 0.5, -dPx * 0.5, wPx, dPx);
    const treadCount = 8;
    for (let i = 1; i < treadCount; i++) {
      const y = -dPx * 0.5 + (dPx / treadCount) * i;
      ctx.beginPath();
      ctx.moveTo(-wPx * 0.5, y);
      ctx.lineTo(wPx * 0.5, y);
      ctx.stroke();
    }
  } else {
    ctx.fillRect(-wPx * 0.5, -dPx * 0.5, wPx, dPx);
    ctx.strokeRect(-wPx * 0.5, -dPx * 0.5, wPx, dPx);

    if (id.startsWith('bed_')) {
      const pW = wPx * 0.34;
      const pD = Math.min(dPx * 0.17, 28);
      ctx.strokeRect(-wPx * 0.42, -dPx * 0.42, pW, pD);
      ctx.strokeRect(wPx * 0.08, -dPx * 0.42, pW, pD);
      ctx.beginPath();
      ctx.moveTo(-wPx * 0.5, -dPx * 0.12);
      ctx.lineTo(wPx * 0.5, -dPx * 0.12);
      ctx.stroke();
    } else if (id.includes('wardrobe') || id.includes('cabinet')) {
      ctx.beginPath();
      ctx.setLineDash([5, 5]);
      ctx.moveTo(-wPx * 0.5, -dPx * 0.5);
      ctx.lineTo(wPx * 0.5, dPx * 0.5);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
  ctx.restore();
}

/**
 * 极克制暖琥珀建筑转场扫光带（致敬 Casa Serra 的暖橘建筑材质转场线，告别赛博蓝光幕）
 */
function createWarmRevealLineTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 128;
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext('2d');
  } catch {
    return null;
  }
  if (!ctx) return null;

  const g = ctx.createLinearGradient(0, 0, 0, 128);
  g.addColorStop(0.0, 'rgba(232, 118, 44, 0.0)');
  g.addColorStop(0.62, 'rgba(232, 118, 44, 0.12)');
  g.addColorStop(0.88, 'rgba(245, 158, 66, 0.55)');
  g.addColorStop(0.95, 'rgba(255, 224, 178, 0.94)');
  g.addColorStop(1.0, 'rgba(232, 118, 44, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 128);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 构建墙体建筑墨线轮廓几何（含墙顶环线 + 墙体转角竖向墨线，实现 Casa Serra 般手绘建筑线稿拔地而起质感）
 */
function buildArchitecturalWallInkGeometry(compiled: CompiledFloorPlan): THREE.BufferGeometry {
  const positions: number[] = [];
  for (const wall of compiled.spec.walls) {
    const geo = getWallGeometry(wall, compiled.standards);
    const yM = mm(wall.height ?? (wall.type === 'half' ? geo.height : Math.min(geo.height, 2680)));
    const x0 = mm(wall.start[0]);
    const z0 = mm(wall.start[1]);
    const x1 = mm(wall.end[0]);
    const z1 = mm(wall.end[1]);
    // 顶部墙缘墨线
    positions.push(x0, yM, z0, x1, yM, z1);
    // 两端竖直立面墨线
    positions.push(x0, 0, z0, x0, yM, z0);
    positions.push(x1, 0, z1, x1, yM, z1);
  }
  const buf = new THREE.BufferGeometry();
  buf.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return buf;
}

/**
 * 创建双向「2D 建筑平面图 ⇄ 3D 智控空间」实时转换控制器
 * 融合 wy51ai/floorplan-3d 的极速双向球坐标过渡与 Casa Serra 的建筑图纸线稿美学。
 */
export function createBlueprintMorphController(
  compiled: CompiledFloorPlan,
  options?: { paperStyle?: 'warm' | 'apple'; maxAnisotropy?: number; onPhotoLoaded?: () => void }
): BlueprintMorphController {
  const paperStyle = options?.paperStyle ?? 'warm';
  const maxAnisotropy = Math.max(1, Math.min(16, options?.maxAnisotropy ?? 16));
  const onPhotoLoaded = options?.onPhotoLoaded;
  const root = new THREE.Group();
  root.name = 'fx_blueprint_morph';
  root.visible = false;

  const trackedGeos: THREE.BufferGeometry[] = [];
  const trackedMats: THREE.Material[] = [];
  const trackedTexs: THREE.Texture[] = [];

  const { boundsMm } = compiled;
  const marginMm = 1480;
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
    const imgW = backdrop2d.sourceWidth;
    const imgH = backdrop2d.sourceHeight;
    const cropL = clamp(backdrop2d.cropPx?.left ?? 0, 0, imgW - 1);
    const cropR = clamp(backdrop2d.cropPx?.right ?? imgW, cropL + 1, imgW);
    const cropT = clamp(backdrop2d.cropPx?.top ?? 0, 0, imgH - 1);
    const cropB = clamp(backdrop2d.cropPx?.bottom ?? imgH, cropT + 1, imgH);

    photoUvRepeat = [(cropR - cropL) / imgW, (cropB - cropT) / imgH];
    photoUvOffset = [cropL / imgW, 1 - cropB / imgH];

    const wbPx = backdrop2d.wallBoundsPx;
    if (wbPx && wbPx.east > wbPx.west && wbPx.south > wbPx.north) {
      const wbMm = backdrop2d.wallBoundsMm ?? {
        minX: boundsMm.minX,
        maxX: boundsMm.maxX,
        minY: boundsMm.minY,
        maxY: boundsMm.maxY,
      };
      const spanXMm = Math.max(500, wbMm.maxX - wbMm.minX);
      const spanYMm = Math.max(500, wbMm.maxY - wbMm.minY);
      const pxPerMmX = (wbPx.east - wbPx.west) / spanXMm;
      const pxPerMmY = (wbPx.south - wbPx.north) / spanYMm;
      sheetMinXMm = wbMm.minX + (cropL - wbPx.west) / pxPerMmX;
      sheetMaxXMm = wbMm.minX + (cropR - wbPx.west) / pxPerMmX;
      sheetMinYMm = wbMm.minY + (cropT - wbPx.north) / pxPerMmY;
      sheetMaxYMm = wbMm.minY + (cropB - wbPx.north) / pxPerMmY;
      sheetW = mm(sheetMaxXMm - sheetMinXMm);
      sheetD = mm(sheetMaxYMm - sheetMinYMm);
      cxM = mm((sheetMinXMm + sheetMaxXMm) * 0.5);
      czM = mm((sheetMinYMm + sheetMaxYMm) * 0.5);
    } else {
      // 未给外墙像素边界时，按裁剪图宽高比自适应贴合户型包围盒（兼容任意 Eevee 上传底图）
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
      sheetMinXMm = boundsMm.centerX - sheetW * 500;
      sheetMaxXMm = boundsMm.centerX + sheetW * 500;
      sheetMinYMm = boundsMm.centerY - sheetD * 500;
      sheetMaxYMm = boundsMm.centerY + sheetD * 500;
    }
  }

  const normSheetW = mm(boundsMm.width + marginMm * 2);
  const normSheetD = mm(boundsMm.depth + marginMm * 2);
  const normCxM = mm(boundsMm.centerX);
  const normCzM = mm(boundsMm.centerY);

  let lightPlanTex: THREE.CanvasTexture | null =
    paperStyle === 'apple'
      ? null
      : createArchitecturalPlanTexture(compiled, false, marginMm, paperStyle, maxAnisotropy);
  if (lightPlanTex) trackedTexs.push(lightPlanTex);
  let darkPlanTex: THREE.CanvasTexture | null = createArchitecturalPlanTexture(
    compiled,
    true,
    marginMm,
    paperStyle,
    maxAnisotropy
  );
  if (darkPlanTex) trackedTexs.push(darkPlanTex);
  const ensureLightPlanTex = (): THREE.CanvasTexture | null => {
    if (!lightPlanTex && !disposed) {
      lightPlanTex = createArchitecturalPlanTexture(
        compiled,
        false,
        marginMm,
        paperStyle,
        maxAnisotropy
      );
      if (lightPlanTex) trackedTexs.push(lightPlanTex);
    }
    return lightPlanTex;
  };
  const ensureDarkPlanTex = (): THREE.CanvasTexture | null => {
    if (!darkPlanTex && !disposed) {
      darkPlanTex = createArchitecturalPlanTexture(
        compiled,
        true,
        marginMm,
        paperStyle,
        maxAnisotropy
      );
      if (darkPlanTex) trackedTexs.push(darkPlanTex);
    }
    return darkPlanTex;
  };

  // 官网 apple 展厅模式从 p=0 起直接渲染 2048px 矢量建筑平面图，跳过 512px blur(3.5px) 羽化遮罩与 736px JPEG 底片
  const footprintMaskTex: THREE.CanvasTexture | null = null;

  let photoPlanTex: THREE.Texture | null = null;
  let disposed = false;

  // 1. 建筑平面图纸底片（带 meta.backdrop2d 时直接使用用户上传原图 1:1 像素对齐；官网 apple 模式叠加外墙轮廓遮罩 + 网页色域重映射 + 柔边渐变溶解）
  const sheetGeo = new THREE.PlaneGeometry(sheetW, sheetD);
  sheetGeo.rotateX(-Math.PI / 2);
  trackedGeos.push(sheetGeo);

  const sheetMat = new THREE.MeshBasicMaterial({
    ...(darkPlanTex ? { map: darkPlanTex } : {}),
    color: 0xffffff,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -5,
    polygonOffsetUnits: -5,
  });
  trackedMats.push(sheetMat);

  const rawHeroSheetUniforms = {
    uPhotoMap: { value: (lightPlanTex ?? darkPlanTex) as THREE.Texture | null },
    uMaskMap: { value: footprintMaskTex },
    uHasPhoto: { value: 0 },
    uHasMask: { value: footprintMaskTex ? 1 : 0 },
    uPhotoRepeat: { value: new THREE.Vector2(photoUvRepeat[0], photoUvRepeat[1]) },
    uPhotoOffset: { value: new THREE.Vector2(photoUvOffset[0], photoUvOffset[1]) },
    uPaperColor: { value: new THREE.Color(0xf5f5f7) },
    uInkColor: { value: new THREE.Color(0x28282c) },
    uOpacity: { value: 0 },
    uDissolve: { value: 0 },
  };
  const rawHeroSheetMat = new THREE.ShaderMaterial({
    uniforms: rawHeroSheetUniforms,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -5,
    polygonOffsetUnits: -5,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uPhotoMap;
      uniform sampler2D uMaskMap;
      uniform float uHasPhoto;
      uniform float uHasMask;
      uniform vec2 uPhotoRepeat;
      uniform vec2 uPhotoOffset;
      uniform vec3 uPaperColor;
      uniform vec3 uInkColor;
      uniform float uOpacity;
      uniform float uDissolve;
      varying vec2 vUv;
      void main() {
        if (uHasPhoto < 0.5) discard;
        vec2 photoUv = vUv * uPhotoRepeat + uPhotoOffset;
        vec4 rawTex = texture2D(uPhotoMap, photoUv);
        float mask = uHasMask > 0.5 ? texture2D(uMaskMap, vUv).a : 1.0;
        if (mask < 0.008) discard;

        // 超宽羽化对角柔和渐变溶解（feather = 0.48，与规范 2D 层严格互补，零硬切线条）
        float diag = vUv.x * 0.42 + (1.0 - vUv.y) * 0.58;
        float edge = mix(-0.50, 1.50, uDissolve);
        float normReveal = 1.0 - smoothstep(edge - 0.48, edge + 0.48, diag);
        float keepRaw = 1.0 - normReveal;

        // 将原始底图灰绿纸面精准重映射到 Apple 网页画布底色 (#F5F5F7 / #0A0A0C)，同时保留入户绿植等柔和自然色
        float lum = dot(rawTex.rgb, vec3(0.299, 0.587, 0.114));
        float maxC = max(max(rawTex.r, rawTex.g), rawTex.b);
        float minC = min(min(rawTex.r, rawTex.g), rawTex.b);
        float sat = maxC - minC;
        float t = smoothstep(0.16, 0.87, lum);
        vec3 mapped = mix(uInkColor, uPaperColor, t);
        float botanicalKeep = smoothstep(0.055, 0.16, sat) * (1.0 - smoothstep(0.72, 0.86, lum)) * 0.58;
        vec3 col = mix(mapped, rawTex.rgb, botanicalKeep);

        float alpha = mask * keepRaw * uOpacity;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(col, alpha);
        #include <colorspace_fragment>
      }
    `,
  });
  trackedMats.push(rawHeroSheetMat);

  if (
    paperStyle !== 'apple' &&
    backdrop2d?.imageUrl &&
    typeof window !== 'undefined' &&
    typeof Image !== 'undefined'
  ) {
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
      loadedTex.wrapS = THREE.ClampToEdgeWrapping;
      loadedTex.wrapT = THREE.ClampToEdgeWrapping;
      loadedTex.repeat.set(photoUvRepeat[0], photoUvRepeat[1]);
      loadedTex.offset.set(photoUvOffset[0], photoUvOffset[1]);
      loadedTex.needsUpdate = true;
      photoPlanTex = loadedTex;
      trackedTexs.push(loadedTex);
      sheetMat.map = loadedTex;
      sheetMat.needsUpdate = true;
      rawHeroSheetUniforms.uPhotoMap.value = loadedTex;
      rawHeroSheetUniforms.uHasPhoto.value = 1;
      onPhotoLoaded?.();
    });
  }

  const sheetMesh = new THREE.Mesh(sheetGeo, paperStyle === 'apple' ? rawHeroSheetMat : sheetMat);
  sheetMesh.position.set(cxM, 0.026, czM);
  sheetMesh.renderOrder = 8;
  sheetMesh.raycast = () => {};
  root.add(sheetMesh);

  // 1b. 规范化 2D 建筑平面柔和渐变显现层（宽羽化光雾溶解，零硬切线条）
  const normSheetGeo = new THREE.PlaneGeometry(normSheetW, normSheetD);
  normSheetGeo.rotateX(-Math.PI / 2);
  trackedGeos.push(normSheetGeo);

  const normSheetUniforms = {
    uMap: { value: lightPlanTex ?? darkPlanTex },
    uOpacity: { value: 0 },
    uDissolve: { value: 0 },
    uMistColor: { value: new THREE.Color(0xffffff) },
    uMistStrength: { value: 0 },
  };
  const normSheetMat = new THREE.ShaderMaterial({
    uniforms: normSheetUniforms,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    polygonOffset: true,
    polygonOffsetFactor: -6,
    polygonOffsetUnits: -6,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform sampler2D uMap;
      uniform float uOpacity;
      uniform float uDissolve;
      uniform vec3 uMistColor;
      uniform float uMistStrength;
      varying vec2 vUv;
      void main() {
        vec4 texel = texture2D(uMap, vUv);
        if (texel.a < 0.004) discard;
        float diag = vUv.x * 0.42 + (1.0 - vUv.y) * 0.58;
        float edge = mix(-0.50, 1.50, uDissolve);
        float reveal = 1.0 - smoothstep(edge - 0.48, edge + 0.48, diag);
        float mist = exp(-pow((diag - edge) / 0.26, 2.0)) * uMistStrength;
        vec3 col = mix(texel.rgb, uMistColor, clamp(mist * 0.18, 0.0, 0.22));
        float alpha = texel.a * reveal * uOpacity;
        if (alpha < 0.004) discard;
        gl_FragColor = vec4(col, alpha);
        #include <colorspace_fragment>
      }
    `,
  });
  trackedMats.push(normSheetMat);

  const normSheetMesh = new THREE.Mesh(normSheetGeo, normSheetMat);
  normSheetMesh.position.set(normCxM, 0.031, normCzM);
  normSheetMesh.renderOrder = 9;
  normSheetMesh.visible = false;
  normSheetMesh.raycast = () => {};
  root.add(normSheetMesh);

  // 2. 极纤细暖琥珀建筑转场线（Casa Serra 风格建筑材质显现扫线）
  const revealTex = createWarmRevealLineTexture();
  if (revealTex) trackedTexs.push(revealTex);

  const revealTrailDepth = Math.max(0.85, sheetD * 0.1);
  const revealGeo = new THREE.PlaneGeometry(sheetW * 0.96, revealTrailDepth);
  revealGeo.rotateX(-Math.PI / 2);
  trackedGeos.push(revealGeo);

  const revealMat = new THREE.MeshBasicMaterial({
    ...(revealTex ? { map: revealTex } : {}),
    color: 0xf59e42,
    transparent: true,
    opacity: 0,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  trackedMats.push(revealMat);

  const revealMesh = new THREE.Mesh(revealGeo, revealMat);
  revealMesh.position.set(cxM, 0.04, czM);
  revealMesh.renderOrder = 10;
  revealMesh.raycast = () => {};
  root.add(revealMesh);

  // 3. 建筑墨线线稿轮廓（升维/降维过程中勾勒墙体手绘建筑线稿感，落位后柔和退去）
  const inkGeo = buildArchitecturalWallInkGeometry(compiled);
  trackedGeos.push(inkGeo);
  const inkMat = new THREE.LineBasicMaterial({
    color: 0xebe4d8,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    toneMapped: false,
  });
  trackedMats.push(inkMat);
  const inkLines = new THREE.LineSegments(inkGeo, inkMat);
  inkLines.renderOrder = 9;
  inkLines.raycast = () => {};
  root.add(inkLines);

  // 预计算家具装配顺序（0=大柜/洁具, 1=软装家具, 2=智能设备/灯具/机电）与中心径向波浪错峰
  const minZmm = boundsMm.minY;
  const depthMm = Math.max(1000, boundsMm.depth);
  const widthMm = Math.max(1000, boundsMm.width);
  const maxRadiusMm = Math.max(1000, Math.hypot(widthMm * 0.5, depthMm * 0.5));
  const totalItems = compiled.resolvedItems.length;
  const itemEntries: ItemMorphEntry[] = compiled.resolvedItems.map((item, idx) => {
    const matGroup = classifyAssetMaterialGroup(item.asset);
    const isLightingFixture =
      item.asset.category === 'mep' &&
      /light/.test(item.asset.id) &&
      !/sensor|switch/.test(item.asset.id);
    const tier: 0 | 1 | 2 | 3 = isLightingFixture
      ? 3
      : matGroup === 'device' || item.asset.category === 'mep'
        ? 2
        : matGroup === 'cabinet' || item.asset.category === 'bathroom'
          ? 0
          : 1;
    const distFromCenter = Math.hypot(
      item.worldCenterMm.x - boundsMm.centerX,
      item.worldCenterMm.z - boundsMm.centerY
    );
    return {
      itemId: item.spec.id,
      baseY: mm(item.elevationMm),
      tier,
      wavePos: clamp((item.worldCenterMm.z - minZmm) / depthMm, 0, 1),
      radialWavePos: clamp(distFromCenter / maxRadiusMm, 0, 1),
      staggerJitter: computeDeterministicStagger(item.spec.id, idx, totalItems),
    };
  });

  // 预计算每面墙的错峰波浪序位（外围承重墙先柔和波浪升起，室内隔墙错峰紧随）
  const wallWaveById = new Map<string, { isExterior: boolean; wave: number }>();
  let maxWallHeightMm = compiled.standards.architecture.ceilingHeight;
  for (const wall of compiled.spec.walls) {
    const midX = (wall.start[0] + wall.end[0]) * 0.5;
    const midY = (wall.start[1] + wall.end[1]) * 0.5;
    const nx = clamp((midX - boundsMm.minX) / widthMm, 0, 1);
    const ny = clamp((midY - boundsMm.minY) / depthMm, 0, 1);
    wallWaveById.set(wall.id, {
      isExterior: wall.type === 'exterior',
      wave: clamp(nx * 0.45 + ny * 0.55, 0, 1),
    });
    if (typeof wall.height === 'number' && wall.height > maxWallHeightMm) {
      maxWallHeightMm = wall.height;
    }
  }

  // 激光全息扫描升起光带（以 Group 挂入 root 末尾，不干扰既有 sheetMesh/normSheetMesh 顺序）
  const laserScanline = createLaserScanlineController(boundsMm, Math.min(maxWallHeightMm, 2720));
  root.add(laserScanline.root);

  // 正俯视 2D 平面图对齐相机位姿：略微左偏避开左侧智控面板，留出清爽上下留白完整展示原图与四边尺寸链
  const spanM = Math.max(mm(boundsMm.width), mm(boundsMm.depth), 6);
  const planTarget = new THREE.Vector3(cxM - spanM * 0.155, 0.0, czM + spanM * 0.005);
  const planCamPos = new THREE.Vector3(
    planTarget.x,
    spanM * 3.52,
    planTarget.z + spanM * 0.24
  );
  const planFov = 24;

  // 运行状态
  let active = false;
  let viewMode: ViewDimensionMode = '3d';
  let direction: 'to_3d' | 'to_2d' = 'to_3d';
  let elapsedSec = 0;
  let holdPlanSec = 0;
  let durationSec = DEFAULT_ENTER_DURATION_SEC;

  // 用于 3D → 2D 反向平滑过渡时捕获当前相机起点
  const exitFromCamPos = new THREE.Vector3().copy(planCamPos);
  const exitFromTarget = new THREE.Vector3().copy(planTarget);
  let exitFromFov = 32;

  const syncThemePalette = (theme: StudioTheme) => {
    const isDark = theme === 'night';
    const activeDarkTex = isDark ? ensureDarkPlanTex() : darkPlanTex;
    const activeLightTex = !isDark ? ensureLightPlanTex() : lightPlanTex;
    if (photoPlanTex && paperStyle !== 'apple') {
      if (sheetMat.map !== photoPlanTex) {
        sheetMat.map = photoPlanTex;
        sheetMat.needsUpdate = true;
      }
      // 保留用户原图完整建筑平面彩图，夜间模式微调柔和压暗护眼，日间/阴雨 100% 原色呈现
      sheetMat.color.setHex(
        isDark ? 0xdcdad4 : theme === 'sunset' ? 0xf6efe6 : 0xffffff
      );
    } else {
      const desiredTex = isDark ? activeDarkTex : activeLightTex;
      if (desiredTex && sheetMat.map !== desiredTex) {
        sheetMat.map = desiredTex;
        sheetMat.needsUpdate = true;
      }
      sheetMat.color.setHex(0xffffff);
    }
    inkMat.color.setHex(isDark ? 0xa4adbc : 0x1e2228);
    revealMat.color.setHex(isDark ? 0xf59e42 : 0xd95b16);
    const normDesiredTex = isDark ? activeDarkTex : activeLightTex;
    if (normDesiredTex && normSheetUniforms.uMap.value !== normDesiredTex) {
      normSheetUniforms.uMap.value = normDesiredTex;
    }
    normSheetUniforms.uMistColor.value.setHex(isDark ? 0x12151b : 0xf5f5f7);
    rawHeroSheetUniforms.uPaperColor.value.setHex(isDark ? 0x0a0a0c : 0xf5f5f7);
    rawHeroSheetUniforms.uInkColor.value.setHex(isDark ? 0x9aa3b2 : 0x28282c);
  };

  const applyFlat2DPose = (built: BuiltThreeFloorPlan | null, isDark: boolean) => {
    if (built) {
      const floorGroup = built.architecture.group.getObjectByName('room_floors');
      if (floorGroup) {
        floorGroup.visible = true;
        floorGroup.scale.set(1, 0.001, 1);
      }
      const wallsGroup = built.architecture.group.getObjectByName('walls_group');
      if (wallsGroup) wallsGroup.visible = true;
      for (const wh of built.architecture.wallHandles) {
        wh.fullGroup.scale.set(1, 0.001, 1);
        wh.cutGroup.scale.set(1, 0.001, 1);
      }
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
    if (paperStyle === 'apple') {
      sheetMesh.visible = false;
      sheetMat.opacity = 0;
      rawHeroSheetUniforms.uOpacity.value = 0;
      rawHeroSheetUniforms.uDissolve.value = 1;
      normSheetMesh.visible = true;
      normSheetUniforms.uDissolve.value = 1;
      normSheetUniforms.uMistStrength.value = 0;
      normSheetUniforms.uOpacity.value = 1;
    } else {
      sheetMesh.visible = true;
      sheetMat.opacity = isDark ? 0.98 : 0.97;
      rawHeroSheetUniforms.uOpacity.value = 1;
      rawHeroSheetUniforms.uDissolve.value = 0;
      normSheetMesh.visible = false;
      normSheetUniforms.uOpacity.value = 0;
    }
    revealMesh.visible = false;
    revealMat.opacity = 0;
    inkLines.visible = false;
    inkMat.opacity = 0;
  };

  const applyFull3DPose = (built: BuiltThreeFloorPlan | null) => {
    if (built) {
      const floorGroup = built.architecture.group.getObjectByName('room_floors');
      if (floorGroup) {
        floorGroup.visible = true;
        floorGroup.scale.set(1, 1, 1);
      }
      const wallsGroup = built.architecture.group.getObjectByName('walls_group');
      if (wallsGroup) wallsGroup.visible = true;
      for (const wh of built.architecture.wallHandles) {
        wh.fullGroup.scale.set(1, 1, 1);
        wh.cutGroup.scale.set(1, 1, 1);
      }
      const { openingEntries } = getCachedArchGroups(built);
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
    root.visible = false;
    sheetMesh.visible = false;
    sheetMat.opacity = 0;
    rawHeroSheetUniforms.uOpacity.value = 0;
    normSheetMesh.visible = false;
    normSheetUniforms.uOpacity.value = 0;
    revealMesh.visible = false;
    revealMat.opacity = 0;
    inkLines.visible = false;
    inkMat.opacity = 0;
  };

  const makeStatus = (
    progress: number,
    isRunning: boolean,
    curViewMode: ViewDimensionMode,
    curDir: 'to_3d' | 'to_2d'
  ): BlueprintMorphStatus => {
    const p = clamp(progress, 0, 1);
    if (!isRunning) {
      if (curViewMode === '2d') {
        return {
          active: false,
          viewMode: '2d',
          direction: curDir,
          progress: 1,
          stageId: 'plan_2d',
          stageIndex: 1,
          stageLabel: '2D 建筑平面图',
          smartIgnition: 0,
          annotationOpacity: 0,
        };
      }
      return {
        active: false,
        viewMode: '3d',
        direction: curDir,
        progress: 1,
        stageId: 'complete',
        stageIndex: 4,
        stageLabel: '3D 智控空间',
        smartIgnition: 1,
        annotationOpacity: 1,
      };
    }

    if (curDir === 'to_2d') {
      if (p < 0.46) {
        return {
          active: true,
          viewMode: '2d',
          direction: 'to_2d',
          progress: p,
          stageId: 'fold_interior',
          stageIndex: 1,
          stageLabel: '收拢软装与设备',
          smartIgnition: 1 - smoothstep(0.0, 0.22, p),
          annotationOpacity: 0,
        };
      }
      return {
        active: true,
        viewMode: '2d',
        direction: 'to_2d',
        progress: p,
        stageId: 'fold_walls',
        stageIndex: 2,
        stageLabel: '回归 2D 建筑平面图',
        smartIgnition: 0,
        annotationOpacity: 0,
      };
    }

    // 2D → 3D 升维四阶段
    if (p < 0.14) {
      return {
        active: true,
        viewMode: '3d',
        direction: 'to_3d',
        progress: p,
        stageId: 'blueprint',
        stageIndex: 1,
        stageLabel: '对齐 2D 建筑平面图',
        smartIgnition: 0,
        annotationOpacity: 0,
      };
    }
    if (p < 0.5) {
      return {
        active: true,
        viewMode: '3d',
        direction: 'to_3d',
        progress: p,
        stageId: 'extrude_walls',
        stageIndex: 2,
        stageLabel: '建筑墙体立面升起',
        smartIgnition: 0,
        annotationOpacity: 0,
      };
    }
    if (p < 0.8) {
      return {
        active: true,
        viewMode: '3d',
        direction: 'to_3d',
        progress: p,
        stageId: 'assemble_interior',
        stageIndex: 3,
        stageLabel: '家居柜体生长就位',
        smartIgnition: smoothstep(0.62, 0.94, p),
        annotationOpacity: 0,
      };
    }
    return {
      active: true,
      viewMode: '3d',
      direction: 'to_3d',
      progress: p,
      stageId: 'ignite_smart',
      stageIndex: 4,
      stageLabel: '注入光影与全屋智控',
      smartIgnition: smoothstep(0.62, 0.94, p),
      annotationOpacity: smoothstep(0.84, 0.99, p),
    };
  };

  let lastStatus: BlueprintMorphStatus = makeStatus(1, false, '3d', 'to_3d');

  const enter3D = (
    theme: StudioTheme,
    options?: { durationSec?: number; holdPlanSec?: number }
  ): void => {
    active = true;
    viewMode = '3d';
    direction = 'to_3d';
    elapsedSec = 0;
    holdPlanSec = Math.max(0, options?.holdPlanSec ?? 0);
    durationSec = Math.max(0.8, options?.durationSec ?? DEFAULT_ENTER_DURATION_SEC);
    syncThemePalette(theme);
    root.visible = true;
    lastStatus = makeStatus(0, true, '3d', 'to_3d');
  };

  const exitTo2D = (
    theme: StudioTheme,
    fromCamPos: THREE.Vector3,
    fromTarget: THREE.Vector3,
    fromFov: number,
    options?: { durationSec?: number }
  ): void => {
    active = true;
    viewMode = '2d';
    direction = 'to_2d';
    elapsedSec = 0;
    holdPlanSec = 0;
    durationSec = Math.max(0.6, options?.durationSec ?? DEFAULT_EXIT_DURATION_SEC);
    exitFromCamPos.copy(fromCamPos);
    exitFromTarget.copy(fromTarget);
    exitFromFov = fromFov;
    syncThemePalette(theme);
    root.visible = true;
    lastStatus = makeStatus(0, true, '2d', 'to_2d');
  };

  const start = (theme: StudioTheme, customDurationSec?: number): void => {
    enter3D(theme, {
      durationSec: customDurationSec ?? DEFAULT_ENTER_DURATION_SEC,
      holdPlanSec: 0.45,
    });
  };

  const skip = (built: BuiltThreeFloorPlan | null, targetMode: ViewDimensionMode = '3d'): void => {
    active = false;
    viewMode = targetMode;
    direction = targetMode === '3d' ? 'to_3d' : 'to_2d';
    elapsedSec = durationSec + holdPlanSec;
    if (targetMode === '2d') {
      applyFlat2DPose(built, sheetMat.map === darkPlanTex);
    } else {
      applyFull3DPose(built);
    }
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

    // 静态停留于 2D 平面图模式：保持图纸常显与全屋结构压平，同时允许自由缩放/平移查看图纸
    if (!active) {
      if (viewMode === '2d') {
        root.visible = true;
        sheetMat.opacity = isDark ? 0.98 : 0.97;
        laserScanline.hide();
        revealMesh.visible = false;
        inkLines.visible = false;
      }
      return lastStatus;
    }

    const totalSec = holdPlanSec + durationSec;
    elapsedSec += Math.min(0.05, Math.max(0.001, dt));

    if (elapsedSec >= totalSec) {
      active = false;
      if (direction === 'to_2d') {
        viewMode = '2d';
        applyFlat2DPose(built, isDark);
        if (camera && targetVec) {
          camera.position.copy(planCamPos);
          targetVec.copy(planTarget);
          camera.lookAt(planTarget);
          if (Math.abs(camera.fov - planFov) > 0.05) {
            camera.fov = planFov;
            camera.updateProjectionMatrix();
          }
        }
      } else {
        viewMode = '3d';
        applyFull3DPose(built);
        if (camera && targetVec) {
          camera.position.copy(finalCamPos);
          targetVec.copy(finalTarget);
          camera.lookAt(finalTarget);
          if (Math.abs(camera.fov - finalFov) > 0.05) {
            camera.fov = finalFov;
            camera.updateProjectionMatrix();
          }
        }
      }
      lastStatus = makeStatus(1, false, viewMode, direction);
      return lastStatus;
    }

    // 开头短暂停留在清晰 2D 建筑图纸上（让用户一眼看清“从平面图出发”）
    if (direction === 'to_3d' && elapsedSec < holdPlanSec) {
      applyFlat2DPose(built, isDark);
      const holdFade = smoothstep(0, Math.min(0.18, holdPlanSec * 0.6), elapsedSec);
      sheetMat.opacity = holdFade * (isDark ? 0.98 : 0.97);
      if (camera && targetVec) {
        camera.position.copy(planCamPos);
        targetVec.copy(planTarget);
        camera.lookAt(planTarget);
        if (Math.abs(camera.fov - planFov) > 0.05) {
          camera.fov = planFov;
          camera.updateProjectionMatrix();
        }
      }
      const holdP = (elapsedSec / Math.max(0.01, holdPlanSec)) * 0.1;
      lastStatus = makeStatus(holdP, true, '3d', 'to_3d');
      return lastStatus;
    }

    const animSec = Math.max(0, elapsedSec - holdPlanSec);
    const p = clamp(animSec / durationSec, 0, 1);
    root.visible = true;
    sheetMesh.visible = true;
    normSheetMesh.visible = false;
    normSheetUniforms.uOpacity.value = 0;
    if (built) {
      const floorGroup = built.architecture.group.getObjectByName('room_floors');
      if (floorGroup) floorGroup.visible = true;
      const wallsGroup = built.architecture.group.getObjectByName('walls_group');
      if (wallsGroup) wallsGroup.visible = true;
    }

    if (direction === 'to_3d') {
      // =====================================================================
      // 2D → 3D 升维（球坐标弧线运镜 + 建筑墙体垂直拔起 + 家具自图纸立起 + 暖琥珀转场线）
      // =====================================================================
      const camT = easeInOutCubic(clamp(p / 0.86, 0, 1));
      if (camera && targetVec) {
        tweenCameraSpherical(
          camera,
          targetVec,
          planCamPos,
          planTarget,
          planFov,
          finalCamPos,
          finalTarget,
          finalFov,
          camT
        );
      }

      // 2D 建筑图纸平滑淡出露出真实微水泥地面
      const sheetFadeOut = 1 - smoothstep(0.56, 0.84, p);
      sheetMat.opacity = sheetFadeOut * (isDark ? 0.98 : 0.97);

      // 墙体与楼板干脆利落拔地而起（借鉴 wy51ai 齐整建筑生长 + Casa Serra 墨线勾边）
      const wallGrow = easeInOutCubic(clamp((p - 0.06) / 0.5, 0, 1));
      const floorGrow = easeOutCubic(clamp((p - 0.44) / 0.2, 0, 1));

      if (built) {
        const floorGroup = built.architecture.group.getObjectByName('room_floors');
        if (floorGroup) {
          floorGroup.scale.set(1, Math.max(0.001, floorGrow), 1);
        }
        const wallScaleY = Math.max(0.001, wallGrow);
        for (const wh of built.architecture.wallHandles) {
          wh.fullGroup.scale.set(1, wallScaleY, 1);
          wh.cutGroup.scale.set(1, wallScaleY, 1);
        }

        // Casa Serra 风格建筑墨线立面勾边（在升起过程最清晰，材质成型后轻柔退场）
        const inkEnv = smoothstep(0.04, 0.16, p) * (1 - smoothstep(0.58, 0.8, p));
        inkLines.visible = inkEnv > 0.01;
        inkLines.scale.set(1, wallScaleY, 1);
        inkMat.opacity = inkEnv * (isDark ? 0.62 : 0.72);

        // 家具与柜体采用弹性「蹦出来」错峰跃出动效，设备/灯具紧随其后顺滑落位
        for (const entry of itemEntries) {
          const rec = built.itemGroups.get(entry.itemId);
          if (!rec) continue;
          const tierStart = entry.tier === 0 ? 0.34 : entry.tier === 1 ? 0.42 : 0.54;
          const stagger = entry.wavePos * 0.65 + entry.staggerJitter * 0.35;
          const itemStart = tierStart + stagger * 0.1;
          const localT = clamp((p - itemStart) / 0.3, 0, 1);
          if (entry.tier === 0 || entry.tier === 1) {
            const pop = evaluateFurniturePopIn(localT, entry.tier);
            rec.group.scale.set(pop.scaleXZ, pop.scaleY, pop.scaleXZ);
            rec.group.position.y = entry.baseY + pop.offsetY;
          } else {
            const sy = Math.max(0.0001, easeOutCubic(localT));
            const sxz = localT <= 0.001 ? 0.0001 : 0.86 + 0.14 * easeOutCubic(localT);
            rec.group.scale.set(sxz, sy, sxz);
            rec.group.position.y = entry.baseY;
          }
        }
      }

      // 暖香槟/玉青全息激光扫描光带随墙体与雕塑家具生长精准扫升（建成后平滑消隐零残留）
      const mappedLaserP = clamp(0.16 + p * 0.78, 0, 1);
      laserScanline.update(mappedLaserP, theme, elapsedSec);
      built?.architecturalPolish.setMorphState(
        wallGrow,
        smoothstep(0.32, 0.72, p)
      );

      // 纤细暖琥珀转场扫线（作为激光扫描底部辅助余晖）
      const revealT = clamp((p - 0.14) / 0.54, 0, 1);
      const revealEnv = smoothstep(0.12, 0.2, p) * (1 - smoothstep(0.6, 0.72, p));
      revealMesh.visible = revealEnv > 0.01;
      revealMesh.position.z =
        mm(boundsMm.minY - 120 + (boundsMm.depth + 240) * revealT) - revealTrailDepth * 0.45;
      revealMat.opacity = revealEnv * (isDark ? 0.45 : 0.34);

      lastStatus = makeStatus(0.1 + p * 0.9, true, '3d', 'to_3d');
      return lastStatus;
    }

    // =====================================================================
    // 3D → 2D 反向降维折叠（家具压平 → 墙体收回图纸 → 镜头弧线回正俯视 → 图纸显现）
    // =====================================================================
    const camBackT = easeInOutCubic(clamp((p - 0.08) / 0.86, 0, 1));
    if (camera && targetVec) {
      tweenCameraSpherical(
        camera,
        targetVec,
        exitFromCamPos,
        exitFromTarget,
        exitFromFov,
        planCamPos,
        planTarget,
        planFov,
        camBackT
      );
    }

    const furnBack = 1 - easeInOutCubic(clamp(p / 0.46, 0, 1));
    const wallBack = 1 - easeInOutCubic(clamp((p - 0.16) / 0.58, 0, 1));
    const floorBack = 1 - easeInOutCubic(clamp((p - 0.26) / 0.34, 0, 1));

    if (built) {
      const floorGroup = built.architecture.group.getObjectByName('room_floors');
      if (floorGroup) {
        floorGroup.scale.set(1, Math.max(0.001, floorBack), 1);
      }
      const wallScaleY = Math.max(0.001, wallBack);
      for (const wh of built.architecture.wallHandles) {
        wh.fullGroup.scale.set(1, wallScaleY, 1);
        wh.cutGroup.scale.set(1, wallScaleY, 1);
      }
      for (const entry of itemEntries) {
        const rec = built.itemGroups.get(entry.itemId);
        if (!rec) continue;
        const sy = Math.max(0.0001, furnBack);
        const sxz = furnBack <= 0.005 ? 0.0001 : 0.88 + 0.12 * furnBack;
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
    const sheetFadeIn = smoothstep(0.42, 0.86, p);
    sheetMat.opacity = sheetFadeIn * (isDark ? 0.98 : 0.97);

    lastStatus = makeStatus(p, true, '2d', 'to_2d');
    return lastStatus;
  };

  // 复用临时向量与缓存对象引用，避免官网连续滚轮每帧分配对象或遍历场景树
  const heroPlanTargetVec = new THREE.Vector3();
  const heroPlanPosVec = new THREE.Vector3();
  let cachedBuiltRef: BuiltThreeFloorPlan | null = null;
  let cachedFloorGroup: THREE.Object3D | undefined;
  let cachedWallsGroup: THREE.Object3D | undefined;
  let cachedOpeningEntries: Array<{ group: THREE.Object3D; wave: number }> = [];
  let lastHeroP = Number.NaN;
  let lastHeroTheme: StudioTheme | null = null;
  let lastHeroAspect = Number.NaN;
  let lastHeroOrbit = false;
  let lastHeroBuilt: BuiltThreeFloorPlan | null = null;
  let lastHeroPedestal: THREE.Group | null = null;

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
              openings.push({
                group: child,
                wave: wMeta.isExterior ? wMeta.wave * 0.55 : 0.45 + wMeta.wave * 0.55,
              });
            }
          }
        }
      }
      cachedOpeningEntries = openings;
    }
    return {
      floorGroup: cachedFloorGroup,
      wallsGroup: cachedWallsGroup,
      openingEntries: cachedOpeningEntries,
    };
  };

  /**
   * 官网首页 6 层分步演进（#397 项 6，严格按工单次序：规范线稿 → 墙体拉升 → 门窗洞口 → 家具逐类浮现 → 灯光点亮 → 设备点位）：
   * - L1 规范线稿 (0.00 -> 0.18): 纯正俯视(camT=0) + 0.00..0.145 羽化净洗为暗夜规范 2D + 0.145..0.18 定格欣赏
   * - L2 墙体拉升 (0.18 -> 0.36): 镜头缓缓仰起 + 沙盘底板与地坪铺开 + 外围承重墙(0.18..0.29)与室内隔墙(0.25..0.36)波浪拉升；门窗/家具/灯/设备隐藏
   * - L3 门窗洞口 (0.36 -> 0.50): 全屋门窗框扇按波浪错峰镶入墙体洞口；家具/灯/设备仍隐藏
   * - L4 家具浮现 (0.50 -> 0.72): 两波按品类径向错峰升起（0.50..0.625 定制柜体/洁具 → 0.59..0.72 软装家具）；灯与设备尚待点亮
   * - L5 灯光点亮 (0.72 -> 0.88): 全屋 2700K–3000K 无主灯槽、筒射灯与踢脚线微光柔和点亮（smartIgnition 0→1）；设备点位留待最后一层
   * - L6 设备点位 (0.88 -> 1.00): 10"/4" 中控屏、零火开关、AP 与传感点位径向错峰落位(0.88..0.97) + 温控气泡淡入(0.92..0.97) + 解锁自由探索
   */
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
      pedestalRoot?: THREE.Group | null;
    }
  ): BlueprintMorphStatus => {
    const p = clamp(rawProgress, 0, 1);
    const aspect = Math.max(0.38, opts?.aspect ?? 1.6);
    const allowOrbitOverride = Boolean(opts?.userOrbitOverride) && p >= 0.94;
    const pedestalRoot = opts?.pedestalRoot ?? null;
    if (
      Math.abs(p - lastHeroP) < 1e-5 &&
      theme === lastHeroTheme &&
      Math.abs(aspect - lastHeroAspect) < 1e-4 &&
      allowOrbitOverride === lastHeroOrbit &&
      built === lastHeroBuilt &&
      pedestalRoot === lastHeroPedestal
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

    // 1. 量化安全边距 2D 正俯视相机位姿（桌面居中画廊零重叠；竖屏 390px 四边完整入框零裁切）
    const isPortrait = aspect < 0.92;
    const basePlanY = spanM * 3.15;
    const portraitFitY =
      (spanM * 1.18) / (2 * Math.tan(THREE.MathUtils.degToRad(planFov * 0.5)) * aspect);
    const heroPlanY = isPortrait ? Math.max(basePlanY, portraitFitY) : basePlanY;
    heroPlanTargetVec.set(normCxM, 0, normCzM + (isPortrait ? spanM * 0.05 : 0));
    heroPlanPosVec.set(heroPlanTargetVec.x, heroPlanY, heroPlanTargetVec.z + spanM * 0.04);

    // 2. 电影级 C² 连续摇臂运镜：L1 (p <= 0.18) 纯正俯视，随后 0.18 -> 0.92 平滑弧线俯仰落位
    const camU = clamp((p - 0.18) / 0.74, 0, 1);
    const camT = camU * camU * camU * (camU * (camU * 6 - 15) + 10);

    if (camera && targetVec && !allowOrbitOverride) {
      tweenCameraSpherical(
        camera,
        targetVec,
        heroPlanPosVec,
        heroPlanTargetVec,
        planFov,
        finalCamPos,
        finalTarget,
        finalFov,
        camT
      );
    }

    // 3. 沙盘底座在 L1 纯 2D 完全隐藏，L2 开头柔和铺开
    if (pedestalRoot) {
      const pedGrow = easeInOutSine(clamp((p - 0.18) / 0.08, 0, 1));
      pedestalRoot.visible = pedGrow > 0.01;
      pedestalRoot.scale.set(1, Math.max(0.01, pedGrow), 1);
    }

    // 4. L1 (0.00 -> 0.18)：官网 apple 展厅模式从 p=0 直接呈现 2048px 清晰程序化建筑平面图（跳过低清 JPEG、跳过 blur 遮罩与白雾）
    const normFadeOut = 1 - easeInOutSine(clamp((p - 0.34) / 0.16, 0, 1));
    if (paperStyle === 'apple') {
      sheetMesh.visible = false;
      rawHeroSheetUniforms.uDissolve.value = 1;
      rawHeroSheetUniforms.uOpacity.value = 0;

      const normShow = normFadeOut > 0.005;
      normSheetMesh.visible = normShow;
      normSheetUniforms.uDissolve.value = 1;
      normSheetUniforms.uMistStrength.value = 0;
      const normMatAlpha =
        p < 0.19
          ? 1.0
          : THREE.MathUtils.lerp(1.0, 0.62, easeInOutSine(clamp((p - 0.19) / 0.14, 0, 1))) *
            normFadeOut;
      normSheetUniforms.uOpacity.value = normShow ? normMatAlpha : 0;
    } else {
      const dissolveT = easeInOutSine(clamp((p - 0.002) / 0.143, 0, 1));
      const rawVisible = p < 0.165;
      sheetMesh.visible = rawVisible;
      sheetMat.opacity = rawVisible ? (1 - smoothstep(0.13, 0.165, p)) * 0.98 : 0;

      const normShow = p > 0.002 && normFadeOut > 0.005;
      normSheetMesh.visible = normShow;
      normSheetUniforms.uDissolve.value = dissolveT;
      normSheetUniforms.uMistStrength.value =
        smoothstep(0.004, 0.03, p) * (1 - smoothstep(0.12, 0.16, p));
      const normMatAlpha =
        p < 0.19
          ? 0.99
          : THREE.MathUtils.lerp(0.99, 0.62, easeInOutSine(clamp((p - 0.19) / 0.14, 0, 1))) *
            normFadeOut;
      normSheetUniforms.uOpacity.value = normShow ? normMatAlpha : 0;
    }

    revealMesh.visible = false;
    revealMat.opacity = 0;

    // 5. 严格按工单 6 层顺序生长：L2 墙体(0.18..0.36) → L3 门窗洞口(0.36..0.50) → L4 家具两波(0.50..0.72) → L5 灯光(0.72..0.88) → L6 设备(0.88..1.00)
    const floorGrow = easeInOutSine(clamp((p - 0.18) / 0.07, 0, 1));
    let maxWallGrow = 0;

    if (built) {
      const { floorGroup, wallsGroup, openingEntries } = getCachedArchGroups(built);
      if (floorGroup) {
        floorGroup.visible = floorGrow > 0.004;
        floorGroup.scale.set(1, Math.max(0.001, floorGrow), 1);
      }

      // L2: 外围承重墙 (0.18..0.29) 波浪先起 → 室内隔墙 (0.25..0.36) 错峰合围
      for (const wh of built.architecture.wallHandles) {
        const meta = wallWaveById.get(wh.wallId) ?? { isExterior: false, wave: 0.5 };
        const wallStart = meta.isExterior ? 0.18 + meta.wave * 0.05 : 0.25 + meta.wave * 0.05;
        const wallDur = 0.06;
        const localWallT = clamp((p - wallStart) / wallDur, 0, 1);
        const wGrow = easeInOutQuart(localWallT);
        if (wGrow > maxWallGrow) maxWallGrow = wGrow;
        const wScaleY = Math.max(0.001, wGrow);
        wh.fullGroup.scale.set(1, wScaleY, 1);
        wh.cutGroup.scale.set(1, wScaleY, 1);
      }
      if (wallsGroup) {
        wallsGroup.visible = maxWallGrow > 0.004;
      }

      // L3: 门窗洞口框扇与玻璃 (0.36..0.50) 在墙体完成后波浪镶入，L2 期间完全隐藏
      for (const oe of openingEntries) {
        const openStart = 0.36 + oe.wave * 0.06;
        const openT = clamp((p - openStart) / 0.08, 0, 1);
        const oeGrow = easeOutQuint(openT);
        oe.group.visible = openT > 0.004;
        const sx = Math.max(0.0001, oeGrow);
        const sy = Math.max(0.0001, 0.85 + 0.15 * oeGrow);
        oe.group.scale.set(sx, openT <= 0.004 ? 0.0001 : sy, sx);
      }

      // L4 家具分两波弹性「蹦出来」错峰跃出 (0.50..0.72) & L6 智能设备点位压轴落位 (0.88..0.97)
      for (const entry of itemEntries) {
        const rec = built.itemGroups.get(entry.itemId);
        if (!rec) continue;
        let localT = 0;
        if (entry.tier === 0) {
          // L4 第 1 波 (0.50..0.63)：定制柜体、橱柜与卫浴洁具径向 + 单件错峰蹦出
          const stagger = entry.radialWavePos * 0.65 + entry.staggerJitter * 0.35;
          const startP = 0.5 + stagger * 0.07;
          localT = clamp((p - startP) / 0.06, 0, 1);
        } else if (entry.tier === 1) {
          // L4 第 2 波 (0.57..0.715)：弧形沙发、茶几、餐椅、床组、绿植、精模家电一件接一件错峰蹦出
          const stagger = entry.radialWavePos * 0.62 + entry.staggerJitter * 0.38;
          const startP = 0.57 + stagger * 0.085;
          localT = clamp((p - startP) / 0.06, 0, 1);
        } else if (entry.tier === 3) {
          // L5 (0.72..0.86)：灯具本体（筒射灯、轨道灯、线性灯槽、壁灯）随 2700K–3000K 无主灯光先行径向错峰落位
          const startP = 0.72 + entry.radialWavePos * 0.08;
          localT = clamp((p - startP) / 0.06, 0, 1);
        } else {
          // L6 (0.88..0.97)：灯光点亮之后，10"/4" 中控屏、零火开关、AP 与传感设备点位径向错峰落位
          const startP = 0.88 + entry.radialWavePos * 0.045;
          localT = clamp((p - startP) / 0.045, 0, 1);
        }

        // 硬性落定不变量：当 localT >= 1 或 p >= 0.99 时，严格锁定 scale=(1,1,1)、position.y=baseY（不覆写设计模式托管的 visible）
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
          const sy = Math.max(0.0001, eased);
          const sxz = localT <= 0.001 ? 0.0001 : 0.9 + 0.1 * eased;
          rec.group.scale.set(sxz, sy, sxz);
          rec.group.position.y = entry.baseY - (1 - eased) * 0.05;
        }
      }
    }

    // 6. L2–L4 暖香槟/玉青激光全息扫描光带沿生长高度前沿精准扫过（100% 建成后平滑消隐零残留）
    const laserState = laserScanline.update(p, theme, p * 4.0);
    built?.architecturalPolish.setMorphState(
      maxWallGrow,
      smoothstep(0.42, 0.74, p)
    );

    // L2 墙体拉升时的克制建筑墨线轮廓（先描外廓再柔和退场）
    const inkScaleY = Math.max(0.001, easeInOutQuart(clamp((p - 0.18) / 0.16, 0, 1)));
    const inkEnv =
      easeInOutSine(clamp((p - 0.18) / 0.05, 0, 1)) *
      (1 - easeInOutSine(clamp((p - 0.34) / 0.07, 0, 1)));
    inkLines.visible = inkEnv > 0.01;
    inkLines.scale.set(1, inkScaleY, 1);
    inkMat.opacity = inkEnv * (isDark ? 0.52 : 0.58);

    root.visible =
      sheetMesh.visible || normSheetMesh.visible || inkLines.visible || laserState.visible;

    // 7. L5 (0.72..0.87)：全屋 2700K–3000K 无主灯光先行柔和点亮；L6 (0.92..0.97)：设备落位后温控气泡淡入
    const smartIgnition = easeInOutSine(clamp((p - 0.72) / 0.15, 0, 1));
    const annotationOpacity = easeInOutSine(clamp((p - 0.92) / 0.05, 0, 1));

    let stageId: BlueprintMorphStageId;
    let stageIndex: 1 | 2 | 3 | 4;
    let stageLabel: string;
    if (p < 0.18) {
      stageId = 'normalize_2d';
      stageIndex = 1;
      stageLabel = '原始平面图 → 规范 2D 线稿';
    } else if (p < 0.36) {
      stageId = 'raise_walls';
      stageIndex = 2;
      stageLabel = '外围承重墙与室内隔墙拉升';
    } else if (p < 0.5) {
      stageId = 'raise_openings';
      stageIndex = 2;
      stageLabel = '全屋门窗洞口与玻璃框扇落位';
    } else if (p < 0.72) {
      stageId = 'raise_furniture';
      stageIndex = 3;
      stageLabel = '定制柜体与软装家具逐类浮现';
    } else if (p < 0.88) {
      stageId = 'ignite_lighting';
      stageIndex = 4;
      stageLabel = '2700K–3000K 全屋无主灯光点亮';
    } else {
      stageId = 'ignite_devices';
      stageIndex = 4;
      stageLabel = '智能开关、中控屏与传感设备点位落成';
    }

    lastStatus = {
      active: false,
      viewMode,
      direction: 'to_3d',
      progress: p,
      stageId,
      stageIndex,
      stageLabel,
      smartIgnition,
      annotationOpacity,
    };
    return lastStatus;
  };

  const dispose = (): void => {
    disposed = true;
    laserScanline.dispose();
    for (const g of trackedGeos) g.dispose();
    for (const m of trackedMats) m.dispose();
    for (const t of trackedTexs) t.dispose();
    trackedGeos.length = 0;
    trackedMats.length = 0;
    trackedTexs.length = 0;
    root.clear();
  };

  return {
    root,
    enter3D,
    exitTo2D,
    start,
    skip,
    getPlanCameraPose: () => ({
      pos: planCamPos.clone(),
      target: planTarget.clone(),
      fov: planFov,
    }),
    isActive: () => active,
    getViewMode: () => viewMode,
    getStatus: () => lastStatus,
    getLaserScanlineState: () => laserScanline.getState(),
    update,
    applyHeroProgress,
    dispose,
  };
}
