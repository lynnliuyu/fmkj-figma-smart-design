import sharp from 'sharp'

export const STANDARDIZE_MIN_OUTPUT_LONG_EDGE = 2048
export const STANDARDIZE_MAX_OUTPUT_LONG_EDGE = 4096
export const WALL_ALIGN_VERSION = 2

const WORK_LONG_EDGE = 320
const MIN_SCALE = 0.65
const MAX_SCALE = 1.52
const MAX_ANISOTROPY = 1.38
const MAX_SHIFT_NORM = 0.45
const MIN_NCC_AFTER = 0.35
const MIN_NCC_GAIN = 0.035
const MIN_IOU_GAIN = 0.02

export type WallAlignTransform = {
  sx: number
  sy: number
  txNorm: number
  tyNorm: number
}

export type WallAlignMetrics = {
  nccBefore: number
  nccAfter: number
  iouBefore: number
  iouAfter: number
  origWallCount: number
  stdWallCount: number
  maskMode: 'thick' | 'medium'
}

export type WallAlignResult = {
  buffer: Buffer
  aligned: boolean
  transform: WallAlignTransform
  metrics: WallAlignMetrics
  reason: 'aligned' | 'already-aligned' | 'insufficient-walls' | 'no-safe-gain' | 'invalid-crop'
}

/**
 * 计算规范复刻图的输出像素尺寸：
 * - 长边至少 2048px（≥ 2K），保持原图纸精确宽高比（确保归一化点位坐标 rx/ry 零漂移）；
 * - 已有 ≥ 2K 的高清原图直接保留原分辨率，不超过 4096px 保护内存。
 */
export function computeStandardizeOutputDimensions(
  targetWidth: number,
  targetHeight: number,
  minLongEdge = STANDARDIZE_MIN_OUTPUT_LONG_EDGE,
): { width: number; height: number } {
  const safeW = Math.max(64, Math.round(targetWidth))
  const safeH = Math.max(64, Math.round(targetHeight))
  const longEdge = Math.max(safeW, safeH)
  if (longEdge >= minLongEdge && longEdge <= STANDARDIZE_MAX_OUTPUT_LONG_EDGE) {
    return { width: safeW, height: safeH }
  }
  const desiredLong = Math.min(STANDARDIZE_MAX_OUTPUT_LONG_EDGE, Math.max(minLongEdge, longEdge))
  const scale = desiredLong / longEdge
  return {
    width: Math.max(64, Math.round(safeW * scale)),
    height: Math.max(64, Math.round(safeH * scale)),
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function isTransformPlausible(sx: number, sy: number, txNorm: number, tyNorm: number): boolean {
  if (!Number.isFinite(sx) || !Number.isFinite(sy)) return false
  if (!Number.isFinite(txNorm) || !Number.isFinite(tyNorm)) return false
  if (sx < MIN_SCALE || sx > MAX_SCALE || sy < MIN_SCALE || sy > MAX_SCALE) return false
  if (Math.max(sx / sy, sy / sx) > MAX_ANISOTROPY) return false
  if (Math.abs(txNorm) > MAX_SHIFT_NORM || Math.abs(tyNorm) > MAX_SHIFT_NORM) return false
  return true
}

function isNearlyIdentity(t: WallAlignTransform): boolean {
  return (
    Math.abs(t.sx - 1) < 0.008 &&
    Math.abs(t.sy - 1) < 0.008 &&
    Math.abs(t.txNorm) < 0.005 &&
    Math.abs(t.tyNorm) < 0.005
  )
}

async function normalizeToAspectBuffer(
  input: Buffer,
  targetW: number,
  targetH: number,
): Promise<Buffer> {
  const flat = sharp(input, { failOn: 'none' }).rotate().flatten({ background: '#ffffff' })
  const meta = await flat.metadata()
  const srcW = meta.width ?? targetW
  const srcH = meta.height ?? targetH
  const targetRatio = targetW / targetH
  const srcRatio = srcW / Math.max(1, srcH)
  const fit: 'fill' | 'contain' = Math.abs(targetRatio - srcRatio) <= 0.025 ? 'fill' : 'contain'
  return flat
    .resize(targetW, targetH, { fit, background: '#ffffff', kernel: 'lanczos3' })
    .png({ compressionLevel: 9, adaptiveFiltering: true })
    .toBuffer()
}

async function toGrayscaleRaw(input: Buffer, w: number, h: number): Promise<Uint8Array> {
  const { data } = await sharp(input, { failOn: 'none' })
    .rotate()
    .flatten({ background: '#ffffff' })
    .resize(w, h, { fit: 'fill' })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
}

function extractWallMask(
  gray: Uint8Array,
  w: number,
  h: number,
  mode: 'thick' | 'medium',
): { mask: Uint8Array; count: number } {
  const bins = new Uint32Array(256)
  for (let i = 0; i < gray.length; i++) bins[gray[i]!]++
  let acc = 0
  let bg = 255
  const p85 = gray.length * 0.85
  for (let v = 0; v < 256; v++) {
    acc += bins[v]!
    if (acc >= p85) {
      bg = v
      break
    }
  }
  const thresh =
    mode === 'thick'
      ? clamp(Math.round(bg * 0.56), 96, 132)
      : clamp(Math.round(bg * 0.68), 115, 165)
  const minNeighbors = mode === 'thick' ? 6 : 4

  const raw = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) {
    if (gray[i]! <= thresh) raw[i] = 1
  }

  // 过滤 1px 细尺寸标注链、文字笔画与外框线，保留实心结构墙体
  const mask = new Uint8Array(w * h)
  let count = 0
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x
      if (!raw[idx]) continue
      let s = 0
      for (let dy = -1; dy <= 1; dy++) {
        const row = (y + dy) * w
        s += raw[row + x - 1]! + raw[row + x]! + raw[row + x + 1]!
      }
      if (s >= minNeighbors) {
        mask[idx] = 1
        count++
      }
    }
  }
  return { mask, count }
}

