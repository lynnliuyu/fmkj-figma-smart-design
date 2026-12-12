import { EmptyState } from '@/components/empty-state'
import Form from 'next/form'
import Link from 'next/link'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  List,
  PackageSearch,
  Search,
  X,
} from 'lucide-react'

import { FilterTabs } from '@/components/filter-tabs'
import { LinkPending } from '@/components/link-pending'
import { PageHeader } from '@/components/page-header'
import { Button } from '@astryxdesign/core/Button'
import { SearchField } from '@/components/search-field'
import { appAuth } from '@/lib/app-auth'
import { pageTitle } from '@/lib/brand'
import { getBrands, getCatalog, type CatalogProduct } from '@/lib/cached-data'
import { DEVICE_GROUPS, deviceTypeOf } from '@/lib/device-types'
import { canQuickEditProduct } from '@/lib/product-quick-edit'
import { PRODUCT_PLATFORMS } from '@/lib/product-platforms'
import {
  MISSING_FILTERS,
  VIEW_MODES,
  isMissingFilter,
  matchesMissingFilter,
  productViewOf,
  type MissingFilter,
} from '@/lib/product-display'
import { cn } from '@/lib/utils'
import { redirectToLogin } from '@/lib/login-redirect'
import { isPlatformOperator } from '@/lib/platform-operator'

import { ProductCardSizeToggle } from './product-card-size'
import { ProductCatalog } from './product-catalog'
import { SortToggle } from './sort-toggle'

export const metadata = { title: pageTitle('产品库') }

const SORTS = [
  { value: '', label: '名称' },
  { value: 'price-asc', label: '价格从低到高' },
  { value: 'price-desc', label: '价格从高到低' },
  { value: 'updated', label: '最近更新' },
] as const

const STATUSES = [
  { value: '', label: '在售' },
  { value: 'inactive', label: '下架' },
  { value: 'all', label: '全部' },
] as const

type Params = {
  q?: string
  cat?: string
  brand?: string
  status?: string
  sort?: string
  page?: string
  view?: string
  platform?: string
  missing?: string
}

/**
 * 唯一合法的查询参数集合（issue #297）。
 * 旧书签里的 `type/min/max/img` 等死参数仍然能打开页面，只是不再参与筛选。
 */
const KEYS = ['q', 'cat', 'brand', 'status', 'sort', 'page', 'view', 'platform', 'missing'] as const

const PAGE_SIZE = 48

/** 缺项筛选在 URL 里用逗号分隔（`missing=price,image`），这里按固定顺序归一，保证链接可比较。 */
const parseMissing = (raw: string): MissingFilter[] =>
  MISSING_FILTERS.map((m) => m.value).filter(
    (v): v is MissingFilter => isMissingFilter(v) && raw.split(',').includes(v),
  )

