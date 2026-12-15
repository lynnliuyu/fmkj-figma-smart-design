import * as THREE from 'three';
import { getOpeningDimensions, getWallGeometry } from '../core/placementSolver';
import { classifyAssetMaterialGroup } from '../core/sceneCompiler';
import type { CompiledFloorPlan, ResolvedItem } from '../core/types';

export const PLAN_DESIGN_LONG_SIDE = 2048;
export type PlanTextureSize = 2048 | 4096;
export type PlanPaperStyle = 'warm' | 'apple';
export const APPLE_PLAN_MARGIN_MM = 780;
export const WARM_PLAN_MARGIN_MM = 1480;
export const PLAN_TEXTURE_LOD_BIAS = -0.6;

export const resolvePlanMarginMm = (paperStyle: PlanPaperStyle) => paperStyle === 'apple' ? APPLE_PLAN_MARGIN_MM : WARM_PLAN_MARGIN_MM;

export interface PlanTextureEnv { innerWidth?: number; coarsePointer?: boolean; deviceMemoryGb?: number; maxTextureSize?: number; }
export interface PlanCanvasLayout { pxW: number; pxH: number; logicalW: number; logicalH: number; supersample: number; pxPerMm: number; }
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
export interface ArchitecturalPlanTextureOptions {
  isDarkTheme: boolean; marginMm: number; paperStyle?: PlanPaperStyle; maxAnisotropy?: number; textureSize?: PlanTextureSize;
}

function readPlanTextureEnv(): PlanTextureEnv {
  if (typeof window === 'undefined') return {};
  const nav = window.navigator as Navigator & { deviceMemory?: number };
  let coarsePointer = false;
  try { coarsePointer = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse) and (hover: none)').matches; } catch { coarsePointer = false; }
  return { innerWidth: window.innerWidth, coarsePointer, ...(typeof nav?.deviceMemory === 'number' ? { deviceMemoryGb: nav.deviceMemory } : {}) };
}

export function resolvePlanTextureSize(env?: PlanTextureEnv): PlanTextureSize {
  const p = env ?? readPlanTextureEnv();
  if ((p.maxTextureSize !== undefined && p.maxTextureSize < 4096) || (p.innerWidth !== undefined && p.innerWidth <= 900) || p.coarsePointer || (p.deviceMemoryGb !== undefined && p.deviceMemoryGb < 4)) return 2048;
  return 4096;
}

export function computePlanCanvasLayout(worldWmm: number, worldHmm: number, textureSize: PlanTextureSize): PlanCanvasLayout {
  const w = Math.max(1000, worldWmm), h = Math.max(1000, worldHmm), longMm = Math.max(w, h);
  const pxPerMm = PLAN_DESIGN_LONG_SIDE / longMm;
  return {
    pxW: Math.max(256, Math.round((textureSize * w) / longMm)),
    pxH: Math.max(256, Math.round((textureSize * h) / longMm)),
    logicalW: w * pxPerMm, logicalH: h * pxPerMm, supersample: textureSize / PLAN_DESIGN_LONG_SIDE, pxPerMm,
  };
}

export const PLAN_PALETTES: Record<'dark' | 'apple' | 'warm', PlanPalette> = {
  dark: {
    paper: '#0c0d10', paperCenter: '#121419', paperGrain: 'rgba(220, 206, 178, 0.016)',
    gridMinor: 'rgba(214, 196, 160, 0.03)', gridMajor: 'rgba(214, 196, 160, 0.065)', axisLine: 'rgba(214, 196, 160, 0.22)',
    axisBubbleFill: '#14151a', axisBubbleStroke: 'rgba(222, 202, 160, 0.5)', axisBubbleText: '#ece3cf',
    roomFill: 'rgba(15, 16, 20, 0.88)', roomWetFill: 'rgba(20, 23, 28, 0.9)', roomTileLine: 'rgba(222, 202, 160, 0.075)',
    wallPoche: '#2c2924', wallPocheInner: '#26241f', wallHatch: 'rgba(230, 208, 162, 0.36)', wallStroke: '#eadcbd', wallHalfStroke: 'rgba(234, 220, 189, 0.72)',
    windowClear: '#111216', windowStroke: '#dcc28e', glassLine: 'rgba(196, 216, 232, 0.9)', doorArc: 'rgba(220, 194, 142, 0.62)', doorLeaf: '#e4ca92',
    furnFill: 'rgba(27, 28, 33, 0.82)', furnStroke: 'rgba(232, 220, 196, 0.62)', furnDetail: 'rgba(232, 220, 196, 0.36)', rugStroke: 'rgba(232, 220, 196, 0.2)',
    deviceStroke: 'rgba(224, 196, 140, 0.88)', dimLine: 'rgba(222, 202, 160, 0.56)', dimText: 'rgba(240, 230, 210, 0.86)',
    roomTitle: '#f4ecdc', roomArea: 'rgba(224, 198, 146, 0.92)', labelHalo: 'rgba(15, 16, 20, 0.9)', accent: '#dcc28e', border: 'rgba(222, 202, 160, 0.24)',
  },
  apple: {
    paper: '#f6f3ed', paperCenter: '#fdfbf7', paperGrain: 'rgba(60, 50, 35, 0.014)',
    gridMinor: 'rgba(40, 36, 30, 0.032)', gridMajor: 'rgba(40, 36, 30, 0.07)', axisLine: 'rgba(40, 36, 30, 0.18)',
    axisBubbleFill: '#fdfbf7', axisBubbleStroke: 'rgba(40, 36, 30, 0.5)', axisBubbleText: '#1f1d1a',
    roomFill: 'rgba(253, 251, 247, 0.95)', roomWetFill: 'rgba(241, 241, 240, 0.95)', roomTileLine: 'rgba(60, 52, 40, 0.07)',
    wallPoche: '#d9d1c3', wallPocheInner: '#e6e0d5', wallHatch: 'rgba(40, 36, 30, 0.5)', wallStroke: '#1d1b18', wallHalfStroke: 'rgba(40, 36, 30, 0.7)',
    windowClear: '#fdfbf7', windowStroke: '#2b2824', glassLine: 'rgba(84, 128, 160, 0.95)', doorArc: 'rgba(146, 112, 60, 0.66)', doorLeaf: '#8e6b35',
    furnFill: 'rgba(248, 245, 239, 0.94)', furnStroke: 'rgba(40, 36, 30, 0.66)', furnDetail: 'rgba(40, 36, 30, 0.36)', rugStroke: 'rgba(40, 36, 30, 0.2)',
    deviceStroke: 'rgba(146, 112, 60, 0.9)', dimLine: 'rgba(40, 36, 30, 0.52)', dimText: '#38332c',
    roomTitle: '#1d1b18', roomArea: 'rgba(132, 102, 56, 0.95)', labelHalo: 'rgba(253, 251, 247, 0.92)', accent: '#a07a3c', border: 'rgba(40, 36, 30, 0.22)',
  },
  warm: {
    paper: '#ebe6dc', paperCenter: '#f4f0e8', paperGrain: 'rgba(60, 50, 35, 0.028)',
    gridMinor: 'rgba(30, 32, 36, 0.04)', gridMajor: 'rgba(30, 32, 36, 0.085)', axisLine: 'rgba(30, 32, 36, 0.2)',
    axisBubbleFill: '#f4f0e8', axisBubbleStroke: 'rgba(30, 32, 36, 0.58)', axisBubbleText: '#1c1f24',
    roomFill: 'rgba(255, 253, 249, 0.62)', roomWetFill: 'rgba(220, 224, 228, 0.5)', roomTileLine: 'rgba(30, 32, 36, 0.065)',
    wallPoche: '#cfc6b6', wallPocheInner: '#ddd5c7', wallHatch: 'rgba(28, 31, 36, 0.5)', wallStroke: '#14171c', wallHalfStroke: '#4b515c',
    windowClear: '#f4f0e8', windowStroke: '#1c1f24', glassLine: 'rgba(70, 112, 150, 0.9)', doorArc: 'rgba(194, 89, 26, 0.64)', doorLeaf: '#b85016',
    furnFill: 'rgba(255, 255, 255, 0.55)', furnStroke: 'rgba(28, 31, 36, 0.68)', furnDetail: 'rgba(28, 31, 36, 0.38)', rugStroke: 'rgba(28, 31, 36, 0.22)',
    deviceStroke: 'rgba(184, 80, 22, 0.75)', dimLine: 'rgba(28, 31, 36, 0.48)', dimText: '#1e2228',
    roomTitle: '#14171c', roomArea: 'rgba(36, 40, 48, 0.72)', labelHalo: 'rgba(244, 240, 232, 0.9)', accent: '#d95b16', border: 'rgba(28, 31, 36, 0.32)',
  },
};

