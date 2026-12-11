import { PRODUCT_PLATFORMS } from '@/collections/Products'
import { DEVICE_TYPE_OPTIONS, isDeviceType } from '@/lib/device-types'
import type { AiToolSpec } from '@/plugins/ai-types'

import { arrOf, bool, enm, num, obj, str } from './schema'

/**
 * AI 助手的「日常管理」工具规格与纯校验函数（无 Payload 服务端依赖，可被 ai-catalog 与客户端安全引用）。
 */

export type AdminFieldErrors = Record<string, string>

export type Normalized<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; fieldErrors?: AdminFieldErrors }

/* ------------------------------ 通用归一化 ------------------------------ */

const trimText = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const optionalText = (v: unknown, max: number): string | null => trimText(v, max) || null
const failFields = <T>(
  fieldErrors: AdminFieldErrors,
  fallback = '请检查产品信息',
): Normalized<T> => ({
  ok: false,
  error: Object.values(fieldErrors)[0] ?? fallback,
  fieldErrors,
})

/** 接受数字或数字字符串（模型经常把「399」当字符串传），无限时返回 null。 */
export function toNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v === 'string' && v.trim()) {
    const n = Number(v.trim())
    return Number.isFinite(n) ? n : null
  }
  return null
}

/** 接受布尔值以及模型常见的 'true' / 'false' / 'on' / 'off'。 */
export function toBoolean(v: unknown): boolean | null {
  if (typeof v === 'boolean') return v
  if (typeof v === 'string') {
    const s = v.trim().toLowerCase()
    if (['true', '1', 'on', 'yes', '是'].includes(s)) return true
    if (['false', '0', 'off', 'no', '否'].includes(s)) return false
  }
  return null
}

const stringArray = (v: unknown, maxItem: number): string[] | null =>
  Array.isArray(v) ? [...new Set(v.map((item) => trimText(item, maxItem)).filter(Boolean))] : null

/* ------------------------------ 产品库 ------------------------------ */

export type CreateProductData = {
  name: string
  sku: string
  deviceType: string
  brandRef: string
  price: number
  unit: string
  stock: number | null
  platforms: string[]
  description: string | null
  tags: string[]
  status: 'active' | 'inactive'
  image: string | null
}

const PRODUCT_STATUSES = ['active', 'inactive'] as const
const ALLOWED_PLATFORMS = new Set<string>(PRODUCT_PLATFORMS)

function normalizeProductPlatforms(
  raw: unknown,
  fieldErrors: AdminFieldErrors,
): string[] | undefined {
  if (raw === undefined || raw === null) return undefined
  if (!Array.isArray(raw)) {
    fieldErrors.platforms = 'platforms 需要是字符串数组'
    return undefined
  }
  const values: string[] = []
  for (const item of raw) {
    const value = typeof item === 'string' ? item.trim() : ''
    if (!value) continue
    if (!ALLOWED_PLATFORMS.has(value)) {
      fieldErrors.platforms = `不支持的平台「${value}」，可选：${PRODUCT_PLATFORMS.join('、')}`
      return undefined
    }
    if (!values.includes(value)) values.push(value)
  }
  return values
}

function parseStock(raw: unknown, fieldErrors: AdminFieldErrors): number | null {
  if (raw === undefined || raw === null || raw === '') return null
  const n = toNumber(raw)
  if (n === null || n < 0 || !Number.isInteger(n)) {
    fieldErrors.stock = '库存需为非负整数'
    return null
  }
  return n
}

function parseTags(raw: unknown, fieldErrors: AdminFieldErrors): string[] | undefined {
  const parsed = stringArray(raw, 40)
  if (parsed === null) {
    fieldErrors.tags = 'tags 需要是字符串数组'
    return undefined
  }
  return parsed
}

