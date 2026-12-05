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

/** 京东商品页的固定形态：https://item.jd.com/<编号>.html */
export const jdUrlFromSku = (sku: string): string | null =>
  SKU_RE.test(sku) ? `https://item.jd.com/${sku}.html` : null

/** 主机是否是京东（jd.com 本身或任意子域）。 */
export function isJdHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/\.$/, '')
  return host === 'jd.com' || host.endsWith('.jd.com')
}

/**
 * 把用户输入规范成京东商品链接；不是合法的京东链接时返回 null（调用方据此报错）。
 * 只保留 https + 京东主机，去掉 hash（京东的商品页锚点无意义，留着反而干扰去重）。
 */
export function normalizeJdUrl(input: string): string | null {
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
  if (!isJdHost(url.hostname)) return null
  url.hash = ''
  return url.toString()
}

/**
 * 从「纯数字编号」或「京东商品链接」中取出商品编号。
 * 支持 `https://item.jd.com/100012345678.html`、`https://item.m.jd.com/product/100012345678.html`、
 * 以及带 `?sku=` / `?skuId=` / `?wareId=` 的分享链接。
 */
export function parseJdSkuId(input: string): string | null {
  const raw = input.trim()
  if (!raw) return null
  if (SKU_RE.test(raw)) return raw
  const url = normalizeJdUrl(raw)
  if (!url) return null
  const u = new URL(url)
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
