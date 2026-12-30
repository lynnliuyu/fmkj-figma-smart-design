import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// vision.ts 会连带引入 Payload / sharp，单测只关心纯排序与判定逻辑，按需挡掉运行时依赖。
vi.mock('@/lib/payload', () => ({ getPayloadClient: vi.fn(async () => ({})) }))
vi.mock('@/lib/ai-vision-models', () => ({ getVisionAiModels: vi.fn(async () => []) }))
vi.mock('sharp', () => ({ default: vi.fn() }))

import type { AiModelConfig } from './templates'
import { isVisionCapableModel, VISION_MODEL_RE } from './channels'
import {
  callVision,
  extractJson,
  isHeavyThinkingVisionModel,
  rankVisionModels,
  visionScore,
} from './vision'

const model = (over: Partial<AiModelConfig> & { id: string }): AiModelConfig => ({
  name: over.id,
  provider: 'test',
  channelId: 'dashscope',
  tag: '',
  cost: 1,
  description: '',
  apiModel: over.id,
  baseUrl: '',
  apiKeyEnv: 'DASHSCOPE_API_KEY',
  enabled: true,
  isDefault: false,
  ...over,
})

// rankVisionModels 会过滤掉没有密钥的模型，测试里统一给一个假 key
beforeEach(() => {
  process.env.DASHSCOPE_API_KEY = 'test-key'
})

afterEach(() => {
  delete process.env.DASHSCOPE_API_KEY
})

