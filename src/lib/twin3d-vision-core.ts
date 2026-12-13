import type { ScaleSource } from '@/board/core/scale'
import { floorTagFromSheetName } from '@/lib/area-analysis'
import { inferAreaType } from '@/lib/area-types'
import {
  isSheetBackdropStandardized,
  readSheetBackdropMeta,
  type SheetBackdropMode,
} from '@/lib/floorplan-backdrop'
import { BLANK_SHEET_FILE_ID, BLANK_SHEET_URL } from '@/lib/point-markers'
import {
  normalizeScene,
  sceneAreas,
  scenePoints,
  sceneSheets,
  type AreaInfo,
  type StoredScene,
} from '@/lib/point-scene'
import { SHEET } from '@/lib/sheet-spec'
import {
  ALLOWED_ROOM_TYPES,
  SUPPORTED_TWIN3D_FURNITURE_ASSET_IDS,
  TWIN3D_BED_ASSET_IDS,
  TWIN3D_GLB_ALL_IDS,
  TWIN3D_GLB_FURNISHING_IDS,
  TWIN3D_PROCEDURAL_ONLY_FURNITURE_IDS,
} from '@/lib/twin3d-assets'
import { resolveTwin3dShellForSheet } from '@/lib/twin3d-store'
import type { Twin3dFloorSummary, Twin3dRoomSpec } from '@/lib/twin3d-types'

export { normalizeFurnitureAssetId } from '@/lib/twin3d-assets'
export { fitAndClampVisionFurniture } from '@/lib/twin3d-furniture-fit'
export { parseAndAlignTwin3dVisionResult } from '@/lib/twin3d-vision-parse'

export class Twin3dGenerateError extends Error {
  constructor(
    message: string,
    public status = 500,
    public code?: string,
  ) {
    super(message)
    this.name = 'Twin3dGenerateError'
  }
}

export type InspectedSheetArea = {
  id: string
  name: string
  areaType: string
  rx0: number
  ry0: number
  rx1: number
  ry1: number
  polyNorm?: Array<[number, number]>
}

export type InspectedFloorplan = {
  hasSheet: boolean
  isStandardized: boolean
  sheet: {
    id: string
    name: string
    imageUrl: string
    previewImageUrl?: string
    standardizedImageUrl?: string | null
    standardizedMediaId?: string | null
    activeBackdrop?: SheetBackdropMode
    fileId: string | null
    mediaId: string | null
    width: number
    height: number
    x: number
    y: number
    mmPerUnit: number | null
    scaleSource?: ScaleSource | null
    sourceWidth: number | null
    sourceHeight: number | null
    contentBox: { x: number; y: number; width: number; height: number } | null
  } | null
  areas: InspectedSheetArea[]
  pointCount: number
  areaCount: number
  areaNames: string[]
}

export const clamp01 = (n: number) => Math.max(0, Math.min(1, n))

export const WET_ROOM_TYPES = new Set<Twin3dRoomSpec['type']>(['bathroom', 'kitchen', 'laundry'])

const DIRECT_INFERRED_TYPES = new Set([
  'garage',
  'terrace',
  'porch',
  'laundry',
  'utility',
  'closet',
])

