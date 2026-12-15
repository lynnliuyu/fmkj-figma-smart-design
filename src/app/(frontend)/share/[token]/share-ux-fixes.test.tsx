// @vitest-environment happy-dom
import fs from 'node:fs'
import path from 'node:path'
import * as React from 'react'
import { act } from 'react'
import { createRoot, hydrateRoot } from 'react-dom/client'
import { renderToStaticMarkup, renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('next/image', () => ({
  default: ({ src, alt, className }: { src: string; alt: string; className?: string }) =>
    React.createElement('img', { src, alt, className }),
}))

vi.mock('./actions', () => ({
  submitIntent: vi.fn(async () => ({ ok: true, intentTotal: 34344, deferredCount: 0 })),
  unlockShareLink: vi.fn(async () => ({ ok: false, error: '密码不正确' })),
  isShareUnlocked: vi.fn(async () => false),
}))

import { PlanDemo } from '@/components/landing/plan-demo'
import type { CompanyInfo } from '@/lib/cached-data'
import { DEVICE_TYPES } from '@/lib/device-types'
import type { LandingShowcase } from '@/lib/landing-showcase'
import { PENDING_QUOTE_PRICE_BADGE, PENDING_QUOTE_PRICE_NOTE } from '@/lib/quotes'
import {
  EEVEE_TWIN3D_PROTOCOL_VERSION,
  type EeveeProjectTwinPayload,
  type ShareTwin3dFloorSummary,
} from '@/lib/twin3d-payload'

import { ClientDecisionPanel, type CompareQuote } from './client-decision-panel'
import { SharedLinkExpired } from './share-gate'
import { ShareImmersiveStage } from './share-immersive-stage'
import {
  buildShareTwin3dIframeSrc,
  groupShareQuoteByRoom,
  isAllPendingShareQuote,
  nextShareWeather,
  SHARE_WEATHER_CYCLE,
} from './share-quote-rooms'
import { UnlockForm } from './unlock-form'

const COMPANY: CompanyInfo = {
  name: '繁梦空间',
  slogan: '全屋智能方案 · 设计 · 安装 · 售后',
  phone: '18874232381',
  email: 'hi@fmkj.top',
  address: '杭州市滨江区',
  qrCaption: '扫码添加微信',
  quoteNotes: null,
  contractTerms: null,
  printProductImages: true,
  documentDefaults: {},
  disabledPlugins: [],
  logo: null,
  qrCode: null,
}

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

function makeTwinPayload(sheetId: string): EeveeProjectTwinPayload {
  return {
    projectId: 'proj-villa-1',
    projectName: '西班牙泳池别墅-客户全流程实测',
    sheet: {
      id: sheetId,
      name: sheetId === 'sh-2' ? '二层平面图' : '一层平面图',
      width: 1200,
      height: 800,
    },
    areas: [],
    points: [],
    shell: {
      walls: [],
      openings: [],
    },
  }
}

function makeShowcase(overrides?: Partial<LandingShowcase>): LandingShowcase {
  return {
    isDemo: false,
    project: {
      name: '西班牙泳池别墅-客户全流程实测',
      customer: '陈先生',
      community: '海湾独栋',
      address: '滨海路 88 号',
      platform: '米家',
    },
    sheets: [
      {
        id: 'sh-1',
        name: '一层平面图',
        floor: '一层',
        url: '/demo-plans/gy-1f-light.png',
        points: [
          { id: 'p-1', type: 'switch-2', code: 'K1', rx: 0.3, ry: 0.4, room: '客厅' },
          { id: 'p-2', type: 'ev-charger', code: 'EV1', rx: 0.7, ry: 0.2, room: '车库' },
          { id: 'p-3', type: 'garage-door-ctrl', code: 'Q1', rx: 0.75, ry: 0.25, room: '车库' },
        ],
        areas: [
          { id: 'a-1', name: '客厅', x0: 0.1, y0: 0.1, x1: 0.5, y1: 0.5 },
          { id: 'a-2', name: '车库', x0: 0.6, y0: 0.1, x1: 0.9, y1: 0.5 },
        ],
      },
    ],
    pointCount: 3,
    roomCount: 2,
    quote: {
      title: '西班牙泳池别墅 智能家居报价',
      status: 'draft',
      isFinalized: false,
      lines: [
        {
          type: 'switch-2',
          name: '领普墙壁开关 双开',
          sku: 'LINP-S2',
          unit: '个',
          price: 128,
          qty: 2,
          image: null,
          brandName: '领普',
        },
        {
          type: 'ev-charger',
          name: '智能家充桩 7kW',
          sku: 'EV-7KW',
          unit: '台',
          price: 2999,
          qty: 1,
          image: null,
          brandName: '米家',
        },
      ],
      fees: [{ name: '安装调试费', amount: 800 }],
      discount: 200,
      productTotal: 3255,
      total: 3855,
      quoteCount: 1,
    },
    library: { products: 728, brands: 27 },
    ...overrides,
  }
}

describe('P0-1 /share/[token] 真实项目去误标、缺失图标补齐与零 React #418 水合差异 (#475)', () => {
  it('真实客户项目绝不渲染「示例项目」或 QX-DEMO，且草稿报价绝不渲染绿色「已确认」', () => {
    const data = makeShowcase({ isDemo: false })
    const planHtml = renderToStaticMarkup(React.createElement(PlanDemo, { data }))
    expect(planHtml).not.toContain('示例项目')
    expect(planHtml).not.toContain('已确认')
    expect(planHtml).toContain('草稿')
  })

  it('仅当报价为已确认（accepted / confirmed）或已定稿（isFinalized）时才渲染「已确认」；示例项目仍保留「示例项目」标记', () => {
    const confirmedData = makeShowcase({
      isDemo: false,
      quote: { ...makeShowcase().quote!, status: 'accepted', isFinalized: false },
    })
    const confirmedHtml = renderToStaticMarkup(
      React.createElement(PlanDemo, { data: confirmedData }),
    )
    expect(confirmedHtml).not.toContain('示例项目')
    expect(confirmedHtml).toContain('已确认')

    const finalizedDraft = makeShowcase({
      isDemo: false,
      quote: { ...makeShowcase().quote!, status: 'draft', isFinalized: true },
    })
    expect(renderToStaticMarkup(React.createElement(PlanDemo, { data: finalizedDraft }))).toContain(
      '已确认',
    )

    const demoData = makeShowcase({ isDemo: true })
    const demoHtml = renderToStaticMarkup(React.createElement(PlanDemo, { data: demoData }))
    expect(demoHtml).toContain('示例项目')
  })

  it('全部 36 种设备类型（含 ev-charger 与 garage-door-ctrl）在 public/point-markers/ 均存在合法 SVG 文件', () => {
    const dir = path.join(process.cwd(), 'public', 'point-markers')
    expect(DEVICE_TYPES.some((t) => t.value === 'ev-charger')).toBe(true)
    expect(DEVICE_TYPES.some((t) => t.value === 'garage-door-ctrl')).toBe(true)

    for (const dt of DEVICE_TYPES) {
      const filePath = path.join(dir, `${dt.value}.svg`)
      expect(fs.existsSync(filePath), `缺失点位图标：${filePath}`).toBe(true)
      const svg = fs.readFileSync(filePath, 'utf8')
      expect(svg).toContain('<svg')
      expect(svg).toContain('</svg>')
    }
  })

  it('ClientDecisionPanel 无嵌套 <label>，且 SSR + hydrateRoot 零水合报错（防 React #418）', async () => {
    const element = React.createElement(ClientDecisionPanel, {
      shareToken: 'tok-real-villa',
      quotes: COMPARE_QUOTES,
      companyName: '繁梦空间',
      defaultName: '陈先生',
      canSubmit: true,
    })

    const ssrHtml = renderToString(element)
    const host = document.createElement('div')
    host.innerHTML = ssrHtml
    document.body.append(host)

    // 检查 DOM 中不存在非法嵌套的 <label>（HTML5 非法嵌套会导致 React #418）
    expect(host.querySelector('label label')).toBeNull()

    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const animateSpy = vi.spyOn(Element.prototype, 'animate').mockReturnValue({
      cancel() {},
      finish() {},
      pause() {},
      play() {},
      finished: Promise.resolve(),
    } as unknown as Animation)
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
      if (root) {
        await act(async () => {
          root!.unmount()
        })
      }
      animateSpy.mockRestore()
      consoleErrorSpy.mockRestore()
      host.remove()
    }
  })
})

