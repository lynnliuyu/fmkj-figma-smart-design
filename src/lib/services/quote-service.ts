import { relId } from '@/lib/access'
import { getCatalog, getCompanyInfo, loadCatalog, type CatalogProduct } from '@/lib/cached-data'
import { DEVICE_TYPE_ORDER } from '@/lib/device-types'
import { getPayloadClient } from '@/lib/payload'
import { moduleKeyOfDeviceType, readEnabledCategoriesFromPointMap } from '@/lib/owner-planner'
import { iterateValidPointElements } from '@/lib/point-filter'
import {
  buildPointGeometryLookup,
  computeLightStripRawMetersByProduct,
  isMeterUnit,
  resolveSyncedEntryQuantity,
  type QuoteMeterPointInput,
} from '@/lib/light-strip-quote'
import {
  fillDefaultProducts,
  parseDefaults,
  pointDeviceType,
  summarizePoints,
  type PointCustomData,
} from '@/lib/point-map-items'
import type { RoomContext } from '@/plugins/smart-select/auto-select'
import {
  inferScopeFromTitle,
  inPointScope,
  isPointScope,
  type PointScope,
} from '@/lib/point-scopes'
import {
  hasCatalogPositivePrice,
  isPendingQuotePrice,
  isPositiveQuotePrice,
  QUOTE_STATUSES,
  requiresManualQuotePrice,
} from '@/lib/quotes'
import type { User } from '@/payload-types'

import {
  buildMergedSyncQuoteItems,
  formatScopedQuoteTitle,
  scopeSuffix,
  type PreservedQuoteRow,
} from './quote-sync-merge'
import { deleteDocById, finiteNum, serviceFailure, trimText } from './service-helpers'

/**
 * 报价业务规则（网页 Server Action 和小程序接口共用）。
 * 所有读写都按传入成员的权限执行（overrideAccess: false），归档、合同锁定等规则由集合 hook 保证。
 */

/** 把保存失败的原因转成可以直接显示给用户的文字。 */
export const quoteFailure = (error: unknown, fallback: string) =>
  serviceFailure('quotes', error, fallback, {
    forbidden: '没有权限修改该报价',
    notFound: '报价不存在或已被删除',
  })

/** 新报价的默认名称：「项目名 智能家居报价」，第二份起加「第 N 版」（打印报价单的标题直接用它） */
function defaultQuoteTitle(projectName: string | null | undefined, n: number) {
  const name =
    (projectName ?? '')
      .replace(/^【[^】]*】/, '')
      .trim()
      .slice(0, 80) || '项目'
  return `${name}${/智能/.test(name) ? '' : ' 智能家居'}报价${n > 1 ? ` · 第${n}版` : ''}`
}

/**
 * 与 `countScenePoints` 及前端 `extractValidPointMapPoints` 保持 100% 同源的有效点位提取：
 * 统一复用 `iterateValidPointElements` 清洗脏图元与重复 ID，并补齐房间上下文。
 */
function scopedPoints(
  pointMap: unknown,
  scope: PointScope,
  byId: Map<string, { id: string; deviceType: string | null; status?: string }>,
): { points: PointCustomData[]; meterInputs: QuoteMeterPointInput[] } {
  const entries = iterateValidPointElements(pointMap)
  if (entries.length === 0) return { points: [], meterInputs: [] }

  // 提取每个点位所属房间上下文与标尺（用于小空间吸顶灯选型护栏与灯带按米工程计价）
  const { mmPerUnitByPointId, areaByPointId } = buildPointGeometryLookup(pointMap)

  const enabledCategories = readEnabledCategoriesFromPointMap(pointMap)
  const enabledSet = enabledCategories ? new Set(enabledCategories) : null
  const out: PointCustomData[] = []
  const meterInputs: QuoteMeterPointInput[] = []
  for (const { id, customData } of entries) {
    const area = id ? areaByPointId.get(id) : undefined
    const room: RoomContext | undefined = area
      ? { areaType: area.areaType, name: area.name }
      : undefined
    const pointData: PointCustomData = room ? { ...customData, room } : customData
    const dt = pointDeviceType(pointData, byId)
    if (inPointScope(dt, scope) && (!enabledSet || enabledSet.has(moduleKeyOfDeviceType(dt)))) {
      out.push(pointData)
      meterInputs.push({
        id,
        customData: pointData,
        mmPerUnit: id ? (mmPerUnitByPointId.get(id) ?? null) : null,
        area: area ?? null,
      })
    }
  }
  return { points: out, meterInputs }
}

