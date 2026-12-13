import Link from 'next/link'
import { AlertTriangle, Eye, PencilLine, Users } from 'lucide-react'

import { BrandLockup } from '@/components/brand/brand-mark'
import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { Card as AstryxCard } from '@astryxdesign/core/Card'
import { Layout, LayoutContent, LayoutHeader } from '@astryxdesign/core/Layout'
import { appAuth } from '@/lib/app-auth'
import { APP_NAME, pageTitle } from '@/lib/brand'
import { getPayloadClient } from '@/lib/payload'
import { parseShareConfig, resolveRawInviteConfig, shareLinkState } from '@/lib/project-access'
import type { User } from '@/payload-types'

import { JoinCard } from './join-card'

export const metadata = { title: pageTitle('加入项目协作') }

export default async function JoinProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ token?: string }>
}) {
  const { id } = await params
  const { token = '' } = await searchParams
  const payload = await getPayloadClient()
  const [user, project] = await Promise.all([
    appAuth.getCurrentUser(),
    payload
      .findByID({
        collection: 'projects',
        id,
        depth: 1,
        overrideAccess: true,
        populate: { users: { name: true, email: true } },
      })
      .catch(() => null),
  ])

  const rawProj = project as unknown as { inviteConfig?: unknown; shareConfig?: unknown } | null
  const rawInvite = resolveRawInviteConfig(rawProj)
  const shareConfig = rawInvite ? parseShareConfig(rawInvite) : null
  const state = shareLinkState(rawInvite, token)
  const valid = state.status === 'ok' || state.status === 'password-required'

  if (!valid || !project || !shareConfig) {
    return (
      <main className="flex min-h-svh flex-col items-center justify-center gap-6 bg-muted/30 p-4">
        <Link href="/" aria-label={`${APP_NAME} 首页`}>
          <BrandLockup />
        </Link>
        {/* 居中排版卡：header 是 items-center 单列（图标堆叠在上），content 居中按钮 */}
        <AstryxCard
          padding={0}
          className="w-full max-w-md border-0 bg-card text-center text-sm text-card-foreground shadow-xs ring-1 ring-border"
        >
          <div className="flex flex-col items-center gap-1.5 px-5 pt-5 pb-1.5">
            <div className="flex size-11 items-center justify-center rounded-full bg-warning/15 text-warning">
              <AlertTriangle className="size-5" />
            </div>
            <div className="mt-2 font-heading text-lg font-semibold tracking-tight">
              协作链接已失效
            </div>
            <div className="text-sm text-muted-foreground">
              该项目的协作链接可能已被项目管理员关闭或重置，请联系项目创建者获取最新链接。
            </div>
          </div>
          <div className="flex justify-center px-5 pt-1.5 pb-5">
            <Button variant="secondary" size="sm" href="/projects" label="返回工作台" />
          </div>
        </AstryxCard>
      </main>
    )
  }

  const owner = typeof project.owner === 'object' && project.owner ? (project.owner as User) : null
  const canEdit = shareConfig.role === 'edit'

  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-6 bg-muted/30 p-4">
      <Link href="/" aria-label={`${APP_NAME} 首页`}>
        <BrandLockup />
      </Link>
      <AstryxCard
        padding={0}
        className="w-full max-w-md border-0 bg-card text-sm text-card-foreground shadow-xs ring-1 ring-border"
      >
        <Layout
          height="auto"
          header={
            <LayoutHeader padding={5} paddingBlockEnd={0}>
              <div className="grid auto-rows-min items-start gap-1.5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                    <Users className="size-4 text-primary" />
                    项目协作邀请
                  </span>
                  <Badge
                    variant={canEdit ? 'neutral' : 'neutral'}
                    className="gap-1"
                    icon={canEdit ? <PencilLine className="size-3" /> : <Eye className="size-3" />}
                    label={canEdit ? '可编辑权限' : '仅查看权限'}
                  />
                </div>
                <div className="space-y-1">
                  <div className="font-heading text-xl font-semibold tracking-tight">
                    {project.name}
                  </div>
                  <div className="text-sm text-muted-foreground">
                    {owner?.name ? `${owner.name} 邀请你加入该项目协作` : '邀请你加入该项目协作'}（
                    {canEdit
                      ? '可共同编辑点位图、报价单与合同'
                      : '只读查看项目点位、报价、合同与导出资料'}
                    ）
                  </div>
                </div>
              </div>
            </LayoutHeader>
          }
          content={
            <LayoutContent padding={5} isScrollable={false}>
              <JoinCard
                projectId={String(project.id)}
                token={token}
                role={shareConfig.role}
                hasPassword={state.status === 'password-required'}
                currentUser={user ? { name: user.name, email: user.email } : null}
              />
            </LayoutContent>
          }
        />
      </AstryxCard>
    </main>
  )
}
