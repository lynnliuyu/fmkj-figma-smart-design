import { readFileSync } from 'node:fs'
import sharp from 'sharp'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { heuristicKind, normalizeDrawingAnalysis, prepareFloorPlanUpload } from './upload-handler'
import { DEFAULT_AI_MODELS } from './templates'

const mocks = vi.hoisted(() => ({
  getWorkspaceAiModels: vi.fn(),
  charge: vi.fn(),
  create: vi.fn(),
  findByID: vi.fn(),
}))
vi.mock('@/lib/ai-models-cache', () => ({ getWorkspaceAiModels: mocks.getWorkspaceAiModels }))
vi.mock('@/lib/payload', () => ({ getPayloadClient: async () => mocks }))
vi.mock('@/lib/credit-charge', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/credit-charge')>()),
  reserveAiUsage: vi.fn(async () => async (cost: number) => {
    await mocks.charge(cost)
    return { charged: cost, balance: 100 - cost }
  }),
}))
vi.mock('@/lib/usage-diagnostics', () => ({ recordUploadDiagnostic: vi.fn() }))
vi.mock('node:fs/promises', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:fs/promises')>()),
  readFile: vi.fn().mockRejectedValue(new Error('empty test cache')),
  writeFile: vi.fn(),
  rename: vi.fn(),
}))

const points = [
  'switch-4',
  'spotlight',
  'touch-panel',
  'gateway',
  'ap-node',
  'smart-lock',
  'ceiling-light',
  'pendant-light',
  'downlight',
  'light-strip',
  'socket',
].map((type, index) => ({ type, x: 0.1 + index * 0.07, y: 0.2, room: '客厅' }))

it.each([
  ['pure_floor_plan', ['touch-panel', 'gateway', 'ap-node', 'smart-lock']],
  ['furniture_plan', ['touch-panel', 'gateway', 'ap-node', 'smart-lock']],
  ['switch_plan', ['switch-4', 'touch-panel', 'gateway']],
  ['lighting_plan', ['spotlight', 'ceiling-light', 'pendant-light', 'downlight', 'light-strip']],
])('按已识别图纸类型过滤误报（%s）', (drawingType, expected) => {
  const result = normalizeDrawingAnalysis({
    drawingType,
    points,
    annotatedCounts: { 'switch-4': 1 },
    socketCount: 4,
  })
  expect(result?.points.map(({ type }) => type)).toEqual(expected)
  expect(result?.socketCount).toBe(drawingType === 'switch_plan' ? 4 : undefined)
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('DASHSCOPE_API_KEY', 'test-key')
  const pricing = { input: 100, output: 200, cachedInput: 0 }
  mocks.getWorkspaceAiModels.mockResolvedValue([
    {
      ...DEFAULT_AI_MODELS[0],
      id: 'gemini-4-neon',
      apiModel: 'gemini-4-neon',
      channelId: 'dashscope',
      cost: 1,
      pricing: { peak: pricing, offPeak: pricing },
    },
  ])
  mocks.create.mockResolvedValue({
    id: 'upload-billing',
    url: '/api/media/file/upload-billing.png',
  })
  mocks.findByID.mockResolvedValue({ aiCredits: 100 })
  mocks.charge.mockResolvedValue(91)
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

it('识别压暗的灰阶纹理图纸，并保留彩色照片判定', async () => {
  const plan = await sharp(
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="160"><rect width="128" height="160" fill="#dfdfdf"/><rect x="12" y="16" width="104" height="128" fill="#bdbdbd" stroke="#222" stroke-width="6"/><path d="M12 66H116 M60 66V144" stroke="#222" stroke-width="4"/></svg>',
    ),
  )
    .jpeg()
    .toBuffer()
  expect(await heuristicKind(plan)).toBe('floor-plan')
  const photo = await sharp({
    create: { width: 128, height: 160, channels: 3, background: '#629390' },
  })
    .jpeg()
    .toBuffer()
  expect(await heuristicKind(photo)).toBe('photo')
})

async function imageUpload(kind?: string) {
  const png = await sharp(
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><rect width="160" height="160" fill="white"/><path d="M25 25H140V140H25Z" fill="none" stroke="black"/></svg>',
    ),
  )
    .png()
    .toBuffer()
  const form = new FormData()
  form.append('file', new File([new Uint8Array(png)], 'billing.png', { type: 'image/png' }))
  if (kind) form.set('kind', kind)
  return new Request('http://localhost/ai/upload', { method: 'POST', body: form })
}

