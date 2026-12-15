/**
 * 纯 AI 渠道白名单、自定义渠道 SSRF 校验与识图模型能力排序模块。
 * 不含任何积分计费 / 成本配置，供视觉识图、健康检查与通道地址守卫安全导入。
 */

export const AI_PROVIDER_CHANNELS = {
  deepseek: {
    id: 'deepseek',
    label: 'DeepSeek 官方',
    baseUrl: 'https://api.deepseek.com/v1',
    apiKeyEnv: 'DEEPSEEK_API_KEY',
  },
  newapi: {
    id: 'newapi',
    label: 'NewAPI / OneAPI 聚合网关',
    baseUrl: 'env:NEWAPI_BASE_URL',
    apiKeyEnv: 'NEWAPI_API_KEY',
  },
  siliconflow: {
    id: 'siliconflow',
    label: '硅基流动 SiliconFlow',
    baseUrl: 'https://api.siliconflow.cn/v1',
    apiKeyEnv: 'SILICONFLOW_API_KEY',
  },
  dashscope: {
    id: 'dashscope',
    label: '阿里百炼（通义千问）',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    apiKeyEnv: 'DASHSCOPE_API_KEY',
  },
  'dashscope-token-plan': {
    id: 'dashscope-token-plan',
    label: '阿里百炼 Token Plan（通义千问）',
    baseUrl: 'https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1',
    apiKeyEnv: 'DASHSCOPE_API_KEY',
  },
  ark: {
    id: 'ark',
    label: '火山方舟（豆包）',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    apiKeyEnv: 'ARK_API_KEY',
  },
  moonshot: {
    id: 'moonshot',
    label: '月之暗面 Kimi',
    baseUrl: 'https://api.moonshot.cn/v1',
    apiKeyEnv: 'MOONSHOT_API_KEY',
  },
  zhipu: {
    id: 'zhipu',
    label: '智谱清言 GLM',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    apiKeyEnv: 'ZHIPU_API_KEY',
  },
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    apiKeyEnv: 'OPENROUTER_API_KEY',
  },
} as const

export type AiProviderChannelId = keyof typeof AI_PROVIDER_CHANNELS
export const AI_PROVIDER_CHANNEL_LIST = Object.values(AI_PROVIDER_CHANNELS)

export function isAiProviderChannelId(v: unknown): v is AiProviderChannelId {
  return typeof v === 'string' && v in AI_PROVIDER_CHANNELS
}

export type AiCustomChannel = { key: string; label: string; baseUrl: string; apiKeyEnv: string }

export const CUSTOM_KEY_ENV_RE = /^AI_[A-Z0-9_]{2,60}$/

const PRIVATE_HOST_RE =
  /^(localhost|0\.0\.0\.0|\[::1\]|127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.)|\.(local|internal|localhost)$/i

const cleanChannelStr = (v: unknown, max: number, fallback = '') =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : fallback

export function normalizeCustomBaseUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const base = raw
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/chat\/completions$/, '')
  try {
    const u = new URL(base)
    if (u.protocol !== 'https:' || PRIVATE_HOST_RE.test(u.hostname)) return null
    return base
  } catch {
    return null
  }
}

export function parseCustomChannels(value: unknown): AiCustomChannel[] {
  if (!Array.isArray(value)) return []
  const out: AiCustomChannel[] = []
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    const key = cleanChannelStr(r.key, 40).replace(/[^a-zA-Z0-9_-]/g, '')
    const baseUrl = normalizeCustomBaseUrl(r.baseUrl)
    const apiKeyEnv = cleanChannelStr(r.apiKeyEnv, 64)
    if (!key || !baseUrl || !CUSTOM_KEY_ENV_RE.test(apiKeyEnv) || out.some((c) => c.key === key))
      continue
    out.push({ key, label: cleanChannelStr(r.label, 60, key), baseUrl, apiKeyEnv })
  }
  return out
}

export type VisionCapableModelEntry = {
  id: string
  name: string
  channelId: AiProviderChannelId | 'custom'
  customChannel?: string
  apiModel: string
  baseUrl: string
  apiKeyEnv: string
  enabled: boolean
  isDefault?: boolean
  reasoning?: boolean
}

export const VISION_MODEL_RE =
  /vl|vision|glm-4v|qvq|omni|doubao.*vision|qwen-?3\.[5-9]|qwen-?4|glm-?5\.[0-9]|gpt-4o|gpt-?[56]|(?:^|[^a-z])(?:astra|sol)(?:$|[^a-z])|claude-?[345]|claude-(?:sonnet|opus|haiku)-?[45]|gemini|neon/i

export function isVisionCapableModel(apiModelOrId: string | undefined | null): boolean {
  if (!apiModelOrId) return false
  return VISION_MODEL_RE.test(apiModelOrId)
}

