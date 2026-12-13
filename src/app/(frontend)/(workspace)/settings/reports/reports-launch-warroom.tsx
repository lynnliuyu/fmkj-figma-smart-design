'use client'

import type { ReactNode } from 'react'
import {
  Activity,
  AlertOctagon,
  Bot,
  Check,
  Coins,
  Copy,
  Download,
  Flame,
  TrendingUp,
} from 'lucide-react'

import { EmptyState } from '@/components/empty-state'
import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { Card as AstryxCard } from '@astryxdesign/core/Card'
import { Layout, LayoutContent, LayoutHeader } from '@astryxdesign/core/Layout'
import { ProgressBar } from '@astryxdesign/core/ProgressBar'
import { StatusDot } from '@astryxdesign/core/StatusDot'
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from '@astryxdesign/core/Table'
import type {
  AdminAnalyticsOverview,
  AiActionHealthRow,
  CreditsGuardSummary,
  ErrorFingerprintRow,
  LaunchFunnelSummary,
} from '@/lib/admin-analytics'
import { cn } from '@/lib/utils'

import { SettingsCard } from '../settings-card'
import { formatDateTime } from './format-date-time'
import { formatLatencyMs } from './reports-export'

function WarroomKpiCard({
  label,
  icon,
  headline,
  footer,
}: {
  label: string
  icon: ReactNode
  headline: ReactNode
  footer: ReactNode
}) {
  return (
    <AstryxCard
      padding={0}
      className="border-0 bg-card text-sm text-card-foreground shadow-xs ring-1 ring-border"
    >
      <Layout
        height="auto"
        header={
          <LayoutHeader padding={0}>
            <div className="px-5 pt-4 pb-2">
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="truncate">{label}</span>
                {icon}
              </div>
              <div className="mt-1.5 font-heading text-2xl font-semibold tracking-tight tabular-nums">
                {headline}
              </div>
            </div>
          </LayoutHeader>
        }
        content={
          <LayoutContent padding={0} isScrollable={false}>
            <div className="px-5 pt-3 pb-4 text-xs text-muted-foreground">{footer}</div>
          </LayoutContent>
        }
      />
    </AstryxCard>
  )
}

export function LaunchWarroomKpiGrid({ overview }: { overview: AdminAnalyticsOverview }) {
  const { online, traffic, downloads, users, health, creditsGuard } = overview
  return (
    <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
      <WarroomKpiCard
        label="实时在线与宣传流量"
        icon={
          <StatusDot
            variant={online.total > 0 ? 'success' : 'neutral'}
            isPulsing={online.total > 0}
            label={online.total > 0 ? '有访客在线' : '当前无在线访客'}
          />
        }
        headline={
          <>
            {online.total} <span className="text-sm font-normal text-muted-foreground">在线</span> ·{' '}
            {traffic.uv} <span className="text-sm font-normal text-muted-foreground">UV</span>
          </>
        }
        footer={
          <div className="flex items-center justify-between gap-2 tabular-nums">
            <span>
              浏览 <strong className="font-medium text-foreground">{traffic.pv}</strong> PV
            </span>
            <span>
              网页 {online.web} / 桌面 {online.desktop}
            </span>
          </div>
        }
      />

      <WarroomKpiCard
        label="下载、微信咨询与注册"
        icon={<Download className="size-4 text-muted-foreground" />}
        headline={
          <>
            {downloads.total}{' '}
            <span className="text-sm font-normal text-muted-foreground">下载</span> ·{' '}
            {health.wechatQrOpensInRange}{' '}
            <span className="text-sm font-normal text-muted-foreground">微信</span>
          </>
        }
        footer={
          <div className="flex items-center justify-between gap-2 tabular-nums">
            <span>
              新增注册 <strong className="font-medium text-foreground">+{users.newInRange}</strong>
            </span>
            <span>
              活跃 <strong className="font-medium text-foreground">{users.activeInRange}</strong> 人
            </span>
          </div>
        }
      />

      <WarroomKpiCard
        label="AI 成功率与 3D 延迟"
        icon={<Bot className="size-4 text-muted-foreground" />}
        headline={
          <>
            {health.aiSuccessRatePct !== null ? `${health.aiSuccessRatePct}%` : '—'}{' '}
            <span className="text-sm font-normal text-muted-foreground">AI 成功</span>
          </>
        }
        footer={
          <div className="flex items-center justify-between gap-2 tabular-nums">
            <span>3D 中位 {formatLatencyMs(health.median3dLoadMs)}</span>
            <span>P95 {formatLatencyMs(health.p953dLoadMs)}</span>
          </div>
        }
      />

      <WarroomKpiCard
        label="高频报错指纹与积分拦截"
        icon={<AlertOctagon className="size-4 text-muted-foreground" />}
        headline={
          <>
            <span className={cn(health.errors24h > 0 && 'text-destructive')}>
              {health.errors24h}
            </span>{' '}
            <span className="text-sm font-normal text-muted-foreground">24h 报错</span> ·{' '}
            <span
              className={cn(
                creditsGuard.insufficientCount > 0 && 'text-amber-600 dark:text-amber-400',
              )}
            >
              {creditsGuard.insufficientCount}
            </span>{' '}
            <span className="text-sm font-normal text-muted-foreground">积分拦阻</span>
          </>
        }
        footer={
          <div className="flex items-center justify-between gap-2 tabular-nums">
            <span>
              指纹{' '}
              <strong className="font-medium text-foreground">
                {health.uniqueErrorFingerprints}
              </strong>{' '}
              类
            </span>
            <span>
              0 点位{' '}
              <strong
                className={cn(
                  'font-medium',
                  health.zeroPointSheets > 0
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-foreground',
                )}
              >
                {health.zeroPointSheets} 张
              </strong>
            </span>
          </div>
        }
      />
    </div>
  )
}

