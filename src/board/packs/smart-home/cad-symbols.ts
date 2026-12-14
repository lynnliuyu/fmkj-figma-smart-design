/**
 * CAD 图标风格：按国标 GB/T 4728 常用画法用矢量画的 30 个设备符号（32×32 viewBox，线性灯具 160×6）。
 */
import type { SymbolKey } from '@/lib/device-types'

export const CAD_VIEW_BOX = '0 0 32 32'
export const CAD_STROKE = '#1f2937'
export const CAD_STROKE_WIDTH = 2

type CadShape =
  | { t: 'path'; d: string; fill?: string }
  | { t: 'circle'; cx: number; cy: number; r: number; fill?: string }
  | { t: 'line'; x1: number; y1: number; x2: number; y2: number }

const circle = (cx: number, cy: number, r: number, fill = 'none'): CadShape => ({
  t: 'circle',
  cx,
  cy,
  r,
  fill,
})
const line = (x1: number, y1: number, x2: number, y2: number): CadShape => ({
  t: 'line',
  x1,
  y1,
  x2,
  y2,
})
const path = (d: string, fill = 'none'): CadShape => ({ t: 'path', d, fill })

const keyMarks = (n: number): CadShape[] =>
  n <= 1
    ? [path('M9 22 L23 10')]
    : Array.from({ length: n }, (_, i) => {
        const x = 9 + (i * 12) / (n - 1)
        return path(`M${x} 22 L${x + 5} 17`)
      })

const BOX = path('M6 6 H26 V26 H6 Z')

const CAD: Record<SymbolKey, CadShape[]> = {
  switch: [BOX, ...keyMarks(1)],
  socket: [path('M6 22 A10 10 0 0 1 26 22'), line(6, 22, 26, 22), line(16, 8, 16, 22)],
  'socket-double': [
    path('M4 22 A6 6 0 0 1 16 22'),
    path('M16 22 A6 6 0 0 1 28 22'),
    line(4, 22, 28, 22),
  ],
  'socket-usb': [
    path('M6 24 A10 10 0 0 1 26 24'),
    line(6, 24, 26, 24),
    path('M12 10 H20 V16 H12 Z'),
    line(16, 16, 16, 20),
  ],
  downlight: [circle(16, 16, 9), line(9, 16, 23, 16), line(16, 9, 16, 23)],
  spotlight: [circle(12, 12, 6), line(17, 17, 27, 27), line(21, 15, 27, 21)],
  'track-light': [
    line(3, 9, 29, 9),
    line(10, 9, 10, 17),
    circle(10, 22, 4),
    line(22, 9, 22, 17),
    circle(22, 22, 4),
  ],
  // 双环吸顶灯（大外环 + 内柔光环 + 4 向外刻度，与筒灯/主吊灯一眼区分）
  'ceiling-light': [
    circle(16, 16, 12),
    circle(16, 16, 7),
    line(16, 2, 16, 4),
    line(16, 28, 16, 30),
    line(2, 16, 4, 16),
    line(28, 16, 30, 16),
  ],
  // 俯视主吊灯（中心实心吊杆点 + 8 向星芒灯臂与端头灯碗短杠，大户型秒锁定）
  'pendant-light': [
    path(
      'M14.5 13.5 L17.5 13.5 L18.5 14.5 L18.5 17.5 L17.5 18.5 L14.5 18.5 L13.5 17.5 L13.5 14.5 Z',
      CAD_STROKE,
    ),
    line(16, 3, 16, 13),
    line(16, 19, 16, 29),
    line(3, 16, 13, 16),
    line(19, 16, 29, 16),
    line(13.5, 3, 18.5, 3),
    line(13.5, 29, 18.5, 29),
    line(3, 13.5, 3, 18.5),
    line(29, 13.5, 29, 18.5),
    line(7, 7, 13.5, 13.5),
    line(25, 7, 18.5, 13.5),
    line(7, 25, 13.5, 18.5),
    line(25, 25, 18.5, 18.5),
  ],
  // 现代极简上下洗墙壁灯（靠墙细背板 + 支架 + 圆角灯体 + 上下对称柔光弧线）
  'wall-light': [
    line(6, 4, 6, 28),
    line(6, 16, 13, 16),
    path('M15 10 H23 Q25 10 25 12 V20 Q25 22 23 22 H15 Q13 22 13 20 V12 Q13 10 15 10 Z'),
    path('M13 6 Q19 2.5 25 6'),
    path('M13 26 Q19 29.5 25 26'),
  ],
  'panel-light': [path('M4 9 H28 V23 H4 Z'), line(4, 9, 28, 23)],
  // 建筑 CAD 灯带（双平行线 + 起止垂直封头 + 短斜节）
  'light-strip': [
    line(3, 13, 29, 13),
    line(3, 19, 29, 19),
    line(3, 9, 3, 23),
    line(29, 9, 29, 23),
    line(9, 19, 12, 13),
    line(15, 19, 18, 13),
    line(21, 19, 24, 13),
  ],
  'other-light': [circle(16, 13, 8), path('M11 21 H21 V25 H11 Z'), line(13, 27, 19, 27)],
  'touch-panel': [
    path('M5 6 H27 V26 H5 Z'),
    path('M9 10 H12 M9 10 V13'),
    path('M23 22 H20 M23 22 V19'),
  ],
  'contact-sensor': [
    path('M4 12 H12 V20 H4 Z'),
    path('M28 12 H20 V20 H28 Z'),
    path('M14 16 A2 2 0 0 1 18 16'),
  ],
  'motion-sensor': [BOX, circle(16, 11, 3), path('M16 14 V22 L11 27 M16 22 L21 27')],
  'smoke-sensor': [BOX, circle(16, 18, 4), path('M16 12 V8 M11 13 V10 M21 13 V10')],
  'water-sensor': [BOX, path('M6 18 Q9 14 12 18 T18 18 T24 18')],
  'temp-sensor': [BOX, line(16, 8, 16, 19), circle(16, 22, 3)],
  lock: [path('M8 16 H24 V27 H8 Z'), path('M12 16 V11 A4 4 0 0 1 20 11 V16'), circle(16, 21, 2)],
  doorbell: [path('M8 25 V14 A8 8 0 0 1 24 14 V25 Z'), circle(16, 18, 2.5)],
  camera: [path('M5 10 H21 V20 H5 Z'), circle(24, 16, 4), line(5, 15, 3, 26)],
  curtain: [line(3, 7, 29, 7), path('M8 7 V26 M24 7 V26'), path('M8 12 H4 M24 12 H28')],
  hub: [path('M6 10 H20 M15 5 L20 10 L15 15'), path('M26 22 H12 M17 17 L12 22 L17 27')],
  speaker: [path('M10 8 H22 V26 H10 Z'), path('M24 12 A6 6 0 0 1 24 20'), line(13, 20, 19, 20)],
  router: [
    path('M5 20 H27 V26 H5 Z'),
    line(9, 20, 6, 8),
    line(23, 20, 26, 8),
    line(16, 20, 16, 11),
  ],
  mesh: [circle(16, 16, 4), line(16, 12, 16, 5), line(12, 18, 6, 24), line(20, 18, 26, 24)],
  data: [path('M5 7 H27 V25 H5 Z'), path('M11 11 H21 L19 16 H13 Z'), line(13, 21, 19, 21)],
  'ac-wall': [
    path('M5 8 H27 V24 H5 Z'),
    line(16, 16, 16, 10),
    line(16, 16, 11, 19),
    line(16, 16, 21, 19),
  ],
  other: [BOX, path('M13 13 A3 3 0 1 1 19 13 Q19 16 16 17 V19')],
}

