import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { InstallBids } from '@/collections/InstallBids'
import { InstallOrders } from '@/collections/InstallOrders'
import { ServicePartners } from '@/collections/ServicePartners'
import {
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
} from '@/lib/install-marketplace'
import {
  isMarketplaceRoutePath,
  isPublicWebLoginPath,
  isWorkspacePagePath,
  isWorkspaceProtectedPath,
} from '@/lib/workspace-access'
import { buildPointMapScene } from '@/test-utils/pointmap-fixtures'
import type { User } from '@/payload-types'

const CANARY = {
  contactName: '林秘密',
  contactPhone: '13800138999',
  contactWechat: 'wx_secret_homeowner_787',
  address: '静安区秘密路 88 弄 12 号 502 室',
  partnerPhone: '13911112222',
  partnerWechat: 'wx_secret_partner_787',
  platformFeeYuan: 488,
  sheetUrl: '/api/media/file/secret-owner-plan.png',
}

const mem = vi.hoisted(() => ({
  projects: new Map<string, Record<string, unknown>>(),
  orders: new Map<string, Record<string, unknown>>(),
  partners: new Map<string, Record<string, unknown>>(),
  bids: new Map<string, Record<string, unknown>>(),
  seq: 1,
}))

function applySelect(doc: Record<string, unknown>, select?: Record<string, unknown>) {
  if (!select) return { ...doc }
  const out: Record<string, unknown> = { id: doc.id }
  for (const [k, v] of Object.entries(select)) {
    if (v === true && k in doc) out[k] = doc[k]
  }
  return out
}

function matchWhere(doc: Record<string, unknown>, where?: Record<string, unknown>): boolean {
  if (!where) return true
  if (Array.isArray(where.and)) {
    return (where.and as Record<string, unknown>[]).every((sub) => matchWhere(doc, sub))
  }
  for (const [field, cond] of Object.entries(where)) {
    if (!cond || typeof cond !== 'object') continue
    const c = cond as Record<string, unknown>
    const val = doc[field]
    if ('equals' in c && String(val ?? '') !== String(c.equals ?? '')) return false
    if ('contains' in c && !String(val ?? '').includes(String(c.contains ?? ''))) return false
    if ('in' in c && Array.isArray(c.in) && !c.in.map(String).includes(String(val ?? '')))
      return false
    if ('greater_than_equal' in c && Number(val ?? -Infinity) < Number(c.greater_than_equal))
      return false
    if ('less_than_equal' in c && Number(val ?? Infinity) > Number(c.less_than_equal)) return false
  }
  return true
}

const storeOf = (col: string) =>
  col === 'projects'
    ? mem.projects
    : col === 'install-orders'
      ? mem.orders
      : col === 'service-partners'
        ? mem.partners
        : col === 'install-bids'
          ? mem.bids
          : null

const mockPayload = vi.hoisted(() => ({
  findByID: vi.fn(
    async ({
      collection,
      id,
      select,
    }: {
      collection: string
      id: string
      select?: Record<string, unknown>
    }) => {
      const doc = storeOf(collection)?.get(String(id))
      return doc ? applySelect(doc, select) : null
    },
  ),
  find: vi.fn(
    async ({
      collection,
      where,
      select,
    }: {
      collection: string
      where?: Record<string, unknown>
      select?: Record<string, unknown>
    }) => {
      const store = storeOf(collection)
      if (!store) return { docs: [] }
      const docs = [...store.values()]
        .filter((d) => matchWhere(d, where))
        .map((d) => applySelect(d, select))
      return { docs }
    },
  ),
  create: vi.fn(
    async ({ collection, data }: { collection: string; data: Record<string, unknown> }) => {
      const store = storeOf(collection)
      const id = `${collection}-${mem.seq++}`
      const now = '2026-12-21T00:00:00.000Z'
      const doc = { id, ...data, createdAt: now, updatedAt: now }
      store?.set(id, doc)
      return { ...doc }
    },
  ),
  update: vi.fn(
    async ({
      collection,
      id,
      data,
    }: {
      collection: string
      id: string
      data: Record<string, unknown>
    }) => {
      const store = storeOf(collection)
      const prev = store?.get(String(id))
      if (!prev) throw new Error('Not found')
      const next = { ...prev, ...data, updatedAt: '2026-12-21T01:00:00.000Z' }
      store?.set(String(id), next)
      return { ...next }
    },
  ),
}))