/** Maps Eevee area types or alternative vision room type labels to Twin3D `RoomType`. */
export function mapEeveeAreaTypeToTwinRoomType(
  areaType: string,
  roomName = '',
): Twin3dRoomSpec['type'] {
  const lower = areaType.trim().toLowerCase()
  const hint = `${lower} ${roomName}`.trim()
  if (/living.*dining|客餐|кухн\p{L}*[-\s–]+гостин/iu.test(hint)) return 'living_dining'
  if (/vestidor|衣帽间/iu.test(hint)) return 'closet'
  if (/lavander[ií]a|lavadero|洗衣房?/iu.test(hint)) return 'laundry'
  if (/despensa|pantry|储藏间?|家政间?|杂物间?/iu.test(hint)) return 'utility'
  if (/parqueo|garaje|cochera|车库/iu.test(hint)) return 'garage'
  if (/churrasquera|terraza|露台/iu.test(hint)) return 'terrace'
  if (/porche|galer[ií]a|门廊/iu.test(hint)) return 'porch'
  if (/piscina|游泳池|泳池|\bpool\b/iu.test(hint)) return 'pool'
  if (/ba[nñ]o|aseo/iu.test(hint)) return 'bathroom'
  if (/cocina/iu.test(hint)) return 'kitchen'
  const inferred = inferAreaType(hint)
  if (DIRECT_INFERRED_TYPES.has(inferred)) return inferred as Twin3dRoomSpec['type']
  if (lower === 'bedroom' || inferred === 'bedroom') {
    if (/主卧|套房|\bmaster\b|(?:главн|хозяйск)\p{L}*\s+спальн/iu.test(hint)) {
      return 'master_bedroom'
    }
  }
  if (ALLOWED_ROOM_TYPES.has(lower as Twin3dRoomSpec['type'])) {
    return lower as Twin3dRoomSpec['type']
  }
  if (lower === 'entrance' || lower === 'foyer') return 'entry'
  if (lower === 'corridor' || lower === 'stairs') return 'hallway'
  if (lower === 'study' || lower === 'theater' || lower === 'leisure') return 'study'
  if (lower === 'kids') return 'bedroom'
  if (inferred === 'entrance' || /entry|foyer/i.test(hint)) return 'entry'
  if (inferred === 'corridor' || /corridor|hallway|aisle/i.test(hint)) return 'hallway'
  if (ALLOWED_ROOM_TYPES.has(inferred as Twin3dRoomSpec['type'])) {
    return inferred as Twin3dRoomSpec['type']
  }
  if (/bath|toilet|\bwc\b/i.test(hint)) return 'bathroom'
  if (/kitchen|厨/i.test(hint)) return 'kitchen'
  for (const word of hint.split(/[_ -]+/)) {
    if (ALLOWED_ROOM_TYPES.has(word as Twin3dRoomSpec['type'])) {
      return word as Twin3dRoomSpec['type']
    }
  }
  if (/dining|餐/i.test(hint)) return 'dining'
  if (/study|书房|办公/i.test(hint)) return 'study'
  if (/master|主卧/i.test(hint)) return 'master_bedroom'
  if (/bed|卧/i.test(hint)) return 'bedroom'
  return 'living'
}

const trimStr = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)

