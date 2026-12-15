import { encodeDoc } from '@/board/packs/smart-home/codec'
import { createArea, createPoint, createSheet } from '@/board/packs/smart-home/ops'
import type { AreaType } from '@/lib/area-types'
import { applyBackdropUpdateToBoard } from '@/lib/floorplan-backdrop'
import { compactScene, type StoredScene } from '@/lib/point-scene'
import type {
  Twin3dFurnitureSpec,
  Twin3dOpeningSpec,
  Twin3dRoomSpec,
  Twin3dShell,
  Twin3dWallSpec,
} from '@/lib/twin3d-payload'
import type { InspectedFloorplan, InspectedSheetArea } from '@/lib/twin3d-vision'

export const ONE_PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
)

export const rectPoly = (x0: number, y0: number, x1: number, y1: number): [number, number][] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
]

export const wallSpec = (
  id: string,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  type: Twin3dWallSpec['type'] = 'exterior',
  thickness?: number,
  height?: number,
): Twin3dWallSpec => ({
  id,
  start: [x0, y0],
  end: [x1, y1],
  ...(type ? { type } : {}),
  ...(thickness !== undefined ? { thickness } : {}),
  ...(height !== undefined ? { height } : {}),
})

const splitLines = (raw: string) =>
  raw
    .trim()
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

/** `id x0 y0 x1 y1 [type [thickness [height]]]` */
export const wallRows = (raw: string): Twin3dWallSpec[] =>
  splitLines(raw).map((line) => {
    const [id, x0, y0, x1, y1, type, th, h] = line.split(/\s+/)
    return wallSpec(
      id,
      Number(x0),
      Number(y0),
      Number(x1),
      Number(y1),
      (type as Twin3dWallSpec['type']) || undefined,
      th !== undefined && th !== '-' ? Number(th) : undefined,
      h !== undefined && h !== '-' ? Number(h) : undefined,
    )
  })

/** `id wallId type offset [width]` */
export const openingRows = (raw: string) =>
  splitLines(raw).map((line) => {
    const [id, wallId, type, offset, width] = line.split(/\s+/)
    return openingSpec(
      id,
      wallId,
      type,
      Number(offset),
      width !== undefined ? Number(width) : undefined,
    )
  })

/** `id wall_id type x0 y0 x1 y1 sill_height height` (snake_case vision segment openings) */
export const segOpeningRows = (raw: string) =>
  splitLines(raw).map((line) => {
    const [id, wall_id, type, x0, y0, x1, y1, sill, h] = line.split(/\s+/)
    return {
      id,
      wall_id,
      type,
      start: [Number(x0), Number(y0)],
      end: [Number(x1), Number(y1)],
      sill_height: Number(sill),
      height: Number(h),
    }
  })

/** `id|name|type|x0 y0 x1 y1[|ceiling_height]` */
export const rectRoomRows = (raw: string) =>
  splitLines(raw).map((line) => {
    const [id, name, type, coords, ch] = line.split('|')
    const [x0, y0, x1, y1] = coords.trim().split(/\s+/).map(Number)
    return rectRoomSpec(
      id,
      name,
      type as Twin3dRoomSpec['type'],
      x0,
      y0,
      x1,
      y1,
      ch ? { ceiling_height: Number(ch) } : undefined,
    )
  })

/** `id|assetId|roomId|label|x y|rot[|w d]` */
export const worldFurnRows = (raw: string): Twin3dFurnitureSpec[] =>
  splitLines(raw).map((line) => {
    const [id, assetId, roomId, label, pos, rot, sz] = line.split('|')
    const [x, y] = pos.trim().split(/\s+/).map(Number)
    const size = sz
      ? (() => {
          const [width, depth] = sz.trim().split(/\s+/).map(Number)
          return { width, depth }
        })()
      : undefined
    return worldFurnSpec(id, assetId, x, y, {
      ...(roomId ? { roomId } : {}),
      ...(label ? { label } : {}),
      ...(rot !== undefined && rot !== '' ? { rotationDeg: Number(rot) } : {}),
      ...(size ? { size } : {}),
    })
  })

