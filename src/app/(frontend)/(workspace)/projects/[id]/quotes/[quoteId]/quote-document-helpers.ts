/**
 * 报价单纸面视图（PDF 预览感）纯数据构建与商品名称清洗工具（Issue #886）：
 * - 100% 读取当前编辑态实时数据，零假数据、零内部底价、零内部 SKU 泄露；
 * - 自动剥离内部导入编码（XLSX-CLEAN-* / YEELIGHT-SCRAPED-* 等）、冗余品牌前缀与冗长电商爬虫括号后缀；
 * - 支持「按房间」与「按系统」两种正式报价单分组视图，数学保证分组小计之和 === 整单设备小计。
 */
import { categoryOfType, DEVICE_CATEGORIES, deviceTypeOf } from '@/lib/device-types'
import type { QuoteFloorView } from './quote-plan-helpers'
import type { ProductOption, QuoteEditorLine } from './quote-items-table'

export type QuoteDocumentGroupMode = 'room' | 'system'

export type QuoteDocumentRow = {
  key: string
  index: number
  deviceType: string | null
  typeName: string
  displayName: string
  fullName: string
  imageUrl: string | null
  locationLabel: string
  quantity: number
  unit: string
  unitPrice: number
  subtotal: number
  pendingPrice: boolean
}

export type QuoteDocumentGroup = {
  key: string
  title: string
  subtitle?: string
  badge?: string
  accentColor?: string
  rows: QuoteDocumentRow[]
  quantity: number
  subtotal: number
}

const INTERNAL_SKU_PATTERN =
  /\b(?:XLSX-CLEAN|YEELIGHT-SCRAPED|SCRAPED|MI-SWITCH|IMPORT-TMP|AUTO-SKU)-[A-Z0-9_-]*\b/gi
const SCRAPER_SQUARE_TAG_PATTERN = /【[^】]{1,40}】|\[[^\]]{1,40}\]/g
const PAREN_SEGMENT_PATTERN = /[（(]([^（）()]+)[）)]/g
const PROMO_NOISE_RE =
  /旗舰店|直发|包邮|现货|正品|官方|支持米家|小爱同学|语音控制|智能家居|全屋智能|联保|质保|套餐|热销|爆款|同款|升级款|新款|特惠|适用|兼容|APP控制|远程控制|无需网关|免打孔|天猫|京东|苹果|HomeKit|直连|速发|自营|拍前|咨询|赠品链接|普通目录增项/i
const INTERNAL_CODE_ONLY_RE = /^[A-Z0-9]{2,}(?:[-_][A-Z0-9]+)+$/

/** 常见品牌中英文别名，用于去重（避免「小米 · 米家开关」或「Yeelight · 易来筒灯」） */
const BRAND_ALIAS_GROUPS: readonly (readonly string[])[] = [
  ['小米', '米家', 'xiaomi', 'mijia'],
  ['绿米', 'aqara', '绿米aqara'],
  ['易来', 'yeelight'],
  ['领普', 'linptech'],
  ['平头熊', 'ptx'],
  ['华为', 'huawei'],
  ['欧瑞博', 'orvibo'],
  ['新华三', 'h3c'],
  ['普联', 'tp-link', 'tplink'],
  ['苹果', 'apple'],
]

const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpe?g|webp|gif|avif);base64,[a-z0-9+/=\s]+$/i
const SAME_ORIGIN_MEDIA_PREFIXES = ['/api/media/', '/media/', '/demo-', '/proposal/', '/brand/']

const round2 = (n: number) => (Number.isFinite(n) && n > 0 ? Math.round(n * 100 + 1e-9) / 100 : 0)
const safeNonNeg = (n: number) => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : 0)

/** 规范化件数/米数显示，避免 JS 浮点尾数（如 1.1 + 2.2 → 3.3000000000000003） */
export function formatQuoteDocQtyNumber(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '0'
  const rounded = Math.round(n * 100 + 1e-9) / 100
  return Number.isInteger(rounded) ? String(rounded) : String(rounded)
}

function hasUnsafeRelativePathChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f || code === 0x5c) return true
  }
  return false
}

/** 仅放行同源相对路径或安全栅格 data URL，杜绝跨域外链与反斜杠/控制符绕过污染导出 PDF 的 canvas */
export function safeQuoteDocImageUrl(rawUrl: string | null | undefined): string | null {
  if (typeof rawUrl !== 'string') return null
  const trimmed = rawUrl.trim()
  if (!trimmed) return null
  if (
    trimmed.startsWith('/') &&
    !trimmed.startsWith('//') &&
    !hasUnsafeRelativePathChars(trimmed)
  ) {
    return trimmed
  }
  if (SAFE_DATA_IMAGE_RE.test(trimmed)) return trimmed
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed)
      const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1'
      const isSameOrigin = typeof window !== 'undefined' && parsed.origin === window.location.origin
      const isKnownMedia = SAME_ORIGIN_MEDIA_PREFIXES.some((prefix) =>
        parsed.pathname.startsWith(prefix),
      )
      if ((isLocal || isSameOrigin) && isKnownMedia) {
        return `${parsed.pathname}${parsed.search}`
      }
    } catch {
      return null
    }
  }
  return null
}

