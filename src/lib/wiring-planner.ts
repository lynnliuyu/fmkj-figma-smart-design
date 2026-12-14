/**
 * 水电布线图 / 活线大弯布管规划器核心引擎（纯函数，无 DOM / React 依赖）。
 *
 * 工程与视觉核心：
 * 1. 强电（红 #DC2626）/ 弱电（蓝 #2563EB）/ 给水（冷蓝 #0284C7）分系统独立建模；
 * 2. 走廊主干多车道等距平行成束（Exact Offset Polyline + 拓扑防交叉排序），强弱电之间保持规范隔离间距；
 * 3. 支持两种工艺模式实时对比：
 *    - `sweep`（活线大弯 / 点对点）：走廊斜向大半径同心圆弧过渡 + 顺滑入盒垂直折弯；
 *    - `orthogonal`（横平竖直 / 标准工艺）：严格正交 90° 走线 + 紧凑标准弯头半径；
 * 4. 实时工程量估算（PVC 管米数、预估穿线米数、强弱电底盒个数、按空间明细、双工艺省管对比）；
 * 5. 支持将 Eevee 既有项目的平面图纸与智能家居点位一键映射为红蓝初始布管模型。
 */

export type WiringSystem = 'strong' | 'weak' | 'water'
export type WiringRouteMode = 'sweep' | 'orthogonal'
export type WallSide = 'top' | 'bottom' | 'left' | 'right' | 'center'

export type Vec2 = readonly [number, number]

export type WiringPanel = {
  id: string
  system: 'strong' | 'weak'
  label: string
  x: number
  y: number
  side: WallSide
}

export type WiringNode = {
  id: string
  system: WiringSystem
  kind: string
  label: string
  room: string
  x: number
  y: number
  side: WallSide
  /** 同回路串接分组键；留空则作为独立点对点回箱专线 */
  circuitGroup?: string
}

export type TrunkWaypoint = {
  id: string
  label: string
  x: number
  y: number
}

export type SampleWallRect = {
  x: number
  y: number
  w: number
  h: number
}

export type SampleRoomLabel = {
  name: string
  x: number
  y: number
  sub?: string
}

export type SampleFloorplanSpec = {
  width: number
  height: number
  floorBounds: { x: number; y: number; w: number; h: number }
  walls: readonly SampleWallRect[]
  windows: readonly { x1: number; y1: number; x2: number; y2: number }[]
  doors: readonly { x: number; y: number; r: number; startDeg: number; endDeg: number }[]
  furniture: readonly {
    kind: 'rect' | 'circle' | 'line' | 'wardrobe' | 'stove' | 'toilet' | 'shower'
    x: number
    y: number
    w?: number
    h?: number
    r?: number
    x2?: number
    y2?: number
    label?: string
  }[]
  roomLabels: readonly SampleRoomLabel[]
}

export type WiringBackdropRect = {
  x: number
  y: number
  width: number
  height: number
}

export type WiringScene = {
  title: string
  width: number
  height: number
  /** 底图在 SVG 画布坐标系内的精确渲染矩形（导入点位与手动点击严格 1:1 映射到此区间，零留白偏移） */
  imageRect: WiringBackdropRect
  /** 每画布像素对应的实际毫米数（用于米数换算，默认 11.8 mm/px ≈ 10.1m × 13.2m 三室两厅） */
  mmPerPx: number
  floorplanKind: 'sample' | 'upload' | 'project'
  backgroundUrl: string | null
  backgroundOpacity: number
  panels: WiringPanel[]
  trunk: TrunkWaypoint[]
  nodes: WiringNode[]
}

export type ComputedConduit = {
  id: string
  system: WiringSystem
  circuitKey: string
  label: string
  room: string
  pipeSpec: string
  /** 是否经由走廊主干成束布管（false 表示由强/弱电箱近端直出，如厨房专线或底部电视墙弱电） */
  usesTrunk: boolean
  laneIndex: number
  laneOffsetPx: number
  nodeIds: string[]
  waypoints: Vec2[]
  svgPath: string
  /** 画布平面走线像素长度 */
  lengthPx: number
  /** 含标准上墙/下地垂直返高后的预估线管总米数 */
  lengthMeters: number
  /** 预估穿线总米数（强电按 3 芯火零地、弱电按 1.08 冗余估算） */
  wireMeters: number
  bendCount: number
}

export type RoomWiringSummary = {
  room: string
  strongMeters: number
  weakMeters: number
  waterMeters: number
  strongBoxes: number
  weakBoxes: number
  waterPoints: number
  circuitIds: string[]
}

export type WiringEstimate = {
  strongPipeMeters: number
  weakPipeMeters: number
  waterPipeMeters: number
  strongWireMeters: number
  weakWireMeters: number
  strongBoxCount: number
  weakBoxCount: number
  waterPointCount: number
  circuitCount: number
  byRoom: RoomWiringSummary[]
  /** 相对另一种工艺模式的节省米数（正值表示当前模式更省管） */
  savedMetersVsOther: number
  savedPercentVsOther: number
}

export type ComputedWiringLayout = {
  mode: WiringRouteMode
  conduits: ComputedConduit[]
  estimate: WiringEstimate
}

export type WiringProjectImportSheet = {
  projectId: string
  projectName: string
  sheetId: string
  sheetName: string
  url: string
  width: number
  height: number
  mmPerUnit: number | null
  areas: {
    id: string
    name: string
    areaType: string
    rx0: number
    ry0: number
    rx1: number
    ry1: number
  }[]
  points: {
    id: string
    deviceType: string
    code: string
    rx: number
    ry: number
    roomName: string
    areaId: string | null
  }[]
}

export const WIRING_SYSTEM_META: Record<
  WiringSystem,
  { label: string; shortLabel: string; color: string; pipeSpec: string; wireMultiplier: number }
> = {
  strong: {
    label: '强电红管',
    shortLabel: '强电',
    color: '#DC2626',
    pipeSpec: 'PVC-20 红管',
    wireMultiplier: 3,
  },
  weak: {
    label: '弱电蓝管',
    shortLabel: '弱电',
    color: '#2563EB',
    pipeSpec: 'PVC-20 蓝管',
    wireMultiplier: 1.08,
  },
  water: {
    label: '给水冷热管',
    shortLabel: '给水',
    color: '#0284C7',
    pipeSpec: 'PPR-25 管',
    wireMultiplier: 0,
  },
}

export const WIRING_ROUTE_MODES: readonly {
  value: WiringRouteMode
  label: string
  badge: string
  description: string
}[] = [
  {
    value: 'sweep',
    label: '活线大弯',
    badge: '推荐',
    description: '点对点斜向大半径圆弧走管，省管好抽线',
  },
  {
    value: 'orthogonal',
    label: '横平竖直',
    badge: '标准',
    description: '严格 90° 正交沿墙布管，清晰易定位',
  },
]

const LANE_SPACING_PX = 6.2
const STRONG_WEAK_CLEARANCE_PX = 16
const SWEEP_BASE_RADIUS_PX = 34
const ORTHO_BASE_RADIUS_PX = 10
const BOX_STUB_PX = 16
/** 每个底盒从地面返墙到开关/插座高度的平均垂直加量（米） */
const VERTICAL_DROP_METERS_PER_BOX = 0.85
/** 强弱电箱端垂直下地返高（米） */
const PANEL_DROP_METERS = 1.35

