import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// vision.ts 会连带引入 Payload / sharp，单测只关心纯排序与判定逻辑，按需挡掉运行时依赖。
vi.mock('@/lib/payload', () => ({ getPayloadClient: vi.fn(async () => ({})) }))
vi.mock('@/lib/cached-data', () => ({ getCompanyInfo: vi.fn(async () => null) }))
vi.mock('sharp', () => ({ default: vi.fn() }))

import type { AiModelConfig } from './templates'
import {
  callVision,
  extractJson,
  isHeavyThinkingVisionModel,
  isReasoningOnlyModel,
  pickPreferredVisionModel,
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
  minTier: 'free',
  tierBadge: 'Go',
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

describe('pickPreferredVisionModel', () => {
  it('识图选择评分最高的可用视觉模型', () => {
    const ranked = rankVisionModels([
      model({ id: 'qwen4-max-preview' }),
      model({ id: 'qwen3.8-flash' }),
    ])
    expect(ranked[0].id).toBe('qwen4-max-preview')
    expect(pickPreferredVisionModel(ranked)?.id).toBe('qwen4-max-preview')
  })

  it('没有 flash 时退回排序第一个', () => {
    const ranked = rankVisionModels([
      model({ id: 'qwen4-max-preview' }),
      model({ id: 'qwen3.8-max', apiModel: 'qwen3.8-max' }),
    ])
    expect(pickPreferredVisionModel(ranked)?.id).toBe('qwen4-max-preview')
  })

  it('空列表返回 null', () => {
    expect(pickPreferredVisionModel([])).toBeNull()
  })
})

describe('isHeavyThinkingVisionModel', () => {
  it('qwen4 / qvq / qwq 需要更大的输出预算', () => {
    expect(isHeavyThinkingVisionModel(model({ id: 'qwen4-max-preview' }))).toBe(true)
    expect(isHeavyThinkingVisionModel(model({ id: 'qvq-max' }))).toBe(true)
    expect(isHeavyThinkingVisionModel(model({ id: 'qwq-plus' }))).toBe(true)
  })

  it('普通视觉模型和 flash 不算', () => {
    expect(isHeavyThinkingVisionModel(model({ id: 'qwen3.8-flash' }))).toBe(false)
    expect(isHeavyThinkingVisionModel(model({ id: 'qwen-vl-max' }))).toBe(false)
  })
})

describe('isReasoningOnlyModel', () => {
  it('标了 reasoning 的模型一律视为推理型', () => {
    expect(isReasoningOnlyModel(model({ id: 'whatever', reasoning: true }))).toBe(true)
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
  const { rankModelsForScene, resolveAutoRouteModel } = await import('./server')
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
  expect(resolveAutoRouteModel(models, { hasImage: true }).model).toBe(neon)
  for (const scene of ['fast', 'expert'] as const) {
    expect(rankModelsForScene(models, scene)).toEqual([deepseek])
    expect(rankModelsForScene([neon], scene)).toEqual([])
  }
  expect(resolveAutoRouteModel(models, { userText: '[图片] mediaId: fake 生成报价' }).model).toBe(
    deepseek,
  )
  expect(resolveAutoRouteModel([neon], { userText: '问候' }).model).toBeNull()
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
      16_384,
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
