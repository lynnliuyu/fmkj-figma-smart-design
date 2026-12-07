'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { RefreshCw } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useToast } from '@astryxdesign/core/Toast'

import type { CatalogProduct } from '@/lib/cached-data'

type SyncApiResponse =
  | {
      ok: true
      product: CatalogProduct
      synced: {
        jdItemId: string | null
        imageUpdated: boolean
        affiliateUrlSaved: boolean
        priceSynced: boolean
        priceHint: string | null
      }
    }
  | { ok: false; error?: string }

/**
 * 仅系统管理员可见：京东联盟一键同步面板（动态加载，绝不进入普通成员页面树）。
 */
export function AdminJdSyncPanel({
  product,
  onSynced,
}: {
  product: CatalogProduct
  onSynced: (product: CatalogProduct) => void
}) {
  const router = useRouter()
  const showToast = useToast()
  const [pending, startTransition] = useTransition()
  const [input, setInput] = useState('')
  const [marketPrice, setMarketPrice] = useState(
    typeof product.marketPrice === 'number' ? String(product.marketPrice) : '',
  )
  const [overwriteImage, setOverwriteImage] = useState(!product.image)
  const [error, setError] = useState<string | null>(null)
  const [hint, setHint] = useState<string | null>(null)

  const handleSync = (event: React.FormEvent) => {
    event.preventDefault()
    setError(null)
    setHint(null)
    startTransition(async () => {
      try {
        const res = await fetch(`/api/admin/products/${encodeURIComponent(product.id)}/jd-sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            input: input.trim(),
            marketPrice: marketPrice.trim() === '' ? undefined : Number(marketPrice.trim()),
            overwriteImage,
          }),
        })
        const data = (await res.json().catch(() => null)) as SyncApiResponse | null
        if (!res.ok || !data || !data.ok) {
          setError(data && 'error' in data && data.error ? data.error : '同步失败，请稍后重试')
          return
        }
        onSynced(data.product)
        if (typeof data.product.marketPrice === 'number') {
          setMarketPrice(String(data.product.marketPrice))
        }
        const statusMsg = data.synced.priceSynced
          ? '已同步高清主图、私有跳转与最新参考价（未改对外售价）'
          : (data.synced.priceHint ?? '已同步主图与跳转链接')
        setHint(statusMsg)
        showToast({ body: '京东商品同步完成，列表已更新' })
        router.refresh()
      } catch {
        setError('网络异常，未能连接同步接口')
      }
    })
  }

  return (
    <details
      className="rounded-lg border border-dashed border-border bg-subtle/40 p-3"
      data-slot="admin-jd-sync"
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-foreground [&::-webkit-details-marker]:hidden">
        <span>京东联盟同步（仅管理员）</span>
        <span className="text-[11px] font-normal text-muted-foreground">点击展开配置</span>
      </summary>

      <form onSubmit={handleSync} className="mt-3 flex flex-col gap-3">
        <TextInput
          label="联盟链接或 itemId"
          value={input}
          onChange={setInput}
          placeholder="https://jingfen.jd.com/detail/... 或 u.jd.com/... 或 itemId"
          hasClear
        />

        <TextInput
          label="参考价（元，选填）"
          isOptional
          value={marketPrice}
          onChange={setMarketPrice}
          inputMode="decimal"
          placeholder="价格接口未开通时可手填参考价；绝不改写对外售价"
          hasClear
        />

        <CheckboxInput
          label="覆盖现有主图（重新拉取高清图落盘）"
          value={overwriteImage}
          onChange={setOverwriteImage}
        />

        {error ? (
          <p
            role="alert"
            className="rounded-md bg-destructive/10 px-2.5 py-2 text-xs text-destructive"
          >
            {error}
          </p>
        ) : null}

        {hint ? (
          <p
            role="status"
            className="rounded-md bg-muted px-2.5 py-2 text-xs text-muted-foreground"
          >
            {hint}
          </p>
        ) : null}

        <div className="flex justify-end">
          <Button
            type="submit"
            variant="secondary"
            size="sm"
            icon={<RefreshCw className={pending ? 'animate-spin' : undefined} />}
            label="一键同步主图与链接"
            isLoading={pending}
            isDisabled={pending}
          />
        </div>
      </form>
    </details>
  )
}