/** 新增产品的字段白名单与校验（与 Products 集合字段一致；品牌只接受已有品牌）。 */
export function normalizeCreateProduct(
  args: Record<string, unknown>,
): Normalized<CreateProductData> {
  const fieldErrors: AdminFieldErrors = {}
  const name = trimText(args.name, 120)
  if (!name) fieldErrors.name = '请填写产品名称'
  const sku = trimText(args.sku, 100)
  if (!sku) fieldErrors.sku = '请填写型号 / SKU'

  const deviceType = trimText(args.deviceType, 40)
  if (!deviceType) fieldErrors.deviceType = '请选择设备类型'
  else if (!isDeviceType(deviceType))
    fieldErrors.deviceType = `设备类型无效，可选：${DEVICE_TYPE_OPTIONS.map((o) => o.value).join(', ')}`

  const brandRef = trimText(args.brand, 100)
  if (!brandRef) fieldErrors.brand = '请填写品牌名称或品牌 ID'

  const price = args.price === undefined ? null : toNumber(args.price)
  if (price === null || price < 0) fieldErrors.price = '售价需为非负数字'

  const stock = parseStock(args.stock, fieldErrors)
  const platforms = normalizeProductPlatforms(args.platforms, fieldErrors) ?? []
  const tags =
    args.tags !== undefined && args.tags !== null ? (parseTags(args.tags, fieldErrors) ?? []) : []

  const statusRaw = trimText(args.status, 20) || 'active'
  const status = PRODUCT_STATUSES.includes(statusRaw as 'active')
    ? (statusRaw as 'active' | 'inactive')
    : null
  if (!status) fieldErrors.status = '状态只能是 active（在售）或 inactive（下架）'

  if (Object.keys(fieldErrors).length) return failFields(fieldErrors)
  return {
    ok: true,
    data: {
      name,
      sku,
      deviceType,
      brandRef,
      price: Math.round(price! * 100) / 100,
      unit: trimText(args.unit, 10) || '个',
      stock,
      platforms,
      description: optionalText(args.description, 2000),
      tags,
      status: status!,
      image: optionalText(args.image, 64),
    },
  }
}

export type UpdateProductData = {
  productId: string
  patch: Record<string, unknown>
  brandRef?: string
}

/** 修改产品的字段白名单；改价必须显式传 price，不会根据名称/描述猜测价格。 */
export function normalizeUpdateProduct(
  args: Record<string, unknown>,
): Normalized<UpdateProductData> {
  const fieldErrors: AdminFieldErrors = {}
  const productId = trimText(args.productId, 64)
  if (!productId) fieldErrors.productId = '请提供产品 ID（可先用 search_products 查询）'

  const patch: Record<string, unknown> = {}
  let brandRef: string | undefined

  const reqStrFields: [string, number, string][] = [
    ['name', 120, '产品名称不能为空'],
    ['sku', 100, '型号 / SKU 不能为空'],
    ['unit', 10, '单位不能为空'],
  ]
  for (const [k, max, msg] of reqStrFields) {
    if (args[k] === undefined) continue
    const val = trimText(args[k], max)
    if (!val) fieldErrors[k] = msg
    else patch[k] = val
  }
  if (args.deviceType !== undefined) {
    const dt = trimText(args.deviceType, 40)
    if (!isDeviceType(dt)) fieldErrors.deviceType = '设备类型无效'
    else patch.deviceType = dt
  }
  if (args.brand !== undefined) {
    const ref = trimText(args.brand, 100)
    if (!ref) fieldErrors.brand = '品牌不能为空'
    else brandRef = ref
  }
  if (args.price !== undefined) {
    const price = toNumber(args.price)
    if (price === null || price < 0) fieldErrors.price = '新售价需为非负数字'
    else patch.price = Math.round(price * 100) / 100
  }
  if (args.stock !== undefined) {
    const stock = parseStock(args.stock, fieldErrors)
    if (!fieldErrors.stock) patch.stock = stock
  }
  if (args.platforms !== undefined) {
    const platforms = normalizeProductPlatforms(args.platforms, fieldErrors)
    if (platforms !== undefined) patch.platforms = platforms
  }
  if (args.description !== undefined) patch.description = optionalText(args.description, 2000)
  if (args.tags !== undefined) {
    const tags = parseTags(args.tags, fieldErrors)
    if (tags !== undefined) patch.tags = tags
  }
  if (args.status !== undefined) {
    const status = trimText(args.status, 20) as 'active' | 'inactive'
    if (!PRODUCT_STATUSES.includes(status)) fieldErrors.status = '状态无效'
    else patch.status = status
  }
  if (args.image !== undefined) patch.image = optionalText(args.image, 64)

  if (Object.keys(fieldErrors).length) return failFields(fieldErrors)
  if (!Object.keys(patch).length && !brandRef) return { ok: false, error: '没有要修改的产品字段' }
  return { ok: true, data: { productId, patch, brandRef } }
}

