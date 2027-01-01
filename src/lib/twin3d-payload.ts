import type { ScaleSource } from '@/board/core/scale'
import { relId } from '@/lib/access'
import { resolveFinalQuote } from '@/lib/deliverables'
import { coverageOverrides } from '@/lib/device-coverage'
import { categoryOfType, deviceTypeOf, isDeviceType } from '@/lib/device-types'
import { resolvePoint, parseDefaults, type ResolvableProduct } from '@/lib/point-map-items'
import {
  normalizeScene,
  sceneAreas,
  scenePoints,
  sceneSheets,
  type StoredScene,
} from '@/lib/point-scene'
import { projectDisplayName } from '@/lib/project-name'
import { calibrateTwin3dShellOnRead } from '@/lib/twin3d-scale-guard'
import {
  pruneBayWindowOuterDuplicates,
  syncBackdropBoundsAfterWallPrune,
} from '@/lib/twin3d-vision-openings'
import {
  isFinNum,
  isNonNegNum,
  isPosNum,
  isVec2,
  resolveTwin3dShellForSheet,
} from '@/lib/twin3d-store'
import { resolveTwin3dStripFields } from '@/lib/twin3d-strip-path'
import type {
  EeveeAreaPayload,
  EeveePointPayload,
  EeveeProjectTwinPayload,
  EeveeSheetPayload,
  Twin3dHudMode,
  Twin3dQuoteContext,
  Twin3dShell,
  Twin3dStudioTheme,
} from '@/lib/twin3d-types'

export * from '@/lib/twin3d-store'
export * from '@/lib/twin3d-types'

export function resolveTwin3dEmbedBase(configuredUrl?: string | null): string {
  const trimmed = configuredUrl?.trim()
  return trimmed ? trimmed : '/twin-3d/index.html'
}

export function buildTwin3dIframeSrc(opts: {
  mode: 'design' | 'share' | 'hero'
  hostOrigin: string
  title?: string
  plan?: string
  view?: '2d' | '3d'
  theme?: Twin3dStudioTheme
  hud?: Twin3dHudMode
  interactive?: boolean
  intro?: boolean
  sharePermission?: 'sandbox' | 'view'
  readonly?: boolean
  configuredUrl?: string | null
}): string {
  const base = resolveTwin3dEmbedBase(opts.configuredUrl)
  const params = new URLSearchParams()
  params.set('embed', opts.mode)
  if (opts.plan?.trim()) {
    params.set('plan', opts.plan.trim())
  }
  if (opts.view) {
    params.set('view', opts.view)
  }
  if (opts.theme) {
    params.set('theme', opts.theme)
  }
  if (opts.hud === 'frameless') {
    params.set('hud', 'frameless')
  }
  if (opts.intro === false) {
    params.set('intro', '0')
  }
  if (opts.hostOrigin) {
    params.set('origin', opts.hostOrigin)
  }
  if (opts.mode === 'share') {
    if (!opts.interactive) {
      params.set('share', '1')
      const perm = opts.readonly ? 'view' : (opts.sharePermission ?? 'sandbox')
      params.set('perm', perm)
      if (opts.readonly) {
        params.set('readonly', '1')
      }
    }
    if (opts.title?.trim()) {
      params.set('title', opts.title.trim())
    }
  }
  const sep = base.includes('?') ? '&' : '?'
  return `${base}${sep}${params.toString()}`
}

export function resolveTwin3dExpectedOrigin(iframeSrc: string, hostOrigin: string): string {
  return new URL(iframeSrc, hostOrigin).origin
}

/** 严格校验证件：仅接受 origin 精确匹配（且非 'null'）并与 iframe contentWindow 一致的消息 */
export function isTrustedTwinMessageEvent(
  event: { origin: string; source?: unknown },
  expectedOrigin: string,
  iframeWindow?: unknown,
): boolean {
  if (!expectedOrigin || expectedOrigin === 'null') return false
  if (!event.origin || event.origin === 'null') return false
  if (event.origin !== expectedOrigin) return false
  if (iframeWindow != null && event.source !== iframeWindow) return false
  return true
}

/** 探测浏览器是否支持 WebGL2 上下文（供首页与分享页 3D 舞台共用），探测后主动释放上下文避免配额泄漏。 */
export function supportsWebGL(): boolean {
  try {
    const context = document.createElement('canvas').getContext('webgl2')
    context?.getExtension('WEBGL_lose_context')?.loseContext()
    return Boolean(context)
  } catch {
    return false
  }
}

