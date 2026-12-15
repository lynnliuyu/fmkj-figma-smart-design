import {
  FLOORPLAN_NOT_STANDARDIZED_CODE,
  FLOORPLAN_STANDARDIZE_REQUIRED_FOR_AI_ERROR,
} from '@/lib/floorplan-backdrop'
import { isDeviceType } from '@/lib/device-types'
import { getPayloadClient } from '@/lib/payload'
import { pointMapRevision, withPointMapWrite } from '@/lib/point-map-write'
import {
  analyzeScene,
  buildSheetElements,
  normalizeScene,
  type SceneFile,
  type StoredScene,
} from '@/lib/point-scene'
import type { User } from '@/payload-types'
import { resolveDeviceType } from '@/plugins/ai-import/point-import'

import { refreshContextProject, type ToolContext, type ToolRunResult } from './context'

export const trimStr = (v: unknown, max: number) =>
  typeof v === 'string' ? v.trim().slice(0, max) : ''
export const optStr = (v: unknown, max: number) => trimStr(v, max) || null
export const round2 = (n: number) => Math.round(n * 100) / 100

export const toolError = (
  error: string,
  summary = error,
  extra?: Record<string, unknown>,
): ToolRunResult => ({
  result: extra ? { error, ...extra } : { error },
  summary,
})

export const resolveProjectId = (args: Record<string, unknown>, ctx: ToolContext) =>
  trimStr(args.projectId, 64) || ctx.projectId

export const resolveKnownDeviceType = (raw: unknown, fallback = ''): string =>
  resolveDeviceType(raw) ?? (isDeviceType(raw) ? String(raw) : fallback)

export function parseFeesArg(
  raw: unknown,
  allowNumericString = false,
): { name: string; amount: number }[] {
  if (!Array.isArray(raw)) return []
  return (raw as { name?: unknown; amount?: unknown }[])
    .map((f) => {
      const amount =
        typeof f.amount === 'number' && Number.isFinite(f.amount)
          ? f.amount
          : allowNumericString &&
              typeof f.amount === 'string' &&
              f.amount.trim() !== '' &&
              Number.isFinite(Number(f.amount))
            ? Number(f.amount)
            : 0
      return { name: trimStr(f.name, 60), amount: amount >= 0 ? round2(amount) : 0 }
    })
    .filter((f) => f.name && f.amount > 0)
}

export function unstandardizedBackdropResult(
  projectId: string,
  extra: Record<string, unknown>,
  summary = '请先在点位图完成底图「规范复刻（2 积分）」后再使用 AI 点位生成（若复刻服务暂不可用，可明确跳过复刻直接基于原图继续）',
): ToolRunResult {
  return {
    result: {
      ok: false,
      code: FLOORPLAN_NOT_STANDARDIZED_CODE,
      error: FLOORPLAN_STANDARDIZE_REQUIRED_FOR_AI_ERROR,
      canFallbackWithOriginal: true,
      fallbackHint:
        '若规范复刻服务暂时不可用或用户明确要求跳过复刻，请再次调用并传 allowOriginalFallback: true，直接基于原图继续。',
      ...extra,
    },
    summary,
    href: `/projects/${projectId}/point-map?action=standardize`,
    hrefLabel: '去点位图规范复刻',
  }
}

export function ensureBlankSheet(
  elements: StoredScene['elements'],
  files: Record<string, SceneFile>,
  sheetName = '一层平面图',
) {
  const blankFileId = 'blank-sheet'
  files[blankFileId] = {
    id: blankFileId,
    dataURL: '/blank-sheet.svg',
    mimeType: 'image/svg+xml',
  }
  elements.push(...buildSheetElements({ index: 0, name: sheetName, fileId: blankFileId }))
  return analyzeScene({ elements, files })
}

export function findUserProject(
  payload: Awaited<ReturnType<typeof getPayloadClient>>,
  id: string,
  user: User,
  select?: Record<string, true>,
) {
  return payload
    .findByID({
      collection: 'projects',
      id,
      depth: 0,
      user,
      overrideAccess: false,
      ...(select ? { select } : {}),
    })
    .catch(() => null)
}

export async function loadEditablePointMap(
  ctx: ToolContext,
  noProjectMsg = '没有关联项目，请先新建或关联项目',
) {
  if (!ctx.projectId) return { ok: false as const, response: toolError(noProjectMsg, '未关联项目') }
  const payload = await getPayloadClient()
  const project = await findUserProject(payload, ctx.projectId, ctx.user, {
    name: true,
    status: true,
    pointMap: true,
  })
  if (!project)
    return { ok: false as const, response: toolError('项目不存在或无权限', '项目不可用') }
  if (project.status === 'archived')
    return { ok: false as const, response: toolError('项目已归档，无法修改点位图', '项目已归档') }
  const norm = normalizeScene(project.pointMap as Partial<StoredScene> | null)
  const elements = [...norm.elements]
  const files = { ...norm.files }
  return {
    ok: true as const,
    payload,
    project,
    projectId: ctx.projectId,
    norm,
    elements,
    files,
    analyzed: analyzeScene({ elements, files }),
  }
}

export async function savePointMapAndRefresh(
  payload: Awaited<ReturnType<typeof getPayloadClient>>,
  ctx: ToolContext,
  projectId: string,
  originalPointMap: unknown,
  pointMap: unknown,
  select?: Record<string, true>,
) {
  await withPointMapWrite(
    payload,
    projectId,
    ctx.user,
    pointMapRevision(originalPointMap),
    (_stored, req) =>
      payload.update({
        collection: 'projects',
        id: projectId,
        data: { pointMap: pointMap as never },
        user: ctx.user,
        req,
        overrideAccess: false,
        depth: 0,
        ...(select ? { select } : {}),
      }),
  )
  ctx.mutated = true
  await refreshContextProject(ctx, projectId)
}
