import type { Payload } from 'payload'

import { relId } from '@/lib/access'
import { canEditProject, type CollaboratorItem } from '@/lib/project-access'
import { ARCHIVED_MESSAGE, READONLY_COLLAB_MESSAGE } from '@/lib/project-guards'
import type { Project } from '@/payload-types'

export type WallClockBudget = {
  startedAt: number
  deadlineAt: number
  signal: AbortSignal
  remainingMs: () => number
  assertRemaining: () => number
  runWithinBudget: <T>(work: (signal: AbortSignal) => Promise<T>) => Promise<T>
  dispose: () => void
}

/** 单一总墙钟超时预算：供上游生图 / 视觉布点全链路共享同一截止时间与中止信号。 */
export function createWallClockBudget(opts: {
  totalMs: number
  timeoutLabel: string
  onTimeout: () => never
  isPassthroughError: (err: unknown) => boolean
}): WallClockBudget {
  const startedAt = Date.now()
  const deadlineAt = startedAt + opts.totalMs
  const controller = new AbortController()
  let expired = opts.totalMs <= 0
  let timer: ReturnType<typeof setTimeout> | null = null

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
  }

  const markExpired = () => {
    expired = true
    clearTimer()
    if (!controller.signal.aborted) {
      controller.abort(new DOMException(opts.timeoutLabel, 'TimeoutError'))
    }
  }

  const armTimer = (delayMs: number) => {
    clearTimer()
    if (delayMs <= 0) {
      markExpired()
      return
    }
    timer = setTimeout(markExpired, delayMs)
    if (typeof timer === 'object' && timer !== null && 'unref' in timer) {
      timer.unref()
    }
  }

  armTimer(opts.totalMs)

  const throwTimeout = (): never => {
    markExpired()
    return opts.onTimeout()
  }

  const remainingMs = () => {
    const left = deadlineAt - Date.now()
    if (left <= 0) {
      markExpired()
      return 0
    }
    return left
  }

  const assertRemaining = (): number => {
    if (expired || controller.signal.aborted) throwTimeout()
    const left = remainingMs()
    if (left <= 0) throwTimeout()
    return left
  }

  const runWithinBudget = async <T>(work: (signal: AbortSignal) => Promise<T>): Promise<T> => {
    const left = assertRemaining()
    armTimer(left)

    let onAbort: (() => void) | null = null
    const abortPromise = new Promise<never>((_resolve, reject) => {
      onAbort = () => reject(new DOMException(opts.timeoutLabel, 'TimeoutError'))
      if (controller.signal.aborted) onAbort()
      else controller.signal.addEventListener('abort', onAbort, { once: true })
    })
    const workPromise = work(controller.signal)
    workPromise.catch(() => undefined)
    abortPromise.catch(() => undefined)

    try {
      const value = await Promise.race([workPromise, abortPromise])
      if (expired || controller.signal.aborted || Date.now() >= deadlineAt) throwTimeout()
      return value
    } catch (err) {
      if (opts.isPassthroughError(err)) throw err
      if (expired || controller.signal.aborted || Date.now() >= deadlineAt) throwTimeout()
      throw err
    } finally {
      if (onAbort) controller.signal.removeEventListener('abort', onAbort)
    }
  }

  return {
    startedAt,
    deadlineAt,
    signal: controller.signal,
    remainingMs,
    assertRemaining,
    runWithinBudget,
    dispose: clearTimer,
  }
}

type GuardProjectBase = {
  id: string | number
  status?: string | null
  owner?: Project['owner']
  collaborators?: CollaboratorItem[] | null
}

export type EditableAiProject = {
  id: string | number
  name: string
  status?: string | null
  owner?: Project['owner']
  collaborators?: CollaboratorItem[] | null
  pointMap?: unknown
}

/** 挂在 globalThis 上的同项目并发互斥集合（避免 HMR 重建丢失锁状态）。 */
export function getProjectPipelineLock(globalKey: string): Set<string> {
  const g = globalThis as Record<string, unknown>
  return ((g[globalKey] as Set<string> | undefined) ??= new Set<string>())
}

/** 精确区分 404（不存在）与 403（非成员 / 只读协作者 / 已归档）的项目写前校验。 */
export async function loadEditableProjectForAi<
  T extends GuardProjectBase = EditableAiProject,
>(opts: {
  payload: Payload
  projectId: string
  userId: string
  select?: Record<string, true>
}): Promise<
  { ok: true; project: T; ownerId: string | null } | { ok: false; status: 403 | 404; error: string }
> {
  const rawProject = (await opts.payload
    .findByID({
      collection: 'projects',
      id: opts.projectId,
      depth: 0,
      overrideAccess: true,
      select: opts.select ?? {
        name: true,
        status: true,
        owner: true,
        collaborators: true,
        pointMap: true,
      },
    })
    .catch(() => null)) as T | null

  if (!rawProject) return { ok: false, status: 404, error: '项目不存在或已被删除' }

  const collabs = rawProject.collaborators ?? []
  const ownerId = relId(rawProject.owner)
  const isMember = ownerId === opts.userId || collabs.some((c) => relId(c.user) === opts.userId)
  if (!isMember) return { ok: false, status: 403, error: '无权操作该项目' }
  if (!canEditProject({ owner: rawProject.owner, collaborators: collabs }, opts.userId)) {
    return { ok: false, status: 403, error: READONLY_COLLAB_MESSAGE }
  }
  if (rawProject.status === 'archived') {
    return { ok: false, status: 403, error: ARCHIVED_MESSAGE }
  }
  return { ok: true, project: rawProject, ownerId }
}

/** 预扣失败（402）时读取实时余额并构造统一不足积分响应。 */
export async function buildInsufficientCreditsResponse(opts: {
  payload: Payload
  userId: string
  fallbackBalance: number | null | undefined
  requiredCredits: number
  actionLabel: string
}) {
  const freshUser = await opts.payload
    .findByID({
      collection: 'users',
      id: opts.userId,
      depth: 0,
      overrideAccess: true,
      select: { aiCredits: true },
    })
    .catch(() => null)
  const currentBalance = Number(
    (freshUser as { aiCredits?: number | null } | null)?.aiCredits ?? opts.fallbackBalance ?? 0,
  )
  return {
    status: 402 as const,
    body: {
      ok: false as const,
      code: 'INSUFFICIENT_CREDITS',
      requiredCredits: opts.requiredCredits,
      currentBalance,
      error: `积分不足：${opts.actionLabel}需要 ${opts.requiredCredits} 积分，当前可用余额 ${currentBalance} 积分`,
    },
  }
}
