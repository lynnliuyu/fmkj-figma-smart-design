/**
 * B2C 安装调试撮合市场纯领域常量、校验与严格默认拒绝 DTO 投影（Issue #787）。
 *
 * 定位与安全红线（L3 隐私隔离）：
 * - 本模块为纯 TypeScript，不含任何数据库/Payload 依赖，前后端安全共用。
 * - 所有对外投影函数（`projectPublicOrderSummary`、`projectPublicOrderDetail`、`projectOwnerOrder`、
 *   `projectPartnerProfile`、`projectPartnerBid`）均采用显式白名单逐字段拷贝，严禁 `...doc` 透传。
 * - `contactName` / `contactPhone` / `contactWechat` / 精确门牌号与 `platformFeeYuan` 绝不进入公开 DTO。
 */

export const INSTALL_ORDER_STATUSES = [
  'open',
  'matched',
  'in_progress',
  'completed',
  'closed',
] as const
export type InstallOrderStatus = (typeof INSTALL_ORDER_STATUSES)[number]

export const INSTALL_ORDER_STATUS_LABELS: Record<InstallOrderStatus, string> = {
  open: '招募接单中',
  matched: '已撮合匹配',
  in_progress: '安装施工中',
  completed: '已完成验收',
  closed: '已关闭',
}

export const PROCUREMENT_MODES = ['self_buy', 'full_managed'] as const
export type ProcurementMode = (typeof PROCUREMENT_MODES)[number]

export const PROCUREMENT_MODE_LABELS: Record<ProcurementMode, string> = {
  self_buy: '设备自购',
  full_managed: '全托管代买',
}

export const INSTALL_CATEGORIES = [
  'switches',
  'light_strips',
  'curtain_tracks',
  'cameras',
  'sensors',
  'locks',
  'panels',
  'network',
  'lighting',
  'other',
] as const
export type InstallCategory = (typeof INSTALL_CATEGORIES)[number]

export const INSTALL_CATEGORY_LABELS: Record<InstallCategory, string> = {
  switches: '智能开关',
  light_strips: '灯带',
  curtain_tracks: '窗帘轨道',
  cameras: '摄像头',
  sensors: '传感器',
  locks: '智能门锁',
  panels: '中控屏',
  network: '网关路由',
  lighting: '灯具射灯',
  other: '其他',
}

export const WARRANTY_PERIODS = ['none', '6m', '1y', '2y'] as const
export type WarrantyPeriod = (typeof WARRANTY_PERIODS)[number]

export const WARRANTY_PERIOD_LABELS: Record<WarrantyPeriod, string> = {
  none: '无额外售后',
  '6m': '半年质保',
  '1y': '1 年质保',
  '2y': '2 年质保',
}

export const PARTNER_APPROVAL_STATUSES = ['pending', 'approved', 'suspended'] as const
export type PartnerApprovalStatus = (typeof PARTNER_APPROVAL_STATUSES)[number]

export const PARTNER_APPROVAL_LABELS: Record<PartnerApprovalStatus, string> = {
  pending: '审核中',
  approved: '已认证合作',
  suspended: '已暂停',
}

export const PARTNER_ECOSYSTEMS = [
  'mijia',
  'aqara',
  'apple_home',
  'home_assistant',
  'tuya',
  'huawei',
  'other',
] as const
export type PartnerEcosystem = (typeof PARTNER_ECOSYSTEMS)[number]

export const PARTNER_ECOSYSTEM_LABELS: Record<PartnerEcosystem, string> = {
  mijia: '米家 / Xiaomi',
  aqara: 'Aqara 绿米',
  apple_home: 'Apple Home',
  home_assistant: 'HomeAssistant',
  tuya: '涂鸦智能',
  huawei: '华为全屋',
  other: '其他生态',
}

export const INSTALL_BID_STATUSES = ['submitted', 'shortlisted', 'selected', 'rejected'] as const
export type InstallBidStatus = (typeof INSTALL_BID_STATUSES)[number]

export const INSTALL_BID_STATUS_LABELS: Record<InstallBidStatus, string> = {
  submitted: '已提交意向',
  shortlisted: '平台初选',
  selected: '已中选匹配',
  rejected: '未选中',
}

