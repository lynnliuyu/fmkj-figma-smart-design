import { getCatalog, loadCatalog, type CatalogProduct } from '@/lib/cached-data'
import { inferDeviceType } from '@/lib/device-types'
import { getPayloadClient } from '@/lib/payload'
import { toQuoteItem } from '@/lib/services/quote-service'
import { resolveDeviceType } from '@/plugins/ai-import/point-import'

import { toNumber } from './admin-ai'
import { refreshContextProject, type AiToolHandler } from './context'
import { findUserProject, parseFeesArg, round2, toolError, trimStr } from './tool-helpers'

/**
 * 竞品报价单转配单：把客户拿来的外店报价单逐行匹配到本平台产品库的同级型号，
 * 在当前项目生成一份对比报价单（草稿），并给出整单差价。
 */

export type CompetitorLine = {
  name: string
  brand: string
  model: string
  deviceType: string
  quantity: number
  unitPrice: number | null
}
export type CompetitorMatch = {
  line: CompetitorLine
  product: CatalogProduct | null
  deviceType: string | null
  score: number
}

const norm = (s: string) => s.toLowerCase().replace(/[\s\-_/·,，。.:：;；()（）【】[\]"'“”]+/g, '')
function grams(s: string) {
  const n = norm(s)
  const set = new Set<string>()
  for (let i = 0; i < n.length - 1; i++) set.add(n.slice(i, i + 2))
  if (n.length === 1) set.add(n)
  return set
}
function jaccard(a: Set<string>, b: Set<string>) {
  if (!a.size || !b.size) return 0
  let inter = 0
  for (const x of a) if (b.has(x)) inter++
  return inter / (a.size + b.size - inter)
}

type IndexedProduct = { p: CatalogProduct; brand: string; sku: string; grams: Set<string> }
type CatalogIndex = { all: IndexedProduct[]; byType: Map<string, IndexedProduct[]> }

function indexCatalog(catalog: CatalogProduct[]): CatalogIndex {
  const all: IndexedProduct[] = []
  const byType = new Map<string, IndexedProduct[]>()
  for (const p of catalog) {
    if ((p.status ?? 'active') !== 'active') continue
    const item: IndexedProduct = {
      p,
      brand: norm(p.brand?.name ?? ''),
      sku: norm(p.sku),
      grams: grams(`${p.brand?.name ?? ''} ${p.name} ${p.sku}`),
    }
    all.push(item)
    if (p.deviceType) {
      const list = byType.get(p.deviceType)
      if (list) list.push(item)
      else byType.set(p.deviceType, [item])
    }
  }
  return { all, byType }
}

export function sanitizeCompetitorLine(raw: unknown): CompetitorLine | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const name = trimStr(r.name, 120)
  const quantity = toNumber(r.quantity)
  if (!name || quantity === null || quantity <= 0) return null
  const price = toNumber(r.unitPrice)
  return {
    name,
    brand: trimStr(r.brand, 40),
    model: trimStr(r.model, 80),
    deviceType: trimStr(r.deviceType, 40),
    quantity: Math.min(9999, round2(quantity)),
    unitPrice: price !== null && price >= 0 ? round2(price) : null,
  }
}

function matchWithIndex(
  line: CompetitorLine,
  index: CatalogIndex,
  prefer: string,
): CompetitorMatch {
  const text = [line.brand, line.name, line.model].filter(Boolean).join(' ')
  const inferred = inferDeviceType(text, /开关|键/.test(text) ? 'switch' : null)
  const dt =
    resolveDeviceType(line.deviceType) ??
    resolveDeviceType(line.name) ??
    (inferred === 'other' ? null : inferred)
  const pool = dt ? (index.byType.get(dt) ?? []) : index.all
  if (!pool.length) return { line, product: null, deviceType: dt, score: 0 }
  const lineGrams = grams(text)
  const lineText = norm(text)
  let best: CatalogProduct | null = null
  let bestScore = -Infinity
  let bestText = 0
  for (const { p, brand, sku, grams: pGrams } of pool) {
    let textScore = 6 * jaccard(lineGrams, pGrams)
    if (brand && lineText.includes(brand)) textScore += 2.5
    if (sku.length >= 4 && lineText.includes(sku)) textScore += 4
    let score = textScore
    if (line.unitPrice && line.unitPrice > 0 && p.price > 0)
      score += 2 * (1 - Math.min(1, Math.abs(p.price - line.unitPrice) / line.unitPrice))
    if (prefer && brand && (brand.includes(prefer) || prefer.includes(brand))) score += 2
    if (p.price > 0) score += 0.3
    if (p.image) score += 0.1
    if (score > bestScore) {
      best = p
      bestScore = score
      bestText = textScore
    }
  }
  if (!dt && bestText < 2.2) return { line, product: null, deviceType: null, score: bestScore }
  return { line, product: best, deviceType: dt ?? best?.deviceType ?? null, score: bestScore }
}

/** 一行外店明细匹配到产品库的同级型号（没把握时 product 为 null） */
export function matchCompetitorLine(
  line: CompetitorLine,
  catalog: CatalogProduct[],
  opts: { preferBrand?: string | null } = {},
): CompetitorMatch {
  return matchWithIndex(line, indexCatalog(catalog), norm(opts.preferBrand ?? ''))
}

export const competitorQuoteHandlers: Record<string, AiToolHandler> = {
  async create_quote_from_competitor(args, ctx) {
    if (!ctx.projectId) return toolError('没有关联项目，请先新建或选择项目', '未关联项目')
    const lines = (Array.isArray(args.items) ? args.items : [])
      .map(sanitizeCompetitorLine)
      .filter((l): l is CompetitorLine => Boolean(l))
      .slice(0, 200)
    if (!lines.length)
      return toolError('没有可用的产品明细：每行至少需要品名与数量', '缺少产品明细')

    const payload = await getPayloadClient()
    const project = await findUserProject(payload, ctx.projectId, ctx.user, { status: true })
    if (!project) return toolError('项目不存在或无权限', '项目不可用')
    if (project.status === 'archived') return toolError('项目已归档，不能新建报价', '项目已归档')

    const catalog = await (ctx.mcp ? loadCatalog(ctx.user) : getCatalog())
    const index = indexCatalog(catalog)
    const prefer = norm(trimStr(args.preferBrand, 40))
    const matches = lines.map((l) => matchWithIndex(l, index, prefer))
    const items = matches.map((m) =>
      m.product
        ? toQuoteItem(m.product, m.deviceType ?? '', m.line.quantity)
        : {
            product: null,
            deviceType: (m.deviceType ?? null) as never,
            image: null,
            name: `${m.line.name}（外店型号，待匹配）`.slice(0, 200),
            shortName: null,
            sku: m.line.model || null,
            unit: '个',
            price: m.line.unitPrice ?? 0,
            quantity: m.line.quantity,
          },
    )
    const fees = parseFeesArg(args.fees, true)
    const linesTotal = lines.reduce((s, l) => s + (l.unitPrice ?? 0) * l.quantity, 0)
    const competitorTotal =
      toNumber(args.competitorTotal) ??
      (linesTotal > 0 ? round2(linesTotal + fees.reduce((s, f) => s + f.amount, 0)) : null)
    const competitorName = trimStr(args.competitorName, 40) || '外店'
    const matched = matches.filter((m) => m.product).length
    const title = trimStr(args.title, 60) || `竞品对比配单（${competitorName}）`
    const notes = `根据客户提供的${competitorName}报价单转换${competitorTotal ? `（外店合计 ¥${competitorTotal.toLocaleString('zh-CN')}）` : ''}：已匹配 ${matched}/${lines.length} 项同级型号${matched < lines.length ? '，标「待匹配」的行请在报价台「更换型号」' : ''}。`

    const quote = await payload.create({
      collection: 'quotes',
      data: { title, project: ctx.projectId, status: 'draft', items, fees, discount: 0, notes },
      user: ctx.user,
      overrideAccess: false,
      depth: 0,
    })
    ctx.mutated = true
    await refreshContextProject(ctx, ctx.projectId)
    const ourTotal = quote.total ?? 0
    const diff = competitorTotal !== null ? round2(ourTotal - competitorTotal) : null
    return {
      result: {
        quoteId: String(quote.id),
        title: quote.title,
        matched,
        unmatched: lines.length - matched,
        ourTotal,
        competitorTotal,
        diff,
        lines: matches.slice(0, 60).map((m) => ({
          competitor: `${[m.line.brand, m.line.name, m.line.model].filter(Boolean).join(' ')} ×${m.line.quantity}${m.line.unitPrice !== null ? ` @¥${m.line.unitPrice}` : ''}`,
          matched: m.product
            ? {
                name: m.product.name,
                sku: m.product.sku,
                brand: m.product.brand?.name ?? null,
                price: m.product.price,
              }
            : null,
          priceDiff:
            m.product && m.line.unitPrice !== null
              ? round2(m.product.price - m.line.unitPrice)
              : null,
        })),
      },
      summary: `已生成「${quote.title}」：匹配 ${matched}/${lines.length} 项，本店合计 ¥${ourTotal}${competitorTotal !== null ? `，外店 ¥${competitorTotal}（${diff! >= 0 ? '高' : '低'} ¥${Math.abs(diff!)}）` : ''}`,
      href: `/projects/${ctx.projectId}/quotes/${quote.id}`,
      hrefLabel: '打开对比报价单',
    }
  },
}
