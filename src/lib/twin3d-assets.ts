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

/** 按卧室角色差异化分配的 4 款收集床型精模。 */
export const TWIN3D_BED_ASSET_IDS = [
  'bed_master_king',
  'bed_double',
  'bed_guest_minimal',
  'bed_single',
] as const

export type Twin3dBedAssetId = (typeof TWIN3D_BED_ASSET_IDS)[number]

/** 仅在无固定 GLB 精模匹配时才使用的 15 件随墙拉伸/建筑构件与精模资产（含储藏间置物架与室外入户台阶）。 */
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
] as const

/**
 * `public/twin-3d` 实际支持的非 MEP 纯白模家具与硬装资产 ID 白名单（52 件收集 GLB + 15 件程序化建筑/橱柜/精模构件 = 67 件）。
 * 普通强弱电设备点位由 `pointMap` 单源投影。白模可包含图纸可见的独立家电实体。
 */
export const SUPPORTED_TWIN3D_FURNITURE_ASSET_IDS = [
  ...TWIN3D_GLB_FURNISHING_IDS,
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
  king_bed: 'bed_master_king',
  master_bed: 'bed_master_king',
  master_king_bed: 'bed_master_king',
  guest_bed: 'bed_guest_minimal',
  platform_bed: 'bed_guest_minimal',
  minimal_bed: 'bed_guest_minimal',
  single_bed: 'bed_single',
  kids_bed: 'bed_single',
  child_bed: 'bed_single',
  double_bed: 'bed_double',
  queen_bed: 'bed_double',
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
  // 建筑与庭院专项
  [
    /(?:outdoor.*dining.*table|(?:patio|garden).*dining.*table|户外餐桌|庭院餐桌|садов\p{L}*\s+стол)/iu,
    'outdoor_dining_table',
  ],
  [/(?:outdoor.*armchair|patio.*armchair|户外扶手椅|садов\p{L}*\s+кресло)/iu, 'outdoor_armchair'],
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
    if (SUPPORTED_TWIN3D_FURNITURE_ASSET_SET.has(explicitAssetId)) {
      return explicitAssetId as SupportedTwin3dFurnitureAssetId
    }
    return FURNITURE_ASSET_ID_ALIASES[explicitAssetId.toLowerCase()] ?? null
  }

  const category = typeof raw.category === 'string' ? raw.category.trim() : ''
  if (category) {
    if (SUPPORTED_TWIN3D_FURNITURE_ASSET_SET.has(category)) {
      return category as SupportedTwin3dFurnitureAssetId
    }
    const categoryAlias = FURNITURE_ASSET_ID_ALIASES[category.toLowerCase()]
    if (categoryAlias) return categoryAlias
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
