/**
 * P01 高定杂志级封面页（Issue #885）：
 * - 大留白编辑风排版，彻底去除 `SMART HOME 2D BLUEPRINT & BUDGET`、`4 套 2D 分品类专图`、后台勾选提示与 `通用智能方案`；
 * - 右侧大画幅 2D 真实户型预览 + 可点击平滑直跳目录（打印自动静默）。
 */
import { cn } from '@/lib/utils'

import { pad, yuanShort } from '../deck/model'
import { amountFont, type DeckCtx } from '../deck/parts'
import { OwnerPageNumber, OwnerSlide } from './chrome'
import { OWNER_ANCHORS } from './label-utils'
import type { OwnerDeckModel } from './model'
import { OwnerPlanSvg } from './plan-svg'

export function OwnerCoverPage({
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
  const { deck } = model
  const coverSheet = model.overviewSheets[0] ?? null
  const totalBudgetLabel = model.allPendingZero ? '待定价' : yuanShort(deck.finalAmount)
  const coverMeta = [model.layoutSummary, model.platformText].filter(Boolean).join(' · ')

  return (
    <OwnerSlide
      anchorId={OWNER_ANCHORS.cover}
      model={model}
      no={no}
      total={total}
      name="01 方案封面"
      cover
    >
      <div className="relative flex size-full flex-col justify-between px-[68px] pt-[46px] pb-[38px]">
        {/* 极简顶栏：纯文字建筑画册落款 + 日期 */}
        <header className="flex items-center justify-between border-b border-[#e5e7eb] pb-[16px]">
          <p className="doc-latin text-[10.5px] font-medium tracking-[0.28em] text-[#334155]">
            繁梦空间 · EEVEE
          </p>
          <p className="doc-latin text-[11px] tracking-[0.06em] text-[#64748b] tabular-nums">
            {deck.date}
          </p>
        </header>

        {/* 主体双栏：左杂志大留白标题与核心指标 + 右大画幅户型图与可点击目录 */}
        <div className="my-auto grid grid-cols-[minmax(0,1fr)_568px] items-center gap-[64px]">
          <div className="min-w-0 space-y-[32px]">
            <div className="space-y-[14px]">
              <p className="text-[12.5px] font-medium tracking-[0.14em] text-[#64748b]">
                全屋智能设计方案书
                {coverMeta ? <span className="ml-[10px] text-[#94a3b8]">/ {coverMeta}</span> : null}
              </p>
              <h1 className="doc-display text-[56px] leading-[1.1] font-semibold tracking-[-0.035em] text-[#111318] wrap-anywhere">
                {model.projectName}
              </h1>
            </div>

            {/* 极简三栏数字条 */}
            <div className="grid grid-cols-3 divide-x divide-[#e5e7eb] border-y border-[#e5e7eb] py-[22px]">
              <div className="pr-[22px]">
                <p className="text-[11px] tracking-[0.04em] text-[#64748b]">点位布置</p>
                <p
                  className={cn(
                    amountFont(ctx),
                    'mt-[8px] text-[36px] leading-none font-light text-[#111318] tabular-nums',
                  )}
                >
                  {model.pointCount}
                  <span className="doc-body ml-[5px] text-[12.5px] font-normal text-[#64748b]">
                    点
                  </span>
                </p>
              </div>
              <div className="px-[22px]">
                <p className="text-[11px] tracking-[0.04em] text-[#64748b]">覆盖品类</p>
                <p
                  className={cn(
                    amountFont(ctx),
                    'mt-[8px] text-[36px] leading-none font-light text-[#111318] tabular-nums',
                  )}
                >
                  {model.categoryPills.length}
                  <span className="doc-body ml-[5px] text-[12.5px] font-normal text-[#64748b]">
                    类
                  </span>
                </p>
              </div>
              <div className="pl-[22px]">
                <p className="text-[11px] tracking-[0.04em] text-[#64748b]">参考总价</p>
                <p
                  className={cn(
                    amountFont(ctx),
                    'mt-[8px] truncate text-[36px] leading-none font-light text-[#111318] tabular-nums',
                  )}
                >
                  {totalBudgetLabel}
                </p>
                {model.pendingLineCount > 0 && !model.allPendingZero ? (
                  <p className="mt-[6px] text-[10.5px] text-[#64748b] tabular-nums">
                    另 {model.pendingLineCount} 项待定价
                  </p>
                ) : null}
              </div>
            </div>

            {/* 实有品类精简标签（零后台操作说明词） */}
            {model.categoryPills.length > 0 ? (
              <div className="flex flex-wrap gap-[8px]" data-slot="owner-cover-categories">
                {model.categoryPills.map((cat) => (
                  <span
                    key={cat.slug}
                    className="inline-flex items-center gap-[6px] rounded-full bg-[#f8fafc] px-[12px] py-[6px] text-[11.5px] text-[#334155] ring-1 ring-[#e2e8f0] tabular-nums"
                  >
                    <span
                      aria-hidden
                      className="size-[6.5px] rounded-full"
                      style={{ backgroundColor: cat.color }}
                    />
                    <span>{cat.label}</span>
                    <span className="doc-latin text-[#64748b]">×{cat.count}</span>
                  </span>
                ))}
              </div>
            ) : null}

            {/* 方案目录：网页端支持平滑点击跳转对应页，打印态纯静态 */}
            {model.tocEntries.length > 0 ? (
              <nav
                aria-label="方案目录"
                data-slot="owner-cover-toc"
                className="space-y-[10px] pt-[6px]"
              >
                <p className="doc-latin text-[10px] font-medium tracking-[0.24em] text-[#94a3b8]">
                  目录 · 共 {total} 页
                </p>
                <div className="grid grid-cols-2 gap-x-[28px] gap-y-[6px]">
                  {model.tocEntries.map((entry) => (
                    <a
                      key={`${entry.pageNo}-${entry.label}`}
                      href={`#${entry.anchorId}`}
                      className="group flex items-baseline justify-between gap-[10px] border-b border-[#f1f5f9] py-[5px] text-[12px] transition-colors hover:border-[#cbd5e1] print:pointer-events-none"
                    >
                      <span className="truncate text-[#1e293b] transition-colors group-hover:text-[#0f172a]">
                        {entry.label}
                      </span>
                      <span className="doc-latin shrink-0 text-[10.5px] text-[#94a3b8] tabular-nums group-hover:text-[#475569]">
                        P{pad(entry.pageNo)}
                      </span>
                    </a>
                  ))}
                </div>
              </nav>
            ) : null}
          </div>

          {/* 右侧：大画幅建筑平面缩略图框 */}
          <div className="flex flex-col gap-[12px]">
            <div className="overflow-hidden rounded-[16px] border border-[#e5e7eb] bg-[#fafafa] p-[18px]">
              <div className="overflow-hidden rounded-[10px] bg-white">
                {coverSheet ? (
                  <OwnerPlanSvg
                    sheet={coverSheet.sheet}
                    points={coverSheet.points}
                    areas={coverSheet.areas}
                    width={530}
                    height={460}
                    markerSizePx={
                      coverSheet.points.length > 60
                        ? 15
                        : coverSheet.points.length > 36
                          ? 16
                          : coverSheet.points.length > 22
                            ? 17
                            : 18
                    }
                    idPrefix="owner-cover-preview"
                    showRoomLabels={false}
                  />
                ) : (
                  <div className="flex h-[460px] items-center justify-center bg-[#f8fafc] text-[13px] text-[#94a3b8]">
                    完成户型布置后呈现全屋平面图
                  </div>
                )}
              </div>
            </div>
            <div className="flex items-center justify-between px-[4px] text-[11px] text-[#64748b]">
              <span>{coverSheet ? coverSheet.sheet.name : '全屋平面示意'}</span>
              <span className="doc-latin tabular-nums">
                {model.floorCount} 层 · {model.pointCount} 点位
              </span>
            </div>
          </div>
        </div>

        {/* 对称简洁页脚 */}
        <footer className="flex items-center justify-between border-t border-[#e5e7eb] pt-[14px] text-[10.5px] text-[#64748b]">
          <p>按本屋实有点位与公开零售参考价汇总 · 尺寸以现场实测为准</p>
          <OwnerPageNumber no={no} total={total} />
        </footer>
      </div>
    </OwnerSlide>
  )
}
