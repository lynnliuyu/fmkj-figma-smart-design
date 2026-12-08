import type { Twin3dHeroStage } from '@/lib/twin3d-payload'

/**
 * 官网首页 `/` 与 `/demo` 共享的真实示范户型规格 —— 严格对齐 twin-3d 内置
 * `REFERENCE_RESIDENCE_PLAN`（`reference_residence_110`，10.7m × 10.6m 改善三居，10 间功能区）。
 *
 * 严禁出现内部测试型号、裸设备英文枚举或任何第三方电商外链。
 */

export const REFERENCE_RESIDENCE_PLAN_ID = 'reference_residence_110' as const

export const REFERENCE_RESIDENCE_META = {
  id: REFERENCE_RESIDENCE_PLAN_ID,
  name: '10.7m × 10.6m 改善三居',
  fullTitle: '繁梦空间 · 10.7m×10.6m 改善三居实景示范方案',
  dimensionsLabel: '10,695 × 10,595 mm',
  areaSqm: 113.4,
  roomCount: 10,
} as const

export type StageIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6

export type Stage3dVisualMode = 'day' | 'night' | 'heating'

export type QuoteViewMode = 'owner' | 'integrator'

export type SubsystemId =
  | 'lighting'
  | 'switch'
  | 'curtain'
  | 'sensor'
  | 'hvac'
  | 'heating'
  | 'wifi'
  | 'lock'
  | 'gateway'

export interface StageChapter {
  index: StageIndex
  code: string
  shortLabel: string
  eyebrow: string
  title: string
  description: string
  drawingNo: string
  scaleLabel: string
  range: readonly [number, number]
}

export const STAGE_CHAPTERS: readonly StageChapter[] = [
  {
    index: 0,
    code: '00',
    shortLabel: '开篇',
    eyebrow: 'ARCHITECTURAL SMART HOME STUDIO',
    title: '每一套全屋智能，都始于一张平面图。',
    description:
      '繁梦空间将原始户型图沿建筑制图逻辑转化为规范线稿、全屋点位、实时 3D 空间、精准报价与整套交付方案。眼前即是一套 10.7m×10.6m 改善三居的真实演示。',
    drawingNo: 'FMKJ-A100',
    scaleLabel: '1 : 100',
    range: [0, 0.14],
  },
  {
    index: 1,
    code: '01',
    shortLabel: '2D 户型图',
    eyebrow: 'STEP 01 · 2D 实景平面图输入',
    title: '上传户型布置图，直接进入建筑工作台',
    description:
      '支持手机翻拍、物业纸质图与带标注的原始 CAD 截图，免去手工重描，直接按毫米级比例对齐建筑外轮廓与空间尺寸。',
    drawingNo: 'FMKJ-A101',
    scaleLabel: '1 : 100',
    range: [0.14, 0.28],
  },
  {
    index: 2,
    code: '02',
    shortLabel: '规范化',
    eyebrow: 'STEP 02 · 智能规范复刻',
    title: '剥离杂线，重建闭合墙骨与门窗体系',
    description:
      '自动纠偏倾斜透视，按建筑制图规范重建 10 间功能区的承重外墙、室内隔墙、门窗洞口与轴号尺标，为后续点位与 3D 升维打好底稿。',
    drawingNo: 'FMKJ-A102',
    scaleLabel: '1 : 100',
    range: [0.28, 0.43],
  },
  {
    index: 3,
    code: '03',
    shortLabel: '点位布局',
    eyebrow: 'STEP 03 · 全屋强弱电与智能点位布局',
    title: '灯、窗、风、暖、网、锁，十区精准落位',
    description:
      '高亮呈现 10.7m×10.6m 改善三居全屋灯控、零火开关、电动窗帘、存在传感、中央空调、水地暖分室控温、全屋网络与入户门锁点位。',
    drawingNo: 'FMKJ-A103',
    scaleLabel: '1 : 75',
    range: [0.43, 0.58],
  },
  {
    index: 4,
    code: '04',
    shortLabel: '3D 升维',
    eyebrow: 'STEP 04 · 实时 2D → 3D 空间生长',
    title: '从纸面拔地而起，提前走进未来之家',
    description:
      '由繁梦空间实时 3D 引擎扫光升维，还原弧形沙发客厅、岛台餐厨、主卧套房与抬高地台多功能房。支持白天自然光、夜间 3000K 暖光与水地暖透视一键切换，并可直接鼠标拖拽 360° 旋转。',
    drawingNo: 'FMKJ-A104',
    scaleLabel: 'PERSP.',
    range: [0.58, 0.76],
  },
  {
    index: 5,
    code: '05',
    shortLabel: '智能报价',
    eyebrow: 'STEP 05 · 点位单源实时报价',
    title: '点位即清单，业主估算与集成商留白自由切换',
    description:
      '图上每一处智能点位自动汇总为 10.7m×10.6m 改善三居分系统清单。业主版提供清晰参考预算；集成商一键切为留白待定价，零电商外链、放心直交客户。',
    drawingNo: 'FMKJ-A105',
    scaleLabel: 'SPEC.',
    range: [0.76, 0.89],
  },
  {
    index: 6,
    code: '06',
    shortLabel: '整套方案',
    eyebrow: 'STEP 06 · 完整交付方案',
    title: '每一份方案都始于平面，但我们不止于平面。',
    description:
      '同一套空间数据一键输出 3D 漫游提案、多版式报价单、点位施工图与交底清单。现在即可进入示例 3D 空间自由漫游，或上传自己的平面图极速出方案。',
    drawingNo: 'FMKJ-A106',
    scaleLabel: '1 : 100',
    range: [0.89, 1.0],
  },
] as const

