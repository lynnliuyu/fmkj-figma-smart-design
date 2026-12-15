import * as THREE from 'three';
import { enforceIndoorFurnitureSafetyNet } from './furniturePlacementGuard';
import { lookupStandardValue } from './standards';
import type {
  AssetDefinition,
  DimensionsMm,
  FloorPlanSpec,
  ItemSpec,
  OpeningSpec,
  ResidentialStandards,
  ResolvedItem,
  RoomSpec,
  Vec2Mm,
  WallSpec,
} from './types';

export interface WallGeometryInfo {
  wall: WallSpec;
  length: number;
  tx: number;
  ty: number;
  /** 2D 平面（x向东, y向南）下，沿 start->end 行进时的右侧法线（顺时针外墙时恒指室内） */
  normalRight: Vec2Mm;
  normalLeft: Vec2Mm;
  thickness: number;
  height: number;
  /** Three.js Y 轴旋转角，使局部 +X 沿 start->end，局部 +Z 沿 normalRight */
  rotationY: number;
  mid: Vec2Mm;
}

export function getWallGeometry(
  wall: WallSpec,
  standards: ResidentialStandards
): WallGeometryInfo {
  const dx = wall.end[0] - wall.start[0];
  const dy = wall.end[1] - wall.start[1];
  const length = Math.hypot(dx, dy) || 1;
  const tx = dx / length;
  const ty = dy / length;
  const normalRight: Vec2Mm = [-ty, tx];
  const normalLeft: Vec2Mm = [ty, -tx];

  const defaultThick =
    wall.type === 'exterior'
      ? standards.architecture.exteriorWallThickness
      : wall.type === 'partition'
        ? standards.architecture.lightPartitionThickness
        : standards.architecture.interiorWallThickness;

  const defaultHeight =
    wall.type === 'half'
      ? standards.architecture.halfWallHeight
      : standards.architecture.ceilingHeight;

  return {
    wall,
    length,
    tx,
    ty,
    normalRight,
    normalLeft,
    thickness: wall.thickness ?? defaultThick,
    height: wall.height ?? defaultHeight,
    rotationY: Math.atan2(-ty, tx),
    mid: [(wall.start[0] + wall.end[0]) / 2, (wall.start[1] + wall.end[1]) / 2],
  };
}

export function getOpeningDimensions(
  opening: OpeningSpec,
  standards: ResidentialStandards
): { width: number; height: number; sillHeight: number } {
  const a = standards.architecture;
  switch (opening.type) {
    case 'entry_door':
      return {
        width: opening.width ?? a.entryDoorWidth,
        height: opening.height ?? a.entryDoorHeight,
        sillHeight: opening.sillHeight ?? 0,
      };
    case 'interior_door':
      return {
        width: opening.width ?? a.bedroomDoorWidth,
        height: opening.height ?? a.bedroomDoorHeight,
        sillHeight: opening.sillHeight ?? 0,
      };
    case 'sliding_door':
      return {
        width: opening.width ?? 1600,
        height: opening.height ?? a.bedroomDoorHeight,
        sillHeight: opening.sillHeight ?? 0,
      };
    case 'garage_door':
      return {
        width: opening.width ?? a.garageDoorWidth,
        height: opening.height ?? a.garageDoorHeight,
        sillHeight: opening.sillHeight ?? 0,
      };
    case 'archway':
      return {
        width: opening.width ?? 1200,
        height: opening.height ?? 2200,
        sillHeight: opening.sillHeight ?? 0,
      };
    case 'bay_window':
      return {
        width: opening.width ?? 1800,
        height: opening.height ?? a.bayWindowHeight,
        sillHeight: opening.sillHeight ?? a.bayWindowSill,
      };
    case 'floor_window':
      return {
        width: opening.width ?? 2200,
        height: opening.height ?? a.floorWindowHeight,
        sillHeight: opening.sillHeight ?? a.floorWindowSill,
      };
    case 'standard_window':
    default:
      return {
        width: opening.width ?? 1500,
        height: opening.height ?? a.standardWindowHeight,
        sillHeight: opening.sillHeight ?? a.standardWindowSill,
      };
  }
}

export function getPolygonAreaSqm(polygon: Vec2Mm[]): number {
  if (polygon.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < polygon.length; i++) {
    const [x1, y1] = polygon[i];
    const [x2, y2] = polygon[(i + 1) % polygon.length];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) * 0.5 / 1_000_000;
}

export function getPolygonCentroid(polygon: Vec2Mm[]): Vec2Mm {
  if (polygon.length === 0) return [0, 0];
  let signedArea = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < polygon.length; i++) {
    const [x0, y0] = polygon[i];
    const [x1, y1] = polygon[(i + 1) % polygon.length];
    const cross = x0 * y1 - x1 * y0;
    signedArea += cross;
    cx += (x0 + x1) * cross;
    cy += (y0 + y1) * cross;
  }
  if (Math.abs(signedArea) < 1e-3) {
    const sx = polygon.reduce((acc, p) => acc + p[0], 0) / polygon.length;
    const sy = polygon.reduce((acc, p) => acc + p[1], 0) / polygon.length;
    return [sx, sy];
  }
  const factor = 1 / (3 * signedArea);
  return [cx * factor, cy * factor];
}

export function resolveWallSide(
  wallGeo: WallGeometryInfo,
  side: 'left' | 'right' | undefined,
  roomId: string | undefined,
  roomCentroids: Map<string, Vec2Mm>
): 'left' | 'right' {
  if (side) return side;
  if (roomId) {
    const c = roomCentroids.get(roomId);
    if (c) {
      const vx = c[0] - wallGeo.mid[0];
      const vy = c[1] - wallGeo.mid[1];
      const dot = vx * wallGeo.normalRight[0] + vy * wallGeo.normalRight[1];
      return dot >= 0 ? 'right' : 'left';
    }
  }
  return 'right';
}

/** 根据模型本地局部朝向（+Z 朝向 (dx, dy)）计算 Three.js rotation.y */
export function facingToRotationY(dx: number, dy: number): number {
  return Math.atan2(dx, dy);
}

/** 将模型局部 2D 坐标 (lx, lz) 变换到世界 2D 平面坐标 (wx, wy) */
export function localToWorld2D(
  originX: number,
  originY: number,
  rotationRad: number,
  lx: number,
  lz: number
): Vec2Mm {
  const c = Math.cos(rotationRad);
  const s = Math.sin(rotationRad);
  return [originX + lx * c + lz * s, originY - lx * s + lz * c];
}

