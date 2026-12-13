'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Box, Layers } from 'lucide-react'

import { Tab, TabList } from '@astryxdesign/core/TabList'
import type { EeveeProjectTwinPayload } from '@/lib/twin3d-payload'

import { Twin3dIframeHost } from './Twin3dIframeHost'

const PLACEHOLDER_CLASS =
  'grid place-items-center rounded-xl border border-border bg-muted/20 p-6 text-center text-sm text-muted-foreground'

/** 业主分享页与公开橱窗页共用的 2D / 3D 视图切换容器（仅当 Projects.twin3d 非空时挂载）。 */
export function ShareTwin3dTabs({
  shareToken,
  shareTitle,
  planeSlot,
  iframeClassName,
  readonly = false,
}: {
  shareToken: string
  shareTitle: string
  planeSlot: ReactNode
  iframeClassName?: string
  /** 显式兼容 readonly=1 模式；缺省以 perm=sandbox 纯前端 WebGL 沙盒体验模式运行（零写库/零实机指令）。 */
  readonly?: boolean
}) {
  const [tab, setTab] = useState<'2d' | '3d'>('2d')
  const [payload, setPayload] = useState<EeveeProjectTwinPayload | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const loadedTokenRef = useRef<string | null>(null)

  useEffect(() => {
    if (tab !== '3d' || loadedTokenRef.current === shareToken) return
    const ctrl = new AbortController()
    setLoading(true)
    setError(null)
    fetch(`/api/share/${encodeURIComponent(shareToken)}/twin-3d/data`, {
      cache: 'no-store',
      signal: ctrl.signal,
    })
      .then(async (res) => {
        const json = (await res.json().catch(() => null)) as {
          ok?: boolean
          error?: string
          project?: EeveeProjectTwinPayload
        } | null
        if (!res.ok || !json?.ok || !json.project) {
          throw new Error(json?.error || '3D 空间模型加载失败')
        }
        return json.project
      })
      .then((proj) => {
        if (ctrl.signal.aborted) return
        loadedTokenRef.current = shareToken
        setPayload(proj)
      })
      .catch((err: unknown) => {
        if (!ctrl.signal.aborted)
          setError(err instanceof Error ? err.message : '3D 空间模型加载失败')
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false)
      })
    return () => ctrl.abort()
  }, [tab, shareToken])

  return (
    <div data-slot="share-twin3d-tabs" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <TabList
          role="tablist"
          value={tab}
          onChange={(v: string) => setTab(v === '3d' ? '3d' : '2d')}
          size="sm"
          aria-label="方案视图模式"
        >
          <Tab
            value="2d"
            label="2D 点位图"
            icon={<Layers className="size-3.5" />}
            panelId="share-plan-panel"
          />
          <Tab
            value="3d"
            label="3D 空间漫游"
            icon={<Box className="size-3.5" />}
            panelId="share-twin3d-panel"
          />
        </TabList>
      </div>

      {tab === '2d' ? (
        <div id="share-plan-panel">{planeSlot}</div>
      ) : (
        <div id="share-twin3d-panel" className="space-y-2">
          {error ? (
            <div className={`${PLACEHOLDER_CLASS} h-[480px]`}>{error}</div>
          ) : loading || !payload ? (
            <div className={`${PLACEHOLDER_CLASS} h-[560px] lg:h-[640px]`}>
              {readonly ? '正在载入只读 3D 空间漫游…' : '正在载入 3D 空间沙盒漫游…'}
            </div>
          ) : (
            <Twin3dIframeHost
              mode="share"
              automation
              readonly={readonly}
              sharePermission={readonly ? 'view' : 'sandbox'}
              shareTitle={shareTitle}
              payload={payload}
              iframeClassName={iframeClassName}
            />
          )}
        </div>
      )}
    </div>
  )
}