it('上传分类与点位识别共用一次 Neon 请求，按真实用量扣费一次', async () => {
  const modelPoint = { type: 'switch-4', x: 0.21876, y: 0.34567, room: '客厅' }
  const fetch = vi.fn().mockResolvedValue(
    Response.json({
      choices: [
        {
          message: {
            content: JSON.stringify({
              kind: 'floor-plan',
              drawingType: 'switch_plan',
              brief: '客厅开关布置',
              points: [modelPoint],
            }),
          },
        },
      ],
      usage: { prompt_tokens: 1000, completion_tokens: 3500 },
    }),
  )
  vi.stubGlobal('fetch', fetch)
  const result = await prepareFloorPlanUpload(await imageUpload(), 'member')
  expect(result.error).toBeUndefined()
  expect(fetch).toHaveBeenCalledTimes(1)
  expect(result.upload).toMatchObject({
    imageKind: 'floor-plan',
    visionStatus: 'done',
    caption: '客厅开关布置',
    detectedPoints: [modelPoint],
    detectedLightCount: 0,
  })
  expect(mocks.charge).toHaveBeenCalledExactlyOnceWith(8)
})

it.each(['unavailable', 'failed'])('有墨迹的图纸识别 %s 时明确报错并保持零点位', async (status) => {
  const fetch = vi.fn(async () => new Response(null, { status: 503 }))
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.stubGlobal('fetch', fetch)
  if (status === 'unavailable') mocks.getWorkspaceAiModels.mockResolvedValue([])
  const result = await prepareFloorPlanUpload(await imageUpload(), 'member')
  expect(result.upload).toMatchObject({
    visionStatus: status,
    visionError: expect.stringContaining('图纸视觉识别'),
    detectedPoints: [],
    detectedAreas: [],
  })
  const direct = await prepareFloorPlanUpload(await imageUpload('floor-plan'), 'member', {
    awaitVision: true,
  })
  expect(direct.error?.status).toBe(status === 'unavailable' ? 503 : 502)
  expect(await direct.error?.json()).toMatchObject({
    error: expect.stringContaining('图纸视觉识别'),
  })
  expect(mocks.create).toHaveBeenCalledTimes(1)
  expect(fetch).toHaveBeenCalledTimes(status === 'unavailable' ? 0 : 2)
  expect(warn.mock.calls).toEqual(
    status === 'unavailable'
      ? []
      : Array(2).fill(['[vision] provider status', expect.any(String), 503, '']),
  )
  expect(mocks.charge.mock.calls.every(([amount]) => amount === 0)).toBe(true)
})

it('DXF 矢量路径直接提取坐标，视觉上游不调用', async () => {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  const dxf = readFileSync(
    new URL('../../../public/cad-data/samples/demo-plan.dxf', import.meta.url),
    'utf8',
  ).replace(
    /0\nENDSEC\n0\nEOF/,
    '0\nINSERT\n8\nA-ELEC\n2\nSW-2\n10\n3000\n20\n4000\n0\nENDSEC\n0\nEOF',
  )
  const form = new FormData()
  form.append('file', new File([dxf], 'demo-plan.dxf'))
  const result = await prepareFloorPlanUpload(
    new Request('http://localhost/ai/upload', { method: 'POST', body: form }),
    'member',
  )
  expect(result.error).toBeUndefined()
  expect(result.upload).toMatchObject({ imageKind: 'floor-plan', visionStatus: 'skipped' })
  expect(result.upload?.detectedPoints).toEqual([
    expect.objectContaining({ type: 'switch-2', x: 0.278, y: 0.5 }),
  ])
  expect(result.upload?.detectedAreas).toEqual(
    expect.arrayContaining([expect.objectContaining({ name: '客厅' })]),
  )
  expect(fetch).not.toHaveBeenCalled()
})

it('上传 HEIC 原图时明确提示转存 JPG/PNG，且客户端取消上传时不落库孤儿媒体', async () => {
  const heicForm = new FormData()
  heicForm.append(
    'file',
    new File([new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112])], 'IMG_01.HEIC', {
      type: 'image/heic',
    }),
  )
  const heicResult = await prepareFloorPlanUpload(
    new Request('http://localhost/ai/upload', { method: 'POST', body: heicForm }),
    'member',
  )
  expect(heicResult.error?.status).toBe(400)
  expect(await heicResult.error?.json()).toMatchObject({
    error: expect.stringContaining('HEIC'),
  })

  const abortCtrl = new AbortController()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      abortCtrl.abort()
      await new Promise((_r, reject) => {
        if (init?.signal?.aborted) reject(new DOMException('Aborted', 'AbortError'))
        init?.signal?.addEventListener('abort', () =>
          reject(new DOMException('Aborted', 'AbortError')),
        )
      })
      return new Response(null, { status: 200 })
    }),
  )
  const png = await sharp({
    create: { width: 120, height: 120, channels: 3, background: '#ffffff' },
  })
    .png()
    .toBuffer()
  const form = new FormData()
  form.append('file', new File([new Uint8Array(png)], 'cancel.png', { type: 'image/png' }))
  const aborted = await prepareFloorPlanUpload(
    new Request('http://localhost/ai/upload', {
      method: 'POST',
      body: form,
      signal: abortCtrl.signal,
    }),
    'member',
  )
  expect(aborted.error?.status).toBe(499)
  expect(mocks.create).not.toHaveBeenCalled()
})
