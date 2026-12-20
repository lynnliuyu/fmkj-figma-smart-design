import { PageHeader, WORKBENCH_PAGE_CLASS } from '@/components/page-header'
import { appAuth } from '@/lib/app-auth'
import { pageTitle } from '@/lib/brand'
import {
  PLUGIN_CATEGORIES,
  PLUGIN_STAGES,
  PLUGINS,
  type PluginCategory,
  type PluginStage,
} from '@/plugins'

import { PluginList, type PluginViewItem, type PluginViewSection } from './plugin-list'
import { StageFilterTabs } from './stage-filter-tabs'
import { redirectToLogin } from '@/lib/login-redirect'

export const metadata = { title: pageTitle('能力中心') }

const isStage = (v: unknown): v is PluginStage => PLUGIN_STAGES.some((s) => s.key === v)

export default async function PluginsPage({
  searchParams,
}: {
  searchParams: Promise<{ stage?: string; plugin?: string }>
}) {
  const user = await appAuth.getCurrentUser()
  if (!user) return redirectToLogin()
  const sp = await searchParams
  const stage = isStage(sp.stage) ? sp.stage : null

  const items: (PluginViewItem & { category: PluginCategory | undefined })[] = PLUGINS.filter(
    (p) => p.status === 'ready' && p.category !== 'template',
  ).map((p) => ({
    id: p.id,
    name: p.name,
    tagline: p.tagline,
    description: p.description,
    status: p.status,
    entry: p.entry?.label ?? null,
    provides: p.provides,
    category: p.category,
  }))
  const filtered = items.filter(
    (p) => !stage || PLUGINS.find((x) => x.id === p.id)?.stage === stage,
  )

  // 下线历史「模板」售卖分类：全部方案高定风格免费内置于项目「方案」页，能力中心仅保留 AI 能力与实用工具（Issue #783）
  const sections: PluginViewSection[] = PLUGIN_CATEGORIES.filter((c) => c.key !== 'template')
    .map((c) => ({
      key: c.key,
      label: c.label,
      hint: c.hint,
      items: filtered
        .filter((p) => p.category === c.key)
        .map(({ category: _category, ...item }) => item),
    }))
    .filter((s) => s.items.length > 0)

  return (
    <section className={WORKBENCH_PAGE_CLASS}>
      <PageHeader
        title="能力中心"
        actions={
          <StageFilterTabs
            label="阶段"
            items={[
              { key: 'all', label: '全部阶段', href: '/capabilities', active: !stage },
              ...PLUGIN_STAGES.map((s) => ({
                key: s.key,
                label: s.label,
                href: `/capabilities?stage=${s.key}`,
                active: stage === s.key,
              })),
            ]}
          />
        }
      />
      <PluginList sections={sections} selectedId={sp.plugin ?? null} />
    </section>
  )
}