/** 从项目点位图按范围汇总产品并按设备类型顺序排好（生成报价、同步报价、AI 报价工具共用）。 */
export function summarizePointMapForQuote(
  pointMap: unknown,
  defaultProducts: unknown,
  platform: string | null | undefined,
  catalog: CatalogProduct[],
  scope: PointScope,
) {
  const byId = new Map(catalog.map((p) => [p.id, p]))
  const { points, meterInputs } = scopedPoints(pointMap, scope, byId)
  const roomContextsByType: Partial<Record<string, RoomContext[]>> = {}
  for (const pt of points) {
    if (!pt.room) continue
    const dt = pointDeviceType(pt, byId)
    ;(roomContextsByType[dt] ??= []).push(pt.room)
  }
  const defaults = fillDefaultProducts(
    parseDefaults(defaultProducts),
    catalog,
    platform,
    'standard',
    {
      roomContextsByType,
    },
  )
  const summary = summarizePoints(points, byId, defaults)
  const stripRawMetersByProduct = computeLightStripRawMetersByProduct({
    points: meterInputs,
    byId,
    defaults,
  })
  const entries = [...summary.products.entries()]
    .map(([id, row]) => {
      const product = byId.get(id)!
      const rawMeters = stripRawMetersByProduct.get(id)
      const meteredQty =
        rawMeters !== undefined && isMeterUnit(product.unit) ? rawMeters : undefined
      return {
        p: product,
        row:
          rawMeters !== undefined
            ? {
                ...row,
                meters: rawMeters,
                ...(meteredQty !== undefined ? { quantity: meteredQty } : {}),
              }
            : row,
      }
    })
    .sort(
      (a, b) =>
        DEVICE_TYPE_ORDER.indexOf(a.p.deviceType ?? a.row.deviceType) -
        DEVICE_TYPE_ORDER.indexOf(b.p.deviceType ?? b.row.deviceType),
    )
  return { byId, summary, entries }
}

/** 将 `summarizePointMapForQuote` 产出的汇总条目统一转为报价明细行（含按米灯带工程米数，网页/小程序/AI 副驾驶共用）。 */
export function buildQuoteItemsFromSummary(
  entries: ReadonlyArray<{
    p: CatalogProduct
    row: { count: number; quantity?: number; meters?: number; deviceType: string }
  }>,
) {
  return entries.map(({ p, row }) =>
    toQuoteItem(p, row.deviceType, resolveSyncedEntryQuantity(row, p.unit)),
  )
}

export const toQuoteItem = (p: CatalogProduct, deviceType: string, quantity: number) => {
  const pricePending = !requiresManualQuotePrice(p) && !hasCatalogPositivePrice(p)
  return {
    product: p.id,
    deviceType: (p.deviceType ?? deviceType) as never,
    image: p.image?.id ?? null,
    name: p.name,
    shortName: p.shortName ?? null,
    sku: p.sku,
    unit: p.unit,
    price: pricePending ? 0 : p.price,
    pricePending,
    quantity,
  }
}

/**
 * 从项目点位图生成草稿报价：点位指定产品 > 项目默认型号；都没有的点位记为待选型，不计入报价。
 * 单价取产品库当前售价，同时快照设备类型和产品图片。
 */
export async function createQuoteForProject(
  user: User,
  projectId: string,
  rawScope: unknown,
): Promise<
  { ok: true; quoteId: string; pending: number } | { ok: false; error: string; status: number }
> {
  const scope: PointScope = isPointScope(rawScope) ? rawScope : 'all'
  const payload = await getPayloadClient()
  const project = await payload
    .findByID({
      collection: 'projects',
      id: projectId,
      depth: 0,
      user,
      overrideAccess: false,
      select: { name: true, owner: true, platform: true, pointMap: true, defaultProducts: true },
    })
    .catch(() => null)
  if (!project) return { ok: false, error: '项目不存在或已被删除', status: 404 }

  const { summary, entries } = summarizePointMapForQuote(
    project.pointMap,
    project.defaultProducts,
    project.platform,
    await getCatalog(),
    scope,
  )
  const items = buildQuoteItemsFromSummary(entries)

  const company = await getCompanyInfo(relId(project.owner) || user.id)
  const existing = await payload.count({
    collection: 'quotes',
    where: { project: { equals: project.id } },
    user,
    overrideAccess: false,
  })
  try {
    const quote = await payload.create({
      collection: 'quotes',
      data: {
        title: `${defaultQuoteTitle(project.name, existing.totalDocs + 1)}${scopeSuffix(scope)}`,
        project: project.id,
        status: 'draft',
        items,
        fees: [],
        discount: 0,
        notes: company.quoteNotes ?? null,
      },
      user,
      overrideAccess: false,
      depth: 0,
      select: { title: true },
    })
    return { ok: true, quoteId: String(quote.id), pending: summary.pendingTotal }
  } catch (error) {
    return { ok: false, error: quoteFailure(error, '生成报价失败，请稍后重试'), status: 400 }
  }
}

