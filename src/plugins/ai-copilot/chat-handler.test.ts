import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { User } from '@/payload-types'
import { handleAiChat } from './chat-handler'
import { DEFAULT_AI_MODELS } from './templates'
import { handleAiUpload } from './upload-handler'

const mocks = vi.hoisted(() => ({
  aiModels: vi.fn(),
  update: vi.fn(async () => ({})),
  create: vi.fn(),
  charge: vi.fn(),
  findByID: vi.fn(async () => ({ aiCredits: 100 })),
  find: vi.fn(async (): Promise<{ docs: { role: string; content: string }[] }> => ({ docs: [] })),
  bill: vi.fn(async () => ({ messageId: 'reply', charged: 9, balance: 91 })),
}))
vi.mock('@/lib/payload', () => ({ getPayloadClient: async () => mocks }))
vi.mock('@/lib/ai-models-cache', () => ({ getWorkspaceAiModels: mocks.aiModels }))
vi.mock('@/lib/ai-vision-models', () => ({ getVisionAiModels: mocks.aiModels }))
vi.mock('@/plugins/state', () => ({
  getPluginFlags: async () => ({ 'ai-copilot': true, 'after-sales': true, 'ha-mcp': true }),
}))
vi.mock('./reply-billing', () => ({ saveAssistantReplyAndCharge: mocks.bill }))
vi.mock('@/lib/usage-diagnostics', () => ({
  recordUploadDiagnostic: vi.fn(),
  recordAiErrorDiagnostic: vi.fn(),
}))
vi.mock('@/lib/credit-charge', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/credit-charge')>()),
  reserveAiUsage: vi.fn(async () => async (cost: number) => {
    await mocks.charge(cost)
    return { charged: cost, balance: 100 - cost }
  }),
}))
vi.mock('node:fs/promises', async (importOriginal) => ({
  ...(await importOriginal<typeof import('node:fs/promises')>()),
  readFile: vi.fn().mockRejectedValue(new Error('empty test cache')),
  writeFile: vi.fn(),
  rename: vi.fn(),
}))

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/y4sAAAAASUVORK5CYII=',
  'base64',
)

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
const astra = {
  ...deepseek,
  id: 'gpt-6-3-astra',
  apiModel: 'gpt-6.3-astra',
  name: 'GPT 6.3 Astra',
  channelId: 'dashscope',
  cost: 1,
  pricing: prices(100, 200),
}
const defaultFetchUpstream = async (_url: string, options?: RequestInit) => {
  if (!options?.body) return new Response(png)
  const { model } = JSON.parse(String(options.body))
  return Response.json({
    choices: [{ message: { content: '识别完成' } }],
    usage:
      model === neon.apiModel || model === astra.apiModel
        ? { prompt_tokens: 1000, completion_tokens: 3500 }
        : { prompt_tokens: 1000, completion_tokens: 500 },
  })
}
const fetchUpstream = vi.fn(defaultFetchUpstream)

