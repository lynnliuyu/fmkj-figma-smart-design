/* eslint-disable @next/next/no-img-element -- 方案书导出 PDF 与打印须使用同源 <img> 确保完整内嵌 */
/**
 * 逐空间实景图文解读页（Issue #892）：
 * - 彻底告别纯白文字卡片，每张空间卡顶部配该空间专属仓内高定实景图（玄关 01 / 客厅 02 / 餐厅 03 / 厨房 04 / 主卧 05 / 儿童房 06 / 卫浴 07 / 阳台 08 / 书房 09 / 过道 10 / 夜景 11·12·13）；
 * - 图上轻叠空间名、楼层徽章与一句大白话主题，下方 2 条紧扣本屋实有设备的亮点 + 精致灰底实图圆标配置。
 */
import { RoomIconBadge } from '@/components/room-icon-badge'
import { cn } from '@/lib/utils'

import { OwnerChapterHeader, OwnerProductBadge, OwnerSlide } from './chrome'
import type { OwnerDeckModel } from './model'
import { pickRoomScenePhoto } from './scene-assets'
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
  const useTwoCols = rooms.length === 2 || rooms.length === 4
  const usedSrcOnPage = new Set<string>()
  const photoHeightClass = rooms.length <= 3 ? 'h-[268px]' : useTwoCols ? 'h-[184px]' : 'h-[172px]'

  return (
    <OwnerSlide
      anchorId={anchorId}
      model={model}
      chapterLabel={`空间实景${partSuffix}`}
      no={no}
      total={total}
      name={`空间实景解读${partSuffix}`}
    >
      <OwnerChapterHeader
        no={no}
        title={`推开每扇门：实景与体验${partSuffix}`}
        subtitle="每个重点空间搭配高定实景参考，讲清本屋已配设备如何让日常更方便、更安全"
        meta={`共 ${model.roomStories.length} 个空间 · 本页 ${rooms.length} 间`}
      />

      <div
        data-slot="owner-room-design-page"
        data-room-cards={rooms.length}
        className={cn(
          'grid min-h-0 flex-1 overflow-hidden',
          rooms.length <= 3 ? 'content-center gap-[20px]' : 'content-stretch gap-[14px]',
          rooms.length === 1
            ? 'mx-auto w-full max-w-[640px] grid-cols-1'
            : useTwoCols
              ? 'grid-cols-2'
              : 'grid-cols-3',
        )}
      >
        {rooms.map((room) => {
          const photoSrc = pickRoomScenePhoto(room.roomName, room.areaType, usedSrcOnPage)
          const visibleBullets = room.highlights.slice(0, rooms.length <= 4 ? 3 : 2)
          const visibleDevices = room.devices.slice(0, rooms.length <= 4 ? 8 : 6)
          return (
            <article
              key={room.key}
              data-room-story={room.roomName}
              data-room-photo={photoSrc}
              className={cn(
                'flex min-h-0 min-w-0 flex-col overflow-hidden rounded-[15px] border border-[#e5e7eb] bg-[#fafafa]',
                rooms.length <= 3 && 'min-h-[452px]',
              )}
            >
              {/* 顶部：专属高清空间实景图 + 轻叠空间名与大白话主题 */}
              <div
                className={cn(
                  'relative w-full shrink-0 overflow-hidden bg-[#0f172a]',
                  photoHeightClass,
                )}
              >
                <img
                  src={photoSrc}
                  alt={`${room.roomName} 智能家居实景氛围参考`}
                  loading="eager"
                  decoding="sync"
                  className="size-full object-cover object-center"
                />
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-[106px] bg-gradient-to-t from-black/82 via-black/40 to-transparent"
                />
                <div className="absolute top-[10px] right-[10px] flex items-center gap-[5px]">
                  {room.floorName ? (
                    <span className="rounded-full bg-black/45 px-[7px] py-[2px] text-[9.5px] font-medium text-white backdrop-blur-xs">
                      {room.floorName}
                    </span>
                  ) : null}
                  <span className="doc-latin rounded-full bg-white/92 px-[8px] py-[2px] text-[9.5px] font-semibold text-[#111318] tabular-nums">
                    {room.totalPoints} 处
                  </span>
                </div>
                <div className="absolute inset-x-[13px] bottom-[10px] flex flex-col gap-[3px] text-white">
                  <div className="flex items-center gap-[7px]">
                    <RoomIconBadge
                      name={room.roomName}
                      size="xs"
                      className="size-[20px] rounded-[6px] bg-white/92 ring-0"
                    />
                    <h3
                      className={cn(
                        'truncate font-semibold leading-tight tracking-[-0.01em] text-white',
                        useTwoCols ? 'text-[17px]' : 'text-[15.5px]',
                      )}
                    >
                      {room.roomName}
                    </h3>
                  </div>
                  <p className="line-clamp-1 text-[11px] font-medium text-white/92">{room.theme}</p>
                </div>
              </div>

              {/* 下部：紧凑实用亮点 + 产品圆标配置 */}
              <div className="flex min-h-0 flex-1 flex-col justify-between gap-[8px] px-[14px] py-[11px]">
                <ul className="space-y-[5px]">
                  {visibleBullets.map((line) => (
                    <li
                      key={line}
                      className={cn(
                        'flex items-start gap-[7px] text-[#334155]',
                        useTwoCols
                          ? 'text-[11.5px] leading-[1.48]'
                          : 'text-[10.8px] leading-[1.42]',
                      )}
                    >
                      <span
                        aria-hidden
                        className="mt-[6px] size-[4px] shrink-0 rounded-full bg-[#0f172a]/55"
                      />
                      <span className="line-clamp-2">{line}</span>
                    </li>
                  ))}
                </ul>

                <div className="flex flex-wrap items-center gap-[4.5px] border-t border-[#e8ebf0] pt-[8px]">
                  {visibleDevices.map((d) => (
                    <span
                      key={d.deviceType}
                      className="inline-flex items-center gap-[4px] rounded-full bg-white px-[6.5px] py-[2.5px] text-[9.5px] text-[#334155] ring-1 ring-[#e2e8f0]"
                    >
                      <OwnerProductBadge
                        imageUrl={d.imageUrl}
                        deviceType={d.deviceType}
                        alt={d.label}
                        sizeClass="size-[14px]"
                        markerClass="size-[10px]"
                      />
                      <span>{d.label}</span>
                      {d.count > 1 ? (
                        <span className="doc-latin text-[#64748b] tabular-nums">×{d.count}</span>
                      ) : null}
                    </span>
                  ))}
                </div>
              </div>
            </article>
          )
        })}
      </div>
    </OwnerSlide>
  )
}
