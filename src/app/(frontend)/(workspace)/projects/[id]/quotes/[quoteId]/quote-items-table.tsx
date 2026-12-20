'use client'

import { memo, useEffect, useState } from 'react'
import Image from 'next/image'
import { ArrowLeftRight, ImageIcon, RotateCcw, Trash2 } from 'lucide-react'

import { DeviceSymbol } from '@/components/device-symbol'
import { ProductBuyLinks } from '@/components/product-buy-links'
import { Button } from '@astryxdesign/core/Button'
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput'
import { IconButton } from '@astryxdesign/core/IconButton'
import {
  Table,
  TableBody,
  TableCell,
  TableFooter,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from '@astryxdesign/core/Table'
import { DEVICE_TYPE_ORDER, deviceTypeLabel } from '@/lib/device-types'
import {
  hasCatalogPositivePrice,
  isPendingQuotePrice,
  isPositiveQuotePrice,
  requiresManualQuotePrice,
  yuan,
} from '@/lib/quotes'
import { cn } from '@/lib/utils'

export type ProductOption = {
  id: string
  name: string
  /** 报价列表用的可选短名；空字符串表示列表直接显示 name */
  shortName: string
  sku: string
  unit: string
  price: number
  marketPrice?: number | null
  status: string
  tags?: string[]
  deviceType: string | null
  brand: { slug: string; name: string; logo: string | null } | null
  platforms: string[]
  image: string | null
  hasJdLink?: boolean
  hasTaobaoUrl?: boolean
  hasTaobaoTpwd?: boolean
}

export type QuoteEditorLine = {
  key: string
  rev?: number
  /** 数据库中的明细行 ID，保存时回传以便服务端识别换型号 */
  id: string | null
  product: string | null
  deviceType: string | null
  image: string | null
  name: string
  shortName: string
  sku: string
  unit: string
  price: number
  quantity: number
  pendingPrice?: boolean
}

/** 报价列表里显示的名字：有短名用短名，没有就用完整产品名（不做截断推导）。 */
export const quoteItemLabel = (item: { name: string; shortName?: string | null }) =>
  item.shortName?.trim() || item.name

/**
 * 报价明细行标题：短名保持单行，完整名称放在 title / aria-label 里，
 * 悬停和读屏都能拿到正式名称；打印 / 合同 / 导出仍直接用 item.name。
 */
export function QuoteItemName({
  item,
  className,
}: {
  item: { name: string; shortName?: string | null }
  className?: string
}) {
  const label = quoteItemLabel(item)
  const usesShortName = label !== item.name
  return (
    <span className={cn('block min-w-0 truncate', className)} title={item.name}>
      {/* 可见文字保持短名单行；短名不是正式名称，对读屏器隐藏，另用 sr-only 提供完整名称。 */}
      <span aria-hidden={usesShortName || undefined}>{label}</span>
      {usesShortName ? <span className="sr-only">{item.name}</span> : null}
    </span>
  )
}

/** 从产品库新增一行时的快照：短名也一起快照；「待查价」在售商品自动标为待定价，绝不按 ¥0.00 计入合计。 */
export function newQuoteLine(p: ProductOption): QuoteEditorLine {
  const manual = requiresManualQuotePrice(p)
  const pendingPrice = !manual && !hasCatalogPositivePrice(p)
  return {
    key: crypto.randomUUID(),
    id: null,
    product: p.id,
    deviceType: p.deviceType,
    image: p.image,
    name: p.name,
    shortName: p.shortName,
    sku: p.sku,
    unit: p.unit,
    price: manual || pendingPrice ? 0 : p.price,
    ...(pendingPrice ? { pendingPrice: true } : {}),
    quantity: 1,
  }
}

/** 换型号：名称、短名、型号、单价全部换成新产品的快照，数量保持不变。 */
export function swapQuoteLine(l: QuoteEditorLine, p: ProductOption): QuoteEditorLine {
  const manual = requiresManualQuotePrice(p)
  const pendingPrice = !manual && !hasCatalogPositivePrice(p)
  return {
    ...l,
    product: p.id,
    deviceType: p.deviceType,
    image: p.image,
    name: p.name,
    shortName: p.shortName,
    sku: p.sku,
    unit: p.unit,
    price: manual || pendingPrice ? 0 : p.price,
    pendingPrice,
    rev: (l.rev ?? 0) + 1,
  }
}

const toNum = (v: string) => (v.trim() === '' ? 0 : Number(v))

/** 表格单元格里的数字输入：平时像文字，悬停 / 聚焦时才显示输入框（行内编辑） */
export const INLINE_NUM =
  'border-transparent bg-transparent shadow-none hover:border-input hover:bg-background focus-visible:bg-background dark:bg-transparent dark:hover:bg-input/20'

/**
 * 报价里的单价 / 数量 / 费用 / 优惠都靠「边输边算」实时联动合计，
 * 官方 `NumberInput` 只在失焦 / 回车时提交会切断这份联动 —— 这里就地保留
 * 原生 number 输入（类名与旧适配层的原生回退分支一致），提交语义不变。
 */
const NATIVE_NUM_CLASS =
  'h-8 w-full min-w-0 rounded-[var(--radius-element)] border border-input bg-background px-2.5 py-1 text-base text-foreground shadow-xs outline-none transition-[color,box-shadow,border-color] duration-150 placeholder:text-muted-foreground/75 hover:border-border-strong focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/20 disabled:cursor-not-allowed disabled:bg-muted/60 disabled:opacity-70 md:text-sm dark:bg-input/20'

/** 受控数字输入框：输入时保持原始文本（方便输入小数点），失焦或外部变更时同步数值 */
export function EditableNumber({
  value,
  onChange,
  onBlurValue,
  label,
  disabled,
  manualPrice = false,
  commitOnBlur = false,
  className = 'w-24',
}: {
  value: number
  onChange: (n: number) => void
  onBlurValue?: (n: number) => void
  label: string
  disabled?: boolean
  manualPrice?: boolean
  commitOnBlur?: boolean
  className?: string
}) {
  const displayValue = manualPrice && value === 0 ? '' : String(value)
  const [text, setText] = useState(displayValue)
  const [focused, setFocused] = useState(false)
  useEffect(() => {
    if (!focused) setText(displayValue)
  }, [displayValue, focused])
  return (
    <input
      type="number"
      min={0}
      step="any"
      inputMode="decimal"
      aria-label={label}
      placeholder={manualPrice ? '手填单价' : undefined}
      value={focused ? text : displayValue}
      disabled={disabled}
      className={cn(NATIVE_NUM_CLASS, 'h-7 px-2 text-right tabular-nums', className)}
      onFocus={() => {
        setFocused(true)
        setText(displayValue)
      }}
      onBlur={() => {
        setFocused(false)
        const parsed = toNum(text)
        if (commitOnBlur) onChange(parsed)
        onBlurValue?.(parsed)
      }}
      onKeyDown={
        commitOnBlur
          ? (event) => {
              if (event.key === 'Enter') event.currentTarget.blur()
            }
          : undefined
      }
      onChange={(e) => {
        setText(e.target.value)
        if (commitOnBlur) return
        const n = toNum(e.target.value)
        if (manualPrice) onChange(isPositiveQuotePrice(n) ? n : 0)
        else if (Number.isFinite(n) && n >= 0) onChange(n)
      }}
    />
  )
}

/** 共享产品缩略图（桌面行 / 手机行 / 选品下拉统一复用） */
export function LineThumb({
  image,
  deviceType,
  className = 'size-10 rounded-md border bg-muted',
  size = 40,
}: {
  image: string | null
  deviceType: string | null
  className?: string
  size?: number
}) {
  return (
    <span className={cn('flex shrink-0 items-center justify-center overflow-hidden', className)}>
      {image ? (
        <Image
          src={image}
          alt=""
          width={size}
          height={size}
          className="size-full bg-white object-contain"
        />
      ) : deviceType ? (
        <span className="size-5">
          <DeviceSymbol type={deviceType} />
        </span>
      ) : (
        <ImageIcon className="size-4 text-muted-foreground/50" />
      )}
    </span>
  )
}

/** 改价后的目录原价提示与一键恢复（桌面行 / 手机行 / 按房间视图复用） */
export function OriginPriceHint({
  originPrice,
  currentPrice,
  readOnly,
  onRestore,
  className,
}: {
  originPrice: number | undefined
  currentPrice: number
  readOnly: boolean
  onRestore: (price: number) => void
  className?: string
}) {
  if (originPrice === undefined || Math.abs(originPrice - currentPrice) <= 0.001) return null
  return (
    <span
      className={cn(
        'flex items-center justify-end gap-1 text-xs text-warning tabular-nums',
        className,
      )}
    >
      <span>原价 {yuan(originPrice)}</span>
      {!readOnly ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-auto shrink-0 p-0 text-xs whitespace-nowrap"
          onClick={() => onRestore(originPrice)}
          icon={<RotateCcw />}
          label="恢复"
        />
      ) : null}
    </span>
  )
}

