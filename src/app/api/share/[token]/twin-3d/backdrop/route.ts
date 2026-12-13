import fs from 'node:fs/promises'
import path from 'node:path'

import { failJson } from '@/app/api/_shared/route-helpers'
import { isMcpFloorMediaOwnedByProject } from '@/lib/mcp-floor-media'
import { getPayloadClient } from '@/lib/payload'
import { collectProjectBackdropAllowlist, resolveShareProjectAccess } from '@/lib/share-link'

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
}

const ALLOWED_IMAGE_MIME_RE = /^image\/(png|jpeg|jpg|webp|gif|avif|svg\+xml)$/i

function hasUnsafePathToken(value: string): boolean {
  return (
    value.length === 0 ||
    value.length > 255 ||
    value.includes('/') ||
    value.includes('\\') ||
    value.includes('\0') ||
    value === '.' ||
    value === '..' ||
    value.includes('..')
  )
}

function isSafeFilenameParam(raw: string): boolean {
  if (hasUnsafePathToken(raw)) return false
  // 同步拦截双重 URL 编码夹带的路径穿越/分隔符（如 %252e%252e%252f 或 %255c）
  if (raw.includes('%')) {
    try {
      const nested = decodeURIComponent(raw)
      if (hasUnsafePathToken(nested)) return false
    } catch {
      return false
    }
  }
  return true
}

function imageResponse(bytes: Uint8Array, contentType: string): Response {
  return new Response(new Uint8Array(bytes), {
    status: 200,
    headers: {
      'Content-Type': contentType,
      'Content-Length': String(bytes.byteLength),
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  })
}

async function readContainedFile(baseDir: string, filename: string): Promise<Buffer | null> {
  const root = path.resolve(/*turbopackIgnore: true*/ baseDir)
  const target = path.resolve(/*turbopackIgnore: true*/ root, filename)
  if (target !== root && !target.startsWith(`${root}${path.sep}`)) return null
  return fs.readFile(/*turbopackIgnore: true*/ target).catch(() => null)
}

/**
 * 业主分享页专用只读底图代理（D5 安全红线）：
 * - 严格校验有效 / 未过期 / 已解锁的 share token（404 无效、403 过期、401 未解锁）；
 * - 严格校验请求的资源属于该项目 `pointMap` / `twin3d.backdrop2d` 实际引用白名单（越权返回 403）；
 * - 绝不放宽 `Media` 集合的全局读权限。
 */
export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const trimmed = (await params).token.trim()
  const access = await resolveShareProjectAccess(trimmed, {
    allowDemo: true,
    checkUnlockCookie: true,
    select: { pointMap: true, twin3d: true },
  })

  if (access.status === 'invalid') return failJson(404, '分享链接无效或已关闭')
  if (access.status === 'expired') return failJson(403, '分享链接已过期')
  if (access.status === 'password-required') return failJson(401, '需要输入访问密码')

  const allowlist = collectProjectBackdropAllowlist(access.project)
  const url = new URL(request.url)
  const fileParam = url.searchParams.get('file')?.trim() ?? ''
  const sheetIdParam = url.searchParams.get('sheetId')?.trim() ?? ''

  let target: { kind: 'media' | 'demo'; filename: string } | null = null
  if (fileParam) {
    if (!isSafeFilenameParam(fileParam)) return failJson(403, '无权访问该资源')
    if (!isMcpFloorMediaOwnedByProject(fileParam, access.project.id)) {
      return failJson(403, '无权访问其他项目的私有底图资源')
    }
    if (allowlist.allowedMediaFiles.has(fileParam)) {
      target = { kind: 'media', filename: fileParam }
    } else if (allowlist.allowedDemoFiles.has(fileParam)) {
      target = { kind: 'demo', filename: fileParam }
    } else {
      return failJson(403, '无权访问未归属该方案的底图资源')
    }
  } else if (sheetIdParam) {
    target = allowlist.bySheetId.get(sheetIdParam) ?? null
    if (!target) return failJson(404, '未找到对应的图纸底图')
  } else {
    target = allowlist.primary
    if (!target) return failJson(404, '该方案暂无可展示的底图')
  }

  if (target.kind === 'demo') {
    const demoDir = path.resolve(process.cwd(), 'public', 'demo-plans')
    const buf = await readContainedFile(demoDir, target.filename)
    if (!buf) return failJson(404, '底图文件不存在')
    const ext = path.extname(target.filename).toLowerCase()
    return imageResponse(buf, MIME_BY_EXT[ext] || 'image/png')
  }

  // 纵深防御：即使按 sheetId / 默认主底图解析，也再次强制校验私有图纸归属当前项目
  if (!isMcpFloorMediaOwnedByProject(target.filename, access.project.id)) {
    return failJson(403, '无权访问其他项目的私有底图资源')
  }

  const payload = await getPayloadClient()
  const mediaRes = await payload
    .find({
      collection: 'media',
      where: { filename: { equals: target.filename } },
      limit: 1,
      pagination: false,
      depth: 0,
      overrideAccess: true,
      select: { filename: true, mimeType: true, url: true },
    })
    .catch(() => null)
  const mediaDoc = mediaRes?.docs?.[0] as
    | { filename?: string | null; mimeType?: string | null; url?: string | null }
    | undefined
  if (!mediaDoc?.filename || mediaDoc.filename !== target.filename) {
    return failJson(404, '底图资源不存在')
  }

  const ext = path.extname(target.filename).toLowerCase()
  const fallbackMime = MIME_BY_EXT[ext] || 'image/png'
  const contentType =
    typeof mediaDoc.mimeType === 'string' && ALLOWED_IMAGE_MIME_RE.test(mediaDoc.mimeType)
      ? mediaDoc.mimeType
      : fallbackMime

  const mediaDir = path.resolve(/*turbopackIgnore: true*/ process.env.MEDIA_DIR || 'media')
  const localBuf = await readContainedFile(mediaDir, target.filename)
  if (localBuf) {
    return imageResponse(localBuf, contentType)
  }

  // S3 / 对象存储兜底：仅在显式配置 S3_BUCKET 且存在合法外部 URL 时拉取
  if (
    process.env.S3_BUCKET &&
    typeof mediaDoc.url === 'string' &&
    (mediaDoc.url.startsWith('https://') || mediaDoc.url.startsWith('http://'))
  ) {
    const upstream = await fetch(mediaDoc.url, {
      cache: 'no-store',
      signal: AbortSignal.timeout(8_000),
    }).catch(() => null)
    if (upstream?.ok) {
      const ab = await upstream.arrayBuffer()
      return imageResponse(new Uint8Array(ab), contentType)
    }
  }

  return failJson(404, '底图文件暂不可用')
}