export const INSTALL_CATEGORY_OPTIONS = INSTALL_CATEGORIES.map((value) => ({
  value,
  label: INSTALL_CATEGORY_LABELS[value],
}))

export const PARTNER_ECOSYSTEM_OPTIONS = PARTNER_ECOSYSTEMS.map((value) => ({
  value,
  label: PARTNER_ECOSYSTEM_LABELS[value],
}))

// ─── 脱敏数据结构与 DTO 类型 ────────────────────────────────────────────────

export type CategorySummaryItem = {
  key: InstallCategory
  label: string
  count: number
}

export type MaskedPlanArea = {
  id: string
  name: string
  x: number
  y: number
  width: number
  height: number
  poly?: Array<[number, number]>
}

export type MaskedPlanPoint = {
  id: string
  code: string
  deviceType: string
  category: InstallCategory
  rx: number
  ry: number
  areaId: string | null
}

export type MaskedPointMapSnapshot = {
  width: number
  height: number
  areas: MaskedPlanArea[]
  points: MaskedPlanPoint[]
}

export type PublicInstallOrderSummary = {
  id: string
  status: InstallOrderStatus
  procurementMode: ProcurementMode
  installCategories: InstallCategory[]
  includeFirstCommissioning: boolean
  warrantyPeriod: WarrantyPeriod
  city: string
  district: string
  areaSqm: number | null
  pointCount: number
  categorySummary: CategorySummaryItem[]
  budgetYuan: number
  expectedSchedule: string | null
  notes: string | null
  bidCount: number
  createdAt: string
  updatedAt: string
}

export type PublicInstallOrderDetail = PublicInstallOrderSummary & {
  maskedPointMapSnapshot: MaskedPointMapSnapshot | null
  canViewPlanSnapshot: boolean
}

export type OwnerOrderBidSummary = {
  id: string
  partnerName: string
  partnerCities: string[]
  partnerEcosystems: PartnerEcosystem[]
  partnerExperienceYears: number | null
  proposedPriceYuan: number
  canFullManaged: boolean
  message: string | null
  status: InstallBidStatus
  createdAt: string
}

export type OwnerInstallOrderDTO = {
  id: string
  projectId: string | null
  projectName: string | null
  status: InstallOrderStatus
  procurementMode: ProcurementMode
  installCategories: InstallCategory[]
  includeFirstCommissioning: boolean
  warrantyPeriod: WarrantyPeriod
  city: string
  district: string
  areaSqm: number | null
  pointCount: number
  categorySummary: CategorySummaryItem[]
  maskedPointMapSnapshot: MaskedPointMapSnapshot | null
  budgetYuan: number
  expectedSchedule: string | null
  notes: string | null
  contactName: string
  contactPhone: string | null
  contactWechat: string | null
  bids: OwnerOrderBidSummary[]
  createdAt: string
  updatedAt: string
}

export type PartnerProfileDTO = {
  id: string
  companyOrName: string
  cityList: string[]
  ecosystems: PartnerEcosystem[]
  experienceYears: number | null
  serviceScopes: InstallCategory[]
  contactPhone: string | null
  contactWechat: string | null
  intro: string | null
  approvalStatus: PartnerApprovalStatus
  createdAt: string
  updatedAt: string
}

export type PartnerBidDTO = {
  id: string
  orderId: string
  proposedPriceYuan: number
  canFullManaged: boolean
  message: string | null
  status: InstallBidStatus
  createdAt: string
  updatedAt: string
}

// ─── 内部规范化与默认拒绝辅助 ───────────────────────────────────────────────

const cleanText = (v: unknown, maxLen: number): string =>
  typeof v === 'string'
    ? v
        .replace(/[\u0000-\u001f\u007f]/g, ' ')
        .trim()
        .slice(0, maxLen)
    : ''

const cleanMultiline = (v: unknown, maxLen: number): string =>
  typeof v === 'string'
    ? v
        .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
        .trim()
        .slice(0, maxLen)
    : ''

