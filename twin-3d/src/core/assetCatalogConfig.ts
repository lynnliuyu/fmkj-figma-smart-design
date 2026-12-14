import type { GlbAssetMapping, GlbMaterialMode, GlbMaterialSlot } from './glbAdapter';

export interface StudioVisualConfig {
  /** 外部 GLB 资产默认材质模式：'luxury_dark' | 'white_sculpture' */
  glbMaterialMode: GlbMaterialMode;
  /** 外部高精 .glb 模型热替换表（自动归一化原点/朝向/毫米包围盒，失败时回退程序化几何体） */
  glbOverrides: Record<string, GlbAssetMapping>;
}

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

export const DEFAULT_STUDIO_VISUAL_CONFIG: StudioVisualConfig = {
  glbMaterialMode: 'luxury_dark',
  glbOverrides: Object.fromEntries([
    // 客厅 & 餐厅软装
    glbSpec('sofa_curved', 'fabric_sofa', false, true),
    glbSpec('armchair', 'fabric_sofa', true, true),
    glbSpec('coffee_table_round_set', 'warm_wood', true, true),
    glbSpec('side_table_round', 'warm_wood', true, true),
    glbSpec('dining_chair', 'fabric_sofa', true, true),
    // 卧室 & 书房
    glbSpec('bed_double', 'fabric_sofa', false, true),
    glbSpec('nightstand', 'warm_wood', true, true),
    glbSpec('desk_study', 'warm_wood', false, true),
    glbSpec('office_chair', 'fabric_sofa', true, true, { sourceForwardRotationDeg: 130 }),
    // 景观绿植 & 艺术摆件
    glbSpec('potted_plant', 'foliage', true, false),
    glbSpec('indoor_planter', 'foliage', true, false),
    glbSpec('art_pedestal', 'ceramic', true, false),
    // 厨卫 & 智能大家电
    glbSpec('fridge_double', 'appliance_glass', false, true, { sourceForwardRotationDeg: -90 }),
    glbSpec('range_hood', 'appliance_glass', true, false),
    glbSpec('tv_wall', 'appliance_glass', false, false, { doubleSided: true }),
    glbSpec('toilet_standard', 'ceramic', true, false, { sourceForwardRotationDeg: -90 }),
    glbSpec('shower_set', 'brushed_metal', true, false, { sourceForwardRotationDeg: -90 }),
    // 注：washer_dryer / ac_wall_indoor / air_purifier 及 Issue #439 新增 35 件精模在 glbAdapter.ts 的 GLB_ASSET_OVERRIDES 中合并注册
  ]),
};

/**
 * 大平层/豪宅高频程序化建筑极简白模清单（Issue #648）：
 * 无需外部 .glb 覆盖，直接由 `twin-3d/src/assets/luxuryPenthouseAssets.ts` 合批生成低 DrawCall 高精度白模。
 */
export const LUXURY_PENTHOUSE_PROCEDURAL_ASSET_IDS = [
  'elevator_door',
  'closet_island',
  'activity_table',
] as const;
