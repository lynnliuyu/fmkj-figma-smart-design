/**
 * P04/P05 · 看不见但最值钱的 4 项「硬核安全与避坑设计」（Issue #890）：
 * - 用「常见踩坑做法 vs 本方案设计 → 给你的好处」四宫格直接打消业主四大顾虑；
 * - 全部依据本屋实有设备动态生成，零假功能承诺。
 */
import { ArrowRight, ShieldCheck, Users, Wifi, Wrench, type LucideIcon } from 'lucide-react'

import { cn } from '@/lib/utils'

import { OwnerChapterHeader, OwnerSlide } from './chrome'
import { OWNER_ANCHORS } from './label-utils'
import type { OwnerDeckModel } from './model'
import type { OwnerDesignPrinciple } from './story-model'

const PRINCIPLE_META: Record<OwnerDesignPrinciple['key'], { Icon: LucideIcon; tone: string }> = {
  stability: { Icon: Wifi, tone: 'bg-[#f1f5f9] text-[#0f172a] ring-[#cbd5e1]/80' },
  usability: { Icon: Users, tone: 'bg-[#eef2ff] text-[#4338ca] ring-[#c7d2fe]/80' },
  'safety-privacy': { Icon: ShieldCheck, tone: 'bg-[#f0fdfa] text-[#0f766e] ring-[#99f6e4]/80' },
  maintenance: { Icon: Wrench, tone: 'bg-[#fffbeb] text-[#b45309] ring-[#fde68a]/80' },
}

export function OwnerDesignPrinciplesPage({
  model,
  no,
  total,
}: {
  model: OwnerDeckModel
  no: number
  total: number
}) {
  return (
    <OwnerSlide
      anchorId={OWNER_ANCHORS.principles}
      model={model}
      chapterLabel="安全与避坑设计"
      no={no}
      total={total}
      name="看不见但最值钱的 4 项设计"
    >
      <OwnerChapterHeader
        no={no}
        title="看不见但最值钱的 4 项设计"
        subtitle="真正住得舒服的智能家，功课都在入住之前做好——先避开四大高频翻车坑"
        meta="4 项底层保障"
      />

      <div
        data-slot="owner-principles-page"
        className="grid min-h-0 flex-1 grid-cols-2 grid-rows-2 gap-[20px] overflow-hidden"
      >
        {model.designPrinciples.map((p) => {
          const { Icon, tone } = PRINCIPLE_META[p.key]
          return (
            <article
              key={p.key}
              data-principle={p.key}
              className="flex min-w-0 flex-col justify-between rounded-[18px] border border-[#e5e7eb] bg-[#fafafa] p-[26px]"
            >
              <div className="space-y-[18px]">
                {/* 头部 */}
                <div className="flex items-start justify-between gap-[12px]">
                  <div className="flex items-center gap-[12px]">
                    <span
                      aria-hidden
                      className={cn(
                        'inline-flex size-[40px] shrink-0 items-center justify-center rounded-[12px] ring-1',
                        tone,
                      )}
                    >
                      <Icon className="size-[19px]" strokeWidth={1.8} />
                    </span>
                    <div>
                      <p className="doc-latin text-[10.5px] font-semibold tracking-[0.16em] text-[#94a3b8] tabular-nums">
                        PRINCIPLE {p.indexLabel}
                      </p>
                      <h3 className="mt-[2px] text-[21px] leading-tight font-semibold tracking-[-0.02em] text-[#111318]">
                        {p.title}
                      </h3>
                    </div>
                  </div>
                  <span className="rounded-full bg-white px-[10px] py-[4px] text-[10.5px] font-medium text-[#475569] ring-1 ring-[#e2e8f0]">
                    {p.basisLabel}
                  </span>
                </div>

                {/* 常见踩坑 vs 本方案设计 */}
                <div className="grid grid-cols-[1fr_auto_1fr] items-stretch gap-[12px]">
                  <div className="rounded-[12px] border border-[#eceef2] bg-white px-[14px] py-[12px]">
                    <p className="text-[10.5px] font-semibold tracking-[0.06em] text-[#94a3b8]">
                      常见踩坑做法
                    </p>
                    <p className="mt-[6px] text-[12px] leading-[1.6] text-[#64748b]">{p.pitfall}</p>
                  </div>
                  <div className="flex items-center justify-center text-[#94a3b8]" aria-hidden>
                    <ArrowRight className="size-[15px]" />
                  </div>
                  <div className="rounded-[12px] border border-[#cbd5e1] bg-white px-[14px] py-[12px]">
                    <p className="text-[10.5px] font-semibold tracking-[0.06em] text-[#0f172a]">
                      本方案设计
                    </p>
                    <p className="mt-[6px] text-[12px] leading-[1.6] font-medium text-[#111318]">
                      {p.solution}
                    </p>
                  </div>
                </div>
              </div>

              {/* 给你的好处 */}
              <div className="mt-[16px] flex items-center gap-[10px] border-t border-[#e8ebf0] pt-[14px]">
                <span className="shrink-0 rounded-full bg-[#0f172a] px-[9px] py-[3px] text-[10px] font-medium text-white">
                  给你的好处
                </span>
                <p className="text-[12.5px] leading-[1.5] font-medium text-[#1e293b]">
                  {p.benefit}
                </p>
              </div>
            </article>
          )
        })}
      </div>
    </OwnerSlide>
  )
}
