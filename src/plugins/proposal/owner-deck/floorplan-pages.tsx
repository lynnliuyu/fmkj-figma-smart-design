/**
 * P02 全屋 2D 总图（70%+ 宽绝对 C 位 + 右侧 1 栏全品类无截断清单）
 * 与 P03–P06 分品类专图（低饱和空间图标徽章 + 动态施工注意点 + 自适应排版无死白/无裁切）。
 */
import { RoomIconBadge } from '@/components/room-icon-badge'
import { cn } from '@/lib/utils'

import type { DeckPoint } from '../deck/model'
import { DeckTable, type DeckCtx } from '../deck/parts'
import { OwnerChapterHeader, OwnerPlanLegend, OwnerProductBadge, OwnerSlide } from './chrome'
import { cleanOwnerProductName, OWNER_ANCHORS } from './label-utils'
import type {
  OwnerDeckModel,
  OwnerDeviceSummaryRow,
  OwnerOverviewSheet,
  OwnerSubsystemRoomGroup,
  OwnerSubsystemSection,
  OwnerSubsystemSheet,
} from './model'
import { OwnerPlanSvg } from './plan-svg'

/** P02 右侧单栏全品类清单：自适应密度确保 20–24+ 类全部完整呈现，零静默丢项 */
function AllCategoriesPanel({ rows }: { rows: readonly OwnerDeviceSummaryRow[] }) {
  const totalCount = rows.reduce((sum, r) => sum + r.count, 0)
  const useTwoCol = rows.length >= 14
  const compact = rows.length >= 10 && rows.length < 14
  const ultraCompact = rows.length >= 22

  return (
    <aside
      data-slot="owner-overview-all-categories"
      data-category-layout={useTwoCol ? 'two-col' : compact ? 'compact' : 'comfortable'}
      data-category-count={rows.length}
      className="flex h-full w-[348px] shrink-0 flex-col overflow-hidden rounded-[14px] border border-[#e5e7eb] bg-[#fafafa]"
    >
      <div className="flex shrink-0 items-center justify-between border-b border-[#e5e7eb] bg-white px-[14px] py-[10px]">
        <p className="text-[12.5px] font-semibold text-[#111318]">全屋设备品类</p>
        <p className="doc-latin text-[11px] text-[#64748b] tabular-nums">
          {rows.length} 类 · {totalCount} 点
        </p>
      </div>

      {rows.length === 0 ? (
        <div className="flex flex-1 items-center justify-center p-[20px] text-[12px] text-[#94a3b8]">
          本层暂未布置设备点位
        </div>
      ) : useTwoCol ? (
        <div
          className={cn(
            'grid flex-1 content-start grid-cols-2 overflow-hidden',
            ultraCompact ? 'gap-[4px] p-[7px]' : 'gap-[6px] p-[9px]',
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
                  'flex min-w-0 items-center gap-[7px] rounded-[8px] border border-[#eceef2] bg-white',
                  ultraCompact ? 'px-[6px] py-[4.5px]' : 'px-[7px] py-[6px]',
                )}
              >
                <OwnerProductBadge
                  imageUrl={row.imageUrl}
                  deviceType={row.deviceType}
                  alt={displayName !== '待选型' ? displayName : row.typeName}
                  sizeClass={ultraCompact ? 'size-[20px]' : 'size-[22px]'}
                  markerClass="size-[14px]"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-[3px]">
                    <p className="truncate text-[10.5px] font-medium leading-tight text-[#111318]">
                      {row.typeName}
                    </p>
                    <span className="doc-latin shrink-0 text-[10px] font-semibold text-[#334155] tabular-nums">
                      ×{row.count}
                    </span>
                  </div>
                  <p className="truncate text-[9px] leading-tight text-[#64748b]" title={rawTitle}>
                    {displayName}
                  </p>
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <div className="flex flex-1 flex-col divide-y divide-[#eef0f3] overflow-hidden bg-white px-[14px]">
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
                className={cn('flex items-center gap-[10px]', compact ? 'py-[6px]' : 'py-[9px]')}
              >
                <OwnerProductBadge
                  imageUrl={row.imageUrl}
                  deviceType={row.deviceType}
                  alt={displayName !== '待选型' ? displayName : row.typeName}
                  sizeClass={compact ? 'size-[24px]' : 'size-[28px]'}
                  markerClass={compact ? 'size-[16px]' : 'size-[18px]'}
                />
                <div className="min-w-0 flex-1 space-y-[1.5px]">
                  <div className="flex items-baseline justify-between gap-[6px]">
                    <p
                      className={cn(
                        'truncate font-medium leading-tight text-[#111318]',
                        compact ? 'text-[11.5px]' : 'text-[12.5px]',
                      )}
                    >
                      {row.typeName}
                    </p>
                    <span className="doc-latin shrink-0 rounded-full bg-[#f1f5f9] px-[6px] py-[1px] text-[10.5px] font-semibold text-[#0f172a] tabular-nums">
                      ×{row.count}
                    </span>
                  </div>
                  <p
                    className={cn(
                      'truncate leading-tight',
                      compact ? 'text-[10px]' : 'text-[10.5px]',
                      row.pending ? 'text-[#94a3b8]' : 'text-[#64748b]',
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
      )}
    </aside>
  )
}

/** P02 全屋 2D 总图（70%+ 宽绝对 C 位大图 + 右侧单栏全品类清单） */
export function OwnerOverviewPlanPage({
  ctx: _ctx,
  model,
  s,
  floorCount,
  isFirstOverview = false,
  anchorId,
  no,
  total,
}: {
  ctx: DeckCtx
  model: OwnerDeckModel
  s: OwnerOverviewSheet
  floorCount: number
  isFirstOverview?: boolean
  anchorId?: string
  no: number
  total: number
}) {
  const title = floorCount > 1 ? `全屋 2D 点位总图 · ${s.floorName}` : '全屋 2D 智能点位总图'
  const subtitle = `${s.sheet.name} · ${s.roomCount} 个功能区 · ${s.typeCount} 类实有设备`

  return (
    <OwnerSlide
      anchorId={anchorId ?? (isFirstOverview ? OWNER_ANCHORS.overview : undefined)}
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
        className="flex min-h-0 flex-1 items-stretch gap-[20px] overflow-hidden"
      >
        {/* 绝对 C 位大图：960px 占内容宽 1328px 的 72.3% */}
        <div className="flex min-w-0 flex-1 flex-col gap-[10px]">
          <div className="flex flex-1 items-center justify-center overflow-hidden rounded-[14px] border border-[#e5e7eb] bg-white p-[14px]">
            <OwnerPlanSvg
              sheet={s.sheet}
              points={s.points}
              areas={s.areas}
              width={930}
              height={626}
              markerSizePx={s.points.length > 56 ? 21 : s.points.length > 36 ? 23 : 26}
              idPrefix={`owner-overview-${s.sheet.id}`}
            />
          </div>
          <div className="flex items-center justify-between gap-[16px] px-[2px]">
            <OwnerPlanLegend
              points={s.points}
              imageByType={s.deviceImageByType}
              className="max-h-[38px] overflow-hidden"
            />
            <span className="shrink-0 text-[10.5px] text-[#94a3b8]">尺寸以现场复核为准</span>
          </div>
        </div>

        <AllCategoriesPanel rows={s.rows} />
      </div>
    </OwnerSlide>
  )
}

const MAX_SUBSYSTEM_ROOM_TILES = 16

/**
 * 分品类专图右侧「按房间分布明细」自适应渲染：
 * - 全部房间统一挂载低饱和 `RoomIconBadge`；
 * - ≤4 房间（如 Wi-Fi 页）：舒展富信息卡片，展示设备缩略图、设备名与点位号，消灭半屏死白；
 * - 5–6 房间：宽松单列，换行展示不截断设备计数；
 * - 7–8 房间：`compact` 紧凑单列；
 * - ≥9 房间：`two-col` 双列网格，换行展示绝不截出 `吊灯×...`。
 */
function SubsystemRoomDistributionCard({
  roomGroups,
  totalPoints,
  imageByType,
}: {
  roomGroups: readonly OwnerSubsystemRoomGroup[]
  totalPoints: number
  imageByType: Readonly<Record<string, string>>
}) {
  const roomCount = roomGroups.length
  const twoCol = roomCount >= 9
  const ultraCompact = roomCount >= 13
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
      data-room-density={ultraCompact ? 'ultra-compact' : 'default'}
      className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[12px] border border-[#e5e7eb] bg-[#fafafa]"
    >
      <div
        className={cn(
          'flex shrink-0 items-center justify-between border-b border-[#e5e7eb] bg-white px-[14px]',
          ultraCompact ? 'py-[7px]' : 'py-[9px]',
        )}
      >
        <p className="text-[12.5px] font-semibold text-[#111318]">按房间分布明细</p>
        <p className="doc-latin text-[11px] text-[#64748b] tabular-nums">
          {roomCount} 个房间 · {totalPoints} 个设备
        </p>
      </div>

      {twoCol ? (
        <div
          className={cn(
            'grid flex-1 content-start grid-cols-2 overflow-hidden',
            ultraCompact ? 'gap-[4px] p-[6px]' : 'gap-[7px] p-[10px]',
          )}
        >
          {visibleGroups.map((room) => (
            <div
              key={room.roomName}
              data-room-row={room.roomName}
              className={cn(
                'flex min-w-0 flex-col rounded-[9px] border border-[#e8ebf0] bg-white',
                ultraCompact ? 'gap-[2px] px-[7px] py-[4px]' : 'gap-[4px] px-[9px] py-[7px]',
              )}
            >
              <div className="flex items-center justify-between gap-[5px]">
                <div className="flex min-w-0 items-center gap-[5px]">
                  <RoomIconBadge
                    name={room.roomName}
                    size="xs"
                    className={ultraCompact ? 'size-[16px] rounded-[5px]' : undefined}
                  />
                  <span
                    className={cn(
                      'truncate font-semibold leading-tight text-[#111318]',
                      ultraCompact ? 'text-[10.5px]' : 'text-[11.5px]',
                    )}
                  >
                    {room.roomName}
                  </span>
                </div>
                <span
                  className={cn(
                    'doc-latin shrink-0 font-semibold text-[#475569] tabular-nums',
                    ultraCompact ? 'text-[9.5px]' : 'text-[10.5px]',
                  )}
                >
                  {room.count} 个
                </span>
              </div>
              <div
                className={cn(
                  'flex flex-wrap gap-x-[5px] gap-y-[1px] text-[#64748b]',
                  ultraCompact ? 'text-[9px] leading-[1.25]' : 'text-[9.5px] leading-[1.35]',
                )}
              >
                {room.types.map((t) => (
                  <span key={t.deviceType} className="whitespace-nowrap">
                    {t.typeName}×{t.count}
                  </span>
                ))}
              </div>
            </div>
          ))}
          {showOverflowTile ? (
            <div
              data-room-overflow="true"
              className={cn(
                'flex min-w-0 flex-col justify-center rounded-[9px] border border-dashed border-[#cbd5e1] bg-[#f8fafc]',
                ultraCompact ? 'gap-[2px] px-[7px] py-[4px]' : 'gap-[3px] px-[9px] py-[7px]',
              )}
            >
              <div className="flex items-center justify-between gap-[6px]">
                <span className="truncate text-[10.5px] font-medium text-[#475569]">
                  其余 {overflowGroups.length} 个房间
                </span>
                <span className="doc-latin shrink-0 text-[10px] font-semibold text-[#111318] tabular-nums">
                  {overflowDeviceCount} 个
                </span>
              </div>
              <p className="line-clamp-2 text-[9px] leading-[1.25] text-[#64748b]">
                {overflowGroups.map((g) => g.roomName).join('、')}
              </p>
            </div>
          ) : null}
        </div>
      ) : spaciousSingle ? (
        <div className="flex flex-1 flex-col gap-[10px] overflow-hidden p-[12px]">
          {visibleGroups.map((room) => (
            <div
              key={room.roomName}
              data-room-row={room.roomName}
              className="flex flex-col gap-[8px] rounded-[10px] border border-[#e8ebf0] bg-white p-[12px]"
            >
              <div className="flex items-center justify-between gap-[8px]">
                <div className="flex min-w-0 items-center gap-[9px]">
                  <RoomIconBadge name={room.roomName} size="md" />
                  <div className="min-w-0">
                    <p className="truncate text-[13.5px] font-semibold leading-tight text-[#111318]">
                      {room.roomName}
                    </p>
                    {room.codesLabel ? (
                      <p className="doc-latin mt-[2px] truncate text-[10px] text-[#64748b] tabular-nums">
                        点位 {room.codesLabel}
                      </p>
                    ) : null}
                  </div>
                </div>
                <span className="doc-latin shrink-0 rounded-full bg-[#f1f5f9] px-[9px] py-[3px] text-[11px] font-semibold text-[#0f172a] tabular-nums">
                  {room.count} 个
                </span>
              </div>
              <div className="flex flex-wrap gap-[6px]">
                {room.types.map((t) => (
                  <span
                    key={t.deviceType}
                    className="inline-flex items-center gap-[6px] rounded-[7px] bg-[#f8fafc] px-[8px] py-[4px] text-[11px] text-[#334155] ring-1 ring-[#e2e8f0]"
                  >
                    <OwnerProductBadge
                      imageUrl={imageByType[t.deviceType] ?? null}
                      deviceType={t.deviceType}
                      alt={t.typeName}
                      sizeClass="size-[18px]"
                      markerClass="size-[12px]"
                      showGang={false}
                    />
                    <span>{t.typeName}</span>
                    <span className="doc-latin font-semibold text-[#0f172a] tabular-nums">
                      ×{t.count}
                    </span>
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="flex flex-1 flex-col divide-y divide-[#eef0f3] overflow-hidden bg-white px-[14px]">
          {visibleGroups.map((room) => (
            <div
              key={room.roomName}
              data-room-row={room.roomName}
              className={cn(
                'flex flex-col justify-center',
                compactSingle ? 'gap-[3px] py-[6.5px]' : 'gap-[4px] py-[9.5px]',
              )}
            >
              <div className="flex items-center justify-between gap-[8px]">
                <div className="flex min-w-0 items-center gap-[8px]">
                  <RoomIconBadge name={room.roomName} size={compactSingle ? 'xs' : 'sm'} />
                  <span
                    className={cn(
                      'truncate font-semibold leading-tight text-[#111318]',
                      compactSingle ? 'text-[12px]' : 'text-[13px]',
                    )}
                  >
                    {room.roomName}
                  </span>
                </div>
                <span className="doc-latin shrink-0 rounded-full bg-[#f1f5f9] px-[8px] py-[2px] text-[10.5px] font-semibold text-[#0f172a] tabular-nums">
                  {room.count} 个
                </span>
              </div>
              <div
                className={cn(
                  'flex flex-wrap gap-x-[8px] gap-y-[1.5px] pl-[28px] leading-[1.35] text-[#64748b]',
                  compactSingle ? 'text-[10px]' : 'text-[11px]',
                )}
              >
                {room.types.map((t) => (
                  <span key={t.deviceType} className="whitespace-nowrap">
                    {t.typeName}×{t.count}
                  </span>
                ))}
              </div>
              {!compactSingle && room.codesLabel ? (
                <p className="doc-latin truncate pl-[28px] text-[9.5px] text-[#94a3b8] tabular-nums">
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

/** P03–P06 分品类 2D 专图页 */
export function OwnerSubsystemPlanPage({
  ctx: _ctx,
  model,
  section,
  s,
  allFloorPoints,
  isFirstSubsystem = false,
  anchorId,
  no,
  total,
}: {
  ctx: DeckCtx
  model: OwnerDeckModel
  section: OwnerSubsystemSection
  s: OwnerSubsystemSheet
  allFloorPoints: DeckPoint[]
  isFirstSubsystem?: boolean
  anchorId?: string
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
    <OwnerSlide
      anchorId={anchorId ?? (isFirstSubsystem ? OWNER_ANCHORS.subsystems : undefined)}
      model={model}
      chapterLabel={`${section.shortTitle}${floorSuffix}`}
      no={no}
      total={total}
      name={`${section.title}${floorSuffix}`}
    >
      <OwnerChapterHeader
        no={no}
        title={title}
        subtitle={`${section.subtitle}${hasWaves ? ' · 已叠加信号与感应示意' : ''}`}
        meta={`${s.points.length} 个点位`}
      />

      <div
        data-slot={`owner-subsystem-${section.key}`}
        className="flex min-h-0 flex-1 items-stretch gap-[20px] overflow-hidden"
      >
        <div className="flex w-[864px] shrink-0 flex-col gap-[10px]">
          <div className="flex flex-1 items-center justify-center overflow-hidden rounded-[14px] border border-[#e5e7eb] bg-white p-[14px]">
            <OwnerPlanSvg
              sheet={s.sheet}
              points={s.points}
              areas={s.areas}
              allPointsForCrop={allFloorPoints}
              width={834}
              height={620}
              markerSizePx={s.points.length > 36 ? 25 : 29}
              idPrefix={`owner-sub-${section.key}-${s.sheet.id}`}
              showCodes
              showEffects
            />
          </div>
          <div className="flex items-center justify-between gap-[16px] px-[2px]">
            <OwnerPlanLegend
              points={s.points}
              imageByType={s.deviceImageByType}
              className="max-h-[36px] overflow-hidden"
            />
            <span className="doc-latin shrink-0 text-[10.5px] text-[#94a3b8] tabular-nums">
              {`本图 ${s.points.length} 个点位`}
            </span>
          </div>
        </div>

        <div className="flex min-w-0 flex-1 flex-col gap-[12px] overflow-hidden">
          <div
            className={cn(
              'grid shrink-0 divide-x divide-[#e5e7eb] rounded-[12px] border border-[#e5e7eb] bg-white py-[11px]',
              s.stats.length >= 3
                ? 'grid-cols-3'
                : s.stats.length === 2
                  ? 'grid-cols-2'
                  : 'grid-cols-1',
            )}
          >
            {s.stats.map((st) => (
              <div key={st.label} className="px-[16px]">
                <p className="text-[11px] text-[#64748b]">{st.label}</p>
                <p className="doc-latin mt-[4px] text-[24px] leading-none font-light text-[#111318] tabular-nums">
                  {st.count}
                </p>
              </div>
            ))}
          </div>

          <SubsystemRoomDistributionCard
            roomGroups={s.roomGroups}
            totalPoints={s.points.length}
            imageByType={s.deviceImageByType}
          />

          {/* 100% 按本页实有 deviceType 动态派生的核心施工注意点 */}
          {s.tips.length > 0 ? (
            <div
              data-slot="owner-subsystem-tips"
              className="shrink-0 rounded-[12px] border border-[#e5e7eb] bg-[#f8fafc] px-[14px] py-[11px]"
            >
              <p className="mb-[5px] text-[11.5px] font-semibold text-[#111318]">
                本系统核心注意点
              </p>
              <ul className="space-y-[3px] text-[10.5px] leading-[1.52] text-[#475569]">
                {s.tips.map((tip) => (
                  <li key={tip}>· {tip}</li>
                ))}
              </ul>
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
