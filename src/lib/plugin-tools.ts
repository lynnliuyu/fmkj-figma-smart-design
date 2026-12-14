import type { PluginCategory, PluginId } from '@/plugins/types'

/** 能力中心里可独立打开的页面；有项目上下文的入口仍从项目内进入。 */
export type PluginTool = {
  id: string
  pluginId: PluginId
  name: string
  description: string
  href: string
  /** 能力中心分类，与 `AppPlugin.category` 同一套口径（PROJECT-ARCHITECTURE §4.6.3） */
  category: PluginCategory
}

export const PLUGIN_TOOLS: PluginTool[] = [
  {
    id: 'ai-image',
    pluginId: 'ai-copilot',
    category: 'ai',
    name: 'AI 生图',
    description: '文字生成智能家居场景图、方案配图和材质意向图',
    href: '/ai/image',
  },
  {
    id: 'floor-plan-style',
    pluginId: 'ai-copilot',
    category: 'ai',
    name: '户型图风格化',
    description: '选风格模板，把户型图重绘成家具彩平图',
    href: '/ai/image/style',
  },
  {
    id: 'proposal-templates',
    pluginId: 'proposal',
    category: 'template',
    name: '方案模板库',
    description: '浏览业主方案与施工交底模板',
    href: '/capabilities/templates',
  },
  {
    id: 'doc-styles',
    pluginId: 'doc-styles',
    category: 'template',
    name: '打印风格',
    description: '设置报价单、合同的扩展打印风格',
    href: '/settings',
  },
  {
    id: 'usage-reports',
    pluginId: 'room-insights',
    category: 'tool',
    name: '客户使用报告',
    description: '查看客户使用与运维诊断报告',
    href: '/settings/reports',
  },
  {
    id: 'business-card',
    pluginId: 'business-card',
    category: 'tool',
    name: '名片',
    description: '6 套版面 × 4 套色系，均含正反面。改好姓名和电话即可导出送印。',
    href: '/capabilities/business-card',
  },
  {
    id: 'wiring-planner',
    pluginId: 'business-card',
    category: 'tool',
    name: '水电布线图',
    description: '红蓝强弱电大弯活线平行成束布管，支持导入项目或上传户型一键算米数。',
    href: '/capabilities/wiring',
  },
]
