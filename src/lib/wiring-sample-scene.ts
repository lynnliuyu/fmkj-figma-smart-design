import type {
  SampleFloorplanSpec,
  SampleFurnitureItem,
  WallSide,
  WiringNode,
  WiringScene,
  WiringSystem,
} from './wiring-planner'

const rect = (x: number, y: number, w: number, h: number) => ({ x, y, w, h })
const win = (x1: number, y1: number, x2: number, y2: number) => ({ x1, y1, x2, y2 })
const door = (x: number, y: number, r: number, startDeg: number, endDeg: number) => ({
  x,
  y,
  r,
  startDeg,
  endDeg,
})
const fRect = (
  kind: 'rect' | 'wardrobe' | 'toilet' | 'shower' | 'stove',
  x: number,
  y: number,
  w: number,
  h: number,
  label?: string,
): SampleFurnitureItem => (label ? { kind, x, y, w, h, label } : { kind, x, y, w, h })
const fCircle = (x: number, y: number, r: number): SampleFurnitureItem => ({
  kind: 'circle',
  x,
  y,
  r,
})

/** 经典三室两厅两卫矢量建筑平面底图（860 × 1120，复刻参考图建筑比例与洁具家具标注） */
export const SAMPLE_FLOORPLAN_SPEC: SampleFloorplanSpec = {
  width: 860,
  height: 1120,
  floorBounds: { x: 46, y: 46, w: 768, h: 1028 },
  walls: [
    // 外墙（带厨卫错台与入户玄关）
    rect(46, 46, 576, 18),
    rect(604, 46, 18, 162),
    rect(604, 190, 210, 18),
    rect(796, 190, 18, 884),
    rect(392, 1056, 422, 18),
    rect(392, 904, 18, 170),
    rect(184, 904, 226, 18),
    rect(46, 904, 156, 14),
    rect(46, 46, 16, 872),
    // 主卧与主卫隔墙
    rect(374, 46, 14, 162),
    rect(374, 194, 122, 14),
    rect(526, 194, 96, 14),
    // 主卧与儿童房隔墙（中间嵌入式双面衣柜）
    rect(46, 344, 364, 14),
    rect(396, 294, 14, 64),
    // 儿童房右侧走廊墙与下墙
    rect(396, 344, 14, 256),
    rect(96, 584, 314, 16),
    rect(96, 524, 14, 76),
    // 次卧隔墙与下墙
    rect(500, 208, 14, 140),
    rect(500, 422, 314, 14),
    // 盥洗区与次卫墙体
    rect(500, 422, 14, 218),
    rect(646, 436, 12, 148),
    rect(500, 584, 314, 14),
    // 客厅左下方阳台中隔墙 + 电视墙凹位
    rect(176, 860, 16, 62),
    rect(400, 904, 294, 14),
  ],
  windows: [
    win(62, 112, 62, 294),
    win(62, 416, 62, 536),
    win(62, 632, 62, 860),
    win(438, 55, 562, 55),
    win(796, 248, 796, 390),
    win(448, 1065, 620, 1065),
  ],
  doors: [
    door(492, 208, 58, 0, 90),
    door(410, 292, 62, 270, 360),
    door(514, 350, 64, 0, 90),
    door(646, 500, 54, 180, 270),
    door(396, 510, 62, 90, 180),
    door(796, 960, 66, 180, 270),
  ],
  furniture: [
    // 主卧床 + 床头柜 + 衣柜 + 梳妆台
    fRect('rect', 174, 68, 148, 176),
    fRect('rect', 132, 68, 38, 38),
    fRect('rect', 326, 68, 38, 38),
    fRect('wardrobe', 64, 292, 312, 48),
    fRect('rect', 64, 122, 38, 98, '梳妆台'),
    // 主卫洁具
    fRect('rect', 392, 68, 72, 42),
    fRect('toilet', 478, 68, 36, 52),
    fRect('shower', 528, 68, 72, 118),
    // 次卧床 + 衣柜 + 书柜
    fRect('wardrobe', 516, 212, 54, 132),
    fRect('rect', 604, 212, 124, 168),
    fRect('rect', 750, 248, 42, 144, '收纳柜'),
    // 儿童房床 + 书桌 + 衣柜
    fRect('rect', 164, 362, 136, 174),
    fRect('rect', 64, 398, 44, 102, '书桌'),
    fRect('wardrobe', 344, 362, 48, 160),
    // 盥洗区 + 次卫
    fRect('rect', 516, 528, 112, 48),
    fRect('toilet', 668, 514, 36, 52),
    fRect('shower', 722, 482, 70, 96),
    // 客厅沙发 + 茶几 + 电视柜 + 洗烘一体机
    fRect('rect', 118, 604, 266, 72),
    fCircle(280, 744, 30),
    fCircle(322, 758, 22),
    fRect('rect', 224, 868, 158, 32),
    fRect('rect', 72, 840, 88, 58, '洗烘一体机'),
    // 餐厅餐桌 + 冰箱
    fRect('rect', 522, 706, 132, 72),
    fRect('rect', 516, 602, 68, 50, '冰箱'),
    // 厨房台面 + 灶台 + 水槽 + 收纳柜
    fRect('rect', 414, 922, 44, 128),
    fRect('rect', 458, 1008, 204, 44),
    fRect('stove', 544, 1014, 72, 32),
    fRect('wardrobe', 634, 922, 58, 86, '收纳柜'),
  ],
  roomLabels: (
    [
      ['主卧', 238, 260],
      ['主卫', 492, 156],
      ['次卧', 668, 396],
      ['儿童房', 224, 552],
      ['盥洗区', 576, 484],
      ['次卫', 734, 468],
      ['客厅', 264, 816],
      ['餐厅', 524, 744],
      ['厨房', 536, 964],
      ['玄关', 744, 892],
    ] as const
  ).map(([name, x, y]) => ({ name, x, y })),
}

