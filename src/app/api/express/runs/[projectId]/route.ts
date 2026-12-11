import {
  failNoStore,
  jsonNoStore,
  readJsonObject,
  requireApiUser,
} from '@/app/api/_shared/route-helpers'
import { continueExpressRun, getExpressRunByProject } from '@/lib/express-runner'

export const maxDuration = 300

type Params = { params: Promise<{ projectId: string }> }

/** 只读查询指定项目的极速方案进度与结果（校验项目归属权） */
export async function GET(_request: Request, { params }: Params) {
  const user = await requireApiUser(undefined, { noStore: true })
  if (user instanceof Response) return user
  const { projectId } = await params
  const res = await getExpressRunByProject({ projectId, user })
  return jsonNoStore(res.body, res.status)
}

/** 失败步骤断点重试（retry）或为已完成 2D 方案补生 3D 实景（generate3d） */
export async function POST(request: Request, { params }: Params) {
  const user = await requireApiUser(request, { checkOrigin: true, noStore: true })
  if (user instanceof Response) return user

  const body = await readJsonObject(request)
  const rawAction = body?.action
  if (
    rawAction !== undefined &&
    rawAction !== null &&
    rawAction !== 'retry' &&
    rawAction !== 'generate3d'
  ) {
    return failNoStore(400, '不支持的操作类型，仅支持 retry 或 generate3d')
  }
  const { projectId } = await params
  const res = await continueExpressRun({
    projectId,
    user,
    action: rawAction === 'generate3d' ? 'generate3d' : 'retry',
    mediaAuthorization: request.headers.get('authorization') ?? undefined,
  })
  return jsonNoStore(res.body, res.status)
}
