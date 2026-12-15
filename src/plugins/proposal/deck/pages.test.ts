import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/payload', () => ({ getPayloadClient: async () => null }))
vi.mock('@/lib/cached-data', () => ({
  getCatalog: async () => [],
  getCompanyInfo: async () => ({ name: '证据公司' }),
  resolveMediaUrl: (m: { url?: string } | null) => m?.url ?? null,
}))
vi.mock('@/lib/scenes', async (orig) => ({
  ...(await orig<typeof import('@/lib/scenes')>()),
  loadSceneLibrary: async () => ({ scenes: [], source: 'builtin' }),
}))
vi.mock('next/image', () => ({
  default: ({ src, alt = '' }: { src?: unknown; alt?: string }) =>
    createElement('img', { src: typeof src === 'string' ? src : undefined, alt }),
}))

import { resolveDisplayProfile } from '@/lib/display-profile'
import type { ProjectDocsData } from '@/lib/project-docs'
import type { ManagedScene } from '@/lib/scenes'
import * as fx from '@/test-utils/ui-fixtures'
import { constructionDeckPages } from '../construction-deck'
import { deckPages, INVEST_PAGE_FULL_ROWS, INVEST_PAGE_LAST_ROWS } from './index'
import * as model from './model'
import { buildNetworkCamera } from './network-camera'
import { CoverPage } from './pages/cover'
import { paginateRows, type InvestRow } from './pages/investment'
import { PlanPage } from './pages/plan'
import { paginateRooms, RoomsPage } from './pages/rooms'
import { deckScenes } from './pages/scenes'
import { ServicePage } from './pages/service'
import { hasSwitchLightingPoints, SystemPage } from './pages/system'
import type { DeckCtx } from './parts'
import { DECK_THEMES } from './themes'

const {
  DEFAULT_DECK_POINTS: points,
  makeDeckPoint: pt,
  makeManagedScene: scene,
  makeProjectDocs: docs,
} = fx
const ctxOf = (d: ProjectDocsData, themeId: keyof typeof DECK_THEMES = 'qixu'): DeckCtx => ({
  m: model.buildDeck(d),
  theme: DECK_THEMES[themeId],
  markers: 'symbol',
  profile: resolveDisplayProfile(undefined),
})
const renderPage = <P extends object>(Comp: ComponentType<P>, props: P) =>
  renderToStaticMarkup(createElement(Comp, props))
const investMarkup = (d: ProjectDocsData) =>
  deckPages(d, DECK_THEMES.qixu, {
    markers: 'symbol',
    insights: true,
    sections: ['investment'],
  }).map((el) => renderToStaticMarkup(el))

