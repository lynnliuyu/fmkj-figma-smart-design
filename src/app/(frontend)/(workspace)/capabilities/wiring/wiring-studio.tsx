'use client'

import * as React from 'react'
import {
  ArrowLeft,
  Download,
  FolderOpen,
  ImagePlus,
  Layers,
  Minus,
  Plus,
  Printer,
  RotateCcw,
  RotateCw,
  Trash2,
  Undo2,
  X,
} from 'lucide-react'
import { Button } from '@astryxdesign/core/Button'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { useToast } from '@astryxdesign/core/Toast'

import { PageHeader, WORKBENCH_PAGE_CLASS } from '@/components/page-header'
import { cn } from '@/lib/utils'
import {
  WIRING_ROUTE_MODES,
  WIRING_SYSTEM_META,
  buildSceneFromEeveeProject,
  buildSceneFromUploadedImage,
  computeWiringLayout,
  createDefaultWiringScene,
  rotateWallSide,
  type WallSide,
  type WiringNode,
  type WiringProjectImportSheet,
  type WiringRouteMode,
  type WiringScene,
} from '@/lib/wiring-planner'

import { WiringCanvas, type WiringLayerVisibility, type WiringToolMode } from './wiring-canvas'
import { exportWiringPng } from './wiring-export'
import { WiringSidebar } from './wiring-sidebar'

const WALL_SIDE_OPTIONS: readonly { value: WallSide; label: string }[] = [
  { value: 'top', label: '贴上墙' },
  { value: 'bottom', label: '贴下墙' },
  { value: 'left', label: '贴左墙' },
  { value: 'right', label: '贴右墙' },
  { value: 'center', label: '居中' },
]

const DEFAULT_LAYERS: WiringLayerVisibility = {
  strong: true,
  weak: true,
  water: false,
  roomLabels: true,
  pipeLabels: false,
  trunkHandles: false,
}

const MAX_HISTORY = 30
const MIN_ZOOM = 0.5
const MAX_ZOOM = 3.0

function inferRoomForCoords(scene: WiringScene, x: number, y: number): string {
  if (scene.nodes.length === 0) return '自定义空间'
  let best = scene.nodes[0]!
  let bestDist = Infinity
  for (const n of scene.nodes) {
    const d = Math.hypot(n.x - x, n.y - y)
    if (d < bestDist) {
      bestDist = d
      best = n
    }
  }
  return bestDist <= 220 ? best.room : '自定义空间'
}

