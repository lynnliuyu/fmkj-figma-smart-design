import { revalidatePath } from 'next/cache'

import { loadEditableProjectForAi } from '@/lib/ai-pipeline-guard'
import {
  computeStandardizeOutputDimensions,
  registerStandardizedToOriginal,
  WALL_ALIGN_VERSION,
  type WallAlignMetrics,
  type WallAlignTransform,
} from '@/lib/floorplan-align'
import {
  applyStandardizedSheetToStoredScene,
  readSheetBackdropMeta,
} from '@/lib/floorplan-backdrop'
import { getPayloadClient } from '@/lib/payload'
import { BLANK_SHEET_FILE_ID, BLANK_SHEET_URL } from '@/lib/point-markers'
import { pointMapRevision } from '@/lib/point-map-write'
import { normalizeScene, sceneSheets, type StoredScene } from '@/lib/point-scene'
import { withProjectLock } from '@/lib/project-lock'
import { loadProjectFloorplanImage, Twin3dGenerateError } from '@/lib/twin3d-vision'
import type { InspectedFloorplan } from '@/lib/twin3d-vision-core'
import type { User } from '@/payload-types'

export type RealignFloorplanResponse =
  | {
      status: 200
      body: {
        ok: true
        aligned: boolean
        reason: string
        charged: 0
        sheetId: string
        mediaId?: string
        url?: string
        standardizedImageUrl?: string
        transform: WallAlignTransform
        metrics: WallAlignMetrics
        revision?: string
        savedAt?: string | null
        message: string
      }
    }
  | {
      status: number
      body: { ok: false; error: string; code?: string }
    }

/**
 * 免费（0 积分）、无损存量标准复刻图墙体 1:1 重对齐：
 * - 同时读取项目内保存的原图与已复刻标准图，执行通用实墙配准并输出 ≥ 2K 无损 PNG；
 * - 始终新建 Media 文档保留历史原文件，不覆盖不删除存量媒体；
 * - 严格走 `loadEditableProjectForAi`、`withProjectLock`、`overrideAccess: false` + `user`。
 */
