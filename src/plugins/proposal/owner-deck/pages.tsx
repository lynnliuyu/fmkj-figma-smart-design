/* eslint-disable @next/next/no-img-element -- 方案书导出 PDF 与打印须使用同源 <img> 确保完整内嵌 */
/**
 * 纯业主极简真数据方案书页面组件（Issue #807 / #882）：
 * - 彻底去除旧版无关沙发意境图、B2B 顾问抬头、合同付款节点与签字栏；
 * - 全文聚焦 4 大业主核心板块：极简封面 / 全屋 2D 总图 / 按实有品类 2D 专图 / 透明预算 + 针对性水电提醒；
 * - 严格保留 A4 横版 `1440×960`（`print:[zoom:0.7795]`）清晰分页打印体验。
 */
import Link from 'next/link'

import { legendGroups } from '@/components/plan-legend'
import { PointMarker } from '@/components/point-marker'
import { ProductBuyLinks } from '@/components/product-buy-links'
import { categoryOfType } from '@/lib/device-types'
import { markerSrc } from '@/lib/point-marker-data'
import { cn } from '@/lib/utils'

import { money, pad, yuanShort, type DeckFee, type DeckItem, type DeckPoint } from '../deck/model'
import { amountFont, DeckTable, PageNumber, Slide, type DeckCtx } from '../deck/parts'
import type {
  OwnerDeckModel,
  OwnerDeckPoint,
  OwnerDeviceSummaryRow,
  OwnerOverviewSheet,
  OwnerSubsystemRoomGroup,
  OwnerSubsystemSection,
  OwnerSubsystemSheet,
} from './model'
import { OwnerPlanSvg } from './plan-svg'

/** 圆形真实产品图徽标（有在售产品实图时优先渲染白底+品类细边圆标，无实图时回退矢量图标） */
function OwnerProductBadge({
  imageUrl,
  deviceType,
  alt,
  sizeClass = 'size-[24px]',
  markerClass = 'size-[20px]',
  className,
}: {
  imageUrl: string | null | undefined
  deviceType: string
  alt: string
  sizeClass?: string
  markerClass?: string
  className?: string
}) {
  if (!imageUrl) {
    return <PointMarker type={deviceType} className={cn(markerClass, 'shrink-0', className)} />
  }
  const ringColor = categoryOfType(deviceType)?.color ?? '#64748b'
  return (
    <span
      data-slot="owner-product-thumb"
      className={cn(
        'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border-[1.25px] bg-white p-[1.5px]',
        sizeClass,
        className,
      )}
      style={{ borderColor: ringColor }}
    >
      <img
        src={imageUrl}
        alt={alt}
        loading="eager"
        decoding="sync"
        className="size-full rounded-full object-contain"
      />
    </span>
  )
}

/** 方案书页底横向图例：优先展示与平面图一致的圆形产品实图，无实图时回退矢量图标 */
function OwnerPlanLegend({
  points,
  imageByType,
  className,
}: {
  points: readonly OwnerDeckPoint[]
  imageByType: Readonly<Record<string, string>>
  className?: string
}) {
  const groups = legendGroups([...points])
  if (!groups.length) return null
  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-x-[12px] gap-y-[5px] text-[11px] leading-none',
        className,
      )}
    >
      <span className="doc-strong tracking-[0.12em]">图例</span>
      {groups.flatMap((g) =>
        g.rows.map((r) => {
          const imgUrl = imageByType[r.type] ?? null
          return (
            <span key={r.type} className="inline-flex items-center gap-[5px]">
              {imgUrl ? (
                <span
                  className="inline-flex size-[17px] shrink-0 items-center justify-center overflow-hidden rounded-full border bg-white p-[1px]"
                  style={{ borderColor: g.color }}
                >
                  <img
                    src={imgUrl}
                    alt=""
                    loading="eager"
                    decoding="sync"
                    className="size-full rounded-full object-contain"
                  />
                </span>
              ) : (
                <img src={markerSrc(r.type)} alt="" className="size-[16px]" />
              )}
              <span>{r.name}</span>
              <span className="doc-latin opacity-60">×{r.count}</span>
            </span>
          )
        }),
      )}
    </div>
  )
}

function OwnerChapterHeader({
  no,
  tag,
  title,
  subtitle,
}: {
  no: number
  tag: string
  title: string
  subtitle: string
}) {
  return (
    <div className="flex h-[74px] w-full shrink-0 items-end justify-between gap-[24px] overflow-hidden border-b border-doc-rule/75 pb-[12px]">
      <div className="flex min-w-0 flex-1 items-end gap-[18px]">
        <span className="doc-numeral text-[46px] leading-[0.86] tracking-[-0.03em] text-doc-accent/90 tabular-nums">
          {pad(no)}
        </span>
        <div className="min-w-0 flex-1 space-y-[3px]">
          <p className="doc-display truncate text-[28px] leading-[1.18] tracking-[-0.02em]">
            {title}
          </p>
          <p className="doc-body truncate text-[12.5px] text-doc-muted">{subtitle}</p>
        </div>
      </div>
      <p className="doc-latin shrink-0 text-[10.5px] tracking-[0.22em] text-doc-muted/85">{tag}</p>
    </div>
  )
}