/** 经典三室两厅两卫矢量建筑平面底图（860 × 1120，复刻参考图建筑比例与洁具家具标注） */
export const SAMPLE_FLOORPLAN_SPEC: SampleFloorplanSpec = {
  width: 860,
  height: 1120,
  floorBounds: { x: 46, y: 46, w: 768, h: 1028 },
  walls: [
    // 外墙（带厨卫错台与入户玄关）
    { x: 46, y: 46, w: 576, h: 18 },
    { x: 604, y: 46, w: 18, h: 162 },
    { x: 604, y: 190, w: 210, h: 18 },
    { x: 796, y: 190, w: 18, h: 884 },
    { x: 392, y: 1056, w: 422, h: 18 },
    { x: 392, y: 904, w: 18, h: 170 },
    { x: 184, y: 904, w: 226, h: 18 },
    { x: 46, y: 904, w: 156, h: 14 },
    { x: 46, y: 46, w: 16, h: 872 },

    // 主卧与主卫隔墙
    { x: 374, y: 46, w: 14, h: 162 },
    { x: 374, y: 194, w: 122, h: 14 },
    { x: 526, y: 194, w: 96, h: 14 },

    // 主卧与儿童房隔墙（中间嵌入式双面衣柜）
    { x: 46, y: 344, w: 364, h: 14 },
    { x: 396, y: 294, w: 14, h: 64 },

    // 儿童房右侧走廊墙与下墙
    { x: 396, y: 344, w: 14, h: 256 },
    { x: 96, y: 584, w: 314, h: 16 },
    { x: 96, y: 524, w: 14, h: 76 },

    // 次卧隔墙与下墙
    { x: 500, y: 208, w: 14, h: 140 },
    { x: 500, y: 422, w: 314, h: 14 },

    // 盥洗区与次卫墙体
    { x: 500, y: 422, w: 14, h: 218 },
    { x: 646, y: 436, w: 12, h: 148 },
    { x: 500, y: 584, w: 314, h: 14 },

    // 客厅左下方阳台中隔墙 + 电视墙凹位
    { x: 176, y: 860, w: 16, h: 62 },
    { x: 400, y: 904, w: 294, h: 14 },
  ],
  windows: [
    { x1: 62, y1: 112, x2: 62, y2: 294 },
    { x1: 62, y1: 416, x2: 62, y2: 536 },
    { x1: 62, y1: 632, x2: 62, y2: 860 },
    { x1: 438, y1: 55, x2: 562, y2: 55 },
    { x1: 796, y1: 248, x2: 796, y2: 390 },
    { x1: 448, y1: 1065, x2: 620, y2: 1065 },
  ],
  doors: [
    { x: 492, y: 208, r: 58, startDeg: 0, endDeg: 90 },
    { x: 410, y: 292, r: 62, startDeg: 270, endDeg: 360 },
    { x: 514, y: 350, r: 64, startDeg: 0, endDeg: 90 },
    { x: 646, y: 500, r: 54, startDeg: 180, endDeg: 270 },
    { x: 396, y: 510, r: 62, startDeg: 90, endDeg: 180 },
    { x: 796, y: 960, r: 66, startDeg: 180, endDeg: 270 },
  ],
  furniture: [
    // 主卧床 + 床头柜 + 衣柜 + 梳妆台
    { kind: 'rect', x: 174, y: 68, w: 148, h: 176 },
    { kind: 'rect', x: 132, y: 68, w: 38, h: 38 },
    { kind: 'rect', x: 326, y: 68, w: 38, h: 38 },
    { kind: 'wardrobe', x: 64, y: 292, w: 312, h: 48 },
    { kind: 'rect', x: 64, y: 122, w: 38, h: 98, label: '梳妆台' },

    // 主卫洁具
    { kind: 'rect', x: 392, y: 68, w: 72, h: 42 },
    { kind: 'toilet', x: 478, y: 68, w: 36, h: 52 },
    { kind: 'shower', x: 528, y: 68, w: 72, h: 118 },

    // 次卧床 + 衣柜 + 书柜
    { kind: 'wardrobe', x: 516, y: 212, w: 54, h: 132 },
    { kind: 'rect', x: 604, y: 212, w: 124, h: 168 },
    { kind: 'rect', x: 750, y: 248, w: 42, h: 144, label: '收纳柜' },

    // 儿童房床 + 书桌 + 衣柜
    { kind: 'rect', x: 164, y: 362, w: 136, h: 174 },
    { kind: 'rect', x: 64, y: 398, w: 44, h: 102, label: '书桌' },
    { kind: 'wardrobe', x: 344, y: 362, w: 48, h: 160 },

    // 盥洗区 + 次卫
    { kind: 'rect', x: 516, y: 528, w: 112, h: 48 },
    { kind: 'toilet', x: 668, y: 514, w: 36, h: 52 },
    { kind: 'shower', x: 722, y: 482, w: 70, h: 96 },

    // 客厅沙发 + 茶几 + 电视柜 + 洗烘一体机
    { kind: 'rect', x: 118, y: 604, w: 266, h: 72 },
    { kind: 'circle', x: 280, y: 744, r: 30 },
    { kind: 'circle', x: 322, y: 758, r: 22 },
    { kind: 'rect', x: 224, y: 868, w: 158, h: 32 },
    { kind: 'rect', x: 72, y: 840, w: 88, h: 58, label: '洗烘一体机' },

    // 餐厅餐桌 + 冰箱
    { kind: 'rect', x: 522, y: 706, w: 132, h: 72 },
    { kind: 'rect', x: 516, y: 602, w: 68, h: 50, label: '冰箱' },

    // 厨房台面 + 灶台 + 水槽 + 收纳柜
    { kind: 'rect', x: 414, y: 922, w: 44, h: 128 },
    { kind: 'rect', x: 458, y: 1008, w: 204, h: 44 },
    { kind: 'stove', x: 544, y: 1014, w: 72, h: 32 },
    { kind: 'wardrobe', x: 634, y: 922, w: 58, h: 86, label: '收纳柜' },
  ],
  roomLabels: [
    { name: '主卧', x: 238, y: 260 },
    { name: '主卫', x: 492, y: 156 },
    { name: '次卧', x: 668, y: 396 },
    { name: '儿童房', x: 224, y: 552 },
    { name: '盥洗区', x: 576, y: 484 },
    { name: '次卫', x: 734, y: 468 },
    { name: '客厅', x: 264, y: 816 },
    { name: '餐厅', x: 524, y: 744 },
    { name: '厨房', x: 536, y: 964 },
    { name: '玄关', x: 744, y: 892 },
  ],
}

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
    // 走廊主干脊柱（支持画布上直接拖拽拐点微调成束管路走向）
    trunk: [
      { id: 'trunk-foyer', label: '玄关主干起弯', x: 730, y: 812 },
      { id: 'trunk-dining', label: '餐厅斜向转角', x: 656, y: 748 },
      { id: 'trunk-hall-mid', label: '走廊中段汇流', x: 462, y: 616 },
      { id: 'trunk-hall-top', label: '卧室走廊分叉', x: 454, y: 278 },
    ],
    nodes: [
      // —— 主卧（强电床头双联 + 梳妆台插座 + 弱电网口）——
      {
        id: 'n-mb-bed-l',
        system: 'strong',
        kind: 'socket',
        label: '主卧左床头插座',
        room: '主卧',
        x: 152,
        y: 66,
        side: 'top',
        circuitGroup: 'mb-power',
      },
      {
        id: 'n-mb-bed-r',
        system: 'strong',
        kind: 'socket',
        label: '主卧右床头插座',
        room: '主卧',
        x: 344,
        y: 66,
        side: 'top',
        circuitGroup: 'mb-power',
      },
      {
        id: 'n-mb-vanity-1',
        system: 'strong',
        kind: 'socket',
        label: '主卧梳妆台插座',
        room: '主卧',
        x: 64,
        y: 178,
        side: 'left',
        circuitGroup: 'mb-vanity',
      },
      {
        id: 'n-mb-vanity-2',
        system: 'strong',
        kind: 'ac',
        label: '主卧空调/电视强电',
        room: '主卧',
        x: 64,
        y: 214,
        side: 'left',
        circuitGroup: 'mb-vanity',
      },
      {
        id: 'n-mb-net',
        system: 'weak',
        kind: 'network',
        label: '主卧六类网口',
        room: '主卧',
        x: 64,
        y: 246,
        side: 'left',
      },

      // —— 主卫（独立强电专线 + 给水点）——
      {
        id: 'n-mbath-1',
        system: 'strong',
        kind: 'socket',
        label: '主卫镜柜/吹风机',
        room: '主卫',
        x: 390,
        y: 98,
        side: 'left',
        circuitGroup: 'mbath-power',
      },
      {
        id: 'n-mbath-2',
        system: 'strong',
        kind: 'socket',
        label: '主卫智能马桶专线',
        room: '主卫',
        x: 526,
        y: 66,
        side: 'top',
        circuitGroup: 'mbath-power',
      },
      {
        id: 'n-mbath-water',
        system: 'water',
        kind: 'water',
        label: '主卫台盆/花洒给水',
        room: '主卫',
        x: 428,
        y: 82,
        side: 'top',
      },

      // —— 次卧（独立强电回路）——
      {
        id: 'n-sb-1',
        system: 'strong',
        kind: 'socket',
        label: '次卧入口开关',
        room: '次卧',
        x: 716,
        y: 420,
        side: 'bottom',
        circuitGroup: 'sb-power',
      },
      {
        id: 'n-sb-2',
        system: 'strong',
        kind: 'socket',
        label: '次卧床头插座',
        room: '次卧',
        x: 598,
        y: 210,
        side: 'top',
        circuitGroup: 'sb-power',
      },

      // —— 儿童房（强电书桌/床头 + 弱电书桌网口）——
      {
        id: 'n-kid-bed-l',
        system: 'strong',
        kind: 'socket',
        label: '儿童房左床头',
        room: '儿童房',
        x: 156,
        y: 360,
        side: 'top',
        circuitGroup: 'kid-power',
      },
      {
        id: 'n-kid-bed-r',
        system: 'strong',
        kind: 'socket',
        label: '儿童房右床头',
        room: '儿童房',
        x: 318,
        y: 360,
        side: 'top',
        circuitGroup: 'kid-power',
      },
      {
        id: 'n-kid-desk',
        system: 'strong',
        kind: 'socket',
        label: '儿童房书桌强电',
        room: '儿童房',
        x: 64,
        y: 438,
        side: 'left',
        circuitGroup: 'kid-desk',
      },
      {
        id: 'n-kid-net',
        system: 'weak',
        kind: 'network',
        label: '儿童房书桌网口',
        room: '儿童房',
        x: 64,
        y: 484,
        side: 'left',
      },

      // —— 盥洗区 / 次卫 ——
      {
        id: 'n-gbath-1',
        system: 'strong',
        kind: 'socket',
        label: '盥洗区镜前插座',
        room: '次卫',
        x: 516,
        y: 530,
        side: 'left',
        circuitGroup: 'gbath-power',
      },
      {
        id: 'n-gbath-2',
        system: 'strong',
        kind: 'socket',
        label: '次卫马桶/风暖专线',
        room: '次卫',
        x: 572,
        y: 582,
        side: 'bottom',
        circuitGroup: 'gbath-power',
      },
      {
        id: 'n-gbath-water',
        system: 'water',
        kind: 'water',
        label: '盥洗区/次卫给水',
        room: '次卫',
        x: 562,
        y: 548,
        side: 'bottom',
      },

      // —— 餐厅 & 冰箱专线 & 右墙开关 ——
      {
        id: 'n-fridge',
        system: 'strong',
        kind: 'fridge',
        label: '冰箱独立不断电专线',
        room: '餐厅',
        x: 550,
        y: 600,
        side: 'top',
        circuitGroup: 'dining-fridge',
      },
      {
        id: 'n-dining-bar',
        system: 'strong',
        kind: 'socket',
        label: '餐边柜强电插座',
        room: '餐厅',
        x: 702,
        y: 600,
        side: 'top',
        circuitGroup: 'dining-fridge',
      },
      {
        id: 'n-dining-sw',
        system: 'strong',
        kind: 'switch',
        label: '餐厅玄关智能双开',
        room: '餐厅',
        x: 794,
        y: 758,
        side: 'right',
        circuitGroup: 'dining-sw',
      },

      // —— 客厅（沙发侧强电 + 阳台洗烘 + 电视墙红蓝并排底盒）——
      {
        id: 'n-liv-sofa-l',
        system: 'strong',
        kind: 'socket',
        label: '客厅沙发左插座',
        room: '客厅',
        x: 102,
        y: 602,
        side: 'top',
        circuitGroup: 'living-sofa',
      },
      {
        id: 'n-liv-sofa-r',
        system: 'strong',
        kind: 'socket',
        label: '客厅沙发右插座',
        room: '客厅',
        x: 146,
        y: 602,
        side: 'top',
        circuitGroup: 'living-sofa',
      },
      {
        id: 'n-liv-washer',
        system: 'strong',
        kind: 'socket',
        label: '阳台洗烘一体机专线',
        room: '客厅',
        x: 146,
        y: 902,
        side: 'bottom',
        circuitGroup: 'living-tv-power',
      },
      {
        id: 'n-liv-tv-r1',
        system: 'strong',
        kind: 'socket',
        label: '客厅电视墙强电 1',
        room: '客厅',
        x: 266,
        y: 902,
        side: 'bottom',
        circuitGroup: 'living-tv-power',
      },
      {
        id: 'n-liv-tv-r2',
        system: 'strong',
        kind: 'socket',
        label: '客厅电视墙强电 2',
        room: '客厅',
        x: 294,
        y: 902,
        side: 'bottom',
        circuitGroup: 'living-tv-power',
      },
      {
        id: 'n-liv-tv-b1',
        system: 'weak',
        kind: 'network',
        label: '电视墙 IPTV 网口',
        room: '客厅',
        x: 326,
        y: 902,
        side: 'bottom',
      },
      {
        id: 'n-liv-tv-b2',
        system: 'weak',
        kind: 'network',
        label: '电视墙千兆 AP/主机',
        room: '客厅',
        x: 350,
        y: 902,
        side: 'bottom',
      },
      {
        id: 'n-liv-tv-b3',
        system: 'weak',
        kind: 'hdmi',
        label: '电视墙影音弱电预埋',
        room: '客厅',
        x: 374,
        y: 902,
        side: 'bottom',
      },
      {
        id: 'n-balcony-water',
        system: 'water',
        kind: 'water',
        label: '阳台洗烘冷水管',
        room: '客厅',
        x: 112,
        y: 892,
        side: 'bottom',
      },

      // —— 厨房（4㎡ 独立厨房强电专线 + 水槽给水）——
      {
        id: 'n-kit-sink',
        system: 'strong',
        kind: 'kitchen',
        label: '厨房水槽净水/厨余',
        room: '厨房',
        x: 412,
        y: 976,
        side: 'left',
        circuitGroup: 'kitchen-power',
      },
      {
        id: 'n-kit-c1',
        system: 'strong',
        kind: 'kitchen',
        label: '厨房操作台小家电 1',
        room: '厨房',
        x: 468,
        y: 1054,
        side: 'bottom',
        circuitGroup: 'kitchen-power',
      },
      {
        id: 'n-kit-c2',
        system: 'strong',
        kind: 'kitchen',
        label: '厨房操作台小家电 2',
        room: '厨房',
        x: 506,
        y: 1054,
        side: 'bottom',
        circuitGroup: 'kitchen-power',
      },
      {
        id: 'n-kit-stove',
        system: 'strong',
        kind: 'kitchen',
        label: '烟机/蒸烤箱 4㎡ 专线',
        room: '厨房',
        x: 582,
        y: 1054,
        side: 'bottom',
        circuitGroup: 'kitchen-power',
      },
      {
        id: 'n-kit-water',
        system: 'water',
        kind: 'water',
        label: '厨房冷热主给水点',
        room: '厨房',
        x: 428,
        y: 944,
        side: 'left',
      },
    ],
  }
}

