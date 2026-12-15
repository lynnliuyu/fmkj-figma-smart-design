import {
  failNoStore,
  jsonNoStore,
  optionalTrimmedString,
  readJsonObject,
  requireApiUser,
} from '@/app/api/_shared/route-helpers'
import {
  DEFAULT_SMART_POINT_ANNOTATION_MODE,
  isSmartPointAnnotationMode,
  smartGenerateProjectPoints,
} from '@/lib/point-map-smart-vision'

export const maxDuration = 300

/** 服务端云端视觉 AI 智能布点接口 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireApiUser(request, { checkOrigin: true, noStore: true })
  if (user instanceof Response) return user

  const body = await readJsonObject(request)
  const rawMode = body?.annotationMode
  if (
    rawMode !== undefined &&
    rawMode !== null &&
    rawMode !== '' &&
    !isSmartPointAnnotationMode(rawMode)
  ) {
    return failNoStore(
      400,
      '无效的点位识别模式，仅支持 preserve_and_supplement（保留原图并智能补全）或 preserve_only（仅还原原图点位）',
      { code: 'INVALID_ANNOTATION_MODE' },
    )
  }

  const { id } = await params
  const res = await smartGenerateProjectPoints({
    projectId: id,
    user,
    sheetId: optionalTrimmedString(body?.sheetId),
    includeLighting: body?.includeLighting !== false,
    annotationMode: isSmartPointAnnotationMode(rawMode)
      ? rawMode
      : DEFAULT_SMART_POINT_ANNOTATION_MODE,
    allowOriginalFallback: body?.allowOriginalFallback === true,
    mediaAuthorization: request.headers.get('authorization') ?? undefined,
  })
  return jsonNoStore(res.body, res.status)
}
