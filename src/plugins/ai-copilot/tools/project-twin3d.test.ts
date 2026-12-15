import { beforeEach, describe, expect, it, vi } from 'vitest'

const { findByID, standardize, generate, assemble } = vi.hoisted(() => ({
  findByID: vi.fn(),
  standardize: vi.fn(),
  generate: vi.fn(),
  assemble: vi.fn(),
}))

vi.mock('@/lib/payload', () => ({ getPayloadClient: async () => ({ findByID }) }))
vi.mock('@/lib/floorplan-standardize', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/floorplan-standardize')>()),
  standardizeProjectFloorplan: standardize,
}))
vi.mock('@/lib/twin3d-generate', () => ({ generateProjectTwin3d: generate }))
vi.mock('@/lib/twin3d-server', () => ({ assembleProjectTwinPayload: assemble }))
vi.mock('./context', () => ({ refreshContextProject: vi.fn() }))

import { createDemoTwin3dShell } from '@/plugins/twin-3d'
import { REGISTERED_AI_TOOLS, runTool } from '../registry'
import type { ToolContext } from './context'
import { projectTwin3dToolHandlers as handlers } from './project-twin3d'

function context(projectId: string | null = 'current-project'): ToolContext {
  return { projectId, user: { id: 'user-12' } as ToolContext['user'], project: null }
}

