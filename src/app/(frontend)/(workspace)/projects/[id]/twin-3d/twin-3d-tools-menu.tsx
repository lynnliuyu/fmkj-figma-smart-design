'use client'

import { useEffect, useRef } from 'react'
import Link from 'next/link'
import {
  ArrowUpRight,
  Camera,
  ChevronDown,
  List,
  Loader2,
  MoreHorizontal,
  RefreshCw,
  Share2,
} from 'lucide-react'

import { cn } from '@/lib/utils'

export interface Twin3dWorkspaceToolsMenuProps {
  projectId: string
  pointCount: number
  open: boolean
  onOpenChange: (next: boolean) => void
  pointsDrawerOpen: boolean
  onTogglePointsDrawer: () => void
  readOnly: boolean
  iframeReady: boolean
  capturing: boolean
  onCaptureSnapshot: () => void
  generating: boolean
  canRegenerate: boolean
  onRegenerate: () => void
}

/**
 * 工作台 3D 右上角极简「更多」下拉菜单（与官网首页同源无框按钮 + 磨砂浮层）：
 * 收纳点位清单、保存 2K 封面快照、重新生成 3D、去分享，保持全部既有权限与交互零删减。
 */
export function Twin3dWorkspaceToolsMenu({
  projectId,
  pointCount,
  open,
  onOpenChange,
  pointsDrawerOpen,
  onTogglePointsDrawer,
  readOnly,
  iframeReady,
  capturing,
  onCaptureSnapshot,
  generating,
  canRegenerate,
  onRegenerate,
}: Twin3dWorkspaceToolsMenuProps) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const handleOutside = (event: Event) => {
      const path = event.composedPath()
      if (!path.includes(triggerRef.current!) && !path.includes(menuRef.current!)) {
        onOpenChange(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onOpenChange(false)
        triggerRef.current?.focus()
      }
    }
    const frameDoc = triggerRef.current
      ?.closest('.t3d-stage')
      ?.querySelector('iframe')?.contentDocument
    document.addEventListener('pointerdown', handleOutside, true)
    document.addEventListener('focusin', handleOutside, true)
    document.addEventListener('keydown', handleKeyDown)
    frameDoc?.addEventListener('pointerdown', handleOutside, true)
    return () => {
      document.removeEventListener('pointerdown', handleOutside, true)
      document.removeEventListener('focusin', handleOutside, true)
      document.removeEventListener('keydown', handleKeyDown)
      frameDoc?.removeEventListener('pointerdown', handleOutside, true)
    }
  }, [open, onOpenChange])

  return (
    <div className="t3d-picker" data-picker="tools">
      <button
        ref={triggerRef}
        type="button"
        className="t3d-select-btn"
        data-slot="twin3d-tools-menu-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => onOpenChange(!open)}
      >
        <MoreHorizontal aria-hidden className="size-3.5" strokeWidth={1.6} />
        <strong>更多</strong>
        <ChevronDown aria-hidden className="size-3" strokeWidth={1.5} />
      </button>

      {open ? (
        <div
          ref={menuRef}
          role="menu"
          aria-label="工作台 3D 工具"
          data-slot="twin3d-tools-menu"
          className="t3d-popover t3d-tools-popover"
        >
          <button
            type="button"
            role="menuitem"
            data-slot="twin3d-points-drawer-toggle"
            data-active={pointsDrawerOpen ? 'true' : 'false'}
            aria-pressed={pointsDrawerOpen}
            onClick={() => {
              onOpenChange(false)
              onTogglePointsDrawer()
            }}
            className="t3d-tools-item"
          >
            <span className="t3d-tools-item-main">
              <List aria-hidden className="size-3.5" strokeWidth={1.6} />
              <span>点位清单({pointCount})</span>
            </span>
            <span className="t3d-tools-meta">{pointsDrawerOpen ? '已打开' : ''}</span>
          </button>

          <button
            type="button"
            role="menuitem"
            data-slot="twin3d-capture-snapshot"
            disabled={readOnly || !iframeReady || capturing}
            onClick={() => {
              onOpenChange(false)
              onCaptureSnapshot()
            }}
            className="t3d-tools-item"
          >
            <span className="t3d-tools-item-main">
              {capturing ? (
                <Loader2 aria-hidden className="size-3.5 animate-spin" />
              ) : (
                <Camera aria-hidden className="size-3.5" strokeWidth={1.6} />
              )}
              <span>{capturing ? '正在保存快照…' : '保存封面快照'}</span>
            </span>
            <span className="t3d-tools-meta">2K</span>
          </button>

          {!readOnly ? (
            <button
              type="button"
              role="menuitem"
              data-slot="twin3d-regenerate-button"
              disabled={generating || !canRegenerate}
              onClick={() => {
                onOpenChange(false)
                onRegenerate()
              }}
              className="t3d-tools-item"
            >
              <span className="t3d-tools-item-main">
                <RefreshCw
                  aria-hidden
                  className={cn('size-3.5', generating && 'animate-spin')}
                  strokeWidth={1.6}
                />
                <span>重新生成 3D</span>
              </span>
            </button>
          ) : null}

          <div role="separator" className="t3d-tools-divider" />

          <Link
            role="menuitem"
            href={`/projects/${projectId}/share`}
            data-slot="twin3d-share-link"
            onClick={() => onOpenChange(false)}
            className="t3d-tools-item"
          >
            <span className="t3d-tools-item-main">
              <Share2 aria-hidden className="size-3.5" strokeWidth={1.6} />
              <span>去分享</span>
            </span>
            <ArrowUpRight aria-hidden className="size-3.5 opacity-60" strokeWidth={1.5} />
          </Link>
        </div>
      ) : null}
    </div>
  )
}
