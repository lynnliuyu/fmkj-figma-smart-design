'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import {
  AlertCircle,
  ArrowRight,
  Box,
  CheckCircle2,
  Coins,
  Download,
  FileSpreadsheet,
  Laptop,
  Layers,
  Loader2,
  MapPin,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Wrench,
} from 'lucide-react'

import { ExpertReviewEntry } from '@/components/expert-review-dialog'
import {
  Twin3dFramelessStage,
  useTwin3dFramelessState,
} from '@/components/twin-3d/Twin3dFramelessChrome'
import { Twin3dIframeHost, type Twin3dIframeHandle } from '@/components/twin-3d/Twin3dIframeHost'
import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { Layout, LayoutContent } from '@astryxdesign/core/Layout'
import { Tab, TabList } from '@astryxdesign/core/TabList'
import type { ExpressRunSnapshot, ExpressStepStatus } from '@/lib/express-runner'
import type { PlannerCatalogItem } from '@/lib/owner-planner'
import type { ProjectPlannerState } from '@/lib/owner-planner-server'
import { cn } from '@/lib/utils'

import { ExpressPlanViewer } from './express-plan-viewer'
import { ExpressPlannerPanel } from './express-planner-panel'
import { ExpressQuotePanel, type DesktopProActionKind } from './express-quote-panel'

const DESKTOP_CTA_COPY: Record<
  DesktopProActionKind,
  { title: string; subtitle: string; detail: string }
> = {
  points: {
    title: '在网页工作台精调点位',
    subtitle: '您的户型图、识别房间与智能点位已全部实时云端同步',
    detail:
      '打开项目工作台即可拖拽微调点位坐标、增减灯具回路或重划房间边界，所有修改实时写库并同步至报价与方案书。',
  },
  quote: {
    title: '在网页工作台编辑商品与报价',
    subtitle: '本方案及报价清单已自动同步至您的云端工作台',
    detail:
      '工作台支持完整产品库换型、单价/施工费核价与对比报价单导出，无需下载客户端即可直接完成。',
  },
  export: {
    title: '导出方案书与施工图',
    subtitle: '支持横版方案书、报价单 PDF、施工点位图与核对清单',
    detail: '打开当前云端项目即可一键导出正式方案书、报价单 PDF、施工水电点位图与安装调试清单。',
  },
}

function stepStatusBadge(status: ExpressStepStatus | undefined) {
  switch (status) {
    case 'completed':
      return { variant: 'success' as const, label: '已完成' }
    case 'running':
      return { variant: 'info' as const, label: '处理中' }
    case 'failed':
      return { variant: 'warning' as const, label: '失败（已退款）' }
    case 'skipped':
      return { variant: 'neutral' as const, label: '未勾选（可补生）' }
    default:
      return { variant: 'neutral' as const, label: '排队中' }
  }
}

