/**
 * 户型图自动裁切：仅去掉图纸外围的空白，再放进标准图纸。
 *
 * 纯函数、零依赖：浏览器（canvas ImageData）和 Node 脚本（sharp raw）共用同一套算法，
 * 保证在系统里上传裁切的结果和批量处理的结果一致。
 */

export type Pixels = { data: ArrayLike<number>; width: number; height: number; channels?: number }
export type Rect = { x: number; y: number; width: number; height: number }
/** 顺时针 90° 步进次数：0=0°、1=90°、2=180°、3=270°（等价逆时针 90°）。 */
export type QuarterTurns = 0 | 1 | 2 | 3

export function normalizeQuarterTurns(turns: number): QuarterTurns {
  return (((Math.round(turns) % 4) + 4) % 4) as QuarterTurns
}

export function stepQuarterTurns(current: QuarterTurns, delta: -1 | 1): QuarterTurns {
  return normalizeQuarterTurns(current + delta)
}

export function rotatedDimensions(
  width: number,
  height: number,
  turns: QuarterTurns,
): { width: number; height: number } {
  const normalized = normalizeQuarterTurns(turns)
  return normalized % 2 === 1 ? { width: height, height: width } : { width, height }
}

/** 纯像素顺时针 90° 步进旋转（零 DOM 依赖，供单测与离线处理复用）。 */
export function rotatePixels(img: Pixels, turns: QuarterTurns): Pixels {
  const normalized = normalizeQuarterTurns(turns)
  const ch = img.channels ?? 4
  const srcW = img.width
  const srcH = img.height
  const { width: dstW, height: dstH } = rotatedDimensions(srcW, srcH, normalized)
  const out = new Uint8ClampedArray(dstW * dstH * ch)
  const src = img.data

  for (let sy = 0; sy < srcH; sy++) {
    for (let sx = 0; sx < srcW; sx++) {
      let dx = sx
      let dy = sy
      if (normalized === 1) {
        dx = srcH - 1 - sy
        dy = sx
      } else if (normalized === 2) {
        dx = srcW - 1 - sx
        dy = srcH - 1 - sy
      } else if (normalized === 3) {
        dx = sy
        dy = srcW - 1 - sx
      }
      const sIdx = (sy * srcW + sx) * ch
      const dIdx = (dy * dstW + dx) * ch
      for (let c = 0; c < ch; c++) {
        out[dIdx + c] = src[sIdx + c] ?? 0
      }
    }
  }
  return { data: out, width: dstW, height: dstH, channels: ch }
}

/** 任一颜色通道低于此值就保留，避免丢失浅色标记。 */
const INK = 245
const DARK_INK = 150
/** 分析时的最长边（降采样后再找边界，3000px 的图纸几十毫秒内完成） */
const ANALYSIS_SIZE = 1000

type Mask = { w: number; h: number; m: Uint8Array; scale: number }

/** 降采样成墨迹掩码；用「块内任一像素有墨迹」保留 1px 的细线。 */
function toMask(img: Pixels): Mask {
  const ch = img.channels ?? 4
  const scale = Math.max(1, Math.max(img.width, img.height) / ANALYSIS_SIZE)
  const w = Math.max(1, Math.ceil(img.width / scale))
  const h = Math.max(1, Math.ceil(img.height / scale))
  const m = new Uint8Array(w * h)
  const d = img.data
  for (let y = 0; y < h; y++) {
    const sy0 = Math.floor(y * scale)
    const sy1 = Math.min(img.height, Math.max(sy0 + 1, Math.floor((y + 1) * scale)))
    for (let x = 0; x < w; x++) {
      const sx0 = Math.floor(x * scale)
      const sx1 = Math.min(img.width, Math.max(sx0 + 1, Math.floor((x + 1) * scale)))
      let ink = 0
      for (let sy = sy0; sy < sy1 && ink < 2; sy++) {
        let i = (sy * img.width + sx0) * ch
        for (let sx = sx0; sx < sx1; sx++, i += ch) {
          const a = ch === 4 ? d[i + 3] : 255
          if (a < 32) continue
          const level = Math.min(d[i], d[i + 1], d[i + 2])
          if (level < DARK_INK) {
            ink = 2
            break
          }
          if (level < INK) ink = 1
        }
      }
      m[y * w + x] = ink
    }
  }
  return { w, h, m, scale }
}

/** 只裁可确认的空白边。长墙、图例分隔线和孤立灯位都可能出现在外围。 */
export function detectPlanBounds(img: Pixels): Rect {
  const full: Rect = { x: 0, y: 0, width: img.width, height: img.height }
  const { w, h, m, scale } = toMask(img)
  let ink = 0
  let darkInk = 0
  let x0 = w
  let y0 = h
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const level = m[y * w + x]
      if (!level) continue
      ink++
      if (level === 2) darkInk++
      x0 = Math.min(x0, x)
      y0 = Math.min(y0, y)
      x1 = Math.max(x1, x)
      y1 = Math.max(y1, y)
    }
  }
  const inkRatio = ink / m.length
  const darkRatio = darkInk / m.length
  if (!ink || inkRatio > 0.8 || (inkRatio > 0.35 && (darkRatio < 0.01 || darkRatio > 0.35))) {
    return full
  }

  const pad = Math.max(2, Math.round(Math.max(w, h) * 0.012))
  const left = Math.floor(Math.max(0, x0 - pad) * scale)
  const top = Math.floor(Math.max(0, y0 - pad) * scale)
  const right = x1 + pad >= w - 1 ? img.width : Math.ceil((x1 + pad + 1) * scale)
  const bottom = y1 + pad >= h - 1 ? img.height : Math.ceil((y1 + pad + 1) * scale)
  return clampRect(
    { x: left, y: top, width: right - left, height: bottom - top },
    img.width,
    img.height,
  )
}

export function clampRect(r: Rect, width: number, height: number): Rect {
  const x = Math.max(0, Math.min(width - 1, Math.round(r.x)))
  const y = Math.max(0, Math.min(height - 1, Math.round(r.y)))
  return {
    x,
    y,
    width: Math.max(1, Math.min(width - x, Math.round(r.width))),
    height: Math.max(1, Math.min(height - y, Math.round(r.height))),
  }
}

/**
 * 把裁切区域等比放进标准图纸（白底、居中、四周留白），返回源区域和目标区域。
 * `padding` 是图纸短边的比例。
 */
export function fitIntoSheet(crop: Rect, sheetWidth: number, sheetHeight: number, padding = 0.035) {
  const pad = Math.round(Math.min(sheetWidth, sheetHeight) * padding)
  const scale = Math.min((sheetWidth - pad * 2) / crop.width, (sheetHeight - pad * 2) / crop.height)
  const dw = Math.round(crop.width * scale)
  const dh = Math.round(crop.height * scale)
  return {
    source: crop,
    target: {
      x: Math.round((sheetWidth - dw) / 2),
      y: Math.round((sheetHeight - dh) / 2),
      width: dw,
      height: dh,
    },
    scale,
  }
}