function brandAliasesFor(brand: string): string[] {
  const lower = brand.trim().toLowerCase()
  if (!lower) return []
  for (const group of BRAND_ALIAS_GROUPS) {
    if (group.some((alias) => alias === lower)) return [...group]
  }
  return [lower]
}

function startsWithAnyBrandToken(text: string, brand: string): boolean {
  const lower = text.trim().toLowerCase()
  return brandAliasesFor(brand).some((alias) => lower.startsWith(alias))
}

function stripLeadingBrandPrefix(text: string, brand?: string | null): string {
  let out = text.trim()
  // 1) 去重文本内部重复前缀，如「小米 · 小米门窗传感器 2」或「Yeelight / Yeelight 筒灯」
  const sepMatch = /^([^\s·/|—-]+)\s*[·/|]\s*(.+)$/.exec(out)
  if (sepMatch) {
    const [, head, rest] = sepMatch
    if (head && rest) {
      const headLower = head.trim().toLowerCase()
      const restLower = rest.trim().toLowerCase()
      const headAliases = brandAliasesFor(head)
      if (
        restLower.startsWith(headLower) ||
        headAliases.some((alias) => restLower.startsWith(alias))
      ) {
        out = rest.trim()
      }
    }
  }
  // 2) 若外部品牌与已含前缀一致，去掉「品牌 · 」分隔冗余
  if (brand?.trim()) {
    const escaped = brand.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const dupRe = new RegExp(`^${escaped}\\s*[·/|]\\s*`, 'i')
    const stripped = out.replace(dupRe, '').trim()
    if (stripped && startsWithAnyBrandToken(stripped, brand)) {
      out = stripped
    }
  }
  return out
}

/**
 * 清洗纸面报价单商品名称：
 * - 彻底剥离内部 SKU（XLSX-CLEAN-* / YEELIGHT-SCRAPED-* 等）与电商方括号促销标签；
 * - 剥离冗长淘宝/京东爬虫括号后缀（保留简短有效规格，如「零火版」「2米」「Pro」）；
 * - 自动去重品牌前缀（如「小米 · 小米门窗传感器 2」→「小米门窗传感器 2」）。
 */
