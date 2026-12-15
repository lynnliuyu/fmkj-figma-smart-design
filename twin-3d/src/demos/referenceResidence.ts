import referenceFloorplan2dUrl from '../assets/reference-floorplan-2d.jpg';
import type { FloorPlanSpec } from '../core/types';
import { atCorner, atWorld, door, item, onWall, rect, relTo, room, wall, win } from './planHelpers';

/**
 * 示范户型 1：现代三居改善住宅（10.7m × 10.6m，依据用户提供的平面布置图 1:1 毫米级建模）
 * 涵盖：次卧、公卫、主卫、主卧套房、L型衣帽间、U型厨房、岛台一体餐厅、弧形沙发客厅、
 * 家政间、鞋帽间、玄关与时光一隅景观绿植、抬高地台多功能房，以及全套国标强弱电点位。
 */
export const REFERENCE_RESIDENCE_PLAN: FloorPlanSpec = {
  meta: {
    id: 'reference_residence_110',
    name: '参考实景户型 · 10.7m×10.6m 改善三居',
    description:
      '依据上传平面布置图按真实毫米尺寸还原：含异形外轮廓、岛台餐桌一体化、弧形沙发客厅、主卧套房、抬高地台多功能房及全屋国标强弱电点位。',
    unit: 'mm',
    lightingDesignMode: 'no_main_light',
    backdrop2d: {
      imageUrl: referenceFloorplan2dUrl,
      sourceWidth: 736,
      sourceHeight: 981,
      cropPx: { left: 0, top: 88, right: 736, bottom: 856 },
      wallBoundsPx: { west: 64, east: 679, north: 166, south: 775 },
      wallBoundsMm: { minX: 0, maxX: 10695, minY: 0, maxY: 10595 },
    },
    standards: {
      architecture: { ceilingHeight: 2800, wetAreaCeilingHeight: 2400, cutawayWallHeight: 420 },
    },
  },
  walls: [
    // 外墙（顺时针闭环，side:'right' 恒为室内侧）
    wall('W_N', 0, 0, 10695, 0, 'exterior'),
    wall('W_E', 10695, 0, 10695, 10595, 'exterior'),
    wall('W_S_MULTI', 10695, 10595, 6950, 10595, 'exterior'),
    wall('W_W_MULTI_EXT', 6950, 10595, 6950, 9150, 'exterior'),
    wall('W_S_ENTRY', 6950, 9150, 3550, 9150, 'exterior'),
    wall('W_S_CLOAK_E', 3550, 9150, 3550, 8450, 'exterior'),
    wall('W_S_CLOAK', 3550, 8450, 1550, 8450, 'exterior'),
    wall('W_S_HOME_E', 1550, 8450, 1550, 9150, 'exterior'),
    wall('W_S_HOME', 1550, 9150, 0, 9150, 'exterior'),
    wall('W_W', 0, 9150, 0, 0, 'exterior'),
    // 室内隔墙
    wall('W_BED2_E', 3230, 0, 3230, 3590, 'interior'),
    wall('W_BED2_S', 0, 3590, 3230, 3590, 'interior'),
    wall('W_PBATH_S', 3230, 2650, 4750, 2650, 'partition'),
    wall('W_PBATH_E', 4750, 0, 4750, 3600, 'interior'),
    wall('W_MBATH_S', 4750, 2150, 6750, 2150, 'partition'),
    wall('W_MBATH_E', 6750, 0, 6750, 2150, 'partition'),
    wall('W_MASTER_S', 4750, 3600, 10695, 3600, 'interior'),
    wall('W_KIT_E_TOP', 3230, 3590, 3230, 4550, 'interior'),
    wall('W_KIT_S', 0, 6750, 3550, 6750, 'interior'),
    wall('W_HOME_DIV', 1620, 6750, 1620, 7700, 'partition'),
    wall('W_TV_DIV', 6950, 7150, 10050, 7150, 'interior', { thickness: 180, height: 2680, cutawayPriority: 'never_cut' }),
    wall('W_MULTI_W', 6950, 7150, 6950, 9150, 'interior'),
  ],
  openings: [
    door('D_ENTRY', 'W_S_ENTRY', 'entry_door', 2650, 1000, { swingSide: 'right', hingeAt: 'end', openAngleDeg: 0 }),
    door('D_BED2', 'W_BED2_E', 'interior_door', 3115, 780, { swingSide: 'right', hingeAt: 'start', openAngleDeg: 0 }),
    door('D_PBATH', 'W_PBATH_S', 'interior_door', 820, 780, { swingSide: 'left', hingeAt: 'end', openAngleDeg: 0 }),
    door('D_MBATH', 'W_MBATH_S', 'interior_door', 1420, 760, { swingSide: 'left', hingeAt: 'end', openAngleDeg: 0 }),
    door('D_MASTER', 'W_MASTER_S', 'interior_door', 1450, 900, { swingSide: 'left', hingeAt: 'start', openAngleDeg: 0 }),
    door('D_MULTI', 'W_MULTI_W', 'archway', 1200, 1050),
    win('WIN_PBATH', 'W_N', 'standard_window', 3990, 920, 1150, 1100),
    win('WIN_MBATH', 'W_N', 'standard_window', 5750, 1000, 1150, 1100),
    win('WIN_MASTER', 'W_E', 'bay_window', 1720, 2065, 500, 1850),
    win('WIN_LIVING', 'W_E', 'floor_window', 5560, 2710, 120, 2280),
    win('WIN_MULTI', 'W_E', 'standard_window', 9120, 1765, 650, 1750),
    win('WIN_HOME', 'W_W', 'standard_window', 1200, 1050, 1050, 1200),
    win('WIN_KIT', 'W_W', 'standard_window', 4030, 1485, 950, 1350),
    win('WIN_BED2', 'W_W', 'standard_window', 6950, 1485, 750, 1650),
  ],
  rooms: [
    room('bedroom_2', '次卧', 'bedroom', rect(120, 120, 3170, 3530)),
    room('public_bath', '公卫', 'bathroom', rect(3290, 120, 4690, 2590), { isWetArea: true }),
    room('master_bath', '主卫', 'bathroom', rect(4810, 120, 6690, 2090), { isWetArea: true }),
    room('master_bedroom', '主卧', 'master_bedroom', [[6810, 120], [10575, 120], [10575, 3540], [4810, 3540], [4810, 2210], [6810, 2210]]),
    room('kitchen', '厨房', 'kitchen', rect(120, 3650, 3230, 6690), { isWetArea: true }),
    room('dining_room', '餐厅', 'dining', [[3230, 2710], [4750, 2710], [4750, 3660], [6700, 3660], [6700, 7150], [3230, 7150]]),
    room('living_room', '客厅', 'living', rect(6700, 3660, 10575, 7150)),
    room('homemaking_cloak', '家政/鞋帽间', 'balcony', [[120, 6810], [3490, 6810], [3490, 8330], [1430, 8330], [1430, 9030], [120, 9030]], { isWetArea: true }),
    room('entrance_art', '玄关 · 时光一隅', 'entry', rect(3550, 7150, 6890, 9030)),
    room('multifunction_room', '多功能房', 'study', rect(7010, 7240, 10575, 10475), { floorElevationMm: 150 }),
  ],
  items: [
    // 1. 次卧
    item('bed2_bed', 'bed_single', '次卧 1.5m 床', 'bedroom_2', onWall('W_N', 'bedroom_2', 'start', 920), [1500, 2050, 1000]),
    item('bed2_nightstand', 'nightstand', '次卧床头柜', 'bedroom_2', relTo('bed2_bed', 'right', 50), [480, 420, 500]),
    item('bed2_rug', 'rug_round', '次卧圆形地毯', 'bedroom_2', atWorld(1950, 2100, 0), [1500, 1500, 14]),
    item('bed2_wardrobe_s', 'wardrobe', '次卧南侧通顶衣柜', 'bedroom_2', onWall('W_BED2_S', 'bedroom_2', 'start', 1320), [2300, 560, 2450]),
    item('bed2_wardrobe_e', 'wardrobe', '次卧东侧嵌入式衣柜', 'bedroom_2', onWall('W_BED2_E', 'bedroom_2', 'start', 1280), [2250, 500, 2450]),
    item('bed2_desk', 'desk_study', '次卧学习书桌', 'bedroom_2', onWall('W_W', 'bedroom_2', 'end', 2600), [720, 460, 750]),
    item('bed2_chair', 'dining_chair', '次卧书椅', 'bedroom_2', relTo('bed2_desk', 'front', 80, undefined, 180)),
    item('mep_bed2_bedside_switch', 'switch_single', '次卧床头智能单开开关', 'bedroom_2', onWall('W_N', 'bedroom_2', 'start', 2320)),
    item('mep_bed2_switch', 'switch_double', '次卧门口智能双开开关', 'bedroom_2', onWall('W_BED2_S', 'bedroom_2', 'start', 2660, { side: 'left' })),

    // 2. 公卫
    item('pbath_shower', 'shower_set', '公卫淋浴花洒', 'public_bath', onWall('W_BED2_E', 'public_bath', 'start', 580)),
    item('pbath_toilet', 'toilet_standard', '公卫坐便器', 'public_bath', onWall('W_BED2_E', 'public_bath', 'start', 1420)),
    item('pbath_vanity', 'bathroom_vanity', '公卫洗手台', 'public_bath', onWall('W_BED2_E', 'public_bath', 'start', 2180), [700, 460, 830]),
    item('pbath_mirror', 'mirror_cabinet', '公卫镜柜', 'public_bath', onWall('W_BED2_E', 'public_bath', 'start', 2180), [700, 150, 720]),
    item('mep_pbath_switch', 'switch_double', '公卫门口智能双开开关', 'public_bath', onWall('W_PBATH_S', undefined, 'opening_latch', undefined, { side: 'right', openingId: 'D_PBATH' })),

    // 3. 主卫
    item('mbath_shower_box', 'shower_enclosure', '主卫玻璃淋浴区', 'master_bath', atCorner('W_N', 'W_PBATH_E', 'master_bath'), [840, 920, 2100]),
    item('mbath_shower', 'shower_set', '主卫花洒套装', 'master_bath', onWall('W_PBATH_E', 'master_bath', 'start', 600)),
    item('mbath_toilet', 'toilet_standard', '主卫智能马桶', 'master_bath', onWall('W_N', 'master_bath', 'start', 5980)),
    item('mbath_vanity', 'bathroom_vanity', '主卫浴室柜', 'master_bath', onWall('W_MBATH_E', 'master_bath', 'start', 1220), [1050, 460, 830]),
    item('mbath_mirror', 'mirror_cabinet', '主卫镜柜', 'master_bath', onWall('W_MBATH_E', 'master_bath', 'start', 1220), [1050, 150, 750]),
    item('mep_mbath_switch', 'switch_single', '主卫门口智能单开开关', 'master_bath', onWall('W_MBATH_S', 'master_bath', 'opening_latch', undefined, { side: 'left', openingId: 'D_MBATH' })),

    // 4. 主卧套房
    item('master_bed', 'bed_master_king', '主卧豪华拉扣 King 大床', 'master_bedroom', onWall('W_N', 'master_bedroom', 'start', 8680), [1950, 2150, 1320]),
    item('master_ns_l', 'nightstand', '主卧右侧床头柜', 'master_bedroom', relTo('master_bed', 'right', 60), [520, 440, 500]),
    item('master_ns_r', 'nightstand', '主卧左侧床头柜', 'master_bedroom', relTo('master_bed', 'left', 60), [520, 440, 500]),
    item('master_rug', 'rug_rect', '主卧床下地毯', 'master_bedroom', atWorld(8680, 1780, 0), [2950, 2100, 14]),
    item('master_wardrobe', 'wardrobe', '主卧整墙定制玻璃展柜', 'master_bedroom', onWall('W_MASTER_S', 'master_bedroom', 'end', 1920), [3500, 600, 2500], { showcase: true }),
    item('master_closet_l', 'wardrobe_l_corner', '主卧步入式L型衣帽展柜', 'master_bedroom', atCorner('W_MASTER_S', 'W_PBATH_E', 'master_bedroom'), [1200, 1180, 2500], { wingSide: 'right', showcase: true }),
    item('mep_master_switch', 'switch_triple', '主卧入口智能三开开关', 'master_bedroom', onWall('W_MASTER_S', 'master_bedroom', 'opening_latch', undefined, { openingId: 'D_MASTER' })),
    item('mep_master_panel_4', 'smart_panel_4', '主卧 4 寸智能智慧屏', 'master_bedroom', onWall('W_MBATH_E', 'master_bedroom', 'end', 360, { side: 'left', elevation: 1350 })),
    item('mep_master_bed_switch', 'switch_single', '主卧床头智能单开开关', 'master_bedroom', onWall('W_N', 'master_bedroom', 'start', 7160)),
    item('mep_master_ac', 'ac_wall_indoor', '主卧挂机空调', 'master_bedroom', onWall('W_MBATH_E', undefined, 'center', 50, { side: 'left' })),

    // 5. 厨房（连续 U 型整体橱柜，600mm 进深 × 860mm 台面）
    item('kit_tall', 'kitchen_tall_cabinet', '厨房高柜', 'kitchen', onWall('W_BED2_S', 'kitchen', 'start', 520), [650, 600, 2200]),
    item('kit_base_n', 'kitchen_base_cabinet', '厨房北侧操作柜', 'kitchen', onWall('W_BED2_S', 'kitchen', 'start', 1449), [1200, 600, 860]),
    item('kit_fridge', 'fridge_double', '厨房双开门冰箱', 'kitchen', onWall('W_BED2_S', 'kitchen', 'start', 2503), [900, 660, 1880]),
    item('kit_sink', 'kitchen_sink_cabinet', '厨房窗下水槽柜', 'kitchen', onWall('W_W', 'kitchen', 'start', 4030), [1250, 600, 860]),
    item('kit_base_s_l', 'kitchen_base_cabinet', '厨房西南备餐柜', 'kitchen', onWall('W_KIT_S', 'kitchen', 'start', 680), [900, 600, 860]),
    item('kit_stove', 'kitchen_stove_cabinet', '厨房双灶地柜', 'kitchen', onWall('W_KIT_S', 'kitchen', 'start', 1634), [1000, 600, 860]),
    item('kit_hood', 'range_hood', '厨房抽油烟机', 'kitchen', onWall('W_KIT_S', 'kitchen', 'start', 1634), [900, 480, 650]),
    item('kit_base_s_r', 'kitchen_base_cabinet', '厨房东南操作柜', 'kitchen', onWall('W_KIT_S', 'kitchen', 'start', 2563), [850, 600, 860]),
    item('kit_wall_cab', 'kitchen_wall_cabinet', '厨房南侧吊柜', 'kitchen', onWall('W_KIT_S', 'kitchen', 'start', 2563, { elevation: 1500 }), [850, 350, 700]),
    item('mep_kit_switch', 'switch_double', '厨房智能双开开关', 'kitchen', onWall('W_KIT_S', 'kitchen', 'start', 3320, { side: 'left' })),

    // 6. 餐厅（岛台一体化）
    item('dining_island_combo', 'island_dining_combo', '水吧岛台 + 餐桌一体化', 'dining_room', atWorld(5150, 5050, 0), [2750, 900, 850]),
    item('dining_ch_n1', 'dining_chair', '餐椅 1', 'dining_room', relTo('dining_island_combo', 'back', 60, 240, 0)),
    item('dining_ch_n2', 'dining_chair', '餐椅 2', 'dining_room', relTo('dining_island_combo', 'back', 60, 840, 0)),
    item('dining_ch_s1', 'dining_chair', '餐椅 3', 'dining_room', relTo('dining_island_combo', 'front', 60, 240, 180)),
    item('dining_ch_s2', 'dining_chair', '餐椅 4', 'dining_room', relTo('dining_island_combo', 'front', 60, 840, 180)),
    item('dining_ch_bar', 'dining_chair', '岛台水吧椅', 'dining_room', relTo('dining_island_combo', 'front', 70, -860, 180)),
    item('dining_divider_cab', 'sideboard', '餐客隔断矮柜', 'dining_room', atWorld(4480, 6950, 180), [1380, 440, 820]),
    item('mep_dining_switch', 'switch_triple', '餐厅智能三开开关', 'dining_room', onWall('W_KIT_E_TOP', 'dining_room', 'center', undefined, { side: 'left' })),
    item('mep_living_panel_10', 'smart_panel_10', '客餐厅 10 寸全屋智能中控屏', 'dining_room', onWall('W_MASTER_S', 'dining_room', 'start', 620, { side: 'right', elevation: 1400 })),

    // 7. 客厅（弧形围合会客区）
    item('living_rug', 'rug_round', '客厅大尺寸地毯', 'living_room', atWorld(8450, 5450, 0), [3200, 2800, 14]),
    item('living_curved_sofa', 'sofa_curved', '客厅弧形模块化沙发', 'living_room', atWorld(9320, 4220, -34), [2450, 1050, 760]),
    item('living_coffee_set', 'coffee_table_round_set', '客厅组合子母圆茶几', 'living_room', atWorld(8320, 5620, 10), [1040, 840, 380]),
    item('living_armchair_nw', 'armchair', '休闲单椅 A', 'living_room', atWorld(7180, 4350, 52), [700, 700, 760]),
    item('living_armchair_sw', 'armchair', '休闲单椅 B', 'living_room', atWorld(6920, 5820, 114), [700, 700, 760]),
    item('living_armchair_e', 'armchair', '休闲单椅 C', 'living_room', atWorld(9960, 6100, -75), [700, 700, 760]),
    item('living_side_table', 'side_table_round', '休闲角边几', 'living_room', atWorld(7480, 6220), [400, 400, 520]),
    item('living_tv_console', 'tv_console', '客厅长条悬浮电视柜', 'living_room', onWall('W_TV_DIV', 'living_room', 'center'), [2450, 400, 420]),
    item('living_tv_wall', 'tv_wall', '客厅 75 寸壁挂电视', 'living_room', onWall('W_TV_DIV', 'living_room', 'center'), [1650, 65, 920]),
    item('living_air_purifier', 'air_purifier', '客厅智能空气净化器', 'living_room', atWorld(10240, 6820, -90)),
    item('mep_living_switch', 'switch_quad', '客厅过道智能四开情景开关', 'living_room', onWall('W_MASTER_S', 'living_room', 'start', 2280, { side: 'right' })),

    // 8. 家政间 & 鞋帽间
    item('home_washer', 'washer_dryer', '家政间洗烘一体机', 'homemaking_cloak', onWall('W_KIT_S', 'homemaking_cloak', 'start', 520)),
    item('home_sink', 'bathroom_vanity', '家政间洗衣洗手盆', 'homemaking_cloak', onWall('W_KIT_S', 'homemaking_cloak', 'start', 1200), [680, 500, 840]),
    item('mep_home_switch', 'switch_single', '家政间智能单开开关', 'homemaking_cloak', onWall('W_HOME_DIV', 'homemaking_cloak', 'start', 700, { side: 'right' })),
    item('cloak_cab_n', 'wardrobe', '鞋帽间北侧高柜', 'homemaking_cloak', onWall('W_KIT_S', 'homemaking_cloak', 'start', 2560), [1550, 520, 2450]),
    item('cloak_cab_s', 'entry_cabinet', '鞋帽间南侧鞋柜', 'homemaking_cloak', onWall('W_S_CLOAK', 'homemaking_cloak', 'center'), [1500, 360, 2400]),

    // 9. 玄关 · 时光一隅 · 室内景观
    item('entry_pedestal', 'art_pedestal', '玄关艺术端景台', 'entrance_art', atWorld(5120, 8450, 0)),
    item('art_planter', 'indoor_planter', '时光一隅室内景观树槽', 'entrance_art', atWorld(6350, 7620, 0), [920, 920, 1850]),
    item('mep_entry_switch', 'switch_quad', '入户玄关智能四开情景开关', 'entrance_art', onWall('W_S_ENTRY', 'entrance_art', 'opening_latch', undefined, { openingId: 'D_ENTRY' })),
    item('mep_dist_box', 'distribution_box', '户内强电配电箱', 'entrance_art', onWall('W_S_ENTRY', 'entrance_art', 'start', 780)),
    item('mep_weak_box', 'weak_current_box', '户内弱电信息箱', 'entrance_art', onWall('W_S_ENTRY', 'entrance_art', 'start', 780)),

    // 10. 多功能房（抬高地台 150mm）
    item('multi_desk', 'desk_study', '多功能房双人长书桌', 'multifunction_room', onWall('W_TV_DIV', 'multifunction_room', 'center'), [2450, 620, 750]),
    item('multi_chair_1', 'office_chair', '书房办公椅 A', 'multifunction_room', relTo('multi_desk', 'front', 120, -550, 180)),
    item('multi_chair_2', 'office_chair', '书房办公椅 B', 'multifunction_room', relTo('multi_desk', 'front', 120, 550, 180)),
    item('multi_storage_wall', 'wardrobe', '多功能房南墙整排玻璃展柜', 'multifunction_room', onWall('W_S_MULTI', 'multifunction_room', 'center'), [3350, 500, 2350], { showcase: true }),
    item('multi_plant', 'potted_plant', '多功能房落地绿植', 'multifunction_room', atWorld(10150, 9550)),
    item('mep_multi_panel_4', 'smart_panel_4', '多功能房 4 寸智能智慧屏', 'multifunction_room', onWall('W_MULTI_W', 'multifunction_room', 'start', 360, { side: 'left', elevation: 1350 })),
    item('mep_multi_switch', 'switch_triple', '多功能房入口智能三开开关', 'multifunction_room', onWall('W_MULTI_W', 'multifunction_room', 'end', 140, { side: 'left' })),

    // 11. 全屋高速无线漫游节点（主路由隐蔽置入弱电鞋帽高柜位，消除客厅前景 4 天线杂乱感；保留双吸顶 AP + 四面板 AP）
    item('mep_living_wifi_router', 'wifi_ac_router', '客厅旗舰 AC 主路由 / 网关', 'living_room', atWorld(2680, 7950, 0, 1680), undefined, { eeveeCoverageRadiusMm: 3800 }),
    item('mep_dining_wifi_ap', 'wifi_ceiling_ap', '客餐厅中央吸顶 Wi-Fi AP', 'dining_room', atWorld(6500, 3860, undefined, 2642), undefined, { eeveeCoverageRadiusMm: 5200 }),
    item('mep_kitchen_wifi_ap', 'wifi_ceiling_ap', '厨房与西翼过道吸顶 Wi-Fi AP', 'kitchen', atWorld(3050, 4850, undefined, 2642), undefined, { eeveeCoverageRadiusMm: 4400 }),
    item('mep_master_wifi_panel', 'wifi_ap_panel', '主卧 86 面板全屋 Wi-Fi AP', 'master_bedroom', onWall('W_MBATH_E', 'master_bedroom', 'center', -480, { side: 'left', elevation: 1150 }), undefined, { eeveeCoverageRadiusMm: 3800 }),
    item('mep_bed2_wifi_panel', 'wifi_ap_panel', '次卧 86 面板全屋 Wi-Fi AP', 'bedroom_2', onWall('W_BED2_S', 'bedroom_2', 'start', 2980, { side: 'left', elevation: 1150 }), undefined, { eeveeCoverageRadiusMm: 3800 }),
    item('mep_entry_wifi_panel', 'wifi_ap_panel', '玄关走廊 86 面板 Wi-Fi AP', 'entrance_art', onWall('W_S_ENTRY', 'entrance_art', 'start', 1480, { side: 'right', elevation: 1150 }), undefined, { eeveeCoverageRadiusMm: 3400 }),
    item('mep_multi_wifi_panel', 'wifi_ap_panel', '多功能房 86 面板全屋 Wi-Fi AP', 'multifunction_room', onWall('W_TV_DIV', 'multifunction_room', 'center', 100, { side: 'right', elevation: 1150 }), undefined, { eeveeCoverageRadiusMm: 3500 }),
  ],
};
