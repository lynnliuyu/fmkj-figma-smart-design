/**
 * 区域智能分析：按房间类型检查配置是否完整，给出补充建议和推荐场景。
 * 规则是公司的设计经验（必备 / 推荐 / 可选），方案模板按区域逐个展示。
 */
import { areaTypeLabel, type AreaType } from './area-types'
import { categoryOfType, DEVICE_TYPE_ORDER } from './device-types'

type Level = 'core' | 'recommended' | 'optional'
type Need = { label: string; match: (t: string) => boolean; level: Level; reason: string }

const cat = (slug: string) => (t: string) => categoryOfType(t)?.slug === slug
const anyOf =
  (...types: string[]) =>
  (t: string) =>
    types.includes(t)
const LIGHT = cat('lighting')
const CONTROL = (t: string) => cat('switch')(t) || t === 'touch-panel'

const LEVEL_CODE: Record<string, Level> = { c: 'core', r: 'recommended', o: 'optional' }
const MATCHERS: Record<string, (t: string) => boolean> = {
  light: LIGHT,
  control: CONTROL,
  ctrlOrMotion: (t) => CONTROL(t) || t === 'motion-sensor',
}
const matchOf = (spec: string) => MATCHERS[spec] ?? anyOf(...spec.split(','))

const need = (label: string, matchSpec: string, level: Level, reason: string): Need => ({
  label,
  match: matchOf(matchSpec),
  level,
  reason,
})

const SHORTHAND_NEEDS: Record<string, [string, string, Level, string]> = {
  L: ['照明', 'light', 'core', '基础照明与氛围照明'],
  C: ['智能开关 / 面板', 'control', 'core', '灯光可本地控制，也能接入场景'],
  M: ['人体传感器', 'motion-sensor', 'recommended', ''],
  W: ['水浸传感器', 'water-sensor', 'recommended', ''],
  K: ['电动窗帘', 'curtain-track', 'recommended', ''],
}

/** 每行：`areaType :: need1 ; need2 ... :: scene1 ; scene2 ...`；need 可用简写 `L/C/M/W/K[:reason[:level]]` 或 `label|matchSpec|level|reason` */
const RULES_SPEC = `
terrace::L:露台夜间照明;C::露台用餐：开启餐桌和通道照明
porch::L:照亮入户台阶和门口;C::门廊迎宾：访客到达后点亮门口照明
laundry::L:洗烘和整理衣物时的操作照明;W:洗衣机或排水口漏水及时告警::洗衣防漏：检测到积水时推送告警
entrance::智能门锁|smart-lock|c|指纹 / 人脸开门，开锁即触发回家模式;L:进门第一盏灯;M:进门自动亮灯，离开后自动关闭;场景面板|control|r|门口一键「回家 / 离家」;门铃 / 摄像头|doorbell,camera,contact-sensor|o|访客识别、入户门状态提醒::回家模式：开锁后玄关灯、客厅主灯依次亮起，窗帘自动打开;离家模式：一键关闭全屋灯光和窗帘，摄像头开始布防
living::L:主照明 + 筒射灯 + 灯带，分组控制营造层次;C:分回路控制，支持会客、观影等场景;K:观影、起床场景联动窗帘开合;中控屏 / 智能音箱|touch-panel,speaker|r|集中控制和语音控制全屋设备;温湿度 / 空调控制|temp-sensor,vrf-controller|o|按温湿度自动调节空调::会客模式：主灯与筒灯全亮，窗帘打开;观影模式：主灯关闭，灯带 30% 暖光，窗帘闭合
dining::L:餐吊灯或筒灯，显色好、可调光;C;智能音箱|speaker|o|用餐背景音乐::用餐模式：餐吊灯 80% 暖光，其余区域灯光调暗
kitchen::L:操作台面无阴影照明;C;烟雾 / 燃气报警|smoke-sensor|c|火情、燃气泄漏早期报警;W:水槽下方漏水及时告警;M:双手占用时人来灯亮:o::安全联动：烟雾或燃气报警时推送手机，并联动声光提醒
bedroom::L:主灯 + 床头阅读 + 夜灯;C:门口与床头双控;K:定时开合，起床自然光唤醒;M:起夜自动亮起低亮度夜灯;温湿度 / 空调控制|temp-sensor,vrf-controller|o|睡眠时自动调节空调::睡眠模式：关闭全部灯光，窗帘闭合，空调切换睡眠温度;起夜模式：感应到有人起身，夜灯 10% 亮起，躺回后自动关闭
kids::L:护眼、无频闪照明;C;温湿度传感器|temp-sensor|r|关注孩子房间温湿度;K:午睡、晚睡定时闭合:o::学习模式：书桌区域 4000K 中性光，亮度 80%;晚安模式：21:30 灯光渐暗，窗帘闭合
study::L:工作照明 + 氛围照明;C;K:视频会议时一键遮光:o::专注模式：主灯 4000K 全亮，音箱静音
bathroom::L:镜前与淋浴区照明;感应或开关控制|ctrlOrMotion|c|人来灯亮，人走自动关闭;W:地漏、洗衣机漏水告警;浴霸 / 换气|other|o|洗浴前远程预热::人来灯亮：感应到有人自动亮灯，无人 3 分钟后关闭;夜间如厕：23:00 后亮度自动降到 20%
balcony::L;K:遮阳、隐私，随日照自动开合;智能晾衣架|other|o|一键升降、烘干::日落模式：日落后阳台灯自动亮起，22:00 关闭
corridor::L;M:夜间经过自动亮灯，不用摸黑找开关;开关|control|o|两端双控::夜间通行：22:00 后感应亮灯，亮度 30%
stairs::L:踏步灯 + 筒灯;M:踏步灯逐级点亮，30 秒后熄灭;上下双控|control|o|楼上楼下都能控制::感应照明：有人上下楼时踏步灯逐级点亮，无人后自动熄灭
closet::L:柜内灯带 + 顶灯;M:进门即亮，离开即关::进门即亮：感应到有人时柜内灯带亮起
theater::L:可调光的氛围照明;C;K:观影一键遮光;中控屏|touch-panel|r|影音、灯光、窗帘集中控制::影院模式：灯光渐暗至 5%，窗帘闭合，投影开启
leisure::L;C;智能音箱|speaker|o|背景音乐::休闲模式：氛围灯 50%，播放背景音乐
garage::L;M:停车自动亮灯;摄像头|camera|r|车辆与出入安全::到家联动：车库门打开时灯光自动亮起
utility::L;W:热水器、洗衣机漏水告警;烟雾报警|smoke-sensor|o|设备间火情报警::漏水告警：检测到漏水立即推送手机
other::L::
`.trim()

