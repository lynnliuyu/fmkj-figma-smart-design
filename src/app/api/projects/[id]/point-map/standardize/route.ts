import { rejectCrossOrigin } from '@/lib/ai-channels-http'
import { appAuth } from '@/lib/app-auth'
import { standardizeProjectFloorplan } from '@/lib/floorplan-standardize'

export const maxDuration = 300

const NO_STORE = { 'Cache-Control': 'private, no-store' }

/**
 * 户型图一键「规范复刻」为繁梦标准建筑白底图（默认 2 积分）：
 * - 校验同源 CSRF、登录态 (401)、项目编辑权限与非归档 (403)、已有真实图纸 (400)、同项目并发互斥 (409)；
 * - 余额不足 (<2) 返回 402（0 扣费）；生图/落库任意失败自动全额退还 +2 积分，原图路径保留在 `customData`。
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const crossOrigin = rejectCrossOrigin(request)
  if (crossOrigin) return crossOrigin

  const user = await appAuth.getCurrentUser()
  if (!user) {
    return Response.json(
      { ok: false, error: '登录已过期，请重新登录' },
      { status: 401, headers: NO_STORE },
    )
  }

  const body = (await request.json().catch(() => null)) as { sheetId?: unknown } | null
  const sheetId =
    typeof body?.sheetId === 'string' && body.sheetId.trim() ? body.sheetId.trim() : null

  const { id } = await params
  const res = await standardizeProjectFloorplan({
    projectId: id,
    user,
    sheetId,
    mediaAuthorization: request.headers.get('authorization') ?? undefined,
  })
  return Response.json(res.body, { status: res.status, headers: NO_STORE })
}