export function ExpressResultView({
  initialSnapshot,
  twin3dCost,
  desktopAllowed,
  plannerState = null,
  plannerCatalog = [],
}: {
  initialSnapshot: ExpressRunSnapshot
  twin3dCost: number
  desktopAllowed: boolean
  plannerState?: ProjectPlannerState | null
  plannerCatalog?: PlannerCatalogItem[]
}) {
  const [snapshot, setSnapshot] = useState<ExpressRunSnapshot>(initialSnapshot)
  const [viewTab, setViewTab] = useState<'2d' | '3d'>(initialSnapshot.twin3d ? '3d' : '2d')
  const [busyAction, setBusyAction] = useState<'retry' | 'generate3d' | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [desktopDialogAction, setDesktopDialogAction] = useState<DesktopProActionKind | null>(null)
  const twin3dHostRef = useRef<Twin3dIframeHandle>(null)
  const frameless = useTwin3dFramelessState(twin3dHostRef, {
    escDisabled: Boolean(desktopDialogAction),
  })
  const { resetForReload } = frameless

  useEffect(() => {
    if (viewTab !== '3d') resetForReload()
  }, [viewTab, resetForReload])

  const run = snapshot.run
  const isRunning = run?.status === 'running'
  const balance = snapshot.credits.currentBalance ?? 0

  const refreshSnapshot = useCallback(async () => {
    const res = await fetch(`/api/express/runs/${encodeURIComponent(snapshot.projectId)}`, {
      cache: 'no-store',
    }).catch(() => null)
    if (!res?.ok) return
    const json = (await res.json().catch(() => null)) as {
      ok?: boolean
      snapshot?: ExpressRunSnapshot
    } | null
    if (json?.ok && json.snapshot) {
      setSnapshot(json.snapshot)
    }
  }, [snapshot.projectId])

  useEffect(() => {
    if (!isRunning) return
    const timer = setInterval(() => {
      void refreshSnapshot()
    }, 2500)
    return () => clearInterval(timer)
  }, [isRunning, refreshSnapshot])

  const triggerAction = async (action: 'retry' | 'generate3d') => {
    setActionError(null)
    setBusyAction(action)
    try {
      const res = await fetch(`/api/express/runs/${encodeURIComponent(snapshot.projectId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      })
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean
        code?: string
        error?: string
        snapshot?: ExpressRunSnapshot
      } | null
      if (json?.snapshot) {
        setSnapshot(json.snapshot)
        if (action === 'generate3d' && json.snapshot.twin3d) {
          setViewTab('3d')
        }
      }
      if (!res.ok || !json?.ok) {
        const syncedIdempotentConflict =
          res.status === 409 &&
          (json?.code === 'TWIN3D_ALREADY_COMPLETED' || json?.code === 'NO_FAILED_STEP') &&
          Boolean(json?.snapshot)
        if (!syncedIdempotentConflict) {
          setActionError(json?.error || '操作未能完成，请检查积分余额或稍后重试')
        }
      }
    } catch {
      setActionError('网络异常，请刷新页面查看最新进度')
    } finally {
      setBusyAction(null)
    }
  }

  const dialogCopy = desktopDialogAction ? DESKTOP_CTA_COPY[desktopDialogAction] : null
  const roleLabel = run?.role === 'integrator' ? '自填定价模式' : '业主参考方案'

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-6 sm:py-10 lg:px-8">
      {/* 顶部项目信息 + 专业版转化快捷按钮栏 */}
      <div className="flex flex-col gap-4 rounded-2xl border border-border bg-card p-5 sm:p-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={run?.role === 'integrator' ? 'neutral' : 'info'} label={roleLabel} />
            {snapshot.platform ? (
              <Badge variant="neutral" label={`平台：${snapshot.platform}`} />
            ) : null}
            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-foreground tabular-nums">
              <Coins className="size-3.5 text-primary" />
              实耗 {snapshot.credits.chargedCredits - snapshot.credits.refundedCredits} 积分 · 余额{' '}
              {balance}
            </span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            {snapshot.projectName}
          </h1>
          {snapshot.needSummary ? (
            <p className="whitespace-pre-line text-xs leading-relaxed text-muted-foreground">
              {snapshot.needSummary}
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            data-slot="express-cta-adjust-points"
            icon={<MapPin />}
            onClick={() => setDesktopDialogAction('points')}
            label="调整点位"
          />
          <Button
            size="sm"
            variant="secondary"
            data-slot="express-cta-edit-quote"
            icon={<SlidersHorizontal />}
            onClick={() => setDesktopDialogAction('quote')}
            label="修改商品与定价"
          />
          <Button
            size="sm"
            className="rounded-full bg-primary text-primary-foreground hover:bg-primary/90"
            data-slot="express-cta-export"
            icon={<FileSpreadsheet />}
            onClick={() => setDesktopDialogAction('export')}
            label="导出正式方案与合同"
          />
        </div>
      </div>

      {/* 三步自动化进度条 + 失败断点重试 / 退款提示 */}
      {run ? (
        <section
          data-slot="express-progress-card"
          className="rounded-2xl border border-border bg-card p-5 sm:p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-4">
            <div className="flex items-center gap-2">
              {isRunning ? (
                <Loader2 className="size-4 animate-spin text-primary" />
              ) : run.status === 'completed' ? (
                <CheckCircle2 className="size-4 text-success" />
              ) : (
                <AlertCircle className="size-4 text-warning" />
              )}
              <h2 className="text-sm font-semibold">
                {isRunning
                  ? '后台正在自动执行极速方案流水线（刷新页面可继续查看进度）'
                  : run.status === 'completed'
                    ? '全自动方案生成已完成'
                    : run.status === 'partial_failed'
                      ? '2D 方案与报价已就绪（3D 空间可重试补生）'
                      : '流水线执行中断'}
              </h2>
            </div>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              {run.refundedCredits > 0 ? (
                <Badge variant="success" label={`已自动退还 ${run.refundedCredits} 积分`} />
              ) : null}
              <Button
                size="sm"
                variant="ghost"
                icon={<RefreshCw />}
                onClick={() => void refreshSnapshot()}
                label="刷新状态"
              />
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            {[
              {
                key: 'standardize',
                title: '1. 底图规范复刻',
                status: run.steps.standardize,
                desc: '智能去噪、对齐壁线并生成标准平面底图',
              },
              {
                key: 'pointsAndQuote',
                title: '2. AI 布点与报价',
                status: run.steps.pointsAndQuote,
                desc:
                  run.role === 'owner'
                    ? '按房间自动布设设备并生成业主参考报价'
                    : '按子系统布点并生成集成商待定价清单',
              },
              {
                key: 'twin3d',
                title: '3. 3D 实景空间',
                status: run.steps.twin3d,
                desc: snapshot.twin3d ? '可交互 3D 空间已生成，下方可直接漫游' : '未勾选或待补生',
              },
            ].map((item) => {
              const badge = stepStatusBadge(item.status)
              return (
                <div
                  key={item.key}
                  className={cn(
                    'rounded-xl border p-3.5',
                    item.status === 'running'
                      ? 'border-primary/50 bg-primary/5'
                      : 'border-border/80 bg-muted/20',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-medium">{item.title}</span>
                    <Badge variant={badge.variant} label={badge.label} />
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">{item.desc}</p>
                </div>
              )
            })}
          </div>

          {run.error || actionError ? (
            <div
              role="alert"
              className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/40 bg-warning/10 p-3.5 text-xs"
            >
              <span className="text-foreground">{actionError || run.error}</span>
              {run.retryable ? (
                <Button
                  size="sm"
                  variant="secondary"
                  isLoading={busyAction === 'retry'}
                  isDisabled={busyAction !== null}
                  icon={<RefreshCw />}
                  onClick={() => void triggerAction('retry')}
                  label="断点重试继续"
                />
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      {/* 核心沉浸式视图：2D 规范点位图 ↔ 3D 实景互动漫游 */}
      <section className="rounded-2xl border border-border bg-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
          <TabList
            role="tablist"
            value={viewTab}
            onChange={(v: string) => setViewTab(v === '3d' ? '3d' : '2d')}
            size="sm"
            aria-label="方案预览视图"
          >
            <Tab
              value="2d"
              label="2D 规范点位图"
              icon={<Layers className="size-3.5" />}
              panelId="express-panel-2d"
            />
            <Tab
              value="3d"
              label="3D 实景漫游"
              icon={<Box className="size-3.5" />}
              panelId="express-panel-3d"
            />
          </TabList>

          {!snapshot.twin3d ? (
            <Button
              size="sm"
              variant="secondary"
              data-slot="express-generate-3d-shortcut"
              isLoading={busyAction === 'generate3d'}
              isDisabled={busyAction !== null || !snapshot.floorplan.isStandardized || isRunning}
              icon={<Sparkles />}
              onClick={() => void triggerAction('generate3d')}
              label={`一键补生 3D 实景（${twin3dCost} 积分）`}
            />
          ) : null}
        </div>

        {viewTab === '2d' ? (
          <div id="express-panel-2d">
            <ExpressPlanViewer
              projectName={snapshot.projectName}
              imageUrl={
                snapshot.floorplan.standardizedImageUrl || snapshot.floorplan.previewImageUrl
              }
              isStandardized={snapshot.floorplan.isStandardized}
              areas={snapshot.floorplan.areas}
              points={snapshot.floorplan.points}
              countsBySubsystem={snapshot.floorplan.countsBySubsystem}
            />
          </div>
        ) : (
          <div id="express-panel-3d" className="space-y-3">
            {snapshot.twin3d ? (
              <Twin3dFramelessStage
                controller={frameless}
                density="card"
                dataSlot="express-stage-3d"
                className="h-115 w-full overflow-hidden rounded-xl border border-border sm:h-140 lg:h-160"
              >
                <Twin3dIframeHost
                  ref={twin3dHostRef}
                  mode="share"
                  hud="frameless"
                  shareTitle={snapshot.projectName}
                  payload={snapshot.twin3d}
                  initialTheme="night"
                  intro={false}
                  className="h-full w-full rounded-none border-0 bg-transparent"
                  iframeClassName="block h-full w-full border-0 lg:h-full"
                  onReady={frameless.handleReady}
                  onViewModeChanged={frameless.handleViewModeChanged}
                  onSmartPanelStateChange={frameless.handleSmartPanelStateChange}
                  onFirstPersonTourStateChange={frameless.handleFirstPersonTourStateChange}
                />
              </Twin3dFramelessStage>
            ) : (
              <div className="flex flex-col items-center justify-center gap-4 rounded-xl border border-dashed border-border bg-muted/20 px-6 py-14 text-center">
                <div className="flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
                  <Box className="size-6" />
                </div>
                <div className="max-w-md space-y-1.5">
                  <h3 className="text-base font-semibold">尚未生成 3D 实景空间</h3>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    您本次选择了极速 2D 点位图与报价（2
                    积分）。点击下方按钮即可基于已规范化的底图与点位自动生成可交互 3D 空间（消耗{' '}
                    <strong className="text-foreground">{twin3dCost} 积分</strong>，当前余额{' '}
                    <strong className="text-foreground tabular-nums">{balance}</strong> 积分）。
                  </p>
                </div>
                <Button
                  size="lg"
                  data-slot="express-generate-3d-button"
                  className="rounded-full bg-primary px-6 text-primary-foreground hover:bg-primary/90"
                  isLoading={busyAction === 'generate3d'}
                  isDisabled={
                    busyAction !== null ||
                    !snapshot.floorplan.isStandardized ||
                    isRunning ||
                    balance < twin3dCost
                  }
                  icon={<Sparkles />}
                  onClick={() => void triggerAction('generate3d')}
                  label={
                    balance < twin3dCost
                      ? `余额不足（补生 3D 需 ${twin3dCost} 积分，当前 ${balance}）`
                      : `一键补生 3D 实景空间（${twin3dCost} 积分）`
                  }
                />
              </div>
            )}
          </div>
        )}
      </section>

      {/* 身份定制报价单 */}
      <ExpressQuotePanel quote={snapshot.quote} onOpenDesktopPro={setDesktopDialogAction} />

      {/* Step 2–3 · 真实数据库持久化模块化切换 + 2D 点位图 + 报价与换品 (#790) */}
      {plannerState ? (
        <ExpressPlannerPanel initialState={plannerState} initialCatalog={plannerCatalog} />
      ) : null}

      {/* Step 4 & Step 5 · 温和 ¥20 顾问把关 + 一键匹配安装调试服务商 (#790) */}
      <ExpertReviewEntry
        projectId={snapshot.projectId}
        projectName={snapshot.projectName}
        variant="banner"
      />

      <div
        data-slot="express-match-partner-card"
        className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-border bg-card px-5 py-4 sm:px-6"
      >
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-subtle text-foreground ring-1 ring-border/75">
            <Wrench className="size-4" />
          </span>
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-foreground">
              需要按此方案帮你匹配靠谱安装调试服务商吗？
            </p>
            <p className="text-xs text-muted-foreground">
              自动带入本项目点位与设备品类，支持设备自购或全托管代买，手机号与微信仅平台撮合可见防骚扰。
            </p>
          </div>
        </div>
        <Button
          size="sm"
          variant="primary"
          href={`/projects/${encodeURIComponent(snapshot.projectId)}/install-order`}
          endContent={<ArrowRight className="size-3.5" />}
          label="按此方案匹配服务商"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-xs text-muted-foreground">
        <Link href="/express" className="inline-flex items-center gap-1 hover:text-foreground">
          ← 返回 5 步规划台
        </Link>
        <Link
          href={`/projects/${snapshot.projectId}`}
          className="inline-flex items-center gap-1 hover:text-foreground"
        >
          在网页工作台继续精调点位与报价 →
        </Link>
      </div>

      {/* 专业版桌面端引导弹窗 */}
      <Dialog
        isOpen={Boolean(desktopDialogAction)}
        onOpenChange={(open) => !open && setDesktopDialogAction(null)}
        width="min(92vw, 540px)"
      >
        {dialogCopy ? (
          <Layout
            header={
              <DialogHeader
                title={dialogCopy.title}
                subtitle={dialogCopy.subtitle}
                onOpenChange={() => setDesktopDialogAction(null)}
                hasDivider
              />
            }
            content={
              <LayoutContent padding={5}>
                <div data-slot="express-desktop-pro-dialog" className="space-y-4">
                  <div className="rounded-xl border border-primary/25 bg-primary/5 p-4 text-xs leading-relaxed text-foreground">
                    <div className="flex items-center gap-2 font-semibold">
                      <CheckCircle2 className="size-4 text-primary" />
                      <span>方案已云端同步：{snapshot.projectName}</span>
                    </div>
                    <p className="mt-1.5 text-muted-foreground">{dialogCopy.detail}</p>
                    <p className="mt-2 font-mono text-[11px] text-muted-foreground">
                      云端项目 ID：{snapshot.projectId}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
                    {desktopAllowed ? (
                      <Button
                        className="rounded-full bg-primary text-primary-foreground hover:bg-primary/90"
                        href={`/projects/${snapshot.projectId}`}
                        icon={<ArrowRight />}
                        label="直接在当前桌面端工作台打开"
                      />
                    ) : (
                      <>
                        <Button
                          variant="secondary"
                          icon={<Laptop />}
                          onClick={() => setDesktopDialogAction(null)}
                          label="已安装桌面端 · 我去登录打开"
                        />
                        <Button
                          className="rounded-full bg-primary text-primary-foreground hover:bg-primary/90"
                          href="/download"
                          icon={<Download />}
                          label="前往下载 Eevee 专业版桌面端"
                        />
                      </>
                    )}
                  </div>
                </div>
              </LayoutContent>
            }
          />
        ) : null}
      </Dialog>
    </div>
  )
}