function parseNeedToken(token: string): Need {
  const short = SHORTHAND_NEEDS[token[0]]
  if (short && (token.length === 1 || token[1] === ':')) {
    const [, reason, lvl] = token.split(':')
    return need(short[0], short[1], lvl ? LEVEL_CODE[lvl] : short[2], reason || short[3])
  }
  const [label, matchSpec, lvl, reason] = token.split('|')
  return need(label, matchSpec, LEVEL_CODE[lvl], reason)
}

const RULES = Object.fromEntries(
  RULES_SPEC.split('\n').map((line) => {
    const [areaType, needsRaw, scenesRaw] = line.split('::')
    return [
      areaType,
      {
        needs: needsRaw.split(';').map(parseNeedToken),
        scenes: scenesRaw ? scenesRaw.split(';') : [],
      },
    ]
  }),
) as Record<AreaType, { needs: Need[]; scenes: string[] }>

export const LEVEL_LABEL: Record<Level, string> = {
  core: '必备',
  recommended: '推荐',
  optional: '可选',
}

/** 导出结构化房间配置规则（供领域知识导出脚本 export-domain-knowledge.ts 与知识库同步） */
export const ROOM_ANALYSIS_RULES = Object.fromEntries(
  (Object.keys(RULES) as AreaType[]).map((areaType) => {
    const r = RULES[areaType]
    return [
      areaType,
      {
        areaType,
        label: areaTypeLabel(areaType),
        needs: r.needs.map((n) => ({
          label: n.label,
          level: n.level,
          levelLabel: LEVEL_LABEL[n.level],
          reason: n.reason,
          matchingDevices: DEVICE_TYPE_ORDER.filter((dt) => n.match(dt)),
        })),
        scenes: r.scenes,
      },
    ]
  }),
) as Record<
  AreaType,
  {
    areaType: AreaType
    label: string
    needs: {
      label: string
      level: Level
      levelLabel: string
      reason: string
      matchingDevices: string[]
    }[]
    scenes: string[]
  }