describe('Issue #581 车道 C：/share/[token] 无框极简重做核心纯函数', () => {
  it('buildShareTwin3dIframeSrc 追加 hud=frameless、token、sheetId 并严格保留 embed=share 与 perm/readonly', () => {
    const sandboxSrc = buildShareTwin3dIframeSrc({
      hostOrigin: 'https://fmkj.top',
      shareToken: 'tok-villa-581',
      shareTitle: '海湾独栋',
      sheetId: 'sh-2',
      readonly: false,
    })
    const sandboxUrl = new URL(sandboxSrc, 'https://fmkj.top')
    expect(sandboxUrl.searchParams.get('embed')).toBe('share')
    expect(sandboxUrl.searchParams.get('hud')).toBe('frameless')
    expect(sandboxUrl.searchParams.get('token')).toBe('tok-villa-581')
    expect(sandboxUrl.searchParams.get('sheetId')).toBe('sh-2')
    expect(sandboxUrl.searchParams.get('perm')).toBe('sandbox')
    expect(sandboxUrl.searchParams.get('readonly')).toBeNull()

    const readonlySrc = buildShareTwin3dIframeSrc({
      hostOrigin: 'https://fmkj.top',
      shareToken: 'tok-villa-581',
      sheetId: 'sh-1',
      readonly: true,
    })
    const readonlyUrl = new URL(readonlySrc, 'https://fmkj.top')
    expect(readonlyUrl.searchParams.get('hud')).toBe('frameless')
    expect(readonlyUrl.searchParams.get('perm')).toBe('view')
    expect(readonlyUrl.searchParams.get('readonly')).toBe('1')
  })

  it('天气一键循环严格遵循 晴 → 阴 → 雨 → 雪 → 晴', () => {
    const seq = [SHARE_WEATHER_CYCLE[0]]
    for (let i = 0; i < 4; i++) {
      seq.push(nextShareWeather(seq[seq.length - 1]))
    }
    expect(seq.map((w) => w.label)).toEqual(['晴', '阴', '雨', '雪', '晴'])
  })

  it('groupShareQuoteByRoom 按房间分组并把未落图余量归入全屋统筹，且绝不把待报价折算为 ¥0', () => {
    const data = makeShowcase({
      quote: {
        ...makeShowcase().quote!,
        pendingPriceLines: [
          {
            type: 'garage-door-ctrl',
            name: '智能车库门控制器',
            sku: 'GD-01',
            unit: '套',
            quantity: 1,
          },
        ],
      },
    })
    const groups = groupShareQuoteByRoom(data)
    expect(groups.map((g) => g.roomName)).toEqual(['客厅', '车库', '全屋统筹'])
    // 客厅 1 个 switch-2（¥128），剩余 1 个归入全屋统筹（¥128），车库 1 台充电桩（¥2999）+ 1 套待报价车库门
    expect(groups[0].subtotal).toBe(128)
    expect(groups[1].subtotal).toBe(2999)
    expect(groups[1].hasPendingPrice).toBe(true)
    expect(groups[1].rows.some((r) => r.pendingPrice && r.subtotal === null)).toBe(true)
    expect(groups[2].subtotal).toBe(128)

    const allPending = makeShowcase({
      quote: {
        title: '待定价报价',
        status: 'draft',
        lines: [],
        pendingPriceLines: [
          { type: 'switch-2', name: '领普墙壁开关 双开', sku: 'LINP-S2', unit: '个', quantity: 2 },
        ],
        fees: [],
        discount: 0,
        productTotal: 0,
        total: 0,
        quoteCount: 1,
      },
    })
    expect(isAllPendingShareQuote(allPending.quote)).toBe(true)
  })
})

