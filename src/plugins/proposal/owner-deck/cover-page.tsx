/* eslint-disable @next/next/no-img-element -- 方案书导出 PDF 与打印须使用同源 <img> 确保完整内嵌 */
/**
 * Slide 01 · 现代画廊 × Apple Keynote 16:9 封面（Issue #898，对齐 direction-c c-01-cover）：
 * - 上 70%（567px）全出血入户实景大图 + 极轻白字眉标（无遮挡贴片、无边框）；
 * - 下 30%（243px）纯白画廊底栏：左轻字重金句标题 + 项目副注，右覆盖空间点位与透明参考预算。
 */
import { cn } from '@/lib/utils'

import { yuanShort } from '../deck/model'
import { amountFont, type DeckCtx } from '../deck/parts'
import { OwnerSlide } from './chrome'
import { OWNER_ANCHORS } from './label-utils'
import type { OwnerDeckModel } from './model'
import { PROPOSAL_SCENES } from './scene-assets'

const MAIN_LIGHT_TYPES = new Set([
  'downlight',
  'spotlight',
  'ceiling-light',
  'pendant-light',
  'track-light',
  'wall-light',
  'panel-light',
  'light-strip',
])

function extractAreaLabel(model: OwnerDeckModel): string | null {
  for (const text of [model.layoutSummary, model.projectName]) {
    const m = text?.match(/(\d+(?:\.\d+)?)\s*(?:㎡|m²|平)/i)
    if (m) return `${m[1]}㎡`
  }
  return null
}

function buildCoverHeadline(model: OwnerDeckModel): { headline: string; usedProjectName: boolean } {
  const allPts = [
    ...model.overviewSheets.flatMap((s) => s.points),
    ...model.subsystems.flatMap((sub) => sub.unmappedPoints),
  ]
  const hasLock = allPts.some((p) => p.deviceType === 'smart-lock')
  const hasLight = allPts.some((p) => MAIN_LIGHT_TYPES.has(p.deviceType))
  if (hasLock) return { headline: '推门那一秒，家先一步亮起。', usedProjectName: false }
  if (hasLight) return { headline: '光与空间，恰好在懂你的时候亮起。', usedProjectName: false }
  return { headline: model.projectName, usedProjectName: true }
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
  const totalBudgetLabel = model.allPendingZero ? '待定价' : yuanShort(deck.finalAmount)
  const areaLabel = extractAreaLabel(model)
  const { headline, usedProjectName } = buildCoverHeadline(model)
  const subtitleParts = [
    usedProjectName ? null : model.projectName,
    model.layoutSummary,
    model.platformText,
  ].filter(Boolean)
  const subtitle = subtitleParts.join(' · ')
  const rightEditionLabel = areaLabel ? `${areaLabel} 业主定制生活画册` : '业主定制生活画册'
  const roomCount = model.roomStories.length

  return (
    <OwnerSlide
      anchorId={OWNER_ANCHORS.cover}
      model={model}
      no={no}
      total={total}
      name="01 封面与方案总览"
      cover
    >
      {/* 上 70%（567px）：全出血实景主视觉 */}
      <div
        data-slot="owner-cover-bleed-photo"
        className="relative h-[567px] w-full shrink-0 overflow-hidden bg-[#e8eaec]"
      >
        <img
          src={PROPOSAL_SCENES.entry}
          alt="推门入户玄关实景"
          loading="eager"
          decoding="sync"
          className="size-full object-cover object-[center_46%]"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-0 h-[100px] bg-gradient-to-b from-black/26 to-transparent"
        />
        <div className="pointer-events-none absolute inset-x-[64px] top-[34px] flex items-center justify-between gap-[24px] text-[11.5px] font-normal tracking-[0.22em] text-white/95 drop-shadow-[0_2px_12px_rgba(0,0,0,0.32)]">
          <span className="doc-latin">EEVEE · 繁梦全屋智能</span>
          <span className="truncate">{rightEditionLabel}</span>
        </div>
      </div>

      {/* 下 30%（243px）：纯白极简金句 + 空间点位 + 参考预算 */}
      <div className="flex h-[243px] w-full shrink-0 items-end justify-between gap-[40px] bg-[#ffffff] px-[64px] pt-[38px] pb-[48px]">
        <div className="min-w-0 flex-1 space-y-[14px]">
          <h1 className="doc-display truncate text-[48px] leading-[1.12] font-light tracking-[-0.025em] text-[#141414]">
            {headline}
          </h1>
          {subtitle ? (
            <p className="truncate text-[15.5px] font-light tracking-[0.02em] text-[#5a5f66]">
              {subtitle}
            </p>
          ) : null}
        </div>

        <div className="mr-[112px] flex shrink-0 items-end gap-[54px] pb-[4px]">
          <div className="space-y-[8px]">
            <p className="text-[11px] font-normal tracking-[0.12em] text-[#8c929a]">
              覆盖空间与点位
            </p>
            <p className="doc-latin text-[24px] leading-none font-light tracking-[-0.01em] text-[#141414] tabular-nums">
              {roomCount} 间 · {model.pointCount} 处
            </p>
          </div>
          <div className="space-y-[8px]">
            <p className="text-[11px] font-normal tracking-[0.12em] text-[#8c929a]">
              全案透明参考预算
            </p>
            <div className="flex items-baseline gap-[8px]">
              <p
                className={cn(
                  amountFont(ctx),
                  'text-[24px] leading-none font-light tracking-[-0.01em] text-[#141414] tabular-nums',
                )}
              >
                {totalBudgetLabel}
              </p>
              {model.pendingLineCount > 0 && !model.allPendingZero ? (
                <span className="text-[10.5px] font-light text-[#8c929a]">
                  +{model.pendingLineCount} 项待价
                </span>
              ) : null}
            </div>
          </div>
        </div>
      </div>
    </OwnerSlide>
  )
}
