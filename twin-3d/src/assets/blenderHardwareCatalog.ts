export type BlenderHardwareCategoryId = 'smart_panel' | 'smart_switch' | 'curtain_motor' | 'smart_lock' | 'sensor_hub';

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
  glbUrl: string;
  dimensionsMm: { width: number; height: number; depth: number };
  fileSizeKb: number;
  dracoCompressed: boolean;
  finishTags: readonly string[];
  materialNote: string;
  heroAngle: BlenderHardwareCameraPreset;
  macroAngle: BlenderHardwareCameraPreset;
}

const angle = (azimuthDeg: number, elevationDeg: number, distanceScale: number): BlenderHardwareCameraPreset => ({
  azimuthDeg, elevationDeg, distanceScale,
});

const hw = (
  id: string, nameZh: string, nameEn: string, sku: string, categoryId: BlenderHardwareCategoryId, categoryZh: string,
  dims: [number, number, number], fileSizeKb: number, finishTags: readonly string[], materialNote: string,
  heroAngle: BlenderHardwareCameraPreset, macroAngle: BlenderHardwareCameraPreset, brand = 'Aqara'
): BlenderHardwareAsset => ({
  id, nameZh, nameEn, brand, sku, categoryId, categoryZh,
  glbUrl: `./models/hardware/${id}.glb`,
  dimensionsMm: { width: dims[0], height: dims[1], depth: dims[2] },
  fileSizeKb, dracoCompressed: true, finishTags, materialNote, heroAngle, macroAngle,
});

export const BLENDER_HARDWARE_GLBS: readonly BlenderHardwareAsset[] = [
  hw('aqara_panel_s1_plus', 'Aqara 妙控屏 S1 Plus', 'Aqara MagicPad S1 Plus', 'MP-K01D · v2', 'smart_panel', '中控智慧屏',
    [172, 86, 14], 164, ['6.9" 全景屏', '2.5D 光学盖板', 'Cycles AO 烘焙', '86 双联暗盒'],
    'Blender v2 原生 PBR：Clearcoat 光学盖板、Transmission 玻璃、Emissive 自发光界面与 OptiX AO',
    angle(-22, 11, 1.06), angle(-34, 7, 0.56)),
  hw('aqara_switch_h1_pro', 'Aqara 智能墙壁开关 H1 Pro', 'Aqara Smart Wall Switch H1 Pro', 'WS-EUK04-PRO · v2', 'smart_switch', '智能墙壁开关',
    [86, 86, 11], 147, ['星空灰 AG 磨砂玻璃', '三联微缝按键', 'CNC 钻切亮边', 'Cycles AO 烘焙'],
    'Blender v2 原生 PBR：细腻星空灰 AG 磨砂玻璃纹理、Clearcoat 亮边、Emissive 指示灯与 OptiX AO',
    angle(24, 13, 1.08), angle(36, 9, 0.58)),
  hw('aqara_switch_d1_2g', 'Aqara 智能墙壁开关 D1 双键', 'Aqara Smart Wall Switch D1 (2-Gang)', 'QBKG22LM · v2', 'smart_switch', '智能墙壁开关',
    [86, 86, 11], 73, ['雪岩白哑光 PC', '零火双键微缝', '微光状态指示', 'Cycles AO 烘焙'],
    'Blender v2 原生 PBR：高定雪岩白阻燃哑光 PC 面板、键缝真实 AO 阴影与微光指示灯',
    angle(24, 13, 1.08), angle(35, 10, 0.58)),
  hw('aqara_switch_s1e', 'Aqara 妙控开关 S1E', 'Aqara Magic Switch S1E', 'MS-K01D · v2', 'smart_panel', '彩屏智能开关',
    [86, 86, 13], 179, ['4 寸多宫格彩屏', '2.5D 透光盖板', '单 86 暗盒直装', 'Cycles AO 烘焙'],
    'Blender v2 原生 PBR：4 寸自发光 UI 彩屏、Clearcoat + Transmission 光学盖板与 OptiX AO',
    angle(-22, 12, 1.08), angle(-34, 8, 0.58)),
  hw('smart_curtain_motor', '智能静音窗帘电机', 'Smart Silent Curtain Motor', 'CM-M01 · v2', 'curtain_motor', '窗帘遮阳电机',
    [75, 280, 75], 103, ['阳极氧化铝机身', '双轨快拆传动头', '环形呼吸状态灯', 'Cycles AO 烘焙'],
    'Blender v2 原生 PBR：拉丝阳极氧化金属垂挂机身、双轨传动端头、底部散热槽 AO 与环形 LED',
    angle(28, 10, 1.12), angle(30, 14, 0.54)),
] as const;

export function findBlenderHardwareById(id?: string | null): BlenderHardwareAsset {
  return (id && BLENDER_HARDWARE_GLBS.find((entry) => entry.id === id)) || BLENDER_HARDWARE_GLBS[0];
}