const WALL_SIDE_CYCLE: readonly WallSide[] = ['top', 'right', 'bottom', 'left']

/** 顺时针旋转贴墙底盒朝向（贴上墙 → 贴右墙 → 贴下墙 → 贴左墙；居中点位切为贴上墙） */
export function rotateWallSide(side: WallSide): WallSide {
  const idx = WALL_SIDE_CYCLE.indexOf(side)
  return idx >= 0 ? WALL_SIDE_CYCLE[(idx + 1) % WALL_SIDE_CYCLE.length]! : 'top'
}

/**
 * 按底图真实像素宽高动态计算 SVG 画布尺寸（长边锚定 longEdge，严禁硬性钳制导致比例失真留白）。
 */
export function computeBackdropCanvasSize(
  imageWidth: number,
  imageHeight: number,
  longEdge = 1080,
): { width: number; height: number } {
  const safeW = Number.isFinite(imageWidth) && imageWidth > 0 ? imageWidth : 1200
  const safeH = Number.isFinite(imageHeight) && imageHeight > 0 ? imageHeight : 900
  if (safeW >= safeH) {
    return {
      width: longEdge,
      height: Math.max(120, Math.round((longEdge * safeH) / safeW)),
    }
  }
  return {
    width: Math.max(120, Math.round((longEdge * safeW) / safeH)),
    height: longEdge,
  }
}

/**
 * 计算底图按真实宽高比等比内接在画布内的精确矩形（与 SVG xMidYMid meet 几何完全一致），
 * 确保任意宽高比下 `<image>` 渲染区域与点位坐标系 1:1 锁死，误差 < 0.05px。
 */
