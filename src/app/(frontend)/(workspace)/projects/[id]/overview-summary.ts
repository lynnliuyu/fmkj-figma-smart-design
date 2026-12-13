import type { PlanArea, PlanPoint } from '@/components/plan-figure'
import { resolveFinalQuote, type FinalQuoteSource } from '@/lib/deliverables'
import { categoryOfType, DEVICE_CATEGORIES, type CategorySlug } from '@/lib/device-types'
import { readSheetBackdropMeta } from '@/lib/floorplan-backdrop'
import { isMcpFloorMediaOwnedByProject, MCP_FLOOR_PREFIX } from '@/lib/mcp-floor-media'
import { BLANK_SHEET_FILE_ID, BLANK_SHEET_URL } from '@/lib/point-markers'
import {
  normalizeScene,
  planAreaOf,
  sceneAreas,
  scenePoints,
  sceneSheets,
  type StoredScene,
} from '@/lib/point-scene'
import { projectDisplayName, quoteShortTitle } from '@/lib/project-name'
import { fmtDate } from '@/lib/projects'
import {
  formatQuoteTotalDisplay,
  isEmptyDraftQuote,
  isPendingQuotePrice,
  quoteStatusLabel,
  quoteStatusVariant,
} from '@/lib/quotes'
import { SHEET } from '@/lib/sheet-spec'
import { resolveTwin3dShellForSheet } from '@/lib/twin3d-store'

const MEDIA_FILE_PREFIX = '/api/media/file/'

