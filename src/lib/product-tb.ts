/**
 * 产品库淘宝/天猫商品栏位与淘口令合规边界（Issue #388）。
 *
 * 定位与 JD 对齐（`product-jd.ts` + `jd-redirect.ts`）：
 * - 本模块列入 `SERVER_SANITIZER_MODULES`（纯服务端脱敏与按需口令边界，严禁在客户端引入）。
 * - 域名白名单仅允许：`taobao.com` / `*.taobao.com`（含 `item.taobao.com`、`s.click.taobao.com`、
 *   `uland.taobao.com`）、`tmall.com` / `*.tmall.com`（含 `detail.tmall.com`）与 `m.tb.cn`；
 *   严格拒绝任意外部域名、`http://`（入库字段）、`javascript:`、`data:`、`//` 协议相对链接及 IP。
 * - `tbItemId` / `tbUrl` / `tbTpwd` / `tbSyncedAt` 绝不进入公开/集成商投影；
 *   对非管理员只通过 `deriveHasTaobao` 暴露纯布尔 `hasTaobao: boolean`。
 * - `handleMpProductTaobaoTpwd` 仅向已上架且配置有效 `tbTpwd` 的产品返回 `{ ok: true, tpwd, productName }`，
 *   并强制附带 `Cache-Control: no-store`、`X-Robots-Tag: noindex, nofollow`、`Referrer-Policy: no-referrer`。
 */

const TB_ITEM_ID_RE = /^\d{5,24}$/
const IPV4_RE = /^\d{1,3}(\.\d{1,3}){3}$/
const TB_IMAGE_HOST_SUFFIXES = ['.alicdn.com', '.taobaocdn.com', '.tbcdn.cn'] as const

export const TB_TPWD_SELECT_FIELDS = {
  tbTpwd: true,
} as const

export const TB_CATALOG_SELECT_FIELDS = {
  tbItemId: true,
  tbUrl: true,
  ...TB_TPWD_SELECT_FIELDS,
} as const

export const TB_TPWD_RESPONSE_HEADERS: Record<string, string> = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'Referrer-Policy': 'no-referrer',
}

/** 仅允许淘宝/天猫及官方推广短链白名单域名。 */
export function isAllowedTaobaoHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/\.$/, '')
  if (!host || IPV4_RE.test(host) || host.includes(':')) return false
  return (
    host === 'taobao.com' ||
    host.endsWith('.taobao.com') ||
    host === 'tmall.com' ||
    host.endsWith('.tmall.com') ||
    host === 'm.tb.cn'
  )
}

