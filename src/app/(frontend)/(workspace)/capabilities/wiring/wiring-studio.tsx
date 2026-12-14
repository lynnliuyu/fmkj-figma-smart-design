'use client'

import * as React from 'react'
import {
  ArrowLeft,
  Download,
  FolderOpen,
  ImagePlus,
  Layers,
  Minus,
  MousePointer2,
  Plus,
  Printer,
  RotateCcw,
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
  type WallSide,
  type WiringNode,
  type WiringProjectImportSheet,
  type WiringRouteMode,
  type WiringScene,
} from '@/lib/wiring-planner'

import { WiringCanvas, type WiringLayerVisibility, type WiringToolMode } from './wiring-canvas'
import { exportWiringPng } from './wiring-export'

const WALL_SIDE_OPTIONS: readonly { value: WallSide; label: string }[] = [
  { value: 'top', label: '贴上墙' },
  { value: 'bottom', label: '贴下墙' },
  { value: 'left', label: '贴左墙' },
  { value: 'right', label: '贴右墙' },
  { value: 'center', label: '居中' },
]

const PLACEMENT_TOOLS: readonly {
  mode: WiringToolMode
  label: string
  dotColor?: string
  hint: string
}[] = [
  { mode: 'select', label: '选择 / 拖动', hint: '点选回路或拖动底盒与走廊拐点' },
  {
    mode: 'add-strong',
    label: '强电红盒',
    dotColor: '#DC2626',
    hint: '点击平面添加强电底盒并自动布红管',
  },
  {
    mode: 'add-weak',
    label: '弱电蓝盒',
    dotColor: '#2563EB',
    hint: '点击平面添加弱电网口并自动布蓝管',
  },
  { mode: 'add-water', label: '给水点', dotColor: '#0284C7', hint: '点击平面添加冷热水点位' },
  {
    mode: 'place-strong-panel',
    label: '定位强电箱',
    dotColor: '#DC2626',
    hint: '点击平面重设强电箱位置',
  },
  {
    mode: 'place-weak-panel',
    label: '定位弱电箱',
    dotColor: '#2563EB',
    hint: '点击平面重设弱电箱位置',
  },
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

  const referenceWidthMeters = React.useMemo(
    () => Math.round(((scene.width * scene.mmPerPx) / 1000) * 10) / 10,
    [scene.width, scene.mmPerPx],
  )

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
        side: system === 'water' ? 'center' : 'top',
      }
      applySceneMutation((cur) => ({ ...cur, nodes: [...cur.nodes, newNode] }))
      setSelectedNodeId(id)
      setSelectedConduitId(null)
      if (system === 'water' && !layers.water) {
        setLayers((cur) => ({ ...cur, water: true }))
      }
    },
    [applySceneMutation, layers.water, scene],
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

  const handleDeleteSelectedNode = React.useCallback(() => {
    if (!selectedNodeId) return
    applySceneMutation((cur) => ({
      ...cur,
      nodes: cur.nodes.filter((n) => n.id !== selectedNodeId),
    }))
    setSelectedNodeId(null)
  }, [applySceneMutation, selectedNodeId])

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
          toast({ body: `已导入户型图「${file.name}」，可点选强/弱电盒继续布点` })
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
        body: `已加载「${target.projectName} · ${target.sheetName}」（${target.points.length} 个点位自动分强弱电）`,
      })
    },
    [projectSheets, pushHistory, scene, toast],
  )

  const handleWidthMetersChange = React.useCallback((raw: string) => {
    const val = Number(raw)
    if (!Number.isFinite(val) || val < 3 || val > 50) return
    setScene((cur) => ({
      ...cur,
      mmPerPx: Math.round(((val * 1000) / cur.width) * 100) / 100,
    }))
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
      className={cn(WORKBENCH_PAGE_CLASS, 'min-w-0 gap-3.5 pb-6 print:max-w-none print:p-0')}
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
          <header className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border/70 px-3.5 py-2.5 sm:px-4 print:hidden">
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
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/50 bg-muted/25 px-3.5 py-2 sm:px-4 print:hidden">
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
                onClick={() => setZoom((z) => Math.max(0.6, Math.round((z - 0.15) * 100) / 100))}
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
                onClick={() => setZoom((z) => Math.min(2.2, Math.round((z + 0.15) * 100) / 100))}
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
            zoom={zoom}
            pan={pan}
            selectedConduitId={selectedConduitId}
            selectedNodeId={selectedNodeId}
            onPanChange={setPan}
            onZoomChange={setZoom}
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
            className="flex min-h-11 flex-wrap items-center justify-between gap-2 border-t border-border/70 bg-card px-4 py-2 text-xs print:hidden"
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
                      className="ml-1 flex items-center gap-1"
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
                点击任意红 / 蓝管线可高亮查看回路与米数 ·
                拖动底盒、电箱或开启「走廊拐点」实时重算平行管束 · Alt + 拖动可平移画布
              </p>
            )}
          </footer>
        </section>

        {/* 右侧：实时工程量估算 + 画布工具 + 按空间明细 */}
        <aside
          aria-label="水电工程量估算与控制面板"
          className="flex min-w-0 flex-col gap-3.5 print:mt-4 print:grid print:grid-cols-2 print:gap-4"
        >
          {/* 卡片 1：实时工程量清单 */}
          <section
            data-slot="wiring-estimate-card"
            className="rounded-2xl bg-card p-4 shadow-xs ring-1 ring-border"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold tracking-tight text-foreground">
                实时工程量估算
              </h2>
              {est.savedMetersVsOther > 0 ? (
                <span
                  data-slot="wiring-savings-pill"
                  className="rounded-full bg-emerald-500/12 px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-emerald-700 dark:text-emerald-400"
                >
                  较横平竖直省 {est.savedMetersVsOther.toFixed(1)}m（-{est.savedPercentVsOther}%）
                </span>
              ) : est.savedMetersVsOther < 0 ? (
                <span
                  data-slot="wiring-savings-pill"
                  className="rounded-full bg-amber-500/12 px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-amber-700 dark:text-amber-400"
                >
                  较活线大弯多 {Math.abs(est.savedMetersVsOther).toFixed(1)}m
                </span>
              ) : null}
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2.5">
              <div className="rounded-xl bg-muted/45 p-3 ring-1 ring-border/50">
                <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <span className="size-2 rounded-full bg-[#DC2626]" />
                  强电 PVC 管
                </div>
                <div
                  data-slot="metric-strong-meters"
                  className="mt-1 font-mono text-xl font-semibold tracking-tight tabular-nums text-foreground"
                >
                  {est.strongPipeMeters.toFixed(1)}
                  <span className="ml-0.5 text-xs font-normal text-muted-foreground">m</span>
                </div>
              </div>

              <div className="rounded-xl bg-muted/45 p-3 ring-1 ring-border/50">
                <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <span className="size-2 rounded-full bg-[#2563EB]" />
                  弱电 PVC 管
                </div>
                <div
                  data-slot="metric-weak-meters"
                  className="mt-1 font-mono text-xl font-semibold tracking-tight tabular-nums text-foreground"
                >
                  {est.weakPipeMeters.toFixed(1)}
                  <span className="ml-0.5 text-xs font-normal text-muted-foreground">m</span>
                </div>
              </div>

              <div className="rounded-xl bg-muted/45 p-3 ring-1 ring-border/50">
                <div className="text-[11px] text-muted-foreground">预估穿线总长</div>
                <div
                  data-slot="metric-wire-meters"
                  className="mt-1 font-mono text-lg font-semibold tracking-tight tabular-nums text-foreground"
                >
                  {Math.round(est.strongWireMeters + est.weakWireMeters)}
                  <span className="ml-0.5 text-xs font-normal text-muted-foreground">m</span>
                </div>
                <div className="mt-0.5 text-[10px] text-muted-foreground">强电×3芯 · 弱电×1.08</div>
              </div>

              <div className="rounded-xl bg-muted/45 p-3 ring-1 ring-border/50">
                <div className="text-[11px] text-muted-foreground">强 / 弱底盒</div>
                <div
                  data-slot="metric-box-count"
                  className="mt-1 font-mono text-lg font-semibold tracking-tight tabular-nums text-foreground"
                >
                  {est.strongBoxCount}
                  <span className="mx-1 text-xs font-normal text-muted-foreground">/</span>
                  {est.weakBoxCount}
                  <span className="ml-0.5 text-xs font-normal text-muted-foreground">个</span>
                </div>
                <div className="mt-0.5 text-[10px] text-muted-foreground">
                  共 {est.circuitCount} 条独立回路
                </div>
              </div>
            </div>

            {layers.water && est.waterPointCount > 0 ? (
              <div className="mt-2.5 flex items-center justify-between rounded-lg bg-[#0284C7]/8 px-3 py-2 text-xs">
                <span className="flex items-center gap-1.5 text-foreground">
                  <span className="size-2 rounded-full bg-[#0284C7]" />
                  给水冷热管（PPR-25）
                </span>
                <span className="font-mono font-semibold tabular-nums text-foreground">
                  {est.waterPipeMeters.toFixed(1)} m · {est.waterPointCount} 点
                </span>
              </div>
            ) : null}
          </section>

          {/* 卡片 2：布点工具与底图校准 */}
          <section
            data-slot="wiring-tools-card"
            className="rounded-2xl bg-card p-4 shadow-xs ring-1 ring-border print:hidden"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold tracking-tight text-foreground">布点工具</h2>
              <span className="text-[11px] text-muted-foreground">
                {toolMode === 'select' ? '拖拽编辑中' : '点击画布落点'}
              </span>
            </div>

            <div className="mt-2.5 grid grid-cols-2 gap-1.5">
              {PLACEMENT_TOOLS.map((t) => {
                const active = toolMode === t.mode
                return (
                  <button
                    key={t.mode}
                    type="button"
                    title={t.hint}
                    aria-pressed={active}
                    onClick={() => setToolMode(t.mode)}
                    className={cn(
                      'flex h-8.5 items-center gap-2 rounded-lg px-2.5 text-xs font-medium transition-colors',
                      active
                        ? 'bg-foreground text-background shadow-2xs'
                        : 'bg-muted/60 text-foreground hover:bg-muted',
                    )}
                  >
                    {t.dotColor ? (
                      <span
                        aria-hidden="true"
                        className="size-2.5 shrink-0 rounded-full ring-1 ring-white/60"
                        style={{ backgroundColor: t.dotColor }}
                      />
                    ) : (
                      <MousePointer2 className="size-3.5 shrink-0" />
                    )}
                    <span className="truncate">{t.label}</span>
                  </button>
                )
              })}
            </div>

            {/* 比例尺与底图透明度 */}
            <div className="mt-3.5 space-y-2.5 border-t border-border/60 pt-3">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="wiring-ref-width" className="text-xs text-muted-foreground">
                  参考总宽（米）
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    id="wiring-ref-width"
                    type="number"
                    min={3}
                    max={50}
                    step={0.5}
                    value={referenceWidthMeters}
                    onChange={(e) => handleWidthMetersChange(e.target.value)}
                    className="h-7 w-20 rounded-md border border-input bg-background px-2 text-right font-mono text-xs tabular-nums text-foreground focus-visible:outline-none"
                  />
                  <span className="text-[11px] text-muted-foreground">m</span>
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <label htmlFor="wiring-bg-opacity" className="text-muted-foreground">
                    底图透明度
                  </label>
                  <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                    {Math.round(scene.backgroundOpacity * 100)}%
                  </span>
                </div>
                <input
                  id="wiring-bg-opacity"
                  type="range"
                  min={25}
                  max={100}
                  step={5}
                  value={Math.round(scene.backgroundOpacity * 100)}
                  onChange={(e) => handleOpacityChange(Number(e.target.value) / 100)}
                  className="h-1.5 w-full cursor-pointer accent-foreground"
                />
              </div>
            </div>
          </section>

          {/* 卡片 3：按空间分组明细（点击联动高亮对应回路） */}
          <section
            data-slot="wiring-room-breakdown"
            className="rounded-2xl bg-card p-4 shadow-xs ring-1 ring-border"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold tracking-tight text-foreground">按空间明细</h2>
              <span className="text-[11px] text-muted-foreground">点击空间高亮回路</span>
            </div>

            <div className="mt-2.5 max-h-[280px] divide-y divide-border/50 overflow-y-auto pr-1">
              {est.byRoom.map((row) => {
                const isHighlighted =
                  selectedConduitId !== null && row.circuitIds.includes(selectedConduitId)
                return (
                  <button
                    key={row.room}
                    type="button"
                    onClick={() => handleRoomRowClick(row.circuitIds)}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 rounded-lg px-2 py-2 text-left transition-colors',
                      isHighlighted
                        ? 'bg-muted text-foreground'
                        : 'hover:bg-muted/50 text-foreground',
                    )}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium">{row.room}</div>
                      <div className="mt-0.5 flex items-center gap-2 text-[11px] text-muted-foreground">
                        {row.strongBoxes > 0 ? (
                          <span className="inline-flex items-center gap-1">
                            <span className="size-1.5 rounded-full bg-[#DC2626]" />
                            {row.strongBoxes}盒
                          </span>
                        ) : null}
                        {row.weakBoxes > 0 ? (
                          <span className="inline-flex items-center gap-1">
                            <span className="size-1.5 rounded-full bg-[#2563EB]" />
                            {row.weakBoxes}盒
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <div className="shrink-0 text-right font-mono text-xs tabular-nums">
                      {row.strongMeters > 0 ? (
                        <div className="text-[#DC2626] dark:text-red-400">
                          {row.strongMeters.toFixed(1)}m
                        </div>
                      ) : null}
                      {row.weakMeters > 0 ? (
                        <div className="text-[#2563EB] dark:text-blue-400">
                          {row.weakMeters.toFixed(1)}m
                        </div>
                      ) : null}
                    </div>
                  </button>
                )
              })}
            </div>
          </section>
        </aside>
      </div>
    </section>
  )
}
