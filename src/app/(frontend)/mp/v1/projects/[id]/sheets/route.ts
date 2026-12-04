import { fail, mpRoute, ok } from '@/lib/mp/http'
import { getPayloadClient } from '@/lib/payload'
import { loadEditableProject } from '@/lib/project-guards'
import { addSheetImage } from '@/lib/services/point-map-service'
import {
  getCachedDetectedBundle,
  prepareFloorPlanUpload,
} from '@/plugins/ai-copilot/upload-handler'

/**
 * 上传户型图（wx.uploadFile，字段 file，可带 name、mode=switches|all|none 或 recognize=1）：
 * 裁紧外围空白并放进标准图纸；
 * - mode=switches（或 recognize=1）：仅导入识别出的开关点位 + 房间区域（推荐默认，避免将灯位误作开关）；
 * - mode=all：导入开关 + 筒灯/射灯全部识别点位 + 房间区域；
 * - mode=none（默认）：只添加干净图纸，不生成点位。
 * 需要导入点位时等待视觉识别，挂载模式只保存底图。
 */
export const POST = mpRoute<{ id: string }>(async ({ request, user, params }) => {
  await loadEditableProject(await getPayloadClient(), params.id, user)
  const sp = new URL(request.url).searchParams
  const rawMode = sp.get('mode')
  const recognize = sp.get('recognize') === '1'
  const mode: 'switches' | 'all' | 'none' =
    rawMode === 'all' ? 'all' : rawMode === 'switches' || recognize ? 'switches' : 'none'
  const prepared = await prepareFloorPlanUpload(request, user.id, {
    recognize: mode !== 'none',
    awaitVision: mode !== 'none',
    forceKind: 'floor-plan',
  })
  if (prepared.error) return prepared.error
  const up = prepared.upload!
  const bundle = await getCachedDetectedBundle(up.mediaId, up.url)
  const pointsToImport =
    mode === 'none'
      ? []
      : mode === 'switches'
        ? (bundle?.switchPoints ??
          up.detectedPoints.filter((p) => p.type.startsWith('switch-') || p.type === 'touch-panel'))
        : (bundle?.points ?? up.detectedPoints)
  const areasToImport = mode === 'none' ? [] : (bundle?.areas ?? up.detectedAreas ?? [])
  const r = await addSheetImage(user, params.id, {
    url: up.url,
    mediaId: up.mediaId,
    name: up.name,
    detectedPoints: pointsToImport,
    detectedAreas: areasToImport,
  })
  return r.ok
    ? ok({
        sheetId: r.sheetId,
        sheetName: r.sheetName,
        recognizedPoints: r.recognizedPoints,
        recognizedAreas: r.recognizedAreas,
        detectedSummary: bundle?.summary ?? up.detectedSummary,
        vision: bundle?.vision ?? null,
        cropped: up.cropped,
        url: up.url,
      })
    : fail(r.status, r.error)
})
