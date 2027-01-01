'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTheme } from 'next-themes'
import { useWorkspaceChrome } from '@/components/workspace-chrome'
import { type CanvasContext } from '@/board/canvas/board-canvas'
import { useViewSettings, type ViewSettingsPatch } from '@/board/canvas/use-view-settings'
import { fromDeg } from '@/board/core/geometry'
import { useBoardHistory } from '@/board/core/history'
import { buildDefaultWallStripPath, isLightStripSymbol } from '@/board/core/light-strip-path'
import { areasOf, removeObjects, rotateSymbols, sheetAt, sheetsOf } from '@/board/core/ops'
import type { BoardFile, BoardTool, Box, SheetObj, SymbolTemplate, Vec } from '@/board/core/types'
import { toScene } from '@/board/core/viewport'
import { smartHomePack } from '@/board/packs/smart-home'
import { analyzeDoc, decodeScene } from '@/board/packs/smart-home/codec'
import {
  changePointType,
  cloneObjects,
  createArea,
  createPoint,
  createSheet,
  removeSheet,
  updateArea as updateAreaOp,
  updateSheet,
} from '@/board/packs/smart-home/ops'
import { deviceTypeLabel } from '@/lib/device-types'
import { FLOORPLAN_STANDARDIZE_DEFAULT_COST } from '@/lib/floorplan-backdrop'
import { FLOORPLAN_SMART_POINTS_DEFAULT_COST } from '@/lib/point-map-smart-vision-core'
import { type ProjectDefaults } from '@/lib/point-map-items'
import { BLANK_SHEET_FILE_ID, BLANK_SHEET_URL } from '@/lib/point-markers'
import { inferScopeFromTitle, inPointScope, type PointScope } from '@/lib/point-scopes'
import { type StoredScene } from '@/lib/point-scene'
import { sceneDimensionsFromPixels } from '@/lib/sheet-spec'
import { cn } from '@/lib/utils'
import { createQuoteFromProject } from '../quotes/actions'
import { PointMapCanvasPane } from './editor-canvas-pane'
import { PointMapDialogs } from './editor-dialogs'
import { PointMapInspector } from './editor-inspector'
import { buildPointMapIndex } from './editor-index'
import {
  deviceTpl,
  type PanelTab,
  type PointMapPlugins,
  type ProjectQuoteSummary,
} from './editor-model'
import { type CanvasContextMenuTarget, type PointProduct } from './editor-panels'
import { PointMapStatusBar } from './editor-status-bar'
import { PointMapToolbar } from './editor-toolbar'
import { PointMapToastViewport, usePointMapToast } from './point-map-toast'
import { rescaleSheetToAspect } from './sheet-aspect'
import { SheetCropper } from './sheet-cropper'
import { usePointMapAudit } from './use-point-map-audit'
import { usePointMapIo } from './use-point-map-io'
import { usePointMapSession } from './use-point-map-session'
import {
  usePointMapShortcuts,
  usePointMapViewport,
  type InitialFocus,
} from './use-point-map-viewport'

export type { PointMapPlugins } from './editor-model'
export type { PointProduct } from './editor-panels'

const pack = smartHomePack
const EMPTY_SELECTION = new Set<string>()

type PointMapEditorProps = {
  projectId: string
  projectName: string
  platform: string | null
  initialScene: StoredScene
  serverUpdatedAt?: string | null
  serverRevision: string
  warnings: string[]
  needsSave: boolean
  products: PointProduct[]
  initialDefaults: ProjectDefaults
  quotes?: ProjectQuoteSummary[]
  initialFocus?: InitialFocus
  readOnly: boolean
  /** 项目是否已生成任意楼层 3D 白模壳 */
  hasTwin3d?: boolean
  /** 可选：项目已有 3D 白模壳（启用 3D 几何 + 规范双模式点位体检） */
  twin3d?: unknown
  plugins: PointMapPlugins
  /** 「AI 对话侧栏（高级）」插件是否开启：决定 AI 精装彩平弹窗是否可用 */
  aiCopilot?: boolean
  /** 单次「规范复刻」消耗的积分定额（默认 2） */
  standardizeCost?: number
  /** 单次「AI 视觉智能生成点位」消耗的积分定额（默认 2，0 为免费） */
  smartPointsCost?: number
}

export function PointMapEditor(props: PointMapEditorProps) {
  return (
    <PointMapToastViewport>
      <PointMapEditorInner {...props} />
    </PointMapToastViewport>
  )
}

