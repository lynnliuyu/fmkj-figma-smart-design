import { CACHE_TAGS } from '@/lib/cache-tags'
import { memoize } from '@/lib/memo-cache'
import { getPayloadClient } from '@/lib/payload'
import {
  parseAiModels,
  parseCustomChannels,
  type AiModelConfig,
} from '@/plugins/ai-copilot/templates'

const TTL = 60_000

/**
 * 仅工作台与已登录 AI 对话链路使用的全局模型配置缓存（含模型积分计费权重）。
 * 与公开品牌抬头缓存 `cached-data.ts` 解耦，避免公开页面拉入 AI 计费与模板模块。
 */
export const getWorkspaceAiModels = memoize(
  'workspace-ai-models-v1',
  [CACHE_TAGS.company],
  TTL,
  async (): Promise<AiModelConfig[]> => {
    const payload = await getPayloadClient()
    const [ai, company] = await Promise.all([
      payload.findGlobal({ slug: 'ai-settings', depth: 0, overrideAccess: true }).catch(() => null),
      payload
        .findGlobal({ slug: 'company-settings', depth: 0, overrideAccess: true })
        .catch(() => null),
    ])
    const newAiModels = (ai as unknown as { aiModels?: unknown } | null)?.aiModels
    const rawAiModels =
      Array.isArray(newAiModels) && newAiModels.length
        ? newAiModels
        : ((company as unknown as { aiModels?: unknown } | null)?.aiModels ?? [])
    return parseAiModels(
      rawAiModels,
      parseCustomChannels((ai as unknown as { customChannels?: unknown } | null)?.customChannels),
    )
  },
)
