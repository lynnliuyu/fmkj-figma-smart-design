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

const parseRows = (raw: string) =>
  raw
    .trim()
    .split('\n')
    .map((line) => line.split('|'))

export interface HomeCinemaCameraPreset {
  id: Twin3dCinemaCameraPreset
  label: string
  toastMessage: string
}

export const HOME_CINEMA_CAMERA_PRESETS: readonly HomeCinemaCameraPreset[] = parseRows(`
overview|全景沙盘|已切换至「全景沙盘」黄金 45° 建筑视角
living_golden|客厅黄金角|已飞镜至「客厅黄金角」弧形沙发与影音纵深视角
master_mood|主卧氛围|已飞镜至「主卧氛围」套房与无主灯暖光特写
kitchen_bath|厨卫特写|已飞镜至「厨卫特写」精模家电与洁具细节视角
`).map(([id, label, toastMessage]) => ({
  id: id as Twin3dCinemaCameraPreset,
  label,
  toastMessage,
}))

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

export const STAGE_CHAPTERS: readonly StageChapter[] = parseRows(`
0|00|开篇|ARCHITECTURAL SMART HOME STUDIO|每一套全屋智能，都始于一张平面图。|繁梦空间将原始户型图沿建筑制图逻辑转化为规范线稿、全屋点位、实时 3D 空间、精准报价与整套交付方案。眼前即是一套 10.7m×10.6m 改善三居的真实演示。|FMKJ-A100|1 : 100|0|0.07
1|01|2D 户型图|STEP 01 · 2D 实景平面图输入|上传户型布置图，直接进入建筑工作台|支持手机翻拍、物业纸质图与带标注的原始 CAD 截图，免去手工重描，直接按毫米级比例对齐建筑外轮廓与空间尺寸。|FMKJ-A101|1 : 100|0.07|0.14
2|02|规范化|STEP 02 · 智能规范复刻|剥离杂线，重建闭合墙骨与门窗体系|自动纠偏倾斜透视，按建筑制图规范重建 10 间功能区的承重外墙、室内隔墙、门窗洞口与轴号尺标，为后续点位与 3D 升维打好底稿。|FMKJ-A102|1 : 100|0.14|0.22
3|03|点位布局|STEP 03 · 全屋强弱电与智能点位布局|灯、窗、风、暖、网、锁，十区精准落位|高亮呈现 10.7m×10.6m 改善三居全屋灯控、零火开关、电动窗帘、存在传感、中央空调、水地暖分室控温、全屋网络与入户门锁点位。|FMKJ-A103|1 : 75|0.22|0.44
4|04|3D 升维|STEP 04 · 实时 2D → 3D 空间生长|从纸面拔地而起，提前走进未来之家|由繁梦空间实时 3D 引擎连续升维，还原弧形沙发客厅、岛台餐厨、主卧套房与抬高地台多功能房。支持白天自然光、夜间 3000K 暖光与水地暖透视一键切换，并可直接在画面上拖拽 360° 旋转。|FMKJ-A104|PERSP.|0.44|0.68
5|05|智能报价|STEP 05 · 点位单源实时报价|点位即清单，业主估算与集成商留白自由切换|图上每一处智能点位自动汇总为 10.7m×10.6m 改善三居分系统清单。业主版提供清晰参考预算；集成商一键切为留白待定价，零电商外链、放心直交客户。|FMKJ-A105|SPEC.|0.68|0.84
6|06|整套方案|STEP 06 · 完整交付方案|每一份方案都始于平面，但我们不止于平面。|同一套空间数据一键输出 3D 漫游提案、多版式报价单、点位施工图与交底清单。现在即可进入示例 3D 空间自由漫游，或上传自己的平面图极速出方案。|FMKJ-A106|1 : 100|0.84|1
`).map(([index, code, shortLabel, eyebrow, title, description, drawingNo, scaleLabel, r0, r1]) => ({
  index: Number(index) as StageIndex,
  code,
  shortLabel,
  eyebrow,
  title,
  description,
  drawingNo,
  scaleLabel,
  range: [Number(r0), Number(r1)] as const,
}))

export interface SubsystemSpec {
  id: SubsystemId
  name: string
  colorHex: string
}

export const SMART_SUBSYSTEMS: readonly SubsystemSpec[] = parseRows(`
lighting|无主灯控|#B8452A
switch|智能开关|#2B5B6C
curtain|电动窗帘|#8C6A3D
sensor|存在传感|#3D7A63
hvac|中央空调|#4E6B8A
heating|水地暖控温|#C95A2B
wifi|全屋网络|#5A4D7C
lock|入户门锁|#9A3F2B
gateway|本地中枢|#1D1D1F
`).map(([id, name, colorHex]) => ({ id: id as SubsystemId, name, colorHex }))

