'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@astryxdesign/core/Button'
import type { useBoardHistory } from '@/board/core/history'
import { sheetsOf } from '@/board/core/ops'
import type { BoardFile, SheetObj } from '@/board/core/types'
import { decodeScene, encodeDoc } from '@/board/packs/smart-home/codec'
import { coverageChanged } from '@/board/packs/smart-home/coverage'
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
import { registerLeaveGuard } from '@/lib/leave-guard'
import type { ProjectDefaults } from '@/lib/point-map-items'
import {
  DEFAULT_SMART_POINT_ANNOTATION_MODE,
  formatAnnotationSummaryToast,
  type SmartPointAnnotationMode,
  type SmartPointAnnotationSummary,
} from '@/lib/point-map-smart-vision-core'
import { BLANK_SHEET_FILE_ID, BLANK_SHEET_URL } from '@/lib/point-markers'
import type { PointScope } from '@/lib/point-scopes'
import { compactScene, inlineFileIds, type SceneFile, type StoredScene } from '@/lib/point-scene'
import type { StyleTransferHandoff } from '@/lib/style-templates'
import type { SelectionTier } from '@/plugins/smart-select/auto-select'
import { syncQuoteFromPointMap } from '../quotes/actions'
import { draftKey, type Draft } from './editor-model'
import type { usePointMapToast } from './point-map-toast'
import { formatUploadNetworkError, SHEET_UPLOAD_TIMEOUT_MS } from './sheet-cropper'

function buildHttpError(
  res: Response,
  dataError: string | undefined,
  fallback: string,
): Error & { status?: number } {
  const err = new Error(
    dataError ?? (res.status === 401 ? '登录已过期，请重新登录' : fallback),
  ) as Error & { status?: number }
  err.status = res.status
  return err
}

