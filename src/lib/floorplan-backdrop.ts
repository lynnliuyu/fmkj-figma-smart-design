import type { BoardDoc, BoardFile, SheetObj } from '@/board/core/types'
import { sheetsOf } from '@/board/core/ops'
import type { SceneEl, SceneFile, StoredScene } from '@/lib/point-scene'

export const FLOORPLAN_STANDARDIZE_DEFAULT_COST = 2
export const FLOORPLAN_STANDARDIZE_REASON = '户型图规范复刻'
export const FLOORPLAN_STANDARDIZE_FIRST_FREE_REASON = '新用户首单规范复刻免费体验'

export function formatStandardizeCostLabel(cost: number): string {
  return cost <= 0 ? '首单免费 · 0 积分' : `${cost} 积分`
}

export function formatStandardizeTooltip(cost: number): string {
  return cost <= 0
    ? '首单免费（0 积分）：一键复刻为繁梦标准建筑白底图（保留原图可随时切回）'
    : `消耗 ${cost} 积分：一键复刻为繁梦标准建筑白底图（保留原图可随时切回，失败全额退还）`
}

export function getFloorplanStandardizeCost(): number {
  const raw = process.env.FLOORPLAN_STANDARDIZE_CREDITS?.trim()
  if (!raw) return FLOORPLAN_STANDARDIZE_DEFAULT_COST
  const parsed = Number(raw)
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 10_000) {
    return FLOORPLAN_STANDARDIZE_DEFAULT_COST
  }
  return parsed
}
export const FLOORPLAN_NOT_STANDARDIZED_CODE = 'FLOORPLAN_NOT_STANDARDIZED' as const
export const FLOORPLAN_STANDARDIZE_REQUIRED_FOR_3D_ERROR =
  '生成 3D 空间前必须先完成底图「规范复刻」（2 积分），消除拍照畸变与杂线后再识别墙体结构（本次未扣费）'
export const FLOORPLAN_STANDARDIZE_REQUIRED_FOR_AI_ERROR =
  '请先规范复刻底图（2 积分）再使用 AI 点位生成（人工手动放点、拖拽与编辑不受影响）'

export type SheetBackdropMode = 'standardized' | 'original'

export type SheetBackdropMeta = {
  originalImageUrl: string | null
  originalMediaId: string | null
  standardizedImageUrl: string | null
  standardizedMediaId: string | null
  activeBackdrop: SheetBackdropMode
  wallAligned?: boolean | null
  wallAlignVersion?: number | null
}

export function isSheetBackdropStandardized(
  meta: Pick<SheetBackdropMeta, 'standardizedImageUrl'> | null | undefined,
  standardizedFileId?: unknown,
): boolean {
  if (typeof meta?.standardizedImageUrl === 'string' && meta.standardizedImageUrl.trim()) {
    return true
  }
  return typeof standardizedFileId === 'string' && Boolean(standardizedFileId.trim())
}

const strOrNull = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value.trim() : null

/** Reads persisted dual-backdrop state from a `SceneEl` or `SheetObj` `customData` object. */
export function readSheetBackdropMeta(
  customData: Record<string, unknown> | undefined | null,
  fallback?: { url?: string | null; mediaId?: string | null },
): SheetBackdropMeta {
  const cd = customData ?? {}
  const standardizedImageUrl = strOrNull(cd.standardizedImageUrl)
  const standardizedMediaId = strOrNull(cd.standardizedMediaId)
  const originalImageUrl = strOrNull(cd.originalImageUrl) ?? strOrNull(fallback?.url)
  const originalMediaId = strOrNull(cd.originalMediaId) ?? strOrNull(fallback?.mediaId)

  let activeBackdrop: SheetBackdropMode = 'original'
  if (cd.activeBackdrop === 'standardized' && standardizedImageUrl) {
    activeBackdrop = 'standardized'
  } else if (cd.activeBackdrop === 'original') {
    activeBackdrop = 'original'
  } else if (standardizedImageUrl && strOrNull(fallback?.url) === standardizedImageUrl) {
    activeBackdrop = 'standardized'
  }

  return {
    originalImageUrl,
    originalMediaId,
    standardizedImageUrl,
    standardizedMediaId,
    activeBackdrop,
    wallAligned: typeof cd.wallAligned === 'boolean' ? cd.wallAligned : null,
    wallAlignVersion:
      typeof cd.wallAlignVersion === 'number' && Number.isFinite(cd.wallAlignVersion)
        ? cd.wallAlignVersion
        : null,
  }
}

