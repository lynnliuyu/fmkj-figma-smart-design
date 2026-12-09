/**
 * 淘宝联盟（Taobao Open Platform / TOP）服务端客户端（Issue #388）。
 *
 * 安全红线：
 * - 所有凭证（`TBK_MP_APP_KEY`、`TBK_MP_APP_SECRET`、`TBK_MP_ADZONE_ID`）一律仅从 `process.env` 读取，
 *   缺失时优雅返回 `{ ok: false, missing, error }`，绝不硬编码任何占位秘钥或真实密钥；
 * - 标准 TOP MD5 签名，请求统一带 `AbortSignal.timeout(15_000)`；
 * - 接口传出/传入链接及主图地址一律经过 `product-tb.ts` 域名白名单与 SSRF 重定向检查；
 * - 绝不修改产品对外售价 `price`。
 */
import crypto from 'node:crypto'

import {
  normalizeTaobaoImageUrl,
  normalizeTbTpwd,
  normalizeTbUrl,
  parseTbSyncInput,
} from '@/lib/product-tb'

export const TB_UNION_GATEWAY_URL = 'https://eco.taobao.com/router/rest'
export const TB_UNION_TIMEOUT_MS = 15_000
export const TB_IMAGE_MAX_BYTES = 10 * 1024 * 1024
export const TB_MISSING_CONFIG_ERROR =
  '未配置淘宝联盟凭证（请检查环境变量 TBK_MP_APP_KEY / TBK_MP_APP_SECRET / TBK_MP_ADZONE_ID）'

const SAFE_TB_GATEWAY_HOSTS = new Set(['eco.taobao.com', 'gw.api.taobao.com'])

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>

export type TaobaoUnionConfig = {
  appKey: string
  appSecret: string
  adzoneId: string
}

export type TaobaoUnionConfigResult =
  | { ok: true; config: TaobaoUnionConfig }
  | { ok: false; missing: string[]; error: string }

export type TbGatewayEnvelopeResult<T = Record<string, unknown>> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: string; subCode?: string; status?: number }

export type TbItemInfoUpgrade = {
  itemId: string
  title: string | null
  pictUrl: string | null
  zkFinalPrice: number | null
  finalPromotionPrice: number | null
  couponAmount: number | null
}

export type TbImageDownloadResult =
  | { ok: true; data: Buffer; mimetype: string; extension: string }
  | { ok: false; error: string }

export type TbSyncExecutionResult =
  | {
      ok: true
      tbItemId: string | null
      tbUrl: string
      tbTpwd: string
      title: string | null
      marketPriceHint: number | null
      image: { data: Buffer; mimetype: string; extension: string } | null
    }
  | { ok: false; status: 400 | 502 | 503; error: string }

/** 仅从环境变量读取淘宝联盟三项凭证。 */
export function readTaobaoUnionConfig(
  env: Record<string, string | undefined> = process.env,
): TaobaoUnionConfigResult {
  const appKey = env.TBK_MP_APP_KEY?.trim() || ''
  const appSecret = env.TBK_MP_APP_SECRET?.trim() || ''
  const adzoneId = env.TBK_MP_ADZONE_ID?.trim() || ''

  const missing: string[] = []
  if (!appKey) missing.push('TBK_MP_APP_KEY')
  if (!appSecret) missing.push('TBK_MP_APP_SECRET')
  if (!adzoneId) missing.push('TBK_MP_ADZONE_ID')

  if (missing.length > 0) {
    return {
      ok: false,
      missing,
      error: `未配置淘宝联盟环境变量：${missing.join('、')}`,
    }
  }

  return { ok: true, config: { appKey, appSecret, adzoneId } }
}

