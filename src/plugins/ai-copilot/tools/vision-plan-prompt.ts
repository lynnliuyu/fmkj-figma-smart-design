import {
  CAMERA_PER_FLOOR,
  DESIGN_RULE_TEXT,
  isSpeakerArea,
  NEEDS_SWITCH_TYPES,
  ONE_PER_AREA_TYPES,
  VRF_PER_FLOOR,
} from '@/lib/design-rules'
import { deviceTypeOf } from '@/lib/device-types'

import { DRAWING_TYPE_RULE } from '../vision'

export const VISION_DEFAULT_TYPES = [
  'switch-1',
  'switch-2',
  'switch-3',
  'switch-4',
  'downlight',
  'spotlight',
  'ceiling-light',
  'pendant-light',
  'light-strip',
  'track-light',
  'wall-light',
  'panel-light',
  'smart-lock',
  'ap-node',
  'ceiling-ap',
  'network-panel',
  'curtain-track',
  'gateway',
  'vrf-controller',
  'motion-sensor',
  'speaker',
  'touch-panel',
  'camera',
  'contact-sensor',
  'water-sensor',
  'smoke-sensor',
]

export const VISION_ALLOWED_TYPES = new Set([
  ...VISION_DEFAULT_TYPES,
  'temp-sensor',
  'doorbell',
  'ac-router',
  'other-light',
])

export const VISION_PLAN_SYSTEM =
  '你是资深全屋智能方案顾问，熟悉弱电、开关面板、无主灯照明与智能设备的真实建筑安装规范。必须仔细对照户型图上的真实深灰实墙、门洞开向与门弧、推拉门玻璃、衣柜排线与家具轮廓逐点精确落位，严禁把点位放到门弧、墙芯、衣柜、半空、推拉门玻璃或沙发缝里，严禁把中控屏放进卫生间。严格只输出合法 JSON。'

export const VISION_RULES_APPLIED_TEXT =
  '原图已有开关/插座/灯具符号忠实保留；纯户型或缺失项默认补齐开关与灯具（插座仅照图识别）；开关贴门洞锁侧实墙，禁落门弧/墙芯/衣柜/半空/推拉门玻璃；中控屏仅放玄关/客厅/走廊主墙且严禁落卫生间（需有开关点位配套）；音箱与中控屏每区域只放一种；VRF 每层 1 个；摄像头默认每层 2 个'

export const isBathroomArea = (areaType?: string | null, roomName = '') =>
  areaType === 'bathroom' || /卫|浴|厕|洗手间|盥洗|bath|toilet|wc/i.test(roomName)

export const isSwitchType = (deviceType: string) => deviceType.startsWith('switch-')

