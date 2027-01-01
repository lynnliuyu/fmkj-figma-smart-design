/* eslint-disable @next/next/no-img-element -- 方案书导出 PDF 与打印须使用同源 <img> 确保完整内嵌 */
/**
 * 动态 2D 系统专图 + 画廊双联对比实景（Issue #898，对齐 direction-c c-02-lighting）：
 * - 左 48% 冷调雪花石膏 `#f6f7f8` 展板装裱降饱和 2D 专业布局图（8 方向避让编号 + 覆盖波纹）+ 底部铭牌图例；
 * - 右 52% 顶部锐角日夜对比/单幅实景（零压字，图下 1 行轻注）+ 矿石松绿眉标 + 轻字重大标题 + 简练大白话解读 + 底部大号静谧数字与 1 行工长注脚。
 */
import { cn } from '@/lib/utils'

import type { DeckPoint } from '../deck/model'
import { DeckTable, type DeckCtx } from '../deck/parts'
import { OwnerChapterHeader, OwnerPlanLegend, OwnerSlide } from './chrome'
import { cleanOwnerProductName, ownerSubsystemAnchor } from './label-utils'
import type {
  OwnerDeckModel,
  OwnerDeckPoint,
  OwnerSubsystemKey,
  OwnerSubsystemSection,
  OwnerSubsystemSheet,
} from './model'
import { OwnerPlanSvg } from './plan-svg'
import {
  buildSubsystemCompactTip,
  buildSubsystemStoryBullets,
  pickSubsystemPhotos,
} from './scene-assets'

const hasType = (points: readonly OwnerDeckPoint[], ...types: string[]): boolean => {
  const set = new Set(types)
  return points.some((p) => set.has(p.deviceType))
}

