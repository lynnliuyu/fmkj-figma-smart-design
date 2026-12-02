import { createHash, randomBytes } from 'node:crypto'
import type { Payload } from 'payload'

import { relId } from '@/lib/access'
import { mcpKeyContext } from '@/lib/mcp-key-access'
import type { McpApiKey, User } from '@/payload-types'

export type McpKeySummary = Pick<McpApiKey, 'id' | 'prefix' | 'scope' | 'revokedAt' | 'lastUsedAt'>
export type McpKeyScope = McpApiKey['scope']

const selectSummary = { prefix: true, scope: true, revokedAt: true, lastUsedAt: true } as const
const hashKey = (token: string) => createHash('sha256').update(token).digest('hex')
const manage = { depth: 0, overrideAccess: false, context: mcpKeyContext('manage') } as const
const summaryOf = ({ id, prefix, scope, revokedAt, lastUsedAt }: McpKeySummary): McpKeySummary => ({
  id,
  prefix,
  scope,
  revokedAt,
  lastUsedAt,
})

export async function listMcpKeys(payload: Payload, user: User) {
  const { docs } = await payload.find({
    collection: 'mcp-api-keys',
    ...manage,
    user,
    pagination: false,
    sort: '-createdAt',
    select: selectSummary,
  })
  return docs.map(summaryOf)
}

export async function createMcpKey(payload: Payload, user: User, scope: McpKeyScope) {
  const token = 'fm_mcp_' + randomBytes(32).toString('base64url')
  const key = await payload.create({
    collection: 'mcp-api-keys',
    ...manage,
    user,
    select: selectSummary,
    data: { keyHash: hashKey(token), prefix: token.slice(0, 11), user: user.id, scope },
  })
  return { token, key: summaryOf(key) }
}

export async function revokeMcpKey(payload: Payload, user: User, id: McpApiKey['id']) {
  const { docs } = await payload.update({
    collection: 'mcp-api-keys',
    ...manage,
    user,
    where: { and: [{ id: { equals: id } }, { revokedAt: { exists: false } }] },
    data: { revokedAt: new Date().toISOString() },
    select: selectSummary,
  })
  if (docs[0]) return summaryOf(docs[0])
  const key = await payload.findByID({
    collection: 'mcp-api-keys',
    ...manage,
    user,
    id,
    select: selectSummary,
    disableErrors: true,
  })
  return key?.revokedAt ? summaryOf(key) : null
}

export async function authenticateMcpKey(payload: Payload, headers: Headers) {
  const match = /^Bearer (fm_mcp_[A-Za-z0-9_-]{43})$/i.exec(headers.get('authorization') ?? '')
  if (!match) return null
  const {
    docs: [key],
  } = await payload.find({
    collection: 'mcp-api-keys',
    depth: 0,
    limit: 1,
    overrideAccess: false,
    context: mcpKeyContext('authenticate', { hash: hashKey(match[1]) }),
    select: { scope: true, user: true },
  })
  const userId = relId(key?.user)
  if (!userId) return null
  const user = await payload.findByID({
    collection: 'users',
    id: userId,
    depth: 0,
    overrideAccess: false,
    disableErrors: true,
    context: mcpKeyContext('authenticate', { userId }),
  })
  if (user?.status !== 'active') return null
  return { key, user: { ...user, collection: 'users' as const } }
}

export async function markMcpKeyUsed(payload: Payload, key: Pick<McpApiKey, 'id'>, user: User) {
  const { docs } = await payload.update({
    collection: 'mcp-api-keys',
    depth: 0,
    user,
    overrideAccess: false,
    context: mcpKeyContext('touch'),
    where: { id: { equals: key.id } },
    data: { lastUsedAt: new Date().toISOString() },
    select: { prefix: true },
  })
  return docs.length !== 0
}
