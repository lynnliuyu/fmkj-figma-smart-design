import * as THREE from 'three';
import { clamp, mm, smoothstep } from '../core/geometryUtils';
import { getOpeningDimensions, getWallGeometry } from '../core/placementSolver';
import { classifyAssetMaterialGroup, type BuiltThreeFloorPlan } from '../core/sceneCompiler';
import type { CompiledFloorPlan, ResolvedItem, StudioTheme } from '../core/types';
import { createLaserScanlineController, wallRise, type LaserScanlineState } from './laserScanline3D';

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

interface PlanPalette {
  paper: string; paperCenter: string; paperGrain: string;
  gridMinor: string; gridMajor: string; axisLine: string;
  axisBubbleFill: string; axisBubbleStroke: string; axisBubbleText: string;
  roomFill: string; roomWetFill: string; roomTileLine: string;
  wallPoche: string; wallPocheInner: string; wallStroke: string; wallHalfStroke: string;
  windowClear: string; windowStroke: string; doorArc: string; doorLeaf: string;
  furnFill: string; furnStroke: string; deviceStroke: string;
  dimLine: string; dimText: string; roomTitle: string; roomArea: string; accent: string; border: string;
}

const PLAN_PALETTES: Record<'dark' | 'apple' | 'warm', PlanPalette> = {
  dark: {
    paper: '#0d0f13', paperCenter: '#12151b', paperGrain: 'rgba(200, 208, 220, 0.018)',
    gridMinor: 'rgba(180, 190, 206, 0.028)', gridMajor: 'rgba(180, 190, 206, 0.06)', axisLine: 'rgba(166, 176, 192, 0.2)',
    axisBubbleFill: '#14171e', axisBubbleStroke: 'rgba(180, 190, 206, 0.46)', axisBubbleText: '#cfd6e2',
    roomFill: 'rgba(26, 30, 38, 0.44)', roomWetFill: 'rgba(32, 40, 50, 0.54)', roomTileLine: 'rgba(154, 163, 178, 0.065)',
    wallPoche: '#262a33', wallPocheInner: '#1e222a', wallStroke: '#9aa3b2', wallHalfStroke: '#7b8594',
    windowClear: '#0f1218', windowStroke: '#c8b89e', doorArc: 'rgba(200, 184, 158, 0.46)', doorLeaf: '#c8b89e',
    furnFill: 'rgba(24, 28, 36, 0.48)', furnStroke: 'rgba(154, 163, 178, 0.44)', deviceStroke: 'rgba(200, 184, 158, 0.66)',
    dimLine: 'rgba(162, 172, 188, 0.42)', dimText: '#b8c0ce', roomTitle: '#cfd6e2', roomArea: 'rgba(154, 163, 178, 0.66)',
    accent: '#c8b89e', border: 'rgba(154, 163, 178, 0.22)',
  },
  apple: {
    paper: '#f5f5f7', paperCenter: '#ffffff', paperGrain: 'rgba(29, 29, 31, 0.014)',
    gridMinor: 'rgba(29, 29, 31, 0.032)', gridMajor: 'rgba(29, 29, 31, 0.072)', axisLine: 'rgba(29, 29, 31, 0.16)',
    axisBubbleFill: '#ffffff', axisBubbleStroke: 'rgba(29, 29, 31, 0.46)', axisBubbleText: '#1d1d1f',
    roomFill: 'rgba(255, 255, 255, 0.82)', roomWetFill: 'rgba(232, 236, 242, 0.62)', roomTileLine: 'rgba(29, 29, 31, 0.055)',
    wallPoche: '#1d1d1f', wallPocheInner: '#3a3a3c', wallStroke: '#1d1d1f', wallHalfStroke: '#6e6e73',
    windowClear: '#ffffff', windowStroke: '#1d1d1f', doorArc: 'rgba(0, 113, 227, 0.58)', doorLeaf: '#0071e3',
    furnFill: 'rgba(245, 245, 247, 0.88)', furnStroke: 'rgba(29, 29, 31, 0.62)', deviceStroke: 'rgba(0, 113, 227, 0.78)',
    dimLine: 'rgba(29, 29, 31, 0.42)', dimText: '#1d1d1f', roomTitle: '#1d1d1f', roomArea: '#6e6e73',
    accent: '#0071e3', border: 'rgba(29, 29, 31, 0.22)',
  },
  warm: {
    paper: '#ebe6dc', paperCenter: '#f4f0e8', paperGrain: 'rgba(60, 50, 35, 0.028)',
    gridMinor: 'rgba(30, 32, 36, 0.04)', gridMajor: 'rgba(30, 32, 36, 0.085)', axisLine: 'rgba(30, 32, 36, 0.2)',
    axisBubbleFill: '#f4f0e8', axisBubbleStroke: 'rgba(30, 32, 36, 0.58)', axisBubbleText: '#1c1f24',
    roomFill: 'rgba(255, 253, 249, 0.62)', roomWetFill: 'rgba(220, 224, 228, 0.5)', roomTileLine: 'rgba(30, 32, 36, 0.065)',
    wallPoche: '#1f2329', wallPocheInner: '#363b44', wallStroke: '#14171c', wallHalfStroke: '#4b515c',
    windowClear: '#f4f0e8', windowStroke: '#1c1f24', doorArc: 'rgba(194, 89, 26, 0.64)', doorLeaf: '#b85016',
    furnFill: 'rgba(255, 255, 255, 0.55)', furnStroke: 'rgba(28, 31, 36, 0.68)', deviceStroke: 'rgba(184, 80, 22, 0.75)',
    dimLine: 'rgba(28, 31, 36, 0.48)', dimText: '#1e2228', roomTitle: '#14171c', roomArea: 'rgba(36, 40, 48, 0.72)',
    accent: '#d95b16', border: 'rgba(28, 31, 36, 0.32)',
  },
};

