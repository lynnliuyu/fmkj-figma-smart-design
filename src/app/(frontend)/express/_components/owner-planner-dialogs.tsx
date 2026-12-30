'use client'

import Link from 'next/link'
import { Loader2, ShieldCheck, X } from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { Dialog } from '@astryxdesign/core/Dialog'
import { IconButton } from '@astryxdesign/core/IconButton'
import { ProductThumb } from '@/components/product-thumb'
import {
  PLANNER_MODULE_COLORS,
  type PlannerCatalogItem,
  type PlannerModuleKey,
  type PlannerQuoteLine,
} from '@/lib/owner-planner'
import { cn } from '@/lib/utils'

function formatYuan(n: number): string {
  return `¥${Math.round(n).toLocaleString('zh-CN')}`
}

export function PlannerItemThumb({
  imageUrl,
  alt,
  moduleKey,
}: {
  imageUrl: string | null
  alt: string
  moduleKey: PlannerModuleKey
}) {
  if (imageUrl) {
    return <ProductThumb src={imageUrl} alt={alt} className="size-10 shrink-0" size={80} />
  }
  return (
    <span
      aria-hidden
      className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted/45 ring-1 ring-border/70"
    >
      <span
        className="size-3 rounded-full"
        style={{ backgroundColor: PLANNER_MODULE_COLORS[moduleKey] }}
      />
    </span>
  )
}

export function SwapProductDialog({
  swapLine,
  candidates,
  loading = false,
  error = null,
  onRetry,
  onClose,
  onSelect,
}: {
  swapLine: PlannerQuoteLine
  candidates: PlannerCatalogItem[]
  loading?: boolean
  error?: string | null
  onRetry?: () => void
  onClose: () => void
  onSelect: (candidate: PlannerCatalogItem) => void
}) {
  return (
    <Dialog
      isOpen
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      aria-label={`更换 ${swapLine.deviceLabel}`}
      width="min(94vw, 520px)"
      padding={0}
    >
      <div data-slot="swap-product-dialog" className="bg-card text-card-foreground">
        <div className="flex items-center justify-between border-b border-border/70 px-5 py-4">
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              更换「{swapLine.deviceLabel}」商品
            </h3>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              当前数量 {swapLine.quantity} {swapLine.unit}，选中后立即更新报价与总价
            </p>
          </div>
          <IconButton size="sm" label="关闭弹窗" icon={<X />} onClick={onClose} />
        </div>

        <div className="max-h-96 space-y-2 overflow-y-auto p-4">
          {loading ? (
            <div
              role="status"
              data-slot="swap-catalog-loading"
              className="flex flex-col items-center justify-center gap-2 rounded-xl bg-muted/35 p-6 text-center text-xs text-muted-foreground"
            >
              <Loader2 aria-hidden className="size-4 animate-spin text-foreground/70" />
              <span>正在加载「{swapLine.deviceLabel}」实时在售候选商品…</span>
            </div>
          ) : error ? (
            <div
              role="alert"
              data-slot="swap-catalog-error"
              className="flex flex-col items-center justify-center gap-3 rounded-xl bg-destructive/8 p-5 text-center text-xs text-destructive ring-1 ring-destructive/20"
            >
              <span>{error}</span>
              {onRetry ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  data-slot="swap-catalog-retry"
                  label="重试"
                  onClick={onRetry}
                />
              ) : null}
            </div>
          ) : candidates.length === 0 ? (
            <p className="rounded-xl bg-muted/35 p-4 text-center text-xs text-muted-foreground">
              当前商品库暂无更多「{swapLine.deviceLabel}
              」替代型号，登录后可在项目工作台自定义录入单价。
            </p>
          ) : (
            candidates.map((cand) => {
              const selected = cand.id === swapLine.productId
              return (
                <button
                  key={cand.id}
                  type="button"
                  data-slot="swap-candidate-item"
                  onClick={() => onSelect(cand)}
                  className={cn(
                    'flex w-full items-center justify-between gap-3 rounded-xl px-3.5 py-3 text-left transition-colors',
                    selected
                      ? 'bg-primary/8 ring-2 ring-primary'
                      : 'bg-muted/25 ring-1 ring-border/70 hover:bg-muted/50',
                  )}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <PlannerItemThumb
                      imageUrl={cand.imageUrl ?? null}
                      alt={cand.name}
                      moduleKey={swapLine.moduleKey}
                    />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-foreground">{cand.name}</p>
                      <p className="truncate font-mono text-[10px] text-muted-foreground">
                        {cand.brand ? `${cand.brand} · ` : ''}
                        {cand.sku}
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 text-sm font-semibold text-foreground tabular-nums">
                    {cand.priceYuan > 0 ? formatYuan(cand.priceYuan) : '待定价'}
                  </span>
                </button>
              )
            })
          )}
        </div>
      </div>
    </Dialog>
  )
}

export function GuestExpertReviewDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  if (!open) return null
  return (
    <Dialog
      isOpen={open}
      onOpenChange={onOpenChange}
      aria-label="¥20 专家 1 对 1 审方案改报价"
      width="min(94vw, 520px)"
      padding={0}
    >
      <div className="bg-card text-card-foreground">
        <div className="flex items-center justify-between border-b border-border/70 px-5 py-4">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-semibold text-foreground">专家 1 对 1 专属审方案改报价</h3>
            <Badge variant="neutral" label="¥20 / 次" />
          </div>
          <IconButton size="sm" label="关闭弹窗" icon={<X />} onClick={() => onOpenChange(false)} />
        </div>
        <div className="space-y-4 p-5 text-xs">
          <p className="rounded-xl bg-muted/35 p-3.5 leading-relaxed text-muted-foreground">
            方案已生成，但每套房的梁位、吊顶高度与生活动线各有不同，建议花 ¥20 请专属顾问 1 对 1
            把关审核并微调最终方案与报价。
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col items-center gap-2 rounded-xl bg-muted/30 p-3.5 text-center ring-1 ring-border/70">
              <p className="font-medium text-foreground">加微信：智能玩家-L宇</p>
              <div className="size-36 overflow-hidden rounded-lg bg-white p-1.5 ring-1 ring-border/60">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/brand/wechat-contact-qr.jpg"
                  alt="微信二维码（智能玩家-L宇）"
                  className="size-full object-contain"
                />
              </div>
            </div>
            <div className="flex flex-col items-center gap-2 rounded-xl bg-muted/30 p-3.5 text-center ring-1 ring-border/70">
              <p className="font-medium text-foreground">繁梦空间微信小程序</p>
              <div className="size-36 overflow-hidden rounded-lg bg-white p-1.5 ring-1 ring-border/60">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/brand/dreamstars-miniapp-code.jpg"
                  alt="繁梦空间微信小程序码"
                  className="size-full object-contain"
                />
              </div>
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="size-3.5 text-primary" />
              登录后可一键开启只读方案链接发给顾问
            </span>
            <Button
              as={Link}
              href="/login?from=/express"
              variant="primary"
              size="sm"
              label="登录保存方案"
            />
          </div>
        </div>
      </div>
    </Dialog>
  )
}