const MOBILE_PHONE_RE = /(?<!\d)1[3-9]\d(?:[\s-]?\d{4}){2}(?!\d)/g
const EMAIL_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g
const ADDRESS_UNIT_RE =
  /(?:(?:[A-Za-z]+\d*|\d+[A-Za-z]?|[一二三四五六七八九十]{1,3})(?:栋|幢|座|号楼|单元)|(?<![A-Za-z0-9])(?:[A-Za-z]+\d+[A-Za-z]?|\d{2,}[A-Za-z]?|[1-9][A-Za-z])室|[1-9]室(?!\s*[1-9]\d?\s*厅))/g
const WECHAT_HANDLE_RE =
  /(?:(?:微信号?|vx|wx|wechat)\s*[:：\-=是为]?\s*[a-zA-Z][a-zA-Z0-9_-]{4,24}|\b(?:wxid_|wx_|vx_)[a-zA-Z0-9_-]{3,})/gi

/**
 * 脱敏自由文本中的手机号、邮箱、精确门牌单元号与常见微信号写法，
 * 同时保留「4室2厅」「3室1厅2卫」等正常户型描述，避免误吞业务语义或泄露隐私。
 */
export function redactSensitiveFreeText(input: string): string {
  if (!input) return ''
  return input
    .replace(MOBILE_PHONE_RE, '[手机号已隐藏]')
    .replace(EMAIL_RE, '[邮箱已隐藏]')
    .replace(WECHAT_HANDLE_RE, '[微信号已隐藏]')
    .replace(ADDRESS_UNIT_RE, '[门牌已隐藏]')
}

const cleanSafeText = (v: unknown, maxLen: number): string =>
  redactSensitiveFreeText(cleanText(v, maxLen)).slice(0, maxLen)

const cleanSafeMultiline = (v: unknown, maxLen: number): string =>
  redactSensitiveFreeText(cleanMultiline(v, maxLen)).slice(0, maxLen)

const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback

const pickEnumList = <T extends string>(v: unknown, allowed: readonly T[]): T[] => {
  if (!Array.isArray(v)) return []
  const set = new Set<T>()
  for (const item of v) {
    if (typeof item === 'string' && (allowed as readonly string[]).includes(item)) {
      set.add(item as T)
    }
  }
  return Array.from(set)
}

export function parseCityList(raw: unknown): string[] {
  const parts = Array.isArray(raw)
    ? raw.map((x) => cleanText(x, 24))
    : typeof raw === 'string'
      ? raw.split(/[,，、;；\s]+/).map((x) => cleanText(x, 24))
      : []
  const dedup = new Set<string>()
  for (const p of parts) {
    if (p) dedup.add(p)
    if (dedup.size >= 20) break
  }
  return Array.from(dedup)
}

function safePositiveInt(v: unknown, min: number, max: number): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN
  if (!Number.isInteger(n) || n < min || n > max) return null
  return n
}

function safePositiveNumber(v: unknown, max: number): number | null {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN
  if (!Number.isFinite(n) || n <= 0 || n > max) return null
  return Math.round(n * 10) / 10
}

function sanitizeCategorySummary(raw: unknown): CategorySummaryItem[] {
  if (!Array.isArray(raw)) return []
  const out: CategorySummaryItem[] = []
  for (const row of raw) {
    if (!row || typeof row !== 'object') continue
    const rec = row as Record<string, unknown>
    const key =
      typeof rec.key === 'string' && (INSTALL_CATEGORIES as readonly string[]).includes(rec.key)
        ? (rec.key as InstallCategory)
        : null
    const count = safePositiveInt(rec.count, 1, 9999)
    if (key && count) {
      out.push({ key, label: INSTALL_CATEGORY_LABELS[key], count })
    }
  }
  return out
}

