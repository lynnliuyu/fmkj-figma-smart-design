import { cache } from 'react'
import { redirect } from 'next/navigation'

import { relId } from '@/lib/access'
import { appAuth } from '@/lib/app-auth'
import { getCatalog } from '@/lib/cached-data'
import { redirectToLogin } from '@/lib/login-redirect'
import { projectCatalogToPlannerItems } from '@/lib/owner-planner-server'
import { getPayloadClient } from '@/lib/payload'
import { countScenePoints } from '@/lib/point-count'
import { BLANK_SHEET_FILE_ID, BLANK_SHEET_URL } from '@/lib/point-markers'
import { normalizeScene, sceneSheets, type StoredScene } from '@/lib/point-scene'
import { getProjectRole, parseShareConfig, type CollaboratorItem } from '@/lib/project-access'
import {
  buildEeveeProjectTwinPayload,
  resolveTwin3dShellForSheet,
  type EeveeProjectTwinPayload,
  type Twin3dQuoteSource,
} from '@/lib/twin3d-payload'

import {
  buildShareOverviewState,
  type OverviewCatalogProductInput,
  type OverviewQuoteItemInput,
} from './overview-summary'

/**
 * 项目板块共用的数据读取。用 React cache 去重：同一次请求里布局和页面只查一次。
 * 不读取点位图（只有点位页需要），列表和概览用自动统计的点位数。
 */
export const getProject = cache(async (id: string) => {
  const user = await appAuth.getCurrentUser()
  if (!user) return redirectToLogin()
  const payload = await getPayloadClient()
  const project = await payload
    .findByID({
      collection: 'projects',
      id,
      depth: 0,
      user,
      overrideAccess: false,
      select: {
        name: true,
        customerName: true,
        customerPhone: true,
        community: true,
        address: true,
        platform: true,
        budget: true,
        owner: true,
        collaborators: true,
        notes: true,
        needSummary: true,
        status: true,
        pointCount: true,
        archivedAt: true,
        updatedAt: true,
        finalQuote: true,
        proposalTemplate: true,
        shareConfig: true,
      },
    })
    .catch(() => null)

  const collabs =
    (project as unknown as { collaborators?: CollaboratorItem[] | null })?.collaborators ?? []
  const role = project
    ? getProjectRole({ owner: project.owner, collaborators: collabs }, user.id)
    : null

  // 若地址栏中的项目 ID 已失效或属于其他账号（例如切换了账号后从 ?from= 跳回旧项目地址），自动跳转到当前用户的首个可用项目或项目列表页，避免卡在 404
  if (!project || !role) {
    const ownProjects = await payload
      .find({
        collection: 'projects',
        where: { status: { not_equals: 'archived' } },
        sort: '-updatedAt',
        limit: 1,
        depth: 0,
        user,
        overrideAccess: false,
        select: { name: true },
      })
      .catch(() => null)
    const firstOwnId = ownProjects?.docs?.[0]?.id
    if (firstOwnId && String(firstOwnId) !== String(id)) {
      redirect(`/projects/${firstOwnId}/point-map`)
    }
    redirect('/projects')
  }

  // 早于「点位数」字段保存（或从旧数据导入）的项目还没有统计值：临时从点位图计算，下次保存点位图时写入
  if (project.pointCount == null) {
    const full = await payload
      .findByID({
        collection: 'projects',
        id,
        depth: 0,
        user,
        overrideAccess: false,
        select: { pointMap: true },
      })
      .catch(() => null)
    project.pointCount = countScenePoints(full?.pointMap)
  }
  const archived = project.status === 'archived'
  return {
    user,
    payload,
    project,
    role,
    collaboratorCount: collabs.length,
    archived,
    readOnly: archived || role === 'read',
  }
})

/** 项目的报价（新的在前）和合同。 */
export const getProjectDeals = cache(async (id: string) => {
  const { user, payload, project } = await getProject(id)
  const [quotes, contracts] = await Promise.all([
    payload.find({
      collection: 'quotes',
      where: { project: { equals: project.id } },
      sort: '-updatedAt',
      limit: 100,
      pagination: false,
      depth: 0,
      user,
      overrideAccess: false,
      select: {
        title: true,
        status: true,
        total: true,
        productTotal: true,
        feeTotal: true,
        discount: true,
        items: { id: true },
        fees: { id: true },
        updatedAt: true,
      },
    }),
    payload.find({
      collection: 'contracts',
      where: { project: { equals: project.id } },
      limit: 1,
      pagination: false,
      depth: 0,
      user,
      overrideAccess: false,
    }),
  ])
  return { quotes: quotes.docs, contract: contracts.docs[0] ?? null }
})

/**
 * 项目详情页总览专用的只读可视化聚合查询（与 layout / 报价 / 合同的轻量缓存查询解耦）：
 * - `pointMap`、`twin3d`、`defaultProducts` 与报价明细行均严格走 `overrideAccess: false` + 当前登录 `user`；
 * - 若项目已生成 3D 空间壳，在服务端一次性就地组装各楼层 `twinPayloadsBySheetId` 供总览页直接内嵌交互式 3D 视图（0 自动生成、0 扣积分）；
 * - 业主免登录分享状态（`shareConfig`）仅在 `getProject(id)` 已核验项目成员角色后读取，
 *   且在服务端立刻脱敏为布尔状态摘要，绝不向客户端透出 `token` 或 `passwordHash`。
 */
