'use client'

import { EmptyState } from '@/components/empty-state'
import { useMemo, useState } from 'react'
import Image from 'next/image'
import { Check, ImageIcon, Search } from 'lucide-react'

import { BrandLogo } from '@/components/brand-logo'
import { DeviceSymbol } from '@/components/device-symbol'
import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout'
import { TextInput } from '@astryxdesign/core/TextInput'
import { ScrollableArea } from '@astryxdesign/core/ScrollableArea'
import { RadioList, RadioListItem } from '@astryxdesign/core/RadioList'
import { SelectableCard } from '@astryxdesign/core/SelectableCard'
import { ToggleButton } from '@astryxdesign/core/ToggleButton'
import { deviceTypeLabel } from '@/lib/device-types'
import {
  formatCatalogPickerPrice,
  hasCatalogPositivePrice,
  PENDING_QUOTE_PRICE,
  yuan,
} from '@/lib/quotes'
import { cn } from '@/lib/utils'

import type { ProductOption } from './quote-editor'

export type SwapScope = 'line' | 'type'

/** 报价行更换型号：只列出同一设备类型的在售产品，按品牌分组。 */
export function SwapProductDialog({
  open,
  onOpenChange,
  line,
  products,
  sameTypeLines,
  canSetDefault,
  onConfirm,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  line: {
    name: string
    product: string | null
    deviceType: string | null
    price: number
    pendingPrice?: boolean
  } | null
  products: ProductOption[]
  /** 同一设备类型的行数（含当前行） */
  sameTypeLines: number
  canSetDefault: boolean
  onConfirm: (product: ProductOption, scope: SwapScope, setDefault: boolean) => void
}) {
  const [query, setQuery] = useState('')
  const [brand, setBrand] = useState('')
  const [platform, setPlatform] = useState('')
  const [picked, setPicked] = useState<string | null>(null)
  const [scope, setScope] = useState<SwapScope>('line')
  const [setDefault, setSetDefault] = useState(true)

  const candidates = useMemo(
    () =>
      products.filter(
        (p) => p.status === 'active' && line?.deviceType && p.deviceType === line.deviceType,
      ),
    [products, line?.deviceType],
  )
  const current = line?.product ? products.find((p) => p.id === line.product) : undefined
  const brands = useMemo(() => {
    const map = new Map<string, NonNullable<ProductOption['brand']>>()
    for (const p of candidates) if (p.brand) map.set(p.brand.slug, p.brand)
    return [...map.values()]
  }, [candidates])
  const platforms = useMemo(
    () => [...new Set(candidates.flatMap((p) => p.platforms))],
    [candidates],
  )
  const filtered = candidates.filter((p) => {
    const q = query.trim().toLowerCase()
    return (
      (!q ||
        `${p.name} ${p.shortName} ${p.sku} ${p.brand?.name ?? ''}`.toLowerCase().includes(q)) &&
      (!brand || p.brand?.slug === brand) &&
      (!platform || p.platforms.includes(platform))
    )
  })
  const groups = useMemo(() => {
    const map = new Map<string, { brand: ProductOption['brand']; items: ProductOption[] }>()
    for (const p of filtered) {
      const k = p.brand?.slug ?? '_'
      map.set(k, { brand: p.brand, items: [...(map.get(k)?.items ?? []), p] })
    }
    return [...map.values()]
  }, [filtered])
  const chosen = candidates.find((p) => p.id === picked)
  const manualPrice = Boolean(current && line && Math.abs(current.price - line.price) > 0.001)

  const reset = (o: boolean) => {
    if (!o) {
      setQuery('')
      setBrand('')
      setPlatform('')
      setPicked(null)
      setScope('line')
      setSetDefault(true)
    }
    onOpenChange(o)
  }

  const filterChip = (
    key: string,
    ariaLabel: string,
    content: React.ReactNode,
    active: boolean,
    onToggle: () => void,
  ) => (
    <ToggleButton
      key={key}
      size="sm"
      label={ariaLabel}
      isPressed={active}
      onPressedChange={onToggle}
    >
      {content}
    </ToggleButton>
  )

  return (
    <Dialog isOpen={open} onOpenChange={reset} width={672} maxHeight="85svh">
      <Layout
        header={
          <DialogHeader
            title={
              <span className="flex items-center gap-2">
                {line?.deviceType ? (
                  <span className="size-5">
                    <DeviceSymbol type={line.deviceType} />
                  </span>
                ) : null}
                更换型号
              </span>
            }
            subtitle={
              line ? (
                <>
                  当前：{line.name} · {line.pendingPrice ? PENDING_QUOTE_PRICE : yuan(line.price)}
                  。只列出「
                  {deviceTypeLabel(line.deviceType)}」的在售产品。
                </>
              ) : null
            }
            onOpenChange={reset}
          />
        }
        content={
          <LayoutContent padding={5} className="flex min-h-0 flex-col gap-4">
            <div className="space-y-2">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <TextInput
                  label={'搜索产品'}
                  isLabelHidden
                  value={query}
                  onChange={(v) => setQuery(v)}
                  placeholder="搜索名称、型号或品牌"
                  aria-label="搜索产品"
                  controlClassName="pl-9"
                />
              </div>
              {brands.length > 1 ? (
                <div className="flex flex-wrap gap-1.5">
                  {filterChip('all', '全部品牌', '全部品牌', !brand, () => setBrand(''))}
                  {brands.map((b) =>
                    filterChip(
                      b.slug,
                      b.name,
                      <>
                        <BrandLogo name={b.name} logo={b.logo} className="h-3.5" />
                        {b.name}
                      </>,
                      brand === b.slug,
                      () => setBrand(brand === b.slug ? '' : b.slug),
                    ),
                  )}
                </div>
              ) : null}
              {platforms.length > 1 ? (
                <div className="flex flex-wrap gap-1.5">
                  {filterChip('all', '全部平台', '全部平台', !platform, () => setPlatform(''))}
                  {platforms.map((pl) =>
                    filterChip(pl, pl, pl, platform === pl, () =>
                      setPlatform(platform === pl ? '' : pl),
                    ),
                  )}
                </div>
              ) : null}
            </div>

            <ScrollableArea
              label="可选产品"
              axis="block"
              className="relative -mx-2 min-h-0 flex-1 basis-80"
            >
              <div className="space-y-4 px-2">
                {groups.map(({ brand: b, items }) => (
                  <section key={b?.slug ?? '_'}>
                    <div className="mb-1.5 flex items-center gap-2 text-xs font-semibold text-muted-foreground">
                      {b ? <BrandLogo name={b.name} logo={b.logo} className="h-4" /> : null}
                      {b?.name ?? '未知品牌'}
                    </div>
                    <ul className="grid gap-1.5">
                      {items.map((p) => {
                        const isCurrent = p.id === line?.product
                        const hasPrice = hasCatalogPositivePrice(p)
                        const priceText = formatCatalogPickerPrice(p)
                        const showDiff = hasPrice && Boolean(line) && !line?.pendingPrice
                        const diff = showDiff && line ? p.price - line.price : 0
                        const active = picked === p.id
                        return (
                          <li key={p.id}>
                            <SelectableCard
                              label={`${p.name}，${priceText}`}
                              isSelected={active}
                              isDisabled={isCurrent}
                              onChange={() => setPicked(p.id)}
                              padding={2}
                            >
                              <span className="flex w-full items-center gap-3">
                                <span className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted">
                                  {p.image ? (
                                    <Image
                                      src={p.image}
                                      alt=""
                                      width={48}
                                      height={48}
                                      className="size-full bg-white object-contain"
                                    />
                                  ) : (
                                    <ImageIcon className="size-5 text-muted-foreground/50" />
                                  )}
                                </span>
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate text-sm font-medium">
                                    {p.name}
                                  </span>
                                  <span className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
                                    <span>{p.sku}</span>
                                    {p.platforms.map((pl) => (
                                      <Badge
                                        key={pl}
                                        variant="neutral"
                                        className="h-4 px-1 text-xs"
                                        label={pl}
                                      />
                                    ))}
                                  </span>
                                </span>
                                <span className="shrink-0 text-right">
                                  <span
                                    className={cn(
                                      'block text-sm font-semibold tabular-nums',
                                      !hasPrice && 'text-muted-foreground',
                                    )}
                                  >
                                    {priceText}
                                  </span>
                                  {isCurrent ? (
                                    <span className="text-xs text-muted-foreground">当前型号</span>
                                  ) : !hasPrice ? (
                                    <span className="text-xs text-muted-foreground">
                                      需手填单价
                                    </span>
                                  ) : showDiff ? (
                                    <span
                                      className={cn(
                                        'text-xs tabular-nums',
                                        diff > 0
                                          ? 'text-destructive-strong'
                                          : diff < 0
                                            ? 'text-success'
                                            : 'text-muted-foreground',
                                      )}
                                    >
                                      {diff === 0
                                        ? '同价'
                                        : `${diff > 0 ? '+' : '-'}${yuan(Math.abs(diff))}`}
                                    </span>
                                  ) : null}
                                </span>
                                {active ? <Check className="size-4 shrink-0 text-primary" /> : null}
                              </span>
                            </SelectableCard>
                          </li>
                        )
                      })}
                    </ul>
                  </section>
                ))}
                {groups.length === 0 ? (
                  <EmptyState
                    compact
                    title={candidates.length ? '没有匹配的产品' : '没有同类型的其他在售产品'}
                    description="换个关键词试试，或先在产品库里补充同类产品"
                  />
                ) : null}
              </div>
            </ScrollableArea>

            <div className="space-y-3 border-t pt-3">
              {sameTypeLines > 1 ? (
                <RadioList
                  label="更换范围"
                  isLabelHidden
                  orientation="horizontal"
                  value={scope}
                  onChange={(v) => setScope(v as SwapScope)}
                >
                  <RadioListItem value="line" label="只换这一行" />
                  <RadioListItem value="type" label={`同类全部更换（${sameTypeLines} 行）`} />
                </RadioList>
              ) : null}
              {canSetDefault ? (
                <CheckboxInput
                  label="同时设为项目默认型号（之后从点位图生成报价也用这个型号）"
                  value={setDefault}
                  onChange={(v) => setSetDefault(v === true)}
                />
              ) : null}
              {manualPrice ? (
                <p className="text-xs text-warning">
                  当前单价是手动修改过的，更换后将改为新产品的售价。
                </p>
              ) : null}
            </div>
          </LayoutContent>
        }
        footer={
          <LayoutFooter hasDivider>
            <div className="flex w-full justify-end gap-2">
              <Button variant="secondary" onClick={() => reset(false)} label="取消" />
              <Button
                isDisabled={!chosen}
                onClick={() => {
                  if (!chosen) return
                  onConfirm(chosen, sameTypeLines > 1 ? scope : 'line', canSetDefault && setDefault)
                  reset(false)
                }}
                label={chosen ? `更换为 ${chosen.name}` : '请选择产品'}
              />
            </div>
          </LayoutFooter>
        }
      />
    </Dialog>
  )
}
