/**
 * 产品库精模硬件（Blender GLB）目录（Issue #682）：
 * - 面向高定智能硬件真实产品模型（含 Clearcoat / Transmission / Emissive / AG 磨砂金属原生 PBR 材质）；
 * - 全部经本地离线 Draco 解码器（./draco/）加载，严格零外部 CDN 依赖；
 * - 后续 Windows 4080 产线新增任何 Blender 导出 `.glb` 时，只需将文件放入
 *   `twin-3d/public/models/hardware/` 并在 `BLENDER_HARDWARE_GLBS` 追加 1 条配置即可即插即用。
 */

export type BlenderHardwareCategoryId = 'smart_panel' | 'smart_switch' | 'smart_lock' | 'sensor_hub';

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
    sku: 'MP-K01D',
    categoryId: 'smart_panel',
    categoryZh: '中控智慧屏',
    glbUrl: './models/hardware/aqara_panel_s1_plus.glb',
    dimensionsMm: { width: 172, height: 86, depth: 14 },
    fileSizeKb: 195,
    dracoCompressed: true,
    finishTags: ['2.5D 光学盖板', 'CNC 钻切倒角', '6.9" UI 自发光屏', '86 双联暗盒'],
    materialNote: '完整保留 Blender 原生 PBR：Clearcoat 光学盖板、Transmission 玻璃与 Emissive 自发光界面',
    heroAngle: { azimuthDeg: -22, elevationDeg: 11, distanceScale: 1.06 },
    macroAngle: { azimuthDeg: -34, elevationDeg: 7, distanceScale: 0.56 },
  },
  {
    id: 'aqara_switch_h1_pro',
    nameZh: 'Aqara 智能墙壁开关 H1 Pro',
    nameEn: 'Aqara Smart Wall Switch H1 Pro',
    brand: 'Aqara',
    sku: 'WS-EUK04-PRO',
    categoryId: 'smart_switch',
    categoryZh: '智能墙壁开关',
    glbUrl: './models/hardware/aqara_switch_h1_pro.glb',
    dimensionsMm: { width: 86, height: 86, depth: 11 },
    fileSizeKb: 160,
    dracoCompressed: true,
    finishTags: ['AG 蚀刻磨砂金属', '三联微缝按键', 'CNC 钻切亮边', '微光 LED 指示灯'],
    materialNote: '完整保留 Blender 原生 PBR：AG 蚀刻磨砂面板、Clearcoat 钻切亮边与 Emissive 微光指示灯芯',
    heroAngle: { azimuthDeg: 24, elevationDeg: 13, distanceScale: 1.08 },
    macroAngle: { azimuthDeg: 36, elevationDeg: 9, distanceScale: 0.58 },
  },
] as const;

export function findBlenderHardwareById(id?: string | null): BlenderHardwareAsset {
  if (id) {
    const found = BLENDER_HARDWARE_GLBS.find((entry) => entry.id === id);
    if (found) return found;
  }
  return BLENDER_HARDWARE_GLBS[0];
}
