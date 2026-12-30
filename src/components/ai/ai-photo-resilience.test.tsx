// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const toastMock = vi.fn()
vi.mock('next/navigation', () => ({
  usePathname: () => '/ai',
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
}))
vi.mock('@astryxdesign/core/Toast', () => ({
  useToast: () => toastMock,
}))

import { createIdleAbort, formatHttpChatError, formatHttpUploadError } from './ai-dock-helpers'
import { readAiChatStream, resolveAiRequestError, uploadStagedAttachments } from './ai-chat-client'
import { compressAiImage, formatFileSize, isHeicFile } from './ai-image-compress'
import { AiSidebarDock } from './ai-sidebar-dock'

describe('AI 照片上传与流式稳定性回归', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    sessionStorage.clear()
    toastMock.mockClear()
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
    if (!Element.prototype.scrollTo) {
      Object.defineProperty(Element.prototype, 'scrollTo', { value: () => {}, writable: true })
    }
    if (!globalThis.ResizeObserver) {
      vi.stubGlobal(
        'ResizeObserver',
        class {
          observe() {}
          unobserve() {}
          disconnect() {}
        },
      )
    }
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-photo-preview')
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {})
  })

  afterEach(async () => {
    vi.useRealTimers()
    await act(async () => root.unmount())
    container.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('HEIC 检测、体积格式化与 HTTP 413/504/401 错误映射清晰', () => {
    expect(isHeicFile({ name: 'IMG_1024.HEIC', type: '' })).toBe(true)
    expect(isHeicFile({ name: 'photo.heif', type: 'image/heif' })).toBe(true)
    expect(isHeicFile({ name: 'room.jpg', type: 'image/jpeg' })).toBe(false)
    expect(formatFileSize(512)).toBe('1 KB')
    expect(formatFileSize(3.2 * 1024 * 1024)).toBe('3.2 MB')

    expect(formatHttpUploadError(413, 'room.jpg')).toContain('12MB')
    expect(formatHttpUploadError(504, 'room.jpg')).toContain('504')
    expect(formatHttpUploadError(401, 'room.jpg')).toContain('登录已过期')
    expect(formatHttpUploadError(400, 'room.jpg', '自定义原因')).toBe('自定义原因')
    expect(formatHttpChatError(502)).toContain('502')
  })

  it('compressAiImage 在不支持环境/小图/DXF/HEIC 下安全透传，大图经 createImageBitmap 等比压缩', async () => {
    const smallJpg = new File([new Uint8Array(1024)], 'small.jpg', { type: 'image/jpeg' })
    expect(await compressAiImage(smallJpg)).toBe(smallJpg)

    const largeDxf = new File([new Uint8Array(3 * 1024 * 1024)], 'plan.dxf', { type: '' })
    expect(await compressAiImage(largeDxf)).toBe(largeDxf)

    const largeHeic = new File([new Uint8Array(3 * 1024 * 1024)], 'IMG.HEIC', {
      type: 'image/heic',
    })
    expect(await compressAiImage(largeHeic)).toBe(largeHeic)

    const bigPhoto = new File([new Uint8Array(4 * 1024 * 1024)], 'IMG_0001.jpg', {
      type: 'image/jpeg',
    })
    const close = vi.fn()
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => ({ width: 4000, height: 3000, close })),
    )
    const drawImage = vi.fn()
    const fillRect = vi.fn()
    const mockCtx = {
      fillStyle: '',
      fillRect,
      drawImage,
    }
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
      (() => mockCtx) as unknown as typeof HTMLCanvasElement.prototype.getContext,
    )
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb) => {
      cb(new Blob([new Uint8Array(300_000)], { type: 'image/jpeg' }))
    })

    const compressed = await compressAiImage(bigPhoto)
    expect(compressed).not.toBe(bigPhoto)
    expect(compressed.type).toBe('image/jpeg')
    expect(compressed.size).toBe(300_000)
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 2048, 1536)
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('compressAiImage 解码抛错时安全降级回原文件，绝不抛出阻塞主流程', async () => {
    const bigPhoto = new File([new Uint8Array(3 * 1024 * 1024)], 'corrupt.jpg', {
      type: 'image/jpeg',
    })
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => {
        throw new Error('decode error')
      }),
    )
    expect(await compressAiImage(bigPhoto)).toBe(bigPhoto)
  })

  it('拖入 HEIC 照片立即给出可操作提示，不生成破图也不卡住', async () => {
    const fetchMock = vi.fn(async (_url: string) => Response.json({ conversations: [] }))
    vi.stubGlobal('fetch', fetchMock)

    const heic = new File([new Uint8Array([0, 0, 0, 24])], 'IMG_9999.HEIC', {
      type: 'image/heic',
    })
    await act(async () => {
      root.render(
        <AiSidebarDock
          plugins={[]}
          projects={[]}
          credits={100}
          configured
          userId="u-heic"
          droppedFiles={[heic]}
        />,
      )
      await Promise.resolve()
    })

    expect(container.querySelector('[data-slot="ai-staged-attachment"]')).toBeNull()
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'error',
        body: expect.stringContaining('HEIC'),
      }),
    )
    expect(fetchMock.mock.calls.filter(([u]) => u === '/ai/upload')).toHaveLength(0)
  })

  it('在 composer 上 drop 文件（stopPropagation）后，父级 dockDragging 遮罩必须立即清除', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ conversations: [] })),
    )
    await act(async () => {
      root.render(
        <AiSidebarDock plugins={[]} projects={[]} credits={100} configured userId="u-drag" />,
      )
      await Promise.resolve()
    })

    const dock = container.querySelector('[data-slot="ai-sidebar-dock"]')!
    const composer = container.querySelector('[data-slot="ai-composer"]')!
    const file = new File([new Uint8Array([1, 2, 3])], 'room.jpg', { type: 'image/jpeg' })

    const makeDragEvent = (type: string, withFiles: boolean) => {
      const ev = new Event(type, { bubbles: true, cancelable: true }) as Event & {
        dataTransfer: unknown
      }
      ev.dataTransfer = {
        types: ['Files'],
        files: withFiles ? [file] : [],
      }
      return ev
    }

    await act(async () => {
      dock.dispatchEvent(makeDragEvent('dragover', false))
    })
    expect(container.textContent).toContain('松开上传文件')

    await act(async () => {
      composer.dispatchEvent(makeDragEvent('dragover', false))
      composer.dispatchEvent(makeDragEvent('drop', true))
      await Promise.resolve()
    })
    expect(container.textContent).not.toContain('松开上传文件')
    expect(container.querySelector('[data-slot="ai-staged-attachment"]')).toBeTruthy()
  })

  it('/ai/upload 返回 HTML 413 或 504 时释放 loading、恢复暂存照片并提示明确错误，可再次发送', async () => {
    let uploadAttempt = 0
    const fetchMock = vi.fn(async (url: string) => {
      if (url === '/ai/conversations') return Response.json({ conversations: [] })
      if (url === '/ai/upload') {
        uploadAttempt++
        if (uploadAttempt === 1) {
          return new Response('<html>504 Gateway Time-out</html>', {
            status: 504,
            headers: { 'Content-Type': 'text/html' },
          })
        }
        return Response.json({
          ok: true,
          mediaId: 'm-retry',
          url: '/api/media/file/retry.jpg',
          imageKind: 'photo',
          visionStatus: 'skipped',
        })
      }
      if (url === '/ai/chat') {
        return new Response(
          `${JSON.stringify({ type: 'meta', conversationId: 'c-retry' })}\n${JSON.stringify({ type: 'delta', text: '已收到照片' })}\n${JSON.stringify({ type: 'done', messageId: 'msg-r', cost: 1, balance: 99 })}\n`,
          { status: 200 },
        )
      }
      return Response.json({})
    })
    vi.stubGlobal('fetch', fetchMock)

    const file = new File([new Uint8Array([255, 216, 255])], 'living-room.jpg', {
      type: 'image/jpeg',
    })
    await act(async () => {
      root.render(
        <AiSidebarDock
          plugins={[]}
          projects={[]}
          credits={100}
          configured
          userId="u-retry"
          droppedFiles={[file]}
        />,
      )
      await Promise.resolve()
    })

    const sendBtn = container.querySelector<HTMLButtonElement>('[aria-label="发送"]')!
    await act(async () => {
      sendBtn.click()
      await new Promise((r) => setTimeout(r, 20))
    })

    // 必须释放 loading、保留暂存照片、弹出 504 提示
    expect(container.querySelector('[aria-label="停止"]')).toBeNull()
    expect(container.querySelector('[data-slot="ai-staged-attachment"]')).toBeTruthy()
    expect(toastMock).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'error',
        body: expect.stringContaining('504'),
      }),
    )

    // 重试发送立即成功
    const retryBtn = container.querySelector<HTMLButtonElement>('[aria-label="发送"]')!
    expect(retryBtn.disabled).toBe(false)
    await act(async () => {
      retryBtn.click()
      await new Promise((r) => setTimeout(r, 20))
    })
    expect(container.textContent).toContain('已收到照片')
    expect(uploadAttempt).toBe(2)
  })

  it('uploadStagedAttachments 超时与 readAiChatStream 断流/空闲超时均能干净中止', async () => {
    vi.useFakeTimers()
    // 1) 上传挂死 → 触发 timeout abort
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise<Response>((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () =>
              reject(new DOMException('Aborted', 'AbortError')),
            )
          }),
      ),
    )
    const uploadCtrl = new AbortController()
    let uploadTimedOut = false
    const uploadPromise = uploadStagedAttachments({
      attachments: [
        {
          id: 'a1',
          name: 'hang.jpg',
          kind: 'image',
          size: 1024,
          status: 'ready',
          staged: true,
          file: new File([new Uint8Array(100)], 'hang.jpg', { type: 'image/jpeg' }),
        },
      ],
      controller: uploadCtrl,
      onStatus: () => {},
      onTimeout: () => {
        uploadTimedOut = true
      },
      uploadTimeoutMs: 50,
    }).catch((err: unknown) => err)
    await vi.advanceTimersByTimeAsync(60)
    await uploadPromise
    expect(uploadTimedOut).toBe(true)
    expect(resolveAiRequestError(new Error('x'), 'upload_timeout').message).toContain('超时')

    // 2) NDJSON 流没有 done 就提前关闭 → 报断流错误
    vi.useRealTimers()
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () => new Response(`${JSON.stringify({ type: 'meta', conversationId: 'c1' })}\n`),
      ),
    )
    await expect(
      readAiChatStream({
        payload: { message: 'hi' },
        controller: new AbortController(),
        onEvent: () => {},
        onTimeout: () => {},
      }),
    ).rejects.toThrow('中断')

    // 3) createIdleAbort touch 可续期
    vi.useFakeTimers()
    const idleCtrl = new AbortController()
    const onTimeout = vi.fn()
    const idle = createIdleAbort(idleCtrl, 100, onTimeout)
    await vi.advanceTimersByTimeAsync(60)
    idle.touch()
    await vi.advanceTimersByTimeAsync(60)
    expect(idleCtrl.signal.aborted).toBe(false)
    await vi.advanceTimersByTimeAsync(50)
    expect(onTimeout).toHaveBeenCalledTimes(1)
    expect(idleCtrl.signal.aborted).toBe(true)
    idle.clear()
  })

  it('Issue #835: 解码超时后晚到的 ImageBitmap 立即 close，且 HTTP 200 text/html 与 onUploaded 均正确处理', async () => {
    vi.useFakeTimers()
    let resolveLateBitmap!: (bmp: { width: number; height: number; close: () => void }) => void
    const lateClose = vi.fn()
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(
        () =>
          new Promise<{ width: number; height: number; close: () => void }>((resolve) => {
            resolveLateBitmap = resolve
          }),
      ),
    )
    const bigPhoto = new File([new Uint8Array(3 * 1024 * 1024)], 'slow.jpg', {
      type: 'image/jpeg',
    })
    const compressPromise = compressAiImage(bigPhoto)
    await vi.advanceTimersByTimeAsync(8_050)
    expect(await compressPromise).toBe(bigPhoto)

    resolveLateBitmap({ width: 4000, height: 3000, close: lateClose })
    await Promise.resolve()
    await Promise.resolve()
    expect(lateClose).toHaveBeenCalledTimes(1)

    vi.useRealTimers()
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('<html>登录页</html>', {
            status: 200,
            headers: { 'Content-Type': 'text/html; charset=utf-8' },
          }),
      ),
    )
    await expect(
      uploadStagedAttachments({
        attachments: [
          {
            id: 'a-html',
            name: 'photo.jpg',
            kind: 'image',
            size: 1024,
            status: 'ready',
            staged: true,
            file: new File([new Uint8Array(100)], 'photo.jpg', { type: 'image/jpeg' }),
          },
        ],
        controller: new AbortController(),
        onStatus: () => {},
        onTimeout: () => {},
      }),
    ).rejects.toThrow('登录态可能已失效')

    const onUploaded = vi.fn()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json({
          ok: true,
          mediaId: 'm-ok',
          url: '/api/media/file/ok.jpg',
          imageKind: 'photo',
        }),
      ),
    )
    const uploadedList = await uploadStagedAttachments({
      attachments: [
        {
          id: 'a-ok',
          name: 'ok.jpg',
          kind: 'image',
          size: 1024,
          status: 'ready',
          staged: true,
          file: new File([new Uint8Array(100)], 'ok.jpg', { type: 'image/jpeg' }),
        },
      ],
      controller: new AbortController(),
      onStatus: () => {},
      onTimeout: () => {},
      onUploaded,
    })
    expect(uploadedList).toHaveLength(1)
    expect(onUploaded).toHaveBeenCalledTimes(1)
    expect(onUploaded).toHaveBeenCalledWith(expect.objectContaining({ id: 'a-ok', staged: false }))
  })
})
