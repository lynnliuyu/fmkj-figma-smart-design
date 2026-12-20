import { ContextualBackLink } from '@/components/contextual-back-link'
import { PageHeader } from '@/components/page-header'
import { CadEditor, type CadProjectOption } from '@/components/cad/cad-editor'
import { appAuth } from '@/lib/app-auth'
import { pageTitle } from '@/lib/brand'
import { redirectToLogin } from '@/lib/login-redirect'
import { getPayloadClient } from '@/lib/payload'
import { projectDisplayName } from '@/lib/project-name'

export const metadata = { title: pageTitle('CAD 编辑（预览）') }

/** CAD 编辑预览：支持打开本地 DXF，也可一键加载当前用户有权限项目的 8 图层施工 CAD（.dxf）。 */
export default async function CadEditorPage({
  searchParams,
}: {
  searchParams: Promise<{ project?: string; from?: string }>
}) {
  const user = await appAuth.getCurrentUser()
  if (!user) return redirectToLogin()

  const sp = await searchParams
  const initialProjectId =
    typeof sp.project === 'string' && sp.project.trim() ? sp.project.trim() : null

  const payload = await getPayloadClient()
  const found = await payload
    .find({
      collection: 'projects',
      user,
      overrideAccess: false,
      depth: 0,
      limit: 50,
      sort: '-updatedAt',
      where: { status: { not_equals: 'archived' } },
      select: { name: true, pointCount: true },
    })
    .catch(() => null)

  const projects: CadProjectOption[] = (found?.docs ?? []).map((doc) => ({
    id: String(doc.id),
    name: projectDisplayName(doc.name),
    pointCount: doc.pointCount ?? 0,
  }))

  // G17：从归档页跳转或超出前 50 条的项目，单独按权限补查并前置进下拉，确保回显项目名与文件名一致
  if (initialProjectId && !projects.some((p) => p.id === initialProjectId)) {
    const extra = await payload
      .findByID({
        collection: 'projects',
        id: initialProjectId,
        user,
        overrideAccess: false,
        depth: 0,
        select: { name: true, pointCount: true },
      })
      .catch(() => null)
    if (extra) {
      projects.unshift({
        id: String(extra.id),
        name: projectDisplayName(extra.name),
        pointCount: extra.pointCount ?? 0,
      })
    }
  }

  return (
    <section className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <div>
        <ContextualBackLink
          from={sp.from}
          fallbackHref={
            initialProjectId ? `/projects/${initialProjectId}/proposal` : '/capabilities/tools'
          }
        />
      </div>
      <PageHeader
        title="CAD 编辑（预览）"
        description="在浏览器里打开本地 DXF 或直接加载项目 8 图层施工 CAD 图纸（支持 AutoCAD 2010+ / 浩辰 2020+），查看图层、编辑几何并保存可编辑副本。"
      />
      <CadEditor projects={projects} initialProjectId={initialProjectId} />
    </section>
  )
}
