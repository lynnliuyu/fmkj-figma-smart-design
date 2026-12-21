'use client'

import { useMemo, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, BookOpen, Check, Minus } from 'lucide-react'

import { EcosystemLogoBadge } from '@/components/editorial/ecosystem-logo-badge'
import { EditorialCtaBand } from '@/components/editorial/editorial-cta-band'
import { WechatContactModal } from '@/components/landing/wechat-contact-modal'
import {
  ECOSYSTEM_FILTER_OPTIONS,
  ECOSYSTEMS,
  type EcosystemFilterTag,
  type EcosystemSlug,
} from '@/lib/ecosystems-data'
import { cn } from '@/lib/utils'

export function EcosystemsIndexView({
  activeTotal,
  counts,
}: {
  activeTotal: number
  counts: Record<EcosystemSlug, number>
}) {
  const [filter, setFilter] = useState<'all' | EcosystemFilterTag>('all')
  const [expertOpen, setExpertOpen] = useState(false)

  const visibleEcosystems = useMemo(
    () =>
      filter === 'all' ? ECOSYSTEMS : ECOSYSTEMS.filter((eco) => eco.filterTags.includes(filter)),
    [filter],
  )

  return (
    <main className="w-full overflow-x-clip bg-white text-[#14151A]">
      {/* 杂志风首屏 */}
      <section
        aria-labelledby="ecosystems-index-title"
        className="mx-auto max-w-6xl px-4 pt-12 pb-10 sm:px-6 sm:pt-16 lg:px-8"
      >
        <div className="max-w-3xl space-y-4">
          <p className="text-[11px] font-semibold tracking-[0.16em] text-[#6B6E75] uppercase">
            SMART HOME ECOSYSTEMS · 2026
          </p>
          <h1
            id="ecosystems-index-title"
            className="text-3xl leading-[1.16] font-semibold tracking-[-0.03em] text-[#14151A] sm:text-5xl"
          >
            五大主流全屋智能生态
          </h1>
          <p className="text-sm leading-relaxed text-[#6B6E75] sm:text-base">
            不站队单一品牌，把协议底层、断网表现、布线门槛、真实预算与典型短板一次摊开讲透。
            {activeTotal > 0 ? ` 当前已连通产品库 ${activeTotal} 款在售真品。` : ''}
          </p>
        </div>

        {/* 场景筛选条 + 手册入口 */}
        <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-b border-black/[0.06] pb-6">
          <div
            role="tablist"
            aria-label="按装修阶段筛选生态"
            data-slot="ecosystems-filter-bar"
            className="flex flex-wrap items-center gap-2"
          >
            {ECOSYSTEM_FILTER_OPTIONS.map((opt) => {
              const active = filter === opt.key
              return (
                <button
                  key={opt.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setFilter(opt.key)}
                  className={cn(
                    'cursor-pointer rounded-full px-4 py-2 text-xs font-medium transition-colors sm:text-sm',
                    active
                      ? 'bg-[#14151A] text-white'
                      : 'bg-[#F6F5F2] text-[#6B6E75] hover:bg-[#ECEAE4] hover:text-[#14151A]',
                  )}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>

          <Link
            href="/guide?from=/ecosystems"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6B6E75] transition-colors hover:text-[#14151A] sm:text-sm"
          >
            <BookOpen aria-hidden className="size-4" />
            <span>先看方案制作手册</span>
          </Link>
        </div>
      </section>

      {/* 5 张大图横幅卡 */}
      <section
        aria-label="生态列表"
        data-slot="ecosystems-card-list"
        className="mx-auto max-w-6xl space-y-6 px-4 pb-16 sm:px-6 sm:pb-20 lg:px-8"
      >
        {visibleEcosystems.map((eco, idx) => {
          const count = counts[eco.slug] ?? 0
          return (
            <article
              key={eco.slug}
              data-slot={`ecosystem-index-card-${eco.slug}`}
              className="group grid overflow-hidden rounded-3xl bg-white ring-1 ring-black/[0.06] transition-shadow duration-300 hover:shadow-[0_14px_40px_rgb(0_0_0/0.07)] md:grid-cols-12"
            >
              <Link
                href={`/ecosystems/${eco.slug}`}
                className="relative block min-h-[240px] overflow-hidden bg-[#14151A] md:col-span-5 md:min-h-[300px]"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- 生态主视觉实景摄影 */}
                <img
                  src={eco.heroPhoto}
                  alt={`${eco.name} 实景空间`}
                  width={1600}
                  height={1067}
                  className="absolute inset-0 size-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
                />
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-black/15"
                />
                <div className="absolute top-4 left-4">
                  <EcosystemLogoBadge logos={eco.logos} size="sm" />
                </div>
                <span className="absolute right-4 bottom-4 rounded-full border border-white/20 bg-black/45 px-3 py-1 text-[11px] font-medium text-white tabular-nums backdrop-blur-md">
                  {count > 0 ? `${count} 款在售真品` : '前装按点位定制'}
                </span>
              </Link>

              <div className="flex flex-col justify-between gap-5 p-6 sm:p-8 md:col-span-7">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium tracking-[0.12em] text-[#6B6E75] uppercase">
                    <span className="font-mono tabular-nums">0{idx + 1}</span>
                    <span aria-hidden>·</span>
                    <span>{eco.protocolBadge}</span>
                    <span aria-hidden>·</span>
                    <span className="tabular-nums">{eco.budgetBand}</span>
                  </div>

                  <div>
                    <h2 className="text-2xl font-semibold tracking-[-0.02em] text-[#14151A]">
                      {eco.name}
                    </h2>
                    <p className="mt-1 text-sm font-medium text-[#3F424A]">{eco.tagline}</p>
                  </div>

                  <p className="text-sm leading-relaxed text-[#6B6E75]">{eco.summary}</p>

                  <div className="grid gap-2.5 pt-1 text-xs sm:grid-cols-2">
                    <p className="flex items-start gap-2 rounded-xl bg-[#F6F5F2] px-3 py-2.5 text-[#2C2F36]">
                      <Check
                        aria-hidden
                        className="mt-0.5 size-3.5 shrink-0 text-emerald-700"
                        strokeWidth={2.2}
                      />
                      <span>{eco.pros[0]}</span>
                    </p>
                    <p className="flex items-start gap-2 rounded-xl bg-[#F6F5F2] px-3 py-2.5 text-[#6B6E75]">
                      <Minus aria-hidden className="mt-0.5 size-3.5 shrink-0 text-[#8A8E96]" />
                      <span>{eco.cons[0]}</span>
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-black/[0.06] pt-4">
                  <span className="text-xs text-[#6B6E75]">
                    断网能力：
                    <strong className="font-medium text-[#14151A]">{eco.comparison.offline}</strong>
                  </span>
                  <Link
                    href={`/ecosystems/${eco.slug}`}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#14151A] px-4 py-2 text-xs font-medium text-white transition-opacity hover:opacity-88"
                  >
                    <span>进入深度专题页</span>
                    <ArrowRight aria-hidden className="size-3.5" />
                  </Link>
                </div>
              </div>
            </article>
          )
        })}
      </section>

      {/* 横向对比表 */}
      <section
        aria-labelledby="ecosystems-compare-title"
        data-slot="ecosystems-comparison-table"
        className="w-full border-t border-black/[0.05] bg-[#F6F5F2] py-16 sm:py-20"
      >
        <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
          <div className="mb-8 space-y-2">
            <p className="text-[11px] font-semibold tracking-[0.16em] text-[#6B6E75] uppercase">
              SIDE-BY-SIDE MATRIX
            </p>
            <h2
              id="ecosystems-compare-title"
              className="text-2xl font-semibold tracking-[-0.025em] text-[#14151A] sm:text-3xl"
            >
              关键维度横向速览
            </h2>
          </div>

          <div className="overflow-x-auto rounded-3xl bg-white ring-1 ring-black/[0.06]">
            <table className="w-full min-w-[780px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-black/[0.06] text-xs font-medium text-[#6B6E75]">
                  <th className="px-5 py-4">生态</th>
                  <th className="px-4 py-4">核心协议</th>
                  <th className="px-4 py-4">核心中枢</th>
                  <th className="px-4 py-4">断网可用性</th>
                  <th className="px-4 py-4">布线要求</th>
                  <th className="px-4 py-4">参考预算带</th>
                  <th className="px-5 py-4">最适合谁</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-black/[0.05]">
                {ECOSYSTEMS.map((eco) => (
                  <tr key={eco.slug} className="transition-colors hover:bg-[#FAF9F7]">
                    <td className="px-5 py-4 font-semibold text-[#14151A]">
                      <Link
                        href={`/ecosystems/${eco.slug}`}
                        className="inline-flex items-center gap-1.5 hover:underline underline-offset-4"
                      >
                        <span>{eco.name}</span>
                      </Link>
                    </td>
                    <td className="px-4 py-4 text-xs text-[#3F424A]">{eco.comparison.protocol}</td>
                    <td className="px-4 py-4 text-xs text-[#3F424A]">{eco.comparison.hub}</td>
                    <td className="px-4 py-4 text-xs text-[#14151A]">{eco.comparison.offline}</td>
                    <td className="px-4 py-4 text-xs text-[#6B6E75]">{eco.comparison.wiring}</td>
                    <td className="px-4 py-4 font-mono text-xs font-medium text-[#14151A] tabular-nums">
                      {eco.comparison.budget}
                    </td>
                    <td className="px-5 py-4 text-xs text-[#6B6E75]">{eco.comparison.fit}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-12">
            <EditorialCtaBand
              eyebrow="READY TO PLAN"
              title="还是拿不准选哪套生态？"
              description="先上传你家户型图免费生成 2D 点位与真实参考清单，也可以花 ¥20 让专属顾问结合你家面积、预算与装修阶段直接定路线。"
              secondaryHref="/guide?from=/ecosystems"
              secondaryLabel="阅读方案制作手册"
              onExpertClick={() => setExpertOpen(true)}
            />
          </div>
        </div>
      </section>

      <WechatContactModal open={expertOpen} onOpenChange={setExpertOpen} variant="expert" />
    </main>
  )
}
