import { rejectCrossOrigin } from '@/lib/ai-channels-http'
import { appAuth } from '@/lib/app-auth'
import { createAndRunExpressPlan, type ExpressImageInput } from '@/lib/express-runner'

export const maxDuration = 300

const NO_STORE = { 'Cache-Control': 'private, no-store' }

function parseMaybeJson<T>(raw: FormDataEntryValue | null): T | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined
  try {
    return JSON.parse(raw) as T
  } catch {
    return undefined
  }
}

/**
 * 发起网页极速全自动出方案任务：
 * - 允许已登录的普通网页浏览器调用（不设桌面客户端限制），但必须已登录并校验同源 CSRF；
 * - 支持 `multipart/form-data` 上传文件，也支持 `application/json`（`imageBase64` 或站内有权访问的 `mediaId`）。
 */
export async function POST(request: Request) {
  const crossOrigin = rejectCrossOrigin(request)
  if (crossOrigin) return crossOrigin

  const user = await appAuth.getCurrentUser()
  if (!user) {
    return Response.json(
      { ok: false, error: '请先登录后再使用极速出方案' },
      { status: 401, headers: NO_STORE },
    )
  }

  const contentType = (request.headers.get('content-type') || '').toLowerCase()
  let role: unknown
  let preset: unknown
  let subsystems: unknown
  let include3d: unknown
  let projectName: string | undefined
  let platform: unknown
  let needAnswers: unknown
  let image: ExpressImageInput | null = null

  if (contentType.includes('multipart/form-data')) {
    const form = await request.formData().catch(() => null)
    if (!form) {
      return Response.json(
        { ok: false, error: '表单数据解析失败' },
        { status: 400, headers: NO_STORE },
      )
    }
    role = form.get('role')
    preset = form.get('preset')
    const rawSubs = form.get('subsystems')
    subsystems =
      parseMaybeJson<unknown>(rawSubs) ??
      (typeof rawSubs === 'string' && rawSubs.trim()
        ? rawSubs.split(',').map((s) => s.trim())
        : undefined)
    include3d = form.get('include3d') === 'true' || form.get('include3d') === '1'
    const rawName = form.get('projectName')
    projectName = typeof rawName === 'string' ? rawName : undefined
    platform = form.get('platform')
    needAnswers = parseMaybeJson(form.get('needAnswers'))

    const file = form.get('file')
    const mediaIdRaw = form.get('mediaId')
    if (file instanceof File && file.size > 0) {
      image = {
        kind: 'buffer',
        buffer: Buffer.from(await file.arrayBuffer()),
        mimeType: file.type || 'image/png',
        fileName: file.name,
      }
    } else if (typeof mediaIdRaw === 'string' && mediaIdRaw.trim()) {
      image = { kind: 'media', mediaId: mediaIdRaw.trim() }
    }
  } else {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
    if (!body) {
      return Response.json(
        { ok: false, error: '请求体 JSON 格式不正确' },
        { status: 400, headers: NO_STORE },
      )
    }
    role = body.role
    preset = body.preset
    subsystems = body.subsystems
    include3d = body.include3d === true || body.include3d === 'true'
    projectName = typeof body.projectName === 'string' ? body.projectName : undefined
    platform = body.platform
    needAnswers = body.needAnswers

    if (typeof body.imageBase64 === 'string' && body.imageBase64.trim()) {
      const mimeType =
        typeof body.mimeType === 'string' && body.mimeType.trim()
          ? body.mimeType.trim()
          : 'image/png'
      image = {
        kind: 'buffer',
        buffer: Buffer.from(body.imageBase64.trim(), 'base64'),
        mimeType,
      }
    } else if (typeof body.mediaId === 'string' && body.mediaId.trim()) {
      image = { kind: 'media', mediaId: body.mediaId.trim() }
    }
  }

  if (!image) {
    return Response.json(
      { ok: false, error: '请先上传户型图或提供有效图纸 ID' },
      { status: 400, headers: NO_STORE },
    )
  }

  const res = await createAndRunExpressPlan({
    user,
    projectName,
    role,
    preset,
    subsystems,
    include3d,
    platform,
    needAnswers,
    image,
    mediaAuthorization: request.headers.get('authorization') ?? undefined,
  })
  return Response.json(res.body, { status: res.status, headers: NO_STORE })
}
