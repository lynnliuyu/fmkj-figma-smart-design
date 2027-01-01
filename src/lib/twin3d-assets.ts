import type { Twin3dOpeningSpec, Twin3dRoomSpec, Twin3dWallSpec } from '@/lib/twin3d-payload'

/**
 * `public/twin-3d` 全量已收集的 52 件非 MEP 独立家具 / 车辆 / 洁具 / 露台精模 GLB 清单。
 * 与 3 件由 `pointMap` 驱动的 MEP 精模（`TWIN3D_GLB_MEP_IDS`）合计共 55 件收集精模。
 */
export const TWIN3D_GLB_FURNISHING_IDS = [
  // 基础 20 件（客厅/餐厅/书房/常规卧具/绿植/家电/基础洁具）
  'sofa_curved',
  'armchair',
  'coffee_table_round_set',
  'side_table_round',
  'dining_chair',
  'bed_double',
  'nightstand',
  'desk_study',
  'office_chair',
  'potted_plant',
  'indoor_planter',
  'art_pedestal',
  'fridge_double',
  'range_hood',
  'tv_wall',
  'toilet_standard',
  'shower_set',
  'washer_dryer',
  'ac_wall_indoor',
  'air_purifier',
  // 扩充 32 件全量收集精模（多款床型/车库轿车/客厅餐厨/卧房收纳/卫浴/露台庭院）
  'bed_master_king',
  'bed_guest_minimal',
  'bed_single',
  'car_sedan',
  'sofa_l_shape',
  'sofa_3seat',
  'bathtub',
  'bathroom_vanity',
  'double_vanity',
  'mirror_cabinet',
  'dining_table',
  'dining_table_round',
  'coffee_table_rect',
  'tv_console',
  'floor_lamp',
  'bar_stool',
  'sideboard',
  'tea_table',
  'wardrobe',
  'wardrobe_l_corner',
  'dressing_table',
  'bed_bench',
  'shoe_bench',
  'entry_cabinet',
  'bookshelf',
  'outdoor_dining_table',
  'outdoor_armchair',
  'outdoor_table_round',
  'patio_lounge_chair',
  'courtyard_tree',
  'kitchen_island',
  'wall_boiler',
] as const

/** 引擎侧 3 件独立收集的 MEP 精模（仅由 `pointMap` 单源投影，严禁混入纯白模 furniture）。 */
export const TWIN3D_GLB_MEP_IDS = ['ev_charger_wallbox', 'pendant_light', 'smart_camera'] as const

/** 全量 55 件收集精模清单（52 件非 MEP 家具/车辆/洁具/露台 + 3 件 MEP 精模）。 */
export const TWIN3D_GLB_ALL_IDS = [...TWIN3D_GLB_FURNISHING_IDS, ...TWIN3D_GLB_MEP_IDS] as const

/** Issue #685: Windows 4080 Blender 5.2.3 产线新增 5 款 160㎡ 大平层高定精模家具 GLB（独立增量导出，不破坏既有 52 件模型契约）。 */
export const TWIN3D_BLENDER_FURNITURE_GLB_IDS = [
  'screen_partition',
  'bay_window_seat',
  'shared_long_desk',
  'glass_display_cabinet',
  'balcony_planter_strip',
] as const

export type Twin3dBlenderFurnitureGlbId = (typeof TWIN3D_BLENDER_FURNITURE_GLB_IDS)[number]

/** 5 款新增 160㎡ 大平层高定精模家具的精确真实尺寸（mm）与默认放置分类。 */
export const TWIN3D_BLENDER_FURNITURE_SPECS: Readonly<
  Record<
    Twin3dBlenderFurnitureGlbId,
    {
      nameZh: string
      defaultCategory: 'entry' | 'bedroom' | 'living' | 'balcony'
      placementMode: 'freestanding' | 'wall_backed'
      sizeMm: { width: number; depth: number; height: number }
    }
  >
> = {
  screen_partition: {
    nameZh: '玄关长虹玻璃艺术屏风',
    defaultCategory: 'entry',
    placementMode: 'freestanding',
    sizeMm: { width: 1200, depth: 140, height: 2400 },
  },
  bay_window_seat: {
    nameZh: '深飘窗大理石软垫台',
    defaultCategory: 'bedroom',
    placementMode: 'wall_backed',
    sizeMm: { width: 2200, depth: 900, height: 560 },
  },
  shared_long_desk: {
    nameZh: '沙发背共享学习长桌',
    defaultCategory: 'living',
    placementMode: 'freestanding',
    sizeMm: { width: 2600, depth: 720, height: 750 },
  },
  glass_display_cabinet: {
    nameZh: '铝框黑玻发光展示高柜',
    defaultCategory: 'living',
    placementMode: 'wall_backed',
    sizeMm: { width: 1200, depth: 420, height: 2350 },
  },
  balcony_planter_strip: {
    nameZh: '阳台连续石材绿植花池',
    defaultCategory: 'balcony',
    placementMode: 'wall_backed',
    sizeMm: { width: 3200, depth: 450, height: 520 },
  },
}

/** Issue #700: 按需外置目录 `/models/blender-pack/*.glb` 中开放给 AI 3D 识图直接选用的 5 款高频房间实体。 */
export const TWIN3D_EXTERNAL_BLENDER_PACK_ROOM_IDS = [
  'water_bar_island',
  'laundry_sink_cabinet',
  'oven_tall_cabinet',
  'bathroom_heater_ceiling',
  'smart_drying_rack',
] as const

export type Twin3dExternalBlenderPackRoomId = (typeof TWIN3D_EXTERNAL_BLENDER_PACK_ROOM_IDS)[number]

/** 5 款外置高频房间实体精模的真实物理尺寸（mm）与安装方式。 */
export const TWIN3D_EXTERNAL_BLENDER_PACK_SPECS: Readonly<
  Record<
    Twin3dExternalBlenderPackRoomId,
    {
      nameZh: string
      defaultCategory: 'dining' | 'balcony' | 'kitchen' | 'bathroom'
      placementMode: 'freestanding' | 'wall_backed' | 'ceiling'
      sizeMm: { width: number; depth: number; height: number }
    }
  >
