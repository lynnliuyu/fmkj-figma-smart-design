import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { relId } from '@/lib/access'
import { floorTagFromSheetName } from '@/lib/area-analysis'
import { APP_NAME, ICP_FILING, ICP_FILING_URL } from '@/lib/brand'
import { getCatalog, getCompanyInfo, resolveMediaUrl } from '@/lib/cached-data'
import { clientVisibleQuoteIds, mainQuoteId } from '@/lib/client-feedback'
import { categoryOfType } from '@/lib/device-types'
import type { LandingShowcase, ShowcaseQuote } from '@/lib/landing-showcase'
import { getPayloadClient } from '@/lib/payload'
import { parseDefaults, resolvePoint } from '@/lib/point-map-items'
import { normalizeScene, planAreaOf, sceneAreas, scenePoints, sceneSheets } from '@/lib/point-scene'
import type { ShareLinkState } from '@/lib/project-access'
import { isDemoProjectName, projectDisplayName, quoteShortTitle } from '@/lib/project-name'
import { isPendingQuotePrice, quoteTotals } from '@/lib/quotes'
import { resolveShareProjectAccess, toShareBackdropUrl } from '@/lib/share-link'
import { hasAnyTwin3dShell, type ShareTwin3dFloorSummary } from '@/lib/twin3d-payload'
import { listProjectTwin3dFloors } from '@/lib/twin3d-vision-core'
import type { Media, Project } from '@/payload-types'

import { isShareUnlocked } from './actions'
import type { CompareQuote } from './client-decision-panel'
import { SharedLinkExpired } from './share-gate'
import { ShareImmersiveStage } from './share-immersive-stage'
import { UnlockForm } from './unlock-form'

export const metadata: Metadata = {
  title: `方案与报价预览 · ${APP_NAME}`,
  robots: { index: false, follow: false },
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)
const text = (v: unknown) => (typeof v === 'string' ? v : '')

