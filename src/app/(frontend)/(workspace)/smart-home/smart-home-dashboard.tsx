'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import {
  Box,
  Link2,
  ListFilter,
  Loader2,
  Maximize2,
  Minimize2,
  PlugZap,
  RefreshCw,
  Rocket,
} from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { IconButton } from '@astryxdesign/core/IconButton'
import {
  Twin3dFramelessStage,
  useTwin3dFramelessState,
} from '@/components/twin-3d/Twin3dFramelessChrome'
import {
  Twin3dIframeViewport,
  type Twin3dIframeHandle,
} from '@/components/twin-3d/Twin3dIframeViewport'
import {
  detectDesktopHa,
  readHaStates,
  readHaStatus,
  type DesktopHaBridge,
  type HaEntityState,
} from '@/lib/desktop-ha'
import {
  haStatesToTwinPatch,
  type HaPointDescriptor,
  type PresentedHaSyncConfig,
  type ProjectHaBindingItem,
} from '@/lib/ha-dashboard'
import { fetchHaStatesViaWs } from '@/lib/ha-lovelace-ws'
import type { EeveeProjectTwinPayload } from '@/lib/twin3d-payload'
import { cn } from '@/lib/utils'

import { HaBindingDrawer } from './ha-binding-drawer'
import { HaWsConnectDialog } from './ha-connection-popover'
import { HaSyncDialog } from './ha-sync-dialog'
import { SmartHomeClient } from './smart-home-client'

export type SmartHomeProjectSummary = {
  id: string
  name: string
  status: string
  pointCount: number
  hasTwin3d: boolean
}

const EMPTY_SYNC_CONFIG: PresentedHaSyncConfig = {
  enabled: false,
  hasToken: false,
  tokenPrefix: null,
  rotatedAt: null,
  updatedAt: null,
  bindings: [],
}

/**
 * `/smart-home` 升级版 3D Home Assistant 仪表盘：
 * 极简苹果白底顶栏 + 3D 全屋实景 / 设备列表双视图 + 实体自动配对绑定 + 一键推送 HA 左侧栏。
 */
