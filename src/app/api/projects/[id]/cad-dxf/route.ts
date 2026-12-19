import type { Project } from '@/payload-types'
import { failNoStore, requireApiUser } from '@/app/api/_shared/route-helpers'
import { buildConstructionDxf, DxfExportLimitError } from '@/lib/dxf-construction-export'
import { getPayloadClient } from '@/lib/payload'
import type { StoredScene } from '@/lib/point-scene'
import { getProjectRole, type CollaboratorItem } from '@/lib/project-access'
import { projectDisplayName } from '@/lib/project-name'

export const maxDuration = 15

const RATE_WINDOW_MS = 60_000
const RATE_MAX_PER_WINDOW = 30
const rateHits = new Map<string, number[]>()

function checkExportRateLimit(userId: string): boolean {
  const now = Date.now()
  const cutoff = now - RATE_WINDOW_MS
  const prev = (rateHits.get(userId) ?? []).filter((ts) => ts > cutoff)
  if (prev.length >= RATE_MAX_PER_WINDOW) {
    rateHits.set(userId, prev)
    return false
  }
  prev.push(now)
  rateHits.set(userId, prev)
  if (rateHits.size > 500) {
    for (const [k, list] of rateHits) {
      if (list.every((ts) => ts <= cutoff)) rateHits.delete(k)
    }
  }
  return true
}

/** RFC 5987 严格编码 ext-value（含 `'()*` 百分号转义，Y15）。 */
function encodeRfc5987Value(value: string): string {
  return encodeURIComponent(value).replace(
    /['()*]/g,
    (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`,
  )
}

/**
 * 导出项目 8 图层 UTF-8 施工 CAD（.dxf）图纸：
 * 严格校验登录态与项目读取权限（overrideAccess: false + 项目角色校验），
 * 施加单用户限频、图纸尺寸/实体安全上限（R3）与 RFC 5987 下载头编码（Y15）。
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireApiUser(undefined, { noStore: true })
  if (user instanceof Response) return user

  if (!checkExportRateLimit(String(user.id))) {
    return new Response(JSON.stringify({ ok: false, error: '导出过于频繁，请稍后再试' }), {
      status: 429,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'private, no-store',
        'Retry-After': '10',
      },
    })
  }

  const { id } = await params
  const url = new URL(request.url)
  const activeSheetId = url.searchParams.get('sheetId')?.trim() || null

  const payload = await getPayloadClient()
  type CadProjectRecord = Pick<
    Project,
    'name' | 'community' | 'address' | 'platform' | 'pointMap' | 'owner'
  > & { collaborators?: CollaboratorItem[] | null }
  let project: CadProjectRecord | null = null
  try {
    project = (await payload.findByID({
      collection: 'projects',
      id,
      depth: 0,
      user,
      overrideAccess: false,
      select: {
        name: true,
        community: true,
        address: true,
        platform: true,
        pointMap: true,
        owner: true,
        collaborators: true,
      },
    })) as CadProjectRecord | null
  } catch (error) {
    const status = (error as { status?: number })?.status
    if (status === 404 || status === 403) {
      return failNoStore(status, status === 403 ? '无权访问该项目' : '项目不存在或无权访问')
    }
    return failNoStore(500, '读取项目图纸失败，请稍后重试')
  }
  if (!project) return failNoStore(404, '项目不存在或无权访问')

  const collabs =
    (project as unknown as { collaborators?: CollaboratorItem[] | null }).collaborators ?? []
  const role = getProjectRole({ owner: project.owner, collaborators: collabs }, user.id)
  if (!role) return failNoStore(403, '无权访问该项目')

  let result: ReturnType<typeof buildConstructionDxf>
  try {
    result = buildConstructionDxf({
      projectName: projectDisplayName(project.name),
      community: project.community ?? null,
      address: project.address ?? null,
      platform: project.platform ?? null,
      scene: (project.pointMap as Partial<StoredScene> | null) ?? null,
      sheetId: activeSheetId,
    })
  } catch (error) {
    if (error instanceof DxfExportLimitError) {
      return failNoStore(error.status, error.message)
    }
    return failNoStore(500, '施工 CAD 生成失败，请稍后重试')
  }

  const body = new Uint8Array(result.bytes.byteLength)
  body.set(result.bytes)

  return new Response(body.buffer, {
    status: 200,
    headers: {
      'Content-Type': 'application/dxf; charset=utf-8',
      'Content-Disposition': `attachment; filename="construction.dxf"; filename*=UTF-8''${encodeRfc5987Value(result.fileName)}`,
      'Cache-Control': 'private, no-store',
      'X-CAD-Scale-Mode': result.calibrationStatus,
      'X-CAD-Point-Count': String(result.validPointCount),
    },
  })
}
