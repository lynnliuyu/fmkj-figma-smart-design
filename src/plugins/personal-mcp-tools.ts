import type { mcpPlugin } from '@payloadcms/plugin-mcp'
import type { PayloadRequest } from 'payload'

import { relId } from '@/lib/access'
import { MCP_FLOOR_MAX_BASE64 } from '@/lib/mcp-floor-media'
import { sceneAreas, type StoredScene } from '@/lib/point-scene'
import type { ProjectsSelect, User } from '@/payload-types'
import { allAiToolSpecs } from '@/plugins/ai-catalog'
import { isWhitelistedTool } from '@/plugins/harness-mcp/config'

type PluginOptions = NonNullable<Parameters<typeof mcpPlugin>[0]>
type ToolConfig = NonNullable<PluginOptions['tools']>[string]
type JsonSchemaType = NonNullable<ToolConfig['input']>

type ToolHandler = (
  input: Record<string, unknown>,
  req: PayloadRequest,
  user: User,
) => Promise<unknown>

const projectId = { type: 'string', format: 'uuid', description: '项目 ID' } as const
const projectInput: JsonSchemaType = {
  type: 'object',
  properties: { projectId },
  required: ['projectId'],
  additionalProperties: false,
}
const denied = { error: '项目不存在或无权访问' }

const projectFields = {
  name: true,
  customerName: true,
  community: true,
  address: true,
  platform: true,
  budget: true,
  status: true,
  pointCount: true,
} as const

async function findProject<Select extends ProjectsSelect>(
  req: PayloadRequest,
  user: User,
  id: string,
  select: Select,
) {
  return req.payload.findByID({
    collection: 'projects',
    id,
    depth: 0,
    user,
    overrideAccess: false,
    select,
    disableErrors: true,
  })
}

const projectDetails: ToolHandler = async (input, req, user) => {
  const project = await findProject(req, user, String(input.projectId), {
    ...projectFields,
    pointMap: true,
  })
  if (!project) return denied
  const { pointMap, ...fields } = project
  const scene = pointMap as Partial<StoredScene> | null
  return {
    project: {
      ...fields,
      roomCount: Array.isArray(scene?.elements) ? sceneAreas(scene.elements, []).length : 0,
      url: `/projects/${project.id}`,
    },
  }
}

const quoteSummary: ToolHandler = async (input, req, user) => {
  const id = String(input.projectId)
  if (!(await findProject(req, user, id, projectFields))) return denied
  const { docs, totalDocs } = await req.payload.find({
    collection: 'quotes',
    where: { project: { equals: id } },
    sort: '-updatedAt',
    limit: 25,
    depth: 0,
    user,
    overrideAccess: false,
    select: {
      title: true,
      status: true,
      productTotal: true,
      feeTotal: true,
      discount: true,
      total: true,
      items: true,
    },
  })
  return {
    totalDocs,
    quotes: docs.map(({ items, ...quote }) => ({
      ...quote,
      items:
        items?.map(({ id, name, quantity, price, product }) => ({
          id,
          name,
          quantity,
          price,
          productId: relId(product),
        })) ?? [],
    })),
  }
}

const proposalTemplates: ToolHandler = async (_input, req, user) => {
  const { docs } = await req.payload.find({
    collection: 'proposal-templates',
    where: { enabled: { equals: true } },
    sort: 'sortOrder',
    pagination: false,
    depth: 0,
    user,
    overrideAccess: false,
    select: { name: true, slug: true, theme: true, framework: true },
  })
  return { templates: docs }
}

function readTool(description: string, input: JsonSchemaType, run: ToolHandler) {
  return { description, input, readOnly: true, destructive: false, run }
}

// Explicit per-tool approval is required, even for tools that share the same permissions.
const reused = {
  list_projects: { readOnly: true, destructive: false },
  search_products: { readOnly: true, destructive: false },
  create_project: { readOnly: false, destructive: false },
  update_project: { readOnly: false, destructive: true },
  list_point_map: { readOnly: true, destructive: false },
  edit_point_map: { readOnly: false, destructive: true },
  add_floor_sheet: { readOnly: false, destructive: true },
  plan_points_with_vision: { readOnly: false, destructive: true },
  import_points_json: { readOnly: false, destructive: true },
  setup_rooms_and_points: { readOnly: false, destructive: true },
  create_or_update_quote: { readOnly: false, destructive: true },
  create_quote_from_competitor: { readOnly: false, destructive: false },
  create_or_update_contract: { readOnly: false, destructive: true },
} as const

export type McpBusinessTool = {
  description: string
  input: JsonSchemaType
  readOnly: boolean
  destructive: boolean
  usesVision?: (input: Record<string, unknown>) => boolean
  run: ToolHandler
}