const LINEAR_VIEW_BOX = '0 0 160 6'
const LINEAR_TABLE: Record<string, CadShape[]> = {
  'track-light': [
    line(2, 1, 158, 1),
    line(2, 5, 158, 5),
    ...Array.from({ length: 7 }, (_, i) => line(16 + i * 21, 0, 16 + i * 21, 6)),
  ],
  'light-strip': [
    line(2, 1.4, 158, 1.4),
    line(2, 4.6, 158, 4.6),
    line(2, 0.5, 2, 5.5),
    line(158, 0.5, 158, 5.5),
    ...Array.from({ length: 12 }, (_, i) => line(12 + i * 12, 4.6, 16 + i * 12, 1.4)),
  ],
  'other-light': [line(2, 2, 158, 2), line(2, 4, 158, 4), line(2, 1, 2, 5), line(158, 1, 158, 5)],
}

type CadShapeFamily = 'round-head' | 'wall-slim' | 'spot-head' | 'semi-wall' | 'spot'

/**
 * 含圆弧图元且落图框偏离画幅 > 10%（|boxW/boxH ÷ viewBoxW/viewBoxH − 1| > 0.10）的灯具族按目标画幅生成。
 */
const SHAPE_FAMILY: Record<string, CadShapeFamily> = {
  'floor-arc-lamp': 'round-head',
  'wall-slim': 'wall-slim',
  'swing-arm': 'wall-slim',
  vanity: 'wall-slim',
  'wall-half': 'semi-wall',
  picture: 'semi-wall',
  'wall-round': 'semi-wall',
  'recessed-wall': 'semi-wall',
  'track-head': 'spot-head',
  'spot-recessed': 'spot',
  'spot-recessed-square': 'spot',
  'spot-surface': 'spot',
  'spot-surface-square': 'spot',
}

const TABLE = CAD as Record<string, CadShape[]>

export const cadSymbol = (key: SymbolKey | string): CadShape[] | null => TABLE[key] ?? null

export function cadShapes(key: SymbolKey | string, switchKeys?: number): CadShape[] | null {
  if (key === 'switch' && switchKeys && switchKeys > 1) return [BOX, ...keyMarks(switchKeys)]
  return cadSymbol(key)
}

const esc = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

const attrs = (fill?: string, stroke: number = CAD_STROKE_WIDTH) =>
  `fill="${fill ?? 'none'}" stroke="${CAD_STROKE}" stroke-width="${+stroke.toFixed(2)}" stroke-linecap="round" stroke-linejoin="round"`

