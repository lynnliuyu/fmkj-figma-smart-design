/**
 * Casa Serra 风格官网 2D→3D 建筑交互展厅的纯数据规格。
 *
 * 坐标系（米）：
 * - X：东西向 [-6.8, +6.8]（总宽 13.6 m）
 * - Z：南北向 [-4.6, +4.6]（总深 9.2 m，-Z 为北、+Z 为南）
 * - Y：竖直高度 [0, 2.8]（标准层高 2.80 m）
 *
 * 严禁出现任何内部设备枚举名、测试型号或第三方电商外链。
 */

export type StageIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6

export type StageLightingMode = 'day' | 'night'

export type QuoteViewMode = 'owner' | 'integrator'

export type SubsystemId =
  | 'lighting'
  | 'switch'
  | 'curtain'
  | 'sensor'
  | 'hvac'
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
  /** 滚动区间 [start, end]，覆盖 [0, 1] */
  range: readonly [number, number]
  /** 点击比例尺跳转时的目标归一化进度 */
  focusProgress: number
}

export const STAGE_CHAPTERS: readonly StageChapter[] = [
  {
    index: 0,
    code: '00',
    shortLabel: '开篇',
    eyebrow: 'ARCHITECTURAL SMART HOME STUDIO',
    title: '每一套全屋智能，都始于一张平面图。',
    description:
      '繁梦空间将混乱的原始户型图，沿建筑制图逻辑依次转化为规范线稿、全屋智能点位、实时 3D 空间、精准报价单与整套交付方案。',
    drawingNo: 'FMKJ-A100',
    scaleLabel: '1 : 100',
    range: [0, 0.14],
    focusProgress: 0.02,
  },
  {
    index: 1,
    code: '01',
    shortLabel: '2D 户型图',
    eyebrow: 'STEP 01 · 2D 户型图输入',
    title: '随手拍的旧图纸，直接放上工作台',
    description:
      '手机翻拍、物业纸质图、带杂乱尺寸与手写批注的原始 CAD 截图，无需人工重描，直接上传即可进入建筑空间识别。',
    drawingNo: 'FMKJ-A101',
    scaleLabel: '1 : 100',
    range: [0.14, 0.28],
    focusProgress: 0.21,
  },
  {
    index: 2,
    code: '02',
    shortLabel: '规范化',
    eyebrow: 'STEP 02 · 智能规范复刻',
    title: '朱红扫描一过，杂线褪去、墙骨归正',
    description:
      '自动纠偏倾斜视角、剥离杂乱文字与家具涂鸦，按建筑制图规范重建闭合外墙、门窗洞口、轴号体系与精准比例尺。',
    drawingNo: 'FMKJ-A102',
    scaleLabel: '1 : 100',
    range: [0.28, 0.43],
    focusProgress: 0.36,
  },
  {
    index: 3,
    code: '03',
    shortLabel: '点位布局',
    eyebrow: 'STEP 03 · 8 大子系统点位布局',
    title: '灯、窗、风、网、锁，逐房间精准落位',
    description:
      '覆盖智能灯控、零火开关、电动窗帘、人体存在传感、暖通空调、全屋 Wi-Fi、入户门锁与边缘中枢 8 大系统。点击图中十字准星查看房间配置。',
    drawingNo: 'FMKJ-A103',
    scaleLabel: '1 : 75',
    range: [0.43, 0.58],
    focusProgress: 0.51,
  },
  {
    index: 4,
    code: '04',
    shortLabel: '3D 生成',
    eyebrow: 'STEP 04 · 实时 3D 空间生长',
    title: '从纸面拔地而起，提前走进未来之家',
    description:
      '墙体、落地窗、白模家具与全屋照明直接从平面图实时升维。支持一键切换白天自然采光与夜间 3000K 全屋暖光，给业主一眼看懂的说服力。',
    drawingNo: 'FMKJ-A104',
    scaleLabel: 'PERSP.',
    range: [0.58, 0.75],
    focusProgress: 0.67,
  },
  {
    index: 5,
    code: '05',
    shortLabel: '智能报价',
    eyebrow: 'STEP 05 · 点位单源实时报价',
    title: '点位即清单，业主估算与集成商留白自由切换',
    description:
      '图上每一颗点位自动汇总为分系统设备清单与预算报价。面向业主呈现清晰参考总价；面向集成商一键切为留白待定价，零电商外链、放心直交客户。',
    drawingNo: 'FMKJ-A105',
    scaleLabel: 'SPEC.',
    range: [0.75, 0.89],
    focusProgress: 0.82,
  },
  {
    index: 6,
    code: '06',
    shortLabel: '整套方案',
    eyebrow: 'STEP 06 · 完整交付方案',
    title: '每一份方案都始于平面，但我们不止于平面。',
    description:
      '同一份空间数据一键输出客户提案、多版式报价单、点位施工图与交底核对清单。现在即可网页极速试出方案，或下载桌面专业版开启全流程工作台。',
    drawingNo: 'FMKJ-A106',
    scaleLabel: '1 : 100',
    range: [0.89, 1.0],
    focusProgress: 0.96,
  },
] as const

export interface SubsystemSpec {
  id: SubsystemId
  name: string
  shortName: string
  colorHex: string
  colorNum: number
}