export function buildVisionPlanPrompt(opts: {
  projectName: string
  sheetName: string
  areaList: Array<{ name: string; type: string; rect: number[] }>
  pointList: Array<{ type: string; x: number | null; y: number | null; room: string | null }>
  allowed: Set<string>
  roomFilter: string[]
  requirements: string
  isIncremental: boolean
}): string {
  const typeName = (t: string) => deviceTypeOf(t)?.name ?? t
  return [
    `这是项目「${opts.projectName}」的图纸「${opts.sheetName}」，坐标为 0~1 归一化（整张图片左上角 (0,0)，右下角 (1,1)，包含四周白边，绝不能把裁切后的户型外框当作 (0,0)~(1,1)）。`,
    DRAWING_TYPE_RULE,
    '若原图自带开关、插座、灯具或其他电气符号，必须忠实保留并避免在相同位置重复放置；纯户型图或缺失项请按下方安装位置硬规范完整规划（插座 socket 不由本工具生成）。',
    `已有房间：${opts.areaList.length ? JSON.stringify(opts.areaList) : '（图纸上还没有画房间区域，请根据图纸墙体与标注自行判断房间）'}`,
    `已有点位（含原图与保留项，避免重复堆叠）：${opts.pointList.length ? JSON.stringify(opts.pointList) : '（暂无）'}`,
    `平台设计规范：${DESIGN_RULE_TEXT}`,
    `本次只规划这些设备类型：${[...opts.allowed].map((t) => `${t}（${typeName(t)}）`).join('、')}。`,
    opts.isIncremental
      ? '【增量补点模式】本次仅补齐上述指定的设备类型；不要重复生成已存在的其他品类，也不要假设会删掉已有设备。'
      : '【全品类规划模式】按房间功能合理补齐上述允许的设备类型。',
    opts.roomFilter.length
      ? `只规划这些房间：${opts.roomFilter.join('、')}。`
      : '规划范围：整张图纸。',
    opts.requirements ? `客户额外要求：${opts.requirements}` : '',
    '【安装位置硬规范（逐项自检后再输出坐标）】',
    '- 家具辨认：仔细分辨较薄的电视柜/电视墙与较厚的沙发，不要把电视墙和沙发看反。',
    '- 墙面开关（switch-1 / switch-2 / switch-3 / switch-4）：必须紧贴该房间【真实门洞的锁侧（把手侧）室内实墙面】内边缘（不要放在门铰链侧，不要落在门弧扇形 sweep 内，不要埋入深灰实墙中心，不要放在衣柜斜线/挂衣杆区域内，不要悬空在房间中央半空，不要放在阳台/厨房推拉门玻璃上，也不要落进沙发缝里）；常规入户/客厅主控用 switch-3 或 switch-2，卧室/餐厅/书房用 switch-2，厨房/卫生间/储物/露台门侧用 switch-1；无墙体实边时紧贴实际门框外侧实体墙皮。',
    '- 照明灯具：ceiling-light（吸顶灯）/ pendant-light（吊灯，餐桌正上方）放功能区顶面中心；downlight（筒灯）/ spotlight（射灯）/ track-light（轨道灯）/ panel-light（面板灯）沿吊顶动线与背景墙合理分布；light-strip（灯带）贴电视背景墙、沙发吊顶边、床头暗槽或橱柜底边；wall-light（壁灯）贴露台/床头/门廊实墙内侧。所有灯具严格落在对应房间内。',
    '- 中控屏（touch-panel）：【硬禁令】只能放在玄关、客厅或走廊主入口的实墙面，严禁放进卫生间（主卫/客卫/公卫）！且同图纸需有开关点位配套。',
    '- 弱电与智能设备：AP/吸顶 AP 放客厅、走廊、卧室等顶面开阔处且不扎堆；网络面板靠电视墙或书桌墙面；窗帘电轨紧贴外窗或落地推拉门内侧窗边；人体传感器放玄关、走廊、卫生间或主卧起夜吊顶；智能门锁放正入户门；门磁放正入户门与外窗；水浸放厨房水槽下与卫生间洗手盆/马桶旁；烟感放厨房顶面；摄像头放正入户门口与客厅角落（常规最多 2 个）；智能音箱放客厅或书房；VRF 控制器放客厅墙面（每层 1 个）；网关放客厅电视柜或弱电箱附近（每层 1 个）。',
    '- 已有同类点位附近（距离 < 0.03）不要重复规划。',
    '只返回合法 JSON：{"drawingType":"pure_floor_plan|furniture_plan|switch_plan|lighting_plan|mixed_cad","placements":[{"deviceType":"switch-2","x":0.452,"y":0.318,"room":"主卧室","reason":"主卧门洞锁侧实墙"}],"notes":"60 字以内的整体说明"}',
  ]
    .filter(Boolean)
    .join('\n')
}

export type VisionSheetArea = {
  id: string
  name: string
  areaType: string
  x: number
  y: number
  width: number
  height: number
}

export type VisionPlacedPoint = {
  type: string
  x: number
  y: number
  area: string | null
}

export type AcceptedVisionPlacement = {
  deviceType: string
  x: number
  y: number
  room: string
  reason: string
  areaId: string | null
}