/** 网关地址安全校验：仅允许淘宝官方 HTTPS TOP 网关。 */
export function isSafeTaobaoGatewayUrl(rawUrl: string): boolean {
  try {
    const url = new URL(rawUrl)
    const host = url.hostname.trim().toLowerCase().replace(/\.$/, '')
    return (
      url.protocol === 'https:' && !url.username && !url.password && SAFE_TB_GATEWAY_HOSTS.has(host)
    )
  } catch {
    return false
  }
}

/** 格式化为淘宝 TOP 网关要求的北京时间 `YYYY-MM-DD HH:mm:ss`。 */
export function formatTopTimestamp(date: Date = new Date()): string {
  const shanghai = new Date(date.getTime() + 8 * 60 * 60 * 1000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${shanghai.getUTCFullYear()}-${pad(shanghai.getUTCMonth() + 1)}-${pad(shanghai.getUTCDate())} ${pad(shanghai.getUTCHours())}:${pad(shanghai.getUTCMinutes())}:${pad(shanghai.getUTCSeconds())}`
}

/**
 * 标准淘宝开放平台（TOP）MD5 签名算法：
 * 1. 过滤 `sign` 与空值参数；
 * 2. 按参数名 ASCII 升序拼接 `${key}${value}`；
 * 3. 首尾拼 `appSecret` 后做 UTF-8 MD5 并转大写十六进制。
 */
export function signTaobaoTopParams(params: Record<string, string>, appSecret: string): string {
  const pairs = Object.entries(params)
    .filter(
      ([key, value]) => key !== 'sign' && value !== undefined && value !== null && value !== '',
    )
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))

  const base = `${appSecret}${pairs.map(([k, v]) => `${k}${v}`).join('')}${appSecret}`
  return crypto.createHash('md5').update(base, 'utf8').digest('hex').toUpperCase()
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null
}

function parsePositiveFloat(raw: unknown): number | null {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw > 0 ? Math.round(raw * 100) / 100 : null
  }
  if (typeof raw === 'string') {
    const n = Number(raw.trim())
    return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null
  }
  return null
}

/** 解析 TOP 响应：兼容标准 `*_response` 包裹结构与 `simplify=true` 扁平结构。 */
export function parseTaobaoGatewayEnvelope<T = Record<string, unknown>>(
  rawBody: unknown,
  methodName: string,
): TbGatewayEnvelopeResult<T> {
  const root = asRecord(rawBody)
  if (!root) {
    return { ok: false, error: '淘宝联盟网关返回格式异常' }
  }

  const errObj = asRecord(root.error_response)
  if (errObj) {
    const code =
      typeof errObj.code === 'number' || typeof errObj.code === 'string'
        ? String(errObj.code)
        : undefined
    const subCode = typeof errObj.sub_code === 'string' ? errObj.sub_code : undefined
    const subMsg = typeof errObj.sub_msg === 'string' ? errObj.sub_msg : ''
    const msg = typeof errObj.msg === 'string' ? errObj.msg : '淘宝联盟接口调用失败'
    return {
      ok: false,
      error: subMsg ? `${msg}（${subMsg}）` : msg,
      code,
      subCode,
    }
  }

  const strippedMethod = methodName.startsWith('taobao.')
    ? methodName.slice('taobao.'.length)
    : methodName
  const responseKey = `${strippedMethod.replace(/\./g, '_')}_response`
  const wrapped = asRecord(root[responseKey])
  if (wrapped) {
    return { ok: true, data: wrapped as T }
  }

  return { ok: true, data: root as T }
}

/** 统一调用 TOP 网关：POST 表单参数 + 15 秒超时。 */
export async function callTaobaoGateway<T = Record<string, unknown>>(
  method: string,
  bizParams: Record<string, string | number | boolean | undefined | null>,
  config: TaobaoUnionConfig,
  opts: { fetchFn?: FetchLike; gatewayUrl?: string; timestamp?: string } = {},
): Promise<TbGatewayEnvelopeResult<T>> {
  const gatewayUrl = opts.gatewayUrl ?? TB_UNION_GATEWAY_URL
  if (!isSafeTaobaoGatewayUrl(gatewayUrl)) {
    return { ok: false, error: '淘宝联盟网关地址不安全' }
  }

  const allParams: Record<string, string> = {
    method,
    app_key: config.appKey,
    sign_method: 'md5',
    timestamp: opts.timestamp ?? formatTopTimestamp(),
    format: 'json',
    v: '2.0',
    simplify: 'true',
  }

  for (const [key, val] of Object.entries(bizParams)) {
    if (val === undefined || val === null) continue
    const str = String(val)
    if (str !== '') allParams[key] = str
  }

  const sign = signTaobaoTopParams(allParams, config.appSecret)
  const form = new URLSearchParams({ ...allParams, sign })

  const fetchImpl = opts.fetchFn ?? fetch
  let res: Response
  try {
    res = await fetchImpl(gatewayUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded;charset=utf-8',
      },
      body: form.toString(),
      signal: AbortSignal.timeout(TB_UNION_TIMEOUT_MS),
    })
  } catch {
    return { ok: false, status: 502, error: '请求淘宝联盟网关失败或超时' }
  }

  if (!res.ok) {
    return { ok: false, status: 502, error: `淘宝联盟网关响应异常（HTTP ${res.status}）` }
  }

  let parsedJson: unknown
  try {
    parsedJson = await res.json()
  } catch {
    return { ok: false, status: 502, error: '淘宝联盟网关返回非 JSON 数据' }
  }

  return parseTaobaoGatewayEnvelope<T>(parsedJson, method)
}

/** 将 HTTP 白名单联盟链接规范为 HTTPS 再交由校验器复核。 */
function coerceTaobaoHttpToHttps(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string') return null
  const trimmed = rawUrl.trim()
  if (!trimmed) return null
  const upgraded = /^http:\/\//i.test(trimmed)
    ? `https://${trimmed.slice('http://'.length)}`
    : trimmed
  return normalizeTbUrl(upgraded)
}

/**
 * 11655 · `taobao.tbk.tpwd.create`：根据目标推广/商品 URL 生成淘口令（`￥...￥`）。
 */
export async function createTaobaoTpwd(
  input: { url: string; text?: string; logo?: string; userId?: string },
  config: TaobaoUnionConfig,
  opts: { fetchFn?: FetchLike; gatewayUrl?: string; timestamp?: string } = {},
): Promise<{ ok: true; tpwd: string } | { ok: false; error: string }> {
  const safeUrl = coerceTaobaoHttpToHttps(input.url)
  if (!safeUrl) {
    return { ok: false, error: '生成淘口令的链接不在淘宝/天猫白名单内' }
  }

  const res = await callTaobaoGateway<Record<string, unknown>>(
    'taobao.tbk.tpwd.create',
    {
      url: safeUrl,
      text: input.text?.trim().slice(0, 128),
      logo: input.logo?.trim(),
      user_id: input.userId?.trim(),
    },
    config,
    opts,
  )
  if (!res.ok) return { ok: false, error: res.error }

  const dataNode = asRecord(res.data.data) ?? res.data
  const rawModel =
    (typeof dataNode?.model === 'string' && dataNode.model) ||
    (typeof dataNode?.password_simple === 'string' && dataNode.password_simple) ||
    ''
  const tpwd = normalizeTbTpwd(rawModel)
  if (!tpwd) {
    return { ok: false, error: '淘宝联盟未返回有效淘口令' }
  }
  return { ok: true, tpwd }
}

/**
 * 16189 · `taobao.tbk.item.info.upgrade.get`：查询商品基础物料与优惠/到手参考价信息。
 */
export async function queryTaobaoItemInfoUpgrade(
  itemId: string,
  config: TaobaoUnionConfig,
  opts: {
    fetchFn?: FetchLike
    gatewayUrl?: string
    timestamp?: string
    bizSceneId?: string
    promotionType?: string
  } = {},
): Promise<{ ok: true; item: TbItemInfoUpgrade } | { ok: false; error: string }> {
  const cleanId = itemId.trim()
  if (!cleanId) {
    return { ok: false, error: '缺少商品 ID（item_id）' }
  }

  const res = await callTaobaoGateway<Record<string, unknown>>(
    'taobao.tbk.item.info.upgrade.get',
    {
      item_id: cleanId,
      biz_scene_id: opts.bizSceneId,
      promotion_type: opts.promotionType,
    },
    config,
    opts,
  )
  if (!res.ok) return { ok: false, error: res.error }

  const rawResults = res.data.results
  let firstItem: Record<string, unknown> | null = null
  if (Array.isArray(rawResults)) {
    firstItem = asRecord(rawResults[0])
  } else {
    const resObj = asRecord(rawResults)
    const nestedArr = resObj?.tbk_item_info_get_response ?? resObj?.n_tbk_item
    if (Array.isArray(nestedArr)) firstItem = asRecord(nestedArr[0])
  }

  if (!firstItem) {
    return { ok: false, error: '未查到对应淘宝商品物料信息' }
  }

  const basic = asRecord(firstItem.item_basic_info) ?? firstItem
  const promo = asRecord(firstItem.price_promotion_info) ?? firstItem
  const title = typeof basic?.title === 'string' ? basic.title.trim() || null : null
  const pictUrl = normalizeTaobaoImageUrl(basic?.pict_url)
  const zkFinalPrice = parsePositiveFloat(promo?.zk_final_price)
  const finalPromotionPrice = parsePositiveFloat(promo?.final_promotion_price) ?? zkFinalPrice

  const pathList = Array.isArray(promo?.final_promotion_path_list)
    ? promo.final_promotion_path_list
    : []
  let couponAmount: number | null = null
  for (const entry of pathList) {
    const rec = asRecord(entry)
    const fee = parsePositiveFloat(rec?.promotion_fee)
    if (fee !== null) {
      couponAmount = fee
      break
    }
  }

  return {
    ok: true,
    item: {
      itemId: typeof firstItem.item_id === 'string' ? firstItem.item_id : cleanId,
      title,
      pictUrl,
      zkFinalPrice,
      finalPromotionPrice,
      couponAmount,
    },
  }
}

/**
 * 12340 · `taobao.tbk.spread.get`：官方长链转 `https://m.tb.cn/...` 短链。
 */
export async function convertTaobaoSpreadUrl(
  rawUrl: string,
  config: TaobaoUnionConfig,
  opts: { fetchFn?: FetchLike; gatewayUrl?: string; timestamp?: string } = {},
): Promise<{ ok: true; shortUrl: string } | { ok: false; error: string }> {
  const safeUrl = coerceTaobaoHttpToHttps(rawUrl)
  if (!safeUrl) {
    return { ok: false, error: '待转换的淘宝链接不在安全白名单内' }
  }

  const res = await callTaobaoGateway<Record<string, unknown>>(
    'taobao.tbk.spread.get',
    {
      requests: JSON.stringify([{ url: safeUrl }]),
    },
    config,
    opts,
  )
  if (!res.ok) return { ok: false, error: res.error }

  const resultsNode = res.data.results
  let entry: Record<string, unknown> | null = null
  if (Array.isArray(resultsNode)) {
    entry = asRecord(resultsNode[0])
  } else {
    const resObj = asRecord(resultsNode)
    if (Array.isArray(resObj?.tbk_spread)) {
      entry = asRecord(resObj.tbk_spread[0])
    }
  }

  const errMsg = typeof entry?.err_msg === 'string' ? entry.err_msg : ''
  if (errMsg && errMsg.toUpperCase() !== 'OK') {
    return { ok: false, error: `长链转短链失败（${errMsg}）` }
  }

  const shortUrl = coerceTaobaoHttpToHttps(entry?.content)
  if (!shortUrl) {
    return { ok: false, error: '长链转短链返回链接为空或不在白名单域名内' }
  }

  return { ok: true, shortUrl }
}

/**
 * 27939 · `taobao.tbk.dg.material.optional.upgrade`：全网物料搜索与转链（权限就绪时即可直接调用）。
 */
export async function searchTaobaoMaterialOptionalUpgrade(
  params: {
    q?: string
    materialId?: string
    itemId?: string
    pageSize?: number
    pageNo?: number
    hasCoupon?: boolean
    sort?: string
  },
  config: TaobaoUnionConfig,
  opts: { fetchFn?: FetchLike; gatewayUrl?: string; timestamp?: string } = {},
): Promise<
  | { ok: true; items: Record<string, unknown>[]; totalResults: number }
  | { ok: false; error: string }
> {
  const res = await callTaobaoGateway<Record<string, unknown>>(
    'taobao.tbk.dg.material.optional.upgrade',
    {
      adzone_id: config.adzoneId,
      q: params.q?.trim(),
      material_id: params.materialId?.trim(),
      item_id: params.itemId?.trim(),
      page_size: params.pageSize ?? 20,
      page_no: params.pageNo ?? 1,
      has_coupon: params.hasCoupon,
      sort: params.sort?.trim(),
    },
    config,
    opts,
  )
  if (!res.ok) return { ok: false, error: res.error }

  const rawList = res.data.result_list
  let items: Record<string, unknown>[] = []
  if (Array.isArray(rawList)) {
    items = rawList.map(asRecord).filter((x): x is Record<string, unknown> => x !== null)
  } else {
    const mapData = asRecord(rawList)?.map_data
    if (Array.isArray(mapData)) {
      items = mapData.map(asRecord).filter((x): x is Record<string, unknown> => x !== null)
    }
  }
  const totalResults =
    typeof res.data.total_results === 'number' ? res.data.total_results : items.length

  return { ok: true, items, totalResults }
}

function extensionForMime(mime: string): string | null {
  const base = mime.split(';')[0]?.trim().toLowerCase()
  switch (base) {
    case 'image/jpeg':
    case 'image/jpg':
      return 'jpg'
    case 'image/png':
      return 'png'
    case 'image/webp':
      return 'webp'
    default:
      return null
  }
}

/** 安全下载淘宝主图：逐跳校验 CDN 白名单（*.alicdn.com / *.taobaocdn.com / *.tbcdn.cn）、限制大小与 MIME。 */
export async function downloadTaobaoMainImage(
  rawImageUrl: string,
  opts: { fetchFn?: FetchLike } = {},
): Promise<TbImageDownloadResult> {
  const fetchImpl = opts.fetchFn ?? fetch
  let currentUrl = normalizeTaobaoImageUrl(rawImageUrl)
  if (!currentUrl) {
    return { ok: false, error: '淘宝主图地址不在允许的 CDN 白名单内' }
  }

  let res: Response | null = null
  for (let hop = 0; hop < 4; hop += 1) {
    try {
      res = await fetchImpl(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(TB_UNION_TIMEOUT_MS),
      })
    } catch {
      return { ok: false, error: '下载淘宝主图失败或超时' }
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
      const checked = normalizeTaobaoImageUrl(nextUrl)
      if (!checked) {
        return { ok: false, error: '主图重定向目标不在 CDN 白名单内' }
      }
      currentUrl = checked
      continue
    }
    break
  }

  if (!res || !res.ok) {
    return { ok: false, error: `下载主图失败（HTTP ${res?.status ?? 0}）` }
  }

  const contentType = res.headers.get('content-type') || ''
  const ext = extensionForMime(contentType)
  if (!ext) {
    void res.body?.cancel().catch(() => undefined)
    return { ok: false, error: '淘宝主图响应类型不支持' }
  }

  const contentLength = Number(res.headers.get('content-length') || '0')
  if (Number.isFinite(contentLength) && contentLength > TB_IMAGE_MAX_BYTES) {
    void res.body?.cancel().catch(() => undefined)
    return { ok: false, error: '主图体积超过 10MB 上限' }
  }

  const arrayBuf = await res.arrayBuffer()
  if (arrayBuf.byteLength === 0 || arrayBuf.byteLength > TB_IMAGE_MAX_BYTES) {
    return { ok: false, error: '主图内容为空或超过 10MB 上限' }
  }

  return {
    ok: true,
    data: Buffer.from(arrayBuf),
    mimetype: contentType.split(';')[0]?.trim().toLowerCase() || 'image/jpeg',
    extension: ext,
  }
}

