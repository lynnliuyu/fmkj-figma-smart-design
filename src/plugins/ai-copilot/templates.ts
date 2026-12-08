import type { AiModelOption } from '@/components/ai/ai-elements'
import { allAiSkillSpecs } from '@/plugins/ai-catalog'
import type { PluginId } from '@/plugins/types'
import type { ModelPricing } from './billing'
import {
  AI_PROVIDER_CHANNELS,
  AI_PROVIDER_CHANNEL_LIST,
  CUSTOM_KEY_ENV_RE,
  isAiProviderChannelId,
  isVisionCapableModel,
  normalizeCustomBaseUrl,
  parseCustomChannels,
  VISION_MODEL_RE,
  visionScore,
  type AiCustomChannel,
  type AiProviderChannelId,
} from './channels'

export {
  AI_PROVIDER_CHANNELS,
  AI_PROVIDER_CHANNEL_LIST,
  CUSTOM_KEY_ENV_RE,
  isAiProviderChannelId,
  isVisionCapableModel,
  normalizeCustomBaseUrl,
  parseCustomChannels,
  VISION_MODEL_RE,
  visionScore,
  type AiCustomChannel,
  type AiProviderChannelId,
}

export type AiModelConfig = AiModelOption & {
  /** 绑定的渠道：内置受信任渠道 ID，或 custom（配合 customChannel 指向后台自定义渠道） */
  channelId: AiProviderChannelId | 'custom'
  /** channelId 为 custom 时对应的自定义渠道标识 */
  customChannel?: string
  /** 实际传给接口的 model 参数名（如 deepseek-chat、qwen-vl-max、deepseek-reasoner） */
  apiModel: string
  /** 只读展示：由 channelId 决定的接口地址说明 */
  baseUrl: string
  /** 只读展示：由 channelId 决定的环境变量名 */
  apiKeyEnv: string
  /** 是否启用（开启后出现在网页与小程序的模型选择列表中） */
  enabled: boolean
  /** 是否为默认选中模型 */
  isDefault?: boolean
  /** 模型真实价格（元/百万 tokens）；未配置时走旧倍率公式 */
  pricing?: ModelPricing | null
}

/**
 * Auto 智能路由虚拟模型：
 * 文字对话走 DeepSeek；实际需要看图时自动调用视觉模型。
 */
export const AUTO_AI_MODEL: AiModelConfig = {
  id: 'auto',
  name: 'Auto（智能路由）',
  provider: '智能多模型调度',
  channelId: 'deepseek',
  tag: '文字 DeepSeek · 识图自动路由',
  cost: 1,
  description: '文字对话使用 DeepSeek；上传图片或执行视觉工具时自动选择可用的视觉模型',
  apiModel: 'auto',
  baseUrl: AI_PROVIDER_CHANNELS.deepseek.baseUrl,
  apiKeyEnv: AI_PROVIDER_CHANNELS.deepseek.apiKeyEnv,
  enabled: true,
  isDefault: true,
}

/** 系统内置默认模型及后台可添加的主力配置。 */
export const DEFAULT_AI_MODELS: AiModelConfig[] = [
  {
    id: 'deepseek-flash',
    name: 'DeepSeek V4.1-Flash',
    provider: AI_PROVIDER_CHANNELS.deepseek.label,
    channelId: 'deepseek',
    tag: '文本主力',
    cost: 1,
    description: '文字对话、业务查询与多步工具调用。',
    apiModel: 'deepseek-flash',
    baseUrl: AI_PROVIDER_CHANNELS.deepseek.baseUrl,
    apiKeyEnv: AI_PROVIDER_CHANNELS.deepseek.apiKeyEnv,
    enabled: true,
    isDefault: true,
    pricing: {
      peak: { input: 2, output: 8, cachedInput: 0.04 },
      offPeak: { input: 1, output: 4, cachedInput: 0.02 },
    },
  },
  {
    id: 'gemini-4-neon',
    name: 'Gemini 4 Neon',
    provider: AI_PROVIDER_CHANNELS.newapi.label,
    channelId: 'newapi',
    tag: '视觉主力',
    cost: 3,
    description: '通过 NewAPI 识别户型图、报价单与场景参考图。',
    apiModel: 'gemini-4-neon',
    baseUrl: AI_PROVIDER_CHANNELS.newapi.baseUrl,
    apiKeyEnv: AI_PROVIDER_CHANNELS.newapi.apiKeyEnv,
    enabled: true,
  },
]

export const AI_MODELS: AiModelOption[] = DEFAULT_AI_MODELS

const cleanStr = (v: unknown, max: number, fallback = '') =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : fallback