function LineMetaRow({
  line,
  readOnly,
  onSwapLine,
  hasJd = false,
  hasTaobaoUrl = false,
  hasTaobaoTpwd = false,
  className,
}: {
  line: QuoteEditorLine
  readOnly: boolean
  onSwapLine: (key: string) => void
  hasJd?: boolean
  hasTaobaoUrl?: boolean
  hasTaobaoTpwd?: boolean
  className?: string
}) {
  const typeText =
    line.deviceType && deviceTypeLabel(line.deviceType) !== line.name
      ? deviceTypeLabel(line.deviceType)
      : null
  const meta = [typeText, line.sku, line.unit && `单位：${line.unit}`].filter(Boolean).join(' · ')
  return (
    <div
      className={cn(
        'mt-0.5 flex min-w-0 flex-wrap items-center gap-y-1 text-xs text-muted-foreground',
        className,
      )}
    >
      <span className="min-w-0 truncate">{meta}</span>
      {!readOnly && line.deviceType ? (
        <Button
          variant="ghost"
          size="sm"
          className="h-auto shrink-0 p-0 text-xs text-muted-foreground no-underline hover:text-primary hover:no-underline"
          onClick={() => onSwapLine(line.key)}
          icon={<ArrowLeftRight />}
          label="更换型号"
        />
      ) : null}
      {line.product ? (
        <ProductBuyLinks
          productId={line.product}
          productName={line.name}
          hasJd={hasJd}
          hasTaobaoUrl={hasTaobaoUrl}
          hasTaobaoTpwd={hasTaobaoTpwd}
          size="xs"
        />
      ) : null}
    </div>
  )
}

