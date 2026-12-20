import type { ProcurementMode } from '@/lib/install-marketplace'
import { listPublicInstallOrders } from '@/lib/install-marketplace-server'

export const dynamic = 'force-dynamic'

const HEADERS = { 'Cache-Control': 'private, no-store' } as const

/**
 * 公开脱敏接单大厅列表 API（严禁返回任何业主姓名/手机/微信/精确门牌号/底价/平台手续费）。
 */
export async function GET(request: Request): Promise<Response> {
  const url = new URL(request.url)
  const city = url.searchParams.get('city')?.trim() || null
  const rawMode = url.searchParams.get('procurementMode')
  const procurementMode: ProcurementMode | null =
    rawMode === 'self_buy' || rawMode === 'full_managed' ? rawMode : null
  const rawMin = Number(url.searchParams.get('minBudget') || '')
  const rawMax = Number(url.searchParams.get('maxBudget') || '')

  const orders = await listPublicInstallOrders({
    city,
    procurementMode,
    minBudget: Number.isFinite(rawMin) && rawMin > 0 ? rawMin : null,
    maxBudget: Number.isFinite(rawMax) && rawMax > 0 ? rawMax : null,
  })
  return Response.json({ ok: true, orders }, { headers: HEADERS })
}