async function loadSharedShowcase(token: string) {
  const trimmed = token.trim()
  if (!trimmed || trimmed.length < 4 || trimmed.length > 80) return null
  const access = await resolveShareProjectAccess<Project>(trimmed, {
    allowDemo: true,
    fullDoc: true,
  })
  if (access.status === 'invalid') return null
  const project = access.project
  const state: ShareLinkState =
    access.status === 'expired'
      ? { status: 'expired' }
      : access.status === 'password-required'
        ? { status: 'password-required' }
        : { status: 'ok' }
  const payload = await getPayloadClient()

  const ownerId = relId(project.owner)
  const [company, quotesRes, catalog] = await Promise.all([
    getCompanyInfo(ownerId),
    payload.find({
      collection: 'quotes',
      where: { project: { equals: project.id } },
      sort: '-updatedAt',
      limit: 10,
      pagination: false,
      depth: 0,
      overrideAccess: true,
    }),
    getCatalog().catch(() => []),
  ])
  const catalogById = new Map(catalog.map((p) => [p.id, p]))

  const scene = normalizeScene(project.pointMap as never)
  const allSheets = sceneSheets(scene.elements, scene.files)
  const areas = sceneAreas(scene.elements, allSheets)
  const points = scenePoints(scene.elements, allSheets, areas)
  const areaById = new Map(areas.map((a) => [a.id, a]))
  const projectDefaults = parseDefaults(project.defaultProducts)

  const sheets = allSheets.flatMap((s, i) => {
    if (!s.url) return []
    const safeSheetUrl = toShareBackdropUrl(trimmed, s.url, project.id)
    if (!safeSheetUrl) return []
    return [
      {
        id: s.id,
        name: s.name,
        floor: floorTagFromSheetName(s.name) || `第${i + 1}层`,
        url: safeSheetUrl,
        width: s.width,
        height: s.height,
        ...(s.mmPerUnit ? { mmPerUnit: s.mmPerUnit, scaleSource: s.scaleSource ?? null } : {}),
        points: points
          .filter((p) => p.sheetId === s.id && p.rx != null && p.ry != null)
          .map((p) => {
            const area = p.areaId ? areaById.get(p.areaId) : undefined
            const resolved = resolvePoint(
              {
                deviceType: p.deviceType,
                productId: p.productId,
                room: area ? { areaType: area.areaType, name: area.name } : undefined,
              },
              catalogById,
              projectDefaults,
            )
            return {
              id: p.id,
              type: p.deviceType,
              code: p.code,
              rx: p.rx!,
              ry: p.ry!,
              room: area?.name ?? null,
              ...(resolved.productId ? { productId: resolved.productId } : {}),
              ...(typeof p.angle === 'number' && Number.isFinite(p.angle)
                ? { angle: p.angle }
                : {}),
              ...(p.stripPath ? { stripPath: p.stripPath } : {}),
              ...(p.stripLengthMm !== undefined ? { stripLengthMm: p.stripLengthMm } : {}),
            }
          }),
        areas: areas.filter((a) => a.sheetId === s.id).map((a) => planAreaOf(a, s)),
      },
    ]
  })

  const docs = quotesRes.docs as unknown as Record<string, unknown>[]
  const finalQuoteId = relId((project as { finalQuote?: unknown }).finalQuote)
  const main =
    (finalQuoteId ? docs.find((q) => String(q.id) === finalQuoteId) : undefined) ??
    docs.find((q) => q.status === 'accepted') ??
    docs[0]

  let quote: ShowcaseQuote | null = null
  if (main) {
    const items = (Array.isArray(main.items) ? main.items : []) as Record<string, unknown>[]
    const imageIds = [
      ...new Set(items.map((i) => i.image).filter((id): id is string => typeof id === 'string')),
    ]
    const media = imageIds.length
      ? await payload.find({
          collection: 'media',
          where: { id: { in: imageIds } },
          limit: imageIds.length,
          pagination: false,
          depth: 0,
          overrideAccess: true,
          select: { url: true, filename: true },
        })
      : { docs: [] as Media[] }
    const imageUrl = new Map(media.docs.map((m) => [String(m.id), resolveMediaUrl(m)]))
    const lines: ShowcaseQuote['lines'] = []
    const pendingPriceLines: NonNullable<ShowcaseQuote['pendingPriceLines']> = []
    for (const item of items) {
      const productId = relId(item.product)
      const product = productId ? catalogById.get(productId) : undefined
      const type = text(item.deviceType) || product?.deviceType || 'other'
      if (isPendingQuotePrice(item, product)) {
        pendingPriceLines.push({
          type,
          name: text(item.name) || product?.name || '',
          sku: text(item.sku) || product?.sku || '',
          unit: text(item.unit) || product?.unit || '个',
          quantity: num(item.quantity),
          productId: productId || null,
        })
        continue
      }
      const customImg = typeof item.image === 'string' ? (imageUrl.get(item.image) ?? null) : null
      lines.push({
        type,
        name: text(item.name) || product?.name || '',
        sku: text(item.sku) || product?.sku || '',
        unit: text(item.unit) || product?.unit || '个',
        price: num(item.price),
        qty: num(item.quantity),
        image: customImg ?? product?.image?.url ?? null,
        brandName: product?.brand?.name ?? null,
        brandLogo: product?.brand?.logo ?? null,
        productId,
        hasJdLink: Boolean(product?.hasJdLink),
      })
    }
    const fees = ((Array.isArray(main.fees) ? main.fees : []) as Record<string, unknown>[]).map(
      (f) => ({
        name: text(f.name),
        amount: num(f.amount),
      }),
    )
    const discount = num(main.discount)
    const pricedTotals = quoteTotals(
      lines.map((l) => ({ price: l.price, quantity: l.qty })),
      fees,
      discount,
    )
    quote = {
      title: text(main.title),
      status: text(main.status) || 'draft',
      isFinalized: Boolean(finalQuoteId && String(main.id) === finalQuoteId),
      lines,
      pendingPriceLines,
      fees,
      discount,
      productTotal: pricedTotals.productTotal,
      total: pricedTotals.total,
      quoteCount: docs.length,
    }
  }

  // 业主可见的方案（主方案 + 已发送 / 已确认的报价），用于意向确认；按总价从低到高排列
  const mainId = mainQuoteId(
    docs.map((q) => ({ id: String(q.id), status: text(q.status) })),
    finalQuoteId,
  )
  const visibleIds = clientVisibleQuoteIds(
    docs.map((q) => ({ id: String(q.id), status: text(q.status) })),
    mainId,
  )
  const compare: CompareQuote[] = visibleIds
    .map((qid) => docs.find((q) => String(q.id) === qid))
    .filter((q): q is Record<string, unknown> => Boolean(q))
    .map((q) => {
      const items = (Array.isArray(q.items) ? q.items : []) as Record<string, unknown>[]
      const compareFees = ((Array.isArray(q.fees) ? q.fees : []) as Record<string, unknown>[]).map(
        (f) => ({ amount: num(f.amount) }),
      )
      const compareDiscount = num(q.discount)
      const compareLines = items
        .filter((i) => typeof i.id === 'string' && i.id)
        .map((i) => {
          const pid = relId(i.product)
          const catProd = pid ? catalogById.get(pid) : undefined
          const cat = categoryOfType(text(i.deviceType) || catProd?.deviceType || 'other')
          const pendingPrice = isPendingQuotePrice(i, catProd)
          return {
            itemId: String(i.id),
            category: cat?.slug ?? 'other',
            categoryName: cat?.name ?? '其他',
            name: text(i.name) || catProd?.name || '',
            sku: text(i.sku) || catProd?.sku || '',
            unit: text(i.unit) || catProd?.unit || '个',
            qty: num(i.quantity),
            amount: pendingPrice ? 0 : Math.round(num(i.price) * num(i.quantity) * 100) / 100,
            pendingPrice,
            brandName: catProd?.brand?.name ?? null,
            productId: pid || null,
            hasJdLink: Boolean(catProd?.hasJdLink),
          }
        })
      const compareTotals = quoteTotals(
        compareLines.filter((l) => !l.pendingPrice).map((l) => ({ price: l.amount, quantity: 1 })),
        compareFees,
        compareDiscount,
      )
      return {
        id: String(q.id),
        title: quoteShortTitle(text(q.title), project.name) || text(q.title),
        total: compareTotals.total,
        productTotal: compareTotals.productTotal,
        feeTotal: compareTotals.feeTotal,
        discount: compareDiscount,
        isMain: String(q.id) === mainId,
        lines: compareLines,
      }
    })
    .sort((a, b) => a.total - b.total)

  const isDemo =
    trimmed === 'demo' ||
    Boolean((project as { isDemoTemplate?: boolean | null }).isDemoTemplate) ||
    isDemoProjectName(project.name)

  const data: LandingShowcase = {
    isDemo,
    project: {
      name: projectDisplayName(project.name),
      customer: text(project.customerName),
      community: text(project.community),
      address: text(project.address),
      platform: text(project.platform),
    },
    sheets,
    pointCount: sheets.reduce((s, sh) => s + sh.points.length, 0),
    roomCount: new Set(points.map((p) => p.areaId).filter(Boolean)).size,
    quote,
    library: { products: catalog.length, brands: 27 },
  }

  // 演示链接（/share/demo）只能浏览，不能提交意向
  const rawTwin3d = (project as unknown as { twin3d?: unknown }).twin3d
  const hasTwin3d = hasAnyTwin3dShell(rawTwin3d)
  const twin3dFloors: ShareTwin3dFloorSummary[] = hasTwin3d
    ? listProjectTwin3dFloors(project.pointMap, rawTwin3d)
        .floors.filter((f) => f.hasShell)
        .map(({ sheetId, name, floorTag, areaCount, pointCount }) => ({
          sheetId,
          name,
          floorTag,
          areaCount,
          pointCount,
        }))
    : []

  return {
    data,
    company,
    compare,
    projectId: String(project.id),
    canSubmit: trimmed !== 'demo',
    state,
    passwordHash: access.status === 'expired' ? null : access.passwordHash,
    hasTwin3d,
    twin3dFloors,
  }
}