describe('Issue #581 车道 C：ShareImmersiveStage 全无框交互、两栏抽屉与安全红线', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>
  let fetchMock: ReturnType<typeof vi.fn>
  const dom = (
    window as unknown as {
      happyDOM: {
        settings: { fetch: { interceptor: unknown } }
      }
    }
  ).happyDOM
  const originalFetchInterceptor = dom.settings.fetch.interceptor

  beforeEach(() => {
    dom.settings.fetch.interceptor = {
      async beforeAsyncRequest({
        request,
        window: iframeWindow,
      }: {
        request: Request
        window: { Response: typeof Response }
      }) {
        if (new URL(request.url).pathname === '/twin-3d/index.html') {
          return new iframeWindow.Response('<!doctype html><html lang="zh-CN"></html>')
        }
      },
    }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(((type: string) => {
      if (type === 'webgl2') {
        return { getExtension: () => ({ loseContext: () => {} }) }
      }
      return null
    }) as unknown as typeof HTMLCanvasElement.prototype.getContext)
    vi.spyOn(Element.prototype, 'animate').mockReturnValue({
      cancel() {},
      finish() {},
      pause() {},
      play() {},
      finished: Promise.resolve(),
    } as unknown as Animation)

    fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString()
      const parsed = new URL(url, window.location.origin)
      const sid = parsed.searchParams.get('sheetId') ?? 'sh-1'
      const floors = url.includes('tok-single') ? [TWO_FLOORS[0]] : TWO_FLOORS
      return new Response(
        JSON.stringify({
          ok: true,
          activeSheetId: sid,
          floors,
          project: makeTwinPayload(sid),
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    })
    vi.stubGlobal('fetch', fetchMock)

    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    dom.settings.fetch.interceptor = originalFetchInterceptor
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  async function flushMicrotasks() {
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
    })
  }

  function emitTwinReady(iframe: HTMLIFrameElement, planId = '__eevee_client_standby__') {
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: window.location.origin,
          source: iframe.contentWindow!,
          data: {
            protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
            kind: 'twin:ready',
            planId,
            entityCount: 24,
          },
        }),
      )
    })
  }

  it('有 3D 项目：默认全屏 3D + hud=frameless、无模板/样式选项、一键切天气、右侧时间/场景、多楼层切层与 2D/3D 切换', async () => {
    const data = makeShowcase()
    await act(async () => {
      root.render(
        React.createElement(ShareImmersiveStage, {
          shareToken: 'tok-real-villa',
          projectId: 'proj-villa-1',
          data,
          company: COMPANY,
          compare: COMPARE_QUOTES,
          canSubmit: true,
          hasTwin3d: true,
          floors: TWO_FLOORS,
          readonly3d: true,
          footerSlot: React.createElement('span', null, '繁梦空间 · 18874232381'),
        }),
      )
    })
    await flushMicrotasks()

    // 1. 绝无设计师模板/版式/风格选项与旧「业主方案预览」徽标
    expect(container.textContent).not.toContain('业主方案预览')
    expect(container.textContent).not.toContain('报价版式')
    expect(container.textContent).not.toContain('视觉风格')
    expect(container.textContent).not.toContain('QX-DEMO')
    expect(container.textContent).not.toContain('示例项目')

    // 2. iframe 带 hud=frameless、embed=share、token、sheetId、perm=view、readonly=1
    const iframe = container.querySelector('iframe')!
    expect(iframe).not.toBeNull()
    const iframeUrl = new URL(iframe.getAttribute('src')!, window.location.origin)
    expect(iframeUrl.searchParams.get('embed')).toBe('share')
    expect(iframeUrl.searchParams.get('hud')).toBe('frameless')
    expect(iframeUrl.searchParams.get('token')).toBe('tok-real-villa')
    expect(iframeUrl.searchParams.get('sheetId')).toBe('sh-1')
    expect(iframeUrl.searchParams.get('perm')).toBe('view')
    expect(iframeUrl.searchParams.get('readonly')).toBe('1')

    let postMessage = vi.spyOn(iframe.contentWindow!, 'postMessage').mockImplementation(() => {})
    emitTwinReady(iframe)

    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({
        protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
        kind: 'eevee:init_from_project',
        embedMode: 'share',
      }),
      window.location.origin,
    )

    // 3. 顶栏天气一键点击直接循环切换（晴 → 阴 → 雨 → 雪 → 晴），无下拉弹层
    const weatherBtn = container.querySelector<HTMLButtonElement>('[data-action="cycle-weather"]')!
    expect(weatherBtn.textContent?.trim()).toBe('晴')
    act(() => weatherBtn.click())
    expect(weatherBtn.textContent?.trim()).toBe('阴')
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'eevee:set_theme', weather: 'cloudy' }),
      window.location.origin,
    )
    act(() => weatherBtn.click())
    expect(weatherBtn.textContent?.trim()).toBe('雨')
    act(() => weatherBtn.click())
    expect(weatherBtn.textContent?.trim()).toBe('雪')
    act(() => weatherBtn.click())
    expect(weatherBtn.textContent?.trim()).toBe('晴')

    // 4. 右侧边缘控制列：时间（24h 滑块 + 4 时段快捷项）与场景，Esc 可关闭，切日间翻浅色主题
    const timeBtn = container.querySelector<HTMLButtonElement>('[data-picker="time"] button')!
    act(() => timeBtn.click())
    const solarPopover = container.querySelector('[data-slot="solar-time-popover"]')
    expect(solarPopover).not.toBeNull()
    expect(solarPopover?.querySelector('[role="slider"]')).not.toBeNull()
    expect(solarPopover?.querySelectorAll('[role="option"]')).toHaveLength(4)

    // Esc 关闭浮层
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(container.querySelector('[data-slot="solar-time-popover"]')).toBeNull()

    // 重新打开并点选日间 -> 深色舞台切浅色
    act(() => timeBtn.click())
    act(() => {
      container
        .querySelector<HTMLElement>('[data-slot="solar-time-popover"] [data-value="day"]')!
        .click()
    })
    expect(container.querySelector('main')?.dataset.darkStage).toBe('false')
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'eevee:set_theme', theme: 'sunny', solarHour: 11.2 }),
      window.location.origin,
    )

    // 场景取消折叠（#595）：5 套标准场景直接常驻展示，点击即切 3D 场景并顺手收起时间浮层
    expect(container.querySelector('[data-slot="scene-popover"]')).toBeNull()
    expect(container.querySelector('[data-picker="scene"] [aria-haspopup="listbox"]')).toBeNull()
    const shareSceneBtns = container.querySelectorAll<HTMLButtonElement>(
      '[data-slot="share-right-controls"] [data-slot="scene-list"] button',
    )
    expect(shareSceneBtns).toHaveLength(5)
    expect(Array.from(shareSceneBtns, (btn) => btn.textContent?.trim())).toEqual([
      '归家欢迎',
      '亲友会客',
      '家庭影院',
      '柔和起夜',
      '离家布防',
    ])
    expect(shareSceneBtns[0].getAttribute('aria-pressed')).toBe('true')

    // 打开时间浮层后直接点场景「家庭影院」：顺手收起时间浮层并切场景
    act(() => timeBtn.click())
    expect(container.querySelector('[data-slot="solar-time-popover"]')).not.toBeNull()
    act(() => {
      container
        .querySelector<HTMLButtonElement>('[data-slot="scene-list"] [data-value="cinema"]')!
        .click()
    })
    expect(container.querySelector('[data-slot="solar-time-popover"]')).toBeNull()
    expect(
      container
        .querySelector('[data-slot="scene-list"] [data-value="cinema"]')
        ?.getAttribute('aria-pressed'),
    ).toBe('true')
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'eevee:set_scene', sceneId: 'cinema' }),
      window.location.origin,
    )

    // 5. 多楼层切换（1F -> 2F）
    const floor2Btn = container.querySelector<HTMLButtonElement>('[data-floor-select="sh-2"]')!
    expect(floor2Btn).not.toBeNull()
    await act(async () => {
      floor2Btn.click()
    })
    await flushMicrotasks()
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/share/tok-real-villa/twin-3d/data?sheetId=sh-2',
      expect.objectContaining({ cache: 'no-store' }),
    )
    expect(
      new URL(
        container.querySelector('iframe')!.getAttribute('src')!,
        window.location.origin,
      ).searchParams.get('sheetId'),
    ).toBe('sh-2')

    // 切层后新 iframe 就绪，继续测右侧三合一纵列（#589 智控 · 时间 · 场景）与协议联动
    const floor2Iframe = container.querySelector('iframe')!
    postMessage = vi.spyOn(floor2Iframe.contentWindow!, 'postMessage').mockImplementation(() => {})
    emitTwinReady(floor2Iframe)
    const railItems = Array.from(
      container.querySelectorAll('[data-slot="share-right-controls"] .share-rail-item'),
    )
    expect(railItems.map((el) => el.getAttribute('data-picker'))).toEqual([
      'smart-panel',
      'time',
      'scene',
    ])
    const smartBtn = container.querySelector<HTMLButtonElement>(
      '[data-action="toggle-smart-panel"]',
    )!
    expect(smartBtn).not.toBeNull()
    expect(smartBtn.getAttribute('aria-pressed')).toBe('false')

    // 先打开时间浮层，再点智控：互斥关闭时间浮层并发送 set_smart_panel_open + 兼容回退
    act(() => timeBtn.click())
    expect(container.querySelector('[data-slot="solar-time-popover"]')).not.toBeNull()
    postMessage.mockClear()
    act(() => smartBtn.click())
    expect(container.querySelector('[data-slot="solar-time-popover"]')).toBeNull()
    expect(smartBtn.getAttribute('aria-pressed')).toBe('true')
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'eevee:set_smart_panel_open', open: true }),
      window.location.origin,
    )
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'eevee:toggle_smart_panel', collapsed: false }),
      window.location.origin,
    )

    // 按 Esc 关闭智控并发送 open: false
    postMessage.mockClear()
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(smartBtn.getAttribute('aria-pressed')).toBe('false')
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'eevee:set_smart_panel_open', open: false }),
      window.location.origin,
    )

    // 监听 iframe 回传 eevee:smart_panel_state 同步激活下划线状态；点时间按钮互斥关闭智控
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: window.location.origin,
          source: floor2Iframe.contentWindow!,
          data: {
            protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
            kind: 'eevee:smart_panel_state',
            open: true,
          },
        }),
      )
    })
    expect(smartBtn.getAttribute('aria-pressed')).toBe('true')
    postMessage.mockClear()
    act(() => timeBtn.click())
    expect(smartBtn.getAttribute('aria-pressed')).toBe('false')
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'eevee:set_smart_panel_open', open: false }),
      window.location.origin,
    )

    // 7. 2D / 3D 无框切换：切 2D 发送 smart open: false 并隐藏天气与右侧列并渲染 PlanDemo，再切回 3D
    act(() => smartBtn.click())
    expect(smartBtn.getAttribute('aria-pressed')).toBe('true')
    postMessage.mockClear()
    const btn2d = container.querySelector<HTMLButtonElement>('[data-view-mode-btn="2d"]')!
    act(() => btn2d.click())
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'eevee:set_smart_panel_open', open: false }),
      window.location.origin,
    )
    expect(container.querySelector('[data-slot="share-2d-viewport"]')).not.toBeNull()
    expect(container.querySelector('[data-slot="share-right-controls"]')).toBeNull()
    expect(container.querySelector('[data-action="cycle-weather"]')).toBeNull()
    expect(container.querySelector('main')?.classList.contains('dark')).toBe(false)

    const btn3d = container.querySelector<HTMLButtonElement>('[data-view-mode-btn="3d"]')!
    act(() => btn3d.click())
    expect(container.querySelector('[data-slot="share-3d-viewport"]')).not.toBeNull()
    expect(container.querySelector('[data-slot="share-right-controls"]')).not.toBeNull()
    expect(container.querySelector('main')?.classList.contains('dark')).toBe(false)
  })

  it('暗夜模式抽屉「方案」栏同步挂载 .dark class（含对比表与签字区），且打开抽屉互斥关闭智控', async () => {
    const compareTwo: CompareQuote[] = [
      ...COMPARE_QUOTES,
      {
        id: 'q-2',
        title: '尊享全屋智控版',
        total: 4348,
        productTotal: 4348,
        feeTotal: 0,
        discount: 0,
        isMain: false,
        lines: COMPARE_QUOTES[0].lines,
      },
    ]
    await act(async () => {
      root.render(
        React.createElement(ShareImmersiveStage, {
          shareToken: 'tok-dark-r2',
          projectId: 'proj-villa-1',
          data: makeShowcase(),
          company: COMPANY,
          compare: compareTwo,
          canSubmit: true,
          hasTwin3d: true,
          floors: TWO_FLOORS,
        }),
      )
    })
    await flushMicrotasks()

    const mainEl = container.querySelector('main')!
    expect(mainEl.dataset.darkStage).toBe('true')
    expect(mainEl.classList.contains('dark')).toBe(true)

    const iframe = container.querySelector('iframe')!
    let postMessage = vi.spyOn(iframe.contentWindow!, 'postMessage').mockImplementation(() => {})
    emitTwinReady(iframe)

    const smartBtn = container.querySelector<HTMLButtonElement>(
      '[data-action="toggle-smart-panel"]',
    )!
    act(() => smartBtn.click())
    expect(smartBtn.getAttribute('aria-pressed')).toBe('true')

    postMessage.mockClear()
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-action="open-decision"]')!.click()
    })
    expect(smartBtn.getAttribute('aria-pressed')).toBe('false')
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'eevee:set_smart_panel_open', open: false }),
      window.location.origin,
    )

    const drawer = document.querySelector('[data-slot="share-proposal-drawer"]')!
    expect(drawer.classList.contains('dark')).toBe(true)
    expect(drawer.getAttribute('data-dark-chrome')).toBe('true')
    expect(drawer.querySelector('[data-slot="share-compare-table"]')).not.toBeNull()
    expect(drawer.querySelector('[data-slot="share-decision-checklist"]')).not.toBeNull()
    expect(drawer.querySelector('[data-slot="share-decision-form"]')).not.toBeNull()
    expect(
      drawer.querySelector('[data-slot="share-signature-pad"] [data-theme="light"]'),
    ).not.toBeNull()
  })

  it('单楼层绝不渲染楼层切换器；打开右侧两栏抽屉时右侧控制列平滑隐退，且报价/方案两栏完整无冗余选项', async () => {
    const allPendingData = makeShowcase({
      quote: {
        title: '待报价清单',
        status: 'draft',
        isFinalized: false,
        lines: [],
        pendingPriceLines: [
          { type: 'switch-2', name: '领普墙壁开关 双开', sku: 'LINP-S2', unit: '个', quantity: 2 },
        ],
        fees: [],
        discount: 0,
        productTotal: 0,
        total: 0,
        quoteCount: 1,
      },
    })

    await act(async () => {
      root.render(
        React.createElement(ShareImmersiveStage, {
          shareToken: 'tok-single',
          projectId: 'proj-single',
          data: allPendingData,
          company: COMPANY,
          compare: COMPARE_QUOTES,
          canSubmit: true,
          hasTwin3d: true,
          floors: [TWO_FLOORS[0]],
        }),
      )
    })
    await flushMicrotasks()

    // 单楼层绝不渲染多余楼层按钮
    expect(container.querySelector('[data-slot="share-floor-switcher"]')).toBeNull()

    // 打开「报价 / 方案」抽屉
    const openBtn = container.querySelector<HTMLButtonElement>('[data-action="open-drawer"]')!
    act(() => openBtn.click())

    // 右侧控制列平滑隐退并置 inert
    const shareRail = container.querySelector<HTMLFieldSetElement>(
      '[data-slot="share-right-controls"]',
    )
    expect(shareRail?.getAttribute('data-hidden')).toBe('true')
    expect(shareRail?.inert).toBe(true)

    const drawer = document.querySelector('[data-slot="share-proposal-drawer"]')
    expect(drawer).not.toBeNull()
    expect(drawer?.querySelector('[data-slot="tick-scroll-area"]')).not.toBeNull()

    // 栏 1「报价」：全部待报价绝不算成 ¥0，显示 PENDING_QUOTE_PRICE_BADGE 与 NOTE，且单列待定价区，含导出按钮，无风格/版式选项
    const totalEl = drawer?.querySelector('[data-slot="share-quote-grand-total"]')
    expect(totalEl?.textContent).toContain(PENDING_QUOTE_PRICE_BADGE)
    expect(totalEl?.textContent).not.toContain('¥0')
    expect(drawer?.textContent).toContain(PENDING_QUOTE_PRICE_NOTE)
    const pendingCard = drawer?.querySelector('[data-slot="share-quote-pending-section"]')
    expect(pendingCard).not.toBeNull()
    expect(pendingCard?.textContent).toContain('待定价 · 1 项')
    expect(pendingCard?.textContent).toContain('领普墙壁开关 双开')
    expect(pendingCard?.textContent).not.toContain('¥0.00')
    expect(drawer?.textContent).toContain('导出 / 打印')
    expect(drawer?.textContent).not.toContain('报价版式')
    expect(drawer?.textContent).not.toContain('视觉风格')

    // 切换到栏 2「方案」：包含只读概览、2D 入口与 ClientDecisionPanel，无模板/主题选项
    const proposalTab = drawer!.querySelector<HTMLButtonElement>('[data-share-tab="proposal"]')!
    act(() => proposalTab.click())
    const overview = drawer?.querySelector('[data-slot="share-proposal-overview"]')
    expect(overview).not.toBeNull()
    expect(overview?.textContent).toContain('陈先生')
    expect(overview?.textContent).toContain('米家')
    expect(overview?.querySelector('#decide')).not.toBeNull()
    expect(overview?.querySelector('[data-action="drawer-switch-2d"]')).not.toBeNull()
  })

  it('演示链接（canSubmit=false）不显示「确认意向」也不在方案栏渲染意向提交面板；无 3D 项目直接全屏 2D 展示', async () => {
    const data = makeShowcase({ isDemo: true })
    await act(async () => {
      root.render(
        React.createElement(ShareImmersiveStage, {
          shareToken: 'demo',
          projectId: 'proj-demo',
          data,
          company: COMPANY,
          compare: COMPARE_QUOTES,
          canSubmit: false,
          hasTwin3d: false,
          floors: [],
        }),
      )
    })

    // 无 3D 时直接全屏 2D 点位图，无 3D 专属控件
    expect(container.querySelector('[data-slot="share-2d-viewport"]')).not.toBeNull()
    expect(container.querySelector('iframe')).toBeNull()
    expect(container.querySelector('[data-action="cycle-weather"]')).toBeNull()
    expect(container.querySelector('[data-slot="share-right-controls"]')).toBeNull()

    // 演示链接绝不显示「确认意向」
    expect(container.querySelector('[data-action="open-decision"]')).toBeNull()

    // 打开抽屉切到「方案」栏也不渲染 ClientDecisionPanel
    act(() => {
      container.querySelector<HTMLButtonElement>('[data-action="open-drawer"]')!.click()
    })
    const proposalTab = document.querySelector<HTMLButtonElement>('[data-share-tab="proposal"]')!
    act(() => proposalTab.click())
    expect(document.querySelector('#decide')).toBeNull()
  })

  it('顶栏「确认意向」直达抽屉方案栏意向确认区', async () => {
    const data = makeShowcase()
    await act(async () => {
      root.render(
        React.createElement(ShareImmersiveStage, {
          shareToken: 'tok-real-villa',
          projectId: 'proj-villa-1',
          data,
          company: COMPANY,
          compare: COMPARE_QUOTES,
          canSubmit: true,
          hasTwin3d: false,
          floors: [],
        }),
      )
    })

    const decisionBtn = container.querySelector<HTMLButtonElement>('[data-action="open-decision"]')!
    expect(decisionBtn).not.toBeNull()
    act(() => decisionBtn.click())

    const drawer = document.querySelector('[data-slot="share-proposal-drawer"]')
    expect(drawer?.getAttribute('data-active-tab')).toBe('proposal')
    expect(drawer?.querySelector('#decide')).not.toBeNull()
  })
})

