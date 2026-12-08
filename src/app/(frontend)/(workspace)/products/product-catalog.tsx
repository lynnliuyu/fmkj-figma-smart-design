'use client'

import Image from 'next/image'
import { useEffect, useState } from 'react'
import { ImageIcon } from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'

import { DeviceSymbol } from '@/components/device-symbol'
import { JdLinkButton } from '@/components/jd-link-button'
import { useWorkspaceChrome } from '@/components/workspace-chrome'
import type { CatalogProduct } from '@/lib/cached-data'
import { categoryOf, deviceTypeOf } from '@/lib/device-types'
import { PRICE_PENDING_LABEL, formatYuan, type ProductView } from '@/lib/product-display'
import { cn } from '@/lib/utils'

import { ProductDetailDrawer } from './product-detail-drawer'

/**
 * 产品库的双视图（画廊卡片 / 紧凑列表）+ 右侧详情抽屉。
 *
 * 为什么整块是一个客户端组件：点任意产品要立刻打开抽屉、抽屉里改完要就地更新那一张卡。
 * 筛选、排序、分页仍然留在服务端（URL 查询参数），所以这里不持有任何筛选状态。
 */
export function ProductCatalog({
  products,
  view,
  showStatus,
  canEdit,
  isAdmin = false,
}: {
  products: CatalogProduct[]
  view: ProductView
  /** 只有在「全部 / 下架」时才有必要显示状态徽章；默认「在售」不重复这一列。 */
  showStatus: boolean
  /** 成员（启用中）才显示快捷编辑。服务端仍会再校验一次。 */
  canEdit: boolean
  /** 仅系统管理员可见扩展操作区；普通成员绝不渲染。 */
  isAdmin?: boolean
}) {
  const { activeRightPanel, setActiveRightPanel } = useWorkspaceChrome()
  const [openId, setOpenId] = useState<string | null>(null)
  // 保存成功后覆盖单个产品：抽屉关闭前列表立刻反映新价格，不必等整页刷新。
  const [patched, setPatched] = useState<Record<string, CatalogProduct>>({})
  const items = products.map((p) => patched[p.id] ?? p)
  const selected = openId ? (items.find((p) => p.id === openId) ?? null) : null

  // 右侧抽屉与 AI 副驾互斥：AI 展开时自动收起详情，避免两栏并开
  useEffect(() => {
    if (activeRightPanel === 'ai' && openId !== null) {
      setOpenId(null)
    }
  }, [activeRightPanel, openId])

  useEffect(() => {
    return () => {
      setActiveRightPanel((prev) => (prev === 'detail' ? 'none' : prev))
    }
  }, [setActiveRightPanel])

  const openDetail = (id: string) => {
    setOpenId(id)
    setActiveRightPanel('detail')
  }

  const closeDetail = () => {
    setOpenId(null)
    setActiveRightPanel((prev) => (prev === 'detail' ? 'none' : prev))
  }

  return (
    <>
      {view === 'list' ? (
        <ProductListView items={items} showStatus={showStatus} onOpen={openDetail} />
      ) : (
        <ProductGalleryView items={items} showStatus={showStatus} onOpen={openDetail} />
      )}
      <ProductDetailDrawer
        product={selected}
        canEdit={canEdit}
        isAdmin={isAdmin}
        onClose={closeDetail}
        onSaved={(next) => setPatched((prev) => ({ ...prev, [next.id]: next }))}
      />
    </>
  )
}

const compactPlatforms = (platforms: string[]) => {
  const shown = platforms.slice(0, 3)
  const rest = platforms.length - shown.length
  return { shown, rest }
}

function PlatformChips({ platforms, className }: { platforms: string[]; className?: string }) {
  if (!platforms.length) return null
  const { shown, rest } = compactPlatforms(platforms)
  return (
    <span className={cn('flex min-w-0 flex-wrap gap-1', className)}>
      {shown.map((p) => (
        <span
          key={p}
          className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] leading-4 font-medium text-muted-foreground"
        >
          {p}
        </span>
      ))}
      {rest > 0 ? (
        <span className="rounded-full bg-muted px-1.5 py-0.5 text-[10px] leading-4 text-muted-foreground">
          +{rest}
        </span>
      ) : null}
    </span>
  )
}

