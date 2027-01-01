/**
 * P01 · 封面 & 四大生活获得感（Issue #890）：
 * - 左：项目名 + 户型/生态副标 + 动态一句话总览 + 4 张直观「生活获得感」卡；
 * - 右：清爽干净的全屋空间布局概览图（无满屏编号、无双房名压墙）+ 5–6 页可点击目录 + 参考总预算。
 */
import { ShieldCheck, Sparkles, Sun, Wifi, type LucideIcon } from 'lucide-react'

import { cn } from '@/lib/utils'

import { pad, yuanShort } from '../deck/model'
import { amountFont, type DeckCtx } from '../deck/parts'
import { OwnerPageNumber, OwnerSlide } from './chrome'
import { OWNER_ANCHORS } from './label-utils'
import type { OwnerDeckModel } from './model'
import { OwnerPlanSvg } from './plan-svg'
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
  const totalBudgetLabel = model.allPendingZero ? '待定价' : yuanShort(deck.finalAmount)
  const coverMeta = [model.layoutSummary, model.platformText].filter(Boolean).join(' · ')

  return (
    <OwnerSlide
      anchorId={OWNER_ANCHORS.cover}
      model={model}
      no={no}
      total={total}
      name="01 封面与生活获得感"
      cover
    >
      <div className="relative flex size-full flex-col justify-between px-[64px] pt-[44px] pb-[36px]">
        {/* 极简建筑画册页眉 */}
        <header className="flex items-center justify-between border-b border-[#e5e7eb] pb-[15px]">
          <p className="doc-latin text-[10.5px] font-medium tracking-[0.28em] text-[#334155]">
            繁梦空间 · EEVEE
          </p>
          <p className="doc-latin text-[11px] tracking-[0.06em] text-[#64748b] tabular-nums">
            {deck.date}
          </p>
        </header>

        {/* 主体双栏 */}
        <div className="my-auto grid grid-cols-[minmax(0,1fr)_520px] items-stretch gap-[52px]">
          {/* 左侧：标题 + 动态一句话 + 4 张生活获得感卡片 */}
          <div className="flex min-w-0 flex-col justify-between gap-[26px] py-[6px]">
            <div className="space-y-[14px]">
              <p className="text-[12px] font-medium tracking-[0.14em] text-[#64748b]">
                未来智能家设计蓝图
                {coverMeta ? <span className="ml-[10px] text-[#94a3b8]">/ {coverMeta}</span> : null}
              </p>
              <h1 className="doc-display text-[50px] leading-[1.1] font-semibold tracking-[-0.035em] text-[#111318] wrap-anywhere">
                {model.projectName}
              </h1>
              <p className="max-w-[740px] text-[15px] leading-[1.65] text-[#475569]">
                {model.oneLiner}
              </p>
            </div>

            {/* 4 张直观「生活获得感」卡 */}
            <div data-slot="owner-value-pillars" className="grid grid-cols-2 gap-[14px]">
              {model.valuePillars.map((p) => {
                const { Icon, tone } = PILLAR_ICONS[p.key]
                return (
                  <article
                    key={p.key}
                    data-value-pillar={p.key}
                    className="flex flex-col gap-[10px] rounded-[14px] border border-[#e5e7eb] bg-[#fafafa] p-[20px]"
                  >
                    <div className="flex items-center justify-between gap-[8px]">
                      <div className="flex items-center gap-[9px]">
                        <span
                          aria-hidden
                          className={cn(
                            'inline-flex size-[28px] shrink-0 items-center justify-center rounded-[8px] ring-1',
                            tone,
                          )}
                        >
                          <Icon className="size-[14px]" strokeWidth={1.8} />
                        </span>
                        <span className="text-[13.5px] font-semibold text-[#111318]">
                          {p.title}
                        </span>
                      </div>
                      <span className="doc-latin rounded-full bg-white px-[8px] py-[2px] text-[10px] text-[#64748b] ring-1 ring-[#e2e8f0] tabular-nums">
                        {p.footprint}
                      </span>
                    </div>
                    <p className="text-[14.5px] leading-[1.4] font-semibold tracking-[-0.01em] text-[#0f172a]">
                      {p.headline}
                    </p>
                    <p className="text-[11.5px] leading-[1.6] text-[#64748b]">{p.detail}</p>
                  </article>
                )
              })}
            </div>
          </div>

          {/* 右侧：干净全屋概览图 + 精简参考总价 + 可点击目录 */}
          <div className="flex flex-col justify-between gap-[16px]">
            <div className="overflow-hidden rounded-[16px] border border-[#e5e7eb] bg-[#fafafa] p-[14px]">
              <div className="overflow-hidden rounded-[10px] bg-white">
                {coverSheet ? (
                  <OwnerPlanSvg
                    sheet={coverSheet.sheet}
                    points={coverSheet.points}
                    areas={coverSheet.areas}
                    width={490}
                    height={360}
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
                    showCodes={false}
                    showRoomLabels={false}
                  />
                ) : (
                  <div className="flex h-[360px] items-center justify-center bg-[#f8fafc] text-[13px] text-[#94a3b8]">
                    完成户型布置后呈现全屋布局概览
                  </div>
                )}
              </div>
              <div className="mt-[10px] flex items-center justify-between px-[2px] text-[11px] text-[#64748b]">
                <span>{coverSheet ? coverSheet.sheet.name : '全屋布局示意'}</span>
                <span className="doc-latin tabular-nums">
                  {model.roomStories.length} 个日常空间 · {model.floorCount} 层
                </span>
              </div>
            </div>

            {/* 醒目参考总预算 */}
            <div className="flex items-end justify-between gap-[16px] rounded-[14px] border border-[#e5e7eb] bg-white px-[22px] py-[16px]">
              <div>
                <p className="text-[11px] tracking-[0.06em] text-[#64748b]">全案参考预算</p>
                <p className="mt-[3px] text-[11px] text-[#94a3b8]">
                  {model.pendingLineCount > 0 && !model.allPendingZero
                    ? `另含 ${model.pendingLineCount} 项待定价设备`
                    : '按本屋实有启用设备汇总'}
                </p>
              </div>
              <p
                className={cn(
                  amountFont(ctx),
                  'text-[36px] leading-none font-light text-[#111318] tabular-nums',
                )}
              >
                {totalBudgetLabel}
              </p>
            </div>

            {/* 精简 5–6 页可点击目录 */}
            {model.tocEntries.length > 0 ? (
              <nav
                aria-label="方案目录"
                data-slot="owner-cover-toc"
                className="rounded-[14px] border border-[#e5e7eb] bg-[#fafafa] px-[20px] py-[14px]"
              >
                <p className="doc-latin mb-[8px] text-[10px] font-medium tracking-[0.24em] text-[#94a3b8]">
                  目录 · 共 {total} 页
                </p>
                <div className="space-y-[3px]">
                  {model.tocEntries.map((entry) => (
                    <a
                      key={`${entry.pageNo}-${entry.anchorId}`}
                      href={`#${entry.anchorId}`}
                      className="group flex items-baseline justify-between gap-[12px] border-b border-[#eceef2] py-[5px] text-[12px] last:border-b-0 hover:border-[#cbd5e1] print:pointer-events-none"
                    >
                      <span className="truncate text-[#1e293b] group-hover:text-[#0f172a]">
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
        </div>

        {/* 对称页脚 */}
        <footer className="flex items-center justify-between border-t border-[#e5e7eb] pt-[14px] text-[10.5px] text-[#64748b]">
          <p>本蓝图基于你家真实房间与配置生成 · 完整商品型号与明细见「预算」页 A4 报价单</p>
          <OwnerPageNumber no={no} total={total} />
        </footer>
      </div>
    </OwnerSlide>
  )
}
