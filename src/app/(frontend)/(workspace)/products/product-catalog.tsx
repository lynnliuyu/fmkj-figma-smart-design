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

import {
  DEFAULT_PRODUCT_CARD_SIZE,
  useProductCardSize,
  type ProductCardSize,
} from './product-card-size'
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
  const [cardSize] = useProductCardSize()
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
        <ProductGalleryView
          items={items}
          showStatus={showStatus}
          onOpen={openDetail}
          cardSize={cardSize}
        />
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

const compactPlatforms = (platforms: string[], max = 3) => {
  const shown = platforms.slice(0, max)
  const rest = platforms.length - shown.length
  return { shown, rest }
}

function PlatformChips({
  platforms,
  max = 3,
  className,
}: {
  platforms: string[]
  max?: number
  className?: string
}) {
  if (!platforms.length) return null
  const { shown, rest } = compactPlatforms(platforms, max)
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

function PriceLine({
  product,
  size = 'sm',
  showMarket = true,
}: {
  product: CatalogProduct
  size?: 'xs' | 'sm' | 'lg'
  showMarket?: boolean
}) {
  // price = 0 是「还没定价」而不是「不要钱」：按待查价处理，别把 ¥0 印给客户看
  const price = formatYuan(product.price > 0 ? product.price : null)
  const market = showMarket ? formatYuan(product.marketPrice) : null
  return (
    <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
      {price ? (
        <span
          className={cn(
            'font-semibold tabular-nums',
            size === 'lg' ? 'text-base' : size === 'xs' ? 'text-xs' : 'text-sm',
          )}
        >
          {price}
        </span>
      ) : (
        <span
          className={cn(
            'rounded-full bg-muted px-1.5 py-0.5 font-medium text-muted-foreground',
            size === 'xs' ? 'text-[10px]' : 'text-[11px]',
          )}
        >
          {PRICE_PENDING_LABEL}
        </span>
      )}
      {market ? (
        <span className="text-[11px] tabular-nums text-muted-foreground">参考 {market}</span>
      ) : null}
    </span>
  )
}

export const PRODUCT_GALLERY_GRID_CLASSES: Record<ProductCardSize, string> = {
  sm: 'grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6',
  md: 'grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-4',
  lg: 'grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3',
}

const GALLERY_IMAGE_SIZES: Record<ProductCardSize, string> = {
  sm: '(min-width: 1280px) 15vw, (min-width: 1024px) 19vw, (min-width: 768px) 24vw, 46vw',
  md: '(min-width: 1024px) 23vw, (min-width: 640px) 31vw, 46vw',
  lg: '(min-width: 1024px) 30vw, (min-width: 640px) 46vw, 94vw',
}

/**
 * 产品缩略图舞台：
 * - 带浅灰展台底色与底部分隔线，避免白底/高留白产品图在白色卡片里视觉“消失”；
 * - 缺图或图片加载失败（404/损坏/零尺寸）时自动展示设备类型符号的精致占位，不再留空白白块。
 */
function ProductCardThumb({
  product,
  cardSize,
  categoryColor,
  typeLabel,
  showStatus,
}: {
  product: CatalogProduct
  cardSize: ProductCardSize
  categoryColor?: string
  typeLabel: string
  showStatus: boolean
}) {
  const isCompact = cardSize === 'sm'
  const isLarge = cardSize === 'lg'
  const imageUrl = product.image?.url ?? null
  const [failedUrl, setFailedUrl] = useState<string | null>(null)
  const hasUsableImage = Boolean(imageUrl && failedUrl !== imageUrl)

  return (
    <span
      className={cn(
        'relative block w-full overflow-hidden border-b border-border/45',
        isCompact ? 'aspect-[5/4]' : 'aspect-[4/3]',
        hasUsableImage ? 'bg-muted/20 dark:bg-white/95' : 'bg-muted/45',
      )}
    >
      {hasUsableImage && imageUrl ? (
        <Image
          src={imageUrl}
          alt={product.image?.alt || product.name}
          fill
          loading="lazy"
          sizes={GALLERY_IMAGE_SIZES[cardSize]}
          onError={() => setFailedUrl(imageUrl)}
          onLoad={(e) => {
            if (e.currentTarget.naturalWidth === 0) setFailedUrl(imageUrl)
          }}
          className={cn(
            'object-contain mix-blend-multiply transition-transform duration-200 ease-out-quart group-hover:scale-[1.03] dark:mix-blend-normal',
            isCompact ? 'p-2' : isLarge ? 'p-4' : 'p-3',
          )}
        />
      ) : (
        <span
          data-slot="product-thumb-fallback"
          className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 px-3 text-center text-muted-foreground"
        >
          <span
            className={cn(
              'flex items-center justify-center rounded-2xl bg-background/85 ring-1 ring-border/70 shadow-2xs',
              isCompact ? 'size-10' : isLarge ? 'size-14' : 'size-12',
            )}
            style={categoryColor ? { color: categoryColor } : undefined}
          >
            <span className={isCompact ? 'size-5' : isLarge ? 'size-7' : 'size-6'}>
              <DeviceSymbol type={product.deviceType} />
            </span>
          </span>
          <span
            className={cn(
              'truncate max-w-full font-medium',
              isCompact ? 'text-[10px]' : 'text-[11px]',
            )}
          >
            {typeLabel} · 暂无主图
          </span>
        </span>
      )}
      {showStatus ? (
        <span className={cn('absolute', isCompact ? 'top-1.5 left-1.5' : 'top-2 left-2')}>
          <Badge variant="neutral" label={product.status === 'inactive' ? '已下架' : '在售'} />
        </span>
      ) : null}
    </span>
  )
}

export function ProductGalleryView({
  items,
  showStatus,
  onOpen,
  cardSize = DEFAULT_PRODUCT_CARD_SIZE,
}: {
  items: CatalogProduct[]
  showStatus: boolean
  onOpen: (id: string) => void
  cardSize?: ProductCardSize
}) {
  const isCompact = cardSize === 'sm'
  const isLarge = cardSize === 'lg'

  return (
    <ul
      data-slot="product-gallery-grid"
      data-card-size={cardSize}
      className={cn('grid', PRODUCT_GALLERY_GRID_CLASSES[cardSize])}
    >
      {items.map((p) => {
        const type = deviceTypeOf(p.deviceType)
        const category = categoryOf(type?.category)
        return (
          <li key={p.id} className="min-w-0">
            <div
              data-slot="product-gallery-card"
              data-card-size={cardSize}
              className={cn(
                'group flex h-full w-full min-w-0 flex-col overflow-hidden border-0 bg-card shadow-xs ring-1 ring-border',
                isCompact ? 'rounded-xl' : 'rounded-2xl',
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
                <ProductCardThumb
                  product={p}
                  cardSize={cardSize}
                  categoryColor={category?.color}
                  typeLabel={type?.name ?? '智能设备'}
                  showStatus={showStatus}
                />

                <span
                  className={cn(
                    'flex w-full min-w-0 flex-1 flex-col',
                    isCompact
                      ? 'gap-1 px-2.5 pt-2'
                      : isLarge
                        ? 'gap-2 px-4 pt-3.5'
                        : 'gap-1.5 px-3 pt-2.5',
                  )}
                >
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span
                      data-slot="product-card-title"
                      className={cn(
                        'line-clamp-2 min-h-[2.75em] leading-snug text-foreground',
                        isCompact
                          ? 'text-xs font-medium'
                          : isLarge
                            ? 'text-base font-semibold'
                            : 'text-sm font-medium',
                      )}
                      title={p.name}
                    >
                      {p.name}
                    </span>
                    {!isCompact ? (
                      <span
                        className={cn(
                          'truncate text-muted-foreground',
                          isLarge ? 'text-xs' : 'text-[11px]',
                        )}
                      >
                        {p.shortName ? `${p.shortName} · ${p.sku}` : p.sku}
                      </span>
                    ) : null}
                  </span>

                  <span
                    className={cn(
                      'flex min-w-0 items-center text-muted-foreground',
                      isCompact ? 'gap-1.5 text-[10px]' : 'gap-2 text-[11px]',
                    )}
                  >
                    {p.brand ? (
                      <span className="max-w-[50%] truncate rounded bg-muted px-1.5 py-0.5">
                        {p.brand.name}
                      </span>
                    ) : null}
                    <span className="flex min-w-0 items-center gap-1">
                      <span
                        className={cn('shrink-0', isCompact ? 'size-2.5' : 'size-3')}
                        style={{ color: category?.color }}
                      >
                        <DeviceSymbol type={p.deviceType} />
                      </span>
                      <span className="truncate">{type?.name ?? '待分类'}</span>
                    </span>
                  </span>

                  {!isCompact ? (
                    <PlatformChips platforms={p.platforms} max={isLarge ? 3 : 2} />
                  ) : null}
                </span>
              </button>

              <div
                className={cn(
                  'mt-auto flex items-center justify-between gap-1.5',
                  isCompact
                    ? 'px-2.5 pt-1.5 pb-2.5'
                    : isLarge
                      ? 'px-4 pt-2.5 pb-4'
                      : 'px-3 pt-2 pb-3',
                )}
              >
                <div className="min-w-0">
                  <PriceLine
                    product={p}
                    size={isCompact ? 'xs' : isLarge ? 'lg' : 'sm'}
                    showMarket={!isCompact}
                  />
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
