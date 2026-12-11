import { z } from 'zod';
import { DEFAULT_RESIDENTIAL_STANDARDS, STANDARD_LABELS } from './standards';
import type { AssetDefinition, FloorPlanSpec, ZonePresetDefinition } from './types';

const vec2Schema = z.tuple([z.number().finite(), z.number().finite()]);

const wallSchema = z.object({
  id: z.string().min(1),
  start: vec2Schema,
  end: vec2Schema,
  type: z.enum(['exterior', 'interior', 'partition', 'half']).optional(),
  thickness: z.number().positive().optional(),
  height: z.number().positive().optional(),
  cutawayPriority: z.enum(['auto', 'always_cut', 'never_cut']).optional(),
});

const openingSchema = z.object({
  id: z.string().min(1),
  wallId: z.string().min(1),
  type: z.enum([
    'entry_door',
    'interior_door',
    'sliding_door',
    'garage_door',
    'archway',
    'standard_window',
    'bay_window',
    'floor_window',
  ]),
  offsetAlongWall: z.number().finite(),
  width: z.number().positive().optional(),
  height: z.number().positive().optional(),
  sillHeight: z.number().min(0).optional(),
  swingSide: z.enum(['left', 'right']).optional(),
  hingeAt: z.enum(['start', 'end']).optional(),
  openAngleDeg: z.number().min(0).max(160).optional(),
});

const roomSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  type: z.enum([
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
    'pool',
  ]),
  polygon: z.array(vec2Schema).min(3),
  ceilingHeight: z.number().positive().optional(),
  floorElevationMm: z.number().min(0).optional(),
  isWetArea: z.boolean().optional(),
});

const placementSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('wall_attach'),
    wallId: z.string().min(1),
    side: z.enum(['left', 'right']).optional(),
    roomId: z.string().optional(),
    anchor: z
      .enum(['start', 'end', 'center', 'opening_latch', 'opening_hinge', 'opening_center'])
      .optional(),
    openingId: z.string().optional(),
    offsetAlongWall: z.number().finite().optional(),
    wallGap: z.number().finite().optional(),
    elevation: z.number().finite().optional(),
    extraRotationDeg: z.number().finite().optional(),
  }),
  z.object({
    mode: z.literal('corner_attach'),
    wallAId: z.string().min(1),
    wallBId: z.string().min(1),
    primaryWall: z.enum(['A', 'B']).optional(),
    roomId: z.string().optional(),
    offsetAlongPrimary: z.number().finite().optional(),
    offsetFromSecondary: z.number().finite().optional(),
    elevation: z.number().finite().optional(),
  }),
  z.object({
    mode: z.literal('relative_to'),
    targetItemId: z.string().min(1),
    relation: z.enum(['front', 'back', 'left', 'right', 'above', 'on_top', 'center_above']),
    gap: z.number().finite().optional(),
    lateralOffset: z.number().finite().optional(),
    rotationOffsetDeg: z.number().finite().optional(),
    elevation: z.number().finite().optional(),
  }),
  z.object({
    mode: z.literal('world'),
    position: vec2Schema,
    rotationDeg: z.number().finite().optional(),
    elevation: z.number().finite().optional(),
  }),
]);

const itemSchema = z.object({
  id: z.string().min(1),
  assetId: z.string().min(1),
  label: z.string().optional(),
  roomId: z.string().optional(),
  placement: placementSchema,
  size: z
    .object({
      width: z.number().positive().optional(),
      depth: z.number().positive().optional(),
      height: z.number().positive().optional(),
    })
    .optional(),
  params: z.record(z.union([z.number(), z.string(), z.boolean()])).optional(),
  sourceZoneId: z.string().optional(),
});

const zoneSchema = z.object({
  id: z.string().min(1),
  presetId: z.string().min(1),
  roomId: z.string().min(1),
  primaryWallId: z.string().min(1),
  secondaryWallId: z.string().optional(),
  oppositeWallId: z.string().optional(),
  offsetAlongWall: z.number().finite().optional(),
  mirror: z.boolean().optional(),
  options: z.record(z.union([z.number(), z.string(), z.boolean()])).optional(),
});

const backdrop2dSchema = z.object({
  imageUrl: z.string().min(1),
  sourceWidth: z.number().positive(),
  sourceHeight: z.number().positive(),
  cropPx: z
    .object({
      left: z.number().min(0),
      top: z.number().min(0),
      right: z.number().positive(),
      bottom: z.number().positive(),
    })
    .optional(),
  wallBoundsPx: z
    .object({
      west: z.number().finite(),
      east: z.number().finite(),
      north: z.number().finite(),
      south: z.number().finite(),
    })
    .optional(),
  wallBoundsMm: z
    .object({
      minX: z.number().finite(),
      maxX: z.number().finite(),
      minY: z.number().finite(),
      maxY: z.number().finite(),
    })
    .optional(),
});

export const floorPlanSchema = z.object({
  meta: z.object({
    id: z.string().min(1),
    name: z.string().min(1),
    description: z.string().optional(),
    unit: z.literal('mm'),
    lightingDesignMode: z.enum(['main_light', 'no_main_light']).optional(),
    acDesignMode: z.enum(['central', 'wall_split']).optional(),
    backdrop2d: backdrop2dSchema.optional(),
    standards: z
      .object({
        architecture: z.record(z.number()).optional(),
        mep: z.record(z.number()).optional(),
        ergonomics: z.record(z.number()).optional(),
      })
      .optional(),
  }),
  walls: z.array(wallSchema).min(1),
  openings: z.array(openingSchema),
  rooms: z.array(roomSchema),
  zones: z.array(zoneSchema).optional(),
  items: z.array(itemSchema),
});

/** 校验并解析 JSON 字符串为 FloorPlanSpec */
export function parseFloorPlanJson(
  rawJson: string
): { ok: true; data: FloorPlanSpec } | { ok: false; error: string } {
  try {
    const parsed = JSON.parse(rawJson);
    const result = floorPlanSchema.safeParse(parsed);
    if (!result.success) {
      const issues = result.error.issues
        .slice(0, 6)
        .map((i) => `${i.path.join('.') || 'root'}: ${i.message}`)
        .join('\n');
      return { ok: false, error: issues };
    }
    return { ok: true, data: result.data as FloorPlanSpec };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'JSON 解析失败',
    };
  }
}

/**
 * 导出面向下游识图 AI 的极简资产与标准字典（最小化 Prompt Token）
 * 识图 AI 只需要读这份字典，即可输出符合协议的 FloorPlanSpec JSON
 */
export function buildCompactAiManifest(
  assets: AssetDefinition[],
  presets: ZonePresetDefinition[]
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
