import { CACHE_TAGS } from '@/lib/cache-tags'
import { memoize } from '@/lib/memo-cache'
import { getPayloadClient } from '@/lib/payload'
import {
  parseCustomChannels,
  parseVisionModels,
  type VisionCapableModelEntry,
} from '@/plugins/ai-copilot/channels'

const TTL = 60_000

/**
 * 纯视觉识图链路读取的可用模型列表（仅保留渠道与能力字段，不含任何计费 / cost 配置）。
 */
export const getVisionAiModels = memoize(
  'vision-ai-models-v1',
  [CACHE_TAGS.company],
  TTL,
  async (): Promise<VisionCapableModelEntry[]> => {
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
    return parseVisionModels(
      rawAiModels,
      parseCustomChannels((ai as unknown as { customChannels?: unknown } | null)?.customChannels),
    )
  },
)
