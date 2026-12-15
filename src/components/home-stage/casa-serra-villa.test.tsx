// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { EEVEE_TWIN3D_PROTOCOL_VERSION } from '@/lib/twin3d-payload'

import { CasaSerraHome } from './casa-serra-home'
import { resolveHomeDemo } from './villa-stage-data'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const VILLA = 'villa_garage_180'
const RESIDENCE = 'reference_residence_110'
const HOME_PROPS = {
  desktopAllowed: false,
  desktopReleases: { app: 'fanmeng-space', windows: null, mac: null } as const,
}

function sendFromFrame(frame: HTMLIFrameElement, data: object) {
  act(() =>
    window.dispatchEvent(
      new MessageEvent('message', {
        origin: window.location.origin,
        source: frame.contentWindow!,
        data: { protocol: EEVEE_TWIN3D_PROTOCOL_VERSION, ...data },
      }),
    ),
  )
}

function ready(frame: HTMLIFrameElement, planId = VILLA) {
  sendFromFrame(frame, { kind: 'twin:ready', planId, entityCount: 58 })
}

function loadingDone(frame: HTMLIFrameElement, percent = 100, done = true) {
  sendFromFrame(frame, {
    kind: 'twin:loading_progress',
    percent,
    stage: done ? '3D 空间准备就绪' : '正在载入建筑与软装 3D 资产…',
    loadedCount: done ? 12 : 6,
    totalCount: 12,
    loadedBytes: done ? 120000 : 60000,
    totalBytes: 120000,
    done,
  })
}

function settleOpening(frame: HTMLIFrameElement, planId = VILLA) {
  ready(frame, planId)
  loadingDone(frame, 100, true)
  act(() => vi.advanceTimersByTime(4400))
}

