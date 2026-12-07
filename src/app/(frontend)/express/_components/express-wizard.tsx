'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Image from 'next/image'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Box,
  Building2,
  Check,
  CheckCircle2,
  Coins,
  FileImage,
  Home,
  Loader2,
  Sparkles,
  Upload,
} from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { Switch } from '@astryxdesign/core/Switch'
import {
  computeExpressCreditEstimate,
  EXPRESS_SUBSYSTEM_OPTIONS,
  getDefaultSubsystems,
  resolveExpressPlanConfig,
  type ExpressPreset,
  type ExpressRole,
  type ExpressSubsystem,
} from '@/lib/express-plan'
import { PROJECT_PLATFORMS } from '@/lib/projects'
import { cn } from '@/lib/utils'

import {
  DEFAULT_OWNER_ANSWERS,
  ExpressOwnerGuide,
  type ExpressOwnerAnswers,
} from './express-owner-guide'

export type RecentExpressSummary = {
  projectId: string
  projectName: string
  role: ExpressRole
  status: string
  updatedAt: string
}

const ACCEPTED_MIME = new Set(['image/png', 'image/jpeg', 'image/webp'])
const MAX_BYTES = 10 * 1024 * 1024

export function ExpressWizard({
  userEmail,
  initialBalance,
  standardizeCost,
  twin3dCost,
  recentRuns,
}: {
  userEmail: string
  initialBalance: number
  standardizeCost: number
  twin3dCost: number
  recentRuns: RecentExpressSummary[]
}) {
  const router = useRouter()
  const fileInputRef = useRef<HTMLInputElement>(null)

  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [role, setRole] = useState<ExpressRole>('owner')
  const [ownerAnswers, setOwnerAnswers] = useState<ExpressOwnerAnswers>(DEFAULT_OWNER_ANSWERS)
  const [projectName, setProjectName] = useState('')
  const [integratorPlatform, setIntegratorPlatform] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [dragActive, setDragActive] = useState(false)
  const [fileError, setFileError] = useState<string | null>(null)

  const [preset, setPreset] = useState<ExpressPreset>('full')
  const [subsystems, setSubsystems] = useState<ExpressSubsystem[]>(() =>
    getDefaultSubsystems('full'),
  )
  const [include3d, setInclude3d] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [balance, setBalance] = useState(initialBalance)

  useEffect(() => {
    if (!file) {
      setPreviewUrl(null)
      return
    }
    const url = URL.createObjectURL(file)
    setPreviewUrl(url)
    return () => {
      URL.revokeObjectURL(url)
    }
  }, [file])

  const estimate = useMemo(
    () =>
      computeExpressCreditEstimate({
        include3d,
        standardizeCost,
        twin3dGenerateCost: twin3dCost,
      }),
    [include3d, standardizeCost, twin3dCost],
  )

  const handleSelectRole = (nextRole: ExpressRole) => {
    setRole(nextRole)
    setSubmitError(null)
  }

  const handleOwnerGuideChange = (next: ExpressOwnerAnswers) => {
    setOwnerAnswers(next)
    if (next.level.tier !== preset) {
      const nextPreset: ExpressPreset = next.level.tier === 'light' ? 'light' : 'full'
      setPreset(nextPreset)
      const resolved = resolveExpressPlanConfig({
        role: 'owner',
        preset: nextPreset,
        needAnswers: next,
      })
      setSubsystems(resolved.subsystems)
    }
  }

  const handleSelectFile = (candidate: File | null | undefined) => {
    if (!candidate) return
    setFileError(null)
    setSubmitError(null)
    if (candidate.type && !ACCEPTED_MIME.has(candidate.type.toLowerCase())) {
      setFileError('目前支持 PNG / JPG / WebP 格式户型图片，请重新选择图片')
      return
    }
    if (candidate.size > MAX_BYTES) {
      setFileError('图片文件超过 10MB 限制，请压缩或裁剪后再上传')
      return
    }
    setFile(candidate)
  }

  const handlePresetSwitch = (nextPreset: ExpressPreset) => {
    setPreset(nextPreset)
    setSubsystems(getDefaultSubsystems(nextPreset))
    if (role === 'owner') {
      setOwnerAnswers((prev) => ({ ...prev, level: { tier: nextPreset } }))
    }
  }

  const toggleSubsystem = (key: ExpressSubsystem) => {
    setSubmitError(null)
    setSubsystems((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key],
    )
  }

  const handleProceedStep2 = () => {
    if (!file) {
      setFileError('请先上传一张清晰的户型图片，再进入下一步')
      return
    }
    setStep(3)
  }

  const handleSubmit = async (overrideInclude3d?: boolean) => {
    const finalInclude3d = overrideInclude3d ?? include3d
    if (overrideInclude3d !== undefined) {
      setInclude3d(overrideInclude3d)
    }
    if (!file) {
      setFileError('请先上传户型图片')
      setStep(2)
      return
    }
    if (!subsystems.length) {
      setSubmitError('请至少勾选 1 个智能化子系统后再生成方案')
      return
    }

    const needed = computeExpressCreditEstimate({
      include3d: finalInclude3d,
      standardizeCost,
      twin3dGenerateCost: twin3dCost,
    }).totalCost

    if (balance < needed) {
      setSubmitError(
        `当前账户余额 ${balance} 积分，本次需要 ${needed} 积分（差 ${needed - balance} 积分），请先充值或调整 3D 选项`,
      )
      return
    }

    setSubmitting(true)
    setSubmitError(null)

    try {
      const formData = new FormData()
      formData.set('file', file)
      formData.set('role', role)
      formData.set('preset', preset)
      formData.set('subsystems', JSON.stringify(subsystems))
      formData.set('include3d', finalInclude3d ? 'true' : 'false')
      if (projectName.trim()) {
        formData.set('projectName', projectName.trim())
      }
      if (role === 'owner') {
        formData.set('needAnswers', JSON.stringify(ownerAnswers))
      } else if (integratorPlatform) {
        formData.set('platform', integratorPlatform)
      }

      const res = await fetch('/api/express/runs', {
        method: 'POST',
        body: formData,
      })

      const json = (await res.json().catch(() => null)) as {
        ok?: boolean
        error?: string
        currentBalance?: number
        snapshot?: { projectId?: string }
      } | null

      if (typeof json?.currentBalance === 'number') {
        setBalance(json.currentBalance)
      }

      if (json?.snapshot?.projectId) {
        router.push(`/express/${json.snapshot.projectId}`)
        return
      }

      if (!res.ok || !json?.ok) {
        setSubmitError(json?.error || '生成极速方案失败，请稍后重试')
        setSubmitting(false)
        return
      }
    } catch {
      setSubmitError('网络异常或请求超时，请稍后在顶部历史记录中查看或重试')
      setSubmitting(false)
    }
  }

  const insufficientCredits = balance < estimate.totalCost

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-12 lg:px-8">
      {/* 顶部账户状态与快速恢复栏 */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center gap-2.5 text-xs text-muted-foreground">
          <Badge variant="info" label="网页极速出方案 · 免下载" />
          <span className="truncate font-medium text-foreground">{userEmail}</span>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span
            data-slot="express-balance"
            className="inline-flex items-center gap-1.5 rounded-full bg-muted px-3 py-1 font-medium text-foreground tabular-nums"
          >
            <Coins className="size-3.5 text-primary" />
            可用积分：{balance}
          </span>
          <Link
            href="/download"
            className="text-muted-foreground transition-colors hover:text-foreground"
          >
            下载专业版桌面端
          </Link>
        </div>
      </div>

      {recentRuns.length > 0 && !submitting ? (
        <div className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-border/70 bg-muted/25 px-4 py-2.5 text-xs">
          <span className="font-medium text-muted-foreground">最近方案：</span>
          {recentRuns.slice(0, 3).map((item) => (
            <Link
              key={item.projectId}
              href={`/express/${item.projectId}`}
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background px-2.5 py-1 text-foreground transition-colors hover:border-primary/50"
            >
              <span>{item.role === 'owner' ? '业主' : '集成商'}</span>
              <span className="max-w-36 truncate font-medium">{item.projectName}</span>
            </Link>
          ))}
        </div>
      ) : null}

      {/* 三步向导标题与步骤条 */}
      <div className="mt-8 space-y-6">
        <div className="space-y-2 text-center">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            3 步自动生成智能家居点位图与报价
          </h1>
          <p className="mx-auto max-w-2xl text-sm text-muted-foreground">
            无需安装桌面客户端，上传一张户型图即可自动完成规范底图复刻、AI
            智能布点与对应身份的报价单。
          </p>
        </div>

        <nav aria-label="极速方案向导步骤" className="grid grid-cols-3 gap-2 sm:gap-4">
          {[
            { num: 1 as const, label: '选择身份', shortLabel: '身份' },
            {
              num: 2 as const,
              label: role === 'owner' ? '传图与需求引导' : '上传户型图',
              shortLabel: role === 'owner' ? '传图引导' : '传户型图',
            },
            { num: 3 as const, label: '选参数与计费', shortLabel: '参数计费' },
          ].map((item) => {
            const active = step === item.num
            const completed = step > item.num
            const clickable =
              item.num < step || (item.num === 2 && step >= 1) || (item.num === 3 && Boolean(file))
            return (
              <button
                key={item.num}
                type="button"
                disabled={!clickable || submitting}
                onClick={() => clickable && setStep(item.num)}
                className={cn(
                  'flex items-center gap-1.5 rounded-xl border px-2.5 py-2.5 text-left text-xs transition-colors sm:gap-2 sm:px-4 sm:py-3 sm:text-sm',
                  active
                    ? 'border-primary bg-primary/10 font-semibold text-foreground ring-1 ring-primary/30'
                    : completed
                      ? 'border-border bg-card text-foreground hover:border-primary/40'
                      : 'border-border/70 bg-muted/30 text-muted-foreground',
                )}
              >
                <span
                  className={cn(
                    'flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums',
                    active
                      ? 'bg-primary text-primary-foreground'
                      : completed
                        ? 'bg-success/15 text-success'
                        : 'bg-muted text-muted-foreground',
                  )}
                >
                  {completed ? <Check className="size-3.5" /> : item.num}
                </span>
                <span className="truncate sm:hidden">{item.shortLabel}</span>
                <span className="hidden truncate sm:inline">{item.label}</span>
              </button>
            )
          })}
        </nav>
      </div>

      {/* 生成中进度态遮罩卡 */}
      {submitting ? (
        <div
          data-slot="express-submitting-progress"
          className="mt-8 rounded-2xl border border-border bg-card p-6 sm:p-10"
        >
          <div className="mx-auto max-w-xl space-y-6 text-center">
            <div className="mx-auto flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              <Loader2 className="size-6 animate-spin" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-xl font-semibold">正在全自动生成您的智能家居方案…</h2>
              <p className="text-sm text-muted-foreground">
                正在依次执行规范底图复刻 → AI 点位生成与定制报价
                {include3d ? ' → 3D 实景空间构建' : ''}，请勿关闭页面（通常需要 20–90 秒）。
              </p>
            </div>
            <div className="space-y-2.5 text-left">
              {[
                {
                  label: 'Step 1 · 底图规范复刻',
                  note: `清除杂乱批注与水印，构建纯净平面底图（${standardizeCost} 积分）`,
                },
                {
                  label: 'Step 2 · AI 布点与报价单生成',
                  note:
                    role === 'owner'
                      ? '生成全屋设备点位与业主公开参考报价单（0 积分）'
                      : '生成全屋设备点位与集成商待定价清单（0 积分）',
                },
                {
                  label: 'Step 3 · 3D 实景空间生成',
                  note: include3d
                    ? `识别墙体门窗生成可漫游 3D 空间（+${twin3dCost} 积分）`
                    : '本次未勾选，完成后可在结果页随时一键补生',
                },
              ].map((s, idx) => (
                <div
                  key={s.label}
                  className="flex items-start gap-3 rounded-xl border border-border/80 bg-muted/30 px-4 py-3"
                >
                  <Loader2
                    className={cn(
                      'mt-0.5 size-4 shrink-0 text-primary',
                      idx === 2 && !include3d ? 'hidden' : 'animate-spin',
                    )}
                  />
                  {idx === 2 && !include3d ? (
                    <span className="mt-1 size-2 shrink-0 rounded-full bg-muted-foreground/40" />
                  ) : null}
                  <div>
                    <p className="text-sm font-medium text-foreground">{s.label}</p>
                    <p className="text-xs text-muted-foreground">{s.note}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {/* Step 1: 选身份 */}
      {!submitting && step === 1 ? (
        <section data-slot="express-step-1" className="mt-8 space-y-6">
          <div className="grid gap-4 md:grid-cols-2">
            <button
              type="button"
              data-slot="express-role-owner"
              aria-pressed={role === 'owner'}
              onClick={() => handleSelectRole('owner')}
              className={cn(
                'flex flex-col justify-between gap-5 rounded-2xl border p-6 text-left transition-all',
                role === 'owner'
                  ? 'border-primary bg-primary/8 ring-2 ring-primary/25'
                  : 'border-border bg-card hover:border-primary/40',
              )}
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="flex size-10 items-center justify-center rounded-xl bg-primary/12 text-primary">
                      <Home className="size-5" />
                    </span>
                    <div>
                      <h2 className="text-lg font-semibold">我是业主</h2>
                      <p className="text-xs text-muted-foreground">
                        自装看方案 · 通俗引导 · 带参考价
                      </p>
                    </div>
                  </div>
                  {role === 'owner' ? <CheckCircle2 className="size-5 text-primary" /> : null}
                </div>
                <ul className="space-y-1.5 text-sm text-muted-foreground">
                  <li className="flex items-center gap-2">
                    <Check className="size-4 shrink-0 text-primary" />
                    <span>小程序同款图文引导（主灯/无主灯、色温效果与拍图提示）</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="size-4 shrink-0 text-primary" />
                    <span>自动推荐品牌生态、智能点位分布图与可选 3D 实景</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="size-4 shrink-0 text-primary" />
                    <span>生成业主参考报价单，支持一键前往京东查看同款设备详情</span>
                  </li>
                </ul>
              </div>
              <div className="text-xs font-medium text-primary">
                适合新房装修、旧房改造自查预算的家庭业主 →
              </div>
            </button>

            <button
              type="button"
              data-slot="express-role-integrator"
              aria-pressed={role === 'integrator'}
              onClick={() => handleSelectRole('integrator')}
              className={cn(
                'flex flex-col justify-between gap-5 rounded-2xl border p-6 text-left transition-all',
                role === 'integrator'
                  ? 'border-primary bg-primary/8 ring-2 ring-primary/25'
                  : 'border-border bg-card hover:border-primary/40',
              )}
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="flex size-10 items-center justify-center rounded-xl bg-foreground/10 text-foreground">
                      <Building2 className="size-5" />
                    </span>
                    <div>
                      <h2 className="text-lg font-semibold">我是集成商 / 设计师</h2>
                      <p className="text-xs text-muted-foreground">
                        跳过科普直传图 · 单价留空待定价
                      </p>
                    </div>
                  </div>
                  {role === 'integrator' ? <CheckCircle2 className="size-5 text-primary" /> : null}
                </div>
                <ul className="space-y-1.5 text-sm text-muted-foreground">
                  <li className="flex items-center gap-2">
                    <Check className="size-4 shrink-0 text-primary" />
                    <span>跳过业主问卷，直接上传户型图极速完成规范底图与布点</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="size-4 shrink-0 text-primary" />
                    <span>产出设备型号、SKU 与数量清单，价格列默认留空「待定价」</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="size-4 shrink-0 text-primary" />
                    <span>项目自动云端同步至 Eevee 专业版桌面端，随时核价改图导合同</span>
                  </li>
                </ul>
              </div>
              <div className="text-xs font-medium text-foreground">
                适合全屋智能设计师、集成商、弱电工程团队 →
              </div>
            </button>
          </div>

          <div className="flex justify-end">
            <Button
              size="lg"
              data-slot="express-step1-next"
              className="rounded-full bg-primary px-7 text-primary-foreground hover:bg-primary/90"
              icon={<ArrowRight />}
              onClick={() => setStep(2)}
              label={role === 'owner' ? '下一步：上传户型图与需求引导' : '下一步：直接上传户型图'}
            />
          </div>
        </section>
      ) : null}

      {/* Step 2: 上传户型图（按身份差异化引导） */}
      {!submitting && step === 2 ? (
        <section data-slot="express-step-2" className="mt-8 space-y-6">
          <div className="rounded-2xl border border-border bg-card p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-4">
              <div>
                <h2 className="text-lg font-semibold">
                  {role === 'owner' ? '上传你家的户型图' : '直传项目户型图'}
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  支持 PNG、JPG、WebP 格式，单张不超过 10MB；系统将自动裁切留白并做规范底图复刻。
                </p>
              </div>
              <Badge
                variant={role === 'owner' ? 'info' : 'neutral'}
                label={role === 'owner' ? '业主模式' : '集成商极速模式'}
              />
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="hidden"
              onChange={(e) => handleSelectFile(e.target.files?.[0])}
            />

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
                'flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed p-6 text-center transition-colors sm:p-8',
                dragActive
                  ? 'border-primary bg-primary/8'
                  : file
                    ? 'border-primary/40 bg-muted/20'
                    : 'border-border bg-muted/15 hover:border-primary/50',
              )}
            >
              {previewUrl && file ? (
                <div className="flex w-full flex-col items-center gap-4 sm:flex-row sm:text-left">
                  <div className="h-36 w-full max-w-52 shrink-0 overflow-hidden rounded-xl border border-border bg-white p-1.5">
                    <Image
                      src={previewUrl}
                      alt="待生成的户型图预览"
                      width={208}
                      height={144}
                      unoptimized
                      className="size-full object-contain"
                    />
                  </div>
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex items-center justify-center gap-1.5 text-sm font-semibold text-foreground sm:justify-start">
                      <FileImage className="size-4 text-primary" />
                      <span className="truncate">{file.name}</span>
                    </div>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      文件大小：{(file.size / 1024).toFixed(0)} KB · 点击此处或拖拽新文件即可更换
                    </p>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-muted text-foreground">
                    <Upload className="size-5" />
                  </div>
                  <p className="text-sm font-medium text-foreground">点击选择或拖拽户型图到此处</p>
                  <p className="text-xs text-muted-foreground">
                    PNG / JPG / WebP · 建议清晰度大于 1000px
                  </p>
                </div>
              )}
            </div>

            {fileError ? (
              <div
                role="alert"
                className="mt-3 flex items-center gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive-strong"
              >
                <AlertCircle className="size-4 shrink-0" />
                {fileError}
              </div>
            ) : null}

            <div className={cn('mt-4 grid gap-3', role === 'integrator' ? 'sm:grid-cols-2' : '')}>
              <label className="space-y-1 text-xs text-muted-foreground">
                <span>方案 / 项目名称（选填）</span>
                <input
                  type="text"
                  maxLength={80}
                  value={projectName}
                  onChange={(e) => setProjectName(e.target.value)}
                  placeholder={
                    role === 'owner'
                      ? '例如：我的新家三居室智能方案'
                      : '例如：万科翡翠公园 128㎡ 精装方案'
                  }
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-primary"
                />
              </label>

              {role === 'integrator' ? (
                <label className="space-y-1 text-xs text-muted-foreground">
                  <span>偏好协议 / 控制平台（选填）</span>
                  <select
                    value={integratorPlatform}
                    onChange={(e) => setIntegratorPlatform(e.target.value)}
                    className="h-10 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-primary"
                  >
                    <option value="">自动匹配在售型号</option>
                    {PROJECT_PLATFORMS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
            </div>
          </div>

          {role === 'owner' ? (
            <ExpressOwnerGuide value={ownerAnswers} onChange={handleOwnerGuideChange} />
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button
              variant="secondary"
              data-slot="express-step2-prev"
              className="rounded-full px-5"
              icon={<ArrowLeft />}
              onClick={() => setStep(1)}
              label="上一步：切换身份"
            />
            <Button
              size="lg"
              data-slot="express-step2-next"
              className="rounded-full bg-primary px-7 text-primary-foreground hover:bg-primary/90"
              icon={<ArrowRight />}
              onClick={handleProceedStep2}
              label="下一步：选智能化子系统"
            />
          </div>
        </section>
      ) : null}

      {/* Step 3: 选参数与选项 A 计费确认 */}
      {!submitting && step === 3 ? (
        <section data-slot="express-step-3" className="mt-8 space-y-6">
          {/* 档位预设与子系统自由勾选 */}
          <div className="rounded-2xl border border-border bg-card p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-4">
              <div>
                <h2 className="text-lg font-semibold">智能档位与 8 大子系统勾选</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  切换「全智能 / 轻智能」会自动联动推荐子系统，同时支持按需求自由增减勾选。
                </p>
              </div>
              <Badge variant="neutral" label={`已选 ${subsystems.length} / 8 项`} />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                data-slot="express-preset-full"
                aria-pressed={preset === 'full'}
                onClick={() => handlePresetSwitch('full')}
                className={cn(
                  'rounded-xl border p-4 text-left transition-colors',
                  preset === 'full'
                    ? 'border-primary bg-primary/8 ring-1 ring-primary/30'
                    : 'border-border bg-background hover:bg-muted/40',
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-base font-semibold">全屋智能（Full）</span>
                  {preset === 'full' ? <CheckCircle2 className="size-4 text-primary" /> : null}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  默认勾选全套 8 大子系统，涵盖照明、开关、WiFi、传感器、门锁、VRF
                  暖通、电动窗帘与网关。
                </p>
              </button>

              <button
                type="button"
                data-slot="express-preset-light"
                aria-pressed={preset === 'light'}
                onClick={() => handlePresetSwitch('light')}
                className={cn(
                  'rounded-xl border p-4 text-left transition-colors',
                  preset === 'light'
                    ? 'border-primary bg-primary/8 ring-1 ring-primary/30'
                    : 'border-border bg-background hover:bg-muted/40',
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-base font-semibold">轻智能（Light）</span>
                  {preset === 'light' ? <CheckCircle2 className="size-4 text-primary" /> : null}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  默认勾选核心 6 项（WiFi / 开关 / 灯光 / 传感器 / 门锁 /
                  网关），性价比高、改造轻量。
                </p>
              </button>
            </div>

            <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {EXPRESS_SUBSYSTEM_OPTIONS.map((opt) => {
                const checked = subsystems.includes(opt.key)
                return (
                  <button
                    key={opt.key}
                    type="button"
                    data-slot={`express-subsystem-${opt.key}`}
                    aria-pressed={checked}
                    onClick={() => toggleSubsystem(opt.key)}
                    className={cn(
                      'flex flex-col justify-between gap-2 rounded-xl border p-3.5 text-left transition-colors',
                      checked
                        ? 'border-primary bg-primary/8 ring-1 ring-primary/25'
                        : 'border-border bg-background hover:bg-muted/40',
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-medium text-foreground">{opt.label}</span>
                      <span
                        className={cn(
                          'flex size-5 items-center justify-center rounded-md border text-xs',
                          checked
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-border bg-muted/50',
                        )}
                      >
                        {checked ? <Check className="size-3.5" /> : null}
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed text-muted-foreground">
                      {opt.description}
                    </p>
                  </button>
                )
              })}
            </div>
          </div>

          {/* 选项 A 计费确认卡 + 可选 3D 开关 */}
          <div
            data-slot="express-billing-card"
            className="rounded-2xl border border-border bg-card p-5 sm:p-6"
          >
            <div className="flex flex-col gap-4 border-b border-border/70 pb-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <span className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Box className="size-5" />
                </span>
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-semibold">同时生成 3D 实景空间</span>
                    <Badge variant="info" label={`+${twin3dCost} 积分`} />
                  </div>
                  <p className="text-xs text-muted-foreground">
                    开启后将在完成 2D 点位图与报价后自动构建可漫游 3D 空间；现在不选，生成 2D
                    结果后也随时可点击补生。
                  </p>
                </div>
              </div>
              <div className="shrink-0">
                <Switch
                  id="express-include3d-switch"
                  label="同时生成 3D 实景空间"
                  isLabelHidden
                  value={include3d}
                  onChange={(checked) => {
                    setInclude3d(checked)
                    setSubmitError(null)
                  }}
                />
              </div>
            </div>

            <div className="mt-5 grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
              <div className="space-y-2 text-sm">
                <div className="flex items-center justify-between text-muted-foreground sm:justify-start sm:gap-4">
                  <span>
                    2D 规范底图复刻 + AI 智能布点 +{' '}
                    {role === 'owner' ? '业主参考报价单' : '集成商待定价清单'}
                  </span>
                  <span className="font-medium text-foreground tabular-nums">
                    {standardizeCost} 积分
                  </span>
                </div>
                <div className="flex items-center justify-between text-muted-foreground sm:justify-start sm:gap-4">
                  <span>3D 实景交互空间（{include3d ? '已开启' : '未开启，可事后补生'}）</span>
                  <span className="font-medium text-foreground tabular-nums">
                    {include3d ? `+${twin3dCost} 积分` : '0 积分'}
                  </span>
                </div>
                <div className="flex items-baseline gap-3 pt-1">
                  <span className="text-sm font-medium text-foreground">本次预计消耗：</span>
                  <span
                    data-slot="express-total-cost"
                    className="text-2xl font-semibold text-primary tabular-nums"
                  >
                    {estimate.totalCost} 积分
                  </span>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    （当前可用余额 {balance} 积分）
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Button
                  variant="secondary"
                  data-slot="express-step3-prev"
                  className="rounded-full px-5"
                  icon={<ArrowLeft />}
                  onClick={() => setStep(2)}
                  label="上一步"
                />
                <Button
                  size="lg"
                  data-slot="express-submit-button"
                  className="rounded-full bg-primary px-7 text-primary-foreground hover:bg-primary/90"
                  isDisabled={submitting || !subsystems.length || insufficientCredits}
                  icon={<Sparkles />}
                  onClick={() => void handleSubmit()}
                  label={`确认消耗 ${estimate.totalCost} 积分并生成方案`}
                />
              </div>
            </div>

            {insufficientCredits ? (
              <div
                role="alert"
                className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/40 bg-warning/10 p-3.5 text-xs"
              >
                <div className="flex items-center gap-2 text-foreground">
                  <AlertCircle className="size-4 shrink-0 text-warning" />
                  <span>
                    当前可用余额 <strong>{balance}</strong> 积分，生成当前配置需{' '}
                    <strong>{estimate.totalCost}</strong> 积分（还差{' '}
                    <strong>{estimate.totalCost - balance}</strong> 积分，不会扣费）。
                  </span>
                </div>
                {include3d && balance >= standardizeCost ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => void handleSubmit(false)}
                    label={`改用仅 2D 方案与报价（仅 ${standardizeCost} 积分）`}
                  />
                ) : null}
              </div>
            ) : null}

            {submitError ? (
              <div
                role="alert"
                className="mt-4 flex items-center gap-2 rounded-xl bg-destructive/10 px-4 py-3 text-sm text-destructive-strong"
              >
                <AlertCircle className="size-4 shrink-0" />
                <span>{submitError}</span>
              </div>
            ) : null}
          </div>
        </section>
      ) : null}
    </div>
  )
}