/** Inspects `Projects.pointMap` for an uploaded floorplan sheet (optionally targeting `sheetId`), normalized areas, and points. */
export function inspectProjectFloorplan(
  pointMap: unknown,
  preNorm?: ReturnType<typeof normalizeScene>,
  sheetId?: string | null,
): InspectedFloorplan {
  const rawScene = pointMap as Partial<StoredScene> | null | undefined
  if (!preNorm && (!rawScene || typeof rawScene !== 'object')) {
    return {
      hasSheet: false,
      isStandardized: false,
      sheet: null,
      areas: [],
      pointCount: 0,
      areaCount: 0,
      areaNames: [],
    }
  }

  const scene = preNorm ?? normalizeScene(rawScene)
  const sheets = sceneSheets(scene.elements, scene.files)
  const areas = sceneAreas(scene.elements, sheets)
  const points = scenePoints(scene.elements, sheets, areas)

  const requestedId = typeof sheetId === 'string' ? sheetId.trim() : ''
  const primaryCandidate = sheets.find((s) => s.url) ?? sheets[0] ?? null
  const candidate = requestedId
    ? (sheets.find((s) => s.id === requestedId) ?? null)
    : primaryCandidate
  if (
    !candidate ||
    candidate.missing ||
    !candidate.url ||
    candidate.url === BLANK_SHEET_URL ||
    candidate.fileId === BLANK_SHEET_FILE_ID
  ) {
    return {
      hasSheet: false,
      isStandardized: false,
      sheet: null,
      areas: [],
      pointCount: requestedId ? 0 : points.length,
      areaCount: requestedId ? 0 : areas.length,
      areaNames: requestedId ? [] : Array.from(new Set(areas.map((a) => a.name).filter(Boolean))),
    }
  }

  const sheetW = candidate.width > 0 ? candidate.width : SHEET.width
  const sheetH = candidate.height > 0 ? candidate.height : SHEET.height
  const rawEl = scene.elements.find((e) => e.id === candidate.elementId)
  const mediaId = trimStr(rawEl?.customData?.mediaId)
  const standardizedFileId = trimStr(rawEl?.customData?.standardizedFileId)
  const standardizedFileUrl = standardizedFileId
    ? trimStr(scene.files?.[standardizedFileId]?.dataURL)
    : null
  const backdrop = readSheetBackdropMeta(rawEl?.customData, { url: candidate.url, mediaId })
  const standardizedImageUrl = backdrop.standardizedImageUrl ?? standardizedFileUrl
  const standardized = isSheetBackdropStandardized({ standardizedImageUrl }, standardizedFileId)
  const activeImageUrl =
    backdrop.activeBackdrop === 'standardized' && standardizedImageUrl
      ? standardizedImageUrl
      : backdrop.activeBackdrop === 'original' && backdrop.originalImageUrl
        ? backdrop.originalImageUrl
        : candidate.url
  const activeMediaId =
    backdrop.activeBackdrop === 'standardized' && standardizedImageUrl
      ? (backdrop.standardizedMediaId ?? mediaId)
      : backdrop.activeBackdrop === 'original' && backdrop.originalImageUrl
        ? (backdrop.originalMediaId ?? mediaId)
        : mediaId
  // 3D 空间识别与重建强制采用规范化底图：即使 2D 画布切回查看原图，也不回落到带噪原图
  const resolvedImageUrl = standardizedImageUrl ?? activeImageUrl
  const resolvedMediaId = standardizedImageUrl
    ? (backdrop.standardizedMediaId ?? mediaId)
    : activeMediaId
  const rawMmPerUnit = rawEl?.customData?.mmPerUnit
  const mmPerUnit =
    typeof rawMmPerUnit === 'number' && Number.isFinite(rawMmPerUnit) && rawMmPerUnit > 0
      ? rawMmPerUnit
      : null
  const rawScaleSource = rawEl?.customData?.scaleSource
  const scaleSource: ScaleSource | null =
    rawScaleSource === 'manual' ? 'manual' : rawScaleSource === 'auto' ? 'auto' : null

  const isPrimaryCandidate = !primaryCandidate || candidate.id === primaryCandidate.id
  const sheetAreas: AreaInfo[] = areas.filter(
    (a) => a.sheetId === candidate.id || (isPrimaryCandidate && !a.sheetId),
  )
  const sheetPoints = points.filter(
    (p) => p.sheetId === candidate.id || (isPrimaryCandidate && !p.sheetId),
  )

  const normAreas: InspectedSheetArea[] = sheetAreas.map((a) => {
    const rx0 = clamp01((a.x - candidate.x) / sheetW)
    const ry0 = clamp01((a.y - candidate.y) / sheetH)
    const rx1 = clamp01((a.x + Math.max(1, a.width) - candidate.x) / sheetW)
    const ry1 = clamp01((a.y + Math.max(1, a.height) - candidate.y) / sheetH)
    const polyNorm =
      a.poly && a.poly.length >= 3
        ? a.poly.map(
            ([px, py]) =>
              [
                Number(clamp01((px - candidate.x) / sheetW).toFixed(4)),
                Number(clamp01((py - candidate.y) / sheetH).toFixed(4)),
              ] as [number, number],
          )
        : undefined
    return {
      id: a.id,
      name: a.name,
      areaType: a.areaType,
      rx0: Number(rx0.toFixed(4)),
      ry0: Number(ry0.toFixed(4)),
      rx1: Number(rx1.toFixed(4)),
      ry1: Number(ry1.toFixed(4)),
      ...(polyNorm ? { polyNorm } : {}),
    }
  })

  return {
    hasSheet: true,
    isStandardized: standardized,
    sheet: {
      id: candidate.id,
      name: candidate.name || '一层平面图',
      imageUrl: resolvedImageUrl,
      previewImageUrl: activeImageUrl,
      standardizedImageUrl,
      standardizedMediaId: backdrop.standardizedMediaId,
      activeBackdrop: backdrop.activeBackdrop,
      fileId: candidate.fileId,
      mediaId: resolvedMediaId,
      width: sheetW,
      height: sheetH,
      x: candidate.x,
      y: candidate.y,
      mmPerUnit,
      ...(scaleSource ? { scaleSource } : {}),
      sourceWidth: candidate.sourceWidth ?? null,
      sourceHeight: candidate.sourceHeight ?? null,
      contentBox: candidate.contentBox ?? null,
    },
    areas: normAreas,
    pointCount: sheetPoints.length,
    areaCount: sheetAreas.length,
    areaNames: Array.from(new Set(sheetAreas.map((a) => a.name).filter(Boolean))),
  }
}

