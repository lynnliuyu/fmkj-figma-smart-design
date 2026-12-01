/**
 * #199 证据：`/products` 的 `platform` 参数是否有真实 UI、是否影响渲染。
 *
 * 用法：node e2e/capture-199-products.mjs <baseUrl> <outDir> <label> <email> <password>
 *
 * 用已存在的登录表单走真实登录，再抓三个同状态页面：
 *   1. /products              默认态
 *   2. /products?platform=<没有产品能匹配的值>   若参数仍生效 → 列表为空
 *   3. /products?platform=<有产品匹配的值>       若参数仍生效 → 只剩匹配项
 * 比较 2/3 与 1 的可见产品数，即可判断该参数是否还会改变结果。
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'

const [base, outDir, label, email, password] = process.argv.slice(2)
mkdirSync(outDir, { recursive: true })

const browser = await chromium.launch()
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
const page = await context.newPage()

await page.goto(`${base}/login`, { waitUntil: 'load' })
// 官方 Astryx Tab 渲染成 button.astryx-tab，没有 role="tab"；登录页默认可能是扫码视图
const emailTab = page
  .locator('button.astryx-tab')
  .filter({ hasText: /邮箱/ })
  .first()
if (await emailTab.count()) {
  await emailTab.click()
  await page.waitForTimeout(800)
}
await page.waitForSelector('#email', { timeout: 20000 })
await page.fill('#email', email)
await page.fill('#password', password)
await Promise.all([
  page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 20000 }),
  page.click('button[type=submit]'),
])

/**
 * 用两个已知产品的名字判断列表里实际出现了几个。
 * 注意：页头的「N 个在售产品」用的是未筛选的 `byStatus.length`，不能当筛选结果。
 */
async function visibleProducts(text) {
  return {
    'QA199-MI': /QA 199 米家网关/.test(text),
    'QA199-HK': /QA 199 HomeKit 网关/.test(text),
  }
}

async function snapshot(path, file) {
  await page.goto(`${base}${path}`, { waitUntil: 'load' })
  // 等首屏稳定：出现「产品」字样或空态
  await page.waitForTimeout(1200)
  const text = await page.locator('main, body').first().innerText()
  const shown = await visibleProducts(text)
  await page.screenshot({ path: `${outDir}/${label}-${file}.png`, fullPage: false })
  return { path, shown, shownCount: Object.values(shown).filter(Boolean).length }
}

const results = {
  label,
  default: await snapshot('/products', 'default'),
  unmatchedPlatform: await snapshot(
    '/products?platform=__no_such_platform__',
    'platform-unmatched',
  ),
  matchedPlatform: await snapshot('/products?platform=%E7%B1%B3%E5%AE%B6', 'platform-mijia'),
}

results.platformChangesResults =
  results.unmatchedPlatform.shownCount !== results.default.shownCount ||
  results.matchedPlatform.shownCount !== results.default.shownCount

writeFileSync(`${outDir}/${label}.json`, JSON.stringify(results, null, 2) + '\n')
console.log(JSON.stringify(results, null, 2))
await browser.close()
