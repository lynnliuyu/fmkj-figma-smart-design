/**
 * 末页 · 本屋水电预留与安装关键提醒（Issue #885）：
 * - 严格按本屋实有设备动态生成；
 * - 彻底移除底部重复微信个人号硬广与网页按钮条（网页底部已有统一服务横幅）。
 */
import { cn } from '@/lib/utils'

import { pad } from '../deck/model'
import type { DeckCtx } from '../deck/parts'
import { OwnerChapterHeader, OwnerSlide } from './chrome'
import { OWNER_ANCHORS } from './label-utils'
import type { OwnerDeckModel } from './model'

export function OwnerWiringPage({
  ctx: _ctx,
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
    <OwnerSlide
      anchorId={OWNER_ANCHORS.wiring}
      model={model}
      chapterLabel="水电预留与安装提醒"
      no={no}
      total={total}
      name="水电预留与安装提醒"
    >
      <OwnerChapterHeader
        no={no}
        title="水电预留与安装关键提醒"
        subtitle="仅针对本方案实有设备动态汇总 · 可直接发给水电工与木工现场核对"
        meta={`${reminders.length} 条提醒`}
      />

      <div
        className="flex min-h-0 flex-1 flex-col gap-[18px] overflow-hidden"
        data-slot="owner-wiring-page"
      >
        {reminders.length > 0 ? (
          <div className={cn('grid gap-[14px]', compact ? 'grid-cols-3' : 'grid-cols-2')}>
            {reminders.map((r, i) => (
              <article
                key={r.id}
                data-slot={`owner-wiring-${r.id}`}
                className={cn(
                  'flex flex-col gap-[8px] rounded-[14px] border border-[#e5e7eb] bg-[#fafafa]',
                  compact ? 'px-[18px] py-[15px]' : 'px-[22px] py-[18px]',
                )}
              >
                <div className="flex items-center justify-between gap-[8px]">
                  <div className="flex items-center gap-[8px]">
                    <span className="doc-numeral text-[15px] leading-none font-medium text-[#111318] tabular-nums">
                      {pad(i + 1)}
                    </span>
                    <span className="rounded-full bg-white px-[8px] py-[2px] text-[10px] font-medium text-[#475569] ring-1 ring-[#e2e8f0]">
                      {r.phase}
                    </span>
                    {r.critical ? (
                      <span className="rounded-full bg-[#fef3c7] px-[7px] py-[2px] text-[10px] font-medium text-[#92400e]">
                        必查
                      </span>
                    ) : null}
                  </div>
                  <span className="doc-latin truncate text-[10px] text-[#64748b] tabular-nums">
                    {r.matchedLabel}
                  </span>
                </div>
                <h3
                  className={cn(
                    'font-semibold leading-snug text-[#111318]',
                    compact ? 'text-[14px]' : 'text-[15.5px]',
                  )}
                >
                  {r.title}
                </h3>
                <p
                  className={cn(
                    'leading-[1.62] text-[#475569]',
                    compact ? 'text-[11.5px]' : 'text-[12.5px]',
                  )}
                >
                  {r.detail}
                </p>
              </article>
            ))}
          </div>
        ) : (
          <div className="flex flex-1 items-center justify-center rounded-[14px] border border-dashed border-[#cbd5e1] bg-[#fafafa] p-[32px] text-[13.5px] text-[#64748b]">
            完成点位布置后，此处会自动生成针对本屋的水电预留与安装提醒。
          </div>
        )}

        <p className="mt-auto border-t border-[#e5e7eb] pt-[12px] text-[11px] text-[#64748b]">
          本清单仅供施工现场交底与复核使用 · 预留尺寸与电气回路请以现场实测及对应产品说明书为准。
        </p>
      </div>
    </OwnerSlide>
  )
}
