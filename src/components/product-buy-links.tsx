'use client'

import { useEffect, useRef, useState } from 'react'
import { Check, Copy, ExternalLink, Loader2 } from 'lucide-react'

import { cn } from '@/lib/utils'

export type ProductBuyLinksProps = {
  productId: string
  productName: string
  hasJd?: boolean
  hasTaobaoUrl?: boolean
  hasTaobaoTpwd?: boolean
  /** xs: 外引线卡片与紧凑列表；sm: 预算清单与方案明细 */
  size?: 'xs' | 'sm'
  /** 打印导出 PDF 时隐藏电商按钮 */
  printHidden?: boolean
  className?: string
}

/**
 * 克制、优雅的同域电商直达按钮组（Issue #786）：
 * - 京东走同域 `/go/p/[id]`（服务端 `no-referrer` + `*.jd.com` 白名单 302 跳转）；
 * - 淘宝链接走同域 `/go/p/[id]/tb`（服务端 `no-referrer` + 淘宝/天猫域名白名单 302 跳转）；
 * - 淘口令按需请求 `/go/p/[id]/tb-tpwd` 后写入剪贴板（绝不在页面 HTML/props 序列化任何原始口令或私密链接）；
 * - 未配置任何链接时返回 `null`，不渲染灰掉或假按钮。
 */
export function ProductBuyLinks({
  productId,
  productName,
  hasJd = false,
  hasTaobaoUrl = false,
  hasTaobaoTpwd = false,
  size = 'sm',
  printHidden = false,
  className,
}: ProductBuyLinksProps) {
  const [copyState, setCopyState] = useState<'idle' | 'loading' | 'copied' | 'error'>('idle')
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) clearTimeout(timerRef.current)
    }
  }, [])

  if (!productId || (!hasJd && !hasTaobaoUrl && !hasTaobaoTpwd)) return null

  const pillClass =
    size === 'xs'
      ? 'inline-flex shrink-0 items-center gap-0.5 rounded-md border border-border/80 bg-subtle/80 px-1.5 py-0.5 text-[10px] leading-3.5 font-medium transition-colors'
      : 'inline-flex shrink-0 items-center gap-1 rounded-md border border-border bg-subtle/75 px-2 py-0.5 text-[11px] leading-4 font-medium transition-colors'

  async function handleCopyCode(e: React.MouseEvent) {
    e.preventDefault()
    e.stopPropagation()
    if (copyState === 'loading') return
    setCopyState('loading')
    try {
      const res = await fetch(`/go/p/${encodeURIComponent(productId)}/tb-tpwd`, {
        cache: 'no-store',
      })
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean
        tpwd?: string
      } | null
      if (!res.ok || !data?.ok || !data.tpwd) {
        setCopyState('error')
      } else {
        if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(data.tpwd)
        } else if (typeof document !== 'undefined') {
          const el = document.createElement('textarea')
          el.value = data.tpwd
          el.setAttribute('readonly', '')
          el.style.position = 'fixed'
          el.style.opacity = '0'
          document.body.appendChild(el)
          el.select()
          document.execCommand('copy')
          el.remove()
        }
        setCopyState('copied')
      }
    } catch {
      setCopyState('error')
    }
    if (timerRef.current !== null) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      setCopyState('idle')
    }, 2400)
  }

  return (
    <span
      data-slot="product-buy-links"
      className={cn(
        'inline-flex flex-wrap items-center gap-1',
        printHidden && 'print:hidden',
        className,
      )}
    >
      {hasJd ? (
        <a
          href={`/go/p/${productId}`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`去京东买 ${productName}`}
          data-slot="buy-jd-link"
          onClick={(e) => e.stopPropagation()}
          className={cn(
            pillClass,
            'text-[#0051A8] hover:border-[#0051A8]/35 hover:bg-[#0051A8]/8 dark:text-[#66B0FF] dark:hover:bg-[#66B0FF]/12',
          )}
        >
          <span>去京东买</span>
          <ExternalLink className={size === 'xs' ? 'size-2.5' : 'size-3'} aria-hidden />
        </a>
      ) : null}

      {hasTaobaoUrl ? (
        <a
          href={`/go/p/${productId}/tb`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`去淘宝买 ${productName}`}
          data-slot="buy-tb-link"
          onClick={(e) => e.stopPropagation()}
          className={cn(
            pillClass,
            'text-[#C44D00] hover:border-[#C44D00]/35 hover:bg-[#C44D00]/8 dark:text-[#FF9452] dark:hover:bg-[#FF9452]/12',
          )}
        >
          <span>去淘宝买</span>
          <ExternalLink className={size === 'xs' ? 'size-2.5' : 'size-3'} aria-hidden />
        </a>
      ) : null}

      {hasTaobaoTpwd ? (
        <button
          type="button"
          aria-label={`复制 ${productName} 淘口令`}
          data-slot="buy-tb-tpwd-btn"
          onClick={(e) => void handleCopyCode(e)}
          className={cn(
            pillClass,
            'cursor-pointer text-[#C44D00] hover:border-[#C44D00]/35 hover:bg-[#C44D00]/8 dark:text-[#FF9452] dark:hover:bg-[#FF9452]/12',
          )}
        >
          {copyState === 'loading' ? (
            <Loader2 className={cn(size === 'xs' ? 'size-2.5' : 'size-3', 'animate-spin')} />
          ) : copyState === 'copied' ? (
            <Check className={cn(size === 'xs' ? 'size-2.5' : 'size-3', 'text-success')} />
          ) : (
            <Copy className={size === 'xs' ? 'size-2.5' : 'size-3'} aria-hidden />
          )}
          <span>
            {copyState === 'copied'
              ? '已复制口令'
              : copyState === 'error'
                ? '口令暂不可用'
                : hasTaobaoUrl
                  ? '复制口令'
                  : '去淘宝买（复制口令）'}
          </span>
        </button>
      ) : null}
    </span>
  )
}
