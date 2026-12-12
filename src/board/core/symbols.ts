import { clamp, rotatedAabb } from './geometry'
import { polylineBounds, stripPathOf } from './light-strip-path'
import { effectiveLabelSize, effectiveStripWidthScale, sheetSymbolScaleFactor } from './scale'
import type { Box, IconStyle, LookOptions, SymbolObj, ViewSettings } from './types'

/**
 * 符号图形：图片（大 / 小两档）、主体宽高（长边 = 1）、图片四周留白（相对主体长边）。
 * - fit = contain 时按原比例放进主体框（产品照片）；缺省 stretch，与现有 PNG 图标一致。
 * - geom 用来覆盖「主体比例」：CAD 线稿和产品照片本身是 1:1，但线形灯具必须保持细长比例，
 *   这时把默认风格的 gw/gh 带过来，几何按默认图标算，图形本身仍按自己的方框画。
 */
export type SymbolArt = {
  src: string
  srcSm: string
  gw: number
  gh: number
  pad: number
  fit?: 'stretch' | 'contain'
  geom?: { gw: number; gh: number }
}

/** 主体比例：有覆盖就用覆盖，否则用图形自己的（CAD / 照片不动线形灯具的比例） */
const artGeom = (art: SymbolArt) => art.geom ?? { gw: art.gw, gh: art.gh }

/** SVG <image> 的 preserveAspectRatio：默认拉伸（现有 PNG 就是按主体框定死的） */
export const artAspectRatio = (art: SymbolArt) => (art.fit === 'contain' ? 'xMidYMid meet' : 'none')

/** 系统包对一个符号的解释：名称、颜色、平面符号图形、实心标记 */
export type SymbolLook = {
  /** 图例 / 统计用的分组键（同一个键算同一种设备） */
  key: string
  name: string
  color: string
  /** 平面符号图形；null 表示这个风格下没有图形，画布退回实心标记 */
  art: SymbolArt | null
  marker: string | null
  /** 角标（如开关的键数） */
  badge?: string
  /** 线形灯具：未标定时按长度示意 */
  linear?: boolean
  /** 设备类型相对显示比例（默认 1.0；与 view.symbolSize 相乘，真实尺寸模式不变） */
  scale?: number
}

/**
 * 全品类设备视觉主次分级相对缩放系数（Issue #506）：
 * - 视觉主体（主灯）：pendant-light 1.35、ceiling-light 1.20、panel-light 1.15；
 * - 常规结构设备：wall-light 0.85、窗帘/网关/摄像头/门锁/中控屏/空调等 0.85–1.00；
 * - 精致小件（根治大平层开关与传感器压房）：
 *   开关面板（switch*：0.68）、全部传感器（0.65）、插座（0.65）、筒灯（0.60）、射灯（0.64）。
 * 与标尺比例系数 sheetSymbolScaleFactor(mmPerUnit) 及右上角「小/中/大」档位正交相乘；
 * 真实尺寸 real && sizeCm && mmPerUnit 模式保持物理精确换算不叠加此系数。
 */
export const DEVICE_SYMBOL_SCALE: Readonly<Record<string, number>> = {
  // 视觉主体
  'pendant-light': 1.35,
  'ceiling-light': 1.2,
  'panel-light': 1.15,
  // 常规结构设备
  'wall-light': 0.85,
  'track-light': 1,
  'other-light': 1,
  'curtain-track': 0.92,
  gateway: 0.92,
  'touch-panel': 0.9,
  speaker: 0.88,
  'smart-lock': 0.92,
  doorbell: 0.85,
  camera: 1,
  'ac-router': 0.92,
  'ceiling-ap': 0.92,
  'ap-node': 0.88,
  'network-panel': 0.85,
  'vrf-controller': 0.9,
  'garage-door-ctrl': 0.92,
  'ev-charger': 0.95,
  // 精致小件：开关、传感器、插座、筒灯、射灯
  'switch-1': 0.68,
  'switch-2': 0.68,
  'switch-3': 0.68,
  'switch-4': 0.68,
  'motion-sensor': 0.65,
  'smoke-sensor': 0.65,
  'water-sensor': 0.65,
  'temp-sensor': 0.65,
  'contact-sensor': 0.65,
  socket: 0.65,
  'socket-double': 0.65,
  'socket-usb': 0.65,
  downlight: 0.6,
  spotlight: 0.64,
}

