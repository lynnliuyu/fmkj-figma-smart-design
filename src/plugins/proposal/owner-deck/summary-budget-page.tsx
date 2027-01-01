/**
 * 末页 · 安全避坑 · 预算花在刀刃上 & 开工最该盯紧的 4 件事（Issue #892 旗舰合璧版）：
 * - 上左：精炼 2×2「4 项看不见但最值钱的底层设计」（稳态/零门槛/安全预警/省钱避坑，零假承诺）；
 * - 上右：分币严格守恒预算占比条 + 动态 `hint`（零泄露未配设备）+ `查看完整 A4 纸面报价单 ↗`（打印自动隐藏）；
 * - 下部：按实有设备动态筛选的开工必盯清单（0 条时自动隐藏整段且副标题动态化）。
 */
import Link from 'next/link'
import { ArrowUpRight, ShieldCheck, Users, Wifi, Wrench, type LucideIcon } from 'lucide-react'

import { cn } from '@/lib/utils'

import { money, pad } from '../deck/model'
import { amountFont, type DeckCtx } from '../deck/parts'
import { OwnerChapterHeader, OwnerSlide } from './chrome'
import { OWNER_ANCHORS } from './label-utils'
import type { OwnerDeckModel } from './model'
import { toCents, type OwnerDesignPrinciple } from './story-model'

