import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright'

const { SMOKE_BASE, SMOKE_PROJECT_ID, QA_DISPOSABLE_DB } = process.env
const out = process.argv[2]
assert.equal(QA_DISPOSABLE_DB, '1', 'Use a dedicated standalone and disposable database')
assert.equal(new URL(SMOKE_BASE).hostname, '127.0.0.1')
assert.match(SMOKE_PROJECT_ID, /^[a-f0-9-]{36}$/)
assert.ok(out, 'Pass an evidence directory')
await mkdir(out, { recursive: true })

const browser = await chromium.launch()
const page = await browser.newPage({
  viewport: { width: 1512, height: 930 },
  acceptDownloads: true,
})
const errors = []
page.on('pageerror', (error) => errors.push(error.message))
page.on('console', (message) => {
  if (message.type() === 'error') errors.push(message.text())
})
const editorUrl = `${SMOKE_BASE}/projects/${SMOKE_PROJECT_ID}/point-map`
const saveUrl = `${editorUrl}/data`
const coverage = page.locator('[data-device-coverage]')
const radius = page.getByRole('spinbutton', { name: '覆盖半径（米）' })
const angle = page.getByRole('spinbutton', { name: '感应角度（度）' })
const board = page.getByRole('application', { name: '画板' })
const display = page.getByRole('button', { name: /^显示设置/ })
const ap = { id: 'fixture-ap', type: 'ceiling-ap', x: 440, y: 350, code: 'N1' }
const sensor = { id: 'fixture-sensor', type: 'motion-sensor', x: 565, y: 265, code: 'S1' }
const camera = { id: 'fixture-camera', type: 'camera', x: 720, y: 525, code: 'S2' }
const wallSwitch = { id: 'fixture-switch', type: 'switch-1', x: 410, y: 140, code: 'K1' }
const light = { id: 'fixture-light', type: 'downlight', x: 530, y: 170, code: 'L1' }
const waitSaved = () => page.waitForResponse((res) => res.url() === saveUrl && res.ok())
const thenSaved = async (action) => {
  const [response] = await Promise.all([waitSaved(), action()])
  assert.equal((await response.json()).ok, true)
  return response.request().postDataJSON().elements
}
const pathFor = (point) => page.locator(`[data-device-coverage="${point.id}"]`)
const untilValue = (input, value) =>
  input.evaluate((node, expected) => {
    if (Number(node.value) === expected) return
    throw new Error(`Expected ${expected}, saw ${node.value}`)
  }, value)
const snap = (name) => page.screenshot({ path: join(out, `${name}.png`), fullPage: true })
const screen = ({ x, y }) =>
  board
    .locator('svg > g[transform]')
    .first()
    .evaluate(
      (g, p) => {
        const pos = new DOMPoint(p.x, p.y).matrixTransform(g.getScreenCTM())
        return { x: pos.x, y: pos.y }
      },
      { x, y },
    )
const clickScene = async (p) => {
  const pos = await screen(p)
  await page.mouse.click(pos.x, pos.y)
}
const typeValue = async (input, value) => {
  await input.fill(String(value))
  await input.press('Enter')
}
const mode = async (name) => {
  await display.click()
  const option = page
    .getByRole('radiogroup', { name: '设备覆盖与感应范围' })
    .getByText(name, { exact: true })
  await option.click()
  await page.keyboard.press('Escape')
}
const savedPoint = (elements, point) => elements.find(({ id }) => id === point.id)
const handle = (kind) => board.locator(`[data-coverage-handle="${kind}"]`)

