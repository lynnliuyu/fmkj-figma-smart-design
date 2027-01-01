import {
  orientPlanDimensions,
  parseAreaM2Hint,
  parsePlanDimensionsHint,
  type ScaleSource,
} from '@/board/core/scale'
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
  TWIN3D_BED_ASSET_IDS,
  TWIN3D_BLENDER_FURNITURE_GLB_IDS,
  TWIN3D_EXTERNAL_BLENDER_PACK_ROOM_IDS,
  TWIN3D_GLB_ALL_IDS,
  TWIN3D_GLB_FURNISHING_IDS,
  TWIN3D_PROCEDURAL_ONLY_FURNITURE_IDS,
} from '@/lib/twin3d-assets'
import { pointInTwin3dPolygon } from '@/lib/twin3d-furnishing-fallback'
import { polygonBounds, signedPolygonArea2, type Vec2Num } from '@/lib/twin3d-geometry'
import { resolveTwin3dShellForSheet } from '@/lib/twin3d-store'
import type { Twin3dFloorSummary, Twin3dRoomSpec, Twin3dVec2Mm } from '@/lib/twin3d-types'

export { normalizeFurnitureAssetId } from '@/lib/twin3d-assets'
export { enforceTwin3dDoorClearance } from '@/lib/twin3d-door-clearance'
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

const ROOM_HINT_RULES: ReadonlyArray<readonly [RegExp, Twin3dRoomSpec['type']]> = [
  [/living.*dining|客餐|кухн\p{L}*[-\s–]+гостин/iu, 'living_dining'],
  [/vestidor|衣帽间/iu, 'closet'],
  [/lavander[ií]a|lavadero|洗衣房?/iu, 'laundry'],
  [/despensa|pantry|储藏间?|储物间?|家政间?|杂物间?|设备间/iu, 'utility'],
  [/parqueo|garaje|cochera|车库/iu, 'garage'],
  [/churrasquera|terraza|露台/iu, 'terrace'],
  [/porche|galer[ií]a|门廊/iu, 'porch'],
  [/piscina|游泳池|泳池|\bpool\b/iu, 'pool'],
  [/ba[nñ]o|aseo/iu, 'bathroom'],
  [/cocina/iu, 'kitchen'],
]
const LOWER_ROOM_ALIASES: Record<string, Twin3dRoomSpec['type']> = {
  entrance: 'entry',
  foyer: 'entry',
  corridor: 'hallway',
  stairs: 'hallway',
  study: 'study',
  theater: 'study',
  leisure: 'study',
  kids: 'bedroom',
}

