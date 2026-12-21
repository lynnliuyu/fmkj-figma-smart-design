'use client'

import Link from 'next/link'
import { ArrowUpRight, Wrench } from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import {
  INSTALL_ORDER_STATUS_LABELS,
  PROCUREMENT_MODE_LABELS,
  WARRANTY_PERIOD_LABELS,
  type InstallOrderStatus,
  type PartnerApprovalStatus,
  type ProcurementMode,
  type WarrantyPeriod,
} from '@/lib/install-marketplace'
import { cn } from '@/lib/utils'

export function orderStatusVariant(
  status: InstallOrderStatus,
): 'neutral' | 'info' | 'warning' | 'success' {
  if (status === 'open') return 'info'
  if (status === 'matched' || status === 'in_progress') return 'warning'
  if (status === 'completed') return 'success'
  return 'neutral'
}

export function partnerApprovalVariant(
  status: PartnerApprovalStatus,
): 'neutral' | 'info' | 'warning' | 'success' {
  if (status === 'approved') return 'success'
  if (status === 'pending') return 'warning'
  return 'neutral'
}

export function OrderStatusBadge({ status }: { status: InstallOrderStatus }) {
  return <Badge variant={orderStatusVariant(status)} label={INSTALL_ORDER_STATUS_LABELS[status]} />
}

export function ProcurementBadge({ mode }: { mode: ProcurementMode }) {
  return (
    <Badge
      variant={mode === 'full_managed' ? 'info' : 'neutral'}
      label={PROCUREMENT_MODE_LABELS[mode]}
    />
  )
}

export function WarrantyText({ period }: { period: WarrantyPeriod }) {
  return <span>{WARRANTY_PERIOD_LABELS[period]}</span>
}

export { formatYuan } from '@/lib/install-marketplace'

export function MarketplaceLinkButton({
  href,
  label,
  variant = 'primary',
  size = 'sm',
  className,
}: {
  href: string
  label: string
  variant?: 'primary' | 'secondary'
  size?: 'sm' | 'md'
  className?: string
}) {
  return (
    <Button
      as={Link}
      href={href}
      variant={variant}
      size={size}
      label={label}
      className={className}
    />
  )
}

/**
 * 业主端轻量「发布安装调试单 / 找师傅装调」入口（克制融入我家、预算、方案三页）。
 */
export function InstallOrderEntry({
  projectId,
  cats,
  from,
  variant = 'button',
  className,
}: {
  projectId: string
  cats?: readonly string[]
  from?: string
  variant?: 'button' | 'banner'
  className?: string
}) {
  const qs = new URLSearchParams()
  if (cats && cats.length > 0) qs.set('cats', cats.join(','))
  if (from) qs.set('from', from)
  const suffix = qs.toString()
  const href = `/projects/${encodeURIComponent(projectId)}/install-order${suffix ? `?${suffix}` : ''}`

  if (variant === 'button') {
    return (
      <Button
        as={Link}
        href={href}
        variant="secondary"
        size="sm"
        data-slot="install-order-entry-btn"
        icon={<Wrench className="size-3.5 text-primary" />}
        label="找师傅装调"
        className={className}
      />
    )
  }

  return (
    <div
      data-slot="install-order-entry-banner"
      className={cn(
        'flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-card px-4 py-3 text-sm text-card-foreground shadow-2xs ring-1 ring-border/80 sm:px-5',
        className,
      )}
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-subtle text-foreground ring-1 ring-border/70">
          <Wrench className="size-4" aria-hidden />
        </span>
        <div className="min-w-0">
          <p className="text-xs font-medium text-foreground sm:text-[13px]">
            方案定好，想找靠谱师傅落地安装调试？
            <span className="ml-1 font-semibold text-primary">自主出价发安装调试单</span>
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            自动带入点位与品类 · 手机号/微信仅平台撮合可见，对服务商严格隐藏防骚扰
          </p>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Link
          href="/install-orders"
          className="inline-flex items-center gap-0.5 rounded-lg px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
        >
          <span>我的需求单</span>
          <ArrowUpRight className="size-3.5" />
        </Link>
        <Button
          as={Link}
          href={href}
          variant="primary"
          size="sm"
          data-slot="install-order-entry-btn"
          label="发布安装调试单"
        />
      </div>
    </div>
  )
}
