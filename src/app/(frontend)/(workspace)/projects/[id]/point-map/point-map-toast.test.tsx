// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { ShowToastFn } from '@astryxdesign/core/Toast'
import {
  POINT_MAP_TOAST_BOTTOM_INSET,
  PointMapToastViewport,
  usePointMapToast,
} from './point-map-toast'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => {
    root.unmount()
  })
  host.remove()
})

describe('PointMapToastViewport 与 usePointMapToast 防遮挡与防堆叠 (#492)', () => {
  it('Toast 容器 bottom inset 抬升至 32px 状态栏上方，且连续触发时就地合并替换不纵向堆叠', () => {
    let showToast!: ShowToastFn
    function Harness() {
      showToast = usePointMapToast()
      return React.createElement('div', { 'data-testid': 'canvas-harness' }, 'canvas')
    }

    act(() => {
      root.render(React.createElement(PointMapToastViewport, null, React.createElement(Harness)))
    })

    // 连续触发 3 条不同提示：应就地合并替换，始终只渲染 1 条，绝不纵向堆叠遮画布
    act(() => {
      showToast({ body: '点位图已保存' })
      showToast({ body: '已切换为规范建筑白底图（0 扣费）' })
      showToast({ body: '已复制 2 个对象' })
    })

    const region = document.body.querySelector('[role="region"]') as HTMLElement | null
    expect(region).not.toBeNull()
    expect(region?.style.bottom).toBe(`${POINT_MAP_TOAST_BOTTOM_INSET}px`)
    expect(region?.style.getPropertyValue('--astryx-layer-inset-block-end')).toBe(
      `${POINT_MAP_TOAST_BOTTOM_INSET}px`,
    )
    // 44px bottom inset + 16px Astryx padding-bottom = 60px > 41px 工作区底栏上沿（留足 ~19px 净空）
    expect(POINT_MAP_TOAST_BOTTOM_INSET).toBeGreaterThanOrEqual(44)

    const rows = document.body.querySelectorAll('[data-toast-id]')
    expect(rows).toHaveLength(1)
    expect(rows[0]?.textContent).toContain('已复制 2 个对象')
    expect(rows[0]?.textContent).not.toContain('点位图已保存')
  })

  it('loading 提示被后续结果提示就地覆盖后，finally 调用 dismissLoading 不会误关最新结果提示', () => {
    let showToast!: ShowToastFn
    function Harness() {
      showToast = usePointMapToast()
      return null
    }

    act(() => {
      root.render(React.createElement(PointMapToastViewport, null, React.createElement(Harness)))
    })

    let dismissLoading!: () => void
    act(() => {
      dismissLoading = showToast({ body: '正在生成图片…', isAutoHide: false })
    })
    expect(document.body.querySelectorAll('[data-toast-id]')).toHaveLength(1)

    act(() => {
      showToast({ body: '已导出（A3 · 1:50）' })
      dismissLoading()
    })

    const rows = document.body.querySelectorAll('[data-toast-id]')
    expect(rows).toHaveLength(1)
    expect(rows[0]?.textContent).toContain('已导出（A3 · 1:50）')
  })
})
