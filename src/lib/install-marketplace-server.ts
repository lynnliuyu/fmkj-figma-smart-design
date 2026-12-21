import type { Payload } from 'payload'

import { relId } from '@/lib/access'
import { filterByEnabledCategories } from '@/lib/owner-planner'
import {
  INSTALL_CATEGORY_LABELS,
  mapDeviceTypeToInstallCategory,
  projectOwnerOrder,
  projectPartnerBid,
  projectPartnerProfile,
  projectPublicOrderDetail,
  projectPublicOrderSummary,
  redactSensitiveFreeText,
  validateInstallBidInput,
  validateInstallOrderInput,
  validateInstallOrderPatch,
  validateServicePartnerInput,
  type CategorySummaryItem,
  type InstallCategory,
  type MaskedPlanArea,
  type MaskedPlanPoint,
  type MaskedPointMapSnapshot,
  type OwnerInstallOrderDTO,
  type OwnerOrderBidSummary,
  type PartnerApprovalStatus,
  type PartnerBidDTO,
  type PartnerEcosystem,
  type PartnerProfileDTO,
  type ProcurementMode,
  type PublicInstallOrderDetail,
  type PublicInstallOrderSummary,
} from '@/lib/install-marketplace'
import { getPayloadClient } from '@/lib/payload'
import {
  normalizeScene,
  sceneAreas,
  scenePoints,
  sceneSheets,
  type StoredScene,
} from '@/lib/point-scene'
import { canManageProject } from '@/lib/project-access'
import type { User } from '@/payload-types'

export type ServiceOutcome<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; error: string }

/**
 * 仅从项目 2D 场景 JSON 提取严格脱敏的建筑几何快照与设备类别统计。
 * 绝对不包含：底图 URL、mediaId、文件名、业主姓名、地址、手机、微信、报价单价或任何成本字段。
 */
export function buildMaskedOrderSnapshot(pointMap: unknown): {
  pointCount: number
  categorySummary: CategorySummaryItem[]
  suggestedCategories: InstallCategory[]
  maskedPointMapSnapshot: MaskedPointMapSnapshot | null
} {
  const scene = normalizeScene(pointMap as Partial<StoredScene> | null | undefined)
  const sheets = sceneSheets(scene.elements, scene.files)
  const areas = sceneAreas(scene.elements, sheets)
  const points = filterByEnabledCategories(scenePoints(scene.elements, sheets, areas), pointMap)

  const counts = new Map<InstallCategory, number>()
  for (const p of points) {
    const cat = mapDeviceTypeToInstallCategory(p.deviceType)
    counts.set(cat, (counts.get(cat) ?? 0) + 1)
  }

  const categorySummary: CategorySummaryItem[] = Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([key, count]) => ({
      key,
      label: INSTALL_CATEGORY_LABELS[key],
      count,
    }))
  const suggestedCategories = categorySummary.map((item) => item.key)

  const primarySheet = sheets[0] ?? null
  let maskedPointMapSnapshot: MaskedPointMapSnapshot | null = null

  if (primarySheet && primarySheet.width > 0 && primarySheet.height > 0) {
    const sheetAreas = areas.filter((a) => !a.sheetId || a.sheetId === primarySheet.id)
    const sheetPoints = points.filter((p) => !p.sheetId || p.sheetId === primarySheet.id)

    const maskedAreas: MaskedPlanArea[] = sheetAreas.slice(0, 60).map((a) => ({
      id: a.id,
      name: redactSensitiveFreeText(a.name || '空间').slice(0, 24) || '空间',
      x: Math.round((a.x - primarySheet.x) * 10) / 10,
      y: Math.round((a.y - primarySheet.y) * 10) / 10,
      width: Math.round(a.width * 10) / 10,
      height: Math.round(a.height * 10) / 10,
      ...(a.poly && a.poly.length >= 3
        ? {
            poly: a.poly
              .slice(0, 32)
              .map(
                ([px, py]) =>
                  [
                    Math.round((px - primarySheet.x) * 10) / 10,
                    Math.round((py - primarySheet.y) * 10) / 10,
                  ] as [number, number],
              ),
          }
        : {}),
    }))

    const maskedPoints: MaskedPlanPoint[] = sheetPoints.slice(0, 400).map((p) => ({
      id: p.id,
      code: redactSensitiveFreeText(p.code || '').slice(0, 16),
      deviceType: p.deviceType || 'other',
      category: mapDeviceTypeToInstallCategory(p.deviceType),
      rx: Math.min(
        1,
        Math.max(0, Math.round(((p.cx - primarySheet.x) / primarySheet.width) * 10000) / 10000),
      ),
      ry: Math.min(
        1,
        Math.max(0, Math.round(((p.cy - primarySheet.y) / primarySheet.height) * 10000) / 10000),
      ),
      areaId: p.areaId ?? null,
    }))

    maskedPointMapSnapshot = {
      width: Math.round(primarySheet.width * 10) / 10,
      height: Math.round(primarySheet.height * 10) / 10,
      areas: maskedAreas,
      points: maskedPoints,
    }
  }

  return {
    pointCount: points.length,
    categorySummary,
    suggestedCategories,
    maskedPointMapSnapshot,
  }
}

