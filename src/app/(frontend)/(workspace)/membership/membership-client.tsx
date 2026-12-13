'use client'

import Link from 'next/link'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Check, Coins, Gift, History } from 'lucide-react'

import { PageHeader, WORKBENCH_PAGE_CLASS } from '@/components/page-header'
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
import { useToast } from '@astryxdesign/core/Toast'
import type { CreditTaskId, UserCreditTaskStatus } from '@/lib/credit-tasks'
import { classifyLaunchBonusReason, WELCOME_BONUS_TASK_ID } from '@/lib/credit-tasks-constants'
import { cn } from '@/lib/utils'

import { claimTaskCredit } from './actions'

type LedgerRow = {
  id: string
  delta: number
  balanceAfter: number
  reason: string
  model: string | null
  createdAt: string
}

const BEIJING_OFFSET_MS = 8 * 60 * 60 * 1000
const pad2 = (n: number) => String(n).padStart(2, '0')

/** 跨时区/跨 ICU 确定性时间格式化（固定东八区 MM-DD HH:mm），彻底杜绝 SSR/CSR 水合文本漂移（React #418）。 */
export function formatMembershipDateTime(iso: string): string {
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return '—'
  const d = new Date(ms + BEIJING_OFFSET_MS)
  return `${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`
}

/** 跨环境确定性千分位格式化，不依赖宿主 ICU locale 实现。 */
export function formatMembershipCredits(credits: number): string {
  if (!Number.isFinite(credits)) return '0'
  const rounded = Math.trunc(credits)
  const sign = rounded < 0 ? '-' : ''
  return sign + String(Math.abs(rounded)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

/** 积分与账单：积分余额 → 兑换码充值 → 任务领分 → 积分明细 */
export function MembershipClient({
  initial,
}: {
  initial: {
    aiCredits: number
    upgradeHint: string
    ledger: LedgerRow[]
    creditTasks?: UserCreditTaskStatus[]
  }
}) {
  const router = useRouter()
  const showToast = useToast()
  const [code, setCode] = useState('')
  const [pending, startTransition] = useTransition()
  const [claimingTaskId, setClaimingTaskId] = useState<string | null>(null)

  function handleRedeem(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = code.trim()
    if (!trimmed) return void showToast({ body: '请输入兑换码', type: 'error' })
    startTransition(async () => {
      try {
        const res = await fetch('/membership/redeem', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: trimmed }),
        })
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean
          message?: string
          error?: string
        } | null
        if (!res.ok || !data?.ok)
          return void showToast({ body: data?.error || '兑换失败，请核对兑换码', type: 'error' })
        showToast({ body: data.message || '兑换成功' })
        setCode('')
        router.refresh()
      } catch {
        showToast({ body: '网络错误，请稍后重试', type: 'error' })
      }
    })
  }

  function handleClaimTask(taskId: CreditTaskId) {
    setClaimingTaskId(taskId)
    startTransition(async () => {
      try {
        const res = await claimTaskCredit(taskId)
        if (!res.ok) {
          showToast({ body: res.error, type: 'error' })
          return
        }
        showToast({ body: res.message })
        router.refresh()
      } finally {
        setClaimingTaskId(null)
      }
    })
  }

  return (
    <section className={WORKBENCH_PAGE_CLASS}>
      <PageHeader title="积分与账单" description="AI 积分按次扣费，支持兑换码充值" />

      <AstryxCard
        padding={0}
        className="overflow-hidden border border-border bg-card text-sm text-card-foreground shadow-none"
      >
        <div className="flex flex-wrap items-start justify-between gap-4 px-6 py-5">
          <div className="space-y-1">
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Coins className="size-3.5" />
              AI 积分余额
            </p>
            <p className="text-3xl font-semibold tabular-nums">
              {formatMembershipCredits(initial.aiCredits)}
            </p>
          </div>
        </div>
      </AstryxCard>

      <AstryxCard
        padding={0}
        className="border border-border bg-card text-sm text-card-foreground shadow-none"
      >
        <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-center gap-2 text-sm font-medium">
            <Gift className="size-4 text-muted-foreground" />
            输入兑换码充值 AI 积分
          </p>
          <form
            onSubmit={handleRedeem}
            className="flex flex-1 flex-col gap-2 sm:max-w-md sm:flex-row"
          >
            <TextInput
              label={'兑换码'}
              isLabelHidden
              value={code}
              onChange={(v) => setCode(v.toUpperCase())}
              placeholder="FMKJ-XXXX-XXXX-XXXX"
              aria-label="兑换码"
              isDisabled={pending}
              controlClassName="font-mono tracking-wider uppercase"
            />
            <Button
              type="submit"
              isDisabled={pending}
              className="shrink-0"
              isLoading={pending}
              icon={<Gift />}
              label="兑换"
            />
          </form>
        </div>
      </AstryxCard>

      {/* 积分任务与绑定奖励中心 */}
      {initial.creditTasks && initial.creditTasks.length > 0 ? (
        // py-5 反推：block 20px；header 到 content 再 12px → pb-3（pb-5 的 header 与 content 的 pt-5 取 max）
        <AstryxCard
          padding={0}
          className="overflow-hidden border border-border bg-card text-sm text-card-foreground shadow-none"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border px-5 py-3.5">
            <div className="flex items-center gap-2 font-heading text-sm font-semibold tracking-tight">
              <Gift className="size-4 text-[#0051A8] dark:text-[#7CC0FF]" />
              积分任务
            </div>
            <Badge
              variant="neutral"
              className="text-xs"
              label={`已完成 ${initial.creditTasks.filter((t) => t.claimed).length} /${' '}${initial.creditTasks.length}`}
            />
          </div>
          <div className="divide-y divide-border">
            {initial.creditTasks.map((task) => {
              const isBusy = claimingTaskId === task.id && pending
              return (
                <div
                  key={task.id}
                  className={cn(
                    'flex items-center justify-between gap-4 px-5 py-3.5 transition-colors',
                    task.claimed ? 'bg-muted/20' : 'hover:bg-subtle/60',
                  )}
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium text-foreground">
                        {task.title}
                      </span>
                      <span className="shrink-0 rounded-md bg-primary/10 px-1.5 py-0.5 text-xs font-medium text-[#0051A8] tabular-nums dark:bg-[#0A84FF]/16 dark:text-[#7CC0FF]">
                        +{task.credits} 积分
                      </span>
                    </div>
                    <p className="line-clamp-1 text-xs text-muted-foreground">{task.description}</p>
                  </div>
                  <div className="shrink-0">
                    {task.claimed ? (
                      <Badge
                        variant="neutral"
                        className="gap-1"
                        label={'已领取'}
                        icon={<Check />}
                      />
                    ) : task.eligible ? (
                      <Button
                        size="sm"
                        className="h-8 text-xs"
                        isDisabled={isBusy}
                        isLoading={isBusy}
                        onClick={() => handleClaimTask(task.id)}
                        label={
                          task.id === 'follow_official_account'
                            ? '已关注 · 领 5 分'
                            : `领取 +${task.credits ?? 0} 积分`
                        }
                      />
                    ) : task.id === 'complete_company_profile' ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        className="h-8 text-xs"
                        href="/settings"
                        as={Link}
                        label="去设置"
                      />
                    ) : task.id === 'first_quote' ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        className="h-8 text-xs"
                        href="/projects"
                        as={Link}
                        label="去生成"
                      />
                    ) : (
                      <Badge variant="neutral" label={'待绑定'} />
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        </AstryxCard>
      ) : null}

      {/* 最近积分明细 */}
      {initial.ledger.length > 0 ? (
        <AstryxCard
          padding={0}
          className="overflow-hidden border-0 bg-card text-sm text-card-foreground shadow-xs ring-1 ring-border"
        >
          <Layout
            height="auto"
            header={
              <LayoutHeader padding={0}>
                <div className="flex items-center gap-2 border-b px-5 pt-4 pb-5 font-heading text-base font-semibold tracking-tight">
                  <History className="size-4 text-muted-foreground" />
                  最近积分明细
                </div>
              </LayoutHeader>
            }
            content={
              <LayoutContent padding={0} isScrollable={false}>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHeaderCell className="max-w-none pl-6">说明</TableHeaderCell>
                      <TableHeaderCell className="max-w-none text-right">变动</TableHeaderCell>
                      <TableHeaderCell className="max-w-none text-right">结余</TableHeaderCell>
                      <TableHeaderCell className="max-w-none pr-6 text-right">时间</TableHeaderCell>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {initial.ledger.map((row) => {
                      const bonusKind = classifyLaunchBonusReason(row.reason)
                      return (
                        <TableRow key={row.id}>
                          <TableCell className="max-w-none pl-6">
                            <span className="font-medium">{row.reason}</span>
                            {bonusKind ? (
                              <span className="ml-2 inline-flex items-center rounded-md bg-primary/10 px-1.5 py-0.5 text-xs font-medium text-primary">
                                {bonusKind === WELCOME_BONUS_TASK_ID ? '欢迎礼' : '上线回馈'}
                              </span>
                            ) : null}
                            {row.model ? (
                              <span className="ml-2 text-xs text-muted-foreground">
                                {row.model}
                              </span>
                            ) : null}
                          </TableCell>
                          <TableCell
                            className={cn(
                              'max-w-none text-right font-medium tabular-nums',
                              row.delta > 0 ? 'text-success' : 'text-foreground',
                            )}
                          >
                            {row.delta > 0
                              ? `+${formatMembershipCredits(row.delta)}`
                              : formatMembershipCredits(row.delta)}
                          </TableCell>
                          <TableCell className="max-w-none text-right text-muted-foreground tabular-nums">
                            {formatMembershipCredits(row.balanceAfter)}
                          </TableCell>
                          <TableCell className="max-w-none pr-6 text-right text-xs text-muted-foreground tabular-nums">
                            {formatMembershipDateTime(row.createdAt)}
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </LayoutContent>
            }
          />
        </AstryxCard>
      ) : null}
    </section>
  )
}
