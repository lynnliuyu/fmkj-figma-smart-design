// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('next/dynamic', () => ({
  default: () => () => React.createElement('div', { 'data-testid': 'mock-card-3d' }),
}))

vi.mock('@astryxdesign/core/Toast', () => ({
  useToast: () => vi.fn(),
}))

import { cardInfoFromCompany } from '@/lib/business-card'
import { CardStudio } from './card-studio'

describe('CardStudio (/capabilities/business-card · #469)', () => {
  let host: HTMLDivElement
  let root: Root

  beforeEach(() => {
    if (!window.matchMedia) {
      window.matchMedia = vi.fn().mockReturnValue({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      }) as unknown as typeof window.matchMedia
    }
    if (!globalThis.ResizeObserver) {
      globalThis.ResizeObserver = class ResizeObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    }
    vi.spyOn(Element.prototype, 'animate').mockReturnValue({
      cancel() {},
      finish() {},
      pause() {},
      play() {},
      finished: Promise.resolve(),
    } as unknown as Animation)
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
  })

  afterEach(() => {
    act(() => root.unmount())
    host.remove()
    vi.restoreAllMocks()
  })

  it('保留冒烟契约（3 Tab + ZIP/PNG 导出 + 离屏导出画布），默认聚焦信息编辑并折叠低频选项', () => {
    act(() => {
      root.render(
        React.createElement(CardStudio, {
          defaultName: '林工程师',
          defaultInfo: {
            ...cardInfoFromCompany(
              {
                name: '繁梦空间',
                phone: '13800138000',
                wechat: 'fmkj_lin',
                address: '杭州市滨江区',
                logo: null,
                wechatQr: '/brand/wechat-qr.png',
              } as never,
              'https://fmkj.top',
            ),
            name: '林工程师',
            title: '全屋智能方案总监',
          },
        }),
      )
    })

    const studio = host.querySelector('[data-card-studio]')!
    expect(studio).not.toBeNull()

    // #509：名片已归口至「实用小工具」，提供清晰的返回链接
    const backLink = studio.querySelector<HTMLAnchorElement>('a[href="/capabilities/tools"]')
    expect(backLink).not.toBeNull()
    expect(backLink?.textContent).toContain('返回实用小工具')

    const tabs = [...studio.querySelectorAll('[role="tab"]')]
    expect(tabs).toHaveLength(3)
    expect(tabs.map((t) => t.getAttribute('aria-controls'))).toEqual([
      'card-panel-content',
      'card-panel-design',
      'card-panel-assets',
    ])
    expect(tabs[0]?.textContent).toContain('名片内容')
    expect(tabs[1]?.textContent).toContain('版面风格')
    expect(tabs[2]?.textContent).toContain('素材')

    // 默认直接展示高频名片内容输入框
    expect(studio.querySelector('input#card-name')).not.toBeNull()

    // 导出按钮契约：ZIP 主按钮 + 正/背面 PNG
    const exportBtns = [
      ...studio.querySelectorAll('[data-card-export-actions] button[data-card-export]'),
    ]
    expect(exportBtns.length).toBeGreaterThanOrEqual(3)
    const zipBtn = studio.querySelector('button[data-card-export="zip"]')
    expect(zipBtn).not.toBeNull()
    expect(zipBtn?.hasAttribute('disabled')).toBe(false)

    // 离屏导出画布包含正反两面
    const stage = document.querySelector('[data-card-export-stage]')
    expect(stage?.children).toHaveLength(2)

    // 切到「版面风格」：质感与配色微调默认折叠在 <details> 中
    act(() => (tabs[1] as HTMLButtonElement).click())
    const designDetails = studio.querySelector('#card-panel-design details')
    expect(designDetails).not.toBeNull()
    expect(designDetails?.hasAttribute('open')).toBe(false)

    // 切到「素材」：批量打包其它版面默认折叠在 <details> 中
    act(() => (tabs[2] as HTMLButtonElement).click())
    const assetsDetails = studio.querySelector('#card-panel-assets details')
    expect(assetsDetails).not.toBeNull()
    expect(assetsDetails?.hasAttribute('open')).toBe(false)
  })
})