export const SMART_SUBSYSTEMS: readonly SubsystemSpec[] = [
  { id: 'lighting', name: '智能灯控', shortName: '灯控', colorHex: '#B8452A', colorNum: 0xb8452a },
  { id: 'switch', name: '智能开关', shortName: '开关', colorHex: '#2B5B6C', colorNum: 0x2b5b6c },
  { id: 'curtain', name: '电动窗帘', shortName: '窗帘', colorHex: '#8C6A3D', colorNum: 0x8c6a3d },
  { id: 'sensor', name: '环境传感', shortName: '传感', colorHex: '#3D7A63', colorNum: 0x3d7a63 },
  { id: 'hvac', name: '暖通空调', shortName: '空调', colorHex: '#4E6B8A', colorNum: 0x4e6b8a },
  { id: 'wifi', name: '全屋网络', shortName: 'Wi-Fi', colorHex: '#5A4D7C', colorNum: 0x5a4d7c },
  { id: 'lock', name: '智能门锁', shortName: '门锁', colorHex: '#9A3F2B', colorNum: 0x9a3f2b },
  { id: 'gateway', name: '中枢网关', shortName: '网关', colorHex: '#1D1D1F', colorNum: 0x1d1d1f },
] as const

export const PLAN_BOUNDS = {
  width: 13.6,
  depth: 9.2,
  halfW: 6.8,
  halfD: 4.6,
  wallHeight: 2.75,
} as const

export interface RoomSpec {
  id: string
  name: string
  enName: string
  areaSqm: number
  /** [x0, z0, x1, z1]（米） */
  rect: readonly [number, number, number, number]
  center: readonly [number, number]
  lightIntensity: number
  wet?: boolean
  sceneLabel: string
  sceneSummary: string
  devices: readonly { subsystem: SubsystemId; label: string; qty: number }[]
}

export const RESIDENCE_ROOMS: readonly RoomSpec[] = [
  {
    id: 'living',
    name: '客厅',
    enName: 'LIVING',
    areaSqm: 26.7,
    rect: [-6.8, 0.0, -1.0, 4.6],
    center: [-3.9, 2.3],
    lightIntensity: 1.0,
    sceneLabel: '会客 / 观影 / 归家',
    sceneSummary:
      '南向大面落地窗配双轨梦幻帘，无主灯防眩射灯与吊顶线性灯槽协同调色温，一键切换观影柔和氛围。',
    devices: [
      { subsystem: 'lighting', label: '防眩深杯筒射灯与线性灯槽', qty: 8 },
      { subsystem: 'switch', label: '四键场景智能开关面板', qty: 2 },
      { subsystem: 'curtain', label: '双轨静音开合窗帘电机', qty: 2 },
      { subsystem: 'sensor', label: '毫米波人体存在传感器', qty: 1 },
      { subsystem: 'hvac', label: '中央空调多联机控制面板', qty: 1 },
      { subsystem: 'wifi', label: '吸顶式全屋高速无线节点', qty: 1 },
    ],
  },
  {
    id: 'dining',
    name: '餐厅',
    enName: 'DINING',
    areaSqm: 14.4,
    rect: [-3.4, -4.6, 0.2, 0.0],
    center: [-1.6, -2.3],
    lightIntensity: 0.88,
    sceneLabel: '用餐 / 晨间咖啡',
    sceneSummary:
      '餐桌上方 3000K 重点显指吊灯与餐边柜感应层板灯联动，中枢网关隐蔽安置于弱电柜内实现本地毫秒级响应。',
    devices: [
      { subsystem: 'lighting', label: '高显指餐厅吊灯调光驱动', qty: 2 },
      { subsystem: 'switch', label: '三键金属拉丝智能开关', qty: 1 },
      { subsystem: 'gateway', label: '全屋本地多协议中枢网关', qty: 1 },
      { subsystem: 'hvac', label: '客餐厅分区地暖温控器', qty: 1 },
    ],
  },
  {
    id: 'kitchen',
    name: '厨房',
    enName: 'KITCHEN',
    areaSqm: 10.2,
    rect: [-6.8, -4.6, -3.4, -1.6],
    center: [-5.1, -3.1],
    lightIntensity: 0.78,
    wet: true,
    sceneLabel: '备餐 / 安全守护',
    sceneSummary:
      '吊柜底部无影手扫灯带随人亮起，水浸与烟感全天候静默守护，异常自动推警并联动机械手关阀。',
    devices: [
      { subsystem: 'lighting', label: '防雾平板灯与橱柜手扫灯带', qty: 3 },
      { subsystem: 'sensor', label: '水浸与燃气烟雾安全探测', qty: 2 },
      { subsystem: 'switch', label: '双键防水智能控制面板', qty: 1 },
    ],
  },
  {
    id: 'entry',
    name: '玄关',
    enName: 'FOYER',
    areaSqm: 5.7,
    rect: [-6.8, -1.6, -3.4, 0.0],
    center: [-5.1, -0.8],
    lightIntensity: 0.72,
    sceneLabel: '入户归家 / 一键离家',
    sceneSummary:
      '人脸识别智能门锁解锁瞬间触发「归家模式」，玄关柔光渐亮、客厅窗帘缓缓拉开、空调提前开启舒适温度。',
    devices: [
      { subsystem: 'lock', label: '3D 人脸识别全自动智能门锁', qty: 1 },
      { subsystem: 'switch', label: '入户一键离家场景开关', qty: 1 },
      { subsystem: 'sensor', label: '玄关人体移动感应模块', qty: 1 },
      { subsystem: 'lighting', label: '鞋柜悬空底槽感应柔光带', qty: 2 },
    ],
  },
  {
    id: 'master',
    name: '主卧',
    enName: 'MASTER SUITE',
    areaSqm: 18.5,
    rect: [-1.0, 0.0, 6.8, 4.6],
    center: [2.9, 2.3],
    lightIntensity: 0.92,
    sceneLabel: '助眠 / 晨起 / 起夜微光',
    sceneSummary:
      '床头双控旋钮支持无极调光调色，深夜下床自动点亮 15% 踢脚护眼微光，清晨窗帘按日出曲线轻柔唤醒。',
    devices: [
      { subsystem: 'lighting', label: '床头阅读射灯与暗藏洗墙灯槽', qty: 6 },
      { subsystem: 'switch', label: '床头双控调光场景面板', qty: 2 },
      { subsystem: 'curtain', label: '主卧超静音电动开合帘', qty: 2 },
      { subsystem: 'hvac', label: '主卧独立新风与空调面板', qty: 1 },
      { subsystem: 'wifi', label: '墙壁面板式无线扩展节点', qty: 1 },
      { subsystem: 'sensor', label: '起夜感应与温湿度传感', qty: 2 },
    ],
  },
  {
    id: 'bath',
    name: '主卫',
    enName: 'BATHROOM',
    areaSqm: 6.7,
    rect: [0.2, -4.6, 2.8, -1.6],
    center: [1.5, -3.1],
    lightIntensity: 0.68,
    wet: true,
    sceneLabel: '干湿联动 / 自动换气',
    sceneSummary:
      '毫米波存在感应防久坐误关灯，湿度超标自动启动静音排风除雾，镜前灯自动匹配自然日光显色。',
    devices: [
      { subsystem: 'lighting', label: '防潮镜前洗脸灯与顶灯', qty: 3 },
      { subsystem: 'sensor', label: '防潮人体存在与湿度传感', qty: 1 },
    ],
  },
  {
    id: 'guest',
    name: '次卧书房',
    enName: 'STUDY / GUEST',
    areaSqm: 12.2,
    rect: [2.8, -4.6, 6.8, 0.0],
    center: [4.8, -2.3],
    lightIntensity: 0.8,
    sceneLabel: '专注办公 / 客房休憩',
    sceneSummary:
      '书桌区 4500K 专注学习光与客房暖黄休憩光双场景切换，面板式无线节点保障全屋角落满格覆盖。',
    devices: [
      { subsystem: 'lighting', label: '线性轨道射灯与书桌补光', qty: 4 },
      { subsystem: 'curtain', label: '电动卷帘静音电机', qty: 1 },
      { subsystem: 'wifi', label: '书房千兆面板无线节点', qty: 1 },
      { subsystem: 'switch', label: '双键场景智能开关', qty: 1 },
    ],
  },
] as const