describe('投资明细分页：最后一页留出不含项色块', () => {
  const list = (n: number) => Array.from({ length: n }, (_, i) => i)
  const lens = (n: number) => paginateRows(list(n), 12, 9).map((p) => p.length)
  const quoteDocs = (n: number) =>
    docs({
      points: [],
      rooms: [],
      total: 0,
      quote: fx.makeQuote({
        id: 'q1',
        status: 'accepted',
        total: n * 100,
        items: list(n).map((i) =>
          fx.makeQuoteItem(
            fx.kv(
              `id=li-${i}|product=null|deviceType=downlight|name=灯具${i + 1}|sku=SKU-${i + 1}|price=#100`,
            ),
          ),
        ),
      }),
    })
  const investPagesOf = (d: ProjectDocsData) =>
    investMarkup(d).filter((h) =>
      /data-figma-frame="([^"]*)"/.exec(h)?.[1]?.includes('07 投资明细'),
    )
  const rowRefsOf = (html: string) => [
    ...new Set([...html.matchAll(/Q(\d{2})/g)].map((m) => Number(m[1]) - 1)),
  ]

  it('不超过 last（9 行）时一页放完', () => {
    expect([paginateRows(list(3), 12, 9), paginateRows([], 12, 9), lens(9)]).toEqual([
      [list(3)],
      [[]],
      [9],
    ])
  })

  it('10 / 11 / 12 行：末页要留色块，必须是两页', () => {
    expect([lens(10), lens(11), lens(12)]).toEqual([
      [7, 3],
      [8, 3],
      [9, 3],
    ])
    for (const n of [10, 11, 12])
      for (const len of lens(n)) expect(len, `n=${n}`).toBeLessThanOrEqual(12)
  })

  it('超过 last 时分页，中间页满 12 行、最后页不超过 9 行', () => {
    for (const n of [13, 20, 21, 25, 40]) {
      const pages = paginateRows(list(n), 12, 9)
      for (const page of pages.slice(0, -1)) expect(page.length, `n=${n} 中间页`).toBe(12)
      expect(pages.at(-1)!.length, `n=${n} 末页`).toBeLessThanOrEqual(9)
    }
  })

  it('刚好整除时从上一页挪 3 行到最后一页（不出现只剩 0 行的末页）', () => {
    expect([lens(24), lens(22)]).toEqual([
      [12, 9, 3],
      [12, 7, 3],
    ])
  })

  it('分页不丢行也不重复：所有页码拼起来等于原清单', () => {
    for (const n of [0, 1, 9, 10, 11, 12, 13, 21, 22, 24, 25, 40])
      expect(paginateRows(list(n), 12, 9).flat(), `n=${n}`).toEqual(list(n))
  })

  it('装配层 20 行：中间页满 12 行、末页 8 行，页眉印（1/2）（2/2）', () => {
    const invest = investPagesOf(quoteDocs(20))
    expect(invest).toHaveLength(2)
    fx.expectTexts(invest[0], '07 投资明细（1/2）|Q12', 'Q13|不含项目 / 业主另配')
    fx.expectTexts(invest[1], '07 投资明细（2/2）|Q13|Q20|不含项目 / 业主另配')
  })

  it('装配层 13 行：末页 1 行也是两页（不会因为只多 1 行就挤进一页）', () => {
    const invest = investPagesOf(quoteDocs(13))
    expect(invest).toHaveLength(2)
    fx.expectTexts(invest[0], 'Q12', 'Q13')
    fx.expectTexts(invest[1], '07 投资明细（2/2）|Q13')
  })

  it('装配层 9 / 10 / 11 / 12 / 24 行：页数、每页行数、行落点与页眉分页标记', () => {
    const p2 = ['（1/2）', '（2/2）']
    const cases: Array<[number, number[], string[]]> = [
      [9, [9], []],
      [10, [7, 3], p2],
      [11, [8, 3], p2],
      [12, [9, 3], p2],
      [24, [12, 9, 3], ['（1/3）', '（2/3）', '（3/3）']],
    ]
    for (const [n, expectedLens, parts] of cases) {
      const invest = investPagesOf(quoteDocs(n))
      const refs = invest.map(rowRefsOf)
      expect(invest, `n=${n} 页数`).toHaveLength(expectedLens.length)
      expect(
        refs.map((p) => p.length),
        `n=${n} 每页行数`,
      ).toEqual(expectedLens)
      expect(refs.flat(), `n=${n} 行落点`).toEqual(list(n))
      invest.forEach((page, i) => {
        expect(page, `n=${n} 第 ${i + 1} 页页眉`).toContain(`07 投资明细${parts[i] ?? ''}`)
        if (i === expectedLens.length - 1)
          expect(page, `n=${n} 末页色块`).toContain('不含项目 / 业主另配')
        else expect(page, `n=${n} 第 ${i + 1} 页色块`).not.toContain('不含项目 / 业主另配')
      })
      expect(invest[0], `n=${n} 单页不应有分页标记`).not.toContain('（1/1）')
    }
  })

  it('页容量常量本身钉住为 12 / 9（调用点行为见上一条）', () => {
    expect([INVEST_PAGE_FULL_ROWS, INVEST_PAGE_LAST_ROWS]).toEqual([12, 9])
  })
})

