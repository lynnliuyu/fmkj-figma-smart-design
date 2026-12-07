'use client'

import { ExternalLink, FileSpreadsheet, Lock, ShoppingBag, SlidersHorizontal } from 'lucide-react'

import { ProductThumb } from '@/components/product-thumb'
import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { deviceTypeLabel } from '@/lib/device-types'
import type { ExpressQuoteView } from '@/lib/express-plan'

export type DesktopProActionKind = 'points' | 'quote' | 'export'

export function ExpressQuotePanel({
  quote,
  onOpenDesktopPro,
}: {
  quote: ExpressQuoteView | null
  onOpenDesktopPro: (action: DesktopProActionKind) => void
}) {
  if (!quote) {
    return (
      <div
        data-slot="express-quote-empty"
        className="rounded-2xl border border-border bg-card p-6 text-center text-sm text-muted-foreground"
      >
        报价单尚未生成完成，请等待上方流水线完成或点击重试。
      </div>
    )
  }

  const isOwner = quote.role === 'owner'

  return (
    <section
      data-slot="express-quote-panel"
      aria-labelledby="express-quote-title"
      className="rounded-2xl border border-border bg-card text-card-foreground"
    >
      {/* 报价单顶部身份说明与总额 */}
      <div className="flex flex-col gap-4 border-b border-border/80 p-5 sm:flex-row sm:items-end sm:justify-between sm:p-6">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant={isOwner ? 'success' : 'neutral'}
              label={isOwner ? '业主参考报价单' : '集成商待定价清单'}
            />
            <span className="text-xs text-muted-foreground tabular-nums">
              共 {quote.items.length} 类型号 · {quote.items.reduce((s, i) => s + i.quantity, 0)}{' '}
              件设备
            </span>
            {quote.pendingSelectionCount > 0 ? (
              <Badge variant="warning" label={`${quote.pendingSelectionCount} 个点位待选型`} />
            ) : null}
          </div>
          <h2 id="express-quote-title" className="text-xl font-semibold tracking-tight">
            {quote.title}
          </h2>
          {quote.notes ? <p className="text-xs text-muted-foreground">{quote.notes}</p> : null}
        </div>

        <div className="flex flex-col items-start gap-1 sm:items-end">
          <span className="text-xs text-muted-foreground">
            {isOwner ? '设备参考预算合计' : '方案报价总额'}
          </span>
          <span
            data-slot="express-quote-total"
            className="text-2xl font-semibold tracking-tight text-foreground tabular-nums sm:text-3xl"
          >
            {quote.totalLabel}
          </span>
          {!isOwner ? (
            <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
              <Lock className="size-3" />
              集成商模式不披露零售参考价与京东购买入口
            </span>
          ) : null}
        </div>
      </div>

      {/* 桌面端表格 + 移动端卡片双适配（防窄屏横向挤压溢出） */}
      {quote.items.length === 0 ? (
        <div className="p-8 text-center text-sm text-muted-foreground">
          暂未匹配到设备明细，可前往桌面专业版补充选型与清单。
        </div>
      ) : (
        <>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-border/70 bg-muted/35 text-xs text-muted-foreground">
                  <th className="px-6 py-3 font-medium">设备与型号</th>
                  <th className="px-4 py-3 font-medium">分类</th>
                  <th className="px-4 py-3 text-right font-medium">数量</th>
                  <th className="px-4 py-3 text-right font-medium">
                    {isOwner ? '参考单价' : '单价'}
                  </th>
                  <th className="px-4 py-3 text-right font-medium">
                    {isOwner ? '参考小计' : '小计'}
                  </th>
                  {isOwner ? <th className="px-6 py-3 text-right font-medium">电商详情</th> : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {quote.items.map((item, idx) => (
                  <tr
                    key={`${item.productId ?? item.sku ?? idx}`}
                    data-slot="express-quote-row"
                    className="hover:bg-muted/20"
                  >
                    <td className="px-6 py-3.5">
                      <div className="flex items-center gap-3">
                        <ProductThumb
                          src={item.imageUrl}
                          alt={item.name}
                          className="size-11"
                          size={96}
                        />
                        <div className="min-w-0">
                          <p className="truncate font-medium text-foreground">{item.name}</p>
                          <p className="truncate font-mono text-xs text-muted-foreground">
                            {item.sku || '标准型号'}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-muted-foreground">
                      {item.deviceType ? deviceTypeLabel(item.deviceType) : '智能设备'}
                    </td>
                    <td className="px-4 py-3.5 text-right font-medium tabular-nums">
                      {item.quantity} {item.unit}
                    </td>
                    <td className="px-4 py-3.5 text-right tabular-nums">
                      {isOwner ? item.priceLabel : '待定价'}
                    </td>
                    <td className="px-4 py-3.5 text-right font-medium tabular-nums">
                      {isOwner && item.subtotal !== null
                        ? `¥${item.subtotal.toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                        : '待定价'}
                    </td>
                    {isOwner ? (
                      <td className="px-6 py-3.5 text-right">
                        {item.hasJdLink && item.jdRedirectPath ? (
                          <a
                            href={item.jdRedirectPath}
                            target="_blank"
                            rel="noopener noreferrer"
                            data-slot="express-jd-link"
                            className="inline-flex items-center gap-1 rounded-full border border-border bg-background px-3 py-1 text-xs font-medium text-foreground transition-colors hover:border-primary/50 hover:text-primary"
                          >
                            <ShoppingBag className="size-3.5" />
                            <span>去 jd.com 看同款</span>
                            <ExternalLink className="size-3 opacity-70" />
                          </a>
                        ) : (
                          <span className="text-xs text-muted-foreground">—</span>
                        )}
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* 390px 手机端卡片列表 */}
          <ul className="divide-y divide-border/70 md:hidden">
            {quote.items.map((item, idx) => (
              <li
                key={`mobile-${item.productId ?? item.sku ?? idx}`}
                className="flex flex-col gap-3 p-4"
              >
                <div className="flex items-start gap-3">
                  <ProductThumb src={item.imageUrl} alt={item.name} className="size-12" size={96} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-foreground">{item.name}</p>
                    <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
                      {item.deviceType ? `${deviceTypeLabel(item.deviceType)} · ` : ''}
                      {item.sku}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-muted-foreground tabular-nums">
                    数量：{item.quantity} {item.unit}
                  </span>
                  <span className="font-semibold text-foreground tabular-nums">
                    {isOwner
                      ? `${item.priceLabel} / 小计 ¥${(item.subtotal ?? 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
                      : '价格：待定价'}
                  </span>
                </div>
                {isOwner && item.hasJdLink && item.jdRedirectPath ? (
                  <a
                    href={item.jdRedirectPath}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-slot="express-jd-link-mobile"
                    className="inline-flex w-fit items-center gap-1 rounded-full border border-border bg-background px-3 py-1.5 text-xs font-medium text-foreground"
                  >
                    <ShoppingBag className="size-3.5" />
                    <span>去 jd.com 看同款详情</span>
                    <ExternalLink className="size-3 opacity-70" />
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
        </>
      )}

      {/* 底部桌面专业版引导栏 */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/80 bg-muted/25 px-5 py-4 sm:px-6">
        <p className="text-xs text-muted-foreground">
          {isOwner
            ? '以上单价仅供参考。如需微调开关点位、更换型号或导出正式提案 PDF，请前往专业版桌面端。'
            : '单价列已按集成商工作规范留空。请在 Eevee 专业版桌面端中核价、调毛利并导出正式报价单与施工合同。'}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="secondary"
            icon={<SlidersHorizontal />}
            onClick={() => onOpenDesktopPro('quote')}
            label="修改商品与定价"
          />
          <Button
            size="sm"
            variant="secondary"
            icon={<FileSpreadsheet />}
            onClick={() => onOpenDesktopPro('export')}
            label="导出正式方案与合同"
          />
        </div>
      </div>
    </section>
  )
}
