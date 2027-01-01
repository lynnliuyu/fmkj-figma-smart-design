/* eslint-disable @next/next/no-img-element -- 方案书导出 PDF 与打印须使用同源 <img> 确保完整内嵌 */
/**
 * Slide 02 · 全屋 2D 设备点位总图（Issue #898 画廊展板版）：
 * - 左 58% 冷调雪花石膏 `#f6f7f8` 展板装裱降饱和 2D 平面图 + 展板底侧极简图例；
 * - 右 42% 无框客厅实景参考（与封面玄关错开零撞图、照片零压字）+ 极细发丝线双列全品类清单（22+ 类零截断）。
 */
import { cn } from '@/lib/utils'

import { OwnerPlanLegend, OwnerProductBadge, OwnerSlide } from './chrome'
import { cleanOwnerProductName, OWNER_ANCHORS } from './label-utils'
import type { OwnerDeckModel, OwnerDeviceSummaryRow, OwnerOverviewSheet } from './model'
import { OwnerPlanSvg } from './plan-svg'
import { pickCoverHeroPhoto } from './scene-assets'

function GalleryCategoriesLedger({ rows }: { rows: readonly OwnerDeviceSummaryRow[] }) {
  const totalCount = rows.reduce((sum, r) => sum + r.count, 0)
  const useTwoCol = rows.length >= 9
  const ultraCompact = rows.length >= 18

  return (
    <aside
      data-slot="owner-overview-all-categories"
      data-category-layout={useTwoCol ? 'two-col' : 'single-col'}
      data-category-count={rows.length}
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
    >
      <div className="flex shrink-0 items-baseline justify-between border-b border-[#e6e8eb] pb-[5px]">
        <p className="text-[11.5px] font-medium tracking-[0.06em] text-[#141414]">
          全屋实有设备品类
        </p>
        <p className="doc-latin text-[10.5px] font-light tracking-[0.06em] text-[#8c929a] tabular-nums">
          {rows.length} 类 · {totalCount} 处
        </p>
      </div>

      {rows.length === 0 ? (
        <div className="flex flex-1 items-center justify-center py-[24px] text-[12px] text-[#8c929a]">
          本层暂未布置设备点位
        </div>
      ) : useTwoCol ? (
        <div
          className={cn(
            'grid min-h-0 flex-1 grid-cols-2 content-start overflow-hidden pt-[4px]',
            ultraCompact ? 'gap-x-[16px] gap-y-0' : 'gap-x-[20px] gap-y-[2px]',
          )}
        >
          {rows.map((row) => {
            const hasNamed = Boolean(row.modelLabel && row.modelLabel !== '待选型')
            const { displayName, rawTitle } = cleanOwnerProductName({
              name: row.modelLabel,
              brand: row.brand,
              pending: !hasNamed,
            })
            return (
              <div
                key={row.key}
                data-overview-row={row.deviceType}
                className={cn(
                  'flex min-w-0 items-center border-b border-[#eef0f2]',
                  ultraCompact ? 'gap-[6px] py-[2.5px]' : 'gap-[7px] py-[5.5px]',
                )}
              >
                <OwnerProductBadge
                  imageUrl={row.imageUrl}
                  deviceType={row.deviceType}
                  alt={displayName !== '待选型' ? displayName : row.typeName}
                  sizeClass={ultraCompact ? 'size-[15px]' : 'size-[18px]'}
                  markerClass={ultraCompact ? 'size-[9.5px]' : 'size-[10.5px]'}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-[4px]">
                    <p
                      className={cn(
                        'truncate font-normal text-[#141414]',
                        ultraCompact ? 'text-[9px] leading-[1.15]' : 'text-[10.5px] leading-tight',
                      )}
                    >
                      {row.typeName}
                    </p>
                    <span
                      className={cn(
                        'doc-latin shrink-0 font-light text-[#5a5f66] tabular-nums',
                        ultraCompact ? 'text-[8.5px] leading-none' : 'text-[9.5px]',
                      )}
                    >
                      ×{row.count}
                    </span>
                  </div>
                  <p
                    className={cn(
                      'truncate text-[#8c929a]',
                      ultraCompact ? 'text-[7.5px] leading-[1.15]' : 'text-[8.5px] leading-tight',
                    )}
                    title={rawTitle}
                  >
                    {displayName}
                  </p>
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col divide-y divide-[#eef0f2] overflow-hidden pt-[4px]">
          {rows.map((row) => {
            const hasNamed = Boolean(row.modelLabel && row.modelLabel !== '待选型')
            const { displayName, rawTitle } = cleanOwnerProductName({
              name: row.modelLabel,
              brand: row.brand,
              pending: !hasNamed,
            })
            return (
              <div
                key={row.key}
                data-overview-row={row.deviceType}
                className="flex min-w-0 items-center gap-[10px] py-[7px]"
              >
                <OwnerProductBadge
                  imageUrl={row.imageUrl}
                  deviceType={row.deviceType}
                  alt={displayName !== '待选型' ? displayName : row.typeName}
                  sizeClass="size-[20px]"
                  markerClass="size-[12px]"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-[6px]">
                    <p className="truncate text-[11.5px] font-normal leading-tight text-[#141414]">
                      {row.typeName}
                    </p>
                    <span className="doc-latin shrink-0 text-[10.5px] font-light text-[#5a5f66] tabular-nums">
                      ×{row.count}
                    </span>
                  </div>
                  <p className="truncate text-[9.5px] text-[#8c929a]" title={rawTitle}>
                    {displayName}
                  </p>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </aside>
  )
}

export function OwnerOverviewPlanPage({
  model,
  s,
  floorCount,
  anchorId,
  no,
  total,
}: {
  model: OwnerDeckModel
  s: OwnerOverviewSheet
  floorCount: number
  anchorId?: string
  no: number
  total: number
}) {
  const plateLabel =
    floorCount > 1
      ? `图版 · ${s.floorName}全屋 2D 点位总图（${s.points.length} 处）`
      : `图版 · 全屋 2D 点位总图（${s.points.length} 处）`
  const heroPhoto = pickCoverHeroPhoto(s.points)

  return (
    <OwnerSlide
      anchorId={anchorId ?? OWNER_ANCHORS.overview}
      model={model}
      chapterLabel={floorCount > 1 ? `全屋总图 · ${s.floorName}` : '全屋 2D 点位总图'}
      no={no}
      total={total}
      name={`全屋 2D 点位总图 · ${s.floorName}`}
    >
      <div
        data-slot="owner-overview-stage"
        className="grid min-h-0 flex-1 grid-cols-[756px_minmax(0,1fr)] gap-[44px] overflow-hidden"
      >
        {/* 左 58%：冷调雪花石膏 `#f6f7f8` 画廊展板 + 降饱和平面图 + 底部铭牌与全图例 */}
        <div className="flex min-h-0 min-w-0 flex-col">
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-[#f6f7f8] p-[18px]">
            <OwnerPlanSvg
              sheet={s.sheet}
              points={s.points}
              areas={s.areas}
              width={720}
              height={574}
              markerSizePx={s.points.length > 56 ? 20 : s.points.length > 36 ? 22 : 25}
              idPrefix={`owner-overview-${s.sheet.id}`}
              galleryTone
            />
          </div>
          <div className="shrink-0 space-y-[8px] pt-[12px]">
            <div className="flex items-baseline justify-between gap-[16px]">
              <p className="truncate text-[12px] font-normal text-[#141414]">{plateLabel}</p>
              <p className="doc-latin shrink-0 text-[10.5px] font-light tracking-[0.06em] text-[#8c929a] tabular-nums">
                {s.roomCount} 区 · {s.typeCount} 类
              </p>
            </div>
            <OwnerPlanLegend
              points={s.points}
              imageByType={s.deviceImageByType}
              className="leading-[1.35]"
            />
          </div>
        </div>

        {/* 右 42%：锐角实景图（客厅日景，与封面玄关错开零撞图）+ 无框全品类清单 */}
        <div className="flex min-h-0 min-w-0 flex-col gap-[12px] overflow-hidden">
          <figure className="shrink-0 space-y-[6px]">
            <div className="aspect-[16/9] w-full overflow-hidden bg-[#e8eaec]">
              <img
                src={heroPhoto.src}
                alt={heroPhoto.alt}
                loading="eager"
                decoding="sync"
                className="size-full object-cover object-center"
              />
            </div>
            <figcaption className="flex items-baseline justify-between gap-[12px] text-[11px] font-light text-[#5a5f66]">
              <span className="truncate">{heroPhoto.caption}</span>
              <span className="shrink-0 text-[10px] tracking-[0.06em] text-[#8c929a]">
                {s.sheet.name}
              </span>
            </figcaption>
          </figure>

          <GalleryCategoriesLedger rows={s.rows} />
        </div>
      </div>
    </OwnerSlide>
  )
}
