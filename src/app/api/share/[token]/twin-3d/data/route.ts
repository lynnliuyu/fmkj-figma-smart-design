import { failJson, jsonNoStore, pickTwinProjectFields } from '@/app/api/_shared/route-helpers'
import { resolveShareProjectAccess, toShareBackdropUrl } from '@/lib/share-link'
import { assembleProjectTwinPayload } from '@/lib/twin3d-server'
import type { ShareTwin3dFloorSummary } from '@/lib/twin3d-types'
import { listProjectTwin3dFloors } from '@/lib/twin3d-vision-core'

/** 业主免登录分享 3D 载荷接口（索引直查 + 支持按 sheetId 切层 + 私有底图代理改写 + 敏感字段脱敏） */
export async function GET(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const trimmed = (await params).token.trim()
  const url = new URL(request.url)
  const requestedSheetId = url.searchParams.get('sheetId')?.trim() || undefined

  const access = await resolveShareProjectAccess(trimmed, {
    allowDemo: true,
    checkUnlockCookie: true,
    select: {
      name: true,
      community: true,
      platform: true,
      pointMap: true,
      defaultProducts: true,
      finalQuote: true,
      twin3d: true,
    },
  })

  if (access.status === 'invalid') return failJson(404, '分享链接无效或已关闭')
  if (access.status === 'expired') return failJson(403, '分享链接已过期')
  if (access.status === 'password-required') return failJson(401, '需要输入访问密码')

  const picked = pickTwinProjectFields(
    access.project as Parameters<typeof pickTwinProjectFields>[0],
  )
  const floorMeta = listProjectTwin3dFloors(picked.pointMap, picked.twin3d)
  // 业主分享页仅暴露已生成 3D 的楼层最小公开摘要，不暴露未生成楼层或任何内部字段
  const shareFloors: ShareTwin3dFloorSummary[] = floorMeta.floors
    .filter((f) => f.hasShell)
    .map(({ sheetId, name, floorTag, areaCount, pointCount }) => ({
      sheetId,
      name,
      floorTag,
      areaCount,
      pointCount,
    }))

  const safePayload = await assembleProjectTwinPayload({
    project: picked,
    redactForShare: true,
    sheetId: requestedSheetId,
  })
  if (!safePayload) {
    return failJson(404, requestedSheetId ? '该楼层暂未生成 3D 空间' : '该方案未配置 3D 空间')
  }

  // 将本项目私有 mcp-floor-* 底图改写为带 share token 校验的只读代理路由，拒绝跨项目私有底图泄漏
  const proxiedSheet = safePayload.sheet
    ? {
        ...safePayload.sheet,
        imageUrl: toShareBackdropUrl(trimmed, safePayload.sheet.imageUrl, access.project.id),
      }
    : null
  const proxiedBackdropUrl = safePayload.shell.backdrop2d
    ? toShareBackdropUrl(trimmed, safePayload.shell.backdrop2d.imageUrl, access.project.id)
    : null
  const proxiedBackdrop2d =
    safePayload.shell.backdrop2d && proxiedBackdropUrl
      ? {
          ...safePayload.shell.backdrop2d,
          imageUrl: proxiedBackdropUrl,
        }
      : undefined
  const { backdrop2d: _ignoredBackdrop, ...shellWithoutBackdrop } = safePayload.shell

  return jsonNoStore({
    ok: true,
    activeSheetId:
      safePayload.sheet?.id ??
      requestedSheetId ??
      floorMeta.defaultSheetId ??
      shareFloors[0]?.sheetId ??
      null,
    floors: shareFloors,
    project: {
      ...safePayload,
      sheet: proxiedSheet,
      shell: {
        ...shellWithoutBackdrop,
        ...(proxiedBackdrop2d ? { backdrop2d: proxiedBackdrop2d } : {}),
      },
    },
  })
}
