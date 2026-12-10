import type { FloorPlanSpec } from '../core/types';

/**
 * 示范户型 3：180㎡ 双车位「人·车·家」旗舰独栋别墅样板（15200 × 19700 mm，15 房毫米级精准蓝图）
 * 严格对标 .artifacts/2026-12-11/villa-garage-audit.md 第四章 15 房布局与俄文原图：
 * 1. 玄关 7.7㎡ | 2. 客餐厨一体 44.1㎡ | 3. 门厅过厅 11.1㎡ | 4. 客卫 2.5㎡ | 5. 洗衣房 3.4㎡
 * 6. 主卫(嵌入式浴缸) 9.5㎡ | 7. 设备锅炉间 5.7㎡ | 8. 南次卧 12.5㎡ | 9. 主卧 16.2㎡
 * 10. 卧室走廊 10.0㎡ | 11. 衣帽间 3.7㎡ | 12. 北次卧 11.5㎡ | 13. 双车位车库 41.5㎡
 * 14. 入户门廊 8.0㎡ | 15. 户外防腐木露台 32.6㎡
 */
export const VILLA_GARAGE_180_PLAN: FloorPlanSpec = {
  meta: {
    id: 'villa_garage_180',
    name: '180㎡ 双车位人车家独栋别墅 · 15.2m×19.7m',
    description:
      '15 房 15200×19700mm 独栋别墅旗舰样板：含 41.5㎡ 双车位环氧车库（5890mm 电动分段式卷帘车库门 + 双流线新能源轿跑 + 双壁挂 EV 智能充电桩）、32.6㎡ 户外防腐木露台、9.5㎡ 嵌入式浴缸主卫与全生态「人·车·家」智能联动。',
    unit: 'mm',
    lightingDesignMode: 'no_main_light',
    acDesignMode: 'central',
    standards: {
      architecture: {
        ceilingHeight: 2800,
        wetAreaCeilingHeight: 2450,
        garageCeilingHeight: 2800,
        garageDoorWidth: 5890,
        garageDoorHeight: 2300,
        cutawayWallHeight: 420,
      },
    },
  },
  walls: [
    // === 外墙顺时针闭环（side:'right' 恒为室内侧，严格覆盖 15200 × 19700 mm 建筑轮廓） ===
    { id: 'W_EXT_N_WEST', start: [0, 0], end: [7400, 0], type: 'exterior', thickness: 240 },
    { id: 'W_EXT_TERRACE_W', start: [7400, 0], end: [7400, 4500], type: 'exterior', thickness: 240 },
    { id: 'W_EXT_N_LIVING', start: [7400, 4500], end: [15200, 4500], type: 'exterior', thickness: 240 },
    { id: 'W_EXT_E_LIVING', start: [15200, 4500], end: [15200, 16560], type: 'exterior', thickness: 240 },
    { id: 'W_EXT_S_KITCHEN', start: [15200, 16560], end: [10080, 16560], type: 'exterior', thickness: 240 },
    { id: 'W_EXT_S_ENTRY', start: [10080, 16560], end: [7220, 16560], type: 'exterior', thickness: 240 },
    { id: 'W_EXT_E_GARAGE_S', start: [7220, 16560], end: [7220, 19700], type: 'exterior', thickness: 240 },
    { id: 'W_EXT_S_GARAGE', start: [7220, 19700], end: [0, 19700], type: 'exterior', thickness: 240 },
    { id: 'W_EXT_W', start: [0, 19700], end: [0, 0], type: 'exterior', thickness: 240 },

    // === 卧室区与衣帽间内隔墙 ===
    { id: 'W_MASTER_E', start: [3800, 0], end: [3800, 4600], type: 'interior', thickness: 150 },
    { id: 'W_MASTER_S', start: [0, 6050], end: [3800, 6050], type: 'interior', thickness: 150 },
    { id: 'W_BEDN_S', start: [5200, 3900], end: [7400, 3900], type: 'interior', thickness: 150 },
    { id: 'W_CLOSET_W', start: [5200, 3900], end: [5200, 6500], type: 'partition', thickness: 120 },
    { id: 'W_CLOSET_S', start: [5200, 6500], end: [7400, 6500], type: 'interior', thickness: 150 },
    { id: 'W_BEDS_E', start: [4100, 6050], end: [4100, 9600], type: 'interior', thickness: 150 },
    { id: 'W_BEDS_S', start: [0, 9600], end: [4100, 9600], type: 'interior', thickness: 150 },

    // === 锅炉间、主卫、洗衣房、客卫隔墙 ===
    { id: 'W_BOILER_E', start: [2800, 9600], end: [2800, 12520], type: 'interior', thickness: 150 },
    { id: 'W_LAUNDRY_N', start: [5400, 8100], end: [7220, 8100], type: 'partition', thickness: 120 },
    { id: 'W_LAUNDRY_W', start: [5400, 8100], end: [5400, 10200], type: 'partition', thickness: 120 },
    { id: 'W_LAUNDRY_S', start: [5400, 10200], end: [7220, 10200], type: 'partition', thickness: 120 },
    { id: 'W_GBATH_W', start: [5850, 10200], end: [5850, 12520], type: 'partition', thickness: 120 },
    { id: 'W_HALL_W_MID', start: [7220, 8100], end: [7220, 12520], type: 'interior', thickness: 150 },

    // === 车库与玄关/厨房分界承重墙 ===
    { id: 'W_GARAGE_N', start: [0, 12520], end: [7220, 12520], type: 'interior', thickness: 200 },
    { id: 'W_GARAGE_E', start: [7220, 12520], end: [7220, 16560], type: 'interior', thickness: 200 },
    { id: 'W_ENTRY_E', start: [10080, 12520], end: [10080, 16560], type: 'interior', thickness: 150 },

    // === 客厅与门厅之间的半高电视景墙（对标原图独立双面电视墙） ===
    {
      id: 'W_TV_FEATURE',
      start: [9450, 6100],
      end: [9450, 8950],
      type: 'half',
      thickness: 180,
      height: 1750,
      cutawayPriority: 'never_cut',
    },
  ],
  openings: [
    // 1. 双车位 5890mm 电动分段式卷帘车库门（南外墙 W_EXT_S_GARAGE，swingSide: 'right' 向北收折入车库吊顶）
    {
      id: 'OP_GARAGE',
      wallId: 'W_EXT_S_GARAGE',
      type: 'garage_door',
      offsetAlongWall: 3610,
      width: 5890,
      height: 2300,
      swingSide: 'right',
      openAngleDeg: 0,
    },
    // 2. 入户装甲智能门（玄关南外墙 W_EXT_S_ENTRY）
    {
      id: 'D_ENTRY',
      wallId: 'W_EXT_S_ENTRY',
      type: 'entry_door',
      offsetAlongWall: 1430,
      width: 1000,
      swingSide: 'right',
      hingeAt: 'end',
      openAngleDeg: 0,
    },
    // 3. 车库通玄关内门（回家入库联动解锁）
    {
      id: 'D_GARAGE_ENTRY',
      wallId: 'W_GARAGE_E',
      type: 'interior_door',
      offsetAlongWall: 1100,
      width: 900,
      swingSide: 'left',
      hingeAt: 'start',
      openAngleDeg: 0,
    },
    // 4. 车库通锅炉设备间内门
    {
      id: 'D_GARAGE_BOILER',
      wallId: 'W_GARAGE_N',
      type: 'interior_door',
      offsetAlongWall: 1400,
      width: 850,
      swingSide: 'left',
      hingeAt: 'start',
      openAngleDeg: 0,
    },
    // 5. 室内各功能房门
    {
      id: 'D_MASTER',
      wallId: 'W_MASTER_E',
      type: 'interior_door',
      offsetAlongWall: 3900,
      width: 900,
      swingSide: 'right',
      hingeAt: 'start',
      openAngleDeg: 0,
    },
    {
      id: 'D_BEDS',
      wallId: 'W_BEDS_E',
      type: 'interior_door',
      offsetAlongWall: 900,
      width: 860,
      swingSide: 'right',
      hingeAt: 'start',
      openAngleDeg: 0,
    },
    {
      id: 'D_CLOSET',
      wallId: 'W_CLOSET_W',
      type: 'interior_door',
      offsetAlongWall: 1300,
      width: 800,
      swingSide: 'left',
      hingeAt: 'start',
      openAngleDeg: 0,
    },
    {
      id: 'D_LAUNDRY',
      wallId: 'W_LAUNDRY_N',
      type: 'interior_door',
      offsetAlongWall: 900,
      width: 780,
      swingSide: 'right',
      hingeAt: 'start',
      openAngleDeg: 0,
    },
    {
      id: 'D_GBATH',
      wallId: 'W_HALL_W_MID',
      type: 'interior_door',
      offsetAlongWall: 3250,
      width: 780,
      swingSide: 'left',
      hingeAt: 'start',
      openAngleDeg: 0,
    },
    // 6. 门厅通户外木露台落地移门
    {
      id: 'D_TERRACE',
      wallId: 'W_EXT_N_LIVING',
      type: 'sliding_door',
      offsetAlongWall: 1350,
      width: 1900,
      height: 2300,
    },

    // === 全屋观景落地窗与标准窗（按原图逐面精准配置） ===
    {
      id: 'WIN_TERRACE_LIVING',
      wallId: 'W_EXT_N_LIVING',
      type: 'floor_window',
      offsetAlongWall: 5300,
      width: 3100,
      sillHeight: 120,
      height: 2300,
    },
    {
      id: 'WIN_LIVING_E',
      wallId: 'W_EXT_E_LIVING',
      type: 'floor_window',
      offsetAlongWall: 3200,
      width: 3000,
      sillHeight: 120,
      height: 2300,
    },
    {
      id: 'WIN_DINING_E',
      wallId: 'W_EXT_E_LIVING',
      type: 'floor_window',
      offsetAlongWall: 8600,
      width: 2400,
      sillHeight: 120,
      height: 2300,
    },
    {
      id: 'WIN_KITCHEN_S',
      wallId: 'W_EXT_S_KITCHEN',
      type: 'standard_window',
      offsetAlongWall: 2560,
      width: 1600,
      sillHeight: 1000,
      height: 1350,
    },
    {
      id: 'WIN_MASTER_N',
      wallId: 'W_EXT_N_WEST',
      type: 'standard_window',
      offsetAlongWall: 1900,
      width: 1800,
      sillHeight: 650,
      height: 1750,
    },
    {
      id: 'WIN_BEDN_N',
      wallId: 'W_EXT_N_WEST',
      type: 'standard_window',
      offsetAlongWall: 5600,
      width: 1800,
      sillHeight: 650,
      height: 1750,
    },
    {
      id: 'WIN_MASTER_W',
      wallId: 'W_EXT_W',
      type: 'standard_window',
      offsetAlongWall: 14800,
      width: 1400,
      sillHeight: 850,
      height: 1550,
    },
    {
      id: 'WIN_BEDS_W',
      wallId: 'W_EXT_W',
      type: 'standard_window',
      offsetAlongWall: 11850,
      width: 1600,
      sillHeight: 700,
      height: 1700,
    },
    {
      id: 'WIN_BOILER_W',
      wallId: 'W_EXT_W',
      type: 'standard_window',
      offsetAlongWall: 8650,
      width: 1000,
      sillHeight: 1150,
      height: 1100,
    },
    {
      id: 'WIN_GARAGE_W',
      wallId: 'W_EXT_W',
      type: 'standard_window',
      offsetAlongWall: 3600,
      width: 1200,
      sillHeight: 1450,
      height: 750,
    },
  ],
  rooms: [
    // 1. 玄关 Прихожая
    {
      id: 'villa_entry',
      name: '玄关',
      type: 'entry',
      polygon: [
        [7220, 12520],
        [10080, 12520],
        [10080, 16560],
        [7220, 16560],
      ],
    },
    // 2. 客餐厨一体 Кухня-гостиная
    {
      id: 'villa_living_dining',
      name: '客餐厨一体',
      type: 'living_dining',
      polygon: [
        [9450, 4500],
        [15200, 4500],
        [15200, 16560],
        [10080, 16560],
        [10080, 12520],
        [9450, 12520],
      ],
    },
    // 3. 门厅过厅 Холл
    {
      id: 'villa_hall',
      name: '门厅过厅',
      type: 'hallway',
      polygon: [
        [7220, 4500],
        [9450, 4500],
        [9450, 12520],
        [7220, 12520],
      ],
    },
    // 4. 客卫 Санузел
    {
      id: 'villa_guest_bath',
      name: '客卫',
      type: 'bathroom',
      isWetArea: true,
      polygon: [
        [5850, 10200],
        [7220, 10200],
        [7220, 12520],
        [5850, 12520],
      ],
    },
    // 5. 洗衣房 Постирочная
    {
      id: 'villa_laundry',
      name: '洗衣房',
      type: 'laundry',
      isWetArea: true,
      polygon: [
        [5400, 8100],
        [7220, 8100],
        [7220, 10200],
        [5400, 10200],
      ],
    },
    // 6. 主卫 Ванная комната
    {
      id: 'villa_master_bath',
      name: '主卫',
      type: 'bathroom',
      isWetArea: true,
      polygon: [
        [2800, 9600],
        [4100, 9600],
        [4100, 8100],
        [5400, 8100],
        [5400, 10200],
        [5850, 10200],
        [5850, 12520],
        [2800, 12520],
      ],
    },
    // 7. 设备锅炉间 Котельная
    {
      id: 'villa_utility',
      name: '设备锅炉间',
      type: 'utility',
      isWetArea: true,
      polygon: [
        [0, 9600],
        [2800, 9600],
        [2800, 12520],
        [0, 12520],
      ],
    },
    // 8. 南次卧 Спальня
    {
      id: 'villa_bed_south',
      name: '南次卧',
      type: 'bedroom',
      polygon: [
        [0, 6050],
        [4100, 6050],
        [4100, 9600],
        [0, 9600],
      ],
    },
    // 9. 主卧 Спальня
    {
      id: 'villa_master_bed',
      name: '主卧',
      type: 'master_bedroom',
      polygon: [
        [0, 0],
        [3800, 0],
        [3800, 6050],
        [0, 6050],
      ],
    },
    // 10. 卧室走廊 Коридор
    {
      id: 'villa_corridor',
      name: '卧室走廊',
      type: 'hallway',
      polygon: [
        [3800, 3900],
        [5200, 3900],
        [5200, 6500],
        [7220, 6500],
        [7220, 8100],
        [4100, 8100],
        [4100, 6050],
        [3800, 6050],
      ],
    },
    // 11. 衣帽间 Гардероб
    {
      id: 'villa_closet',
      name: '衣帽间',
      type: 'closet',
      polygon: [
        [5200, 3900],
        [7400, 3900],
        [7400, 6500],
        [5200, 6500],
      ],
    },
    // 12. 北次卧 Спальня
    {
      id: 'villa_bed_north',
      name: '北次卧',
      type: 'bedroom',
      polygon: [
        [3800, 0],
        [7400, 0],
        [7400, 3900],
        [3800, 3900],
      ],
    },
    // 13. 双车位车库 Гараж
    {
      id: 'villa_garage',
      name: '双车位车库',
      type: 'garage',
      polygon: [
        [0, 12520],
        [7220, 12520],
        [7220, 19700],
        [0, 19700],
      ],
    },
    // 14. 入户门廊 Крыльцо
    {
      id: 'villa_porch',
      name: '入户门廊',
      type: 'porch',
      polygon: [
        [7220, 16560],
        [10080, 16560],
        [10080, 19360],
        [7220, 19360],
      ],
    },
    // 15. 户外木露台 Веранда (32.6㎡ 精确 L 型户外防腐木大露台)
    {
      id: 'villa_terrace',
      name: '户外露台',
      type: 'terrace',
      polygon: [
        [7400, 0],
        [10100, 0],
        [10100, 500],
        [15200, 500],
        [15200, 4500],
        [7400, 4500],
      ],
    },
  ],
  items: [
    // =========================================================================
    // 13. 双车位车库 · 「人·车·家」核心舞台（双流线新能源轿跑 + 双壁挂 EV 充电桩 + 安防摄像头）
    // =========================================================================
    {
      id: 'car_bay_1',
      assetId: 'car_sedan',
      label: '1号位新能源轿跑 · 冰川银白',
      roomId: 'villa_garage',
      size: { width: 1920, depth: 4820, height: 1440 },
      params: { bodyColor: '#dde3ec', chargePortSide: 'left' },
      placement: { mode: 'world', position: [2050, 15950], rotationDeg: 180 },
    },
    {
      id: 'car_bay_2',
      assetId: 'car_sedan',
      label: '2号位新能源轿跑 · 星曜深灰',
      roomId: 'villa_garage',
      size: { width: 1920, depth: 4820, height: 1440 },
      params: { bodyColor: '#3a4454', chargePortSide: 'right' },
      placement: { mode: 'world', position: [5150, 15950], rotationDeg: 180 },
    },
    {
      id: 'ev_charger_1',
      assetId: 'ev_charger_wallbox',
      label: '1号车位 11kW 智能充电桩',
      roomId: 'villa_garage',
      params: { ratedKw: 11 },
      placement: {
        mode: 'wall_attach',
        wallId: 'W_EXT_W',
        roomId: 'villa_garage',
        anchor: 'start',
        offsetAlongWall: 2550,
      },
    },
    {
      id: 'ev_charger_2',
      assetId: 'ev_charger_wallbox',
      label: '2号车位 7kW 智能充电桩',
      roomId: 'villa_garage',
      params: { ratedKw: 7 },
      placement: {
        mode: 'wall_attach',
        wallId: 'W_GARAGE_E',
        roomId: 'villa_garage',
        anchor: 'end',
        offsetAlongWall: 1450,
      },
    },
    {
      id: 'garage_cam_1',
      assetId: 'smart_camera',
      label: '车库广角安防云台',
      roomId: 'villa_garage',
      placement: {
        mode: 'wall_attach',
        wallId: 'W_GARAGE_N',
        roomId: 'villa_garage',
        anchor: 'center',
        offsetAlongWall: 0,
        elevation: 2380,
      },
    },

    // =========================================================================
    // 15. 户外木露台（32.6㎡ 防腐木甲板：6 人户外餐桌椅 + 2 把休闲扶手椅 + 圆茶几 + 景观绿植）
    // =========================================================================
    {
      id: 'terrace_dining_table',
      assetId: 'outdoor_dining_table',
      label: '户外 6 人防腐木餐桌',
      roomId: 'villa_terrace',
      size: { width: 2100, depth: 980, height: 750 },
      placement: { mode: 'world', position: [10850, 2650], rotationDeg: 0 },
    },
    {
      id: 'terrace_chair_n1',
      assetId: 'dining_chair',
      label: '露台餐椅',
      roomId: 'villa_terrace',
      placement: { mode: 'world', position: [10250, 2000], rotationDeg: 0 },
    },
    {
      id: 'terrace_chair_n2',
      assetId: 'dining_chair',
      label: '露台餐椅',
      roomId: 'villa_terrace',
      placement: { mode: 'world', position: [10850, 2000], rotationDeg: 0 },
    },
    {
      id: 'terrace_chair_n3',
      assetId: 'dining_chair',
      label: '露台餐椅',
      roomId: 'villa_terrace',
      placement: { mode: 'world', position: [11450, 2000], rotationDeg: 0 },
    },
    {
      id: 'terrace_chair_s1',
      assetId: 'dining_chair',
      label: '露台餐椅',
      roomId: 'villa_terrace',
      placement: { mode: 'world', position: [10250, 3300], rotationDeg: 180 },
    },
    {
      id: 'terrace_chair_s2',
      assetId: 'dining_chair',
      label: '露台餐椅',
      roomId: 'villa_terrace',
      placement: { mode: 'world', position: [10850, 3300], rotationDeg: 180 },
    },
    {
      id: 'terrace_chair_s3',
      assetId: 'dining_chair',
      label: '露台餐椅',
      roomId: 'villa_terrace',
      placement: { mode: 'world', position: [11450, 3300], rotationDeg: 180 },
    },
    {
      id: 'terrace_armchair_1',
      assetId: 'outdoor_armchair',
      label: '露台编藤休闲椅 1',
      roomId: 'villa_terrace',
      placement: { mode: 'world', position: [14100, 1750], rotationDeg: -42 },
    },
    {
      id: 'terrace_armchair_2',
      assetId: 'outdoor_armchair',
      label: '露台编藤休闲椅 2',
      roomId: 'villa_terrace',
      placement: { mode: 'world', position: [14100, 3350], rotationDeg: -138 },
    },
    {
      id: 'terrace_coffee_table',
      assetId: 'outdoor_table_round',
      label: '露台休闲圆茶几',
      roomId: 'villa_terrace',
      size: { width: 720, depth: 720, height: 480 },
      placement: { mode: 'world', position: [13250, 2550], rotationDeg: 0 },
    },
    {
      id: 'terrace_plant_nw',
      assetId: 'potted_plant',
      label: '露台橄榄绿植',
      roomId: 'villa_terrace',
      placement: { mode: 'world', position: [8150, 850], rotationDeg: 0 },
    },

    // =========================================================================
    // 14. 入户门廊 & 1. 玄关
    // =========================================================================
    {
      id: 'porch_doorbell',
      assetId: 'smart_doorbell',
      label: '入户可视智能门铃',
      roomId: 'villa_porch',
      placement: {
        mode: 'wall_attach',
        wallId: 'W_EXT_S_ENTRY',
        roomId: 'villa_porch',
        anchor: 'opening_latch',
        openingId: 'D_ENTRY',
        offsetAlongWall: 220,
      },
    },
    {
      id: 'entry_cabinet_main',
      assetId: 'entry_cabinet',
      label: '玄关通顶收纳柜',
      roomId: 'villa_entry',
      size: { width: 2200, depth: 420, height: 2400 },
      placement: {
        mode: 'wall_attach',
        wallId: 'W_ENTRY_E',
        roomId: 'villa_entry',
        anchor: 'center',
        offsetAlongWall: 0,
      },
    },
    {
      id: 'entry_shoe_bench',
      assetId: 'shoe_bench',
      label: '玄关软包换鞋凳',
      roomId: 'villa_entry',
      size: { width: 1050, depth: 420, height: 460 },
      placement: {
        mode: 'wall_attach',
        wallId: 'W_GARAGE_E',
        roomId: 'villa_entry',
        anchor: 'end',
        offsetAlongWall: 920,
      },
    },
    {
      id: 'entry_smart_panel',
      assetId: 'smart_panel_10',
      label: '玄关人车家中控屏',
      roomId: 'villa_entry',
      placement: {
        mode: 'wall_attach',
        wallId: 'W_GARAGE_E',
        roomId: 'villa_entry',
        anchor: 'opening_latch',
        openingId: 'D_GARAGE_ENTRY',
        offsetAlongWall: 240,
      },
    },

    // =========================================================================
    // 2. 客餐厨一体（44.1㎡：大 L 型转角沙发 + 圆形茶几 + 半高电视墙 + 6 人餐桌 + L 型厨房）
    // =========================================================================
    {
      id: 'living_rug',
      assetId: 'rug_rect',
      label: '客厅编织大地毯',
      roomId: 'villa_living_dining',
      size: { width: 2800, depth: 3600, height: 14 },
      placement: { mode: 'world', position: [12450, 7650], rotationDeg: 0 },
    },
    {
      id: 'living_sofa',
      assetId: 'sofa_l_shape',
      label: '客厅宽幅 L 型转角沙发',
      roomId: 'villa_living_dining',
      size: { width: 3200, depth: 1750, height: 780 },
      placement: { mode: 'world', position: [14880, 7650], rotationDeg: -90 },
    },
    {
      id: 'living_coffee_table',
      assetId: 'coffee_table_round_set',
      label: '客厅双拼圆形岩板茶几',
      roomId: 'villa_living_dining',
      placement: { mode: 'world', position: [11850, 7600], rotationDeg: 0 },
    },
    {
      id: 'living_tv_console',
      assetId: 'tv_console',
      label: '悬空胡桃木电视柜',
      roomId: 'villa_living_dining',
      size: { width: 2200, depth: 420, height: 420 },
      placement: {
        mode: 'wall_attach',
        wallId: 'W_TV_FEATURE',
        roomId: 'villa_living_dining',
        anchor: 'center',
      },
    },
    {
      id: 'living_tv_wall',
      assetId: 'tv_wall',
      label: '客厅 85 寸智能巨幕屏',
      roomId: 'villa_living_dining',
      size: { width: 1850, depth: 55, height: 1050 },
      placement: {
        mode: 'wall_attach',
        wallId: 'W_TV_FEATURE',
        roomId: 'villa_living_dining',
        anchor: 'center',
        elevation: 1080,
      },
    },
    {
      id: 'living_air_purifier',
      assetId: 'air_purifier',
      label: '客厅智能空气净化器',
      roomId: 'villa_living_dining',
      placement: { mode: 'world', position: [10450, 5200], rotationDeg: 0 },
    },
    {
      id: 'living_dining_table',
      assetId: 'dining_table',
      label: '餐厅 6 人岩板长餐桌',
      roomId: 'villa_living_dining',
      size: { width: 1050, depth: 1950, height: 750 },
      placement: { mode: 'world', position: [13100, 12600], rotationDeg: 0 },
    },
    {
      id: 'dining_chair_w1',
      assetId: 'dining_chair',
      label: '餐椅',
      roomId: 'villa_living_dining',
      placement: { mode: 'world', position: [12350, 12150], rotationDeg: 90 },
    },
    {
      id: 'dining_chair_w2',
      assetId: 'dining_chair',
      label: '餐椅',
      roomId: 'villa_living_dining',
      placement: { mode: 'world', position: [12350, 13050], rotationDeg: 90 },
    },
    {
      id: 'dining_chair_e1',
      assetId: 'dining_chair',
      label: '餐椅',
      roomId: 'villa_living_dining',
      placement: { mode: 'world', position: [13850, 12150], rotationDeg: -90 },
    },
    {
      id: 'dining_chair_e2',
      assetId: 'dining_chair',
      label: '餐椅',
      roomId: 'villa_living_dining',
      placement: { mode: 'world', position: [13850, 13050], rotationDeg: -90 },
    },
    // L 型厨房（沿玄关东墙与厨房南墙）
    {
      id: 'kitchen_fridge',
      assetId: 'fridge_double',
      label: '双开门智能冰箱',
      roomId: 'villa_living_dining',
      size: { width: 920, depth: 660, height: 1920 },
      placement: {
        mode: 'wall_attach',
        wallId: 'W_ENTRY_E',
        roomId: 'villa_living_dining',
        anchor: 'start',
        offsetAlongWall: 600,
      },
    },
    {
      id: 'kitchen_stove',
      assetId: 'kitchen_stove_cabinet',
      label: '电磁炉灶台柜',
      roomId: 'villa_living_dining',
      size: { width: 1200, depth: 600, height: 850 },
      placement: {
        mode: 'wall_attach',
        wallId: 'W_ENTRY_E',
        roomId: 'villa_living_dining',
        anchor: 'start',
        offsetAlongWall: 1950,
      },
    },
    {
      id: 'kitchen_hood',
      assetId: 'range_hood',
      label: '智能抽油烟机',
      roomId: 'villa_living_dining',
      placement: {
        mode: 'wall_attach',
        wallId: 'W_ENTRY_E',
        roomId: 'villa_living_dining',
        anchor: 'start',
        offsetAlongWall: 1950,
      },
    },
    {
      id: 'kitchen_sink',
      assetId: 'kitchen_sink_cabinet',
      label: '窗下双槽水槽柜',
      roomId: 'villa_living_dining',
      size: { width: 1600, depth: 600, height: 850 },
      placement: {
        mode: 'wall_attach',
        wallId: 'W_EXT_S_KITCHEN',
        roomId: 'villa_living_dining',
        anchor: 'center',
        offsetAlongWall: 0,
      },
    },

    // =========================================================================
    // 6. 主卫（9.5㎡：嵌入式长浴缸 + 浴室柜 + 马桶）
    // =========================================================================
    {
      id: 'mbath_bathtub',
      assetId: 'bathtub',
      label: '主卫嵌入式豪华浴缸',
      roomId: 'villa_master_bath',
      size: { width: 1850, depth: 860, height: 580 },
      params: { style: 'alcove' },
      placement: { mode: 'world', position: [5180, 11320], rotationDeg: 90 },
    },
    {
      id: 'mbath_vanity',
      assetId: 'bathroom_vanity',
      label: '主卫双镜岩板浴室柜',
      roomId: 'villa_master_bath',
      size: { width: 1200, depth: 500, height: 830 },
      placement: {
        mode: 'wall_attach',
        wallId: 'W_GARAGE_N',
        roomId: 'villa_master_bath',
        anchor: 'start',
        offsetAlongWall: 3750,
      },
    },
    {
      id: 'mbath_toilet',
      assetId: 'toilet_standard',
      label: '主卫智能马桶',
      roomId: 'villa_master_bath',
      placement: {
        mode: 'wall_attach',
        wallId: 'W_BOILER_E',
        roomId: 'villa_master_bath',
        anchor: 'start',
        offsetAlongWall: 920,
      },
    },

    // =========================================================================
    // 4. 客卫 & 5. 洗衣房 & 7. 设备锅炉间
    // =========================================================================
    {
      id: 'gbath_toilet',
      assetId: 'toilet_standard',
      label: '客卫智能马桶',
      roomId: 'villa_guest_bath',
      placement: {
        mode: 'wall_attach',
        wallId: 'W_GARAGE_N',
        roomId: 'villa_guest_bath',
        anchor: 'end',
        offsetAlongWall: 650,
      },
    },
    {
      id: 'laundry_washer',
      assetId: 'washer_dryer',
      label: '洗衣房热泵洗烘一体机',
      roomId: 'villa_laundry',
      placement: {
        mode: 'wall_attach',
        wallId: 'W_LAUNDRY_S',
        roomId: 'villa_laundry',
        anchor: 'center',
        offsetAlongWall: 0,
      },
    },
    {
      id: 'utility_boiler',
      assetId: 'wall_boiler',
      label: '设备间冷凝采暖壁挂锅炉',
      roomId: 'villa_utility',
      placement: {
        mode: 'wall_attach',
        wallId: 'W_BEDS_S',
        roomId: 'villa_utility',
        anchor: 'start',
        offsetAlongWall: 1450,
      },
    },
    {
      id: 'utility_sink',
      assetId: 'bathroom_vanity',
      label: '设备间家政洗手盆',
      roomId: 'villa_utility',
      size: { width: 720, depth: 460, height: 830 },
      placement: {
        mode: 'wall_attach',
        wallId: 'W_EXT_W',
        roomId: 'villa_utility',
        anchor: 'start',
        offsetAlongWall: 8650,
      },
    },

    // =========================================================================
    // 9. 主卧 & 8. 南次卧 & 12. 北次卧 & 11. 衣帽间 & 3. 门厅网络
    // =========================================================================
    {
      id: 'master_bed',
      assetId: 'bed_double',
      label: '主卧 1.8m 软包大床',
      roomId: 'villa_master_bed',
      size: { width: 1850, depth: 2150, height: 1050 },
      placement: {
        mode: 'wall_attach',
        wallId: 'W_EXT_W',
        roomId: 'villa_master_bed',
        anchor: 'end',
        offsetAlongWall: 2250,
      },
    },
    {
      id: 'master_nightstand_n',
      assetId: 'nightstand',
      label: '主卧床头柜',
      roomId: 'villa_master_bed',
      placement: {
        mode: 'relative_to',
        targetItemId: 'master_bed',
        relation: 'left',
        gap: 60,
      },
    },
    {
      id: 'master_desk',
      assetId: 'desk_study',
      label: '主卧临窗书桌',
      roomId: 'villa_master_bed',
      size: { width: 1200, depth: 560, height: 750 },
      placement: {
        mode: 'wall_attach',
        wallId: 'W_EXT_W',
        roomId: 'villa_master_bed',
        anchor: 'end',
        offsetAlongWall: 4750,
      },
    },
    {
      id: 'master_wardrobe',
      assetId: 'wardrobe',
      label: '主卧嵌入式衣柜',
      roomId: 'villa_master_bed',
      size: { width: 2200, depth: 580, height: 2400 },
      placement: {
        mode: 'wall_attach',
        wallId: 'W_MASTER_S',
        roomId: 'villa_master_bed',
        anchor: 'center',
      },
    },
    {
      id: 'beds_bed',
      assetId: 'bed_double',
      label: '南次卧双人床',
      roomId: 'villa_bed_south',
      size: { width: 1600, depth: 2050, height: 980 },
      placement: {
        mode: 'wall_attach',
        wallId: 'W_BEDS_S',
        roomId: 'villa_bed_south',
        anchor: 'start',
        offsetAlongWall: 2050,
      },
    },
    {
      id: 'bedn_bed',
      assetId: 'bed_double',
      label: '北次卧双人床',
      roomId: 'villa_bed_north',
      size: { width: 1650, depth: 2050, height: 980 },
      placement: {
        mode: 'wall_attach',
        wallId: 'W_EXT_TERRACE_W',
        roomId: 'villa_bed_north',
        anchor: 'start',
        offsetAlongWall: 1950,
      },
    },
    {
      id: 'closet_wardrobe',
      assetId: 'wardrobe',
      label: '步入式衣帽间通顶衣柜',
      roomId: 'villa_closet',
      size: { width: 1800, depth: 550, height: 2400 },
      placement: {
        mode: 'wall_attach',
        wallId: 'W_EXT_TERRACE_W',
        roomId: 'villa_closet',
        anchor: 'end',
        offsetAlongWall: 0,
        wallGap: 0,
      },
    },
    {
      id: 'hall_wifi_ap',
      assetId: 'wifi_ceiling_ap',
      label: '门厅吸顶 Wi-Fi 7 AP',
      roomId: 'villa_hall',
      placement: { mode: 'world', position: [8350, 8200], rotationDeg: 0 },
    },
  ],
};