function CalloutListColumn({ title, rows }: { title: string; rows: OwnerDeviceSummaryRow[] }) {
  if (rows.length === 0) {
    return (
      <div className="flex h-full w-[256px] shrink-0 flex-col rounded-[8px] border border-dashed border-doc-rule/70 bg-(--deck-panel)/25 p-[16px] text-[12px] text-doc-muted">
        <p className="doc-strong text-[12px] text-doc-ink">{title}</p>
        <p className="mt-[8px] leading-relaxed">本侧暂无其他设备品类。</p>
      </div>
    )
  }
  const visible = rows.slice(0, 8)
  const hiddenCount = rows.length - visible.length
  return (
    <div className="flex h-full w-[256px] shrink-0 flex-col overflow-hidden rounded-[8px] border border-doc-rule/75 bg-(--deck-card)">
      <div className="flex items-center justify-between border-b border-doc-rule/65 px-[14px] py-[10px]">
        <p className="doc-strong text-[12px] text-doc-ink">{title}</p>
        <p className="doc-latin text-[11px] text-doc-muted tabular-nums">{rows.length} 类</p>
      </div>
      <div className="flex flex-1 flex-col divide-y divide-doc-rule/55 overflow-hidden px-[14px]">
        {visible.map((row) => (
          <div key={row.key} className="flex items-start gap-[10px] py-[10px]">
            <OwnerProductBadge
              imageUrl={row.imageUrl}
              deviceType={row.deviceType}
              alt={row.modelLabel !== '待选型' ? row.modelLabel : row.typeName}
              sizeClass="size-[24px]"
              markerClass="size-[20px]"
              className="mt-[1px]"
            />
            <div className="min-w-0 flex-1 space-y-[2px]">
              <div className="flex items-baseline justify-between gap-[6px]">
                <p className="doc-strong truncate text-[12.5px] leading-tight text-doc-ink">
                  {row.typeName}
                </p>
                <span className="doc-latin shrink-0 text-[11.5px] font-semibold text-doc-accent tabular-nums">
                  ×{row.count}
                </span>
              </div>
              <p
                className={cn(
                  'doc-body truncate text-[11px] leading-tight',
                  row.pending ? 'text-doc-muted/75' : 'text-doc-muted',
                )}
                title={row.modelLabel}
              >
                {row.brand ? `${row.brand} · ` : ''}
                {row.modelLabel}
              </p>
              <p className="doc-latin truncate text-[10px] text-doc-muted/80 tabular-nums">
                {row.codesLabel}
              </p>
            </div>
          </div>
        ))}
        {hiddenCount > 0 ? (
          <p className="doc-body py-[8px] text-[11px] text-doc-muted">
            另 {hiddenCount} 类设备，详见设备预算清单。
          </p>
        ) : null}
      </div>
    </div>
  )
}

