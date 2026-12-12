import { DEFAULT_RESIDENTIAL_STANDARDS, STANDARD_LABELS } from './standards';
import type { AssetDefinition, FloorPlanSpec, ZonePresetDefinition } from './types';
import {
  createSchema,
  vArr,
  vBool,
  vEnum,
  vLit,
  vNum,
  vObj,
  vOpt,
  vPrim,
  vRec,
  vStr,
  vUnion,
  vVec2,
} from './validate';

const str1 = vStr(true);
const strOpt = vOpt(vStr());
const fin = vNum();
const finOpt = vOpt(fin);
const pos = vNum({ positive: true });
const posOpt = vOpt(pos);
const nonNeg = vNum({ min: 0 });
const nonNegOpt = vOpt(nonNeg);

const wallV = vObj({
  id: str1,
  start: vVec2,
  end: vVec2,
  type: vOpt(vEnum(['exterior', 'interior', 'partition', 'half'])),
  thickness: posOpt,
  height: posOpt,
  cutawayPriority: vOpt(vEnum(['auto', 'always_cut', 'never_cut'])),
});

const openingV = vObj({
  id: str1,
  wallId: str1,
  type: vEnum(['entry_door', 'interior_door', 'sliding_door', 'garage_door', 'archway', 'standard_window', 'bay_window', 'floor_window']),
  offsetAlongWall: fin,
  width: posOpt,
  height: posOpt,
  sillHeight: nonNegOpt,
  swingSide: vOpt(vEnum(['left', 'right'])),
  hingeAt: vOpt(vEnum(['start', 'end'])),
  openAngleDeg: vOpt(vNum({ min: 0, max: 160 })),
});

const roomV = vObj({
  id: str1,
  name: str1,
  type: vEnum([
    'living', 'dining', 'living_dining', 'bedroom', 'master_bedroom', 'study',
    'kitchen', 'bathroom', 'entry', 'balcony', 'hallway', 'garage', 'terrace',
    'porch', 'laundry', 'utility', 'closet', 'pool',
  ]),
  polygon: vArr(vVec2, 3),
  ceilingHeight: posOpt,
  floorElevationMm: nonNegOpt,
  isWetArea: vOpt(vBool),
});

const placementV = vUnion('mode', {
  wall_attach: vObj({
    mode: vLit('wall_attach'),
    wallId: str1,
    side: vOpt(vEnum(['left', 'right'])),
    roomId: strOpt,
    anchor: vOpt(vEnum(['start', 'end', 'center', 'opening_latch', 'opening_hinge', 'opening_center'])),
    openingId: strOpt,
    offsetAlongWall: finOpt,
    wallGap: finOpt,
    elevation: finOpt,
    extraRotationDeg: finOpt,
  }),
  corner_attach: vObj({
    mode: vLit('corner_attach'),
    wallAId: str1,
    wallBId: str1,
    primaryWall: vOpt(vEnum(['A', 'B'])),
    roomId: strOpt,
    offsetAlongPrimary: finOpt,
    offsetFromSecondary: finOpt,
    elevation: finOpt,
  }),
  relative_to: vObj({
    mode: vLit('relative_to'),
    targetItemId: str1,
    relation: vEnum(['front', 'back', 'left', 'right', 'above', 'on_top', 'center_above']),
    gap: finOpt,
    lateralOffset: finOpt,
    rotationOffsetDeg: finOpt,
    elevation: finOpt,
  }),
  world: vObj({
    mode: vLit('world'),
    position: vVec2,
    rotationDeg: finOpt,
    elevation: finOpt,
  }),
});

const itemV = vObj({
  id: str1,
  assetId: str1,
  label: strOpt,
  roomId: strOpt,
  placement: placementV,
  size: vOpt(vObj({ width: posOpt, depth: posOpt, height: posOpt })),
  params: vOpt(vRec(vPrim)),
  sourceZoneId: strOpt,
});

const zoneV = vObj({
  id: str1,
  presetId: str1,
  roomId: str1,
  primaryWallId: str1,
  secondaryWallId: strOpt,
  oppositeWallId: strOpt,
  offsetAlongWall: finOpt,
  mirror: vOpt(vBool),
  options: vOpt(vRec(vPrim)),
});