export type PickerGroup = {
  type: string
  items: { product: ProductOption; search: string }[]
}

export type QuoteCatalogIndex = {
  manualPriceIds: Set<string>
  pendingCatalogIds: Set<string>
  jdLinkedIds: Set<string>
  taobaoUrlIds: Set<string>
  taobaoTpwdIds: Set<string>
  pickerGroups: PickerGroup[]
  catalogPriceOf: (productId: string | null) => number | undefined
}

/** 单次 O(P) 构建产品目录索引与按设备类型分组（替代原先多次 filter/map + O(D×P) 嵌套分组） */
export function buildQuoteCatalogIndex(products: ProductOption[]): QuoteCatalogIndex {
  const manualPriceIds = new Set<string>()
  const pendingCatalogIds = new Set<string>()
  const priceMap = new Map<string, number>()
  const jdLinkedIds = new Set<string>()
  const taobaoUrlIds = new Set<string>()
  const taobaoTpwdIds = new Set<string>()
  const byType = new Map<string, { product: ProductOption; search: string }[]>()

  for (const p of products) {
    priceMap.set(p.id, p.price)
    if (p.hasJdLink) jdLinkedIds.add(p.id)
    if (p.hasTaobaoUrl) taobaoUrlIds.add(p.id)
    if (p.hasTaobaoTpwd) taobaoTpwdIds.add(p.id)
    const isManual = requiresManualQuotePrice(p)
    if (isManual) manualPriceIds.add(p.id)
    else if (!hasCatalogPositivePrice(p)) pendingCatalogIds.add(p.id)
    if (p.status === 'active' || isManual) {
      const typeKey = p.deviceType || ''
      let bucket = byType.get(typeKey)
      if (!bucket) {
        bucket = []
        byType.set(typeKey, bucket)
      }
      bucket.push({
        product: p,
        search:
          `${p.name} ${p.shortName} ${p.sku} ${p.brand?.name ?? ''} ${deviceTypeLabel(p.deviceType)}`.toLowerCase(),
      })
    }
  }

  const pickerGroups: PickerGroup[] = []
  for (const t of DEVICE_TYPE_ORDER) {
    const items = byType.get(t)
    if (items?.length) pickerGroups.push({ type: t, items })
  }
  const uncategorized = byType.get('')
  if (uncategorized?.length) pickerGroups.push({ type: '', items: uncategorized })

  // 产品库未定价（0 元）时没有可参照的原价，不提示「已改价」
  const catalogPriceOf = (productId: string | null) => {
    if (!productId || manualPriceIds.has(productId)) return undefined
    const price = priceMap.get(productId)
    return price && price > 0 ? price : undefined
  }

  return {
    manualPriceIds,
    pendingCatalogIds,
    jdLinkedIds,
    taobaoUrlIds,
    taobaoTpwdIds,
    pickerGroups,
    catalogPriceOf,
  }
}

