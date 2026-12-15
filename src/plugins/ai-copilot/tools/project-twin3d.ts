import {
  floorplanStandardizeUpstreamMessage,
  standardizeProjectFloorplan,
} from '@/lib/floorplan-standardize'
import { getPayloadClient } from '@/lib/payload'
import { generateProjectAutomationScripts } from '@/lib/project-automation-scripts'
import { generateProjectTwin3d } from '@/lib/twin3d-generate'
import { hasAnyTwin3dShell } from '@/lib/twin3d-payload'
import { assembleProjectTwinPayload } from '@/lib/twin3d-server'

import { refreshContextProject, type AiToolHandler } from './context'
import { findUserProject, toolError } from './tool-helpers'

function validArgs(
  args: Record<string, unknown>,
  opts: { allowSheetId?: boolean; allowOriginalFallback?: boolean } = {},
) {
  return (
    args &&
    !Array.isArray(args) &&
    typeof args === 'object' &&
    Object.keys(args).every((key) => {
      if (opts.allowSheetId && key === 'sheetId') {
        return (
          typeof args.sheetId === 'string' &&
          args.sheetId.trim().length > 0 &&
          args.sheetId.length <= 128
        )
      }
      if (opts.allowOriginalFallback && key === 'allowOriginalFallback') {
        return typeof args.allowOriginalFallback === 'boolean'
      }
      return false
    })
  )
}

const invalidArgs = { result: { error: '工具参数无效' }, summary: '参数无效' }
const noProject = { result: { error: '当前尚未关联项目' }, summary: '未关联项目' }

export const projectTwin3dToolHandlers = {
  async standardize_floorplan(args, ctx) {
    if (!validArgs(args, { allowSheetId: true })) return invalidArgs
    const projectId = ctx.projectId
    if (!projectId) return noProject
    ctx.notify?.('正在标准化项目户型底图…')
    const { body } = await standardizeProjectFloorplan({
      projectId,
      user: ctx.user,
      sheetId: typeof args.sheetId === 'string' ? args.sheetId.trim() : undefined,
      mediaAuthorization: ctx.mcpMediaAuthorization,
    })
    if (!body.ok) {
      const { code, requiredCredits, currentBalance, refunded, refundedCredits } = body
      const error =
        floorplanStandardizeUpstreamMessage(code, refunded ? refundedCredits : undefined) ??
        body.error
      return {
        result: {
          ok: false,
          code,
          error,
          requiredCredits,
          currentBalance,
          refunded,
          refundedCredits,
        },
        summary: error,
      }
    }
    ctx.mutated = true
    await refreshContextProject(ctx, projectId)
    return {
      result: {
        ok: true,
        sheetId: body.sheetId,
        charged: body.charged,
        balanceAfter: body.balanceAfter,
      },
      summary: '户型底图已标准化',
      href: `/projects/${encodeURIComponent(projectId)}/point-map`,
      hrefLabel: '查看标准化底图',
    }
  },
  async generate_twin_3d(args, ctx) {
    if (!validArgs(args, { allowSheetId: true, allowOriginalFallback: true })) return invalidArgs
    const projectId = ctx.projectId
    if (!projectId) return noProject
    const sheetId = typeof args.sheetId === 'string' ? args.sheetId.trim() : undefined
    const allowOriginalFallback = args.allowOriginalFallback === true
    ctx.notify?.('正在生成项目 3D 空间…')
    const { body } = await generateProjectTwin3d({
      projectId,
      user: ctx.user,
      sheetId,
      ...(allowOriginalFallback ? { allowOriginalFallback: true } : {}),
      mediaAuthorization: ctx.mcpMediaAuthorization,
    })
    if (!body.ok) return { result: body, summary: body.error }
    ctx.mutated = true
    return {
      result: {
        ok: true,
        sheetId: body.sheetId,
        charged: body.charged,
        balanceAfter: body.balanceAfter,
        roomCount: body.shell.rooms?.length ?? 0,
      },
      summary: '项目 3D 空间已生成',
      href: `/projects/${encodeURIComponent(projectId)}/twin-3d${body.sheetId ? `?sheetId=${encodeURIComponent(body.sheetId)}` : ''}`,
      hrefLabel: '打开 3D 空间',
    }
  },
  async generate_project_automation_scripts(args, ctx) {
    if (!validArgs(args, { allowSheetId: true })) return invalidArgs
    const projectId = ctx.projectId
    if (!projectId) return noProject
    const sheetId = typeof args.sheetId === 'string' ? args.sheetId.trim() : undefined
    const payload = await getPayloadClient()
    const project = await findUserProject(payload, projectId, ctx.user, {
      name: true,
      pointMap: true,
      defaultProducts: true,
      finalQuote: true,
      twin3d: true,
    })
    if (!project) return toolError('项目不存在或无权查看', '项目不可用')
    if (!hasAnyTwin3dShell(project.twin3d))
      return toolError('请先生成当前项目的 3D 空间', '项目尚未配置 3D')
    const twin = await assembleProjectTwinPayload({
      project: { ...project, id: projectId },
      redactForShare: true,
      sheetId,
    })
    const scripts = twin ? generateProjectAutomationScripts(twin) : []
    return {
      result: { ok: true, scripts },
      summary: scripts.length
        ? `已生成 ${scripts.length} 条项目自动化剧本`
        : '当前设备暂无可演示的剧本',
      href: `/projects/${encodeURIComponent(projectId)}/twin-3d`,
      hrefLabel: '查看自动化演示',
    }
  },
} satisfies Record<string, AiToolHandler>