function asRec(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' ? (v as Record<string, unknown>) : {}
}

function isDuplicateBidError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const errObj = err as {
    name?: unknown
    status?: unknown
    code?: unknown
    message?: unknown
    cause?: unknown
    data?: { errors?: Array<{ path?: unknown; message?: unknown }> }
  }
  const msg = err instanceof Error ? err.message : String(errObj.message ?? '')
  const causeObj =
    errObj.cause && typeof errObj.cause === 'object'
      ? (errObj.cause as { code?: unknown; message?: unknown })
      : null
  const causeMsg = causeObj ? String(causeObj.message ?? '') : ''

  if (errObj.code === '23505' || causeObj?.code === '23505') return true
  if (
    /duplicate key|unique constraint|already exists|install_bids_order_partner/i.test(
      `${msg} ${causeMsg}`,
    )
  ) {
    return true
  }

  // Payload 4 + @payloadcms/db-postgres wraps (order_id, partner_id) unique 23505 into ValidationError(400)
  const isValidation = errObj.name === 'ValidationError' || errObj.status === 400
  if (isValidation) {
    const fieldPaths = Array.isArray(errObj.data?.errors)
      ? errObj.data.errors.map((e) => String(e?.path ?? '').toLowerCase())
      : []
    const hitsOrderAndPartner =
      (fieldPaths.some((p) => p.includes('order')) &&
        fieldPaths.some((p) => p.includes('partner'))) ||
      (/order(_id)?/i.test(msg) && /partner(_id)?/i.test(msg))
    if (hitsOrderAndPartner) return true
  }
  return false
}

export async function getProjectInstallOrderDraft(
  user: User,
  projectId: string,
): Promise<
  ServiceOutcome<{
    projectId: string
    projectName: string
    community: string | null
    defaultContactName: string
    pointCount: number
    categorySummary: CategorySummaryItem[]
    suggestedCategories: InstallCategory[]
    maskedPointMapSnapshot: MaskedPointMapSnapshot | null
  }>
> {
  const payload = await getPayloadClient()
  const project = await payload
    .findByID({
      collection: 'projects',
      id: projectId,
      depth: 0,
      overrideAccess: true,
      select: { name: true, owner: true, collaborators: true, community: true, pointMap: true },
    })
    .catch(() => null)

  if (!project) return { ok: false, status: 404, error: '项目不存在' }
  if (!canManageProject(project as never, user.id)) {
    return { ok: false, status: 403, error: '仅项目创建者可为该项目发布安装调试需求单' }
  }

  const snap = buildMaskedOrderSnapshot(project.pointMap)
  return {
    ok: true,
    status: 200,
    data: {
      projectId: String(project.id),
      projectName: String(project.name ?? ''),
      community:
        typeof project.community === 'string' && project.community.trim()
          ? project.community.trim()
          : null,
      defaultContactName: typeof user.name === 'string' && user.name.trim() ? user.name.trim() : '',
      ...snap,
    },
  }
}

