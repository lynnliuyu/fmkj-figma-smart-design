'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useTheme } from 'next-themes'
import { Button } from '@astryxdesign/core/Button'
import type { StyleTransferHandoff } from '@/lib/style-templates'
import { useWorkspaceChrome } from '@/components/workspace-chrome'
import { PointMapToastViewport, usePointMapToast } from './point-map-toast'
import { type CanvasContext } from '@/board/canvas/board-canvas'
import { download, exportSheetPng } from '@/board/canvas/export'
import { useViewSettings } from '@/board/canvas/use-view-settings'
import { fromDeg, unionBox } from '@/board/core/geometry'
import { useBoardHistory } from '@/board/core/history'
import {
  buildDefaultWallStripPath,
  isLightStripSymbol,
  polylineBounds,
  stripPathOf,
} from '@/board/core/light-strip-path'
import {
  areasOf,
  moveObjects,
  rawBox,
  removeObjects,
  rotateSymbols,
  sheetAt,
  sheetsOf,
} from '@/board/core/ops'
import type {
  BoardFile,
  BoardObj,
  BoardTool,
  Box,
  SheetObj,
  SymbolObj,
  SymbolTemplate,
  Vec,
  Viewport,
} from '@/board/core/types'
import { fitBox, lerpViewport, toScene, zoomAt, type Size } from '@/board/core/viewport'
import { hasVisibleOverlay } from '@/board/core/visible-overlay'
import { smartHomePack } from '@/board/packs/smart-home'
import {
  analyzeDoc,
  decodeScene,
  encodeDoc,
  exportBoardJson,
  parseBoardJson,
} from '@/board/packs/smart-home/codec'
import { coverageChanged } from '@/board/packs/smart-home/coverage'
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
import { AI_PAGE_ACTION, type AiPageActionDetail } from '@/lib/ai-bridge'
import { deviceTypeLabel } from '@/lib/device-types'
import {
  applyBackdropUpdateToBoard,
  FLOORPLAN_STANDARDIZE_DEFAULT_COST,
  FLOORPLAN_STANDARDIZE_REQUIRED_FOR_AI_ERROR,
  getSheetBackdropFromObj,
  isSheetObjStandardized,
  type SheetBackdropMode,
} from '@/lib/floorplan-backdrop'
import {
  DEFAULT_SMART_POINT_ANNOTATION_MODE,
  FLOORPLAN_SMART_POINTS_DEFAULT_COST,
  formatAnnotationSummaryToast,
  type SmartPointAnnotationMode,
  type SmartPointAnnotationSummary,
} from '@/lib/point-map-smart-vision-core'
import { registerLeaveGuard } from '@/lib/leave-guard'
import { BLANK_SHEET_FILE_ID, BLANK_SHEET_URL } from '@/lib/point-markers'
import { type ProjectDefaults } from '@/lib/point-map-items'
import { inferScopeFromTitle, inPointScope, type PointScope } from '@/lib/point-scopes'
import { compactScene, inlineFileIds, type SceneFile, type StoredScene } from '@/lib/point-scene'
import { sceneDimensionsFromPixels } from '@/lib/sheet-spec'
import { cn } from '@/lib/utils'
import type { SelectionTier } from '@/plugins/smart-select/auto-select'
import { createQuoteFromProject, syncQuoteFromPointMap } from '../quotes/actions'
import { PointMapStatusBar } from './editor-status-bar'
import { type CanvasContextMenuTarget, type PointProduct } from './editor-panels'
import { SheetCropper } from './sheet-cropper'
import { deviceTpl, draftKey } from './editor-model'
import type { Draft, PanelTab, PointMapPlugins, ProjectQuoteSummary } from './editor-model'
import { PointMapToolbar } from './editor-toolbar'
import { PointMapCanvasPane } from './editor-canvas-pane'
import { PointMapInspector } from './editor-inspector'
import { PointMapDialogs } from './editor-dialogs'

export type { PointMapPlugins } from './editor-model'

export type { PointProduct } from './editor-panels'

/** 图纸铺满画布时四周留一点边：这个状态显示为 100% */
const FIT = 0.96

const pack = smartHomePack

type InitialFocus = {
  quoteId: string | null
  sheet: string | null
  area: string | null
  point: string | null
  scope: PointScope | null
  action?: string | null
}

const boxOf = (o: BoardObj): Box | null => {
  if (o.kind === 'symbol') {
    const sp = stripPathOf(o)
    return sp ? polylineBounds(sp, 8) : { x: o.x - 14, y: o.y - 14, w: 28, h: 28 }
  }
  return o.kind === 'raw' ? rawBox(o.el) : { x: o.x, y: o.y, w: o.w, h: o.h }
}