export interface ReferenceRoomSpec {
  id: string
  name: string
  enName: string
  areaSqm: number
  sceneLabel: string
  sceneSummary: string
  devices: readonly { subsystem: SubsystemId; label: string; qty: number }[]
}

export const REFERENCE_RESIDENCE_ROOMS: readonly ReferenceRoomSpec[] = parseRows(`
living_room|客厅|LIVING ROOM|13.5|会客 / 观影 / 归家|弧形沙发区配东向全景落地窗与双轨电动梦幻帘，防眩筒射灯与吊顶暗藏灯槽联动调色温，水地暖与中央空调分区协同。|lighting:防眩深杯射灯与磁吸轨道灯组:6;switch:客厅智能四开情景开关（零火版）:1;wifi:客厅旗舰 AC 主路由 / 网关:1;curtain:2.7m 落地窗双轨静音窗帘电机:2;sensor:吸顶毫米波人体存在传感器:1;hvac:中央空调多联机 VRF 网关:1;heating:客厅独立水地暖温控与执行器:1
dining_room|餐厅|DINING & ISLAND|12.1|用餐 / 备餐 / 聚会|岛台餐桌一体化中心位部署 10 寸全屋智能中控屏与吸顶 Wi-Fi AP 主节点，无主灯磁吸轨道与暗藏灯槽勾勒柔和餐桌光池，边缘本地中枢汇聚全屋设备。|lighting:岛台磁吸轨道与高显指防眩射灯组:2;switch:10 寸全屋旗舰智能中控屏 + 智能三开开关:2;wifi:客餐厅中央吸顶 Wi-Fi AP 主节点:1;gateway:全屋本地化边缘多协议中枢网关:1
master_bedroom|主卧套房|MASTER SUITE|16.4|助眠 / 晨起 / 起夜微光|含东向观景飘窗与 L 型步入衣帽间，入口配 4 寸智能智慧屏与智能三开，床头智能单开随手控光，飘窗电动开合帘按日出曲线唤醒。|lighting:无主灯洗墙槽与床头阅读射灯:6;switch:4 寸智能智慧屏 + 智能三开/单开开关:3;curtain:主卧飘窗双轨静音电动窗帘:2;heating:主卧分室水地暖智能温控器:1;wifi:主卧 86 面板全屋 Wi-Fi AP:1
multifunction_room|多功能房|PLATFORM STUDY|11.5|专注办公 / 亲子茶室|抬高 150mm 定制地台空间，入口配备 4 寸智能智慧屏与智能三开开关；支持 4500K 专注学习光与 3000K 休闲茶室光一键切换。|lighting:书桌防眩线型灯槽与地台氛围灯带:4;switch:4 寸智能智慧屏 + 智能三开开关:2;curtain:东窗静音电动卷帘电机:1;heating:地台区水地暖温控模块:1;wifi:多功能房 86 面板全屋 Wi-Fi AP:1
bedroom_2|次卧|BEDROOM 02|10.4|学习 / 休憩 / 节能|配双侧通顶衣柜与西窗学习书桌，门口智能双开 + 床头智能单开联动无主灯防眩照明，独立 Wi-Fi AP 面板实现卧室内满格信号。|lighting:无主灯护眼深防眩射灯与衣柜感应灯带:3;switch:次卧门口智能双开 + 床头智能单开开关:2;wifi:次卧 86 面板全屋 Wi-Fi AP:1;curtain:次卧电动窗帘静音电机:1;heating:次卧水地暖独立温控面板:1
kitchen|U 型厨房|KITCHEN|9.5|烹饪补光 / 漏水烟感守护|U 型操作台配置智能双开开关、吊柜手扫无影灯带与厨房吸顶 Wi-Fi AP，覆盖烹饪与西翼走廊，兼顾水浸烟雾本地声光告警。|lighting:防油污平板灯与台面手扫灯带:3;switch:厨房智能双开开关（零火版）:1;wifi:厨房与西翼过道吸顶 Wi-Fi AP:1;sensor:厨房水浸与烟雾安全监测套装:2
entrance_art|玄关 · 时光一隅|FOYER & ART|6.3|归家亮灯 / 一键离家布防|推开 3D 人脸智能门锁即联动点亮时光一隅与玄关柔光；门口智能四开情景开关一键离家布防，配合玄关 86 面板 AP 消除盲区。|lock:3D 结构光人脸识别全自动门锁:1;switch:入户玄关智能四开情景开关:1;wifi:玄关走廊 86 面板 Wi-Fi AP:1;sensor:玄关人体存在感应模块:1
master_bath|主卫|MASTER BATH|3.7|人来亮灯 / 自动除雾换气|门口配智能单开开关，防潮毫米波存在传感防久坐误关灯，湿度超标自动开启静音排风换气。|lighting:防潮镜前灯与深防眩防水射灯:3;switch:主卫门口智能单开开关:1;sensor:卫浴防潮存在与温湿度传感器:1
public_bath|公卫|PUBLIC BATH|3.5|起夜柔光 / 干湿感应|门口配智能双开开关控制照明与排风，深夜入厕自动触发 20% 柔光防刺眼模式。|lighting:防潮防水筒射灯与镜柜灯带:2;switch:公卫门口智能双开开关:1;sensor:卫浴防潮存在传感器:1
homemaking_cloak|家政 / 鞋帽间|UTILITY & CLOAK|6.2|入室即亮 / 洗衣漏水预警|家政间配置智能单开开关与水浸预警模块，鞋帽收纳区配置感应柔光照明。|lighting:家政间平板灯与鞋柜层板感应灯:2;switch:家政间智能单开开关:1;sensor:洗衣区水浸监测与入室感应:2
`).map(([id, name, enName, areaSqm, sceneLabel, sceneSummary, devs]) => ({
  id,
  name,
  enName,
  areaSqm: Number(areaSqm),
  sceneLabel,
  sceneSummary,
  devices: devs.split(';').map((entry) => {
    const first = entry.indexOf(':')
    const last = entry.lastIndexOf(':')
    return {
      subsystem: entry.slice(0, first) as SubsystemId,
      label: entry.slice(first + 1, last),
      qty: Number(entry.slice(last + 1)),
    }
  }),
}))