export function ErrorFingerprintsPanel({
  fingerprints,
  rangeLabel,
  copiedFingerprint,
  onCopyTicket,
  onCopyAllTickets,
}: {
  fingerprints: ErrorFingerprintRow[]
  rangeLabel: string
  copiedFingerprint: string | null
  onCopyTicket: (row: ErrorFingerprintRow) => void
  onCopyAllTickets: () => void
}) {
  return (
    <SettingsCard
      title={
        <span className="flex items-center gap-2">
          <Flame className="size-4 text-destructive" />
          高频报错 Top 10（按错误指纹聚合）
        </span>
      }
      description={`「${rangeLabel}」内所有脱敏前端、WebGL 与 AI 异常指纹排行，点击右侧按钮复制排查单喂给 AI 自愈。`}
      headerRight={
        fingerprints.length > 0 ? (
          <Button
            variant="secondary"
            size="sm"
            onClick={onCopyAllTickets}
            icon={<Copy />}
            label="复制 Top 10 巡检包"
          />
        ) : null
      }
    >
      {fingerprints.length === 0 ? (
        <EmptyState
          compact
          title="当前窗口无高频报错"
          description="系统运行平稳，暂未捕获前端运行时、WebGL 或 AI 异常指纹。"
        />
      ) : (
        <div className="space-y-2.5">
          {fingerprints.map((fp, idx) => {
            const isCopied = copiedFingerprint === fp.fingerprint
            const sourceBadge =
              fp.source === 'mixed'
                ? { variant: 'warning' as const, label: '混合' }
                : fp.source === 'ai'
                  ? { variant: 'warning' as const, label: 'AI' }
                  : { variant: 'error' as const, label: '前端' }
            return (
              <div
                key={fp.fingerprint}
                data-testid="error-fingerprint-row"
                data-fingerprint={fp.fingerprint}
                className="flex flex-col gap-2 rounded-[var(--radius-container)] border border-border bg-muted/20 p-3.5 text-xs"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                    <span className="inline-flex h-5 min-w-6 items-center justify-center rounded bg-destructive/15 px-1.5 font-mono text-xs font-semibold text-destructive tabular-nums">
                      #{idx + 1}
                    </span>
                    <Badge variant={sourceBadge.variant} label={sourceBadge.label} />
                    <span className="font-semibold text-foreground">{fp.errorName}</span>
                    <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
                      {fp.fingerprint}
                    </code>
                    {fp.reasonCode ? (
                      <code className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-xs text-amber-800 dark:text-amber-300">
                        {fp.reasonCode}
                      </code>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="rounded-full bg-destructive/12 px-2 py-0.5 font-semibold text-destructive tabular-nums">
                      {fp.count} 次
                    </span>
                    <Button
                      variant={isCopied ? 'primary' : 'secondary'}
                      size="sm"
                      onClick={() => onCopyTicket(fp)}
                      icon={isCopied ? <Check /> : <Copy />}
                      label={isCopied ? '已复制排查单' : '复制排查单'}
                    />
                  </div>
                </div>

                <p className="break-words text-sm leading-snug text-foreground">{fp.summary}</p>

                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-muted-foreground tabular-nums">
                  <span>
                    主要路由：
                    <code className="ml-1 rounded bg-muted px-1.5 py-0.5 font-mono text-xs text-foreground">
                      {fp.primaryRoute}
                    </code>{' '}
                    ({fp.primaryRouteLabel})
                  </span>
                  <span>
                    影响{' '}
                    <strong className="font-medium text-foreground">{fp.affectedSessions}</strong>{' '}
                    会话 /{' '}
                    <strong className="font-medium text-foreground">{fp.affectedUsers}</strong>{' '}
                    注册用户
                  </span>
                  <span>来源：{fp.sampleSource}</span>
                  <span>最近发生：{formatDateTime(fp.latestAt)}</span>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </SettingsCard>
  )
}

export function LaunchFunnelPanel({ funnel }: { funnel: LaunchFunnelSummary }) {
  return (
    <SettingsCard
      title={
        <span className="flex items-center gap-2">
          <TrendingUp className="size-4 text-primary" />
          宣传期全链路转化漏斗（访问 → 分享）
        </span>
      }
      description="打通前端匿名埋点与项目真实业务进度，精准定位新客在「访问 → 下载/微信 → 注册 → 建项 → 2D 复刻/布点 → 报价 → 3D 空间 → 分享」的转化率与最大卡点。"
      headerRight={
        funnel.biggestDrop ? (
          <Badge
            variant="warning"
            label={`最大卡点：${funnel.biggestDrop.fromLabel} → ${funnel.biggestDrop.toLabel}（流失 ${funnel.biggestDrop.dropPct}%）`}
          />
        ) : (
          <Badge variant="success" label={`全链路转化 ${funnel.overallConversionPct}%`} />
        )
      }
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {funnel.stages.map((st, idx) => {
          const isDropTarget =
            funnel.biggestDrop !== null && st.label === funnel.biggestDrop.toLabel
          return (
            <div
              key={st.key}
              data-testid={`funnel-stage-${st.key}`}
              className={cn(
                'flex flex-col gap-2 rounded-[var(--radius-container)] border p-3.5',
                isDropTarget ? 'border-amber-500/50 bg-amber-500/5' : 'border-border bg-muted/15',
              )}
            >
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-muted-foreground">
                  0{idx + 1} · {st.label}
                </span>
                {idx > 0 ? (
                  <span
                    className={cn(
                      'font-semibold tabular-nums',
                      isDropTarget ? 'text-amber-700 dark:text-amber-400' : 'text-foreground',
                    )}
                  >
                    环比 {st.stepConversionPct}%
                  </span>
                ) : (
                  <span className="text-muted-foreground">起点</span>
                )}
              </div>

              <div className="flex items-baseline justify-between gap-2">
                <span className="font-heading text-2xl font-semibold tracking-tight tabular-nums text-foreground">
                  {st.count}
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  占起点 {st.rateFromStartPct}%
                </span>
              </div>

              <ProgressBar
                value={st.count > 0 ? Math.max(4, st.rateFromStartPct) : 0}
                max={100}
                label={`${st.label} 转化进度`}
                isLabelHidden
                variant={isDropTarget ? 'warning' : 'accent'}
              />

              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="truncate">
                  {st.detail ?? (idx === 0 ? '站内去重访客' : '阶段去重人数/项目')}
                </span>
                {st.dropPct > 0 ? (
                  <span className="shrink-0 tabular-nums text-amber-700 dark:text-amber-400">
                    -{st.dropPct}%
                  </span>
                ) : null}
              </div>
            </div>
          )
        })}
      </div>
    </SettingsCard>
  )
}

export function AiHealthAndCreditsPanel({
  aiActionHealth,
  creditsGuard,
}: {
  aiActionHealth: AiActionHealthRow[]
  creditsGuard: CreditsGuardSummary
}) {
  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="min-w-0 lg:col-span-2">
        <SettingsCard
          title={
            <span className="flex items-center gap-2">
              <Activity className="size-4 text-primary" />
              AI 各核心动作成功率与中位 / P95 耗时
            </span>
          }
          description="实时监控图纸识别、2D 规范复刻、智能布点、自动报价、3D 加载与 AI 助手对话的成功率与尾延迟。"
          contentPadding={0}
        >
          <div className="min-w-0 overflow-x-auto">
            <Table aria-label="AI 核心动作健康" density="compact" hasHover>
              <TableHeader>
                <TableRow isHeaderRow>
                  <TableHeaderCell className="w-40 max-w-none pl-4 sm:pl-5">
                    核心动作
                  </TableHeaderCell>
                  <TableHeaderCell className="w-20 max-w-none text-right">总次数</TableHeaderCell>
                  <TableHeaderCell className="w-24 max-w-none text-right">成功率</TableHeaderCell>
                  <TableHeaderCell className="w-24 max-w-none text-right">中位耗时</TableHeaderCell>
                  <TableHeaderCell className="w-24 max-w-none text-right">P95 耗时</TableHeaderCell>
                  <TableHeaderCell className="w-28 max-w-none pr-4 text-right sm:pr-5">
                    主失败码
                  </TableHeaderCell>
                </TableRow>
              </TableHeader>
              <TableBody>
                {aiActionHealth.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                      当前时间窗口暂无 AI 动作执行样本
                    </TableCell>
                  </TableRow>
                ) : (
                  aiActionHealth.map((row) => {
                    const rate = row.successRatePct ?? 0
                    const rateTone =
                      row.successRatePct === null
                        ? 'text-muted-foreground'
                        : rate >= 95
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : rate >= 80
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-destructive'
                    return (
                      <TableRow key={row.action}>
                        <TableCell className="w-40 max-w-none pl-4 font-medium sm:pl-5">
                          {row.label}
                        </TableCell>
                        <TableCell className="w-20 max-w-none text-right tabular-nums">
                          {row.total}
                          {row.failureCount > 0 ? (
                            <span className="ml-1 text-xs text-destructive">
                              (-{row.failureCount})
                            </span>
                          ) : null}
                        </TableCell>
                        <TableCell
                          className={cn(
                            'w-24 max-w-none text-right font-semibold tabular-nums',
                            rateTone,
                          )}
                        >
                          {row.successRatePct !== null ? `${row.successRatePct}%` : '—'}
                        </TableCell>
                        <TableCell className="w-24 max-w-none text-right text-muted-foreground tabular-nums">
                          {formatLatencyMs(row.medianMs)}
                        </TableCell>
                        <TableCell className="w-24 max-w-none text-right text-muted-foreground tabular-nums">
                          {formatLatencyMs(row.p95Ms)}
                        </TableCell>
                        <TableCell className="w-28 max-w-none pr-4 text-right sm:pr-5">
                          {row.topReasonCode ? (
                            <code className="rounded bg-destructive/10 px-1.5 py-0.5 font-mono text-xs text-destructive">
                              {row.topReasonCode}
                            </code>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                      </TableRow>
                    )
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </SettingsCard>
      </div>

      <div className="min-w-0">
        <SettingsCard
          title={
            <span className="flex items-center gap-2">
              <Coins className="size-4 text-amber-600 dark:text-amber-400" />
              积分不足拦截监控
            </span>
          }
          description="监控新客体验高峰期被积分门槛拦阻的次数与高频触发页面，及时评估赠送额度或充值引导。"
        >
          <div className="space-y-4">
            <div className="rounded-[var(--radius-container)] border bg-muted/20 p-3.5">
              <div className="text-xs text-muted-foreground">当前窗口积分不足拦截次数</div>
              <div className="mt-1 flex items-baseline gap-2">
                <span
                  data-testid="credits-insufficient-count"
                  className={cn(
                    'font-heading text-3xl font-semibold tracking-tight tabular-nums',
                    creditsGuard.insufficientCount > 0
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-foreground',
                  )}
                >
                  {creditsGuard.insufficientCount}
                </span>
                <span className="text-xs text-muted-foreground">次拦截</span>
              </div>
              <div className="mt-2 flex flex-wrap gap-3 text-xs text-muted-foreground tabular-nums">
                <span>
                  影响用户 <strong className="text-foreground">{creditsGuard.affectedUsers}</strong>{' '}
                  人
                </span>
                <span>
                  涉及会话{' '}
                  <strong className="text-foreground">{creditsGuard.affectedSessions}</strong> 个
                </span>
              </div>
              {creditsGuard.latestAt ? (
                <div className="mt-1 text-xs text-muted-foreground">
                  最近触发：{formatDateTime(creditsGuard.latestAt)}
                </div>
              ) : null}
            </div>

            <div className="space-y-2">
              <div className="text-xs font-medium text-foreground">触发页面分布</div>
              {creditsGuard.byRoute.length === 0 ? (
                <div className="text-xs text-muted-foreground">暂未发生积分不足拦截</div>
              ) : (
                <div className="space-y-1.5">
                  {creditsGuard.byRoute.map((item) => (
                    <div
                      key={item.path}
                      className="flex items-center justify-between gap-2 rounded-lg border bg-muted/15 px-2.5 py-1.5 text-xs"
                    >
                      <span className="truncate text-foreground">{item.label}</span>
                      <span className="shrink-0 font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                        {item.count} 次
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {creditsGuard.byAction.length > 0 ? (
              <div className="space-y-2">
                <div className="text-xs font-medium text-foreground">受阻 AI 动作</div>
                <div className="flex flex-wrap gap-1.5">
                  {creditsGuard.byAction.map((item) => (
                    <Badge
                      key={item.action}
                      variant="warning"
                      label={`${item.label} · ${item.count}`}
                    />
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        </SettingsCard>
      </div>
    </div>
  )
}