/** 1. 极简封面 / 首屏摘要（0 沙发意境图、0 B2B 顾问抬头、0 底价泄露） */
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

  return (
    <Slide ctx={ctx} no={no} total={total} name="01 方案封面" cover>
      <div className="relative flex size-full flex-col justify-between px-[64px] pt-[52px] pb-[44px]">
        {/* 顶栏：仅极简文档类型 + 日期（无顾问姓名/电话/公司推销语） */}
        <div className="flex items-center justify-between border-b border-doc-rule/75 pb-[18px]">
          <div className="flex items-center gap-[14px]">
            <span className="inline-block size-[8px] rounded-full bg-doc-accent" aria-hidden />
            <p className="doc-latin text-[11.5px] font-medium tracking-[0.26em] text-doc-muted">
              SMART HOME 2D BLUEPRINT & BUDGET
            </p>
          </div>
          <p className="doc-latin text-[11.5px] tracking-[0.06em] text-doc-muted tabular-nums">
            {deck.date}
          </p>
        </div>

        {/* 中部双栏：左项目核心摘要与实时总价 + 右侧真实 2D 户型点位微缩预览 */}
        <div className="my-auto grid grid-cols-[minmax(0,1fr)_520px] items-center gap-[56px]">
          <div className="min-w-0 space-y-[26px]">
            <div className="space-y-[10px]">
              <div className="flex flex-wrap items-center gap-[10px]">
                <span className="doc-body inline-flex items-center rounded-full border border-doc-rule bg-(--deck-card) px-[12px] py-[4px] text-[12px] text-doc-ink">
                  {model.platformLabel}
                </span>
                <span className="doc-body inline-flex items-center rounded-full border border-doc-rule bg-(--deck-card) px-[12px] py-[4px] text-[12px] text-doc-muted tabular-nums">
                  {model.floorCount} 层 · {model.pointCount} 个真实点位
                </span>
                {model.subsystems.length > 0 ? (
                  <span className="doc-body inline-flex items-center rounded-full border border-doc-accent/35 bg-(--deck-panel)/60 px-[12px] py-[4px] text-[12px] text-doc-accent tabular-nums">
                    {model.subsystems.length} 套 2D 分品类专图
                  </span>
                ) : null}
              </div>

              <h1 className="doc-display text-[52px] leading-[1.16] tracking-[-0.03em] wrap-anywhere">
                {model.projectName}
              </h1>
              <p className="doc-body text-[18px] text-doc-muted">
                全屋智能方案书 · {model.layoutSummary}
              </p>
            </div>

            {/* 核心数字条：点数 / 启用品类数 / 实时公开零售总价 */}
            <div className="grid grid-cols-3 divide-x divide-doc-rule/75 border-y border-doc-rule/80 py-[20px]">
              <div className="pr-[20px]">
                <p className="doc-body text-[11.5px] text-doc-muted">已启用真实点位</p>
                <p
                  className={cn(amountFont(ctx), 'mt-[6px] text-[34px] leading-none tabular-nums')}
                >
                  {model.pointCount}
                  <span className="doc-body ml-[4px] text-[13px] text-doc-muted">点</span>
                </p>
              </div>
              <div className="px-[20px]">
                <p className="doc-body text-[11.5px] text-doc-muted">已启用品类</p>
                <p
                  className={cn(amountFont(ctx), 'mt-[6px] text-[34px] leading-none tabular-nums')}
                >
                  {model.categoryPills.length}
                  <span className="doc-body ml-[4px] text-[13px] text-doc-muted">类</span>
                </p>
              </div>
              <div className="pl-[20px]">
                <p className="doc-body text-[11.5px] text-doc-muted">实时设备报价合计</p>
                <p
                  className={cn(
                    amountFont(ctx),
                    'mt-[6px] truncate text-[34px] leading-none text-doc-accent tabular-nums',
                  )}
                >
                  {totalBudgetLabel}
                </p>
                {model.pendingLineCount > 0 && !model.allPendingZero ? (
                  <p className="doc-body mt-[4px] text-[11px] text-doc-muted tabular-nums">
                    另含 {model.pendingLineCount} 项待选型/待定价
                  </p>
                ) : null}
              </div>
            </div>

            {/* 当前已勾选启用品类总览 */}
            {model.categoryPills.length > 0 ? (
              <div className="space-y-[8px]">
                <p className="doc-body text-[11.5px] tracking-[0.04em] text-doc-muted">
                  本方案实有启用品类（取消勾选后对应专图与预算自动同步移除）
                </p>
                <div className="flex flex-wrap gap-[8px]" data-slot="owner-cover-categories">
                  {model.categoryPills.map((cat) => (
                    <span
                      key={cat.slug}
                      className="inline-flex items-center gap-[6px] rounded-[6px] border border-doc-rule/75 bg-(--deck-card) px-[10px] py-[5px] text-[12px] text-doc-ink tabular-nums"
                    >
                      <span
                        aria-hidden
                        className="size-[7px] rounded-full"
                        style={{ backgroundColor: cat.color }}
                      />
                      <span>{cat.label}</span>
                      <span className="doc-latin text-doc-muted">×{cat.count}</span>
                    </span>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          {/* 右侧：真实 2D 户型点位微缩图（替代旧版无关沙发照片） */}
          <div className="flex flex-col gap-[12px]">
            <div className="overflow-hidden rounded-[12px] border border-doc-rule/80 bg-white p-[12px] shadow-[0_6px_24px_-12px_rgba(0,0,0,0.08)]">
              {coverSheet ? (
                <OwnerPlanSvg
                  sheet={coverSheet.sheet}
                  points={coverSheet.points}
                  areas={coverSheet.areas}
                  width={494}
                  height={336}
                  markerSizePx={
                    coverSheet.points.length > 70
                      ? 13
                      : coverSheet.points.length > 42
                        ? 15
                        : coverSheet.points.length > 26
                          ? 16
                          : 18
                  }
                  idPrefix="owner-cover-preview"
                  showRoomLabels={false}
                />
              ) : (
                <div className="flex h-[336px] items-center justify-center bg-neutral-50 text-[13px] text-neutral-400">
                  布置 2D 点位后将在此处呈现全屋缩略图
                </div>
              )}
            </div>

            {/* 本方案实际生成章节目录 */}
            <div className="rounded-[10px] border border-doc-rule/70 bg-(--deck-panel)/45 px-[16px] py-[12px]">
              <p className="doc-latin mb-[8px] text-[10px] font-medium tracking-[0.22em] text-doc-muted">
                CONTENTS · 共 {total} 页
              </p>
              <div className="grid grid-cols-2 gap-x-[16px] gap-y-[5px] text-[11.5px]">
                {model.tocEntries.slice(0, 8).map((entry) => (
                  <div
                    key={`${entry.pageNo}-${entry.label}`}
                    className="flex items-baseline justify-between gap-[6px]"
                  >
                    <span className="doc-body truncate text-doc-ink">{entry.label}</span>
                    <span className="doc-latin shrink-0 text-[10.5px] text-doc-muted tabular-nums">
                      P{pad(entry.pageNo)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* 底部页码 */}
        <div className="flex items-center justify-between border-t border-doc-rule/75 pt-[14px]">
          <p className="doc-body text-[11.5px] text-doc-muted">
            本方案由真实 2D 点位与在售产品库实时生成 · 仅供业主规划与施工交底核对，不含内部底价
          </p>
          <PageNumber ctx={ctx} no={no} total={total} />
        </div>
      </div>
    </Slide>
  )
}

/** 2. 核心板块 A · 全屋 2D 智能点位总览图（按楼层 1F/2F/3F 分页，左-图-右清单） */
export function OwnerOverviewPlanPage({
  ctx,
  s,
  floorCount,
  no,
  total,
}: {
  ctx: DeckCtx
  s: OwnerOverviewSheet
  floorCount: number
  no: number
  total: number
}) {
  const title = floorCount > 1 ? `全屋 2D 点位总图 · ${s.floorName}` : '全屋 2D 智能点位总图'
  const subtitle = `${s.sheet.name} · 共 ${s.points.length} 个已启用点位 / ${s.roomCount} 个房间 / ${s.typeCount} 类设备`

  return (
    <Slide ctx={ctx} no={no} total={total} name={`全屋 2D 点位总图 · ${s.floorName}`}>
      <OwnerChapterHeader no={no} tag="2D FLOORPLAN OVERVIEW" title={title} subtitle={subtitle} />

      <div className="flex min-h-0 flex-1 items-stretch gap-[18px] overflow-hidden">
        <CalloutListColumn title="左侧设备清单" rows={s.leftRows} />

        <div className="flex min-w-0 flex-1 flex-col gap-[10px]">
          <div className="flex flex-1 items-center justify-center overflow-hidden rounded-[10px] border border-doc-rule/80 bg-white p-[12px]">
            <OwnerPlanSvg
              sheet={s.sheet}
              points={s.points}
              areas={s.areas}
              width={756}
              height={584}
              markerSizePx={s.points.length > 52 ? 20 : s.points.length > 34 ? 22 : 24}
              idPrefix={`owner-overview-${s.sheet.id}`}
              showRoomLabels
            />
          </div>
          <div className="flex items-center justify-between gap-[16px]">
            <OwnerPlanLegend
              points={s.points}
              imageByType={s.deviceImageByType}
              className="doc-body max-h-[34px] overflow-hidden text-[11px] text-doc-ink"
            />
            <span className="doc-body shrink-0 text-[10.5px] text-doc-muted">
              示意图按当前启用点位渲染 · 尺寸以现场复核为准
            </span>
          </div>
        </div>

        <CalloutListColumn title="右侧设备清单" rows={s.rightRows} />
      </div>
    </Slide>
  )
}

const MAX_SUBSYSTEM_ROOM_TILES = 16

/**
 * 分品类专图右侧「按房间分布明细」自适应渲染：
 * - ≤6 房间：宽松单列（含房间名、设备数、品类数量明细与点位号）；
 * - 7–8 房间：紧凑单列（2 行利落排版，严格控高，彻底消除底部半截裁切）；
 * - ≥9 房间：紧凑双列网格（最多展示 15 间 + 其余汇总格，100% 计入且零溢出）。
 */
function SubsystemRoomDistributionCard({
  roomGroups,
  totalPoints,
}: {
  roomGroups: readonly OwnerSubsystemRoomGroup[]
  totalPoints: number
}) {
  const roomCount = roomGroups.length
  const twoCol = roomCount >= 9
  const twoColWrap = twoCol && roomCount <= 12
  const compactSingle = roomCount >= 7 && roomCount <= 8
  const spaciousSingle = roomCount <= 4
  const showOverflowTile = roomCount > MAX_SUBSYSTEM_ROOM_TILES
  const visibleGroups = showOverflowTile
    ? roomGroups.slice(0, MAX_SUBSYSTEM_ROOM_TILES - 1)
    : roomGroups
  const overflowGroups = showOverflowTile ? roomGroups.slice(MAX_SUBSYSTEM_ROOM_TILES - 1) : []
  const overflowDeviceCount = overflowGroups.reduce((sum, g) => sum + g.count, 0)

  return (
    <div
      data-slot="owner-subsystem-room-breakdown"
      data-room-layout={twoCol ? 'two-col' : compactSingle ? 'compact' : 'comfortable'}
      className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[8px] border border-doc-rule/75 bg-(--deck-card)"
    >
      <div className="flex shrink-0 items-center justify-between border-b border-doc-rule/65 px-[14px] py-[8px]">
        <p className="doc-strong text-[12.5px] text-doc-ink">按房间分布明细</p>
        <p className="doc-latin text-[11px] text-doc-muted tabular-nums">
          {roomCount} 个房间 · {totalPoints} 个设备
        </p>
      </div>

      {twoCol ? (
        <div className="grid flex-1 content-start grid-cols-2 gap-[6px] overflow-hidden p-[10px]">
          {visibleGroups.map((room) => (
            <div
              key={room.roomName}
              data-room-row={room.roomName}
              className="flex min-w-0 flex-col gap-[2px] rounded-[6px] border border-doc-rule/55 bg-(--deck-panel)/35 px-[9px] py-[5.5px]"
            >
              <div className="flex items-center justify-between gap-[6px]">
                <span className="doc-strong truncate text-[11.5px] leading-tight text-doc-ink">
                  {room.roomName}
                </span>
                <span className="doc-latin shrink-0 text-[11px] font-semibold text-doc-accent tabular-nums">
                  {room.count} 个
                </span>
              </div>
              <p
                className={cn(
                  'doc-body text-[10px] leading-[1.32] text-doc-muted',
                  twoColWrap ? 'line-clamp-2' : 'truncate',
                )}
                title={room.summaryLabel}
              >
                {room.summaryLabel}
              </p>
            </div>
          ))}
          {showOverflowTile ? (
            <div
              data-room-overflow="true"
              className="flex min-w-0 flex-col justify-center gap-[2px] rounded-[6px] border border-dashed border-doc-rule/75 bg-(--deck-panel)/25 px-[9px] py-[5.5px]"
            >
              <div className="flex items-center justify-between gap-[6px]">
                <span className="doc-strong truncate text-[11px] text-doc-muted">
                  其余 {overflowGroups.length} 个房间
                </span>
                <span className="doc-latin shrink-0 text-[11px] font-semibold text-doc-accent tabular-nums">
                  {overflowDeviceCount} 个
                </span>
              </div>
              <p className="doc-body truncate text-[9.5px] text-doc-muted/85">
                {overflowGroups.map((g) => g.roomName).join('、')}
              </p>
            </div>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-1 flex-col divide-y divide-doc-rule/55 overflow-hidden px-[14px]">
          {visibleGroups.map((room) => (
            <div
              key={room.roomName}
              data-room-row={room.roomName}
              className={cn(
                'flex flex-col',
                compactSingle ? 'gap-[2px] py-[5.5px]' : 'gap-[3px] py-[9px]',
              )}
            >
              <div className="flex items-center justify-between gap-[8px]">
                <span
                  className={cn(
                    'doc-strong truncate leading-tight text-doc-ink',
                    compactSingle ? 'text-[12px]' : 'text-[13px]',
                  )}
                >
                  {room.roomName}
                </span>
                <span className="doc-latin shrink-0 rounded-full bg-(--deck-panel)/80 px-[8px] py-[1.5px] text-[11px] font-semibold text-doc-accent tabular-nums">
                  {room.count} 个
                </span>
              </div>
              <p
                className={cn(
                  'doc-body leading-[1.38] text-doc-muted',
                  compactSingle
                    ? 'truncate text-[10.5px]'
                    : spaciousSingle
                      ? 'line-clamp-2 text-[11.5px]'
                      : 'truncate text-[11.5px]',
                )}
                title={room.summaryLabel}
              >
                {room.summaryLabel}
              </p>
              {!compactSingle && room.codesLabel ? (
                <p className="doc-latin truncate text-[10px] leading-tight text-doc-muted/80 tabular-nums">
                  {room.codesLabel}
                </p>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/** 3. 核心板块 B · 按实有品类动态生成的 2D 分品类点位专图 */
export function OwnerSubsystemPlanPage({
  ctx,
  section,
  s,
  allFloorPoints,
  no,
  total,
}: {
  ctx: DeckCtx
  section: OwnerSubsystemSection
  s: OwnerSubsystemSheet
  allFloorPoints: DeckPoint[]
  no: number
  total: number
}) {
  const floorSuffix = section.sheets.length > 1 ? ` · ${s.floorName}` : ''
  const title = `${section.title}${floorSuffix}`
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

  return (
    <Slide ctx={ctx} no={no} total={total} name={`${section.title}${floorSuffix}`}>
      <OwnerChapterHeader
        no={no}
        tag={section.tag}
        title={title}
        subtitle={`${section.subtitle}${hasWaves ? '（已叠加信号/感应范围示意）' : ''}`}
      />

      <div
        data-slot={`owner-subsystem-${section.key}`}
        className="flex min-h-0 flex-1 items-stretch gap-[22px] overflow-hidden"
      >
        <div className="flex w-[900px] shrink-0 flex-col gap-[10px]">
          <div className="flex flex-1 items-center justify-center overflow-hidden rounded-[10px] border border-doc-rule/80 bg-white p-[14px]">
            <OwnerPlanSvg
              sheet={s.sheet}
              points={s.points}
              areas={s.areas}
              allPointsForCrop={allFloorPoints}
              width={870}
              height={604}
              markerSizePx={s.points.length > 32 ? 26 : 30}
              idPrefix={`owner-sub-${section.key}-${s.sheet.id}`}
              showCodes
              showEffects
              showRoomLabels
            />
          </div>
          <div className="flex items-center justify-between gap-[16px]">
            <OwnerPlanLegend
              points={s.points}
              imageByType={s.deviceImageByType}
              className="doc-body max-h-[30px] overflow-hidden text-[11px] text-doc-ink"
            />
            <span className="doc-latin shrink-0 text-[11px] text-doc-muted tabular-nums">
              {`本专图仅高亮 ${s.points.length} 个实有 ${section.shortTitle} 点位`}
            </span>
          </div>
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-[12px] overflow-hidden">
          <div
            className={cn(
              'grid shrink-0 divide-x divide-doc-rule/75 rounded-[8px] border border-doc-rule/75 bg-(--deck-card) py-[10px]',
              s.stats.length >= 3
                ? 'grid-cols-3'
                : s.stats.length === 2
                  ? 'grid-cols-2'
                  : 'grid-cols-1',
            )}
          >
            {s.stats.map((st, i) => (
              <div key={st.label} className={cn(i === 0 ? 'px-[16px]' : 'px-[14px]')}>
                <p className="doc-body text-[11px] text-doc-muted">{st.label}</p>
                <p className="doc-latin mt-[4px] text-[24px] leading-none text-doc-ink tabular-nums">
                  {st.count}
                </p>
              </div>
            ))}
          </div>

          <SubsystemRoomDistributionCard roomGroups={s.roomGroups} totalPoints={s.points.length} />

          <div className="shrink-0 rounded-[8px] border-l-2 border-doc-accent/65 bg-(--deck-panel)/55 px-[14px] py-[10px]">
            <p className="doc-strong mb-[4px] text-[11.5px] text-doc-ink">本系统核心注意点</p>
            <ul className="doc-body space-y-[2.5px] text-[10.5px] leading-[1.5] text-doc-muted">
              {section.tips.map((tip) => (
                <li key={tip}>· {tip}</li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </Slide>
  )
}

/** 专图中未关联图纸坐标的真实点位诚实汇总页（不静默丢失） */
export function OwnerSubsystemUnmappedPage({
  ctx,
  section,
  no,
  total,
}: {
  ctx: DeckCtx
  section: OwnerSubsystemSection
  no: number
  total: number
}) {
  return (
    <Slide ctx={ctx} no={no} total={total} name={`${section.title} · 待上图点位`}>
      <OwnerChapterHeader
        no={no}
        tag={section.tag}
        title={`${section.title} · 待定位设备汇总`}
        subtitle={`共 ${section.unmappedPoints.length} 个实有设备点位尚未绑定楼层底图坐标，已完整保留清单`}
      />
      <div className="rounded-[10px] border border-doc-rule/75 bg-(--deck-card) p-[20px]">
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
            <span key="t" className="doc-strong">
              {r.typeName}
            </span>,
            <span key="m" className="doc-body text-doc-muted">
              {r.brand ? `${r.brand} · ` : ''}
              {r.modelLabel}
            </span>,
            <span key="c" className="doc-latin text-doc-accent tabular-nums">
              {r.codesLabel}
            </span>,
            <span key="q" className="doc-latin tabular-nums">
              ×{r.count}
              {r.unit}
            </span>,
            <span key="r" className="doc-body text-doc-muted">
              {r.roomsLabel}
            </span>,
          ])}
        />
      </div>
    </Slide>
  )
}

export type OwnerBudgetRow = { kind: 'item'; item: DeckItem } | { kind: 'fee'; fee: DeckFee }

/** 4. 核心板块 C · 透明设备预算清单（网页保留京东/淘宝直买按钮，打印 PDF 自动隐藏） */
export function OwnerBudgetPage({
  ctx,
  model,
  rows,
  part,
  isLast,
  no,
  total,
}: {
  ctx: DeckCtx
  model: OwnerDeckModel
  rows: OwnerBudgetRow[]
  part: string
  isLast: boolean
  no: number
  total: number
}) {
  const { deck } = model
  const pendingCount = deck.items.filter((i) => i.pending).length

  return (
    <Slide ctx={ctx} no={no} total={total} name={`透明设备预算清单${part}`}>
      <OwnerChapterHeader
        no={no}
        tag="TRANSPARENT BUDGET"
        title={`透明设备预算清单${part}`}
        subtitle={`仅统计当前已勾选启用类别 · 公开零售参考价 · 网页端可直达京东/淘宝，打印自动隐藏按钮`}
      />

      <div
        className="flex min-h-0 flex-1 flex-col gap-[16px] overflow-hidden"
        data-slot="owner-budget-page"
      >
        <div className="rounded-[10px] border border-doc-rule/75 bg-(--deck-card) px-[22px] py-[14px]">
          {rows.length > 0 ? (
            <DeckTable
              ctx={ctx}
              rowClassName="h-[46px] text-[13px]"
              columns={[
                { label: '编号', className: 'w-[70px]' },
                { label: '品类', className: 'w-[126px]' },
                { label: '品牌型号 / 购买入口', className: 'w-[512px]' },
                { label: '所在空间', className: 'w-[180px]' },
                { label: '数量', className: 'w-[90px] text-right' },
                { label: '单价(元)', className: 'w-[140px] text-right' },
                { label: '小计(元)', className: 'w-[140px] text-right' },
              ]}
              tinted={rows.map((r) => r.kind === 'fee')}
              rows={rows.map((r) => {
                if (r.kind === 'fee') {
                  return [
                    <span key="ref" className="doc-latin text-doc-accent tabular-nums">
                      {r.fee.ref}
                    </span>,
                    <span key="cat" className="doc-body text-doc-muted">
                      附加费用
                    </span>,
                    <span key="name" className="doc-body">
                      {r.fee.name}
                    </span>,
                    <span key="rooms" className="doc-body text-doc-muted">
                      全屋
                    </span>,
                    <span key="qty" className="doc-latin text-doc-muted tabular-nums">
                      1项
                    </span>,
                    <span key="price" className="doc-latin text-doc-muted tabular-nums">
                      {money(r.fee.amount)}
                    </span>,
                    <span key="sub" className="doc-latin text-doc-ink tabular-nums">
                      {money(r.fee.amount)}
                    </span>,
                  ]
                }
                const item = r.item
                const hasNamed = Boolean(
                  item.sku || (item.name && !item.name.endsWith('（待选型）')),
                )
                const canBuy = Boolean(
                  item.productId && (item.hasJdLink || item.hasTaobaoUrl || item.hasTaobaoTpwd),
                )
                return [
                  <span key="ref" className="doc-latin text-doc-accent tabular-nums">
                    {item.ref}
                  </span>,
                  <span key="cat" className="doc-body">
                    {item.typeName}
                  </span>,
                  <span key="model" className="inline-flex max-w-full items-center gap-[8px]">
                    <span
                      className={cn('doc-body truncate', !hasNamed && 'text-doc-muted')}
                      title={item.name}
                    >
                      {hasNamed ? [item.brand, item.name].filter(Boolean).join(' · ') : '待选型'}
                    </span>
                    {canBuy && item.productId ? (
                      <ProductBuyLinks
                        productId={item.productId}
                        productName={item.name}
                        hasJd={item.hasJdLink}
                        hasTaobaoUrl={item.hasTaobaoUrl}
                        hasTaobaoTpwd={item.hasTaobaoTpwd}
                        size="xs"
                        printHidden
                      />
                    ) : null}
                  </span>,
                  <span key="rooms" className="doc-body truncate text-doc-muted">
                    {item.rooms.length <= 2
                      ? item.rooms.join('、') || '—'
                      : `${item.rooms[0]}等${item.rooms.length}处`}
                  </span>,
                  <span key="qty" className="doc-latin text-doc-muted tabular-nums">
                    {item.count}
                    {item.unit}
                  </span>,
                  <span key="price" className="doc-latin text-doc-muted tabular-nums">
                    {item.pending ? '—' : money(item.price)}
                  </span>,
                  <span
                    key="sub"
                    className={cn(
                      'doc-latin tabular-nums',
                      item.pending ? 'font-medium text-doc-accent' : 'text-doc-ink',
                    )}
                  >
                    {item.pending ? '待定价' : money(item.subtotal)}
                  </span>,
                ]
              })}
            />
          ) : (
            <p className="doc-body py-[28px] text-center text-[13.5px] text-doc-muted">
              当前暂无已勾选启用设备，请在项目详情页勾选需要的智能类别。
            </p>
          )}
        </div>

        {isLast ? (
          <div className="mt-auto grid grid-cols-[minmax(0,1fr)_360px] gap-[20px]">
            <div className="rounded-[10px] border border-doc-rule/75 bg-(--deck-panel)/45 px-[20px] py-[14px]">
              <p className="doc-strong text-[13px] text-doc-ink">不含项目与价格说明</p>
              <p className="doc-body mt-[6px] text-[12px] leading-[1.65] text-doc-muted">
                {deck.exclusionText}
              </p>
              {pendingCount > 0 ? (
                <p className="doc-body mt-[4px] text-[11.5px] font-medium text-doc-accent">
                  注：清单含 {pendingCount} 项待选型/待定价设备，尚未计入上方总价；¥0.00
                  项为赠品或免费配置。
                </p>
              ) : null}
            </div>
            <div className="flex flex-col justify-center rounded-[10px] border border-doc-rule/80 border-t-2 border-t-doc-accent bg-(--deck-card) px-[22px] py-[14px]">
              <div className="flex items-baseline justify-between text-[12px] text-doc-muted">
                <span>设备小计</span>
                <span className="doc-latin tabular-nums">¥{money(deck.deviceTotal)}</span>
              </div>
              {deck.fees.length > 0 ? (
                <div className="mt-[4px] flex items-baseline justify-between text-[12px] text-doc-muted">
                  <span>附加服务</span>
                  <span className="doc-latin tabular-nums">¥{money(deck.serviceTotal)}</span>
                </div>
              ) : null}
              {deck.discount > 0 ? (
                <div className="mt-[4px] flex items-baseline justify-between text-[12px] text-doc-muted">
                  <span>优惠</span>
                  <span className="doc-latin tabular-nums">-¥{money(deck.discount)}</span>
                </div>
              ) : null}
              <div className="mt-[8px] flex items-baseline justify-between border-t border-doc-rule/65 pt-[8px]">
                <span className="doc-strong text-[13.5px] text-doc-ink">合计参考总价</span>
                <span
                  className={cn(
                    amountFont(ctx),
                    'text-[26px] leading-none text-doc-accent tabular-nums',
                  )}
                >
                  {model.allPendingZero ? '待定价' : `¥${money(deck.finalAmount)}`}
                </span>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </Slide>
  )
}

/** 5. 核心板块 D · 针对本屋实有设备的水电预留与安装提醒（动态生成 + 温和收口） */
export function OwnerWiringPage({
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
  const reminders = model.wiringReminders
  const compact = reminders.length > 6

  return (
    <Slide ctx={ctx} no={no} total={total} name="水电预留与安装提醒">
      <OwnerChapterHeader
        no={no}
        tag="WIRING & PRE-INSTALL CHECKLIST"
        title="本屋水电预留与安装关键提醒"
        subtitle="仅针对当前点位图实有设备动态生成，可直接发给水电工与木工交底核对"
      />

      <div
        className="flex min-h-0 flex-1 flex-col gap-[18px] overflow-hidden"
        data-slot="owner-wiring-page"
      >
        {reminders.length > 0 ? (
          <div className={cn('grid gap-[14px]', compact ? 'grid-cols-3' : 'grid-cols-2')}>
            {reminders.map((r, i) => (
              <div
                key={r.id}
                data-slot={`owner-wiring-${r.id}`}
                className={cn(
                  'flex flex-col gap-[6px] rounded-[10px] border border-doc-rule/75 bg-(--deck-card)',
                  compact ? 'px-[16px] py-[13px]' : 'px-[20px] py-[16px]',
                )}
              >
                <div className="flex items-center justify-between gap-[8px]">
                  <div className="flex items-center gap-[8px]">
                    <span className="doc-latin text-[12px] font-semibold text-doc-accent tabular-nums">
                      {pad(i + 1)}
                    </span>
                    <span className="doc-body rounded bg-(--deck-panel) px-[7px] py-[2px] text-[10.5px] text-doc-muted">
                      {r.phase}
                    </span>
                    {r.critical ? (
                      <span className="doc-body rounded bg-amber-500/12 px-[6px] py-[2px] text-[10.5px] font-medium text-amber-700">
                        必查
                      </span>
                    ) : null}
                  </div>
                  <span className="doc-latin truncate text-[10.5px] text-doc-muted tabular-nums">
                    {r.matchedLabel}
                  </span>
                </div>
                <p
                  className={cn(
                    'doc-strong text-doc-ink',
                    compact ? 'text-[14px]' : 'text-[15.5px]',
                  )}
                >
                  {r.title}
                </p>
                <p
                  className={cn(
                    'doc-body leading-[1.6] text-doc-muted',
                    compact ? 'text-[11.5px]' : 'text-[12.5px]',
                  )}
                >
                  {r.detail}
                </p>
              </div>
            ))}
          </div>
        ) : (
          <div className="flex flex-1 items-center justify-center rounded-[10px] border border-dashed border-doc-rule bg-(--deck-panel)/35 p-[32px] text-[14px] text-doc-muted">
            完成点位布置并启用设备品类后，此处会自动生成针对本屋的水电预留与安装提醒。
          </div>
        )}

        {/* 温和业主收口条（打印 PDF 态自动隐藏按钮，保持页面整洁） */}
        <div className="mt-auto flex items-center justify-between gap-[24px] rounded-[10px] border border-doc-rule/75 bg-(--deck-panel)/55 px-[24px] py-[16px]">
          <div className="space-y-[3px]">
            <p className="doc-strong text-[14px] text-doc-ink">
              需要把关梁位 / 吊顶尺寸 / 网关选型，或寻找本地专业安装调试师傅？
            </p>
            <p className="doc-body text-[12px] text-doc-muted">
              可联系专属顾问 ¥20 1 对 1
              审方案微调（微信：智能玩家-L宇），或在安装大厅按自家心理出价撮合靠谱师傅。
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-[10px] print:hidden">
            <Link
              href="/guide"
              prefetch={false}
              className="doc-body inline-flex h-[36px] items-center rounded-full border border-doc-rule bg-(--deck-card) px-[16px] text-[12px] font-medium text-doc-ink hover:opacity-85"
            >
              查看方案手册
            </Link>
            <Link
              href="/install-hall"
              prefetch={false}
              className="doc-body inline-flex h-[36px] items-center rounded-full bg-doc-ink px-[16px] text-[12px] font-medium text-doc-paper hover:opacity-90"
            >
              匹配安装调试服务商
            </Link>
          </div>
        </div>
      </div>
    </Slide>
  )
}
