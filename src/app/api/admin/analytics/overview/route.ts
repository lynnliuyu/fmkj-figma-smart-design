import { loadAdminAnalyticsOverview, parseOverviewRange } from '@/lib/admin-analytics'
import { requireCmsAdminSession } from '@/lib/admin-analytics-auth'

export const dynamic = 'force-dynamic'

const NO_STORE = { 'Cache-Control': 'private, no-store' }

export async function GET(request: Request): Promise<Response> {
  const auth = await requireCmsAdminSession(request)
  if (!auth.ok) {
    return Response.json(
      { ok: false, error: auth.error },
      { status: auth.status, headers: NO_STORE },
    )
  }

  try {
    const url = new URL(request.url)
    const range = parseOverviewRange(url.searchParams.get('range'))
    const overview = await loadAdminAnalyticsOverview(range)
    return Response.json({ ok: true, data: overview }, { status: 200, headers: NO_STORE })
  } catch {
    return Response.json(
      { ok: false, error: '加载运营驾驶舱数据失败，请稍后重试' },
      { status: 500, headers: NO_STORE },
    )
  }
}
