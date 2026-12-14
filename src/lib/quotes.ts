/** 报价共用的取值与金额计算（服务端保存和前端编辑使用同一套算法）。 */
import { PRICE_PENDING_LABEL } from '@/lib/product-display'

export const QUOTE_STATUSES = [
  { value: 'draft', label: '草稿' },
  { value: 'sent', label: '已发送' },
  { value: 'accepted', label: '已确认' },
] as const
export type QuoteStatus = (typeof QUOTE_STATUSES)[number]['value']

/** 报价状态的徽章样式：草稿中性、已发送待客户回复（琥珀）、已确认（绿）。全站统一用这一份。 */
export const quoteStatusVariant = (v?: string | null): 'neutral' | 'warning' | 'success' =>
  v === 'accepted' ? 'success' : v === 'sent' ? 'warning' : 'neutral'

export const quoteStatusLabel = (v?: string | null) =>
  QUOTE_STATUSES.find((s) => s.value === v)?.label ?? '草稿'

export const MANUAL_QUOTE_PRODUCT_TAG = '仅限手工报价'

export type QuoteCatalogProductLike = {
  price?: number | null
  marketPrice?: number | null
  status?: string | null
  tags?: string[] | null
}

export function requiresManualQuotePrice(product?: {
  status?: string | null
  tags?: string[] | null
}) {
  return product?.status === 'inactive' && product.tags?.includes(MANUAL_QUOTE_PRODUCT_TAG) === true
}

export const isPositiveQuotePrice = (price: unknown): price is number =>
  typeof price === 'number' && Number.isFinite(price) && price > 0

/**
 * 判断目录商品是否具备有效正售价（> 0）：
 * 产品库中售价为空或 <= 0 表示「待查价」而非「0 元免费」。
 */
export function hasCatalogPositivePrice(product?: QuoteCatalogProductLike | null): boolean {
  return Boolean(product && isPositiveQuotePrice(product.price))
}

/** 选型器 / 换型弹窗中的统一价格文案：手填单价 / ¥xxx.xx / 待查价（绝不把未定价商品显示成 ¥0.00）。 */
export function formatCatalogPickerPrice(product: QuoteCatalogProductLike): string {
  if (requiresManualQuotePrice(product)) return '手填单价'
  return hasCatalogPositivePrice(product) ? yuan(product.price) : PRICE_PENDING_LABEL
}

export const PENDING_QUOTE_PRICE = '待定价'
export const PENDING_QUOTE_PRICE_BADGE = '待报价'
export const PENDING_QUOTE_PRICE_NOTE = '待定价设备未计入已定价合计。'

export function deletedQuoteProductName(sku?: string | null) {
  const trimmedSku = sku?.trim()
  return (trimmedSku ? `已删除产品（${trimmedSku}）` : '已删除产品').slice(0, 200)
}

export function isPendingQuotePrice(
  row: {
    name?: unknown
    sku?: unknown
    price?: unknown
    pricePending?: unknown
    pendingPrice?: unknown
  },
  catalog: boolean | QuoteCatalogProductLike | null | undefined,
  options?: { catalogHasPositivePrice?: boolean },
) {
  // 报价行已手工填入有效正价（如 199）→ 正常计入已定价合计
  if (isPositiveQuotePrice(row.price)) return false

  // 显式待报价标记（Express 集成商留白 / 缺价兜底 / 已删除产品缺价 #417）：优先于 price: 0 判断
  if (row.pricePending === true || row.pendingPrice === true) return true

  const hasCatalogProduct = typeof catalog === 'boolean' ? catalog : Boolean(catalog)
  if (hasCatalogProduct) {
    const catalogHasPositive =
      typeof options?.catalogHasPositivePrice === 'boolean'
        ? options.catalogHasPositivePrice
        : typeof catalog === 'object' && catalog !== null
          ? hasCatalogPositivePrice(catalog)
          : true
    // 目录本身无正价（待查价商品）且报价行未填正价 → 待定价，绝不按 ¥0.00 计入报价
    if (!catalogHasPositive) return true
    // 目录本身有正价、用户手工把报价行改成 0 → 真实 0 元赠品（非待定价）；仅无效价格才算待定价
    return typeof row.price !== 'number' || !Number.isFinite(row.price) || row.price < 0
  }

  if (typeof row.price !== 'number' || !Number.isFinite(row.price) || row.price < 0) return true
  if (row.price !== 0) return false
  const name = typeof row.name === 'string' ? row.name.trim() : ''
  if (!name) return true
  const sku = typeof row.sku === 'string' ? row.sku : undefined
  if (name === deletedQuoteProductName(sku)) return true
  return /^已删除产品（.+）$/.test(name)
}

