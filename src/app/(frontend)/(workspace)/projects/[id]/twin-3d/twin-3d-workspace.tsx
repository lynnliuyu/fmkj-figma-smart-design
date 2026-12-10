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
  const [standardizeOpen, setStandardizeOpen] = useState(false)
  const [standardizing, setStandardizing] = useState(false)
  const [standardizeError, setStandardizeError] = useState<string | null>(null)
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
    setStandardizeOpen(true)
  }

  const handleConfirmStandardize = async () => {
    if (readOnly || standardizingRef.current || !preview.hasSheet) return
    standardizingRef.current = true
    setStandardizing(true)
    setStandardizeError(null)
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
        const errMsg = json?.error || '底图规范复刻失败，请稍后重试'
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
        const errMsg = json?.error || '生成 3D 空间失败，请稍后重试'
        if (json?.code === FLOORPLAN_NOT_STANDARDIZED_CODE) {
          setPreview((prev) => ({ ...prev, isStandardized: false }))
          setConfirmOpen(false)
          setStandardizeError(null)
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
                <div
                  data-slot="twin3d-generate-error"
                  role="alert"
                  className="rounded-xl border border-destructive/40 bg-destructive/5 px-3.5 py-2.5 text-xs text-destructive"
                >
                  {generateError}
                </div>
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
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                >
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                  <span>{standardizeError}</span>
                </div>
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
      <div className={WORKBENCH_PAGE_CLASS}>
        {generateConfirmModal}
        {standardizeConfirmModal}
        <div className="mb-4 flex items-center justify-between gap-3">
          <Button
            variant="ghost"
            size="sm"
            href={`/projects/${projectId}/point-map`}
            icon={<ArrowLeft />}
            label="返回 2D 点位图"
          />
          <div className="flex items-center gap-2">
            <Badge
              variant="neutral"
              icon={<Coins className="size-3" />}
              label={`余额 ${credits.toLocaleString('zh-CN')} 积分`}
            />
            {readOnly ? (
              <Badge variant="neutral" label={archived ? '已归档只读' : '只读权限'} />
            ) : null}
          </div>
        </div>

        <div
          data-slot="twin3d-empty-real-generate"
          className="rounded-2xl border border-border bg-card p-6 sm:p-8"
        >
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-center">
            <div className="space-y-4">
              <div className="inline-flex items-center gap-2 rounded-full border border-border bg-muted/40 px-3 py-1 text-xs font-medium text-muted-foreground">
                <Box className="size-3.5 text-primary" />
                <span>真实户型 3D 空间建模 · 需主动触发，不自动扣费</span>
              </div>
              <h2 className="text-lg font-semibold tracking-tight sm:text-xl">
                {needsStandardize
                  ? `${projectName} · 请先完成底图「规范复刻」再生成 3D`
                  : preview.hasSheet
                    ? `${projectName} · 准备就绪，点击生成真实 3D 空间`
                    : '请先在 2D 点位图上传户型图'}
              </h2>
              <p className="text-sm leading-relaxed text-muted-foreground">
                {needsStandardize
                  ? `当前图纸「${preview.sheetName || '户型平面图'}」尚未经过繁梦建筑白底「规范复刻」。请先消耗 ${standardizeCost} 积分完成规范复刻消除拍照畸变与水印杂线，再执行 3D 识图建模，避免误扣 ${generateCost} 积分。`
                  : preview.hasSheet
                    ? `系统将依据当前项目已规范复刻的「${preview.sheetName || '户型平面图'}」及 ${preview.areaCount} 个房间区域，识别真实墙体、门窗洞口与纯白模家具。3D 空间仅用于呈现户型立体结构，${preview.pointCount} 个智能设备点位与报价继续由 2D 点位图和产品库单源实时驱动。`
                    : '当前项目尚未上传真实户型底图（未上传时不会消耗积分）。请先前往 2D 点位图上传户型图并完成「规范复刻」，再回到此处点击生成本项目 3D 空间。'}
              </p>

              {needsStandardize ? (
                <div
                  data-slot="twin3d-standardize-required-banner"
                  className="rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-xs text-foreground space-y-1"
                >
                  <p className="font-medium flex items-center gap-1.5">
                    <AlertTriangle className="size-3.5 shrink-0 text-warning" />
                    <span>前置门禁：底图必须先完成「规范复刻（{standardizeCost} 积分）」</span>
                  </p>
                  <p className="text-muted-foreground">
                    未规范复刻前不会发起 3D 识图，也不会扣 {generateCost}{' '}
                    积分；可在此页直接一键完成规范复刻，完成后立即放行生成 3D。
                  </p>
                </div>
              ) : (
                <div className="rounded-xl border border-border/80 bg-muted/25 px-4 py-3 text-xs text-muted-foreground space-y-1">
                  <p className="font-medium text-foreground">
                    生成本项目 3D 空间（消耗 {generateCost} 积分）
                  </p>
                  <p>
                    失败或校验未通过自动全额退还 {generateCost} 积分；生成成功后再次查看、2D⇄3D
                    切换、保存 2K 图与业主分享均 0 扣费。
                  </p>
                </div>
              )}

              {preview.areaNames.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {preview.areaNames.slice(0, 8).map((areaName) => (
                    <Badge key={areaName} variant="neutral" label={areaName} />
                  ))}
                </div>
              ) : null}

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                {needsStandardize ? (
                  <Button
                    variant="primary"
                    size="sm"
                    data-slot="twin3d-standardize-button"
                    isDisabled={readOnly || standardizing}
                    isLoading={standardizing}
                    onClick={openStandardizeConfirm}
                    icon={<Sparkles />}
                    label={`一键规范复刻（${standardizeCost} 积分）`}
                  />
                ) : null}
                <Button
                  variant={needsStandardize ? 'secondary' : 'primary'}
                  size="sm"
                  data-slot="twin3d-generate-button"
                  data-standardized={isStandardized ? 'true' : 'false'}
                  isDisabled={readOnly || generating || !preview.hasSheet}
                  isLoading={generating}
                  onClick={() => openGenerateConfirm('create')}
                  icon={<Sparkles />}
                  label={
                    needsStandardize
                      ? `生成本项目 3D 空间（${generateCost} 积分 · 需先规范复刻）`
                      : `生成本项目 3D 空间（消耗 ${generateCost} 积分）`
                  }
                />
                <Button
                  variant={preview.hasSheet ? 'secondary' : 'primary'}
                  size="sm"
                  data-slot="twin3d-goto-point-map"
                  href={
                    needsStandardize
                      ? `/projects/${projectId}/point-map?action=standardize`
                      : `/projects/${projectId}/point-map`
                  }
                  label={
                    needsStandardize
                      ? '去 2D 点位图规范复刻'
                      : preview.hasSheet
                        ? '回到 2D 点位图'
                        : '去 2D 点位图上传户型图'
                  }
                />
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-border bg-muted/20 p-3">
              {preview.hasSheet && preview.imageUrl ? (
                <div className="space-y-2">
                  <div className="relative aspect-3/2 w-full overflow-hidden rounded-lg border border-border/70 bg-white">
                    <Image
                      src={preview.imageUrl}
                      alt={`${projectName} 户型图预览`}
                      fill
                      sizes="(max-width: 1024px) 100vw, 45vw"
                      className="object-contain"
                      unoptimized={preview.imageUrl.startsWith('data:')}
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs text-muted-foreground">
                    <span className="truncate font-medium text-foreground">
                      {preview.sheetName || '项目户型图纸'}
                    </span>
                    <span className="tabular-nums shrink-0">
                      {preview.areaCount} 房间 · {preview.pointCount} 点位
                    </span>
                  </div>
                </div>
              ) : (
                <div className="grid aspect-3/2 place-items-center rounded-lg border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                  <div className="space-y-2">
                    <Box className="mx-auto size-8 text-muted-foreground/60" />
                    <p className="font-medium text-foreground">尚未上传真实户型图</p>
                    <p>请先到 2D 点位图上传平面图，此按钮未启用且不会扣费</p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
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
        onPointSelected={(msg) => setSelectedPointId(msg.pointId ?? null)}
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
          aria-label="项目点位联动浮层"
          className="fixed top-14 right-4 bottom-20 z-50 flex w-[min(21rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-border/80 bg-card/95 shadow-2xl backdrop-blur-xl"
        >
          <div className="flex items-start justify-between gap-2 border-b border-border px-4 py-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground">
                设备点位联动（{points.length}）
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {payload.quoteContext?.isFinalized
                  ? '已按定稿报价锁定，如需调整请先修改点位图与报价单'
                  : '与 2D 点位图单源同步 · 点击联动 3D 特写'}
              </p>
            </div>
            <button
              type="button"
              aria-label="关闭点位浮层"
              onClick={() => setPointsDrawerOpen(false)}
              className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <X className="size-4" />
            </button>
          </div>

          {selectedPoint ? (
            <div
              data-slot="twin3d-selected-product-card"
              className="border-b border-border bg-muted/30 p-3.5 text-xs"
            >
              <div className="flex items-start gap-2.5">
                {selectedPoint.productImageUrl ? (
                  <Image
                    src={selectedPoint.productImageUrl}
                    alt={selectedPoint.productName || selectedPoint.code}
                    width={48}
                    height={48}
                    className="size-12 shrink-0 rounded-lg border border-border bg-background object-cover"
                  />
                ) : (
                  <div className="grid size-12 shrink-0 place-items-center rounded-lg border border-border bg-background text-muted-foreground">
                    <Box className="size-5" />
                  </div>
                )}
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-1.5">
                    <span className="rounded bg-primary/15 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-primary">
                      {selectedPoint.code || '点位'}
                    </span>
                    <span className="truncate font-medium text-foreground">
                      {deviceTypeOf(selectedPoint.deviceType)?.name ?? '智能设备'}
                    </span>
                  </div>
                  <p className="truncate font-medium text-foreground">
                    {selectedPoint.productName
                      ? `${selectedPoint.brandName ? `${selectedPoint.brandName} · ` : ''}${selectedPoint.productName}`
                      : '待在报价单选配型号'}
                  </p>
                  {selectedPoint.productModel ? (
                    <p className="truncate font-mono text-[11px] text-muted-foreground">
                      型号：{selectedPoint.productModel}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <span>
                  {selectedPoint.areaId
                    ? (areaNameById.get(selectedPoint.areaId) ?? '全屋')
                    : '全屋'}
                  {typeof selectedPoint.quoteQty === 'number' && selectedPoint.quoteQty > 0
                    ? ` · 方案共 ${selectedPoint.quoteQty} 件`
                    : ''}
                </span>
                <span className="font-semibold tabular-nums text-foreground">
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
                  className="w-full justify-center"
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

          <div className="min-h-0 flex-1 divide-y divide-border overflow-y-auto p-2">
            {points.length === 0 ? (
              <p className="px-3 py-8 text-center text-xs text-muted-foreground">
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
                      selected ? 'bg-primary/10 ring-1 ring-primary' : 'hover:bg-muted/60',
                    )}
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-1.5">
                        <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] font-medium text-foreground">
                          {pt.code || '设备'}
                        </span>
                        <span className="truncate text-xs font-medium text-foreground">
                          {typeLabel}
                        </span>
                      </div>
                      <p className="truncate text-xs text-muted-foreground">
                        {pt.productName
                          ? `${pt.brandName ? `${pt.brandName} · ` : ''}${pt.productName}`
                          : '待选型'}
                      </p>
                      <p className="truncate text-[11px] text-muted-foreground/80">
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
                    <span className="shrink-0 text-xs font-medium tabular-nums text-foreground">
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
