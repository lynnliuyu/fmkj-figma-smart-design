import { randomUUID } from 'node:crypto'
import sharp from 'sharp'

import {
  MCP_FLOOR_MAX_BASE64,
  MCP_FLOOR_MAX_BYTES,
  MCP_FLOOR_PREFIX,
  MCP_FLOOR_PROJECT_CONTEXT,
  mcpFloorFilenameProject,
} from '@/lib/mcp-floor-media'
import type { getPayloadClient } from '@/lib/payload'
import { fitIntoSheet } from '@/lib/floor-plan-crop'
import type { SheetInfo, SheetSourceGeometry } from '@/lib/point-scene'
import { SHEET } from '@/lib/sheet-spec'
import type { User } from '@/payload-types'

const MEDIA_PATH = '/api/media/file/'
const mimeFormats = { 'image/png': 'png', 'image/jpeg': 'jpeg', 'image/webp': 'webp' } as const
const maxInputPixels = 24_000_000
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i

type Payload = Awaited<ReturnType<typeof getPayloadClient>>
type FloorPlanAccess = { payload: Payload; user: User; projectId: string }

export function mcpMediaFilename(path: unknown): string | null {
  if (typeof path !== 'string' || !path.startsWith(MEDIA_PATH)) return null
  try {
    const filename = decodeURIComponent(path.slice(MEDIA_PATH.length))
    if (
      !filename ||
      filename === '.' ||
      filename === '..' ||
      /[/\\?#:%\x00-\x1f\x7f]/.test(filename)
    )
      return null
    return filename
  } catch {
    return null
  }
}

function filenameFromStoredUrl(raw: string | null) {
  if (!raw) return null
  if (raw.startsWith('/')) return mcpMediaFilename(raw)
  try {
    const url = new URL(raw)
    const publicUrl = new URL(process.env.PUBLIC_URL || '')
    if (url.origin !== publicUrl.origin || url.username || url.password) return null
    return mcpMediaFilename(url.pathname)
  } catch {
    return null
  }
}

function sheetRef(sheet: SheetInfo) {
  const id = sheet.fileId?.startsWith('sheet-') ? sheet.fileId.slice(6) : ''
  return { mediaId: uuid.test(id) ? id : null, filename: filenameFromStoredUrl(sheet.url) }
}

export async function resolveMcpFloorPlan(
  { payload, user, projectId }: FloorPlanAccess,
  sheets: SheetInfo[],
  ref: { mediaId?: unknown; url?: unknown },
) {
  const mediaId = typeof ref.mediaId === 'string' && uuid.test(ref.mediaId) ? ref.mediaId : null
  const filename = mcpMediaFilename(ref.url)
  if ((ref.mediaId != null && !mediaId) || (ref.url != null && !filename)) return null
  if (!mediaId && !filename) return null
  const select = {
    filename: true,
    mimeType: true,
    filesize: true,
    width: true,
    height: true,
  } as const
  const context = { [MCP_FLOOR_PROJECT_CONTEXT]: projectId }
  const access = { user, context, overrideAccess: false, depth: 0, select } as const
  const media = mediaId
    ? await payload.findByID({ collection: 'media', id: mediaId, disableErrors: true, ...access })
    : (
        await payload.find({
          collection: 'media',
          where: { filename: { equals: filename } },
          limit: 1,
          ...access,
        })
      ).docs[0]
  if (!media?.filename || (filename && media.filename !== filename)) return null
  if (!media.mimeType || !Object.hasOwn(mimeFormats, media.mimeType)) return null
  if (!media.filesize || media.filesize > SHEET.maxUploadBytes) return null
  if (media.width && media.height && media.width * media.height > maxInputPixels) return null

  const fileProjectId = mcpFloorFilenameProject(media.filename)
  if (fileProjectId) {
    if (fileProjectId !== projectId) return null
  } else if (
    !sheets.some((sheet) => {
      const stored = sheetRef(sheet)
      return stored.filename === media.filename && (!stored.mediaId || stored.mediaId === media.id)
    })
  ) {
    // Legacy Media has no owner field. Require a reference on the authorized project.
    return null
  }
  const url = MEDIA_PATH + encodeURIComponent(media.filename)
  if (!mcpMediaFilename(url)) return null
  return { mediaId: media.id, url, width: media.width ?? null, height: media.height ?? null }
}

export function resolveMcpSheet(access: FloorPlanAccess, sheet: SheetInfo) {
  const { mediaId, filename } = sheetRef(sheet)
  if (!filename) return null
  return resolveMcpFloorPlan(access, [sheet], {
    mediaId,
    url: MEDIA_PATH + encodeURIComponent(filename),
  })
}

export async function uploadMcpFloorPlan(
  { payload, user, projectId }: FloorPlanAccess,
  { imageBase64, mimeType }: Record<string, unknown>,
) {
  if (typeof mimeType !== 'string' || !Object.hasOwn(mimeFormats, mimeType))
    return { error: '只支持 PNG、JPG、WebP 户型图' }
  if (typeof imageBase64 !== 'string' || !imageBase64 || imageBase64.length > MCP_FLOOR_MAX_BASE64)
    return { error: '请提供不超过 10MB 的 Base64 户型图' }
  const input = Buffer.from(imageBase64, 'base64')
  if (
    !input.length ||
    input.length > MCP_FLOOR_MAX_BYTES ||
    input.toString('base64') !== imageBase64
  )
    return { error: '户型图 Base64 无效或超过 10MB' }

  let data: Buffer
  let sourceGeometry: SheetSourceGeometry
  try {
    const image = sharp(input, { limitInputPixels: maxInputPixels })
    const meta = await image.metadata()
    if (
      meta.format !== mimeFormats[mimeType as keyof typeof mimeFormats] ||
      !meta.width ||
      !meta.height ||
      (meta.pages ?? 1) !== 1
    )
      return { error: '图片内容与 MIME 不符，或图纸包含多帧' }
    const { width: sourceWidth, height: sourceHeight } = meta.autoOrient
    const sw = SHEET.pixelWidth
    const sh = SHEET.pixelHeight
    const { target } = fitIntoSheet(
      { x: 0, y: 0, width: sourceWidth, height: sourceHeight },
      sw,
      sh,
      0,
    )
    const width = Math.max(1, target.width)
    const height = Math.max(1, target.height)
    const left = Math.floor((sw - width) / 2)
    const top = Math.floor((sh - height) / 2)
    sourceGeometry = {
      sourceWidth,
      sourceHeight,
      contentBox: { x: left / sw, y: top / sh, width: width / sw, height: height / sh },
    }
    data = await image
      .autoOrient()
      .flatten({ background: '#ffffff' })
      .resize(width, height, { fit: 'fill' })
      .extend({
        left,
        top,
        right: sw - left - width,
        bottom: sh - top - height,
        background: '#ffffff',
      })
      .png()
      .toBuffer()
  } catch {
    return { error: '图纸无法解码，或像素尺寸过大' }
  }
  const media = await payload.create({
    collection: 'media',
    data: { alt: '项目户型图' },
    file: {
      data,
      name: `${MCP_FLOOR_PREFIX}${projectId}-${randomUUID()}.png`,
      mimetype: 'image/png',
      size: data.length,
    },
    depth: 0,
    user,
    context: { [MCP_FLOOR_PROJECT_CONTEXT]: projectId },
    overrideAccess: false,
  })
  return {
    mediaId: media.id,
    url: MEDIA_PATH + encodeURIComponent(media.filename!),
    width: media.width ?? null,
    height: media.height ?? null,
    sourceGeometry,
  }
}
