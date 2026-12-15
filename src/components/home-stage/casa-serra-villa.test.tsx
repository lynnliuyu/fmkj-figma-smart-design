// @vitest-environment happy-dom
import { act } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { EEVEE_TWIN3D_PROTOCOL_VERSION } from '@/lib/twin3d-payload'
import * as fx from '@/test-utils/ui-fixtures'
import { CasaSerraHome } from './casa-serra-home'
import { resolveHomeDemo } from './villa-stage-data'

const VILLA = 'villa_garage_180'
const RESIDENCE = 'reference_residence_110'
const HOME_PROPS = {
  desktopAllowed: false,
  desktopReleases: fx.UNRELEASED_DESKTOP_MANIFEST,
} as const
const NO_PRICES = /29,?535|50,?203|参考预算|¥/
const TIME_BTN = 'header [data-picker="time"] .gallery-select'
const SMART_BTN = '.gallery-rail [data-action="smart-control-toggle"]'
const DRAWER_BTN = '[aria-haspopup="dialog"]'
const PLAY_BTN = '[aria-label="自动播放"]'

const send = (frame: HTMLIFrameElement, data: object | string) =>
  act(() =>
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        source: frame.contentWindow!,
        data: {
          protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
          ...(typeof data === 'string' ? fx.kv(data) : data),
        },
      }),
    ),
  )
const ready = (frame: HTMLIFrameElement, planId = VILLA) =>
  send(frame, `kind=twin:ready|planId=${planId}|entityCount=#58`)
const loadingDone = (frame: HTMLIFrameElement, percent = 100, done = true) =>
  send(
    frame,
    `kind=twin:loading_progress|totalCount=#12|totalBytes=#120000|percent=#${percent}|done=${done}|stage=${done ? '3D 空间准备就绪' : '正在载入建筑与软装 3D 资产…'}|loadedCount=#${done ? 12 : 6}|loadedBytes=#${done ? 120000 : 60000}`,
  )
const tick = (ms: number) => act(() => vi.advanceTimersByTime(ms))
const settleOpening = (frame: HTMLIFrameElement, planId = VILLA) => (
  ready(frame, planId),
  loadingDone(frame),
  tick(4400)
)
const spyPost = (frame: HTMLIFrameElement) =>
  vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {})
const sentOf = (pm: ReturnType<typeof spyPost>, kind: string) =>
  pm.mock.calls.map(([m]) => m).filter((m) => m?.kind === kind)
const progressOf = (pm: ReturnType<typeof spyPost>) =>
  sentOf(pm, 'eevee:set_hero_progress').map((m) => m.progress)
const scenesOf = (pm: ReturnType<typeof spyPost>) =>
  sentOf(pm, 'eevee:set_scene').map((m) => m.sceneId)
const expectSent = (pm: ReturnType<typeof spyPost>, spec: string) =>
  expect(pm).toHaveBeenCalledWith(expect.objectContaining(fx.kv(spec)), window.location.origin)
const urlParam = (url: string, key: string) => new URL(url).searchParams.get(key)
const pointer = (frame: HTMLIFrameElement, types: string) =>
  act(() =>
    types
      .split('|')
      .forEach((t) =>
        frame.contentDocument!.dispatchEvent(
          new PointerEvent(t, { clientX: t === 'pointerdown' ? 100 : 260 }),
        ),
      ),
  )