> = {
  water_bar_island: {
    nameZh: '爵士白岩板水吧岛台',
    defaultCategory: 'dining',
    placementMode: 'freestanding',
    sizeMm: { width: 1600, depth: 900, height: 1109 },
  },
  laundry_sink_cabinet: {
    nameZh: '家政间一体陶瓷洗衣盆台柜',
    defaultCategory: 'balcony',
    placementMode: 'wall_backed',
    sizeMm: { width: 1000, depth: 600, height: 1198 },
  },
  oven_tall_cabinet: {
    nameZh: '深灰高光嵌入式双联蒸烤箱高柜',
    defaultCategory: 'kitchen',
    placementMode: 'wall_backed',
    sizeMm: { width: 650, depth: 600, height: 2300 },
  },
  bathroom_heater_ceiling: {
    nameZh: '极简超薄蜂窝吊顶风暖浴霸',
    defaultCategory: 'bathroom',
    placementMode: 'ceiling',
    sizeMm: { width: 600, depth: 300, height: 80 },
  },
  smart_drying_rack: {
    nameZh: '全隐藏嵌入式极简电动智能晾衣机',
    defaultCategory: 'balcony',
    placementMode: 'ceiling',
    sizeMm: { width: 1300, depth: 320, height: 120 },
  },
}

/** 按卧室角色差异化分配的 4 款收集床型精模。 */
export const TWIN3D_BED_ASSET_IDS = [
  'bed_master_king',
  'bed_double',
  'bed_guest_minimal',
  'bed_single',
] as const

export type Twin3dBedAssetId = (typeof TWIN3D_BED_ASSET_IDS)[number]

/** 仅在无固定 GLB 精模匹配时才使用的 25 件随墙拉伸/建筑/庭院泳池/大平层构件与精模资产（含 Issue #592 庭院独栋与 Issue #648 大平层资产）。 */
export const TWIN3D_PROCEDURAL_ONLY_FURNITURE_IDS = [
  'staircase_straight',
  'staircase_u_shape',
  'pergola_slatted',
  'island_dining_combo',
  'rug_rect',
  'rug_round',
  'artwork_frame',
  'kitchen_base_cabinet',
  'kitchen_sink_cabinet',
  'kitchen_stove_cabinet',
  'kitchen_wall_cabinet',
  'kitchen_tall_cabinet',
  'shower_enclosure',
  'pantry_shelving',
  'entry_steps',
  'swimming_pool',
  'garage_door_double',
  'patio_umbrella',
  'arch_column',
  'outdoor_garden_light',
  'raised_garden_bed',
  'stepping_stones',
  'elevator_door',
  'closet_island',
  'activity_table',
] as const

/**
 * `public/twin-3d` 与外置 `public/models/blender-pack` 实际支持的非 MEP 家具与高频房间实体白名单
 * （52 件基础收集 GLB + 5 件 160㎡ 大平层高定精模 GLB + 5 件外置按需房间实体 GLB + 25 件程序化建筑/橱柜/庭院/大平层构件 = 87 件）。
 * 普通强弱电设备点位由 `pointMap` 单源投影。白模可包含图纸可见的独立家电实体、卫浴吊顶浴霸、阳台晾衣机与庭院景观构件。
 */
export const SUPPORTED_TWIN3D_FURNITURE_ASSET_IDS = [
  ...TWIN3D_GLB_FURNISHING_IDS,
  ...TWIN3D_BLENDER_FURNITURE_GLB_IDS,
  ...TWIN3D_EXTERNAL_BLENDER_PACK_ROOM_IDS,
  ...TWIN3D_PROCEDURAL_ONLY_FURNITURE_IDS,
] as const

export type SupportedTwin3dFurnitureAssetId = (typeof SUPPORTED_TWIN3D_FURNITURE_ASSET_IDS)[number]

export const SUPPORTED_TWIN3D_FURNITURE_ASSET_SET = new Set<string>(
  SUPPORTED_TWIN3D_FURNITURE_ASSET_IDS,
)

export const OUTDOOR_TWIN3D_ASSET_IDS: ReadonlySet<string> = new Set([
  'courtyard_tree',
  'pergola_slatted',
  'outdoor_dining_table',
  'outdoor_armchair',
  'outdoor_table_round',
  'patio_lounge_chair',
  'entry_steps',
  'swimming_pool',
  'garage_door_double',
  'patio_umbrella',
  'arch_column',
  'outdoor_garden_light',
  'raised_garden_bed',
  'stepping_stones',
  'balcony_planter_strip',
])

export const ALLOWED_WALL_TYPES: ReadonlySet<NonNullable<Twin3dWallSpec['type']>> = new Set([
  'exterior',
  'interior',
  'partition',
  'half',
])

export const ALLOWED_OPENING_TYPES = new Set([
  'entry_door',
  'interior_door',
  'sliding_door',
  'garage_door',
  'archway',
  'standard_window',
  'bay_window',
  'floor_window',
] as const)

export const ALLOWED_ROOM_TYPES: ReadonlySet<Twin3dRoomSpec['type']> = new Set([
  'living',
  'dining',
  'living_dining',
  'bedroom',
  'master_bedroom',
  'study',
  'kitchen',
  'bathroom',
  'entry',
  'balcony',
  'hallway',
  'garage',
  'terrace',
  'porch',
  'laundry',
  'utility',
  'closet',
  'pool',
])

function expandAliasMap<T extends string>(groups: Partial<Record<T, string>>): Record<string, T> {
  const out: Record<string, T> = {}
  for (const [target, raw] of Object.entries(groups)) {
    for (const alias of (raw as string).trim().split(/\s+/)) out[alias] = target as T
  }
  return out
}

const WALL_TYPE_ALIASES = expandAliasMap<NonNullable<Twin3dWallSpec['type']>>({
  exterior: 'outer external outer_wall',
  interior: 'inner internal',
  partition: 'partition_wall',
  half: 'half_wall low_wall',
})

/** Normalizes vision wall type strings to supported `Twin3dWallSpec['type']` values. */
export function resolveTwin3dWallType(raw: unknown): NonNullable<Twin3dWallSpec['type']> {
  const key = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
  if (ALLOWED_WALL_TYPES.has(key as NonNullable<Twin3dWallSpec['type']>)) {
    return key as NonNullable<Twin3dWallSpec['type']>
  }
  return WALL_TYPE_ALIASES[key] ?? 'interior'
}

const OPENING_TYPE_ALIASES = expandAliasMap<Twin3dOpeningSpec['type']>({
  standard_window: 'window casement_window fixed_window sliding_window',
  bay_window: 'bay',
  floor_window: 'floor_to_ceiling_window french_window',
  interior_door: 'door door_opening hinged hinged_door swing_door bedroom_door bathroom_door',
  entry_door: 'main_door front_door entrance_door',
  sliding_door:
    'sliding sliding_glass_door glass_sliding_door patio_door patio_sliding_door terrace_door balcony_door balcony_sliding_door french_door french_doors glass_door puerta_corredera puerta_corrediza corredera pocket_door double_sliding_door',
  garage_door:
    'sectional_door garage_door_double double_garage_door roll_up_door roller_door garage_gate overhead_door carport_door puerta_garaje porton porton_garaje',
  archway: 'opening passage',
})

