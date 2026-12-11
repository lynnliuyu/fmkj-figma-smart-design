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
    { status: undefined, code: 'UPSTREAM_TIMEOUT', expectedCalls: 1 },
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
})
