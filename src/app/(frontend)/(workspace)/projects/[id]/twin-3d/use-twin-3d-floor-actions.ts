'use client'

import { useEffect, useRef, useState } from 'react'

import {
  FLOORPLAN_NOT_STANDARDIZED_CODE,
  FLOORPLAN_STANDARDIZE_DEFAULT_COST,
  FLOORPLAN_STANDARDIZE_REQUIRED_FOR_3D_ERROR,
} from '@/lib/floorplan-backdrop'
import type { EeveeProjectTwinPayload, Twin3dFloorSummary } from '@/lib/twin3d-payload'

export type FloorplanPreviewSummary = {
  hasSheet: boolean
  isStandardized?: boolean
  sheetId?: string | null
  sheetName: string | null
  imageUrl: string | null
  areaCount: number
  pointCount: number
  areaNames: string[]
}

function previewFromFloor(floor: Twin3dFloorSummary): FloorplanPreviewSummary {
  return {
    hasSheet: true,
    isStandardized: floor.isStandardized,
    sheetId: floor.sheetId,
    sheetName: floor.name,
    imageUrl: floor.imageUrl,
    areaCount: floor.areaCount,
    pointCount: floor.pointCount,
    areaNames: floor.areaNames,
  }
}

export interface UseTwin3dFloorActionsOptions {
  projectId: string
  readOnly: boolean
  initialPayload: EeveeProjectTwinPayload | null
  sheetPreview: FloorplanPreviewSummary
  floors: Twin3dFloorSummary[]
  initialSheetId: string | null
  generateCost: number
  standardizeCost: number
  initialCredits: number
  showToast: (toast: { body: string; type?: 'info' | 'error' }) => void
  onRefresh: () => void
  onClearSelectedPoint: () => void
}

/**
 * 统一封装 3D 工作台的楼层切换缓存、底图规范复刻与 3D 生成确认状态机，
 * 保持 `Twin3dWorkspace` 主组件职责聚焦在布局与视口联动。
 */
