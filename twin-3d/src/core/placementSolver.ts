import * as THREE from 'three';
import { enforceDoorClearanceAndEntryFlow } from './doorClearanceSolver';
import { enforceIndoorFurnitureSafetyNet } from './furniturePlacementGuard';
import { RENDERED_FULL_WALL_MAX_HEIGHT_MM } from './geometryUtils';
import { lookupStandardValue } from './standards';
import type {
  AssetDefinition, DimensionsMm, FloorPlanSpec, ItemSpec, OpeningSpec,
  ResidentialStandards, ResolvedItem, RoomSpec, Vec2Mm, WallSpec,
} from './types';

export interface WallGeometryInfo {
  wall: WallSpec; length: number; tx: number; ty: number;
  normalRight: Vec2Mm; normalLeft: Vec2Mm; thickness: number; height: number;
  rotationY: number; mid: Vec2Mm;
}

export function getWallGeometry(wall: WallSpec, standards: ResidentialStandards): WallGeometryInfo {
  const dx = wall.end[0] - wall.start[0], dy = wall.end[1] - wall.start[1];
  const length = Math.hypot(dx, dy) || 1, tx = dx / length, ty = dy / length;
  const a = standards.architecture;
  const defaultThick = wall.type === 'exterior' ? a.exteriorWallThickness : wall.type === 'partition' ? a.lightPartitionThickness : a.interiorWallThickness;
  const defaultHeight = wall.type === 'half' ? a.halfWallHeight : a.ceilingHeight;
  return {
    wall, length, tx, ty, normalRight: [-ty, tx], normalLeft: [ty, -tx],
    thickness: wall.thickness ?? defaultThick, height: wall.height ?? defaultHeight,
    rotationY: Math.atan2(-ty, tx), mid: [(wall.start[0] + wall.end[0]) / 2, (wall.start[1] + wall.end[1]) / 2],
  };
}

export function getOpeningDimensions(opening: OpeningSpec, standards: ResidentialStandards): { width: number; height: number; sillHeight: number } {
  const a = standards.architecture;
  const defaults: Record<string, [number, number, number]> = {
    entry_door: [a.entryDoorWidth, a.entryDoorHeight, 0],
    interior_door: [a.bedroomDoorWidth, a.bedroomDoorHeight, 0],
    sliding_door: [1600, a.bedroomDoorHeight, 0],
    garage_door: [a.garageDoorWidth, a.garageDoorHeight, 0],
    archway: [1200, 2200, 0],
    bay_window: [1800, a.bayWindowHeight, a.bayWindowSill],
    floor_window: [2200, a.floorWindowHeight, a.floorWindowSill],
    standard_window: [1500, a.standardWindowHeight, a.standardWindowSill],
  };
  const [dw, dh, ds] = defaults[opening.type] ?? defaults.standard_window;
  return { width: opening.width ?? dw, height: opening.height ?? dh, sillHeight: opening.sillHeight ?? ds };
}

export function getPolygonAreaSqm(polygon: Vec2Mm[]): number {
  if (polygon.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < polygon.length; i++) {
    const [x1, y1] = polygon[i], [x2, y2] = polygon[(i + 1) % polygon.length];
    sum += x1 * y2 - x2 * y1;
  }
  return (Math.abs(sum) * 0.5) / 1_000_000;
}

export function getPolygonCentroid(polygon: Vec2Mm[]): Vec2Mm {
  if (polygon.length === 0) return [0, 0];
  let signedArea = 0, cx = 0, cy = 0;
  for (let i = 0; i < polygon.length; i++) {
    const [x0, y0] = polygon[i], [x1, y1] = polygon[(i + 1) % polygon.length];
    const cross = x0 * y1 - x1 * y0;
    signedArea += cross; cx += (x0 + x1) * cross; cy += (y0 + y1) * cross;
  }
  if (Math.abs(signedArea) < 1e-3) {
    return [polygon.reduce((acc, p) => acc + p[0], 0) / polygon.length, polygon.reduce((acc, p) => acc + p[1], 0) / polygon.length];
  }
  const factor = 1 / (3 * signedArea);
  return [cx * factor, cy * factor];
}

export function resolveWallSide(
  wallGeo: WallGeometryInfo, side: 'left' | 'right' | undefined, roomId: string | undefined, roomCentroids: Map<string, Vec2Mm>
): 'left' | 'right' {
  if (side) return side;
  const c = roomId ? roomCentroids.get(roomId) : undefined;
  if (c) return (c[0] - wallGeo.mid[0]) * wallGeo.normalRight[0] + (c[1] - wallGeo.mid[1]) * wallGeo.normalRight[1] >= 0 ? 'right' : 'left';
  return 'right';
}

