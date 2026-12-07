import { rejectCrossOrigin } from '@/lib/ai-channels-http'
import { appAuth } from '@/lib/app-auth'
import { generateProjectTwin3d } from '@/lib/twin3d-generate'

export const maxDuration = 300

const NO_STORE = { 'Cache-Control': 'private, no-store' }

/**
 * 主动触发从本项目真实户型图生成 3D 空间壳并按定额（默认 80 积分）预扣费：
 * - 校验同源 CSRF、登录态 (401)、编辑权与非归档 (403)、已有真实户型图 (400)、并发互斥 (409/429)；
 * - 余额不足返回 402（0 扣费）；识别/校验/落库任一步失败自动全额退款并保持 Projects.twin3d 不变。
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const crossOrigin = rejectCrossOrigin(request)
  if (crossOrigin) return crossOrigin

  const user = await appAuth.getCurrentUser()
  if (!user) {
    return Response.json(
      { ok: false, error: '登录已过期，请重新登录' },
      { status: 401, headers: NO_STORE },
    )
  }

  const { id } = await params
  const res = await generateProjectTwin3d({
    projectId: id,
    user,
    mediaAuthorization: request.headers.get('authorization') ?? undefined,
  })
  return Response.json(res.body, { status: res.status, headers: NO_STORE })
}