>

type AreaLike = { id: string; name: string; areaType: AreaType; sheetId?: string | null }
type PointLike = { deviceType: string; areaId: string | null; sheetId: string | null }

export type AreaAnalysis = {
  areaId: string
  /** 同名区域（例如插座图和灯光图上的同一个客厅）合并分析 */
  areaIds: string[]
  name: string
  areaType: AreaType
  typeLabel: string
  devices: { deviceType: string; count: number }[]
  total: number
  met: { label: string; reason: string; level: Level }[]
  missing: { label: string; reason: string; level: Level }[]
  warnings: string[]
  scenes: string[]
  /** 必备 + 推荐项的满足比例（0–100） */
  score: number
}

/** 区域名称统一（去空格），同名区域视为同一个房间 */
export const roomKey = (name: string) => name.replace(/\s+/g, '')

/**
 * 从图纸名称提取简短楼层标识（用于区分不同楼层的同名房间，如一层的楼梯与二层的楼梯）。
 * 注意：地下室必须保留 B 前缀（B1F ≠ 1F），否则不同楼层的同名房间会被错误合并。
 */
export function floorTagFromSheetName(name: string | null | undefined): string {
  if (!name) return ''
  const m =
    /(地下[一二三四五六七八九十\d]+层|负[一二三四五六七八九十\d]+层|[一二三四五六七八九十\d]+层|B\d+F|\d+F)/i.exec(
      name,
    )
  return m ? m[1].toUpperCase() : name.trim()
}

export function analyzeArea(
  area: AreaLike,
  points: PointLike[],
  siblings: AreaLike[] = [area],
): AreaAnalysis {
  const ids = new Set(siblings.map((a) => a.id))
  const mine = points.filter((p) => p.areaId && ids.has(p.areaId))
  const counts = new Map<string, number>()
  for (const p of mine) counts.set(p.deviceType, (counts.get(p.deviceType) ?? 0) + 1)
  const types = [...counts.keys()]
  const rule = RULES[area.areaType] ?? RULES.other
  const met: AreaAnalysis['met'] = []
  const missing: AreaAnalysis['missing'] = []
  for (const n of rule.needs)
    (types.some(n.match) ? met : missing).push({ label: n.label, reason: n.reason, level: n.level })
  const weighted = rule.needs.filter((n) => n.level !== 'optional')
  const score = weighted.length
    ? Math.round((weighted.filter((n) => types.some(n.match)).length / weighted.length) * 100)
    : 100

  const warnings: string[] = []
  const lights = mine.filter((p) => LIGHT(p.deviceType)).length
  const controls = mine.filter(
    (p) => CONTROL(p.deviceType) || p.deviceType === 'motion-sensor',
  ).length
  if (lights && !controls)
    warnings.push(`有 ${lights} 个灯具但没有开关、面板或传感器，无法单独控制`)
  const keys = mine.reduce(
    (s, p) => s + (/^switch-(\d)$/.exec(p.deviceType) ? Number(p.deviceType.slice(-1)) : 0),
    0,
  )
  if (lights >= 10 && keys > 0 && keys < 3 && !counts.has('touch-panel'))
    warnings.push(`${lights} 个灯具只有 ${keys} 个开关键位，建议增加键位或改用场景面板分组控制`)
  if (!mine.length) warnings.push('这个区域还没有放置设备')

  const orderedDeviceTypes = [
    ...DEVICE_TYPE_ORDER.filter((t) => counts.has(t)),
    ...[...counts.keys()].filter((t) => !DEVICE_TYPE_ORDER.includes(t)).sort(),
  ]

  return {
    areaId: area.id,
    areaIds: [...ids],
    name: area.name,
    areaType: area.areaType,
    typeLabel: areaTypeLabel(area.areaType),
    devices: orderedDeviceTypes.map((t) => ({
      deviceType: t,
      count: counts.get(t)!,
    })),
    total: mine.length,
    met,
    missing,
    warnings,
    scenes: rule.scenes,
    score,
  }
}

/** 全屋分析：亮点（写进方案概览）和需要注意的问题。 */
/**
 * 按房间分组：同一楼层的同名区域合并成一个房间（例如同一层 L 形主卫的两个框，或同层灯光图与插座图上的客厅），
 * 不同楼层的同名区域（如一层楼梯、二层楼梯）保持独立。
 */