/** Maps exact or generic vision opening types (`window`, `door`, `door_opening`) to engine enum. */
export function resolveTwin3dOpeningType(raw: unknown): Twin3dOpeningSpec['type'] | null {
  const key = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
  if (!key) return null
  if (ALLOWED_OPENING_TYPES.has(key as Twin3dOpeningSpec['type'])) {
    return key as Twin3dOpeningSpec['type']
  }
  return OPENING_TYPE_ALIASES[key] ?? null
}

const MEP_EXCLUDE_RE =
  /(?:switch|dimmer|panel|sensor|gateway|hub|speaker|camera|lock|ap_node|wifi|router|curtain_motor|downlight|spotlight|strip_light|linear_light|pendant_light|ev[_ -]?charger|ev_charger_wallbox|car[_ -]?charger|wallbox|cargador|开关|筒灯|射灯|吊灯|灯带|传感器|网关|音箱|门锁|路由器|面板|充电桩)/i

const FURNITURE_ASSET_ID_ALIASES = expandAliasMap<SupportedTwin3dFurnitureAssetId>({
  // 床型别名（严禁静默丢床）
  bed_master_king:
    'king_bed bed_king king_size_bed california_king_bed master_bed master_king_bed master_suite_bed',
  bed_guest_minimal: 'guest_bed platform_bed minimal_bed',
  bed_single: 'single_bed kids_bed child_bed twin_bed bed_twin bunk_bed daybed',
  bed_double: 'double_bed queen_bed bed_queen full_bed bed_full bed',
  // 卫浴与台盆别名
  double_vanity:
    'double_sink dual_vanity dual_sink twin_vanity vanity_double double_basin bathroom_double_vanity',
  bathroom_vanity: 'single_vanity sink_vanity bathroom_sink washbasin vanity',
  toilet_standard: 'toilet wc wc_pan',
  shower_enclosure: 'shower shower_stall shower_cabin walk_in_shower',
  bathtub: 'tub soaking_tub',
  // 客厅与餐厨别名
  sofa_l_shape: 'l_sofa l_shape_sofa corner_sofa sectional_sofa sofa_sectional sofa_corner',
  sofa_3seat: 'sofa couch three_seat_sofa loveseat sofa_2seat',
  sofa_curved: 'curved_sofa arc_sofa',
  tv_console: 'tv_stand tv_cabinet media_console media_cabinet entertainment_center',
  rug_rect: 'rug area_rug carpet carpet_rect living_rug',
  rug_round: 'round_rug circular_rug',
  coffee_table_rect: 'coffee_table center_table',
  coffee_table_round_set: 'round_coffee_table',
  dining_table: 'dining_table_rect rect_dining_table kitchen_table',
  dining_table_round: 'round_dining_table',
  island_dining_combo:
    'dining_island dining_island_combo island_dining island_dining_table dining_table_with_island dining_with_island island_with_dining kitchen_island_dining 餐岛一体 餐岛一体桌 餐岛一体化 岛台餐桌 岛台餐桌一体 岛台餐桌一体化 餐厅带岛台 餐厅岛台 岛台带餐桌 中岛餐桌 水吧岛台餐桌 餐岛',
  // Issue #685: 160㎡ 大平层 5 款高定精模家具确定性别名
  screen_partition:
    'art_screen entry_screen fluted_glass_screen fluted_glass_partition glass_screen glass_partition room_divider 玄关艺术屏风 玄关屏风 长虹玻璃隔断 长虹玻璃屏风 长虹玻璃艺术屏风 艺术屏风 透光玻璃屏风',
  bay_window_seat:
    'bay_window_bench bay_window_nook window_seat window_bench 深飘窗 飘窗台 飘窗软垫 飘窗卡座 嵌入式飘窗 大理石飘窗台',
  shared_long_desk:
    'sofa_back_desk long_study_desk shared_study_desk shared_desk double_study_desk 沙发背共享学习长桌 共享学习长桌 沙发背长桌 多人书桌 双人学习长桌 共享书桌',
  glass_display_cabinet:
    'display_cabinet showcase_cabinet glass_showcase glass_showcase_cabinet wine_display_cabinet wine_cabinet figurine_cabinet 手办展示柜 发光玻璃酒柜 发光玻璃酒柜高柜 黑玻展示高柜 铝框黑玻展示柜 玻璃展示高柜 玻璃酒柜 展示高柜',
  balcony_planter_strip:
    'balcony_planter balcony_flower_box linear_planter planter_strip planter_trough 阳台整排绿植花池 阳台绿植花池 阳台花池 阳台花槽 南向阳台花池 连续石材花池 绿植花槽',
  // Issue #700: 5 款外置按需高频房间实体确定性别名
  water_bar_island:
    'water_bar beverage_island tea_bar_island tea_bar water_bar_counter 水吧岛台 水吧台 茶水岛台 西厨水吧 净饮水吧台 爵士白岩板水吧岛台',
  laundry_sink_cabinet:
    'laundry_sink laundry_basin utility_sink utility_sink_cabinet laundry_cabinet 洗衣盆柜 家政洗衣盆 陶瓷洗衣盆 洗衣台柜 阳台洗衣柜 搓衣盆柜 家政台盆',
  oven_tall_cabinet:
    'steam_oven_cabinet double_oven_cabinet oven_cabinet appliance_tall_cabinet 蒸烤箱高柜 烤箱高柜 嵌入式蒸烤箱 双联蒸烤箱 厨电高柜 厨房电器高柜',
  bathroom_heater_ceiling:
    'bathroom_heater bath_heater ceiling_heater yuba 风暖浴霸 吊顶浴霸 蜂窝浴霸 智能浴霸 卫生间浴霸 浴霸',
  smart_drying_rack:
    'electric_drying_rack ceiling_drying_rack drying_rack clothes_drying_rack 电动晾衣机 智能晾衣机 隐藏晾衣架 嵌入式晾衣机 电动晾衣架 阳台晾衣机 晾衣机 晾衣架',
  // 大平层高频建筑构件：私梯门 / 衣帽间玻璃首饰中岛 / 多功能房圆弧长桌（Issue #648）
  elevator_door:
    'elevator private_elevator private_lift lift_door elevator_portal elevator_entrance 电梯门 私梯入户 私梯门 入户电梯 入户电梯门 电梯厅门 双开电梯门',
  closet_island:
    'wardrobe_island dressing_island jewelry_island jewelry_cabinet closet_center_island walk_in_closet_island 衣帽间中岛 衣帽间中岛柜 衣帽间岛台 首饰中岛 首饰中岛柜 首饰岛台 玻璃中岛柜 衣帽岛台 首饰柜',
  activity_table:
    'multi_purpose_table multipurpose_table family_table studio_table work_table workbench craft_table long_table conference_table meeting_table game_table 多功能桌 多功能房长桌 活动桌 活动室长桌 家庭活动桌 圆弧长桌 大长桌 手工桌 工作长桌',
  kitchen_island: 'island breakfast_island',
  bar_stool: 'barstool counter_stool',
  fridge_double: 'fridge refrigerator',
  washer_dryer: 'washer washing_machine dryer',
  nightstand: 'night_stand bedside_table bedside_cabinet',
  desk_study: 'desk work_desk writing_desk',
  wardrobe: 'closet_wardrobe built_in_wardrobe',
  // 户外、露台、泳池与庭院独栋资产别名（Issue #591 / #592）
  outdoor_dining_table:
    'outdoor_table patio_table patio_dining_table terrace_dining_table garden_dining_table outdoor_dining_set',
  outdoor_armchair:
    'outdoor_chair patio_chair terrace_chair garden_chair outdoor_dining_chair patio_armchair terrace_armchair',
  outdoor_table_round: 'patio_round_table garden_round_table bistro_table',
  patio_lounge_chair: 'sun_lounger pool_lounger lounger pool_chair deck_chair chaise_lounge sunbed',
  swimming_pool: 'pool villa_pool outdoor_pool lap_pool plunge_pool swimming_pool_rect piscina',
  garage_door_double: 'double_garage_door garage_double_door wide_garage_door two_car_garage_door',
  patio_umbrella:
    'sun_umbrella garden_umbrella pool_umbrella outdoor_umbrella terrace_umbrella parasol beach_umbrella umbrella',
  arch_column:
    'column pillar porch_column patio_column stone_column roman_column arch_pillar decorative_column',
  outdoor_garden_light:
    'garden_light garden_lamp pathway_light bollard_light landscape_light yard_light courtyard_light lawn_light',
  raised_garden_bed:
    'garden_bed flower_bed planter_bed planter_box raised_planter outdoor_planter garden_planter',
  stepping_stones:
    'garden_stones pathway_stones stepping_stone stone_path garden_path flagstone_path walkway_stones',
  pergola_slatted: 'pergola gazebo patio_pergola outdoor_pergola',
  courtyard_tree: 'tree garden_tree outdoor_tree palm_tree yard_tree',
  car_sedan: 'sedan car suv vehicle garage_car',
  pantry_shelving:
    'pantry_shelf pantry_rack pantry_cabinet storage_shelving storage_rack storage_shelf utility_shelving shelving_unit estanteria despensa_shelving',
  entry_steps:
    'porch_steps entrance_steps front_steps exterior_steps door_steps doorstep entry_stairs escalones peldanos',
})