describe('其余空间分页', () => {
  const mkRooms = (count: number, n: number, fmt = (i: number) => `房${i}`) =>
    Array.from({ length: count }, (_, i) => ({
      areaId: fmt(i),
      displayName: fmt(i),
      lines: Array.from({ length: n }, () => ({ typeName: 't', count: 1, subtotal: 0 })),
    })) as never[]

  it('少设备房间每页最多 8 间', () => {
    const pages = paginateRooms(mkRooms(10, 1))
    expect(pages[0]).toMatchObject({ compact: true })
    expect(pages.map((p) => p.rooms.length)).toEqual([8, 2])
  })

  it('明细多的房间一页最多 6 间；名字过长时一页 3 间', () => {
    expect(paginateRooms(mkRooms(7, 4))[0]!.rooms).toHaveLength(6)
    expect(
      paginateRooms(mkRooms(7, 4, (i) => `一层超长房间名称测试用例集第${i}号客餐厅`))[0]!.rooms,
    ).toHaveLength(3)
  })

  it('分页不丢房间也不重复', () => {
    for (const lines of [1, 4]) {
      const rooms = mkRooms(11, lines)
      const flat = paginateRooms(rooms).flatMap((p) => p.rooms.map((r) => String(r.displayName)))
      expect(flat, `lines=${lines}`).toEqual(rooms.map((r: any) => String(r.displayName)))
    }
  })
})

describe('编号区间：不能暗含不存在的点位', () => {
  const { codeRange } = model
  it('连续编号写成区间，单个 / 两个直接列出', () => {
    expect(codeRange(['K01', 'K02', 'K03', 'K04'])).toBe('K01～K04')
    expect(codeRange(['K02', 'K01'])).toBe('K01 / K02')
    expect(codeRange(['K01'])).toBe('K01')
  })
  it('同前缀但断号时列出前三个再写「等 N 个」', () => {
    expect(codeRange(['K01', 'K03', 'K05', 'K07'])).toBe('K01 / K03 / K05 等4个')
  })
  it('三个以内不连续：逐个列出（不写成区间）', () => {
    expect(codeRange(['K01', 'K03', 'K05'])).toBe('K01 / K03 / K05')
    expect(codeRange(['K01', 'K03'])).toBe('K01 / K03')
  })
  it('不同前缀不写成区间', () => {
    expect(codeRange(['K01', 'L01', 'K02', 'L02'])).toBe('K01 / K02 / L01 等4个')
  })
  it('去重后再判断（重复编号不能让区间消失）', () => {
    expect(codeRange(['K01', 'K01', 'K02', 'K03'])).toBe('K01～K03')
  })
})

describe('场景与安装提示的文字映射', () => {
  const { roomScenes, installNote } = model
  const room = (scenes: string[]) => ({ scenes }) as never

  it('场景按「名称：动作」拆开，同名只保留第一次', () => {
    expect(
      roomScenes([
        room(['回家模式：开灯并拉开窗帘', '回家模式：只开玄关']),
        room(['观影模式：只留灯带']),
      ]),
    ).toEqual([
      { name: '回家模式', action: '开灯并拉开窗帘' },
      { name: '观影模式', action: '只留灯带' },
    ])
  })

  it('没有冒号的条目被忽略（不把一句说明当成场景）', () => {
    expect(roomScenes([room(['随手一句话']), room(['有冒号：动作'])])).toEqual([
      { name: '有冒号', action: '动作' },
    ])
  })

  it('安装提示只组合项目里真实存在的设备类型', () => {
    expect(installNote(['switch-2'])).toContain('开关中心高约1.3m')
    expect(installNote(['ap-node'])).toContain('PoE')
    expect(installNote([])).toBe('安装复核：设备位置与供电条件以现场复核为准。')
    expect(installNote([])).not.toContain('1.3m')
  })
})

