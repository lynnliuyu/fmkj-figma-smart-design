'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  Blinds,
  CheckCircle2,
  Lightbulb,
  Power,
  RefreshCw,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Thermometer,
  WifiOff,
} from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { openDesktopSettings, type HaStatus } from '@/lib/desktop-ha'
import { cn } from '@/lib/utils'

import { formatClock, type ClimateSummary } from './smart-home-helpers'

const ONBOARDING_STEPS = [
  {
    index: '01',
    title: '打开客户端设置',
    detail: '在 Eevee 桌面客户端中进入本机智能家居配置面板。',
  },
  {
    index: '02',
    title: '填入局域网地址与长效令牌',
    detail: '输入 Home Assistant 内网地址（如 :8123）及长期访问令牌。',
  },
  {
    index: '03',
    title: '自动同步全屋实时设备',
    detail: '直连局域网实例，实时呈现实景照明、空调新风、窗帘与环境读数。',
  },
] as const

/** 右栏克制抽象示意卡：严格标明「示意 · 接入后自动呈现真实设备」，不伪造真实房间或状态。 */
function SchematicControlPreview() {
  return (
    <div
      aria-hidden="true"
      className="relative flex flex-col justify-between gap-5 border-t border-border bg-subtle/80 p-6 sm:p-8 lg:border-t-0 lg:border-l dark:bg-subtle/60"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-background/90 px-2.5 py-1 text-[11px] font-medium text-muted-foreground ring-1 ring-border">
          <span className="size-1.5 rounded-full bg-muted-foreground/50" />
          示意 · 接入后自动呈现真实设备
        </span>
        <span className="font-mono text-[11px] text-muted-foreground/70">LOCAL LAN</span>
      </div>

      {/* 抽象中控布局示意 */}
      <div className="flex flex-col gap-3">
        {/* 顶部抽象状态条示意 */}
        <div className="flex items-center justify-between rounded-xl bg-card/90 px-3.5 py-2.5 ring-1 ring-border">
          <div className="flex items-center gap-2">
            <span className="size-2 rounded-full bg-emerald-500/60" />
            <span className="h-2 w-20 rounded-full bg-muted" />
          </div>
          <div className="flex items-center gap-1.5">
            <span className="h-2 w-10 rounded-full bg-muted" />
            <span className="h-4 w-4 rounded-md bg-muted/80" />
          </div>
        </div>

        {/* 2x2 抽象设备磁贴示意 */}
        <div className="grid grid-cols-2 gap-2.5">
          {/* 照明示意 */}
          <div className="flex flex-col justify-between gap-3 rounded-2xl bg-gradient-to-br from-amber-50/90 via-card to-card p-3.5 ring-1 ring-amber-400/30 dark:from-amber-400/[0.11] dark:via-card dark:to-card dark:ring-amber-400/20">
            <div className="flex items-center justify-between">
              <span className="flex size-8 items-center justify-center rounded-xl bg-amber-400/20 text-amber-600 dark:text-amber-300">
                <Lightbulb className="size-4" />
              </span>
              <span className="text-[11px] font-medium text-amber-700/80 tabular-nums dark:text-amber-300/80">
                调光
              </span>
            </div>
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-foreground">照明场景</div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-amber-950/10 dark:bg-white/10">
                <div className="h-full w-3/4 rounded-full bg-amber-400/80" />
              </div>
            </div>
          </div>

          {/* 气候示意 */}
          <div className="flex flex-col justify-between gap-3 rounded-2xl bg-gradient-to-br from-sky-50/90 via-card to-card p-3.5 ring-1 ring-sky-400/30 dark:from-sky-400/[0.11] dark:via-card dark:to-card dark:ring-sky-400/20">
            <div className="flex items-center justify-between">
              <span className="flex size-8 items-center justify-center rounded-xl bg-sky-400/20 text-sky-600 dark:text-sky-300">
                <Thermometer className="size-4" />
              </span>
              <span className="text-xs font-semibold text-foreground/70 tabular-nums">—°C</span>
            </div>
            <div className="space-y-1">
              <div className="text-xs font-medium text-foreground">恒温空调</div>
              <div className="text-[11px] text-muted-foreground">室温 · 设定 · 模式</div>
            </div>
          </div>

          {/* 窗帘示意 */}
          <div className="flex flex-col justify-between gap-3 rounded-2xl bg-card/90 p-3.5 ring-1 ring-border">
            <div className="flex items-center justify-between">
              <span className="flex size-8 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                <Blinds className="size-4" />
              </span>
              <span className="text-[11px] text-muted-foreground tabular-nums">—%</span>
            </div>
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-foreground">电动遮阳</div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                <div className="h-full w-1/2 rounded-full bg-foreground/25" />
              </div>
            </div>
          </div>

          {/* 开关示意 */}
          <div className="flex flex-col justify-between gap-3 rounded-2xl bg-card/90 p-3.5 ring-1 ring-border">
            <div className="flex items-center justify-between">
              <span className="flex size-8 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                <Power className="size-4" />
              </span>
              <span className="h-4 w-7 rounded-full bg-emerald-500/25 p-0.5">
                <span className="block size-3 translate-x-3 rounded-full bg-emerald-500" />
              </span>
            </div>
            <div className="space-y-1">
              <div className="text-xs font-medium text-foreground">回路与传感</div>
              <div className="text-[11px] text-muted-foreground">实测读回 · 无假状态</div>
            </div>
          </div>
        </div>
      </div>

      {/* 底部协议说明微条 */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
        <span>Home Assistant REST</span>
        <span className="text-border-strong">·</span>
        <span>局域网 mDNS 发现</span>
        <span className="text-border-strong">·</span>
        <span>令牌仅留本机</span>
      </div>
    </div>
  )
}

function OnboardingFrame({
  eyebrow,
  title,
  description,
  action,
  footnote,
}: {
  eyebrow: string
  title: string
  description: string
  action: React.ReactNode
  footnote: string
}) {
  return (
    <div className="overflow-hidden rounded-3xl bg-card shadow-xs ring-1 ring-border">
      <div className="grid grid-cols-1 lg:grid-cols-[1.15fr_0.85fr]">
        <div className="flex flex-col justify-between gap-7 p-6 sm:p-8 lg:p-10">
          <div className="space-y-4">
            <span className="inline-flex items-center gap-2 rounded-full bg-subtle px-3 py-1 text-xs font-medium text-muted-foreground ring-1 ring-border">
              <span className="size-1.5 rounded-full bg-primary" />
              {eyebrow}
            </span>
            <div className="space-y-2">
              <h2 className="text-xl font-semibold tracking-tight text-foreground sm:text-2xl">
                {title}
              </h2>
              <p className="max-w-xl text-sm leading-relaxed text-pretty text-muted-foreground">
                {description}
              </p>
            </div>
          </div>

          <ol className="space-y-3">
            {ONBOARDING_STEPS.map((step) => (
              <li
                key={step.index}
                className="flex items-start gap-3.5 rounded-2xl bg-subtle/65 px-4 py-3 ring-1 ring-border/70"
              >
                <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-card font-mono text-[11px] font-semibold text-foreground ring-1 ring-border tabular-nums">
                  {step.index}
                </span>
                <div className="min-w-0">
                  <div className="text-sm font-medium text-foreground">{step.title}</div>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                    {step.detail}
                  </p>
                </div>
              </li>
            ))}
          </ol>

          <div className="flex flex-wrap items-center gap-4 pt-1">
            {action}
            <span className="text-xs text-muted-foreground">{footnote}</span>
          </div>
        </div>

        <SchematicControlPreview />
      </div>
    </div>
  )
}

/** 非桌面桥环境：双栏建筑风引导（严禁出现「网页版」或伪造实时设备）。 */
export function DesktopRequiredView({ canOpenClient }: { canOpenClient: boolean }) {
  return (
    <OnboardingFrame
      eyebrow="全屋智能中控 · 局域网直连"
      title="此功能需在桌面客户端使用"
      description="在 Eevee 桌面端中直连局域网 Home Assistant，低延迟掌控全屋灯光、空调、窗帘与环境传感器。"
      action={
        canOpenClient ? (
          <Button variant="primary" label="打开客户端" href="fanmeng://open/smart-home" />
        ) : (
          <Button variant="primary" label="下载客户端" as={Link} href="/download" />
        )
      }
      footnote="支持 macOS 与 Windows 桌面端"
    />
  )
}

/** 桌面客户端尚未配置：不伪造数据，双栏精工引导去客户端设置。 */
export function DesktopUnconfiguredView({ status }: { status: HaStatus }) {
  return (
    <OnboardingFrame
      eyebrow="桌面桥已就绪 · 等待配对"
      title="客户端还没有连接 Home Assistant"
      description={
        status.error ??
        '在客户端设置里填写 Home Assistant 地址和长期访问令牌，保存后这里会显示实时设备。'
      }
      action={
        <Button
          label="去设置"
          variant="primary"
          icon={<Settings className="size-4" />}
          data-testid="ha-open-settings"
          onClick={() => void openDesktopSettings()}
        />
      }
      footnote="令牌仅保存在本机桌面端，绝不上传云端"
    />
  )
}

export function LoadingView() {
  const [elapsed, setElapsed] = useState(0)

  useEffect(() => {
    const timer = window.setInterval(() => setElapsed((value) => value + 1), 1000)
    return () => window.clearInterval(timer)
  }, [])

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col items-center justify-center gap-3 rounded-3xl bg-card px-6 py-12 text-center shadow-xs ring-1 ring-border">
        <div className="relative flex size-11 items-center justify-center rounded-2xl bg-subtle ring-1 ring-border">
          <span className="absolute inset-0 animate-ping rounded-2xl bg-primary/15" />
          <RefreshCw className="size-4 animate-spin text-primary" />
        </div>
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-foreground">正在连接 Home Assistant…</h2>
          <p className="text-sm text-muted-foreground">
            正在从桌面客户端获取实时状态。
            {elapsed >= 3 ? `已等待 ${elapsed} 秒` : ''}
          </p>
          <p className="text-xs text-muted-foreground">
            令牌填写有误时，Home Assistant 需要约 10 秒才会返回结果。
          </p>
        </div>
      </div>

      {/* 克制骨架占位 */}
      <div aria-hidden="true" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, index) => (
          <div
            key={index}
            className="h-24 animate-pulse rounded-2xl bg-subtle/80 ring-1 ring-border/70"
          />
        ))}
      </div>
    </div>
  )
}

