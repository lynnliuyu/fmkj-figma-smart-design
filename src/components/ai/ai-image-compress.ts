/**
 * AI 会话客户端轻量图片预处理（非阻塞、失败安全降级）。
 *
 * 目标：
 * 1. 用户拖入 3–12MB 手机实拍照片 / 高分辨率截图时，发送前在浏览器线程内（优先
 *    `createImageBitmap` 离线解码）等比缩至 2048px（高分 PNG 户型图放宽至 2200px）
 *    并转为高画质 JPEG，显著降低上传体积与服务端 sharp 编解码耗时；
 * 2. 小图、DXF 矢量图、GIF/SVG 或任何不支持/异常环境（如 happy-dom）零破坏原样透传，
 *    且对解码加 8s 超时保护，绝不阻塞或卡死主线程。
 */

const JPEG_WEBP_COMPRESS_BYTES = 1.2 * 1024 * 1024
const PNG_COMPRESS_BYTES = 2.5 * 1024 * 1024
const MAX_PHOTO_SIDE = 2048
const MAX_PNG_SIDE = 2200
const DECODE_TIMEOUT_MS = 8_000
const HEIC_EXT_RE = /\.(heic|heif)$/i

/** 判断文件是否为 Chromium / sharp 默认构建无法解码的 Apple HEIC/HEIF 原图。 */
export function isHeicFile(file: Pick<File, 'name' | 'type'>): boolean {
  const type = (file.type || '').toLowerCase()
  return type === 'image/heic' || type === 'image/heif' || HEIC_EXT_RE.test(file.name)
}

/** 格式化文件体积，供待发送附件卡片与提示文案复用。 */
export function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

function shouldCompress(file: File): boolean {
  const lower = file.name.toLowerCase()
  if (/\.dxf$/i.test(lower) || /\.gif$/i.test(lower) || /\.svg$/i.test(lower)) return false
  if (isHeicFile(file)) return false
  const isPng = file.type === 'image/png' || /\.png$/i.test(lower)
  const isJpegOrWebp =
    file.type === 'image/jpeg' || file.type === 'image/webp' || /\.(jpe?g|webp)$/i.test(lower)
  if (isPng) return file.size > PNG_COMPRESS_BYTES
  if (isJpegOrWebp) return file.size > JPEG_WEBP_COMPRESS_BYTES
  return false
}

function scaledSize(width: number, height: number, maxSide: number): { w: number; h: number } {
  const longest = Math.max(width, height)
  if (longest <= maxSide) return { w: width, h: height }
  const ratio = maxSide / longest
  return {
    w: Math.max(1, Math.round(width * ratio)),
    h: Math.max(1, Math.round(height * ratio)),
  }
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('IMAGE_DECODE_TIMEOUT')), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      },
    )
  })
}

async function decodeBitmap(file: File): Promise<{
  width: number
  height: number
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
  close: () => void
} | null> {
  if (typeof createImageBitmap === 'function') {
    let timedOut = false
    const decodePromise = createImageBitmap(file)
    // 超时后若底层解码仍晚到完成，立即 close 释放位图内存；晚到拒收吞掉避免未处理 rejection（#835）
    decodePromise.then(
      (bmp) => {
        if (timedOut) {
          try {
            bmp.close()
          } catch {
            // 忽略关闭异常
          }
        }
      },
      () => undefined,
    )
    const bitmap = await withTimeout(decodePromise, DECODE_TIMEOUT_MS).catch((error) => {
      timedOut = true
      throw error
    })
    return {
      width: bitmap.width,
      height: bitmap.height,
      draw: (ctx, w, h) => ctx.drawImage(bitmap, 0, 0, w, h),
      close: () => bitmap.close(),
    }
  }
  return null
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mime: string,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), mime, quality)
    } catch {
      resolve(null)
    }
  })
}

/**
 * 发送前预处理图片附件：大图等比压缩，异常/超时/不支持环境原样返回原文件。
 * 保证压缩结果只有在体积确实更小时才替换原文件。
 */
export async function compressAiImage(file: File): Promise<File> {
  if (!shouldCompress(file)) return file
  if (typeof document === 'undefined' || typeof createImageBitmap !== 'function') return file

  const isPng = file.type === 'image/png' || /\.png$/i.test(file.name)
  let decoded: Awaited<ReturnType<typeof decodeBitmap>> = null
  try {
    decoded = await decodeBitmap(file)
    if (!decoded || decoded.width <= 0 || decoded.height <= 0) return file
    const maxSide = isPng ? MAX_PNG_SIDE : MAX_PHOTO_SIDE
    const { w, h } = scaledSize(decoded.width, decoded.height, maxSide)
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, w, h)
    decoded.draw(ctx, w, h)
    const quality = isPng ? 0.88 : 0.84
    const blob = await withTimeout(canvasToBlob(canvas, 'image/jpeg', quality), DECODE_TIMEOUT_MS)
    if (!blob || blob.size === 0 || blob.size >= file.size) return file
    const nextName = file.name.replace(/\.[^.]+$/, '') + '.jpg'
    return new File([blob], nextName, { type: 'image/jpeg', lastModified: file.lastModified })
  } catch {
    return file
  } finally {
    decoded?.close()
  }
}