/**
 * 整单汇总视图：移动端（< md）采用自适应卡片行，桌面端（>= md）采用固定列宽数据表，
 * 确保 1100px 等常见桌面宽度下「小计金额」列完整可见、零裁剪。
 */
export const QuoteSummaryItemsView = memo(function QuoteSummaryItemsView({
  pricedItems,
  filteredItems,
  productTotal,
  readOnly,
  activeSelectedKeys,
  allFilteredSelected,
  catalog,
  onToggleSelectAll,
  onToggleSelectLine,
  onUpdateLine,
  onDeleteLine,
  onSwapLine,
}: {
  pricedItems: QuoteEditorLine[]
  filteredItems: QuoteEditorLine[]
  productTotal: number
  readOnly: boolean
  activeSelectedKeys: Set<string>
  allFilteredSelected: boolean
  catalog: QuoteCatalogIndex
  onToggleSelectAll: (checked: boolean) => void
  onToggleSelectLine: (key: string, checked: boolean) => void
  onUpdateLine: (key: string, patch: Partial<QuoteEditorLine>) => void
  onDeleteLine: (key: string) => void
  onSwapLine: (key: string) => void
}) {
  const {
    manualPriceIds,
    pendingCatalogIds,
    jdLinkedIds,
    taobaoUrlIds,
    taobaoTpwdIds,
    catalogPriceOf,
  } = catalog
  const handlePriceBlur = (line: QuoteEditorLine, value: number) => {
    // 待查价目录商品或已删除产品缺快照行若把已填单价清空/归零，失焦后退回「待定价」，绝不按 ¥0.00 计入报价；
    // 目录原本有正价的商品手工改 0 仍保留为真实 ¥0.00 赠品。
    if (
      (line.product && pendingCatalogIds.has(line.product) && !isPositiveQuotePrice(value)) ||
      (!line.product && isPendingQuotePrice({ ...line, price: value }, false))
    ) {
      onUpdateLine(line.key, { price: 0, pendingPrice: true })
    }
  }

  return (
    <>
      {/* 手机窄屏（< md）采用纵向自适应卡片行，确保单价与数量输入框完全在 390px 屏幕内 */}
      <div className="divide-y md:hidden">
        {pricedItems.map((l) => (
          <div key={l.key} className="space-y-2.5 px-4 py-3">
            <div className="flex items-start gap-2.5">
              <LineThumb image={l.image} deviceType={l.deviceType} />
              <div className="min-w-0 flex-1">
                <QuoteItemName item={l} className="text-sm font-medium leading-snug" />
                <LineMetaRow
                  line={l}
                  readOnly={readOnly}
                  onSwapLine={onSwapLine}
                  hasJd={Boolean(l.product && jdLinkedIds.has(l.product))}
                  hasTaobaoUrl={Boolean(l.product && taobaoUrlIds.has(l.product))}
                  hasTaobaoTpwd={Boolean(l.product && taobaoTpwdIds.has(l.product))}
                  className="gap-x-2.5"
                />
              </div>
              {readOnly ? null : (
                <IconButton
                  variant="ghost"
                  className="-mr-1 shrink-0"
                  aria-label={`删除 ${l.name}`}
                  onClick={() => onDeleteLine(l.key)}
                  label={`删除 ${l.name}`}
                  icon={<Trash2 />}
                  size="sm"
                />
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pl-[calc(var(--spacing)*10+var(--spacing)*2.5)] text-xs tabular-nums">
              <div className="flex items-center gap-1.5">
                <span className="text-muted-foreground">单价</span>
                <EditableNumber
                  value={l.price}
                  disabled={readOnly}
                  label={`${l.name} 单价`}
                  manualPrice={Boolean(l.product && manualPriceIds.has(l.product))}
                  className="h-8 w-24"
                  onChange={(n) => onUpdateLine(l.key, { price: n })}
                  onBlurValue={(n) => handlePriceBlur(l, n)}
                />
                <span className="text-muted-foreground">×</span>
                <EditableNumber
                  value={l.quantity}
                  disabled={readOnly}
                  label={`${l.name} 数量`}
                  className="h-8 w-16"
                  onChange={(n) => onUpdateLine(l.key, { quantity: n })}
                />
              </div>
              <div className="ml-auto text-sm font-semibold">{yuan(l.price * l.quantity)}</div>
            </div>
            <OriginPriceHint
              originPrice={catalogPriceOf(l.product)}
              currentPrice={l.price}
              readOnly={readOnly}
              onRestore={(price) => onUpdateLine(l.key, { price })}
              className="pl-[calc(var(--spacing)*10+var(--spacing)*2.5)]"
            />
          </div>
        ))}
        <div className="flex items-center justify-between bg-muted/40 px-4 py-3 text-sm">
          <span className="font-medium">产品小计</span>
          <span className="font-semibold tabular-nums">{yuan(productTotal)}</span>
        </div>
      </div>

      {/* 平板与桌面端（>= md）：固定列宽避免长型号把「小计金额」挤出 1100px 视口 */}
      <div className="hidden md:block">
        <Table hasHover density="compact" className="w-full !table-fixed">
          <TableHeader>
            <TableRow isHeaderRow>
              {readOnly ? null : (
                <TableHeaderCell className="w-10 max-w-none pr-1 pl-4">
                  <CheckboxInput
                    label={'全选当前列表中的设备'}
                    isLabelHidden
                    value={allFilteredSelected}
                    onChange={(v) => onToggleSelectAll(Boolean(v))}
                    aria-label="全选当前列表中的设备"
                  />
                </TableHeaderCell>
              )}
              <TableHeaderCell
                className={cn(
                  'max-w-none px-3 text-xs font-semibold text-muted-foreground',
                  readOnly && 'pl-5',
                )}
              >
                设备型号与规格
              </TableHeaderCell>
              <TableHeaderCell className="w-32 max-w-none px-2 text-right text-xs font-semibold whitespace-nowrap text-muted-foreground lg:w-36">
                零售单价
              </TableHeaderCell>
              <TableHeaderCell className="w-20 max-w-none px-2 text-right text-xs font-semibold whitespace-nowrap text-muted-foreground lg:w-22">
                数量
              </TableHeaderCell>
              <TableHeaderCell
                className={cn(
                  'w-28 max-w-none px-2 text-right text-xs font-semibold whitespace-nowrap text-muted-foreground lg:w-30',
                  readOnly && 'pr-5',
                )}
              >
                小计金额
              </TableHeaderCell>
              {readOnly ? null : <TableHeaderCell className="w-10 max-w-none pr-3 pl-1" />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredItems.map((l) => {
              const isSelected = activeSelectedKeys.has(l.key)
              return (
                <TableRow
                  key={l.key}
                  className={cn(
                    'transition-colors',
                    isSelected && 'bg-primary/[0.04] hover:bg-primary/[0.07]',
                  )}
                >
                  {readOnly ? null : (
                    <TableCell className="max-w-none pr-1 pl-4">
                      <CheckboxInput
                        label={'选择'}
                        isLabelHidden
                        value={isSelected}
                        onChange={(v) => onToggleSelectLine(l.key, Boolean(v))}
                        aria-label={`选择 ${l.name}`}
                      />
                    </TableCell>
                  )}
                  <TableCell
                    className={cn(
                      'max-w-none overflow-hidden px-3 whitespace-normal',
                      readOnly && 'pl-5',
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <LineThumb
                        image={l.image}
                        deviceType={l.deviceType}
                        className="size-10 rounded-lg border border-border bg-background"
                      />
                      <div className="min-w-0 flex-1">
                        <QuoteItemName item={l} className="font-medium" />
                        <LineMetaRow
                          line={l}
                          readOnly={readOnly}
                          onSwapLine={onSwapLine}
                          hasJd={Boolean(l.product && jdLinkedIds.has(l.product))}
                          hasTaobaoUrl={Boolean(l.product && taobaoUrlIds.has(l.product))}
                          hasTaobaoTpwd={Boolean(l.product && taobaoTpwdIds.has(l.product))}
                          className="gap-x-2"
                        />
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="max-w-none px-2 text-right">
                    <div className="flex flex-col items-end gap-0.5">
                      <EditableNumber
                        value={l.price}
                        disabled={readOnly}
                        label={`${l.name} 单价`}
                        manualPrice={Boolean(l.product && manualPriceIds.has(l.product))}
                        className={cn('ml-auto h-8 w-24 lg:w-26', INLINE_NUM)}
                        onChange={(n) => onUpdateLine(l.key, { price: n })}
                        onBlurValue={(n) => handlePriceBlur(l, n)}
                      />
                      <OriginPriceHint
                        originPrice={catalogPriceOf(l.product)}
                        currentPrice={l.price}
                        readOnly={readOnly}
                        onRestore={(price) => onUpdateLine(l.key, { price })}
                        className="flex-wrap gap-x-1 gap-y-0.5 whitespace-nowrap"
                      />
                    </div>
                  </TableCell>
                  <TableCell className="max-w-none px-2 text-right">
                    <EditableNumber
                      value={l.quantity}
                      disabled={readOnly}
                      label={`${l.name} 数量`}
                      className={cn('ml-auto h-8 w-16', INLINE_NUM)}
                      onChange={(n) => onUpdateLine(l.key, { quantity: n })}
                    />
                  </TableCell>
                  <TableCell
                    className={cn(
                      'max-w-none px-2 text-right font-medium whitespace-nowrap tabular-nums',
                      readOnly && 'pr-5',
                    )}
                  >
                    {yuan(l.price * l.quantity)}
                  </TableCell>
                  {readOnly ? null : (
                    <TableCell className="max-w-none pr-3 pl-1">
                      <IconButton
                        variant="ghost"
                        aria-label={`删除 ${l.name}`}
                        onClick={() => onDeleteLine(l.key)}
                        label={`删除 ${l.name}`}
                        icon={<Trash2 />}
                        size="sm"
                      />
                    </TableCell>
                  )}
                </TableRow>
              )
            })}
          </TableBody>
          <TableFooter>
            <TableRow>
              <TableCell className="max-w-none pl-5 font-medium" colSpan={3 + (readOnly ? 0 : 1)}>
                产品小计
              </TableCell>
              <TableCell
                className={cn(
                  'max-w-none px-2 text-right font-bold whitespace-nowrap text-foreground tabular-nums',
                  readOnly && 'pr-5',
                )}
              >
                {yuan(productTotal)}
              </TableCell>
              {readOnly ? null : <TableCell className="max-w-none" />}
            </TableRow>
          </TableFooter>
        </Table>
      </div>
    </>
  )
})