export function deviceSymbolScale(deviceType: string | null | undefined): number {
  if (!deviceType) return 1
  const s = DEVICE_SYMBOL_SCALE[deviceType]
  if (typeof s === 'number' && s > 0) return s
  if (deviceType.startsWith('switch')) return 0.68
  if (deviceType.endsWith('-sensor')) return 0.65
  if (deviceType.startsWith('socket')) return 0.65
  return 1
}

/** 固定显示尺寸的默认大小（场景单位，图形长边；标准图纸宽 1200） */
export const DEFAULT_SYMBOL_SIZE = 28
export const SYMBOL_SIZES = [
  { value: 22, label: '小' },
  { value: 28, label: '中' },
  { value: 36, label: '大' },
] as const
/**
 * 点位 → 产品照片地址的查表函数。可选：画布不传时 photo 风格一律回退默认图标，
 * 所以方案页、打印、导出这些没有产品列表的渲染路径不用改签名。
 */
export type ProductImageLookup = (productId: string) => string | null | undefined

/** 设备类型 → 项目默认型号（ProjectDefaults）。只读，不写回项目数据 */
export type DeviceDefaults = Readonly<Record<string, string | undefined>>

/**
 * 一个点位在实拍风格下该用哪个产品的照片：
 * 1. 点位自己带的 data.productId（AI / 历史数据可能有）；
 * 2. 否则按设备类型取项目默认型号（新建点位只写 deviceType，靠这一条才有照片）；
 * 3. 都没有 → null，回退默认图标。
 */
export function productIdForPoint(
  o: Pick<SymbolObj, 'data'>,
  defaults?: DeviceDefaults | null,
): string | null {
  const own = typeof o.data.productId === 'string' && o.data.productId ? o.data.productId : null
  if (own) return own
  const dt = typeof o.data.deviceType === 'string' ? o.data.deviceType : null
  const fallback = dt && defaults ? defaults[dt] : null
  return typeof fallback === 'string' && fallback ? fallback : null
}

/**
 * 为一个点位生成 look 的附加选项：风格来自视图设置，产品照片来自可选的产品表。
 * 产品按「点位 productId → 设备类型默认型号」取，再查照片；
 * 只有 photo 风格才去查表，其余风格不碰产品数据。
 */
export function lookOptionsFor(
  o: Pick<SymbolObj, 'data'>,
  iconStyle: IconStyle | undefined,
  products?: ProductImageLookup | null,
  defaults?: DeviceDefaults | null,
): LookOptions {
  const style = iconStyle ?? 'default'
  if (style !== 'photo' || !products) return { iconStyle: style }
  const id = productIdForPoint(o, defaults)
  return { iconStyle: style, productImage: id ? (products(id) ?? null) : null }
}

/** 实心标记在默认大小时的直径（与旧版点位图一致） */
export const MARKER_BASE = 24
export const LABEL_SIZE = 9
export const LABEL_GAP = 1.5

export type SymbolGeom = {
  /** 主体显示宽高（未旋转） */
  w: number
  h: number
  /** 是否按真实尺寸 */
  real: boolean
  /** 图片（含留白）宽高 */
  imgW: number
  imgH: number
  /** 旋转后的外接框 */
  aabb: Box
  /** 代号文字基线 */
  labelY: number
  /** 随图纸比例联动的代号字号 */
  labelSize: number
  /** 当前图纸标尺联动缩放系数（未标定为 1.0） */
  scaleFactor: number
  marker: boolean
}