export type QuoteLine = {
  price?: number | null
  quantity?: number | null
  pricePending?: boolean | null
}
export type QuoteFee = { amount?: number | null }

const safeNonNegative = (n: unknown): number =>
  typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 0

/** 精确分币整数四舍五入，消除 `1.005 * 100 === 100.49999999999999` 等 IEEE-754 半入位漂移。 */
const toCents = (n: number): number => {
  if (!Number.isFinite(n) || n <= 0) return 0
  return Math.round(n * 100 + 1e-9)
}

export function quoteTotals(items: QuoteLine[] = [], fees: QuoteFee[] = [], discount = 0) {
  let productCents = 0
  for (const i of items) {
    if (!i || i.pricePending === true) continue
    const price = safeNonNegative(i.price)
    const qty = safeNonNegative(i.quantity)
    const lineRaw = price * qty
    if (!Number.isFinite(lineRaw) || lineRaw > Number.MAX_SAFE_INTEGER / 100) continue
    productCents += toCents(lineRaw)
  }
  let feeCents = 0
  for (const f of fees) {
    if (!f) continue
    const amount = safeNonNegative(f.amount)
    if (amount > Number.MAX_SAFE_INTEGER / 100) continue
    feeCents += toCents(amount)
  }
  const discountSafe = safeNonNegative(discount)
  const discountCents =
    discountSafe > Number.MAX_SAFE_INTEGER / 100 ? Number.MAX_SAFE_INTEGER : toCents(discountSafe)
  const totalCents = Math.max(0, productCents + feeCents - discountCents)
  return {
    productTotal: productCents / 100,
    feeTotal: feeCents / 100,
    total: totalCents / 100,
  }
}

/** 报价明细行的存储形状（字段允许为空，兼容旧数据）。 */
export type QuoteItemRow = {
  id?: string | null
  product?: string | null
  deviceType?: string | null
  image?: string | null
  name?: string | null
  shortName?: string | null
  sku?: string | null
  unit?: string | null
  price?: number | null
  quantity?: number | null
  pricePending?: boolean | null
}

/**
 * 单行局部修改：带 `id` 表示改已有行（只覆盖给出字段），不带 `id` 表示新增一行。
 * 用 `productId` 而不是 `product`，避免和存储字段混淆。
 */
export type QuoteItemEdit = {
  id?: string | null
  productId?: string | null
  name?: string | null
  shortName?: string | null
  sku?: string | null
  unit?: string | null
  price?: number | null
  quantity?: number | null
  pricePending?: boolean | null
}

/**
 * 把「局部修改」合并进现有明细：未出现在 `edits` / `removeIds` 里的行原样保留。
 *
 * 这是为了避免 `saveQuoteInput` 的全量替换语义被模型误用成「只提交改过的行」而删掉其余行。
 * 金额不在这里算：合并结果交给 `saveQuoteInput` 与集合 hook 重新合计。
 */
export function applyQuoteItemEdits(
  stored: QuoteItemRow[],
  edits: QuoteItemEdit[],
  removeIds: string[] = [],
): { ok: true; items: QuoteItemRow[] } | { ok: false; error: string } {
  const remove = new Set(removeIds.filter((id) => typeof id === 'string' && id))
  const items = stored.filter((row) => !(row.id && remove.has(row.id))).map((row) => ({ ...row }))
  const index = new Map<string, number>()
  items.forEach((row, i) => {
    if (row.id) index.set(row.id, i)
  })

  for (const [n, edit] of edits.entries()) {
    const id = typeof edit?.id === 'string' && edit.id.trim() ? edit.id.trim() : null
    if (id) {
      const i = index.get(id)
      if (i === undefined)
        return { ok: false, error: `第 ${n + 1} 处修改找不到明细行 id=${id}，请先读取最新明细` }
      const row = items[i]!
      if (edit.productId !== undefined) row.product = edit.productId
      if (edit.name !== undefined) row.name = edit.name
      if (edit.shortName !== undefined) row.shortName = edit.shortName
      if (edit.sku !== undefined) row.sku = edit.sku
      if (edit.unit !== undefined) row.unit = edit.unit
      if (edit.price !== undefined) {
        row.price = edit.price
        if (isPositiveQuotePrice(edit.price) && edit.pricePending === undefined) {
          row.pricePending = false
        }
      }
      if (edit.pricePending !== undefined) {
        row.pricePending = isPositiveQuotePrice(row.price) ? false : Boolean(edit.pricePending)
      }
      if (edit.quantity !== undefined) row.quantity = edit.quantity
      continue
    }
    // 新增行：其余字段交给 saveQuoteInput 校验（名称、单价、数量缺失会被拒绝）
    items.push({
      product: edit?.productId ?? null,
      name: edit?.name ?? null,
      shortName: edit?.shortName ?? null,
      sku: edit?.sku ?? null,
      unit: edit?.unit ?? null,
      price: edit?.price ?? null,
      quantity: edit?.quantity ?? null,
      ...(edit?.pricePending !== undefined
        ? { pricePending: isPositiveQuotePrice(edit?.price) ? false : Boolean(edit.pricePending) }
        : {}),
    })
  }

  return { ok: true, items }
}