/**
 * 单品淘宝联盟全链路同步编排：
 * - 校验并解析商品 ID / 白名单链接；
 * - 调用 `16189` 查物料详情与参考价/主图；
 * - 若为长链，尝试调用 `12340` 转为官方 `m.tb.cn` 短链；
 * - 调用 `11655` 生成 `￥...￥` 淘口令并经 `normalizeTbTpwd` 二次校验。
 */
export async function executeTbProductSync(args: {
  input: string
  productName: string
  existingItemId?: string | null
  existingUrl?: string | null
  hasExistingImage?: boolean
  overwriteImage?: boolean
  config?: TaobaoUnionConfig
  env?: Record<string, string | undefined>
  fetchFn?: FetchLike
  gatewayUrl?: string
  timestamp?: string
}): Promise<TbSyncExecutionResult> {
  const cfg = args.config
    ? { ok: true as const, config: args.config }
    : readTaobaoUnionConfig(args.env)
  if (!cfg.ok) {
    return { ok: false, status: 503, error: TB_MISSING_CONFIG_ERROR }
  }

  const parsed = parseTbSyncInput(args.input || args.existingUrl || args.existingItemId || '')
  if (!parsed.ok) {
    return { ok: false, status: 400, error: parsed.error }
  }

  const gwOpts = {
    fetchFn: args.fetchFn,
    gatewayUrl: args.gatewayUrl,
    timestamp: args.timestamp,
  }

  const itemId = parsed.tbItemId ?? (args.existingItemId?.trim() || null)
  let resolvedTitle: string | null = null
  let marketPriceHint: number | null = null
  let downloadedImage: { data: Buffer; mimetype: string; extension: string } | null = null

  if (itemId) {
    const infoRes = await queryTaobaoItemInfoUpgrade(itemId, cfg.config, gwOpts)
    if (infoRes.ok) {
      resolvedTitle = infoRes.item.title
      marketPriceHint = infoRes.item.finalPromotionPrice ?? infoRes.item.zkFinalPrice
      if (infoRes.item.pictUrl && (!args.hasExistingImage || args.overwriteImage)) {
        const imgRes = await downloadTaobaoMainImage(infoRes.item.pictUrl, {
          fetchFn: args.fetchFn,
        })
        if (imgRes.ok) {
          downloadedImage = imgRes
        }
      }
    }
  }

  let targetUrl = parsed.tbUrl
  if (!targetUrl.startsWith('https://m.tb.cn/')) {
    const spreadRes = await convertTaobaoSpreadUrl(targetUrl, cfg.config, gwOpts)
    if (spreadRes.ok) {
      targetUrl = spreadRes.shortUrl
    }
  }

  const tpwdRes = await createTaobaoTpwd(
    {
      url: targetUrl,
      text: resolvedTitle ?? args.productName,
    },
    cfg.config,
    gwOpts,
  )
  if (!tpwdRes.ok) {
    return { ok: false, status: 502, error: tpwdRes.error }
  }

  return {
    ok: true,
    tbItemId: itemId,
    tbUrl: targetUrl,
    tbTpwd: tpwdRes.tpwd,
    title: resolvedTitle,
    marketPriceHint,
    image: downloadedImage,
  }
}
