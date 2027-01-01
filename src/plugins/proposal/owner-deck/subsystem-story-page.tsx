/* eslint-disable @next/next/no-img-element -- 方案书导出 PDF 与打印须使用同源 <img> 确保完整内嵌 */
/**
 * 动态 2D 系统专图 + 实景素材演示 + 大白话解读页（Issue #892）：
 * - 严格按本屋实有设备动态出页，无某系统绝不出空页；
 * - 左 ~60% 高精 2D 专业图（8 方向编号避让 + 开关键数角标 + Wi-Fi/传感覆盖波纹）；
 * - 右 ~40% 上方高清实景演示（灯光开关页支持 `02` vs `11` 日夜绝配对比！），下方大白话解读 + 房间覆盖胶囊 + 一句水电提醒。
 */
import { RoomIconBadge } from '@/components/room-icon-badge'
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

const MAX_ROOM_PILLS = 12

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

  const visibleRooms = s.roomGroups.slice(0, MAX_ROOM_PILLS)
  const hiddenRoomCount = Math.max(0, s.roomGroups.length - visibleRooms.length)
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
        className="flex min-h-0 flex-1 items-stretch gap-[18px] overflow-hidden"
      >
        {/* 左 ~60%：高精 2D 专业系统图 */}
        <div className="flex w-[788px] shrink-0 flex-col gap-[10px]">
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-[16px] border border-[#e5e7eb] bg-white p-[12px]">
            <OwnerPlanSvg
              sheet={s.sheet}
              points={s.points}
              areas={s.areas}
              allPointsForCrop={allFloorPoints}
              width={762}
              height={624}
              markerSizePx={s.points.length > 36 ? 24 : 28}
              idPrefix={`owner-sub-${section.key}-${s.sheet.id}`}
              showCodes
              showEffects
            />
          </div>
          <div className="flex shrink-0 items-center justify-between gap-[14px] px-[2px]">
            <OwnerPlanLegend
              points={s.points}
              imageByType={s.deviceImageByType}
              className="max-h-[36px] overflow-hidden"
            />
            <span className="doc-latin shrink-0 text-[10px] text-[#94a3b8] tabular-nums">
              {s.roomGroups.length} 个空间覆盖
            </span>
          </div>
        </div>

        {/* 右 ~40%：实景素材演示 + 大白话解读 + 房间覆盖胶囊 + 一句水电提醒 */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-[12px] overflow-hidden">
          {/* 上：1 张主实景 OR 2 张日夜/双场景对比 */}
          <div
            data-slot="owner-subsystem-photos"
            className={cn(
              'shrink-0 overflow-hidden',
              dualPhotos ? 'grid grid-cols-2 gap-[10px]' : 'block',
            )}
          >
            {photos.map((photo) => (
              <figure
                key={`${photo.src}-${photo.badge}`}
                className={cn(
                  'relative overflow-hidden rounded-[14px] border border-[#e5e7eb] bg-[#0f172a]',
                  dualPhotos ? 'h-[196px]' : 'h-[282px]',
                )}
              >
                <img
                  src={photo.src}
                  alt={photo.alt}
                  loading="eager"
                  decoding="sync"
                  className="size-full object-cover object-center"
                />
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-[78px] bg-gradient-to-t from-black/76 via-black/32 to-transparent"
                />
                <figcaption className="absolute inset-x-[12px] bottom-[10px] flex flex-col gap-[3px] text-white">
                  <span className="w-fit rounded-full bg-white/20 px-[7px] py-[1.5px] text-[9px] font-semibold tracking-[0.04em] backdrop-blur-xs">
                    {photo.badge}
                  </span>
                  <span className="line-clamp-2 text-[10.5px] leading-[1.35] font-medium text-white/95">
                    {photo.caption}
                  </span>
                </figcaption>
              </figure>
            ))}
          </div>

          {/* 中：关键数量紧凑栏 */}
          <div
            className={cn(
              'grid shrink-0 divide-x divide-[#e5e7eb] rounded-[12px] border border-[#e5e7eb] bg-white py-[9px]',
              s.stats.length >= 3
                ? 'grid-cols-3'
                : s.stats.length === 2
                  ? 'grid-cols-2'
                  : 'grid-cols-1',
            )}
          >
            {s.stats.map((st) => (
              <div key={st.label} className="px-[14px]">
                <p className="truncate text-[10.5px] text-[#64748b]">{st.label}</p>
                <p className="doc-latin mt-[3px] text-[22px] leading-none font-light text-[#111318] tabular-nums">
                  {st.count}
                </p>
              </div>
            ))}
          </div>

          {/* 下：大白话体验解读 + 房间覆盖胶囊 */}
          <div className="flex min-h-0 flex-1 flex-col justify-between gap-[10px] overflow-hidden rounded-[14px] border border-[#e5e7eb] bg-[#fafafa] p-[16px]">
            <div className="space-y-[10px]">
              <div className="flex items-center justify-between gap-[8px]">
                <h3 className="text-[13px] font-semibold tracking-[-0.01em] text-[#111318]">
                  为什么这么配 · 住起来多省心
                </h3>
                <span className="text-[10px] text-[#94a3b8]">按本屋实配生成</span>
              </div>
              <ul className="space-y-[10px]">
                {storyBullets.map((line) => (
                  <li
                    key={line}
                    className={cn(
                      'flex items-start gap-[8px] text-[#334155]',
                      dualPhotos ? 'text-[12px] leading-[1.55]' : 'text-[12.5px] leading-[1.64]',
                    )}
                  >
                    <span
                      aria-hidden
                      className="mt-[7px] size-[5px] shrink-0 rounded-full bg-[#0f172a]"
                    />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-[6px] border-t border-[#e8ebf0] pt-[10px]">
              <p className="text-[10.5px] font-medium text-[#64748b]">覆盖空间</p>
              <div className="flex flex-wrap gap-[5px]">
                {visibleRooms.map((r) => (
                  <span
                    key={r.roomName}
                    className="inline-flex items-center gap-[4px] rounded-full bg-white px-[7px] py-[2.5px] text-[10px] text-[#334155] ring-1 ring-[#e2e8f0]"
                  >
                    <RoomIconBadge
                      name={r.roomName}
                      size="xs"
                      className="size-[14px] rounded-[4px]"
                    />
                    <span className="max-w-[84px] truncate">{r.roomName}</span>
                    <span className="doc-latin font-semibold text-[#0f172a] tabular-nums">
                      {r.count}
                    </span>
                  </span>
                ))}
                {hiddenRoomCount > 0 ? (
                  <span className="inline-flex items-center rounded-full bg-[#f1f5f9] px-[8px] py-[2.5px] text-[10px] text-[#64748b]">
                    其余 {hiddenRoomCount} 间
                  </span>
                ) : null}
              </div>
            </div>
          </div>

          {/* 底部一句水电/安装关键提醒 */}
          <div
            data-slot="owner-subsystem-tips"
            className="shrink-0 rounded-[11px] border border-[#e5e7eb] bg-white px-[14px] py-[9px]"
          >
            <p className="text-[10.5px] leading-[1.48] text-[#475569]">
              <span className="mr-[6px] font-semibold text-[#111318]">施工提醒</span>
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
      <div className="rounded-[14px] border border-[#e5e7eb] bg-white p-[20px]">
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
            <span key="t" className="font-semibold text-[#111318]">
              {r.typeName}
            </span>,
            <span key="m" className="text-[#475569]">
              {
                cleanOwnerProductName({
                  name: r.modelLabel,
                  brand: r.brand,
                  pending: !r.modelLabel || r.modelLabel === '待选型',
                }).displayName
              }
            </span>,
            <span key="c" className="doc-latin text-[#334155] tabular-nums">
              {r.codesLabel}
            </span>,
            <span key="q" className="doc-latin tabular-nums">
              ×{r.count}
              {r.unit}
            </span>,
            <span key="r" className="text-[#64748b]">
              {r.roomsLabel}
            </span>,
          ])}
        />
      </div>
    </OwnerSlide>
  )
}
