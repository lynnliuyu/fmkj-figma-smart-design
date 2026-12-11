import { notFound, redirect } from 'next/navigation'

import { resolveDocSetup, type DocSetup } from '@/documents/registry'
import type { DocKind } from '@/documents/types'
import { appAuth } from '@/lib/app-auth'
import {
  isPointScope,
  loadProjectDocs,
  POINT_SCOPES,
  type PointScope,
  type ProjectDocsData,
} from '@/lib/project-docs'
import { projectDisplayName } from '@/lib/project-name'

export type PrintToolbarOption = { value: string; label: string; href: string }
export type PrintToolbarGroup = { label: string; value: string; options: PrintToolbarOption[] }

/** 统一上海时区打印日期格式（long: 2026年12月12日；compact: 2026/12/12） */
export function formatPrintDate(compact = false): string {
  return new Date().toLocaleDateString(
    'zh-CN',
    compact
      ? { timeZone: 'Asia/Shanghai' }
      : { timeZone: 'Asia/Shanghai', year: 'numeric', month: 'long', day: 'numeric' },
  )
}

/** 项目完整地址拼接（小区 + 详细地址） */
export function projectAddressOf(project: {
  community?: string | null
  address?: string | null
}): string {
  return [project.community, project.address].filter(Boolean).join(' ')
}

/** 按点位代号自然序排序（K1, K2, K10） */
export const byPointCode = (a: { code: string }, b: { code: string }) =>
  a.code.localeCompare(b.code, 'en', { numeric: true })

/** 鉴权门禁：未登录跳转至登录页并携带打印回跳地址 */
export async function requirePrintUser(projectId: string, slug: string) {
  const user = await appAuth.getCurrentUser()
  if (!user) redirect(`/login?from=/print/projects/${projectId}/${slug}`)
  return user
}

/**
 * 通用项目打印页数据加载器：鉴权 → 载入项目文档 → 解析文档风格与公司抬头。
 * 保持与各打印页原有鉴权、404、默认 scope 及风格解析逻辑 100% 一致。
 */
export async function loadProjectPrintContext(opts: {
  projectId: string
  slug: string
  searchParams: { style?: string; layout?: string; scope?: string; quoteId?: string }
  docKind?: DocKind
  useScope?: boolean
  compactDate?: boolean
}): Promise<{
  user: NonNullable<Awaited<ReturnType<typeof appAuth.getCurrentUser>>>
  docs: ProjectDocsData
  setup: DocSetup
  scope: PointScope
  date: string
  address: string
  projectName: string
}> {
  const user = await requirePrintUser(opts.projectId, opts.slug)
  const scope: PointScope =
    opts.useScope && isPointScope(opts.searchParams.scope) ? opts.searchParams.scope : 'all'
  const docs = await loadProjectDocs(
    opts.projectId,
    user,
    opts.useScope ? scope : undefined,
    opts.useScope ? (opts.searchParams.quoteId ?? null) : undefined,
  )
  if (!docs) notFound()
  const setup = await resolveDocSetup(
    opts.docKind ?? 'checklist',
    opts.searchParams,
    docs.owner?.id ?? user.id,
  )
  return {
    user,
    docs,
    setup,
    scope,
    date: formatPrintDate(opts.compactDate),
    address: projectAddressOf(docs.project),
    projectName: projectDisplayName(docs.project.name),
  }
}

/** 打印工具栏：多项目快速切换分组（最多展示前 5 个项目） */
export function projectSwitchGroup(
  projectList: ProjectDocsData['projectList'],
  currentId: string,
  buildHref: (projectId: string) => string,
): PrintToolbarGroup[] {
  if (projectList.length <= 1) return []
  return [
    {
      label: '项目',
      value: currentId,
      options: projectList.slice(0, 5).map((p) => ({
        value: p.id,
        label: `${p.name}（${p.pointCount}点）`,
        href: buildHref(p.id),
      })),
    },
  ]
}

/** 打印工具栏：点位范围切换分组 */
export function scopeSwitchGroup(
  scope: PointScope,
  buildHref: (nextScope: PointScope) => string,
): PrintToolbarGroup {
  return {
    label: '范围',
    value: scope,
    options: POINT_SCOPES.map((s) => ({
      value: s.value,
      label: s.label,
      href: buildHref(s.value),
    })),
  }
}

/** 打印工具栏：视觉风格切换分组（多于 1 种风格时展示） */
export function styleSwitchGroup(
  setup: Pick<DocSetup, 'style' | 'styles'>,
  buildHref: (styleId: string) => string,
): PrintToolbarGroup[] {
  if (setup.styles.length <= 1) return []
  return [
    {
      label: '风格',
      value: setup.style.id,
      options: setup.styles.map((s) => ({
        value: s.id,
        label: s.name,
        href: buildHref(s.id),
      })),
    },
  ]
}
