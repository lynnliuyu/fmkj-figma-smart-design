/**
 * 产品库页面与服务端筛选共用的展示口径（纯函数 / 常量，无 React）。
 *
 * 放在 lib 里是因为「缺参考价 / 缺主图」这两个快捷筛选同时被服务端页面（算数量）
 * 和客户端抽屉（显示提示）使用，两边各抄一份早晚会不一致。
 */

export const VIEW_MODES = [
  { value: 'gallery', label: '画廊视图' },
  { value: 'list', label: '列表视图' },
] as const

export type ProductView = (typeof VIEW_MODES)[number]['value']

/** 默认画廊视图；非法值（旧书签手改）一律回落到画廊。 */
export const productViewOf = (value: string | undefined | null): ProductView =>
  value === 'list' ? 'list' : 'gallery'

export const MISSING_FILTERS = [
  { value: 'price', label: '缺参考价' },
  { value: 'image', label: '缺主图' },
] as const

export type MissingFilter = (typeof MISSING_FILTERS)[number]['value']

const MISSING_VALUES = new Set<string>(MISSING_FILTERS.map((m) => m.value))

export const isMissingFilter = (value: string): value is MissingFilter => MISSING_VALUES.has(value)

/** 缺参考价：没填电商到手价（`marketPrice`）；缺主图：没上传产品图。 */
export const matchesMissingFilter = (
  product: { marketPrice?: number | null; image: { id: string } | null },
  filters: readonly MissingFilter[],
): boolean =>
  filters.every((f) => (f === 'price' ? product.marketPrice == null : product.image == null))

/** 列表 / 卡片统一金额口径：没有价就返回 null，由调用方决定怎么温和表达。 */
export const formatYuan = (value: number | null | undefined): string | null =>
  typeof value === 'number' && Number.isFinite(value)
    ? `¥${value.toLocaleString('zh-CN', { maximumFractionDigits: 2 })}`
    : null

export const PRICE_PENDING_LABEL = '待查价'

/**
 * 时间戳：固定 `Asia/Shanghai`，保证服务端渲染与客户端 hydrate 的输出一致
 * （不写死时区时两端 ICU 可能给出不同格式，导致 hydration 报警）。
 */
export function formatStamp(iso: string | null | undefined): string {
  if (!iso || iso.startsWith('1970-')) return '暂无记录'
  try {
    return new Date(iso).toLocaleString('zh-CN', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
  } catch {
    return iso
  }
}
