import Image from 'next/image'
import { ArrowUpRight, Blocks } from 'lucide-react'

import { Center } from '@astryxdesign/core/Center'
import { EmptyState } from '@astryxdesign/core/EmptyState'
import { HoverPrefetchLink } from '@/components/hover-prefetch-link'
import { PageHeader, WORKBENCH_PAGE_CLASS } from '@/components/page-header'
import { appAuth } from '@/lib/app-auth'
import { pageTitle } from '@/lib/brand'
import { PLUGIN_TOOLS } from '@/lib/plugin-tools'
import { getPluginFlags } from '@/plugins/state'
import { redirectToLogin } from '@/lib/login-redirect'
import { filterFeaturedTools, TOOL_CARD_META } from './page-data'

export const metadata = { title: pageTitle('实用小工具') }

export default async function PluginToolsPage() {
  const user = await appAuth.getCurrentUser()
  if (!user) return redirectToLogin()
  const flags = await getPluginFlags(user.id)
  const available = PLUGIN_TOOLS.filter((tool) => flags[tool.pluginId])
  const tools = filterFeaturedTools(available)

  return (
    <section className={WORKBENCH_PAGE_CLASS}>
      <PageHeader title="实用小工具" />
      <div
        data-slot="tools-card-grid"
        className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-3"
      >
        {tools.map((tool) => {
          const meta = TOOL_CARD_META[tool.id as keyof typeof TOOL_CARD_META]
          return (
            <HoverPrefetchLink
              key={tool.id}
              href={tool.href}
              data-slot="tool-compact-card"
              className="group flex flex-col overflow-hidden rounded-xl border-0 bg-card shadow-xs ring-1 ring-border transition-[box-shadow,transform] duration-200 hover:shadow-sm focus-visible:ring-1 focus-visible:ring-ring focus-visible:outline-none motion-safe:hover:-translate-y-0.5"
            >
              <div className="relative h-28 overflow-hidden border-b border-border/50 bg-muted/40">
                <Image
                  src={meta.cover}
                  alt={meta.coverAlt}
                  fill
                  sizes="(min-width: 1024px) 320px, (min-width: 640px) 48vw, 100vw"
                  className="object-cover transition-transform duration-300 motion-safe:group-hover:scale-[1.03]"
                />
                <span className="liquid-glass absolute top-2 left-2 rounded-full border border-glass-border px-2 py-0.5 text-[11px] font-medium text-foreground">
                  {meta.chip}
                </span>
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-linear-to-t from-background/55 to-transparent"
                />
              </div>
              <div className="flex flex-1 flex-col gap-1.5 p-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="truncate text-sm font-semibold tracking-tight text-foreground">
                    {tool.name}
                  </h2>
                  <ArrowUpRight
                    aria-hidden="true"
                    className="size-3.5 shrink-0 text-muted-foreground transition group-hover:text-foreground motion-safe:group-hover:translate-x-0.5 motion-safe:group-hover:-translate-y-0.5"
                  />
                </div>
                <p
                  title={tool.description}
                  className="truncate text-xs leading-normal text-muted-foreground"
                >
                  {tool.description}
                </p>
                <div className="mt-auto pt-1">
                  <span className="rounded bg-muted px-1.5 py-0.5 text-[11px] text-muted-foreground">
                    {meta.footer}
                  </span>
                </div>
              </div>
            </HoverPrefetchLink>
          )
        })}
      </div>
      {tools.length === 0 ? (
        <EmptyState
          className="min-h-42.5 rounded-2xl"
          icon={
            <Center className="size-10 rounded-full bg-workspace-icon-surface dark:bg-workspace-icon-surface-dark">
              <Blocks className="size-5" />
            </Center>
          }
          title="还没有可用的工具"
          description="在「设置 → 能力开关」里启用对应能力后，工具会自动出现在这里。"
        />
      ) : null}
    </section>
  )
}