vi.mock('@/lib/payload', () => ({ getPayloadClient: vi.fn(async () => mockPayload) }))

import {
  buildMaskedOrderSnapshot,
  createInstallOrderForOwner,
  getOwnerInstallOrderById,
  getPublicInstallOrderDetail,
  listOwnerInstallOrders,
  listPublicInstallOrders,
  submitInstallBidForPartner,
  updateOwnerInstallOrder,
  upsertPartnerApplication,
} from '@/lib/install-marketplace-server'

const userOwner = {
  id: 'u-owner',
  name: '业主林',
  email: 'owner@home.cn',
  status: 'active',
} as User
const userOther = {
  id: 'u-other',
  name: '陌生用户',
  email: 'other@test.cn',
  status: 'active',
} as User
const userPending = {
  id: 'u-pending',
  name: '待审师傅',
  email: 'pending@p.cn',
  status: 'active',
} as User
const userApproved = {
  id: 'u-approved',
  name: '认证师傅',
  email: 'ok@p.cn',
  status: 'active',
} as User
const userSuspended = {
  id: 'u-suspended',
  name: '暂停师傅',
  email: 'ban@p.cn',
  status: 'active',
} as User

function assertNoSecrets(value: unknown, label: string) {
  const serialized = JSON.stringify(value)
  for (const token of Object.values(CANARY).map(String)) {
    expect(serialized, `${label} 泄露敏感值 "${token}"`).not.toContain(token)
  }
  expect(serialized, `${label} 泄露字段名 contactPhone`).not.toContain('"contactPhone"')
  expect(serialized, `${label} 泄露字段名 contactWechat`).not.toContain('"contactWechat"')
  expect(serialized, `${label} 泄露字段名 contactName`).not.toContain('"contactName"')
  expect(serialized, `${label} 泄露字段名 platformFeeYuan`).not.toContain('"platformFeeYuan"')
}

