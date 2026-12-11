import { rejectCrossOrigin } from '@/lib/ai-channels-http'
import { appAuth } from '@/lib/app-auth'
import { smartGenerateProjectPoints } from '@/lib/point-map-smart-vision'

export const maxDuration = 300

const NO_STORE = { 'Cache-Control': 'private, no-store' }

/**
 * 服务端真云端视觉 AI 智能布点接口：
 * - 校验同源 CSRF、登录态 (401)、项目编辑权限与非归档 (403)、已完成规范复刻底图 (400)、并发锁 (409)；
 * - 按 `FLOORPLAN_SMART_POINTS_CREDITS`（默认 2，设为 0 即免费）原子扣费，任意失败全额退还；
 * - 调用 Gemini 4 Neon（主）/ 通义千问 3.7 Plus（备）真识图分房与精准布点，绝不回退假 7 房模板。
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

  const body = (await request.json().catch(() => null)) as {
    sheetId?: unknown
    includeLighting?: unknown
  } | null
  const sheetId =
    typeof body?.sheetId === 'string' && body.sheetId.trim() ? body.sheetId.trim() : null
  const includeLighting = body?.includeLighting !== false

  const { id } = await params
  const res = await smartGenerateProjectPoints({
    projectId: id,
    user,
    sheetId,
    includeLighting,
    mediaAuthorization: request.headers.get('authorization') ?? undefined,
  })
  return Response.json(res.body, { status: res.status, headers: NO_STORE })
}