/** 业主免登录分享页：与新版无框极简官网统一的全屏 100svh 沉浸式舞台（3D/2D + 右侧两栏报价与方案抽屉）。 */
export default async function ClientSharePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>
  searchParams?: Promise<{ readonly?: string }>
}) {
  const { token } = await params
  const sp = (await searchParams) ?? {}
  const readonly3d = sp.readonly === '1'
  const shared = await loadSharedShowcase(token)
  if (!shared) notFound()
  const {
    data,
    company,
    compare,
    canSubmit,
    state,
    passwordHash,
    projectId,
    hasTwin3d,
    twin3dFloors,
  } = shared

  // 链接已过期：给出明确说明，绝不泄露任何方案/报价数据。
  if (state.status === 'expired') {
    return <SharedLinkExpired />
  }

  // 设了访问密码且本次会话还没通过校验：先给密码锁屏，绝不把方案/价格传给客户端组件。
  if (passwordHash && !(await isShareUnlocked(token, passwordHash))) {
    return <UnlockForm token={token} />
  }

  return (
    <section data-share-root className="min-h-svh overflow-x-clip">
      <ShareImmersiveStage
        shareToken={token}
        projectId={projectId}
        data={data}
        company={company}
        compare={compare}
        canSubmit={canSubmit}
        hasTwin3d={hasTwin3d}
        floors={twin3dFloors}
        readonly3d={readonly3d}
        footerSlot={
          <>
            <span>{company.name}</span>
            {company.phone ? (
              <>
                <span aria-hidden>·</span>
                <span>{company.phone}</span>
              </>
            ) : null}
            <span aria-hidden>·</span>
            <a href={ICP_FILING_URL} target="_blank" rel="noopener noreferrer">
              {ICP_FILING}
            </a>
          </>
        }
      />
    </section>
  )
}