export interface SubsystemSpec {
  id: SubsystemId
  name: string
  colorHex: string
}

export const SMART_SUBSYSTEMS: readonly SubsystemSpec[] = [
  { id: 'lighting', name: '无主灯控', colorHex: '#B8452A' },
  { id: 'switch', name: '智能开关', colorHex: '#2B5B6C' },
  { id: 'curtain', name: '电动窗帘', colorHex: '#8C6A3D' },
  { id: 'sensor', name: '存在传感', colorHex: '#3D7A63' },
  { id: 'hvac', name: '中央空调', colorHex: '#4E6B8A' },
  { id: 'heating', name: '水地暖控温', colorHex: '#C95A2B' },
  { id: 'wifi', name: '全屋网络', colorHex: '#5A4D7C' },
  { id: 'lock', name: '入户门锁', colorHex: '#9A3F2B' },
  { id: 'gateway', name: '本地中枢', colorHex: '#1D1D1F' },
] as const

export interface ReferenceRoomSpec {
  /** 严格匹配 twin-3d/src/demos/referenceResidence.ts 中的 room.id */
  id: string
  name: string
  enName: string
  areaSqm: number
  sceneLabel: string
  sceneSummary: string
  devices: readonly { subsystem: SubsystemId; label: string; qty: number }[]
}

