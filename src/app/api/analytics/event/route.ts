import {
  isIgnoredAnalyticsPath,
  isKnownCrawlerUserAgent,
  MAX_ANALYTICS_BODY_BYTES,
  parseAnalyticsEventPayload,
} from '@/lib/analytics-schema'
import { appAuth } from '@/lib/app-auth'
import { getPayloadClient } from '@/lib/payload'
import { consumeRateLimit, requestIp } from '@/lib/rate-limit'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'no-store' }

function isAllowedAnalyticsOrigin(request: Request): boolean {
  const origin = request.headers.get('origin')
  if (!origin) return true
  try {
    const originUrl = new URL(origin)
    const hostHeader = request.headers.get('x-forwarded-host') || request.headers.get('host') || ''
    if (hostHeader && originUrl.host.toLowerCase() === hostHeader.toLowerCase()) {
      return true
    }
    const publicUrl = process.env.PUBLIC_URL
    if (publicUrl) {
      const pub = new URL(publicUrl)
      if (originUrl.host.toLowerCase() === pub.host.toLowerCase()) return true
    }
    return false
  } catch {
    return false
  }
}

export async function POST(request: Request): Promise<Response> {
  if (!isAllowedAnalyticsOrigin(request)) {
    return Response.json({ ok: false, error: '不允许的来源' }, { status: 403, headers: NO_STORE })
  }

  if (isKnownCrawlerUserAgent(request.headers.get('user-agent'))) {
    return Response.json({ ok: true, ignored: true }, { status: 202, headers: NO_STORE })
  }

  const contentLength = Number(request.headers.get('content-length') ?? 0)
  if (Number.isFinite(contentLength) && contentLength > MAX_ANALYTICS_BODY_BYTES) {
    return Response.json(
      { ok: false, error: '请求体超出 4KB 上限' },
      { status: 413, headers: NO_STORE },
    )
  }

  let rawText = ''
  try {
    rawText = await request.text()
  } catch {
    return Response.json({ ok: false, error: '无法读取请求体' }, { status: 400, headers: NO_STORE })
  }

  if (Buffer.byteLength(rawText, 'utf8') > MAX_ANALYTICS_BODY_BYTES) {
    return Response.json(
      { ok: false, error: '请求体超出 4KB 上限' },
      { status: 413, headers: NO_STORE },
    )
  }

  let parsedJson: unknown
  try {
    parsedJson = JSON.parse(rawText)
  } catch {
    return Response.json(
      { ok: false, error: '无效的 JSON 格式' },
      { status: 400, headers: NO_STORE },
    )
  }

  const parsed = parseAnalyticsEventPayload(parsedJson)
  if (!parsed.ok) {
    return Response.json({ ok: false, error: parsed.error }, { status: 400, headers: NO_STORE })
  }

  const { event } = parsed
  if (isIgnoredAnalyticsPath(event.path)) {
    return Response.json({ ok: true, ignored: true }, { status: 202, headers: NO_STORE })
  }

  // 轻量内存防刷限流：IP 仅用于内存桶键，绝不落库
  const ip = requestIp(request)
  const ipRate = consumeRateLimit(`analytics:ip:${ip}`, 120, 60_000)
  if (!ipRate.ok) {
    return Response.json(
      { ok: false, error: '上报过于频繁' },
      {
        status: 429,
        headers: { ...NO_STORE, 'Retry-After': String(ipRate.retryAfterSeconds) },
      },
    )
  }

  const visitorRate = consumeRateLimit(`analytics:vis:${event.visitorHash}`, 60, 60_000)
  if (!visitorRate.ok) {
    return Response.json(
      { ok: false, error: '上报过于频繁' },
      {
        status: 429,
        headers: { ...NO_STORE, 'Retry-After': String(visitorRate.retryAfterSeconds) },
      },
    )
  }

  if (event.eventType === 'client_error' && event.meta?.fingerprint) {
    const fpRate = consumeRateLimit(
      `analytics:err:${event.visitorHash}:${event.meta.fingerprint}`,
      12,
      60_000,
    )
    if (!fpRate.ok) {
      return Response.json(
        { ok: false, error: '同指纹错误上报触发防风暴限频' },
        {
          status: 429,
          headers: { ...NO_STORE, 'Retry-After': String(fpRate.retryAfterSeconds) },
        },
      )
    }
  }

  try {
    // 仅由服务端从已校验会话解析 user ID，绝不信任前端传入的 user
    const currentUser = await appAuth.getCurrentUser(false).catch(() => null)
    const payload = await getPayloadClient()
    await payload.create({
      collection: 'site-analytics-events',
      data: {
        eventType: event.eventType,
        path: event.path,
        platform: event.platform,
        ...(event.appVersion ? { appVersion: event.appVersion } : {}),
        visitorHash: event.visitorHash,
        ...(currentUser?.id ? { user: currentUser.id } : {}),
        ...(event.meta ? { meta: event.meta } : {}),
      },
      overrideAccess: true,
      depth: 0,
    })
    return Response.json({ ok: true }, { status: 202, headers: NO_STORE })
  } catch {
    return Response.json({ ok: false, error: '事件写入失败' }, { status: 500, headers: NO_STORE })
  }
}
