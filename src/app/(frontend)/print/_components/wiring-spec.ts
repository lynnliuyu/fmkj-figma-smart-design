export type WiringSpec = {
  category: 'zero-live' | 'network' | 'power-220v' | 'lighting' | 'battery'
  box: string
  cable: string
  height: string
}

type SpecTuple = readonly [WiringSpec['category'], string, string, string]

const spec = ([category, box, cable, height]: SpecTuple): WiringSpec => ({
  category,
  box,
  cable,
  height,
})

const GROUPS: readonly [readonly string[], SpecTuple][] = [
  [
    ['switch-1', 'switch-2', 'switch-3', 'switch-4'],
    [
      'zero-live',
      '86型深底盒（深≥50mm）',
      '220V 零火线（必须下零线）+ 灯具控制回路线',
      '距地 1.3m，距门框边 15cm',
    ],
  ],
  [
    ['touch-panel'],
    [
      'zero-live',
      '86型深底盒（深≥50mm）',
      '220V 零火线 + 超六类网线（可选）',
      '距地 1.4m（与开关并排或独立居中）',
    ],
  ],
  [
    ['socket', 'socket-usb', 'socket-double'],
    [
      'power-220v',
      '86型标准底盒',
      '2.5mm² 零火地三线（厨房/大功率用 4mm²）',
      '常规距地 0.3m / 台面距地 1.1m',
    ],
  ],
  [
    ['curtain-track'],
    [
      'power-220v',
      '窗帘盒内 86 电源插座',
      '220V 零火地电源线（窗帘盒单轨宽≥12cm，双轨≥20cm）',
      '窗帘盒内靠窗角一侧顶装，避开轨道滑轮',
    ],
  ],
  [
    ['ap-node'],
    [
      'network',
      '86型标准底盒',
      '弱电箱直通超六类网线（Cat6A，PoE供电，不留强电）',
      '距地 0.3m（书桌/电视柜旁）',
    ],
  ],
  [
    ['ceiling-ap'],
    [
      'network',
      '吊顶过线盒 / 出线孔',
      '弱电箱直通超六类网线（Cat6A，PoE供电）',
      '吊顶居中吸顶或灯槽内暗藏',
    ],
  ],
  [
    ['network-panel'],
    [
      'network',
      '86型标准底盒',
      '弱电箱直通超六类网线（Cat6A）',
      '距地 0.3m（与强电插座间距≥20cm）',
    ],
  ],
  [
    ['ac-router'],
    [
      'network',
      '加深弱电箱（建议≥400×300mm）或弱电机柜',
      '220V 三孔插座 + 入户光纤 + 全屋超六类网线汇聚',
      '弱电箱内，预留散热空间',
    ],
  ],
  [
    ['gateway'],
    [
      'network',
      '86型底盒或桌面/吊顶检修口',
      '220V 供电插座 + 弱电箱直通超六类网线（LAN口接入）',
      '楼层居中位置，避开金属遮挡',
    ],
  ],
  [
    ['camera', 'doorbell'],
    [
      'network',
      '顶角/门头出线暗盒',
      '弱电箱直通超六类网线（PoE）或 220V 电源预留',
      '入户门头 1.5m / 顶角 2.6m',
    ],
  ],
  [
    ['vrf-controller'],
    [
      'power-220v',
      '中央空调检修口内',
      '220V 零火电源 + 空调内外机 RS485 信号总线',
      '客厅/设备区空调回风检修口旁',
    ],
  ],
  [
    ['speaker', 'drying-rack'],
    [
      'power-220v',
      '预留电源出线口 / 插座',
      '220V 零火地电源线（晾衣机接阳台灯控或常电）',
      '阳台顶面居中 / 台面插座旁',
    ],
  ],
  [
    [
      'downlight',
      'spotlight',
      'ceiling-light',
      'pendant-light',
      'panel-light',
      'track-light',
      'light-strip',
      'wall-light',
      'other-light',
    ],
    [
      'lighting',
      '顶面/墙面灯线预留（灯带含变压器检修位）',
      '1.5mm² 零火灯控回路线（引自本房间智能开关底盒）',
      '按灯光点位图尺寸开孔（筒射灯常规开孔 φ75mm）',
    ],
  ],
]

const WIRING_SPEC_MAP = new Map<string, WiringSpec>(
  GROUPS.flatMap(([types, tuple]) => {
    const s = spec(tuple)
    return types.map((t) => [t, s] as const)
  }),
)

const BATTERY_DEFAULT = spec([
  'battery',
  '免布线（无线贴装 / 门体安装）',
  '内置电池供电，水电阶段无需开槽布线',
  '门窗框齐平 / 水浸贴地 / 烟感吸顶',
])

export function wiringSpecOf(deviceType: string): WiringSpec {
  return WIRING_SPEC_MAP.get(deviceType) ?? BATTERY_DEFAULT
}
