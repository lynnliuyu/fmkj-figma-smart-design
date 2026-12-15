import type {
  SampleFloorplanSpec,
  SampleFurnitureItem,
  WallSide,
  WiringNode,
  WiringScene,
  WiringSystem,
} from './wiring-planner'

const parseNums = <T>(raw: string, map: (nums: number[]) => T): T[] =>
  raw
    .trim()
    .split('\n')
    .flatMap((line) =>
      line
        .split(';')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((seg) => map(seg.split(/\s+/).map(Number))),
    )

const WALLS_SPEC = `
46 46 576 18; 604 46 18 162; 604 190 210 18; 796 190 18 884
392 1056 422 18; 392 904 18 170; 184 904 226 18; 46 904 156 14; 46 46 16 872
374 46 14 162; 374 194 122 14; 526 194 96 14
46 344 364 14; 396 294 14 64; 396 344 14 256; 96 584 314 16; 96 524 14 76
500 208 14 140; 500 422 314 14; 500 422 14 218; 646 436 12 148; 500 584 314 14
176 860 16 62; 400 904 294 14
`
const WINDOWS_SPEC =
  '62 112 62 294; 62 416 62 536; 62 632 62 860; 438 55 562 55; 796 248 796 390; 448 1065 620 1065'
const DOORS_SPEC =
  '492 208 58 0 90; 410 292 62 270 360; 514 350 64 0 90; 646 500 54 180 270; 396 510 62 90 180; 796 960 66 180 270'

const FURNITURE_SPEC = `
rect 174 68 148 176; rect 132 68 38 38; rect 326 68 38 38; wardrobe 64 292 312 48; rect 64 122 38 98 梳妆台
rect 392 68 72 42; toilet 478 68 36 52; shower 528 68 72 118
wardrobe 516 212 54 132; rect 604 212 124 168; rect 750 248 42 144 收纳柜
rect 164 362 136 174; rect 64 398 44 102 书桌; wardrobe 344 362 48 160
rect 516 528 112 48; toilet 668 514 36 52; shower 722 482 70 96
rect 118 604 266 72; circle 280 744 30; circle 322 758 22; rect 224 868 158 32; rect 72 840 88 58 洗烘一体机
rect 522 706 132 72; rect 516 602 68 50 冰箱
rect 414 922 44 128; rect 458 1008 204 44; stove 544 1014 72 32; wardrobe 634 922 58 86 收纳柜
`
const ROOM_LABELS_SPEC =
  '主卧 238 260; 主卫 492 156; 次卧 668 396; 儿童房 224 552; 盥洗区 576 484; 次卫 734 468; 客厅 264 816; 餐厅 524 744; 厨房 536 964; 玄关 744 892'

/** 经典三室两厅两卫矢量建筑平面底图（860 × 1120，复刻参考图建筑比例与洁具家具标注） */
export const SAMPLE_FLOORPLAN_SPEC: SampleFloorplanSpec = {
  width: 860,
  height: 1120,
  floorBounds: { x: 46, y: 46, w: 768, h: 1028 },
  walls: parseNums(WALLS_SPEC, ([x, y, w, h]) => ({ x, y, w, h })),
  windows: parseNums(WINDOWS_SPEC, ([x1, y1, x2, y2]) => ({ x1, y1, x2, y2 })),
  doors: parseNums(DOORS_SPEC, ([x, y, r, startDeg, endDeg]) => ({ x, y, r, startDeg, endDeg })),
  furniture: FURNITURE_SPEC.trim()
    .split('\n')
    .flatMap((line) =>
      line
        .split(';')
        .map((s) => s.trim())
        .filter(Boolean)
        .map((seg): SampleFurnitureItem => {
          const [kind, a, b, c, d, label] = seg.split(/\s+/)
          if (kind === 'circle') return { kind, x: Number(a), y: Number(b), r: Number(c) }
          const rectItem = {
            kind: kind as 'rect' | 'wardrobe' | 'toilet' | 'shower' | 'stove',
            x: Number(a),
            y: Number(b),
            w: Number(c),
            h: Number(d),
          }
          return label ? { ...rectItem, label } : rectItem
        }),
    ),
  roomLabels: ROOM_LABELS_SPEC.split(';').map((seg) => {
    const [name, x, y] = seg.trim().split(/\s+/)
    return { name, x: Number(x), y: Number(y) }
  }),
}