function sanitizeMaskedSnapshot(raw: unknown): MaskedPointMapSnapshot | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const rec = raw as Record<string, unknown>
  const width = safePositiveNumber(rec.width, 20_000)
  const height = safePositiveNumber(rec.height, 20_000)
  if (!width || !height) return null

  const rawAreas = Array.isArray(rec.areas) ? rec.areas : []
  const areas: MaskedPlanArea[] = []
  for (const a of rawAreas.slice(0, 60)) {
    if (!a || typeof a !== 'object') continue
    const ar = a as Record<string, unknown>
    const ax = Number(ar.x)
    const ay = Number(ar.y)
    const aw = Number(ar.width)
    const ah = Number(ar.height)
    if (![ax, ay, aw, ah].every(Number.isFinite) || aw <= 0 || ah <= 0) continue
    const poly = Array.isArray(ar.poly)
      ? ar.poly
          .filter(
            (pt): pt is [number, number] =>
              Array.isArray(pt) &&
              pt.length === 2 &&
              Number.isFinite(Number(pt[0])) &&
              Number.isFinite(Number(pt[1])),
          )
          .slice(0, 32)
          .map(([px, py]) => [Number(px), Number(py)] as [number, number])
      : undefined
    areas.push({
      id: cleanText(ar.id, 64) || `a-${areas.length}`,
      name: cleanSafeText(ar.name, 24) || '空间',
      x: Math.round(ax * 10) / 10,
      y: Math.round(ay * 10) / 10,
      width: Math.round(aw * 10) / 10,
      height: Math.round(ah * 10) / 10,
      ...(poly && poly.length >= 3 ? { poly } : {}),
    })
  }

  const rawPoints = Array.isArray(rec.points) ? rec.points : []
  const points: MaskedPlanPoint[] = []
  for (const p of rawPoints.slice(0, 400)) {
    if (!p || typeof p !== 'object') continue
    const pr = p as Record<string, unknown>
    const rx = Number(pr.rx)
    const ry = Number(pr.ry)
    if (!Number.isFinite(rx) || !Number.isFinite(ry)) continue
    const clampedRx = Math.min(1, Math.max(0, rx))
    const clampedRy = Math.min(1, Math.max(0, ry))
    const category = oneOf(pr.category, INSTALL_CATEGORIES, 'other')
    points.push({
      id: cleanText(pr.id, 64) || `p-${points.length}`,
      code: cleanSafeText(pr.code, 20),
      deviceType: cleanText(pr.deviceType, 40) || 'other',
      category,
      rx: Math.round(clampedRx * 10000) / 10000,
      ry: Math.round(clampedRy * 10000) / 10000,
      areaId: pr.areaId ? cleanText(pr.areaId, 64) : null,
    })
  }

  return { width, height, areas, points }
}

export function mapDeviceTypeToInstallCategory(
  deviceType: string | null | undefined,
): InstallCategory {
  const dt = String(deviceType ?? '').toLowerCase()
  if (!dt) return 'other'
  if (dt.includes('switch') || dt.includes('dimmer') || dt.includes('knob') || dt.includes('relay'))
    return 'switches'
  if (dt.includes('strip') || dt.includes('tape') || dt.includes('ribbon') || dt.includes('linear'))
    return 'light_strips'
  if (
    dt.includes('curtain') ||
    dt.includes('blind') ||
    dt.includes('shade') ||
    dt.includes('roller')
  )
    return 'curtain_tracks'
  if (dt.includes('camera') || dt.includes('ipc') || dt.includes('doorbell')) return 'cameras'
  if (
    dt.includes('sensor') ||
    dt.includes('pir') ||
    dt.includes('mmwave') ||
    dt.includes('presence') ||
    dt.includes('leak') ||
    dt.includes('smoke') ||
    dt.includes('gas') ||
    dt.includes('contact') ||
    dt.includes('temp')
  )
    return 'sensors'
  if (dt.includes('lock')) return 'locks'
  if (dt.includes('panel') || dt.includes('screen') || dt.includes('touch') || dt.includes('pad'))
    return 'panels'
  if (
    dt.includes('gateway') ||
    dt.includes('hub') ||
    dt.includes('router') ||
    dt.includes('ap') ||
    dt.includes('mesh') ||
    dt.includes('net') ||
    dt.includes('ac-') ||
    dt === 'ac'
  )
    return 'network'
  if (
    dt.includes('light') ||
    dt.includes('lamp') ||
    dt.includes('spot') ||
    dt.includes('downlight') ||
    dt.includes('ceiling') ||
    dt.includes('pendant') ||
    dt.includes('track') ||
    dt.includes('magnetic')
  )
    return 'lighting'
  return 'other'
}

