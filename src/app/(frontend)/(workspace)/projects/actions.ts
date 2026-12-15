'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'

import { appAuth } from '@/lib/app-auth'
import { relId } from '@/lib/access'
import { cloneDemoProjectForUser } from '@/lib/demo-project'
import { getPayloadClient } from '@/lib/payload'
import { DEFAULT_PLATFORM, isProjectPlatform } from '@/lib/projects'
import { saveProjectInput } from '@/lib/services/project-service'
import { assertWorkspaceAccess, checkWorkspaceAccess } from '@/lib/workspace-access-server'

export type ProjectFormState =
  | { ok: true; id: string; savedAt: number }
  | { ok: false; error: string; fieldErrors?: Record<string, string> }
  | null

export type InstantCreateProjectResult =
  | { ok: true; id: string }
  | { ok: false; unauthenticated?: boolean; error: string }

export type QuickProjectInfoResult =
  | { ok: true; id: string; name: string; customerName: string | null; community: string | null }
  | { ok: false; error: string; fieldErrors?: Record<string, string> }

const inFlightDraftCreations = new Map<string, Promise<InstantCreateProjectResult>>()

/**
 * 零表单极速新建项目：沿用用户上一个项目的主平台（默认米家），创建一个未命名草稿项目，
 * 由前端立即跳转至 `/projects/[id]/point-map`。同一用户并发双击共享单次建单请求，防止重复建单。
 */
export async function createInstantDraftProject(): Promise<InstantCreateProjectResult> {
  const gate = await checkWorkspaceAccess()
  if (!gate.ok) return gate
  const user = await appAuth.getCurrentUser()
  if (!user) return { ok: false, unauthenticated: true, error: '请先登录' }

  const userKey = String(user.id)
  const existing = inFlightDraftCreations.get(userKey)
  if (existing) return existing

  const task = (async (): Promise<InstantCreateProjectResult> => {
    try {
      const payload = await getPayloadClient()
      const last = await payload.find({
        collection: 'projects',
        where: { owner: { equals: user.id } },
        sort: '-createdAt',
        limit: 1,
        depth: 0,
        user,
        overrideAccess: false,
        select: { platform: true },
      })
      const lastPlatform = last.docs[0]?.platform
      const platform =
        isProjectPlatform(lastPlatform) && lastPlatform !== '待定' ? lastPlatform : DEFAULT_PLATFORM
      const result = await saveProjectInput(user, null, { name: '', platform })
      return result.ok ? { ok: true, id: result.id } : { ok: false, error: result.error }
    } catch (error) {
      console.error('[projects] instant draft create failed', error)
      return { ok: false, error: '创建项目失败，请重试' }
    }
  })()

  inFlightDraftCreations.set(userKey, task)
  try {
    return await task
  } finally {
    if (inFlightDraftCreations.get(userKey) === task) {
      inFlightDraftCreations.delete(userKey)
    }
  }
}

/**
 * 离开点位图前的轻量项目信息补填：仅更新项目名称、客户姓名与小区/楼盘，
 * 保留项目原有的主平台、预算、备注等全部字段，严格走 overrideAccess: false 权限校验。
 */
export async function saveQuickProjectInfo(input: {
  id: string
  name: string
  customerName?: string
  community?: string
}): Promise<QuickProjectInfoResult> {
  const gate = await checkWorkspaceAccess()
  if (!gate.ok) return gate
  const user = await appAuth.getCurrentUser()
  if (!user) return { ok: false, error: '登录已过期，请重新登录' }

  const id = String(input.id ?? '')
    .trim()
    .slice(0, 64)
  if (!id) return { ok: false, error: '项目不存在' }

  const name = String(input.name ?? '')
    .trim()
    .slice(0, 120)
  if (!name) {
    return {
      ok: false,
      error: '请填写项目名称',
      fieldErrors: { name: '请填写项目名称' },
    }
  }
  const customerName = String(input.customerName ?? '')
    .trim()
    .slice(0, 60)
  const community = String(input.community ?? '')
    .trim()
    .slice(0, 80)

  try {
    const payload = await getPayloadClient()
    const doc = await payload.update({
      collection: 'projects',
      id,
      data: {
        name,
        ...(customerName ? { customerName } : {}),
        ...(community ? { community } : {}),
      },
      user,
      overrideAccess: false,
      depth: 0,
      select: { name: true, customerName: true, community: true },
    })
    try {
      revalidatePath('/projects')
      revalidatePath(`/projects/${id}`, 'layout')
    } catch {
      // 单测环境无 Next.js 请求上下文时安全降级
    }
    return {
      ok: true,
      id: String(doc.id),
      name: doc.name,
      customerName: doc.customerName ?? null,
      community: doc.community ?? null,
    }
  } catch (error) {
    const status = (error as { status?: number })?.status
    if (status === 403) return { ok: false, error: '没有权限修改这个项目' }
    if (status === 404) return { ok: false, error: '项目不存在或已被删除' }
    console.error('[projects] quick info save failed', error)
    return { ok: false, error: '保存失败，请稍后重试' }
  }
}

