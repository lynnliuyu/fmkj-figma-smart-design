/**
 * 京东联盟开放平台服务端客户端（issue #327）。
 *
 * 严格约束：
 * - 凭证只从 `process.env` 读取（`JD_UNION_APP_KEY` / `JD_UNION_SECRET_KEY` / `JD_UNION_SITE_ID`），
 *   绝不在代码、日志或异常/响应中输出密钥；
 * - 网关固定为 `https://api.jd.com/routerjson`（15s 超时）；
 * - 下载主图域名严格限制在 `*.360buyimg.com` 且禁用开放重定向（防 SSRF），落盘到自家 `media`；
 * - 实时查价接口遇 `403` / 无权限时静默降级为 `priceSynced: false`，待权限开通后自动写入
 *   `marketPrice` 与 `jdPriceSyncedAt`，绝不修改对外售价 `price`。
 */
import crypto from 'node:crypto'

import {
  isValidJdItemId,
  normalizeJdImageUrl,
  normalizeJdUrl,
  parseJdSkuId,
  parseJdSyncInput,
  type JdSyncParsedInput,
} from '@/lib/product-jd'

export const JD_UNION_GATEWAY_URL = 'https://api.jd.com/routerjson'
export const JD_UNION_TIMEOUT_MS = 15_000
export const JD_IMAGE_MAX_BYTES = 10 * 1024 * 1024
export const JD_PRICE_PENDING_HINT = '价格接口待开通，可在下方直接填参考价'
export const JD_MISSING_CONFIG_ERROR = '未配置京东联盟凭证'

export type JdUnionConfig = {
  appKey: string
  secretKey: string
  siteId: string
}

export type JdUnionConfigResult =
  | { ok: true; config: JdUnionConfig }
  | { ok: false; code: 'MISSING_CONFIG'; error: string }

export type JdBigfieldResult = {
  skuName: string | null
  mainSkuId: string | null
  inStock: boolean | null
  imageUrls: string[]
  primaryImageUrl: string | null
}

export type JdPriceProbeResult = {
  priceSynced: boolean
  marketPrice: number | null
  priceHint: string | null
}

export type JdImageDownloadResult =
  | {
      ok: true
      data: Buffer
      mimetype: string
      extension: string
      sourceUrl: string
    }
  | { ok: false; error: string }

export type JdGatewayEnvelopeResult<T = unknown> =
  | { ok: true; data: T }
  | { ok: false; code: 'FORBIDDEN' | 'UPSTREAM_ERROR'; status?: number; error: string }

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

/** 从环境变量读取京东联盟凭证；任一缺失返回优雅提示，不抛异常、不泄密钥。 */
export function readJdUnionConfig(
  env: Record<string, string | undefined> = process.env,
): JdUnionConfigResult {
  const appKey = env.JD_UNION_APP_KEY?.trim() || ''
  const secretKey = env.JD_UNION_SECRET_KEY?.trim() || ''
  const siteId = env.JD_UNION_SITE_ID?.trim() || ''
  if (!appKey || !secretKey || !siteId) {
    return { ok: false, code: 'MISSING_CONFIG', error: JD_MISSING_CONFIG_ERROR }
  }
  return { ok: true, config: { appKey, secretKey, siteId } }
}

/** 校验网关地址必须为 `https://api.jd.com/...`（防环境变量或代理注入 SSRF）。 */
export function isSafeJdGatewayUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl)
    return (
      u.protocol === 'https:' &&
      !u.username &&
      !u.password &&
      u.hostname.trim().toLowerCase() === 'api.jd.com'
    )
  } catch {
    return false
  }
}

