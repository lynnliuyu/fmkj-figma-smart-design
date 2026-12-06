import { notFound } from 'next/navigation'

import { relId } from '@/lib/access'
import { getCatalog } from '@/lib/cached-data'
import { projectDisplayName } from '@/lib/project-name'
import { buildEeveeProjectTwinPayload } from '@/lib/twin3d-payload'
import { getPluginFlags } from '@/plugins/state'

import { getProject } from '../project-data'
import { Twin3dWorkspace } from './twin-3d-workspace'

export default async function ProjectTwin3dPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { user, payload, project, archived, readOnly } = await getProject(id)

  const [doc, catalog, flags] = await Promise.all([
    payload
      .findByID({
        collection: 'projects',
        id: project.id,
        depth: 0,
        user,
        overrideAccess: false,
        select: {
          name: true,
          community: true,
          platform: true,
          pointMap: true,
          defaultProducts: true,
          twin3d: true,
        },
      })
      .catch(() => null),
    getCatalog(),
    getPluginFlags(relId(project.owner) || user.id),
  ])

  if (!doc) notFound()

  const initialPayload = buildEeveeProjectTwinPayload({
    project: {
      id: String(project.id),
      name: doc.name,
      community: doc.community,
      platform: doc.platform,
      pointMap: doc.pointMap,
      defaultProducts: doc.defaultProducts,
      twin3d: (doc as unknown as { twin3d?: unknown }).twin3d ?? null,
    },
    products: catalog.map((p) => ({
      id: p.id,
      name: p.name,
      deviceType: p.deviceType,
      status: p.status,
      price: p.price,
      brand: p.brand ? { name: p.brand.name } : null,
      image: p.image,
    })),
    redactForShare: false,
  })

  return (
    <Twin3dWorkspace
      projectId={String(project.id)}
      projectName={projectDisplayName(project.name)}
      readOnly={readOnly}
      archived={archived}
      pluginEnabled={Boolean(flags['twin-3d'])}
      initialPayload={initialPayload}
    />
  )
}