export async function createInstallOrderForOwner(
  user: User,
  raw: unknown,
): Promise<ServiceOutcome<OwnerInstallOrderDTO>> {
  const parsed = validateInstallOrderInput(raw)
  if (!parsed.ok) return { ok: false, status: 400, error: parsed.error }
  const input = parsed.data

  const payload = await getPayloadClient()
  const project = await payload
    .findByID({
      collection: 'projects',
      id: input.projectId,
      depth: 0,
      overrideAccess: true,
      select: { name: true, owner: true, collaborators: true, pointMap: true },
    })
    .catch(() => null)

  if (!project) return { ok: false, status: 404, error: '关联项目不存在' }
  if (!canManageProject(project as never, user.id)) {
    return { ok: false, status: 403, error: '无权为他人项目发布安装调试需求单' }
  }

  const snap = buildMaskedOrderSnapshot(project.pointMap)

  const created = await payload.create({
    collection: 'install-orders',
    overrideAccess: true,
    depth: 0,
    data: {
      project: String(project.id),
      owner: String(user.id),
      status: 'open',
      procurementMode: input.procurementMode,
      installCategories: input.installCategories,
      includeFirstCommissioning: input.includeFirstCommissioning,
      warrantyPeriod: input.warrantyPeriod,
      city: input.city,
      district: input.district,
      areaSqm: input.areaSqm,
      pointCount: snap.pointCount,
      categorySummary: snap.categorySummary,
      maskedPointMapSnapshot: snap.maskedPointMapSnapshot,
      budgetYuan: input.budgetYuan,
      expectedSchedule: input.expectedSchedule,
      notes: input.notes,
      contactName: input.contactName,
      contactPhone: input.contactPhone,
      contactWechat: input.contactWechat,
    },
  })

  return {
    ok: true,
    status: 201,
    data: projectOwnerOrder(asRec(created), String(project.name ?? ''), []),
  }
}

async function loadBidsSummaryForOwner(
  payload: Payload,
  orderIds: string[],
): Promise<Map<string, OwnerOrderBidSummary[]>> {
  const byOrder = new Map<string, OwnerOrderBidSummary[]>()
  if (!orderIds.length) return byOrder

  const bidsRes = await payload.find({
    collection: 'install-bids',
    where: { order: { in: orderIds } },
    limit: 200,
    depth: 0,
    overrideAccess: true,
    // 严格不查询 platformFeeYuan！
    select: {
      order: true,
      partner: true,
      proposedPriceYuan: true,
      canFullManaged: true,
      message: true,
      status: true,
      createdAt: true,
    },
  })

  const partnerIds = Array.from(
    new Set(bidsRes.docs.map((b) => relId(b.partner)).filter((x): x is string => Boolean(x))),
  )
  const partnerMap = new Map<string, Record<string, unknown>>()
  if (partnerIds.length) {
    const partnersRes = await payload.find({
      collection: 'service-partners',
      where: { id: { in: partnerIds } },
      limit: 200,
      depth: 0,
      overrideAccess: true,
      // 业主未正式撮合前不展示服务商手机/微信！
      select: {
        companyOrName: true,
        cityList: true,
        ecosystems: true,
        experienceYears: true,
      },
    })
    for (const p of partnersRes.docs) {
      partnerMap.set(String(p.id), asRec(p))
    }
  }

  for (const rawBid of bidsRes.docs) {
    const oid = relId(rawBid.order)
    if (!oid) continue
    const pid = relId(rawBid.partner)
    const pRec = pid ? partnerMap.get(pid) : undefined
    const pCities = Array.isArray(pRec?.cityList)
      ? pRec.cityList.filter((x): x is string => typeof x === 'string')
      : []
    const pEco = Array.isArray(pRec?.ecosystems)
      ? (pRec.ecosystems.filter((x): x is string => typeof x === 'string') as PartnerEcosystem[])
      : []

    const list = byOrder.get(oid) ?? []
    list.push({
      id: String(rawBid.id),
      partnerName: typeof pRec?.companyOrName === 'string' ? pRec.companyOrName : '认证服务商',
      partnerCities: pCities,
      partnerEcosystems: pEco,
      partnerExperienceYears:
        typeof pRec?.experienceYears === 'number' && Number.isFinite(pRec.experienceYears)
          ? pRec.experienceYears
          : null,
      proposedPriceYuan: Math.max(0, Math.round(Number(rawBid.proposedPriceYuan ?? 0))),
      canFullManaged: Boolean(rawBid.canFullManaged),
      message:
        typeof rawBid.message === 'string' && rawBid.message.trim()
          ? redactSensitiveFreeText(rawBid.message.trim()).slice(0, 600)
          : null,
      status: rawBid.status,
      createdAt: typeof rawBid.createdAt === 'string' ? rawBid.createdAt : '',
    })
    byOrder.set(oid, list)
  }

  return byOrder
}

