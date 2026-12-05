'use client'

import { useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ArrowRight, Coins, Gift } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { Layout, LayoutContent } from '@astryxdesign/core/Layout'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useToast } from '@astryxdesign/core/Toast'

/**
 * 「积分与账单」弹窗（与 /membership 页同名同义，不再叫「会员与积分」）：
 * 只保留「输入兑换码充值 AI 积分」+ 进入明细页的入口。
 */
export function MembershipDialog({
  open,
  onOpenChange,
  credits,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  credits: number
}) {
  const router = useRouter()
  const showToast = useToast()
  const inputRef = useRef<HTMLInputElement>(null)
  const [code, setCode] = useState('')
  const [pending, setPending] = useState(false)

  async function handleRedeem(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = code.trim().toUpperCase()
    if (!trimmed) {
      showToast({ body: '请输入兑换码', type: 'error' })
      return
    }
    setPending(true)
    try {
      const res = await fetch('/membership/redeem', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: trimmed }),
      })
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean
        message?: string
        error?: string
      }
      if (!res.ok || !data.ok) {
        showToast({ body: data.error ?? '兑换失败，请检查兑换码', type: 'error' })
        return
      }
      showToast({ body: data.message ?? '兑换成功' })
      setCode('')
      router.refresh()
    } catch {
      showToast({ body: '网络错误，请稍后重试', type: 'error' })
    } finally {
      setPending(false)
    }
  }

  return (
    <Dialog isOpen={open} onOpenChange={onOpenChange} width={440}>
      <Layout
        header={
          <DialogHeader
            title="积分与账单"
            subtitle="全站功能统一按 AI 积分计费。输入兑换码即可充值，明细见「积分与账单」页。"
            onOpenChange={onOpenChange}
            endContent={
              <div className="flex items-center gap-1.5 rounded-xl border bg-muted/40 px-3 py-1.5 text-xs">
                <Coins className="size-3.5 text-primary" />
                <span className="font-medium tabular-nums">
                  {credits.toLocaleString('zh-CN')} 积分
                </span>
              </div>
            }
          />
        }
        content={
          <LayoutContent padding={5}>
            <div className="flex flex-col gap-4">
              <form onSubmit={handleRedeem} className="flex flex-col gap-2 sm:flex-row">
                <TextInput
                  label={'兑换码'}
                  isLabelHidden
                  ref={inputRef}
                  hasAutoFocus
                  value={code}
                  onChange={(v) => setCode(v.toUpperCase())}
                  placeholder="输入兑换码（如 FMKJ-XXXX-XXXX）"
                  isDisabled={pending}
                  controlClassName="font-mono tracking-wider uppercase"
                />
                <Button
                  type="submit"
                  isDisabled={pending}
                  className="shrink-0"
                  isLoading={pending}
                  icon={<Gift />}
                  label="立即兑换"
                />
              </form>

              <Button
                variant="ghost"
                size="sm"
                className="justify-start text-xs text-muted-foreground hover:text-foreground"
                href="/membership"
                as={Link}
                icon={<ArrowRight />}
                label="打开积分与账单"
              />
            </div>
          </LayoutContent>
        }
      />
    </Dialog>
  )
}
