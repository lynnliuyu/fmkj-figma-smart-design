/* eslint-disable @next/next/no-img-element -- 方案书导出 PDF 与打印须使用同源 <img> 确保完整内嵌 */
/**
 * 空间实景画报页（Issue #894 r3）：
 * - 全页 1 / 2 / 3 / 4 间布局一律采用精确 `aspect-[16/9]`（0.0% 裁损！），吊顶传感器/AP、茶几、床尾与晾衣架 100% 完整入画；
 * - 4 间（2×2）：每格满宽左 `16:9` 实景大图 + 右极简排版，呼吸留白充足、零溢出行；
 * - 零方框、零圆角贴片、照片零压字零渐变；`OWNER_ROOMS_PER_PAGE` 从 `label-utils` 引入解循环依赖。
 */
import { cn } from '@/lib/utils'

import { pad } from '../deck/model'
import { OwnerChapterHeader, OwnerSlide } from './chrome'
import { OWNER_ROOMS_PER_PAGE } from './label-utils'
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
      <OwnerChapterHeader
        no={no}
        title={`空间实景画报${partSuffix}`}
        meta={`${model.roomStories.length} 间 · 本页 ${rooms.length} 间`}
      />

      <div
        data-slot="owner-room-design-page"
        data-room-cards={rooms.length}
        className={cn(
          'grid min-h-0 flex-1 overflow-hidden border-t border-[#e4e2dc] pt-[20px]',
          isSingle
            ? 'mx-auto w-full max-w-[820px] grid-cols-1 content-center'
            : isPair
              ? 'grid-cols-2 content-center gap-x-[44px]'
              : isTrio
                ? 'grid-cols-3 content-center gap-x-[32px]'
                : 'grid-cols-2 grid-rows-2 content-stretch gap-x-[44px] gap-y-[28px]',
        )}
      >
        {rooms.map((room, idx) => {
          const photoSrc = pickRoomScenePhoto(room.roomName, room.areaType, usedSrcOnPage)
          const visibleBullets = room.highlights.slice(0, isSingle || isPair ? 3 : 2)
          const deviceLine = room.devices
            .map((d) => (d.count > 1 ? `${d.label} ×${d.count}` : d.label))
            .join(' · ')

          if (isQuad) {
            return (
              <article
                key={room.key}
                data-room-story={room.roomName}
                data-room-photo={photoSrc}
                className="grid min-h-0 min-w-0 grid-cols-[400px_minmax(0,1fr)] items-center gap-[20px] border-b border-[#eceae4] pb-[20px]"
              >
                {/* 左侧精确 16:9（400×225，0.0% 裁损！）锐角实景图：零贴片、零叠字、零渐变 */}
                <div className="aspect-[16/9] w-[400px] shrink-0 overflow-hidden rounded-[2px] bg-[#ebe7df]">
                  <img
                    src={photoSrc}
                    alt={room.roomName}
                    loading="eager"
                    decoding="sync"
                    className="size-full object-cover object-center"
                  />
                </div>

                {/* 右侧极简出版文字栏 */}
                <div className="flex h-[225px] min-w-0 flex-col justify-between py-[4px]">
                  <div className="space-y-[10px]">
                    <div className="flex items-baseline justify-between gap-[8px]">
                      <div className="flex min-w-0 items-baseline gap-[7px]">
                        <span className="doc-numeral text-[11px] font-medium text-[#8f744b] tabular-nums">
                          {pad(baseNumber + idx + 1)}
                        </span>
                        <h3 className="truncate text-[18px] leading-tight font-medium tracking-[-0.01em] text-[#18181b]">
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

                    <p className="text-[13px] leading-[1.45] font-medium text-[#18181b]">
                      {room.theme}
                    </p>

                    <ul className="space-y-[6px] pt-[2px]">
                      {visibleBullets.map((line) => (
                        <li
                          key={line}
                          className="flex items-start gap-[7px] text-[11.5px] leading-[1.52] text-[#6b6b68]"
                        >
                          <span
                            aria-hidden
                            className="mt-[8px] h-px w-[7px] shrink-0 bg-[#8f744b]/70"
                          />
                          <span className="line-clamp-2">{line}</span>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <p className="line-clamp-2 border-t border-[#e4e2dc] pt-[8px] text-[10px] leading-[1.45] tracking-[0.02em] text-[#9a9892]">
                    {deviceLine || '—'}
                  </p>
                </div>
              </article>
            )
          }

          return (
            <article
              key={room.key}
              data-room-story={room.roomName}
              data-room-photo={photoSrc}
              className="flex min-h-0 min-w-0 flex-col justify-between"
            >
              <div className="min-h-0">
                {/* 纯净精确 16:9（0.0% 裁损！）锐角实景图：零贴片、零叠字、零渐变 */}
                <div className="aspect-[16/9] w-full shrink-0 overflow-hidden rounded-[2px] bg-[#ebe7df]">
                  <img
                    src={photoSrc}
                    alt={room.roomName}
                    loading="eager"
                    decoding="sync"
                    className="size-full object-cover object-center"
                  />
                </div>

                {/* 图下精简排版 */}
                <div className="pt-[12px]">
                  <div className="flex items-baseline justify-between gap-[10px]">
                    <div className="flex min-w-0 items-baseline gap-[8px]">
                      <span className="doc-numeral text-[12px] font-medium text-[#8f744b] tabular-nums">
                        {pad(baseNumber + idx + 1)}
                      </span>
                      <h3
                        className={cn(
                          'truncate font-medium leading-tight tracking-[-0.01em] text-[#18181b]',
                          isSingle ? 'text-[23px]' : isPair ? 'text-[19px]' : 'text-[17px]',
                        )}
                      >
                        {room.roomName}
                      </h3>
                      {room.floorName ? (
                        <span className="shrink-0 text-[10.5px] tracking-[0.06em] text-[#9a9892]">
                          {room.floorName}
                        </span>
                      ) : null}
                    </div>
                    <span className="doc-latin shrink-0 text-[10.5px] tracking-[0.06em] text-[#9a9892] tabular-nums">
                      {room.totalPoints} 处
                    </span>
                  </div>

                  <p
                    className={cn(
                      'mt-[5px] truncate font-medium text-[#18181b]',
                      isSingle ? 'text-[15px]' : isPair ? 'text-[14px]' : 'text-[12.5px]',
                    )}
                  >
                    {room.theme}
                  </p>

                  <ul className="mt-[7px] space-y-[4px]">
                    {visibleBullets.map((line) => (
                      <li
                        key={line}
                        className={cn(
                          'flex items-start gap-[7px] text-[#6b6b68]',
                          isSingle || isPair
                            ? 'text-[12px] leading-[1.55]'
                            : 'text-[11px] leading-[1.48]',
                        )}
                      >
                        <span
                          aria-hidden
                          className="mt-[8px] h-px w-[7px] shrink-0 bg-[#8f744b]/70"
                        />
                        <span className="line-clamp-2">{line}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* 底部极细线 + 静谧实配文字（自然换行至多 2 行） */}
              <p className="mt-[10px] line-clamp-2 border-t border-[#e4e2dc] pt-[7px] text-[10px] leading-[1.42] tracking-[0.02em] text-[#9a9892]">
                {deviceLine || '—'}
              </p>
            </article>
          )
        })}
      </div>
    </OwnerSlide>
  )
}