function extractSafeMediaFilename(rawUrl: string): string | null {
  const pathname = rawUrl.split(/[?#]/, 1)[0] ?? ''
  if (!pathname.startsWith(MEDIA_FILE_PREFIX)) return null
  const encoded = pathname.slice(MEDIA_FILE_PREFIX.length)
  if (!encoded) return null
  let decoded: string
  try {
    decoded = decodeURIComponent(encoded)
  } catch {
    return null
  }
  if (
    !decoded ||
    decoded.includes('/') ||
    decoded.includes('\\') ||
    decoded.includes('\0') ||
    decoded === '.' ||
    decoded === '..' ||
    decoded.includes('..')
  ) {
    return null
  }
  return decoded
}

function isShareExpiredAt(expiresAt: string | null): boolean {
  if (!expiresAt) return false
  const t = Date.parse(expiresAt)
  return !Number.isFinite(t) || t <= Date.now()
}

export type OverviewShareStatus = 'off' | 'public' | 'password' | 'expired'

export type OverviewShareState = {
  status: OverviewShareStatus
  active: boolean
  hasPassword: boolean
  expired: boolean
  label: string
  detail: string
}

export type OverviewFloorSheet = {
  id: string
  name: string
  floorTag: string
  url: string | null
  width: number
  height: number
  mmPerUnit: number | null
  hasTwin3d: boolean
  pointCount: number
  areaCount: number
  points: PlanPoint[]
  areas: PlanArea[]
  topSystems: { slug: CategorySlug; name: string; count: number; color: string }[]
}

export type OverviewRoomStat = {
  id: string
  name: string
  floorTag: string | null
  sheetId: string | null
  pointCount: number
  sharePercent: number
}

export type OverviewSystemStat = {
  slug: CategorySlug
  name: string
  code: string
  color: string
  count: number
  sharePercent: number
}

export type OverviewQuoteRow = {
  id: string
  title: string
  status: string
  statusLabel: string
  statusVariant: 'neutral' | 'warning' | 'success'
  isFinal: boolean
  isEmptyDraft: boolean
  total: number
  totalDisplay: string
  pendingPriceCount: number
  updatedLabel: string
}

export type OverviewWorkflowStepKey = 'floorplan' | 'points' | 'quote' | 'twin3d' | 'delivery'

export type OverviewWorkflowStep = {
  key: OverviewWorkflowStepKey
  index: number
  title: string
  detail: string
  href: string
  state: 'done' | 'current' | 'upcoming'
}

export type OverviewNextAction = {
  headline: string
  ctaLabel: string
  href: string
}

export type ProjectVisualOverview = {
  floors: OverviewFloorSheet[]
  floorCount: number
  roomCount: number
  pointCount: number
  unassignedPointCount: number
  rooms: OverviewRoomStat[]
  systems: OverviewSystemStat[]
  quotes: {
    count: number
    primary: OverviewQuoteRow | null
    primarySource: FinalQuoteSource | null
    recent: OverviewQuoteRow[]
  }
  twin3d: {
    enabled: boolean
    totalFloors: number
    readyFloors: number
  }
  contract: {
    status: 'none' | 'draft' | 'signed'
    label: string
    number: string | null
    amount: number | null
  }
  share: OverviewShareState
  workflow: {
    steps: OverviewWorkflowStep[]
    completedCount: number
    totalCount: number
    nextAction: OverviewNextAction
  }
}

export type OverviewQuoteItemInput = {
  id?: string | null
  name?: string | null
  sku?: string | null
  price?: number | null
  pricePending?: boolean | null
}

export type OverviewQuoteInput = {
  id: string | number
  title?: string | null
  status?: string | null
  total?: number | null
  productTotal?: number | null
  feeTotal?: number | null
  discount?: number | null
  items?: readonly OverviewQuoteItemInput[] | null
  fees?: readonly unknown[] | null
  updatedAt?: string | null
}

export type OverviewContractInput = {
  id: string | number
  status?: string | null
  number?: string | null
  amount?: number | null
  quote?: unknown
} | null

function floorTagFromSheetName(name: string, index: number): string {
  const trimmed = name.trim()
  const floorNum = /(?:^|\s)([B]?\d+[F层])(?:\s|$)/i.exec(trimmed)
  if (floorNum?.[1]) return floorNum[1].toUpperCase()
  if (/地下|负一|B1/i.test(trimmed)) return 'B1'
  if (/一层|一楼|首层|1F/i.test(trimmed)) return '1F'
  if (/二层|二楼|2F/i.test(trimmed)) return '2F'
  if (/三层|三楼|3F/i.test(trimmed)) return '3F'
  if (/四层|四楼|4F/i.test(trimmed)) return '4F'
  if (/阁楼|顶层|屋顶/i.test(trimmed)) return '顶层'
  if (trimmed.length <= 6) return trimmed || `${index + 1}F`
  return `${index + 1}F`
}

/**
 * 严格校验概览底图预览 URL，杜绝跨项目私有 `mcp-floor-*` 越权与非法协议：
 * - 允许内置 `/demo-plans/...` 与受权同源 `/api/media/file/...`（私有 `mcp-floor-*` 必须归属当前项目）；
 * - 允许合法 `data:image/...` 历史内联图；其余一律阻断返回 `null`。
 */
export function sanitizeOverviewSheetUrl(
  rawUrl: string | null | undefined,
  projectId: string,
): string | null {
  if (typeof rawUrl !== 'string') return null
  const trimmed = rawUrl.trim()
  if (!trimmed || trimmed === BLANK_SHEET_URL) return null
  if (trimmed.startsWith('/demo-plans/')) {
    return trimmed.includes('..') ? null : trimmed
  }
  if (trimmed.startsWith(MEDIA_FILE_PREFIX)) {
    const filename = extractSafeMediaFilename(trimmed)
    if (!filename) return null
    if (
      filename.toLowerCase().startsWith(MCP_FLOOR_PREFIX) &&
      !isMcpFloorMediaOwnedByProject(filename, projectId)
    ) {
      return null
    }
    return trimmed
  }
  if (/^data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml);base64,/i.test(trimmed)) {
    return trimmed
  }
  return null
}

/** 严格遵循 #526 `pricePending` 口径：显式待报价且未填正价记为待定价；0 元赠品（pricePending=false）不误标。 */
export function countPendingQuoteItems(
  items: readonly OverviewQuoteItemInput[] | null | undefined,
): number {
  if (!Array.isArray(items) || items.length === 0) return 0
  let count = 0
  for (const row of items) {
    if (isPendingQuotePrice(row, false)) count++
  }
  return count
}

/**
 * 将原始 `shareConfig` 脱敏为纯展示状态：绝不透出 `token` 或 `passwordHash`。
 * 未初始化（null / 无有效 token）或 `enabled === false` 均视为「未开启」。
 */
export function buildShareOverviewState(rawShare: unknown): OverviewShareState {
  if (!rawShare || typeof rawShare !== 'object' || Array.isArray(rawShare)) {
    return {
      status: 'off',
      active: false,
      hasPassword: false,
      expired: false,
      label: '未开启',
      detail: '业主免登录分享未开启',
    }
  }
  const r = rawShare as Record<string, unknown>
  const token = typeof r.token === 'string' ? r.token.trim() : ''
  const enabled = r.enabled !== false && token.length >= 12
  if (!enabled) {
    return {
      status: 'off',
      active: false,
      hasPassword: false,
      expired: false,
      label: '未开启',
      detail: '业主免登录分享未开启',
    }
  }
  const expiresAt =
    typeof r.expiresAt === 'string' && r.expiresAt.trim() ? r.expiresAt.trim() : null
  const hasPassword = typeof r.passwordHash === 'string' && r.passwordHash.trim().length > 0
  const expired = isShareExpiredAt(expiresAt)
  if (expired) {
    return {
      status: 'expired',
      active: false,
      hasPassword,
      expired: true,
      label: '已过期',
      detail: '业主分享链接已过期',
    }
  }
  if (hasPassword) {
    return {
      status: 'password',
      active: true,
      hasPassword: true,
      expired: false,
      label: '已开启 · 密码锁',
      detail: '免登录业主预览已开启（含访问密码）',
    }
  }
  return {
    status: 'public',
    active: true,
    hasPassword: false,
    expired: false,
    label: '已开启 · 公开',
    detail: '免登录业主预览已开启（公开只读）',
  }
}

function buildOverviewQuoteRow(
  quote: OverviewQuoteInput,
  projectName: string,
  finalQuoteId: string | null,
  itemsOverride?: readonly OverviewQuoteItemInput[] | null,
): OverviewQuoteRow {
  const id = String(quote.id)
  const items = itemsOverride ?? quote.items ?? []
  const pendingPriceCount = countPendingQuoteItems(items)
  const emptyDraft = isEmptyDraftQuote({
    ...quote,
    items,
  })
  const rawShortTitle = quoteShortTitle(quote.title ?? '报价单', projectName)
  const cleanTitle = rawShortTitle.replace(/^[\s·\-—:：]+/, '').trim() || (quote.title ?? '报价单')
  return {
    id,
    title: cleanTitle,
    status: quote.status ?? 'draft',
    statusLabel: quoteStatusLabel(quote.status),
    statusVariant: quoteStatusVariant(quote.status),
    isFinal: finalQuoteId === id,
    isEmptyDraft: emptyDraft,
    total: typeof quote.total === 'number' && Number.isFinite(quote.total) ? quote.total : 0,
    totalDisplay: formatQuoteTotalDisplay(quote.total, { ...quote, items }),
    pendingPriceCount,
    updatedLabel: fmtDate(quote.updatedAt),
  }
}

export function buildProjectVisualOverview(input: {
  projectId: string
  projectName: string
  fallbackPointCount?: number | null
  pointMap?: unknown
  twin3d?: unknown
  twin3dEnabled: boolean
  archived?: boolean
  quotes: readonly OverviewQuoteInput[]
  quoteItemsById?: ReadonlyMap<string, readonly OverviewQuoteItemInput[]>
  finalQuoteId?: string | null
  contract?: OverviewContractInput
  contractQuoteId?: string | null
  share: OverviewShareState
}): ProjectVisualOverview {
  const {
    projectId,
    projectName,
    pointMap,
    twin3d,
    twin3dEnabled,
    archived = false,
    quotes,
    quoteItemsById,
    finalQuoteId,
    contract,
    contractQuoteId,
    share,
  } = input

  const normalized = normalizeScene(pointMap as Partial<StoredScene> | null | undefined)
  const rawSheets = sceneSheets(normalized.elements, normalized.files)
  const realSheets = rawSheets.filter(
    (s) =>
      !s.missing && Boolean(s.url) && s.url !== BLANK_SHEET_URL && s.fileId !== BLANK_SHEET_FILE_ID,
  )
  const allAreas = sceneAreas(normalized.elements, rawSheets)
  const allPoints = scenePoints(normalized.elements, rawSheets, allAreas)

  const primarySheetId = realSheets[0]?.id ?? null
  const availableSheetIds = realSheets.map((s) => s.id)
  const resolved3d = resolveTwin3dShellForSheet(twin3d, {
    availableSheetIds,
    primarySheetId,
  })
  const generated3dSet = new Set(resolved3d.generatedSheetIds)

  const categoryBySlug = new Map(DEVICE_CATEGORIES.map((c) => [c.slug, c]))
  const elById = new Map(normalized.elements.map((e) => [e.id, e]))

  const floors: OverviewFloorSheet[] = realSheets.map((sheet, idx) => {
    const rawEl = elById.get(sheet.elementId)
    const backdrop = readSheetBackdropMeta(rawEl?.customData, { url: sheet.url })
    const standardizedFileId =
      typeof rawEl?.customData?.standardizedFileId === 'string'
        ? rawEl.customData.standardizedFileId.trim()
        : ''
    const standardizedFileUrl = standardizedFileId
      ? (normalized.files[standardizedFileId]?.dataURL ?? null)
      : null
    const preferredUrl =
      backdrop.activeBackdrop === 'standardized' &&
      (backdrop.standardizedImageUrl ?? standardizedFileUrl)
        ? (backdrop.standardizedImageUrl ?? standardizedFileUrl)
        : backdrop.activeBackdrop === 'original' && backdrop.originalImageUrl
          ? backdrop.originalImageUrl
          : sheet.url

    const safeUrl = sanitizeOverviewSheetUrl(preferredUrl, projectId)
    const sheetAreas = allAreas.filter((a) => a.sheetId === sheet.id)
    const sheetPoints = allPoints.filter((p) => p.sheetId === sheet.id)

    const sheetSysCounter = new Map<CategorySlug, number>()
    for (const pt of sheetPoints) {
      const slug = (categoryOfType(pt.deviceType)?.slug ?? 'other') as CategorySlug
      sheetSysCounter.set(slug, (sheetSysCounter.get(slug) ?? 0) + 1)
    }
    const topSystems = [...sheetSysCounter.entries()]
      .sort(
        (a, b) =>
          b[1] - a[1] ||
          (categoryBySlug.get(a[0])?.sortOrder ?? 999) -
            (categoryBySlug.get(b[0])?.sortOrder ?? 999),
      )
      .slice(0, 4)
      .map(([slug, count]) => {
        const cat = categoryBySlug.get(slug)!
        return { slug, name: cat.name, count, color: cat.color }
      })

    const planPoints: PlanPoint[] = sheetPoints
      .filter((p) => p.rx !== null && p.ry !== null)
      .map((p) => ({
        id: p.id,
        deviceType: p.deviceType,
        code: p.code,
        rx: p.rx,
        ry: p.ry,
        angle: p.angle,
        stripPath: p.stripPath,
        stripLengthMm: p.stripLengthMm,
      }))

    const planAreas: PlanArea[] = sheetAreas.map((a) => planAreaOf(a, sheet))

    return {
      id: sheet.id,
      name: sheet.name || `图纸 ${idx + 1}`,
      floorTag: floorTagFromSheetName(sheet.name, idx),
      url: safeUrl,
      width: sheet.width > 0 ? sheet.width : SHEET.width,
      height: sheet.height > 0 ? sheet.height : SHEET.height,
      mmPerUnit: sheet.mmPerUnit ?? null,
      hasTwin3d: generated3dSet.has(sheet.id),
      pointCount: sheetPoints.length,
      areaCount: sheetAreas.length,
      points: planPoints,
      areas: planAreas,
      topSystems,
    }
  })

  const pointCount =
    allPoints.length > 0 ? allPoints.length : Math.max(0, input.fallbackPointCount ?? 0)
  const floorTagBySheetId = new Map(floors.map((f) => [f.id, f.floorTag]))

  // 房间点位分布统计
  const roomPointCounts = new Map<string, number>()
  let unassignedPointCount = 0
  for (const pt of allPoints) {
    if (pt.areaId) {
      roomPointCounts.set(pt.areaId, (roomPointCounts.get(pt.areaId) ?? 0) + 1)
    } else {
      unassignedPointCount++
    }
  }
  const areaNameFreq = new Map<string, number>()
  for (const area of allAreas) {
    areaNameFreq.set(area.name, (areaNameFreq.get(area.name) ?? 0) + 1)
  }
  const rooms: OverviewRoomStat[] = allAreas
    .map((area) => {
      const cnt = roomPointCounts.get(area.id) ?? 0
      const duplicateName = (areaNameFreq.get(area.name) ?? 0) > 1
      const floorTag =
        floors.length > 1 && duplicateName && area.sheetId
          ? (floorTagBySheetId.get(area.sheetId) ?? null)
          : null
      return {
        id: area.id,
        name: area.name,
        floorTag,
        sheetId: area.sheetId,
        pointCount: cnt,
        sharePercent: allPoints.length > 0 ? Math.round((cnt / allPoints.length) * 100) : 0,
      }
    })
    .sort((a, b) => b.pointCount - a.pointCount)

  // 设备系统构成统计
  const sysCounts = new Map<CategorySlug, number>()
  for (const pt of allPoints) {
    const slug = (categoryOfType(pt.deviceType)?.slug ?? 'other') as CategorySlug
    sysCounts.set(slug, (sysCounts.get(slug) ?? 0) + 1)
  }
  const systems: OverviewSystemStat[] = [...sysCounts.entries()]
    .map(([slug, count]) => {
      const cat = categoryBySlug.get(slug)!
      return {
        slug,
        name: cat.name,
        code: cat.code,
        color: cat.color,
        count,
        sharePercent: allPoints.length > 0 ? Math.round((count / allPoints.length) * 100) : 0,
      }
    })
    .sort(
      (a, b) =>
        b.count - a.count ||
        (categoryBySlug.get(a.slug)?.sortOrder ?? 999) -
          (categoryBySlug.get(b.slug)?.sortOrder ?? 999),
    )

  // 报价与待报价汇总
  const displayName = projectDisplayName(projectName)
  const resolvedFinal = resolveFinalQuote([...quotes], {
    contractQuoteId,
    finalQuoteId,
  })
  const finalId = resolvedFinal.quote ? String(resolvedFinal.quote.id) : null
  const primaryQuoteRow = resolvedFinal.quote
    ? buildOverviewQuoteRow(
        resolvedFinal.quote,
        displayName,
        finalId,
        quoteItemsById?.get(String(resolvedFinal.quote.id)),
      )
    : null

  const recentQuoteSources: OverviewQuoteInput[] = []
  if (resolvedFinal.quote) recentQuoteSources.push(resolvedFinal.quote)
  for (const q of quotes) {
    if (recentQuoteSources.length >= 2) break
    if (String(q.id) !== finalId) recentQuoteSources.push(q)
  }
  const recentQuotes = recentQuoteSources.map((q) =>
    buildOverviewQuoteRow(q, displayName, finalId, quoteItemsById?.get(String(q.id))),
  )

  // 3D 楼层就绪度
  const totalFloors = floors.length
  const readyFloors = floors.filter((f) => f.hasTwin3d).length

  // 合同状态
  const contractStatus: 'none' | 'draft' | 'signed' = !contract
    ? 'none'
    : contract.status === 'signed'
      ? 'signed'
      : 'draft'
  const contractLabel =
    contractStatus === 'signed' ? '已签订' : contractStatus === 'draft' ? '合同草稿' : '未起草'

  // 全流程步骤与下一步建议
  const hasFloorplan = totalFloors > 0
  const hasPoints = pointCount > 0
  const hasQuote = quotes.length > 0 && Boolean(primaryQuoteRow && !primaryQuoteRow.isEmptyDraft)
  const hasTwin3d = readyFloors > 0
  const hasDelivery = contractStatus === 'signed' || archived

  const rawSteps: Array<{
    key: OverviewWorkflowStepKey
    title: string
    detail: string
    href: string
    done: boolean
  }> = [
    {
      key: 'floorplan',
      title: '上传底图',
      detail: hasFloorplan ? `${totalFloors} 张图纸` : '待上传户型图',
      href: `/projects/${projectId}/point-map`,
      done: hasFloorplan,
    },
    {
      key: 'points',
      title: '2D 布点',
      detail: hasPoints
        ? `${pointCount} 点位${allAreas.length > 0 ? ` · ${allAreas.length} 房间` : ''}`
        : '待放置设备点位',
      href: `/projects/${projectId}/point-map`,
      done: hasPoints,
    },
    {
      key: 'quote',
      title: '生成报价',
      detail: primaryQuoteRow
        ? primaryQuoteRow.pendingPriceCount > 0
          ? `含 ${primaryQuoteRow.pendingPriceCount} 项待报价`
          : `${quotes.length} 份报价 · ${primaryQuoteRow.totalDisplay}`
        : '待生成报价单',
      href: primaryQuoteRow
        ? `/projects/${projectId}/quotes/${primaryQuoteRow.id}`
        : `/projects/${projectId}/quotes`,
      done: hasQuote,
    },
    ...(twin3dEnabled
      ? [
          {
            key: 'twin3d' as const,
            title: '3D 空间',
            detail:
              totalFloors > 0
                ? readyFloors > 0
                  ? `${readyFloors}/${totalFloors} 层就绪`
                  : '待生成 3D'
                : '需先上传底图',
            href: `/projects/${projectId}/twin-3d`,
            done: hasTwin3d,
          },
        ]
      : []),
    {
      key: 'delivery',
      title: '合同与分享',
      detail:
        contractStatus === 'signed'
          ? share.active
            ? '已签约 · 分享已开'
            : '合同已签订'
          : contractStatus === 'draft'
            ? share.active
              ? '草稿 · 分享已开'
              : '合同待签订'
            : share.active
              ? '未起草 · 分享已开'
              : '待起草与分享',
      href:
        contractStatus === 'signed'
          ? `/projects/${projectId}/archive`
          : `/projects/${projectId}/contract`,
      done: hasDelivery,
    },
  ]

  let foundCurrent = false
  const steps: OverviewWorkflowStep[] = rawSteps.map((s, idx) => {
    if (s.done) {
      return {
        key: s.key,
        index: idx + 1,
        title: s.title,
        detail: s.detail,
        href: s.href,
        state: 'done',
      }
    }
    if (!foundCurrent) {
      foundCurrent = true
      return {
        key: s.key,
        index: idx + 1,
        title: s.title,
        detail: s.detail,
        href: s.href,
        state: 'current',
      }
    }
    return {
      key: s.key,
      index: idx + 1,
      title: s.title,
      detail: s.detail,
      href: s.href,
      state: 'upcoming',
    }
  })

  const completedCount = steps.filter((s) => s.state === 'done').length

  let nextAction: OverviewNextAction
  if (archived) {
    nextAction = {
      headline: '项目已归档，可随时查阅或导出完整交付资料包。',
      ctaLabel: '查看归档资料',
      href: `/projects/${projectId}/archive`,
    }
  } else if (!hasFloorplan) {
    nextAction = {
      headline: '先上传户型底图，即可快速布点并自动生成报价与 3D 空间。',
      ctaLabel: '去上传底图',
      href: `/projects/${projectId}/point-map`,
    }
  } else if (!hasPoints) {
    nextAction = {
      headline: `已上传 ${totalFloors} 张户型底图，前往点位工作台布置智能设备点位。`,
      ctaLabel: '去 2D 布点',
      href: `/projects/${projectId}/point-map`,
    }
  } else if (!hasQuote) {
    nextAction = {
      headline: `已布置 ${pointCount} 个设备点位，可一键汇总生成设备报价单。`,
      ctaLabel: '去生成报价',
      href: `/projects/${projectId}/quotes`,
    }
  } else if (primaryQuoteRow && primaryQuoteRow.pendingPriceCount > 0) {
    nextAction = {
      headline: `当前方案尚有 ${primaryQuoteRow.pendingPriceCount} 项待报价设备，建议补全单价后发送业主确认。`,
      ctaLabel: '去补全报价',
      href: `/projects/${projectId}/quotes/${primaryQuoteRow.id}`,
    }
  } else if (twin3dEnabled && !hasTwin3d) {
    nextAction = {
      headline: '2D 点位与报价已就绪，可生成 3D 智控空间直观向业主演示。',
      ctaLabel: '去生成 3D',
      href: `/projects/${projectId}/twin-3d`,
    }
  } else if (contractStatus !== 'signed') {
    nextAction = {
      headline:
        contractStatus === 'draft'
          ? '合同草稿已起草，核对付款节点后即可标记签订并开启业主分享。'
          : '方案已就绪，前往起草施工合同或在归档页开启业主免登录分享。',
      ctaLabel: contractStatus === 'draft' ? '去完善合同' : '去起草合同',
      href: `/projects/${projectId}/contract`,
    }
  } else if (!share.active) {
    nextAction = {
      headline: '合同已签订，可在归档页开启免登录业主分享或导出全套交付资料。',
      ctaLabel: '开启业主分享',
      href: `/projects/${projectId}/archive`,
    }
  } else if (twin3dEnabled && totalFloors > readyFloors) {
    nextAction = {
      headline: `已完成 ${readyFloors}/${totalFloors} 层 3D 空间建模，可继续补齐剩余楼层或前往归档交付。`,
      ctaLabel: '查看 3D 空间',
      href: `/projects/${projectId}/twin-3d`,
    }
  } else {
    nextAction = {
      headline: '全流程核心节点已齐备，可随时前往归档页打包交付资料。',
      ctaLabel: '管理交付资料',
      href: `/projects/${projectId}/archive`,
    }
  }

  return {
    floors,
    floorCount: totalFloors,
    roomCount: allAreas.length,
    pointCount,
    unassignedPointCount,
    rooms,
    systems,
    quotes: {
      count: quotes.length,
      primary: primaryQuoteRow,
      primarySource: resolvedFinal.source,
      recent: recentQuotes,
    },
    twin3d: {
      enabled: twin3dEnabled,
      totalFloors,
      readyFloors,
    },
    contract: {
      status: contractStatus,
      label: contractLabel,
      number: contract?.number ?? null,
      amount:
        typeof contract?.amount === 'number' && Number.isFinite(contract.amount)
          ? contract.amount
          : null,
    },
    share,
    workflow: {
      steps,
      completedCount,
      totalCount: steps.length,
      nextAction,
    },
  }
}

/** 供旧测试或精简渲染场景缺省调用的空总览构造器。 */
export function buildEmptyVisualOverview(
  projectId: string,
  projectName: string,
  twin3dEnabled = false,
): ProjectVisualOverview {
  return buildProjectVisualOverview({
    projectId,
    projectName,
    twin3dEnabled,
    quotes: [],
    share: buildShareOverviewState(null),
  })
}
