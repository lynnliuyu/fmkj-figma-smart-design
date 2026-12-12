import type { ItemSpec, OpeningSpec, PlacementSpec, RoomSpec, Vec2Mm, WallSpec } from '../core/types';

type WallAttach = Extract<PlacementSpec, { mode: 'wall_attach' }>;
type WorldPlace = Extract<PlacementSpec, { mode: 'world' }>;
type RelPlace = Extract<PlacementSpec, { mode: 'relative_to' }>;
type CornerPlace = Extract<PlacementSpec, { mode: 'corner_attach' }>;

export const wall = (
  id: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  type: NonNullable<WallSpec['type']> = 'interior',
  extra?: Partial<Omit<WallSpec, 'id' | 'start' | 'end' | 'type'>>,
): WallSpec => ({ id, start: [x1, y1], end: [x2, y2], type, ...extra });

export const door = (
  id: string,
  wallId: string,
  type: OpeningSpec['type'],
  offsetAlongWall: number,
  width: number,
  extra?: Partial<Omit<OpeningSpec, 'id' | 'wallId' | 'type' | 'offsetAlongWall' | 'width'>>,
): OpeningSpec => ({ id, wallId, type, offsetAlongWall, width, ...extra });

export const win = (
  id: string,
  wallId: string,
  type: 'standard_window' | 'bay_window' | 'floor_window',
  offsetAlongWall: number,
  width: number,
  sillHeight: number,
  height: number,
): OpeningSpec => ({ id, wallId, type, offsetAlongWall, width, sillHeight, height });

export const rect = (x1: number, y1: number, x2: number, y2: number): Vec2Mm[] => [
  [x1, y1],
  [x2, y1],
  [x2, y2],
  [x1, y2],
];

export const room = (
  id: string,
  name: string,
  type: RoomSpec['type'],
  polygon: Vec2Mm[],
  extra?: Partial<Omit<RoomSpec, 'id' | 'name' | 'type' | 'polygon'>>,
): RoomSpec => ({ id, name, type, ...extra, polygon });

export const onWall = (
  wallId: string,
  roomId: string | undefined,
  anchor: WallAttach['anchor'],
  offsetAlongWall?: number,
  extra?: Partial<Omit<WallAttach, 'mode' | 'wallId' | 'roomId' | 'anchor' | 'offsetAlongWall'>>,
): WallAttach => ({
  mode: 'wall_attach',
  wallId,
  ...(extra?.side !== undefined ? { side: extra.side } : {}),
  ...(roomId !== undefined ? { roomId } : {}),
  ...(anchor !== undefined ? { anchor } : {}),
  ...(extra?.openingId !== undefined ? { openingId: extra.openingId } : {}),
  ...(offsetAlongWall !== undefined ? { offsetAlongWall } : {}),
  ...(extra?.wallGap !== undefined ? { wallGap: extra.wallGap } : {}),
  ...(extra?.elevation !== undefined ? { elevation: extra.elevation } : {}),
  ...(extra?.extraRotationDeg !== undefined ? { extraRotationDeg: extra.extraRotationDeg } : {}),
});

export const atWorld = (
  x: number,
  y: number,
  rotationDeg?: number,
  elevation?: number,
): WorldPlace => ({
  mode: 'world',
  position: [x, y],
  ...(rotationDeg !== undefined ? { rotationDeg } : {}),
  ...(elevation !== undefined ? { elevation } : {}),
});

export const relTo = (
  targetItemId: string,
  relation: RelPlace['relation'],
  gap?: number,
  lateralOffset?: number,
  rotationOffsetDeg?: number,
): RelPlace => ({
  mode: 'relative_to',
  targetItemId,
  relation,
  ...(gap !== undefined ? { gap } : {}),
  ...(lateralOffset !== undefined ? { lateralOffset } : {}),
  ...(rotationOffsetDeg !== undefined ? { rotationOffsetDeg } : {}),
});

export const atCorner = (wallAId: string, wallBId: string, roomId: string): CornerPlace => ({
  mode: 'corner_attach',
  wallAId,
  wallBId,
  roomId,
});

export const item = (
  id: string,
  assetId: string,
  label: string,
  roomId: string,
  placement: PlacementSpec,
  size?: [number, number, number],
  params?: Record<string, number | string | boolean>,
): ItemSpec => ({
  id,
  assetId,
  label,
  roomId,
  ...(size ? { size: { width: size[0], depth: size[1], height: size[2] } } : {}),
  ...(params ? { params } : {}),
  placement,
});
