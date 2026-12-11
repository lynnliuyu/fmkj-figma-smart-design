'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { AlertCircle, ChevronLeft, Loader2, RotateCw } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'

import { createInstantDraftProject, type InstantCreateProjectResult } from '../actions'

let inFlightCreate: Promise<InstantCreateProjectResult> | null = null

function requestInstantCreate(): Promise<InstantCreateProjectResult> {
  if (!inFlightCreate) {
    inFlightCreate = createInstantDraftProject().finally(() => {
      inFlightCreate = null
    })
  }
  return inFlightCreate
}

/** 仅供单测清理模块内并发去重状态。 */
export function resetInstantProjectCreatorForTest() {
  inFlightCreate = null
}

/**
 * 零表单新建项目入口：挂载后立刻在后台创建未命名草稿项目并跳转至点位图编辑器。
 * 通过模块级并发去重 Promise（叠加服务端按用户去重），防止 React StrictMode 双挂载或双击重复建单。
 */
export function InstantProjectCreator() {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  const retry = useCallback(() => {
    setError(null)
    setAttempt((n) => n + 1)
  }, [])

  useEffect(() => {
    let cancelled = false
    void requestInstantCreate().then((res) => {
      if (cancelled) return
      if (res.ok) {
        router.replace(`/projects/${res.id}/point-map`)
        return
      }
      if (res.unauthenticated) {
        router.replace('/login?next=%2Fprojects%2Fnew')
        return
      }
      setError(res.error || '创建项目失败，请稍后重试')
    })
    return () => {
      cancelled = true
    }
  }, [attempt, router])

  if (error) {
    return (
      <section
        aria-live="assertive"
        className="mx-auto flex min-h-[55dvh] max-w-md flex-col items-center justify-center gap-4 px-6 text-center"
      >
        <div className="flex size-11 items-center justify-center rounded-2xl bg-destructive/10 text-destructive-strong">
          <AlertCircle className="size-5" aria-hidden />
        </div>
        <div className="space-y-1">
          <h1 className="text-base font-semibold text-foreground">暂时无法新建项目</h1>
          <p className="text-sm text-muted-foreground">{error}</p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button
            variant="primary"
            size="sm"
            onClick={retry}
            icon={<RotateCw />}
            label="重新创建"
          />
          <Button
            variant="secondary"
            size="sm"
            href="/projects"
            icon={<ChevronLeft />}
            label="返回项目列表"
          />
        </div>
      </section>
    )
  }

  return (
    <section
      aria-live="polite"
      className="mx-auto flex min-h-[55dvh] max-w-sm flex-col items-center justify-center gap-3 px-6 text-center"
    >
      <Loader2 className="size-6 animate-spin text-muted-foreground" aria-hidden />
      <p className="text-sm font-medium text-foreground">正在进入点位图工作台…</p>
      <p className="text-xs text-muted-foreground">已自动创建草稿项目，无需预先填写信息</p>
    </section>
  )
}
