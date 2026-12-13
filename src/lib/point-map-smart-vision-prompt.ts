import { parseAreaM2Hint } from '@/board/core/scale'
import { AREA_TYPES, type AreaType } from '@/lib/area-types'
import { deviceTypeOf, isDeviceType } from '@/lib/device-types'

export type SmartPointAnnotationMode = 'preserve_and_supplement' | 'preserve_only'

export const DEFAULT_SMART_POINT_ANNOTATION_MODE: SmartPointAnnotationMode =
  'preserve_and_supplement'

export function isSmartPointAnnotationMode(value: unknown): value is SmartPointAnnotationMode {
  return value === 'preserve_and_supplement' || value === 'preserve_only'
}

export type SmartPointDrawingType =
  | 'plain_floorplan'
  | 'lighting_plan'
  | 'electrical_plan'
  | 'smart_plan'

export type SmartPointOrigin = 'original_plan' | 'ai_supplement'

export type SmartPointAnnotationSummary = {
  hasExistingAnnotations: boolean
  drawingType: SmartPointDrawingType
  mode: SmartPointAnnotationMode
  preservedCount: number
  supplementedCount: number
  totalCount: number
}

export type NormPoint = [number, number]

export type ExistingSheetAreaAnchor = {
  id: string
  name: string
  areaType: AreaType
  poly: NormPoint[]
  bbox: [number, number, number, number]
}

export const SMART_POINTS_NON_LIGHTING_TYPES = [
  'smart-lock',
  'contact-sensor',
  'doorbell',
  'curtain-track',
  'gateway',
  'touch-panel',
  'vrf-controller',
  'ceiling-ap',
  'ap-node',
  'network-panel',
  'ac-router',
  'switch-1',
  'switch-2',
  'switch-3',
  'switch-4',
  'motion-sensor',
  'smoke-sensor',
  'water-sensor',
  'temp-sensor',
  'camera',
  'speaker',
  'garage-door-ctrl',
  'ev-charger',
] as const

export const SMART_POINTS_LIGHTING_TYPES = [
  'downlight',
  'spotlight',
  'ceiling-light',
  'pendant-light',
  'light-strip',
  'track-light',
  'wall-light',
  'panel-light',
] as const

export const LIGHTING_DEVICE_TYPES = new Set<string>([
  'downlight',
  'spotlight',
  'ceiling-light',
  'pendant-light',
  'light-strip',
  'track-light',
  'wall-light',
  'panel-light',
  'other-light',
])

const ALLOWED_SMART_POINT_TYPES = new Set<string>([
  ...SMART_POINTS_NON_LIGHTING_TYPES,
  ...SMART_POINTS_LIGHTING_TYPES,
])

