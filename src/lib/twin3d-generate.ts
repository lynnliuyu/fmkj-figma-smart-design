import { relId } from '@/lib/access'
import { withPrepaidAi } from '@/lib/credit-charge'
import {
  FLOORPLAN_NOT_STANDARDIZED_CODE,
  FLOORPLAN_STANDARDIZE_REQUIRED_FOR_3D_ERROR,
} from '@/lib/floorplan-backdrop'
import { getPayloadClient } from '@/lib/payload'
import { canEditProject, type CollaboratorItem } from '@/lib/project-access'
import { ARCHIVED_MESSAGE, READONLY_COLLAB_MESSAGE } from '@/lib/project-guards'
import { getTwin3dGenerateCost, TWIN_3D_GENERATE_REASON } from '@/lib/twin3d-credits'
import type { EeveeProjectTwinPayload, Twin3dShell } from '@/lib/twin3d-payload'
import { assembleProjectTwinPayload } from '@/lib/twin3d-server'
import {
  extractTwin3dShellFromFloorplan,
  inspectProjectFloorplan,
  loadProjectFloorplanImage,
  Twin3dGenerateError,
} from '@/lib/twin3d-vision'
import { getPluginFlags } from '@/plugins/state'
import type { User } from '@/payload-types'

const lockGlobal = globalThis as typeof globalThis & {
  __fmkjTwin3dGenerateProjects?: Set<string>
  __fmkjTwin3dGenerateUsers?: Set<string>
}

const activeProjects = (lockGlobal.__fmkjTwin3dGenerateProjects ??= new Set<string>())
const activeUsers = (lockGlobal.__fmkjTwin3dGenerateUsers ??= new Set<string>())

export type GenerateTwin3dDeps = {
  extractShell?: typeof extractTwin3dShellFromFloorplan
  loadImage?: typeof loadProjectFloorplanImage
  assemblePayload?: typeof assembleProjectTwinPayload
  getFlags?: typeof getPluginFlags
}

export type GenerateTwin3dResponse =
  | {
      status: 200
      body: {
        ok: true
        charged: number
        balanceAfter: number | null
        modelId: string
        durationMs: number
        shell: Twin3dShell
        project: EeveeProjectTwinPayload
      }
    }
  | {
      status: number
      body: {
        ok: false
        error: string
        code?: string
        requiredCredits?: number
        currentBalance?: number
        refunded?: boolean
        refundedCredits?: number
      }
    }

/**
 * Generates and persists a real project `Twin3dShell` from the uploaded floorplan sheet
 * with atomic 80-credit prepaid deduction, full refund on failure, and double-click locking.
 */