/** `id|room_id|name|category|x y|w d h|rot` (flat snake_case vision furniture) */
export const flatFurnRows = (raw: string) =>
  splitLines(raw).map((line) => {
    const [id, room_id, name, category, pos, sz, rot] = line.split('|')
    return {
      id,
      room_id,
      name,
      category,
      position: pos.trim().split(/\s+/).map(Number),
      size: sz.trim().split(/\s+/).map(Number),
      rotation_deg: Number(rot ?? 0),
    }
  })

export function rectWalls(
  w: number,
  h: number,
  opts: {
    prefix?: string
    ids?: [string, string, string, string]
    x0?: number
    y0?: number
    thickness?: number
    height?: number
    type?: Twin3dWallSpec['type']
  } = {},
): Twin3dWallSpec[] {
  const x0 = opts.x0 ?? 0
  const y0 = opts.y0 ?? 0
  const x1 = x0 + w
  const y1 = y0 + h
  const p = opts.prefix ?? 'W'
  const [n, e, s, we] = opts.ids ?? [`${p}1`, `${p}2`, `${p}3`, `${p}4`]
  const t = opts.type ?? 'exterior'
  return [
    wallSpec(n, x0, y0, x1, y0, t, opts.thickness, opts.height),
    wallSpec(e, x1, y0, x1, y1, t, opts.thickness, opts.height),
    wallSpec(s, x1, y1, x0, y1, t, opts.thickness, opts.height),
    wallSpec(we, x0, y1, x0, y0, t, opts.thickness, opts.height),
  ]
}

export const openingSpec = (
  id: string,
  wallId: string,
  type: string,
  offsetAlongWall: number,
  width?: number,
  extra?: Record<string, unknown>,
) => ({
  id,
  wallId,
  type,
  offsetAlongWall,
  ...(width !== undefined ? { width } : {}),
  ...extra,
})

export const rectRoomSpec = <T extends string = Twin3dRoomSpec['type']>(
  id: string,
  name: string,
  type: T,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  extra?: Record<string, unknown>,
) => ({
  id,
  name,
  type,
  polygon: rectPoly(x0, y0, x1, y1),
  ...extra,
})

export const worldFurnSpec = (
  id: string,
  assetId: string,
  x: number,
  y: number,
  opts: {
    roomId?: string
    label?: string
    rotationDeg?: number
    size?: Twin3dFurnitureSpec['size']
  } = {},
): Twin3dFurnitureSpec => ({
  id,
  assetId,
  ...(opts.label ? { label: opts.label } : {}),
  ...(opts.roomId ? { roomId: opts.roomId } : {}),
  ...(opts.size ? { size: opts.size } : {}),
  placement: {
    mode: 'world',
    position: [x, y],
    ...(opts.rotationDeg !== undefined ? { rotationDeg: opts.rotationDeg } : {}),
  },
})

export const wallFurnSpec = (
  id: string,
  assetId: string,
  roomId: string,
  wallId: string,
  opts: {
    label?: string
    anchor?: 'start' | 'center' | 'end'
    offsetAlongWall?: number
    elevation?: number
    size?: Twin3dFurnitureSpec['size']
  } = {},
): Twin3dFurnitureSpec => ({
  id,
  assetId,
  ...(opts.label ? { label: opts.label } : {}),
  roomId,
  ...(opts.size ? { size: opts.size } : {}),
  placement: {
    mode: 'wall_attach',
    wallId,
    roomId,
    anchor: opts.anchor ?? 'center',
    ...(opts.offsetAlongWall !== undefined ? { offsetAlongWall: opts.offsetAlongWall } : {}),
    ...(opts.elevation !== undefined ? { elevation: opts.elevation } : {}),
  },
})

export const makeInspectedSheet = (
  overrides: Partial<NonNullable<InspectedFloorplan['sheet']>> = {},
): NonNullable<InspectedFloorplan['sheet']> => ({
  id: 'sh-1',
  name: '一层平面图',
  imageUrl: '/sheet.png',
  fileId: 'f-1',
  mediaId: null,
  x: 0,
  y: 0,
  width: 2400,
  height: 1600,
  mmPerUnit: 10,
  sourceWidth: 2400,
  sourceHeight: 1600,
  contentBox: null,
  ...overrides,
})

export const makeInspectedArea = (
  id: string,
  name: string,
  areaType: string,
  rx0: number,
  ry0: number,
  rx1: number,
  ry1: number,
): InspectedSheetArea => ({ id, name, areaType, rx0, ry0, rx1, ry1 })

