/* eslint-disable @next/next/no-img-element -- 方案书导出 PDF 与打印须使用同源 <img> 确保完整内嵌 */
/**
 * 动态 2D 分系统专图 + 画廊极简左右正交外引线 + 大画幅底部实景带（Issue #898 / #904 / #910）：
 * - 顶部清爽编辑栏（矿石松绿眉标 + 大标题 + 1 句空间导语 + 右侧克制大号核心统计数字）；
 * - 中部冷调雪花石膏 `#f6f7f8` 展板：居中 2D 炭墨分系统专图（620×488）+ R=8px 零交叉正交折线 + 左右极简三要素图注；
 * - 底部全新宽幅 16:9 高清实景带（双图各 384×216 / 单图 426×240，零裁切，面积放大 8×+）+ 体验亮点与工长要点；
 * - 严禁出现「去京东买」网页按钮、「展开其余 X 项」折叠按钮、内部 SKU 编号与厚重圆角阴影卡片；
 * - 严守标准 A4 横版 1440×1018（297mm×210mm）画册比例与横版 PDF 零溢出。
 */
import { cn } from '@/lib/utils'

import type { DeckPoint } from '../deck/model'
import { DeckTable, type DeckCtx } from '../deck/parts'
import {
  computeSubsystemCalloutLayout,
  DEFAULT_CALLOUT_STAGE,
  type PlacedCalloutItem,
} from './callout-layout'
import { OwnerChapterHeader, OwnerProductBadge, OwnerSlide } from './chrome'
import { cleanOwnerProductName, ownerSubsystemAnchor } from './label-utils'
import {
  safeOwnerProductImageUrl,
  type OwnerDeckModel,
  type OwnerDeckPoint,
  type OwnerSubsystemKey,
  type OwnerSubsystemSection,
  type OwnerSubsystemSheet,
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

  if (key === 'switch-lighting') {
    return {
      eyebrow: '光环境与墙面交互',
      headline: hasStrip ? '白天自然通透，夜晚柔光不刺眼。' : '分区清晰布光，按墙切换同样顺手。',
      body: hasSwitch
        ? `本层 ${sheetPoints.length} 处照明与开关精准落位于 ${roomCount} 个空间。`
        : `本层 ${sheetPoints.length} 处照明点位分布于 ${roomCount} 个空间。`,
    }
  }

  if (key === 'wifi-security') {
    if (hasNet && hasCam) {
      return {
        eyebrow: '隐形组网与安防看护',
        headline: '信号藏进吊顶，动线随时看得见。',
        body: `本层 ${sheetPoints.length} 处网络与看护点位覆盖 ${roomCount} 个空间。`,
      }
    }
    if (hasNet) {
      return {
        eyebrow: '全屋无线网络覆盖',
        headline: '信号藏进吊顶，每个角落满格漫游。',
        body: `本层 ${sheetPoints.length} 处网络点位覆盖 ${roomCount} 个空间。`,
      }
    }
    return {
      eyebrow: '安防看护视角',
      headline: '关键动线安静守护，居家随时可遮挡。',
      body: `本层 ${sheetPoints.length} 处看护点位覆盖 ${roomCount} 个空间。`,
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
      body: `本层 ${sheetPoints.length} 处传感与执行点位分布于 ${roomCount} 个空间。`,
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
    body: `本层 ${sheetPoints.length} 处中枢与拓展点位统筹 ${roomCount} 个空间协作。`,
  }
}

/** 画廊极简外引线图注：严格仅三要素（商品实图 + 清洗商品名 + ×N），零网页按钮、零厚框阴影、零重压分割线。 */
function GalleryCalloutEntry({ item, isLast }: { item: PlacedCalloutItem; isLast: boolean }) {
  const isLeft = item.side === 'left'
  return (
    <div
      data-slot="owner-callout-item"
      data-callout-side={item.side}
      data-callout-key={item.key}
      className={cn(
        'absolute flex items-center gap-[12px] px-[18px]',
        !isLast && 'border-b border-[#edf0f3]',
        isLeft
          ? 'flex-row justify-between text-left'
          : 'flex-row-reverse justify-between text-right',
      )}
      style={{
        left: item.boxLeft,
        top: item.boxTop,
        width: item.boxWidth,
        height: item.boxHeight,
      }}
    >
      <div
        className={cn(
          'flex min-w-0 flex-1 items-center gap-[10px]',
          isLeft ? 'flex-row' : 'flex-row-reverse',
        )}
      >
        {item.isOverflowSummary ? (
          <span
            aria-hidden
            className="flex size-[38px] shrink-0 items-center justify-center rounded-full bg-[#eaedf0] text-[12px] font-medium text-[#5a5f66]"
          >
            +
          </span>
        ) : (
          <OwnerProductBadge
            imageUrl={item.pending ? null : safeOwnerProductImageUrl(item.imageUrl)}
            deviceType={item.deviceType}
            alt={item.displayName}
            sizeClass="size-[40px]"
            markerClass="size-[22px]"
            showGang
          />
        )}
        <span className="line-clamp-2 min-w-0 text-[12px] font-normal leading-[1.35] text-[#141414]">
          {item.displayName}
        </span>
      </div>
      <span className="doc-latin shrink-0 text-[12.5px] font-normal text-[#5a5f66] tabular-nums">
        ×{item.count}
      </span>
    </div>
  )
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
  const editorial = buildSubsystemEditorial(section.key, section, s.points, s.roomGroups.length)
  const storyBullets = buildSubsystemStoryBullets(section.key, s.points, allProjectPoints)
  const compactTip = buildSubsystemCompactTip(section.key, s.points)
  const dualPhotos = photos.length >= 2
  const singlePhoto = photos[0]

  const layout = computeSubsystemCalloutLayout({
    sheet: s.sheet,
    points: s.points,
    areas: s.areas,
    allPointsForCrop: allFloorPoints,
    deviceRows: s.deviceRows,
    geometry: DEFAULT_CALLOUT_STAGE,
  })
  const { geometry } = layout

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
        className="flex min-h-0 flex-1 flex-col gap-[14px] overflow-hidden"
      >
        {/* 第一段：顶部清爽标题栏 + 右侧克制大号核心统计数字 */}
        <div className="flex h-[104px] shrink-0 items-end justify-between gap-[40px] border-b border-[#e6e8eb] pb-[14px]">
          <div className="flex min-w-0 flex-1 flex-col justify-end space-y-[6px]">
            <p className="text-[11px] font-normal tracking-[0.16em] text-[#2c3d39]">
              {editorial.eyebrow}
              {floorSuffix}
            </p>
            <h2 className="doc-display truncate text-[30px] leading-[1.12] font-light tracking-[-0.02em] text-[#141414]">
              {editorial.headline}
            </h2>
            <p className="truncate text-[12.5px] font-light leading-[1.4] text-[#5a5f66]">
              {editorial.body}
            </p>
          </div>

          <div
            data-slot="owner-subsystem-stats"
            className="flex shrink-0 flex-col items-end justify-end gap-[6px] pb-[1px]"
          >
            <div className="flex items-baseline gap-[28px]">
              {s.stats.slice(0, 3).map((st) => (
                <div key={st.label} className="flex items-baseline gap-[7px]">
                  <strong className="doc-latin text-[26px] leading-none font-light tracking-[-0.015em] text-[#141414] tabular-nums">
                    {st.count} 处
                  </strong>
                  <span className="text-[11.5px] font-light text-[#5a5f66]">{st.label}</span>
                </div>
              ))}
            </div>
            <span className="doc-latin text-[11px] font-light tracking-[0.06em] text-[#8c929a] tabular-nums">
              {s.roomGroups.length} 个空间 · {s.points.length} 处点位
            </span>
          </div>
        </div>

        {/* 第二段：居中炭墨 2D 分系统平面图 + R=8px 零交叉正交折线 + 左右三要素图注 */}
        <div
          data-slot="owner-callout-stage"
          className="relative mx-auto shrink-0 overflow-hidden bg-[#f6f7f8]"
          style={{ width: geometry.stageW, height: geometry.stageH }}
        >
          {/* 居中 2D 平面图 */}
          <div
            className="absolute"
            style={{
              left: geometry.planLeft,
              top: geometry.planTop,
              width: geometry.planW,
              height: geometry.planH,
            }}
          >
            <OwnerPlanSvg
              sheet={s.sheet}
              points={s.points}
              areas={s.areas}
              allPointsForCrop={allFloorPoints}
              width={geometry.planW}
              height={geometry.planH}
              markerSizePx={s.points.length > 36 ? 20 : 24}
              idPrefix={`owner-sub-${section.key}-${s.sheet.id}`}
              showCodes
              showEffects
              galleryTone
            />
          </div>

          {/* 确定性大圆角 R=8px 建筑引线层（白光避让描边 halo + 中性建筑灰 #8E98A4 + 实心锚珠 r=2.5） */}
          <svg
            aria-hidden
            data-slot="owner-callout-lines"
            viewBox={`0 0 ${geometry.stageW} ${geometry.stageH}`}
            className="pointer-events-none absolute inset-0 size-full overflow-visible"
          >
            {layout.all.map((item) => (
              <g key={`line-${item.key}`} data-callout-line={item.key}>
                {/* 极细白光避让描边 halo：穿过墙线或图框边时依然干净利落 */}
                <path
                  d={item.svgPath}
                  fill="none"
                  stroke="#f6f7f8"
                  strokeWidth={3.2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d={item.svgPath}
                  fill="none"
                  stroke="#8e98a4"
                  strokeWidth={1.15}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeDasharray={item.isOverflowSummary ? '3 3' : undefined}
                />
                <circle
                  cx={item.anchorX}
                  cy={item.anchorY}
                  r={2.5}
                  fill={item.color}
                  stroke="#ffffff"
                  strokeWidth={1.2}
                />
              </g>
            ))}
          </svg>

          {/* 左右三要素画廊图注（实图 + 清洗商品名 + ×N） */}
          {layout.left.map((item, idx) => (
            <GalleryCalloutEntry
              key={item.key}
              item={item}
              isLast={idx === layout.left.length - 1}
            />
          ))}
          {layout.right.map((item, idx) => (
            <GalleryCalloutEntry
              key={item.key}
              item={item}
              isLast={idx === layout.right.length - 1}
            />
          ))}
        </div>

        {/* 第三段：底部大画幅 16:9 实景带（双图各 384×216 / 单图 426×240，零裁切）+ 体验亮点与工长要点 */}
        <div className="flex min-h-0 flex-1 items-stretch border-t border-[#e6e8eb] pt-[16px]">
          {dualPhotos ? (
            <div className="flex min-h-0 w-full items-stretch gap-[32px]">
              <div
                data-slot="owner-subsystem-photos"
                className="flex shrink-0 items-start gap-[18px]"
              >
                {photos.slice(0, 2).map((photo, idx) => {
                  const lightingTag =
                    section.key === 'switch-lighting' && idx === 0
                      ? '4000K 日间'
                      : section.key === 'switch-lighting' && idx === 1
                        ? '2700K 夜间'
                        : photo.badge
                  return (
                    <figure
                      key={`${photo.src}-${photo.badge}`}
                      className="flex w-[384px] shrink-0 flex-col"
                    >
                      <div className="aspect-[16/9] h-[216px] w-[384px] overflow-hidden bg-[#e8eaec]">
                        <img
                          src={photo.src}
                          alt={photo.alt}
                          loading="eager"
                          decoding="sync"
                          className="size-full object-cover object-center"
                        />
                      </div>
                      <figcaption
                        className="truncate pt-[8px] text-[11px] leading-[14px] font-light text-[#5a5f66]"
                        title={photo.caption}
                      >
                        <span className="font-normal text-[#141414]">{lightingTag}</span>
                        <span className="mx-[6px] text-[#cbd0d6]" aria-hidden>
                          ·
                        </span>
                        <span>{photo.caption}</span>
                      </figcaption>
                    </figure>
                  )
                })}
              </div>

              <div className="flex min-h-0 min-w-0 flex-1 flex-col justify-between py-[4px]">
                <div className="space-y-[10px]">
                  <p className="text-[11px] font-normal tracking-[0.16em] text-[#2c3d39]">
                    场景体验与要点
                  </p>
                  <ul className="space-y-[8px]">
                    {storyBullets.map((line) => (
                      <li
                        key={line}
                        className="flex items-start gap-[10px] text-[13.5px] leading-[1.52] font-light text-[#3a3f46]"
                      >
                        <span
                          aria-hidden
                          className="mt-[8px] size-[4px] shrink-0 rounded-full bg-[#2c3d39]"
                        />
                        <span>{line}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <p
                  data-slot="owner-subsystem-tips"
                  className="line-clamp-3 border-t border-[#e6e8eb] pt-[12px] text-[11.5px] leading-[1.55] font-light text-[#8c929a]"
                  title={compactTip}
                >
                  <span className="mr-[6px] font-normal text-[#5a5f66]">施工预留</span>
                  {compactTip}
                </p>
              </div>
            </div>
          ) : singlePhoto ? (
            <div data-slot="owner-subsystem-photos" className="flex min-h-0 w-full items-stretch">
              <figure className="flex min-h-0 w-full items-center gap-[36px]">
                <div className="aspect-[16/9] h-[240px] w-[426px] shrink-0 overflow-hidden bg-[#e8eaec]">
                  <img
                    src={singlePhoto.src}
                    alt={singlePhoto.alt}
                    loading="eager"
                    decoding="sync"
                    className="size-full object-cover object-center"
                  />
                </div>
                <figcaption className="flex min-h-0 min-w-0 flex-1 flex-col justify-between self-stretch py-[8px]">
                  <div className="space-y-[10px]">
                    <p className="text-[11px] font-normal tracking-[0.16em] text-[#2c3d39]">
                      {singlePhoto.badge}
                    </p>
                    <p className="text-[19px] leading-[1.35] font-light tracking-[-0.01em] text-[#141414]">
                      {singlePhoto.caption}
                    </p>
                    <ul className="space-y-[6px] pt-[2px]">
                      {storyBullets.map((line) => (
                        <li
                          key={line}
                          className="flex items-start gap-[10px] text-[13.5px] leading-[1.5] font-light text-[#5a5f66]"
                        >
                          <span
                            aria-hidden
                            className="mt-[8px] size-[4px] shrink-0 rounded-full bg-[#2c3d39]"
                          />
                          <span>{line}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <p
                    data-slot="owner-subsystem-tips"
                    className="line-clamp-2 border-t border-[#e6e8eb] pt-[12px] text-[11.5px] leading-[1.55] font-light text-[#8c929a]"
                    title={compactTip}
                  >
                    <span className="mr-[6px] font-normal text-[#5a5f66]">施工预留</span>
                    {compactTip}
                  </p>
                </figcaption>
              </figure>
            </div>
          ) : null}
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