export function computeFootprintCorners(
  xMm: number,
  yMm: number,
  size: DimensionsMm,
  pivotZ: 'back' | 'center',
  rotationRad: number
): Vec2Mm[] {
  const hw = size.width / 2;
  const zMin = pivotZ === 'back' ? 0 : -size.depth / 2;
  const zMax = pivotZ === 'back' ? size.depth : size.depth / 2;
  return [
    localToWorld2D(xMm, yMm, rotationRad, -hw, zMin),
    localToWorld2D(xMm, yMm, rotationRad, hw, zMin),
    localToWorld2D(xMm, yMm, rotationRad, hw, zMax),
    localToWorld2D(xMm, yMm, rotationRad, -hw, zMax),
  ];
}

function intersectLines2D(
  p1: Vec2Mm,
  d1: Vec2Mm,
  p2: Vec2Mm,
  d2: Vec2Mm
): Vec2Mm | null {
  const det = d1[0] * d2[1] - d1[1] * d2[0];
  if (Math.abs(det) < 1e-6) return null;
  const rx = p2[0] - p1[0];
  const ry = p2[1] - p1[1];
  const t = (rx * d2[1] - ry * d2[0]) / det;
  return [p1[0] + t * d1[0], p1[1] + t * d1[1]];
}

function getRoomCeilingHeight(
  room: RoomSpec | undefined,
  standards: ResidentialStandards
): number {
  if (!room) return standards.architecture.ceilingHeight;
  if (room.ceilingHeight !== undefined) return room.ceilingHeight;
  if (room.type === 'garage') return standards.architecture.garageCeilingHeight;
  if (room.type === 'terrace' || room.type === 'porch') {
    return standards.architecture.ceilingHeight;
  }
  if (
    room.isWetArea ||
    room.type === 'kitchen' ||
    room.type === 'bathroom' ||
    room.type === 'laundry' ||
    room.type === 'utility'
  ) {
    return standards.architecture.wetAreaCeilingHeight;
  }
  return standards.architecture.ceilingHeight;
}

function resolveItemElevation(
  asset: AssetDefinition,
  room: RoomSpec | undefined,
  standards: ResidentialStandards,
  explicitElevation?: number
): { elevationMm: number; source: string } {
  const floorBase = room?.floorElevationMm ?? 0;

  if (explicitElevation !== undefined) {
    return {
      elevationMm: explicitElevation,
      source: `显式覆写 (${explicitElevation} mm)`,
    };
  }

  if (asset.mountType === 'ceiling') {
    const ceil = getRoomCeilingHeight(room, standards);
    return {
      elevationMm: ceil,
      source: room?.isWetArea || room?.type === 'kitchen' || room?.type === 'bathroom'
        ? `厨卫吊顶标高 (${ceil} mm)`
        : `标准层高顶面 (${ceil} mm)`,
    };
  }

  const looked = lookupStandardValue(standards, asset.defaultElevationKey);
  if (looked) {
    return {
      elevationMm: floorBase + looked.value,
      source: `${looked.label} (${asset.defaultElevationKey} = ${looked.value} mm)${floorBase > 0 ? ` + 地台 ${floorBase} mm` : ''}`,
    };
  }

  if (asset.defaultElevationMm !== undefined) {
    return {
      elevationMm: floorBase + asset.defaultElevationMm,
      source: `资产默认标高 (${asset.defaultElevationMm} mm)${floorBase > 0 ? ` + 地台 ${floorBase} mm` : ''}`,
    };
  }

  return {
    elevationMm: floorBase,
    source: floorBase > 0 ? `抬高地台地面 (${floorBase} mm)` : '室内完成地面 (0 mm)',
  };
}

