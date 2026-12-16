import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/app-auth', () => ({
  appAuth: { getCurrentUser: vi.fn(async () => env.currentUser) },
}))
vi.mock('@/lib/project-lock', () => ({
  withProjectLock: vi.fn(
    (_p: unknown, _id: string, run: (req: { transactionID: string }) => unknown) =>
      env.runLock(run),
  ),
}))
vi.mock('@/lib/payload', () => ({ getPayloadClient: vi.fn(async () => env.client()) }))

import { POST } from '@/app/api/projects/[id]/point-map/standardize/route'
import { decodeScene, encodeDoc } from '@/board/packs/smart-home/codec'
import { applyBackdropUpdateToBoard } from '@/lib/floorplan-backdrop'
import {
  alignStandardizedFloorplanBuffer,
  FloorplanStandardizeError,
  getFloorplanStandardizeCost,
  runStandardizeFloorplanImageEdit,
  STANDARDIZE_FLOORPLAN_PROMPT,
  STANDARDIZE_TOTAL_TIMEOUT_MS,
  standardizeProjectFloorplan,
} from '@/lib/floorplan-standardize'
import { compactScene, type StoredScene } from '@/lib/point-scene'
import { inspectProjectFloorplan } from '@/lib/twin3d-vision-core'
import { buildWallMask } from '@/plugins/ai-copilot/style-transfer'
import {
  buildPointMapScene,
  createBackendEnv,
  deferred,
  delayedAbortableResponse,
  expectedRefund502,
  makePngBuffer,
  makePostReq,
} from '@/test-utils/pointmap-fixtures'

const env = createBackendEnv('tx-lock-1', '2026-12-07T16:40:00.000Z')
const ORIG_URL = '/api/media/file/orig-plan.png'
const CDN = 'https://cdn.example.invalid'

const makeScene = (blank = false): StoredScene =>
  buildPointMapScene(
    blank
      ? { blank: true }
      : {
          sheetName: '1F 平面图',
          fileId: 'file-sheet-1',
          mediaId: 'orig-media-1',
          imageUrl: ORIG_URL,
          areas: [[80, 80, 460, 360, 'living', '客厅']],
          points: [['switch-2', 240, 200]],
        },
  )

const runStd = (
  projectId: string,
  user: Parameters<typeof standardizeProjectFloorplan>[0]['user'],
  deps?: Parameters<typeof standardizeProjectFloorplan>[0]['deps'],
) => standardizeProjectFloorplan({ projectId, user, ...(deps ? { deps } : {}) })

const stdDeps = (
  buffer: Buffer,
  o: {
    w?: number
    h?: number
    onLoadUrl?: (url: string) => void
    runImageEdit?: () => Promise<{ buffer: Buffer; model: string; durationMs: number }>
  } = {},
) => ({
  loadImage: async ({ sheet }: { sheet: { imageUrl: string } }) => {
    o.onLoadUrl?.(sheet.imageUrl)
    return { buffer, sourceWidth: o.w ?? 240, sourceHeight: o.h ?? 160 }
  },
  ...(o.runImageEdit ? { runImageEdit: o.runImageEdit } : {}),
})

const pngReply = (buf: Buffer) => Response.json({ data: [{ b64_json: buf.toString('base64') }] })
const urlReply = (path: string) => Response.json({ data: [{ url: `${CDN}${path}` }] })
const pngRes = (buf: Buffer) => () => new Response(new Uint8Array(buf), { status: 200 })
const rawPixels = (buf: Buffer) => sharp(buf).raw().toBuffer({ resolveWithObject: true })
const okEdit =
  (buffer: Buffer, durationMs = 1200) =>
  async () => ({
    buffer,
    model: 'gpt-image-2.5-flare',
    durationMs,
  })
const runEdit = (
  sourceBuffer: Buffer,
  fetchFn: typeof fetch,
  o: { w?: number; h?: number; totalTimeoutMs?: number; retryBackoffMs?: number } = {},
) =>
  runStandardizeFloorplanImageEdit({
    sourceBuffer,
    targetWidth: o.w ?? 240,
    targetHeight: o.h ?? 160,
    fetchFn,
    ...o,
  })

function stagedFetch(handlers: Array<(init?: RequestInit) => Promise<Response>>) {
  const gates = handlers.map(() => deferred())
  let idx = 0
  const fn = vi.fn<typeof fetch>((_input, init) => {
    const i = idx++
    gates[i]?.resolve()
    return handlers[i]!(init)
  })
  const step = async (i: number, ms: number) => {
    await gates[i]!.promise
    await vi.advanceTimersByTimeAsync(ms)
  }
  return { fn, gates, step }
}

