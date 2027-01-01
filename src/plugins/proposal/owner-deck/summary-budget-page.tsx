/**
 * 末页 · 全屋总览 · 预算花在刀刃上 & 开工最该盯紧的 4 件事（Issue #890）：
 * - 上左（~54% 宽）：干净清爽的全屋 2D 空间布局总图（无满屏编号、无双房名压墙）；
 * - 上右（~46% 宽）：预算结构占比条（严格守恒 === 真实设备总价）+ 参考总价 +
 *   网页直达「查看完整 A4 纸面报价单 →」（打印自动隐藏）；
 * - 下部：精炼 4 条大白话开工必盯清单，告别 9 格工程文字墙。
 */
import Link from 'next/link'
import { ArrowUpRight } from 'lucide-react'

import { cn } from '@/lib/utils'

import { money, pad } from '../deck/model'
import { amountFont, type DeckCtx } from '../deck/parts'
import { OwnerChapterHeader, OwnerSlide } from './chrome'
import { OWNER_ANCHORS } from './label-utils'
import type { OwnerDeckModel } from './model'
import { OwnerPlanSvg } from './plan-svg'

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
  const { deck, budgetBuckets, topFourChecklist } = model
  const overviewSheet = model.overviewSheets[0] ?? null
  const totalPriced = budgetBuckets.reduce((s, b) => s + Math.round(b.amount * 100 + 1e-9), 0) / 100

  return (
    <OwnerSlide
      anchorId={OWNER_ANCHORS.summary}
      model={model}
      chapterLabel="预算与开工清单"
      no={no}
      total={total}
      name="全屋总览 · 预算花在刀刃上与开工清单"
    >
      <OwnerChapterHeader
        no={no}
        title="全屋总览 · 预算花在刀刃上"
        subtitle={
          topFourChecklist.length > 0
            ? `一眼看清全屋怎么布局、钱花在哪些地方，以及装修开工前最该发给工长盯紧的 ${topFourChecklist.length} 件事`
            : '一眼看清全屋怎么布局，以及钱花在哪些地方'
        }
        meta={`${model.roomStories.length} 间 · ${model.floorCount} 层`}
      />

      <div
        data-slot="owner-summary-budget-page"
        className="flex min-h-0 flex-1 flex-col gap-[20px] overflow-hidden"
      >
        {/* 上部双栏：54% 清爽总图 + 46% 预算占比条与直达纸面报价单按钮 */}
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,54fr)_minmax(0,46fr)] gap-[22px]">
          {/* 左：清爽无编码噪音的全屋总图 */}
          <div className="flex min-w-0 flex-col gap-[8px]">
            <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-[16px] border border-[#e5e7eb] bg-white p-[14px]">
              {overviewSheet ? (
                <OwnerPlanSvg
                  sheet={overviewSheet.sheet}
                  points={overviewSheet.points}
                  areas={overviewSheet.areas}
                  width={660}
                  height={430}
                  markerSizePx={overviewSheet.points.length > 56 ? 19 : 22}
                  idPrefix="owner-summary-overview"
                  showCodes={false}
                />
              ) : (
                <p className="text-[13px] text-[#94a3b8]">完成户型布置后呈现全屋布局总图</p>
              )}
            </div>
            <div className="flex items-center justify-between px-[4px] text-[10.5px] text-[#64748b]">
              <span>
                {overviewSheet ? overviewSheet.sheet.name : '全屋布局'}
                {model.overviewSheets.length > 1
                  ? `（共 ${model.overviewSheets.length} 层，其余楼层详见「点位」页）`
                  : ''}
              </span>
              <span>点位调整详见「点位」页</span>
            </div>
          </div>

          {/* 右：预算花在刀刃上 */}
          <div
            data-slot="owner-budget-breakdown"
            className="flex min-w-0 flex-col justify-between rounded-[16px] border border-[#e5e7eb] bg-[#fafafa] p-[24px]"
          >
            <div className="space-y-[16px]">
              <div className="flex items-end justify-between gap-[16px] border-b border-[#e5e7eb] pb-[14px]">
                <div>
                  <p className="text-[11px] font-medium tracking-[0.06em] text-[#64748b]">
                    预算花在刀刃上
                  </p>
                  <p className="mt-[4px] text-[11px] text-[#94a3b8]">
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
                  {model.allPendingZero ? '待定价' : `¥${money(deck.finalAmount)}`}
                </p>
              </div>

              {/* 堆叠比例色带 */}
              {budgetBuckets.length > 0 && totalPriced > 0 ? (
                <div className="space-y-[14px]">
                  <div
                    data-slot="owner-budget-bar"
                    className="flex h-[12px] w-full overflow-hidden rounded-full bg-[#e2e8f0]"
                  >
                    {budgetBuckets.map((b) => (
                      <div
                        key={b.key}
                        style={{
                          width: `${(b.amount / totalPriced) * 100}%`,
                          backgroundColor: b.color,
                        }}
                        title={`${b.label} ${b.percent}%`}
                      />
                    ))}
                  </div>

                  {/* 各板块金额与占比行 */}
                  <div className="space-y-[9px]">
                    {budgetBuckets.map((b) => (
                      <div
                        key={b.key}
                        data-budget-bucket={b.key}
                        data-bucket-amount={b.amount.toFixed(2)}
                        className="flex items-center justify-between gap-[12px] text-[12px]"
                      >
                        <div className="flex min-w-0 items-center gap-[9px]">
                          <span
                            aria-hidden
                            className="size-[9px] shrink-0 rounded-full"
                            style={{ backgroundColor: b.color }}
                          />
                          <span className="font-medium text-[#111318]">{b.label}</span>
                          <span className="truncate text-[10.5px] text-[#94a3b8]">{b.hint}</span>
                        </div>
                        <div className="doc-latin flex shrink-0 items-baseline gap-[10px] tabular-nums">
                          <span className="text-[11px] text-[#64748b]">
                            {b.percent.toFixed(1)}%
                          </span>
                          <span className="w-[84px] text-right font-semibold text-[#111318]">
                            ¥{money(b.amount)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="rounded-[12px] border border-dashed border-[#cbd5e1] bg-white px-[16px] py-[28px] text-center text-[12.5px] text-[#64748b]">
                  当前方案尚无已定价设备，前往「预算」页确认选型即可实时生成占比分析。
                </div>
              )}

              {deck.discount > 0 ? (
                <p className="text-[11px] text-[#64748b]">
                  注：已含方案优惠 -¥{money(deck.discount)}，上方板块为优惠前原额汇总。
                </p>
              ) : null}
            </div>

            {/* 网页端直达 A4 纸面报价单按钮（打印自动隐藏） */}
            <div className="mt-[14px] flex items-center justify-between gap-[12px] border-t border-[#e5e7eb] pt-[14px]">
              <p className="text-[11px] text-[#64748b]">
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
            className="shrink-0 space-y-[10px]"
          >
            <div className="flex items-baseline justify-between">
              <h3 className="text-[14px] font-semibold tracking-[-0.01em] text-[#111318]">
                开工最该发给工长盯紧的 {topFourChecklist.length} 件事
              </h3>
              <span className="text-[11px] text-[#64748b]">按本屋实有设备动态筛选</span>
            </div>
            <div className="grid grid-cols-4 gap-[14px]">
              {topFourChecklist.map((r, i) => (
                <div
                  key={r.id}
                  data-checklist-item={r.id}
                  className="flex min-w-0 flex-col gap-[6px] rounded-[12px] border border-[#e5e7eb] bg-[#fafafa] px-[16px] py-[13px]"
                >
                  <div className="flex items-center justify-between gap-[6px]">
                    <span className="doc-numeral text-[14px] font-semibold text-[#111318] tabular-nums">
                      {pad(i + 1)}
                    </span>
                    <span className="rounded-full bg-white px-[7px] py-[1.5px] text-[10px] font-medium text-[#475569] ring-1 ring-[#e2e8f0]">
                      {r.phase}
                    </span>
                  </div>
                  <p className="text-[12.5px] leading-[1.35] font-semibold text-[#111318]">
                    {r.title}
                  </p>
                  <p className="line-clamp-3 text-[11px] leading-[1.52] text-[#64748b]">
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