/**
 * 把项目点位图的最新点位同步到已有报价单：
 * 保留报价单里改过的临时单价、换过的同类型号、附加费用、优惠和备注；更新各类型数量，增删设备类型。
 */
export async function syncQuoteWithPointMap(
  user: User,
  quoteId: string,
  explicitScope?: unknown,
  options?: {
    preservedRows?: readonly PreservedQuoteRow[]
    preserveUnmatchedInScope?: boolean
    skipUnchangedWrite?: boolean
  },
): Promise<
  | { ok: true; quoteId: string; pending: number; total: number; scope: PointScope }
  | { ok: false; error: string }
> {
  const payload = await getPayloadClient()
  const quote = await payload
    .findByID({ collection: 'quotes', id: quoteId, depth: 0, user, overrideAccess: false })
    .catch(() => null)
  if (!quote) return { ok: false, error: '报价不存在或已被删除' }
  const projectId =
    typeof quote.project === 'object' ? String(quote.project.id) : String(quote.project ?? '')
  if (!projectId) return { ok: false, error: '该报价未关联项目' }
  const project = await payload
    .findByID({ collection: 'projects', id: projectId, depth: 0, user, overrideAccess: false })
    .catch(() => null)
  if (!project) return { ok: false, error: '关联的项目不存在' }

  const scope: PointScope = isPointScope(explicitScope)
    ? explicitScope
    : inferScopeFromTitle(quote.title)
  const { byId, summary, entries } = summarizePointMapForQuote(
    project.pointMap,
    project.defaultProducts,
    project.platform,
    await getCatalog(),
    scope,
  )

  const { items: nextItems, changed } = buildMergedSyncQuoteItems({
    storedItems: quote.items ?? [],
    entries,
    summaryProducts: summary.products,
    byId,
    scope,
    preservedRows: options?.preservedRows,
    preserveUnmatchedInScope: options?.preserveUnmatchedInScope ?? false,
  })
  const nextTitle = formatScopedQuoteTitle(quote.title, scope)

  if (options?.skipUnchangedWrite && !changed && nextTitle === (quote.title ?? '')) {
    return { ok: true, quoteId, pending: summary.pendingTotal, total: quote.total ?? 0, scope }
  }

  try {
    const updated = await payload.update({
      collection: 'quotes',
      id: quoteId,
      data: { title: nextTitle, items: nextItems as never },
      user,
      overrideAccess: false,
      depth: 0,
      select: { total: true },
    })
    return { ok: true, quoteId, pending: summary.pendingTotal, total: updated.total ?? 0, scope }
  } catch (error) {
    return { ok: false, error: quoteFailure(error, '同步失败，请稍后重试') }
  }
}

export type QuoteInput = {
  title: string
  status: string
  discount: number
  notes: string
  items: {
    id?: string | null
    product?: string | null
    name: string
    shortName?: string | null
    sku?: string | null
    unit?: string | null
    price: number
    pricePending?: boolean | null
    quantity: number
  }[]
  fees: { name: string; amount: number }[]
}
export type SaveQuoteResult = { ok: true; total: number } | { ok: false; error: string }