type NodeTuple = readonly [
  id: string,
  system: WiringSystem,
  kind: WiringNode['kind'],
  label: string,
  room: string,
  x: number,
  y: number,
  side: WallSide,
  circuitGroup?: string,
]

const SAMPLE_NODES: readonly NodeTuple[] = [
  // 主卧
  ['n-mb-bed-l', 'strong', 'socket', '主卧左床头插座', '主卧', 152, 66, 'top', 'mb-power'],
  ['n-mb-bed-r', 'strong', 'socket', '主卧右床头插座', '主卧', 344, 66, 'top', 'mb-power'],
  ['n-mb-vanity-1', 'strong', 'socket', '主卧梳妆台插座', '主卧', 64, 178, 'left', 'mb-vanity'],
  ['n-mb-vanity-2', 'strong', 'ac', '主卧空调/电视强电', '主卧', 64, 214, 'left', 'mb-vanity'],
  ['n-mb-net', 'weak', 'network', '主卧六类网口', '主卧', 64, 246, 'left'],
  // 主卫
  ['n-mbath-1', 'strong', 'socket', '主卫镜柜/吹风机', '主卫', 390, 98, 'left', 'mbath-power'],
  ['n-mbath-2', 'strong', 'socket', '主卫智能马桶专线', '主卫', 526, 66, 'top', 'mbath-power'],
  ['n-mbath-water', 'water', 'water', '主卫台盆/花洒给水', '主卫', 428, 82, 'top'],
  // 次卧
  ['n-sb-1', 'strong', 'socket', '次卧入口开关', '次卧', 716, 420, 'bottom', 'sb-power'],
  ['n-sb-2', 'strong', 'socket', '次卧床头插座', '次卧', 598, 210, 'top', 'sb-power'],
  // 儿童房
  ['n-kid-bed-l', 'strong', 'socket', '儿童房左床头', '儿童房', 156, 360, 'top', 'kid-power'],
  ['n-kid-bed-r', 'strong', 'socket', '儿童房右床头', '儿童房', 318, 360, 'top', 'kid-power'],
  ['n-kid-desk', 'strong', 'socket', '儿童房书桌强电', '儿童房', 64, 438, 'left', 'kid-desk'],
  ['n-kid-net', 'weak', 'network', '儿童房书桌网口', '儿童房', 64, 484, 'left'],
  // 盥洗区 / 次卫
  ['n-gbath-1', 'strong', 'socket', '盥洗区镜前插座', '次卫', 516, 530, 'left', 'gbath-power'],
  ['n-gbath-2', 'strong', 'socket', '次卫马桶/风暖专线', '次卫', 572, 582, 'bottom', 'gbath-power'],
  ['n-gbath-water', 'water', 'water', '盥洗区/次卫给水', '次卫', 562, 548, 'bottom'],
  // 餐厅 & 冰箱专线 & 右墙开关
  ['n-fridge', 'strong', 'fridge', '冰箱独立不断电专线', '餐厅', 550, 600, 'top', 'dining-fridge'],
  ['n-dining-bar', 'strong', 'socket', '餐边柜强电插座', '餐厅', 702, 600, 'top', 'dining-fridge'],
  ['n-dining-sw', 'strong', 'switch', '餐厅玄关智能双开', '餐厅', 794, 758, 'right', 'dining-sw'],
  // 客厅 & 阳台洗烘 & 电视墙
  ['n-liv-sofa-l', 'strong', 'socket', '客厅沙发左插座', '客厅', 102, 602, 'top', 'living-sofa'],
  ['n-liv-sofa-r', 'strong', 'socket', '客厅沙发右插座', '客厅', 146, 602, 'top', 'living-sofa'],
  [
    'n-liv-washer',
    'strong',
    'socket',
    '阳台洗烘一体机专线',
    '客厅',
    146,
    902,
    'bottom',
    'living-tv-power',
  ],
  [
    'n-liv-tv-r1',
    'strong',
    'socket',
    '客厅电视墙强电 1',
    '客厅',
    266,
    902,
    'bottom',
    'living-tv-power',
  ],
  [
    'n-liv-tv-r2',
    'strong',
    'socket',
    '客厅电视墙强电 2',
    '客厅',
    294,
    902,
    'bottom',
    'living-tv-power',
  ],
  ['n-liv-tv-b1', 'weak', 'network', '电视墙 IPTV 网口', '客厅', 326, 902, 'bottom'],
  ['n-liv-tv-b2', 'weak', 'network', '电视墙千兆 AP/主机', '客厅', 350, 902, 'bottom'],
  ['n-liv-tv-b3', 'weak', 'hdmi', '电视墙影音弱电预埋', '客厅', 374, 902, 'bottom'],
  ['n-balcony-water', 'water', 'water', '阳台洗烘冷水管', '客厅', 112, 892, 'bottom'],
  // 厨房
  [
    'n-kit-sink',
    'strong',
    'kitchen',
    '厨房水槽净水/厨余',
    '厨房',
    412,
    976,
    'left',
    'kitchen-power',
  ],
  [
    'n-kit-c1',
    'strong',
    'kitchen',
    '厨房操作台小家电 1',
    '厨房',
    468,
    1054,
    'bottom',
    'kitchen-power',
  ],
  [
    'n-kit-c2',
    'strong',
    'kitchen',
    '厨房操作台小家电 2',
    '厨房',
    506,
    1054,
    'bottom',
    'kitchen-power',
  ],
  [
    'n-kit-stove',
    'strong',
    'kitchen',
    '烟机/蒸烤箱 4㎡ 专线',
    '厨房',
    582,
    1054,
    'bottom',
    'kitchen-power',
  ],
  ['n-kit-water', 'water', 'water', '厨房冷热主给水点', '厨房', 428, 944, 'left'],
]

