import { dwgConverterPlugin } from './dwg-converter'
import { PLUGIN_AI_SPECS } from './ai-catalog'
import { PLUGIN_DOC_STYLES } from './doc-styles/styles'
import { TWIN_3D_PLUGIN_META } from './twin-3d'
import type { AppPlugin, PluginCategory, PluginId, PluginStage } from './types'

export type { AppPlugin, PluginCategory, PluginId, PluginStage } from './types'
export { PLUGIN_CATEGORIES, PLUGIN_STAGES } from './types'
export {
  PLUGIN_AI_SPECS,
  allAiSkillSpecs,
  allAiToolSpecs,
  validatePluginAiPermissions,
} from './ai-catalog'
export {
  AI_PERMISSIONS,
  type AiKnowledgeEntry,
  type AiPermission,
  type AiSkillSpec,
  type AiToolSpec,
  type PluginAiSpec,
} from './ai-types'

const pmHref = (id: string) => `/projects/${id}/point-map`
const PLUGIN_EXTRAS: Partial<Record<PluginId, Partial<Omit<AppPlugin, 'ai'>>>> = {
  'doc-styles': {
    entry: { label: '报价单换风格', href: (id) => `/projects/${id}/quotes` },
    provides: PLUGIN_DOC_STYLES.map((s) => s.name),
    docStyles: PLUGIN_DOC_STYLES,
  },
  proposal: { entry: { label: '生成方案', href: (id) => `/print/projects/${id}/proposal` } },
  'room-insights': { entry: { label: '查看房间分析', href: pmHref } },
  'smart-select': { entry: { label: '一键选型', href: pmHref } },
  'ai-import': { entry: { label: 'AI 识别图纸', href: pmHref } },
  'dwg-import': {
    entry: { label: '导入 DWG', href: pmHref },
    payload: dwgConverterPlugin({
      endpoint: process.env.DWG_CONVERTER_URL,
      token: process.env.DWG_CONVERTER_TOKEN,
    }),
  },
  'after-sales': { entry: { label: '售后维保', href: (id) => `/projects/${id}/after-sales` } },
  'cad-editor': { entry: { label: '打开 CAD 编辑器', href: () => '/capabilities/cad' } },
  'business-card': { entry: { label: '打开名片', href: () => '/capabilities/business-card' } },
}

/** 列：id | category | stage | tagline | name | description | where | provides(顿号分隔) */
const PLUGIN_SPEC = `
ai-copilot|ai|global|在任何页面直接问 AI，让它帮你识图、选型、写说明|AI 助手|通过悬浮对话识别图纸、规划点位、选型和处理报价与合同。|工作台右下角 AI 气泡|悬浮对话、技能模板、识图与布点、项目操作
doc-styles|template|quote|报价单、合同换上更多高级排版风格|文档风格包|为报价单、点位图、合同和交底清单解锁 ${PLUGIN_DOC_STYLES.length} 套扩展视觉风格（与方案模板配套）。|打印页顶部「风格」切换、设置 → 文档模板|
proposal|template|quote|点位和预算一键变成给业主看的横版方案|方案演示|将点位图、房间分析与预算一键生成 A4 横版提案并导出 PDF。|项目 → 点位「打印 / 方案」、项目 → 归档|方案预览、服务交付页
room-insights|tool|design|逐个房间检查漏配，顺手推荐联动场景|房间智能分析|按房间类型评估点位完整度，提供缺失提醒与联动场景建议。|项目 → 点位「区域」面板、方案演示|配置完整度、补充建议、场景推荐
smart-select|tool|design|按平台和预算档位，一键给全屋选好型号|智能选型|按生态平台与预算档位，一键匹配全屋各设备类型的默认型号。|项目 → 点位「统计与默认型号」|一键选型
ai-import|ai|design|让 AI 读图纸，自动生成点位|AI 识别导入|识别标准图纸中的开关插座与点位符号，支持导入导出点位 JSON。|项目 → 点位「AI 识别」标签页|识别提示词、导入识别结果、导出点位 JSON
dwg-import|tool|design|CAD 图纸直接导入成户型底图|DWG 导入|上传 CAD DWG 图纸并自动转换为标准户型底图。|项目 → 点位「导入 DWG」|导入 DWG
after-sales|tool|after|质保、检修与配置备份都有记录|售后维保记录|按合同质保期自动倒计时，登记交付验收、巡检、上门检修与设备更换，留存全屋设备台账作为配置备份，并打印售后维保卡。|项目 → 归档 →「售后维保」、项目工具箱|质保倒计时、维保记录、配置备份、售后维保卡
ha-mcp|ai|global|助手直接读取并把控客户现场的真实设备|智能家居现场对接（HA-MCP）|通过 MCP 协议连接客户现场的 Home Assistant：读取真实设备与状态、搜索实体、按区域核对点位，也能直接开关设备做现场调试。不中转 HA 的运维能力（改 YAML、装 HACS、备份）。|AI 对话（助手工具）、能力中心 → AI 能力|设备总览、实体搜索、区域核对、历史排查、系统健康、设备控制
cad-editor|tool|design|在浏览器里打开 DXF、改几何、存一份可编辑副本|CAD 编辑（预览）|基于 MLightCAD 的浏览器端 CAD 编辑预览：DXF 本地解析、图层开关、移动/删除几何、保存 DXF 副本并重新打开。图纸不上传、不外发。DWG 因上游解析器许可证（GPL-3.0 / 商业授权）暂未启用。|能力中心 → 工具、/capabilities/cad|DXF 打开/缩放、图层查看、移动/删除几何、DXF 副本保存、重开核对
business-card|tool|global|改好文字直接导出能送印的名片|名片|6 套版面 × 4 套色系，均含正反面，标准尺寸 90 × 54 mm。改好姓名、头衔、电话和网站后，可导出约 914 dpi 的 PNG，也可勾选多套模板打包成 ZIP。|能力中心 → 全部工具、/capabilities/business-card|6 套版面、4 套色系、正反面、三维预览、约 914 dpi PNG 导出、多版 ZIP 打包
`

/**
 * 已安装的插件。新增插件：在 src/plugins/<id>/ 写好功能，再在这里登记清单。
 * 主链路（项目信息、点位布置、报价、合同、归档、产品库、设置）不依赖任何插件。
 */
const RAW_PLUGINS: Omit<AppPlugin, 'ai'>[] = [
  ...PLUGIN_SPEC.trim()
    .split('\n')
    .map((line) => {
      const [id, category, stage, tagline, name, description, where, provides] = line.split('|')
      const pid = id as PluginId
      const extra = PLUGIN_EXTRAS[pid]
      return {
        id: pid,
        category: category as PluginCategory,
        stage: stage as PluginStage,
        ...(extra?.entry ? { entry: extra.entry } : {}),
        tagline,
        name,
        description,
        status: 'ready' as const,
        where,
        provides: extra?.provides ?? (provides ? provides.split('、') : []),
        ...(extra?.docStyles ? { docStyles: extra.docStyles } : {}),
        ...(extra?.payload ? { payload: extra.payload } : {}),
      }
    }),
  TWIN_3D_PLUGIN_META,
]

export const PLUGINS: AppPlugin[] = RAW_PLUGINS.map((p) => ({
  ...p,
  ai: PLUGIN_AI_SPECS[p.id],
}))

export const PLUGIN_IDS = PLUGINS.map((p) => p.id)
export const isPluginId = (v: unknown): v is PluginId => PLUGIN_IDS.includes(v as PluginId)