export function filterVisionPlacements(opts: {
  rawPlacements: Array<Record<string, unknown>>
  allowed: Set<string>
  roomFilter: string[]
  existingPoints: VisionPlacedPoint[]
  sheetAreas: VisionSheetArea[]
  sheetBox: { x: number; y: number; width: number; height: number }
  resolveType: (raw: unknown) => string
  requirements: string
}): { accepted: AcceptedVisionPlacement[]; placed: VisionPlacedPoint[] } {
  const cameraCap = /摄像|监控/.test(opts.requirements) ? 8 : CAMERA_PER_FLOOR
  const speakerAnywhere = /音箱|音响|背景音乐/.test(opts.requirements)
  const areaAt = (x: number, y: number) =>
    opts.sheetAreas.find((a) => {
      const ax = (a.x - opts.sheetBox.x) / opts.sheetBox.width
      const ay = (a.y - opts.sheetBox.y) / opts.sheetBox.height
      return (
        x >= ax &&
        x <= ax + a.width / opts.sheetBox.width &&
        y >= ay &&
        y <= ay + a.height / opts.sheetBox.height
      )
    }) ?? null

  const normalized = opts.rawPlacements
    .slice(0, 80)
    .map((raw) => {
      const t = opts.resolveType(raw.deviceType)
      const x = Number(raw.x)
      const y = Number(raw.y)
      if (!t || !opts.allowed.has(t) || !Number.isFinite(x) || !Number.isFinite(y)) return null
      if (x < 0.02 || x > 0.98 || y < 0.02 || y > 0.98) return null
      const area = areaAt(x, y)
      const roomName =
        area?.name ||
        (typeof raw.room === 'string' ? raw.room.trim().slice(0, 20) : '') ||
        '公共区域'
      if (
        opts.roomFilter.length &&
        !opts.roomFilter.some((r) => roomName.includes(r) || r.includes(roomName))
      )
        return null
      return {
        t,
        x,
        y,
        area,
        roomName,
        reason: typeof raw.reason === 'string' ? raw.reason.slice(0, 60) : '',
      }
    })
    .filter((item): item is NonNullable<typeof item> => Boolean(item))

  // 若已有开关点位或本批次同时规划了开关点位，则允许非卫生间区域放置中控屏
  const hasSwitch =
    opts.existingPoints.some((p) => isSwitchType(p.type)) ||
    normalized.some((item) => isSwitchType(item.t))

  const placed: VisionPlacedPoint[] = opts.existingPoints.map((p) => ({ ...p }))
  const accepted: AcceptedVisionPlacement[] = []
  for (const item of normalized) {
    const { t, x, y, area, roomName, reason } = item
    // 硬禁令：中控屏严禁落在卫生间
    if (t === 'touch-panel' && isBathroomArea(area?.areaType, roomName)) continue
    if (NEEDS_SWITCH_TYPES.has(t) && !hasSwitch) continue
    if (t === 'speaker' && !speakerAnywhere && !isSpeakerArea(area?.areaType, roomName)) continue
    if (
      ONE_PER_AREA_TYPES.has(t) &&
      area &&
      placed.some((p) => p.area === area.id && ONE_PER_AREA_TYPES.has(p.type))
    )
      continue
    if (t === 'vrf-controller' && placed.filter((p) => p.type === t).length >= VRF_PER_FLOOR)
      continue
    if (t === 'camera' && placed.filter((p) => p.type === t).length >= cameraCap) continue
    if (t === 'gateway' && placed.some((p) => p.type === t)) continue
    if (placed.some((p) => p.type === t && Math.hypot(p.x - x, p.y - y) < 0.03)) continue
    placed.push({ type: t, x, y, area: area?.id ?? null })
    accepted.push({
      deviceType: t,
      x,
      y,
      room: roomName,
      reason,
      areaId: area?.id ?? null,
    })
  }
  return { accepted, placed }
}
