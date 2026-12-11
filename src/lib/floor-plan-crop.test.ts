import { describe, expect, it } from 'vitest'

import {
  detectPlanBounds,
  fitIntoSheet,
  normalizeQuarterTurns,
  rotatedDimensions,
  rotatePixels,
  stepQuarterTurns,
  type Pixels,
} from './floor-plan-crop'
import { SHEET } from './sheet-spec'

function makePixels(width: number, height: number, fill = 255): Pixels {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = fill
    data[i * 4 + 1] = fill
    data[i * 4 + 2] = fill
    data[i * 4 + 3] = 255
  }
  return { data, width, height, channels: 4 }
}

function setPixel(img: Pixels, x: number, y: number, r: number, g: number, b: number) {
  const idx = (y * img.width + x) * 4
  ;(img.data as Uint8ClampedArray)[idx] = r
  ;(img.data as Uint8ClampedArray)[idx + 1] = g
  ;(img.data as Uint8ClampedArray)[idx + 2] = b
  ;(img.data as Uint8ClampedArray)[idx + 3] = 255
}

function getRgb(img: Pixels, x: number, y: number) {
  const idx = (y * img.width + x) * 4
  return [img.data[idx], img.data[idx + 1], img.data[idx + 2]]
}

describe('floor-plan-crop 90° 旋转与裁切适配', () => {
  it('顺时针 / 逆时针 90° 步进正确环绕并互换宽高', () => {
    expect(normalizeQuarterTurns(-1)).toBe(3)
    expect(normalizeQuarterTurns(5)).toBe(1)
    expect(stepQuarterTurns(0, -1)).toBe(3)
    expect(stepQuarterTurns(3, 1)).toBe(0)
    expect(stepQuarterTurns(1, 1)).toBe(2)

    expect(rotatedDimensions(1200, 800, 0)).toEqual({ width: 1200, height: 800 })
    expect(rotatedDimensions(1200, 800, 1)).toEqual({ width: 800, height: 1200 })
    expect(rotatedDimensions(1200, 800, 2)).toEqual({ width: 1200, height: 800 })
    expect(rotatedDimensions(1200, 800, 3)).toEqual({ width: 800, height: 1200 })
  })

  it('rotatePixels 精确搬运像素且旋转 4 次后完全还原', () => {
    // 3x2 非对称画布，标记左上角红点 (0,0) 与右下角蓝点 (2,1)
    const src = makePixels(3, 2, 255)
    setPixel(src, 0, 0, 255, 0, 0)
    setPixel(src, 2, 1, 0, 0, 255)

    // 顺时针 90° -> 2x3：(0,0) -> (1,0)，(2,1) -> (0,2)
    const cw90 = rotatePixels(src, 1)
    expect({ width: cw90.width, height: cw90.height }).toEqual({ width: 2, height: 3 })
    expect(getRgb(cw90, 1, 0)).toEqual([255, 0, 0])
    expect(getRgb(cw90, 0, 2)).toEqual([0, 0, 255])

    // 逆时针 90°（3 次顺时针）-> 2x3：(0,0) -> (0,2)，(2,1) -> (1,0)
    const ccw90 = rotatePixels(src, 3)
    expect({ width: ccw90.width, height: ccw90.height }).toEqual({ width: 2, height: 3 })
    expect(getRgb(ccw90, 0, 2)).toEqual([255, 0, 0])
    expect(getRgb(ccw90, 1, 0)).toEqual([0, 0, 255])

    // 顺时针 90° 再逆时针 90° 回到原图
    const back = rotatePixels(cw90, 3)
    expect({ width: back.width, height: back.height }).toEqual({ width: 3, height: 2 })
    expect(Array.from(back.data)).toEqual(Array.from(src.data))
  })

  it('竖拍歪图旋转 90° 后自动重算裁切框并更充分适配 3:2 标准图纸', () => {
    // 模拟小红书/手机竖拍户型图：画布 400x600，内部有一套 200x420 的竖向户型墨迹框
    const vertical = makePixels(400, 600, 255)
    for (let y = 90; y < 510; y++) {
      for (let x = 100; x < 300; x++) {
        const isBorder = x < 108 || x >= 292 || y < 98 || y >= 502
        if (isBorder) setPixel(vertical, x, y, 25, 25, 25)
      }
    }
    const beforeCrop = detectPlanBounds(vertical)
    expect(beforeCrop.height).toBeGreaterThan(beforeCrop.width)

    // 向左转 90° 摆正成横版 600x400
    const upright = rotatePixels(vertical, 3)
    expect({ width: upright.width, height: upright.height }).toEqual({ width: 600, height: 400 })
    const afterCrop = detectPlanBounds(upright)
    expect(afterCrop.width).toBeGreaterThan(afterCrop.height)

    // 放入 3:2 标准图纸后，摆正图的有效画面宽度显著大于未旋转竖图
    const fitBefore = fitIntoSheet(beforeCrop, SHEET.pixelWidth, SHEET.pixelHeight, SHEET.padding)
    const fitAfter = fitIntoSheet(afterCrop, SHEET.pixelWidth, SHEET.pixelHeight, SHEET.padding)
    expect(fitAfter.target.width).toBeGreaterThan(fitBefore.target.width)
    expect(fitAfter.scale).toBeGreaterThan(fitBefore.scale)
  })
})
