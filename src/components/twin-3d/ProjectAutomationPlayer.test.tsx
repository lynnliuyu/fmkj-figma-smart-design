// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'

import type { EeveeProjectTwinPayload } from '@/lib/twin3d-payload'

import { Twin3dIframeHost } from './Twin3dIframeHost'

const GARAGE_PROJECT_PAYLOAD: EeveeProjectTwinPayload = {
  projectId: 'villa-shared',
  projectName: '海滨双车位别墅',
  points: [
    { id: 'pt-l1', code: 'L1', deviceType: 'downlight', areaId: 'living' },
    { id: 'pt-ev1', code: 'EV1', deviceType: 'ev-charger', areaId: 'garage' },
  ],
  shell: {
    walls: [{ id: 'w-g', start: [0, 0], end: [6000, 0], type: 'exterior', thickness: 240 }],
    openings: [
      { id: 'OP_GARAGE', wallId: 'w-g', type: 'garage_door', offsetAlongWall: 3000, width: 5200 },
    ],
    rooms: [
      {
        id: 'living',
        name: '客厅',
        type: 'living',
        polygon: [
          [0, 0],
          [5000, 0],
          [5000, 4000],
          [0, 4000],
        ],
      },
      {
        id: 'garage',
        name: '双车位车库',
        type: 'garage',
        polygon: [
          [0, 0],
          [6000, 0],
          [6000, 6000],
          [0, 6000],
        ],
      },
    ],
    furniture: [
      {
        id: 'car_1',
        roomId: 'garage',
        assetId: 'car_sedan',
        placement: { mode: 'world', position: [3000, 3000] },
      },
    ],
  },
}

it('queues until the project handshake, sends ordered patches and leaves share mode read-only', async () => {
  const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  const { navigation } = (
    window as unknown as {
      happyDOM: { settings: { navigation: { disableChildFrameNavigation: boolean } } }
    }
  ).happyDOM.settings
  navigation.disableChildFrameNavigation = true
  env.IS_REACT_ACT_ENVIRONMENT = true
  vi.useFakeTimers()
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  const payload: EeveeProjectTwinPayload = {
    projectId: 'project',
    projectName: '项目',
    points: [{ id: 'point', code: 'L1', deviceType: 'downlight', areaId: 'bed' }],
    shell: {
      walls: [],
      openings: [],
      rooms: [
        {
          id: 'bed',
          name: '次卧',
          type: 'bedroom',
          polygon: [
            [0, 0],
            [4000, 0],
            [4000, 4000],
            [0, 4000],
          ],
        },
      ],
    },
  }
  try {
    await act(async () =>
      root.render(<Twin3dIframeHost mode="share" payload={payload} automation />),
    )
    const iframe = container.querySelector('iframe')!
    const frameWindow = iframe.contentWindow!
    const post = vi.spyOn(frameWindow, 'postMessage').mockImplementation(() => undefined)
    const click = (text: string) =>
      act(async () => {
        Array.from(container.querySelectorAll('button'))
          .find((button) => button.textContent?.trim() === text)
          ?.click()
      })
    const ready = (planId: string, source = frameWindow) =>
      act(async () => {
        window.dispatchEvent(
          new MessageEvent('message', {
            origin: window.location.origin,
            source,
            data: { protocol: '1.0', kind: 'twin:ready', planId, entityCount: 1 },
          }),
        )
      })
    expect(iframe.src).toContain('perm=sandbox')
    await click('自动化剧本')
    await click('柔光起夜')
    expect(container.querySelector('[data-playback-status="waiting_3d"]')).not.toBeNull()
    await ready('eevee_project', window)
    await ready('initial-demo')
    expect(post).toHaveBeenCalledTimes(1)
    expect(post.mock.calls[0][0]).toMatchObject({
      kind: 'eevee:init_from_project',
      embedMode: 'share',
    })
    await act(async () => vi.advanceTimersByTimeAsync(2400))
    expect(post).toHaveBeenCalledTimes(1)
    await ready('eevee_project')
    await act(async () => vi.advanceTimersByTimeAsync(0))
    expect(post.mock.calls[1][0]).toMatchObject({
      kind: 'eevee:state_patch',
      commands: [{ id: 'light_bed', on: true }],
    })
    expect(container.querySelector('[aria-current="step"]')?.textContent).toContain('点亮柔光')
    await act(async () => vi.advanceTimersByTimeAsync(1200))
    await act(async () => vi.advanceTimersByTimeAsync(0))
    expect(post.mock.calls[2][0]).toMatchObject({
      kind: 'eevee:state_patch',
      commands: [{ id: 'light_bed', on: false }],
    })
    expect(container.querySelector('[aria-current="step"]')?.textContent).toContain('熄灭柔光')
    await act(async () => vi.advanceTimersByTimeAsync(1200))
    expect(container.querySelector('[data-playback-status="done"]')).not.toBeNull()
    expect(post).toHaveBeenCalledTimes(3)
  } finally {
    await act(async () => root.unmount())
    container.remove()
    vi.useRealTimers()
    navigation.disableChildFrameNavigation = false
    delete env.IS_REACT_ACT_ENVIRONMENT
  }
})

