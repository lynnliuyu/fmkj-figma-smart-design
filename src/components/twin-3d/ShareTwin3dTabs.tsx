'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Box, Layers } from 'lucide-react'

import { Tab, TabList } from '@astryxdesign/core/TabList'
import type { EeveeProjectTwinPayload, ShareTwin3dFloorSummary } from '@/lib/twin3d-payload'

import { Twin3dFloorSwitcher } from './Twin3dFloorSwitcher'
import { Twin3dIframeHost } from './Twin3dIframeHost'

const EMPTY_SHARE_FLOORS: ShareTwin3dFloorSummary[] = []

const PLACEHOLDER_CLASS =
  'grid place-items-center rounded-xl border border-border bg-muted/20 p-6 text-center text-sm text-muted-foreground'

/** 业主分享页与公开橱窗页共用的 2D / 3D 视图切换容器（仅当 Projects.twin3d 非空时挂载，多楼层时显示楼层切换器）。 */
export function ShareTwin3dTabs({
  shareToken,
  shareTitle,
  planeSlot,
  iframeClassName,
  readonly = false,
  floors = EMPTY_SHARE_FLOORS,
}: {
  shareToken: string
  shareTitle: string
  planeSlot: ReactNode
  iframeClassName?: string
  /** 显式兼容 readonly=1 模式；缺省以 perm=sandbox 纯前端 WebGL 沙盒体验模式运行（零写库/零实机指令）。 */
  readonly?: boolean
  /** 多楼层别墅已生成 3D 的楼层列表（单层 `<= 1` 时保持界面零冗余）。 */
  floors?: ShareTwin3dFloorSummary[]
}) {
  const [tab, setTab] = useState<'2d' | '3d'>('2d')
  const [floorList, setFloorList] = useState<ShareTwin3dFloorSummary[]>(floors)
  const [activeSheetId, setActiveSheetId] = useState<string | null>(floors[0]?.sheetId ?? null)
  const [payload, setPayload] = useState<EeveeProjectTwinPayload | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const cacheRef = useRef<Map<string, EeveeProjectTwinPayload>>(new Map())

  useEffect(() => {
    setFloorList(floors)
    setActiveSheetId((prev) =>
      prev && floors.some((f) => f.sheetId === prev) ? prev : (floors[0]?.sheetId ?? null),
    )
  }, [floors])

  useEffect(() => {
    if (tab !== '3d') return
    const cacheKey = `${shareToken}:${activeSheetId ?? '__default__'}`
    const cached = cacheRef.current.get(cacheKey)
    if (cached) {
      setError(null)
      setPayload(cached)
      return
    }
    const ctrl = new AbortController()
    setLoading(true)
    setError(null)
    const query = activeSheetId ? `?sheetId=${encodeURIComponent(activeSheetId)}` : ''
    fetch(`/api/share/${encodeURIComponent(shareToken)}/twin-3d/data${query}`, {
      cache: 'no-store',
      signal: ctrl.signal,
    })
      .then(async (res) => {
        const json = (await res.json().catch(() => null)) as {
          ok?: boolean
          error?: string
          activeSheetId?: string | null
          floors?: ShareTwin3dFloorSummary[]
          project?: EeveeProjectTwinPayload
        } | null
        if (!res.ok || !json?.ok || !json.project) {
          throw new Error(json?.error || '3D 空间模型加载失败')
        }
        return json
      })
      .then((json) => {
        if (ctrl.signal.aborted || !json.project) return
        const resolvedSheetId = json.activeSheetId ?? json.project.sheet?.id ?? activeSheetId
        cacheRef.current.set(cacheKey, json.project)
        if (resolvedSheetId) {
          cacheRef.current.set(`${shareToken}:${resolvedSheetId}`, json.project)
          if (!activeSheetId) setActiveSheetId(resolvedSheetId)
        }
        if (Array.isArray(json.floors) && json.floors.length > 0) {
          setFloorList(json.floors)
        }
        setPayload(json.project)
      })
      .catch((err: unknown) => {
        if (!ctrl.signal.aborted)
          setError(err instanceof Error ? err.message : '3D 空间模型加载失败')
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false)
      })
    return () => ctrl.abort()
  }, [tab, shareToken, activeSheetId])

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

        {tab === '3d' ? (
          <Twin3dFloorSwitcher
            floors={floorList}
            activeSheetId={activeSheetId}
            variant="inline"
            loading={loading}
            onSelect={(sid) => setActiveSheetId(sid)}
          />
        ) : null}
      </div>

      {tab === '2d' ? (
        <div id="share-plan-panel">{planeSlot}</div>
      ) : (
        <div id="share-twin3d-panel" className="space-y-2">
          {error ? (
            <div className={`${PLACEHOLDER_CLASS} h-[480px]`}>{error}</div>
          ) : !payload ? (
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
