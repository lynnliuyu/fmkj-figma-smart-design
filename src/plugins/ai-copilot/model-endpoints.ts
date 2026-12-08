import { assertChannelBaseUrl, resolveAndAssertPublicHost } from '@/lib/ai-channels-url-guard'

import {
  AI_PROVIDER_CHANNELS,
  CUSTOM_KEY_ENV_RE,
  isAiProviderChannelId,
  type VisionCapableModelEntry,
} from './channels'

function validatedChannelEndpoint(raw: unknown) {
  try {
    return assertChannelBaseUrl(raw) + '/chat/completions'
  } catch {
    return ''
  }
}

/**
 * 严格按受信任渠道（channelId）解析 API Key 与请求地址，两个值一对一绑定：
 * - 官方渠道只读对应官方环境变量，且只发往对应官方 HTTPS 域名；
 * - NewAPI 聚合网关只从服务端环境变量 NEWAPI_BASE_URL（需为公网 HTTPS）与 NEWAPI_API_KEY 读取，绝不接受客户端传入的 URL 或环境变量名。
 *
 * 刻意与 `ai-copilot/registry` 隔离，供 Payload 全局端点（`AiSettings`）无环依赖导入。
 */
export function resolveModelEndpoint(
  model?:
    | (Pick<VisionCapableModelEntry, 'channelId'> &
        Partial<Pick<VisionCapableModelEntry, 'baseUrl' | 'apiKeyEnv'>>)
    | null,
): {
  url: string
  apiKey: string | null
  envKey: string
} {
  // 自定义渠道：地址与变量名已在 parseAiModels 中校验（公网 HTTPS、AI_ 前缀），这里再校验一次
  if (model?.channelId === 'custom') {
    const url = validatedChannelEndpoint(model.baseUrl)
    const envKey = model.apiKeyEnv && CUSTOM_KEY_ENV_RE.test(model.apiKeyEnv) ? model.apiKeyEnv : ''
    return {
      url,
      apiKey: url && envKey ? process.env[envKey]?.trim() || null : null,
      envKey,
    }
  }
  const channelId = isAiProviderChannelId(model?.channelId) ? model.channelId : 'deepseek'
  const channel = AI_PROVIDER_CHANNELS[channelId]

  if (channelId === 'newapi') {
    const validUrl = validatedChannelEndpoint(
      process.env.NEWAPI_BASE_URL || process.env.APP_OPENAI_BASE_URL,
    )
    const apiKey = (process.env.NEWAPI_API_KEY || process.env.ONEAPI_KEY || '').trim() || null
    return {
      url: validUrl,
      apiKey: validUrl ? apiKey : null,
      envKey: 'NEWAPI_BASE_URL + NEWAPI_API_KEY',
    }
  }

  const apiKey = process.env[channel.apiKeyEnv]?.trim() || null
  const base = channel.baseUrl.replace(/\/+$/, '')
  return {
    url: base.endsWith('/chat/completions') ? base : `${base}/chat/completions`,
    apiKey,
    envKey: channel.apiKeyEnv,
  }
}

export function resolveModelApiKey(
  model?: Parameters<typeof resolveModelEndpoint>[0],
): string | null {
  return resolveModelEndpoint(model).apiKey
}

/** 检查受信任渠道列表中哪些已在服务端配置好环境变量（仅返回固定渠道的布尔状态，不探测任意环境变量） */
export function getConfiguredEnvStatus(): Record<string, boolean> {
  const out: Record<string, boolean> = {}
  for (const ch of Object.values(AI_PROVIDER_CHANNELS)) {
    out[ch.id] = Boolean(resolveModelEndpoint({ channelId: ch.id }).apiKey)
  }
  return out
}

export class AiError extends Error {
  constructor(
    message: string,
    public status = 502,
  ) {
    super(message)
  }
}

export async function assertModelDestination(
  model: Pick<VisionCapableModelEntry, 'channelId'>,
  url: string,
) {
  if (model.channelId === 'custom' || model.channelId === 'newapi') {
    await resolveAndAssertPublicHost(new URL(url).hostname).catch(() => {
      throw new AiError('AI 渠道地址无法安全连接')
    })
  }
}
