import { parseShareConfig } from '@/lib/project-access'
import { getProject } from '@/app/(frontend)/(workspace)/projects/[id]/project-data'

export const dynamic = 'force-dynamic'

/**
 * 为「¥20 专家 1 对 1 审方案」弹窗一键开启项目只读分享链接并返回 token（仅项目可编辑成员可调）。
 * 严守既有 shareConfig 脱敏与只读边界，绝不泄露成本或内部字段。
 */
export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await context.params
  try {
    const { payload, project, readOnly } = await getProject(id)
    if (readOnly) {
      return Response.json(
        { ok: false, error: '当前项目为只读状态，无法开启分享链接' },
        { status: 403 },
      )
    }
    const raw = (project as unknown as { shareConfig?: unknown }).shareConfig
    const next = { ...parseShareConfig(raw), enabled: true }
    await payload.update({
      collection: 'projects',
      id: project.id,
      data: { shareConfig: next } as never,
      overrideAccess: true,
      depth: 0,
    })
    return Response.json(
      { ok: true, token: next.token },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch {
    return Response.json({ ok: false, error: '开启分享链接失败，请稍后重试' }, { status: 400 })
  }
}