/* ------------------------------ 公司设置 ------------------------------ */

export type CompanySettingsPatch = {
  name?: string
  slogan?: string | null
  phone?: string | null
  email?: string | null
  address?: string | null
  quoteNotes?: string | null
  contractTerms?: string | null
  printProductImages?: boolean
}

/** 只允许展示类安全字段；插件开关、文档模板、Logo/二维码、成本设置等一律拒绝。 */
export const COMPANY_SETTINGS_FIELDS = [
  'name',
  'slogan',
  'phone',
  'email',
  'address',
  'quoteNotes',
  'contractTerms',
  'printProductImages',
] as const

const COMPANY_SETTINGS_LIMITS: Record<string, number> = {
  name: 60,
  slogan: 80,
  phone: 30,
  email: 80,
  address: 200,
  quoteNotes: 2000,
  contractTerms: 5000,
}

const fieldErr = (key: string, error: string, fieldMsg = error) => ({
  ok: false as const,
  error,
  fieldErrors: { [key]: fieldMsg },
})

export function normalizeCompanySettings(
  args: Record<string, unknown>,
): Normalized<CompanySettingsPatch> {
  const unknownKeys = Object.keys(args).filter(
    (key) => !(COMPANY_SETTINGS_FIELDS as readonly string[]).includes(key),
  )
  if (unknownKeys.length) {
    return {
      ok: false,
      error: `不支持通过 AI 修改这些设置：${unknownKeys.join('、')}。只允许修改：${COMPANY_SETTINGS_FIELDS.join('、')}`,
      fieldErrors: Object.fromEntries(unknownKeys.map((key) => [key, '不允许修改'])),
    }
  }

  const patch: CompanySettingsPatch = {}
  if (args.name !== undefined) {
    const name = trimText(args.name, 60)
    if (!name) return fieldErr('name', '请填写公司名称')
    patch.name = name
  }
  for (const key of [
    'slogan',
    'phone',
    'email',
    'address',
    'quoteNotes',
    'contractTerms',
  ] as const) {
    if (args[key] === undefined) continue
    if (args[key] !== null && typeof args[key] !== 'string')
      return fieldErr(key, `${key} 需要是字符串`, '需要是字符串')
    patch[key] = optionalText(args[key], COMPANY_SETTINGS_LIMITS[key])
  }
  if (args.printProductImages !== undefined) {
    const value = toBoolean(args.printProductImages)
    if (value === null)
      return fieldErr('printProductImages', 'printProductImages 需要是布尔值', '需要是布尔值')
    patch.printProductImages = value
  }
  if (!Object.keys(patch).length) return { ok: false, error: '没有要保存的设置' }
  return { ok: true, data: patch }
}

/* ------------------------------ 交付物与分享设置 ------------------------------ */

export type ArchiveSettingsData = {
  projectId: string
  deliverables?: { finalQuote?: string | null; proposalTemplate?: string | null }
  share?: {
    enabled?: boolean
    role?: 'edit' | 'read'
    expiresAt?: string | null
    password?: string | null
  }
  changed: string[]
}

const ARCHIVE_SETTING_KEYS = [
  'projectId',
  'finalQuoteId',
  'finalQuote',
  'proposalTemplate',
  'shareEnabled',
  'shareRole',
  'shareExpiresAt',
  'sharePassword',
] as const