export function computeImageFitRect(
  canvasWidth: number,
  canvasHeight: number,
  imageWidth: number,
  imageHeight: number,
): WiringBackdropRect {
  if (!(imageWidth > 0 && imageHeight > 0) || !(canvasWidth > 0 && canvasHeight > 0)) {
    return { x: 0, y: 0, width: canvasWidth, height: canvasHeight }
  }
  const scale = Math.min(canvasWidth / imageWidth, canvasHeight / imageHeight)
  const width = Math.round(imageWidth * scale * 100) / 100
  const height = Math.round(imageHeight * scale * 100) / 100
  return {
    x: Math.round(((canvasWidth - width) / 2) * 100) / 100,
    y: Math.round(((canvasHeight - height) / 2) * 100) / 100,
    width,
    height,
  }
}

/** 将归一化底图坐标 (rx, ry) ∈ [0, 1]² 精确映射到 imageRect 内的 SVG 坐标 */
export function mapNormalizedPointToBackdrop(
  rx: number,
  ry: number,
  imageRect: WiringBackdropRect,
): Vec2 {
  const clampedRx = Math.max(0, Math.min(1, rx))
  const clampedRy = Math.max(0, Math.min(1, ry))
  return [
    Math.round((imageRect.x + clampedRx * imageRect.width) * 100) / 100,
    Math.round((imageRect.y + clampedRy * imageRect.height) * 100) / 100,
  ]
}

/** 根据墙面朝向，给出管线垂直离开贴墙半圆底盒的室内单位法向量 */
export function wallInwardNormal(side: WallSide): Vec2 {
  switch (side) {
    case 'top':
      return [0, 1]
    case 'bottom':
      return [0, -1]
    case 'left':
      return [1, 0]
    case 'right':
      return [-1, 0]
    default:
      return [0, -1]
  }
}

const dist = (a: Vec2, b: Vec2) => Math.hypot(b[0] - a[0], b[1] - a[1])

/** 清理过近重复顶点与共线冗余点，保证圆弧过渡计算数值稳定 */
export function simplifyPolyline(raw: readonly Vec2[], minSeg = 3): Vec2[] {
  const dedup: Vec2[] = []
  for (const p of raw) {
    if (!dedup.length || dist(dedup[dedup.length - 1]!, p) >= minSeg) {
      dedup.push([p[0], p[1]])
    }
  }
  if (dedup.length <= 2) return dedup
  const out: Vec2[] = [dedup[0]!]
  for (let i = 1; i < dedup.length - 1; i++) {
    const a = out[out.length - 1]!
    const b = dedup[i]!
    const c = dedup[i + 1]!
    const v1x = b[0] - a[0]
    const v1y = b[1] - a[1]
    const v2x = c[0] - b[0]
    const v2y = c[1] - b[1]
    const l1 = Math.hypot(v1x, v1y)
    const l2 = Math.hypot(v2x, v2y)
    if (l1 < minSeg || l2 < minSeg) continue
    const dot = (v1x * v2x + v1y * v2y) / (l1 * l2)
    // 接近共线（< 2°）直接合并，避免碎小折点
    if (dot > 0.9994) continue
    out.push(b)
  }
  out.push(dedup[dedup.length - 1]!)
  return out
}

/**
 * 计算折线的精确平行偏移折线（miter join + 斜接限幅），
 * 让走廊主干上 N 条红/蓝管线在直线段与斜向转弯段均严格保持等距平行、绝不重叠糊成一团。
 */
export function offsetPolyline(pts: readonly Vec2[], offset: number): Vec2[] {
  if (pts.length < 2 || Math.abs(offset) < 0.01) return pts.map((p) => [p[0], p[1]])

  const segNormals: Vec2[] = []
  for (let i = 0; i < pts.length - 1; i++) {
    const dx = pts[i + 1]![0] - pts[i]![0]
    const dy = pts[i + 1]![1] - pts[i]![1]
    const len = Math.hypot(dx, dy) || 1
    // 左手单位法向量
    segNormals.push([-dy / len, dx / len])
  }

  const result: Vec2[] = []
  // 起点
  result.push([pts[0]![0] + segNormals[0]![0] * offset, pts[0]![1] + segNormals[0]![1] * offset])

  // 中间拐点精确斜接交点
  for (let i = 1; i < pts.length - 1; i++) {
    const n1 = segNormals[i - 1]!
    const n2 = segNormals[i]!
    const p = pts[i]!
    const bx = n1[0] + n2[0]
    const by = n1[1] + n2[1]
    const bLen = Math.hypot(bx, by)
    if (bLen < 0.15) {
      result.push([p[0] + n2[0] * offset, p[1] + n2[1] * offset])
    } else {
      const ux = bx / bLen
      const uy = by / bLen
      const cosHalf = ux * n1[0] + uy * n1[1]
      const miter = Math.min(2.6, Math.max(0.5, 1 / Math.max(0.35, cosHalf)))
      result.push([p[0] + ux * offset * miter, p[1] + uy * offset * miter])
    }
  }

  // 终点
  const last = pts[pts.length - 1]!
  const ln = segNormals[segNormals.length - 1]!
  result.push([last[0] + ln[0] * offset, last[1] + ln[1] * offset])
  return result
}

/**
 * 将折线转换为带同心圆弧过渡的 SVG path（同时返回精确几何弧长与弯头数量）：
 * - 在每个折角处计算内/外圆弧半径（按 `offset` 自动做同心半径增减，令多条平行管线转弯同心贴合！）；
 * - 使用精确圆弧命令 `A r r 0 0 sweep x y`，呈现参考图级丝滑大弯效果。
 */
export function buildFilletedSvgPath(
  rawPts: readonly Vec2[],
  baseRadius: number,
  signedOffset = 0,
): { svgPath: string; lengthPx: number; bendCount: number } {
  const pts = simplifyPolyline(rawPts)
  if (pts.length === 0) return { svgPath: '', lengthPx: 0, bendCount: 0 }
  if (pts.length === 1) {
    return {
      svgPath: `M ${pts[0]![0].toFixed(1)} ${pts[0]![1].toFixed(1)}`,
      lengthPx: 0,
      bendCount: 0,
    }
  }
  if (pts.length === 2) {
    const [a, b] = pts
    return {
      svgPath: `M ${a![0].toFixed(1)} ${a![1].toFixed(1)} L ${b![0].toFixed(1)} ${b![1].toFixed(1)}`,
      lengthPx: dist(a!, b!),
      bendCount: 0,
    }
  }

  const fmt = (n: number) => n.toFixed(1)
  const cmds: string[] = [`M ${fmt(pts[0]![0])} ${fmt(pts[0]![1])}`]
  let cur: Vec2 = pts[0]!
  let totalLen = 0
  let bendCount = 0

  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1]!
    const curr = pts[i]!
    const next = pts[i + 1]!

    const d1 = dist(prev, curr)
    const d2 = dist(curr, next)
    if (d1 < 1 || d2 < 1) continue

    const u1x = (prev[0] - curr[0]) / d1
    const u1y = (prev[1] - curr[1]) / d1
    const u2x = (next[0] - curr[0]) / d2
    const u2y = (next[1] - curr[1]) / d2

    const dot = Math.max(-1, Math.min(1, u1x * u2x + u1y * u2y))
    const interiorAngle = Math.acos(dot)
    // 接近直线不画圆弧
    if (interiorAngle > Math.PI - 0.04 || interiorAngle < 0.12) {
      cmds.push(`L ${fmt(curr[0])} ${fmt(curr[1])}`)
      totalLen += dist(cur, curr)
      cur = curr
      continue
    }

    // 根据转向方向（SVG Y 轴向下：cross < 0 左转时正偏置在外圈，cross > 0 右转时负偏置在外圈）做严格同心圆弧半径补偿
    const cross =
      (curr[0] - prev[0]) * (next[1] - curr[1]) - (curr[1] - prev[1]) * (next[0] - curr[0])
    const turnSign = cross >= 0 ? 1 : -1
    const concentricR = Math.max(5, baseRadius - turnSign * signedOffset)

    const tanHalf = Math.tan(interiorAngle / 2)
    const maxTangent = Math.min(d1 * 0.46, d2 * 0.46)
    const maxR = maxTangent * tanHalf
    const r = Math.min(concentricR, maxR)

    if (r < 2.5) {
      cmds.push(`L ${fmt(curr[0])} ${fmt(curr[1])}`)
      totalLen += dist(cur, curr)
      cur = curr
      continue
    }

    const tangentLen = r / tanHalf
    const t1: Vec2 = [curr[0] + u1x * tangentLen, curr[1] + u1y * tangentLen]
    const t2: Vec2 = [curr[0] + u2x * tangentLen, curr[1] + u2y * tangentLen]
    const sweepFlag = cross > 0 ? 1 : 0
    const arcAngle = Math.PI - interiorAngle

    cmds.push(`L ${fmt(t1[0])} ${fmt(t1[1])}`)
    cmds.push(`A ${fmt(r)} ${fmt(r)} 0 0 ${sweepFlag} ${fmt(t2[0])} ${fmt(t2[1])}`)
    totalLen += dist(cur, t1) + r * arcAngle
    cur = t2
    bendCount++
  }

  const end = pts[pts.length - 1]!
  cmds.push(`L ${fmt(end[0])} ${fmt(end[1])}`)
  totalLen += dist(cur, end)
  return { svgPath: cmds.join(' '), lengthPx: totalLen, bendCount }
}