export const yuan = (n: number | null | undefined) => {
  // NaN / Infinity 落 0，避免出现「¥NaN」这种脏输出
  const v = Number.isFinite(n) ? (n as number) : 0
  return `¥${v.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export type EmptyDraftQuoteLike = {
  status?: string | null
  items?: readonly unknown[] | null
  fees?: readonly unknown[] | null
  discount?: number | null
  total?: number | null
  productTotal?: number | null
  feeTotal?: number | null
}

/**
 * 判断一份报价是否仍为「无商品、无附加费、无优惠」的空白草稿：
 * - 空白草稿尚未形成有效报价金额，页面应展示 `—` 而非 `¥0.00`；
 * - 一旦存在任意商品行（含 0 元赠品或待定价）、附加费、优惠或正金额，或状态已发出/确认，即按真实金额格式化；
 * - 若调用方精简投影未选出 `items` 与 `fees`（两者均为 `undefined`），返回 `false` 防止误把非空草稿压成 `—`。
 */
export function isEmptyDraftQuote(quote: EmptyDraftQuoteLike): boolean {
  if ((quote.status ?? 'draft') !== 'draft') return false
  if (
    isPositiveQuotePrice(quote.total) ||
    isPositiveQuotePrice(quote.productTotal) ||
    isPositiveQuotePrice(quote.feeTotal) ||
    isPositiveQuotePrice(quote.discount)
  ) {
    return false
  }
  if (quote.items === undefined && quote.fees === undefined) return false
  const hasItems = (quote.items?.length ?? 0) > 0
  const hasFees = (quote.fees?.length ?? 0) > 0
  return !hasItems && !hasFees
}

function isExplicitPendingQuoteListItem(item: unknown): boolean {
  if (!item || typeof item !== 'object') return false
  const row = item as {
    product?: unknown
    name?: unknown
    sku?: unknown
    price?: unknown
    pricePending?: unknown
    pendingPrice?: unknown
  }
  if (isPositiveQuotePrice(row.price)) return false
  if (row.pricePending === true || row.pendingPrice === true) return true
  // 若投影中显式携带了 price 字段但值为 null / undefined / NaN / 负数，视为缺价待定价（保留精简投影 `{ id }` 不误判）
  if (
    'price' in row &&
    (typeof row.price !== 'number' || !Number.isFinite(row.price) || row.price < 0)
  ) {
    return true
  }
  if (row.product) return false
  if (typeof row.price === 'number' && row.price === 0 && typeof row.name === 'string') {
    const trimmed = row.name.trim()
    return !trimmed || trimmed === '已删除产品' || /^已删除产品（.+）$/.test(trimmed)
  }
  return false
}

/**
 * 判断一份报价是否全部由待定价/已删除缺快照项组成且无其他已定价费用：
 * 这类报价在列表与汇总处应展示「待定价」，绝不误导展示成 ¥0.00（正常 0 元赠品仍正常展示 ¥0.00）。
 */
export function isAllPendingQuote(quote: EmptyDraftQuoteLike): boolean {
  if (
    isPositiveQuotePrice(quote.total) ||
    isPositiveQuotePrice(quote.productTotal) ||
    isPositiveQuotePrice(quote.feeTotal) ||
    isPositiveQuotePrice(quote.discount)
  ) {
    return false
  }
  if (!quote.items?.length) return false
  if ((quote.fees?.length ?? 0) > 0) return false
  return quote.items.every(isExplicitPendingQuoteListItem)
}

/** 报价总额统一展示：空白草稿显示 `—`，全待定价显示「待定价」，否则按人民币格式输出。 */
export function formatQuoteTotalDisplay(
  total: number | null | undefined,
  quote: EmptyDraftQuoteLike,
): string {
  if (isEmptyDraftQuote(quote)) return '—'
  if (isAllPendingQuote(quote)) return PENDING_QUOTE_PRICE
  return yuan(total)
}
