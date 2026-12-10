// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'

import type { EeveeProjectTwinPayload } from '@/lib/twin3d-payload'

import { Twin3dIframeHost } from './Twin3dIframeHost'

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
    expect(iframe.src).toContain('perm=view')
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
