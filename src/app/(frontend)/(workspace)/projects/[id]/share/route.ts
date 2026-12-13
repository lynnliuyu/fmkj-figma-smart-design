import { randomBytes } from 'node:crypto'
import type { PayloadRequest } from 'payload'

import { relId } from '@/lib/access'
import { appAuth } from '@/lib/app-auth'
import { getPayloadClient } from '@/lib/payload'
import { withProjectLock } from '@/lib/project-lock'
import { rejectCrossOrigin } from '@/lib/ai-channels-http'
import {
  getProjectRole,
  parseInviteConfig,
  presentShareConfig,
  type CollaboratorItem,
  type CollaboratorRole,
} from '@/lib/project-access'
import type { User } from '@/payload-types'

const fail = (status: number, error: string) => Response.json({ ok: false, error }, { status })

async function loadProjectWithUsers(projectId: string, req?: Partial<PayloadRequest>) {
  const payload = await getPayloadClient()
  const project = await payload
    .findByID({
      collection: 'projects',
      id: projectId,
      depth: 1,
      overrideAccess: true,
      req,
      populate: { users: { name: true, email: true } },
    })
    .catch(() => null)
  return { payload, project }
}

function serializeCollaborators(raw: unknown) {
  if (!Array.isArray(raw)) return []
  return raw
    .map((item) => {
      const c = item as CollaboratorItem
      const u = typeof c.user === 'object' && c.user ? (c.user as User) : null
      const userId = relId(c.user)
      if (!userId) return null
      return {
        userId,
        name: u?.name ?? '协作成员',
        email: u?.email ?? '',
        role: c.role === 'edit' ? ('edit' as const) : ('read' as const),
        joinedAt: c.joinedAt ?? null,
      }
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x))
}

/** 读取项目当前的协作配置、创建者信息和协作者列表。 */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await appAuth.getCurrentUser()
  if (!user) return fail(401, '登录已过期，请重新登录')
  const { id } = await context.params
  const { payload, project } = await loadProjectWithUsers(id)
  if (!project) return fail(404, '项目不存在')

  const rawProj = project as unknown as {
    owner?: unknown
    collaborators?: CollaboratorItem[] | null
    inviteConfig?: unknown
    shareConfig?: unknown
  }
  const role = getProjectRole(
    { owner: project.owner, collaborators: rawProj.collaborators },
    user.id,
  )
  if (!role) return fail(403, '你没有该项目的访问权限')

  // 协作者 /join 邀请配置独立存储在 inviteConfig，绝不触碰业主只读 shareConfig / shareToken
  const hasPersistedInvite =
    Boolean(rawProj.inviteConfig) &&
    typeof (rawProj.inviteConfig as { token?: unknown })?.token === 'string' &&
    (rawProj.inviteConfig as { token: string }).token.trim().length >= 12
  const inviteConfig = parseInviteConfig(rawProj.inviteConfig, rawProj.shareConfig)

  // 仅当项目管理员（owner）首次打开且尚未拆分 inviteConfig 时持久化到 inviteConfig
  if (role === 'owner' && !hasPersistedInvite) {
    await payload
      .update({
        collection: 'projects',
        id: project.id,
        data: { inviteConfig } as never,
        overrideAccess: true,
        depth: 0,
      })
      .catch(() => null)
  }

  const presentedInvite =
    role === 'owner'
      ? presentShareConfig(inviteConfig)
      : {
          enabled: inviteConfig.enabled,
          role: inviteConfig.role,
          token: '',
          hasPassword: Boolean(inviteConfig.passwordHash),
        }

  const ownerObj =
    typeof project.owner === 'object' && project.owner ? (project.owner as User) : null
  return Response.json({
    ok: true,
    role,
    owner: {
      id: relId(project.owner),
      name: ownerObj?.name ?? '项目创建者',
      email: ownerObj?.email ?? '',
    },
    inviteConfig: presentedInvite,
    // 保持响应键 shareConfig 向后兼容前端弹窗读取，但对应数据仅来自独立 inviteConfig
    shareConfig: presentedInvite,
    collaborators: serializeCollaborators(rawProj.collaborators),
  })
}

/** 更新协作链接配置、修改协作者权限、移除协作者或退出协作。 */
export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const crossOrigin = rejectCrossOrigin(request)
  if (crossOrigin) return crossOrigin
  const user = await appAuth.getCurrentUser()
  if (!user) return fail(401, '登录已过期，请重新登录')
  const { id } = await context.params
  const payload = await getPayloadClient()
  const body = (await request.json().catch(() => ({}))) as {
    action?: 'config' | 'collaborator' | 'leave'
    enabled?: boolean
    role?: CollaboratorRole
    resetToken?: boolean
    userId?: string
    remove?: boolean
  }

  return withProjectLock(payload, id, async (req) => {
    const { project } = await loadProjectWithUsers(id, req)
    if (!project) return fail(404, '项目不存在')
    const myRole = getProjectRole(project as never, user.id)
    const collaborators = project.collaborators ?? []
    if (body.action === 'leave') {
      if (myRole !== 'edit' && myRole !== 'read') return fail(403, '只有项目协作者可以退出协作')
      const nextCollabs = collaborators
        .filter((c) => relId(c.user) !== String(user.id))
        .map((c) => ({ user: relId(c.user)!, role: c.role, joinedAt: c.joinedAt ?? null }))
      await payload.update({
        collection: 'projects',
        id: project.id,
        req,
        data: { collaborators: nextCollabs } as never,
        overrideAccess: true,
        depth: 0,
      })
      return Response.json({ ok: true })
    }

    if (myRole !== 'owner') {
      return fail(403, '只有项目创建者（管理员）可以修改协作权限')
    }

    if (body.action === 'config') {
      const current = parseInviteConfig(
        (project as unknown as { inviteConfig?: unknown }).inviteConfig,
        project.shareConfig,
      )
      const nextConfig = {
        ...current,
        enabled: typeof body.enabled === 'boolean' ? body.enabled : current.enabled,
        role: body.role === 'edit' || body.role === 'read' ? body.role : current.role,
        token: body.resetToken ? randomBytes(16).toString('base64url') : current.token,
      }
      await payload.update({
        collection: 'projects',
        id: project.id,
        req,
        data: { inviteConfig: nextConfig } as never,
        overrideAccess: true,
        depth: 0,
      })
      const presented = presentShareConfig(nextConfig)
      return Response.json({ ok: true, inviteConfig: presented, shareConfig: presented })
    }

    if (body.action === 'collaborator' && body.userId) {
      const targetId = String(body.userId)
      const currentList = collaborators
      const nextCollabs = body.remove
        ? currentList.filter((c) => relId(c.user) !== targetId)
        : currentList.map((c) =>
            relId(c.user) === targetId
              ? { ...c, role: body.role === 'edit' ? ('edit' as const) : ('read' as const) }
              : c,
          )
      const updated = await payload.update({
        collection: 'projects',
        id: project.id,
        req,
        data: {
          collaborators: nextCollabs.map((c) => ({
            user: relId(c.user)!,
            role: c.role,
            joinedAt: c.joinedAt ?? null,
          })),
        } as never,
        overrideAccess: true,
        depth: 1,
        populate: { users: { name: true, email: true } },
      })
      const updatedRaw = updated as unknown as { collaborators?: CollaboratorItem[] | null }
      return Response.json({
        ok: true,
        collaborators: serializeCollaborators(updatedRaw.collaborators),
      })
    }

    return fail(400, '无效的协作操作')
  }).catch((error: unknown) => {
    if ((error as { status?: number })?.status === 404) return fail(404, '项目不存在')
    throw error
  })
}
