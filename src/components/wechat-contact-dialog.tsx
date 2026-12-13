'use client'

import { QrCode } from 'lucide-react'

import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { Layout, LayoutContent } from '@astryxdesign/core/Layout'

export const WECHAT_CONTACT_QR_URL = '/brand/wechat-contact-qr.jpg'
export const WECHAT_CONTACT_NAME = '智能玩家-L宇'

/**
 * 工作台「微信联系 · 客服交流」居中模态弹窗：
 * 复用 Astryx Dialog（自动支持 Esc 与点遮罩关闭，浅深色双主题适配），
 * 二维码底板固定纯白以确保暗色模式下同样清晰可扫。
 */
export function WechatContactDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  return (
    <Dialog isOpen={open} onOpenChange={onOpenChange} width={400}>
      <Layout
        header={
          <DialogHeader
            title="微信联系 · 客服交流"
            subtitle={`扫码添加「${WECHAT_CONTACT_NAME}」，获取技术支持、使用答疑与商务合作`}
            onOpenChange={onOpenChange}
            endContent={
              <span
                aria-hidden
                className="inline-flex size-8 items-center justify-center rounded-xl border border-border bg-muted/50 text-foreground"
              >
                <QrCode className="size-4" />
              </span>
            }
          />
        }
        content={
          <LayoutContent padding={5}>
            <div
              data-slot="wechat-contact-dialog-body"
              className="flex flex-col items-center gap-4 text-center"
            >
              <div className="overflow-hidden rounded-2xl border border-border bg-white p-3 shadow-xs">
                {/* eslint-disable-next-line @next/next/no-img-element -- 静态本地二维码原图，保证弹窗内零裁切高清可扫 */}
                <img
                  src={WECHAT_CONTACT_QR_URL}
                  alt={`微信联系二维码 · ${WECHAT_CONTACT_NAME}`}
                  width={888}
                  height={1131}
                  className="h-auto w-56 rounded-lg object-contain sm:w-64"
                />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold text-foreground">{WECHAT_CONTACT_NAME}</p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  打开微信扫一扫添加好友 · 技术支持 / 方案交流 / 商务合作
                </p>
              </div>
            </div>
          </LayoutContent>
        }
      />
    </Dialog>
  )
}
