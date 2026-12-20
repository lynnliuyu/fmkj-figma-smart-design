import Image from 'next/image'
import { notFound, redirect } from 'next/navigation'

import { PendingQuotePrices } from '@/components/pending-quote-prices'
import { PrintToolbar } from '@/components/print-toolbar'
import {
  DocArticle,
  DocFacts,
  DocFooter,
  DocHeader,
  DocRoot,
  DocSignatures,
  DocTitle,
  docTable,
} from '@/documents/parts'
import { docToolbarGroups, resolveDocSetup } from '@/documents/registry'
import { relId } from '@/lib/access'
import { appAuth } from '@/lib/app-auth'
import { getCatalog, resolveMediaUrl } from '@/lib/cached-data'
import { categoryOfType, DEVICE_CATEGORIES } from '@/lib/device-types'
import { getPayloadClient } from '@/lib/payload'
import type { StoredScene } from '@/lib/point-scene'
import { quoteShortTitle } from '@/lib/project-name'
import { buildQuoteFloorGroups } from '@/lib/quote-areas'
import { isEmptyDraftQuote, isPendingQuotePrice, quoteTotals, yuan } from '@/lib/quotes'
import { appendReturnTo, resolveContextualBack } from '@/lib/safe-return-to'
import { cn } from '@/lib/utils'
import type { Media, Project, User } from '@/payload-types'
import {
  QuoteAppendixPlans,
  QuoteBudgetLayout,
  QuoteDetailedLayout,
  QuoteStandardLayout,
  QuoteSystemLayout,
  type PrintQuoteItem,
  type QuotePrintContext,
  type QuoteSystemGroup,
} from './quote-print-layouts'

export const metadata = { title: '报价单', robots: { index: false, follow: false } }

type Search = {
  layout?: string
  template?: string
  style?: string
  markers?: string
  plans?: string
  from?: string
}

