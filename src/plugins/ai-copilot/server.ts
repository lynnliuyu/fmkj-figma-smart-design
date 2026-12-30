import type { TokenUsage } from './billing'
import type { loadProjectDocs } from '@/lib/project-docs'
import type { PluginFlags } from '@/plugins/state'

import {
  AiError,
  assertModelDestination,
  getConfiguredEnvStatus,
  resolveModelApiKey,
  resolveModelEndpoint,
} from './model-endpoints'
import {
  activePluginPromptLines,
  availableTools,
  runTool,
  type ActiveProjectUpdate,
  type AiTool,
  type LlmToolCall,
  type ToolContext,
} from './registry'
import {
  AUTO_AI_MODEL,
  DEFAULT_AI_MODELS,
  enabledAiModels,
  visionScore,
  type AiModelConfig,
} from './templates'
import { isHeavyThinkingVisionModel, readSseData } from './vision'

export {
  AiError,
  assertModelDestination,
  availableTools,
  getConfiguredEnvStatus,
  resolveModelApiKey,
  resolveModelEndpoint,
  runTool,
  type ActiveProjectUpdate,
  type AiTool,
  type LlmToolCall,
  type ToolContext,
}

/** 过滤 DeepSeek 偶发在纯文本模式输出的内部 DSML 协议标签 */
export function stripDsml(text: string | null | undefined): string {
  if (!text) return ''
  return text
    .replace(/<[｜|]+DSML[｜|]+[\s\S]*$/g, '')
    .replace(/<\/?[｜|]*DSML[^>]*>/g, '')
    .trim()
}

const CJK_RE = /[\u4e00-\u9fff]/
const ENGLISH_PROSE_RE = /[a-zA-Z]{2,}\s+[a-zA-Z]{2,}/

/**
 * 兜底丢弃调用工具前漏出的纯拉丁英文过渡旁白（如 `"I'll start by creating the project..."`）。
 * 仅在纯英文（无中文字符）且形如英文句子时过滤，避免误伤中文正文、型号或 JSON。
 */
export function stripPreToolEnglishLead(
  text: string | null | undefined,
  opts?: { hasToolCalls?: boolean },
): string {
  const cleaned = stripDsml(text)
  if (!cleaned) return ''
  if (opts?.hasToolCalls && !CJK_RE.test(cleaned) && ENGLISH_PROSE_RE.test(cleaned)) {
    return ''
  }
  return cleaned
}

export const aiConfigured = (models?: AiModelConfig[]) =>
  rankModelsForScene(models, 'fast').length > 0

const findModel = (id: unknown, models: AiModelConfig[] = DEFAULT_AI_MODELS): AiModelConfig => {
  if (id === 'auto') return AUTO_AI_MODEL
  const list = enabledAiModels(models)
  return list.find((m) => m.id === id) ?? list.find((m) => m.id !== 'auto') ?? DEFAULT_AI_MODELS[0]
}

export type LlmContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string } }

export type LlmMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string | LlmContentPart[] }
  | { role: 'assistant'; content: string | null; tool_calls?: LlmToolCall[] }
  | { role: 'tool'; content: string; tool_call_id: string }

export type RouteScene = 'vision' | 'fast'

const routeText = (m: AiModelConfig) => `${m.id} ${m.apiModel} ${m.name}`.toLowerCase()

function sceneScore(m: AiModelConfig, scene: RouteScene): number {
  if (scene === 'vision') return visionScore(m)
  const apiModel = (m.apiModel || m.id).toLowerCase()
  if (/gemini|neon/.test(routeText(m)) || !/deepseek/.test(apiModel)) return -1
  if (/flash/.test(apiModel)) return 100
  if (/deepseek-chat|deepseek-v3/.test(apiModel)) return 95
  if (/reasoner|deepseek-r1/.test(apiModel)) return 70
  return 80
}

/** 按场景为已启用且配置密钥的模型排序。 */
export function rankModelsForScene(
  models: AiModelConfig[] = DEFAULT_AI_MODELS,
  scene: RouteScene,
): AiModelConfig[] {
  return enabledAiModels(models, { includeAuto: false })
    .filter((m) => m.enabled && Boolean(resolveModelApiKey(m)) && sceneScore(m, scene) >= 0)
    .sort((a, b) => sceneScore(b, scene) - sceneScore(a, scene))
}

async function postOnce(
  url: string,
  apiKey: string,
  body: Record<string, unknown>,
  timeoutMs: number,
) {
  let res: Response
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
      redirect: 'error',
    })
  } catch (error) {
    throw new AiError(
      (error as Error)?.name === 'TimeoutError'
        ? 'AI 响应超时，请稍后重试'
        : 'AI 服务暂时无法连接，请稍后重试',
    )
  }
  return res
}

