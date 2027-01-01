/* eslint-disable @next/next/no-img-element -- 方案书导出 PDF 与打印须使用同源 <img> 确保完整内嵌 */
/**
 * P02 · 全屋 2D 设备点位总图（Issue #894 建筑画册出版版）：
 * - 左 66% 建筑平面图直接印在 `#fdfcfa` 画册棉纸上（彻底撤除圆角外框）；
 * - 右 34% 细竖线分隔出版右栏：锐角归家实景图（照片零压字，图下 1 行轻注）+ 细横线 + 无框紧凑双列全品类清单（22+ 类零截断）。
 */
import { cn } from '@/lib/utils'

import { OwnerChapterHeader, OwnerPlanLegend, OwnerProductBadge, OwnerSlide } from './chrome'
import { cleanOwnerProductName, OWNER_ANCHORS } from './label-utils'
import type { OwnerDeckModel, OwnerDeviceSummaryRow, OwnerOverviewSheet } from './model'
import { OwnerPlanSvg } from './plan-svg'
import { pickOverviewEntryPhoto } from './scene-assets'

function EditorialCategoriesLedger({ rows }: { rows: readonly OwnerDeviceSummaryRow[] }) {
  const totalCount = rows.reduce((sum, r) => sum + r.count, 0)
  const useTwoCol = rows.length >= 10
  const ultraCompact = rows.length >= 20

  return (
    <aside
      data-slot="owner-overview-all-categories"
      data-category-layout={useTwoCol ? 'two-col' : 'single-col'}
      data-category-count={rows.length}
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
    >
      <div className="flex shrink-0 items-baseline justify-between border-b border-[#e4e2dc] pb-[7px]">
        <p className="text-[11.5px] font-semibold tracking-[0.06em] text-[#18181b]">
          全屋实有设备品类
        </p>
        <p className="doc-latin text-[10px] tracking-[0.06em] text-[#9a9892] tabular-nums">
          {rows.length} 类 · {totalCount} 处
        </p>
      </div>

      {rows.length === 0 ? (
        <div className="flex flex-1 items-center justify-center py-[24px] text-[12px] text-[#9a9892]">
          本层暂未布置设备点位
        </div>
      ) : useTwoCol ? (
        <div
          className={cn(
            'grid min-h-0 flex-1 grid-cols-2 content-start overflow-hidden pt-[6px]',
            ultraCompact ? 'gap-x-[16px] gap-y-[0px]' : 'gap-x-[20px] gap-y-[2px]',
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
                  'flex min-w-0 items-center gap-[7px] border-b border-[#eceae4]',
                  ultraCompact ? 'py-[4px]' : 'py-[6px]',
                )}
              >
                <OwnerProductBadge
                  imageUrl={row.imageUrl}
                  deviceType={row.deviceType}
                  alt={displayName !== '待选型' ? displayName : row.typeName}
                  sizeClass={ultraCompact ? 'size-[17px]' : 'size-[19px]'}
                  markerClass="size-[11px]"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-[4px]">
                    <p
                      className={cn(
                        'truncate font-medium leading-tight text-[#18181b]',
                        ultraCompact ? 'text-[9.5px]' : 'text-[10.5px]',
                      )}
                    >
                      {row.typeName}
                    </p>
                    <span className="doc-latin shrink-0 text-[9.5px] font-medium text-[#6b6b68] tabular-nums">
                      ×{row.count}
                    </span>
                  </div>
                  <p
                    className={cn(
                      'truncate leading-tight text-[#9a9892]',
                      ultraCompact ? 'text-[8px]' : 'text-[8.5px]',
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
        <div className="flex min-h-0 flex-1 flex-col divide-y divide-[#eceae4] overflow-hidden pt-[4px]">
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
                className="flex min-w-0 items-center gap-[10px] py-[8px]"
              >
                <OwnerProductBadge
                  imageUrl={row.imageUrl}
                  deviceType={row.deviceType}
                  alt={displayName !== '待选型' ? displayName : row.typeName}
                  sizeClass="size-[22px]"
                  markerClass="size-[13px]"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-[6px]">
                    <p className="truncate text-[11.5px] font-medium leading-tight text-[#18181b]">
                      {row.typeName}
                    </p>
                    <span className="doc-latin shrink-0 text-[10.5px] text-[#6b6b68] tabular-nums">
                      ×{row.count}
                    </span>
                  </div>
                  <p className="truncate text-[9.5px] text-[#9a9892]" title={rawTitle}>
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
  const title = floorCount > 1 ? `全屋 2D 设备点位总图 · ${s.floorName}` : '全屋 2D 设备点位总图'
  const subtitle = `${s.sheet.name} · ${s.roomCount} 个功能区 · ${s.typeCount} 类实有设备`
  const entryPhoto = pickOverviewEntryPhoto(s.points)

  return (
    <OwnerSlide
      anchorId={anchorId ?? OWNER_ANCHORS.overview}
      model={model}
      chapterLabel={floorCount > 1 ? `全屋总图 · ${s.floorName}` : '全屋 2D 点位总图'}
      no={no}
      total={total}
      name={`全屋 2D 点位总图 · ${s.floorName}`}
    >
      <OwnerChapterHeader
        no={no}
        title={title}
        subtitle={subtitle}
        meta={`共 ${s.points.length} 处点位`}
      />

      <div
        data-slot="owner-overview-stage"
        className="flex min-h-0 flex-1 items-stretch gap-[28px] overflow-hidden border-t border-[#e4e2dc] pt-[18px]"
      >
        {/* 左 66%：建筑平面图直接印在画册纸面上（零外框！） */}
        <div className="flex min-w-0 flex-1 flex-col justify-between gap-[12px]">
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden">
            <OwnerPlanSvg
              sheet={s.sheet}
              points={s.points}
              areas={s.areas}
              width={838}
              height={644}
              markerSizePx={s.points.length > 56 ? 21 : s.points.length > 36 ? 23 : 26}
              idPrefix={`owner-overview-${s.sheet.id}`}
            />
          </div>
          <div className="flex shrink-0 items-end justify-between gap-[16px] border-t border-[#e4e2dc] pt-[10px]">
            <OwnerPlanLegend
              points={s.points}
              imageByType={s.deviceImageByType}
              className="max-h-[38px] overflow-hidden"
            />
            <span className="shrink-0 text-[9.5px] tracking-[0.04em] text-[#9a9892]">
              尺寸与点位以现场复核为准
            </span>
          </div>
        </div>

        {/* 1px 建筑发丝竖线分隔 */}
        <div className="w-px shrink-0 bg-[#e4e2dc]" aria-hidden />

        {/* 右 34%：锐角归家实景图（图下轻注）+ 无框双列全品类清单 */}
        <div className="flex w-[422px] shrink-0 flex-col gap-[16px] overflow-hidden">
          <figure className="shrink-0 space-y-[7px]">
            <div className="aspect-[16/9] w-full overflow-hidden rounded-[2px] bg-[#ebe7df]">
              <img
                src={entryPhoto.src}
                alt={entryPhoto.alt}
                loading="eager"
                decoding="sync"
                className="size-full object-cover object-center"
              />
            </div>
            <figcaption className="flex items-baseline justify-between gap-[10px] text-[10.5px] leading-snug text-[#6b6b68]">
              <span className="truncate">{entryPhoto.caption}</span>
              <span className="shrink-0 text-[9.5px] text-[#9a9892]">{entryPhoto.badge}</span>
            </figcaption>
          </figure>

          <EditorialCategoriesLedger rows={s.rows} />
        </div>
      </div>
    </OwnerSlide>
  )
}