/** 显式默认拒绝：公开大厅列表摘要 DTO（严禁任何联系方式、门牌、owner、platformFeeYuan 或原始底图）。 */
export function projectPublicOrderSummary(
  doc: Record<string, unknown>,
  bidCount: number,
): PublicInstallOrderSummary {
  return {
    id: String(doc.id ?? ''),
    status: oneOf(doc.status, INSTALL_ORDER_STATUSES, 'open'),
    procurementMode: oneOf(doc.procurementMode, PROCUREMENT_MODES, 'self_buy'),
    installCategories: pickEnumList(doc.installCategories, INSTALL_CATEGORIES),
    includeFirstCommissioning: Boolean(doc.includeFirstCommissioning),
    warrantyPeriod: oneOf(doc.warrantyPeriod, WARRANTY_PERIODS, '1y'),
    city: cleanText(doc.city, 32),
    district: cleanSafeText(doc.district, 40),
    areaSqm: safePositiveNumber(doc.areaSqm, 10_000),
    pointCount: Math.max(
      0,
      Math.min(
        9999,
        Number.isFinite(Number(doc.pointCount)) ? Math.round(Number(doc.pointCount)) : 0,
      ),
    ),
    categorySummary: sanitizeCategorySummary(doc.categorySummary),
    budgetYuan: Math.max(0, Math.round(Number(doc.budgetYuan ?? 0))),
    expectedSchedule: cleanSafeText(doc.expectedSchedule, 80) || null,
    notes: cleanSafeMultiline(doc.notes, 800) || null,
    bidCount: Math.max(0, Math.round(bidCount)),
    createdAt: typeof doc.createdAt === 'string' ? doc.createdAt : '',
    updatedAt: typeof doc.updatedAt === 'string' ? doc.updatedAt : '',
  }
}

/** 显式默认拒绝：公开大厅详情 DTO（仅当调用方确认已认证合作服务商/owner/admin 时才下发脱敏几何快照）。 */
export function projectPublicOrderDetail(
  doc: Record<string, unknown>,
  bidCount: number,
  canViewPlanSnapshot: boolean,
): PublicInstallOrderDetail {
  const summary = projectPublicOrderSummary(doc, bidCount)
  return {
    ...summary,
    canViewPlanSnapshot,
    maskedPointMapSnapshot: canViewPlanSnapshot
      ? sanitizeMaskedSnapshot(doc.maskedPointMapSnapshot)
      : null,
  }
}

/** 显式默认拒绝：业主查看本人需求单 DTO（含本人联系方式与脱敏应标摘要，绝不含 platformFeeYuan）。 */
export function projectOwnerOrder(
  doc: Record<string, unknown>,
  projectName: string | null,
  bids: OwnerOrderBidSummary[],
): OwnerInstallOrderDTO {
  const summary = projectPublicOrderSummary(doc, bids.length)
  const rawProject = doc.project
  const projectId =
    rawProject && typeof rawProject === 'object'
      ? String((rawProject as { id?: unknown }).id ?? '') || null
      : rawProject
        ? String(rawProject)
        : null
  return {
    id: summary.id,
    projectId,
    projectName,
    status: summary.status,
    procurementMode: summary.procurementMode,
    installCategories: summary.installCategories,
    includeFirstCommissioning: summary.includeFirstCommissioning,
    warrantyPeriod: summary.warrantyPeriod,
    city: summary.city,
    district: summary.district,
    areaSqm: summary.areaSqm,
    pointCount: summary.pointCount,
    categorySummary: summary.categorySummary,
    maskedPointMapSnapshot: sanitizeMaskedSnapshot(doc.maskedPointMapSnapshot),
    budgetYuan: summary.budgetYuan,
    expectedSchedule: summary.expectedSchedule,
    notes: summary.notes,
    contactName: cleanText(doc.contactName, 40),
    contactPhone: cleanText(doc.contactPhone, 32) || null,
    contactWechat: cleanText(doc.contactWechat, 64) || null,
    bids,
    createdAt: summary.createdAt,
    updatedAt: summary.updatedAt,
  }
}