function toModelConfig(modelOrId: AiModelConfig | string): AiModelConfig {
  if (typeof modelOrId === 'string') return findModel(modelOrId)
  return modelOrId
}

async function post(
  modelOrId: AiModelConfig | string,
  body: Record<string, unknown>,
  timeoutMs: number,
  opts: { preserveImages?: boolean } = {},
) {
  const model = toModelConfig(modelOrId)
  const { url, apiKey, envKey } = resolveModelEndpoint(model)
  if (!url || !apiKey) {
    throw new AiError(
      `模型「${model.name}」尚未配置服务端环境变量（${envKey}），请在环境变量 / Secrets 中添加`,
      503,
    )
  }
  await assertModelDestination(model, url)
  const apiModel = model.apiModel || model.id
  const payloadBody: Record<string, unknown> = { ...body, model: apiModel }
  let res = await postOnce(url, apiKey, payloadBody, timeoutMs)
  // 兼容不同网关对 DeepSeek V4.1-Flash-1017 的模型 ID 命名（官方 /models 返回 deepseek-flash）
  if ((res.status === 400 || res.status === 404) && /deepseek.*flash/i.test(apiModel)) {
    for (const alias of [
      'deepseek-flash-1017',
      'deepseek-v4.1-flash-1017',
      'DeepSeek-V4.1-Flash',
      'deepseek-flash',
      'deepseek-chat',
    ]) {
      if (alias === apiModel) continue
      res = await postOnce(url, apiKey, { ...payloadBody, model: alias }, timeoutMs)
      if (res.ok) return res
    }
  }
  // 如果网关中的该模型不支持多模态 image_url 数组结构而返回 400/422，按调用方允许时退回纯文本消息重试一次；
  // 多模态主路由（preserveImages: true）禁止静默剥图，避免视觉模型“盲答”，由调用方切换备用视觉模型或识图摘要降级。
  if (
    !opts.preserveImages &&
    (res.status === 400 || res.status === 422) &&
    Array.isArray(payloadBody.messages)
  ) {
    const hasArrayContent = (payloadBody.messages as LlmMessage[]).some((m) =>
      Array.isArray(m.content),
    )
    if (hasArrayContent) {
      const textOnlyMessages = (payloadBody.messages as LlmMessage[]).map((m) => {
        if (!Array.isArray(m.content)) return m
        const joined = m.content
          .filter((p): p is { type: 'text'; text: string } => p.type === 'text')
          .map((p) => p.text)
          .join('\n')
        return { ...m, content: joined }
      })
      res = await postOnce(url, apiKey, { ...payloadBody, messages: textOnlyMessages }, timeoutMs)
      if (res.ok) return res
    }
  }
  if (!res.ok) {
    const detail = (await res.json().catch(() => null)) as { error?: { message?: string } } | null
    if (res.status === 401)
      throw new AiError(`模型「${model.name}」密钥无效，请检查环境变量 ${envKey}`, 503)
    if (res.status === 402)
      throw new AiError(`模型「${model.name}」对应账户余额不足，请先在对应平台充值`, 503)
    // 403：密钥没有该模型权限、账户受限，或所在网络被服务商拦截（返回体通常不是 JSON）
    if (res.status === 403) {
      console.error('[ai] provider forbidden', model.id, url, detail?.error?.message)
      throw new AiError(
        `模型「${model.name}」的服务拒绝了请求（403）：请检查 ${envKey} 对应账户的权限与状态；在预览环境中可能被网络限制，发布后在正式站点再试`,
        503,
      )
    }
    if (res.status === 429) throw new AiError('请求太频繁，请稍后再试', 429)
    if (res.status === 520)
      throw new AiError(
        '当前预览环境不允许连接外部 AI 服务。请点击 Publish 发布后，在正式站点或自建服务器使用。',
        503,
      )
    console.error('[ai] provider error', model.id, url, res.status, detail?.error?.message)
    throw new AiError(
      detail?.error?.message
        ? `AI 服务出错：${detail.error.message.slice(0, 120)}`
        : 'AI 服务出错，请稍后重试',
    )
  }
  return res
}

