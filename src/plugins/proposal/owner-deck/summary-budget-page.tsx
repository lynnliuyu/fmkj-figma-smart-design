/**
 * 末页 · Keynote 极简财务画布 + 工长交代石膏台座（Issue #898，对齐 direction-c c-04-budget）：
 * - 顶部超大轻字重参考总价（严格按分 `toCents` 守恒）+ 右侧凝练真实口径说明；
 * - 石墨—矿石松绿渐变分段比例色带（6px 高，4px 呼吸间距）；
 * - 下左细发丝线账本 + 克制下划线「查看完整 A4 纸面报价单 ↗」（打印自动隐藏）；
 * - 下右 `#f6f7f8` 无框石膏台座「给工长的 N 句交代」（0 条提醒时优雅切换为「底层保障」）。
 */
import Link from 'next/link'
import { ArrowUpRight } from 'lucide-react'

import { cn } from '@/lib/utils'

import { money, yuanShort } from '../deck/model'
import { amountFont, type DeckCtx } from '../deck/parts'
import { OwnerSlide } from './chrome'
import { OWNER_ANCHORS } from './label-utils'
import type { OwnerDeckModel } from './model'
import { toCents } from './story-model'

/** Direction C 石墨 → 矿石松绿 → 冷雾灰克制色阶 */
const GALLERY_RIBBON_COLORS = [
  '#141414',
  '#2c3d39',
  '#566662',
  '#84908d',
  '#b3bcba',
  '#d8dddd',
  '#e6e8eb',
]

const CN_COUNT = ['零', '一', '两', '三', '四', '五', '六']