export function projectPartnerProfile(doc: Record<string, unknown>): PartnerProfileDTO {
  return {
    id: String(doc.id ?? ''),
    companyOrName: cleanText(doc.companyOrName, 60),
    cityList: parseCityList(doc.cityList),
    ecosystems: pickEnumList(doc.ecosystems, PARTNER_ECOSYSTEMS),
    experienceYears: safePositiveInt(doc.experienceYears, 0, 60),
    serviceScopes: pickEnumList(doc.serviceScopes, INSTALL_CATEGORIES),
    contactPhone: cleanText(doc.contactPhone, 32) || null,
    contactWechat: cleanText(doc.contactWechat, 64) || null,
    intro: cleanSafeMultiline(doc.intro, 800) || null,
    approvalStatus: oneOf(doc.approvalStatus, PARTNER_APPROVAL_STATUSES, 'pending'),
    createdAt: typeof doc.createdAt === 'string' ? doc.createdAt : '',
    updatedAt: typeof doc.updatedAt === 'string' ? doc.updatedAt : '',
  }
}

/** 显式默认拒绝：服务商本人查看自身报名 DTO（绝不含 platformFeeYuan）。 */
export function projectPartnerBid(doc: Record<string, unknown>): PartnerBidDTO {
  const rawOrder = doc.order
  const orderId =
    rawOrder && typeof rawOrder === 'object'
      ? String((rawOrder as { id?: unknown }).id ?? '')
      : String(rawOrder ?? '')
  return {
    id: String(doc.id ?? ''),
    orderId,
    proposedPriceYuan: Math.max(0, Math.round(Number(doc.proposedPriceYuan ?? 0))),
    canFullManaged: Boolean(doc.canFullManaged),
    message: cleanSafeMultiline(doc.message, 600) || null,
    status: oneOf(doc.status, INSTALL_BID_STATUSES, 'submitted'),
    createdAt: typeof doc.createdAt === 'string' ? doc.createdAt : '',
    updatedAt: typeof doc.updatedAt === 'string' ? doc.updatedAt : '',
  }
}

// ─── 输入校验器（严格过滤客户端越权字段） ───────────────────────────────────

export type ValidatedInstallOrderCreate = {
  projectId: string
  procurementMode: ProcurementMode
  installCategories: InstallCategory[]
  includeFirstCommissioning: boolean
  warrantyPeriod: WarrantyPeriod
  city: string
  district: string
  areaSqm: number | null
  budgetYuan: number
  expectedSchedule: string | null
  notes: string | null
  contactName: string
  contactPhone: string | null
  contactWechat: string | null
}

type ValidationResult<T> = { ok: true; data: T } | { ok: false; error: string }

const hasSafePhoneOrWechat = (phone: string | null, wechat: string | null) => {
  if (phone && !/^[0-9+\-\s]{6,24}$/.test(phone)) return '联系电话格式不正确'
  if (!phone && !wechat) return '请至少填写手机号或微信号，便于平台撮合联系'
  return null
}