describe('3D Copilot tools', () => {
  beforeEach(() => vi.resetAllMocks())

  it('declares no duplicate fees and validates the current-project scope', async () => {
    for (const [name, handler] of Object.entries(handlers)) {
      expect(REGISTERED_AI_TOOLS.find(({ spec }) => spec.name === name)?.spec).toMatchObject({
        creditCost: 0,
        scope: 'project',
      })
      expect((await handler({ projectId: 'foreign-project' }, context())).result).toMatchObject({
        error: '工具参数无效',
      })
      expect((await handler({}, context(null))).result).toMatchObject({ error: '当前尚未关联项目' })
    }
    expect((await handlers.standardize_floorplan({ sheetId: 1 }, context())).result).toMatchObject({
      error: '工具参数无效',
    })
    expect(standardize).not.toHaveBeenCalled()
    expect(generate).not.toHaveBeenCalled()
    expect(findByID).not.toHaveBeenCalled()
  })

  it('rejects malformed JSON before a paid service can run', async () => {
    const result = await runTool(
      REGISTERED_AI_TOOLS,
      {
        id: 'malformed',
        type: 'function',
        function: { name: 'generate_twin_3d', arguments: '{' },
      },
      context(),
    )
    expect(result.output).toEqual({ error: '工具参数无效' })
    expect(findByID).not.toHaveBeenCalled()
    expect(generate).not.toHaveBeenCalled()
  })

  it('uses the existing standardization authorization and exposes service failures', async () => {
    const ctx = context()
    standardize.mockResolvedValueOnce({ status: 403, body: { ok: false, error: '无权操作该项目' } })
    const denied = await handlers.standardize_floorplan({ sheetId: ' sheet-1 ' }, ctx)
    expect(standardize).toHaveBeenCalledWith(
      expect.objectContaining({ projectId: ctx.projectId, user: ctx.user, sheetId: 'sheet-1' }),
    )
    expect(denied.result).toMatchObject({ ok: false, error: '无权操作该项目' })
    expect(ctx.mutated).toBeUndefined()
    standardize.mockResolvedValueOnce({
      status: 200,
      body: { ok: true, sheetId: 'sheet-1', charged: 2 },
    })
    expect(await handlers.standardize_floorplan({}, ctx)).toMatchObject({
      result: { ok: true, sheetId: 'sheet-1', charged: 2 },
      href: '/projects/current-project/point-map',
    })
    expect(ctx.mutated).toBe(true)
  })

  it.each([
    [401, 'UPSTREAM_HTTP_ERROR'],
    [500, 'UPSTREAM_HTTP_ERROR'],
    [null, 'UPSTREAM_TIMEOUT'],
    [200, 'UPSTREAM_PARSE_ERROR'],
    [200, 'EMPTY_IMAGE'],
  ])('sanitizes contaminated standardization failures (%s, %s)', async (status, code) => {
    const raw = JSON.stringify({
      error: {
        message: 'Invalid API key provided: sk-CANARY-LEAK-KEY-998877',
        vendor_cost: 0.048,
        internal_model: 'gpt-image-1.5-internal',
      },
    })
    standardize.mockResolvedValueOnce({
      status: 502,
      body: {
        ok: false,
        code,
        error: `规范复刻上游错误 ${status}：${raw}`,
        refunded: true,
        refundedCredits: 2,
        diagnostic: raw,
      },
    })
    const { result, summary } = await handlers.standardize_floorplan({}, context())

    for (const value of [JSON.stringify(result), summary]) {
      for (const sensitive of [raw, 'sk-CANARY-LEAK-KEY-998877', 'vendor_cost', 'internal_model']) {
        expect(value).not.toContain(sensitive)
      }
    }
    expect(result).toEqual({ ok: false, code, error: summary, refunded: true, refundedCredits: 2 })
    expect(summary).toBe('规范复刻服务暂时不可用，请稍后重试（本次扣除的 2 积分已全额退还）')
  })

  it('returns the generation service balance check, refund and successful project link', async () => {
    const ctx = context()
    const insufficient = { ok: false, error: '积分不足', requiredCredits: 80, currentBalance: 15 }
    const failed = { ok: false, error: '识图失败', refunded: true, refundedCredits: 80 }
    generate
      .mockResolvedValueOnce({ status: 402, body: insufficient })
      .mockResolvedValueOnce({ status: 502, body: failed })
      .mockResolvedValueOnce({
        status: 200,
        body: { ok: true, charged: 80, balanceAfter: 30, shell: createDemoTwin3dShell() },
      })
    expect((await handlers.generate_twin_3d({}, ctx)).result).toEqual(insufficient)
    expect((await handlers.generate_twin_3d({}, ctx)).result).toEqual(failed)
    expect(ctx.mutated).toBeUndefined()
    expect(await handlers.generate_twin_3d({}, ctx)).toMatchObject({
      href: '/projects/current-project/twin-3d',
      result: { ok: true, charged: 80, balanceAfter: 30 },
    })
    expect(generate).toHaveBeenLastCalledWith(
      expect.objectContaining({ projectId: ctx.projectId, user: ctx.user }),
    )
    expect(ctx.mutated).toBe(true)

    // Issue #681 P0-2：显式传入 allowOriginalFallback=true 时透传给底层 3D 生成服务
    generate.mockResolvedValueOnce({
      status: 200,
      body: { ok: true, charged: 30, balanceAfter: 70, shell: createDemoTwin3dShell() },
    })
    await handlers.generate_twin_3d({ allowOriginalFallback: true }, ctx)
    expect(generate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        projectId: ctx.projectId,
        user: ctx.user,
        allowOriginalFallback: true,
      }),
    )
  })

  it('uses the caller’s read access and returns scripts without mutating the project', async () => {
    const ctx = context()
    findByID.mockRejectedValueOnce(new Error('Forbidden'))
    expect((await handlers.generate_project_automation_scripts({}, ctx)).result).toEqual({
      error: '项目不存在或无权查看',
    })
    expect(findByID).toHaveBeenCalledWith(
      expect.objectContaining({ id: ctx.projectId, user: ctx.user, overrideAccess: false }),
    )
    expect(assemble).not.toHaveBeenCalled()
    findByID.mockResolvedValueOnce({ twin3d: null })
    expect((await handlers.generate_project_automation_scripts({}, ctx)).result).toEqual({
      error: '请先生成当前项目的 3D 空间',
    })
    const shell = createDemoTwin3dShell()
    findByID.mockResolvedValueOnce({ id: ctx.projectId, twin3d: shell })
    assemble.mockResolvedValueOnce({ shell })
    expect((await handlers.generate_project_automation_scripts({}, ctx)).result).toMatchObject({
      ok: true,
      scripts: expect.any(Array),
    })
    expect(assemble).toHaveBeenCalledOnce()
    expect(ctx.mutated).toBeUndefined()
  })
})