export default async function ProductsPage({ searchParams }: { searchParams: Promise<Params> }) {
  const user = await appAuth.getCurrentUser()
  if (!user) return redirectToLogin()
  const sp = await searchParams
  const f = Object.fromEntries(
    KEYS.map((k) => [k, typeof sp[k] === 'string' ? sp[k]!.trim() : '']),
  ) as Record<(typeof KEYS)[number], string>

  const brandSet = new Set(f.brand ? f.brand.split(',').filter(Boolean) : [])
  const missing = parseMissing(f.missing)
  const platform = PRODUCT_PLATFORMS.includes(f.platform as never) ? f.platform : ''
  const view = productViewOf(f.view)
  const [catalog, brands, isAdmin] = await Promise.all([
    getCatalog(),
    getBrands(),
    isPlatformOperator(user),
  ])

  // 状态之外的条件先算一遍：一边给各筛选项计数，一边得到最终列表。
  const byStatus = catalog.filter((p) =>
    f.status === 'all'
      ? true
      : f.status === 'inactive'
        ? p.status === 'inactive'
        : p.status === 'active',
  )
  const keyword = f.q.toLowerCase()
  const match = (p: CatalogProduct, skip?: 'cat' | 'brand' | 'platform' | 'missing') =>
    (!keyword ||
      (
        p.searchText ??
        `${p.name} ${p.sku} ${p.brand?.name ?? ''} ${p.description ?? ''}`.toLowerCase()
      ).includes(keyword)) &&
    (skip === 'cat' ||
      !f.cat ||
      (p.categorySlug ?? deviceTypeOf(p.deviceType)?.category) === f.cat) &&
    (skip === 'brand' || brandSet.size === 0 || (p.brand && brandSet.has(p.brand.slug))) &&
    (skip === 'platform' || !platform || p.platforms.includes(platform)) &&
    (skip === 'missing' || missing.length === 0 || matchesMissingFilter(p, missing))

  const products = byStatus.filter((p) => match(p))
  products.sort((a, b) =>
    f.sort === 'price-asc'
      ? (a.price || Infinity) - (b.price || Infinity)
      : f.sort === 'price-desc'
        ? b.price - a.price
        : f.sort === 'updated'
          ? b.updatedAt.localeCompare(a.updatedAt)
          : Number(b.price > 0) - Number(a.price > 0) || a.name.localeCompare(b.name, 'zh-CN'),
  )

  const countBy = (
    skip: 'cat' | 'brand' | 'platform' | 'missing',
    key: (p: CatalogProduct) => string | string[] | null,
  ) => {
    const counts = new Map<string, number>()
    for (const p of byStatus) {
      if (!match(p, skip)) continue
      const value = key(p)
      for (const v of Array.isArray(value) ? value : value ? [value] : []) {
        counts.set(v, (counts.get(v) ?? 0) + 1)
      }
    }
    return counts
  }
  const catCounts = countBy('cat', (p) => p.categorySlug ?? null)
  const platformCounts = countBy('platform', (p) => p.platforms)
  const brandCounts = countBy('brand', (p) => p.brand?.slug ?? null)

  const visibleBrands = brands
    .filter((b) => (brandCounts.get(b.slug) ?? 0) > 0 || brandSet.has(b.slug))
    .sort((a, b) => (brandCounts.get(b.slug) ?? 0) - (brandCounts.get(a.slug) ?? 0))

  const href = (patch: Partial<Record<(typeof KEYS)[number], string>>) => {
    const params = new URLSearchParams()
    for (const k of KEYS) {
      const v = k in patch ? patch[k]! : k === 'page' ? '' : f[k]
      if (v) params.set(k, v)
    }
    const query = params.toString()
    return query ? `/products?${query}` : '/products'
  }
  const toggleBrand = (slug: string) => {
    const next = new Set(brandSet)
    if (next.has(slug)) next.delete(slug)
    else next.add(slug)
    return href({ brand: [...next].join(',') })
  }

  // 清空只清筛选条件，保留排序与视图（成员切到列表视图不想被重置）
  const filterParams = ['q', 'cat', 'brand', 'platform', 'missing'].filter((k) => f[k as never])
  const activeCount = filterParams.length + (f.status ? 1 : 0)
  const clearHref = href({
    q: '',
    cat: '',
    brand: '',
    platform: '',
    missing: '',
    status: '',
  })

  const pages = Math.max(1, Math.ceil(products.length / PAGE_SIZE))
  const page = Math.min(pages, Math.max(1, Number(f.page) || 1))
  const shown = products.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  const pageHref = (n: number) => {
    const h = href({})
    const q = n > 1 ? `page=${n}` : ''
    return q ? (h.includes('?') ? `${h}&${q}` : `${h}?${q}`) : h
  }

  const seg = (
    items: readonly { value: string; label: string }[],
    current: string,
    key: 'status',
    label: string,
  ) => (
    <FilterTabs
      label={label}
      items={items.map((it) => ({
        key: it.label,
        label: it.label,
        href: href({ [key]: it.value }),
        active: current === it.value,
      }))}
    />
  )

  const chipClass = (active: boolean) =>
    cn(
      'inline-flex h-7 shrink-0 items-center gap-1 rounded-md border px-2.5 text-xs font-medium transition-colors',
      'focus-visible:ring-3 focus-visible:ring-ring/35 focus-visible:outline-none',
      active
        ? 'border-primary/40 bg-primary/10 text-primary'
        : 'border-border bg-background text-muted-foreground hover:text-foreground',
    )

  return (
    <section className="flex w-full flex-col gap-4">
      <PageHeader
        title="产品库"
        description={
          <>
            <span className="tabular-nums">{byStatus.length}</span> 个
            {f.status === 'inactive' ? '下架' : f.status === 'all' ? '' : '在售'}产品 ·{' '}
            <span className="tabular-nums">{brands.length}</span> 个品牌
          </>
        }
        actions={
          <Form action="/products" className="flex w-full items-center sm:w-auto">
            {KEYS.filter((k) => !['q', 'page'].includes(k) && f[k]).map((k) => (
              <input key={k} type="hidden" name={k} value={f[k]} />
            ))}
            <div className="relative min-w-0 flex-1 sm:w-64 sm:flex-none">
              <Search
                aria-hidden
                className="pointer-events-none absolute top-1/2 left-3 z-10 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <SearchField
                name="q"
                defaultValue={f.q}
                placeholder="搜索名称、SKU、型号、品牌…"
                ariaLabel="搜索产品"
                controlClassName="h-9 rounded-full border-0 bg-card pl-9 text-sm shadow-2xs ring-1 ring-border"
              />
            </div>
          </Form>
        }
      />

      {/* 顶部收敛筛选区：轻盈紧凑两行排布，搜索/筛选/视图/卡片尺寸一步直达 */}
      <div className="flex flex-col gap-2.5 rounded-2xl border-0 bg-card p-3 shadow-xs ring-1 ring-border sm:p-3.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {seg(STATUSES, f.status, 'status', '销售状态')}
          <div className="ml-auto flex min-w-0 flex-wrap items-center gap-1.5">
            {activeCount ? (
              <Button variant="ghost" size="sm" href={clearHref} icon={<X />} label="清除筛选" />
            ) : null}
            <details className="relative">
              <summary
                className={cn(
                  chipClass(Boolean(platform)),
                  'cursor-pointer list-none',
                  '[&::-webkit-details-marker]:hidden',
                )}
              >
                {platform || '生态'}
                <ChevronDown className="size-3" aria-hidden />
              </summary>
              <div className="liquid-glass absolute right-0 z-30 mt-1.5 flex w-44 flex-col gap-0.5 rounded-2xl border border-glass-border p-1.5 shadow-lg">
                {platform ? (
                  <Link
                    href={href({ platform: '' })}
                    prefetch={false}
                    scroll={false}
                    className="flex h-8 items-center rounded-[10px] px-2.5 text-xs text-primary hover:bg-foreground/[0.06] dark:hover:bg-white/[0.08]"
                  >
                    全部生态
                  </Link>
                ) : null}
                {PRODUCT_PLATFORMS.map((value) => {
                  const active = platform === value
                  return (
                    <Link
                      key={value}
                      href={href({ platform: active ? '' : value })}
                      prefetch={false}
                      scroll={false}
                      aria-pressed={active}
                      className={cn(
                        'flex h-8 items-center justify-between rounded-[10px] px-2.5 text-xs hover:bg-foreground/[0.06] dark:hover:bg-white/[0.08]',
                        active ? 'font-medium text-foreground' : 'text-muted-foreground',
                      )}
                    >
                      <span>{value}</span>
                      <span className="tabular-nums">{platformCounts.get(value) ?? 0}</span>
                    </Link>
                  )
                })}
              </div>
            </details>
            <details className="relative">
              <summary
                className={cn(
                  chipClass(brandSet.size > 0),
                  'cursor-pointer list-none',
                  '[&::-webkit-details-marker]:hidden',
                )}
              >
                品牌
                {brandSet.size ? <span className="tabular-nums">{brandSet.size}</span> : null}
                <ChevronDown className="size-3" aria-hidden />
              </summary>
              <div className="liquid-glass absolute right-0 z-30 mt-1.5 flex max-h-80 w-64 max-w-[calc(100vw-2.5rem)] flex-col overflow-y-auto rounded-2xl border border-glass-border p-1.5 shadow-lg">
                {brandSet.size ? (
                  <Link
                    href={href({ brand: '' })}
                    prefetch={false}
                    scroll={false}
                    className="flex h-8 items-center rounded-md px-2 text-xs text-primary hover:bg-accent"
                  >
                    清除品牌筛选
                  </Link>
                ) : null}
                {visibleBrands.length ? (
                  visibleBrands.map((b) => {
                    const active = brandSet.has(b.slug)
                    return (
                      <Link
                        key={b.id}
                        href={toggleBrand(b.slug)}
                        prefetch={false}
                        scroll={false}
                        aria-pressed={active}
                        className={cn(
                          'flex h-8 items-center gap-2 rounded-md px-2 text-xs hover:bg-accent',
                          active ? 'font-medium text-foreground' : 'text-muted-foreground',
                        )}
                      >
                        <span
                          className={cn(
                            'flex size-3.5 shrink-0 items-center justify-center rounded-sm border',
                            active ? 'border-primary bg-primary' : 'bg-background',
                          )}
                        >
                          {active ? (
                            <svg viewBox="0 0 12 12" className="size-2.5 text-primary-foreground">
                              <path
                                d="M2 6.5 4.5 9 10 3.5"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.8"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                          ) : null}
                        </span>
                        <span className="truncate">{b.name}</span>
                        <span className="ml-auto tabular-nums">{brandCounts.get(b.slug) ?? 0}</span>
                      </Link>
                    )
                  })
                ) : (
                  <span className="px-2 py-1.5 text-xs text-muted-foreground">
                    当前条件下没有品牌
                  </span>
                )}
              </div>
            </details>
            <nav
              aria-label="视图"
              className="inline-flex h-8 items-center gap-0.5 rounded-full bg-foreground/[0.06] p-0.5 dark:bg-white/[0.08]"
            >
              {VIEW_MODES.map((mode) => {
                const active = view === mode.value
                const Icon = mode.value === 'list' ? List : LayoutGrid
                return (
                  <Link
                    key={mode.value}
                    href={href({ view: mode.value === 'gallery' ? '' : mode.value })}
                    prefetch={false}
                    scroll={false}
                    aria-label={mode.label}
                    title={mode.label}
                    aria-current={active ? 'true' : undefined}
                    className={cn(
                      'inline-flex size-7 items-center justify-center rounded-full transition-colors',
                      'focus-visible:ring-3 focus-visible:ring-ring/35 focus-visible:outline-none',
                      active
                        ? 'bg-background text-foreground shadow-xs dark:bg-white/[0.15] dark:text-white'
                        : 'text-muted-foreground hover:text-foreground',
                    )}
                  >
                    <Icon className="size-4" aria-hidden />
                  </Link>
                )
              })}
            </nav>
            <ProductCardSizeToggle view={view} />
            <SortToggle
              items={SORTS.map((it) => ({
                value: it.value,
                label: it.label,
                href: href({ sort: it.value }),
                active: f.sort === it.value,
              }))}
            />
          </div>
        </div>

        <div className="min-w-0 border-t border-border/50 pt-2.5">
          <nav
            aria-label="设备大类"
            data-slot="product-category-filter"
            className="flex max-w-full min-w-0 items-center overflow-x-auto [scrollbar-width:none] sm:overflow-visible"
          >
            <div className="flex min-w-max items-center gap-1.5 sm:min-w-0 sm:flex-wrap">
              {[
                {
                  key: 'all',
                  name: '全部',
                  color: null as string | null,
                  href: href({ cat: '' }),
                  active: !f.cat,
                  count: byStatus.filter((p) => match(p, 'cat')).length,
                },
                ...DEVICE_GROUPS.map(({ category }) => ({
                  key: category.slug,
                  name: category.name,
                  color: category.color,
                  href: href({ cat: f.cat === category.slug ? '' : category.slug }),
                  active: f.cat === category.slug,
                  count: catCounts.get(category.slug) ?? 0,
                })),
              ].map((item) => {
                const empty = item.key !== 'all' && item.count === 0
                return (
                  <Link
                    key={item.key}
                    href={item.href}
                    prefetch={false}
                    scroll={false}
                    aria-current={item.active ? 'true' : undefined}
                    data-active={item.active ? 'true' : 'false'}
                    data-empty={empty ? 'true' : 'false'}
                    className={cn(
                      'relative inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium whitespace-nowrap transition-[color,background-color,border-color,box-shadow] duration-150',
                      'focus-visible:ring-3 focus-visible:ring-ring/35 focus-visible:outline-none',
                      item.active
                        ? 'border-transparent bg-[var(--openui-inverted-bg)] text-[var(--openui-text-inverted)] shadow-2xs'
                        : empty
                          ? 'border-border/60 bg-transparent text-muted-foreground/60 hover:border-border hover:bg-muted/40 hover:text-muted-foreground'
                          : 'border-border bg-background text-fg-secondary hover:border-border-strong hover:bg-muted/45 hover:text-foreground dark:bg-white/[0.03] dark:hover:bg-white/[0.08]',
                    )}
                  >
                    <LinkPending />
                    {item.color ? (
                      <span
                        aria-hidden
                        className={cn(
                          'size-2 shrink-0 rounded-full',
                          empty && !item.active && 'opacity-45',
                        )}
                        style={{ background: item.color }}
                      />
                    ) : null}
                    <span>{item.name}</span>
                    <span
                      className={cn(
                        'text-[11px] font-normal tabular-nums',
                        item.active
                          ? 'opacity-75'
                          : empty
                            ? 'text-muted-foreground/50'
                            : 'text-muted-foreground/80',
                      )}
                    >
                      {item.count}
                    </span>
                  </Link>
                )
              })}
            </div>
          </nav>
        </div>
      </div>

      {products.length === 0 ? (
        <EmptyState
          icon={<PackageSearch className="size-5" />}
          title="没有找到符合条件的产品"
          description="换个关键词或筛选条件试试。"
          action={<Button variant="secondary" size="sm" href={clearHref} label="清除筛选" />}
        />
      ) : (
        <ProductCatalog
          products={shown}
          view={view}
          showStatus={f.status !== ''}
          canEdit={canQuickEditProduct(user)}
          isAdmin={isAdmin}
        />
      )}

      {pages > 1 ? (
        <nav className="flex items-center justify-center gap-2 pt-2" aria-label="分页">
          {page > 1 ? (
            <Button
              variant="secondary"
              size="sm"
              href={pageHref(page - 1)}
              icon={<ChevronLeft />}
              label="上一页"
            />
          ) : null}
          <span className="px-2 text-sm text-muted-foreground tabular-nums">
            {page} / {pages}
          </span>
          {page < pages ? (
            <Button
              variant="secondary"
              size="sm"
              href={pageHref(page + 1)}
              icon={<ChevronRight />}
              label="下一页"
            />
          ) : null}
        </nav>
      ) : null}
    </section>
  )
}
