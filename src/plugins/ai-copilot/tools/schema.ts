import type { AiPermission, AiToolSpec } from '@/plugins/ai-types'

/**
 * 纯 JSON Schema 工具参数构造器（无服务端依赖，供 core-ai / admin-ai / point-map-ai / ha-mcp 共用）。
 */

export const str = (description: string) => ({ type: 'string', description })
export const num = (description: string) => ({ type: 'number', description })
export const bool = (description: string) => ({ type: 'boolean', description })
export const enm = (values: readonly string[], description: string) => ({
  type: 'string',
  enum: [...values],
  description,
})
export const arr = (items: Record<string, unknown>, description?: string) => ({
  type: 'array',
  ...(description ? { description } : {}),
  items,
})
export const arrOf = (items: Record<string, unknown>, description: string) => ({
  type: 'array',
  items,
  description,
})
export const strList = (description: string) => arrOf({ type: 'string' }, description)
export const obj = (
  properties: Record<string, unknown>,
  required?: string[],
  extra?: Record<string, unknown>,
) => ({
  type: 'object',
  properties,
  ...(required ? { required } : {}),
  ...extra,
})
export const feesProp = (description: string, nameDesc = '费用名称') =>
  arr(obj({ name: str(nameDesc), amount: num('金额（元）') }, ['name', 'amount']), description)

type ToolSpecExtra = Partial<
  Pick<AiToolSpec, 'creditCost' | 'scope' | 'mutates' | 'projectArg' | 'allowArchived'>
>

export const toolSpec = (
  name: string,
  title: string,
  description: string,
  permissions: AiPermission[],
  parameters: Record<string, unknown>,
  extra: ToolSpecExtra = {},
): AiToolSpec => ({
  name,
  title,
  description,
  creditCost: extra.creditCost ?? 0,
  permissions,
  scope: extra.scope ?? 'project',
  mutates: extra.mutates ?? false,
  ...(extra.projectArg ? { projectArg: extra.projectArg } : {}),
  ...(extra.allowArchived !== undefined ? { allowArchived: extra.allowArchived } : {}),
  parameters,
})
