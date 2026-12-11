import type {
  Twin3dCinemaCameraPreset,
  Twin3dDeviceCommand,
  Twin3dHeroStage,
  Twin3dStudioTheme,
  Twin3dTelemetryOverride,
  Twin3dWeatherType,
} from '@/lib/twin3d-payload'

/**
 * 官网首页 `/` 与 `/demo` 共享的真实示范户型规格 —— 严格对齐 twin-3d 内置
 * `REFERENCE_RESIDENCE_PLAN`（`reference_residence_110`，10.7m × 10.6m 改善三居，10 间功能区）。
 *
 * 严禁出现内部测试型号、裸设备英文枚举或任何第三方电商外链。
 */

import {
  DEFAULT_QUOTE_ECOSYSTEM_ID,
  getQuoteEcosystemPlan,
  type StageQuoteLineItem,
} from './proposal-catalog'
export {
  AUTOMATION_SCRIPTS,
  DEFAULT_QUOTE_ECOSYSTEM_ID,
  DELIVERY_PACKAGE_ITEMS,
  LINKABLE_HOME_APPLIANCES,
  PAYMENT_MILESTONES,
  QUOTE_ECOSYSTEM_MAP,
  QUOTE_ECOSYSTEM_PLANS,
  ROUGH_IN_STANDARDS,
  SCENE_ENTITY_BINDINGS_BY_LINE_SUFFIX,
  computeEcosystemGrandTotal,
  computeEcosystemHardwareTotal,
  computeEcosystemPricePerSqm,
  computeEcosystemServiceTotal,
  getQuoteEcosystemPlan,
  getSceneEntityBindingsForQuoteLine,
  groupEcosystemItemsByRoom,
  groupEcosystemItemsBySystem,
  type AutomationScriptSpec,
  type AutomationScriptStep,
  type DeliveryPackageItem,
  type EngineeringServiceItem,
  type LinkableHomeAppliance,
  type PaymentMilestoneSpec,
  type ProposalDrawerTabId,
  type QuoteEcosystemId,
  type QuoteEcosystemPlan,
  type QuoteGroupView,
  type RoomAllocation,
  type RoomQuoteGroup,
  type RoomQuoteLineEntry,
  type RoughInStandardSpec,
  type SceneBindingKind,
  type SceneEntityBinding,
  type StageQuoteLineItem,
  type SystemQuoteGroup,
} from './proposal-catalog'

export interface HomeCinemaCameraPreset {
  id: Twin3dCinemaCameraPreset
  label: string
  toastMessage: string
}

