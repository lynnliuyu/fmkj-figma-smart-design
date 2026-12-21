'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  ArrowRight,
  ArrowUpDown,
  Check,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  ImagePlus,
  Loader2,
  MessageCircle,
  Printer,
  Sparkles,
  Upload,
  Wrench,
} from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { Switch } from '@astryxdesign/core/Switch'
import { useToast } from '@astryxdesign/core/Toast'
import { ExpertReviewEntry } from '@/components/expert-review-dialog'
import { ProductBuyLinks } from '@/components/product-buy-links'
import {
  buildModularPlanPoints,
  buildPlanSvg,
  buildQuoteCsv,
  computeModularQuote,
  DEFAULT_PLANNER_MODULES,
  getCatalogCandidates,
  LIGHTING_MODE_OPTIONS,
  PLANNER_ECOSYSTEM_OPTIONS,
  PLANNER_MODULE_COLORS,
  PLANNER_MODULE_LABELS,
  plannerCategoriesForInstallOrder,
  plannerModulesToExpressSubsystems,
  SAMPLE_FLOORPLAN_ROOMS,
  SAMPLE_PLAN_SIZE,
  type PlannerCatalogItem,
  type PlannerModuleKey,
  type PlannerModules,
  type PlannerPoint,
  type PlannerQuoteLine,
} from '@/lib/owner-planner'
import { cn } from '@/lib/utils'

import { OwnerPlannerCanvas } from './owner-planner-canvas'
import {
  GuestExpertReviewDialog,
  PlannerItemThumb,
  SwapProductDialog,
} from './owner-planner-dialogs'

export type RecentPlannerRun = {
  projectId: string
  projectName: string
  status: string
  updatedAt: string
}

const ACCEPTED_MIME = new Set(['image/png', 'image/jpeg', 'image/webp'])
const MAX_BYTES = 10 * 1024 * 1024

function formatYuan(n: number): string {
  return `¥${Math.round(n).toLocaleString('zh-CN')}`
}