export const REFERENCE_RESIDENCE_QUOTE_ITEMS: readonly StageQuoteLineItem[] = getQuoteEcosystemPlan(
  DEFAULT_QUOTE_ECOSYSTEM_ID,
).items

export const computeReferenceQuoteTotal = (
  items: readonly StageQuoteLineItem[] = REFERENCE_RESIDENCE_QUOTE_ITEMS,
): number => items.reduce((sum, item) => sum + item.qty * item.referenceUnitPrice, 0)

export const formatCny = (amount: number): string =>
  `¥${Math.round(amount).toLocaleString('zh-CN')}`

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
  scrollRange: readonly [number, number]
  engineRange: readonly [number, number]
}

export const HERO_MORPH_LAYERS: readonly HeroMorphLayerMeta[] = parseRows(`
0|plan_lines|normalize|L1|规范线稿|原始平面快速净洗为暗夜标准建筑线稿与闭合空间轮廓。|0|0.14|0|0.18
1|walls_extrude|walls|L2|墙体拉升|沙盘底板铺展，外围承重墙先行拔起、室内隔墙错峰合围，呈现通透玻璃质感。|0.14|0.3|0.18|0.36
2|openings_frames|walls|L3|门窗洞口|落地窗、观景飘窗与室内门套框扇沿墙体洞口波浪镶入落位。|0.3|0.44|0.36|0.5
3|furniture_waves|furniture|L4|家具浮现|定制柜体与卫浴洁具先行，弧形沙发、岛台餐桌、床组与书桌按品类错峰浮现。|0.44|0.66|0.5|0.72
4|ambient_lighting|devices|L5|灯光点亮|2700K–3000K 全屋无主灯筒射灯、吊顶灯槽与踢脚线微光柔和点亮。|0.66|0.84|0.72|0.88
5|smart_devices|devices|L6|设备点位|10"/4" 中控屏、零火开关、全屋 AP 与毫米波传感分批落位，解锁 360° 探索。|0.84|1|0.88|1
`).map(([index, id, stageId, code, shortLabel, caption, s0, s1, e0, e1]) => ({
  index: Number(index) as HeroMorphLayerMeta['index'],
  id: id as HeroMorphLayerId,
  stageId: stageId as HeroMorphStageId,
  code,
  shortLabel,
  caption,
  scrollRange: [Number(s0), Number(s1)] as const,
  engineRange: [Number(e0), Number(e1)] as const,
}))

export const LIGHTING_ZONE_THRESHOLD = 0.66
export const FREE_EXPLORE_THRESHOLD = 0.92

const clamp01 = (v: number) => Math.max(0, Math.min(1, v))

export function mapScrollToEngineProgress(scrollProgress: number): number {
  const s = clamp01(scrollProgress)
  for (const layer of HERO_MORPH_LAYERS) {
    const [s0, s1] = layer.scrollRange
    if (s <= s1 || layer.index === HERO_MORPH_LAYERS.length - 1) {
      const u = clamp01((s - s0) / Math.max(1e-6, s1 - s0))
      const [e0, e1] = layer.engineRange
      return e0 + (e1 - e0) * u
    }
  }
  return 1
}

function resolveRangeItem<T>(
  items: readonly T[],
  progress: number,
  startOf: (item: T) => number,
): T {
  const p = clamp01(progress)
  for (let i = items.length - 1; i >= 0; i--) {
    if (p >= startOf(items[i])) return items[i]
  }
  return items[0]
}

