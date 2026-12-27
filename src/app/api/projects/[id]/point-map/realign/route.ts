import {
  jsonNoStore,
  optionalTrimmedString,
  readJsonObject,
  requireApiUser,
} from '@/app/api/_shared/route-helpers'
import { realignProjectFloorplan } from '@/lib/floorplan-realign'

export const maxDuration = 60

/** 免费（0 积分）将存量标准复刻图实墙轮廓与原图 1:1 自动对齐（保留原图与旧标准图）。 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireApiUser(request, { checkOrigin: true, noStore: true })
  if (user instanceof Response) return user

  const body = await readJsonObject(request)
  const { id } = await params
  const res = await realignProjectFloorplan({
    projectId: id,
    user,
    sheetId: optionalTrimmedString(body?.sheetId),
    mediaAuthorization: request.headers.get('authorization') ?? undefined,
  })
  return jsonNoStore(res.body, res.status)
}
