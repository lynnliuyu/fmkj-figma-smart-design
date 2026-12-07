import { appAuth } from '@/lib/app-auth'
import { resolveMediaUrl } from '@/lib/cached-data'
import { getPayloadClient } from '@/lib/payload'
import { getProjectRole, type CollaboratorItem } from '@/lib/project-access'
import { loadEditableProject, readableError } from '@/lib/project-guards'
import { hasForbiddenShellCommerceData, normalizeTwin3dShell } from '@/lib/twin3d-payload'
import { assembleProjectTwinPayload } from '@/lib/twin3d-server'
import { createDemoTwin3dShell } from '@/plugins/twin-3d'

const MAX_SNAPSHOT_BYTES = 12 * 1024 * 1024
const fail = (status: number, error: string) => Response.json({ ok: false, error }, { status })
const NO_STORE = { 'Cache-Control': 'private, no-store' }

/**
 * 读取项目 3D 孪生完整载荷（单源事实：pointMap + Products + Projects.twin3d）。
 * 必须校验登录态与项目读取权限（row-level access）。
 */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await appAuth.getCurrentUser()
  if (!user) return fail(401, '登录已过期，请重新登录')

  const { id } = await params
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
        community: true,
        platform: true,
        pointMap: true,
        defaultProducts: true,
        finalQuote: true,
        twin3d: true,
        status: true,
        owner: true,
        collaborators: true,
      },
    })
    .catch(() => null)
  if (!project) return fail(404, '项目不存在或已被删除')

  const collabs =
    (project as unknown as { collaborators?: CollaboratorItem[] | null }).collaborators ?? []
  const role = getProjectRole({ owner: project.owner, collaborators: collabs }, user.id)
  if (!role) return fail(403, '无权访问该项目')

  const readOnly = project.status === 'archived' || role === 'read'
  const twinPayload = await assembleProjectTwinPayload({
    project: {
      id: String(project.id),
      name: project.name,
      community: project.community,
      platform: project.platform,
      pointMap: project.pointMap,
      defaultProducts: project.defaultProducts,
      finalQuote: project.finalQuote,
      twin3d: (project as unknown as { twin3d?: unknown }).twin3d ?? null,
    },
    redactForShare: false,
  })

  return Response.json(
    {
      ok: true,
      hasShell: Boolean(twinPayload),
      readOnly,
      project: twinPayload,
    },
    { headers: NO_STORE },
  )
}

/**
 * 写入或载入示范白模壳到 Projects.twin3d。
 * 强制校验项目可编辑权限（负责人或 edit 协作者）与非归档约束，并拒绝任何 SKU/价格写入。
 */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await appAuth.getCurrentUser()
  if (!user) return fail(401, '登录已过期，请重新登录')

  const { id } = await params
  const payload = await getPayloadClient()
  const editable = await loadEditableProject(payload, id, user).catch((error: unknown) => {
    const status = (error as { status?: number })?.status ?? 500
    return fail(status, readableError(error, '无法修改项目 3D 模型壳'))
  })
  if (editable instanceof Response) return editable

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!body || typeof body !== 'object') return fail(400, '请求体格式无效')

  let nextShell: ReturnType<typeof normalizeTwin3dShell> | null = null
  if (body.mode === 'demo') {
    const templateDoc = await payload
      .findByID({
        collection: 'projects',
        id,
        depth: 0,
        overrideAccess: true,
        select: { isDemoTemplate: true },
      })
      .catch(() => null)
    if (!(templateDoc as { isDemoTemplate?: boolean } | null)?.isDemoTemplate) {
      return fail(
        400,
        '真实客户项目请点击「生成本项目 3D 空间」从已上传户型图构建，不再载入示范白模壳',
      )
    }
    nextShell = createDemoTwin3dShell()
  } else if ('shell' in body) {
    if (body.shell === null) {
      nextShell = null
    } else {
      if (hasForbiddenShellCommerceData(body.shell)) {
        return fail(400, '3D 空间壳不能包含商品 SKU、数量或报价信息')
      }
      nextShell = normalizeTwin3dShell(body.shell, { redactForShare: false })
      if (!nextShell) {
        return fail(400, '3D 空间模型壳格式无效，请检查墙体、门窗与白模几何')
      }
    }
  } else {
    return fail(400, '请提供有效的 3D 空间壳或载入模式')
  }

  try {
    await payload.update({
      collection: 'projects',
      id,
      data: { twin3d: nextShell } as never,
      user,
      overrideAccess: false,
      depth: 0,
    })
    return Response.json(
      { ok: true, hasShell: Boolean(nextShell), shell: nextShell },
      { headers: NO_STORE },
    )
  } catch (error) {
    const status = (error as { status?: number })?.status ?? 500
    return fail(status, readableError(error, '保存 3D 空间壳失败，请稍后重试'))
  }
}