export function useTwin3dFloorActions({
  projectId,
  readOnly,
  initialPayload,
  sheetPreview,
  floors,
  initialSheetId,
  generateCost,
  standardizeCost,
  initialCredits,
  showToast,
  onRefresh,
  onClearSelectedPoint,
}: UseTwin3dFloorActionsOptions) {
  const generatingRef = useRef(false)
  const standardizingRef = useRef(false)

  const resolvedInitSheetId =
    initialSheetId ??
    initialPayload?.sheet?.id ??
    sheetPreview.sheetId ??
    floors[0]?.sheetId ??
    null
  const payloadCacheRef = useRef<Map<string, EeveeProjectTwinPayload>>(
    initialPayload && resolvedInitSheetId
      ? new Map([[resolvedInitSheetId, initialPayload]])
      : new Map(),
  )

  const [floorList, setFloorList] = useState<Twin3dFloorSummary[]>(floors)
  const [activeSheetId, setActiveSheetId] = useState<string | null>(resolvedInitSheetId)
  const [switchingFloor, setSwitchingFloor] = useState(false)
  const [payload, setPayload] = useState<EeveeProjectTwinPayload | null>(initialPayload)
  const [preview, setPreview] = useState<FloorplanPreviewSummary>(sheetPreview)
  const [credits, setCredits] = useState<number>(initialCredits)
  const [effectiveStandardizeCost, setEffectiveStandardizeCost] = useState<number>(standardizeCost)

  const [confirmOpen, setConfirmOpen] = useState(false)
  const [confirmMode, setConfirmMode] = useState<'create' | 'regenerate'>('create')
  const [allowOriginalFallback, setAllowOriginalFallback] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [generateError, setGenerateError] = useState<string | null>(null)
  const [generateAuthExpired, setGenerateAuthExpired] = useState(false)

  const [standardizeOpen, setStandardizeOpen] = useState(false)
  const [standardizing, setStandardizing] = useState(false)
  const [standardizeError, setStandardizeError] = useState<string | null>(null)
  const [standardizeAuthExpired, setStandardizeAuthExpired] = useState(false)

  useEffect(() => {
    setFloorList(floors)
  }, [floors])

  const isStandardized = Boolean(preview.isStandardized)
  const needsStandardize = preview.hasSheet && !isStandardized

  const selectFloor = async (
    nextSheetId: string,
    hooks: {
      onBeforeSwitch: () => void
      onCommitSwitch: () => void
    },
  ) => {
    if (nextSheetId === activeSheetId || generating || standardizing || switchingFloor) return
    const floor = floorList.find((f) => f.sheetId === nextSheetId)
    hooks.onBeforeSwitch()

    const commitFloorSwitch = (
      nextFloor: Twin3dFloorSummary | undefined,
      nextPayload: EeveeProjectTwinPayload | null,
    ) => {
      hooks.onCommitSwitch()
      setActiveSheetId(nextSheetId)
      if (nextFloor) setPreview(previewFromFloor(nextFloor))
      setPayload(nextPayload)
    }

    if (floor && !floor.hasShell) {
      commitFloorSwitch(floor, null)
      return
    }
    const cached = payloadCacheRef.current.get(nextSheetId)
    if (cached) {
      commitFloorSwitch(floor, cached)
      return
    }
    setSwitchingFloor(true)
    try {
      const res = await fetch(
        `/api/projects/${projectId}/twin-3d/data?sheetId=${encodeURIComponent(nextSheetId)}`,
        { cache: 'no-store' },
      )
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean
        project?: EeveeProjectTwinPayload | null
        floors?: Twin3dFloorSummary[]
        error?: string
      } | null
      if (!res.ok || !json?.ok) {
        showToast({ body: json?.error || '切换楼层 3D 失败，请稍后重试', type: 'error' })
        return
      }
      if (Array.isArray(json.floors)) setFloorList(json.floors)
      const resolvedFloor =
        (Array.isArray(json.floors) ? json.floors : floorList).find(
          (f) => f.sheetId === nextSheetId,
        ) ?? floor
      if (json.project) {
        payloadCacheRef.current.set(nextSheetId, json.project)
        commitFloorSwitch(resolvedFloor, json.project)
      } else {
        commitFloorSwitch(resolvedFloor, null)
      }
    } catch {
      showToast({ body: '网络异常，切换楼层 3D 失败', type: 'error' })
    } finally {
      setSwitchingFloor(false)
    }
  }

  const openStandardizeConfirm = () => {
    if (readOnly || generating || standardizing || !preview.hasSheet) return
    setStandardizeError(null)
    setStandardizeAuthExpired(false)
    setStandardizeOpen(true)
  }

  const handleConfirmStandardize = async () => {
    if (readOnly || standardizingRef.current || !preview.hasSheet) return
    standardizingRef.current = true
    setStandardizing(true)
    setStandardizeError(null)
    setStandardizeAuthExpired(false)
    try {
      const res = await fetch(`/api/projects/${projectId}/point-map/standardize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(preview.sheetId ? { sheetId: preview.sheetId } : {}),
      })
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean
        error?: string
        standardizedImageUrl?: string | null
        url?: string | null
        balanceAfter?: number | null
        currentBalance?: number
        charged?: number
        nextStandardizeCost?: number
      } | null

      if (!res.ok || !json?.ok || !(json.standardizedImageUrl ?? json.url)) {
        if (typeof json?.currentBalance === 'number') {
          setCredits(json.currentBalance)
        }
        const expired = res.status === 401
        setStandardizeAuthExpired(expired)
        const errMsg =
          json?.error || (expired ? '登录已过期，请重新登录' : '底图规范复刻失败，请稍后重试')
        setStandardizeError(errMsg)
        showToast({ body: errMsg, type: 'error' })
        return
      }

      const actualCharged =
        typeof json.charged === 'number' ? json.charged : effectiveStandardizeCost
      if (typeof json.balanceAfter === 'number') {
        setCredits(json.balanceAfter)
      } else {
        setCredits((prev) => Math.max(0, prev - actualCharged))
      }
      if (typeof json.nextStandardizeCost === 'number') {
        setEffectiveStandardizeCost(json.nextStandardizeCost)
      } else if (effectiveStandardizeCost === 0) {
        setEffectiveStandardizeCost(FLOORPLAN_STANDARDIZE_DEFAULT_COST)
      }
      const nextUrl = json.standardizedImageUrl ?? json.url ?? preview.imageUrl
      setPreview((prev) => ({
        ...prev,
        isStandardized: true,
        imageUrl: nextUrl,
      }))
      if (preview.sheetId) {
        setFloorList((prev) =>
          prev.map((f) =>
            f.sheetId === preview.sheetId
              ? { ...f, isStandardized: true, imageUrl: nextUrl ?? f.imageUrl }
              : f,
          ),
        )
      }
      setStandardizeOpen(false)
      showToast({
        body:
          actualCharged <= 0
            ? '底图规范复刻完成（首单免费 · 0 积分，不消耗 30 积分 3D 体验额度），现在可以直接生成 3D 空间'
            : `底图规范复刻完成（已扣 ${actualCharged} 积分），现在可以直接生成 3D 空间`,
      })
      onRefresh()
    } catch {
      const errMsg = '网络异常，规范复刻未完成（若已预扣将自动退还）'
      setStandardizeError(errMsg)
      showToast({ body: errMsg, type: 'error' })
    } finally {
      standardizingRef.current = false
      setStandardizing(false)
    }
  }

  const openGenerateConfirm = (mode: 'create' | 'regenerate') => {
    if (readOnly || generating || !preview.hasSheet) return
    if (needsStandardize) {
      showToast({ body: FLOORPLAN_STANDARDIZE_REQUIRED_FOR_3D_ERROR, type: 'info' })
      openStandardizeConfirm()
      return
    }
    setAllowOriginalFallback(false)
    setConfirmMode(mode)
    setGenerateError(null)
    setGenerateAuthExpired(false)
    setConfirmOpen(true)
  }

  /** 规范复刻失败或用户显式选择跳过时，直接打开基于原图的 3D 生成确认弹窗（原图保留不覆盖，30 积分扣退契约不变）。 */
  const openGenerateWithOriginalFallback = (mode: 'create' | 'regenerate' = 'create') => {
    if (readOnly || generating || standardizing || !preview.hasSheet) return
    setStandardizeOpen(false)
    setAllowOriginalFallback(true)
    setConfirmMode(mode)
    setGenerateError(null)
    setGenerateAuthExpired(false)
    setConfirmOpen(true)
  }

  const handleConfirmGenerate = async () => {
    if (readOnly || generatingRef.current || !preview.hasSheet) return
    if (needsStandardize && !allowOriginalFallback) {
      setConfirmOpen(false)
      openStandardizeConfirm()
      return
    }
    generatingRef.current = true
    setGenerating(true)
    setGenerateError(null)
    setGenerateAuthExpired(false)
    try {
      const reqPayload: Record<string, unknown> = {}
      if (activeSheetId) reqPayload.sheetId = activeSheetId
      if (allowOriginalFallback && !isStandardized) reqPayload.allowOriginalFallback = true
      const res = await fetch(`/api/projects/${projectId}/twin-3d/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(reqPayload),
      })
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean
        code?: string
        error?: string
        sheetId?: string
        charged?: number
        balanceAfter?: number | null
        currentBalance?: number
        project?: EeveeProjectTwinPayload | null
        floors?: Twin3dFloorSummary[]
      } | null

      if (!res.ok || !json?.ok || !json.project) {
        if (typeof json?.currentBalance === 'number') {
          setCredits(json.currentBalance)
        }
        const expired = res.status === 401
        setGenerateAuthExpired(expired)
        const errMsg =
          json?.error || (expired ? '登录已过期，请重新登录' : '生成 3D 空间失败，请稍后重试')
        if (json?.code === FLOORPLAN_NOT_STANDARDIZED_CODE) {
          setPreview((prev) => ({ ...prev, isStandardized: false }))
          setConfirmOpen(false)
          setStandardizeError(null)
          setStandardizeAuthExpired(false)
          setStandardizeOpen(true)
        }
        setGenerateError(errMsg)
        showToast({ body: errMsg, type: 'error' })
        return
      }

      if (typeof json.balanceAfter === 'number') {
        setCredits(json.balanceAfter)
      } else {
        setCredits((prev) => Math.max(0, prev - (json.charged ?? generateCost)))
      }
      const generatedSheetId = json.sheetId ?? activeSheetId ?? json.project.sheet?.id ?? null
      if (generatedSheetId) {
        payloadCacheRef.current.set(generatedSheetId, json.project)
        setActiveSheetId(generatedSheetId)
      }
      if (Array.isArray(json.floors)) {
        setFloorList(json.floors)
      } else if (generatedSheetId) {
        setFloorList((prev) =>
          prev.map((f) => (f.sheetId === generatedSheetId ? { ...f, hasShell: true } : f)),
        )
      }
      setPayload(json.project)
      onClearSelectedPoint()
      setConfirmOpen(false)
      showToast({
        body: `已从本项目户型图生成 3D 空间，扣除 ${json.charged ?? generateCost} 积分（后续查看与分享不另扣费）`,
      })
      onRefresh()
    } catch {
      const errMsg = '网络异常，3D 空间生成未完成（若已预扣将自动退还）'
      setGenerateError(errMsg)
      showToast({ body: errMsg, type: 'error' })
    } finally {
      generatingRef.current = false
      setGenerating(false)
    }
  }

  return {
    floorList,
    activeSheetId,
    switchingFloor,
    payload,
    preview,
    credits,
    setCredits,
    effectiveStandardizeCost,
    isStandardized,
    needsStandardize,
    confirmOpen,
    setConfirmOpen,
    confirmMode,
    allowOriginalFallback,
    generating,
    generateError,
    generateAuthExpired,
    standardizeOpen,
    setStandardizeOpen,
    standardizing,
    standardizeError,
    standardizeAuthExpired,
    selectFloor,
    openStandardizeConfirm,
    handleConfirmStandardize,
    openGenerateConfirm,
    openGenerateWithOriginalFallback,
    handleConfirmGenerate,
  }
}