export function validateInstallOrderInput(
  raw: unknown,
): ValidationResult<ValidatedInstallOrderCreate> {
  if (!raw || typeof raw !== 'object') return { ok: false, error: '请求参数不正确' }
  const r = raw as Record<string, unknown>
  const projectId = cleanText(r.projectId, 64)
  if (!projectId) return { ok: false, error: '缺少关联项目' }

  const procurementMode = oneOf(r.procurementMode, PROCUREMENT_MODES, '' as ProcurementMode)
  if (!procurementMode) return { ok: false, error: '请选择设备采购方式（自购 / 全托管）' }

  const installCategories = pickEnumList(r.installCategories, INSTALL_CATEGORIES)
  if (installCategories.length === 0) return { ok: false, error: '请至少勾选 1 类需要安装的设备' }

  const warrantyPeriod = oneOf(r.warrantyPeriod, WARRANTY_PERIODS, '1y')
  const city = cleanText(r.city, 32)
  const district = cleanSafeText(r.district, 40)
  if (!city) return { ok: false, error: '请填写所在城市' }
  if (!district) return { ok: false, error: '请填写所在区或片区（勿填精确门牌号）' }

  const budgetYuan = safePositiveInt(r.budgetYuan, 50, 500_000)
  if (!budgetYuan) return { ok: false, error: '自主出价请填写 50 ~ 500,000 之间的正整数（元）' }

  const contactName = cleanText(r.contactName, 40)
  if (!contactName) return { ok: false, error: '请填写联系人称呼' }
  const contactPhone = cleanText(r.contactPhone, 32) || null
  const contactWechat = cleanText(r.contactWechat, 64) || null
  const contactErr = hasSafePhoneOrWechat(contactPhone, contactWechat)
  if (contactErr) return { ok: false, error: contactErr }

  return {
    ok: true,
    data: {
      projectId,
      procurementMode,
      installCategories,
      includeFirstCommissioning: Boolean(r.includeFirstCommissioning),
      warrantyPeriod,
      city,
      district,
      areaSqm: safePositiveNumber(r.areaSqm, 10_000),
      budgetYuan,
      expectedSchedule: cleanSafeText(r.expectedSchedule, 80) || null,
      notes: cleanSafeMultiline(r.notes, 800) || null,
      contactName,
      contactPhone,
      contactWechat,
    },
  }
}

export type ValidatedInstallOrderPatch = Partial<{
  status: 'closed' | 'open'
  procurementMode: ProcurementMode
  installCategories: InstallCategory[]
  includeFirstCommissioning: boolean
  warrantyPeriod: WarrantyPeriod
  city: string
  district: string
  areaSqm: number | null
  budgetYuan: number
  expectedSchedule: string | null
  notes: string | null
  contactName: string
  contactPhone: string | null
  contactWechat: string | null
}>

export function validateInstallOrderPatch(
  raw: unknown,
): ValidationResult<ValidatedInstallOrderPatch> {
  if (!raw || typeof raw !== 'object') return { ok: false, error: '请求参数不正确' }
  const r = raw as Record<string, unknown>
  const patch: ValidatedInstallOrderPatch = {}

  if (r.status !== undefined) {
    if (r.status === 'closed' || r.status === 'open') {
      patch.status = r.status
    } else {
      return { ok: false, error: '业主仅可关闭或重新开放需求单，撮合状态由平台管理' }
    }
  }
  if (r.procurementMode !== undefined) {
    if (
      typeof r.procurementMode !== 'string' ||
      !(PROCUREMENT_MODES as readonly string[]).includes(r.procurementMode)
    ) {
      return { ok: false, error: '设备采购方式不正确' }
    }
    patch.procurementMode = r.procurementMode as ProcurementMode
  }
  if (r.installCategories !== undefined) {
    const cats = pickEnumList(r.installCategories, INSTALL_CATEGORIES)
    if (!cats.length) return { ok: false, error: '请至少勾选 1 类需要安装的设备' }
    patch.installCategories = cats
  }
  if (r.includeFirstCommissioning !== undefined) {
    patch.includeFirstCommissioning = Boolean(r.includeFirstCommissioning)
  }
  if (r.warrantyPeriod !== undefined) {
    patch.warrantyPeriod = oneOf(r.warrantyPeriod, WARRANTY_PERIODS, '1y')
  }
  if (r.city !== undefined) {
    const city = cleanText(r.city, 32)
    if (!city) return { ok: false, error: '城市不能为空' }
    patch.city = city
  }
  if (r.district !== undefined) {
    const district = cleanSafeText(r.district, 40)
    if (!district) return { ok: false, error: '区/片区不能为空' }
    patch.district = district
  }
  if (r.areaSqm !== undefined) {
    patch.areaSqm = safePositiveNumber(r.areaSqm, 10_000)
  }
  if (r.budgetYuan !== undefined) {
    const b = safePositiveInt(r.budgetYuan, 50, 500_000)
    if (!b) return { ok: false, error: '自主出价请填写 50 ~ 500,000 之间的正整数（元）' }
    patch.budgetYuan = b
  }
  if (r.expectedSchedule !== undefined) {
    patch.expectedSchedule = cleanSafeText(r.expectedSchedule, 80) || null
  }
  if (r.notes !== undefined) {
    patch.notes = cleanSafeMultiline(r.notes, 800) || null
  }
  if (r.contactName !== undefined) {
    const cn = cleanText(r.contactName, 40)
    if (!cn) return { ok: false, error: '联系人称呼不能为空' }
    patch.contactName = cn
  }
  if (r.contactPhone !== undefined) {
    const phone = cleanText(r.contactPhone, 32) || null
    if (phone && !/^[0-9+\-\s]{6,24}$/.test(phone)) {
      return { ok: false, error: '联系电话格式不正确' }
    }
    patch.contactPhone = phone
  }
  if (r.contactWechat !== undefined) {
    patch.contactWechat = cleanText(r.contactWechat, 64) || null
  }

  if (Object.keys(patch).length === 0) return { ok: false, error: '没有需要更新的内容' }
  return { ok: true, data: patch }
}