export function normalizeArchiveSettings(
  args: Record<string, unknown>,
  fallbackProjectId?: string | null,
): Normalized<ArchiveSettingsData> {
  const unknownKeys = Object.keys(args).filter(
    (key) => !(ARCHIVE_SETTING_KEYS as readonly string[]).includes(key),
  )
  if (unknownKeys.length)
    return {
      ok: false,
      error: `不支持的设置项：${unknownKeys.join('、')}`,
      fieldErrors: Object.fromEntries(unknownKeys.map((key) => [key, '不支持'])),
    }

  const projectId = trimText(args.projectId, 64) || trimText(fallbackProjectId, 64)
  if (!projectId) return { ok: false, error: '没有指定或关联项目' }

  const deliverables: NonNullable<ArchiveSettingsData['deliverables']> = {}
  const share: NonNullable<ArchiveSettingsData['share']> = {}
  const changed: string[] = []

  const finalQuoteRaw = args.finalQuoteId !== undefined ? args.finalQuoteId : args.finalQuote
  if (finalQuoteRaw !== undefined) {
    if (finalQuoteRaw !== null && typeof finalQuoteRaw !== 'string')
      return fieldErr('finalQuoteId', 'finalQuoteId 需要是字符串', '需要是字符串')
    deliverables.finalQuote = optionalText(finalQuoteRaw, 64)
    changed.push('交付定稿报价')
  }
  if (args.proposalTemplate !== undefined) {
    if (args.proposalTemplate !== null && typeof args.proposalTemplate !== 'string')
      return fieldErr('proposalTemplate', 'proposalTemplate 需要是字符串', '需要是字符串')
    deliverables.proposalTemplate = optionalText(args.proposalTemplate, 60)
    changed.push('交付方案模板')
  }
  if (args.shareEnabled !== undefined) {
    const enabled = toBoolean(args.shareEnabled)
    if (enabled === null)
      return fieldErr('shareEnabled', 'shareEnabled 需要是布尔值', '需要是布尔值')
    share.enabled = enabled
    changed.push(enabled ? '开启分享链接' : '关闭分享链接')
  }
  if (args.shareRole !== undefined) {
    if (args.shareRole !== 'read' && args.shareRole !== 'edit')
      return fieldErr('shareRole', 'shareRole 只能是 read 或 edit', '取值无效')
    share.role = args.shareRole
    changed.push(args.shareRole === 'edit' ? '分享权限设为可编辑' : '分享权限设为仅查看')
  }
  if (args.shareExpiresAt !== undefined) {
    if (args.shareExpiresAt === null || args.shareExpiresAt === '') {
      share.expiresAt = null
      changed.push('分享链接改为永不过期')
    } else if (
      typeof args.shareExpiresAt !== 'string' ||
      !Number.isFinite(Date.parse(args.shareExpiresAt))
    ) {
      return fieldErr('shareExpiresAt', 'shareExpiresAt 不是有效的日期时间', '日期格式不正确')
    } else {
      share.expiresAt = new Date(Date.parse(args.shareExpiresAt)).toISOString()
      changed.push(`分享链接有效期至 ${share.expiresAt.slice(0, 10)}`)
    }
  }
  if (args.sharePassword !== undefined) {
    if (args.sharePassword !== null && typeof args.sharePassword !== 'string')
      return fieldErr('sharePassword', 'sharePassword 需要是字符串', '需要是字符串')
    const password = typeof args.sharePassword === 'string' ? args.sharePassword : ''
    if (password && password.length < 4)
      return fieldErr('sharePassword', '访问密码至少 4 位', '至少 4 位')
    if (password.length > 64)
      return fieldErr('sharePassword', '访问密码不超过 64 位', '不超过 64 位')
    share.password = password || null
    changed.push(password ? '设置分享访问密码' : '清除分享访问密码')
  }

  if (!Object.keys(deliverables).length && !Object.keys(share).length)
    return { ok: false, error: '没有要保存的交付物或分享设置' }

  return {
    ok: true,
    data: {
      projectId,
      ...(Object.keys(deliverables).length ? { deliverables } : {}),
      ...(Object.keys(share).length ? { share } : {}),
      changed,
    },
  }
}

/* ------------------------------ 工具规格 ------------------------------ */

