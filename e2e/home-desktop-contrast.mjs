import assert from 'node:assert/strict'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chromium } from 'playwright'
import sharp from 'sharp'

const origin = process.env.SMOKE_BASE
assert.ok(origin, 'Set SMOKE_BASE to the running app URL')
const output = process.env.SMOKE_OUT || (await mkdtemp(join(tmpdir(), 'home-contrast-')))
await mkdir(output, { recursive: true })
const root = '[data-slot="apple-home-studio"]'
const card = '[data-slot="automation-player-card"]'
const viewport = { width: 1440, height: 900 }
const minimumRatio = 4.5
const reports = {}

function luminance(color) {
  const [red, green, blue] = color.map((channel) => {
    const srgb = channel / 255
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

async function measure(page, name) {
  await page.evaluate(() => document.fonts.ready)
  const text = await page.locator(root).evaluate((stage) => {
    const walker = document.createTreeWalker(stage, NodeFilter.SHOW_TEXT)
    const ink = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
    const lines = []
    while (walker.nextNode()) {
      const node = walker.currentNode
      const label = node.textContent.trim()
      const element = node.parentElement
      if (
        !label ||
        element.closest('script, style, noscript') ||
        !element.checkVisibility({ opacityProperty: true, visibilityProperty: true })
      ) {
        continue
      }
      const style = getComputedStyle(element)
      const size = parseFloat(style.fontSize)
      if (size >= 24 || (size >= 18.6667 && Number(style.fontWeight) >= 700)) continue
      ink.clearRect(0, 0, 1, 1)
      ink.fillStyle = style.webkitTextFillColor
      ink.fillRect(0, 0, 1, 1)
      const [red, green, blue, alpha] = ink.getImageData(0, 0, 1, 1).data
      let opacity = alpha / 255
      const clip = { top: 0, left: 0, bottom: innerHeight, right: innerWidth }
      for (let ancestor = element; ancestor; ancestor = ancestor.parentElement) {
        const ancestorStyle = getComputedStyle(ancestor)
        opacity *= Number(ancestorStyle.opacity)
        const box = ancestor.getBoundingClientRect()
        if (ancestorStyle.overflowX !== 'visible') {
          clip.left = Math.max(clip.left, box.left)
          clip.right = Math.min(clip.right, box.right)
        }
        if (ancestorStyle.overflowY !== 'visible') {
          clip.top = Math.max(clip.top, box.top)
          clip.bottom = Math.min(clip.bottom, box.bottom)
        }
      }
      if (!opacity) continue
      const range = document.createRange()
      range.selectNodeContents(node)
      for (const box of range.getClientRects()) {
        const left = Math.max(box.left, clip.left)
        const right = Math.min(box.right, clip.right)
        const top = Math.max(box.top, clip.top)
        const bottom = Math.min(box.bottom, clip.bottom)
        if (right - left < 2 || bottom - top < 2) continue
        lines.push({ label, color: [red, green, blue], opacity, left, right, top, bottom })
      }
    }
    return lines
  })

  await page.screenshot({ path: join(output, `${name}.png`) })
  const hideText = await page.addStyleTag({
    content: `${root} * { -webkit-text-fill-color: transparent !important; text-shadow: none !important; }`,
  })
  const { data, info } = await sharp(await page.screenshot())
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  await hideText.evaluate((style) => style.remove())

  const ratios = text.map(({ label, color, opacity, left, right, top, bottom }) => {
    const samples = [0.2, 0.5, 0.8].flatMap((x) =>
      [0.35, 0.6].map((y) => {
        const column = Math.floor(left + (right - left) * x)
        const row = Math.floor(top + (bottom - top) * y)
        const offset = (row * info.width + column) * info.channels
        const background = [...data.subarray(offset, offset + 3)]
        const foreground = background.map(
          (channel, index) => channel + (color[index] - channel) * opacity,
        )
        const darker = Math.min(luminance(foreground), luminance(background))
        const lighter = Math.max(luminance(foreground), luminance(background))
        return { ratio: (lighter + 0.05) / (darker + 0.05), foreground, background }
      }),
    )
    return {
      label,
      ...samples.reduce((worst, sample) => (sample.ratio < worst.ratio ? sample : worst)),
    }
  })
  ratios.sort((left, right) => left.ratio - right.ratio)
  assert.ok(ratios.length, `${name}: no visible normal text measured`)
  reports[name] = ratios
  console.log(`${name}: ${ratios.length} text runs, minimum ${ratios[0].ratio.toFixed(3)}:1`)
}

const browser = await chromium.launch({ args: ['--enable-webgl', '--enable-unsafe-swiftshader'] })
try {
  for (const theme of ['night', 'day']) {
    const page = await browser.newPage({ viewport, deviceScaleFactor: 1 })
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (entry) => {
      if (entry.type() === 'error') errors.push(entry.text())
    })
    try {
      const response = await page.goto(origin, { waitUntil: 'domcontentloaded' })
      assert.equal(response?.status(), 200)
      await page.locator(`${root}[data-loading-done="true"]`).waitFor({ timeout: 30_000 })
      if (theme === 'day') await page.getByRole('button', { name: '日间', exact: true }).click()
      await page.locator(`${root}[data-dark-stage="${theme === 'night'}"]`).waitFor()
      await page.mouse.move(720, 450)
      await page.locator('[data-slot="spatial-action-toast"]').waitFor({ state: 'hidden' })
      await measure(page, `${theme}-opening`)
      await page.locator('[data-script-btn="script-welcome-home"]').click()
      await page.locator(`${card}[data-playback-status="done"]`).waitFor({ timeout: 30_000 })
      await page.mouse.move(720, 450)
      await measure(page, `${theme}-collapsed`)
      await page.locator('[data-action="toggle-automation-details"]').click()
      await page.locator(`${card}[data-expanded="true"]`).waitFor()
      await page.mouse.move(720, 450)
      await measure(page, `${theme}-expanded`)

      const pausedAt = new Date(Date.now() + 2000)
      await page.clock.install()
      await page.clock.pauseAt(pausedAt)
      await page.locator('[data-action="replay-automation"]').dispatchEvent('click')
      await page.locator(`${card}[data-playback-status="running"][data-expanded="true"]`).waitFor()
      await measure(page, `${theme}-running-expanded`)
      assert.deepEqual(errors, [], `${theme}: browser errors`)
    } finally {
      await page.close()
    }
  }
} finally {
  await browser.close()
}

await writeFile(join(output, 'desktop-contrast.json'), `${JSON.stringify(reports, null, 2)}\n`)
for (const [name, ratios] of Object.entries(reports)) {
  const failures = ratios.filter(({ ratio }) => ratio < minimumRatio)
  assert.deepEqual(failures, [], `${name}: visible normal text below ${minimumRatio}:1`)
}
