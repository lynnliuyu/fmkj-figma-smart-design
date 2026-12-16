// @vitest-environment happy-dom
import fs from 'node:fs'
import path from 'node:path'
import * as React from 'react'
import { act } from 'react'
import { hydrateRoot } from 'react-dom/client'
import { renderToStaticMarkup, renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { PlanDemo } from '@/components/landing/plan-demo'
import { DEVICE_TYPES } from '@/lib/device-types'
import type { LandingShowcase } from '@/lib/landing-showcase'
import { PENDING_QUOTE_PRICE_BADGE, PENDING_QUOTE_PRICE_NOTE } from '@/lib/quotes'
import { EEVEE_TWIN3D_PROTOCOL_VERSION, type ShareTwin3dFloorSummary } from '@/lib/twin3d-payload'
import {
  bodySlot,
  createDomHarness,
  expectSlots,
  expectText,
  flushMicrotasks,
  jsonResponse,
  makeCompanyInfo,
  makeLandingShowcase as makeShowcase,
  makeShowcaseQuote,
  makeSingleFloorShowcase,
  makeStubAnimation,
  makeTwinPayload,
  showcaseArea as area,
  showcaseLine,
  showcasePt as pt,
} from '@/test-utils/commerce-fixtures'

vi.mock('next/image', () => ({
  default: ({ src, alt, className }: { src: string; alt: string; className?: string }) =>
    React.createElement('img', { src, alt, className }),
}))
vi.mock('./actions', () => ({
  submitIntent: vi.fn(async () => ({ ok: true, intentTotal: 34344, deferredCount: 0 })),
  unlockShareLink: vi.fn(async () => ({ ok: false, error: '密码不正确' })),
  isShareUnlocked: vi.fn(async () => false),
}))

import { ClientDecisionPanel, type CompareQuote } from './client-decision-panel'
import { SharedLinkExpired } from './share-gate'
import { ShareImmersiveStage, type ShareImmersiveStageProps } from './share-immersive-stage'
import {
  buildShareTwin3dIframeSrc,
  groupShareQuoteByRoom,
  isAllPendingShareQuote,
  nextShareWeather,
  SHARE_WEATHER_CYCLE,
} from './share-quote-rooms'
import { UnlockForm } from './unlock-form'

const COMPANY = makeCompanyInfo()
const COMPARE_QUOTES: CompareQuote[] = [
  {
    id: 'q-1',
    title: '智能家居报价',
    total: 34344,
    productTotal: 34344,
    feeTotal: 0,
    discount: 0,
    isMain: true,
    lines: [
      {
        itemId: 'item-1',
        category: 'switch',
        categoryName: '开关',
        name: '领普智能开关 T2',
        sku: 'LINP-T2',
        unit: '个',
        qty: 6,
        amount: 768,
        brandName: '领普',
      },
    ],
  },
]
const TWO_FLOORS: ShareTwin3dFloorSummary[] = [
  { sheetId: 'sh-1', name: '一层平面图', floorTag: '1F', areaCount: 5, pointCount: 12 },
  { sheetId: 'sh-2', name: '二层平面图', floorTag: '2F', areaCount: 4, pointCount: 9 },
]

const renderPlanHtml = (data: LandingShowcase) => renderToStaticMarkup(<PlanDemo data={data} />)
const expectUrlParams = (
  src: string,
  expected: Record<string, string | null>,
  origin = 'https://fmkj.top',
) => {
  const url = new URL(src, origin)
  for (const [k, v] of Object.entries(expected)) expect(url.searchParams.get(k)).toBe(v)
}
const allPendingQuote = (title: string) =>
  makeShowcaseQuote({
    title,
    lines: [],
    pendingPriceLines: [
      { type: 'switch-2', name: '领普墙壁开关 双开', sku: 'LINP-S2', unit: '个', quantity: 2 },
    ],
    fees: [],
    discount: 0,
    productTotal: 0,
    total: 0,
  })

describe('P0-1 /share/[token] 真实项目去误标、缺失图标补齐与零 React #418 水合差异 (#475)', () => {
  it('真实客户项目绝不渲染「示例项目」或 QX-DEMO，且草稿报价绝不渲染绿色「已确认」', () => {
    expectText(renderPlanHtml(makeShowcase({ isDemo: false })), ['草稿'], ['示例项目', '已确认'])
  })

  it('仅当报价为已确认（accepted / confirmed）或已定稿（isFinalized）时才渲染「已确认」；示例项目仍保留「示例项目」标记', () => {
    expectText(
      renderPlanHtml(
        makeShowcase({ quote: makeShowcaseQuote({ status: 'accepted', isFinalized: false }) }),
      ),
      ['已确认'],
      ['示例项目'],
    )
    expect(
      renderPlanHtml(
        makeShowcase({ quote: makeShowcaseQuote({ status: 'draft', isFinalized: true }) }),
      ),
    ).toContain('已确认')
    expect(renderPlanHtml(makeShowcase({ isDemo: true }))).toContain('示例项目')
  })

  it('全部 36 种设备类型（含 ev-charger 与 garage-door-ctrl）在 public/point-markers/ 均存在合法 SVG 文件', () => {
    const dir = path.join(process.cwd(), 'public', 'point-markers')
    expect(DEVICE_TYPES.some((t) => t.value === 'ev-charger')).toBe(true)
    expect(DEVICE_TYPES.some((t) => t.value === 'garage-door-ctrl')).toBe(true)
    for (const dt of DEVICE_TYPES) {
      const filePath = path.join(dir, `${dt.value}.svg`)
      expect(fs.existsSync(filePath), `缺失点位图标：${filePath}`).toBe(true)
      expectText(fs.readFileSync(filePath, 'utf8'), ['<svg', '</svg>'])
    }
  })

  it('ClientDecisionPanel 无嵌套 <label>，且 SSR + hydrateRoot 零水合报错（防 React #418）', async () => {
    const element = (
      <ClientDecisionPanel
        shareToken="tok-real-villa"
        quotes={COMPARE_QUOTES}
        companyName="繁梦空间"
        defaultName="陈先生"
        canSubmit
      />
    )
    const host = document.createElement('div')
    host.innerHTML = renderToString(element)
    document.body.append(host)
    expect(host.querySelector('label label')).toBeNull()

    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const animateSpy = vi.spyOn(Element.prototype, 'animate').mockReturnValue(makeStubAnimation())
    const hydrationErrors: unknown[] = []
    let root: ReturnType<typeof hydrateRoot> | null = null
    try {
      await act(async () => {
        root = hydrateRoot(host, element, {
          onRecoverableError: (err) => hydrationErrors.push(err),
        })
      })
      expect(hydrationErrors).toEqual([])
      expect(consoleErrorSpy).not.toHaveBeenCalled()
    } finally {
      if (root) await act(async () => root!.unmount())
      animateSpy.mockRestore()
      consoleErrorSpy.mockRestore()
      host.remove()
    }
  })
})

describe('Issue #581 车道 C：/share/[token] 无框极简重做核心纯函数', () => {
  it('buildShareTwin3dIframeSrc 追加 hud=frameless、token、sheetId 并严格保留 embed=share 与 perm/readonly', () => {
    expectUrlParams(
      buildShareTwin3dIframeSrc({
        hostOrigin: 'https://fmkj.top',
        shareToken: 'tok-villa-581',
        shareTitle: '海湾独栋',
        sheetId: 'sh-2',
        readonly: false,
      }),
      {
        embed: 'share',
        hud: 'frameless',
        token: 'tok-villa-581',
        sheetId: 'sh-2',
        perm: 'sandbox',
        readonly: null,
      },
    )
    expectUrlParams(
      buildShareTwin3dIframeSrc({
        hostOrigin: 'https://fmkj.top',
        shareToken: 'tok-villa-581',
        sheetId: 'sh-1',
        readonly: true,
      }),
      { hud: 'frameless', perm: 'view', readonly: '1' },
    )
  })

  it('天气一键循环严格遵循 晴 → 阴 → 雨 → 雪 → 晴', () => {
    const seq = [SHARE_WEATHER_CYCLE[0]]
    for (let i = 0; i < 4; i++) seq.push(nextShareWeather(seq[seq.length - 1]))
    expect(seq.map((w) => w.label)).toEqual(['晴', '阴', '雨', '雪', '晴'])
  })

  it('groupShareQuoteByRoom 按房间分组并把未落图余量归入全屋统筹，且绝不把待报价折算为 ¥0', () => {
    const data = makeShowcase({
      quote: makeShowcaseQuote({
        pendingPriceLines: [
          {
            type: 'garage-door-ctrl',
            name: '智能车库门控制器',
            sku: 'GD-01',
            unit: '套',
            quantity: 1,
          },
        ],
      }),
    })
    const groups = groupShareQuoteByRoom(data)
    expect(groups.map((g) => g.roomName)).toEqual(['客厅', '车库', '全屋统筹'])
    expect(groups.map((g) => g.subtotal)).toEqual([128, 2999, 128])
    expect(groups[1].hasPendingPrice).toBe(true)
    expect(groups[1].rows.some((r) => r.pendingPrice && r.subtotal === null)).toBe(true)
    expect(isAllPendingShareQuote(allPendingQuote('待定价报价'))).toBe(true)
  })
})

describe('Issue #581 车道 C：ShareImmersiveStage 全无框交互、两栏抽屉与安全红线', () => {
  const dom = createDomHarness()
  let fetchMock: ReturnType<typeof vi.fn>
  const happyDom = (
    window as unknown as { happyDOM: { settings: { fetch: { interceptor: unknown } } } }
  ).happyDOM
  const originalFetchInterceptor = happyDom.settings.fetch.interceptor

  const renderStage = (over: Partial<ShareImmersiveStageProps> = {}) =>
    dom.render(
      <ShareImmersiveStage
        shareToken="tok-real-villa"
        projectId="proj-villa-1"
        data={makeShowcase()}
        company={COMPANY}
        compare={COMPARE_QUOTES}
        canSubmit
        hasTwin3d
        floors={TWO_FLOORS}
        {...over}
      />,
      2,
    )

  const actionBtn = (name: string) => dom.q<HTMLButtonElement>(`[data-action="${name}"]`)
  const dispatchFromIframe = (iframe: HTMLIFrameElement, data: Record<string, unknown>) =>
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: window.location.origin,
          source: iframe.contentWindow!,
          data: { protocol: EEVEE_TWIN3D_PROTOCOL_VERSION, ...data },
        }),
      )
    })
  const emitTwinReady = (iframe: HTMLIFrameElement, planId = '__eevee_client_standby__') =>
    dispatchFromIframe(iframe, { kind: 'twin:ready', planId, entityCount: 24 })
  const expectPosted = (spy: ReturnType<typeof vi.spyOn>, payload: Record<string, unknown>) =>
    expect(spy).toHaveBeenCalledWith(expect.objectContaining(payload), window.location.origin)
  const pressEsc = () =>
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })

  beforeEach(() => {
    happyDom.settings.fetch.interceptor = {
      async beforeAsyncRequest({
        request,
        window: iw,
      }: {
        request: Request
        window: { Response: typeof Response }
      }) {
        if (new URL(request.url).pathname === '/twin-3d/index.html') {
          return new iw.Response('<!doctype html><html lang="zh-CN"></html>')
        }
      },
    }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((type: string) =>
      type === 'webgl2' ? { getExtension: () => ({ loseContext: () => {} }) } : null) as never)
    vi.spyOn(Element.prototype, 'animate').mockReturnValue(makeStubAnimation())

    fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString()
      const sid = new URL(url, window.location.origin).searchParams.get('sheetId') ?? 'sh-1'
      const floors = url.includes('tok-single') ? [TWO_FLOORS[0]] : TWO_FLOORS
      return jsonResponse({ ok: true, activeSheetId: sid, floors, project: makeTwinPayload(sid) })
    })
    vi.stubGlobal('fetch', fetchMock)
    dom.mount()
  })

  afterEach(() => {
    dom.unmountSync()
    happyDom.settings.fetch.interceptor = originalFetchInterceptor
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('有 3D 项目：默认全屏 3D + hud=frameless、顶栏居中时间/天气、彻底移除右侧外部场景列、展开智控隐藏触发器防叠字、多楼层与 2D/3D 切换 (#699)', async () => {
    await renderStage({ readonly3d: true, footerSlot: <span>繁梦空间 · 18874232381</span> })
    expectText(
      dom.container.textContent,
      [],
      [
        '业主方案预览',
        '报价版式',
        '视觉风格',
        'QX-DEMO',
        '示例项目',
        '归家欢迎',
        '亲友会客',
        '家庭影院',
        '柔和起夜',
        '离家布防',
      ],
    )

    const iframe = dom.q<HTMLIFrameElement>('iframe')!
    expect(iframe).not.toBeNull()
    expectUrlParams(
      iframe.getAttribute('src')!,
      {
        embed: 'share',
        hud: 'frameless',
        token: 'tok-real-villa',
        sheetId: 'sh-1',
        perm: 'view',
        readonly: '1',
      },
      window.location.origin,
    )

    let postMessage = vi.spyOn(iframe.contentWindow!, 'postMessage').mockImplementation(() => {})
    emitTwinReady(iframe)
    expectPosted(postMessage, {
      protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
      kind: 'eevee:init_from_project',
      embedMode: 'share',
    })

    // 顶栏居中天气一键循环切换
    const weatherBtn = actionBtn('cycle-weather')!
    expect(weatherBtn.querySelector('strong')?.textContent?.trim()).toBe('晴')
    dom.click(weatherBtn)
    expect(weatherBtn.querySelector('strong')?.textContent?.trim()).toBe('阴')
    expectPosted(postMessage, { kind: 'eevee:set_theme', weather: 'cloudy' })
    for (const label of ['雨', '雪', '晴']) {
      dom.click(weatherBtn)
      expect(weatherBtn.querySelector('strong')?.textContent?.trim()).toBe(label)
    }

    // 时间选择器位于顶栏居中控制条，右侧无外部时间或场景列
    const topbarControls = dom.slot('share-topbar-controls')!
    const timeBtn = topbarControls.querySelector<HTMLButtonElement>('[data-picker="time"] button')!
    expect(timeBtn).not.toBeNull()
    expect(dom.slot('scene-rail')).toBeNull()
    expect(dom.slot('scene-list')).toBeNull()
    expect(dom.q('[data-picker="scene"]')).toBeNull()
    expect(dom.q('[data-slot="share-right-controls"] [data-picker="time"]')).toBeNull()

    dom.click(timeBtn)
    expect(dom.q('main')?.dataset.timeOpen).toBe('true')
    const solarPopover = dom.slot('solar-time-popover')
    expect(solarPopover?.querySelector('[role="slider"]')).not.toBeNull()
    expect(solarPopover?.querySelectorAll('[role="option"]')).toHaveLength(4)

    pressEsc()
    expect(dom.slot('solar-time-popover')).toBeNull()
    expect(dom.q('main')?.dataset.timeOpen).toBe('false')

    dom.click(timeBtn)
    dom.click(dom.q('[data-slot="solar-time-popover"] [data-value="day"]'))
    expect(dom.q('main')?.dataset.darkStage).toBe('false')
    expectPosted(postMessage, { kind: 'eevee:set_theme', theme: 'sunny', solarHour: 11.2 })

    const floor2Btn = dom.q<HTMLButtonElement>('[data-floor-select="sh-2"]')!
    expect(floor2Btn).not.toBeNull()
    await dom.clickAsync(floor2Btn)
    await flushMicrotasks()
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/share/tok-real-villa/twin-3d/data?sheetId=sh-2',
      expect.objectContaining({ cache: 'no-store' }),
    )
    expectUrlParams(
      dom.q('iframe')!.getAttribute('src')!,
      { sheetId: 'sh-2' },
      window.location.origin,
    )

    const floor2Iframe = dom.q<HTMLIFrameElement>('iframe')!
    postMessage = vi.spyOn(floor2Iframe.contentWindow!, 'postMessage').mockImplementation(() => {})
    emitTwinReady(floor2Iframe)

    // 右侧栏仅保留唯一极简「全屋 智控」开关
    const shareRail = dom.slot<HTMLFieldSetElement>('share-right-controls')!
    expect(
      Array.from(shareRail.querySelectorAll('.share-rail-item'), (el) =>
        el.getAttribute('data-picker'),
      ),
    ).toEqual(['smart-panel'])

    const smartBtn = actionBtn('toggle-smart-panel')!
    const expectSmartClosed = (trigger: () => void) => {
      postMessage.mockClear()
      trigger()
      expect(smartBtn.getAttribute('aria-pressed')).toBe('false')
      expect(shareRail.getAttribute('data-hidden')).toBe('false')
      expect(shareRail.inert).toBe(false)
      expectPosted(postMessage, { kind: 'eevee:set_smart_panel_open', open: false })
    }
    expect(smartBtn.getAttribute('aria-pressed')).toBe('false')
    expect(shareRail.getAttribute('data-hidden')).toBe('false')

    // 展开全屋智控：互斥关闭顶栏时间浮层，同时干净隐藏右侧触发器防止与钛金属 iPhone 叠字
    dom.click(timeBtn)
    expect(dom.slot('solar-time-popover')).not.toBeNull()
    postMessage.mockClear()
    dom.click(smartBtn)
    expect(dom.slot('solar-time-popover')).toBeNull()
    expect(smartBtn.getAttribute('aria-pressed')).toBe('true')
    expect(shareRail.getAttribute('data-hidden')).toBe('true')
    expect(shareRail.inert).toBe(true)
    expect(shareRail.getAttribute('aria-hidden')).toBe('true')
    expectPosted(postMessage, { kind: 'eevee:set_smart_panel_open', open: true })
    expectPosted(postMessage, { kind: 'eevee:toggle_smart_panel', collapsed: false })

    // 即使右侧触发器已隐退，按 Esc 仍可正常收起智控并恢复触发器
    expectSmartClosed(pressEsc)

    // iframe 回传展开状态同样隐藏右侧触发器；点击顶栏时间按钮可互斥关闭智控
    dispatchFromIframe(floor2Iframe, { kind: 'eevee:smart_panel_state', open: true })
    expect(smartBtn.getAttribute('aria-pressed')).toBe('true')
    expect(shareRail.getAttribute('data-hidden')).toBe('true')
    expect(shareRail.inert).toBe(true)
    expectSmartClosed(() => dom.click(timeBtn))
    expect(dom.slot('solar-time-popover')).not.toBeNull()

    // 切到 2D 时同步关闭智控与时间浮层，并卸载 3D 顶栏时间/天气与右侧入口
    dom.click(smartBtn)
    expect(smartBtn.getAttribute('aria-pressed')).toBe('true')
    postMessage.mockClear()
    dom.click(dom.q<HTMLButtonElement>('[data-view-mode-btn="2d"]'))
    expectPosted(postMessage, { kind: 'eevee:set_smart_panel_open', open: false })
    expectSlots(dom.container, ['share-2d-viewport'], ['share-right-controls'])
    expect(actionBtn('cycle-weather')).toBeNull()
    expect(dom.q('[data-picker="time"]')).toBeNull()
    expect(dom.q('main')?.classList.contains('dark')).toBe(false)

    dom.click(dom.q<HTMLButtonElement>('[data-view-mode-btn="3d"]'))
    expectSlots(dom.container, ['share-3d-viewport', 'share-right-controls'])
    expect(dom.q('main')?.classList.contains('dark')).toBe(false)
  })

  it('暗夜模式抽屉「方案」栏同步挂载 .dark class（含对比表与签字区），且打开抽屉互斥关闭智控', async () => {
    await renderStage({
      shareToken: 'tok-dark-r2',
      compare: [
        ...COMPARE_QUOTES,
        {
          ...COMPARE_QUOTES[0],
          id: 'q-2',
          title: '尊享全屋智控版',
          total: 4348,
          productTotal: 4348,
          isMain: false,
        },
      ],
    })

    const mainEl = dom.q('main')!
    expect(mainEl.dataset.darkStage).toBe('true')
    expect(mainEl.classList.contains('dark')).toBe(true)

    const iframe = dom.q<HTMLIFrameElement>('iframe')!
    const postMessage = vi.spyOn(iframe.contentWindow!, 'postMessage').mockImplementation(() => {})
    emitTwinReady(iframe)

    const shareRail = dom.slot<HTMLFieldSetElement>('share-right-controls')!
    const smartBtn = actionBtn('toggle-smart-panel')!
    dom.click(smartBtn)
    expect(smartBtn.getAttribute('aria-pressed')).toBe('true')
    expect(shareRail.getAttribute('data-hidden')).toBe('true')

    postMessage.mockClear()
    dom.click(actionBtn('open-decision'))
    expect(smartBtn.getAttribute('aria-pressed')).toBe('false')
    expect(shareRail.getAttribute('data-hidden')).toBe('true')
    expect(shareRail.inert).toBe(true)
    expectPosted(postMessage, { kind: 'eevee:set_smart_panel_open', open: false })

    const drawer = bodySlot('share-proposal-drawer')!
    expect(drawer.classList.contains('dark')).toBe(true)
    expect(drawer.getAttribute('data-dark-chrome')).toBe('true')
    expectSlots(drawer, ['share-compare-table', 'share-decision-checklist', 'share-decision-form'])
    expect(
      drawer.querySelector('[data-slot="share-signature-pad"] [data-theme="light"]'),
    ).not.toBeNull()
  })

  it('单楼层绝不渲染楼层切换器；打开右侧两栏抽屉时右侧控制列平滑隐退，且报价/方案两栏完整无冗余选项', async () => {
    await renderStage({
      shareToken: 'tok-single',
      projectId: 'proj-single',
      data: makeShowcase({ quote: allPendingQuote('待报价清单') }),
      floors: [TWO_FLOORS[0]],
    })

    expect(dom.slot('share-floor-switcher')).toBeNull()
    dom.click(actionBtn('open-drawer'))

    const shareRail = dom.slot<HTMLFieldSetElement>('share-right-controls')
    expect(shareRail?.getAttribute('data-hidden')).toBe('true')
    expect(shareRail?.inert).toBe(true)

    const drawer = bodySlot('share-proposal-drawer')!
    expect(drawer.querySelector('[data-slot="tick-scroll-area"]')).not.toBeNull()
    expectText(
      drawer.querySelector('[data-slot="share-quote-grand-total"]')?.textContent,
      [PENDING_QUOTE_PRICE_BADGE],
      ['¥0'],
    )
    expectText(
      drawer.querySelector('[data-slot="share-quote-pending-section"]')?.textContent,
      ['待定价 · 1 项', '领普墙壁开关 双开'],
      ['¥0.00'],
    )
    expectText(
      drawer.textContent,
      [PENDING_QUOTE_PRICE_NOTE, '导出 / 打印'],
      ['报价版式', '视觉风格'],
    )

    dom.click(drawer.querySelector<HTMLButtonElement>('[data-share-tab="proposal"]'))
    const overview = drawer.querySelector('[data-slot="share-proposal-overview"]')
    expectText(overview?.textContent, ['陈先生', '米家'])
    expect(overview?.querySelector('#decide')).not.toBeNull()
    expect(overview?.querySelector('[data-action="drawer-switch-2d"]')).not.toBeNull()
  })

  it('演示链接（canSubmit=false）不显示「确认意向」也不在方案栏渲染意向提交面板；无 3D 项目直接全屏 2D 展示', async () => {
    await renderStage({
      shareToken: 'demo',
      projectId: 'proj-demo',
      data: makeShowcase({ isDemo: true }),
      canSubmit: false,
      hasTwin3d: false,
      floors: [],
    })

    expectSlots(dom.container, ['share-2d-viewport'], ['share-right-controls'])
    expect(dom.q('iframe')).toBeNull()
    expect(actionBtn('cycle-weather')).toBeNull()
    expect(actionBtn('open-decision')).toBeNull()

    dom.click(actionBtn('open-drawer'))
    dom.click(document.querySelector<HTMLButtonElement>('[data-share-tab="proposal"]'))
    expect(document.querySelector('#decide')).toBeNull()
  })

  it('顶栏「确认意向」直达抽屉方案栏意向确认区', async () => {
    await renderStage({ hasTwin3d: false, floors: [] })
    const decisionBtn = actionBtn('open-decision')!
    expect(decisionBtn).not.toBeNull()
    dom.click(decisionBtn)

    const drawer = bodySlot('share-proposal-drawer')
    expect(drawer?.getAttribute('data-active-tab')).toBe('proposal')
    expect(drawer?.querySelector('#decide')).not.toBeNull()
  })
})