export interface WallSegmentSpec {
  id: string
  /** [x1, z1, x2, z2]（米） */
  x1: number
  z1: number
  x2: number
  z2: number
  thickness: number
  height: number
  exterior?: boolean
  /** 仅窗户上方过梁或窗台下墙 */
  yBottom?: number
  yTop?: number
}

/**
 * 精准闭合的建筑墙段（含真实落地窗、普通窗与室内门洞留空），
 * 既驱动 2D 规范图纸绘制，也驱动 Stage 04 的真实 3D 墙体拔地生长。
 */
export const ARCHITECTURAL_WALLS: readonly WallSegmentSpec[] = [
  // 北外墙 (z = -4.6)，含厨房窗 [-5.6..-4.4]、餐厅窗 [-2.4..-0.8]、次卧窗 [3.8..5.8]
  {
    id: 'w-n1',
    x1: -6.8,
    z1: -4.6,
    x2: -5.6,
    z2: -4.6,
    thickness: 0.24,
    height: 2.75,
    exterior: true,
  },
  {
    id: 'w-n2',
    x1: -4.4,
    z1: -4.6,
    x2: -2.4,
    z2: -4.6,
    thickness: 0.24,
    height: 2.75,
    exterior: true,
  },
  {
    id: 'w-n3',
    x1: -0.8,
    z1: -4.6,
    x2: 3.8,
    z2: -4.6,
    thickness: 0.24,
    height: 2.75,
    exterior: true,
  },
  {
    id: 'w-n4',
    x1: 5.8,
    z1: -4.6,
    x2: 6.8,
    z2: -4.6,
    thickness: 0.24,
    height: 2.75,
    exterior: true,
  },
  // 北窗台下墙
  {
    id: 'w-ns1',
    x1: -5.6,
    z1: -4.6,
    x2: -4.4,
    z2: -4.6,
    thickness: 0.24,
    height: 0.9,
    exterior: true,
  },
  {
    id: 'w-ns2',
    x1: -2.4,
    z1: -4.6,
    x2: -0.8,
    z2: -4.6,
    thickness: 0.24,
    height: 0.85,
    exterior: true,
  },
  {
    id: 'w-ns3',
    x1: 3.8,
    z1: -4.6,
    x2: 5.8,
    z2: -4.6,
    thickness: 0.24,
    height: 0.85,
    exterior: true,
  },

  // 南外墙 (z = +4.6)，含客厅全景落地窗 [-5.6..-2.0] 与主卧大落地窗 [0.8..5.4]
  {
    id: 'w-s1',
    x1: -6.8,
    z1: 4.6,
    x2: -5.6,
    z2: 4.6,
    thickness: 0.24,
    height: 2.75,
    exterior: true,
  },
  {
    id: 'w-s2',
    x1: -2.0,
    z1: 4.6,
    x2: 0.8,
    z2: 4.6,
    thickness: 0.24,
    height: 2.75,
    exterior: true,
  },
  { id: 'w-s3', x1: 5.4, z1: 4.6, x2: 6.8, z2: 4.6, thickness: 0.24, height: 2.75, exterior: true },
  {
    id: 'w-ss1',
    x1: -5.6,
    z1: 4.6,
    x2: -2.0,
    z2: 4.6,
    thickness: 0.24,
    height: 0.35,
    exterior: true,
  },
  { id: 'w-ss2', x1: 0.8, z1: 4.6, x2: 5.4, z2: 4.6, thickness: 0.24, height: 0.4, exterior: true },

  // 西外墙 (x = -6.8)，含玄关入户门 [-1.2..-0.2]
  {
    id: 'w-w1',
    x1: -6.8,
    z1: -4.6,
    x2: -6.8,
    z2: -1.2,
    thickness: 0.24,
    height: 2.75,
    exterior: true,
  },
  {
    id: 'w-w2',
    x1: -6.8,
    z1: -0.2,
    x2: -6.8,
    z2: 4.6,
    thickness: 0.24,
    height: 2.75,
    exterior: true,
  },

  // 东外墙 (x = +6.8)，含次卧东侧窗 [-3.2..-1.6]
  {
    id: 'w-e1',
    x1: 6.8,
    z1: -4.6,
    x2: 6.8,
    z2: -3.2,
    thickness: 0.24,
    height: 2.75,
    exterior: true,
  },
  {
    id: 'w-e2',
    x1: 6.8,
    z1: -1.6,
    x2: 6.8,
    z2: 4.6,
    thickness: 0.24,
    height: 2.75,
    exterior: true,
  },
  {
    id: 'w-es1',
    x1: 6.8,
    z1: -3.2,
    x2: 6.8,
    z2: -1.6,
    thickness: 0.24,
    height: 0.85,
    exterior: true,
  },

  // 内部隔墙
  // 厨房/玄关横隔墙 (z = -1.6, x = -6.8..-4.2，留 0.8m 通道)
  { id: 'w-i1', x1: -6.8, z1: -1.6, x2: -4.3, z2: -1.6, thickness: 0.14, height: 2.68 },
  // 厨房/餐厅竖隔墙 (x = -3.4, z = -4.6..-2.5，留开放岛台口)
  { id: 'w-i2', x1: -3.4, z1: -4.6, x2: -3.4, z2: -2.6, thickness: 0.14, height: 2.68 },
  // 客厅/主卧电视背景承重隔墙 (x = -1.0, z = 0.0..4.6，留北端过道)
  { id: 'w-i3', x1: -1.0, z1: 0.6, x2: -1.0, z2: 4.6, thickness: 0.18, height: 2.68 },
  // 餐厅/主卫竖隔墙 (x = 0.2, z = -4.6..-1.6)
  { id: 'w-i4', x1: 0.2, z1: -4.6, x2: 0.2, z2: -1.6, thickness: 0.14, height: 2.68 },
  // 主卫/次卧竖隔墙 (x = 2.8, z = -4.6..-1.6)
  { id: 'w-i5', x1: 2.8, z1: -4.6, x2: 2.8, z2: -1.6, thickness: 0.14, height: 2.68 },
  // 主卫南墙 (z = -1.6, x = 0.2..1.7 留门洞 1.7..2.6)
  { id: 'w-i6', x1: 0.2, z1: -1.6, x2: 1.7, z2: -1.6, thickness: 0.14, height: 2.68 },
  // 主卧/次卧中轴横隔墙 (z = 0.0, x = 1.6..6.8，留 0.0..1.6 卧室走廊入口)
  { id: 'w-i7', x1: 1.6, z1: 0.0, x2: 6.8, z2: 0.0, thickness: 0.16, height: 2.68 },
  // 次卧西墙延伸段 (x = 2.8, z = -1.6..-0.9 留次卧门洞 -0.9..0.0)
  { id: 'w-i8', x1: 2.8, z1: -1.6, x2: 2.8, z2: -0.9, thickness: 0.14, height: 2.68 },
] as const

