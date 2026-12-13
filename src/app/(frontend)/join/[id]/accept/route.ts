import { relId } from '@/lib/access'
import { authRateLimit } from '@/lib/rate-limit'
import { appAuth } from '@/lib/app-auth'
import { getPayloadClient } from '@/lib/payload'
import { withProjectLock } from '@/lib/project-lock'
import { rejectCrossOrigin } from '@/lib/same-origin'
import {
  parseShareConfig,
  resolveRawInviteConfig,
  shareLinkState,
  type CollaboratorItem,
} from '@/lib/project-access'

const fail = (status: number, error: string) => Response.json({ ok: false, error }, { status })

/**
 * 接受项目协作邀请：
 * 仅允许已由后台开通的成员账号（已登录，或通过 mode=login 验证邮箱密码）加入项目协作者列表；
 * 不开放陌生访客自助注册，防止通过分享链接越权进入工作区。
 */
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const crossOrigin = rejectCrossOrigin(request)
  if (crossOrigin) return crossOrigin
  const { id } = await context.params
  const body = (await request.json().catch(() => ({}))) as {
    token?: string
    mode?: 'current' | 'login'
    email?: string
    password?: string
    sharePassword?: string
  }
  const token = typeof body.token === 'string' ? body.token.trim() : ''
  if (!token) return fail(400, '协作邀请链接缺少凭证')

  const payload = await getPayloadClient()
  const project = await payload
    .findByID({
      collection: 'projects',
      id,
      depth: 0,
      overrideAccess: true,
      select: {
        name: true,
        owner: true,
        collaborators: true,
        inviteConfig: true,
        shareConfig: true,
      },
    })
    .catch(() => null)
  if (!project) return fail(404, '项目不存在或已被删除')

  const rawProj = project as unknown as {
    owner?: unknown
    collaborators?: CollaboratorItem[] | null
    inviteConfig?: unknown
    shareConfig?: unknown
  }
  const state = shareLinkState(resolveRawInviteConfig(rawProj), token, body.sharePassword)
  if (state.status === 'password-required') return fail(403, '请输入正确的协作访问密码')
  if (state.status === 'expired') return fail(403, '该协作链接已过期')
  if (state.status !== 'ok') return fail(403, '该协作链接已失效或已被项目管理员关闭')

  let user = await appAuth.getCurrentUser()
  if (body.mode === 'login') {
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    const password = typeof body.password === 'string' ? body.password : ''
    const limited = authRateLimit(request, 'password', email)
    if (limited) return limited
    if (!email || !password) return fail(400, '请输入邮箱和密码')
    const res = await appAuth.login(email, password)
    if (!res.ok) return fail(401, res.error)
    user = await appAuth.getCurrentUser()
  }

  if (!user) return fail(401, '请先使用已有成员账号登录以加入项目协作')

  const uid = String(user.id)
  return withProjectLock(payload, id, async (req) => {
    const latest = await payload.findByID({
      collection: 'projects',
      id,
      depth: 0,
      overrideAccess: true,
      req,
      select: { owner: true, collaborators: true, inviteConfig: true, shareConfig: true },
    })
    const latestInvite = resolveRawInviteConfig(
      latest as unknown as { inviteConfig?: unknown; shareConfig?: unknown },
    )
    if (shareLinkState(latestInvite, token, body.sharePassword).status !== 'ok')
      return fail(403, '该协作链接已变更，请重新打开邀请链接')
    const shareConfig = parseShareConfig(latestInvite)
    const ownerId = relId(latest.owner)
    if (ownerId && ownerId !== uid) {
      const current = (latest.collaborators ?? []).map((c) => ({ ...c, user: relId(c.user)! }))
      const existing = current.find((entry) => entry.user === uid)
      if (!existing)
        current.push({ user: uid, role: shareConfig.role, joinedAt: new Date().toISOString() })
      if (existing && shareConfig.role === 'edit') existing.role = 'edit'
      if (!existing || shareConfig.role === 'edit')
        await payload.update({
          collection: 'projects',
          id,
          req,
          data: { collaborators: current },
          overrideAccess: true,
          depth: 0,
        })
      return Response.json({ ok: true, projectId: id, role: existing?.role ?? shareConfig.role })
    }
    return Response.json({ ok: true, projectId: id, role: 'owner' })
  })
}