/** Maps Eevee area types or alternative vision room type labels to Twin3D `RoomType`. */
export function mapEeveeAreaTypeToTwinRoomType(
  areaType: string,
  roomName = '',
): Twin3dRoomSpec['type'] {
  const lower = areaType.trim().toLowerCase()
  const hint = `${lower} ${roomName}`.trim()
  for (const [re, type] of ROOM_HINT_RULES) if (re.test(hint)) return type
  const inferred = inferAreaType(hint)
  if (DIRECT_INFERRED_TYPES.has(inferred)) return inferred as Twin3dRoomSpec['type']
  if (
    (lower === 'bedroom' || inferred === 'bedroom') &&
    /主卧|套房|\bmaster\b|(?:главн|хозяйск)\p{L}*\s+спальн/iu.test(hint)
  ) {
    return 'master_bedroom'
  }
  if (ALLOWED_ROOM_TYPES.has(lower as Twin3dRoomSpec['type']))
    return lower as Twin3dRoomSpec['type']
  if (Object.hasOwn(LOWER_ROOM_ALIASES, lower)) return LOWER_ROOM_ALIASES[lower]
  if (inferred === 'entrance' || /entry|foyer/i.test(hint)) return 'entry'
  if (
    inferred === 'corridor' ||
    inferred === 'stairs' ||
    /corridor|hallway|aisle|stair|elevator|lift|楼梯|电梯/iu.test(hint)
  )
    return 'hallway'
  if (ALLOWED_ROOM_TYPES.has(inferred as Twin3dRoomSpec['type']))
    return inferred as Twin3dRoomSpec['type']
  if (/bath|toilet|\bwc\b/i.test(hint)) return 'bathroom'
  if (/kitchen|厨/i.test(hint)) return 'kitchen'
  for (const word of hint.split(/[_ -]+/)) {
    if (ALLOWED_ROOM_TYPES.has(word as Twin3dRoomSpec['type']))
      return word as Twin3dRoomSpec['type']
  }
  if (/dining|餐/i.test(hint)) return 'dining'
  if (/study|书房|办公|多功能|活动室|家庭活动|工作间|工作室/iu.test(hint)) return 'study'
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
  projectName?: string | null
}): string {
  const lines = [
    `请解析这张住宅户型图（图纸名：${opts.sheet.name}，图片尺寸：${opts.sourceWidth}×${opts.sourceHeight} px），输出可直接用于 3D 白模重建的紧凑纯空间几何 JSON。`,
  ]
  const hintSource = `${opts.projectName ?? ''} ${opts.sheet.name}`.trim()
  const dimHint = parsePlanDimensionsHint(hintSource)
  const areaHint = parseAreaM2Hint(hintSource)
  if (opts.sheet.mmPerUnit && opts.sheet.mmPerUnit > 0) {
    if (opts.sheet.scaleSource === 'manual') {
      lines.push(
        `比例提示（用户已手动标定）：图纸标定约 ${opts.sheet.mmPerUnit} mm/单位，整张图覆盖宽度约 ${Math.round(opts.sheet.width * opts.sheet.mmPerUnit)} mm × 深度约 ${Math.round(opts.sheet.height * opts.sheet.mmPerUnit)} mm，请严格按此手动标尺输出毫米坐标。`,
      )
    } else {
      lines.push(
        `比例参考（自动初估）：图纸初估约 ${opts.sheet.mmPerUnit} mm/单位（整图约 ${Math.round(opts.sheet.width * opts.sheet.mmPerUnit)} × ${Math.round(opts.sheet.height * opts.sheet.mmPerUnit)} mm）。优先以图上尺寸标注链与门洞物理常识锚点校核（室内房门 750–950mm、入户门 950–1050mm、双车库 ≥5500mm、主卧短边 ≥3000mm、常规次卧 ≥2400mm），严禁无依据将中小户型放大 1.5–2 倍或将大宅过度压缩。`,
      )
    }
  } else if (dimHint) {
    const oriented = orientPlanDimensions(
      dimHint,
      opts.sourceWidth / Math.max(1, opts.sourceHeight),
    )
    lines.push(
      `比例强参考（来自项目/图纸名标注）：建筑外轮廓总宽约 ${oriented.widthMm} mm × 总深约 ${oriented.heightMm} mm（约 ${dimHint.areaM2}㎡），请严格以此量级作为外墙总跨度基准，并结合室内房门 750–950mm、入户门 950–1050mm、双人床 1500–2000×2000–2200mm 核对，严禁把约 ${Math.round(dimHint.areaM2)}㎡ 户型放大成 200㎡+。`,
    )
  } else if (areaHint) {
    lines.push(
      `尺度参考：项目参考面积约 ${areaHint}㎡；优先读取图面印刷总长总宽尺寸链，并严格用物理常识核对（室内房门 750–950mm、入户门 950–1050mm、标准双人床 1500–2000×2000–2200mm、双车库 ≥5500mm、层高约 2800mm），严禁脱离真实比例虚胖放大或过度压缩。`,
    )
  } else {
    lines.push(
      '尺度参考：优先直接读取图面印刷的总长/总宽尺寸标注链；无尺寸标注时严格以门洞与家具物理尺度锚定（室内房门 750–950 mm、入户门 950–1050 mm、标准双人床 1500–2000×2000–2200 mm、双车库宽/深 ≥5500 mm、主卧短边 ≥3000 mm、层高约 2800 mm），严禁把 70–100㎡ 两三居放大成 12m×18m（200㎡+）。墙厚优先按图实测。',
    )
  }

  // 2D 点位图区域框仅在解析后置阶段作为设备分区绑定参考，严禁作为墙体或房间几何输入喂给 3D 视觉模型
  void opts.areas
  lines.push(
    '核心空间还原铁律：100% 以建筑平面图上的真实墙体、承重核心筒与文字标注为准，完整重建全屋每一块真实建筑空间与精确多边形轮廓（必须完整包含楼梯间、电梯/电梯井、储藏间/储物间、杂物设备间、门厅、玄关、过道及 L 型/异形转角房间；绝不遗漏任何无家具辅助空间导致 3D 黑洞，绝不将异形房间简化为粗糙矩形）。',
  )

  lines.push(
    '硬性单位与字段规范（严格遵守，保持极简输出以缩短耗时）：',
    '1. 统一使用整数毫米（mm）与 camelCase 字段：例如 [0, 0] 到 [10500, 0]、wall thickness=240、height=2800，严禁使用米（m）或小数坐标。',
    '2. outerBoundsNorm（{west, east, north, south} 0~1 比例）必须贴合原图建筑与庭院的真实像素外框（如 west=0.31, east=0.69）；严禁把图面外缘杂块、图例栏/电气符号说明表（如 INSTALACIONES ELECTRICAS / LEGEND / 图例 / Общая площадь）、尺寸链、指北针与图注纳入 outerBoundsNorm、walls、rooms 或 furniture。坐标以外框西北角为 [0, 0]，X 向东，Y 向南。',
    '3. 外墙、承重墙与房间内部非承重隔墙须完整准确输出（exterior/interior/partition），按图上比例尺实测墙厚（外墙通常 200–600mm，内部轻体隔墙 80–150mm）。【内部局部隔墙必保】凡图纸中出现在房间内部的局部隔断短墙、门垛、烟道/管井墙，以及厨房/卫生间内分隔主区与侧边水槽/生活阳台/设备窄条（如 2200|800 交界处的上下两段分隔短墙）的浅灰或白底细双线隔墙——即使两段短墙中间留有通行口、或两侧共用同一房名，也必须如实输出 type="partition" 墙段（或整段 partition + archway 通行洞口），严禁为了凑大矩形将其吞掉或漏识。庭院围墙、露台栏板与矮隔断用 type="half"（height=900~1200）。【飘窗单层与空调板禁建实墙盒】飘窗只在室内主外墙上放一个 type="bay_window" 洞口（引擎自动生成外凸窗台与窗体），严禁在 bay_window 外侧再重复画外凸 2800mm 全高 U 形外墙与第二扇 standard_window 造成双层套娃；飘窗两侧或外墙外侧的空调机位/设备平台小方框（通常 ≤1000×800mm、无房间名）不得作为 2800mm 实心外墙盒建模，也不纳入 outerBoundsNorm。',
    '4. openings 必须用 wallId（指向 walls[].id）与 offsetAlongWall（洞口中心距墙 start 的 mm 距离），勿写 start/end 或 wall_id；type 只能取 entry_door|interior_door|sliding_door|garage_door|archway|standard_window|bay_window|floor_window。',
    '门洞分类强约束：住宅主入口用 entry_door（便于引擎绑定入户门锁）；客厅、餐厅、主卧朝向露台/阳台/庭院的大跨度落地玻璃推拉门（含双扇/多扇移门）必须强制标为 type="sliding_door"（通透双扇玻璃推拉门），严禁错认成实心平开门 interior_door / entry_door / hinged；车库车辆出入口必须标为 type="garage_door" 并按图实测净宽（单车位约 2600–3200mm，双车位约 4800–6000mm）；室内普通单扇房门用 interior_door，勿猜测图上没有的门洞。',
    `5. rooms[].type 只能取 ${Array.from(ALLOWED_ROOM_TYPES).join('|')}；rooms[].polygon 必须严格贴合内墙真实多边形拐点（L 型/异形房按真实轮廓输出），原图已有清晰中文房名须逐字保留；furniture[].assetId 只能取下方第 7 条列出的合法资产 ID，且必须使用 placement 对象（不要扁平写 position）。`,
    '房号与多语言图例配对，房名译为中文：Гараж / PARQUEO / GARAJE→garage，Веранда / TERRAZA / CHURRASQUERA→terrace，Крыльцо / PORCHE→porch，Котельная / DESPENSA→utility，Постирочная / LAVANDERÍA / LAVADERO→laundry，Гардероб / VESTIDOR→closet，Кухня-гостиная→living_dining，COCINA→kitchen，BAÑO→bathroom。仅 bathroom、kitchen、laundry 是湿区。',
    `6. 按图放家具并严格输出每件家具按图面比例实测估算的 size: { width, depth }（整数 mm）与靠实墙朝向：placement.position 为家具几何中心 [cx, cy]，rotationDeg 严格取 0/90/180/270（0=背靠北墙朝南+Y，90=背靠西墙朝东+X，180=背靠南墙朝北-Y，270=背靠东墙朝西-X），确保背靠实墙、避开门窗且四角完全落在所属房间内墙净空内不穿墙。门洞净空与玄关朝向硬约束：① 所有靠墙柜体（餐边柜 sideboard、衣柜 wardrobe、电视柜 tv_console、书柜 bookshelf、展示柜 glass_display_cabinet、玄关柜 entry_cabinet 等）必须逐一核对同墙 openings 坐标范围，严禁压住、侵占或挡住任何门洞（entry_door/interior_door/sliding_door/archway）及门前开启过道，柜体端面距门洞边缘至少留出 ≥120mm 门套净距，房门前保留 ≥750mm 通行净空；② 入户玄关（entry）内的鞋柜/玄关柜（entry_cabinet/shoe_bench）必须紧贴玄关无门侧实墙竖向/顺墙摆放（朝向垂直入户动线，如入户门在北墙朝南进门时，贴东侧实墙取 rotationDeg=270、贴西侧实墙取 rotationDeg=90），严禁横挡在 entry_door 正前方 ≥950mm 开启净空区内；艺术屏风（screen_partition）放在玄关尽端与走道/过厅交界处作端景隔断并至少留出一侧通行过道。按床体图面实宽与房间尺度严格区分 4 款床型（${TWIN3D_BED_ASSET_IDS.join(' / ')}）：图面床宽 ≤1200mm 或面积 <10㎡/短边 <2600mm 小次卧/书房兼卧必须用 bed_single（900–1200×1900–2050mm）；1400–1650mm 常规次卧/客房用 bed_double / bed_guest_minimal；宽裕主卧（≥10㎡ 且短边 ≥2800mm、床宽 1800–2000mm）用 bed_master_king。客厅优先使用 sofa_l_shape + rug_rect + tv_console（按图补茶几与休闲椅）；大横厅沙发背共享学习长桌/多人书桌使用 shared_long_desk；手办展示柜/发光玻璃酒柜高柜使用 glass_display_cabinet；玄关艺术屏风/长虹玻璃隔断使用 screen_partition；卧室或客厅嵌入式深飘窗/飘窗台软垫卡座使用 bay_window_seat；南向阳台整排连续石材绿植花池/花槽使用 balcony_planter_strip。餐厅若为「餐岛一体 / 岛台餐桌 / 餐厅带岛台」必须选用 island_dining_combo（勿拆错成普通餐桌或茶几）；多功能房/家庭活动室/书房内的大尺寸工作长桌或圆弧活动桌（长度 ≥1600mm）必须选用 activity_table 或 desk_study，严禁错配成矮茶几 coffee_table_rect；私梯入户电梯厅的不锈钢双开电梯门使用 elevator_door 贴墙放置；衣柜 wardrobe 实测墙段净宽（depth=500–600mm，绝不超墙段净宽穿出外墙），大平层步入式衣帽间中央玻璃首饰中岛使用 closet_island。双盆主卫优先使用 double_vanity（单盆/次卫/外卫用 bathroom_vanity）并均需在台盆正上方贴墙配 mirror_cabinet（主卫可补 bathtub，卫浴吊顶浴霸用 bathroom_heater_ceiling）；厨房中岛用 kitchen_island 配 bar_stool，独立西厨/水吧岛台用 water_bar_island，厨房嵌入式蒸烤箱电器高柜用 oven_tall_cabinet；玄关用 entry_cabinet 与 shoe_bench；洗衣房/家政间用 washer_dryer、laundry_sink_cabinet（陶瓷洗衣盆台柜）与 pantry_shelving，生活阳台顶装晾衣机用 smart_drying_rack，储藏间（Despensa / 储藏间）用 pantry_shelving，锅炉设备间用 wall_boiler；独栋玄关外/门廊室外踏步用 entry_steps；楼梯用 staircase_straight / staircase_u_shape（按楼梯间实际净宽净深填 size）。双车位车库输出宽 ~5000mm（4800–6000mm）的车库门（openings 用 garage_door，或构件 garage_door_double）与纵轴垂直门洞的 2 台并排 car_sedan；泳池用 swimming_pool；户外餐区用 outdoor_dining_table + outdoor_armchair + patio_umbrella；庭院优先使用 patio_lounge_chair + pergola_slatted + courtyard_tree，并可按图配 arch_column、outdoor_garden_light、raised_garden_bed、stepping_stones。`,
    `7. 默认 lightingDesignMode="no_main_light"。全平台已收集 ${TWIN3D_GLB_ALL_IDS.length} 件精致 GLB 资产，图中家具必须优先选用这 ${TWIN3D_GLB_FURNISHING_IDS.length} 件独立收集精模 ID：${TWIN3D_GLB_FURNISHING_IDS.join(', ')}；大平层高定精模（${TWIN3D_BLENDER_FURNITURE_GLB_IDS.length} 件）：${TWIN3D_BLENDER_FURNITURE_GLB_IDS.join(', ')}；外置厨卫家政精模（${TWIN3D_EXTERNAL_BLENDER_PACK_ROOM_IDS.length} 件）：${TWIN3D_EXTERNAL_BLENDER_PACK_ROOM_IDS.join(', ')}；建筑/橱柜/庭院与随墙拉伸构件：${TWIN3D_PROCEDURAL_ONLY_FURNITURE_IDS.join(', ')}。开关、室内照明点位、传感器、充电桩（ev_charger_wallbox）与窗帘电轨等机电设备由点位图单源提供，勿写入 furniture。`,
    '8. 严禁输出 metadata、structural_columns、ceiling_features、smart_devices_observed、points、products、sku、unitPrice 或任何解释文本。',
    `唯一允许的返回 JSON 结构示例（请保持同样精简的 camelCase 格式）：${COMPACT_SCHEMA_EXAMPLE}`,
  )
  return lines.join('\n')
}

