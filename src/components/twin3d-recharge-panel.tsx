'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import { Check, Copy, Gift, QrCode, Sparkles } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useToast } from '@astryxdesign/core/Toast'

const QR_CHANNELS = [
  {
    id: 'wechat',
    name: '微信扫码 ¥9.9',
    accent: 'bg-[#07C160]',
    src: '/brand/donate-wechat-qr.webp',
    alt: '微信支付收款码（¥9.9 换 30 积分 / 1 次 3D 实景生成）',
  },
  {
    id: 'alipay',
    name: '支付宝扫码 ¥9.9',
    accent: 'bg-[#1677FF]',
    src: '/brand/donate-alipay-qr.webp',
    alt: '支付宝收款码（¥9.9 换 30 积分 / 1 次 3D 实景生成）',
  },
] as const

/**
 * 3D 实景积分不足即时解锁面板（Issue #786）：
 * - 明码标价：2D 手动布点、避坑体检、预算与 CAD 导出永久免费 · 首单规范复刻 + 首次 3D 免费体验（30 积分）· 第 2 次 3D 起 ¥9.9 / 次；
 * - 复用站内微信/支付宝收款码 + 一键复制注册账号备注；
 * - 内嵌即时兑换码输入框（直连 `/membership/redeem`），核销成功立即回写余额并可就地点击「确认生成」。
 */
export function Twin3dRechargePanel({
  credits,
  generateCost,
  accountRemark,
  onCreditsUpdated,
}: {
  credits: number
  generateCost: number
  accountRemark?: string
  onCreditsUpdated?: (nextCredits: number) => void
}) {
  const showToast = useToast()
  const [code, setCode] = useState('')
  const [redeeming, startRedeem] = useTransition()
  const [copiedRemark, setCopiedRemark] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const remark = accountRemark?.trim() || ''

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current)
    }
  }, [])

  async function handleCopyRemark() {
    if (!remark) {
      showToast({ body: '转账时请备注你的注册邮箱或账号名称', type: 'error' })
      return
    }
    try {
      await navigator.clipboard?.writeText(remark)
      setCopiedRemark(true)
      showToast({ body: `已复制账号备注「${remark}」，扫码转账备注即可` })
      if (timerRef.current !== null) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => {
        timerRef.current = null
        setCopiedRemark(false)
      }, 2200)
    } catch {
      showToast({ body: `复制失败，请手动备注：${remark}`, type: 'error' })
    }
  }

  function handleRedeem(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = code.trim()
    if (!trimmed) {
      showToast({ body: '请输入兑换码', type: 'error' })
      return
    }
    startRedeem(async () => {
      try {
        const res = await fetch('/membership/redeem', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: trimmed }),
        })
        const data = (await res.json().catch(() => null)) as {
          ok?: boolean
          aiCredits?: number
          message?: string
          error?: string
        } | null
        if (!res.ok || !data?.ok) {
          showToast({ body: data?.error || '兑换失败，请核对兑换码', type: 'error' })
          return
        }
        setCode('')
        showToast({ body: data.message || '兑换成功，积分已实时到账，可立即生成 3D' })
        if (typeof data.aiCredits === 'number' && Number.isFinite(data.aiCredits)) {
          onCreditsUpdated?.(data.aiCredits)
        }
      } catch {
        showToast({ body: '网络错误，请稍后重试', type: 'error' })
      }
    })
  }

  return (
    <div
      data-slot="twin3d-insufficient-credits-warning"
      className="space-y-2.5 rounded-xl border border-primary/25 bg-primary/[0.04] p-3 text-xs"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 font-semibold text-foreground">
          <Sparkles className="size-3.5 shrink-0 text-primary" />
          <span>¥9.9 → {generateCost} 积分（解锁 1 次 3D 实景生成）</span>
        </div>
        <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-[11px] font-medium text-destructive tabular-nums">
          当前 {credits} / 需 {generateCost} 积分
        </span>
      </div>

      <p className="leading-relaxed text-muted-foreground">
        2D 手动布点、避坑体检、预算与 CAD 导出永久免费 · 首单规范复刻 + 首次 3D 免费体验 · 第 2 次
        3D 起{' '}
        <strong className="font-semibold text-foreground">¥9.9 / 次（{generateCost} 积分）</strong>
        。扫码备注账号 10 分钟内发放，或直接输入兑换码秒到账。
      </p>

      <div className="grid grid-cols-2 gap-2.5">
        {QR_CHANNELS.map((ch) => (
          <div
            key={ch.id}
            className="flex flex-col items-center gap-1 rounded-lg bg-card p-2 text-center ring-1 ring-border/70"
          >
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-foreground">
              <span className={`size-1.5 rounded-full ${ch.accent}`} aria-hidden />
              <span>{ch.name}</span>
            </div>
            <div className="flex size-24 items-center justify-center overflow-hidden rounded-md bg-white p-1 ring-1 ring-border/60">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={ch.src} alt={ch.alt} className="size-full object-contain" />
            </div>
          </div>
        ))}
      </div>

      {remark ? (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-card px-2.5 py-1.5 ring-1 ring-border/70">
          <div className="flex min-w-0 items-center gap-1.5">
            <QrCode className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="truncate font-mono text-[11px] text-foreground">{remark}</span>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            data-slot="twin3d-copy-remark-button"
            onClick={() => void handleCopyRemark()}
            icon={
              copiedRemark ? <Check className="size-3 text-success" /> : <Copy className="size-3" />
            }
            label={copiedRemark ? '已复制备注' : '复制账号备注'}
          />
        </div>
      ) : null}

      <form onSubmit={handleRedeem} className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <TextInput
            label="输入兑换码"
            isLabelHidden
            value={code}
            onChange={(v) => setCode(v.toUpperCase())}
            placeholder="输入兑换码（如 FMKJ-XXXX）即时到账"
            controlClassName="h-8 font-mono text-xs uppercase"
          />
        </div>
        <Button
          type="submit"
          variant="primary"
          size="sm"
          data-slot="twin3d-inline-redeem-btn"
          isDisabled={redeeming}
          isLoading={redeeming}
          icon={<Gift className="size-3.5" />}
          label={redeeming ? '兑换中…' : '立即兑换'}
        />
      </form>
    </div>
  )
}
