'use client'

import { useEffect } from 'react'
import { useSelectedLayoutSegment } from 'next/navigation'
import { Archive } from 'lucide-react'

import { Badge } from '@astryxdesign/core/Badge'
import { GuardedLink } from '@/components/guarded-link'
import { useWorkspaceChrome } from '@/components/workspace-chrome'
import type { ProjectRole } from '@/lib/project-access'
import { PROJECT_NAV_SECTIONS, sectionHref } from '@/lib/projects'
import { cn } from '@/lib/utils'

import { ProjectShareDialog } from './project-share-dialog'

/**
 * 项目上下文同步 + 窄屏二级阶段条。
 *
 * 桌面端（md+）项目名、三项核心主线导航（点位/报价/项目信息）与分享按钮全部
 * 融合进 40px 全局顶栏（WorkspaceShell），彻底消除双层叠高问题；
 * 窄屏（< md）由于顶栏收窄，这里保留紧凑横向阶段条以便切换。
 */
export function ProjectHeader({
  projectId,
  name,
  demo = false,
  archived,
  role = 'owner',
  collaboratorCount = 0,
}: {
  projectId: string
  name: string
  demo?: boolean
  subtitle?: string
  archived: boolean
  role?: ProjectRole
  collaboratorCount?: number
}) {
  const segment = useSelectedLayoutSegment()
  const { setProjectChrome } = useWorkspaceChrome()

  const active =
    segment === 'point-map' || segment === 'twin-3d'
      ? 'points'
      : segment === 'quotes'
        ? 'quotes'
        : segment === 'proposal' || segment === 'archive'
          ? 'proposal'
          : segment === null
            ? 'info'
            : null

  useEffect(() => {
    setProjectChrome({
      projectId,
      name,
      demo,
      archived,
      role,
      collaboratorCount,
    })
  }, [projectId, name, demo, archived, role, collaboratorCount, setProjectChrome])

  useEffect(() => {
    return () => setProjectChrome(null)
  }, [setProjectChrome])

  return (
    <header className="project-header sticky top-0 z-30 -mx-5 -mt-5 border-b border-border bg-background md:hidden">
      <div className="flex h-10 items-center justify-between gap-2 px-3">
        <div className="flex min-w-0 items-center gap-1.5">
          <h1 className="truncate text-sm font-medium text-foreground" title={name}>
            {name}
          </h1>
          {demo ? (
            <Badge
              variant="neutral"
              className="h-4 px-1 text-[10px] font-normal text-muted-foreground"
              label="示例"
            />
          ) : null}
          {archived ? <Badge variant="neutral" label="归档" icon={<Archive />} /> : null}
        </div>
        <ProjectShareDialog
          projectId={projectId}
          projectName={name}
          initialRole={role}
          initialCollaboratorCount={collaboratorCount}
        />
      </div>
      <nav
        aria-label="项目板块"
        className="flex h-9 w-full items-stretch overflow-x-auto border-t border-border px-2 [scrollbar-width:none]"
      >
        {PROJECT_NAV_SECTIONS.map((s) => {
          const isActive = s.key === active
          return (
            <GuardedLink
              key={s.key}
              href={sectionHref(projectId, s.key)}
              aria-current={isActive ? 'page' : undefined}
              className={cn(
                'relative inline-flex shrink-0 items-center px-2.5 text-xs font-medium whitespace-nowrap transition-colors',
                isActive
                  ? 'text-foreground after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:bg-primary'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {s.label}
            </GuardedLink>
          )
        })}
      </nav>
    </header>
  )
}
