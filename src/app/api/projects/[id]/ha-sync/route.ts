import { pickTwinProjectFields } from '@/app/api/_shared/route-helpers'
import { buildHaSyncSnapshot } from '@/lib/ha-dashboard'
import {
  parseHaSyncConfig,
  readHaSyncTokenFromHeaders,
  verifyHaSyncToken,
} from '@/lib/ha-sync-server'
import { getPayloadClient } from '@/lib/payload'
import { consumeRateLimit } from '@/lib/rate-limit'
import { assembleProjectTwinPayload } from '@/lib/twin3d-server'

const SYNC_HEADERS = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
} as const

const QUERY_TOKEN_KEYS = ['token', 'access_token', 'sync_token', 'ha_token', 'api_key']

function readClientIp(request: Request): string {
  const fwd = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  if (fwd) return fwd.slice(0, 64)
  const real = request.headers.get('x-real-ip')?.trim()
  return real ? real.slice(0, 64) : 'unknown'
}

function syncFail(status: number, error: string, extraHeaders?: Record<string, string>) {
  return Response.json(
    { ok: false, error },
    { status, headers: { ...SYNC_HEADERS, ...extraHeaders } },
  )
}

/**
 * Home Assistant 自定义集成（Lane 2 `#903`）只读同步快照接口。
 *
 * 安全红线：
 * - 仅接受请求头 `Authorization: Bearer <syncToken>` 或 `x-eevee-sync-token`，
 *   严禁 URL `?token=` 传参；
 * - 按 IP + 项目 ID 限流防暴力枚举；
 * - 恒定时间校验 `haSyncConfig.tokenHash`（SHA-256），撤销或禁用后立刻返 401；
 * - `floorplan` 严格走 `redactForShare: true`，零成本/手机号/备注/令牌摘要泄露。
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const url = new URL(request.url)
  if (QUERY_TOKEN_KEYS.some((key) => url.searchParams.has(key))) {
    return syncFail(401, '禁止通过 URL 参数传递同步令牌，请改用 Authorization: Bearer 请求头')
  }

  const { id } = await params
  const ip = readClientIp(request)
  const projRate = consumeRateLimit(`ha-sync:${ip}:${id}`, 60, 60_000)
  if (!projRate.ok) {
    return syncFail(429, '同步请求过于频繁，请稍后重试', {
      'Retry-After': String(projRate.retryAfterSeconds),
    })
  }
  const ipRate = consumeRateLimit(`ha-sync-ip:${ip}`, 180, 60_000)
  if (!ipRate.ok) {
    return syncFail(429, '同步请求过于频繁，请稍后重试', {
      'Retry-After': String(ipRate.retryAfterSeconds),
    })
  }

  const rawToken = readHaSyncTokenFromHeaders(request)
  if (!rawToken) return syncFail(401, '缺少同步令牌')
  const payload = await getPayloadClient()
  const project = await payload
    .findByID({
      collection: 'projects',
      id,
      depth: 0,
      overrideAccess: true,
      select: {
        name: true,
        community: true,
        platform: true,
        pointMap: true,
        defaultProducts: true,
        finalQuote: true,
        twin3d: true,
        haSyncConfig: true,
        updatedAt: true,
      },
    })
    .catch(() => null)

  // 项目不存在与令牌无效统一返回 401，防止枚举项目 ID
  if (!project) return syncFail(401, '同步令牌无效或已撤销')

  const cfg = parseHaSyncConfig((project as { haSyncConfig?: unknown }).haSyncConfig)
  if (!verifyHaSyncToken(cfg, rawToken)) {
    return syncFail(401, '同步令牌无效或已撤销')
  }

  const requestedSheetId = url.searchParams.get('sheetId')?.trim() || undefined
  const floorplan = await assembleProjectTwinPayload({
    project: pickTwinProjectFields(project as Parameters<typeof pickTwinProjectFields>[0]),
    redactForShare: true,
    sheetId: requestedSheetId,
  })
  if (!floorplan) {
    return syncFail(404, '项目尚未生成 3D 空间模型壳')
  }

  const updatedAt =
    cfg.updatedAt ||
    (typeof (project as { updatedAt?: unknown }).updatedAt === 'string'
      ? (project as { updatedAt: string }).updatedAt
      : new Date().toISOString())

  const snapshot = buildHaSyncSnapshot({
    projectId: String(project.id),
    projectName: project.name,
    updatedAt,
    floorplan,
    bindings: cfg.bindings,
  })

  return Response.json(snapshot, { status: 200, headers: SYNC_HEADERS })
}
