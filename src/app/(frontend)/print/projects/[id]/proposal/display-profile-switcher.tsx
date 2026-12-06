'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ChevronDown, Layers } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { Popover } from '@astryxdesign/core/Popover'
import { SelectableCard } from '@astryxdesign/core/SelectableCard'
import { useToast } from '@astryxdesign/core/Toast'
import { setDisplayProfile } from '@/app/(frontend)/(workspace)/projects/[id]/point-map/display-profile-action'
import {
  DISPLAY_PROFILES,
  resolveDisplayProfile,
  type DisplayProfileId,
} from '@/lib/display-profile'

/**
 * 方案演示页顶栏的「显示方案」切换器：
 * 在真正生效的方案模板页面按项目切换 施工图 / 业主展示 / 技术交底 / 汇报演示，
 * 持久化到 Project.displayProfile 并刷新页面立即重绘点位图。
 */
export function ProposalDisplayProfileSwitcher({
  projectId,
  initial,
}: {
  projectId: string
  initial: unknown
}) {
  const router = useRouter()
  const showToast = useToast()
  const [open, setOpen] = useState(false)
  const [current, setCurrent] = useState<DisplayProfileId>(resolveDisplayProfile(initial).id)
  const [pending, startSave] = useTransition()
  const active = resolveDisplayProfile(current)

  function pick(id: DisplayProfileId) {
    if (id === current || pending) return
    const prev = current
    setCurrent(id)
    startSave(async () => {
      const res = await setDisplayProfile(projectId, id)
      if (!res.ok) {
        setCurrent(prev)
        showToast({ body: res.error, type: 'error' })
        return
      }
      const next = resolveDisplayProfile(id)
      setOpen(false)
      showToast({
        body: `显示方案已切换为「${next.label}」（${next.description}）`,
      })
      router.refresh()
    })
  }

  return (
    <Popover
      isOpen={open}
      onOpenChange={setOpen}
      label="点位图显示方案"
      placement="below"
      alignment="end"
      width={312}
      hasLightDismiss
      hasEscapeDismiss
      content={
        <div className="space-y-2.5 text-xs" data-slot="proposal-display-profile-popover">
          <div className="flex items-center justify-between">
            <span className="font-medium text-foreground">点位图显示方案</span>
            <span className="text-[11px] text-muted-foreground">随项目保存</span>
          </div>
          <div role="radiogroup" aria-label="点位图显示方案" className="flex flex-col gap-1.5">
            {DISPLAY_PROFILES.map((p) => (
              <SelectableCard
                key={p.id}
                label={`${p.label}：${p.description}`}
                isSelected={p.id === current}
                onChange={() => pick(p.id)}
                padding={2}
                width="100%"
              >
                <span className="min-w-0">
                  <span className="block text-xs font-medium text-foreground">{p.label}</span>
                  <span className="block text-[11px] leading-relaxed text-muted-foreground">
                    {p.description}
                  </span>
                </span>
              </SelectableCard>
            ))}
          </div>
        </div>
      }
    >
      <Button
        variant="secondary"
        size="sm"
        className="h-8 shrink-0 gap-1.5 px-2.5 text-xs"
        isLoading={pending}
        label={`显示：${active.label}`}
        aria-label={`点位图显示方案：${active.label}，点击切换`}
        icon={<Layers className="size-3.5" />}
        endContent={<ChevronDown />}
      />
    </Popover>
  )
}
