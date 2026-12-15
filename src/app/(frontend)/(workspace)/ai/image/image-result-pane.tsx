'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { Download, Loader2 } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { cn } from '@/lib/utils'

export type AiImageBaseResult = {
  url: string
  width: number
  height: number
  cost: number
  balance: number | null
}

export function useAiImageTask<T extends AiImageBaseResult>(endpoint: string) {
  const [busy, setBusy] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<T | null>(null)

  useEffect(() => {
    if (!busy) return
    const t = setInterval(() => setElapsed((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [busy])

  const run = async (payload: Record<string, unknown>) => {
    if (busy) return
    setBusy(true)
    setElapsed(0)
    setError(null)
    setResult(null)
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const data = (await res.json().catch(() => null)) as
        | (T & { ok?: boolean; error?: string })
        | null
      if (!res.ok || !data?.ok) throw new Error(data?.error || '生成失败')
      setResult(data)
    } catch (e) {
      setError(e instanceof Error ? e.message : '生成失败，请稍后重试')
    } finally {
      setBusy(false)
    }
  }

  return { busy, elapsed, error, setError, result, setResult, run }
}

export function AiImageResultPane({
  busy,
  elapsed,
  error,
  result,
  onReset,
  className,
  imgAlt,
  imgClassName,
  metaLeft,
  busyTitle,
  busyHint,
  emptyIcon,
  emptyTitle,
  emptyHint,
}: {
  busy: boolean
  elapsed: number
  error: string | null
  result: AiImageBaseResult | null
  onReset: () => void
  className?: string
  imgAlt: string
  imgClassName: string
  metaLeft?: ReactNode
  busyTitle: string
  busyHint: string
  emptyIcon: ReactNode
  emptyTitle: string
  emptyHint: string
}) {
  return (
    <div className={cn('flex flex-col rounded-2xl border bg-muted/25 p-4', className)}>
      {busy ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 text-sm text-muted-foreground">
          <Loader2 className="size-7 animate-spin text-primary" />
          <p>{busyTitle.replace('{elapsed}', String(elapsed))}</p>
          <p className="text-xs">{busyHint}</p>
        </div>
      ) : result ? (
        <div className="flex h-full flex-col gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={result.url}
            alt={imgAlt}
            className={cn('w-full rounded-xl border bg-white object-contain', imgClassName)}
          />
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>{metaLeft ?? `${result.width}×${result.height}`}</span>
            <span>
              {result.balance != null ? `余额 ${result.balance} 积分` : `扣 ${result.cost} 积分`}
            </span>
          </div>
          <div className="flex gap-2">
            <Button
              size="sm"
              variant="secondary"
              className="gap-1.5"
              href={result.url}
              icon={<Download />}
              label="下载原图"
            />
            <Button size="sm" variant="ghost" onClick={onReset} label="再生成一张" />
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
          {emptyIcon}
          <p>{emptyTitle}</p>
          <p className="text-xs">{emptyHint}</p>
        </div>
      )}
      {error ? (
        <p className="mt-3 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}
