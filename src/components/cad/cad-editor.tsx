'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Eraser,
  FolderOpen,
  Maximize,
  MousePointer2,
  Move,
  Redo2,
  Save,
  SunMedium,
  Undo2,
} from 'lucide-react'

import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { IconButton } from '@astryxdesign/core/IconButton'
import { Selector } from '@astryxdesign/core/Selector'
import { isSupportedCadFile } from '@/lib/cad-formats'
import { registerLeaveGuard } from '@/lib/leave-guard'
import { cn } from '@/lib/utils'

/** CAD 本地 DXF 编辑预览（issue #178 / #770）：浏览器本地解析与渲染，支持加载当前用户授权项目施工 CAD；字体/worker 全同源；DWG 暂不启用。 */
export type CadProjectOption = {
  id: string
  name: string
  pointCount: number
}

type ViewerModule = typeof import('@mlightcad/cad-simple-viewer')
type CadState = {
  status: 'idle' | 'loading' | 'ready' | 'error'
  fileName: string | null
  layers: number | null
  layerNames: string[]
  dirty: boolean
  error: string | null
}

const CAD_DATA_BASE = '/cad-data/'
const SAMPLE_URL = `${CAD_DATA_BASE}samples/demo-plan.dxf`
const WORKER_URL = '/workers/mtext-renderer-worker.js'
const NONE_PROJECT = '__none'
const INITIAL_STATE: CadState = {
  status: 'idle',
  fileName: null,
  layers: null,
  layerNames: [],
  dirty: false,
  error: null,
}

const TOOLBAR_GROUPS = [
  [
    { label: '选择', cmd: 'select', Icon: MousePointer2 },
    { label: '平移', cmd: 'pan', Icon: MousePointer2 },
    { label: '缩放到范围', cmd: 'zoom\nextents', Icon: Maximize },
  ],
  [
    { label: '移动选中对象', cmd: 'move', Icon: Move, action: 'move' },
    { label: '删除选中对象', cmd: 'erase', Icon: Eraser, action: 'erase' },
  ],
  [
    { label: '切换画布背景', cmd: 'switchbg', Icon: SunMedium, action: 'switch-bg' },
    { label: '撤销', cmd: 'undo', Icon: Undo2 },
    { label: '重做', cmd: 'redo', Icon: Redo2 },
  ],
] as const satisfies readonly (readonly {
  label: string
  cmd: string
  Icon: typeof Move
  action?: string
}[])[]