const GENERIC_ROOM_NAME_RE =
  /^(?:(?:room|area|space|zone|other|unknown|unnamed|untitled)[_\s#-]*\d*|(?:未命名(?:空间|房间|区域)?|未知(?:空间|房间|区域)?|其他(?:空间|区域)?|(?:房间|空间|区域)\s*\d*))$/iu

export function isGenericTwin3dRoomName(name: string): boolean {
  const trimmed = name.trim()
  return !trimmed || GENERIC_ROOM_NAME_RE.test(trimmed)
}

export function resolveBoundTwin3dRoomName(visionName: string, areaName: string): string {
  const vName = visionName.trim()
  const aName = areaName.trim()
  if (!vName) return aName || '未命名空间'
  if (isGenericTwin3dRoomName(vName) && aName && !isGenericTwin3dRoomName(aName)) return aName
  return vName
}

const normalizeRoomNameKey = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .replace(/[\s\-_/（）()【】[\]·.,，。]+/g, '')

function roomNameSimilarity(areaName: string, visionName: string): number {
  if (isGenericTwin3dRoomName(areaName) || isGenericTwin3dRoomName(visionName)) return 0
  const a = normalizeRoomNameKey(areaName)
  const b = normalizeRoomNameKey(visionName)
  if (!a || !b) return 0
  if (a === b) return 1
  if (a.length >= 2 && b.length >= 2 && (a.includes(b) || b.includes(a))) return 0.7
  const bSet = new Set(b)
  let shared = 0
  for (const ch of new Set(a)) if (bSet.has(ch)) shared++
  return shared >= 2 ? 0.45 : 0
}

const cross2 = (a: Vec2Num, b: Vec2Num, p: Vec2Num): number =>
  (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])

function polygonCentroid(poly: readonly Vec2Num[]): Vec2Num {
  let area2 = 0
  let cx = 0
  let cy = 0
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i]
    const [x2, y2] = poly[(i + 1) % poly.length]
    const cross = x1 * y2 - x2 * y1
    area2 += cross
    cx += (x1 + x2) * cross
    cy += (y1 + y2) * cross
  }
  if (Math.abs(area2) > 1e-6) return [cx / (3 * area2), cy / (3 * area2)]
  const n = Math.max(1, poly.length)
  return [poly.reduce((s, p) => s + p[0], 0) / n, poly.reduce((s, p) => s + p[1], 0) / n]
}