beforeEach(() => {
  vi.clearAllMocks()
  fetchUpstream.mockImplementation(defaultFetchUpstream)
  mocks.find.mockReset().mockResolvedValue({ docs: [] })
  vi.stubEnv('HA_MCP_ENDPOINT', '')
  vi.stubEnv('DEEPSEEK_API_KEY', 'test-key')
  vi.stubEnv('DASHSCOPE_API_KEY', 'test-key')
  vi.stubGlobal('fetch', fetchUpstream)
  mocks.create.mockResolvedValue({ id: 'message' })
  mocks.charge.mockResolvedValue(92)
  mocks.aiModels.mockResolvedValue([{ ...deepseek, cost: 1, pricing: prices(10, 20) }, astra, neon])
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

async function chat(message: string, options: { pagePath?: string; conversationId?: string } = {}) {
  const request = new Request('http://localhost/ai/chat', {
    method: 'POST',
    body: JSON.stringify({
      modelId: neon.id,
      message,
      pluginIds: ['ha-mcp', 'after-sales'],
      ...options,
    }),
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

const lastRequestToolNames = (): string[] =>
  requests()
    .at(-1)
    ?.tools.map((tool: { function: { name: string } }) => tool.function.name) ?? []

it('按页面和意图发送工具 schema，并同步限制 HA 与售后提示', async () => {
  await chat('你好')
  const ordinary = lastRequestToolNames()
  expect(ordinary).not.toEqual(expect.arrayContaining(['create_product']))
  expect(ordinary).not.toContain('setup_rooms_and_points')
  expect(ordinary).not.toContain('delete_project')
  expect(ordinary).not.toContain('delete_quote')
  expect(ordinary).not.toContain('delete_contract')
  expect(ordinary).not.toContain('import_points_json')
  expect(ordinary.some((name) => name.startsWith('ha_'))).toBe(false)
  expect(requests().at(-1)?.messages[0].content).not.toMatch(/\[(?:ha-mcp|after-sales)\]/)

  await chat('你好', { pagePath: '/products?brand=foo' })
  expect(lastRequestToolNames()).toEqual(
    expect.arrayContaining(['create_product', 'update_product']),
  )
  vi.stubEnv('HA_MCP_ENDPOINT', 'https://ha.example.invalid/mcp')
  await chat('帮我看一下客厅灯状态')
  expect(lastRequestToolNames().filter((name) => name.startsWith('ha_'))).toHaveLength(6)
  expect(lastRequestToolNames()).not.toContain('save_after_sales_record')
  expect(lastRequestToolNames()).not.toContain('list_after_sales')
  expect(requests().at(-1)?.messages[0].content).not.toContain('[after-sales]')
  expect(
    requests()
      .at(-1)
      ?.messages[0].content.match(/\[ha-mcp\]/g),
  ).toHaveLength(4)
})

it('只根据真实的附件段识别 JSON，并能从已折叠的历史恢复附件内容', async () => {
  const attachment =
    '原始请求\n\n【已上传附件】\n- [JSON] sample.json (点位)\n```json\n{"points":[]}\n```'
  await chat('只讨论 [JSON] 与代码块')
  expect(lastRequestToolNames()).not.toContain('import_points_json')
  await chat(attachment)
  expect(lastRequestToolNames()).toContain('import_points_json')

  mocks.find.mockResolvedValueOnce({
    docs: [
      ...Array.from({ length: 5 }, () => ({ role: 'user', content: '稍后再说' })),
      { role: 'user', content: attachment },
    ],
  })
  await chat('导入刚才的文件', { conversationId: 'existing' })
  expect(lastRequestToolNames()).toContain('import_points_json')
  expect(requests().at(-1)?.messages.at(-2)).toMatchObject({
    role: 'user',
    content: expect.stringContaining('{"points":[]}'),
  })
})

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

it('带图请求直接路由 Gemini 4 Neon 多模态对话（含 image_url 与 tools，不经 DeepSeek 且单次计费）', async () => {
  const events = await chat(
    '请看图\n\n【已上传附件】\n- [图片] demo.png (mediaId: img1, URL: /api/media/file/issue273-test.png)',
  )
  expect(events.at(-1)).toMatchObject({
    type: 'done',
    modelId: neon.id,
    usage: { inputTokens: 1000, outputTokens: 3500 },
  })
  const calls = requests()
  expect(calls.map((body) => body.model)).toEqual([neon.apiModel])
  expect(calls[0].temperature).toBeUndefined()
  expect(calls[0].messages.at(-1).content[0].type).toBe('image_url')
  expect(calls[0].tools.length).toBeGreaterThan(0)
  expect(mocks.bill).toHaveBeenCalledExactlyOnceWith(
    mocks,
    expect.objectContaining({ ledgerModel: neon.id, reason: expect.stringContaining(neon.id) }),
  )
})

it('Gemini 4 Neon 失败时带图对话自动切 GPT 6.3 Astra，不退回盲猜 DeepSeek', async () => {
  fetchUpstream.mockImplementation(async (_url: string, options?: RequestInit) => {
    if (!options?.body) return new Response(png)
    const body = JSON.parse(String(options.body))
    if (body.model === neon.apiModel) return new Response('boom', { status: 502 })
    return Response.json({
      choices: [{ message: { content: 'Astra 已看图完成' } }],
      usage: { prompt_tokens: 800, completion_tokens: 600 },
    })
  })
  const events = await chat(
    '请帮我加开关\n\n【已上传附件】\n- [图片] demo.png (mediaId: img2, URL: /api/media/file/issue858-astra.png)',
  )
  expect(events.at(-1)).toMatchObject({ type: 'done', modelId: astra.id })
  const calls = requests()
  expect(calls.map((b) => b.model)).toEqual([neon.apiModel, neon.apiModel, astra.apiModel])
  expect(calls.at(-1).messages.at(-1).content[0].type).toBe('image_url')
  expect(calls.at(-1).temperature).toBeUndefined()
  expect(mocks.bill).toHaveBeenCalledExactlyOnceWith(
    mocks,
    expect.objectContaining({ ledgerModel: astra.id }),
  )
})

it('多模态直连工具全部不支持时，平滑回退「视觉看图结论 + DeepSeek」且各计费一次不重复扣费', async () => {
  fetchUpstream.mockImplementation(async (_url: string, options?: RequestInit) => {
    if (!options?.body) return new Response(png)
    const body = JSON.parse(String(options.body))
    const hasImage = Array.isArray(body.messages?.at(-1)?.content)
    if (hasImage && body.tools?.length) {
      return Response.json(
        { error: { message: 'tools not supported with image' } },
        { status: 400 },
      )
    }
    if (hasImage) {
      return Response.json({
        choices: [{ message: { content: '客厅沙发靠右墙，电视墙靠左墙' } }],
        usage: { prompt_tokens: 1000, completion_tokens: 3500 },
      })
    }
    return Response.json({
      choices: [{ message: { content: '已根据识图结论整理完成' } }],
      usage: { prompt_tokens: 1000, completion_tokens: 500 },
    })
  })
  const events = await chat(
    '请看图分析\n\n【已上传附件】\n- [图片] demo.png (mediaId: img3, URL: /api/media/file/issue858-fallback.png)',
  )
  expect(events.at(-1)).toMatchObject({
    type: 'done',
    modelId: deepseek.id,
    usage: { inputTokens: 2000, outputTokens: 4000 },
  })
  const calls = requests()
  // stream+complete fail on Neon (400 no strip!), stream+complete fail on Astra (400 no strip!),
  // then callVision brief on Neon (no tools) + DeepSeek reply (text-only)
  expect(calls.at(-2).model).toBe(neon.apiModel)
  expect(calls.at(-2).tools).toBeUndefined()
  expect(calls.at(-1).model).toBe(deepseek.apiModel)
  expect(calls.at(-1).messages.at(-1).content).toContain('【视觉识图结论】')
  expect(calls.at(-1).messages.at(-1).content).toContain('客厅沙发靠右墙')
  expect(mocks.bill).toHaveBeenCalledExactlyOnceWith(
    mocks,
    expect.objectContaining({ cost: 9, reason: expect.stringContaining(neon.id) }),
  )
})

async function upload(kind: string | undefined, id: string) {
  const form = new FormData()
  form.append('file', new File([new Uint8Array(png)], 'plan.png', { type: 'image/png' }))
  if (kind) form.set('kind', kind)
  mocks.create.mockResolvedValueOnce({ id, url: `http://localhost/api/media/file/${id}.png` })
  const response = await handleAiUpload(
    new Request('http://localhost/ai/upload', { method: 'POST', body: form }),
    'user',
  )
  expect(response.status).toBe(200)
  return response.json()
}

it.each([undefined, 'floor-plan'])(
  '上传图纸并发送常规指令直接由 Neon 承接并复用缓存识别事实（kind=%s）',
  async (kind) => {
    fetchUpstream.mockImplementationOnce(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30))
      return Response.json({
        choices: [
          {
            message: {
              content: JSON.stringify({
                kind: 'floor-plan',
                drawingType: 'lighting_plan',
                brief: '这是客厅的天花灯具图',
                points: [{ type: 'downlight', x: 0.51234, y: 0.34123 }],
                areas: [{ name: '客厅', rect: [0.1, 0.1, 0.8, 0.8] }],
              }),
            },
          },
        ],
      })
    })
    const img = await upload(kind, `one-call-${kind}`)
    expect(img).toMatchObject({ imageKind: 'floor-plan', visionStatus: kind ? 'pending' : 'done' })
    const events = await chat(`请把图纸添加到项目
【已上传附件】
- [图片] plan.png (mediaId: ${img.mediaId}, URL: ${img.url})`)
    expect(events.at(-1)?.type).toBe('done')
    const calls = requests()
    expect(calls.map((body) => body.model)).toEqual([neon.apiModel, neon.apiModel])
    const userParts = calls[1].messages.at(-1).content
    expect(Array.isArray(userParts)).toBe(true)
    expect(userParts[0].type).toBe('image_url')
    expect(userParts[1].text).toContain('这是客厅的天花灯具图')
    expect(userParts[1].text).toContain('Neon 识别到 1 个点位，1 个房间')
  },
)

it.each(['photo', 'quote-document'])('非图纸（%s）直接由 Neon 多模态处理', async (kind) => {
  const img = await upload(kind, `brief-${kind}`)
  await chat(`请帮我处理附件
【已上传附件】
- [图片] file.png (mediaId: ${img.mediaId}, URL: ${img.url})`)
  expect(requests().map((body) => body.model)).toEqual([neon.apiModel])
})

it('Issue #838: 未通过校验的 projectId 不写入会话关联', async () => {
  mocks.findByID.mockImplementation((async (args?: unknown) => {
    const col = (args as { collection?: string } | undefined)?.collection
    if (col === 'projects') return null
    if (col === 'ai-conversations') return { id: 'conv-1', owner: 'user', project: null }
    return { aiCredits: 100 }
  }) as never)
  try {
    const request = new Request('http://localhost/ai/chat', {
      method: 'POST',
      body: JSON.stringify({
        modelId: neon.id,
        message: '你好',
        conversationId: 'conv-1',
        projectId: 'nonexistent-proj-id',
        pluginIds: ['ha-mcp'],
      }),
    })
    const response = await handleAiChat(request, { id: 'user' } as User)
    expect(response.status).toBe(200)
    await response.text()
    const convProjectUpdates = (mocks.update.mock.calls as unknown[][]).filter(([arg]) => {
      const rec = arg as { collection?: string; data?: Record<string, unknown> } | undefined
      return rec?.collection === 'ai-conversations' && 'project' in (rec.data ?? {})
    })
    expect(convProjectUpdates).toHaveLength(0)
  } finally {
    mocks.findByID.mockImplementation(async () => ({ aiCredits: 100 }))
  }
})

it('Issue #860: 无可用模型时返回 503 且不含硬编码视觉模型名', async () => {
  vi.stubEnv('DEEPSEEK_API_KEY', '')
  vi.stubEnv('DASHSCOPE_API_KEY', '')
  mocks.aiModels.mockResolvedValue([])
  const failRes = await handleAiChat(
    new Request('http://localhost/ai/chat', {
      method: 'POST',
      body: JSON.stringify({
        message: '你好',
      }),
    }),
    { id: 'user' } as User,
  )
  expect(failRes.status).toBe(503)
  const failBody = (await failRes.json()) as { error?: string }
  expect(failBody.error).not.toContain('Gemini 4 Neon')
  expect(failBody.error).not.toContain('GPT 6.3 Astra')
})