describe('服务交付页：付款节点与验收清单', () => {
  it('没有合同时按 40/50/10 拆分方案总价，且各期合计等于总额', () => {
    const ctx = ctxOf(
      docs({ total: 1000, quote: null, points: points.map((p) => ({ ...p, productId: null })) }),
    )
    fx.expectTexts(renderPage(ServicePage, { ctx, no: 8, total: 8 }), '¥1,000|400.00|500.00|100.00')
    expect(ctx.m.nodes.reduce((s, n) => s + n.amount, 0)).toBe(1000)
  })

  it('验收清单覆盖设备的编号、型号、位置与数量（不是空清单）', () => {
    const ctx = ctxOf(docs())
    expect(ctx.m.checks.length).toBeGreaterThan(3)
    expect(renderPage(ServicePage, { ctx, no: 8, total: 8 })).toContain(
      `核对${points.length}台/只设备`,
    )
  })
})

describe('系统页只在有开关 / 灯光点位时出现', () => {
  it('只有摄像头与网关时不渲染开关灯光页', () => {
    const pts = [pt('c1 camera V01 10 10 a1'), pt('v1 vrf-controller A01 20 20 a1')]
    expect(hasSwitchLightingPoints(ctxOf(docs({ points: pts })).m)).toBe(false)
  })

  it('有灯具或开关时为真，且页面印出真实数量', () => {
    const ctx = ctxOf(docs())
    expect(hasSwitchLightingPoints(ctx.m)).toBe(true)
    fx.expectTexts(renderPage(SystemPage, { ctx, no: 3, total: 8 }), '墙壁开关|K01')
  })
})

describe('场景页：只列项目里真实存在的场景与设备', () => {
  const withScene = (s: ManagedScene) =>
    docs({
      sceneLibrary: [s],
      rooms: (docs().rooms as Array<Record<string, unknown>>).map((r) =>
        r.areaId === 'a1' ? { ...r, scenes: [`${s.name}：${s.summary}`] } : r,
      ),
    })

  it('房间没有这个场景：不生成场景条目（不硬塞）', () => {
    expect(deckScenes(model.buildDeck(docs({ sceneLibrary: [scene()] })))).toEqual([])
  })

  it('房间有匹配场景：条目带房间名；全屋场景标记为「全屋」', () => {
    const roomScene = deckScenes(model.buildDeck(withScene(scene())))
    expect(roomScene).toHaveLength(1)
    expect(roomScene[0]!.rooms).toEqual(['客厅'])
    expect(deckScenes(model.buildDeck(withScene(scene({ scope: 'house' }))))[0]!.rooms).toEqual([])
  })

  it('条目只保留场景实际需要的设备类型', () => {
    const entries = deckScenes(
      model.buildDeck(withScene(scene({ requiredDevices: ['downlight'], anyDevices: [] }))),
    )
    expect(entries[0]!.items.every((i) => i.deviceType === 'downlight')).toBe(true)
    expect(entries[0]!.items.length).toBeGreaterThan(0)
  })
})

describe('网络 / 摄像头页：分组与未上图点位', () => {
  const netOf = (pts: unknown[]) => buildNetworkCamera(model.buildDeck(docs({ points: pts })))

  it('按图纸与区域分组，同名房间跨楼层不合并', () => {
    const m = netOf([pt('n1 ap-node N01 10 10 a1'), pt('n2 camera V01 20 20 a2')])!
    expect(m.rooms.map((r) => r.name).sort()).toEqual(['主卧', '客厅'])
    expect([m.networkPoints.length, m.cameraPoints.length]).toEqual([1, 1])
    expect(m.sheets.map((s) => s.sheet.id)).toEqual(['s1'])
  })

  it('没有任何网络 / 检测 / 摄像头点位时返回 null（不生成空页）', () => {
    expect(netOf([pt('x downlight L01 1 1 a1')])).toBeNull()
  })

  it('不在图纸上的点位进入 unmappedPoints，不被静默丢掉', () => {
    expect(
      netOf([pt('n9 camera V09 0 0 a1', { sheetId: null })])!.unmappedPoints.map((p) => p.code),
    ).toEqual(['V09'])
  })
})