function normalizeCcwPolygon(poly: readonly Vec2Num[]): Vec2Num[] {
  const dedup: Vec2Num[] = []
  for (const pt of poly) {
    const prev = dedup[dedup.length - 1]
    if (!prev || Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) > 1e-4) dedup.push(pt)
  }
  if (
    dedup.length >= 2 &&
    Math.hypot(
      dedup[0][0] - dedup[dedup.length - 1][0],
      dedup[0][1] - dedup[dedup.length - 1][1],
    ) <= 1e-4
  ) {
    dedup.pop()
  }
  const clean: Vec2Num[] = []
  for (let i = 0; i < dedup.length; i++) {
    const prev = dedup[(i + dedup.length - 1) % dedup.length]
    const curr = dedup[i]
    const next = dedup[(i + 1) % dedup.length]
    const dot =
      (curr[0] - prev[0]) * (next[0] - curr[0]) + (curr[1] - prev[1]) * (next[1] - curr[1])
    if (Math.abs(cross2(prev, curr, next)) <= 1e-4 && dot > 0) continue
    clean.push(curr)
  }
  if (clean.length < 3) return []
  return signedPolygonArea2(clean) < 0 ? [...clean].reverse() : clean
}

function clipConvexPolygon(subject: readonly Vec2Num[], clip: readonly Vec2Num[]): Vec2Num[] {
  let output = [...subject]
  for (let i = 0; i < clip.length && output.length > 0; i++) {
    const a = clip[i]
    const b = clip[(i + 1) % clip.length]
    const input = output
    output = []
    for (let j = 0; j < input.length; j++) {
      const s = input[(j + input.length - 1) % input.length]
      const e = input[j]
      const ds = cross2(a, b, s)
      const de = cross2(a, b, e)
      const sIn = ds >= -1e-6
      const eIn = de >= -1e-6
      const intersect = (): Vec2Num => {
        const denom = ds - de
        const t = Math.abs(denom) > 1e-9 ? ds / denom : 0.5
        return [s[0] + t * (e[0] - s[0]), s[1] + t * (e[1] - s[1])]
      }
      if (eIn) {
        if (!sIn) output.push(intersect())
        output.push(e)
      } else if (sIn) {
        output.push(intersect())
      }
    }
  }
  return output
}

