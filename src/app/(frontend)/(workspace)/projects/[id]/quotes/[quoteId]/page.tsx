import { notFound, redirect } from 'next/navigation'

import { relId } from '@/lib/access'
import { getCatalog, resolveMediaUrl } from '@/lib/cached-data'
import type { StoredScene } from '@/lib/point-scene'
import { parseShareConfig } from '@/lib/project-access'
import { isPendingQuotePrice } from '@/lib/quotes'
import type { Media, Project } from '@/payload-types'

import { getProject, getProjectDeals } from '../../project-data'
import { QuoteEditor, type ProductOption } from './quote-editor'

export default async function QuotePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; quoteId: string }>
  searchParams: Promise<{ pending?: string; view?: string }>
}) {
  const { id, quoteId } = await params
  const { pending, view } = await searchParams
  const { user, payload, project, archived, role } = await getProject(id)
  const [quote, deals, catalog, shareDoc] = await Promise.all([
    payload
      .findByID({
        collection: 'quotes',
        id: quoteId,
        depth: 1,
        user,
        overrideAccess: false,
        populate: { projects: { pointMap: true, defaultProducts: true }, products: { name: true } },
      })
      .catch(() => null),
    getProjectDeals(id),
    getCatalog(),
    payload
      .findByID({
        collection: 'projects',
        id: project.id,
        depth: 0,
        overrideAccess: true,
        select: { shareConfig: true } as never,
      })
      .catch(() => null),
  ])
  if (!quote) notFound()
  // 报价不属于这个项目（例如旧链接）时跳到它所在的项目
  const quoteProjectId = relId(quote.project)
  if (quoteProjectId !== String(project.id))
    redirect(quoteProjectId ? `/projects/${quoteProjectId}/quotes/${quoteId}` : '/projects')

  // 确保项目拥有持久化业主分享 token（与归档页同源，避免未访问归档页时报价页无法直接分享给业主）
  const rawShare = (shareDoc as { shareConfig?: unknown } | null)?.shareConfig
  const hasPersistedShareToken =
    Boolean(rawShare) && typeof (rawShare as { token?: unknown })?.token === 'string'
  const shareConfig = parseShareConfig(rawShare)
  let ownerShareToken: string | null = null
  if (hasPersistedShareToken) {
    ownerShareToken = shareConfig.enabled !== false ? shareConfig.token : null
  } else if (role === 'owner') {
    await payload
      .update({
        collection: 'projects',
        id: project.id,
        data: { shareConfig } as never,
        overrideAccess: true,
        depth: 0,
      })
      .catch(() => null)
    ownerShareToken = shareConfig.enabled !== false ? shareConfig.token : null
  }

  const populated = typeof quote.project === 'object' ? (quote.project as Project) : null
  const rawScene = (populated?.pointMap ?? null) as Partial<StoredScene> | null
  const projectScene = rawScene?.elements
    ? {
        elements: rawScene.elements,
        files: rawScene.files ?? {},
        ...(rawScene.appState ? { appState: rawScene.appState } : {}),
      }
    : null
  const byId = new Map(catalog.map((p) => [p.id, p]))

  // 在售产品可选；下架产品也下发基础信息，用于已有行显示与对比
  const options: ProductOption[] = catalog.map((p) => ({
    id: p.id,
    name: p.name,
    shortName: p.shortName?.trim() ?? '',
    sku: p.sku,
    unit: p.unit,
    price: p.price,
    marketPrice: p.marketPrice ?? null,
    status: p.status,
    tags: p.tags,
    deviceType: p.deviceType,
    brand: p.brand ? { slug: p.brand.slug, name: p.brand.name, logo: p.brand.logo } : null,
    platforms: p.platforms,
    image: p.image?.url ?? null,
    hasJdLink: Boolean(p.hasJdLink),
    hasTaobaoUrl: Boolean(p.hasTaobaoUrl),
    hasTaobaoTpwd: Boolean(p.hasTaobao),
  }))

  const contract = deals.contract
  const usesThisQuote = relId(contract?.quote) === String(quote.id)
  const lockReason = archived
    ? '项目已归档，报价只读。需要修改时请在「归档」里恢复项目。'
    : role === 'read'
      ? '你对该项目仅有查看权限，报价处于只读模式。'
      : usesThisQuote && contract?.status === 'signed'
        ? `这份报价已用于已签订的合同 ${contract.number}，内容已锁定。需要修改时请先在「合同」里撤销签订。`
        : null
  const pendingCount = Number(pending)

  return (
    <QuoteEditor
      quote={{
        id: String(quote.id),
        title: quote.title,
        status: quote.status,
        updatedAt: quote.updatedAt ?? null,
        discount: quote.discount ?? 0,
        notes: quote.notes ?? '',
        items: (quote.items ?? []).map((i) => {
          const productId = relId(i.product)
          const snapshot =
            i.image && typeof i.image === 'object' ? resolveMediaUrl(i.image as Media) : null
          const live = productId ? byId.get(productId) : undefined
          const pendingPrice = isPendingQuotePrice(i, live)
          return {
            key: i.id ?? crypto.randomUUID(),
            id: i.id ?? null,
            product: productId,
            deviceType: i.deviceType ?? live?.deviceType ?? null,
            image: snapshot ?? live?.image?.url ?? null,
            name: i.name,
            // 老报价没有短名快照时不回填：列表按「无短名 → 显示完整名称」处理
            shortName: i.shortName?.trim() ?? '',
            sku: i.sku ?? '',
            unit: i.unit ?? '',
            price: pendingPrice ? 0 : i.price,
            pendingPrice,
            quantity: i.quantity,
          }
        }),
        fees: (quote.fees ?? []).map((f) => ({
          key: f.id ?? crypto.randomUUID(),
          name: f.name,
          amount: f.amount,
        })),
      }}
      project={{
        id: String(project.id),
        name: project.name,
        customerName: project.customerName ?? '',
      }}
      projectQuotes={deals.quotes.map((q) => ({
        id: String(q.id),
        title: q.title,
        total: q.total ?? 0,
      }))}
      projectScene={projectScene}
      projectDefaults={populated?.defaultProducts ?? null}
      projectPlatform={project.platform ?? null}
      products={options}
      readOnly={Boolean(lockReason)}
      lockReason={lockReason}
      contract={
        contract ? { number: contract.number, status: contract.status, usesThisQuote } : null
      }
      ownerShareToken={ownerShareToken}
      pendingPoints={Number.isInteger(pendingCount) && pendingCount > 0 ? pendingCount : 0}
      initialViewMode={view === 'document' ? 'document' : 'edit'}
    />
  )
}