/** 正交连接两点（横平竖直工艺）：根据优先方向拆成 90° L 折线 */
function orthoBridge(a: Vec2, b: Vec2, preferHorizontalFirst: boolean): Vec2[] {
  if (Math.abs(a[0] - b[0]) < 2 || Math.abs(a[1] - b[1]) < 2) return [b]
  const mid: Vec2 = preferHorizontalFirst ? [b[0], a[1]] : [a[0], b[1]]
  return [mid, b]
}

type CircuitSpec = {
  key: string
  system: WiringSystem
  room: string
  label: string
  nodes: WiringNode[]
  /** 沿主干走到哪个拐点后分叉（-1 表示直接由箱体近端出线，如厨房/客厅底边） */
  trunkStopIndex: number
  /** 分叉排序键（决定车道由右到左的拓扑顺序，最小化交叉） */
  sortKey: number
}

function classifyBranchTrunkIndex(
  firstNode: WiringNode,
  panel: WiringPanel,
  trunk: readonly TrunkWaypoint[],
): number {
  if (trunk.length === 0) return -1
  // 厨房、玄关或就在箱体下/左近端的点位，直接近端出管更符合施工现实
  if (firstNode.y > panel.y - 105 && firstNode.x < panel.x - 10) {
    return -1
  }
  // 找到沿主干距离目标节点最近且未越过目标高度的汇流点
  let bestIdx = 0
  let bestScore = Number.POSITIVE_INFINITY
  for (let i = 0; i < trunk.length; i++) {
    const wp = trunk[i]!
    const d = Math.hypot(firstNode.x - wp.x, firstNode.y - wp.y)
    // 轻微偏好不超出目标 Y 轴太多的拐点，避免回折
    const overshoot = wp.y < firstNode.y - 90 ? 110 : 0
    const score = d + overshoot
    if (score < bestScore) {
      bestScore = score
      bestIdx = i
    }
  }
  return bestIdx
}

function buildCircuitSpecs(scene: WiringScene): CircuitSpec[] {
  const panelBySys = new Map<'strong' | 'weak', WiringPanel>()
  for (const p of scene.panels) panelBySys.set(p.system, p)
  const fallbackPanel: WiringPanel = scene.panels[0] ?? {
    id: 'panel-fallback',
    system: 'strong',
    label: '强电箱',
    x: scene.width - 68,
    y: scene.height - 96,
    side: 'right',
  }

  // 按 (system, circuitGroup ?? id) 分组，支持同室墙面底盒串接与独立专线共存
  const grouped = new Map<string, WiringNode[]>()
  for (const node of scene.nodes) {
    const key = node.circuitGroup
      ? `${node.system}:${node.circuitGroup}`
      : `${node.system}:${node.id}`
    const list = grouped.get(key)
    if (list) list.push(node)
    else grouped.set(key, [node])
  }

  const circuits: CircuitSpec[] = []
  for (const [key, rawNodes] of grouped.entries()) {
    const system = rawNodes[0]!.system
    const panel =
      system === 'weak'
        ? (panelBySys.get('weak') ?? fallbackPanel)
        : (panelBySys.get('strong') ?? fallbackPanel)

    // 同一回路内多底盒按距主干/箱体由近到远排序串接
    const trunkAnchor: Vec2 = scene.trunk[0]
      ? [scene.trunk[0].x, scene.trunk[0].y]
      : [panel.x, panel.y]
    const nodes = rawNodes
      .slice()
      .sort(
        (a, b) =>
          Math.hypot(a.x - trunkAnchor[0], a.y - trunkAnchor[1]) -
          Math.hypot(b.x - trunkAnchor[0], b.y - trunkAnchor[1]),
      )

    const primary = nodes[0]!
    const stopIdx = system === 'water' ? -1 : classifyBranchTrunkIndex(primary, panel, scene.trunk)

    // 拓扑防交叉排序（SVG Y 轴向下：主干向上走时负 offset 在左车道、正 offset 在右车道）：
    // - 左侧分支（客厅/儿童房/主卧左墙）：放最左车道（最小 sortKey），且越靠下（y 越大）越靠外侧先剥离；
    // - 正北尽头（主卫等）：居中车道；
    // - 右侧分支（餐厅/次卫/次卧）：放最右车道（最大 sortKey），且越靠下（y 越大）越靠外侧先剥离！
    const trunkRefX = stopIdx >= 0 ? scene.trunk[stopIdx]!.x : panel.x
    const dxFromTrunk = primary.x - trunkRefX
    const sortKey =
      dxFromTrunk < -25 ? -2000 - primary.y : dxFromTrunk > 25 ? 2000 + primary.y : dxFromTrunk

    const room = primary.room || '公共区域'
    const label =
      nodes.length === 1
        ? primary.label
        : `${room} · ${WIRING_SYSTEM_META[system].shortLabel}回路（${nodes.length}盒）`

    circuits.push({
      key,
      system,
      room,
      label,
      nodes,
      trunkStopIndex: stopIdx,
      sortKey,
    })
  }

  return circuits
}

