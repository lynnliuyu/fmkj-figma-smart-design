/* eslint-disable @next/next/no-img-element -- 方案书导出 PDF 与打印须使用同源 <img> 确保完整内嵌 */
/**
 * 空间实景画报页（Issue #898，对齐 direction-c c-03-living）：
 * - 纯白画廊纸面零边框、零阴影、零机械编号 `01/02/03`、照片零压字；
 * - 4 间采用 Kinfolk 非对称画册版式（左大幅主角图 + 右上宽画幅 + 右下双图）；
 * - 1 / 2 / 3 间自适应均衡画廊版式，绝无空洞留白或同页撞图。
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
    >
      {isQuad ? (
        <div
          data-slot="owner-room-design-page"
          data-room-cards={rooms.length}
          className="grid min-h-0 flex-1 grid-cols-[640px_minmax(0,1fr)] gap-[48px] overflow-hidden"
        >
          {/* 左：主角大画幅 */}
          {(() => {
            const lead = rooms[0]!
            const src = pick(lead)
            return (
              <figure
                key={lead.key}
                data-room-story={lead.roomName}
                data-room-photo={src}
                className="flex min-h-0 min-w-0 flex-col justify-between"
              >
                <div className="min-h-0 flex-1 overflow-hidden bg-[#e8eaec]">
                  <img
                    src={src}
                    alt={lead.roomName}
                    loading="eager"
                    decoding="sync"
                    className="size-full object-cover object-[center_48%]"
                  />
                </div>
                <figcaption className="shrink-0 space-y-[6px] pt-[16px]">
                  <div className="flex items-baseline justify-between gap-[20px]">
                    <h3 className="shrink-0 text-[24px] leading-tight font-light tracking-[-0.015em] text-[#141414]">
                      {roomTitle(lead)}
                    </h3>
                    <p className="line-clamp-2 text-right text-[13.5px] leading-[1.52] font-light text-[#5a5f66]">
                      {roomProse(lead)}
                    </p>
                  </div>
                  <p className="truncate text-[10.5px] font-light text-[#8c929a]">
                    {roomDeviceSummary(lead)}
                  </p>
                </figcaption>
              </figure>
            )
          })()}

          {/* 右：上宽画幅 + 下双图 */}
          <div className="grid min-h-0 min-w-0 grid-rows-[minmax(0,1.22fr)_minmax(0,1fr)] gap-[26px]">
            {(() => {
              const top = rooms[1]!
              const src = pick(top)
              return (
                <figure
                  key={top.key}
                  data-room-story={top.roomName}
                  data-room-photo={src}
                  className="flex min-h-0 min-w-0 flex-col"
                >
                  <div className="min-h-0 flex-1 overflow-hidden bg-[#e8eaec]">
                    <img
                      src={src}
                      alt={top.roomName}
                      loading="eager"
                      decoding="sync"
                      className="size-full object-cover object-center"
                    />
                  </div>
                  <figcaption className="shrink-0 space-y-[4px] pt-[12px]">
                    <div className="flex items-baseline justify-between gap-[16px]">
                      <strong className="shrink-0 text-[18px] font-normal text-[#141414]">
                        {roomTitle(top)}
                      </strong>
                      <span className="truncate text-[13px] font-light text-[#5a5f66]">
                        {roomProse(top)}
                      </span>
                    </div>
                    <p className="truncate text-[10.5px] font-light text-[#8c929a]">
                      {roomDeviceSummary(top)}
                    </p>
                  </figcaption>
                </figure>
              )
            })()}

            <div className="grid min-h-0 min-w-0 grid-cols-2 gap-[24px]">
              {rooms.slice(2, 4).map((room) => {
                const src = pick(room)
                return (
                  <figure
                    key={room.key}
                    data-room-story={room.roomName}
                    data-room-photo={src}
                    className="flex min-h-0 min-w-0 flex-col"
                  >
                    <div className="min-h-0 flex-1 overflow-hidden bg-[#e8eaec]">
                      <img
                        src={src}
                        alt={room.roomName}
                        loading="eager"
                        decoding="sync"
                        className="size-full object-cover object-center"
                      />
                    </div>
                    <figcaption className="shrink-0 space-y-[3px] pt-[10px]">
                      <strong className="block truncate text-[15.5px] font-normal text-[#141414]">
                        {roomTitle(room)}
                      </strong>
                      <span className="line-clamp-2 block text-[12px] leading-[1.45] font-light text-[#5a5f66]">
                        {roomProse(room)}
                      </span>
                      <p className="truncate pt-[1px] text-[10px] font-light text-[#8c929a]">
                        {roomDeviceSummary(room)}
                      </p>
                    </figcaption>
                  </figure>
                )
              })}
            </div>
          </div>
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
                <div
                  className={cn(
                    'w-full overflow-hidden bg-[#e8eaec]',
                    isTrio ? 'aspect-[16/10]' : 'aspect-[16/9]',
                  )}
                >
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
