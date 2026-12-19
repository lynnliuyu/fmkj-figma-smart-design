'use client'

import { AlertTriangle, CheckCircle2, Coins, Loader2, ShieldCheck, Sparkles } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { Layout, LayoutContent } from '@astryxdesign/core/Layout'
import { AiTaskProgressCard } from '@/components/ai-task-progress'

import { ModalErrorAlert } from '../point-map/auth-expired-alert'

export interface Twin3dGenerateConfirmDialogProps {
  projectId: string
  isOpen: boolean
  onOpenChange: (open: boolean) => void
  mode: 'create' | 'regenerate'
  sheetName: string | null
  isStandardized: boolean
  allowOriginalFallback: boolean
  credits: number
  generateCost: number
  generating: boolean
  readOnly: boolean
  error: string | null
  authExpired: boolean
  onConfirm: () => void
}

/**
 * 3D 空间生成 / 重新生成确认弹窗（纯受控组件，负责展示 30 积分预扣、失败全额退还承诺、余额告警与进度）。
 */
export function Twin3dGenerateConfirmDialog({
  projectId,
  isOpen,
  onOpenChange,
  mode,
  sheetName,
  isStandardized,
  allowOriginalFallback,
  credits,
  generateCost,
  generating,
  readOnly,
  error,
  authExpired,
  onConfirm,
}: Twin3dGenerateConfirmDialogProps) {
  const handleSafeOpenChange = (open: boolean) => {
    if (!generating) onOpenChange(open)
  }

  return (
    <Dialog isOpen={isOpen} onOpenChange={handleSafeOpenChange} width={480}>
      <Layout
        header={
          <DialogHeader
            title={mode === 'regenerate' ? '确认重新生成 3D 空间' : '确认生成本项目 3D 空间'}
            subtitle={`基于「${sheetName || '本项目户型图'}」${allowOriginalFallback && !isStandardized ? '（基于原图直建）' : '（已规范复刻）'}AI 重建真实墙体、门窗与房间布局`}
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
            <div data-slot="twin3d-generate-confirm-dialog" className="space-y-4 text-sm">
              <div className="space-y-2 rounded-xl border border-border bg-muted/30 p-3.5 text-xs leading-relaxed text-muted-foreground">
                <div className="flex items-start gap-2 font-medium text-foreground">
                  <Coins className="mt-0.5 size-4 shrink-0 text-primary" />
                  <span>
                    本次操作将消耗 <strong className="tabular-nums">{generateCost} 积分</strong>
                    （从当前账户余额预扣）
                  </span>
                </div>
                <div className="flex items-start gap-2">
                  <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" />
                  <span>
                    <strong>失败自动全额退还：</strong>
                    若视觉识别超时、解析异常或几何校验未通过，系统将自动全额退还 {generateCost}{' '}
                    积分，原项目数据保持不变。
                  </span>
                </div>
                <div className="flex items-start gap-2">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />
                  <span>
                    <strong>后续使用 0 扣费：</strong>
                    生成完成后，反复查看 3D 模型、切换 2D/3D、保存 2K
                    渲染图与业主分享漫游均不额外扣费；智能点位与报价始终与 2D 点位图单源同步。
                  </span>
                </div>
              </div>

              {allowOriginalFallback && !isStandardized ? (
                <div
                  data-slot="twin3d-original-fallback-notice"
                  className="flex items-start gap-2 rounded-xl border border-warning/40 bg-warning/10 px-3.5 py-2.5 text-xs text-foreground"
                >
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
                  <span>
                    已选择跳过规范复刻，将直接基于原图重建 3D
                    空间；原图保留不覆盖，生成失败仍将全额退还 {generateCost} 积分。
                  </span>
                </div>
              ) : null}

              {credits < generateCost ? (
                <div
                  data-slot="twin3d-insufficient-credits-warning"
                  className="flex items-start gap-2.5 rounded-xl border border-destructive/40 bg-destructive/5 px-3.5 py-2.5 text-xs text-destructive"
                >
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                  <div className="space-y-1">
                    <p className="font-medium">
                      当前余额 {credits} 积分，不足本次所需 {generateCost} 积分
                    </p>
                    <p className="text-muted-foreground">
                      可前往「积分与账单」充值兑换码后再生成。
                    </p>
                  </div>
                </div>
              ) : null}

              {error ? (
                <ModalErrorAlert
                  dataSlot="twin3d-generate-error"
                  message={error}
                  requiresRelogin={authExpired}
                  fallbackPath={`/projects/${projectId}/twin-3d`}
                  className="rounded-xl px-3.5 py-2.5"
                />
              ) : null}

              <AiTaskProgressCard
                task="twin-3d"
                active={generating}
                dataSlot="twin3d-generating-status"
                detailNote={`大图约需 1–3 分钟；生成完成后将自动进入 3D 空间，失败会全额退还 ${generateCost} 积分。`}
              />

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                {credits < generateCost ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    href="/membership"
                    label="前往积分与账单充值"
                  />
                ) : null}
                <Button
                  variant="ghost"
                  size="sm"
                  isDisabled={generating}
                  onClick={() => onOpenChange(false)}
                  label="取消"
                />
                <Button
                  variant="primary"
                  size="sm"
                  data-slot="twin3d-confirm-generate"
                  isDisabled={readOnly || generating}
                  onClick={onConfirm}
                  icon={generating ? <Loader2 className="animate-spin" /> : <Sparkles />}
                  label={generating ? '正在生成 3D…' : `确认生成（扣 ${generateCost} 积分）`}
                />
              </div>
            </div>
          </LayoutContent>
        }
      />
    </Dialog>
  )
}
