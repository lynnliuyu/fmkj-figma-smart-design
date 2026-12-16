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
    externalBlenderPackGlbSpec('sofa_curved', false, true),
    externalBlenderPackGlbSpec('armchair', true, true),
    externalBlenderPackGlbSpec('coffee_table_round_set', true, true),
    externalBlenderPackGlbSpec('side_table_round', true, true),
    externalBlenderPackGlbSpec('dining_chair', true, true),
    externalBlenderPackGlbSpec('bed_double', false, true),
    externalBlenderPackGlbSpec('nightstand', true, true),
    externalBlenderPackGlbSpec('desk_study', false, true),
    externalBlenderPackGlbSpec('office_chair', true, true),
    externalBlenderPackGlbSpec('potted_plant', true, false),
    externalBlenderPackGlbSpec('indoor_planter', true, false, { doubleSided: true }),
    glbSpec('art_pedestal', 'ceramic', true, false),
    externalBlenderPackGlbSpec('fridge_double', false, true),
    glbSpec('range_hood', 'appliance_glass', true, false),
    glbSpec('tv_wall', 'appliance_glass', false, false, { doubleSided: true }),
    glbSpec('toilet_standard', 'ceramic', true, false, { sourceForwardRotationDeg: -90 }),
    glbSpec('shower_set', 'brushed_metal', true, false, { sourceForwardRotationDeg: -90 }),
  ]),
};

export const LUXURY_PENTHOUSE_PROCEDURAL_ASSET_IDS = ['elevator_door', 'closet_island', 'activity_table'] as const;
