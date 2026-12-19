'use client'

import Image from 'next/image'
import { Box, ExternalLink, X } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { deviceTypeOf } from '@/lib/device-types'
import type { EeveePointPayload, EeveeProjectTwinPayload } from '@/lib/twin3d-payload'
import { cn } from '@/lib/utils'

import { Twin3dPointsAuditSummary } from './twin-3d-points-audit-summary'

export function Twin3dPointsDrawer({
  projectId,
  floorName,
  isFinalized,
  defaultQuoteId,
  payload,
  points,
  areaNameById,
  selectedPointId,
  selectedPoint,
  onSelectPoint,
  onClose,
}: {
  projectId: string
  floorName?: string | null
  isFinalized: boolean
  defaultQuoteId?: string | null
  payload?: EeveeProjectTwinPayload | null
  points: readonly EeveePointPayload[]
  areaNameById: ReadonlyMap<string, string>
  selectedPointId: string | null
  selectedPoint: EeveePointPayload | null
  onSelectPoint: (pointId: string) => void
  onClose: () => void
}) {
  return (
    <aside
      data-slot="twin3d-points-drawer"
      data-theme-surface="obsidian-glass"
      aria-label="项目点位联动浮层"
      className="fixed top-14 right-4 bottom-20 z-50 flex w-[min(21rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl border border-white/12 bg-neutral-950/82 text-neutral-100 shadow-2xl backdrop-blur-2xl"
    >
      <div className="flex items-start justify-between gap-2 border-b border-white/10 px-4 py-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-white">
            {floorName ? `${floorName} · ` : ''}设备点位联动（{points.length}）
          </p>
          <p className="mt-0.5 text-xs text-neutral-400">
            {isFinalized
              ? '已按定稿报价锁定，如需调整请先修改点位图与报价单'
              : '与 2D 点位图单源同步 · 点击联动 3D 特写'}
          </p>
        </div>
        <button
          type="button"
          data-slot="twin3d-points-drawer-close"
          aria-label="关闭点位浮层"
          onClick={onClose}
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-neutral-400 transition-colors hover:bg-white/10 hover:text-white"
        >
          <X className="size-4" />
        </button>
      </div>

      <Twin3dPointsAuditSummary
        projectId={projectId}
        payload={payload}
        selectedPointId={selectedPointId}
        onSelectPoint={onSelectPoint}
      />

      {selectedPoint ? (
        <div
          data-slot="twin3d-selected-product-card"
          className="border-b border-white/10 bg-white/5 p-3.5 text-xs"
        >
          <div className="flex items-start gap-2.5">
            {selectedPoint.productImageUrl ? (
              <Image
                src={selectedPoint.productImageUrl}
                alt={selectedPoint.productName || selectedPoint.code}
                width={48}
                height={48}
                className="size-12 shrink-0 rounded-lg border border-white/15 bg-white/95 object-cover"
              />
            ) : (
              <div className="grid size-12 shrink-0 place-items-center rounded-lg border border-white/12 bg-white/5 text-neutral-400">
                <Box className="size-5" />
              </div>
            )}
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="flex items-center gap-1.5">
                <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-sky-300 ring-1 ring-sky-400/30">
                  {selectedPoint.code || '点位'}
                </span>
                <span className="truncate font-medium text-white">
                  {deviceTypeOf(selectedPoint.deviceType)?.name ?? '智能设备'}
                </span>
              </div>
              <p className="truncate font-medium text-neutral-100">
                {selectedPoint.productName
                  ? `${selectedPoint.brandName ? `${selectedPoint.brandName} · ` : ''}${selectedPoint.productName}`
                  : '待在报价单选配型号'}
              </p>
              {selectedPoint.productModel ? (
                <p className="truncate font-mono text-[11px] text-neutral-400">
                  型号：{selectedPoint.productModel}
                </p>
              ) : null}
            </div>
          </div>

          <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-neutral-400">
            <span>
              {selectedPoint.areaId ? (areaNameById.get(selectedPoint.areaId) ?? '全屋') : '全屋'}
              {typeof selectedPoint.quoteQty === 'number' && selectedPoint.quoteQty > 0
                ? ` · 方案共 ${selectedPoint.quoteQty} 件`
                : ''}
            </span>
            <span className="font-semibold tabular-nums text-white">
              {typeof selectedPoint.unitPrice === 'number' ? `¥${selectedPoint.unitPrice}` : '—'}
            </span>
          </div>

          <div className="mt-2.5">
            <Button
              variant="secondary"
              size="sm"
              data-slot="twin3d-jump-to-quote"
              className="w-full justify-center border-white/15 bg-white/10 text-white hover:bg-white/15"
              href={
                (selectedPoint.quoteId ?? defaultQuoteId)
                  ? `/projects/${projectId}/quotes/${selectedPoint.quoteId ?? defaultQuoteId}`
                  : `/projects/${projectId}/quotes`
              }
              icon={<ExternalLink />}
              label={
                (selectedPoint.quoteId ?? defaultQuoteId)
                  ? '跳转到报价单对应条目'
                  : '查看项目报价单'
              }
            />
          </div>
        </div>
      ) : null}

      <div className="min-h-0 flex-1 divide-y divide-white/8 overflow-y-auto p-2">
        {points.length === 0 ? (
          <p className="px-3 py-8 text-center text-xs text-neutral-400">
            2D 点位图暂无已布置设备点位。可先在点位图中布点后再回到此处联动预览。
          </p>
        ) : (
          points.map((pt) => {
            const selected = selectedPointId === pt.id
            const typeLabel = deviceTypeOf(pt.deviceType)?.name ?? '智能设备'
            const areaLabel = pt.areaId ? areaNameById.get(pt.areaId) : null
            return (
              <button
                key={pt.id}
                type="button"
                data-point-id={pt.id}
                data-selected={selected ? 'true' : 'false'}
                onClick={() => onSelectPoint(pt.id)}
                className={cn(
                  'flex w-full items-start justify-between gap-2 rounded-lg px-3 py-2.5 text-left transition-colors',
                  selected ? 'bg-sky-500/15 ring-1 ring-sky-400/50' : 'hover:bg-white/8',
                )}
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-1.5">
                    <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[11px] font-medium text-neutral-100">
                      {pt.code || '设备'}
                    </span>
                    <span className="truncate text-xs font-medium text-white">{typeLabel}</span>
                  </div>
                  <p className="truncate text-xs text-neutral-300">
                    {pt.productName
                      ? `${pt.brandName ? `${pt.brandName} · ` : ''}${pt.productName}`
                      : '待选型'}
                  </p>
                  <p className="truncate text-[11px] text-neutral-400">
                    {[
                      areaLabel,
                      pt.productModel ? pt.productModel : null,
                      typeof pt.quoteQty === 'number' && pt.quoteQty > 0
                        ? `方案共 ${pt.quoteQty} 件`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ') || '全屋点位'}
                  </p>
                </div>
                <span className="shrink-0 text-xs font-medium tabular-nums text-neutral-100">
                  {typeof pt.unitPrice === 'number' ? `¥${pt.unitPrice}` : '—'}
                </span>
              </button>
            )
          })
        )}
      </div>
    </aside>
  )
}