export function SmartHomeDashboard({ projects }: { projects: readonly SmartHomeProjectSummary[] }) {
  const defaultProject = useMemo(
    () => projects.find((p) => p.hasTwin3d) ?? projects[0] ?? null,
    [projects],
  )
  const [selectedProjectId, setSelectedProjectId] = useState<string>(defaultProject?.id ?? '')
  const [viewMode, setViewMode] = useState<'3d' | 'list'>(defaultProject?.hasTwin3d ? '3d' : 'list')
  const [isFullscreen, setIsFullscreen] = useState(false)

  // HA 连接状态（桌面桥优先；浏览器端走内存 WS 只读直连，绝不把令牌发给 Eevee 服务端）
  const [desktopBridge, setDesktopBridge] = useState<DesktopHaBridge | null>(null)
  const [haSource, setHaSource] = useState<'none' | 'desktop' | 'ws'>('none')
  const [haBaseUrl, setHaBaseUrl] = useState('')
  const [haTokenMem, setHaTokenMem] = useState('')
  const [haStates, setHaStates] = useState<HaEntityState[]>([])
  const [haConnecting, setHaConnecting] = useState(false)
  const [haError, setHaError] = useState<string | null>(null)
  const [connectOpen, setConnectOpen] = useState(false)

  // 项目 3D + 绑定状态
  const [twinPayload, setTwinPayload] = useState<EeveeProjectTwinPayload | null>(null)
  const [twinLoading, setTwinLoading] = useState(false)
  const [points, setPoints] = useState<HaPointDescriptor[]>([])
  const [syncConfig, setSyncConfig] = useState<PresentedHaSyncConfig>(EMPTY_SYNC_CONFIG)
  const [projectReadOnly, setProjectReadOnly] = useState(false)
  const [bindingOpen, setBindingOpen] = useState(false)
  const [bindingSaving, setBindingSaving] = useState(false)
  const [syncOpen, setSyncOpen] = useState(false)
  const [syncBusy, setSyncBusy] = useState(false)
  const [syncError, setSyncError] = useState<string | null>(null)
  const [issuedSyncToken, setIssuedSyncToken] = useState<string | null>(null)

  const twinRef = useRef<Twin3dIframeHandle>(null)
  const frameless = useTwin3dFramelessState(twinRef)
  const selectedProject = projects.find((p) => p.id === selectedProjectId) ?? null

  // 探测桌面客户端 HA 桥（仅只读拉取状态）
  useEffect(() => {
    let cancelled = false
    void (async () => {
      const ha = await detectDesktopHa()
      if (cancelled || !ha) return
      setDesktopBridge(ha)
      const status = await readHaStatus(ha)
      if (cancelled || !status?.configured || !status.connected) return
      const states = await readHaStates(ha)
      if (cancelled || !states) return
      setHaSource('desktop')
      setHaBaseUrl(status.baseUrl ?? '')
      setHaStates(states)
    })()
    return () => {
      cancelled = true
    }
  }, [])

  // 切项目时拉取 3D 载荷与已保存实体绑定
  useEffect(() => {
    if (!selectedProjectId) {
      setTwinPayload(null)
      setPoints([])
      setSyncConfig(EMPTY_SYNC_CONFIG)
      setIssuedSyncToken(null)
      return
    }
    let cancelled = false
    setTwinLoading(true)
    setIssuedSyncToken(null)
    void Promise.all([
      fetch(`/api/projects/${encodeURIComponent(selectedProjectId)}/twin-3d/data`, {
        cache: 'no-store',
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
      fetch(`/api/projects/${encodeURIComponent(selectedProjectId)}/ha-bindings`, {
        cache: 'no-store',
      })
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null),
    ]).then(([twinData, bindData]) => {
      if (cancelled) return
      const nextTwin = (twinData?.project as EeveeProjectTwinPayload | null | undefined) ?? null
      setTwinPayload(nextTwin)
      if (bindData?.ok) {
        setPoints((bindData.points as HaPointDescriptor[] | undefined) ?? [])
        setSyncConfig((bindData.config as PresentedHaSyncConfig | undefined) ?? EMPTY_SYNC_CONFIG)
        setProjectReadOnly(bindData.readOnly === true)
      } else {
        setPoints([])
        setSyncConfig(EMPTY_SYNC_CONFIG)
        setProjectReadOnly(false)
      }
      setTwinLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [selectedProjectId])

  // 全屏 Esc 退出
  useEffect(() => {
    if (!isFullscreen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsFullscreen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [isFullscreen])

  const mergedTwinPayload = useMemo(() => {
    if (!twinPayload) return null
    const map: Record<string, string> = {}
    for (const b of syncConfig.bindings) map[b.pointId] = b.entityId
    return {
      ...twinPayload,
      shell: {
        ...twinPayload.shell,
        ...(Object.keys(map).length > 0 ? { entityBindings: map } : {}),
      },
    }
  }, [twinPayload, syncConfig.bindings])

  const deviceTypeByPointId = useMemo(
    () => new Map(points.map((p) => [p.id, p.deviceType])),
    [points],
  )

  const pushStatesToTwin = useCallback(() => {
    if (!twinRef.current?.isReady()) return
    if (haStates.length === 0 || syncConfig.bindings.length === 0) return
    const patch = haStatesToTwinPatch(haStates, syncConfig.bindings, deviceTypeByPointId)
    if (patch.commands.length > 0) twinRef.current.sendCommands(patch.commands)
    if (patch.telemetry.rooms && Object.keys(patch.telemetry.rooms).length > 0) {
      twinRef.current.setTelemetryOverride(patch.telemetry)
    }
  }, [haStates, syncConfig.bindings, deviceTypeByPointId])

  useEffect(() => {
    pushStatesToTwin()
  }, [pushStatesToTwin])

  const handleConnectWs = async (input: { baseUrl: string; token: string }) => {
    setHaConnecting(true)
    setHaError(null)
    const res = await fetchHaStatesViaWs({
      baseUrl: input.baseUrl,
      token: input.token,
    })
    setHaConnecting(false)
    if (!res.ok) {
      setHaError(res.error)
      return
    }
    setHaSource('ws')
    setHaBaseUrl(res.httpBaseUrl)
    setHaTokenMem(input.token)
    setHaStates(res.states)
    setConnectOpen(false)
  }

  const handleRefreshStates = async () => {
    if (haConnecting) return
    if (haSource === 'desktop' && desktopBridge) {
      setHaConnecting(true)
      const states = await readHaStates(desktopBridge)
      if (states) setHaStates(states)
      setHaConnecting(false)
      return
    }
    if (haSource === 'ws' && haBaseUrl && haTokenMem) {
      setHaConnecting(true)
      const res = await fetchHaStatesViaWs({ baseUrl: haBaseUrl, token: haTokenMem })
      if (res.ok) setHaStates(res.states)
      setHaConnecting(false)
      return
    }
    setConnectOpen(true)
  }

  const handleSaveBindings = async (bindings: ProjectHaBindingItem[]) => {
    if (!selectedProjectId) return { ok: false, error: '请先选择项目' }
    setBindingSaving(true)
    try {
      const res = await fetch(
        `/api/projects/${encodeURIComponent(selectedProjectId)}/ha-bindings`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ bindings }),
        },
      )
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean
        config?: PresentedHaSyncConfig
        error?: string
      } | null
      if (!res.ok || !data?.ok) {
        return { ok: false, error: data?.error ?? '保存绑定失败' }
      }
      if (data.config) setSyncConfig(data.config)
      return { ok: true }
    } catch {
      return { ok: false, error: '网络异常，请稍后重试' }
    } finally {
      setBindingSaving(false)
    }
  }

  const handleSyncAction = async (syncAction: 'rotate' | 'enable' | 'disable' | 'revoke') => {
    if (!selectedProjectId) return
    setSyncBusy(true)
    setSyncError(null)
    try {
      const res = await fetch(
        `/api/projects/${encodeURIComponent(selectedProjectId)}/ha-bindings`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ syncAction }),
        },
      )
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean
        config?: PresentedHaSyncConfig
        issuedSyncToken?: string
        error?: string
      } | null
      if (!res.ok || !data?.ok || !data.config) {
        setSyncError(data?.error ?? '更新同步令牌失败，请稍后重试')
        return
      }
      setSyncConfig(data.config)
      if (syncAction === 'rotate' && data.issuedSyncToken) {
        setIssuedSyncToken(data.issuedSyncToken)
      } else if (syncAction === 'revoke') {
        setIssuedSyncToken(null)
      }
    } catch {
      setSyncError('网络异常，请稍后重试')
    } finally {
      setSyncBusy(false)
    }
  }

  const boundCount = syncConfig.bindings.length
  const connected = haSource !== 'none'

  return (
    <div
      data-slot="smart-home-dashboard"
      className={cn(
        'flex h-[calc(100dvh-0px)] min-h-[600px] flex-col bg-background',
        isFullscreen && 'fixed inset-0 z-50 h-dvh min-h-0',
      )}
    >
      {/* 极简苹果白底控制顶栏 */}
      <header className="sticky top-0 z-20 flex flex-wrap items-center justify-between gap-2.5 border-b border-border bg-background/95 px-4 py-2.5 backdrop-blur sm:px-5">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <h1 className="text-sm font-semibold tracking-tight text-foreground">Home Assistant</h1>

          {projects.length > 0 ? (
            <select
              aria-label="选择项目"
              value={selectedProjectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
              className="h-8 max-w-52 rounded-lg border border-border bg-card px-2.5 text-xs font-medium text-foreground focus:border-primary focus:outline-none"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                  {p.hasTwin3d ? '' : '（无3D）'}
                </option>
              ))}
            </select>
          ) : null}

          <button
            type="button"
            data-testid="ha-connect-trigger"
            onClick={() => setConnectOpen(true)}
            className={cn(
              'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-medium ring-1 transition-colors',
              connected
                ? 'bg-emerald-500/10 text-emerald-700 ring-emerald-500/25 dark:text-emerald-300'
                : 'bg-subtle text-muted-foreground ring-border hover:text-foreground',
            )}
          >
            <span
              className={cn(
                'size-1.5 rounded-full',
                connected ? 'bg-emerald-500' : 'bg-muted-foreground/50',
              )}
            />
            {haSource === 'desktop'
              ? `桌面直连 · ${haStates.length}`
              : haSource === 'ws'
                ? `已连接 · ${haStates.length}`
                : '连接 HA'}
          </button>

          {connected ? (
            <IconButton
              variant="ghost"
              size="sm"
              label="刷新 HA 状态"
              icon={<RefreshCw className={cn('size-3.5', haConnecting && 'animate-spin')} />}
              onClick={() => void handleRefreshStates()}
            />
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg bg-subtle p-0.5 ring-1 ring-border">
            <button
              type="button"
              data-testid="ha-mode-3d"
              onClick={() => setViewMode('3d')}
              className={cn(
                'inline-flex h-7 cursor-pointer items-center gap-1 rounded-md px-2.5 text-xs font-medium transition-colors',
                viewMode === '3d'
                  ? 'bg-background text-foreground shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <Box className="size-3.5" />
              3D 全屋
            </button>
            <button
              type="button"
              data-testid="ha-mode-list"
              onClick={() => setViewMode('list')}
              className={cn(
                'inline-flex h-7 cursor-pointer items-center gap-1 rounded-md px-2.5 text-xs font-medium transition-colors',
                viewMode === 'list'
                  ? 'bg-background text-foreground shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <ListFilter className="size-3.5" />
              设备列表
            </button>
          </div>

          {selectedProject ? (
            <>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                data-testid="ha-open-bindings"
                icon={<Link2 className="size-3.5" />}
                label={boundCount > 0 ? `实体绑定 ${boundCount}` : '实体绑定'}
                onClick={() => setBindingOpen(true)}
              />
              <Button
                type="button"
                variant="primary"
                size="sm"
                data-testid="ha-open-sync"
                icon={<Rocket className="size-3.5" />}
                label="同步到 HA"
                onClick={() => setSyncOpen(true)}
              />
            </>
          ) : null}

          <IconButton
            variant="ghost"
            size="sm"
            label={isFullscreen ? '退出全屏' : '全屏'}
            icon={
              isFullscreen ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />
            }
            onClick={() => setIsFullscreen((v) => !v)}
          />
        </div>
      </header>

      {/* 主舞台 */}
      {viewMode === '3d' ? (
        <main className="relative flex min-h-0 flex-1 flex-col">
          {twinLoading ? (
            <div className="flex flex-1 items-center justify-center gap-2 py-24 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              载入 3D 全屋…
            </div>
          ) : mergedTwinPayload ? (
            <div className="relative flex min-h-0 flex-1 overflow-hidden">
              <Twin3dFramelessStage
                controller={frameless}
                density="card"
                dataSlot="smart-home-stage-3d"
                className="min-h-0 flex-1"
              >
                <Twin3dIframeViewport
                  ref={twinRef}
                  mode="design"
                  hud="frameless"
                  intro={false}
                  initialViewMode="3d"
                  initialTheme="night"
                  payload={mergedTwinPayload}
                  shareTitle={selectedProject?.name}
                  onReady={() => {
                    frameless.handleReady()
                    pushStatesToTwin()
                  }}
                  onViewModeChanged={frameless.handleViewModeChanged}
                  onSmartPanelStateChange={frameless.handleSmartPanelStateChange}
                  onFirstPersonTourStateChange={frameless.handleFirstPersonTourStateChange}
                  className="h-full w-full rounded-none border-0 bg-transparent"
                  iframeClassName="block h-full w-full border-0 lg:h-full"
                />
              </Twin3dFramelessStage>
              <div className="pointer-events-none absolute bottom-4 left-4 z-10 flex flex-wrap items-center gap-2">
                <div className="pointer-events-auto inline-flex items-center gap-2 rounded-full bg-background/90 px-3 py-1.5 text-xs text-foreground shadow-sm ring-1 ring-border backdrop-blur">
                  <span>已绑定 {boundCount} 项</span>
                  {connected ? <Badge label={`在线 ${haStates.length}`} /> : null}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 py-24 text-center">
              <div className="flex size-12 items-center justify-center rounded-2xl bg-subtle text-muted-foreground">
                <Box className="size-5" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-medium text-foreground">
                  {selectedProject ? `${selectedProject.name} 尚未生成 3D 空间` : '还没有可用项目'}
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {selectedProject ? (
                  <Link
                    href={`/projects/${encodeURIComponent(selectedProject.id)}/point-map`}
                    className="inline-flex h-8 items-center rounded-lg bg-foreground px-3.5 text-xs font-medium text-background"
                  >
                    前往生成 3D 空间
                  </Link>
                ) : (
                  <Link
                    href="/projects"
                    className="inline-flex h-8 items-center rounded-lg bg-foreground px-3.5 text-xs font-medium text-background"
                  >
                    新建项目
                  </Link>
                )}
                {!connected ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    icon={<PlugZap className="size-3.5" />}
                    label="连接 HA"
                    onClick={() => setConnectOpen(true)}
                  />
                ) : null}
              </div>
            </div>
          )}
        </main>
      ) : (
        <main className="mx-auto w-full max-w-6xl px-4 py-5 sm:px-5">
          {haSource === 'ws' ? (
            <div className="overflow-hidden rounded-2xl bg-card ring-1 ring-border">
              <div className="flex items-center justify-between border-b border-border px-4 py-3">
                <span className="text-xs font-medium text-foreground">
                  只读实体列表（{haStates.length}）
                </span>
                <span className="font-mono text-[11px] text-muted-foreground">{haBaseUrl}</span>
              </div>
              <div className="divide-y divide-border/70">
                {haStates.map((s) => (
                  <div
                    key={s.entityId}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">
                        {typeof s.attributes.friendly_name === 'string' &&
                        s.attributes.friendly_name.trim()
                          ? s.attributes.friendly_name
                          : s.entityId}
                      </p>
                      <p className="truncate font-mono text-[11px] text-muted-foreground">
                        {s.entityId}
                      </p>
                    </div>
                    <Badge label={s.state} />
                  </div>
                ))}
              </div>
            </div>
          ) : (
            <SmartHomeClient />
          )}
        </main>
      )}

      {connectOpen ? (
        <HaWsConnectDialog
          open={connectOpen}
          onOpenChange={setConnectOpen}
          initialUrl={haBaseUrl || 'http://127.0.0.1:8123'}
          connected={haSource === 'ws'}
          connecting={haConnecting}
          error={haError}
          desktopBridgeActive={desktopBridge !== null}
          onConnect={handleConnectWs}
          onDisconnect={() => {
            setHaSource(desktopBridge ? 'desktop' : 'none')
            setHaTokenMem('')
            setHaStates([])
            setHaError(null)
          }}
        />
      ) : null}

      {selectedProject ? (
        <>
          {bindingOpen ? (
            <HaBindingDrawer
              open={bindingOpen}
              onOpenChange={setBindingOpen}
              projectName={selectedProject.name}
              points={points}
              haStates={haStates}
              savedBindings={syncConfig.bindings}
              readOnly={projectReadOnly}
              saving={bindingSaving}
              onSave={handleSaveBindings}
            />
          ) : null}
          {syncOpen ? (
            <HaSyncDialog
              open={syncOpen}
              onOpenChange={setSyncOpen}
              projectId={selectedProject.id}
              projectName={selectedProject.name}
              initialHaUrl={haBaseUrl || 'http://127.0.0.1:8123'}
              bindings={syncConfig.bindings}
              syncConfig={syncConfig}
              issuedSyncToken={issuedSyncToken}
              readOnly={projectReadOnly}
              syncBusy={syncBusy}
              syncError={syncError}
              onSyncAction={handleSyncAction}
            />
          ) : null}
        </>
      ) : null}
    </div>
  )
}