export const REFERENCE_RESIDENCE_ROOMS: readonly ReferenceRoomSpec[] = [
  {
    id: 'living_room',
    name: '客厅',
    enName: 'LIVING ROOM',
    areaSqm: 13.5,
    sceneLabel: '会客 / 观影 / 归家',
    sceneSummary:
      '弧形沙发区配东向全景落地窗与双轨电动梦幻帘，防眩筒射灯与吊顶暗藏灯槽联动调色温，水地暖与中央空调分区协同。',
    devices: [
      { subsystem: 'lighting', label: '防眩深杯射灯与磁吸轨道灯组', qty: 6 },
      { subsystem: 'switch', label: '四键拉丝金属场景智能开关', qty: 2 },
      { subsystem: 'curtain', label: '2.7m 落地窗双轨静音窗帘电机', qty: 2 },
      { subsystem: 'sensor', label: '吸顶毫米波人体存在传感器', qty: 1 },
      { subsystem: 'hvac', label: '中央空调多联机温控面板', qty: 1 },
      { subsystem: 'heating', label: '客厅独立水地暖温控与执行器', qty: 1 },
    ],
  },
  {
    id: 'dining_room',
    name: '餐厅',
    enName: 'DINING & ISLAND',
    areaSqm: 12.1,
    sceneLabel: '用餐 / 备餐 / 聚会',
    sceneSummary:
      '岛台餐桌一体化中心位布置高显指餐厅吊灯与无线漫游主节点，边缘本地中枢汇聚全屋设备，断网照常稳定执行。',
    devices: [
      { subsystem: 'lighting', label: '高显指岛台餐桌线性吊灯', qty: 2 },
      { subsystem: 'switch', label: '餐边柜三键智能场景面板', qty: 1 },
      { subsystem: 'wifi', label: '吸顶式全屋高速无线主节点', qty: 1 },
      { subsystem: 'gateway', label: '全屋本地化边缘多协议中枢网关', qty: 1 },
    ],
  },
  {
    id: 'master_bedroom',
    name: '主卧套房',
    enName: 'MASTER SUITE',
    areaSqm: 16.4,
    sceneLabel: '助眠 / 晨起 / 起夜微光',
    sceneSummary:
      '含东向观景飘窗与 L 型步入衣帽间，床头双控无极调光、夜间脚底柔光引导，飘窗电动开合帘按日出曲线柔光唤醒。',
    devices: [
      { subsystem: 'lighting', label: '无主灯洗墙槽与床头阅读射灯', qty: 6 },
      { subsystem: 'switch', label: '床头双控旋钮调光智能面板', qty: 2 },
      { subsystem: 'curtain', label: '主卧飘窗双轨静音电动窗帘', qty: 2 },
      { subsystem: 'heating', label: '主卧分室水地暖智能温控器', qty: 1 },
      { subsystem: 'wifi', label: '主卧墙壁面板无线扩展节点', qty: 1 },
    ],
  },
  {
    id: 'multifunction_room',
    name: '多功能房',
    enName: 'PLATFORM STUDY',
    areaSqm: 11.5,
    sceneLabel: '专注办公 / 亲子茶室',
    sceneSummary:
      '抬高 150mm 定制地台空间，与客厅半高隔断通透呼应；支持 4500K 专注学习光与 3000K 休闲茶室光一键切换。',
    devices: [
      { subsystem: 'lighting', label: '书桌防眩线性吊灯与地台氛围灯带', qty: 4 },
      { subsystem: 'curtain', label: '东窗静音电动卷帘电机', qty: 1 },
      { subsystem: 'heating', label: '地台区水地暖温控模块', qty: 1 },
      { subsystem: 'wifi', label: '多功能房千兆面板无线节点', qty: 1 },
    ],
  },
  {
    id: 'bedroom_2',
    name: '次卧',
    enName: 'BEDROOM 02',
    areaSqm: 10.4,
    sceneLabel: '学习 / 休憩 / 节能',
    sceneSummary: '配双侧通顶衣柜与西窗学习书桌，人体存在感应自动联动空调与灯具离室节能。',
    devices: [
      { subsystem: 'lighting', label: '无频闪护眼主灯与衣柜感应灯带', qty: 3 },
      { subsystem: 'switch', label: '双键零火智能开关面板', qty: 1 },
      { subsystem: 'curtain', label: '次卧电动窗帘静音电机', qty: 1 },
      { subsystem: 'heating', label: '次卧水地暖独立温控面板', qty: 1 },
    ],
  },
  {
    id: 'kitchen',
    name: 'U 型厨房',
    enName: 'KITCHEN',
    areaSqm: 9.5,
    sceneLabel: '烹饪补光 / 漏水烟感守护',
    sceneSummary:
      'U 型操作台配置吊柜手扫无影灯带，同步部署厨房水浸与烟雾安全探测器，异常即时本地声光告警与手机推送。',
    devices: [
      { subsystem: 'lighting', label: '防油污平板灯与台面手扫灯带', qty: 3 },
      { subsystem: 'sensor', label: '厨房水浸与烟雾安全监测套装', qty: 2 },
    ],
  },
  {
    id: 'entrance_art',
    name: '玄关 · 时光一隅',
    enName: 'FOYER & ART',
    areaSqm: 6.3,
    sceneLabel: '归家亮灯 / 一键离家布防',
    sceneSummary:
      '推开 3D 人脸智能门锁即联动点亮时光一隅景观绿植射灯与玄关柔光；出门按一键离家，全屋灯光与空调自动关闭并进入布防。',
    devices: [
      { subsystem: 'lock', label: '3D 结构光人脸识别全自动门锁', qty: 1 },
      { subsystem: 'sensor', label: '玄关人体存在感应模块', qty: 1 },
      { subsystem: 'switch', label: '入户一键离家布防场景开关', qty: 1 },
    ],
  },
  {
    id: 'master_bath',
    name: '主卫',
    enName: 'MASTER BATH',
    areaSqm: 3.7,
    sceneLabel: '人来亮灯 / 自动除雾换气',
    sceneSummary: '防潮毫米波存在传感防久坐误关灯，湿度超标自动开启静音排风换气。',
    devices: [
      { subsystem: 'lighting', label: '防潮镜前灯与深防眩防水射灯', qty: 3 },
      { subsystem: 'sensor', label: '卫浴防潮存在与温湿度传感器', qty: 1 },
    ],
  },
  {
    id: 'public_bath',
    name: '公卫',
    enName: 'PUBLIC BATH',
    areaSqm: 3.5,
    sceneLabel: '起夜柔光 / 干湿感应',
    sceneSummary: '深夜入厕自动触发 20% 柔光防刺眼模式，离室延时自动关闭灯具与新风排风。',
    devices: [
      { subsystem: 'lighting', label: '防潮防水筒射灯与镜柜灯带', qty: 2 },
      { subsystem: 'sensor', label: '卫浴防潮存在传感器', qty: 1 },
    ],
  },
  {
    id: 'homemaking_cloak',
    name: '家政 / 鞋帽间',
    enName: 'UTILITY & CLOAK',
    areaSqm: 6.2,
    sceneLabel: '入室即亮 / 洗衣漏水预警',
    sceneSummary: '家政洗衣区部署水浸预警模块，鞋帽收纳区配置感应柔光照明。',
    devices: [
      { subsystem: 'lighting', label: '家政间平板灯与鞋柜层板感应灯', qty: 2 },
      { subsystem: 'sensor', label: '洗衣区水浸监测与入室感应', qty: 2 },
    ],
  },
] as const