describe('homepage villa example', () => {
  let dom: ReturnType<typeof fx.createDomHarness>
  let restoreFetch: () => void

  const mainData = () => dom.q('main')?.dataset
  const expectMain = (spec: string) => {
    for (const [k, v] of Object.entries(fx.kv(spec))) expect(mainData()?.[k], k).toBe(String(v))
  }
  const renderVilla = (demo: typeof VILLA | typeof RESIDENCE = VILLA) => {
    dom.render(<CasaSerraHome {...HOME_PROPS} initialDemo={demo} />)
    const frame = dom.q<HTMLIFrameElement>('iframe')!
    return { frame, postMessage: spyPost(frame) }
  }
  const settledVilla = (demo: typeof VILLA | typeof RESIDENCE = VILLA) => {
    const res = renderVilla(demo)
    settleOpening(res.frame, demo)
    res.postMessage.mockClear()
    return res
  }
  const select = (label: string, value: string) => {
    if (label === '天气') {
      for (let i = 0; i < 4 && mainData()?.weather !== value; i++) dom.click('[data-weather-cycle]')
      expect(mainData()?.weather).toBe(value)
      return
    }
    dom.click(
      dom.qa('.gallery-select').find((b) => b.querySelector('small')?.textContent === label)!,
    )
    dom.click(`[role="listbox"][aria-label="${label}"] [data-value="${value}"]`)
  }

  beforeEach(() => {
    restoreFetch = fx.installTwin3dFetchStub()
    vi.useFakeTimers()
    fx.stubBrowserApis('animate scrollTo', 'webgl')
    dom = fx.createDomHarness()
  })
  afterEach(() => {
    vi.useRealTimers()
    dom.unmount()
    restoreFetch()
    window.history.replaceState(null, '', '/')
    vi.restoreAllMocks()
  })

  it('顶部中央时间弹层支持键盘选择与点击画布收起；外部右侧不再渲染场景列表 (#655)', () => {
    ready(renderVilla().frame)
    dom.expectAbsent(
      'select|[data-slot="scene-rail"]|[data-slot="scene-list"]|[data-picker="scene"]|.gallery-rail [data-picker="time"]',
    )
    dom.expectPresent('header [data-picker="time"]')

    dom.click(TIME_BTN)
    expectMain('timeOpen=true')
    expect(dom.slot('solar-time-popover')).not.toBeNull()
    expect(document.activeElement?.getAttribute('aria-selected')).toBe('true')
    dom.keys(() => document.activeElement!, 'ArrowDown|Enter')
    expectMain('timeOfDay=dawn|timeOpen=false')
    dom.keys(() => document.activeElement!, 'ArrowUp|ArrowUp|Escape')
    expect(document.activeElement?.getAttribute('aria-expanded')).toBe('false')
    expectMain('timeOfDay=dawn')

    dom.click(TIME_BTN)
    expect(dom.qa('[role="listbox"]')).toHaveLength(1)
    pointer(dom.q<HTMLIFrameElement>('iframe')!, 'pointerdown')
    expect(dom.q('[role="listbox"]')).toBeNull()
    expectMain('timeOpen=false')
  })

  it('右侧智控与顶栏时间互斥，智控展开时右侧触发器隐退防重叠，Esc / 报价 / 2D 与跨帧全同步 (#655)', () => {
    const { frame, postMessage } = settledVilla()
    const smartBtn = () => dom.q<HTMLButtonElement>(SMART_BTN)!
    const rail = dom.slot<HTMLFieldSetElement>('gallery-rail')!
    const expectSmart = (open: boolean, sent?: boolean[]) => {
      expect([smartBtn().getAttribute('aria-expanded'), rail.inert]).toEqual([String(open), open])
      if (sent)
        expect(sentOf(postMessage, 'eevee:set_smart_panel_open').map((m) => m.open)).toEqual(sent)
    }

    expectSmart(false)
    expectMain('smartPanelOpen=false')
    dom.click(SMART_BTN)
    expectSmart(true, [true])
    expectMain('smartPanelOpen=true')

    dom.click(TIME_BTN)
    expectSmart(false, [true, false])
    expect(dom.slot('solar-time-popover')).not.toBeNull()

    dom.click(SMART_BTN)
    expect(dom.slot('solar-time-popover')).toBeNull()
    expectSmart(true, [true, false, true])

    dom.key(document, 'Escape')
    expectSmart(false, [true, false, true, false])

    for (const open of [true, false]) {
      send(frame, { kind: 'eevee:smart_panel_state', open })
      expectSmart(open)
    }

    dom.clicks(`${SMART_BTN}|${DRAWER_BTN}`)
    expect([smartBtn().getAttribute('aria-expanded'), rail.inert]).toEqual(['false', true])
    dom.click('[aria-label="关闭方案抽屉"]')
    expect(rail.inert).toBe(false)

    dom.click(SMART_BTN)
    send(frame, 'kind=twin:view_mode_changed|viewMode=2d')
    expect([smartBtn().getAttribute('aria-expanded'), rail.inert]).toEqual(['false', true])
    expectMain('viewMode=2d')
    send(frame, 'kind=twin:view_mode_changed|viewMode=3d')
    expectMain('viewMode=3d')
    expect(rail.inert).toBe(false)
  })

  it('天气点击即切：晴 → 阴 → 雨 → 雪 → 晴 循环，无下拉、同步引擎与日志', () => {
    const { frame, postMessage } = renderVilla()
    ready(frame)
    const btn = () => dom.q<HTMLButtonElement>('[data-weather-cycle]')!
    expect(btn().closest('header')).not.toBeNull()
    fx.expectAttrs(btn(), {
      title: '点击切换天气',
      'aria-haspopup': null,
      'aria-label': '天气：晴，点击切换为阴',
    })
    expect(btn().querySelectorAll('svg')).toHaveLength(1)

    const labels = ['cloudy', 'rain', 'snow', 'clear'].map((weather) => {
      dom.click('[data-weather-cycle]')
      expect(dom.q('[role="listbox"]')).toBeNull()
      expectMain(`weather=${weather}`)
      expect(btn().dataset.weatherCycle).toBe(weather)
      expectSent(postMessage, `kind=eevee:set_theme|weather=${weather}`)
      return btn().querySelector('strong')!.textContent!
    })
    expect(labels).toEqual(['阴', '雨', '雪', '晴'])
    expect(dom.slot('trigger-log-feed')!.textContent).toContain('气候切换 · 晴')
  })

  it('打开报价抽屉时右侧时间 / 场景竖列隐退且不可交互', () => {
    settledVilla()
    const rail = dom.slot<HTMLFieldSetElement>('gallery-rail')!
    expect([rail.closest('header'), rail.inert]).toEqual([null, false])
    dom.click(DRAWER_BTN)
    expectMain('proposalOpen=true')
    expect(rail.inert).toBe(true)
  })

  it.each([{ demo: VILLA }, { plan: VILLA }])('服务端按 %o 选中独栋，绝无平层报价', (query) => {
    const html = renderToStaticMarkup(
      <CasaSerraHome {...HOME_PROPS} initialDemo={resolveHomeDemo(query)} />,
    )
    fx.expectTexts(html, `data-demo="${VILLA}"`, '10.7m × 10.6m|proposal-drawer')
    expect(html).not.toMatch(NO_PRICES)
  })

  it.each([RESIDENCE, VILLA] as const)(
    '%s 统一以 view=2d 载入，进度条完成后短暂展示 2D 并自动丝滑 3.5s 升维至 3D (#614)',
    (demo) => {
      const { frame, postMessage } = renderVilla(demo)
      expect(urlParam(frame.src, 'view')).toBe('2d')
      expectMain('introPhase=loading|curtainState=visible')

      ready(frame, demo)
      loadingDone(frame, 48, false)
      expectMain('curtainState=visible')
      expect(dom.q('[role="progressbar"]')).not.toBeNull()

      loadingDone(frame)
      expectMain('curtainState=fading|introPhase=hold_2d|viewMode=2d')
      tick(300)
      expectMain('curtainState=hidden|introPhase=hold_2d')
      tick(650)
      expectMain('introPhase=morphing|viewMode=3d')
      const mid = progressOf(postMessage).at(-1)
      expect(mid).toBeGreaterThan(0.17)
      expect(mid).toBeLessThan(1)

      tick(3400)
      expectMain('introPhase=settled')
      const all = progressOf(postMessage)
      expect([all[0], all.at(-1)]).toEqual([0, 1])
      expect(all).toEqual([...all].sort((a, b) => a - b))
    },
  )

  it('开场 2D 停留或升维中途用户滚轮/拖拽立即接管进入 3D；prefers-reduced-motion 直达 3D (#614)', () => {
    const { frame, postMessage } = renderVilla(RESIDENCE)
    ready(frame, RESIDENCE)
    loadingDone(frame)
    tick(900)
    expectMain('introPhase=morphing')

    send(frame, 'kind=twin:hero_wheel|deltaY=#120')
    expectMain('introPhase=settled|viewMode=3d')
    expect(progressOf(postMessage).at(-1)).toBe(1)
    const count = progressOf(postMessage).length
    tick(5000)
    expect(progressOf(postMessage)).toHaveLength(count)

    fx.stubReducedMotion()
    dom.click(`[data-demo-select="${VILLA}"]`)
    const villaFrame = dom.q<HTMLIFrameElement>('iframe')!
    const villaPost = spyPost(villaFrame)
    ready(villaFrame, VILLA)
    loadingDone(villaFrame)
    expectMain('introPhase=settled|viewMode=3d')
    expectSent(villaPost, 'kind=eevee:set_hero_progress|progress=#1')
  })

  it('双向切换均以 view=2d 重新走开场演进，旧视口的 ready 无效，保留用户选择的天光', () => {
    const { frame } = settledVilla()
    select('时间', 'dawn')
    dom.click(`[data-demo-select="${RESIDENCE}"]`)
    const residence = dom.q<HTMLIFrameElement>('iframe')!
    expect(residence).not.toBe(frame)
    expect(urlParam(residence.src, 'view')).toBe('2d')
    expect(urlParam(window.location.href, 'demo')).toBeNull()
    expectMain('introPhase=loading')

    ready(frame)
    expect(dom.q<HTMLFieldSetElement>('fieldset')!.disabled).toBe(true)
    const post = spyPost(residence)
    ready(residence, RESIDENCE)
    loadingDone(residence)
    expectMain('introPhase=hold_2d')
    expectSent(post, 'kind=eevee:set_theme|solarHour=#6.4')

    tick(4400)
    expectMain('introPhase=settled')
    dom.click(`[data-demo-select="${VILLA}"]`)
    expect(urlParam(window.location.href, 'demo')).toBe(VILLA)
    expect(dom.el.innerHTML).not.toMatch(NO_PRICES)
  })

  it('关闭标注并通过真实 iframe 协议切换四种时间与四种天气', () => {
    const { frame, postMessage } = renderVilla()
    expect('plan embed view intro'.split(' ').map((k) => urlParam(frame.src, k))).toEqual([
      VILLA,
      'hero',
      '2d',
      '0',
    ])
    settleOpening(frame)

    expectSent(postMessage, 'kind=eevee:set_hero_progress|progress=#0')
    expectSent(postMessage, 'kind=eevee:set_hero_progress|progress=#1')
    expectSent(postMessage, 'kind=eevee:set_mep_highlight|enabled=false|showAnnotations=false')
    for (const [time, hour] of Object.entries({
      day: 11.2,
      sunset: 17.6,
      night: 21.3,
      dawn: 6.4,
    })) {
      select('时间', time)
      expectSent(postMessage, `kind=eevee:set_theme|solarHour=#${hour}`)
    }
    for (const weather of ['cloudy', 'rain', 'snow', 'clear']) {
      select('天气', weather)
      expectSent(postMessage, `kind=eevee:set_theme|weather=${weather}|solarHour=#6.4`)
    }
    send(frame, 'kind=twin:point_selected|pointId=test-point|roomId=villa_living_dining')
    expect(dom.el.innerHTML).not.toMatch(
      /test-point|selected-point|home-device-chain|data-focus-room/,
    )
    expect(dom.el.innerHTML).not.toMatch(NO_PRICES)
  })

  it.each([RESIDENCE, VILLA] as const)(
    '%s 从俯视升维，抵达 3D 后才轮播，旋转后重播可打断',
    (demo) => {
      const { frame, postMessage } = settledVilla(demo)
      const prog = () => progressOf(postMessage)
      const scenes = () => scenesOf(postMessage)

      tick(6000)
      expect(scenes()).toEqual([])
      dom.click(PLAY_BTN)
      tick(1650)
      const returnRun = prog()
      expect(returnRun[0]).toBeGreaterThan(0.99)
      expect(returnRun.at(-1)).toBe(0)
      expect(returnRun.length).toBeGreaterThan(5)
      expect(returnRun).toEqual([...returnRun].sort((a, b) => b - a))

      const riseStart = returnRun.length
      tick(3300)
      expect(prog().at(-1)).toBeCloseTo(0.5, 1)
      expect(scenes()).toEqual([])

      tick(3200)
      const riseRun = prog().slice(riseStart)
      expect(riseRun.at(-1)).toBe(1)
      expect(riseRun).toEqual([...riseRun].sort((a, b) => a - b))
      expect(scenes()).toEqual(['bright'])
      tick(4800)
      expect(scenes()).toEqual(['bright', 'cinema'])

      pointer(frame, 'pointerdown|pointermove|pointerup')
      tick(6000)
      expect(scenes()).toHaveLength(2)

      dom.click(PLAY_BTN)
      tick(360)
      expect(prog().at(-1)).toBeGreaterThan(0)
      expect(prog().at(-1)).toBeLessThan(1)
      send(frame, 'kind=twin:device_toggled|actionText=设备已开启')
      expect(prog().at(-1)).toBe(1)
      tick(6000)
      expect(scenes()).toHaveLength(2)
    },
  )

  it.each(['暂停', '时间', '天气', '智控', '报价', '画布', '样板'])(
    '升维中途操作%s 后恢复完整 3D 并取消后续帧',
    (action) => {
      const { frame, postMessage } = settledVilla()
      dom.click(PLAY_BTN)
      tick(2600)
      const handlers: Record<string, () => void> = {
        时间: () => select('时间', 'day'),
        天气: () => select('天气', 'rain'),
        智控: () => dom.click(SMART_BTN),
        报价: () => dom.click(DRAWER_BTN),
        暂停: () => dom.click('[aria-label="暂停播放"]'),
        样板: () => dom.click(`[data-demo-select="${RESIDENCE}"]`),
        画布: () => pointer(frame, 'pointerdown'),
      }
      handlers[action]!()
      expectMain('autoPlaying=false')
      if (action !== '样板') expect(progressOf(postMessage).at(-1)).toBe(1)
      const count = progressOf(postMessage).length
      tick(10000)
      expect(progressOf(postMessage)).toHaveLength(count)
      expectMain('standardScene=home')
    },
  )

  it('减少动态效果时仅发送起止帧', () => {
    fx.stubReducedMotion()
    const { frame, postMessage } = renderVilla()
    ready(frame)
    loadingDone(frame)
    postMessage.mockClear()
    dom.click(PLAY_BTN)
    tick(1000)
    expect(progressOf(postMessage)).toEqual([0, 1])
  })

  it('抽屉明确报价来源，双生态、留白与交付保持一致，关闭后不残留金额', () => {
    ready(renderVilla().frame)
    expect(dom.el.innerHTML).not.toMatch(NO_PRICES)
    dom.click(DRAWER_BTN)
    const drawer = dom.q('dialog')!
    fx.expectTexts(drawer.textContent, '仅适用于 110㎡ 平层样板|¥29,535')
    dom.clicks('[data-ecosystem-btn="aqara_flagship"]|[data-quote-view-btn="room"]')
    expect(drawer.querySelector('[data-slot="quote-room-view"]')).not.toBeNull()
    expect(drawer.textContent).toContain('¥50,203')
    dom.click('[data-quote-mode-btn="integrator"]')
    expect(
      drawer.querySelector('[data-proposal-tab="roughin"], [data-proposal-tab="delivery"]'),
    ).toBeNull()
    for (const tab of ['quote', 'automation']) {
      dom.click(`[data-proposal-tab="${tab}"]`)
      expect(drawer.textContent).not.toMatch(NO_PRICES)
      expect(drawer.querySelector('[data-focus-room]')).toBeNull()
    }
    dom.click('[aria-label="关闭方案抽屉"]')
    expect(dom.q('dialog')).toBeNull()
    expect(dom.el.innerHTML).not.toMatch(NO_PRICES)
  })

  it('平层剧本等新视口就绪后才依次发出，手机智控或手动设备操作取消剩余步骤', () => {
    ready(renderVilla().frame)
    dom.clicks(
      `${DRAWER_BTN}|[data-proposal-tab="automation"]|[data-preview-script="script-cinema"]`,
    )
    const residence = dom.q<HTMLIFrameElement>('iframe')!
    expect(urlParam(residence.src, 'plan')).toBe(RESIDENCE)
    const post = spyPost(residence)
    const commands = () => sentOf(post, 'eevee:state_patch')
    tick(5000)
    expect(commands()).toHaveLength(0)
    ready(residence, RESIDENCE)
    tick(1300)
    expect(commands()).toHaveLength(2)
    send(residence, 'kind=twin:device_toggled|actionText=客厅主灯已关闭')
    tick(5000)
    expect(commands()).toHaveLength(2)
  })

  it('引擎超时可重试，下载和报价仍可访问', () => {
    renderVilla()
    tick(15000)
    expect(dom.el.textContent).toContain('重新加载')
    dom.expectPresent(`#desktop a|${DRAWER_BTN}`)
  })

  it('顶栏移除多余「背景」按钮，同时完整保留居中时间、天气、演示、氛围音乐与右侧手机智控入口 (#663)', () => {
    const { postMessage } = settledVilla(RESIDENCE)
    expect(dom.q('.gallery-backdrop')).toBeNull()
    expect(sentOf(postMessage, 'eevee:set_backdrop_style')).toHaveLength(0)
    dom.expectPresent(
      '.gallery-header [data-picker="time"]|.gallery-weather|.gallery-play|.gallery-audio|[data-action="smart-control-toggle"] [data-icon="smartphone"]',
    )
  })

  it('顶栏极简「漫游」按钮发送第一人称漫游协议并在漫游态收起干扰浮层 (#667)', () => {
    const { frame, postMessage } = settledVilla(RESIDENCE)
    const tourBtn = dom.q<HTMLButtonElement>('[data-action="first-person-tour-toggle"]')
    expect(tourBtn?.className).toContain('gallery-tour')
    expect(tourBtn?.getAttribute('aria-pressed')).toBe('false')

    for (const [action, active, status] of [
      ['start', true, 'playing'],
      ['stop', false, 'idle'],
    ] as const) {
      dom.click(tourBtn!)
      expect(sentOf(postMessage, 'eevee:first_person_tour').some((m) => m.action === action)).toBe(
        true,
      )
      send(
        frame,
        `kind=twin:first_person_tour_state|actIndex=#0|actTitle=远景俯冲 · 抵达入户门|actSubtitle=离家布防暗态 · 平滑降至人眼视角|elapsedSec=#0|durationSec=#30.5|active=${active}|status=${status}`,
      )
      expect(dom.q('.home-gallery')?.getAttribute('data-first-person-tour')).toBe(String(active))
      expect(tourBtn?.getAttribute('aria-pressed')).toBe(String(active))
    }
  })
})
