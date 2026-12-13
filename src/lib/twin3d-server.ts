import type { Payload } from 'payload'

import { relId } from '@/lib/access'
import { getCatalog } from '@/lib/cached-data'
import { getPayloadClient } from '@/lib/payload'
import { withProjectLock } from '@/lib/project-lock'
import {
  buildEeveeProjectTwinPayload,
  upsertTwin3dFloorShell,
  type EeveeProjectTwinPayload,
  type Twin3dProjectSource,
  type Twin3dQuoteSource,
  type Twin3dShell,
  type Twin3dStoredValue,
} from '@/lib/twin3d-payload'
import { inspectProjectFloorplan } from '@/lib/twin3d-vision-core'
import type { User } from '@/payload-types'

/**
 * 在同一 PostgreSQL 行锁事务（`SELECT id FROM projects WHERE id = $1 FOR UPDATE`）内
 * 重读最新 `projects.twin3d` 与 `pointMap`、合并目标楼层并原子写回，彻底杜绝同一项目
 * 并发保存或并发生成/保存不同楼层时的「读-改-写」丢层竞态。
 */
export async function persistProjectTwin3dFloor(opts: {
  payload: Payload
  projectId: string
  user: User
  sheetId?: string | null
  shell: Twin3dShell | null
}): Promise<{ nextStored: Twin3dStoredValue | null; latestPointMap: unknown }> {
  return withProjectLock(opts.payload, opts.projectId, async (req) => {
    const latest = await opts.payload.findByID({
      collection: 'projects',
      id: opts.projectId,
      depth: 0,
      user: opts.user,
      overrideAccess: false,
      req,
      select: { pointMap: true, twin3d: true },
    })
    const latestPointMap = (latest as { pointMap?: unknown }).pointMap
    const latestTwin3d = (latest as { twin3d?: unknown }).twin3d
    const legacySheetId = inspectProjectFloorplan(latestPointMap).sheet?.id ?? null
    const nextStored = upsertTwin3dFloorShell(latestTwin3d, {
      sheetId: opts.sheetId,
      shell: opts.shell,
      legacySheetId,
    })

    await opts.payload.update({
      collection: 'projects',
      id: opts.projectId,
      data: { twin3d: nextStored } as never,
      user: opts.user,
      overrideAccess: false,
      req,
      depth: 0,
    })

    return { nextStored, latestPointMap }
  })
}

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
