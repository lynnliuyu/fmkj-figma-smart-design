'use client'

import { useMemo, useState, useTransition } from 'react'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import { EyeOff, Save, Search } from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { FieldLabel } from '@astryxdesign/core/Field'
import { Layout, LayoutContent, LayoutHeader } from '@astryxdesign/core/Layout'
import { NumberInput } from '@astryxdesign/core/NumberInput'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useToast } from '@astryxdesign/core/Toast'
import type { CostSettings } from '@/lib/quote-costs'
import { cn } from '@/lib/utils'

import { saveCostSettings } from './actions'

export type CostBrandOption = { slug: string; name: string; logo: string | null; products: number }

const discountNumber = (rate: number | null | undefined) =>
  rate === null || rate === undefined ? null : Math.round(rate * 1000) / 100

/** 设置 → 报价成本与毛利：品牌拿货折扣、附加费用成本占比、毛利率底线（只影响本人报价台里的内部核算） */
export function CostSettingsCard({
  initial,
  brands,
}: {
  initial: CostSettings
  brands: CostBrandOption[]
}) {
  const router = useRouter()
  const showToast = useToast()
  const [pending, startTransition] = useTransition()
  const [minMargin, setMinMargin] = useState<number | null>(initial.minMarginPercent)
  const [feeCost, setFeeCost] = useState<number | null>(initial.feeCostPercent)
  const [defaultDiscount, setDefaultDiscount] = useState<number | null>(
    discountNumber(initial.defaultRate),
  )
  const [discounts, setDiscounts] = useState<Record<string, number | null>>(() =>
    Object.fromEntries(initial.brandRates.map((b) => [b.brand, discountNumber(b.rate)])),
  )
  const [query, setQuery] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const configured = Object.values(discounts).filter((v) => v !== null).length

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    return brands.filter((b) => !q || b.name.toLowerCase().includes(q) || b.slug.includes(q))
  }, [brands, query])

  const save = () =>
    startTransition(async () => {
      const res = await saveCostSettings({
        brandRates: Object.entries(discounts).map(([brand, discount]) => ({
          brand,
          discount: discount ?? '',
        })),
        defaultDiscount,
        feeCostPercent: feeCost ?? '',
        minMarginPercent: minMargin ?? '',
      })
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {})
        showToast({ body: res.error, type: 'error' })
        return
      }
      setErrors({})
      showToast({ body: '成本与毛利设置已保存，报价台会按新折扣重新核算' })
      router.refresh()
    })

  return (
    <Card
      id="cost"
      padding={0}
      className="border-0 bg-card text-sm text-card-foreground shadow-xs ring-1 ring-border"
    >
      <Layout
        height="auto"
        header={
          <LayoutHeader padding={5} paddingBlockEnd={0}>
            <div className="grid gap-1.5">
              <div className="flex flex-wrap items-center gap-2 font-heading text-base font-semibold tracking-tight">
                报价成本与毛利
                <Badge variant="neutral" label={'仅自己可见'} icon={<EyeOff />} />
              </div>
              <div className="text-sm text-muted-foreground">
                设置你的拿货折扣后，报价台会实时估算成本、毛利率和最低成交价。打印的报价单、合同和业主分享页都不会出现任何成本信息。
              </div>
            </div>
          </LayoutHeader>
        }
        content={
          <LayoutContent padding={5} isScrollable={false}>
            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-3">
                <NumberField
                  id="cost-min"
                  label="毛利率底线"
                  suffix="%"
                  value={minMargin}
                  onChange={setMinMargin}
                  error={errors.minMarginPercent}
                  hint="低于它时报价台标红，并算出最低成交价"
                />
                <NumberField
                  id="cost-fee"
                  label="附加费用成本占比"
                  suffix="%"
                  value={feeCost}
                  onChange={setFeeCost}
                  error={errors.feeCostPercent}
                  hint="安装调试、布线等费用里的人工与辅材成本"
                />
                <NumberField
                  id="cost-default"
                  label="其他品牌默认折扣"
                  suffix="折"
                  value={defaultDiscount}
                  placeholder="不估算"
                  onChange={setDefaultDiscount}
                  error={errors.defaultDiscount}
                  hint="未单独设置、产品库也没有成本价时按此估算"
                />
              </div>

              <div className="space-y-3" role="group" aria-labelledby="cost-brand-discounts">
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <div className="space-y-1">
                    <FieldLabel
                      isGroupLabel
                      label="品牌拿货折扣"
                      labelID="cost-brand-discounts"
                      inputID="cost-brand-discounts"
                    />
                    <p className="text-xs text-muted-foreground">
                      按零售价打几折计算成本，例如 Aqara 填 6.5 即零售价 ×
                      0.65；留空则用产品库里的成本价。已设置 {configured} 个品牌。
                    </p>
                  </div>
                  <div className="relative">
                    <Search
                      aria-hidden
                      className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                    />
                    <TextInput
                      label={'搜索品牌'}
                      isLabelHidden
                      value={query}
                      onChange={(v) => setQuery(v)}
                      placeholder="搜索品牌"
                      aria-label="搜索品牌"
                      controlClassName="h-8 w-44 pl-8"
                    />
                  </div>
                </div>
                <ul className="grid gap-2 sm:grid-cols-2">
                  {shown.map((b) => {
                    const err = errors[`brand:${b.slug}`]
                    const value = discounts[b.slug] ?? null
                    return (
                      <li
                        key={b.slug}
                        className={cn(
                          'flex items-center gap-3 rounded-lg border px-3 py-2',
                          value !== null && 'border-foreground/20 bg-muted/40',
                          err && 'border-destructive/50',
                        )}
                      >
                        <span className="flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-white">
                          {b.logo ? (
                            <Image
                              src={b.logo}
                              alt=""
                              width={28}
                              height={28}
                              className="size-full object-contain p-0.5"
                            />
                          ) : (
                            <span className="text-xs font-medium text-muted-foreground">
                              {b.name.slice(0, 1)}
                            </span>
                          )}
                        </span>
                        <FieldLabel
                          isGroupLabel
                          label={b.name}
                          inputID={`brand-${b.slug}`}
                          description={err ?? `${b.products} 款在售`}
                          className="min-w-0 flex-1"
                        />
                        <NumberInput
                          id={`brand-${b.slug}`}
                          label={b.name}
                          isLabelHidden
                          value={value}
                          min={0.5}
                          max={10}
                          step={0.1}
                          units="折"
                          placeholder="—"
                          hasClear
                          onChange={(v) => setDiscounts((d) => ({ ...d, [b.slug]: v }))}
                          status={err ? { type: 'error' } : undefined}
                          controlClassName="h-8 w-24 text-right tabular-nums"
                        />
                      </li>
                    )
                  })}
                </ul>
                {shown.length === 0 ? (
                  <p className="py-4 text-center text-sm text-muted-foreground">没有匹配的品牌</p>
                ) : null}
              </div>

              <div className="flex justify-end">
                <Button
                  variant="primary"
                  onClick={save}
                  isDisabled={pending}
                  isLoading={pending}
                  icon={<Save />}
                  label="保存成本设置"
                />
              </div>
            </div>
          </LayoutContent>
        }
      />
    </Card>
  )
}

function NumberField({
  id,
  label,
  suffix,
  value,
  onChange,
  hint,
  error,
  placeholder,
}: {
  id: string
  label: string
  suffix: string
  value: number | null
  onChange: (v: number | null) => void
  hint: string
  error?: string
  placeholder?: string
}) {
  return (
    <NumberInput
      id={id}
      label={label}
      value={value}
      onChange={onChange}
      units={suffix}
      placeholder={placeholder}
      description={error ?? hint}
      status={error ? { type: 'error' } : undefined}
    />
  )
}
