import { rejectCrossOrigin } from '@/lib/ai-channels-http'
import { appAuth } from '@/lib/app-auth'
import {
  DEFAULT_SMART_POINT_ANNOTATION_MODE,
  isSmartPointAnnotationMode,
  smartGenerateProjectPoints,
} from '@/lib/point-map-smart-vision'

export const maxDuration = 300

const NO_STORE = { 'Cache-Control': 'private, no-store' }

/**
 * 服务端真云端视觉 AI 智能布点接口：
 * - 校验同源 CSRF、登录态 (401)、项目编辑权限与非归档 (403)、已完成规范复刻底图 (400)、非法模式 (400)、并发锁 (409)；
 * - 按 `FLOORPLAN_SMART_POINTS_CREDITS`（默认 2，设为 0 即免费）原子扣费，任意失败全额退还；
 * - 双图对照（原图 + 规范白底图）调用 Gemini 4 Neon（主）/ 通义千问 3.7 Plus（备），忠实提取原图现有点位并按模式补全，绝不回退假 7 房模板。
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const crossOrigin = rejectCrossOrigin(request)
  if (crossOrigin) return crossOrigin

  const user = await appAuth.getCurrentUser()
  if (!user) {
    return Response.json(
      { ok: false, error: '登录已过期，请重新登录' },
      { status: 401, headers: NO_STORE },
    )
  }

  const body = (await request.json().catch(() => null)) as {
    sheetId?: unknown
    includeLighting?: unknown
    annotationMode?: unknown
  } | null
  const sheetId =
    typeof body?.sheetId === 'string' && body.sheetId.trim() ? body.sheetId.trim() : null
  const includeLighting = body?.includeLighting !== false

  const rawAnnotationMode = body?.annotationMode
  if (
    rawAnnotationMode !== undefined &&
    rawAnnotationMode !== null &&
    rawAnnotationMode !== '' &&
    !isSmartPointAnnotationMode(rawAnnotationMode)
  ) {
    return Response.json(
      {
        ok: false,
        code: 'INVALID_ANNOTATION_MODE',
        error:
          '无效的点位识别模式，仅支持 preserve_and_supplement（保留原图并智能补全）或 preserve_only（仅还原原图点位）',
      },
      { status: 400, headers: NO_STORE },
    )
  }
  const annotationMode = isSmartPointAnnotationMode(rawAnnotationMode)
    ? rawAnnotationMode
    : DEFAULT_SMART_POINT_ANNOTATION_MODE

  const { id } = await params
  const res = await smartGenerateProjectPoints({
    projectId: id,
    user,
    sheetId,
    includeLighting,
    annotationMode,
    mediaAuthorization: request.headers.get('authorization') ?? undefined,
  })
  return Response.json(res.body, { status: res.status, headers: NO_STORE })
}
