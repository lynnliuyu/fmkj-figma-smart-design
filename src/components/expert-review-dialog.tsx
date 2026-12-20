'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, Copy, Link2, MessageCircle, ShieldCheck, Sparkles, X } from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { Dialog } from '@astryxdesign/core/Dialog'
import { IconButton } from '@astryxdesign/core/IconButton'
import { useToast } from '@astryxdesign/core/Toast'
import { cn } from '@/lib/utils'

export type ExpertReviewEntryProps = {
  projectId: string
  projectName?: string
  shareToken?: string | null
  shareEnabled?: boolean
  editable?: boolean
  /** button: 工具栏紧凑入口；banner: 页面内克制引导条 */
  variant?: 'button' | 'banner'
  className?: string
}

/**
 * 「¥20 专家 1 对 1 专属审方案改报价」私域转化入口与弹窗（Issue #786）：
 * - 克制融入方案页、我家总览页与预算清单页，绝不弹霸屏广告；
 * - 弹窗按需挂载，内含服务说明、老板微信二维码（智能玩家-L宇）、小程序码与一键复制只读分享链接；
 * - 若分享链接未开启且当前用户有权限，一键点击通过 `/api/projects/[id]/share-link` 开启只读链接并复制
 *   （严格沿用现有脱敏规则，0 泄露成本底价）。
 */
