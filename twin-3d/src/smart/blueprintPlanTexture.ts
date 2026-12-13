import * as THREE from 'three';
import { getOpeningDimensions, getWallGeometry } from '../core/placementSolver';
import { classifyAssetMaterialGroup } from '../core/sceneCompiler';
import type { CompiledFloorPlan, ResolvedItem } from '../core/types';

/**
 * 2D 建筑平面图纸程序化绘制（#553 4K 视网膜超清重绘）：
 * - 设计坐标系固定为长边 2048 逻辑像素，按设备能力 1×（2048）或 2×（4096）超采样落盘，线宽与字号随之等比锐化；
 * - 画布长宽比严格等于图纸世界尺寸比（均匀 px/mm），文字与门扇弧线不再被非等比拉伸；
 * - 暗夜「黑曜石」与日间「暖瓷白」双主题：双线承重墙剖面 + 外墙斜线剖切、精绘门窗与家具符号、可读房间排版、极简尺寸链/比例尺/指北针。
 */

export const PLAN_DESIGN_LONG_SIDE = 2048;
export type PlanTextureSize = 2048 | 4096;
export type PlanPaperStyle = 'warm' | 'apple';

/** 首页 Hero（apple 极简图纸）四周留白：只保留尺寸链与比例尺所需呼吸位 */
export const APPLE_PLAN_MARGIN_MM = 780;
/** 独立视图（warm 图纸）四周留白：容纳轴号气泡、图框与图签 */
export const WARM_PLAN_MARGIN_MM = 1480;
/** 图纸采样负 LOD 偏移：4K 超采样纹理在高倍缩小时仍取更清晰的 mip 层（与各向异性过滤配合） */
export const PLAN_TEXTURE_LOD_BIAS = -0.6;

export function resolvePlanMarginMm(paperStyle: PlanPaperStyle): number {
  return paperStyle === 'apple' ? APPLE_PLAN_MARGIN_MM : WARM_PLAN_MARGIN_MM;
}

export interface PlanTextureEnv {
  innerWidth?: number;
  coarsePointer?: boolean;
  deviceMemoryGb?: number;
  maxTextureSize?: number;
}

/** 按设备能力选择图纸超采样尺寸：桌面 4096，窄屏/触屏/低内存/小纹理上限 2048 */
export function resolvePlanTextureSize(env?: PlanTextureEnv): PlanTextureSize {
  const probe: PlanTextureEnv = env ?? readPlanTextureEnv();
  if (probe.maxTextureSize !== undefined && probe.maxTextureSize < 4096) return 2048;
  if (probe.innerWidth !== undefined && probe.innerWidth <= 900) return 2048;
  if (probe.coarsePointer) return 2048;
  if (probe.deviceMemoryGb !== undefined && probe.deviceMemoryGb < 4) return 2048;
  return 4096;
}

function readPlanTextureEnv(): PlanTextureEnv {
  if (typeof window === 'undefined') return {};
  const nav = window.navigator as Navigator & { deviceMemory?: number };
  let coarsePointer = false;
  try {
    coarsePointer = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse) and (hover: none)').matches;
  } catch {
    coarsePointer = false;
  }
  return {
    innerWidth: window.innerWidth,
    coarsePointer,
    ...(typeof nav?.deviceMemory === 'number' ? { deviceMemoryGb: nav.deviceMemory } : {}),
  };
}

export interface PlanCanvasLayout {
  /** 物理像素（纹理尺寸） */
  pxW: number;
  pxH: number;
  /** 设计逻辑像素（长边恒为 2048） */
  logicalW: number;
  logicalH: number;
  /** 逻辑像素 → 物理像素的超采样倍率 */
  supersample: number;
  /** 均匀 逻辑 px / mm */
  pxPerMm: number;
}

/** 计算与图纸世界尺寸等比的画布布局（长边 = textureSize，均匀 px/mm） */
export function computePlanCanvasLayout(worldWmm: number, worldHmm: number, textureSize: PlanTextureSize): PlanCanvasLayout {
  const w = Math.max(1000, worldWmm);
  const h = Math.max(1000, worldHmm);
  const longMm = Math.max(w, h);
  const pxPerMm = PLAN_DESIGN_LONG_SIDE / longMm;
  const supersample = textureSize / PLAN_DESIGN_LONG_SIDE;
  return {
    pxW: Math.max(256, Math.round((textureSize * w) / longMm)),
    pxH: Math.max(256, Math.round((textureSize * h) / longMm)),
    logicalW: w * pxPerMm,
    logicalH: h * pxPerMm,
    supersample,
    pxPerMm,
  };
}

export interface PlanPalette {
  paper: string; paperCenter: string; paperGrain: string;
  gridMinor: string; gridMajor: string; axisLine: string;
  axisBubbleFill: string; axisBubbleStroke: string; axisBubbleText: string;
  roomFill: string; roomWetFill: string; roomTileLine: string;
  wallPoche: string; wallPocheInner: string; wallHatch: string; wallStroke: string; wallHalfStroke: string;
  windowClear: string; windowStroke: string; glassLine: string; doorArc: string; doorLeaf: string;
  furnFill: string; furnStroke: string; furnDetail: string; rugStroke: string; deviceStroke: string;
  dimLine: string; dimText: string; roomTitle: string; roomArea: string; labelHalo: string; accent: string; border: string;
}

