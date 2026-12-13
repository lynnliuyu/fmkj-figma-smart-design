import { relId } from '@/lib/access'
import { getCatalog } from '@/lib/cached-data'
import { getPayloadClient } from '@/lib/payload'
import {
  buildEeveeProjectTwinPayload,
  type EeveeProjectTwinPayload,
  type Twin3dProjectSource,
  type Twin3dQuoteSource,
} from '@/lib/twin3d-payload'

/**
 * 服务端单一组装入口：拉取项目报价单、合同定稿关系与产品目录，
 * 构建完整（或分享脱敏后的）EeveeProjectTwinPayload。
 */
export async function assembleProjectTwinPayload(opts: {
  project: Twin3dProjectSource
  redactForShare: boolean
  sheetId?: string | null
}): Promise<EeveeProjectTwinPayload | null> {
  const payload = await getPayloadClient()
  const [catalog, quotesRes, contractsRes] = await Promise.all([
    getCatalog(),
    payload.find({
      collection: 'quotes',
      where: { project: { equals: opts.project.id } },
      sort: '-updatedAt',
      limit: 20,
      depth: 1,
      overrideAccess: true,
      select: {
        title: true,
        status: true,
        updatedAt: true,
        items: true,
      },
    }),
    payload.find({
      collection: 'contracts',
      where: { project: { equals: opts.project.id } },
      limit: 1,
      depth: 0,
      overrideAccess: true,
      select: { quote: true },
    }),
  ])

  const contractQuoteId = relId((contractsRes.docs[0] as { quote?: unknown } | undefined)?.quote)

  return buildEeveeProjectTwinPayload({
    project: opts.project,
    products: catalog.map((p) => ({
      id: p.id,
      name: p.name,
      sku: p.sku,
      deviceType: p.deviceType,
      status: p.status,
      price: p.price,
      brand: p.brand ? { name: p.brand.name } : null,
      image: p.image,
    })),
    quotes: quotesRes.docs as unknown as Twin3dQuoteSource[],
    contractQuoteId,
    redactForShare: opts.redactForShare,
    sheetId: opts.sheetId,
  })
}