export type AdminToolSpec = AiToolSpec & {
  pluginId: 'after-sales' | null
}

const projectIdParam = str('项目 ID（可选，不传则使用当前对话关联的项目）')

const sharedProductParams = {
  name: str('产品名称（如 智能开关三键）'),
  sku: str('型号 / SKU（产品库内唯一）'),
  deviceType: str('设备类型代号（如 switch-3、curtain-track、motion-sensor）'),
  brand: str('品牌名称或品牌 ID（如 Aqara）'),
  unit: str('单位（默认「个」）'),
  stock: num('库存（可选，非负整数）'),
  platforms: arrOf(
    { type: 'string', enum: [...PRODUCT_PLATFORMS] },
    '适用平台（可选，传空数组清空）',
  ),
  description: str('产品说明（可选，传空字符串清空）'),
  tags: arrOf({ type: 'string' }, '标签（可选）'),
  status: enm(['active', 'inactive'], '状态：active 在售（默认）/ inactive 下架'),
  image: str('产品图片 media ID（可选，传空字符串清空）'),
}

export const adminToolSpecs: AdminToolSpec[] = [
  {
    pluginId: null,
    name: 'create_product',
    title: '新增产品',
    description:
      '在产品库新增一款产品。当用户说「产品库里新增一款 Aqara 面板」「把这款新品加进产品库」时调用。成员可以新增/修改产品与售价；删除产品仍只允许后台管理员。必须提供产品名称、型号/SKU、设备类型、品牌（已有品牌名称或 ID）和售价。品牌不会自动新建，找不到时应提示用户先在后台品牌库创建。',
    creditCost: 1,
    permissions: ['catalog:write'],
    scope: 'workspace',
    mutates: true,
    parameters: obj({ ...sharedProductParams, price: num('售价（元）') }, [
      'name',
      'sku',
      'deviceType',
      'brand',
      'price',
    ]),
  },
  {
    pluginId: null,
    name: 'update_product',
    title: '修改产品与改价',
    description:
      '修改产品库中已有产品的资料或售价。当用户说「Aqara 那款面板涨到 399」「把这个产品调到 299」「产品改名为…」时调用。先用 search_products 按品牌/型号/关键词找到 productId，再传入要改的字段；改价必须显式传 price（元），不会根据文字猜测。成员可以新增/修改产品与售价；删除产品仍只允许后台管理员。',
    creditCost: 0.5,
    permissions: ['catalog:write'],
    scope: 'workspace',
    mutates: true,
    parameters: obj(
      {
        productId: str('要修改的产品 ID（先用 search_products 获取）'),
        price: num('新售价（元，显式传入才会改价）'),
        ...sharedProductParams,
      },
      ['productId'],
    ),
  },
  {
    pluginId: null,
    name: 'update_project_archive_settings',
    title: '交付物与分享设置',
    description:
      '设置项目的交付资料和业主分享链接。当用户说「交付资料用这份报价」「方案模板换成 XX」「把业主分享链接关掉」「分享链接加个密码/设个有效期」时调用。finalQuoteId 必须是本项目里的报价；proposalTemplate 必须是可用的业主方案模板标识；分享密码传空字符串表示清除，shareExpiresAt 传 null 表示永不过期。',
    creditCost: 0.5,
    permissions: ['projects:write'],
    scope: 'project',
    mutates: true,
    projectArg: 'projectId',
    allowArchived: true,
    parameters: obj({
      projectId: projectIdParam,
      finalQuoteId: str('定稿报价 ID（必须是本项目的报价；传空字符串表示不指定，自动选择）'),
      proposalTemplate: str('交付方案模板标识（如 qixu、noir；传空字符串恢复默认）'),
      shareEnabled: bool('是否开启业主分享链接'),
      shareRole: enm(['read', 'edit'], '分享权限：read 仅查看（默认）/ edit 可编辑'),
      shareExpiresAt: str(
        '分享链接过期时间（ISO 时间或 YYYY-MM-DD；传 null 或空字符串表示永不过期）',
      ),
      sharePassword: str('访问密码（至少 4 位；传空字符串表示清除密码）'),
    }),
  },
  {
    pluginId: 'after-sales',
    name: 'list_after_sales',
    title: '查看售后维保记录',
    description:
      '读取项目的售后维保台账：全部维保记录、合同质保期、下次回访日期与统计。当用户问「这个项目质保到什么时候」「售后记录有哪些」「上次检修是什么时候」「下次回访是哪天」时调用。',
    creditCost: 0.3,
    permissions: ['projects:read', 'contracts:read'],
    scope: 'project',
    mutates: false,
    projectArg: 'projectId',
    parameters: obj({ projectId: projectIdParam }),
  },
  {
    pluginId: 'after-sales',
    name: 'save_after_sales_record',
    title: '登记售后维保记录',
    description:
      '当用户说「售后记录里加一条」「把检修标记完成」时调用。新增必须提供 title；传 recordId 时只改提供的字段，包括用 status 标记处理状态。记录 ID 可用 list_after_sales 查询。配置备份由系统生成。',
    creditCost: 0.5,
    permissions: ['projects:write'],
    scope: 'project',
    mutates: true,
    projectArg: 'projectId',
    allowArchived: true,
    parameters: obj({
      projectId: projectIdParam,
      recordId: str('要修改的已有记录 ID（不传则新增）'),
      type: enm(
        ['acceptance', 'inspection', 'repair', 'replacement', 'remote'],
        '记录类型（默认 repair 上门检修）',
      ),
      title: str('摘要（新增必填，修改可省略）'),
      serviceDate: str('服务日期 YYYY-MM-DD（默认今天）'),
      status: enm(['open', 'scheduled', 'done'], '状态：待处理 / 已预约 / 已完成（默认 done）'),
      detail: str('处理过程与结果（可选）'),
      devices: str('涉及设备 / 更换明细（可选）'),
      billing: enm(
        ['warranty', 'paid', 'free'],
        '收费方式：质保内免费（默认）/ 保外收费 / 赠送服务',
      ),
      fee: num('收费金额（元，billing=paid 时必填）'),
      technician: str('服务人员（可选）'),
      nextVisitAt: str('下次回访日期 YYYY-MM-DD（可选）'),
    }),
  },
  {
    pluginId: 'after-sales',
    name: 'delete_after_sales_record',
    title: '删除售后维保记录',
    description:
      '永久删除一条售后维保记录。当用户明确说「删掉那条售后记录」「这条巡检记录不要了」时调用。需要 recordId；可先用 list_after_sales 找到记录 ID。操作不可撤销。',
    creditCost: 0.5,
    permissions: ['projects:write'],
    scope: 'project',
    mutates: true,
    projectArg: 'projectId',
    allowArchived: true,
    parameters: obj({ projectId: projectIdParam, recordId: str('要删除的售后记录 ID') }, [
      'recordId',
    ]),
  },
  {
    pluginId: null,
    name: 'update_company_settings',
    title: '修改公司设置',
    description:
      '修改当前账号的公司抬头与默认展示内容。当用户说「公司名改成…」「口号换成…」「报价单上的电话改成…」「报价备注/合同条款加上…」「打印报价单不要显示产品图」时调用。只允许名称、口号、电话、邮箱、地址、报价备注、合同条款、是否打印产品图；不能通过 AI 修改插件开关、文档模板、Logo/二维码、成本设置或任何密钥。',
    creditCost: 0.5,
    permissions: ['settings:write'],
    scope: 'workspace',
    mutates: true,
    parameters: obj({
      name: str('公司 / 抬头名称（最多 60 字）'),
      slogan: str('副标题 / 口号（最多 80 字）'),
      phone: str('联系电话（最多 30 字）'),
      email: str('邮箱（最多 80 字）'),
      address: str('地址（最多 200 字）'),
      quoteNotes: str('新报价的默认备注（最多 2000 字）'),
      contractTerms: str('合同默认条款（最多 5000 字）'),
      printProductImages: bool('打印报价单时是否显示产品图片'),
    }),
  },
]