const W = {
  wallExterior: 3.4, wallInterior: 2.5, jamb: 2.2, hatch: 1.05, hatchGap: 9,
  furn: 1.9, furnDetail: 1.25, rug: 1.2, device: 2.4,
  doorLeaf: 2.6, doorArc: 1.6, windowFace: 1.5, glass: 1.7, dim: 1.5, dimTick: 1.9,
};
const FONT_TITLE = '600 {px}px "HarmonyOS Sans SC", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif';
const FONT_MONO = '500 {px}px "SF Mono", "JetBrains Mono", Menlo, Consolas, monospace';
const font = (tpl: string, px: number) => tpl.replace('{px}', px.toFixed(1));

export function createCanvas2D(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  try { const ctx = canvas.getContext('2d'); return ctx ? { canvas, ctx } : null; } catch { return null; }
}

const setLetterSpacing = (ctx: CanvasRenderingContext2D, px: number) => {
  const c = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
  if ('letterSpacing' in c) c.letterSpacing = `${px}px`;
};
const drawLine = (ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number) => {
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
};

export function createArchitecturalPlanTexture(compiled: CompiledFloorPlan, opts: ArchitecturalPlanTextureOptions): THREE.CanvasTexture | null {
  const { isDarkTheme, marginMm } = opts, paperStyle = opts.paperStyle ?? 'warm', textureSize = opts.textureSize ?? resolvePlanTextureSize();
  const { boundsMm, spec, standards, roomMetrics, resolvedItems } = compiled;
  const wMinX = boundsMm.minX - marginMm, wMaxX = boundsMm.maxX + marginMm, wMinY = boundsMm.minY - marginMm, wMaxY = boundsMm.maxY + marginMm;
  const layout = computePlanCanvasLayout(wMaxX - wMinX, wMaxY - wMinY, textureSize);
  const created = createCanvas2D(layout.pxW, layout.pxH);
  if (!created) return null;
  const { canvas, ctx } = created;
  ctx.scale(layout.pxW / layout.logicalW, layout.pxH / layout.logicalH);
  ctx.lineJoin = 'miter'; ctx.miterLimit = 4;

  const LW = layout.logicalW, LH = layout.logicalH, s = layout.pxPerMm;
  const toX = (v: number) => (v - wMinX) * s, toY = (v: number) => (v - wMinY) * s;
  const palette = PLAN_PALETTES[isDarkTheme ? 'dark' : paperStyle], isAppleClean = paperStyle === 'apple';

  if (!isAppleClean) {
    const g = ctx.createRadialGradient(LW * 0.5, LH * 0.48, Math.max(LW, LH) * 0.05, LW * 0.5, LH * 0.5, Math.max(LW, LH) * 0.72);
    g.addColorStop(0, palette.paperCenter); g.addColorStop(1, palette.paper);
    ctx.fillStyle = g; ctx.fillRect(0, 0, LW, LH);
    ctx.strokeStyle = palette.paperGrain; ctx.lineWidth = 1;
    for (let y = 8; y < LH; y += 14) drawLine(ctx, 0, y, LW, y);
    for (let gx = Math.floor(wMinX / 500) * 500; gx <= wMaxX; gx += 500) { ctx.strokeStyle = gx % 1000 === 0 ? palette.gridMajor : palette.gridMinor; drawLine(ctx, toX(gx), 0, toX(gx), LH); }
    for (let gy = Math.floor(wMinY / 500) * 500; gy <= wMaxY; gy += 500) { ctx.strokeStyle = gy % 1000 === 0 ? palette.gridMajor : palette.gridMinor; drawLine(ctx, 0, toY(gy), LW, toY(gy)); }
    ctx.strokeStyle = palette.border; ctx.lineWidth = 2; ctx.strokeRect(36, 36, LW - 72, LH - 72);
  }

  const roomSpecMap = new Map(spec.rooms.map((r) => [r.id, r]));
  for (const room of spec.rooms) {
    if (room.polygon.length < 3) continue;
    ctx.save(); ctx.beginPath();
    room.polygon.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(toX(px), toY(py)) : ctx.lineTo(toX(px), toY(py))));
    ctx.closePath(); ctx.fillStyle = room.isWetArea ? palette.roomWetFill : palette.roomFill; ctx.fill();
    if (room.isWetArea || room.type === 'kitchen') {
      ctx.clip(); const step = room.isWetArea ? 300 : 600; ctx.strokeStyle = palette.roomTileLine; ctx.lineWidth = 1;
      for (let tx = Math.floor(boundsMm.minX / step) * step; tx <= boundsMm.maxX; tx += step) drawLine(ctx, toX(tx), 0, toX(tx), LH);
      for (let ty = Math.floor(boundsMm.minY / step) * step; ty <= boundsMm.maxY; ty += step) drawLine(ctx, 0, toY(ty), LW, toY(ty));
    }
    ctx.restore();
  }

  const collectAxes = (coords: number[], minGap: number, limit: number) => {
    const out: number[] = [];
    for (const v of [...coords].sort((a, b) => a - b)) if (out.length === 0 || v - out[out.length - 1] >= minGap) out.push(v);
    return out.slice(0, limit);
  };
  const vWallXs: number[] = [], hWallYs: number[] = [];
  for (const w of spec.walls) {
    if (Math.abs(w.start[0] - w.end[0]) < 80 && Math.abs(w.start[1] - w.end[1]) > 1400) vWallXs.push((w.start[0] + w.end[0]) * 0.5);
    if (Math.abs(w.start[1] - w.end[1]) < 80 && Math.abs(w.start[0] - w.end[0]) > 1400) hWallYs.push((w.start[1] + w.end[1]) * 0.5);
  }

  if (!isAppleClean) {
    const axisTopY = toY(boundsMm.minY - 820), axisLeftX = toX(boundsMm.minX - 820), r = 22;
    const drawBubble = (bx: number, by: number, x0: number, y0: number, x1: number, y1: number, label: string) => {
      ctx.strokeStyle = palette.axisLine; ctx.lineWidth = 1.2; ctx.setLineDash([12, 6, 3, 6]); drawLine(ctx, x0, y0, x1, y1); ctx.setLineDash([]);
      ctx.fillStyle = palette.axisBubbleFill; ctx.strokeStyle = palette.axisBubbleStroke; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.arc(bx, by, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = palette.axisBubbleText; ctx.fillText(label, bx, by + 1);
    };
    ctx.save(); ctx.font = font(FONT_MONO, 20); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    collectAxes(vWallXs, 1800, 6).forEach((ax, i) => drawBubble(toX(ax), axisTopY, toX(ax), axisTopY + r, toX(ax), toY(boundsMm.maxY + 260), String.fromCharCode(65 + i)));
    collectAxes(hWallYs, 1800, 6).forEach((ay, i) => drawBubble(axisLeftX, toY(ay), axisLeftX + r, toY(ay), toX(boundsMm.maxX + 260), toY(ay), String(i + 1)));
    ctx.restore();
  }

  const fpItems = resolvedItems.filter((it) => it.asset.mountType !== 'ceiling' && (it.asset.category !== 'mep' || it.asset.id === 'ac_wall_indoor'));
  const layerOf = (it: ResolvedItem) => (isRugAsset(it.asset.id) ? 0 : isOverheadItem(it) ? 2 : 1);
  for (const layer of [0, 1, 2]) for (const it of fpItems) if (layerOf(it) === layer) drawArchitecturalItemFootprint(ctx, it, toX, toY, s, s, palette);

  const wallMap = new Map(spec.walls.map((w) => [w.id, w]));
  const wallQuad = (wall: (typeof spec.walls)[number]) => {
    const geo = getWallGeometry(wall, standards), ht = geo.thickness * 0.5, [nx, ny] = geo.normalRight;
    return [[toX(wall.start[0] - nx * ht), toY(wall.start[1] - ny * ht)], [toX(wall.end[0] - nx * ht), toY(wall.end[1] - ny * ht)], [toX(wall.end[0] + nx * ht), toY(wall.end[1] + ny * ht)], [toX(wall.start[0] + nx * ht), toY(wall.start[1] + ny * ht)]] as const;
  };
  const traceQuads = (walls: typeof spec.walls) => {
    ctx.beginPath();
    for (const w of walls) { const q = wallQuad(w); ctx.moveTo(q[0][0], q[0][1]); for (let i = 1; i < 4; i++) ctx.lineTo(q[i][0], q[i][1]); ctx.closePath(); }
  };
  const solidWalls = spec.walls.filter((w) => w.type !== 'half'), extWalls = solidWalls.filter((w) => w.type === 'exterior'), intWalls = solidWalls.filter((w) => w.type !== 'exterior');
  ctx.save(); ctx.strokeStyle = palette.wallStroke; ctx.lineJoin = 'miter';
  traceQuads(intWalls); ctx.lineWidth = W.wallInterior * 2; ctx.stroke();
  traceQuads(extWalls); ctx.lineWidth = W.wallExterior * 2; ctx.stroke();
  traceQuads(intWalls); ctx.fillStyle = palette.wallPocheInner; ctx.fill();
  traceQuads(extWalls); ctx.fillStyle = palette.wallPoche; ctx.fill();
  ctx.clip(); ctx.strokeStyle = palette.wallHatch; ctx.lineWidth = W.hatch; ctx.beginPath();
  for (let k = -LH; k < LW; k += W.hatchGap) { ctx.moveTo(k, LH); ctx.lineTo(k + LH, 0); }
  ctx.stroke(); ctx.restore();

  for (const wall of spec.walls.filter((w) => w.type === 'half')) {
    const q = wallQuad(wall);
    ctx.save(); ctx.beginPath(); ctx.moveTo(q[0][0], q[0][1]); for (let i = 1; i < 4; i++) ctx.lineTo(q[i][0], q[i][1]); ctx.closePath();
    ctx.fillStyle = palette.furnFill; ctx.fill(); ctx.strokeStyle = palette.wallHalfStroke; ctx.lineWidth = W.furn; ctx.setLineDash([10, 6]); ctx.stroke(); ctx.restore();
  }

  for (const op of spec.openings) {
    const wall = wallMap.get(op.wallId); if (!wall) continue;
    const geo = getWallGeometry(wall, standards), dim = getOpeningDimensions(op, standards);
    const ox = wall.start[0] + geo.tx * op.offsetAlongWall, oy = wall.start[1] + geo.ty * op.offsetAlongWall;
    const hw = dim.width * 0.5, ht = geo.thickness * 0.5, [nx, ny] = geo.normalRight;
    const sx = ox - geo.tx * hw, sy = oy - geo.ty * hw, ex = ox + geo.tx * hw, ey = oy + geo.ty * hw;
    const isExt = wall.type === 'exterior', ch = ht + (isExt ? W.wallExterior : W.wallInterior) / s + 2;
    ctx.save(); ctx.beginPath();
    ctx.moveTo(toX(sx - nx * ch), toY(sy - ny * ch)); ctx.lineTo(toX(ex - nx * ch), toY(ey - ny * ch));
    ctx.lineTo(toX(ex + nx * ch), toY(ey + ny * ch)); ctx.lineTo(toX(sx + nx * ch), toY(sy + ny * ch));
    ctx.closePath(); ctx.fillStyle = palette.windowClear; ctx.fill();
    ctx.strokeStyle = palette.wallStroke; ctx.lineWidth = isExt ? W.wallExterior : W.jamb; ctx.lineCap = 'square';
    for (const [px, py] of [[sx, sy], [ex, ey]]) drawLine(ctx, toX(px - nx * ht), toY(py - ny * ht), toX(px + nx * ht), toY(py + ny * ht));
    ctx.restore();

    const along = (f: number, side: number) => [toX(sx + (ex - sx) * f + nx * ht * side), toY(sy + (ey - sy) * f + ny * ht * side)] as const;
    if (op.type === 'standard_window' || op.type === 'bay_window' || op.type === 'floor_window') {
      ctx.save(); ctx.lineCap = 'butt';
      ctx.strokeStyle = palette.windowStroke; ctx.lineWidth = W.windowFace;
      for (const side of [-1, 1]) { const [x0, y0] = along(0, side), [x1, y1] = along(1, side); drawLine(ctx, x0, y0, x1, y1); }
      ctx.strokeStyle = palette.glassLine; ctx.lineWidth = W.glass;
      for (const side of [-0.2, 0.2]) { const [x0, y0] = along(0, side), [x1, y1] = along(1, side); drawLine(ctx, x0, y0, x1, y1); }
      if (op.type === 'floor_window') {
        ctx.strokeStyle = palette.windowStroke; ctx.lineWidth = W.furnDetail;
        for (const f of [1 / 3, 2 / 3]) { const [x0, y0] = along(f, -0.2), [x1, y1] = along(f, 0.2); drawLine(ctx, x0, y0, x1, y1); }
      }
      ctx.restore();
    } else if (op.type === 'entry_door' || op.type === 'interior_door') {
      const hingeStart = (op.hingeAt ?? 'start') === 'start', dirT = hingeStart ? 1 : -1, dirN = (op.swingSide ?? 'right') === 'right' ? 1 : -1;
      const hxMm = hingeStart ? sx : ex, hyMm = hingeStart ? sy : ey, hx = toX(hxMm), hy = toY(hyMm), rPx = dim.width * s;
      const aClosed = Math.atan2(toY(hyMm + geo.ty * dirT * dim.width) - hy, toX(hxMm + geo.tx * dirT * dim.width) - hx);
      const aOpen = Math.atan2(toY(hyMm + ny * dirN * dim.width) - hy, toX(hxMm + nx * dirN * dim.width) - hx);
      let delta = aOpen - aClosed;
      while (delta > Math.PI) delta -= Math.PI * 2; while (delta < -Math.PI) delta += Math.PI * 2;
      ctx.save(); ctx.strokeStyle = palette.doorArc; ctx.lineWidth = W.doorArc;
      ctx.beginPath(); ctx.arc(hx, hy, rPx, aClosed, aOpen, delta < 0); ctx.stroke();
      const leafT = Math.max(2.4, 40 * s);
      ctx.translate(hx, hy); ctx.rotate(aOpen); ctx.fillStyle = palette.doorLeaf; ctx.fillRect(0, -leafT * 0.5, rPx, leafT);
      ctx.strokeStyle = palette.doorLeaf; ctx.lineWidth = 0.8; ctx.strokeRect(0, -leafT * 0.5, rPx, leafT); ctx.restore();
    } else if (op.type === 'sliding_door') {
      ctx.save(); ctx.strokeStyle = palette.windowStroke; ctx.fillStyle = palette.furnFill; ctx.lineWidth = W.windowFace;
      for (const [f0, f1, side] of [[0, 0.56, -0.28], [0.44, 1, 0.28]] as const) {
        const [ax, ay] = along(f0, side - 0.16), [bx, by] = along(f1, side - 0.16), [cx, cy] = along(f1, side + 0.16), [dx, dy] = along(f0, side + 0.16);
        ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.lineTo(cx, cy); ctx.lineTo(dx, dy); ctx.closePath(); ctx.fill(); ctx.stroke();
      }
      ctx.restore();
    } else {
      ctx.save(); ctx.strokeStyle = palette.windowStroke; ctx.lineWidth = W.furnDetail; ctx.setLineDash([9, 6]);
      const [x0, y0] = along(0, 0), [x1, y1] = along(1, 0); drawLine(ctx, x0, y0, x1, y1); ctx.restore();
    }
  }

  ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  for (const rm of roomMetrics) {
    const room = roomSpecMap.get(rm.id); if (!room) continue;
    let minX = Infinity, maxX = -Infinity;
    for (const [px] of room.polygon) { if (px < minX) minX = px; if (px > maxX) maxX = px; }
    const roomWpx = Number.isFinite(minX) ? (maxX - minX) * s : 400, rx = toX(rm.centroidMm[0]), ry = toY(rm.centroidMm[1]);
    let titlePx = 40; setLetterSpacing(ctx, 2); ctx.font = font(FONT_TITLE, titlePx);
    const titleW = ctx.measureText(rm.name).width;
    if (titleW > roomWpx * 0.82) titlePx = Math.max(22, (titlePx * roomWpx * 0.82) / titleW);
    const areaPx = Math.max(18, Math.min(27, titlePx * 0.68)), gap = titlePx * 0.5;
    ctx.font = font(FONT_TITLE, titlePx); ctx.strokeStyle = palette.labelHalo; ctx.lineWidth = titlePx * 0.22;
    ctx.strokeText(rm.name, rx, ry - gap * 0.62); ctx.fillStyle = palette.roomTitle; ctx.fillText(rm.name, rx, ry - gap * 0.62);
    setLetterSpacing(ctx, 0.6); ctx.font = font(FONT_MONO, areaPx);
    const areaLabel = `${rm.areaSqm.toFixed(1)} m²`; ctx.lineWidth = areaPx * 0.24;
    ctx.strokeText(areaLabel, rx, ry + gap + areaPx * 0.32); ctx.fillStyle = palette.roomArea; ctx.fillText(areaLabel, rx, ry + gap + areaPx * 0.32);
  }
  setLetterSpacing(ctx, 0); ctx.restore();

  if (isAppleClean) drawMinimalAnnotations(ctx, { boundsMm, toX, toY, s, palette, vWallXs: collectAxes(vWallXs, 900, 9), hWallYs: collectAxes(hWallYs, 900, 9) });
  else drawWarmSheetAnnotations(ctx, { boundsMm, toX, toY, s, palette, LW, LH });

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true; tex.anisotropy = Math.max(1, Math.min(16, opts.maxAnisotropy ?? 16));
  tex.userData = { planTextureSize: textureSize, planLayout: layout }; tex.needsUpdate = true;
  return tex;
}

