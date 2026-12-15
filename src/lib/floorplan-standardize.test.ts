import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({
  balance: 20,
  ledger: [] as Array<{ user: string; delta: number; reason: string; balanceAfter: number }>,
  projects: new Map<string, Record<string, unknown>>(),
  mediaSeq: 1,
  updateShouldThrow: false,
  currentUser: null as Record<string, unknown> | null,
}))

vi.mock('@/lib/app-auth', () => ({
  appAuth: {
    getCurrentUser: vi.fn(async () => state.currentUser),
  },
}))

vi.mock('@/lib/project-lock', () => ({
  withProjectLock: vi.fn(
    async (_payload: unknown, _id: string, run: (req: { transactionID: string }) => unknown) =>
      run({ transactionID: 'tx-lock-1' }),
  ),
}))

vi.mock('@/lib/payload', () => ({
  getPayloadClient: vi.fn(async () => ({
    findByID: vi.fn(async ({ collection, id }: { collection: string; id: string }) => {
      if (collection === 'users') return { id, aiCredits: state.balance }
      if (collection === 'projects') return state.projects.get(String(id)) ?? null
      return null
    }),
    create: vi.fn(
      async ({ collection, data }: { collection: string; data: Record<string, unknown> }) => {
        if (collection === 'media') {
          const id = `std-media-${state.mediaSeq++}`
          return {
            id,
            filename: `${id}.png`,
            url: `/api/media/file/${id}.png`,
          }
        }
        if (collection !== 'ai-credit-ledger') return { id: 'x' }
        const creditData = data as { user: string; delta: number; reason: string }
        const next = state.balance + creditData.delta
        if (next < 0) {
          throw Object.assign(new Error('积分不足'), { status: 402 })
        }
        state.balance = next
        const entry = { ...creditData, balanceAfter: next }
        state.ledger.push(entry)
        return entry
      },
    ),
    update: vi.fn(
      async ({
        collection,
        id,
        data,
      }: {
        collection: string
        id: string
        data: Record<string, unknown>
      }) => {
        if (state.updateShouldThrow) throw new Error('DB write failed')
        if (collection === 'projects') {
          const existing = state.projects.get(String(id))
          if (!existing) throw new Error('Not Found')
          const next = { ...existing, ...data, updatedAt: '2026-12-07T16:40:00.000Z' }
          state.projects.set(String(id), next)
          return next
        }
        return data
      },
    ),
  })),
}))

import { POST } from '@/app/api/projects/[id]/point-map/standardize/route'
import { createArea, createPoint, createSheet } from '@/board/packs/smart-home/ops'
import {
  alignStandardizedFloorplanBuffer,
  FloorplanStandardizeError,
  getFloorplanStandardizeCost,
  runStandardizeFloorplanImageEdit,
  STANDARDIZE_TOTAL_TIMEOUT_MS,
  standardizeProjectFloorplan,
} from '@/lib/floorplan-standardize'
import { applyBackdropUpdateToBoard } from '@/lib/floorplan-backdrop'
import { decodeScene, encodeDoc } from '@/board/packs/smart-home/codec'
import { BLANK_SHEET_FILE_ID, BLANK_SHEET_URL } from '@/lib/point-markers'
import { compactScene, type StoredScene } from '@/lib/point-scene'
import { inspectProjectFloorplan } from '@/lib/twin3d-vision-core'
import type { User } from '@/payload-types'
import { buildWallMask } from '@/plugins/ai-copilot/style-transfer'

function makeUser(id = 'user-1', balance = 20): User {
  state.balance = balance
  return {
    id,
    email: `${id}@example.com`,
    aiCredits: balance,
  } as unknown as User
}

function makeScene(opts?: { blank?: boolean }): StoredScene {
  if (opts?.blank) {
    return compactScene(
      [
        {
          id: 'blank-el',
          type: 'image',
          x: 0,
          y: 0,
          width: 1200,
          height: 800,
          fileId: BLANK_SHEET_FILE_ID,
          customData: { kind: 'sheet', sheetId: 'sh-blank', name: '空白' },
        },
      ],
      {
        [BLANK_SHEET_FILE_ID]: {
          id: BLANK_SHEET_FILE_ID,
          dataURL: BLANK_SHEET_URL,
          mimeType: 'image/svg+xml',
        },
      },
    )
  }

  let doc = createSheet(
    { objects: [] },
    { name: '1F 平面图', fileId: 'file-sheet-1', mediaId: 'orig-media-1' },
  ).doc
  doc = createArea(doc, { x: 80, y: 80, w: 460, h: 360 }, 'living', '客厅').doc
  doc = createPoint(
    doc,
    { symbolId: 'switch-2', sizeCm: null, real: false, data: { deviceType: 'switch-2' } },
    { x: 240, y: 200 },
  ).doc
  return compactScene(encodeDoc(doc), {
    'file-sheet-1': {
      id: 'file-sheet-1',
      dataURL: '/api/media/file/orig-plan.png',
      mimeType: 'image/png',
    },
  })
}

async function makePngBuffer(width: number, height: number, drawWall = false): Promise<Buffer> {
  const buf = Buffer.alloc(width * height * 3, 255)
  if (drawWall) {
    for (let x = 10; x < 40; x++) {
      for (let y = 10; y < 40; y++) {
        const idx = (y * width + x) * 3
        buf[idx] = 20
        buf[idx + 1] = 20
        buf[idx + 2] = 20
      }
    }
  }
  return sharp(buf, { raw: { width, height, channels: 3 } })
    .png()
    .toBuffer()
}

const upstreamCanary = JSON.stringify({
  error: {
    message: 'Invalid API key provided: sk-CANARY-LEAK-KEY-998877',
    vendor_cost: 0.048,
    internal_model: 'gpt-image-1.5-internal',
  },
})