function triangulateSimplePolygon(
  ccwPoly: readonly Vec2Num[],
): [Vec2Num, Vec2Num, Vec2Num][] | null {
  if (ccwPoly.length < 3) return null
  if (ccwPoly.length === 3) return [[ccwPoly[0], ccwPoly[1], ccwPoly[2]]]
  const verts = ccwPoly.map((_, i) => i)
  const tris: [Vec2Num, Vec2Num, Vec2Num][] = []
  let guard = verts.length * verts.length
  while (verts.length > 3 && guard-- > 0) {
    let clipped = false
    for (let i = 0; i < verts.length; i++) {
      const prevIdx = verts[(i + verts.length - 1) % verts.length]
      const currIdx = verts[i]
      const nextIdx = verts[(i + 1) % verts.length]
      const a = ccwPoly[prevIdx]
      const b = ccwPoly[currIdx]
      const c = ccwPoly[nextIdx]
      if (cross2(a, b, c) <= 1e-6) continue
      let containsOther = false
      for (const otherIdx of verts) {
        if (otherIdx === prevIdx || otherIdx === currIdx || otherIdx === nextIdx) continue
        const p = ccwPoly[otherIdx]
        if (
          (Math.abs(p[0] - a[0]) <= 1e-4 && Math.abs(p[1] - a[1]) <= 1e-4) ||
          (Math.abs(p[0] - b[0]) <= 1e-4 && Math.abs(p[1] - b[1]) <= 1e-4) ||
          (Math.abs(p[0] - c[0]) <= 1e-4 && Math.abs(p[1] - c[1]) <= 1e-4)
        ) {
          continue
        }
        if (cross2(a, b, p) >= -1e-6 && cross2(b, c, p) >= -1e-6 && cross2(c, a, p) >= -1e-6) {
          containsOther = true
          break
        }
      }
      if (!containsOther) {
        tris.push([a, b, c])
        verts.splice(i, 1)
        clipped = true
        break
      }
    }
    if (!clipped) return null
  }
  if (verts.length !== 3) return null
  tris.push([ccwPoly[verts[0]], ccwPoly[verts[1]], ccwPoly[verts[2]]])
  return tris
}