describe('Issue #581 车道 C：密码未解锁阻断、过期屏与 page.tsx 静态红线守卫', () => {
  it('SharedLinkExpired 与 UnlockForm 独立渲染，零方案/价格数据泄露', () => {
    const expiredHtml = renderToStaticMarkup(<SharedLinkExpired />)
    expect(expiredHtml).toContain('这个链接已经过期')
    expect(expiredHtml).not.toMatch(/¥|报价合计|确认意向/)

    const unlockHtml = renderToStaticMarkup(<UnlockForm token="tok-locked-secret" />)
    expectText(unlockHtml, ['这个方案需要访问密码', 'share-unlock-password'])
    expect(unlockHtml).not.toMatch(/¥|西班牙泳池别墅|报价合计|确认意向/)
  })

  it('page.tsx 已彻底移除模板/报价风格切换器，且严格保留过期/密码锁门禁、ICP 备案与横向溢出防护', () => {
    const pageSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/app/(frontend)/share/[token]/page.tsx'),
      'utf8',
    )
    expectText(
      pageSrc,
      ['href={ICP_FILING_URL}', '{ICP_FILING}'],
      ['ProposalShowcase', 'QuoteShowcase', 'ShareTwin3dTabs', 'DOC_STYLES', '业主方案预览'],
    )
    const expiredIdx = pageSrc.indexOf('<SharedLinkExpired')
    const unlockIdx = pageSrc.indexOf('<UnlockForm')
    const stageIdx = pageSrc.indexOf('<ShareImmersiveStage')
    expect(expiredIdx).toBeGreaterThan(-1)
    expect(unlockIdx).toBeGreaterThan(expiredIdx)
    expect(stageIdx).toBeGreaterThan(unlockIdx)
    expect(pageSrc).toMatch(/overflow-x-(clip|hidden)/)
  })
})

