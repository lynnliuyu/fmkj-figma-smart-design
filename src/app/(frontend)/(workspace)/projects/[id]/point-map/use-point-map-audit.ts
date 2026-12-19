'use client'

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'

import type { BoardDoc, BoardFile } from '@/board/core/types'
import { encodeDoc } from '@/board/packs/smart-home/codec'
import {
  auditIgnoreStorageKey,
  auditPointMap,
  filterAuditFindings,
  type FilteredAuditResult,
  type PointMapAuditFinding,
  type PointMapAuditReport,
  type PointMapAuditSeverity,
} from '@/lib/point-map-audit'

const IGNORED_SYNC_EVENT = 'fmkj:point-map-audit-ignored-change'

function readIgnoredIds(projectId: string): string[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(auditIgnoreStorageKey(projectId))
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed)
      ? parsed.filter((id): id is string => typeof id === 'string' && id.length > 0)
      : []
  } catch {
    return []
  }
}

function writeIgnoredIds(projectId: string, ids: readonly string[]) {
  if (typeof window === 'undefined') return
  try {
    const key = auditIgnoreStorageKey(projectId)
    if (ids.length === 0) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, JSON.stringify([...new Set(ids)]))
    window.dispatchEvent(new CustomEvent(IGNORED_SYNC_EVENT, { detail: { projectId } }))
  } catch {
    // 隐私模式或存储受限时降级为当前会话内存态
  }
}

/** 2D 点位编辑器与 3D 点位抽屉共用的「忽略项」持久化 Hook（hydration 安全，零 updater 副作用）。 */
export function useAuditIgnoredIds(projectId: string) {
  const [ignoredIds, setIgnoredIds] = useState<string[]>([])
  const ignoredRef = useRef<string[]>(ignoredIds)
  ignoredRef.current = ignoredIds

  useEffect(() => {
    const initial = readIgnoredIds(projectId)
    ignoredRef.current = initial
    setIgnoredIds(initial)
    const onSync = (event: Event) => {
      if (
        event instanceof StorageEvent &&
        event.key &&
        event.key !== auditIgnoreStorageKey(projectId)
      ) {
        return
      }
      const next = readIgnoredIds(projectId)
      ignoredRef.current = next
      setIgnoredIds(next)
    }
    window.addEventListener('storage', onSync)
    window.addEventListener(IGNORED_SYNC_EVENT, onSync)
    return () => {
      window.removeEventListener('storage', onSync)
      window.removeEventListener(IGNORED_SYNC_EVENT, onSync)
    }
  }, [projectId])

  const ignoreFinding = useCallback(
    (findingId: string) => {
      const prev = ignoredRef.current
      if (prev.includes(findingId)) return
      const next = [...prev, findingId]
      ignoredRef.current = next
      setIgnoredIds(next)
      writeIgnoredIds(projectId, next)
    },
    [projectId],
  )

  const restoreFinding = useCallback(
    (findingId: string) => {
      const prev = ignoredRef.current
      if (!prev.includes(findingId)) return
      const next = prev.filter((id) => id !== findingId)
      ignoredRef.current = next
      setIgnoredIds(next)
      writeIgnoredIds(projectId, next)
    },
    [projectId],
  )

  const restoreAll = useCallback(() => {
    if (ignoredRef.current.length === 0) return
    ignoredRef.current = []
    setIgnoredIds([])
    writeIgnoredIds(projectId, [])
  }, [projectId])

  const pruneIgnored = useCallback(
    (liveFindingIds: ReadonlySet<string>) => {
      const prev = ignoredRef.current
      if (prev.length === 0) return
      const next = prev.filter((id) => liveFindingIds.has(id))
      if (next.length === prev.length) return
      ignoredRef.current = next
      setIgnoredIds(next)
      writeIgnoredIds(projectId, next)
    },
    [projectId],
  )

  return { ignoredIds, ignoreFinding, restoreFinding, restoreAll, pruneIgnored }
}

export type AuditPulseTarget = {
  x: number
  y: number
  severity: PointMapAuditSeverity
  token: number
}

