/**
 * 产品库「详情抽屉里的快捷编辑」的服务端校验（纯函数，单测直接驱动）。
 *
 * 为什么单独一层：抽屉只暴露 5 个常用字段，但调用方是浏览器。
 * 服务端必须自己重新校验一遍，并且**只接受**这 5 个字段 ——
 * 客户端多塞一个 `price` 之外的 `cost` / `status` / `category` 都要被拒绝，
 * 不能指望「界面上没有这个输入框」这种前端约束。
 */
import { isProductPlatform, PRODUCT_PLATFORMS, type ProductPlatform } from '@/lib/product-platforms'
import { resolveJdFields } from '@/lib/product-jd'

export type QuickEditField =
  | 'id'
  | 'shortName'
  | 'price'
  | 'platforms'
  | 'description'
  | 'jdSkuId'
  | 'jdUrl'

export type QuickEditInput = {
  id: string
  shortName?: string | null
  price?: number | null
  platforms?: string[] | null
  description?: string | null
  jdSkuId?: string | null
  jdUrl?: string | null
}

/** 真正交给 Payload 的字段（全部在 allowlist 内）。 */
export type QuickEditData = {
  shortName?: string | null
  price?: number
  platforms?: ProductPlatform[]
  description?: string | null
  jdSkuId?: string | null
  jdUrl?: string | null
}

export type QuickEditValidation =
  | { ok: true; id: string; data: QuickEditData }
  | { ok: false; error: string }

export type QuickEditResult<T> = { ok: true; product: T } | { ok: false; error: string }

/** 与产品库列表一致的金额口径：0 也算合法（表示还没定价），负数和小数过长不收。 */
const MAX_PRICE = 10_000_000

const SHORT_NAME_MAX = 24
const DESCRIPTION_MAX = 2000

/** 数字再宽松也要拦住 NaN / Infinity / 字符串数字注入。 */
function parsePrice(value: unknown): { ok: true; value: number } | { ok: false; error: string } {
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value.trim())
    if (!Number.isFinite(n)) return { ok: false, error: '售价必须是数字' }
    value = n
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return { ok: false, error: '售价必须是数字' }
  }
  if (value < 0) return { ok: false, error: '售价不能是负数' }
  if (value > MAX_PRICE) return { ok: false, error: '售价超出合理范围' }
  return { ok: true, value: Math.round(value * 100) / 100 }
}

function parseShortName(
  value: unknown,
): { ok: true; value: string | null } | { ok: false; error: string } {
  if (value == null) return { ok: true, value: null }
  if (typeof value !== 'string') return { ok: false, error: '短名必须是文字' }
  const trimmed = value.trim()
  if (trimmed.length > SHORT_NAME_MAX) {
    return { ok: false, error: `短名最多 ${SHORT_NAME_MAX} 个字` }
  }
  return { ok: true, value: trimmed || null }
}

function parseDescription(
  value: unknown,
): { ok: true; value: string | null } | { ok: false; error: string } {
  if (value == null) return { ok: true, value: null }
  if (typeof value !== 'string') return { ok: false, error: '产品说明必须是文字' }
  const trimmed = value.trim()
  if (trimmed.length > DESCRIPTION_MAX) {
    return { ok: false, error: `产品说明最多 ${DESCRIPTION_MAX} 个字` }
  }
  return { ok: true, value: trimmed || null }
}

function parsePlatforms(
  value: unknown,
): { ok: true; value: ProductPlatform[] } | { ok: false; error: string } {
  if (value == null) return { ok: true, value: [] }
  if (!Array.isArray(value)) return { ok: false, error: '适用生态必须是列表' }
  const out: ProductPlatform[] = []
  for (const item of value) {
    if (!isProductPlatform(item)) {
      return {
        ok: false,
        error: `不支持的生态「${String(item)}」，可选：${PRODUCT_PLATFORMS.join('、')}`,
      }
    }
    if (!out.includes(item)) out.push(item)
  }
  return { ok: true, value: out }
}

/**
 * 校验并收窄一次抽屉内的快捷更新。
 * - 未提交的字段不写（避免把没改的字段覆盖成默认值）；
 * - 提交了空值（短名 / 说明 / 京东信息）表示清空，允许；
 * - 出现 allowlist 之外的键直接报错，不做静默丢弃。
 */
export function validateQuickEdit(raw: unknown): QuickEditValidation {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: '提交的数据格式不正确' }
  }
  const input = raw as Record<string, unknown>
  const id = typeof input.id === 'string' ? input.id.trim() : ''
  if (!id) return { ok: false, error: '缺少产品 ID' }

  const allowed: QuickEditField[] = [
    'id',
    'shortName',
    'price',
    'platforms',
    'description',
    'jdSkuId',
    'jdUrl',
  ]
  const extra = Object.keys(input).filter((k) => !allowed.includes(k as QuickEditField))
  if (extra.length) {
    return { ok: false, error: `不能通过产品库快捷编辑修改：${extra.join('、')}` }
  }

  const data: QuickEditData = {}

  if ('shortName' in input) {
    const parsed = parseShortName(input.shortName)
    if (!parsed.ok) return parsed
    data.shortName = parsed.value
  }

  if ('price' in input) {
    if (input.price == null || input.price === '') return { ok: false, error: '售价不能留空' }
    const parsed = parsePrice(input.price)
    if (!parsed.ok) return parsed
    data.price = parsed.value
  }

  if ('platforms' in input) {
    const parsed = parsePlatforms(input.platforms)
    if (!parsed.ok) return parsed
    data.platforms = parsed.value
  }

  if ('description' in input) {
    const parsed = parseDescription(input.description)
    if (!parsed.ok) return parsed
    data.description = parsed.value
  }

  if ('jdSkuId' in input || 'jdUrl' in input) {
    const jd = resolveJdFields(input.jdSkuId, input.jdUrl)
    if (!jd.ok) return { ok: false, error: jd.error }
    data.jdSkuId = jd.jdSkuId
    data.jdUrl = jd.jdUrl
  }

  if (Object.keys(data).length === 0) {
    return { ok: false, error: '没有需要保存的改动' }
  }

  return { ok: true, id, data }
}

/**
 * 谁能用抽屉快捷编辑：启用中的成员，或后台 CMS 管理员。
 * 与集合的 `cmsAdminOrMember` 一致 —— 这里只做「早失败」的友好提示，
 * 真正的权限判定仍然发生在 Payload 的 update（overrideAccess: false）。
 */
export function canQuickEditProduct(user: unknown): boolean {
  const u = user as { collection?: string; status?: string } | null | undefined
  if (!u) return false
  if (u.collection === 'admins') return true
  return u.collection === 'users' && u.status === 'active'
}
