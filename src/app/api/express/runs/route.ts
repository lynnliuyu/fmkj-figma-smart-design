import {
  failNoStore,
  jsonNoStore,
  optionalTrimmedString,
  readJsonObject,
  requireApiUser,
} from '@/app/api/_shared/route-helpers'
import { createAndRunExpressPlan, type ExpressImageInput } from '@/lib/express-runner'

export const maxDuration = 300

function parseMaybeJson<T>(raw: FormDataEntryValue | null): T | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined
  try {
    return JSON.parse(raw) as T
  } catch {
    return undefined
  }
}

/** 发起网页极速全自动出方案任务（支持 multipart/form-data 与 application/json） */
export async function POST(request: Request) {
  const user = await requireApiUser(request, {
    checkOrigin: true,
    noStore: true,
    unauthorizedMessage: '请先登录后再使用极速出方案',
  })
  if (user instanceof Response) return user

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
    if (!form) return failNoStore(400, '表单数据解析失败')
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
    const mediaId = optionalTrimmedString(form.get('mediaId'))
    if (file instanceof File && file.size > 0) {
      image = {
        kind: 'buffer',
        buffer: Buffer.from(await file.arrayBuffer()),
        mimeType: file.type || 'image/png',
        fileName: file.name,
      }
    } else if (mediaId) {
      image = { kind: 'media', mediaId }
    }
  } else {
    const body = await readJsonObject(request)
    if (!body) return failNoStore(400, '请求体 JSON 格式不正确')
    ;({ role, preset, subsystems, platform, needAnswers } = body)
    include3d = body.include3d === true || body.include3d === 'true'
    projectName = typeof body.projectName === 'string' ? body.projectName : undefined

    const base64 = optionalTrimmedString(body.imageBase64)
    const mediaId = optionalTrimmedString(body.mediaId)
    if (base64) {
      image = {
        kind: 'buffer',
        buffer: Buffer.from(base64, 'base64'),
        mimeType: optionalTrimmedString(body.mimeType) ?? 'image/png',
      }
    } else if (mediaId) {
      image = { kind: 'media', mediaId }
    }
  }

  if (!image) return failNoStore(400, '请先上传户型图或提供有效图纸 ID')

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
  return jsonNoStore(res.body, res.status)
}