/** 计算一条回路在给定模式与平行车道偏移下的完整折线点 */
function routeCircuitWaypoints(
  circuit: CircuitSpec,
  panel: WiringPanel,
  trunk: readonly TrunkWaypoint[],
  mode: WiringRouteMode,
  laneOffsetPx: number,
  directLaneIndex: number,
): Vec2[] {
  const [pnx, pny] = wallInwardNormal(panel.side)
  const panelStart: Vec2 = [panel.x, panel.y]
  const pts: Vec2[] = []

  // 给水系统：以厨房主立管为起点串联各用水点（不从强电箱出线）
  if (circuit.system === 'water') {
    const primary = circuit.nodes[0]!
    const [nx, ny] = wallInwardNormal(primary.side)
    pts.push([primary.x + nx * BOX_STUB_PX, primary.y + ny * BOX_STUB_PX], [primary.x, primary.y])
    return pts
  }

  // 1. 从强/弱电箱交错出线口水平/垂直引出，保证每条管出箱口呈同心扇形展开
  const portSpread = Math.max(-22, Math.min(22, laneOffsetPx * 0.45))
  const exitOrigin: Vec2 =
    panel.side === 'left' || panel.side === 'right'
      ? [panelStart[0], panelStart[1] + portSpread]
      : [panelStart[0] + portSpread, panelStart[1]]

  const stemClearance = 36 + Math.abs(laneOffsetPx) * 0.7
  const stemEntry: Vec2 = [exitOrigin[0] + pnx * stemClearance, exitOrigin[1] + pny * stemClearance]
  pts.push(exitOrigin)

  // 2. 近端直接走管（例如厨房专线、底部客厅电视墙弱电直连）
  if (circuit.trunkStopIndex < 0 || trunk.length === 0) {
    const first = circuit.nodes[0]!
    const isBottomBand = first.y >= panel.y - 140
    const laneYShift = (directLaneIndex - 1) * LANE_SPACING_PX

    if (isBottomBand && first.y > panel.y - 45) {
      // 厨房底端水平出箱直入厨房
      const corridorY = Math.min(panel.y - 26, first.y - 26) + laneYShift
      const kitchenTurn: Vec2 = [panel.x + pnx * (58 + directLaneIndex * 6), exitOrigin[1]]
      pts.push(kitchenTurn, [kitchenTurn[0], corridorY])
    } else {
      // 客厅底部弱电/电视墙：先向上抬一小段平行束，再水平直奔电视墙下方
      const busY = panel.y - 116 - directLaneIndex * LANE_SPACING_PX
      const busX = stemEntry[0] - directLaneIndex * LANE_SPACING_PX
      pts.push([busX, exitOrigin[1]], [busX, busY])
      const [fnx, fny] = wallInwardNormal(first.side)
      const targetApproach: Vec2 = [
        first.x + fnx * (BOX_STUB_PX + 10),
        first.y + fny * (BOX_STUB_PX + 10),
      ]
      pts.push([targetApproach[0], busY])
    }
  } else {
    // 3. 走廊主干平行成束走线：用 exact offsetPolyline 生成严格等距多车道主干！
    const rawSpine: Vec2[] = [[trunk[0]!.x, Math.max(trunk[0]!.y + 60, panel.y - 44)]]
    for (let i = 0; i <= circuit.trunkStopIndex; i++) {
      const wp = trunk[i]!
      if (mode === 'orthogonal' && rawSpine.length > 0) {
        const prev = rawSpine[rawSpine.length - 1]!
        if (Math.abs(prev[0] - wp.x) > 4 && Math.abs(prev[1] - wp.y) > 4) {
          // 横平竖直模式下主干本身严格走正交 L 形，先竖后横保持走廊干净
          rawSpine.push([prev[0], wp.y])
        }
      }
      rawSpine.push([wp.x, wp.y])
    }

    const shiftedSpine = offsetPolyline(rawSpine, laneOffsetPx)
    const spineStart = shiftedSpine[0]!
    // 箱体出线口平滑衔接主干起点（同心 L 弯）
    pts.push([spineStart[0], exitOrigin[1]], ...shiftedSpine)
  }

  // 4. 从主干末梢依次连入回路中每个贴墙半圆底盒 / 顶面居中点位（贴墙盒带垂直进盒段，顶面点直达中心）
  for (let i = 0; i < circuit.nodes.length; i++) {
    const node = circuit.nodes[i]!
    const isCenter = node.side === 'center'
    const [nx, ny] = wallInwardNormal(node.side)
    const stubDepth = isCenter ? 0 : i === 0 ? BOX_STUB_PX + 8 : BOX_STUB_PX + 14
    const approach: Vec2 = isCenter
      ? [node.x, node.y]
      : [node.x + nx * stubDepth, node.y + ny * stubDepth]
    const last = pts[pts.length - 1]!

    if (i === 0) {
      if (mode === 'orthogonal') {
        // 横平竖直：严格 90° 先竖后横（或先横后竖）直达底盒进线口
        const horizontalFirst = node.side === 'top' || node.side === 'bottom'
        pts.push(...orthoBridge(last, approach, horizontalFirst))
      } else if (isCenter) {
        pts.push(approach)
      } else {
        // 活线大弯：平滑斜向大弯切入房间，若垂直差明显则保留一段走廊纵线再顺势拐进房门
        const dx = approach[0] - last[0]
        const dy = approach[1] - last[1]
        if (
          Math.abs(dx) > 120 &&
          Math.abs(dy) > 90 &&
          (node.side === 'left' || node.side === 'right')
        ) {
          const elbowY = last[1] + dy * 0.25
          pts.push([last[0], elbowY], approach)
        } else if (
          Math.abs(dx) > 60 &&
          Math.abs(dy) > 160 &&
          (node.side === 'top' || node.side === 'bottom')
        ) {
          const midX = approach[0]
          const midY = last[1] + dy * 0.68
          pts.push([midX, midY], approach)
        } else {
          pts.push(approach)
        }
      }
      if (!isCenter) pts.push([node.x, node.y])
    } else {
      // 同回路下一底盒串接：贴墙底盒垂直退回室内一小段，顶面居中点位直接顺滑串接
      const prevNode = circuit.nodes[i - 1]!
      const prevCenter = prevNode.side === 'center'
      const [pnx2, pny2] = wallInwardNormal(prevNode.side)
      const backDepth = prevNode.side === node.side ? 42 : 34
      const retreat: Vec2 = prevCenter
        ? [prevNode.x, prevNode.y]
        : [prevNode.x + pnx2 * backDepth, prevNode.y + pny2 * backDepth]
      const nextApproach: Vec2 = isCenter
        ? [node.x, node.y]
        : [node.x + nx * backDepth, node.y + ny * backDepth]
      if (!prevCenter) pts.push(retreat)
      if (mode === 'orthogonal') {
        pts.push(
          ...orthoBridge(
            retreat,
            nextApproach,
            prevNode.side === 'top' || prevNode.side === 'bottom',
          ),
        )
      } else {
        pts.push(nextApproach)
      }
      if (!isCenter) pts.push([node.x, node.y])
    }
  }

  return simplifyPolyline(pts, 2.5)
}

/** 计算给水冷热管网络（从厨房主立管向卫浴与阳台分水） */
function routeWaterConduits(scene: WiringScene, mode: WiringRouteMode): ComputedConduit[] {
  const waterNodes = scene.nodes.filter((n) => n.system === 'water')
  if (waterNodes.length <= 1) return []
  // 选取厨房用水点或最靠下方的给水点作为总立管入口
  const riser =
    waterNodes.find((n) => n.room.includes('厨房')) ??
    waterNodes.slice().sort((a, b) => b.y - a.y)[0]!
  const targets = waterNodes.filter((n) => n.id !== riser.id)
  const baseRadius = mode === 'sweep' ? 24 : 8

  return targets.map((target, idx) => {
    const start: Vec2 = [riser.x, riser.y]
    const end: Vec2 = [target.x, target.y]
    const rawPts: Vec2[] = [start]
    if (mode === 'orthogonal') {
      rawPts.push(...orthoBridge(start, end, false))
    } else {
      const midX = scene.trunk[2]?.x ?? (start[0] + end[0]) / 2
      rawPts.push([start[0], start[1] - 32], [midX + 26 + idx * 5, target.y + 24], end)
    }
    const { svgPath, lengthPx, bendCount } = buildFilletedSvgPath(rawPts, baseRadius, idx * 4)
    const lengthMeters = Math.round(((lengthPx * scene.mmPerPx) / 1000 + 1.4) * 10) / 10
    return {
      id: `conduit-water-${target.id}`,
      system: 'water',
      circuitKey: `water:${target.id}`,
      label: `${target.room} · ${target.label}`,
      room: target.room || '卫浴/厨房',
      pipeSpec: WIRING_SYSTEM_META.water.pipeSpec,
      usesTrunk: false,
      laneIndex: idx,
      laneOffsetPx: idx * 5,
      nodeIds: [riser.id, target.id],
      waypoints: rawPts,
      svgPath,
      lengthPx,
      lengthMeters,
      wireMeters: 0,
      bendCount,
    }
  })
}

