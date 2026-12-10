import { getPayloadClient } from '@/lib/payload'
import { canEditProject } from '@/lib/project-access'
import { ARCHIVED_MESSAGE, READONLY_COLLAB_MESSAGE } from '@/lib/project-guards'
import { allAiToolSpecs, PLUGIN_AI_SPECS, validatePluginAiPermissions } from '@/plugins/ai-catalog'
import { haMcpHandlers } from '@/plugins/ha-mcp/ai-handlers'
import { proposalHandlers } from '@/plugins/proposal/ai-handlers'
import { roomInsightsHandlers } from '@/plugins/room-insights/ai-handlers'
import { smartSelectHandlers } from '@/plugins/smart-select/ai-handlers'
import type { PluginFlags } from '@/plugins/state'
import type { PluginId } from '@/plugins/types'

import { adminToolHandlers } from './tools/admin-handlers'
import { coreToolHandlers } from './tools/core-handlers'
import { competitorQuoteHandlers } from './tools/competitor-quote'
import { pointMapToolHandlers } from './tools/point-map-handlers'
import type { AiTool, AiToolHandler, ToolContext } from './tools/context'

export type {
  ActiveProjectUpdate,
  AiTool,
  AiToolHandler,
  ToolContext,
  ToolRunResult,
} from './tools/context'
export { refreshContextProject } from './tools/context'