it('mounts standard autoplay + 5 whole-house scenes by default on project/share hosts, shows car-home scripts for garages, and keeps share mode zero-write read-only', async () => {
  const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  const { navigation } = (
    window as unknown as {
      happyDOM: { settings: { navigation: { disableChildFrameNavigation: boolean } } }
    }
  ).happyDOM.settings
  navigation.disableChildFrameNavigation = true
  env.IS_REACT_ACT_ENVIRONMENT = true
  vi.useFakeTimers()
  const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
    throw new Error('Share/design standard scene bar must never call fetch or write to DB')
  })
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  try {
    await act(async () =>
      root.render(<Twin3dIframeHost mode="share" payload={GARAGE_PROJECT_PAYLOAD} />),
    )
    const iframe = container.querySelector('iframe')!
    const frameWindow = iframe.contentWindow!
    const post = vi.spyOn(frameWindow, 'postMessage').mockImplementation(() => undefined)

    // Share mode defaults to pure-frontend perm=sandbox (zero fetch/DB writes) and mounts standard bar by default
    expect(iframe.src).toContain('perm=sandbox')
    expect(iframe.src).toContain('share=1')
    expect(container.querySelector('[data-slot="project-standard-scenes-bar"]')).not.toBeNull()
    expect(container.querySelector('[data-slot="project-car-home-badge"]')?.textContent).toContain(
      '人·车·家',
    )
    expect(container.textContent).toContain('沙盒体验')
    expect(container.querySelectorAll('[data-standard-scene]')).toHaveLength(5)

    // Complete handshake
    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: window.location.origin,
          source: frameWindow,
          data: { protocol: '1.0', kind: 'twin:ready', planId: 'initial-demo', entityCount: 1 },
        }),
      )
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: window.location.origin,
          source: frameWindow,
          data: {
            protocol: '1.0',
            kind: 'twin:ready',
            planId: 'eevee_villa-shared',
            entityCount: 2,
          },
        }),
      )
    })

    // Clicking each of the 5 standard scenes sends genuine eevee:set_scene
    for (const sceneId of ['home', 'bright', 'cinema', 'night', 'away'] as const) {
      const btn = container.querySelector<HTMLButtonElement>(`[data-standard-scene="${sceneId}"]`)!
      await act(async () => btn.click())
      expect(btn.getAttribute('aria-pressed')).toBe('true')
      expect(post).toHaveBeenCalledWith(
        { protocol: '1.0', kind: 'eevee:set_scene', sceneId },
        window.location.origin,
      )
    }

    // Clicking 自动演示 triggers 2D->3D laser scan morph first, then cycles scenes and car-home commands
    const autoBtn = container.querySelector<HTMLButtonElement>('[data-action="standard-autoplay"]')!
    expect(autoBtn.textContent).toContain('自动演示')
    await act(async () => autoBtn.click())
    expect(autoBtn.textContent).toContain('暂停演示')
    expect(post).toHaveBeenCalledWith(
      {
        protocol: '1.0',
        kind: 'eevee:set_view_mode',
        viewMode: '3d',
        animate: true,
        durationSec: 2.8,
      },
      window.location.origin,
    )

    // Pause mid-demo, then resume into scene cycling
    await act(async () => autoBtn.click())
    expect(autoBtn.textContent).toContain('继续演示')
    await act(async () => autoBtn.click())
    expect(autoBtn.textContent).toContain('暂停演示')
    expect(
      container
        .querySelector('[data-slot="project-automation-player"]')
        ?.getAttribute('data-active-scene'),
    ).toBe('home')

    // Advance through all scenes + car-home linkage steps to completion
    await act(async () => vi.advanceTimersByTimeAsync(25_000))
    expect(
      container
        .querySelector('[data-slot="project-automation-player"]')
        ?.getAttribute('data-autodemo-status'),
    ).toBe('done')
    expect(post).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'eevee:state_patch',
      }),
      window.location.origin,
    )

    // Expanding 自动化剧本 shows 人·车·家联动剧本 section for garage projects
    const toggleScriptsBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('自动化剧本'),
    )!
    await act(async () => toggleScriptsBtn.click())
    expect(
      container.querySelector('[data-slot="project-car-home-scripts"]')?.textContent,
    ).toContain('车辆回家入库联动全屋')

    // Zero fetch / zero DB write calls throughout
    expect(fetchSpy).not.toHaveBeenCalled()
  } finally {
    fetchSpy.mockRestore()
    await act(async () => root.unmount())
    container.remove()
    vi.useRealTimers()
    navigation.disableChildFrameNavigation = false
    delete env.IS_REACT_ACT_ENVIRONMENT
  }
})

