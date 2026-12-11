import { relId } from '@/lib/access'
import { getProjectOwnerOptions } from '@/lib/cached-data'
import { fmtLongDate } from '@/lib/contracts'
import { projectDisplayName } from '@/lib/project-name'
import { getPluginFlags } from '@/plugins/state'

import { DeleteProject } from './delete-project'
import { getProject, getProjectDeals } from './project-data'
import { ProjectOverview, type ProjectOverviewData } from './project-overview'

/** 项目信息页：默认展示紧凑的核心项目档案，点「编辑信息」才进入表单；删除项目在编辑视图底部。 */
export default async function ProjectInfoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const [{ user, project, role, readOnly, archived }, deals] = await Promise.all([
    getProject(id),
    getProjectDeals(id),
  ])
  const pid = String(project.id)
  const [ownerOptions, flags] = await Promise.all([
    role === 'owner' ? getProjectOwnerOptions(project as never) : Promise.resolve(undefined),
    getPluginFlags(relId(project.owner) || user.id),
  ])

  const { quotes } = deals
  const points = project.pointCount ?? 0

  const stage: ProjectOverviewData['stage'] = archived
    ? { label: '已归档', variant: 'neutral' }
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
      owners={ownerOptions}
      readOnly={readOnly}
      twin3dEnabled={Boolean(flags['twin-3d'])}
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