const FURNITURE_KEYWORD_RULES: ReadonlyArray<readonly [RegExp, SupportedTwin3dFurnitureAssetId]> = [
  // Issue #685: 160㎡ 大平层 5 款高定精模家具关键词优先规则（早于通用书桌/书柜/花池/玄关柜匹配）
  [
    /(?:screen[_\s-]*partition|fluted[_\s-]*glass[_\s-]*(?:screen|partition)|(?:entry|art|glass)[_\s-]*screen|room[_\s-]*divider|长虹玻璃(?:艺术)?(?:屏风|隔断)|玄关(?:艺术)?(?:屏风|隔断)|透光(?:玻璃)?屏风|艺术屏风)/iu,
    'screen_partition',
  ],
  [
    /(?:bay[_\s-]*window[_\s-]*(?:seat|bench|nook)|window[_\s-]*(?:seat|bench|nook)|深飘窗|飘窗(?:软垫|台面?|卡座|垫)|嵌入式飘窗|大理石飘窗)/iu,
    'bay_window_seat',
  ],
  [
    /(?:shared[_\s-]*long[_\s-]*desk|sofa[_\s-]*back[_\s-]*(?:long[_\s-]*)?desk|long[_\s-]*study[_\s-]*desk|shared[_\s-]*(?:study[_\s-]*)?desk|double[_\s-]*study[_\s-]*desk|沙发背(?:共享)?(?:学习)?长?桌|共享(?:学习)?(?:长桌|书桌)|多人(?:学习)?书桌|双人(?:学习)?长?桌)/iu,
    'shared_long_desk',
  ],
  [
    /(?:glass[_\s-]*display[_\s-]*cabinet|(?:display|showcase|figurine|wine)[_\s-]*cabinet|glass[_\s-]*showcase|手办展示柜|发光(?:玻璃)?(?:酒柜|展示(?:高)?柜)|(?:铝框)?黑玻(?:发光)?展示(?:高)?柜|玻璃(?:展示(?:高)?柜|酒柜)|展示高柜|酒柜高柜)/iu,
    'glass_display_cabinet',
  ],
  [
    /(?:balcony[_\s-]*planter[_\s-]*strip|balcony[_\s-]*(?:planter|flower[_\s-]*box)|linear[_\s-]*planter|planter[_\s-]*(?:strip|trough)|阳台(?:整排|连续|石材)?(?:绿植)?花[池槽]|南向阳台(?:连续)?(?:石材)?(?:绿植)?花[池槽]|连续石材(?:绿植)?花池|整排绿植花[池槽])/iu,
    'balcony_planter_strip',
  ],
  // Issue #700: 5 款外置按需高频房间实体优先匹配（早于通用岛台/台盆/高柜/洗衣机规则；注意“水吧岛台餐桌”仍归 island_dining_combo）
  [
    /(?:water[_\s-]*bar[_\s-]*island|beverage[_\s-]*island|tea[_\s-]*bar[_\s-]*island|water[_\s-]*bar(?:[_\s-]*counter)?|(?:爵士白岩板|西厨|净饮|茶水)?水吧(?:岛)?台(?!餐桌)|茶水岛台)/iu,
    'water_bar_island',
  ],
  [
    /(?:laundry[_\s-]*sink(?:[_\s-]*cabinet)?|utility[_\s-]*sink(?:[_\s-]*cabinet)?|laundry[_\s-]*basin|(?:家政间?)?(?:一体)?(?:陶瓷)?洗衣盆(?:台?柜)?|搓衣盆(?:柜)?|洗衣台柜|阳台洗衣柜|家政台盆)/iu,
    'laundry_sink_cabinet',
  ],
  [
    /(?:oven[_\s-]*tall[_\s-]*cabinet|steam[_\s-]*oven[_\s-]*cabinet|double[_\s-]*oven[_\s-]*cabinet|built[_\s-]*in[_\s-]*oven[_\s-]*cabinet|embedded[_\s-]*oven[_\s-]*cabinet|appliance[_\s-]*tall[_\s-]*cabinet|(?:嵌入式)?(?:双联)?蒸?烤(?:箱)?高柜|嵌入式双联蒸烤箱|(?:厨房)?(?:嵌入式)?电器高柜|厨电高柜|厨房端部高柜)/iu,
    'oven_tall_cabinet',
  ],
  [
    /(?:bathroom[_\s-]*heater(?:[_\s-]*ceiling)?|bath[_\s-]*heater|ceiling[_\s-]*heater|(?:蜂窝|吊顶|智能|卫生间)?风暖浴霸|吊顶浴霸|智能浴霸|浴霸)/iu,
    'bathroom_heater_ceiling',
  ],
  [
    /(?:smart[_\s-]*drying[_\s-]*rack|electric[_\s-]*drying[_\s-]*rack|ceiling[_\s-]*drying[_\s-]*rack|clothes[_\s-]*drying[_\s-]*rack|(?:全隐藏|嵌入式|阳台)?(?:电动|智能)?晾衣[机架])/iu,
    'smart_drying_rack',
  ],
  // 泳池、双车库门与庭院专项（Issue #591 / #592）
  [/(?:swimming[_\s-]*pool|\bpool\b|piscina|游泳池|泳池|戏水池)/iu, 'swimming_pool'],
  [
    /(?:garage[_\s-]*door[_\s-]*double|double[_\s-]*garage[_\s-]*door|双车位?车库门|双车库门)/iu,
    'garage_door_double',
  ],
  [
    /(?:patio[_\s-]*umbrella|sun[_\s-]*umbrella|pool[_\s-]*umbrella|garden[_\s-]*umbrella|outdoor[_\s-]*umbrella|parasol|遮阳伞|户外伞|庭院伞|太阳伞)/iu,
    'patio_umbrella',
  ],
  [
    /(?:arch[_\s-]*column|porch[_\s-]*column|patio[_\s-]*column|stone[_\s-]*column|roman[_\s-]*column|decorative[_\s-]*column|\bcolumn\b|\bpillar\b|拱廊柱|门廊柱|罗马柱|装饰柱|廊柱|立柱)/iu,
    'arch_column',
  ],
  [
    /(?:outdoor[_\s-]*garden[_\s-]*light|garden[_\s-]*(?:light|lamp)|landscape[_\s-]*light|pathway[_\s-]*light|bollard[_\s-]*light|lawn[_\s-]*light|courtyard[_\s-]*light|庭院灯|景观灯|草坪灯|花园灯|户外庭院灯)/iu,
    'outdoor_garden_light',
  ],
  [
    /(?:raised[_\s-]*garden[_\s-]*bed|garden[_\s-]*bed|flower[_\s-]*bed|planter[_\s-]*(?:bed|box)|raised[_\s-]*planter|花坛|种植池|花池|抬高花床|户外花箱)/iu,
    'raised_garden_bed',
  ],
  [
    /(?:stepping[_\s-]*stones?|garden[_\s-]*stones?|pathway[_\s-]*stones?|flagstone[_\s-]*path|stone[_\s-]*path|walkway[_\s-]*stones?|汀步石?|庭院步石|石板小径|花园踏步石)/iu,
    'stepping_stones',
  ],
  [
    /(?:outdoor.*dining.*table|(?:patio|garden|terrace).*dining.*table|户外餐桌|庭院餐桌|露台餐桌|садов\p{L}*\s+стол)/iu,
    'outdoor_dining_table',
  ],
  [
    /(?:outdoor.*armchair|patio.*armchair|terrace.*armchair|outdoor.*dining.*chair|户外扶手椅|露台扶手椅|户外餐椅|庭院椅|садов\p{L}*\s+кресло)/iu,
    'outdoor_armchair',
  ],
  [
    /(?:entry[_\s-]*steps?|entrance[_\s-]*steps?|porch[_\s-]*steps?|front[_\s-]*steps?|exterior[_\s-]*steps?|door[_\s-]*steps?|doorstep|escalones|pelda[nñ]os|入户台阶|门廊台阶|室外台阶|门口台阶|玄关外?踏步|入户踏步|台阶)/iu,
    'entry_steps',
  ],
  [
    /(?:pantry[_\s-]*(?:shelving|shelf|shelves|rack|cabinet)|utility[_\s-]*(?:shelving|shelf|rack)|storage[_\s-]*(?:shelving|shelf|shelves|rack)|shelving[_\s-]*unit|estanter[ií]a|despensa|lavadero|储藏(?:间|室)?(?:置物架|货架|收纳架|高柜|柜)|家政(?:间)?(?:高柜|置物架|收纳柜)|杂物架|置物架|货架)/iu,
    'pantry_shelving',
  ],
  [
    /(?:staircase[_\s-]*u|u[_\s-]*shaped?.*stair|double[_\s-]*flight|u型楼梯|双跑楼梯|折返楼梯|旋转楼梯)/i,
    'staircase_u_shape',
  ],
  [/(?:staircase|stairwell|\bstairs?\b|直跑楼梯|单跑楼梯|楼梯)/i, 'staircase_straight'],
  [/(?:pergola|gazebo|trellis|廊架|凉亭|葡萄架|庭院棚架|花架)/i, 'pergola_slatted'],
  [
    /(?:courtyard[_\s-]*tree|garden[_\s-]*tree|outdoor[_\s-]*tree|\btree\b|庭院树|景观树|乔木|大树)/i,
    'courtyard_tree',
  ],
  [
    /(?:outdoor.*table|patio.*table|garden.*table|户外圆桌|庭院圆桌|露天圆桌|庭院餐桌)/i,
    'outdoor_table_round',
  ],
  [
    /(?:patio[_\s-]*lounge|sun[_\s-]*lounger|outdoor.*chair|户外躺椅|休闲躺椅|庭院躺椅|沙滩椅)/i,
    'patio_lounge_chair',
  ],
  [/\b(?:car|sedan|suv|vehicle|automobile)\b|小汽车|轿车|汽车|авто|гараж/i, 'car_sedan'],
  // 客厅、餐厅与玄关
  [/(?:tv[_\s-]*wall|tv[_\s-]*background|电视墙|电视背景)/i, 'tv_wall'],
  [/(?:tv[_\s-]*console|media[_\s-]*console|电视柜)/i, 'tv_console'],
  [/(?:floor[_\s-]*lamp|standing[_\s-]*lamp|落地灯|立式灯|钓鱼灯)/i, 'floor_lamp'],
  [/(?:curved.*sofa|弧形沙发)/i, 'sofa_curved'],
  [/(?:l[_\s-]*shape.*sofa|corner.*sofa|转角沙发|l型沙发)/i, 'sofa_l_shape'],
  [/(?:\bsofa\b|\bcouch\b|沙发|диван)/i, 'sofa_3seat'],
  [/(?:armchair|lounge[_\s-]*chair|单人沙发|休闲椅)/i, 'armchair'],
  [/(?:tea[_\s-]*table|gongfu.*tea|茶台|茶桌|功夫茶)/i, 'tea_table'],
  [
    /(?:elevator[_\s-]*door|private[_\s-]*(?:elevator|lift)|lift[_\s-]*door|电梯门|私梯(?:入户|门)?|入户电梯)/iu,
    'elevator_door',
  ],
  [
    /(?:closet[_\s-]*island|wardrobe[_\s-]*island|dressing[_\s-]*island|jewelry[_\s-]*(?:island|cabinet|counter)|衣帽间?(?:玻璃)?(?:中岛|岛台)|首饰(?:中岛|岛台|柜))/iu,
    'closet_island',
  ],
  [
    /(?:activity[_\s-]*table|multi[_\s-]*purpose[_\s-]*table|family[_\s-]*table|craft[_\s-]*table|studio[_\s-]*table|work[_\s-]*(?:table|bench)|long[_\s-]*table|多功能(?:房)?(?:大|长)?桌|活动(?:室)?(?:大|长)?桌|家庭活动桌|圆弧长桌|手工桌|大长桌|工作长桌|多用长桌)/iu,
    'activity_table',
  ],
  [/(?:coffee[_\s-]*table[_\s-]*round|圆茶几)/i, 'coffee_table_round_set'],
  [/(?:coffee[_\s-]*table|茶几)/i, 'coffee_table_rect'],
  [/(?:side[_\s-]*table|end[_\s-]*table|边几|角几)/i, 'side_table_round'],
  [/(?:bar[_\s-]*stool|high[_\s-]*stool|counter[_\s-]*stool|吧台椅|高脚凳|吧凳)/i, 'bar_stool'],
  [
    /(?:island[_\s-]*dining|dining[_\s-]*island|dining[_\s-]*(?:table[_\s-]*)?with[_\s-]*island|island[_\s-]*with[_\s-]*dining|餐岛一体|餐岛|岛台餐桌|餐厅带岛台|岛台带餐桌|中岛餐桌|餐厅中岛|水吧岛台餐桌)/iu,
    'island_dining_combo',
  ],
  [
    /(?:kitchen[_\s-]*island|bar[_\s-]*counter|breakfast[_\s-]*bar|中岛台?|岛台|吧台)/i,
    'kitchen_island',
  ],
  [
    /(?:dining[_\s-]*table[_\s-]*round|round.*dining|圆餐桌|圆形餐桌|大圆桌)/i,
    'dining_table_round',
  ],
  [/(?:dining[_\s-]*table|餐桌|(?:^|[^\p{L}])стол(?:$|[^\p{L}]))/iu, 'dining_table'],
  [/(?:dining[_\s-]*chair|餐椅)/i, 'dining_chair'],
  [/(?:shoe[_\s-]*bench|entry.*bench|换鞋凳|穿鞋凳|玄关凳|玄关长凳)/i, 'shoe_bench'],
  [/(?:entry.*cabinet|foyer.*cabinet|shoe.*cabinet|built_in.*foyer|玄关|鞋柜)/i, 'entry_cabinet'],
  [/(?:sideboard|console|餐边柜|矮柜|边柜)/i, 'sideboard'],
  [/(?:nightstand|bedside[_\s-]*table|床头柜)/i, 'nightstand'],
  [
    /(?:dressing[_\s-]*table|makeup[_\s-]*table|makeup[_\s-]*desk|vanity[_\s-]*table|梳妆台|化妆台|化妆桌)/i,
    'dressing_table',
  ],
  [/(?:bed[_\s-]*bench|床尾凳)/i, 'bed_bench'],
  [
    /(?:bed[_\s-]*master[_\s-]*king|master[_\s-]*king[_\s-]*bed|king[_\s-]*bed|master[_\s-]*bed|主卧大床|主卧床|国王床|主床)/i,
    'bed_master_king',
  ],
  [
    /(?:bed[_\s-]*guest[_\s-]*minimal|guest[_\s-]*bed|minimal[_\s-]*bed|platform[_\s-]*bed|次卧床|客房床|简约床|地台床)/i,
    'bed_guest_minimal',
  ],
  [
    /(?:single[_\s-]*bed|bed[_\s-]*single|kids?[_\s-]*bed|child(?:ren)?[_\s-]*bed|twin[_\s-]*bed|单人床|儿童床)/i,
    'bed_single',
  ],
  [/(?:\bdouble[_\s-]*bed\b|\bqueen[_\s-]*bed\b|\bbed\b|双人床|大床|кроват)/iu, 'bed_double'],
  [/(?:l[_\s-]*wardrobe|wardrobe[_\s-]*l|corner[_\s-]*wardrobe|转角衣柜)/i, 'wardrobe_l_corner'],
  [/(?:wardrobe|衣柜|衣橱|гардероб)/i, 'wardrobe'],
  [/(?:\bdesk\b|study[_\s-]*desk|writing[_\s-]*table|书桌|写字台|电脑桌)/i, 'desk_study'],
  [/(?:office[_\s-]*chair|study[_\s-]*chair|办公椅|书椅|电脑椅)/i, 'office_chair'],
  [/(?:bookshelf|bookcase|书架|书柜)/i, 'bookshelf'],
  [/(?:washer|dryer|laundry|洗衣|洗烘|стиральн|(?:^|[^\p{L}])см(?:$|[^\p{L}]))/iu, 'washer_dryer'],
  [/(?:wall[_\s-]*boiler|壁挂锅炉|壁挂炉|кот[её]л|котельн)/i, 'wall_boiler'],
  [/(?:wall.mounted.*(?:ac|air.condition)|wall.split|壁挂空调|挂机空调)/i, 'ac_wall_indoor'],
  [/(?:air[_\s-]*purifier|空气净化器)/i, 'air_purifier'],
  [/(?:fridge|refrigerator|冰箱)/i, 'fridge_double'],
  [/(?:range[_\s-]*hood|油烟机|烟机)/i, 'range_hood'],
  [/(?:sink[_\s-]*cabinet|kitchen[_\s-]*sink|水槽|洗菜盆)/i, 'kitchen_sink_cabinet'],
  [/(?:stove[_\s-]*cabinet|kitchen[_\s-]*stove|灶台|燃气灶)/i, 'kitchen_stove_cabinet'],
  [/(?:wall[_\s-]*cabinet|吊柜)/i, 'kitchen_wall_cabinet'],
  [/(?:tall[_\s-]*cabinet|高柜|电器柜)/i, 'kitchen_tall_cabinet'],
  [/(?:kitchen.*cabinet|base[_\s-]*cabinet|橱柜|厨柜)/i, 'kitchen_base_cabinet'],
  [/(?:bathtub|soaking[_\s-]*tub|\btub\b|浴缸|泡澡缸|ванна)/i, 'bathtub'],
  [/(?:double[_\s-]*vanity|double[_\s-]*sink|双盆浴室柜|双台盆|双人洗手台)/i, 'double_vanity'],
  [/(?:bathroom[_\s-]*vanity|vanity|basin|洗手台|浴室柜|台盆|盥洗)/i, 'bathroom_vanity'],
  [/(?:mirror[_\s-]*cabinet|镜柜)/i, 'mirror_cabinet'],
  [/(?:\btoilet\b|wc_pan|马桶|坐便)/i, 'toilet_standard'],
  [/(?:shower[_\s-]*enclosure|shower[_\s-]*room|淋浴房|淋浴间)/i, 'shower_enclosure'],
  [/(?:\bshower\b|花洒)/i, 'shower_set'],
  [/(?:\brug\b|carpet|地毯)/i, 'rug_rect'],
  [/(?:planter|绿植|盆栽)/i, 'potted_plant'],
]