/** 计算两个任意简单多边形（含 L 型等凹多边形）的交集面积（mm²）。 */
export function computeTwin3dPolygonIntersectionArea(
  polyA: readonly Twin3dVec2Mm[],
  polyB: readonly Twin3dVec2Mm[],
): number {
  const bA = polygonBounds(polyA)
  const bB = polygonBounds(polyB)
  const ix0 = Math.max(bA.minX, bB.minX)
  const ix1 = Math.min(bA.maxX, bB.maxX)
  const iy0 = Math.max(bA.minY, bB.minY)
  const iy1 = Math.min(bA.maxY, bB.maxY)
  if (ix1 <= ix0 || iy1 <= iy0) return 0

  const normA = normalizeCcwPolygon(polyA)
  const normB = normalizeCcwPolygon(polyB)
  const areaA = Math.abs(signedPolygonArea2(normA)) / 2
  const areaB = Math.abs(signedPolygonArea2(normB)) / 2
  if (areaA <= 1 || areaB <= 1) return 0

  const trisA = triangulateSimplePolygon(normA)
  const trisB = triangulateSimplePolygon(normB)
  if (trisA && trisB) {
    let total = 0
    for (const tA of trisA) {
      const tbA = polygonBounds(tA)
      for (const tB of trisB) {
        const tbB = polygonBounds(tB)
        if (
          tbA.maxX <= tbB.minX ||
          tbB.maxX <= tbA.minX ||
          tbA.maxY <= tbB.minY ||
          tbB.maxY <= tbA.minY
        ) {
          continue
        }
        const clipped = clipConvexPolygon(tA, tB)
        if (clipped.length >= 3) total += Math.abs(signedPolygonArea2(clipped)) / 2
      }
    }
    return Math.min(total, areaA, areaB)
  }

  const grid = 16
  let hits = 0
  for (let gx = 0; gx < grid; gx++) {
    const px = ix0 + ((gx + 0.5) / grid) * (ix1 - ix0)
    for (let gy = 0; gy < grid; gy++) {
      const py = iy0 + ((gy + 0.5) / grid) * (iy1 - iy0)
      if (pointInTwin3dPolygon(px, py, polyA) && pointInTwin3dPolygon(px, py, polyB)) hits++
    }
  }
  return ((ix1 - ix0) * (iy1 - iy0) * hits) / (grid * grid)
}

