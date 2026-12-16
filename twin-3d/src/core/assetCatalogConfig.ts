import type { GlbAssetMapping, GlbMaterialMode, GlbMaterialSlot } from './glbAdapter';

export interface StudioVisualConfig {
  glbMaterialMode: GlbMaterialMode;
  glbOverrides: Record<string, GlbAssetMapping>;
}

export const EXTERNAL_BLENDER_PACK_URL_PREFIX = '/models/blender-pack/' as const;

export const glbSpec = (
  id: string,
  materialSlot: GlbMaterialSlot | undefined,
  preserveAspect: boolean,
  castShadow: boolean,
  extra?: Partial<GlbAssetMapping>,
): [string, GlbAssetMapping] => [
  id,
  { url: `./models/${id}.glb`, ...(materialSlot ? { materialSlot } : {}), preserveAspect, castShadow, ...extra },
];

export const externalBlenderPackGlbSpec = (
  id: string,
  preserveAspect: boolean,
  castShadow: boolean,
  extra?: Partial<GlbAssetMapping>,
): [string, GlbAssetMapping] => [
  id,
  {
    url: `${EXTERNAL_BLENDER_PACK_URL_PREFIX}${id}.glb`,
    preserveAspect,
    castShadow,
    materialMode: 'preserve',
    ...extra,
  },
];

export const DEFAULT_STUDIO_VISUAL_CONFIG: StudioVisualConfig = {
  glbMaterialMode: 'luxury_dark',
  glbOverrides: Object.fromEntries([
    glbSpec('sofa_curved', 'fabric_sofa', false, true),
    externalBlenderPackGlbSpec('armchair', true, true),
    glbSpec('coffee_table_round_set', 'warm_wood', true, true),
    glbSpec('side_table_round', 'warm_wood', true, true),
    externalBlenderPackGlbSpec('dining_chair', true, true),
    glbSpec('bed_double', 'fabric_sofa', false, true),
    glbSpec('nightstand', 'warm_wood', true, true),
    glbSpec('desk_study', 'warm_wood', false, true),
    glbSpec('office_chair', 'fabric_sofa', true, true, { sourceForwardRotationDeg: 130 }),
    glbSpec('potted_plant', 'foliage', true, false),
    glbSpec('indoor_planter', 'foliage', true, false),
    glbSpec('art_pedestal', 'ceramic', true, false),
    glbSpec('fridge_double', 'appliance_glass', false, true, { sourceForwardRotationDeg: -90 }),
    glbSpec('range_hood', 'appliance_glass', true, false),
    glbSpec('tv_wall', 'appliance_glass', false, false, { doubleSided: true }),
    glbSpec('toilet_standard', 'ceramic', true, false, { sourceForwardRotationDeg: -90 }),
    glbSpec('shower_set', 'brushed_metal', true, false, { sourceForwardRotationDeg: -90 }),
  ]),
};

export const LUXURY_PENTHOUSE_PROCEDURAL_ASSET_IDS = ['elevator_door', 'closet_island', 'activity_table'] as const;