describe('Issue #787 · L3 隐私隔离、集合权限、IDOR 防护与撮合闭环单测', () => {
  beforeEach(() => {
    mem.projects.clear()
    mem.orders.clear()
    mem.partners.clear()
    mem.bids.clear()
    mem.seq = 1
    vi.clearAllMocks()

    mem.projects.set('proj-1', {
      id: 'proj-1',
      name: '观云府三居',
      owner: 'u-owner',
      collaborators: [{ user: 'u-other', role: 'edit' }],
      community: '观云府',
      address: CANARY.address,
      pointMap: buildPointMapScene({
        sheetName: '1F 平面图',
        fileId: 'file-secret-1',
        mediaId: 'media-secret-1',
        imageUrl: CANARY.sheetUrl,
        areas: [[80, 80, 460, 360, 'living', '客厅']],
        points: [
          ['switch-2', 240, 200],
          ['curtain-track', 300, 120],
          ['smart-lock', 100, 320],
        ],
      }),
    })
  })

  it('Payload 集合与字段级权限：InstallOrders/ServicePartners/InstallBids 严守最小权限', () => {
    const adminCtx = { req: { user: { id: 'a1', collection: 'admins' } } }
    const ownerCtx = {
      req: { user: { id: 'u-owner', collection: 'users', status: 'active' } },
    }
    const otherCtx = {
      req: { user: { id: 'u-other', collection: 'users', status: 'active' } },
    }
    const anonCtx = { req: { user: null } }
    const adminReq = adminCtx as never
    const ownerReq = ownerCtx as never
    const anonReq = anonCtx as never

    // Collection-level access
    expect(InstallOrders.access?.read?.(anonReq)).toBe(false)
    expect(InstallOrders.access?.read?.(ownerReq)).toEqual({ owner: { equals: 'u-owner' } })
    expect(InstallOrders.access?.create?.(ownerReq)).toBe(false)
    expect(InstallOrders.access?.update?.(ownerReq)).toBe(false)
    expect(InstallOrders.access?.read?.(adminReq)).toBe(true)

    expect(ServicePartners.access?.read?.(anonReq)).toBe(false)
    expect(ServicePartners.access?.create?.(ownerReq)).toBe(false)
    expect(ServicePartners.access?.update?.(ownerReq)).toBe(false)

    expect(InstallBids.access?.read?.(ownerReq)).toBe(false)
    expect(InstallBids.access?.read?.(anonReq)).toBe(false)
    expect(InstallBids.access?.read?.(adminReq)).toBe(true)

    // Field-level privacy access
    const orderDoc = { owner: 'u-owner' }
    for (const fName of ['contactName', 'contactPhone', 'contactWechat']) {
      const f = InstallOrders.fields.find((x) => 'name' in x && x.name === fName) as {
        access?: { read?: (args: unknown) => unknown }
      }
      expect(f.access?.read?.({ ...adminCtx, doc: orderDoc })).toBe(true)
      expect(f.access?.read?.({ ...ownerCtx, doc: orderDoc })).toBe(true)
      expect(f.access?.read?.({ ...otherCtx, doc: orderDoc })).toBe(false)
      expect(f.access?.read?.({ ...anonCtx, doc: orderDoc })).toBe(false)
    }

    const approvalField = ServicePartners.fields.find(
      (x) => 'name' in x && x.name === 'approvalStatus',
    ) as { access?: { create?: (args: unknown) => unknown; update?: (args: unknown) => unknown } }
    expect(approvalField.access?.update?.(ownerReq)).toBe(false)
    expect(approvalField.access?.create?.(ownerReq)).toBe(false)
    expect(approvalField.access?.update?.(adminReq)).toBe(true)

    const feeField = InstallBids.fields.find(
      (x) => 'name' in x && x.name === 'platformFeeYuan',
    ) as { access?: { read?: (args: unknown) => unknown; update?: (args: unknown) => unknown } }
    expect(feeField.access?.read?.(ownerReq)).toBe(false)
    expect(feeField.access?.read?.(adminReq)).toBe(true)
    expect(feeField.access?.update?.(ownerReq)).toBe(false)
  })

  it('DTO 默认拒绝投影 & 几何快照脱敏：绝不泄露手机/微信/姓名/门牌/底图 URL/platformFeeYuan', () => {
    const snap = buildMaskedOrderSnapshot(mem.projects.get('proj-1')!.pointMap)
    expect(snap.pointCount).toBe(3)
    expect(snap.suggestedCategories).toEqual(
      expect.arrayContaining(['switches', 'curtain_tracks', 'locks']),
    )
    expect(JSON.stringify(snap)).not.toContain(CANARY.sheetUrl)
    expect(JSON.stringify(snap)).not.toContain('media-secret-1')
    expect(JSON.stringify(snap)).not.toContain(CANARY.address)

    const poisonedOrder = {
      id: 'ord-poison',
      project: 'proj-1',
      owner: 'u-owner',
      status: 'open',
      procurementMode: 'self_buy',
      installCategories: ['switches'],
      includeFirstCommissioning: true,
      warrantyPeriod: '1y',
      city: '上海',
      district: '浦东张江',
      areaSqm: 120,
      pointCount: 3,
      categorySummary: snap.categorySummary,
      maskedPointMapSnapshot: snap.maskedPointMapSnapshot,
      budgetYuan: 2800,
      expectedSchedule: '元旦后',
      notes: '周末可进场',
      contactName: CANARY.contactName,
      contactPhone: CANARY.contactPhone,
      contactWechat: CANARY.contactWechat,
      address: CANARY.address,
      platformFeeYuan: CANARY.platformFeeYuan,
      createdAt: '2026-12-21T00:00:00.000Z',
      updatedAt: '2026-12-21T00:00:00.000Z',
    }

    assertNoSecrets(projectPublicOrderSummary(poisonedOrder, 2), 'projectPublicOrderSummary')
    assertNoSecrets(projectPublicOrderDetail(poisonedOrder, 2, false), 'publicDetail(locked)')
    assertNoSecrets(projectPublicOrderDetail(poisonedOrder, 2, true), 'publicDetail(approved)')

    const ownerDto = projectOwnerOrder(poisonedOrder, '观云府三居', [])
    expect(ownerDto.contactPhone).toBe(CANARY.contactPhone)
    expect(JSON.stringify(ownerDto)).not.toContain('platformFeeYuan')

    const partnerBid = projectPartnerBid({
      id: 'bid-1',
      order: 'ord-poison',
      proposedPriceYuan: 2600,
      canFullManaged: true,
      message: '随时进场',
      status: 'submitted',
      platformFeeYuan: CANARY.platformFeeYuan,
    })
    expect(JSON.stringify(partnerBid)).not.toContain('platformFeeYuan')
    expect(JSON.stringify(partnerBid)).not.toContain(String(CANARY.platformFeeYuan))

    const partnerProfile = projectPartnerProfile({
      id: 'pt-1',
      companyOrName: '极客团队',
      cityList: ['上海'],
      ecosystems: ['aqara'],
      approvalStatus: 'pending',
      contactPhone: CANARY.partnerPhone,
      contactWechat: CANARY.partnerWechat,
    })
    expect(partnerProfile.approvalStatus).toBe('pending')
  })

  it('校验器严防越权字段注入：客户端无法自批 approved、无法自填 platformFeeYuan、无法越级改状态', () => {
    const pRes = validateServicePartnerInput({
      companyOrName: '测试团队',
      cityList: '上海、苏州',
      ecosystems: ['aqara', 'mijia'],
      contactPhone: '13900001111',
      approvalStatus: 'approved',
      user: 'u-victim',
    })
    expect(pRes.ok).toBe(true)
    if (pRes.ok) {
      expect('approvalStatus' in pRes.data).toBe(false)
      expect('user' in pRes.data).toBe(false)
    }

    const bRes = validateInstallBidInput({
      proposedPriceYuan: 2500,
      canFullManaged: true,
      message: '可以接单',
      platformFeeYuan: 0,
      status: 'selected',
      partner: 'other-partner',
    })
    expect(bRes.ok).toBe(true)
    if (bRes.ok) {
      expect('platformFeeYuan' in bRes.data).toBe(false)
      expect('status' in bRes.data).toBe(false)
      expect('partner' in bRes.data).toBe(false)
    }

    expect(validateInstallOrderPatch({ status: 'matched' }).ok).toBe(false)
    expect(validateInstallOrderPatch({ status: 'completed' }).ok).toBe(false)
    expect(validateInstallOrderPatch({ status: 'closed' }).ok).toBe(true)
    expect(
      validateInstallOrderInput({
        projectId: 'proj-1',
        procurementMode: 'self_buy',
        installCategories: ['switches'],
        city: '上海',
        district: '静安区',
        budgetYuan: -100,
        contactName: '林',
        contactPhone: '13800138000',
      }).ok,
    ).toBe(false)
  })

  it('完整端到端业务与越权闭环：发单 -> IDOR 拦截 -> 服务商入驻防自批 -> 未审拒标 403 -> 已审应标 0 泄露 -> 业主看脱敏报名', async () => {
    // 1. 协作者（非 owner）不能冒充业主为 proj-1 发单
    const collabTry = await createInstallOrderForOwner(userOther, {
      projectId: 'proj-1',
      procurementMode: 'self_buy',
      installCategories: ['switches', 'locks'],
      city: '上海',
      district: '浦东张江',
      budgetYuan: 2800,
      contactName: CANARY.contactName,
      contactPhone: CANARY.contactPhone,
    })
    expect(collabTry.ok).toBe(false)
    expect(collabTry.status).toBe(403)

    // 2. 业主本人合法发单
    const created = await createInstallOrderForOwner(userOwner, {
      projectId: 'proj-1',
      procurementMode: 'self_buy',
      installCategories: ['switches', 'locks'],
      includeFirstCommissioning: true,
      warrantyPeriod: '1y',
      city: '上海',
      district: '浦东张江',
      areaSqm: 128,
      budgetYuan: 2800,
      expectedSchedule: '下周末',
      notes: '自带工具',
      contactName: CANARY.contactName,
      contactPhone: CANARY.contactPhone,
      contactWechat: CANARY.contactWechat,
    })
    expect(created.ok).toBe(true)
    if (!created.ok) return
    const orderId = created.data.id

    // 3. IDOR 防护：陌生用户读/改他人需求单均返回 403
    expect((await getOwnerInstallOrderById(userOther, orderId)).status).toBe(403)
    expect((await updateOwnerInstallOrder(userOther, orderId, { budgetYuan: 500 })).status).toBe(
      403,
    )

    // 4. 公开大厅列表与未审核游客详情：0 隐私泄露且几何快照锁定
    const publicList = await listPublicInstallOrders({ city: '上海', procurementMode: 'self_buy' })
    expect(publicList).toHaveLength(1)
    assertNoSecrets(publicList, 'listPublicInstallOrders')

    const guestDetail = await getPublicInstallOrderDetail(orderId, null)
    expect(guestDetail.ok).toBe(true)
    if (guestDetail.ok) {
      expect(guestDetail.data.canBid).toBe(false)
      expect(guestDetail.data.order.canViewPlanSnapshot).toBe(false)
      expect(guestDetail.data.order.maskedPointMapSnapshot).toBeNull()
      assertNoSecrets(guestDetail.data, 'guestDetail')
    }

    // 5. 服务商申请入驻并试图自传 approvalStatus='approved' -> 服务端强制 pending！
    const applyPending = await upsertPartnerApplication(userPending, {
      companyOrName: '待审师傅团队',
      cityList: '上海',
      ecosystems: ['aqara'],
      contactPhone: CANARY.partnerPhone,
      approvalStatus: 'approved',
    })
    expect(applyPending.ok).toBe(true)
    if (applyPending.ok) expect(applyPending.data.approvalStatus).toBe('pending')

    // pending 服务商强行应标 -> 严格 403
    const pendingBid = await submitInstallBidForPartner(userPending, orderId, {
      proposedPriceYuan: 2600,
    })
    expect(pendingBid.ok).toBe(false)
    expect(pendingBid.status).toBe(403)

    // suspended 服务商更新资料或应标 -> 严格 403
    await upsertPartnerApplication(userSuspended, {
      companyOrName: '暂停师傅',
      cityList: '上海',
      ecosystems: ['mijia'],
      contactPhone: '13900009999',
    })
    const suspDoc = [...mem.partners.values()].find((p) => p.user === 'u-suspended')!
    suspDoc.approvalStatus = 'suspended'
    expect(
      (
        await upsertPartnerApplication(userSuspended, {
          companyOrName: '想解封',
          cityList: '上海',
          ecosystems: ['mijia'],
          contactPhone: '13900009999',
          approvalStatus: 'approved',
        })
      ).status,
    ).toBe(403)
    expect(
      (await submitInstallBidForPartner(userSuspended, orderId, { proposedPriceYuan: 2500 }))
        .status,
    ).toBe(403)

    // 6. 管理员审核通过 userApproved -> 可看 2D 几何脱敏快照并应标，但仍拿不到业主任何联系方式或手续费
    const okApply = await upsertPartnerApplication(userApproved, {
      companyOrName: '绿米认证张师傅',
      cityList: ['上海', '苏州'],
      ecosystems: ['aqara', 'apple_home'],
      experienceYears: 6,
      contactPhone: CANARY.partnerPhone,
      contactWechat: CANARY.partnerWechat,
    })
    expect(okApply.ok).toBe(true)
    const okDoc = [...mem.partners.values()].find((p) => p.user === 'u-approved')!
    okDoc.approvalStatus = 'approved'

    const approvedDetail = await getPublicInstallOrderDetail(orderId, userApproved)
    expect(approvedDetail.ok).toBe(true)
    if (approvedDetail.ok) {
      expect(approvedDetail.data.canBid).toBe(true)
      expect(approvedDetail.data.order.canViewPlanSnapshot).toBe(true)
      expect(approvedDetail.data.order.maskedPointMapSnapshot?.points).toHaveLength(3)
      assertNoSecrets(approvedDetail.data, 'approvedDetail')
    }

    const bidRes = await submitInstallBidForPartner(userApproved, orderId, {
      proposedPriceYuan: 2800,
      canFullManaged: true,
      message: '周六两位师傅上门，当天完工调试',
      platformFeeYuan: 99999,
      status: 'selected',
    })
    expect(bidRes.ok).toBe(true)
    if (bidRes.ok) {
      expect(bidRes.data.status).toBe('submitted')
      expect(JSON.stringify(bidRes.data)).not.toContain('platformFeeYuan')
    }

    // 模拟管理员在后台填入 platformFeeYuan=488 并确认撮合
    const storedBid = [...mem.bids.values()][0]!
    storedBid.platformFeeYuan = CANARY.platformFeeYuan

    // 业主查看自己的需求单 -> 看到服务商脱敏摘要（不含服务商手机/微信、不含 platformFeeYuan）
    const ownerList = await listOwnerInstallOrders(userOwner)
    expect(ownerList).toHaveLength(1)
    expect(ownerList[0]!.bids).toHaveLength(1)
    expect(ownerList[0]!.bids[0]!.partnerName).toBe('绿米认证张师傅')
    const ownerBidsJson = JSON.stringify(ownerList[0]!.bids)
    expect(ownerBidsJson).not.toContain(CANARY.partnerPhone)
    expect(ownerBidsJson).not.toContain(CANARY.partnerWechat)
    expect(ownerBidsJson).not.toContain('platformFeeYuan')
    expect(ownerBidsJson).not.toContain(String(CANARY.platformFeeYuan))

    // 未入驻业主应标被拒 403；即便业主同时是已认证服务商，也不能应标自己发布的单（400）
    expect(
      (await submitInstallBidForPartner(userOwner, orderId, { proposedPriceYuan: 2800 })).status,
    ).toBe(403)
    mem.partners.set('partner-owner', {
      id: 'partner-owner',
      user: userOwner.id,
      companyOrName: '业主兼师傅',
      cityList: ['上海'],
      ecosystems: ['aqara'],
      approvalStatus: 'approved',
    })
    expect(
      (await submitInstallBidForPartner(userOwner, orderId, { proposedPriceYuan: 2800 })).status,
    ).toBe(400)
  })

  it('路由门禁：/partners 与 /install-hall 允许网页直接访问与登录，/install-orders 归工作台，路径穿越严格拦截', () => {
    expect(isMarketplaceRoutePath('/partners')).toBe(true)
    expect(isMarketplaceRoutePath('/install-hall')).toBe(true)
    expect(isMarketplaceRoutePath('/install-hall/ord-123')).toBe(true)
    expect(isMarketplaceRoutePath('/install-hall/../projects')).toBe(false)
    expect(isPublicWebLoginPath('/partners')).toBe(true)
    expect(isPublicWebLoginPath('/install-hall/ord-1')).toBe(true)
    expect(isWorkspaceProtectedPath('/partners')).toBe(false)
    expect(isWorkspaceProtectedPath('/install-hall')).toBe(false)
    expect(isWorkspaceProtectedPath('/login', '?from=/partners')).toBe(false)
    expect(isWorkspaceProtectedPath('/login', '?from=/install-hall/ord-1')).toBe(false)
    expect(isWorkspaceProtectedPath('/login', '?from=/install-hall/../projects')).toBe(true)
    expect(isWorkspacePagePath('/install-orders')).toBe(true)
    expect(isWorkspaceProtectedPath('/install-orders')).toBe(true)
  })

  it('r2 安全收口：自由文本脱敏、owner 禁重开 closed 单、InstallBids 唯一索引、CSRF 与 API 不遮蔽 Payload 原生路径', async () => {
    // 1. 自由文本脱敏（手机号 / 邮箱 / 门牌 / 微信），不误伤正常户型描述（含「4室2厅」「3室1厅2卫」）
    const redacted = redactSensitiveFreeText(
      '主卧室 三室两厅 4室2厅 3室1厅2卫，联系 138-0013-8999 或邮箱 test.owner@example.com 或微信: wx_test_12345，地址 A栋 5栋3单元 1804室 1804室2厅 A502室1卫 12栋 502室 / A2幢 / 三单元',
    )
    expect(redacted).toContain('主卧室')
    expect(redacted).toContain('三室两厅')
    expect(redacted).toContain('4室2厅')
    expect(redacted).toContain('3室1厅2卫')
    expect(redacted).not.toContain('138-0013-8999')
    expect(redacted).not.toContain('test.owner@example.com')
    expect(redacted).not.toContain('wx_test_12345')
    expect(redacted).not.toContain('A栋')
    expect(redacted).not.toContain('5栋')
    expect(redacted).not.toContain('3单元')
    expect(redacted).not.toContain('1804室')
    expect(redacted).not.toContain('A502室')
    expect(redacted).not.toContain('12栋')
    expect(redacted).not.toContain('502室')
    expect(redacted).not.toContain('A2幢')
    expect(redacted).not.toContain('三单元')

    // 1a. 无前缀裸微信号（wx_ / vx_ / wxid_）同样脱敏，且不影响户型与普通英文单词
    const bareWechat = redactSensitiveFreeText(
      '4室2厅 备注: modern living room, wx_test / vx_1234 / wxid_abc123',
    )
    expect(bareWechat).toContain('4室2厅')
    expect(bareWechat).toContain('modern living room')
    expect(bareWechat).not.toContain('wx_test')
    expect(bareWechat).not.toContain('vx_1234')
    expect(bareWechat).not.toContain('wxid_abc123')
    expect(bareWechat).toContain('[微信号已隐藏]')

    // 1b. 同一服务商并发重复应标（Postgres 23505 / Drizzle cause.code = 23505）返回 409 而非 500
    mem.partners.set('partner-race', {
      id: 'partner-race',
      user: userApproved.id,
      companyOrName: '竞速测试服务商',
      cityList: ['上海'],
      ecosystems: ['mijia'],
      approvalStatus: 'approved',
    })
    mem.orders.set('ord-race', {
      id: 'ord-race',
      owner: userOwner.id,
      project: 'proj-owner',
      status: 'open',
      procurementMode: 'self_buy',
      installCategories: ['switches'],
      warrantyPeriod: '1y',
      city: '上海',
      district: '静安',
      budgetYuan: 2000,
      contactName: '林业主',
      contactPhone: CANARY.contactPhone,
      contactWechat: null,
    })
    const origCreate = mockPayload.create
    try {
      const dupErr = Object.assign(new Error('Failed query'), {
        cause: { code: '23505', message: 'duplicate key value violates unique constraint' },
      })
      mockPayload.create = vi.fn(async (args: any) => {
        if (args.collection === 'install-bids') throw dupErr
        return origCreate(args)
      })
      const raceRes = await submitInstallBidForPartner(userApproved, 'ord-race', {
        proposedPriceYuan: 2600,
      })
      expect(raceRes.ok).toBe(false)
      if (!raceRes.ok) expect(raceRes.status).toBe(409)

      // 1c. Payload 4 + db-postgres 把 unique(order_id, partner_id) 包装为 ValidationError(400) 时同样返回 409
      const payloadValErr = Object.assign(new Error('下面的字段是无效的： order_id, partner_id'), {
        name: 'ValidationError',
        status: 400,
        data: {
          errors: [
            { path: 'order', message: 'unique' },
            { path: 'partner', message: 'unique' },
          ],
        },
      })
      mockPayload.create = vi.fn(async (args: any) => {
        if (args.collection === 'install-bids') throw payloadValErr
        return origCreate(args)
      })
      const valRes = await submitInstallBidForPartner(userApproved, 'ord-race', {
        proposedPriceYuan: 2700,
      })
      expect(valRes.ok).toBe(false)
      if (!valRes.ok) expect(valRes.status).toBe(409)
    } finally {
      mockPayload.create = origCreate
      mem.partners.delete('partner-race')
      mem.orders.delete('ord-race')
    }

    // 2. 业主不能把已关闭的订单重新改回 open
    mem.orders.set('ord-closed', {
      id: 'ord-closed',
      owner: userOwner.id,
      project: 'proj-owner',
      status: 'closed',
      procurementMode: 'self_buy',
      installCategories: ['switches'],
      warrantyPeriod: '1y',
      city: '上海',
      district: '静安',
      budgetYuan: 2000,
      contactName: '林业主',
      contactPhone: CANARY.contactPhone,
      contactWechat: null,
    })
    const reopen = await updateOwnerInstallOrder(userOwner, 'ord-closed', { status: 'open' })
    expect(reopen.ok).toBe(false)
    if (!reopen.ok) expect(reopen.status).toBe(400)

    // 3. InstallBids 声明联合唯一索引
    expect(InstallBids.indexes).toEqual([{ fields: ['order', 'partner'], unique: true }])

    // 4. 不遮蔽 Payload 原生 /api/install-orders REST，且写路由均接入 rejectCrossOrigin
    const root = process.cwd()
    expect(existsSync(path.join(root, 'src/app/api/install-orders'))).toBe(false)
    for (const rel of [
      'src/app/api/my/install-orders/route.ts',
      'src/app/api/my/install-orders/[id]/route.ts',
      'src/app/api/partners/me/route.ts',
      'src/app/api/install-hall/[id]/bids/route.ts',
    ]) {
      const src = readFileSync(path.join(root, rel), 'utf8')
      expect(src, rel).toContain('rejectCrossOrigin(request)')
    }

    // 5. proxy matcher 覆盖 /install-orders，login-form 使用 isPublicWebLoginPath
    const proxySrc = readFileSync(path.join(root, 'src/proxy.ts'), 'utf8')
    expect(proxySrc).toContain("'/install-orders'")
    expect(proxySrc).toContain("'/install-orders/:path*'")
    const loginFormSrc = readFileSync(
      path.join(root, 'src/app/(frontend)/login/login-form.tsx'),
      'utf8',
    )
    expect(loginFormSrc).toContain('isPublicWebLoginPath(redirectTo)')
  })
})
