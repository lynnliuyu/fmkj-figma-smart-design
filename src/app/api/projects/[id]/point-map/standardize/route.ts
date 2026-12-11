import {
  jsonNoStore,
  optionalTrimmedString,
  readJsonObject,
  requireApiUser,
} from '@/app/api/_shared/route-helpers'
import { standardizeProjectFloorplan } from '@/lib/floorplan-standardize'

export const maxDuration = 300

/** 户型图一键规范复刻为繁梦标准建筑白底图 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireApiUser(request, { checkOrigin: true, noStore: true })
  if (user instanceof Response) return user

  const body = await readJsonObject(request)
  const { id } = await params
  const res = await standardizeProjectFloorplan({
    projectId: id,
    user,
    sheetId: optionalTrimmedString(body?.sheetId),
    mediaAuthorization: request.headers.get('authorization') ?? undefined,
  })
  return jsonNoStore(res.body, res.status)
}