function boxBlur1D(src: Float32Array, n: number, radius: number): Float32Array {
  const dst = new Float32Array(n)
  const pre = new Float32Array(n + 1)
  for (let i = 0; i < n; i++) pre[i + 1] = pre[i]! + src[i]!
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - radius)
    const b = Math.min(n - 1, i + radius)
    dst[i] = (pre[b + 1]! - pre[a]!) / (b - a + 1)
  }
  return dst
}

function boxBlur2D(mask: Uint8Array, w: number, h: number, radius: number): Float32Array {
  const tmp = new Float32Array(w * h)
  const dst = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const off = y * w
    let sum = 0
    const end = Math.min(w - 1, radius)
    for (let x = 0; x <= end; x++) sum += mask[off + x]!
    for (let x = 0; x < w; x++) {
      const l = Math.max(0, x - radius)
      const r = Math.min(w - 1, x + radius)
      tmp[off + x] = sum / (r - l + 1)
      if (x + radius + 1 < w) sum += mask[off + x + radius + 1]!
      if (x - radius >= 0) sum -= mask[off + x - radius]!
    }
  }
  for (let x = 0; x < w; x++) {
    let sum = 0
    const end = Math.min(h - 1, radius)
    for (let y = 0; y <= end; y++) sum += tmp[y * w + x]!
    for (let y = 0; y < h; y++) {
      const t = Math.max(0, y - radius)
      const b = Math.min(h - 1, y + radius)
      dst[y * w + x] = sum / (b - t + 1)
      if (y + radius + 1 < h) sum += tmp[(y + radius + 1) * w + x]!
      if (y - radius >= 0) sum -= tmp[(y - radius) * w + x]!
    }
  }
  return dst
}

function softProjections(mask: Uint8Array, w: number, h: number) {
  const px = new Float32Array(w)
  const py = new Float32Array(h)
  for (let y = 0; y < h; y++) {
    const off = y * w
    for (let x = 0; x < w; x++) {
      if (mask[off + x]) {
        px[x]!++
        py[y]!++
      }
    }
  }
  return { px: boxBlur1D(px, w, 2), py: boxBlur1D(py, h, 2) }
}

function best1DTransform(
  origP: Float32Array,
  stdP: Float32Array,
  n: number,
): { s: number; t: number; score: number } {
  let origNorm = 0
  for (let i = 0; i < n; i++) origNorm += origP[i]! * origP[i]!
  const origDen = Math.sqrt(origNorm) || 1
  const tMin = Math.round(-n * MAX_SHIFT_NORM)
  const tMax = Math.round(n * MAX_SHIFT_NORM)
  let best = { score: -1, s: 1, t: 0 }

  for (let s = MIN_SCALE; s <= MAX_SCALE + 1e-6; s += 0.01) {
    for (let t = tMin; t <= tMax; t += 1) {
      let dot = 0
      let stdNorm = 0
      for (let ox = 0; ox < n; ox++) {
        const sx = (ox - t) / s
        if (sx < 0 || sx >= n - 1) continue
        const i0 = sx | 0
        const f = sx - i0
        const sv = stdP[i0]! * (1 - f) + stdP[i0 + 1]! * f
        dot += origP[ox]! * sv
        stdNorm += sv * sv
      }
      if (stdNorm < 1e-3) continue
      const score = dot / (origDen * Math.sqrt(stdNorm))
      if (score > best.score) best = { score, s, t }
    }
  }
  return best
}

