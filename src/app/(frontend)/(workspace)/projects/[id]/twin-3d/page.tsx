import { notFound } from 'next/navigation'

import { relId } from '@/lib/access'
import { getFloorplanStandardizeCost } from '@/lib/floorplan-standardize'
import { projectDisplayName } from '@/lib/project-name'
import { getTwin3dGenerateCost } from '@/lib/twin3d-credits'
import { assembleProjectTwinPayload } from '@/lib/twin3d-server'
import { inspectProjectFloorplan } from '@/lib/twin3d-vision-core'
import { getPluginFlags } from '@/plugins/state'

import { getProject } from '../project-data'
import { Twin3dWorkspace, type FloorplanPreviewSummary } from './twin-3d-workspace'

export default async function ProjectTwin3dPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { user, payload, project, archived, readOnly } = await getProject(id)

  const [doc, flags, freshUser] = await Promise.all([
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
          finalQuote: true,
          twin3d: true,
        },
      })
      .catch(() => null),
    getPluginFlags(relId(project.owner) || user.id),
    payload
      .findByID({
        collection: 'users',
        id: user.id,
        depth: 0,
        overrideAccess: true,
        select: { aiCredits: true },
      })
      .catch(() => null),
  ])

  if (!doc) notFound()

  const inspected = inspectProjectFloorplan(doc.pointMap)
  const sheetPreview: FloorplanPreviewSummary = {
    hasSheet: inspected.hasSheet,
    isStandardized: inspected.isStandardized,
    sheetId: inspected.sheet?.id ?? null,
    sheetName: inspected.sheet?.name ?? null,
    imageUrl: inspected.sheet?.previewImageUrl ?? inspected.sheet?.imageUrl ?? null,
    areaCount: inspected.areaCount,
    pointCount: inspected.pointCount,
    areaNames: inspected.areaNames,
  }

  // 页面加载绝不自动触发 3D 生成、绝不预扣积分；仅读取已有 Projects.twin3d（无则为 null）。
  const initialPayload = await assembleProjectTwinPayload({
    project: {
      id: String(project.id),
      name: doc.name,
      community: doc.community,
      platform: doc.platform,
      pointMap: doc.pointMap,
      defaultProducts: doc.defaultProducts,
      finalQuote: doc.finalQuote,
      twin3d: (doc as unknown as { twin3d?: unknown }).twin3d ?? null,
    },
    redactForShare: false,
  })

  const userCredits = Number(
    (freshUser as { aiCredits?: number | null } | null)?.aiCredits ?? user.aiCredits ?? 0,
  )

  return (
    <Twin3dWorkspace
      projectId={String(project.id)}
      projectName={projectDisplayName(project.name)}
      readOnly={readOnly}
      archived={archived}
      pluginEnabled={Boolean(flags['twin-3d'])}
      initialPayload={initialPayload}
      sheetPreview={sheetPreview}
      generateCost={getTwin3dGenerateCost()}
      standardizeCost={getFloorplanStandardizeCost()}
      initialCredits={userCredits}
    />
  )
}
