import { relId } from '@/lib/access'
import { getProjectOwnerOptions } from '@/lib/cached-data'
import { fmtLongDate } from '@/lib/contracts'
import { projectDisplayName } from '@/lib/project-name'
import { getPluginFlags } from '@/plugins/state'

import { DeleteProject } from './delete-project'
import { buildProjectVisualOverview } from './overview-summary'
import { getProject, getProjectDeals, getProjectOverviewVisuals } from './project-data'
import { ProjectOverview, type ProjectOverviewData } from './project-overview'

/** 项目总览页：直观呈现核心指标、全流程进度、户型点位预览、房间与设备分布及紧凑客户档案。 */
export default async function ProjectInfoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const [{ user, project, role, readOnly, archived }, deals, visuals] = await Promise.all([
    getProject(id),
    getProjectDeals(id),
    getProjectOverviewVisuals(id),
  ])
  const pid = String(project.id)
  const [ownerOptions, flags] = await Promise.all([
    role === 'owner' ? getProjectOwnerOptions(project as never) : Promise.resolve(undefined),
    getPluginFlags(relId(project.owner) || user.id),
  ])

  const { quotes, contract } = deals
  const twin3dEnabled = Boolean(flags['twin-3d'])
  const summary = buildProjectVisualOverview({
    projectId: pid,
    projectName: project.name,
    fallbackPointCount: project.pointCount ?? 0,
    pointMap: visuals.pointMap,
    twin3d: visuals.twin3d,
    twin3dEnabled,
    archived,
    quotes,
    quoteItemsById: visuals.quoteItemsById,
    finalQuoteId: relId(project.finalQuote),
    contract,
    contractQuoteId: relId(contract?.quote),
    share: visuals.share,
  })

  const points = summary.pointCount

  const stage: ProjectOverviewData['stage'] = archived
    ? { label: '已归档', variant: 'neutral' }
    : contract?.status === 'signed'
      ? { label: '已签约', variant: 'success' }
      : quotes.length
        ? { label: '报价中', variant: 'info' }
        : points
          ? { label: '布点中', variant: 'neutral' }
          : { label: '进行中', variant: 'neutral' }

  const data: ProjectOverviewData = {
    id: pid,
    displayName: projectDisplayName(project.name),
    customerName: project.customerName ?? null,
    customerPhone: project.customerPhone ?? null,
    community: project.community ?? null,
    address: project.address ?? null,
    platform: project.platform ?? null,
    budget: project.budget ?? null,
    notes: project.notes ?? null,
    needSummary: project.needSummary ?? null,
    updated: fmtLongDate(project.updatedAt),
    stage,
  }

  return (
    <ProjectOverview
      data={data}
      summary={summary}
      owners={ownerOptions}
      readOnly={readOnly}
      twin3dEnabled={twin3dEnabled}
      form={{
        id: pid,
        name: project.name,
        customerName: project.customerName,
        customerPhone: project.customerPhone,
        community: project.community,
        address: project.address,
        platform: project.platform,
        budget: project.budget,
        notes: project.notes,
        owner: relId(project.owner),
      }}
      danger={
        role === 'owner' ? (
          <DeleteProject projectId={pid} projectName={project.name} quoteCount={quotes.length} />
        ) : null
      }
    />
  )
}