describe('floorplan-standardize 计费、权限、并发、画布对齐与双底图切回', () => {
  beforeEach(() => {
    state.balance = 20
    state.ledger = []
    state.projects.clear()
    state.mediaSeq = 1
    state.updateShouldThrow = false
    state.currentUser = null
    delete process.env.FLOORPLAN_STANDARDIZE_CREDITS
    delete process.env.AI_APIKEY_FAN_KEY
    delete process.env.AI_APIKEY_FAN_IMAGE_MODEL
    delete process.env.AI_APIKEY_FAN_IMAGE_FALLBACK_MODEL
  })

  afterEach(() => {
    vi.useRealTimers()
    delete process.env.FLOORPLAN_STANDARDIZE_CREDITS
    delete process.env.AI_APIKEY_FAN_KEY
    delete process.env.AI_APIKEY_FAN_IMAGE_MODEL
    delete process.env.AI_APIKEY_FAN_IMAGE_FALLBACK_MODEL
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('默认规范复刻消耗 2 积分，支持正整数环境变量覆盖并忽略非法值', () => {
    expect(getFloorplanStandardizeCost()).toBe(2)
    process.env.FLOORPLAN_STANDARDIZE_CREDITS = '5'
    expect(getFloorplanStandardizeCost()).toBe(5)
    process.env.FLOORPLAN_STANDARDIZE_CREDITS = '-1'
    expect(getFloorplanStandardizeCost()).toBe(2)
    process.env.FLOORPLAN_STANDARDIZE_CREDITS = 'abc'
    expect(getFloorplanStandardizeCost()).toBe(2)
  })

  it('alignStandardizedFloorplanBuffer 严格对齐原画布尺寸，buildWallMask 保留深色墙线', async () => {
    const generated = await makePngBuffer(1536, 1024, false)
    const aligned = await alignStandardizedFloorplanBuffer(generated, 2400, 1600)
    const meta = await sharp(aligned).metadata()
    expect(meta.width).toBe(2400)
    expect(meta.height).toBe(1600)

    const wallSrc = await makePngBuffer(100, 100, true)
    const mask = await buildWallMask(wallSrc)
    const rawMask = await sharp(mask).raw().toBuffer({ resolveWithObject: true })
    const wallAlpha = rawMask.data[(20 * 100 + 20) * 4 + 3]
    const bgAlpha = rawMask.data[(80 * 100 + 80) * 4 + 3]
    expect(wallAlpha).toBe(255)
    expect(bgAlpha).toBe(0)
  })

  it.each([
    { width: 180, height: 240, size: '1024x1536' },
    { width: 240, height: 180, size: '1536x1024' },
  ])(
    '按原图方向请求标准尺寸 $size，细文字、尺寸线与车轮廓仍可编辑',
    async ({ width, height, size }) => {
      vi.stubEnv('AI_APIKEY_FAN_KEY', 'test-key')
      const png = await sharp(
        Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
        <rect width="100%" height="100%" fill="white"/>
        <path d="M30 50V140H135" stroke="#222" stroke-width="12" fill="none"/>
        <path d="M20 15H150 M40 110h20v20H40z M130 155v12m0-6h6" stroke="black" fill="none" stroke-width="1"/>
        <path d="M84 40h32v60H84z" stroke="black" fill="none" stroke-width="2"/>
        <path d="M96 40h8v60h-8z" fill="black"/>
      </svg>`,
        ),
      )
        .png()
        .toBuffer()
      const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
        Response.json({
          data: [{ b64_json: png.toString('base64') }],
        }),
      )
      await runStandardizeFloorplanImageEdit({
        sourceBuffer: png,
        targetWidth: width,
        targetHeight: height,
        fetchFn,
      })
      const form = fetchFn.mock.calls[0][1]?.body as FormData
      expect(form.get('size')).toBe(size)
      const mask = form.get('mask') as Blob
      const { data, info } = await sharp(Buffer.from(await mask.arrayBuffer()))
        .raw()
        .toBuffer({ resolveWithObject: true })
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
    const sheet = await sharp(
      Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="1600"><rect width="2400" height="1600" fill="white"/><path d="M720 130h960v1320h-960z" fill="none" stroke="#222" stroke-width="26"/></svg>',
      ),
    )
      .png()
      .toBuffer()
    const fetchFn = vi.fn<typeof fetch>(async (_input, init) => {
      const form = init?.body as FormData
      expect(form.get('size')).toBe('1024x1536')
      const source = Buffer.from(await (form.get('image[]') as Blob).arrayBuffer())
      expect(await sharp(source).metadata()).toMatchObject({ width: 1024, height: 1536 })
      return Response.json({ data: [{ b64_json: source.toString('base64') }] })
    })
    const { buffer } = await runStandardizeFloorplanImageEdit({
      sourceBuffer: sheet,
      targetWidth: 2400,
      targetHeight: 1600,
      fetchFn,
    })
    expect(fetchFn).toHaveBeenCalledTimes(1)
    const { data, info } = await sharp(buffer).raw().toBuffer({ resolveWithObject: true })
    const sample = (x: number, y: number) => data[(y * info.width + x) * info.channels]
    expect([info.width, info.height]).toEqual([2400, 1600])
    expect(sample(720, 700)).toBeLessThan(75)
    expect(sample(1200, 130)).toBeLessThan(75)
    expect(sample(600, 700)).toBe(255)
  })

  it('路由拦截未登录 (401)，权限/只读/归档返回 403，无图纸 (400) 与余额<2 (402) 均 0 扣费', async () => {
    // 401
    const res401 = await POST(
      new Request('http://localhost:3000/api/projects/p1/point-map/standardize', {
        method: 'POST',
        headers: { origin: 'http://localhost:3000' },
      }),
      { params: Promise.resolve({ id: 'p1' }) },
    )
    expect(res401.status).toBe(401)
    expect(state.ledger).toHaveLength(0)

    const user = makeUser('u-owner', 20)
    // Non-member 403
    state.projects.set('p-other', {
      id: 'p-other',
      name: '他人项目',
      status: 'active',
      owner: 'u-someone-else',
      collaborators: [],
      pointMap: makeScene(),
    })
    const resForeign = await standardizeProjectFloorplan({
      projectId: 'p-other',
      user,
    })
    expect(resForeign.status).toBe(403)
    expect(state.balance).toBe(20)

    // Readonly collaborator 403
    state.projects.set('p-ro', {
      id: 'p-ro',
      name: '只读协作项目',
      status: 'active',
      owner: 'u-someone-else',
      collaborators: [{ user: 'u-owner', role: 'viewer' }],
      pointMap: makeScene(),
    })
    const resRo = await standardizeProjectFloorplan({ projectId: 'p-ro', user })
    expect(resRo.status).toBe(403)

    // Archived 403
    state.projects.set('p-arch', {
      id: 'p-arch',
      name: '归档项目',
      status: 'archived',
      owner: 'u-owner',
      collaborators: [],
      pointMap: makeScene(),
    })
    const resArch = await standardizeProjectFloorplan({ projectId: 'p-arch', user })
    expect(resArch.status).toBe(403)

    // Blank sheet / missing image -> 400 with 0 charge
    state.projects.set('p-blank', {
      id: 'p-blank',
      name: '无图项目',
      status: 'active',
      owner: 'u-owner',
      collaborators: [],
      pointMap: makeScene({ blank: true }),
    })
    const resBlank = await standardizeProjectFloorplan({ projectId: 'p-blank', user })
    expect(resBlank.status).toBe(400)
    expect(state.ledger).toHaveLength(0)

    // Balance < 2 -> 402 with 0 charge
    const poorUser = makeUser('u-poor', 1)
    state.projects.set('p-ok', {
      id: 'p-ok',
      name: '规范项目',
      status: 'active',
      owner: 'u-poor',
      collaborators: [],
      pointMap: makeScene(),
    })
    const res402 = await standardizeProjectFloorplan({
      projectId: 'p-ok',
      user: poorUser,
      deps: {
        loadImage: async () => ({
          buffer: await makePngBuffer(240, 160),
          sourceWidth: 2400,
          sourceHeight: 1600,
        }),
        runImageEdit: async () => ({
          buffer: await makePngBuffer(240, 160),
          model: 'gpt-image-2.5-flare',
          durationMs: 1200,
        }),
      },
    })
    expect(res402.status).toBe(402)
    expect(state.balance).toBe(1)
    expect(state.ledger).toHaveLength(0)
  })

  it('上游返回 400 时先降级去掉 mask 重试；若再次 400 则切备用模型 gpt-image-2.6-flare 成功', async () => {
    vi.stubEnv('AI_APIKEY_FAN_KEY', 'test-key')
    const png = await makePngBuffer(240, 180, true)

    // 场景 A：首轮 400 → 第二轮不带 mask 成功
    const callsA: Array<{ model: string; size: string; hasMask: boolean }> = []
    const fetchNoMaskOk = vi.fn<typeof fetch>(async (_input, init) => {
      const form = init?.body as FormData
      callsA.push({
        model: String(form.get('model')),
        size: String(form.get('size')),
        hasMask: form.get('mask') !== null,
      })
      if (callsA.length === 1) return new Response(upstreamCanary, { status: 400 })
      return Response.json({ data: [{ b64_json: png.toString('base64') }] })
    })
    const resA = await runStandardizeFloorplanImageEdit({
      sourceBuffer: png,
      targetWidth: 240,
      targetHeight: 180,
      fetchFn: fetchNoMaskOk,
    })
    expect(callsA).toEqual([
      { model: 'gpt-image-2.5-flare', size: '1536x1024', hasMask: true },
      { model: 'gpt-image-2.5-flare', size: '1536x1024', hasMask: false },
    ])
    expect(resA.model).toBe('gpt-image-2.5-flare')

    // 场景 B：首轮 400 + 去 mask 仍 400 → 切备用模型 gpt-image-2.6-flare（不带 mask）成功
    const callsB: Array<{ model: string; size: string; hasMask: boolean }> = []
    const fetchFallbackOk = vi.fn<typeof fetch>(async (_input, init) => {
      const form = init?.body as FormData
      callsB.push({
        model: String(form.get('model')),
        size: String(form.get('size')),
        hasMask: form.get('mask') !== null,
      })
      if (callsB.length <= 2) return new Response(upstreamCanary, { status: 400 })
      return Response.json({ data: [{ b64_json: png.toString('base64') }] })
    })
    const resB = await runStandardizeFloorplanImageEdit({
      sourceBuffer: png,
      targetWidth: 240,
      targetHeight: 180,
      fetchFn: fetchFallbackOk,
    })
    expect(callsB).toEqual([
      { model: 'gpt-image-2.5-flare', size: '1536x1024', hasMask: true },
      { model: 'gpt-image-2.5-flare', size: '1536x1024', hasMask: false },
      { model: 'gpt-image-2.6-flare', size: '1536x1024', hasMask: false },
    ])
    expect(resB.model).toBe('gpt-image-2.6-flare')
  })

  it('上游返回 429 / 503 时切备用模型重试，并支持 AI_APIKEY_FAN_IMAGE_FALLBACK_MODEL 覆盖', async () => {
    vi.stubEnv('AI_APIKEY_FAN_KEY', 'test-key')
    vi.stubEnv('AI_APIKEY_FAN_IMAGE_FALLBACK_MODEL', 'gpt-image-2.6-custom')
    const png = await makePngBuffer(240, 180, true)

    const calls: Array<{ model: string; hasMask: boolean }> = []
    const fetchFn = vi.fn<typeof fetch>(async (_input, init) => {
      const form = init?.body as FormData
      calls.push({ model: String(form.get('model')), hasMask: form.get('mask') !== null })
      if (calls.length === 1) return new Response(upstreamCanary, { status: 429 })
      return Response.json({ data: [{ b64_json: png.toString('base64') }] })
    })
    const res = await runStandardizeFloorplanImageEdit({
      sourceBuffer: png,
      targetWidth: 240,
      targetHeight: 180,
      fetchFn,
    })
    expect(calls).toEqual([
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
      const user = makeUser()
      state.projects.set('p-upstream', {
        id: 'p-upstream',
        name: '规范项目',
        status: 'active',
        owner: user.id,
        collaborators: [],
        pointMap: makeScene(),
      })
      const upstream = vi.fn(async () => {
        if (status === undefined) throw new TypeError(`传输失败：${upstreamCanary}`)
        return new Response(upstreamCanary, { status })
      })
      vi.stubGlobal('fetch', upstream)
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const error = vi.spyOn(console, 'error').mockImplementation(() => {})
      const buffer = await makePngBuffer(240, 160)

      const response = await standardizeProjectFloorplan({
        projectId: 'p-upstream',
        user,
        deps: { loadImage: async () => ({ buffer, sourceWidth: 240, sourceHeight: 160 }) },
      })

      expect(upstream).toHaveBeenCalledTimes(expectedCalls)
      expect(response).toEqual({
        status: 502,
        body: {
          ok: false,
          code,
          error: '规范复刻服务暂时不可用，请稍后重试（本次扣除的 2 积分已全额退还）',
          refunded: true,
          refundedCredits: 2,
        },
      })
      // 金丝雀零泄露校验（响应体与日志均绝不出现上游密钥/成本/内部模型名）
      const serializedAll = JSON.stringify({ response, warnCalls: warn.mock.calls })
      expect(serializedAll).not.toContain('sk-CANARY-LEAK-KEY-998877')
      expect(serializedAll).not.toContain('vendor_cost')
      expect(serializedAll).not.toContain('gpt-image-1.5-internal')
      expect(warn).toHaveBeenCalledExactlyOnceWith(
        '[floorplan-standardize] 上游生图失败',
        status === undefined ? { code } : { code, status },
      )
      expect(error).not.toHaveBeenCalled()
      expect(state.balance).toBe(20)
      expect(state.ledger.map(({ delta }) => delta)).toEqual([-2, 2])
    },
  )

  it('服务响应丢弃带中文的异常原文', async () => {
    const user = makeUser()
    state.projects.set('p-contaminated', {
      id: 'p-contaminated',
      name: '规范项目',
      status: 'active',
      owner: user.id,
      collaborators: [],
      pointMap: makeScene(),
    })
    const buffer = await makePngBuffer(240, 160)
    const response = await standardizeProjectFloorplan({
      projectId: 'p-contaminated',
      user,
      deps: {
        loadImage: async () => ({ buffer, sourceWidth: 240, sourceHeight: 160 }),
        runImageEdit: async () => {
          throw new FloorplanStandardizeError(
            `上游错误：${upstreamCanary}`,
            502,
            'UPSTREAM_HTTP_ERROR',
          )
        },
      },
    })

    expect(response.body).toMatchObject({
      ok: false,
      code: 'UPSTREAM_HTTP_ERROR',
      error: '规范复刻服务暂时不可用，请稍后重试（本次扣除的 2 积分已全额退还）',
      refunded: true,
    })
  })

  it('同项目并发返回 409，生图失败自动全额退还 +2 积分，成功写入双底图且 3D 自动读取当前激活底图', async () => {
    const user = makeUser('u-main', 10)
    state.projects.set('p-concurrent', {
      id: 'p-concurrent',
      name: '并发与退款项目',
      status: 'active',
      owner: 'u-main',
      collaborators: [],
      pointMap: makeScene(),
    })

    const fakeBuf = await makePngBuffer(240, 160)
    let releaseFirst!: () => void
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve
    })

    const firstCall = standardizeProjectFloorplan({
      projectId: 'p-concurrent',
      user,
      deps: {
        loadImage: async () => ({ buffer: fakeBuf, sourceWidth: 2400, sourceHeight: 1600 }),
        runImageEdit: async () => {
          await firstGate
          throw new Error('模拟上游超时')
        },
      },
    })

    // 等待进入生图锁定阶段
    await new Promise((r) => setTimeout(r, 15))
    const secondCall = await standardizeProjectFloorplan({
      projectId: 'p-concurrent',
      user,
      deps: {
        loadImage: async () => ({ buffer: fakeBuf, sourceWidth: 2400, sourceHeight: 1600 }),
        runImageEdit: async () => ({
          buffer: fakeBuf,
          model: 'gpt-image-2.5-flare',
          durationMs: 100,
        }),
      },
    })
    expect(secondCall.status).toBe(409)

    releaseFirst()
    const failedFirst = await firstCall
    expect(failedFirst.status).toBe(500)
    expect(failedFirst.body).toMatchObject({
      ok: false,
      refunded: true,
      refundedCredits: 2,
    })
    if (!failedFirst.body.ok) {
      expect(failedFirst.body.error).toContain('2 积分已全额退还')
    }
    expect(state.balance).toBe(10)
    expect(state.ledger.map((l) => l.delta)).toEqual([-2, 2])

    // 真实成功路径：从原图复刻 -> 余额 10 -> 8 -> customData 保存双底图且不丢点位与区域
    const loadedUrls: string[] = []
    const okRes = await standardizeProjectFloorplan({
      projectId: 'p-concurrent',
      user,
      deps: {
        loadImage: async ({ sheet }) => {
          loadedUrls.push(sheet.imageUrl)
          return { buffer: fakeBuf, sourceWidth: 2400, sourceHeight: 1600 }
        },
        runImageEdit: async () => ({
          buffer: fakeBuf,
          model: 'gpt-image-2.5-flare',
          durationMs: 1850,
        }),
      },
    })
    expect(okRes.status).toBe(200)
    expect(state.balance).toBe(8)
    expect(loadedUrls).toEqual(['/api/media/file/orig-plan.png'])
    if (!okRes.body.ok) throw new Error('expected ok response')
    expect(okRes.body.charged).toBe(2)
    expect(okRes.body.originalImageUrl).toBe('/api/media/file/orig-plan.png')
    expect(okRes.body.originalMediaId).toBe('orig-media-1')
    expect(okRes.body.standardizedImageUrl).toBe('/api/media/file/std-media-1.png')
    expect(okRes.body.activeBackdrop).toBe('standardized')

    const savedProject = state.projects.get('p-concurrent')!
    const inspectedStd = inspectProjectFloorplan(savedProject.pointMap)
    expect(inspectedStd.sheet?.imageUrl).toBe('/api/media/file/std-media-1.png')
    expect(inspectedStd.pointCount).toBe(1)
    expect(inspectedStd.areaCount).toBe(1)

    // 再次点击「重新复刻」应仍读取 originalImageUrl 作为底图，永不覆盖原图
    const rerunRes = await standardizeProjectFloorplan({
      projectId: 'p-concurrent',
      user,
      deps: {
        loadImage: async ({ sheet }) => {
          loadedUrls.push(sheet.imageUrl)
          return { buffer: fakeBuf, sourceWidth: 2400, sourceHeight: 1600 }
        },
        runImageEdit: async () => ({
          buffer: fakeBuf,
          model: 'gpt-image-2.5-flare',
          durationMs: 1200,
        }),
      },
    })
    expect(rerunRes.status).toBe(200)
    expect(loadedUrls[1]).toBe('/api/media/file/orig-plan.png')
    if (!rerunRes.body.ok) throw new Error('expected rerun ok')
    expect(rerunRes.body.originalImageUrl).toBe('/api/media/file/orig-plan.png')
    expect(rerunRes.body.standardizedImageUrl).toBe('/api/media/file/std-media-2.png')
    expect(state.balance).toBe(6)

    // 切回原图 (0 扣费)：3D 预览字段保留原图路径，但 3D 识图主图 imageUrl 仍强制锁定为规范化底图
    const savedScene = state.projects.get('p-concurrent')!.pointMap as StoredScene
    const boardDoc = decodeScene(savedScene)
    const sheetObj = boardDoc.objects.find((o) => o.kind === 'sheet')!
    const switched = applyBackdropUpdateToBoard({
      doc: boardDoc,
      files: savedScene.files,
      sheetId: sheetObj.sheetId,
      mode: 'original',
      url: '/api/media/file/orig-plan.png',
      mediaId: 'orig-media-1',
      originalImageUrl: '/api/media/file/orig-plan.png',
      originalMediaId: 'orig-media-1',
      standardizedImageUrl: '/api/media/file/std-media-2.png',
      standardizedMediaId: 'std-media-2',
    })!
    const toggledScene = compactScene(encodeDoc(switched.doc), switched.files)
    const inspectedOrig = inspectProjectFloorplan(toggledScene)
    expect(inspectedOrig.isStandardized).toBe(true)
    expect(inspectedOrig.sheet?.activeBackdrop).toBe('original')
    expect(inspectedOrig.sheet?.previewImageUrl).toBe('/api/media/file/orig-plan.png')
    expect(inspectedOrig.sheet?.imageUrl).toBe('/api/media/file/std-media-2.png')
    expect(inspectedOrig.sheet?.mediaId).toBe('std-media-2')
    expect(inspectedOrig.pointCount).toBe(1)
    expect(state.balance).toBe(6)
  })

  it('总墙钟预算 280s 含图片下载：上游第 279s 返回链接后下载只剩 1s，超时立即失败且只退一次款', async () => {
    process.env.AI_APIKEY_FAN_KEY = 'test-image-key'
    const user = makeUser('u-budget-1', 20)
    state.projects.set('p-budget-1', {
      id: 'p-budget-1',
      name: '总预算含下载校验项目',
      status: 'active',
      owner: user.id,
      collaborators: [],
      pointMap: makeScene(),
    })
    const buffer = await makePngBuffer(240, 160)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const t0 = Date.now()
    const downloadUrl = 'https://cdn.example.invalid/out-sk-CANARY-LEAK-KEY-998877.png'
    let downloadSignal: AbortSignal | undefined
    let abortedAtMs: number | null = null
    let callIndex = 0
    let onFirstCall!: () => void
    let onSecondCall!: () => void
    const firstCallStarted = new Promise<void>((resolve) => {
      onFirstCall = resolve
    })
    const secondCallStarted = new Promise<void>((resolve) => {
      onSecondCall = resolve
    })

    const fetchMock = vi.fn<typeof fetch>((_input, init) => {
      callIndex += 1
      const currentCall = callIndex
      if (currentCall === 1) {
        onFirstCall()
        // 第 1 段：上游在 279s 返回图片链接（仅剩 1s 给下载）
        return new Promise<Response>((resolve, reject) => {
          const timer = setTimeout(() => {
            resolve(Response.json({ data: [{ url: downloadUrl }] }))
          }, STANDARDIZE_TOTAL_TIMEOUT_MS - 1_000)
          init?.signal?.addEventListener(
            'abort',
            () => {
              clearTimeout(timer)
              reject(init.signal?.reason ?? new DOMException('Aborted', 'AbortError'))
            },
            { once: true },
          )
        })
      }
      // 第 2 段：下载企图耗时 59s（若另起 60s 预算则会在 338s 成功；共享 280s 预算必须在 280s 被中止）
      downloadSignal = init?.signal ?? undefined
      onSecondCall()
      return new Promise<Response>((resolve, reject) => {
        const timer = setTimeout(() => {
          resolve(new Response(new Uint8Array(buffer), { status: 200 }))
        }, 59_000)
        init?.signal?.addEventListener(
          'abort',
          () => {
            abortedAtMs = Date.now() - t0
            clearTimeout(timer)
            reject(init.signal?.reason ?? new DOMException('Aborted', 'AbortError'))
          },
          { once: true },
        )
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    const pending = standardizeProjectFloorplan({
      projectId: 'p-budget-1',
      user,
      deps: { loadImage: async () => ({ buffer, sourceWidth: 240, sourceHeight: 160 }) },
    })

    // 等待预处理完成进入上游 POST，再推进 279s 拿到链接
    await firstCallStarted
    await vi.advanceTimersByTimeAsync(STANDARDIZE_TOTAL_TIMEOUT_MS - 1_000)
    await secondCallStarted
    expect(downloadSignal).toBeDefined()
    expect(downloadSignal?.aborted).toBe(false)

    // 再推进仅 1s（总计 280s）即应触发共享预算超时并中止下载，绝不拖到 338s
    await vi.advanceTimersByTimeAsync(1_000)
    const response = await pending

    expect(abortedAtMs).toBe(STANDARDIZE_TOTAL_TIMEOUT_MS)
    expect(Date.now() - t0).toBeLessThanOrEqual(STANDARDIZE_TOTAL_TIMEOUT_MS)
    expect(downloadSignal?.aborted).toBe(true)
    expect(response).toEqual({
      status: 502,
      body: {
        ok: false,
        code: 'UPSTREAM_TIMEOUT',
        error: '规范复刻服务暂时不可用，请稍后重试（本次扣除的 2 积分已全额退还）',
        refunded: true,
        refundedCredits: 2,
      },
    })
    // 绝不写入媒体或更新项目底图，退款发生且仅发生一次
    expect(state.mediaSeq).toBe(1)
    expect(inspectProjectFloorplan(state.projects.get('p-budget-1')!.pointMap).isStandardized).toBe(
      false,
    )
    expect(state.balance).toBe(20)
    expect(state.ledger.map((l) => l.delta)).toEqual([-2, 2])
    const serialized = JSON.stringify({ response, warnCalls: warn.mock.calls })
    expect(serialized).not.toContain('sk-CANARY-LEAK-KEY-998877')
    expect(serialized).not.toContain('cdn.example.invalid')
  })

  it('临界超时：上游恰好在 280s 上限处返回链接时整体必须失败且不发起下载、只退一次款', async () => {
    process.env.AI_APIKEY_FAN_KEY = 'test-image-key'
    const user = makeUser('u-budget-edge', 20)
    state.projects.set('p-budget-edge', {
      id: 'p-budget-edge',
      name: '临界超时项目',
      status: 'active',
      owner: user.id,
      collaborators: [],
      pointMap: makeScene(),
    })
    const buffer = await makePngBuffer(240, 160)
    vi.spyOn(console, 'warn').mockImplementation(() => {})

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    let onCall!: () => void
    const callStarted = new Promise<void>((resolve) => {
      onCall = resolve
    })
    const fetchMock = vi.fn<typeof fetch>(async () => {
      onCall()
      // 模拟忽略 signal 并在恰好触及 280s 上限时返回图片链接
      await new Promise((resolve) => setTimeout(resolve, STANDARDIZE_TOTAL_TIMEOUT_MS))
      return Response.json({ data: [{ url: 'https://cdn.example.invalid/late.png' }] })
    })
    vi.stubGlobal('fetch', fetchMock)

    const pending = standardizeProjectFloorplan({
      projectId: 'p-budget-edge',
      user,
      deps: { loadImage: async () => ({ buffer, sourceWidth: 240, sourceHeight: 160 }) },
    })

    await callStarted
    await vi.advanceTimersByTimeAsync(STANDARDIZE_TOTAL_TIMEOUT_MS)
    const response = await pending

    // 链接虽到达但已触及上限：不得发起下载，整体必须失败且只退一次款
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(response).toEqual({
      status: 502,
      body: {
        ok: false,
        code: 'UPSTREAM_TIMEOUT',
        error: '规范复刻服务暂时不可用，请稍后重试（本次扣除的 2 积分已全额退还）',
        refunded: true,
        refundedCredits: 2,
      },
    })
    expect(state.mediaSeq).toBe(1)
    expect(state.balance).toBe(20)
    expect(state.ledger.map((l) => l.delta)).toEqual([-2, 2])
  })

  it('剩余预算内快速下载成功返回（<= 280s），且多轮重试与下载共用同一预算', async () => {
    process.env.AI_APIKEY_FAN_KEY = 'test-image-key'
    const png = await makePngBuffer(240, 160)
    vi.spyOn(console, 'warn').mockImplementation(() => {})

    // 场景 A：上游 279s 返回链接，下载仅用 300ms（总计 279.3s < 280s）→ 正常成功
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    let callsA = 0
    let onA1!: () => void
    let onA2!: () => void
    const a1Started = new Promise<void>((resolve) => {
      onA1 = resolve
    })
    const a2Started = new Promise<void>((resolve) => {
      onA2 = resolve
    })
    const fetchFastDownload = vi.fn<typeof fetch>((_input, init) => {
      callsA += 1
      if (callsA === 1) {
        onA1()
        return new Promise<Response>((resolve) => {
          setTimeout(
            () => resolve(Response.json({ data: [{ url: 'https://cdn.example.invalid/ok.png' }] })),
            STANDARDIZE_TOTAL_TIMEOUT_MS - 1_000,
          )
        })
      }
      onA2()
      return new Promise<Response>((resolve, reject) => {
        const timer = setTimeout(
          () => resolve(new Response(new Uint8Array(png), { status: 200 })),
          300,
        )
        init?.signal?.addEventListener(
          'abort',
          () => {
            clearTimeout(timer)
            reject(init.signal?.reason ?? new DOMException('Aborted', 'AbortError'))
          },
          { once: true },
        )
      })
    })

    const okPending = runStandardizeFloorplanImageEdit({
      sourceBuffer: png,
      targetWidth: 240,
      targetHeight: 160,
      fetchFn: fetchFastDownload,
    })
    await a1Started
    await vi.advanceTimersByTimeAsync(STANDARDIZE_TOTAL_TIMEOUT_MS - 1_000)
    await a2Started
    await vi.advanceTimersByTimeAsync(300)
    const okResult = await okPending
    expect(okResult.durationMs).toBeLessThanOrEqual(STANDARDIZE_TOTAL_TIMEOUT_MS)
    expect(okResult.buffer.length).toBeGreaterThan(0)

    // 场景 B：第 1 轮 400 耗时 150s + 第 2 轮返回链接耗时 128s（累计 278s）+ 下载耗时 5s（超 280s）→ 必须在 280s 失败
    let callsB = 0
    let onB1!: () => void
    let onB2!: () => void
    let onB3!: () => void
    const b1Started = new Promise<void>((resolve) => {
      onB1 = resolve
    })
    const b2Started = new Promise<void>((resolve) => {
      onB2 = resolve
    })
    const b3Started = new Promise<void>((resolve) => {
      onB3 = resolve
    })
    const fetchRetryPlusSlowDownload = vi.fn<typeof fetch>((_input, init) => {
      callsB += 1
      if (callsB === 1) {
        onB1()
        return new Promise<Response>((resolve) => {
          setTimeout(() => resolve(new Response(upstreamCanary, { status: 400 })), 150_000)
        })
      }
      if (callsB === 2) {
        onB2()
        return new Promise<Response>((resolve) => {
          setTimeout(
            () =>
              resolve(Response.json({ data: [{ url: 'https://cdn.example.invalid/retry.png' }] })),
            128_000,
          )
        })
      }
      onB3()
      return new Promise<Response>((resolve, reject) => {
        const timer = setTimeout(
          () => resolve(new Response(new Uint8Array(png), { status: 200 })),
          5_000,
        )
        init?.signal?.addEventListener(
          'abort',
          () => {
            clearTimeout(timer)
            reject(init.signal?.reason ?? new DOMException('Aborted', 'AbortError'))
          },
          { once: true },
        )
      })
    })
    const retryPending = runStandardizeFloorplanImageEdit({
      sourceBuffer: png,
      targetWidth: 240,
      targetHeight: 160,
      fetchFn: fetchRetryPlusSlowDownload,
    })
    // 提前绑定 rejection 处理避免未捕获告警
    const retryErrorPromise = retryPending.catch((err) => err)
    await b1Started
    await vi.advanceTimersByTimeAsync(150_000)
    await b2Started
    await vi.advanceTimersByTimeAsync(128_000)
    await b3Started
    await vi.advanceTimersByTimeAsync(2_000)
    const retryErr = await retryErrorPromise
    expect(retryErr).toBeInstanceOf(FloorplanStandardizeError)
    expect((retryErr as FloorplanStandardizeError).code).toBe('UPSTREAM_TIMEOUT')
  })

  it('真实墙钟定时器下下载与上游严格共用单一总预算，且下载 HTTP 错误脱敏不泄露', async () => {
    process.env.AI_APIKEY_FAN_KEY = 'test-image-key'
    const png = await makePngBuffer(240, 160)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    // 真实墙钟：总预算 180ms，上游耗时 100ms 返回链接，下载试图耗时 200ms → 在 ~180ms 被中止
    let callCount = 0
    let abortedAtMs: number | null = null
    const realStart = Date.now()
    const realFetch = vi.fn<typeof fetch>((_input, init) => {
      callCount += 1
      if (callCount === 1) {
        return new Promise<Response>((resolve) => {
          setTimeout(
            () => resolve(Response.json({ data: [{ url: 'https://cdn.example.invalid/a.png' }] })),
            100,
          )
        })
      }
      return new Promise<Response>((resolve, reject) => {
        const timer = setTimeout(
          () => resolve(new Response(new Uint8Array(png), { status: 200 })),
          200,
        )
        init?.signal?.addEventListener(
          'abort',
          () => {
            abortedAtMs = Date.now() - realStart
            clearTimeout(timer)
            reject(init.signal?.reason ?? new DOMException('Aborted', 'AbortError'))
          },
          { once: true },
        )
      })
    })

    await expect(
      runStandardizeFloorplanImageEdit({
        sourceBuffer: png,
        targetWidth: 240,
        targetHeight: 160,
        fetchFn: realFetch,
        totalTimeoutMs: 180,
      }),
    ).rejects.toMatchObject({ status: 502, code: 'UPSTREAM_TIMEOUT' })

    expect(abortedAtMs).not.toBeNull()
    expect(abortedAtMs!).toBeLessThan(280)

    // 下载链接返回 HTTP 500 时脱敏且单次退款
    const user = makeUser('u-dl-500', 20)
    state.projects.set('p-dl-500', {
      id: 'p-dl-500',
      name: '下载异常脱敏项目',
      status: 'active',
      owner: user.id,
      collaborators: [],
      pointMap: makeScene(),
    })
    let dlCalls = 0
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () => {
        dlCalls += 1
        if (dlCalls === 1) {
          return Response.json({
            data: [{ url: 'https://cdn.example.invalid/sk-CANARY-LEAK-KEY-998877.png' }],
          })
        }
        return new Response(upstreamCanary, { status: 500 })
      }),
    )
    const dlRes = await standardizeProjectFloorplan({
      projectId: 'p-dl-500',
      user,
      deps: { loadImage: async () => ({ buffer: png, sourceWidth: 240, sourceHeight: 160 }) },
    })
    expect(dlRes).toEqual({
      status: 502,
      body: {
        ok: false,
        code: 'UPSTREAM_HTTP_ERROR',
        error: '规范复刻服务暂时不可用，请稍后重试（本次扣除的 2 积分已全额退还）',
        refunded: true,
        refundedCredits: 2,
      },
    })
    expect(state.balance).toBe(20)
    expect(state.ledger.map((l) => l.delta)).toEqual([-2, 2])
    expect(JSON.stringify({ dlRes, warnCalls: warn.mock.calls })).not.toContain(
      'sk-CANARY-LEAK-KEY-998877',
    )
  })

  it('P0-3 (#475)：规范复刻提示词显式要求整块擦除图例栏为纯白底、严禁画成机电设备间，并校准西语房间词表与防重叠标签', async () => {
    const { STANDARDIZE_FLOORPLAN_PROMPT } = await import('@/lib/floorplan-standardize')
    expect(STANDARDIZE_FLOORPLAN_PROMPT).toContain('INSTALACIONES ELECTRICAS')
    expect(STANDARDIZE_FLOORPLAN_PROMPT).toContain('LEGEND')
    expect(STANDARDIZE_FLOORPLAN_PROMPT).toContain('ELECTRICAL SYMBOLS')
    expect(STANDARDIZE_FLOORPLAN_PROMPT).toContain('图例')
    expect(STANDARDIZE_FLOORPLAN_PROMPT).toContain('#FFFFFF')
    expect(STANDARDIZE_FLOORPLAN_PROMPT).toContain('机电设备间')
    expect(STANDARDIZE_FLOORPLAN_PROMPT).toContain('LAVANDERÍA→洗衣房')
    expect(STANDARDIZE_FLOORPLAN_PROMPT).toContain('DESPENSA→储藏间')
    expect(STANDARDIZE_FLOORPLAN_PROMPT).toContain('COCINA→厨房')
    expect(STANDARDIZE_FLOORPLAN_PROMPT).toContain('CHURRASQUERA→户外烧烤区')
    expect(STANDARDIZE_FLOORPLAN_PROMPT).toContain('主卫')
    expect(STANDARDIZE_FLOORPLAN_PROMPT).toContain('主卧')
  })

  it('Issue #615：规范复刻提示词严禁改写原图已有清晰中文房名（电梯/电梯井、杂物设备间、主卧/儿童房防误印卫生间）', async () => {
    const { STANDARDIZE_FLOORPLAN_PROMPT } = await import('@/lib/floorplan-standardize')
    expect(STANDARDIZE_FLOORPLAN_PROMPT).toContain('逐字忠实保留')
    expect(STANDARDIZE_FLOORPLAN_PROMPT).toContain('严禁将「电梯 / 电梯井」改写为「储藏间」')
    expect(STANDARDIZE_FLOORPLAN_PROMPT).toContain(
      '严禁将「杂物设备间 / 设备间」改写为「客房 / 备用房」',
    )
    expect(STANDARDIZE_FLOORPLAN_PROMPT).toContain(
      '严禁在主卧或儿童房床位区域错误添加「卫生间」字样',
    )
    expect(STANDARDIZE_FLOORPLAN_PROMPT).toContain(
      '楼梯间、电梯井、储藏间、杂物设备间等辅助空间须完整保留原墙体隔断与准确中文标签',
    )
  })

  it('Issue #681 P0-1：2348×2400 超大竖图上传前自动缩放至 ≤1536px 并优选更小载荷，显著降低上游超时率', async () => {
    process.env.AI_APIKEY_FAN_KEY = 'test-image-key'
    // 合成带平滑渐变与建筑墙线的 2348×2400 照片风格竖图（PNG 无损体积达数 MB，缩放 + mozjpeg@92 体积骤降 90%+）
    const w = 2348
    const h = 2400
    const raw = Buffer.alloc(w * h * 3)
    for (let y = 0; y < h; y++) {
      const rowOff = y * w * 3
      const bgR = Math.round(230 + 18 * Math.sin(y / 90))
      const bgG = Math.round(228 + 18 * Math.cos(y / 110))
      for (let x = 0; x < w; x++) {
        const idx = rowOff + x * 3
        const wall = x % 380 < 10 || y % 420 < 10 || Math.abs(x - y) < 8
        if (wall) {
          raw[idx] = 32
          raw[idx + 1] = 36
          raw[idx + 2] = 42
        } else {
          raw[idx] = (bgR + ((x * 3 + y * 5) % 13)) & 255
          raw[idx + 1] = (bgG + ((x * 5 + y * 7) % 11)) & 255
          raw[idx + 2] = (232 + ((x * 7 + y * 3) % 15)) & 255
        }
      }
    }
    const largePng = await sharp(raw, { raw: { width: w, height: h, channels: 3 } })
      .png({ compressionLevel: 6 })
      .toBuffer()
    const replyPng = await makePngBuffer(1024, 1536)

    let uploadedBlob: Blob | null = null
    const fetchFn = vi.fn<typeof fetch>(async (_input, init) => {
      const form = init?.body as FormData
      uploadedBlob = (form.get('image[]') ?? form.get('image')) as Blob | null
      return Response.json({ data: [{ b64_json: replyPng.toString('base64') }] })
    })

    await runStandardizeFloorplanImageEdit({
      sourceBuffer: largePng,
      targetWidth: w,
      targetHeight: h,
      fetchFn,
      retryBackoffMs: 1,
    })

    expect(uploadedBlob).not.toBeNull()
    const uploadedBuf = Buffer.from(await uploadedBlob!.arrayBuffer())
    const uploadedMeta = await sharp(uploadedBuf).metadata()
    expect(Math.max(uploadedMeta.width ?? 0, uploadedMeta.height ?? 0)).toBeLessThanOrEqual(1536)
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
      const fetchFn = vi.fn<typeof fetch>(async (_input, init) => {
        const form = init?.body as FormData
        models.push(String(form.get('model')))
        if (models.length === 1) throw thrown
        return Response.json({ data: [{ b64_json: png.toString('base64') }] })
      })

      const res = await runStandardizeFloorplanImageEdit({
        sourceBuffer: png,
        targetWidth: 240,
        targetHeight: 160,
        fetchFn,
        retryBackoffMs: 1,
      })

      expect(models).toEqual(['gpt-image-2.5-flare', 'gpt-image-2.6-flare'])
      expect(res.model).toBe('gpt-image-2.6-flare')
    }
  })
})
