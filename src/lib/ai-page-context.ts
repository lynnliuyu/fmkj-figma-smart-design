import type { AiPageAction } from './ai-bridge'
import { appendReturnTo } from './safe-return-to'

export type AiPageSuggestion = {
  label: string
  description: string
} & ({ prompt: string } | { action: AiPageAction } | { href: string })

const proposal = {
  label: '生成方案书',
  description: '按项目点位与报价整理业主版方案',
  prompt: '请根据当前项目的点位与报价生成业主版方案书，并提供方案链接。',
}
const contract = {
  label: '起草施工合同',
  description: '根据项目报价与施工范围起草',
  prompt: '请根据当前项目的报价与施工范围起草施工合同。缺少必要信息时先问我。',
}
const handover = {
  label: '生成交付验收清单',
  description: '按房间核对设备和验收标准',
  prompt: '请根据当前项目的点位与设备列出交付验收清单，并附上项目的验收清单链接。',
}
const afterSale = {
  label: '登记售后记录',
  description: '整理问题、处理方案与回访计划',
  prompt: '我要在当前项目登记售后记录，请先问我问题现象、处理方案与回访计划。',
}
const newProject = {
  label: '新建项目并上传户型图',
  description: '从客户信息和户型图开始',
  prompt: '我想新建一个项目并上传户型图。请先收集项目所需信息，再引导我上传图纸。',
}
const productLookup = {
  label: '查产品型号与参考价',
  description: '按品类、品牌和预算查询产品库',
  prompt: '我想查询产品型号与参考价。请先问我需要的品类、品牌或预算。',
}
const needList = {
  label: '整理客户需求清单',
  description: '按房间、设备和预算提炼需求',
  prompt: '请引导我提供客户沟通记录，并整理各房间的设备、数量、预算与特殊要求。',
}

export function projectIdFromPath(pathname: string): string | null {
  return pathname.match(/^\/projects\/(?!new(?:\/|$))([^/]+)/)?.[1] ?? null
}

export function aiPageSuggestions(pathname: string): AiPageSuggestion[] {
  const projectId = projectIdFromPath(pathname)
  const section = pathname.split('/')[3]
  if (projectId && section === 'point-map') {
    return [
      {
        label: '智能生成点位',
        description: '按房间自动布点，覆盖前可确认',
        action: 'generate-points',
      },
      {
        label: 'AI 精装彩平',
        description: '用当前楼层的底图生成家具彩平图',
        action: 'open-ai-style',
      },
      {
        label: '强弱电布线',
        description: '打开施工交底单据（Beta）',
        href: appendReturnTo(
          `/print/projects/${projectId}/wiring`,
          `/projects/${projectId}/point-map`,
        ),
      },
      {
        label: '同步点位到报价单',
        description: '按画布的显示范围同步到已有报价或新建',
        action: 'sync-quote',
      },
      {
        label: '核查房间漏点',
        description: '逐间检查缺少的智能设备与控制开关',
        prompt: '请逐个房间检查当前项目的点位图，指出漏排的智能设备与控制开关并给出补点建议。',
      },
    ]
  }
  if (/^\/quotes(?:\/|$)/.test(pathname) || (projectId && /^quotes?$/.test(section ?? ''))) {
    const quoteId = pathname.match(/^\/projects\/[^/]+\/quotes?\/([^/]+)/)?.[1]
    const quote = quoteId ? `当前报价单（ID ${quoteId}）` : '相关报价单（如不明确，请先让我选择）'
    return [
      quoteId
        ? {
            label: '从点位同步报价',
            description: '同步点位数量并保留已调整的报价明细',
            action: 'sync-quote',
          }
        : {
            label: '从点位同步报价',
            description: '查找需要同步的项目报价',
            prompt:
              '请帮我找到需要从点位同步的项目报价单。先确认项目及报价单，再提供打开该报价单的链接。',
          },
      {
        label: '一键智能选型配单',
        description: '按预算与房间场景匹配设备',
        prompt: `请按预算和房间场景为${quote}推荐产品型号，核对数量与单价，并列出总价。`,
      },
      {
        label: '核查漏配与重复项',
        description: '检查漏项、重复行与数量异常',
        prompt: `请对照项目点位核查${quote}的漏项、重复行与数量异常，并给出修改建议。`,
      },
      {
        label: '竞品配置与报价对标',
        description: '对照竞品资料评估配置与定价差异',
        prompt: `请对照我提供的竞品资料分析${quote}的设备配置与分项定价差异。请向我确认缺少的数据。`,
      },
    ]
  }
  if (projectId) {
    if (section === 'contract') return [contract, proposal, handover]
    if (section === 'after-sales') return [afterSale, handover]
    if (section === 'proposal' || section === 'archive' || section === 'delivery') {
      return [handover, proposal, afterSale]
    }
    return [proposal, contract, handover, afterSale]
  }
  if (pathname === '/products') return [productLookup, needList, newProject]
  return [newProject, productLookup, needList]
}
