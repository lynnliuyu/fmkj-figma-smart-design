import {
  failNoStore,
  jsonNoStore,
  readJsonObject,
  requireApiUser,
} from '@/app/api/_shared/route-helpers'
import {
  extractProjectPoints,
  hasForbiddenHaCredentialKeys,
  presentHaSyncConfig,
  sanitizeHaBindings,
  type ProjectHaSyncConfig,
} from '@/lib/ha-dashboard'
import {
  generateHaSyncToken,
  mirrorBindingsIntoTwin3d,
  parseHaSyncConfig,
} from '@/lib/ha-sync-server'
import { getPayloadClient } from '@/lib/payload'
import { canManageProject, type CollaboratorItem } from '@/lib/project-access'
import { ARCHIVED_MESSAGE, readableError } from '@/lib/project-guards'
import { withProjectLock } from '@/lib/project-lock'
import { hasAnyTwin3dShell } from '@/lib/twin3d-store'

const SYNC_ACTIONS = new Set(['rotate', 'enable', 'disable', 'revoke'])

type ProjectOwnerShape = {
  id: string | number
  name: string
  status?: string | null
  owner: Parameters<typeof canManageProject>[0]['owner']
  collaborators?: CollaboratorItem[] | null
  pointMap?: unknown
  twin3d?: unknown
  haSyncConfig?: unknown
}

/**
 * 读取项目 HA 实体绑定与脱敏同步配置（仅项目创建者 owner 可访问）。
 * 返回值绝不包含 `tokenHash`、任何同步令牌明文或用户 HA 长期令牌。
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireApiUser(request, { noStore: true })
  if (user instanceof Response) return user

  const { id } = await params
  const payload = await getPayloadClient()

  // 先用用户权限做行级存在性校验，防止探测他人项目 ID
  const accessible = await payload
    .findByID({
      collection: 'projects',
      id,
      depth: 0,
      user,
      overrideAccess: false,
      select: {
        name: true,
        status: true,
        owner: true,
        collaborators: true,
        pointMap: true,
        twin3d: true,
      },
    })
    .catch(() => null)
  if (!accessible) return failNoStore(404, '项目不存在或无权访问')

  const proj = accessible as unknown as ProjectOwnerShape
  if (!canManageProject({ owner: proj.owner, collaborators: proj.collaborators ?? [] }, user.id)) {
    return failNoStore(403, '仅项目创建者可查看或管理 Home Assistant 绑定配置')
  }

  // `haSyncConfig` 为 fieldCmsAdminOnly，严格通过 owner 校验后才由服务端读取摘要
  const internalDoc = await payload
    .findByID({
      collection: 'projects',
      id,
      depth: 0,
      overrideAccess: true,
      select: { haSyncConfig: true },
    })
    .catch(() => null)
  const cfg = parseHaSyncConfig((internalDoc as { haSyncConfig?: unknown } | null)?.haSyncConfig)
  const points = extractProjectPoints(proj.pointMap)

  return jsonNoStore({
    ok: true,
    projectId: String(proj.id),
    projectName: proj.name,
    readOnly: proj.status === 'archived',
    hasTwin3d: hasAnyTwin3dShell(proj.twin3d),
    points,
    config: presentHaSyncConfig(cfg),
  })
}

/**
 * 保存项目 HA 实体绑定并管理可撤销只读同步令牌（仅项目创建者 owner 可修改）。
 * - 拒绝任何包含 `token` / `accessToken` / `haToken` / `secret` 等凭据键名的请求体；
 * - 同步 Token 仅在 `syncAction: 'rotate'` 时一次性回传明文，库内只存 SHA-256 摘要；
 * - 若项目已生成 3D 壳体，则在同一行锁事务内镜像写入 `twin3d.shell.entityBindings`。
 */