interface AnnotationCtx { boundsMm: CompiledFloorPlan['boundsMm']; toX: (v: number) => number; toY: (v: number) => number; s: number; palette: PlanPalette; }

function drawCompassNeedle(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, tipY: number, wingX: number, wingY: number, tailY: number, accent: string, ringStroke: string, needleStroke: string, lw: number) {
  ctx.strokeStyle = ringStroke; ctx.lineWidth = lw; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
  ctx.fillStyle = accent; ctx.beginPath(); ctx.moveTo(cx, cy - tipY); ctx.lineTo(cx + wingX, cy + wingY); ctx.lineTo(cx, cy + tailY); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = needleStroke; ctx.beginPath(); ctx.moveTo(cx, cy - tipY); ctx.lineTo(cx - wingX, cy + wingY); ctx.lineTo(cx, cy + tailY); ctx.closePath(); ctx.stroke();
}

function drawMinimalAnnotations(ctx: CanvasRenderingContext2D, a: AnnotationCtx & { vWallXs: number[]; hWallYs: number[] }) {
  const { boundsMm, toX, toY, s, palette } = a;
  const tick = (x: number, y: number) => drawLine(ctx, x - 5, y + 5, x + 5, y - 5);
  const stops = (axes: number[], lo: number, hi: number) => [lo, ...axes.filter((v) => v > lo + 600 && v < hi - 600), hi].filter((v, i, arr) => i === 0 || v - arr[i - 1] >= 600);
  ctx.save(); ctx.strokeStyle = palette.dimLine; ctx.fillStyle = palette.dimText; ctx.lineCap = 'butt';
  ctx.font = font(FONT_MONO, 21); ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic'; setLetterSpacing(ctx, 0.4);

  const topY = toY(boundsMm.minY - 330), xs = stops(a.vWallXs, boundsMm.minX, boundsMm.maxX);
  ctx.lineWidth = W.dim; drawLine(ctx, toX(boundsMm.minX) - 14, topY, toX(boundsMm.maxX) + 14, topY);
  ctx.lineWidth = W.dimTick; xs.forEach((x) => tick(toX(x), topY));
  ctx.lineWidth = W.dim * 0.7; xs.forEach((x) => drawLine(ctx, toX(x), topY + 9, toX(x), topY + 120 * s));
  for (let i = 1; i < xs.length; i++) {
    const lbl = String(Math.round(xs[i] - xs[i - 1]));
    if (ctx.measureText(lbl).width < (xs[i] - xs[i - 1]) * s - 10) ctx.fillText(lbl, toX((xs[i] + xs[i - 1]) * 0.5), topY - 9);
  }

  const leftX = toX(boundsMm.minX - 330), ys = stops(a.hWallYs, boundsMm.minY, boundsMm.maxY);
  ctx.lineWidth = W.dim; drawLine(ctx, leftX, toY(boundsMm.minY) - 14, leftX, toY(boundsMm.maxY) + 14);
  ctx.lineWidth = W.dimTick; ys.forEach((y) => tick(leftX, toY(y)));
  ctx.lineWidth = W.dim * 0.7; ys.forEach((y) => drawLine(ctx, leftX + 9, toY(y), leftX + 120 * s, toY(y)));
  for (let i = 1; i < ys.length; i++) {
    const lbl = String(Math.round(ys[i] - ys[i - 1]));
    if (ctx.measureText(lbl).width < (ys[i] - ys[i - 1]) * s - 10) {
      ctx.save(); ctx.translate(leftX - 9, toY((ys[i] + ys[i - 1]) * 0.5)); ctx.rotate(-Math.PI / 2); ctx.fillText(lbl, 0, 0); ctx.restore();
    }
  }

  const sbX = toX(boundsMm.minX), sbY = toY(boundsMm.maxY + 300), mPx = 1000 * s;
  ctx.lineWidth = 1.2;
  for (let m = 0; m < 4; m++) { ctx.fillStyle = m % 2 === 0 ? palette.wallStroke : 'rgba(0,0,0,0)'; ctx.fillRect(sbX + m * mPx * 0.5, sbY, mPx * 0.5, 6); }
  ctx.strokeStyle = palette.wallStroke; ctx.strokeRect(sbX, sbY, mPx * 2, 6);
  ctx.fillStyle = palette.dimText; ctx.textBaseline = 'top'; ctx.font = font(FONT_MONO, 19);
  ctx.fillText('0', sbX, sbY + 12); ctx.fillText('1', sbX + mPx, sbY + 12); ctx.fillText('2 m', sbX + mPx * 2, sbY + 12);

  const nX = toX(boundsMm.maxX) - 18, nY = toY(boundsMm.maxY + 420);
  drawCompassNeedle(ctx, nX, nY, 15, 19, 6, 4, 0, palette.accent, palette.dimLine, palette.dimText, 1.3);
  ctx.fillStyle = palette.dimText; ctx.textBaseline = 'middle'; ctx.textAlign = 'right'; ctx.font = font(FONT_MONO, 19);
  ctx.fillText('N', nX - 23, nY);
  setLetterSpacing(ctx, 0); ctx.restore();
}