/** 判断目标路由是否属于当前项目内的同项目页签（报价 / 3D 空间 / 项目信息等） */
export function isSameProjectHref(projectId: string, targetHref?: string): boolean {
  if (!targetHref) return false
  let pathname = targetHref
  if (/^https?:\/\//i.test(targetHref)) {
    try {
      pathname = new URL(targetHref).pathname
    } catch {
      return false
    }
  }
  const cleanPath = pathname.split(/[?#]/)[0]?.replace(/\/+$/, '') ?? ''
  const base = `/projects/${projectId}`
  return cleanPath === base || cleanPath.startsWith(`${base}/`)
}

/** 统一管理点位图持久化（自动保存/本地草稿/冲突保护/报价同步）与 AI 识图、规范复刻及侧边栏动作桥接 */
export function usePointMapSession({
  projectId,
  initialScene,
  serverUpdatedAt,
  serverRevision,
  needsSave,
  readOnly,
  scope,
  aiCopilot,
  standardizeCost,
  initialAction,
  cropFile,
  board,
  files,
  filesRef,
  setFiles,
  setSelection,
  setDefaults,
  fitSheet,
  activeSheet,
  activeSheetId,
  sheetCount,
  scopedPointCount,
  quotesCount,
  showToast,
}: {
  projectId: string
  initialScene: StoredScene
  serverUpdatedAt: string | null
  serverRevision: string
  needsSave: boolean
  readOnly: boolean
  scope: PointScope
  aiCopilot: boolean
  standardizeCost: number
  initialAction?: string | null
  cropFile: File | null
  board: ReturnType<typeof useBoardHistory>
  files: Record<string, BoardFile>
  filesRef: React.RefObject<Record<string, BoardFile>>
  setFiles: React.Dispatch<React.SetStateAction<Record<string, BoardFile>>>
  setSelection: React.Dispatch<React.SetStateAction<Set<string>>>
  setDefaults: React.Dispatch<React.SetStateAction<ProjectDefaults>>
  fitSheet: (sheetId: string | null, animate?: boolean) => void
  activeSheet: SheetObj | null
  activeSheetId: string | null
  sheetCount: number
  scopedPointCount: number
  quotesCount: number
  showToast: ReturnType<typeof usePointMapToast>
}) {
  const router = useRouter()
  const { doc, commit, current: boardState } = board
  const [savedVersion, setSavedVersion] = useState<number | null>(needsSave ? -1 : 0)
  const [saving, setSaving] = useState(false)
  const [selecting, setSelecting] = useState(false)
  const [syncingQuote, setSyncingQuote] = useState(false)
  const [quotePickerOpen, setQuotePickerOpen] = useState(false)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [effectiveStandardizeCost, setEffectiveStandardizeCost] = useState<number>(standardizeCost)

  const [autoGenOpen, setAutoGenOpen] = useState(false)
  const [allowOriginalFallback, setAllowOriginalFallback] = useState(false)
  const [smartGenerating, setSmartGenerating] = useState(false)
  const [smartGenError, setSmartGenError] = useState<string | null>(null)
  const [smartGenAuthExpired, setSmartGenAuthExpired] = useState(false)
  const [autoGenScope, setAutoGenScope] = useState<'current' | 'all'>('current')
  const [autoGenIncludeLighting, setAutoGenIncludeLighting] = useState(true)
  const [autoGenAnnotationMode, setAutoGenAnnotationMode] = useState<SmartPointAnnotationMode>(
    DEFAULT_SMART_POINT_ANNOTATION_MODE,
  )
  const [aiStyleOpen, setAiStyleOpen] = useState(false)
  const [standardizeConfirmSheetId, setStandardizeConfirmSheetId] = useState<string | null>(null)
  const [standardizing, setStandardizing] = useState(false)
  const [realigningWall, setRealigningWall] = useState(false)
  const [standardizeError, setStandardizeError] = useState<string | null>(null)
  const [standardizeAuthExpired, setStandardizeAuthExpired] = useState(false)
  const [standardizeBannerSheet, setStandardizeBannerSheet] = useState<{
    sheetId: string
    name: string
  } | null>(null)

  const inFlightSave = useRef<{ version: number; result: Promise<boolean> } | null>(null)
  const draftBase = useRef(serverUpdatedAt)
  const sceneRevision = useRef(serverRevision)
  const coverageSave = useRef({ doc, pending: -1, attempted: -1 })
  const lastSaveAuthExpiredRef = useRef(false)
  const quotePending = useRef(false)
  const suppressLeaveRef = useRef(false)
  const quoteForm = useRef<HTMLFormElement>(null)

  // 首次版本号为 0；needsSave 时用 -1 让页面一打开就处于「未保存」
  const dirty = !readOnly && savedVersion !== board.version

  // 侧边栏 AI 工具改了服务端点位图并 router.refresh() 时，无未保存修改就直接换成最新内容
  const prevInitial = useRef(initialScene)
  useEffect(() => {
    if (prevInitial.current === initialScene) return
    prevInitial.current = initialScene
    if (dirty || (serverRevision && serverRevision === sceneRevision.current)) return
    draftBase.current = serverUpdatedAt
    sceneRevision.current = serverRevision
    const decoded = decodeScene(initialScene)
    board.reset(decoded)
    setFiles({ ...initialScene.files })
    setSelection(new Set())
    setSavedVersion(null)
    const firstSheetId = sheetsOf(decoded)[0]?.sheetId ?? null
    setTimeout(() => fitSheet(firstSheetId), 60)
  }, [
    initialScene,
    dirty,
    board,
    fitSheet,
    serverUpdatedAt,
    serverRevision,
    setFiles,
    setSelection,
  ])

  // reset 后把当前版本记为已保存
  useEffect(() => {
    if (savedVersion === null) setSavedVersion(board.version)
  }, [savedVersion, board.version])

  const currentScene = useCallback(
    () =>
      compactScene(
        encodeDoc(boardState.current.doc),
        filesRef.current as Record<string, SceneFile>,
        {
          viewBackgroundColor: '#ffffff',
          ...(initialScene.appState?.ownerPlannerModules !== undefined
            ? { ownerPlannerModules: initialScene.appState.ownerPlannerModules }
            : {}),
        },
      ),
    [boardState, filesRef, initialScene.appState?.ownerPlannerModules],
  )

  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => {
      if (!suppressLeaveRef.current) e.preventDefault()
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
      const controller = new AbortController()
      let timedOut = false
      const timer = setTimeout(() => {
        timedOut = true
        controller.abort()
      }, SHEET_UPLOAD_TIMEOUT_MS)
      let res: Response
      try {
        res = await fetch(`/projects/${projectId}/point-map/sheets`, {
          method: 'POST',
          body,
          signal: controller.signal,
        })
      } catch (error) {
        throw new Error(formatUploadNetworkError(error, timedOut), { cause: error })
      } finally {
        clearTimeout(timer)
      }
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        error?: string
        url?: string
        mediaId?: string
        width?: number | null
        height?: number | null
      }
      if (!res.ok || !data.ok || !data.url) {
        throw buildHttpError(res, data.error, '图片上传失败，请稍后重试')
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
        if (!res.ok || !data.ok) throw buildHttpError(res, data.error, '保存失败，请稍后重试')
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
        if ((error as { status?: number } | null)?.status === 401) {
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
    [boardState, currentScene, uploadImage, projectId, router, showToast, writeDraft, setFiles],
  )

  const save = useCallback(
    async (automatic = false, { ensureLatest = !automatic }: { ensureLatest?: boolean } = {}) => {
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
        if (!ensureLatest || version === boardState.current.version) return true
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
    return registerLeaveGuard(async (targetHref) => {
      if (suppressLeaveRef.current) return true
      const saved = await saveRef.current(true, { ensureLatest: true })
      if (saved) return true
      // 同项目内切换（报价 / 3D 空间 / 项目信息等）：保存报错时已弹错误 toast，直接阻断切页防丢数据，不弹确认框
      if (isSameProjectHref(projectId, targetHref)) return false
      return window.confirm('点位图保存失败，仍要离开吗？未保存的修改会丢失。')
    })
  }, [dirty, projectId, readOnly])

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
    [dirty, save, projectId, scope, setDefaults, showToast],
  )

  /** 跳转前先保存，避免把未保存的点位图带走 */
  const openLinkedPage = useCallback(
    async (href: string) => {
      if (dirty && !readOnly && !(await save(true, { ensureLatest: true }))) return
      suppressLeaveRef.current = true
      router.push(href)
    },
    [dirty, readOnly, save, router],
  )

  const syncQuote = useCallback(
    async (quoteId: string | null) => {
      if (readOnly || saving || quotePending.current) return
      quotePending.current = true
      setSyncingQuote(true)
      let submitted = false
      try {
        if (dirty && !(await save(true, { ensureLatest: true }))) return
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
    [saving, dirty, save, readOnly, router, projectId, scope, showToast],
  )

  /* ---------------- AI 识图布点 / 规范复刻 / 侧边栏桥接 ---------------- */

  const isBlankSheetObj = useCallback(
    (sheet: SheetObj | null) => {
      if (!sheet?.fileId || sheet.fileId === BLANK_SHEET_FILE_ID) return true
      return filesRef.current[sheet.fileId]?.dataURL === BLANK_SHEET_URL
    },
    [filesRef],
  )

  const openStandardizeConfirm = useCallback((sheetId: string) => {
    setStandardizeBannerSheet(null)
    setStandardizeError(null)
    setStandardizeAuthExpired(false)
    setStandardizeConfirmSheetId(sheetId)
  }, [])

  const ensureStandardizedForAutoGen = useCallback(
    (targetSheetId: string | null, skipGate = false) => {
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
      if (skipGate) return true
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
    [board, filesRef, isBlankSheetObj, openStandardizeConfirm, showToast, standardizeCost],
  )

  const openAutoGeneratePoints = useCallback(() => {
    if (readOnly) return
    if (!sheetCount) return showToast({ body: '请先上传户型图', type: 'error' })
    setAllowOriginalFallback(false)
    if (!ensureStandardizedForAutoGen(activeSheetId, false)) return
    setSmartGenError(null)
    setSmartGenAuthExpired(false)
    setAutoGenOpen(true)
  }, [activeSheetId, ensureStandardizedForAutoGen, readOnly, showToast, sheetCount])

  /** 规范复刻失败或用户显式跳过时，允许直接基于原图打开 AI 视觉智能布点弹窗（原图完整保留不覆盖）。 */
  const skipStandardizeAndOpenAutoGen = useCallback(() => {
    if (readOnly || standardizing) return
    setStandardizeConfirmSheetId(null)
    setStandardizeBannerSheet(null)
    setStandardizeError(null)
    setAllowOriginalFallback(true)
    setSmartGenError(null)
    setSmartGenAuthExpired(false)
    setAutoGenOpen(true)
  }, [readOnly, standardizing])

  const didAutoStandardize = useRef(false)
  useEffect(() => {
    if (didAutoStandardize.current || readOnly || initialAction !== 'standardize') return
    const candidate = sheetsOf(board.current.current.doc).find(
      (s) => !isBlankSheetObj(s) && !isSheetObjStandardized(s, filesRef.current),
    )
    if (!candidate) return
    didAutoStandardize.current = true
    openStandardizeConfirm(candidate.sheetId)
  }, [board, filesRef, initialAction, isBlankSheetObj, openStandardizeConfirm, readOnly])

  const saveBeforeAiAction = useCallback(
    async (
      failMsg: string,
      setError: (msg: string | null) => void,
      setAuthExpired: (expired: boolean) => void,
    ) => {
      setError(null)
      setAuthExpired(false)
      if (!dirty || (await save(true))) return true
      const expired = lastSaveAuthExpiredRef.current
      setAuthExpired(expired)
      setError(expired ? '登录已过期，请重新登录后继续（未保存画布已暂存本地草稿）' : failMsg)
      return false
    },
    [dirty, save],
  )

  /** 真云端视觉 AI 智能生成点位：调用服务端识图分房与精准布点，推入 board 历史栈支持一键撤销 */
  const runAutoGeneratePoints = useCallback(async () => {
    if (readOnly || smartGenerating) return
    const targetSheetId = autoGenScope === 'current' ? activeSheetId : null
    if (!ensureStandardizedForAutoGen(targetSheetId, allowOriginalFallback)) return
    const saved = await saveBeforeAiAction(
      '生成点位前自动保存当前图纸失败，请先保存后重试',
      setSmartGenError,
      setSmartGenAuthExpired,
    )
    if (!saved) return
    setSmartGenerating(true)
    try {
      const res = await fetch(`/api/projects/${projectId}/point-map/smart-generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sheetId: targetSheetId,
          includeLighting: autoGenIncludeLighting,
          annotationMode: autoGenAnnotationMode,
          ...(allowOriginalFallback ? { allowOriginalFallback: true } : {}),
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
        charged?: number
        nextStandardizeCost?: number
      }
      if (!res.ok || !data.ok || !data.pointMap) {
        if (res.status === 401) setSmartGenAuthExpired(true)
        throw buildHttpError(res, data.error, 'AI 视觉智能布点失败，请稍后重试')
      }
      const nextVersion = boardState.current.version + 1
      commit(decodeScene(data.pointMap))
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
    allowOriginalFallback,
    ensureStandardizedForAutoGen,
    saveBeforeAiAction,
    projectId,
    autoGenIncludeLighting,
    autoGenAnnotationMode,
    boardState,
    commit,
    setSelection,
    board,
    router,
    showToast,
  ])

  const runStandardize = useCallback(async () => {
    const targetId = standardizeConfirmSheetId
    if (!targetId || standardizing || readOnly) return
    const saved = await saveBeforeAiAction(
      '规范复刻前自动保存点位图失败，请先保存后重试',
      setStandardizeError,
      setStandardizeAuthExpired,
    )
    if (!saved) return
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
        wallAligned?: boolean
        wallAlignVersion?: number
        revision?: string
        savedAt?: string | null
        charged?: number
        nextStandardizeCost?: number
      }
      if (!res.ok || !data.ok || !data.url || !data.sheetId) {
        if (res.status === 401) setStandardizeAuthExpired(true)
        throw buildHttpError(res, data.error, '户型图规范复刻失败，请稍后重试')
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
        wallAligned: data.wallAligned === true,
        ...(typeof data.wallAlignVersion === 'number'
          ? { wallAlignVersion: data.wallAlignVersion }
          : {}),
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
      setAllowOriginalFallback(false)
      setEffectiveStandardizeCost((prev) =>
        typeof data.nextStandardizeCost === 'number'
          ? data.nextStandardizeCost
          : prev === 0
            ? FLOORPLAN_STANDARDIZE_DEFAULT_COST
            : prev,
      )
      router.refresh()
      showToast({
        body:
          data.charged === 0
            ? '已规范复刻为繁梦标准建筑白底图（首单免费 · 0 积分），可随时 0 扣费切回原图'
            : '已规范复刻为繁梦标准建筑白底图，可随时 0 扣费切回原图',
      })
    } catch (error) {
      setStandardizeError(error instanceof Error ? error.message : '户型图规范复刻失败，请稍后重试')
    } finally {
      setStandardizing(false)
    }
  }, [
    standardizeConfirmSheetId,
    standardizing,
    readOnly,
    saveBeforeAiAction,
    projectId,
    board,
    boardState,
    filesRef,
    setFiles,
    router,
    showToast,
  ])

  const activeSheetIsBlank =
    !activeSheet?.fileId ||
    activeSheet.fileId === BLANK_SHEET_FILE_ID ||
    files[activeSheet.fileId]?.dataURL === BLANK_SHEET_URL

  const activeBackdrop = useMemo(
    () => getSheetBackdropFromObj(activeSheet, files),
    [activeSheet, files],
  )

  /** 打开弹窗时把「当前楼层」底图带过去（memo 稳定引用，避免平移/缩放触发弹窗重渲染） */
  const aiStyleSource: StyleTransferHandoff | null = useMemo(() => {
    const image = activeSheet?.fileId ? files[activeSheet.fileId]?.dataURL : undefined
    return image ? { image, name: activeSheet?.name || '户型图' } : null
  }, [activeSheet?.fileId, activeSheet?.name, files])

  const switchSheetBackdrop = useCallback(
    (mode: SheetBackdropMode) => {
      if (readOnly || !activeSheet || !activeBackdrop || activeBackdrop.activeBackdrop === mode)
        return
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
        wallAligned: activeBackdrop.wallAligned,
        wallAlignVersion: activeBackdrop.wallAlignVersion,
      })
      if (!next) return
      setFiles(next.files)
      commit(next.doc)
      setTimeout(() => void saveRef.current(true), 120)
      showToast({
        body:
          mode === 'standardized'
            ? '已切换为规范建筑白底图（0 扣费）'
            : activeBackdrop.wallAligned === true
              ? '已切回原上传户型图（0 扣费，实墙已 1:1 对齐，点位精准保留）'
              : '已切回原上传户型图（0 扣费，点位已按规范图临时隐藏）',
      })
    },
    [readOnly, activeSheet, activeBackdrop, boardState, filesRef, setFiles, commit, showToast],
  )

  const runRealignWall = useCallback(async () => {
    if (readOnly || !activeSheet || !activeBackdrop?.standardizedImageUrl || realigningWall) return
    const targetSheetId = activeSheet.sheetId
    let saveErrorMsg: string | null = null
    const saved = await saveBeforeAiAction(
      '对齐墙体前自动保存当前图纸失败，请先保存后重试（未保存编辑已保留）',
      (msg) => {
        saveErrorMsg = msg
      },
      () => {},
    )
    if (!saved) {
      showToast({
        body: saveErrorMsg ?? '对齐墙体前自动保存失败，请先保存后重试',
        type: 'error',
      })
      return
    }
    setRealigningWall(true)
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/point-map/realign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sheetId: targetSheetId }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        aligned?: boolean
        reason?: string
        url?: string
        mediaId?: string
        standardizedImageUrl?: string
        revision?: string
        savedAt?: string | null
        message?: string
        error?: string
      }
      if (!res.ok || !data.ok) {
        showToast({ body: data.error || '实墙对齐失败，请稍后重试', type: 'error' })
        return
      }
      const nextUrl = data.standardizedImageUrl ?? data.url ?? activeBackdrop.standardizedImageUrl
      const nextMediaId = data.mediaId ?? activeBackdrop.standardizedMediaId
      const verifiedAligned = data.aligned === true || data.reason === 'already-aligned'
      const next = applyBackdropUpdateToBoard({
        doc: boardState.current.doc,
        files: filesRef.current,
        sheetId: targetSheetId,
        mode: 'standardized',
        url: nextUrl,
        mediaId: nextMediaId,
        originalImageUrl: activeBackdrop.originalImageUrl,
        originalMediaId: activeBackdrop.originalMediaId,
        standardizedImageUrl: nextUrl,
        standardizedMediaId: nextMediaId,
        wallAligned: verifiedAligned,
        wallAlignVersion: 2,
      })
      if (next) {
        setFiles(next.files)
        const nextVersion = boardState.current.version + 1
        board.reset(next.doc)
        setSavedVersion(nextVersion)
      }
      if (data.revision) sceneRevision.current = data.revision
      if (data.savedAt) draftBase.current = data.savedAt
      router.refresh()
      showToast({ body: data.message || '已完成实墙 1:1 像素对齐（免费）' })
    } catch {
      showToast({ body: '网络异常，实墙对齐未完成', type: 'error' })
    } finally {
      setRealigningWall(false)
    }
  }, [
    readOnly,
    activeSheet,
    activeBackdrop,
    realigningWall,
    saveBeforeAiAction,
    projectId,
    board,
    boardState,
    filesRef,
    setFiles,
    router,
    showToast,
  ])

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
        if (!scopedPointCount || saving || quotePending.current) {
          showToast({
            body: scopedPointCount ? '请等待当前操作完成' : '当前显示范围内没有可同步的点位',
            type: 'error',
          })
          return
        }
        if (quotesCount) setQuotePickerOpen(true)
        else void syncQuote(null)
      } else if (!sheetCount) {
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
    quotesCount,
    readOnly,
    saving,
    scopedPointCount,
    sheetCount,
    showToast,
    syncQuote,
  ])

  return {
    dirty,
    saving,
    draft,
    setDraft,
    selecting,
    syncingQuote,
    quotePickerOpen,
    setQuotePickerOpen,
    quoteForm,
    uploadImage,
    save,
    saveRef,
    autoSelect,
    openLinkedPage,
    syncQuote,
    autoGenOpen,
    setAutoGenOpen,
    allowOriginalFallback,
    smartGenerating,
    smartGenError,
    smartGenAuthExpired,
    autoGenScope,
    setAutoGenScope,
    autoGenIncludeLighting,
    setAutoGenIncludeLighting,
    autoGenAnnotationMode,
    setAutoGenAnnotationMode,
    aiStyleOpen,
    setAiStyleOpen,
    aiStyleSource,
    standardizeConfirmSheetId,
    setStandardizeConfirmSheetId,
    standardizing,
    realigningWall,
    standardizeError,
    standardizeAuthExpired,
    standardizeBannerSheet,
    setStandardizeBannerSheet,
    effectiveStandardizeCost,
    activeSheetIsBlank,
    activeBackdrop,
    openStandardizeConfirm,
    openAutoGeneratePoints,
    skipStandardizeAndOpenAutoGen,
    runAutoGeneratePoints,
    runStandardize,
    runRealignWall,
    switchSheetBackdrop,
  }
}