const FURNITURE_MEP_SAFE_NOUN_RE =
  /(?:cabinet|console|vanity|table|chair|bed|sofa|pool|umbrella|column|planter|stone|elevator|lift|island|screen|partition|bay[_\s-]*window|showcase|display|desk|garden[_\s-]*light|landscape[_\s-]*light|pathway[_\s-]*light|bollard[_\s-]*light|lawn[_\s-]*light|courtyard[_\s-]*light|floor[_\s-]*lamp|柜|桌|床|沙发|泳池|伞|柱|花坛|花池|花槽|汀步|电梯|私梯|餐岛|中岛|岛台|首饰|屏风|隔断|飘窗|手办|酒柜|庭院灯|景观灯|草坪灯|落地灯)/i

export const SCREEN_PARTITION_LABEL_RE =
  /(?:screen[_\s-]*partition|fluted[_\s-]*glass[_\s-]*(?:screen|partition)|(?:entry|art|glass)[_\s-]*screen|长虹玻璃(?:艺术)?(?:屏风|隔断)|玄关(?:艺术)?(?:屏风|隔断)|透光(?:玻璃)?屏风|艺术屏风)/iu

export const BAY_WINDOW_SEAT_LABEL_RE =
  /(?:bay[_\s-]*window[_\s-]*(?:seat|bench|nook)|window[_\s-]*(?:seat|bench|nook)|深飘窗|飘窗(?:软垫|台面?|卡座|垫)|嵌入式飘窗)/iu