/** 不流式的一次调用（用于判断是否需要调用工具）。 */
export async function complete(
  model: AiModelConfig | string,
  messages: LlmMessage[],
  tools?: unknown[],
  opts: { preserveImages?: boolean } = {},
) {
  const cfg = toModelConfig(model)
  const heavy = isHeavyThinkingVisionModel(cfg)
  const res = await post(
    model,
    {
      messages,
      ...(tools?.length ? { tools } : {}),
      ...(heavy ? { max_tokens: 32_768 } : {}),
      ...samplingParams(cfg),
      stream: false,
    },
    90_000,
    opts,
  )
  const json = (await res.json()) as {
    choices?: { message?: { content?: string | null; tool_calls?: LlmToolCall[] } }[]
    usage?: TokenUsage
  }
  const msg: { content?: string | null; tool_calls?: LlmToolCall[]; usage?: TokenUsage } = json
    .choices?.[0]?.message ?? { content: '' }
  if (typeof msg.content === 'string') {
    const hasToolCalls = Array.isArray(msg.tool_calls) && msg.tool_calls.length > 0
    msg.content = stripPreToolEnglishLead(msg.content, { hasToolCalls })
  }
  msg.usage = json.usage
  return msg
}

/** 工具调用场景用较低温度保证稳定；推理模型与重型多模态思考模型不支持温度参数时不传。 */
function samplingParams(model: AiModelConfig): Record<string, unknown> {
  const s = routeText(model)
  if (
    model.reasoning ||
    isHeavyThinkingVisionModel(model) ||
    /reasoner|deepseek-r1|\br1\b|qwq|qvq|thinking/.test(s)
  )
    return {}
  return { temperature: 0.5 }
}

/**
 * DeepSeek 偶发在正文里输出内部 DSML 协议标签：流式输出时先扣住可疑片段，确认不是标签再放行，确认是标签则丢弃本轮剩余输出。
 */
function createDsmlFilter(emit: (text: string) => void) {
  let pending = ''
  let blocked = false
  return {
    push(text: string) {
      if (blocked) return
      pending += text
      const idx = pending.search(/<[｜|]/)
      if (idx === -1) {
        emit(pending)
        pending = ''
        return
      }
      if (/<[｜|]+\s*\/?\s*DSML/i.test(pending.slice(idx)) || /DSML/.test(pending.slice(idx))) {
        if (idx > 0) emit(pending.slice(0, idx))
        pending = ''
        blocked = true
        return
      }
      if (pending.length - idx > 16) {
        emit(pending)
        pending = ''
        return
      }
      if (idx > 0) {
        emit(pending.slice(0, idx))
        pending = pending.slice(idx)
      }
    },
    flush() {
      if (!blocked && pending) emit(pending)
      pending = ''
    },
  }
}

export type StreamTurnResult = {
  content: string
  reasoning: string
  tool_calls: LlmToolCall[]
  usage: TokenUsage | null
}

/**
 * 流式调用（支持工具）：正文与思考过程实时回调，同时按 index 拼接流式返回的 tool_calls。
 * 失败抛出 AiError，由调用方决定改用非流式或切换模型。
 */
