/**
 * P02 · 你家的一天：24 小时真实智能生活故事轴（Issue #890）：
 * - 按清晨 → 离家 → 守护 → 归家 → 晚间 → 起夜时间轴讲透真实体验；
 * - 严格按本屋实有设备动态生成，无对应设备绝不硬凑假时刻；
 * - 底部精致灰底实图圆标轻标签注明「由本屋已配设备实现」。
 */
import { Briefcase, Film, Home, Moon, ShieldCheck, Sunrise, type LucideIcon } from 'lucide-react'

import { cn } from '@/lib/utils'

import { OwnerChapterHeader, OwnerProductBadge, OwnerSlide } from './chrome'
import { OWNER_ANCHORS } from './label-utils'
import type { OwnerDeckModel } from './model'
import type { OwnerDayMoment } from './story-model'

const MOMENT_META: Record<OwnerDayMoment['key'], { Icon: LucideIcon; tone: string }> = {
  morning: { Icon: Sunrise, tone: 'bg-[#fffbeb] text-[#b45309] ring-[#fde68a]/80' },
  leave: { Icon: Briefcase, tone: 'bg-[#f1f5f9] text-[#334155] ring-[#cbd5e1]/80' },
  guard: { Icon: ShieldCheck, tone: 'bg-[#f0fdfa] text-[#0f766e] ring-[#99f6e4]/80' },
  home: { Icon: Home, tone: 'bg-[#fff7ed] text-[#c2410c] ring-[#fed7aa]/80' },
  evening: { Icon: Film, tone: 'bg-[#f5f3ff] text-[#6d28d9] ring-[#ddd6fe]/80' },
  night: { Icon: Moon, tone: 'bg-[#eef2ff] text-[#4338ca] ring-[#c7d2fe]/80' },
}

export function OwnerDayStoryPage({
  model,
  no,
  total,
}: {
  model: OwnerDeckModel
  no: number
  total: number
}) {
  const moments = model.dayMoments
  const threeCol = moments.length >= 5

  return (
    <OwnerSlide
      anchorId={OWNER_ANCHORS.day}
      model={model}
      chapterLabel="你家的一天"
      no={no}
      total={total}
      name="你家的一天 · 24 小时智能生活"
    >
      <OwnerChapterHeader
        no={no}
        title="你家的一天：把繁琐留给房子"
        subtitle="按 24 小时真实作息串联本屋已配设备 · 每一段体验都有实际硬件落地，不画大饼"
        meta={`${moments.length} 个生活瞬间`}
      />

      <div
        data-slot="owner-day-story-page"
        className="flex min-h-0 flex-1 flex-col gap-[12px] overflow-hidden"
      >
        {/* 顶部极简时间进度刻度轴 */}
        <div className="relative flex shrink-0 items-center justify-between px-[28px] py-[4px]">
          <div className="absolute inset-x-[40px] top-1/2 h-px -translate-y-1/2 bg-[#e2e8f0]" />
          {moments.map((m) => (
            <div
              key={m.id}
              className="relative z-10 inline-flex items-center gap-[5px] rounded-full border border-[#e2e8f0] bg-white px-[11px] py-[4px]"
            >
              <span className="size-[5px] rounded-full bg-[#0f172a]" aria-hidden />
              <span className="doc-latin text-[10.5px] font-semibold text-[#111318] tabular-nums">
                {m.time}
              </span>
              <span className="text-[10.5px] text-[#64748b]">{m.title}</span>
            </div>
          ))}
        </div>

        {/* 故事卡网格（3×2 或 2×2，严格 min-h-0 防止底部裁切） */}
        <div
          className={cn(
            'grid min-h-0 flex-1 content-stretch gap-[14px]',
            threeCol ? 'grid-cols-3' : 'grid-cols-2',
          )}
        >
          {moments.map((m, idx) => {
            const { Icon, tone } = MOMENT_META[m.key]
            return (
              <article
                key={m.id}
                data-day-moment={m.key}
                className={cn(
                  'flex min-h-0 min-w-0 flex-col justify-between rounded-[14px] border border-[#e5e7eb] bg-[#fafafa] p-[16px]',
                  moments.length === 5 && idx === moments.length - 1 && 'col-span-2',
                )}
              >
                <div className="space-y-[10px]">
                  <div className="flex items-start justify-between gap-[10px]">
                    <div className="flex items-center gap-[10px]">
                      <span
                        aria-hidden
                        className={cn(
                          'inline-flex size-[34px] shrink-0 items-center justify-center rounded-[10px] ring-1',
                          tone,
                        )}
                      >
                        <Icon className="size-[16px]" strokeWidth={1.75} />
                      </span>
                      <div className="min-w-0">
                        <p className="doc-latin text-[11px] font-semibold tracking-[0.06em] text-[#64748b] tabular-nums">
                          {m.time}
                        </p>
                        <h3 className="text-[17px] leading-tight font-semibold tracking-[-0.02em] text-[#111318]">
                          {m.title}
                        </h3>
                      </div>
                    </div>
                  </div>

                  {/* 痛点 → 体验化解 */}
                  <div className="space-y-[7px] rounded-[10px] border border-[#e8ebf0] bg-white px-[13px] py-[10px]">
                    <div>
                      <p className="text-[9.5px] font-semibold tracking-[0.1em] text-[#94a3b8]">
                        过去麻烦在
                      </p>
                      <p className="mt-[2px] text-[11.5px] leading-[1.42] text-[#64748b]">
                        {m.painPoint}
                      </p>
                    </div>
                    <div className="h-px bg-[#f1f5f9]" />
                    <div>
                      <p className="text-[9.5px] font-semibold tracking-[0.1em] text-[#0f766e]">
                        现在只需
                      </p>
                      <p className="mt-[2px] text-[12px] leading-[1.48] font-medium text-[#111318]">
                        {m.experience}
                      </p>
                    </div>
                  </div>
                </div>

                {/* 底部实有设备轻标签 */}
                <div className="mt-[10px] space-y-[6px] border-t border-[#e8ebf0] pt-[9px]">
                  <div className="flex items-center justify-between text-[9.5px] text-[#64748b]">
                    <span>由本屋已配设备实现</span>
                    <span className="truncate">{m.roomsLabel}</span>
                  </div>
                  <div className="flex flex-wrap gap-[5px]">
                    {m.devices.map((d) => (
                      <span
                        key={d.deviceType}
                        data-day-device={d.deviceType}
                        className="inline-flex items-center gap-[4.5px] rounded-full bg-white px-[7px] py-[3px] text-[10px] text-[#1e293b] ring-1 ring-[#e2e8f0]"
                      >
                        <OwnerProductBadge
                          imageUrl={d.imageUrl}
                          deviceType={d.deviceType}
                          alt={d.label}
                          sizeClass="size-[16px]"
                          markerClass="size-[10px]"
                        />
                        <span>{d.label}</span>
                      </span>
                    ))}
                  </div>
                </div>
              </article>
            )
          })}
        </div>

        <p className="shrink-0 text-[10.5px] text-[#94a3b8]">
          注：上述生活节奏仅调用本方案实际布置的设备，交付调试时会按全家人的作息微调触发时间与亮度。
        </p>
      </div>
    </OwnerSlide>
  )
}