function drawWarmSheetAnnotations(ctx: CanvasRenderingContext2D, a: AnnotationCtx & { LW: number; LH: number }) {
  const { boundsMm, toX, toY, s, palette, LW, LH } = a;
  const tick = (x: number, y: number) => drawLine(ctx, x - 8, y + 8, x + 8, y - 8);
  ctx.save(); ctx.strokeStyle = palette.dimLine; ctx.fillStyle = palette.dimText; ctx.lineWidth = 1.8;
  ctx.font = font(FONT_MONO, 22); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';

  const topY = toY(boundsMm.minY - 460), bx0 = toX(boundsMm.minX), bx1 = toX(boundsMm.maxX);
  drawLine(ctx, bx0 - 16, topY, bx1 + 16, topY); tick(bx0, topY); tick(bx1, topY);
  ctx.fillText(`${(boundsMm.width / 1000).toFixed(2)} m  (${Math.round(boundsMm.width)})`, (bx0 + bx1) * 0.5, topY - 22);

  const leftX = toX(boundsMm.minX - 460), by0 = toY(boundsMm.minY), by1 = toY(boundsMm.maxY);
  drawLine(ctx, leftX, by0 - 16, leftX, by1 + 16); tick(leftX, by0); tick(leftX, by1);
  ctx.save(); ctx.translate(leftX - 28, (by0 + by1) * 0.5); ctx.rotate(-Math.PI / 2);
  ctx.fillText(`${(boundsMm.depth / 1000).toFixed(2)} m  (${Math.round(boundsMm.depth)})`, 0, 0); ctx.restore();

  const cX = LW - 118, cY = 126;
  drawCompassNeedle(ctx, cX, cY, 34, 32, 12, 12, 2, palette.accent, palette.axisBubbleStroke, palette.axisBubbleText, 2);
  ctx.fillStyle = palette.axisBubbleText; ctx.font = font(FONT_MONO, 20); ctx.fillText('N', cX, cY - 48);

  const tbW = 460, tbH = 124, tbX = LW - tbW - 60, tbY = LH - tbH - 56;
  ctx.fillStyle = palette.axisBubbleFill; ctx.strokeStyle = palette.border; ctx.lineWidth = 2;
  ctx.fillRect(tbX, tbY, tbW, tbH); ctx.strokeRect(tbX, tbY, tbW, tbH);
  drawLine(ctx, tbX, tbY + tbH * 0.5, tbX + tbW, tbY + tbH * 0.5);
  drawLine(ctx, tbX + tbW * 0.48, tbY, tbX + tbW * 0.48, tbY + tbH);
  ctx.textAlign = 'left';
  const cells: ReadonlyArray<[string, string, number, number, boolean?]> = [
    ['PROJECT', 'EEVEE RESIDENCE', tbX + 16, tbY], ['DRAWING', 'GROUND FLOOR PLAN', tbX + tbW * 0.48 + 16, tbY],
    ['SCALE', '1 : 60  ·  MM', tbX + 16, tbY + tbH * 0.5], ['SHEET', 'A-101 · 2D ⇄ 3D', tbX + tbW * 0.48 + 16, tbY + tbH * 0.5, true],
  ];
  for (const [k, v, cx, cy, acc] of cells) {
    ctx.font = font(FONT_MONO, 13); ctx.fillStyle = palette.roomArea; ctx.fillText(k, cx, cy + 20);
    ctx.font = font(FONT_MONO, 18); ctx.fillStyle = acc ? palette.accent : palette.roomTitle; ctx.fillText(v, cx, cy + 44);
  }
  const sbX = 72, sbY = LH - 84, halfM = 500 * s;
  ctx.strokeStyle = palette.axisBubbleStroke; ctx.lineWidth = 2;
  for (let m = 0; m < 3; m++) {
    ctx.fillStyle = m % 2 === 0 ? palette.wallStroke : palette.axisBubbleFill;
    ctx.fillRect(sbX + m * halfM, sbY, halfM, 10); ctx.strokeRect(sbX + m * halfM, sbY, halfM, 10);
  }
  ctx.fillStyle = palette.dimText; ctx.font = font(FONT_MONO, 16);
  ctx.fillText('0', sbX, sbY - 14); ctx.fillText('1.5 m', sbX + halfM * 3 - 24, sbY - 14);
  ctx.restore();
}

