import {
  failJson,
  jsonNoStore,
  pickTwinProjectFields,
  readJsonObject,
  requireApiUser,
  resolveEditableProject,
} from '@/app/api/_shared/route-helpers'
import { resolveMediaUrl } from '@/lib/cached-data'
import { getPayloadClient } from '@/lib/payload'
import { getProjectRole, type CollaboratorItem } from '@/lib/project-access'
import { readableError } from '@/lib/project-guards'
import {
  hasForbiddenShellCommerceData,
  normalizeTwin3dShell,
  upsertTwin3dFloorShell,
} from '@/lib/twin3d-payload'
import { assembleProjectTwinPayload } from '@/lib/twin3d-server'
import { inspectProjectFloorplan, listProjectTwin3dFloors } from '@/lib/twin3d-vision-core'
import { createDemoTwin3dShell } from '@/plugins/twin-3d'

const MAX_SNAPSHOT_BYTES = 12 * 1024 * 1024
const IMAGE_MIME_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
}

/** 读取项目 3D 孪生完整载荷（校验登录态与项目读取权限，支持按 sheetId 精准读取对应楼层） */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireApiUser()
  if (user instanceof Response) return user

  const { id } = await params
  const url = new URL(request.url)
  const requestedSheetId = url.searchParams.get('sheetId')?.trim() || undefined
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
  if (!project) return failJson(404, '项目不存在或已被删除')

  const collabs =
    (project as unknown as { collaborators?: CollaboratorItem[] | null }).collaborators ?? []
  const role = getProjectRole({ owner: project.owner, collaborators: collabs }, user.id)
  if (!role) return failJson(403, '无权访问该项目')

  const picked = pickTwinProjectFields(project as Parameters<typeof pickTwinProjectFields>[0])
  const floorMeta = listProjectTwin3dFloors(picked.pointMap, picked.twin3d)
  const activeSheetId =
    requestedSheetId ??
    floorMeta.defaultSheetId ??
    floorMeta.floors.find((f) => f.hasShell)?.sheetId ??
    floorMeta.floors[0]?.sheetId ??
    null

  const twinPayload = await assembleProjectTwinPayload({
    project: picked,
    redactForShare: false,
    sheetId: requestedSheetId,
  })
  return jsonNoStore({
    ok: true,
    hasShell: Boolean(twinPayload),
    activeSheetId: twinPayload?.sheet?.id ?? activeSheetId,
    defaultSheetId: floorMeta.defaultSheetId,
    floors: floorMeta.floors,
    readOnly: project.status === 'archived' || role === 'read',
    project: twinPayload,
  })
}

