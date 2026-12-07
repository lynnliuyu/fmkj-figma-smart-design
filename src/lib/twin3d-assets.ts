import type { Twin3dRoomSpec, Twin3dWallSpec } from '@/lib/twin3d-payload'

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
