/* eslint-disable @next/next/no-img-element -- 方案书导出 PDF 与打印须使用同源 <img> 确保完整内嵌 */
/**
 * 动态 2D 系统专图 + 无框实景画报右栏（Issue #894）：
 * - 左 62% 无框 2D 专业布局图直接印在 `#fdfcfa` 画册棉纸上（8 方向编号避让 + 覆盖/感应波纹）；
 * - 右 38% 细竖线分隔右栏：无缝锐角实景图（照片零压字，图下 1 行小字注）→ 细横线 → 无框大号统计数字 → 舒展印刷体解读 → 1 行清爽空间文字 + 1 行静谧施工注脚。
 */
import { cn } from '@/lib/utils'

import type { DeckPoint } from '../deck/model'
import { DeckTable, type DeckCtx } from '../deck/parts'
import { OwnerChapterHeader, OwnerPlanLegend, OwnerSlide } from './chrome'
import { cleanOwnerProductName, ownerSubsystemAnchor } from './label-utils'
import type {
  OwnerDeckModel,
  OwnerDeckPoint,
  OwnerSubsystemSection,
  OwnerSubsystemSheet,
} from './model'
import { OwnerPlanSvg } from './plan-svg'
import {
  buildSubsystemCompactTip,
  buildSubsystemStoryBullets,
  pickSubsystemPhotos,
} from './scene-assets'

const MAX_ROOM_NAMES_INLINE = 14

