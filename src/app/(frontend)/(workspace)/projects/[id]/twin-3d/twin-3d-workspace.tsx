'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  AlertTriangle,
  ArrowLeft,
  Box,
  Camera,
  CheckCircle2,
  Coins,
  ExternalLink,
  Eye,
  List,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { Layout, LayoutContent } from '@astryxdesign/core/Layout'
import { useToast } from '@astryxdesign/core/Toast'
import { Twin3dIframeHost, type Twin3dIframeHandle } from '@/components/twin-3d/Twin3dIframeHost'
import { WORKBENCH_PAGE_CLASS } from '@/components/page-header'
import { Twin3dEmptyState } from './twin-3d-empty-state'
import { ModalErrorAlert } from '../point-map/auth-expired-alert'
import { useWorkspaceChrome } from '@/components/workspace-chrome'
import { deviceTypeOf } from '@/lib/device-types'
import {
  FLOORPLAN_NOT_STANDARDIZED_CODE,
  FLOORPLAN_STANDARDIZE_DEFAULT_COST,
  FLOORPLAN_STANDARDIZE_REQUIRED_FOR_3D_ERROR,
} from '@/lib/floorplan-backdrop'
import type { EeveeProjectTwinPayload } from '@/lib/twin3d-payload'
import { cn } from '@/lib/utils'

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

type SavedSnapshotInfo = {
  mediaId: string
  url: string
  width: number | null
  height: number | null
}