export function groupRooms<T extends AreaLike>(
  areas: T[],
  sheetFloorById?: ReadonlyMap<string, string>,
) {
  const rooms = new Map<string, T[]>()
  for (const a of areas) {
    const floor = a.sheetId ? (sheetFloorById?.get(a.sheetId) ?? a.sheetId) : ''
    const key = floor ? `${floor}::${roomKey(a.name)}` : roomKey(a.name)
    rooms.set(key, [...(rooms.get(key) ?? []), a])
  }
  return [...rooms.values()]
}

/** 每个区域元素对应的房间分析（编辑器里按区域显示，内容按房间合并计算） */
export function analyzeAreas(
  areas: AreaLike[],
  points: PointLike[],
  sheets?: { id: string; name: string }[],
) {
  const floorMap = sheets
    ? new Map(sheets.map((s) => [s.id, floorTagFromSheetName(s.name)]))
    : undefined
  const map = new Map<string, AreaAnalysis>()
  for (const group of groupRooms(areas, floorMap)) {
    const r = analyzeArea(group[0], points, group)
    for (const a of group) map.set(a.id, r)
  }
  return map
}

export function analyzeProject(
  areas: AreaLike[],
  points: PointLike[],
  sheets: { id: string; name: string }[],
) {
  const floorMap = new Map(sheets.map((s) => [s.id, floorTagFromSheetName(s.name)]))
  const results = groupRooms(areas, floorMap).map((group) => analyzeArea(group[0], points, group))
  const count = (f: (t: string) => boolean) => points.filter((p) => f(p.deviceType)).length
  const lights = count(LIGHT)
  const switches = count(cat('switch'))
  const sensors = count(cat('sensor'))
  const curtains = count(anyOf('curtain-track'))
  const acRouters = count(anyOf('ac-router'))
  const aps = count(anyOf('ap-node', 'ceiling-ap'))
  const gateways = count(anyOf('gateway'))
  const panels = count(anyOf('touch-panel'))
  const highlights: string[] = []
  const uncontrolled = results.filter((r) =>
    r.warnings.some((w) => w.includes('无法单独控制')),
  ).length
  if (lights)
    highlights.push(
      uncontrolled
        ? `${lights} 个灯光点位接入智能控制`
        : `全屋 ${lights} 个灯光点位全部可通过开关、面板或传感器智能控制`,
    )
  if (switches || panels)
    highlights.push(
      `${switches} 个智能开关${panels ? `、${panels} 块中控屏` : ''}，支持一键场景与远程控制`,
    )
  if (sensors) highlights.push(`${sensors} 个传感器，实现人来灯亮与安全告警`)
  if (curtains) highlights.push(`${curtains} 套电动窗帘，随场景与日照自动开合`)
  if (aps)
    highlights.push(
      acRouters
        ? `${acRouters} 台 AC 控制器统一管理 ${aps} 个房间 AP，全屋 Wi-Fi 无缝漫游`
        : `${aps} 个 AP，全屋 Wi-Fi 无缝漫游`,
    )

  const warnings: string[] = []
  if (!gateways && (sensors || count(anyOf('curtain-track', 'smart-lock'))))
    warnings.push('没有配置智能网关：传感器、窗帘等无线设备需要网关接入')
  const knownAreaIds = new Set(areas.map((a) => a.id))
  const unassigned = areas.length
    ? points.filter((p) => !p.areaId || !knownAreaIds.has(p.areaId)).length
    : 0
  if (unassigned) warnings.push(`${unassigned} 个点位不在任何区域内，区域分析没有统计它们`)
  if (aps) {
    if (aps >= 2 && !acRouters)
      warnings.push(
        `布置了 ${aps} 个 AP 但未配置 AC 路由/PoE 交换机，建议在弱电箱增加 AC 控制器统一管理漫游与供电`,
      )
    const bare = sheets.filter(
      (s) =>
        !points.some(
          (p) =>
            p.sheetId === s.id && (p.deviceType === 'ap-node' || p.deviceType === 'ceiling-ap'),
        ),
    )
    if (bare.length && sheets.length > 1)
      warnings.push(`「${bare.map((s) => s.name).join('、')}」没有 AP，建议每层至少布置 1 个`)
  }
  const avg = results.length
    ? Math.round(results.reduce((s, r) => s + r.score, 0) / results.length)
    : null
  return { areas: results, highlights, warnings, score: avg }
}
