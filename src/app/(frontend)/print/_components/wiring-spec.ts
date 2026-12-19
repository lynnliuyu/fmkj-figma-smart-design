export type WiringSpec = {
  category: 'zero-live' | 'network' | 'power-220v' | 'lighting' | 'battery'
  box: string
  cable: string
  height: string
}

const SPEC_TABLE = `
switch-1,switch-2,switch-3,switch-4|zero-live|86型深底盒（深≥50mm）|220V 零火线（必须下零线）+ 灯具控制回路线|距地 1.3m，距门框边 15cm
touch-panel|zero-live|86型深底盒（深≥50mm）|220V 零火线 + 超六类网线（可选）|距地 1.4m（与开关并排或独立居中）
socket,socket-usb,socket-double|power-220v|86型标准底盒|2.5mm² 零火地三线（厨房/大功率用 4mm²）|常规距地 0.3m / 台面距地 1.1m
curtain-track|power-220v|窗帘盒内 86 电源插座|220V 零火地电源线（窗帘盒单轨宽≥12cm，双轨≥20cm）|窗帘盒内靠窗角一侧顶装，避开轨道滑轮
ev-charger|power-220v|独立 32A/40A 漏保空开盒|独立 6mm² 零火地三线专线（由入户总配电箱直通，严禁并接普通回路）|车位侧墙距地 1.3–1.5m
garage-door-ctrl|power-220v|车库顶面 86 电源插座|220V 零火地三线电源 + 车库门电机控制信号线|车库门电机主机旁（距顶 0.2m）
motion-sensor|power-220v|吊顶/墙面 86 暗盒或 5V/220V 出线孔|220V 零火或 USB 5V 常电（毫米波人在雷达需常电；若选纯红外电池款可免布线）|吊顶居中或斜对活动区（避开空调出风口）
ap-node|network|86型标准底盒|弱电箱直通超六类网线（Cat6A，PoE供电，不留强电）|距地 0.3m（书桌/电视柜旁）
ceiling-ap|network|吊顶过线盒 / 出线孔|弱电箱直通超六类网线（Cat6A，PoE供电）|吊顶居中吸顶或灯槽内暗藏
network-panel|network|86型标准底盒|弱电箱直通超六类网线（Cat6A）|距地 0.3m（与强电插座间距≥20cm）
ac-router|network|加深弱电箱（建议≥400×300mm）或弱电机柜|220V 三孔插座 + 入户光纤 + 全屋超六类网线汇聚|弱电箱内，预留散热空间
gateway|network|86型底盒或桌面/吊顶检修口|220V 供电插座 + 弱电箱直通超六类网线（LAN口接入）|楼层居中位置，避开金属遮挡
camera,doorbell|network|顶角/门头出线暗盒|弱电箱直通超六类网线（PoE）或 220V 电源预留|入户门头 1.5m / 顶角 2.6m
vrf-controller|power-220v|中央空调检修口内|220V 零火电源 + 空调内外机 RS485 信号总线|客厅/设备区空调回风检修口旁
speaker,drying-rack|power-220v|预留电源出线口 / 插座|220V 零火地电源线（晾衣机接阳台灯控或常电）|阳台顶面居中 / 台面插座旁
downlight,spotlight,ceiling-light,pendant-light,panel-light,track-light,light-strip,wall-light,other-light|lighting|顶面/墙面灯线预留（灯带含变压器检修位）|1.5mm² 零火灯控回路线（引自本房间智能开关底盒）|按灯光点位图尺寸开孔（筒射灯常规开孔 φ75mm）
`.trim()

const WIRING_SPEC_MAP = new Map<string, WiringSpec>(
  SPEC_TABLE.split('\n').flatMap((line) => {
    const [types, category, box, cable, height] = line.split('|')
    const item: WiringSpec = { category: category as WiringSpec['category'], box, cable, height }
    return types.split(',').map((t) => [t, item] as const)
  }),
)

/**
 * 显式白名单：明确无需水电开槽预埋布线的电池供电/待现场确认设备类型（R4）。
 * 单测强制校验 `DEVICE_TYPES` 每一项必须落在 `WIRING_SPEC_DEVICE_TYPES` 或本白名单中，严禁静默落入免布线。
 */
export const EXPLICIT_BATTERY_DEVICE_TYPES: ReadonlySet<string> = new Set([
  'smoke-sensor',
  'water-sensor',
  'temp-sensor',
  'contact-sensor',
  'smart-lock',
  'other',
])

/** 全部已显式登记在布线规范表中的设备类型集合（供单测覆盖完整性断言）。 */
export const WIRING_SPEC_DEVICE_TYPES: ReadonlySet<string> = new Set(WIRING_SPEC_MAP.keys())

const BATTERY_DEFAULT: WiringSpec = {
  category: 'battery',
  box: '免布线（无线贴装 / 门体安装）',
  cable: '内置电池供电，水电阶段无需开槽布线',
  height: '门窗框齐平 / 水浸贴地 / 烟感吸顶',
}

export function wiringSpecOf(deviceType: string): WiringSpec {
  return WIRING_SPEC_MAP.get(deviceType) ?? BATTERY_DEFAULT
}