export const resolveHeroMorphLayer = (scrollProgress: number): HeroMorphLayerMeta =>
  resolveRangeItem(HERO_MORPH_LAYERS, scrollProgress, (l) => l.scrollRange[0])

export interface HeroMorphStageMeta {
  index: 0 | 1 | 2 | 3
  id: HeroMorphStageId
  code: string
  shortLabel: string
  caption: string
  range: readonly [number, number]
  anchorProgress: number
}

export const HERO_MORPH_STAGES: readonly HeroMorphStageMeta[] = parseRows(`
0|normalize|01|规范线稿|剥离外围杂线与标尺，在暗夜顶视角下快速重建标准建筑平面线稿。|0|0.14|0.11
1|walls|02|墙体门窗|外围承重墙与室内隔墙先行拉升，随后全屋门窗洞口框扇沿墙体波浪镶入。|0.14|0.44|0.4
2|furniture|03|家具浮现|定制柜体与卫浴洁具先行，弧形沙发、岛台餐桌与床组按品类错峰浮现。|0.44|0.66|0.62
3|devices|04|灯光设备|2700K–3000K 全屋无主灯先行点亮，随后中控、开关与传感器点位压轴落位。|0.66|1|1
`).map(([index, id, code, shortLabel, caption, r0, r1, anchor]) => ({
  index: Number(index) as HeroMorphStageMeta['index'],
  id: id as HeroMorphStageId,
  code,
  shortLabel,
  caption,
  range: [Number(r0), Number(r1)] as const,
  anchorProgress: Number(anchor),
}))

export const resolveHeroMorphStage = (progress: number): HeroMorphStageMeta =>
  resolveRangeItem(HERO_MORPH_STAGES, progress, (s) => s.range[0])

export const resolveStageFromProgress = (progress: number): StageIndex =>
  resolveRangeItem(STAGE_CHAPTERS, progress, (c) => c.range[0]).index

export function resolveHeroStageForChapter(
  stage: StageIndex,
  visualMode3d: Stage3dVisualMode,
): Twin3dHeroStage {
  if (stage <= 1) return 'plan_2d'
  if (stage === 2) return 'normalize'
  if (stage === 3) return 'points'
  if (stage === 4) {
    return visualMode3d === 'night'
      ? '3d_night'
      : visualMode3d === 'heating'
        ? '3d_heating'
        : '3d_day'
  }
  return stage === 5 ? 'quote' : 'closing'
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

export const TIME_OF_DAY_PRESETS: readonly TimeOfDayPreset[] = parseRows(`
day|日间|11:12 晴朗天光|sunny|11.2|0|日间天光 · 11:12 自然采光，空间通透明净
sunset|黄昏|17:36 日落余晖|sunset|17.6|1|黄昏余晖 · 17:36 低角度暖金斜阳洒入室内
night|夜间|21:18 静谧夜幕|night|21.3|1|夜间光影 · 21:18 静谧夜幕，室内灯槽与设备光效层次拉满
`).map(([id, label, timeLabel, theme, solarHour, darkChrome, toastMessage]) => ({
  id: id as TimeOfDayId,
  label,
  timeLabel,
  theme: theme as Twin3dStudioTheme,
  solarHour: Number(solarHour),
  darkChrome: darkChrome === '1',
  toastMessage,
}))

export type HomeModeId = 'home' | 'cinema' | 'guest' | 'away'

export interface HomeModePreset {
  id: HomeModeId
  label: string
  deviceSummary: string
  toastMessage: string
  turnsOffFloorHeating?: boolean
  commands: readonly Twin3dDeviceCommand[]
}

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

const TELEMETRY_ROOMS = [
  'living_room',
  'dining_room',
  'master_bedroom',
  'multifunction_room',
  'bedroom_2',
  'kitchen',
] as const

const makeTelemetry = (pairs: readonly (readonly [number, number])[]): Twin3dTelemetryOverride => ({
  rooms: Object.fromEntries(
    TELEMETRY_ROOMS.map((id, i) => [id, { tempC: pairs[i][0], humidityPct: pairs[i][1] }]),
  ),
})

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
    telemetry: makeTelemetry([
      [23.5, 50],
      [23.4, 50],
      [23.2, 49],
      [23.6, 50],
      [23.3, 49],
      [23.8, 52],
    ]),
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
    telemetry: makeTelemetry([
      [23.8, 54],
      [24.0, 55],
      [23.6, 53],
      [24.1, 55],
      [24.0, 55],
      [24.4, 58],
    ]),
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
    telemetry: makeTelemetry([
      [22.8, 42],
      [22.9, 42],
      [22.6, 41],
      [22.7, 42],
      [22.5, 41],
      [22.2, 44],
    ]),
  },
] as const