export async function realignProjectFloorplan(opts: {
  projectId: string
  user: User
  sheetId?: string | null
  mediaAuthorization?: string
}): Promise<RealignFloorplanResponse> {
  const payload = await getPayloadClient()
  const projectId = String(opts.projectId).trim()
  const userId = String(opts.user.id)

  const guard = await loadEditableProjectForAi({ payload, projectId, userId })
  if (!guard.ok) return { status: guard.status, body: { ok: false, error: guard.error } }
  const rawProject = guard.project

  const scene = normalizeScene(rawProject.pointMap as Partial<StoredScene> | null | undefined)
  const sheets = sceneSheets(scene.elements, scene.files)
  const candidate = opts.sheetId
    ? (sheets.find((s) => s.id === opts.sheetId) ?? null)
    : (sheets.find((s) => s.url && s.url !== BLANK_SHEET_URL && s.fileId !== BLANK_SHEET_FILE_ID) ??
      sheets[0] ??
      null)

  if (
    !candidate ||
    candidate.missing ||
    !candidate.url ||
    candidate.url === BLANK_SHEET_URL ||
    candidate.fileId === BLANK_SHEET_FILE_ID
  ) {
    return {
      status: 400,
      body: { ok: false, code: 'FLOORPLAN_MISSING', error: '未找到可对齐的户型图纸' },
    }
  }

  const rawEl = scene.elements.find((e) => e.id === candidate.elementId)
  const rawMediaId =
    typeof rawEl?.customData?.mediaId === 'string' ? rawEl.customData.mediaId : null
  const backdrop = readSheetBackdropMeta(rawEl?.customData, {
    url: candidate.url,
    mediaId: rawMediaId,
  })

  if (!backdrop.standardizedImageUrl || !backdrop.originalImageUrl) {
    return {
      status: 400,
      body: {
        ok: false,
        code: 'STANDARDIZED_MISSING',
        error: '当前图纸尚未生成标准复刻图或缺少原图对照',
      },
    }
  }
  if (backdrop.standardizedImageUrl === backdrop.originalImageUrl) {
    return {
      status: 400,
      body: { ok: false, code: 'IDENTICAL_BACKDROP', error: '标准图与原图相同，无需重对齐' },
    }
  }

  const makePayload = (
    imageUrl: string,
    mediaId: string | null,
  ): NonNullable<InspectedFloorplan['sheet']> => ({
    id: candidate.id,
    name: candidate.name || '一层平面图',
    imageUrl,
    fileId: candidate.fileId,
    mediaId,
    width: candidate.width,
    height: candidate.height,
    x: candidate.x,
    y: candidate.y,
    mmPerUnit:
      typeof rawEl?.customData?.mmPerUnit === 'number' && rawEl.customData.mmPerUnit > 0
        ? rawEl.customData.mmPerUnit
        : null,
    sourceWidth: candidate.sourceWidth ?? null,
    sourceHeight: candidate.sourceHeight ?? null,
    contentBox: candidate.contentBox ?? null,
  })

  let origLoaded: Awaited<ReturnType<typeof loadProjectFloorplanImage>>
  let stdLoaded: Awaited<ReturnType<typeof loadProjectFloorplanImage>>
  try {
    ;[origLoaded, stdLoaded] = await Promise.all([
      loadProjectFloorplanImage({
        projectId: String(rawProject.id),
        sheet: makePayload(backdrop.originalImageUrl, backdrop.originalMediaId),
        mediaAuthorization: opts.mediaAuthorization,
      }),
      loadProjectFloorplanImage({
        projectId: String(rawProject.id),
        sheet: makePayload(backdrop.standardizedImageUrl, backdrop.standardizedMediaId),
        mediaAuthorization: opts.mediaAuthorization,
      }),
    ])
  } catch (err) {
    if (err instanceof Twin3dGenerateError) {
      return { status: err.status, body: { ok: false, error: err.message, code: err.code } }
    }
    return {
      status: 400,
      body: { ok: false, error: '无法读取项目原图或标准复刻图文件' },
    }
  }

  const outDims = computeStandardizeOutputDimensions(
    origLoaded.sourceWidth,
    origLoaded.sourceHeight,
  )
  const result = await registerStandardizedToOriginal(
    stdLoaded.buffer,
    origLoaded.buffer,
    outDims.width,
    outDims.height,
  )

  // 若已接近恒等对齐且无需重采样，标记为已核验并保留现图；若无法安全提升则诚实保留现图不覆盖
  if (!result.aligned) {
    const verified = result.reason === 'already-aligned'
    if (verified) {
      await withProjectLock(payload, projectId, async (req) => {
        const latest = await payload.findByID({
          collection: 'projects',
          id: projectId,
          depth: 0,
          user: opts.user,
          overrideAccess: false,
          req,
          select: { pointMap: true },
        })
        const applied = applyStandardizedSheetToStoredScene({
          stored: latest.pointMap,
          sheetId: candidate.id,
          standardizedUrl: backdrop.standardizedImageUrl!,
          standardizedMediaId: backdrop.standardizedMediaId ?? '',
          originalImageUrl: backdrop.originalImageUrl!,
          originalMediaId: backdrop.originalMediaId,
          wallAligned: true,
          wallAlignVersion: WALL_ALIGN_VERSION,
        })
        if (!applied) return
        await payload.update({
          collection: 'projects',
          id: projectId,
          data: { pointMap: applied.pointMap as never },
          user: opts.user,
          overrideAccess: false,
          depth: 0,
          req,
        })
      })
      try {
        revalidatePath(`/projects/${projectId}`)
        revalidatePath(`/projects/${projectId}/point-map`)
      } catch {
        // 忽略单测上下文
      }
    }
    return {
      status: 200,
      body: {
        ok: true,
        aligned: false,
        reason: result.reason,
        charged: 0,
        sheetId: candidate.id,
        transform: result.transform,
        metrics: result.metrics,
        message: verified
          ? '标准图实墙与原图已基本对齐，无需重写'
          : '未检测到可安全提升的墙体偏移，已保留原标准图未改动',
      },
    }
  }

  const media = await payload.create({
    collection: 'media',
    data: {
      alt: `${rawProject.name} · ${candidate.name || '一层平面图'}（实墙对齐标准图）`,
    },
    file: {
      data: result.buffer,
      mimetype: 'image/png',
      name: `std-aligned-${Date.now().toString(36)}.png`,
      size: result.buffer.length,
    },
    overrideAccess: true,
    depth: 0,
  })
  const mediaId = String(media.id)
  const newUrl =
    (typeof media.url === 'string' && media.url) ||
    (media.filename ? `/api/media/file/${encodeURIComponent(String(media.filename))}` : '')
  if (!newUrl) {
    return {
      status: 500,
      body: { ok: false, code: 'MEDIA_SAVE_FAILED', error: '对齐后标准图保存失败' },
    }
  }

  const saved = await withProjectLock(payload, projectId, async (req) => {
    const latest = await payload.findByID({
      collection: 'projects',
      id: projectId,
      depth: 0,
      user: opts.user,
      overrideAccess: false,
      req,
      select: { pointMap: true },
    })
    const applied = applyStandardizedSheetToStoredScene({
      stored: latest.pointMap,
      sheetId: candidate.id,
      standardizedUrl: newUrl,
      standardizedMediaId: mediaId,
      originalImageUrl: backdrop.originalImageUrl!,
      originalMediaId: backdrop.originalMediaId,
      wallAligned: true,
      wallAlignVersion: WALL_ALIGN_VERSION,
    })
    if (!applied) return null
    const updated = await payload.update({
      collection: 'projects',
      id: projectId,
      data: { pointMap: applied.pointMap as never },
      user: opts.user,
      overrideAccess: false,
      depth: 0,
      req,
    })
    return {
      revision: pointMapRevision(updated.pointMap),
      savedAt: typeof updated.updatedAt === 'string' ? updated.updatedAt : null,
    }
  })

  if (!saved) {
    return {
      status: 400,
      body: { ok: false, code: 'FLOORPLAN_MISSING', error: '未找到目标户型图纸' },
    }
  }

  try {
    revalidatePath(`/projects/${projectId}`)
    revalidatePath(`/projects/${projectId}/point-map`)
    revalidatePath(`/projects/${projectId}/proposal`)
    revalidatePath(`/print/projects/${projectId}/proposal`)
  } catch {
    // 忽略单测或非请求上下文
  }

  return {
    status: 200,
    body: {
      ok: true,
      aligned: true,
      reason: result.reason,
      charged: 0,
      sheetId: candidate.id,
      mediaId,
      url: newUrl,
      standardizedImageUrl: newUrl,
      transform: result.transform,
      metrics: result.metrics,
      revision: saved.revision,
      savedAt: saved.savedAt,
      message: `已完成实墙 1:1 像素对齐（重合度 ${(result.metrics.iouBefore * 100).toFixed(1)}% → ${(result.metrics.iouAfter * 100).toFixed(1)}%，免费）`,
    },
  }
}
