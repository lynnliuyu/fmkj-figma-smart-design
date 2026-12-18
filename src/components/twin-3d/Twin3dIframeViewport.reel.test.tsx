// @vitest-environment happy-dom
import * as React from 'react'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { EEVEE_TWIN3D_PROTOCOL_VERSION } from '@/lib/twin3d-payload'
import { createDomHarness, makeSampleTwinShellPayload } from '@/test-utils/commerce-fixtures'

import { Twin3dIframeViewport } from './Twin3dIframeViewport'

const dom = createDomHarness()

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('<!doctype html><html><body></body></html>', { status: 200 })),
  )
  dom.mount()
})

afterEach(() => {
  dom.unmountSync()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Issue #760 · Twin3dIframeViewport eevee:reel_ready 运行时校验护栏', () => {
  it('仅放行非空 ArrayBuffer 且 extension 为 mp4/webm 的消息，拦截非法载荷并转报 onReelError', () => {
    const onReelReady = vi.fn()
    const onReelError = vi.fn()

    dom.renderSync(
      <Twin3dIframeViewport
        mode="design"
        payload={makeSampleTwinShellPayload()}
        onReelReady={onReelReady}
        onReelError={onReelError}
      />,
    )

    const iframe = dom.q<HTMLIFrameElement>('iframe')
    expect(iframe).not.toBeNull()
    const sourceWin = iframe!.contentWindow
    const origin = window.location.origin

    const dispatchFromIframe = (data: unknown) => {
      act(() => {
        window.dispatchEvent(
          new MessageEvent('message', {
            data,
            origin,
            source: sourceWin,
          }),
        )
      })
    }

    // 1. 空 ArrayBuffer(0) -> 拒绝下载并回调 onReelError
    dispatchFromIframe({
      protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
      kind: 'eevee:reel_ready',
      requestId: 'req_empty_buf',
      mimeType: 'video/mp4',
      extension: 'mp4',
      durationSec: 10,
      width: 1280,
      height: 720,
      sizeBytes: 0,
      buffer: new ArrayBuffer(0),
    })
    expect(onReelReady).not.toHaveBeenCalled()
    expect(onReelError).toHaveBeenCalledWith(
      expect.objectContaining({
        requestId: 'req_empty_buf',
        code: 'failed',
      }),
    )

    // 2. 非 ArrayBuffer 假对象 -> 拒绝并回调 onReelError
    onReelError.mockClear()
    dispatchFromIframe({
      protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
      kind: 'eevee:reel_ready',
      requestId: 'req_fake_buf',
      mimeType: 'video/mp4',
      extension: 'mp4',
      durationSec: 10,
      width: 1280,
      height: 720,
      sizeBytes: 16,
      buffer: { byteLength: 16 },
    })
    expect(onReelReady).not.toHaveBeenCalled()
    expect(onReelError).toHaveBeenCalledWith(
      expect.objectContaining({
        requestId: 'req_fake_buf',
        code: 'failed',
      }),
    )

    // 3. 非法 extension（不在 mp4/webm 白名单）-> 拒绝并回调 onReelError
    onReelError.mockClear()
    dispatchFromIframe({
      protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
      kind: 'eevee:reel_ready',
      requestId: 'req_bad_ext',
      mimeType: 'video/mp4',
      extension: 'exe',
      durationSec: 10,
      width: 1280,
      height: 720,
      sizeBytes: 16,
      buffer: new ArrayBuffer(16),
    })
    expect(onReelReady).not.toHaveBeenCalled()
    expect(onReelError).toHaveBeenCalledWith(
      expect.objectContaining({
        requestId: 'req_bad_ext',
        code: 'failed',
      }),
    )

    // 4. 合法非空 ArrayBuffer + mp4 / webm 白名单扩展名 -> 正常放行
    onReelError.mockClear()
    const validBuf = new ArrayBuffer(24)
    dispatchFromIframe({
      protocol: EEVEE_TWIN3D_PROTOCOL_VERSION,
      kind: 'eevee:reel_ready',
      requestId: 'req_ok_mp4',
      mimeType: 'video/mp4;codecs=avc1.42E01E',
      extension: 'mp4',
      durationSec: 10,
      width: 1440,
      height: 900,
      sizeBytes: 24,
      buffer: validBuf,
    })
    expect(onReelError).not.toHaveBeenCalled()
    expect(onReelReady).toHaveBeenCalledTimes(1)
    expect(onReelReady).toHaveBeenCalledWith(
      expect.objectContaining({
        requestId: 'req_ok_mp4',
        extension: 'mp4',
        buffer: validBuf,
      }),
    )
  })
})