/** 淘宝主图下载 SSRF 域名白名单（仅限 *.alicdn.com / *.taobaocdn.com / *.tbcdn.cn）。 */
export function isSafeTaobaoImageUrl(input: string): boolean {
  const raw = input.trim()
  if (!raw || !/^https:\/\//i.test(raw)) return false
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return false
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return false
  const host = url.hostname.trim().toLowerCase().replace(/\.$/, '')
  if (!host || IPV4_RE.test(host) || host.includes(':')) return false
  return TB_IMAGE_HOST_SUFFIXES.some(
    (suffix) => host.endsWith(suffix) && host.length > suffix.length,
  )
}

export function normalizeTaobaoImageUrl(input: unknown): string | null {
  if (typeof input !== 'string') return null
  let raw = input.trim()
  if (!raw) return null
  if (raw.startsWith('//')) raw = `https:${raw}`
  if (raw.startsWith('http://')) raw = `https://${raw.slice('http://'.length)}`
  if (!isSafeTaobaoImageUrl(raw)) return null
  return new URL(raw).toString()
}

function parseSafeTbHttpsUrl(input: string): { url: URL; host: string } | null {
  const raw = input.trim()
  if (!raw || raw.length > 2048) return null
  if (/[\u0000-\u0020\u007f]/.test(raw)) return null
  if (!/^https:\/\//i.test(raw)) return null

  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }
  if (url.protocol !== 'https:') return null
  if (url.username || url.password || url.port) return null

  const host = url.hostname.trim().toLowerCase().replace(/\.$/, '')
  if (!isAllowedTaobaoHost(host)) return null
  return { url, host }
}

/**
 * 规范化淘宝/天猫商品或推广链接；仅允许白名单域名的 `https://` URL。
 */
export function normalizeTbUrl(input: unknown): string | null {
  if (typeof input !== 'string') return null
  const parsed = parseSafeTbHttpsUrl(input)
  if (!parsed) return null
  parsed.url.hash = ''
  return parsed.url.toString()
}

/** Payload 字段校验：空值合法；非空须为白名单域名 `https://` 链接。 */
export function isValidTbUrl(value: unknown): boolean {
  if (value == null || value === '') return true
  return typeof value === 'string' && normalizeTbUrl(value) !== null
}

/**
 * 从纯数字或淘宝/天猫 URL（如 `item.taobao.com/item.htm?id=...`、`detail.tmall.com/item.htm?id=...`）
 * 提取纯数字淘宝商品 ID。
 */
export function parseTbItemId(input: unknown): string | null {
  if (typeof input !== 'string') return null
  const raw = input.trim()
  if (!raw) return null
  if (TB_ITEM_ID_RE.test(raw)) return raw

  const parsed = parseSafeTbHttpsUrl(raw)
  if (!parsed) return null

  for (const key of ['id', 'itemId', 'item_id', 'num_iid'] as const) {
    const val = parsed.url.searchParams.get(key)?.trim()
    if (val && TB_ITEM_ID_RE.test(val)) return val
  }

  const fromPath = parsed.url.pathname.match(/\/i(\d{5,24})\.htm(?:l)?$/i)
  return fromPath?.[1] ?? null
}

/** Payload 字段校验：空值合法；非空须能解析出纯数字淘宝商品 ID。 */
export function isValidTbItemId(value: unknown): boolean {
  if (value == null || value === '') return true
  return typeof value === 'string' && parseTbItemId(value) !== null
}

export function tbUrlFromItemId(itemId: string): string {
  return `https://item.taobao.com/item.htm?id=${itemId}`
}

export type TbTpwdValidationResult =
  | { ok: true; value: string | null }
  | { ok: false; error: string }

/**
 * 清洗并校验淘口令文本（`￥xxxx￥` 等）：
 * - 允许空值返回 `null`；
 * - 拒绝 HTML 尖括号、`javascript:` / `data:` 协议、控制字符与未列白名单的外链。
 */
export function validateTbTpwd(raw: unknown): TbTpwdValidationResult {
  if (raw == null || raw === '') return { ok: true, value: null }
  if (typeof raw !== 'string') return { ok: false, error: '淘口令格式不正确' }

  const cleaned = raw.replace(/[\u200B-\u200D\uFEFF]/g, '').trim()
  if (!cleaned) return { ok: true, value: null }
  if (cleaned.length < 4 || cleaned.length > 256) {
    return { ok: false, error: '淘口令长度须在 4 ~ 256 个字符之间' }
  }
  if (/[\u0000-\u001f\u007f]/.test(cleaned)) {
    return { ok: false, error: '淘口令不能包含换行或控制字符' }
  }
  if (/[<>]/.test(cleaned) || /(?:javascript|data|vbscript):/i.test(cleaned)) {
    return { ok: false, error: '淘口令包含非法字符' }
  }

  // 若口令末尾附带短链（常见格式如 `87￥ ABC123 ￥ https://m.tb.cn/...`），短链域名也必须命中白名单。
  const embeddedUrls = cleaned.match(/https?:\/\/\S+/gi) ?? []
  for (const candidate of embeddedUrls) {
    if (!normalizeTbUrl(candidate)) {
      return { ok: false, error: '淘口令中包含非淘宝/天猫白名单域名的链接' }
    }
  }

  return { ok: true, value: cleaned }
}

export function normalizeTbTpwd(raw: unknown): string | null {
  const res = validateTbTpwd(raw)
  return res.ok ? res.value : null
}

export function isValidTbTpwd(value: unknown): boolean {
  return validateTbTpwd(value).ok
}

export type TbFields = { tbItemId: string | null; tbUrl: string | null }

export type TbFieldsResult =
  | ({ ok: true } & TbFields)
  | { ok: false; field: 'tbItemId' | 'tbUrl'; error: string }

/**
 * 规范化管理员输入的淘宝 ID 与链接：
 * - 支持在商品 ID 框直接粘贴 `item.taobao.com` / `detail.tmall.com` 链接并自动抽出纯数字 ID；
 * - 若未单独填写 `tbUrl`：粘贴链接时保留规范化链接，只填纯数字 ID 时生成 `https://item.taobao.com/item.htm?id=<id>`；
 * - 若同时填了白名单推广短链（如 `s.click.taobao.com` / `uland.taobao.com` / `m.tb.cn`）与商品 ID，两者共存保留。
 */
export function resolveTbFields(itemIdRaw: unknown, urlRaw: unknown): TbFieldsResult {
  const itemText = typeof itemIdRaw === 'string' ? itemIdRaw.trim() : ''
  const urlText = typeof urlRaw === 'string' ? urlRaw.trim() : ''
  if (!itemText && !urlText) return { ok: true, tbItemId: null, tbUrl: null }

  let tbItemId: string | null = null
  let pastedUrlFromItem: string | null = null
  if (itemText) {
    tbItemId = parseTbItemId(itemText)
    if (!tbItemId) {
      return {
        ok: false,
        field: 'tbItemId',
        error: '淘宝商品 ID 须为 5~24 位数字，或直接粘贴 item.taobao.com / detail.tmall.com 链接',
      }
    }
    if (/^https:\/\//i.test(itemText)) {
      pastedUrlFromItem = normalizeTbUrl(itemText)
    }
  }

  let tbUrl: string | null = null
  if (urlText) {
    tbUrl = normalizeTbUrl(urlText)
    if (!tbUrl) {
      return {
        ok: false,
        field: 'tbUrl',
        error:
          '淘宝链接只允许 https:// 的 taobao.com / tmall.com / s.click.taobao.com / uland.taobao.com / m.tb.cn 白名单域名',
      }
    }
    tbItemId ??= parseTbItemId(urlText)
  }

  return {
    ok: true,
    tbItemId,
    tbUrl: tbUrl ?? pastedUrlFromItem ?? (tbItemId ? tbUrlFromItemId(tbItemId) : null),
  }
}

export type TbSyncParsedInput =
  | {
      ok: true
      kind: 'item-id' | 'url'
      tbItemId: string | null
      tbUrl: string
    }
  | { ok: false; error: string }

/** 解析后台「同步淘宝商品」单输入框（纯数字 ID 或淘宝/天猫/联盟白名单链接）。 */
export function parseTbSyncInput(input: unknown): TbSyncParsedInput {
  const raw = typeof input === 'string' ? input.trim() : ''
  if (!raw) {
    return { ok: false, error: '请输入淘宝商品 ID、taobao.com/tmall.com 链接或 m.tb.cn 推广短链' }
  }

  if (TB_ITEM_ID_RE.test(raw)) {
    return {
      ok: true,
      kind: 'item-id',
      tbItemId: raw,
      tbUrl: tbUrlFromItemId(raw),
    }
  }

  const normalized = normalizeTbUrl(raw)
  if (!normalized) {
    return {
      ok: false,
      error:
        '仅支持 5~24 位数字 ID 或 https:// 开头的 taobao.com / tmall.com / s.click.taobao.com / uland.taobao.com / m.tb.cn 链接',
    }
  }

  return {
    ok: true,
    kind: 'url',
    tbItemId: parseTbItemId(normalized),
    tbUrl: normalized,
  }
}

/**
 * 解析 `/go/p/[id]/tb` 的唯一可信淘宝跳转目标（严格限制 `https://` + 淘宝/天猫域名白名单，
 * 优先 `tbUrl`，次选 `tbItemId` 构造的标准商品页链接，严防开放重定向）。
 */
export function resolveSafeTbTargetUrl(
  product: { tbUrl?: string | null; tbItemId?: string | null } | null | undefined,
): string | null {
  if (!product) return null
  const fromUrl = typeof product.tbUrl === 'string' ? normalizeTbUrl(product.tbUrl) : null
  if (fromUrl) return fromUrl
  const itemId = typeof product.tbItemId === 'string' ? parseTbItemId(product.tbItemId) : null
  if (itemId) return tbUrlFromItemId(itemId)
  return null
}

/** 派生是否配置了有效淘宝跳转链接（纯布尔，绝不暴露明文链接或商品 ID）。 */
export function deriveHasTaobaoUrl(
  product: { tbUrl?: string | null; tbItemId?: string | null } | null | undefined,
): boolean {
  return resolveSafeTbTargetUrl(product) !== null
}

/** 对非管理员与公开投影仅暴露布尔标记 `hasTaobao`，绝不暴露原口令或淘宝链接。 */
export function deriveHasTaobao(product: { tbTpwd?: string | null } | null | undefined): boolean {
  return normalizeTbTpwd(product?.tbTpwd) !== null
}

/** 剥离所有淘宝私有栏位明文，仅保留派生布尔 `hasTaobao`（供需求清单等投影模块无字面引用调用）。 */
export function stripTbFieldsWithFlag<T extends Record<string, unknown>>(
  doc: T,
): Omit<T, 'tbItemId' | 'tbUrl' | 'tbTpwd' | 'tbSyncedAt'> & { hasTaobao: boolean } {
  const {
    tbItemId: _a,
    tbUrl: _b,
    tbTpwd: rawTpwd,
    tbSyncedAt: _c,
    ...rest
  } = doc as T & {
    tbItemId?: unknown
    tbUrl?: unknown
    tbTpwd?: string | null
    tbSyncedAt?: unknown
  }
  return {
    ...(rest as Omit<T, 'tbItemId' | 'tbUrl' | 'tbTpwd' | 'tbSyncedAt'>),
    hasTaobao: deriveHasTaobao({ tbTpwd: rawTpwd }),
  }
}

export type TbTpwdLookup = (id: string) => Promise<{
  name?: string | null
  status?: string | null
  tbTpwd?: string | null
} | null>

function tpwdJson(body: unknown, status: number): Response {
  return Response.json(body, {
    status,
    headers: TB_TPWD_RESPONSE_HEADERS,
  })
}

/**
 * 小程序/业主端按需获取单品淘口令：
 * - 仅对在售（`status === 'active'`）且存在合法 `tbTpwd` 的产品返回 200 `{ ok: true, tpwd, productName }`；
 * - 未上架、缺失或口令为空一律返回 404；
 * - 无论 200 或 404，响应头均强制附带防缓存 / 禁收录 / 防引荐三隐私头。
 *
 * 注意：此模块被 `Products.ts` 引用，严禁在内部 import `@/lib/payload`（防止将服务端配置打入客户端组件树），
 * `lookup` 由调用方（`mp/v1/products/[id]/tb-tpwd/route.ts` 或单测）注入。
 */
export async function handleMpProductTaobaoTpwd(
  rawId: string,
  lookup: TbTpwdLookup,
): Promise<Response> {
  const id = rawId.trim()
  if (!id || id.length > 128 || /[\s/\\]/.test(id)) {
    return tpwdJson({ ok: false, error: '产品不存在或暂未配置淘口令' }, 404)
  }

  const product = await lookup(id).catch(() => null)
  if (!product || product.status !== 'active') {
    return tpwdJson({ ok: false, error: '产品不存在或已下架' }, 404)
  }

  const tpwd = normalizeTbTpwd(product.tbTpwd)
  if (!tpwd) {
    return tpwdJson({ ok: false, error: '该产品暂未配置淘宝同款口令' }, 404)
  }

  const productName = typeof product.name === 'string' ? product.name.trim() : ''
  return tpwdJson({ ok: true, tpwd, productName }, 200)
}
