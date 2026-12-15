'use client'

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'

import { Button } from '@astryxdesign/core/Button'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { Layout, LayoutContent, LayoutFooter } from '@astryxdesign/core/Layout'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useWorkspaceChrome } from '@/components/workspace-chrome'
import { registerLeaveGuard } from '@/lib/leave-guard'
import { isUnnamedDraftProject } from '@/lib/projects'

import { saveQuickProjectInfo } from '../../actions'

export function projectInfoPromptSkipKey(projectId: string) {
  return `fmkj:skip-project-info-prompt:${projectId}`
}

function readSkippedInSession(projectId: string): boolean {
  try {
    return window.sessionStorage.getItem(projectInfoPromptSkipKey(projectId)) === '1'
  } catch {
    return false
  }
}

function writeSkippedInSession(projectId: string) {
  try {
    window.sessionStorage.setItem(projectInfoPromptSkipKey(projectId), '1')
  } catch {
    // 隐私模式或测试环境写失败时仅在当前组件内存状态内跳过
  }
}

function isSamePointMapHref(projectId: string, targetHref?: string): boolean {
  if (!targetHref) return false
  const cleanPath = targetHref.split(/[?#]/)[0]?.replace(/\/+$/, '') ?? ''
  return cleanPath === `/projects/${projectId}/point-map`
}

/**
 * 离开点位图前的轻量项目信息补填小窗：
 * - 仅当项目仍为「未命名草稿」（默认未命名 + 无客户姓名 + 无小区/楼盘）、未只读、且本次会话未点跳过时注册 `prompt` 守卫；
 * - 在点位图自身的 `save` 自动保存守卫执行通过后再弹出，不干扰未保存改动保护；
 * - 已有真实名称或客户/小区信息的项目零弹窗打扰。
 */
export function ProjectInfoPromptDialog({
  projectId,
  initialName,
  initialCustomerName = null,
  initialCommunity = null,
  readOnly = false,
}: {
  projectId: string
  initialName: string
  initialCustomerName?: string | null
  initialCommunity?: string | null
  readOnly?: boolean
}) {
  const router = useRouter()
  const { setProjectChrome } = useWorkspaceChrome()
  const nameInputId = useId()
  const customerInputId = useId()
  const communityInputId = useId()

  const [completed, setCompleted] = useState(
    () =>
      !isUnnamedDraftProject({
        name: initialName,
        customerName: initialCustomerName,
        community: initialCommunity,
      }),
  )
  const [skipped, setSkipped] = useState(false)
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [customerName, setCustomerName] = useState('')
  const [community, setCommunity] = useState('')
  const [nameError, setNameError] = useState('')
  const [submitError, setSubmitError] = useState('')
  const [saving, setSaving] = useState(false)

  const resolverRef = useRef<((allow: boolean) => void) | null>(null)
  const targetHrefRef = useRef<string | null>(null)

  const resolvePending = useCallback((allow: boolean) => {
    const resolve = resolverRef.current
    resolverRef.current = null
    targetHrefRef.current = null
    setOpen(false)
    setNameError('')
    setSubmitError('')
    resolve?.(allow)
  }, [])

  useEffect(() => {
    setCompleted(
      !isUnnamedDraftProject({
        name: initialName,
        customerName: initialCustomerName,
        community: initialCommunity,
      }),
    )
    setSkipped(readSkippedInSession(projectId))
  }, [projectId, initialName, initialCustomerName, initialCommunity])

  useEffect(() => {
    if (!open) return
    const frame = window.requestAnimationFrame(() => {
      document.getElementById(nameInputId)?.focus()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [open, nameInputId])

  useEffect(() => {
    if (readOnly || completed || skipped) return
    return registerLeaveGuard(
      (targetHref) => {
        if (readSkippedInSession(projectId)) return true
        if (isSamePointMapHref(projectId, targetHref)) return true
        return new Promise<boolean>((resolve) => {
          resolverRef.current = resolve
          targetHrefRef.current = targetHref ?? null
          if (targetHref) {
            router.prefetch?.(targetHref)
          }
          setNameError('')
          setSubmitError('')
          setOpen(true)
        })
      },
      { priority: 'prompt' },
    )
  }, [projectId, readOnly, completed, skipped, router])

  useEffect(() => {
    return () => {
      if (resolverRef.current) {
        const resolve = resolverRef.current
        resolverRef.current = null
        resolve(false)
      }
    }
  }, [])

  const handleSkip = useCallback(() => {
    if (saving) return
    writeSkippedInSession(projectId)
    setSkipped(true)
    resolvePending(true)
  }, [projectId, resolvePending, saving])

  const handleSave = useCallback(
    async (mode: 'continue' | 'stay' = 'continue') => {
      if (saving) return
      const trimmedName = name.trim()
      if (!trimmedName) {
        setNameError('请先填写项目名称，或点「暂不填写，直接离开」')
        document.getElementById(nameInputId)?.focus()
        return
      }
      setSaving(true)
      setNameError('')
      setSubmitError('')
      try {
        const res = await saveQuickProjectInfo({
          id: projectId,
          name: trimmedName,
          customerName: customerName.trim(),
          community: community.trim(),
        })
        if (!res.ok) {
          if (res.fieldErrors?.name) {
            setNameError(res.fieldErrors.name)
          } else {
            setSubmitError(res.error || '保存失败，请稍后重试')
          }
          return
        }
        setCompleted(true)
        setProjectChrome((prev) =>
          prev && prev.projectId === projectId ? { ...prev, name: res.name } : prev,
        )
        const pendingTarget = targetHrefRef.current
        if (mode === 'stay') {
          // 明确留在点位图：只刷新当前页与侧栏缓存，取消本次离开跳转，彻底杜绝后续延迟跳页打断操作
          router.refresh()
          resolvePending(false)
          return
        }
        // 前往目标页时由 saveQuickProjectInfo 的 revalidatePath 同步缓存，
        // 不再在 router.push(targetHref) 前并发触发 router.refresh() 导致 2 秒后才跳页的竞态。
        resolvePending(true)
        if (!pendingTarget) {
          router.refresh()
        }
      } finally {
        setSaving(false)
      }
    },
    [
      community,
      customerName,
      name,
      nameInputId,
      projectId,
      resolvePending,
      router,
      saving,
      setProjectChrome,
    ],
  )

  const handleOpenChange = useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen && !saving) {
        resolvePending(false)
      }
    },
    [resolvePending, saving],
  )

  return (
    <Dialog isOpen={open} onOpenChange={handleOpenChange} width={440} purpose="form">
      {open ? (
        <Layout
          header={
            <DialogHeader
              title="先给项目补个名称？"
              subtitle="方便后续在项目列表、报价单和客户分享中快速识别。"
              onOpenChange={handleOpenChange}
            />
          }
          content={
            <LayoutContent padding={5}>
              <form
                id={`quick-project-info-form-${projectId}`}
                className="flex flex-col gap-4"
                onSubmit={(e) => {
                  e.preventDefault()
                  void handleSave()
                }}
              >
                <TextInput
                  id={nameInputId}
                  label="项目名称"
                  htmlName="name"
                  value={name}
                  onChange={(v) => {
                    setName(v.slice(0, 120))
                    if (nameError) setNameError('')
                  }}
                  placeholder="例如：万科城 2-1201"
                  autoComplete="off"
                  hasAutoFocus
                  isDisabled={saving}
                  status={nameError ? { type: 'error', message: nameError } : undefined}
                />
                <TextInput
                  id={customerInputId}
                  label="客户姓名（选填）"
                  htmlName="customerName"
                  value={customerName}
                  onChange={(v) => setCustomerName(v.slice(0, 60))}
                  placeholder="例如：陈先生"
                  autoComplete="off"
                  isDisabled={saving}
                />
                <TextInput
                  id={communityInputId}
                  label="小区 / 楼盘（选填）"
                  htmlName="community"
                  value={community}
                  onChange={(v) => setCommunity(v.slice(0, 80))}
                  placeholder="例如：万科城"
                  autoComplete="off"
                  isDisabled={saving}
                />
                {submitError ? (
                  <p
                    role="alert"
                    className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive-strong"
                  >
                    {submitError}
                  </p>
                ) : null}
              </form>
            </LayoutContent>
          }
          footer={
            <LayoutFooter hasDivider>
              <div className="flex w-full flex-wrap items-center justify-between gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  isDisabled={saving}
                  label="暂不填写，直接离开"
                  onClick={handleSkip}
                />
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    data-slot="project-info-save-stay"
                    isDisabled={saving}
                    label="保存并留在点位图"
                    onClick={() => void handleSave('stay')}
                  />
                  <Button
                    variant="primary"
                    size="sm"
                    isDisabled={saving}
                    isLoading={saving}
                    label="保存并继续"
                    onClick={() => void handleSave('continue')}
                  />
                </div>
              </div>
            </LayoutFooter>
          }
        />
      ) : null}
    </Dialog>
  )
}
