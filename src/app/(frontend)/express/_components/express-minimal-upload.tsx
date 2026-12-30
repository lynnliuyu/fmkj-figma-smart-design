'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowRight, Check, Loader2, Sparkles, Upload, X } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { Card } from '@astryxdesign/core/Card'
import { Dialog } from '@astryxdesign/core/Dialog'
import { IconButton } from '@astryxdesign/core/IconButton'
import { useToast } from '@astryxdesign/core/Toast'
import {
  buildModularPlanPoints,
  computeModularQuote,
  DEFAULT_PLANNER_MODULES,
  PLANNER_MODULE_COLORS,
  PLANNER_MODULE_KEYS,
  PLANNER_MODULE_LABELS,
  SAMPLE_FLOORPLAN_ROOMS,
  SAMPLE_PLAN_SIZE,
  type PlannerCatalogItem,
  type PlannerModuleKey,
} from '@/lib/owner-planner'
import { cn } from '@/lib/utils'

import { loadExpressSampleCatalogAction } from '../actions'

const OwnerPlannerCanvas = dynamic(
  () => import('./owner-planner-canvas').then((m) => m.OwnerPlannerCanvas),
  {
    ssr: false,
    loading: () => (
      <div className="flex min-h-72 items-center justify-center rounded-2xl bg-muted/30 text-xs text-muted-foreground xl:col-span-6">
        正在加载 118㎡ 示范画布…
      </div>
    ),
  },
)

const ACCEPTED_MIME = new Set(['image/png', 'image/jpeg', 'image/webp'])
const MAX_BYTES = 10 * 1024 * 1024
const ALL_SUBSYSTEMS = ['wifi', 'switch', 'lighting', 'sensor', 'lock', 'curtain', 'gateway']

function formatYuan(n: number): string {
  return `¥${Math.round(n).toLocaleString('zh-CN')}`
}

function formatExpressUploadError(status: number, serverError?: string): string {
  const trimmed = serverError?.trim()
  if (trimmed) return trimmed
  if (status === 401) return '登录已过期，请重新登录后再上传'
  if (status === 402) return '积分余额不足，请充值或兑换后再试'
  if (status === 413) return '图片体积超过限制，请压缩至 10MB 以内后重试'
  if (status === 408 || status === 504) return '上传或识别超时，请稍后重试'
  if (status === 502 || status === 503) return `识图服务暂时繁忙（HTTP ${status}），请稍后重试`
  return `生成失败（HTTP ${status}），请稍后重试`
}

/**
 * Issue #799 极简两页 · 页 1（`/express`）：
 * - 大留白、Apple 呼吸感，整页唯一焦点：「上传你的户型图」；
 * - 上传点击「开始生成全屋智能点位」→ 一次性生成全部常见类别并落库 → 自动直跳 `/projects/[id]`；
 * - 右下/底部仅保留克制「先体验 118㎡ 示范户型」按需弹窗预览（默认加载绝不塞满一页）。
 */
