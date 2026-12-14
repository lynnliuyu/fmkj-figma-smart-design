'use client'

import { useRouter } from 'next/navigation'
import { LayoutTemplate } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { useToast } from '@astryxdesign/core/Toast'
import type { PickerTemplate } from '@/plugins/proposal/picker-data'
import { Swatches, TemplatePicker } from '@/plugins/proposal/template-picker'

import { setDeliverables } from './actions'

/** 归档 → 交付资料包里的「方案模板」：带缩略图挑选，设为本项目的交付方案模板 */
export function ArchiveTemplatePicker({
  projectId,
  templates,
  thumbs,
  value,
  previewLinks,
  editable,
  compact = false,
}: {
  projectId: string
  templates: PickerTemplate[]
  thumbs: Record<string, React.ReactNode>
  value: string | null
  previewLinks: Record<string, string>
  editable: boolean
  /** 置于首屏方案画册顶栏时渲染轻量「更多风格」按钮 */
  compact?: boolean
}) {
  const router = useRouter()
  const showToast = useToast()
  const current = templates.find((t) => t.value === value)

  async function select(v: string) {
    const t = templates.find((x) => x.value === v)
    const res = await setDeliverables(projectId, { proposalTemplate: v })
    if (!res.ok) {
      showToast({ body: res.error, type: 'error' })
      return
    }
    showToast({ body: `交付方案已换成「${t?.label ?? v}」` })
    router.refresh()
  }

  return (
    <TemplatePicker
      templates={templates}
      thumbs={thumbs}
      value={value}
      previewHref={previewLinks}
      kinds={['owner']}
      selectLabel="设为交付方案"
      pageNote="按示例别墅项目计算（预览样张使用本项目的数据）"
      disabled={!editable}
      onSelect={editable ? select : undefined}
      trigger={
        compact ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
            icon={<LayoutTemplate className="size-3.5" />}
            label="更多风格"
          />
        ) : (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="ml-7 h-8 gap-2 text-xs sm:ml-0"
            label={`交付方案模板：${current?.label ?? '未选择'}，点击${editable ? '更换' : '查看'}`}
            // ⚠️ 色板不能放 Button 的 `icon` 插槽：该插槽是固定 16×16 且 overflow 可见，
            // 48px 宽的四个色块会从插槽里溢出来压住后面的文字（2026-11-14 实测截图）。
            // 放进 children 里由 flex 正常排版。
            icon={current ? undefined : <LayoutTemplate className="size-3.5" />}
          >
            <span className="flex min-w-0 items-center gap-2">
              {current ? <Swatches colors={current.swatches} /> : null}
              <span className="max-w-28 truncate">{current?.label ?? '选择模板'}</span>
              <span className="text-muted-foreground">{editable ? '更换' : '查看'}</span>
            </span>
          </Button>
        )
      }
    />
  )
}
