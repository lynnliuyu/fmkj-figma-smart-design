import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, Clock, ExternalLink, FolderKanban, Settings } from 'lucide-react'

import { PageHeader, WORKBENCH_PAGE_CLASS } from '@/components/page-header'
import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { Card } from '@astryxdesign/core/Card'
import { Layout, LayoutContent, LayoutHeader } from '@astryxdesign/core/Layout'

import { appAuth } from '@/lib/app-auth'
import { pageTitle } from '@/lib/brand'
import { getPayloadClient } from '@/lib/payload'
import { getPluginFlags } from '@/plugins/state'
import { relId } from '@/lib/access'
import { AI_PERMISSIONS, isPluginId, PLUGINS } from '@/plugins'
import { DEFAULT_AI_TEMPLATES } from '@/plugins/ai-copilot/templates'
import { PLUGIN_DOC_STYLES } from '@/plugins/doc-styles/styles'
import { PLUGIN_STAGES } from '@/plugins'
import { buildTemplateGallery, getTemplatePreviewDocs } from '@/plugins/proposal/preview'
import { loadProposalTemplates } from '@/plugins/proposal/registry'
import { TemplateCard } from '@/components/proposal-template-card'
import { projectDisplayName } from '@/lib/project-name'
import { redirectToLogin } from '@/lib/login-redirect'

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const plugin = PLUGINS.find((p) => p.id === id)
  return { title: pageTitle(plugin ? `${plugin.name} · 能力中心` : '能力详情') }
}

