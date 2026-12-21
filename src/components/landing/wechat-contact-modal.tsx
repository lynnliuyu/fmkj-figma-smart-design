'use client'

import Link from 'next/link'
import { ShieldCheck, X } from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { Dialog } from '@astryxdesign/core/Dialog'
import { IconButton } from '@astryxdesign/core/IconButton'
import { WECHAT_CONTACT_NAME, WECHAT_CONTACT_QR_URL } from '@/components/wechat-contact-dialog'
import { MINI_APP_CODE_URL } from '@/lib/mini-app-code'

export type WechatContactModalVariant = 'contact' | 'expert'

/**
 * 公开页共用的「微信咨询 / 小程序同步 / ¥20 专家 1 对 1 审方案」轻弹窗（Issue #809）。
 * 同时呈现「智能玩家-L宇」个人微信二维码与繁梦空间微信小程序码，零裁切、纯白底板确保暗色模式可扫。
 */
export function WechatContactModal({
  open,
  onOpenChange,
  variant = 'contact',
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  variant?: WechatContactModalVariant
}) {
  if (!open) return null
  const isExpert = variant === 'expert'
  const title = isExpert ? '专家 1 对 1 专属审方案改报价' : '微信咨询 · 小程序同步'
  const badgeLabel = isExpert ? '¥20 / 次' : '免费咨询'
  const description = isExpert
    ? '每套房的梁位、吊顶高度与生活动线各有不同。扫码添加「智能玩家-L宇」，发送你的户型图或只读方案链接，获取点位复核与配单建议。'
    : '扫码添加「智能玩家-L宇」咨询方案与安装合作，或打开繁梦空间微信小程序随时同步查看你的 2D 点位图与实时报价。'

  return (
    <Dialog
      isOpen={open}
      onOpenChange={onOpenChange}
      aria-label={isExpert ? '¥20 专家 1 对 1 审方案改报价' : '微信咨询与微信小程序'}
      width="min(94vw, 520px)"
      padding={0}
    >
      <div
        data-slot="wechat-contact-modal"
        data-variant={variant}
        className="bg-card text-card-foreground"
      >
        <div className="flex items-center justify-between gap-3 border-b border-border/70 px-5 py-4">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold text-foreground">{title}</h3>
            <Badge variant="neutral" label={badgeLabel} />
          </div>
          <IconButton
            size="sm"
            variant="ghost"
            label="关闭弹窗"
            icon={<X />}
            onClick={() => onOpenChange(false)}
          />
        </div>
        <div className="space-y-4 p-5 text-xs">
          <p className="rounded-xl bg-muted/35 p-3.5 leading-relaxed text-muted-foreground">
            {description}
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col items-center gap-2 rounded-xl bg-muted/30 p-3.5 text-center ring-1 ring-border/70">
              <p className="font-medium text-foreground">加微信：{WECHAT_CONTACT_NAME}</p>
              <div className="flex aspect-square w-36 items-center justify-center overflow-hidden rounded-lg bg-white p-1.5 ring-1 ring-border/60">
                {/* eslint-disable-next-line @next/next/no-img-element -- 静态本地二维码原图，保证弹窗内零裁切高清可扫 */}
                <img
                  src={WECHAT_CONTACT_QR_URL}
                  alt={`微信二维码（${WECHAT_CONTACT_NAME}）`}
                  width={888}
                  height={1131}
                  className="max-h-full max-w-full object-contain"
                />
              </div>
              <p className="text-[11px] text-muted-foreground">方案把关 · 定制合作 · 技术答疑</p>
            </div>
            <div className="flex flex-col items-center gap-2 rounded-xl bg-muted/30 p-3.5 text-center ring-1 ring-border/70">
              <p className="font-medium text-foreground">繁梦空间微信小程序</p>
              <div className="flex aspect-square w-36 items-center justify-center overflow-hidden rounded-lg bg-white p-1.5 ring-1 ring-border/60">
                {/* eslint-disable-next-line @next/next/no-img-element -- 静态本地小程序码原图，保证弹窗内零裁切高清可扫 */}
                <img
                  src={MINI_APP_CODE_URL}
                  alt="繁梦空间微信小程序码"
                  width={430}
                  height={430}
                  className="max-h-full max-w-full object-contain"
                />
              </div>
              <p className="text-[11px] text-muted-foreground">手机端同步看图 · 报价 · 分享</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <ShieldCheck className="size-3.5 text-primary" />
              登录后可一键开启只读方案链接发给顾问
            </span>
            <Button
              as={Link}
              href="/express"
              variant="primary"
              size="sm"
              label="开始创作我家方案"
              onClick={() => onOpenChange(false)}
            />
          </div>
        </div>
      </div>
    </Dialog>
  )
}