export async function generateProjectTwin3d(opts: {
  projectId: string
  user: User
  mediaAuthorization?: string
  deps?: GenerateTwin3dDeps
}): Promise<GenerateTwin3dResponse> {
  const payload = await getPayloadClient()
  const projectId = String(opts.projectId).trim()
  const userId = String(opts.user.id)

  // 使用 overrideAccess 校验存在性与精确区分 404 / 403（非成员 / 只读协作者 / 已归档）
  const rawProject = await payload
    .findByID({
      collection: 'projects',
      id: projectId,
      depth: 0,
      overrideAccess: true,
      select: {
        name: true,
        community: true,
        platform: true,
        status: true,
        owner: true,
        collaborators: true,
        pointMap: true,
        defaultProducts: true,
        finalQuote: true,
        twin3d: true,
      },
    })
    .catch(() => null)

  if (!rawProject) {
    return { status: 404, body: { ok: false, error: '项目不存在或已被删除' } }
  }

  const collabs =
    (rawProject as unknown as { collaborators?: CollaboratorItem[] | null }).collaborators ?? []
  const projectAccessTarget = { owner: rawProject.owner, collaborators: collabs }
  const ownerId = relId(rawProject.owner)
  const isProjectMember = ownerId === userId || collabs.some((c) => relId(c.user) === userId)

  if (!isProjectMember) {
    return { status: 403, body: { ok: false, error: '无权操作该项目' } }
  }
  if (!canEditProject(projectAccessTarget, userId)) {
    return { status: 403, body: { ok: false, error: READONLY_COLLAB_MESSAGE } }
  }
  if (rawProject.status === 'archived') {
    return { status: 403, body: { ok: false, error: ARCHIVED_MESSAGE } }
  }

  const getFlags = opts.deps?.getFlags ?? getPluginFlags
  const flags = await getFlags(ownerId || userId)
  if (!flags['twin-3d']) {
    return {
      status: 403,
      body: { ok: false, error: '该项目尚未开启「3D 智控空间」能力，请先在设置中启用' },
    }
  }

  const inspected = inspectProjectFloorplan(rawProject.pointMap)
  if (!inspected.hasSheet || !inspected.sheet) {
    return {
      status: 400,
      body: {
        ok: false,
        code: 'FLOORPLAN_MISSING',
        error: '项目尚未上传户型图，请先在 2D 点位图上传真实户型图后再生成 3D 空间（本次未扣费）',
      },
    }
  }
  if (!inspected.isStandardized) {
    return {
      status: 400,
      body: {
        ok: false,
        code: FLOORPLAN_NOT_STANDARDIZED_CODE,
        error: FLOORPLAN_STANDARDIZE_REQUIRED_FOR_3D_ERROR,
      },
    }
  }

  const loadImage = opts.deps?.loadImage ?? loadProjectFloorplanImage
  let loadedImage: Awaited<ReturnType<typeof loadProjectFloorplanImage>>
  try {
    loadedImage = await loadImage({
      projectId: String(rawProject.id),
      sheet: inspected.sheet,
      mediaAuthorization: opts.mediaAuthorization,
    })
  } catch (err) {
    if (err instanceof Twin3dGenerateError) {
      return { status: err.status, body: { ok: false, error: err.message, code: err.code } }
    }
    return {
      status: 400,
      body: {
        ok: false,
        error: '无法读取项目户型图纸文件，请先在 2D 点位图重新上传（本次未扣费）',
      },
    }
  }

  let backdropImageUrl = inspected.sheet.imageUrl
  if (backdropImageUrl.startsWith('data:') && inspected.sheet.mediaId) {
    const mediaDoc = await payload
      .findByID({
        collection: 'media',
        id: inspected.sheet.mediaId,
        depth: 0,
        overrideAccess: true,
        select: { url: true, filename: true },
      })
      .catch(() => null)
    const cleanUrl =
      (mediaDoc?.url as string | undefined) ||
      (mediaDoc?.filename ? `/api/media/file/${encodeURIComponent(String(mediaDoc.filename))}` : '')
    if (cleanUrl) backdropImageUrl = cleanUrl
  }

  // 防并发连点：同一项目 / 同一账号进行中请求互斥，拒绝并发而不触发双扣
  if (activeProjects.has(projectId)) {
    return {
      status: 409,
      body: {
        ok: false,
        code: 'GENERATION_IN_PROGRESS',
        error: '当前项目正在生成 3D 空间，请等待完成后再试',
      },
    }
  }
  if (activeUsers.has(userId)) {
    return {
      status: 429,
      body: {
        ok: false,
        code: 'USER_GENERATION_IN_PROGRESS',
        error: '你有其他 3D 空间正在生成中，请稍后再试',
      },
    }
  }

  activeProjects.add(projectId)
  activeUsers.add(userId)

  const cost = getTwin3dGenerateCost()
  const extractShell = opts.deps?.extractShell ?? extractTwin3dShellFromFloorplan
  const assemblePayload = opts.deps?.assemblePayload ?? assembleProjectTwinPayload
  let enteredRun = false

  try {
    const { result, balance } = await withPrepaidAi(
      payload,
      {
        user: userId,
        delta: -cost,
        reason: `${TWIN_3D_GENERATE_REASON} · ${rawProject.name.slice(0, 40)}`,
      },
      async () => {
        enteredRun = true
        const extracted = await extractShell({
          userId,
          sheet: inspected.sheet!,
          areas: inspected.areas,
          imageBuffer: loadedImage.buffer,
          sourceWidth: loadedImage.sourceWidth,
          sourceHeight: loadedImage.sourceHeight,
          backdropImageUrl,
        })

        await payload.update({
          collection: 'projects',
          id: String(rawProject.id),
          data: { twin3d: extracted.shell } as never,
          user: opts.user,
          overrideAccess: false,
          depth: 0,
        })

        const twinPayload = await assemblePayload({
          project: {
            id: String(rawProject.id),
            name: rawProject.name,
            community: rawProject.community,
            platform: rawProject.platform,
            pointMap: rawProject.pointMap,
            defaultProducts: rawProject.defaultProducts,
            finalQuote: rawProject.finalQuote,
            twin3d: extracted.shell,
          },
          redactForShare: false,
        })
        if (!twinPayload) {
          throw new Twin3dGenerateError('3D 空间载荷组装失败，本次扣除积分已自动退还', 500)
        }
        return { ...extracted, twinPayload }
      },
    )

    return {
      status: 200,
      body: {
        ok: true,
        charged: cost,
        balanceAfter: balance,
        modelId: result.modelId,
        durationMs: result.durationMs,
        shell: result.shell,
        project: result.twinPayload,
      },
    }
  } catch (error) {
    const errStatus = (error as { status?: unknown } | null | undefined)?.status
    if (errStatus === 402) {
      const freshUser = await payload
        .findByID({
          collection: 'users',
          id: userId,
          depth: 0,
          overrideAccess: true,
          select: { aiCredits: true },
        })
        .catch(() => null)
      const currentBalance = Number(
        (freshUser as { aiCredits?: number | null } | null)?.aiCredits ?? opts.user.aiCredits ?? 0,
      )
      return {
        status: 402,
        body: {
          ok: false,
          code: 'INSUFFICIENT_CREDITS',
          requiredCredits: cost,
          currentBalance,
          error: `积分不足：生成本项目 3D 空间需要 ${cost} 积分，当前可用余额 ${currentBalance} 积分`,
        },
      }
    }

    const status =
      typeof errStatus === 'number' && errStatus >= 400 && errStatus < 600 ? errStatus : 500
    const baseMessage =
      error instanceof Error && /[\u4e00-\u9fff]/.test(error.message)
        ? error.message
        : enteredRun
          ? '3D 空间生成失败，扣除的积分已自动退还'
          : '3D 空间生成失败，本次未扣除积分'
    return {
      status,
      body: {
        ok: false,
        code: error instanceof Twin3dGenerateError ? error.code : undefined,
        error: baseMessage,
        ...(enteredRun ? { refunded: true, refundedCredits: cost } : {}),
      },
    }
  } finally {
    activeProjects.delete(projectId)
    activeUsers.delete(userId)
  }
}