/**
 * 符号的显示尺寸：
 * - 「标记」样式：按设备分级 × 标尺联动缩放的圆形标记；
 * - 按真实尺寸且图纸已标定：sizeCm 换算成场景单位（宽 × 深，深为 null 时宽 = 图形长边），不叠加比例联动系数；
 * - 其余固定显示尺寸（NTS）：view.symbolSize × 设备主次系数 × 标尺联动系数；线形灯具按长度示意（60cm 起，最长 5 倍）。
 */
export function symbolGeom(
  o: Pick<SymbolObj, 'x' | 'y' | 'angle' | 'sizeCm' | 'real'> & { data?: Record<string, unknown> },
  look: SymbolLook,
  view: Pick<ViewSettings, 'symbolStyle' | 'symbolSize'>,
  mmPerUnit: number | null,
): SymbolGeom {
  const scaleFactor = sheetSymbolScaleFactor(mmPerUnit)
  const labelSize = effectiveLabelSize(mmPerUnit, LABEL_SIZE)
  const stripWidthScale = effectiveStripWidthScale(mmPerUnit)

  // 折线发光灯带（选项 A）：携带 data.path (>=2 顶点) 时按折线包络计算外接框与代号位置
  const stripPath = stripPathOf(o)
  if (stripPath) {
    const aabb = polylineBounds(stripPath, 6 * stripWidthScale)
    return {
      w: aabb.w,
      h: aabb.h,
      real: Boolean(mmPerUnit),
      imgW: aabb.w,
      imgH: aabb.h,
      aabb,
      labelY: o.y + 8 * stripWidthScale + LABEL_GAP + labelSize * 0.82,
      labelSize,
      scaleFactor,
      marker: false,
    }
  }

  // 矢量图标（CAD）也带 art（内联 data URL），所以这里不需要单独分支
  const art = look.art
  const marker = view.symbolStyle === 'marker' || !art
  const scale = typeof look.scale === 'number' && look.scale > 0 ? look.scale : 1
  let w: number
  let h: number
  let real = false
  let pad = 0
  if (marker) {
    w = h = MARKER_BASE * (view.symbolSize / DEFAULT_SYMBOL_SIZE) * scale * scaleFactor
  } else {
    // 线形灯具在 CAD / 照片风格下带 geom 覆盖，仍然按默认图标的细长比例落图
    const { gw, gh } = artGeom(art!)
    pad = art!.pad
    if (o.real && o.sizeCm && mmPerUnit) {
      real = true
      const [wc, hc] = o.sizeCm
      const W = (wc * 10) / mmPerUnit
      if (hc == null) {
        w = W * gw
        h = W * gh
      } else {
        const k = Math.min(W / gw, (hc * 10) / mmPerUnit / gh)
        w = gw * k
        h = gh * k
      }
    } else {
      let L = view.symbolSize * scale * scaleFactor
      if (look.linear && o.sizeCm) L *= clamp(o.sizeCm[0] / 60, 1, 5)
      w = L * gw
      h = L * gh
    }
  }
  const L = Math.max(w, h)
  const imgW = w + 2 * pad * L
  const imgH = h + 2 * pad * L
  // 标记样式不旋转（实心圆标记转了没有意义）
  const aabb = rotatedAabb({ x: o.x, y: o.y }, w, h, marker ? 0 : o.angle)
  return {
    w,
    h,
    real,
    imgW,
    imgH,
    aabb,
    labelY: aabb.y + aabb.h + LABEL_GAP + labelSize * 0.82,
    labelSize,
    scaleFactor,
    marker,
  }
}

/** 代号文字宽度（估算：中日韩字符 1 em，其余 0.62 em） */
export const textWidth = (text: string, size: number) =>
  [...text].reduce((w, ch) => w + (/[\u0000-\u00ff]/.test(ch) ? size * 0.62 : size), 0)

export const labelBox = (o: Pick<SymbolObj, 'x' | 'code'>, g: SymbolGeom): Box => {
  const ls = g.labelSize || LABEL_SIZE
  const w = textWidth(o.code, ls) + 2
  return { x: o.x - w / 2, y: g.labelY - ls * 0.85, w, h: ls * 1.1 }
}