export async function listOwnerInstallOrders(user: User): Promise<OwnerInstallOrderDTO[]> {
  const payload = await getPayloadClient()
  const ordersRes = await payload.find({
    collection: 'install-orders',
    where: { owner: { equals: String(user.id) } },
    sort: '-createdAt',
    limit: 50,
    depth: 0,
    overrideAccess: true,
  })

  const orderIds = ordersRes.docs.map((o) => String(o.id))
  const projectIds = Array.from(
    new Set(ordersRes.docs.map((o) => relId(o.project)).filter((x): x is string => Boolean(x))),
  )

  const [bidsByOrder, projectsRes] = await Promise.all([
    loadBidsSummaryForOwner(payload, orderIds),
    projectIds.length
      ? payload.find({
          collection: 'projects',
          where: { id: { in: projectIds } },
          limit: 50,
          depth: 0,
          overrideAccess: true,
          select: { name: true },
        })
      : Promise.resolve({ docs: [] }),
  ])

  const projectNames = new Map<string, string>()
  for (const p of projectsRes.docs) {
    projectNames.set(String(p.id), String(p.name ?? ''))
  }

  return ordersRes.docs.map((doc) => {
    const pid = relId(doc.project)
    return projectOwnerOrder(
      asRec(doc),
      pid ? (projectNames.get(pid) ?? null) : null,
      bidsByOrder.get(String(doc.id)) ?? [],
    )
  })
}

export async function getOwnerInstallOrderById(
  user: User,
  orderId: string,
): Promise<ServiceOutcome<OwnerInstallOrderDTO>> {
  const payload = await getPayloadClient()
  const doc = await payload
    .findByID({
      collection: 'install-orders',
      id: orderId,
      depth: 0,
      overrideAccess: true,
    })
    .catch(() => null)
  if (!doc) return { ok: false, status: 404, error: '需求单不存在' }
  if (relId(doc.owner) !== String(user.id)) {
    return { ok: false, status: 403, error: '无权查看他人的安装需求单' }
  }
  const pid = relId(doc.project)
  const [bidsByOrder, proj] = await Promise.all([
    loadBidsSummaryForOwner(payload, [String(doc.id)]),
    pid
      ? payload
          .findByID({
            collection: 'projects',
            id: pid,
            depth: 0,
            overrideAccess: true,
            select: { name: true },
          })
          .catch(() => null)
      : Promise.resolve(null),
  ])
  return {
    ok: true,
    status: 200,
    data: projectOwnerOrder(
      asRec(doc),
      proj ? String(proj.name ?? '') : null,
      bidsByOrder.get(String(doc.id)) ?? [],
    ),
  }
}

export async function updateOwnerInstallOrder(
  user: User,
  orderId: string,
  raw: unknown,
): Promise<ServiceOutcome<OwnerInstallOrderDTO>> {
  const parsed = validateInstallOrderPatch(raw)
  if (!parsed.ok) return { ok: false, status: 400, error: parsed.error }

  const payload = await getPayloadClient()
  const existing = await payload
    .findByID({
      collection: 'install-orders',
      id: orderId,
      depth: 0,
      overrideAccess: true,
    })
    .catch(() => null)
  if (!existing) return { ok: false, status: 404, error: '需求单不存在' }
  if (relId(existing.owner) !== String(user.id)) {
    return { ok: false, status: 403, error: '无权修改他人的安装需求单' }
  }
  if (existing.status === 'closed' && parsed.data.status === 'open') {
    return {
      ok: false,
      status: 400,
      error: '需求单已关闭，如需重新开放请联系平台管理员',
    }
  }
  if (
    existing.status === 'matched' ||
    existing.status === 'in_progress' ||
    existing.status === 'completed'
  ) {
    return {
      ok: false,
      status: 400,
      error: '该需求单已进入撮合或施工阶段，如需调整请联系平台管理员',
    }
  }

  const nextPhone =
    parsed.data.contactPhone !== undefined ? parsed.data.contactPhone : existing.contactPhone
  const nextWechat =
    parsed.data.contactWechat !== undefined ? parsed.data.contactWechat : existing.contactWechat
  if (!nextPhone && !nextWechat) {
    return { ok: false, status: 400, error: '请至少保留手机号或微信号' }
  }

  const updated = await payload.update({
    collection: 'install-orders',
    id: orderId,
    overrideAccess: true,
    depth: 0,
    data: parsed.data,
  })

  const pid = relId(updated.project)
  const [bidsByOrder, proj] = await Promise.all([
    loadBidsSummaryForOwner(payload, [String(updated.id)]),
    pid
      ? payload
          .findByID({
            collection: 'projects',
            id: pid,
            depth: 0,
            overrideAccess: true,
            select: { name: true },
          })
          .catch(() => null)
      : Promise.resolve(null),
  ])

  return {
    ok: true,
    status: 200,
    data: projectOwnerOrder(
      asRec(updated),
      proj ? String(proj.name ?? '') : null,
      bidsByOrder.get(String(updated.id)) ?? [],
    ),
  }
}

