import type { PluginAiSpec } from './ai-types'
import { PLUGIN_DOC_STYLES } from './doc-styles/styles'
import { TWIN_3D_AI_SPEC } from './twin-3d'
import type { PluginId } from './types'

/** 已退役 B2B 旧插件（after-sales / cad-editor / business-card）的空占位声明，避免向 AI 注入过期工具与话术 */
const RETIRED_PLUGIN_AI_SPEC: PluginAiSpec = {
  permissions: [],
  guidance: [],
  knowledge: [],
  tools: [],
  skills: [],
}

/** 其余工程与文档插件的 AI 元数据声明（知识、指导与权限） */
export const EXTRA_PLUGIN_AI_SPECS: Partial<Record<PluginId, PluginAiSpec>> = {
  'doc-styles': {
    permissions: ['documents:read'],
    guidance: ['生成打印或导出链接时，可根据客户偏好传入 style 参数切换文档视觉风格。'],
    knowledge: [
      {
        id: 'doc-styles-catalog',
        title: '文档视觉风格包清单',
        summary: `内置极简默认风格 + ${PLUGIN_DOC_STYLES.length} 套扩展视觉风格`,
        rules: PLUGIN_DOC_STYLES.map((s) => `${s.name}(${s.id})：${s.description}`),
      },
    ],
    tools: [],
    skills: [],
  },
  'dwg-import': {
    permissions: ['point-map:write'],
    guidance: [
      '用户询问 CAD .dwg 文件如何导入时，引导其在点位图工作台顶部点击「导入 DWG」自动转换为 3:2 标准户型底图。',
    ],
    knowledge: [
      {
        id: 'dwg-conversion-spec',
        title: 'CAD DWG 自动转换规范',
        summary: '将 .dwg 矢量工程图转换为去图框的 3:2 标准 PNG 底图',
        rules: [
          '支持直接上传 .dwg 文件，服务端转换后进入标准图框裁切器，与手传 PNG 户型图拥有完全一致的标定与布点体验。',
        ],
      },
    ],
    tools: [],
    skills: [],
  },
  'after-sales': RETIRED_PLUGIN_AI_SPEC,
  'cad-editor': RETIRED_PLUGIN_AI_SPEC,
  'business-card': RETIRED_PLUGIN_AI_SPEC,
  'twin-3d': TWIN_3D_AI_SPEC,
}