export function visionScore(m: Pick<VisionCapableModelEntry, 'id' | 'apiModel' | 'name'>): number {
  const s = `${m.id} ${m.apiModel} ${m.name}`.toLowerCase()
  if (!isVisionCapableModel(s)) return -1
  if (/neon/.test(s)) return 400
  if (/gemini-?4/.test(s)) return 390
  if (/gemini/.test(s)) return 380
  if (/gpt-?6|(?:^|[^a-z])astra(?:$|[^a-z])/.test(s)) return 360
  if (/qwen-?4/.test(s)) return 320
  if (/qwen-?3\.7-plus/.test(s)) return 300
  if (/qwen-?3\.8(?!.*flash)/.test(s)) return 100
  if (/qwen-?3\.8.*flash/.test(s)) return 98
  if (/glm-?5\.3(?!.*flash)/.test(s)) return 96
  if (/qwen-?3\.7/.test(s)) return 94
  if (/qwen-?3\.6/.test(s)) return 92
  if (/qwen-vl-max/.test(s)) return 90
  if (/qvq/.test(s)) return 88
  if (/glm-?5\.3.*flash/.test(s)) return 86
  if (/glm-4v|doubao.*vision|vl|vision/.test(s)) return 80
  return 70
}

export const DEFAULT_VISION_MODELS: VisionCapableModelEntry[] = [
  {
    id: 'gemini-4-neon',
    name: 'Gemini 4 Neon',
    channelId: 'newapi',
    apiModel: 'gemini-4-neon',
    baseUrl: AI_PROVIDER_CHANNELS.newapi.baseUrl,
    apiKeyEnv: AI_PROVIDER_CHANNELS.newapi.apiKeyEnv,
    enabled: true,
    isDefault: false,
  },
]

export type ParsedModelBase = {
  id: string
  name: string
  apiModel: string
  channelId: AiProviderChannelId | 'custom'
  customChannel?: string
  provider: string
  baseUrl: string
  apiKeyEnv: string
  enabled: boolean
  isDefault: boolean
  reasoning: boolean
}

export function parseModelEntryBase(
  raw: unknown,
  customChannels: AiCustomChannel[],
  seen: Set<string>,
): { base: ParsedModelBase; record: Record<string, unknown> } | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const name = cleanChannelStr(r.name, 80)
  const apiModel = cleanChannelStr(r.apiModel, 120)
  const rawId = cleanChannelStr(r.id, 60) || apiModel
  const id = rawId.replace(/[^a-zA-Z0-9._:-]/g, '-')
  const custom =
    r.channelId === 'custom' ? customChannels.find((c) => c.key === r.customChannel) : undefined
  if (r.channelId === 'custom' && !custom) return null
  const channelId: AiProviderChannelId | 'custom' = custom
    ? 'custom'
    : isAiProviderChannelId(r.channelId)
      ? r.channelId
      : 'deepseek'
  const channel = custom
    ? { label: custom.label, baseUrl: custom.baseUrl, apiKeyEnv: custom.apiKeyEnv }
    : AI_PROVIDER_CHANNELS[channelId as AiProviderChannelId]
  if (!id || !name || !apiModel || seen.has(id)) return null
  seen.add(id)
  return {
    record: r,
    base: {
      id,
      name,
      apiModel,
      channelId,
      ...(custom ? { customChannel: custom.key } : {}),
      provider: channel.label,
      baseUrl: channel.baseUrl,
      apiKeyEnv: channel.apiKeyEnv,
      enabled: r.enabled !== false,
      isDefault: Boolean(r.isDefault),
      reasoning: Boolean(r.reasoning),
    },
  }
}

export function parseVisionModels(
  value: unknown,
  customChannels: AiCustomChannel[] = [],
): VisionCapableModelEntry[] {
  if (!Array.isArray(value) || value.length === 0)
    return DEFAULT_VISION_MODELS.map((m) => ({ ...m }))
  const out: VisionCapableModelEntry[] = []
  const seen = new Set<string>()
  for (const raw of value) {
    const parsed = parseModelEntryBase(raw, customChannels, seen)
    if (!parsed) continue
    const { provider: _provider, ...entry } = parsed.base
    out.push(entry)
  }
  return out.length ? out : DEFAULT_VISION_MODELS.map((m) => ({ ...m }))
}

/** 按启用与默认状态过滤并排序模型列表（不包含虚拟 Auto 路由项，零计费依赖）。 */
export function filterEnabledModels<
  T extends { id: string; enabled: boolean; isDefault?: boolean },
>(models: readonly T[], fallback?: readonly T[]): T[] {
  const active = models.filter((m) => m.enabled && m.id !== 'auto')
  const list = active.length ? active : models[0] ? [models[0]] : fallback?.[0] ? [fallback[0]] : []
  return [...list].sort((a, b) => (b.isDefault ? 1 : 0) - (a.isDefault ? 1 : 0))
}

/** 健康检查：判断默认快速通道（DeepSeek）是否已在环境配置密钥。 */
export function isDefaultFastAiConfigured(): boolean {
  return Boolean(process.env[AI_PROVIDER_CHANNELS.deepseek.apiKeyEnv]?.trim())
}
