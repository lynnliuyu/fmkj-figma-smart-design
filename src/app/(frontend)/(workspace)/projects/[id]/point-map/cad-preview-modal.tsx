'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Download, Eye, EyeOff, Layers, Loader2, Maximize, SunMedium } from 'lucide-react'
import { useTheme } from 'next-themes'

import { Badge } from '@astryxdesign/core/Badge'
import { Banner } from '@astryxdesign/core/Banner'
import { Button } from '@astryxdesign/core/Button'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { IconButton } from '@astryxdesign/core/IconButton'
import { Layout, LayoutContent } from '@astryxdesign/core/Layout'
import { CONSTRUCTION_CAD_LAYERS, type ConstructionDxfResult } from '@/lib/dxf-construction-export'
import { cn } from '@/lib/utils'

type ViewerModule = typeof import('@mlightcad/cad-simple-viewer')

const CAD_DATA_BASE = '/cad-data/'
const WORKER_URL = '/workers/mtext-renderer-worker.js'

/** Y14：模块级串行锁，防止弹窗快速关→开时对同一 AcApDocManager 单例并发二次 destroy。 */
let viewerLifecycleQueue: Promise<void> = Promise.resolve()

function enqueueViewerLifecycle<T>(task: () => Promise<T>): Promise<T> {
  const next = viewerLifecycleQueue.then(task, task)
  viewerLifecycleQueue = next.then(
    () => undefined,
    () => undefined,
  )
  return next
}

const LAYER_SWATCH_CLASS: Record<string, string> = {
  '01_参考网格（非结构轴线）': 'bg-slate-400',
  '02_房间分区标注': 'bg-zinc-400',
  '03_智能开关中控': 'bg-blue-500',
  '04_强电插座窗帘': 'bg-orange-500',
  '05_受控照明点位': 'bg-amber-400',
  '06_弱电AP传感安防': 'bg-emerald-500',
  '07_布线回路示意': 'bg-fuchsia-500',
  '08_图框与设备图例': 'bg-foreground',
}

type LayerRow = {
  name: string
  description: string
  visible: boolean
}

type Props = {
  result: ConstructionDxfResult | null
  onClose: () => void
  onDownload: () => void
}

