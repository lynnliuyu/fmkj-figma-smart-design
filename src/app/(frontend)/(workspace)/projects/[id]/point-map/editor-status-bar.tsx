'use client'

import { memo } from 'react'
import { Keyboard } from 'lucide-react'

import { Kbd } from '@astryxdesign/core/Kbd'
import { Popover } from '@astryxdesign/core/Popover'
import { resolveArchScaleSummary, type ScaleSource } from '@/board/core/scale'
import { POINT_SCOPES, type PointScope } from '@/lib/point-scopes'
import { formatReadableSheetName } from '@/lib/point-scene'
import { SHEET } from '@/lib/sheet-spec'
import { cn } from '@/lib/utils'

type ShortcutItem = {
  id: string
  label: string
  keys: string
  extraKey?: string
  editOnly?: boolean
  priorityClass?: string
}

const COMPACT_KBD_CLASS =
  'inline-flex items-center gap-0.5 [&>kbd]:inline-flex [&>kbd]:h-4 [&>kbd]:min-w-4 [&>kbd]:items-center [&>kbd]:justify-center [&>kbd]:rounded [&>kbd]:border [&>kbd]:border-border [&>kbd]:bg-muted [&>kbd]:px-1 [&>kbd]:font-mono [&>kbd]:text-[10px] [&>kbd]:leading-none [&>kbd]:font-medium [&>kbd]:text-fg-secondary'

/** 底部常驻高频快捷键提示（按优先级随屏幕宽度渐进显示，始终不折行） */
export const QUICK_SHORTCUTS: readonly ShortcutItem[] = [
  { id: 'select', label: '选择', keys: 'V' },
  { id: 'pan', label: '平移', keys: 'H', extraKey: '空格' },
  { id: 'area', label: '区域', keys: 'A', editOnly: true, priorityClass: 'hidden sm:inline-flex' },
  { id: 'calib', label: '标定', keys: 'C', editOnly: true, priorityClass: 'hidden md:inline-flex' },
  {
    id: 'rotate',
    label: '旋转',
    keys: 'R',
    editOnly: true,
    priorityClass: 'hidden lg:inline-flex',
  },
  { id: 'grid', label: '网格', keys: 'G', priorityClass: 'hidden lg:inline-flex' },
  {
    id: 'undo',
    label: '撤销',
    keys: 'mod+z',
    editOnly: true,
    priorityClass: 'hidden xl:inline-flex',
  },
  {
    id: 'save',
    label: '保存',
    keys: 'mod+s',
    editOnly: true,
    priorityClass: 'hidden md:inline-flex',
  },
]

type ShortcutGroup = {
  title: string
  items: { label: string; keys: string; extraKey?: string; editOnly?: boolean }[]
}

/** 「全部快捷键」速查面板条目（严格对应画布实际监听的快捷键） */
export const ALL_SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  {
    title: '画布工具与视图',
    items: [
      { label: '选择与移动', keys: 'V' },
      { label: '平移画布', keys: 'H', extraKey: '按住空格' },
      { label: '绘制房间区域', keys: 'A', editOnly: true },
      { label: '标定图纸比例', keys: 'C', editOnly: true },
      { label: '显示 / 隐藏网格', keys: 'G' },
      { label: '显示 / 隐藏标尺', keys: 'shift+r' },
      { label: '放大 / 缩小', keys: 'mod+plus', extraKey: 'mod+-' },
      { label: '适配当前图纸', keys: 'mod+0' },
      { label: '取消放置 / 取消选中', keys: 'esc' },
    ],
  },
  {
    title: '编辑、复制与微调',
    items: [
      { label: '撤销', keys: 'mod+z', editOnly: true },
      { label: '重做', keys: 'mod+shift+z', extraKey: 'mod+y', editOnly: true },
      { label: '保存点位图', keys: 'mod+s', editOnly: true },
      { label: '全选当前可见点位', keys: 'mod+a', editOnly: true },
      { label: '复制 / 粘贴到鼠标处', keys: 'mod+c', extraKey: 'mod+v', editOnly: true },
      { label: '原位复制副本', keys: 'mod+d', editOnly: true },
      { label: '旋转选中点位 90°', keys: 'R', editOnly: true },
      { label: '微调移动 1px / 10px', keys: '方向键', extraKey: 'shift+方向键', editOnly: true },
      { label: '删除选中对象', keys: 'backspace', editOnly: true },
    ],
  },
]

