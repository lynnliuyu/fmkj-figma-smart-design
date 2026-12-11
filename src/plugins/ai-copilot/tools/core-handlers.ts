import { randomBytes } from 'node:crypto'

import { allStyles } from '@/documents/registry'
import { relId } from '@/lib/access'
import { getCatalog, getCompanyInfo, loadCatalog } from '@/lib/cached-data'
import {
  contractNumberPrefix,
  DEFAULT_CONTRACT_TERMS,
  DEFAULT_DURATION_DAYS,
  DEFAULT_PAYMENTS,
  DEFAULT_WARRANTY_MONTHS,
  isContractStatus,
  paymentPercentTotal,
} from '@/lib/contracts'
import { chargeAiCredits } from '@/lib/credit-charge'
import { deviceTypeOf, isDeviceType } from '@/lib/device-types'
import { getPayloadClient } from '@/lib/payload'
import { parseDefaults } from '@/lib/point-map-items'
import { DEFAULT_PLATFORM, isProjectPlatform } from '@/lib/projects'
import {
  applyQuoteItemEdits,
  QUOTE_STATUSES,
  type QuoteItemEdit,
  type QuoteStatus,
} from '@/lib/quotes'
import {
  saveQuoteInput,
  summarizePointMapForQuote,
  toQuoteItem,
} from '@/lib/services/quote-service'
import type { Project } from '@/payload-types'

import { IMAGE_MODELS, generateImage } from '../image-generation'
import { callVision, encodeImageForVision, extractJson } from '../vision'
import { refreshContextProject, type AiToolHandler } from './context'
import { floorPlanToolHandlers } from './floor-plan-handlers'
import { projectTwin3dToolHandlers } from './project-twin3d'
import {
  findUserProject,
  optStr,
  parseFeesArg,
  resolveProjectId,
  round2,
  toolError,
  trimStr,
} from './tool-helpers'

const parseQuoteStatus = (v: unknown): QuoteStatus | null =>
  v === 'confirmed'
    ? 'accepted'
    : QUOTE_STATUSES.some((s) => s.value === v)
      ? (v as QuoteStatus)
      : null

async function loadDocumentDefaults(ctx: Parameters<AiToolHandler>[1]) {
  if (!ctx.mcp) return getCompanyInfo(ctx.user.id)
  const defaults = await (
    await getPayloadClient()
  ).findGlobal({
    slug: 'company-settings',
    depth: 0,
    user: ctx.user,
    overrideAccess: false,
    select: { quoteNotes: true, contractTerms: true },
  })
  const profile = ctx.user.companyProfile
  if (!profile?.name?.trim()) return defaults
  return {
    quoteNotes: profile.quoteNotes,
    contractTerms: profile.contractTerms ?? defaults.contractTerms,
  }
}

