/**
 * #237 量测：滚到底，量 .fab 与「最后一行项目」的 getBoundingClientRect。
 *
 * 用法：node e2e/measure-237-fab-bottom.mjs <wsPort> <repoMiniprogramDir> <outDir> <label>
 *
 * 前置：`cli auto --project <repo>/miniprogram --auto-port <port>`，
 * 并先写入 fmkj_mp_token 与 fmkj_mp_identity，否则 app.onLaunch 会把页面踢回登录页、
 * reLaunch 一直等。IDE 在多次导航后会自行退出，所以一次连接内跑完三页。
 * 改前/改后用同一个脚本，只换 <repoMiniprogramDir>（git stash 或另一份 checkout）。
 */
import automator from 'miniprogram-automator'
import fs from 'node:fs'
import path from 'node:path'

const [port, projectDir, outDir, label] = process.argv.slice(2)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

// 末条是超长项目名，会在列表里换成两行以上
const LONG_NAME = '云栖玫瑰园三期合院别墅全屋智能灯光窗帘安防暖通一体化改造项目'
const PROJECTS = [
  ...Array.from({ length: 8 }, (_, i) => ({
    id: `p${i}`,
    displayName: `示例项目 ${i + 1}`,
    name: `示例项目 ${i + 1}`,
    metaLine: `未填写客户 · 示例 · ${i} 个点位`,
    stageBadge: 'badge-neutral',
    stageLabel: '新建',
    status: 'active',
    time: '2026-11-0' + ((i % 9) + 1),
    quoteCount: 0,
    pointCount: i,
  })),
  {
    id: 'p-long',
    displayName: LONG_NAME,
    name: LONG_NAME,
    metaLine:
      '云栖玫瑰园三期合院别墅 · 地上三层地下两层 · 全屋智能灯光窗帘安防暖通一体化改造 · 42 个点位待施工',
    stageBadge: 'badge-neutral',
    stageLabel: '新建',
    status: 'active',
    time: '2026-11-30',
    quoteCount: 0,
    pointCount: 42,
  },
]

function seedData(name) {
  if (name === 'projects') {
    return {
      items: PROJECTS.map((p) => ({
        ...p,
        budgetText: '',
        date: p.time,
        metaLine: p.metaLine,
        stageBadge: p.stageBadge,
        stageLabel: p.stageLabel,
        displayName: p.displayName,
      })),
      loading: false,
      hasMore: false,
      total: PROJECTS.length,
      page: 1,
      status: 'active',
    }
  }
  if (name === 'products') return { loading: false }
  return { loading: false }
}

const box = async (el) => {
  if (!el) return null
  const off = await el.offset().catch(() => null)
  const size = await el.size().catch(() => null)
  if (!off || !size) return null
  const top = Number(off.top)
  const height = Number(size.height)
  const left = Number(off.left)
  const width = Number(size.width)
  return {
    top: +top.toFixed(1),
    bottom: +(top + height).toFixed(1),
    height: +height.toFixed(1),
    left: +left.toFixed(1),
    right: +(left + width).toFixed(1),
    width: +width.toFixed(1),
  }
}

;(async () => {
  const mini = await automator.connect({ wsEndpoint: `ws://127.0.0.1:${port}` })
  const info = await mini.systemInfo()
  // 一次连接内完成全部量测：IDE 在多次导航后会自行退出。
  // 必须先写 token 与身份，否则 app.onLaunch 会把页面踢回登录页，reLaunch 会一直等。
  await mini.callWxMethod('setStorageSync', 'fmkj_mp_token', 'qa-token')
  await mini.callWxMethod('setStorageSync', 'fmkj_mp_identity', 'vendor')
  await mini.mockWxMethod('request', {
    statusCode: 200,
    data: { ok: true, data: { items: [], list: [], total: 0, hasMore: false, page: 1, pages: 1 } },
  })

  const report = {
    label,
    projectDir,
    viewport: { width: info.windowWidth, height: info.windowHeight },
    pages: {},
  }
  for (const [name, url] of [
    ['projects', '/pages/projects/index'],
    ['products', '/pages/products/index'],
    ['mine', '/pages/mine/index'],
  ]) {
    await mini.reLaunch(url)
    await sleep(2500)
    const page = await mini.currentPage()
    // 直接注入数据，绕开真实网络与登录态；结构与样式仍是仓库真实代码
    await page.setData(seedData(name)).catch(() => null)
    await sleep(900)
    await mini.pageScrollTo(100000).catch(() => {})
    await sleep(1200)

    const fab = await page.$('.fab')
    const rows = (await page.$$('.list-item')) || []
    const lastRow = rows.length ? rows[rows.length - 1] : null
    const bar = await page.$('custom-tab-bar')
    const tab = bar ? await bar.$('.tab-bar') : null
    const pageEl = await page.$('.page')

    const entry = {
      url,
      rootClass: pageEl ? await pageEl.attribute('class') : null,
      pagePaddingBottom: pageEl ? await pageEl.style('padding-bottom') : null,
      fab: await box(fab),
      fabStyle: fab
        ? { bottom: await fab.style('bottom'), height: await fab.style('height') }
        : null,
      tabBar: await box(tab),
      lastRow: await box(lastRow),
      lastRowText: lastRow ? (await lastRow.text()).replace(/\s+/g, ' ').slice(0, 40) : null,
    }
    if (entry.fab && entry.lastRow) {
      entry.gap = +(entry.fab.top - entry.lastRow.bottom).toFixed(1)
      entry.overlaps = entry.fab.top < entry.lastRow.bottom && entry.fab.bottom > entry.lastRow.top
      entry.horizontalOverlap =
        entry.fab.left < entry.lastRow.right && entry.fab.right > entry.lastRow.left
    }
    entry.shotPath = path.join(outDir, `${label}-${name}.png`)
    await mini.screenshot({ path: entry.shotPath })
    report.pages[name] = entry
    console.log(
      name,
      JSON.stringify({
        pagePaddingBottom: entry.pagePaddingBottom,
        fab: entry.fab,
        lastRow: entry.lastRow,
        gap: entry.gap,
        overlaps: entry.overlaps,
        horizontalOverlap: entry.horizontalOverlap,
      }),
    )
  }
  fs.writeFileSync(
    path.join(outDir, `${label}-measure.json`),
    JSON.stringify(report, null, 2) + '\n',
  )
  await mini.close()
})().catch((error) => {
  console.error('ERR', error.message)
  process.exit(1)
})
