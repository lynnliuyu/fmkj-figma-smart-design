import { randomBytes } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, readdir, readFile, rename, stat, unlink } from 'node:fs/promises'
import path from 'node:path'
import { pipeline } from 'node:stream/promises'

import { isShareUnlocked } from '@/app/(frontend)/share/[token]/actions'
import { appAuth } from '@/lib/app-auth'
import { getPayloadClient } from '@/lib/payload'
import { parseShareConfig, shareLinkState } from '@/lib/project-access'
import { consumeRateLimit, requestIp } from '@/lib/rate-limit'

const EXPORT_DIR = '/tmp/fmkj-exports'
const TTL_MS = 30 * 60 * 1000
const MAX_FILE_BYTES = 40 * 1024 * 1024
const MAX_DIRECTORY_BYTES = 400 * 1024 * 1024
const PDF_HEADER = Buffer.from('%PDF-')
let reservedBytes = 0

const fail = (status: number, error: string) => Response.json({ ok: false, error }, { status })

function safeId(raw: string | null): string | null {
  if (!raw || !/^[a-f0-9]{24}$/.test(raw)) return null
  return raw
}

function safeFileName(raw: string | null): string {
  const cleaned = (raw ?? 'document.pdf')
    .slice(0, 180)
    .replace(/[\\/:*?"<>|\r\n]+/g, '-')
    .trim()
  return cleaned.endsWith('.pdf') ? cleaned : `${cleaned || 'document'}.pdf`
}

async function canExport(request: Request) {
  if (await appAuth.getCurrentUser(false)) return true
  const token = request.headers.get('x-share-token')?.trim() ?? ''
  const id = request.headers.get('x-share-project') ?? ''
  if (token.length < 12 || token.length > 80 || !id || id.length > 80) return false
  const payload = await getPayloadClient()
  const project = await payload
    .findByID({
      collection: 'projects',
      id,
      depth: 0,
      overrideAccess: true,
      select: { shareConfig: true },
    })
    .catch(() => null)
  const config = project?.shareConfig
  const state = shareLinkState(config, token)
  return (
    state.status === 'ok' ||
    (state.status === 'password-required' &&
      (await isShareUnlocked(token, parseShareConfig(config).passwordHash)))
  )
}

async function installedBytes() {
  const now = Date.now()
  let total = 0
  for (const name of await readdir(EXPORT_DIR)) {
    const filename = path.join(EXPORT_DIR, name)
    const info = await stat(filename).catch(() => null)
    if (!info?.isFile()) continue
    if (
      now - info.mtimeMs >= TTL_MS &&
      (await unlink(filename).then(
        () => true,
        () => false,
      ))
    )
      continue
    total += info.size
  }
  return total
}

class InvalidPdf extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

async function* validatePdf(source: AsyncIterable<Uint8Array>, maxBytes: number) {
  let length = 0
  let header = Buffer.alloc(0)
  for await (const chunk of source) {
    length += chunk.byteLength
    if (length > maxBytes) throw new InvalidPdf(413, '文件大小超出限制')
    if (header.length < PDF_HEADER.length) {
      const count = PDF_HEADER.length - header.length
      header = Buffer.concat([header, chunk.subarray(0, count)])
      if (header.length < PDF_HEADER.length) continue
      if (!header.equals(PDF_HEADER)) throw new InvalidPdf(400, '只支持 PDF 文件')
      yield header
      yield chunk.subarray(count)
    } else {
      yield chunk
    }
  }
  if (length < PDF_HEADER.length) throw new InvalidPdf(400, '只支持 PDF 文件')
}

export async function POST(request: Request) {
  const limited = consumeRateLimit('pdf-export:' + requestIp(request), 12, 60_000)
  if (!limited.ok) return fail(429, '导出过于频繁，请稍后再试')
  const rawLength = request.headers.get('content-length')
  const length = rawLength === null ? MAX_FILE_BYTES : Number(rawLength)
  if (rawLength !== null && (!/^\d+$/.test(rawLength) || !Number.isSafeInteger(length)))
    return fail(400, '文件大小无效')
  if (length > MAX_FILE_BYTES) return fail(413, '文件大小超出限制')
  if (length < PDF_HEADER.length || !request.body) return fail(400, '只支持 PDF 文件')

  try {
    if (!(await canExport(request))) return fail(401, '请登录或使用有效的项目分享链接')
    await mkdir(EXPORT_DIR, { recursive: true, mode: 0o700 })
    const id = randomBytes(12).toString('hex')
    const partial = path.join(EXPORT_DIR, `${id}.part`)
    const complete = path.join(EXPORT_DIR, `${id}.pdf`)
    reservedBytes += length
    const reservedAtScan = reservedBytes
    try {
      if ((await installedBytes()) + reservedAtScan > MAX_DIRECTORY_BYTES)
        return fail(507, '导出空间已满，请稍后再试')
      await pipeline(
        request.body,
        (source: AsyncIterable<Uint8Array>) => validatePdf(source, length),
        createWriteStream(partial, { flags: 'wx', mode: 0o600 }),
        { signal: AbortSignal.any([request.signal, AbortSignal.timeout(60_000)]) },
      )
      await rename(partial, complete)
    } finally {
      await unlink(partial).catch(() => undefined)
      reservedBytes -= length
    }
    const fileName = safeFileName(new URL(request.url).searchParams.get('name'))
    const downloadPath = `/print/export-file?id=${id}&name=${encodeURIComponent(fileName)}`
    return Response.json({
      ok: true,
      id,
      url: downloadPath,
      previewUrl: `${downloadPath}&inline=1`,
    })
  } catch (error) {
    if (error instanceof InvalidPdf) return fail(error.status, error.message)
    return fail(500, '保存导出文件失败')
  }
}

export async function GET(request: Request) {
  const url = new URL(request.url)
  const id = safeId(url.searchParams.get('id'))
  const fileName = safeFileName(url.searchParams.get('name'))
  const inline = url.searchParams.get('inline') === '1'
  if (!id) return new Response('链接无效或已过期，请返回重新导出。', { status: 404 })
  const filePath = path.join(EXPORT_DIR, `${id}.pdf`)
  const info = await stat(filePath).catch(() => null)
  const bytes =
    info?.isFile() && Date.now() - info.mtimeMs < TTL_MS && info.size <= MAX_FILE_BYTES
      ? await readFile(filePath).catch(() => null)
      : null
  if (!bytes?.subarray(0, PDF_HEADER.length).equals(PDF_HEADER)) {
    return new Response('导出文件已过期（保留 30 分钟），请返回页面重新点击导出。', {
      status: 404,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    })
  }
  const asciiFallback = fileName.replace(/[^\x20-\x7E]/g, '_')
  const disposition = `${inline ? 'inline' : 'attachment'}; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(fileName)}`
  return new Response(bytes, {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': disposition,
      'Content-Length': String(bytes.byteLength),
      'Cache-Control': 'private, no-store',
    },
  })
}