const ASSET_ID_FALLBACK_ALIASES: Readonly<Record<string, readonly string[]>> = {
  // 卧室床型别名（含真实踩雷项 bed_master_king / king_bed → bed_double 安全回落）
  bed_master_king: ['bed_double', 'bed_guest_minimal', 'bed_single'],
  king_bed: ['bed_double', 'bed_master_king', 'bed_guest_minimal'],
  master_bed: ['bed_double', 'bed_master_king', 'bed_guest_minimal'],
  master_king_bed: ['bed_double', 'bed_master_king'],
  bed_king: ['bed_double', 'bed_master_king'],
  bed_master: ['bed_double', 'bed_master_king'],
  queen_bed: ['bed_double', 'bed_guest_minimal'],
  bed_queen: ['bed_double', 'bed_guest_minimal'],
  double_bed: ['bed_double'],
  california_king_bed: ['bed_double', 'bed_master_king'],
  king_size_bed: ['bed_double', 'bed_master_king'],
  guest_bed: ['bed_guest_minimal', 'bed_double'],
  platform_bed: ['bed_guest_minimal', 'bed_double'],
  minimal_bed: ['bed_guest_minimal', 'bed_double'],
  bed_guest: ['bed_guest_minimal', 'bed_double'],
  single_bed: ['bed_single', 'bed_double'],
  twin_bed: ['bed_single', 'bed_double'],
  kids_bed: ['bed_single', 'bed_double'],
  child_bed: ['bed_single', 'bed_double'],
  bunk_bed: ['bed_single', 'bed_double'],
  cama_matrimonial: ['bed_double'],
  cama_doble: ['bed_double'],
  cama_individual: ['bed_single', 'bed_double'],
  // 独栋泳池、双车位车库门与庭院户外别名
  pool: ['swimming_pool'],
  backyard_pool: ['swimming_pool'],
  outdoor_pool: ['swimming_pool'],
  lap_pool: ['swimming_pool'],
  plunge_pool: ['swimming_pool'],
  piscina: ['swimming_pool'],
  alberca: ['swimming_pool'],
  double_garage_door: ['garage_door_double', 'garage_door'],
  two_car_garage_door: ['garage_door_double', 'garage_door'],
  wide_garage_door: ['garage_door_double', 'garage_door'],
  garage_door_2car: ['garage_door_double', 'garage_door'],
  garage_gate_double: ['garage_door_double', 'garage_door'],
  puerta_garaje_doble: ['garage_door_double', 'garage_door'],
  single_garage_door: ['garage_door', 'garage_door_double'],
  garage_gate: ['garage_door', 'garage_door_double'],
  roller_door: ['garage_door', 'garage_door_double'],
  sectional_door: ['garage_door', 'garage_door_double'],
  overhead_door: ['garage_door', 'garage_door_double'],
  puerta_garaje: ['garage_door', 'garage_door_double'],
  patio_dining_table: ['outdoor_dining_table', 'outdoor_table_round', 'dining_table'],
  garden_dining_table: ['outdoor_dining_table', 'outdoor_table_round', 'dining_table'],
  terrace_dining_table: ['outdoor_dining_table', 'outdoor_table_round', 'dining_table'],
  outdoor_table: ['outdoor_dining_table', 'outdoor_table_round', 'dining_table'],
  outdoor_table_rect: ['outdoor_dining_table', 'dining_table'],
  teak_dining_table: ['outdoor_dining_table', 'dining_table'],
  mesa_exterior: ['outdoor_dining_table', 'outdoor_table_round'],
  patio_table: ['outdoor_table_round', 'outdoor_dining_table'],
  garden_table: ['outdoor_table_round', 'outdoor_dining_table'],
  balcony_table: ['outdoor_table_round', 'outdoor_dining_table'],
  outdoor_chair: ['outdoor_armchair', 'patio_lounge_chair', 'dining_chair'],
  outdoor_dining_chair: ['outdoor_armchair', 'dining_chair'],
  patio_chair: ['outdoor_armchair', 'patio_lounge_chair', 'dining_chair'],
  patio_armchair: ['outdoor_armchair', 'armchair'],
  terrace_chair: ['outdoor_armchair', 'dining_chair'],
  garden_chair: ['outdoor_armchair', 'dining_chair'],
  rattan_chair: ['outdoor_armchair', 'armchair'],
  silla_exterior: ['outdoor_armchair', 'dining_chair'],
  sun_lounger: ['patio_lounge_chair', 'outdoor_armchair'],
  pool_lounger: ['patio_lounge_chair', 'outdoor_armchair'],
  chaise_lounge: ['patio_lounge_chair', 'outdoor_armchair'],
  sunbed: ['patio_lounge_chair', 'outdoor_armchair'],
  beach_chair: ['patio_lounge_chair', 'outdoor_armchair'],
  tumbona: ['patio_lounge_chair', 'outdoor_armchair'],
  umbrella: ['patio_umbrella'],
  sun_umbrella: ['patio_umbrella'],
  pool_umbrella: ['patio_umbrella'],
  cantilever_umbrella: ['patio_umbrella'],
  garden_umbrella: ['patio_umbrella'],
  parasol: ['patio_umbrella'],
  sombrilla: ['patio_umbrella'],
  column: ['arch_column'],
  pillar: ['arch_column'],
  structural_column: ['arch_column'],
  support_column: ['arch_column'],
  terrace_column: ['arch_column'],
  concrete_column: ['arch_column'],
  stone_column: ['arch_column'],
  square_column: ['arch_column'],
  columna: ['arch_column'],
  pilar: ['arch_column'],
  garden_light: ['outdoor_garden_light', 'floor_lamp'],
  lawn_light: ['outdoor_garden_light', 'floor_lamp'],
  bollard_light: ['outdoor_garden_light', 'floor_lamp'],
  pathway_light: ['outdoor_garden_light', 'floor_lamp'],
  courtyard_light: ['outdoor_garden_light', 'floor_lamp'],
  outdoor_lamp: ['outdoor_garden_light', 'floor_lamp'],
  garden_lamp: ['outdoor_garden_light', 'floor_lamp'],
  yard_light: ['outdoor_garden_light', 'floor_lamp'],
  farola_jardin: ['outdoor_garden_light', 'floor_lamp'],
  garden_bed: ['raised_garden_bed', 'indoor_planter', 'potted_plant'],
  planter_box: ['raised_garden_bed', 'indoor_planter', 'potted_plant'],
  vegetable_bed: ['raised_garden_bed', 'indoor_planter'],
  flower_bed: ['raised_garden_bed', 'indoor_planter'],
  herb_garden: ['raised_garden_bed', 'indoor_planter'],
  raised_planter: ['raised_garden_bed', 'indoor_planter'],
  outdoor_planter: ['raised_garden_bed', 'indoor_planter', 'potted_plant'],
  jardinera: ['raised_garden_bed', 'indoor_planter'],
  huerto: ['raised_garden_bed'],
  stepping_stone: ['stepping_stones'],
  garden_pavers: ['stepping_stones'],
  stone_path: ['stepping_stones'],
  paver_stones: ['stepping_stones'],
  walkway_stones: ['stepping_stones'],
  flagstones: ['stepping_stones'],
  piedras_paso: ['stepping_stones'],
  pergola: ['pergola_slatted'],
  gazebo: ['pergola_slatted'],
  trellis: ['pergola_slatted'],
  tree: ['courtyard_tree', 'potted_plant'],
  garden_tree: ['courtyard_tree', 'potted_plant'],
  outdoor_tree: ['courtyard_tree', 'potted_plant'],
  porch_steps: ['entry_steps'],
  entrance_steps: ['entry_steps'],
  front_steps: ['entry_steps'],
  exterior_steps: ['entry_steps'],
  door_steps: ['entry_steps'],
  doorstep: ['entry_steps'],
  // 常见室内客餐厨卫卧书房别名
  sofa: ['sofa_3seat', 'sofa_curved'],
  couch: ['sofa_3seat', 'sofa_curved'],
  sofa_3_seat: ['sofa_3seat'],
  three_seater_sofa: ['sofa_3seat'],
  sectional_sofa: ['sofa_l_shape', 'sofa_3seat'],
  sofa_sectional: ['sofa_l_shape', 'sofa_3seat'],
  l_sofa: ['sofa_l_shape', 'sofa_3seat'],
  corner_sofa: ['sofa_l_shape', 'sofa_3seat'],
  accent_chair: ['armchair', 'dining_chair'],
  lounge_chair: ['armchair', 'patio_lounge_chair'],
  single_sofa: ['armchair'],
  coffee_table: ['coffee_table_rect', 'coffee_table_round_set'],
  center_table: ['coffee_table_rect', 'coffee_table_round_set'],
  end_table: ['side_table_round', 'nightstand'],
  side_table: ['side_table_round', 'nightstand'],
  tv_stand: ['tv_console'],
  tv_cabinet: ['tv_console'],
  media_console: ['tv_console'],
  tv: ['tv_wall'],
  television: ['tv_wall'],
  dining_set: ['dining_table', 'dining_table_round'],
  kitchen_table: ['dining_table'],
  chair: ['dining_chair', 'armchair'],
  barstool: ['bar_stool'],
  counter_stool: ['bar_stool'],
  bedside_table: ['nightstand'],
  bedside_cabinet: ['nightstand'],
  closet: ['wardrobe'],
  armoire: ['wardrobe'],
  corner_wardrobe: ['wardrobe_l_corner', 'wardrobe'],
  l_wardrobe: ['wardrobe_l_corner', 'wardrobe'],
  desk: ['desk_study'],
  study_desk: ['desk_study'],
  work_desk: ['desk_study'],
  computer_desk: ['desk_study'],
  desk_chair: ['office_chair', 'dining_chair'],
  task_chair: ['office_chair', 'dining_chair'],
  bookcase: ['bookshelf'],
  pantry_shelf: ['pantry_shelving', 'bookshelf'],
  pantry_rack: ['pantry_shelving', 'bookshelf'],
  storage_shelving: ['pantry_shelving', 'bookshelf'],
  storage_rack: ['pantry_shelving', 'bookshelf'],
  shelving_unit: ['pantry_shelving', 'bookshelf'],
  double_sink: ['double_vanity', 'bathroom_vanity'],
  dual_vanity: ['double_vanity', 'bathroom_vanity'],
  vanity_double: ['double_vanity', 'bathroom_vanity'],
  vanity: ['bathroom_vanity'],
  bathroom_sink: ['bathroom_vanity'],
  washbasin: ['bathroom_vanity'],
  lavabo: ['bathroom_vanity'],
  toilet: ['toilet_standard'],
  wc: ['toilet_standard'],
  inodoro: ['toilet_standard'],
  tub: ['bathtub'],
  soaking_tub: ['bathtub'],
  freestanding_tub: ['bathtub'],
  bathtub_freestanding: ['bathtub'],
  jacuzzi: ['bathtub'],
  shower: ['shower_enclosure', 'shower_set'],
  shower_cabin: ['shower_enclosure'],
  shower_stall: ['shower_enclosure'],
  fridge: ['fridge_double'],
  refrigerator: ['fridge_double'],
  washer: ['washer_dryer'],
  washing_machine: ['washer_dryer'],
  dryer: ['washer_dryer'],
  stove: ['kitchen_stove_cabinet'],
  cooktop: ['kitchen_stove_cabinet'],
  kitchen_sink: ['kitchen_sink_cabinet'],
  island: ['kitchen_island', 'island_dining_combo'],
  plant: ['potted_plant', 'indoor_planter'],
  houseplant: ['potted_plant', 'indoor_planter'],
  rug: ['rug_rect', 'rug_round'],
  carpet: ['rug_rect', 'rug_round'],
  car: ['car_sedan'],
  sedan: ['car_sedan'],
  suv: ['car_sedan'],
  vehicle: ['car_sedan'],
  tesla: ['car_sedan'],
  ev_charger: ['ev_charger_wallbox'],
  wallbox: ['ev_charger_wallbox'],
  stairs: ['staircase_straight'],
  staircase: ['staircase_straight'],
  u_stairs: ['staircase_u_shape', 'staircase_straight'],
  lamp: ['floor_lamp'],
};