function computeSingleModeLayout(
  scene: WiringScene,
  mode: WiringRouteMode,
): { conduits: ComputedConduit[]; totals: { strong: number; weak: number; water: number } } {
  const panelBySys = new Map<'strong' | 'weak', WiringPanel>()
  for (const p of scene.panels) panelBySys.set(p.system, p)
  const strongPanel: WiringPanel = panelBySys.get('strong') ?? {
    id: 'panel-strong',
    system: 'strong',
    label: '强电箱',
    x: scene.width - 68,
    y: scene.height - 96,
    side: 'right',
  }
  const weakPanel: WiringPanel = panelBySys.get('weak') ?? {
    id: 'panel-weak',
    system: 'weak',
    label: '弱电箱',
    x: strongPanel.x,
    y: Math.max(80, strongPanel.y - 52),
    side: strongPanel.side,
  }

  const allCircuits = buildCircuitSpecs(scene).filter((c) => c.system !== 'water')
  const strongTrunk = allCircuits
    .filter((c) => c.system === 'strong' && c.trunkStopIndex >= 0)
    .sort((a, b) => a.sortKey - b.sortKey)
  const strongDirect = allCircuits
    .filter((c) => c.system === 'strong' && c.trunkStopIndex < 0)
    .sort((a, b) => a.nodes[0]!.x - b.nodes[0]!.x)
  const weakTrunk = allCircuits
    .filter((c) => c.system === 'weak' && c.trunkStopIndex >= 0)
    .sort((a, b) => a.sortKey - b.sortKey)
  const weakDirect = allCircuits
    .filter((c) => c.system === 'weak' && c.trunkStopIndex < 0)
    .sort((a, b) => a.nodes[0]!.x - b.nodes[0]!.x)

  const baseRadius = mode === 'sweep' ? SWEEP_BASE_RADIUS_PX : ORTHO_BASE_RADIUS_PX
  const conduits: ComputedConduit[] = []

  // 强电主干管束：沿主干右侧向左侧等距排布（lane 0 为最右，lane N-1 为最左）
  const strongStartOffset = -((strongTrunk.length - 1) * LANE_SPACING_PX) * 0.35
  const strongLeftMostOffset =
    strongTrunk.length > 0 ? strongStartOffset + (strongTrunk.length - 1) * LANE_SPACING_PX : 0

  const emitConduit = (
    c: CircuitSpec,
    panel: WiringPanel,
    laneIdx: number,
    laneOffset: number,
    directIdx: number,
  ) => {
    const waypoints = routeCircuitWaypoints(c, panel, scene.trunk, mode, laneOffset, directIdx)
    const { svgPath, lengthPx, bendCount } = buildFilletedSvgPath(waypoints, baseRadius, laneOffset)
    const flatMeters = (lengthPx * scene.mmPerPx) / 1000
    const verticalMeters = PANEL_DROP_METERS + c.nodes.length * VERTICAL_DROP_METERS_PER_BOX
    const lengthMeters = Math.round((flatMeters + verticalMeters) * 10) / 10
    const meta = WIRING_SYSTEM_META[c.system]
    const wireMeters = Math.round(lengthMeters * meta.wireMultiplier * 10) / 10
    conduits.push({
      id: `conduit-${c.key}`,
      system: c.system,
      circuitKey: c.key,
      label: c.label,
      room: c.room,
      pipeSpec: meta.pipeSpec,
      usesTrunk: c.trunkStopIndex >= 0 && scene.trunk.length > 0,
      laneIndex: laneIdx,
      laneOffsetPx: laneOffset,
      nodeIds: c.nodes.map((n) => n.id),
      waypoints,
      svgPath,
      lengthPx,
      lengthMeters,
      wireMeters,
      bendCount,
    })
  }

  strongTrunk.forEach((c, i) => {
    const offset = strongStartOffset + i * LANE_SPACING_PX
    emitConduit(c, strongPanel, i, offset, 0)
  })
  strongDirect.forEach((c, i) => {
    emitConduit(c, strongPanel, strongTrunk.length + i, i * LANE_SPACING_PX, i)
  })

  // 弱电主干管束：与强电最外侧车道保持 STRONG_WEAK_CLEARANCE_PX 独立安全间距！
  const weakBaseOffset = strongLeftMostOffset + STRONG_WEAK_CLEARANCE_PX
  weakTrunk.forEach((c, i) => {
    const offset = weakBaseOffset + i * LANE_SPACING_PX
    emitConduit(c, weakPanel, i, offset, 0)
  })
  weakDirect.forEach((c, i) => {
    emitConduit(c, weakPanel, weakTrunk.length + i, i * LANE_SPACING_PX, i)
  })

  // 可选给水管
  conduits.push(...routeWaterConduits(scene, mode))

  const sumBy = (sys: WiringSystem) =>
    Math.round(
      conduits.filter((c) => c.system === sys).reduce((s, c) => s + c.lengthMeters, 0) * 10,
    ) / 10

  return {
    conduits,
    totals: {
      strong: sumBy('strong'),
      weak: sumBy('weak'),
      water: sumBy('water'),
    },
  }
}

/** 计算指定布管模式下的全部平行管束路径与工程量估算（含双模式省管对比） */
export function computeWiringLayout(
  scene: WiringScene,
  mode: WiringRouteMode,
): ComputedWiringLayout {
  const current = computeSingleModeLayout(scene, mode)
  const otherMode: WiringRouteMode = mode === 'sweep' ? 'orthogonal' : 'sweep'
  const other = computeSingleModeLayout(scene, otherMode)

  const curElec = current.totals.strong + current.totals.weak
  const otherElec = other.totals.strong + other.totals.weak
  const savedMetersVsOther = Math.round((otherElec - curElec) * 10) / 10
  const savedPercentVsOther =
    otherElec > 0.1 ? Math.round(((otherElec - curElec) / otherElec) * 1000) / 10 : 0

  const byRoomMap = new Map<string, RoomWiringSummary>()
  const ensureRoom = (name: string): RoomWiringSummary => {
    const key = name.trim() || '公共区域'
    let row = byRoomMap.get(key)
    if (!row) {
      row = {
        room: key,
        strongMeters: 0,
        weakMeters: 0,
        waterMeters: 0,
        strongBoxes: 0,
        weakBoxes: 0,
        waterPoints: 0,
        circuitIds: [],
      }
      byRoomMap.set(key, row)
    }
    return row
  }

  for (const node of scene.nodes) {
    const row = ensureRoom(node.room)
    if (node.system === 'strong') row.strongBoxes++
    else if (node.system === 'weak') row.weakBoxes++
    else row.waterPoints++
  }

  for (const c of current.conduits) {
    const row = ensureRoom(c.room)
    if (c.system === 'strong')
      row.strongMeters = Math.round((row.strongMeters + c.lengthMeters) * 10) / 10
    else if (c.system === 'weak')
      row.weakMeters = Math.round((row.weakMeters + c.lengthMeters) * 10) / 10
    else row.waterMeters = Math.round((row.waterMeters + c.lengthMeters) * 10) / 10
    if (!row.circuitIds.includes(c.id)) row.circuitIds.push(c.id)
  }

  const byRoom = [...byRoomMap.values()].sort(
    (a, b) =>
      b.strongMeters + b.weakMeters - (a.strongMeters + a.weakMeters) ||
      a.room.localeCompare(b.room, 'zh-CN'),
  )

  const sumWire = (sys: 'strong' | 'weak') =>
    Math.round(
      current.conduits.filter((c) => c.system === sys).reduce((s, c) => s + c.wireMeters, 0) * 10,
    ) / 10

  return {
    mode,
    conduits: current.conduits,
    estimate: {
      strongPipeMeters: current.totals.strong,
      weakPipeMeters: current.totals.weak,
      waterPipeMeters: current.totals.water,
      strongWireMeters: sumWire('strong'),
      weakWireMeters: sumWire('weak'),
      strongBoxCount: scene.nodes.filter((n) => n.system === 'strong').length,
      weakBoxCount: scene.nodes.filter((n) => n.system === 'weak').length,
      waterPointCount: scene.nodes.filter((n) => n.system === 'water').length,
      circuitCount: current.conduits.length,
      byRoom,
      savedMetersVsOther,
      savedPercentVsOther,
    },
  }
}

/** 将 Eevee 设备类型自动归类为水电强电红盒或弱电蓝盒 */
const WEAK_DEVICE_TYPES = new Set([
  'ap-node',
  'ceiling-ap',
  'ac-router',
  'network-panel',
  'gateway',
  'camera',
  'doorbell',
  'touch-panel',
  'speaker',
  'contact-sensor',
  'motion-sensor',
  'smoke-sensor',
  'water-sensor',
  'temp-sensor',
])

export function classifyEeveeDeviceToWiringSystem(deviceType: string): 'strong' | 'weak' {
  return WEAK_DEVICE_TYPES.has(deviceType) ? 'weak' : 'strong'
}

/** 顶面/室内居中设备类型（导入时中心点精准压在原 CAD 符号上，不做贴墙半圆偏移） */
const CEILING_DEVICE_TYPES = new Set([
  'downlight',
  'spotlight',
  'panel-light',
  'ceiling-light',
  'track-light',
  'pendant-light',
  'light-strip',
  'other-light',
  'ceiling-ap',
  'smoke-sensor',
  'motion-sensor',
  'temp-sensor',
  'speaker',
  'water-sensor',
])

/** 根据点位设备类型与在其房间包络框内的相对位置，自动推断顶面居中或贴墙半圆底盒朝向 */
function inferWallSide(
  rx: number,
  ry: number,
  area: { rx0: number; ry0: number; rx1: number; ry1: number } | undefined,
  deviceType?: string,
): WallSide {
  if (deviceType && CEILING_DEVICE_TYPES.has(deviceType)) return 'center'
  const box = area ?? { rx0: 0.05, ry0: 0.05, rx1: 0.95, ry1: 0.95 }
  const dTop = Math.abs(ry - box.ry0)
  const dBottom = Math.abs(box.ry1 - ry)
  const dLeft = Math.abs(rx - box.rx0)
  const dRight = Math.abs(box.rx1 - rx)
  const min = Math.min(dTop, dBottom, dLeft, dRight)
  if (min === dTop) return 'top'
  if (min === dBottom) return 'bottom'
  if (min === dLeft) return 'left'
  return 'right'
}