export type Twin3dProjectSource = {
  id: string | number
  name: string
  community?: string | null
  platform?: string | null
  pointMap?: unknown
  defaultProducts?: unknown
  finalQuote?: unknown
  twin3d?: unknown
}

export type Twin3dCatalogProduct = ResolvableProduct & {
  sku?: string | null
  brand?: { name?: string | null } | null
}

export type Twin3dQuoteItemSource = {
  id?: string | null
  product?: unknown
  deviceType?: string | null
  image?: unknown
  name?: string | null
  shortName?: string | null
  sku?: string | null
  price?: number | null
  pricePending?: boolean | null
  quantity?: number | null
}

export type Twin3dQuoteSource = {
  id: string | number
  title?: string | null
  status?: string | null
  updatedAt?: string | null
  items?: Twin3dQuoteItemSource[] | null
}

function safePublicImageUrl(rawUrl: string | null | undefined): string | null {
  if (typeof rawUrl !== 'string') return null
  const trimmed = rawUrl.trim()
  if (!trimmed) return null
  if (trimmed.startsWith('/') || trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    return trimmed
  }
  return null
}

function resolvePublicMediaUrl(
  m: { url?: string | null; filename?: string | null } | null | undefined,
): string | null {
  if (!m || typeof m !== 'object') return null
  if (typeof m.url === 'string' && m.url) return safePublicImageUrl(m.url)
  if (typeof m.filename === 'string' && m.filename) {
    return `/api/media/file/${encodeURIComponent(m.filename)}`
  }
  return null
}

function catalogProductImageUrl(prod: Twin3dCatalogProduct | undefined): string | null {
  if (!prod?.image || typeof prod.image !== 'object') return null
  return resolvePublicMediaUrl(prod.image as { url?: string | null; filename?: string | null })
}

/**
 * 黄金单源映射：
 * 将 Eevee `Projects.pointMap` + `Products` + `Quotes` + `Projects.twin3d` 实时组装为 `EeveeProjectTwinPayload`。
 * - 所有智能设备点位与报价单规格/零售单价均来自 `pointMap`、`Products` 与有效报价单；
 * - 分享视图严格脱敏：屏蔽 `cost`/`costPrice`/`customerPhone`/`notes`/`needSummary`/`shareConfig`/`entityBindings`。
 */