const backdrop2dV = vObj({
  imageUrl: str1,
  sourceWidth: pos,
  sourceHeight: pos,
  cropPx: vOpt(vObj({ left: nonNeg, top: nonNeg, right: pos, bottom: pos })),
  wallBoundsPx: vOpt(vObj({ west: fin, east: fin, north: fin, south: fin })),
  wallBoundsMm: vOpt(vObj({ minX: fin, maxX: fin, minY: fin, maxY: fin })),
});

const standardsV = vObj({
  architecture: vOpt(vRec(vNum({ finite: false }))),
  mep: vOpt(vRec(vNum({ finite: false }))),
  ergonomics: vOpt(vRec(vNum({ finite: false }))),
});

const wallsV = vArr(wallV, 1);
const openingsV = vArr(openingV);
const roomsV = vArr(roomV);
const zonesOptV = vOpt(vArr(zoneV));
const itemsV = vArr(itemV);

export const floorPlanFieldValidators = {
  backdrop2dOpt: vOpt(backdrop2dV),
  standardsOpt: vOpt(standardsV),
  walls: wallsV,
  openings: openingsV,
  rooms: roomsV,
  zonesOpt: zonesOptV,
  items: itemsV,
};

export const floorPlanSchema = createSchema<FloorPlanSpec>(
  vObj({
    meta: vObj({
      id: str1,
      name: str1,
      description: strOpt,
      unit: vLit('mm'),
      lightingDesignMode: vOpt(vEnum(['main_light', 'no_main_light'])),
      acDesignMode: vOpt(vEnum(['central', 'wall_split'])),
      backdrop2d: vOpt(backdrop2dV),
      standards: vOpt(standardsV),
    }),
    walls: wallsV,
    openings: openingsV,
    rooms: roomsV,
    zones: zonesOptV,
    items: itemsV,
  }),
);

/** 校验并解析 JSON 字符串为 FloorPlanSpec */
export function parseFloorPlanJson(
  rawJson: string,
): { ok: true; data: FloorPlanSpec } | { ok: false; error: string } {
  try {
    const result = floorPlanSchema.safeParse(JSON.parse(rawJson));
    if (!result.success) {
      return {
        ok: false,
        error: result.error.issues
          .slice(0, 6)
          .map((i) => `${i.path.join('.') || 'root'}: ${i.message}`)
          .join('\n'),
      };
    }
    return { ok: true, data: result.data };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'JSON 解析失败' };
  }
}

/** 导出面向下游识图 AI 的极简资产与标准字典（最小化 Prompt Token） */
export function buildCompactAiManifest(
  assets: AssetDefinition[],
  presets: ZonePresetDefinition[],
) {
  return {
    protocolVersion: '1.0',
    unit: 'mm',
    coordinateRule:
      '2D平面(x向东,y向南)，墙体顺时针绘制时 side:"right" 为室内侧；也可直接填 roomId 自动朝向室内',
    placementModes: {
      wall_attach: '贴墙定位：指定 wallId + roomId(或side) + anchor(start|end|center|opening_latch|opening_hinge) + offsetAlongWall',
      corner_attach: '墙角定位：指定 wallAId + wallBId + roomId，自动对齐两墙内角',
      relative_to: '相对定位：指定 targetItemId + relation(front|back|left|right|above|on_top|center_above) + gap',
      world: '兜底平面坐标：position:[x,y] + rotationDeg(0朝南,90朝东,180朝北,-90朝西)',
    },
    standards: {
      architecture: DEFAULT_RESIDENTIAL_STANDARDS.architecture,
      mep: DEFAULT_RESIDENTIAL_STANDARDS.mep,
      ergonomics: DEFAULT_RESIDENTIAL_STANDARDS.ergonomics,
      labels: STANDARD_LABELS,
    },
    zonePresets: presets.map((p) => ({
      id: p.id,
      name: p.nameZh,
      roomTypes: p.roomTypes,
      desc: p.description,
      options: p.defaultOptions,
    })),
    assets: assets.map((a) => ({
      id: a.id,
      name: a.nameZh,
      cat: a.category,
      mount: a.mountType,
      size: [a.defaultSize.width, a.defaultSize.depth, a.defaultSize.height],
      elevKey: a.defaultElevationKey ?? null,
      tags: a.tags.slice(0, 4),
    })),
  };
}
