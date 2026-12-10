import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

const origin = process.env.SMOKE_BASE
assert.ok(origin, 'Set SMOKE_BASE to the running app URL')
const output = process.env.SMOKE_OUT || (await mkdtemp(join(tmpdir(), 'construction-print-')))
await mkdir(output, { recursive: true })
const audit = fileURLToPath(new URL('./demo-construction-print.py', import.meta.url))
const browser = await chromium.launch({ channel: 'chrome' })

try {
  for (const eco of ['mijia', 'aqara']) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 1080 } })
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text())
    })
    page.on('response', (response) => {
      if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`)
    })
    try {
      const url = new URL(`/demo/print/proposal?eco=${eco}&template=construction`, origin).href
      const response = await page.goto(url)
      assert.equal(response?.status(), 200, eco)
      assert.equal(page.url(), url, eco)
      await page.evaluate(async () => {
        await document.fonts.ready
        await Promise.all(
          Array.from(document.images, (image) => {
            image.loading = 'eager'
            return image.decode()
          }),
        )
      })

      const standards = page.locator('[data-construction-standard]')
      await standards.first().scrollIntoViewIfNeeded()
      await page.screenshot({ path: join(output, `${eco}-construction-screen.png`) })
      const text = await standards.locator('h3, li, p').allTextContents()
      const prefix = join(output, `${eco}-construction`)
      await writeFile(`${prefix}.json`, JSON.stringify(text))
      await page.emulateMedia({ media: 'print' })
      assert.equal(await page.getByRole('button', { name: '直接打印' }).isVisible(), false, eco)
      const pages = await page.locator('[data-export-page]').count()
      await page.pdf({
        path: `${prefix}.pdf`,
        preferCSSPageSize: true,
        printBackground: true,
      })

      execFileSync('python3', [audit, prefix, String(pages)], { stdio: 'inherit' })
      assert.equal(await standards.count(), 5, eco)
      assert.equal(text.filter((line) => line.startsWith('避坑提示：')).length, 5, eco)
      assert.deepEqual(errors, [], eco)
      console.log(`${eco}: HTTP 200, 0 browser errors`)
    } finally {
      await page.close()
    }
  }
} finally {
  await browser.close()
}

console.log(`Evidence: ${output}`)