export interface GlazingSpec {
  id: string
  x1: number
  z1: number
  x2: number
  z2: number
  yBottom: number
  yTop: number
}

export const ARCHITECTURAL_WINDOWS: readonly GlazingSpec[] = [
  { id: 'g-s1', x1: -5.6, z1: 4.6, x2: -2.0, z2: 4.6, yBottom: 0.35, yTop: 2.68 },
  { id: 'g-s2', x1: 0.8, z1: 4.6, x2: 5.4, z2: 4.6, yBottom: 0.4, yTop: 2.68 },
  { id: 'g-n1', x1: -5.6, z1: -4.6, x2: -4.4, z2: -4.6, yBottom: 0.9, yTop: 2.55 },
  { id: 'g-n2', x1: -2.4, z1: -4.6, x2: -0.8, z2: -4.6, yBottom: 0.85, yTop: 2.55 },
  { id: 'g-n3', x1: 3.8, z1: -4.6, x2: 5.8, z2: -4.6, yBottom: 0.85, yTop: 2.55 },
  { id: 'g-e1', x1: 6.8, z1: -3.2, x2: 6.8, z2: -1.6, yBottom: 0.85, yTop: 2.55 },
] as const

export interface FurnitureBlockSpec {
  id: string
  roomId: string
  kind: 'sofa' | 'table' | 'bed' | 'cabinet' | 'counter' | 'tub' | 'chair' | 'rug' | 'tv'
  x: number
  z: number
  w: number
  d: number
  h: number
  yBase?: number
  accent?: 'wood' | 'fabric' | 'stone' | 'dark' | 'ceramic'
}

