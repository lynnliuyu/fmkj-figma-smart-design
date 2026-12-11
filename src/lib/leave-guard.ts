/**
 * 站内跳转前的离开守卫：
 * - `save` 优先级：编辑器（点位图、报价单、合同等）有未保存修改时注册，优先执行自动保存/离开确认；
 * - `prompt` 优先级：如未命名项目离开点位图时的极简信息补填提示，在保存守卫通过后执行。
 * 只在浏览器端使用；关闭或刷新页面仍由各编辑器的 beforeunload 提醒。
 */
export type LeaveGuard = (targetHref?: string) => Promise<boolean> | boolean
export type LeaveGuardPriority = 'save' | 'prompt'

type GuardEntry = {
  guard: LeaveGuard
  priority: LeaveGuardPriority
}

const entries: GuardEntry[] = []
let running = false

export function registerLeaveGuard(guard: LeaveGuard, options?: { priority?: LeaveGuardPriority }) {
  const entry: GuardEntry = { guard, priority: options?.priority ?? 'save' }
  entries.push(entry)
  return () => {
    const idx = entries.indexOf(entry)
    if (idx !== -1) entries.splice(idx, 1)
  }
}

export const hasLeaveGuard = () => entries.length > 0

export async function runLeaveGuard(targetHref?: string): Promise<boolean> {
  if (!entries.length) return true
  if (running) return false
  running = true
  try {
    const ordered = [
      ...entries.filter((e) => e.priority === 'save'),
      ...entries.filter((e) => e.priority === 'prompt'),
    ]
    for (const entry of ordered) {
      if (!entries.includes(entry)) continue
      const ok = await entry.guard(targetHref)
      if (!ok) return false
    }
    return true
  } catch {
    return false
  } finally {
    running = false
  }
}
