import 'server-only'

import { getPayloadClient } from '@/lib/payload'
import type { User } from '@/payload-types'
import { PLUGINS } from '@/plugins'

export async function loadAiProjects(user: User) {
  const payload = await getPayloadClient()
  const result = await payload
    .find({
      collection: 'projects',
      where: { status: { not_equals: 'archived' } },
      sort: '-updatedAt',
      limit: 12,
      pagination: false,
      depth: 0,
      user,
      overrideAccess: false,
      select: { name: true, customerName: true, platform: true, pointCount: true },
    })
    .catch(() => ({ docs: [] }))
  return result.docs.map((project) => ({
    id: String(project.id),
    name: project.name,
    customerName: project.customerName ?? null,
    platform: project.platform ?? null,
    pointCount: project.pointCount ?? 0,
  }))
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