function PriceLine({ product, size = 'sm' }: { product: CatalogProduct; size?: 'sm' | 'lg' }) {
  // price = 0 是「还没定价」而不是「不要钱」：按待查价处理，别把 ¥0 印给客户看
  const price = formatYuan(product.price > 0 ? product.price : null)
  const market = formatYuan(product.marketPrice)
  return (
    <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
      {price ? (
        <span className={cn('font-semibold tabular-nums', size === 'lg' ? 'text-base' : 'text-sm')}>
          {price}
        </span>
      ) : (
        <span className="rounded-full bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
          {PRICE_PENDING_LABEL}
        </span>
      )}
      {market ? (
        <span className="text-[11px] tabular-nums text-muted-foreground">参考 {market}</span>
      ) : null}
    </span>
  )
}

export function ProductGalleryView({
  items,
  showStatus,
  onOpen,
}: {
  items: CatalogProduct[]
  showStatus: boolean
  onOpen: (id: string) => void
}) {
  return (
    <ul className="product-gallery-grid grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3">
      {items.map((p) => {
        const type = deviceTypeOf(p.deviceType)
        const category = categoryOf(type?.category)
        return (
          <li key={p.id} className="min-w-0">
            <div
              data-slot="product-gallery-card"
              className={cn(
                'group flex h-full w-full min-w-0 flex-col overflow-hidden rounded-2xl border-0 bg-card shadow-xs ring-1 ring-border',
                'transition-[box-shadow,transform] duration-200 ease-out-quart hover:shadow-md motion-safe:hover:-translate-y-0.5',
                'has-[button:focus-visible]:ring-3 has-[button:focus-visible]:ring-ring/35',
              )}
            >
              <button
                type="button"
                onClick={() => onOpen(p.id)}
                aria-label={`查看 ${p.name} 详情`}
                className="flex w-full min-w-0 flex-1 flex-col text-left focus-visible:outline-none"
              >
                <span
                  className={cn(
                    'relative block aspect-[4/3] w-full overflow-hidden',
                    p.image ? 'bg-white' : 'bg-muted/50',
                  )}
                >
                  {p.image ? (
                    <Image
                      src={p.image.url}
                      alt={p.image.alt || p.name}
                      fill
                      loading="lazy"
                      sizes="(min-width: 1280px) 22vw, (min-width: 1024px) 30vw, 46vw"
                      className="object-contain p-3 transition-transform duration-200 ease-out-quart group-hover:scale-[1.03]"
                    />
                  ) : (
                    <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-muted-foreground">
                      <ImageIcon className="size-5" aria-hidden />
                      <span className="text-[11px]">缺主图</span>
                    </span>
                  )}
                  {showStatus ? (
                    <span className="absolute top-2 left-2">
                      <Badge
                        variant="neutral"
                        label={p.status === 'inactive' ? '已下架' : '在售'}
                      />
                    </span>
                  ) : null}
                </span>

                <span className="flex w-full min-w-0 flex-1 flex-col gap-1.5 px-3 pt-3">
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-sm font-medium text-foreground" title={p.name}>
                      {p.name}
                    </span>
                    <span className="truncate text-[11px] text-muted-foreground">
                      {p.shortName ? `${p.shortName} · ${p.sku}` : p.sku}
                    </span>
                  </span>

                  <span className="flex min-w-0 items-center gap-2 text-[11px] text-muted-foreground">
                    {p.brand ? (
                      <span className="truncate rounded bg-muted px-1.5 py-0.5">
                        {p.brand.name}
                      </span>
                    ) : null}
                    <span className="flex min-w-0 items-center gap-1">
                      <span className="size-3 shrink-0" style={{ color: category?.color }}>
                        <DeviceSymbol type={p.deviceType} />
                      </span>
                      <span className="truncate">{type?.name ?? '设备类型待补'}</span>
                    </span>
                  </span>

                  <PlatformChips platforms={p.platforms} />
                </span>
              </button>

              <div className="mt-auto flex items-center justify-between gap-2 px-3 pt-2 pb-3">
                <div className="min-w-0">
                  <PriceLine product={p} />
                </div>
                {p.hasJdLink === true ? (
                  <JdLinkButton productId={p.id} productName={p.name} />
                ) : null}
              </div>
            </div>
          </li>
        )
      })}
    </ul>
  )
}