/** 错误态：连接条显示唯一一次错误原因与重试/设置；下方给精简排查建议，不重复按钮和原因。 */
export function DesktopErrorView({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col gap-5">
      <ConnectionBar error={message} onRetry={onRetry} />
      <div className="overflow-hidden rounded-3xl bg-card p-6 shadow-xs ring-1 ring-border sm:p-8">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex items-start gap-4">
            <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-rose-500/10 text-rose-600 ring-1 ring-rose-500/20 dark:text-rose-400">
              <WifiOff className="size-5" />
            </div>
            <div className="space-y-1.5">
              <h2 className="text-base font-semibold text-foreground">
                无法读取 Home Assistant 数据
              </h2>
              <p className="max-w-lg text-sm text-pretty text-muted-foreground">
                检查客户端设置中的地址和令牌后重试。
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 lg:max-w-xl">
            <div className="rounded-2xl bg-subtle/70 px-3.5 py-3 ring-1 ring-border/70">
              <div className="text-xs font-medium text-foreground">确认局域网可达</div>
              <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                确保本机与 HA 主机处于同一局域网段。
              </p>
            </div>
            <div className="rounded-2xl bg-subtle/70 px-3.5 py-3 ring-1 ring-border/70">
              <div className="text-xs font-medium text-foreground">核对地址与端口</div>
              <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                检查 http/https 协议及 :8123 端口。
              </p>
            </div>
            <div className="rounded-2xl bg-subtle/70 px-3.5 py-3 ring-1 ring-border/70">
              <div className="text-xs font-medium text-foreground">校验长期令牌</div>
              <p className="mt-0.5 text-[11px] leading-relaxed text-muted-foreground">
                在 HA 个人资料中重新签发长期访问令牌。
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

/** 顶部精工中控状态带：紧凑单行高质感表面，左侧呼吸灯 + 地址/版本微标，右侧同步时间 + 刷新/设置轻钮。 */
export function ConnectionBar({
  status,
  updatedAt,
  error,
  warning,
  refreshing = false,
  onRefresh,
  onRetry,
}: {
  status?: HaStatus
  updatedAt?: number | null
  error?: string
  warning?: string | null
  refreshing?: boolean
  onRefresh?: () => void
  onRetry?: () => void
}) {
  const openSettingsBtn = (
    <Button
      label="设置"
      variant="ghost"
      size="sm"
      icon={<Settings className="size-3.5" />}
      data-testid="ha-open-settings"
      onClick={() => void openDesktopSettings()}
    />
  )

  if (error !== undefined) {
    return (
      <div className="rounded-2xl bg-card px-4 py-3 shadow-2xs ring-1 ring-rose-500/25 dark:ring-rose-400/25">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-3 sm:items-center">
            <span className="relative mt-1.5 flex size-2.5 shrink-0 sm:mt-0">
              <span className="relative inline-flex size-2.5 rounded-full bg-rose-500" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-foreground">连接失败</span>
                <span className="rounded-full bg-rose-500/10 px-2 py-0.5 text-[11px] font-medium text-rose-600 dark:text-rose-400">
                  需检查配置
                </span>
              </div>
              <p className="mt-0.5 text-xs text-pretty text-warning">{error}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <Button
              label="重试"
              variant="secondary"
              size="sm"
              data-testid="ha-retry"
              onClick={onRetry}
            />
            {openSettingsBtn}
          </div>
        </div>
      </div>
    )
  }

  const baseUrl = status?.baseUrl ?? null
  const version = status?.version ?? null
  const hasWarning = Boolean(warning)

  return (
    <div
      className={cn(
        'rounded-2xl bg-card/95 px-4 py-2.5 shadow-2xs ring-1 backdrop-blur-sm transition-colors',
        hasWarning ? 'ring-amber-500/35 dark:ring-amber-400/30' : 'ring-border',
      )}
    >
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5">
          <span className="relative flex size-2.5 shrink-0">
            <span
              className={cn(
                'absolute inline-flex h-full w-full animate-ping rounded-full opacity-55',
                hasWarning ? 'bg-amber-500' : 'bg-emerald-500',
              )}
            />
            <span
              className={cn(
                'relative inline-flex size-2.5 rounded-full',
                hasWarning ? 'bg-amber-500' : 'bg-emerald-500',
              )}
            />
          </span>
          <span className="text-sm font-semibold text-foreground">
            {hasWarning ? '连接异常' : '已连接'}
          </span>
          {baseUrl ? (
            <>
              <span aria-hidden="true" className="hidden h-3.5 w-px bg-border lg:inline-block" />
              <span className="max-w-full truncate font-mono text-xs text-muted-foreground">
                {baseUrl}
              </span>
            </>
          ) : null}
          {version ? (
            <span className="inline-flex items-center rounded-full bg-subtle px-2 py-0.5 font-mono text-[11px] font-medium text-muted-foreground ring-1 ring-border">
              HA {version}
            </span>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs text-muted-foreground tabular-nums">
            {updatedAt ? `最后更新 ${formatClock(updatedAt)}` : '最后更新 —'}
          </span>
          <Button
            label={refreshing ? '刷新中…' : '刷新'}
            variant="ghost"
            size="sm"
            icon={<RefreshCw className={cn('size-3.5', refreshing && 'animate-spin')} />}
            isDisabled={refreshing}
            data-testid="ha-refresh"
            onClick={onRefresh}
          />
          {openSettingsBtn}
        </div>
      </div>

      {warning ? (
        <div className="mt-2 flex items-center gap-2 border-t border-border/80 pt-2 text-xs text-pretty text-warning">
          <AlertTriangle className="size-3.5 shrink-0" />
          <span>刷新失败：{warning}</span>
        </div>
      ) : null}
    </div>
  )
}

/** 4 项建筑级关键指标微景带（无厚重黑框）：可控设备、环境气候、在线健康度、需关注离线。 */
export function SummaryStrip({
  controlCount,
  onCount,
  offlineCount,
  sensorCount,
  onlineCount,
  totalCount,
  onlineRate,
  climateSummary,
  onJumpToAttention,
}: {
  controlCount: number
  onCount: number
  offlineCount: number
  sensorCount: number
  onlineCount: number
  totalCount: number
  onlineRate: number | null
  climateSummary: ClimateSummary
  onJumpToAttention?: () => void
}) {
  const activeRatio = controlCount > 0 ? Math.round((onCount / controlCount) * 100) : 0

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {/* 1. 可控设备 */}
      <div
        data-testid="ha-stat-controllable"
        className="flex flex-col justify-between gap-3 rounded-2xl bg-card p-4 shadow-2xs ring-1 ring-border"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-muted-foreground">可控设备</span>
          <span className="flex size-7 items-center justify-center rounded-lg bg-subtle text-muted-foreground ring-1 ring-border/70">
            <SlidersHorizontal className="size-3.5" />
          </span>
        </div>
        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-2xl font-semibold tracking-tight text-foreground tabular-nums">
              {controlCount}
            </span>
            <span className="text-xs font-medium text-muted-foreground tabular-nums">
              开启 {onCount}
              {controlCount > 0 ? ` · ${activeRatio}%` : ''}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-amber-500/85 transition-all duration-300 dark:bg-amber-400/85"
              style={{ width: `${activeRatio}%` }}
            />
          </div>
        </div>
      </div>

      {/* 2. 环境气候（保留 ha-stat-sensors 与 温度 · 湿度 契约） */}
      <div
        data-testid="ha-stat-sensors"
        className="flex flex-col justify-between gap-3 rounded-2xl bg-card p-4 shadow-2xs ring-1 ring-border"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-muted-foreground">环境气候</span>
          <span className="flex size-7 items-center justify-center rounded-lg bg-sky-500/10 text-sky-600 ring-1 ring-sky-500/20 dark:text-sky-400">
            <Thermometer className="size-3.5" />
          </span>
        </div>
        <div className="space-y-1">
          <div className="truncate text-2xl font-semibold tracking-tight text-foreground tabular-nums">
            {climateSummary.formatted}
          </div>
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground tabular-nums">
            <span>温度 · 湿度</span>
            <span>{sensorCount} 项读数</span>
          </div>
        </div>
      </div>

      {/* 3. 能源与在线率 */}
      <div
        data-testid="ha-stat-health"
        className="flex flex-col justify-between gap-3 rounded-2xl bg-card p-4 shadow-2xs ring-1 ring-border"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-muted-foreground">能源与在线率</span>
          <span className="flex size-7 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600 ring-1 ring-emerald-500/20 dark:text-emerald-400">
            <Activity className="size-3.5" />
          </span>
        </div>
        <div className="space-y-2">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-2xl font-semibold tracking-tight text-foreground tabular-nums">
              {onlineRate === null ? '—' : `${onlineRate}%`}
            </span>
            <span className="text-xs text-muted-foreground tabular-nums">
              {totalCount > 0 ? `${onlineCount}/${totalCount} 在线` : '暂无实体'}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-emerald-500/80 transition-all duration-300 dark:bg-emerald-400/80"
              style={{ width: `${onlineRate ?? 0}%` }}
            />
          </div>
        </div>
      </div>

      {/* 4. 需关注离线 */}
      <div
        data-testid="ha-stat-offline"
        className={cn(
          'flex flex-col justify-between gap-3 rounded-2xl bg-card p-4 shadow-2xs ring-1 transition-colors',
          offlineCount > 0 ? 'ring-amber-500/35 dark:ring-amber-400/30' : 'ring-border',
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-muted-foreground">需关注离线</span>
          <span
            className={cn(
              'flex size-7 items-center justify-center rounded-lg ring-1',
              offlineCount > 0
                ? 'bg-amber-500/12 text-amber-600 ring-amber-500/25 dark:text-amber-400'
                : 'bg-emerald-500/10 text-emerald-600 ring-emerald-500/20 dark:text-emerald-400',
            )}
          >
            {offlineCount > 0 ? (
              <AlertTriangle className="size-3.5" />
            ) : (
              <ShieldCheck className="size-3.5" />
            )}
          </span>
        </div>
        <div className="space-y-1">
          <div className="flex items-baseline justify-between gap-2">
            <span
              className={cn(
                'text-2xl font-semibold tracking-tight tabular-nums',
                offlineCount > 0 ? 'text-warning' : 'text-foreground',
              )}
            >
              {offlineCount}
            </span>
            {offlineCount > 0 && onJumpToAttention ? (
              <button
                type="button"
                data-testid="ha-jump-attention"
                onClick={onJumpToAttention}
                className="inline-flex cursor-pointer items-center gap-0.5 rounded-full bg-amber-500/12 px-2 py-0.5 text-[11px] font-medium text-warning transition-colors hover:bg-amber-500/20"
              >
                查看异常
                <ArrowDownRight className="size-3" />
              </button>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="size-3" />
                运行平稳
              </span>
            )}
          </div>
          <div className="text-xs text-muted-foreground">不可用或未知</div>
        </div>
      </div>
    </div>
  )
}
