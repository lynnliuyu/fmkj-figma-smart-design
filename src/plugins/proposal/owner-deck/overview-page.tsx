/* eslint-disable @next/next/no-img-element -- 方案书导出 PDF 与打印须使用同源 <img> 确保完整内嵌 */
/**
 * P02 · 全屋 2D 设备点位总图（Issue #892 图文并茂版）：
 * - 左 ~64% 大画幅全屋 2D 设备总图（灰底产品圆标 + 开关 1/2/3/4 角标 + 图例，规范图不叠双房名）；
 * - 右 ~36% 顶部嵌入 `01-entry-arrival.jpg` 归家印象实景图，下部为自适应高密度全屋实有品类清单（20–24+ 类零截断）。
 */
import { cn } from '@/lib/utils'

import { OwnerChapterHeader, OwnerPlanLegend, OwnerProductBadge, OwnerSlide } from './chrome'
import { cleanOwnerProductName, OWNER_ANCHORS } from './label-utils'
import type { OwnerDeckModel, OwnerDeviceSummaryRow, OwnerOverviewSheet } from './model'
import { OwnerPlanSvg } from './plan-svg'
import { pickOverviewEntryPhoto } from './scene-assets'

function CompactAllCategoriesPanel({ rows }: { rows: readonly OwnerDeviceSummaryRow[] }) {
  const totalCount = rows.reduce((sum, r) => sum + r.count, 0)
  const useTwoCol = rows.length >= 9
  const ultraCompact = rows.length >= 19

  return (
    <aside
      data-slot="owner-overview-all-categories"
      data-category-layout={useTwoCol ? 'two-col' : 'single-col'}
      data-category-count={rows.length}
      className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[14px] border border-[#e5e7eb] bg-[#fafafa]"
    >
      <div className="flex shrink-0 items-center justify-between border-b border-[#e5e7eb] bg-white px-[13px] py-[8px]">
        <p className="text-[12px] font-semibold text-[#111318]">全屋实有设备品类</p>
        <p className="doc-latin text-[10.5px] text-[#64748b] tabular-nums">
          {rows.length} 类 · {totalCount} 点
        </p>
      </div>

      {rows.length === 0 ? (
        <div className="flex flex-1 items-center justify-center p-[18px] text-[12px] text-[#94a3b8]">
          本层暂未布置设备点位
        </div>
      ) : useTwoCol ? (
        <div
          className={cn(
            'grid min-h-0 flex-1 grid-cols-2 content-start overflow-hidden',
            ultraCompact ? 'gap-[3.5px] p-[6px]' : 'gap-[5px] p-[8px]',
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
                  'flex min-w-0 items-center gap-[6px] rounded-[7px] border border-[#eceef2] bg-white',
                  ultraCompact ? 'px-[5.5px] py-[3px]' : 'px-[6.5px] py-[4.5px]',
                )}
              >
                <OwnerProductBadge
                  imageUrl={row.imageUrl}
                  deviceType={row.deviceType}
                  alt={displayName !== '待选型' ? displayName : row.typeName}
                  sizeClass={ultraCompact ? 'size-[18px]' : 'size-[20px]'}
                  markerClass="size-[12px]"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-[3px]">
                    <p
                      className={cn(
                        'truncate font-medium leading-tight text-[#111318]',
                        ultraCompact ? 'text-[9.5px]' : 'text-[10.5px]',
                      )}
                    >
                      {row.typeName}
                    </p>
                    <span className="doc-latin shrink-0 text-[9.5px] font-semibold text-[#334155] tabular-nums">
                      ×{row.count}
                    </span>
                  </div>
                  <p
                    className={cn(
                      'truncate leading-tight text-[#64748b]',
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
        <div className="flex min-h-0 flex-1 flex-col divide-y divide-[#eef0f3] overflow-hidden bg-white px-[13px]">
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
                className="flex min-w-0 items-center gap-[9px] py-[7px]"
              >
                <OwnerProductBadge
                  imageUrl={row.imageUrl}
                  deviceType={row.deviceType}
                  alt={displayName !== '待选型' ? displayName : row.typeName}
                  sizeClass="size-[24px]"
                  markerClass="size-[15px]"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-[6px]">
                    <p className="truncate text-[11.5px] font-medium leading-tight text-[#111318]">
                      {row.typeName}
                    </p>
                    <span className="doc-latin shrink-0 rounded-full bg-[#f1f5f9] px-[6px] py-[1px] text-[10px] font-semibold text-[#0f172a] tabular-nums">
                      ×{row.count}
                    </span>
                  </div>
                  <p className="truncate text-[9.5px] text-[#64748b]" title={rawTitle}>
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
  const subtitle = `${s.sheet.name} · ${s.roomCount} 个功能区 · ${s.typeCount} 类实有设备，配合右侧实景参考一目了然`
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
        meta={`共 ${s.points.length} 个点位`}
      />

      <div
        data-slot="owner-overview-stage"
        className="flex min-h-0 flex-1 items-stretch gap-[18px] overflow-hidden"
      >
        {/* 左 ~64%：大画幅全屋 2D 设备总图 */}
        <div className="flex min-w-0 flex-1 flex-col gap-[10px]">
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-[16px] border border-[#e5e7eb] bg-white p-[14px]">
            <OwnerPlanSvg
              sheet={s.sheet}
              points={s.points}
              areas={s.areas}
              width={816}
              height={620}
              markerSizePx={s.points.length > 56 ? 20 : s.points.length > 36 ? 22 : 25}
              idPrefix={`owner-overview-${s.sheet.id}`}
            />
          </div>
          <div className="flex shrink-0 items-center justify-between gap-[16px] px-[2px]">
            <OwnerPlanLegend
              points={s.points}
              imageByType={s.deviceImageByType}
              className="max-h-[36px] overflow-hidden"
            />
            <span className="shrink-0 text-[10px] text-[#94a3b8]">尺寸与位置以现场复核为准</span>
          </div>
        </div>

        {/* 右 ~36%：归家实景印象 + 全屋实有品类清单（零截断） */}
        <div className="flex w-[458px] shrink-0 flex-col gap-[12px] overflow-hidden">
          <figure className="relative h-[222px] w-full shrink-0 overflow-hidden rounded-[14px] border border-[#e5e7eb] bg-[#0f172a]">
            <img
              src={entryPhoto.src}
              alt={entryPhoto.alt}
              loading="eager"
              decoding="sync"
              className="size-full object-cover object-center"
            />
            <div
              aria-hidden
              className="pointer-events-none absolute inset-x-0 bottom-0 h-[84px] bg-gradient-to-t from-black/72 via-black/30 to-transparent"
            />
            <figcaption className="absolute inset-x-[14px] bottom-[11px] flex flex-col gap-[3px] text-white">
              <span className="w-fit rounded-full bg-white/18 px-[8px] py-[2px] text-[9.5px] font-medium tracking-[0.04em] backdrop-blur-xs">
                {entryPhoto.badge}
              </span>
              <span className="text-[11.5px] leading-snug font-medium text-white/95">
                {entryPhoto.caption}
              </span>
            </figcaption>
          </figure>

          <CompactAllCategoriesPanel rows={s.rows} />
        </div>
      </div>
    </OwnerSlide>
  )
}
