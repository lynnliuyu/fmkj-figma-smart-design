'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState, useTransition } from 'react'
import { RefreshCw, Save } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useToast } from '@astryxdesign/core/Toast'

import type { CatalogProduct } from '@/lib/cached-data'
import { formatStamp } from '@/lib/product-display'

type TbAdminGetResponse =
  | {
      ok: true
      tbItemId: string | null
      tbUrl: string | null
      tbTpwd: string | null
      tbSyncedAt: string | null
    }
  | { ok: false; error?: string }

type TbAdminPostResponse =
  | {
      ok: true
      product: CatalogProduct
      synced: {
        mode: 'manual' | 'top' | 'clear'
        tbItemId: string | null
        tbUrl: string | null
        tbTpwd: string | null
        tbSyncedAt: string | null
        imageUpdated: boolean
        marketPriceHint: number | null
      }
    }
  | { ok: false; error?: string }

/**
 * 仅系统管理员可见：淘宝商品与淘口令管理面板（动态加载，绝不进入普通成员页面树）。
 */
export function AdminTbSyncPanel({
  product,
  onSynced,
}: {
  product: CatalogProduct
  onSynced: (product: CatalogProduct) => void
}) {
  const router = useRouter()
  const showToast = useToast()
  const [pending, startTransition] = useTransition()
  const [expanded, setExpanded] = useState(false)
  const [loadedId, setLoadedId] = useState<string | null>(null)
  const [tbItemId, setTbItemId] = useState('')
  const [tbUrl, setTbUrl] = useState('')
  const [tbTpwd, setTbTpwd] = useState('')
  const [tbSyncedAt, setTbSyncedAt] = useState<string | null>(null)
  const [overwriteImage, setOverwriteImage] = useState(!product.image)
  const [error, setError] = useState<string | null>(null)
  const [hint, setHint] = useState<string | null>(null)

  useEffect(() => {
    setTbItemId('')
    setTbUrl('')
    setTbTpwd('')
    setTbSyncedAt(null)
    setLoadedId(null)
    setError(null)
    setHint(null)
    setOverwriteImage(!product.image)
  }, [product.id, product.image])

  useEffect(() => {
    if (!expanded || loadedId === product.id) return
    const controller = new AbortController()
    fetch(`/api/admin/products/${encodeURIComponent(product.id)}/tb-sync`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    })
      .then((r) => (r.ok ? (r.json() as Promise<TbAdminGetResponse>) : null))
      .then((data) => {
        if (!data || !data.ok) return
        setTbItemId(data.tbItemId ?? '')
        setTbUrl(data.tbUrl ?? '')
        setTbTpwd(data.tbTpwd ?? '')
        setTbSyncedAt(data.tbSyncedAt ?? null)
        setLoadedId(product.id)
      })
      .catch(() => undefined)
    return () => controller.abort()
  }, [expanded, loadedId, product.id])

  const submitSync = (mode: 'manual' | 'top') => {
    setError(null)
    setHint(null)
    startTransition(async () => {
      try {
        const res = await fetch(`/api/admin/products/${encodeURIComponent(product.id)}/tb-sync`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode,
            input: tbUrl.trim() || tbItemId.trim(),
            tbItemId: tbItemId.trim(),
            tbUrl: tbUrl.trim(),
            tbTpwd: tbTpwd.trim(),
            overwriteImage,
          }),
        })
        const data = (await res.json().catch(() => null)) as TbAdminPostResponse | null
        if (!res.ok || !data || !data.ok) {
          setError(data && 'error' in data && data.error ? data.error : '淘宝同步失败，请稍后重试')
          return
        }
        setTbItemId(data.synced.tbItemId ?? '')
        setTbUrl(data.synced.tbUrl ?? '')
        setTbTpwd(data.synced.tbTpwd ?? '')
        setTbSyncedAt(data.synced.tbSyncedAt ?? null)
        setLoadedId(product.id)
        onSynced(data.product)
        const msg =
          mode === 'manual'
            ? '已保存淘宝商品信息与淘口令（不影响对外售价）'
            : data.synced.marketPriceHint !== null
              ? `已生成淘口令；参考到手价 ¥${data.synced.marketPriceHint}（未改对外售价）`
              : '已调用淘宝联盟同步链接并生成淘口令'
        setHint(msg)
        showToast({ body: '淘宝信息已更新，业主端可按需复制口令' })
        router.refresh()
      } catch {
        setError('网络异常，未能连接淘宝同步接口')
      }
    })
  }

  return (
    <details
      className="rounded-lg border border-dashed border-border bg-subtle/40 p-3"
      data-slot="admin-tb-sync"
      open={expanded}
      onToggle={(e) => setExpanded(e.currentTarget.open)}
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-xs font-semibold text-foreground [&::-webkit-details-marker]:hidden">
        <span>淘宝与淘口令配置（仅管理员）</span>
        <span className="text-[11px] font-normal text-muted-foreground">点击展开配置</span>
      </summary>

      <div className="mt-3 flex flex-col gap-3">
        <TextInput
          label="淘宝/天猫商品 ID"
          isOptional
          value={tbItemId}
          onChange={setTbItemId}
          placeholder="纯数字 ID，或粘贴 item.taobao.com / detail.tmall.com 链接"
          hasClear
        />

        <TextInput
          label="淘宝商品 / 推广链接（白名单域名）"
          isOptional
          value={tbUrl}
          onChange={setTbUrl}
          placeholder="https://item.taobao.com/... / detail.tmall.com / s.click.taobao.com / uland.taobao.com / m.tb.cn"
          hasClear
        />

        <TextInput
          label="淘口令文本（￥xxxx￥）"
          isOptional
          value={tbTpwd}
          onChange={setTbTpwd}
          placeholder="手工粘贴 ￥xxxx￥，或填上方 ID/链接后点击一键生成"
          hasClear
        />

        <CheckboxInput
          label="调用接口同步时覆盖现有主图（仅 *.alicdn.com 白名单）"
          value={overwriteImage}
          onChange={setOverwriteImage}
        />

        {tbSyncedAt ? (
          <p className="text-[11px] text-muted-foreground tabular-nums">
            最近同步：{formatStamp(tbSyncedAt)}
          </p>
        ) : null}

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

        <div className="flex flex-wrap justify-end gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            icon={<Save />}
            label="保存手工口令"
            isDisabled={pending}
            onClick={() => submitSync('manual')}
          />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            icon={<RefreshCw className={pending ? 'animate-spin' : undefined} />}
            label="接口生成口令"
            isLoading={pending}
            isDisabled={pending}
            onClick={() => submitSync('top')}
          />
        </div>
      </div>
    </details>
  )
}