export interface StageQuoteLineItem {
  id: string
  subsystem: SubsystemId
  systemName: string
  productName: string
  spec: string
  qty: number
  unit: string
  /** 点击报价行时用于在真 3D 引擎中聚焦展示的主房间 ID */
  primaryRoomId: string
  /** 仅在「业主参考价」视图展示的参考单价（元）；集成商留白模式全量展示「待定价」 */
  referenceUnitPrice: number
}

/** 10.7m × 10.6m 改善三居（10 间功能区）单源汇总智能报价清单 */
export const REFERENCE_RESIDENCE_QUOTE_ITEMS: readonly StageQuoteLineItem[] = [
  {
    id: 'rr-q1',
    subsystem: 'lighting',
    systemName: '无主灯控',
    productName: '防眩深杯双色温筒射灯（全屋 10 区）',
    spec: '2700K–6000K · 显指 Ra97 · 深度防眩',
    qty: 22,
    unit: '盏',
    primaryRoomId: 'living_room',
    referenceUnitPrice: 268,
  },
  {
    id: 'rr-q2',
    subsystem: 'lighting',
    systemName: '无主灯控',
    productName: '暗藏式线性洗墙灯槽与地台氛围灯带',
    spec: '无频闪恒压驱动 · 含定制铝槽',
    qty: 6,
    unit: '组',
    primaryRoomId: 'multifunction_room',
    referenceUnitPrice: 640,
  },
  {
    id: 'rr-q3',
    subsystem: 'switch',
    systemName: '智能开关',
    productName: '零火拉丝金属多键场景智能开关',
    spec: '纯平微动 · 支持无线转情景联动',
    qty: 8,
    unit: '只',
    primaryRoomId: 'living_room',
    referenceUnitPrice: 329,
  },
  {
    id: 'rr-q4',
    subsystem: 'switch',
    systemName: '智能开关',
    productName: '主卧床头双控无极旋钮调光面板',
    spec: '阻尼旋钮 · 助眠 / 起夜一键触发',
    qty: 2,
    unit: '只',
    primaryRoomId: 'master_bedroom',
    referenceUnitPrice: 449,
  },
  {
    id: 'rr-q5',
    subsystem: 'curtain',
    systemName: '电动窗帘',
    productName: '超静音电动窗帘电机与定制轨道套装',
    spec: '客厅落地窗 + 主卧飘窗 + 次卧 + 多功能房',
    qty: 6,
    unit: '套',
    primaryRoomId: 'living_room',
    referenceUnitPrice: 1180,
  },
  {
    id: 'rr-q6',
    subsystem: 'sensor',
    systemName: '存在传感',
    productName: '吸顶毫米波人体存在传感器（含防潮版）',
    spec: '客厅 / 玄关 / 双卫 / 家政间静止微动识别',
    qty: 5,
    unit: '只',
    primaryRoomId: 'entrance_art',
    referenceUnitPrice: 299,
  },
  {
    id: 'rr-q7',
    subsystem: 'sensor',
    systemName: '存在传感',
    productName: '厨房与家政间水浸、烟雾安全探测套装',
    spec: '本地声光告警 · 异常实时推送',
    qty: 3,
    unit: '套',
    primaryRoomId: 'kitchen',
    referenceUnitPrice: 219,
  },
  {
    id: 'rr-q8',
    subsystem: 'hvac',
    systemName: '中央空调',
    productName: '全屋多联机中央空调智能温控模块',
    spec: '客餐厅 + 主卧 + 次卧 + 多功能房独立控温',
    qty: 4,
    unit: '套',
    primaryRoomId: 'living_room',
    referenceUnitPrice: 780,
  },
  {
    id: 'rr-q9',
    subsystem: 'heating',
    systemName: '水地暖控温',
    productName: '分室水地暖智能温控器与电热执行器套装',
    spec: '分集水器联动 · 离家低温防冻节能',
    qty: 5,
    unit: '区',
    primaryRoomId: 'master_bedroom',
    referenceUnitPrice: 680,
  },
  {
    id: 'rr-q10',
    subsystem: 'wifi',
    systemName: '全屋网络',
    productName: '全屋高速无线漫游节点套装（主控 + 3 节点）',
    spec: '餐厅吸顶主节点 + 主卧 / 多功能房千兆覆盖',
    qty: 4,
    unit: '台',
    primaryRoomId: 'dining_room',
    referenceUnitPrice: 780,
  },
  {
    id: 'rr-q11',
    subsystem: 'lock',
    systemName: '入户门锁',
    productName: '3D 结构光人脸识别全自动入户门锁',
    spec: '金融级安全 · 归家亮灯与离家布防联动',
    qty: 1,
    unit: '把',
    primaryRoomId: 'entrance_art',
    referenceUnitPrice: 2499,
  },
  {
    id: 'rr-q12',
    subsystem: 'gateway',
    systemName: '本地中枢',
    productName: '全屋本地化边缘多协议中枢网关',
    spec: '有线供电 · 断网本地自动化照常运行',
    qty: 1,
    unit: '台',
    primaryRoomId: 'dining_room',
    referenceUnitPrice: 999,
  },
] as const