/** Extracts `SheetBackdropMeta` from a client `SheetObj` and its `files` entry. */
export function getSheetBackdropFromObj(
  sheet: SheetObj | null | undefined,
  files: Record<string, BoardFile | SceneFile>,
): SheetBackdropMeta | null {
  if (!sheet) return null
  const cd = (sheet.meta?.el as { customData?: Record<string, unknown> } | undefined)?.customData
  const currentUrl = sheet.fileId ? (files[sheet.fileId]?.dataURL ?? null) : null
  return readSheetBackdropMeta(cd, { url: currentUrl, mediaId: sheet.mediaId ?? null })
}

/** Returns whether a client `SheetObj` has a valid standardized architectural backdrop. */
export function isSheetObjStandardized(
  sheet: SheetObj | null | undefined,
  files: Record<string, BoardFile | SceneFile>,
): boolean {
  if (!sheet) return false
  const cd = (sheet.meta?.el as { customData?: Record<string, unknown> } | undefined)?.customData
  return isSheetBackdropStandardized(getSheetBackdropFromObj(sheet, files), cd?.standardizedFileId)
}

/** Updates a `BoardDoc` sheet object & its `files` map cleanly after standardization or backdrop toggle (0 credits, preserves points/areas). */
export function applyBackdropUpdateToBoard(opts: {
  doc: BoardDoc
  files: Record<string, BoardFile>
  sheetId: string
  mode: SheetBackdropMode
  url: string
  mediaId: string | null
  originalImageUrl: string | null
  originalMediaId: string | null
  standardizedImageUrl: string | null
  standardizedMediaId: string | null
  wallAligned?: boolean | null
  wallAlignVersion?: number | null
}): { doc: BoardDoc; files: Record<string, BoardFile> } | null {
  const target = sheetsOf(opts.doc).find((s) => s.sheetId === opts.sheetId)
  if (!target || !target.fileId) return null

  const prevEl = (target.meta?.el as SceneEl | undefined) ?? undefined
  const nextCustomData: Record<string, unknown> = {
    ...(prevEl?.customData ?? {}),
    kind: 'sheet',
    sheetId: target.sheetId,
    name: target.name,
    activeBackdrop: opts.mode,
  }
  if (opts.mediaId) nextCustomData.mediaId = opts.mediaId
  else delete nextCustomData.mediaId
  if (opts.originalImageUrl) nextCustomData.originalImageUrl = opts.originalImageUrl
  if (opts.originalMediaId) nextCustomData.originalMediaId = opts.originalMediaId
  if (opts.standardizedImageUrl) nextCustomData.standardizedImageUrl = opts.standardizedImageUrl
  if (opts.standardizedMediaId) nextCustomData.standardizedMediaId = opts.standardizedMediaId
  if (typeof opts.wallAligned === 'boolean') nextCustomData.wallAligned = opts.wallAligned
  if (typeof opts.wallAlignVersion === 'number' && Number.isFinite(opts.wallAlignVersion)) {
    nextCustomData.wallAlignVersion = opts.wallAlignVersion
  }

  const nextEl: SceneEl = {
    ...(prevEl ?? {
      id: target.id,
      type: 'image',
      x: target.x,
      y: target.y,
      width: target.w,
      height: target.h,
      fileId: target.fileId,
    }),
    fileId: target.fileId,
    customData: nextCustomData,
  }

  const nextDoc: BoardDoc = {
    objects: opts.doc.objects.map((o) =>
      o.kind === 'sheet' && o.id === target.id
        ? {
            ...o,
            mediaId: opts.mediaId,
            meta: { ...(o.meta ?? {}), el: nextEl },
          }
        : o,
    ),
  }

  const prevFile = opts.files[target.fileId]
  const nextFiles: Record<string, BoardFile> = {
    ...opts.files,
    [target.fileId]: {
      id: target.fileId,
      mimeType: prevFile?.mimeType || 'image/png',
      dataURL: opts.url,
      created: prevFile?.created ?? Date.now(),
    },
  }

  return { doc: nextDoc, files: nextFiles }
}