function maskQuantileBbox(mask: Uint8Array, w: number, h: number) {
  const xs: number[] = []
  const ys: number[] = []
  for (let y = 0; y < h; y++) {
    const off = y * w
    for (let x = 0; x < w; x++) {
      if (mask[off + x]) {
        xs.push(x)
        ys.push(y)
      }
    }
  }
  if (xs.length < 10) return null
  xs.sort((a, b) => a - b)
  ys.sort((a, b) => a - b)
  const q = (arr: number[], p: number) => arr[clamp(Math.floor(arr.length * p), 0, arr.length - 1)]!
  return {
    minX: q(xs, 0.01),
    maxX: q(xs, 0.99),
    minY: q(ys, 0.01),
    maxY: q(ys, 0.99),
  }
}

function score2DNcc(
  origField: Float32Array,
  origNormSq: number,
  stdField: Float32Array,
  w: number,
  h: number,
  sx: number,
  sy: number,
  tx: number,
  ty: number,
): number {
  let dot = 0
  let stdNormSq = 0
  for (let y = 0; y < h; y++) {
    const syf = (y - ty) / sy
    if (syf < 0 || syf >= h - 1) continue
    const y0 = syf | 0
    const fy = syf - y0
    const oRow = y * w
    const sRow0 = y0 * w
    const sRow1 = sRow0 + w
    for (let x = 0; x < w; x++) {
      const sxf = (x - tx) / sx
      if (sxf < 0 || sxf >= w - 1) continue
      const x0 = sxf | 0
      const fx = sxf - x0
      const v0 = stdField[sRow0 + x0]! * (1 - fx) + stdField[sRow0 + x0 + 1]! * fx
      const v1 = stdField[sRow1 + x0]! * (1 - fx) + stdField[sRow1 + x0 + 1]! * fx
      const sv = v0 * (1 - fy) + v1 * fy
      if (sv > 0) {
        dot += origField[oRow + x]! * sv
        stdNormSq += sv * sv
      }
    }
  }
  if (origNormSq < 1e-6 || stdNormSq < 1e-6) return 0
  return dot / (Math.sqrt(origNormSq) * Math.sqrt(stdNormSq))
}

function computeHardIoU(
  origMask: Uint8Array,
  stdMask: Uint8Array,
  w: number,
  h: number,
  sx: number,
  sy: number,
  tx: number,
  ty: number,
): number {
  let inter = 0
  let uni = 0
  for (let y = 0; y < h; y++) {
    const syf = (y - ty) / sy
    const syi = Math.round(syf)
    const oRow = y * w
    for (let x = 0; x < w; x++) {
      const sxf = (x - tx) / sx
      const sxi = Math.round(sxf)
      const o = origMask[oRow + x]!
      const s = sxi >= 0 && sxi < w && syi >= 0 && syi < h ? stdMask[syi * w + sxi]! : 0
      if (o && s) inter++
      if (o || s) uni++
    }
  }
  return uni > 0 ? inter / uni : 0
}

/**
 * 将已按目标宽高比规范化后的标准图按仿射参数 `(sx, sy, txNorm, tyNorm)` 重采样到 `targetW × targetH` 纯白画布上。
 * 输出无损高压缩 PNG，保证实墙锐利清晰。
 */