/** 构造开箱即用的高颜值三室两厅水电布线样板场景 */
export function createDefaultWiringScene(): WiringScene {
  return {
    title: '三室两厅标准水电布线样板（约 128㎡）',
    width: SAMPLE_FLOORPLAN_SPEC.width,
    height: SAMPLE_FLOORPLAN_SPEC.height,
    imageRect: {
      x: 0,
      y: 0,
      width: SAMPLE_FLOORPLAN_SPEC.width,
      height: SAMPLE_FLOORPLAN_SPEC.height,
    },
    mmPerPx: 11.8,
    floorplanKind: 'sample',
    backgroundUrl: null,
    backgroundOpacity: 1,
    panels: [
      { id: 'panel-strong', system: 'strong', label: '强电箱', x: 792, y: 1022, side: 'right' },
      { id: 'panel-weak', system: 'weak', label: '弱电箱', x: 792, y: 970, side: 'right' },
    ],
    trunk: [
      { id: 'trunk-foyer', label: '玄关主干起弯', x: 730, y: 812 },
      { id: 'trunk-dining', label: '餐厅斜向转角', x: 656, y: 748 },
      { id: 'trunk-hall-mid', label: '走廊中段汇流', x: 462, y: 616 },
      { id: 'trunk-hall-top', label: '卧室走廊分叉', x: 454, y: 278 },
    ],
    nodes: SAMPLE_NODES.map(([id, system, kind, label, room, x, y, side, circuitGroup]) =>
      circuitGroup
        ? { id, system, kind, label, room, x, y, side, circuitGroup }
        : { id, system, kind, label, room, x, y, side },
    ),
  }
}