export type ValidatedPartnerApplication = {
  companyOrName: string
  cityList: string[]
  ecosystems: PartnerEcosystem[]
  experienceYears: number | null
  serviceScopes: InstallCategory[]
  contactPhone: string | null
  contactWechat: string | null
  intro: string | null
}

/** 校验服务商入驻申请（严格丢弃任何客户端自传的 approvalStatus / user 字段）。 */
export function validateServicePartnerInput(
  raw: unknown,
): ValidationResult<ValidatedPartnerApplication> {
  if (!raw || typeof raw !== 'object') return { ok: false, error: '请求参数不正确' }
  const r = raw as Record<string, unknown>
  const companyOrName = cleanText(r.companyOrName, 60)
  if (companyOrName.length < 2) return { ok: false, error: '请填写师傅或团队名称（至少 2 个字）' }

  const cityList = parseCityList(r.cityList)
  if (cityList.length === 0) return { ok: false, error: '请至少填写 1 个可覆盖城市' }

  const ecosystems = pickEnumList(r.ecosystems, PARTNER_ECOSYSTEMS)
  if (ecosystems.length === 0) return { ok: false, error: '请至少选择 1 个擅长智能生态' }

  const serviceScopes = pickEnumList(r.serviceScopes, INSTALL_CATEGORIES)
  const experienceYears =
    r.experienceYears === '' || r.experienceYears === null || r.experienceYears === undefined
      ? null
      : safePositiveInt(r.experienceYears, 0, 60)

  const contactPhone = cleanText(r.contactPhone, 32) || null
  const contactWechat = cleanText(r.contactWechat, 64) || null
  const contactErr = hasSafePhoneOrWechat(contactPhone, contactWechat)
  if (contactErr) return { ok: false, error: contactErr }

  return {
    ok: true,
    data: {
      companyOrName,
      cityList,
      ecosystems,
      experienceYears,
      serviceScopes: serviceScopes.length ? serviceScopes : [...INSTALL_CATEGORIES],
      contactPhone,
      contactWechat,
      intro: cleanSafeMultiline(r.intro, 800) || null,
    },
  }
}

export type ValidatedInstallBidInput = {
  proposedPriceYuan: number
  canFullManaged: boolean
  message: string | null
}

/** 校验服务商接单报名（严格丢弃任何客户端自传的 platformFeeYuan / status / partner 字段）。 */
export function validateInstallBidInput(raw: unknown): ValidationResult<ValidatedInstallBidInput> {
  if (!raw || typeof raw !== 'object') return { ok: false, error: '请求参数不正确' }
  const r = raw as Record<string, unknown>
  const proposedPriceYuan = safePositiveInt(r.proposedPriceYuan, 50, 500_000)
  if (!proposedPriceYuan) {
    return { ok: false, error: '期望报价请填写 50 ~ 500,000 之间的正整数（元）' }
  }
  return {
    ok: true,
    data: {
      proposedPriceYuan,
      canFullManaged: Boolean(r.canFullManaged),
      message: cleanSafeMultiline(r.message, 600) || null,
    },
  }
}

export function formatYuan(amount: number): string {
  return `¥${Math.round(amount).toLocaleString('zh-CN')}`
}