export function makeSimpleRectVisionJson(
  opts: {
    w?: number
    h?: number
    inset?: number
    outerBoundsNorm?: { west: number; east: number; north: number; south: number }
    openings?: Record<string, unknown>[]
    furniture?: Twin3dFurnitureSpec[]
    roomId?: string
  } = {},
): string {
  const w = opts.w ?? 8000
  const h = opts.h ?? 6000
  const inset = opts.inset ?? 200
  return JSON.stringify({
    outerBoundsNorm: opts.outerBoundsNorm ?? { west: 0.24, east: 0.78, north: 0.11, south: 0.86 },
    walls: rectWalls(w, h),
    openings: opts.openings ?? [openingSpec('OP1', 'W1', 'standard_window', 3000)],
    rooms: [
      rectRoomSpec(opts.roomId ?? 'R1', '客厅', 'living', inset, inset, w - inset, h - inset),
    ],
    furniture: opts.furniture ?? [],
  })
}

export function makeSimpleFloorShell(tag: string, imageUrl: string, widthMm = 10000): Twin3dShell {
  return {
    backdrop2d: { imageUrl, sourceWidth: 1200, sourceHeight: 800 },
    walls: rectWalls(widthMm, 6000, { prefix: `${tag}_W`, thickness: 240 }),
    openings: [openingSpec(`${tag}_D1`, `${tag}_W1`, 'entry_door', 2000) as Twin3dOpeningSpec],
    rooms: [
      rectRoomSpec(
        `${tag}_R1`,
        tag === '1F' ? '一层客厅' : '二层主卧',
        tag === '1F' ? 'living' : 'master_bedroom',
        240,
        240,
        widthMm - 240,
        5760,
      ),
    ],
  }
}

export function buildBoardSceneFixture(opts: {
  sheetName?: string
  fileId?: string
  imageUrl?: string
  mediaId?: string | null
  mmPerUnit?: number
  areas?: Array<{ x: number; y: number; w: number; h: number; type: AreaType; name: string }>
  points?: Array<{
    symbolId: string
    x: number
    y: number
    data?: Record<string, unknown>
  }>
  standardized?: { url: string; mediaId: string; mode?: 'standardized' | 'original' }
}): StoredScene {
  const fileId = opts.fileId ?? 'sheet-file-1'
  const imageUrl = opts.imageUrl ?? '/api/media/file/demo-floor-plan.png'
  const s = createSheet({ objects: [] }, { name: opts.sheetName ?? '一层平面', fileId })
  let doc = s.doc
  for (const a of opts.areas ?? []) {
    doc = createArea(doc, { x: a.x, y: a.y, w: a.w, h: a.h }, a.type, a.name).doc
  }
  for (const p of opts.points ?? []) {
    doc = createPoint(
      doc,
      {
        symbolId: p.symbolId,
        sizeCm: null,
        real: false,
        data: { deviceType: p.symbolId, ...p.data },
      },
      { x: p.x, y: p.y },
    ).doc
  }
  let files: Record<string, { id: string; dataURL: string; mimeType: string }> = {
    [fileId]: { id: fileId, dataURL: imageUrl, mimeType: 'image/png' },
  }
  if (opts.standardized) {
    const upd = applyBackdropUpdateToBoard({
      doc,
      files,
      sheetId: s.obj.sheetId,
      mode: opts.standardized.mode ?? 'standardized',
      url: opts.standardized.mode === 'original' ? imageUrl : opts.standardized.url,
      mediaId:
        opts.standardized.mode === 'original'
          ? (opts.mediaId ?? 'orig-1')
          : opts.standardized.mediaId,
      originalImageUrl: imageUrl,
      originalMediaId: opts.mediaId ?? null,
      standardizedImageUrl: opts.standardized.url,
      standardizedMediaId: opts.standardized.mediaId,
    })!
    doc = upd.doc
    files = upd.files
  }
  const scene = compactScene(encodeDoc(doc), files)
  const sheetEl = scene.elements.find((e) => e.customData?.kind === 'sheet')
  if (sheetEl?.customData) {
    if (opts.mediaId !== undefined && !opts.standardized) sheetEl.customData.mediaId = opts.mediaId
    if (opts.mmPerUnit !== undefined) sheetEl.customData.mmPerUnit = opts.mmPerUnit
  }
  return scene
}
