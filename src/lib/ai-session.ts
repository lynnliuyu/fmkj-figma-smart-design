import { getPayloadClient } from '@/lib/payload'
import type { User } from '@/payload-types'
import { PLUGINS } from '@/plugins'

const ACTIVE_PROJECT_WHERE = { status: { not_equals: 'archived' } } as const

export async function loadAiProjectsSummary(user: User) {
  const payload = await getPayloadClient()
  const [result, countResult] = await Promise.all([
    payload
      .find({
        collection: 'projects',
        where: ACTIVE_PROJECT_WHERE,
        sort: '-updatedAt',
        limit: 200,
        pagination: false,
        depth: 0,
        user,
        overrideAccess: false,
        select: { name: true, customerName: true, platform: true, pointCount: true },
      })
      .catch(() => ({ docs: [] })),
    payload
      .count({
        collection: 'projects',
        where: ACTIVE_PROJECT_WHERE,
        user,
        overrideAccess: false,
      })
      .catch(() => null),
  ])
  const projects = result.docs.map((project) => ({
    id: String(project.id),
    name: project.name,
    customerName: project.customerName ?? null,
    platform: project.platform ?? null,
    pointCount: project.pointCount ?? 0,
  }))
  return {
    projects,
    totalCount:
      typeof countResult?.totalDocs === 'number' ? countResult.totalDocs : projects.length,
  }
}

export async function loadAiProjects(user: User) {
  const { projects } = await loadAiProjectsSummary(user)
  return projects
}

export function aiSessionPlugins(disabled: readonly string[]) {
  return PLUGINS.map((plugin) => ({
    id: plugin.id,
    name: plugin.name,
    description: plugin.description,
    status: plugin.status,
    enabled: plugin.status === 'ready' && !disabled.includes(plugin.id),
    where: plugin.where,
    provides: plugin.provides,
  }))
}