const ASSET_FALLBACK_KEYWORD_RULES: ReadonlyArray<readonly [RegExp, readonly string[]]> = [
  // 泳池 / 双车库门 / 庭院专项（先于通用桌椅灯匹配）
  [/(?:swimming[\s_-]*pool|backyard[\s_-]*pool|outdoor[\s_-]*pool|lap[\s_-]*pool|\bpool\b|游泳池|泳池|piscina|alberca)/i, ['swimming_pool']],
  [/(?:double[\s_-]*garage|two[\s_-]*car[\s_-]*garage|wide[\s_-]*garage|双车位.*车库门|双车库门|宽幅车库门|puerta[\s_-]*garaje[\s_-]*doble)/i, ['garage_door_double', 'garage_door']],
  [/(?:garage[\s_-]*door|roller[\s_-]*door|sectional[\s_-]*door|车库门|卷帘门|puerta[\s_-]*garaje)/i, ['garage_door', 'garage_door_double']],
  [/(?:umbrella|parasol|sombrilla|遮阳伞|太阳伞|悬臂伞|罗马伞)/i, ['patio_umbrella']],
  [/(?:arch[\s_-]*column|structural[\s_-]*column|support[\s_-]*column|\bcolumn\b|\bpillar\b|columna|建筑方柱|支撑方柱|结构柱|露台柱|石材柱|立柱|方柱|柱子)/i, ['arch_column']],
  [/(?:garden[\s_-]*(?:light|lamp)|lawn[\s_-]*(?:light|lamp)|bollard[\s_-]*light|pathway[\s_-]*light|outdoor[\s_-]*(?:light|lamp)|farola|庭院灯|草坪灯|草坪柱灯|户外柱灯|景观灯|步道灯)/i, ['outdoor_garden_light', 'floor_lamp']],
  // Issue #685: 160㎡ 大平层 5 款高定精模家具关键词优先路由
  [/(?:screen[\s_-]*partition|fluted[\s_-]*glass[\s_-]*screen|entry[\s_-]*screen|art[\s_-]*screen|长虹玻璃(?:艺术)?(?:屏风|隔断)|玄关(?:艺术)?屏风|透光(?:玻璃)?屏风|艺术屏风)/i, ['screen_partition']],
  [/(?:bay[\s_-]*window[\s_-]*seat|window[\s_-]*(?:bench|seat|nook)|深飘窗|飘窗(?:软垫|台|卡座|垫)|嵌入式飘窗)/i, ['bay_window_seat']],
  [/(?:shared[\s_-]*long[\s_-]*desk|sofa[\s_-]*back[\s_-]*desk|long[\s_-]*study[\s_-]*desk|沙发背(?:共享)?(?:学习)?长?桌|共享学习长桌|多人书桌|双人学习长桌)/i, ['shared_long_desk', 'desk_study']],
  [/(?:glass[\s_-]*display[\s_-]*cabinet|display[\s_-]*cabinet|showcase[\s_-]*cabinet|wine[\s_-]*display|figurine[\s_-]*cabinet|手办展示柜|发光玻璃(?:酒柜|展示柜)|黑玻展示(?:高)?柜|玻璃展示(?:高)?柜|展示高柜|发光酒柜)/i, ['glass_display_cabinet', 'bookshelf']],
  [/(?:balcony[\s_-]*planter[\s_-]*strip|balcony[\s_-]*planter|linear[\s_-]*planter|阳台(?:整排|连续|石材)?(?:绿植)?花[池槽]|南向阳台花[池槽]|连续石材(?:绿植)?花池)/i, ['balcony_planter_strip', 'raised_garden_bed']],
  [/(?:raised[\s_-]*garden|garden[\s_-]*bed|planter[\s_-]*box|vegetable[\s_-]*bed|flower[\s_-]*bed|jardinera|huerto|种植箱|菜园|花池|花箱)/i, ['raised_garden_bed', 'indoor_planter', 'potted_plant']],
  [/(?:stepping[\s_-]*stones?|garden[\s_-]*pavers?|stone[\s_-]*path|flagstones?|piedras[\s_-]*paso|汀步|石板路|步道石|踏步石)/i, ['stepping_stones']],
  [/(?:(?:outdoor|patio|garden|terrace)[\s_-]*dining[\s_-]*table|teak[\s_-]*table|mesa[\s_-]*exterior|(?:户外|庭院|露台).*餐桌)/i, ['outdoor_dining_table', 'outdoor_table_round', 'dining_table']],
  [/(?:(?:outdoor|patio|garden|terrace)[\s_-]*(?:round[\s_-]*)?table|(?:户外|庭院|露台|阳台).*圆桌)/i, ['outdoor_table_round', 'outdoor_dining_table']],
  [/(?:sun[\s_-]*lounger|chaise[\s_-]*lounge|patio[\s_-]*lounge|sunbed|tumbona|躺椅|沙滩椅)/i, ['patio_lounge_chair', 'outdoor_armchair']],
  [/(?:(?:outdoor|patio|garden|terrace)[\s_-]*(?:arm)?chair|rattan[\s_-]*chair|sill[aó]n[\s_-]*exterior|(?:户外|庭院|露台).*(?:扶手)?椅|编藤椅)/i, ['outdoor_armchair', 'patio_lounge_chair', 'dining_chair']],
  [/(?:pergola|gazebo|trellis|廊架|凉亭|花架|葡萄架)/i, ['pergola_slatted']],
  [/(?:entry[\s_-]*steps?|porch[\s_-]*steps?|front[\s_-]*steps?|exterior[\s_-]*steps?|escalones|入户台阶|室外台阶|门廊台阶|玄关踏步|台阶)/i, ['entry_steps']],
  [/(?:(?:courtyard|garden|outdoor|yard)[\s_-]*tree|\btree\b|arbol|庭院树|景观树|乔木|大树)/i, ['courtyard_tree', 'potted_plant']],
  // 卧室床型
  [/(?:single[\s_-]*bed|twin[\s_-]*bed|kid[\s_-]*bed|child[\s_-]*bed|bed[\s_-]*single|单人床|儿童床)/i, ['bed_single', 'bed_double']],
  [/(?:guest[\s_-]*bed|platform[\s_-]*bed|minimal[\s_-]*bed|bed[\s_-]*guest|客卧床|平板床|极简床)/i, ['bed_guest_minimal', 'bed_double']],
  [/(?:king[\s_-]*bed|master[\s_-]*bed|queen[\s_-]*bed|double[\s_-]*bed|bed[\s_-]*(?:master|king|queen|double)|\bbed\b|cama|主卧.*床|大床|双人床|床)/i, ['bed_double', 'bed_master_king', 'bed_single']],
  // 沙发
  [/(?:sectional|l[\s_-]*shape[\s_-]*sofa|corner[\s_-]*sofa|sofa[\s_-]*l|l型沙发|转角沙发|贵妃沙发)/i, ['sofa_l_shape', 'sofa_3seat']],
  [/(?:curved[\s_-]*sofa|弧形沙发)/i, ['sofa_curved', 'sofa_3seat']],
  [/(?:\bsofa\b|\bcouch\b|loveseat|沙发)/i, ['sofa_3seat', 'sofa_l_shape']],
  // 卫浴洁具
  [/(?:double[\s_-]*vanity|dual[\s_-]*vanity|double[\s_-]*sink|vanity[\s_-]*double|双盆|双人洗手台|双台盆|双洗手盆)/i, ['double_vanity', 'bathroom_vanity']],
  [/(?:mirror[\s_-]*cabinet|medicine[\s_-]*cabinet|浴室镜|镜柜|化妆镜)/i, ['mirror_cabinet']],
  [/(?:vanity|washbasin|bathroom[\s_-]*sink|lavabo|洗手台|浴室柜|洗脸盆|台盆|盥洗台)/i, ['bathroom_vanity']],
  [/(?:bathtub|soaking[\s_-]*tub|\btub\b|jacuzzi|bañera|banera|浴缸|泡澡)/i, ['bathtub']],
  [/(?:toilet|\bwc\b|commode|inodoro|马桶|坐便器)/i, ['toilet_standard']],
  [/(?:shower[\s_-]*(?:enclosure|cabin|stall)|淋浴房|淋浴间)/i, ['shower_enclosure', 'shower_set']],
  [/(?:shower|ducha|淋浴|花洒)/i, ['shower_set', 'shower_enclosure']],
  // 餐厨与收纳
  [/(?:pantry[\s_-]*shel|storage[\s_-]*(?:shel|rack)|shelving|estanter|储藏.*架|置物架|货架|家政高柜)/i, ['pantry_shelving', 'bookshelf']],
  [/(?:kitchen[\s_-]*island|\bisland\b|岛台|中岛)/i, ['kitchen_island', 'island_dining_combo']],
  [/(?:fridge|refrigerator|nevera|冰箱|冷柜)/i, ['fridge_double']],
  [/(?:washer|dryer|laundry|lavadora|洗衣机|烘干机|洗烘)/i, ['washer_dryer']],
  [/(?:range[\s_-]*hood|extractor|油烟机|抽油烟机)/i, ['range_hood']],
  [/(?:stove|cooktop|oven|灶台|燃气灶|炉灶)/i, ['kitchen_stove_cabinet']],
  [/(?:kitchen[\s_-]*sink|水槽柜|厨房水槽|洗菜盆)/i, ['kitchen_sink_cabinet']],
  [/(?:tall[\s_-]*cabinet|高柜|电器柜)/i, ['kitchen_tall_cabinet']],
  [/(?:kitchen[\s_-]*cabinet|base[\s_-]*cabinet|橱柜|地柜)/i, ['kitchen_base_cabinet']],
  // 桌几椅凳
  [/(?:coffee[\s_-]*table|tea[\s_-]*table|center[\s_-]*table|茶几|咖啡桌)/i, ['coffee_table_rect', 'coffee_table_round_set']],
  [/(?:round[\s_-]*dining[\s_-]*table|圆餐桌|圆形餐桌)/i, ['dining_table_round', 'dining_table']],
  [/(?:dining[\s_-]*table|kitchen[\s_-]*table|mesa[\s_-]*comedor|餐桌|饭桌)/i, ['dining_table', 'dining_table_round']],
  [/(?:dressing[\s_-]*table|makeup[\s_-]*table|梳妆台|化妆台)/i, ['dressing_table', 'desk_study']],
  [/(?:\bdesk\b|workstation|escritorio|书桌|办公桌|电脑桌|写字台)/i, ['desk_study']],
  [/(?:nightstand|bedside|side[\s_-]*table|end[\s_-]*table|床头柜|边几|角几)/i, ['nightstand', 'side_table_round']],
  [/(?:\btable\b|mesa|桌子)/i, ['dining_table', 'coffee_table_rect']],
  [/(?:bar[\s_-]*stool|counter[\s_-]*stool|吧台椅|高脚凳|吧凳)/i, ['bar_stool']],
  [/(?:office[\s_-]*chair|desk[\s_-]*chair|task[\s_-]*chair|办公椅|书椅|电脑椅)/i, ['office_chair', 'dining_chair']],
  [/(?:armchair|accent[\s_-]*chair|club[\s_-]*chair|单人沙发|休闲椅|扶手椅)/i, ['armchair', 'dining_chair']],
  [/(?:bed[\s_-]*bench|床尾凳)/i, ['bed_bench']],
  [/(?:shoe[\s_-]*bench|entry[\s_-]*bench|换鞋凳|鞋凳)/i, ['shoe_bench']],
  [/(?:\bchair\b|\bstool\b|\bbench\b|silla|餐椅|椅子|凳子)/i, ['dining_chair', 'armchair']],
  // 柜架、影音、绿植、车辆与楼梯
  [/(?:corner[\s_-]*wardrobe|l[\s_-]*wardrobe|walk[\s_-]*in[\s_-]*closet|转角衣柜|l型衣柜|衣帽间)/i, ['wardrobe_l_corner', 'wardrobe']],
  [/(?:wardrobe|closet|armoire|armario|衣柜|衣橱|壁橱)/i, ['wardrobe']],
  [/(?:bookshelf|bookcase|书柜|书架)/i, ['bookshelf']],
  [/(?:tv[\s_-]*(?:console|cabinet|stand)|media[\s_-]*console|电视柜|影音柜)/i, ['tv_console']],
  [/(?:\btv\b|television|电视墙|电视机|电视)/i, ['tv_wall']],
  [/(?:sideboard|buffet|credenza|餐边柜|边柜)/i, ['sideboard']],
  [/(?:entry[\s_-]*cabinet|shoe[\s_-]*cabinet|玄关柜|鞋柜|门厅柜)/i, ['entry_cabinet']],
  [/(?:\brug\b|carpet|alfombra|地毯)/i, ['rug_rect', 'rug_round']],
  [/(?:plant|foliage|planter|fern|monstera|planta|绿植|盆栽|植物|花盆|琴叶榕|龟背竹)/i, ['potted_plant', 'indoor_planter']],
  [/(?:floor[\s_-]*lamp|standing[\s_-]*lamp|\blamp\b|落地灯|台灯)/i, ['floor_lamp']],
  [/(?:artwork|painting|wall[\s_-]*art|装饰画|挂画|画框)/i, ['artwork_frame']],
  [/(?:\bcar\b|sedan|\bsuv\b|vehicle|tesla|coche|汽车|轿车|电车|车辆)/i, ['car_sedan']],
  [/(?:u[\s_-]*stair|double[\s_-]*flight|u型楼梯|双跑楼梯)/i, ['staircase_u_shape', 'staircase_straight']],
  [/(?:stair|escalera|楼梯)/i, ['staircase_straight']],
];

