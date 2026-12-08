import { beforeEach, describe, expect, it, vi } from 'vitest'

// 明确断言：模块初始化阶段 getMcpBusinessTools() 绝不能触发 registry / vision / @/lib/payload 的求值（#271）。
const mocks = vi.hoisted(() => ({
  registryInitCount: 0,
  visionInitCount: 0,
  runTool: vi.fn(),
  getVisionModels: vi.fn(),
}))

vi.mock('@/plugins/ai-copilot/registry', async (importOriginal) => {
  mocks.registryInitCount += 1
  const actual = await importOriginal<typeof import('@/plugins/ai-copilot/registry')>()
  return { ...actual, runTool: mocks.runTool }
})

vi.mock('@/plugins/ai-copilot/vision', () => {
  mocks.visionInitCount += 1
  return { getVisionModels: mocks.getVisionModels }
})

// registry 在运行时引用 @/lib/payload；vitest 无 @payload-config 别名，这里仅替换客户端
vi.mock('@/lib/payload', () => ({ getPayloadClient: vi.fn() }))

import { getMcpBusinessTools } from './personal-mcp-tools'

describe('personal-mcp-tools 延迟加载与防环约束（#271）', () => {
  beforeEach(() => {
    mocks.runTool.mockReset()
    mocks.getVisionModels.mockReset()
  })

  it('调用 getMcpBusinessTools() 注册 16 个工具时不提前初始化 registry 与 vision', () => {
    const tools = getMcpBusinessTools()

    expect(mocks.registryInitCount).toBe(0)
    expect(mocks.visionInitCount).toBe(0)
    expect(Object.keys(tools).sort()).toEqual([
      'add_floor_sheet',
      'create_or_update_contract',
      'create_or_update_quote',
      'create_project',
      'create_quote_from_competitor',
      'edit_point_map',
      'get_project_details',
      'get_quote_summary',
      'import_points_json',
      'list_point_map',
      'list_projects',
      'list_proposal_templates',
      'plan_points_with_vision',
      'search_products',
      'setup_rooms_and_points',
      'update_project',
    ])

    const floorInput = tools.add_floor_sheet.input as { properties?: Record<string, unknown> }
    expect(floorInput.properties).toHaveProperty('imageBase64')
    expect(floorInput.properties).toHaveProperty('projectId')
    expect(floorInput.properties).not.toHaveProperty('detectedPoints')
    expect(floorInput.properties).not.toHaveProperty('switchToProjectId')
    expect(tools.add_floor_sheet.usesVision?.({ importMode: 'none' })).toBe(false)
    expect(tools.add_floor_sheet.usesVision?.({ importMode: 'auto' })).toBe(true)
  })

  it('仅在实际执行 reused 工具时才动态加载 registry（按需调用 getVisionModels）', async () => {
    const tools = getMcpBusinessTools()
    mocks.runTool.mockResolvedValue({ output: { projects: [] } })

    const req = {
      headers: new Headers(),
      payload: { findByID: vi.fn() },
    } as never
    const user = { id: 'u-1', collection: 'users' } as never

    const res = await tools.list_projects.run({ keyword: '湖山赋' }, req, user)
    expect(res).toEqual({ projects: [] })
    expect(mocks.registryInitCount).toBe(1)
    expect(mocks.getVisionModels).not.toHaveBeenCalled()
    expect(mocks.runTool).toHaveBeenCalledOnce()

    mocks.runTool.mockResolvedValue({ output: { ok: true } })
    await tools.add_floor_sheet.run({ projectId: 'p-1', importMode: 'none', name: '1F' }, req, user)
    expect(mocks.getVisionModels).not.toHaveBeenCalled()

    mocks.getVisionModels.mockResolvedValue(['vision-1'])
    await tools.add_floor_sheet.run(
      { projectId: 'p-1', importMode: 'auto', url: '/api/media/file/plan.png' },
      { headers: new Headers({ authorization: 'Bearer fm_mcp_test' }), payload: {} } as never,
      user,
    )
    expect(mocks.visionInitCount).toBe(1)
    expect(mocks.getVisionModels).toHaveBeenCalledWith({ userId: 'u-1' })
  })
})
