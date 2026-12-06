import {
  CARD_DPI,
  CARD_EXPORT_SCALE,
  CARD_H,
  CARD_LAYOUTS,
  CARD_TONES,
  CARD_W,
} from '@/lib/business-card'
import { adminToolSpecs } from './ai-copilot/tools/admin-ai'
import type { PluginAiSpec } from './ai-types'
import { PLUGIN_DOC_STYLES } from './doc-styles/styles'
import { TWIN_3D_AI_SPEC } from './twin-3d'
import type { PluginId } from './types'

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
  'after-sales': {
    permissions: ['projects:read', 'contracts:read', 'projects:write'],
    guidance: [
      '解答售后质保问题时：质保起算日优先取项目「交付验收」维保记录的日期，没有时取合同签订日期；质保月数取合同 warrantyMonths（未填写按 12 个月）。',
      '用户要求登记检修、设备更换或调整售后状态时，直接使用售后记录工具。配置备份由项目售后页生成；交付时可提供售后维保卡链接（/print/projects/[id]/after-sales）。',
    ],
    knowledge: [
      {
        id: 'after-sales-policy',
        title: '售后维保与配置备份规范',
        summary: '按合同质保期自动倒计时，记录交付验收、巡检、检修、设备更换、远程调试与配置备份',
        rules: [
          '标准合同默认提供 12 个月设备质保与上门联调服务；登记「交付验收」后质保从验收日起算，否则从合同签订日起算，到期前 30 天提示安排巡检。',
          '维保记录类型：交付验收、定期巡检、上门检修、设备更换、远程调试、配置备份；收费方式分质保内免费、保外收费（记录金额）与赠送服务。',
          '配置备份会把当时的点位图与定稿报价整理成全屋设备台账（代号、位置、设备类型、型号）留存，后续更换设备时以此为基准核对。',
        ],
      },
    ],
    tools: adminToolSpecs.filter((tool) => tool.pluginId === 'after-sales'),
    skills: [],
  },
  'cad-editor': {
    permissions: [],
    guidance: [
      '用户要打开、查看或修改 CAD/DXF 图纸时，引导其打开 /capabilities/cad（预览版）。图纸只在浏览器本地处理，不上传、不外发。',
      'DWG 暂不支持：上游 DWG 解析器要么是 GPL-3.0（libredwg），要么是商业授权；当前只开放 DXF 的打开、编辑与 DXF 副本保存。',
    ],
    knowledge: [],
    tools: [],
    skills: [],
  },
  'business-card': {
    permissions: ['settings:write'],
    guidance: [
      '用户要名片、名片设计、印刷名片或更换名片版式时，引导其打开 /capabilities/business-card：可改姓名/头衔/电话/网站后直接导出 PNG。',
      '名片的「版面布局」与「色系」是两条独立的轴：先挑版面（决定正反面怎么排），再挑色系（决定印什么颜色），任意组合都成立。',
      `名片尺寸 90×54mm，导出 ${CARD_W * CARD_EXPORT_SCALE}×${CARD_H * CARD_EXPORT_SCALE} PNG（约 ${CARD_DPI} dpi）；多版可打包 ZIP。`,
      '名片信息来自「设置 → 公司资料」，导出前提醒用户核对电话与微信二维码是否为自己的。',
    ],
    knowledge: [
      {
        id: 'business-card-spec',
        title: '名片印刷规范',
        summary: `90×54mm 标准名片，${CARD_LAYOUTS.length} 套正反面版面 × ${CARD_TONES.length} 套克制色系，导出约 ${CARD_DPI} dpi PNG`,
        rules: [
          '成品尺寸 90×54mm，四边各留 3mm 出血给印厂；内容距裁切线 ≥3mm 安全边。',
          `版面（正反面各自排版）：${CARD_LAYOUTS.map((layout) => `${layout.name}（${layout.summary}）`).join('、')}。`,
          `色系（任何版面都能配）：${CARD_TONES.map((tone) => tone.name).join('、')}。`,
          '米家 / Apple Home / KNX 图标只表示「支持接入的平台与协议」，不得表述为官方认证。',
          '深色大面积实地建议 300g 以上纸并覆哑膜；浅色底建议覆哑膜防指纹。',
        ],
      },
    ],
    tools: [],
    skills: [],
  },
  'twin-3d': TWIN_3D_AI_SPEC,
}