const isRugAsset = (id: string) => id.startsWith('rug') || id.endsWith('_rug');
const isOverheadItem = (item: ResolvedItem) =>
  item.asset.id.includes('wall_cabinet') || item.asset.id.includes('hood') || item.asset.id.includes('mirror') ||
  item.asset.id === 'ac_wall_indoor' || item.asset.id === 'tv_wall' || (item.asset.mountType === 'wall' && item.elevationMm >= 900);
const roundRectPath = (ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) => {
  ctx.beginPath(); ctx.roundRect(x, y, w, h, Math.max(0, Math.min(r, Math.min(w, h) * 0.5)));
};

export function drawArchitecturalItemFootprint(
  ctx: CanvasRenderingContext2D, item: ResolvedItem, toX: (v: number) => number, toY: (v: number) => number,
  sx: number, sy: number, palette: Pick<PlanPalette, 'furnFill' | 'furnStroke' | 'deviceStroke'> & Partial<Pick<PlanPalette, 'furnDetail' | 'rugStroke'>>,
): void {
  const wPx = Math.max(5, item.size.width * sx), dPx = Math.max(5, item.size.depth * sy);
  const isDevice = classifyAssetMaterialGroup(item.asset) === 'device', id = item.asset.id;
  const detail = palette.furnDetail ?? palette.furnStroke, hw = wPx * 0.5, hd = dPx * 0.5, minS = Math.min(wPx, dPx);
  const ln = (x0: number, y0: number, x1: number, y1: number) => drawLine(ctx, x0, y0, x1, y1);
  const body = (r = Math.min(6, minS * 0.08)) => { roundRectPath(ctx, -hw, -hd, wPx, dPx, r); ctx.fill(); ctx.stroke(); };
  const ellipse = (cx: number, cy: number, rx: number, ry: number, fill = false) => { ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); if (fill) ctx.fill(); ctx.stroke(); };
  const withDetail = (fn: () => void) => { ctx.save(); ctx.strokeStyle = detail; ctx.lineWidth = W.furnDetail; fn(); ctx.restore(); };

  ctx.save();
  ctx.translate(toX(item.worldCenterMm.x), toY(item.worldCenterMm.z)); ctx.rotate(-item.rotationRad);
  ctx.fillStyle = palette.furnFill; ctx.strokeStyle = isDevice ? palette.deviceStroke : palette.furnStroke;
  ctx.lineWidth = isDevice ? W.device : W.furn; ctx.lineJoin = 'round';

  if (isRugAsset(id)) {
    ctx.strokeStyle = palette.rugStroke ?? detail; ctx.lineWidth = W.rug;
    if (id.includes('round')) { ellipse(0, 0, hw, hd); ellipse(0, 0, Math.max(1, hw - 14), Math.max(1, hd - 14)); }
    else { ctx.strokeRect(-hw, -hd, wPx, dPx); ctx.strokeRect(-hw + 12, -hd + 12, Math.max(1, wPx - 24), Math.max(1, dPx - 24)); }
  } else if (isOverheadItem(item)) {
    ctx.fillStyle = 'rgba(0,0,0,0)'; ctx.strokeStyle = detail; ctx.lineWidth = W.furnDetail; ctx.setLineDash([8, 6]);
    ctx.strokeRect(-hw, -hd, wPx, dPx); if (id.includes('wall_cabinet')) ln(-hw, -hd, hw, hd); ctx.setLineDash([]);
  } else if (id === 'plant_potted' || id === 'potted_plant' || id === 'courtyard_tree' || id.includes('planter') || id.includes('plant')) {
    ellipse(0, 0, hw, hd, true);
    withDetail(() => {
      for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2 + 0.3; ln(Math.cos(a) * hw * 0.22, Math.sin(a) * hd * 0.22, Math.cos(a) * hw * 0.8, Math.sin(a) * hd * 0.8); }
      ellipse(0, 0, hw * 0.22, hd * 0.22);
    });
  } else if (id.includes('bathtub')) {
    body(minS * 0.18);
    withDetail(() => {
      roundRectPath(ctx, -hw + minS * 0.12, -hd + minS * 0.12, wPx - minS * 0.24, dPx - minS * 0.24, minS * 0.34); ctx.stroke();
      const r = Math.max(1.5, minS * 0.05); ellipse(wPx > dPx ? hw - minS * 0.3 : 0, wPx > dPx ? 0 : hd - minS * 0.3, r, r);
    });
  } else if (id.startsWith('staircase_')) {
    ctx.fillRect(-hw, -hd, wPx, dPx); ctx.strokeRect(-hw, -hd, wPx, dPx);
    withDetail(() => { for (let i = 1; i < 10; i++) ln(-hw, -hd + (dPx / 10) * i, hw, -hd + (dPx / 10) * i); });
  } else if (id.startsWith('bed_')) {
    body(Math.min(8, minS * 0.04));
    const single = id === 'bed_single' || wPx < 1300 * sx, pD = Math.min(dPx * 0.13, 300 * sy), pY = -hd + Math.min(dPx * 0.05, 70 * sy);
    withDetail(() => {
      for (const [px, pw] of single ? [[-wPx * 0.36, wPx * 0.72]] : [[-wPx * 0.42, wPx * 0.38], [wPx * 0.04, wPx * 0.38]]) { roundRectPath(ctx, px, pY, pw, pD, pD * 0.35); ctx.stroke(); }
      const fY = pY + pD + dPx * 0.06; ln(-hw, fY, hw, fY); ln(hw - wPx * 0.28, fY, hw, Math.min(hd, fY + wPx * 0.28));
    });
  } else if (id.includes('sofa')) {
    if (id.includes('curved')) {
      const t = Math.min(dPx * 0.55, 620 * sy);
      ctx.beginPath(); ctx.ellipse(0, hd, hw, dPx, 0, Math.PI, Math.PI * 2); ctx.ellipse(0, hd, Math.max(1, hw - t), Math.max(1, dPx - t), 0, Math.PI * 2, Math.PI, true);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      withDetail(() => { ctx.beginPath(); ctx.ellipse(0, hd, Math.max(1, hw - t * 0.36), Math.max(1, dPx - t * 0.36), 0, Math.PI * 1.04, Math.PI * 1.96); ctx.stroke(); });
    } else {
      body(Math.min(10, minS * 0.1));
      const back = Math.min(dPx * 0.24, 220 * sy), arm = Math.min(wPx * 0.1, 200 * sx);
      withDetail(() => {
        ln(-hw + arm, -hd + back, hw - arm, -hd + back); ln(-hw + arm, -hd + back, -hw + arm, hd); ln(hw - arm, -hd + back, hw - arm, hd);
        const seats = id.includes('l_shape') || wPx > 1900 * sx ? 3 : 2;
        for (let k = 1; k < seats; k++) { const x = -hw + arm + ((wPx - arm * 2) / seats) * k; ln(x, -hd + back, x, hd - dPx * 0.06); }
        if (id.includes('l_shape')) ln(hw - arm - (wPx - arm * 2) / 3, hd - dPx * 0.06, hw - arm, hd - dPx * 0.06);
      });
    }
  } else if (id.includes('toilet')) {
    const tD = dPx * 0.28; roundRectPath(ctx, -hw, -hd, wPx, tD, 4); ctx.fill(); ctx.stroke();
    ellipse(0, -hd + tD + (dPx - tD) * 0.46, hw * 0.82, (dPx - tD) * 0.5, true);
    withDetail(() => ellipse(0, -hd + tD + (dPx - tD) * 0.5, hw * 0.52, (dPx - tD) * 0.32));
  } else if (id.includes('vanity') || id === 'home_sink' || id === 'utility_sink') {
    body(4); const bs = id.includes('double') ? [-wPx * 0.25, wPx * 0.25] : [0];
    withDetail(() => { for (const bx of bs) ellipse(bx, dPx * 0.06, Math.min(hw * (bs.length > 1 ? 0.36 : 0.62), 240 * sx), dPx * 0.3); });
  } else if (id.includes('stove')) {
    body(3);
    withDetail(() => { const r = Math.min(wPx * 0.11, dPx * 0.17), cx = Math.min(wPx * 0.22, 200 * sx); for (const [x, y] of [[-cx, -dPx * 0.18], [cx, -dPx * 0.18], [-cx, dPx * 0.2], [cx, dPx * 0.2]]) ellipse(x, y, r, r); });
  } else if (id.includes('sink')) {
    body(3); withDetail(() => { roundRectPath(ctx, -Math.min(hw * 0.6, 380 * sx), -dPx * 0.28, Math.min(wPx * 0.6, 760 * sx), dPx * 0.56, 8); ctx.stroke(); });
  } else if (id.includes('fridge')) {
    body(3); withDetail(() => { ln(0, -hd, 0, hd); ln(-hw, -hd + dPx * 0.14, hw, -hd + dPx * 0.14); });
  } else if (id.includes('washer') || id.includes('dryer')) {
    body(4); withDetail(() => ellipse(0, dPx * 0.04, minS * 0.32, minS * 0.32));
  } else if (id.includes('shower')) {
    body(2); withDetail(() => { ln(-hw, -hd, hw, hd); ln(hw, -hd, -hw, hd); const r = Math.max(2, minS * 0.06); ellipse(0, 0, r, r, true); });
  } else if (id.includes('wardrobe') || id.includes('closet') || id.includes('cloak')) {
    body(2);
    withDetail(() => {
      const ax = wPx >= dPx; ctx.setLineDash([10, 6]); if (ax) ln(-hw + 10, 0, hw - 10, 0); else ln(0, -hd + 10, 0, hd - 10); ctx.setLineDash([]);
      const n = Math.max(3, Math.round((ax ? wPx : dPx) / 60));
      for (let k = 1; k < n; k++) { const u = -0.5 + k / n; if (ax) ln(u * wPx - 6, -dPx * 0.2, u * wPx + 6, dPx * 0.2); else ln(-wPx * 0.2, u * dPx - 6, wPx * 0.2, u * dPx + 6); }
    });
  } else if (id.includes('tall') || id.includes('entry_cabinet') || (id.includes('cabinet') && !id.includes('base'))) {
    body(2); withDetail(() => { ln(-hw, -hd, hw, hd); ln(hw, -hd, -hw, hd); });
  } else if (id.includes('round')) {
    ellipse(0, 0, hw, hd, true); if (id.includes('set')) withDetail(() => ellipse(0, 0, hw * 0.55, hd * 0.55));
  } else if (id.includes('chair') || id.includes('stool') || id.includes('lounger')) {
    if (id.includes('stool')) ellipse(0, 0, hw, hd, true);
    else {
      body(minS * 0.2);
      withDetail(() => {
        roundRectPath(ctx, -hw + minS * 0.1, -hd + minS * 0.06, wPx - minS * 0.2, Math.max(2, dPx * 0.16), 3); ctx.stroke();
        if (id.includes('armchair')) { ln(-hw + wPx * 0.16, -hd + dPx * 0.22, -hw + wPx * 0.16, hd - minS * 0.1); ln(hw - wPx * 0.16, -hd + dPx * 0.22, hw - wPx * 0.16, hd - minS * 0.1); }
      });
    }
  } else if (id === 'floor_lamp') {
    ellipse(0, 0, hw, hd, true); withDetail(() => { ln(-hw * 0.6, 0, hw * 0.6, 0); ln(0, -hd * 0.6, 0, hd * 0.6); });
  } else if (id.includes('car_')) {
    const ax = wPx >= dPx; body(minS * 0.32);
    withDetail(() => { const len = ax ? wPx : dPx; for (const f of [-0.18, 0.24]) if (ax) ln(f * len, -hd + dPx * 0.12, f * len, hd - dPx * 0.12); else ln(-hw + wPx * 0.12, f * len, hw - wPx * 0.12, f * len); });
  } else if (id.includes('tv_console') || id.includes('console')) {
    body(3); withDetail(() => ln(-hw + 8, -hd + dPx * 0.3, hw - 8, -hd + dPx * 0.3));
  } else if (id.includes('table') || id.includes('desk') || id.includes('island')) {
    body(Math.min(8, minS * 0.06)); if (id.includes('island') || id.includes('combo')) withDetail(() => ln(-hw, 0, hw, 0));
  } else if (id.includes('nightstand')) {
    body(3); withDetail(() => ellipse(0, 0, minS * 0.26, minS * 0.26));
  } else {
    body(isDevice ? Math.min(4, minS * 0.2) : Math.min(5, minS * 0.06));
  }
  ctx.restore();
}