function CadPreviewBody({
  result,
  onClose,
  onDownload,
}: {
  result: ConstructionDxfResult
  onClose: () => void
  onDownload: () => void
}) {
  const { resolvedTheme } = useTheme()
  // Y14：仅捕获弹窗打开时的初始主题，切换站点主题时不销毁重载 WebGL 引擎
  const initialDarkRef = useRef(resolvedTheme === 'dark')
  const hostRef = useRef<HTMLDivElement>(null)
  const managerRef = useRef<import('@mlightcad/cad-simple-viewer').AcApDocManager | null>(null)
  const modRef = useRef<ViewerModule | null>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [viewerError, setViewerError] = useState<string | null>(null)
  const [darkCanvas, setDarkCanvas] = useState<boolean>(() => initialDarkRef.current)
  const darkCanvasRef = useRef(darkCanvas)
  darkCanvasRef.current = darkCanvas
  const [layers, setLayers] = useState<LayerRow[]>(() =>
    CONSTRUCTION_CAD_LAYERS.map((l) => ({
      name: l.name,
      description: l.description,
      visible: true,
    })),
  )
  const layersRef = useRef(layers)
  layersRef.current = layers

  const bom = result.bom

  const layerDescByName = useMemo(
    () => new Map<string, string>(CONSTRUCTION_CAD_LAYERS.map((l) => [l.name, l.description])),
    [],
  )

  useEffect(() => {
    let cancelled = false
    const host = hostRef.current
    if (!host) return
    const openDark = initialDarkRef.current

    void enqueueViewerLifecycle(async () => {
      if (cancelled) return
      try {
        const mod = await import('@mlightcad/cad-simple-viewer')
        if (cancelled) return
        modRef.current = mod
        mod.AcApI18n.setCurrentLocale('zh')
        mod.acedApplyUiTheme(openDark ? 'dark' : 'light', host)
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
        if (!manager) throw new Error('在线 CAD 视图引擎初始化失败')
        if (cancelled) {
          await manager.destroy().catch(() => {})
          return
        }
        managerRef.current = manager

        const copy = new Uint8Array(result.bytes.byteLength)
        copy.set(result.bytes)
        const ok = await manager.openDocument(result.fileName, copy.buffer, {
          mode: mod.AcEdOpenMode.Read,
          openViewMode: mod.AcApOpenViewMode.Extents,
        })
        if (cancelled) return
        if (!ok) throw new Error('施工 CAD 图纸解析失败')

        try {
          const targetBg = openDark ? 0x000000 : 0xffffff
          if (mod.readLayoutBackgroundColor(manager.curDocument.database, true) !== targetBg) {
            manager.sendStringToExecute('switchbg')
          }
        } catch {
          // 背景同步失败不阻断只读预览
        }

        try {
          const summaries = manager.curDocument?.layerService?.getLayerSummaries?.() ?? []
          const parsedMap = new Map(summaries.map((row) => [row.name, row]))
          const ordered: LayerRow[] = CONSTRUCTION_CAD_LAYERS.map((def) => {
            const found = parsedMap.get(def.name)
            return {
              name: def.name,
              description: def.description,
              visible: found ? found.on !== 'No' : true,
            }
          })
          for (const row of summaries) {
            if (row.name !== '0' && !layerDescByName.has(row.name)) {
              ordered.push({ name: row.name, description: '扩展图层', visible: row.on !== 'No' })
            }
          }
          setLayers(ordered)
        } catch {
          // 图层服务读取异常时保留 8 图层定义
        }

        setStatus('ready')
      } catch (err) {
        if (!cancelled) {
          setViewerError(err instanceof Error ? err.message : '在线 CAD 图层预览不可用')
          setStatus('error')
        }
      }
    })

    return () => {
      cancelled = true
      const manager = managerRef.current
      managerRef.current = null
      if (manager) {
        void enqueueViewerLifecycle(async () => {
          await manager.destroy().catch(() => {})
        })
      }
    }
  }, [result, layerDescByName])

  // Y14：所有引擎副作用移出 setState 更新器，避免 StrictMode 双调导致状态翻转失效
  const toggleLayer = useCallback((layerName: string) => {
    const prev = layersRef.current
    const target = prev.find((row) => row.name === layerName)
    if (!target) return
    const nextVisible = !target.visible
    const next = prev.map((row) =>
      row.name === layerName ? { ...row, visible: nextVisible } : row,
    )
    layersRef.current = next
    setLayers(next)
    try {
      managerRef.current?.curDocument?.layerService?.setLayerOn(layerName, nextVisible, {
        switchCurrentLayer: true,
      })
    } catch {
      // 降级只切状态不抛错
    }
  }, [])

  const zoomExtents = useCallback(() => {
    try {
      managerRef.current?.sendStringToExecute('zoom\nextents')
    } catch {
      // ignore
    }
  }, [])

  const toggleCanvasBg = useCallback(() => {
    const next = !darkCanvasRef.current
    darkCanvasRef.current = next
    setDarkCanvas(next)
    try {
      const host = hostRef.current
      if (host) modRef.current?.acedApplyUiTheme(next ? 'dark' : 'light', host)
      managerRef.current?.sendStringToExecute('switchbg')
    } catch {
      // ignore
    }
  }, [])

  const visibleCount = layers.filter((l) => l.visible).length

  return (
    <Layout
      header={
        <div className="border-b border-border bg-background px-5 py-3.5 text-foreground">
          <DialogHeader
            title="在线预览施工 CAD 图层"
            subtitle={`当前楼层实时画板 · ${result.fileName} · ${result.scaleLabel} · 有效点位 ${result.validPointCount} 个`}
            onOpenChange={(o) => !o && onClose()}
          />
        </div>
      }
      content={
        <LayoutContent padding={0}>
          <div
            data-slot="cad-preview-modal"
            className="flex flex-col divide-y divide-border bg-background text-foreground lg:h-[min(74dvh,720px)] lg:flex-row lg:divide-x lg:divide-y-0"
          >
            {/* 左侧图层控制 + 强弱电 BOM 摘要 */}
            <aside className="flex shrink-0 flex-col gap-3 bg-muted/30 p-3.5 lg:w-72 lg:overflow-y-auto">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                  <Layers className="size-3.5 text-muted-foreground" />
                  标准 8 图层
                </span>
                <Badge variant="neutral" label={`${visibleCount}/${layers.length} 显示`} />
              </div>

              <div className="flex flex-col gap-1" role="list" aria-label="施工 CAD 图层列表">
                {layers.map((layer) => (
                  <button
                    key={layer.name}
                    type="button"
                    data-slot="cad-preview-layer-item"
                    data-layer-name={layer.name}
                    aria-pressed={layer.visible}
                    onClick={() => toggleLayer(layer.name)}
                    className={cn(
                      'flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-left text-xs transition-colors focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none',
                      layer.visible
                        ? 'border-border bg-background text-foreground hover:bg-muted/60'
                        : 'border-transparent bg-muted/40 text-muted-foreground opacity-65 hover:opacity-90',
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        aria-hidden
                        className={cn(
                          'size-2 shrink-0 rounded-full',
                          LAYER_SWATCH_CLASS[layer.name] ?? 'bg-muted-foreground',
                        )}
                      />
                      <span className="truncate font-mono text-[11px]">{layer.name}</span>
                    </span>
                    {layer.visible ? (
                      <Eye className="size-3.5 shrink-0 text-muted-foreground" />
                    ) : (
                      <EyeOff className="size-3.5 shrink-0 text-muted-foreground" />
                    )}
                  </button>
                ))}
              </div>

              <div className="mt-1 flex flex-col gap-2 rounded-lg border border-border bg-background p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-foreground">强弱电 BOM 速览</span>
                  <Badge
                    variant={result.calibrated ? 'info' : 'neutral'}
                    label={result.calibrated ? '已标定' : '示意比例'}
                  />
                </div>
                <dl className="grid grid-cols-2 gap-x-2 gap-y-1.5 text-[11px] tabular-nums">
                  <div className="flex items-baseline justify-between gap-1">
                    <dt className="text-muted-foreground">86 深底盒</dt>
                    <dd className="font-medium text-foreground">{bom.deepBox86Count} 只</dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-1">
                    <dt className="text-muted-foreground">超六类网线</dt>
                    <dd className="font-medium text-foreground">{bom.cat6aEstimatedMeters} m</dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-1">
                    <dt className="text-muted-foreground">BV2.5 强电</dt>
                    <dd className="font-medium text-foreground">{bom.bv25EstimatedMeters} m</dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-1">
                    <dt className="text-muted-foreground">BV1.5 照明</dt>
                    <dd className="font-medium text-foreground">{bom.bv15EstimatedMeters} m</dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-1">
                    <dt className="text-muted-foreground">PVC 穿线管</dt>
                    <dd className="font-medium text-foreground">{bom.pvcConduitPipes} 根</dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-1">
                    <dt className="text-muted-foreground">无线点位</dt>
                    <dd className="font-medium text-foreground">{bom.wirelessPointCount} 个</dd>
                  </div>
                </dl>
                <p className="text-[10px] leading-relaxed text-muted-foreground">
                  {bom.estimationNote}
                </p>
              </div>
            </aside>

            {/* 右侧在线 CAD 画布 */}
            <section className="flex min-h-[380px] min-w-0 flex-1 flex-col">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-background px-3 py-2">
                <div className="flex items-center gap-1.5">
                  <IconButton
                    size="sm"
                    label="缩放到全图范围"
                    icon={<Maximize />}
                    onClick={zoomExtents}
                    data-action="cad-preview-zoom-extents"
                  />
                  <IconButton
                    size="sm"
                    label={darkCanvas ? '切换浅色图纸底色' : '切换深色图纸底色'}
                    icon={<SunMedium />}
                    onClick={toggleCanvasBg}
                    data-action="cad-preview-switch-bg"
                  />
                  <span className="ml-1 text-xs text-muted-foreground">
                    滚轮缩放 · 拖拽平移 · 只读预览
                  </span>
                </div>
                <Button
                  size="sm"
                  variant="primary"
                  icon={<Download />}
                  label="下载施工 CAD (.dxf)"
                  onClick={onDownload}
                  data-slot="cad-preview-download-dxf"
                />
              </div>

              {viewerError ? (
                <div className="p-3">
                  <Banner
                    status="warning"
                    title="在线 CAD 渲染器当前环境受限"
                    description={`${viewerError}。您仍可直接点击右上角下载标准 8 图层 UTF-8 .dxf 文件并用 AutoCAD / 浩辰 CAD 打开。`}
                  />
                </div>
              ) : null}

              <div
                className={cn('relative min-h-0 flex-1', darkCanvas ? 'bg-zinc-950' : 'bg-white')}
              >
                <div
                  ref={hostRef}
                  data-slot="cad-preview-canvas"
                  className="h-full min-h-[340px] w-full [&_.ml-cli-container]:hidden [&_.ml-ex-ui-toolbar-host]:hidden"
                />
                {status === 'loading' ? (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 bg-background/70 text-sm text-muted-foreground">
                    <Loader2 className="size-4 animate-spin" />
                    正在解析 8 图层施工 CAD 图纸…
                  </div>
                ) : null}
              </div>
            </section>
          </div>
        </LayoutContent>
      }
    />
  )
}

export function CadPreviewModal({ result, onClose, onDownload }: Props) {
  const open = result !== null
  return (
    <Dialog
      isOpen={open}
      onOpenChange={(o) => !o && onClose()}
      width="min(96vw, 1140px)"
      maxHeight="90dvh"
      padding={0}
    >
      {result ? <CadPreviewBody result={result} onClose={onClose} onDownload={onDownload} /> : null}
    </Dialog>
  )
}