/** 写入或载入示范白模壳到 Projects.twin3d（支持按 sheetId 合并写入多楼层，拒绝任何 SKU/价格写入） */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireApiUser()
  if (user instanceof Response) return user

  const { id } = await params
  const resolved = await resolveEditableProject(id, user, '无法修改项目 3D 模型壳')
  if (resolved instanceof Response) return resolved
  const { payload } = resolved

  const body = await readJsonObject(request)
  if (!body) return failJson(400, '请求体格式无效')

  const rawSheetId = body.sheetId
  if (
    rawSheetId !== undefined &&
    rawSheetId !== null &&
    (typeof rawSheetId !== 'string' || rawSheetId.trim().length > 128)
  ) {
    return failJson(400, '楼层图纸 sheetId 参数无效')
  }
  const sheetId = typeof rawSheetId === 'string' && rawSheetId.trim() ? rawSheetId.trim() : null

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
      return failJson(
        400,
        '真实客户项目请点击「生成本项目 3D 空间」从已上传户型图构建，不再载入示范白模壳',
      )
    }
    nextShell = createDemoTwin3dShell()
  } else if ('shell' in body) {
    if (body.shell !== null) {
      if (hasForbiddenShellCommerceData(body.shell)) {
        return failJson(400, '3D 空间壳不能包含商品 SKU、数量或报价信息')
      }
      nextShell = normalizeTwin3dShell(body.shell, { redactForShare: false })
      if (!nextShell) {
        return failJson(400, '3D 空间模型壳格式无效，请检查墙体、门窗与白模几何')
      }
    }
  } else {
    return failJson(400, '请提供有效的 3D 空间壳或载入模式')
  }

  let nextStored: unknown = nextShell
  if (sheetId) {
    const currentDoc = await payload
      .findByID({
        collection: 'projects',
        id,
        depth: 0,
        overrideAccess: true,
        select: { pointMap: true, twin3d: true },
      })
      .catch(() => null)
    const legacySheetId =
      inspectProjectFloorplan((currentDoc as { pointMap?: unknown } | null)?.pointMap).sheet?.id ??
      null
    nextStored = upsertTwin3dFloorShell((currentDoc as { twin3d?: unknown } | null)?.twin3d, {
      sheetId,
      shell: nextShell,
      legacySheetId,
    })
  }

  try {
    await payload.update({
      collection: 'projects',
      id,
      data: { twin3d: nextStored } as never,
      user,
      overrideAccess: false,
      depth: 0,
    })
    return jsonNoStore({
      ok: true,
      hasShell: Boolean(nextStored),
      ...(sheetId ? { sheetId } : {}),
      shell: nextShell,
    })
  } catch (error) {
    const status = (error as { status?: number })?.status ?? 500
    return failJson(status, readableError(error, '保存 3D 空间壳失败，请稍后重试'))
  }
}

/** 将 3D 引擎回传的 2K 渲染快照存入媒体库（Media） */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireApiUser()
  if (user instanceof Response) return user

  const { id } = await params
  const resolved = await resolveEditableProject(id, user, '当前无法上传 3D 渲染快照')
  if (resolved instanceof Response) return resolved
  const { payload, editable } = resolved

  const contentType = request.headers.get('content-type') ?? ''
  let data: Buffer | null = null
  let mimetype = 'image/png'
  let ext = 'png'
  let label = '3D 空间渲染图'

  if (contentType.includes('application/json')) {
    const body = await readJsonObject(request)
    const dataUrl = typeof body?.dataUrl === 'string' ? body.dataUrl : ''
    if (typeof body?.label === 'string' && body.label.trim()) label = body.label.trim().slice(0, 60)
    const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl)
    if (!match) return failJson(400, '无效的快照图片格式，仅支持 PNG / JPEG / WebP Base64')
    mimetype = match[1]
    ext = IMAGE_MIME_EXT[mimetype] ?? 'png'
    data = Buffer.from(match[2], 'base64')
  } else {
    const form = await request.formData().catch(() => null)
    const file = form?.get('file')
    const rawLabel = String(form?.get('label') ?? '').trim()
    if (rawLabel) label = rawLabel.slice(0, 60)
    if (!(file instanceof File) || file.size === 0) return failJson(400, '请选择快照图片')
    const mappedExt = IMAGE_MIME_EXT[file.type]
    if (!mappedExt) return failJson(400, '仅支持 PNG、JPEG、WebP 渲染快照')
    mimetype = file.type
    ext = mappedExt
    data = Buffer.from(await file.arrayBuffer())
  }

  if (!data.length) return failJson(400, '快照内容为空')
  if (data.length > MAX_SNAPSHOT_BYTES) return failJson(413, '3D 渲染快照超过 12MB 上限')

  let width: number | null = null
  let height: number | null = null
  try {
    const sharp = (await import('sharp')).default
    const meta = await sharp(data).metadata()
    width = meta.width ?? null
    height = meta.height ?? null
  } catch {
    return failJson(400, '快照图片损坏或无法识别')
  }
  if (!width || !height) return failJson(400, '快照图片尺寸无效')

  try {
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
    if (!url) return failJson(500, '快照保存失败，请稍后重试')
    return jsonNoStore({ ok: true, mediaId: String(media.id), url, width, height })
  } catch (error) {
    console.error('[twin-3d] snapshot save failed', error)
    return failJson(500, '快照保存失败，请稍后重试')
  }
}