const SAMPLE_NODES_TABLE = `
n-mb-bed-l|strong|socket|主卧左床头插座|主卧|152|66|top|mb-power
n-mb-bed-r|strong|socket|主卧右床头插座|主卧|344|66|top|mb-power
n-mb-vanity-1|strong|socket|主卧梳妆台插座|主卧|64|178|left|mb-vanity
n-mb-vanity-2|strong|ac|主卧空调/电视强电|主卧|64|214|left|mb-vanity
n-mb-net|weak|network|主卧六类网口|主卧|64|246|left
n-mbath-1|strong|socket|主卫镜柜/吹风机|主卫|390|98|left|mbath-power
n-mbath-2|strong|socket|主卫智能马桶专线|主卫|526|66|top|mbath-power
n-mbath-water|water|water|主卫台盆/花洒给水|主卫|428|82|top
n-sb-1|strong|socket|次卧入口开关|次卧|716|420|bottom|sb-power
n-sb-2|strong|socket|次卧床头插座|次卧|598|210|top|sb-power
n-kid-bed-l|strong|socket|儿童房左床头|儿童房|156|360|top|kid-power
n-kid-bed-r|strong|socket|儿童房右床头|儿童房|318|360|top|kid-power
n-kid-desk|strong|socket|儿童房书桌强电|儿童房|64|438|left|kid-desk
n-kid-net|weak|network|儿童房书桌网口|儿童房|64|484|left
n-gbath-1|strong|socket|盥洗区镜前插座|次卫|516|530|left|gbath-power
n-gbath-2|strong|socket|次卫马桶/风暖专线|次卫|572|582|bottom|gbath-power
n-gbath-water|water|water|盥洗区/次卫给水|次卫|562|548|bottom
n-fridge|strong|fridge|冰箱独立不断电专线|餐厅|550|600|top|dining-fridge
n-dining-bar|strong|socket|餐边柜强电插座|餐厅|702|600|top|dining-fridge
n-dining-sw|strong|switch|餐厅玄关智能双开|餐厅|794|758|right|dining-sw
n-liv-sofa-l|strong|socket|客厅沙发左插座|客厅|102|602|top|living-sofa
n-liv-sofa-r|strong|socket|客厅沙发右插座|客厅|146|602|top|living-sofa
n-liv-washer|strong|socket|阳台洗烘一体机专线|客厅|146|902|bottom|living-tv-power
n-liv-tv-r1|strong|socket|客厅电视墙强电 1|客厅|266|902|bottom|living-tv-power
n-liv-tv-r2|strong|socket|客厅电视墙强电 2|客厅|294|902|bottom|living-tv-power
n-liv-tv-b1|weak|network|电视墙 IPTV 网口|客厅|326|902|bottom
n-liv-tv-b2|weak|network|电视墙千兆 AP/主机|客厅|350|902|bottom
n-liv-tv-b3|weak|hdmi|电视墙影音弱电预埋|客厅|374|902|bottom
n-balcony-water|water|water|阳台洗烘冷水管|客厅|112|892|bottom
n-kit-sink|strong|kitchen|厨房水槽净水/厨余|厨房|412|976|left|kitchen-power
n-kit-c1|strong|kitchen|厨房操作台小家电 1|厨房|468|1054|bottom|kitchen-power
n-kit-c2|strong|kitchen|厨房操作台小家电 2|厨房|506|1054|bottom|kitchen-power
n-kit-stove|strong|kitchen|烟机/蒸烤箱 4㎡ 专线|厨房|582|1054|bottom|kitchen-power
n-kit-water|water|water|厨房冷热主给水点|厨房|428|944|left
`.trim()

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
    nodes: SAMPLE_NODES_TABLE.split('\n').map((line) => {
      const [id, system, kind, label, room, x, y, side, circuitGroup] = line.split('|')
      const base = {
        id,
        system: system as WiringSystem,
        kind: kind as WiringNode['kind'],
        label,
        room,
        x: Number(x),
        y: Number(y),
        side: side as WallSide,
      }
      return circuitGroup ? { ...base, circuitGroup } : base
    }),
  }
}
