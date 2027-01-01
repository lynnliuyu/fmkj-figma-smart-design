/**
 * 末页 · 底层保障、预算分布与开工备忘（Issue #894 完全无框出版财务版）：
 * - 彻底拆除 10 个小方框与突兀黑底大按钮！
 * - 上左：4 条无框细横线编号保障清单；
 * - 上右：财务报表级参考总价 + 极细 4px 锐角堆叠色条 + 对齐占比行 + 网页端克制下划线文字链（print:hidden）；
 * - 下部：通栏 1px 细横线隔开的 4 列无框印刷体「开工前给工长的备忘」（0 条时自动隐藏）。
 */
import Link from 'next/link'
import { ArrowUpRight } from 'lucide-react'

import { cn } from '@/lib/utils'

import { money, pad } from '../deck/model'
import { amountFont, type DeckCtx } from '../deck/parts'
import { OwnerChapterHeader, OwnerSlide } from './chrome'
import { OWNER_ANCHORS } from './label-utils'
import type { OwnerDeckModel } from './model'
import { toCents } from './story-model'

/** 建筑出版物低饱和炭墨—古铜—暖石色阶（替代刺眼蓝灰网页色） */
const EDITORIAL_BUCKET_COLORS = [
  '#18181b',
  '#474642',
  '#8f744b',
  '#6b6b68',
  '#a5a299',
  '#cbc7be',
  '#e0ddd5',
]

