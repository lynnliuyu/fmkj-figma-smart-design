import { rejectCrossOrigin } from '@/lib/ai-channels-http'
import { appAuth } from '@/lib/app-auth'
import { continueExpressRun, getExpressRunByProject } from '@/lib/express-runner'

export const maxDuration = 300

const NO_STORE = { 'Cache-Control': 'private, no-store' }

/**
 * 只读查询指定项目的极速方案进度、规范化底图、点位统计、双身份报价单与 3D 空间结果。
 * 严格校验当前登录用户对项目的读取归属权。
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const user = await appAuth.getCurrentUser()
  if (!user) {
    return Response.json(
      { ok: false, error: '登录已过期，请重新登录' },
      { status: 401, headers: NO_STORE },
    )
  }

  const { projectId } = await params
  const res = await getExpressRunByProject({ projectId, user })
  return Response.json(res.body, { status: res.status, headers: NO_STORE })
}

/**
 * 支持对失败步骤断点重试（`action: 'retry'`）或为已完成的 2D 方案补生 3D 实景（`action: 'generate3d'`）。
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const crossOrigin = rejectCrossOrigin(request)
  if (crossOrigin) return crossOrigin

  const user = await appAuth.getCurrentUser()
  if (!user) {
    return Response.json(
      { ok: false, error: '登录已过期，请重新登录' },
      { status: 401, headers: NO_STORE },
    )
  }

  const body = (await request.json().catch(() => null)) as { action?: unknown } | null
  if (
    body?.action !== undefined &&
    body.action !== null &&
    body.action !== 'retry' &&
    body.action !== 'generate3d'
  ) {
    return Response.json(
      { ok: false, error: '不支持的操作类型，仅支持 retry 或 generate3d' },
      { status: 400, headers: NO_STORE },
    )
  }
  const action = body?.action === 'generate3d' ? 'generate3d' : 'retry'
  const { projectId } = await params
  const res = await continueExpressRun({
    projectId,
    user,
    action,
    mediaAuthorization: request.headers.get('authorization') ?? undefined,
  })
  return Response.json(res.body, { status: res.status, headers: NO_STORE })
}
