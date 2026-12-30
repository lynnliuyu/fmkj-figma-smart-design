'use client'

import { useEffect } from 'react'

import './(frontend)/styles.css'

/**
 * 全站根级错误边界（Issue #845 P0）：
 * 兜底根布局异常，必须独立输出 html/body，并提供「重试」与「返回首页」。
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    console.error('[global-error]', error)
  }, [error])

  return (
    <html lang="zh-CN">
      <body className="bg-background text-foreground antialiased">
        <main
          data-slot="global-error-boundary"
          role="alert"
          className="mx-auto flex min-h-svh w-full max-w-lg flex-col items-center justify-center px-6 py-16 text-center"
        >
          <div className="w-full rounded-2xl border border-border/80 bg-card p-8 shadow-sm">
            <h1 className="text-xl font-semibold tracking-tight text-foreground">
              应用暂时遇到了一点问题
            </h1>
            <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">
              请放心，已保存的数据不会丢失。你可以先重试当前页面，或返回首页重新开始。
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
                className="inline-flex h-10 cursor-pointer items-center justify-center rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                重试
              </button>
              <a
                href="/home"
                className="inline-flex h-10 items-center justify-center rounded-full border border-border bg-background px-5 text-sm font-medium text-foreground transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                返回首页
              </a>
            </div>
          </div>
        </main>
      </body>
    </html>
  )
}