export function buildEeveeProjectTwinPayload(opts: {
  project: Twin3dProjectSource
  products: readonly Twin3dCatalogProduct[]
  quotes?: readonly Twin3dQuoteSource[]
  contractQuoteId?: string | null
  redactForShare?: boolean
  sheetId?: string | null
}): EeveeProjectTwinPayload | null {
  const redact = opts.redactForShare === true
  const rawScene = opts.project.pointMap as Partial<StoredScene> | null | undefined
  const scene = normalizeScene(rawScene)
  const sheets = sceneSheets(scene.elements, scene.files)
  const areas = sceneAreas(scene.elements, sheets)
  const points = scenePoints(scene.elements, sheets, areas)
  const elById = new Map(scene.elements.map((e) => [e.id, e]))

  const primarySheet = sheets.find((s) => s.url) ?? sheets[0] ?? null
  const availableSheetIds = sheets.filter((s) => s.url).map((s) => s.id)
  const fallbackBackdropSizes = new Map(
    sheets.map((s) => [
      s.id,
      { width: s.sourceWidth || s.width, height: s.sourceHeight || s.height },
    ]),
  )
  const resolvedFloor = resolveTwin3dShellForSheet(opts.project.twin3d, {
    requestedSheetId: opts.sheetId,
    availableSheetIds,
    primarySheetId: primarySheet?.id ?? null,
    redactForShare: redact,
    fallbackBackdropSizes,
  })
  const rawBaseShell = resolvedFloor.shell
  if (!rawBaseShell) return null

  const requestedId = typeof opts.sheetId === 'string' ? opts.sheetId.trim() : ''
  const targetSheet =
    (resolvedFloor.sheetId ? sheets.find((s) => s.id === resolvedFloor.sheetId) : null) ??
    (requestedId ? (sheets.find((s) => s.id === requestedId) ?? null) : primarySheet)

  const rawSheetEl = targetSheet ? elById.get(targetSheet.elementId) : undefined
  const rawScaleSource = rawSheetEl?.customData?.scaleSource
  const sheetScaleSource: ScaleSource | null =
    rawScaleSource === 'manual' ? 'manual' : rawScaleSource === 'auto' ? 'auto' : null
  const calibrated = calibrateTwin3dShellOnRead(rawBaseShell, {
    scaleSource: sheetScaleSource,
    projectName: opts.project.name ?? null,
  })
  let baseShell = calibrated.shell
  if (baseShell.rooms?.length && baseShell.openings.some((o) => o.type === 'bay_window')) {
    const bayClean = pruneBayWindowOuterDuplicates({
      walls: baseShell.walls,
      openings: baseShell.openings,
      rooms: baseShell.rooms,
    })
    if (
      bayClean.prunedWallIds.length > 0 ||
      bayClean.downgradedWallIds.length > 0 ||
      bayClean.prunedOpeningIds.length > 0
    ) {
      baseShell = {
        ...baseShell,
        walls: bayClean.walls,
        openings: bayClean.openings,
        ...(baseShell.backdrop2d
          ? {
              backdrop2d: syncBackdropBoundsAfterWallPrune(baseShell.backdrop2d, bayClean.walls),
            }
          : {}),
      }
    }
  }

  let sheetPayload: EeveeSheetPayload | null = null
  if (targetSheet) {
    const rawMmPerUnit = rawSheetEl?.customData?.mmPerUnit
    const rawValidMmPerUnit =
      typeof rawMmPerUnit === 'number' && Number.isFinite(rawMmPerUnit) && rawMmPerUnit > 0
        ? rawMmPerUnit
        : null
    const mmPerUnit =
      rawValidMmPerUnit !== null && calibrated.adjusted && !baseShell.backdrop2d?.wallBoundsPx
        ? Math.round(rawValidMmPerUnit * calibrated.multiplier * 1000) / 1000
        : rawValidMmPerUnit
    const safeUrl = safePublicImageUrl(targetSheet.url)
    const cb = targetSheet.contentBox
    const validContentBox =
      cb && isNonNegNum(cb.x) && isNonNegNum(cb.y) && isPosNum(cb.width) && isPosNum(cb.height)
        ? { x: cb.x, y: cb.y, width: cb.width, height: cb.height }
        : undefined

    sheetPayload = {
      id: targetSheet.id.trim() || 'sheet-1',
      name: targetSheet.name?.trim() || '一层平面图',
      imageUrl: safeUrl,
      width: isPosNum(targetSheet.width) ? targetSheet.width : 1200,
      height: isPosNum(targetSheet.height) ? targetSheet.height : 800,
      x: isFinNum(targetSheet.x) ? targetSheet.x : 0,
      y: isFinNum(targetSheet.y) ? targetSheet.y : 0,
      mmPerUnit,
      ...(isPosNum(targetSheet.sourceWidth) ? { sourceWidth: targetSheet.sourceWidth } : {}),
      ...(isPosNum(targetSheet.sourceHeight) ? { sourceHeight: targetSheet.sourceHeight } : {}),
      ...(validContentBox ? { contentBox: validContentBox } : {}),
    }
  }

  // 多楼层隔离：无归属 sheetId 的历史点位/区域仅挂接首层主图纸，绝不串到二层/三层
  const isPrimaryTarget = !targetSheet || !primarySheet || targetSheet.id === primarySheet.id
  const sheetAreas = targetSheet
    ? areas.filter((a) => a.sheetId === targetSheet.id || (isPrimaryTarget && !a.sheetId))
    : areas
  const sheetPoints = targetSheet
    ? points.filter((p) => p.sheetId === targetSheet.id || (isPrimaryTarget && !p.sheetId))
    : points

  const areasPayload: EeveeAreaPayload[] = sheetAreas.map((a, idx) => ({
    id: a.id.trim() || `area-${idx + 1}`,
    name: a.name?.trim() || '未命名空间',
    areaType: a.areaType?.trim() || 'other',
    x: isFinNum(a.x) ? a.x : 0,
    y: isFinNum(a.y) ? a.y : 0,
    width: isPosNum(a.width) ? a.width : 1,
    height: isPosNum(a.height) ? a.height : 1,
    ...(a.poly && a.poly.length >= 3 && a.poly.every(isVec2) ? { poly: a.poly } : {}),
  }))

  const byId = new Map<string, Twin3dCatalogProduct>(opts.products.map((p) => [String(p.id), p]))
  const defaults = parseDefaults(opts.project.defaultProducts)

  const quoteList = opts.quotes ?? []
  const finalQuoteId = relId(opts.project.finalQuote)
  const finalResolved = resolveFinalQuote([...quoteList], {
    contractQuoteId: opts.contractQuoteId ?? null,
    finalQuoteId,
  })
  const activeQuote = finalResolved.quote ?? null
  const activeQuoteId = activeQuote ? String(activeQuote.id) : null
  const isFinalized = Boolean(
    activeQuote &&
    (finalResolved.source === 'contract' ||
      finalResolved.source === 'chosen' ||
      finalResolved.source === 'accepted' ||
      activeQuote.status === 'accepted'),
  )

  const quoteItems = activeQuote?.items ?? []
  const quoteItemByProductId = new Map<string, Twin3dQuoteItemSource>()
  const quoteItemByDeviceType = new Map<string, Twin3dQuoteItemSource>()
  const quoteQtyByProductId = new Map<string, number>()
  const quoteQtyByDeviceType = new Map<string, number>()

  for (const qi of quoteItems) {
    const qty = typeof qi.quantity === 'number' && Number.isFinite(qi.quantity) ? qi.quantity : 0
    const pid = relId(qi.product)
    if (pid) {
      if (!quoteItemByProductId.has(pid)) quoteItemByProductId.set(pid, qi)
      quoteQtyByProductId.set(pid, (quoteQtyByProductId.get(pid) ?? 0) + qty)
    }
    const dt =
      typeof qi.deviceType === 'string' && isDeviceType(qi.deviceType) ? qi.deviceType : null
    if (dt) {
      if (!quoteItemByDeviceType.has(dt)) quoteItemByDeviceType.set(dt, qi)
      quoteQtyByDeviceType.set(dt, (quoteQtyByDeviceType.get(dt) ?? 0) + qty)
    }
  }

  const pointsPayload: EeveePointPayload[] = sheetPoints.map((pt) => {
    const resolved = resolvePoint(
      {
        deviceType: isDeviceType(pt.deviceType) ? pt.deviceType : undefined,
        productId: pt.productId ?? undefined,
        pointCode: pt.code,
      },
      byId,
      defaults,
    )
    const matchedQuoteItem =
      (resolved.productId ? quoteItemByProductId.get(resolved.productId) : undefined) ??
      quoteItemByDeviceType.get(resolved.deviceType)
    const quoteProdId = relId(matchedQuoteItem?.product)
    // 命中报价行时以报价行实际关联的商品为主（避免项目未存 defaultProducts 时，
    // resolvePoint 的字典序兜底商品把 Aqara/易来 等品牌名错误挂到鹿客/领普/苏米商品上）。
    const effectiveProductId = matchedQuoteItem ? quoteProdId : (resolved.productId ?? null)
    const prod = effectiveProductId ? byId.get(effectiveProductId) : undefined

    const quoteImageUrl =
      matchedQuoteItem?.image && typeof matchedQuoteItem.image === 'object'
        ? resolvePublicMediaUrl(
            matchedQuoteItem.image as { url?: string | null; filename?: string | null },
          )
        : null
    const productImageUrl = quoteImageUrl ?? catalogProductImageUrl(prod)

    const hasPositiveMatchedPrice =
      typeof matchedQuoteItem?.price === 'number' &&
      Number.isFinite(matchedQuoteItem.price) &&
      matchedQuoteItem.price > 0
    const retailPrice =
      matchedQuoteItem?.pricePending === true && !hasPositiveMatchedPrice
        ? null
        : typeof matchedQuoteItem?.price === 'number' && Number.isFinite(matchedQuoteItem.price)
          ? matchedQuoteItem.price
          : prod && typeof prod.price === 'number' && Number.isFinite(prod.price)
            ? prod.price
            : null

    const totalQty = effectiveProductId
      ? (quoteQtyByProductId.get(effectiveProductId) ??
        quoteQtyByDeviceType.get(resolved.deviceType) ??
        null)
      : (quoteQtyByDeviceType.get(resolved.deviceType) ?? null)

    const rawEl = elById.get(pt.id)
    const cov =
      rawEl?.customData && typeof rawEl.customData === 'object'
        ? coverageOverrides(rawEl.customData as Record<string, unknown>)
        : { coverageRadiusM: undefined, coverageAngleDeg: undefined }

    const categoryName =
      categoryOfType(resolved.deviceType)?.name ?? deviceTypeOf(resolved.deviceType)?.name ?? null

    return {
      id: pt.id,
      code: pt.code,
      deviceType: resolved.deviceType,
      productId: effectiveProductId,
      productName: matchedQuoteItem?.name?.trim() || prod?.name || null,
      productModel: matchedQuoteItem?.sku?.trim() || prod?.sku?.trim() || null,
      brandName: prod?.brand?.name ?? null,
      productImageUrl,
      categoryName,
      unitPrice: retailPrice,
      quoteId: activeQuoteId,
      quoteItemId: matchedQuoteItem?.id ? String(matchedQuoteItem.id) : null,
      quoteQty: totalQty,
      ...(isPosNum(cov.coverageRadiusM)
        ? { coverageRadiusMm: Math.max(1, Math.round(cov.coverageRadiusM * 1000)) }
        : {}),
      ...(isFinNum(cov.coverageAngleDeg) &&
      cov.coverageAngleDeg >= 10 &&
      cov.coverageAngleDeg <= 350
        ? { coverageAngleDeg: cov.coverageAngleDeg }
        : {}),
      areaId: pt.areaId ?? null,
      cx: pt.cx,
      cy: pt.cy,
      rx: pt.rx,
      ry: pt.ry,
      ...(typeof pt.angle === 'number' && Number.isFinite(pt.angle) ? { angle: pt.angle } : {}),
      ...resolveTwin3dStripFields({
        deviceType: resolved.deviceType,
        point: pt,
        rawEl,
        primarySheet: targetSheet,
      }),
    }
  })

  const hasNoMainLights =
    pointsPayload.some(
      (p) =>
        p.deviceType === 'downlight' ||
        p.deviceType === 'spotlight' ||
        p.deviceType === 'track-light',
    ) ||
    quoteItems.some(
      (qi) =>
        qi.deviceType === 'downlight' ||
        qi.deviceType === 'spotlight' ||
        qi.deviceType === 'track-light',
    )
  const hasMainCeilingLights =
    pointsPayload.some((p) => p.deviceType === 'ceiling-light' || p.deviceType === 'panel-light') ||
    quoteItems.some((qi) => qi.deviceType === 'ceiling-light' || qi.deviceType === 'panel-light')
  const hasVrf =
    pointsPayload.some((p) => p.deviceType === 'vrf-controller') ||
    quoteItems.some(
      (qi) =>
        qi.deviceType === 'vrf-controller' ||
        /vrf|中央空调|多联机|风管机/i.test(String(qi.name ?? '')),
    )

  const derivedLightingMode: 'main_light' | 'no_main_light' =
    hasNoMainLights && !hasMainCeilingLights
      ? 'no_main_light'
      : hasMainCeilingLights
        ? 'main_light'
        : (baseShell.lightingDesignMode ?? 'main_light')
  const derivedAcMode: 'central' | 'wall_split' = hasVrf
    ? 'central'
    : (baseShell.acDesignMode ?? 'central')

  const lockDesignModes = Boolean(isFinalized || redact)
  const lockReason = isFinalized
    ? '已按定稿报价锁定，如需调整请先修改点位图与报价单'
    : redact
      ? '当前方案为只读分享模式'
      : null

  const shell: Twin3dShell = isFinalized
    ? {
        ...baseShell,
        lightingDesignMode: derivedLightingMode,
        acDesignMode: derivedAcMode,
      }
    : baseShell

  const quoteContext: Twin3dQuoteContext = {
    hasQuote: Boolean(activeQuote),
    quoteId: activeQuoteId,
    quoteName: activeQuote?.title?.trim() || null,
    isFinalized,
    lockDesignModes,
    lockReason,
    derivedLightingMode,
    derivedAcMode,
  }

  const community = opts.project.community?.trim()
  const platform = opts.project.platform?.trim()

  return {
    projectId: String(opts.project.id),
    projectName: projectDisplayName(opts.project.name) || '智能家居项目',
    ...(community ? { community } : {}),
    ...(platform ? { platform } : {}),
    sheet: sheetPayload,
    areas: areasPayload,
    points: pointsPayload,
    quoteContext,
    shell,
  }
}