export function CadEditor({
  projects = [],
  initialProjectId = null,
}: {
  projects?: CadProjectOption[]
  initialProjectId?: string | null
} = {}) {
  const hostRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const modRef = useRef<ViewerModule | null>(null)
  const managerRef = useRef<import('@mlightcad/cad-simple-viewer').AcApDocManager | null>(null)
  const dirtyRef = useRef(false)
  const autoLoadedProjectRef = useRef(false)
  const loadSeqRef = useRef(0)
  const loadAbortRef = useRef<AbortController | null>(null)
  const [viewerReady, setViewerReady] = useState(false)
  const [selectedProjectId, setSelectedProjectId] = useState<string>(
    initialProjectId && projects.some((p) => p.id === initialProjectId)
      ? initialProjectId
      : NONE_PROJECT,
  )
  const [state, setState] = useState<CadState>(INITIAL_STATE)
  const [initError, setInitError] = useState<string | null>(null)

  const setLoadError = useCallback((e: unknown) => {
    setState((s) => ({ ...s, status: 'error', error: e instanceof Error ? e.message : String(e) }))
  }, [])

  const confirmReplaceIfDirty = useCallback(() => {
    if (!dirtyRef.current) return true
    return window.confirm('当前 CAD 图纸有未保存修改，确定替换为新图纸吗？')
  }, [])

  const openBytes = useCallback(async (fileName: string, bytes: ArrayBuffer, seq?: number) => {
    const mod = modRef.current
    const manager = managerRef.current
    if (!mod || !manager) throw new Error('CAD 引擎还没有就绪')
    if (!isSupportedCadFile(fileName)) {
      throw new Error('目前只支持可编辑的 DXF；DWG 解析器涉及 GPL/商业授权，暂不启用')
    }
    const targetSeq = seq ?? ++loadSeqRef.current
    setState((s) => ({ ...s, status: 'loading', error: null }))
    const ok = await manager.openDocument(fileName, bytes, {
      mode: mod.AcEdOpenMode.Write,
      openViewMode: mod.AcApOpenViewMode.Extents,
    })
    if (targetSeq !== loadSeqRef.current) return
    if (!ok) throw new Error('文件解析失败：请确认是有效的 DXF')
    try {
      if (mod.readLayoutBackgroundColor(manager.curDocument.database, true) !== 0xffffff) {
        manager.sendStringToExecute('switchbg')
      }
    } catch {
      // 背景切换失败不影响打开
    }
    let layers: number | null = null
    let layerNames: string[] = []
    try {
      const summaries = manager.curDocument?.layerService?.getLayerSummaries?.() ?? []
      layers = summaries.length
      layerNames = summaries.map((s) => s.name)
    } catch {
      // 图层服务未就绪时不阻断
    }
    dirtyRef.current = false
    setState({ status: 'ready', fileName, layers, layerNames, dirty: false, error: null })
  }, [])

  const loadSample = useCallback(async () => {
    if (!confirmReplaceIfDirty()) return
    loadAbortRef.current?.abort()
    const controller = new AbortController()
    loadAbortRef.current = controller
    const seq = ++loadSeqRef.current
    try {
      const res = await fetch(SAMPLE_URL, { signal: controller.signal })
      if (!res.ok) throw new Error(`样例加载失败（HTTP ${res.status}）`)
      const buf = await res.arrayBuffer()
      if (seq !== loadSeqRef.current) return
      setSelectedProjectId(NONE_PROJECT)
      await openBytes('demo-plan.dxf', buf, seq)
    } catch (e) {
      if (controller.signal.aborted || seq !== loadSeqRef.current) return
      setLoadError(e)
    }
  }, [confirmReplaceIfDirty, openBytes, setLoadError])

  const loadProjectDxf = useCallback(
    async (projectId: string, opts?: { skipDirtyConfirm?: boolean }) => {
      if (!projectId || projectId === NONE_PROJECT) return
      if (!opts?.skipDirtyConfirm && !confirmReplaceIfDirty()) return
      loadAbortRef.current?.abort()
      const controller = new AbortController()
      loadAbortRef.current = controller
      const seq = ++loadSeqRef.current
      setSelectedProjectId(projectId)
      try {
        setState((s) => ({ ...s, status: 'loading', error: null }))
        const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/cad-dxf`, {
          credentials: 'same-origin',
          signal: controller.signal,
        })
        if (!res.ok) {
          const err = (await res.json().catch(() => null)) as { error?: string } | null
          throw new Error(err?.error ?? `项目图纸加载失败（HTTP ${res.status}）`)
        }
        const buf = await res.arrayBuffer()
        if (seq !== loadSeqRef.current) return
        const match = projects.find((p) => p.id === projectId)
        const baseName = (match?.name || `project-${projectId}`).replace(/[\\/:*?"<>|]/g, '_')
        await openBytes(`${baseName}-强弱电施工图.dxf`, buf, seq)
      } catch (e) {
        if (controller.signal.aborted || seq !== loadSeqRef.current) return
        setLoadError(e)
      }
    },
    [confirmReplaceIfDirty, openBytes, projects, setLoadError],
  )

  const loadLocalFile = useCallback(
    async (file: File) => {
      if (!confirmReplaceIfDirty()) return
      loadAbortRef.current?.abort()
      loadAbortRef.current = null
      const seq = ++loadSeqRef.current
      try {
        const buf = await file.arrayBuffer()
        if (seq !== loadSeqRef.current) return
        setSelectedProjectId(NONE_PROJECT)
        await openBytes(file.name, buf, seq)
      } catch (e) {
        if (seq !== loadSeqRef.current) return
        setLoadError(e)
      }
    },
    [confirmReplaceIfDirty, openBytes, setLoadError],
  )

  useEffect(() => {
    let cancelled = false
    const host = hostRef.current
    if (!host) return
    let boundMod: ViewerModule | null = null
    const onEditCommitted = () => {
      if (cancelled) return
      dirtyRef.current = true
      setState((s) => ({ ...s, dirty: true }))
    }
    const onFailedToOpen = (e: { errorMessage?: string }) => {
      if (cancelled) return
      setState((s) => ({ ...s, status: 'error', error: e?.errorMessage || '文件解析失败' }))
    }
    ;(async () => {
      try {
        const mod = await import('@mlightcad/cad-simple-viewer')
        if (cancelled) return
        modRef.current = mod
        mod.AcApI18n.setCurrentLocale('zh')
        mod.acedApplyUiTheme('light', host)
        await mod.AcApDocManager.tryGetInstance()?.destroy()
        if (cancelled) return
        const manager = mod.AcApDocManager.createInstance({
          container: host,
          autoResize: true,
          baseUrl: `${window.location.origin}${CAD_DATA_BASE}`,
          webworkerFileUrls: { mtextRender: `${window.location.origin}${WORKER_URL}` },
          builtinOpenFileDialog: false,
          notificationCenter: false,
        })
        if (!manager) throw new Error('CAD 引擎初始化失败')
        if (cancelled) {
          void manager.destroy().catch(() => {})
          return
        }
        managerRef.current = manager
        if (process.env.NODE_ENV !== 'production') {
          ;(window as unknown as { __cad?: unknown }).__cad = { manager, module: mod }
        }
        setState((s) => ({ ...s, status: 'idle' }))
        setViewerReady(true)
        boundMod = mod
        mod.eventBus.on('session-db-edit-committed', onEditCommitted)
        mod.eventBus.on('failed-to-open-file', onFailedToOpen)
      } catch (e) {
        if (!cancelled) setInitError(e instanceof Error ? e.message : String(e))
      }
    })()
    return () => {
      cancelled = true
      loadAbortRef.current?.abort()
      loadAbortRef.current = null
      loadSeqRef.current += 1
      setViewerReady(false)
      if (boundMod) {
        boundMod.eventBus.off('session-db-edit-committed', onEditCommitted)
        boundMod.eventBus.off('failed-to-open-file', onFailedToOpen)
      }
      const manager = managerRef.current
      managerRef.current = null
      if (manager) void manager.destroy().catch(() => {})
    }
  }, [])

  useEffect(() => {
    if (!viewerReady || !initialProjectId || autoLoadedProjectRef.current) return
    autoLoadedProjectRef.current = true
    void loadProjectDxf(initialProjectId, { skipDirtyConfirm: true })
  }, [viewerReady, initialProjectId, loadProjectDxf])

  useEffect(() => {
    if (!state.dirty) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    const release = registerLeaveGuard(() => window.confirm('CAD 图纸还没有保存副本，确定离开吗？'))
    return () => {
      window.removeEventListener('beforeunload', warn)
      release()
    }
  }, [state.dirty])

  const saveDxf = () => {
    const mod = modRef.current
    if (!mod || !managerRef.current?.curDocument) return
    try {
      new mod.AcApDxfConvertor().convert()
      dirtyRef.current = false
      setState((s) => ({ ...s, dirty: false, error: null }))
    } catch (e) {
      setLoadError(e)
    }
  }

  return (
    <div className="flex w-full flex-col gap-3" data-slot="cad-editor">
      <Banner
        status="info"
        title="预览版 · 图纸只在浏览器本地处理"
        description="不会上传到服务器，也不会外发。支持 DXF 的打开、图层、几何编辑与保存副本；DWG 因上游解析器许可证（GPL-3.0 / 商业授权）暂未启用。"
      />
      {initError ? (
        <Banner status="error" title="CAD 引擎加载失败" description={initError} />
      ) : null}
      {state.error ? (
        <Banner status="error" title="图纸加载/处理失败" description={state.error} />
      ) : null}

      <Card padding={0} className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-1.5 border-b px-3 py-2">
          <Button
            size="sm"
            variant="secondary"
            label="打开样例 DXF"
            icon={<FolderOpen />}
            isDisabled={!viewerReady || state.status === 'loading'}
            onClick={() => void loadSample()}
            data-action="open-sample"
          />
          <Button
            size="sm"
            variant="secondary"
            label="打开本地 DXF"
            icon={<FolderOpen />}
            isDisabled={!viewerReady || state.status === 'loading'}
            onClick={() => fileInputRef.current?.click()}
            data-action="open-file"
          />
          {projects.length > 0 ? (
            <div data-slot="cad-project-loader" className="min-w-48">
              <Selector
                label="从项目加载"
                isLabelHidden
                size="sm"
                value={selectedProjectId}
                isDisabled={!viewerReady || state.status === 'loading'}
                onChange={(v) => void loadProjectDxf(v)}
                options={[
                  { value: NONE_PROJECT, label: '从项目加载施工 CAD…' },
                  ...projects.map((p) => ({
                    value: p.id,
                    label: `${p.name}（${p.pointCount} 点位）`,
                  })),
                ]}
              />
            </div>
          ) : null}
          <input
            ref={fileInputRef}
            type="file"
            accept=".dxf"
            className="hidden"
            data-slot="cad-file-input"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file) void loadLocalFile(file)
              e.currentTarget.value = ''
            }}
          />
          {TOOLBAR_GROUPS.map((group, gi) => (
            <div key={gi} className="contents">
              <span className="mx-1 h-5 w-px bg-border" aria-hidden />
              {group.map((item) => {
                const { label, cmd, Icon } = item
                const action = 'action' in item ? item.action : undefined
                return (
                  <IconButton
                    key={label}
                    label={label}
                    icon={<Icon />}
                    onClick={() => managerRef.current?.sendStringToExecute(cmd)}
                    {...(action ? { 'data-action': action } : {})}
                  />
                )
              })}
            </div>
          ))}
          <div className="ml-auto flex items-center gap-1.5">
            <Button
              size="sm"
              variant="primary"
              label="保存 DXF 副本"
              icon={<Save />}
              onClick={saveDxf}
              isDisabled={!state.fileName || state.status !== 'ready'}
              data-action="save-dxf"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b bg-muted/30 px-3 py-1.5 text-xs text-muted-foreground">
          <span data-slot="cad-file">{state.fileName ?? '未打开文件'}</span>
          <span data-slot="cad-layers">
            {state.layers == null ? '图层 —' : `图层 ${state.layers}`}
          </span>
          <span data-slot="cad-dirty" className={cn(state.dirty && 'text-warning-foreground')}>
            {state.dirty ? '有未保存修改' : '已同步'}
          </span>
          {state.layerNames.length > 0 ? (
            <span
              data-slot="cad-layer-names"
              className="hidden truncate font-mono text-[11px] opacity-80 xl:inline"
              title={state.layerNames.join(' · ')}
            >
              {state.layerNames
                .filter((n) => n !== '0')
                .slice(0, 8)
                .join(' · ')}
            </span>
          ) : null}
          <span className="ml-auto">输入格式：DXF（可编辑）· 输出：DXF 副本</span>
        </div>

        <div className="relative h-[min(70vh,760px)] w-full bg-white">
          <div ref={hostRef} className="h-full w-full" data-slot="cad-canvas" />
          {state.status === 'loading' ? (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-background/60 text-sm">
              正在解析图纸…
            </div>
          ) : null}
        </div>
      </Card>
    </div>
  )
}