/** 按北京时间（UTC+8）格式化京东网关要求的 `YYYY-MM-DD HH:mm:ss`。 */
export function formatJdTimestamp(date: Date = new Date()): string {
  const cstMs = date.getTime() + 8 * 60 * 60 * 1000
  const d = new Date(cstMs)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`
}

/**
 * 京东宙斯 / 联盟网关标准 MD5 签名：
 * 1. 排除 `sign` 与空值；
 * 2. 参数名 ASCII 升序；
 * 3. `secret + key1value1key2value2... + secret` UTF-8 MD5 转 32 位大写。
 */
export function signJdUnionParams(
  params: Record<string, string | undefined | null>,
  secretKey: string,
): string {
  const keys = Object.keys(params)
    .filter((k) => k !== 'sign' && params[k] != null && params[k] !== '')
    .sort()
  const joined = keys.map((k) => `${k}${params[k]}`).join('')
  return crypto
    .createHash('md5')
    .update(`${secretKey}${joined}${secretKey}`, 'utf8')
    .digest('hex')
    .toUpperCase()
}

function isForbiddenHint(code: unknown, message: string): boolean {
  const numCode = Number(code)
  if (numCode === 403 || numCode === 401) return true
  return /(?:403|401|无.*权限|没有权限|权限不足|未开通|forbidden|unauthorized|no\s*permission)/i.test(
    message,
  )
}

/** 解析京东 `routerjson` 标准 `_responce` / `_response` 双层 JSON 响应。 */
export function parseJdGatewayEnvelope<T = unknown>(
  method: string,
  rawJson: unknown,
): JdGatewayEnvelopeResult<T> {
  if (!rawJson || typeof rawJson !== 'object' || Array.isArray(rawJson)) {
    return { ok: false, code: 'UPSTREAM_ERROR', error: '京东网关返回格式无效' }
  }
  const obj = rawJson as Record<string, unknown>

  if (obj.error_response && typeof obj.error_response === 'object') {
    const err = obj.error_response as Record<string, unknown>
    const msg = String(err.zh_desc || err.en_desc || err.msg || '京东网关拒绝请求')
    const code = err.code
    if (isForbiddenHint(code, msg)) {
      return { ok: false, code: 'FORBIDDEN', status: 403, error: msg }
    }
    return { ok: false, code: 'UPSTREAM_ERROR', error: msg }
  }

  const baseKey = method.replace(/\./g, '_')
  const wrapper =
    (obj[`${baseKey}_responce`] as Record<string, unknown> | undefined) ??
    (obj[`${baseKey}_response`] as Record<string, unknown> | undefined)

  if (!wrapper || typeof wrapper !== 'object') {
    return { ok: false, code: 'UPSTREAM_ERROR', error: '京东网关响应缺少结果对象' }
  }

  const rawResult = wrapper.queryResult ?? wrapper.getResult ?? wrapper.result ?? wrapper
  let inner: unknown = rawResult
  if (typeof rawResult === 'string') {
    try {
      inner = JSON.parse(rawResult)
    } catch {
      return { ok: false, code: 'UPSTREAM_ERROR', error: '京东接口结果解析失败' }
    }
  }
  if (!inner || typeof inner !== 'object' || Array.isArray(inner)) {
    return { ok: false, code: 'UPSTREAM_ERROR', error: '京东接口结果结构异常' }
  }
  const innerObj = inner as Record<string, unknown>
  const innerCode = Number(innerObj.code)
  const innerMsg = String(innerObj.message || innerObj.msg || '')

  if (Number.isFinite(innerCode) && innerCode !== 200) {
    if (isForbiddenHint(innerCode, innerMsg)) {
      return { ok: false, code: 'FORBIDDEN', status: 403, error: innerMsg || '无接口访问权限' }
    }
    return { ok: false, code: 'UPSTREAM_ERROR', error: innerMsg || `京东接口错误(${innerCode})` }
  }

  return { ok: true, data: innerObj.data as T }
}

async function callJdGateway<T = unknown>(
  method: string,
  bizParams: Record<string, unknown>,
  config: JdUnionConfig,
  opts: { fetchFn?: FetchLike; gatewayUrl?: string; timestamp?: string } = {},
): Promise<JdGatewayEnvelopeResult<T>> {
  const gatewayUrl = opts.gatewayUrl ?? JD_UNION_GATEWAY_URL
  if (!isSafeJdGatewayUrl(gatewayUrl)) {
    return { ok: false, code: 'UPSTREAM_ERROR', error: '非法京东网关地址' }
  }

  const params: Record<string, string> = {
    '360buy_param_json': JSON.stringify(bizParams),
    app_key: config.appKey,
    format: 'json',
    method,
    sign_method: 'md5',
    timestamp: opts.timestamp ?? formatJdTimestamp(),
    v: '1.0',
  }
  params.sign = signJdUnionParams(params, config.secretKey)

  const fetchImpl = opts.fetchFn ?? fetch
  const body = new URLSearchParams(params).toString()

  let res: Response
  try {
    res = await fetchImpl(gatewayUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=utf-8' },
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(JD_UNION_TIMEOUT_MS),
    })
  } catch (error) {
    const isTimeout = error instanceof Error && error.name === 'TimeoutError'
    return {
      ok: false,
      code: 'UPSTREAM_ERROR',
      error: isTimeout ? '京东网关请求超时，请稍后重试' : '无法连接京东网关',
    }
  }

  if (res.status === 401 || res.status === 403) {
    return { ok: false, code: 'FORBIDDEN', status: res.status, error: `HTTP ${res.status}` }
  }
  if (res.status >= 300 && res.status < 400) {
    return { ok: false, code: 'UPSTREAM_ERROR', error: '京东网关返回非预期重定向' }
  }
  if (!res.ok) {
    return {
      ok: false,
      code: 'UPSTREAM_ERROR',
      status: res.status,
      error: `京东网关返回 HTTP ${res.status}`,
    }
  }

  const json = await res.json().catch(() => null)
  return parseJdGatewayEnvelope<T>(method, json)
}

/**
 * 调用 `jd.union.open.goods.bigfield.query`（`sceneId: 1`）拉取高清主图、主 SKU 与在售状态。
 */
export async function queryJdBigfield(
  itemId: string,
  config: JdUnionConfig,
  opts: { fetchFn?: FetchLike; gatewayUrl?: string; timestamp?: string } = {},
): Promise<{ ok: true; data: JdBigfieldResult } | { ok: false; error: string }> {
  if (!isValidJdItemId(itemId) || !itemId.trim()) {
    return { ok: false, error: '无效的京东联盟商品 ID' }
  }
  const res = await callJdGateway<unknown>(
    'jd.union.open.goods.bigfield.query',
    {
      goodsReq: {
        itemIds: [itemId.trim()],
        fields: ['imageInfo', 'baseBigFieldInfo'],
        sceneId: 1,
      },
    },
    config,
    opts,
  )
  if (!res.ok) return { ok: false, error: res.error }

  const list = Array.isArray(res.data) ? res.data : res.data ? [res.data] : []
  const first = list[0]
  if (!first || typeof first !== 'object') {
    return { ok: false, error: '京东未返回该商品详情，请确认 itemId 是否属于联盟精选商品' }
  }
  const item = first as Record<string, unknown>
  const imageInfo =
    item.imageInfo && typeof item.imageInfo === 'object'
      ? (item.imageInfo as Record<string, unknown>)
      : null
  const rawImages = Array.isArray(imageInfo?.imageList) ? imageInfo.imageList : []
  const imageUrls: string[] = []
  for (const entry of rawImages) {
    const rawUrl =
      typeof entry === 'string'
        ? entry
        : entry && typeof entry === 'object'
          ? ((entry as Record<string, unknown>).url ?? (entry as Record<string, unknown>).picUrl)
          : null
    const safe = normalizeJdImageUrl(rawUrl)
    if (safe && !imageUrls.includes(safe)) imageUrls.push(safe)
  }

  const rawSku = item.mainSkuId ?? item.skuId
  const skuStr =
    typeof rawSku === 'number' || typeof rawSku === 'string' ? String(rawSku).trim() : ''
  const mainSkuId = /^\d{5,20}$/.test(skuStr) ? skuStr : null
  const skuName =
    typeof item.skuName === 'string' && item.skuName.trim() ? item.skuName.trim() : null
  const rawStatus = item.saleStatus ?? item.skuStatus ?? item.inStock
  const inStock =
    rawStatus === undefined || rawStatus === null
      ? null
      : !(rawStatus === 0 || rawStatus === '0' || rawStatus === false)

  return {
    ok: true,
    data: {
      skuName,
      mainSkuId,
      inStock,
      imageUrls,
      primaryImageUrl: imageUrls[0] ?? null,
    },
  }
}

/**
 * 调用 `jd.union.open.promotion.common.get`（`sceneId: 1` + `siteId`）生成私有返佣 `clickURL`。
 */
export async function getJdPromotionClickUrl(
  materialId: string,
  config: JdUnionConfig,
  opts: { fetchFn?: FetchLike; gatewayUrl?: string; timestamp?: string } = {},
): Promise<{ ok: true; clickUrl: string } | { ok: false; error: string }> {
  const safeMaterial = normalizeJdUrl(materialId)
  if (!safeMaterial) {
    return { ok: false, error: '无效的推广物料链接' }
  }
  const res = await callJdGateway<unknown>(
    'jd.union.open.promotion.common.get',
    {
      promotionCodeReq: {
        materialId: safeMaterial,
        siteId: config.siteId,
        sceneId: 1,
      },
    },
    config,
    opts,
  )
  if (!res.ok) return { ok: false, error: res.error }

  const payload = Array.isArray(res.data) ? res.data[0] : res.data
  const rawClick =
    payload && typeof payload === 'object'
      ? ((payload as Record<string, unknown>).clickURL ??
        (payload as Record<string, unknown>).shortURL)
      : null
  const safeClick = typeof rawClick === 'string' ? normalizeJdUrl(rawClick) : null
  if (!safeClick) {
    return { ok: false, error: '京东网关未返回有效的 *.jd.com 跳转链接' }
  }
  return { ok: true, clickUrl: safeClick }
}

/**
 * 预留自动查价钩子（`jd.union.open.goods.promotiongoodsinfo.query`）：
 * - 已开通返回 200 且带有效单价 → 返回 `priceSynced: true` 与 `marketPrice`；
 * - 遇到 `403`/无权限 → 静默降级不报错，返回 `priceSynced: false` 与友好提示，绝不阻塞同步。
 */
export async function probeJdPromotionPrice(
  skuOrItemId: string | null,
  config: JdUnionConfig,
  opts: { fetchFn?: FetchLike; gatewayUrl?: string; timestamp?: string } = {},
): Promise<JdPriceProbeResult> {
  const id = skuOrItemId?.trim()
  if (!id || !isValidJdItemId(id)) {
    return { priceSynced: false, marketPrice: null, priceHint: JD_PRICE_PENDING_HINT }
  }

  const res = await callJdGateway<unknown>(
    'jd.union.open.goods.promotiongoodsinfo.query',
    { skuIds: id },
    config,
    opts,
  )

  if (!res.ok) {
    if (res.code === 'FORBIDDEN') {
      return { priceSynced: false, marketPrice: null, priceHint: JD_PRICE_PENDING_HINT }
    }
    return { priceSynced: false, marketPrice: null, priceHint: JD_PRICE_PENDING_HINT }
  }

  const list = Array.isArray(res.data) ? res.data : res.data ? [res.data] : []
  const first = list[0]
  if (!first || typeof first !== 'object') {
    return { priceSynced: false, marketPrice: null, priceHint: JD_PRICE_PENDING_HINT }
  }
  const row = first as Record<string, unknown>
  for (const field of ['wlUnitPrice', 'unitPrice', 'price'] as const) {
    const val = Number(row[field])
    if (Number.isFinite(val) && val > 0 && val <= 10_000_000) {
      return {
        priceSynced: true,
        marketPrice: Math.round(val * 100) / 100,
        priceHint: null,
      }
    }
  }
  return { priceSynced: false, marketPrice: null, priceHint: JD_PRICE_PENDING_HINT }
}

const MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'image/gif': 'gif',
}

function sniffImageMime(
  buf: Buffer,
  urlPath: string,
): { mimetype: string; extension: string } | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mimetype: 'image/jpeg', extension: 'jpg' }
  }
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { mimetype: 'image/png', extension: 'png' }
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mimetype: 'image/webp', extension: 'webp' }
  }
  if (buf.length >= 6 && buf.subarray(0, 3).toString('ascii') === 'GIF') {
    return { mimetype: 'image/gif', extension: 'gif' }
  }
  const extMatch = urlPath.toLowerCase().match(/\.(jpe?g|png|webp|avif)(?:$|\?)/)
  if (extMatch) {
    const ext = extMatch[1] === 'jpeg' ? 'jpg' : extMatch[1]!
    return { mimetype: ext === 'jpg' ? 'image/jpeg' : `image/${ext}`, extension: ext }
  }
  return null
}

/**
 * 严格校宿主白名单并下载京东主图（仅允许 `https://*.360buyimg.com`，逐跳校验重定向，禁止非位图类型）。
 */
export async function downloadJdMainImage(
  rawImageUrl: string,
  opts: { fetchFn?: FetchLike } = {},
): Promise<JdImageDownloadResult> {
  const fetchImpl = opts.fetchFn ?? fetch
  let currentUrl = normalizeJdImageUrl(rawImageUrl)
  if (!currentUrl) {
    return { ok: false, error: '主图地址不在 *.360buyimg.com 白名单内' }
  }

  let res: Response | null = null
  for (let hop = 0; hop < 4; hop += 1) {
    try {
      res = await fetchImpl(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(JD_UNION_TIMEOUT_MS),
      })
    } catch {
      return { ok: false, error: '下载京东主图失败或超时' }
    }

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location')
      void res.body?.cancel().catch(() => undefined)
      if (!location) return { ok: false, error: '主图重定向缺少目标地址' }
      let nextUrl: string
      try {
        nextUrl = new URL(location, currentUrl).toString()
      } catch {
        return { ok: false, error: '主图重定向地址无效' }
      }
      const checked = normalizeJdImageUrl(nextUrl)
      if (!checked) {
        return { ok: false, error: '主图重定向目标不在 *.360buyimg.com 白名单内' }
      }
      currentUrl = checked
      continue
    }
    break
  }

  if (!res || !res.ok) {
    return { ok: false, error: `下载主图失败（HTTP ${res?.status ?? 0}）` }
  }

  const contentLength = Number(res.headers.get('content-length') || 0)
  if (contentLength > JD_IMAGE_MAX_BYTES) {
    void res.body?.cancel().catch(() => undefined)
    return { ok: false, error: '主图体积超过 10MB 限制' }
  }

  const contentType = (res.headers.get('content-type') || '').split(';')[0]!.trim().toLowerCase()
  if (contentType && !contentType.startsWith('image/')) {
    return { ok: false, error: `主图响应不是图片类型（${contentType}）` }
  }
  if (contentType === 'image/svg+xml') {
    return { ok: false, error: '不允许导入 SVG 图片' }
  }

  const arrayBuf = await res.arrayBuffer()
  const data = Buffer.from(arrayBuf)
  if (data.length === 0 || data.length > JD_IMAGE_MAX_BYTES) {
    return { ok: false, error: '主图文件为空或超过大小限制' }
  }

  const headerMime = contentType && MIME_EXT[contentType] ? contentType : null
  const sniffed = sniffImageMime(data, new URL(currentUrl).pathname)
  const mimetype = headerMime ?? sniffed?.mimetype
  const extension = (headerMime ? MIME_EXT[headerMime] : undefined) ?? sniffed?.extension
  if (!mimetype || !extension) {
    return { ok: false, error: '无法识别的主图图片格式' }
  }

  return { ok: true, data, mimetype, extension, sourceUrl: currentUrl }
}