function pickAvailableCandidate(
  candidates: readonly string[],
  hasAsset?: (id: string) => boolean
): string | undefined {
  if (!hasAsset) return candidates[0];
  for (const id of candidates) {
    if (hasAsset(id)) return id;
  }
  return undefined;
}

/**
 * 确定性语义别名与兜底解析器：
 * 当上游 AI 或历史项目 JSON 输出库外 `assetId`（例如 `bed_master_king` / `king_bed` / 未知桌椅）时，
 * 优先按精确别名表、再按中英西关键词规则回落至库内最贴近的真实资产，杜绝静默跳过导致空房。
 */
export function resolveFallbackAssetId(
  rawId: string,
  label?: string,
  hasAsset?: (id: string) => boolean
): string | undefined {
  const normalizedId = rawId
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');

  if (normalizedId) {
    const exactCandidates = ASSET_ID_FALLBACK_ALIASES[normalizedId];
    if (exactCandidates) {
      const picked = pickAvailableCandidate(exactCandidates, hasAsset);
      if (picked) return picked;
    }
  }

  const combined = `${rawId} ${label ?? ''}`.trim();
  if (!combined) return undefined;

  for (const [pattern, candidates] of ASSET_FALLBACK_KEYWORD_RULES) {
    if (pattern.test(combined)) {
      const picked = pickAvailableCandidate(candidates, hasAsset);
      if (picked) return picked;
    }
  }
  return undefined;
}