function PointMapEditorInner({
  projectId,
  projectName,
  platform,
  initialScene,
  serverUpdatedAt = null,
  serverRevision,
  warnings,
  needsSave,
  products,
  initialDefaults,
  quotes = [],
  initialFocus,
  readOnly,
  hasTwin3d = false,
  twin3d = null,
  plugins,
  aiCopilot = false,
  standardizeCost = FLOORPLAN_STANDARDIZE_DEFAULT_COST,
  smartPointsCost = FLOORPLAN_SMART_POINTS_DEFAULT_COST,
}: PointMapEditorProps) {
  const dwgEnabled = plugins.dwg
  const { resolvedTheme } = useTheme()
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  const { sidebarCollapsed, setSidebarCollapsed, activeRightPanel } = useWorkspaceChrome()
  const showToast = usePointMapToast()
  const board = useBoardHistory(() => decodeScene(initialScene))
  const { doc, commit } = board
  const [files, setFiles] = useState<Record<string, BoardFile>>(() => ({ ...initialScene.files }))
  const filesRef = useRef(files)
  filesRef.current = files
  const [view, setView] = useViewSettings()
  const [selection, setSelection] = useState<Set<string>>(() => new Set())
  const [tool, setTool] = useState<BoardTool>('select')
  const [armed, setArmed] = useState<SymbolTemplate | null>(null)
  const [mobilePlaceOpen, setMobilePlaceOpen] = useState(false)
  const [ctxMenu, setCtxMenu] = useState<CanvasContextMenuTarget | null>(null)
  const [cropFile, setCropFile] = useState<File | null>(null)
  const [defaults, setDefaults] = useState<ProjectDefaults>(initialDefaults)
  const [converting, setConverting] = useState(false)
  const [notices, setNotices] = useState<string[]>(warnings)
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [tab, setTab] = useState<PanelTab>(readOnly ? 'summary' : 'devices')
  const [calib, setCalib] = useState<{ sheetId: string; units: number; value: string } | null>(null)
  const editorRootRef = useRef<HTMLDivElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const dwgInput = useRef<HTMLInputElement>(null)
  const jsonInput = useRef<HTMLInputElement>(null)

  const activeQuote = useMemo(
    () =>
      (initialFocus?.quoteId ? quotes.find((q) => q.id === initialFocus.quoteId) : undefined) ??
      quotes[0] ??
      null,
    [quotes, initialFocus?.quoteId],
  )
  /** 显示范围：只看开关等。只改画面显示，不改图纸数据 */
  const [scope, setScope] = useState<PointScope>(
    () => initialFocus?.scope ?? (activeQuote ? inferScopeFromTitle(activeQuote.title) : 'all'),
  )

  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products])
  /** 产品照片查表：只有「实拍」图标风格用它，下架产品也保留照片（旧点位照常显示） */
  const productImage = useCallback(
    (id: string) => productById.get(id)?.image ?? null,
    [productById],
  )

  const snap = useMemo(() => analyzeDoc(doc, files), [doc, files])
  const snapIndex = useMemo(() => buildPointMapIndex(doc, snap), [doc, snap])
  const sheetObjs = useMemo(() => sheetsOf(doc), [doc])
  const hidden = useMemo(() => {
    const set = new Set<string>()
    if (scope !== 'all')
      for (const p of snap.points) if (!inPointScope(p.deviceType, scope)) set.add(p.id)
    return set
  }, [snap.points, scope])
  const scopedPoints = useMemo(
    () => snap.points.filter((p) => inPointScope(p.deviceType, scope)),
    [snap.points, scope],
  )
  const missingSheets = useMemo(() => snap.sheets.filter((s) => s.missing).length, [snap.sheets])
  const hasRealFloorplan = useMemo(
    () =>
      snap.sheets.some(
        (s) =>
          !s.missing &&
          Boolean(s.url) &&
          s.url !== BLANK_SHEET_URL &&
          s.fileId !== BLANK_SHEET_FILE_ID,
      ),
    [snap.sheets],
  )
  const canPromptTwin3d = Boolean(
    !readOnly && plugins.twin3d && !hasTwin3d && hasRealFloorplan && snap.points.length >= 1,
  )

  // 画布页默认收起左侧导航；离开时恢复
  const chromeRef = useRef({ sidebarCollapsed, setSidebarCollapsed })
  chromeRef.current = { sidebarCollapsed, setSidebarCollapsed }
  useEffect(() => {
    const wasExpanded = !chromeRef.current.sidebarCollapsed
    if (wasExpanded) chromeRef.current.setSidebarCollapsed(true)
    return () => {
      if (wasExpanded) chromeRef.current.setSidebarCollapsed(false)
    }
  }, [])

  const vp = usePointMapViewport({
    board,
    sheetObjs,
    files,
    rulers: view.rulers,
    initialFocus,
    selection,
    setSelection,
    editorRootRef,
  })

  const session = usePointMapSession({
    projectId,
    initialScene,
    serverUpdatedAt,
    serverRevision,
    needsSave,
    readOnly,
    scope,
    aiCopilot,
    standardizeCost,
    initialAction: initialFocus?.action,
    cropFile,
    board,
    files,
    filesRef,
    setFiles,
    setSelection,
    setDefaults,
    fitSheet: vp.fitSheet,
    activeSheet: vp.activeSheet,
    activeSheetId: vp.activeSheetId,
    sheetCount: snap.sheets.length,
    scopedPointCount: scopedPoints.length,
    quotesCount: quotes.length,
    showToast,
  })

  const { fitSheet, sizeRef, viewportRef, activeSheet } = vp
  const { uploadImage, saveRef, setStandardizeBannerSheet, openLinkedPage } = session
  const isOriginalReferenceView = Boolean(
    session.activeBackdrop?.standardizedImageUrl &&
    session.activeBackdrop.activeBackdrop === 'original' &&
    session.activeBackdrop.wallAligned !== true,
  )
  const healedSheetKeysRef = useRef<Set<string>>(new Set())
  const healTimersRef = useRef<number[]>([])

  useEffect(
    () => () => {
      for (const id of healTimersRef.current) window.clearTimeout(id)
      healTimersRef.current = []
    },
    [],
  )

  // 自动核查并等比校正存量被拉扁/拉伸的图纸（按原图真实 naturalWidth/naturalHeight 映射点位与区域，rx/ry 零漂移）
  useEffect(() => {
    if (typeof Image === 'undefined') return
    let cancelled = false
    for (const sheet of sheetObjs) {
      if (!sheet.fileId || sheet.fileId === BLANK_SHEET_FILE_ID) continue
      const url = files[sheet.fileId]?.dataURL
      if (!url || url === BLANK_SHEET_URL) continue
      const key = `${sheet.sheetId}:${url}`
      if (healedSheetKeysRef.current.has(key)) continue
      const img = new Image()
      img.onload = () => {
        if (cancelled || !(img.naturalWidth > 0) || !(img.naturalHeight > 0)) return
        healedSheetKeysRef.current.add(key)
        const nextDoc = rescaleSheetToAspect(
          board.current.current.doc,
          sheet.sheetId,
          img.naturalWidth,
          img.naturalHeight,
        )
        if (!nextDoc) return
        board.reset(nextDoc)
        healTimersRef.current.push(window.setTimeout(() => fitSheet(sheet.sheetId), 60))
        if (!readOnly) {
          healTimersRef.current.push(window.setTimeout(() => void saveRef.current(true), 240))
        }
      }
      img.src = url
    }
    return () => {
      cancelled = true
    }
  }, [sheetObjs, files, board, fitSheet, readOnly, saveRef])
  const canvasReadOnly = readOnly || isOriginalReferenceView
  const canvasDoc = useMemo(
    () =>
      isOriginalReferenceView ? { objects: doc.objects.filter((o) => o.kind === 'sheet') } : doc,
    [doc, isOriginalReferenceView],
  )
  const canvasView = useMemo(
    () =>
      isOriginalReferenceView
        ? {
            ...view,
            layers: { ...view.layers, area: false, shape: false, symbol: false },
          }
        : view,
    [view, isOriginalReferenceView],
  )

  useEffect(() => {
    if (!isOriginalReferenceView) return
    setArmed(null)
    setSelection(new Set())
    setCtxMenu(null)
    setTool((prev) => (prev === 'area' || prev === 'calibrate' ? 'select' : prev))
  }, [isOriginalReferenceView])

  /* ---------------- 点位 / 图纸 / 区域编辑 ---------------- */

  const placePoint = useCallback(
    (tpl: SymbolTemplate, at: Vec) => {
      if (!canvasReadOnly) commit((d) => createPoint(d, tpl, at).doc)
    },
    [canvasReadOnly, commit],
  )

  const placeStripPath = useCallback(
    (tpl: SymbolTemplate, path: Vec[]) => {
      if (canvasReadOnly || path.length < 2) return
      const r = createPoint(
        board.current.current.doc,
        { ...tpl, data: { ...tpl.data, deviceType: 'light-strip', path } },
        path[0],
      )
      commit(r.doc)
      setSelection(new Set([r.obj.id]))
    },
    [canvasReadOnly, board, commit],
  )

  const updatePointType = useCallback(
    (pointId: string, newType: string) => {
      commit((d) => changePointType(d, pointId, newType))
      showToast({ body: `已切换为「${deviceTypeLabel(newType)}」` })
    },
    [commit, showToast],
  )

  const duplicate = useCallback(
    (ids: string[]) => {
      if (canvasReadOnly) return
      const idSet = new Set(ids)
      const d = board.current.current.doc
      const src = d.objects.filter((o) => idSet.has(o.id) && o.kind !== 'sheet')
      if (!src.length) return
      const r = cloneObjects(d, src, { x: 28, y: 16 })
      commit(r.doc)
      setSelection(new Set(r.ids))
    },
    [canvasReadOnly, board, commit],
  )

  const removeIds = useCallback(
    (ids: Iterable<string>) => {
      if (canvasReadOnly) return
      const set = new Set(ids)
      commit((d) =>
        removeObjects(
          d,
          new Set(d.objects.filter((o) => set.has(o.id) && o.kind !== 'sheet').map((o) => o.id)),
        ),
      )
      setSelection(new Set())
    },
    [canvasReadOnly, commit],
  )

  const rotate = useCallback(
    (ids: Iterable<string>, deg: number) =>
      commit((d) => rotateSymbols(d, [...ids], { delta: fromDeg(deg) })),
    [commit],
  )

  const addSheet = useCallback(
    async (imageBlob: Blob, name: string) => {
      const { url, mediaId, width, height } = await uploadImage(imageBlob, name, 'sheet')
      const fileId = `sheet-${mediaId ?? Date.now().toString(36)}`
      const mimeType = imageBlob.type || 'image/jpeg'
      setFiles((f) => ({
        ...f,
        [fileId]: { id: fileId, dataURL: url, mimeType, created: Date.now() },
      }))
      const dims = sceneDimensionsFromPixels(width, height)
      const r = createSheet(board.current.current.doc, {
        name,
        fileId,
        mediaId,
        w: dims.w,
        h: dims.h,
      })
      commit(r.doc)
      setCropFile(null)
      setTimeout(() => fitSheet(r.obj.sheetId), 80)
      showToast({ body: `已添加图纸「${name}」` })
      setStandardizeBannerSheet({ sheetId: r.obj.sheetId, name })
      // 图纸已经存进媒体库，立即保存，避免离开页面后丢失
      setTimeout(() => void saveRef.current(), 200)
    },
    [uploadImage, saveRef, board, commit, fitSheet, showToast, setStandardizeBannerSheet],
  )

  const renameSheet = useCallback(
    (sheetId: string, name: string) => {
      const v = name.trim().slice(0, 40)
      setRenaming(null)
      if (v) commit((d) => updateSheet(d, sheetId, { name: v }))
    },
    [commit],
  )

  const deleteSheet = useCallback(
    (sheetId: string) => {
      setConfirmDelete(null)
      const s = sheetsOf(board.current.current.doc).find((x) => x.sheetId === sheetId)
      if (!s) return
      commit((d) => removeSheet(d, s))
      setSelection(new Set())
      showToast({ body: `已删除图纸「${s.name}」，可按 Ctrl/⌘ + Z 撤销` })
    },
    [board, commit, showToast],
  )

  const importDwg = useCallback(
    async (file: File) => {
      if (converting) return
      if (!/\.dwg$/i.test(file.name)) return showToast({ body: '请选择 .dwg 文件', type: 'error' })
      setConverting(true)
      const dismissLoading = showToast({
        body: '正在转换 DWG，可能需要几十秒…',
        isAutoHide: false,
      })
      try {
        const body = new FormData()
        body.append('file', file)
        const res = await fetch(`/projects/${projectId}/point-map/dwg`, { method: 'POST', body })
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean
          error?: string
          url?: string
          name?: string
        }
        if (!res.ok || !data.ok || !data.url) throw new Error(data.error ?? '转换失败，请稍后重试')
        const img = await fetch(data.url)
        if (!img.ok) throw new Error('户型图已生成，但读取失败')
        const blob = await img.blob()
        setCropFile(
          new File([blob], data.name ?? file.name.replace(/\.dwg$/i, '.png'), {
            type: blob.type || 'image/png',
          }),
        )
      } catch (error) {
        showToast({
          body: error instanceof Error ? error.message : '转换失败，请稍后重试',
          type: 'error',
        })
      } finally {
        dismissLoading()
        setConverting(false)
      }
    },
    [converting, projectId, showToast],
  )
  const cancelCrop = useCallback(() => setCropFile(null), [])

  /** 标定：在图纸上拖一条线，输入真实长度 */
  const startCalibrate = useCallback(() => {
    if (canvasReadOnly) return
    setArmed(null)
    setTool('calibrate')
    showToast({ body: '在图纸上沿一段已知长度（如门洞、墙段尺寸）拖一条线，松开后输入真实长度' })
  }, [canvasReadOnly, showToast])

  const applyCalibration = useCallback(() => {
    if (!calib) return
    const m = Number(calib.value.replace(/[^\d.]/g, ''))
    if (!(m > 0)) return showToast({ body: '请输入大于 0 的长度（米）', type: 'error' })
    const mmPerUnit = (m * 1000) / calib.units
    commit((d) => updateSheet(d, calib.sheetId, { mmPerUnit, scaleSource: 'manual' }))
    setCalib(null)
    setTool('select')
    if (!view.grid) setView({ grid: true })
    showToast({
      body: `已手动标定：1 米 ≈ ${Math.round(1000 / mmPerUnit)} 个单位，网格按 25cm 显示`,
    })
  }, [calib, commit, view.grid, setView, showToast])

  const clearSelectedAreas = useCallback(() => {
    const areaIds = new Set(areasOf(board.current.current.doc).map((a) => a.id))
    if (!areaIds.size) return
    setSelection((prev) => {
      if (![...prev].some((id) => areaIds.has(id))) return prev
      return new Set([...prev].filter((id) => !areaIds.has(id)))
    })
  }, [board])

  const handleViewChange = useCallback(
    (patch: ViewSettingsPatch) => {
      setView(patch)
      if (patch.layers?.area === false) {
        clearSelectedAreas()
        if (tool === 'area') setTool('select')
      }
    },
    [setView, clearSelectedAreas, tool],
  )

  const ensureAreaLayerVisible = useCallback(
    (reason = '已自动显示区域框，便于绘制和查看房间轮廓') => {
      if (view.layers.area) return
      setView({ layers: { area: true } })
      showToast({ body: reason })
    },
    [view.layers.area, setView, showToast],
  )

  const toggleAreaLayer = useCallback(() => {
    if (isOriginalReferenceView) return
    const nextVisible = !view.layers.area
    handleViewChange({ layers: { area: nextVisible } })
    if (!nextVisible) {
      showToast({ body: '已隐藏区域框（房间归属与报价分组仍完整保留）' })
    }
  }, [isOriginalReferenceView, view.layers.area, handleViewChange, showToast])

  const startAreaTool = useCallback(() => {
    if (canvasReadOnly) return
    setArmed(null)
    setTool('area')
    ensureAreaLayerVisible('已自动显示区域框，便于绘制房间轮廓')
  }, [canvasReadOnly, ensureAreaLayerVisible])

  const focusArea = useCallback(
    (areaId: string) => {
      ensureAreaLayerVisible('已自动显示区域框，便于查看和编辑该房间')
      vp.focusArea(areaId)
    },
    [ensureAreaLayerVisible, vp],
  )

  const addAreaAt = useCallback(
    (cx: number, cy: number, areaType = 'living') => {
      if (canvasReadOnly) return
      if (!view.layers.area) setView({ layers: { area: true } })
      const r = createArea(
        board.current.current.doc,
        { x: cx - 110, y: cy - 75, w: 220, h: 150 },
        areaType,
      )
      commit(r.doc)
      setSelection(new Set([r.obj.id]))
      showToast({
        body: view.layers.area
          ? '已添加区域：拖动顶点调整形状，拖动边的中点可以加顶点'
          : '已自动显示区域框并添加区域：拖动顶点调整形状，拖动边的中点可以加顶点',
      })
    },
    [canvasReadOnly, view.layers.area, setView, board, commit, showToast],
  )

  const addArea = useCallback(
    (areaType: string) => {
      if (canvasReadOnly) return
      const s = sizeRef.current
      const c = toScene(viewportRef.current, s.w / 2, s.h / 2)
      addAreaAt(c.x, c.y, areaType)
    },
    [canvasReadOnly, sizeRef, viewportRef, addAreaAt],
  )

  const createAreaBox = useCallback(
    (box: Box, poly?: Vec[]) => {
      if (canvasReadOnly) return
      const r = createArea(board.current.current.doc, box, 'living', undefined, poly)
      commit(r.doc)
      setSelection(new Set([r.obj.id]))
      setTool('select')
    },
    [canvasReadOnly, board, commit],
  )

  const updateArea = useCallback(
    (areaId: string, patch: { name?: string; areaType?: string }) =>
      commit((d) => updateAreaOp(d, areaId, patch)),
    [commit],
  )

  /* ---------------- 导入导出与画布事件 ---------------- */

  const io = usePointMapIo({
    board,
    filesRef,
    setFiles,
    commit,
    setSelection,
    fitSheet,
    activeSheet,
    view,
    hidden,
    projectName,
    platform,
    productImage,
    defaults,
    showToast,
  })

  const onContextMenu = useCallback(
    ({ hit, scene, local, wrap }: CanvasContext) => {
      if (canvasReadOnly) return
      if (armed) return setArmed(null)
      const base = { x: local.x, y: local.y, wrapW: wrap.w, wrapH: wrap.h }
      if (hit?.kind === 'symbol') {
        const p = snapIndex.pointById.get(hit.id)
        if (!p) return
        setCtxMenu({
          kind: 'point',
          pointId: p.id,
          code: p.code,
          deviceType: p.deviceType,
          areaName: p.areaId ? (snapIndex.areaById.get(p.areaId)?.name ?? null) : null,
          ...base,
        })
      } else if (hit?.kind === 'area') {
        const a = snapIndex.areaById.get(hit.id)
        if (a)
          setCtxMenu({ kind: 'area', areaId: a.id, name: a.name, areaType: a.areaType, ...base })
      } else setCtxMenu({ kind: 'canvas', sceneX: scene.x, sceneY: scene.y, ...base })
    },
    [canvasReadOnly, armed, snapIndex],
  )

  const onDrop = useCallback(
    (data: string, at: Vec) => {
      if (canvasReadOnly) return
      let tpl: SymbolTemplate
      try {
        tpl = data.startsWith('{') ? (JSON.parse(data) as SymbolTemplate) : deviceTpl(data)
      } catch {
        return
      }
      if (isLightStripSymbol(tpl)) {
        const curDoc = board.current.current.doc
        const mm = sheetAt(curDoc, at.x, at.y)?.mmPerUnit ?? null
        placeStripPath(tpl, buildDefaultWallStripPath(at, areasOf(curDoc), mm))
        return
      }
      placePoint(tpl, at)
    },
    [canvasReadOnly, board, placePoint, placeStripPath],
  )

  const onCalibrateLine = useCallback((sheet: SheetObj, a: Vec, b: Vec) => {
    setCalib({ sheetId: sheet.sheetId, units: Math.hypot(a.x - b.x, a.y - b.y), value: '' })
  }, [])

  const onTriggerUpload = useCallback(() => fileInput.current?.click(), [])

  usePointMapShortcuts({
    selection,
    setSelection,
    readOnly: canvasReadOnly,
    save: session.save,
    fitSheet: vp.fitSheet,
    activeSheetId: vp.activeSheetId,
    zoomBy: vp.zoomBy,
    zoomStep: vp.zoomStep,
    armed,
    setArmed,
    tool,
    setTool,
    view,
    setView: handleViewChange,
    board,
    doc,
    hidden,
    viewportRef: vp.viewportRef,
    startCalibrate,
    startAreaTool,
    removeIds,
    duplicate,
    rotate,
    showToast,
  })

  const armedDevice =
    armed && armed.symbolId === armed.data.deviceType ? String(armed.data.deviceType) : null
  const armedLabel = armed ? pack.look({ symbolId: armed.symbolId, data: armed.data }).name : ''
  const activeSheetIndex = useMemo(
    () => (vp.activeSheet ? snap.sheets.findIndex((s) => s.id === vp.activeSheet!.sheetId) : -1),
    [vp.activeSheet, snap.sheets],
  )
  const twin3dHref =
    snap.sheets.length > 1 && vp.activeSheet?.sheetId
      ? `/projects/${projectId}/twin-3d?sheetId=${encodeURIComponent(vp.activeSheet.sheetId)}`
      : `/projects/${projectId}/twin-3d`
  const launchTwin3d = useCallback(
    () => void openLinkedPage(twin3dHref),
    [openLinkedPage, twin3dHref],
  )
  const audit = usePointMapAudit({
    projectId,
    doc,
    files,
    twin3d,
    activeSheetId: vp.activeSheetId,
    isOriginalReferenceView,
    focusCoords: vp.focusCoords,
  })

  return (
    <div
      ref={editorRootRef}
      className={cn(
        'full-bleed-page flex flex-col bg-canvas text-foreground',
        vp.isFullscreen
          ? 'fixed inset-0 z-50 m-0 h-svh w-screen'
          : 'min-h-0 flex-1 overflow-hidden',
      )}
    >
      <form ref={session.quoteForm} action={createQuoteFromProject} className="hidden">
        <input type="hidden" name="projectId" value={projectId} />
        <input type="hidden" name="scope" value={scope} />
      </form>
      {(
        [
          [fileInput, 'image/png,image/jpeg,image/webp', setCropFile],
          [dwgInput, '.dwg', (f: File) => void importDwg(f)],
          [jsonInput, '.json,.excalidraw,application/json', (f: File) => void io.importJson(f)],
        ] as const
      ).map(([ref, accept, onPick]) => (
        <input
          key={accept}
          ref={ref}
          type="file"
          accept={accept}
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) onPick(f)
            e.target.value = ''
          }}
        />
      ))}

      <PointMapToolbar
        snap={snap}
        activeSheet={vp.activeSheet}
        sheetObjs={sheetObjs}
        activeSheetId={vp.activeSheetId}
        scopedPoints={scopedPoints}
        fitSheet={vp.fitSheet}
        readOnly={readOnly}
        setRenaming={setRenaming}
        setConfirmDelete={setConfirmDelete}
        activeSheetIsBlank={session.activeSheetIsBlank}
        activeBackdrop={session.activeBackdrop}
        switchSheetBackdrop={session.switchSheetBackdrop}
        standardizeCost={session.effectiveStandardizeCost}
        standardizing={session.standardizing}
        realigningWall={session.realigningWall}
        onRealignWall={() => void session.runRealignWall()}
        openStandardizeConfirm={session.openStandardizeConfirm}
        openAutoGeneratePoints={session.openAutoGeneratePoints}
        tool={tool}
        armed={armed}
        setArmed={setArmed}
        startCalibrate={startCalibrate}
        startAreaTool={startAreaTool}
        onToggleAreaLayer={toggleAreaLayer}
        isOriginalReferenceView={isOriginalReferenceView}
        setTool={setTool}
        board={board}
        zoomBy={vp.zoomBy}
        zoomStep={vp.zoomStep}
        canZoomOut={vp.canZoomOut}
        canZoomIn={vp.canZoomIn}
        zoomPct={vp.zoomPct}
        view={view}
        setView={handleViewChange}
        scope={scope}
        setScope={setScope}
        setSelection={setSelection}
        exportPng={io.exportPng}
        exportJson={io.exportJson}
        plugins={plugins}
        canPromptTwin3d={canPromptTwin3d}
        twin3dHref={twin3dHref}
        audit={audit}
        openLinkedPage={session.openLinkedPage}
        projectId={projectId}
        jsonInput={jsonInput}
        isFullscreen={vp.isFullscreen}
        toggleFullscreen={vp.toggleFullscreen}
        mobilePlaceOpen={mobilePlaceOpen}
        setMobilePlaceOpen={setMobilePlaceOpen}
        cropFile={cropFile}
        fileInput={fileInput}
        uploadMenuEnabled={dwgEnabled}
        converting={converting}
        dwgEnabled={dwgEnabled}
        dwgInput={dwgInput}
        activeQuote={activeQuote}
        dirty={session.dirty}
        saving={session.saving}
        syncingQuote={session.syncingQuote}
        syncQuote={session.syncQuote}
        save={session.save}
      />

      {cropFile ? (
        <SheetCropper file={cropFile} onCancel={cancelCrop} onConfirm={addSheet} />
      ) : null}

      <div className={cn('flex min-h-0 flex-1 flex-col lg:flex-row', cropFile && 'hidden')}>
        <PointMapCanvasPane
          doc={canvasDoc}
          files={files}
          view={canvasView}
          viewport={vp.viewport}
          viewportBounds={vp.viewportBounds}
          setViewport={vp.setViewport}
          onSize={vp.onSize}
          tool={isOriginalReferenceView ? 'pan' : tool}
          armed={isOriginalReferenceView ? null : armed}
          selection={isOriginalReferenceView ? EMPTY_SELECTION : selection}
          setSelection={setSelection}
          setCtxMenu={setCtxMenu}
          hidden={hidden}
          readOnly={readOnly}
          isOriginalReferenceView={isOriginalReferenceView}
          switchSheetBackdrop={session.switchSheetBackdrop}
          realigningWall={session.realigningWall}
          onRealignWall={() => void session.runRealignWall()}
          mounted={mounted}
          resolvedTheme={resolvedTheme}
          ready={vp.ready}
          activeSheetId={vp.activeSheetId}
          sheetContentBoxes={vp.sheetContentBoxes}
          commit={commit}
          placePoint={placePoint}
          placeStripPath={placeStripPath}
          createAreaBox={createAreaBox}
          onCalibrateLine={onCalibrateLine}
          startCalibrate={startCalibrate}
          onContextMenu={onContextMenu}
          onDrop={onDrop}
          productImage={productImage}
          defaults={defaults}
          armedLabel={armedLabel}
          setArmed={setArmed}
          setTool={setTool}
          standardizeBannerSheet={session.standardizeBannerSheet}
          activeSheet={vp.activeSheet}
          activeBackdrop={session.activeBackdrop}
          standardizeCost={session.effectiveStandardizeCost}
          openStandardizeConfirm={session.openStandardizeConfirm}
          onSkipStandardizeToAutoGen={session.skipStandardizeAndOpenAutoGen}
          setStandardizeBannerSheet={session.setStandardizeBannerSheet}
          ctxMenu={ctxMenu}
          updatePointType={updatePointType}
          duplicate={duplicate}
          removeIds={removeIds}
          updateArea={updateArea}
          addAreaAt={addAreaAt}
          fitSheet={vp.fitSheet}
          draft={session.draft}
          serverUpdatedAt={serverUpdatedAt}
          setFiles={setFiles}
          setDraft={session.setDraft}
          showToast={showToast}
          projectId={projectId}
          notices={notices}
          missingSheets={missingSheets}
          setNotices={setNotices}
          snap={snap}
          dwgEnabled={dwgEnabled}
          aiCopilot={aiCopilot}
          canPromptTwin3d={canPromptTwin3d}
          twin3dBusy={session.saving || session.syncingQuote}
          onLaunchTwin3d={launchTwin3d}
          audit={audit}
          onTriggerUpload={onTriggerUpload}
        />

        <PointMapInspector
          products={products}
          scopedPoints={scopedPoints}
          productById={productById}
          defaults={defaults}
          plugins={plugins}
          snap={snap}
          doc={doc}
          selection={isOriginalReferenceView ? EMPTY_SELECTION : selection}
          readOnly={readOnly}
          isOriginalReferenceView={isOriginalReferenceView}
          commit={commit}
          isFullscreen={vp.isFullscreen}
          activeRightPanel={activeRightPanel}
          mobilePlaceOpen={mobilePlaceOpen}
          setMobilePlaceOpen={setMobilePlaceOpen}
          updatePointType={updatePointType}
          duplicate={duplicate}
          removeIds={removeIds}
          rotate={rotate}
          updateArea={updateArea}
          closeSelectedArea={vp.closeSelectedArea}
          tab={tab}
          setTab={setTab}
          armedDevice={armedDevice}
          setTool={setTool}
          setArmed={setArmed}
          armed={armed}
          activeSheet={vp.activeSheet}
          addArea={addArea}
          focusArea={focusArea}
          areasVisible={view.layers.area}
          onShowAreas={() => handleViewChange({ layers: { area: true } })}
          platform={platform}
          selecting={session.selecting}
          saving={session.saving}
          autoSelect={session.autoSelect}
          focusTargets={vp.focusTargets}
          scope={scope}
        />
      </div>

      {cropFile ? null : (
        <PointMapStatusBar
          sheetName={vp.activeSheet?.name ?? null}
          sheetIndex={activeSheetIndex}
          totalSheets={snap.sheets.length}
          scope={scope}
          scopedPointCount={scopedPoints.length}
          totalPointCount={snap.points.length}
          calibrated={Boolean(vp.activeSheet?.mmPerUnit)}
          mmPerUnit={vp.activeSheet?.mmPerUnit ?? null}
          scaleSource={vp.activeSheet?.scaleSource ?? null}
          sheetW={vp.activeSheet?.w}
          sheetH={vp.activeSheet?.h}
          readOnly={readOnly}
          onCalibrateClick={startCalibrate}
        />
      )}

      <PointMapDialogs
        projectId={projectId}
        renaming={renaming}
        setRenaming={setRenaming}
        renameSheet={renameSheet}
        confirmDelete={confirmDelete}
        setConfirmDelete={setConfirmDelete}
        snap={snap}
        deleteSheet={deleteSheet}
        calib={calib}
        setCalib={setCalib}
        applyCalibration={applyCalibration}
        quotePickerOpen={session.quotePickerOpen}
        setQuotePickerOpen={session.setQuotePickerOpen}
        scope={scope}
        quotes={quotes}
        activeQuote={activeQuote}
        syncingQuote={session.syncingQuote}
        syncQuote={session.syncQuote}
        autoGenOpen={session.autoGenOpen}
        setAutoGenOpen={session.setAutoGenOpen}
        allowOriginalFallback={session.allowOriginalFallback}
        autoGenScope={session.autoGenScope}
        setAutoGenScope={session.setAutoGenScope}
        activeSheet={vp.activeSheet}
        autoGenIncludeLighting={session.autoGenIncludeLighting}
        setAutoGenIncludeLighting={session.setAutoGenIncludeLighting}
        autoGenAnnotationMode={session.autoGenAnnotationMode}
        setAutoGenAnnotationMode={session.setAutoGenAnnotationMode}
        activeSheetId={vp.activeSheetId}
        smartPointsCost={smartPointsCost}
        smartGenerating={session.smartGenerating}
        smartGenStage={null}
        smartGenError={session.smartGenError}
        smartGenAuthExpired={session.smartGenAuthExpired}
        runAutoGeneratePoints={session.runAutoGeneratePoints}
        standardizeConfirmSheetId={session.standardizeConfirmSheetId}
        standardizing={session.standardizing}
        setStandardizeConfirmSheetId={session.setStandardizeConfirmSheetId}
        standardizeCost={session.effectiveStandardizeCost}
        standardizeError={session.standardizeError}
        standardizeAuthExpired={session.standardizeAuthExpired}
        runStandardize={session.runStandardize}
        onSkipStandardizeToAutoGen={session.skipStandardizeAndOpenAutoGen}
        aiStyleOpen={session.aiStyleOpen}
        setAiStyleOpen={session.setAiStyleOpen}
        aiStyleSource={session.aiStyleSource}
        aiCopilot={aiCopilot}
        cadPreview={io.cadPreview}
        onCloseCadPreview={io.closeCadPreview}
        onDownloadCadDxf={io.downloadPreviewDxf}
      />
    </div>
  )
}