// ─── 服务商入驻与审核状态 ───────────────────────────────────────────────────

export async function getPartnerProfileForUser(userId: string): Promise<PartnerProfileDTO | null> {
  const payload = await getPayloadClient()
  const res = await payload.find({
    collection: 'service-partners',
    where: { user: { equals: String(userId) } },
    limit: 1,
    depth: 0,
    overrideAccess: true,
  })
  const doc = res.docs[0]
  return doc ? projectPartnerProfile(asRec(doc)) : null
}

export async function upsertPartnerApplication(
  user: User,
  raw: unknown,
): Promise<ServiceOutcome<PartnerProfileDTO>> {
  const parsed = validateServicePartnerInput(raw)
  if (!parsed.ok) return { ok: false, status: 400, error: parsed.error }
  const input = parsed.data

  const payload = await getPayloadClient()
  const existingRes = await payload.find({
    collection: 'service-partners',
    where: { user: { equals: String(user.id) } },
    limit: 1,
    depth: 0,
    overrideAccess: true,
  })
  const existing = existingRes.docs[0]

  if (existing) {
    if (existing.approvalStatus === 'suspended') {
      return {
        ok: false,
        status: 403,
        error: '当前服务商资格已暂停，无法自助修改或重新开启，请联系平台客服',
      }
    }
    // 严格保留服务端既有 approvalStatus，绝不接受客户端传参覆盖为 approved！
    const updated = await payload.update({
      collection: 'service-partners',
      id: String(existing.id),
      overrideAccess: true,
      depth: 0,
      data: {
        companyOrName: input.companyOrName,
        cityList: input.cityList,
        ecosystems: input.ecosystems,
        experienceYears: input.experienceYears,
        serviceScopes: input.serviceScopes,
        contactPhone: input.contactPhone,
        contactWechat: input.contactWechat,
        intro: input.intro,
        approvalStatus: existing.approvalStatus,
      },
    })
    return { ok: true, status: 200, data: projectPartnerProfile(asRec(updated)) }
  }

  // 新建服务商申请：服务端硬编码强制 pending！
  const created = await payload.create({
    collection: 'service-partners',
    overrideAccess: true,
    depth: 0,
    data: {
      user: String(user.id),
      companyOrName: input.companyOrName,
      cityList: input.cityList,
      ecosystems: input.ecosystems,
      experienceYears: input.experienceYears,
      serviceScopes: input.serviceScopes,
      contactPhone: input.contactPhone,
      contactWechat: input.contactWechat,
      intro: input.intro,
      approvalStatus: 'pending',
    },
  })
  return { ok: true, status: 201, data: projectPartnerProfile(asRec(created)) }
}

// ─── 公开脱敏接单大厅与服务商应标 ────────────────────────────────────────────

const PUBLIC_ORDER_SELECT = {
  status: true,
  procurementMode: true,
  installCategories: true,
  includeFirstCommissioning: true,
  warrantyPeriod: true,
  city: true,
  district: true,
  areaSqm: true,
  pointCount: true,
  categorySummary: true,
  budgetYuan: true,
  expectedSchedule: true,
  notes: true,
  createdAt: true,
  updatedAt: true,
} as const

export type InstallHallFilters = {
  city?: string | null
  procurementMode?: ProcurementMode | null
  minBudget?: number | null
  maxBudget?: number | null
}