export const ARCHITECTURAL_FURNITURE: readonly FurnitureBlockSpec[] = [
  // 客厅：地毯、主沙发、贵妃榻、茶几、电视柜与大屏
  {
    id: 'f-rug',
    roomId: 'living',
    kind: 'rug',
    x: -4.1,
    z: 2.55,
    w: 3.4,
    d: 2.3,
    h: 0.03,
    accent: 'fabric',
  },
  {
    id: 'f-sofa-base',
    roomId: 'living',
    kind: 'sofa',
    x: -4.2,
    z: 1.65,
    w: 2.8,
    d: 0.92,
    h: 0.42,
    accent: 'fabric',
  },
  {
    id: 'f-sofa-back',
    roomId: 'living',
    kind: 'sofa',
    x: -4.2,
    z: 1.28,
    w: 2.8,
    d: 0.22,
    h: 0.78,
    accent: 'fabric',
  },
  {
    id: 'f-sofa-armL',
    roomId: 'living',
    kind: 'sofa',
    x: -5.52,
    z: 1.68,
    w: 0.18,
    d: 0.92,
    h: 0.62,
    accent: 'fabric',
  },
  {
    id: 'f-sofa-armR',
    roomId: 'living',
    kind: 'sofa',
    x: -2.88,
    z: 1.68,
    w: 0.18,
    d: 0.92,
    h: 0.62,
    accent: 'fabric',
  },
  {
    id: 'f-coffee',
    roomId: 'living',
    kind: 'table',
    x: -4.1,
    z: 2.68,
    w: 1.35,
    d: 0.72,
    h: 0.36,
    accent: 'stone',
  },
  {
    id: 'f-tv-console',
    roomId: 'living',
    kind: 'cabinet',
    x: -1.42,
    z: 2.55,
    w: 0.48,
    d: 2.6,
    h: 0.46,
    accent: 'wood',
  },
  {
    id: 'f-tv-screen',
    roomId: 'living',
    kind: 'tv',
    x: -1.16,
    z: 2.55,
    w: 0.06,
    d: 1.75,
    h: 1.0,
    yBase: 0.95,
    accent: 'dark',
  },

  // 餐厅：长餐桌、餐椅与餐边柜
  {
    id: 'f-dining',
    roomId: 'dining',
    kind: 'table',
    x: -1.65,
    z: -2.3,
    w: 1.85,
    d: 0.95,
    h: 0.75,
    accent: 'wood',
  },
  {
    id: 'f-dchair-1',
    roomId: 'dining',
    kind: 'chair',
    x: -2.15,
    z: -1.6,
    w: 0.44,
    d: 0.44,
    h: 0.46,
    accent: 'fabric',
  },
  {
    id: 'f-dchair-2',
    roomId: 'dining',
    kind: 'chair',
    x: -1.15,
    z: -1.6,
    w: 0.44,
    d: 0.44,
    h: 0.46,
    accent: 'fabric',
  },
  {
    id: 'f-dchair-3',
    roomId: 'dining',
    kind: 'chair',
    x: -2.15,
    z: -3.0,
    w: 0.44,
    d: 0.44,
    h: 0.46,
    accent: 'fabric',
  },
  {
    id: 'f-dchair-4',
    roomId: 'dining',
    kind: 'chair',
    x: -1.15,
    z: -3.0,
    w: 0.44,
    d: 0.44,
    h: 0.46,
    accent: 'fabric',
  },
  {
    id: 'f-sideboard',
    roomId: 'dining',
    kind: 'cabinet',
    x: -0.22,
    z: -2.9,
    w: 0.42,
    d: 1.8,
    h: 0.85,
    accent: 'wood',
  },

  // 厨房：L 型橱柜与岛台、嵌入式冰箱
  {
    id: 'f-kit-n',
    roomId: 'kitchen',
    kind: 'counter',
    x: -5.1,
    z: -4.18,
    w: 2.9,
    d: 0.62,
    h: 0.86,
    accent: 'stone',
  },
  {
    id: 'f-kit-w',
    roomId: 'kitchen',
    kind: 'counter',
    x: -6.36,
    z: -3.05,
    w: 0.62,
    d: 1.65,
    h: 0.86,
    accent: 'stone',
  },
  {
    id: 'f-fridge',
    roomId: 'kitchen',
    kind: 'cabinet',
    x: -3.88,
    z: -4.1,
    w: 0.76,
    d: 0.7,
    h: 2.05,
    accent: 'dark',
  },

  // 玄关：通顶玄关柜与换鞋凳
  {
    id: 'f-entry-cab',
    roomId: 'entry',
    kind: 'cabinet',
    x: -5.3,
    z: -1.32,
    w: 1.75,
    d: 0.38,
    h: 2.3,
    accent: 'wood',
  },
  {
    id: 'f-entry-bench',
    roomId: 'entry',
    kind: 'chair',
    x: -4.1,
    z: -1.28,
    w: 0.7,
    d: 0.38,
    h: 0.45,
    accent: 'fabric',
  },

  // 主卧：双人床、床头背板、双床头柜、L型衣柜、梳妆台
  {
    id: 'f-mbed',
    roomId: 'master',
    kind: 'bed',
    x: 3.1,
    z: 1.75,
    w: 2.0,
    d: 2.15,
    h: 0.52,
    accent: 'fabric',
  },
  {
    id: 'f-mhead',
    roomId: 'master',
    kind: 'bed',
    x: 3.1,
    z: 0.68,
    w: 2.25,
    d: 0.18,
    h: 1.12,
    accent: 'wood',
  },
  {
    id: 'f-mns-l',
    roomId: 'master',
    kind: 'cabinet',
    x: 1.72,
    z: 0.88,
    w: 0.52,
    d: 0.44,
    h: 0.52,
    accent: 'wood',
  },
  {
    id: 'f-mns-r',
    roomId: 'master',
    kind: 'cabinet',
    x: 4.48,
    z: 0.88,
    w: 0.52,
    d: 0.44,
    h: 0.52,
    accent: 'wood',
  },
  {
    id: 'f-mwardrobe',
    roomId: 'master',
    kind: 'cabinet',
    x: -0.58,
    z: 2.45,
    w: 0.6,
    d: 2.9,
    h: 2.45,
    accent: 'wood',
  },
  {
    id: 'f-mdesk',
    roomId: 'master',
    kind: 'table',
    x: 6.18,
    z: 2.2,
    w: 0.62,
    d: 1.55,
    h: 0.76,
    accent: 'stone',
  },

  // 主卫：独立浴缸与双台盆浴室柜
  {
    id: 'f-tub',
    roomId: 'bath',
    kind: 'tub',
    x: 1.5,
    z: -4.05,
    w: 1.65,
    d: 0.76,
    h: 0.56,
    accent: 'ceramic',
  },
  {
    id: 'f-vanity',
    roomId: 'bath',
    kind: 'counter',
    x: 0.68,
    z: -2.55,
    w: 0.55,
    d: 1.25,
    h: 0.82,
    accent: 'stone',
  },

  // 次卧书房：书桌、单/双人床、衣柜
  {
    id: 'f-gbed',
    roomId: 'guest',
    kind: 'bed',
    x: 4.85,
    z: -3.2,
    w: 1.55,
    d: 2.05,
    h: 0.48,
    accent: 'fabric',
  },
  {
    id: 'f-ghead',
    roomId: 'guest',
    kind: 'bed',
    x: 4.85,
    z: -4.22,
    w: 1.7,
    d: 0.16,
    h: 1.0,
    accent: 'wood',
  },
  {
    id: 'f-gdesk',
    roomId: 'guest',
    kind: 'table',
    x: 6.18,
    z: -1.2,
    w: 0.62,
    d: 1.5,
    h: 0.75,
    accent: 'wood',
  },
  {
    id: 'f-gwardrobe',
    roomId: 'guest',
    kind: 'cabinet',
    x: 3.22,
    z: -3.1,
    w: 0.56,
    d: 1.75,
    h: 2.38,
    accent: 'wood',
  },
] as const

