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
 * `public/twin-3d` 实际支持的非 MEP 纯白模家具与硬装/庭院资产 ID 白名单（52 件基础收集 GLB + 5 件 160㎡ 大平层高定精模 GLB + 25 件程序化建筑/橱柜/庭院/大平层构件 = 82 件）。
 * 普通强弱电设备点位由 `pointMap` 单源投影。白模可包含图纸可见的独立家电实体与庭院景观构件。
 */
export const SUPPORTED_TWIN3D_FURNITURE_ASSET_IDS = [
  ...TWIN3D_GLB_FURNISHING_IDS,
  ...TWIN3D_BLENDER_FURNITURE_GLB_IDS,
  ...TWIN3D_PROCEDURAL_ONLY_FURNITURE_IDS,
] as const

export type SupportedTwin3dFurnitureAssetId = (typeof SUPPORTED_TWIN3D_FURNITURE_ASSET_IDS)[number]

export const SUPPORTED_TWIN3D_FURNITURE_ASSET_SET = new Set<string>(
  SUPPORTED_TWIN3D_FURNITURE_ASSET_IDS,
)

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

const WALL_TYPE_ALIASES: Record<string, NonNullable<Twin3dWallSpec['type']>> = {
  outer: 'exterior',
  external: 'exterior',
  outer_wall: 'exterior',
  inner: 'interior',
  internal: 'interior',
  partition_wall: 'partition',
  half_wall: 'half',
  low_wall: 'half',
}

/** Normalizes vision wall type strings to supported `Twin3dWallSpec['type']` values. */
export function resolveTwin3dWallType(raw: unknown): NonNullable<Twin3dWallSpec['type']> {
  const key = typeof raw === 'string' ? raw.trim().toLowerCase() : ''
  if (ALLOWED_WALL_TYPES.has(key as NonNullable<Twin3dWallSpec['type']>)) {
    return key as NonNullable<Twin3dWallSpec['type']>
  }
  return WALL_TYPE_ALIASES[key] ?? 'interior'
}

const OPENING_TYPE_ALIASES: Record<string, Twin3dOpeningSpec['type']> = {
  window: 'standard_window',
  casement_window: 'standard_window',
  fixed_window: 'standard_window',
  sliding_window: 'standard_window',
  bay: 'bay_window',
  floor_to_ceiling_window: 'floor_window',
  french_window: 'floor_window',
  door: 'interior_door',
  door_opening: 'interior_door',
  hinged: 'interior_door',
  hinged_door: 'interior_door',
  swing_door: 'interior_door',
  bedroom_door: 'interior_door',
  bathroom_door: 'interior_door',
  main_door: 'entry_door',
  front_door: 'entry_door',
  entrance_door: 'entry_door',
  sliding: 'sliding_door',
  sliding_glass_door: 'sliding_door',
  glass_sliding_door: 'sliding_door',
  patio_door: 'sliding_door',
  patio_sliding_door: 'sliding_door',
  terrace_door: 'sliding_door',
  balcony_door: 'sliding_door',
  balcony_sliding_door: 'sliding_door',
  french_door: 'sliding_door',
  french_doors: 'sliding_door',
  glass_door: 'sliding_door',
  puerta_corredera: 'sliding_door',
  puerta_corrediza: 'sliding_door',
  corredera: 'sliding_door',
  pocket_door: 'sliding_door',
  double_sliding_door: 'sliding_door',
  sectional_door: 'garage_door',
  garage_door_double: 'garage_door',
  double_garage_door: 'garage_door',
  roll_up_door: 'garage_door',
  roller_door: 'garage_door',
  garage_gate: 'garage_door',
  overhead_door: 'garage_door',
  carport_door: 'garage_door',
  puerta_garaje: 'garage_door',
  porton: 'garage_door',
  porton_garaje: 'garage_door',
  opening: 'archway',
  passage: 'archway',
}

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
  /(?:switch|dimmer|panel|sensor|gateway|hub|speaker|camera|lock|ap_node|wifi|router|curtain_motor|bath_heater|downlight|spotlight|strip_light|linear_light|pendant_light|ev[_ -]?charger|ev_charger_wallbox|car[_ -]?charger|wallbox|cargador|开关|筒灯|射灯|吊灯|灯带|传感器|网关|浴霸|音箱|门锁|路由器|面板|充电桩)/i

