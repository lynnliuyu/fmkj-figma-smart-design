// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { EEVEE_TWIN3D_PROTOCOL_VERSION } from '@/lib/twin3d-payload'

import { CasaSerraHome } from './casa-serra-home'
import {
  SOLAR_MAX_HOUR,
  SOLAR_MIN_HOUR,
  clampSolarHour,
  formatSolarHour,
  isDarkSolarTheme,
  resolveSolarPeriod,
  themeFromSolarHour,
} from './solar-time'
import {
  GROWTH_STAGE_LOGS,
  MAX_VISIBLE_TRIGGER_LOGS,
  appendTriggerLog,
  formatDeviceToggledLog,
  formatPointSelectedLog,
  formatTriggerTimestamp,
  type TriggerLogEntry,
} from './trigger-log'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

const RESIDENCE = 'reference_residence_110'
const HOME_PROPS = {
  desktopAllowed: false,
  desktopReleases: { app: 'fanmeng-space', windows: null, mac: null } as const,
}

describe('solar-time helpers (#558)', () => {
  it('formats and clamps continuous solar hours cleanly across 06:00–23:30', () => {
    expect(formatSolarHour(6.0)).toBe('06:00')
    expect(formatSolarHour(6.4)).toBe('06:24')
    expect(formatSolarHour(11.2)).toBe('11:12')
    expect(formatSolarHour(17.6)).toBe('17:36')
    expect(formatSolarHour(21.3)).toBe('21:18')
    expect(formatSolarHour(23.5)).toBe('23:30')

    expect(clampSolarHour(2)).toBe(SOLAR_MIN_HOUR)
    expect(clampSolarHour(24)).toBe(SOLAR_MAX_HOUR)
    expect(clampSolarHour(14.75)).toBe(14.75)
  })

  it('maps solarHour to twin-3d StudioTheme (mist/sunny/sunset/night) and light/dark UI chrome', () => {
    expect(themeFromSolarHour(6.4)).toBe('mist')
    expect(isDarkSolarTheme(themeFromSolarHour(6.4))).toBe(false)
    expect(resolveSolarPeriod(6.4).id).toBe('dawn')

    expect(themeFromSolarHour(12.0)).toBe('sunny')
    expect(isDarkSolarTheme(themeFromSolarHour(12.0))).toBe(false)
    expect(resolveSolarPeriod(12.0).id).toBe('day')

    expect(themeFromSolarHour(17.5)).toBe('sunset')
    expect(isDarkSolarTheme(themeFromSolarHour(17.5))).toBe(true)
    expect(resolveSolarPeriod(17.5).id).toBe('sunset')

    expect(themeFromSolarHour(21.5)).toBe('night')
    expect(isDarkSolarTheme(themeFromSolarHour(21.5))).toBe(true)
    expect(resolveSolarPeriod(21.5).id).toBe('night')
  })
})

describe('trigger-log helpers (#558)', () => {
  it('enforces max-4 rolling window, deduplicates adjacent duplicates, and formats timestamps', () => {
    expect(formatTriggerTimestamp(new Date(2026, 11, 13, 9, 5, 7))).toBe('09:05:07')

    let list: TriggerLogEntry[] = []
    for (let i = 1; i <= 6; i++) {
      list = appendTriggerLog(
        list,
        { category: '阶段', title: `步骤 ${i}`, detail: `说明 ${i}`, tone: 'blueprint' },
        i,
      )
    }
    expect(list).toHaveLength(MAX_VISIBLE_TRIGGER_LOGS)
    expect(list.map((entry) => entry.title)).toEqual(['步骤 3', '步骤 4', '步骤 5', '步骤 6'])

    const deduped = appendTriggerLog(
      list,
      { category: '阶段', title: '步骤 6', detail: '说明 6', tone: 'blueprint' },
      7,
    )
    expect(deduped).toHaveLength(MAX_VISIBLE_TRIGGER_LOGS)
    expect(deduped.at(-1)?.id).toBe(6)
  })

  it('sanitizes raw internal pointId/roomId and emits readable Chinese device logs', () => {
    const pointLog = formatPointSelectedLog({
      protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
      kind: 'twin:point_selected',
      pointId: 'test-point-raw-id',
      roomId: 'villa_living_dining',
    })
    expect(pointLog).not.toBeNull()
    expect(pointLog?.title).toBe('客餐厅 · 智能设备')
    expect(JSON.stringify(pointLog)).not.toContain('test-point-raw-id')
    expect(JSON.stringify(pointLog)).not.toContain('villa_living_dining')

    const toggled = formatDeviceToggledLog({
      protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
      kind: 'twin:device_toggled',
      category: 'curtain',
      entityId: 'WIN_LIVING',
      label: '客厅落地窗帘',
      actionText: '已静音合拢',
      active: false,
    })
    expect(toggled.title).toBe('客厅落地窗帘 · 已静音合拢')
    const pref = formatDeviceToggledLog({
      protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
      kind: 'twin:device_toggled',
      category: 'network',
      entityId: 'NET_ROUTER',
      label: '客厅旗舰 AC 主路由',
      actionText: '客厅旗舰 AC 主路由 已开启',
      active: true,
    })
    expect(pref.title).toBe('客厅旗舰 AC 主路由 已开启')
    expect(GROWTH_STAGE_LOGS).toHaveLength(5)
  })
})

