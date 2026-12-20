import { appAuth } from '@/lib/app-auth'
import { getCompanyInfo } from '@/lib/cached-data'

import { READY_PLUGIN_IDS, type PluginId } from './types'

export type PluginFlags = Record<PluginId, boolean>

/**
 * 各插件当前是否启用（服务端读取；设置里关闭的插件为 false，新安装的插件默认开启）。
 * - 平台已取消会员分级，不再售卖模板，统一按 AI 积分按量收费；
 * - 「方案（proposal）」作为项目主链路核心标配，始终默认全量开启。
 */
export async function getPluginFlags(userId?: string | number | null): Promise<PluginFlags> {
  let resolvedUserId = userId
  if (resolvedUserId === undefined) {
    const currentUser = await appAuth.getCurrentUser().catch(() => null)
    resolvedUserId = currentUser?.id ?? null
  }
  const { disabledPlugins } = await getCompanyInfo(resolvedUserId)
  const disabled = new Set(disabledPlugins)
  const flags = Object.fromEntries(
    READY_PLUGIN_IDS.map((id) => [id, !disabled.has(id)]),
  ) as PluginFlags
  flags.proposal = true
  return flags
}