export function cleanQuoteDocumentProductName(
  rawName: string,
  options?: { shortName?: string | null; brand?: string | null },
): string {
  const brand = options?.brand?.trim() || null
  const primary = options?.shortName?.trim() || rawName
  let out = primary.replace(INTERNAL_SKU_PATTERN, ' ').replace(SCRAPER_SQUARE_TAG_PATTERN, ' ')

  // 清洗括号片段：移除内部编码、电商促销长尾词，仅保留简短硬件规格
  out = out.replace(PAREN_SEGMENT_PATTERN, (full, inner: string) => {
    const content = inner.trim()
    if (!content) return ''
    if (INTERNAL_CODE_ONLY_RE.test(content)) return ''
    if (PROMO_NOISE_RE.test(content)) return ''
    if (content.length >= 10) return ''
    return full
  })

  out = stripLeadingBrandPrefix(out, brand)
  out = out
    .replace(/\s*[·|]\s*$/g, '')
    .replace(/^\s*[·|/—-]+\s*/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim()

  if (!out) {
    // 兜底：若短名全被清洗空，再对 rawName 做一次最小清洗
    const fallback = rawName
      .replace(INTERNAL_SKU_PATTERN, ' ')
      .replace(SCRAPER_SQUARE_TAG_PATTERN, ' ')
      .replace(/\s{2,}/g, ' ')
      .trim()
    out = fallback || '智能设备'
  }

  // 若清洗后不含品牌名，且有明确品牌，则前置「品牌 型号」（不加生硬圆点，高定简洁）
  if (brand && !startsWithAnyBrandToken(out, brand) && !out.startsWith('已删除产品')) {
    return `${brand} ${out}`
  }
  return out
}

export function formatQuoteDocumentDate(iso?: string | null): string {
  const parsed = iso ? new Date(iso) : new Date()
  const valid = Number.isNaN(parsed.getTime()) ? new Date() : parsed
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .format(valid)
    .replace(/\//g, '.')
}

function summarizeRoomNames(rooms: readonly string[]): string {
  const unique = [...new Set(rooms.filter(Boolean))]
  if (unique.length === 0) return '全屋通用'
  if (unique.length <= 2) return unique.join('、')
  return `${unique.slice(0, 2).join('、')}等${unique.length}处`
}

function summarizePointCodes(codes: readonly string[]): string {
  if (codes.length === 0) return '通用配置'
  if (codes.length <= 3) return codes.join(' · ')
  return `${codes.slice(0, 3).join(' · ')} 等${codes.length}处`
}

/** 按房间视角构建纸面报价单分组（有楼层/房间点位时按真实空间分组；无图纸时优雅回退为全屋明细） */
export function buildQuoteDocumentRoomGroups({
  floorGroups,
  pricedItems,
  productById,
}: {
  floorGroups: readonly QuoteFloorView[]
  pricedItems: readonly QuoteEditorLine[]
  productById: ReadonlyMap<string, ProductOption>
}): QuoteDocumentGroup[] {
  let seq = 0
  if (floorGroups.length > 0) {
    const multiFloor = floorGroups.length > 1
    const groups: QuoteDocumentGroup[] = []
    for (const floor of floorGroups) {
      for (const room of floor.rooms) {
        const isExtra = room.name === '全屋增项与补充配置'
        const title =
          multiFloor && !isExtra && !room.name.startsWith(floor.floorName)
            ? `${floor.floorName} · ${room.name}`
            : room.name
        const rows: QuoteDocumentRow[] = room.lines.map((line) => {
          seq += 1
          const prod = line.productId ? productById.get(line.productId) : undefined
          const displayName = cleanQuoteDocumentProductName(line.name, {
            shortName: line.shortName,
            brand: prod?.brand?.name ?? null,
          })
          return {
            key: `${room.id}:${line.lineKey ?? line.productId ?? line.deviceType}:${seq}`,
            index: seq,
            deviceType: line.deviceType,
            typeName: line.typeName || deviceTypeOf(line.deviceType)?.name || '智能设备',
            displayName,
            fullName: line.name,
            imageUrl: safeQuoteDocImageUrl(line.image ?? prod?.image ?? null),
            locationLabel: summarizePointCodes(line.codes),
            quantity: line.quantity,
            unit: line.unit?.trim() || prod?.unit?.trim() || '个',
            unitPrice: line.price,
            subtotal: line.subtotal,
            pendingPrice: false,
          }
        })
        if (!rows.length) continue
        const groupQty = round2(room.pointCount)
        groups.push({
          key: room.id,
          title,
          badge: isExtra
            ? `${formatQuoteDocQtyNumber(groupQty)} 件`
            : `${formatQuoteDocQtyNumber(groupQty)} 处`,
          rows,
          quantity: groupQty,
          subtotal: room.subtotal,
        })
      }
    }
    return groups
  }

  // 无点位图场景：归入单组全屋明细，确保实时编辑仍能完整预览纸面报价单
  const activeLines = pricedItems.filter((l) => safeNonNeg(l.quantity) > 0)
  if (!activeLines.length) return []
  const rows: QuoteDocumentRow[] = activeLines.map((line) => {
    seq += 1
    const prod = line.product ? productById.get(line.product) : undefined
    const price = safeNonNeg(line.price)
    const qty = safeNonNeg(line.quantity)
    return {
      key: `all:${line.key}`,
      index: seq,
      deviceType: line.deviceType,
      typeName: (line.deviceType && deviceTypeOf(line.deviceType)?.name) || '智能设备',
      displayName: cleanQuoteDocumentProductName(line.name, {
        shortName: line.shortName,
        brand: prod?.brand?.name ?? null,
      }),
      fullName: line.name,
      imageUrl: safeQuoteDocImageUrl(line.image ?? prod?.image ?? null),
      locationLabel: '全屋通用',
      quantity: qty,
      unit: line.unit?.trim() || prod?.unit?.trim() || '个',
      unitPrice: price,
      subtotal: round2(price * qty),
      pendingPrice: false,
    }
  })
  const totalQty = round2(rows.reduce((s, r) => s + r.quantity, 0))
  return [
    {
      key: 'all-items',
      title: '全屋设备明细',
      badge: `${formatQuoteDocQtyNumber(totalQty)} 件`,
      rows,
      quantity: totalQty,
      subtotal: round2(rows.reduce((s, r) => s + r.subtotal, 0)),
    },
  ]
}

/** 按系统分类构建纸面报价单分组（依标准设备大类排序，附各行真实所在房间，小计之和 === 整单设备小计） */
export function buildQuoteDocumentSystemGroups({
  floorGroups,
  pricedItems,
  productById,
}: {
  floorGroups: readonly QuoteFloorView[]
  pricedItems: readonly QuoteEditorLine[]
  productById: ReadonlyMap<string, ProductOption>
}): QuoteDocumentGroup[] {
  const activeLines = pricedItems.filter((l) => safeNonNeg(l.quantity) > 0)
  if (!activeLines.length) return []

  // 建立 lineKey / productId → 真实房间名列表，供按系统视图展示每项设备分布空间
  const roomsByLineKey = new Map<string, string[]>()
  const roomsByProductId = new Map<string, string[]>()
  const multiFloor = floorGroups.length > 1
  for (const floor of floorGroups) {
    for (const room of floor.rooms) {
      if (room.name === '全屋增项与补充配置') continue
      const label =
        multiFloor && !room.name.startsWith(floor.floorName)
          ? `${floor.floorName}·${room.name}`
          : room.name
      for (const rl of room.lines) {
        if (rl.lineKey) {
          const list = roomsByLineKey.get(rl.lineKey) ?? []
          list.push(label)
          roomsByLineKey.set(rl.lineKey, list)
        }
        if (rl.productId) {
          const list = roomsByProductId.get(rl.productId) ?? []
          list.push(label)
          roomsByProductId.set(rl.productId, list)
        }
      }
    }
  }

  const buckets = new Map<string, QuoteEditorLine[]>()
  for (const line of activeLines) {
    const slug = categoryOfType(line.deviceType)?.slug ?? 'other'
    const list = buckets.get(slug)
    if (list) list.push(line)
    else buckets.set(slug, [line])
  }

  const orderedDefs: { slug: string; name: string; color: string }[] = [
    ...DEVICE_CATEGORIES.map((c) => ({ slug: c.slug, name: c.name, color: c.color })),
    { slug: 'other', name: '其他拓展设备', color: '#64748b' },
  ]

  let seq = 0
  const groups: QuoteDocumentGroup[] = []
  for (const def of orderedDefs) {
    const lines = buckets.get(def.slug)
    if (!lines?.length) continue
    const rows: QuoteDocumentRow[] = lines.map((line) => {
      seq += 1
      const prod = line.product ? productById.get(line.product) : undefined
      const price = safeNonNeg(line.price)
      const qty = safeNonNeg(line.quantity)
      const rooms =
        roomsByLineKey.get(line.key) ?? (line.product ? roomsByProductId.get(line.product) : null)
      return {
        key: `sys:${def.slug}:${line.key}`,
        index: seq,
        deviceType: line.deviceType,
        typeName: (line.deviceType && deviceTypeOf(line.deviceType)?.name) || '智能设备',
        displayName: cleanQuoteDocumentProductName(line.name, {
          shortName: line.shortName,
          brand: prod?.brand?.name ?? null,
        }),
        fullName: line.name,
        imageUrl: safeQuoteDocImageUrl(line.image ?? prod?.image ?? null),
        locationLabel: rooms?.length ? summarizeRoomNames(rooms) : '全屋通用',
        quantity: qty,
        unit: line.unit?.trim() || prod?.unit?.trim() || '个',
        unitPrice: price,
        subtotal: round2(price * qty),
        pendingPrice: false,
      }
    })
    const quantity = round2(rows.reduce((s, r) => s + r.quantity, 0))
    const subtotal = round2(rows.reduce((s, r) => s + r.subtotal, 0))
    groups.push({
      key: def.slug,
      title: def.name,
      badge: `${formatQuoteDocQtyNumber(quantity)} 件`,
      accentColor: def.color,
      rows,
      quantity,
      subtotal,
    })
  }
  return groups
}

/** 清洗待定价行用于纸面独立提示区（绝不暴露内部 SKU，绝不标 ¥0.00） */
export function buildQuoteDocumentPendingRows(
  pendingItems: readonly QuoteEditorLine[],
  productById: ReadonlyMap<string, ProductOption>,
): QuoteDocumentRow[] {
  return pendingItems.map((line, i) => {
    const prod = line.product ? productById.get(line.product) : undefined
    return {
      key: `pending:${line.key}`,
      index: i + 1,
      deviceType: line.deviceType,
      typeName: (line.deviceType && deviceTypeOf(line.deviceType)?.name) || '智能设备',
      displayName: cleanQuoteDocumentProductName(line.name, {
        shortName: line.shortName,
        brand: prod?.brand?.name ?? null,
      }),
      fullName: line.name,
      imageUrl: safeQuoteDocImageUrl(line.image ?? prod?.image ?? null),
      locationLabel: '待选型确认',
      quantity: safeNonNeg(line.quantity),
      unit: line.unit?.trim() || prod?.unit?.trim() || '个',
      unitPrice: 0,
      subtotal: 0,
      pendingPrice: true,
    }
  })
}