export const SHARED_LONG_DESK_LABEL_RE =
  /(?:shared[_\s-]*long[_\s-]*desk|sofa[_\s-]*back[_\s-]*(?:long[_\s-]*)?desk|long[_\s-]*study[_\s-]*desk|shared[_\s-]*(?:study[_\s-]*)?desk|沙发背(?:共享)?(?:学习)?长?桌|共享(?:学习)?(?:长桌|书桌)|多人(?:学习)?书桌|双人(?:学习)?长?桌)/iu

export const GLASS_DISPLAY_CABINET_LABEL_RE =
  /(?:glass[_\s-]*display[_\s-]*cabinet|(?:display|showcase|figurine|wine)[_\s-]*cabinet|手办展示柜|发光(?:玻璃)?(?:酒柜|展示(?:高)?柜)|(?:铝框)?黑玻(?:发光)?展示(?:高)?柜|玻璃(?:展示(?:高)?柜|酒柜)|展示高柜|酒柜高柜)/iu

export const BALCONY_PLANTER_LABEL_RE =
  /(?:balcony[_\s-]*planter[_\s-]*strip|balcony[_\s-]*(?:planter|flower[_\s-]*box)|linear[_\s-]*planter|阳台(?:整排|连续|石材)?(?:绿植)?花[池槽]|南向阳台(?:连续)?(?:石材)?(?:绿植)?花[池槽]|连续石材(?:绿植)?花池|整排绿植花[池槽])/iu

