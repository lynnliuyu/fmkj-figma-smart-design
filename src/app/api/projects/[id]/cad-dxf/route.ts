import { failNoStore, requireApiUser } from '@/app/api/_shared/route-helpers'
import { buildConstructionDxf } from '@/lib/dxf-construction-export'
import { getPayloadClient } from '@/lib/payload'
import type { StoredScene } from '@/lib/point-scene'
import { getProjectRole, type CollaboratorItem } from '@/lib/project-access'
import { projectDisplayName } from '@/lib/project-name'

/**
 * 导出项目 8 图层 UTF-8 施工 CAD（.dxf）图纸：
 * 严格校验登录态与项目读取权限（overrideAccess: false + 项目角色校验），
 * 供打印页、归档 ZIP 与 /capabilities/cad「从项目加载」复用。
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireApiUser(undefined, { noStore: true })
  if (user instanceof Response) return user

  const { id } = await params
  const url = new URL(request.url)
  const activeSheetId = url.searchParams.get('sheetId')?.trim() || null

  const payload = await getPayloadClient()
  const project = await payload
    .findByID({
      collection: 'projects',
      id,
      depth: 0,
      user,
      overrideAccess: false,
      select: {
        name: true,
        platform: true,
        pointMap: true,
        owner: true,
        collaborators: true,
      },
    })
    .catch(() => null)
  if (!project) return failNoStore(404, '项目不存在或无权访问')

  const collabs =
    (project as unknown as { collaborators?: CollaboratorItem[] | null }).collaborators ?? []
  const role = getProjectRole({ owner: project.owner, collaborators: collabs }, user.id)
  if (!role) return failNoStore(403, '无权访问该项目')

  const result = buildConstructionDxf({
    projectName: projectDisplayName(project.name),
    platform: project.platform ?? null,
    scene: (project.pointMap as Partial<StoredScene> | null) ?? null,
    sheetId: activeSheetId,
  })

  const body = new Uint8Array(result.bytes.byteLength)
  body.set(result.bytes)

  return new Response(body.buffer, {
    status: 200,
    headers: {
      'Content-Type': 'application/dxf; charset=utf-8',
      'Content-Disposition': `attachment; filename="construction.dxf"; filename*=UTF-8''${encodeURIComponent(result.fileName)}`,
      'Cache-Control': 'private, no-store',
      'X-CAD-Scale-Mode': result.calibrated ? 'calibrated' : 'uncalibrated',
      'X-CAD-Point-Count': String(result.validPointCount),
    },
  })
}