export const facingToRotationY = (dx: number, dy: number): number => Math.atan2(dx, dy);

export function localToWorld2D(originX: number, originY: number, rotationRad: number, lx: number, lz: number): Vec2Mm {
  const c = Math.cos(rotationRad), s = Math.sin(rotationRad);
  return [originX + lx * c + lz * s, originY - lx * s + lz * c];
}

export function computeFootprintCorners(xMm: number, yMm: number, size: DimensionsMm, pivotZ: 'back' | 'center', rotationRad: number): Vec2Mm[] {
  const hw = size.width / 2, zMin = pivotZ === 'back' ? 0 : -size.depth / 2, zMax = pivotZ === 'back' ? size.depth : size.depth / 2;
  return [
    localToWorld2D(xMm, yMm, rotationRad, -hw, zMin),
    localToWorld2D(xMm, yMm, rotationRad, hw, zMin),
    localToWorld2D(xMm, yMm, rotationRad, hw, zMax),
    localToWorld2D(xMm, yMm, rotationRad, -hw, zMax),
  ];
}

function intersectLines2D(p1: Vec2Mm, d1: Vec2Mm, p2: Vec2Mm, d2: Vec2Mm): Vec2Mm | null {
  const det = d1[0] * d2[1] - d1[1] * d2[0];
  if (Math.abs(det) < 1e-6) return null;
  const t = ((p2[0] - p1[0]) * d2[1] - (p2[1] - p1[1]) * d2[0]) / det;
  return [p1[0] + t * d1[0], p1[1] + t * d1[1]];
}

const WET_CEILING_TYPES = new Set(['kitchen', 'bathroom', 'laundry', 'utility']);

function getRoomCeilingHeight(room: RoomSpec | undefined, standards: ResidentialStandards): number {
  if (!room) return standards.architecture.ceilingHeight;
  if (room.ceilingHeight !== undefined) return room.ceilingHeight;
  if (room.type === 'garage') return standards.architecture.garageCeilingHeight;
  if (room.type === 'terrace' || room.type === 'porch') return standards.architecture.ceilingHeight;
  if (room.isWetArea || WET_CEILING_TYPES.has(room.type)) return standards.architecture.wetAreaCeilingHeight;
  return standards.architecture.ceilingHeight;
}

function resolveItemElevation(
  asset: AssetDefinition, room: RoomSpec | undefined, standards: ResidentialStandards, explicitElevation?: number
): { elevationMm: number; source: string } {
  const floorBase = room?.floorElevationMm ?? 0;
  const suffix = floorBase > 0 ? ` + 地台 ${floorBase} mm` : '';
  if (explicitElevation !== undefined) return { elevationMm: explicitElevation, source: `显式覆写 (${explicitElevation} mm)` };
  if (asset.mountType === 'ceiling') {
    const ceil = getRoomCeilingHeight(room, standards);
    const isWet = room?.isWetArea || room?.type === 'kitchen' || room?.type === 'bathroom';
    return { elevationMm: ceil, source: isWet ? `厨卫吊顶标高 (${ceil} mm)` : `标准层高顶面 (${ceil} mm)` };
  }
  const looked = lookupStandardValue(standards, asset.defaultElevationKey);
  if (looked) return { elevationMm: floorBase + looked.value, source: `${looked.label} (${asset.defaultElevationKey} = ${looked.value} mm)${suffix}` };
  if (asset.defaultElevationMm !== undefined) return { elevationMm: floorBase + asset.defaultElevationMm, source: `资产默认标高 (${asset.defaultElevationMm} mm)${suffix}` };
  return { elevationMm: floorBase, source: floorBase > 0 ? `抬高地台地面 (${floorBase} mm)` : '室内完成地面 (0 mm)' };
}

function buildAliasMap(groups: ReadonlyArray<readonly [readonly string[], readonly string[]]>): Readonly<Record<string, readonly string[]>> {
  const out: Record<string, readonly string[]> = {};
  for (const [keys, candidates] of groups) for (const k of keys) out[k] = candidates;
  return out;
}

