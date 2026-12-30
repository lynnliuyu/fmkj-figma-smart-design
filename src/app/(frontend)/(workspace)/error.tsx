'use client'

import { useEffect } from 'react'
import Link from 'next/link'

/**
 * 工作区路由级错误边界（Issue #845 P0）：
 * 捕获工作区内未处理的服务端或渲染异常，提供中文友好提示、「重试」与「返回首页」，
 * 杜绝白屏或裸露 React 错误码。
 */
export default function WorkspaceError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    console.error('[workspace-error]', error)
  }, [error])

  return (
    <section
      data-slot="workspace-error-boundary"
      role="alert"
      className="mx-auto flex min-h-[calc(100svh-10rem)] w-full max-w-lg flex-col items-center justify-center px-6 py-16 text-center"
    >
      <div className="w-full rounded-2xl border border-border/80 bg-card p-8 shadow-sm">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          页面加载出现了一点问题
        </h1>
        <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">
          已保存的项目数据不受影响。你可以先点击重试；如果仍无法打开，请返回首页继续使用。
        </p>
        {error.digest ? (
          <p className="mt-3 font-mono text-xs text-muted-foreground/80">
            参考编号：{error.digest}
          </p>
        ) : null}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex h-10 cursor-pointer items-center justify-center rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            重试
          </button>
          <Link
            href="/home"
            className="inline-flex h-10 items-center justify-center rounded-full border border-border bg-background px-5 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          >
            返回首页
          </Link>
        </div>
      </div>
    </section>
  )
}