export interface SmartPointSpec {
  id: string
  roomId: string
  subsystem: SubsystemId
  label: string
  x: number
  y: number
  z: number
  /** 点位所属延迟序（0..1），用于 Stage 03 逐房间落位动效 */
  order: number
}

/** 覆盖 8 大子系统的 24 颗全屋智能点位 */
export const SMART_POINTS: readonly SmartPointSpec[] = [
  // 边缘中枢（位于餐厅弱电核心位，所有脉冲连线汇流于此）
  {
    id: 'p-gw',
    roomId: 'dining',
    subsystem: 'gateway',
    label: '边缘中枢网关',
    x: -0.4,
    y: 1.1,
    z: -2.9,
    order: 0.02,
  },

  // 客厅（6 颗）
  {
    id: 'p-liv-l1',
    roomId: 'living',
    subsystem: 'lighting',
    label: '客厅防眩筒射灯组',
    x: -4.4,
    y: 2.65,
    z: 2.3,
    order: 0.08,
  },
  {
    id: 'p-liv-l2',
    roomId: 'living',
    subsystem: 'lighting',
    label: '客厅线性洗墙灯槽',
    x: -2.4,
    y: 2.65,
    z: 2.5,
    order: 0.12,
  },
  {
    id: 'p-liv-sw',
    roomId: 'living',
    subsystem: 'switch',
    label: '四键场景智能开关',
    x: -1.18,
    y: 1.3,
    z: 0.85,
    order: 0.16,
  },
  {
    id: 'p-liv-cur',
    roomId: 'living',
    subsystem: 'curtain',
    label: '客厅双轨电动窗帘',
    x: -3.8,
    y: 2.55,
    z: 4.35,
    order: 0.22,
  },
  {
    id: 'p-liv-sen',
    roomId: 'living',
    subsystem: 'sensor',
    label: '毫米波人体存在传感',
    x: -3.6,
    y: 2.6,
    z: 1.3,
    order: 0.28,
  },
  {
    id: 'p-liv-wifi',
    roomId: 'living',
    subsystem: 'wifi',
    label: '客厅吸顶高速无线节点',
    x: -3.9,
    y: 2.68,
    z: 3.15,
    order: 0.34,
  },
  {
    id: 'p-liv-hvac',
    roomId: 'living',
    subsystem: 'hvac',
    label: '中央空调温控面板',
    x: -1.18,
    y: 1.35,
    z: 1.35,
    order: 0.38,
  },

  // 玄关（3 颗）
  {
    id: 'p-ent-lock',
    roomId: 'entry',
    subsystem: 'lock',
    label: '3D 人脸识别门锁',
    x: -6.62,
    y: 1.12,
    z: -0.7,
    order: 0.42,
  },
  {
    id: 'p-ent-sw',
    roomId: 'entry',
    subsystem: 'switch',
    label: '一键离家场景开关',
    x: -6.35,
    y: 1.3,
    z: -1.42,
    order: 0.46,
  },
  {
    id: 'p-ent-sen',
    roomId: 'entry',
    subsystem: 'sensor',
    label: '入户移动感应模块',
    x: -5.1,
    y: 2.58,
    z: -0.75,
    order: 0.5,
  },

  // 餐厅与厨房（4 颗）
  {
    id: 'p-din-l',
    roomId: 'dining',
    subsystem: 'lighting',
    label: '高显指餐厅吊灯',
    x: -1.65,
    y: 2.45,
    z: -2.3,
    order: 0.54,
  },
  {
    id: 'p-din-sw',
    roomId: 'dining',
    subsystem: 'switch',
    label: '餐厅三键智能开关',
    x: -0.02,
    y: 1.3,
    z: -1.8,
    order: 0.58,
  },
  {
    id: 'p-kit-l',
    roomId: 'kitchen',
    subsystem: 'lighting',
    label: '厨房平板与手扫灯带',
    x: -5.1,
    y: 2.55,
    z: -3.15,
    order: 0.62,
  },
  {
    id: 'p-kit-sen',
    roomId: 'kitchen',
    subsystem: 'sensor',
    label: '厨房水浸与烟感监测',
    x: -5.6,
    y: 0.35,
    z: -3.9,
    order: 0.66,
  },

  // 主卧（5 颗）
  {
    id: 'p-mas-l',
    roomId: 'master',
    subsystem: 'lighting',
    label: '主卧无主灯洗墙槽',
    x: 3.1,
    y: 2.65,
    z: 2.2,
    order: 0.7,
  },
  {
    id: 'p-mas-sw',
    roomId: 'master',
    subsystem: 'switch',
    label: '床头双控旋钮面板',
    x: 1.72,
    y: 0.85,
    z: 0.65,
    order: 0.74,
  },
  {
    id: 'p-mas-cur',
    roomId: 'master',
    subsystem: 'curtain',
    label: '主卧静音开合帘',
    x: 3.1,
    y: 2.55,
    z: 4.35,
    order: 0.78,
  },
  {
    id: 'p-mas-hvac',
    roomId: 'master',
    subsystem: 'hvac',
    label: '主卧独立暖通面板',
    x: -0.82,
    y: 1.35,
    z: 0.9,
    order: 0.82,
  },
  {
    id: 'p-mas-wifi',
    roomId: 'master',
    subsystem: 'wifi',
    label: '主卧面板无线节点',
    x: 6.52,
    y: 0.9,
    z: 2.2,
    order: 0.86,
  },

  // 主卫与次卧（4 颗）
  {
    id: 'p-bath-sen',
    roomId: 'bath',
    subsystem: 'sensor',
    label: '卫浴存在与湿度传感',
    x: 1.5,
    y: 2.58,
    z: -3.0,
    order: 0.9,
  },
  {
    id: 'p-gue-l',
    roomId: 'guest',
    subsystem: 'lighting',
    label: '书房线性轨道射灯',
    x: 4.85,
    y: 2.62,
    z: -2.25,
    order: 0.93,
  },
  {
    id: 'p-gue-cur',
    roomId: 'guest',
    subsystem: 'curtain',
    label: '书房电动卷帘电机',
    x: 4.8,
    y: 2.5,
    z: -4.38,
    order: 0.96,
  },
  {
    id: 'p-gue-wifi',
    roomId: 'guest',
    subsystem: 'wifi',
    label: '次卧面板无线节点',
    x: 6.52,
    y: 0.9,
    z: -1.15,
    order: 0.99,
  },
] as const