export function WiringStudio({ projectSheets }: { projectSheets: WiringProjectImportSheet[] }) {
  const toast = useToast()
  const svgRef = React.useRef<SVGSVGElement>(null)
  const fileInputRef = React.useRef<HTMLInputElement>(null)
  const dragSnapshotRef = React.useRef<WiringScene | null>(null)

  const [scene, setScene] = React.useState<WiringScene>(() => createDefaultWiringScene())
  const [history, setHistory] = React.useState<WiringScene[]>([])
  const [mode, setMode] = React.useState<WiringRouteMode>('sweep')
  const [toolMode, setToolMode] = React.useState<WiringToolMode>('select')
  const [placementSide, setPlacementSide] = React.useState<WallSide>('top')
  const [layers, setLayers] = React.useState<WiringLayerVisibility>(DEFAULT_LAYERS)
  const [selectedConduitId, setSelectedConduitId] = React.useState<string | null>(null)
  const [selectedNodeId, setSelectedNodeId] = React.useState<string | null>(null)
  const [selectedProjectSheetKey, setSelectedProjectSheetKey] = React.useState<string>('')
  const [zoom, setZoom] = React.useState<number>(1)
  const [pan, setPan] = React.useState<{ x: number; y: number }>({ x: 0, y: 0 })
  const [exporting, setExporting] = React.useState<boolean>(false)

  const layout = React.useMemo(() => computeWiringLayout(scene, mode), [scene, mode])

  const selectedConduit = React.useMemo(
    () => layout.conduits.find((c) => c.id === selectedConduitId) ?? null,
    [layout.conduits, selectedConduitId],
  )

  const selectedNode = React.useMemo(
    () => scene.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [scene.nodes, selectedNodeId],
  )

  const referenceWidthMeters = React.useMemo(() => {
    const refW = scene.imageRect?.width ?? scene.width
    return Math.round(((refW * scene.mmPerPx) / 1000) * 10) / 10
  }, [scene.imageRect, scene.width, scene.mmPerPx])

  const pushHistory = React.useCallback((prev: WiringScene) => {
    setHistory((h) => [...h.slice(-(MAX_HISTORY - 1)), prev])
  }, [])

  const applySceneMutation = React.useCallback(
    (updater: (cur: WiringScene) => WiringScene) => {
      setScene((cur) => {
        pushHistory(cur)
        return updater(cur)
      })
    },
    [pushHistory],
  )

  const handleUndo = React.useCallback(() => {
    setHistory((prev) => {
      if (prev.length === 0) return prev
      const last = prev[prev.length - 1]!
      setScene(last)
      setSelectedConduitId(null)
      setSelectedNodeId(null)
      return prev.slice(0, -1)
    })
  }, [])

  const handleResetSample = React.useCallback(() => {
    pushHistory(scene)
    setScene(createDefaultWiringScene())
    setSelectedProjectSheetKey('')
    setSelectedConduitId(null)
    setSelectedNodeId(null)
    setToolMode('select')
    setZoom(1)
    setPan({ x: 0, y: 0 })
  }, [pushHistory, scene])

  const handleAddNode = React.useCallback(
    (system: 'strong' | 'weak' | 'water', x: number, y: number) => {
      const id = `n-${system}-${Date.now().toString(36)}`
      const room = inferRoomForCoords(scene, x, y)
      const kind = system === 'strong' ? 'socket' : system === 'weak' ? 'network' : 'water'
      const label =
        system === 'strong'
          ? `${room}强电点`
          : system === 'weak'
            ? `${room}弱电网口`
            : `${room}给水点`
      const newNode: WiringNode = {
        id,
        system,
        kind,
        label,
        room,
        x,
        y,
        side: system === 'water' ? 'center' : placementSide,
      }
      applySceneMutation((cur) => ({ ...cur, nodes: [...cur.nodes, newNode] }))
      setSelectedNodeId(id)
      setSelectedConduitId(null)
      if (system === 'water' && !layers.water) {
        setLayers((cur) => ({ ...cur, water: true }))
      }
    },
    [applySceneMutation, layers.water, placementSide, scene],
  )

  const handleMoveNode = React.useCallback((id: string, x: number, y: number) => {
    setScene((cur) => {
      if (!dragSnapshotRef.current) dragSnapshotRef.current = cur
      return {
        ...cur,
        nodes: cur.nodes.map((n) => (n.id === id ? { ...n, x, y } : n)),
      }
    })
  }, [])

  const handleMovePanel = React.useCallback((id: string, x: number, y: number) => {
    setScene((cur) => {
      if (!dragSnapshotRef.current) dragSnapshotRef.current = cur
      return {
        ...cur,
        panels: cur.panels.map((p) => (p.id === id ? { ...p, x, y } : p)),
      }
    })
  }, [])

  const handleMoveTrunk = React.useCallback((id: string, x: number, y: number) => {
    setScene((cur) => {
      if (!dragSnapshotRef.current) dragSnapshotRef.current = cur
      return {
        ...cur,
        trunk: cur.trunk.map((t) => (t.id === id ? { ...t, x, y } : t)),
      }
    })
  }, [])

  const handleCommitDrag = React.useCallback(() => {
    if (dragSnapshotRef.current) {
      pushHistory(dragSnapshotRef.current)
      dragSnapshotRef.current = null
    }
  }, [pushHistory])

  const handleChangeSelectedNodeSide = React.useCallback(
    (side: WallSide) => {
      if (!selectedNodeId) return
      applySceneMutation((cur) => ({
        ...cur,
        nodes: cur.nodes.map((n) => (n.id === selectedNodeId ? { ...n, side } : n)),
      }))
    },
    [applySceneMutation, selectedNodeId],
  )

  const handleRotateSelectedNode = React.useCallback(() => {
    if (!selectedNodeId) return
    applySceneMutation((cur) => ({
      ...cur,
      nodes: cur.nodes.map((n) =>
        n.id === selectedNodeId && n.system !== 'water'
          ? { ...n, side: rotateWallSide(n.side) }
          : n,
      ),
    }))
  }, [applySceneMutation, selectedNodeId])

  const handleRotatePlacementSide = React.useCallback(() => {
    setPlacementSide((cur) => rotateWallSide(cur))
  }, [])

  // 快捷键 R：选中非给水底盒时顺时针旋转贴墙朝向；处于强/弱电放点模式时同步旋转待放虚影朝向
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key !== 'r' && e.key !== 'R') return
      const target = e.target as HTMLElement | null
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return
      }
      if (selectedNode && selectedNode.system !== 'water') {
        e.preventDefault()
        handleRotateSelectedNode()
      } else if (toolMode === 'add-strong' || toolMode === 'add-weak') {
        e.preventDefault()
        handleRotatePlacementSide()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [handleRotatePlacementSide, handleRotateSelectedNode, selectedNode, toolMode])

  const handleDeleteSelectedNode = React.useCallback(() => {
    if (!selectedNodeId) return
    applySceneMutation((cur) => ({
      ...cur,
      nodes: cur.nodes.filter((n) => n.id !== selectedNodeId),
    }))
    setSelectedNodeId(null)
  }, [applySceneMutation, selectedNodeId])

  const handleViewportChange = React.useCallback(
    (next: { zoom: number; pan: { x: number; y: number } }) => {
      setZoom(next.zoom)
      setPan(next.pan)
    },
    [],
  )

  const handleUploadFloorplan = React.useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0]
      e.target.value = ''
      if (!file) return
      if (!/^image\/(png|jpeg|jpg|webp)$/i.test(file.type)) {
        toast({ body: '请上传 JPG、PNG 或 WebP 格式的户型底图', type: 'error' })
        return
      }
      if (file.size > 12 * 1024 * 1024) {
        toast({ body: '底图文件请控制在 12 MB 以内', type: 'error' })
        return
      }
      const reader = new FileReader()
      reader.onload = () => {
        const dataUrl = String(reader.result || '')
        if (!dataUrl) return
        const img = new Image()
        img.onload = () => {
          pushHistory(scene)
          setScene(
            buildSceneFromUploadedImage({
              name: file.name,
              dataUrl,
              imageWidth: img.naturalWidth || 1200,
              imageHeight: img.naturalHeight || 900,
              referenceWidthMeters: 11.5,
            }),
          )
          setSelectedProjectSheetKey('')
          setSelectedConduitId(null)
          setSelectedNodeId(null)
          setZoom(1)
          setPan({ x: 0, y: 0 })
          toast({ body: `已导入户型图「${file.name}」，可点选强/弱电盒精确落点` })
        }
        img.onerror = () => toast({ body: '图片解析失败，请更换户型图重试', type: 'error' })
        img.src = dataUrl
      }
      reader.readAsDataURL(file)
    },
    [pushHistory, scene, toast],
  )

  const handleSelectProjectSheet = React.useCallback(
    (sheetKey: string) => {
      setSelectedProjectSheetKey(sheetKey)
      if (!sheetKey) return
      const target = projectSheets.find((s) => `${s.projectId}::${s.sheetId}` === sheetKey)
      if (!target) return
      pushHistory(scene)
      setScene(buildSceneFromEeveeProject(target))
      setSelectedConduitId(null)
      setSelectedNodeId(null)
      setToolMode('select')
      setZoom(1)
      setPan({ x: 0, y: 0 })
      toast({
        body: `已加载「${target.projectName} · ${target.sheetName}」（${target.points.length} 个点位精准对齐）`,
      })
    },
    [projectSheets, pushHistory, scene, toast],
  )

  const handleWidthMetersChange = React.useCallback((raw: string) => {
    const val = Number(raw)
    if (!Number.isFinite(val) || val < 3 || val > 50) return
    setScene((cur) => {
      const refW = cur.imageRect?.width ?? cur.width
      return {
        ...cur,
        mmPerPx: Math.round(((val * 1000) / refW) * 100) / 100,
      }
    })
  }, [])

  const handleOpacityChange = React.useCallback((val: number) => {
    setScene((cur) => ({ ...cur, backgroundOpacity: Math.max(0.2, Math.min(1, val)) }))
  }, [])

  const handleToggleLayer = React.useCallback((key: keyof WiringLayerVisibility) => {
    setLayers((cur) => ({ ...cur, [key]: !cur[key] }))
  }, [])

  const handleExportPng = React.useCallback(async () => {
    if (!svgRef.current || exporting) return
    setExporting(true)
    try {
      await exportWiringPng({ svgEl: svgRef.current, scene, layout })
      toast({ body: '高清 2× 水电布线图 PNG 已导出' })
    } catch (err) {
      toast({
        body: err instanceof Error ? err.message : '导出 PNG 失败，请重试',
        type: 'error',
      })
    } finally {
      setExporting(false)
    }
  }, [exporting, layout, scene, toast])

  const handleRoomRowClick = React.useCallback(
    (circuitIds: string[]) => {
      if (circuitIds.length === 0) return
      const currentIdx = selectedConduitId ? circuitIds.indexOf(selectedConduitId) : -1
      const nextId =
        currentIdx >= 0 && currentIdx + 1 < circuitIds.length
          ? circuitIds[currentIdx + 1]!
          : circuitIds[0]!
      setSelectedNodeId(null)
      setSelectedConduitId(nextId)
    },
    [selectedConduitId],
  )

  const est = layout.estimate
  const modeMeta = WIRING_ROUTE_MODES.find((m) => m.value === mode)!

  return (
    <section
      data-slot="wiring-studio"
      className={cn(WORKBENCH_PAGE_CLASS, 'min-w-0 gap-3 pb-6 print:max-w-none print:p-0')}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={handleUploadFloorplan}
      />

      <div className="print:hidden">
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2 w-fit text-muted-foreground"
          href="/capabilities/tools"
          icon={<ArrowLeft />}
          label="返回实用小工具"
        />
      </div>

      <div className="print:hidden">
        <PageHeader
          title="水电布线图"
          description={`${scene.title} · ${modeMeta.label}（${modeMeta.badge}）· 强弱电大弯活线平行成束布管`}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => window.print()}
                icon={<Printer />}
                label="打印"
              />
              <Button
                variant="primary"
                size="sm"
                onClick={handleExportPng}
                isDisabled={exporting}
                icon={<Download />}
                label={exporting ? '导出中…' : '导出 2× PNG'}
              />
            </div>
          }
        />
      </div>

      {/* 打印抬头（仅打印时可见） */}
      <div className="hidden items-baseline justify-between border-b border-border pb-3 print:mb-4 print:flex">
        <div>
          <h1 className="text-lg font-semibold text-foreground">{scene.title}</h1>
          <p className="text-xs text-muted-foreground">
            工艺模式：{modeMeta.label} · 强电红管 {est.strongPipeMeters.toFixed(1)}m · 弱电蓝管{' '}
            {est.weakPipeMeters.toFixed(1)}m · 强/弱底盒 {est.strongBoxCount}/{est.weakBoxCount} 个
          </p>
        </div>
        <span className="text-xs text-muted-foreground">繁梦空间 · 水电布线规划</span>
      </div>

      {/* 主舞台在左、实时工程量与控台在右 */}
      <div className="grid w-full min-w-0 grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(20rem,22rem)] print:block">
        {/* 左侧：水电布线交互主舞台 */}
        <section
          aria-label="水电布线图主画布"
          data-slot="wiring-stage"
          className="min-w-0 overflow-hidden rounded-2xl bg-card shadow-xs ring-1 ring-border print:rounded-none print:shadow-none print:ring-0"
        >
          {/* 顶栏：工艺模式切换 + 底图来源 */}
          <header className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border/70 px-3.5 py-2 sm:px-4 print:hidden">
            <SegmentedControl
              label="布管工艺模式"
              value={mode}
              onChange={(val) => setMode(val as WiringRouteMode)}
              size="sm"
              layout="hug"
            >
              <SegmentedControlItem value="sweep" label="活线大弯（点对点）" />
              <SegmentedControlItem value="orthogonal" label="横平竖直（标准）" />
            </SegmentedControl>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleResetSample}
                className={cn(
                  'inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors',
                  scene.floorplanKind === 'sample'
                    ? 'bg-foreground text-background'
                    : 'bg-muted/70 text-foreground hover:bg-muted',
                )}
              >
                <Layers className="size-3.5" />
                样板三居
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className={cn(
                  'inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors',
                  scene.floorplanKind === 'upload'
                    ? 'bg-foreground text-background'
                    : 'bg-muted/70 text-foreground hover:bg-muted',
                )}
              >
                <ImagePlus className="size-3.5" />
                上传户型图
              </button>

              {projectSheets.length > 0 ? (
                <label className="relative inline-flex items-center">
                  <FolderOpen
                    aria-hidden="true"
                    className="pointer-events-none absolute left-2.5 size-3.5 text-muted-foreground"
                  />
                  <select
                    aria-label="从已有 Eevee 项目导入户型与点位"
                    value={selectedProjectSheetKey}
                    onChange={(e) => handleSelectProjectSheet(e.target.value)}
                    className="h-8 max-w-[196px] appearance-none truncate rounded-lg border border-border bg-background pr-6 pl-7 text-xs font-medium text-foreground transition-colors hover:border-border-strong focus-visible:outline-none"
                  >
                    <option value="">从项目导入…</option>
                    {projectSheets.map((s) => {
                      const key = `${s.projectId}::${s.sheetId}`
                      return (
                        <option key={key} value={key}>
                          {s.projectName} · {s.sheetName}（{s.points.length}点）
                        </option>
                      )
                    })}
                  </select>
                </label>
              ) : null}
            </div>
          </header>

          {/* 图层筛选与画布缩放快捷条 */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 bg-muted/25 px-3.5 py-1.5 sm:px-4 print:hidden">
            <div
              className="flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label="系统图层筛选"
            >
              {(
                [
                  { key: 'strong', label: '强电红管', color: WIRING_SYSTEM_META.strong.color },
                  { key: 'weak', label: '弱电蓝管', color: WIRING_SYSTEM_META.weak.color },
                  { key: 'water', label: '给水冷热', color: WIRING_SYSTEM_META.water.color },
                  { key: 'roomLabels', label: '房间名' },
                  { key: 'pipeLabels', label: '长度标注' },
                  { key: 'trunkHandles', label: '走廊拐点' },
                ] as const
              ).map((item) => {
                const active = layers[item.key]
                return (
                  <button
                    key={item.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => handleToggleLayer(item.key)}
                    className={cn(
                      'inline-flex h-6.5 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-medium transition-colors',
                      active
                        ? 'bg-background text-foreground shadow-2xs ring-1 ring-border'
                        : 'text-muted-foreground hover:bg-background/60 hover:text-foreground',
                    )}
                  >
                    {'color' in item ? (
                      <span
                        aria-hidden="true"
                        className="size-2 rounded-full"
                        style={{
                          backgroundColor: item.color,
                          opacity: active ? 1 : 0.35,
                        }}
                      />
                    ) : null}
                    {item.label}
                  </button>
                )
              })}
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="缩小画布"
                onClick={() =>
                  setZoom((z) => Math.max(MIN_ZOOM, Math.round((z - 0.15) * 100) / 100))
                }
                className="inline-flex size-6.5 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
              >
                <Minus className="size-3.5" />
              </button>
              <button
                type="button"
                aria-label="重置缩放与视角"
                onClick={() => {
                  setZoom(1)
                  setPan({ x: 0, y: 0 })
                }}
                className="inline-flex h-6.5 min-w-11 items-center justify-center rounded-md px-1.5 font-mono text-[11px] tabular-nums text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
              >
                {Math.round(zoom * 100)}%
              </button>
              <button
                type="button"
                aria-label="放大画布"
                onClick={() =>
                  setZoom((z) => Math.min(MAX_ZOOM, Math.round((z + 0.15) * 100) / 100))
                }
                className="inline-flex size-6.5 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
              >
                <Plus className="size-3.5" />
              </button>
              <span aria-hidden="true" className="mx-1 h-3.5 w-px bg-border" />
              <button
                type="button"
                aria-label="撤销上一步"
                disabled={history.length === 0}
                onClick={handleUndo}
                className="inline-flex h-6.5 items-center gap-1 rounded-md px-2 text-[11px] text-muted-foreground transition-colors hover:bg-background hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
              >
                <Undo2 className="size-3" />
                撤销
              </button>
              <button
                type="button"
                aria-label="重置样板"
                onClick={handleResetSample}
                className="inline-flex h-6.5 items-center gap-1 rounded-md px-2 text-[11px] text-muted-foreground transition-colors hover:bg-background hover:text-foreground"
              >
                <RotateCcw className="size-3" />
                重置
              </button>
            </div>
          </div>

          {/* 实时布管矢量画布 */}
          <WiringCanvas
            svgRef={svgRef}
            scene={scene}
            layout={layout}
            layers={layers}
            toolMode={toolMode}
            placementSide={placementSide}
            zoom={zoom}
            pan={pan}
            selectedConduitId={selectedConduitId}
            selectedNodeId={selectedNodeId}
            onPanChange={setPan}
            onZoomChange={setZoom}
            onViewportChange={handleViewportChange}
            onSelectConduit={setSelectedConduitId}
            onSelectNode={setSelectedNodeId}
            onAddNode={handleAddNode}
            onMoveNode={handleMoveNode}
            onMovePanel={handleMovePanel}
            onMoveTrunk={handleMoveTrunk}
            onCommitDrag={handleCommitDrag}
          />

          {/* 底部上下文检验栏：高亮回路 / 选中底盒编辑 / 轻量操作提示 */}
          <footer
            data-slot="wiring-inspector-bar"
            className="flex min-h-10 flex-wrap items-center justify-between gap-2 border-t border-border/70 bg-card px-4 py-2 text-xs print:hidden"
          >
            {selectedConduit ? (
              <>
                <div className="flex flex-wrap items-center gap-2.5">
                  <span
                    className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 font-medium text-white"
                    style={{ backgroundColor: WIRING_SYSTEM_META[selectedConduit.system].color }}
                  >
                    {WIRING_SYSTEM_META[selectedConduit.system].shortLabel} ·{' '}
                    {selectedConduit.pipeSpec}
                  </span>
                  <span className="font-medium text-foreground">
                    {selectedConduit.room} · {selectedConduit.label}
                  </span>
                  <span className="font-mono tabular-nums text-muted-foreground">
                    管长{' '}
                    <strong className="text-foreground">
                      {selectedConduit.lengthMeters.toFixed(1)} m
                    </strong>
                  </span>
                  {selectedConduit.wireMeters > 0 ? (
                    <span className="font-mono tabular-nums text-muted-foreground">
                      穿线约{' '}
                      <strong className="text-foreground">
                        {selectedConduit.wireMeters.toFixed(1)} m
                      </strong>
                    </span>
                  ) : null}
                  <span className="font-mono tabular-nums text-muted-foreground">
                    {selectedConduit.bendCount} 弯 · {selectedConduit.nodeIds.length} 底盒
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedConduitId(null)}
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  <X className="size-3.5" />
                  取消高亮
                </button>
              </>
            ) : selectedNode ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium text-white"
                    style={{ backgroundColor: WIRING_SYSTEM_META[selectedNode.system].color }}
                  >
                    {WIRING_SYSTEM_META[selectedNode.system].shortLabel}底盒
                  </span>
                  <span className="font-medium text-foreground">
                    {selectedNode.room} · {selectedNode.label}
                  </span>
                  {selectedNode.system !== 'water' ? (
                    <div
                      className="ml-1 flex flex-wrap items-center gap-1"
                      role="group"
                      aria-label="底盒贴墙方向"
                    >
                      {WALL_SIDE_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => handleChangeSelectedNodeSide(opt.value)}
                          className={cn(
                            'rounded px-1.5 py-0.5 text-[11px] transition-colors',
                            selectedNode.side === opt.value
                              ? 'bg-foreground text-background'
                              : 'bg-muted text-muted-foreground hover:text-foreground',
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                      <button
                        type="button"
                        data-slot="wiring-rotate-node-btn"
                        onClick={handleRotateSelectedNode}
                        title="顺时针旋转底盒朝向（快捷键 R）"
                        className="ml-0.5 inline-flex items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 text-[11px] font-medium text-foreground transition-colors hover:bg-muted"
                      >
                        <RotateCw className="size-3" />
                        旋转 (R)
                      </button>
                    </div>
                  ) : null}
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleDeleteSelectedNode}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-destructive transition-colors hover:bg-destructive/10"
                  >
                    <Trash2 className="size-3.5" />
                    删除点位
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedNodeId(null)}
                    className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>
              </>
            ) : (
              <p className="text-muted-foreground">
                点击红 / 蓝管线高亮回路 · 滚轮以光标为中心缩放 · 选中底盒按 R 旋转贴墙朝向 · Alt +
                拖动平移
              </p>
            )}
          </footer>
        </section>

        <WiringSidebar
          scene={scene}
          layout={layout}
          layers={layers}
          toolMode={toolMode}
          placementSide={placementSide}
          selectedConduitId={selectedConduitId}
          referenceWidthMeters={referenceWidthMeters}
          onToolModeChange={setToolMode}
          onRotatePlacementSide={handleRotatePlacementSide}
          onWidthMetersChange={handleWidthMetersChange}
          onOpacityChange={handleOpacityChange}
          onRoomRowClick={handleRoomRowClick}
        />
      </div>
    </section>
  )
}