export const ISLAND_DINING_LABEL_RE =
  /(?:island[_\s-]*dining|dining[_\s-]*island|dining[_\s-]*(?:table[_\s-]*)?with[_\s-]*island|island[_\s-]*with[_\s-]*dining|餐岛一体|餐岛|岛台餐桌|餐厅带岛台|岛台带餐桌|中岛餐桌|餐厅中岛|水吧岛台餐桌)/iu

export const CLOSET_ISLAND_LABEL_RE =
  /(?:closet[_\s-]*island|wardrobe[_\s-]*island|dressing[_\s-]*island|jewelry[_\s-]*(?:island|cabinet|counter)|衣帽间?(?:玻璃)?(?:中岛|岛台)|首饰(?:中岛|岛台|柜))/iu

export const ACTIVITY_TABLE_LABEL_RE =
  /(?:activity[_\s-]*table|multi[_\s-]*purpose[_\s-]*table|family[_\s-]*table|craft[_\s-]*table|studio[_\s-]*table|work[_\s-]*(?:table|bench)|long[_\s-]*table|多功能(?:房)?(?:大|长)?桌|活动(?:室)?(?:大|长)?桌|家庭活动桌|圆弧长桌|手工桌|大?长桌|工作长桌|工作台|画桌|桌游桌|会议长?桌)/iu

export const STUDY_DESK_LABEL_RE =
  /(?:study[_\s-]*desk|writing[_\s-]*table|\bdesk\b|书桌|写字台|电脑桌|办公桌)/iu

export const WATER_BAR_ISLAND_LABEL_RE =
  /(?:water[_\s-]*bar[_\s-]*island|beverage[_\s-]*island|tea[_\s-]*bar[_\s-]*island|(?:爵士白岩板|西厨|净饮|茶水)?水吧(?:岛)?台(?!餐桌)|茶水岛台)/iu

export const LAUNDRY_SINK_CABINET_LABEL_RE =
  /(?:laundry[_\s-]*sink(?:[_\s-]*cabinet)?|utility[_\s-]*sink(?:[_\s-]*cabinet)?|(?:家政间?)?(?:一体)?(?:陶瓷)?洗衣盆(?:台?柜)?|搓衣盆(?:柜)?|洗衣台柜|阳台洗衣柜|家政台盆)/iu

export const OVEN_TALL_CABINET_LABEL_RE =
  /(?:oven[_\s-]*tall[_\s-]*cabinet|steam[_\s-]*oven[_\s-]*cabinet|double[_\s-]*oven[_\s-]*cabinet|built[_\s-]*in[_\s-]*oven[_\s-]*cabinet|embedded[_\s-]*oven[_\s-]*cabinet|appliance[_\s-]*tall[_\s-]*cabinet|(?:嵌入式)?(?:双联)?蒸?烤(?:箱)?高柜|嵌入式双联蒸烤箱|(?:厨房)?(?:嵌入式)?电器高柜|厨电高柜|厨房端部高柜)/iu

const REFINEMENT_RULES: ReadonlyArray<
  readonly [readonly SupportedTwin3dFurnitureAssetId[], RegExp, SupportedTwin3dFurnitureAssetId]