export async function applyWallAlignTransform(
  normalizedStdPng: Buffer,
  targetW: number,
  targetH: number,
  transform: WallAlignTransform,
): Promise<Buffer | null> {
  const scaledW = Math.max(16, Math.round(targetW * transform.sx))
  const scaledH = Math.max(16, Math.round(targetH * transform.sy))
  const tx = Math.round(transform.txNorm * targetW)
  const ty = Math.round(transform.tyNorm * targetH)

  const srcLeft = Math.max(0, -tx)
  const srcTop = Math.max(0, -ty)
  const dstLeft = Math.max(0, tx)
  const dstTop = Math.max(0, ty)
  const copyW = Math.min(scaledW - srcLeft, targetW - dstLeft)
  const copyH = Math.min(scaledH - srcTop, targetH - dstTop)
  if (copyW < 16 || copyH < 16) return null

  const scaled = await sharp(normalizedStdPng, { failOn: 'none' })
    .resize(scaledW, scaledH, { fit: 'fill', kernel: 'lanczos3' })
    .toBuffer()
  const patch = await sharp(scaled)
    .extract({ left: srcLeft, top: srcTop, width: copyW, height: copyH })
    .toBuffer()

  return sharp({
    create: { width: targetW, height: targetH, channels: 3, background: '#ffffff' },
  })
    .composite([{ input: patch, left: dstLeft, top: dstTop }])
    .png({ compressionLevel: 9, adaptiveFiltering: true })
    .toBuffer()
}

/**
 * 通用内容驱动的「标准复刻图 → 原图」实墙轮廓 1:1 像素配准：
 * 1. 自动过滤细尺寸标注线/文字/边框，提取双方实心结构墙体掩码；
 * 2. 1D 水平/垂直投影解耦全局搜索初值 + 墙体 bbox 兜底候选；
 * 3. 2D 软化墙体场多尺度坐标上升精配准 `(sx, sy, tx, ty)`；
 * 4. 严格安全门禁：仅当配准后 NCC 与 IoU 显著优于恒等变换且变换幅度合理时才应用，否则安全回退原规范图。
 */