/** 项目的保存规则在 src/lib/services/project-service.ts，网页和微信小程序共用。 */
export async function saveProject(
  _prev: ProjectFormState,
  form: FormData,
): Promise<ProjectFormState> {
  const gate = await checkWorkspaceAccess()
  if (!gate.ok) return gate
  const user = await appAuth.getCurrentUser()
  if (!user) return { ok: false, error: '登录已过期，请重新登录' }
  const input: Record<string, unknown> = {}
  for (const [key, value] of form.entries()) if (typeof value === 'string') input[key] = value
  const id = typeof input.id === 'string' ? input.id.trim().slice(0, 64) : ''
  delete input.id
  const result = await saveProjectInput(user, id || null, input)
  return result.ok ? { ok: true, id: result.id, savedAt: Date.now() } : result
}

/** 领取示例项目：没有示例项目的账号复制一份到自己名下（已有则不重复发放），完成后打开它。 */
export async function claimDemoProject() {
  await assertWorkspaceAccess()
  const user = await appAuth.getCurrentUser()
  if (!user) redirect('/login')
  const id = await cloneDemoProjectForUser(user.id)
  redirect(id ? `/projects/${id}` : '/projects')
}

export type DeleteProjectResult = { ok: true } | { ok: false; error: string }

/**
 * 删除项目：只有项目负责人可以删除；有已签合同的项目不能删除（请改为归档）。
 * 同时删除项目下的报价单和未签合同，AI 对话保留但解除关联。
 */
export async function deleteProject(projectId: string): Promise<DeleteProjectResult> {
  const gate = await checkWorkspaceAccess()
  if (!gate.ok) return gate
  const user = await appAuth.getCurrentUser()
  if (!user) return { ok: false, error: '登录已过期，请重新登录' }
  const id = String(projectId ?? '')
    .trim()
    .slice(0, 64)
  if (!id) return { ok: false, error: '项目不存在' }
  const payload = await getPayloadClient()
  const project = await payload
    .findByID({
      collection: 'projects',
      id,
      depth: 0,
      user,
      overrideAccess: false,
      select: { owner: true },
    })
    .catch(() => null)
  if (!project) return { ok: false, error: '项目不存在或无权访问' }
  if (relId(project.owner) !== String(user.id))
    return { ok: false, error: '只有项目负责人可以删除项目' }

  const byProject = { project: { equals: id } }
  const signed = await payload.count({
    collection: 'contracts',
    where: { and: [byProject, { status: { equals: 'signed' } }] },
    overrideAccess: true,
  })
  if (signed.totalDocs)
    return { ok: false, error: '项目已有签订的合同，不能删除。可以在「归档」中归档项目。' }

  try {
    await payload.delete({ collection: 'contracts', where: byProject, overrideAccess: true })
    await payload.delete({ collection: 'quotes', where: byProject, overrideAccess: true })
    await payload.update({
      collection: 'ai-conversations',
      where: byProject,
      data: { project: null },
      overrideAccess: true,
    })
    await payload.delete({ collection: 'projects', id, user, overrideAccess: false })
  } catch (e) {
    return {
      ok: false,
      error: e instanceof Error ? `删除失败：${e.message}` : '删除失败，请稍后再试',
    }
  }
  return { ok: true }
}