function extractAreaLabel(model: OwnerDeckModel): string | null {
  for (const text of [model.layoutSummary, model.projectName]) {
    const m = text?.match(/(\d+(?:\.\d+)?)\s*(?:㎡|m²|平)/i)
    if (m) return `${m[1]}㎡`
  }
  return null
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
  const areaLabel = extractAreaLabel(model)
  const eyebrow = [areaLabel ? `${areaLabel} 全案透明预算` : '全案透明预算', model.platformText]
    .filter(Boolean)
    .join(' · ')
  const hasChecklist = topFourChecklist.length > 0
  const checklistHeading = `给工长的${CN_COUNT[topFourChecklist.length] ?? topFourChecklist.length}句交代`

  return (
    <OwnerSlide
      anchorId={OWNER_ANCHORS.summary}
      model={model}
      chapterLabel="预算与开工"
      no={no}
      total={total}
      name="全案预算与开工交代"
      className="px-[64px] pt-[52px] pb-[64px]"
    >
      <div
        data-slot="owner-summary-budget-page"
        className="flex min-h-0 flex-1 flex-col overflow-hidden"
      >
        {/* 顶部：超大轻字重总价 + 右侧事实说明 */}
        <div className="flex shrink-0 items-end justify-between gap-[40px] pb-[24px]">
          <div className="space-y-[10px]">
            <p className="text-[11.5px] font-normal tracking-[0.16em] text-[#2c3d39]">{eyebrow}</p>
            <p
              data-slot="owner-summary-total"
              className={cn(
                amountFont(ctx),
                'text-[88px] leading-[0.9] font-extralight tracking-[-0.04em] text-[#141414] tabular-nums',
              )}
            >
              {model.allPendingZero ? '待定价' : yuanShort(totalPriced)}
            </p>
          </div>
          <p className="max-w-[520px] text-right text-[14px] leading-[1.68] font-light text-[#5a5f66]">
            覆盖全屋 {model.roomStories.length} 间房、{model.pointCount} 处定制点位的在售设备预算。
            {model.pendingLineCount > 0 && !model.allPendingZero ? (
              <>
                <br />
                另含 {model.pendingLineCount} 项待定价按现场选配未计入
                {deck.discount > 0 ? `，另有方案优惠 -¥${money(deck.discount)}` : ''}。
              </>
            ) : deck.discount > 0 ? (
              <>
                <br />
                另有方案优惠 -¥${money(deck.discount)}，折后实付见封面与报价单。
              </>
            ) : null}
          </p>
        </div>

        {/* 6px 分段比例色带 */}
        <div
          role="img"
          aria-label="预算构成色带"
          className="mb-[34px] flex h-[6px] w-full shrink-0 gap-[4px] bg-transparent"
        >
          {budgetBuckets.length > 0 ? (
            budgetBuckets.map((b, idx) => (
              <span
                key={b.key}
                title={`${b.label} ${b.percent.toFixed(1)}%`}
                style={{
                  width: `${Math.max(b.percent, 1.5)}%`,
                  backgroundColor: GALLERY_RIBBON_COLORS[idx % GALLERY_RIBBON_COLORS.length],
                }}
                className="block h-full"
              />
            ))
          ) : (
            <span className="block h-full w-full bg-[#e6e8eb]" />
          )}
        </div>

        {/* 下部双栏：左发丝线账本 + 右冷调雪花石膏无框台座 */}
        <div className="grid min-h-0 flex-1 grid-cols-[1.12fr_0.88fr] gap-[58px] overflow-hidden">
          {/* 左：发丝线财务账本 + A4 纸面报价单入口 */}
          <div
            data-slot="owner-budget-breakdown"
            className="flex min-h-0 min-w-0 flex-col justify-between"
          >
            {budgetBuckets.length > 0 ? (
              <div className="flex min-h-0 flex-1 flex-col justify-start">
                {budgetBuckets.map((b, idx) => {
                  const swatch = GALLERY_RIBBON_COLORS[idx % GALLERY_RIBBON_COLORS.length]
                  return (
                    <div
                      key={b.key}
                      data-budget-bucket={b.key}
                      className={cn(
                        'grid grid-cols-[136px_minmax(0,1fr)_58px_108px] items-center gap-[12px] border-b border-[#e6e8eb] py-[16px]',
                        idx === 0 && 'border-t border-[#e6e8eb]',
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-[10px] text-[15px] font-normal text-[#141414]">
                        <i
                          aria-hidden
                          className="inline-block size-[8px] shrink-0 rounded-full"
                          style={{ backgroundColor: swatch }}
                        />
                        <span className="truncate">{b.label}</span>
                      </div>
                      <span className="truncate text-[12.5px] font-light text-[#5a5f66]">
                        {b.hint}
                      </span>
                      <span className="doc-latin text-right text-[12.5px] font-light text-[#8c929a] tabular-nums">
                        {b.percent.toFixed(1)}%
                      </span>
                      <span className="doc-latin text-right text-[18px] font-normal text-[#141414] tabular-nums">
                        {yuanShort(b.amount)}
                      </span>
                    </div>
                  )
                })}
              </div>
            ) : (
              <div className="flex flex-1 items-center justify-center border-y border-[#e6e8eb] text-[13px] font-light text-[#8c929a]">
                当前方案尚无已定价设备，前往「预算」页确认选型即可生成占比。
              </div>
            )}

            <div className="flex shrink-0 items-center justify-between pt-[16px]">
              <span className="text-[11px] font-light text-[#8c929a]">
                {deck.discount > 0 ? '上方各板块为优惠前原额汇总' : '清单价格以报价单确认版本为准'}
              </span>
              <Link
                href={model.quoteDocumentHref}
                prefetch={false}
                data-slot="owner-open-paper-quote-link"
                className="inline-flex shrink-0 items-center gap-[3px] border-b border-[#141414] pb-[2px] text-[12px] font-normal tracking-[0.02em] text-[#141414] transition-colors hover:border-[#2c3d39] hover:text-[#2c3d39] print:hidden"
              >
                <span>查看完整 A4 纸面报价单</span>
                <ArrowUpRight className="size-[13px]" aria-hidden />
              </Link>
            </div>
          </div>

          {/* 右：`#f6f7f8` 无框石膏台座（有工长备忘时呈现给工长的交代，0 条时呈现底层保障） */}
          {hasChecklist ? (
            <aside
              aria-label={checklistHeading}
              data-slot="owner-top-four-checklist"
              className="flex min-h-0 flex-col justify-between overflow-hidden bg-[#f6f7f8] px-[34px] py-[28px]"
            >
              <div className="shrink-0 space-y-[6px] pb-[14px]">
                <h3 className="text-[23px] font-light tracking-[-0.015em] text-[#141414]">
                  {checklistHeading}
                </h3>
                <p className="text-[12.5px] font-light text-[#5a5f66]">
                  水电与木工阶段一次预留到位，装完不走明线、后期免拆顶。
                </p>
              </div>
              <div className="flex min-h-0 flex-1 flex-col justify-evenly">
                {topFourChecklist.map((r) => (
                  <div
                    key={r.id}
                    data-checklist-item={r.id}
                    className="space-y-[4px] border-t border-[#e1e4e8] pt-[12px]"
                  >
                    <div className="flex items-baseline justify-between gap-[12px]">
                      <strong className="truncate text-[14.5px] font-medium text-[#141414]">
                        {r.title}
                      </strong>
                      <em className="shrink-0 text-[10.5px] font-normal tracking-[0.08em] text-[#2c3d39] not-italic">
                        {r.phase}
                      </em>
                    </div>
                    <p className="line-clamp-2 text-[12px] leading-[1.52] font-light text-[#5a5f66]">
                      {r.detail}
                    </p>
                  </div>
                ))}
              </div>
            </aside>
          ) : (
            <aside
              aria-label="底层保障"
              data-slot="owner-principles-grid"
              className="flex min-h-0 flex-col justify-between overflow-hidden bg-[#f6f7f8] px-[34px] py-[28px]"
            >
              <div className="shrink-0 space-y-[6px] pb-[14px]">
                <h3 className="text-[23px] font-light tracking-[-0.015em] text-[#141414]">
                  底层设计保障
                </h3>
                <p className="text-[12.5px] font-light text-[#5a5f66]">
                  从稳定运行到日常顺手，提前为你把关细节。
                </p>
              </div>
              <div className="flex min-h-0 flex-1 flex-col justify-evenly">
                {designPrinciples.map((p) => (
                  <div
                    key={p.key}
                    data-principle={p.key}
                    className="space-y-[4px] border-t border-[#e1e4e8] pt-[12px]"
                  >
                    <div className="flex items-baseline justify-between gap-[12px]">
                      <strong className="truncate text-[14.5px] font-medium text-[#141414]">
                        {p.title}
                      </strong>
                      <em className="shrink-0 text-[10.5px] font-normal tracking-[0.06em] text-[#2c3d39] not-italic">
                        {p.basisLabel}
                      </em>
                    </div>
                    <p className="line-clamp-2 text-[12px] leading-[1.52] font-light text-[#5a5f66]">
                      {p.benefit}
                    </p>
                  </div>
                ))}
              </div>
            </aside>
          )}
        </div>
      </div>
    </OwnerSlide>
  )
}