export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireApiUser(request, { checkOrigin: true, noStore: true })
  if (user instanceof Response) return user

  const body = await readJsonObject(request)
  if (!body) return failNoStore(400, '请求体格式无效')
  if (hasForbiddenHaCredentialKeys(body)) {
    return failNoStore(400, '请勿向 Eevee 云端提交 Home Assistant 访问令牌或密钥')
  }

  const hasBindings = Object.prototype.hasOwnProperty.call(body, 'bindings')
  const rawSyncAction = body.syncAction
  const syncAction =
    typeof rawSyncAction === 'string' && rawSyncAction.trim() ? rawSyncAction.trim() : null
  if (syncAction && !SYNC_ACTIONS.has(syncAction)) {
    return failNoStore(400, `不支持的 syncAction：${syncAction}`)
  }
  if (!hasBindings && !syncAction) {
    return failNoStore(400, '请提供 bindings 或 syncAction')
  }

  const { id } = await params
  const payload = await getPayloadClient()

  // 行级存在性 + 所有者校验
  const accessible = await payload
    .findByID({
      collection: 'projects',
      id,
      depth: 0,
      user,
      overrideAccess: false,
      select: { owner: true, collaborators: true, status: true },
    })
    .catch(() => null)
  if (!accessible) return failNoStore(404, '项目不存在或无权访问')

  const outer = accessible as unknown as ProjectOwnerShape
  if (
    !canManageProject({ owner: outer.owner, collaborators: outer.collaborators ?? [] }, user.id)
  ) {
    return failNoStore(403, '仅项目创建者可修改 Home Assistant 绑定配置')
  }
  if (outer.status === 'archived') {
    return failNoStore(403, ARCHIVED_MESSAGE)
  }

  try {
    const result = await withProjectLock(payload, id, async (req) => {
      const latest = (await payload.findByID({
        collection: 'projects',
        id,
        depth: 0,
        overrideAccess: true,
        req,
        select: {
          owner: true,
          collaborators: true,
          status: true,
          pointMap: true,
          twin3d: true,
          haSyncConfig: true,
        },
      })) as unknown as ProjectOwnerShape

      if (
        !canManageProject(
          { owner: latest.owner, collaborators: latest.collaborators ?? [] },
          user.id,
        )
      ) {
        return { errorStatus: 403 as const, error: '仅项目创建者可修改 Home Assistant 绑定配置' }
      }
      if (latest.status === 'archived') {
        return { errorStatus: 403 as const, error: ARCHIVED_MESSAGE }
      }

      const currentCfg = parseHaSyncConfig(latest.haSyncConfig)
      const nowIso = new Date().toISOString()

      let nextBindings = currentCfg.bindings
      if (hasBindings) {
        const projectPoints = extractProjectPoints(latest.pointMap)
        const allowedIds = new Set(projectPoints.map((p) => p.id))
        const checked = sanitizeHaBindings(body.bindings, allowedIds)
        if (!checked.ok) return { errorStatus: 400 as const, error: checked.error }
        nextBindings = checked.bindings
      }

      let nextCfg: ProjectHaSyncConfig = {
        ...currentCfg,
        bindings: nextBindings,
        updatedAt: nowIso,
      }
      let issuedSyncToken: string | undefined

      if (syncAction === 'rotate') {
        const issued = generateHaSyncToken()
        issuedSyncToken = issued.rawToken
        nextCfg = {
          ...nextCfg,
          enabled: true,
          tokenPrefix: issued.tokenPrefix,
          tokenHash: issued.tokenHash,
          rotatedAt: nowIso,
        }
      } else if (syncAction === 'enable') {
        if (!nextCfg.tokenHash) {
          return { errorStatus: 400 as const, error: '请先生成同步令牌再启用' }
        }
        nextCfg = { ...nextCfg, enabled: true }
      } else if (syncAction === 'disable') {
        nextCfg = { ...nextCfg, enabled: false }
      } else if (syncAction === 'revoke') {
        nextCfg = {
          ...nextCfg,
          enabled: false,
          tokenPrefix: null,
          tokenHash: null,
          rotatedAt: nowIso,
        }
      }

      const nextTwin3d = hasBindings
        ? mirrorBindingsIntoTwin3d(latest.twin3d, nextBindings)
        : undefined

      await payload.update({
        collection: 'projects',
        id,
        data: {
          haSyncConfig: nextCfg,
          ...(nextTwin3d !== undefined ? { twin3d: nextTwin3d } : {}),
        } as never,
        overrideAccess: true,
        req,
        depth: 0,
      })

      return {
        config: presentHaSyncConfig(nextCfg),
        issuedSyncToken,
        mirroredToTwin3d: nextTwin3d !== undefined,
      }
    })

    if ('errorStatus' in result && result.errorStatus) {
      return failNoStore(result.errorStatus, result.error)
    }

    return jsonNoStore({
      ok: true,
      config: result.config,
      ...(result.issuedSyncToken ? { issuedSyncToken: result.issuedSyncToken } : {}),
      mirroredToTwin3d: result.mirroredToTwin3d,
    })
  } catch (error: unknown) {
    const rawStatus = (error as { status?: unknown } | null)?.status
    const status =
      typeof rawStatus === 'number' &&
      Number.isInteger(rawStatus) &&
      rawStatus >= 400 &&
      rawStatus <= 599
        ? rawStatus
        : 500
    const safeMessage =
      status >= 500 ? '保存 HA 绑定失败' : readableError(error, '保存 HA 绑定失败')
    return failNoStore(status, safeMessage)
  }
}
