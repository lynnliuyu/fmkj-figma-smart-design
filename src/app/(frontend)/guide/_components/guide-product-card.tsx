'use client'

import { Layers } from 'lucide-react'

import { ProductBuyLinks } from '@/components/product-buy-links'
import { ProductThumb } from '@/components/product-thumb'
import { PRICE_PENDING_LABEL } from '@/lib/product-display'
import { yuan } from '@/lib/quotes'

import type { GuidePublicProduct } from '../_lib/guide-products'

export function GuideProductCard({ item }: { item: GuidePublicProduct }) {
  const hasBuyAction = item.hasJdLink || item.hasTaobaoUrl || item.hasTaobaoTpwd
  return (
    <article
      data-slot="guide-product-card"
      data-product-id={item.id}
      className="flex flex-col justify-between gap-3 rounded-xl border border-border/80 bg-card p-3.5 transition-colors hover:border-foreground/25"
    >
      <div className="flex items-start gap-3">
        {item.imageUrl ? (
          <ProductThumb
            src={item.imageUrl}
            alt={item.name}
            size={96}
            loading="lazy"
            className="size-14 shrink-0 rounded-lg"
          />
        ) : (
          <span
            aria-hidden
            className="flex size-14 shrink-0 items-center justify-center rounded-lg border border-border/70 bg-muted/50 text-muted-foreground"
          >
            <Layers className="size-5 opacity-70" />
          </span>
        )}
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {item.brandName ? (
              <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">
                {item.brandName}
              </span>
            ) : null}
            <span className="text-[11px] text-muted-foreground">{item.deviceTypeName}</span>
          </div>
          <h4 className="line-clamp-2 text-sm leading-snug font-medium text-foreground">
            {item.name}
          </h4>
          {item.platforms.length > 0 ? (
            <p className="truncate text-[11px] text-muted-foreground">
              生态：{item.platforms.join(' · ')}
            </p>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5">
        <div className="flex items-baseline gap-1 tabular-nums">
          {item.price !== null ? (
            <>
              <span className="text-sm font-semibold text-foreground">{yuan(item.price)}</span>
              <span className="text-[11px] text-muted-foreground">/ {item.unit}</span>
            </>
          ) : (
            <span className="text-xs font-medium text-muted-foreground">{PRICE_PENDING_LABEL}</span>
          )}
        </div>
        {hasBuyAction ? (
          <ProductBuyLinks
            productId={item.id}
            productName={item.name}
            hasJd={item.hasJdLink}
            hasTaobaoUrl={item.hasTaobaoUrl}
            hasTaobaoTpwd={item.hasTaobaoTpwd}
            size="sm"
          />
        ) : (
          <span className="text-[11px] text-muted-foreground">在售参考型号</span>
        )}
      </div>
    </article>
  )
}