function KeyHint({ keys, extraKey }: { keys: string; extraKey?: string }) {
  return (
    <span className="inline-flex items-center gap-1">
      <Kbd keys={keys} className={COMPACT_KBD_CLASS} />
      {extraKey ? (
        <>
          <span className="text-[10px] text-muted-foreground">/</span>
          {extraKey.includes('+') || extraKey.length === 1 || extraKey.startsWith('mod') ? (
            <Kbd keys={extraKey} className={COMPACT_KBD_CLASS} />
          ) : (
            <kbd className="inline-flex h-4 items-center justify-center rounded border border-border bg-muted px-1 font-mono text-[10px] leading-none font-medium text-fg-secondary">
              {extraKey}
            </kbd>
          )}
        </>
      ) : null}
    </span>
  )
}

/**
 * 点位图编辑器底部状态与快捷键收口栏（h-8）：
 * - 左侧：当前楼层、显示范围与点位数、比例标定状态；
 * - 右侧：高频快捷键位 `<kbd>` 提示（窄屏渐进隐藏不折行）+ 「全部快捷键」弹出速查。
 */
export const PointMapStatusBar = memo(function PointMapStatusBar({
  sheetName,
  sheetIndex,
  totalSheets,
  scope,
  scopedPointCount,
  totalPointCount,
  calibrated,
  mmPerUnit = null,
  scaleSource = null,
  sheetW,
  sheetH,
  readOnly,
  onCalibrateClick,
}: {
  sheetName: string | null
  sheetIndex: number
  totalSheets: number
  scope: PointScope
  scopedPointCount: number
  totalPointCount: number
  calibrated: boolean
  mmPerUnit?: number | null
  scaleSource?: ScaleSource | null
  sheetW?: number
  sheetH?: number
  readOnly: boolean
  onCalibrateClick?: () => void
}) {
  const scopeLabel = POINT_SCOPES.find((s) => s.value === scope)?.label ?? '全部'
  const scaleSummary =
    typeof mmPerUnit === 'number' && Number.isFinite(mmPerUnit) && mmPerUnit > 0
      ? resolveArchScaleSummary({
          sheetW: sheetW ?? SHEET.width,
          sheetH: sheetH ?? SHEET.height,
          mmPerUnit,
          scaleSource,
        })
      : null
  const readableSheetName = sheetName
    ? formatReadableSheetName(sheetName, Math.max(0, sheetIndex))
    : null
  const floorLabel = readableSheetName
    ? sheetIndex >= 0
      ? `${sheetIndex + 1}F · ${readableSheetName}`
      : readableSheetName
    : totalSheets > 1
      ? `全部楼层 · ${totalSheets} 张`
      : '未上传户型图'

  const quickItems = QUICK_SHORTCUTS.filter((s) => !s.editOnly || !readOnly)

  return (
    <footer
      data-slot="point-map-statusbar"
      className="liquid-glass flex h-8 shrink-0 flex-nowrap items-center justify-between gap-3 border-t border-glass-border px-3 text-[11px] text-muted-foreground select-none"
    >
      {/* 左侧画布状态 */}
      <div className="flex min-w-0 items-center gap-2 overflow-hidden whitespace-nowrap">
        <span className="max-w-36 truncate font-medium text-foreground/85" title={floorLabel}>
          {floorLabel}
        </span>
        <span aria-hidden className="h-3 w-px shrink-0 bg-border" />
        <span className="shrink-0 tabular-nums">
          {scopeLabel}
          {' · '}
          {scope === 'all'
            ? `${scopedPointCount} 点位`
            : `${scopedPointCount}/${totalPointCount} 点位`}
        </span>
        {totalSheets > 0 && sheetName ? (
          <>
            <span aria-hidden className="hidden h-3 w-px shrink-0 bg-border sm:inline-block" />
            {scaleSummary ? (
              !readOnly && onCalibrateClick ? (
                <button
                  type="button"
                  data-slot="statusbar-scale"
                  onClick={onCalibrateClick}
                  title={
                    scaleSummary.source === 'auto'
                      ? '当前比例由 AI 自动估算，点击按已知墙段拉线精校准（C）'
                      : '已手动标定，点击可重新拉线校准（C）'
                  }
                  className={cn(
                    'hidden shrink-0 tabular-nums font-medium transition-colors hover:underline sm:inline-block',
                    scaleSummary.source === 'auto'
                      ? 'text-[#8A4D00] dark:text-[#FFB340]'
                      : 'text-[#16652B] dark:text-[#4CD964]',
                  )}
                >
                  {scaleSummary.statusText}
                </button>
              ) : (
                <span
                  data-slot="statusbar-scale"
                  className={cn(
                    'hidden shrink-0 tabular-nums font-medium sm:inline-block',
                    scaleSummary.source === 'auto'
                      ? 'text-[#8A4D00] dark:text-[#FFB340]'
                      : 'text-[#16652B] dark:text-[#4CD964]',
                  )}
                >
                  {scaleSummary.statusText}
                </span>
              )
            ) : calibrated ? (
              <span className="hidden shrink-0 font-medium text-[#16652B] sm:inline-block dark:text-[#4CD964]">
                比例已标定
              </span>
            ) : !readOnly && onCalibrateClick ? (
              <button
                type="button"
                data-slot="statusbar-scale"
                onClick={onCalibrateClick}
                className="hidden shrink-0 font-medium text-[#8A4D00] transition-colors hover:underline sm:inline-block dark:text-[#FFB340]"
              >
                未标定比例
              </button>
            ) : (
              <span
                data-slot="statusbar-scale"
                className="hidden shrink-0 text-muted-foreground sm:inline-block"
              >
                未标定比例
              </span>
            )}
          </>
        ) : null}
      </div>

      {/* 右侧高频快捷键提示 + 全部快捷键速查 */}
      <div className="flex shrink-0 items-center gap-2.5 whitespace-nowrap">
        <div
          aria-label="常用快捷键"
          className="flex items-center gap-2.5 overflow-hidden whitespace-nowrap"
        >
          {quickItems.map((item) => (
            <span
              key={item.id}
              className={cn(
                'inline-flex shrink-0 items-center gap-1 whitespace-nowrap',
                item.priorityClass,
              )}
            >
              <KeyHint keys={item.keys} extraKey={item.extraKey} />
              <span>{item.label}</span>
            </span>
          ))}
        </div>
        <span aria-hidden className="h-3 w-px shrink-0 bg-border" />
        <Popover
          label="全部快捷键速查"
          placement="above"
          alignment="end"
          width={360}
          padding={0}
          hasLightDismiss
          hasEscapeDismiss
          content={
            <div
              data-slot="point-map-shortcuts-popover"
              className="max-h-[min(36rem,calc(100svh-5rem))] space-y-2.5 overflow-y-auto p-3 text-xs"
              onPointerDown={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between border-b border-border pb-1.5">
                <span className="font-semibold text-foreground">画布快捷键速查</span>
                <span className="text-[11px] text-muted-foreground">按 Esc 关闭</span>
              </div>
              {ALL_SHORTCUT_GROUPS.map((group) => {
                const items = group.items.filter((i) => !i.editOnly || !readOnly)
                if (!items.length) return null
                return (
                  <section key={group.title} className="space-y-1">
                    <h3 className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                      {group.title}
                    </h3>
                    <ul className="space-y-0.5">
                      {items.map((item) => (
                        <li
                          key={item.label}
                          className="flex items-center justify-between gap-3 py-[2px]"
                        >
                          <span className="text-foreground/90">{item.label}</span>
                          <KeyHint keys={item.keys} extraKey={item.extraKey} />
                        </li>
                      ))}
                    </ul>
                  </section>
                )
              })}
            </div>
          }
        >
          <button
            type="button"
            className="inline-flex h-6 shrink-0 items-center gap-1 rounded px-1.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground"
            aria-label="全部快捷键"
          >
            <Keyboard className="size-3.5" />
            <span>全部快捷键</span>
          </button>
        </Popover>
      </div>
    </footer>
  )
})
