/**
 * P03（房间 >6 时自动分 P04/P05）· 推开每扇门的巧思：逐个房间怎么设计（Issue #890）：
 * - 每页至多 6 间确保大留白与零裁切；
 * - 低饱和空间图标徽章 + 一句大白话设计主题 + 2–3 条具体实用亮点 + 极简一行核心配置（零编码噪音）。
 */
import { RoomIconBadge } from '@/components/room-icon-badge'
import { cn } from '@/lib/utils'

import { OwnerChapterHeader, OwnerProductBadge, OwnerSlide } from './chrome'
import type { OwnerDeckModel } from './model'
import type { OwnerRoomStory } from './story-model'

export function OwnerRoomDesignPage({
  model,
  rooms,
  pageIndex,
  pageCount,
  anchorId,
  no,
  total,
}: {
  model: OwnerDeckModel
  rooms: readonly OwnerRoomStory[]
  pageIndex: number
  pageCount: number
  anchorId: string
  no: number
  total: number
}) {
  const partSuffix = pageCount > 1 ? `（${pageIndex + 1}/${pageCount}）` : ''
  const useTwoCols = rooms.length <= 4

  return (
    <OwnerSlide
      anchorId={anchorId}
      model={model}
      chapterLabel={`空间巧思${partSuffix}`}
      no={no}
      total={total}
      name={`推开每扇门的巧思${partSuffix}`}
    >
      <OwnerChapterHeader
        no={no}
        title={`推开每扇门的巧思${partSuffix}`}
        subtitle="按你每天回家的动线，逐间说清「为什么这么设计」以及住进去有多省心"
        meta={`共 ${model.roomStories.length} 个空间 · 本页 ${rooms.length} 间`}
      />

      <div
        data-slot="owner-room-design-page"
        data-room-cards={rooms.length}
        className={cn(
          'grid min-h-0 flex-1 gap-[18px] overflow-hidden',
          rooms.length <= 3 ? 'content-center' : 'content-stretch',
          useTwoCols ? 'grid-cols-2' : 'grid-cols-3',
        )}
      >
        {rooms.map((room) => (
          <article
            key={room.key}
            data-room-story={room.roomName}
            className={cn(
              'flex min-w-0 flex-col justify-between rounded-[16px] border border-[#e5e7eb] bg-[#fafafa]',
              rooms.length <= 3 && 'min-h-[360px]',
              useTwoCols ? 'p-[26px]' : 'p-[22px]',
            )}
          >
            <div className="space-y-[16px]">
              {/* 顶部：空间图标徽章 + 房间名 + 配置数 */}
              <div className="flex items-start justify-between gap-[10px]">
                <div className="flex min-w-0 items-center gap-[12px]">
                  <RoomIconBadge
                    name={room.roomName}
                    size={useTwoCols ? 'md' : 'sm'}
                    className={
                      useTwoCols ? 'size-[38px] rounded-[11px]' : 'size-[34px] rounded-[10px]'
                    }
                  />
                  <div className="min-w-0">
                    <h3
                      className={cn(
                        'truncate font-semibold leading-tight tracking-[-0.02em] text-[#111318]',
                        useTwoCols ? 'text-[20px]' : 'text-[18px]',
                      )}
                    >
                      {room.roomName}
                    </h3>
                    {room.floorName ? (
                      <p className="mt-[2px] text-[10.5px] text-[#94a3b8]">{room.floorName}</p>
                    ) : null}
                  </div>
                </div>
                <span className="doc-latin shrink-0 rounded-full bg-white px-[9px] py-[3px] text-[10.5px] text-[#64748b] ring-1 ring-[#e2e8f0] tabular-nums">
                  {room.totalPoints} 处
                </span>
              </div>

              {/* 一句大白话设计主题 */}
              <p
                className={cn(
                  'leading-[1.45] font-semibold tracking-[-0.01em] text-[#0f172a]',
                  useTwoCols ? 'text-[17px]' : 'text-[15.5px]',
                )}
              >
                {room.theme}
              </p>

              {/* 2–3 条实用亮点与痛点化解 */}
              <ul className="space-y-[9px]">
                {room.highlights.map((line) => (
                  <li
                    key={line}
                    className={cn(
                      'flex items-start gap-[9px] leading-[1.55] text-[#475569]',
                      useTwoCols ? 'text-[13px]' : 'text-[12px]',
                    )}
                  >
                    <span
                      aria-hidden
                      className="mt-[7px] size-[5px] shrink-0 rounded-full bg-[#0f172a]/55"
                    />
                    <span>{line}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* 底部极简一行本区核心配置（零编码噪音） */}
            <div className="mt-[16px] flex flex-wrap items-center gap-[6px] border-t border-[#e8ebf0] pt-[12px]">
              {room.devices.map((d) => (
                <span
                  key={d.deviceType}
                  className="inline-flex items-center gap-[5px] rounded-full bg-white px-[8px] py-[3.5px] text-[10.5px] text-[#334155] ring-1 ring-[#e2e8f0]"
                >
                  <OwnerProductBadge
                    imageUrl={d.imageUrl}
                    deviceType={d.deviceType}
                    alt={d.label}
                    sizeClass="size-[16px]"
                    markerClass="size-[11px]"
                  />
                  <span>{d.label}</span>
                  {d.count > 1 ? (
                    <span className="doc-latin text-[#64748b] tabular-nums">×{d.count}</span>
                  ) : null}
                </span>
              ))}
            </div>
          </article>
        ))}
      </div>
    </OwnerSlide>
  )
}