export async function streamTurn(
  model: AiModelConfig,
  messages: LlmMessage[],
  opts: {
    tools?: unknown[]
    onDelta?: (text: string) => void
    onReasoning?: (text: string) => void
    signal?: AbortSignal
    preserveImages?: boolean
  } = {},
): Promise<StreamTurnResult> {
  const heavy = isHeavyThinkingVisionModel(model)
  const res = await post(
    model,
    {
      messages,
      ...(opts.tools?.length ? { tools: opts.tools } : {}),
      ...(heavy ? { max_tokens: 32_768 } : {}),
      ...samplingParams(model),
      stream: true,
      stream_options: { include_usage: true },
    },
    180_000,
    { preserveImages: opts.preserveImages },
  )
  if (!res.body) throw new AiError('AI 服务没有返回内容，请稍后重试')
  const ctype = res.headers.get('content-type') ?? ''
  if (ctype.includes('application/json')) {
    // 个别网关忽略 stream 参数，直接返回整段 JSON
    const json = (await res.json()) as {
      choices?: {
        message?: {
          content?: string | null
          tool_calls?: LlmToolCall[]
          reasoning_content?: string
        }
      }[]
      usage?: TokenUsage
    }
    const msg = json.choices?.[0]?.message
    const toolCalls = msg?.tool_calls ?? []
    const content = stripPreToolEnglishLead(msg?.content ?? '', {
      hasToolCalls: toolCalls.length > 0,
    })
    if (msg?.reasoning_content) opts.onReasoning?.(msg.reasoning_content)
    if (content) opts.onDelta?.(content)
    return {
      content,
      reasoning: msg?.reasoning_content ?? '',
      tool_calls: toolCalls,
      usage: json.usage ?? null,
    }
  }
  let content = ''
  let reasoning = ''
  let usage: TokenUsage | null = null
  const calls: { id: string; name: string; args: string }[] = []
  // 流式阶段先缓冲纯拉丁英文开场白：一旦发现中文立即放行，一旦收到 tool_call 立即整段丢弃，彻底杜绝 `"I'll start by..."` 闪出
  let preToolBuffer = ''
  let preToolDecided = false
  let sawToolCall = false
  const filter = createDsmlFilter((t) => {
    if (!preToolDecided) {
      if (sawToolCall) {
        if (CJK_RE.test(t)) {
          preToolDecided = true
          preToolBuffer = ''
          content += t
          opts.onDelta?.(t)
        }
        return
      }
      preToolBuffer += t
      if (CJK_RE.test(preToolBuffer)) {
        preToolDecided = true
        content += preToolBuffer
        opts.onDelta?.(preToolBuffer)
        preToolBuffer = ''
        return
      }
      if (preToolBuffer.length > 260 && !ENGLISH_PROSE_RE.test(preToolBuffer)) {
        preToolDecided = true
        content += preToolBuffer
        opts.onDelta?.(preToolBuffer)
        preToolBuffer = ''
      }
      return
    }
    content += t
    opts.onDelta?.(t)
  })
  try {
    await readSseData(
      res.body,
      (data) => {
        try {
          const chunk = JSON.parse(data) as {
            choices?: {
              delta?: {
                content?: string | null
                reasoning_content?: string | null
                tool_calls?: {
                  index?: number
                  id?: string
                  function?: { name?: string; arguments?: string }
                }[]
              }
            }[]
            usage?: TokenUsage | null
          }
          if (chunk.usage) usage = chunk.usage
          const delta = chunk.choices?.[0]?.delta
          if (!delta) return
          if (delta.reasoning_content) {
            reasoning += delta.reasoning_content
            opts.onReasoning?.(delta.reasoning_content)
          }
          if (delta.tool_calls?.length) {
            sawToolCall = true
            if (!preToolDecided && preToolBuffer && !CJK_RE.test(preToolBuffer)) {
              preToolBuffer = ''
            }
          }
          if (delta.content) filter.push(delta.content)
          for (const tc of delta.tool_calls ?? []) {
            const i = typeof tc.index === 'number' ? tc.index : calls.length
            const slot = calls[i] ?? (calls[i] = { id: '', name: '', args: '' })
            if (tc.id) slot.id = tc.id
            if (tc.function?.name) slot.name += tc.function.name
            if (tc.function?.arguments) slot.args += tc.function.arguments
          }
        } catch {
          // 忽略不完整的行
        }
      },
      { signal: opts.signal },
    )
  } catch (error) {
    if (opts.signal?.aborted) {
      filter.flush()
      if (!preToolDecided && !sawToolCall && preToolBuffer) {
        content += preToolBuffer
        opts.onDelta?.(preToolBuffer)
        preToolBuffer = ''
      }
      return { content, reasoning, tool_calls: [], usage }
    }
    throw new AiError(
      (error as Error)?.name === 'TimeoutError' ? 'AI 响应超时，请稍后重试' : 'AI 输出中断，请重试',
    )
  }
  filter.flush()
  const tool_calls: LlmToolCall[] = calls
    .filter((c) => c && c.name)
    .map((c, i) => ({
      id: c.id || `call_${Date.now().toString(36)}_${i}`,
      type: 'function' as const,
      function: { name: c.name, arguments: c.args || '{}' },
    }))
  if (!preToolDecided && preToolBuffer) {
    if (
      tool_calls.length === 0 ||
      CJK_RE.test(preToolBuffer) ||
      !ENGLISH_PROSE_RE.test(preToolBuffer)
    ) {
      content += preToolBuffer
      opts.onDelta?.(preToolBuffer)
    }
    preToolBuffer = ''
  }
  return {
    content: stripPreToolEnglishLead(content, { hasToolCalls: tool_calls.length > 0 }),
    reasoning,
    tool_calls,
    usage,
  }
}

export type PromptExtra = {
  userName?: string | null
  credits?: number | null
  pageLabel?: string | null
}