const FURNITURE_ASSET_ID_ALIASES: Record<string, SupportedTwin3dFurnitureAssetId> = {
  // 床型别名（严禁静默丢床）
  king_bed: 'bed_master_king',
  bed_king: 'bed_master_king',
  king_size_bed: 'bed_master_king',
  california_king_bed: 'bed_master_king',
  master_bed: 'bed_master_king',
  master_king_bed: 'bed_master_king',
  master_suite_bed: 'bed_master_king',
  guest_bed: 'bed_guest_minimal',
  platform_bed: 'bed_guest_minimal',
  minimal_bed: 'bed_guest_minimal',
  single_bed: 'bed_single',
  kids_bed: 'bed_single',
  child_bed: 'bed_single',
  twin_bed: 'bed_single',
  bed_twin: 'bed_single',
  bunk_bed: 'bed_single',
  daybed: 'bed_single',
  double_bed: 'bed_double',
  queen_bed: 'bed_double',
  bed_queen: 'bed_double',
  full_bed: 'bed_double',
  bed_full: 'bed_double',
  bed: 'bed_double',
  // 卫浴与台盆别名
  double_sink: 'double_vanity',
  dual_vanity: 'double_vanity',
  dual_sink: 'double_vanity',
  twin_vanity: 'double_vanity',
  vanity_double: 'double_vanity',
  double_basin: 'double_vanity',
  bathroom_double_vanity: 'double_vanity',
  single_vanity: 'bathroom_vanity',
  sink_vanity: 'bathroom_vanity',
  bathroom_sink: 'bathroom_vanity',
  washbasin: 'bathroom_vanity',
  vanity: 'bathroom_vanity',
  toilet: 'toilet_standard',
  wc: 'toilet_standard',
  wc_pan: 'toilet_standard',
  shower: 'shower_enclosure',
  shower_stall: 'shower_enclosure',
  shower_cabin: 'shower_enclosure',
  walk_in_shower: 'shower_enclosure',
  tub: 'bathtub',
  soaking_tub: 'bathtub',
  // 客厅与餐厨别名
  l_sofa: 'sofa_l_shape',
  l_shape_sofa: 'sofa_l_shape',
  corner_sofa: 'sofa_l_shape',
  sectional_sofa: 'sofa_l_shape',
  sofa_sectional: 'sofa_l_shape',
  sofa_corner: 'sofa_l_shape',
  sofa: 'sofa_3seat',
  couch: 'sofa_3seat',
  three_seat_sofa: 'sofa_3seat',
  loveseat: 'sofa_3seat',
  sofa_2seat: 'sofa_3seat',
  curved_sofa: 'sofa_curved',
  arc_sofa: 'sofa_curved',
  tv_stand: 'tv_console',
  tv_cabinet: 'tv_console',
  media_console: 'tv_console',
  media_cabinet: 'tv_console',
  entertainment_center: 'tv_console',
  rug: 'rug_rect',
  area_rug: 'rug_rect',
  carpet: 'rug_rect',
  carpet_rect: 'rug_rect',
  living_rug: 'rug_rect',
  round_rug: 'rug_round',
  circular_rug: 'rug_round',
  coffee_table: 'coffee_table_rect',
  center_table: 'coffee_table_rect',
  round_coffee_table: 'coffee_table_round_set',
  dining_table_rect: 'dining_table',
  rect_dining_table: 'dining_table',
  kitchen_table: 'dining_table',
  round_dining_table: 'dining_table_round',
  dining_island: 'island_dining_combo',
  dining_island_combo: 'island_dining_combo',
  island_dining: 'island_dining_combo',
  island_dining_table: 'island_dining_combo',
  dining_table_with_island: 'island_dining_combo',
  dining_with_island: 'island_dining_combo',
  island_with_dining: 'island_dining_combo',
  kitchen_island_dining: 'island_dining_combo',
  餐岛一体: 'island_dining_combo',
  餐岛一体桌: 'island_dining_combo',
  餐岛一体化: 'island_dining_combo',
  岛台餐桌: 'island_dining_combo',
  岛台餐桌一体: 'island_dining_combo',
  岛台餐桌一体化: 'island_dining_combo',
  餐厅带岛台: 'island_dining_combo',
  餐厅岛台: 'island_dining_combo',
  岛台带餐桌: 'island_dining_combo',
  中岛餐桌: 'island_dining_combo',
  水吧岛台餐桌: 'island_dining_combo',
  餐岛: 'island_dining_combo',
  // Issue #685: 160㎡ 大平层 5 款高定精模家具确定性别名
  art_screen: 'screen_partition',
  entry_screen: 'screen_partition',
  fluted_glass_screen: 'screen_partition',
  fluted_glass_partition: 'screen_partition',
  glass_screen: 'screen_partition',
  glass_partition: 'screen_partition',
  room_divider: 'screen_partition',
  玄关艺术屏风: 'screen_partition',
  玄关屏风: 'screen_partition',
  长虹玻璃隔断: 'screen_partition',
  长虹玻璃屏风: 'screen_partition',
  长虹玻璃艺术屏风: 'screen_partition',
  艺术屏风: 'screen_partition',
  透光玻璃屏风: 'screen_partition',
  bay_window_bench: 'bay_window_seat',
  bay_window_nook: 'bay_window_seat',
  window_seat: 'bay_window_seat',
  window_bench: 'bay_window_seat',
  深飘窗: 'bay_window_seat',
  飘窗台: 'bay_window_seat',
  飘窗软垫: 'bay_window_seat',
  飘窗卡座: 'bay_window_seat',
  嵌入式飘窗: 'bay_window_seat',
  大理石飘窗台: 'bay_window_seat',
  sofa_back_desk: 'shared_long_desk',
  long_study_desk: 'shared_long_desk',
  shared_study_desk: 'shared_long_desk',
  shared_desk: 'shared_long_desk',
  double_study_desk: 'shared_long_desk',
  沙发背共享学习长桌: 'shared_long_desk',
  共享学习长桌: 'shared_long_desk',
  沙发背长桌: 'shared_long_desk',
  多人书桌: 'shared_long_desk',
  双人学习长桌: 'shared_long_desk',
  共享书桌: 'shared_long_desk',
  display_cabinet: 'glass_display_cabinet',
  showcase_cabinet: 'glass_display_cabinet',
  glass_showcase: 'glass_display_cabinet',
  glass_showcase_cabinet: 'glass_display_cabinet',
  wine_display_cabinet: 'glass_display_cabinet',
  wine_cabinet: 'glass_display_cabinet',
  figurine_cabinet: 'glass_display_cabinet',
  手办展示柜: 'glass_display_cabinet',
  发光玻璃酒柜: 'glass_display_cabinet',
  发光玻璃酒柜高柜: 'glass_display_cabinet',
  黑玻展示高柜: 'glass_display_cabinet',
  铝框黑玻展示柜: 'glass_display_cabinet',
  玻璃展示高柜: 'glass_display_cabinet',
  玻璃酒柜: 'glass_display_cabinet',
  展示高柜: 'glass_display_cabinet',
  balcony_planter: 'balcony_planter_strip',
  balcony_flower_box: 'balcony_planter_strip',
  linear_planter: 'balcony_planter_strip',
  planter_strip: 'balcony_planter_strip',
  planter_trough: 'balcony_planter_strip',
  阳台整排绿植花池: 'balcony_planter_strip',
  阳台绿植花池: 'balcony_planter_strip',
  阳台花池: 'balcony_planter_strip',
  阳台花槽: 'balcony_planter_strip',
  南向阳台花池: 'balcony_planter_strip',
  连续石材花池: 'balcony_planter_strip',
  绿植花槽: 'balcony_planter_strip',
  // 大平层高频建筑构件：私梯门 / 衣帽间玻璃首饰中岛 / 多功能房圆弧长桌（Issue #648）
  elevator: 'elevator_door',
  private_elevator: 'elevator_door',
  private_lift: 'elevator_door',
  lift_door: 'elevator_door',
  elevator_portal: 'elevator_door',
  elevator_entrance: 'elevator_door',
  电梯门: 'elevator_door',
  私梯入户: 'elevator_door',
  私梯门: 'elevator_door',
  入户电梯: 'elevator_door',
  入户电梯门: 'elevator_door',
  电梯厅门: 'elevator_door',
  双开电梯门: 'elevator_door',
  wardrobe_island: 'closet_island',
  dressing_island: 'closet_island',
  jewelry_island: 'closet_island',
  jewelry_cabinet: 'closet_island',
  closet_center_island: 'closet_island',
  walk_in_closet_island: 'closet_island',
  衣帽间中岛: 'closet_island',
  衣帽间中岛柜: 'closet_island',
  衣帽间岛台: 'closet_island',
  首饰中岛: 'closet_island',
  首饰中岛柜: 'closet_island',
  首饰岛台: 'closet_island',
  玻璃中岛柜: 'closet_island',
  衣帽岛台: 'closet_island',
  首饰柜: 'closet_island',
  multi_purpose_table: 'activity_table',
  multipurpose_table: 'activity_table',
  family_table: 'activity_table',
  studio_table: 'activity_table',
  work_table: 'activity_table',
  workbench: 'activity_table',
  craft_table: 'activity_table',
  long_table: 'activity_table',
  conference_table: 'activity_table',
  meeting_table: 'activity_table',
  game_table: 'activity_table',
  多功能桌: 'activity_table',
  多功能房长桌: 'activity_table',
  活动桌: 'activity_table',
  活动室长桌: 'activity_table',
  家庭活动桌: 'activity_table',
  圆弧长桌: 'activity_table',
  大长桌: 'activity_table',
  手工桌: 'activity_table',
  工作长桌: 'activity_table',
  island: 'kitchen_island',
  breakfast_island: 'kitchen_island',
  barstool: 'bar_stool',
  counter_stool: 'bar_stool',
  fridge: 'fridge_double',
  refrigerator: 'fridge_double',
  washer: 'washer_dryer',
  washing_machine: 'washer_dryer',
  dryer: 'washer_dryer',
  night_stand: 'nightstand',
  bedside_table: 'nightstand',
  bedside_cabinet: 'nightstand',
  desk: 'desk_study',
  work_desk: 'desk_study',
  writing_desk: 'desk_study',
  closet_wardrobe: 'wardrobe',
  built_in_wardrobe: 'wardrobe',
  // 户外、露台、泳池与庭院独栋资产别名（Issue #591 / #592）
  outdoor_table: 'outdoor_dining_table',
  patio_table: 'outdoor_dining_table',
  patio_dining_table: 'outdoor_dining_table',
  terrace_dining_table: 'outdoor_dining_table',
  garden_dining_table: 'outdoor_dining_table',
  outdoor_dining_set: 'outdoor_dining_table',
  outdoor_chair: 'outdoor_armchair',
  patio_chair: 'outdoor_armchair',
  terrace_chair: 'outdoor_armchair',
  garden_chair: 'outdoor_armchair',
  outdoor_dining_chair: 'outdoor_armchair',
  patio_armchair: 'outdoor_armchair',
  terrace_armchair: 'outdoor_armchair',
  patio_round_table: 'outdoor_table_round',
  garden_round_table: 'outdoor_table_round',
  bistro_table: 'outdoor_table_round',
  sun_lounger: 'patio_lounge_chair',
  pool_lounger: 'patio_lounge_chair',
  lounger: 'patio_lounge_chair',
  pool_chair: 'patio_lounge_chair',
  deck_chair: 'patio_lounge_chair',
  chaise_lounge: 'patio_lounge_chair',
  sunbed: 'patio_lounge_chair',
  pool: 'swimming_pool',
  villa_pool: 'swimming_pool',
  outdoor_pool: 'swimming_pool',
  lap_pool: 'swimming_pool',
  plunge_pool: 'swimming_pool',
  swimming_pool_rect: 'swimming_pool',
  piscina: 'swimming_pool',
  double_garage_door: 'garage_door_double',
  garage_double_door: 'garage_door_double',
  wide_garage_door: 'garage_door_double',
  two_car_garage_door: 'garage_door_double',
  sun_umbrella: 'patio_umbrella',
  garden_umbrella: 'patio_umbrella',
  pool_umbrella: 'patio_umbrella',
  outdoor_umbrella: 'patio_umbrella',
  terrace_umbrella: 'patio_umbrella',
  parasol: 'patio_umbrella',
  beach_umbrella: 'patio_umbrella',
  umbrella: 'patio_umbrella',
  column: 'arch_column',
  pillar: 'arch_column',
  porch_column: 'arch_column',
  patio_column: 'arch_column',
  stone_column: 'arch_column',
  roman_column: 'arch_column',
  arch_pillar: 'arch_column',
  decorative_column: 'arch_column',
  garden_light: 'outdoor_garden_light',
  garden_lamp: 'outdoor_garden_light',
  pathway_light: 'outdoor_garden_light',
  bollard_light: 'outdoor_garden_light',
  landscape_light: 'outdoor_garden_light',
  yard_light: 'outdoor_garden_light',
  courtyard_light: 'outdoor_garden_light',
  lawn_light: 'outdoor_garden_light',
  garden_bed: 'raised_garden_bed',
  flower_bed: 'raised_garden_bed',
  planter_bed: 'raised_garden_bed',
  planter_box: 'raised_garden_bed',
  raised_planter: 'raised_garden_bed',
  outdoor_planter: 'raised_garden_bed',
  garden_planter: 'raised_garden_bed',
  garden_stones: 'stepping_stones',
  pathway_stones: 'stepping_stones',
  stepping_stone: 'stepping_stones',
  stone_path: 'stepping_stones',
  garden_path: 'stepping_stones',
  flagstone_path: 'stepping_stones',
  walkway_stones: 'stepping_stones',
  pergola: 'pergola_slatted',
  gazebo: 'pergola_slatted',
  patio_pergola: 'pergola_slatted',
  outdoor_pergola: 'pergola_slatted',
  tree: 'courtyard_tree',
  garden_tree: 'courtyard_tree',
  outdoor_tree: 'courtyard_tree',
  palm_tree: 'courtyard_tree',
  yard_tree: 'courtyard_tree',
  sedan: 'car_sedan',
  car: 'car_sedan',
  suv: 'car_sedan',
  vehicle: 'car_sedan',
  garage_car: 'car_sedan',
  pantry_shelf: 'pantry_shelving',
  pantry_rack: 'pantry_shelving',
  pantry_cabinet: 'pantry_shelving',
  storage_shelving: 'pantry_shelving',
  storage_rack: 'pantry_shelving',
  storage_shelf: 'pantry_shelving',
  utility_shelving: 'pantry_shelving',
  shelving_unit: 'pantry_shelving',
  estanteria: 'pantry_shelving',
  despensa_shelving: 'pantry_shelving',
  porch_steps: 'entry_steps',
  entrance_steps: 'entry_steps',
  front_steps: 'entry_steps',
  exterior_steps: 'entry_steps',
  door_steps: 'entry_steps',
  doorstep: 'entry_steps',
  entry_stairs: 'entry_steps',
  escalones: 'entry_steps',
  peldanos: 'entry_steps',
}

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

