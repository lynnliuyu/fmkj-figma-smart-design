import { appAuth } from '@/lib/app-auth'
import { loadProjectPlannerState, persistProjectPlannerUpdate } from '@/lib/owner-planner-server'
import { rejectCrossOrigin } from '@/lib/same-origin'

export const dynamic = 'force-dynamic'

const HEADERS = { 'Cache-Control': 'private, no-store' } as const

/**
 * 业主 5 步规划台真实数据库读写 API（Issue #790）：
 * - 强制登录态（未登录 401）+ 写操作同源 CSRF 校验（`rejectCrossOrigin`）+ Payload 行级权限（`overrideAccess: false, user`）；
 * - `PATCH` 将模块化配置（`无主灯/有主灯`、监控、Wi-Fi、窗帘、门锁、传感）与真实商品更换
 *   实时持久化写回 `projects.pointMap`、`projects.defaultProducts` 与关联 `quotes`。
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ projectId: string }> },
): Promise<Response> {
  const user = await appAuth.getCurrentUser()
  if (!user) {
    return Response.json({ ok: false, error: '请先登录' }, { status: 401, headers: HEADERS })
  }
  const { projectId } = await context.params
  const outcome = await loadProjectPlannerState(user, String(projectId ?? '').trim())
  if (!outcome.ok) {
    return Response.json(
      {
        ok: false,
        error: outcome.error,
        ...(outcome.code ? { code: outcome.code } : {}),
      },
      { status: outcome.status, headers: HEADERS },
    )
  }
  return Response.json({ ok: true, ...outcome.data }, { headers: HEADERS })
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ projectId: string }> },
): Promise<Response> {
  const crossOrigin = rejectCrossOrigin(request)
  if (crossOrigin) return crossOrigin
  const user = await appAuth.getCurrentUser()
  if (!user) {
    return Response.json({ ok: false, error: '请先登录' }, { status: 401, headers: HEADERS })
  }
  const { projectId } = await context.params
  const body = await request.json().catch(() => null)
  const outcome = await persistProjectPlannerUpdate(user, String(projectId ?? '').trim(), body)
  if (!outcome.ok) {
    return Response.json(
      {
        ok: false,
        error: outcome.error,
        ...(outcome.code ? { code: outcome.code } : {}),
      },
      { status: outcome.status, headers: HEADERS },
    )
  }
  return Response.json({ ok: true, ...outcome.data }, { headers: HEADERS })
}