async function drag(point, target, to, verifyPreview = true) {
  const bb = await target.boundingBox()
  assert.ok(bb, 'Drag handle is in the viewport')
  const start = { x: bb.x + bb.width / 2, y: bb.y + bb.height / 2 }
  const center = await screen(point)
  const before = await pathFor(point).getAttribute('d')
  const end = to(start, center)
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(end.x, end.y, { steps: 7 })
  if (verifyPreview) {
    await page.waitForFunction(
      ({ id, before }) =>
        document.querySelector(`[data-device-coverage="${id}"]`)?.getAttribute('d') !== before,
      { id: point.id, before },
    )
  }
  await page.mouse.up()
}
const alongRadius = (factor) => (p, c) => ({
  x: c.x + factor * (p.x - c.x),
  y: c.y + factor * (p.y - c.y),
})
const aroundCenter = (rad) => (p, c) => ({
  x: c.x + Math.cos(rad) * (p.x - c.x) - Math.sin(rad) * (p.y - c.y),
  y: c.y + Math.sin(rad) * (p.x - c.x) + Math.cos(rad) * (p.y - c.y),
})

try {
  await page.goto(`${SMOKE_BASE}/login`)
  const tab = page
    .locator('button.astryx-tab')
    .filter({ hasText: /邮箱/ })
    .first()
  if (await tab.count()) await tab.click()
  await page.locator('#email').fill(process.env.SMOKE_EMAIL ?? 'demo@fmkj.local')
  await page.locator('#password').fill(process.env.SMOKE_PASS ?? 'demo12345')
  await page.locator('button[type=submit]').click()
  await page.waitForURL((url) => url.pathname !== '/login')

  const fixtures = [ap, sensor, camera, wallSwitch, light].map((p) => ({
    id: p.id,
    type: 'image',
    x: p.x - 13,
    y: p.y - 13,
    width: 26,
    height: 26,
    fileId: `mk2-${p.type}`,
    customData: { deviceType: p.type, pointCode: p.code },
  }))
  const sheet = {
    id: 'fixture-sheet',
    type: 'image',
    x: 0,
    y: 0,
    width: 1200,
    height: 800,
    fileId: 'fixture-bg',
    locked: true,
    customData: { kind: 'sheet', sheetId: 'fixture-sheet', name: '范围验收图纸' },
  }
  const current = await page.request.get(saveUrl)
  assert.equal(current.ok(), true, `Revision read returned ${current.status()}`)
  const { revision } = await current.json()
  const fixture = await page.request.put(saveUrl, {
    headers: { 'If-Match': revision },
    data: {
      elements: [sheet, ...fixtures],
      files: { 'fixture-bg': { dataURL: '/demo-plans/gy-1f-showcase.png', mimeType: 'image/png' } },
    },
  })
  assert.equal(fixture.ok(), true, `Fixture write returned ${fixture.status()}`)
  await page.goto(`${editorUrl}?scope=all`)
  await board.locator('svg > g image').first().waitFor()
  await page.waitForFunction(
    () =>
      document.querySelector('.point-map-canvas svg')?.classList.contains('opacity-0') === false,
  )
  await page.getByRole('button', { name: /已保存/ }).waitFor()
  await page.waitForFunction(() => {
    const image = document.querySelector('.point-map-canvas image[href*="gy-1f-showcase"]')
    return image && image.getBoundingClientRect().width > 0
  })
  assert.equal(await coverage.count(), 0)
  await snap('01-default-unselected')

  await clickScene(ap)
  await radius.waitFor()
  await untilValue(radius, 8)
  assert.equal(await coverage.count(), 1)
  assert.equal(await pathFor(ap).getAttribute('data-coverage-estimated'), 'true')
  await page.getByText('估算 · 图纸未标定').waitFor()
  await thenSaved(() => typeValue(radius, 3.5))
  const larger = savedPoint(await thenSaved(() => drag(ap, handle('radius'), alongRadius(1.3))), ap)
  assert.ok(larger.customData.coverageRadiusM > 3.5)
  const smaller = savedPoint(
    await thenSaved(() => drag(ap, handle('radius'), alongRadius(0.7))),
    ap,
  )
  assert.ok(smaller.customData.coverageRadiusM < larger.customData.coverageRadiusM)
  await snap('02-ap-dragged')
  const undo = page.getByRole('button', { name: /^撤销（/ })
  const redo = page.getByRole('button', { name: /^重做（/ })
  await thenSaved(() => undo.click())
  await untilValue(radius, larger.customData.coverageRadiusM)
  await thenSaved(() => redo.click())
  await untilValue(radius, smaller.customData.coverageRadiusM)
  await thenSaved(() => page.getByRole('button', { name: '恢复默认' }).click())
  await untilValue(radius, 8)
  await thenSaved(() => typeValue(radius, 3.6))

  await clickScene(sensor)
  await angle.waitFor()
  await untilValue(radius, 5)
  await untilValue(angle, 120)
  await thenSaved(() => typeValue(radius, 3))
  const sensorLarger = savedPoint(
    await thenSaved(() => drag(sensor, handle('radius'), alongRadius(1.3))),
    sensor,
  )
  const sensorSmaller = savedPoint(
    await thenSaved(() => drag(sensor, handle('radius'), alongRadius(0.7))),
    sensor,
  )
  assert.ok(sensorLarger.customData.coverageRadiusM > 3)
  assert.ok(sensorSmaller.customData.coverageRadiusM < sensorLarger.customData.coverageRadiusM)
  await thenSaved(() => typeValue(angle, 80))
  const angleDrag = savedPoint(
    await thenSaved(() => drag(sensor, handle('angle'), aroundCenter(0.3))),
    sensor,
  )
  assert.ok(Math.abs(angleDrag.customData.coverageAngleDeg - 80) > 10)
  const rotateHandle = board.locator(`[data-rotate-handle="${sensor.id}"]`)
  const rotated = savedPoint(
    await thenSaved(() => drag(sensor, rotateHandle, aroundCenter(Math.PI / 2))),
    sensor,
  )
  assert.ok(Math.abs(rotated.angle - Math.PI / 2) < 0.001)
  await snap('03-sector-dragged-and-rotated')
  const reset = savedPoint(
    await thenSaved(() => page.getByRole('button', { name: '恢复默认' }).click()),
    sensor,
  )
  assert.equal(reset.customData.coverageRadiusM, undefined)
  assert.equal(reset.customData.coverageAngleDeg, undefined)
  assert.equal(reset.angle, undefined)
  await untilValue(angle, 120)
  await thenSaved(() => undo.click())
  await untilValue(angle, angleDrag.customData.coverageAngleDeg)
  // Let the first real PUT finish only after a second edit has been committed in the editor.
  let releaseSave
  const held = new Promise((resolve) => {
    releaseSave = resolve
  })
  await page.route(
    saveUrl,
    async (route) => {
      await held
      await route.continue()
    },
    { times: 1 },
  )
  const firstSave = waitSaved()
  await Promise.all([
    page.waitForRequest((request) => request.url() === saveUrl && request.method() === 'PUT'),
    typeValue(angle, 68),
  ])
  await typeValue(radius, 2.8)
  releaseSave()
  const persisted = await (await firstSave).json()
  assert.equal(persisted.ok, true)
  await page.getByRole('button', { name: '已保存', exact: true }).waitFor()

  await mode('全部显示')
  assert.equal(await coverage.count(), 3)
  assert.ok(
    (await coverage.evaluateAll((nodes) =>
      Math.max(...nodes.map((n) => Number(n.getAttribute('fill-opacity')))),
    )) <= 0.055,
  )
  await snap('04-all-coverage')
  await mode('关闭')
  assert.equal(await coverage.count(), 0)
  assert.equal(await handle('radius').count(), 0)
  await display.click()
  const lightSwitch = page.getByRole('switch', { name: /开关控灯关联/ })
  await lightSwitch.click()
  assert.equal(await lightSwitch.getAttribute('aria-checked'), 'true')
  await page.keyboard.press('Escape')
  await board
    .locator('line[stroke="#2563eb"], line[stroke="#60a5fa"]')
    .first()
    .waitFor({ state: 'attached', timeout: 4000 })
  await snap('05-off-light-links')
  await mode('仅选中时显示')
  assert.equal(await coverage.count(), 1)

  // Calibrate a 200-unit segment to 4 m using the normal workbench flow.
  await page.getByRole('button', { name: '标定图纸比例', exact: true }).click()
  await page.getByText(/沿已知长度拖一条线/).waitFor()
  const start = await screen({ x: 235, y: 590 })
  const end = await screen({ x: 435, y: 590 })
  await page.mouse.move(start.x, start.y)
  await page.mouse.down()
  await page.mouse.move(end.x, end.y, { steps: 6 })
  await page.mouse.up()
  await page.getByLabel('实际长度（米）').fill('4')
  await page.getByRole('button', { name: '确定', exact: true }).click()
  await page.getByRole('button', { name: '选择与移动', exact: true }).click()
  await clickScene(ap)
  await page.getByText('按图纸标定比例').waitFor()
  assert.equal(await pathFor(ap).getAttribute('data-coverage-estimated'), 'false')
  const calibrated = await pathFor(ap).getAttribute('d')
  const radiusInUnits = Number(calibrated.match(/A([\d.]+)/)?.[1])
  assert.ok(
    Math.abs(radiusInUnits - 180) < 0.05,
    `Expected about 180 scene units, saw ${radiusInUnits}`,
  )
  await thenSaved(() => page.getByRole('button', { name: '保存', exact: true }).click())
  await page.reload()
  await page.getByRole('button', { name: /已保存/ }).waitFor()
  await clickScene(ap)
  await untilValue(radius, 3.6)
  await clickScene(sensor)
  await untilValue(radius, 2.8)
  await untilValue(angle, 68)
  await clickScene(camera)
  await untilValue(radius, 8)
  await untilValue(angle, 90)
  await snap('06-reloaded-calibrated')

  await mode('全部显示')
  await page.getByRole('button', { name: '导出 / 导入' }).click()
  const [png] = await Promise.all([
    page.waitForEvent('download'),
    page.getByText(/导出当前图纸 PNG/).click(),
  ])
  const pngPath = join(out, 'point-map.png')
  await png.saveAs(pngPath)
  assert.equal((await readFile(pngPath)).subarray(1, 4).toString(), 'PNG')

  await page.goto(`${SMOKE_BASE}/print/projects/${SMOKE_PROJECT_ID}/plans`)
  await page.getByRole('button', { name: '导出 PDF', exact: true }).click()
  const [upload] = await Promise.all([
    page.waitForResponse((res) => new URL(res.url()).pathname === '/print/export-file', {
      timeout: 45000,
    }),
    page.getByRole('menuitem', { name: '导出 PDF', exact: true }).click(),
  ])
  assert.ok(upload.ok(), `PDF endpoint returned ${upload.status()}`)
  const { url, ok } = await upload.json()
  assert.equal(ok, true)
  const pdf = await page.request.get(new URL(url, SMOKE_BASE).toString())
  assert.ok(pdf.ok())
  const pdfPath = join(out, 'point-map.pdf')
  await writeFile(pdfPath, await pdf.body())
  await page.getByText('文件导出到哪里了？').waitFor()
  assert.equal((await readFile(pdfPath)).subarray(0, 5).toString(), '%PDF-')
  await snap('07-pdf-export')

  await page.goto(`${editorUrl}?scope=all`)
  await board.waitFor()
  await page.getByRole('button', { name: '已保存', exact: true }).waitFor()
  // The AI panel dispatches this UI action after the user chooses quote sync.
  await page.evaluate(
    (projectId) =>
      window.dispatchEvent(
        new CustomEvent('fmkj:ai-page-action', {
          detail: { action: 'sync-quote', projectId },
          cancelable: true,
        }),
      ),
    SMOKE_PROJECT_ID,
  )
  await page
    .getByRole('button', { name: /^同步到「/ })
    .first()
    .click()
  await page.waitForURL(new RegExp(`/projects/${SMOKE_PROJECT_ID}/quotes/`))
  await snap('08-quote-sync')
  assert.deepEqual(errors, [])
  console.log(
    'PASS AP/sensor pointer drag, angle and rotation, undo/redo, custom/reset, display modes, lights, calibration, concurrent save/reload, quote sync, PNG and PDF',
  )
} catch (error) {
  await snap('failure').catch(() => {})
  console.error('Browser errors:', errors)
  throw error
} finally {
  await browser.close()
}
