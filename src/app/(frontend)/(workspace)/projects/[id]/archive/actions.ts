'use server'

import { revalidatePath } from 'next/cache'
import { APIError } from 'payload'

import { appAuth } from '@/lib/app-auth'
import { getPayloadClient } from '@/lib/payload'
import { saveDeliverables, type DeliverablesPatch } from '@/lib/services/deliverables-service'
import {
  saveShareSettings,
  type ShareSettingsPatch,
  type ShareSettingsResult,
} from '@/lib/services/share-settings-service'
import { checkWorkspaceAccess } from '@/lib/workspace-access-server'

/** 归档 / 恢复项目。归档后项目、报价、合同都只读，并从「进行中」列表移到「已归档」。 */
export async function setProjectArchived(
  projectId: string,
  archived: boolean,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const gate = await checkWorkspaceAccess()
  if (!gate.ok) return gate
  const user = await appAuth.getCurrentUser()
  if (!user) return { ok: false, error: '登录已过期，请重新登录' }
  try {
    const payload = await getPayloadClient()
    await payload.update({
      collection: 'projects',
      id: projectId,
      data: { status: archived ? 'archived' : 'active' },
      user,
      overrideAccess: false,
      depth: 0,
      select: { status: true },
    })
    try {
      revalidatePath(`/projects/${projectId}`)
      revalidatePath(`/projects/${projectId}/proposal`)
      revalidatePath('/projects')
    } catch {
      // 单测或非请求上下文中忽略 revalidatePath
    }
    return { ok: true }
  } catch (error) {
    if (error instanceof APIError && error.status < 500) return { ok: false, error: error.message }
    console.error('[projects] archive failed', error)
    return { ok: false, error: '操作失败，请稍后重试' }
  }
}

export type { DeliverablesPatch, ShareSettingsPatch, ShareSettingsResult }

/** 设置交付资料（定稿报价、交付方案模板）：规则见 src/lib/services/deliverables-service.ts，网页与小程序共用。 */
export async function setDeliverables(
  projectId: string,
  patch: DeliverablesPatch,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const gate = await checkWorkspaceAccess()
  if (!gate.ok) return gate
  const user = await appAuth.getCurrentUser()
  if (!user) return { ok: false, error: '登录已过期，请重新登录' }
  const res = await saveDeliverables(user, projectId, patch)
  if (res.ok) {
    try {
      revalidatePath(`/projects/${projectId}`)
      revalidatePath(`/projects/${projectId}/proposal`)
    } catch {
      // 单测或非请求上下文中忽略 revalidatePath
    }
  }
  return res
}

/** 保存业主分享链接设置（有效期 / 访问密码 / 开关）。规则见 lib/services/share-settings-service.ts。 */
export async function setShareSettings(
  projectId: string,
  patch: ShareSettingsPatch,
): Promise<ShareSettingsResult> {
  const gate = await checkWorkspaceAccess()
  if (!gate.ok) return gate
  const user = await appAuth.getCurrentUser()
  if (!user) return { ok: false, error: '登录已过期，请重新登录' }
  try {
    const res = await saveShareSettings(user, projectId, patch)
    if (res.ok) {
      try {
        revalidatePath(`/projects/${projectId}`)
        revalidatePath(`/projects/${projectId}/proposal`)
        revalidatePath(`/projects/${projectId}/archive`)
      } catch {
        // 单测或非请求上下文中忽略 revalidatePath
      }
    }
    return res
  } catch (error) {
    if (error instanceof APIError && error.status < 500) return { ok: false, error: error.message }
    console.error('[projects] share settings failed', error)
    return { ok: false, error: '保存失败，请稍后重试' }
  }
}
