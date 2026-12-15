import { failJson, jsonNoStore, requireApiUser } from '@/app/api/_shared/route-helpers'
import { generateProjectTwin3d } from '@/lib/twin3d-generate'

export const maxDuration = 300

/** 从项目真实户型图生成指定楼层（或默认首层）3D 空间壳 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireApiUser(request, { checkOrigin: true, noStore: true })
  if (user instanceof Response) return user

  let sheetId: string | undefined
  let allowOriginalFallback = false
  const contentType = request.headers.get('content-type') ?? ''
  if (contentType.includes('application/json')) {
    const rawBody = await request.json().catch(() => null)
    if (rawBody !== null && typeof rawBody === 'object' && !Array.isArray(rawBody)) {
      const rawSheetId = (rawBody as { sheetId?: unknown }).sheetId
      if (rawSheetId !== undefined && rawSheetId !== null) {
        if (typeof rawSheetId !== 'string' || rawSheetId.trim().length > 128) {
          return failJson(400, '楼层图纸 sheetId 参数无效')
        }
        sheetId = rawSheetId.trim() || undefined
      }
      allowOriginalFallback =
        (rawBody as { allowOriginalFallback?: unknown }).allowOriginalFallback === true
    }
  }

  const { id } = await params
  const res = await generateProjectTwin3d({
    projectId: id,
    user,
    sheetId,
    allowOriginalFallback,
    mediaAuthorization: request.headers.get('authorization') ?? undefined,
  })
  return jsonNoStore(res.body, res.status)
}
