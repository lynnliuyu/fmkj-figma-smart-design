'use client'

import { useEffect, useState } from 'react'
import { Box, Sparkles, X } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { IconButton } from '@astryxdesign/core/IconButton'

export const twin3dNudgeDismissKey = (projectId: string) =>
  `fmkj:point-map:twin3d-nudge-dismissed:${projectId}`

function readDismissed(projectId: string): boolean {
  try {
    return (
      typeof sessionStorage !== 'undefined' &&
      sessionStorage.getItem(twin3dNudgeDismissKey(projectId)) === '1'
    )
  } catch {
    return false
  }
}

function writeDismissed(projectId: string): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(twin3dNudgeDismissKey(projectId), '1')
    }
  } catch {
    // 忽略无痕模式或存储受限环境
  }
}

/**
 * 2D 点位图「布完点位 → 顺手升 3D」克制底部浮条：
 * - 仅在已有真实户型底图、有效点位 >= 1、未生成 3D 且启用 twin-3d 时呈现；
 * - 定位画布底中，不与顶部规范复刻/草稿/工具提示冲突；关闭后按项目写入 sessionStorage 不再重复打扰。
 */
export function PointMapTwin3dNudgeBanner({
  projectId,
  pointCount,
  visible,
  disabled = false,
  onLaunchTwin3d,
}: {
  projectId: string
  pointCount: number
  visible: boolean
  disabled?: boolean
  onLaunchTwin3d: () => void
}) {
  const [state, setState] = useState<{
    projectId: string
    hydrated: boolean
    dismissed: boolean
  }>({
    projectId,
    hydrated: false,
    dismissed: false,
  })

  useEffect(() => {
    setState({
      projectId,
      hydrated: true,
      dismissed: readDismissed(projectId),
    })
  }, [projectId])

  if (
    !visible ||
    !state.hydrated ||
    state.projectId !== projectId ||
    state.dismissed ||
    pointCount < 1
  ) {
    return null
  }

  return (
    <div
      role="status"
      aria-live="polite"
      data-slot="point-map-twin3d-nudge"
      className="liquid-glass absolute bottom-4 left-1/2 z-10 flex w-max max-w-[min(46rem,calc(100%-1.5rem))] -translate-x-1/2 flex-wrap items-center gap-2.5 rounded-2xl border border-border/80 px-4 py-2 text-xs shadow-lg"
    >
      <Box aria-hidden="true" className="size-3.5 shrink-0 text-primary" />
      <span className="text-foreground">
        已布好 <strong className="font-semibold tabular-nums">{pointCount}</strong>{' '}
        个点位，一键升级可交互 3D 智控空间，支持录 10 秒视频发业主
      </span>
      <div className="flex shrink-0 items-center gap-1">
        <Button
          data-slot="point-map-twin3d-nudge-cta"
          variant="primary"
          size="sm"
          isDisabled={disabled}
          onClick={onLaunchTwin3d}
          icon={<Sparkles />}
          label="立即生成 3D"
        />
        <IconButton
          data-slot="point-map-twin3d-nudge-close"
          variant="ghost"
          size="sm"
          className="text-muted-foreground hover:text-foreground"
          aria-label="关闭提示"
          tooltip="本次不再提示"
          label="关闭提示"
          icon={<X />}
          onClick={() => {
            writeDismissed(projectId)
            setState({ projectId, hydrated: true, dismissed: true })
          }}
        />
      </div>
    </div>
  )
}