const upstreamCanary = JSON.stringify({
  error: {
    message: 'Invalid API key provided: sk-CANARY-LEAK-KEY-998877',
    vendor_cost: 0.048,
    internal_model: 'gpt-image-1.5-internal',
  },
})

const ENV_KEYS = [
  'FLOORPLAN_STANDARDIZE_CREDITS',
  'AI_APIKEY_FAN_KEY',
  'AI_APIKEY_FAN_IMAGE_MODEL',
  'AI_APIKEY_FAN_IMAGE_FALLBACK_MODEL',
] as const

describe('floorplan-standardize 计费、权限、并发、画布对齐与双底图切回', () => {
  beforeEach(() => {
    env.reset()
    for (const k of ENV_KEYS) delete process.env[k]
  })

  afterEach(() => {
    vi.useRealTimers()
    for (const k of ENV_KEYS) delete process.env[k]
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('默认规范复刻消耗 2 积分，支持正整数环境变量覆盖并忽略非法值', () => {
    expect(getFloorplanStandardizeCost()).toBe(2)
    for (const [val, expected] of [
      ['5', 5],
      ['-1', 2],
      ['abc', 2],
    ] as const) {
      process.env.FLOORPLAN_STANDARDIZE_CREDITS = val
      expect(getFloorplanStandardizeCost()).toBe(expected)
    }
  })

  it('alignStandardizedFloorplanBuffer 严格对齐原画布尺寸，buildWallMask 保留深色墙线', async () => {
    const aligned = await alignStandardizedFloorplanBuffer(
      await makePngBuffer(1536, 1024),
      2400,
      1600,
    )
    expect(await sharp(aligned).metadata()).toMatchObject({ width: 2400, height: 1600 })

    const rawMask = await rawPixels(
      await buildWallMask(await makePngBuffer(100, 100, { drawWall: true })),
    )
    expect(rawMask.data[(20 * 100 + 20) * 4 + 3]).toBe(255)
    expect(rawMask.data[(80 * 100 + 80) * 4 + 3]).toBe(0)
  })

  it.each([
    { width: 180, height: 240, size: '1024x1536' },
    { width: 240, height: 180, size: '1536x1024' },
  ])(
    '按原图方向请求标准尺寸 $size，细文字、尺寸线与车轮廓仍可编辑',
    async ({ width, height, size }) => {
      vi.stubEnv('AI_APIKEY_FAN_KEY', 'test-key')
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="white"/><path d="M30 50V140H135" stroke="#222" stroke-width="12" fill="none"/><path d="M20 15H150 M40 110h20v20H40z M130 155v12m0-6h6" stroke="black" fill="none" stroke-width="1"/><path d="M84 40h32v60H84z" stroke="black" fill="none" stroke-width="2"/><path d="M96 40h8v60h-8z" fill="black"/></svg>`
      const png = await sharp(Buffer.from(svg)).png().toBuffer()
      const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(pngReply(png))
      await runEdit(png, fetchFn, { w: width, h: height })

      const form = fetchFn.mock.calls[0][1]?.body as FormData
      expect(form.get('size')).toBe(size)
      const { data, info } = await rawPixels(
        Buffer.from(await (form.get('mask') as Blob).arrayBuffer()),
      )
      const alpha = (x: number, y: number) => data[(y * info.width + x) * 4 + 3]
      expect([info.width, info.height]).toEqual([width, height])
      expect([
        alpha(30, 80),
        alpha(80, 15),
        alpha(40, 118),
        alpha(130, 155),
        alpha(100, 70),
      ]).toEqual([255, 0, 0, 0, 0])
    },
  )

  it('横版上传图纸中的竖向内容以竖版编辑，并回放到原点位坐标', async () => {
    vi.stubEnv('AI_APIKEY_FAN_KEY', 'test-key')
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="1600"><rect width="2400" height="1600" fill="white"/><path d="M720 130h960v1320h-960z" fill="none" stroke="#222" stroke-width="26"/></svg>'
    const sheet = await sharp(Buffer.from(svg)).png().toBuffer()
    const fetchFn = vi.fn<typeof fetch>(async (_input, init) => {
      const form = init?.body as FormData
      expect(form.get('size')).toBe('1024x1536')
      const source = Buffer.from(await (form.get('image[]') as Blob).arrayBuffer())
      expect(await sharp(source).metadata()).toMatchObject({ width: 1024, height: 1536 })
      return pngReply(source)
    })
    const { buffer } = await runEdit(sheet, fetchFn, { w: 2400, h: 1600 })
    expect(fetchFn).toHaveBeenCalledTimes(1)
    const { data, info } = await rawPixels(buffer)
    const sample = (x: number, y: number) => data[(y * info.width + x) * info.channels]
    expect([info.width, info.height]).toEqual([2400, 1600])
    expect(sample(720, 700)).toBeLessThan(75)
    expect(sample(1200, 130)).toBeLessThan(75)
    expect(sample(600, 700)).toBe(255)
  })

  it('路由拦截未登录 (401)，权限/只读/归档返回 403，无图纸 (400) 与余额<2 (402) 均 0 扣费', async () => {
    const res401 = await POST(makePostReq('/api/projects/p1/point-map/standardize'), {
      params: Promise.resolve({ id: 'p1' }),
    })
    expect(res401.status).toBe(401)
    expect(env.ledger).toHaveLength(0)

    const user = env.makeUser('u-owner', 20)
    env.seedProject('p-other', 'u-someone-else', makeScene(), { name: '他人项目' })
    expect((await runStd('p-other', user)).status).toBe(403)
    expect(env.balance).toBe(20)

    env.seedProject('p-ro', 'u-someone-else', makeScene(), {
      name: '只读协作项目',
      collaborators: [{ user: 'u-owner', role: 'viewer' }],
    })
    expect((await runStd('p-ro', user)).status).toBe(403)

    env.seedProject('p-arch', 'u-owner', makeScene(), { name: '归档项目', status: 'archived' })
    expect((await runStd('p-arch', user)).status).toBe(403)

    env.seedProject('p-blank', 'u-owner', makeScene(true), { name: '无图项目' })
    expect((await runStd('p-blank', user)).status).toBe(400)
    expect(env.ledger).toHaveLength(0)

    const poorUser = env.setupProject('p-ok', makeScene(), { userId: 'u-poor', balance: 1 })
    const buf = await makePngBuffer(240, 160)
    const res402 = await runStd(
      'p-ok',
      poorUser,
      stdDeps(buf, { w: 2400, h: 1600, runImageEdit: okEdit(buf) }),
    )
    expect(res402.status).toBe(402)
    expect(env.balance).toBe(1)
    expect(env.ledger).toHaveLength(0)
  })

  async function recordFailEdit(failCount: number, status = 400) {
    const png = await makePngBuffer(240, 180, { drawWall: true })
    const calls: Array<{ model: string; size: string; hasMask: boolean }> = []
    const res = await runEdit(
      png,
      vi.fn<typeof fetch>(async (_input, init) => {
        const f = init?.body as FormData
        calls.push({
          model: String(f.get('model')),
          size: String(f.get('size')),
          hasMask: f.get('mask') !== null,
        })
        return calls.length <= failCount ? new Response(upstreamCanary, { status }) : pngReply(png)
      }),
      { h: 180 },
    )
    return { calls, res }
  }

  it('上游返回 400 时先降级去掉 mask 重试；若再次 400 则切备用模型 gpt-image-2.6-flare 成功', async () => {
    vi.stubEnv('AI_APIKEY_FAN_KEY', 'test-key')

    const a = await recordFailEdit(1, 400)
    expect(a.calls).toEqual([
      { model: 'gpt-image-2.5-flare', size: '1536x1024', hasMask: true },
      { model: 'gpt-image-2.5-flare', size: '1536x1024', hasMask: false },
    ])
    expect(a.res.model).toBe('gpt-image-2.5-flare')

    const b = await recordFailEdit(2, 400)
    expect(b.calls).toEqual([
      { model: 'gpt-image-2.5-flare', size: '1536x1024', hasMask: true },
      { model: 'gpt-image-2.5-flare', size: '1536x1024', hasMask: false },
      { model: 'gpt-image-2.6-flare', size: '1536x1024', hasMask: false },
    ])
    expect(b.res.model).toBe('gpt-image-2.6-flare')
  })

  it('上游返回 429 / 503 时切备用模型重试，并支持 AI_APIKEY_FAN_IMAGE_FALLBACK_MODEL 覆盖', async () => {
    vi.stubEnv('AI_APIKEY_FAN_KEY', 'test-key')
    vi.stubEnv('AI_APIKEY_FAN_IMAGE_FALLBACK_MODEL', 'gpt-image-2.6-custom')
    const { calls, res } = await recordFailEdit(1, 429)
    expect(calls.map(({ model, hasMask }) => ({ model, hasMask }))).toEqual([
      { model: 'gpt-image-2.5-flare', hasMask: true },
      { model: 'gpt-image-2.6-custom', hasMask: true },
    ])
    expect(res.model).toBe('gpt-image-2.6-custom')
  })

  it.each([
    { status: 401, code: 'UPSTREAM_HTTP_ERROR', expectedCalls: 1 },
    { status: 400, code: 'UPSTREAM_HTTP_ERROR', expectedCalls: 3 },
    { status: 429, code: 'UPSTREAM_HTTP_ERROR', expectedCalls: 2 },
    { status: 500, code: 'UPSTREAM_HTTP_ERROR', expectedCalls: 2 },
    { status: undefined, code: 'UPSTREAM_TIMEOUT', expectedCalls: 2 },
  ])(
    '脱敏上游失败 ($status, $code) 有界重试零泄露并全额退款',
    async ({ status, code, expectedCalls }) => {
      process.env.AI_APIKEY_FAN_KEY = 'test-image-key'
      const user = env.setupProject('p-upstream', makeScene(), { userId: 'user-1' })
      const upstream = vi.fn(async () => {
        if (status === undefined) throw new TypeError(`传输失败：${upstreamCanary}`)
        return new Response(upstreamCanary, { status })
      })
      vi.stubGlobal('fetch', upstream)
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const error = vi.spyOn(console, 'error').mockImplementation(() => {})

      const response = await runStd('p-upstream', user, stdDeps(await makePngBuffer(240, 160)))

      expect(upstream).toHaveBeenCalledTimes(expectedCalls)
      expect(response).toEqual(expectedRefund502(code, 'standardize'))
      const serialized = JSON.stringify({ response, warnCalls: warn.mock.calls })
      for (const secret of ['sk-CANARY-LEAK-KEY-998877', 'vendor_cost', 'gpt-image-1.5-internal']) {
        expect(serialized).not.toContain(secret)
      }
      expect(warn).toHaveBeenCalledExactlyOnceWith(
        '[floorplan-standardize] 上游生图失败',
        status === undefined ? { code, stage: 'edit' } : { code, status, stage: 'edit' },
      )
      expect(error).not.toHaveBeenCalled()
      env.expectRefunded(20)
    },
  )

  it('服务响应丢弃带中文的异常原文', async () => {
    const user = env.setupProject('p-contaminated', makeScene(), { userId: 'user-1' })
    const response = await runStd(
      'p-contaminated',
      user,
      stdDeps(await makePngBuffer(240, 160), {
        runImageEdit: async () => {
          throw new FloorplanStandardizeError(
            `上游错误：${upstreamCanary}`,
            502,
            'UPSTREAM_HTTP_ERROR',
          )
        },
      }),
    )
    expect(response.body).toMatchObject(
      expectedRefund502('UPSTREAM_HTTP_ERROR', 'standardize').body,
    )
  })

  it('同项目并发返回 409，生图失败自动全额退还 +2 积分，成功写入双底图且 3D 自动读取当前激活底图', async () => {
    const user = env.setupProject('p-concurrent', makeScene(), { userId: 'u-main', balance: 10 })
    const fakeBuf = await makePngBuffer(240, 160)
    const firstGate = deferred()
    const loadedUrls: string[] = []
    const run = (
      runImageEdit: () => Promise<{ buffer: Buffer; model: string; durationMs: number }>,
      trackUrl = false,
    ) =>
      standardizeProjectFloorplan({
        projectId: 'p-concurrent',
        user,
        deps: stdDeps(fakeBuf, {
          w: 2400,
          h: 1600,
          onLoadUrl: trackUrl ? (u) => loadedUrls.push(u) : undefined,
          runImageEdit,
        }),
      })

    const firstCall = run(async () => {
      await firstGate.promise
      throw new Error('模拟上游超时')
    })
    await new Promise((r) => setTimeout(r, 15))
    expect((await run(okEdit(fakeBuf, 100))).status).toBe(409)

    firstGate.resolve()
    const failedFirst = await firstCall
    expect(failedFirst.status).toBe(500)
    expect(failedFirst.body).toMatchObject({ ok: false, refunded: true, refundedCredits: 2 })
    if (!failedFirst.body.ok) expect(failedFirst.body.error).toContain('2 积分已全额退还')
    env.expectRefunded(10)

    const okRes = await run(okEdit(fakeBuf, 1850), true)
    expect(okRes.status).toBe(200)
    expect(env.balance).toBe(8)
    expect(loadedUrls).toEqual([ORIG_URL])
    if (!okRes.body.ok) throw new Error('expected ok response')
    expect(okRes.body).toMatchObject({
      charged: 2,
      originalImageUrl: ORIG_URL,
      originalMediaId: 'orig-media-1',
      standardizedImageUrl: '/api/media/file/std-media-1.png',
      activeBackdrop: 'standardized',
    })

    const inspectedStd = inspectProjectFloorplan(env.projects.get('p-concurrent')!.pointMap)
    expect(inspectedStd.sheet?.imageUrl).toBe('/api/media/file/std-media-1.png')
    expect(inspectedStd.pointCount).toBe(1)
    expect(inspectedStd.areaCount).toBe(1)

    const rerunRes = await run(okEdit(fakeBuf), true)
    expect(rerunRes.status).toBe(200)
    expect(loadedUrls[1]).toBe(ORIG_URL)
    if (!rerunRes.body.ok) throw new Error('expected rerun ok')
    expect(rerunRes.body.originalImageUrl).toBe(ORIG_URL)
    expect(rerunRes.body.standardizedImageUrl).toBe('/api/media/file/std-media-2.png')
    expect(env.balance).toBe(6)

    const savedScene = env.projects.get('p-concurrent')!.pointMap as StoredScene
    const boardDoc = decodeScene(savedScene)
    const sheetObj = boardDoc.objects.find((o) => o.kind === 'sheet')!
    const switched = applyBackdropUpdateToBoard({
      doc: boardDoc,
      files: savedScene.files,
      sheetId: sheetObj.sheetId,
      mode: 'original',
      url: ORIG_URL,
      mediaId: 'orig-media-1',
      originalImageUrl: ORIG_URL,
      originalMediaId: 'orig-media-1',
      standardizedImageUrl: '/api/media/file/std-media-2.png',
      standardizedMediaId: 'std-media-2',
    })!
    const inspectedOrig = inspectProjectFloorplan(
      compactScene(encodeDoc(switched.doc), switched.files),
    )
    expect(inspectedOrig.isStandardized).toBe(true)
    expect(inspectedOrig.sheet).toMatchObject({
      activeBackdrop: 'original',
      previewImageUrl: ORIG_URL,
      imageUrl: '/api/media/file/std-media-2.png',
      mediaId: 'std-media-2',
    })
    expect(inspectedOrig.pointCount).toBe(1)
    expect(env.balance).toBe(6)
  })

  it('总墙钟预算 280s 含图片下载：上游第 279s 返回链接后下载只剩 1s，超时立即失败且只退一次款', async () => {
    process.env.AI_APIKEY_FAN_KEY = 'test-image-key'
    const user = env.setupProject('p-budget-1', makeScene())
    const buffer = await makePngBuffer(240, 160)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const t0 = Date.now()
    let downloadSignal: AbortSignal | undefined
    let abortedAtMs: number | null = null
    const s = stagedFetch([
      (init) =>
        delayedAbortableResponse(
          STANDARDIZE_TOTAL_TIMEOUT_MS - 1_000,
          () => urlReply('/out-sk-CANARY-LEAK-KEY-998877.png'),
          init?.signal,
        ),
      (init) => {
        downloadSignal = init?.signal ?? undefined
        return delayedAbortableResponse(59_000, pngRes(buffer), init?.signal, () => {
          abortedAtMs = Date.now() - t0
        })
      },
    ])
    vi.stubGlobal('fetch', s.fn)

    const pending = runStd('p-budget-1', user, stdDeps(buffer))
    await s.step(0, STANDARDIZE_TOTAL_TIMEOUT_MS - 1_000)
    await s.gates[1]!.promise
    expect(downloadSignal).toBeDefined()
    expect(downloadSignal?.aborted).toBe(false)

    await vi.advanceTimersByTimeAsync(1_000)
    const response = await pending

    expect(abortedAtMs).toBe(STANDARDIZE_TOTAL_TIMEOUT_MS)
    expect(Date.now() - t0).toBeLessThanOrEqual(STANDARDIZE_TOTAL_TIMEOUT_MS)
    expect(downloadSignal?.aborted).toBe(true)
    expect(response).toEqual(expectedRefund502('UPSTREAM_TIMEOUT', 'standardize'))
    expect(env.mediaSeq).toBe(1)
    expect(inspectProjectFloorplan(env.projects.get('p-budget-1')!.pointMap).isStandardized).toBe(
      false,
    )
    env.expectRefunded(20)
    const serialized = JSON.stringify({ response, warnCalls: warn.mock.calls })
    expect(serialized).not.toContain('sk-CANARY-LEAK-KEY-998877')
    expect(serialized).not.toContain('cdn.example.invalid')
  })

  it('临界超时：上游恰好在 280s 上限处返回链接时整体必须失败且不发起下载、只退一次款', async () => {
    process.env.AI_APIKEY_FAN_KEY = 'test-image-key'
    const user = env.setupProject('p-budget-edge', makeScene())
    const buffer = await makePngBuffer(240, 160)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })

    const s = stagedFetch([
      () => delayedAbortableResponse(STANDARDIZE_TOTAL_TIMEOUT_MS, () => urlReply('/late.png')),
    ])
    vi.stubGlobal('fetch', s.fn)

    const pending = runStd('p-budget-edge', user, stdDeps(buffer))
    await s.step(0, STANDARDIZE_TOTAL_TIMEOUT_MS)
    const response = await pending

    expect(s.fn).toHaveBeenCalledTimes(1)
    expect(response).toEqual(expectedRefund502('UPSTREAM_TIMEOUT', 'standardize'))
    expect(env.mediaSeq).toBe(1)
    env.expectRefunded(20)
  })

  it('剩余预算内快速下载成功返回（<= 280s），且多轮重试与下载共用同一预算', async () => {
    process.env.AI_APIKEY_FAN_KEY = 'test-image-key'
    const png = await makePngBuffer(240, 160)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })

    const a = stagedFetch([
      () =>
        delayedAbortableResponse(STANDARDIZE_TOTAL_TIMEOUT_MS - 1_000, () => urlReply('/ok.png')),
      (init) => delayedAbortableResponse(300, pngRes(png), init?.signal),
    ])
    const okPending = runEdit(png, a.fn)
    await a.step(0, STANDARDIZE_TOTAL_TIMEOUT_MS - 1_000)
    await a.step(1, 300)
    const okResult = await okPending
    expect(okResult.durationMs).toBeLessThanOrEqual(STANDARDIZE_TOTAL_TIMEOUT_MS)
    expect(okResult.buffer.length).toBeGreaterThan(0)

    const b = stagedFetch([
      () => delayedAbortableResponse(150_000, () => new Response(upstreamCanary, { status: 400 })),
      () => delayedAbortableResponse(128_000, () => urlReply('/retry.png')),
      (init) => delayedAbortableResponse(5_000, pngRes(png), init?.signal),
    ])
    const retryErrorPromise = runEdit(png, b.fn).catch((err) => err)
    await b.step(0, 150_000)
    await b.step(1, 128_000)
    await b.step(2, 2_000)
    const retryErr = await retryErrorPromise
    expect(retryErr).toBeInstanceOf(FloorplanStandardizeError)
    expect((retryErr as FloorplanStandardizeError).code).toBe('UPSTREAM_TIMEOUT')
  })

  it('真实墙钟定时器下下载与上游严格共用单一总预算，且下载 HTTP 错误脱敏不泄露', async () => {
    process.env.AI_APIKEY_FAN_KEY = 'test-image-key'
    const png = await makePngBuffer(240, 160)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    let abortedAtMs: number | null = null
    const realStart = Date.now()
    const { fn } = stagedFetch([
      () => delayedAbortableResponse(100, () => urlReply('/a.png')),
      (init) =>
        delayedAbortableResponse(200, pngRes(png), init?.signal, () => {
          abortedAtMs = Date.now() - realStart
        }),
    ])
    await expect(runEdit(png, fn, { totalTimeoutMs: 180 })).rejects.toMatchObject({
      status: 502,
      code: 'UPSTREAM_TIMEOUT',
    })
    expect(abortedAtMs).not.toBeNull()
    expect(abortedAtMs!).toBeLessThan(280)

    const user = env.setupProject('p-dl-500', makeScene())
    const dl = stagedFetch([
      async () => urlReply('/sk-CANARY-LEAK-KEY-998877.png'),
      async () => new Response(upstreamCanary, { status: 500 }),
    ])
    vi.stubGlobal('fetch', dl.fn)
    const dlRes = await runStd('p-dl-500', user, stdDeps(png))
    expect(dlRes).toEqual(expectedRefund502('UPSTREAM_HTTP_ERROR', 'standardize'))
    env.expectRefunded(20)
    expect(JSON.stringify({ dlRes, warnCalls: warn.mock.calls })).not.toContain(
      'sk-CANARY-LEAK-KEY-998877',
    )
  })

  it('P0-3 (#475)：规范复刻提示词显式要求整块擦除图例栏为纯白底、严禁画成机电设备间，并校准西语房间词表与防重叠标签', () => {
    for (const token of 'INSTALACIONES ELECTRICAS|LEGEND|ELECTRICAL SYMBOLS|图例|#FFFFFF|机电设备间|LAVANDERÍA→洗衣房|DESPENSA→储藏间|COCINA→厨房|CHURRASQUERA→户外烧烤区|主卫|主卧'.split(
      '|',
    )) {
      expect(STANDARDIZE_FLOORPLAN_PROMPT).toContain(token)
    }
  })

  it('Issue #615：规范复刻提示词严禁改写原图已有清晰中文房名（电梯/电梯井、杂物设备间、主卧/儿童房防误印卫生间）', () => {
    for (const token of [
      '逐字忠实保留',
      '严禁将「电梯 / 电梯井」改写为「储藏间」',
      '严禁将「杂物设备间 / 设备间」改写为「客房 / 备用房」',
      '严禁在主卧或儿童房床位区域错误添加「卫生间」字样',
      '楼梯间、电梯井、储藏间、杂物设备间等辅助空间须完整保留原墙体隔断与准确中文标签',
    ]) {
      expect(STANDARDIZE_FLOORPLAN_PROMPT).toContain(token)
    }
  })

  it('Issue #681 P0-1：2348×2400 超大竖图上传前自动缩放至 ≤1536px 并优选更小载荷，显著降低上游超时率', async () => {
    process.env.AI_APIKEY_FAN_KEY = 'test-image-key'
    const [w, h] = [2348, 2400]
    const raw = Buffer.alloc(w * h * 3)
    for (let y = 0; y < h; y++) {
      const [bgR, bgG] = [
        Math.round(230 + 18 * Math.sin(y / 90)),
        Math.round(228 + 18 * Math.cos(y / 110)),
      ]
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 3
        const wall = x % 380 < 10 || y % 420 < 10 || Math.abs(x - y) < 8
        raw[i] = wall ? 32 : (bgR + ((x * 3 + y * 5) % 13)) & 255
        raw[i + 1] = wall ? 36 : (bgG + ((x * 5 + y * 7) % 11)) & 255
        raw[i + 2] = wall ? 42 : (232 + ((x * 7 + y * 3) % 15)) & 255
      }
    }
    const largePng = await sharp(raw, { raw: { width: w, height: h, channels: 3 } })
      .png({ compressionLevel: 6 })
      .toBuffer()
    const replyPng = await makePngBuffer(1024, 1536)

    let uploadedBlob: Blob | null = null
    await runEdit(
      largePng,
      vi.fn<typeof fetch>(async (_input, init) => {
        const f = init?.body as FormData
        uploadedBlob = (f.get('image[]') ?? f.get('image')) as Blob | null
        return pngReply(replyPng)
      }),
      { w, h, retryBackoffMs: 1 },
    )

    expect(uploadedBlob).not.toBeNull()
    const uploadedBuf = Buffer.from(await uploadedBlob!.arrayBuffer())
    const meta = await sharp(uploadedBuf).metadata()
    expect(Math.max(meta.width ?? 0, meta.height ?? 0)).toBeLessThanOrEqual(1536)
    expect(uploadedBuf.length).toBeLessThan(largePng.length / 2)
  })

  it('Issue #681 P0-1：主模型网络异常或超时（fetch throw）自动退避切备用模型 gpt-image-2.6-flare 并成功', async () => {
    process.env.AI_APIKEY_FAN_KEY = 'test-image-key'
    const png = await makePngBuffer(240, 160)

    for (const thrown of [
      new DOMException('The operation was aborted due to timeout', 'TimeoutError'),
      new TypeError('fetch failed: ECONNRESET'),
    ]) {
      const models: string[] = []
      const res = await runEdit(
        png,
        vi.fn<typeof fetch>(async (_input, init) => {
          models.push(String((init?.body as FormData).get('model')))
          if (models.length === 1) throw thrown
          return pngReply(png)
        }),
        { retryBackoffMs: 1 },
      )
      expect(models).toEqual(['gpt-image-2.5-flare', 'gpt-image-2.6-flare'])
      expect(res.model).toBe('gpt-image-2.6-flare')
    }
  })

  it('Issue #724：下载阶段 ENOTFOUND 记录 stage=download 与脱敏 errno、归类 UPSTREAM_DOWNLOAD_FAILED、0 泄露并全额退 2 积分', async () => {
    process.env.AI_APIKEY_FAN_KEY = 'sk-SECRET-UPSTREAM-KEY-724'
    const png = await makePngBuffer(240, 160)
    const user = env.setupProject('p-dl-enotfound', makeScene(), { userId: 'u-724', balance: 20 })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const dnsErr = new TypeError('fetch failed', {
      cause: Object.assign(
        new Error('getaddrinfo ENOTFOUND media.7659118.xyz sk-SECRET-UPSTREAM-KEY-724'),
        { code: 'ENOTFOUND' },
      ),
    })
    const fetchFn = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({
          data: [
            {
              url: 'https://media.7659118.xyz/out/sk-CANARY-LEAK-KEY-998877.png?token=TOPSECRET-724',
            },
          ],
        }),
      )
      .mockRejectedValueOnce(dnsErr)
    const resolve4Fn = vi.fn(async () => {
      throw Object.assign(new Error('queryA ENOTFOUND media.7659118.xyz'), { code: 'ENOTFOUND' })
    })
    const httpsGetFn = vi.fn(async () => ({ status: 200, buffer: png }))

    const response = await runStd('p-dl-enotfound', user, {
      ...stdDeps(png),
      runImageEdit: (args) =>
        runStandardizeFloorplanImageEdit({
          ...args,
          fetchFn,
          downloadImageDeps: { resolve4Fn, httpsGetFn },
        }),
    })

    expect(response).toEqual(expectedRefund502('UPSTREAM_DOWNLOAD_FAILED', 'standardize'))
    expect(warn).toHaveBeenCalledExactlyOnceWith('[floorplan-standardize] 上游生图失败', {
      code: 'UPSTREAM_DOWNLOAD_FAILED',
      stage: 'download',
      errno: 'ENOTFOUND',
    })
    expect(httpsGetFn).not.toHaveBeenCalled()
    env.expectRefunded(20)

    const serialized = JSON.stringify({ response, warnCalls: warn.mock.calls })
    for (const secret of [
      'media.7659118.xyz',
      'sk-CANARY-LEAK-KEY-998877',
      'sk-SECRET-UPSTREAM-KEY-724',
      'TOPSECRET-724',
      'apikey.fan',
    ]) {
      expect(serialized).not.toContain(secret)
    }
  })

  it('Issue #724：规范复刻下载遇 ENOTFOUND 时自动走公共 DNS 兜底成功；公共 DNS 返回私网 IP 时 fail-closed 拦截并全额退 2 积分', async () => {
    process.env.AI_APIKEY_FAN_KEY = 'test-image-key'
    const png = await makePngBuffer(240, 160)
    const dnsErr = new TypeError('fetch failed', {
      cause: Object.assign(new Error('getaddrinfo ENOTFOUND media.7659118.xyz'), {
        code: 'ENOTFOUND',
      }),
    })

    // 1) 公共 DNS 返回公网 IPv4 → 兜底下载成功，正常扣 2 积分落库
    const userOk = env.setupProject('p-dns-ok', makeScene(), { userId: 'u-dns-ok', balance: 10 })
    const warnOk = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const okFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({ data: [{ url: 'https://media.7659118.xyz/ok-plan.png' }] }),
      )
      .mockRejectedValueOnce(dnsErr)
    const okHttps = vi.fn(async () => ({ status: 200, buffer: png }))

    const okRes = await runStd('p-dns-ok', userOk, {
      ...stdDeps(png),
      runImageEdit: (args) =>
        runStandardizeFloorplanImageEdit({
          ...args,
          fetchFn: okFetch,
          downloadImageDeps: {
            resolve4Fn: vi.fn(async () => ['104.20.23.154']),
            httpsGetFn: okHttps,
          },
        }),
    })
    expect(okRes.status).toBe(200)
    expect(okHttps).toHaveBeenCalledTimes(1)
    expect(warnOk).not.toHaveBeenCalled()
    expect(env.balance).toBe(8)

    // 2) 公共 DNS 返回私网元数据 IP 169.254.169.254 → 严禁发 HTTPS，归类 UPSTREAM_DOWNLOAD_FAILED 且全额退 2 积分
    env.reset()
    const userSsrf = env.setupProject('p-dns-ssrf', makeScene(), {
      userId: 'u-dns-ssrf',
      balance: 10,
    })
    const ssrfFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({ data: [{ url: 'https://media.7659118.xyz/evil.png' }] }),
      )
      .mockRejectedValueOnce(dnsErr)
    const ssrfHttps = vi.fn(async () => ({ status: 200, buffer: png }))

    const ssrfRes = await runStd('p-dns-ssrf', userSsrf, {
      ...stdDeps(png),
      runImageEdit: (args) =>
        runStandardizeFloorplanImageEdit({
          ...args,
          fetchFn: ssrfFetch,
          downloadImageDeps: {
            resolve4Fn: vi.fn(async () => ['169.254.169.254']),
            httpsGetFn: ssrfHttps,
          },
        }),
    })
    expect(ssrfRes).toEqual(expectedRefund502('UPSTREAM_DOWNLOAD_FAILED', 'standardize'))
    expect(ssrfHttps).not.toHaveBeenCalled()
    expect(warnOk).toHaveBeenCalledExactlyOnceWith('[floorplan-standardize] 上游生图失败', {
      code: 'UPSTREAM_DOWNLOAD_FAILED',
      stage: 'download',
    })
    expect(JSON.stringify({ ssrfRes, warnCalls: warnOk.mock.calls })).not.toContain(
      '169.254.169.254',
    )
    env.expectRefunded(10)

    // 3) 生图阶段网络超时（UND_ERR_CONNECT_TIMEOUT）带 stage=edit 与脱敏 errno
    warnOk.mockClear()
    const editTimeoutErr = new TypeError('fetch failed', {
      cause: Object.assign(new Error('connect timeout'), { code: 'UND_ERR_CONNECT_TIMEOUT' }),
    })
    const editFetch = vi.fn<typeof fetch>().mockRejectedValue(editTimeoutErr)
    await expect(runEdit(png, editFetch, { retryBackoffMs: 1 })).rejects.toMatchObject({
      status: 502,
      code: 'UPSTREAM_TIMEOUT',
    })
    expect(warnOk).toHaveBeenCalledExactlyOnceWith('[floorplan-standardize] 上游生图失败', {
      code: 'UPSTREAM_TIMEOUT',
      stage: 'edit',
      errno: 'UND_ERR_CONNECT_TIMEOUT',
    })
  })
})
