import { NextResponse } from 'next/server'

import { loadPublicDemoCatalog } from '@/app/(frontend)/demo/_components/load-demo-catalog'
import { filterDemoCatalogForHouse, type DemoHouseSlug } from '@/lib/demo-project-overview'
import { getCatalogCandidates, type PlannerEcosystem } from '@/lib/owner-planner'

export const dynamic = 'force-dynamic'

const VALID_HOUSES = new Set<DemoHouseSlug>(['110', '180'])
const VALID_ECOS = new Set<PlannerEcosystem>(['mijia', 'aqara'])
const DEVICE_TYPE_RE = /^[a-z0-9-]+$/

/**
 * 公开示例项目按需产品候选只读接口（Wave 2B-4）：
 * - 严格复用 `loadPublicDemoCatalog()` 默认拒绝白名单（0 成本底价 / 0 原始外链 / 0 淘口令）；
 * - 仅接受 `house=110|180` 与可选 `eco=mijia|aqara`、`deviceType` 白名单参数；
 * - 供 `/demo/110` 与 `/demo/180` 在用户点击「更换商品」或切换生态时按需拉取真实候选。
 */
export async function GET(request: Request) {
  const url = new URL(request.url)
  const rawHouse = url.searchParams.get('house')?.trim() ?? ''
  if (!VALID_HOUSES.has(rawHouse as DemoHouseSlug)) {
    return NextResponse.json({ error: '无效的示例户型参数' }, { status: 400 })
  }
  const house = rawHouse as DemoHouseSlug

  const rawEco = url.searchParams.get('eco')?.trim() ?? ''
  let eco: PlannerEcosystem | undefined
  if (rawEco) {
    if (!VALID_ECOS.has(rawEco as PlannerEcosystem)) {
      return NextResponse.json({ error: '无效的生态参数' }, { status: 400 })
    }
    eco = rawEco as PlannerEcosystem
  }

  const rawDeviceType = url.searchParams.get('deviceType')?.trim() ?? ''
  if (rawDeviceType && (rawDeviceType.length > 64 || !DEVICE_TYPE_RE.test(rawDeviceType))) {
    return NextResponse.json({ error: '无效的设备类型参数' }, { status: 400 })
  }

  const fullCatalog = await loadPublicDemoCatalog()
  const houseCatalog = filterDemoCatalogForHouse(house, fullCatalog)
  const items = rawDeviceType
    ? getCatalogCandidates(rawDeviceType, houseCatalog, eco)
    : houseCatalog

  return NextResponse.json(
    {
      house,
      eco: eco ?? null,
      deviceType: rawDeviceType || null,
      items,
    },
    {
      headers: {
        'Cache-Control': 'public, max-age=300, stale-while-revalidate=600',
      },
    },
  )
}
