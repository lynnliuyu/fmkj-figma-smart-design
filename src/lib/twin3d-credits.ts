/**
 * 3D 空间生成积分定额：默认 80 积分，支持通过服务端环境变量 `TWIN_3D_GENERATE_CREDITS` 覆盖。
 */
export const TWIN_3D_GENERATE_DEFAULT_COST = 80

export const TWIN_3D_GENERATE_REASON = '生成项目 3D 空间'

/**
 * 读取每次生成本项目 3D 空间应扣除的 AI 积分；
 * 未配置或配置无效时恒定返回默认值 `80`。
 */
export function getTwin3dGenerateCost(): number {
  const raw = process.env.TWIN_3D_GENERATE_CREDITS?.trim()
  if (!raw) return TWIN_3D_GENERATE_DEFAULT_COST
  const parsed = Number(raw)
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 10_000) {
    return TWIN_3D_GENERATE_DEFAULT_COST
  }
  return parsed
}
