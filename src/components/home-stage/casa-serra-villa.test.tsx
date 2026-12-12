// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { EEVEE_TWIN3D_PROTOCOL_VERSION, type Twin3dDeviceCommand } from '@/lib/twin3d-payload'

import { CasaSerraHome } from './casa-serra-home'
import { resolveHomeDemo } from './villa-stage-data'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const VILLA = 'villa_garage_180'
const RESIDENCE = 'reference_residence_110'
const HOME_PROPS = {
  desktopAllowed: false,
  desktopReleases: { app: 'fanmeng-space', windows: null, mac: null } as const,
  wechatQrUrl: '/brand/wechat-contact-qr.jpg',
  wechatQrCaption: '扫码添加微信',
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
    const commands: Twin3dDeviceCommand[][] = []
    const postMessage = vi
      .spyOn(frame.contentWindow!, 'postMessage')
      .mockImplementation((message) => {
        if (message.kind === 'eevee:state_patch') commands.push(message.commands)
      })
    return { frame, commands, postMessage }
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

  it.each([{ demo: VILLA }, { plan: VILLA }])(
    'selects the villa from %o on the server',
    (query) => {
      const html = renderToStaticMarkup(
        <CasaSerraHome {...HOME_PROPS} initialDemo={resolveHomeDemo(query)} />,
      )
      expect(html).toContain(`data-demo="${VILLA}"`)
      expect(html).toContain('data-visual-progress="1.000"')
      expect(html).toContain('车位快充 · 11kW 能量流')
      expect(html).toContain('查看全屋交付方案书')
      expect(html).not.toContain('10.7m × 10.6m 改善三居')
      expect(html).not.toContain('¥')
      expect(html).not.toContain('29,535')
      expect(html).not.toContain('参考预算')
    },
  )

  it('rebuilds the iframe, drops old readiness and restores the default controls and quote', () => {
    act(() =>
      root.render(
        <CasaSerraHome {...HOME_PROPS} initialDemo={resolveHomeDemo({ demo: 'unknown' })} />,
      ),
    )
    const residenceFrame = container.querySelector('iframe')!
    ready(residenceFrame, RESIDENCE)
    expect(new URL(residenceFrame.src).searchParams.get('view')).toBe('2d')

    click(`[data-demo-select="${VILLA}"]`)
    const villaFrame = container.querySelector('iframe')!
    expect(villaFrame).not.toBe(residenceFrame)
    expect(new URL(villaFrame.src).searchParams.get('plan')).toBe(VILLA)
    expect(new URL(villaFrame.src).searchParams.get('view')).toBe('3d')
    expect(new URL(window.location.href).searchParams.get('demo')).toBe(VILLA)
    expect(container.querySelector('[data-ready="false"]')).not.toBeNull()
    expect(container.querySelectorAll('[data-script-btn]')).toHaveLength(4)

    ready(residenceFrame, RESIDENCE)
    expect(container.querySelector('[data-ready="false"]')).not.toBeNull()
    ready(villaFrame)

    const rootEl = container.querySelector('[data-slot="apple-home-studio"]')!
    const villaProposalCardText =
      container.querySelector('[data-slot="home-budget-pill"]')?.textContent ?? ''
    expect(villaProposalCardText).toContain('查看全屋交付方案书')
    expect(villaProposalCardText).not.toContain('¥')
    expect(villaProposalCardText).not.toContain('29,535')
    expect(villaProposalCardText).not.toContain('参考预算')

    expect(rootEl.getAttribute('data-cinema-camera')).toBe('overview')
    click('[data-cinema-preset="villa_garage"]')
    expect(rootEl.getAttribute('data-focused-room')).toBe('villa_garage')
    expect(rootEl.getAttribute('data-cinema-camera')).toBe('villa_garage')
    expect(
      container.querySelector('[data-cinema-preset="villa_garage"]')?.getAttribute('aria-pressed'),
    ).toBe('true')
    click('[data-cinema-preset="villa_terrace"]')
    expect(rootEl.getAttribute('data-focused-room')).toBe('villa_terrace')
    expect(rootEl.getAttribute('data-cinema-camera')).toBe('villa_terrace')
    click('[data-cinema-preset="overview"]')
    expect(rootEl.getAttribute('data-focused-room')).toBe('')
    expect(rootEl.getAttribute('data-cinema-camera')).toBe('overview')

    click('[data-slot="home-budget-pill"]')
    expect(container.textContent).toContain('报价与打印均来自示例 01')
    click('[aria-label="关闭方案抽屉"]')

    click(`[data-demo-select="${RESIDENCE}"]`)
    const newResidenceFrame = container.querySelector('iframe')!
    expect(newResidenceFrame).not.toBe(residenceFrame)
    expect(newResidenceFrame).not.toBe(villaFrame)
    expect(new URL(newResidenceFrame.src).searchParams.get('plan')).toBe(RESIDENCE)
    expect(
      container
        .querySelector('[data-slot="apple-home-studio"]')
        ?.getAttribute('data-visual-progress'),
    ).toBe('0.000')
    expect(container.querySelectorAll('[data-script-btn]')).toHaveLength(6)
    expect(container.querySelector('[data-cinema-preset="living_golden"]')).not.toBeNull()
    expect(container.querySelector('[data-slot="home-budget-pill"]')?.textContent).toContain(
      '¥29,535',
    )
  })

  it.each<{ id: string; commands: Twin3dDeviceCommand[][] }>([
    {
      id: 'villa-arrive',
      commands: [
        [{ type: 'garage_door', id: 'OP_GARAGE', openPercent: 100 }],
        [{ type: 'vehicle.arrive', id: 'car_bay_1' }],
        [{ type: 'garage_door', id: 'OP_GARAGE', openPercent: 0 }],
      ],
    },
    {
      id: 'villa-ev-charging',
      commands: [
        [{ type: 'ev_charger', id: 'ev_charger_1', charging: true, powerKw: 11 }],
        [{ type: 'ev_charger', id: 'ev_charger_1', charging: false, powerKw: 0 }],
      ],
    },
    {
      id: 'villa-depart',
      commands: [
        [{ type: 'vehicle.depart', id: 'car_bay_1' }],
        [{ type: 'garage_door', id: 'OP_GARAGE', openPercent: 0 }],
        [{ type: 'scene', sceneId: 'away' }],
      ],
    },
    {
      id: 'villa-precondition',
      commands: [
        [{ type: 'garage_door', id: 'OP_GARAGE', openPercent: 0 }],
        [{ type: 'vehicle.precondition', id: 'car_bay_1', mode: 'heating', targetTempC: 26 }],
        [{ type: 'vehicle.precondition', id: 'car_bay_1', mode: 'cooling', targetTempC: 21 }],
      ],
    },
  ])('queues $id at cold start and sends each protocol step once', ({ id, commands: expected }) => {
    const { frame, commands, postMessage } = renderVilla()
    click(`[data-script-btn="${id}"]`)
    act(() => vi.advanceTimersByTime(20_000))
    const player = container.querySelector('[data-slot="automation-player-card"]')!
    expect(player.getAttribute('data-playback-status')).toBe('waiting_3d')
    expect(player.getAttribute('data-expanded')).toBe('false')
    expect(commands).toEqual([])

    ready(frame)
    expect(player.getAttribute('data-playback-status')).toBe('running')
    expect(commands.slice(1)).toEqual(expected.slice(0, 1))
    // #468：人·车·家剧本在当前大视野全景下直接演示，绝不强切车库近景（零 eevee:camera_focus）
    expect(postMessage).not.toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'eevee:camera_focus' }),
      window.location.origin,
    )
    act(() => vi.advanceTimersByTime(20_000))
    expect(commands.slice(1)).toEqual(expected)
    expect(player.getAttribute('data-playback-status')).toBe('done')
    expect(postMessage).not.toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'eevee:camera_focus' }),
      window.location.origin,
    )
  })

  it('stops the charge demo when closed, and reports engine-rejected preconditioning', () => {
    const { frame, commands } = renderVilla()
    ready(frame)
    click('[data-script-btn="villa-ev-charging"]')
    click('[data-action="close-automation-player"]')
    expect(commands.at(-1)).toEqual([
      { type: 'ev_charger', id: 'ev_charger_1', charging: false, powerKw: 0 },
    ])

    click('[data-script-btn="villa-precondition"]')
    act(() => vi.advanceTimersByTime(3200))
    sendFromFrame(frame, {
      kind: 'twin:device_toggled',
      category: 'vehicle',
      entityId: 'car_bay_1',
      active: false,
      actionText: '车库门未完全闭合',
    })
    act(() => vi.advanceTimersByTime(20_000))
    expect(container.querySelector('[data-playback-status="rejected"]')?.textContent).toContain(
      '车库门未完全闭合',
    )
    expect(commands.at(-1)).toEqual([
      { type: 'vehicle.precondition', id: 'car_bay_1', mode: 'heating', targetTempC: 26 },
    ])
  })

  it('keeps the live chain, scene and segmented controls in sync across interruptions', () => {
    const { frame } = renderVilla()
    ready(frame)
    const selected = (label: string) =>
      container.querySelector(`fieldset[aria-label="${label}"] [aria-pressed="true"]`)?.textContent
    const chain = () => container.querySelector('[data-slot="home-device-chain"]')
    expect(container.querySelector('a[href="/asset-lab"]')?.textContent).toContain('3D 资产展台')
    click('[data-standard-scene-btn="cinema"]')
    expect(chain()?.textContent).toContain('家庭影院')
    expect(chain()?.textContent).toContain('窗帘静音合拢')
    click('[data-script-btn="villa-arrive"]')
    expect(selected('车库门')).toBe('开门')
    expect(chain()?.querySelector('[aria-current="step"]')?.textContent).toBe('车库开门')
    act(() => vi.advanceTimersByTime(1800))
    expect(chain()?.querySelector('[aria-current="step"]')?.textContent).toBe('入库亮灯')
    expect(
      container.querySelector('[data-standard-scene-btn="home"][aria-pressed="true"]'),
    ).not.toBeNull()
    click('[data-script-btn="villa-ev-charging"]')
    expect(selected('11kW 车位')).toBe('启动充电')
    click('[data-action="close-automation-player"]')
    expect(selected('11kW 车位')).toBe('停止充电')
    expect(chain()).toBeNull()
    click('fieldset[aria-label="座舱备车"] button')
    expect(selected('座舱备车')).toBe('备车预热')
    sendFromFrame(frame, {
      kind: 'twin:device_toggled',
      category: 'vehicle',
      entityId: 'vehicle_car_bay_1',
      active: false,
      actionText: '车库门未完全闭合',
    })
    expect(selected('座舱备车')).toBeUndefined()
    expect(container.querySelector('[data-slot="spatial-action-toast"]')?.textContent).toContain(
      '车库门未完全闭合',
    )
    click(`[data-demo-select="${RESIDENCE}"]`)
    click(`[data-demo-select="${VILLA}"]`)
    expect(selected('车库门')).toBe('关门')
  })

  it('renders top autoplay + 01-04 stages and 5 standard whole-house scenes sending real setScene messages', () => {
    const html = renderToStaticMarkup(<CasaSerraHome {...HOME_PROPS} initialDemo={VILLA} />)
    expect(html).toContain('自动演进')
    expect(html).toContain('全屋场景')
    for (const label of ['归家欢迎', '亲友会客', '家庭影院', '柔和起夜', '离家布防']) {
      expect(html).toContain(label)
    }
    expect(html).not.toContain('¥')
    expect(html).not.toContain('29,535')
    expect(html).not.toContain('50,203')
    expect(html).not.toContain('参考预算')

    const { frame, postMessage } = renderVilla()
    const rootEl = container.querySelector('[data-slot="apple-home-studio"]')!
    expect(container.querySelectorAll('[data-standard-scene-btn]')).toHaveLength(5)
    expect(container.querySelector('[data-action="toggle-autoplay"]')?.textContent).toContain(
      '自动演进',
    )

    // Cold-start queue: clicking a standard scene before twin:ready flushes on ready
    click('[data-standard-scene-btn="cinema"]')
    expect(rootEl.getAttribute('data-standard-scene')).toBe('cinema')
    ready(frame)
    expect(postMessage).toHaveBeenCalledWith(
      { protocol: EEVEE_TWIN3D_PROTOCOL_VERSION, kind: 'eevee:set_scene', sceneId: 'cinema' },
      window.location.origin,
    )

    // Switching all 5 standard scenes sends genuine eevee:set_scene to twin-3d
    for (const sceneId of ['home', 'bright', 'cinema', 'night', 'away'] as const) {
      click(`[data-standard-scene-btn="${sceneId}"]`)
      expect(rootEl.getAttribute('data-standard-scene')).toBe(sceneId)
      expect(
        container
          .querySelector(`[data-standard-scene-btn="${sceneId}"]`)
          ?.getAttribute('aria-pressed'),
      ).toBe('true')
      expect(postMessage).toHaveBeenCalledWith(
        { protocol: EEVEE_TWIN3D_PROTOCOL_VERSION, kind: 'eevee:set_scene', sceneId },
        window.location.origin,
      )
    }
  })

  it('keeps the wide overview camera for scenes, time, weather, overlays, scripts and car-home controls; only bottom camera buttons fly in (#468)', () => {
    const { frame, postMessage } = renderVilla()
    ready(frame)
    const cameraFocusCalls = () =>
      postMessage.mock.calls.filter(
        ([msg]) => (msg as { kind?: string } | undefined)?.kind === 'eevee:camera_focus',
      )

    for (const sceneId of ['home', 'bright', 'cinema', 'night', 'away'] as const) {
      click(`[data-standard-scene-btn="${sceneId}"]`)
    }
    for (const btn of container.querySelectorAll<HTMLButtonElement>('[data-time-btn]')) {
      act(() => btn.click())
    }
    for (const btn of container.querySelectorAll<HTMLButtonElement>('[data-weather-btn]')) {
      act(() => btn.click())
    }
    for (const action of [
      'toggle-translucent-walls',
      'toggle-floor-heating',
      'toggle-wifi-coverage',
    ]) {
      click(`[data-action="${action}"]`)
    }
    for (const script of [
      'villa-arrive',
      'villa-ev-charging',
      'villa-depart',
      'villa-precondition',
    ]) {
      click(`[data-script-btn="${script}"]`)
      act(() => vi.advanceTimersByTime(20_000))
    }
    const quickControls = container.querySelector(
      '[data-slot="desktop-right-rail"] [aria-label="人·车·家快捷控制"]',
    )!
    for (const btn of quickControls.querySelectorAll<HTMLButtonElement>('button')) {
      act(() => btn.click())
    }
    expect(cameraFocusCalls()).toEqual([])

    // 仅主动点击底部机位按钮时才平滑飞往局部特写
    click('[data-slot="home-cinema-cameras"] [data-cinema-preset="villa_garage"]')
    expect(cameraFocusCalls()).toEqual([
      [
        expect.objectContaining({ kind: 'eevee:camera_focus', roomId: 'villa_garage' }),
        window.location.origin,
      ],
    ])
  })

  it('plays villa autoplay from 0% laser scan to 100%, supports pause/resume, and segues into car-home welcome script', () => {
    let fakeNow = 1000
    const nowSpy = vi.spyOn(performance, 'now').mockImplementation(() => fakeNow)
    const rafQueue = new Map<number, FrameRequestCallback>()
    let nextRafId = 1
    const rafSpy = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((cb: FrameRequestCallback) => {
        const id = nextRafId++
        rafQueue.set(id, cb)
        return id
      })
    const cancelRafSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
      rafQueue.delete(id)
    })

    const advanceFrames = (count: number, deltaMs: number) => {
      act(() => {
        for (let i = 0; i < count && rafQueue.size > 0; i += 1) {
          fakeNow += deltaMs
          const callbacks = Array.from(rafQueue.values())
          rafQueue.clear()
          for (const cb of callbacks) cb(fakeNow)
        }
      })
    }

    try {
      const { frame, postMessage } = renderVilla()
      ready(frame)
      const rootEl = container.querySelector('[data-slot="apple-home-studio"]')!
      const autoBtn = container.querySelector(
        'button[data-action="toggle-autoplay"]',
      ) as HTMLButtonElement
      expect(rootEl.getAttribute('data-visual-progress')).toBe('1.000')
      expect(autoBtn.textContent).toContain('自动演进')

      // Start autoplay -> resets to 0% 2D and dispatches setHeroProgress(0)
      act(() => autoBtn.click())
      expect(rootEl.getAttribute('data-visual-progress')).toBe('0.000')
      expect(rootEl.getAttribute('data-auto-playing')).toBe('true')
      expect(autoBtn.textContent).toContain('暂停')
      expect(postMessage).toHaveBeenCalledWith(
        { protocol: EEVEE_TWIN3D_PROTOCOL_VERSION, kind: 'eevee:set_hero_progress', progress: 0 },
        window.location.origin,
      )

      // Advance into mid laser-scan phase and pause
      advanceFrames(50, 80)
      const midProgress = Number(rootEl.getAttribute('data-visual-progress'))
      expect(midProgress).toBeGreaterThan(0.25)
      expect(midProgress).toBeLessThan(0.75)

      act(() => autoBtn.click())
      expect(rootEl.getAttribute('data-auto-playing')).toBe('false')
      expect(autoBtn.textContent).toContain('自动演进')
      const pausedProgress = Number(rootEl.getAttribute('data-visual-progress'))
      advanceFrames(10, 80)
      expect(Number(rootEl.getAttribute('data-visual-progress'))).toBeCloseTo(pausedProgress, 2)

      // Resume to 100% completion -> marks replay, applies welcome scene and segues to villa-arrive script
      act(() => autoBtn.click())
      expect(autoBtn.textContent).toContain('暂停')
      advanceFrames(120, 80)
      expect(rootEl.getAttribute('data-visual-progress')).toBe('1.000')
      expect(rootEl.getAttribute('data-auto-playing')).toBe('false')
      expect(autoBtn.textContent).toContain('重播')
      expect(postMessage).toHaveBeenCalledWith(
        { protocol: EEVEE_TWIN3D_PROTOCOL_VERSION, kind: 'eevee:set_scene', sceneId: 'home' },
        window.location.origin,
      )
      expect(rootEl.getAttribute('data-active-script')).toBe('villa-arrive')
      expect(
        container
          .querySelector('[data-slot="automation-player-card"]')
          ?.getAttribute('data-script-id'),
      ).toBe('villa-arrive')
    } finally {
      nowSpy.mockRestore()
      rafSpy.mockRestore()
      cancelRafSpy.mockRestore()
    }
  })
})