const renderShapes = (shapes: CadShape[], stroke: number = CAD_STROKE_WIDTH) =>
  shapes
    .map((s) =>
      s.t === 'path'
        ? `<path d="${esc(s.d)}" ${attrs(s.fill, stroke)}/>`
        : s.t === 'circle'
          ? `<circle cx="${s.cx}" cy="${s.cy}" r="${s.r}" ${attrs(s.fill, stroke)}/>`
          : `<line x1="${s.x1}" y1="${s.y1}" x2="${s.x2}" y2="${s.y2}" ${attrs(undefined, stroke)}/>`,
    )
    .join('')

export const cadSymbolBody = (key: SymbolKey | string): string => {
  const shapes = cadSymbol(key)
  return shapes ? renderShapes(shapes) : ''
}

export const cadSymbolBodyForKey = (key: SymbolKey | string, switchKeys?: number): string => {
  const shapes = cadShapes(key, switchKeys)
  return shapes ? renderShapes(shapes) : ''
}

export const cadLinearBody = (key: SymbolKey | string): string => {
  const shapes = LINEAR_TABLE[key]
  return shapes ? renderShapes(shapes) : ''
}

function proportionedBody(
  family: CadShapeFamily,
  gw: number,
  gh: number,
): { shapes: CadShape[]; W: number; H: number } | null {
  const W = 100
  const H = (W * gh) / gw
  const r = Math.min(W, H) * 0.26
  switch (family) {
    case 'round-head': {
      const cx = W / 2
      const cy = Math.min(H * 0.5, W * 0.5)
      const baseY = H * 0.9
      return {
        W,
        H,
        shapes: [
          circle(cx, cy, r),
          line(cx, cy + r, cx, baseY),
          line(W * 0.2, baseY, W * 0.8, baseY),
        ],
      }
    }
    case 'wall-slim': {
      const R = Math.min(W * 0.3, H * 0.12)
      const wallX = W * 0.16
      const top = H * 0.16
      return {
        W,
        H,
        shapes: [
          line(wallX, H * 0.04, wallX, H * 0.96),
          path(`M${wallX} ${top} A${R} ${R} 0 0 1 ${wallX} ${top + 2 * R} Z`),
          line(wallX + R, top + R, W * 0.92, top + R),
          line(W * 0.92, top + R, W * 0.92, H * 0.9),
        ],
      }
    }
    case 'spot-head': {
      const cx = W / 2
      const cy = H * 0.62
      return {
        W,
        H,
        shapes: [
          circle(cx, cy, r),
          line(cx, H * 0.16, cx, cy - r),
          line(W * 0.2, H * 0.16, W * 0.8, H * 0.16),
        ],
      }
    }
    case 'semi-wall': {
      const R = Math.min(W, H) * 0.46
      const wallX = W * 0.1
      const cy = H / 2
      return {
        W,
        H,
        shapes: [
          line(wallX, H * 0.04, wallX, H * 0.96),
          path(`M${wallX} ${cy - R} A${R} ${R} 0 0 1 ${wallX} ${cy + R} Z`),
        ],
      }
    }
    case 'spot':
      return {
        W,
        H,
        shapes: [
          circle(W * 0.375, H * 0.375, Math.min(W, H) * 0.1875),
          line(W * 0.531, H * 0.531, W * 0.844, H * 0.844),
          line(W * 0.656, H * 0.469, W * 0.844, H * 0.656),
        ],
      }
    default:
      return null
  }
}

/** 保持落图视觉线宽与 32×32 图例一致（max/16），极端扁长时夹在短边 40%。 */
const strokeFor = (W: number, H: number) => Math.min(Math.max(W, H) / 16, Math.min(W, H) / 2.5)

export function cadProportionedBody(
  familyId: string,
  gw: number,
  gh: number,
): { body: string; viewBox: string } | null {
  const family = SHAPE_FAMILY[familyId]
  const art = family ? proportionedBody(family, gw, gh) : null
  if (!art) return null
  const fmt = (n: number) => +n.toFixed(3)
  return {
    body: renderShapes(art.shapes, strokeFor(art.W, art.H)),
    viewBox: `0 0 ${fmt(art.W)} ${fmt(art.H)}`,
  }
}

export function cadArtFor(
  key: SymbolKey | string,
  switchKeys?: number,
  linear = false,
): { body: string; viewBox: string } | null {
  const slender = linear ? cadLinearBody(key) : ''
  if (slender) return { body: slender, viewBox: LINEAR_VIEW_BOX }
  const body = cadSymbolBodyForKey(key, switchKeys)
  return body ? { body, viewBox: CAD_VIEW_BOX } : null
}

export function cadSymbolSvg(key: SymbolKey | string, switchKeys?: number): string | null {
  const art = cadArtFor(key, switchKeys)
  return art
    ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${art.viewBox}">${art.body}</svg>`
    : null
}

export const CAD_SYMBOL_KEYS = Object.keys(CAD)