const PRINCIPLE_META: Record<OwnerDesignPrinciple['key'], { Icon: LucideIcon; tone: string }> = {
  stability: { Icon: Wifi, tone: 'bg-[#f1f5f9] text-[#0f172a] ring-[#cbd5e1]/80' },
  usability: { Icon: Users, tone: 'bg-[#eef2ff] text-[#4338ca] ring-[#c7d2fe]/80' },
  'safety-privacy': { Icon: ShieldCheck, tone: 'bg-[#f0fdfa] text-[#0f766e] ring-[#99f6e4]/80' },
  maintenance: { Icon: Wrench, tone: 'bg-[#fffbeb] text-[#b45309] ring-[#fde68a]/80' },
}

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
      chapterLabel="安全避坑 · 预算与开工"
      no={no}
      total={total}
      name="安全避坑 · 预算占比与开工清单"
    >
      <OwnerChapterHeader
        no={no}
        title="安全避坑 · 预算花在刀刃上"
        subtitle={
          topFourChecklist.length > 0
            ? `看懂底层 4 项保障、钱花在哪些板块，以及装修开工前最该发给工长盯紧的 ${topFourChecklist.length} 件事`
            : '看懂底层 4 项保障，以及钱花在哪些真实板块'
        }
        meta={`${model.roomStories.length} 间 · ${model.floorCount} 层`}
      />

      <div
        data-slot="owner-summary-budget-page"
        className="flex min-h-0 flex-1 flex-col gap-[16px] overflow-hidden"
      >
        {/* 上部双栏：52% 4 项底层安全避坑设计 + 48% 预算占比条与直达 A4 报价单按钮 */}
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,52fr)_minmax(0,48fr)] gap-[18px]">
          {/* 上左：精炼 2×2 4 项底层设计 */}
          <div
            data-slot="owner-principles-grid"
            className="grid min-h-0 grid-cols-2 grid-rows-2 gap-[12px]"
          >
            {designPrinciples.map((p) => {
              const { Icon, tone } = PRINCIPLE_META[p.key]
              return (
                <article
                  key={p.key}
                  data-principle={p.key}
                  className="flex min-h-0 min-w-0 flex-col justify-between gap-[10px] rounded-[14px] border border-[#e5e7eb] bg-[#fafafa] p-[16px]"
                >
                  <div className="space-y-[8px]">
                    <div className="flex items-start justify-between gap-[8px]">
                      <div className="flex min-w-0 items-center gap-[8px]">
                        <span
                          aria-hidden
                          className={cn(
                            'inline-flex size-[30px] shrink-0 items-center justify-center rounded-[9px] ring-1',
                            tone,
                          )}
                        >
                          <Icon className="size-[15px]" strokeWidth={1.85} />
                        </span>
                        <div className="min-w-0">
                          <p className="doc-latin text-[9px] font-semibold tracking-[0.14em] text-[#94a3b8] tabular-nums">
                            {p.indexLabel}
                          </p>
                          <h3 className="truncate text-[14.5px] leading-tight font-semibold tracking-[-0.015em] text-[#111318]">
                            {p.title}
                          </h3>
                        </div>
                      </div>
                      <span className="shrink-0 rounded-full bg-white px-[7px] py-[2px] text-[9.5px] font-medium text-[#475569] ring-1 ring-[#e2e8f0]">
                        {p.basisLabel}
                      </span>
                    </div>

                    <p className="line-clamp-3 text-[11px] leading-[1.52] text-[#475569]">
                      <span className="font-semibold text-[#111318]">方案做法：</span>
                      {p.solution}
                    </p>
                  </div>

                  <div className="rounded-[9px] border border-[#eceef2] bg-white px-[10px] py-[7px]">
                    <p className="line-clamp-2 text-[10.5px] leading-[1.45] text-[#1e293b]">
                      <span className="mr-[5px] font-semibold text-[#0f766e]">好处</span>
                      {p.benefit}
                    </p>
                  </div>
                </article>
              )
            })}
          </div>

          {/* 上右：分币严格守恒的预算占比条 + 直达纸面 A4 报价单按钮 */}
          <div
            data-slot="owner-budget-breakdown"
            className="flex min-h-0 min-w-0 flex-col justify-between rounded-[16px] border border-[#e5e7eb] bg-[#fafafa] p-[22px]"
          >
            <div className="space-y-[14px]">
              <div className="flex items-end justify-between gap-[14px] border-b border-[#e5e7eb] pb-[12px]">
                <div>
                  <p className="text-[11px] font-medium tracking-[0.06em] text-[#64748b]">
                    预算花在刀刃上
                  </p>
                  <p className="mt-[3px] text-[10.5px] text-[#94a3b8]">
                    {model.pendingLineCount > 0 && !model.allPendingZero
                      ? `公开零售参考价 · 另 ${model.pendingLineCount} 项待定价未计入占比`
                      : '按真实已定价设备实时汇总'}
                  </p>
                </div>
                <p
                  data-slot="owner-summary-total"
                  className={cn(
                    amountFont(ctx),
                    'text-[34px] leading-none font-light text-[#111318] tabular-nums',
                  )}
                >
                  {model.allPendingZero ? '待定价' : `¥${money(totalPriced)}`}
                </p>
              </div>

              {budgetBuckets.length > 0 ? (
                <div className="space-y-[13px]">
                  <div
                    role="img"
                    aria-label="预算占比条形图"
                    className="flex h-[13px] w-full overflow-hidden rounded-full bg-[#e5e7eb]"
                  >
                    {budgetBuckets.map((b) => (
                      <span
                        key={b.key}
                        title={`${b.label} ${b.percent.toFixed(1)}%`}
                        style={{
                          width: `${Math.max(b.percent, 1.5)}%`,
                          backgroundColor: b.color,
                        }}
                      />
                    ))}
                  </div>

                  <div className="space-y-[8px]">
                    {budgetBuckets.map((b) => (
                      <div
                        key={b.key}
                        data-budget-bucket={b.key}
                        className="flex items-center justify-between gap-[10px] text-[11.5px]"
                      >
                        <div className="flex min-w-0 items-center gap-[8px]">
                          <span
                            aria-hidden
                            className="size-[8px] shrink-0 rounded-full"
                            style={{ backgroundColor: b.color }}
                          />
                          <span className="shrink-0 font-medium text-[#111318]">{b.label}</span>
                          <span className="truncate text-[10px] text-[#94a3b8]">{b.hint}</span>
                        </div>
                        <div className="doc-latin flex shrink-0 items-baseline gap-[9px] tabular-nums">
                          <span className="text-[10.5px] text-[#64748b]">
                            {b.percent.toFixed(1)}%
                          </span>
                          <span className="w-[82px] text-right font-semibold text-[#111318]">
                            ¥{money(b.amount)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="rounded-[12px] border border-dashed border-[#cbd5e1] bg-white px-[16px] py-[28px] text-center text-[12px] text-[#64748b]">
                  当前方案尚无已定价设备，前往「预算」页确认选型即可实时生成占比分析。
                </div>
              )}

              {deck.discount > 0 ? (
                <p className="text-[10.5px] text-[#64748b]">
                  另享方案优惠 -¥{money(deck.discount)}
                  ，折后实付见封面与报价单，上方板块为优惠前原额汇总。
                </p>
              ) : null}
            </div>

            <div className="mt-[12px] flex items-center justify-between gap-[12px] border-t border-[#e5e7eb] pt-[12px]">
              <p className="text-[10.5px] text-[#64748b]">
                逐件型号、单价与京东/淘宝购买入口已收拢至报价单
              </p>
              <Link
                href={model.quoteDocumentHref}
                prefetch={false}
                data-slot="owner-open-paper-quote-link"
                className="inline-flex shrink-0 items-center gap-[5px] rounded-full bg-[#111318] px-[15px] py-[8px] text-[11.5px] font-medium text-white transition-opacity hover:opacity-90 print:hidden"
              >
                <span>查看完整 A4 纸面报价单</span>
                <ArrowUpRight className="size-[13px]" aria-hidden />
              </Link>
            </div>
          </div>
        </div>

        {/* 下部：精炼开工必盯清单（0 条时隐藏整段，避免空标题写 4 件事） */}
        {topFourChecklist.length > 0 ? (
          <section
            aria-label={`开工最该盯紧的 ${topFourChecklist.length} 件事`}
            data-slot="owner-top-four-checklist"
            className="shrink-0 space-y-[9px]"
          >
            <div className="flex items-baseline justify-between">
              <h3 className="text-[13.5px] font-semibold tracking-[-0.01em] text-[#111318]">
                开工最该发给工长盯紧的 {topFourChecklist.length} 件事
              </h3>
              <span className="text-[10.5px] text-[#64748b]">按本屋实有设备动态筛选</span>
            </div>
            <div className="grid grid-cols-4 gap-[13px]">
              {topFourChecklist.map((r, i) => (
                <div
                  key={r.id}
                  data-checklist-item={r.id}
                  className="flex min-w-0 flex-col gap-[5px] rounded-[12px] border border-[#e5e7eb] bg-[#fafafa] px-[15px] py-[12px]"
                >
                  <div className="flex items-center justify-between gap-[6px]">
                    <span className="doc-numeral text-[13.5px] font-semibold text-[#111318] tabular-nums">
                      {pad(i + 1)}
                    </span>
                    <span className="rounded-full bg-white px-[7px] py-[1.5px] text-[9.5px] font-medium text-[#475569] ring-1 ring-[#e2e8f0]">
                      {r.phase}
                    </span>
                  </div>
                  <p className="text-[12px] leading-[1.35] font-semibold text-[#111318]">
                    {r.title}
                  </p>
                  <p className="line-clamp-3 text-[10.5px] leading-[1.48] text-[#64748b]">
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
