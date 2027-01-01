/* eslint-disable @next/next/no-img-element -- 方案书导出 PDF 与打印须使用同源 <img> 确保完整内嵌 */
/**
 * 空间实景画报页（Issue #898 r2）：
 * - 纯白画廊纸面零边框、零阴影、零机械编号 `01/02/03`、照片零压字；
 * - 1 / 2 / 3 / 4 间一律采用精确 `aspect-[16/9]`（0.0% 裁损！），吊顶传感器、墙面开关、床头灯与卫浴细节 100% 完整入画。
 */
import { cn } from '@/lib/utils'

import { OwnerSlide } from './chrome'
import type { OwnerDeckModel } from './model'
import { pickRoomScenePhoto } from './scene-assets'
import type { OwnerRoomStory } from './story-model'

function roomProse(room: OwnerRoomStory): string {
  const first = room.highlights[0]?.trim()
  if (first && first !== room.theme) return first
  return room.theme
}

function roomTitle(room: OwnerRoomStory): string {
  return room.floorName ? `${room.roomName} · ${room.floorName}` : room.roomName
}

function roomDeviceSummary(room: OwnerRoomStory): string {
  return room.devices.map((d) => (d.count > 1 ? `${d.label} ×${d.count}` : d.label)).join(' · ')
}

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
  const usedSrcOnPage = new Set<string>()
  const pick = (room: OwnerRoomStory) =>
    pickRoomScenePhoto(room.roomName, room.areaType, usedSrcOnPage)

  const isSingle = rooms.length === 1
  const isPair = rooms.length === 2
  const isTrio = rooms.length === 3
  const isQuad = !isSingle && !isPair && !isTrio

  return (
    <OwnerSlide
      anchorId={anchorId}
      model={model}
      chapterLabel={`空间实景${partSuffix}`}
      no={no}
      total={total}
      name={`空间实景画报${partSuffix}`}
      className={isQuad ? 'px-[64px] pt-[36px] pb-[52px]' : undefined}
    >
      {isQuad ? (
        <div
          data-slot="owner-room-design-page"
          data-room-cards={rooms.length}
          className="mx-auto grid min-h-0 w-full max-w-[1064px] flex-1 grid-cols-2 grid-rows-2 content-center gap-x-[64px] gap-y-[26px] overflow-hidden"
        >
          {rooms.map((room) => {
            const src = pick(room)
            return (
              <figure
                key={room.key}
                data-room-story={room.roomName}
                data-room-photo={src}
                className="flex min-h-0 min-w-0 flex-col justify-center"
              >
                <div className="aspect-[16/9] w-full overflow-hidden bg-[#e8eaec]">
                  <img
                    src={src}
                    alt={room.roomName}
                    loading="eager"
                    decoding="sync"
                    className="size-full object-cover object-center"
                  />
                </div>
                <figcaption className="shrink-0 space-y-[3px] pt-[10px]">
                  <div className="flex items-baseline justify-between gap-[14px]">
                    <h3 className="shrink-0 text-[18px] leading-tight font-light tracking-[-0.01em] text-[#141414]">
                      {roomTitle(room)}
                    </h3>
                    <span className="truncate text-right text-[12.5px] font-light text-[#5a5f66]">
                      {roomProse(room)}
                    </span>
                  </div>
                  <p className="truncate text-[10.5px] font-light text-[#8c929a]">
                    {roomDeviceSummary(room) || '—'}
                  </p>
                </figcaption>
              </figure>
            )
          })}
        </div>
      ) : (
        <div
          data-slot="owner-room-design-page"
          data-room-cards={rooms.length}
          className={cn(
            'grid min-h-0 flex-1 items-center overflow-hidden',
            isSingle
              ? 'mx-auto w-full max-w-[920px] grid-cols-1'
              : isPair
                ? 'grid-cols-2 gap-[44px]'
                : 'grid-cols-3 gap-[32px]',
          )}
        >
          {rooms.map((room) => {
            const src = pick(room)
            return (
              <figure
                key={room.key}
                data-room-story={room.roomName}
                data-room-photo={src}
                className="flex min-w-0 flex-col"
              >
                <div className="aspect-[16/9] w-full overflow-hidden bg-[#e8eaec]">
                  <img
                    src={src}
                    alt={room.roomName}
                    loading="eager"
                    decoding="sync"
                    className="size-full object-cover object-center"
                  />
                </div>
                <figcaption className="space-y-[6px] pt-[16px]">
                  <div className="flex items-baseline justify-between gap-[12px]">
                    <h3
                      className={cn(
                        'truncate font-light tracking-[-0.01em] text-[#141414]',
                        isSingle ? 'text-[26px]' : isPair ? 'text-[21px]' : 'text-[18px]',
                      )}
                    >
                      {roomTitle(room)}
                    </h3>
                    <span className="doc-latin shrink-0 text-[11px] font-light text-[#8c929a] tabular-nums">
                      {room.totalPoints} 处
                    </span>
                  </div>
                  <p className="line-clamp-2 text-[13.5px] leading-[1.58] font-light text-[#5a5f66]">
                    {roomProse(room)}
                  </p>
                  <p className="truncate border-t border-[#e6e8eb] pt-[8px] text-[10.5px] font-light text-[#8c929a]">
                    {roomDeviceSummary(room) || '—'}
                  </p>
                </figcaption>
              </figure>
            )
          })}
        </div>
      )}
    </OwnerSlide>
  )
}