export const coreToolHandlers: Record<string, AiToolHandler> = {
  ...projectTwin3dToolHandlers,
  ...floorPlanToolHandlers,

  async list_projects(args, ctx) {
    const switchId = trimStr(args.switchToProjectId, 64)
    if (switchId) {
      await refreshContextProject(ctx, switchId)
      if (ctx.project) {
        return {
          result: { switchedTo: ctx.project.project.name, projectId: ctx.projectId },
          summary: `已切换到项目「${ctx.project.project.name}」`,
          href: `/projects/${ctx.projectId}`,
          hrefLabel: '打开项目',
        }
      }
    }
    const payload = await getPayloadClient()
    const status = args.status === 'archived' || args.status === 'all' ? args.status : 'active'
    const q = trimStr(args.query, 100).toLowerCase()
    const res = await payload.find({
      collection: 'projects',
      ...(status !== 'all' ? { where: { status: { equals: status } } } : {}),
      sort: '-updatedAt',
      limit: 30,
      depth: 0,
      user: ctx.user,
      overrideAccess: false,
      select: {
        name: true,
        customerName: true,
        customerPhone: true,
        community: true,
        address: true,
        platform: true,
        budget: true,
        status: true,
        pointCount: true,
      },
    })
    const list = res.docs
      .filter((p) =>
        !q
          ? true
          : `${p.name} ${p.customerName ?? ''} ${p.community ?? ''} ${p.address ?? ''}`
              .toLowerCase()
              .includes(q),
      )
      .slice(0, 15)
      .map((p) => ({
        id: String(p.id),
        name: p.name,
        customerName: p.customerName ?? null,
        community: p.community ?? null,
        address: p.address ?? null,
        platform: p.platform ?? null,
        budget: p.budget ?? null,
        status: p.status,
        pointCount: p.pointCount ?? 0,
      }))
    return {
      result: { count: list.length, projects: list },
      summary: `查找到 ${list.length} 个项目`,
      href: '/projects',
      hrefLabel: '项目列表',
    }
  },

  async create_project(args, ctx) {
    const payload = await getPayloadClient()
    const platformRaw = trimStr(args.platform, 40)
    const platform = (
      isProjectPlatform(platformRaw) ? platformRaw : DEFAULT_PLATFORM
    ) as Project['platform']
    const budget =
      typeof args.budget === 'number' && Number.isFinite(args.budget) && args.budget >= 0
        ? Math.round(args.budget)
        : null

    const doc = await payload.create({
      collection: 'projects',
      data: {
        name: trimStr(args.name, 120),
        customerName: optStr(args.customerName, 60),
        customerPhone: optStr(args.customerPhone, 30),
        community: optStr(args.community, 80),
        address: optStr(args.address, 200),
        platform,
        budget,
        notes: optStr(args.notes, 2000),
        owner: ctx.user.id,
        status: 'active',
      },
      user: ctx.user,
      overrideAccess: false,
      depth: 0,
    })
    ctx.mutated = true
    await refreshContextProject(ctx, String(doc.id))
    return {
      result: {
        projectId: String(doc.id),
        name: doc.name,
        customerName: doc.customerName ?? null,
        community: doc.community ?? null,
        address: doc.address ?? null,
        platform: doc.platform ?? null,
        budget: doc.budget ?? null,
      },
      summary: `已创建项目「${doc.name}」`,
      href: `/projects/${doc.id}`,
      hrefLabel: '打开新项目',
    }
  },

  async update_project(args, ctx) {
    const targetId = resolveProjectId(args, ctx)
    if (!targetId) return toolError('没有指定或关联项目', '未指定项目')

    const patch: Record<string, unknown> = {}
    if (trimStr(args.name, 120)) patch.name = trimStr(args.name, 120)
    for (const [k, max] of [
      ['customerName', 60],
      ['customerPhone', 30],
      ['community', 80],
      ['address', 200],
      ['notes', 2000],
    ] as const) {
      if (typeof args[k] === 'string') patch[k] = optStr(args[k], max)
    }
    if (typeof args.platform === 'string' && isProjectPlatform(args.platform))
      patch.platform = args.platform
    if (typeof args.budget === 'number' && Number.isFinite(args.budget) && args.budget >= 0)
      patch.budget = Math.round(args.budget)
    if (args.status === 'active' || args.status === 'archived') patch.status = args.status

    const payload = await getPayloadClient()
    const updated = await payload.update({
      collection: 'projects',
      id: targetId,
      data: patch as never,
      user: ctx.user,
      overrideAccess: false,
      depth: 0,
    })
    ctx.mutated = true
    await refreshContextProject(ctx, String(updated.id))
    return {
      result: {
        projectId: String(updated.id),
        name: updated.name,
        status: updated.status,
        platform: updated.platform,
        budget: updated.budget,
      },
      summary: `已更新项目「${updated.name}」`,
      href: `/projects/${updated.id}`,
      hrefLabel: '查看项目',
    }
  },

  async search_products(args, ctx) {
    const catalog = await (ctx?.mcp ? loadCatalog(ctx.user) : getCatalog())
    const q = trimStr(args.query, 100).toLowerCase()
    const dt = trimStr(args.deviceType, 40)
    const brand = trimStr(args.brand, 60).toLowerCase()
    const platform = trimStr(args.platform, 40).toLowerCase()
    const maxPrice = typeof args.maxPrice === 'number' && args.maxPrice > 0 ? args.maxPrice : null

    const matched = catalog
      .filter((p) => {
        if ((p.status ?? 'active') !== 'active') return false
        if (dt && p.deviceType !== dt) return false
        if (brand && !(p.brand?.name ?? '').toLowerCase().includes(brand)) return false
        if (platform && !p.platforms.some((pl) => pl.toLowerCase().includes(platform))) return false
        if (maxPrice !== null && p.price > maxPrice) return false
        if (
          q &&
          !`${p.name} ${p.sku} ${p.brand?.name ?? ''} ${deviceTypeOf(p.deviceType ?? '')?.name ?? ''}`
            .toLowerCase()
            .includes(q)
        )
          return false
        return true
      })
      .slice(0, 15)
      .map((p) => ({
        id: p.id,
        name: p.name,
        sku: p.sku,
        brand: p.brand?.name ?? null,
        deviceType: p.deviceType,
        deviceTypeLabel: deviceTypeOf(p.deviceType ?? '')?.name ?? p.deviceType,
        platforms: p.platforms,
        price: p.price,
        unit: p.unit,
      }))

    return {
      result: { count: matched.length, products: matched },
      summary: `检索到 ${matched.length} 款产品`,
      href: '/products',
      hrefLabel: '打开产品库',
    }
  },

  async set_project_defaults(args, ctx) {
    if (!ctx.projectId) return toolError('没有关联项目', '未关联项目')
    const payload = await getPayloadClient()
    const project = await findUserProject(payload, ctx.projectId, ctx.user, {
      status: true,
      defaultProducts: true,
    })
    if (!project || project.status === 'archived')
      return toolError('项目不可用或已归档', '项目不可修改')

    const byId = new Map((await getCatalog()).map((p) => [p.id, p]))
    const defaults = parseDefaults(project.defaultProducts)
    const rawItems = Array.isArray(args.items)
      ? (args.items as { deviceType?: unknown; productId?: unknown }[])
      : []
    const updated: { deviceType: string; productName: string; price: number }[] = []

    for (const it of rawItems) {
      const dt =
        typeof it.deviceType === 'string' && isDeviceType(it.deviceType) ? it.deviceType : null
      const prod = typeof it.productId === 'string' ? byId.get(it.productId) : null
      if (!dt || !prod) continue
      defaults[dt] = prod.id
      updated.push({
        deviceType: deviceTypeOf(dt)?.name ?? dt,
        productName: prod.name,
        price: prod.price,
      })
    }
    if (!updated.length) return toolError('未匹配到有效的设备类型或产品 ID', '未更新型号')

    await payload.update({
      collection: 'projects',
      id: ctx.projectId,
      data: { defaultProducts: defaults },
      user: ctx.user,
      overrideAccess: false,
      depth: 0,
    })
    ctx.mutated = true
    await refreshContextProject(ctx, ctx.projectId)
    return {
      result: { updated },
      summary: `已更新 ${updated.length} 类设备的默认型号`,
      href: `/projects/${ctx.projectId}/point-map`,
      hrefLabel: '查看点位图',
    }
  },

  async get_project_details(_args, ctx) {
    if (!ctx.project || !ctx.projectId)
      return toolError('没有关联项目，请先新建或关联项目', '未关联项目')
    const payload = await getPayloadClient()
    const quotes = await payload.find({
      collection: 'quotes',
      where: { project: { equals: ctx.projectId } },
      sort: '-updatedAt',
      limit: 5,
      depth: 0,
      user: ctx.user,
      overrideAccess: false,
      select: {
        title: true,
        status: true,
        discount: true,
        total: true,
        items: true,
        fees: true,
        notes: true,
      },
    })
    const p = ctx.project.project
    return {
      result: {
        project: {
          id: ctx.projectId,
          name: p.name,
          customerName: p.customerName,
          customerPhone: p.customerPhone,
          community: p.community,
          address: p.address,
          platform: p.platform,
          budget: p.budget,
          roomCount: ctx.project.areas.length,
          url: `/projects/${ctx.projectId}`,
          totalPoints: ctx.project.points.length,
          pendingPoints: ctx.project.pending,
          equipmentTotal: ctx.project.total,
        },
        products: ctx.project.products.map((r) => ({
          deviceType: deviceTypeOf(r.deviceType)?.name ?? r.deviceType,
          name: r.product.name,
          brand: r.product.brand?.name ?? null,
          price: r.product.price,
          count: r.count,
          subtotal: r.subtotal,
          rooms: r.rooms,
        })),
        quotes: quotes.docs.map((q) => ({
          id: String(q.id),
          title: q.title,
          status: q.status,
          discount: q.discount,
          total: q.total,
          fees: q.fees ?? [],
          itemCount: (q.items ?? []).length,
          items: (q.items ?? []).map((r) => ({
            id: r.id ?? null,
            productId: relId(r.product) || null,
            name: r.name,
            shortName: r.shortName ?? null,
            sku: r.sku ?? null,
            unit: r.unit ?? null,
            price: r.price,
            quantity: r.quantity,
          })),
        })),
        contract: ctx.project.contract
          ? {
              id: String(ctx.project.contract.id),
              number: ctx.project.contract.number,
              amount: ctx.project.contract.amount,
              status: ctx.project.contract.status,
              payments: ctx.project.contract.payments ?? [],
            }
          : null,
      },
      summary: `读取了 ${ctx.project.products.length} 项设备与 ${quotes.docs.length} 份报价`,
      href: `/projects/${ctx.projectId}`,
      hrefLabel: '查看项目',
    }
  },

  async create_or_update_quote(args, ctx) {
    if (!ctx.projectId) return toolError('没有关联项目，请先新建或选择项目', '未关联项目')
    const payload = await getPayloadClient()
    const fees = Array.isArray(args.fees) ? parseFeesArg(args.fees) : undefined
    const quoteId = trimStr(args.quoteId, 64)
    const itemEdits = Array.isArray(args.items) ? (args.items as QuoteItemEdit[]) : []
    const removeItemIds = Array.isArray(args.removeItemIds)
      ? (args.removeItemIds as unknown[]).map((v) => trimStr(v, 64)).filter(Boolean)
      : []

    if ((itemEdits.length > 0 || removeItemIds.length > 0) && !quoteId)
      return toolError(
        '修改报价明细需要传 quoteId：先调用 get_project_details 查看该项目已有的报价单 id 与每行明细。',
        '缺少报价单 ID',
      )

    if (quoteId) {
      if (itemEdits.length > 0 || removeItemIds.length > 0) {
        const stored = await payload
          .findByID({
            collection: 'quotes',
            id: quoteId,
            depth: 0,
            user: ctx.user,
            overrideAccess: false,
            select: {
              title: true,
              status: true,
              discount: true,
              notes: true,
              fees: true,
              items: true,
            },
          })
          .catch(() => null)
        if (!stored) return toolError('报价不存在或已被删除', '报价不存在')
        const storedRows = (stored.items ?? []).map((r) => ({
          id: r.id ?? null,
          product: relId(r.product),
          deviceType: r.deviceType ?? null,
          image: relId(r.image),
          name: r.name ?? null,
          shortName: r.shortName ?? null,
          sku: r.sku ?? null,
          unit: r.unit ?? null,
          price: r.price ?? null,
          quantity: r.quantity ?? null,
        }))
        const merged = applyQuoteItemEdits(storedRows, itemEdits, removeItemIds)
        if (!merged.ok) return toolError(merged.error, '明细修改未生效')

        const title = trimStr(args.title, 120) || stored.title || ''
        const status = parseQuoteStatus(args.status) ?? stored.status ?? 'draft'
        const discount =
          typeof args.discount === 'number' && args.discount >= 0
            ? round2(args.discount)
            : (stored.discount ?? 0)
        const notes =
          typeof args.notes === 'string' ? trimStr(args.notes, 2000) : (stored.notes ?? '')
        const nextFees =
          fees ?? (stored.fees ?? []).map((f) => ({ name: f.name ?? '', amount: f.amount ?? 0 }))

        const saved = await saveQuoteInput(
          ctx.user,
          quoteId,
          { title, status, discount, notes, fees: nextFees, items: merged.items as never },
          { enforceCatalogAccess: ctx.mcp },
        )
        if (!saved.ok) return toolError(saved.error, '明细修改未生效')

        ctx.mutated = true
        await refreshContextProject(ctx, ctx.projectId)
        return {
          result: {
            quoteId,
            title,
            status,
            total: saved.total,
            changedRows: itemEdits.filter((e) => e?.id).length,
            addedRows: itemEdits.filter((e) => !e?.id).length,
            removedRows: removeItemIds.length,
          },
          summary: `已更新报价明细（合计 ¥${saved.total}）`,
          href: `/projects/${ctx.projectId}/quotes/${quoteId}`,
          hrefLabel: '查看报价单',
        }
      }

      const patch: Record<string, unknown> = {}
      if (trimStr(args.title, 60)) patch.title = trimStr(args.title, 60)
      const nextStatus = parseQuoteStatus(args.status)
      if (nextStatus) patch.status = nextStatus
      if (typeof args.discount === 'number' && args.discount >= 0)
        patch.discount = round2(args.discount)
      if (fees !== undefined) patch.fees = fees
      if (typeof args.notes === 'string') patch.notes = optStr(args.notes, 2000)

      const updated = await payload.update({
        collection: 'quotes',
        id: quoteId,
        data: patch as never,
        user: ctx.user,
        overrideAccess: false,
        depth: 0,
      })
      ctx.mutated = true
      await refreshContextProject(ctx, ctx.projectId)
      return {
        result: {
          quoteId: String(updated.id),
          title: updated.title,
          status: updated.status,
          total: updated.total,
          discount: updated.discount,
        },
        summary: `已更新「${updated.title}」（合计 ¥${updated.total}）`,
        href: `/projects/${ctx.projectId}/quotes/${updated.id}`,
        hrefLabel: '查看报价单',
      }
    }

    const project = await findUserProject(payload, ctx.projectId, ctx.user, {
      name: true,
      status: true,
      platform: true,
      pointMap: true,
      defaultProducts: true,
    })
    if (!project) return toolError('项目不存在或无权限', '项目不可用')
    if (project.status === 'archived') return toolError('项目已归档，不能新建报价', '项目已归档')

    const catalog = await (ctx.mcp ? loadCatalog(ctx.user) : getCatalog())
    const { summary, entries } = summarizePointMapForQuote(
      project.pointMap,
      project.defaultProducts,
      project.platform,
      catalog,
      'all',
    )
    const items = entries.map(({ p, row }) => toQuoteItem(p, row.deviceType, row.count))
    if (items.length === 0) {
      return {
        result: {
          error:
            '当前项目还没有已选型的点位。请先添加图纸或规划点位，再用智能选型配置型号后生成报价。',
        },
        summary: '点位尚未选型',
        href: `/projects/${ctx.projectId}/point-map`,
      }
    }

    const [company, existing] = await Promise.all([
      loadDocumentDefaults(ctx),
      payload.count({
        collection: 'quotes',
        where: { project: { equals: ctx.projectId } },
        user: ctx.user,
        overrideAccess: false,
      }),
    ])
    const title = trimStr(args.title, 60) || `报价 ${existing.totalDocs + 1}`
    const discount =
      typeof args.discount === 'number' && args.discount >= 0 ? round2(args.discount) : 0
    const notes = trimStr(args.notes, 2000) || (company.quoteNotes ?? null)
    const status = parseQuoteStatus(args.status) ?? 'draft'

    const quote = await payload.create({
      collection: 'quotes',
      data: { title, project: ctx.projectId, status, items, fees: fees ?? [], discount, notes },
      user: ctx.user,
      overrideAccess: false,
      depth: 0,
    })
    ctx.mutated = true
    await refreshContextProject(ctx, ctx.projectId)
    return {
      result: {
        quoteId: String(quote.id),
        title: quote.title,
        status: quote.status,
        itemCount: items.length,
        pendingPoints: summary.pendingTotal,
        total: quote.total,
      },
      summary: `已生成「${quote.title}」（合计 ¥${quote.total}）`,
      href: `/projects/${ctx.projectId}/quotes/${quote.id}`,
      hrefLabel: '打开报价单',
    }
  },

  async create_or_update_contract(args, ctx) {
    if (!ctx.projectId) return toolError('没有关联项目，请先新建或选择项目', '未关联项目')
    const payload = await getPayloadClient()
    const [project, existingContracts, quotesRes, company] = await Promise.all([
      findUserProject(payload, ctx.projectId, ctx.user),
      payload.find({
        collection: 'contracts',
        where: { project: { equals: ctx.projectId } },
        limit: 1,
        depth: 0,
        user: ctx.user,
        overrideAccess: false,
      }),
      payload.find({
        collection: 'quotes',
        where: { project: { equals: ctx.projectId } },
        sort: '-updatedAt',
        limit: 5,
        depth: 0,
        user: ctx.user,
        overrideAccess: false,
      }),
      loadDocumentDefaults(ctx),
    ])
    if (!project) return toolError('项目不存在或无权限', '项目不可用')

    let contract = existingContracts.docs[0] ?? null
    const targetQuoteId = trimStr(args.quoteId, 64) || null
    const quote =
      (targetQuoteId ? quotesRes.docs.find((q) => String(q.id) === targetQuoteId) : null) ??
      quotesRes.docs[0] ??
      null

    if (!contract) {
      if (!quote) {
        return {
          result: {
            error: '该项目还没有报价单，请先调用 create_or_update_quote 生成报价单后再创建合同',
          },
          summary: '缺少报价单',
          href: `/projects/${ctx.projectId}/quotes`,
        }
      }
      contract = await payload.create({
        collection: 'contracts',
        data: {
          ...(ctx.mcp
            ? { number: contractNumberPrefix() + '-M' + randomBytes(10).toString('hex') }
            : {}),
          project: project.id,
          quote: quote.id,
          status: 'draft',
          amount: quote.total ?? 0,
          customerName: project.customerName ?? null,
          customerPhone: project.customerPhone ?? null,
          address: [project.community, project.address].filter(Boolean).join(' ') || null,
          durationDays: DEFAULT_DURATION_DAYS,
          warrantyMonths: DEFAULT_WARRANTY_MONTHS,
          payments: DEFAULT_PAYMENTS.map((p) => ({
            name: p.name,
            percent: p.percent,
            received: false,
          })),
          terms: company.contractTerms?.trim() || DEFAULT_CONTRACT_TERMS,
        } as never,
        user: ctx.user,
        overrideAccess: false,
        depth: 0,
      })
    }

    const patch: Record<string, unknown> = {}
    if (contract.status !== 'signed') {
      if (typeof args.amount === 'number' && args.amount >= 0) patch.amount = round2(args.amount)
      if (
        typeof args.durationDays === 'number' &&
        args.durationDays >= 1 &&
        args.durationDays <= 365
      )
        patch.durationDays = Math.round(args.durationDays)
      if (
        typeof args.warrantyMonths === 'number' &&
        args.warrantyMonths >= 0 &&
        args.warrantyMonths <= 120
      )
        patch.warrantyMonths = Math.round(args.warrantyMonths)
      if (trimStr(args.terms, 5000)) patch.terms = trimStr(args.terms, 5000)
      if (Array.isArray(args.payments) && args.payments.length > 0 && args.payments.length <= 6) {
        const parsed = (
          args.payments as { name?: unknown; percent?: unknown; received?: unknown }[]
        )
          .map((p) => ({
            name: trimStr(p.name, 40),
            percent: typeof p.percent === 'number' ? round2(p.percent) : 0,
            received: Boolean(p.received),
          }))
          .filter((p) => p.name && p.percent >= 0 && p.percent <= 100)
        if (parsed.length && Math.abs(paymentPercentTotal(parsed) - 100) < 0.01)
          patch.payments = parsed
      }
    } else if (Array.isArray(args.payments)) {
      const receivedFlags = (args.payments as { received?: unknown }[]).map((p) =>
        Boolean(p?.received),
      )
      patch.payments = (contract.payments ?? []).map((p, i) => ({
        id: p.id,
        name: p.name,
        percent: p.percent,
        received: receivedFlags[i] ?? Boolean(p.received),
      }))
    }
    if (isContractStatus(args.status) && args.status !== contract.status) {
      patch.status = args.status
      if (args.status === 'signed') patch.signedAt = new Date().toISOString()
    }

    if (Object.keys(patch).length > 0) {
      contract = await payload.update({
        collection: 'contracts',
        id: contract.id,
        data: patch as never,
        user: ctx.user,
        overrideAccess: false,
        depth: 0,
      })
    }

    ctx.mutated = true
    await refreshContextProject(ctx, ctx.projectId)
    return {
      result: {
        contractId: String(contract.id),
        number: contract.number,
        status: contract.status,
        amount: contract.amount,
        durationDays: contract.durationDays,
        warrantyMonths: contract.warrantyMonths,
        payments: contract.payments ?? [],
      },
      summary: `合同「${contract.number}」（¥${contract.amount}，${contract.status === 'signed' ? '已签订' : '草稿'}）`,
      href: `/projects/${ctx.projectId}/contract`,
      hrefLabel: '打开合同页',
    }
  },

  async get_document_links(args, ctx) {
    if (!ctx.projectId || !ctx.project) return toolError('没有关联项目', '未关联项目')
    const style = allStyles().find((item) => item.id === args.style)?.id ?? 'qixu'
    const template = trimStr(args.template, 80) || 'qixu'
    const pid = ctx.projectId
    const qid = ctx.project.quote ? String(ctx.project.quote.id) : null
    const cid = ctx.project.contract ? String(ctx.project.contract.id) : null
    const links = {
      plans: `/print/projects/${pid}/plans?style=${style}`,
      checklist: `/print/projects/${pid}/checklist?style=${style}`,
      proposalQixu: `/print/projects/${pid}/proposal?${new URLSearchParams({ template })}`,
      quote: qid ? `/print/quotes/${qid}?style=${style}` : null,
      contract: cid ? `/print/contracts/${cid}?style=${style}` : null,
      archive: `/projects/${pid}/archive`,
    }
    return {
      result: { project: ctx.project.project.name, style, links },
      summary: `已生成「${ctx.project.project.name}」的文档打印链接`,
      href: `/projects/${pid}/archive`,
      hrefLabel: '打开项目归档与文档页',
    }
  },

  async generate_image(args, ctx) {
    const userPrompt = typeof args.prompt === 'string' ? args.prompt.trim() : ''
    if (!userPrompt) throw new Error('请提供图片描述')
    if (userPrompt.length > 2000) throw new Error('图片描述最多 2000 字')
    const model = IMAGE_MODELS[0]
    const size =
      typeof args.size === 'string' && (model.sizes as readonly string[]).includes(args.size)
        ? args.size
        : model.sizes[0]
    const payload = await getPayloadClient()
    const fresh = await payload.findByID({
      collection: 'users',
      id: ctx.user.id,
      depth: 0,
      overrideAccess: true,
      select: { aiCredits: true },
    })
    if ((fresh.aiCredits ?? 0) < model.cost)
      throw new Error(`积分不足，本模型需要 ${model.cost} 积分`)

    const wantsReference =
      (ctx.images?.length ?? 0) > 0 &&
      (args.useAttachedImage === true ||
        (args.useAttachedImage !== false &&
          /参考|这张|上传的|按照这|根据这|照着|基于/.test(userPrompt)))
    const reference = wantsReference ? ctx.images![0] : null
    let finalPrompt = userPrompt
    let referenceNote: string | null = null
    if (reference && ctx.visionModels?.length) {
      ctx.notify?.('视觉模型正在理解参考图…')
      const res = await callVision({
        images: [reference.dataUrl],
        system: '你是室内设计与 AI 绘图提示词专家，只描述参考图里能确认的内容。',
        prompt: [
          `用户想参考这张图生成图片，需求：「${userPrompt}」。`,
          '先理解参考图（空间类型、布局与构图、视角、风格、材质色调、灯光、关键家具与智能设备）；若参考图是户型平面图，则把它理解为对应户型的室内空间。',
          '再写一段给文生图模型的中文提示词（220 字以内）：保留参考图的空间布局与视角，融入用户需求，写清风格、材质、光线与镜头，不要出现文字水印。',
          '只返回 JSON：{"prompt":"...","reference":"一句话概括参考图"}',
        ].join('\n'),
        models: ctx.visionModels,
        recordUsage: ctx.recordUsage,
        maxTokens: 800,
        timeoutMs: 45_000,
      })
      if (res) {
        const parsed = extractJson<{ prompt?: string; reference?: string }>(res.text)
        if (parsed?.prompt?.trim()) finalPrompt = parsed.prompt.trim().slice(0, 1800)
        referenceNote = parsed?.reference?.trim() || null
      }
    }

    ctx.notify?.('正在生成图片…')
    const image = await generateImage({
      prompt: finalPrompt,
      model: model.id as never,
      size,
      userId: ctx.user.id,
      referenceImage: reference?.dataUrl ?? null,
    })
    const balance = await chargeAiCredits(payload, {
      user: ctx.user.id,
      delta: -model.cost,
      reason: `AI 生图 · ${model.name} · ${userPrompt.slice(0, 40)}`,
    })

    let qa: { score?: number; caption?: string; issues?: string[] } | null = null
    if (ctx.visionModels?.length) {
      ctx.notify?.('视觉模型正在质检生成结果…')
      const generated = await encodeImageForVision(image.buffer, {
        maxSide: 1024,
        quality: 82,
      }).catch(() => null)
      const res = generated
        ? await callVision({
            images: [generated],
            prompt: `请对照需求检查这张 AI 生成的图片。需求：「${userPrompt}」。只返回 JSON：{"score":0到10的整数,"caption":"30字以内描述画面","issues":["与需求不符或明显瑕疵（畸形、乱码文字、透视错误等），没有则为空数组"]}`,
            models: ctx.visionModels,
            recordUsage: ctx.recordUsage,
            maxTokens: 400,
            timeoutMs: 40_000,
          })
        : null
      const parsed = res
        ? extractJson<{ score?: unknown; caption?: unknown; issues?: unknown }>(res.text)
        : null
      if (parsed) {
        const score = Math.round(Number(parsed.score))
        qa = {
          score: Number.isFinite(score) ? Math.min(10, Math.max(0, score)) : undefined,
          caption: typeof parsed.caption === 'string' ? parsed.caption.slice(0, 60) : undefined,
          issues: Array.isArray(parsed.issues)
            ? parsed.issues.filter((x): x is string => typeof x === 'string').slice(0, 5)
            : [],
        }
      }
    }
    return {
      result: {
        mediaId: image.mediaId,
        url: image.url,
        width: image.width,
        height: image.height,
        model: image.model,
        cost: model.cost,
        balance,
        promptUsed: finalPrompt,
        referenceUsed: Boolean(reference),
        referenceSummary: referenceNote,
        visionQa: qa,
        tip:
          qa && (qa.score ?? 10) < 7
            ? '视觉质检分偏低，建议向用户说明问题并提供重新生成的选项'
            : undefined,
      },
      summary: `已生成图片（${model.cost} 积分${reference ? ' · 参考上传图片' : ''}${qa?.score != null ? ` · 视觉质检 ${qa.score}/10` : ''}${balance != null ? ` · 余额 ${balance}` : ''}）`,
      href: image.url,
      hrefLabel: '查看图片',
      imageUrl: image.url,
    }
  },
}
