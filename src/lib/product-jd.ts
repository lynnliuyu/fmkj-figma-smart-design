/**
 * 京东商品编号 / 链接的解析与校验（纯函数，网页、集合校验与单测共用）。
 *
 * 产品库只做「预留字段」：成员可以手工粘贴京东商品编号或链接，后续接京东接口时
 * 再自动拉图拉价（`jdPriceSyncedAt` 由同步任务写入）。这里不做任何抓取。
 *
 * 安全边界（保持窄口径，不要放宽）：
 *   - 链接只接受 `https://`，主机必须是 `jd.com` 或 `*.jd.com`；
 *   - 拒绝 `javascript:` / `data:` / 协议相对 `//host` / 带账号密码的 URL；
 *   - 拒绝 `eviljd.com`、`jd.com.evil.com`、`jd.com@evil.com` 这类伪装主机；
 *   - 编号只接受 5~20 位纯数字，避免把整段文字写进索引列。
 */

/** 京东商品编号：纯数字，5~20 位（实测长编号为 12 位，这里留足增量空间）。 */
const SKU_RE = /^\d{5,20}$/

/** 京东联盟专属商品 ID（2024-12 起不限纯数字，允许字母/数字/下划线/短横线）。 */
const ITEM_ID_RE = /^[A-Za-z0-9_-]{4,128}$/

const AFFILIATE_JD_HOSTS = new Set(['u.jd.com', 'union-click.jd.com', 'jingfen.jd.com'])

const DIRECT_JD_HOSTS = new Set([
  'item.jd.com',
  'item.m.jd.com',
  'npcitem.jd.hk',
  'u.jd.com',
  'union-click.jd.com',
  'jingfen.jd.com',
])

const SEARCH_JD_HOSTS = new Set(['search.jd.com', 'so.m.jd.com', 'sou.jd.com'])

const SEARCH_JD_PATH_RE = /(?:^|\/)search(?:\/|\.html|$)/i

const IPV4_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/

/** 京东商品页的固定形态：https://item.jd.com/<编号>.html */
export const jdUrlFromSku = (sku: string): string | null =>
  SKU_RE.test(sku) ? `https://item.jd.com/${sku}.html` : null

/** 主机是否是京东（jd.com 本身或任意子域）。 */
export function isJdHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/\.$/, '')
  return host === 'jd.com' || host.endsWith('.jd.com')
}

/** 是否为京东联盟推广/选品域，绝不可暴露给非管理员界面。 */
export function isAffiliateJdHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/\.$/, '')
  return AFFILIATE_JD_HOSTS.has(host)
}

/** 判断 URL 是否指向敏感的联盟/返佣域名。 */
export function isAffiliateJdUrl(input: unknown): boolean {
  if (typeof input !== 'string' || !input.trim()) return false
  const normalized = normalizeJdUrl(input)
  if (!normalized) return false
  return isAffiliateJdHost(new URL(normalized).hostname)
}

/** 是否为合法京东联盟 itemId。 */
export function isValidJdItemId(value: unknown): boolean {
  if (value == null || value === '') return true
  return typeof value === 'string' && ITEM_ID_RE.test(value.trim())
}

/** 主图下载域名严格限制在 `*.360buyimg.com`，防 SSRF 与内网探测。 */
export function isSafeJdImageUrl(input: string): boolean {
  const raw = input.trim()
  if (!raw || !/^https:\/\//i.test(raw)) return false
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return false
  }
  if (url.protocol !== 'https:' || url.username || url.password) return false
  const host = url.hostname.trim().toLowerCase().replace(/\.$/, '')
  if (!host || IPV4_RE.test(host) || host.includes(':')) return false
  return host.endsWith('.360buyimg.com') && host.length > '.360buyimg.com'.length
}

/** 把京东接口返回的主图地址（含 `//img*.360buyimg.com/...`）归一化并验证白名单。 */
export function normalizeJdImageUrl(input: unknown): string | null {
  if (typeof input !== 'string') return null
  let raw = input.trim()
  if (!raw) return null
  if (raw.startsWith('//')) raw = `https:${raw}`
  if (!isSafeJdImageUrl(raw)) return null
  return new URL(raw).toString()
}