> = [
  [
    ['dining_table', 'dining_table_round', 'kitchen_island', 'water_bar_island'],
    ISLAND_DINING_LABEL_RE,
    'island_dining_combo',
  ],
  [['kitchen_island', 'sideboard', 'dining_table'], WATER_BAR_ISLAND_LABEL_RE, 'water_bar_island'],
  [
    ['bathroom_vanity', 'kitchen_sink_cabinet', 'washer_dryer', 'pantry_shelving'],
    LAUNDRY_SINK_CABINET_LABEL_RE,
    'laundry_sink_cabinet',
  ],
  [
    ['kitchen_tall_cabinet', 'kitchen_base_cabinet', 'fridge_double', 'sideboard'],
    OVEN_TALL_CABINET_LABEL_RE,
    'oven_tall_cabinet',
  ],
  [['kitchen_island', 'sideboard', 'entry_cabinet'], CLOSET_ISLAND_LABEL_RE, 'closet_island'],
  [['entry_cabinet', 'art_pedestal'], SCREEN_PARTITION_LABEL_RE, 'screen_partition'],
  [['sofa_3seat', 'bed_bench', 'shoe_bench'], BAY_WINDOW_SEAT_LABEL_RE, 'bay_window_seat'],
  [
    ['desk_study', 'activity_table', 'coffee_table_rect', 'dining_table'],
    SHARED_LONG_DESK_LABEL_RE,
    'shared_long_desk',
  ],
  [
    ['bookshelf', 'sideboard', 'wardrobe', 'kitchen_tall_cabinet'],
    GLASS_DISPLAY_CABINET_LABEL_RE,
    'glass_display_cabinet',
  ],
  [
    ['potted_plant', 'indoor_planter', 'raised_garden_bed'],
    BALCONY_PLANTER_LABEL_RE,
    'balcony_planter_strip',
  ],
  [['coffee_table_rect'], STUDY_DESK_LABEL_RE, 'desk_study'],
  [['coffee_table_rect'], ACTIVITY_TABLE_LABEL_RE, 'activity_table'],
]

function refineResolvedFurnitureAssetId(
  resolved: SupportedTwin3dFurnitureAssetId,
  labelStr: string,
): SupportedTwin3dFurnitureAssetId {
  if (!labelStr) return resolved
  for (const [sources, re, target] of REFINEMENT_RULES) {
    if (sources.includes(resolved) && re.test(labelStr)) return target
  }
  return resolved
}

const normalizeRawAssetKey = (raw: string) =>
  raw
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
const isExcludedMepText = (text: string) =>
  MEP_EXCLUDE_RE.test(text) && !FURNITURE_MEP_SAFE_NOUN_RE.test(text)

function matchFurnitureCandidate(
  text: string,
  checkMepFirst: boolean,
): SupportedTwin3dFurnitureAssetId | 'excluded' | null {
  if (checkMepFirst && isExcludedMepText(text)) return 'excluded'
  if (SUPPORTED_TWIN3D_FURNITURE_ASSET_SET.has(text)) return text as SupportedTwin3dFurnitureAssetId
  const norm = normalizeRawAssetKey(text)
  if (SUPPORTED_TWIN3D_FURNITURE_ASSET_SET.has(norm)) return norm as SupportedTwin3dFurnitureAssetId
  if (FURNITURE_ASSET_ID_ALIASES[norm]) return FURNITURE_ASSET_ID_ALIASES[norm]
  if (!checkMepFirst && isExcludedMepText(text)) return 'excluded'
  for (const [pattern, targetId] of FURNITURE_KEYWORD_RULES) {
    if (pattern.test(text)) return targetId
  }
  return null
}

/**
 * 确定性家具 `assetId` 别名归一化与语义降级入口（永绝 AI 叫错名导致主卧大床/露台餐桌椅静默丢失）：
 * 1. 先精确匹配全量 87 款白名单 ID（含 Issue #592 庭院独栋、Issue #648 大平层、Issue #685 精模与 Issue #700 外置高频实体）；
 * 2. 再查确定性别名表（支持连字符/大小写变体，如 `double_sink` / `dual_vanity` → `double_vanity`、`餐岛一体` → `island_dining_combo`）；
 * 3. 若 `rawId` 属禁止混入白模的 MEP 点位设备（如 `ev_charger_wallbox`、`smart_switch`）直接返回 `null`；
 * 4. 结合中文/英文标签二次纠偏（如餐岛一体升级 `island_dining_combo`、多功能房长桌不误落 `coffee_table_rect`）；
 * 5. 最后按 `rawId` 与 `label` 做受控语义关键词降级匹配（未知无意义 ID 如 `flying_car_3000` 仍安全返回 `null`）。
 */
export function normalizeFurnitureAssetId(
  rawId?: unknown,
  label?: unknown,
): SupportedTwin3dFurnitureAssetId | null {
  const idStr = typeof rawId === 'string' ? rawId.trim() : ''
  const labelStr = typeof label === 'string' ? label.trim() : ''
  if (idStr) {
    const hit = matchFurnitureCandidate(idStr, false)
    if (hit === 'excluded') return null
    if (hit) return refineResolvedFurnitureAssetId(hit, labelStr)
  }
  if (!labelStr) return null
  const hit = matchFurnitureCandidate(labelStr, true)
  return hit && hit !== 'excluded' ? refineResolvedFurnitureAssetId(hit, labelStr) : null
}

/** Conservatively resolves an allowed non-MEP furniture `assetId` from explicit ID or category/name keywords. */
export function resolveTwin3dFurnitureAssetId(raw: {
  assetId?: unknown
  asset_id?: unknown
  category?: unknown
  label?: unknown
  name?: unknown
}): SupportedTwin3dFurnitureAssetId | null {
  const explicitAssetId =
    typeof raw.assetId === 'string' && raw.assetId.trim()
      ? raw.assetId.trim()
      : typeof raw.asset_id === 'string' && raw.asset_id.trim()
        ? raw.asset_id.trim()
        : ''
  const category = typeof raw.category === 'string' ? raw.category.trim() : ''
  const label = typeof raw.label === 'string' ? raw.label.trim() : ''
  const name = typeof raw.name === 'string' ? raw.name.trim() : ''
  const combinedLabel = `${category} ${label} ${name}`.trim()

  if (explicitAssetId) {
    const resolved = normalizeFurnitureAssetId(explicitAssetId, combinedLabel)
    if (resolved) return resolved
    return null
  }

  if (category) {
    const byCat = normalizeFurnitureAssetId(category, combinedLabel)
    if (byCat) return byCat
  }

  if (!combinedLabel) return null
  return normalizeFurnitureAssetId(undefined, combinedLabel)
}
