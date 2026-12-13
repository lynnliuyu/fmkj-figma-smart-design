'use client'

import { useMemo, useState, useTransition } from 'react'
import { CheckCircle2, PenLine, Send } from 'lucide-react'

import { money, SectionHeader } from '@/components/landing/section'
import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput'
import { Field, FieldLabel } from '@astryxdesign/core/Field'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { SelectableCard } from '@astryxdesign/core/SelectableCard'
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from '@astryxdesign/core/Table'
import { TextArea } from '@astryxdesign/core/TextArea'
import { TextInput } from '@astryxdesign/core/TextInput'
import { cn } from '@/lib/utils'

import { submitIntent } from './actions'
import { SignaturePad } from './signature-pad'
import { PENDING_QUOTE_PRICE, PENDING_QUOTE_PRICE_NOTE } from '@/lib/quotes'

export type CompareLine = {
  itemId: string
  category: string
  categoryName: string
  name: string
  sku: string
  unit: string
  qty: number
  amount: number
  pendingPrice?: boolean
  brandName: string | null
  productId?: string | null
  hasJdLink?: boolean
}
export type CompareQuote = {
  id: string
  title: string
  total: number
  productTotal: number
  feeTotal: number
  discount: number
  isMain: boolean
  lines: CompareLine[]
}

type Done = {
  intentTotal: number
  deferredCount: number
  title: string
  decision: 'confirm' | 'revise'
}

/**
 * 业主分享页：多套方案同屏对比（按设备类别看数量与差价）+ 勾选「暂缓」的设备 + 手写签名确认意向。
 * 提交的是意向反馈，不会改动设计师的原报价。
 */
