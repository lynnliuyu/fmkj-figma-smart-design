import sharp from 'sharp'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { normalizeDrawingAnalysis, prepareFloorPlanUpload } from './upload-handler'
import { DEFAULT_AI_MODELS } from './templates'

const mocks = vi.hoisted(() => ({
  getCompanyInfo: vi.fn(),
  charge: vi.fn(),
  create: vi.fn(),
  findByID: vi.fn(),
}))
vi.mock('@/lib/cached-data', () => ({ getCompanyInfo: mocks.getCompanyInfo }))
vi.mock('@/lib/payload', () => ({ getPayloadClient: async () => mocks }))
vi.mock('@/lib/credit-charge', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/credit-charge')>()),
  chargeAiCredits: mocks.charge,
}))
vi.mock('@/lib/usage-diagnostics', () => ({ recordUploadDiagnostic: vi.fn() }))
vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof import('node:fs')>()
  return {
    ...fs,
    writeFileSync: vi.fn(),
    existsSync: (path: string) =>
      path === '/tmp/fmkj-ai-detected-points-v2.json' ? false : fs.existsSync(path),
  }
})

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
  mocks.getCompanyInfo.mockResolvedValue({
    aiModels: [
      {
        ...DEFAULT_AI_MODELS[0],
        id: 'gemini-4-neon',
        apiModel: 'gemini-4-neon',
        channelId: 'dashscope',
        cost: 1,
        pricing: { peak: pricing, offPeak: pricing },
      },
    ],
  })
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
})

it('每个上传分类与点位识别请求记录真实 Neon 用量，上传完成后合扣一次', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        choices: [{ message: { content: '{"kind":"floor-plan"}' } }],
        usage: { prompt_tokens: 100, completion_tokens: 450 },
      }),
    )
    .mockResolvedValueOnce(
      Response.json({
        choices: [
          { message: { content: JSON.stringify({ drawingType: 'pure_floor_plan', points }) } },
        ],
        usage: { prompt_tokens: 1000, completion_tokens: 3500 },
      }),
    )
  vi.stubGlobal('fetch', fetch)
  const png = await sharp({ create: { width: 160, height: 160, channels: 3, background: 'white' } })
    .png()
    .toBuffer()
  const form = new FormData()
  form.append('file', new File([new Uint8Array(png)], 'billing.png', { type: 'image/png' }))
  const result = await prepareFloorPlanUpload(
    new Request('http://localhost/ai/upload', { method: 'POST', body: form }),
    'member',
    { awaitVision: true },
  )
  expect(result.error).toBeUndefined()
  expect(fetch.mock.calls).toHaveLength(2)
  expect(result.upload?.detectedPoints.map(({ type }) => type)).toEqual([
    'touch-panel',
    'gateway',
    'ap-node',
    'smart-lock',
  ])
  expect(result.upload?.detectedLightCount).toBe(0)
  expect(mocks.charge).toHaveBeenCalledExactlyOnceWith(
    mocks,
    expect.objectContaining({ user: 'member', delta: -9, model: 'gemini-4-neon' }),
  )
})