export async function registerStandardizedToOriginal(
  standardized: Buffer,
  original: Buffer,
  targetWidth: number,
  targetHeight: number,
): Promise<WallAlignResult> {
  const safeW = Math.max(64, Math.round(targetWidth))
  const safeH = Math.max(64, Math.round(targetHeight))
  const normalizedStd = await normalizeToAspectBuffer(standardized, safeW, safeH)

  const scaleToWork = WORK_LONG_EDGE / Math.max(safeW, safeH)
  const gw = Math.max(48, Math.round(safeW * scaleToWork))
  const gh = Math.max(48, Math.round(safeH * scaleToWork))

  const [origGray, stdGray] = await Promise.all([
    toGrayscaleRaw(original, gw, gh),
    toGrayscaleRaw(normalizedStd, gw, gh),
  ])

  let maskMode: 'thick' | 'medium' = 'thick'
  let om = extractWallMask(origGray, gw, gh, 'thick')
  let sm = extractWallMask(stdGray, gw, gh, 'thick')
  const thickMinCount = Math.max(40, Math.round(gw * gh * 0.0035))
  if (om.count < thickMinCount || sm.count < thickMinCount) {
    maskMode = 'medium'
    om = extractWallMask(origGray, gw, gh, 'medium')
    sm = extractWallMask(stdGray, gw, gh, 'medium')
  }

  const identity: WallAlignTransform = { sx: 1, sy: 1, txNorm: 0, tyNorm: 0 }
  const hardMinCount = Math.max(25, Math.round(gw * gh * 0.002))
  if (om.count < hardMinCount || sm.count < hardMinCount) {
    return {
      buffer: normalizedStd,
      aligned: false,
      transform: identity,
      metrics: {
        nccBefore: 0,
        nccAfter: 0,
        iouBefore: 0,
        iouAfter: 0,
        origWallCount: om.count,
        stdWallCount: sm.count,
        maskMode,
      },
      reason: 'insufficient-walls',
    }
  }

  const origField = boxBlur2D(om.mask, gw, gh, 2)
  const stdField = boxBlur2D(sm.mask, gw, gh, 2)
  let origNormSq = 0
  for (let i = 0; i < origField.length; i++) origNormSq += origField[i]! * origField[i]!

  const nccBefore = score2DNcc(origField, origNormSq, stdField, gw, gh, 1, 1, 0, 0)
  const iouBefore = computeHardIoU(om.mask, sm.mask, gw, gh, 1, 1, 0, 0)

  const candidates: Array<{ sx: number; sy: number; tx: number; ty: number }> = [
    { sx: 1, sy: 1, tx: 0, ty: 0 },
  ]

  // 候选 1：1D 水平/垂直墙体投影解耦全局匹配
  const op = softProjections(om.mask, gw, gh)
  const sp = softProjections(sm.mask, gw, gh)
  const bx = best1DTransform(op.px, sp.px, gw)
  const by = best1DTransform(op.py, sp.py, gh)
  if (isTransformPlausible(bx.s, by.s, bx.t / gw, by.t / gh)) {
    candidates.push({ sx: bx.s, sy: by.s, tx: bx.t, ty: by.t })
  }

  // 候选 2：墙体主包围盒匹配（应对极简对称图形投影退化）
  const oBox = maskQuantileBbox(om.mask, gw, gh)
  const sBox = maskQuantileBbox(sm.mask, gw, gh)
  if (oBox && sBox) {
    const sw = Math.max(1, sBox.maxX - sBox.minX)
    const sh = Math.max(1, sBox.maxY - sBox.minY)
    const bsx = (oBox.maxX - oBox.minX) / sw
    const bsy = (oBox.maxY - oBox.minY) / sh
    const btx = oBox.minX - sBox.minX * bsx
    const bty = oBox.minY - sBox.minY * bsy
    if (isTransformPlausible(bsx, bsy, btx / gw, bty / gh)) {
      candidates.push({ sx: bsx, sy: bsy, tx: btx, ty: bty })
    }
  }

  let cur = candidates[0]!
  let curScore = nccBefore
  for (const cand of candidates) {
    const sc = score2DNcc(
      origField,
      origNormSq,
      stdField,
      gw,
      gh,
      cand.sx,
      cand.sy,
      cand.tx,
      cand.ty,
    )
    if (sc > curScore) {
      cur = cand
      curScore = sc
    }
  }

  // 2D 联合多尺度坐标上升精配准
  const stages: Array<[number, number]> = [
    [0.02, 4],
    [0.008, 2],
    [0.002, 0.5],
  ]
  for (const [ds, dt] of stages) {
    let improved = true
    let guard = 0
    while (improved && guard < 40) {
      improved = false
      guard++
      const steps: Array<['sx' | 'sy' | 'tx' | 'ty', number]> = [
        ['sx', ds],
        ['sy', ds],
        ['tx', dt],
        ['ty', dt],
      ]
      for (const [key, delta] of steps) {
        for (const dir of [-1, 1] as const) {
          const next = { ...cur, [key]: cur[key] + dir * delta }
          if (!isTransformPlausible(next.sx, next.sy, next.tx / gw, next.ty / gh)) continue
          const sc = score2DNcc(
            origField,
            origNormSq,
            stdField,
            gw,
            gh,
            next.sx,
            next.sy,
            next.tx,
            next.ty,
          )
          if (sc > curScore + 1e-5) {
            cur = next
            curScore = sc
            improved = true
          }
        }
      }
    }
  }

  const iouAfter = computeHardIoU(om.mask, sm.mask, gw, gh, cur.sx, cur.sy, cur.tx, cur.ty)
  const transform: WallAlignTransform = {
    sx: Math.round(cur.sx * 10000) / 10000,
    sy: Math.round(cur.sy * 10000) / 10000,
    txNorm: Math.round((cur.tx / gw) * 10000) / 10000,
    tyNorm: Math.round((cur.ty / gh) * 10000) / 10000,
  }
  const metrics: WallAlignMetrics = {
    nccBefore: Math.round(nccBefore * 10000) / 10000,
    nccAfter: Math.round(curScore * 10000) / 10000,
    iouBefore: Math.round(iouBefore * 10000) / 10000,
    iouAfter: Math.round(iouAfter * 10000) / 10000,
    origWallCount: om.count,
    stdWallCount: sm.count,
    maskMode,
  }

  if (isNearlyIdentity(transform)) {
    return {
      buffer: normalizedStd,
      aligned: false,
      transform: identity,
      metrics: { ...metrics, nccAfter: metrics.nccBefore, iouAfter: metrics.iouBefore },
      reason: 'already-aligned',
    }
  }

  if (
    curScore < MIN_NCC_AFTER ||
    curScore < nccBefore + MIN_NCC_GAIN ||
    iouAfter < iouBefore + MIN_IOU_GAIN
  ) {
    return {
      buffer: normalizedStd,
      aligned: false,
      transform: identity,
      metrics,
      reason: 'no-safe-gain',
    }
  }

  const warped = await applyWallAlignTransform(normalizedStd, safeW, safeH, transform)
  if (!warped) {
    return {
      buffer: normalizedStd,
      aligned: false,
      transform: identity,
      metrics,
      reason: 'invalid-crop',
    }
  }

  return {
    buffer: warped,
    aligned: true,
    transform,
    metrics,
    reason: 'aligned',
  }
}