/** Updates raw `StoredScene` JSON on the server with standardized image while preserving `originalImageUrl`/`originalMediaId`. */
export function applyStandardizedSheetToStoredScene(opts: {
  stored: unknown
  sheetId: string
  standardizedUrl: string
  standardizedMediaId: string
  originalImageUrl: string
  originalMediaId: string | null
  wallAligned?: boolean
  wallAlignVersion?: number
}): { pointMap: StoredScene; fileId: string } | null {
  const raw = opts.stored as Partial<StoredScene> | null | undefined
  if (!raw || !Array.isArray(raw.elements)) return null

  const elements = [...raw.elements]
  let targetFileId: string | null = null
  let found = false

  const nextElements = elements.map((el) => {
    if (!el || el.isDeleted || el.type !== 'image') return el
    const cd = (el.customData ?? {}) as Record<string, unknown>
    const elSheetId = strOrNull(cd.sheetId) || el.id
    const isSheetEl =
      cd.kind === 'sheet' ||
      (!cd.kind &&
        typeof el.width === 'number' &&
        el.width >= 400 &&
        !cd.deviceType &&
        !cd.productId)
    if (!isSheetEl || elSheetId !== opts.sheetId) return el

    found = true
    const fileId = typeof el.fileId === 'string' && el.fileId ? el.fileId : `sheet-${el.id}`
    targetFileId = fileId
    const nextCd: Record<string, unknown> = {
      ...cd,
      kind: 'sheet',
      sheetId: elSheetId,
      mediaId: opts.standardizedMediaId,
      originalImageUrl: strOrNull(cd.originalImageUrl) ?? opts.originalImageUrl,
      ...((strOrNull(cd.originalMediaId) ?? opts.originalMediaId)
        ? { originalMediaId: strOrNull(cd.originalMediaId) ?? opts.originalMediaId }
        : {}),
      standardizedImageUrl: opts.standardizedUrl,
      ...(opts.standardizedMediaId ? { standardizedMediaId: opts.standardizedMediaId } : {}),
      ...(typeof opts.wallAligned === 'boolean' ? { wallAligned: opts.wallAligned } : {}),
      ...(typeof opts.wallAlignVersion === 'number'
        ? { wallAlignVersion: opts.wallAlignVersion }
        : {}),
      activeBackdrop: 'standardized',
    }
    return { ...el, fileId, customData: nextCd }
  })

  if (!found || !targetFileId) return null

  const prevFiles = (raw.files && typeof raw.files === 'object' ? raw.files : {}) as Record<
    string,
    SceneFile
  >
  const prevFile = prevFiles[targetFileId]
  const nextFiles: Record<string, SceneFile> = {
    ...prevFiles,
    [targetFileId]: {
      id: targetFileId,
      dataURL: opts.standardizedUrl,
      mimeType: 'image/png',
      created: prevFile?.created ?? Date.now(),
    },
  }

  return {
    fileId: targetFileId,
    pointMap: {
      elements: nextElements,
      ...(raw.appState && typeof raw.appState === 'object' ? { appState: raw.appState } : {}),
      files: nextFiles,
    },
  }
}
