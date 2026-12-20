import { getOwnerInstallOrderById, updateOwnerInstallOrder } from '@/lib/install-marketplace-server'
import { fail, mpRoute, ok, readJson } from '@/lib/mp/http'

export const dynamic = 'force-dynamic'

const NO_STORE = { headers: { 'Cache-Control': 'private, no-store' } } as const

/**
 * 小程序端单条安装调试需求单读写 API（Issue #791）：
 * - 严格限定需求单创建者访问与修改/关闭（404/403 隔离），零 `platformFeeYuan` 或未撮合前联系方式泄露。
 */
export const GET = mpRoute<{ id: string }>(async ({ user, params }) => {
  const outcome = await getOwnerInstallOrderById(user, String(params.id ?? '').trim())
  if (!outcome.ok) return fail(outcome.status, outcome.error)
  return ok({ order: outcome.data }, NO_STORE)
})

export const PUT = mpRoute<{ id: string }>(async ({ request, user, params }) => {
  const body = await readJson(request)
  const outcome = await updateOwnerInstallOrder(user, String(params.id ?? '').trim(), body)
  if (!outcome.ok) return fail(outcome.status, outcome.error)
  return ok({ order: outcome.data }, NO_STORE)
})