/**
 * 空间锚点求解器：
 * 将声明式的 wall_attach / corner_attach / relative_to / world 物品批量解析为精确毫米级 3D 位姿。
 */
export function solvePlacements(
  plan: FloorPlanSpec,
  items: ItemSpec[],
  standards: ResidentialStandards,
  getAsset: (assetId: string) => AssetDefinition | undefined
): { resolved: ResolvedItem[]; missingAssetItems: ItemSpec[] } {
  const wallMap = new Map<string, WallGeometryInfo>();
  for (const w of plan.walls) {
    wallMap.set(w.id, getWallGeometry(w, standards));
  }

  const openingMap = new Map<string, OpeningSpec>();
  for (const o of plan.openings) {
    openingMap.set(o.id, o);
  }

  const roomMap = new Map<string, RoomSpec>();
  const roomCentroids = new Map<string, Vec2Mm>();
  for (const r of plan.rooms) {
    roomMap.set(r.id, r);
    roomCentroids.set(r.id, getPolygonCentroid(r.polygon));
  }

  const resolvedMap = new Map<string, ResolvedItem>();
  const missingAssetItems: ItemSpec[] = [];

  // 多轮拓扑解析，确保 relative_to 链条按依赖顺序完成
  let pending = [...items];
  const maxPasses = Math.max(4, items.length + 1);

  for (let pass = 0; pass < maxPasses && pending.length > 0; pass++) {
    const nextPending: ItemSpec[] = [];
    let progress = false;

    for (const spec of pending) {
      let asset = getAsset(spec.assetId);
      let fallbackFromId: string | undefined;
      if (!asset) {
        const fallbackId = resolveFallbackAssetId(spec.assetId, spec.label, (id) => Boolean(getAsset(id)));
        if (fallbackId) {
          asset = getAsset(fallbackId);
          if (asset) fallbackFromId = spec.assetId;
        }
      }
      if (!asset) {
        missingAssetItems.push(spec);
        progress = true;
        continue;
      }

      if (spec.placement.mode === 'relative_to' && !resolvedMap.has(spec.placement.targetItemId)) {
        if (pass < maxPasses - 1) {
          nextPending.push(spec);
          continue;
        }
      }

      const size: DimensionsMm = {
        width: spec.size?.width ?? asset.defaultSize.width,
        depth: spec.size?.depth ?? asset.defaultSize.depth,
        height: spec.size?.height ?? asset.defaultSize.height,
      };
      const room = spec.roomId ? roomMap.get(spec.roomId) : undefined;

      const solved = solveSingleItem(
        spec,
        asset,
        size,
        room,
        wallMap,
        openingMap,
        roomCentroids,
        resolvedMap,
        standards
      );
      if (fallbackFromId) {
        solved.placementSummary = `${solved.placementSummary} [语义兜底: ${fallbackFromId} → ${asset.id}]`;
      }
      resolvedMap.set(spec.id, solved);
      progress = true;
    }

    pending = nextPending;
    if (!progress) break;
  }

  // 保持原始顺序输出，并对非手工样板的室内自由家具施加最终防穿墙安全网（含历史存量项目 JSON）
  const rawResolved: ResolvedItem[] = [];
  for (const spec of items) {
    const r = resolvedMap.get(spec.id);
    if (r) rawResolved.push(r);
  }
  const resolved = enforceIndoorFurnitureSafetyNet(plan, rawResolved, standards);
  return { resolved, missingAssetItems };
}

