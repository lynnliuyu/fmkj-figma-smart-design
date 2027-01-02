/* eslint-disable @next/next/no-img-element -- 方案书导出 PDF 与打印须使用同源 <img> 确保完整内嵌 */
/**
 * Slide 01 · 现代画廊 × Apple Keynote 标准 A4 横版封面（Issue #898 / #910）：
 * - 纯白画廊纸面上方极轻眉标（零渐变遮罩、零贴片）；
 * - 中央大画幅精确 16:9（1280×720，0.0% 裁损）入户玄关实景，吸顶传感器、筒灯、门锁与客厅 100% 完整入画；
 * - 下方纯白极简金句（无门锁时诚实回退光环境/项目名）+ 覆盖空间点位与透明参考预算。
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
      className="justify-between px-[64px] pt-[38px] pb-[52px]"
    >
      {/* 纯白顶部极轻眉标（零压图、零渐变遮罩） */}
      <header className="flex h-[22px] w-full shrink-0 items-center justify-between gap-[24px] text-[11.5px] font-normal tracking-[0.22em] text-[#5a5f66]">
        <span className="doc-latin">EEVEE · 繁梦全屋智能</span>
        <span className="truncate text-[#8c929a]">{rightEditionLabel}</span>
      </header>

      {/* 中央大画幅精确 16:9（1280×720，0.0% 裁损）：冷雾雪花石膏满宽展带衬托 */}
      <div
        data-slot="owner-cover-bleed-photo"
        className="-mx-[64px] flex h-[720px] shrink-0 items-center justify-center bg-[#f6f7f8]"
      >
        <img
          src={PROPOSAL_SCENES.entry}
          alt="推门入户玄关实景"
          loading="eager"
          decoding="sync"
          className="aspect-[16/9] h-[720px] w-[1280px] object-cover object-center"
        />
      </div>

      {/* 下方纯白极简金句 + 空间点位 + 参考预算 */}
      <div className="flex h-[132px] w-full shrink-0 items-end justify-between gap-[40px] bg-[#ffffff] pt-[20px]">
        <div className="min-w-0 flex-1 space-y-[14px]">
          <h1 className="doc-display truncate text-[48px] leading-[1.1] font-light tracking-[-0.025em] text-[#141414]">
            {headline}
          </h1>
          {subtitle ? (
            <p className="truncate text-[15px] font-light tracking-[0.02em] text-[#5a5f66]">
              {subtitle}
            </p>
          ) : null}
        </div>

        <div className="mr-[112px] flex shrink-0 items-end gap-[56px] pb-[2px]">
          <div className="space-y-[8px]">
            <p className="text-[11px] font-normal tracking-[0.12em] text-[#8c929a]">
              覆盖空间与点位
            </p>
            <p className="doc-latin text-[26px] leading-none font-light tracking-[-0.01em] text-[#141414] tabular-nums">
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
                  'text-[26px] leading-none font-light tracking-[-0.01em] text-[#141414] tabular-nums',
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