describe('Issue #581 车道 C：密码未解锁阻断、过期屏与 page.tsx 静态红线守卫', () => {
  it('SharedLinkExpired 与 UnlockForm 独立渲染，零方案/价格数据泄露', () => {
    const expiredHtml = renderToStaticMarkup(React.createElement(SharedLinkExpired))
    expect(expiredHtml).toContain('这个链接已经过期')
    expect(expiredHtml).not.toMatch(/¥|报价合计|确认意向/)

    const unlockHtml = renderToStaticMarkup(
      React.createElement(UnlockForm, { token: 'tok-locked-secret' }),
    )
    expect(unlockHtml).toContain('这个方案需要访问密码')
    expect(unlockHtml).toContain('share-unlock-password')
    expect(unlockHtml).not.toMatch(/¥|西班牙泳池别墅|报价合计|确认意向/)
  })

  it('page.tsx 已彻底移除模板/报价风格切换器，且严格保留过期/密码锁门禁、ICP 备案与横向溢出防护', () => {
    const pageSrc = fs.readFileSync(
      path.join(process.cwd(), 'src/app/(frontend)/share/[token]/page.tsx'),
      'utf8',
    )
    expect(pageSrc).not.toContain('ProposalShowcase')
    expect(pageSrc).not.toContain('QuoteShowcase')
    expect(pageSrc).not.toContain('ShareTwin3dTabs')
    expect(pageSrc).not.toContain('DOC_STYLES')
    expect(pageSrc).not.toContain('业主方案预览')

    // 门禁必须在渲染 ShareImmersiveStage 之前执行
    const expiredIdx = pageSrc.indexOf('<SharedLinkExpired')
    const unlockIdx = pageSrc.indexOf('<UnlockForm')
    const stageIdx = pageSrc.indexOf('<ShareImmersiveStage')
    expect(expiredIdx).toBeGreaterThan(-1)
    expect(unlockIdx).toBeGreaterThan(expiredIdx)
    expect(stageIdx).toBeGreaterThan(unlockIdx)

    // check:stakes 关键红线
    expect(pageSrc).toContain('href={ICP_FILING_URL}')
    expect(pageSrc).toContain('{ICP_FILING}')
    expect(pageSrc).toMatch(/overflow-x-(clip|hidden)/)
  })
})