/** 保存报价：逐项校验白名单字段，合计由集合 hook 在服务端重新计算。 */
export async function saveQuoteInput(
  user: User,
  id: string,
  input: QuoteInput,
  options?: { enforceCatalogAccess?: boolean },
): Promise<SaveQuoteResult> {
  const title = trimText(input?.title, 120)
  if (!title) return { ok: false, error: '请填写报价名称' }
  const status = QUOTE_STATUSES.some((s) => s.value === input?.status)
    ? (input.status as 'draft')
    : null
  if (!status) return { ok: false, error: '报价状态无效' }
  const discount = finiteNum(input?.discount ?? 0)
  if (!(discount >= 0)) return { ok: false, error: '优惠金额需为非负数字' }
  if (!Array.isArray(input?.items) || !Array.isArray(input?.fees))
    return { ok: false, error: '报价数据格式无效' }
  if (input.items.length > 300 || input.fees.length > 50)
    return { ok: false, error: '明细条数过多' }

  const payload = await getPayloadClient()
  const stored = await payload
    .findByID({
      collection: 'quotes',
      id,
      depth: 0,
      user,
      overrideAccess: false,
      select: { items: true },
    })
    .catch(() => null)
  if (!stored) return { ok: false, error: '报价不存在或已被删除' }
  const storedRows = new Map((stored.items ?? []).filter((r) => r.id).map((r) => [r.id!, r]))
  const products = await (options?.enforceCatalogAccess ? loadCatalog(user) : getCatalog())
  const catalog = new Map(products.map((p) => [p.id, p]))

  const items = []
  for (const [i, raw] of input.items.entries()) {
    const name = trimText(raw?.name, 200)
    const price = finiteNum(raw?.price)
    const quantity = finiteNum(raw?.quantity)
    if (!name) return { ok: false, error: `第 ${i + 1} 行产品缺少名称` }
    if (!(price >= 0) || !(quantity >= 0))
      return { ok: false, error: `第 ${i + 1} 行「${name}」的单价或数量无效` }
    const rowId = typeof raw.id === 'string' && storedRows.has(raw.id) ? raw.id : null
    const before = rowId ? storedRows.get(rowId)! : null
    const beforeProduct = before ? relId(before.product) : null
    const productId = typeof raw.product === 'string' && raw.product ? raw.product : null
    const product = productId ? catalog.get(productId) : undefined
    if (productId && !product)
      return { ok: false, error: `第 ${i + 1} 行「${name}」关联的产品不存在` }

    const manualPrice = requiresManualQuotePrice(product)
    if (manualPrice && !isPositiveQuotePrice(price))
      return { ok: false, error: `第 ${i + 1} 行「${name}」请填写大于 0 的单价` }

    let deviceType = before?.deviceType ?? null
    let image = before ? relId(before.image) : null
    if (product && productId !== beforeProduct) {
      if (product.status !== 'active' && !manualPrice)
        return { ok: false, error: `「${product.name}」已下架，不能加入报价` }
      if (before?.deviceType && product.deviceType !== before.deviceType)
        return { ok: false, error: `第 ${i + 1} 行只能更换为同一设备类型的产品` }
      deviceType = (product.deviceType ?? null) as typeof deviceType
      image = product.image?.id ?? null
    } else if (product && !deviceType) {
      deviceType = (product.deviceType ?? null) as typeof deviceType
    }
    if (product && !image) image = product.image?.id ?? null
    // 短名是快照：换型号时必须跟着新产品走（否则 AI / 部分接口漏传时会留下旧产品短名）；
    // 未换型号时显式提交优先，未提交则保留原快照。
    const shortName =
      product && productId !== beforeProduct
        ? trimText(product.shortName ?? '', 24) || null
        : trimText(raw.shortName, 24) || before?.shortName || null
    // 显式待报价状态：填入正价自动清零；换为无正价目录品自动置 true；正价品手工改 0 且未标待报价时保留为 0 元赠品
    const swappedProduct = Boolean(product && productId !== beforeProduct)
    let pricePending = false
    if (isPositiveQuotePrice(price)) {
      pricePending = false
    } else if (swappedProduct && product) {
      pricePending =
        (!manualPrice && !hasCatalogPositivePrice(product)) || raw.pricePending === true
    } else if (product && !manualPrice && !hasCatalogPositivePrice(product)) {
      pricePending = true
    } else if (typeof raw.pricePending === 'boolean') {
      pricePending = raw.pricePending
    } else if (before) {
      pricePending =
        Boolean((before as { pricePending?: unknown }).pricePending) ||
        isPendingQuotePrice({ name, sku: raw.sku, price }, product)
    } else {
      pricePending = isPendingQuotePrice({ name, sku: raw.sku, price }, product)
    }

    items.push({
      ...(rowId ? { id: rowId } : {}),
      product: productId,
      deviceType,
      image,
      name,
      shortName,
      sku:
        product && manualPrice
          ? (beforeProduct === productId ? before?.sku : null) || product.sku
          : trimText(raw.sku, 100) || null,
      unit: trimText(raw.unit, 10) || null,
      price,
      pricePending,
      quantity,
    })
  }
  const fees = []
  for (const [i, raw] of input.fees.entries()) {
    const name = trimText(raw?.name, 100)
    const amount = finiteNum(raw?.amount)
    if (!name) return { ok: false, error: `第 ${i + 1} 项附加费用缺少名称` }
    if (Number.isNaN(amount)) return { ok: false, error: `附加费用「${name}」的金额无效` }
    fees.push({ name, amount })
  }

  try {
    const doc = await payload.update({
      collection: 'quotes',
      id,
      data: { title, status, discount, notes: trimText(input.notes, 2000) || null, items, fees },
      user,
      overrideAccess: false,
      depth: 0,
      select: { total: true },
    })
    return { ok: true, total: doc.total ?? 0 }
  } catch (error) {
    return { ok: false, error: quoteFailure(error, '保存失败，请稍后重试') }
  }
}

/** 删除报价（已用于合同的报价、已归档项目的报价由集合 hook 拒绝）。 */
export const deleteQuoteById = (
  user: User,
  id: string,
): Promise<{ ok: true } | { ok: false; error: string }> =>
  deleteDocById('quotes', user, id, (e) => quoteFailure(e, '删除失败，请稍后重试'), {
    title: true,
  })
