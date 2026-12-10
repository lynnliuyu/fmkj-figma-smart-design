import type { Twin3dOpeningSpec, Twin3dRoomSpec, Twin3dWallSpec } from '@/lib/twin3d-payload'

export const TWIN3D_GLB_FURNISHING_IDS = [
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
] as const

/**
 * `public/twin-3d` 实际支持的非 MEP 纯白模家具与硬装资产 ID 白名单。
 * 普通强弱电设备点位由 `pointMap` 单源投影。白模可包含图纸可见的独立家电实体。
 */
export const SUPPORTED_TWIN3D_FURNITURE_ASSET_IDS = [
  ...TWIN3D_GLB_FURNISHING_IDS,
  // 建筑与庭院设施
  'staircase_straight',
  'staircase_u_shape',
  'pergola_slatted',
  'courtyard_tree',
  'outdoor_table_round',
  'outdoor_dining_table',
  'outdoor_armchair',
  'patio_lounge_chair',
  'car_sedan',
  // 客厅、餐厅与玄关
  'sofa_3seat',
  'sofa_l_shape',
  'coffee_table_rect',
  'tea_table',
  'tv_console',
  'floor_lamp',
  'dining_table',
  'dining_table_round',
  'island_dining_combo',
  'bar_stool',
  'sideboard',
  'entry_cabinet',
  'shoe_bench',
  'rug_rect',
  'rug_round',
  'artwork_frame',
  // 卧室、书房与家政
  'bed_single',
  'dressing_table',
  'wardrobe',
  'wardrobe_l_corner',
  'wall_boiler',
  'bed_bench',
  'bookshelf',
  // 厨房与卫浴洁具（纯白模构件）
  'kitchen_island',
  'kitchen_base_cabinet',
  'kitchen_sink_cabinet',
  'kitchen_stove_cabinet',
  'kitchen_wall_cabinet',
  'kitchen_tall_cabinet',
  'bathroom_vanity',
  'double_vanity',
  'mirror_cabinet',
  'bathtub',
  'shower_enclosure',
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
  sectional_door: 'garage_door',
  roll_up_door: 'garage_door',
  roller_door: 'garage_door',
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
  // 建筑与庭院专项
  [
    /(?:outdoor.*dining.*table|(?:patio|garden).*dining.*table|户外餐桌|庭院餐桌|садов\p{L}*\s+стол)/iu,
    'outdoor_dining_table',
  ],
  [/(?:outdoor.*armchair|patio.*armchair|户外扶手椅|садов\p{L}*\s+кресло)/iu, 'outdoor_armchair'],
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
  [/(?:coffee[_\s-]*table[_\s-]*round|圆茶几)/i, 'coffee_table_round_set'],
  [/(?:coffee[_\s-]*table|茶几)/i, 'coffee_table_rect'],
  [/(?:side[_\s-]*table|end[_\s-]*table|边几|角几)/i, 'side_table_round'],
  [/(?:bar[_\s-]*stool|high[_\s-]*stool|counter[_\s-]*stool|吧台椅|高脚凳|吧凳)/i, 'bar_stool'],
  [/(?:island[_\s-]*dining|岛台餐桌)/i, 'island_dining_combo'],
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
  [/(?:single[_\s-]*bed|bed[_\s-]*single|单人床)/i, 'bed_single'],
  [/(?:\bdouble[_\s-]*bed\b|\bbed\b|双人床|大床|主床|кроват)/i, 'bed_double'],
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
