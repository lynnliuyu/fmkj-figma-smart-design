// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@astryxdesign/core/Toast', () => ({
  useToast: () => vi.fn(),
}))

import { WiringStudio } from './wiring-studio'

describe('WiringStudio (/capabilities/wiring)', () => {
  let container: HTMLDivElement
  let root: Root
  const origAnimate = Element.prototype.animate

  beforeEach(() => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    Element.prototype.animate = vi.fn(() => ({
      cancel: vi.fn(),
      finish: vi.fn(),
      play: vi.fn(),
      pause: vi.fn(),
      onfinish: null,
      finished: Promise.resolve(),
    })) as unknown as typeof Element.prototype.animate
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => {
      root.unmount()
    })
    container.remove()
    Element.prototype.animate = origAnimate
  })

  it('开箱展示三室两厅矢量样板、红蓝平行管束与实时工程量估算', () => {
    act(() => {
      root.render(<WiringStudio projectSheets={[]} />)
    })

    expect(container.textContent).toContain('水电布线图')
    expect(container.textContent).toContain('活线大弯')
    expect(container.textContent).toContain('强电 PVC 管')
    expect(container.textContent).toContain('弱电 PVC 管')
    expect(container.textContent).toContain('较横平竖直省')

    const strongConduits = container.querySelectorAll('[data-conduit-system="strong"]')
    const weakConduits = container.querySelectorAll('[data-conduit-system="weak"]')
    expect(strongConduits.length).toBeGreaterThanOrEqual(5)
    expect(weakConduits.length).toBeGreaterThanOrEqual(4)
  })

  it('一键切换「横平竖直（标准）」后实时重算管线并更新对比指标', () => {
    act(() => {
      root.render(<WiringStudio projectSheets={[]} />)
    })

    const strongBefore = container.querySelector('[data-slot="metric-strong-meters"]')?.textContent
    const orthoRadio = [...container.querySelectorAll('[role="radio"], button')].find((el) =>
      el.textContent?.includes('横平竖直'),
    )
    expect(orthoRadio).toBeTruthy()

    act(() => {
      orthoRadio!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })

    const strongAfter = container.querySelector('[data-slot="metric-strong-meters"]')?.textContent
    expect(strongAfter).not.toBe(strongBefore)
    expect(container.textContent).toContain('较活线大弯多')
  })

  it('点击按空间明细行高亮对应回路并在检验栏显示管长与取消高亮', () => {
    act(() => {
      root.render(<WiringStudio projectSheets={[]} />)
    })

    const roomRows = container.querySelectorAll('[data-slot="wiring-room-breakdown"] button')
    expect(roomRows.length).toBeGreaterThan(0)

    act(() => {
      roomRows[0]!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })

    const inspector = container.querySelector('[data-slot="wiring-inspector-bar"]')
    expect(inspector?.textContent).toContain('取消高亮')
    expect(inspector?.textContent).toContain('管长')
  })

  it('可切换弱电图层开关并支持选择既有 Eevee 项目图纸一键生成布线图', () => {
    act(() => {
      root.render(
        <WiringStudio
          projectSheets={[
            {
              projectId: 'p-1',
              projectName: '观澜壹号 142㎡',
              sheetId: 's-1',
              sheetName: '一层平面图',
              url: '/demo-plans/sample.webp',
              width: 1200,
              height: 900,
              mmPerUnit: 10,
              areas: [
                {
                  id: 'a-1',
                  name: '客厅',
                  areaType: 'living',
                  rx0: 0.1,
                  ry0: 0.1,
                  rx1: 0.6,
                  ry1: 0.6,
                },
              ],
              points: [
                {
                  id: 'pt-1',
                  deviceType: 'downlight',
                  code: 'L1',
                  rx: 0.25,
                  ry: 0.25,
                  roomName: '客厅',
                  areaId: 'a-1',
                },
                {
                  id: 'pt-2',
                  deviceType: 'ceiling-ap',
                  code: 'AP1',
                  rx: 0.45,
                  ry: 0.35,
                  roomName: '客厅',
                  areaId: 'a-1',
                },
              ],
            },
          ]}
        />,
      )
    })

    // 切换隐藏弱电蓝管
    const weakToggle = [...container.querySelectorAll('button[aria-pressed]')].find((b) =>
      b.textContent?.includes('弱电蓝管'),
    )
    expect(weakToggle).toBeTruthy()
    act(() => {
      weakToggle!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    expect(container.querySelectorAll('[data-conduit-system="weak"]').length).toBe(0)

    // 恢复弱电蓝管后导入项目
    act(() => {
      weakToggle!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })

    const select = container.querySelector('select') as HTMLSelectElement | null
    expect(select).toBeTruthy()
    act(() => {
      select!.value = 'p-1::s-1'
      select!.dispatchEvent(new Event('change', { bubbles: true }))
    })

    expect(container.textContent).toContain('观澜壹号 142㎡')
    expect(container.querySelectorAll('[data-node-system="strong"]').length).toBe(1)
    expect(container.querySelectorAll('[data-node-system="weak"]').length).toBe(1)
  })
})
