/* eslint-disable @next/next/no-img-element -- 方案书导出 PDF 与打印须使用同源 <img> 确保完整内嵌 */
/**
 * P01 · 杂志级实景封面（Issue #892）：
 * - 左：项目名 + 户型/生态副标 + 动态一句话 + 4 张紧凑生活获得感卡 + 参考总预算与动态可点击目录；
 * - 右：全高现代客厅高定实景大图（`02-living-lighting.jpg`）+ 左下精致浮窗嵌入本屋真实 2D 户型缩略图。
 */
import { ShieldCheck, Sparkles, Sun, Wifi, type LucideIcon } from 'lucide-react'

import { cn } from '@/lib/utils'

import { pad, yuanShort } from '../deck/model'
import { amountFont, type DeckCtx } from '../deck/parts'
import { OwnerPageNumber, OwnerSlide } from './chrome'
import { OWNER_ANCHORS } from './label-utils'
import type { OwnerDeckModel } from './model'
import { OwnerPlanSvg } from './plan-svg'
import { pickCoverHeroPhoto } from './scene-assets'
import type { OwnerValuePillar } from './story-model'

const PILLAR_ICONS: Record<OwnerValuePillar['key'], { Icon: LucideIcon; tone: string }> = {
  convenience: { Icon: Sparkles, tone: 'bg-[#f8fafc] text-[#0f172a] ring-[#e2e8f0]' },
  lighting: { Icon: Sun, tone: 'bg-[#fffbeb] text-[#b45309] ring-[#fde68a]/80' },
  safety: { Icon: ShieldCheck, tone: 'bg-[#f0fdfa] text-[#0f766e] ring-[#99f6e4]/80' },
  foundation: { Icon: Wifi, tone: 'bg-[#f1f5f9] text-[#334155] ring-[#cbd5e1]/80' },
}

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
  const allPoints = [
    ...model.overviewSheets.flatMap((s) => s.points),
    ...model.subsystems.flatMap((sub) => sub.unmappedPoints),
  ]
  const heroPhoto = pickCoverHeroPhoto(allPoints)
  const totalBudgetLabel = model.allPendingZero ? '待定价' : yuanShort(deck.finalAmount)
  const coverMeta = [model.layoutSummary, model.platformText].filter(Boolean).join(' · ')
  const tocTwoCol = model.tocEntries.length >= 6

  return (
    <OwnerSlide
      anchorId={OWNER_ANCHORS.cover}
      model={model}
      no={no}
      total={total}
      name="01 封面与方案总览"
      cover
    >
      <div className="relative flex size-full flex-col justify-between px-[60px] pt-[38px] pb-[32px]">
        {/* 极简建筑画册页眉 */}
        <header className="flex shrink-0 items-center justify-between border-b border-[#e5e7eb] pb-[13px]">
          <p className="doc-latin text-[10.5px] font-medium tracking-[0.28em] text-[#334155]">
            繁梦空间 · EEVEE
          </p>
          <p className="doc-latin text-[11px] tracking-[0.06em] text-[#64748b] tabular-nums">
            {deck.date}
          </p>
        </header>

        {/* 主体双栏：左文案/获得感/预算/目录 + 右上横幅实景大图（无裁切）& 下方 2D 户型卡 */}
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_632px] items-stretch gap-[42px] py-[24px]">
          {/* 左侧 */}
          <div className="flex min-h-0 min-w-0 flex-col justify-between gap-[18px]">
            <div className="space-y-[10px]">
              <p className="text-[11.5px] font-medium tracking-[0.14em] text-[#64748b]">
                未来智能家设计蓝图
                {coverMeta ? <span className="ml-[8px] text-[#94a3b8]">/ {coverMeta}</span> : null}
              </p>
              <h1 className="doc-display text-[46px] leading-[1.08] font-semibold tracking-[-0.035em] text-[#111318] wrap-anywhere">
                {model.projectName}
              </h1>
              <p className="max-w-[660px] text-[14px] leading-[1.6] text-[#475569]">
                {model.oneLiner}
              </p>
            </div>

            {/* 4 项紧凑生活获得感卡 */}
            <div data-slot="owner-value-pillars" className="grid grid-cols-2 gap-[11px]">
              {model.valuePillars.map((p) => {
                const { Icon, tone } = PILLAR_ICONS[p.key]
                return (
                  <article
                    key={p.key}
                    data-value-pillar={p.key}
                    className="flex flex-col gap-[7px] rounded-[13px] border border-[#e5e7eb] bg-[#fafafa] px-[15px] py-[13px]"
                  >
                    <div className="flex items-center justify-between gap-[6px]">
                      <div className="flex min-w-0 items-center gap-[7px]">
                        <span
                          aria-hidden
                          className={cn(
                            'inline-flex size-[24px] shrink-0 items-center justify-center rounded-[7px] ring-1',
                            tone,
                          )}
                        >
                          <Icon className="size-[13px]" strokeWidth={1.85} />
                        </span>
                        <span className="truncate text-[12.5px] font-semibold text-[#111318]">
                          {p.title}
                        </span>
                      </div>
                      <span className="doc-latin shrink-0 rounded-full bg-white px-[7px] py-[1.5px] text-[9.5px] text-[#64748b] ring-1 ring-[#e2e8f0] tabular-nums">
                        {p.footprint}
                      </span>
                    </div>
                    <p className="text-[12.5px] leading-[1.35] font-semibold tracking-[-0.01em] text-[#0f172a]">
                      {p.headline}
                    </p>
                    <p className="line-clamp-2 text-[10.5px] leading-[1.5] text-[#64748b]">
                      {p.detail}
                    </p>
                  </article>
                )
              })}
            </div>

            {/* 参考总预算 + 动态可点击目录 */}
            <div className="space-y-[11px]">
              <div className="flex items-end justify-between gap-[16px] rounded-[13px] border border-[#e5e7eb] bg-white px-[18px] py-[13px]">
                <div>
                  <p className="text-[10.5px] font-medium tracking-[0.06em] text-[#64748b]">
                    全案参考预算
                  </p>
                  <p className="mt-[2px] text-[10.5px] text-[#94a3b8]">
                    {model.pendingLineCount > 0 && !model.allPendingZero
                      ? `另含 ${model.pendingLineCount} 项待定价设备 · 明细见「预算」页`
                      : `共 ${model.pointCount} 处实有设备 · 明细见「预算」页 A4 报价单`}
                  </p>
                </div>
                <p
                  className={cn(
                    amountFont(ctx),
                    'text-[32px] leading-none font-light text-[#111318] tabular-nums',
                  )}
                >
                  {totalBudgetLabel}
                </p>
              </div>

              {model.tocEntries.length > 0 ? (
                <nav
                  aria-label="方案目录"
                  data-slot="owner-cover-toc"
                  className="rounded-[13px] border border-[#e5e7eb] bg-[#fafafa] px-[16px] py-[11px]"
                >
                  <p className="doc-latin mb-[6px] text-[9.5px] font-medium tracking-[0.22em] text-[#94a3b8]">
                    本案目录 · 共 {total} 页（按实有设备动态生成）
                  </p>
                  <div
                    className={cn(
                      'grid gap-x-[18px] gap-y-[2px]',
                      tocTwoCol ? 'grid-cols-2' : 'grid-cols-1',
                    )}
                  >
                    {model.tocEntries.map((entry) => (
                      <a
                        key={`${entry.pageNo}-${entry.anchorId}`}
                        href={`#${entry.anchorId}`}
                        className="group flex min-w-0 items-baseline justify-between gap-[8px] border-b border-[#eceef2] py-[3.5px] text-[11px] hover:border-[#cbd5e1] print:pointer-events-none"
                      >
                        <span className="truncate text-[#1e293b] group-hover:text-[#0f172a]">
                          {entry.label}
                        </span>
                        <span className="doc-latin shrink-0 text-[10px] text-[#94a3b8] tabular-nums group-hover:text-[#475569]">
                          P{pad(entry.pageNo)}
                        </span>
                      </a>
                    ))}
                  </div>
                </nav>
              ) : null}
            </div>
          </div>

          {/* 右侧：上 16:9 完整横幅实景图（客厅与右墙中控全入画）+ 下本屋 2D 户型总览卡 */}
          <div className="flex min-h-0 flex-col gap-[14px]">
            <figure className="relative aspect-[16/9] w-full shrink-0 overflow-hidden rounded-[18px] border border-[#e5e7eb] bg-[#0f172a] shadow-[0_20px_50px_-28px_rgba(15,23,42,0.32)]">
              <img
                src={heroPhoto.src}
                alt={heroPhoto.alt}
                loading="eager"
                decoding="sync"
                className="size-full object-cover object-center"
              />
              <div
                aria-hidden
                className="pointer-events-none absolute inset-x-0 bottom-0 h-[92px] bg-gradient-to-t from-black/72 via-black/26 to-transparent"
              />
              <div className="absolute top-[14px] right-[14px] rounded-full bg-black/38 px-[10px] py-[3.5px] text-[10px] font-medium tracking-[0.06em] text-white/95 backdrop-blur-sm">
                {heroPhoto.badge}
              </div>
              <figcaption className="absolute inset-x-[16px] bottom-[12px] text-[11.5px] leading-snug font-medium text-white/92">
                {heroPhoto.caption}
              </figcaption>
            </figure>

            <div
              data-slot="owner-cover-floorplan-inset"
              className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[18px] border border-[#e5e7eb] bg-[#fafafa] p-[12px]"
            >
              <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-[12px] border border-[#eceef2] bg-white">
                {coverSheet ? (
                  <OwnerPlanSvg
                    sheet={coverSheet.sheet}
                    points={coverSheet.points}
                    areas={coverSheet.areas}
                    width={596}
                    height={340}
                    markerSizePx={
                      coverSheet.points.length > 60 ? 15 : coverSheet.points.length > 36 ? 17 : 19
                    }
                    idPrefix="owner-cover-preview"
                    showCodes={false}
                    showRoomLabels={false}
                  />
                ) : (
                  <span className="px-[16px] text-center text-[12px] text-[#94a3b8]">
                    完成户型布置后呈现 2D 布局图
                  </span>
                )}
              </div>
              <div className="mt-[9px] flex shrink-0 items-center justify-between px-[4px] text-[10.5px] text-[#475569]">
                <span className="truncate font-medium text-[#111318]">
                  {coverSheet ? `本屋 2D 户型布局 · ${coverSheet.sheet.name}` : '本屋 2D 户型布局'}
                </span>
                <span className="doc-latin shrink-0 tabular-nums">
                  {model.roomStories.length} 个日常空间 · {model.floorCount} 层
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* 对称页脚 */}
        <footer className="flex shrink-0 items-center justify-between border-t border-[#e5e7eb] pt-[12px] text-[10.5px] text-[#64748b]">
          <p>
            本方案图文并茂呈现 2D 专业布局与真实生活体验 · 完整商品型号与明细见「预算」页 A4 报价单
          </p>
          <OwnerPageNumber no={no} total={total} />
        </footer>
      </div>
    </OwnerSlide>
  )
}
