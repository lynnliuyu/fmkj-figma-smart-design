import { appAuth } from '@/lib/app-auth'
import { submitInstallBidForPartner } from '@/lib/install-marketplace-server'
import { rejectCrossOrigin } from '@/lib/same-origin'

export const dynamic = 'force-dynamic'

const HEADERS = { 'Cache-Control': 'private, no-store' } as const

/**
 * 服务商提交接单意向 API（L3 强鉴权）：
 * - 未登录 401；
 * - 未入驻 / pending / suspended 服务商严格返回 403；
 * - 严禁自填 `platformFeeYuan` 或改写状态为 `selected`。
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const crossOrigin = rejectCrossOrigin(request)
  if (crossOrigin) return crossOrigin
  const user = await appAuth.getCurrentUser()
  if (!user)
    return Response.json(
      { ok: false, error: '请先登录合作服务商账号' },
      { status: 401, headers: HEADERS },
    )
  const { id } = await context.params
  const body = await request.json().catch(() => null)
  const outcome = await submitInstallBidForPartner(user, String(id ?? '').trim(), body)
  if (!outcome.ok) {
    return Response.json(
      { ok: false, error: outcome.error },
      { status: outcome.status, headers: HEADERS },
    )
  }
  return Response.json(
    { ok: true, bid: outcome.data },
    { status: outcome.status, headers: HEADERS },
  )
}