function parseSafeJdHttpsUrl(input: string): { url: URL; host: string } | null {
  const raw = input.trim()
  if (!raw || !/^https:\/\//i.test(raw)) return null
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== 'https:') return null
  // `https://jd.com@evil.com/` 的 hostname 是 evil.com，已被下面的主机判断挡住；
  // 这里再显式拒绝带凭据的 URL，避免看起来像京东的怪链接。
  if (url.username || url.password) return null
  const host = url.hostname.trim().toLowerCase().replace(/\.$/, '')
  if (!host || SEARCH_JD_HOSTS.has(host) || SEARCH_JD_PATH_RE.test(url.pathname)) return null
  return { url, host }
}

/**
 * 把用户输入规范成可直达的京东单品或推广链接；拒绝搜索页与非白名单域名。
 * 只保留 https + 直达白名单主机，去掉 hash（商品页锚点无意义，留着干扰去重）。
 */
export function normalizeJdUrl(input: string): string | null {
  const parsed = parseSafeJdHttpsUrl(input)
  if (!parsed || !DIRECT_JD_HOSTS.has(parsed.host)) return null
  parsed.url.hash = ''
  return parsed.url.toString()
}

/**
 * 从「纯数字编号」或「京东商品链接」中取出商品编号。
 * 支持 `https://item.jd.com/100012345678.html`、`https://item.m.jd.com/product/100012345678.html`、
 * 以及非搜索页的 `?sku=` / `?skuId=` / `?wareId=` 链接。
 */
export function parseJdSkuId(input: string): string | null {
  const raw = input.trim()
  if (!raw) return null
  if (SKU_RE.test(raw)) return raw
  const parsed = parseSafeJdHttpsUrl(raw)
  if (!parsed || (!DIRECT_JD_HOSTS.has(parsed.host) && !isJdHost(parsed.host))) return null
  const u = parsed.url
  for (const key of ['sku', 'skuId', 'wareId'] as const) {
    const value = u.searchParams.get(key)?.trim()
    if (value && SKU_RE.test(value)) return value
  }
  const fromPath = u.pathname.match(/(?:^|\/)(\d{5,20})(?:\.html)?\/?$/)
  return fromPath?.[1] ?? null
}

export type JdFields = { jdSkuId: string | null; jdUrl: string | null }

export type JdFieldsResult =
  | ({ ok: true } & JdFields)
  | { ok: false; field: 'jdSkuId' | 'jdUrl'; error: string }

/**
 * 把两个输入框（可能只填了其中一个）解析成一对一致的字段：
 *   - 只填编号    → 补出 `https://item.jd.com/<编号>.html`
 *   - 只填链接    → 抽出编号
 *   - 两个都填    → 以编号为准；链接里的编号与编号不一致时保留编号并改用编号链接
 *
 * 两个都空是合法状态（表示还没录入京东信息）。
 */
export function resolveJdFields(skuRaw: unknown, urlRaw: unknown): JdFieldsResult {
  const skuText = typeof skuRaw === 'string' ? skuRaw.trim() : ''
  const urlText = typeof urlRaw === 'string' ? urlRaw.trim() : ''
  if (!skuText && !urlText) return { ok: true, jdSkuId: null, jdUrl: null }

  let sku: string | null = null
  if (skuText) {
    sku = parseJdSkuId(skuText)
    if (!sku) {
      return {
        ok: false,
        field: 'jdSkuId',
        error: '京东商品编号只能是 5~20 位数字，或直接粘贴京东商品链接',
      }
    }
  }

  let url: string | null = null
  if (urlText) {
    url = normalizeJdUrl(urlText)
    if (!url) {
      return {
        ok: false,
        field: 'jdUrl',
        error: '京东商品链接只能是以 https:// 开头的 jd.com 链接',
      }
    }
    sku ??= parseJdSkuId(urlText)
  }

  // 有编号时链接跟随编号：避免「编号 123、链接指向 456」的自相矛盾数据。
  return { ok: true, jdSkuId: sku, jdUrl: (sku && jdUrlFromSku(sku)) || url }
}

/** Payload 字段校验用：空值合法，其余必须解析成功。 */
export function isValidJdSku(value: unknown): boolean {
  if (value == null || value === '') return true
  return typeof value === 'string' && parseJdSkuId(value) !== null
}

export function isValidJdUrl(value: unknown): boolean {
  if (value == null || value === '') return true
  return typeof value === 'string' && normalizeJdUrl(value) !== null
}

