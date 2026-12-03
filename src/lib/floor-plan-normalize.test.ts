import { existsSync, readFileSync } from 'node:fs'
import sharp from 'sharp'
import { expect, it } from 'vitest'
import { normalizeFloorPlan } from './floor-plan-normalize'

it('保留外围墙体、右侧阳台和南侧四盏灯，也支持关闭裁边', async () => {
  const w = 1024
  const h = 724
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
    <rect width="100%" height="100%" fill="white"/>
    <g fill="none" stroke="#222" stroke-width="2">
      <path d="M120 40H710V562H120Z M120 540H710 M710 315H910V565H710"/>
      <path d="M130 180H701 M130 300H701 M130 420H701"/>
      ${[460, 495, 530, 565].map((x) => `<circle cx="${x}" cy="590" r="4"/>`).join('')}
    </g>
  </svg>`
  const png = await sharp(Buffer.from(svg)).png().toBuffer()
  const normalized = await normalizeFloorPlan(png)
  expect(normalized.cropped).toBe(true)
  expect(await sharp(normalized.png).metadata()).toMatchObject({ width: 2400, height: 1600 })
  expect(normalized).not.toHaveProperty('pixels')
  expect(normalized.crop.x + normalized.crop.width).toBeGreaterThan(910)
  expect(normalized.crop.y + normalized.crop.height).toBeGreaterThan(594)
  expect((await normalizeFloorPlan(png, { crop: false })).crop).toEqual({
    x: 0,
    y: 0,
    width: w,
    height: h,
  })
})

const samples = [
  '01_pure_1.png',
  '02_furniture_plan_1.png',
  '03_switch_cad_2.png',
  '04_light_cad_2.png',
]
const folder = new URL('../../.artifacts/floor-test-4types/', import.meta.url)
for (const sample of samples) {
  const file = new URL(sample, folder)
  it.skipIf(!existsSync(file))(
    `客户样图保留外围墨迹（${sample}）`,
    async () => {
      const input = readFileSync(file)
      const { crop } = await normalizeFloorPlan(input)
      const { data, info } = await sharp(input)
        .flatten()
        .removeAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true })
      let discardedInk = 0
      for (let y = 0; y < info.height; y++) {
        for (let x = 0; x < info.width; x++) {
          if (x >= crop.x && x < crop.x + crop.width && y >= crop.y && y < crop.y + crop.height)
            continue
          const i = (y * info.width + x) * info.channels
          if (Math.min(data[i], data[i + 1], data[i + 2]) < 245) discardedInk++
        }
      }
      expect(discardedInk).toBe(0)
      if (sample.startsWith('04')) {
        expect(crop.x + crop.width).toBeGreaterThan(900)
        expect(crop.y + crop.height).toBeGreaterThan(600)
      }
    },
    10_000,
  )
}
