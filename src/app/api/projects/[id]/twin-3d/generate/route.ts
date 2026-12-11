import { jsonNoStore, requireApiUser } from '@/app/api/_shared/route-helpers'
import { generateProjectTwin3d } from '@/lib/twin3d-generate'

export const maxDuration = 300

/** 从项目真实户型图生成 3D 空间壳 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireApiUser(request, { checkOrigin: true, noStore: true })
  if (user instanceof Response) return user

  const { id } = await params
  const res = await generateProjectTwin3d({
    projectId: id,
    user,
    mediaAuthorization: request.headers.get('authorization') ?? undefined,
  })
  return jsonNoStore(res.body, res.status)
}
