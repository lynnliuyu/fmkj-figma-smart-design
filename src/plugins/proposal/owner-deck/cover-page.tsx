/* eslint-disable @next/next/no-img-element -- 方案书导出 PDF 与打印须使用同源 <img> 确保完整内嵌 */
/**
 * P01 · 跨页全高出血精装画册封面（Issue #894）：
 * - 右半整面 50%（720×960）从顶到底全高出血高定客厅实景大图（无框、无圆角、无贴片、零叠字）；
 * - 左半画廊暖白 `#fdfcfa` 大留白纸面：极简眉标 → 建筑感大标题 + 一句话生活副题 → 2 条极细横线排开的 4 项无框文字亮点 → 底部参考总预算 + 无框两列精简目录。
 */
import { cn } from '@/lib/utils'

import { pad, yuanShort } from '../deck/model'
import { amountFont, type DeckCtx } from '../deck/parts'
import { OwnerPageNumber, OwnerSlide } from './chrome'
import { OWNER_ANCHORS } from './label-utils'
import type { OwnerDeckModel } from './model'
import { PROPOSAL_SCENES } from './scene-assets'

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
  const totalBudgetLabel = model.allPendingZero ? '待定价' : yuanShort(deck.finalAmount)
  const coverMeta = [model.layoutSummary, model.platformText].filter(Boolean).join(' · ')
  const tocTwoCol = model.tocEntries.length >= 5

  return (
    <OwnerSlide
      anchorId={OWNER_ANCHORS.cover}
      model={model}
      no={no}
      total={total}
      name="01 封面与方案总览"
      cover
    >
      <div className="grid size-full grid-cols-2">
        {/* 左半 50%（720×960）：画廊暖白大留白出版封面 */}
        <div className="flex min-h-0 flex-col justify-between px-[64px] pt-[46px] pb-[34px]">
          {/* 极简眉标 */}
          <header className="flex shrink-0 items-center justify-between border-b border-[#e4e2dc] pb-[14px]">
            <p className="doc-latin text-[10px] font-medium tracking-[0.3em] text-[#6b6b68]">
              繁梦空间 · EEVEE
            </p>
            <p className="doc-latin text-[10.5px] tracking-[0.1em] text-[#9a9892] tabular-nums">
              {deck.date}
            </p>
          </header>

          {/* 中上：标题 + 一句话生活副题 */}
          <div className="my-auto space-y-[34px]">
            <div className="space-y-[14px]">
              <p className="text-[11px] font-medium tracking-[0.18em] text-[#8f744b]">
                全屋智能设计提案
                {coverMeta ? <span className="ml-[10px] text-[#9a9892]">/ {coverMeta}</span> : null}
              </p>
              <h1 className="doc-display text-[52px] leading-[1.08] font-medium tracking-[-0.03em] text-[#18181b] wrap-anywhere">
                {model.projectName}
              </h1>
              <p className="max-w-[592px] text-[13.5px] leading-[1.72] text-[#6b6b68]">
                {model.oneLiner}
              </p>
            </div>

            {/* 2 条极细横线排开的 4 项精炼文字亮点（零方框、零图标胶囊！） */}
            <div
              data-slot="owner-value-pillars"
              className="grid grid-cols-2 gap-x-[34px] border-t border-[#e4e2dc]"
            >
              {model.valuePillars.map((p, idx) => (
                <article
                  key={p.key}
                  data-value-pillar={p.key}
                  className={cn('flex flex-col gap-[6px] border-b border-[#e4e2dc] py-[16px]')}
                >
                  <div className="flex items-baseline justify-between gap-[8px]">
                    <div className="flex items-baseline gap-[8px]">
                      <span className="doc-numeral text-[11px] font-medium text-[#8f744b] tabular-nums">
                        {pad(idx + 1)}
                      </span>
                      <h2 className="text-[13px] font-semibold tracking-[0.02em] text-[#18181b]">
                        {p.title}
                      </h2>
                    </div>
                    <span className="doc-latin shrink-0 text-[10px] tracking-[0.04em] text-[#9a9892] tabular-nums">
                      {p.footprint}
                    </span>
                  </div>
                  <p className="text-[12.5px] leading-[1.45] font-medium text-[#18181b]">
                    {p.headline}
                  </p>
                  <p className="line-clamp-2 text-[11px] leading-[1.58] text-[#6b6b68]">
                    {p.detail}
                  </p>
                </article>
              ))}
            </div>
          </div>

          {/* 底部：无框参考总预算 + 无框两列精简目录 */}
          <div className="shrink-0 space-y-[18px]">
            <div className="flex items-end justify-between gap-[16px] border-b border-[#e4e2dc] pb-[14px]">
              <div>
                <p className="text-[10.5px] font-medium tracking-[0.14em] text-[#6b6b68]">
                  全案参考预算
                </p>
                <p className="mt-[4px] text-[10.5px] text-[#9a9892]">
                  {model.pendingLineCount > 0 && !model.allPendingZero
                    ? `另含 ${model.pendingLineCount} 项待定价 · 明细见「预算」页报价单`
                    : `共 ${model.pointCount} 处实有设备 · 报价明细见「预算」页`}
                </p>
              </div>
              <p
                className={cn(
                  amountFont(ctx),
                  'text-[38px] leading-none font-light tracking-[-0.02em] text-[#18181b] tabular-nums',
                )}
              >
                {totalBudgetLabel}
              </p>
            </div>

            {model.tocEntries.length > 0 ? (
              <nav aria-label="方案目录" data-slot="owner-cover-toc" className="space-y-[8px]">
                <p className="doc-latin text-[9.5px] font-medium tracking-[0.26em] text-[#9a9892]">
                  目录 · 共 {total} 页
                </p>
                <div
                  className={cn(
                    'grid gap-x-[28px] gap-y-[3px]',
                    tocTwoCol ? 'grid-cols-2' : 'grid-cols-1',
                  )}
                >
                  {model.tocEntries.map((entry) => (
                    <a
                      key={`${entry.pageNo}-${entry.anchorId}`}
                      href={`#${entry.anchorId}`}
                      className="group flex min-w-0 items-baseline justify-between gap-[10px] border-b border-[#eceae4] py-[4.5px] text-[11px] hover:border-[#8f744b] print:pointer-events-none"
                    >
                      <span className="truncate text-[#18181b] group-hover:text-[#8f744b]">
                        {entry.label}
                      </span>
                      <span className="doc-latin shrink-0 text-[10px] tracking-[0.06em] text-[#9a9892] tabular-nums group-hover:text-[#8f744b]">
                        P{pad(entry.pageNo)}
                      </span>
                    </a>
                  ))}
                </div>
              </nav>
            ) : null}

            <footer className="flex items-center justify-between pt-[6px] text-[10px] tracking-[0.04em] text-[#9a9892]">
              <span>本画册基于真实户型与配置编排 · 实景图作氛围参考</span>
              <OwnerPageNumber no={no} total={total} />
            </footer>
          </div>
        </div>

        {/* 右半 50%（720×960）：从顶到底全高出血实景大图（零框、零圆角、零贴片、零叠字！） */}
        <div
          data-slot="owner-cover-bleed-photo"
          className="relative size-full overflow-hidden bg-[#ebe7df]"
        >
          <img
            src={PROPOSAL_SCENES.livingDay}
            alt="现代客厅居家氛围实景参考"
            loading="eager"
            decoding="sync"
            className="size-full object-cover object-[42%_center]"
          />
        </div>
      </div>
    </OwnerSlide>
  )
}