/**
 * 将 2D 点位图区域框纯后置、无损 1 对 1 绑定到视觉模型识别出的真实 3D 房间：
 * - 按精确多边形交并比 / 覆盖率与质心命中匹配，结合房间名/房型语义辅助消歧；
 * - 绝不覆写任何真实 3D 房间多边形，绝不为未命中的 2D 框生成幽灵房间。
 */
export function matchSheetAreasToVisionRooms(opts: {
  areas: readonly InspectedSheetArea[]
  visionRooms: readonly Twin3dRoomSpec[]
  projectNormToMm: (rx: number, ry: number) => Twin3dVec2Mm
}): Map<number, InspectedSheetArea> {
  const { areas, visionRooms, projectNormToMm } = opts
  const boundAreaByVisionIdx = new Map<number, InspectedSheetArea>()
  if (areas.length === 0 || visionRooms.length === 0) return boundAreaByVisionIdx

  const visionMeta = visionRooms.map((vr) => {
    const areaMm2 = Math.abs(signedPolygonArea2(normalizeCcwPolygon(vr.polygon))) / 2
    const center = polygonCentroid(vr.polygon)
    const centerValid = pointInTwin3dPolygon(center[0], center[1], vr.polygon)
    return { areaMm2, center, centerValid }
  })

  const candidates: Array<{ ai: number; vi: number; score: number }> = []
  for (let ai = 0; ai < areas.length; ai++) {
    const area = areas[ai]
    const areaPoly: Twin3dVec2Mm[] =
      area.polyNorm && area.polyNorm.length >= 3
        ? area.polyNorm.map(([rx, ry]) => projectNormToMm(rx, ry))
        : [
            projectNormToMm(area.rx0, area.ry0),
            projectNormToMm(area.rx1, area.ry0),
            projectNormToMm(area.rx1, area.ry1),
            projectNormToMm(area.rx0, area.ry1),
          ]
    const areaMm2 = Math.abs(signedPolygonArea2(normalizeCcwPolygon(areaPoly))) / 2
    const areaCenter: Vec2Num =
      area.polyNorm && area.polyNorm.length >= 3
        ? polygonCentroid(areaPoly)
        : projectNormToMm((area.rx0 + area.rx1) / 2, (area.ry0 + area.ry1) / 2)
    const areaRoomType = mapEeveeAreaTypeToTwinRoomType(area.areaType, area.name)

    for (let vi = 0; vi < visionRooms.length; vi++) {
      const vr = visionRooms[vi]
      const vm = visionMeta[vi]
      const exactIdMatch = Boolean(area.id) && vr.id === area.id
      const inter = computeTwin3dPolygonIntersectionArea(areaPoly, vr.polygon)
      const union = areaMm2 + vm.areaMm2 - inter
      const iou = union > 0 ? inter / union : 0
      const areaCov = areaMm2 > 0 ? inter / areaMm2 : 0
      const roomCov = vm.areaMm2 > 0 ? inter / vm.areaMm2 : 0
      const centerInside = pointInTwin3dPolygon(areaCenter[0], areaCenter[1], vr.polygon)
      const visionCenterInside =
        vm.centerValid && pointInTwin3dPolygon(vm.center[0], vm.center[1], areaPoly)
      const nameScore = roomNameSimilarity(area.name, vr.name)
      const typeMatch = areaRoomType === vr.type

      const hasSpatialTouch = iou > 0 || centerInside || visionCenterInside
      if (exactIdMatch && (hasSpatialTouch || nameScore > 0 || typeMatch)) {
        candidates.push({
          ai,
          vi,
          score: 8 + iou * 3 + areaCov + nameScore + (typeMatch ? 0.25 : 0),
        })
        continue
      }

      const strongSpatial =
        iou >= 0.32 ||
        areaCov >= 0.6 ||
        roomCov >= 0.6 ||
        (centerInside && (areaCov >= 0.35 || roomCov >= 0.35))
      const moderateSpatial =
        (iou >= 0.12 ||
          areaCov >= 0.25 ||
          roomCov >= 0.35 ||
          (centerInside && (areaCov >= 0.1 || roomCov >= 0.1))) &&
        (centerInside || areaCov >= 0.45 || roomCov >= 0.5 || nameScore > 0 || typeMatch)
      const pointOnlyHit = areaMm2 <= 1 && centerInside

      if (strongSpatial || moderateSpatial || pointOnlyHit) {
        const score =
          iou * 3.0 +
          areaCov * 1.2 +
          roomCov * 0.6 +
          (centerInside ? 0.35 : 0) +
          (visionCenterInside ? 0.25 : 0) +
          nameScore * 0.8 +
          (typeMatch ? 0.25 : 0)
        candidates.push({ ai, vi, score })
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score || a.ai - b.ai || a.vi - b.vi)

  const usedAreaIndices = new Set<number>()
  const reservedAreaIds = new Set<string>()
  for (const c of candidates) {
    if (usedAreaIndices.has(c.ai) || boundAreaByVisionIdx.has(c.vi)) continue
    const area = areas[c.ai]
    const cleanAreaId = area.id.trim().slice(0, 64)
    if (!cleanAreaId || reservedAreaIds.has(cleanAreaId)) continue
    usedAreaIndices.add(c.ai)
    boundAreaByVisionIdx.set(c.vi, { ...area, id: cleanAreaId })
    reservedAreaIds.add(cleanAreaId)
  }

  return boundAreaByVisionIdx
}