describe('Issue #691 P1: 分享页本层设备小计与全屋报价合计严格一致（消灭 ceiling-ap / 多型号少算 ¥699）', () => {
  it('单层项目 ceiling-ap 点位映射到 ap-node 吸顶 AP 报价行时，本层设备小计与全屋报价合计 1 分不差', () => {
    const base = makeSingleFloorShowcase({
      title: '160平大横厅报价',
      sheet: { name: 'source-floorplan' },
      points: [
        pt('p-n2', 'ceiling-ap', 'N2', 0.3, 0.4, '客厅'),
        pt('p-n4', 'ap-node', 'N4', 0.6, 0.3, '主卧'),
        pt('p-n6', 'ap-node', 'N6', 0.8, 0.5, '儿童房'),
        pt('p-k1', 'switch-2', 'K1', 0.2, 0.2, '客厅'),
      ],
      areas: [
        area('a-1', '客厅', 0.1, 0.1, 0.5, 0.6),
        area('a-2', '主卧', 0.5, 0.1, 0.75, 0.6),
        area('a-3', '儿童房', 0.75, 0.1, 0.95, 0.6),
      ],
      lines: [
        showcaseLine('ap-node', 'H3C 小贝 BE3600 吸顶 AP', 'H3C-BE3600-CEILING', 699, {
          unit: '台',
          qty: 3,
          brandName: 'H3C',
          productId: 'prod-h3c-be3600',
        }),
        showcaseLine('switch-2', 'Yeelight 双键开关', 'YL-SW2', 128, {
          brandName: '易来',
          productId: 'prod-sw2',
        }),
      ],
    })

    expectText(
      renderPlanHtml(base),
      ['本层设备小计</span><span class="font-medium tabular-nums">¥2,225</span>'],
      ['未选型'],
    )
    const groups = groupShareQuoteByRoom(base)
    expect(
      groups
        .find((g) => g.roomName === '客厅')
        ?.rows.some((r) => r.sku === 'H3C-BE3600-CEILING' && r.qty === 1),
    ).toBe(true)
    expect(groups.find((g) => g.roomName === '全屋统筹')).toBeUndefined()
    expect(groups.reduce((sum, g) => sum + g.subtotal, 0)).toBe(2225)
  })

  it('同设备类型不同单价型号（带 productId）按实际单价分别汇总，不误用首条报价单价', () => {
    const multiSku = makeSingleFloorShowcase({
      title: '双型号筒灯测试',
      roomCount: 2,
      points: [
        pt('dl-1', 'downlight', 'L1', 0.2, 0.3, '客厅', 'prod-dl-std'),
        pt('dl-2', 'downlight', 'L2', 0.4, 0.3, '客厅', 'prod-dl-std'),
        pt('dl-3', 'downlight', 'L3', 0.7, 0.3, '主卧', 'prod-dl-pro'),
      ],
      lines: [
        showcaseLine('downlight', '标准筒灯', 'DL-STD', 199, {
          unit: '盏',
          qty: 2,
          productId: 'prod-dl-std',
        }),
        showcaseLine('downlight', '高显指防眩筒灯 Pro', 'DL-PRO', 299, {
          unit: '盏',
          productId: 'prod-dl-pro',
        }),
      ],
    })

    expectText(renderPlanHtml(multiSku), [
      '本层设备小计</span><span class="font-medium tabular-nums">¥697</span>',
      '标准筒灯',
      '高显指防眩筒灯 Pro',
    ])
  })

  it('同设备类型「已定价 + 待定价」混排时，pendingByProductId 不被类型兜底截胡，本层小计与悬停价签均准确', () => {
    const mixedPricing = makeSingleFloorShowcase({
      title: '同类型已定价与待定价混排测试',
      points: [
        pt('cam-indoor', 'camera', 'V1', 0.3, 0.4, '客厅', 'prod-indoor-cam'),
        pt('cam-pending', 'camera', 'V2', 0.7, 0.4, '庭院', 'prod-outdoor-0yuan'),
      ],
      areas: [area('a-1', '客厅', 0.1, 0.1, 0.5, 0.6), area('a-2', '庭院', 0.5, 0.1, 0.9, 0.6)],
      lines: [
        showcaseLine('camera', '小米智能摄像机 3 云台版', 'XIAOMI-CAM3-PTZ', 249, {
          unit: '台',
          productId: 'prod-indoor-cam',
        }),
      ],
      pendingPriceLines: [
        {
          type: 'camera',
          name: '定制室外三摄枪机（待报价）',
          sku: 'CUSTOM-OUTDOOR-CAM',
          unit: '台',
          quantity: 1,
          productId: 'prod-outdoor-0yuan',
        },
      ],
    })

    expectText(
      renderPlanHtml(mixedPricing),
      [
        '本层设备小计</span><span class="font-medium tabular-nums">¥249</span>',
        '定制室外三摄枪机（待报价）',
        PENDING_QUOTE_PRICE_BADGE,
      ],
      ['¥498'],
    )

    const panelDom = createDomHarness()
    panelDom.mount()
    try {
      panelDom.renderSync(<PlanDemo data={mixedPricing} />)
      const markers = panelDom.container.querySelectorAll('svg > g')
      expect(markers).toHaveLength(2)
      act(() => {
        markers[1]!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      })
      expectText(
        panelDom.q('#plan-canvas [role="status"]')?.textContent,
        ['定制室外三摄枪机（待报价）', PENDING_QUOTE_PRICE_BADGE],
        ['¥249'],
      )
    } finally {
      panelDom.unmountSync()
    }

    expect(
      groupShareQuoteByRoom(mixedPricing)
        .flatMap((g) => g.rows)
        .find((row) => row.pendingPrice)?.productId,
    ).toBe('prod-outdoor-0yuan')
  })
})
