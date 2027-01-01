/* eslint-disable @next/next/no-img-element -- 方案书导出 PDF 与打印须使用同源 <img> 确保完整内嵌 */
/**
 * P01 · 画廊级横幅出血精装封面（Issue #894 r2）：
 * - 上半：左留白标题/一句短语/参考预算 + 右 924×520（16:9 原生零裁切！）全幅出血客厅实景大图（无框、无圆角、无贴片、零叠字，沙发/电视/中控屏与开关 100% 完整入画）；
 * - 下半：细横线分隔，左 4 项极简编号亮点，右动态目录（>=14 项自动切 3 列防溢出 960px）。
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
  const tocThreeCol = model.tocEntries.length >= 14
  const tocTwoCol = model.tocEntries.length >= 5 && !tocThreeCol

  return (
    <OwnerSlide
      anchorId={OWNER_ANCHORS.cover}
      model={model}
      no={no}
      total={total}
      name="01 封面与方案总览"
      cover
    >
      <div className="flex size-full flex-col justify-between px-[64px] pt-[36px] pb-[28px]">
        {/* 极简眉标 */}
        <header className="flex shrink-0 items-center justify-between border-b border-[#e4e2dc] pb-[12px]">
          <p className="doc-latin text-[10px] font-medium tracking-[0.3em] text-[#6b6b68]">
            繁梦空间 · EEVEE
          </p>
          <p className="doc-latin text-[10.5px] tracking-[0.1em] text-[#9a9892] tabular-nums">
            {deck.date}
          </p>
        </header>

        {/* 上半跨页：左标题与总价 + 右 16:9 零裁切出血客厅实景大图 */}
        <div className="grid shrink-0 grid-cols-[minmax(0,1fr)_924px] items-stretch gap-[44px] py-[22px]">
          <div className="flex min-w-0 flex-col justify-between py-[8px]">
            <div className="space-y-[16px]">
              <p className="text-[11px] font-medium tracking-[0.18em] text-[#8f744b]">
                全屋智能提案
              </p>
              <h1 className="doc-display text-[46px] leading-[1.1] font-medium tracking-[-0.03em] text-[#18181b] wrap-anywhere">
                {model.projectName}
              </h1>
              {coverMeta ? (
                <p className="text-[12px] tracking-[0.06em] text-[#9a9892]">{coverMeta}</p>
              ) : null}
              <p className="pt-[4px] text-[13.5px] leading-[1.6] text-[#6b6b68]">
                {model.oneLiner}
              </p>
            </div>

            <div className="border-t border-[#e4e2dc] pt-[16px]">
              <p className="text-[10.5px] font-medium tracking-[0.14em] text-[#6b6b68]">
                全案参考预算
              </p>
              <p
                className={cn(
                  amountFont(ctx),
                  'mt-[6px] text-[42px] leading-none font-light tracking-[-0.02em] text-[#18181b] tabular-nums',
                )}
              >
                {totalBudgetLabel}
              </p>
              {model.pendingLineCount > 0 && !model.allPendingZero ? (
                <p className="mt-[6px] text-[10.5px] text-[#9a9892]">
                  另含 {model.pendingLineCount} 项待定价
                </p>
              ) : null}
            </div>
          </div>

          {/* 右侧 924×520（16:9 原生零裁切！）向右全幅出血，零框零贴片零叠字 */}
          <div
            data-slot="owner-cover-bleed-photo"
            className="-mr-[64px] h-[520px] w-[924px] shrink-0 overflow-hidden bg-[#ebe7df]"
          >
            <img
              src={PROPOSAL_SCENES.livingDay}
              alt="现代客厅居家实景"
              loading="eager"
              decoding="sync"
              className="size-full object-cover object-center"
            />
          </div>
        </div>

        {/* 下半跨页：细横线 + 左 4 项极简亮点 + 竖线 + 右动态目录 */}
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,52fr)_1px_minmax(0,48fr)] items-start gap-[40px] border-t border-[#e4e2dc] pt-[24px]">
          <div
            data-slot="owner-value-pillars"
            className="grid grid-cols-2 gap-x-[36px] gap-y-[18px]"
          >
            {model.valuePillars.map((p, idx) => (
              <article
                key={p.key}
                data-value-pillar={p.key}
                className="flex flex-col gap-[4px] border-b border-[#eceae4] pb-[12px]"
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
                  <span className="doc-latin shrink-0 text-[10px] text-[#9a9892] tabular-nums">
                    {p.footprint}
                  </span>
                </div>
                <p className="text-[12.5px] font-medium text-[#18181b]">{p.headline}</p>
                <p className="truncate text-[11px] text-[#6b6b68]">{p.detail}</p>
              </article>
            ))}
          </div>

          <div className="h-full w-px bg-[#e4e2dc]" aria-hidden />

          {model.tocEntries.length > 0 ? (
            <nav aria-label="方案目录" data-slot="owner-cover-toc" className="space-y-[10px]">
              <p className="doc-latin text-[9.5px] font-medium tracking-[0.26em] text-[#9a9892]">
                目录 · 共 {total} 页
              </p>
              <div
                className={cn(
                  'grid gap-x-[24px]',
                  tocThreeCol
                    ? 'grid-cols-3 gap-y-[2px]'
                    : tocTwoCol
                      ? 'grid-cols-2 gap-y-[3px]'
                      : 'grid-cols-1 gap-y-[3px]',
                )}
              >
                {model.tocEntries.map((entry) => (
                  <a
                    key={`${entry.pageNo}-${entry.anchorId}`}
                    href={`#${entry.anchorId}`}
                    className={cn(
                      'group flex min-w-0 items-baseline justify-between gap-[8px] border-b border-[#eceae4] hover:border-[#8f744b] print:pointer-events-none',
                      tocThreeCol ? 'py-[2.5px] text-[10px]' : 'py-[4.5px] text-[11px]',
                    )}
                  >
                    <span className="truncate text-[#18181b] group-hover:text-[#8f744b]">
                      {entry.label}
                    </span>
                    <span className="doc-latin shrink-0 text-[9.5px] tracking-[0.06em] text-[#9a9892] tabular-nums group-hover:text-[#8f744b]">
                      P{pad(entry.pageNo)}
                    </span>
                  </a>
                ))}
              </div>
            </nav>
          ) : null}
        </div>

        {/* 极简页码 */}
        <footer className="flex shrink-0 items-center justify-end pt-[8px]">
          <OwnerPageNumber no={no} total={total} />
        </footer>
      </div>
    </OwnerSlide>
  )
}
