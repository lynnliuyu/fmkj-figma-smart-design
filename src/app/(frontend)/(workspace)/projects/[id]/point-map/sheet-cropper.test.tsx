// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const stableToast = vi.hoisted(() => vi.fn())
vi.mock('@astryxdesign/core/Toast', () => ({ useToast: () => stableToast }))

import { formatCropRotationLabel, formatCropRotationShort, SheetCropper } from './sheet-cropper'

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
  it('formatCropRotationLabel / Short 提供直觉方向读数，绝不显示反直觉的「已旋转 270°」', () => {
    expect(formatCropRotationLabel(0)).toBe('原方向 0°')
    expect(formatCropRotationLabel(1)).toBe('向右旋转 90°')
    expect(formatCropRotationLabel(2)).toBe('已旋转 180°')
    expect(formatCropRotationLabel(3)).toBe('向左旋转 90°')
    expect(formatCropRotationShort(0)).toBe('')
    expect(formatCropRotationShort(1)).toBe('右转 90°')
    expect(formatCropRotationShort(2)).toBe('180°')
    expect(formatCropRotationShort(3)).toBe('左转 90°')
  })

  it('点击向左转 / 向右转 90° 及快捷键实时互换宽高并更新直觉方向读数', async () => {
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
    expect(angle()).toBe('向右旋转 90°')
    expect(size()).toContain('1200 × 800（右转 90°）')

    // 再点「向右转 90°」：180°（800×1200）
    await act(async () => {
      cwBtn.click()
    })
    expect(angle()).toBe('已旋转 180°')
    expect(size()).toContain('800 × 1200（180°）')

    // 连续点两次「向左转 90°」：回到 0°（800×1200）
    const ccwBtn = container.querySelector('[data-slot="crop-rotate-ccw"]') as HTMLButtonElement
    await act(async () => {
      ccwBtn.click()
    })
    await act(async () => {
      ccwBtn.click()
    })
    expect(angle()).toBe('原方向 0°')
    expect(size()).toContain('800 × 1200')

    // 快捷键 '[' 逆时针 90° → 显示直觉「向左旋转 90°」（而非「已旋转 270°」），尺寸仍正确互换为 1200×800
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: '[' }))
    })
    expect(angle()).toBe('向左旋转 90°')
    expect(angle()).not.toContain('270°')
    expect(size()).toContain('1200 × 800（左转 90°）')
  })

  it('以 open aria-modal="true" 模态 dialog 且 z-50 层级挂载，确保避让右下角 z-40 AI 副驾气泡（#647）', async () => {
    const file = new File(['dummy'], '一层平面图.png', { type: 'image/png' })

    await act(async () => {
      root.render(<SheetCropper file={file} onCancel={vi.fn()} onConfirm={vi.fn(async () => {})} />)
      await Promise.resolve()
      await Promise.resolve()
    })

    const dialog = container.querySelector('dialog[open][aria-modal="true"]')
    expect(dialog).not.toBeNull()
    expect(dialog?.getAttribute('data-slot')).toBe('sheet-cropper')
    expect(dialog?.getAttribute('aria-label')).toBe('裁切图纸')
    expect(dialog?.className).toContain('z-50')
  })
})