const DEVICE_TYPE_ALIASES: Record<string, string> = {
  smart_lock: 'smart-lock',
  door_lock: 'smart-lock',
  lock: 'smart-lock',
  contact_sensor: 'contact-sensor',
  door_sensor: 'contact-sensor',
  door_contact: 'contact-sensor',
  window_sensor: 'contact-sensor',
  curtain: 'curtain-track',
  curtain_track: 'curtain-track',
  curtain_motor: 'curtain-track',
  electric_curtain: 'curtain-track',
  ceiling_ap: 'ceiling-ap',
  ap_node: 'ap-node',
  wall_ap: 'ap-node',
  wifi_ap: 'ap-node',
  ap: 'ap-node',
  mesh_ap: 'ap-node',
  network_panel: 'network-panel',
  lan_panel: 'network-panel',
  ac_router: 'ac-router',
  router: 'ac-router',
  touch_panel: 'touch-panel',
  control_panel: 'touch-panel',
  central_panel: 'touch-panel',
  smart_panel: 'touch-panel',
  vrf_controller: 'vrf-controller',
  vrf: 'vrf-controller',
  hvac_controller: 'vrf-controller',
  ac_controller: 'vrf-controller',
  hub: 'gateway',
  smart_gateway: 'gateway',
  central_gateway: 'gateway',
  smart_speaker: 'speaker',
  motion_sensor: 'motion-sensor',
  presence_sensor: 'motion-sensor',
  human_sensor: 'motion-sensor',
  radar_sensor: 'motion-sensor',
  smoke_sensor: 'smoke-sensor',
  smoke_detector: 'smoke-sensor',
  water_sensor: 'water-sensor',
  water_leak_sensor: 'water-sensor',
  leak_sensor: 'water-sensor',
  temp_sensor: 'temp-sensor',
  temperature_sensor: 'temp-sensor',
  switch: 'switch-1',
  switch_1: 'switch-1',
  switch1: 'switch-1',
  single_switch: 'switch-1',
  switch_2: 'switch-2',
  switch2: 'switch-2',
  double_switch: 'switch-2',
  switch_3: 'switch-3',
  switch3: 'switch-3',
  triple_switch: 'switch-3',
  switch_4: 'switch-4',
  switch4: 'switch-4',
  quad_switch: 'switch-4',
  scene_switch: 'switch-3',
  recessed_light: 'downlight',
  ceiling_light: 'ceiling-light',
  pendant_light: 'pendant-light',
  chandelier: 'pendant-light',
  light_strip: 'light-strip',
  led_strip: 'light-strip',
  strip_light: 'light-strip',
  linear_light: 'light-strip',
  ambient_light: 'light-strip',
  track_light: 'track-light',
  wall_light: 'wall-light',
  step_light: 'wall-light',
  panel_light: 'panel-light',
  garage_door_ctrl: 'garage-door-ctrl',
  garage_door: 'garage-door-ctrl',
  garage_opener: 'garage-door-ctrl',
  garage_controller: 'garage-door-ctrl',
  garage_gate: 'garage-door-ctrl',
  ev_charger: 'ev-charger',
  ev_charger_wallbox: 'ev-charger',
  ev_wallbox: 'ev-charger',
  car_charger: 'ev-charger',
  wallbox: 'ev-charger',
  cargador: 'ev-charger',
}

export function normalizeSmartPointDeviceType(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim().toLowerCase()
  if (!trimmed) return null
  const direct = ALLOWED_SMART_POINT_TYPES.has(trimmed) ? trimmed : null
  if (direct) return direct
  const normalizedKey = trimmed.replace(/[\s-]+/g, '_')
  const aliased = DEVICE_TYPE_ALIASES[normalizedKey] ?? DEVICE_TYPE_ALIASES[trimmed]
  if (aliased && ALLOWED_SMART_POINT_TYPES.has(aliased)) return aliased
  const hyphenated = trimmed.replace(/[\s_]+/g, '-')
  if (ALLOWED_SMART_POINT_TYPES.has(hyphenated) && isDeviceType(hyphenated)) return hyphenated
  return null
}

const DRAWING_TYPE_ALIASES: Record<string, SmartPointDrawingType> = {
  plain_floorplan: 'plain_floorplan',
  plain: 'plain_floorplan',
  floorplan: 'plain_floorplan',
  architectural_plan: 'plain_floorplan',
  lighting_plan: 'lighting_plan',
  lighting: 'lighting_plan',
  lamp_plan: 'lighting_plan',
  ceiling_lighting_plan: 'lighting_plan',
  electrical_plan: 'electrical_plan',
  electrical: 'electrical_plan',
  switch_plan: 'electrical_plan',
  wiring_plan: 'electrical_plan',
  socket_plan: 'electrical_plan',
  smart_plan: 'smart_plan',
  smart_home_plan: 'smart_plan',
  smart: 'smart_plan',
}

export function normalizeSmartPointDrawingType(raw: unknown): SmartPointDrawingType {
  if (typeof raw !== 'string') return 'plain_floorplan'
  const key = raw
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
  return DRAWING_TYPE_ALIASES[key] ?? 'plain_floorplan'
}

export function normalizeSmartPointOrigin(raw: unknown): SmartPointOrigin | null {
  if (typeof raw !== 'string') return null
  const key = raw
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
  if (
    key === 'original_plan' ||
    key === 'original' ||
    key === 'existing' ||
    key === 'existing_plan' ||
    key === 'from_original'
  ) {
    return 'original_plan'
  }
  if (
    key === 'ai_supplement' ||
    key === 'supplement' ||
    key === 'ai' ||
    key === 'ai_generated' ||
    key === 'generated'
  ) {
    return 'ai_supplement'
  }
  return null
}