function refineResolvedFurnitureAssetId(
  resolved: SupportedTwin3dFurnitureAssetId,
  labelStr: string,
): SupportedTwin3dFurnitureAssetId {
  if (!labelStr) return resolved
  if (
    (resolved === 'dining_table' ||
      resolved === 'dining_table_round' ||
      resolved === 'kitchen_island') &&
    ISLAND_DINING_LABEL_RE.test(labelStr)
  ) {
    return 'island_dining_combo'
  }
  if (
    (resolved === 'kitchen_island' || resolved === 'sideboard' || resolved === 'entry_cabinet') &&
    CLOSET_ISLAND_LABEL_RE.test(labelStr)
  ) {
    return 'closet_island'
  }
  if (
    (resolved === 'entry_cabinet' || resolved === 'art_pedestal') &&
    SCREEN_PARTITION_LABEL_RE.test(labelStr)
  ) {
    return 'screen_partition'
  }
  if (
    (resolved === 'sofa_3seat' || resolved === 'bed_bench' || resolved === 'shoe_bench') &&
    BAY_WINDOW_SEAT_LABEL_RE.test(labelStr)
  ) {
    return 'bay_window_seat'
  }
  if (
    (resolved === 'desk_study' ||
      resolved === 'activity_table' ||
      resolved === 'coffee_table_rect' ||
      resolved === 'dining_table') &&
    SHARED_LONG_DESK_LABEL_RE.test(labelStr)
  ) {
    return 'shared_long_desk'
  }
  if (
    (resolved === 'bookshelf' ||
      resolved === 'sideboard' ||
      resolved === 'wardrobe' ||
      resolved === 'kitchen_tall_cabinet') &&
    GLASS_DISPLAY_CABINET_LABEL_RE.test(labelStr)
  ) {
    return 'glass_display_cabinet'
  }
  if (
    (resolved === 'potted_plant' ||
      resolved === 'indoor_planter' ||
      resolved === 'raised_garden_bed') &&
    BALCONY_PLANTER_LABEL_RE.test(labelStr)
  ) {
    return 'balcony_planter_strip'
  }
  if (resolved === 'coffee_table_rect') {
    if (STUDY_DESK_LABEL_RE.test(labelStr)) return 'desk_study'
    if (ACTIVITY_TABLE_LABEL_RE.test(labelStr)) return 'activity_table'
  }
  return resolved
}

function normalizeRawAssetKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
}

/**
 * 确定性家具 `assetId` 别名归一化与语义降级入口（永绝 AI 叫错名导致主卧大床/露台餐桌椅静默丢失）：
 * 1. 先精确匹配全量 77 款白名单 ID（含 Issue #592 庭院独栋与 Issue #648 大平层资产）；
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
    if (SUPPORTED_TWIN3D_FURNITURE_ASSET_SET.has(idStr)) {
      return refineResolvedFurnitureAssetId(idStr as SupportedTwin3dFurnitureAssetId, labelStr)
    }
    const normKey = normalizeRawAssetKey(idStr)
    if (SUPPORTED_TWIN3D_FURNITURE_ASSET_SET.has(normKey)) {
      return refineResolvedFurnitureAssetId(normKey as SupportedTwin3dFurnitureAssetId, labelStr)
    }
    const aliased = FURNITURE_ASSET_ID_ALIASES[normKey]
    if (aliased) return refineResolvedFurnitureAssetId(aliased, labelStr)

    if (MEP_EXCLUDE_RE.test(idStr) && !FURNITURE_MEP_SAFE_NOUN_RE.test(idStr)) {
      return null
    }
    for (const [pattern, targetId] of FURNITURE_KEYWORD_RULES) {
      if (pattern.test(idStr)) return refineResolvedFurnitureAssetId(targetId, labelStr)
    }
  }

  if (!labelStr) return null
  if (MEP_EXCLUDE_RE.test(labelStr) && !FURNITURE_MEP_SAFE_NOUN_RE.test(labelStr)) {
    return null
  }
  const normLabel = normalizeRawAssetKey(labelStr)
  if (SUPPORTED_TWIN3D_FURNITURE_ASSET_SET.has(normLabel)) {
    return refineResolvedFurnitureAssetId(normLabel as SupportedTwin3dFurnitureAssetId, labelStr)
  }
  const labelAlias = FURNITURE_ASSET_ID_ALIASES[normLabel]
  if (labelAlias) return refineResolvedFurnitureAssetId(labelAlias, labelStr)

  for (const [pattern, targetId] of FURNITURE_KEYWORD_RULES) {
    if (pattern.test(labelStr)) return refineResolvedFurnitureAssetId(targetId, labelStr)
  }
  return null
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
