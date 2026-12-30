import { relId } from '@/lib/access'
import { getPayloadClient } from '@/lib/payload'
import type { User } from '@/payload-types'

const PROJECT_HREF_RE = /^\/projects\/(?!new(?:\/|$|\?))([A-Za-z0-9_-]+)/

/** 从历史消息 toolCalls[].href 中提取关联的项目 ID（兜底 #837 之前 project_id 为 NULL 的老会话，#839）。 */
export function extractProjectIdFromToolCalls(toolCalls: unknown): string | null {
  if (!Array.isArray(toolCalls)) return null
  for (const item of toolCalls) {
    if (!item || typeof item !== 'object') continue
    const href = (item as { href?: unknown }).href
    if (typeof href !== 'string') continue
    const match = PROJECT_HREF_RE.exec(href.trim())
    if (match?.[1]) return match[1]
  }
  return null
}

/** AI 会话读取与删除（网页和微信小程序共用），只能操作自己的会话。 */
export async function listConversations(user: User) {
  const payload = await getPayloadClient()
  const { docs } = await payload.find({
    collection: 'ai-conversations',
    where: { owner: { equals: user.id } },
    sort: '-updatedAt',
    limit: 30,
    depth: 0,
    user,
    overrideAccess: false,
    select: { title: true, updatedAt: true, project: true },
  })

  // 兜底匹配 #837 之前 project_id 为 NULL 的历史会话（如 81026911）：从 tool_calls[].href 提取项目 ID
  const orphanIds = docs.filter((d) => !relId(d.project)).map((d) => String(d.id))
  const inferredProjectByConv = new Map<string, string>()
  if (orphanIds.length) {
    const msgsRes = await payload
      .find({
        collection: 'ai-messages',
        where: {
          conversation: { in: orphanIds },
          role: { equals: 'assistant' },
        },
        sort: '-createdAt',
        limit: Math.min(orphanIds.length * 10, 200),
        pagination: false,
        depth: 0,
        user,
        overrideAccess: false,
        select: { conversation: true, toolCalls: true },
      })
      .catch(() => null)
    for (const msg of msgsRes?.docs ?? []) {
      const cid = relId(msg.conversation)
      if (!cid || inferredProjectByConv.has(cid)) continue
      const pid = extractProjectIdFromToolCalls(msg.toolCalls)
      if (pid) inferredProjectByConv.set(cid, pid)
    }
  }

  // 分离直接关联与兜底推断项目查询，避免异常推断 href（如非 UUID）连带清空有效直接关联的项目名（#842）
  const directProjectIds = [
    ...new Set(docs.map((d) => relId(d.project)).filter((pid): pid is string => Boolean(pid))),
  ]
  const directProjectIdSet = new Set(directProjectIds)
  const inferredProjectIds = [
    ...new Set(
      [...inferredProjectByConv.values()].filter(
        (pid): pid is string => Boolean(pid) && !directProjectIdSet.has(pid),
      ),
    ),
  ]
  const projectNames = new Map<string, string>()
  const loadProjectNames = async (ids: string[]) => {
    if (!ids.length) return
    const projectsRes = await payload
      .find({
        collection: 'projects',
        where: { id: { in: ids } },
        limit: ids.length,
        pagination: false,
        depth: 0,
        user,
        overrideAccess: false,
        select: { name: true },
      })
      .catch(() => null)
    for (const p of projectsRes?.docs ?? []) {
      projectNames.set(String(p.id), p.name)
    }
  }
  await Promise.all([loadProjectNames(directProjectIds), loadProjectNames(inferredProjectIds)])
  return docs.map((d) => {
    const id = String(d.id)
    const directProjectId = relId(d.project)
    const inferredPid = !directProjectId ? (inferredProjectByConv.get(id) ?? null) : null
    // 仅采纳当前用户确实有权读取的项目兜底关联，避免泄露已删除/无权项目 ID
    const projectId =
      directProjectId ?? (inferredPid && projectNames.has(inferredPid) ? inferredPid : null)
    return {
      id,
      title: d.title,
      updatedAt: d.updatedAt,
      projectId,
      projectName: projectId ? (projectNames.get(projectId) ?? null) : null,
    }
  })
}

export async function getConversationDetail(user: User, id: string) {
  const payload = await getPayloadClient()
  const conv = await payload
    .findByID({ collection: 'ai-conversations', id, depth: 0, user, overrideAccess: false })
    .catch(() => null)
  if (!conv) return null
  const { docs } = await payload.find({
    collection: 'ai-messages',
    where: { conversation: { equals: id } },
    sort: 'createdAt',
    limit: 200,
    depth: 0,
    user,
    overrideAccess: false,
    select: {
      role: true,
      content: true,
      model: true,
      cost: true,
      toolCalls: true,
      createdAt: true,
    },
  })
  let projectId = relId(conv.project)
  if (!projectId) {
    const checked = new Set<string>()
    for (let i = docs.length - 1; i >= 0; i--) {
      if (docs[i]?.role !== 'assistant') continue
      const inferred = extractProjectIdFromToolCalls(docs[i]?.toolCalls)
      if (!inferred || checked.has(inferred)) continue
      checked.add(inferred)
      const accessible = await payload
        .findByID({
          collection: 'projects',
          id: inferred,
          depth: 0,
          user,
          overrideAccess: false,
          select: { name: true },
        })
        .catch(() => null)
      if (accessible) {
        projectId = inferred
        break
      }
    }
  }
  return {
    projectId,
    messages: docs.map((m) => ({
      id: String(m.id),
      role: m.role,
      content: typeof m.content === 'string' ? m.content : '',
      model: m.model ?? null,
      cost: m.cost ?? null,
      toolCalls: m.toolCalls ?? null,
      createdAt: m.createdAt,
    })),
  }
}

export async function getConversationMessages(user: User, id: string) {
  const detail = await getConversationDetail(user, id)
  return detail ? detail.messages : null
}

/** 删除会话及其消息（积分流水保留）。 */
export async function deleteConversation(user: User, id: string) {
  const payload = await getPayloadClient()
  const conv = await payload
    .findByID({ collection: 'ai-conversations', id, depth: 0, user, overrideAccess: false })
    .catch(() => null)
  if (!conv) return false
  await payload.delete({
    collection: 'ai-messages',
    where: { conversation: { equals: id } },
    user,
    overrideAccess: false,
  })
  await payload.delete({ collection: 'ai-conversations', id, user, overrideAccess: false })
  return true
}