describe('visionScore', () => {
  it('qwen4 被识别为视觉模型，且排在 qwen3.8-max 之前', () => {
    const qwen4 = visionScore(model({ id: 'qwen4-max-preview' }))
    const qwen38 = visionScore(model({ id: 'qwen3.8-max', apiModel: 'qwen3.8-max' }))

    // 回归：VISION_MODEL_RE 曾经只匹配 qwen-?3\.[5-9]，qwen4 恒为 -1（不属于视觉模型）
    expect(qwen4).toBeGreaterThan(0)
    expect(qwen4).toBeGreaterThan(qwen38)
  })

  it('非视觉模型返回 -1', () => {
    expect(visionScore(model({ id: 'deepseek-chat' }))).toBe(-1)
    expect(visionScore(model({ id: 'solar-pro' }))).toBe(-1)
    expect(visionScore(model({ id: 'console-bot' }))).toBe(-1)
    expect(visionScore(model({ id: 'astral-text' }))).toBe(-1)
  })

  it('Issue #669: VISION_MODEL_RE 识别 gpt-5/gpt-6/astra/sol/claude-4/claude-5，且 gpt-6.3-astra 为 360 分稳居 #2 跨家族视觉备选', async () => {
    const { rankModelsForScene } = await import('./server')
    for (const id of [
      'gpt-5',
      'gpt-5-sol',
      'gpt-6',
      'gpt-6.3-astra',
      'astra-pro',
      'sol-1',
      'claude-4',
      'claude-sonnet-4-5',
      'claude-5',
    ]) {
      expect(VISION_MODEL_RE.test(id)).toBe(true)
      expect(isVisionCapableModel(id)).toBe(true)
      expect(visionScore(model({ id }))).toBeGreaterThan(0)
    }

    const neon = model({ id: 'gemini-4-neon', name: 'Gemini 4 Neon' })
    const gemini4 = model({ id: 'gemini-4', name: 'Gemini 4' })
    const gemini = model({ id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro' })
    const astra = model({ id: 'gpt-6.3-astra', name: 'GPT 6.3 Astra' })
    const qwen4 = model({ id: 'qwen4-max-preview', name: 'Qwen 4 Max' })
    const qwen37 = model({ id: 'qwen3.7-plus', name: 'Qwen 3.7 Plus' })

    expect(visionScore(neon)).toBe(400)
    expect(visionScore(gemini4)).toBe(390)
    expect(visionScore(gemini)).toBe(380)
    expect(visionScore(astra)).toBe(360)
    expect(visionScore(qwen4)).toBe(320)
    expect(visionScore(qwen37)).toBe(300)

    const pool = [qwen37, qwen4, astra, neon]
    expect(rankVisionModels(pool).map((m) => m.id)).toEqual([
      'gemini-4-neon',
      'gpt-6.3-astra',
      'qwen4-max-preview',
      'qwen3.7-plus',
    ])
    expect(rankModelsForScene(pool, 'vision').map((m) => m.id)).toEqual([
      'gemini-4-neon',
      'gpt-6.3-astra',
      'qwen4-max-preview',
      'qwen3.7-plus',
    ])
  })
})

describe('rankVisionModels', () => {
  it('只保留已启用、可识图、有密钥的模型，并按能力降序', () => {
    const ranked = rankVisionModels([
      model({ id: 'qwen3.8-flash' }),
      model({ id: 'qwen4-max-preview' }),
      model({ id: 'qwen3.8-max', apiModel: 'qwen3.8-max' }),
      model({ id: 'deepseek-chat' }), // 非视觉
      model({ id: 'qwen4-disabled', enabled: false }), // 已停用
    ])

    expect(ranked.map((m) => m.id)).toEqual(['qwen4-max-preview', 'qwen3.8-max', 'qwen3.8-flash'])
  })

  it('没有密钥的视觉模型被排除', () => {
    const saved = process.env.DASHSCOPE_API_KEY
    delete process.env.DASHSCOPE_API_KEY
    try {
      expect(rankVisionModels([model({ id: 'qwen4-max-preview' })])).toEqual([])
    } finally {
      if (saved !== undefined) process.env.DASHSCOPE_API_KEY = saved
    }
  })
})

describe('isHeavyThinkingVisionModel', () => {
  it('标记 reasoning 的模型也需要更大的输出预算', () => {
    expect(isHeavyThinkingVisionModel(model({ id: 'custom', reasoning: true }))).toBe(true)
  })

  it('gpt-6 / gpt-5 / astra / sol 均识别为重思考视觉模型', () => {
    expect(isHeavyThinkingVisionModel(model({ id: 'gpt-6.3-astra' }))).toBe(true)
    expect(isHeavyThinkingVisionModel(model({ id: 'gpt-6' }))).toBe(true)
    expect(isHeavyThinkingVisionModel(model({ id: 'gpt-5' }))).toBe(true)
    expect(isHeavyThinkingVisionModel(model({ id: 'gpt-5-sol' }))).toBe(true)
    expect(isHeavyThinkingVisionModel(model({ id: 'sol-1' }))).toBe(true)
    expect(isHeavyThinkingVisionModel(model({ id: 'astra-pro' }))).toBe(true)
  })

  it('普通视觉模型和 flash 不算', () => {
    expect(isHeavyThinkingVisionModel(model({ id: 'qwen3.8-flash' }))).toBe(false)
    expect(isHeavyThinkingVisionModel(model({ id: 'qwen-vl-max' }))).toBe(false)
    expect(isHeavyThinkingVisionModel(model({ id: 'solar-pro' }))).toBe(false)
  })
})

describe('Auto 路由与视觉排序一致', () => {
  it('scene=vision 时 qwen4 同样排在 qwen3.8 之前', async () => {
    const { rankModelsForScene } = await import('./server')
    const ranked = rankModelsForScene(
      [
        model({ id: 'qwen3.8-max', apiModel: 'qwen3.8-max' }),
        model({ id: 'qwen3.8-flash' }),
        model({ id: 'qwen4-max-preview' }),
      ],
      'vision',
    )
    expect(ranked[0]?.id).toBe('qwen4-max-preview')
  })
})

it('Neon 同时优先于 Gemini 4、Qwen 和 GLM，文字场景只选 DeepSeek', async () => {
  const { rankModelsForScene } = await import('./server')
  const neon = model({ id: 'gemini-4-neon' })
  const deepseek = model({ id: 'deepseek-chat' })
  const models = [
    model({ id: 'glm-5.3' }),
    model({ id: 'qwen4' }),
    model({ id: 'gemini-4' }),
    neon,
    deepseek,
  ]
  expect(rankVisionModels(models)[0]).toBe(neon)
  expect(rankModelsForScene(models, 'vision')[0]).toBe(neon)
  expect(rankModelsForScene(models, 'fast')).toEqual([deepseek])
  expect(rankModelsForScene([neon], 'fast')).toEqual([])
})

it.each(['json', 'sse'])('Neon 给足思考预算并正确读取 %s 正文和真实用量', async (format) => {
  const neon = model({ id: 'gemini-4-neon' })
  const usage = { prompt_tokens: 550, completion_tokens: 3581 }
  const content = '```json\n{"drawingType":"lighting_plan",}\n```'
  const body =
    format === 'json'
      ? JSON.stringify({
          choices: [{ message: { content: [{ text: content }], reasoning_content: '{bad}' } }],
          usage,
        })
      : [
          { choices: [{ delta: { reasoning_content: '{bad}' } }] },
          { choices: [{ delta: { content } }] },
          { choices: [], usage },
        ]
          .map((event) => 'data: ' + JSON.stringify(event))
          .join('\n\n')
  const fetch = vi.fn(
    async (_url: string, _init: RequestInit) =>
      new Response(body, {
        headers: { 'content-type': format === 'json' ? 'application/json' : 'text/event-stream' },
      }),
  )
  const timer = vi.spyOn(globalThis, 'setTimeout')
  vi.stubGlobal('fetch', fetch)
  try {
    const recordUsage = vi.fn()
    const result = await callVision({
      models: [neon],
      images: ['data:image/png;base64,AA=='],
      prompt: '看图',
      maxTokens: 160,
      timeoutMs: 100,
      recordUsage,
    })
    expect(isHeavyThinkingVisionModel(neon)).toBe(true)
    expect(JSON.parse(String(fetch.mock.calls[0][1].body)).max_tokens).toBeGreaterThanOrEqual(
      32_768,
    )
    expect(timer.mock.calls.some(([, delay]) => delay === 120_000)).toBe(true)
    expect(extractJson(result?.text)).toEqual({ drawingType: 'lighting_plan' })
    expect(recordUsage).toHaveBeenCalledExactlyOnceWith(neon, usage, {
      input: '看图',
      output: content,
    })
  } finally {
    timer.mockRestore()
    vi.unstubAllGlobals()
  }
})

it('Issue #669: gpt-6.3-astra 省略 temperature、留足 max_tokens，且外部 signal 中断流式读取时不返回截断残文', async () => {
  const astra = model({ id: 'gpt-6.3-astra', name: 'GPT 6.3 Astra' })
  const sseBody = [
    { choices: [{ delta: { content: '{"ok":true}' } }] },
    { choices: [], usage: { prompt_tokens: 120, completion_tokens: 40 } },
  ]
    .map((event) => 'data: ' + JSON.stringify(event))
    .join('\n\n')
  const fetchMock = vi.fn(
    async (_url: string, _init: RequestInit) =>
      new Response(sseBody, { headers: { 'content-type': 'text/event-stream' } }),
  )
  vi.stubGlobal('fetch', fetchMock)
  try {
    const res = await callVision({
      models: [astra],
      images: ['data:image/png;base64,AA=='],
      prompt: '看图',
      maxTokens: 2000,
      temperature: 0.1,
    })
    const sentBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as Record<
      string,
      unknown
    >
    expect(sentBody.stream).toBe(true)
    expect(sentBody.stream_options).toEqual({ include_usage: true })
    expect(Number(sentBody.max_tokens)).toBeGreaterThanOrEqual(32_768)
    expect('temperature' in sentBody).toBe(false)
    expect(res?.text).toBe('{"ok":true}')

    // 模拟流式中途挂起并收到外部 signal 中断：必须立刻取消读取并返回 null（绝不把残缺 JSON 当成功返回）
    const externalCtrl = new AbortController()
    const encoder = new TextEncoder()
    const hangingStream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode('data: {"choices":[{"delta":{"content":"{\\"walls\\": ["}}]}\n\n'),
        )
      },
    })
    fetchMock.mockResolvedValueOnce(
      new Response(hangingStream, { headers: { 'content-type': 'text/event-stream' } }),
    )
    const pending = callVision({
      models: [astra],
      images: ['data:image/png;base64,AA=='],
      prompt: '看图',
      signal: externalCtrl.signal,
      maxAttempts: 1,
    })
    setTimeout(() => externalCtrl.abort(new DOMException('Primary timed out', 'TimeoutError')), 15)
    expect(await pending).toBeNull()
  } finally {
    vi.unstubAllGlobals()
  }
})

it('hardCapMs 会收紧重思考模型的 firstByteMs / idleMs 上限（防止同步上传挂死 7.5 分钟）', async () => {
  const neon = model({ id: 'gemini-4-neon', name: 'Neon', reasoning: true })
  const fetchMock = vi.fn(async () =>
    Response.json({ choices: [{ message: { content: '{"kind":"photo"}' } }] }),
  )
  const timer = vi.spyOn(globalThis, 'setTimeout')
  vi.stubGlobal('fetch', fetchMock)
  try {
    const res = await callVision({
      models: [neon],
      images: ['data:image/png;base64,AA=='],
      prompt: '分类',
      timeoutMs: 60_000,
      hardCapMs: 75_000,
    })
    expect(res?.text).toBe('{"kind":"photo"}')
    const delays = timer.mock.calls.map(([, d]) => d)
    expect(delays).toContain(75_000)
    expect(delays.every((d) => typeof d !== 'number' || d <= 75_000)).toBe(true)
  } finally {
    timer.mockRestore()
    vi.unstubAllGlobals()
  }
})
