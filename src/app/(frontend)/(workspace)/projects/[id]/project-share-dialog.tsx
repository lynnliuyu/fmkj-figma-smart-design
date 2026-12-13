'use client'

import { useCallback, useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import {
  Check,
  Copy,
  Eye,
  Link2,
  Loader2,
  LogOut,
  PencilLine,
  RefreshCw,
  Trash2,
  Users,
} from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { IconButton } from '@astryxdesign/core/IconButton'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { Layout, LayoutContent } from '@astryxdesign/core/Layout'
import { SelectableCard } from '@astryxdesign/core/SelectableCard'
import { Selector } from '@astryxdesign/core/Selector'
import { Switch } from '@astryxdesign/core/Switch'
import { TextInput } from '@astryxdesign/core/TextInput'
import { useToast } from '@astryxdesign/core/Toast'
import type { CollaboratorRole, ProjectRole, ShareConfig } from '@/lib/project-access'

type CollaboratorView = {
  userId: string
  name: string
  email: string
  role: CollaboratorRole
  joinedAt: string | null
}

type ShareState = {
  role: ProjectRole
  owner: { id: string | null; name: string; email: string }
  shareConfig: ShareConfig
  collaborators: CollaboratorView[]
}

export function ProjectShareDialog({
  projectId,
  projectName,
  initialRole,
  initialCollaboratorCount = 0,
}: {
  projectId: string
  projectName: string
  initialRole: ProjectRole
  initialCollaboratorCount?: number
}) {
  const router = useRouter()
  const showToast = useToast()
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const [state, setState] = useState<ShareState | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch(`/projects/${projectId}/share`)
      const data = (await res.json().catch(() => null)) as
        | (ShareState & { ok?: boolean; inviteConfig?: ShareConfig })
        | null
      if (res.ok && data?.ok) {
        const cfg = data.inviteConfig ?? data.shareConfig
        if (cfg) setState({ ...data, shareConfig: cfg })
      }
    } finally {
      setLoading(false)
    }
  }, [projectId])

  useEffect(() => {
    if (open) void load()
  }, [open, load])

  const shareUrl =
    typeof window !== 'undefined' && state?.shareConfig?.token
      ? `${window.location.origin}/join/${projectId}?token=${state.shareConfig.token}`
      : ''

  const updateConfig = async (patch: {
    enabled?: boolean
    role?: CollaboratorRole
    resetToken?: boolean
  }) => {
    if (!state || busy) return
    setBusy(true)
    try {
      const res = await fetch(`/projects/${projectId}/share`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'config', ...patch }),
      })
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean
        inviteConfig?: ShareConfig
        shareConfig?: ShareConfig
        error?: string
      } | null
      const nextCfg = data?.inviteConfig ?? data?.shareConfig
      if (!res.ok || !data?.ok || !nextCfg) {
        showToast({ body: data?.error ?? '修改失败', type: 'error' })
        return
      }
      setState((prev) => (prev ? { ...prev, shareConfig: nextCfg } : prev))
      if (patch.resetToken) showToast({ body: '已重置协作链接，旧链接已失效' })
      else if (patch.role)
        showToast({
          body: `协作链接权限已设为「${patch.role === 'edit' ? '可编辑' : '仅查看'}」`,
        })
    } finally {
      setBusy(false)
    }
  }

  const updateCollaborator = async (
    userId: string,
    patch: { role?: CollaboratorRole; remove?: boolean },
  ) => {
    if (!state || busy) return
    setBusy(true)
    try {
      const res = await fetch(`/projects/${projectId}/share`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'collaborator', userId, ...patch }),
      })
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean
        collaborators?: CollaboratorView[]
        error?: string
      } | null
      if (!res.ok || !data?.ok || !data.collaborators) {
        showToast({ body: data?.error ?? '操作失败', type: 'error' })
        return
      }
      setState((prev) => (prev ? { ...prev, collaborators: data.collaborators! } : prev))
      showToast({ body: patch.remove ? '已移除协作者' : '已更新协作者权限' })
      router.refresh()
    } finally {
      setBusy(false)
    }
  }

  const leaveProject = async () => {
    if (busy) return
    setBusy(true)
    try {
      const res = await fetch(`/projects/${projectId}/share`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'leave' }),
      })
      if (res.ok) {
        showToast({ body: '已退出该项目协作' })
        setOpen(false)
        router.push('/projects')
        router.refresh()
      }
    } finally {
      setBusy(false)
    }
  }

  const copyLink = async () => {
    if (!shareUrl) return
    try {
      await navigator.clipboard.writeText(shareUrl)
      setCopied(true)
      showToast({ body: '协作链接已复制，可直接发给微信好友或同事' })
      setTimeout(() => setCopied(false), 2000)
    } catch {
      showToast({ body: '复制失败，请手动复制输入框中的链接', type: 'error' })
    }
  }

  const count = state ? state.collaborators.length : initialCollaboratorCount
  const isOwner = (state?.role ?? initialRole) === 'owner'

  return (
    <>
      <Button
        variant="secondary"
        size="sm"
        className="h-7 gap-1.5 px-2.5 text-xs"
        tooltip="邀请同事共同查看或编辑项目（业主免登录预览请用报价页「复制业主分享链接」）"
        icon={<Users />}
        label={count > 0 ? `协作（${count}）` : '协作'}
        onClick={() => setOpen(true)}
      />
      <Dialog isOpen={open} onOpenChange={setOpen} width={512}>
        <Layout
          header={
            <DialogHeader
              title={
                <span className="flex items-center gap-2">
                  <Users className="size-4 text-primary" />
                  项目协作 · {projectName}
                </span>
              }
              subtitle={
                isOwner
                  ? '通过协作链接邀请同事查看或协同编辑此项目（需登录账号，与业主免登录分享分开）'
                  : '当前项目的协作权限与成员'
              }
              onOpenChange={setOpen}
            />
          }
          content={
            <LayoutContent padding={5}>
              {loading || !state ? (
                <div className="flex items-center justify-center py-10 text-sm text-muted-foreground">
                  <Loader2 className="mr-2 size-4 animate-spin" />
                  正在读取协作信息…
                </div>
              ) : (
                <div className="space-y-4">
                  {/* 链接分享区（仅项目管理员可见） */}
                  {isOwner ? (
                    <div className="space-y-3 rounded-xl border bg-muted/30 p-3.5">
                      <div className="flex min-w-0 items-center gap-2">
                        <Link2 className="size-4 shrink-0 text-primary" />
                        <div className="min-w-0 flex-1">
                          <Switch
                            label="开启链接邀请协作"
                            value={state.shareConfig.enabled}
                            isDisabled={busy}
                            onChange={(checked) => void updateConfig({ enabled: checked })}
                            labelPosition="start"
                            labelSpacing="spread"
                            width="100%"
                          />
                        </div>
                      </div>

                      {state.shareConfig.enabled ? (
                        <>
                          <div
                            role="group"
                            aria-label="协作链接权限"
                            className="grid grid-cols-2 gap-2"
                          >
                            <SelectableCard
                              label="仅查看：查看点位、报价与导出"
                              isSelected={state.shareConfig.role === 'read'}
                              onChange={() => void updateConfig({ role: 'read' })}
                              isDisabled={busy}
                              padding={2}
                              width="100%"
                            >
                              <span className="flex items-center gap-2 text-xs">
                                <Eye className="size-4 shrink-0 text-muted-foreground" />
                                <span>
                                  <span className="block font-medium">仅查看</span>
                                  <span className="block text-xs text-muted-foreground">
                                    查看点位、报价与导出
                                  </span>
                                </span>
                              </span>
                            </SelectableCard>
                            <SelectableCard
                              label="可编辑：共同编辑点位、报价与合同"
                              isSelected={state.shareConfig.role === 'edit'}
                              onChange={() => void updateConfig({ role: 'edit' })}
                              isDisabled={busy}
                              padding={2}
                              width="100%"
                            >
                              <span className="flex items-center gap-2 text-xs">
                                <PencilLine className="size-4 shrink-0 text-muted-foreground" />
                                <span>
                                  <span className="block font-medium">可编辑</span>
                                  <span className="block text-xs text-muted-foreground">
                                    共同编辑点位、报价与合同
                                  </span>
                                </span>
                              </span>
                            </SelectableCard>
                          </div>

                          <div className="flex items-center gap-2">
                            <TextInput
                              label="协作链接"
                              isLabelHidden
                              isReadOnly
                              value={shareUrl}
                              controlClassName="h-8 bg-background font-mono text-xs"
                              containerClassName="min-w-0 flex-1"
                            />
                            <Button
                              type="button"
                              size="sm"
                              className="h-8 shrink-0"
                              onClick={() => void copyLink()}
                              icon={<Check />}
                              endContent={<Copy />}
                              label={copied ? '已复制' : '复制链接'}
                            />
                            <IconButton
                              type="button"
                              variant="ghost"
                              tooltip="重置链接（旧链接立即失效）"
                              isDisabled={busy}
                              onClick={() => void updateConfig({ resetToken: true })}
                              label="重置链接"
                              icon={<RefreshCw />}
                              size="sm"
                            />
                          </div>
                        </>
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          链接已关闭，仅已加入成员可访问。
                        </p>
                      )}
                    </div>
                  ) : null}

                  {/* 成员与权限列表 */}
                  <div className="space-y-2">
                    <div className="text-xs font-medium text-muted-foreground">
                      项目成员（{state.collaborators.length + 1}）
                    </div>
                    <div className="divide-y rounded-xl border">
                      {/* 创建者 */}
                      <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
                        <div className="min-w-0">
                          <div className="truncate font-medium">{state.owner.name}</div>
                          {state.owner.email ? (
                            <div className="truncate text-xs text-muted-foreground">
                              {state.owner.email}
                            </div>
                          ) : null}
                        </div>
                        <Badge
                          variant="neutral"
                          className="shrink-0 gap-1 text-xs"
                          label={'创建者'}
                        />
                      </div>

                      {/* 协作者列表 */}
                      {state.collaborators.map((c) => (
                        <div
                          key={c.userId}
                          className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-medium">{c.name}</div>
                            {c.email ? (
                              <div className="truncate text-xs text-muted-foreground">
                                {c.email}
                              </div>
                            ) : null}
                          </div>
                          {isOwner ? (
                            <div className="flex shrink-0 items-center gap-1.5">
                              <Selector
                                label="协作权限"
                                isLabelHidden
                                size="sm"
                                width={96}
                                value={c.role}
                                options={[
                                  { value: 'read', label: '仅查看' },
                                  { value: 'edit', label: '可编辑' },
                                ]}
                                isDisabled={busy}
                                onChange={(v) =>
                                  void updateCollaborator(c.userId, { role: v as CollaboratorRole })
                                }
                              />
                              <IconButton
                                type="button"
                                variant="ghost"
                                isDisabled={busy}
                                className="text-muted-foreground hover:text-destructive"
                                onClick={() => void updateCollaborator(c.userId, { remove: true })}
                                label={`移除 ${c.name}`}
                                icon={<Trash2 />}
                                size="sm"
                              />
                            </div>
                          ) : (
                            <Badge
                              variant="neutral"
                              className="text-xs"
                              label={c.role === 'edit' ? '可编辑' : '仅查看'}
                            />
                          )}
                        </div>
                      ))}

                      {state.collaborators.length === 0 ? (
                        <div className="px-3.5 py-4 text-center text-xs text-muted-foreground">
                          暂无协作者
                        </div>
                      ) : null}
                    </div>
                  </div>

                  {!isOwner ? (
                    <div className="flex justify-end border-t pt-3">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        isDisabled={busy}
                        onClick={() => void leaveProject()}
                        icon={<LogOut />}
                        label="退出该项目协作"
                      />
                    </div>
                  ) : null}
                </div>
              )}
            </LayoutContent>
          }
        />
      </Dialog>
    </>
  )
}
