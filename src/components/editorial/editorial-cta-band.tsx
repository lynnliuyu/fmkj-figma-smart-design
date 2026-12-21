'use client'

import Link from 'next/link'
import { ArrowRight, MessageCircle, Sparkles } from 'lucide-react'

import { cn } from '@/lib/utils'

/**
 * 深墨高对比建筑杂志风收尾行动栏（Issue #813 / #814）：
 * 在浅色留白与暖灰区块之后提供有力的视觉收束与转化落点。
 */
export function EditorialCtaBand({
  eyebrow,
  title,
  description,
  primaryHref = '/express',
  primaryLabel = '开始创作我家 2D 点位图',
  secondaryHref = '/',
  secondaryLabel = '沉浸体验 3D 展厅',
  onExpertClick,
  expertLabel = '¥20 专家 1 对 1 审方案',
  className,
}: {
  eyebrow: string
  title: string
  description: string
  primaryHref?: string
  primaryLabel?: string
  secondaryHref?: string
  secondaryLabel?: string
  onExpertClick?: () => void
  expertLabel?: string
  className?: string
}) {
  return (
    <section
      data-slot="editorial-cta-band"
      className={cn(
        'relative overflow-hidden rounded-3xl bg-[#111318] px-6 py-12 text-white sm:px-10 sm:py-16 lg:px-14',
        className,
      )}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute -top-24 -right-24 size-72 rounded-full bg-white/[0.06] blur-3xl"
      />
      <div className="relative flex flex-col gap-8 lg:flex-row lg:items-end lg:justify-between">
        <div className="max-w-2xl space-y-4">
          <p className="text-[11px] font-medium tracking-[0.18em] text-white/60 uppercase">
            {eyebrow}
          </p>
          <h2 className="text-2xl leading-[1.2] font-semibold tracking-[-0.025em] text-white text-balance sm:text-4xl">
            {title}
          </h2>
          <p className="max-w-xl text-sm leading-relaxed text-white/70 sm:text-base">
            {description}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Link
            href={primaryHref}
            className="inline-flex h-11 items-center gap-2 rounded-full bg-white px-5 text-sm font-medium text-[#111318] transition-all hover:bg-white/90"
          >
            <Sparkles aria-hidden className="size-4" />
            <span>{primaryLabel}</span>
          </Link>
          <Link
            href={secondaryHref}
            className="inline-flex h-11 items-center gap-2 rounded-full border border-white/25 bg-white/10 px-5 text-sm font-medium text-white backdrop-blur-md transition-colors hover:bg-white/18"
          >
            <span>{secondaryLabel}</span>
            <ArrowRight aria-hidden className="size-4" />
          </Link>
          {onExpertClick ? (
            <button
              type="button"
              onClick={onExpertClick}
              className="inline-flex h-11 cursor-pointer items-center gap-1.5 rounded-full px-3 text-sm font-medium text-white/75 transition-colors hover:text-white"
            >
              <MessageCircle aria-hidden className="size-4" />
              <span>{expertLabel}</span>
            </button>
          ) : null}
        </div>
      </div>
    </section>
  )
}
