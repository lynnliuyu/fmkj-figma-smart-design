'use client'

import Image from 'next/image'
import { AlertTriangle, ArrowLeft, Box, Coins, Lock, Sparkles } from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { WORKBENCH_PAGE_CLASS } from '@/components/page-header'
import { formatStandardizeCostLabel } from '@/lib/floorplan-backdrop'

import type { FloorplanPreviewSummary } from './twin-3d-workspace'

export function Twin3dEmptyState({
  projectId,
  projectName,
  preview,
  needsStandardize,
  isStandardized,
  readOnly,
  archived,
  credits,
  standardizeCost,
  generateCost,
  standardizing,
  generating,
  onOpenStandardize,
  onOpenGenerate,
  onSkipStandardizeGenerate,
  floorSwitcher,
  modals,
}: {
  projectId: string
  projectName: string
  preview: FloorplanPreviewSummary
  needsStandardize: boolean
  isStandardized: boolean
  readOnly: boolean
  archived: boolean
  credits: number
  standardizeCost: number
  generateCost: number
  standardizing: boolean
  generating: boolean
  onOpenStandardize: () => void
  onOpenGenerate: () => void
  onSkipStandardizeGenerate?: () => void
  floorSwitcher?: React.ReactNode
  modals: React.ReactNode
}) {
  return (
    <div className={WORKBENCH_PAGE_CLASS}>
      {modals}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            href={`/projects/${projectId}/point-map`}
            icon={<ArrowLeft />}
            label="返回 2D 点位图"
          />
          {floorSwitcher}
        </div>
        <div className="flex items-center gap-2">
          <Badge
            variant="neutral"
            icon={<Coins className="size-3" />}
            label={`余额 ${credits.toLocaleString('zh-CN')} 积分`}
          />
          {readOnly ? (
            <Badge variant="neutral" label={archived ? '已归档只读' : '只读权限'} />
          ) : null}
        </div>
      </div>

      <div
        data-slot="twin3d-empty-real-generate"
        className="rounded-2xl border border-border bg-card p-6 sm:p-8"
      >
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-center">
          <div className="space-y-4">
            <div className="inline-flex items-center gap-2 rounded-full border border-border bg-muted/40 px-3 py-1 text-xs font-medium text-muted-foreground">
              <Box className="size-3.5 text-primary" />
              <span>
                2D 手动布点、避坑体检与预算永久免费 · 首单规范复刻 + 首次 3D 免费体验（
                {generateCost} 积分）· 第 2 次 3D 起 ¥9.9 / 次
              </span>
            </div>
            <h2 className="text-lg font-semibold tracking-tight sm:text-xl">
              {needsStandardize
                ? `${projectName} · 请先完成底图「规范复刻」再生成 3D`
                : preview.hasSheet
                  ? `${projectName} · 准备就绪，点击生成真实 3D 空间`
                  : '请先在 2D 点位图上传户型图'}
            </h2>
            <p className="text-sm leading-relaxed text-muted-foreground">
              {needsStandardize
                ? `当前图纸「${preview.sheetName || '户型平面图'}」尚未经过繁梦建筑白底「规范复刻」。需先消除拍照畸变、水印与杂乱标尺，再执行 3D 识图建模，确保墙体准确且避免误扣 ${generateCost} 积分。`
                : preview.hasSheet
                  ? `系统将依据当前项目已规范复刻的「${preview.sheetName || '户型平面图'}」及 ${preview.areaCount} 个房间区域，识别真实墙体、门窗洞口与纯白模家具。3D 空间仅用于呈现户型立体结构，${preview.pointCount} 个智能设备点位与报价继续由 2D 点位图和产品库单源实时驱动。`
                  : '当前项目尚未上传真实户型底图（未上传时不会消耗积分）。请先前往 2D 点位图上传户型图并完成「规范复刻」，再回到此处点击生成本项目 3D 空间。'}
            </p>

            {needsStandardize ? (
              <div
                data-slot="twin3d-standardize-required-banner"
                className="space-y-2 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3.5 text-xs text-foreground"
              >
                <p className="flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="size-3.5 shrink-0 text-warning" />
                  <span>
                    生成 3D 前置要求：必须先完成底图「规范复刻（
                    {formatStandardizeCostLabel(standardizeCost)}）」
                  </span>
                </p>
                <ol className="list-decimal space-y-1 pl-4 text-muted-foreground">
                  <li>
                    {standardizeCost <= 0
                      ? '前往 2D 点位图（或点击下方「就地一键规范复刻」）免费体验首单规范复刻（0 积分，不消耗你的 30 积分 3D 额度），将原始图纸洗净为标准建筑白底图；'
                      : `前往 2D 点位图（或点击下方「就地一键规范复刻」）消耗 ${standardizeCost} 积分，将原始图纸洗净为标准建筑白底图；`}
                  </li>
                  <li>
                    复刻通过后本页立即解锁「生成本项目 3D 空间（{generateCost}{' '}
                    积分）」，未复刻前绝不会扣 {generateCost} 积分。
                  </li>
                </ol>
              </div>
            ) : (
              <div className="space-y-1 rounded-xl border border-border/80 bg-muted/25 px-4 py-3 text-xs text-muted-foreground">
                <p className="font-medium text-foreground">
                  生成本项目 3D 空间（消耗 {generateCost} 积分 · 首单新用户免费体验，第 2 次起 ¥9.9
                  / 次）
                </p>
                <p>
                  失败或校验未通过自动全额退还 {generateCost} 积分；生成成功后再次查看、2D⇄3D
                  切换、保存 2K 图与分享给家人/电工均 0 扣费。
                </p>
              </div>
            )}

            {preview.areaNames.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {preview.areaNames.slice(0, 8).map((areaName) => (
                  <Badge key={areaName} variant="neutral" label={areaName} />
                ))}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              {needsStandardize ? (
                <>
                  <Button
                    variant="primary"
                    size="sm"
                    data-slot="twin3d-goto-point-map"
                    href={`/projects/${projectId}/point-map?action=standardize`}
                    label={`去点位图完成规范复刻（${formatStandardizeCostLabel(standardizeCost)}）→`}
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    data-slot="twin3d-standardize-button"
                    isDisabled={readOnly || standardizing}
                    isLoading={standardizing}
                    onClick={onOpenStandardize}
                    icon={<Sparkles />}
                    label={`就地一键规范复刻（${formatStandardizeCostLabel(standardizeCost)}）`}
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    data-slot="twin3d-generate-button"
                    data-standardized="false"
                    isDisabled
                    icon={<Lock />}
                    label={`生成 3D 空间（需先完成规范复刻）`}
                  />
                  {onSkipStandardizeGenerate ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      data-slot="twin3d-skip-standardize-fallback"
                      isDisabled={readOnly || generating || standardizing || !preview.hasSheet}
                      onClick={onSkipStandardizeGenerate}
                      label={`跳过规范复刻，直接基于原图继续（${generateCost} 积分）`}
                    />
                  ) : null}
                </>
              ) : (
                <>
                  <Button
                    variant="primary"
                    size="sm"
                    data-slot="twin3d-generate-button"
                    data-standardized={isStandardized ? 'true' : 'false'}
                    isDisabled={readOnly || generating || !preview.hasSheet}
                    isLoading={generating}
                    onClick={onOpenGenerate}
                    icon={<Sparkles />}
                    label={`生成本项目 3D 空间（消耗 ${generateCost} 积分）`}
                  />
                  <Button
                    variant={preview.hasSheet ? 'secondary' : 'primary'}
                    size="sm"
                    data-slot="twin3d-goto-point-map"
                    href={`/projects/${projectId}/point-map`}
                    label={preview.hasSheet ? '回到 2D 点位图' : '去 2D 点位图上传户型图'}
                  />
                </>
              )}
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-border bg-muted/20 p-3">
            {preview.hasSheet && preview.imageUrl ? (
              <div className="space-y-2">
                <div className="relative aspect-3/2 w-full overflow-hidden rounded-lg border border-border/70 bg-white">
                  <Image
                    src={preview.imageUrl}
                    alt={`${projectName} 户型图预览`}
                    fill
                    sizes="(max-width: 1024px) 100vw, 45vw"
                    className="object-contain"
                    unoptimized={preview.imageUrl.startsWith('data:')}
                  />
                </div>
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span className="truncate font-medium text-foreground">
                    {preview.sheetName || '项目户型图纸'}
                  </span>
                  <span className="shrink-0 tabular-nums">
                    {preview.areaCount} 房间 · {preview.pointCount} 点位
                  </span>
                </div>
              </div>
            ) : (
              <div className="grid aspect-3/2 place-items-center rounded-lg border border-dashed border-border p-6 text-center text-xs text-muted-foreground">
                <div className="space-y-2">
                  <Box className="mx-auto size-8 text-muted-foreground/60" />
                  <p className="font-medium text-foreground">尚未上传真实户型图</p>
                  <p>请先到 2D 点位图上传平面图，此按钮未启用且不会扣费</p>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
