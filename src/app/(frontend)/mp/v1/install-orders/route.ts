import {
  createInstallOrderForOwner,
  getProjectInstallOrderDraft,
  listOwnerInstallOrders,
} from '@/lib/install-marketplace-server'
import { fail, mpRoute, ok, readJson, text } from '@/lib/mp/http'

export const dynamic = 'force-dynamic'

const NO_STORE = { headers: { 'Cache-Control': 'private, no-store' } } as const

/**
 * 小程序端业主安装调试需求单 API（Issue #791）：
 * - 100% 复用 `#787` `install-marketplace-server.ts` 校验、脱敏与行级权限；
 * - 挂载于 `/mp/v1/install-orders`，绝不与 Payload 原生 `/api/install-orders` 冲突；
 * - `GET` 支持 `?draftProjectId=<id>` 拉取脱敏项目概况与推荐安装品类，否则返回当前业主安装单列表。
 */
export const GET = mpRoute(async ({ request, user }) => {
  const draftProjectId = text(new URL(request.url).searchParams.get('draftProjectId'), 80)
  if (draftProjectId) {
    const outcome = await getProjectInstallOrderDraft(user, draftProjectId)
    if (!outcome.ok) return fail(outcome.status, outcome.error)
    return ok({ draft: outcome.data }, NO_STORE)
  }
  const orders = await listOwnerInstallOrders(user)
  return ok({ orders }, NO_STORE)
})

export const POST = mpRoute(async ({ request, user }) => {
  const body = await readJson(request)
  const outcome = await createInstallOrderForOwner(user, body)
  if (!outcome.ok) return fail(outcome.status, outcome.error)
  return ok({ order: outcome.data }, { status: outcome.status, ...NO_STORE })
})
