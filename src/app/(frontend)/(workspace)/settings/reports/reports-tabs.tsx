'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import {
  Activity,
  AlertTriangle,
  Bot,
  Copy,
  ExternalLink,
  FileImage,
  FolderKanban,
  Search,
  Users,
} from 'lucide-react'

import { EmptyState } from '@/components/empty-state'
import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { Card as AstryxCard } from '@astryxdesign/core/Card'
import { Layout, LayoutContent, LayoutHeader } from '@astryxdesign/core/Layout'
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from '@astryxdesign/core/Table'
import { TextInput } from '@astryxdesign/core/TextInput'
import type { AdminErrorStreamItem } from '@/lib/admin-analytics'
import type { CustomerUsageReport } from '@/lib/usage-diagnostics'
import { cn } from '@/lib/utils'

import { SettingsCard } from '../settings-card'
import { formatDateTime } from './format-date-time'
import { methodLabel } from './reports-export'

function ReportKpiCard({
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
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>{label}</span>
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
            {footer}
          </LayoutContent>
        }
      />
    </AstryxCard>
  )
}

export function ReportKpiGrid({ kpis }: { kpis: CustomerUsageReport['kpis'] }) {
  return (
    <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
      <ReportKpiCard
        label="客户总数与近 7 日活跃"
        icon={<Users className="size-4 text-muted-foreground" />}
        headline={
          <>
            {kpis.totalCustomers}{' '}
            <span className="text-sm font-normal text-muted-foreground">人</span>
          </>
        }
        footer={
          <div className="px-5 pt-5 pb-4 text-xs text-muted-foreground">
            近 7 日活跃客户：
            <span className="font-medium text-foreground tabular-nums">
              {kpis.activeCustomers7d}
            </span>{' '}
            人
          </div>
        }
      />
      <ReportKpiCard
        label="项目与户型图纸识别"
        icon={<FileImage className="size-4 text-muted-foreground" />}
        headline={
          <>
            {kpis.totalProjects}{' '}
            <span className="text-sm font-normal text-muted-foreground">项目</span> ·{' '}
            {kpis.totalSheets}{' '}
            <span className="text-sm font-normal text-muted-foreground">图纸</span>
          </>
        }
        footer={
          <div className="px-5 pt-5 pb-4 text-xs text-muted-foreground">
            0 点位图纸预警：
            <span
              className={cn(
                'ml-1 font-medium tabular-nums',
                kpis.zeroPointSheets > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-foreground',
              )}
            >
              {kpis.zeroPointSheets} 张
            </span>
          </div>
        }
      />
      <ReportKpiCard
        label="报价单与施工合同转化"
        icon={<FolderKanban className="size-4 text-muted-foreground" />}
        headline={
          <>
            {kpis.totalQuotes}{' '}
            <span className="text-sm font-normal text-muted-foreground">报价</span> ·{' '}
            {kpis.totalContracts}{' '}
            <span className="text-sm font-normal text-muted-foreground">合同</span>
          </>
        }
        footer={
          <div className="px-5 pt-5 pb-4 text-xs text-muted-foreground">
            项目出单转化率：
            <span className="ml-1 font-medium text-foreground tabular-nums">
              {kpis.totalProjects > 0
                ? `${Math.min(100, Math.round((kpis.totalQuotes / kpis.totalProjects) * 100))}%`
                : '0%'}
            </span>
          </div>
        }
      />
      <ReportKpiCard
        label="AI 调用与异常监控"
        icon={<Bot className="size-4 text-muted-foreground" />}
        headline={
          <>
            {kpis.totalAiMessages}{' '}
            <span className="text-sm font-normal text-muted-foreground">条消息</span>
          </>
        }
        footer={
          <div className="flex items-center justify-between px-5 pt-5 pb-4 text-xs text-muted-foreground">
            <span>
              累计扣减：
              <strong className="font-medium text-foreground tabular-nums">
                {kpis.totalCreditsConsumed}
              </strong>{' '}
              积分
            </span>
            <span
              className={cn(
                'font-medium tabular-nums',
                kpis.aiErrorCount > 0
                  ? 'text-destructive'
                  : 'text-emerald-600 dark:text-emerald-400',
              )}
            >
              {kpis.aiErrorCount > 0 ? `${kpis.aiErrorCount} 条异常` : '运行正常'}
            </span>
          </div>
        }
      />
    </div>
  )
}