export const getProjectOverviewVisuals = cache(async (id: string) => {
  const [{ user, payload, project }, deals] = await Promise.all([
    getProject(id),
    getProjectDeals(id),
  ])

  const [visualDoc, quoteItemDocs, shareDoc, catalog] = await Promise.all([
    payload
      .findByID({
        collection: 'projects',
        id: project.id,
        depth: 0,
        user,
        overrideAccess: false,
        select: {
          pointMap: true,
          twin3d: true,
          defaultProducts: true,
        },
      })
      .catch(() => null),
    payload
      .find({
        collection: 'quotes',
        where: { project: { equals: project.id } },
        sort: '-updatedAt',
        limit: 100,
        pagination: false,
        depth: 0,
        user,
        overrideAccess: false,
        select: {
          title: true,
          status: true,
          updatedAt: true,
          items: {
            id: true,
            product: true,
            deviceType: true,
            name: true,
            shortName: true,
            sku: true,
            unit: true,
            price: true,
            quantity: true,
            pricePending: true,
          },
        },
      })
      .catch(() => ({ docs: [] })),
    payload
      .findByID({
        collection: 'projects',
        id: project.id,
        depth: 0,
        overrideAccess: true,
        select: {
          shareConfig: true,
        } as never,
      })
      .catch(() => null),
    getCatalog().catch(() => []),
  ])

  const quoteItemsById = new Map<string, readonly OverviewQuoteItemInput[]>()
  for (const doc of quoteItemDocs.docs) {
    const rows = Array.isArray(doc.items) ? (doc.items as OverviewQuoteItemInput[]) : []
    quoteItemsById.set(String(doc.id), rows)
  }

  const pointMap = (visualDoc as { pointMap?: unknown } | null)?.pointMap ?? null
  const twin3d = (visualDoc as { twin3d?: unknown } | null)?.twin3d ?? null
  const defaultProducts =
    (visualDoc as { defaultProducts?: unknown } | null)?.defaultProducts ?? null

  // 仅向总览外引线传递脱敏商品展示字段与纯布尔电商可达标记（绝不透出成本、底价或明文外链）
  const catalogProducts: OverviewCatalogProductInput[] = catalog.map((p) => ({
    id: p.id,
    name: p.name,
    shortName: p.shortName ?? null,
    sku: p.sku ?? null,
    deviceType: p.deviceType ?? null,
    status: p.status ?? 'active',
    brandName: p.brand?.name ?? null,
    imageUrl: p.image?.url ?? null,
    hasJdLink: Boolean(p.hasJdLink),
    hasTaobaoUrl: Boolean(p.hasTaobaoUrl),
    hasTaobaoTpwd: Boolean(p.hasTaobao),
  }))

  const twinPayloadsBySheetId: Record<string, EeveeProjectTwinPayload> = {}
  if (twin3d) {
    const normalized = normalizeScene(pointMap as Partial<StoredScene> | null | undefined)
    const realSheets = sceneSheets(normalized.elements, normalized.files).filter(
      (s) =>
        !s.missing &&
        Boolean(s.url) &&
        s.url !== BLANK_SHEET_URL &&
        s.fileId !== BLANK_SHEET_FILE_ID,
    )
    const availableSheetIds = realSheets.map((s) => s.id)
    const primarySheetId = availableSheetIds[0] ?? null
    const resolved3d = resolveTwin3dShellForSheet(twin3d, {
      availableSheetIds,
      primarySheetId,
    })

    const targetSheetIds =
      resolved3d.generatedSheetIds.length > 0
        ? resolved3d.generatedSheetIds
        : resolved3d.shell
          ? ['']
          : []

    if (targetSheetIds.length > 0) {
      const products = catalog.map((p) => ({
        id: p.id,
        name: p.name,
        sku: p.sku,
        deviceType: p.deviceType,
        status: p.status,
        price: p.price,
        brand: p.brand ? { name: p.brand.name } : null,
        image: p.image,
      }))
      const contractQuoteId = relId(deals.contract?.quote)
      const twinQuotes = quoteItemDocs.docs as unknown as Twin3dQuoteSource[]
      for (const sheetId of targetSheetIds) {
        const built = buildEeveeProjectTwinPayload({
          project: {
            id: String(project.id),
            name: project.name,
            community: project.community,
            platform: project.platform,
            pointMap,
            defaultProducts,
            finalQuote: project.finalQuote,
            twin3d,
          },
          products,
          quotes: twinQuotes,
          contractQuoteId,
          redactForShare: false,
          sheetId: sheetId || undefined,
        })
        if (built) {
          twinPayloadsBySheetId[sheetId] = built
        }
      }
    }
  }

  const rawShare = (shareDoc as { shareConfig?: unknown } | null)?.shareConfig
  // 与 /archive 页面严格同源：首次访问若尚未落库 shareConfig（缺少 token），
  // 按默认策略惰性生成并持久化，避免「总览显示未开启、点进方案交付页却显示已开启」状态撕裂。
  const shareConfig = parseShareConfig(rawShare)
  if (!rawShare || typeof (rawShare as { token?: unknown })?.token !== 'string') {
    await payload
      .update({
        collection: 'projects',
        id: project.id,
        data: { shareConfig } as never,
        overrideAccess: true,
        depth: 0,
      })
      .catch(() => null)
  }
  const plannerCatalog = projectCatalogToPlannerItems(catalog)
  return {
    pointMap,
    twin3d,
    defaultProducts,
    catalogProducts,
    plannerCatalog,
    twinPayloadsBySheetId,
    quoteItemsById,
    share: buildShareOverviewState(shareConfig),
    shareToken: shareConfig.token,
    shareEnabled: shareConfig.enabled !== false,
  }
})
