import type { Twin3dOpeningSpec, Twin3dRoomSpec, Twin3dWallSpec } from '@/lib/twin3d-payload'

/**
 * `public/twin-3d` 实际支持的非 MEP 纯白模家具与硬装资产 ID 白名单。
 * 严格排除所有强弱电/智能点位 (`mep.ts`) 资产，确保设备点位 100% 由 `pointMap` 单源实时投影。
 */
export const SUPPORTED_TWIN3D_FURNITURE_ASSET_IDS = [
  // 客厅与玄关
  'sofa_3seat',
  'sofa_curved',
  'sofa_l_shape',
  'armchair',
  'coffee_table_rect',
  'coffee_table_round_set',
  'side_table_round',
  'tv_console',
  'tv_wall',
  'dining_table',
  'island_dining_combo',
  'dining_chair',
  'sideboard',
  'entry_cabinet',
  'rug_rect',
  'rug_round',
  'indoor_planter',
  'potted_plant',
  'art_pedestal',
  'artwork_frame',
  // 卧室、书房与家政
  'bed_double',
  'bed_single',
  'nightstand',
  'wardrobe',
  'wardrobe_l_corner',
  'bed_bench',
  'desk_study',
  'office_chair',
  'bookshelf',
  'washer_dryer',
  // 厨房与卫浴洁具（纯白模构件）
  'kitchen_base_cabinet',
  'kitchen_sink_cabinet',
  'kitchen_stove_cabinet',
  'kitchen_wall_cabinet',
  'kitchen_tall_cabinet',
  'range_hood',
  'fridge_double',
  'bathroom_vanity',
  'mirror_cabinet',
  'toilet_standard',
  'shower_enclosure',
  'shower_set',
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
  bedroom_door: 'interior_door',
  bathroom_door: 'interior_door',
  main_door: 'entry_door',
  front_door: 'entry_door',
  entrance_door: 'entry_door',
  pocket_door: 'sliding_door',
  double_sliding_door: 'sliding_door',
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
  /(?:switch|dimmer|panel|sensor|gateway|hub|speaker|camera|lock|ap_node|wifi|router|curtain_motor|bath_heater|downlight|spotlight|strip_light|linear_light|开关|筒灯|射灯|灯带|传感器|网关|浴霸|音箱|门锁|路由器|面板)/i

const FURNITURE_KEYWORD_RULES: ReadonlyArray<readonly [RegExp, SupportedTwin3dFurnitureAssetId]> = [
  [/(?:tv_wall|tv_background|电视墙|电视背景)/i, 'tv_wall'],
  [/(?:tv_console|media_console|电视柜)/i, 'tv_console'],
  [/(?:curved.*sofa|弧形沙发)/i, 'sofa_curved'],
  [/(?:l[_-]?shape.*sofa|corner.*sofa|转角沙发|l型沙发)/i, 'sofa_l_shape'],
  [/(?:\bsofa\b|\bcouch\b|沙发)/i, 'sofa_3seat'],
  [/(?:armchair|lounge_chair|单人沙发|休闲椅)/i, 'armchair'],
  [/(?:coffee_table_round|圆茶几)/i, 'coffee_table_round_set'],
  [/(?:coffee_table|tea_table|茶几)/i, 'coffee_table_rect'],
  [/(?:side_table|end_table|边几|角几)/i, 'side_table_round'],
  [/(?:island_dining|kitchen_island|岛台|吧台)/i, 'island_dining_combo'],
  [/(?:dining_table|餐桌)/i, 'dining_table'],
  [/(?:dining_chair|餐椅)/i, 'dining_chair'],
  [/(?:entry.*cabinet|foyer.*cabinet|shoe.*cabinet|built_in.*foyer|玄关|鞋柜)/i, 'entry_cabinet'],
  [/(?:sideboard|console|餐边柜|矮柜|边柜)/i, 'sideboard'],
  [/(?:nightstand|bedside_table|床头柜)/i, 'nightstand'],
  [/(?:bed_bench|床尾凳)/i, 'bed_bench'],
  [/(?:single_bed|bed_single|单人床)/i, 'bed_single'],
  [/(?:\bdouble_bed\b|\bbed\b|双人床|大床|主床)/i, 'bed_double'],
  [/(?:l[_-]?wardrobe|wardrobe_l|corner_wardrobe|转角衣柜)/i, 'wardrobe_l_corner'],
  [/(?:wardrobe|衣柜|衣橱)/i, 'wardrobe'],
  [/(?:\bdesk\b|study_desk|writing_table|书桌|写字台|电脑桌)/i, 'desk_study'],
  [/(?:office_chair|study_chair|办公椅|书椅|电脑椅)/i, 'office_chair'],
  [/(?:bookshelf|bookcase|书架|书柜)/i, 'bookshelf'],
  [/(?:washer|dryer|laundry|洗衣|洗烘)/i, 'washer_dryer'],
  [/(?:fridge|refrigerator|冰箱)/i, 'fridge_double'],
  [/(?:range_hood|油烟机|烟机)/i, 'range_hood'],
  [/(?:sink_cabinet|kitchen_sink|水槽|洗菜盆)/i, 'kitchen_sink_cabinet'],
  [/(?:stove_cabinet|kitchen_stove|灶台|燃气灶)/i, 'kitchen_stove_cabinet'],
  [/(?:wall_cabinet|吊柜)/i, 'kitchen_wall_cabinet'],
  [/(?:tall_cabinet|高柜|电器柜)/i, 'kitchen_tall_cabinet'],
  [/(?:kitchen.*cabinet|base_cabinet|橱柜|厨柜)/i, 'kitchen_base_cabinet'],
  [/(?:bathroom_vanity|vanity|basin|洗手台|浴室柜|台盆|盥洗)/i, 'bathroom_vanity'],
  [/(?:mirror_cabinet|镜柜)/i, 'mirror_cabinet'],
  [/(?:\btoilet\b|wc_pan|马桶|坐便)/i, 'toilet_standard'],
  [/(?:shower_enclosure|shower_room|淋浴房|淋浴间)/i, 'shower_enclosure'],
  [/(?:\bshower\b|花洒)/i, 'shower_set'],
  [/(?:\brug\b|carpet|地毯)/i, 'rug_rect'],
  [/(?:planter|绿植|盆栽)/i, 'potted_plant'],
]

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
  if (explicitAssetId) {
    return SUPPORTED_TWIN3D_FURNITURE_ASSET_SET.has(explicitAssetId)
      ? (explicitAssetId as SupportedTwin3dFurnitureAssetId)
      : null
  }

  const category = typeof raw.category === 'string' ? raw.category.trim() : ''
  if (category && SUPPORTED_TWIN3D_FURNITURE_ASSET_SET.has(category)) {
    return category as SupportedTwin3dFurnitureAssetId
  }

  const label = typeof raw.label === 'string' ? raw.label.trim() : ''
  const name = typeof raw.name === 'string' ? raw.name.trim() : ''
  const hint = `${category} ${label} ${name}`.trim()
  if (!hint) return null
  if (MEP_EXCLUDE_RE.test(hint) && !/(?:cabinet|console|vanity|柜|桌|床|沙发)/i.test(hint)) {
    return null
  }

  for (const [pattern, targetId] of FURNITURE_KEYWORD_RULES) {
    if (pattern.test(hint)) return targetId
  }
  return null
}