async function countBidsByOrderIds(
  payload: Payload,
  orderIds: string[],
): Promise<Map<string, number>> {
  const counts = new Map<string, number>()
  if (!orderIds.length) return counts
  const bidsRes = await payload.find({
    collection: 'install-bids',
    where: { order: { in: orderIds } },
    pagination: false,
    depth: 0,
    overrideAccess: true,
    select: { order: true },
  })
  for (const row of bidsRes.docs) {
    const oid = relId(row.order)
    if (oid) counts.set(oid, (counts.get(oid) ?? 0) + 1)
  }
  return counts
}

export async function listPublicInstallOrders(
  filters: InstallHallFilters = {},
): Promise<PublicInstallOrderSummary[]> {
  const payload = await getPayloadClient()
  const clauses: Record<string, unknown>[] = [{ status: { equals: 'open' } }]

  const cleanCity = filters.city?.trim()
  if (cleanCity) {
    clauses.push({ city: { contains: cleanCity.slice(0, 32) } })
  }
  if (filters.procurementMode === 'self_buy' || filters.procurementMode === 'full_managed') {
    clauses.push({ procurementMode: { equals: filters.procurementMode } })
  }
  if (
    typeof filters.minBudget === 'number' &&
    Number.isFinite(filters.minBudget) &&
    filters.minBudget > 0
  ) {
    clauses.push({ budgetYuan: { greater_than_equal: Math.floor(filters.minBudget) } })
  }
  if (
    typeof filters.maxBudget === 'number' &&
    Number.isFinite(filters.maxBudget) &&
    filters.maxBudget > 0
  ) {
    clauses.push({ budgetYuan: { less_than_equal: Math.floor(filters.maxBudget) } })
  }

  const res = await payload.find({
    collection: 'install-orders',
    where: { and: clauses } as never,
    sort: '-createdAt',
    limit: 60,
    depth: 0,
    overrideAccess: true,
    // 严格数据库层投影：绝不读取 owner / contactName / contactPhone / contactWechat / maskedPointMapSnapshot
    select: PUBLIC_ORDER_SELECT,
  })

  const orderIds = res.docs.map((d) => String(d.id))
  const bidCounts = await countBidsByOrderIds(payload, orderIds)
  return res.docs.map((doc) =>
    projectPublicOrderSummary(asRec(doc), bidCounts.get(String(doc.id)) ?? 0),
  )
}

export async function getPublicInstallOrderDetail(
  orderId: string,
  viewer: User | null,
): Promise<
  ServiceOutcome<{
    order: PublicInstallOrderDetail
    viewerApprovalStatus: PartnerApprovalStatus | 'guest' | 'not_applied'
    canBid: boolean
    isOwner: boolean
    myBid: PartnerBidDTO | null
  }>
> {
  const payload = await getPayloadClient()
  const doc = await payload
    .findByID({
      collection: 'install-orders',
      id: orderId,
      depth: 0,
      overrideAccess: true,
      // 显式排除所有隐私字段（owner 仅用于服务端内部判定 isOwner，绝不输出！）
      select: {
        ...PUBLIC_ORDER_SELECT,
        owner: true,
        maskedPointMapSnapshot: true,
      },
    })
    .catch(() => null)

  if (!doc) return { ok: false, status: 404, error: '需求单不存在或已下线' }

  const isOwner = Boolean(viewer && relId(doc.owner) === String(viewer.id))
  if (doc.status !== 'open' && !isOwner) {
    return { ok: false, status: 404, error: '该需求单已结束招募' }
  }

  let partnerProfile: PartnerProfileDTO | null = null
  if (viewer) {
    partnerProfile = await getPartnerProfileForUser(String(viewer.id))
  }
  const viewerApprovalStatus: PartnerApprovalStatus | 'guest' | 'not_applied' = !viewer
    ? 'guest'
    : (partnerProfile?.approvalStatus ?? 'not_applied')

  const isApprovedPartner = partnerProfile?.approvalStatus === 'approved'
  const canViewPlanSnapshot = isApprovedPartner || isOwner
  const canBid = isApprovedPartner && !isOwner && doc.status === 'open'

  const [bidCounts, myBidRes] = await Promise.all([
    countBidsByOrderIds(payload, [String(doc.id)]),
    partnerProfile
      ? payload.find({
          collection: 'install-bids',
          where: {
            and: [
              { order: { equals: String(doc.id) } },
              { partner: { equals: partnerProfile.id } },
            ],
          },
          limit: 1,
          depth: 0,
          overrideAccess: true,
          // 绝不读取 platformFeeYuan！
          select: {
            order: true,
            proposedPriceYuan: true,
            canFullManaged: true,
            message: true,
            status: true,
            createdAt: true,
            updatedAt: true,
          },
        })
      : Promise.resolve({ docs: [] }),
  ])

  const myBidDoc = myBidRes.docs[0]
  return {
    ok: true,
    status: 200,
    data: {
      order: projectPublicOrderDetail(
        asRec(doc),
        bidCounts.get(String(doc.id)) ?? 0,
        canViewPlanSnapshot,
      ),
      viewerApprovalStatus,
      canBid,
      isOwner,
      myBid: myBidDoc ? projectPartnerBid(asRec(myBidDoc)) : null,
    },
  }
}

