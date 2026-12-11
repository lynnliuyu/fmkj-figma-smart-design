// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const stableToast = vi.hoisted(() => vi.fn())
vi.mock('@astryxdesign/core/Toast', () => ({ useToast: () => stableToast }))

import { SheetCropper } from './sheet-cropper'

let container: HTMLDivElement
let root: Root
let origCreateImageBitmap: typeof globalThis.createImageBitmap | undefined
let origResizeObserver: typeof globalThis.ResizeObserver | undefined
let origGetContext: typeof HTMLCanvasElement.prototype.getContext

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)

  origCreateImageBitmap = globalThis.createImageBitmap
  origResizeObserver = globalThis.ResizeObserver
  origGetContext = HTMLCanvasElement.prototype.getContext

  globalThis.createImageBitmap = vi.fn(
    async () => ({ width: 800, height: 1200, close: vi.fn() }) as unknown as ImageBitmap,
  )
  globalThis.ResizeObserver = class {
    private cb: ResizeObserverCallback
    constructor(cb: ResizeObserverCallback) {
      this.cb = cb
    }
    observe() {
      this.cb(
        [{ contentRect: { width: 800, height: 600 } } as ResizeObserverEntry],
        this as unknown as ResizeObserver,
      )
    }
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver

  HTMLCanvasElement.prototype.getContext = vi.fn(function (this: HTMLCanvasElement) {
    const getDims = () => ({ width: this.width, height: this.height })
    return {
      fillStyle: '#ffffff',
      imageSmoothingQuality: 'high',
      fillRect: vi.fn(),
      clearRect: vi.fn(),
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      drawImage: vi.fn(),
      getImageData: vi.fn((_x: number, _y: number, w: number, h: number) => {
        const dims = getDims()
        const width = w || dims.width
        const height = h || dims.height
        return {
          width,
          height,
          data: new Uint8ClampedArray(width * height * 4).fill(255),
        }
      }),
    } as unknown as CanvasRenderingContext2D
  }) as unknown as typeof HTMLCanvasElement.prototype.getContext
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  if (origCreateImageBitmap) globalThis.createImageBitmap = origCreateImageBitmap
  if (origResizeObserver) globalThis.ResizeObserver = origResizeObserver
  HTMLCanvasElement.prototype.getContext = origGetContext
})

describe('SheetCropper 逆时针 / 顺时针 90° 旋转交互', () => {
  it('点击向左转 / 向右转 90° 及快捷键实时互换宽高并更新角度指示', async () => {
    const file = new File(['dummy'], '小红书歪拍户型图.png', { type: 'image/png' })
    const onCancel = vi.fn()
    const onConfirm = vi.fn(async () => {})

    await act(async () => {
      root.render(<SheetCropper file={file} onCancel={onCancel} onConfirm={onConfirm} />)
      await Promise.resolve()
      await Promise.resolve()
    })

    const angle = () => container.querySelector('[data-slot="crop-rotation-angle"]')?.textContent
    const size = () => container.querySelector('[data-slot="crop-current-size"]')?.textContent

    expect(angle()).toBe('原方向 0°')
    expect(size()).toContain('800 × 1200')

    // 点击「向右转 90°」：竖图 800×1200 → 横图 1200×800
    const cwBtn = container.querySelector('[data-slot="crop-rotate-cw"]') as HTMLButtonElement
    expect(cwBtn).not.toBeNull()
    await act(async () => {
      cwBtn.click()
    })
    expect(angle()).toBe('已旋转 90°')
    expect(size()).toContain('1200 × 800')

    // 点击「向左转 90°」：回到 0°（800×1200）
    const ccwBtn = container.querySelector('[data-slot="crop-rotate-ccw"]') as HTMLButtonElement
    await act(async () => {
      ccwBtn.click()
    })
    expect(angle()).toBe('原方向 0°')
    expect(size()).toContain('800 × 1200')

    // 快捷键 '[' 逆时针 90° → 270°（1200×800）
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '[' }))
    })
    expect(angle()).toBe('已旋转 270°')
    expect(size()).toContain('1200 × 800')
  })
})