it('preserves explicit readonly=1 / perm=view compatibility on share host', async () => {
  const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  const { navigation } = (
    window as unknown as {
      happyDOM: { settings: { navigation: { disableChildFrameNavigation: boolean } } }
    }
  ).happyDOM.settings
  navigation.disableChildFrameNavigation = true
  env.IS_REACT_ACT_ENVIRONMENT = true
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  try {
    await act(async () =>
      root.render(<Twin3dIframeHost mode="share" readonly payload={GARAGE_PROJECT_PAYLOAD} />),
    )
    const iframe = container.querySelector('iframe')!
    expect(iframe.src).toContain('share=1')
    expect(iframe.src).toContain('perm=view')
    expect(iframe.src).toContain('readonly=1')
    expect(container.textContent).toContain('只读预览')

    // Re-handshakes cleanly when iframe emits standby twin:ready even after reload or mode switch
    const frameWindow = iframe.contentWindow!
    const post = vi.spyOn(frameWindow, 'postMessage').mockImplementation(() => undefined)
    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: window.location.origin,
          source: frameWindow,
          data: {
            protocol: '1.0',
            kind: 'twin:ready',
            planId: '__eevee_client_standby__',
            entityCount: 0,
          },
        }),
      )
    })
    expect(post).toHaveBeenCalledTimes(1)
    expect(post.mock.calls[0]?.[0]).toMatchObject({
      kind: 'eevee:init_from_project',
      embedMode: 'share',
    })
    // Simulating iframe reload sending standby twin:ready again must re-deliver init_from_project
    await act(async () => {
      window.dispatchEvent(
        new MessageEvent('message', {
          origin: window.location.origin,
          source: frameWindow,
          data: {
            protocol: '1.0',
            kind: 'twin:ready',
            planId: '__eevee_client_standby__',
            entityCount: 0,
          },
        }),
      )
    })
    expect(post).toHaveBeenCalledTimes(2)
  } finally {
    await act(async () => root.unmount())
    container.remove()
    navigation.disableChildFrameNavigation = false
    delete env.IS_REACT_ACT_ENVIRONMENT
  }
})

it('suppresses ProjectAutomationPlayer footer and passes hud=frameless when hud="frameless" is set (#748)', async () => {
  const env = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  const { navigation } = (
    window as unknown as {
      happyDOM: { settings: { navigation: { disableChildFrameNavigation: boolean } } }
    }
  ).happyDOM.settings
  navigation.disableChildFrameNavigation = true
  env.IS_REACT_ACT_ENVIRONMENT = true
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  try {
    await act(async () =>
      root.render(
        <Twin3dIframeHost
          mode="design"
          hud="frameless"
          initialTheme="night"
          intro={false}
          payload={GARAGE_PROJECT_PAYLOAD}
        />,
      ),
    )
    const iframe = container.querySelector('iframe')!
    expect(iframe.src).toContain('embed=design')
    expect(iframe.src).toContain('hud=frameless')
    expect(iframe.src).toContain('theme=night')
    expect(iframe.src).toContain('intro=0')
    expect(container.querySelector('[data-slot="project-automation-player"]')).toBeNull()
    expect(container.querySelector('[data-slot="project-standard-scenes-bar"]')).toBeNull()
  } finally {
    await act(async () => root.unmount())
    container.remove()
    navigation.disableChildFrameNavigation = false
    delete env.IS_REACT_ACT_ENVIRONMENT
  }
})