export function ExpressMinimalUpload({
  isLoggedIn,
  standardizeCost,
  twin3dCost,
  catalog: initialCatalog,
}: {
  isLoggedIn: boolean
  standardizeCost: number
  twin3dCost: number
  catalog?: PlannerCatalogItem[]
}) {
  const router = useRouter()
  const showToast = useToast()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [uploadedFile, setUploadedFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [projectName, setProjectName] = useState('')
  const [dragActive, setDragActive] = useState(false)
  const [fileError, setFileError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  // 按需打开的「118㎡ 示范户型」轻量预览弹窗（默认关闭，不污染主上传页）
  const [sampleOpen, setSampleOpen] = useState(false)
  const [sampleCatalog, setSampleCatalog] = useState<PlannerCatalogItem[]>(initialCatalog ?? [])
  const [sampleCatalogLoaded, setSampleCatalogLoaded] = useState(initialCatalog !== undefined)
  const [sampleCatalogLoading, setSampleCatalogLoading] = useState(false)
  const [sampleEnabled, setSampleEnabled] = useState<PlannerModuleKey[]>([...PLANNER_MODULE_KEYS])
  const [sampleSelectedPt, setSampleSelectedPt] = useState<
    ReturnType<typeof buildModularPlanPoints>[number] | null
  >(null)

  useEffect(() => {
    if (!sampleOpen || sampleCatalogLoaded) return
    let active = true
    setSampleCatalogLoading(true)
    void loadExpressSampleCatalogAction()
      .then((items) => {
        if (!active) return
        setSampleCatalog(Array.isArray(items) ? items : [])
        setSampleCatalogLoaded(true)
      })
      .catch(() => {
        if (!active) return
        setSampleCatalog([])
        setSampleCatalogLoaded(true)
      })
      .finally(() => {
        if (active) setSampleCatalogLoading(false)
      })
    return () => {
      active = false
    }
  }, [sampleOpen, sampleCatalogLoaded])

  useEffect(() => {
    if (!uploadedFile) {
      setPreviewUrl(null)
      return
    }
    const url = URL.createObjectURL(uploadedFile)
    setPreviewUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [uploadedFile])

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
    if (candidate.name && !projectName.trim()) {
      const base = candidate.name.replace(/\.[^.]+$/, '').slice(0, 28)
      if (base) setProjectName(base)
    }
  }

  async function handleStartGenerate() {
    if (!isLoggedIn) {
      router.push('/login?from=/express')
      return
    }
    if (!uploadedFile) {
      fileInputRef.current?.click()
      return
    }
    setSubmitting(true)
    setSubmitError(null)
    try {
      const fd = new FormData()
      fd.set('role', 'owner')
      fd.set('projectName', projectName.trim() || '我的全屋智能方案')
      fd.set('preset', 'full')
      fd.set('subsystems', JSON.stringify(ALL_SUBSYSTEMS))
      fd.set('include3d', 'false')
      fd.set('file', uploadedFile)

      const res = await fetch('/api/express/runs', { method: 'POST', body: fd })
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean
        error?: string
        snapshot?: { projectId?: string }
      } | null
      if (!res.ok || !json?.ok || !json.snapshot?.projectId) {
        setSubmitError(formatExpressUploadError(res.status, json?.error))
        return
      }
      showToast({ body: '已生成全屋智能点位，正在进入项目详情页…' })
      router.push(`/projects/${encodeURIComponent(json.snapshot.projectId)}`)
    } catch {
      setSubmitError('网络异常或请求超时，请检查网络后稍后重试')
    } finally {
      setSubmitting(false)
    }
  }

  const sampleAllPoints = useMemo(
    () =>
      buildModularPlanPoints(
        SAMPLE_FLOORPLAN_ROOMS,
        DEFAULT_PLANNER_MODULES,
        SAMPLE_PLAN_SIZE.width,
        SAMPLE_PLAN_SIZE.height,
      ),
    [],
  )
  const sampleVisiblePoints = useMemo(() => {
    const enabled = new Set(sampleEnabled)
    return sampleAllPoints.filter((p) => enabled.has(p.moduleKey))
  }, [sampleAllPoints, sampleEnabled])
  const sampleQuote = useMemo(
    () =>
      computeModularQuote(
        sampleVisiblePoints,
        sampleCatalog,
        {},
        {
          ...DEFAULT_PLANNER_MODULES,
          enabledCategories: sampleEnabled,
        },
      ),
    [sampleVisiblePoints, sampleCatalog, sampleEnabled],
  )
  const samplePresentModules = useMemo(
    () => PLANNER_MODULE_KEYS.filter((k) => sampleAllPoints.some((p) => p.moduleKey === k)),
    [sampleAllPoints],
  )

  const toggleSampleCat = (key: PlannerModuleKey) => {
    setSampleEnabled((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    )
  }

  return (
    <div className="mx-auto flex min-h-[calc(100svh-14rem)] max-w-2xl flex-col items-center justify-center px-4 py-14 sm:px-6 sm:py-24">
      <div className="w-full space-y-8 text-center">
        {/* 极简标题 */}
        <div className="space-y-3">
          <h1 className="text-3xl font-semibold tracking-tight text-balance text-foreground sm:text-4xl">
            上传你的户型图
          </h1>
          <p className="mx-auto max-w-md text-sm leading-relaxed text-balance text-muted-foreground sm:text-base">
            先一次性生成全屋智能点位，再到项目详情页自由勾选类别、实时联动报价。
          </p>
        </div>

        {/* 唯一焦点：上传卡片 */}
        <Card
          padding={0}
          data-slot="express-minimal-upload-card"
          className="mx-auto w-full max-w-lg space-y-5 rounded-3xl border-0 bg-card p-6 text-left shadow-sm ring-1 ring-border/80 sm:p-8"
        >
          <div
            data-slot="express-dropzone"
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
              'relative flex min-h-56 cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed px-6 py-8 text-center transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
              dragActive
                ? 'border-primary bg-primary/6'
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
              <div className="relative h-44 w-full overflow-hidden rounded-xl bg-white ring-1 ring-border/60">
                <Image
                  src={previewUrl}
                  alt="已上传户型图预览"
                  fill
                  unoptimized
                  className="object-contain"
                />
                <button
                  type="button"
                  aria-label="移除已选图片"
                  onClick={(e) => {
                    e.stopPropagation()
                    setUploadedFile(null)
                    setFileError(null)
                    setSubmitError(null)
                  }}
                  className="absolute top-2 right-2 inline-flex size-7 items-center justify-center rounded-full bg-background/90 text-muted-foreground shadow-xs ring-1 ring-border/70 hover:text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              </div>
            ) : (
              <>
                <span className="flex size-12 items-center justify-center rounded-2xl bg-background text-muted-foreground shadow-2xs ring-1 ring-border/70">
                  <Upload className="size-5" />
                </span>
                <p className="mt-4 text-sm font-medium text-foreground">
                  点击、拖拽或手机拍照上传户型图
                </p>
                <p className="mt-1.5 text-xs text-muted-foreground">
                  支持 PNG / JPG / WebP，最大 10MB
                </p>
              </>
            )}
          </div>

          {uploadedFile ? (
            <div className="space-y-1.5">
              <label
                htmlFor="express-project-name"
                className="block text-xs font-medium text-muted-foreground"
              >
                方案名称（选填）
              </label>
              <input
                id="express-project-name"
                type="text"
                value={projectName}
                onChange={(e) => setProjectName(e.target.value)}
                placeholder="例如：观云府 118㎡ 三居"
                className="h-10 w-full rounded-xl bg-muted/30 px-3.5 text-sm text-foreground ring-1 ring-border/80 outline-none placeholder:text-muted-foreground/70 focus:ring-2 focus:ring-primary/50"
              />
            </div>
          ) : null}

          {fileError ? (
            <p className="text-center text-xs text-destructive" role="alert">
              {fileError}
            </p>
          ) : null}
          {submitError ? (
            <p className="text-center text-xs text-destructive" role="alert">
              {submitError}
            </p>
          ) : null}

          <div className="space-y-2.5">
            <Button
              type="button"
              variant="primary"
              size="lg"
              data-slot="express-start-generate-btn"
              isDisabled={submitting}
              onClick={() => void handleStartGenerate()}
              className="w-full justify-center"
              icon={
                submitting ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Sparkles className="size-4" />
                )
              }
              endContent={!submitting ? <ArrowRight className="size-4" /> : undefined}
              label={
                submitting
                  ? '正在生成全屋智能点位…'
                  : !isLoggedIn
                    ? '登录后上传并生成点位'
                    : '开始生成全屋智能点位'
              }
            />
            <p className="text-center text-[11px] text-muted-foreground">
              2D 点位与调方案永久免费 · 首单上传规范识图 0 积分体验（第 2 次起{' '}
              {standardizeCost > 0 ? `${standardizeCost} 积分` : '2 积分'}）
            </p>
          </div>
        </Card>

        {/* 底部极克制次级入口 */}
        <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-muted-foreground">
          {!isLoggedIn ? (
            <Link
              href="/login?from=/express"
              data-slot="express-minimal-login-link"
              className="inline-flex items-center gap-1 transition-colors hover:text-foreground"
            >
              <span>微信扫码 / 账号登录</span>
              <ArrowRight className="size-3" />
            </Link>
          ) : (
            <Link
              href="/projects"
              className="inline-flex items-center gap-1 transition-colors hover:text-foreground"
            >
              <span>查看我的项目</span>
              <ArrowRight className="size-3" />
            </Link>
          )}
          <button
            type="button"
            data-slot="express-try-sample-btn"
            onClick={() => setSampleOpen(true)}
            className="cursor-pointer underline-offset-4 transition-colors hover:text-foreground hover:underline"
          >
            先体验 118㎡ 示范户型
          </button>
        </div>
      </div>

      {/* 按需打开的 118㎡ 示范户型交互预览弹窗（默认不占用上传页视觉） */}
      {sampleOpen ? (
        <Dialog
          isOpen
          onOpenChange={setSampleOpen}
          aria-label="118㎡ 示范户型体验"
          width="min(96vw, 1080px)"
          padding={0}
        >
          <div data-slot="express-sample-dialog" className="bg-card text-card-foreground">
            <div className="flex items-center justify-between gap-3 border-b border-border/70 px-5 py-3.5">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-foreground">
                  118㎡ 示范户型预览（勾选体验实时联动报价）
                </h2>
                <p className="text-[11px] text-muted-foreground">
                  仅作交互体验，上传你家户型图后将在项目详情页生成真实点位与报价单
                </p>
              </div>
              <IconButton
                size="sm"
                label="关闭示范预览"
                icon={<X />}
                onClick={() => setSampleOpen(false)}
              />
            </div>

            <div className="max-h-[80svh] space-y-4 overflow-y-auto p-5">
              {/* 极简类别勾选胶囊 */}
              <div className="flex flex-wrap items-center gap-2">
                {samplePresentModules.map((k) => {
                  const checked = sampleEnabled.includes(k)
                  const count = sampleAllPoints.filter((p) => p.moduleKey === k).length
                  return (
                    <button
                      key={k}
                      type="button"
                      aria-pressed={checked}
                      onClick={() => toggleSampleCat(k)}
                      className={cn(
                        'inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors',
                        checked
                          ? 'bg-foreground text-background'
                          : 'bg-muted/40 text-muted-foreground ring-1 ring-border/70 hover:text-foreground',
                      )}
                    >
                      <span
                        className="flex size-3.5 items-center justify-center rounded-sm"
                        style={{
                          backgroundColor: checked ? PLANNER_MODULE_COLORS[k] : 'transparent',
                          border: checked ? 'none' : '1px solid currentColor',
                        }}
                      >
                        {checked ? <Check className="size-2.5 text-white" strokeWidth={3} /> : null}
                      </span>
                      <span>{PLANNER_MODULE_LABELS[k]}</span>
                      <span className="tabular-nums opacity-70">{count}</span>
                    </button>
                  )
                })}
                <span className="ml-auto text-sm font-semibold text-foreground tabular-nums">
                  {sampleCatalogLoading
                    ? '加载在售报价…'
                    : sampleQuote.totalPriceYuan > 0
                      ? formatYuan(sampleQuote.totalPriceYuan)
                      : '待选型'}
                  <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                    （{sampleVisiblePoints.length} 个点位）
                  </span>
                </span>
              </div>

              <div className="grid gap-4 xl:grid-cols-12">
                <OwnerPlannerCanvas
                  lightingLabel="无主灯方案"
                  points={sampleVisiblePoints}
                  visiblePoints={sampleVisiblePoints}
                  presentModules={[]}
                  countsByModule={sampleQuote.countsByModule}
                  activeLayer="all"
                  onSelectLayer={() => {}}
                  selectedPoint={sampleSelectedPt}
                  onSelectPoint={setSampleSelectedPt}
                  previewUrl={null}
                  twin3dCost={twin3dCost}
                />
                <div className="space-y-2 xl:col-span-6">
                  <div className="max-h-96 divide-y divide-border/60 overflow-y-auto rounded-2xl bg-background ring-1 ring-border/75">
                    {sampleQuote.lines.length === 0 ? (
                      <p className="p-6 text-center text-xs text-muted-foreground">
                        已取消勾选全部类别，勾选上方任意类别即可恢复点位与报价。
                      </p>
                    ) : (
                      sampleQuote.lines.map((line) => (
                        <div
                          key={line.lineKey}
                          className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-foreground">
                              {line.productName}
                            </p>
                            <p className="truncate text-[11px] text-muted-foreground">
                              {line.deviceLabel} · {line.quantity} {line.unit}
                            </p>
                          </div>
                          <span className="shrink-0 font-mono font-medium text-foreground tabular-nums">
                            {line.subtotalYuan !== null ? formatYuan(line.subtotalYuan) : '待选型'}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </Dialog>
      ) : null}
    </div>
  )
}