function ReportTableShell({
  label,
  columns,
  empty,
  emptyText,
  children,
}: {
  label: string
  columns: readonly (readonly [string, string])[]
  empty?: boolean
  emptyText?: string
  children: ReactNode
}) {
  return (
    <div className="min-w-0 [&_table]:min-w-3xl">
      <Table aria-label={label} density="compact" hasHover>
        <TableHeader>
          <TableRow isHeaderRow>
            {columns.map(([text, cls]) => (
              <TableHeaderCell key={text} className={cls}>
                {text}
              </TableHeaderCell>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {empty ? (
            <TableRow>
              <TableCell
                colSpan={columns.length}
                className="py-8 text-center text-muted-foreground"
              >
                {emptyText}
              </TableCell>
            </TableRow>
          ) : (
            children
          )}
        </TableBody>
      </Table>
    </div>
  )
}

function StatListCard({
  title,
  description,
  empty,
  emptyText,
  children,
}: {
  title: string
  description: string
  empty: boolean
  emptyText: string
  children: ReactNode
}) {
  return (
    <SettingsCard
      title={title}
      titleClassName="text-sm"
      description={description}
      descriptionClassName="text-xs"
      headerClassName="pb-2"
    >
      <div className="space-y-2">
        {empty ? (
          <div className="py-6 text-center text-xs text-muted-foreground">{emptyText}</div>
        ) : (
          children
        )}
      </div>
    </SettingsCard>
  )
}

export function CustomersTab({
  customers,
  query,
  onQueryChange,
}: {
  customers: CustomerUsageReport['customers']
  query: string
  onQueryChange: (value: string) => void
}) {
  return (
    <div className="mt-4">
      <SettingsCard
        title="客户全链路使用统计"
        description="按最近活跃时间排序，快速定位每位客户在「建项目 → 传图纸 → 落点位 → 出报价 → 签合同」各环节的使用深度"
        contentPadding={0}
        headerRight={
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <TextInput
              label="搜索客户姓名、邮箱、电话…"
              isLabelHidden
              value={query}
              onChange={onQueryChange}
              placeholder="搜索客户姓名、邮箱、电话…"
              controlClassName="h-8 pl-8 text-xs"
            />
          </div>
        }
      >
        <ReportTableShell
          label="客户使用明细"
          empty={customers.length === 0}
          emptyText="没有匹配的客户记录"
          columns={[
            ['客户 / 账号', 'w-44 min-w-44 max-w-none pl-4 sm:pl-6'],
            ['剩余 / 已用积分', 'w-32 max-w-none text-right'],
            ['项目数', 'w-20 max-w-none text-right'],
            ['户型图 / 点位', 'w-28 max-w-none text-right'],
            ['报价 / 合同', 'w-24 max-w-none text-right'],
            ['AI 对话 / 消息', 'w-28 max-w-none text-right'],
            ['最近活跃', 'w-28 max-w-none whitespace-nowrap pr-4 text-right sm:pr-6'],
          ]}
        >
          {customers.map((c) => (
            <TableRow key={c.userId}>
              <TableCell className="w-44 min-w-44 max-w-none pl-4 sm:pl-6">
                <div className="min-w-0">
                  <div className="truncate font-medium text-foreground">{c.name}</div>
                  <div className="truncate text-xs text-muted-foreground">
                    {c.email}
                    {c.phone ? ` · ${c.phone}` : ''}
                  </div>
                </div>
              </TableCell>
              <TableCell className="w-32 max-w-none text-right tabular-nums">
                <span className={cn('font-medium', c.aiCredits < 5 && 'text-destructive')}>
                  {c.aiCredits}
                </span>
                <span className="text-muted-foreground"> / {c.creditsConsumed}</span>
              </TableCell>
              <TableCell className="w-20 max-w-none text-right font-medium tabular-nums">
                {c.projectCount}
              </TableCell>
              <TableCell className="w-28 max-w-none text-right tabular-nums">
                {c.sheetCount} 张 <span className="text-muted-foreground">({c.pointCount} 点)</span>
              </TableCell>
              <TableCell className="w-24 max-w-none text-right tabular-nums">
                {c.quoteCount} <span className="text-muted-foreground">/ {c.contractCount}</span>
              </TableCell>
              <TableCell className="w-28 max-w-none text-right tabular-nums">
                {c.conversationCount}{' '}
                <span className="text-muted-foreground">({c.messageCount} 条)</span>
              </TableCell>
              <TableCell className="w-28 max-w-none whitespace-nowrap pr-4 text-right text-muted-foreground tabular-nums sm:pr-6">
                {formatDateTime(c.lastActiveAt)}
              </TableCell>
            </TableRow>
          ))}
        </ReportTableShell>
      </SettingsCard>
    </div>
  )
}

export function SheetsTab({
  sheets,
  uploadLogs,
  zeroCount,
  onlyZeroSheet,
  onToggleZero,
  onPreview,
}: {
  sheets: CustomerUsageReport['sheetInspections']
  uploadLogs: CustomerUsageReport['uploadLogs']
  zeroCount: number
  onlyZeroSheet: boolean
  onToggleZero: () => void
  onPreview: (img: { url: string; title: string }) => void
}) {
  return (
    <div className="mt-4 space-y-4">
      <SettingsCard
        title="客户上传图纸与点位识别诊断"
        description="当客户反馈「图纸没识别出来」或「开关数量不对」时，可在此直接点击缩略图查看客户上传的原图，或一键进入该项目点位图协助处理"
        headerRight={
          <Button
            variant={onlyZeroSheet ? 'primary' : 'secondary'}
            size="sm"
            onClick={onToggleZero}
            className="text-xs"
            icon={<AlertTriangle />}
            label={onlyZeroSheet ? '显示全部图纸' : `只看 0 点位图纸（${zeroCount}）`}
          />
        }
      >
        {sheets.length === 0 ? (
          <EmptyState compact title="暂无符合条件的图纸记录" />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {sheets.map((sh) => {
              const mBadge = methodLabel(sh.method)
              return (
                <div
                  key={sh.id}
                  className="flex flex-col justify-between rounded-[var(--radius-container)] border bg-card p-3 shadow-2xs"
                >
                  <div className="flex gap-3">
                    <Button
                      type="button"
                      variant="ghost"
                      label={`放大查看图纸：${sh.sheetName}`}
                      onClick={() =>
                        onPreview({ url: sh.url, title: `${sh.projectName} · ${sh.sheetName}` })
                      }
                      className="group relative h-20 w-28 shrink-0 overflow-hidden rounded-lg border bg-muted p-0 [&_img]:block"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={sh.url}
                        alt={sh.sheetName}
                        className="size-full object-cover transition-transform group-hover:scale-105"
                      />
                    </Button>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-xs font-semibold text-foreground">
                          {sh.sheetName}
                        </span>
                        <span
                          className={cn(
                            'shrink-0 rounded border px-1.5 py-0.5 text-xs font-medium',
                            mBadge.cls,
                          )}
                        >
                          {mBadge.text}
                        </span>
                      </div>
                      <div className="truncate text-xs text-muted-foreground">
                        项目：{sh.projectName}（{sh.ownerName}）
                      </div>
                      <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs tabular-nums">
                        <span
                          className={cn(
                            'font-medium',
                            sh.pointCount === 0
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-foreground',
                          )}
                        >
                          总点位 {sh.pointCount}
                        </span>
                        <span className="text-muted-foreground">开关 {sh.switchCount}</span>
                        <span className="text-muted-foreground">灯具 {sh.lightCount}</span>
                      </div>
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-center justify-between border-t pt-2 text-xs text-muted-foreground">
                    <span>{formatDateTime(sh.updatedAt)}</span>
                    <Link
                      href={`/projects/${sh.projectId}/point-map`}
                      className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                    >
                      打开点位图排查
                      <ExternalLink className="size-3" />
                    </Link>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </SettingsCard>

      {uploadLogs.length > 0 ? (
        <SettingsCard
          title="最近实时上传识别耗时流水"
          titleClassName="text-sm"
          headerClassName="pb-2"
          contentPadding={0}
        >
          <ReportTableShell
            label="上传识别日志"
            columns={[
              ['时间', 'w-32 max-w-none pl-4 sm:pl-6'],
              ['上传文件名', 'w-48 max-w-none'],
              ['识别通道', 'w-32 max-w-none'],
              ['开关 / 灯具 / 区域', 'w-36 max-w-none text-right'],
              ['识别耗时', 'w-24 max-w-none whitespace-nowrap pr-4 text-right sm:pr-6'],
            ]}
          >
            {uploadLogs.slice(0, 15).map((u) => {
              const mb = methodLabel(u.method)
              return (
                <TableRow key={u.id}>
                  <TableCell className="w-32 max-w-none text-muted-foreground tabular-nums pl-4 sm:pl-6">
                    {formatDateTime(u.createdAt)}
                  </TableCell>
                  <TableCell className="w-48 max-w-none font-medium">{u.fileName}</TableCell>
                  <TableCell className="w-32 max-w-none">
                    <span className={cn('rounded border px-1.5 py-0.5 text-xs', mb.cls)}>
                      {mb.text}
                    </span>
                  </TableCell>
                  <TableCell className="w-36 max-w-none text-right tabular-nums">
                    开关 {u.switches} · 灯具 {u.lights} · 区域 {u.areas}
                  </TableCell>
                  <TableCell className="w-24 max-w-none whitespace-nowrap pr-4 text-right text-muted-foreground tabular-nums sm:pr-6">
                    {u.durationMs} ms
                  </TableCell>
                </TableRow>
              )
            })}
          </ReportTableShell>
        </SettingsCard>
      ) : null}
    </div>
  )
}

export function AiTab({
  modelStats,
  toolStats,
  recentConversations,
}: {
  modelStats: CustomerUsageReport['modelStats']
  toolStats: CustomerUsageReport['toolStats']
  recentConversations: CustomerUsageReport['recentConversations']
}) {
  return (
    <div className="mt-4 space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <StatListCard
          title="模型调用与 Auto 路由分布"
          description="统计各底层模型的实际调用次数、Auto 自动路由命中次数与消耗积分"
          empty={modelStats.length === 0}
          emptyText="暂无模型调用记录"
        >
          {modelStats.map((m) => (
            <div
              key={m.model}
              className="flex items-center justify-between rounded-lg border bg-muted/25 px-3 py-2 text-xs"
            >
              <div>
                <span className="font-medium text-foreground">{m.model}</span>
                {m.autoRoutedCount > 0 ? (
                  <span className="ml-2 rounded bg-primary/10 px-1.5 py-0.5 text-xs text-primary">
                    Auto 路由 {m.autoRoutedCount} 次
                  </span>
                ) : null}
              </div>
              <div className="text-right tabular-nums">
                <span className="font-medium">{m.calls} 次</span>
                <span className="ml-2 text-muted-foreground">· {m.credits} 积分</span>
              </div>
            </div>
          ))}
        </StatListCard>

        <StatListCard
          title="系统工具调用排行榜"
          description="客户在 AI 对话中最常触发的自动化工具"
          empty={toolStats.length === 0}
          emptyText="暂无工具调用记录"
        >
          {toolStats.map((t) => (
            <div
              key={t.toolName}
              className="flex items-center justify-between rounded-lg border bg-muted/25 px-3 py-2 text-xs"
            >
              <span className="font-medium text-foreground">{t.toolName}</span>
              <span className="font-medium tabular-nums">{t.calls} 次</span>
            </div>
          ))}
        </StatListCard>
      </div>

      <SettingsCard
        title="最近客户 AI 对话会话追踪"
        titleClassName="text-sm"
        description="查看客户最近在用 AI 处理什么项目、调用了几个工具以及最后回复摘要"
        descriptionClassName="text-xs"
        headerClassName="pb-2"
        contentPadding={0}
      >
        <ReportTableShell
          label="AI 对话会话"
          empty={recentConversations.length === 0}
          emptyText="暂无对话记录"
          columns={[
            ['时间', 'w-32 max-w-none pl-4 sm:pl-6'],
            ['客户', 'w-24 max-w-none'],
            ['对话标题 / 关联项目', 'min-w-[200px] max-w-none'],
            ['调度模型', 'w-24 max-w-none text-center'],
            ['消息 / 工具 / 积分', 'w-32 max-w-none text-right'],
            ['AI 最后回复摘要', 'w-56 max-w-none pr-4 sm:pr-6'],
          ]}
        >
          {recentConversations.map((c) => (
            <TableRow key={c.id}>
              <TableCell className="w-32 max-w-none whitespace-nowrap text-muted-foreground tabular-nums pl-4 sm:pl-6">
                {formatDateTime(c.updatedAt)}
              </TableCell>
              <TableCell className="w-24 max-w-none font-medium">{c.userName}</TableCell>
              <TableCell className="w-64 min-w-64 max-w-0">
                <div className="truncate font-medium">{c.title}</div>
                {c.projectName ? (
                  <div className="truncate text-xs text-muted-foreground">
                    项目：{c.projectName}
                  </div>
                ) : null}
              </TableCell>
              <TableCell className="w-24 max-w-none text-center">
                <span className="rounded bg-muted px-1.5 py-0.5 text-xs">{c.model}</span>
              </TableCell>
              <TableCell className="w-32 max-w-none text-right whitespace-nowrap tabular-nums">
                {c.messageCount} 条 · {c.toolCount} 工具 · {c.totalCost} 分
              </TableCell>
              <TableCell className="w-56 max-w-0 pr-4 text-muted-foreground sm:pr-6">
                {/* 摘要单元格保留 max-w-0 + truncate，避免长文本撑宽表格（#207） */}
                <div className="truncate">{c.lastAssistantPreview || '—'}</div>
              </TableCell>
            </TableRow>
          ))}
        </ReportTableShell>
      </SettingsCard>
    </div>
  )
}

export function ErrorsTab({
  errorLogs,
  errorStream = [],
  onCopyError,
  onCopyStreamError,
}: {
  errorLogs: CustomerUsageReport['errorLogs']
  errorStream?: AdminErrorStreamItem[]
  onCopyError: (err: CustomerUsageReport['errorLogs'][number]) => void
  onCopyStreamError?: (item: AdminErrorStreamItem) => void
}) {
  const hasStream = errorStream.length > 0
  return (
    <div className="mt-4">
      <SettingsCard
        title={
          <span className="flex items-center gap-2">
            <Activity className="size-4 text-primary" />
            前端运行时与 AI 异常明细流水
          </span>
        }
        description="按时间倒序汇总前端运行时、WebGL 3D 异常及 AI 服务报错（401 / 402 / 403 / 429 / 超时），所有日志已自动脱敏。"
        headerClassName="pb-3"
      >
        {!hasStream && errorLogs.length === 0 ? (
          <EmptyState
            compact
            title="当前系统运行良好"
            description="没有捕获到前端运行时、WebGL 或 AI 对话异常记录"
          />
        ) : hasStream ? (
          <div className="space-y-2.5">
            {errorStream.map((item) => (
              <div
                key={item.id}
                className="flex flex-col gap-1.5 rounded-xl border border-destructive/25 bg-destructive/5 p-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge
                      variant={item.source === 'ai' ? 'warning' : 'error'}
                      className="px-1.5 py-0 text-xs"
                      label={item.source === 'ai' ? 'AI 异常' : '前端异常'}
                    />
                    <span className="font-semibold text-foreground">{item.title}</span>
                  </div>
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <span>{formatDateTime(item.createdAt)}</span>
                    <Button
                      variant="secondary"
                      size="sm"
                      className="h-6 px-2 text-xs"
                      onClick={() => onCopyStreamError?.(item)}
                      icon={<Copy />}
                      label="复制排查单"
                    />
                  </div>
                </div>
                <div className="text-foreground">{item.summary}</div>
                <div className="text-muted-foreground">
                  触发方：<strong className="text-foreground">{item.actorLabel}</strong>
                  {item.path ? ` · 路由：${item.path}` : ''}
                  {item.platform
                    ? ` · 终端：${item.platform}${item.appVersion ? ` v${item.appVersion}` : ''}`
                    : ''}
                  {item.modelName ? ` · 模型：${item.modelName}` : ''}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-2.5">
            {errorLogs.map((err) => (
              <div
                key={err.id}
                className="flex flex-col gap-1.5 rounded-xl border border-destructive/25 bg-destructive/5 p-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge variant="error" className="px-1.5 py-0 text-xs" label="异常" />
                    <span className="font-semibold text-foreground">{err.errorMessage}</span>
                  </div>
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <span>{formatDateTime(err.createdAt)}</span>
                    <Button
                      variant="secondary"
                      size="sm"
                      className="h-6 px-2 text-xs"
                      onClick={() => onCopyError(err)}
                      icon={<Copy />}
                      label="复制排障信息"
                    />
                  </div>
                </div>
                <div className="text-muted-foreground">
                  客户：<strong className="text-foreground">{err.userName}</strong> · 模型：
                  <strong className="text-foreground">{err.modelName}</strong>
                  {err.promptPreview ? ` · 触发指令：「${err.promptPreview}」` : ''}
                </div>
              </div>
            ))}
          </div>
        )}
      </SettingsCard>
    </div>
  )
}

export function ImagePreviewModal({
  image,
  onClose,
}: {
  image: { url: string; title: string } | null
  onClose: () => void
}) {
  if (!image) return null
  return (
    <div
      role="dialog"
      aria-modal="true"
      onClick={onClose}
      className="desktop-image-preview-backdrop fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] max-w-5xl flex-col overflow-hidden rounded-2xl border bg-background shadow-xl"
      >
        <div className="flex items-center justify-between border-b px-4 py-2.5 text-sm font-medium">
          <span>{image.title}</span>
          <Button variant="ghost" size="sm" onClick={onClose} label="关闭" />
        </div>
        <div className="overflow-auto bg-muted/40 p-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={image.url}
            alt={image.title}
            className="max-h-[78vh] w-auto rounded border bg-white object-contain"
          />
        </div>
      </div>
    </div>
  )
}