function triggerDownload(content: string, filename: string, mime: string) {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function OwnerPlannerClient({
  isLoggedIn,
  userLabel,
  creditBalance,
  standardizeCost,
  twin3dCost,
  catalog,
  recentRuns,
}: {
  isLoggedIn: boolean
  userLabel: string | null
  creditBalance: number
  standardizeCost: number
  twin3dCost: number
  catalog: PlannerCatalogItem[]
  recentRuns: RecentPlannerRun[]
}) {
  const router = useRouter()
  const showToast = useToast()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [modules, setModules] = useState<PlannerModules>(DEFAULT_PLANNER_MODULES)
  const [selectedOverrides, setSelectedOverrides] = useState<Record<string, string>>({})
  const [activeLayer, setActiveLayer] = useState<PlannerModuleKey | 'all'>('all')
  const [selectedPoint, setSelectedPoint] = useState<PlannerPoint | null>(null)
  const [swapLine, setSwapLine] = useState<PlannerQuoteLine | null>(null)
  const [guestExpertOpen, setGuestExpertOpen] = useState(false)

  const [projectName, setProjectName] = useState('我的 118㎡ 三居智能方案')
  const [usingSample, setUsingSample] = useState(true)
  const [uploadedFile, setUploadedFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [dragActive, setDragActive] = useState(false)
  const [fileError, setFileError] = useState<string | null>(null)
  const [submittingAi, setSubmittingAi] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  useEffect(() => {
    if (!uploadedFile) {
      setPreviewUrl(null)
      return
    }
    const url = URL.createObjectURL(uploadedFile)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [uploadedFile])

  const points = useMemo(
    () =>
      buildModularPlanPoints(
        SAMPLE_FLOORPLAN_ROOMS,
        modules,
        SAMPLE_PLAN_SIZE.width,
        SAMPLE_PLAN_SIZE.height,
      ),
    [modules],
  )

  const quote = useMemo(
    () => computeModularQuote(points, catalog, selectedOverrides, modules),
    [points, catalog, selectedOverrides, modules],
  )

  const visiblePoints = useMemo(
    () => (activeLayer === 'all' ? points : points.filter((p) => p.moduleKey === activeLayer)),
    [activeLayer, points],
  )

  const swapCandidates = useMemo(() => {
    if (!swapLine) return []
    return getCatalogCandidates(swapLine.deviceType, catalog, modules.ecosystem)
  }, [swapLine, catalog, modules.ecosystem])

  const activeProjectId = recentRuns[0]?.projectId ?? null
  /** 业主已选择本地自家户型图但尚未点击生成落库前，严禁把 118㎡ 示例图/旧项目当真方案导出或发单。 */
  const pendingAiGeneration = Boolean(uploadedFile)
  const generateBtnLabel =
    standardizeCost > 0 ? `生成我家点位图（约 ${standardizeCost} 积分）` : '免费生成我家点位图'

  function handleSelectFile(candidate: File | null | undefined) {
    if (!candidate) return
    setFileError(null)
    setSubmitError(null)
    if (candidate.type && !ACCEPTED_MIME.has(candidate.type.toLowerCase())) {
      setFileError('请上传 PNG / JPG / WebP 格式的户型图片')
      return
    }
    if (candidate.size > MAX_BYTES) {
      setFileError('图片超过 10MB，请压缩后再上传')
      return
    }
    setUploadedFile(candidate)
    setUsingSample(false)
    if (candidate.name) {
      const base = candidate.name.replace(/\.[^.]+$/, '').slice(0, 28)
      if (base) setProjectName(`${base} 智能方案`)
    }
    showToast({ body: `已载入本地户型图，请点击「${generateBtnLabel}」生成真实方案` })
  }

  function handleUseSample() {
    setUploadedFile(null)
    setFileError(null)
    setUsingSample(true)
    setProjectName('示例 · 118㎡ 三居智能方案')
    document.getElementById('planner-step-3')?.scrollIntoView({ behavior: 'smooth' })
  }

  async function handleRunCloudAi(include3d = false) {
    if (!isLoggedIn) {
      router.push('/login?from=/express')
      return
    }
    if (!uploadedFile) {
      setFileError('请先上传一张清晰的户型图片，或先使用示例户型体验实时规划')
      document.getElementById('planner-step-2')?.scrollIntoView({ behavior: 'smooth' })
      return
    }
    setSubmittingAi(true)
    setSubmitError(null)
    try {
      const fd = new FormData()
      fd.set('role', 'owner')
      fd.set('projectName', projectName.trim() || '我的智能家居方案')
      fd.set('preset', modules.lightingMode === 'no_main_light' ? 'full' : 'light')
      fd.set('subsystems', JSON.stringify(plannerModulesToExpressSubsystems(modules)))
      fd.set('include3d', include3d ? 'true' : 'false')
      const eco = PLANNER_ECOSYSTEM_OPTIONS.find((o) => o.key === modules.ecosystem)?.platformName
      if (eco) fd.set('platform', eco)
      fd.set('file', uploadedFile)

      const res = await fetch('/api/express/runs', { method: 'POST', body: fd })
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean
        error?: string
        snapshot?: { projectId?: string }
      } | null
      if (!res.ok || !json?.ok || !json.snapshot?.projectId) {
        setSubmitError(json?.error || '启动 AI 精算失败，请检查积分余额或稍后重试')
        return
      }
      router.push(`/express/${json.snapshot.projectId}`)
    } catch {
      setSubmitError('网络异常，请稍后重试')
    } finally {
      setSubmittingAi(false)
    }
  }

  function handleExportQuoteCsv() {
    if (pendingAiGeneration) {
      showToast({ body: `请先点击「${generateBtnLabel}」生成你家真实方案后再导出` })
      document.getElementById('planner-step-2')?.scrollIntoView({ behavior: 'smooth' })
      return
    }
    const exportTitle = usingSample
      ? `示例118㎡-${projectName.trim() || '智能家居报价单'}`
      : projectName.trim() || '繁梦空间全屋智能方案'
    const csv = buildQuoteCsv(quote, exportTitle)
    triggerDownload(csv, `${exportTitle}.csv`, 'text/csv;charset=utf-8')
    showToast({ body: '已导出报价单 CSV（Excel 可直接打开）' })
  }

  function handleExportPlanSvg() {
    if (pendingAiGeneration) {
      showToast({ body: `请先点击「${generateBtnLabel}」生成你家真实点位图后再导出` })
      document.getElementById('planner-step-2')?.scrollIntoView({ behavior: 'smooth' })
      return
    }
    const exportTitle = usingSample
      ? `示例118㎡-${projectName.trim() || '2D智能点位图'}`
      : projectName.trim() || '繁梦空间全屋智能方案'
    const svg = buildPlanSvg(SAMPLE_FLOORPLAN_ROOMS, points, exportTitle)
    triggerDownload(svg, `${exportTitle}.svg`, 'image/svg+xml;charset=utf-8')
    showToast({ body: '已导出 2D 点位图 SVG' })
  }

  const installOrderHref =
    !pendingAiGeneration && activeProjectId
      ? `/projects/${encodeURIComponent(activeProjectId)}/install-order?cats=${encodeURIComponent(plannerCategoriesForInstallOrder(modules).join(','))}&from=${encodeURIComponent('/express')}`
      : isLoggedIn
        ? '/projects'
        : '/login?from=/express'

  const presentModules = (Object.keys(PLANNER_MODULE_LABELS) as PlannerModuleKey[]).filter(
    (k) => quote.countsByModule[k] > 0,
  )

  return (
    <div className="mx-auto max-w-[1440px] space-y-8 px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
      {/* 顶栏标题 + 5 步极简进度导航 */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="info" label="业主 5 步一站式规划台" />
              <span className="text-xs text-muted-foreground">
                2D 点位图永久免费 · 新用户首单赠 1 次 3D 实景体验（30 积分）
              </span>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-balance text-foreground sm:text-3xl">
              选方案、看点位、算报价，一站完成全屋智能规划
            </h1>
          </div>
          {isLoggedIn ? (
            <Button
              as={Link}
              href="/projects"
              variant="secondary"
              size="sm"
              label="进入我的项目工作台"
              endContent={<ArrowRight className="size-3.5" />}
            />
          ) : null}
        </div>

        <nav
          aria-label="5 步规划进度"
          data-slot="planner-step-bar"
          className="grid grid-cols-2 gap-2 sm:grid-cols-5"
        >
          {[
            { id: 'planner-step-1', num: '1', label: '微信扫码登录', done: isLoggedIn },
            { id: 'planner-step-2', num: '2', label: '户型与方案模块', done: true },
            { id: 'planner-step-3', num: '3', label: '2D 点位与实时报价', done: true },
            { id: 'planner-step-4', num: '4', label: '导出与专家把关', done: false },
            { id: 'planner-step-5', num: '5', label: '匹配装调服务商', done: false },
          ].map((s) => (
            <a
              key={s.id}
              href={`#${s.id}`}
              className="flex items-center gap-2 rounded-xl bg-card px-3 py-2.5 text-xs font-medium text-foreground shadow-2xs ring-1 ring-border/75 transition-colors hover:bg-muted/40"
            >
              <span
                className={cn(
                  'flex size-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold',
                  s.done ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground',
                )}
              >
                {s.done ? <Check className="size-3" /> : s.num}
              </span>
              <span className="truncate">{s.label}</span>
            </a>
          ))}
        </nav>
      </section>

      {/* Step 1 · 微信扫码登录（兼邮箱登录） */}
      <section id="planner-step-1" data-slot="planner-step-1">
        {isLoggedIn ? (
          <Card
            padding={0}
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-0 bg-card px-5 py-3.5 shadow-2xs ring-1 ring-border/80"
          >
            <div className="flex flex-wrap items-center gap-2.5 text-sm">
              <CheckCircle2 className="size-4 text-success" />
              <span className="font-medium text-foreground">Step 1 已登录：{userLabel}</span>
              <span className="text-xs text-muted-foreground tabular-nums">
                当前积分余额 {creditBalance} · 2D 点位图与实时报价永久免费
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {activeProjectId ? (
                <Button
                  as={Link}
                  href={`/express/${activeProjectId}`}
                  variant="secondary"
                  size="sm"
                  label="查看最近 AI 精算项目"
                />
              ) : null}
              <Button
                as={Link}
                href="/install-orders"
                variant="ghost"
                size="sm"
                label="我的安装单"
              />
            </div>
          </Card>
        ) : (
          <Card
            padding={0}
            className="flex flex-col items-start justify-between gap-4 rounded-2xl border-0 bg-card px-5 py-4 shadow-2xs ring-1 ring-border/80 sm:flex-row sm:items-center sm:px-6"
          >
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Sparkles className="size-4 text-primary" />
                <h2 className="text-sm font-semibold text-balance text-foreground">
                  Step 1 · 微信扫码登录（电脑 / 手机网页直接用，免下载）
                </h2>
              </div>
              <p className="text-xs text-muted-foreground">
                2D 点位图永久免费 · 新用户首单赠 1 次 3D 实景体验（30
                积分）；不登录也可先点击右侧直接体验示例户型。
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleUseSample}
                label="先体验示例户型"
              />
              <Button
                as={Link}
                href="/login?from=/express"
                variant="primary"
                size="sm"
                data-slot="planner-login-btn"
                label="微信扫码 / 邮箱登录"
              />
            </div>
          </Card>
        )}
      </section>

      {/* Step 2 · 上传户型图 + 模块化方案设计切换 */}
      <section
        id="planner-step-2"
        data-slot="planner-step-2"
        className="grid gap-5 lg:grid-cols-12"
      >
        {/* 左：上传户型图 / 示例户型 */}
        <Card
          padding={0}
          className="flex flex-col justify-between gap-4 rounded-2xl border-0 bg-card p-5 shadow-2xs ring-1 ring-border/80 lg:col-span-5"
        >
          <div className="space-y-2">
            <h2 className="text-sm font-semibold text-foreground">Step 2 · 上传自家户型图</h2>
            <p className="text-xs text-muted-foreground">
              支持拖拽、相册上传或手机直接拍纸质户型图；暂无图纸可直接使用 118㎡ 示例户型。
            </p>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault()
              setDragActive(true)
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault()
              setDragActive(false)
              handleSelectFile(e.dataTransfer.files?.[0])
            }}
            onClick={() => fileInputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                fileInputRef.current?.click()
              }
            }}
            className={cn(
              'flex min-h-40 cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-4 py-6 text-center transition-colors',
              dragActive
                ? 'border-primary bg-primary/8'
                : 'border-border/85 bg-muted/20 hover:bg-muted/35',
            )}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => handleSelectFile(e.target.files?.[0])}
            />
            {previewUrl ? (
              <div className="relative h-28 w-full overflow-hidden rounded-lg bg-white ring-1 ring-border/70">
                <Image
                  src={previewUrl}
                  alt="已上传户型图预览"
                  fill
                  unoptimized
                  className="object-contain"
                />
              </div>
            ) : (
              <>
                <span className="flex size-10 items-center justify-center rounded-xl bg-card text-muted-foreground ring-1 ring-border/70">
                  <Upload className="size-4" />
                </span>
                <p className="mt-2.5 text-xs font-medium text-foreground">
                  点击或拖拽上传户型图（PNG / JPG / WebP，≤10MB）
                </p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {usingSample ? '当前正在使用 118㎡ 三居示例户型预览' : '已准备就绪'}
                </p>
              </>
            )}
          </div>

          {fileError ? <p className="text-xs text-destructive">{fileError}</p> : null}
          {submitError ? <p className="text-xs text-destructive">{submitError}</p> : null}

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              icon={<ImagePlus className="size-3.5" />}
              onClick={handleUseSample}
              label="体验示例户型（118㎡）"
            />
            {uploadedFile ? (
              <Button
                type="button"
                variant="primary"
                size="sm"
                data-slot="planner-generate-my-plan-btn"
                isDisabled={submittingAi}
                icon={
                  submittingAi ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="size-3.5" />
                  )
                }
                onClick={() => void handleRunCloudAi(false)}
                label={generateBtnLabel}
              />
            ) : null}
          </div>
          {pendingAiGeneration ? (
            <p
              data-slot="planner-pending-ai-hint"
              className="text-[11px] font-medium text-amber-800 dark:text-amber-300"
            >
              已选本地户型图「{uploadedFile?.name}」，尚未生成真实点位图。下方仍为 118㎡
              示例预览，点击「{generateBtnLabel}」落库后才可导出图纸或匹配服务商。
            </p>
          ) : null}
        </Card>

        {/* 右：模块化方案设计切换（无主灯/有主灯 + 监控 + Wi-Fi + 窗帘/门锁/传感） */}
        <Card
          padding={0}
          className="space-y-5 rounded-2xl border-0 bg-card p-5 shadow-2xs ring-1 ring-border/80 lg:col-span-7"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-foreground">
              方案设计选项（切换即实时重算 2D 点位与报价）
            </h2>
            <span className="text-[11px] text-muted-foreground">网页端与小程序同口径共享引擎</span>
          </div>

          {/* 灯光方案：无主灯 vs 有主灯 */}
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">灯光方案</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {LIGHTING_MODE_OPTIONS.map((opt) => {
                const active = modules.lightingMode === opt.key
                return (
                  <button
                    key={opt.key}
                    type="button"
                    aria-pressed={active}
                    data-slot={`lighting-mode-${opt.key}`}
                    onClick={() => setModules((prev) => ({ ...prev, lightingMode: opt.key }))}
                    className={cn(
                      'rounded-xl px-4 py-3 text-left transition-colors',
                      active
                        ? 'bg-primary/8 ring-2 ring-primary'
                        : 'bg-muted/25 ring-1 ring-border/80 hover:bg-muted/45',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-foreground">{opt.label}</span>
                      {active ? <Check className="size-4 text-primary" /> : null}
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-muted-foreground">
                      {opt.subtitle}
                    </p>
                  </button>
                )
              })}
            </div>
          </div>

          {/* 可选功能模块开关 */}
          <div className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">按需开关功能模块</p>
            <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
              {[
                { key: 'securityCamera' as const, label: '安防监控', desc: '玄关 / 客厅摄像头' },
                { key: 'wholeHomeWifi' as const, label: '全屋 Wi-Fi', desc: '主路由 + AP 面板' },
                { key: 'electricCurtain' as const, label: '电动窗帘', desc: '客厅 / 卧室轨道电机' },
                { key: 'smartLock' as const, label: '智能门锁', desc: '入户门锁联动归家' },
                { key: 'sensors' as const, label: '传感安防', desc: '存在 / 水浸 / 烟雾' },
              ].map((item) => (
                <div
                  key={item.key}
                  data-slot={`module-toggle-${item.key}`}
                  className="flex items-center justify-between gap-3 rounded-xl bg-muted/25 px-3.5 py-2.5 ring-1 ring-border/75"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-foreground">{item.label}</p>
                    <p className="truncate text-[11px] text-muted-foreground">{item.desc}</p>
                  </div>
                  <Switch
                    id={`module-switch-${item.key}`}
                    label={item.label}
                    isLabelHidden
                    value={modules[item.key]}
                    onChange={(checked: boolean) =>
                      setModules((prev) => ({ ...prev, [item.key]: checked }))
                    }
                  />
                </div>
              ))}
            </div>
          </div>

          {/* 生态平台选择 */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 text-xs font-medium text-muted-foreground">智能生态：</span>
            {PLANNER_ECOSYSTEM_OPTIONS.map((eco) => {
              const active = modules.ecosystem === eco.key
              return (
                <button
                  key={eco.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setModules((prev) => ({ ...prev, ecosystem: eco.key }))}
                  className={cn(
                    'rounded-full px-3 py-1 text-xs font-medium transition-colors',
                    active
                      ? 'bg-foreground text-background'
                      : 'bg-muted/40 text-muted-foreground ring-1 ring-border/70 hover:text-foreground',
                  )}
                >
                  {eco.label}
                </button>
              )
            })}
          </div>
        </Card>
      </section>

      {/* Step 3 · 免费 2D 点位图 × 右侧实时联动报价 × 行内换品（1440px 双栏同屏） */}
      <section
        id="planner-step-3"
        data-slot="planner-step-3"
        className="grid items-start gap-5 xl:grid-cols-12"
      >
        {/* 左栏：实时 2D 点位图 */}
        <OwnerPlannerCanvas
          lightingLabel={quote.lightingLabel}
          points={points}
          visiblePoints={visiblePoints}
          presentModules={presentModules}
          countsByModule={quote.countsByModule}
          activeLayer={activeLayer}
          onSelectLayer={setActiveLayer}
          selectedPoint={selectedPoint}
          onSelectPoint={setSelectedPoint}
          previewUrl={null}
          samplePreviewNotice={
            pendingAiGeneration
              ? `当前为 118㎡ 示例户型预览（非你已上传的「${uploadedFile?.name ?? '本地户型图'}」），请先在 Step 2 点击「${generateBtnLabel}」替换为真实点位与报价。`
              : null
          }
          twin3dCost={twin3dCost}
          onGenerate3d={() => void handleRunCloudAi(true)}
        />

        {/* 右栏：实时联动报价 + 行内更换商品 + 京东/淘宝直买 */}
        <Card
          padding={0}
          className="overflow-hidden rounded-2xl border-0 bg-card shadow-2xs ring-1 ring-border/80 xl:col-span-6"
        >
          <div className="flex flex-wrap items-end justify-between gap-3 border-b border-border/70 px-5 py-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-foreground">实时设备报价明细</h2>
                <Badge variant="neutral" label={quote.lightingLabel} />
                <Badge variant="neutral" label={quote.ecosystemLabel} />
                <Badge
                  variant={isLoggedIn ? 'info' : 'neutral'}
                  label={
                    isLoggedIn
                      ? '规则试算 · 上传户型图后自动落库'
                      : '未登录实时查价试算 · 登录后自动保存至我的项目'
                  }
                />
              </div>
              <p className="text-xs text-muted-foreground tabular-nums">
                {quote.lines.length} 类设备 · 共 {quote.totalDevices} 件
                {quote.pendingLineCount > 0 ? ` · 含 ${quote.pendingLineCount} 项待选型` : ''}
                {' · '}点「更换商品」即改即算
              </p>
            </div>
            <div className="text-left">
              <p className="text-[11px] text-muted-foreground">
                {quote.pendingLineCount > 0 ? '已匹配商品合计（待选型不计入）' : '参考设备合计'}
              </p>
              <p
                data-slot="planner-quote-total"
                className="text-2xl font-semibold tracking-tight text-foreground tabular-nums"
              >
                {quote.totalPriceYuan > 0 ? formatYuan(quote.totalPriceYuan) : '待选型'}
              </p>
            </div>
          </div>

          <ul className="divide-y divide-border/70" data-slot="planner-quote-list">
            {quote.lines.map((line) => (
              <li
                key={line.lineKey}
                data-slot="planner-quote-row"
                className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <PlannerItemThumb
                    imageUrl={line.imageUrl}
                    alt={line.productName}
                    moduleKey={line.moduleKey}
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className="size-2 shrink-0 rounded-full"
                        style={{ backgroundColor: PLANNER_MODULE_COLORS[line.moduleKey] }}
                      />
                      <span className="truncate text-sm font-medium text-foreground">
                        {line.productName}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-[11px] text-muted-foreground">
                      {line.deviceLabel} · {line.roomSummary} · {line.quantity} {line.unit}
                      {line.unitPriceYuan !== null
                        ? ` × ${formatYuan(line.unitPriceYuan)}`
                        : ' · 暂未定价'}
                    </p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        data-slot={`swap-product-${line.deviceType}`}
                        onClick={() => setSwapLine(line)}
                        className="inline-flex items-center gap-1 rounded-md bg-muted/60 px-2 py-0.5 text-[11px] font-medium text-foreground ring-1 ring-border/70 transition-colors hover:bg-muted"
                      >
                        <ArrowUpDown className="size-3" />
                        <span>{line.pricePending ? '选择在售商品' : '更换商品'}</span>
                      </button>
                      {line.productId ? (
                        <ProductBuyLinks
                          productId={line.productId}
                          productName={line.productName}
                          hasJd={line.hasJdLink}
                          hasTaobaoUrl={line.hasTaobaoUrl}
                          hasTaobaoTpwd={line.hasTaobaoTpwd}
                          size="xs"
                          printHidden
                        />
                      ) : null}
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center justify-between gap-2 sm:flex-col sm:items-end sm:justify-center sm:gap-0.5 sm:text-right">
                  {line.subtotalYuan !== null ? (
                    <p className="text-sm font-semibold text-foreground tabular-nums">
                      {formatYuan(line.subtotalYuan)}
                    </p>
                  ) : (
                    <Badge variant="warning" label="待选型" />
                  )}
                  {line.sku && line.sku !== '待选型' ? (
                    <p className="font-mono text-[10px] text-muted-foreground">{line.sku}</p>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </section>

      {/* Step 4 · 确认导出报价与 2D 点位图 + 温和 ¥20 专家把关提示 */}
      <section id="planner-step-4" data-slot="planner-step-4" className="space-y-4">
        <Card
          padding={0}
          className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border-0 bg-card p-5 shadow-2xs ring-1 ring-border/80 sm:px-6"
        >
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-foreground">
              Step 4 · 确认并直接导出报价单与 2D 点位图
            </h2>
            <p className="text-xs text-muted-foreground">
              {pendingAiGeneration
                ? `已选择本地户型图，请先点击「${generateBtnLabel}」生成真实方案后再导出，避免误导出 118㎡ 示例图。`
                : '导出后可直接拿去对比、沟通装修水电交底或分享给家人一起核对。'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              data-slot="planner-export-csv"
              isDisabled={pendingAiGeneration}
              icon={<FileSpreadsheet className="size-3.5" />}
              onClick={handleExportQuoteCsv}
              label="导出报价单（CSV）"
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              data-slot="planner-export-svg"
              isDisabled={pendingAiGeneration}
              icon={<Download className="size-3.5" />}
              onClick={handleExportPlanSvg}
              label="导出 2D 点位图（SVG）"
            />
            <Button
              type="button"
              variant="ghost"
              size="sm"
              icon={<Printer className="size-3.5" />}
              onClick={() => window.print()}
              label="打印"
            />
          </div>
        </Card>

        {activeProjectId ? (
          <ExpertReviewEntry
            projectId={activeProjectId}
            projectName={projectName}
            variant="banner"
          />
        ) : (
          <Card
            padding={0}
            data-slot="planner-expert-review-banner"
            className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border-0 bg-card px-5 py-4 shadow-2xs ring-1 ring-border/80 sm:px-6"
          >
            <div className="flex min-w-0 items-start gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <MessageCircle className="size-4" />
              </span>
              <div className="min-w-0 space-y-0.5">
                <p className="text-xs font-medium text-foreground sm:text-[13px]">
                  方案已生成，但每套房的梁位、吊顶高度与生活动线各有不同，
                  <span className="font-semibold text-primary">
                    建议花 ¥20 请专属顾问 1 对 1 帮你把关审核并微调最终方案与报价
                  </span>
                </p>
                <p className="text-[11px] text-muted-foreground">
                  加老板微信（智能玩家-L宇）或微信扫码打开小程序，直接发送方案截图或链接即可预约把关。
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setGuestExpertOpen(true)}
              icon={<MessageCircle className="size-3.5" />}
              label="预约 ¥20 顾问把关"
            />
          </Card>
        )}
      </section>

      {/* Step 5 · 清晰问询「是否根据此方案帮你匹配安装调试服务商？」 */}
      <section id="planner-step-5" data-slot="planner-step-5">
        <Card
          padding={0}
          className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border-0 bg-card p-5 shadow-2xs ring-1 ring-border/80 sm:px-6"
        >
          <div className="flex min-w-0 items-start gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-subtle text-foreground ring-1 ring-border/75">
              <Wrench className="size-4" />
            </span>
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-foreground">
                Step 5 · 需要按此方案帮你匹配靠谱安装调试服务商吗？
              </h2>
              <p className="text-xs text-muted-foreground">
                {pendingAiGeneration
                  ? `你已上传本地户型图，请先完成「${generateBtnLabel}」落库后再匹配服务商，避免将旧项目或 118㎡ 示例面积挂错到新需求。`
                  : `当前为 ${SAMPLE_PLAN_SIZE.areaSqm}m² 示例户型预览（${points.length} 个点位）。匹配服务商时会跳转至你的真实项目（面积以项目真实记录为准），支持设备自购或全托管代买，联系方式仅平台撮合可见。`}
              </p>
            </div>
          </div>
          <div className="flex w-full shrink-0 flex-wrap items-center gap-2 sm:w-auto">
            <Button
              as={Link}
              href="/install-hall"
              variant="ghost"
              size="sm"
              className="w-full justify-center sm:w-auto"
              label="先逛接单大厅"
            />
            {pendingAiGeneration ? (
              <Button
                type="button"
                variant="primary"
                size="sm"
                className="w-full justify-center sm:w-auto"
                data-slot="planner-match-partner-btn"
                icon={<Sparkles className="size-3.5" />}
                onClick={() =>
                  document.getElementById('planner-step-2')?.scrollIntoView({ behavior: 'smooth' })
                }
                label="先生成我家点位图"
              />
            ) : (
              <Button
                as={Link}
                href={installOrderHref}
                variant="primary"
                size="sm"
                className="w-full justify-center sm:w-auto"
                data-slot="planner-match-partner-btn"
                endContent={<ArrowRight className="size-3.5" />}
                label="按此方案匹配安装调试服务商"
              />
            )}
          </div>
        </Card>
      </section>

      {swapLine ? (
        <SwapProductDialog
          swapLine={swapLine}
          candidates={swapCandidates}
          onClose={() => setSwapLine(null)}
          onSelect={(cand) => {
            setSelectedOverrides((prev) => ({
              ...prev,
              [swapLine.deviceType]: cand.id,
            }))
            setSwapLine(null)
            showToast({ body: `已切换为「${cand.name}」，总价已实时更新` })
          }}
        />
      ) : null}

      <GuestExpertReviewDialog open={guestExpertOpen} onOpenChange={setGuestExpertOpen} />
    </div>
  )
}