const ASSET_ID_FALLBACK_ALIASES = buildAliasMap([
  [['bed_master_king'], ['bed_double', 'bed_guest_minimal', 'bed_single']],
  [['king_bed', 'master_bed'], ['bed_double', 'bed_master_king', 'bed_guest_minimal']],
  [['master_king_bed', 'bed_king', 'bed_master', 'california_king_bed', 'king_size_bed'], ['bed_double', 'bed_master_king']],
  [['queen_bed', 'bed_queen'], ['bed_double', 'bed_guest_minimal']],
  [['double_bed', 'cama_matrimonial', 'cama_doble'], ['bed_double']],
  [['guest_bed', 'platform_bed', 'minimal_bed', 'bed_guest'], ['bed_guest_minimal', 'bed_double']],
  [['single_bed', 'twin_bed', 'kids_bed', 'child_bed', 'bunk_bed', 'cama_individual'], ['bed_single', 'bed_double']],
  [['pool', 'backyard_pool', 'outdoor_pool', 'lap_pool', 'plunge_pool', 'piscina', 'alberca'], ['swimming_pool']],
  [['double_garage_door', 'two_car_garage_door', 'wide_garage_door', 'garage_door_2car', 'garage_gate_double', 'puerta_garaje_doble'], ['garage_door_double', 'garage_door']],
  [['single_garage_door', 'garage_gate', 'roller_door', 'sectional_door', 'overhead_door', 'puerta_garaje'], ['garage_door', 'garage_door_double']],
  [['patio_dining_table', 'garden_dining_table', 'terrace_dining_table', 'outdoor_table'], ['outdoor_dining_table', 'outdoor_table_round', 'dining_table']],
  [['outdoor_table_rect', 'teak_dining_table'], ['outdoor_dining_table', 'dining_table']],
  [['mesa_exterior'], ['outdoor_dining_table', 'outdoor_table_round']],
  [['patio_table', 'garden_table', 'balcony_table'], ['outdoor_table_round', 'outdoor_dining_table']],
  [['outdoor_chair', 'patio_chair'], ['outdoor_armchair', 'patio_lounge_chair', 'dining_chair']],
  [['outdoor_dining_chair', 'terrace_chair', 'garden_chair', 'silla_exterior'], ['outdoor_armchair', 'dining_chair']],
  [['patio_armchair', 'rattan_chair'], ['outdoor_armchair', 'armchair']],
  [['sun_lounger', 'pool_lounger', 'chaise_lounge', 'sunbed', 'beach_chair', 'tumbona'], ['patio_lounge_chair', 'outdoor_armchair']],
  [['umbrella', 'sun_umbrella', 'pool_umbrella', 'cantilever_umbrella', 'garden_umbrella', 'parasol', 'sombrilla'], ['patio_umbrella']],
  [['column', 'pillar', 'structural_column', 'support_column', 'terrace_column', 'concrete_column', 'stone_column', 'square_column', 'columna', 'pilar'], ['arch_column']],
  [['garden_light', 'lawn_light', 'bollard_light', 'pathway_light', 'courtyard_light', 'outdoor_lamp', 'garden_lamp', 'yard_light', 'farola_jardin'], ['outdoor_garden_light', 'floor_lamp']],
  [['garden_bed', 'planter_box', 'outdoor_planter'], ['raised_garden_bed', 'indoor_planter', 'potted_plant']],
  [['vegetable_bed', 'flower_bed', 'herb_garden', 'raised_planter', 'jardinera'], ['raised_garden_bed', 'indoor_planter']],
  [['huerto'], ['raised_garden_bed']],
  [['stepping_stone', 'garden_pavers', 'stone_path', 'paver_stones', 'walkway_stones', 'flagstones', 'piedras_paso'], ['stepping_stones']],
  [['pergola', 'gazebo', 'trellis'], ['pergola_slatted']],
  [['tree', 'garden_tree', 'outdoor_tree'], ['courtyard_tree', 'potted_plant']],
  [['porch_steps', 'entrance_steps', 'front_steps', 'exterior_steps', 'door_steps', 'doorstep'], ['entry_steps']],
  [['sofa', 'couch'], ['sofa_3seat', 'sofa_curved']],
  [['sofa_3_seat', 'three_seater_sofa'], ['sofa_3seat']],
  [['sectional_sofa', 'sofa_sectional', 'l_sofa', 'corner_sofa'], ['sofa_l_shape', 'sofa_3seat']],
  [['accent_chair'], ['armchair', 'dining_chair']],
  [['lounge_chair'], ['armchair', 'patio_lounge_chair']],
  [['single_sofa'], ['armchair']],
  [['coffee_table', 'center_table'], ['coffee_table_rect', 'coffee_table_round_set']],
  [['end_table', 'side_table'], ['side_table_round', 'nightstand']],
  [['tv_stand', 'tv_cabinet', 'media_console'], ['tv_console']],
  [['tv', 'television'], ['tv_wall']],
  [['dining_set'], ['dining_table', 'dining_table_round']],
  [['kitchen_table'], ['dining_table']],
  [['chair'], ['dining_chair', 'armchair']],
  [['barstool', 'counter_stool'], ['bar_stool']],
  [['bedside_table', 'bedside_cabinet'], ['nightstand']],
  [['closet', 'armoire'], ['wardrobe']],
  [['corner_wardrobe', 'l_wardrobe'], ['wardrobe_l_corner', 'wardrobe']],
  [['desk', 'study_desk', 'work_desk', 'computer_desk'], ['desk_study']],
  [['desk_chair', 'task_chair'], ['office_chair', 'dining_chair']],
  [['bookcase'], ['bookshelf']],
  [['pantry_shelf', 'pantry_rack', 'storage_shelving', 'storage_rack', 'shelving_unit'], ['pantry_shelving', 'bookshelf']],
  [['double_sink', 'dual_vanity', 'vanity_double'], ['double_vanity', 'bathroom_vanity']],
  [['vanity', 'bathroom_sink', 'washbasin', 'lavabo'], ['bathroom_vanity']],
  [['toilet', 'wc', 'inodoro'], ['toilet_standard']],
  [['tub', 'soaking_tub', 'freestanding_tub', 'bathtub_freestanding', 'jacuzzi'], ['bathtub']],
  [['shower'], ['shower_enclosure', 'shower_set']],
  [['shower_cabin', 'shower_stall'], ['shower_enclosure']],
  [['fridge', 'refrigerator'], ['fridge_double']],
  [['washer', 'washing_machine', 'dryer'], ['washer_dryer']],
  [['stove', 'cooktop'], ['kitchen_stove_cabinet']],
  [['kitchen_sink'], ['kitchen_sink_cabinet']],
  [['island'], ['kitchen_island', 'island_dining_combo']],
  [['plant', 'houseplant'], ['potted_plant', 'indoor_planter']],
  [['rug', 'carpet'], ['rug_rect', 'rug_round']],
  [['car', 'sedan', 'suv', 'vehicle', 'tesla'], ['car_sedan']],
  [['ev_charger', 'wallbox'], ['ev_charger_wallbox']],
  [['stairs', 'staircase'], ['staircase_straight']],
  [['u_stairs'], ['staircase_u_shape', 'staircase_straight']],
  [['lamp'], ['floor_lamp']],
]);

