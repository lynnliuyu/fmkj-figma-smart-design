import { fail, mpRoute, ok, readJson } from '@/lib/mp/http'
import { loadProjectPlannerState, persistProjectPlannerUpdate } from '@/lib/owner-planner-server'

export const dynamic = 'force-dynamic'

const NO_STORE = { headers: { 'Cache-Control': 'private, no-store' } } as const

/**
 * 小程序端业主 5 步规划台真库读写 API（Issue #791）：
 * - 100% 复用 Stage 1 `owner-planner-server.ts`，与网页端 `/api/express/planner/[projectId]` 同源读写 Postgres；
 * - 强制 `mpRoute` 登录态（未登录 401）+ 行级归属校验（403/404）+ `withProjectLock` 事务原子回滚；
 * - 因 `wx.request` 不支持 PATCH，修改统一使用 `PUT`。
 */
export const GET = mpRoute<{ projectId: string }>(async ({ user, params }) => {
  const outcome = await loadProjectPlannerState(user, String(params.projectId ?? '').trim())
  if (!outcome.ok) return fail(outcome.status, outcome.error, outcome.code)
  return ok(outcome.data, NO_STORE)
})

export const PUT = mpRoute<{ projectId: string }>(async ({ request, user, params }) => {
  const body = await readJson(request)
  const outcome = await persistProjectPlannerUpdate(
    user,
    String(params.projectId ?? '').trim(),
    body,
  )
  if (!outcome.ok) return fail(outcome.status, outcome.error, outcome.code)
  return ok(outcome.data, NO_STORE)
})
