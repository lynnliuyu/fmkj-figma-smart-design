'use client'

import dynamic from 'next/dynamic'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { useTransition, useState } from 'react'
import { ExternalLink, ImageIcon, PackageSearch } from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { Drawer, DrawerHeader } from '@astryxdesign/core/Drawer'
import { Layout, LayoutContent } from '@astryxdesign/core/Layout'
import { TextArea } from '@astryxdesign/core/TextArea'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useToast } from '@astryxdesign/core/Toast'

import type { CatalogProduct } from '@/lib/cached-data'
import { DeviceSymbol } from '@/components/device-symbol'
import { categoryOf, deviceTypeOf } from '@/lib/device-types'
import { PRODUCT_PLATFORMS } from '@/lib/product-platforms'
import { PRICE_PENDING_LABEL, formatStamp, formatYuan } from '@/lib/product-display'
import { cn } from '@/lib/utils'

import { saveProductQuick } from './actions'

const AdminJdSyncPanel = dynamic(
  () => import('./admin-jd-sync-panel').then((mod) => mod.AdminJdSyncPanel),
  { ssr: false },
)

const AdminTbSyncPanel = dynamic(
  () => import('./admin-tb-sync-panel').then((mod) => mod.AdminTbSyncPanel),
  { ssr: false },
)

function MetaRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-3">
      <dt className="shrink-0 text-xs text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right text-xs text-foreground">{children}</dd>
    </div>
  )
}

function PlatformTags({ platforms }: { platforms: string[] }) {
  if (!platforms.length) {
    return <span className="text-xs text-muted-foreground">尚未标注适用生态</span>
  }
  return (
    <span className="flex flex-wrap gap-1">
      {platforms.map((p) => (
        <span
          key={p}
          className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground"
        >
          {p}
        </span>
      ))}
    </span>
  )
}

/**
 * 产品详情抽屉：只读信息 + 成员快捷编辑。
 *
 * 保存走 Server Action（`saveProductQuick`），成功后：
 *   1. 用服务端返回的规范文档覆盖本地卡片；
 *   2. `router.refresh()` 重新取列表 —— 缓存由 products 的 afterChange hook 清，
 *      所以这里不需要（也不该）在 action 里 revalidatePath。
 */
export function ProductDetailDrawer({
  product,
  canEdit,
  isAdmin = false,
  onClose,
  onSaved,
}: {
  product: CatalogProduct | null
  canEdit: boolean
  isAdmin?: boolean
  onClose: () => void
  onSaved: (product: CatalogProduct) => void
}) {
  const open = product != null
  return (
    <Drawer
      isOpen={open}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
      label={product ? `产品详情：${product.name}` : '产品详情'}
      width={460}
      hasScrim={false}
      className="product-detail-drawer"
      experimental={{ isFullWidthOnMobile: true }}
    >
      {product ? (
        <Layout
          header={
            <DrawerHeader
              title={product.name}
              subtitle={product.brand ? `${product.brand.name} · ${product.sku}` : product.sku}
              onOpenChange={() => onClose()}
            />
          }
        >
          <LayoutContent padding={5}>
            <ProductDetail
              key={product.id}
              product={product}
              canEdit={canEdit}
              isAdmin={isAdmin}
              onSaved={onSaved}
            />
          </LayoutContent>
        </Layout>
      ) : null}
    </Drawer>
  )
}

