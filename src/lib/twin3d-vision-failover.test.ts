import { afterEach, describe, expect, it, vi } from 'vitest'

const { callVisionMock } = vi.hoisted(() => ({
  callVisionMock: vi.fn(),
}))

vi.mock('@/lib/payload', () => ({ getPayloadClient: vi.fn() }))

vi.mock('@/plugins/ai-copilot/vision', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/plugins/ai-copilot/vision')>()
  return {
    ...actual,
    callVision: callVisionMock,
    encodeImageForVision: vi.fn(async () => 'data:image/jpeg;base64,ZmFrZQ=='),
  }
})

import {
  extractTwin3dShellFromFloorplan,
  TWIN3D_VISION_MIN_FALLBACK_BUDGET_MS,
  TWIN3D_VISION_PRIMARY_TIMEOUT_MS,
  TWIN3D_VISION_TIMEOUT_MS,
} from '@/lib/twin3d-vision'
import type { AiModelConfig } from '@/plugins/ai-copilot/templates'
import { makeInspectedSheet, rectPoly, rectWalls } from '@/test-utils/twin3d-fixtures'

const CANDIDATES = [
  { id: 'gemini-4-neon', name: 'Gemini 4 Neon', enabled: true },
  { id: 'gpt-6.3-astra', name: 'GPT 6.3 Astra', enabled: true },
] as unknown as AiModelConfig[]

const VALID_VISION_JSON = JSON.stringify({
  walls: rectWalls(6000, 4000, { thickness: 240 }),
  openings: [{ id: 'D1', wallId: 'W1', type: 'entry_door', offsetAlongWall: 1200, width: 950 }],
  rooms: [{ id: 'R1', name: '客厅', type: 'living', polygon: rectPoly(0, 0, 6000, 4000) }],
  furniture: [],
})

function runExtract(opts?: { timeoutMs?: number; primaryTimeoutMs?: number }) {
  return extractTwin3dShellFromFloorplan({
    userId: 'u-failover',
    sheet: makeInspectedSheet({ width: 1200, height: 800 }),
    areas: [],
    imageBuffer: Buffer.from('fake-png'),
    sourceWidth: 1200,
    sourceHeight: 800,
    backdropImageUrl: '/api/media/file/plan.png',
    models: CANDIDATES,
    ...opts,
  })
}

describe('Issue #754 · 3D 识图 100s 主备快速切换与总预算守卫', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    callVisionMock.mockReset()
  })

  it('主模型默认硬超时为 100s、总预算 320s，主模型超时满 100s 时立即切到备选并给足 220s 预算', async () => {
    expect(TWIN3D_VISION_PRIMARY_TIMEOUT_MS).toBe(100_000)
    expect(TWIN3D_VISION_TIMEOUT_MS).toBe(320_000)
    expect(TWIN3D_VISION_MIN_FALLBACK_BUDGET_MS).toBe(20_000)

    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'info').mockImplementation(() => {})
    vi.useFakeTimers()

    let primarySignal: AbortSignal | undefined
    callVisionMock
      .mockImplementationOnce(
        (args: { signal?: AbortSignal }) =>
          new Promise((_resolve, reject) => {
            primarySignal = args.signal
            args.signal?.addEventListener(
              'abort',
              () => reject(new DOMException('Primary vision candidate timed out', 'TimeoutError')),
              { once: true },
            )
          }),
      )
      .mockResolvedValueOnce({
        text: VALID_VISION_JSON,
        usage: null,
        model: CANDIDATES[1],
        durationMs: 12_000,
      })

    const task = runExtract()
    await vi.advanceTimersByTimeAsync(99_999)
    expect(primarySignal?.aborted).toBe(false)
    expect(callVisionMock).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(1)
    const res = await task
    expect(primarySignal?.aborted).toBe(true)
    expect(callVisionMock).toHaveBeenCalledTimes(2)
    expect(callVisionMock.mock.calls[0]?.[0]).toMatchObject({ timeoutMs: 100_000 })
    expect(callVisionMock.mock.calls[1]?.[0]).toMatchObject({ timeoutMs: 220_000 })
    expect(res.modelId).toBe('gpt-6.3-astra')
    expect(res.usedFallback).toBe(true)
    expect(res.attempts).toEqual([
      { modelId: 'gemini-4-neon', durationMs: 100_000, ok: false },
      { modelId: 'gpt-6.3-astra', durationMs: 12_000, ok: true },
    ])
  })

  it('主模型遇上游 5xx 或网络断开抛错时，不中断整个流程而是顺畅切到备选模型成功', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'info').mockImplementation(() => {})

    // 1. 网络断开抛错（ECONNRESET）
    callVisionMock
      .mockRejectedValueOnce(Object.assign(new TypeError('fetch failed'), { code: 'ECONNRESET' }))
      .mockResolvedValueOnce({
        text: VALID_VISION_JSON,
        usage: null,
        model: CANDIDATES[1],
        durationMs: 5_000,
      })

    const resNet = await runExtract()
    expect(resNet.modelId).toBe('gpt-6.3-astra')
    expect(resNet.usedFallback).toBe(true)
    expect(callVisionMock).toHaveBeenCalledTimes(2)
    expect(warnSpy).toHaveBeenCalledWith(
      '[twin3d-vision] candidate failed',
      expect.objectContaining({
        modelId: 'gemini-4-neon',
        errorName: 'TypeError',
        willFallback: true,
      }),
    )

    // 2. 上游 5xx 返回 null 时快速切备选
    callVisionMock.mockReset()
    callVisionMock.mockResolvedValueOnce(null).mockResolvedValueOnce({
      text: VALID_VISION_JSON,
      usage: null,
      model: CANDIDATES[1],
      durationMs: 4_500,
    })
    const res5xx = await runExtract()
    expect(res5xx.modelId).toBe('gpt-6.3-astra')
    expect(res5xx.usedFallback).toBe(true)
    expect(callVisionMock).toHaveBeenCalledTimes(2)
  })

  it('主备均超总预算（320s）时严格在总预算处中止并抛出 502 VISION_FAILED，绝不超限挂起', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(console, 'info').mockImplementation(() => {})
    vi.useFakeTimers()

    let backupSignal: AbortSignal | undefined
    callVisionMock
      .mockImplementationOnce(
        (args: { signal?: AbortSignal }) =>
          new Promise((resolve) => {
            args.signal?.addEventListener('abort', () => resolve(null), { once: true })
          }),
      )
      .mockImplementationOnce(
        (args: { signal?: AbortSignal }) =>
          new Promise((resolve) => {
            backupSignal = args.signal
            args.signal?.addEventListener('abort', () => resolve(null), { once: true })
          }),
      )

    const task = runExtract()
    const handled = task.catch((err) => err)

    await vi.advanceTimersByTimeAsync(100_000)
    expect(callVisionMock).toHaveBeenCalledTimes(2)
    expect(backupSignal?.aborted).toBe(false)

    await vi.advanceTimersByTimeAsync(219_999)
    expect(backupSignal?.aborted).toBe(false)

    await vi.advanceTimersByTimeAsync(1)
    expect(backupSignal?.aborted).toBe(true)

    const err = await handled
    expect(err).toMatchObject({ status: 502, code: 'VISION_FAILED' })
  })
})
