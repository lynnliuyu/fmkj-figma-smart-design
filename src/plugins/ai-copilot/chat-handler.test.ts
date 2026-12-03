import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { User } from '@/payload-types'
import { handleAiChat } from './chat-handler'
import { DEFAULT_AI_MODELS } from './templates'

const mocks = vi.hoisted(() => ({
  company: vi.fn(),
  update: vi.fn(async () => ({})),
  create: vi.fn(async () => ({ id: 'message' })),
  findByID: vi.fn(async () => ({ aiCredits: 100 })),
  bill: vi.fn(async () => ({ messageId: 'reply', charged: 9, balance: 91 })),
}))
vi.mock('@/lib/payload', () => ({ getPayloadClient: async () => mocks }))
vi.mock('@/lib/cached-data', () => ({ getCompanyInfo: mocks.company }))
vi.mock('@/plugins/state', () => ({ getPluginFlags: async () => ({ 'ai-copilot': true }) }))
vi.mock('./reply-billing', () => ({ saveAssistantReplyAndCharge: mocks.bill }))

const deepseek = DEFAULT_AI_MODELS[0]
const prices = (input: number, output: number) => ({
  peak: { input, output, cachedInput: 0 },
  offPeak: { input, output, cachedInput: 0 },
})
const neon = {
  ...deepseek,
  id: 'gemini-4-neon',
  apiModel: 'gemini-4-neon',
  name: 'Neon',
  channelId: 'dashscope',
  cost: 1,
  pricing: prices(100, 200),
}
const fetchUpstream = vi.fn(async (_url: string, options?: RequestInit) => {
  if (!options?.body) {
    return new Response(
      Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/y4sAAAAASUVORK5CYII=',
        'base64',
      ),
    )
  }
  const { model } = JSON.parse(String(options.body))
  return Response.json({
    choices: [{ message: { content: '识别完成' } }],
    usage:
      model === neon.id
        ? { prompt_tokens: 1000, completion_tokens: 3500 }
        : { prompt_tokens: 1000, completion_tokens: 500 },
  })
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubEnv('DEEPSEEK_API_KEY', 'test-key')
  vi.stubEnv('DASHSCOPE_API_KEY', 'test-key')
  vi.stubGlobal('fetch', fetchUpstream)
  mocks.company.mockResolvedValue({
    aiModels: [{ ...deepseek, cost: 1, pricing: prices(10, 20) }, neon],
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

async function chat(message: string) {
  const request = new Request('http://localhost/ai/chat', {
    method: 'POST',
    body: JSON.stringify({ modelId: neon.id, message }),
  })
  const response = await handleAiChat(request, { id: 'user' } as User)
  return (await response.text())
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
}

function requests() {
  return fetchUpstream.mock.calls.flatMap(([, options]) =>
    options?.body ? [JSON.parse(String(options.body))] : [],
  )
}

it.each([
  '你好',
  '查产品并智能选型',
  '生成报价和合同',
  '售后登记',
  '识图 图片 [图片] mediaId: abc',
])('文字请求即使指定 Neon 也只调用 DeepSeek（%s）', async (text) => {
  const events = await chat(text)
  expect(events.at(-1)?.type).toBe('done')
  expect(requests().map((body) => body.model)).toEqual([deepseek.apiModel])
  expect(mocks.bill).toHaveBeenCalledExactlyOnceWith(
    mocks,
    expect.objectContaining({ cost: 1, ledgerModel: deepseek.id }),
  )
})

it('实际图片只送入一次 Neon，DeepSeek 负责答复，两种模型的用量各自折价并合扣', async () => {
  const events = await chat(
    '请看图\n\n【已上传附件】\n- [图片] demo.png (mediaId: img1, URL: /api/media/file/issue273-test.png)',
  )
  expect(events.at(-1)).toMatchObject({
    type: 'done',
    usage: { inputTokens: 2000, outputTokens: 4000 },
  })
  const calls = requests()
  expect(calls.map((body) => body.model)).toEqual([neon.id, deepseek.apiModel])
  expect(calls[0].messages.at(-1).content[0].type).toBe('image_url')
  expect(calls[1].messages.at(-1).content).toContain('【视觉识图结论】')
  expect(mocks.bill).toHaveBeenCalledExactlyOnceWith(
    mocks,
    expect.objectContaining({ cost: 9, reason: expect.stringContaining(neon.id) }),
  )
})