/** 解析并校验后台保存的 AI 模型列表；为空时回退到默认模型。 */
export function parseAiModels(
  value: unknown,
  customChannels: AiCustomChannel[] = [],
): AiModelConfig[] {
  if (!Array.isArray(value) || value.length === 0) return DEFAULT_AI_MODELS.map((m) => ({ ...m }))
  const out: AiModelConfig[] = []
  const seen = new Set<string>()
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    const name = cleanStr(r.name, 80)
    const apiModel = cleanStr(r.apiModel, 120)
    const rawId = cleanStr(r.id, 60) || apiModel
    const id = rawId.replace(/[^a-zA-Z0-9._:-]/g, '-')
    const custom =
      r.channelId === 'custom' ? customChannels.find((c) => c.key === r.customChannel) : undefined
    // 指向不存在（或校验未通过）的自定义渠道时跳过该模型
    if (r.channelId === 'custom' && !custom) continue
    const channelId: AiProviderChannelId | 'custom' = custom
      ? 'custom'
      : isAiProviderChannelId(r.channelId)
        ? r.channelId
        : 'deepseek'
    const channel = custom
      ? { label: custom.label, baseUrl: custom.baseUrl, apiKeyEnv: custom.apiKeyEnv }
      : AI_PROVIDER_CHANNELS[channelId as AiProviderChannelId]
    if (!id || !name || !apiModel || seen.has(id)) continue
    seen.add(id)
    const costNum = Number(r.cost)
    const validCost = Number.isInteger(costNum) && costNum >= 0 && costNum <= 100 ? costNum : 1
    const isReasoning = Boolean(r.reasoning)
    const num = (v: unknown) => {
      const n = Number(v)
      return Number.isFinite(n) && n >= 0 ? n : 0
    }
    const peak = {
      input: num(r.peakInputPrice),
      output: num(r.peakOutputPrice),
      cachedInput: num(r.peakCachedInputPrice),
    }
    const offPeakRaw = {
      input: num(r.offPeakInputPrice),
      output: num(r.offPeakOutputPrice),
      cachedInput: num(r.offPeakCachedInputPrice),
    }
    const offPeak =
      offPeakRaw.input || offPeakRaw.output || offPeakRaw.cachedInput ? offPeakRaw : peak
    const pricing = peak.input || peak.output || peak.cachedInput ? { peak, offPeak } : null
    out.push({
      id,
      name,
      provider: channel.label,
      channelId,
      ...(custom ? { customChannel: custom.key } : {}),
      tag: cleanStr(r.tag, 40, '工具调用'),
      cost: validCost,
      description: cleanStr(r.description, 200, `${name}（${apiModel}）`),
      reasoning: isReasoning,
      apiModel,
      // 内置渠道用固定 baseUrl 与 apiKeyEnv；自定义渠道用后台已校验的地址与 AI_ 前缀变量名
      baseUrl: channel.baseUrl,
      apiKeyEnv: channel.apiKeyEnv,
      enabled: r.enabled !== false,
      isDefault: Boolean(r.isDefault),
      pricing,
    })
  }
  if (out.length === 0) return DEFAULT_AI_MODELS.map((m) => ({ ...m }))
  if (!out.some((m) => m.enabled)) out[0].enabled = true
  if (!out.some((m) => m.enabled && m.isDefault)) {
    const firstEnabled = out.find((m) => m.enabled) ?? out[0]
    firstEnabled.isDefault = true
  }
  return out
}

/** 获取当前已启用且排好序的模型（默认模型排第一）。 */
export function enabledAiModels(
  models: AiModelConfig[],
  options?: { includeAuto?: boolean },
): AiModelConfig[] {
  const active = models.filter((m) => m.enabled && m.id !== 'auto')
  const list = active.length ? active : [models[0] ?? DEFAULT_AI_MODELS[0]]
  const sorted = [...list].sort((a, b) => (b.isDefault ? 1 : 0) - (a.isDefault ? 1 : 0))
  if (options?.includeAuto === false) return sorted
  return [AUTO_AI_MODEL, ...sorted]
}

export type AiPromptTemplate = {
  id: string
  name: string
  category: '点位审查' | '选型报价' | '图纸识图' | '交付话术' | '自定义'
  description: string
  requiredPlugins: PluginId[]
  promptTemplate: string
}

/** 从各插件自注册的 skills 元数据自动汇总生成全局对话技能模板 */
export const DEFAULT_AI_TEMPLATES: AiPromptTemplate[] = allAiSkillSpecs().map((s) => ({
  id: s.id,
  name: s.name,
  category: s.category,
  description: s.description,
  requiredPlugins: s.requiredPlugins as PluginId[],
  promptTemplate: s.promptTemplate.replaceAll('{project}', '当前项目'),
}))
