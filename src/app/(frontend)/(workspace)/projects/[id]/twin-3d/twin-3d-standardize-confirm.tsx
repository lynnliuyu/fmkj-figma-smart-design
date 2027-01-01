'use client'

import { Coins, Loader2, ShieldCheck, Sparkles } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { Layout, LayoutContent } from '@astryxdesign/core/Layout'
import { AiTaskProgressCard } from '@/components/ai-task-progress'

import { ModalErrorAlert } from '../point-map/auth-expired-alert'

export interface Twin3dStandardizeConfirmDialogProps {
  projectId: string
  isOpen: boolean
  onOpenChange: (open: boolean) => void
  sheetName: string | null
  credits: number
  standardizeCost: number
  generateCost: number
  standardizing: boolean
  generating: boolean
  readOnly: boolean
  error: string | null
  authExpired: boolean
  onConfirm: () => void
  onSkipStandardizeFallback: () => void
}

/**
 * 户型底图「规范复刻」确认弹窗（纯受控组件，负责积分说明、异常降级跳过入口与进度反馈）。
 */
export function Twin3dStandardizeConfirmDialog({
  projectId,
  isOpen,
  onOpenChange,
  sheetName,
  credits,
  standardizeCost,
  generateCost,
  standardizing,
  generating,
  readOnly,
  error,
  authExpired,
  onConfirm,
  onSkipStandardizeFallback,
}: Twin3dStandardizeConfirmDialogProps) {
  const handleSafeOpenChange = (open: boolean) => {
    if (!standardizing) onOpenChange(open)
  }

  return (
    <Dialog isOpen={isOpen} onOpenChange={handleSafeOpenChange} width={460}>
      <Layout
        header={
          <DialogHeader
            title="请先规范复刻底图"
            subtitle={`将「${sheetName || '户型图'}」转为标准白底图（保留原图）`}
            onOpenChange={handleSafeOpenChange}
            endContent={
              <div className="flex items-center gap-1.5 rounded-xl border bg-muted/40 px-3 py-1.5 text-xs">
                <Coins className="size-3.5 text-primary" />
                <span className="font-medium tabular-nums">
                  余额 {credits.toLocaleString('zh-CN')} 积分
                </span>
              </div>
            }
          />
        }
        content={
          <LayoutContent padding={5}>
            <div data-slot="twin3d-standardize-confirm-dialog" className="space-y-4 text-sm">
              <div className="space-y-1.5 rounded-xl border border-border bg-muted/30 p-3 text-xs text-muted-foreground">
                <div className="flex items-center gap-2 font-medium text-foreground">
                  <Coins className="size-4 shrink-0 text-primary" />
                  <span>
                    {standardizeCost <= 0 ? (
                      <>
                        首单免费体验（<strong className="text-primary">0 积分</strong>），第 2 次起
                        2 积分 / 次
                      </>
                    ) : (
                      <>
                        消耗 <strong className="tabular-nums">{standardizeCost} 积分</strong>
                        ，完成后解锁 3D 生成（{generateCost} 积分）
                      </>
                    )}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <ShieldCheck className="size-4 shrink-0 text-success" />
                  <span>
                    {standardizeCost <= 0
                      ? '失败不扣次数 · 原图完整保留可随时切换'
                      : `失败自动全额退还 ${standardizeCost} 积分 · 原图保留可随时切换`}
                  </span>
                </div>
              </div>

              {error ? (
                <div className="space-y-2.5">
                  <ModalErrorAlert
                    dataSlot="twin3d-standardize-error"
                    message={error}
                    requiresRelogin={authExpired}
                    fallbackPath={`/projects/${projectId}/twin-3d`}
                    showIcon
                    className="border-destructive/40 bg-destructive/10"
                  />
                  {!authExpired && !readOnly ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-muted/40 px-3.5 py-2.5 text-xs text-foreground">
                      <span>服务波动？也可直接基于原图继续：</span>
                      <Button
                        variant="secondary"
                        size="sm"
                        data-slot="twin3d-modal-skip-standardize-fallback"
                        isDisabled={standardizing || generating}
                        onClick={onSkipStandardizeFallback}
                        label="跳过规范复刻，直接基于原图继续"
                      />
                    </div>
                  ) : null}
                </div>
              ) : null}

              <AiTaskProgressCard
                task="standardize"
                active={standardizing}
                dataSlot="twin3d-standardizing-status"
                detailNote="完成后自动同步标准白底图并解锁 3D 生成"
              />

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                {credits < standardizeCost ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    href="/membership"
                    label="前往积分与账单充值"
                  />
                ) : null}
                {!readOnly && !(error && !authExpired) ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    data-slot="twin3d-modal-footer-skip-standardize"
                    isDisabled={standardizing || generating}
                    onClick={onSkipStandardizeFallback}
                    label="跳过规范复刻，直接基于原图继续"
                  />
                ) : null}
                <Button
                  variant="secondary"
                  size="sm"
                  href={`/projects/${projectId}/point-map?action=standardize`}
                  label="去 2D 点位图复刻"
                />
                <Button
                  variant="ghost"
                  size="sm"
                  isDisabled={standardizing}
                  onClick={() => onOpenChange(false)}
                  label="取消"
                />
                <Button
                  variant="primary"
                  size="sm"
                  data-slot="twin3d-confirm-standardize"
                  isDisabled={readOnly || standardizing}
                  onClick={onConfirm}
                  icon={standardizing ? <Loader2 className="animate-spin" /> : <Sparkles />}
                  label={
                    standardizing
                      ? '正在复刻底图…'
                      : standardizeCost <= 0
                        ? '确认规范复刻（首单免费 · 0 积分）'
                        : `确认规范复刻（扣 ${standardizeCost} 积分）`
                  }
                />
              </div>
            </div>
          </LayoutContent>
        }
      />
    </Dialog>
  )
}