export type LlmToolCall = {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

/** 汇总各插件自己注册的工具执行函数（去中心化维护，按工具名映射） */
const HANDLER_MAP: Record<string, AiToolHandler> = {
  ...coreToolHandlers,
  ...competitorQuoteHandlers,
  ...haMcpHandlers,
  ...roomInsightsHandlers,
  ...smartSelectHandlers,
  ...proposalHandlers,
  ...pointMapToolHandlers,
  ...adminToolHandlers,
}

/** 根据各插件声明的 AiToolSpec 自动构建完整工具列表 */
export const REGISTERED_AI_TOOLS: AiTool[] = allAiToolSpecs()
  .filter((spec) => Boolean(HANDLER_MAP[spec.name]))
  .map((spec) => ({
    pluginId: spec.pluginId,
    pluginName: spec.title,
    spec,
    definition: {
      type: 'function',
      function: {
        name: spec.name,
        description: spec.description,
        parameters: spec.parameters,
      },
    },
    run: HANDLER_MAP[spec.name]!,
  }))

// MCP uses the full registry. Chat advertises and executes only the selected tools.
const chatExcluded = new Set(['setup_rooms_and_points'])

type ChatToolContext = {
  pagePath: unknown
  message: string
  hasJsonAttachment: boolean
}
export function availableTools(
  pluginIds: string[],
  flags: PluginFlags,
  { pagePath, message, hasJsonAttachment }: ChatToolContext,
): AiTool[] {
  const path = typeof pagePath === 'string' ? pagePath.split(/[?#]/, 1)[0] : ''
  const projectSection = path.match(/^\/projects\/[^/]+\/([^/]+)/)?.[1]
  const products = /^\/products(?:\/|$)/.test(path) || /产品库|新增产品|改价|修改产品/.test(message)
  const afterSales =
    projectSection === 'after-sales' ||
    /售后|维保|质保|检修|巡检|设备更换|更换.{0,12}(?:设备|电机|传感器)|远程调试|回访|配置备份|交付验收/.test(
      message,
    )
  const archive =
    projectSection === 'archive' ||
    projectSection === 'delivery' ||
    /交付物|交付资料|交付包|分享设置|分享链接|归档设置/.test(message)
  const company =
    /^\/settings(?:\/|$)/.test(path) ||
    /公司(?:设置|资料|信息|抬头|名称|电话|地址)|报价抬头|合同抬头/.test(message)
  const defaults =
    products ||
    projectSection === 'point-map' ||
    /默认.{0,8}(?:型号|产品|选型)|指定.{0,8}(?:型号|产品)/.test(message)
  const proposal =
    projectSection === 'archive' ||
    projectSection === 'delivery' ||
    /^\/capabilities\/(?:proposal|templates)(?:\/|$)/.test(path) ||
    /方案|提案|模板/.test(message)
  const ha = Boolean(process.env.HA_MCP_ENDPOINT?.trim())

  return REGISTERED_AI_TOOLS.filter(({ pluginId, spec: { name } }) => {
    if (chatExcluded.has(name)) return false
    if (pluginId && (!flags[pluginId] || !pluginIds.includes(pluginId))) return false
    if (pluginId === 'ha-mcp') return ha
    if (pluginId === 'after-sales') return afterSales
    switch (name) {
      case 'import_points_json':
        return hasJsonAttachment
      case 'create_product':
      case 'update_product':
        return products
      case 'update_project_archive_settings':
        return archive
      case 'update_company_settings':
        return company
      case 'set_project_defaults':
        return defaults
      case 'recommend_proposal_template':
        return proposal
      default:
        return true
    }
  })
}

/** 获取当前对话已激活插件的 AI 指导原则与知识条目（用于动态拼装系统提示词） */
export function activePluginPromptLines(
  pluginIds: string[],
  flags: PluginFlags | undefined,
  tools: AiTool[],
): string[] {
  const lines: string[] = []
  const activeIds = new Set<PluginId>(['ai-copilot'])
  for (const id of pluginIds) {
    if (!Object.hasOwn(PLUGIN_AI_SPECS, id) || (flags && !flags[id as PluginId])) continue
    const spec = PLUGIN_AI_SPECS[id as PluginId]
    if (!spec.tools.length || tools.some((tool) => tool.pluginId === id))
      activeIds.add(id as PluginId)
  }
  for (const id of activeIds) {
    const spec = PLUGIN_AI_SPECS[id]
    if (!spec) continue
    for (const g of spec.guidance) {
      lines.push(`- [${id}] ${g}`)
    }
  }
  return lines
}

/**
 * 执行工具调用，并在执行前统一实施插件权限、项目关联与归档/协作只读守卫：
 * 1. 校验工具所需的 permissions 均在所属插件声明的 permissions 白名单内；
 * 2. 若 scope === 'project'，确保存在目标项目；
 * 3. 若 mutates === true 且针对具体项目，校验当前用户具有编辑权限且项目未归档（allowArchived 除外）。
 */
export async function runTool(tools: AiTool[], call: LlmToolCall, ctx: ToolContext) {
  const tool = tools.find((t) => t.spec.name === call.function.name)
  if (!tool) return { tool: null, output: { error: '未知工具或对应插件未启用' } }

  const ownerId: PluginId = tool.pluginId ?? 'ai-copilot'
  const declaredPerms = new Set(PLUGIN_AI_SPECS[ownerId]?.permissions ?? [])
  for (const perm of tool.spec.permissions) {
    if (!declaredPerms.has(perm)) {
      return {
        tool,
        output: { error: `工具「${tool.pluginName}」缺少插件权限声明：${perm}` },
        summary: '权限校验未通过',
      }
    }
  }

  let args: Record<string, unknown> = {}
  try {
    args = JSON.parse(call.function.arguments || '{}') as Record<string, unknown>
  } catch {
    if (tool.spec.parameters.additionalProperties === false) {
      return { tool, output: { error: '工具参数无效' }, summary: '参数无效' }
    }
    // 参数解析失败按空参数处理
  }

  const argProjectId =
    tool.spec.projectArg &&
    typeof args[tool.spec.projectArg] === 'string' &&
    String(args[tool.spec.projectArg]).trim()
      ? String(args[tool.spec.projectArg]).trim()
      : null
  const targetProjectId = argProjectId ?? ctx.projectId

  if (tool.spec.scope === 'project' && !targetProjectId) {
    return {
      tool,
      output: {
        error: '当前尚未关联项目，请先调用 list_projects 选择项目或调用 create_project 新建项目',
      },
      summary: '未关联项目',
    }
  }

  // 项目级守卫只对「作用于某个项目」的工具生效（scope === 'project'）。
  // workspace 级工具（create_project 新建项目、ha_call_service 控制现场设备）不修改任何已有项目：
  // 若照旧拿 ctx.projectId 去查 canEditProject，用户当前停在「仅查看」或已归档项目时，
  // 「新建一个项目」会被误判成越权。真正的项目写权限仍由下面的 canEditProject 守住。
  if (tool.spec.mutates && tool.spec.scope === 'project' && targetProjectId) {
    const payload = await getPayloadClient()
    const proj = await payload
      .findByID({
        collection: 'projects',
        id: targetProjectId,
        depth: 0,
        ...(ctx.mcp ? { user: ctx.user, overrideAccess: false } : { overrideAccess: true }),
        select: { status: true, owner: true, collaborators: true },
      })
      .catch(() => null)
    if (!proj) {
      return { tool, output: { error: '目标项目不存在或已被删除' }, summary: '项目不存在' }
    }
    if (!canEditProject(proj as never, ctx.user.id)) {
      return { tool, output: { error: READONLY_COLLAB_MESSAGE }, summary: '仅查看权限，无法修改' }
    }
    if (proj.status === 'archived' && !tool.spec.allowArchived) {
      return { tool, output: { error: ARCHIVED_MESSAGE }, summary: '项目已归档' }
    }
  }

  try {
    const { result, summary, href, hrefLabel, imageUrl } = await tool.run(args, ctx)
    return { tool, output: result, summary, href, hrefLabel, imageUrl }
  } catch (error) {
    if (ctx.mcp) return { tool, output: { error: '工具执行失败' } }
    console.error('[ai] tool failed', call.function.name, error)
    return { tool, output: { error: `工具执行失败：${(error as Error)?.message ?? '未知错误'}` } }
  }
}

export { validatePluginAiPermissions }