function isTyping() {
  const el = document.activeElement as HTMLElement | null
  return (
    !!el &&
    (el.tagName === 'INPUT' ||
      el.tagName === 'TEXTAREA' ||
      el.tagName === 'SELECT' ||
      el.isContentEditable)
  )
}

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
  plugins,
  aiCopilot = false,
  standardizeCost = FLOORPLAN_STANDARDIZE_DEFAULT_COST,
  smartPointsCost = FLOORPLAN_SMART_POINTS_DEFAULT_COST,
}: PointMapEditorProps) {
  const dwgEnabled = plugins.dwg
  // 上传按钮右侧的下拉菜单：DWG 导入启用时显示
  const uploadMenuEnabled = dwgEnabled
  const router = useRouter()
  const { resolvedTheme } = useTheme()
  const [mounted, setMounted] = useState(false)
  useEffect(() => setMounted(true), [])
  const { sidebarCollapsed, setSidebarCollapsed, activeRightPanel } = useWorkspaceChrome()
  const showToast = usePointMapToast()
  const board = useBoardHistory(() => decodeScene(initialScene))
  const { doc, commit, current: boardState } = board
  const [files, setFiles] = useState<Record<string, BoardFile>>(() => ({ ...initialScene.files }))
  const filesRef = useRef(files)
  filesRef.current = files
  const [view, setView] = useViewSettings()
  const [viewport, setViewportState] = useState<Viewport>({ zoom: 1, scrollX: 0, scrollY: 0 })
  const viewportRef = useRef(viewport)
  const [size, setSize] = useState<Size>({ w: 0, h: 0 })
  const sizeRef = useRef(size)
  const [ready, setReady] = useState(false)
  const [selection, setSelection] = useState<Set<string>>(() => new Set())
  const [tool, setTool] = useState<BoardTool>('select')
  const [armed, setArmed] = useState<SymbolTemplate | null>(null)
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [mobilePlaceOpen, setMobilePlaceOpen] = useState(false)
  const editorRootRef = useRef<HTMLDivElement>(null)
  const [ctxMenu, setCtxMenu] = useState<CanvasContextMenuTarget | null>(null)
  const [cropFile, setCropFile] = useState<File | null>(null)
  const [defaults, setDefaults] = useState<ProjectDefaults>(initialDefaults)
  /** 智能选型请求进行中 */
  const [selecting, setSelecting] = useState(false)
  const [savedVersion, setSavedVersion] = useState<number | null>(needsSave ? -1 : 0)
  const [saving, setSaving] = useState(false)
  const inFlightSave = useRef<{ version: number; result: Promise<boolean> } | null>(null)
  const draftBase = useRef(serverUpdatedAt)
  const sceneRevision = useRef(serverRevision)
  const coverageSave = useRef({ doc, pending: -1, attempted: -1 })
  const [converting, setConverting] = useState(false)
  const [notices, setNotices] = useState<string[]>(warnings)
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [tab, setTab] = useState<PanelTab>(readOnly ? 'summary' : 'devices')
  const [calib, setCalib] = useState<{ sheetId: string; units: number; value: string } | null>(null)
  const [autoGenOpen, setAutoGenOpen] = useState(false)
  const [smartGenerating, setSmartGenerating] = useState(false)
  const [smartGenError, setSmartGenError] = useState<string | null>(null)
  const [smartGenAuthExpired, setSmartGenAuthExpired] = useState(false)
  const [aiStyleOpen, setAiStyleOpen] = useState(false)
  const [standardizeConfirmSheetId, setStandardizeConfirmSheetId] = useState<string | null>(null)
  const [standardizing, setStandardizing] = useState(false)
  const [standardizeError, setStandardizeError] = useState<string | null>(null)
  const [standardizeAuthExpired, setStandardizeAuthExpired] = useState(false)
  const lastSaveAuthExpiredRef = useRef(false)
  const [standardizeBannerSheet, setStandardizeBannerSheet] = useState<{
    sheetId: string
    name: string
  } | null>(null)
  const [quotePickerOpen, setQuotePickerOpen] = useState(false)
  const [autoGenScope, setAutoGenScope] = useState<'current' | 'all'>('current')
  const [autoGenIncludeLighting, setAutoGenIncludeLighting] = useState(true)
  const [autoGenAnnotationMode, setAutoGenAnnotationMode] = useState<SmartPointAnnotationMode>(
    DEFAULT_SMART_POINT_ANNOTATION_MODE,
  )
  const [draft, setDraft] = useState<Draft | null>(null)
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
  const [syncingQuote, setSyncingQuote] = useState(false)
  const [openingQuote, setOpeningQuote] = useState(false)
  const quotePending = useRef(false)
  const suppressLeaveRef = useRef(false)
  const fitState = useRef<{ sheetId: string | null } | null>(null)
  const anim = useRef<number | null>(null)
  const clipboard = useRef<BoardObj[]>([])
  const lastPointer = useRef<Vec | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const dwgInput = useRef<HTMLInputElement>(null)
  const jsonInput = useRef<HTMLInputElement>(null)
  const quoteForm = useRef<HTMLFormElement>(null)

  // 首次版本号为 0；needsSave 时用 -1 让页面一打开就处于「未保存」
  const dirty = !readOnly && savedVersion !== board.version
  const productById = useMemo(() => new Map(products.map((p) => [p.id, p])), [products])
  /** 产品照片查表：只有「实拍」图标风格用它，下架产品也保留照片（旧点位照常显示） */
  const productImage = useCallback(
    (id: string) => productById.get(id)?.image ?? null,
    [productById],
  )

  const snap = useMemo(() => analyzeDoc(doc, files), [doc, files])
  const sheetObjs = useMemo(() => sheetsOf(doc), [doc])
  const hidden = useMemo(() => {
    const set = new Set<string>()
    if (scope !== 'all')
      for (const p of snap.points) if (!inPointScope(p.deviceType, scope)) set.add(p.id)
    return set
  }, [snap.points, scope])

  /* ---------------- 视口 ---------------- */

  const setViewport = useCallback((v: Viewport, user = true) => {
    if (user) {
      fitState.current = null
      if (anim.current) cancelAnimationFrame(anim.current)
      anim.current = null
    }
    viewportRef.current = v
    setViewportState(v)
  }, [])

  const animateTo = useCallback(
    (target: Viewport, animate = true) => {
      if (anim.current) cancelAnimationFrame(anim.current)
      const from = viewportRef.current
      if (!animate || !sizeRef.current.w) return setViewport(target, false)
      const t0 = performance.now()
      const step = (t: number) => {
        const k = Math.min(1, (t - t0) / 280)
        const e = 1 - Math.pow(1 - k, 3)
        setViewport(lerpViewport(from, target, e, sizeRef.current), false)
        anim.current = k < 1 ? requestAnimationFrame(step) : null
      }
      anim.current = requestAnimationFrame(step)
    },
    [setViewport],
  )

  // 画布内边距：扣除左上标尺与底部轻量显示范围胶囊，保证彩平图和点位完全不被遮挡
  const insets = useMemo(
    () => ({
      top: (view.rulers ? 22 : 6) + 8,
      left: (view.rulers ? 22 : 6) + 10,
      right: 10,
      bottom: 12,
    }),
    [view.rulers],
  )
  const fitSheet = useCallback(
    (sheetId: string | null, animate = true) => {
      const d = board.current.current.doc
      const sheets = sheetsOf(d)
      const s = sheetId ? sheets.find((x) => x.sheetId === sheetId) : null
      const box = s
        ? { x: s.x, y: s.y - 50, w: s.w, h: s.h + 50 }
        : unionBox(
            sheets.length
              ? sheets.map((x) => ({ x: x.x, y: x.y - 50, w: x.w, h: x.h + 50 }))
              : d.objects.map(boxOf).filter((b): b is Box => !!b),
          )
      if (!box || !sizeRef.current.w) return
      animateTo(fitBox(box, sizeRef.current, FIT, insets), animate)
      fitState.current = { sheetId: s?.sheetId ?? null }
    },
    [animateTo, board, insets],
  )

  const focusBox = useCallback(
    (box: Box, factor: number) => {
      if (!sizeRef.current.w) return
      const pad = Math.max(box.w, box.h, 60)
      animateTo(
        fitBox(
          { x: box.x + box.w / 2 - pad / 2, y: box.y + box.h / 2 - pad / 2, w: pad, h: pad },
          sizeRef.current,
          factor,
          insets,
        ),
      )
    },
    [animateTo, insets],
  )

  const onSize = useCallback(
    (s: Size) => {
      sizeRef.current = s
      setSize(s)
      if (fitState.current) fitSheet(fitState.current.sheetId, false)
    },
    [fitSheet],
  )

  // 当前图纸 = 视野中心所在的图纸；缩放百分比以「图纸铺满画布」为 100%
  const center = size.w ? toScene(viewport, size.w / 2, size.h / 2) : null
  const activeSheet: SheetObj | null = useMemo(() => {
    if (!center) return sheetObjs[0] ?? null
    return (
      sheetObjs.find(
        (s) =>
          center.x >= s.x && center.x <= s.x + s.w && center.y >= s.y - 60 && center.y <= s.y + s.h,
      ) ??
      sheetObjs
        .slice()
        .sort(
          (a, b) =>
            Math.hypot(a.x + a.w / 2 - center.x, a.y + a.h / 2 - center.y) -
            Math.hypot(b.x + b.w / 2 - center.x, b.y + b.h / 2 - center.y),
        )[0] ??
      null
    )
  }, [center?.x, center?.y, sheetObjs]) // eslint-disable-line react-hooks/exhaustive-deps
  const activeSheetId = activeSheet?.sheetId ?? null
  const zoomPct = useMemo(() => {
    if (!activeSheet || !size.w) return Math.round(viewport.zoom * 100)
    const fit = fitBox(
      { x: activeSheet.x, y: activeSheet.y - 50, w: activeSheet.w, h: activeSheet.h + 50 },
      size,
      FIT,
      insets,
    ).zoom
    return Math.round((viewport.zoom / fit) * 100)
  }, [activeSheet, size, viewport.zoom, insets])

  const zoomBy = useCallback(
    (factor: number) => {
      const v = viewportRef.current
      const s = sizeRef.current
      setViewport(zoomAt(v, s.w / 2, s.h / 2, v.zoom * factor))
    },
    [setViewport],
  )

  const toggleFullscreen = useCallback(async () => {
    const next = !isFullscreen
    setIsFullscreen(next)
    try {
      if (next && editorRootRef.current?.requestFullscreen) {
        await editorRootRef.current.requestFullscreen()
        const orientation = (
          screen as unknown as { orientation?: { lock?: (mode: string) => Promise<void> } }
        ).orientation
        await orientation?.lock?.('landscape').catch(() => undefined)
      } else if (!next && document.fullscreenElement) {
        await document.exitFullscreen()
      }
    } catch {
      // fallback to CSS fixed fullscreen when browser fullscreen API is restricted
    }
    setTimeout(() => fitSheet(activeSheetId, false), 80)
  }, [isFullscreen, fitSheet, activeSheetId])

  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement && isFullscreen) {
        setIsFullscreen(false)
        setTimeout(() => fitSheet(activeSheetId, false), 80)
      }
    }
    document.addEventListener('fullscreenchange', onFsChange)
    return () => document.removeEventListener('fullscreenchange', onFsChange)
  }, [isFullscreen, fitSheet, activeSheetId])

  /* ---------------- 初次定位：从报价单跳回时定位到点位 / 区域 / 楼层，否则铺满第一张图纸 ---------------- */

  const focusRef = useRef(initialFocus)
  useEffect(() => {
    if (ready || !size.w) return
    setReady(true)
    const f = focusRef.current
    const d = board.current.current.doc
    if (f?.point) {
      const pt = d.objects.find((o): o is SymbolObj => o.kind === 'symbol' && o.code === f.point)
      if (pt) {
        setSelection(new Set([pt.id]))
        animateTo(fitBox({ x: pt.x - 100, y: pt.y - 70, w: 200, h: 140 }, size, 1, insets), false)
        return
      }
    }
    if (f?.area) {
      const target = f.area.replace(/\s+/g, '')
      const ar = d.objects.find(
        (o) => o.kind === 'area' && (o.id === f.area || o.name.replace(/\s+/g, '') === target),
      )
      if (ar && ar.kind === 'area') {
        setSelection(new Set([ar.id]))
        animateTo(fitBox(ar, size, 0.7, insets), false)
        return
      }
    }
    fitSheet(f?.sheet ?? sheetsOf(d)[0]?.sheetId ?? null, false)
  }, [ready, size, board, animateTo, fitSheet, insets])

  // 侧边栏 AI 工具改了服务端点位图并 router.refresh() 时，没有未保存修改就直接换成最新内容；
  // 若 serverRevision 与本地刚保存的 revision 一致，则是本页保存触发的 router.refresh()（用于同步侧栏最近项目），
  // 跳过重设画布，避免丢失选中态或重算缩放。
  const prevInitial = useRef(initialScene)
  useEffect(() => {
    if (prevInitial.current === initialScene) return
    prevInitial.current = initialScene
    if (dirty) return
    if (serverRevision && serverRevision === sceneRevision.current) return
    draftBase.current = serverUpdatedAt
    sceneRevision.current = serverRevision
    board.reset(decodeScene(initialScene))
    setFiles({ ...initialScene.files })
    setSelection(new Set())
    setSavedVersion(null)
    setTimeout(() => fitSheet(sheetsOf(decodeScene(initialScene))[0]?.sheetId ?? null), 60)
  }, [initialScene, dirty, board, fitSheet, serverUpdatedAt, serverRevision])
  // reset 后把当前版本记为已保存
  useEffect(() => {
    if (savedVersion === null) setSavedVersion(board.version)
  }, [savedVersion, board.version])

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

  /* ---------------- 保存 / 本地草稿 ---------------- */

  const currentScene = useCallback(
    () =>
      compactScene(
        encodeDoc(boardState.current.doc),
        filesRef.current as Record<string, SceneFile>,
        { viewBackgroundColor: '#ffffff' },
      ),
    [boardState],
  )

  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => {
      if (suppressLeaveRef.current) return
      e.preventDefault()
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const writeDraft = useCallback(() => {
    try {
      localStorage.setItem(
        draftKey(projectId),
        JSON.stringify({
          v: 1,
          base: draftBase.current,
          at: Date.now(),
          scene: currentScene(),
        } satisfies Draft),
      )
    } catch {
      /* 存储已满时跳过 */
    }
  }, [projectId, currentScene])

  // 有未保存修改时，停手 1 秒存一份本地草稿（浏览器崩溃、断网也不丢）
  useEffect(() => {
    if (!dirty) return
    const t = setTimeout(writeDraft, 1000)
    return () => clearTimeout(t)
  }, [dirty, doc, writeDraft])

  // 打开时发现基于同一版本的草稿 → 提示恢复
  useEffect(() => {
    if (readOnly) return
    try {
      const d = JSON.parse(localStorage.getItem(draftKey(projectId)) ?? 'null') as Draft | null
      if (!d || d.v !== 1 || !d.scene) return
      if (
        JSON.stringify(d.scene.elements) ===
        JSON.stringify(compactScene(initialScene.elements, initialScene.files).elements)
      ) {
        localStorage.removeItem(draftKey(projectId))
        return
      }
      setDraft(d)
    } catch {
      /* 忽略 */
    }
  }, [projectId, serverUpdatedAt, readOnly, initialScene])

  const uploadImage = useCallback(
    async (blob: Blob, name: string, kind: 'sheet' | 'asset') => {
      const body = new FormData()
      body.append(
        'file',
        blob,
        `${kind}.${blob.type === 'image/jpeg' ? 'jpg' : blob.type === 'image/webp' ? 'webp' : 'png'}`,
      )
      body.append('name', name)
      body.append('kind', kind)
      const res = await fetch(`/projects/${projectId}/point-map/sheets`, { method: 'POST', body })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        url?: string
        mediaId?: string
        width?: number | null
        height?: number | null
      }
      if (!res.ok || !data.ok || !data.url) {
        const err = new Error(
          data.error ??
            (res.status === 401 ? '登录已过期，请重新登录' : '图片上传失败，请稍后重试'),
        ) as Error & { status?: number }
        err.status = res.status
        throw err
      }
      return {
        url: data.url,
        mediaId: data.mediaId ?? null,
        width: data.width ?? null,
        height: data.height ?? null,
      }
    },
    [projectId],
  )

  const persist = useCallback(
    async (version: number, automatic: boolean) => {
      try {
        lastSaveAuthExpiredRef.current = false
        const scene = currentScene()
        // 导入的 JSON 里内嵌的图片先存进媒体库，场景里只留地址
        for (const id of inlineFileIds(scene)) {
          const blob = await (await fetch(scene.files[id].dataURL)).blob()
          const { url } = await uploadImage(blob, '画布图片', 'asset')
          scene.files[id] = { ...scene.files[id], dataURL: url }
          setFiles((f) => ({ ...f, [id]: { ...f[id], dataURL: url } }))
        }
        const res = await fetch(`/projects/${projectId}/point-map/data`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'If-Match': sceneRevision.current },
          body: JSON.stringify(scene),
        })
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean
          error?: string
          savedAt?: string
          revision?: string
        }
        if (res.status === 409) writeDraft()
        if (!res.ok || !data.ok) {
          const err = new Error(
            data.error ?? (res.status === 401 ? '登录已过期，请重新登录' : '保存失败，请稍后重试'),
          ) as Error & { status?: number }
          err.status = res.status
          throw err
        }
        setSavedVersion(version)
        if (data.savedAt) draftBase.current = data.savedAt
        if (data.revision) sceneRevision.current = data.revision
        if (boardState.current.version === version) {
          try {
            localStorage.removeItem(draftKey(projectId))
          } catch {
            /* 忽略 */
          }
        } else writeDraft()
        setDraft(null)
        router.refresh()
        if (!automatic) showToast({ body: '点位图已保存' })
        return true
      } catch (error) {
        const status = (error as { status?: number } | null)?.status
        if (status === 401) {
          lastSaveAuthExpiredRef.current = true
          writeDraft()
        }
        showToast({
          body: error instanceof Error ? error.message : '保存失败，请稍后重试',
          type: 'error',
        })
        return false
      }
    },
    [boardState, currentScene, uploadImage, projectId, router, showToast, writeDraft],
  )

  const save = useCallback(
    async (automatic = false) => {
      if (readOnly) return false
      // 报价同步和离开页面需要等到最新版本落盘。自动保存和手动保存共用单条写入队列。
      while (true) {
        if (!inFlightSave.current) {
          const version = boardState.current.version
          setSaving(true)
          const result = persist(version, automatic).finally(() => {
            inFlightSave.current = null
            setSaving(false)
          })
          inFlightSave.current = { version, result }
        }
        const { version, result } = inFlightSave.current
        if (!(await result)) return false
        if (automatic || version === boardState.current.version) return true
      }
    },
    [readOnly, boardState, persist],
  )

  const saveRef = useRef(save)
  saveRef.current = save
  useEffect(() => {
    const state = coverageSave.current
    if (state.doc !== doc) {
      if (coverageChanged(state.doc, doc)) state.pending = board.version
      state.doc = doc
    }
    if (
      readOnly ||
      saving ||
      state.pending <= (savedVersion ?? -1) ||
      state.attempted === board.version
    )
      return
    const timer = setTimeout(() => {
      state.attempted = board.version
      void saveRef.current(true)
    }, 450)
    return () => clearTimeout(timer)
  }, [doc, board.version, savedVersion, saving, readOnly])

  useEffect(() => {
    if (!dirty || readOnly) return
    return registerLeaveGuard(async () => {
      if (suppressLeaveRef.current) return true
      return (
        (await saveRef.current()) ||
        window.confirm('点位图保存失败，仍要离开吗？未保存的修改会丢失。')
      )
    })
  }, [dirty, readOnly])

  /** 接上智能选型插件的真实接口：先保存点位图，再按档次补全或重选默认型号 */
  const autoSelect = useCallback(
    async (tier: SelectionTier, overwrite: boolean) => {
      if (dirty && !(await save())) return
      setSelecting(true)
      try {
        const res = await fetch(`/projects/${projectId}/point-map/auto-defaults`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tier, overwrite, scope }),
        })
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean
          error?: string
          defaults?: ProjectDefaults
          changed?: unknown[]
          missing?: string[]
        }
        if (!res.ok || !data.ok || !data.defaults)
          throw new Error(data.error ?? '选型失败，请稍后重试')
        setDefaults(data.defaults)
        const n = data.changed?.length ?? 0
        const missing = data.missing?.length
          ? `；${data.missing.map((t) => deviceTypeLabel(t)).join('、')} 产品库里没有在售产品`
          : ''
        showToast({
          body: n ? `已为 ${n} 类设备设置默认型号${missing}` : `所有设备类型都已选型${missing}`,
        })
      } catch (error) {
        showToast({
          body: error instanceof Error ? error.message : '选型失败，请稍后重试',
          type: 'error',
        })
      } finally {
        setSelecting(false)
      }
    },
    [dirty, save, projectId, scope, showToast],
  )

  /** 跳转前先保存，避免把未保存的点位图带走 */
  const openLinkedPage = useCallback(
    async (href: string) => {
      if (dirty && !readOnly && !(await save(true))) return
      suppressLeaveRef.current = true
      router.push(href)
    },
    [dirty, readOnly, save, router],
  )

  /* ---------------- 点位 ---------------- */

  const placePoint = useCallback(
    (tpl: SymbolTemplate, at: Vec) => {
      if (readOnly) return
      commit((d) => createPoint(d, tpl, at).doc)
    },
    [readOnly, commit],
  )

  const placeStripPath = useCallback(
    (tpl: SymbolTemplate, path: Vec[]) => {
      if (readOnly || path.length < 2) return
      const r = createPoint(
        board.current.current.doc,
        { ...tpl, data: { ...tpl.data, deviceType: 'light-strip', path } },
        path[0],
      )
      commit(r.doc)
      setSelection(new Set([r.obj.id]))
    },
    [readOnly, board, commit],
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
      if (readOnly) return
      const d = board.current.current.doc
      const src = d.objects.filter((o) => ids.includes(o.id) && o.kind !== 'sheet')
      if (!src.length) return
      const r = cloneObjects(d, src, { x: 28, y: 16 })
      commit(r.doc)
      setSelection(new Set(r.ids))
    },
    [readOnly, board, commit],
  )

  const removeIds = useCallback(
    (ids: Iterable<string>) => {
      if (readOnly) return
      const set = new Set(ids)
      commit((d) =>
        removeObjects(
          d,
          new Set(d.objects.filter((o) => set.has(o.id) && o.kind !== 'sheet').map((o) => o.id)),
        ),
      )
      setSelection(new Set())
    },
    [readOnly, commit],
  )

  const rotate = useCallback(
    (ids: Iterable<string>, deg: number) =>
      commit((d) => rotateSymbols(d, [...ids], { delta: fromDeg(deg) })),
    [commit],
  )

  const openStandardizeConfirm = useCallback((sheetId: string) => {
    setStandardizeBannerSheet(null)
    setStandardizeError(null)
    setStandardizeAuthExpired(false)
    setStandardizeConfirmSheetId(sheetId)
  }, [])

  const isBlankSheetObj = useCallback((sheet: SheetObj) => {
    if (!sheet.fileId || sheet.fileId === BLANK_SHEET_FILE_ID) return true
    return filesRef.current[sheet.fileId]?.dataURL === BLANK_SHEET_URL
  }, [])

  const ensureStandardizedForAutoGen = useCallback(
    (targetSheetId: string | null) => {
      const sheets = sheetsOf(board.current.current.doc)
      const targets = targetSheetId ? sheets.filter((s) => s.sheetId === targetSheetId) : sheets
      const realTargets = targets.filter((s) => !isBlankSheetObj(s))
      if (!realTargets.length) {
        setAutoGenOpen(false)
        showToast({
          body: '请先上传真实户型图并完成「规范复刻」后再使用 AI 点位生成',
          type: 'info',
        })
        return false
      }
      const unstandardized = realTargets.find((s) => !isSheetObjStandardized(s, filesRef.current))
      if (unstandardized) {
        setAutoGenOpen(false)
        showToast({
          body: FLOORPLAN_STANDARDIZE_REQUIRED_FOR_AI_ERROR.includes(`${standardizeCost}`)
            ? FLOORPLAN_STANDARDIZE_REQUIRED_FOR_AI_ERROR
            : `请先规范复刻底图（${standardizeCost} 积分）再使用 AI 点位生成`,
          type: 'info',
        })
        openStandardizeConfirm(unstandardized.sheetId)
        return false
      }
      return true
    },
    [board, isBlankSheetObj, openStandardizeConfirm, showToast, standardizeCost],
  )

  const openAutoGeneratePoints = useCallback(() => {
    if (readOnly) return
    if (!snap.sheets.length) {
      showToast({ body: '请先上传户型图', type: 'error' })
      return
    }
    if (!ensureStandardizedForAutoGen(activeSheetId)) return
    setSmartGenError(null)
    setSmartGenAuthExpired(false)
    setAutoGenOpen(true)
  }, [activeSheetId, ensureStandardizedForAutoGen, readOnly, showToast, snap.sheets.length])

  const didAutoStandardize = useRef(false)
  useEffect(() => {
    if (didAutoStandardize.current || readOnly || initialFocus?.action !== 'standardize') return
    const sheets = sheetsOf(board.current.current.doc)
    const candidate = sheets.find(
      (s) => !isBlankSheetObj(s) && !isSheetObjStandardized(s, filesRef.current),
    )
    if (!candidate) return
    didAutoStandardize.current = true
    openStandardizeConfirm(candidate.sheetId)
  }, [board, initialFocus?.action, isBlankSheetObj, openStandardizeConfirm, readOnly])

  /** 真云端视觉 AI 智能生成点位：调用服务端识图分房与精准布点，推入 board 历史栈支持一键撤销 */
  const runAutoGeneratePoints = useCallback(async () => {
    if (readOnly || smartGenerating) return
    const targetSheetId = autoGenScope === 'current' ? activeSheetId : null
    if (!ensureStandardizedForAutoGen(targetSheetId)) return
    setSmartGenError(null)
    setSmartGenAuthExpired(false)
    if (dirty && !(await save(true))) {
      const expired = lastSaveAuthExpiredRef.current
      setSmartGenAuthExpired(expired)
      setSmartGenError(
        expired
          ? '登录已过期，请重新登录后继续（未保存画布已暂存本地草稿）'
          : '生成点位前自动保存当前图纸失败，请先保存后重试',
      )
      return
    }
    setSmartGenerating(true)
    try {
      const res = await fetch(`/api/projects/${projectId}/point-map/smart-generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sheetId: targetSheetId,
          includeLighting: autoGenIncludeLighting,
          annotationMode: autoGenAnnotationMode,
        }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        addedPoints?: number
        removedPoints?: number
        addedAreas?: number
        roomsCount?: number
        annotationSummary?: SmartPointAnnotationSummary
        pointMap?: StoredScene
        revision?: string
        savedAt?: string | null
      }
      if (!res.ok || !data.ok || !data.pointMap) {
        if (res.status === 401) setSmartGenAuthExpired(true)
        throw new Error(
          data.error ??
            (res.status === 401 ? '登录已过期，请重新登录' : 'AI 视觉智能布点失败，请稍后重试'),
        )
      }
      const nextDoc = decodeScene(data.pointMap)
      const nextVersion = boardState.current.version + 1
      commit(nextDoc)
      setSavedVersion(nextVersion)
      if (data.revision) sceneRevision.current = data.revision
      if (data.savedAt) draftBase.current = data.savedAt
      setSelection(new Set())
      setAutoGenOpen(false)
      router.refresh()
      const summaryLine = data.annotationSummary
        ? formatAnnotationSummaryToast(data.annotationSummary, data.roomsCount ?? 0)
        : `视觉 AI 已识别 ${data.roomsCount ?? 0} 个真实房间并生成 ${data.addedPoints ?? 0} 个点位`
      showToast({
        body: (
          <span>
            {`${summaryLine}${data.removedPoints ? `（已覆盖原有 ${data.removedPoints} 个点位）` : ''}${data.addedAreas ? `，新增 ${data.addedAreas} 个真实房间区域` : ''}`}
            <span className="mt-0.5 block text-xs opacity-80">
              可随时点击工具栏「撤销」按钮或按 Ctrl/⌘ + Z 恢复原有点位
            </span>
          </span>
        ),
        endContent: (
          <Button size="sm" variant="secondary" label="撤销" onClick={() => board.undo()} />
        ),
      })
    } catch (error) {
      setSmartGenError(error instanceof Error ? error.message : 'AI 视觉智能布点失败，请稍后重试')
    } finally {
      setSmartGenerating(false)
    }
  }, [
    readOnly,
    smartGenerating,
    autoGenScope,
    activeSheetId,
    ensureStandardizedForAutoGen,
    dirty,
    save,
    projectId,
    autoGenIncludeLighting,
    autoGenAnnotationMode,
    boardState,
    commit,
    board,
    router,
    showToast,
  ])

  /* ---------------- 图纸 ---------------- */

  const addSheet = useCallback(
    async (png: Blob, name: string) => {
      const { url, mediaId, width, height } = await uploadImage(png, name, 'sheet')
      const fileId = `sheet-${mediaId ?? Date.now().toString(36)}`
      setFiles((f) => ({
        ...f,
        [fileId]: { id: fileId, dataURL: url, mimeType: 'image/png', created: Date.now() },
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
    [uploadImage, board, commit, fitSheet, showToast],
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
    if (readOnly) return
    setArmed(null)
    setTool('calibrate')
    showToast({ body: '在图纸上沿一段已知长度（如门洞、墙段尺寸）拖一条线，松开后输入真实长度' })
  }, [readOnly, showToast])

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

  /* ---------------- 区域 ---------------- */

  const addAreaAt = useCallback(
    (cx: number, cy: number, areaType = 'living') => {
      const r = createArea(
        board.current.current.doc,
        { x: cx - 110, y: cy - 75, w: 220, h: 150 },
        areaType,
      )
      commit(r.doc)
      setSelection(new Set([r.obj.id]))
      showToast({ body: '已添加区域：拖动顶点调整形状，拖动边的中点可以加顶点' })
    },
    [board, commit, showToast],
  )
  const addArea = useCallback(
    (areaType: string) => {
      const s = sizeRef.current
      const c = toScene(viewportRef.current, s.w / 2, s.h / 2)
      addAreaAt(c.x, c.y, areaType)
    },
    [addAreaAt],
  )
  const createAreaBox = useCallback(
    (box: Box, poly?: Vec[]) => {
      const r = createArea(board.current.current.doc, box, 'living', undefined, poly)
      commit(r.doc)
      setSelection(new Set([r.obj.id]))
      setTool('select')
    },
    [board, commit],
  )
  const updateArea = useCallback(
    (areaId: string, patch: { name?: string; areaType?: string }) =>
      commit((d) => updateAreaOp(d, areaId, patch)),
    [commit],
  )
  // 从区域列表定位前的视角；关闭选中卡片时回到这里（连续切换区域时保留最早的那个视角）
  const viewBeforeFocus = useRef<Viewport | null>(null)
  const focusArea = useCallback(
    (areaId: string) => {
      const a = board.current.current.doc.objects.find((o) => o.id === areaId)
      if (!a || a.kind !== 'area') return
      if (!viewBeforeFocus.current) viewBeforeFocus.current = viewportRef.current
      setSelection(new Set([areaId]))
      animateTo(fitBox(a, sizeRef.current, 0.7, insets))
    },
    [board, animateTo, insets],
  )
  const closeSelectedArea = useCallback(() => {
    setSelection(new Set())
    if (viewBeforeFocus.current) animateTo(viewBeforeFocus.current)
    viewBeforeFocus.current = null
  }, [animateTo])
  // 用 Esc 或点空白处取消选中时不还原视角，但要清掉记录，下次定位重新记
  useEffect(() => {
    if (selection.size === 0) viewBeforeFocus.current = null
  }, [selection])
  const focusTargets = useCallback(
    (ids: string[]) => {
      const d = board.current.current.doc
      const box = unionBox(
        d.objects
          .filter((o) => ids.includes(o.id))
          .map(boxOf)
          .filter((b): b is Box => !!b),
      )
      if (!box) return
      setSelection(new Set(ids))
      focusBox(box, 0.6)
    },
    [board, focusBox],
  )

  /* ---------------- 报价 ---------------- */

  const openQuote = useCallback(
    async (quoteId: string) => {
      if (saving || openingQuote || quotePending.current) return
      setOpeningQuote(true)
      try {
        if (dirty && !readOnly && !(await save(true))) return
        suppressLeaveRef.current = true
        setQuotePickerOpen(false)
        router.push(`/projects/${projectId}/quotes/${quoteId}`)
      } finally {
        setOpeningQuote(false)
      }
    },
    [saving, openingQuote, dirty, readOnly, save, router, projectId],
  )

  const syncQuote = useCallback(
    async (quoteId: string | null) => {
      if (readOnly || saving || openingQuote || quotePending.current) return
      quotePending.current = true
      setSyncingQuote(true)
      let submitted = false
      try {
        if (dirty && !(await save(true))) return
        if (quoteId === null) {
          suppressLeaveRef.current = true
          await new Promise((r) => setTimeout(r, 0))
          quoteForm.current?.requestSubmit()
          submitted = true
          return
        }
        const result = await syncQuoteFromPointMap(quoteId, scope)
        if (!result.ok) return showToast({ body: result.error, type: 'error' })
        suppressLeaveRef.current = true
        setQuotePickerOpen(false)
        router.push(
          `/projects/${projectId}/quotes/${quoteId}${result.pending ? `?pending=${result.pending}` : ''}`,
        )
      } catch {
        showToast({ body: '同步报价失败，请重试', type: 'error' })
      } finally {
        if (!submitted) {
          quotePending.current = false
          setSyncingQuote(false)
        }
      }
    },
    [saving, openingQuote, dirty, save, readOnly, router, projectId, scope, showToast],
  )

  /* ---------------- 导入导出 ---------------- */

  const exportPng = useCallback(async () => {
    const sheet = activeSheet
    if (!sheet) return showToast({ body: '还没有图纸', type: 'error' })
    const dismissLoading = showToast({ body: '正在生成图片…', isAutoHide: false })
    try {
      const { blob, scale } = await exportSheetPng({
        doc: board.current.current.doc,
        files: filesRef.current,
        sheet,
        pack,
        view,
        hidden,
        project: projectName,
        productImage,
        defaults,
      })
      download(blob, `${projectName}-${sheet.name}-点位图.png`)
      showToast({
        body: scale
          ? `已导出（${pack.paper} · 1:${scale}，打印选「实际大小」）`
          : '已导出（图纸未标定，按纸张铺满）',
      })
    } catch (error) {
      showToast({ body: error instanceof Error ? error.message : '导出失败', type: 'error' })
    } finally {
      dismissLoading()
    }
  }, [activeSheet, board, view, hidden, projectName, showToast, productImage, defaults])

  const exportJson = useCallback(() => {
    download(
      new Blob([exportBoardJson(board.current.current.doc, filesRef.current, projectName)], {
        type: 'application/json',
      }),
      `${projectName}-画板.json`,
    )
  }, [board, projectName])

  const importJson = useCallback(
    async (file: File) => {
      try {
        const r = parseBoardJson(await file.text())
        setFiles((f) => ({ ...f, ...r.files }))
        commit(r.doc)
        setSelection(new Set())
        setTimeout(() => fitSheet(sheetsOf(r.doc)[0]?.sheetId ?? null), 60)
        showToast({ body: '已导入，可按 Ctrl/⌘ + Z 撤销；确认无误后保存' })
      } catch (error) {
        showToast({ body: error instanceof Error ? error.message : '导入失败', type: 'error' })
      }
    },
    [commit, fitSheet, showToast],
  )

  /* ---------------- 画布事件 ---------------- */

  const onContextMenu = useCallback(
    ({ hit, scene, local, wrap }: CanvasContext) => {
      if (readOnly) return
      if (armed) {
        setArmed(null)
        return
      }
      const base = { x: local.x, y: local.y, wrapW: wrap.w, wrapH: wrap.h }
      if (hit?.kind === 'symbol') {
        const p = snap.points.find((x) => x.id === hit.id)
        if (!p) return
        setCtxMenu({
          kind: 'point',
          pointId: p.id,
          code: p.code,
          deviceType: p.deviceType,
          areaName: snap.areas.find((a) => a.id === p.areaId)?.name ?? null,
          ...base,
        })
      } else if (hit?.kind === 'area') {
        const a = snap.areas.find((x) => x.id === hit.id)
        if (a)
          setCtxMenu({ kind: 'area', areaId: a.id, name: a.name, areaType: a.areaType, ...base })
      } else setCtxMenu({ kind: 'canvas', sceneX: scene.x, sceneY: scene.y, ...base })
    },
    [readOnly, armed, snap],
  )

  const onDrop = useCallback(
    (data: string, at: Vec) => {
      if (readOnly) return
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
    [readOnly, board, placePoint, placeStripPath],
  )

  const onCalibrateLine = useCallback((sheet: SheetObj, a: Vec, b: Vec) => {
    setCalib({ sheetId: sheet.sheetId, units: Math.hypot(a.x - b.x, a.y - b.y), value: '' })
  }, [])

  // 记录鼠标位置，粘贴时贴到鼠标处
  useEffect(() => {
    const onMove = (e: PointerEvent) => (lastPointer.current = { x: e.clientX, y: e.clientY })
    window.addEventListener('pointermove', onMove)
    return () => window.removeEventListener('pointermove', onMove)
  }, [])

  /* ---------------- 快捷键 ---------------- */

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping() || hasVisibleOverlay()) return
      const mod = e.metaKey || e.ctrlKey
      const key = e.key.toLowerCase()
      const sel = [...selection]
      if (mod && key === 's') {
        e.preventDefault()
        if (!readOnly) void save()
        return
      }
      if (mod && key === '0') {
        e.preventDefault()
        return fitSheet(activeSheetId)
      }
      if (mod && (key === '=' || key === '+')) {
        e.preventDefault()
        return zoomBy(1.2)
      }
      if (mod && key === '-') {
        e.preventDefault()
        return zoomBy(1 / 1.2)
      }
      if (key === 'escape') {
        if (armed) setArmed(null)
        else if (tool !== 'select') setTool('select')
        else setSelection(new Set())
        return
      }
      if (key === 'g' && !mod) return setView({ grid: !view.grid })
      if (key === 'r' && e.shiftKey && !mod) return setView({ rulers: !view.rulers })
      if (!mod && key === 'v') return setTool('select')
      if (!mod && key === 'h') return setTool('pan')
      if (readOnly) return
      if (mod && key === 'z') {
        e.preventDefault()
        return e.shiftKey ? board.redo() : board.undo()
      }
      if (mod && key === 'y') {
        e.preventDefault()
        return board.redo()
      }
      if (!mod && key === 'a') return setTool('area')
      if (!mod && key === 'c') return startCalibrate()
      if (mod && key === 'a') {
        e.preventDefault()
        return setSelection(
          new Set(
            doc.objects.filter((o) => o.kind === 'symbol' && !hidden.has(o.id)).map((o) => o.id),
          ),
        )
      }
      if (!sel.length) return
      if (key === 'delete' || key === 'backspace') {
        e.preventDefault()
        return removeIds(sel)
      }
      if (mod && key === 'd') {
        e.preventDefault()
        return duplicate(sel)
      }
      if (mod && key === 'c') {
        clipboard.current = doc.objects.filter((o) => selection.has(o.id) && o.kind !== 'sheet')
        return showToast({ body: `已复制 ${clipboard.current.length} 个对象` })
      }
      if (key === 'r' && !mod && !e.shiftKey) return rotate(sel, 90)
      const nudge = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }[
        key
      ]
      if (nudge) {
        e.preventDefault()
        const k = e.shiftKey ? 10 : 1
        commit((d) => moveObjects(d, sel, nudge[0] * k, nudge[1] * k))
      }
    }
    const onPaste = (e: KeyboardEvent) => {
      if (
        readOnly ||
        isTyping() ||
        !(e.metaKey || e.ctrlKey) ||
        e.key.toLowerCase() !== 'v' ||
        !clipboard.current.length
      )
        return
      e.preventDefault()
      const src = clipboard.current
      const box = unionBox(src.map(boxOf).filter((b): b is Box => !!b))
      let offset = { x: 24, y: 24 }
      const lp = lastPointer.current
      const wrap = document.querySelector('.point-map-canvas')?.getBoundingClientRect()
      if (
        box &&
        lp &&
        wrap &&
        lp.x >= wrap.left &&
        lp.x <= wrap.right &&
        lp.y >= wrap.top &&
        lp.y <= wrap.bottom
      ) {
        const p = toScene(viewportRef.current, lp.x - wrap.left, lp.y - wrap.top)
        offset = { x: p.x - (box.x + box.w / 2), y: p.y - (box.y + box.h / 2) }
      }
      const r = cloneObjects(board.current.current.doc, src, offset)
      commit(r.doc)
      setSelection(new Set(r.ids))
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('keydown', onPaste)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keydown', onPaste)
    }
  }, [
    selection,
    readOnly,
    save,
    fitSheet,
    activeSheetId,
    zoomBy,
    armed,
    tool,
    view.grid,
    view.rulers,
    setView,
    board,
    startCalibrate,
    doc,
    hidden,
    removeIds,
    duplicate,
    rotate,
    commit,
    showToast,
  ])

  /* ---------------- 派生数据 ---------------- */

  const scopedPoints = useMemo(
    () => snap.points.filter((p) => inPointScope(p.deviceType, scope)),
    [snap.points, scope],
  )
  const missingSheets = snap.sheets.filter((s) => s.missing).length
  const armedDevice =
    armed && armed.symbolId === armed.data.deviceType ? String(armed.data.deviceType) : null
  const armedLabel = armed ? pack.look({ symbolId: armed.symbolId, data: armed.data }).name : ''
  useEffect(() => {
    function handleAction(event: Event) {
      const detail = (event as CustomEvent<AiPageActionDetail>).detail
      if (detail?.projectId !== projectId) return
      const { action } = detail
      if (action !== 'sync-quote' && action !== 'generate-points' && action !== 'open-ai-style')
        return
      event.preventDefault()
      if (readOnly || cropFile) {
        showToast({ body: '当前无法修改点位图，请检查项目权限或完成图纸裁切', type: 'error' })
        return
      }
      if (action === 'sync-quote') {
        if (!scopedPoints.length || saving || quotePending.current) {
          showToast({
            body: scopedPoints.length ? '请等待当前操作完成' : '当前显示范围内没有可同步的点位',
            type: 'error',
          })
          return
        }
        if (quotes.length) setQuotePickerOpen(true)
        else void syncQuote(null)
      } else if (!snap.sheets.length) {
        showToast({ body: '请先上传户型图', type: 'error' })
      } else if (action === 'generate-points') {
        openAutoGeneratePoints()
      } else if (aiCopilot) {
        setAiStyleOpen(true)
      } else {
        showToast({ body: '项目未启用 AI 精装彩平', type: 'error' })
      }
    }
    window.addEventListener(AI_PAGE_ACTION, handleAction)
    return () => window.removeEventListener(AI_PAGE_ACTION, handleAction)
  }, [
    aiCopilot,
    cropFile,
    openAutoGeneratePoints,
    projectId,
    quotes.length,
    readOnly,
    saving,
    scopedPoints.length,
    showToast,
    snap.sheets.length,
    syncQuote,
  ])

  /** 打开弹窗时把「当前楼层」底图带过去（原来带图跳转用的是 snap.sheets[0]，会带错楼层） */
  const aiStyleSource: StyleTransferHandoff | null = (() => {
    const image = activeSheet?.fileId ? files[activeSheet.fileId]?.dataURL : undefined
    // 底图可能还在上传中 / 媒体库读取失败：没图就不预载，让用户自己在弹窗里传
    return image ? { image, name: activeSheet?.name || '户型图' } : null
  })()

  const activeSheetIsBlank =
    !activeSheet?.fileId ||
    activeSheet.fileId === BLANK_SHEET_FILE_ID ||
    files[activeSheet.fileId]?.dataURL === BLANK_SHEET_URL
  const activeBackdrop = getSheetBackdropFromObj(activeSheet, files)

  const runStandardize = useCallback(async () => {
    const targetId = standardizeConfirmSheetId
    if (!targetId || standardizing || readOnly) return
    setStandardizeError(null)
    setStandardizeAuthExpired(false)
    if (dirty && !(await save(true))) {
      const expired = lastSaveAuthExpiredRef.current
      setStandardizeAuthExpired(expired)
      setStandardizeError(
        expired
          ? '登录已过期，请重新登录后继续（未保存画布已暂存本地草稿）'
          : '规范复刻前自动保存点位图失败，请先保存后重试',
      )
      return
    }
    setStandardizing(true)
    try {
      const res = await fetch(`/api/projects/${projectId}/point-map/standardize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sheetId: targetId }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        sheetId?: string
        mediaId?: string
        url?: string
        originalImageUrl?: string | null
        originalMediaId?: string | null
        standardizedImageUrl?: string | null
        standardizedMediaId?: string | null
        revision?: string
        savedAt?: string | null
      }
      if (!res.ok || !data.ok || !data.url || !data.sheetId) {
        if (res.status === 401) setStandardizeAuthExpired(true)
        throw new Error(
          data.error ??
            (res.status === 401 ? '登录已过期，请重新登录' : '户型图规范复刻失败，请稍后重试'),
        )
      }
      const next = applyBackdropUpdateToBoard({
        doc: boardState.current.doc,
        files: filesRef.current,
        sheetId: data.sheetId,
        mode: 'standardized',
        url: data.url,
        mediaId: data.mediaId ?? null,
        originalImageUrl: data.originalImageUrl ?? null,
        originalMediaId: data.originalMediaId ?? null,
        standardizedImageUrl: data.standardizedImageUrl ?? data.url,
        standardizedMediaId: data.standardizedMediaId ?? data.mediaId ?? null,
      })
      if (next) {
        setFiles(next.files)
        const nextVersion = boardState.current.version + 1
        board.reset(next.doc)
        setSavedVersion(nextVersion)
      }
      if (data.revision) sceneRevision.current = data.revision
      if (data.savedAt) draftBase.current = data.savedAt
      setStandardizeConfirmSheetId(null)
      setStandardizeBannerSheet(null)
      showToast({ body: '已规范复刻为繁梦标准建筑白底图，可随时 0 扣费切回原图' })
    } catch (error) {
      setStandardizeError(error instanceof Error ? error.message : '户型图规范复刻失败，请稍后重试')
    } finally {
      setStandardizing(false)
    }
  }, [
    standardizeConfirmSheetId,
    standardizing,
    readOnly,
    dirty,
    save,
    projectId,
    board,
    boardState,
    showToast,
  ])

  const switchSheetBackdrop = useCallback(
    (mode: SheetBackdropMode) => {
      if (readOnly || !activeSheet || !activeBackdrop) return
      if (activeBackdrop.activeBackdrop === mode) return
      const nextUrl =
        mode === 'standardized'
          ? activeBackdrop.standardizedImageUrl
          : activeBackdrop.originalImageUrl
      const nextMediaId =
        mode === 'standardized'
          ? activeBackdrop.standardizedMediaId
          : activeBackdrop.originalMediaId
      if (!nextUrl) return
      const next = applyBackdropUpdateToBoard({
        doc: boardState.current.doc,
        files: filesRef.current,
        sheetId: activeSheet.sheetId,
        mode,
        url: nextUrl,
        mediaId: nextMediaId,
        originalImageUrl: activeBackdrop.originalImageUrl,
        originalMediaId: activeBackdrop.originalMediaId,
        standardizedImageUrl: activeBackdrop.standardizedImageUrl,
        standardizedMediaId: activeBackdrop.standardizedMediaId,
      })
      if (!next) return
      setFiles(next.files)
      commit(next.doc)
      setTimeout(() => void saveRef.current(true), 120)
      showToast({
        body:
          mode === 'standardized'
            ? '已切换为规范建筑白底图（0 扣费）'
            : '已切回原上传户型图（0 扣费）',
      })
    },
    [readOnly, activeSheet, activeBackdrop, boardState, commit, showToast],
  )

  return (
    <div
      ref={editorRootRef}
      className={cn(
        'full-bleed-page flex flex-col bg-canvas text-foreground',
        isFullscreen ? 'fixed inset-0 z-50 m-0 h-svh w-screen' : 'min-h-0 flex-1 overflow-hidden',
      )}
    >
      <form ref={quoteForm} action={createQuoteFromProject} className="hidden">
        <input type="hidden" name="projectId" value={projectId} />
        <input type="hidden" name="scope" value={scope} />
      </form>
      <input
        ref={fileInput}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) setCropFile(f)
          e.target.value = ''
        }}
      />
      <input
        ref={dwgInput}
        type="file"
        accept=".dwg"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) void importDwg(f)
          e.target.value = ''
        }}
      />
      <input
        ref={jsonInput}
        type="file"
        accept=".json,.excalidraw,application/json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) void importJson(f)
          e.target.value = ''
        }}
      />

      <PointMapToolbar
        snap={snap}
        activeSheet={activeSheet}
        sheetObjs={sheetObjs}
        activeSheetId={activeSheetId}
        scopedPoints={scopedPoints}
        fitSheet={fitSheet}
        readOnly={readOnly}
        setRenaming={setRenaming}
        commit={commit}
        setConfirmDelete={setConfirmDelete}
        activeSheetIsBlank={activeSheetIsBlank}
        activeBackdrop={activeBackdrop}
        switchSheetBackdrop={switchSheetBackdrop}
        standardizeCost={standardizeCost}
        standardizing={standardizing}
        openStandardizeConfirm={openStandardizeConfirm}
        openAutoGeneratePoints={openAutoGeneratePoints}
        tool={tool}
        armed={armed}
        setArmed={setArmed}
        startCalibrate={startCalibrate}
        setTool={setTool}
        board={board}
        zoomBy={zoomBy}
        zoomPct={zoomPct}
        view={view}
        setView={setView}
        scope={scope}
        setScope={setScope}
        setSelection={setSelection}
        exportPng={exportPng}
        exportJson={exportJson}
        plugins={plugins}
        openLinkedPage={openLinkedPage}
        projectId={projectId}
        jsonInput={jsonInput}
        isFullscreen={isFullscreen}
        toggleFullscreen={toggleFullscreen}
        mobilePlaceOpen={mobilePlaceOpen}
        setMobilePlaceOpen={setMobilePlaceOpen}
        cropFile={cropFile}
        fileInput={fileInput}
        uploadMenuEnabled={uploadMenuEnabled}
        converting={converting}
        dwgEnabled={dwgEnabled}
        dwgInput={dwgInput}
        activeQuote={activeQuote}
        dirty={dirty}
        projectName={projectName}
        saving={saving}
        openingQuote={openingQuote}
        syncingQuote={syncingQuote}
        openQuote={openQuote}
        syncQuote={syncQuote}
        quotes={quotes}
        save={save}
      />

      {cropFile ? (
        <SheetCropper file={cropFile} onCancel={cancelCrop} onConfirm={addSheet} />
      ) : null}

      {/* ==================== 主体：户型图画布 + 右栏（设备与属性） ==================== */}
      <div className={cn('flex min-h-0 flex-1 flex-col lg:flex-row', cropFile && 'hidden')}>
        <PointMapCanvasPane
          doc={doc}
          files={files}
          view={view}
          viewport={viewport}
          setViewport={setViewport}
          onSize={onSize}
          tool={tool}
          armed={armed}
          selection={selection}
          setSelection={setSelection}
          setCtxMenu={setCtxMenu}
          hidden={hidden}
          readOnly={readOnly}
          mounted={mounted}
          resolvedTheme={resolvedTheme}
          ready={ready}
          activeSheetId={activeSheetId}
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
          standardizeBannerSheet={standardizeBannerSheet}
          activeSheet={activeSheet}
          activeBackdrop={activeBackdrop}
          standardizeCost={standardizeCost}
          openStandardizeConfirm={openStandardizeConfirm}
          setStandardizeBannerSheet={setStandardizeBannerSheet}
          ctxMenu={ctxMenu}
          updatePointType={updatePointType}
          duplicate={duplicate}
          removeIds={removeIds}
          updateArea={updateArea}
          addAreaAt={addAreaAt}
          fitSheet={fitSheet}
          draft={draft}
          serverUpdatedAt={serverUpdatedAt}
          setFiles={setFiles}
          setDraft={setDraft}
          showToast={showToast}
          projectId={projectId}
          notices={notices}
          missingSheets={missingSheets}
          setNotices={setNotices}
          snap={snap}
          dwgEnabled={dwgEnabled}
          aiCopilot={aiCopilot}
          onTriggerUpload={() => fileInput.current?.click()}
        />

        <PointMapInspector
          products={products}
          scopedPoints={scopedPoints}
          productById={productById}
          defaults={defaults}
          plugins={plugins}
          snap={snap}
          doc={doc}
          selection={selection}
          readOnly={readOnly}
          commit={commit}
          isFullscreen={isFullscreen}
          activeRightPanel={activeRightPanel}
          mobilePlaceOpen={mobilePlaceOpen}
          setMobilePlaceOpen={setMobilePlaceOpen}
          updatePointType={updatePointType}
          duplicate={duplicate}
          removeIds={removeIds}
          rotate={rotate}
          updateArea={updateArea}
          closeSelectedArea={closeSelectedArea}
          tab={tab}
          setTab={setTab}
          armedDevice={armedDevice}
          setTool={setTool}
          setArmed={setArmed}
          armed={armed}
          activeSheet={activeSheet}
          addArea={addArea}
          focusArea={focusArea}
          platform={platform}
          selecting={selecting}
          saving={saving}
          autoSelect={autoSelect}
          focusTargets={focusTargets}
          scope={scope}
        />
      </div>

      {cropFile ? null : (
        <PointMapStatusBar
          sheetName={activeSheet?.name ?? null}
          sheetIndex={activeSheet ? snap.sheets.findIndex((s) => s.id === activeSheet.sheetId) : -1}
          totalSheets={snap.sheets.length}
          scope={scope}
          scopedPointCount={scopedPoints.length}
          totalPointCount={snap.points.length}
          calibrated={Boolean(activeSheet?.mmPerUnit)}
          mmPerUnit={activeSheet?.mmPerUnit ?? null}
          scaleSource={activeSheet?.scaleSource ?? null}
          sheetW={activeSheet?.w}
          sheetH={activeSheet?.h}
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
        quotePickerOpen={quotePickerOpen}
        setQuotePickerOpen={setQuotePickerOpen}
        scope={scope}
        quotes={quotes}
        activeQuote={activeQuote}
        syncingQuote={syncingQuote}
        syncQuote={syncQuote}
        autoGenOpen={autoGenOpen}
        setAutoGenOpen={setAutoGenOpen}
        autoGenScope={autoGenScope}
        setAutoGenScope={setAutoGenScope}
        activeSheet={activeSheet}
        autoGenIncludeLighting={autoGenIncludeLighting}
        setAutoGenIncludeLighting={setAutoGenIncludeLighting}
        autoGenAnnotationMode={autoGenAnnotationMode}
        setAutoGenAnnotationMode={setAutoGenAnnotationMode}
        activeSheetId={activeSheetId}
        smartPointsCost={smartPointsCost}
        smartGenerating={smartGenerating}
        smartGenStage={null}
        smartGenError={smartGenError}
        smartGenAuthExpired={smartGenAuthExpired}
        runAutoGeneratePoints={runAutoGeneratePoints}
        standardizeConfirmSheetId={standardizeConfirmSheetId}
        standardizing={standardizing}
        setStandardizeConfirmSheetId={setStandardizeConfirmSheetId}
        standardizeCost={standardizeCost}
        standardizeError={standardizeError}
        standardizeAuthExpired={standardizeAuthExpired}
        runStandardize={runStandardize}
        aiStyleOpen={aiStyleOpen}
        setAiStyleOpen={setAiStyleOpen}
        aiStyleSource={aiStyleSource}
        aiCopilot={aiCopilot}
      />
    </div>
  )
}
