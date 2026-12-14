import type { Metadata } from 'next'

import { appAuth } from '@/lib/app-auth'
import { pageTitle } from '@/lib/brand'
import { redirectToLogin } from '@/lib/login-redirect'
import { isMcpFloorMediaOwnedByProject, MCP_FLOOR_PREFIX } from '@/lib/mcp-floor-media'
import { getPayloadClient } from '@/lib/payload'
import { BLANK_SHEET_URL } from '@/lib/point-markers'
import { analyzeScene, type StoredScene } from '@/lib/point-scene'
import type { WiringProjectImportSheet } from '@/lib/wiring-planner'

import { WiringStudio } from './wiring-studio'

export const metadata: Metadata = { title: pageTitle('水电布线图') }

const MEDIA_FILE_PREFIX = '/api/media/file/'

function sanitizeWiringSheetUrl(
  rawUrl: string | null | undefined,
  projectId: string,
): string | null {
  if (typeof rawUrl !== 'string') return null
  const trimmed = rawUrl.trim()
  if (!trimmed || trimmed === BLANK_SHEET_URL) return null
  if (trimmed.startsWith('/demo-plans/')) {
    return trimmed.includes('..') ? null : trimmed
  }
  if (trimmed.startsWith(MEDIA_FILE_PREFIX)) {
    const rawSegment = trimmed.slice(MEDIA_FILE_PREFIX.length).split(/[?#]/)[0] ?? ''
    let filename = ''
    try {
      filename = decodeURIComponent(rawSegment)
    } catch {
      return null
    }
    if (!filename || filename.includes('/') || filename.includes('\\') || filename.includes('..')) {
      return null
    }
    if (
      filename.toLowerCase().startsWith(MCP_FLOOR_PREFIX) &&
      !isMcpFloorMediaOwnedByProject(filename, projectId)
    ) {
      return null
    }
    return trimmed
  }
  if (/^data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml);base64,/i.test(trimmed)) {
    return trimmed
  }
  return null
}

/**
 * 水电布线图规划器（实用小工具）：
 * - 开箱展示高颜值矢量三室两厅 + 活线大弯红蓝平行布管；
 * - 纯只读加载当前登录用户有权限访问的 Eevee 项目图纸与点位（严格 `overrideAccess: false` + `user`），
 *   供用户一键导入自有户型自动分强弱电生成水电布线图；绝不写库或消耗积分。
 */
export default async function WiringPlannerPage() {
  const user = await appAuth.getCurrentUser()
  if (!user) return redirectToLogin()

  const payload = await getPayloadClient()
  const projectsRes = await payload
    .find({
      collection: 'projects',
      where: { status: { not_equals: 'archived' } },
      sort: '-updatedAt',
      limit: 16,
      depth: 0,
      user,
      overrideAccess: false,
      select: {
        name: true,
        pointMap: true,
      },
    })
    .catch(() => null)

  const projectSheets: WiringProjectImportSheet[] = []

  for (const doc of projectsRes?.docs ?? []) {
    const projectId = String(doc.id)
    const projectName =
      typeof doc.name === 'string' && doc.name.trim() ? doc.name.trim() : '未命名项目'
    const rawScene = doc.pointMap as Partial<StoredScene> | null | undefined
    if (!rawScene || !Array.isArray(rawScene.elements) || rawScene.elements.length === 0) continue

    const { sheets, areas, points } = analyzeScene(rawScene)
    const areaNameById = new Map(areas.map((a) => [a.id, a.name]))

    for (const sheet of sheets) {
      const safeUrl = sanitizeWiringSheetUrl(sheet.url, projectId)
      if (!safeUrl || sheet.width <= 0 || sheet.height <= 0) continue

      const sheetAreas = areas
        .filter((a) => a.sheetId === sheet.id)
        .map((a) => ({
          id: a.id,
          name: a.name,
          areaType: a.areaType,
          rx0: Math.max(0, Math.min(1, (a.x - sheet.x) / sheet.width)),
          ry0: Math.max(0, Math.min(1, (a.y - sheet.y) / sheet.height)),
          rx1: Math.max(0, Math.min(1, (a.x + a.width - sheet.x) / sheet.width)),
          ry1: Math.max(0, Math.min(1, (a.y + a.height - sheet.y) / sheet.height)),
        }))

      const sheetPoints = points
        .filter((p) => p.sheetId === sheet.id && p.rx !== null && p.ry !== null)
        .map((p) => ({
          id: p.id,
          deviceType: p.deviceType,
          code: p.code,
          rx: Math.max(0.01, Math.min(0.99, p.rx!)),
          ry: Math.max(0.01, Math.min(0.99, p.ry!)),
          roomName: (p.areaId ? areaNameById.get(p.areaId) : null) ?? '公共区域',
          areaId: p.areaId,
        }))

      projectSheets.push({
        projectId,
        projectName,
        sheetId: sheet.id,
        sheetName: sheet.name,
        url: safeUrl,
        width: sheet.width,
        height: sheet.height,
        mmPerUnit: sheet.mmPerUnit ?? null,
        areas: sheetAreas,
        points: sheetPoints,
      })
    }
  }

  return <WiringStudio projectSheets={projectSheets} />
}