export const PLAN_PALETTES: Record<'dark' | 'apple' | 'warm', PlanPalette> = {
  // 暗夜黑曜石：深邃黑曜石底 + 暖香槟发丝线
  dark: {
    paper: '#0c0d10', paperCenter: '#121419', paperGrain: 'rgba(220, 206, 178, 0.016)',
    gridMinor: 'rgba(214, 196, 160, 0.03)', gridMajor: 'rgba(214, 196, 160, 0.065)', axisLine: 'rgba(214, 196, 160, 0.22)',
    axisBubbleFill: '#14151a', axisBubbleStroke: 'rgba(222, 202, 160, 0.5)', axisBubbleText: '#ece3cf',
    roomFill: 'rgba(15, 16, 20, 0.88)', roomWetFill: 'rgba(20, 23, 28, 0.9)', roomTileLine: 'rgba(222, 202, 160, 0.075)',
    wallPoche: '#2c2924', wallPocheInner: '#26241f', wallHatch: 'rgba(230, 208, 162, 0.36)', wallStroke: '#eadcbd', wallHalfStroke: 'rgba(234, 220, 189, 0.72)',
    windowClear: '#111216', windowStroke: '#dcc28e', glassLine: 'rgba(196, 216, 232, 0.9)', doorArc: 'rgba(220, 194, 142, 0.62)', doorLeaf: '#e4ca92',
    furnFill: 'rgba(27, 28, 33, 0.82)', furnStroke: 'rgba(232, 220, 196, 0.62)', furnDetail: 'rgba(232, 220, 196, 0.36)', rugStroke: 'rgba(232, 220, 196, 0.2)',
    deviceStroke: 'rgba(224, 196, 140, 0.88)',
    dimLine: 'rgba(222, 202, 160, 0.56)', dimText: 'rgba(240, 230, 210, 0.86)', roomTitle: '#f4ecdc', roomArea: 'rgba(224, 198, 146, 0.92)',
    labelHalo: 'rgba(15, 16, 20, 0.9)', accent: '#dcc28e', border: 'rgba(222, 202, 160, 0.24)',
  },
  // 日间暖瓷白：暖瓷白纸面 + 石墨双线 + 古铜香槟点缀
  apple: {
    paper: '#f6f3ed', paperCenter: '#fdfbf7', paperGrain: 'rgba(60, 50, 35, 0.014)',
    gridMinor: 'rgba(40, 36, 30, 0.032)', gridMajor: 'rgba(40, 36, 30, 0.07)', axisLine: 'rgba(40, 36, 30, 0.18)',
    axisBubbleFill: '#fdfbf7', axisBubbleStroke: 'rgba(40, 36, 30, 0.5)', axisBubbleText: '#1f1d1a',
    roomFill: 'rgba(253, 251, 247, 0.95)', roomWetFill: 'rgba(241, 241, 240, 0.95)', roomTileLine: 'rgba(60, 52, 40, 0.07)',
    wallPoche: '#d9d1c3', wallPocheInner: '#e6e0d5', wallHatch: 'rgba(40, 36, 30, 0.5)', wallStroke: '#1d1b18', wallHalfStroke: 'rgba(40, 36, 30, 0.7)',
    windowClear: '#fdfbf7', windowStroke: '#2b2824', glassLine: 'rgba(84, 128, 160, 0.95)', doorArc: 'rgba(146, 112, 60, 0.66)', doorLeaf: '#8e6b35',
    furnFill: 'rgba(248, 245, 239, 0.94)', furnStroke: 'rgba(40, 36, 30, 0.66)', furnDetail: 'rgba(40, 36, 30, 0.36)', rugStroke: 'rgba(40, 36, 30, 0.2)',
    deviceStroke: 'rgba(146, 112, 60, 0.9)',
    dimLine: 'rgba(40, 36, 30, 0.52)', dimText: '#38332c', roomTitle: '#1d1b18', roomArea: 'rgba(132, 102, 56, 0.95)',
    labelHalo: 'rgba(253, 251, 247, 0.92)', accent: '#a07a3c', border: 'rgba(40, 36, 30, 0.22)',
  },
  warm: {
    paper: '#ebe6dc', paperCenter: '#f4f0e8', paperGrain: 'rgba(60, 50, 35, 0.028)',
    gridMinor: 'rgba(30, 32, 36, 0.04)', gridMajor: 'rgba(30, 32, 36, 0.085)', axisLine: 'rgba(30, 32, 36, 0.2)',
    axisBubbleFill: '#f4f0e8', axisBubbleStroke: 'rgba(30, 32, 36, 0.58)', axisBubbleText: '#1c1f24',
    roomFill: 'rgba(255, 253, 249, 0.62)', roomWetFill: 'rgba(220, 224, 228, 0.5)', roomTileLine: 'rgba(30, 32, 36, 0.065)',
    wallPoche: '#cfc6b6', wallPocheInner: '#ddd5c7', wallHatch: 'rgba(28, 31, 36, 0.5)', wallStroke: '#14171c', wallHalfStroke: '#4b515c',
    windowClear: '#f4f0e8', windowStroke: '#1c1f24', glassLine: 'rgba(70, 112, 150, 0.9)', doorArc: 'rgba(194, 89, 26, 0.64)', doorLeaf: '#b85016',
    furnFill: 'rgba(255, 255, 255, 0.55)', furnStroke: 'rgba(28, 31, 36, 0.68)', furnDetail: 'rgba(28, 31, 36, 0.38)', rugStroke: 'rgba(28, 31, 36, 0.22)',
    deviceStroke: 'rgba(184, 80, 22, 0.75)',
    dimLine: 'rgba(28, 31, 36, 0.48)', dimText: '#1e2228', roomTitle: '#14171c', roomArea: 'rgba(36, 40, 48, 0.72)',
    labelHalo: 'rgba(244, 240, 232, 0.9)', accent: '#d95b16', border: 'rgba(28, 31, 36, 0.32)',
  },
};

/** 逻辑像素线宽 / 字号（长边 2048 设计坐标；4096 超采样时物理像素自动 ×2） */
const W = {
  wallExterior: 3.4, wallInterior: 2.5, jamb: 2.2, hatch: 1.05, hatchGap: 9,
  furn: 1.9, furnDetail: 1.25, rug: 1.2, device: 2.4,
  doorLeaf: 2.6, doorArc: 1.6, windowFace: 1.5, glass: 1.7,
  dim: 1.5, dimTick: 1.9,
};
const FONT_TITLE = '600 {px}px "HarmonyOS Sans SC", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif';
const FONT_MONO = '500 {px}px "SF Mono", "JetBrains Mono", Menlo, Consolas, monospace';
const font = (tpl: string, px: number) => tpl.replace('{px}', px.toFixed(1));

