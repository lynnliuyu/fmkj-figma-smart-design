import type { Payload } from 'payload'

import { relId } from '@/lib/access'
import { getCatalog } from '@/lib/cached-data'
import { getPayloadClient } from '@/lib/payload'
import { normalizeScene, sceneSheets, type StoredScene } from '@/lib/point-scene'
import { withProjectLock } from '@/lib/project-lock'
import { deriveSheetMmPerUnitFromTwin3dShell } from '@/lib/twin3d-scale-guard'
import {
  buildEeveeProjectTwinPayload,
  resolveTwin3dShellForSheet,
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
 * 重读最新 `projects.twin3d` 与 `pointMap`、解析目标楼层（省略 `sheetId` 时取默认/首个有效图纸）
 * 并原子写回，彻底杜绝同一项目并发丢层竞态及省略 `sheetId` 清空默认楼层时误删整栋的问题。
 */
export async function persistProjectTwin3dFloor(opts: {
  payload: Payload
  projectId: string
  user: User
  sheetId?: string | null
  shell: Twin3dShell | null
}): Promise<{
  nextStored: Twin3dStoredValue | null
  latestPointMap: unknown
  resolvedSheetId: string | null
}> {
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
    const availableSheetIds = sceneSheets(
      normalizeScene(latestPointMap as Partial<StoredScene> | null | undefined).elements,
    ).map((s) => s.id)
    const explicitSheetId = typeof opts.sheetId === 'string' ? opts.sheetId.trim() : ''
    const resolvedSheetId =
      explicitSheetId ||
      resolveTwin3dShellForSheet(latestTwin3d, {
        availableSheetIds,
        primarySheetId: legacySheetId,
      }).sheetId ||
      legacySheetId

    const nextStored = upsertTwin3dFloorShell(latestTwin3d, {
      sheetId: explicitSheetId || null,
      shell: opts.shell,
      legacySheetId,
      availableSheetIds,
    })

    // 若 2D 目标图纸尚无标尺且非手动标定，自动将已校核 3D 壳体比例尺回写至 sheet.mmPerUnit（2D/3D/灯带米数单一真值源）
    let updatedPointMap: unknown = undefined
    if (opts.shell && resolvedSheetId && latestPointMap && typeof latestPointMap === 'object') {
      const rawMap = latestPointMap as { elements?: unknown[]; [key: string]: unknown }
      if (Array.isArray(rawMap.elements)) {
        const sheets = sceneSheets(
          normalizeScene(latestPointMap as Partial<StoredScene> | null | undefined).elements,
        )
        const targetSheet = sheets.find((s) => s.id === resolvedSheetId)
        if (targetSheet) {
          const idx = rawMap.elements.findIndex(
            (el) =>
              el && typeof el === 'object' && (el as { id?: unknown }).id === targetSheet.elementId,
          )
          if (idx >= 0) {
            const rawEl = rawMap.elements[idx] as {
              customData?: Record<string, unknown>
              [key: string]: unknown
            }
            const cd = rawEl.customData ?? {}
            const hasMm =
              typeof cd.mmPerUnit === 'number' && Number.isFinite(cd.mmPerUnit) && cd.mmPerUnit > 0
            if (!hasMm && cd.scaleSource !== 'manual') {
              const derivedMm = deriveSheetMmPerUnitFromTwin3dShell(
                opts.shell,
                targetSheet.width,
                targetSheet.height,
              )
              if (derivedMm !== null) {
                const nextElements = [...rawMap.elements]
                nextElements[idx] = {
                  ...rawEl,
                  customData: {
                    ...cd,
                    mmPerUnit: derivedMm,
                    scaleSource: 'auto',
                  },
                }
                updatedPointMap = { ...rawMap, elements: nextElements }
              }
            }
          }
        }
      }
    }

    await opts.payload.update({
      collection: 'projects',
      id: opts.projectId,
      data: {
        twin3d: nextStored,
        ...(updatedPointMap !== undefined ? { pointMap: updatedPointMap } : {}),
      } as never,
      user: opts.user,
      overrideAccess: false,
      req,
      depth: 0,
    })

    return {
      nextStored,
      latestPointMap: updatedPointMap ?? latestPointMap,
      resolvedSheetId,
    }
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
