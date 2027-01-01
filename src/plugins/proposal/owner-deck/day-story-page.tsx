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
        className="flex min-h-0 flex-1 flex-col gap-[18px] overflow-hidden"
      >
        {/* 顶部极简时间进度刻度轴 */}
        <div className="relative flex shrink-0 items-center justify-between px-[28px] py-[8px]">
          <div className="absolute inset-x-[40px] top-1/2 h-px -translate-y-1/2 bg-[#e2e8f0]" />
          {moments.map((m) => (
            <div
              key={m.id}
              className="relative z-10 inline-flex items-center gap-[6px] rounded-full border border-[#e2e8f0] bg-white px-[12px] py-[5px]"
            >
              <span className="size-[6px] rounded-full bg-[#0f172a]" aria-hidden />
              <span className="doc-latin text-[11px] font-semibold text-[#111318] tabular-nums">
                {m.time}
              </span>
              <span className="text-[11px] text-[#64748b]">{m.title}</span>
            </div>
          ))}
        </div>

        {/* 故事卡网格（3×2 或 2×2） */}
        <div
          className={cn(
            'grid flex-1 content-stretch gap-[18px]',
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
                  'flex min-w-0 flex-col justify-between rounded-[16px] border border-[#e5e7eb] bg-[#fafafa] p-[22px]',
                  moments.length === 5 && idx === moments.length - 1 && 'col-span-2',
                )}
              >
                <div className="space-y-[14px]">
                  <div className="flex items-start justify-between gap-[10px]">
                    <div className="flex items-center gap-[11px]">
                      <span
                        aria-hidden
                        className={cn(
                          'inline-flex size-[38px] shrink-0 items-center justify-center rounded-[11px] ring-1',
                          tone,
                        )}
                      >
                        <Icon className="size-[18px]" strokeWidth={1.75} />
                      </span>
                      <div className="min-w-0">
                        <p className="doc-latin text-[11.5px] font-semibold tracking-[0.06em] text-[#64748b] tabular-nums">
                          {m.time}
                        </p>
                        <h3 className="text-[18px] leading-tight font-semibold tracking-[-0.02em] text-[#111318]">
                          {m.title}
                        </h3>
                      </div>
                    </div>
                  </div>

                  {/* 痛点 → 体验化解 */}
                  <div className="space-y-[10px] rounded-[12px] border border-[#e8ebf0] bg-white px-[15px] py-[13px]">
                    <div>
                      <p className="text-[10px] font-semibold tracking-[0.1em] text-[#94a3b8]">
                        过去麻烦在
                      </p>
                      <p className="mt-[3px] text-[12px] leading-[1.45] text-[#64748b]">
                        {m.painPoint}
                      </p>
                    </div>
                    <div className="h-px bg-[#f1f5f9]" />
                    <div>
                      <p className="text-[10px] font-semibold tracking-[0.1em] text-[#0f766e]">
                        现在只需
                      </p>
                      <p className="mt-[3px] text-[12.5px] leading-[1.58] font-medium text-[#111318]">
                        {m.experience}
                      </p>
                    </div>
                  </div>
                </div>

                {/* 底部实有设备轻标签 */}
                <div className="mt-[14px] space-y-[8px] border-t border-[#e8ebf0] pt-[11px]">
                  <div className="flex items-center justify-between text-[10px] text-[#64748b]">
                    <span>由本屋已配设备实现</span>
                    <span className="truncate">{m.roomsLabel}</span>
                  </div>
                  <div className="flex flex-wrap gap-[6px]">
                    {m.devices.map((d) => (
                      <span
                        key={d.deviceType}
                        data-day-device={d.deviceType}
                        className="inline-flex items-center gap-[5px] rounded-full bg-white px-[8px] py-[3.5px] text-[10.5px] text-[#1e293b] ring-1 ring-[#e2e8f0]"
                      >
                        <OwnerProductBadge
                          imageUrl={d.imageUrl}
                          deviceType={d.deviceType}
                          alt={d.label}
                          sizeClass="size-[17px]"
                          markerClass="size-[11px]"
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

        <p className="text-[11px] text-[#94a3b8]">
          注：上述生活节奏仅调用本方案实际布置的设备，交付调试时会按全家人的作息微调触发时间与亮度。
        </p>
      </div>
    </OwnerSlide>
  )
}
