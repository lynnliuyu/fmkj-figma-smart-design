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

  function renderVilla() {
    act(() => root.render(<CasaSerraHome {...HOME_PROPS} initialDemo={VILLA} />))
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
    const field = container.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)!
    field.value = value
    act(() => field.dispatchEvent(new Event('change', { bubbles: true })))
  }

  it.each([{ demo: VILLA }, { plan: VILLA }])('服务端按 %o 选中独栋，绝无平层报价', (query) => {
    const html = renderToStaticMarkup(
      <CasaSerraHome {...HOME_PROPS} initialDemo={resolveHomeDemo(query)} />,
    )
    expect(html).toContain(`data-demo="${VILLA}"`)
    expect(html).not.toMatch(noPrices)
    expect(html).not.toContain('10.7m × 10.6m')
    expect(html).not.toContain('proposal-drawer')
  })

  it('双向切换始终直达 3D，旧视口的 ready 无效，保留用户选择的天光', () => {
    const { frame } = renderVilla()
    ready(frame)
    select('时间', 'dawn')
    click(`[data-demo-select="${RESIDENCE}"]`)
    const residence = container.querySelector('iframe')!
    expect(residence).not.toBe(frame)
    expect(new URL(residence.src).searchParams.get('view')).toBe('3d')
    expect(new URL(window.location.href).searchParams.has('demo')).toBe(false)
    ready(frame)
    expect(container.querySelector('fieldset')!.disabled).toBe(true)
    const post = vi.spyOn(residence.contentWindow!, 'postMessage').mockImplementation(() => {})
    ready(residence, RESIDENCE)
    expect(post).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'eevee:set_theme', solarHour: 6.4 }),
      window.location.origin,
    )
    click(`[data-demo-select="${VILLA}"]`)
    expect(new URL(window.location.href).searchParams.get('demo')).toBe(VILLA)
    expect(container.innerHTML).not.toMatch(noPrices)
  })

  it('关闭标注并通过真实 iframe 协议切换四种时间、四种天气和五种场景', () => {
    const { frame, postMessage } = renderVilla()
    const params = new URL(frame.src).searchParams
    expect(params.get('plan')).toBe(VILLA)
    expect(params.get('embed')).toBe('hero')
    expect(params.get('view')).toBe('3d')
    expect(params.get('intro')).toBe('0')
    ready(frame)
    const sent = (payload: object) =>
      expect(postMessage).toHaveBeenCalledWith(
        expect.objectContaining(payload),
        window.location.origin,
      )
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
    for (const [key, sceneId] of Object.entries({
      guest: 'bright',
      cinema: 'cinema',
      night: 'night',
      away: 'away',
      welcome: 'home',
    })) {
      select('场景', key)
      sent({ kind: 'eevee:set_scene', sceneId })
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

  it('仅主动开始轮播，暂停或设备操作后不再切换场景', () => {
    const { frame, postMessage } = renderVilla()
    ready(frame)
    const scenes = () =>
      postMessage.mock.calls
        .map(([message]) => message)
        .filter((message) => message.kind === 'eevee:set_scene')
        .map((message) => message.sceneId)
    act(() => vi.advanceTimersByTime(6000))
    expect(scenes()).toEqual(['home'])
    click('[aria-label="自动播放"]')
    act(() => vi.advanceTimersByTime(5000))
    expect(scenes()).toEqual(['home', 'bright'])
    act(() => vi.advanceTimersByTime(5000))
    expect(scenes()).toEqual(['home', 'bright', 'cinema'])
    click('[aria-label="暂停播放"]')
    act(() => vi.advanceTimersByTime(6000))
    expect(scenes()).toHaveLength(3)
    click('[aria-label="自动播放"]')
    sendFromFrame(frame, { kind: 'twin:device_toggled', actionText: '设备已开启' })
    act(() => vi.advanceTimersByTime(6000))
    expect(scenes()).toHaveLength(3)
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

  it('平层剧本等新视口就绪后才依次发出，手选场景取消剩余步骤', () => {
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
    select('场景', 'away')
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
})
