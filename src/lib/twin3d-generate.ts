import { buildInsufficientCreditsResponse, loadEditableProjectForAi } from '@/lib/ai-pipeline-guard'
import { withPrepaidAi } from '@/lib/credit-charge'
import {
  FLOORPLAN_NOT_STANDARDIZED_CODE,
  FLOORPLAN_STANDARDIZE_REQUIRED_FOR_3D_ERROR,
} from '@/lib/floorplan-backdrop'
import { getPayloadClient } from '@/lib/payload'
import { getTwin3dGenerateCost, TWIN_3D_GENERATE_REASON } from '@/lib/twin3d-credits'
import {
  upsertTwin3dFloorShell,
  type EeveeProjectTwinPayload,
  type Twin3dFloorSummary,
  type Twin3dShell,
} from '@/lib/twin3d-payload'
import { assembleProjectTwinPayload } from '@/lib/twin3d-server'
import {
  extractTwin3dShellFromFloorplan,
  inspectProjectFloorplan,
  listProjectTwin3dFloors,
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
        sheetId?: string
        charged: number
        balanceAfter: number | null
        modelId: string
        durationMs: number
        shell: Twin3dShell
        project: EeveeProjectTwinPayload
        floors?: Twin3dFloorSummary[]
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
  sheetId?: string | null
  mediaAuthorization?: string
  deps?: GenerateTwin3dDeps
}): Promise<GenerateTwin3dResponse> {
  const payload = await getPayloadClient()
  const projectId = String(opts.projectId).trim()
  const userId = String(opts.user.id)

  // 使用 overrideAccess 校验存在性与精确区分 404 / 403（非成员 / 只读协作者 / 已归档）
  const guard = await loadEditableProjectForAi<{
    id: string | number
    name: string
    community?: string | null
    platform?: string | null
    status?: string | null
    owner?: string | null | User
    collaborators?: never
    pointMap?: unknown
    defaultProducts?: unknown
    finalQuote?: unknown
    twin3d?: unknown
  }>({
    payload,
    projectId,
    userId,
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
  if (!guard.ok) return { status: guard.status, body: { ok: false, error: guard.error } }
  const { project: rawProject, ownerId } = guard

  const getFlags = opts.deps?.getFlags ?? getPluginFlags
  const flags = await getFlags(ownerId || userId)
  if (!flags['twin-3d']) {
    return {
      status: 403,
      body: { ok: false, error: '该项目尚未开启「3D 智控空间」能力，请先在设置中启用' },
    }
  }

  const requestedSheetId = typeof opts.sheetId === 'string' ? opts.sheetId.trim() : ''
  const primarySheetId = inspectProjectFloorplan(rawProject.pointMap).sheet?.id ?? null
  const inspected = inspectProjectFloorplan(
    rawProject.pointMap,
    undefined,
    requestedSheetId || undefined,
  )
  if (!inspected.hasSheet || !inspected.sheet) {
    return {
      status: 400,
      body: {
        ok: false,
        code: 'FLOORPLAN_MISSING',
        error: requestedSheetId
          ? '未找到指定楼层图纸或该图纸尚未上传，请先在 2D 点位图确认后再生成 3D 空间（本次未扣费）'
          : '项目尚未上传户型图，请先在 2D 点位图上传真实户型图后再生成 3D 空间（本次未扣费）',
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
    const targetSheetId = inspected.sheet.id
    const floorReasonSuffix =
      inspected.sheet.name && inspected.sheet.name !== '一层平面图'
        ? ` (${inspected.sheet.name.slice(0, 12)})`
        : ''
    const { result, balance } = await withPrepaidAi(
      payload,
      {
        user: userId,
        delta: -cost,
        reason: `${TWIN_3D_GENERATE_REASON} · ${rawProject.name.slice(0, 32)}${floorReasonSuffix}`,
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

        // 合并写入 v2 多楼层存储结构：完整保留其他楼层与历史 v1 首层壳体
        const nextStoredTwin3d = upsertTwin3dFloorShell(rawProject.twin3d, {
          sheetId: targetSheetId,
          shell: extracted.shell,
          legacySheetId: primarySheetId,
        })

        await payload.update({
          collection: 'projects',
          id: String(rawProject.id),
          data: { twin3d: nextStoredTwin3d } as never,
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
            twin3d: nextStoredTwin3d,
          },
          redactForShare: false,
          sheetId: targetSheetId,
        })
        if (!twinPayload) {
          throw new Twin3dGenerateError('3D 空间载荷组装失败，本次扣除积分已自动退还', 500)
        }
        const floors = listProjectTwin3dFloors(rawProject.pointMap, nextStoredTwin3d).floors
        return { ...extracted, twinPayload, floors }
      },
    )

    return {
      status: 200,
      body: {
        ok: true,
        sheetId: targetSheetId,
        charged: cost,
        balanceAfter: balance,
        modelId: result.modelId,
        durationMs: result.durationMs,
        shell: result.shell,
        project: result.twinPayload,
        floors: result.floors,
      },
    }
  } catch (error) {
    const errStatus = (error as { status?: unknown } | null | undefined)?.status
    if (errStatus === 402) {
      return buildInsufficientCreditsResponse({
        payload,
        userId,
        fallbackBalance: opts.user.aiCredits,
        requiredCredits: cost,
        actionLabel: '生成本项目 3D 空间',
      })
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