/**
 * 将 3D 引擎回传的 2K 渲染快照存入 Eevee 媒体库（Media）。
 * 强制校验可编辑权限与非归档约束。
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await appAuth.getCurrentUser()
  if (!user) return fail(401, '登录已过期，请重新登录')

  const { id } = await params
  const payload = await getPayloadClient()
  const editable = await loadEditableProject(payload, id, user).catch((error: unknown) => {
    const status = (error as { status?: number })?.status ?? 500
    return fail(status, readableError(error, '当前无法上传 3D 渲染快照'))
  })
  if (editable instanceof Response) return editable

  const contentType = request.headers.get('content-type') ?? ''
  let data: Buffer | null = null
  let mimetype = 'image/png'
  let ext = 'png'
  let label = '3D 空间渲染图'

  if (contentType.includes('application/json')) {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    const dataUrl = typeof body?.dataUrl === 'string' ? body.dataUrl : ''
    if (typeof body?.label === 'string' && body.label.trim()) {
      label = body.label.trim().slice(0, 60)
    }
    const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl)
    if (!match) return fail(400, '无效的快照图片格式，仅支持 PNG / JPEG / WebP Base64')
    mimetype = match[1]
    ext = mimetype === 'image/jpeg' ? 'jpg' : mimetype === 'image/webp' ? 'webp' : 'png'
    data = Buffer.from(match[2], 'base64')
  } else {
    const form = await request.formData().catch(() => null)
    const file = form?.get('file')
    const rawLabel = String(form?.get('label') ?? '').trim()
    if (rawLabel) label = rawLabel.slice(0, 60)
    if (!(file instanceof File) || file.size === 0) return fail(400, '请选择快照图片')
    if (file.type === 'image/png') {
      mimetype = 'image/png'
      ext = 'png'
    } else if (file.type === 'image/jpeg') {
      mimetype = 'image/jpeg'
      ext = 'jpg'
    } else if (file.type === 'image/webp') {
      mimetype = 'image/webp'
      ext = 'webp'
    } else {
      return fail(400, '仅支持 PNG、JPEG、WebP 渲染快照')
    }
    data = Buffer.from(await file.arrayBuffer())
  }

  if (!data || data.length === 0) return fail(400, '快照内容为空')
  if (data.length > MAX_SNAPSHOT_BYTES) return fail(413, '3D 渲染快照超过 12MB 上限')

  let width: number | null = null
  let height: number | null = null
  try {
    const sharp = (await import('sharp')).default
    const meta = await sharp(data).metadata()
    width = meta.width ?? null
    height = meta.height ?? null
  } catch {
    return fail(400, '快照图片损坏或无法识别')
  }
  if (!width || !height) return fail(400, '快照图片尺寸无效')

  try {
    // 已校验当前用户对项目有可编辑权限且未归档，由服务端代写入媒体库
    const media = await payload.create({
      collection: 'media',
      data: { alt: `${editable.name} · ${label}` },
      file: {
        data,
        mimetype,
        name: `twin3d-${Date.now().toString(36)}.${ext}`,
        size: data.length,
      },
      overrideAccess: true,
      depth: 0,
    })
    const url = resolveMediaUrl(media) ?? media.url
    if (!url) return fail(500, '快照保存失败，请稍后重试')
    return Response.json(
      { ok: true, mediaId: String(media.id), url, width, height },
      { headers: NO_STORE },
    )
  } catch (error) {
    console.error('[twin-3d] snapshot save failed', error)
    return fail(500, '快照保存失败，请稍后重试')
  }
}