export type PointMapAuditController = {
  report: PointMapAuditReport
  filtered: FilteredAuditResult
  visible: boolean
  open: boolean
  setOpen: (next: boolean) => void
  toggleOpen: () => void
  pulse: AuditPulseTarget | null
  activeFindingId: string | null
  focusFinding: (finding: PointMapAuditFinding) => void
  ignoreFinding: (findingId: string) => void
  restoreFinding: (findingId: string) => void
  restoreAll: () => void
}

export function usePointMapAudit({
  projectId,
  doc,
  files,
  twin3d,
  activeSheetId,
  isOriginalReferenceView,
  focusCoords,
}: {
  projectId: string
  doc: BoardDoc
  files: Record<string, BoardFile>
  twin3d?: unknown
  activeSheetId: string | null
  isOriginalReferenceView: boolean
  focusCoords: (x: number, y: number, opts?: { selectIds?: string[]; rightInset?: number }) => void
}): PointMapAuditController {
  const [open, setOpen] = useState(false)
  const [pulse, setPulse] = useState<AuditPulseTarget | null>(null)
  const [activeFindingId, setActiveFindingId] = useState<string | null>(null)
  const pulseTimerRef = useRef<number | null>(null)

  const { ignoredIds, ignoreFinding, restoreFinding, restoreAll, pruneIgnored } =
    useAuditIgnoredIds(projectId)

  // Y7：拖拽/连续编辑时通过 useDeferredValue 让出主线程帧，避免每次移动卡顿画布
  const deferredDoc = useDeferredValue(doc)
  const encodedScene = useMemo(
    () => ({ elements: encodeDoc(deferredDoc), files }),
    [deferredDoc, files],
  )
  const report = useMemo(
    () =>
      auditPointMap({
        scene: encodedScene,
        twin3d,
        sheetId: activeSheetId,
      }),
    [encodedScene, twin3d, activeSheetId],
  )
  const filtered = useMemo(() => filterAuditFindings(report, ignoredIds), [report, ignoredIds])
  const visible = report.validPointCount >= 1 && !isOriginalReferenceView

  useEffect(() => {
    if (!visible && open) setOpen(false)
  }, [visible, open])

  // G13 / N2：打开抽屉时按全楼层报告清理已删点位遗留的过期忽略键，避免在 2F 打开抽屉误删 1F 忽略记录
  useEffect(() => {
    if (!open || report.validPointCount === 0 || ignoredIds.length === 0) return
    const fullReport = activeSheetId ? auditPointMap({ scene: encodedScene, twin3d }) : report
    if (fullReport.validPointCount === 0) return
    pruneIgnored(new Set(fullReport.findings.map((f) => f.id)))
  }, [open, activeSheetId, encodedScene, twin3d, report, ignoredIds.length, pruneIgnored])

  useEffect(() => {
    return () => {
      if (pulseTimerRef.current !== null) window.clearTimeout(pulseTimerRef.current)
    }
  }, [])

  const focusFinding = useCallback(
    (finding: PointMapAuditFinding) => {
      const [x, y] = finding.coords
      const selectIds = finding.pointId ? [finding.pointId] : []
      const rightInset = typeof window !== 'undefined' && window.innerWidth >= 1024 ? 356 : 0
      focusCoords(x, y, { selectIds, rightInset })
      setActiveFindingId(finding.id)
      setPulse({ x, y, severity: finding.severity, token: Date.now() })
      if (pulseTimerRef.current !== null) window.clearTimeout(pulseTimerRef.current)
      pulseTimerRef.current = window.setTimeout(() => {
        setPulse(null)
      }, 2600)
    },
    [focusCoords],
  )

  const toggleOpen = useCallback(() => {
    setOpen((prev) => !prev)
  }, [])

  // G11：缓存控制器对象引用，避免消费组件（如 audit-drawer Escape 监听）每次渲染重复重绑
  return useMemo(
    () => ({
      report,
      filtered,
      visible,
      open,
      setOpen,
      toggleOpen,
      pulse,
      activeFindingId,
      focusFinding,
      ignoreFinding,
      restoreFinding,
      restoreAll,
    }),
    [
      report,
      filtered,
      visible,
      open,
      toggleOpen,
      pulse,
      activeFindingId,
      focusFinding,
      ignoreFinding,
      restoreFinding,
      restoreAll,
    ],
  )
}