/**
 * 列出项目全部真实图纸楼层的 3D 生成状态与摘要（供 3D 工作台与分享页楼层切换器共用）。
 * - 100% 兼容历史 v1 单层 `twin3d`（自动绑定首张有效图纸）；
 * - 忽略空占位空白图纸，按 2D 点位图图纸顺序稳定排列。
 */
export function listProjectTwin3dFloors(
  pointMap: unknown,
  twin3d: unknown,
): {
  floors: Twin3dFloorSummary[]
  defaultSheetId: string | null
  generatedSheetIds: string[]
} {
  const rawScene = pointMap as Partial<StoredScene> | null | undefined
  if (!rawScene || typeof rawScene !== 'object') {
    const resolved = resolveTwin3dShellForSheet(twin3d)
    return {
      floors: [],
      defaultSheetId: resolved.defaultSheetId,
      generatedSheetIds: resolved.generatedSheetIds,
    }
  }
  const scene = normalizeScene(rawScene)
  const sheets = sceneSheets(scene.elements, scene.files).filter(
    (s) =>
      !s.missing && Boolean(s.url) && s.url !== BLANK_SHEET_URL && s.fileId !== BLANK_SHEET_FILE_ID,
  )
  const primarySheetId = sheets[0]?.id ?? null
  const availableSheetIds = sheets.map((s) => s.id)
  const resolved = resolveTwin3dShellForSheet(twin3d, {
    availableSheetIds,
    primarySheetId,
  })
  const generatedSet = new Set(resolved.generatedSheetIds)

  const floors: Twin3dFloorSummary[] = sheets.map((s, idx) => {
    const inspected = inspectProjectFloorplan(pointMap, scene, s.id)
    const name = inspected.sheet?.name || s.name || `第${idx + 1}层`
    return {
      sheetId: s.id,
      name,
      floorTag: floorTagFromSheetName(name) || `第${idx + 1}层`,
      hasShell: generatedSet.has(s.id),
      isDefault: resolved.defaultSheetId === s.id,
      isStandardized: inspected.isStandardized,
      imageUrl: inspected.sheet?.previewImageUrl ?? inspected.sheet?.imageUrl ?? null,
      areaCount: inspected.areaCount,
      pointCount: inspected.pointCount,
      areaNames: inspected.areaNames,
    }
  })

  return {
    floors,
    defaultSheetId: resolved.defaultSheetId,
    generatedSheetIds: resolved.generatedSheetIds,
  }
}

const COMPACT_SCHEMA_EXAMPLE = JSON.stringify({
  outerBoundsNorm: { west: 0.24, east: 0.78, north: 0.11, south: 0.86 },
  lightingDesignMode: 'no_main_light',
  acDesignMode: 'central',
  walls: [
    { id: 'W_1', start: [0, 0], end: [10500, 0], type: 'exterior', thickness: 240, height: 2800 },
  ],
  openings: [
    { id: 'OP_1', wallId: 'W_1', type: 'standard_window', offsetAlongWall: 2400, width: 1800 },
    { id: 'OP_2', wallId: 'W_1', type: 'entry_door', offsetAlongWall: 5100, width: 1000 },
  ],
  rooms: [
    {
      id: 'R_1',
      name: '客厅',
      type: 'living',
      polygon: [
        [240, 240],
        [6200, 240],
        [6200, 4500],
        [240, 4500],
      ],
    },
  ],
  furniture: [
    {
      id: 'F_1',
      assetId: 'sofa_3seat',
      label: '沙发',
      roomId: 'R_1',
      placement: { mode: 'world', position: [2600, 2200], rotationDeg: 0 },
      size: { width: 2100, depth: 900 },
    },
  ],
})

