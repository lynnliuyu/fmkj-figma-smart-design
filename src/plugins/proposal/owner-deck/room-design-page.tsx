/* eslint-disable @next/next/no-img-element -- 方案书导出 PDF 与打印须使用同源 <img> 确保完整内嵌 */
/**
 * 空间实景画报页（Issue #894 r2）：
 * - 每页 2×2 大画幅 4 间杂志画报（1/2/3 间自动适配居中海报，复用 OWNER_ROOMS_PER_PAGE）；
 * - 严格锁定裁损比例 <= 21%（2×2: 560×250 = 2.24:1 裁损 20.6%；3 间 16:10 裁损 10%；1/2 间原生 16:9 零裁切！）；
 * - 零方框、零圆角贴片、照片 100% 锐利切边无压字无渐变。
 */
import { cn } from '@/lib/utils'

import { pad } from '../deck/model'
import { OwnerChapterHeader, OwnerSlide } from './chrome'
import { OWNER_ROOMS_PER_PAGE } from './index'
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
  const usedSrcOnPage = new Set<string>()
  const baseNumber = pageIndex * OWNER_ROOMS_PER_PAGE

  const isSingle = rooms.length === 1
  const isPair = rooms.length === 2
  const isTrio = rooms.length === 3
  const photoClass = isSingle
    ? 'aspect-[16/9] w-full'
    : isPair
      ? 'aspect-[16/9] w-full'
      : isTrio
        ? 'aspect-[16/10] w-full'
        : 'h-[250px] w-full'

  return (
    <OwnerSlide
      anchorId={anchorId}
      model={model}
      chapterLabel={`空间实景${partSuffix}`}
      no={no}
      total={total}
      name={`空间实景画报${partSuffix}`}
    >
      <OwnerChapterHeader
        no={no}
        title={`空间实景画报${partSuffix}`}
        meta={`${model.roomStories.length} 间 · 本页 ${rooms.length} 间`}
      />

      <div
        data-slot="owner-room-design-page"
        data-room-cards={rooms.length}
        className={cn(
          'grid min-h-0 flex-1 overflow-hidden border-t border-[#e4e2dc] pt-[16px]',
          isSingle
            ? 'mx-auto w-full max-w-[820px] grid-cols-1 content-center'
            : isPair
              ? 'grid-cols-2 content-center gap-x-[44px]'
              : isTrio
                ? 'grid-cols-3 content-center gap-x-[32px]'
                : 'mx-auto w-full max-w-[1168px] grid-cols-2 grid-rows-2 gap-x-[48px] gap-y-[18px]',
        )}
      >
        {rooms.map((room, idx) => {
          const photoSrc = pickRoomScenePhoto(room.roomName, room.areaType, usedSrcOnPage)
          const visibleBullets = room.highlights.slice(0, isSingle || isPair ? 3 : 2)
          const deviceLine = room.devices
            .map((d) => (d.count > 1 ? `${d.label} ×${d.count}` : d.label))
            .join(' · ')

          return (
            <article
              key={room.key}
              data-room-story={room.roomName}
              data-room-photo={photoSrc}
              className="flex min-h-0 min-w-0 flex-col justify-between"
            >
              <div className="min-h-0">
                {/* 纯净锐角大画幅实景图：零贴片、零叠字、零渐变 */}
                <div
                  className={cn('shrink-0 overflow-hidden rounded-[2px] bg-[#ebe7df]', photoClass)}
                >
                  <img
                    src={photoSrc}
                    alt={room.roomName}
                    loading="eager"
                    decoding="sync"
                    className="size-full object-cover object-center"
                  />
                </div>

                {/* 图下精简排版 */}
                <div className="pt-[8px]">
                  <div className="flex items-baseline justify-between gap-[10px]">
                    <div className="flex min-w-0 items-baseline gap-[8px]">
                      <span className="doc-numeral text-[11px] font-medium text-[#8f744b] tabular-nums">
                        {pad(baseNumber + idx + 1)}
                      </span>
                      <h3
                        className={cn(
                          'truncate font-medium leading-tight tracking-[-0.01em] text-[#18181b]',
                          isSingle ? 'text-[22px]' : isPair ? 'text-[19px]' : 'text-[16px]',
                        )}
                      >
                        {room.roomName}
                      </h3>
                      {room.floorName ? (
                        <span className="shrink-0 text-[10px] tracking-[0.06em] text-[#9a9892]">
                          {room.floorName}
                        </span>
                      ) : null}
                    </div>
                    <span className="doc-latin shrink-0 text-[10px] tracking-[0.06em] text-[#9a9892] tabular-nums">
                      {room.totalPoints} 处
                    </span>
                  </div>

                  <p
                    className={cn(
                      'mt-[3px] truncate font-medium text-[#18181b]',
                      isSingle ? 'text-[14.5px]' : isPair ? 'text-[13.5px]' : 'text-[11.5px]',
                    )}
                  >
                    {room.theme}
                  </p>

                  <ul
                    className={cn(
                      'mt-[4px]',
                      isSingle || isPair
                        ? 'space-y-[4px]'
                        : 'flex flex-wrap gap-x-[14px] gap-y-[2px]',
                    )}
                  >
                    {visibleBullets.map((line) => (
                      <li
                        key={line}
                        className={cn(
                          'flex items-center gap-[6px] text-[#6b6b68]',
                          isSingle || isPair
                            ? 'text-[12px] leading-[1.5]'
                            : 'text-[10.5px] leading-[1.4]',
                        )}
                      >
                        <span aria-hidden className="h-px w-[6px] shrink-0 bg-[#8f744b]/70" />
                        <span className="truncate">{line}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* 底部极细线 + 静谧实配文字（自然换行至多 2 行） */}
              <p className="mt-[6px] line-clamp-2 border-t border-[#e4e2dc] pt-[5px] text-[9.5px] leading-[1.35] tracking-[0.02em] text-[#9a9892]">
                {deviceLine || '—'}
              </p>
            </article>
          )
        })}
      </div>
    </OwnerSlide>
  )
}