function ProductDetail({
  product,
  canEdit,
  isAdmin,
  onSaved,
}: {
  product: CatalogProduct
  canEdit: boolean
  isAdmin: boolean
  onSaved: (product: CatalogProduct) => void
}) {
  const type = deviceTypeOf(product.deviceType)
  const category = categoryOf(type?.category)
  const hasJdLink = Boolean(product.hasJdLink)
  const price = formatYuan(product.price > 0 ? product.price : null)
  const market = formatYuan(product.marketPrice)

  return (
    <div className="flex flex-col gap-5">
      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-lg border bg-white">
        {product.image ? (
          <Image
            src={product.image.url}
            alt={product.image.alt || product.name}
            fill
            sizes="(min-width: 640px) 460px, 100vw"
            className="object-contain p-4"
            priority
          />
        ) : (
          <span className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-muted-foreground">
            <ImageIcon className="size-6" aria-hidden />
            <span className="text-xs">还没有产品图</span>
          </span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {product.status === 'inactive' ? (
          <Badge variant="neutral" label="已下架" />
        ) : (
          <Badge variant="success" label="在售" />
        )}
        {type ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
            <span className="size-3">
              <DeviceSymbol type={product.deviceType} />
            </span>
            {type.name}
          </span>
        ) : null}
        {category ? (
          <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
            {category.name}
          </span>
        ) : null}
      </div>

      <dl className="flex flex-col gap-1 rounded-lg border bg-subtle/30 p-3">
        <MetaRow label="品牌">{product.brand?.name ?? '—'}</MetaRow>
        <MetaRow label="短名">{product.shortName ?? '—'}</MetaRow>
        <MetaRow label="设备类型">
          {type ? `${category ? `${category.name} · ` : ''}${type.name}` : '待补'}
        </MetaRow>
        <MetaRow label="型号 / SKU">
          <span className="tabular-nums">{product.sku}</span>
        </MetaRow>
      </dl>

      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold tracking-wide text-muted-foreground">适用生态</span>
        <PlatformTags platforms={product.platforms} />
      </div>

      <div className="rounded-lg border bg-subtle/40 p-3">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-xs text-muted-foreground">对外售价</span>
          <span className="text-lg font-semibold tabular-nums">
            {price ?? (
              <span className="text-sm font-medium text-muted-foreground">
                {PRICE_PENDING_LABEL}
              </span>
            )}
          </span>
        </div>
        <div className="mt-1 flex items-baseline justify-between gap-3">
          <span className="text-xs text-muted-foreground">参考价（电商到手价）</span>
          <span className="text-xs tabular-nums text-muted-foreground">
            {market ?? PRICE_PENDING_LABEL}
          </span>
        </div>
        {product.priceCheckedAt ? (
          <div className="mt-1 flex items-baseline justify-between gap-3">
            <span className="text-xs text-muted-foreground">参考价核对时间</span>
            <span className="text-xs tabular-nums text-muted-foreground">
              {formatStamp(product.priceCheckedAt)}
            </span>
          </div>
        ) : null}
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold tracking-wide text-muted-foreground">产品说明</span>
        <p className="text-sm whitespace-pre-wrap text-foreground/90">
          {product.description?.trim() || (
            <span className="text-muted-foreground">还没有产品说明</span>
          )}
        </p>
      </div>

      <div className="flex flex-col gap-2 rounded-lg border p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold tracking-wide text-muted-foreground">
            京东商品
          </span>
          {hasJdLink ? (
            <a
              href={`/go/p/${product.id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
            >
              去京东查看
              <ExternalLink className="size-3" aria-hidden />
            </a>
          ) : null}
        </div>
        <dl className="flex flex-col gap-1">
          <MetaRow label="京东跳转">
            <span>{hasJdLink ? '已关联（点击右上角去京东查看）' : '暂未关联'}</span>
          </MetaRow>
          <MetaRow label="同步时间">
            <span className="tabular-nums">{formatStamp(product.jdPriceSyncedAt)}</span>
          </MetaRow>
        </dl>
        {!hasJdLink ? (
          <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-muted-foreground">
            <PackageSearch className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            暂未关联外部商品链接；管理员完成京东同步后可直接在方案与详情中点击查看，不影响对外售价。
          </p>
        ) : null}
      </div>

      <div className="flex flex-col gap-2 rounded-lg border p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold tracking-wide text-muted-foreground">
            淘宝同款
          </span>
        </div>
        <dl className="flex flex-col gap-1">
          <MetaRow label="口令状态">
            <span>{product.hasTaobao ? '已关联（业主端可复制同款口令）' : '暂未关联'}</span>
          </MetaRow>
        </dl>
        {!product.hasTaobao ? (
          <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-muted-foreground">
            <PackageSearch className="mt-0.5 size-3.5 shrink-0" aria-hidden />
            暂未配置同款淘口令；管理员完成配置后，业主可在需求清单中一键复制查看同款，不影响对外售价。
          </p>
        ) : null}
      </div>

      {isAdmin ? <AdminJdSyncPanel product={product} onSynced={onSaved} /> : null}
      {isAdmin ? <AdminTbSyncPanel product={product} onSynced={onSaved} /> : null}

      <div className="flex items-center justify-between gap-3 border-t pt-3 text-xs text-muted-foreground">
        <span className="tabular-nums">更新于 {formatStamp(product.updatedAt)}</span>
        <span className="tabular-nums">单位 {product.unit}</span>
      </div>

      {canEdit ? <QuickEditForm product={product} onSaved={onSaved} /> : null}
    </div>
  )
}

function QuickEditForm({
  product,
  onSaved,
}: {
  product: CatalogProduct
  onSaved: (product: CatalogProduct) => void
}) {
  const router = useRouter()
  const showToast = useToast()
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [shortName, setShortName] = useState(product.shortName ?? '')
  const [price, setPrice] = useState(product.price > 0 ? String(product.price) : '')
  const [platforms, setPlatforms] = useState<string[]>(product.platforms)
  const [description, setDescription] = useState(product.description ?? '')

  const togglePlatform = (value: string) =>
    setPlatforms((prev) =>
      prev.includes(value) ? prev.filter((p) => p !== value) : [...prev, value],
    )

  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)
    startTransition(async () => {
      const result = await saveProductQuick({
        id: product.id,
        shortName,
        price: price.trim() === '' ? undefined : Number(price),
        platforms,
        description,
      })
      if (!result.ok) {
        setError(result.error)
        return
      }
      const next = result.product
      setShortName(next.shortName ?? '')
      setPrice(next.price > 0 ? String(next.price) : '')
      setPlatforms(next.platforms)
      setDescription(next.description ?? '')
      onSaved(next)
      showToast({ body: '已保存，列表与报价同步更新' })
      router.refresh()
    })
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3 border-t pt-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">快捷编辑</h3>
        <span className="text-[11px] text-muted-foreground">成员可直接改，不用进后台</span>
      </div>

      <TextInput
        label="短名"
        isOptional
        value={shortName}
        onChange={setShortName}
        placeholder="报价列表用的短名，如「易来 T2 开关」"
        hasClear
      />

      <TextInput
        label="售价（元）"
        isRequired
        value={price}
        onChange={setPrice}
        inputMode="decimal"
        placeholder="0"
      />

      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-foreground">适用生态</span>
        <div className="flex flex-wrap gap-1.5">
          {PRODUCT_PLATFORMS.map((value) => {
            const active = platforms.includes(value)
            return (
              <button
                key={value}
                type="button"
                aria-pressed={active}
                onClick={() => togglePlatform(value)}
                className={cn(
                  'h-7 rounded-full border px-2.5 text-xs transition-colors',
                  'focus-visible:ring-3 focus-visible:ring-ring/35 focus-visible:outline-none',
                  active
                    ? 'border-primary/40 bg-primary/10 font-medium text-primary'
                    : 'bg-background text-muted-foreground hover:text-foreground',
                )}
              >
                {value}
              </button>
            )
          })}
        </div>
      </div>

      <TextArea
        label="产品说明"
        isOptional
        value={description}
        onChange={setDescription}
        rows={4}
        placeholder="特点、安装方式、配套要求…"
      />

      {error ? (
        <p
          role="alert"
          className="rounded-md bg-destructive/10 px-2.5 py-2 text-xs text-destructive"
        >
          {error}
        </p>
      ) : null}

      <div className="flex items-center justify-end gap-2">
        <Button
          type="submit"
          variant="primary"
          size="sm"
          label="保存"
          isLoading={pending}
          isDisabled={pending}
        />
      </div>
    </form>
  )
}