export function OwnerSummaryBudgetPage({
  ctx,
  model,
  no,
  total,
}: {
  ctx: DeckCtx
  model: OwnerDeckModel
  no: number
  total: number
}) {
  const { deck, budgetBuckets, topFourChecklist, designPrinciples } = model
  const totalPriced = budgetBuckets.reduce((s, b) => s + toCents(b.amount), 0) / 100

  return (
    <OwnerSlide
      anchorId={OWNER_ANCHORS.summary}
      model={model}
      chapterLabel="保障 · 预算与开工"
      no={no}
      total={total}
      name="安全避坑 · 预算分布与开工备忘"
    >
      <OwnerChapterHeader
        no={no}
        title="底层保障与预算分布"
        subtitle={
          topFourChecklist.length > 0
            ? `看清入住前的 4 项基础保障、预算投向，以及开工前交予工长的 ${topFourChecklist.length} 条备忘`
            : '看清入住前的 4 项基础保障，以及每一笔真实预算投向'
        }
        meta={`${model.roomStories.length} 间 · ${model.floorCount} 层`}
      />

      <div
        data-slot="owner-summary-budget-page"
        className="flex min-h-0 flex-1 flex-col justify-between gap-[24px] overflow-hidden border-t border-[#e4e2dc] pt-[20px]"
      >
        {/* 上部双栏：左 4 条无框细横线编号保障 + 竖线 + 右财务报表级占比表 */}
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_1px_minmax(0,1fr)] gap-[44px]">
          {/* 上左：4 条无框细横线编号保障清单 */}
          <div
            data-slot="owner-principles-grid"
            className="flex min-h-0 flex-col justify-between divide-y divide-[#e4e2dc]"
          >
            {designPrinciples.map((p, idx) => (
              <article
                key={p.key}
                data-principle={p.key}
                className={cn('min-w-0', idx === 0 ? 'pb-[14px]' : 'py-[14px]')}
              >
                <div className="flex items-baseline justify-between gap-[12px]">
                  <div className="flex min-w-0 items-baseline gap-[10px]">
                    <span className="doc-numeral text-[12px] font-medium text-[#8f744b] tabular-nums">
                      {p.indexLabel}
                    </span>
                    <h3 className="truncate text-[15.5px] font-medium tracking-[-0.01em] text-[#18181b]">
                      {p.title}
                    </h3>
                  </div>
                  <span className="shrink-0 text-[10px] tracking-[0.06em] text-[#9a9892]">
                    {p.basisLabel}
                  </span>
                </div>
                <p className="mt-[6px] pl-[24px] text-[11.5px] leading-[1.58] text-[#6b6b68]">
                  {p.solution}
                </p>
                <p className="mt-[4px] pl-[24px] text-[11.5px] leading-[1.52] text-[#18181b]">
                  <span className="mr-[6px] text-[10px] tracking-[0.08em] text-[#8f744b]">
                    价值
                  </span>
                  {p.benefit}
                </p>
              </article>
            ))}
          </div>

          {/* 1px 建筑发丝竖线 */}
          <div className="h-full w-px bg-[#e4e2dc]" aria-hidden />

          {/* 上右：无框财务报表级预算分布 */}
          <div
            data-slot="owner-budget-breakdown"
            className="flex min-h-0 min-w-0 flex-col justify-between"
          >
            <div className="space-y-[22px]">
              <div className="flex items-end justify-between gap-[16px] border-b border-[#18181b] pb-[14px]">
                <div>
                  <p className="text-[11px] font-medium tracking-[0.14em] text-[#6b6b68]">
                    全案预算分布
                  </p>
                  <p className="mt-[4px] text-[10.5px] text-[#9a9892]">
                    {model.pendingLineCount > 0 && !model.allPendingZero
                      ? `公开零售参考价 · 另 ${model.pendingLineCount} 项待定价未计入占比`
                      : '按真实已定价设备实时汇总'}
                  </p>
                </div>
                <p
                  data-slot="owner-summary-total"
                  className={cn(
                    amountFont(ctx),
                    'text-[38px] leading-none font-light tracking-[-0.02em] text-[#18181b] tabular-nums',
                  )}
                >
                  {model.allPendingZero ? '待定价' : `¥${money(totalPriced)}`}
                </p>
              </div>

              {budgetBuckets.length > 0 ? (
                <div className="space-y-[20px]">
                  {/* 极细 4px 锐角堆叠比例条 */}
                  <div
                    role="img"
                    aria-label="预算占比条形图"
                    className="flex h-[4px] w-full overflow-hidden bg-[#eceae4]"
                  >
                    {budgetBuckets.map((b, idx) => (
                      <span
                        key={b.key}
                        title={`${b.label} ${b.percent.toFixed(1)}%`}
                        style={{
                          width: `${Math.max(b.percent, 1.5)}%`,
                          backgroundColor:
                            EDITORIAL_BUCKET_COLORS[idx % EDITORIAL_BUCKET_COLORS.length],
                        }}
                      />
                    ))}
                  </div>

                  {/* 财务报表级对齐占比行 */}
                  <div className="divide-y divide-[#eceae4]">
                    {budgetBuckets.map((b, idx) => {
                      const swatch = EDITORIAL_BUCKET_COLORS[idx % EDITORIAL_BUCKET_COLORS.length]
                      return (
                        <div
                          key={b.key}
                          data-budget-bucket={b.key}
                          className="flex items-baseline justify-between gap-[12px] py-[10px] text-[12px]"
                        >
                          <div className="flex min-w-0 items-baseline gap-[10px]">
                            <span
                              aria-hidden
                              className="inline-block size-[6px] shrink-0 translate-y-[-1px]"
                              style={{ backgroundColor: swatch }}
                            />
                            <span className="shrink-0 font-medium text-[#18181b]">{b.label}</span>
                            <span className="truncate text-[10.5px] text-[#9a9892]">{b.hint}</span>
                          </div>
                          <div className="doc-latin flex shrink-0 items-baseline gap-[14px] tabular-nums">
                            <span className="w-[46px] text-right text-[11px] text-[#6b6b68]">
                              {b.percent.toFixed(1)}%
                            </span>
                            <span className="w-[92px] text-right font-medium text-[#18181b]">
                              ¥{money(b.amount)}
                            </span>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              ) : (
                <div className="border-y border-[#e4e2dc] py-[32px] text-center text-[12px] text-[#9a9892]">
                  当前方案尚无已定价设备，前往「预算」页确认选型即可生成占比分析。
                </div>
              )}

              {deck.discount > 0 ? (
                <p className="text-[10.5px] text-[#6b6b68]">
                  另享方案优惠 -¥{money(deck.discount)}
                  ，折后实付见封面与报价单，上方板块为优惠前原额汇总。
                </p>
              ) : null}
            </div>

            {/* 网页端克制下划线文字链接（彻底告别突兀黑底大按钮，打印自动隐藏） */}
            <div className="flex items-baseline justify-between gap-[12px] border-t border-[#e4e2dc] pt-[12px]">
              <p className="text-[10.5px] text-[#9a9892]">逐件型号、单价与购买渠道收拢于报价单</p>
              <Link
                href={model.quoteDocumentHref}
                prefetch={false}
                data-slot="owner-open-paper-quote-link"
                className="inline-flex shrink-0 items-center gap-[3px] border-b border-[#18181b] pb-[2px] text-[11.5px] font-medium tracking-[0.02em] text-[#18181b] transition-colors hover:border-[#8f744b] hover:text-[#8f744b] print:hidden"
              >
                <span>查看完整 A4 纸面报价单</span>
                <ArrowUpRight className="size-[12px]" aria-hidden />
              </Link>
            </div>
          </div>
        </div>

        {/* 下部：通栏极细横线隔开的 4 列无框印刷体工长备忘（0 条时隐藏） */}
        {topFourChecklist.length > 0 ? (
          <section
            aria-label={`开工前给工长的 ${topFourChecklist.length} 条备忘`}
            data-slot="owner-top-four-checklist"
            className="shrink-0 space-y-[12px] border-t border-[#e4e2dc] pt-[16px]"
          >
            <div className="flex items-baseline justify-between">
              <h3 className="text-[11px] font-semibold tracking-[0.14em] text-[#8f744b]">
                开工前给工长的 {topFourChecklist.length} 条备忘
              </h3>
              <span className="text-[10px] tracking-[0.04em] text-[#9a9892]">
                按本屋实有设备自动筛选
              </span>
            </div>
            <div className="grid grid-cols-4 gap-[28px]">
              {topFourChecklist.map((r, i) => (
                <div
                  key={r.id}
                  data-checklist-item={r.id}
                  className="flex min-w-0 flex-col gap-[5px]"
                >
                  <div className="flex items-baseline justify-between gap-[8px] border-b border-[#eceae4] pb-[4px]">
                    <span className="doc-numeral text-[12px] font-medium text-[#8f744b] tabular-nums">
                      {pad(i + 1)}
                    </span>
                    <span className="text-[10px] tracking-[0.06em] text-[#9a9892]">{r.phase}</span>
                  </div>
                  <p className="pt-[2px] text-[12px] leading-[1.38] font-semibold text-[#18181b]">
                    {r.title}
                  </p>
                  <p className="line-clamp-3 text-[10.5px] leading-[1.52] text-[#6b6b68]">
                    {r.detail}
                  </p>
                </div>
              ))}
            </div>
          </section>
        ) : null}
      </div>
    </OwnerSlide>
  )
}