describe('封面：客户第一眼看到的预算必须正确', () => {
  const coverHtml = (amount: number, themeId: keyof typeof DECK_THEMES) => {
    const ctx = ctxOf(docs({ total: amount, quote: null }), themeId)
    expect(ctx.m.finalAmount).toBe(amount)
    return renderPage(CoverPage, { ctx, no: 1, total: 8 })
  }

  it('当前实现：栖序 band 封面版式不印预算（只有品牌 / 标题 / 项目信息）', () => {
    fx.expectTexts(coverHtml(12345.6, 'qixu'), '', 'INVESTMENT|方案预算|¥')
  })

  it('其余 6 种版式都把预算印在客户看得到的位置，且格式正确', () => {
    for (const themeId of ['noir', 'grove', 'mono', 'terra', 'linen', 'slate'] as const)
      fx.expectTexts(coverHtml(12345.6, themeId), '¥12,345.6', '>12345.6<')
  })

  it('左文右图（split）封面：预算用千分位、整数不带小数', () => {
    fx.expectTexts(coverHtml(1234.5, 'grove'), '方案预算|¥1,234.5')
  })

  it('金额为 0 时封面印 ¥0，不出现 NaN / undefined', () => {
    fx.expectTexts(coverHtml(0, 'grove'), '¥0', 'NaN|undefined')
  })
})

describe('金额格式：客户单据上不能出现脏数字', () => {
  it('整数不带小数，小数保留两位', () => {
    expect([model.yuanShort(1759), model.yuanShort(5327.5), model.yuanShort(0)]).toEqual([
      '¥1,759',
      '¥5,327.5',
      '¥0',
    ])
  })
})

describe('Issue #627 Apple 极简方案书画册与施工交底回归护栏', () => {
  it('平面图默认不叠生硬区域框线（PlanView showAreas=false）', () => {
    const ctx = ctxOf(docs())
    fx.expectTexts(
      renderPage(PlanPage, { ctx, no: 2, total: 8, s: ctx.m.sheets[0]!, first: true }),
      '',
      '<polygon|bg-linear-to-r from-doc-soft',
    )
  })

  it('投资明细严格区分待定价（保留真实 SKU/产品名）与 0 元赠品（0.00）', () => {
    const items = fx
      .table(
        'id deviceType name sku unit price quantity pricePending',
        'i1|switch-2|智能双开 H1|WS-EUK02|只|#269|#2|false\ni2|light-strip|定制线性暗藏灯带|CUSTOM-LS-24V|米|#0|#12|true\ni3|switch-1|面板刻字定制|GIFT-ENGRAVE|套|#0|#1|false',
        { product: null },
      )
      .map(fx.makeQuoteItem)
    const d = docs({
      quote: fx.makeQuote({
        id: 'q-mix',
        title: '混合报价',
        status: 'accepted',
        total: 538,
        items,
      }),
    })
    fx.expectTexts(
      investMarkup(d).join(''),
      'CUSTOM-LS-24V|待定价|含 1 项待定价|GIFT-ENGRAVE|0.00',
      'bg-linear-to-br from-doc-soft',
    )
  })

  it('其余空间中全未选型且小计为 0 时显示「待定价」而非误导性 ¥0', () => {
    const ctx = ctxOf(docs())
    const props = {
      ctx,
      no: 6,
      total: 8,
      page: { rooms: ctx.m.d.rooms, compact: true },
      rooms: ctx.m.d.rooms.length,
      part: '',
    }
    expect(renderPage(RoomsPage, props)).toContain('待定价')
  })

  it('施工交底封面与平面页移除五彩条与生硬区域框，同时完整保留所有技术章节', () => {
    const d = docs({
      analysis: { highlights: ['支持本地场景'], warnings: [], score: 80 },
      categories: [{ slug: 'switch', name: '开关', color: '#2563eb', count: 2 }],
    })
    const pages = constructionDeckPages(d, 'symbol', true, '2026年12月14日')
    expect(pages.length).toBeGreaterThanOrEqual(4)
    expect(renderToStaticMarkup(createElement('div', null, pages[0]!(1)))).toContain(
      'CONSTRUCTION BRIEF',
    )
    expect(renderToStaticMarkup(createElement('div', null, pages[2]!(3)))).not.toContain(
      'data-plan-area',
    )
  })
})

const _rowTypeGuard = (r: InvestRow) => r.kind
void _rowTypeGuard