export type JdSyncParsedInput =
  | {
      ok: true
      kind: 'jingfen' | 'jd-url' | 'item-id'
      itemId: string | null
      jdSkuId: string | null
      materialId: string
    }
  | {
      ok: true
      kind: 'affiliate-url'
      itemId: string | null
      jdSkuId: string | null
      affiliateUrl: string
      materialId: string
    }
  | { ok: false; error: string }

function extractItemIdFromUrl(url: URL): string | null {
  for (const key of ['itemId', 'skuId', 'sku', 'wareId'] as const) {
    const val = url.searchParams.get(key)?.trim()
    if (val && ITEM_ID_RE.test(val)) return val
  }
  const jingfenMatch = url.pathname.match(/\/detail\/([A-Za-z0-9_-]{4,128})(?:\.html)?\/?$/)
  if (jingfenMatch?.[1]) return jingfenMatch[1]
  const sku = parseJdSkuId(url.toString())
  return sku
}

/**
 * 解析管理员粘贴的京东联盟同步输入：
 * - `https://jingfen.jd.com/detail/<itemId>.html`
 * - `https://u.jd.com/...` / `https://union-click.jd.com/...` 现成返佣短链
 * - 合法 `https://*.jd.com/...` 商品链接
 * - 纯联盟 `itemId`（支持字母数字/下划线/短横线或 5~20 位纯数字）
 */
export function parseJdSyncInput(input: unknown): JdSyncParsedInput {
  const raw = typeof input === 'string' ? input.trim() : ''
  if (!raw) {
    return { ok: false, error: '请粘贴京东联盟链接、u.jd.com 短链或 itemId' }
  }
  if (/^https?:\/\//i.test(raw) || raw.startsWith('//') || /^[a-z]+:/i.test(raw)) {
    const normalized = normalizeJdUrl(raw)
    if (!normalized) {
      return {
        ok: false,
        error: '仅支持以 https:// 开头的 jd.com（如 jingfen.jd.com / u.jd.com）链接',
      }
    }
    const url = new URL(normalized)
    const host = url.hostname.toLowerCase().replace(/\.$/, '')
    const extracted = extractItemIdFromUrl(url)
    const numericSku = extracted && SKU_RE.test(extracted) ? extracted : parseJdSkuId(normalized)
    if (host === 'u.jd.com' || host === 'union-click.jd.com') {
      return {
        ok: true,
        kind: 'affiliate-url',
        itemId: extracted,
        jdSkuId: numericSku,
        affiliateUrl: normalized,
        materialId: normalized,
      }
    }
    return {
      ok: true,
      kind: host === 'jingfen.jd.com' ? 'jingfen' : 'jd-url',
      itemId: extracted,
      jdSkuId: numericSku,
      materialId: normalized,
    }
  }
  if (/\s/.test(raw) || !ITEM_ID_RE.test(raw)) {
    return { ok: false, error: '输入格式无效，请粘贴合法的 jingfen / u.jd.com 链接或纯 itemId' }
  }
  return {
    ok: true,
    kind: 'item-id',
    itemId: raw,
    jdSkuId: SKU_RE.test(raw) ? raw : null,
    materialId: `https://jingfen.jd.com/detail/${raw}.html`,
  }
}

export type ProductJdRedirectSource = {
  jdAffiliateUrl?: string | null
  jdUrl?: string | null
  jdSkuId?: string | null
}

/** 解析 `/go/p/[id]` 的唯一可信跳转目标（严格限制 `https://*.jd.com`）。 */
export function resolveSafeJdTargetUrl(product: ProductJdRedirectSource): string | null {
  const affiliate =
    typeof product.jdAffiliateUrl === 'string' ? normalizeJdUrl(product.jdAffiliateUrl) : null
  if (affiliate) return affiliate
  const standard = typeof product.jdUrl === 'string' ? normalizeJdUrl(product.jdUrl) : null
  if (standard) return standard
  const sku = typeof product.jdSkuId === 'string' ? product.jdSkuId.trim() : ''
  return sku ? jdUrlFromSku(sku) : null
}

/** 序列化层派生纯布尔标记：有可信京东跳转目标即为 true，绝不泄漏原链接。 */
export function deriveHasJdLink(product: ProductJdRedirectSource): boolean {
  return resolveSafeJdTargetUrl(product) !== null
}