export interface RoomHotspotSpec {
  roomId: string
  code: string
  label: string
  worldPos: readonly [number, number, number]
}

export const ROOM_HOTSPOTS: readonly RoomHotspotSpec[] = [
  { roomId: 'living', code: 'A1', label: '客厅 · 6 项智控', worldPos: [-3.9, 1.55, 2.3] },
  { roomId: 'dining', code: 'A2', label: '餐厅 · 边缘中枢', worldPos: [-1.6, 1.45, -2.3] },
  { roomId: 'kitchen', code: 'A3', label: '厨房 · 安全守护', worldPos: [-5.1, 1.45, -3.1] },
  { roomId: 'entry', code: 'A4', label: '玄关 · 归家联动', worldPos: [-5.1, 1.45, -0.8] },
  { roomId: 'master', code: 'B1', label: '主卧 · 助眠场景', worldPos: [3.1, 1.55, 2.1] },
] as const

export interface StageQuoteLineItem {
  id: string
  subsystem: SubsystemId
  systemName: string
  productName: string
  spec: string
  qty: number
  unit: string
  /** 仅在「业主参考价」视图展示的示例参考单价（元）；集成商留白模式全量展示「待定价」 */
  referenceUnitPrice: number
}

export const STAGE_QUOTE_ITEMS: readonly StageQuoteLineItem[] = [
  {
    id: 'q-1',
    subsystem: 'lighting',
    systemName: '智能灯控',
    productName: '防眩深杯可调色温射灯',
    spec: '2700K–6000K · 显指 Ra97',
    qty: 16,
    unit: '盏',
    referenceUnitPrice: 268,
  },
  {
    id: 'q-2',
    subsystem: 'lighting',
    systemName: '智能灯控',
    productName: '建筑暗藏线性洗墙灯带套装',
    spec: '无频闪恒压驱动 · 含铝槽',
    qty: 5,
    unit: '组',
    referenceUnitPrice: 680,
  },
  {
    id: 'q-3',
    subsystem: 'switch',
    systemName: '智能开关',
    productName: '零火四键拉丝金属场景开关',
    spec: '纯平微动 · 支持无线转情景',
    qty: 6,
    unit: '只',
    referenceUnitPrice: 329,
  },
  {
    id: 'q-4',
    subsystem: 'switch',
    systemName: '智能开关',
    productName: '床头双控无极旋钮调光面板',
    spec: '阻尼旋钮 · 一键助眠/起夜',
    qty: 2,
    unit: '只',
    referenceUnitPrice: 449,
  },
  {
    id: 'q-5',
    subsystem: 'curtain',
    systemName: '电动窗帘',
    productName: '超静音双轨开合窗帘电机套装',
    spec: '≤26dB 静音 · 含定制轨道',
    qty: 4,
    unit: '套',
    referenceUnitPrice: 1280,
  },
  {
    id: 'q-6',
    subsystem: 'sensor',
    systemName: '环境传感',
    productName: '吸顶毫米波人体存在传感器',
    spec: '静止微动识别 · 内置光照度',
    qty: 4,
    unit: '只',
    referenceUnitPrice: 299,
  },
  {
    id: 'q-7',
    subsystem: 'sensor',
    systemName: '环境传感',
    productName: '厨房水浸与烟雾安全探测套装',
    spec: '声光本地告警 · 异常推送',
    qty: 2,
    unit: '套',
    referenceUnitPrice: 219,
  },
  {
    id: 'q-8',
    subsystem: 'hvac',
    systemName: '暖通空调',
    productName: '中央空调多联机与地暖温控模块',
    spec: '分区独立控温 · 离家节能',
    qty: 3,
    unit: '套',
    referenceUnitPrice: 890,
  },
  {
    id: 'q-9',
    subsystem: 'wifi',
    systemName: '全屋网络',
    productName: '全屋高速无线漫游节点套装',
    spec: '含弱电箱主控与多房间节点',
    qty: 4,
    unit: '台',
    referenceUnitPrice: 780,
  },
  {
    id: 'q-10',
    subsystem: 'lock',
    systemName: '智能门锁',
    productName: '3D 结构光人脸识别全自动门锁',
    spec: '金融级安全 · 联动归家离家',
    qty: 1,
    unit: '把',
    referenceUnitPrice: 2499,
  },
  {
    id: 'q-11',
    subsystem: 'gateway',
    systemName: '中枢网关',
    productName: '全屋本地化边缘多协议中枢网关',
    spec: '有线供电 · 断网本地照常执行',
    qty: 1,
    unit: '台',
    referenceUnitPrice: 999,
  },
] as const