export async function submitInstallBidForPartner(
  user: User,
  orderId: string,
  raw: unknown,
): Promise<ServiceOutcome<PartnerBidDTO>> {
  const parsed = validateInstallBidInput(raw)
  if (!parsed.ok) return { ok: false, status: 400, error: parsed.error }

  const payload = await getPayloadClient()
  const partnerRes = await payload.find({
    collection: 'service-partners',
    where: { user: { equals: String(user.id) } },
    limit: 1,
    depth: 0,
    overrideAccess: true,
  })
  const partner = partnerRes.docs[0]
  if (!partner) {
    return { ok: false, status: 403, error: '请先申请入驻合作服务商并等待审核通过后再接单' }
  }
  if (partner.approvalStatus !== 'approved') {
    return {
      ok: false,
      status: 403,
      error:
        partner.approvalStatus === 'suspended'
          ? '当前服务商资格已暂停，无法参与应标'
          : '你的服务商入驻申请尚在审核中，通过后方可接单应标',
    }
  }

  const order = await payload
    .findByID({
      collection: 'install-orders',
      id: orderId,
      depth: 0,
      overrideAccess: true,
      select: { owner: true, status: true },
    })
    .catch(() => null)
  if (!order) return { ok: false, status: 404, error: '需求单不存在' }
  if (order.status !== 'open') {
    return { ok: false, status: 400, error: '该需求单已结束招募，暂不可继续报名' }
  }
  if (relId(order.owner) === String(user.id)) {
    return { ok: false, status: 400, error: '不能对自己发布的安装需求单进行应标' }
  }

  const existingRes = await payload.find({
    collection: 'install-bids',
    where: {
      and: [{ order: { equals: String(order.id) } }, { partner: { equals: String(partner.id) } }],
    },
    limit: 1,
    depth: 0,
    overrideAccess: true,
    select: { status: true },
  })
  const existing = existingRes.docs[0]

  if (existing) {
    if (existing.status !== 'submitted') {
      return { ok: false, status: 400, error: '该应标已被平台处理，无法再自助修改' }
    }
    const updated = await payload.update({
      collection: 'install-bids',
      id: String(existing.id),
      overrideAccess: true,
      depth: 0,
      data: {
        proposedPriceYuan: parsed.data.proposedPriceYuan,
        canFullManaged: parsed.data.canFullManaged,
        message: parsed.data.message,
        // 严禁客户端改 status 或 platformFeeYuan
        status: 'submitted',
      },
    })
    return { ok: true, status: 200, data: projectPartnerBid(asRec(updated)) }
  }

  try {
    const created = await payload.create({
      collection: 'install-bids',
      overrideAccess: true,
      depth: 0,
      data: {
        order: String(order.id),
        partner: String(partner.id),
        proposedPriceYuan: parsed.data.proposedPriceYuan,
        canFullManaged: parsed.data.canFullManaged,
        message: parsed.data.message,
        status: 'submitted',
      },
    })
    return { ok: true, status: 201, data: projectPartnerBid(asRec(created)) }
  } catch (err) {
    if (isDuplicateBidError(err)) {
      return { ok: false, status: 409, error: '你已对该需求单提交过应标，请刷新页面后修改意向' }
    }
    throw err
  }
}
