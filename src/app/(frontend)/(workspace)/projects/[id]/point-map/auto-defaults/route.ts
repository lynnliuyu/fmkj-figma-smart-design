import { relId } from '@/lib/access'
import { appAuth } from '@/lib/app-auth'
import {
  autoSelectProducts,
  isOutdoorRoom,
  isSelectionTier,
  isSmallOrUtilityRoom,
  type RoomContext,
} from '@/plugins/smart-select/auto-select'
import { getPluginFlags } from '@/plugins/state'
import { getCatalog } from '@/lib/cached-data'
import { isDeviceType } from '@/lib/device-types'
import { getPayloadClient } from '@/lib/payload'
import {
  isValidAutoDefaultProduct,
  mergeAutoSelectedDefaults,
  parseDefaults,
} from '@/lib/point-map-items'
import { analyzeScene, type StoredScene } from '@/lib/point-scene'
import { inPointScope, isPointScope } from '@/lib/point-scopes'

const fail = (status: number, error: string) => Response.json({ ok: false, error }, { status })

/**
 * 智能选型：{ tier: economy | standard | premium, overwrite?: boolean }
 * 为点位图里用到的设备类型设置默认型号；overwrite=false 时只补全还没设置的类型。
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await appAuth.getCurrentUser()
  if (!user) return fail(401, '登录已过期，请重新登录')
  const body = (await request.json().catch(() => null)) as {
    tier?: unknown
    overwrite?: unknown
    scope?: unknown
  } | null
  if (!body || !isSelectionTier(body.tier)) return fail(400, '请选择档次')
  const scope = isPointScope(body.scope) ? body.scope : 'all'

  const { id } = await params
  const payload = await getPayloadClient()
  const project = await payload
    .findByID({
      collection: 'projects',
      id,
      depth: 0,
      user,
      overrideAccess: false,
      select: { owner: true, platform: true, pointMap: true, defaultProducts: true },
    })
    .catch(() => null)
  if (!project) return fail(404, '项目不存在或已被删除')
  if (!(await getPluginFlags(relId(project.owner) || user.id))['smart-select'])
    return fail(404, '「智能选型」能力已关闭')

  const catalog = await getCatalog()
  const byId = new Map(catalog.map((p) => [p.id, p]))
  const defaults = parseDefaults(project.defaultProducts)
  const { areas, points } = analyzeScene(project.pointMap as Partial<StoredScene> | null)
  const areaById = new Map(areas.map((a) => [a.id, a]))
  const scoped = points.filter((p) => inPointScope(p.deviceType, scope))
  const roomContextsByType: Partial<Record<string, RoomContext[]>> = {}
  for (const pt of scoped) {
    const area = pt.areaId ? areaById.get(pt.areaId) : undefined
    if (area) {
      ;(roomContextsByType[pt.deviceType] ??= []).push({ areaType: area.areaType, name: area.name })
    }
  }
  const ceilingRooms = roomContextsByType['ceiling-light']
  const ceilingOnlySmallRooms = Boolean(
    ceilingRooms && ceilingRooms.length > 0 && ceilingRooms.every((r) => isSmallOrUtilityRoom(r)),
  )
  const cameraRooms = roomContextsByType.camera
  const cameraOnlyOutdoorRooms = Boolean(
    cameraRooms && cameraRooms.length > 0 && cameraRooms.every((r) => isOutdoorRoom(r)),
  )
  // 「其他设备」范围太宽，不自动选型，由设计师指定
  const inUse = [...new Set(scoped.map((p) => p.deviceType))].filter(
    (t) => isDeviceType(t) && t !== 'other',
  )
  // 已设置且通过防错配/套装/小空间客厅主灯/室内室外监控护栏的在售默认型号保留（除非要求全部重选）；
  // 历史项目曾自动写入的失效默认型号（如灯带→一体电源、吸顶灯→循环扇灯、小空间吸顶灯→160W大客厅灯、室内监控→室外枪机、全屋套装）即使 overwrite=false 也重新选型或清理。
  const targets = inUse.filter(
    (t) =>
      body.overwrite === true ||
      !(
        defaults[t] &&
        isValidAutoDefaultProduct(byId.get(defaults[t]), t, {
          excludeHighPowerLivingCeilingLight: t === 'ceiling-light' && ceilingOnlySmallRooms,
          excludeOutdoorCamera: t === 'camera' && !cameraOnlyOutdoorRooms,
        })
      ),
  )
  if (!targets.length) return Response.json({ ok: true, defaults, changed: [], missing: [] })

  const { chosen, missing } = autoSelectProducts(catalog, targets, {
    platform: project.platform,
    tier: body.tier,
    roomContextsByType,
  })
  const {
    defaults: nextDefaults,
    persisted,
    cleared,
  } = mergeAutoSelectedDefaults(defaults, byId, chosen, missing)
  if (chosen.length > 0 || cleared.length > 0) {
    try {
      await payload.update({
        collection: 'projects',
        id,
        data: { defaultProducts: persisted },
        user,
        overrideAccess: false,
        depth: 0,
        select: { updatedAt: true },
      })
    } catch (error) {
      if ((error as { status?: number })?.status === 403) return fail(403, '没有权限修改该项目')
      console.error('[auto-defaults] save failed', error)
      return fail(500, '保存失败，请稍后重试')
    }
  }
  return Response.json({
    ok: true,
    defaults: nextDefaults,
    changed: chosen.map((r) => ({
      deviceType: r.deviceType,
      productId: r.product.id,
      name: r.product.name,
      platformMatched: r.platformMatched,
    })),
    missing,
  })
}
