/**
 * 透明设备预算清单页（Issue #885）：
 * - 移除 `网页端可直达京东/淘宝，打印自动隐藏按钮` 系统说明词；
 * - 每行左侧挂载 `32×32` 浅灰底圆角产品实图缩略图；
 * - 使用 `cleanOwnerProductName` 去重品牌前缀与多余淘宝爬虫括号，完整原名保留 `title` tooltip；
 * - 极简建筑画册轻细横线表格，告别 Excel 格子感。
 */
import { ProductBuyLinks } from '@/components/product-buy-links'
import { cn } from '@/lib/utils'

import { money, type DeckFee, type DeckItem } from '../deck/model'
import { amountFont, type DeckCtx } from '../deck/parts'
import { OwnerChapterHeader, OwnerProductThumb, OwnerSlide } from './chrome'
import { cleanOwnerProductName, OWNER_ANCHORS } from './label-utils'
import type { OwnerDeckModel } from './model'

export type OwnerBudgetRow = { kind: 'item'; item: DeckItem } | { kind: 'fee'; fee: DeckFee }

export function OwnerBudgetPage({
  ctx,
  model,
  rows,
  part,
  isFirstBudget = false,
  isLast,
  no,
  total,
}: {
  ctx: DeckCtx
  model: OwnerDeckModel
  rows: OwnerBudgetRow[]
  part: string
  isFirstBudget?: boolean
  isLast: boolean
  no: number
  total: number
}) {
  const { deck } = model
  const pendingCount = deck.items.filter((i) => i.pending).length

  return (
    <OwnerSlide
      anchorId={isFirstBudget ? OWNER_ANCHORS.budget : undefined}
      model={model}
      chapterLabel={`透明设备预算清单${part}`}
      no={no}
      total={total}
      name={`透明设备预算清单${part}`}
    >
      <OwnerChapterHeader
        no={no}
        title={`透明设备预算清单${part}`}
        subtitle="按本屋实有启用设备汇总 · 公开零售参考价"
        meta={`${deck.items.length + deck.fees.length} 项明细`}
      />

      <div
        className="flex min-h-0 flex-1 flex-col gap-[16px] overflow-hidden"
        data-slot="owner-budget-page"
      >
        <div className="overflow-hidden rounded-[14px] border border-[#e5e7eb] bg-white px-[22px] py-[8px]">
          {rows.length > 0 ? (
            <table className="w-full table-fixed border-collapse text-left">
              <thead>
                <tr className="border-b border-[#e5e7eb] text-[11px] font-medium tracking-[0.04em] text-[#64748b]">
                  <th className="w-[62px] py-[10px]">编号</th>
                  <th className="w-[116px] py-[10px]">品类</th>
                  <th className="w-[566px] py-[10px]">设备与参考型号</th>
                  <th className="w-[180px] py-[10px]">所在空间</th>
                  <th className="w-[82px] py-[10px] text-right">数量</th>
                  <th className="w-[134px] py-[10px] text-right">单价</th>
                  <th className="w-[144px] py-[10px] text-right">小计</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#f1f5f9]">
                {rows.map((r) => {
                  if (r.kind === 'fee') {
                    return (
                      <tr key={r.fee.ref} className="h-[48px] bg-[#fafafa]/70 text-[12.5px]">
                        <td className="doc-latin text-[#64748b] tabular-nums">{r.fee.ref}</td>
                        <td className="text-[#64748b]">服务费用</td>
                        <td className="font-medium text-[#111318]">{r.fee.name}</td>
                        <td className="text-[#64748b]">全屋</td>
                        <td className="doc-latin text-right text-[#64748b] tabular-nums">1项</td>
                        <td className="doc-latin text-right text-[#64748b] tabular-nums">
                          ¥{money(r.fee.amount)}
                        </td>
                        <td className="doc-latin text-right font-medium text-[#111318] tabular-nums">
                          ¥{money(r.fee.amount)}
                        </td>
                      </tr>
                    )
                  }

                  const item = r.item
                  const meta = model.budgetMetaByRef[item.ref]
                  const hasNamed = Boolean(
                    item.sku || (item.name && !item.name.endsWith('（待选型）')),
                  )
                  const cleaned = cleanOwnerProductName({
                    name: item.name,
                    shortName: meta?.shortName,
                    brand: item.brand,
                    pending: !hasNamed,
                  })
                  const canBuy = Boolean(
                    item.productId && (item.hasJdLink || item.hasTaobaoUrl || item.hasTaobaoTpwd),
                  )

                  return (
                    <tr key={item.ref} className="h-[48px] text-[12.5px]">
                      <td className="doc-latin text-[11.5px] text-[#64748b] tabular-nums">
                        {item.ref}
                      </td>
                      <td className="truncate pr-[8px] font-medium text-[#334155]">
                        {item.typeName}
                      </td>
                      <td className="pr-[14px]">
                        <div className="flex min-w-0 items-center gap-[10px]">
                          <OwnerProductThumb
                            imageUrl={meta?.imageUrl}
                            deviceType={item.deviceType}
                            alt={cleaned.displayName}
                          />
                          <span
                            className={cn(
                              'min-w-0 truncate',
                              !hasNamed ? 'text-[#94a3b8]' : 'text-[#111318]',
                            )}
                            title={cleaned.rawTitle}
                          >
                            {cleaned.displayName}
                          </span>
                          {canBuy && item.productId ? (
                            <ProductBuyLinks
                              productId={item.productId}
                              productName={cleaned.displayName}
                              hasJd={item.hasJdLink}
                              hasTaobaoUrl={item.hasTaobaoUrl}
                              hasTaobaoTpwd={item.hasTaobaoTpwd}
                              size="xs"
                              printHidden
                            />
                          ) : null}
                        </div>
                      </td>
                      <td className="truncate pr-[8px] text-[11.5px] text-[#64748b]">
                        {item.rooms.length <= 2
                          ? item.rooms.join('、') || '—'
                          : `${item.rooms[0]}等${item.rooms.length}处`}
                      </td>
                      <td className="doc-latin text-right text-[#475569] tabular-nums">
                        {item.count}
                        {item.unit}
                      </td>
                      <td className="doc-latin text-right text-[#64748b] tabular-nums">
                        {item.pending ? '—' : `¥${money(item.price)}`}
                      </td>
                      <td
                        className={cn(
                          'doc-latin text-right tabular-nums',
                          item.pending
                            ? 'font-medium text-[#64748b]'
                            : 'font-semibold text-[#111318]',
                        )}
                      >
                        {item.pending ? '待定价' : `¥${money(item.subtotal)}`}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          ) : (
            <p className="py-[32px] text-center text-[13px] text-[#64748b]">
              当前暂无已启用设备，完成点位布置后将自动生成预算明细。
            </p>
          )}
        </div>

        {isLast ? (
          <div className="mt-auto grid grid-cols-[minmax(0,1fr)_356px] gap-[20px]">
            <div className="rounded-[12px] border border-[#e5e7eb] bg-[#fafafa] px-[22px] py-[16px]">
              <p className="text-[12.5px] font-semibold text-[#111318]">费用说明与不含项</p>
              <p className="mt-[6px] text-[11.5px] leading-[1.68] text-[#64748b]">
                {deck.exclusionText}
              </p>
              {pendingCount > 0 ? (
                <p className="mt-[5px] text-[11px] font-medium text-[#475569]">
                  清单另含 {pendingCount} 项待选型/待定价设备，尚未计入总价；¥0.00 项为随方案配置。
                </p>
              ) : null}
            </div>
            <div className="flex flex-col justify-center rounded-[12px] border border-[#e5e7eb] border-t-2 border-t-[#111318] bg-white px-[24px] py-[16px]">
              <div className="flex items-baseline justify-between text-[12px] text-[#64748b]">
                <span>设备小计</span>
                <span className="doc-latin tabular-nums">¥{money(deck.deviceTotal)}</span>
              </div>
              {deck.fees.length > 0 ? (
                <div className="mt-[5px] flex items-baseline justify-between text-[12px] text-[#64748b]">
                  <span>附加服务</span>
                  <span className="doc-latin tabular-nums">¥{money(deck.serviceTotal)}</span>
                </div>
              ) : null}
              {deck.discount > 0 ? (
                <div className="mt-[5px] flex items-baseline justify-between text-[12px] text-[#64748b]">
                  <span>优惠</span>
                  <span className="doc-latin tabular-nums">-¥{money(deck.discount)}</span>
                </div>
              ) : null}
              <div className="mt-[10px] flex items-baseline justify-between border-t border-[#e5e7eb] pt-[10px]">
                <span className="text-[13px] font-semibold text-[#111318]">合计参考总价</span>
                <span
                  className={cn(
                    amountFont(ctx),
                    'text-[28px] leading-none font-light text-[#111318] tabular-nums',
                  )}
                >
                  {model.allPendingZero ? '待定价' : `¥${money(deck.finalAmount)}`}
                </span>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </OwnerSlide>
  )
}
