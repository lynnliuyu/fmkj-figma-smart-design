import { notFound } from 'next/navigation'

import { relId } from '@/lib/access'
import { getEffectiveFloorplanStandardizeCost } from '@/lib/floorplan-standardize'
import { projectDisplayName } from '@/lib/project-name'
import { getTwin3dGenerateCost } from '@/lib/twin3d-credits'
import { assembleProjectTwinPayload } from '@/lib/twin3d-server'
import { inspectProjectFloorplan, listProjectTwin3dFloors } from '@/lib/twin3d-vision-core'
import { getPluginFlags } from '@/plugins/state'

import { getProject } from '../project-data'
import { Twin3dWorkspace, type FloorplanPreviewSummary } from './twin-3d-workspace'

export default async function ProjectTwin3dPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams?: Promise<{ sheetId?: string }>
}) {
  const { id } = await params
  const sp = (await searchParams) ?? {}
  const requestedSheetId = typeof sp.sheetId === 'string' ? sp.sheetId.trim() : ''
  const { user, payload, project, archived, readOnly } = await getProject(id)

  const [doc, flags, freshUser, stdCost] = await Promise.all([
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
        select: { aiCredits: true, email: true, name: true },
      })
      .catch(() => null),
    getEffectiveFloorplanStandardizeCost(payload, String(user.id)),
  ])

  if (!doc) notFound()

  const rawTwin3d = (doc as unknown as { twin3d?: unknown }).twin3d ?? null
  const floorMeta = listProjectTwin3dFloors(doc.pointMap, rawTwin3d)
  const initialSheetId =
    (requestedSheetId && floorMeta.floors.some((f) => f.sheetId === requestedSheetId)
      ? requestedSheetId
      : null) ??
    floorMeta.defaultSheetId ??
    floorMeta.floors.find((f) => f.hasShell)?.sheetId ??
    floorMeta.floors[0]?.sheetId ??
    null

  const inspected = inspectProjectFloorplan(doc.pointMap, undefined, initialSheetId ?? undefined)
  const sheetPreview: FloorplanPreviewSummary = {
    hasSheet: inspected.hasSheet,
    isStandardized: inspected.isStandardized,
    sheetId: inspected.sheet?.id ?? initialSheetId,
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
      twin3d: rawTwin3d,
    },
    redactForShare: false,
    sheetId: initialSheetId ?? undefined,
  })

  const freshUserDoc = freshUser as {
    aiCredits?: number | null
    email?: string | null
    name?: string | null
  } | null
  const userCredits = Number(freshUserDoc?.aiCredits ?? user.aiCredits ?? 0)
  const accountRemark =
    (typeof freshUserDoc?.email === 'string' && freshUserDoc.email.trim()) ||
    (typeof user.email === 'string' && user.email.trim()) ||
    (typeof freshUserDoc?.name === 'string' && freshUserDoc.name.trim()) ||
    (typeof user.name === 'string' && user.name.trim()) ||
    ''

  return (
    <Twin3dWorkspace
      projectId={String(project.id)}
      projectName={projectDisplayName(project.name)}
      readOnly={readOnly}
      archived={archived}
      pluginEnabled={Boolean(flags['twin-3d'])}
      initialPayload={initialPayload}
      sheetPreview={sheetPreview}
      floors={floorMeta.floors}
      initialSheetId={initialSheetId}
      generateCost={getTwin3dGenerateCost()}
      standardizeCost={stdCost.effectiveStandardizeCost}
      initialCredits={userCredits}
      accountRemark={accountRemark}
    />
  )
}