/**
 * 将 Eevee 既有项目的图纸与点位一键转换为水电布线图场景（纯只读映射，不写库）：
 * - 按图纸真实宽高比动态构建画布与 imageRect，所有导入点位严格 1:1 映射到原底图像素（误差 < 0.05px）；
 * - 灯具 / 开关 / 插座 / 空调 / 窗帘 → 强电红盒（按房间独立计数每 3 点编为一条串接回路，不跨房污染）；
 * - AP / 网关 / 摄像头 / 中控屏 / 传感器 → 弱电蓝盒（独立星型回弱电箱）；
 * - 自动将强弱电箱置于玄关（若无玄关则放在底图右下角入户位）并生成走廊主干脊柱。
 */
export function buildSceneFromEeveeProject(sheet: WiringProjectImportSheet): WiringScene {
  const srcW = sheet.width > 0 ? sheet.width : 1200
  const srcH = sheet.height > 0 ? sheet.height : 800
  const { width: canvasW, height: canvasH } = computeBackdropCanvasSize(srcW, srcH)
  const imageRect = computeImageFitRect(canvasW, canvasH, srcW, srcH)
  // 若图纸已标定 mmPerUnit（基于 sheet.width），换算到 imageRect.width 比例尺；否则默认 11.5 mm/px
  const mmPerPx =
    sheet.mmPerUnit && sheet.mmPerUnit > 0 && srcW > 0
      ? Math.round(((sheet.mmPerUnit * srcW) / imageRect.width) * 100) / 100
      : 11.5

  const areaById = new Map(sheet.areas.map((a) => [a.id, a]))
  const entrance = sheet.areas.find(
    (a) => a.areaType === 'entrance' || /玄关|入户|门厅/.test(a.name),
  )
  const [panelX, panelY] = entrance
    ? mapNormalizedPointToBackdrop(
        (entrance.rx0 + entrance.rx1) / 2,
        Math.min(0.92, Math.max(0.12, entrance.ry1 - 0.03)),
        imageRect,
      )
    : mapNormalizedPointToBackdrop(0.88, 0.86, imageRect)

  const [centerX, trunkMidY] = mapNormalizedPointToBackdrop(0.5, 0.56, imageRect)
  const [, trunkTopY] = mapNormalizedPointToBackdrop(0.5, 0.28, imageRect)
  const trunk: TrunkWaypoint[] = [
    {
      id: 'trunk-1',
      label: '玄关汇流',
      x: Math.round(panelX * 0.65 + centerX * 0.35),
      y: Math.round(panelY * 0.82 + imageRect.y + imageRect.height * 0.1),
    },
    { id: 'trunk-2', label: '走廊中段', x: Math.round(centerX), y: Math.round(trunkMidY) },
    { id: 'trunk-3', label: '走廊深处', x: Math.round(centerX), y: Math.round(trunkTopY) },
  ]

  // 每个房间独立计数强电分桶，避免跨房分桶错位
  const strongCountByRoom = new Map<string, number>()
  const nodes: WiringNode[] = sheet.points.slice(0, 120).map((p) => {
    const system = classifyEeveeDeviceToWiringSystem(p.deviceType)
    const area = p.areaId ? areaById.get(p.areaId) : undefined
    const room = p.roomName || area?.name || '公共区域'
    const [x, y] = mapNormalizedPointToBackdrop(p.rx, p.ry, imageRect)
    const side = inferWallSide(p.rx, p.ry, area, p.deviceType)
    let circuitGroup: string | undefined
    if (system === 'strong') {
      const roomIdx = strongCountByRoom.get(room) ?? 0
      strongCountByRoom.set(room, roomIdx + 1)
      circuitGroup = `${room}-strong-${Math.floor(roomIdx / 3)}`
    }
    return {
      id: `proj-${p.id}`,
      system,
      kind: p.deviceType,
      label: p.code ? `${room} · ${p.code}` : `${room}点位`,
      room,
      x,
      y,
      side,
      ...(circuitGroup ? { circuitGroup } : {}),
    }
  })

  return {
    title: `${sheet.projectName} · ${sheet.sheetName}`,
    width: canvasW,
    height: canvasH,
    imageRect,
    mmPerPx,
    floorplanKind: 'project',
    backgroundUrl: sheet.url,
    backgroundOpacity: 0.92,
    panels: [
      {
        id: 'panel-strong',
        system: 'strong',
        label: '强电箱',
        x: Math.round(panelX),
        y: Math.round(panelY),
        side: 'right',
      },
      {
        id: 'panel-weak',
        system: 'weak',
        label: '弱电箱',
        x: Math.round(panelX),
        y: Math.max(Math.round(imageRect.y + 40), Math.round(panelY - 48)),
        side: 'right',
      },
    ],
    trunk,
    nodes,
  }
}

/** 基于用户本地上传的户型底图创建干净可编辑水电画布（严格锁定底图真实宽高比，零留白偏移） */
export function buildSceneFromUploadedImage(opts: {
  name: string
  dataUrl: string
  imageWidth: number
  imageHeight: number
  referenceWidthMeters?: number
}): WiringScene {
  const srcW = opts.imageWidth > 0 ? opts.imageWidth : 1200
  const srcH = opts.imageHeight > 0 ? opts.imageHeight : 900
  const { width: canvasW, height: canvasH } = computeBackdropCanvasSize(srcW, srcH)
  const imageRect = computeImageFitRect(canvasW, canvasH, srcW, srcH)
  const widthMeters = Math.max(4, Math.min(40, opts.referenceWidthMeters ?? 11.5))
  const mmPerPx = Math.round(((widthMeters * 1000) / imageRect.width) * 100) / 100

  const [strongPanelX, strongPanelY] = mapNormalizedPointToBackdrop(0.86, 0.84, imageRect)
  const [weakPanelX, weakPanelY] = mapNormalizedPointToBackdrop(0.86, 0.77, imageRect)
  const [t1x, t1y] = mapNormalizedPointToBackdrop(0.72, 0.72, imageRect)
  const [t2x, t2y] = mapNormalizedPointToBackdrop(0.52, 0.52, imageRect)
  const [t3x, t3y] = mapNormalizedPointToBackdrop(0.5, 0.25, imageRect)
  const [s1x, s1y] = mapNormalizedPointToBackdrop(0.24, 0.24, imageRect)
  const [w1x, w1y] = mapNormalizedPointToBackdrop(0.36, 0.76, imageRect)

  return {
    title: opts.name.replace(/\.[^.]+$/, '') || '自定义户型水电布线图',
    width: canvasW,
    height: canvasH,
    imageRect,
    mmPerPx,
    floorplanKind: 'upload',
    backgroundUrl: opts.dataUrl,
    backgroundOpacity: 0.92,
    panels: [
      {
        id: 'panel-strong',
        system: 'strong',
        label: '强电箱',
        x: Math.round(strongPanelX),
        y: Math.round(strongPanelY),
        side: 'right',
      },
      {
        id: 'panel-weak',
        system: 'weak',
        label: '弱电箱',
        x: Math.round(weakPanelX),
        y: Math.round(weakPanelY),
        side: 'right',
      },
    ],
    trunk: [
      { id: 'trunk-1', label: '玄关汇流', x: Math.round(t1x), y: Math.round(t1y) },
      { id: 'trunk-2', label: '走廊中段', x: Math.round(t2x), y: Math.round(t2y) },
      { id: 'trunk-3', label: '走廊远端', x: Math.round(t3x), y: Math.round(t3y) },
    ],
    nodes: [
      {
        id: 'u-s1',
        system: 'strong',
        kind: 'socket',
        label: '主卧强电点',
        room: '主卧',
        x: s1x,
        y: s1y,
        side: 'top',
      },
      {
        id: 'u-w1',
        system: 'weak',
        kind: 'network',
        label: '客厅弱电网口',
        room: '客厅',
        x: w1x,
        y: w1y,
        side: 'bottom',
      },
    ],
  }
}
