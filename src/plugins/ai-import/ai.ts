import { DESIGN_RULE_TEXT } from '@/lib/design-rules'
import type { PluginAiSpec } from '@/plugins/ai-types'

export const aiImportSpec: PluginAiSpec = {
  permissions: ['point-map:read', 'point-map:write'],
  guidance: [
    '当用户需要将外部识图 JSON 导入项目时，调用 import_points_json；当用户询问如何用视觉大模型识别户型图点位时，按 fmkj-points 协议输出标准 JSON 结构说明。',
  ],
  knowledge: [
    {
      id: 'switch-plan-vision-first',
      title: '开关布置图视觉直读策略',
      summary: '视觉模型读取开关点位、图例和文字标注；插座只统计不落点',
      rules: [
        '按图例和引线末端定位开关，只记录能确认的点位，保留视觉模型输出的图纸比例坐标。',
        '插座（四孔/五孔/16A/网插）只统计 socketCount，不生成点位。',
        '图纸文字统计与实际点位数不一致时，在确认文案中提示差异，由人工核对。',
      ],
    },
    {
      id: 'fmkj-points-protocol',
      title: 'fmkj-points 户型图点位识别 JSON 协议',
      summary: '基于 3:2 标准图纸的 0~1 比例坐标记录房间区域与设备点位',
      rules: [
        '顶层结构：{ "format": "fmkj-points", "version": 1, "sheets": [{ "name": "一层平面图", "areas": [...], "points": [...] }] }。',
        '区域坐标：x, y, width, height 均为 0~1 相对图纸宽高的比例值，可选 polygon 多边形顶点数组。',
        '点位坐标：type 为标准设备类型代号，x, y 为 0~1 比例中心坐标，source 区分 "drawing"（照图识别）与 "design"（智能设计）。',
        DESIGN_RULE_TEXT,
      ],
    },
  ],
  tools: [],
  skills: [],
}