export function ClientDecisionPanel({
  shareToken,
  quotes,
  companyName,
  defaultName,
  canSubmit,
  compact = false,
}: {
  shareToken: string
  quotes: CompareQuote[]
  companyName: string
  defaultName: string
  canSubmit: boolean
  compact?: boolean
}) {
  const initial = quotes.find((q) => q.isMain) ?? quotes[0]
  const [selectedId, setSelectedId] = useState(initial?.id ?? '')
  const [deferred, setDeferred] = useState<Record<string, Set<string>>>({})
  const [decision, setDecision] = useState<'confirm' | 'revise'>('confirm')
  const [name, setName] = useState(defaultName)
  const [phone, setPhone] = useState('')
  const [message, setMessage] = useState('')
  const [signature, setSignature] = useState<string | null>(null)
  const [agree, setAgree] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [done, setDone] = useState<Done | null>(null)
  const [pending, startTransition] = useTransition()

  const selected = quotes.find((q) => q.id === selectedId) ?? initial
  const cheapest = Math.min(...quotes.map((q) => q.total))
  const deferredSet = (selected && deferred[selected.id]) || new Set<string>()
  const deferredAmount = selected
    ? selected.lines.filter((l) => deferredSet.has(l.itemId)).reduce((s, l) => s + l.amount, 0)
    : 0
  const intentTotal = Math.max(0, (selected?.total ?? 0) - deferredAmount)

  // 对比表：按设备类别汇总每套方案的数量与金额
  const categories = useMemo(() => {
    const order: { key: string; name: string }[] = []
    for (const q of quotes)
      for (const l of q.lines)
        if (!l.pendingPrice && !order.some((c) => c.key === l.category))
          order.push({ key: l.category, name: l.categoryName })
    return order.map((c) => ({
      ...c,
      cells: quotes.map((q) => {
        const ls = q.lines.filter((l) => !l.pendingPrice && l.category === c.key)
        return {
          qty: ls.reduce((s, l) => s + l.qty, 0),
          amount: ls.reduce((s, l) => s + l.amount, 0),
        }
      }),
    }))
  }, [quotes])

  if (!selected) return null
  const pendingPriceLines = selected.lines.filter((line) => line.pendingPrice)
  const selectedLines = selected.lines
    .filter((line) => !line.pendingPrice)
    .concat(pendingPriceLines)
  const comparisonHasPendingPrices = quotes.some((q) => q.lines.some((line) => line.pendingPrice))

  const toggleLine = (itemId: string) =>
    setDeferred((d) => {
      const next = new Set(d[selected.id] ?? [])
      if (next.has(itemId)) next.delete(itemId)
      else next.add(itemId)
      return { ...d, [selected.id]: next }
    })

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    setFormError(null)
    startTransition(async () => {
      const res = await submitIntent(shareToken, {
        quoteId: selected.id,
        deferredItemIds: [...deferredSet],
        decision,
        customerName: name,
        customerPhone: phone,
        message,
        signature,
        agree,
      })
      if (!res.ok) {
        setErrors(res.fieldErrors ?? {})
        setFormError(res.error)
        return
      }
      setErrors({})
      setDone({
        intentTotal: res.intentTotal,
        deferredCount: res.deferredCount,
        title: selected.title,
        decision,
      })
    })
  }

  return (
    <section
      id="decide"
      data-slot="share-decision-panel"
      aria-labelledby="decide-title"
      className={
        compact ? 'pt-2 text-foreground' : 'px-4 pt-20 text-foreground sm:px-6 sm:pt-28 lg:px-8'
      }
    >
      <div className={compact ? 'w-full' : 'mx-auto max-w-6xl'}>
        {compact ? (
          <div className="space-y-1.5">
            <h3
              id="decide-title"
              className="text-base font-semibold tracking-tight text-foreground"
            >
              {quotes.length > 1
                ? `${quotes.length} 套方案，选出最适合您家的那一套`
                : '确认您的意向方案'}
            </h3>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {quotes.length > 1 ? '对比各方案的配置差异与差价，' : ''}
              把暂时不需要的设备标记为「暂缓」，签名后提交给设计师。这是购买意向，不是正式合同，设计师会据此为您调整方案。
            </p>
          </div>
        ) : (
          <SectionHeader
            id="decide-title"
            title={
              quotes.length > 1
                ? `${quotes.length} 套方案，选出最适合您家的那一套`
                : '确认您的意向方案'
            }
          >
            {quotes.length > 1 ? '对比各方案的配置差异与差价，' : ''}
            把暂时不需要的设备标记为「暂缓」，签名后提交给设计师。这是购买意向，不是正式合同，设计师会据此为您调整方案。
          </SectionHeader>
        )}

        {quotes.length > 1 ? (
          <>
            <div
              role="group"
              aria-label="选择方案"
              className={cn(
                compact ? 'mt-4 grid gap-3 sm:grid-cols-2' : 'mt-10 grid gap-3',
                !compact && (quotes.length >= 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'),
                !compact && quotes.length === 4 && 'lg:grid-cols-4',
              )}
            >
              {quotes.map((q) => {
                const diff = q.total - cheapest
                return (
                  <SelectableCard
                    key={q.id}
                    label={`${q.title}，${money(q.total)}`}
                    isSelected={q.id === selected.id}
                    onChange={() => setSelectedId(q.id)}
                    padding={4}
                    width="100%"
                  >
                    <span className="block min-w-0 text-left">
                      <span className="flex items-start justify-between gap-2">
                        <span className="text-sm font-medium text-foreground">{q.title}</span>
                        {q.isMain ? <Badge variant="neutral" label="设计师推荐" /> : null}
                      </span>
                      <span className="mt-4 block text-2xl font-semibold tracking-tight text-foreground tabular-nums">
                        {money(q.total)}
                      </span>
                      <span className="mt-1 block text-xs text-muted-foreground">
                        {q.lines.length} 项设备 ·{' '}
                        {comparisonHasPendingPrices
                          ? '已定价合计'
                          : diff > 0
                            ? `比最低方案多 ${money(diff)}`
                            : '价格最低'}
                      </span>
                    </span>
                  </SelectableCard>
                )
              })}
            </div>

            <div
              data-slot="share-compare-table"
              className="mt-6 overflow-x-auto rounded-2xl border border-border bg-card text-card-foreground"
            >
              <div className="min-w-[34rem]">
                <Table aria-label="各方案按设备类别的数量与金额对比">
                  <TableHeader>
                    <TableRow isHeaderRow>
                      <TableHeaderCell className="px-5 py-3 text-left text-card-foreground">
                        设备类别
                      </TableHeaderCell>
                      {quotes.map((q) => (
                        <TableHeaderCell
                          key={q.id}
                          className={cn(
                            'px-4 py-3 text-right text-card-foreground',
                            q.id === selected.id && 'bg-muted/60 text-foreground',
                          )}
                        >
                          {q.title}
                        </TableHeaderCell>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {categories.map((c) => {
                      const differs =
                        new Set(c.cells.map((x) => `${x.qty}:${Math.round(x.amount)}`)).size > 1
                      return (
                        <TableRow key={c.key}>
                          <TableCell
                            scope="row"
                            className="px-5 py-2.5 text-left font-normal text-card-foreground"
                          >
                            {c.name}
                            {differs ? (
                              <span className="ml-1.5 text-xs text-warning">有差异</span>
                            ) : null}
                          </TableCell>
                          {c.cells.map((cell, i) => (
                            <TableCell
                              key={quotes[i].id}
                              className={cn(
                                'px-4 py-2.5 text-right text-card-foreground tabular-nums',
                                quotes[i].id === selected.id && 'bg-muted/60',
                                !cell.qty && 'text-muted-foreground',
                              )}
                            >
                              {cell.qty ? (
                                <>
                                  <span className={cn(differs && 'font-medium')}>
                                    {money(cell.amount)}
                                  </span>
                                  <span className="ml-1.5 text-xs text-muted-foreground">
                                    ×{cell.qty}
                                  </span>
                                </>
                              ) : (
                                '—'
                              )}
                            </TableCell>
                          ))}
                        </TableRow>
                      )
                    })}
                    {comparisonHasPendingPrices ? (
                      <TableRow>
                        <TableCell scope="row" className="px-5 py-3 text-left text-card-foreground">
                          {PENDING_QUOTE_PRICE}
                        </TableCell>
                        {quotes.map((q) => (
                          <TableCell
                            key={q.id}
                            className="px-4 py-3 text-right text-card-foreground tabular-nums"
                          >
                            {q.lines.filter((line) => line.pendingPrice).length || '—'}
                          </TableCell>
                        ))}
                      </TableRow>
                    ) : null}
                    <TableRow className="bg-muted/30 font-medium text-card-foreground">
                      <TableCell scope="row" className="px-5 py-3 text-left text-card-foreground">
                        {comparisonHasPendingPrices ? '已定价合计' : '合计（含服务费与优惠）'}
                      </TableCell>
                      {quotes.map((q) => (
                        <TableCell
                          key={q.id}
                          className={cn(
                            'px-4 py-3 text-right text-card-foreground tabular-nums',
                            q.id === selected.id && 'bg-muted/60',
                          )}
                        >
                          {money(q.total)}
                        </TableCell>
                      ))}
                    </TableRow>
                  </TableBody>
                </Table>
              </div>
            </div>
          </>
        ) : null}

        <div
          className={
            compact
              ? 'mt-5 grid items-start gap-4'
              : 'mt-10 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]'
          }
        >
          <div
            data-slot="share-decision-checklist"
            className="overflow-hidden rounded-2xl border border-border bg-card text-card-foreground"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3.5">
              <span className="font-medium text-card-foreground">{selected.title} · 设备清单</span>
              <span className="text-xs text-muted-foreground">
                {done ? '已提交' : '取消勾选 = 暂缓这项设备'}
              </span>
            </div>
            <ul className="max-h-[32rem] divide-y divide-border overflow-y-auto">
              {selectedLines.map((l) => {
                const off = deferredSet.has(l.itemId)
                return (
                  <li
                    key={l.itemId}
                    className="flex items-center gap-2 pr-5 transition-colors hover:bg-muted/40"
                  >
                    <div
                      onClick={(e) => {
                        if (done || !canSubmit) return
                        if ((e.target as HTMLElement).closest('input, label, a, button')) return
                        toggleLine(l.itemId)
                      }}
                      className={cn(
                        'flex min-w-0 flex-1 cursor-pointer items-center gap-3 py-3 pl-5',
                        (done || !canSubmit) && 'cursor-default',
                      )}
                    >
                      <CheckboxInput
                        label={'选择'}
                        isLabelHidden
                        value={!off}
                        isDisabled={Boolean(done) || !canSubmit}
                        onChange={() => toggleLine(l.itemId)}
                        aria-label={`${off ? '恢复' : '暂缓'}：${l.name}`}
                      />
                      <span className="min-w-0 flex-1">
                        <span
                          className={cn(
                            'block truncate text-sm text-card-foreground',
                            off && 'text-muted-foreground line-through',
                          )}
                        >
                          {l.name}
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {[l.categoryName, l.brandName, `${l.qty}${l.unit}`]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </span>
                      {off ? <Badge variant="warning" label={'暂缓'} /> : null}
                      <span
                        className={cn(
                          'w-20 text-right text-sm text-card-foreground tabular-nums',
                          off && 'text-muted-foreground line-through',
                        )}
                      >
                        {l.pendingPrice ? PENDING_QUOTE_PRICE : money(l.amount)}
                      </span>
                    </div>
                    {l.productId && l.hasJdLink ? (
                      <a
                        href={`/go/p/${l.productId}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="shrink-0 text-xs font-medium text-(--color-text-accent) hover:underline"
                      >
                        去京东查看
                      </a>
                    ) : null}
                  </li>
                )
              })}
            </ul>
            {pendingPriceLines.length ? (
              <p className="border-t border-border px-5 py-3 text-xs text-muted-foreground">
                {PENDING_QUOTE_PRICE_NOTE}
              </p>
            ) : null}
            {selected.feeTotal || selected.discount ? (
              <div className="space-y-1 border-t border-border bg-muted/30 px-5 py-3 text-xs text-muted-foreground">
                {selected.feeTotal ? (
                  <p className="flex justify-between">
                    <span>安装调试等服务费</span>
                    <span className="tabular-nums">{money(selected.feeTotal)}</span>
                  </p>
                ) : null}
                {selected.discount ? (
                  <p className="flex justify-between">
                    <span>优惠</span>
                    <span className="tabular-nums">−{money(selected.discount)}</span>
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>

          {done ? (
            <div
              data-slot="share-decision-done"
              className={cn(
                'rounded-2xl border border-border bg-card p-6 text-card-foreground',
                !compact && 'lg:sticky lg:top-24',
              )}
            >
              <CheckCircle2 className="size-8 text-success" />
              <h3 className="mt-3 text-lg font-semibold text-card-foreground">
                已提交给 {companyName}
              </h3>
              <p className="mt-1 text-sm text-muted-foreground">
                {done.decision === 'confirm'
                  ? '感谢确认！设计师会尽快与您联系，安排后续签约与施工。'
                  : '已收到您的调整意见，设计师会据此修改方案后再发给您。'}
              </p>
              <dl className="mt-5 space-y-2 rounded-xl bg-muted/50 p-4 text-sm text-card-foreground">
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">意向方案</dt>
                  <dd className="text-right font-medium">{done.title}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">暂缓设备</dt>
                  <dd>{done.deferredCount} 项</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">意向合计</dt>
                  <dd className="font-semibold tabular-nums">{money(done.intentTotal)}</dd>
                </div>
              </dl>
            </div>
          ) : (
            <form
              onSubmit={submit}
              noValidate
              data-slot="share-decision-form"
              className={cn(
                'rounded-2xl border border-border bg-card p-5 text-card-foreground',
                !compact && 'lg:sticky lg:top-24',
              )}
            >
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm text-muted-foreground">意向合计</span>
                <span className="text-3xl font-semibold tracking-tight text-foreground tabular-nums">
                  {money(intentTotal)}
                </span>
              </div>
              {deferredAmount > 0 ? (
                <p className="mt-1 text-right text-xs text-muted-foreground">
                  原价 <span className="line-through">{money(selected.total)}</span> · 暂缓{' '}
                  {deferredSet.size} 项，减少 {money(deferredAmount)}
                </p>
              ) : null}

              <fieldset className="mt-5" disabled={!canSubmit || pending}>
                <legend className="sr-only">您的意向</legend>
                <SegmentedControl
                  label="您的意向"
                  value={decision}
                  onChange={(value) => setDecision(value as 'confirm' | 'revise')}
                  layout="fill"
                  isDisabled={!canSubmit || pending}
                >
                  <SegmentedControlItem value="confirm" label="确认这套方案" />
                  <SegmentedControlItem value="revise" label="希望再调整" />
                </SegmentedControl>

                <div className="mt-4 grid gap-3">
                  <Field label="您的称呼" inputID="fb-name">
                    <TextInput
                      label={'例如：王先生'}
                      isLabelHidden
                      id="fb-name"
                      value={name}
                      onChange={(v) => setName(v)}
                      aria-invalid={Boolean(errors.customerName)}
                      placeholder="例如：王先生"
                    />
                    {errors.customerName ? (
                      <p className="text-xs text-destructive-strong">{errors.customerName}</p>
                    ) : null}
                  </Field>
                  <Field label="联系电话（可选）" inputID="fb-phone">
                    <TextInput
                      label={'fb-phone'}
                      isLabelHidden
                      id="fb-phone"
                      value={phone}
                      inputMode="tel"
                      onChange={(v) => setPhone(v)}
                      aria-invalid={Boolean(errors.customerPhone)}
                    />
                    {errors.customerPhone ? (
                      <p className="text-xs text-destructive-strong">{errors.customerPhone}</p>
                    ) : null}
                  </Field>
                  <Field
                    label={decision === 'revise' ? '希望调整的地方' : '给设计师的留言（可选）'}
                    inputID="fb-message"
                  >
                    <TextArea
                      label={decision === 'revise' ? '希望调整的地方' : '给设计师的留言（可选）'}
                      isLabelHidden
                      id="fb-message"
                      rows={3}
                      maxLength={1000}
                      value={message}
                      onChange={(v) => setMessage(v.slice(0, 1000))}
                      placeholder={
                        decision === 'revise'
                          ? '例如：客厅想换成无主灯方案，主卧窗帘改双轨'
                          : '例如：希望下周末安排上门复尺'
                      }
                    />
                    {errors.message ? (
                      <p className="text-xs text-destructive-strong">{errors.message}</p>
                    ) : null}
                  </Field>
                  <div className="grid gap-1.5">
                    <FieldLabel
                      label={`手写签名${decision === 'revise' ? '（可选）' : ''}`}
                      inputID=""
                      labelIcon={<PenLine className="size-3.5" />}
                    />
                    <SignaturePad onChange={setSignature} invalid={Boolean(errors.signature)} />
                    {errors.signature ? (
                      <p className="text-xs text-destructive-strong">{errors.signature}</p>
                    ) : null}
                  </div>
                  <CheckboxInput
                    label="我已查看方案内容。以上为购买意向，最终价格与配置以双方签订的合同为准。"
                    value={agree}
                    onChange={(checked) => setAgree(checked)}
                    aria-invalid={Boolean(errors.agree)}
                  />
                  {errors.agree ? (
                    <p className="-mt-1 text-xs text-destructive-strong">{errors.agree}</p>
                  ) : null}
                </div>
              </fieldset>

              {formError && !Object.keys(errors).length ? (
                <p
                  role="alert"
                  className="mt-3 rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive-strong"
                >
                  {formError}
                </p>
              ) : null}
              <Button
                type="submit"
                className="mt-4 w-full"
                isDisabled={!canSubmit || pending}
                isLoading={pending}
                endContent={<Send />}
                label={
                  canSubmit
                    ? decision === 'confirm'
                      ? '签名确认意向'
                      : '提交调整意见'
                    : '演示链接不能提交'
                }
              />
            </form>
          )}
        </div>
      </div>
    </section>
  )
}