export function Twin3dWorkspace({
  projectId,
  projectName,
  readOnly,
  archived,
  pluginEnabled,
  initialPayload,
  sheetPreview,
  generateCost,
  standardizeCost = FLOORPLAN_STANDARDIZE_DEFAULT_COST,
  initialCredits,
}: {
  projectId: string
  projectName: string
  readOnly: boolean
  archived: boolean
  pluginEnabled: boolean
  initialPayload: EeveeProjectTwinPayload | null
  sheetPreview: FloorplanPreviewSummary
  generateCost: number
  standardizeCost?: number
  initialCredits: number
}) {
  const router = useRouter()
  const showToast = useToast()
  const hostRef = useRef<Twin3dIframeHandle>(null)
  const generatingRef = useRef(false)
  const standardizingRef = useRef(false)
  const { setImmersiveFullscreen } = useWorkspaceChrome()

  const [payload, setPayload] = useState<EeveeProjectTwinPayload | null>(initialPayload)
  const [preview, setPreview] = useState<FloorplanPreviewSummary>(sheetPreview)
  const [selectedPointId, setSelectedPointId] = useState<string | null>(null)
  const [viewMode, setViewMode] = useState<'2d' | '3d'>('3d')
  const [pointsDrawerOpen, setPointsDrawerOpen] = useState(false)
  const [credits, setCredits] = useState<number>(initialCredits)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [confirmMode, setConfirmMode] = useState<'create' | 'regenerate'>('create')
  const [generating, setGenerating] = useState(false)
  const [generateError, setGenerateError] = useState<string | null>(null)
  const [generateAuthExpired, setGenerateAuthExpired] = useState(false)
  const [standardizeOpen, setStandardizeOpen] = useState(false)
  const [standardizing, setStandardizing] = useState(false)
  const [standardizeError, setStandardizeError] = useState<string | null>(null)
  const [standardizeAuthExpired, setStandardizeAuthExpired] = useState(false)
  const [capturing, setCapturing] = useState(false)
  const [iframeReady, setIframeReady] = useState(false)
  const [lastSnapshot, setLastSnapshot] = useState<SavedSnapshotInfo | null>(null)

  useEffect(() => {
    setPreview(sheetPreview)
  }, [sheetPreview])

  const isStandardized = Boolean(preview.isStandardized)
  const needsStandardize = preview.hasSheet && !isStandardized

  const areaNameById = useMemo(
    () => new Map((payload?.areas ?? []).map((a) => [a.id, a.name])),
    [payload],
  )

  const points = useMemo(() => payload?.points ?? [], [payload])
  const selectedPoint = useMemo(
    () => (selectedPointId ? (points.find((p) => p.id === selectedPointId) ?? null) : null),
    [points, selectedPointId],
  )

  const isFullscreen3d = pluginEnabled && payload !== null
  useEffect(() => {
    setImmersiveFullscreen(isFullscreen3d)
    return () => {
      setImmersiveFullscreen(false)
    }
  }, [isFullscreen3d, setImmersiveFullscreen])

  if (!pluginEnabled) {
    return (
      <div className={WORKBENCH_PAGE_CLASS}>
        <EmptyState
          icon={<Box className="size-5" />}
          title="3D 智控空间能力已关闭"
          description="请先在「设置 → 能力开关」中开启 3D 智控空间，或返回 2D 点位图继续作业。"
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                href={`/projects/${projectId}/point-map`}
                icon={<ArrowLeft />}
                label="返回点位图"
              />
              <Button
                variant="primary"
                size="sm"
                href="/capabilities/twin-3d"
                label="查看能力说明"
              />
            </div>
          }
        />
      </div>
    )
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

      if (typeof json.balanceAfter === 'number') {
        setCredits(json.balanceAfter)
      } else {
        setCredits((prev) => Math.max(0, prev - (json.charged ?? standardizeCost)))
      }
      const nextUrl = json.standardizedImageUrl ?? json.url ?? preview.imageUrl
      setPreview((prev) => ({
        ...prev,
        isStandardized: true,
        imageUrl: nextUrl,
      }))
      setStandardizeOpen(false)
      showToast({
        body: `底图规范复刻完成（已扣 ${json.charged ?? standardizeCost} 积分），现在可以直接生成 3D 空间`,
      })
      router.refresh()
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
    setConfirmMode(mode)
    setGenerateError(null)
    setGenerateAuthExpired(false)
    setConfirmOpen(true)
  }

  const handleConfirmGenerate = async () => {
    if (readOnly || generatingRef.current || !preview.hasSheet) return
    if (needsStandardize) {
      setConfirmOpen(false)
      openStandardizeConfirm()
      return
    }
    generatingRef.current = true
    setGenerating(true)
    setGenerateError(null)
    setGenerateAuthExpired(false)
    try {
      const res = await fetch(`/api/projects/${projectId}/twin-3d/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean
        code?: string
        error?: string
        charged?: number
        balanceAfter?: number | null
        currentBalance?: number
        project?: EeveeProjectTwinPayload | null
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
      setPayload(json.project)
      setSelectedPointId(null)
      setConfirmOpen(false)
      showToast({
        body: `已从本项目户型图生成 3D 空间，扣除 ${json.charged ?? generateCost} 积分（后续查看与分享不另扣费）`,
      })
      router.refresh()
    } catch {
      const errMsg = '网络异常，3D 空间生成未完成（若已预扣将自动退还）'
      setGenerateError(errMsg)
      showToast({ body: errMsg, type: 'error' })
    } finally {
      generatingRef.current = false
      setGenerating(false)
    }
  }

  const handleSelectPoint = (pointId: string) => {
    setSelectedPointId(pointId)
    hostRef.current?.highlightPoints([pointId], true)
  }

  const handleCaptureSnapshot = async () => {
    if (readOnly || capturing || !hostRef.current) return
    setCapturing(true)
    try {
      const snap = await hostRef.current.requestSnapshot(2048)
      if (!snap.ok || !snap.dataUrl) {
        throw new Error(snap.error || '未能捕获 3D 渲染画面')
      }
      const res = await fetch(`/api/projects/${projectId}/twin-3d/data`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          dataUrl: snap.dataUrl,
          label: `${projectName} · 3D 空间渲染图 (${viewMode.toUpperCase()})`,
        }),
      })
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean
        error?: string
        mediaId?: string
        url?: string
        width?: number | null
        height?: number | null
      } | null
      if (!res.ok || !json?.ok || !json.mediaId || !json.url) {
        throw new Error(json?.error || '保存渲染图到媒体库失败')
      }
      setLastSnapshot({
        mediaId: json.mediaId,
        url: json.url,
        width: json.width ?? null,
        height: json.height ?? null,
      })
      showToast({ body: '2K 渲染快照已存入媒体库（0 扣费）' })
    } catch (err) {
      showToast({
        body: err instanceof Error ? err.message : '保存 3D 快照失败',
        type: 'error',
      })
    } finally {
      setCapturing(false)
    }
  }

  const generateConfirmModal = (
    <Dialog
      isOpen={confirmOpen}
      onOpenChange={(open) => {
        if (!generating) setConfirmOpen(open)
      }}
      width={480}
    >
      <Layout
        header={
          <DialogHeader
            title={confirmMode === 'regenerate' ? '确认重新生成 3D 空间' : '确认生成本项目 3D 空间'}
            subtitle={`基于「${preview.sheetName || '本项目户型图'}」（已规范复刻）AI 重建真实墙体、门窗与房间布局`}
            onOpenChange={(open) => {
              if (!generating) setConfirmOpen(open)
            }}
            endContent={
              <div className="flex items-center gap-1.5 rounded-xl border bg-muted/40 px-3 py-1.5 text-xs">
                <Coins className="size-3.5 text-primary" />
                <span className="font-medium tabular-nums">
                  余额 {credits.toLocaleString('zh-CN')} 积分
                </span>
              </div>
            }
          />
        }
        content={
          <LayoutContent padding={5}>
            <div data-slot="twin3d-generate-confirm-dialog" className="space-y-4 text-sm">
              <div className="rounded-xl border border-border bg-muted/30 p-3.5 text-xs leading-relaxed text-muted-foreground space-y-2">
                <div className="flex items-start gap-2 text-foreground font-medium">
                  <Coins className="mt-0.5 size-4 shrink-0 text-primary" />
                  <span>
                    本次操作将消耗 <strong className="tabular-nums">{generateCost} 积分</strong>
                    （从当前账户余额预扣）
                  </span>
                </div>
                <div className="flex items-start gap-2">
                  <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" />
                  <span>
                    <strong>失败自动全额退还：</strong>
                    若视觉识别超时、解析异常或几何校验未通过，系统将自动全额退还 {generateCost}{' '}
                    积分，原项目数据保持不变。
                  </span>
                </div>
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />
                  <span>
                    <strong>后续使用 0 扣费：</strong>
                    生成完成后，反复查看 3D 模型、切换 2D/3D、保存 2K
                    渲染图与业主分享漫游均不额外扣费；智能点位与报价始终与 2D 点位图单源同步。
                  </span>
                </div>
              </div>

              {credits < generateCost ? (
                <div
                  data-slot="twin3d-insufficient-credits-warning"
                  className="flex items-start gap-2.5 rounded-xl border border-destructive/40 bg-destructive/5 px-3.5 py-2.5 text-xs text-destructive"
                >
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                  <div className="space-y-1">
                    <p className="font-medium">
                      当前余额 {credits} 积分，不足本次所需 {generateCost} 积分
                    </p>
                    <p className="text-muted-foreground">
                      可前往「积分与账单」充值兑换码后再生成。
                    </p>
                  </div>
                </div>
              ) : null}

              {generateError ? (
                <ModalErrorAlert
                  dataSlot="twin3d-generate-error"
                  message={generateError}
                  requiresRelogin={generateAuthExpired}
                  fallbackPath={`/projects/${projectId}/twin-3d`}
                  className="rounded-xl px-3.5 py-2.5"
                />
              ) : null}

              {generating ? (
                <div
                  data-slot="twin3d-generating-status"
                  role="status"
                  aria-live="polite"
                  className="flex items-start gap-2.5 rounded-xl border border-primary/30 bg-primary/5 px-3.5 py-2.5 text-xs text-foreground"
                >
                  <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-primary" />
                  <div className="space-y-0.5">
                    <p className="font-medium">
                      正在识别户型并生成 3D，通常需要 1–2 分钟，请勿关闭页面
                    </p>
                    <p className="text-muted-foreground">
                      正在提取墙体、门窗洞口与房间布局；生成完成后将自动进入 3D 空间，失败会全额退还{' '}
                      {generateCost} 积分。
                    </p>
                  </div>
                </div>
              ) : null}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                {credits < generateCost ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    href="/membership"
                    label="前往积分与账单充值"
                  />
                ) : null}
                <Button
                  variant="ghost"
                  size="sm"
                  isDisabled={generating}
                  onClick={() => setConfirmOpen(false)}
                  label="取消"
                />
                <Button
                  variant="primary"
                  size="sm"
                  data-slot="twin3d-confirm-generate"
                  isDisabled={readOnly || generating}
                  onClick={() => void handleConfirmGenerate()}
                  icon={generating ? <Loader2 className="animate-spin" /> : <Sparkles />}
                  label={generating ? '正在生成 3D…' : `确认生成（扣 ${generateCost} 积分）`}
                />
              </div>
            </div>
          </LayoutContent>
        }
      />
    </Dialog>
  )

  const standardizeConfirmModal = (
    <Dialog
      isOpen={standardizeOpen}
      onOpenChange={(open) => {
        if (!standardizing) setStandardizeOpen(open)
      }}
      width={460}
    >
      <Layout
        header={
          <DialogHeader
            title="请先规范复刻底图"
            subtitle={`对「${preview.sheetName || '本项目户型图'}」重绘繁梦标准建筑白底图（保留原图不覆盖）`}
            onOpenChange={(open) => {
              if (!standardizing) setStandardizeOpen(open)
            }}
            endContent={
              <div className="flex items-center gap-1.5 rounded-xl border bg-muted/40 px-3 py-1.5 text-xs">
                <Coins className="size-3.5 text-primary" />
                <span className="font-medium tabular-nums">
                  余额 {credits.toLocaleString('zh-CN')} 积分
                </span>
              </div>
            }
          />
        }
        content={
          <LayoutContent padding={5}>
            <div data-slot="twin3d-standardize-confirm-dialog" className="space-y-4 text-sm">
              <div className="space-y-2 rounded-xl border border-border bg-muted/30 p-3.5 text-xs leading-relaxed text-muted-foreground">
                <div className="flex items-start gap-2 font-medium text-foreground">
                  <Coins className="mt-0.5 size-4 shrink-0 text-primary" />
                  <span>
                    本次规范复刻将消耗{' '}
                    <strong className="tabular-nums">{standardizeCost} 积分</strong>
                    （完成后立即可点击生成 {generateCost} 积分 3D 空间）
                  </span>
                </div>
                <div className="flex items-start gap-2">
                  <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" />
                  <span>
                    <strong>失败自动全额退还：</strong>
                    若生成异常系统将自动全额退还 {standardizeCost} 积分；原底图完整保留，可随时在 2D
                    点位图切换查看。
                  </span>
                </div>
              </div>

              {standardizeError ? (
                <ModalErrorAlert
                  dataSlot="twin3d-standardize-error"
                  message={standardizeError}
                  requiresRelogin={standardizeAuthExpired}
                  fallbackPath={`/projects/${projectId}/twin-3d`}
                  showIcon
                  className="border-destructive/40 bg-destructive/10"
                />
              ) : null}

              {standardizing ? (
                <div
                  aria-live="polite"
                  className="flex items-start gap-2.5 rounded-xl border border-primary/30 bg-primary/5 px-3.5 py-2.5 text-xs text-foreground"
                >
                  <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-primary" />
                  <div className="space-y-0.5">
                    <p className="font-medium">正在执行底图规范复刻，请稍候…</p>
                    <p className="text-muted-foreground">
                      完成后将自动同步为标准建筑白底图，并解锁「生成本项目 3D 空间」。
                    </p>
                  </div>
                </div>
              ) : null}

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                {credits < standardizeCost ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    href="/membership"
                    label="前往积分与账单充值"
                  />
                ) : null}
                <Button
                  variant="secondary"
                  size="sm"
                  href={`/projects/${projectId}/point-map?action=standardize`}
                  label="去 2D 点位图复刻"
                />
                <Button
                  variant="ghost"
                  size="sm"
                  isDisabled={standardizing}
                  onClick={() => setStandardizeOpen(false)}
                  label="取消"
                />
                <Button
                  variant="primary"
                  size="sm"
                  data-slot="twin3d-confirm-standardize"
                  isDisabled={readOnly || standardizing}
                  onClick={() => void handleConfirmStandardize()}
                  icon={standardizing ? <Loader2 className="animate-spin" /> : <Sparkles />}
                  label={
                    standardizing ? '正在复刻底图…' : `确认规范复刻（扣 ${standardizeCost} 积分）`
                  }
                />
              </div>
            </div>
          </LayoutContent>
        }
      />
    </Dialog>
  )

  if (!payload) {
    return (
      <Twin3dEmptyState
        projectId={projectId}
        projectName={projectName}
        preview={preview}
        needsStandardize={needsStandardize}
        isStandardized={isStandardized}
        readOnly={readOnly}
        archived={archived}
        credits={credits}
        standardizeCost={standardizeCost}
        generateCost={generateCost}
        standardizing={standardizing}
        generating={generating}
        onOpenStandardize={openStandardizeConfirm}
        onOpenGenerate={() => openGenerateConfirm('create')}
        modals={
          <>
            {generateConfirmModal}
            {standardizeConfirmModal}
          </>
        }
      />
    )
  }

  const pillBaseClass =
    'inline-flex h-8 items-center gap-1.5 rounded-full border border-white/18 bg-neutral-900/65 px-3 text-xs font-medium text-white/95 shadow-lg backdrop-blur-xl transition-colors hover:bg-neutral-900/80 disabled:pointer-events-none disabled:opacity-50'

  return (
    <div
      data-slot="twin3d-fullscreen-shell"
      className="fixed inset-0 z-40 h-dvh w-screen overflow-hidden bg-background"
    >
      {generateConfirmModal}
      {standardizeConfirmModal}

      <Twin3dIframeHost
        ref={hostRef}
        mode="design"
        automation
        payload={payload}
        initialViewMode="3d"
        className="h-full w-full rounded-none border-0"
        iframeClassName="block h-full w-full border-0 lg:h-full"
        onReady={() => setIframeReady(true)}
        onPointSelected={(msg) => {
          const nextId = msg.pointId ?? null
          setSelectedPointId(nextId)
          if (nextId) setPointsDrawerOpen(true)
        }}
        onOpenQuoteItem={(msg) => {
          const targetQuoteId = msg.quoteId ?? payload.quoteContext?.quoteId
          router.push(
            targetQuoteId
              ? `/projects/${projectId}/quotes/${targetQuoteId}`
              : `/projects/${projectId}/quotes`,
          )
        }}
        onViewModeChanged={(vm) => setViewMode(vm)}
      />

      {/* 极简悬浮半透明顶部操作胶囊：左上返回点位图，右上点位/快照/重生成 */}
      <div className="twin3d-fullscreen-top pointer-events-none fixed inset-x-0 top-0 z-50 flex items-center justify-between gap-3 px-4 pt-3.5">
        <div className="pointer-events-auto flex items-center gap-2">
          <Link
            href={`/projects/${projectId}/point-map`}
            data-slot="twin3d-back-point-map"
            className={pillBaseClass}
          >
            <ArrowLeft className="size-3.5" />
            <span>返回点位图</span>
          </Link>
        </div>

        <div className="pointer-events-auto flex flex-wrap items-center justify-end gap-1.5">
          <button
            type="button"
            data-slot="twin3d-points-drawer-toggle"
            aria-expanded={pointsDrawerOpen}
            onClick={() => setPointsDrawerOpen((open) => !open)}
            className={cn(
              pillBaseClass,
              pointsDrawerOpen && 'border-white/40 bg-white/20 text-white',
            )}
          >
            <List className="size-3.5" />
            <span className="tabular-nums">点位({points.length})</span>
          </button>

          <button
            type="button"
            data-slot="twin3d-capture-snapshot"
            disabled={readOnly || !iframeReady || capturing}
            onClick={() => void handleCaptureSnapshot()}
            className={pillBaseClass}
          >
            {capturing ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <Camera className="size-3.5" />
            )}
            <span>{capturing ? '保存中…' : '存 2K 图'}</span>
          </button>

          {!readOnly ? (
            <button
              type="button"
              data-slot="twin3d-regenerate-button"
              disabled={generating || !preview.hasSheet}
              onClick={() => openGenerateConfirm('regenerate')}
              className={pillBaseClass}
            >
              <RefreshCw className={cn('size-3.5', generating && 'animate-spin')} />
              <span>重新生成 3D</span>
            </button>
          ) : null}
        </div>
      </div>

      {lastSnapshot ? (
        <div
          data-slot="twin3d-snapshot-banner"
          className="fixed top-14 right-4 z-50 flex items-center gap-2.5 rounded-full border border-white/20 bg-neutral-900/75 px-3.5 py-1.5 text-xs text-white shadow-xl backdrop-blur-xl"
        >
          <CheckCircle2 className="size-3.5 shrink-0 text-emerald-400" />
          <span className="tabular-nums">
            已存媒体库（{lastSnapshot.width ?? '—'}×{lastSnapshot.height ?? '—'}）
          </span>
          <a
            href={lastSnapshot.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 font-medium text-sky-300 underline underline-offset-4"
          >
            <Eye className="size-3" />
            查看原图
          </a>
          <button
            type="button"
            aria-label="关闭快照提示"
            onClick={() => setLastSnapshot(null)}
            className="inline-flex size-5 items-center justify-center rounded-full text-white/70 hover:bg-white/10 hover:text-white"
          >
            <X className="size-3" />
          </button>
        </div>
      ) : null}

      {pointsDrawerOpen ? (
        <aside
          data-slot="twin3d-points-drawer"
          data-theme-surface="obsidian-glass"
          aria-label="项目点位联动浮层"
          className="fixed top-14 right-4 bottom-20 z-50 flex w-[min(21rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-white/12 bg-neutral-950/82 text-neutral-100 shadow-2xl backdrop-blur-2xl"
        >
          <div className="flex items-start justify-between gap-2 border-b border-white/10 px-4 py-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white">设备点位联动（{points.length}）</p>
              <p className="mt-0.5 text-xs text-neutral-400">
                {payload.quoteContext?.isFinalized
                  ? '已按定稿报价锁定，如需调整请先修改点位图与报价单'
                  : '与 2D 点位图单源同步 · 点击联动 3D 特写'}
              </p>
            </div>
            <button
              type="button"
              data-slot="twin3d-points-drawer-close"
              aria-label="关闭点位浮层"
              onClick={() => setPointsDrawerOpen(false)}
              className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-white/10 hover:text-white"
            >
              <X className="size-4" />
            </button>
          </div>

          {selectedPoint ? (
            <div
              data-slot="twin3d-selected-product-card"
              className="border-b border-white/10 bg-white/5 p-3.5 text-xs"
            >
              <div className="flex items-start gap-2.5">
                {selectedPoint.productImageUrl ? (
                  <Image
                    src={selectedPoint.productImageUrl}
                    alt={selectedPoint.productName || selectedPoint.code}
                    width={48}
                    height={48}
                    className="size-12 shrink-0 rounded-lg border border-white/15 bg-white/95 object-cover"
                  />
                ) : (
                  <div className="grid size-12 shrink-0 place-items-center rounded-lg border border-white/12 bg-white/5 text-neutral-400">
                    <Box className="size-5" />
                  </div>
                )}
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-1.5">
                    <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-sky-300 ring-1 ring-sky-400/30">
                      {selectedPoint.code || '点位'}
                    </span>
                    <span className="truncate font-medium text-white">
                      {deviceTypeOf(selectedPoint.deviceType)?.name ?? '智能设备'}
                    </span>
                  </div>
                  <p className="truncate font-medium text-neutral-100">
                    {selectedPoint.productName
                      ? `${selectedPoint.brandName ? `${selectedPoint.brandName} · ` : ''}${selectedPoint.productName}`
                      : '待在报价单选配型号'}
                  </p>
                  {selectedPoint.productModel ? (
                    <p className="truncate font-mono text-[11px] text-neutral-400">
                      型号：{selectedPoint.productModel}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-neutral-400">
                <span>
                  {selectedPoint.areaId
                    ? (areaNameById.get(selectedPoint.areaId) ?? '全屋')
                    : '全屋'}
                  {typeof selectedPoint.quoteQty === 'number' && selectedPoint.quoteQty > 0
                    ? ` · 方案共 ${selectedPoint.quoteQty} 件`
                    : ''}
                </span>
                <span className="font-semibold tabular-nums text-white">
                  {typeof selectedPoint.unitPrice === 'number'
                    ? `¥${selectedPoint.unitPrice}`
                    : '—'}
                </span>
              </div>

              <div className="mt-2.5">
                <Button
                  variant="secondary"
                  size="sm"
                  data-slot="twin3d-jump-to-quote"
                  className="w-full justify-center border-white/15 bg-white/10 text-white hover:bg-white/15"
                  href={
                    (selectedPoint.quoteId ?? payload.quoteContext?.quoteId)
                      ? `/projects/${projectId}/quotes/${selectedPoint.quoteId ?? payload.quoteContext?.quoteId}`
                      : `/projects/${projectId}/quotes`
                  }
                  icon={<ExternalLink />}
                  label={
                    (selectedPoint.quoteId ?? payload.quoteContext?.quoteId)
                      ? '跳转到报价单对应条目'
                      : '查看项目报价单'
                  }
                />
              </div>
            </div>
          ) : null}

          <div className="min-h-0 flex-1 divide-y divide-white/8 overflow-y-auto p-2">
            {points.length === 0 ? (
              <p className="px-3 py-8 text-center text-xs text-neutral-400">
                2D 点位图暂无已布置设备点位。可先在点位图中布点后再回到此处联动预览。
              </p>
            ) : (
              points.map((pt) => {
                const selected = selectedPointId === pt.id
                const typeLabel = deviceTypeOf(pt.deviceType)?.name ?? '智能设备'
                const areaLabel = pt.areaId ? areaNameById.get(pt.areaId) : null
                return (
                  <button
                    key={pt.id}
                    type="button"
                    data-point-id={pt.id}
                    data-selected={selected ? 'true' : 'false'}
                    onClick={() => handleSelectPoint(pt.id)}
                    className={cn(
                      'flex w-full items-start justify-between gap-2 rounded-lg px-3 py-2.5 text-left transition-colors',
                      selected ? 'bg-sky-500/15 ring-1 ring-sky-400/50' : 'hover:bg-white/8',
                    )}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[11px] font-medium text-neutral-100">
                          {pt.code || '设备'}
                        </span>
                        <span className="truncate text-xs font-medium text-white">{typeLabel}</span>
                      </div>
                      <p className="truncate text-xs text-neutral-300">
                        {pt.productName
                          ? `${pt.brandName ? `${pt.brandName} · ` : ''}${pt.productName}`
                          : '待选型'}
                      </p>
                      <p className="truncate text-[11px] text-neutral-400">
                        {[
                          areaLabel,
                          pt.productModel ? pt.productModel : null,
                          typeof pt.quoteQty === 'number' && pt.quoteQty > 0
                            ? `×${pt.quoteQty}`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(' · ') || '全屋点位'}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs font-medium tabular-nums text-neutral-100">
                      {typeof pt.unitPrice === 'number' ? `¥${pt.unitPrice}` : '—'}
                    </span>
                  </button>
                )
              })
            )}
          </div>
        </aside>
      ) : null}
    </div>
  )
}
