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

export const REFERENCE_RESIDENCE_PLAN_ID = 'reference_residence_110' as const

export const REFERENCE_RESIDENCE_META = {
  id: REFERENCE_RESIDENCE_PLAN_ID,
  name: '10.7m × 10.6m 改善三居',
  fullTitle: '繁梦空间 · 10.7m×10.6m 改善三居实景示范方案',
  dimensionsLabel: '10,695 × 10,595 mm',
  areaSqm: 113.4,
  roomCount: 10,
} as const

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