/** Builds the deterministic geometric extraction prompt for the vision model. */
export function buildTwin3dVisionPrompt(opts: {
  sheet: NonNullable<InspectedFloorplan['sheet']>
  areas: InspectedSheetArea[]
  sourceWidth: number
  sourceHeight: number
}): string {
  const lines = [
    `请解析这张住宅户型图（图纸名：${opts.sheet.name}，图片尺寸：${opts.sourceWidth}×${opts.sourceHeight} px），输出可直接用于 3D 白模重建的紧凑纯空间几何 JSON。`,
  ]
  if (opts.sheet.mmPerUnit && opts.sheet.mmPerUnit > 0) {
    if (opts.sheet.scaleSource === 'manual') {
      lines.push(
        `比例提示（用户已手动标定）：图纸标定约 ${opts.sheet.mmPerUnit} mm/单位，整张图覆盖宽度约 ${Math.round(opts.sheet.width * opts.sheet.mmPerUnit)} mm × 深度约 ${Math.round(opts.sheet.height * opts.sheet.mmPerUnit)} mm，请严格按此手动标尺输出毫米坐标。`,
      )
    } else {
      lines.push(
        `比例参考（自动初估）：图纸初估约 ${opts.sheet.mmPerUnit} mm/单位（整图约 ${Math.round(opts.sheet.width * opts.sheet.mmPerUnit)} × ${Math.round(opts.sheet.height * opts.sheet.mmPerUnit)} mm）。若图纸四周含大片草坪/泳池/车道留白，切勿把整张画布按小公寓强行压缩，请务必以建筑本体物理常识锚点校核（双车库宽/深 ≥5500mm、主卧短边 ≥3000mm、常规次卧 ≥2400mm、完整卫生间 ≥1400mm、室内门洞 750–950mm）。`,
      )
    }
  } else {
    lines.push(
      '尺度参考：常规房门宽 800-900 mm、入户门宽 950-1050 mm、双车库宽/深 ≥5500 mm、主卧短边 ≥3000 mm、层高约 2800 mm。墙厚优先按图实测。',
    )
  }

  if (opts.areas.length > 0) {
    const areaSummary = opts.areas.slice(0, 24).map((a) => ({
      id: a.id,
      name: a.name,
      areaType: a.areaType,
      normBox: [a.rx0, a.ry0, a.rx1, a.ry1],
    }))
    lines.push(
      `2D 点位图已标注房间区域（[rx0, ry0, rx1, ry1] 为整图左上角起算的 0~1 比例框），请在 rooms 中严格复用对应 id 与房间名并与墙体完全对齐：${JSON.stringify(areaSummary)}`,
    )
  }

  lines.push(
    '硬性单位与字段规范（严格遵守，保持极简输出以缩短耗时）：',
    '1. 统一使用整数毫米（mm）与 camelCase 字段：例如 [0, 0] 到 [10500, 0]、wall thickness=240、height=2800，严禁使用米（m）或小数坐标。',
    '2. outerBoundsNorm（{west, east, north, south} 0~1 比例）必须贴合原图建筑与庭院的真实像素外框（如 west=0.31, east=0.69）；严禁把图面外缘杂块、图例栏/电气符号说明表（如 INSTALACIONES ELECTRICAS / LEGEND / 图例 / Общая площадь）、尺寸链、指北针与图注纳入 outerBoundsNorm、walls、rooms 或 furniture。坐标以外框西北角为 [0, 0]，X 向东，Y 向南。',
    '3. 外墙与承重分隔墙完整闭合（exterior/interior/partition），按图上比例尺实测外墙厚度（通常 200–600mm）。庭院围墙、露台栏板与矮隔断用 type="half"（height=900~1200）。',
    '4. openings 必须用 wallId（指向 walls[].id）与 offsetAlongWall（洞口中心距墙 start 的 mm 距离），勿写 start/end 或 wall_id；type 只能取 entry_door|interior_door|sliding_door|garage_door|archway|standard_window|bay_window|floor_window。',
    '门洞分类强约束：住宅主入口用 entry_door（便于引擎绑定入户门锁）；客厅、餐厅、主卧朝向露台/阳台/庭院的大跨度落地玻璃推拉门（含双扇/多扇移门）必须强制标为 type="sliding_door"（通透双扇玻璃推拉门），严禁错认成实心平开门 interior_door / entry_door / hinged；车库车辆出入口必须标为 type="garage_door" 并按图实测净宽（单车位约 2600–3200mm，双车位约 4800–6000mm）；室内普通单扇房门用 interior_door，勿猜测图上没有的门洞。',
    `5. rooms[].type 只能取 ${Array.from(ALLOWED_ROOM_TYPES).join('|')}；furniture[].assetId 只能取 ${SUPPORTED_TWIN3D_FURNITURE_ASSET_IDS.join(', ')}，且必须使用 placement 对象（不要扁平写 position）。`,
    '房号与多语言图例配对，房名译为中文：Гараж / PARQUEO / GARAJE→garage，Веранда / TERRAZA / CHURRASQUERA→terrace，Крыльцо / PORCHE→porch，Котельная / DESPENSA→utility，Постирочная / LAVANDERÍA / LAVADERO→laundry，Гардероб / VESTIDOR→closet，Кухня-гостиная→living_dining，COCINA→kitchen，BAÑO→bathroom。仅 bathroom、kitchen、laundry 是湿区。',
    `6. 按图放家具并严格输出每件家具按图面比例实测估算的 size: { width, depth }（整数 mm）与靠实墙朝向：placement.position 为家具几何中心 [cx, cy]，rotationDeg 严格取 0/90/180/270（0=背靠北墙朝南+Y，90=背靠西墙朝东+X，180=背靠南墙朝北-Y，270=背靠东墙朝西-X），确保背靠实墙、避开门窗且四角完全落在所属房间内墙净空内不穿墙。按床体图面实宽与房间尺度严格区分 4 款床型（${TWIN3D_BED_ASSET_IDS.join(' / ')}）：图面床宽 ≤1200mm 或面积 <10㎡/短边 <2600mm 小次卧/书房兼卧必须用 bed_single（900–1200×1900–2050mm）；1400–1650mm 常规次卧/客房用 bed_double / bed_guest_minimal；宽裕主卧（≥10㎡ 且短边 ≥2800mm、床宽 1800–2000mm）用 bed_master_king。客厅优先使用 sofa_l_shape + rug_rect + tv_console（按图补茶几与休闲椅）；衣柜 wardrobe 实测墙段净宽（depth=500–600mm，绝不超墙段净宽穿出外墙）。双盆主卫优先使用 double_vanity（单盆用 bathroom_vanity）配 mirror_cabinet 与 bathtub；厨房中岛用 kitchen_island 配 bar_stool；玄关用 entry_cabinet 与 shoe_bench；洗衣房/家政间用 washer_dryer 与 pantry_shelving，储藏间（Despensa / 储藏间）用 pantry_shelving，锅炉设备间用 wall_boiler；独栋玄关外/门廊室外踏步用 entry_steps；楼梯用 staircase_straight / staircase_u_shape（按楼梯间实际净宽净深填 size）。双车位车库输出宽 ~5000mm（4800–6000mm）的车库门（openings 用 garage_door，或构件 garage_door_double）与纵轴垂直门洞的 2 台并排 car_sedan；泳池用 swimming_pool；户外餐区用 outdoor_dining_table + outdoor_armchair + patio_umbrella；庭院优先使用 patio_lounge_chair + pergola_slatted + courtyard_tree，并可按图配 arch_column、outdoor_garden_light、raised_garden_bed、stepping_stones。`,
    `7. 默认 lightingDesignMode="no_main_light"。全平台已收集 ${TWIN3D_GLB_ALL_IDS.length} 件精致 GLB 资产，图中家具必须优先选用这 ${TWIN3D_GLB_FURNISHING_IDS.length} 件独立收集精模 ID：${TWIN3D_GLB_FURNISHING_IDS.join(', ')}；储藏间置物架（pantry_shelving）、独栋室外入户台阶（entry_steps）、泳池与庭院独栋构件（swimming_pool / garage_door_double / patio_umbrella / arch_column / outdoor_garden_light / raised_garden_bed / stepping_stones）及随墙拉伸/建筑构件选用 ${TWIN3D_PROCEDURAL_ONLY_FURNITURE_IDS.join(', ')}。开关、室内照明点位、传感器、充电桩（ev_charger_wallbox）与窗帘电轨等机电设备由点位图单源提供，勿写入 furniture。`,
    '8. 严禁输出 metadata、structural_columns、ceiling_features、smart_devices_observed、points、products、sku、unitPrice 或任何解释文本。',
    `唯一允许的返回 JSON 结构示例（请保持同样精简的 camelCase 格式）：${COMPACT_SCHEMA_EXAMPLE}`,
  )
  return lines.join('\n')
}
