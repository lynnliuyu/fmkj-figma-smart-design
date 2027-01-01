/* eslint-disable @next/next/no-img-element -- 方案书导出 PDF 与打印须使用同源 <img> 确保完整内嵌 */
/**
 * 空间实景画报页（Issue #894《安邸 AD》画报版）：
 * - 每页 2×2 大画幅 4 间杂志画报（告别 6 个电商小卡片！3 间尾页为 3 列等高海报，2 间为双栏竖幅，1 间为居中专页）；
 * - 零方框、零圆角贴片、照片 100% 锐利切边无压字无渐变；
 * - 图下干净印刷排版：`01 玄关` + 优雅设计主张 + 2 条简明生活体验 + 细线下 1 行静谧实配文字（如 `智能门锁 · 人体存在 · 四键开关`）。
 */
import { cn } from '@/lib/utils'

import { pad } from '../deck/model'
import { OwnerChapterHeader, OwnerSlide } from './chrome'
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
  const baseNumber = pageIndex * 4

  const isSingle = rooms.length === 1
  const isPair = rooms.length === 2
  const isTrio = rooms.length === 3
  const photoHeightClass = isSingle
    ? 'h-[396px]'
    : isPair
      ? 'h-[348px]'
      : isTrio
        ? 'h-[260px]'
        : 'h-[196px]'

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
        subtitle="以大画幅建筑实景搭配本屋真实配置，按归家动线呈现每间房的日常质感"
        meta={`共 ${model.roomStories.length} 个空间 · 本页 ${rooms.length} 间`}
      />

      <div
        data-slot="owner-room-design-page"
        data-room-cards={rooms.length}
        className={cn(
          'grid min-h-0 flex-1 overflow-hidden border-t border-[#e4e2dc] pt-[20px]',
          isSingle
            ? 'mx-auto w-full max-w-[780px] grid-cols-1 content-center'
            : isPair
              ? 'grid-cols-2 content-center gap-x-[44px]'
              : isTrio
                ? 'grid-cols-3 content-center gap-x-[32px]'
                : 'grid-cols-2 gap-x-[42px] gap-y-[26px]',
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
              <div>
                {/* 纯净锐角大画幅实景图：零贴片、零叠字、零渐变 */}
                <div
                  className={cn(
                    'w-full shrink-0 overflow-hidden rounded-[2px] bg-[#ebe7df]',
                    photoHeightClass,
                  )}
                >
                  <img
                    src={photoSrc}
                    alt={`${room.roomName} 实景氛围参考`}
                    loading="eager"
                    decoding="sync"
                    className="size-full object-cover object-center"
                  />
                </div>

                {/* 图下杂志排版 */}
                <div className="pt-[12px]">
                  <div className="flex items-baseline justify-between gap-[12px]">
                    <div className="flex min-w-0 items-baseline gap-[9px]">
                      <span className="doc-numeral text-[12px] font-medium text-[#8f744b] tabular-nums">
                        {pad(baseNumber + idx + 1)}
                      </span>
                      <h3
                        className={cn(
                          'truncate font-medium leading-tight tracking-[-0.01em] text-[#18181b]',
                          isSingle ? 'text-[24px]' : isPair ? 'text-[20px]' : 'text-[17.5px]',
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
                      {room.totalPoints} 处配置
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

                  <ul
                    className={cn(
                      'mt-[7px]',
                      isSingle || isPair ? 'space-y-[6px]' : 'space-y-[3.5px]',
                    )}
                  >
                    {visibleBullets.map((line) => (
                      <li
                        key={line}
                        className={cn(
                          'flex items-start gap-[8px] text-[#6b6b68]',
                          isSingle || isPair
                            ? 'text-[12.5px] leading-[1.6]'
                            : 'text-[11px] leading-[1.48]',
                        )}
                      >
                        <span
                          aria-hidden
                          className="mt-[7px] h-px w-[8px] shrink-0 bg-[#8f744b]/70"
                        />
                        <span className="line-clamp-2">{line}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* 底部极细线 + 静谧实配文字（自然换行零截断、零圆角芯片堆！） */}
              <p className="mt-[10px] border-t border-[#e4e2dc] pt-[7px] text-[10px] leading-[1.45] tracking-[0.02em] text-[#9a9892]">
                {deviceLine || '按本屋实际点位配置'}
              </p>
            </article>
          )
        })}
      </div>
    </OwnerSlide>
  )
}