export function getMcpBusinessTools(): Record<string, McpBusinessTool> {
  const tools: Record<string, McpBusinessTool> = {
    get_project_details: readTool('查看有权访问的项目详情', projectInput, projectDetails),
    get_quote_summary: readTool(
      '查看指定项目的报价状态、金额与行项目摘要',
      projectInput,
      quoteSummary,
    ),
    list_proposal_templates: readTool(
      '列出已启用的方案模板',
      { type: 'object', additionalProperties: false },
      proposalTemplates,
    ),
  }
  const specsByName = new Map(allAiToolSpecs().map((spec) => [spec.name, spec]))
  for (const [name, effects] of Object.entries(reused)) {
    // 模块初始化阶段仅读取纯静态工具规格（ai-catalog），延后到调用期再加载 registry / vision，
    // 彻底切断 @payload-config ↔ ai-copilot/registry 的顶层 TLA 循环依赖（#271）。
    const spec = specsByName.get(name)
    if (!spec || !isWhitelistedTool(name, spec.permissions)) continue
    const parameters = spec.parameters as
      | { properties?: Record<string, unknown>; required?: string[] }
      | undefined
    const properties = { ...parameters?.properties }
    const required = parameters?.required?.filter((key) => key !== 'projectId') ?? []
    delete properties.switchToProjectId
    if (name === 'add_floor_sheet') {
      delete properties.detectedPoints
      properties.imageBase64 = {
        type: 'string',
        maxLength: MCP_FLOOR_MAX_BASE64,
        description: '原始 Base64 图片（最大 10MB，不含 data URL 前缀）',
      }
      properties.mimeType = { type: 'string', enum: ['image/png', 'image/jpeg', 'image/webp'] }
      properties.url = { type: 'string', description: '当前项目图纸的站内 /api/media/file/… 路径' }
    }
    const usesVision =
      name === 'plan_points_with_vision'
        ? () => true
        : name === 'add_floor_sheet'
          ? (input: Record<string, unknown>) => input.importMode !== 'none'
          : undefined
    const projectScoped = spec.scope === 'project'
    if (projectScoped) {
      properties.projectId = projectId
      required.push('projectId')
    }
    tools[name] = {
      ...effects,
      usesVision,
      description:
        name === 'add_floor_sheet'
          ? '上传 PNG/JPG/WebP 或挂载项目已有户型图。指定 importMode=none 纯挂载，站内视觉模型调用为 0；其余模式尝试视觉识别。'
          : name === 'list_projects'
            ? '列出本人负责或参与协作的项目，可按状态或关键词筛选'
            : spec.description.replaceAll('get_project_details', 'get_quote_summary'),
      input: {
        type: 'object',
        properties,
        required,
        additionalProperties: false,
      } as JsonSchemaType,
      async run(args, req, user) {
        const id = projectScoped ? String(args.projectId) : null
        const allowedArgs = Object.fromEntries(
          Object.entries(args).filter(([key]) => Object.hasOwn(properties, key)),
        )
        // The quote ID must belong to the same authorized project as the requested operation.
        const quoteId = typeof allowedArgs.quoteId === 'string' ? allowedArgs.quoteId.trim() : ''
        if (id && quoteId) {
          const quote = await req.payload.findByID({
            collection: 'quotes',
            id: quoteId,
            depth: 0,
            user,
            overrideAccess: false,
            select: { project: true },
            disableErrors: true,
          })
          if (relId(quote?.project) !== id) return { error: '报价不存在或不属于指定项目' }
        }
        const needVision = Boolean(usesVision?.(allowedArgs))
        const [{ REGISTERED_AI_TOOLS, runTool }, visionMod] = await Promise.all([
          import('@/plugins/ai-copilot/registry'),
          needVision ? import('@/plugins/ai-copilot/vision') : Promise.resolve(null),
        ])
        const tool = REGISTERED_AI_TOOLS.find((candidate) => candidate.spec.name === name)
        if (!tool) return { error: '工具暂不可用' }
        const result = await runTool(
          [tool],
          {
            id: name,
            type: 'function',
            function: { name, arguments: JSON.stringify(allowedArgs) },
          },
          {
            user,
            projectId: id,
            project: null,
            mcp: true,
            mcpMediaAuthorization: needVision
              ? (req.headers.get('authorization') ?? undefined)
              : undefined,
            visionModels:
              needVision && visionMod
                ? await visionMod.getVisionModels({ userId: user.id })
                : undefined,
          },
        )
        return result.output
      },
    }
  }
  return tools
}