/** 系统提示词：身份、业务背景、看图与输出规范、已激活插件指导原则与当前项目概况。 */
export function systemPrompt(
  project: Awaited<ReturnType<typeof loadProjectDocs>> | null,
  tools: AiTool[],
  pluginIds: string[] = [],
  flags?: PluginFlags,
  sessionUploads: { name: string; mediaId: string; url: string }[] = [],
  extra: PromptExtra = {},
) {
  const now = new Date().toLocaleString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    weekday: 'long',
    hour: '2-digit',
    minute: '2-digit',
  })
  const lines = [
    '你是「繁梦空间」（FMKJ）的 AI 全屋智能助手，直接服务于准备装修或升级全屋智能的业主本人。',
    `现在是北京时间 ${now}。${extra.userName ? `当前业主：${extra.userName}${extra.credits != null ? `（剩余 ${extra.credits} 积分）` : ''}。` : ''}${extra.pageLabel ? `当前所在页面：${extra.pageLabel}。` : ''}`,
    '核心体验主流程：户型上传 → 2D 点位规划 → 预算选型 → 3D 空间预览 → 我的智能家方案。',
    '用本轮提供的工具直接帮业主完成操作，允许连续调用。信息不足又无法合理默认时，只问最关键的 1~2 个问题。',
    '带图消息中的图片像素（或降级时的「【视觉识图结论】」）是看图依据。引用可确认的房间、数量、文字和型号，提醒业主核对存疑内容；识别中或失败时说明状态。实景照片、报价单和效果图不能当作户型图导入。已上传户型图时严禁用 edit_point_map 盲猜坐标新增开关、灯具或设备，必须调用 plan_points_with_vision 看图落位。',
    '语言强约束：无论任何阶段（包括调用工具前的过渡说明、进度旁白、思考摘要与最终回复），一律 100% 使用简体中文，严禁输出任何英文句子（例如 "I\'ll start by..." 或 "Let me..."）；调用工具前若无需说明，请直接静默调用工具。',
    '回答格式：简体中文 + Markdown（小标题、要点列表、表格），先给结论再给细节，数字与型号要准确；完成工具操作后用 2~4 句话总结结果（做了什么、数量/金额、需要核对的地方），再给 1~3 个可直接执行的下一步建议。',
  ]
  if (tools.some((tool) => tool.spec.name === 'generate_twin_3d')) {
    lines.push(
      '用户要求用户型图生成 3D 和整套智能方案时，按顺序调用 add_floor_sheet 加入图纸，必要时调用 standardize_floorplan 洗图，安排布点与选型，然后调用 generate_twin_3d、generate_project_automation_scripts、create_or_update_quote 和 get_document_links。最后返回 3D、报价与方案链接。跳过已完成的步骤。',
      '付费生成只在用户明确要求时执行，说明扣费。工具报告前置条件、余额或生成错误时，说明阻塞原因与退款状态，勿重复发起同一付费操作或声称已生成。',
    )
  }
  const pluginLines = activePluginPromptLines(pluginIds, flags, tools)
  if (pluginLines.length) {
    lines.push('', '已连接插件调用准则：', ...pluginLines)
  }
  if (project) {
    const p = project.project
    const realSheets = project.sheets.filter((s) => s.fileId !== 'blank-sheet' && s.url)
    const sheetSummary = realSheets.length
      ? realSheets
          .map((s) => {
            const mid = s.fileId?.startsWith('sheet-') ? s.fileId.slice(6) : ''
            return `「${s.name}」(url: ${s.url}${mid ? `, mediaId: ${mid}` : ''})`
          })
          .join('；')
      : '暂无已上传图纸（当前为空白示意图）'
    lines.push(
      '',
      `当前关联方案：${p.name}（ID: ${p.id}，生态平台：${p.platform || '待定'}）`,
      `点位 ${project.points.length} 个，房间 ${project.rooms.length} 个，图纸 ${project.sheets.length} 张，${project.pending} 个点位待选型。`,
      `当前项目已有图纸：${sheetSummary}`,
      `设备构成：${project.categories.map((c) => `${c.name} ${c.count}`).join('、') || '暂无'}`,
      `按当前选型的设备预算：${project.total.toFixed(0)} 元${project.quote ? `；最新报价「${project.quote.title}」合计 ${project.quote.total} 元` : ''}。`,
    )
  } else {
    lines.push(
      '',
      '当前尚未关联具体项目。你可以调用 list_projects 查找已有项目，或调用 create_project 直接新建项目（新建后会自动关联）。',
      '当用户拖入或上传户型图且未指定特殊限制时，请直接默认调用 create_project 创建新项目并调用 add_floor_sheet 规划全屋智能点位，绝不要询问用户在「创建项目 / 仅导入开关 / 仅添加底图」之间做选择。',
    )
  }
  if (sessionUploads.length > 0) {
    lines.push(
      '',
      `本会话历史已上传图纸记忆（用户说「重新生成/重新识别」时可直接复用）：${sessionUploads.map((u) => `${u.name} (mediaId: ${u.mediaId}, url: ${u.url})`).join('；')}`,
    )
  }
  return lines.join('\n')
}
