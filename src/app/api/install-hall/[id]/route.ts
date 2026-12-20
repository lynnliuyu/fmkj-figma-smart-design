import { appAuth } from '@/lib/app-auth'
import { getPublicInstallOrderDetail } from '@/lib/install-marketplace-server'

export const dynamic = 'force-dynamic'

const HEADERS = { 'Cache-Control': 'private, no-store' } as const

/**
 * 脱敏接单大厅详情 API：
 * - 严格剥离业主联系方式、精确门牌号与 platformFeeYuan；
 * - 2D 脱敏几何点位快照仅对 `approved` 合作服务商（或需求单发布者本人）下发。
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params
  const viewer = await appAuth.getCurrentUser().catch(() => null)
  const outcome = await getPublicInstallOrderDetail(String(id ?? '').trim(), viewer)
  if (!outcome.ok) {
    return Response.json(
      { ok: false, error: outcome.error },
      { status: outcome.status, headers: HEADERS },
    )
  }
  return Response.json({ ok: true, ...outcome.data }, { headers: HEADERS })
}
