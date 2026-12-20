'use client'

import { useState } from 'react'
import { CheckCircle2, Send } from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { Field } from '@astryxdesign/core/Field'
import { TextArea } from '@astryxdesign/core/TextArea'
import { TextInput } from '@astryxdesign/core/TextInput'
import { formatYuan } from '@/components/install-marketplace/order-chips'
import { INSTALL_BID_STATUS_LABELS, type PartnerBidDTO } from '@/lib/install-marketplace'
import { cn } from '@/lib/utils'

export function InstallHallBidForm({
  orderId,
  defaultBudgetYuan,
  initialBid,
}: {
  orderId: string
  defaultBudgetYuan: number
  initialBid: PartnerBidDTO | null
}) {
  const [bid, setBid] = useState<PartnerBidDTO | null>(initialBid)
  const [price, setPrice] = useState(String(initialBid?.proposedPriceYuan ?? defaultBudgetYuan))
  const [canFullManaged, setCanFullManaged] = useState(Boolean(initialBid?.canFullManaged ?? false))
  const [message, setMessage] = useState(initialBid?.message ?? '')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [receipt, setReceipt] = useState<string | null>(null)

  const locked = bid !== null && bid.status !== 'submitted'

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (submitting || locked) return
    setError(null)
    setReceipt(null)
    setSubmitting(true)
    try {
      const res = await fetch(`/api/install-hall/${encodeURIComponent(orderId)}/bids`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          proposedPriceYuan: Number(price),
          canFullManaged,
          message,
        }),
      })
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean
        bid?: PartnerBidDTO
        error?: string
      } | null
      if (!res.ok || !data?.ok || !data.bid) {
        setError(data?.error || '提交接单意向失败，请重试')
        return
      }
      setBid(data.bid)
      setReceipt('已收到你的接单意向！平台顾问将核验并联系你与业主撮合对接。')
    } catch {
      setError('网络异常，请稍后重试')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-foreground">愿意接单 / 申请承接</h2>
        {bid ? (
          <Badge
            variant={bid.status === 'selected' ? 'success' : 'info'}
            label={INSTALL_BID_STATUS_LABELS[bid.status]}
          />
        ) : null}
      </div>

      {receipt || bid ? (
        <div
          data-slot="bid-receipt-banner"
          className="flex items-start gap-2 rounded-xl bg-success/12 p-3 text-xs leading-relaxed text-success"
        >
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
          <p>
            {receipt ??
              `你已提交应标报价 ${formatYuan(bid!.proposedPriceYuan)}，如需微调报价或排期可直接更新。`}
          </p>
        </div>
      ) : null}

      <form onSubmit={handleSubmit} className="space-y-4">
        <Field label="我的接单报价（元，默认同步业主出价）*" inputID="bid-price">
          <TextInput
            id="bid-price"
            label="我的接单报价"
            isLabelHidden
            value={price}
            isDisabled={locked}
            onChange={setPrice}
            placeholder={String(defaultBudgetYuan)}
          />
        </Field>

        <button
          type="button"
          disabled={locked}
          onClick={() => setCanFullManaged((v) => !v)}
          className={cn(
            'flex w-full cursor-pointer items-center justify-between rounded-xl px-3.5 py-2.5 text-xs font-medium ring-1 transition-colors disabled:opacity-60',
            canFullManaged
              ? 'bg-primary/[0.06] text-foreground ring-primary/50'
              : 'bg-subtle/40 text-muted-foreground ring-border/70',
          )}
        >
          <span>可提供全托管设备代买服务</span>
          <span
            className={cn(
              'inline-flex h-5 w-9 items-center rounded-full transition-colors',
              canFullManaged ? 'bg-primary' : 'bg-muted-foreground/30',
            )}
          >
            <span
              className={cn(
                'size-4 rounded-full bg-white shadow-xs transition-transform',
                canFullManaged ? 'translate-x-4.5' : 'translate-x-0.5',
              )}
            />
          </span>
        </button>

        <Field label="服务承诺与可进场排期" inputID="bid-message">
          <TextArea
            id="bid-message"
            label="服务承诺与可进场排期"
            isLabelHidden
            rows={4}
            value={message}
            isDisabled={locked}
            onChange={setMessage}
            placeholder="例如：本周末可安排 2 位持证师傅携带工具上门，1 天完成安装与全屋场景调试，提供 1 年售后响应。"
          />
        </Field>

        {error ? (
          <p
            role="alert"
            className="rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive"
          >
            {error}
          </p>
        ) : null}

        {locked ? (
          <p className="text-xs text-muted-foreground">
            该应标已被平台进入撮合处理，不可自助修改。
          </p>
        ) : (
          <Button
            type="submit"
            variant="primary"
            size="sm"
            data-slot="bid-submit-btn"
            isDisabled={submitting}
            isLoading={submitting}
            icon={<Send className="size-3.5" />}
            label={submitting ? '提交中…' : bid ? '更新接单意向' : '确认愿意接单'}
            className="w-full"
          />
        )}
      </form>
    </div>
  )
}
