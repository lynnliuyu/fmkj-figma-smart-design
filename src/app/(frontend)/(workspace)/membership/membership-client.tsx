'use client'

import Link from 'next/link'
import { useEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Check, Clock, Coins, Copy, Gift, HeartHandshake, History } from 'lucide-react'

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
import { TWIN_3D_GENERATE_DEFAULT_COST } from '@/lib/twin3d-credits'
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

const DONATION_TIERS = [
  { amountCny: 10, credits: 30 },
  { amountCny: 30, credits: 90 },
  { amountCny: 50, credits: 150 },
  { amountCny: 100, credits: 300 },
] as const

const DONATION_QR_CHANNELS = [
  {
    id: 'wechat',
    name: '微信支付',
    recipient: '智能玩家-L宇 (*宇)',
    accentClass: 'bg-[#07C160]',
    src: '/brand/donate-wechat-qr.webp',
    alt: '微信支付捐赠收款码（智能玩家-L宇 *宇）',
  },
  {
    id: 'alipay',
    name: '支付宝',
    recipient: '*宇',
    accentClass: 'bg-[#1677FF]',
    src: '/brand/donate-alipay-qr.webp',
    alt: '支付宝捐赠收款码（*宇）',
  },
] as const

/** 积分与账单：积分余额 → 捐赠返 3 倍积分 → 兑换码充值 → 任务领分 → 积分明细 */
export function MembershipClient({
  initial,
}: {
  initial: {
    aiCredits: number
    upgradeHint: string
    ledger: LedgerRow[]
    creditTasks?: UserCreditTaskStatus[]
    accountRemark?: string
    twin3dGenerateCost?: number
  }
}) {
  const router = useRouter()
  const showToast = useToast()
  const [code, setCode] = useState('')
  const [pending, startTransition] = useTransition()
  const [claimingTaskId, setClaimingTaskId] = useState<string | null>(null)
  const [copiedRemark, setCopiedRemark] = useState(false)
  const copyResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (copyResetTimerRef.current !== null) {
        clearTimeout(copyResetTimerRef.current)
        copyResetTimerRef.current = null
      }
    }
  }, [])

  const accountRemark = initial.accountRemark?.trim() || ''
  const twin3dCost = initial.twin3dGenerateCost ?? TWIN_3D_GENERATE_DEFAULT_COST

  async function handleCopyAccountRemark() {
    if (!accountRemark) {
      showToast({ body: '请直接填写您的注册邮箱或登录账号作为转账备注', type: 'error' })
      return
    }
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(accountRemark)
      } else if (typeof document !== 'undefined') {
        const el = document.createElement('textarea')
        el.value = accountRemark
        el.setAttribute('readonly', '')
        el.style.position = 'fixed'
        el.style.opacity = '0'
        document.body.appendChild(el)
        el.select()
        document.execCommand('copy')
        el.remove()
      }
      setCopiedRemark(true)
      showToast({ body: `已复制账号备注「${accountRemark}」，转账时直接粘贴即可` })
      if (copyResetTimerRef.current !== null) {
        clearTimeout(copyResetTimerRef.current)
      }
      copyResetTimerRef.current = setTimeout(() => {
        copyResetTimerRef.current = null
        setCopiedRemark(false)
      }, 2200)
    } catch {
      showToast({ body: `复制失败，请手动填写：${accountRemark}`, type: 'error' })
    }
  }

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
      <PageHeader
        title="积分与账单"
        description="全站纯 AI 积分按量收费，方案与高定风格全免费，支持捐赠返 3 倍积分与兑换码充值"
      />

      <AstryxCard
        padding={0}
        className="overflow-hidden border border-border bg-card text-sm text-card-foreground shadow-none"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-5">
          <div className="space-y-1">
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Coins className="size-3.5" />
              AI 积分余额
            </p>
            <p className="text-3xl font-semibold tabular-nums">
              {formatMembershipCredits(initial.aiCredits)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <span className="rounded-full bg-muted/70 px-3 py-1 tabular-nums ring-1 ring-border/70">
              3D 空间生成仅需{' '}
              <strong className="font-semibold text-foreground">{twin3dCost}</strong> 积分 / 次
            </span>
          </div>
        </div>
      </AstryxCard>

      {/* 支持与捐赠 · 返 3 倍积分 */}
      <AstryxCard
        padding={0}
        data-slot="membership-donation-card"
        className="overflow-hidden border border-border bg-card text-sm text-card-foreground shadow-none"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/80 px-6 py-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <HeartHandshake className="size-4 text-foreground" />
            <h2 className="font-heading text-sm font-semibold tracking-tight text-foreground">
              支持与捐赠 · 返 3 倍积分
            </h2>
            <span className="rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700 ring-1 ring-emerald-500/20 dark:bg-emerald-400/14 dark:text-emerald-300 dark:ring-emerald-400/25">
              每捐赠 ¥1 返 3 积分
            </span>
          </div>
          <span className="text-xs text-muted-foreground">
            10 分钟内后台手动返还 · 任意金额皆可
          </span>
        </div>

        <div className="grid grid-cols-1 gap-6 p-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.08fr)] lg:items-center">
          {/* 左：返利参考档位 + 3 步 10 分钟到账指引 + 一键复制账号备注 */}
          <div className="flex flex-col gap-5">
            <div className="space-y-2.5">
              <p className="text-xs font-medium text-muted-foreground">
                参考档位（任意金额均按 3 倍返）
              </p>
              <div className="grid grid-cols-2 gap-2" data-slot="donation-tier-grid">
                {DONATION_TIERS.map((tier) => {
                  const runs3d =
                    twin3dCost > 0 && tier.credits % twin3dCost === 0
                      ? tier.credits / twin3dCost
                      : null
                  const runNote = runs3d === 1 ? '1 次 3D 生成' : runs3d === 3 ? '3 次 3D' : null
                  return (
                    <div
                      key={tier.amountCny}
                      className="flex items-baseline justify-between gap-2 rounded-xl bg-muted/40 px-3.5 py-2.5 ring-1 ring-border/70"
                    >
                      <span className="font-mono text-sm font-semibold tabular-nums text-foreground">
                        ¥{tier.amountCny}
                      </span>
                      <div className="text-right">
                        <span className="font-mono text-xs font-semibold tabular-nums text-foreground">
                          → {tier.credits} 分
                        </span>
                        {runNote ? (
                          <span className="ml-1 text-[11px] text-muted-foreground">
                            （{runNote}）
                          </span>
                        ) : null}
                      </div>
                    </div>
                  )
                })}
              </div>
            </div>

            <ol className="space-y-2.5 text-xs leading-relaxed text-muted-foreground">
              <li className="flex items-start gap-2.5">
                <span className="mt-0.5 inline-flex size-4.5 shrink-0 items-center justify-center rounded-full bg-muted font-mono text-[11px] font-semibold text-foreground ring-1 ring-border">
                  1
                </span>
                <span>使用右侧微信或支付宝扫一扫，捐赠任意金额支持产品持续迭代。</span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="mt-0.5 inline-flex size-4.5 shrink-0 items-center justify-center rounded-full bg-muted font-mono text-[11px] font-semibold text-foreground ring-1 ring-border">
                  2
                </span>
                <span>
                  <strong className="font-medium text-foreground">
                    转账时务必备注您的注册账号
                  </strong>
                  （邮箱或用户名），便于核对发放到对应账户。
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <span className="mt-0.5 inline-flex size-4.5 shrink-0 items-center justify-center rounded-full bg-muted font-mono text-[11px] font-semibold text-foreground ring-1 ring-border">
                  3
                </span>
                <span>
                  <strong className="font-medium text-foreground">
                    10 分钟内后台手动返还所赠金额 × 3 倍积分
                  </strong>
                  ，到账后刷新本页即可在下方明细查看。
                </span>
              </li>
            </ol>

            {/* 一键复制当前用户的账号备注 */}
            <div
              data-slot="donation-copy-remark-box"
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-muted/45 px-4 py-3 ring-1 ring-border/80"
            >
              <div className="min-w-0 space-y-0.5">
                <p className="text-[11px] text-muted-foreground">转账备注内容（您的注册账号）</p>
                <p
                  data-slot="donation-account-remark"
                  className="truncate font-mono text-xs font-medium text-foreground"
                >
                  {accountRemark || '请填写您的注册邮箱或用户名'}
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                data-slot="donation-copy-remark-button"
                onClick={handleCopyAccountRemark}
                icon={copiedRemark ? <Check /> : <Copy />}
                label={copiedRemark ? '已复制备注' : '一键复制我的账号备注'}
              />
            </div>

            <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <Clock className="size-3.5 shrink-0" />
              <span>
                如超过 10
                分钟仍未到账，可添加微信「智能玩家-L宇」发送转账截图与注册账号，人工秒处理。
              </span>
            </p>
          </div>

          {/* 右：微信 & 支付宝双收款码（浅/深色均保持纯白安全边距，确保 100% 顺畅扫码） */}
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            {DONATION_QR_CHANNELS.map((ch) => (
              <div
                key={ch.id}
                data-slot={`donation-qr-${ch.id}`}
                className="flex flex-col items-center rounded-2xl bg-muted/35 p-3.5 ring-1 ring-border/75"
              >
                <div className="mb-2.5 flex w-full items-center justify-between gap-2 px-0.5">
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <span
                      aria-hidden="true"
                      className={cn('size-2 rounded-full', ch.accentClass)}
                    />
                    {ch.name}
                  </span>
                  <span className="truncate text-[11px] text-muted-foreground">{ch.recipient}</span>
                </div>
                <div className="flex w-full items-center justify-center rounded-xl bg-white p-2.5 shadow-2xs ring-1 ring-black/6">
                  {/* eslint-disable-next-line @next/next/no-img-element -- 静态高清晰收款二维码原图直出，避免二次压缩影响扫码识别率 */}
                  <img
                    src={ch.src}
                    alt={ch.alt}
                    loading="eager"
                    decoding="async"
                    className="aspect-[3/4] w-full max-w-[208px] rounded-lg object-contain"
                  />
                </div>
              </div>
            ))}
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