export function computeReferenceQuoteTotal(
  items: readonly StageQuoteLineItem[] = STAGE_QUOTE_ITEMS,
): number {
  return items.reduce((sum, item) => sum + item.qty * item.referenceUnitPrice, 0)
}

export function formatCny(amount: number): string {
  return `¥${amount.toLocaleString('zh-CN')}`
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

/** 区间线性归一化并夹紧至 [0, 1] */
export function rangeProgress(value: number, start: number, end: number): number {
  if (end <= start) return value >= end ? 1 : 0
  return Math.max(0, Math.min(1, (value - start) / (end - start)))
}

/** 三次平滑步进 */
export function smoothstep01(t: number): number {
  const c = Math.max(0, Math.min(1, t))
  return c * c * (3 - 2 * c)
}

/** 将轴对齐建筑线段 (x1,z1)→(x2,z2) 转为中心点与长宽厚盒子参数 */
export function segmentToBox(seg: {
  x1: number
  z1: number
  x2: number
  z2: number
  thickness: number
}): { cx: number; cz: number; w: number; d: number } {
  const dx = Math.abs(seg.x2 - seg.x1)
  const dz = Math.abs(seg.z2 - seg.z1)
  const cx = (seg.x1 + seg.x2) / 2
  const cz = (seg.z1 + seg.z2) / 2
  if (dx >= dz) {
    return { cx, cz, w: dx + seg.thickness * 0.5, d: seg.thickness }
  }
  return { cx, cz, w: seg.thickness, d: dz + seg.thickness * 0.5 }
}
