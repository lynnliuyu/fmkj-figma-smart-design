import { existsSync, readFileSync } from 'node:fs'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'

import {
  computeStandardizeOutputDimensions,
  registerStandardizedToOriginal,
} from '@/lib/floorplan-align'

const REAL_ORIG = '/tmp/eevee_orig_check.webp'
const REAL_STD = '/tmp/eevee_std_check.webp'
const hasRealSamples = existsSync(REAL_ORIG) && existsSync(REAL_STD)

/** 生成带实心承重墙与细尺寸标注线的合成户型图，供 CI 零外部依赖验证配准算法。 */
async function makeSyntheticPlan(opts: {
  w: number
  h: number
  sx?: number
  sy?: number
  txNorm?: number
  tyNorm?: number
  withDimensionLines?: boolean
}): Promise<Buffer> {
  const { w, h, sx = 1, sy = 1, txNorm = 0, tyNorm = 0, withDimensionLines = false } = opts
  const mapX = (nx: number) => Math.round((nx * sx + txNorm) * w)
  const mapY = (ny: number) => Math.round((ny * sy + tyNorm) * h)
  const rect = (x0: number, y0: number, x1: number, y1: number, fill = '#30343a') =>
    `<rect x="${mapX(x0)}" y="${mapY(y0)}" width="${Math.max(2, mapX(x1) - mapX(x0))}" height="${Math.max(2, mapY(y1) - mapY(y0))}" fill="${fill}"/>`

  // 不对称多房间户型轮廓（消除旋转/镜像歧义）
  const walls = [
    rect(0.12, 0.14, 0.62, 0.18), // 上外墙左段
    rect(0.58, 0.14, 0.62, 0.34), // 右上凹口竖墙
    rect(0.58, 0.3, 0.88, 0.34), // 右上横墙
    rect(0.84, 0.3, 0.88, 0.86), // 右外墙
    rect(0.12, 0.82, 0.88, 0.86), // 下外墙
    rect(0.12, 0.14, 0.16, 0.86), // 左外墙
    rect(0.36, 0.14, 0.39, 0.56), // 客厅左隔墙
    rect(0.12, 0.52, 0.44, 0.55), // 主卧上隔墙
    rect(0.56, 0.55, 0.88, 0.58), // 次卧横隔墙
    rect(0.64, 0.55, 0.67, 0.86), // 卫生间竖隔墙
  ].join('')

  // 细外圈尺寸标注线（用于验证算法不被 1px 标注干扰）
  const dims = withDimensionLines
    ? `<g stroke="#111" stroke-width="1.5" fill="none">
        <line x1="${Math.round(w * 0.05)}" y1="${Math.round(h * 0.06)}" x2="${Math.round(w * 0.95)}" y2="${Math.round(h * 0.06)}"/>
        <line x1="${Math.round(w * 0.05)}" y1="${Math.round(h * 0.94)}" x2="${Math.round(w * 0.95)}" y2="${Math.round(h * 0.94)}"/>
        <line x1="${Math.round(w * 0.05)}" y1="${Math.round(h * 0.06)}" x2="${Math.round(w * 0.05)}" y2="${Math.round(h * 0.94)}"/>
        <line x1="${Math.round(w * 0.95)}" y1="${Math.round(h * 0.06)}" x2="${Math.round(w * 0.95)}" y2="${Math.round(h * 0.94)}"/>
      </g>`
    : ''

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#ffffff"/>${walls}${dims}</svg>`
  return sharp(Buffer.from(svg)).png().toBuffer()
}

async function makeBlankWhite(w: number, h: number): Promise<Buffer> {
  return sharp({
    create: { width: w, height: h, channels: 3, background: '#ffffff' },
  })
    .png()
    .toBuffer()
}

describe('floorplan-align 实墙 1:1 像素配准与 2K 输出尺寸', () => {
  it('computeStandardizeOutputDimensions 等比放大至 ≥ 2K 且不超上限', () => {
    expect(computeStandardizeOutputDimensions(1280, 1308)).toEqual({ width: 2004, height: 2048 })
    expect(computeStandardizeOutputDimensions(2400, 1600)).toEqual({ width: 2400, height: 1600 })
    expect(computeStandardizeOutputDimensions(6000, 4000)).toEqual({ width: 4096, height: 2731 })
  })

  it('合成缩窄偏移标准图（含原图外圈细尺寸线）可精确恢复 (sx, sy, txNorm, tyNorm)', async () => {
    const orig = await makeSyntheticPlan({ w: 800, h: 800, withDimensionLines: true })
    // 模拟 AI 去掉外圈标注后将户型水平缩窄到 ~0.80x、垂直缩到 ~0.92x 并上移右偏
    const std = await makeSyntheticPlan({
      w: 800,
      h: 800,
      sx: 0.8,
      sy: 0.92,
      txNorm: 0.1,
      tyNorm: -0.04,
    })

    const res = await registerStandardizedToOriginal(std, orig, 800, 800)
    expect(res.aligned).toBe(true)
    expect(res.reason).toBe('aligned')
    // 期望恢复逆变换：sx ≈ 1/0.8 = 1.25, sy ≈ 1/0.92 = 1.087, tx ≈ -0.1*1.25 = -0.125, ty ≈ +0.04*1.087 = +0.0435
    expect(res.transform.sx).toBeCloseTo(1.25, 1)
    expect(res.transform.sy).toBeCloseTo(1.087, 1)
    expect(res.transform.txNorm).toBeCloseTo(-0.125, 1)
    expect(res.transform.tyNorm).toBeCloseTo(0.0435, 1)
    expect(res.metrics.nccAfter).toBeGreaterThan(0.85)
    expect(res.metrics.iouAfter).toBeGreaterThan(0.75)
    expect(res.metrics.iouAfter).toBeGreaterThan(res.metrics.iouBefore * 3)
  })

  it('已对齐图纸不触发无意义重采样', async () => {
    const orig = await makeSyntheticPlan({ w: 600, h: 600, withDimensionLines: true })
    const std = await makeSyntheticPlan({ w: 600, h: 600 })
    const res = await registerStandardizedToOriginal(std, orig, 600, 600)
    expect(res.aligned).toBe(false)
    expect(res.reason).toBe('already-aligned')
  })

  it('纯白空图安全回退且不破坏输出尺寸', async () => {
    const orig = await makeBlankWhite(400, 400)
    const std = await makeSyntheticPlan({ w: 400, h: 400 })
    const res = await registerStandardizedToOriginal(std, orig, 400, 400)
    expect(res.aligned).toBe(false)
    expect(res.reason).toBe('insufficient-walls')
    expect(await sharp(res.buffer).metadata()).toMatchObject({ width: 400, height: 400 })
  })

  it.skipIf(!hasRealSamples)(
    '实测真实错位样本（1280×1308）：自动输出 2004×2048 无损 PNG 且墙体重合度大幅跃升',
    async () => {
      const orig = readFileSync(REAL_ORIG)
      const std = readFileSync(REAL_STD)
      const dims = computeStandardizeOutputDimensions(1280, 1308)
      const res = await registerStandardizedToOriginal(std, orig, dims.width, dims.height)
      expect(res.aligned).toBe(true)
      expect(res.metrics.nccAfter).toBeGreaterThan(0.78)
      expect(res.metrics.iouAfter).toBeGreaterThan(0.45)
      expect(res.metrics.iouAfter).toBeGreaterThan(res.metrics.iouBefore * 10)
      expect(await sharp(res.buffer).metadata()).toMatchObject({
        width: 2004,
        height: 2048,
        format: 'png',
      })
    },
  )
})
