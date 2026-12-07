import * as THREE from 'three';
import { mm } from '../core/geometryUtils';
import { getOpeningDimensions, getWallGeometry } from '../core/placementSolver';
import { classifyAssetMaterialGroup, type BuiltThreeFloorPlan } from '../core/sceneCompiler';
import type { CompiledFloorPlan, ResolvedItem, StudioTheme } from '../core/types';

export type ViewDimensionMode = '2d' | '3d';

export type BlueprintMorphStageId =
  | 'plan_2d'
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
  dispose: () => void;
}

interface ItemMorphEntry {
  itemId: string;
  baseY: number;
  /** 按建筑装配顺序分段：0=定制柜体/洁具, 1=软装家具, 2=智能设备/灯具/机电 */
  tier: 0 | 1 | 2;
  /** 沿户型纵深的柔和空间错峰序位 (0..1) */
  wavePos: number;
}

const DEFAULT_ENTER_DURATION_SEC = 1.95;
const DEFAULT_EXIT_DURATION_SEC = 1.38;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / Math.max(1e-5, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function easeInOutCubic(t: number): number {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function easeOutCubic(t: number): number {
  const u = 1 - clamp(t, 0, 1);
  return 1 - u * u * u;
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

function tweenCameraSpherical(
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
  marginMm: number
): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  const texSize = 2048;
  canvas.width = texSize;
  canvas.height = texSize;
  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext('2d');
  } catch {
    return null;
  }
  if (!ctx) return null;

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

  // Casa Serra 建筑制图配色（告别廉价荧光赛博蓝，呈现博物馆级建筑图纸质感）
  const palette = isDarkTheme
    ? {
        paper: '#121419',
        paperCenter: '#181b22',
        paperGrain: 'rgba(255, 250, 240, 0.024)',
        gridMinor: 'rgba(232, 224, 210, 0.036)',
        gridMajor: 'rgba(232, 224, 210, 0.08)',
        axisLine: 'rgba(220, 212, 198, 0.22)',
        axisBubbleFill: '#1a1e26',
        axisBubbleStroke: 'rgba(235, 226, 212, 0.56)',
        axisBubbleText: '#ece6db',
        roomFill: 'rgba(244, 238, 228, 0.045)',
        roomWetFill: 'rgba(216, 226, 236, 0.085)',
        roomTileLine: 'rgba(232, 224, 210, 0.055)',
        wallPoche: '#d8d3c8',
        wallPocheInner: '#a7a196',
        wallStroke: '#f4efe6',
        wallHalfStroke: '#c9c2b5',
        windowClear: '#161920',
        windowStroke: '#e8e2d7',
        doorArc: 'rgba(234, 152, 74, 0.72)',
        doorLeaf: '#f2b166',
        furnFill: 'rgba(240, 234, 222, 0.065)',
        furnStroke: 'rgba(232, 225, 214, 0.56)',
        deviceStroke: 'rgba(234, 152, 74, 0.78)',
        dimLine: 'rgba(226, 218, 206, 0.48)',
        dimText: '#e4ddd0',
        roomTitle: '#f7f3eb',
        roomArea: 'rgba(228, 220, 206, 0.72)',
        accent: '#e88b3c',
        border: 'rgba(232, 224, 210, 0.26)',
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

  // 1. 建筑手工棉纸底色 + 微妙纸张肌理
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

  // 5. 结构轴线与圆圈轴号气泡（A, B, C, D / 1, 2, 3, 4 —— Casa Serra 建筑施工图灵魂细节）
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

  // 10. 建筑标准 45° 斜杠尺寸标注链（总宽 + 轴间分段尺寸）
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
  ctx.fillText(`${(boundsMm.width / 1000).toFixed(2)} m  (${Math.round(boundsMm.width)})`, (bx0 + bx1) * 0.5, dimTopY - 22);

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
  ctx.fillText(`${(boundsMm.depth / 1000).toFixed(2)} m  (${Math.round(boundsMm.depth)})`, 0, 0);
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

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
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
  compiled: CompiledFloorPlan
): BlueprintMorphController {
  const root = new THREE.Group();
  root.name = 'fx_blueprint_morph';
  root.visible = false;

  const trackedGeos: THREE.BufferGeometry[] = [];
  const trackedMats: THREE.Material[] = [];
  const trackedTexs: THREE.Texture[] = [];

  const { boundsMm } = compiled;
  const marginMm = 1480;
  const backdrop2d = compiled.spec.meta.backdrop2d;

  let sheetW = mm(boundsMm.width + marginMm * 2);
  let sheetD = mm(boundsMm.depth + marginMm * 2);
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
      const minXMm = wbMm.minX + (cropL - wbPx.west) / pxPerMmX;
      const maxXMm = wbMm.minX + (cropR - wbPx.west) / pxPerMmX;
      const minYMm = wbMm.minY + (cropT - wbPx.north) / pxPerMmY;
      const maxYMm = wbMm.minY + (cropB - wbPx.north) / pxPerMmY;
      sheetW = mm(maxXMm - minXMm);
      sheetD = mm(maxYMm - minYMm);
      cxM = mm((minXMm + maxXMm) * 0.5);
      czM = mm((minYMm + maxYMm) * 0.5);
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
    }
  }

  const darkPlanTex = createArchitecturalPlanTexture(compiled, true, marginMm);
  const lightPlanTex = createArchitecturalPlanTexture(compiled, false, marginMm);
  if (darkPlanTex) trackedTexs.push(darkPlanTex);
  if (lightPlanTex) trackedTexs.push(lightPlanTex);

  let photoPlanTex: THREE.Texture | null = null;
  let disposed = false;

  // 1. 建筑平面图纸底片（带 meta.backdrop2d 时直接使用用户上传原图 1:1 像素对齐；其余户型回退程序化建筑施工图）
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

  if (backdrop2d?.imageUrl && typeof window !== 'undefined' && typeof Image !== 'undefined') {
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
    });
  }

  const sheetMesh = new THREE.Mesh(sheetGeo, sheetMat);
  sheetMesh.position.set(cxM, 0.026, czM);
  sheetMesh.renderOrder = 8;
  sheetMesh.raycast = () => {};
  root.add(sheetMesh);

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

  // 预计算家具装配顺序（0=大柜/洁具, 1=软装家具, 2=智能设备/灯具/机电）
  const minZmm = boundsMm.minY;
  const depthMm = Math.max(1000, boundsMm.depth);
  const itemEntries: ItemMorphEntry[] = compiled.resolvedItems.map((item) => {
    const matGroup = classifyAssetMaterialGroup(item.asset);
    const tier: 0 | 1 | 2 =
      matGroup === 'cabinet' || item.asset.category === 'bathroom'
        ? 0
        : matGroup === 'device' || item.asset.category === 'mep'
          ? 2
          : 1;
    return {
      itemId: item.spec.id,
      baseY: mm(item.elevationMm),
      tier,
      wavePos: clamp((item.worldCenterMm.z - minZmm) / depthMm, 0, 1),
    };
  });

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
    if (photoPlanTex) {
      if (sheetMat.map !== photoPlanTex) {
        sheetMat.map = photoPlanTex;
        sheetMat.needsUpdate = true;
      }
      // 保留用户原图完整建筑平面彩图，夜间模式微调柔和压暗护眼，日间/阴雨 100% 原色呈现
      sheetMat.color.setHex(
        isDark ? 0xdcdad4 : theme === 'sunset' ? 0xf6efe6 : 0xffffff
      );
    } else {
      const desiredTex = isDark ? darkPlanTex : lightPlanTex;
      if (desiredTex && sheetMat.map !== desiredTex) {
        sheetMat.map = desiredTex;
        sheetMat.needsUpdate = true;
      }
      sheetMat.color.setHex(0xffffff);
    }
    inkMat.color.setHex(isDark ? 0xe8dfd0 : 0x1e2228);
    revealMat.color.setHex(isDark ? 0xf59e42 : 0xd95b16);
  };

  const applyFlat2DPose = (built: BuiltThreeFloorPlan | null, isDark: boolean) => {
    if (built) {
      const floorGroup = built.architecture.group.getObjectByName('room_floors');
      if (floorGroup) floorGroup.scale.set(1, 0.001, 1);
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
    }
    root.visible = true;
    sheetMat.opacity = isDark ? 0.98 : 0.97;
    revealMesh.visible = false;
    revealMat.opacity = 0;
    inkLines.visible = false;
    inkMat.opacity = 0;
  };

  const applyFull3DPose = (built: BuiltThreeFloorPlan | null) => {
    if (built) {
      const floorGroup = built.architecture.group.getObjectByName('room_floors');
      if (floorGroup) floorGroup.scale.set(1, 1, 1);
      for (const wh of built.architecture.wallHandles) {
        wh.fullGroup.scale.set(1, 1, 1);
        wh.cutGroup.scale.set(1, 1, 1);
      }
      for (const entry of itemEntries) {
        const rec = built.itemGroups.get(entry.itemId);
        if (!rec) continue;
        rec.group.scale.set(1, 1, 1);
        rec.group.position.y = entry.baseY;
      }
    }
    root.visible = false;
    sheetMat.opacity = 0;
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

        // 家具、柜体与设备紧随墙体之后自 2D 图纸平面自然立起（按品类微幅错峰，无浮夸弹跳）
        for (const entry of itemEntries) {
          const rec = built.itemGroups.get(entry.itemId);
          if (!rec) continue;
          const tierStart = entry.tier === 0 ? 0.34 : entry.tier === 1 ? 0.42 : 0.52;
          const itemStart = tierStart + entry.wavePos * 0.08;
          const localT = clamp((p - itemStart) / 0.32, 0, 1);
          const sy = Math.max(0.0001, easeOutCubic(localT));
          const sxz = localT <= 0.001 ? 0.0001 : 0.86 + 0.14 * easeOutCubic(localT);
          rec.group.scale.set(sxz, sy, sxz);
          rec.group.position.y = entry.baseY;
        }
      }

      // 纤细暖琥珀转场扫线（Casa Serra 风格建筑材质切换边缘，克制高级）
      const revealT = clamp((p - 0.14) / 0.54, 0, 1);
      const revealEnv = smoothstep(0.12, 0.2, p) * (1 - smoothstep(0.6, 0.72, p));
      revealMesh.visible = revealEnv > 0.01;
      revealMesh.position.z =
        mm(boundsMm.minY - 120 + (boundsMm.depth + 240) * revealT) - revealTrailDepth * 0.45;
      revealMat.opacity = revealEnv * (isDark ? 0.78 : 0.52);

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

    revealMesh.visible = false;
    revealMat.opacity = 0;
    const sheetFadeIn = smoothstep(0.42, 0.86, p);
    sheetMat.opacity = sheetFadeIn * (isDark ? 0.98 : 0.97);

    lastStatus = makeStatus(p, true, '2d', 'to_2d');
    return lastStatus;
  };

  const dispose = (): void => {
    disposed = true;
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
    update,
    dispose,
  };
}