describe('CasaSerraHome Astryx solar slider & live trigger log feed (#558)', () => {
  let container: HTMLDivElement
  let root: ReturnType<typeof createRoot>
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
    vi.useFakeTimers()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      vi.fn(() => ({
        getExtension: () => ({ loseContext: () => {} }),
      })) as unknown as typeof HTMLCanvasElement.prototype.getContext,
    )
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
    vi.restoreAllMocks()
  })

  it('keeps SSR free of trigger log items and price leaks, then streams real events on ready/play/interaction', () => {
    const ssr = renderToStaticMarkup(<CasaSerraHome {...HOME_PROPS} initialDemo={RESIDENCE} />)
    expect(ssr).not.toContain('data-slot="trigger-log-feed"')
    expect(ssr).not.toMatch(/29,?535|50,?203|参考预算|¥/)

    act(() => root.render(<CasaSerraHome {...HOME_PROPS} initialDemo={RESIDENCE} />))
    const frame = container.querySelector('iframe')!
    const postMessage = vi.spyOn(frame.contentWindow!, 'postMessage').mockImplementation(() => {})

    act(() =>
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: window.location.origin,
          source: frame.contentWindow!,
          data: {
            protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
            kind: 'twin:ready',
            planId: RESIDENCE,
            entityCount: 58,
          },
        }),
      ),
    )

    const feed = container.querySelector('[data-slot="trigger-log-feed"]')
    expect(feed).not.toBeNull()
    expect(feed?.textContent).toContain('空间就绪 · 110㎡ 平层')

    // Open Solar Time Popover and verify continuous slider is rendered with 4 presets
    const timeTrigger = container.querySelector<HTMLButtonElement>('[data-picker="time"] button')!
    act(() => timeTrigger.click())
    const popover = container.querySelector('[data-slot="solar-time-popover"]')
    expect(popover).not.toBeNull()
    expect(popover?.querySelector('[role="slider"]')).not.toBeNull()
    expect(popover?.querySelectorAll('[role="option"]')).toHaveLength(4)

    // Pick Day preset -> updates dark-stage to light and appends real trigger log
    act(() => popover!.querySelector<HTMLElement>('[data-value="day"]')!.click())
    expect(container.querySelector('main')?.dataset.darkStage).toBe('false')
    expect(container.querySelector('main')?.dataset.solarHour).toBe('11:12')
    expect(postMessage).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'eevee:set_theme', theme: 'sunny', solarHour: 11.2 }),
      window.location.origin,
    )
    expect(feed?.textContent).toContain('日照切换 · 日间 11:12')

    // Start 2D->3D playback -> emits blueprint calibration and real #553 growth stages
    act(() => container.querySelector<HTMLButtonElement>('[aria-label="自动播放"]')!.click())
    expect(feed?.textContent).toContain('2D 建筑蓝图校准 · 110㎡ 平层')
    act(() => vi.advanceTimersByTime(6500))
    const items = feed!.querySelectorAll('[data-log-entry]')
    expect(items.length).toBeLessThanOrEqual(MAX_VISIBLE_TRIGGER_LOGS)
    expect(feed?.textContent).toMatch(/全屋家具与智能机电就位|全屋暖光依次点亮|场景触发/)

    // #579 frameless telemetry stream: no card shell, no toggle; newest at bottom, older fade upward
    expect(feed?.querySelector('button, .home-trigger-log-shell')).toBeNull()
    const ages = Array.from(items, (item) => Number(item.getAttribute('data-age')))
    expect(ages).toEqual([...ages].sort((a, b) => b - a))
    expect(ages.at(-1)).toBe(0)
    expect(items[items.length - 1].querySelector('[data-pulse="true"]')).not.toBeNull()
    expect(feed?.querySelectorAll('.home-trigger-log-detail')).toHaveLength(1)
  })
})
