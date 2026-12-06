'use client'

import { useMemo, useRef, useState } from 'react'
import Image from 'next/image'
import { useRouter } from 'next/navigation'
import {
  ArrowLeft,
  Box,
  Camera,
  CheckCircle2,
  ExternalLink,
  Eye,
  Loader2,
  Lock,
  Sparkles,
  Wifi,
} from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { useToast } from '@astryxdesign/core/Toast'
import { Twin3dIframeHost, type Twin3dIframeHandle } from '@/components/twin-3d/Twin3dIframeHost'
import { WORKBENCH_PAGE_CLASS } from '@/components/page-header'
import { deviceTypeOf } from '@/lib/device-types'
import type { EeveeProjectTwinPayload } from '@/lib/twin3d-payload'
import { cn } from '@/lib/utils'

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
}: {
  projectId: string
  projectName: string
  readOnly: boolean
  archived: boolean
  pluginEnabled: boolean
  initialPayload: EeveeProjectTwinPayload | null
}) {
  const router = useRouter()
  const showToast = useToast()
  const hostRef = useRef<Twin3dIframeHandle>(null)

  const [payload, setPayload] = useState<EeveeProjectTwinPayload | null>(initialPayload)
  const [selectedPointId, setSelectedPointId] = useState<string | null>(null)
  const [viewMode, setViewMode] = useState<'2d' | '3d'>('3d')
  const [wifiVisible, setWifiVisible] = useState(true)
  const [loadingDemo, setLoadingDemo] = useState(false)
  const [capturing, setCapturing] = useState(false)
  const [iframeReady, setIframeReady] = useState(false)
  const [lastSnapshot, setLastSnapshot] = useState<SavedSnapshotInfo | null>(null)

  const areaNameById = useMemo(
    () => new Map((payload?.areas ?? []).map((a) => [a.id, a.name])),
    [payload],
  )

  const points = useMemo(() => payload?.points ?? [], [payload])
  const selectedPoint = useMemo(
    () => (selectedPointId ? (points.find((p) => p.id === selectedPointId) ?? null) : null),
    [points, selectedPointId],
  )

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

  const handleLoadDemoShell = async () => {
    if (readOnly || loadingDemo) return
    setLoadingDemo(true)
    try {
      const saveRes = await fetch(`/api/projects/${projectId}/twin-3d/data`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'demo' }),
      })
      const saveJson = (await saveRes.json().catch(() => null)) as {
        ok?: boolean
        error?: string
      } | null
      if (!saveRes.ok || !saveJson?.ok) {
        throw new Error(saveJson?.error || '载入示范白模壳失败')
      }

      const dataRes = await fetch(`/api/projects/${projectId}/twin-3d/data`, { cache: 'no-store' })
      const dataJson = (await dataRes.json().catch(() => null)) as {
        ok?: boolean
        error?: string
        project?: EeveeProjectTwinPayload | null
      } | null
      if (!dataRes.ok || !dataJson?.ok || !dataJson.project) {
        throw new Error(dataJson?.error || '读取项目 3D 载荷失败')
      }
      setPayload(dataJson.project)
      setSelectedPointId(null)
      showToast({ body: '已载入示范白模壳，设备点位与价格保持点位图单源映射' })
      router.refresh()
    } catch (err) {
      showToast({
        body: err instanceof Error ? err.message : '载入示范白模壳失败',
        type: 'error',
      })
    } finally {
      setLoadingDemo(false)
    }
  }

  const handleToggleViewMode = (nextMode: '2d' | '3d') => {
    setViewMode(nextMode)
    hostRef.current?.setViewMode(nextMode, true)
  }

  const handleSelectPoint = (pointId: string) => {
    setSelectedPointId(pointId)
    hostRef.current?.highlightPoints([pointId], true)
  }

  const handleToggleWifi = () => {
    const next = !wifiVisible
    setWifiVisible(next)
    hostRef.current?.setWifiCoverage(next)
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
      showToast({ body: '2K 渲染快照已存入媒体库' })
    } catch (err) {
      showToast({
        body: err instanceof Error ? err.message : '保存 3D 快照失败',
        type: 'error',
      })
    } finally {
      setCapturing(false)
    }
  }

  if (!payload) {
    return (
      <div className={WORKBENCH_PAGE_CLASS}>
        <div className="mb-4 flex items-center justify-between gap-3">
          <Button
            variant="ghost"
            size="sm"
            href={`/projects/${projectId}/point-map`}
            icon={<ArrowLeft />}
            label="返回点位图"
          />
          {readOnly ? (
            <Badge variant="neutral" label={archived ? '已归档只读' : '只读权限'} />
          ) : null}
        </div>
        <EmptyState
          icon={<Box className="size-6" />}
          title="尚未配置 3D 空间白模壳"
          description="Projects.twin3d 仅存储户型墙体、门窗与纯白模软装；所有智能设备点位与单价继续由 2D 点位图与产品库实时单源驱动，互不重复计数。"
          actions={
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button
                variant="primary"
                size="sm"
                isDisabled={readOnly || loadingDemo}
                isLoading={loadingDemo}
                onClick={() => void handleLoadDemoShell()}
                icon={<Sparkles />}
                label="载入示范白模壳（试用）"
              />
              <Button
                variant="secondary"
                size="sm"
                href={`/projects/${projectId}/point-map`}
                label="回到 2D 点位图"
              />
            </div>
          }
        />
      </div>
    )
  }

  return (
    <div className={WORKBENCH_PAGE_CLASS}>
      <header className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="ghost"
            size="sm"
            href={`/projects/${projectId}/point-map`}
            icon={<ArrowLeft />}
            label="2D 点位图"
          />
          <span aria-hidden className="h-4 w-px bg-border" />
          <h2 className="text-sm font-semibold">{projectName} · 3D 智控空间</h2>
          <Badge variant="neutral" label={`${points.length} 个映射点位`} />
          {iframeReady ? (
            <Badge variant="success" label="视口已联动" />
          ) : (
            <Badge variant="neutral" label="初始化中…" />
          )}
          {payload.quoteContext?.isFinalized ? (
            <Badge
              variant="neutral"
              icon={<Lock className="size-3" />}
              label={`定稿报价锁定 · ${payload.quoteContext.quoteName || '已定稿'}`}
            />
          ) : payload.quoteContext?.hasQuote ? (
            <Badge variant="neutral" label="方案对比预览（未定稿）" />
          ) : null}
          {readOnly ? (
            <Badge variant="neutral" label={archived ? '已归档只读' : '只读权限'} />
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="切换 2D 与 3D 视角"
            className="inline-flex items-center rounded-lg border border-border bg-muted p-0.5"
          >
            <button
              type="button"
              data-slot="twin3d-view-2d"
              onClick={() => handleToggleViewMode('2d')}
              className={cn(
                'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                viewMode === '2d'
                  ? 'bg-background text-foreground shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              2D 平面
            </button>
            <button
              type="button"
              data-slot="twin3d-view-3d"
              onClick={() => handleToggleViewMode('3d')}
              className={cn(
                'rounded-md px-2.5 py-1 text-xs font-medium transition-colors',
                viewMode === '3d'
                  ? 'bg-background text-foreground shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              3D 立体
            </button>
          </div>

          <Button
            variant={wifiVisible ? 'primary' : 'secondary'}
            size="sm"
            data-slot="twin3d-host-wifi-toggle"
            isDisabled={!iframeReady}
            onClick={handleToggleWifi}
            icon={<Wifi />}
            label="Wi-Fi 覆盖"
          />

          <Button
            variant="secondary"
            size="sm"
            data-slot="twin3d-capture-snapshot"
            isDisabled={readOnly || !iframeReady || capturing}
            isLoading={capturing}
            onClick={() => void handleCaptureSnapshot()}
            icon={capturing ? <Loader2 className="animate-spin" /> : <Camera />}
            label="2K 快照存媒体库"
          />
        </div>
      </header>

      {lastSnapshot ? (
        <div
          data-slot="twin3d-snapshot-banner"
          className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-success/40 bg-success/5 px-4 py-2.5 text-xs"
        >
          <span className="flex items-center gap-2 font-medium text-foreground">
            <CheckCircle2 className="size-4 text-success" />
            已保存 3D 渲染快照到媒体库（{lastSnapshot.width ?? '—'} × {lastSnapshot.height ?? '—'}）
          </span>
          <a
            href={lastSnapshot.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 font-medium text-primary underline underline-offset-4"
          >
            <Eye className="size-3.5" />
            查看原图
          </a>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0">
          <Twin3dIframeHost
            ref={hostRef}
            mode="design"
            payload={payload}
            initialViewMode="3d"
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
        </div>

        <aside
          aria-label="项目点位联动列表"
          className="flex flex-col overflow-hidden rounded-xl border border-border bg-card"
        >
          <div className="border-b border-border px-4 py-3">
            <p className="text-sm font-semibold">设备点位联动（单源映射）</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {payload.quoteContext?.isFinalized
                ? '已按定稿报价锁定，如需调整请先修改点位图与报价单'
                : '方案对比预览，最终以点位图与定稿报价为准 · 点击联动 3D 特写'}
            </p>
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

          <div className="max-h-[540px] flex-1 divide-y divide-border overflow-y-auto p-2">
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
      </div>
    </div>
  )
}