/** 格式化前端提示与日志用的中文摘要文案。 */
export function formatAnnotationSummaryToast(
  summary: SmartPointAnnotationSummary,
  roomsCount: number,
): string {
  if (summary.hasExistingAnnotations) {
    if (summary.supplementedCount > 0) {
      return `检测到原图自带 ${summary.preservedCount} 个点位已忠实复刻，另补全 ${summary.supplementedCount} 个智能设备`
    }
    return `检测到原图自带 ${summary.preservedCount} 个点位已忠实复刻（未额外新增设备）`
  }
  return `未检测到原图点位，已按户型识别 ${roomsCount} 个真实房间并智能生成 ${summary.totalCount} 个点位`
}

export function buildSmartPointsVisionPrompt(opts: {
  projectName: string
  sheetName: string
  includeLighting: boolean
  existingAreas: ExistingSheetAreaAnchor[]
  allowedDeviceTypes?: string[]
  contentBounds?: [number, number, number, number] | null
  hasOriginalImage?: boolean
  annotationMode?: SmartPointAnnotationMode
}): string {
  const annotationMode = opts.annotationMode ?? DEFAULT_SMART_POINT_ANNOTATION_MODE
  const hasOriginalImage = Boolean(opts.hasOriginalImage)
  const validAreaTypes = AREA_TYPES.map((a) => `${a.value}(${a.label})`).join('、')
  const baseTypes = opts.includeLighting
    ? [...SMART_POINTS_NON_LIGHTING_TYPES, ...SMART_POINTS_LIGHTING_TYPES]
    : [...SMART_POINTS_NON_LIGHTING_TYPES]
  const allowedList = opts.allowedDeviceTypes?.length
    ? baseTypes.filter((t) => opts.allowedDeviceTypes!.includes(t))
    : baseTypes
  const allowedText = allowedList.map((t) => `${t}（${deviceTypeOf(t)?.name ?? t}）`).join('、')
  const boundsHint = opts.contentBounds
    ? `提示：已检测到本图纸的有效建筑内容主体位于整图归一化区间 x∈[${opts.contentBounds[0].toFixed(3)}, ${opts.contentBounds[2].toFixed(3)}], y∈[${opts.contentBounds[1].toFixed(3)}, ${opts.contentBounds[3].toFixed(3)}]，区间外为纯白留白，所有房间多边形与点位都必须落在该有效户型区域内。`
    : ''
  const areaHint = parseAreaM2Hint(`${opts.projectName} ${opts.sheetName}`)
  const scaleInstruction = [
    '【任务三：推算户型真实建筑尺度（scaleEstimate，用于自动标尺与图标比例联动）】',
    '请综合以下客观建筑线索估算【建筑本体外轮廓（不含四周大片草坪/泳池/弧形车道留白）】或整图有效区的真实宽度（widthMm）与高度（heightMm，单位毫米）及室内建筑面积（areaM2）：',
    '1. 优先直接读取图面印刷的尺寸标注链（如 17200、3600、4200 等轴线/开间进深毫米数）；',
    '2. 无尺寸标注时，严禁把带大庭院/泳池/车道的独栋画布按普通小公寓压缩！必须以建筑本体物理常识锚点反推：双车库进深 ≥5500mm / 宽 ≥5400mm（单车库进深 ≥5200mm）、主卧短边 ≥3000mm（面积 ≥11㎡）、常规次卧短边 ≥2400mm、完整卫生间短边 ≥1400mm、入户门宽 900–1000mm、室内房门宽 750–950mm、标准双人床 1800×2000mm、标准单部电梯井约 2000×2200mm；',
    ...(areaHint
      ? [`3. 项目名称/图纸名参考面积线索：约 ${areaHint}㎡（仅作量级校核，仍以实际户型跨度为准）；`]
      : []),
    '在顶层 JSON 输出 "scaleEstimate": {"widthMm": 16800, "heightMm": 23500, "areaM2": 320, "basis": "按图面双人床1800mm与双车库5800mm跨度估算"}（若确实无法判断可省略）。',
  ].join('\n')

  const dualImageHeader = hasOriginalImage
    ? [
        `请双图对照分析项目「${opts.projectName}」图纸「${opts.sheetName}」：`,
        '- 图 1（原始图纸）：保留了原设计师/业主全部灯具、筒射灯、灯带、开关面板、插座、传感器、空调、窗帘、控制连线与文字图例；',
        '- 图 2（规范白底图）：与图 1 像素严格对齐的纯白底建筑平面图，清晰呈现墙体、门窗洞口与中文房间边界（两张图使用完全相同的 0..1 归一化坐标系）。',
        '',
        '【任务零（最高优先级）：判别图 1 是否自带现有点位标注并决定复刻策略】',
        '1. 先仔细检查图 1（原始图纸），判定图纸类型 drawingType（"plain_floorplan" 纯户型图 / "lighting_plan" 灯光照明布置图 / "electrical_plan" 开关插座水电图 / "smart_plan" 全屋智能点位图）以及布尔值 hasExistingAnnotations（图 1 上是否已有现成灯具/开关/面板/AP/传感器/智能设备/连线标注）；',
        '2. 若 hasExistingAnnotations === true（原图自带点位设计）：',
        '   - 必须逐一识别并 100% 忠实提取图 1 上的全部现有标注点位，将其精确映射到图 2 的归一化 (0..1) 坐标，并逐条标记 "origin": "original_plan"；',
        '   - 严禁把图纸边缘的图例栏/标题栏/电气符号说明表（如 INSTALACIONES ELECTRICAS / LEGEND / ELECTRICAL SYMBOLS / 图例）里的示范符号当作真实点位提取，也严禁把图例框当成房间；',
        '   - 严禁丢弃、合并、遗漏或推倒重排原图已画好的灯具、开关、AP、音箱、网关、窗帘等设计点位！',
        annotationMode === 'preserve_only'
          ? '   - 【当前模式：preserve_only（仅还原原图点位）】严格只输出 "origin": "original_plan" 的原图点位，严禁输出任何 "origin": "ai_supplement" 新增点位！'
          : '   - 【当前模式：preserve_and_supplement（保留原图点位 + 智能补全）】100% 保留全部 "origin": "original_plan" 原图点位（坐标优先级最高，严禁覆盖或推挤原图点位），仅针对原图未画到的缺失智能设备（如电动窗帘轨 curtain-track、智能门锁 smart-lock、门磁 contact-sensor、人体/水浸/烟感传感器、中枢网关 gateway、全屋 AP）温和补全并标记 "origin": "ai_supplement"；',
        '3. 若 hasExistingAnnotations === false（图 1 为纯户型平面图，无现有点位标注）：',
        '   - drawingType 填 "plain_floorplan"，按下方住宅弱电与无主灯规范从零按图识房精准布点，全部点位标记 "origin": "ai_supplement"。',
      ].join('\n')
    : [
        `请分析项目「${opts.projectName}」图纸「${opts.sheetName}」的规范建筑平面图，并完成真实房间识别与全屋智能点位规划。`,
        '请在顶层 JSON 返回 "drawingType": "plain_floorplan"、"hasExistingAnnotations": false，并为每个点位标记 "origin": "ai_supplement"。',
      ].join('\n')

  const areaInstruction = opts.existingAreas.length
    ? [
        '【重要：用户已手画房间区域锚点】',
        `用户在图纸上已手动划分了 ${opts.existingAreas.length} 个房间区域，请严格尊重用户划分，不要改动、删除或新增假房间，直接将每个点位落入对应已有房间的真实边界内（roomId 填写下方 id）：`,
        JSON.stringify(
          opts.existingAreas.map((a) => ({
            id: a.id,
            name: a.name,
            areaType: a.areaType,
            poly: a.poly,
          })),
        ),
      ].join('\n')
    : [
        '【任务一：精准识别图纸上真实存在的全部房间区域】',
        `请仔细观察${hasOriginalImage ? '图 2（规范白底图）与图 1 的' : '平面图的'}深灰实墙、门窗洞口、家具与中文房间名称标注：`,
        '1. 逐一识别图中真实存在的每一个功能空间（主卧、次卧、儿童房、书房、客厅、餐厅、厨房、主卫、客卫/公卫、衣帽间、玄关、过道、阳台、洗衣房、储藏间、户外烧烤区、车库等——有几个识别几个，绝不编造图上不存在的房间，也绝不漏掉有明确文字或墙体围合的真实房间）；',
        '2. 严禁将图纸边缘的图例栏、标题栏或电气符号说明表（如 INSTALACIONES ELECTRICAS / LEGEND / ELECTRICAL SYMBOLS / 图例，或被误画在户外的「机电设备间」图例框）识别为真实房间，也严禁在图例框内输出任何点位；',
        '3. 多语/西语图纸房间命名必须准确校准：LAVANDERÍA→洗衣房（勿译厨房）、DESPENSA→储藏间（勿译阳台）、COCINA→厨房（独立识别勿并入餐厅）、CHURRASQUERA→户外烧烤区、PARQUEO→车库、MASTER SUITE→主卧；每个房间只保留 1 个准确名称，严禁在同一卧室内叠加「主卫/主卧」双标签；无文字手绘图必须严格依据家具、墙体围合与室外毗邻特征区分：紧邻泳池/庭院、半敞开或摆户外餐桌椅的区域必须标为露台（terrace）严禁错标成客厅，室内摆沙发/茶几/电视墙的会客区必须标为客厅（living）严禁错标成主卧；',
        '4. 每个房间给出紧贴墙体内边缘的 poly 多边形顶点（4~8 个归一化 [x, y] 坐标，顺时针闭合，L 形/异形空间请准确描出折角，矩形给 4 顶点）；',
        '5. 坐标必须以整张图片的左上角 (0, 0) 到右下角 (1, 1) 为基准，把四周白边也算在内，绝不能把裁切后的户型外框当作 (0, 0)~(1, 1)！',
        ...(boundsHint ? [`   ${boundsHint}`] : []),
        `6. areaType 必须从以下标准枚举中选择：${validAreaTypes}。`,
      ].join('\n')

  return [
    dualImageHeader,
    '',
    areaInstruction,
    '',
    '【任务二：结合门洞、窗户、家具与功能区精准排布/复刻智能点位】',
    `本次允许输出的 deviceType 仅限：${allowedText}。`,
    opts.includeLighting
      ? [
          '本次【开启照明布点】：原图已有灯具标注时必须逐一忠实提取；纯户型图或补全场景下结合客厅/餐厅/卧室/过道/厨卫吊顶与家具位置合理排布筒灯(downlight)、射灯(spotlight)、吸顶灯(ceiling-light)、吊灯(pendant-light)、灯带(light-strip)、面板灯(panel-light)等照明点位。',
          '- 折线发光灯带（light-strip）规范：当输出 deviceType="light-strip" 时，必须沿电视背景墙、沙发吊顶边、床头暗槽、橱柜底边或客厅/餐厅 L 型/U 型吊顶轮廓输出 "path": [[x1,y1],[x2,y2],...]（2~5 个 0..1 归一化顶点，所有折点严格落在所属房间多边形内部，直线给 2 点，L 型给 3 点，U 型给 4 点），并将 (x, y) 设为该灯带的中点坐标。',
        ].join('\n')
      : '本次【关闭照明布点】：严禁输出任何灯具类型（downlight/spotlight/ceiling-light/pendant-light/light-strip/track-light/wall-light/panel-light）。',
    '纯户型布点与缺失设备补全遵循真实住宅弱电与安装规范：',
    '- 入户门洞处：smart-lock（智能门锁）+ contact-sensor（门磁）；入户门内侧墙面放 touch-panel（中控屏）或 switch-2；玄关顶面放 motion-sensor（人体存在传感器）；',
    '- 外窗/落地窗/阳台推拉门内侧紧贴窗边：curtain-track（电动窗帘轨，只放在有真实外窗/阳台门的房间窗边，不要放在房间正中）；',
    '- 客厅：必须配备墙面开关 switch-3（门侧/主通道墙，确保客厅灯光本地可控不漏配开关）、touch-panel（客厅主入口墙面）、gateway（弱电箱或电视柜附近，整层 1 个）、vrf-controller（客厅墙面，整层 1 个）、ceiling-ap 或 ap-node（客厅开阔顶面）、network-panel（电视墙）；',
    '- 餐厅：餐桌上方（开启照明时放 pendant-light）与近通道墙 switch-2、speaker（客厅或餐厅/书房按需放置）；',
    '- 厨房：水槽/橱柜附近放 water-sensor（水浸）、顶面中部放 smoke-sensor（烟感）、门侧放 switch-1；',
    '- 主卧 / 次卧 / 儿童房 / 书房：房门内侧墙必放 switch-2，外窗内侧放 curtain-track，大平层/远处卧室顶面按覆盖需求补放 ap-node 或 ceiling-ap（避免重复扎堆），主卧可放 motion-sensor（起夜联动）与 temp-sensor，书房书桌墙面放 network-panel；',
    '- 卫生间（主卫/客卫/公卫）：门口墙侧放 switch-1、洗手盆/马桶/淋浴旁放 water-sensor、顶面放 motion-sensor；',
    '- 洗衣房 / 储藏间 / 家政间：门口墙侧放 switch-1（防漏配开关），洗衣房配 water-sensor；小空间照明优先选 downlight / panel-light 或小吸顶灯，勿配大功率主灯；',
    '- 过道 / 衣帽间 / 玄关：顶面放 motion-sensor 与对应开关/筒灯；若图中有车库则必配入口墙面开关 switch-1 以及 garage-door-ctrl / ev-charger / motion-sensor（按需配 camera）；',
    '- 露台 / 户外大露台 / 泳池周边庭院（terrace）：开启照明时必配户外防雨壁灯（wall-light）与庭院景观照明（wall-light / downlight / light-strip），并在通往露台门侧或柱墙配墙面开关 switch-1，同时在后院露台/泳池周边补强安防监控 camera；',
    '- 门廊 / 入户室外门厅（porch）：入户门旁墙面必配墙面开关 switch-1（防漏配开关），开启照明时配迎宾壁灯/筒灯（wall-light / downlight），并按需配 doorbell / motion-sensor / camera；',
    '- 开关覆盖核查：凡含灯具的主空间（客厅、餐厅、主卧、次卧、书房、厨房、车库、门廊、露台等）必须至少落 1 个墙面智能开关（switch-1/2/3）或中控屏（touch-panel），避免出现「灯具无开关控制」提示；',
    '- 摄像头 camera：常规公寓整层 1–2 个（入户或客厅角落），带露台/泳池/庭院/车库的独栋别墅可在入户门廊、后院露台/泳池周边与车库外侧布设最多 3–4 个（绝不放卧室/卫生间）。',
    '- 每个点位的 (x, y) 必须严格落在所属真实房间的多边形内部（原图点位按图 1 原坐标精确映射），补全点位与原图点位之间留出清晰间距，绝不重叠堆叠或飞出户型外墙！',
    '',
    scaleInstruction,
    '',
    '严格只输出一个合法 JSON 对象（不要 Markdown 代码块前后废话）：',
    opts.includeLighting
      ? '{"drawingType":"lighting_plan","hasExistingAnnotations":true,"scaleEstimate":{"widthMm":14200,"heightMm":9800,"areaM2":125,"basis":"按主卧1800mm床宽与入户门1000mm估算"},"rooms":[{"id":"r1","name":"客厅","areaType":"living","poly":[[0.52,0.38],[0.90,0.38],[0.90,0.68],[0.52,0.68]]}],"placements":[{"roomId":"r1","room":"客厅","deviceType":"downlight","x":0.62,"y":0.48,"origin":"original_plan","reason":"原图客厅顶面筒灯标注"},{"roomId":"r1","room":"客厅","deviceType":"light-strip","x":0.71,"y":0.40,"path":[[0.56,0.40],[0.86,0.40]],"origin":"ai_supplement","reason":"电视墙吊顶贴墙灯带"},{"roomId":"r1","room":"客厅","deviceType":"curtain-track","x":0.87,"y":0.42,"origin":"ai_supplement","reason":"原图窗边补全电动窗帘轨"}],"notes":"60字以内简明说明"}'
      : '{"drawingType":"lighting_plan","hasExistingAnnotations":true,"scaleEstimate":{"widthMm":14200,"heightMm":9800,"areaM2":125,"basis":"按主卧1800mm床宽与入户门1000mm估算"},"rooms":[{"id":"r1","name":"客厅","areaType":"living","poly":[[0.52,0.38],[0.90,0.38],[0.90,0.68],[0.52,0.68]]}],"placements":[{"roomId":"r1","room":"客厅","deviceType":"switch-3","x":0.55,"y":0.64,"origin":"original_plan","reason":"原图客厅入口开关"},{"roomId":"r1","room":"客厅","deviceType":"curtain-track","x":0.87,"y":0.42,"origin":"ai_supplement","reason":"原图窗边补全电动窗帘轨"}],"notes":"60字以内简明说明"}',
  ].join('\n')
}
