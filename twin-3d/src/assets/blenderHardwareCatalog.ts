/**
 * 产品库精模硬件（Blender GLB）目录（Issue #682 / #685）：
 * - 面向高定智能硬件真实产品模型（含 Cycles OptiX 烘焙 AO `occlusionTexture`、Clearcoat / Transmission / Emissive / AG 蚀刻磨砂原生 PBR 材质）；
 * - 全部经本地离线 Draco 解码器（./draco/）加载，严格零外部 CDN 依赖；
 * - 后续 Windows 4080 产线新增任何 Blender 导出 `.glb` 时，只需将文件放入
 *   `twin-3d/public/models/hardware/` 并在 `BLENDER_HARDWARE_GLBS` 追加 1 条配置即可即插即用。
 */

export type BlenderHardwareCategoryId =
  | 'smart_panel'
  | 'smart_switch'
  | 'curtain_motor'
  | 'smart_lock'
  | 'sensor_hub';

export interface BlenderHardwareCameraPreset {
  azimuthDeg: number;
  elevationDeg: number;
  distanceScale: number;
}

export interface BlenderHardwareAsset {
  id: string;
  nameZh: string;
  nameEn: string;
  brand: string;
  sku: string;
  categoryId: BlenderHardwareCategoryId;
  categoryZh: string;
  /** 指向 twin-3d/public/models/hardware/*.glb 的相对路径（严禁外链 CDN） */
  glbUrl: string;
  dimensionsMm: { width: number; height: number; depth: number };
  fileSizeKb: number;
  dracoCompressed: boolean;
  finishTags: readonly string[];
  materialNote: string;
  heroAngle: BlenderHardwareCameraPreset;
  macroAngle: BlenderHardwareCameraPreset;
}

export const BLENDER_HARDWARE_GLBS: readonly BlenderHardwareAsset[] = [
  {
    id: 'aqara_panel_s1_plus',
    nameZh: 'Aqara 妙控屏 S1 Plus',
    nameEn: 'Aqara MagicPad S1 Plus',
    brand: 'Aqara',
    sku: 'MP-K01D · v2',
    categoryId: 'smart_panel',
    categoryZh: '中控智慧屏',
    glbUrl: './models/hardware/aqara_panel_s1_plus.glb',
    dimensionsMm: { width: 172, height: 86, depth: 14 },
    fileSizeKb: 164,
    dracoCompressed: true,
    finishTags: ['6.9" 全景屏', '2.5D 光学盖板', 'Cycles AO 烘焙', '86 双联暗盒'],
    materialNote: 'Blender v2 原生 PBR：Clearcoat 光学盖板、Transmission 玻璃、Emissive 自发光界面与 OptiX AO',
    heroAngle: { azimuthDeg: -22, elevationDeg: 11, distanceScale: 1.06 },
    macroAngle: { azimuthDeg: -34, elevationDeg: 7, distanceScale: 0.56 },
  },
  {
    id: 'aqara_switch_h1_pro',
    nameZh: 'Aqara 智能墙壁开关 H1 Pro',
    nameEn: 'Aqara Smart Wall Switch H1 Pro',
    brand: 'Aqara',
    sku: 'WS-EUK04-PRO · v2',
    categoryId: 'smart_switch',
    categoryZh: '智能墙壁开关',
    glbUrl: './models/hardware/aqara_switch_h1_pro.glb',
    dimensionsMm: { width: 86, height: 86, depth: 11 },
    fileSizeKb: 147,
    dracoCompressed: true,
    finishTags: ['星空灰 AG 磨砂玻璃', '三联微缝按键', 'CNC 钻切亮边', 'Cycles AO 烘焙'],
    materialNote: 'Blender v2 原生 PBR：细腻星空灰 AG 磨砂玻璃纹理、Clearcoat 亮边、Emissive 指示灯与 OptiX AO',
    heroAngle: { azimuthDeg: 24, elevationDeg: 13, distanceScale: 1.08 },
    macroAngle: { azimuthDeg: 36, elevationDeg: 9, distanceScale: 0.58 },
  },
  {
    id: 'aqara_switch_d1_2g',
    nameZh: 'Aqara 智能墙壁开关 D1 双键',
    nameEn: 'Aqara Smart Wall Switch D1 (2-Gang)',
    brand: 'Aqara',
    sku: 'QBKG22LM · v2',
    categoryId: 'smart_switch',
    categoryZh: '智能墙壁开关',
    glbUrl: './models/hardware/aqara_switch_d1_2g.glb',
    dimensionsMm: { width: 86, height: 86, depth: 11 },
    fileSizeKb: 73,
    dracoCompressed: true,
    finishTags: ['雪岩白哑光 PC', '零火双键微缝', '微光状态指示', 'Cycles AO 烘焙'],
    materialNote: 'Blender v2 原生 PBR：高定雪岩白阻燃哑光 PC 面板、键缝真实 AO 阴影与微光指示灯',
    heroAngle: { azimuthDeg: 24, elevationDeg: 13, distanceScale: 1.08 },
    macroAngle: { azimuthDeg: 35, elevationDeg: 10, distanceScale: 0.58 },
  },
  {
    id: 'aqara_switch_s1e',
    nameZh: 'Aqara 妙控开关 S1E',
    nameEn: 'Aqara Magic Switch S1E',
    brand: 'Aqara',
    sku: 'MS-K01D · v2',
    categoryId: 'smart_panel',
    categoryZh: '彩屏智能开关',
    glbUrl: './models/hardware/aqara_switch_s1e.glb',
    dimensionsMm: { width: 86, height: 86, depth: 13 },
    fileSizeKb: 179,
    dracoCompressed: true,
    finishTags: ['4 寸多宫格彩屏', '2.5D 透光盖板', '单 86 暗盒直装', 'Cycles AO 烘焙'],
    materialNote: 'Blender v2 原生 PBR：4 寸自发光 UI 彩屏、Clearcoat + Transmission 光学盖板与 OptiX AO',
    heroAngle: { azimuthDeg: -22, elevationDeg: 12, distanceScale: 1.08 },
    macroAngle: { azimuthDeg: -34, elevationDeg: 8, distanceScale: 0.58 },
  },
  {
    id: 'smart_curtain_motor',
    nameZh: '智能静音窗帘电机',
    nameEn: 'Smart Silent Curtain Motor',
    brand: 'Aqara',
    sku: 'CM-M01 · v2',
    categoryId: 'curtain_motor',
    categoryZh: '窗帘遮阳电机',
    glbUrl: './models/hardware/smart_curtain_motor.glb',
    dimensionsMm: { width: 75, height: 280, depth: 75 },
    fileSizeKb: 103,
    dracoCompressed: true,
    finishTags: ['阳极氧化铝机身', '双轨快拆传动头', '环形呼吸状态灯', 'Cycles AO 烘焙'],
    materialNote: 'Blender v2 原生 PBR：拉丝阳极氧化金属垂挂机身、双轨传动端头、底部散热槽 AO 与环形 LED',
    heroAngle: { azimuthDeg: 28, elevationDeg: 10, distanceScale: 1.12 },
    macroAngle: { azimuthDeg: 30, elevationDeg: 14, distanceScale: 0.54 },
  },
] as const;

export function findBlenderHardwareById(id?: string | null): BlenderHardwareAsset {
  if (id) {
    const found = BLENDER_HARDWARE_GLBS.find((entry) => entry.id === id);
    if (found) return found;
  }
  return BLENDER_HARDWARE_GLBS[0];
}