export type JdSyncExecutionResult =
  | {
      ok: true
      parsed: Exclude<JdSyncParsedInput, { ok: false }>
      jdItemId: string | null
      jdSkuId: string | null
      jdAffiliateUrl: string
      image: Extract<JdImageDownloadResult, { ok: true }> | null
      priceSynced: boolean
      marketPrice: number | null
      priceHint: string | null
      skuName: string | null
    }
  | { ok: false; status: number; error: string }

/**
 * 一次完整的京东联盟商品同步流程（可注入 `fetchFn` / `config` 供单测完整驱动）：
 * 解析输入 → 按需查 `bigfield` 拉主图并安全下载 → 调 `promotion.common.get` 生成私有返佣链 → 预留查价降级。
 */
export async function executeJdProductSync(args: {
  input: unknown
  existingItemId?: string | null
  existingSkuId?: string | null
  hasExistingImage?: boolean
  overwriteImage?: boolean
  config?: JdUnionConfig
  fetchFn?: FetchLike
  gatewayUrl?: string
  timestamp?: string
}): Promise<JdSyncExecutionResult> {
  const parsed = parseJdSyncInput(args.input)
  if (!parsed.ok) {
    return { ok: false, status: 400, error: parsed.error }
  }

  const cfgRes = args.config ? ({ ok: true, config: args.config } as const) : readJdUnionConfig()
  if (!cfgRes.ok) {
    return { ok: false, status: 503, error: cfgRes.error }
  }
  const config = cfgRes.config
  const gwOpts = {
    fetchFn: args.fetchFn,
    gatewayUrl: args.gatewayUrl,
    timestamp: args.timestamp,
  }

  const effectiveItemId = parsed.itemId ?? (args.existingItemId?.trim() || null)
  let bigfield: JdBigfieldResult | null = null

  if (effectiveItemId) {
    const bfRes = await queryJdBigfield(effectiveItemId, config, gwOpts)
    if (!bfRes.ok) {
      return { ok: false, status: 502, error: bfRes.error }
    }
    bigfield = bfRes.data
  }

  let jdAffiliateUrl: string
  if (parsed.kind === 'affiliate-url') {
    jdAffiliateUrl = parsed.affiliateUrl
  } else {
    const promoRes = await getJdPromotionClickUrl(parsed.materialId, config, gwOpts)
    if (!promoRes.ok) {
      return { ok: false, status: 502, error: promoRes.error }
    }
    jdAffiliateUrl = promoRes.clickUrl
  }

  let downloadedImage: Extract<JdImageDownloadResult, { ok: true }> | null = null
  const shouldDownloadImage =
    Boolean(bigfield?.primaryImageUrl) && (!args.hasExistingImage || Boolean(args.overwriteImage))
  if (shouldDownloadImage && bigfield?.primaryImageUrl) {
    const imgRes = await downloadJdMainImage(bigfield.primaryImageUrl, { fetchFn: args.fetchFn })
    if (imgRes.ok) {
      downloadedImage = imgRes
    }
  }

  const resolvedSkuId =
    bigfield?.mainSkuId ??
    parsed.jdSkuId ??
    (args.existingSkuId?.trim() ? parseJdSkuId(args.existingSkuId) : null)

  const priceProbe = await probeJdPromotionPrice(resolvedSkuId ?? effectiveItemId, config, gwOpts)

  return {
    ok: true,
    parsed,
    jdItemId: effectiveItemId,
    jdSkuId: resolvedSkuId,
    jdAffiliateUrl,
    image: downloadedImage,
    priceSynced: priceProbe.priceSynced,
    marketPrice: priceProbe.marketPrice,
    priceHint: priceProbe.priceHint,
    skuName: bigfield?.skuName ?? null,
  }
}