export default async function PluginDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const user = await appAuth.getCurrentUser()
  if (!user) return redirectToLogin()
  if (!isPluginId(id)) notFound()

  const plugin = PLUGINS.find((p) => p.id === id)
  if (!plugin) notFound()

  const payload = await getPayloadClient()
  // 这个能力是否在当前账号上开启：关闭时不再只显示「详情」，而是给出开回去的入口。
  // 原来详情页没有任何开关，用户只能自己猜开关在设置里（#291）。
  const enabled = (await getPluginFlags(relId(user) || user.id))[plugin.id]

  const [templates, projectsRes, previewDocs] = await Promise.all([
    plugin.id === 'proposal' ? loadProposalTemplates(user) : Promise.resolve([]),
    payload.find({
      collection: 'projects',
      where: { status: { not_equals: 'archived' } },
      sort: '-updatedAt',
      limit: 8,
      depth: 0,
      user,
      overrideAccess: false,
      select: { name: true, customerName: true, platform: true, pointCount: true },
    }),
    plugin.id === 'proposal' ? getTemplatePreviewDocs().catch(() => null) : Promise.resolve(null),
  ])

  const pending = plugin.status === 'coming-soon'
  const stage = PLUGIN_STAGES.find((s) => s.key === plugin.stage)!
  const gallery = plugin.id === 'proposal' ? buildTemplateGallery(templates, previewDocs) : null
  const projects = projectsRes.docs.map((p) => ({
    id: String(p.id),
    name: projectDisplayName(p.name),
    customerName: p.customerName ?? null,
    platform: p.platform ?? null,
    points: p.pointCount ?? 0,
  }))

  return (
    <section className={WORKBENCH_PAGE_CLASS}>
      <div className="flex items-center justify-between gap-2">
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2 text-muted-foreground"
          href="/capabilities"
          icon={<ArrowLeft />}
          label="返回能力中心"
        />
      </div>

      <PageHeader
        title={plugin.name}
        description={plugin.description}
        actions={
          pending ? (
            <Badge variant="neutral" className="text-muted-foreground" label={'规划中'} />
          ) : null
        }
      />

      <div className="-mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <Badge variant="neutral" label={`项目阶段 · ${stage.label}`} />
        <span>{plugin.tagline}</span>
      </div>

      {!enabled && !pending ? (
        <div
          role="status"
          className="flex flex-wrap items-center gap-3 rounded-xl border bg-muted/40 px-4 py-3 text-sm"
        >
          <span className="grow">
            这个能力当前在你的账号上处于关闭状态，页面里的大部分入口都不会出现。
          </span>
          <Button
            variant="secondary"
            size="sm"
            href="/settings#settings-capabilities"
            icon={<Settings />}
            label="去设置开启"
          />
        </div>
      ) : null}

      <Card
        padding={0}
        className="border-0 bg-card text-sm text-card-foreground shadow-xs ring-1 ring-border"
      >
        <Layout
          height="auto"
          header={
            <LayoutHeader padding={5} paddingBlockEnd={0}>
              <div className="grid gap-1.5">
                <div className="font-heading text-base font-semibold tracking-tight">
                  能力与接入位置
                </div>
                <div className="text-sm text-muted-foreground">
                  {pending
                    ? `规划接入：${stage.label}（${stage.hint}）`
                    : `接入阶段：${stage.label}（${stage.hint}）${plugin.entry ? ` · 入口：${plugin.entry.label}` : ''}`}
                </div>
              </div>
            </LayoutHeader>
          }
          content={
            <LayoutContent padding={5} isScrollable={false}>
              <div className="space-y-4">
                <div className="flex flex-wrap gap-2">
                  {plugin.provides.map((item) => (
                    <Badge key={item} variant="neutral" label={item} />
                  ))}
                </div>

                {plugin.id === 'ai-copilot' ? (
                  <div className="space-y-4 border-t pt-4">
                    <div className="space-y-2">
                      <span className="text-xs font-medium text-muted-foreground">
                        内置对话技能模板（{DEFAULT_AI_TEMPLATES.length} 套）
                      </span>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {DEFAULT_AI_TEMPLATES.map((tpl) => (
                          <section key={tpl.id} className="rounded-lg border p-3">
                            <p className="text-sm font-medium">{tpl.name}</p>
                            <p className="mt-1 text-xs text-muted-foreground">{tpl.description}</p>
                          </section>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : null}

                {plugin.id === 'doc-styles' ? (
                  <div className="space-y-2 border-t pt-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-medium text-muted-foreground">
                        包含的 {PLUGIN_DOC_STYLES.length} 套扩展打印风格
                      </span>
                      <Button
                        variant="secondary"
                        size="sm"
                        href="/settings"
                        icon={<Settings />}
                        label="设置默认模板"
                      />
                    </div>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {PLUGIN_DOC_STYLES.map((s) => (
                        <div key={s.id} className="flex items-start gap-2.5 rounded-lg border p-3">
                          <span
                            className="mt-0.5 flex shrink-0 overflow-hidden rounded-sm ring-1 ring-foreground/10"
                            aria-hidden
                          >
                            <span
                              className="size-3.5"
                              style={{ backgroundColor: s.colors.paper }}
                            />
                            <span
                              className="size-3.5"
                              style={{ backgroundColor: s.colors.accent }}
                            />
                            <span
                              className="size-3.5"
                              style={{ backgroundColor: s.colors.headBg }}
                            />
                          </span>
                          <div className="min-w-0">
                            <div className="text-sm font-medium">{s.name}</div>
                            <p className="text-xs text-muted-foreground">{s.description}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}

                {gallery ? (
                  <div className="space-y-3 border-t pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium text-muted-foreground">
                        可用的方案模板（业主方案{' '}
                        {gallery.items.filter((t) => t.kind === 'owner').length} 套 · 施工交底{' '}
                        {gallery.items.filter((t) => t.kind === 'construction').length} 套）
                      </span>
                      <Button
                        variant="secondary"
                        size="sm"
                        href="/capabilities/templates"
                        icon={<ExternalLink />}
                        label="打开模板库"
                      />
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      {gallery.items.map((t) => (
                        <TemplateCard key={t.value} t={t} thumb={gallery.thumbs[t.value]} />
                      ))}
                    </div>
                  </div>
                ) : null}

                {plugin.ai ? (
                  <div className="space-y-3 border-t pt-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium text-muted-foreground">
                        能力 AI 元数据（工具 {plugin.ai.tools.length} · 技能{' '}
                        {plugin.ai.skills.length} · 知识条目 {plugin.ai.knowledge.length}）
                      </span>
                      <div className="flex flex-wrap gap-1">
                        {plugin.ai.permissions.map((perm) => {
                          const meta = AI_PERMISSIONS.find((p) => p.value === perm)
                          return (
                            <Badge
                              key={perm}
                              variant="neutral"
                              className="font-mono text-xs font-normal"
                              aria-label={meta?.label}
                              label={perm}
                            />
                          )
                        })}
                      </div>
                    </div>

                    {plugin.ai.tools.length > 0 ? (
                      <div className="grid gap-2 sm:grid-cols-2">
                        {plugin.ai.tools.map((tool) => (
                          <div key={tool.name} className="rounded-lg border p-3 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-medium">{tool.title}</span>
                              <Badge
                                variant="neutral"
                                className="font-mono text-xs"
                                label={`+${tool.creditCost} 积分 · ${tool.mutates ? '写入' : '只读'}`}
                              />
                            </div>
                            <code className="mt-0.5 block font-mono text-xs text-muted-foreground">
                              {tool.name}
                            </code>
                            <p className="mt-1 text-muted-foreground">{tool.description}</p>
                          </div>
                        ))}
                      </div>
                    ) : null}

                    {plugin.id === 'twin-3d' ? (
                      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/25 px-4 py-3 text-xs">
                        <div className="space-y-0.5">
                          <p className="font-medium text-foreground">
                            示范白模交互演示（仅作能力体验，不消耗积分）
                          </p>
                          <p className="text-muted-foreground">
                            实际客户项目请在项目内从已上传户型图主动点击「生成本项目 3D 空间（消耗
                            80 积分）」，失败自动全额退还。
                          </p>
                        </div>
                        <Button
                          variant="secondary"
                          size="sm"
                          href="/twin-3d/index.html"
                          icon={<ExternalLink />}
                          label="打开示范白模演示"
                        />
                      </div>
                    ) : null}

                    {plugin.ai.knowledge.length > 0 ? (
                      <div className="space-y-1.5">
                        {plugin.ai.knowledge.map((k) => (
                          <div
                            key={k.id}
                            className="rounded-lg border bg-muted/20 px-3 py-2 text-xs"
                          >
                            <span className="font-medium">{k.title}：</span>
                            <span className="text-muted-foreground">{k.summary}</span>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </LayoutContent>
          }
        />
      </Card>

      {pending ? (
        <EmptyState
          icon={<Clock className="size-5" />}
          title={`「${plugin.name}」尚在待开发阶段`}
          description={`规划能力：${plugin.provides.join('、')}`}
          actions={
            <Button variant="secondary" size="sm" href="/capabilities" label="返回能力中心" />
          }
        />
      ) : (
        <Card
          padding={0}
          className="border-0 bg-card text-sm text-card-foreground shadow-xs ring-1 ring-border"
        >
          <Layout
            height="auto"
            header={
              <LayoutHeader padding={5} paddingBlockEnd={0}>
                <div className="grid gap-1.5">
                  <div className="font-heading text-base font-semibold tracking-tight">
                    在项目中使用
                  </div>
                  <div className="text-sm text-muted-foreground">
                    {`选择下方项目，直接进入该能力在项目里的入口（${plugin.entry?.label ?? stage.hint}）`}
                  </div>
                </div>
              </LayoutHeader>
            }
            content={
              <LayoutContent padding={5} isScrollable={false}>
                {plugin.id === 'cad-editor' ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 py-1">
                    <p className="max-w-xl text-sm text-muted-foreground">
                      CAD
                      编辑器是全局工具，不绑定具体项目：图纸只在当前浏览器里解析和编辑，不上传、不外发。
                    </p>
                    <Button
                      variant="secondary"
                      size="sm"
                      href="/capabilities/cad"
                      icon={<ExternalLink />}
                      label="打开 CAD 编辑器"
                    />
                  </div>
                ) : (
                  <div className="divide-y">
                    {projects.length === 0 ? (
                      <p className="py-4 text-sm text-muted-foreground">
                        还没有进行中的项目，请先在「项目」中创建。
                      </p>
                    ) : (
                      projects.map((proj) => {
                        const targetHref = plugin.entry
                          ? plugin.entry.href(proj.id)
                          : `/projects/${proj.id}`
                        const targetLabel =
                          plugin.id === 'proposal'
                            ? '打开方案'
                            : plugin.id === 'doc-styles'
                              ? '预览风格'
                              : plugin.id === 'ai-copilot'
                                ? '打开 AI 对话'
                                : plugin.id === 'twin-3d'
                                  ? '打开 3D 空间'
                                  : '打开点位图'
                        return (
                          <div
                            key={proj.id}
                            className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <FolderKanban className="size-4 shrink-0 text-muted-foreground" />
                                <span className="truncate text-sm font-medium">{proj.name}</span>
                              </div>
                              <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                                {proj.customerName ? `${proj.customerName} · ` : ''}
                                {proj.platform || '平台待定'} · {proj.points} 个点位
                              </p>
                            </div>
                            <Button
                              variant="secondary"
                              size="sm"
                              href={targetHref}
                              icon={<ExternalLink />}
                              label={targetLabel}
                            />
                          </div>
                        )
                      })
                    )}
                  </div>
                )}
              </LayoutContent>
            }
          />
        </Card>
      )}
    </section>
  )
}