function buildSubsystemEditorial(
  key: OwnerSubsystemKey,
  section: OwnerSubsystemSection,
  sheetPoints: readonly OwnerDeckPoint[],
  roomCount: number,
  allProjectPoints: readonly OwnerDeckPoint[],
): { eyebrow: string; headline: string; body: string } {
  const hasNet = hasType(sheetPoints, 'ac-router', 'ap-node', 'ceiling-ap', 'network-panel')
  const hasCam = hasType(sheetPoints, 'camera')
  const hasLock = hasType(sheetPoints, 'smart-lock')
  const hasCurtain = hasType(sheetPoints, 'curtain-track')
  const hasSmoke = hasType(sheetPoints, 'smoke-sensor')
  const hasWater = hasType(sheetPoints, 'water-sensor')
  const hasMotion = hasType(sheetPoints, 'motion-sensor')
  const hasPanel = hasType(sheetPoints, 'touch-panel')
  const hasSpeaker = hasType(sheetPoints, 'speaker')
  const hasVrf = hasType(sheetPoints, 'vrf-controller')
  const hasSwitch = hasType(sheetPoints, 'switch-1', 'switch-2', 'switch-3', 'switch-4')
  const hasStrip = hasType(sheetPoints, 'light-strip')
  const bullets = buildSubsystemStoryBullets(key, sheetPoints, allProjectPoints)

  if (key === 'switch-lighting') {
    return {
      eyebrow: '光环境与墙面交互',
      headline: hasStrip ? '白天自然通透，夜晚柔光不刺眼。' : '分区清晰布光，按墙切换同样顺手。',
      body: hasSwitch
        ? `将本层 ${sheetPoints.length} 处照明与开关精准落在 ${roomCount} 个空间的动线之上。${bullets.join('')}`
        : `将本层 ${sheetPoints.length} 处照明点位分布在 ${roomCount} 个空间里。${bullets.join('')}`,
    }
  }

  if (key === 'wifi-security') {
    if (hasNet && hasCam) {
      return {
        eyebrow: '隐形组网与安防看护',
        headline: '信号藏进吊顶，动线随时看得见。',
        body: `本层共 ${sheetPoints.length} 处网络与看护点位，覆盖 ${roomCount} 个空间。${bullets.join('')}`,
      }
    }
    if (hasNet) {
      return {
        eyebrow: '全屋无线网络覆盖',
        headline: '信号藏进吊顶，每个角落满格漫游。',
        body: `本层共 ${sheetPoints.length} 处网络点位，覆盖 ${roomCount} 个空间。${bullets.join('')}`,
      }
    }
    return {
      eyebrow: '安防看护视角',
      headline: '关键动线安静守护，居家随时可遮挡。',
      body: `本层共 ${sheetPoints.length} 处看护点位，覆盖 ${roomCount} 个空间。${bullets.join('')}`,
    }
  }

  if (key === 'sensor-lock-curtain') {
    const eyebrow = section.shortTitle
    let headline = '把繁琐留给系统，把安心留给日常。'
    if (hasLock && hasCurtain) headline = '推门有迎宾，起夜与晨光都刚刚好。'
    else if (hasLock) headline = '无感入户守护，出门少带一把钥匙。'
    else if (hasSmoke || hasWater) headline = '隐蔽风险 24 小时盯防，异常立刻提醒。'
    else if (hasMotion) headline = '光跟着脚步走，深夜起夜不刺眼。'
    else if (hasCurtain) headline = '晨光准时拉开，夜晚安静合拢。'
    return {
      eyebrow,
      headline,
      body: `本层共 ${sheetPoints.length} 处传感与执行点位，分布于 ${roomCount} 个空间。${bullets.join('')}`,
    }
  }

  // gateway-climate-other
  const headline = hasPanel
    ? '墙面轻轻一点，全屋场景即刻切换。'
    : hasVrf
      ? '回家前先调好温度，出门一键节能。'
      : hasSpeaker
        ? '开口轻唤一声，灯光与场景马上回应。'
        : '本地中枢稳坐核心，断网依然秒响应。'
  return {
    eyebrow: section.shortTitle,
    headline,
    body: `本层共 ${sheetPoints.length} 处中枢与拓展点位，统筹 ${roomCount} 个空间协作。${bullets.join('')}`,
  }
}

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
  const photos = pickSubsystemPhotos(section.key, s.points, allProjectPoints)
  const editorial = buildSubsystemEditorial(
    section.key,
    section,
    s.points,
    s.roomGroups.length,
    allProjectPoints,
  )
  const compactTip = buildSubsystemCompactTip(section.key, s.points)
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
      <div
        data-slot={`owner-subsystem-${section.key}`}
        className="grid min-h-0 flex-1 grid-cols-[610px_minmax(0,1fr)] gap-[54px] overflow-hidden"
      >
        {/* 左 48%：冷调雪花石膏 `#f6f7f8` 画廊展板 + 降饱和 2D 专图 + 极简铭牌 */}
        <div className="flex min-h-0 min-w-0 flex-col">
          <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-[#f6f7f8] p-[18px]">
            <OwnerPlanSvg
              sheet={s.sheet}
              points={s.points}
              areas={s.areas}
              allPointsForCrop={allFloorPoints}
              width={574}
              height={594}
              markerSizePx={s.points.length > 36 ? 22 : 26}
              idPrefix={`owner-sub-${section.key}-${s.sheet.id}`}
              showCodes
              showEffects
              galleryTone
            />
          </div>
          <div className="shrink-0 space-y-[7px] pt-[12px]">
            <div className="flex items-baseline justify-between gap-[14px]">
              <span className="truncate text-[12px] font-normal text-[#141414]">
                图版 · {section.shortTitle}
                {floorSuffix}（{s.points.length} 处）
              </span>
              <span className="doc-latin shrink-0 text-[10.5px] font-light text-[#8c929a] tabular-nums">
                {s.roomGroups.length} 个空间
              </span>
            </div>
            <OwnerPlanLegend
              points={s.points}
              imageByType={s.deviceImageByType}
              className="max-h-[36px] overflow-hidden"
            />
          </div>
        </div>

        {/* 右 52%：锐角实景双联/单图（零压字）+ 矿石松绿眉标 + 轻字重大标题 + 简练大白话 + 底部大号静谧数字 */}
        <div className="flex min-h-0 min-w-0 flex-col justify-between gap-[18px] overflow-hidden">
          <div
            data-slot="owner-subsystem-photos"
            className={cn('shrink-0', dualPhotos ? 'grid grid-cols-2 gap-[14px]' : 'block')}
          >
            {photos.map((photo, idx) => {
              const lightingTemp =
                section.key === 'switch-lighting' && idx === 0
                  ? '4000K'
                  : section.key === 'switch-lighting' && idx === 1
                    ? '2700K'
                    : null
              return (
                <figure key={`${photo.src}-${photo.badge}`} className="min-w-0 space-y-[8px]">
                  <div
                    className={cn(
                      'overflow-hidden bg-[#e8eaec]',
                      dualPhotos ? 'aspect-[16/10] w-full' : 'aspect-[16/9] w-full max-w-[562px]',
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
                  <figcaption className="flex items-baseline justify-between gap-[8px] text-[11px] font-light text-[#5a5f66]">
                    <span className="truncate">
                      {!photo.caption.startsWith(photo.badge.slice(0, 2)) ? (
                        <span className="mr-[6px] font-normal text-[#141414]">{photo.badge}</span>
                      ) : null}
                      {photo.caption}
                    </span>
                    {lightingTemp ? (
                      <em className="doc-latin shrink-0 text-[10px] not-italic text-[#8c929a]">
                        {lightingTemp}
                      </em>
                    ) : null}
                  </figcaption>
                </figure>
              )
            })}
          </div>

          <div className="flex min-h-0 flex-col justify-end space-y-[16px]">
            <div className="space-y-[12px]">
              <p className="text-[11.5px] font-normal tracking-[0.16em] text-[#2c3d39]">
                {editorial.eyebrow}
              </p>
              <h2 className="doc-display text-[36px] leading-[1.18] font-light tracking-[-0.02em] text-[#141414]">
                {editorial.headline}
              </h2>
              <p className="line-clamp-3 max-w-[600px] text-[14.5px] font-light leading-[1.7] text-[#5a5f66]">
                {editorial.body}
              </p>
            </div>

            <div className="flex items-end justify-between gap-[24px] border-t border-[#e6e8eb] pt-[18px]">
              <div className="flex shrink-0 items-end gap-[42px]">
                {s.stats.slice(0, 3).map((st) => (
                  <div key={st.label} className="space-y-[4px]">
                    <strong className="doc-latin block text-[28px] leading-none font-light text-[#141414] tabular-nums">
                      {st.count} 处
                    </strong>
                    <span className="block text-[11.5px] font-light text-[#5a5f66]">
                      {st.label}
                    </span>
                  </div>
                ))}
              </div>
              <p
                data-slot="owner-subsystem-tips"
                className="line-clamp-2 max-w-[270px] text-right text-[10.5px] font-light leading-[1.45] text-[#8c929a]"
              >
                {compactTip}
              </p>
            </div>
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
        title={`${section.title} · 待定位设备汇总`}
        subtitle={`共 ${section.unmappedPoints.length} 个实有设备点位尚未绑定楼层底图坐标，已完整保留清单`}
      />
      <div className="border-t border-[#e6e8eb] pt-[16px]">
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
            <span key="t" className="font-medium text-[#141414]">
              {r.typeName}
            </span>,
            <span key="m" className="text-[#5a5f66]">
              {
                cleanOwnerProductName({
                  name: r.modelLabel,
                  brand: r.brand,
                  pending: !r.modelLabel || r.modelLabel === '待选型',
                }).displayName
              }
            </span>,
            <span key="c" className="doc-latin text-[#141414] tabular-nums">
              {r.codesLabel}
            </span>,
            <span key="q" className="doc-latin tabular-nums">
              ×{r.count}
              {r.unit}
            </span>,
            <span key="r" className="text-[#5a5f66]">
              {r.roomsLabel}
            </span>,
          ])}
        />
      </div>
    </OwnerSlide>
  )
}