export const HOME_CINEMA_CAMERA_PRESETS: readonly HomeCinemaCameraPreset[] = [
  {
    id: 'overview',
    label: '全景沙盘',
    toastMessage: '已切换至「全景沙盘」黄金 45° 建筑视角',
  },
  {
    id: 'living_golden',
    label: '客厅黄金角',
    toastMessage: '已飞镜至「客厅黄金角」弧形沙发与影音纵深视角',
  },
  {
    id: 'master_mood',
    label: '主卧氛围',
    toastMessage: '已飞镜至「主卧氛围」套房与无主灯暖光特写',
  },
  {
    id: 'kitchen_bath',
    label: '厨卫特写',
    toastMessage: '已飞镜至「厨卫特写」精模家电与洁具细节视角',
  },
] as const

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
    range: [0, 0.07],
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
    range: [0.07, 0.14],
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
    range: [0.14, 0.22],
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
    range: [0.22, 0.44],
  },
  {
    index: 4,
    code: '04',
    shortLabel: '3D 升维',
    eyebrow: 'STEP 04 · 实时 2D → 3D 空间生长',
    title: '从纸面拔地而起，提前走进未来之家',
    description:
      '由繁梦空间实时 3D 引擎连续升维，还原弧形沙发客厅、岛台餐厨、主卧套房与抬高地台多功能房。支持白天自然光、夜间 3000K 暖光与水地暖透视一键切换，并可直接在画面上拖拽 360° 旋转。',
    drawingNo: 'FMKJ-A104',
    scaleLabel: 'PERSP.',
    range: [0.44, 0.68],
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
    range: [0.68, 0.84],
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
    range: [0.84, 1.0],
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
      { subsystem: 'switch', label: '客厅智能四开情景开关（零火版）', qty: 1 },
      { subsystem: 'wifi', label: '客厅旗舰 AC 主路由 / 网关', qty: 1 },
      { subsystem: 'curtain', label: '2.7m 落地窗双轨静音窗帘电机', qty: 2 },
      { subsystem: 'sensor', label: '吸顶毫米波人体存在传感器', qty: 1 },
      { subsystem: 'hvac', label: '中央空调多联机 VRF 网关', qty: 1 },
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
      '岛台餐桌一体化中心位部署 10 寸全屋智能中控屏与吸顶 Wi-Fi AP 主节点，无主灯磁吸轨道与暗藏灯槽勾勒柔和餐桌光池，边缘本地中枢汇聚全屋设备。',
    devices: [
      { subsystem: 'lighting', label: '岛台磁吸轨道与高显指防眩射灯组', qty: 2 },
      { subsystem: 'switch', label: '10 寸全屋旗舰智能中控屏 + 智能三开开关', qty: 2 },
      { subsystem: 'wifi', label: '客餐厅中央吸顶 Wi-Fi AP 主节点', qty: 1 },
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
      '含东向观景飘窗与 L 型步入衣帽间，入口配 4 寸智能智慧屏与智能三开，床头智能单开随手控光，飘窗电动开合帘按日出曲线唤醒。',
    devices: [
      { subsystem: 'lighting', label: '无主灯洗墙槽与床头阅读射灯', qty: 6 },
      { subsystem: 'switch', label: '4 寸智能智慧屏 + 智能三开/单开开关', qty: 3 },
      { subsystem: 'curtain', label: '主卧飘窗双轨静音电动窗帘', qty: 2 },
      { subsystem: 'heating', label: '主卧分室水地暖智能温控器', qty: 1 },
      { subsystem: 'wifi', label: '主卧 86 面板全屋 Wi-Fi AP', qty: 1 },
    ],
  },
  {
    id: 'multifunction_room',
    name: '多功能房',
    enName: 'PLATFORM STUDY',
    areaSqm: 11.5,
    sceneLabel: '专注办公 / 亲子茶室',
    sceneSummary:
      '抬高 150mm 定制地台空间，入口配备 4 寸智能智慧屏与智能三开开关；支持 4500K 专注学习光与 3000K 休闲茶室光一键切换。',
    devices: [
      { subsystem: 'lighting', label: '书桌防眩线型灯槽与地台氛围灯带', qty: 4 },
      { subsystem: 'switch', label: '4 寸智能智慧屏 + 智能三开开关', qty: 2 },
      { subsystem: 'curtain', label: '东窗静音电动卷帘电机', qty: 1 },
      { subsystem: 'heating', label: '地台区水地暖温控模块', qty: 1 },
      { subsystem: 'wifi', label: '多功能房 86 面板全屋 Wi-Fi AP', qty: 1 },
    ],
  },
  {
    id: 'bedroom_2',
    name: '次卧',
    enName: 'BEDROOM 02',
    areaSqm: 10.4,
    sceneLabel: '学习 / 休憩 / 节能',
    sceneSummary:
      '配双侧通顶衣柜与西窗学习书桌，门口智能双开 + 床头智能单开联动无主灯防眩照明，独立 Wi-Fi AP 面板实现卧室内满格信号。',
    devices: [
      { subsystem: 'lighting', label: '无主灯护眼深防眩射灯与衣柜感应灯带', qty: 3 },
      { subsystem: 'switch', label: '次卧门口智能双开 + 床头智能单开开关', qty: 2 },
      { subsystem: 'wifi', label: '次卧 86 面板全屋 Wi-Fi AP', qty: 1 },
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
      'U 型操作台配置智能双开开关、吊柜手扫无影灯带与厨房吸顶 Wi-Fi AP，覆盖烹饪与西翼走廊，兼顾水浸烟雾本地声光告警。',
    devices: [
      { subsystem: 'lighting', label: '防油污平板灯与台面手扫灯带', qty: 3 },
      { subsystem: 'switch', label: '厨房智能双开开关（零火版）', qty: 1 },
      { subsystem: 'wifi', label: '厨房与西翼过道吸顶 Wi-Fi AP', qty: 1 },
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
      '推开 3D 人脸智能门锁即联动点亮时光一隅与玄关柔光；门口智能四开情景开关一键离家布防，配合玄关 86 面板 AP 消除盲区。',
    devices: [
      { subsystem: 'lock', label: '3D 结构光人脸识别全自动门锁', qty: 1 },
      { subsystem: 'switch', label: '入户玄关智能四开情景开关', qty: 1 },
      { subsystem: 'wifi', label: '玄关走廊 86 面板 Wi-Fi AP', qty: 1 },
      { subsystem: 'sensor', label: '玄关人体存在感应模块', qty: 1 },
    ],
  },
  {
    id: 'master_bath',
    name: '主卫',
    enName: 'MASTER BATH',
    areaSqm: 3.7,
    sceneLabel: '人来亮灯 / 自动除雾换气',
    sceneSummary:
      '门口配智能单开开关，防潮毫米波存在传感防久坐误关灯，湿度超标自动开启静音排风换气。',
    devices: [
      { subsystem: 'lighting', label: '防潮镜前灯与深防眩防水射灯', qty: 3 },
      { subsystem: 'switch', label: '主卫门口智能单开开关', qty: 1 },
      { subsystem: 'sensor', label: '卫浴防潮存在与温湿度传感器', qty: 1 },
    ],
  },
  {
    id: 'public_bath',
    name: '公卫',
    enName: 'PUBLIC BATH',
    areaSqm: 3.5,
    sceneLabel: '起夜柔光 / 干湿感应',
    sceneSummary: '门口配智能双开开关控制照明与排风，深夜入厕自动触发 20% 柔光防刺眼模式。',
    devices: [
      { subsystem: 'lighting', label: '防潮防水筒射灯与镜柜灯带', qty: 2 },
      { subsystem: 'switch', label: '公卫门口智能双开开关', qty: 1 },
      { subsystem: 'sensor', label: '卫浴防潮存在传感器', qty: 1 },
    ],
  },
  {
    id: 'homemaking_cloak',
    name: '家政 / 鞋帽间',
    enName: 'UTILITY & CLOAK',
    areaSqm: 6.2,
    sceneLabel: '入室即亮 / 洗衣漏水预警',
    sceneSummary: '家政间配置智能单开开关与水浸预警模块，鞋帽收纳区配置感应柔光照明。',
    devices: [
      { subsystem: 'lighting', label: '家政间平板灯与鞋柜层板感应灯', qty: 2 },
      { subsystem: 'switch', label: '家政间智能单开开关', qty: 1 },
      { subsystem: 'sensor', label: '洗衣区水浸监测与入室感应', qty: 2 },
    ],
  },
] as const

/** 默认主推生态（米家 · 易来 · 领普 实战版）单源硬件明细别名（保持向后兼容） */
export const REFERENCE_RESIDENCE_QUOTE_ITEMS: readonly StageQuoteLineItem[] = getQuoteEcosystemPlan(
  DEFAULT_QUOTE_ECOSYSTEM_ID,
).items

export function computeReferenceQuoteTotal(
  items: readonly StageQuoteLineItem[] = REFERENCE_RESIDENCE_QUOTE_ITEMS,
): number {
  return items.reduce((sum, item) => sum + item.qty * item.referenceUnitPrice, 0)
}

export function formatCny(amount: number): string {
  return `¥${Math.round(amount).toLocaleString('zh-CN')}`
}

/** 根据连续滚动进度 [0, 1] 映射当前所属阶段索引 (0..3) 与 6 层分步演进图层 */
export type HeroMorphStageId = 'normalize' | 'furniture' | 'walls' | 'devices'

export type HeroMorphLayerId =
  | 'plan_lines'
  | 'walls_extrude'
  | 'openings_frames'
  | 'furniture_waves'
  | 'ambient_lighting'
  | 'smart_devices'

export interface HeroMorphLayerMeta {
  index: 0 | 1 | 2 | 3 | 4 | 5
  id: HeroMorphLayerId
  stageId: HeroMorphStageId
  code: string
  shortLabel: string
  caption: string
  /** 该图层在宿主 0..1 滚动进度中的起止区间 */
  scrollRange: readonly [number, number]
  /** 映射到 twin-3d applyHeroProgress(engineP) 的物理演进区间 */
  engineRange: readonly [number, number]
}

/**
 * 官网首页 2D → 3D 6 层分步递进重映射表（#397 项 6 & 项 7）：
 * 严格遵循工单次序：规范线稿 → 墙体拉升 → 门窗洞口 → 家具逐类浮现 → 灯光点亮 → 设备点位；
 * - 压缩纯 2D 阶段至 14%（0.00→0.14），3D 全部生长与落成合计占 86%（后三层家具+灯光+设备占 56% ≥ 55%）；
 * - 最后一段（L6 设备点位）视觉速率 0.750 低于相邻前段 L5 速率 0.889（比值 0.844× ≤ 1.2×），舒缓收尾。
 */
export const HERO_MORPH_LAYERS: readonly HeroMorphLayerMeta[] = [
  {
    index: 0,
    id: 'plan_lines',
    stageId: 'normalize',
    code: 'L1',
    shortLabel: '规范线稿',
    caption: '原始平面快速净洗为暗夜标准建筑线稿与闭合空间轮廓。',
    scrollRange: [0.0, 0.14],
    engineRange: [0.0, 0.18],
  },
  {
    index: 1,
    id: 'walls_extrude',
    stageId: 'walls',
    code: 'L2',
    shortLabel: '墙体拉升',
    caption: '沙盘底板铺展，外围承重墙先行拔起、室内隔墙错峰合围，呈现通透玻璃质感。',
    scrollRange: [0.14, 0.3],
    engineRange: [0.18, 0.36],
  },
  {
    index: 2,
    id: 'openings_frames',
    stageId: 'walls',
    code: 'L3',
    shortLabel: '门窗洞口',
    caption: '落地窗、观景飘窗与室内门套框扇沿墙体洞口波浪镶入落位。',
    scrollRange: [0.3, 0.44],
    engineRange: [0.36, 0.5],
  },
  {
    index: 3,
    id: 'furniture_waves',
    stageId: 'furniture',
    code: 'L4',
    shortLabel: '家具浮现',
    caption: '定制柜体与卫浴洁具先行，弧形沙发、岛台餐桌、床组与书桌按品类错峰浮现。',
    scrollRange: [0.44, 0.66],
    engineRange: [0.5, 0.72],
  },
  {
    index: 4,
    id: 'ambient_lighting',
    stageId: 'devices',
    code: 'L5',
    shortLabel: '灯光点亮',
    caption: '2700K–3000K 全屋无主灯筒射灯、吊顶灯槽与踢脚线微光柔和点亮。',
    scrollRange: [0.66, 0.84],
    engineRange: [0.72, 0.88],
  },
  {
    index: 5,
    id: 'smart_devices',
    stageId: 'devices',
    code: 'L6',
    shortLabel: '设备点位',
    caption: '10"/4" 中控屏、零火开关、全屋 AP 与毫米波传感分批落位，解锁 360° 探索。',
    scrollRange: [0.84, 1.0],
    engineRange: [0.88, 1.0],
  },
] as const

/** 进入无主灯光点亮与智能设备落成区的滚动阈值（对应 engineP = 0.72） */
export const LIGHTING_ZONE_THRESHOLD = 0.66
/** 解锁 360° 自由探索与拖拽交互的滚动阈值（对应 engineP = 0.94） */
export const FREE_EXPLORE_THRESHOLD = 0.92

/** 将宿主滚动进度 scrollP ∈ [0, 1] 按 6 层分段重映射为 twin-3d 引擎演进进度 engineP ∈ [0, 1] */
export function mapScrollToEngineProgress(scrollProgress: number): number {
  const s = Math.max(0, Math.min(1, scrollProgress))
  for (const layer of HERO_MORPH_LAYERS) {
    const [s0, s1] = layer.scrollRange
    if (s <= s1 || layer.index === HERO_MORPH_LAYERS.length - 1) {
      const span = Math.max(1e-6, s1 - s0)
      const u = Math.max(0, Math.min(1, (s - s0) / span))
      const [e0, e1] = layer.engineRange
      return e0 + (e1 - e0) * u
    }
  }
  return 1
}

export function resolveHeroMorphLayer(scrollProgress: number): HeroMorphLayerMeta {
  const s = Math.max(0, Math.min(1, scrollProgress))
  for (let i = HERO_MORPH_LAYERS.length - 1; i >= 0; i--) {
    if (s >= HERO_MORPH_LAYERS[i].scrollRange[0]) {
      return HERO_MORPH_LAYERS[i]
    }
  }
  return HERO_MORPH_LAYERS[0]
}

export interface HeroMorphStageMeta {
  index: 0 | 1 | 2 | 3
  id: HeroMorphStageId
  code: string
  shortLabel: string
  caption: string
  /** 该阶段在 0..1 滚动进度中的区间 */
  range: readonly [number, number]
  /** 点击页码圆点直达时的代表性进度点 */
  anchorProgress: number
}

/**
 * 官网首页连续滚轮 4 大宏观幕（与 6 层 HERO_MORPH_LAYERS 精确对齐）：
 * 1. 0.00 → 0.14 (14%)：规范线稿（压缩 2D 占比）
 * 2. 0.14 → 0.44 (30%)：墙体门窗（L2 墙体拉升 + L3 门窗洞口镶入）
 * 3. 0.44 → 0.66 (22%)：家具浮现（L4 定制柜体 + 软装家具逐类错峰浮现）
 * 4. 0.66 → 1.00 (34%)：灯光设备（L5 无主灯光先行点亮 + L6 智能设备点位舒缓落成）
 */
export const HERO_MORPH_STAGES: readonly HeroMorphStageMeta[] = [
  {
    index: 0,
    id: 'normalize',
    code: '01',
    shortLabel: '规范线稿',
    caption: '剥离外围杂线与标尺，在暗夜顶视角下快速重建标准建筑平面线稿。',
    range: [0, 0.14],
    anchorProgress: 0.11,
  },
  {
    index: 1,
    id: 'walls',
    code: '02',
    shortLabel: '墙体门窗',
    caption: '外围承重墙与室内隔墙先行拉升，随后全屋门窗洞口框扇沿墙体波浪镶入。',
    range: [0.14, 0.44],
    anchorProgress: 0.4,
  },
  {
    index: 2,
    id: 'furniture',
    code: '03',
    shortLabel: '家具浮现',
    caption: '定制柜体与卫浴洁具先行，弧形沙发、岛台餐桌与床组按品类错峰浮现。',
    range: [0.44, 0.66],
    anchorProgress: 0.62,
  },
  {
    index: 3,
    id: 'devices',
    code: '04',
    shortLabel: '灯光设备',
    caption: '2700K–3000K 全屋无主灯先行点亮，随后中控、开关与传感器点位压轴落位。',
    range: [0.66, 1.0],
    anchorProgress: 1.0,
  },
] as const

export function resolveHeroMorphStage(progress: number): HeroMorphStageMeta {
  const p = Math.max(0, Math.min(1, progress))
  for (let i = HERO_MORPH_STAGES.length - 1; i >= 0; i--) {
    if (p >= HERO_MORPH_STAGES[i].range[0]) {
      return HERO_MORPH_STAGES[i]
    }
  }
  return HERO_MORPH_STAGES[0]
}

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

export type TimeOfDayId = 'day' | 'sunset' | 'night' | 'dawn'

export interface TimeOfDayPreset {
  id: TimeOfDayId
  label: string
  timeLabel: string
  theme: Twin3dStudioTheme
  solarHour: number
  darkChrome: boolean
  toastMessage: string
}

/**
 * 第一维度 · 时段（唯一决定 3D 天光主题与太阳时辰，绝不被模式或天气改写）
 */
export const TIME_OF_DAY_PRESETS: readonly TimeOfDayPreset[] = [
  {
    id: 'day',
    label: '日间',
    timeLabel: '11:12 晴朗天光',
    theme: 'sunny',
    solarHour: 11.2,
    darkChrome: false,
    toastMessage: '日间天光 · 11:12 自然采光，空间通透明净',
  },
  {
    id: 'sunset',
    label: '黄昏',
    timeLabel: '17:36 日落余晖',
    theme: 'sunset',
    solarHour: 17.6,
    darkChrome: true,
    toastMessage: '黄昏余晖 · 17:36 低角度暖金斜阳洒入室内',
  },
  {
    id: 'night',
    label: '夜间',
    timeLabel: '21:18 静谧夜幕',
    theme: 'night',
    solarHour: 21.3,
    darkChrome: true,
    toastMessage: '夜间光影 · 21:18 静谧夜幕，室内灯槽与设备光效层次拉满',
  },
] as const

export type HomeModeId = 'home' | 'cinema' | 'guest' | 'away'

export interface HomeModePreset {
  id: HomeModeId
  label: string
  deviceSummary: string
  toastMessage: string
  /** 离家模式下自动关闭水地暖以节能 */
  turnsOffFloorHeating?: boolean
  commands: readonly Twin3dDeviceCommand[]
}

/**
 * 第二维度 · 全屋模式（仅驱动设备联动特效，绝不改写上方选中的日间/黄昏/夜间）
 */
export const HOME_MODE_PRESETS: readonly HomeModePreset[] = [
  {
    id: 'home',
    label: '回家',
    deviceSummary: '回家 · 客餐厅迎宾暖白光 · 窗帘舒展 · 舒适空调 · 安防撤防',
    toastMessage: '回家模式已启动 · 迎宾暖白照明 · 窗帘舒展 · 舒适空调 · 安防撤防',
    commands: [
      { type: 'scene', sceneId: 'home' },
      { type: 'security.arm', armMode: 'disarmed' },
      { type: 'ac', id: 'ac_central_living_room', on: true, mode: 'cool', targetTemp: 24 },
      { type: 'ac', id: 'ac_mep_master_ac', on: false },
      { type: 'appliance', id: 'appliance_living_air_purifier', on: true, mode: 'auto' },
    ],
  },
  {
    id: 'cinema',
    label: '影院',
    deviceSummary: '影院 · 主灯压暗关闭 · 窗帘合拢 · 氛围灯带与电视观影光效',
    toastMessage: '影院模式已启动 · 主灯压暗 · 窗帘合拢 · 客厅电视光屏与氛围灯带点亮',
    commands: [
      { type: 'scene', sceneId: 'cinema' },
      { type: 'security.arm', armMode: 'disarmed' },
      { type: 'curtain', id: 'curtain_WIN_LIVING', openPercent: 0 },
      { type: 'curtain', id: 'curtain_WIN_MASTER', openPercent: 0 },
      { type: 'tv', id: 'tv_living_tv_wall', on: true },
    ],
  },
  {
    id: 'guest',
    label: '会客',
    deviceSummary: '会客 · 全屋照明通透明亮 · 窗帘大开 · 客厅新风空调待客',
    toastMessage: '会客模式已启动 · 全屋通透明亮 · 电动窗帘全开 · 客厅舒适新风',
    commands: [
      { type: 'scene', sceneId: 'bright' },
      { type: 'security.arm', armMode: 'disarmed' },
      { type: 'curtain', id: 'curtain_WIN_LIVING', openPercent: 100 },
      { type: 'curtain', id: 'curtain_WIN_MASTER', openPercent: 100 },
      { type: 'curtain', id: 'curtain_WIN_MULTI', openPercent: 100 },
      { type: 'ac', id: 'ac_central_living_room', on: true, mode: 'cool', targetTemp: 23.5 },
      { type: 'ac', id: 'ac_mep_master_ac', on: false },
    ],
  },
  {
    id: 'away',
    label: '离家',
    deviceSummary: '离家 · 灯光窗帘全闭 · 节能待机 · 全屋安防布防巡航',
    toastMessage: '离家布防已启动 · 闭帘锁门 · 翡翠绿摄像头巡航视锥与周界防线全开',
    turnsOffFloorHeating: true,
    commands: [
      { type: 'scene', sceneId: 'away' },
      { type: 'floor_heating_all', on: false },
      { type: 'security.arm', armMode: 'away_armed' },
    ],
  },
] as const

export type HomeWeatherId = 'clear' | 'rain' | 'snow' | 'cloudy'

export interface HomeWeatherPreset {
  id: HomeWeatherId
  label: string
  climateTitle: string
  outdoorTempC: number
  indoorTempC: number
  humidityPct: number
  weather: Twin3dWeatherType
  autoFloorHeatingXray: boolean
  climateNote: string
  toastMessage: string
  commands: readonly Twin3dDeviceCommand[]
  telemetry: Twin3dTelemetryOverride
}

/**
 * 第三维度 · 独立天气情境（触发气象视觉、温度气泡与温控联动，绝不改写时段与安防/灯光模式）
 */
export const HOME_WEATHER_PRESETS: readonly HomeWeatherPreset[] = [
  {
    id: 'clear',
    label: '晴朗',
    climateTitle: '晴朗通透',
    outdoorTempC: 22,
    indoorTempC: 23.5,
    humidityPct: 50,
    weather: 'clear',
    autoFloorHeatingXray: false,
    climateNote: '空气澄澈 · 舒适恒温',
    toastMessage: '晴朗 22°C · 天气澄澈通透，室内恒温 23.5°C',
    commands: [{ type: 'floor_heating_all', on: false }],
    telemetry: {
      rooms: {
        living_room: { tempC: 23.5, humidityPct: 50 },
        dining_room: { tempC: 23.4, humidityPct: 50 },
        master_bedroom: { tempC: 23.2, humidityPct: 49 },
        multifunction_room: { tempC: 23.6, humidityPct: 50 },
        bedroom_2: { tempC: 23.3, humidityPct: 49 },
        kitchen: { tempC: 23.8, humidityPct: 52 },
      },
    },
  },
  {
    id: 'rain',
    label: '细雨',
    climateTitle: '细雨绵绵',
    outdoorTempC: 28,
    indoorTempC: 23.8,
    humidityPct: 68,
    weather: 'rain',
    autoFloorHeatingXray: false,
    climateNote: '雨丝涟漪 · 空调制冷除湿气流',
    toastMessage: '细雨 28°C · 触发立体雨丝涟漪，联动空调制冷除湿蓝青气流',
    commands: [
      { type: 'ac', id: 'ac_central_living_room', on: true, mode: 'cool', targetTemp: 23.5 },
      { type: 'ac', id: 'ac_mep_master_ac', on: true, mode: 'cool', targetTemp: 24 },
      { type: 'floor_heating_all', on: false },
    ],
    telemetry: {
      rooms: {
        living_room: { tempC: 23.8, humidityPct: 54 },
        dining_room: { tempC: 24.0, humidityPct: 55 },
        master_bedroom: { tempC: 23.6, humidityPct: 53 },
        multifunction_room: { tempC: 24.1, humidityPct: 55 },
        bedroom_2: { tempC: 24.0, humidityPct: 55 },
        kitchen: { tempC: 24.4, humidityPct: 58 },
      },
    },
  },
  {
    id: 'snow',
    label: '飘雪',
    climateTitle: '漫天飘雪',
    outdoorTempC: -2,
    indoorTempC: 22.8,
    humidityPct: 42,
    weather: 'snow',
    autoFloorHeatingXray: true,
    climateNote: '漫天雪花 · 自动联动水地暖供暖透视',
    toastMessage: '飘雪 -2°C · 漫天飞雪，已自动开启分室水地暖供暖与盘管透视',
    commands: [
      { type: 'floor_heating_all', on: true, targetTemp: 23 },
      { type: 'ac', id: 'ac_central_living_room', on: false },
      { type: 'ac', id: 'ac_mep_master_ac', on: false },
    ],
    telemetry: {
      rooms: {
        living_room: { tempC: 22.8, humidityPct: 42 },
        dining_room: { tempC: 22.9, humidityPct: 42 },
        master_bedroom: { tempC: 22.6, humidityPct: 41 },
        multifunction_room: { tempC: 22.7, humidityPct: 42 },
        bedroom_2: { tempC: 22.5, humidityPct: 41 },
        kitchen: { tempC: 22.2, humidityPct: 44 },
      },
    },
  },
] as const
