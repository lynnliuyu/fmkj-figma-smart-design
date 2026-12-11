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
import { isSupportedCadFile } from '@/lib/cad-formats'
import { registerLeaveGuard } from '@/lib/leave-guard'
import { cn } from '@/lib/utils'

/** CAD 本地 DXF 编辑预览（issue #178）：浏览器本地解析与渲染，不上传，字体/worker 全同源；DWG 暂不启用。 */
type ViewerModule = typeof import('@mlightcad/cad-simple-viewer')
type CadState = {
  status: 'idle' | 'loading' | 'ready' | 'error'
  fileName: string | null
  layers: number | null
  dirty: boolean
  error: string | null
}

const CAD_DATA_BASE = '/cad-data/'
const SAMPLE_URL = `${CAD_DATA_BASE}samples/demo-plan.dxf`
const WORKER_URL = '/workers/mtext-renderer-worker.js'
const INITIAL_STATE: CadState = {
  status: 'idle',
  fileName: null,
  layers: null,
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

export function CadEditor() {
  const hostRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const modRef = useRef<ViewerModule | null>(null)
  const managerRef = useRef<import('@mlightcad/cad-simple-viewer').AcApDocManager | null>(null)
  const dirtyRef = useRef(false)
  const [state, setState] = useState<CadState>(INITIAL_STATE)
  const [initError, setInitError] = useState<string | null>(null)

  const setLoadError = useCallback((e: unknown) => {
    setState((s) => ({ ...s, status: 'error', error: e instanceof Error ? e.message : String(e) }))
  }, [])

  const openBytes = useCallback(async (fileName: string, bytes: ArrayBuffer) => {
    const mod = modRef.current
    const manager = managerRef.current
    if (!mod || !manager) throw new Error('CAD 引擎还没有就绪')
    if (!isSupportedCadFile(fileName)) {
      throw new Error('目前只支持可编辑的 DXF；DWG 解析器涉及 GPL/商业授权，暂不启用')
    }
    setState((s) => ({ ...s, status: 'loading', error: null }))
    const ok = await manager.openDocument(fileName, bytes, {
      mode: mod.AcEdOpenMode.Write,
      openViewMode: mod.AcApOpenViewMode.Extents,
    })
    if (!ok) throw new Error('文件解析失败：请确认是有效的 DXF')
    try {
      if (mod.readLayoutBackgroundColor(manager.curDocument.database, true) !== 0xffffff) {
        manager.sendStringToExecute('switchbg')
      }
    } catch {
      // 背景切换失败不影响打开
    }
    let layers: number | null = null
    try {
      layers = manager.curDocument?.layerService?.getLayerSummaries?.().length ?? null
    } catch {
      // 图层服务未就绪时不阻断
    }
    dirtyRef.current = false
    setState({ status: 'ready', fileName, layers, dirty: false, error: null })
  }, [])

  const loadSample = useCallback(async () => {
    try {
      const res = await fetch(SAMPLE_URL)
      if (!res.ok) throw new Error(`样例加载失败（HTTP ${res.status}）`)
      await openBytes('demo-plan.dxf', await res.arrayBuffer())
    } catch (e) {
      setLoadError(e)
    }
  }, [openBytes, setLoadError])

  useEffect(() => {
    let cancelled = false
    const host = hostRef.current
    if (!host) return
    ;(async () => {
      try {
        const mod = await import('@mlightcad/cad-simple-viewer')
        if (cancelled) return
        modRef.current = mod
        mod.AcApI18n.setCurrentLocale('zh')
        mod.acedApplyUiTheme('light', host)
        await mod.AcApDocManager.tryGetInstance()?.destroy()
        const manager = mod.AcApDocManager.createInstance({
          container: host,
          autoResize: true,
          baseUrl: `${window.location.origin}${CAD_DATA_BASE}`,
          webworkerFileUrls: { mtextRender: `${window.location.origin}${WORKER_URL}` },
          builtinOpenFileDialog: false,
          notificationCenter: false,
        })
        if (!manager) throw new Error('CAD 引擎初始化失败')
        managerRef.current = manager
        if (process.env.NODE_ENV !== 'production') {
          ;(window as unknown as { __cad?: unknown }).__cad = { manager, module: mod }
        }
        setState((s) => ({ ...s, status: 'idle' }))
        mod.eventBus.on('session-db-edit-committed', () => {
          dirtyRef.current = true
          setState((s) => ({ ...s, dirty: true }))
        })
        mod.eventBus.on('failed-to-open-file', (e: { errorMessage?: string }) => {
          setState((s) => ({ ...s, status: 'error', error: e?.errorMessage || '文件解析失败' }))
        })
      } catch (e) {
        if (!cancelled) setInitError(e instanceof Error ? e.message : String(e))
      }
    })()
    return () => {
      cancelled = true
      const manager = managerRef.current
      managerRef.current = null
      if (manager) void manager.destroy().catch(() => {})
    }
  }, [])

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
    new mod.AcApDxfConvertor().convert()
    dirtyRef.current = false
    setState((s) => ({ ...s, dirty: false }))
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
            onClick={() => void loadSample()}
            data-action="open-sample"
          />
          <Button
            size="sm"
            variant="secondary"
            label="打开本地 DXF"
            icon={<FolderOpen />}
            onClick={() => fileInputRef.current?.click()}
            data-action="open-file"
          />
          <input
            ref={fileInputRef}
            type="file"
            accept=".dxf"
            className="hidden"
            data-slot="cad-file-input"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (file)
                void file
                  .arrayBuffer()
                  .then((buf) => openBytes(file.name, buf))
                  .catch(setLoadError)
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