describe('Issue #691 P1: 分享页本层设备小计与全屋报价合计严格一致（消灭 ceiling-ap / 多型号少算 ¥699）', () => {
  it('单层项目 ceiling-ap 点位映射到 ap-node 吸顶 AP 报价行时，本层设备小计与全屋报价合计 1 分不差', () => {
    const base = makeShowcase({
      sheets: [
        {
          id: 'sh-1',
          name: 'source-floorplan',
          floor: '一层',
          url: '/demo-plans/gy-1f-light.png',
          points: [
            // 客厅 N2 为 ceiling-ap，主卧 N4 / 儿童房 N6 为 ap-node，报价单聚合在 ap-node 行 qty=3（¥699）
            { id: 'p-n2', type: 'ceiling-ap', code: 'N2', rx: 0.3, ry: 0.4, room: '客厅' },
            { id: 'p-n4', type: 'ap-node', code: 'N4', rx: 0.6, ry: 0.3, room: '主卧' },
            { id: 'p-n6', type: 'ap-node', code: 'N6', rx: 0.8, ry: 0.5, room: '儿童房' },
            { id: 'p-k1', type: 'switch-2', code: 'K1', rx: 0.2, ry: 0.2, room: '客厅' },
          ],
          areas: [
            { id: 'a-1', name: '客厅', x0: 0.1, y0: 0.1, x1: 0.5, y1: 0.6 },
            { id: 'a-2', name: '主卧', x0: 0.5, y0: 0.1, x1: 0.75, y1: 0.6 },
            { id: 'a-3', name: '儿童房', x0: 0.75, y0: 0.1, x1: 0.95, y1: 0.6 },
          ],
        },
      ],
      pointCount: 4,
      roomCount: 3,
      quote: {
        title: '160平大横厅报价',
        status: 'draft',
        isFinalized: false,
        lines: [
          {
            type: 'ap-node',
            name: 'H3C 小贝 BE3600 吸顶 AP',
            sku: 'H3C-BE3600-CEILING',
            unit: '台',
            price: 699,
            qty: 3,
            image: null,
            brandName: 'H3C',
            productId: 'prod-h3c-be3600',
          },
          {
            type: 'switch-2',
            name: 'Yeelight 双键开关',
            sku: 'YL-SW2',
            unit: '个',
            price: 128,
            qty: 1,
            image: null,
            brandName: '易来',
            productId: 'prod-sw2',
          },
        ],
        fees: [],
        discount: 0,
        productTotal: 2225, // 699 * 3 + 128 = 2225
        total: 2225,
        quoteCount: 1,
      },
    })

    // 即使点位未显式携带 productId，也能通过兼容设备类型（ceiling-ap → ap-node 吸顶款）精准命中 ¥699
    const htmlWithoutPid = renderToStaticMarkup(React.createElement(PlanDemo, { data: base }))
    expect(htmlWithoutPid).toContain(
      '本层设备小计</span><span class="font-medium tabular-nums">¥2,225</span>',
    )
    expect(htmlWithoutPid).not.toContain('未选型')

    // 按房间归属聚合时，客厅的 ceiling-ap 也准确分配到「客厅」而不是掉进「全屋统筹」
    const groups = groupShareQuoteByRoom(base)
    const living = groups.find((g) => g.roomName === '客厅')
    expect(living?.rows.some((r) => r.sku === 'H3C-BE3600-CEILING' && r.qty === 1)).toBe(true)
    expect(groups.find((g) => g.roomName === '全屋统筹')).toBeUndefined()
    expect(groups.reduce((sum, g) => sum + g.subtotal, 0)).toBe(2225)
  })

  it('同设备类型不同单价型号（带 productId）按实际单价分别汇总，不误用首条报价单价', () => {
    const multiSku = makeShowcase({
      sheets: [
        {
          id: 'sh-1',
          name: '一层',
          floor: '一层',
          url: '/demo-plans/gy-1f-light.png',
          points: [
            {
              id: 'dl-1',
              type: 'downlight',
              code: 'L1',
              rx: 0.2,
              ry: 0.3,
              room: '客厅',
              productId: 'prod-dl-std',
            },
            {
              id: 'dl-2',
              type: 'downlight',
              code: 'L2',
              rx: 0.4,
              ry: 0.3,
              room: '客厅',
              productId: 'prod-dl-std',
            },
            {
              id: 'dl-3',
              type: 'downlight',
              code: 'L3',
              rx: 0.7,
              ry: 0.3,
              room: '主卧',
              productId: 'prod-dl-pro',
            },
          ],
          areas: [],
        },
      ],
      pointCount: 3,
      roomCount: 2,
      quote: {
        title: '双型号筒灯测试',
        status: 'draft',
        lines: [
          {
            type: 'downlight',
            name: '标准筒灯',
            sku: 'DL-STD',
            unit: '盏',
            price: 199,
            qty: 2,
            image: null,
            productId: 'prod-dl-std',
          },
          {
            type: 'downlight',
            name: '高显指防眩筒灯 Pro',
            sku: 'DL-PRO',
            unit: '盏',
            price: 299,
            qty: 1,
            image: null,
            productId: 'prod-dl-pro',
          },
        ],
        fees: [],
        discount: 0,
        productTotal: 697, // 199 * 2 + 299 * 1 = 697
        total: 697,
        quoteCount: 1,
      },
    })

    const html = renderToStaticMarkup(React.createElement(PlanDemo, { data: multiSku }))
    expect(html).toContain('本层设备小计</span><span class="font-medium tabular-nums">¥697</span>')
    expect(html).toContain('标准筒灯')
    expect(html).toContain('高显指防眩筒灯 Pro')
  })

  it('同设备类型「已定价 + 待定价」混排时，pendingByProductId 不被类型兜底截胡，本层小计与悬停价签均准确', () => {
    const mixedPricing = makeShowcase({
      sheets: [
        {
          id: 'sh-1',
          name: '一层',
          floor: '一层',
          url: '/demo-plans/gy-1f-light.png',
          points: [
            {
              id: 'cam-indoor',
              type: 'camera',
              code: 'V1',
              rx: 0.3,
              ry: 0.4,
              room: '客厅',
              productId: 'prod-indoor-cam',
            },
            {
              id: 'cam-pending',
              type: 'camera',
              code: 'V2',
              rx: 0.7,
              ry: 0.4,
              room: '庭院',
              productId: 'prod-outdoor-0yuan',
            },
          ],
          areas: [
            { id: 'a-1', name: '客厅', x0: 0.1, y0: 0.1, x1: 0.5, y1: 0.6 },
            { id: 'a-2', name: '庭院', x0: 0.5, y0: 0.1, x1: 0.9, y1: 0.6 },
          ],
        },
      ],
      pointCount: 2,
      roomCount: 2,
      quote: {
        title: '同类型已定价与待定价混排测试',
        status: 'draft',
        lines: [
          {
            type: 'camera',
            name: '小米智能摄像机 3 云台版',
            sku: 'XIAOMI-CAM3-PTZ',
            unit: '台',
            price: 249,
            qty: 1,
            image: null,
            productId: 'prod-indoor-cam',
          },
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
        fees: [],
        discount: 0,
        productTotal: 249,
        total: 249,
        quoteCount: 1,
      },
    })

    // 1. 静态渲染：本层设备小计严格等于 quote.productTotal（¥249，绝不虚增为 ¥498），且待定价行正常显示待报价徽标
    const html = renderToStaticMarkup(React.createElement(PlanDemo, { data: mixedPricing }))
    expect(html).toContain('本层设备小计</span><span class="font-medium tabular-nums">¥249</span>')
    expect(html).not.toContain('¥498')
    expect(html).toContain('定制室外三摄枪机（待报价）')
    expect(html).toContain(PENDING_QUOTE_PRICE_BADGE)

    // 2. 交互验证：点击待定价点位 V2 时，悬浮价签展示待定价机型而非错显室内机 ¥249
    const host = document.createElement('div')
    document.body.append(host)
    const r = createRoot(host)
    try {
      act(() => {
        r.render(React.createElement(PlanDemo, { data: mixedPricing }))
      })
      const markers = host.querySelectorAll('svg > g')
      expect(markers).toHaveLength(2)
      act(() => {
        markers[1]!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      })
      const ticket = host.querySelector('#plan-canvas [role="status"]')
      expect(ticket?.textContent).toContain('定制室外三摄枪机（待报价）')
      expect(ticket?.textContent).toContain(PENDING_QUOTE_PRICE_BADGE)
      expect(ticket?.textContent).not.toContain('¥249')
    } finally {
      act(() => r.unmount())
      host.remove()
    }

    // 3. groupShareQuoteByRoom 待定价行透传 productId
    const groups = groupShareQuoteByRoom(mixedPricing)
    const pendingRow = groups.flatMap((g) => g.rows).find((row) => row.pendingPrice)
    expect(pendingRow?.productId).toBe('prod-outdoor-0yuan')
  })
})