const rowClass = 'flex w-full min-w-0 items-center gap-3 px-4 py-2.5 text-left sm:px-5'
const colPlatform = 'hidden w-32 shrink-0 md:block'
const colDevice = 'hidden w-28 shrink-0 lg:block'
const colBrand = 'hidden w-24 shrink-0 xl:block'
const colStatus = 'w-20 shrink-0'
const colPrice = 'w-20 shrink-0 text-right sm:w-32'
const colJd = 'flex w-16 shrink-0 justify-end sm:w-18'

export function ProductListView({
  items,
  showStatus,
  onOpen,
}: {
  items: CatalogProduct[]
  showStatus: boolean
  onOpen: (id: string) => void
}) {
  return (
    <div className="overflow-hidden rounded-2xl border-0 bg-card shadow-xs ring-1 ring-border">
      <div
        className={cn(
          rowClass,
          'hidden border-b border-border/60 bg-muted/35 py-2.5 text-xs font-medium text-muted-foreground sm:flex',
        )}
        aria-hidden
      >
        <span className="w-12 shrink-0" />
        <span className="min-w-0 flex-1">产品</span>
        <span className={colPlatform}>适用生态</span>
        <span className={colDevice}>设备类型</span>
        <span className={colBrand}>品牌</span>
        {showStatus ? <span className={colStatus}>状态</span> : null}
        <span className={colPrice}>售价</span>
        <span className={colJd} />
      </div>
      <ul className="divide-y divide-border/60">
        {items.map((p) => {
          const type = deviceTypeOf(p.deviceType)
          const category = categoryOf(type?.category)
          return (
            <li
              key={p.id}
              data-slot="product-list-row"
              className="flex w-full min-w-0 items-center gap-3 pr-4 transition-colors hover:bg-accent/60 sm:pr-5"
            >
              <button
                type="button"
                onClick={() => onOpen(p.id)}
                aria-label={`查看 ${p.name} 详情`}
                className="flex min-w-0 flex-1 items-center gap-3 py-2.5 pl-4 text-left focus-visible:ring-3 focus-visible:ring-ring/35 focus-visible:outline-none sm:pl-5"
              >
                <span className="relative block size-12 shrink-0 overflow-hidden rounded-md bg-white ring-1 ring-border">
                  {p.image ? (
                    <Image
                      src={p.image.url}
                      alt={p.image.alt || p.name}
                      fill
                      loading="lazy"
                      sizes="48px"
                      className="object-contain p-1"
                    />
                  ) : (
                    <ImageIcon
                      className="absolute inset-0 m-auto size-4 text-muted-foreground"
                      aria-hidden
                    />
                  )}
                </span>

                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-sm font-medium" title={p.name}>
                    {p.name}
                  </span>
                  <span className="truncate text-[11px] text-muted-foreground">
                    {p.shortName ? `${p.shortName} · ${p.sku}` : p.sku}
                  </span>
                </span>

                <span className={colPlatform}>
                  <PlatformChips platforms={p.platforms} />
                </span>

                <span className={cn(colDevice, 'truncate text-xs text-muted-foreground')}>
                  <span className="flex items-center gap-1.5">
                    <span className="size-3.5 shrink-0" style={{ color: category?.color }}>
                      <DeviceSymbol type={p.deviceType} />
                    </span>
                    <span className="truncate">{type?.name ?? '待补'}</span>
                  </span>
                </span>

                <span className={cn(colBrand, 'truncate text-xs text-muted-foreground')}>
                  {p.brand?.name ?? '—'}
                </span>

                {showStatus ? (
                  <span className={colStatus}>
                    <Badge variant="neutral" label={p.status === 'inactive' ? '已下架' : '在售'} />
                  </span>
                ) : null}

                <span className={colPrice}>
                  <PriceLine product={p} />
                </span>
              </button>
              <div className={colJd}>
                {p.hasJdLink === true ? (
                  <JdLinkButton productId={p.id} productName={p.name} />
                ) : null}
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