export function OwnerSubsystemStoryPage({
  model,
  section,
  s,
  allFloorPoints,
  allProjectPoints,
  sheetIdx = 0,
  anchorId,
  no,
  total,
}: {
  model: OwnerDeckModel
  section: OwnerSubsystemSection
  s: OwnerSubsystemSheet
  allFloorPoints: DeckPoint[]
  allProjectPoints: readonly OwnerDeckPoint[]
  sheetIdx?: number
  anchorId?: string
  no: number
  total: number
}) {
  const floorSuffix = section.sheets.length > 1 ? ` · ${s.floorName}` : ''
  const title = `${section.title}${floorSuffix}`
  const photos = pickSubsystemPhotos(section.key, s.points, allProjectPoints)
  const storyBullets = buildSubsystemStoryBullets(section.key, s.points, allProjectPoints)
  const compactTip = buildSubsystemCompactTip(section.key, s.points)
  const hasWaves = s.points.some((p) =>
    [
      'ac-router',
      'ap-node',
      'ceiling-ap',
      'motion-sensor',
      'smoke-sensor',
      'water-sensor',
    ].includes(p.deviceType),
  )

  const visibleRooms = s.roomGroups.slice(0, MAX_ROOM_NAMES_INLINE)
  const hiddenRoomCount = Math.max(0, s.roomGroups.length - visibleRooms.length)
  const roomLineText = [
    ...visibleRooms.map((r) => `${r.roomName} ${r.count}`),
    ...(hiddenRoomCount > 0 ? [`等 ${s.roomGroups.length} 间`] : []),
  ].join(' · ')
  const dualPhotos = photos.length >= 2

  return (
    <OwnerSlide
      anchorId={anchorId ?? ownerSubsystemAnchor(section.key, sheetIdx)}
      model={model}
      chapterLabel={`${section.shortTitle}${floorSuffix}`}
      no={no}
      total={total}
      name={`${section.title}${floorSuffix}`}
    >
      <OwnerChapterHeader
        no={no}
        title={title}
        subtitle={`${section.subtitle}${hasWaves ? ' · 已叠加覆盖与感应波纹示意' : ''}`}
        meta={`本页 ${s.points.length} 处点位`}
      />

      <div
        data-slot={`owner-subsystem-${section.key}`}
        className="flex min-h-0 flex-1 items-stretch gap-[28px] overflow-hidden border-t border-[#e4e2dc] pt-[18px]"
      >
        {/* 左 62%：无框高精 2D 专业布局图 */}
        <div className="flex w-[794px] shrink-0 flex-col justify-between gap-[12px]">
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden">
            <OwnerPlanSvg
              sheet={s.sheet}
              points={s.points}
              areas={s.areas}
              allPointsForCrop={allFloorPoints}
              width={788}
              height={642}
              markerSizePx={s.points.length > 36 ? 24 : 28}
              idPrefix={`owner-sub-${section.key}-${s.sheet.id}`}
              showCodes
              showEffects
            />
          </div>
          <div className="flex shrink-0 items-end justify-between gap-[14px] border-t border-[#e4e2dc] pt-[10px]">
            <OwnerPlanLegend
              points={s.points}
              imageByType={s.deviceImageByType}
              className="max-h-[38px] overflow-hidden"
            />
            <span className="doc-latin shrink-0 text-[9.5px] tracking-[0.04em] text-[#9a9892] tabular-nums">
              覆盖 {s.roomGroups.length} 个空间
            </span>
          </div>
        </div>

        {/* 1px 建筑发丝竖线分隔 */}
        <div className="w-px shrink-0 bg-[#e4e2dc]" aria-hidden />

        {/* 右 38%：锐角实景图（图下轻注）→ 大号统计 → 印刷体解读 → 1 行空间文字 + 1 行施工注脚 */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col justify-between gap-[14px] overflow-hidden">
          <div className="flex min-h-0 flex-col gap-[16px]">
            {/* 实景演示图：零压字、零贴片、零渐变 */}
            <div
              data-slot="owner-subsystem-photos"
              className={cn('shrink-0', dualPhotos ? 'grid grid-cols-2 gap-[10px]' : 'block')}
            >
              {photos.map((photo) => (
                <figure key={`${photo.src}-${photo.badge}`} className="min-w-0 space-y-[6px]">
                  <div
                    className={cn(
                      'w-full overflow-hidden rounded-[2px] bg-[#ebe7df]',
                      dualPhotos ? 'aspect-[4/3]' : 'aspect-[16/9]',
                    )}
                  >
                    <img
                      src={photo.src}
                      alt={photo.alt}
                      loading="eager"
                      decoding="sync"
                      className="size-full object-cover object-center"
                    />
                  </div>
                  <figcaption className="text-[10px] leading-[1.42] text-[#6b6b68]">
                    <span className="mr-[6px] font-medium text-[#18181b]">{photo.badge}</span>
                    <span>{photo.caption}</span>
                  </figcaption>
                </figure>
              ))}
            </div>

            {/* 无框大号统计数字 */}
            <div
              className={cn(
                'grid shrink-0 gap-[18px] border-y border-[#e4e2dc] py-[13px]',
                s.stats.length >= 3
                  ? 'grid-cols-3'
                  : s.stats.length === 2
                    ? 'grid-cols-2'
                    : 'grid-cols-1',
              )}
            >
              {s.stats.map((st) => (
                <div key={st.label} className="min-w-0">
                  <p className="truncate text-[10px] tracking-[0.08em] text-[#9a9892]">
                    {st.label}
                  </p>
                  <p className="doc-latin mt-[4px] text-[30px] leading-none font-light tracking-[-0.03em] text-[#18181b] tabular-nums">
                    {st.count}
                  </p>
                </div>
              ))}
            </div>

            {/* 无框舒展印刷体生活解读 */}
            <div className="space-y-[10px]">
              <h3 className="text-[11px] font-semibold tracking-[0.14em] text-[#8f744b]">
                设计说明与居住体验
              </h3>
              <ul className="space-y-[10px]">
                {storyBullets.map((line) => (
                  <li
                    key={line}
                    className={cn(
                      'flex items-start gap-[10px] text-[#18181b]/88',
                      dualPhotos ? 'text-[12px] leading-[1.6]' : 'text-[12.5px] leading-[1.68]',
                    )}
                  >
                    <span aria-hidden className="mt-[9px] h-px w-[10px] shrink-0 bg-[#8f744b]" />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* 底部细线分隔：1 行清爽空间文字 + 1 行静谧施工注脚 */}
          <div className="shrink-0 space-y-[10px] border-t border-[#e4e2dc] pt-[12px]">
            <p className="text-[11px] leading-[1.6] text-[#18181b]">
              <span className="mr-[8px] text-[10px] tracking-[0.12em] text-[#9a9892]">
                覆盖空间
              </span>
              {roomLineText}
            </p>
            <p
              data-slot="owner-subsystem-tips"
              className="text-[10.5px] leading-[1.52] text-[#6b6b68]"
            >
              <span className="mr-[6px] font-medium text-[#18181b]">施工注脚</span>
              {compactTip}
            </p>
          </div>
        </div>
      </div>
    </OwnerSlide>
  )
}

/** 专图中未关联图纸坐标的真实点位诚实汇总页（不静默丢失） */
export function OwnerSubsystemUnmappedPage({
  ctx,
  model,
  section,
  anchorId,
  no,
  total,
}: {
  ctx: DeckCtx
  model: OwnerDeckModel
  section: OwnerSubsystemSection
  anchorId?: string
  no: number
  total: number
}) {
  return (
    <OwnerSlide
      anchorId={anchorId}
      model={model}
      chapterLabel={`${section.shortTitle} · 待定位`}
      no={no}
      total={total}
      name={`${section.title} · 待上图点位`}
    >
      <OwnerChapterHeader
        no={no}
        title={`${section.title} · 待定位设备汇总`}
        subtitle={`共 ${section.unmappedPoints.length} 个实有设备点位尚未绑定楼层底图坐标，已完整保留清单`}
      />
      <div className="border-t border-[#e4e2dc] pt-[16px]">
        <DeckTable
          ctx={ctx}
          columns={[
            { label: '设备类别', className: 'w-[180px]' },
            { label: '产品型号', className: 'w-[420px]' },
            { label: '点位编号', className: 'w-[280px]' },
            { label: '数量', className: 'w-[120px] text-right' },
            { label: '所在空间', className: 'w-[220px]' },
          ]}
          rows={section.unmappedRows.map((r) => [
            <span key="t" className="font-semibold text-[#18181b]">
              {r.typeName}
            </span>,
            <span key="m" className="text-[#6b6b68]">
              {
                cleanOwnerProductName({
                  name: r.modelLabel,
                  brand: r.brand,
                  pending: !r.modelLabel || r.modelLabel === '待选型',
                }).displayName
              }
            </span>,
            <span key="c" className="doc-latin text-[#18181b] tabular-nums">
              {r.codesLabel}
            </span>,
            <span key="q" className="doc-latin tabular-nums">
              ×{r.count}
              {r.unit}
            </span>,
            <span key="r" className="text-[#6b6b68]">
              {r.roomsLabel}
            </span>,
          ])}
        />
      </div>
    </OwnerSlide>
  )
}