function createCanvas2D(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  try {
    const ctx = canvas.getContext('2d');
    return ctx ? { canvas, ctx } : null;
  } catch {
    return null;
  }
}

/** 程序化绘制 2048×2048 建筑画册级 2D 建筑平面图纸 */
function createArchitecturalPlanTexture(
  compiled: CompiledFloorPlan,
  isDarkTheme: boolean,
  marginMm: number,
  paperStyle: 'warm' | 'apple' = 'warm',
  maxAnisotropy = 16
): THREE.CanvasTexture | null {
  const texSize = 2048;
  const canvasPx = typeof window !== 'undefined' && window.innerWidth <= 900 ? 1536 : 2048;
  const created = createCanvas2D(canvasPx, canvasPx);
  if (!created) return null;
  const { canvas, ctx } = created;
  if (canvasPx !== texSize) ctx.scale(canvasPx / texSize, canvasPx / texSize);

  const { boundsMm, spec, standards, roomMetrics, resolvedItems } = compiled;
  const worldMinX = boundsMm.minX - marginMm;
  const worldMaxX = boundsMm.maxX + marginMm;
  const worldMinY = boundsMm.minY - marginMm;
  const worldMaxY = boundsMm.maxY + marginMm;
  const sx = texSize / Math.max(1000, worldMaxX - worldMinX);
  const sy = texSize / Math.max(1000, worldMaxY - worldMinY);
  const toX = (xMm: number) => (xMm - worldMinX) * sx;
  const toY = (yMm: number) => (yMm - worldMinY) * sy;
  const strokeLine = (x0: number, y0: number, x1: number, y1: number) => {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  };

  const palette = PLAN_PALETTES[isDarkTheme ? 'dark' : paperStyle];
  const isAppleClean = paperStyle === 'apple';

  if (!isAppleClean) {
    const bgGrad = ctx.createRadialGradient(texSize * 0.5, texSize * 0.48, texSize * 0.05, texSize * 0.5, texSize * 0.5, texSize * 0.72);
    bgGrad.addColorStop(0, palette.paperCenter);
    bgGrad.addColorStop(1, palette.paper);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, texSize, texSize);

    ctx.strokeStyle = palette.paperGrain;
    ctx.lineWidth = 1;
    for (let y = 8; y < texSize; y += 14) strokeLine(0, y, texSize, y);

    const stepMinor = 500;
    for (let gx = Math.floor(worldMinX / stepMinor) * stepMinor; gx <= worldMaxX; gx += stepMinor) {
      ctx.strokeStyle = gx % 1000 === 0 ? palette.gridMajor : palette.gridMinor;
      strokeLine(toX(gx), 0, toX(gx), texSize);
    }
    for (let gy = Math.floor(worldMinY / stepMinor) * stepMinor; gy <= worldMaxY; gy += stepMinor) {
      ctx.strokeStyle = gy % 1000 === 0 ? palette.gridMajor : palette.gridMinor;
      strokeLine(0, toY(gy), texSize, toY(gy));
    }

    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 2;
    ctx.strokeRect(36, 36, texSize - 72, texSize - 72);
  }

  // 4. 房间底纹与厨卫方砖细网格
  const roomSpecMap = new Map(spec.rooms.map((r) => [r.id, r]));
  for (const room of spec.rooms) {
    if (room.polygon.length < 3) continue;
    ctx.save();
    ctx.beginPath();
    room.polygon.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(toX(px), toY(py)) : ctx.lineTo(toX(px), toY(py))));
    ctx.closePath();
    ctx.fillStyle = room.isWetArea ? palette.roomWetFill : palette.roomFill;
    ctx.fill();
    if (room.isWetArea || room.type === 'dining' || room.type === 'living' || room.type === 'entry') {
      ctx.clip();
      const tileStep = room.isWetArea ? 350 : 750;
      ctx.strokeStyle = palette.roomTileLine;
      ctx.lineWidth = 1;
      for (let tx = Math.floor(boundsMm.minX / tileStep) * tileStep; tx <= boundsMm.maxX; tx += tileStep) strokeLine(toX(tx), 0, toX(tx), texSize);
      for (let ty = Math.floor(boundsMm.minY / tileStep) * tileStep; ty <= boundsMm.maxY; ty += tileStep) strokeLine(0, toY(ty), texSize, toY(ty));
    }
    ctx.restore();
  }

  // 5. 结构轴线与圆圈轴号气泡
  if (!isAppleClean) {
    const collectAxes = (coords: number[]): number[] => {
      const out: number[] = [];
      for (const v of [...coords].sort((a, b) => a - b)) {
        if (out.length === 0 || v - out[out.length - 1] >= 1800) out.push(v);
      }
      return out.slice(0, 6);
    };
    const vWallXs: number[] = [];
    const hWallYs: number[] = [];
    for (const w of spec.walls) {
      if (Math.abs(w.start[0] - w.end[0]) < 80 && Math.abs(w.start[1] - w.end[1]) > 1400) vWallXs.push((w.start[0] + w.end[0]) * 0.5);
      if (Math.abs(w.start[1] - w.end[1]) < 80 && Math.abs(w.start[0] - w.end[0]) > 1400) hWallYs.push((w.start[1] + w.end[1]) * 0.5);
    }

    const axisTopY = toY(boundsMm.minY - 820);
    const axisLeftX = toX(boundsMm.minX - 820);
    const bubbleR = 22;
    const drawAxisBubble = (bx: number, by: number, x0: number, y0: number, x1: number, y1: number, label: string) => {
      ctx.strokeStyle = palette.axisLine;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([12, 6, 3, 6]);
      strokeLine(x0, y0, x1, y1);
      ctx.setLineDash([]);
      ctx.fillStyle = palette.axisBubbleFill;
      ctx.strokeStyle = palette.axisBubbleStroke;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(bx, by, bubbleR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = palette.axisBubbleText;
      ctx.fillText(label, bx, by + 1);
    };

    ctx.save();
    ctx.font = '600 20px "JetBrains Mono", Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    collectAxes(vWallXs).forEach((ax, idx) => {
      const xPx = toX(ax);
      drawAxisBubble(xPx, axisTopY, xPx, axisTopY + bubbleR, xPx, toY(boundsMm.maxY + 260), String.fromCharCode(65 + idx));
    });
    collectAxes(hWallYs).forEach((ay, idx) => {
      const yPx = toY(ay);
      drawAxisBubble(axisLeftX, yPx, axisLeftX + bubbleR, yPx, toX(boundsMm.maxX + 260), yPx, String(idx + 1));
    });
    ctx.restore();
  }

  // 6. 全屋 2D 家具/柜体/设备精细建筑图例
  for (const item of resolvedItems) {
    if (item.asset.mountType === 'ceiling') continue;
    if (item.asset.category === 'mep' && item.asset.id !== 'ac_wall_indoor') continue;
    drawArchitecturalItemFootprint(ctx, item, toX, toY, sx, sy, palette);
  }

  // 7. 实心建筑剖切墙体 Poché
  const wallMap = new Map(spec.walls.map((w) => [w.id, w]));
  for (const wall of spec.walls) {
    const geo = getWallGeometry(wall, standards);
    const halfT = geo.thickness * 0.5;
    const [nx, ny] = geo.normalRight;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(toX(wall.start[0] - nx * halfT), toY(wall.start[1] - ny * halfT));
    ctx.lineTo(toX(wall.end[0] - nx * halfT), toY(wall.end[1] - ny * halfT));
    ctx.lineTo(toX(wall.end[0] + nx * halfT), toY(wall.end[1] + ny * halfT));
    ctx.lineTo(toX(wall.start[0] + nx * halfT), toY(wall.start[1] + ny * halfT));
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

  // 8. 建筑门窗标准图例
  for (const opening of spec.openings) {
    const wall = wallMap.get(opening.wallId);
    if (!wall) continue;
    const geo = getWallGeometry(wall, standards);
    const dim = getOpeningDimensions(opening, standards);
    const ox = wall.start[0] + geo.tx * opening.offsetAlongWall;
    const oy = wall.start[1] + geo.ty * opening.offsetAlongWall;
    const halfW = dim.width * 0.5;
    const halfT = geo.thickness * 0.5;
    const [nx, ny] = geo.normalRight;
    const pStartX = ox - geo.tx * halfW;
    const pStartY = oy - geo.ty * halfW;
    const pEndX = ox + geo.tx * halfW;
    const pEndY = oy + geo.ty * halfW;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(toX(pStartX - nx * (halfT + 18)), toY(pStartY - ny * (halfT + 18)));
    ctx.lineTo(toX(pEndX - nx * (halfT + 18)), toY(pEndY - ny * (halfT + 18)));
    ctx.lineTo(toX(pEndX + nx * (halfT + 18)), toY(pEndY + ny * (halfT + 18)));
    ctx.lineTo(toX(pStartX + nx * (halfT + 18)), toY(pStartY + ny * (halfT + 18)));
    ctx.closePath();
    ctx.fillStyle = palette.windowClear;
    ctx.fill();
    ctx.restore();

    if (opening.type === 'standard_window' || opening.type === 'bay_window' || opening.type === 'floor_window') {
      ctx.save();
      ctx.strokeStyle = palette.windowStroke;
      for (const frac of [-0.46, 0, 0.46]) {
        ctx.lineWidth = frac === 0 ? 1.8 : 2.6;
        strokeLine(toX(pStartX + nx * halfT * frac), toY(pStartY + ny * halfT * frac), toX(pEndX + nx * halfT * frac), toY(pEndY + ny * halfT * frac));
      }
      ctx.lineWidth = 2.4;
      for (const [ex, ey] of [[pStartX, pStartY], [pEndX, pEndY]]) {
        strokeLine(toX(ex - nx * halfT), toY(ey - ny * halfT), toX(ex + nx * halfT), toY(ey + ny * halfT));
      }
      ctx.restore();
    } else if (opening.type === 'entry_door' || opening.type === 'interior_door') {
      const hingeAt = opening.hingeAt ?? 'start';
      const dirT = hingeAt === 'start' ? 1 : -1;
      const dirN = (opening.swingSide ?? 'right') === 'right' ? 1 : -1;
      const hingeX = hingeAt === 'start' ? pStartX : pEndX;
      const hingeY = hingeAt === 'start' ? pStartY : pEndY;
      const openTipX = hingeX + nx * dirN * dim.width;
      const openTipY = hingeY + ny * dirN * dim.width;
      const hx = toX(hingeX);
      const hy = toY(hingeY);
      const rPx = Math.hypot(toX(pEndX) - toX(pStartX), toY(pEndY) - toY(pStartY));
      const aClosed = Math.atan2(toY(hingeY + geo.ty * dirT * dim.width) - hy, toX(hingeX + geo.tx * dirT * dim.width) - hx);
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
      strokeLine(hx, hy, toX(openTipX), toY(openTipY));
      ctx.restore();
    }
  }

  // 9. 房间名与面积
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const rm of roomMetrics) {
    if (!roomSpecMap.has(rm.id)) continue;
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

  // 10-11. 外围尺寸标注链、指北针、比例尺与图签栏
  if (!isAppleClean) {
    const drawArchTick = (x: number, y: number) => strokeLine(x - 8, y + 8, x + 8, y - 8);
    ctx.save();
    ctx.strokeStyle = palette.dimLine;
    ctx.fillStyle = palette.dimText;
    ctx.lineWidth = 1.8;
    ctx.font = '600 22px "JetBrains Mono", Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const dimTopY = toY(boundsMm.minY - 460);
    const bx0 = toX(boundsMm.minX);
    const bx1 = toX(boundsMm.maxX);
    strokeLine(bx0 - 16, dimTopY, bx1 + 16, dimTopY);
    drawArchTick(bx0, dimTopY);
    drawArchTick(bx1, dimTopY);
    ctx.fillText(`${(boundsMm.width / 1000).toFixed(2)} m  (${Math.round(boundsMm.width)})`, (bx0 + bx1) * 0.5, dimTopY - 22);

    const dimLeftX = toX(boundsMm.minX - 460);
    const by0 = toY(boundsMm.minY);
    const by1 = toY(boundsMm.maxY);
    strokeLine(dimLeftX, by0 - 16, dimLeftX, by1 + 16);
    drawArchTick(dimLeftX, by0);
    drawArchTick(dimLeftX, by1);
    ctx.save();
    ctx.translate(dimLeftX - 28, (by0 + by1) * 0.5);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(`${(boundsMm.depth / 1000).toFixed(2)} m  (${Math.round(boundsMm.depth)})`, 0, 0);
    ctx.restore();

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
    const cells: Array<[string, string, number, number, boolean?]> = [
      ['PROJECT', 'EEVEE RESIDENCE', tbX + 16, tbY],
      ['DRAWING', 'GROUND FLOOR PLAN', tbX + tbW * 0.48 + 16, tbY],
      ['SCALE', '1 : 60  ·  MM', tbX + 16, tbY + tbH * 0.5],
      ['SHEET', 'A-101 · 2D ⇄ 3D', tbX + tbW * 0.48 + 16, tbY + tbH * 0.5, true],
    ];
    for (const [k, v, cx, cy, accent] of cells) {
      ctx.font = '600 13px "JetBrains Mono", Consolas, monospace';
      ctx.fillStyle = palette.roomArea;
      ctx.fillText(k, cx, cy + 20);
      ctx.font = '700 18px "JetBrains Mono", Consolas, monospace';
      ctx.fillStyle = accent ? palette.accent : palette.roomTitle;
      ctx.fillText(v, cx, cy + 44);
    }

    const sbX = 72;
    const sbY = texSize - 84;
    const halfM = 500 * sx;
    ctx.strokeStyle = palette.axisBubbleStroke;
    ctx.lineWidth = 2;
    for (let m = 0; m < 3; m++) {
      ctx.fillStyle = m % 2 === 0 ? palette.wallPoche : palette.axisBubbleFill;
      ctx.fillRect(sbX + m * halfM, sbY, halfM, 10);
      ctx.strokeRect(sbX + m * halfM, sbY, halfM, 10);
    }
    ctx.fillStyle = palette.dimText;
    ctx.font = '600 16px "JetBrains Mono", Consolas, monospace';
    ctx.fillText('0', sbX, sbY - 14);
    ctx.fillText('1.5 m', sbX + halfM * 3 - 24, sbY - 14);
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
  palette: Pick<PlanPalette, 'furnFill' | 'furnStroke' | 'deviceStroke'>
): void {
  const wPx = Math.max(5, item.size.width * sx);
  const dPx = Math.max(5, item.size.depth * sy);
  const isDevice = classifyAssetMaterialGroup(item.asset) === 'device';
  const id = item.asset.id;

  ctx.save();
  ctx.translate(toX(item.worldCenterMm.x), toY(item.worldCenterMm.z));
  ctx.rotate(-item.rotationRad);
  ctx.fillStyle = palette.furnFill;
  ctx.strokeStyle = isDevice ? palette.deviceStroke : palette.furnStroke;
  ctx.lineWidth = isDevice ? 2.4 : 1.8;

  if (id.includes('round') || id === 'plant_potted' || id === 'potted_plant' || id === 'courtyard_tree' || id === 'bar_stool' || id === 'floor_lamp') {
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
    ctx.beginPath();
    ctx.roundRect(-wPx * 0.5, -dPx * 0.5, wPx, dPx, Math.min(wPx, dPx) * 0.46);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(0, 0, wPx * 0.38, dPx * 0.34, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (id.startsWith('staircase_')) {
    ctx.fillRect(-wPx * 0.5, -dPx * 0.5, wPx, dPx);
    ctx.strokeRect(-wPx * 0.5, -dPx * 0.5, wPx, dPx);
    for (let i = 1; i < 8; i++) {
      const y = -dPx * 0.5 + (dPx / 8) * i;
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

function createWarmRevealLineTexture(): THREE.CanvasTexture | null {
  const created = createCanvas2D(64, 128);
  if (!created) return null;
  const { canvas, ctx } = created;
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

const RAW_HERO_SHEET_FRAG = `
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
void main(){
  if(uHasPhoto<0.5) discard;
  vec4 rawTex=texture2D(uPhotoMap,vUv*uPhotoRepeat+uPhotoOffset);
  float mask=uHasMask>0.5?texture2D(uMaskMap,vUv).a:1.0;
  if(mask<0.008) discard;
  float diag=vUv.x*0.42+(1.0-vUv.y)*0.58;
  float edge=mix(-0.50,1.50,uDissolve);
  float keepRaw=smoothstep(edge-0.48,edge+0.48,diag);
  float lum=dot(rawTex.rgb,vec3(0.299,0.587,0.114));
  float sat=max(max(rawTex.r,rawTex.g),rawTex.b)-min(min(rawTex.r,rawTex.g),rawTex.b);
  vec3 mapped=mix(uInkColor,uPaperColor,smoothstep(0.16,0.87,lum));
  float botanicalKeep=smoothstep(0.055,0.16,sat)*(1.0-smoothstep(0.72,0.86,lum))*0.58;
  float alpha=mask*keepRaw*uOpacity;
  if(alpha<0.004) discard;
  gl_FragColor=vec4(mix(mapped,rawTex.rgb,botanicalKeep),alpha);
  #include <colorspace_fragment>
}`;

const NORM_SHEET_FRAG = `
uniform sampler2D uMap;
uniform float uOpacity;
uniform float uDissolve;
uniform vec3 uMistColor;
uniform float uMistStrength;
varying vec2 vUv;
void main(){
  vec4 texel=texture2D(uMap,vUv);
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
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => (trackedGeos.push(g), g);
  const trackMat = <T extends THREE.Material>(m: T): T => (trackedMats.push(m), m);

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

  let disposed = false;
  let lightPlanTex = paperStyle === 'apple' ? null : createArchitecturalPlanTexture(compiled, false, marginMm, paperStyle, maxAnisotropy);
  if (lightPlanTex) trackedTexs.push(lightPlanTex);
  let darkPlanTex = createArchitecturalPlanTexture(compiled, true, marginMm, paperStyle, maxAnisotropy);
  if (darkPlanTex) trackedTexs.push(darkPlanTex);

  const ensurePlanTex = (isDark: boolean): THREE.CanvasTexture | null => {
    if (isDark) {
      if (!darkPlanTex && !disposed) {
        darkPlanTex = createArchitecturalPlanTexture(compiled, true, marginMm, paperStyle, maxAnisotropy);
        if (darkPlanTex) trackedTexs.push(darkPlanTex);
      }
      return darkPlanTex;
    }
    if (!lightPlanTex && !disposed) {
      lightPlanTex = createArchitecturalPlanTexture(compiled, false, marginMm, paperStyle, maxAnisotropy);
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

  const rawHeroSheetUniforms = {
    uPhotoMap: { value: (lightPlanTex ?? darkPlanTex) as THREE.Texture | null },
    uMaskMap: { value: null as THREE.CanvasTexture | null },
    uHasPhoto: { value: 0 },
    uHasMask: { value: 0 },
    uPhotoRepeat: { value: new THREE.Vector2(photoUvRepeat[0], photoUvRepeat[1]) },
    uPhotoOffset: { value: new THREE.Vector2(photoUvOffset[0], photoUvOffset[1]) },
    uPaperColor: { value: new THREE.Color(0xf5f5f7) },
    uInkColor: { value: new THREE.Color(0x28282c) },
    uOpacity: { value: 0 },
    uDissolve: { value: 0 },
  };
  const rawHeroSheetMat = trackMat(
    new THREE.ShaderMaterial({
      uniforms: rawHeroSheetUniforms, transparent: true, depthWrite: false, toneMapped: false,
      polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5,
      vertexShader: PLAN_UV_VERT, fragmentShader: RAW_HERO_SHEET_FRAG,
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
      rawHeroSheetUniforms.uPhotoMap.value = loadedTex;
      rawHeroSheetUniforms.uHasPhoto.value = 1;
      onPhotoLoaded?.();
    });
  }

  const sheetMesh = new THREE.Mesh(makeFlatPlane(sheetW, sheetD), paperStyle === 'apple' ? rawHeroSheetMat : sheetMat);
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
      color: 0xf59e42, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    })
  );
  const revealMesh = new THREE.Mesh(makeFlatPlane(sheetW * 0.96, revealTrailDepth), revealMat);
  revealMesh.position.set(cxM, 0.04, czM);
  revealMesh.renderOrder = 10;
  revealMesh.raycast = NO_RAYCAST;
  root.add(revealMesh);

  const inkMat = trackMat(new THREE.LineBasicMaterial({ color: 0xebe4d8, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }));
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
  const planTarget = new THREE.Vector3(cxM - spanM * 0.155, 0.0, czM + spanM * 0.005);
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

  const syncThemePalette = (theme: StudioTheme) => {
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
    inkMat.color.setHex(isDark ? 0xa4adbc : 0x1e2228);
    revealMat.color.setHex(isDark ? 0xf59e42 : 0xd95b16);
    if (desiredTex && normSheetUniforms.uMap.value !== desiredTex) normSheetUniforms.uMap.value = desiredTex;
    normSheetUniforms.uMistColor.value.setHex(isDark ? 0x12151b : 0xf5f5f7);
    rawHeroSheetUniforms.uPaperColor.value.setHex(isDark ? 0x0a0a0c : 0xf5f5f7);
    rawHeroSheetUniforms.uInkColor.value.setHex(isDark ? 0x9aa3b2 : 0x28282c);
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
    rawHeroSheetUniforms.uOpacity.value = isApple ? 0 : 1;
    rawHeroSheetUniforms.uDissolve.value = isApple ? 1 : 0;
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
    sheetMat.opacity = rawHeroSheetUniforms.uOpacity.value = normSheetUniforms.uOpacity.value = revealMat.opacity = inkMat.opacity = 0;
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

      laserScanline.update(wallPhase + 0.37 * smoothstep(0.48, 1, p), theme, elapsedSec);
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
    const basePlanY = spanM * 3.15;
    const portraitFitY = (spanM * 1.18) / (2 * Math.tan(THREE.MathUtils.degToRad(planFov * 0.5)) * aspect);
    heroPlanTargetVec.set(normCxM, 0, normCzM + (isPortrait ? spanM * 0.05 : 0));
    heroPlanPosVec.set(heroPlanTargetVec.x, isPortrait ? Math.max(basePlanY, portraitFitY) : basePlanY, heroPlanTargetVec.z + spanM * 0.04);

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
      rawHeroSheetUniforms.uDissolve.value = 1;
      rawHeroSheetUniforms.uOpacity.value = 0;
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

    const inkEnv = easeInOutSine(clamp((p - 0.18) / 0.05, 0, 1)) * (1 - easeInOutSine(clamp((p - 0.34) / 0.07, 0, 1)));
    inkLines.visible = inkEnv > 0.01;
    inkLines.scale.set(1, Math.max(0.001, easeInOutQuart(clamp((p - 0.18) / 0.16, 0, 1))), 1);
    inkMat.opacity = inkEnv * (isDark ? 0.52 : 0.58);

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