const ASSET_FALLBACK_KEYWORD_RULES: ReadonlyArray<readonly [RegExp, readonly string[]]> = [
  [/(?:swimming[\s_-]*pool|backyard[\s_-]*pool|outdoor[\s_-]*pool|lap[\s_-]*pool|\bpool\b|游泳池|泳池|piscina|alberca)/i, ['swimming_pool']],
  [/(?:double[\s_-]*garage|two[\s_-]*car[\s_-]*garage|wide[\s_-]*garage|双车位.*车库门|双车库门|宽幅车库门|puerta[\s_-]*garaje[\s_-]*doble)/i, ['garage_door_double', 'garage_door']],
  [/(?:garage[\s_-]*door|roller[\s_-]*door|sectional[\s_-]*door|车库门|卷帘门|puerta[\s_-]*garaje)/i, ['garage_door', 'garage_door_double']],
  [/(?:umbrella|parasol|sombrilla|遮阳伞|太阳伞|悬臂伞|罗马伞)/i, ['patio_umbrella']],
  [/(?:arch[\s_-]*column|structural[\s_-]*column|support[\s_-]*column|\bcolumn\b|\bpillar\b|columna|建筑方柱|支撑方柱|结构柱|露台柱|石材柱|立柱|方柱|柱子)/i, ['arch_column']],
  [/(?:garden[\s_-]*(?:light|lamp)|lawn[\s_-]*(?:light|lamp)|bollard[\s_-]*light|pathway[\s_-]*light|outdoor[\s_-]*(?:light|lamp)|farola|庭院灯|草坪灯|草坪柱灯|户外柱灯|景观灯|步道灯)/i, ['outdoor_garden_light', 'floor_lamp']],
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
  [/(?:single[\s_-]*bed|twin[\s_-]*bed|kid[\s_-]*bed|child[\s_-]*bed|bed[\s_-]*single|单人床|儿童床)/i, ['bed_single', 'bed_double']],
  [/(?:guest[\s_-]*bed|platform[\s_-]*bed|minimal[\s_-]*bed|bed[\s_-]*guest|客卧床|平板床|极简床)/i, ['bed_guest_minimal', 'bed_double']],
  [/(?:king[\s_-]*bed|master[\s_-]*bed|queen[\s_-]*bed|double[\s_-]*bed|bed[\s_-]*(?:master|king|queen|double)|\bbed\b|cama|主卧.*床|大床|双人床|床)/i, ['bed_double', 'bed_master_king', 'bed_single']],
  [/(?:sectional|l[\s_-]*shape[\s_-]*sofa|corner[\s_-]*sofa|sofa[\s_-]*l|l型沙发|转角沙发|贵妃沙发)/i, ['sofa_l_shape', 'sofa_3seat']],
  [/(?:curved[\s_-]*sofa|弧形沙发)/i, ['sofa_curved', 'sofa_3seat']],
  [/(?:\bsofa\b|\bcouch\b|loveseat|沙发)/i, ['sofa_3seat', 'sofa_l_shape']],
  [/(?:double[\s_-]*vanity|dual[\s_-]*vanity|double[\s_-]*sink|vanity[\s_-]*double|双盆|双人洗手台|双台盆|双洗手盆)/i, ['double_vanity', 'bathroom_vanity']],
  [/(?:mirror[\s_-]*cabinet|medicine[\s_-]*cabinet|浴室镜|镜柜|化妆镜)/i, ['mirror_cabinet']],
  [/(?:vanity|washbasin|bathroom[\s_-]*sink|lavabo|洗手台|浴室柜|洗脸盆|台盆|盥洗台)/i, ['bathroom_vanity']],
  [/(?:bathtub|soaking[\s_-]*tub|\btub\b|jacuzzi|bañera|banera|浴缸|泡澡)/i, ['bathtub']],
  [/(?:toilet|\bwc\b|commode|inodoro|马桶|坐便器)/i, ['toilet_standard']],
  [/(?:shower[\s_-]*(?:enclosure|cabin|stall)|淋浴房|淋浴间)/i, ['shower_enclosure', 'shower_set']],
  [/(?:water[\s_-]*bar|beverage[\s_-]*island|tea[\s_-]*bar|水吧台|水吧岛台(?!餐桌)|茶水岛台|西厨水吧|净饮水吧)/i, ['water_bar_island', 'kitchen_island']],
  [/(?:laundry[\s_-]*sink|utility[\s_-]*sink|洗衣盆|搓衣盆|洗衣台柜|家政盆|家政台盆|阳台洗衣柜)/i, ['laundry_sink_cabinet', 'bathroom_vanity']],
  [/(?:oven[\s_-]*tall|steam[\s_-]*oven|appliance[\s_-]*tall|蒸烤箱高柜|烤箱高柜|嵌入式蒸烤箱|双联蒸烤箱|厨电高柜)/i, ['oven_tall_cabinet', 'kitchen_tall_cabinet']],
  [/(?:bathroom[\s_-]*heater|ceiling[\s_-]*heater|风暖浴霸|吊顶浴霸|蜂窝浴霸|智能浴霸|浴霸)/i, ['bathroom_heater_ceiling']],
  [/(?:drying[\s_-]*rack|clothes[\s_-]*dryer[\s_-]*rack|晾衣机|晾衣架|电动晾衣|智能晾衣)/i, ['smart_drying_rack']],
  [/(?:walnut[\s_-]*slat|slat[\s_-]*wall|wood[\s_-]*slat|胡桃木格栅|木格栅护墙板|护墙板|格栅背景墙)/i, ['walnut_slat_wall_panel']],
  [/(?:stone[\s_-]*tv[\s_-]*feature|tv[\s_-]*feature[\s_-]*wall|岩板电视背景墙|悬空背景墙|岩板背景墙)/i, ['stone_tv_feature_wall']],
  [/(?:baseboard[\s_-]*footlight|暗装踢脚线|感应地脚灯|黑钛踢脚线)/i, ['minimal_baseboard_footlight']],
  [/(?:curtain[\s_-]*pelmet|curtain[\s_-]*box|电动窗帘盒|预埋窗帘盒|双轨窗帘盒)/i, ['recessed_curtain_pelmet']],
  [/(?:interior[\s_-]*flush[\s_-]*door|flush[\s_-]*door|通顶室内门|隐形室内门)/i, ['interior_flush_door']],
  [/(?:panoramic[\s_-]*sliding[\s_-]*window|三联动推拉窗|全景落地推拉门|极窄推拉窗)/i, ['panoramic_sliding_window']],
  [/(?:shower|ducha|淋浴|花洒)/i, ['shower_set', 'shower_enclosure']],
  [/(?:pantry[\s_-]*shel|storage[\s_-]*(?:shel|rack)|shelving|estanter|储藏.*架|置物架|货架|家政高柜)/i, ['pantry_shelving', 'bookshelf']],
  [/(?:kitchen[\s_-]*island|\bisland\b|岛台|中岛)/i, ['kitchen_island', 'island_dining_combo']],
  [/(?:fridge|refrigerator|nevera|冰箱|冷柜)/i, ['fridge_double']],
  [/(?:washer|dryer|laundry|lavadora|洗衣机|烘干机|洗烘)/i, ['washer_dryer']],
  [/(?:range[\s_-]*hood|extractor|油烟机|抽油烟机)/i, ['range_hood']],
  [/(?:stove|cooktop|oven|灶台|燃气灶|炉灶)/i, ['kitchen_stove_cabinet']],
  [/(?:kitchen[\s_-]*sink|水槽柜|厨房水槽|洗菜盆)/i, ['kitchen_sink_cabinet']],
  [/(?:tall[\s_-]*cabinet|高柜|电器柜)/i, ['kitchen_tall_cabinet']],
  [/(?:kitchen[\s_-]*cabinet|base[\s_-]*cabinet|橱柜|地柜)/i, ['kitchen_base_cabinet']],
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

function pickAvailableCandidate(candidates: readonly string[], hasAsset?: (id: string) => boolean): string | undefined {
  return hasAsset ? candidates.find(hasAsset) : candidates[0];
}

export function resolveFallbackAssetId(rawId: string, label?: string, hasAsset?: (id: string) => boolean): string | undefined {
  const normalizedId = rawId.trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (normalizedId) {
    const exact = ASSET_ID_FALLBACK_ALIASES[normalizedId];
    if (exact) {
      const picked = pickAvailableCandidate(exact, hasAsset);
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

export function solvePlacements(
  plan: FloorPlanSpec, items: ItemSpec[], standards: ResidentialStandards, getAsset: (assetId: string) => AssetDefinition | undefined
): { resolved: ResolvedItem[]; missingAssetItems: ItemSpec[] } {
  const wallMap = new Map(plan.walls.map((w) => [w.id, getWallGeometry(w, standards)]));
  const openingMap = new Map(plan.openings.map((o) => [o.id, o]));
  const roomMap = new Map(plan.rooms.map((r) => [r.id, r]));
  const roomCentroids = new Map(plan.rooms.map((r) => [r.id, getPolygonCentroid(r.polygon)]));

  const resolvedMap = new Map<string, ResolvedItem>();
  const missingAssetItems: ItemSpec[] = [];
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
        if (fallbackId && (asset = getAsset(fallbackId))) fallbackFromId = spec.assetId;
      }
      if (!asset) { missingAssetItems.push(spec); progress = true; continue; }
      if (spec.placement.mode === 'relative_to' && !resolvedMap.has(spec.placement.targetItemId) && pass < maxPasses - 1) {
        nextPending.push(spec);
        continue;
      }
      const size: DimensionsMm = {
        width: spec.size?.width ?? asset.defaultSize.width,
        depth: spec.size?.depth ?? asset.defaultSize.depth,
        height: spec.size?.height ?? asset.defaultSize.height,
      };
      const solved = solveSingleItem(spec, asset, size, spec.roomId ? roomMap.get(spec.roomId) : undefined, wallMap, openingMap, roomCentroids, resolvedMap, standards);
      if (fallbackFromId) solved.placementSummary = `${solved.placementSummary} [语义兜底: ${fallbackFromId} → ${asset.id}]`;
      resolvedMap.set(spec.id, solved);
      progress = true;
    }
    pending = nextPending;
    if (!progress) break;
  }

  const rawResolved = items.map((s) => resolvedMap.get(s.id)).filter((r): r is ResolvedItem => Boolean(r));
  const guarded = enforceIndoorFurnitureSafetyNet(plan, rawResolved, standards);
  return { resolved: enforceDoorClearanceAndEntryFlow(plan, guarded, standards), missingAssetItems };
}

const REL_LABELS: Record<string, string> = {
  front: '正前方', back: '正后方', left: '左侧', right: '右侧', on_top: '台面之上', above: '正上方', center_above: '居中正上方',
};

function solveSingleItem(
  spec: ItemSpec, asset: AssetDefinition, size: DimensionsMm, room: RoomSpec | undefined,
  wallMap: Map<string, WallGeometryInfo>, openingMap: Map<string, OpeningSpec>,
  roomCentroids: Map<string, Vec2Mm>, resolvedMap: Map<string, ResolvedItem>, standards: ResidentialStandards
): ResolvedItem {
  const p = spec.placement;
  let xMm = 0, yMm = 0, rotationRad = 0, placementSummary = '', warning: string | undefined;
  let explicitElevation: number | undefined = p.elevation;

  if (p.mode === 'world') {
    [xMm, yMm] = p.position;
    rotationRad = THREE.MathUtils.degToRad(p.rotationDeg ?? 0);
    placementSummary = `平面自由定位 (${Math.round(xMm)}, ${Math.round(yMm)}) mm · 朝向 ${p.rotationDeg ?? 0}°`;
  } else if (p.mode === 'wall_attach') {
    const wallGeo = wallMap.get(p.wallId);
    if (!wallGeo) {
      warning = `未找到目标墙体 ${p.wallId}，已降级到原点`;
      placementSummary = `贴墙定位失败 (${p.wallId} 不存在)`;
    } else {
      const side = resolveWallSide(wallGeo, p.side, p.roomId ?? spec.roomId, roomCentroids);
      const normal = side === 'right' ? wallGeo.normalRight : wallGeo.normalLeft;
      const anchor = p.anchor ?? 'start';
      let sAlong = wallGeo.length / 2;
      if (anchor === 'start') sAlong = p.offsetAlongWall ?? size.width / 2;
      else if (anchor === 'end') sAlong = wallGeo.length - (p.offsetAlongWall ?? size.width / 2);
      else if (anchor === 'center') sAlong = wallGeo.length / 2 + (p.offsetAlongWall ?? 0);
      else {
        const opening = p.openingId ? openingMap.get(p.openingId) : undefined;
        if (!opening) {
          warning = `未找到参考门窗洞口 ${p.openingId ?? '(未指定)'}`;
          sAlong = p.offsetAlongWall ?? wallGeo.length / 2;
        } else {
          const oDim = getOpeningDimensions(opening, standards);
          const hingeAt = opening.hingeAt ?? 'start';
          const clearGap = p.offsetAlongWall ?? (asset.category === 'mep' ? standards.mep.switchDoorOffset : 150);
          if (anchor === 'opening_center') sAlong = opening.offsetAlongWall + (p.offsetAlongWall ?? 0);
          else {
            const isStartSide = (anchor === 'opening_hinge' && hingeAt === 'start') || (anchor === 'opening_latch' && hingeAt === 'end');
            const shift = oDim.width / 2 + clearGap + size.width / 2;
            sAlong = opening.offsetAlongWall + (isStartSide ? -shift : shift);
          }
        }
      }
      const distFromCenterline = wallGeo.thickness / 2 + (p.wallGap ?? 0) + (asset.pivotZ === 'center' ? size.depth / 2 : 0);
      xMm = wallGeo.wall.start[0] + wallGeo.tx * sAlong + normal[0] * distFromCenterline;
      yMm = wallGeo.wall.start[1] + wallGeo.ty * sAlong + normal[1] * distFromCenterline;
      rotationRad = facingToRotationY(normal[0], normal[1]) + THREE.MathUtils.degToRad(p.extraRotationDeg ?? 0);
      const anchorText: Record<string, string> = {
        start: '墙起点偏移', end: '墙终点偏移', center: '墙中点偏移',
        opening_latch: `门洞 ${p.openingId ?? ''} 锁侧`, opening_hinge: `门洞 ${p.openingId ?? ''} 合页侧`, opening_center: `门窗 ${p.openingId ?? ''} 居中`,
      };
      if (asset.mountType === 'ceiling' && explicitElevation === undefined) {
        const renderedWallTopMm = wallGeo.wall.height ?? (wallGeo.wall.type === 'half' ? wallGeo.height : Math.min(wallGeo.height, RENDERED_FULL_WALL_MAX_HEIGHT_MM));
        explicitElevation = Math.min(getRoomCeilingHeight(room, standards), renderedWallTopMm);
      }
      placementSummary = `贴墙 ${p.wallId} (${side === 'right' ? '右侧/室内' : '左侧'}) · ${anchorText[anchor]} ${Math.round(p.offsetAlongWall ?? 0)} mm`;
    }
  } else if (p.mode === 'corner_attach') {
    const wallA = wallMap.get(p.wallAId), wallB = wallMap.get(p.wallBId);
    if (!wallA || !wallB) {
      warning = placementSummary = `墙角定位失败：缺少墙体 ${p.wallAId} 或 ${p.wallBId}`;
    } else {
      const targetRoomId = p.roomId ?? spec.roomId;
      const primary = p.primaryWall === 'B' ? wallB : wallA, secondary = p.primaryWall === 'B' ? wallA : wallB;
      const nP = resolveWallSide(primary, undefined, targetRoomId, roomCentroids) === 'right' ? primary.normalRight : primary.normalLeft;
      const nS = resolveWallSide(secondary, undefined, targetRoomId, roomCentroids) === 'right' ? secondary.normalRight : secondary.normalLeft;
      const innerCorner = intersectLines2D(
        [primary.wall.start[0] + nP[0] * (primary.thickness / 2), primary.wall.start[1] + nP[1] * (primary.thickness / 2)], [primary.tx, primary.ty],
        [secondary.wall.start[0] + nS[0] * (secondary.thickness / 2), secondary.wall.start[1] + nS[1] * (secondary.thickness / 2)], [secondary.tx, secondary.ty]
      );
      if (!innerCorner) {
        warning = placementSummary = `墙体 ${p.wallAId} 与 ${p.wallBId} 平行，无法形成墙角`;
      } else {
        const dirSign = primary.tx * nS[0] + primary.ty * nS[1] >= 0 ? 1 : -1;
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
      warning = placementSummary = `未找到相对参考物体 ${p.targetItemId}`;
    } else {
      const tRot = target.rotationRad;
      const fwdX = Math.sin(tRot), fwdY = Math.cos(tRot), rightX = Math.cos(tRot), rightY = -Math.sin(tRot);
      const tZMid = target.asset.pivotZ === 'back' ? target.size.depth / 2 : 0;
      const tCenterX = target.xMm + fwdX * tZMid, tCenterY = target.yMm + fwdY * tZMid;
      const gap = p.gap ?? 0, lat = p.lateralOffset ?? 0;
      const relAngle = THREE.MathUtils.degToRad(p.rotationOffsetDeg ?? 0);
      rotationRad = tRot + relAngle;
      const halfAlongFwd = (Math.abs(Math.cos(relAngle)) * size.depth + Math.abs(Math.sin(relAngle)) * size.width) / 2;
      const halfAlongRight = (Math.abs(Math.cos(relAngle)) * size.width + Math.abs(Math.sin(relAngle)) * size.depth) / 2;

      let itemCenterX = tCenterX + rightX * lat, itemCenterY = tCenterY + rightY * lat;
      if (p.relation === 'front' || p.relation === 'back') {
        const sign = p.relation === 'front' ? 1 : -1;
        const dist = target.size.depth / 2 + gap + halfAlongFwd;
        itemCenterX = tCenterX + fwdX * sign * dist + rightX * lat;
        itemCenterY = tCenterY + fwdY * sign * dist + rightY * lat;
      } else if (p.relation === 'left' || p.relation === 'right') {
        const sign = p.relation === 'right' ? 1 : -1;
        const dist = target.size.width / 2 + gap + halfAlongRight;
        if (target.asset.pivotZ === 'back' && asset.pivotZ === 'back' && Math.abs(relAngle) < 0.01) {
          itemCenterX = target.xMm + rightX * sign * dist + fwdX * (size.depth / 2 + lat);
          itemCenterY = target.yMm + rightY * sign * dist + fwdY * (size.depth / 2 + lat);
        } else {
          itemCenterX = tCenterX + rightX * sign * dist + fwdX * lat;
          itemCenterY = tCenterY + rightY * sign * dist + fwdY * lat;
        }
      } else if (p.relation === 'on_top' && explicitElevation === undefined) {
        const targetTop = target.asset.pivotY === 'bottom' ? target.elevationMm + target.size.height
          : target.asset.pivotY === 'center' ? target.elevationMm + target.size.height / 2 : target.elevationMm;
        explicitElevation = targetTop + gap;
      }

      const backShift = asset.pivotZ === 'back' ? size.depth / 2 : 0;
      xMm = itemCenterX - Math.sin(rotationRad) * backShift;
      yMm = itemCenterY - Math.cos(rotationRad) * backShift;
      placementSummary = `相对 ${target.spec.label ?? target.asset.nameZh} (${REL_LABELS[p.relation]} ${gap} mm)`;
    }
  }

  const elev = resolveItemElevation(asset, room, standards, explicitElevation);
  const footprintCornersMm = computeFootprintCorners(xMm, yMm, size, asset.pivotZ, rotationRad);
  const zMidOffset = asset.pivotZ === 'back' ? size.depth / 2 : 0;
  const worldCenterY = asset.pivotY === 'center' ? elev.elevationMm : asset.pivotY === 'top' ? elev.elevationMm - size.height / 2 : elev.elevationMm + size.height / 2;

  return {
    spec, asset, xMm, yMm, elevationMm: elev.elevationMm, rotationRad, size, footprintCornersMm,
    worldCenterMm: { x: xMm + Math.sin(rotationRad) * zMidOffset, y: worldCenterY, z: yMm + Math.cos(rotationRad) * zMidOffset },
    placementSummary, elevationSource: elev.source, warning,
  };
}
