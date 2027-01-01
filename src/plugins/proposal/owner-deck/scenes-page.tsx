/**
 * 新增 · 「本屋真实智能生活场景」页（Issue #885）：
 * - 位于分品类专图后、预算清单前，仅当实有设备可组成 >=2 个真实场景时动态生成；
 * - 100% 由本屋已布置设备组合，严禁虚构未配置设备的假联动。
 */
import {
  ArrowRight,
  Cpu,
  DoorOpen,
  Film,
  LogOut,
  Moon,
  ShieldCheck,
  Thermometer,
  type LucideIcon,
} from 'lucide-react'

import { cn } from '@/lib/utils'

import { pad } from '../deck/model'
import type { DeckCtx } from '../deck/parts'
import { OwnerChapterHeader, OwnerProductBadge, OwnerSlide } from './chrome'
import type { OwnerLivingScene } from './dynamic-content'
import { OWNER_ANCHORS } from './label-utils'
import type { OwnerDeckModel } from './model'

const SCENE_ICONS: Record<OwnerLivingScene['key'], { Icon: LucideIcon; tone: string }> = {
  welcome: { Icon: DoorOpen, tone: 'bg-[#f0fdfa] text-[#0f766e] ring-[#99f6e4]/80' },
  night: { Icon: Moon, tone: 'bg-[#eef2ff] text-[#4338ca] ring-[#c7d2fe]/80' },
  cinema: { Icon: Film, tone: 'bg-[#f5f3ff] text-[#6d28d9] ring-[#ddd6fe]/80' },
  safety: { Icon: ShieldCheck, tone: 'bg-[#fff7ed] text-[#c2410c] ring-[#fed7aa]/80' },
  away: { Icon: LogOut, tone: 'bg-[#f1f5f9] text-[#334155] ring-[#cbd5e1]/80' },
  climate: { Icon: Thermometer, tone: 'bg-[#f0f9ff] text-[#0369a1] ring-[#bae6fd]/80' },
  hub: { Icon: Cpu, tone: 'bg-[#f8fafc] text-[#334155] ring-[#cbd5e1]/80' },
}

export function OwnerScenesPage({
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
  const scenes = model.livingScenes
  const imageByType: Record<string, string> = {}
  for (const s of model.overviewSheets) {
    for (const [k, v] of Object.entries(s.deviceImageByType)) {
      if (!imageByType[k]) imageByType[k] = v
    }
  }
  const threeCol = scenes.length >= 5

  return (
    <OwnerSlide
      anchorId={OWNER_ANCHORS.scenes}
      model={model}
      chapterLabel="本屋智能生活场景"
      no={no}
      total={total}
      name="本屋真实智能生活场景"
    >
      <OwnerChapterHeader
        no={no}
        title="本屋真实智能生活场景"
        subtitle="基于本屋已布置设备实时组合 · 每条联动均对应实际点位，未配置设备不虚构"
        meta={`${scenes.length} 个实景`}
      />

      <div
        data-slot="owner-scenes-page"
        className="flex min-h-0 flex-1 flex-col gap-[18px] overflow-hidden"
      >
        <div
          className={cn(
            'grid flex-1 content-stretch gap-[18px]',
            threeCol ? 'grid-cols-3' : 'grid-cols-2',
          )}
        >
          {scenes.map((scene, idx) => {
            const { Icon, tone } = SCENE_ICONS[scene.key]
            return (
              <article
                key={scene.id}
                data-slot={`owner-scene-${scene.key}`}
                className="flex min-w-0 flex-col justify-between rounded-[16px] border border-[#e5e7eb] bg-[#fafafa] p-[24px]"
              >
                <div className="space-y-[16px]">
                  <div className="flex items-start justify-between gap-[12px]">
                    <div className="flex items-center gap-[12px]">
                      <span
                        aria-hidden
                        className={cn(
                          'inline-flex size-[40px] shrink-0 items-center justify-center rounded-[11px] ring-1',
                          tone,
                        )}
                      >
                        <Icon className="size-[19px]" strokeWidth={1.75} />
                      </span>
                      <div className="min-w-0">
                        <h3 className="text-[19px] leading-tight font-semibold tracking-[-0.02em] text-[#111318]">
                          {scene.title}
                        </h3>
                        <p className="mt-[3px] text-[11.5px] text-[#64748b]">{scene.subtitle}</p>
                      </div>
                    </div>
                    <span className="doc-numeral text-[22px] leading-none font-light text-[#94a3b8] tabular-nums">
                      {pad(idx + 1)}
                    </span>
                  </div>

                  {/* 触发 → 联动 清晰双段 */}
                  <div className="rounded-[12px] border border-[#e8ebf0] bg-white px-[16px] py-[14px]">
                    <div className="flex items-start gap-[10px]">
                      <span className="shrink-0 pt-[2px] text-[10px] font-semibold tracking-[0.12em] text-[#64748b]">
                        触发
                      </span>
                      <p className="text-[12.5px] leading-[1.45] font-medium text-[#111318]">
                        {scene.trigger}
                      </p>
                    </div>
                    <div className="my-[10px] flex items-center gap-[8px] text-[#cbd5e1]">
                      <span className="h-px flex-1 bg-[#eef0f3]" />
                      <ArrowRight className="size-[13px] text-[#64748b]" aria-hidden />
                      <span className="h-px flex-1 bg-[#eef0f3]" />
                    </div>
                    <div className="flex items-start gap-[10px]">
                      <span className="shrink-0 pt-[2px] text-[10px] font-semibold tracking-[0.12em] text-[#64748b]">
                        联动
                      </span>
                      <p className="text-[12.5px] leading-[1.5] text-[#334155]">{scene.action}</p>
                    </div>
                  </div>
                </div>

                {/* 依赖的本屋实有设备芯片 */}
                <div className="mt-[16px] space-y-[8px] border-t border-[#e8ebf0] pt-[12px]">
                  <div className="flex items-center justify-between text-[10.5px] text-[#64748b]">
                    <span>关联实有设备</span>
                    <span className="truncate">{scene.roomsLabel}</span>
                  </div>
                  <div className="flex flex-wrap gap-[7px]">
                    {scene.devices.map((dev) => (
                      <span
                        key={dev.deviceType}
                        data-scene-device={dev.deviceType}
                        className="inline-flex items-center gap-[6px] rounded-full bg-white px-[9px] py-[4px] text-[11px] text-[#1e293b] ring-1 ring-[#e2e8f0]"
                      >
                        <OwnerProductBadge
                          imageUrl={imageByType[dev.deviceType] ?? null}
                          deviceType={dev.deviceType}
                          alt={dev.label}
                          sizeClass="size-[18px]"
                          markerClass="size-[12px]"
                          showGang={false}
                        />
                        <span>{dev.label}</span>
                        <span className="doc-latin text-[#64748b] tabular-nums">×{dev.count}</span>
                      </span>
                    ))}
                  </div>
                </div>
              </article>
            )
          })}
        </div>

        <p className="text-[11px] text-[#94a3b8]">
          注：上述场景仅调用本方案点位图中实际配置的设备，交付调试时可按家庭作息细化时间与触发条件。
        </p>
      </div>
    </OwnerSlide>
  )
}
