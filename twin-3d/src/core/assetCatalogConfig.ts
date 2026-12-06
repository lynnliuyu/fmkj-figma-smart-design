import type { GlbAssetMapping } from './glbAdapter';

/**
 * 视觉与资产风格配置中心（按品类分层：纤薄烟熏水晶墙 / 高通透柜体 / 奶白微透家居 / 100% 实心科技设备）
 */
export type VisualStyleProfile = 'q_soft' | 'architectural';

export interface StudioVisualConfig {
  styleProfile: VisualStyleProfile;
  wallTranslucentOpacity: number;
  cabinetTranslucentOpacity: number;
  furnitureTranslucentOpacity: number;
  softFurnitureTranslucentOpacity: number;
  deviceOpacity: number;
  /** 外部 Q 版或 CC0 .glb 模型热替换表，放入 public/models/ 后在此登记即可生效 */
  glbOverrides: Record<string, GlbAssetMapping>;
}

export const DEFAULT_STUDIO_VISUAL_CONFIG: StudioVisualConfig = {
  styleProfile: 'q_soft',
  wallTranslucentOpacity: 0.34,
  cabinetTranslucentOpacity: 0.28,
  furnitureTranslucentOpacity: 0.86,
  softFurnitureTranslucentOpacity: 0.9,
  deviceOpacity: 1.0,
  glbOverrides: {
    // 可按需替换的 Q 版核心软装模型示例（使用相对路径兼容 /twin-3d/ 子路径挂载）：
    // bed_double: { url: './models/q_bed_double.glb', materialRole: 'furnitureSoft' },
    // sofa_curved: { url: './models/q_sofa_curved.glb', materialRole: 'furnitureSoft' },
    // armchair: { url: './models/q_armchair.glb', materialRole: 'furnitureSoft' },
    // toilet_standard: { url: './models/q_toilet.glb', materialRole: 'device' },
  },
};