describe('homepage villa example', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>
  const dom = (
    window as unknown as {
      happyDOM: {
        settings: { fetch: { interceptor: unknown } }
        waitUntilComplete: () => Promise<void>
      }
    }
  ).happyDOM
  const originalFetchInterceptor = dom.settings.fetch.interceptor

  function click(selector: string) {
    const button = container.querySelector<HTMLButtonElement>(selector)
    expect(button).not.toBeNull()
    act(() => button!.click())
  }

  function renderVilla(demo: typeof VILLA | typeof RESIDENCE = VILLA) {
    act(() => root.render(<CasaSerraHome {...HOME_PROPS} initialDemo={demo} />))
    const frame = container.querySelector('iframe')!
    const postMessage = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {})
    return { frame, postMessage }
  }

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
    vi.useFakeTimers()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      vi.fn(() => ({
        getExtension: () => ({ loseContext: () => {} }),
      })) as unknown as typeof HTMLCanvasElement.prototype.getContext,
    )
    vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
    vi.spyOn(Element.prototype, 'animate').mockReturnValue({
      cancel() {},
      finish() {},
      pause() {},
      play() {},
      finished: Promise.resolve(),
    } as unknown as Animation)
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    vi.useRealTimers()
    act(() => root.unmount())
    container.remove()
    dom.settings.fetch.interceptor = originalFetchInterceptor
    window.history.replaceState(null, '', '/')
    vi.restoreAllMocks()
  })

  const noPrices = /29,?535|50,?203|参考预算|¥/

  function select(label: string, value: string) {
    if (label === '天气') {
      // 天气不再是下拉：点击即按 晴 → 阴 → 雨 → 雪 循环，直到抵达目标天气
      for (let i = 0; i < 4 && container.querySelector('main')?.dataset.weather !== value; i++) {
        click('[data-weather-cycle]')
      }
      expect(container.querySelector('main')?.dataset.weather).toBe(value)
      return
    }
    const field = Array.from(container.querySelectorAll<HTMLButtonElement>('.gallery-select')).find(
      (button) => button.querySelector('small')?.textContent === label,
    )!
    act(() => field.click())
    click(`[role="listbox"][aria-label="${label}"] [data-value="${value}"]`)
  }

  it('顶部中央时间弹层支持键盘选择与点击画布收起；外部右侧不再渲染场景列表 (#655)', () => {
    const { frame } = renderVilla()
    ready(frame)
    const key = (key: string) =>
      act(() => {
        document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
      })
    expect(container.querySelector('select')).toBeNull()
    // #655：外部场景列表已彻底移除，全屋场景收口至钛金属 iPhone 手机内操控
    expect(container.querySelector('[data-slot="scene-rail"]')).toBeNull()
    expect(container.querySelector('[data-slot="scene-list"]')).toBeNull()
    expect(container.querySelector('[data-picker="scene"]')).toBeNull()
    expect(container.querySelector('.gallery-rail [data-picker="time"]')).toBeNull()
    expect(container.querySelector('header [data-picker="time"]')).not.toBeNull()

    click('header [data-picker="time"] .gallery-select')
    expect(container.querySelector('main')?.dataset.timeOpen).toBe('true')
    expect(container.querySelector('[data-slot="solar-time-popover"]')).not.toBeNull()
    expect(document.activeElement?.getAttribute('aria-selected')).toBe('true')
    key('ArrowDown')
    key('Enter')
    expect(container.querySelector('main')?.dataset.timeOfDay).toBe('dawn')
    expect(container.querySelector('main')?.dataset.timeOpen).toBe('false')
    key('ArrowUp')
    key('ArrowUp')
    key('Escape')
    expect(document.activeElement?.getAttribute('aria-expanded')).toBe('false')
    expect(container.querySelector('main')?.dataset.timeOfDay).toBe('dawn')

    // 再次打开顶栏时间浮层并点画布收起
    click('header [data-picker="time"] .gallery-select')
    expect(container.querySelectorAll('[role="listbox"]')).toHaveLength(1)
    act(() => {
      frame.contentDocument!.dispatchEvent(new PointerEvent('pointerdown'))
    })
    expect(container.querySelector('[role="listbox"]')).toBeNull()
    expect(container.querySelector('main')?.dataset.timeOpen).toBe('false')
  })

  it('右侧智控与顶栏时间互斥，智控展开时右侧触发器隐退防重叠，Esc / 报价 / 2D 与跨帧全同步 (#655)', () => {
    const { frame, postMessage } = renderVilla()
    settleOpening(frame)
    postMessage.mockClear()
    const smartBtn = () =>
      container.querySelector<HTMLButtonElement>(
        '.gallery-rail [data-action="smart-control-toggle"]',
      )!
    const rail = container.querySelector<HTMLFieldSetElement>('[data-slot="gallery-rail"]')!
    const sentSmart = () =>
      postMessage.mock.calls
        .map(([msg]) => msg)
        .filter((msg) => msg.kind === 'eevee:set_smart_panel_open')
        .map((msg) => msg.open)

    expect(smartBtn().getAttribute('aria-expanded')).toBe('false')
    expect(container.querySelector('main')?.dataset.smartPanelOpen).toBe('false')
    expect(rail.inert).toBe(false)

    // 点「智控」→ 发 open: true 且右侧触发器隐退防遮挡全尺寸 iPhone；再点顶栏「时间」→ 收起手机并展开居中时间浮层
    click('.gallery-rail [data-action="smart-control-toggle"]')
    expect(smartBtn().getAttribute('aria-expanded')).toBe('true')
    expect(container.querySelector('main')?.dataset.smartPanelOpen).toBe('true')
    expect(rail.inert).toBe(true)
    expect(sentSmart()).toEqual([true])

    click('header [data-picker="time"] .gallery-select')
    expect(smartBtn().getAttribute('aria-expanded')).toBe('false')
    expect(rail.inert).toBe(false)
    expect(container.querySelector('[data-slot="solar-time-popover"]')).not.toBeNull()
    expect(sentSmart()).toEqual([true, false])

    // 在时间浮层打开时点「智控」→ 自动收起时间浮层并展开手机智控
    click('.gallery-rail [data-action="smart-control-toggle"]')
    expect(container.querySelector('[data-slot="solar-time-popover"]')).toBeNull()
    expect(smartBtn().getAttribute('aria-expanded')).toBe('true')
    expect(rail.inert).toBe(true)
    expect(sentSmart()).toEqual([true, false, true])

    // Esc 关闭已展开的智控并恢复右侧触发器
    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(smartBtn().getAttribute('aria-expanded')).toBe('false')
    expect(rail.inert).toBe(false)
    expect(sentSmart()).toEqual([true, false, true, false])

    // iframe 内部回传 eevee:smart_panel_state 同步宿主按钮激活态与隐退态
    sendFromFrame(frame, { kind: 'eevee:smart_panel_state', open: true })
    expect(smartBtn().getAttribute('aria-expanded')).toBe('true')
    expect(rail.inert).toBe(true)
    sendFromFrame(frame, { kind: 'eevee:smart_panel_state', open: false })
    expect(smartBtn().getAttribute('aria-expanded')).toBe('false')
    expect(rail.inert).toBe(false)

    // 打开报价抽屉时同步关闭智控并隐藏右侧纵列
    click('.gallery-rail [data-action="smart-control-toggle"]')
    click('[aria-haspopup="dialog"]')
    expect(smartBtn().getAttribute('aria-expanded')).toBe('false')
    expect(rail.inert).toBe(true)
    click('[aria-label="关闭方案抽屉"]')
    expect(rail.inert).toBe(false)

    // 切到 2D 蓝图模式时同步关闭智控且右侧纵列隐退，回 3D 后恢复
    click('.gallery-rail [data-action="smart-control-toggle"]')
    sendFromFrame(frame, { kind: 'twin:view_mode_changed', viewMode: '2d' })
    expect(smartBtn().getAttribute('aria-expanded')).toBe('false')
    expect(container.querySelector('main')?.dataset.viewMode).toBe('2d')
    expect(rail.inert).toBe(true)
    sendFromFrame(frame, { kind: 'twin:view_mode_changed', viewMode: '3d' })
    expect(container.querySelector('main')?.dataset.viewMode).toBe('3d')
    expect(rail.inert).toBe(false)
  })

  it('天气点击即切：晴 → 阴 → 雨 → 雪 → 晴 循环，无下拉、同步引擎与日志', () => {
    const { frame, postMessage } = renderVilla()
    ready(frame)
    const weatherButton = () => container.querySelector<HTMLButtonElement>('[data-weather-cycle]')!
    expect(weatherButton().closest('header')).not.toBeNull()
    expect(weatherButton().getAttribute('title')).toBe('点击切换天气')
    expect(weatherButton().hasAttribute('aria-haspopup')).toBe(false)
    expect(weatherButton().getAttribute('aria-label')).toBe('天气：晴，点击切换为阴')
    expect(weatherButton().querySelectorAll('svg')).toHaveLength(1)
    const labels: string[] = []
    for (const expected of ['cloudy', 'rain', 'snow', 'clear']) {
      click('[data-weather-cycle]')
      expect(container.querySelector('[role="listbox"]')).toBeNull()
      expect(container.querySelector('main')?.dataset.weather).toBe(expected)
      expect(weatherButton().dataset.weatherCycle).toBe(expected)
      expect(postMessage).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'eevee:set_theme', weather: expected }),
        window.location.origin,
      )
      labels.push(weatherButton().querySelector('strong')!.textContent!)
    }
    expect(labels).toEqual(['阴', '雨', '雪', '晴'])
    const feed = container.querySelector('[data-slot="trigger-log-feed"]')!
    expect(feed.textContent).toContain('气候切换 · 晴')
  })

  it('打开报价抽屉时右侧时间 / 场景竖列隐退且不可交互', () => {
    const { frame } = renderVilla()
    settleOpening(frame)
    const rail = container.querySelector<HTMLFieldSetElement>('[data-slot="gallery-rail"]')!
    expect(rail.closest('header')).toBeNull()
    expect(rail.inert).toBe(false)
    click('[aria-haspopup="dialog"]')
    expect(container.querySelector('main')?.dataset.proposalOpen).toBe('true')
    expect(rail.inert).toBe(true)
  })

  it.each([{ demo: VILLA }, { plan: VILLA }])('服务端按 %o 选中独栋，绝无平层报价', (query) => {
    const html = renderToStaticMarkup(
      <CasaSerraHome {...HOME_PROPS} initialDemo={resolveHomeDemo(query)} />,
    )
    expect(html).toContain(`data-demo="${VILLA}"`)
    expect(html).not.toMatch(noPrices)
    expect(html).not.toContain('10.7m × 10.6m')
    expect(html).not.toContain('proposal-drawer')
  })

  it.each([RESIDENCE, VILLA] as const)(
    '%s 统一以 view=2d 载入，进度条完成后短暂展示 2D 并自动丝滑 3.5s 升维至 3D (#614)',
    (demo) => {
      const { frame, postMessage } = renderVilla(demo)
      expect(new URL(frame.src).searchParams.get('view')).toBe('2d')
      expect(container.querySelector('main')?.dataset.introPhase).toBe('loading')
      expect(container.querySelector('main')?.dataset.curtainState).toBe('visible')

      ready(frame, demo)
      loadingDone(frame, 48, false)
      expect(container.querySelector('main')?.dataset.curtainState).toBe('visible')
      expect(container.querySelector('[role="progressbar"]')).not.toBeNull()

      // 载入完成 -> 幕布淡出（280ms）并短暂停留清晰 2D 底图（400ms）
      loadingDone(frame, 100, true)
      expect(container.querySelector('main')?.dataset.curtainState).toBe('fading')
      expect(container.querySelector('main')?.dataset.introPhase).toBe('hold_2d')
      expect(container.querySelector('main')?.dataset.viewMode).toBe('2d')

      act(() => vi.advanceTimersByTime(300))
      expect(container.querySelector('main')?.dataset.curtainState).toBe('hidden')
      expect(container.querySelector('main')?.dataset.introPhase).toBe('hold_2d')

      // 短暂停留结束后立即启动 3.5s 2D→3D 自动演进
      act(() => vi.advanceTimersByTime(650))
      expect(container.querySelector('main')?.dataset.introPhase).toBe('morphing')
      expect(container.querySelector('main')?.dataset.viewMode).toBe('3d')
      const midProgress = postMessage.mock.calls
        .map(([msg]) => msg)
        .filter((msg) => msg.kind === 'eevee:set_hero_progress')
        .map((msg) => msg.progress)
      expect(midProgress.at(-1)).toBeGreaterThan(0.17)
      expect(midProgress.at(-1)).toBeLessThan(1)

      // 3.5s 内平滑抵达 1.0 进入 3D 自由探索态
      act(() => vi.advanceTimersByTime(3400))
      expect(container.querySelector('main')?.dataset.introPhase).toBe('settled')
      const allProgress = postMessage.mock.calls
        .map(([msg]) => msg)
        .filter((msg) => msg.kind === 'eevee:set_hero_progress')
        .map((msg) => msg.progress)
      expect(allProgress[0]).toBe(0)
      expect(allProgress.at(-1)).toBe(1)
      expect(allProgress).toEqual([...allProgress].sort((a, b) => a - b))
    },
  )

  it('开场 2D 停留或升维中途用户滚轮/拖拽立即接管进入 3D；prefers-reduced-motion 直达 3D (#614)', () => {
    const { frame, postMessage } = renderVilla(RESIDENCE)
    ready(frame, RESIDENCE)
    loadingDone(frame, 100, true)
    act(() => vi.advanceTimersByTime(900))
    expect(container.querySelector('main')?.dataset.introPhase).toBe('morphing')

    // 模拟用户滚动滚轮立即接管
    sendFromFrame(frame, { kind: 'twin:hero_wheel', deltaY: 120 })
    expect(container.querySelector('main')?.dataset.introPhase).toBe('settled')
    expect(container.querySelector('main')?.dataset.viewMode).toBe('3d')
    const progressCalls = () =>
      postMessage.mock.calls
        .map(([msg]) => msg)
        .filter((msg) => msg.kind === 'eevee:set_hero_progress')
        .map((msg) => msg.progress)
    expect(progressCalls().at(-1)).toBe(1)
    const countAfterInterrupt = progressCalls().length
    act(() => vi.advanceTimersByTime(5000))
    expect(progressCalls()).toHaveLength(countAfterInterrupt)

    // prefers-reduced-motion 下切换户型直达稳态 3D
    vi.spyOn(window, 'matchMedia').mockReturnValue({
      matches: true,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
    } as unknown as MediaQueryList)
    click(`[data-demo-select="${VILLA}"]`)
    const villaFrame = container.querySelector('iframe')!
    const villaPost = vi
      .spyOn(villaFrame.contentWindow!, 'postMessage')
      .mockImplementation(() => {})
    ready(villaFrame, VILLA)
    loadingDone(villaFrame, 100, true)
    expect(container.querySelector('main')?.dataset.introPhase).toBe('settled')
    expect(container.querySelector('main')?.dataset.viewMode).toBe('3d')
    expect(villaPost).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'eevee:set_hero_progress', progress: 1 }),
      window.location.origin,
    )
  })

  it('双向切换均以 view=2d 重新走开场演进，旧视口的 ready 无效，保留用户选择的天光', () => {
    const { frame } = renderVilla()
    settleOpening(frame)
    select('时间', 'dawn')
    click(`[data-demo-select="${RESIDENCE}"]`)
    const residence = container.querySelector('iframe')!
    expect(residence).not.toBe(frame)
    expect(new URL(residence.src).searchParams.get('view')).toBe('2d')
    expect(container.querySelector('main')?.dataset.introPhase).toBe('loading')
    expect(new URL(window.location.href).searchParams.has('demo')).toBe(false)
    ready(frame)
    expect(container.querySelector('fieldset')!.disabled).toBe(true)
    const post = vi.spyOn(residence.contentWindow!, 'postMessage').mockImplementation(() => {})
    ready(residence, RESIDENCE)
    loadingDone(residence, 100, true)
    expect(container.querySelector('main')?.dataset.introPhase).toBe('hold_2d')
    expect(post).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'eevee:set_theme', solarHour: 6.4 }),
      window.location.origin,
    )
    act(() => vi.advanceTimersByTime(4400))
    expect(container.querySelector('main')?.dataset.introPhase).toBe('settled')
    click(`[data-demo-select="${VILLA}"]`)
    expect(new URL(window.location.href).searchParams.get('demo')).toBe(VILLA)
    expect(container.innerHTML).not.toMatch(noPrices)
  })

  it('关闭标注并通过真实 iframe 协议切换四种时间与四种天气', () => {
    const { frame, postMessage } = renderVilla()
    const params = new URL(frame.src).searchParams
    expect(params.get('plan')).toBe(VILLA)
    expect(params.get('embed')).toBe('hero')
    expect(params.get('view')).toBe('2d')
    expect(params.get('intro')).toBe('0')
    settleOpening(frame)
    const sent = (payload: object) =>
      expect(postMessage).toHaveBeenCalledWith(
        expect.objectContaining(payload),
        window.location.origin,
      )
    sent({ kind: 'eevee:set_hero_progress', progress: 0 })
    sent({ kind: 'eevee:set_hero_progress', progress: 1 })
    sent({ kind: 'eevee:set_mep_highlight', enabled: false, showAnnotations: false })
    for (const [time, hour] of Object.entries({
      day: 11.2,
      sunset: 17.6,
      night: 21.3,
      dawn: 6.4,
    })) {
      select('时间', time)
      sent({ kind: 'eevee:set_theme', solarHour: hour })
    }
    for (const weather of ['cloudy', 'rain', 'snow', 'clear']) {
      select('天气', weather)
      sent({ kind: 'eevee:set_theme', weather, solarHour: 6.4 })
    }
    sendFromFrame(frame, {
      kind: 'twin:point_selected',
      pointId: 'test-point',
      roomId: 'villa_living_dining',
    })
    expect(container.innerHTML).not.toMatch(
      /test-point|selected-point|home-device-chain|data-focus-room/,
    )
    expect(container.innerHTML).not.toMatch(noPrices)
  })

  it.each([RESIDENCE, VILLA] as const)(
    '%s 从俯视升维，抵达 3D 后才轮播，旋转后重播可打断',
    (demo) => {
      const { frame, postMessage } = renderVilla(demo)
      settleOpening(frame, demo)
      postMessage.mockClear()
      const progress = () =>
        postMessage.mock.calls
          .map(([message]) => message)
          .filter((message) => message.kind === 'eevee:set_hero_progress')
          .map((message) => message.progress)
      const scenes = () =>
        postMessage.mock.calls
          .map(([message]) => message)
          .filter((message) => message.kind === 'eevee:set_scene')
          .map((message) => message.sceneId)
      act(() => vi.advanceTimersByTime(6000))
      expect(scenes()).toEqual([])
      click('[aria-label="自动播放"]')
      // 先经 720ms 丝滑回落到 2D 平面图，再停留 1000ms 清晰展示 4K 蓝图
      act(() => vi.advanceTimersByTime(1650))
      const returnRun = progress()
      expect(returnRun[0]).toBeGreaterThan(0.99)
      expect(returnRun.at(-1)).toBe(0)
      expect(returnRun.length).toBeGreaterThan(5)
      expect(returnRun).toEqual([...returnRun].sort((left, right) => right - left))
      const riseStartIndex = returnRun.length
      // 进入 6200ms 电影级升维：3200ms 附近经过门窗落位中段（~0.5），此时尚未切场景
      act(() => vi.advanceTimersByTime(3300))
      expect(progress().at(-1)).toBeCloseTo(0.5, 1)
      expect(scenes()).toEqual([])
      // 升维完成并无缝进入场景连播
      act(() => vi.advanceTimersByTime(3200))
      const riseRun = progress().slice(riseStartIndex)
      expect(riseRun.at(-1)).toBe(1)
      expect(riseRun).toEqual([...riseRun].sort((left, right) => left - right))
      expect(scenes()).toEqual(['bright'])
      act(() => vi.advanceTimersByTime(4800))
      expect(scenes()).toEqual(['bright', 'cinema'])
      act(() => {
        for (const type of ['pointerdown', 'pointermove', 'pointerup']) {
          frame.contentDocument!.dispatchEvent(
            new PointerEvent(type, { clientX: type === 'pointerdown' ? 100 : 260 }),
          )
        }
      })
      act(() => vi.advanceTimersByTime(6000))
      expect(scenes()).toHaveLength(2)
      click('[aria-label="自动播放"]')
      act(() => vi.advanceTimersByTime(360))
      expect(progress().at(-1)).toBeGreaterThan(0)
      expect(progress().at(-1)).toBeLessThan(1)
      sendFromFrame(frame, { kind: 'twin:device_toggled', actionText: '设备已开启' })
      expect(progress().at(-1)).toBe(1)
      act(() => vi.advanceTimersByTime(6000))
      expect(scenes()).toHaveLength(2)
    },
  )

  it.each(['暂停', '时间', '天气', '智控', '报价', '画布', '样板'])(
    '升维中途操作%s 后恢复完整 3D 并取消后续帧',
    (action) => {
      const { frame, postMessage } = renderVilla()
      settleOpening(frame)
      postMessage.mockClear()
      click('[aria-label="自动播放"]')
      act(() => vi.advanceTimersByTime(2600))
      if (action === '时间') select(action, 'day')
      if (action === '天气') select(action, 'rain')
      if (action === '智控') click('.gallery-rail [data-action="smart-control-toggle"]')
      if (action === '报价') click('[aria-haspopup="dialog"]')
      if (action === '暂停') click('[aria-label="暂停播放"]')
      if (action === '样板') click(`[data-demo-select="${RESIDENCE}"]`)
      if (action === '画布')
        act(() => {
          frame.contentDocument!.dispatchEvent(new PointerEvent('pointerdown'))
        })
      expect(container.querySelector('main')?.dataset.autoPlaying).toBe('false')
      const progress = () =>
        postMessage.mock.calls.filter(([message]) => message.kind === 'eevee:set_hero_progress')
      if (action !== '样板') expect(progress().at(-1)?.[0].progress).toBe(1)
      const count = progress().length
      act(() => vi.advanceTimersByTime(10000))
      expect(progress()).toHaveLength(count)
      expect(container.querySelector('main')?.dataset.standardScene).toBe('home')
    },
  )

  it('减少动态效果时仅发送起止帧', () => {
    vi.spyOn(window, 'matchMedia').mockReturnValue({
      matches: true,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
    } as unknown as MediaQueryList)
    const { frame, postMessage } = renderVilla()
    ready(frame)
    loadingDone(frame, 100, true)
    postMessage.mockClear()
    click('[aria-label="自动播放"]')
    act(() => vi.advanceTimersByTime(1000))
    expect(
      postMessage.mock.calls
        .filter(([message]) => message.kind === 'eevee:set_hero_progress')
        .map(([message]) => message.progress),
    ).toEqual([0, 1])
  })

  it('抽屉明确报价来源，双生态、留白与交付保持一致，关闭后不残留金额', () => {
    const { frame } = renderVilla()
    ready(frame)
    expect(container.innerHTML).not.toMatch(noPrices)
    click('[aria-haspopup="dialog"]')
    const drawer = container.querySelector('dialog')!
    expect(drawer.textContent).toContain('仅适用于 110㎡ 平层样板')
    expect(drawer.textContent).toContain('¥29,535')
    click('[data-ecosystem-btn="aqara_flagship"]')
    click('[data-quote-view-btn="room"]')
    expect(drawer.querySelector('[data-slot="quote-room-view"]')).not.toBeNull()
    expect(drawer.textContent).toContain('¥50,203')
    click('[data-quote-mode-btn="integrator"]')
    expect(
      drawer.querySelector('[data-proposal-tab="roughin"], [data-proposal-tab="delivery"]'),
    ).toBeNull()
    for (const tab of ['quote', 'automation']) {
      click(`[data-proposal-tab="${tab}"]`)
      expect(drawer.textContent).not.toMatch(noPrices)
      expect(drawer.querySelector('[data-focus-room]')).toBeNull()
    }
    click('[aria-label="关闭方案抽屉"]')
    expect(container.querySelector('dialog')).toBeNull()
    expect(container.innerHTML).not.toMatch(noPrices)
  })

  it('平层剧本等新视口就绪后才依次发出，手机智控或手动设备操作取消剩余步骤', () => {
    const { frame } = renderVilla()
    ready(frame)
    click('[aria-haspopup="dialog"]')
    click('[data-proposal-tab="automation"]')
    click('[data-preview-script="script-cinema"]')
    const residence = container.querySelector('iframe')!
    expect(new URL(residence.src).searchParams.get('plan')).toBe(RESIDENCE)
    const post = vi.spyOn(residence.contentWindow!, 'postMessage').mockImplementation(() => {})
    const commands = () =>
      post.mock.calls.filter(([message]) => message.kind === 'eevee:state_patch')
    act(() => vi.advanceTimersByTime(5000))
    expect(commands()).toHaveLength(0)
    ready(residence, RESIDENCE)
    act(() => vi.advanceTimersByTime(1300))
    expect(commands()).toHaveLength(2)
    sendFromFrame(residence, { kind: 'twin:device_toggled', actionText: '客厅主灯已关闭' })
    act(() => vi.advanceTimersByTime(5000))
    expect(commands()).toHaveLength(2)
  })

  it('引擎超时可重试，下载和报价仍可访问', () => {
    renderVilla()
    act(() => vi.advanceTimersByTime(15000))
    expect(container.textContent).toContain('重新加载')
    expect(container.querySelector('#desktop a')).not.toBeNull()
    expect(container.querySelector('[aria-haspopup="dialog"]')).not.toBeNull()
  })

  it('顶栏移除多余「背景」按钮，同时完整保留居中时间、天气、演示、氛围音乐与右侧手机智控入口 (#663)', () => {
    const { frame, postMessage } = renderVilla(RESIDENCE)
    settleOpening(frame, RESIDENCE)

    // #663: 不再渲染顶栏「背景」切换按钮，也不再下发 eevee:set_backdrop_style
    expect(container.querySelector('.gallery-backdrop')).toBeNull()
    expect(postMessage.mock.calls.some(([m]) => m?.kind === 'eevee:set_backdrop_style')).toBe(false)

    // #655 + #626: 顶栏中央控制仍保留时间、天气、自动播放与氛围背景音乐开关
    expect(container.querySelector('.gallery-header [data-picker="time"]')).not.toBeNull()
    expect(container.querySelector('.gallery-weather')).not.toBeNull()
    expect(container.querySelector('.gallery-play')).not.toBeNull()
    expect(container.querySelector('.gallery-audio')).not.toBeNull()

    // #642 + #655: 右侧「智控」触发器仍使用 Smartphone 手机图标
    const smartTrigger = container.querySelector<HTMLButtonElement>(
      '[data-action="smart-control-toggle"]',
    )
    expect(smartTrigger?.querySelector('[data-icon="smartphone"]')).not.toBeNull()
  })

  it('顶栏极简「漫游」按钮发送第一人称漫游协议并在漫游态收起干扰浮层 (#667)', () => {
    const { frame, postMessage } = renderVilla(RESIDENCE)
    settleOpening(frame, RESIDENCE)

    const tourBtn = container.querySelector<HTMLButtonElement>(
      '[data-action="first-person-tour-toggle"]',
    )
    expect(tourBtn).not.toBeNull()
    expect(tourBtn?.className).toContain('gallery-tour')
    expect(tourBtn?.getAttribute('aria-pressed')).toBe('false')

    // 点击「漫游」向 iframe 发送启动指令
    act(() => tourBtn!.click())
    expect(
      postMessage.mock.calls.some(
        ([m]) => m?.kind === 'eevee:first_person_tour' && m?.action === 'start',
      ),
    ).toBe(true)

    // 收到 iframe 漫游激活回执后，舞台打标 data-first-person-tour="true"
    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: window.location.origin,
          source: frame.contentWindow,
          data: {
            protocol: 'eevee.twin3d/1.0',
            kind: 'twin:first_person_tour_state',
            active: true,
            status: 'playing',
            actIndex: 0,
            actTitle: '远景俯冲 · 抵达入户门',
            actSubtitle: '离家布防暗态 · 平滑降至人眼视角',
            elapsedSec: 0,
            durationSec: 30.5,
          },
        }),
      )
    })
    expect(container.querySelector('.home-gallery')?.getAttribute('data-first-person-tour')).toBe(
      'true',
    )
    expect(tourBtn?.getAttribute('aria-pressed')).toBe('true')

    // 再次点击「漫游」发送退出指令，收到退出回执后解除漫游态
    act(() => tourBtn!.click())
    expect(
      postMessage.mock.calls.some(
        ([m]) => m?.kind === 'eevee:first_person_tour' && m?.action === 'stop',
      ),
    ).toBe(true)

    act(() => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: window.location.origin,
          source: frame.contentWindow,
          data: {
            protocol: 'eevee.twin3d/1.0',
            kind: 'twin:first_person_tour_state',
            active: false,
            status: 'idle',
            actIndex: 0,
            actTitle: '远景俯冲 · 抵达入户门',
            actSubtitle: '离家布防暗态 · 平滑降至人眼视角',
            elapsedSec: 0,
            durationSec: 30.5,
          },
        }),
      )
    })
    expect(container.querySelector('.home-gallery')?.getAttribute('data-first-person-tour')).toBe(
      'false',
    )
    expect(tourBtn?.getAttribute('aria-pressed')).toBe('false')
  })
})