export function ExpertReviewEntry({
  projectId,
  projectName,
  shareToken = null,
  shareEnabled = true,
  editable = true,
  variant = 'banner',
  className,
}: ExpertReviewEntryProps) {
  const showToast = useToast()
  const [open, setOpen] = useState(false)
  const [token, setToken] = useState<string | null>(shareToken)
  const [enabled, setEnabled] = useState<boolean>(Boolean(shareToken) && shareEnabled)
  const [copied, setCopied] = useState(false)
  const [enabling, setEnabling] = useState(false)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    setToken(shareToken)
    setEnabled(Boolean(shareToken) && shareEnabled)
  }, [shareToken, shareEnabled])

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current)
    }
  }, [])

  const sharePath = token ? `/share/${token}` : null

  async function copyShareUrl(targetToken: string) {
    const fullUrl =
      typeof window !== 'undefined'
        ? `${window.location.origin}/share/${targetToken}`
        : `/share/${targetToken}`
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(fullUrl)
      } else if (typeof document !== 'undefined') {
        const el = document.createElement('textarea')
        el.value = fullUrl
        el.setAttribute('readonly', '')
        el.style.position = 'fixed'
        el.style.opacity = '0'
        document.body.appendChild(el)
        el.select()
        document.execCommand('copy')
        el.remove()
      }
      setCopied(true)
      showToast({ body: '已复制当前方案分享链接，加微信「智能玩家-L宇」直接发送即可' })
      if (timerRef.current !== null) clearTimeout(timerRef.current)
      timerRef.current = setTimeout(() => {
        timerRef.current = null
        setCopied(false)
      }, 2200)
    } catch {
      showToast({ body: `复制失败，请手动复制：${fullUrl}`, type: 'error' })
    }
  }

  async function handleCopyOrEnableLink() {
    if (token && enabled) {
      await copyShareUrl(token)
      return
    }
    if (!editable) {
      showToast({ body: '当前项目尚未开启分享链接，请联系项目创建者开启', type: 'error' })
      return
    }
    if (enabling) return
    setEnabling(true)
    try {
      const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/share-link`, {
        method: 'POST',
        cache: 'no-store',
      })
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean
        token?: string
        error?: string
      } | null
      if (!res.ok || !data?.ok || !data.token) {
        showToast({ body: data?.error || '开启分享链接失败，请稍后重试', type: 'error' })
        return
      }
      setToken(data.token)
      setEnabled(true)
      await copyShareUrl(data.token)
    } catch {
      showToast({ body: '网络异常，开启分享链接失败，请稍后重试', type: 'error' })
    } finally {
      setEnabling(false)
    }
  }

  return (
    <>
      {variant === 'button' ? (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          data-slot="expert-review-trigger"
          onClick={() => setOpen(true)}
          icon={<MessageCircle className="size-3.5 text-primary" />}
          label="¥20 专家审方案"
          className={className}
        />
      ) : (
        <div
          data-slot="expert-review-banner"
          className={cn(
            'flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-card px-4 py-3 text-sm text-card-foreground shadow-2xs ring-1 ring-border/80 sm:px-5',
            className,
          )}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Sparkles className="size-4" aria-hidden />
            </span>
            <div className="min-w-0">
              <p className="text-xs font-medium text-foreground sm:text-[13px]">
                拿不准适不适合我家？
                <span className="ml-1 font-semibold text-primary">
                  ¥20 找专属顾问 1 对 1 审方案改报价
                </span>
              </p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                逐间核对点位避坑、优化设备选型与预算，微调至你满意确认
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            data-slot="expert-review-trigger"
            onClick={() => setOpen(true)}
            icon={<MessageCircle className="size-3.5" />}
            label="预约 1 对 1 审方案"
          />
        </div>
      )}

      {open ? (
        <Dialog
          isOpen={open}
          onOpenChange={setOpen}
          aria-label="¥20 专家 1 对 1 专属审方案改报价"
          width="min(94vw, 540px)"
          padding={0}
        >
          <div
            data-slot="expert-review-dialog"
            className="flex flex-col bg-card text-card-foreground"
          >
            <div className="flex items-center justify-between gap-3 border-b border-border/70 px-5 py-4">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-semibold text-foreground">
                  专家 1 对 1 专属审方案改报价
                </h2>
                <Badge variant="neutral" label="¥20 / 次" />
              </div>
              <IconButton size="sm" label="关闭弹窗" icon={<X />} onClick={() => setOpen(false)} />
            </div>

            <div className="space-y-4 p-5 text-xs">
              <div className="space-y-1.5 rounded-xl bg-subtle/55 p-3.5 leading-relaxed ring-1 ring-border/70">
                <p className="font-medium text-foreground">
                  {projectName ? `针对「${projectName}」提供 1 对 1 专属审核：` : '服务内容说明：'}
                </p>
                <p className="text-muted-foreground">
                  ¥20 / 次 ·
                  专属审核你的点位布局、避坑隐患与设备预算报价，并协助微调方案与设备选型，直到你本人满意确认。
                </p>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col items-center gap-2 rounded-xl bg-muted/35 p-3.5 text-center ring-1 ring-border/70">
                  <p className="text-xs font-medium text-foreground">加微信：智能玩家-L宇</p>
                  <div className="flex size-36 items-center justify-center overflow-hidden rounded-lg bg-white p-1.5 ring-1 ring-border/60">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src="/brand/wechat-contact-qr.jpg"
                      alt="微信二维码（智能玩家-L宇）"
                      className="size-full object-contain"
                    />
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    扫码添加并发送下方方案链接，1 对 1 审方案
                  </p>
                </div>

                <div className="flex flex-col items-center gap-2 rounded-xl bg-muted/35 p-3.5 text-center ring-1 ring-border/70">
                  <p className="text-xs font-medium text-foreground">繁梦空间微信小程序</p>
                  <div className="flex size-36 items-center justify-center overflow-hidden rounded-lg bg-white p-1.5 ring-1 ring-border/60">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src="/brand/dreamstars-miniapp-code.jpg"
                      alt="繁梦空间微信小程序码"
                      className="size-full object-contain"
                    />
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    微信扫码打开小程序，手机随时转发当前方案
                  </p>
                </div>
              </div>

              <div className="space-y-2 rounded-xl bg-muted/40 p-3.5 ring-1 ring-border/70">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-foreground">当前项目只读分享链接</span>
                  <span className="text-[11px] text-muted-foreground">
                    {token && enabled ? '已开启 · 可直接转发' : '点击下方按钮自动开启并复制'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-lg bg-card px-2.5 py-1.5 ring-1 ring-border/70">
                    <Link2 className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="truncate font-mono text-[11px] text-foreground">
                      {sharePath && enabled ? sharePath : '暂未生成只读分享链接（点击一键生成）'}
                    </span>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    data-slot="expert-review-copy-link"
                    isDisabled={enabling}
                    isLoading={enabling}
                    onClick={() => void handleCopyOrEnableLink()}
                    icon={copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                    label={
                      copied
                        ? '已复制链接'
                        : token && enabled
                          ? '一键复制方案链接'
                          : '生成并复制分享链接'
                    }
                  />
                </div>
                <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                  <ShieldCheck className="size-3.5 shrink-0 text-success" />
                  <span>分享链接仅展示公开参考价与点位方案，严守隐私脱敏规则，可随时关闭。</span>
                </p>
              </div>
            </div>
          </div>
        </Dialog>
      ) : null}
    </>
  )
}