export function createCanvas2D(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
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

function setLetterSpacing(ctx: CanvasRenderingContext2D, px: number): void {
  const c = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
  if ('letterSpacing' in c) c.letterSpacing = `${px}px`;
}

export interface ArchitecturalPlanTextureOptions {
  isDarkTheme: boolean;
  marginMm: number;
  paperStyle?: PlanPaperStyle;
  maxAnisotropy?: number;
  textureSize?: PlanTextureSize;
}

/** 程序化绘制 4K（桌面 4096 / 移动 2048）建筑画册级 2D 平面图纸 */
export function createArchitecturalPlanTexture(
  compiled: CompiledFloorPlan,
  opts: ArchitecturalPlanTextureOptions
): THREE.CanvasTexture | null {
  const { isDarkTheme, marginMm } = opts;
  const paperStyle = opts.paperStyle ?? 'warm';
  const textureSize = opts.textureSize ?? resolvePlanTextureSize();
  const { boundsMm, spec, standards, roomMetrics, resolvedItems } = compiled;
  const worldMinX = boundsMm.minX - marginMm;
  const worldMaxX = boundsMm.maxX + marginMm;
  const worldMinY = boundsMm.minY - marginMm;
  const worldMaxY = boundsMm.maxY + marginMm;
  const layout = computePlanCanvasLayout(worldMaxX - worldMinX, worldMaxY - worldMinY, textureSize);
  const created = createCanvas2D(layout.pxW, layout.pxH);
  if (!created) return null;
  const { canvas, ctx } = created;
  ctx.scale(layout.pxW / layout.logicalW, layout.pxH / layout.logicalH);
  ctx.lineJoin = 'miter';
  ctx.miterLimit = 4;

  const LW = layout.logicalW;
  const LH = layout.logicalH;
  const s = layout.pxPerMm;
  const toX = (xMm: number) => (xMm - worldMinX) * s;
  const toY = (yMm: number) => (yMm - worldMinY) * s;
  const strokeLine = (x0: number, y0: number, x1: number, y1: number) => {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  };

  const palette = PLAN_PALETTES[isDarkTheme ? 'dark' : paperStyle];
  const isAppleClean = paperStyle === 'apple';

  // 1-3. 纸面、细纹与模数网格（仅 warm 独立视图）
  if (!isAppleClean) {
    const bgGrad = ctx.createRadialGradient(LW * 0.5, LH * 0.48, Math.max(LW, LH) * 0.05, LW * 0.5, LH * 0.5, Math.max(LW, LH) * 0.72);
    bgGrad.addColorStop(0, palette.paperCenter);
    bgGrad.addColorStop(1, palette.paper);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, LW, LH);

    ctx.strokeStyle = palette.paperGrain;
    ctx.lineWidth = 1;
    for (let y = 8; y < LH; y += 14) strokeLine(0, y, LW, y);

    const stepMinor = 500;
    for (let gx = Math.floor(worldMinX / stepMinor) * stepMinor; gx <= worldMaxX; gx += stepMinor) {
      ctx.strokeStyle = gx % 1000 === 0 ? palette.gridMajor : palette.gridMinor;
      strokeLine(toX(gx), 0, toX(gx), LH);
    }
    for (let gy = Math.floor(worldMinY / stepMinor) * stepMinor; gy <= worldMaxY; gy += stepMinor) {
      ctx.strokeStyle = gy % 1000 === 0 ? palette.gridMajor : palette.gridMinor;
      strokeLine(0, toY(gy), LW, toY(gy));
    }

    ctx.strokeStyle = palette.border;
    ctx.lineWidth = 2;
    ctx.strokeRect(36, 36, LW - 72, LH - 72);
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
    if (room.isWetArea || room.type === 'kitchen') {
      ctx.clip();
      const tileStep = room.isWetArea ? 300 : 600;
      ctx.strokeStyle = palette.roomTileLine;
      ctx.lineWidth = 1;
      for (let tx = Math.floor(boundsMm.minX / tileStep) * tileStep; tx <= boundsMm.maxX; tx += tileStep) strokeLine(toX(tx), 0, toX(tx), LH);
      for (let ty = Math.floor(boundsMm.minY / tileStep) * tileStep; ty <= boundsMm.maxY; ty += tileStep) strokeLine(0, toY(ty), LW, toY(ty));
    }
    ctx.restore();
  }

  // 结构轴线收集（warm 轴号气泡 / apple 极简尺寸链共用）
  const collectAxes = (coords: number[], minGap: number, limit: number): number[] => {
    const out: number[] = [];
    for (const v of [...coords].sort((a, b) => a - b)) {
      if (out.length === 0 || v - out[out.length - 1] >= minGap) out.push(v);
    }
    return out.slice(0, limit);
  };
  const vWallXs: number[] = [];
  const hWallYs: number[] = [];
  for (const w of spec.walls) {
    if (Math.abs(w.start[0] - w.end[0]) < 80 && Math.abs(w.start[1] - w.end[1]) > 1400) vWallXs.push((w.start[0] + w.end[0]) * 0.5);
    if (Math.abs(w.start[1] - w.end[1]) < 80 && Math.abs(w.start[0] - w.end[0]) > 1400) hWallYs.push((w.start[1] + w.end[1]) * 0.5);
  }

  // 5. 结构轴线与圆圈轴号气泡（warm）
  if (!isAppleClean) {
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
    ctx.font = font(FONT_MONO, 20);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    collectAxes(vWallXs, 1800, 6).forEach((ax, idx) => {
      const xPx = toX(ax);
      drawAxisBubble(xPx, axisTopY, xPx, axisTopY + bubbleR, xPx, toY(boundsMm.maxY + 260), String.fromCharCode(65 + idx));
    });
    collectAxes(hWallYs, 1800, 6).forEach((ay, idx) => {
      const yPx = toY(ay);
      drawAxisBubble(axisLeftX, yPx, axisLeftX + bubbleR, yPx, toX(boundsMm.maxX + 260), yPx, String(idx + 1));
    });
    ctx.restore();
  }

  // 6. 全屋 2D 家具/柜体/设备精细建筑图例（地毯 → 落地家具 → 吊挂/墙装虚线）
  const footprintItems = resolvedItems.filter(
    (item) => item.asset.mountType !== 'ceiling' && (item.asset.category !== 'mep' || item.asset.id === 'ac_wall_indoor')
  );
  const layerOf = (item: ResolvedItem) => (isRugAsset(item.asset.id) ? 0 : isOverheadItem(item) ? 2 : 1);
  for (const layer of [0, 1, 2]) {
    for (const item of footprintItems) {
      if (layerOf(item) === layer) drawArchitecturalItemFootprint(ctx, item, toX, toY, s, s, palette);
    }
  }

  // 7. 双线承重墙剖面：外描边（2× 线宽）→ 实心 Poché 覆盖内侧接缝 → 外墙 45° 剖切斜线
  const wallMap = new Map(spec.walls.map((w) => [w.id, w]));
  const wallQuad = (wall: (typeof spec.walls)[number], extra = 0) => {
    const geo = getWallGeometry(wall, standards);
    const halfT = geo.thickness * 0.5 + extra;
    const [nx, ny] = geo.normalRight;
    return [
      [toX(wall.start[0] - nx * halfT), toY(wall.start[1] - ny * halfT)],
      [toX(wall.end[0] - nx * halfT), toY(wall.end[1] - ny * halfT)],
      [toX(wall.end[0] + nx * halfT), toY(wall.end[1] + ny * halfT)],
      [toX(wall.start[0] + nx * halfT), toY(wall.start[1] + ny * halfT)],
    ] as const;
  };
  const traceQuads = (walls: typeof spec.walls) => {
    ctx.beginPath();
    for (const wall of walls) {
      const q = wallQuad(wall);
      ctx.moveTo(q[0][0], q[0][1]);
      for (let i = 1; i < 4; i++) ctx.lineTo(q[i][0], q[i][1]);
      ctx.closePath();
    }
  };
  const solidWalls = spec.walls.filter((w) => w.type !== 'half');
  const exteriorWalls = solidWalls.filter((w) => w.type === 'exterior');
  const interiorWalls = solidWalls.filter((w) => w.type !== 'exterior');
  const halfWalls = spec.walls.filter((w) => w.type === 'half');

  ctx.save();
  ctx.strokeStyle = palette.wallStroke;
  ctx.lineJoin = 'miter';
  traceQuads(interiorWalls);
  ctx.lineWidth = W.wallInterior * 2;
  ctx.stroke();
  traceQuads(exteriorWalls);
  ctx.lineWidth = W.wallExterior * 2;
  ctx.stroke();
  traceQuads(interiorWalls);
  ctx.fillStyle = palette.wallPocheInner;
  ctx.fill();
  traceQuads(exteriorWalls);
  ctx.fillStyle = palette.wallPoche;
  ctx.fill();
  // 外墙剖切斜线
  ctx.clip();
  ctx.strokeStyle = palette.wallHatch;
  ctx.lineWidth = W.hatch;
  ctx.beginPath();
  for (let k = -LH; k < LW; k += W.hatchGap) {
    ctx.moveTo(k, LH);
    ctx.lineTo(k + LH, 0);
  }
  ctx.stroke();
  ctx.restore();

  for (const wall of halfWalls) {
    const q = wallQuad(wall);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(q[0][0], q[0][1]);
    for (let i = 1; i < 4; i++) ctx.lineTo(q[i][0], q[i][1]);
    ctx.closePath();
    ctx.fillStyle = palette.furnFill;
    ctx.fill();
    ctx.strokeStyle = palette.wallHalfStroke;
    ctx.lineWidth = W.furn;
    ctx.setLineDash([10, 6]);
    ctx.stroke();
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
    const isExterior = wall.type === 'exterior';
    const clearHalf = halfT + (isExterior ? W.wallExterior : W.wallInterior) / s + 2;

    // 洞口清空（含外描边）
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(toX(pStartX - nx * clearHalf), toY(pStartY - ny * clearHalf));
    ctx.lineTo(toX(pEndX - nx * clearHalf), toY(pEndY - ny * clearHalf));
    ctx.lineTo(toX(pEndX + nx * clearHalf), toY(pEndY + ny * clearHalf));
    ctx.lineTo(toX(pStartX + nx * clearHalf), toY(pStartY + ny * clearHalf));
    ctx.closePath();
    ctx.fillStyle = palette.windowClear;
    ctx.fill();
    // 洞口两侧门窗樘（Jamb）
    ctx.strokeStyle = palette.wallStroke;
    ctx.lineWidth = isExterior ? W.wallExterior : W.jamb;
    ctx.lineCap = 'square';
    for (const [ex, ey] of [[pStartX, pStartY], [pEndX, pEndY]]) {
      strokeLine(toX(ex - nx * halfT), toY(ey - ny * halfT), toX(ex + nx * halfT), toY(ey + ny * halfT));
    }
    ctx.restore();

    const along = (frac: number, side: number) => [
      toX(pStartX + (pEndX - pStartX) * frac + nx * halfT * side),
      toY(pStartY + (pEndY - pStartY) * frac + ny * halfT * side),
    ] as const;

    if (opening.type === 'standard_window' || opening.type === 'bay_window' || opening.type === 'floor_window') {
      ctx.save();
      ctx.lineCap = 'butt';
      // 内外墙面窗框线
      ctx.strokeStyle = palette.windowStroke;
      ctx.lineWidth = W.windowFace;
      for (const side of [-1, 1]) {
        const [x0, y0] = along(0, side);
        const [x1, y1] = along(1, side);
        strokeLine(x0, y0, x1, y1);
      }
      // 中部双层玻璃
      ctx.strokeStyle = palette.glassLine;
      ctx.lineWidth = W.glass;
      for (const side of [-0.2, 0.2]) {
        const [x0, y0] = along(0, side);
        const [x1, y1] = along(1, side);
        strokeLine(x0, y0, x1, y1);
      }
      if (opening.type === 'floor_window') {
        ctx.strokeStyle = palette.windowStroke;
        ctx.lineWidth = W.furnDetail;
        for (const frac of [1 / 3, 2 / 3]) {
          const [x0, y0] = along(frac, -0.2);
          const [x1, y1] = along(frac, 0.2);
          strokeLine(x0, y0, x1, y1);
        }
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
      const rPx = dim.width * s;
      const aClosed = Math.atan2(toY(hingeY + geo.ty * dirT * dim.width) - hy, toX(hingeX + geo.tx * dirT * dim.width) - hx);
      const aOpen = Math.atan2(toY(openTipY) - hy, toX(openTipX) - hx);
      let delta = aOpen - aClosed;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;

      ctx.save();
      // 优雅开启弧线（实线发丝）
      ctx.strokeStyle = palette.doorArc;
      ctx.lineWidth = W.doorArc;
      ctx.beginPath();
      ctx.arc(hx, hy, rPx, aClosed, aOpen, delta < 0);
      ctx.stroke();
      // 门扇：40mm 厚实体门板
      const leafT = Math.max(2.4, 40 * s);
      ctx.translate(hx, hy);
      ctx.rotate(aOpen);
      ctx.fillStyle = palette.doorLeaf;
      ctx.fillRect(0, -leafT * 0.5, rPx, leafT);
      ctx.strokeStyle = palette.doorLeaf;
      ctx.lineWidth = 0.8;
      ctx.strokeRect(0, -leafT * 0.5, rPx, leafT);
      ctx.restore();
    } else if (opening.type === 'sliding_door') {
      ctx.save();
      ctx.strokeStyle = palette.windowStroke;
      ctx.fillStyle = palette.furnFill;
      ctx.lineWidth = W.windowFace;
      for (const [f0, f1, side] of [[0, 0.56, -0.28], [0.44, 1, 0.28]] as const) {
        const [ax, ay] = along(f0, side - 0.16);
        const [bx, by] = along(f1, side - 0.16);
        const [cx, cy] = along(f1, side + 0.16);
        const [dx, dy] = along(f0, side + 0.16);
        ctx.beginPath();
        ctx.moveTo(ax, ay);
        ctx.lineTo(bx, by);
        ctx.lineTo(cx, cy);
        ctx.lineTo(dx, dy);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    } else {
      ctx.save();
      ctx.strokeStyle = palette.windowStroke;
      ctx.lineWidth = W.furnDetail;
      ctx.setLineDash([9, 6]);
      const [x0, y0] = along(0, 0);
      const [x1, y1] = along(1, 0);
      strokeLine(x0, y0, x1, y1);
      ctx.restore();
    }
  }

  // 9. 房间名与面积（自适应字号 + 纸色描边光晕，压在家具线上依然清晰可读）
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  for (const rm of roomMetrics) {
    const room = roomSpecMap.get(rm.id);
    if (!room) continue;
    let minX = Infinity;
    let maxX = -Infinity;
    for (const [px] of room.polygon) {
      minX = Math.min(minX, px);
      maxX = Math.max(maxX, px);
    }
    const roomWpx = Number.isFinite(minX) ? (maxX - minX) * s : 400;
    const rx = toX(rm.centroidMm[0]);
    const ry = toY(rm.centroidMm[1]);
    let titlePx = 40;
    setLetterSpacing(ctx, 2);
    ctx.font = font(FONT_TITLE, titlePx);
    const titleW = ctx.measureText(rm.name).width;
    if (titleW > roomWpx * 0.82) titlePx = Math.max(22, (titlePx * roomWpx * 0.82) / titleW);
    const areaPx = Math.max(18, Math.min(27, titlePx * 0.68));
    const gap = titlePx * 0.5;
    ctx.font = font(FONT_TITLE, titlePx);
    ctx.strokeStyle = palette.labelHalo;
    ctx.lineWidth = titlePx * 0.22;
    ctx.strokeText(rm.name, rx, ry - gap * 0.62);
    ctx.fillStyle = palette.roomTitle;
    ctx.fillText(rm.name, rx, ry - gap * 0.62);
    setLetterSpacing(ctx, 0.6);
    ctx.font = font(FONT_MONO, areaPx);
    const areaLabel = `${rm.areaSqm.toFixed(1)} m²`;
    ctx.lineWidth = areaPx * 0.24;
    ctx.strokeText(areaLabel, rx, ry + gap + areaPx * 0.32);
    ctx.fillStyle = palette.roomArea;
    ctx.fillText(areaLabel, rx, ry + gap + areaPx * 0.32);
  }
  setLetterSpacing(ctx, 0);
  ctx.restore();

  if (isAppleClean) {
    drawMinimalAnnotations(ctx, { boundsMm, toX, toY, s, palette, vWallXs: collectAxes(vWallXs, 900, 9), hWallYs: collectAxes(hWallYs, 900, 9) });
  } else {
    drawWarmSheetAnnotations(ctx, { boundsMm, toX, toY, s, palette, LW, LH });
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = Math.max(1, Math.min(16, opts.maxAnisotropy ?? 16));
  tex.userData = { planTextureSize: textureSize, planLayout: layout };
  tex.needsUpdate = true;
  return tex;
}

interface AnnotationCtx {
  boundsMm: CompiledFloorPlan['boundsMm'];
  toX: (mmVal: number) => number;
  toY: (mmVal: number) => number;
  s: number;
  palette: PlanPalette;
}

/** apple 极简图纸：细尺寸链（轴线分段）+ 比例标尺 + 指北针 */
function drawMinimalAnnotations(
  ctx: CanvasRenderingContext2D,
  a: AnnotationCtx & { vWallXs: number[]; hWallYs: number[] }
): void {
  const { boundsMm, toX, toY, s, palette } = a;
  const tick = (x: number, y: number) => {
    ctx.beginPath();
    ctx.moveTo(x - 5, y + 5);
    ctx.lineTo(x + 5, y - 5);
    ctx.stroke();
  };
  const chainStops = (axes: number[], lo: number, hi: number) => {
    const stops = [lo, ...axes.filter((v) => v > lo + 600 && v < hi - 600), hi];
    return stops.filter((v, i) => i === 0 || v - stops[i - 1] >= 600);
  };
  const dimFont = 21;

  ctx.save();
  ctx.strokeStyle = palette.dimLine;
  ctx.fillStyle = palette.dimText;
  ctx.lineCap = 'butt';
  ctx.font = font(FONT_MONO, dimFont);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  setLetterSpacing(ctx, 0.4);

  // 顶部尺寸链
  const topY = toY(boundsMm.minY - 330);
  const xs = chainStops(a.vWallXs, boundsMm.minX, boundsMm.maxX);
  ctx.lineWidth = W.dim;
  ctx.beginPath();
  ctx.moveTo(toX(boundsMm.minX) - 14, topY);
  ctx.lineTo(toX(boundsMm.maxX) + 14, topY);
  ctx.stroke();
  ctx.lineWidth = W.dimTick;
  xs.forEach((x) => tick(toX(x), topY));
  ctx.lineWidth = W.dim * 0.7;
  xs.forEach((x) => {
    ctx.beginPath();
    ctx.moveTo(toX(x), topY + 9);
    ctx.lineTo(toX(x), topY + 120 * s);
    ctx.stroke();
  });
  for (let i = 1; i < xs.length; i++) {
    const segPx = (xs[i] - xs[i - 1]) * s;
    const label = String(Math.round(xs[i] - xs[i - 1]));
    if (ctx.measureText(label).width < segPx - 10) ctx.fillText(label, toX((xs[i] + xs[i - 1]) * 0.5), topY - 9);
  }

  // 左侧尺寸链
  const leftX = toX(boundsMm.minX - 330);
  const ys = chainStops(a.hWallYs, boundsMm.minY, boundsMm.maxY);
  ctx.lineWidth = W.dim;
  ctx.beginPath();
  ctx.moveTo(leftX, toY(boundsMm.minY) - 14);
  ctx.lineTo(leftX, toY(boundsMm.maxY) + 14);
  ctx.stroke();
  ctx.lineWidth = W.dimTick;
  ys.forEach((y) => tick(leftX, toY(y)));
  ctx.lineWidth = W.dim * 0.7;
  ys.forEach((y) => {
    ctx.beginPath();
    ctx.moveTo(leftX + 9, toY(y));
    ctx.lineTo(leftX + 120 * s, toY(y));
    ctx.stroke();
  });
  for (let i = 1; i < ys.length; i++) {
    const segPx = (ys[i] - ys[i - 1]) * s;
    const label = String(Math.round(ys[i] - ys[i - 1]));
    if (ctx.measureText(label).width < segPx - 10) {
      ctx.save();
      ctx.translate(leftX - 9, toY((ys[i] + ys[i - 1]) * 0.5));
      ctx.rotate(-Math.PI / 2);
      ctx.fillText(label, 0, 0);
      ctx.restore();
    }
  }

  // 比例标尺（左下 0–1–2 m）
  const sbX = toX(boundsMm.minX);
  const sbY = toY(boundsMm.maxY + 300);
  const meterPx = 1000 * s;
  const barH = 6;
  ctx.lineWidth = 1.2;
  for (let m = 0; m < 4; m++) {
    ctx.fillStyle = m % 2 === 0 ? palette.wallStroke : 'rgba(0,0,0,0)';
    ctx.fillRect(sbX + m * meterPx * 0.5, sbY, meterPx * 0.5, barH);
  }
  ctx.strokeStyle = palette.wallStroke;
  ctx.strokeRect(sbX, sbY, meterPx * 2, barH);
  ctx.fillStyle = palette.dimText;
  ctx.textBaseline = 'top';
  ctx.font = font(FONT_MONO, 19);
  ctx.fillText('0', sbX, sbY + barH + 6);
  ctx.fillText('1', sbX + meterPx, sbY + barH + 6);
  ctx.fillText('2 m', sbX + meterPx * 2, sbY + barH + 6);

  // 指北针（右下极简针形）
  const nX = toX(boundsMm.maxX) - 18;
  const nY = toY(boundsMm.maxY + 420);
  const r = 15;
  ctx.strokeStyle = palette.dimLine;
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  ctx.arc(nX, nY, r, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = palette.accent;
  ctx.beginPath();
  ctx.moveTo(nX, nY - r - 4);
  ctx.lineTo(nX + 6, nY + 4);
  ctx.lineTo(nX, nY);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = palette.dimText;
  ctx.beginPath();
  ctx.moveTo(nX, nY - r - 4);
  ctx.lineTo(nX - 6, nY + 4);
  ctx.lineTo(nX, nY);
  ctx.closePath();
  ctx.stroke();
  ctx.fillStyle = palette.dimText;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';
  ctx.font = font(FONT_MONO, 19);
  ctx.fillText('N', nX - r - 8, nY);
  setLetterSpacing(ctx, 0);
  ctx.restore();
}

/** warm 独立视图图纸：外围尺寸、指北针、图签栏与比例尺 */
function drawWarmSheetAnnotations(
  ctx: CanvasRenderingContext2D,
  a: AnnotationCtx & { LW: number; LH: number }
): void {
  const { boundsMm, toX, toY, s, palette, LW, LH } = a;
  const strokeLine = (x0: number, y0: number, x1: number, y1: number) => {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  };
  const drawArchTick = (x: number, y: number) => strokeLine(x - 8, y + 8, x + 8, y - 8);
  ctx.save();
  ctx.strokeStyle = palette.dimLine;
  ctx.fillStyle = palette.dimText;
  ctx.lineWidth = 1.8;
  ctx.font = font(FONT_MONO, 22);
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

  const compassX = LW - 118;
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
  ctx.font = font(FONT_MONO, 20);
  ctx.fillText('N', compassX, compassY - 48);

  const tbW = 460;
  const tbH = 124;
  const tbX = LW - tbW - 60;
  const tbY = LH - tbH - 56;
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
    ctx.font = font(FONT_MONO, 13);
    ctx.fillStyle = palette.roomArea;
    ctx.fillText(k, cx, cy + 20);
    ctx.font = font(FONT_MONO, 18);
    ctx.fillStyle = accent ? palette.accent : palette.roomTitle;
    ctx.fillText(v, cx, cy + 44);
  }

  const sbX = 72;
  const sbY = LH - 84;
  const halfM = 500 * s;
  ctx.strokeStyle = palette.axisBubbleStroke;
  ctx.lineWidth = 2;
  for (let m = 0; m < 3; m++) {
    ctx.fillStyle = m % 2 === 0 ? palette.wallStroke : palette.axisBubbleFill;
    ctx.fillRect(sbX + m * halfM, sbY, halfM, 10);
    ctx.strokeRect(sbX + m * halfM, sbY, halfM, 10);
  }
  ctx.fillStyle = palette.dimText;
  ctx.font = font(FONT_MONO, 16);
  ctx.fillText('0', sbX, sbY - 14);
  ctx.fillText('1.5 m', sbX + halfM * 3 - 24, sbY - 14);
  ctx.restore();
}

function isRugAsset(id: string): boolean {
  return id.startsWith('rug') || id.endsWith('_rug');
}

function isOverheadItem(item: ResolvedItem): boolean {
  const id = item.asset.id;
  if (id.includes('wall_cabinet') || id.includes('hood') || id.includes('mirror') || id === 'ac_wall_indoor' || id === 'tv_wall') return true;
  return item.asset.mountType === 'wall' && item.elevationMm >= 900;
}

function roundRectPath(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.max(0, Math.min(r, Math.min(w, h) * 0.5)));
}

/** 精绘家具 / 柜体 / 洁具 / 设备 2D 平面符号（局部坐标：-y 为靠背/床头侧） */
export function drawArchitecturalItemFootprint(
  ctx: CanvasRenderingContext2D,
  item: ResolvedItem,
  toX: (mmVal: number) => number,
  toY: (mmVal: number) => number,
  sx: number,
  sy: number,
  palette: Pick<PlanPalette, 'furnFill' | 'furnStroke' | 'deviceStroke'> & Partial<Pick<PlanPalette, 'furnDetail' | 'rugStroke'>>
): void {
  const wPx = Math.max(5, item.size.width * sx);
  const dPx = Math.max(5, item.size.depth * sy);
  const isDevice = classifyAssetMaterialGroup(item.asset) === 'device';
  const id = item.asset.id;
  const detail = palette.furnDetail ?? palette.furnStroke;
  const hw = wPx * 0.5;
  const hd = dPx * 0.5;
  const minS = Math.min(wPx, dPx);
  const line = (x0: number, y0: number, x1: number, y1: number) => {
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();
  };
  const body = (r = Math.min(6, minS * 0.08)) => {
    roundRectPath(ctx, -hw, -hd, wPx, dPx, r);
    ctx.fill();
    ctx.stroke();
  };
  const withDetail = (fn: () => void) => {
    ctx.save();
    ctx.strokeStyle = detail;
    ctx.lineWidth = W.furnDetail;
    fn();
    ctx.restore();
  };

  ctx.save();
  ctx.translate(toX(item.worldCenterMm.x), toY(item.worldCenterMm.z));
  ctx.rotate(-item.rotationRad);
  ctx.fillStyle = palette.furnFill;
  ctx.strokeStyle = isDevice ? palette.deviceStroke : palette.furnStroke;
  ctx.lineWidth = isDevice ? W.device : W.furn;
  ctx.lineJoin = 'round';

  if (isRugAsset(id)) {
    ctx.strokeStyle = palette.rugStroke ?? detail;
    ctx.lineWidth = W.rug;
    if (id.includes('round')) {
      ctx.beginPath();
      ctx.ellipse(0, 0, hw, hd, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(0, 0, Math.max(1, hw - 14), Math.max(1, hd - 14), 0, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.strokeRect(-hw, -hd, wPx, dPx);
      ctx.strokeRect(-hw + 12, -hd + 12, Math.max(1, wPx - 24), Math.max(1, dPx - 24));
    }
  } else if (isOverheadItem(item)) {
    ctx.fillStyle = 'rgba(0,0,0,0)';
    ctx.strokeStyle = detail;
    ctx.lineWidth = W.furnDetail;
    ctx.setLineDash([8, 6]);
    ctx.strokeRect(-hw, -hd, wPx, dPx);
    if (id.includes('wall_cabinet')) line(-hw, -hd, hw, hd);
    ctx.setLineDash([]);
  } else if (id === 'plant_potted' || id === 'potted_plant' || id === 'courtyard_tree' || id.includes('planter') || id.includes('plant')) {
    ctx.beginPath();
    ctx.ellipse(0, 0, hw, hd, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    withDetail(() => {
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2 + 0.3;
        line(Math.cos(a) * hw * 0.22, Math.sin(a) * hd * 0.22, Math.cos(a) * hw * 0.8, Math.sin(a) * hd * 0.8);
      }
      ctx.beginPath();
      ctx.ellipse(0, 0, hw * 0.22, hd * 0.22, 0, 0, Math.PI * 2);
      ctx.stroke();
    });
  } else if (id === 'bathtub' || id.includes('bathtub')) {
    body(minS * 0.18);
    withDetail(() => {
      roundRectPath(ctx, -hw + minS * 0.12, -hd + minS * 0.12, wPx - minS * 0.24, dPx - minS * 0.24, minS * 0.34);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(wPx > dPx ? hw - minS * 0.3 : 0, wPx > dPx ? 0 : hd - minS * 0.3, Math.max(1.5, minS * 0.05), 0, Math.PI * 2);
      ctx.stroke();
    });
  } else if (id.startsWith('staircase_')) {
    ctx.fillRect(-hw, -hd, wPx, dPx);
    ctx.strokeRect(-hw, -hd, wPx, dPx);
    withDetail(() => {
      for (let i = 1; i < 10; i++) line(-hw, -hd + (dPx / 10) * i, hw, -hd + (dPx / 10) * i);
    });
  } else if (id.startsWith('bed_')) {
    body(Math.min(8, minS * 0.04));
    const isSingle = id === 'bed_single' || wPx < 1300 * sx;
    const pillowD = Math.min(dPx * 0.13, 300 * sy);
    const pillowY = -hd + Math.min(dPx * 0.05, 70 * sy);
    withDetail(() => {
      const pillows = isSingle ? [[-wPx * 0.36, wPx * 0.72]] : [[-wPx * 0.42, wPx * 0.38], [wPx * 0.04, wPx * 0.38]];
      for (const [px, pw] of pillows) {
        roundRectPath(ctx, px, pillowY, pw, pillowD, pillowD * 0.35);
        ctx.stroke();
      }
      // 被褥翻折线与对角折角
      const foldY = pillowY + pillowD + dPx * 0.06;
      line(-hw, foldY, hw, foldY);
      line(hw - wPx * 0.28, foldY, hw, foldY + wPx * 0.28 > hd ? hd : foldY + wPx * 0.28);
    });
  } else if (id.includes('sofa')) {
    if (id.includes('curved')) {
      const t = Math.min(dPx * 0.55, 620 * sy);
      ctx.beginPath();
      ctx.ellipse(0, hd, hw, dPx, 0, Math.PI, Math.PI * 2);
      ctx.ellipse(0, hd, Math.max(1, hw - t), Math.max(1, dPx - t), 0, Math.PI * 2, Math.PI, true);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      withDetail(() => {
        ctx.beginPath();
        ctx.ellipse(0, hd, Math.max(1, hw - t * 0.36), Math.max(1, dPx - t * 0.36), 0, Math.PI * 1.04, Math.PI * 1.96);
        ctx.stroke();
      });
    } else {
      body(Math.min(10, minS * 0.1));
      const back = Math.min(dPx * 0.24, 220 * sy);
      const arm = Math.min(wPx * 0.1, 200 * sx);
      withDetail(() => {
        line(-hw + arm, -hd + back, hw - arm, -hd + back);
        line(-hw + arm, -hd + back, -hw + arm, hd);
        line(hw - arm, -hd + back, hw - arm, hd);
        const seats = id.includes('l_shape') ? 3 : wPx > 1900 * sx ? 3 : 2;
        for (let k = 1; k < seats; k++) {
          const x = -hw + arm + ((wPx - arm * 2) / seats) * k;
          line(x, -hd + back, x, hd - dPx * 0.06);
        }
        if (id.includes('l_shape')) line(hw - arm - (wPx - arm * 2) / 3, hd - dPx * 0.06, hw - arm, hd - dPx * 0.06);
      });
    }
  } else if (id.includes('toilet')) {
    const tankD = dPx * 0.28;
    roundRectPath(ctx, -hw, -hd, wPx, tankD, 4);
    ctx.fill();
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(0, -hd + tankD + (dPx - tankD) * 0.46, hw * 0.82, (dPx - tankD) * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    withDetail(() => {
      ctx.beginPath();
      ctx.ellipse(0, -hd + tankD + (dPx - tankD) * 0.5, hw * 0.52, (dPx - tankD) * 0.32, 0, 0, Math.PI * 2);
      ctx.stroke();
    });
  } else if (id.includes('vanity') || id === 'home_sink' || id === 'utility_sink') {
    body(4);
    const basins = id.includes('double') ? [-wPx * 0.25, wPx * 0.25] : [0];
    withDetail(() => {
      for (const bx of basins) {
        ctx.beginPath();
        ctx.ellipse(bx, dPx * 0.06, Math.min(hw * (basins.length > 1 ? 0.36 : 0.62), 240 * sx), dPx * 0.3, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    });
  } else if (id.includes('stove')) {
    body(3);
    withDetail(() => {
      const r = Math.min(wPx * 0.11, dPx * 0.17);
      const cx = Math.min(wPx * 0.22, 200 * sx);
      for (const [x, y] of [[-cx, -dPx * 0.18], [cx, -dPx * 0.18], [-cx, dPx * 0.2], [cx, dPx * 0.2]]) {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.stroke();
      }
    });
  } else if (id.includes('sink')) {
    body(3);
    withDetail(() => {
      roundRectPath(ctx, -Math.min(hw * 0.6, 380 * sx), -dPx * 0.28, Math.min(wPx * 0.6, 760 * sx), dPx * 0.56, 8);
      ctx.stroke();
    });
  } else if (id.includes('fridge')) {
    body(3);
    withDetail(() => {
      line(0, -hd, 0, hd);
      line(-hw, -hd + dPx * 0.14, hw, -hd + dPx * 0.14);
    });
  } else if (id.includes('washer') || id.includes('dryer')) {
    body(4);
    withDetail(() => {
      ctx.beginPath();
      ctx.arc(0, dPx * 0.04, minS * 0.32, 0, Math.PI * 2);
      ctx.stroke();
    });
  } else if (id.includes('shower')) {
    body(2);
    withDetail(() => {
      line(-hw, -hd, hw, hd);
      line(hw, -hd, -hw, hd);
      ctx.beginPath();
      ctx.arc(0, 0, Math.max(2, minS * 0.06), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    });
  } else if (id.includes('wardrobe') || id.includes('closet') || id.includes('cloak')) {
    body(2);
    withDetail(() => {
      const alongX = wPx >= dPx;
      ctx.setLineDash([10, 6]);
      if (alongX) line(-hw + 10, 0, hw - 10, 0);
      else line(0, -hd + 10, 0, hd - 10);
      ctx.setLineDash([]);
      const n = Math.max(3, Math.round((alongX ? wPx : dPx) / 60));
      for (let k = 1; k < n; k++) {
        const u = -0.5 + k / n;
        if (alongX) line(u * wPx - 6, -dPx * 0.2, u * wPx + 6, dPx * 0.2);
        else line(-wPx * 0.2, u * dPx - 6, wPx * 0.2, u * dPx + 6);
      }
    });
  } else if (id.includes('tall') || id.includes('entry_cabinet') || (id.includes('cabinet') && !id.includes('base'))) {
    body(2);
    withDetail(() => {
      line(-hw, -hd, hw, hd);
      line(hw, -hd, -hw, hd);
    });
  } else if (id.includes('round')) {
    ctx.beginPath();
    ctx.ellipse(0, 0, hw, hd, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    if (id.includes('set')) {
      withDetail(() => {
        ctx.beginPath();
        ctx.ellipse(0, 0, hw * 0.55, hd * 0.55, 0, 0, Math.PI * 2);
        ctx.stroke();
      });
    }
  } else if (id.includes('chair') || id.includes('stool') || id.includes('lounger')) {
    if (id === 'bar_stool' || id.includes('stool')) {
      ctx.beginPath();
      ctx.ellipse(0, 0, hw, hd, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      body(minS * 0.2);
      withDetail(() => {
        roundRectPath(ctx, -hw + minS * 0.1, -hd + minS * 0.06, wPx - minS * 0.2, Math.max(2, dPx * 0.16), 3);
        ctx.stroke();
        if (id.includes('armchair')) {
          line(-hw + wPx * 0.16, -hd + dPx * 0.22, -hw + wPx * 0.16, hd - minS * 0.1);
          line(hw - wPx * 0.16, -hd + dPx * 0.22, hw - wPx * 0.16, hd - minS * 0.1);
        }
      });
    }
  } else if (id === 'floor_lamp') {
    ctx.beginPath();
    ctx.ellipse(0, 0, hw, hd, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    withDetail(() => {
      line(-hw * 0.6, 0, hw * 0.6, 0);
      line(0, -hd * 0.6, 0, hd * 0.6);
    });
  } else if (id.includes('car_')) {
    const alongX = wPx >= dPx;
    body(minS * 0.32);
    withDetail(() => {
      const len = alongX ? wPx : dPx;
      for (const f of [-0.18, 0.24]) {
        if (alongX) line(f * len, -hd + dPx * 0.12, f * len, hd - dPx * 0.12);
        else line(-hw + wPx * 0.12, f * len, hw - wPx * 0.12, f * len);
      }
    });
  } else if (id.includes('tv_console') || id.includes('console')) {
    body(3);
    withDetail(() => line(-hw + 8, -hd + dPx * 0.3, hw - 8, -hd + dPx * 0.3));
  } else if (id.includes('table') || id.includes('desk') || id.includes('island')) {
    body(Math.min(8, minS * 0.06));
    if (id.includes('island') || id.includes('combo')) withDetail(() => line(-hw, 0, hw, 0));
  } else if (id.includes('nightstand')) {
    body(3);
    withDetail(() => {
      ctx.beginPath();
      ctx.arc(0, 0, minS * 0.26, 0, Math.PI * 2);
      ctx.stroke();
    });
  } else {
    body(isDevice ? Math.min(4, minS * 0.2) : Math.min(5, minS * 0.06));
  }
  ctx.restore();
}