export function computeReferenceQuoteTotal(
  items: readonly StageQuoteLineItem[] = REFERENCE_RESIDENCE_QUOTE_ITEMS,
): number {
  return items.reduce((sum, item) => sum + item.qty * item.referenceUnitPrice, 0)
}

export function formatCny(amount: number): string {
  return `¥${Math.round(amount).toLocaleString('zh-CN')}`
}

/** 根据连续滚动进度 [0, 1] 映射当前所属阶段索引 (0..6) */
export function resolveStageFromProgress(progress: number): StageIndex {
  const clamped = Math.max(0, Math.min(1, progress))
  for (let i = STAGE_CHAPTERS.length - 1; i >= 0; i--) {
    if (clamped >= STAGE_CHAPTERS[i].range[0]) {
      return STAGE_CHAPTERS[i].index
    }
  }
  return 0
}

/** 将首页当前阶段 + 3D 光影/地暖子模式映射为 twin-3d 宿主指令 `Twin3dHeroStage` */
export function resolveHeroStageForChapter(
  stage: StageIndex,
  visualMode3d: Stage3dVisualMode,
): Twin3dHeroStage {
  if (stage === 0 || stage === 1) return 'plan_2d'
  if (stage === 2) return 'normalize'
  if (stage === 3) return 'points'
  if (stage === 4) {
    if (visualMode3d === 'night') return '3d_night'
    if (visualMode3d === 'heating') return '3d_heating'
    return '3d_day'
  }
  if (stage === 5) return 'quote'
  return 'closing'
}