/** 给客户的报价单：A4 纵向，版式（分区 / 标准 / 图文 / 精简 / 按系统 / 预算概览）× 风格，可打印、导出 PDF 或图片。 */
export default async function PrintQuotePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<Search>
}) {
  const { id } = await params
  const sp = await searchParams
  const user = await appAuth.getCurrentUser()
  if (!user) redirect(`/login?from=/print/quotes/${id}`)
  const payload = await getPayloadClient()
  // depth: 1 填充 quote.project 与 items[].image，避免 depth: 2 递归展开所有产品嵌套关系与关联草稿
  const [quote, catalog] = await Promise.all([
    payload
      .findByID({ collection: 'quotes', id, depth: 1, user, overrideAccess: false })
      .catch(() => null),
    getCatalog(),
  ])
  if (!quote) notFound()

  const project = typeof quote.project === 'object' ? (quote.project as Project) : null
  const ownerId = project ? relId(project.owner) : null
  const [setup, owner, siblingQuotes] = await Promise.all([
    resolveDocSetup(
      'quote',
      { style: sp.style, layout: sp.layout ?? sp.template },
      ownerId || user.id,
    ),
    project && typeof project.owner === 'object' && project.owner
      ? Promise.resolve(project.owner as User)
      : ownerId
        ? (payload
            .findByID({
              collection: 'users',
              id: ownerId,
              depth: 0,
              overrideAccess: true,
              select: { name: true, phone: true },
            })
            .catch(() => null) as Promise<User | null>)
        : Promise.resolve(null),
    project
      ? payload
          .find({
            collection: 'quotes',
            where: { project: { equals: project.id } },
            sort: '-updatedAt',
            limit: 6,
            depth: 0,
            user,
            overrideAccess: false,
            select: { title: true, total: true },
          })
          .then((res) => res.docs)
      : Promise.resolve([]),
  ])

  const { style, company } = setup
  const allItems = quote.items ?? []
  const fees = quote.fees ?? []
  const productById = new Map(catalog.map((p) => [p.id, p]))
  const productIdOf = (i: PrintQuoteItem) =>
    typeof i.product === 'object' ? (i.product ? String(i.product.id) : null) : (i.product ?? null)

  const items: PrintQuoteItem[] = []
  const pendingPriceItems: PrintQuoteItem[] = []
  for (const item of allItems) {
    const productId = productIdOf(item)
    const liveProduct = productId ? productById.get(productId) : undefined
    if (isPendingQuotePrice(item, liveProduct)) pendingPriceItems.push(item)
    else items.push(item)
  }

  const pricedTotals = quoteTotals(items, fees, quote.discount ?? 0)
  const emptyDraft = isEmptyDraftQuote({
    status: quote.status,
    items: allItems,
    fees,
    discount: quote.discount,
  })
  const allPendingQuote =
    items.length === 0 &&
    pendingPriceItems.length > 0 &&
    pricedTotals.feeTotal === 0 &&
    !(quote.discount && quote.discount > 0)
  const totalDisplay = emptyDraft ? '—' : allPendingQuote ? '待报价' : yuan(pricedTotals.total)
  const imageOf = (i: PrintQuoteItem) => {
    if (i.image && typeof i.image === 'object') {
      const u = resolveMediaUrl(i.image as Media)
      if (u) return u
    }
    const pid = productIdOf(i)
    return pid ? (productById.get(pid)?.image?.url ?? null) : null
  }

  // 分区版：按点位图里的「楼层 → 房间」统计设备，单价与型号取自当前报价单
  const floors = project
    ? buildQuoteFloorGroups(
        project.pointMap as Partial<StoredScene> | null,
        project.defaultProducts,
        catalog,
        items.map((i) => ({
          product: productIdOf(i),
          deviceType: i.deviceType ?? null,
          image: imageOf(i),
          name: i.name,
          sku: i.sku ?? '',
          unit: i.unit ?? '',
          price: i.price,
          quantity: i.quantity,
        })),
      )
    : []

  const layout = setup.layout === 'area' && floors.length === 0 ? 'standard' : setup.layout
  const hasPlans = floors.some((f) => Boolean(f.sheetUrl))
  const markers: 'symbol' | 'product' = sp.markers === 'product' ? 'product' : 'symbol'
  const showPlans = sp.plans !== '0' && hasPlans
  const showImages =
    layout !== 'compact' &&
    layout !== 'budget' &&
    company.printProductImages &&
    items.some((i) => imageOf(i))

  // 单趟 O(N) 按设备系统分组汇总，供按系统 / 预算概览 / 图文版复用
  const rowsByCat = new Map<string, { item: PrintQuoteItem; i: number }[]>()
  const ungrouped: { item: PrintQuoteItem; i: number }[] = []
  for (let i = 0; i < items.length; i++) {
    const item = items[i]
    const slug = categoryOfType(item.deviceType)?.slug
    if (slug) {
      const list = rowsByCat.get(slug)
      if (list) list.push({ item, i })
      else rowsByCat.set(slug, [{ item, i }])
    } else {
      ungrouped.push({ item, i })
    }
  }
  const systems: QuoteSystemGroup[] = [
    ...DEVICE_CATEGORIES.flatMap((c) => {
      const rows = rowsByCat.get(c.slug)
      return rows?.length ? [{ key: c.slug, name: c.name, color: c.color as string, rows }] : []
    }),
    ...(ungrouped.length ? [{ key: 'none', name: '其他', color: '#525252', rows: ungrouped }] : []),
  ].map((g) => ({
    ...g,
    subtotal: g.rows.reduce((s, { item }) => s + item.price * item.quantity, 0),
    quantity: g.rows.reduce((s, { item }) => s + item.quantity, 0),
  }))

  const productSum = systems.reduce((s, g) => s + g.subtotal, 0) || 1
  const share = (n: number) => `${Math.round((n / productSum) * 100)}%`
  const date = new Date(quote.updatedAt).toLocaleDateString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  })
  const contact = [
    company.phone && `电话：${company.phone}`,
    company.email && `邮箱：${company.email}`,
    company.address && `地址：${company.address}`,
  ].filter(Boolean) as string[]
  const t = docTable(style)
  const base = `/print/quotes/${id}`
  const href = (patch: Partial<Search>) => {
    const q = new URLSearchParams({
      layout,
      style: style.id,
      markers,
      ...(sp.plans === '0' ? { plans: '0' } : {}),
    })
    for (const [k, v] of Object.entries(patch))
      if (v === undefined) q.delete(k)
      else q.set(k, v)
    return appendReturnTo(`${base}?${q.toString()}`, sp.from)
  }
  const resolvedBack = resolveContextualBack({
    from: sp.from,
    fallbackHref: project ? `/projects/${project.id}/quotes/${quote.id}` : '/projects',
    fallbackLabel: '返回报价单',
  })
  const address = [project?.community, project?.address].filter(Boolean).join(' ')
  const projectLabel = project?.name ?? null
  const quoteLabel = quoteShortTitle(quote.title, project?.name)
  const layoutCtx: QuotePrintContext = {
    style,
    t,
    systems,
    floors,
    items,
    fees,
    showImages,
    showPlans,
    markers,
    share,
    productById,
    productIdOf,
    imageOf,
  }

  return (
    <div className="min-h-screen bg-muted/40 pb-8 print:bg-white print:pb-0">
      <PrintToolbar
        back={resolvedBack}
        exportName={`${projectLabel ? `${projectLabel}-` : ''}${quoteLabel}-${setup.layouts.find((l) => l.value === layout)?.label ?? ''}`}
        groups={[
          ...(siblingQuotes.length > 1
            ? [
                {
                  label: '版本',
                  value: String(quote.id),
                  options: siblingQuotes.slice(0, 4).map((sq) => ({
                    value: String(sq.id),
                    label: `${sq.title.replace(project?.name ?? '', '').trim() || '报价'} ¥${(sq.total ?? 0).toLocaleString('zh-CN')}`,
                    href: `/print/quotes/${sq.id}?layout=${layout}&style=${style.id}&markers=${markers}`,
                  })),
                },
              ]
            : []),
          ...docToolbarGroups({ ...setup, layout }, (p) => href(p)),
          ...(hasPlans
            ? [
                {
                  label: '点位图',
                  value: showPlans ? markers : 'hide',
                  options: [
                    {
                      value: 'symbol',
                      label: '设备图标',
                      href: href({ markers: 'symbol', plans: undefined }),
                    },
                    {
                      value: 'product',
                      label: '产品图',
                      href: href({ markers: 'product', plans: undefined }),
                    },
                    { value: 'hide', label: '不含', href: href({ plans: '0' }) },
                  ],
                },
              ]
            : []),
        ]}
      />
      <DocRoot style={style}>
        <DocArticle className={layout === 'budget' ? 'px-[12mm] py-[10mm]' : undefined}>
          <DocHeader style={style} company={company} meta={date} />
          <div className={layout === 'budget' ? 'mt-5' : 'mt-7'}>
            <DocTitle
              style={style}
              no={
                layout === 'budget'
                  ? undefined
                  : emptyDraft
                    ? '—'
                    : allPendingQuote
                      ? '待报价'
                      : yuan(pricedTotals.total).replace('.00', '')
              }
              title={layout === 'budget' ? '方案预算概览' : '报价单'}
              subtitle={projectLabel ? `${projectLabel} · ${quoteLabel}` : quote.title}
              tag="QUOTATION"
            />
          </div>
          <DocFacts
            cols={layout === 'budget' ? 3 : 2}
            className={cn(
              'border-y border-doc-rule',
              layout === 'budget' ? 'mt-4 gap-x-5 py-3' : 'mt-6 py-4',
            )}
            items={[
              ['客户', project?.customerName],
              ['电话', project?.customerPhone],
              ['项目', projectLabel ?? quote.title],
              ['地址', address],
              ...(owner
                ? ([['联系人', `${owner.name}${owner.phone ? ` ${owner.phone}` : ''}`]] as [
                    string,
                    string,
                  ][])
                : []),
              ...(project?.platform ? ([['主平台', project.platform]] as [string, string][]) : []),
            ]}
          />

          <div className={layout === 'budget' ? 'mt-4' : 'mt-6'}>
            {layout === 'system' ? (
              <QuoteSystemLayout ctx={layoutCtx} />
            ) : layout === 'budget' ? (
              <QuoteBudgetLayout
                ctx={layoutCtx}
                pricedTotals={pricedTotals}
                discount={quote.discount ?? 0}
                emptyDraft={emptyDraft || allPendingQuote}
                totalDisplay={totalDisplay}
                hasPendingPrices={pendingPriceItems.length > 0}
              />
            ) : layout === 'detailed' ? (
              <QuoteDetailedLayout ctx={layoutCtx} />
            ) : (
              <QuoteStandardLayout ctx={layoutCtx} layout={layout} />
            )}
          </div>

          {layout !== 'budget' ? (
            <section
              data-pdf-block
              className="mt-4 ml-auto w-64 space-y-1 text-[12px] break-inside-avoid"
            >
              <div className="flex justify-between">
                <span className="text-doc-muted">产品小计</span>
                <span className="tabular-nums">
                  {emptyDraft ? '—' : yuan(pricedTotals.productTotal)}
                </span>
              </div>
              {pricedTotals.feeTotal ? (
                <div className="flex justify-between">
                  <span className="text-doc-muted">附加费用</span>
                  <span className="tabular-nums">{yuan(pricedTotals.feeTotal)}</span>
                </div>
              ) : null}
              {quote.discount ? (
                <div className="flex justify-between">
                  <span className="text-doc-muted">优惠</span>
                  <span className="tabular-nums">-{yuan(quote.discount)}</span>
                </div>
              ) : null}
              <div className="flex items-baseline justify-between border-t border-doc-ink/30 pt-2">
                <span className="doc-strong">
                  {pendingPriceItems.length ? '已定价合计' : '合计'}
                </span>
                <span className="doc-numeral text-[20px] text-doc-accent">{totalDisplay}</span>
              </div>
            </section>
          ) : null}

          {layout !== 'area' && layout !== 'budget' && showPlans ? (
            <QuoteAppendixPlans ctx={layoutCtx} />
          ) : null}

          <PendingQuotePrices
            className="mt-5 border-t border-doc-rule pt-3 text-[12px]"
            lines={pendingPriceItems.map((item) => ({ ...item, key: item.id }))}
          />
          {quote.notes ? (
            <section
              data-pdf-block
              className={cn(
                'border-t border-doc-rule pt-3 text-[12px] break-inside-avoid',
                layout === 'budget' ? 'mt-4' : 'mt-8',
              )}
            >
              <div className="doc-strong mb-1">备注</div>
              <p className="whitespace-pre-line text-doc-muted">{quote.notes}</p>
            </section>
          ) : null}

          {contact.length || company.qrCode?.url ? (
            <section
              className={cn(
                'flex items-center justify-between gap-6 border-t border-doc-rule pt-3 text-[12px] break-inside-avoid',
                layout === 'budget' ? 'mt-4' : 'mt-8',
              )}
            >
              <div>
                <div className="doc-strong mb-1">联系我们</div>
                {contact.map((line) => (
                  <p key={line} className="text-doc-muted">
                    {line}
                  </p>
                ))}
              </div>
              {company.qrCode ? (
                <figure className="flex flex-col items-center gap-1">
                  <Image
                    src={company.qrCode.url}
                    alt={company.qrCode.alt || '二维码'}
                    width={88}
                    height={88}
                    className={cn(
                      'object-contain',
                      layout === 'budget' ? 'size-[60px]' : 'size-[88px]',
                    )}
                    unoptimized
                  />
                  {company.qrCaption ? (
                    <figcaption className="text-[10px] text-doc-muted">
                      {company.qrCaption}
                    </figcaption>
                  ) : null}
                </figure>
              ) : null}
            </section>
          ) : null}

          <section
            data-pdf-block
            className={cn('break-inside-avoid', layout === 'budget' ? 'mt-4' : 'mt-8')}
          >
            <DocSignatures
              className={layout === 'budget' ? '[&>div]:space-y-4' : undefined}
              parties={[{ label: '客户确认签字' }, { label: `${company.name} 盖章` }]}
            />
            <DocFooter
              className={layout === 'budget' ? 'mt-4' : 'mt-6'}
              left={address || project?.name || ''}
              center={date}
              right={company.name}
            />
          </section>
        </DocArticle>
      </DocRoot>
    </div>
  )
}