function solveSingleItem(
  spec: ItemSpec,
  asset: AssetDefinition,
  size: DimensionsMm,
  room: RoomSpec | undefined,
  wallMap: Map<string, WallGeometryInfo>,
  openingMap: Map<string, OpeningSpec>,
  roomCentroids: Map<string, Vec2Mm>,
  resolvedMap: Map<string, ResolvedItem>,
  standards: ResidentialStandards
): ResolvedItem {
  const p = spec.placement;
  let xMm = 0;
  let yMm = 0;
  let rotationRad = 0;
  let placementSummary = '';
  let warning: string | undefined;
  let explicitElevation: number | undefined = p.elevation;

  if (p.mode === 'world') {
    xMm = p.position[0];
    yMm = p.position[1];
    rotationRad = THREE.MathUtils.degToRad(p.rotationDeg ?? 0);
    placementSummary = `平面自由定位 (${Math.round(xMm)}, ${Math.round(yMm)}) mm · 朝向 ${p.rotationDeg ?? 0}°`;
  } else if (p.mode === 'wall_attach') {
    const wallGeo = wallMap.get(p.wallId);
    if (!wallGeo) {
      warning = `未找到目标墙体 ${p.wallId}，已降级到原点`;
      placementSummary = `贴墙定位失败 (${p.wallId} 不存在)`;
    } else {
      const targetRoomId = p.roomId ?? spec.roomId;
      const side = resolveWallSide(wallGeo, p.side, targetRoomId, roomCentroids);
      const normal = side === 'right' ? wallGeo.normalRight : wallGeo.normalLeft;
      const anchor = p.anchor ?? 'start';
      let sAlong = wallGeo.length / 2;

      if (anchor === 'start') {
        sAlong = p.offsetAlongWall ?? size.width / 2;
      } else if (anchor === 'end') {
        sAlong = wallGeo.length - (p.offsetAlongWall ?? size.width / 2);
      } else if (anchor === 'center') {
        sAlong = wallGeo.length / 2 + (p.offsetAlongWall ?? 0);
      } else if (
        anchor === 'opening_latch' ||
        anchor === 'opening_hinge' ||
        anchor === 'opening_center'
      ) {
        const opening = p.openingId ? openingMap.get(p.openingId) : undefined;
        if (!opening) {
          warning = `未找到参考门窗洞口 ${p.openingId ?? '(未指定)'}`;
          sAlong = p.offsetAlongWall ?? wallGeo.length / 2;
        } else {
          const oDim = getOpeningDimensions(opening, standards);
          const hingeAt = opening.hingeAt ?? 'start';
          const defaultClear =
            asset.category === 'mep' ? standards.mep.switchDoorOffset : 150;
          const clearGap = p.offsetAlongWall ?? defaultClear;

          if (anchor === 'opening_center') {
            sAlong = opening.offsetAlongWall + (p.offsetAlongWall ?? 0);
          } else {
            const isStartSide =
              (anchor === 'opening_hinge' && hingeAt === 'start') ||
              (anchor === 'opening_latch' && hingeAt === 'end');
            if (isStartSide) {
              sAlong = opening.offsetAlongWall - oDim.width / 2 - clearGap - size.width / 2;
            } else {
              sAlong = opening.offsetAlongWall + oDim.width / 2 + clearGap + size.width / 2;
            }
          }
        }
      }

      const depthOffset = asset.pivotZ === 'center' ? size.depth / 2 : 0;
      const distFromCenterline = wallGeo.thickness / 2 + (p.wallGap ?? 0) + depthOffset;
      xMm = wallGeo.wall.start[0] + wallGeo.tx * sAlong + normal[0] * distFromCenterline;
      yMm = wallGeo.wall.start[1] + wallGeo.ty * sAlong + normal[1] * distFromCenterline;
      rotationRad =
        facingToRotationY(normal[0], normal[1]) +
        THREE.MathUtils.degToRad(p.extraRotationDeg ?? 0);

      const anchorText: Record<string, string> = {
        start: '墙起点偏移',
        end: '墙终点偏移',
        center: '墙中点偏移',
        opening_latch: `门洞 ${p.openingId ?? ''} 锁侧`,
        opening_hinge: `门洞 ${p.openingId ?? ''} 合页侧`,
        opening_center: `门窗 ${p.openingId ?? ''} 居中`,
      };
      placementSummary = `贴墙 ${p.wallId} (${side === 'right' ? '右侧/室内' : '左侧'}) · ${anchorText[anchor]} ${Math.round(p.offsetAlongWall ?? 0)} mm`;
    }
  } else if (p.mode === 'corner_attach') {
    const wallA = wallMap.get(p.wallAId);
    const wallB = wallMap.get(p.wallBId);
    if (!wallA || !wallB) {
      warning = `墙角定位失败：缺少墙体 ${p.wallAId} 或 ${p.wallBId}`;
      placementSummary = warning;
    } else {
      const targetRoomId = p.roomId ?? spec.roomId;
      const primary = p.primaryWall === 'B' ? wallB : wallA;
      const secondary = p.primaryWall === 'B' ? wallA : wallB;

      const sideP = resolveWallSide(primary, undefined, targetRoomId, roomCentroids);
      const sideS = resolveWallSide(secondary, undefined, targetRoomId, roomCentroids);
      const nP = sideP === 'right' ? primary.normalRight : primary.normalLeft;
      const nS = sideS === 'right' ? secondary.normalRight : secondary.normalLeft;

      // 两墙内表面直线求交点
      const pFacePoint: Vec2Mm = [
        primary.wall.start[0] + nP[0] * (primary.thickness / 2),
        primary.wall.start[1] + nP[1] * (primary.thickness / 2),
      ];
      const sFacePoint: Vec2Mm = [
        secondary.wall.start[0] + nS[0] * (secondary.thickness / 2),
        secondary.wall.start[1] + nS[1] * (secondary.thickness / 2),
      ];
      const innerCorner = intersectLines2D(
        pFacePoint,
        [primary.tx, primary.ty],
        sFacePoint,
        [secondary.tx, secondary.ty]
      );

      if (!innerCorner) {
        warning = `墙体 ${p.wallAId} 与 ${p.wallBId} 平行，无法形成墙角`;
        placementSummary = warning;
      } else {
        // 沿主墙离开次墙进入室内的方向
        const dotDir = primary.tx * nS[0] + primary.ty * nS[1];
        const dirSign = dotDir >= 0 ? 1 : -1;
        const alongShift = size.width / 2 + (p.offsetAlongPrimary ?? 0) + (p.offsetFromSecondary ?? 0);
        const outShift = asset.pivotZ === 'center' ? size.depth / 2 : 0;

        xMm = innerCorner[0] + primary.tx * dirSign * alongShift + nP[0] * outShift;
        yMm = innerCorner[1] + primary.ty * dirSign * alongShift + nP[1] * outShift;
        rotationRad = facingToRotationY(nP[0], nP[1]);
        placementSummary = `墙角对齐 (${primary.wall.id} × ${secondary.wall.id})`;
      }
    }
  } else if (p.mode === 'relative_to') {
    const target = resolvedMap.get(p.targetItemId);
    if (!target) {
      warning = `未找到相对参考物体 ${p.targetItemId}`;
      placementSummary = warning;
    } else {
      const tRot = target.rotationRad;
      const fwdX = Math.sin(tRot);
      const fwdY = Math.cos(tRot);
      const rightX = Math.cos(tRot);
      const rightY = -Math.sin(tRot);

      const tZMin = target.asset.pivotZ === 'back' ? 0 : -target.size.depth / 2;
      const tZMax = target.asset.pivotZ === 'back' ? target.size.depth : target.size.depth / 2;
      const tZMid = (tZMin + tZMax) / 2;
      const tCenterX = target.xMm + fwdX * tZMid;
      const tCenterY = target.yMm + fwdY * tZMid;

      const gap = p.gap ?? 0;
      const lat = p.lateralOffset ?? 0;
      rotationRad = tRot + THREE.MathUtils.degToRad(p.rotationOffsetDeg ?? 0);

      const itemFwdX = Math.sin(rotationRad);
      const itemFwdY = Math.cos(rotationRad);
      // 物品旋转后在目标前向/右向上的投影半尺寸
      const relAngle = THREE.MathUtils.degToRad(p.rotationOffsetDeg ?? 0);
      const halfAlongFwd =
        (Math.abs(Math.cos(relAngle)) * size.depth + Math.abs(Math.sin(relAngle)) * size.width) / 2;
      const halfAlongRight =
        (Math.abs(Math.cos(relAngle)) * size.width + Math.abs(Math.sin(relAngle)) * size.depth) / 2;

      let itemCenterX = tCenterX;
      let itemCenterY = tCenterY;

      if (p.relation === 'front') {
        const dist = target.size.depth / 2 + gap + halfAlongFwd;
        itemCenterX = tCenterX + fwdX * dist + rightX * lat;
        itemCenterY = tCenterY + fwdY * dist + rightY * lat;
      } else if (p.relation === 'back') {
        const dist = target.size.depth / 2 + gap + halfAlongFwd;
        itemCenterX = tCenterX - fwdX * dist + rightX * lat;
        itemCenterY = tCenterY - fwdY * dist + rightY * lat;
      } else if (p.relation === 'left' || p.relation === 'right') {
        const sign = p.relation === 'right' ? 1 : -1;
        const dist = target.size.width / 2 + gap + halfAlongRight;
        if (target.asset.pivotZ === 'back' && asset.pivotZ === 'back' && Math.abs(relAngle) < 0.01) {
          // 贴墙家具并排（如床头柜紧邻大床）：默认后背齐平，更符合室内设计习惯
          itemCenterX = target.xMm + rightX * sign * dist + fwdX * (size.depth / 2 + lat);
          itemCenterY = target.yMm + rightY * sign * dist + fwdY * (size.depth / 2 + lat);
        } else {
          itemCenterX = tCenterX + rightX * sign * dist + fwdX * lat;
          itemCenterY = tCenterY + rightY * sign * dist + fwdY * lat;
        }
      } else if (p.relation === 'on_top') {
        itemCenterX = tCenterX + rightX * lat;
        itemCenterY = tCenterY + rightY * lat;
        if (explicitElevation === undefined) {
          const targetTop =
            target.asset.pivotY === 'bottom'
              ? target.elevationMm + target.size.height
              : target.asset.pivotY === 'center'
                ? target.elevationMm + target.size.height / 2
                : target.elevationMm;
          explicitElevation = targetTop + gap;
        }
      } else if (p.relation === 'above' || p.relation === 'center_above') {
        itemCenterX = tCenterX + rightX * lat;
        itemCenterY = tCenterY + rightY * lat;
      }

      // 将视觉中心还原为物品自身 pivotZ 原点
      if (asset.pivotZ === 'back') {
        xMm = itemCenterX - itemFwdX * (size.depth / 2);
        yMm = itemCenterY - itemFwdY * (size.depth / 2);
      } else {
        xMm = itemCenterX;
        yMm = itemCenterY;
      }

      const relName: Record<string, string> = {
        front: '正前方',
        back: '正后方',
        left: '左侧',
        right: '右侧',
        on_top: '台面之上',
        above: '正上方',
        center_above: '居中正上方',
      };
      placementSummary = `相对 ${target.spec.label ?? target.asset.nameZh} (${relName[p.relation]} ${gap} mm)`;
    }
  }

  const elev = resolveItemElevation(asset, room, standards, explicitElevation);
  const footprintCornersMm = computeFootprintCorners(xMm, yMm, size, asset.pivotZ, rotationRad);

  const zMidOffset = asset.pivotZ === 'back' ? size.depth / 2 : 0;
  const worldCenterX = xMm + Math.sin(rotationRad) * zMidOffset;
  const worldCenterZ = yMm + Math.cos(rotationRad) * zMidOffset;
  let worldCenterY = elev.elevationMm + size.height / 2;
  if (asset.pivotY === 'center') worldCenterY = elev.elevationMm;
  if (asset.pivotY === 'top') worldCenterY = elev.elevationMm - size.height / 2;

  return {
    spec,
    asset,
    xMm,
    yMm,
    elevationMm: elev.elevationMm,
    rotationRad,
    size,
    footprintCornersMm,
    worldCenterMm: { x: worldCenterX, y: worldCenterY, z: worldCenterZ },
    placementSummary,
    elevationSource: elev.source,
    warning,
  };
}
