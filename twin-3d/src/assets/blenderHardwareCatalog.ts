import { EXTERNAL_BLENDER_PACK_URL_PREFIX } from '../core/assetCatalogConfig';

export type BlenderHardwareCategoryId =
  | 'smart_panel'
  | 'smart_switch'
  | 'curtain_motor'
  | 'smart_lock'
  | 'sensor_hub'
  | 'lighting_mep'
  | 'climate_bath'
  | 'power_audio';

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
  heroAngle: BlenderHardwareCameraPreset, macroAngle: BlenderHardwareCameraPreset,
  opts?: { brand?: string; urlPrefix?: string }
): BlenderHardwareAsset => ({
  id, nameZh, nameEn, brand: opts?.brand ?? 'Aqara', sku, categoryId, categoryZh,
  glbUrl: `${opts?.urlPrefix ?? './models/hardware/'}${id}.glb`,
  dimensionsMm: { width: dims[0], height: dims[1], depth: dims[2] },
  fileSizeKb, dracoCompressed: true, finishTags, materialNote, heroAngle, macroAngle,
});

const extHw = (
  id: string, nameZh: string, nameEn: string, sku: string, categoryId: BlenderHardwareCategoryId, categoryZh: string,
  dims: [number, number, number], fileSizeKb: number, finishTags: readonly string[], materialNote: string,
  heroAngle: BlenderHardwareCameraPreset, macroAngle: BlenderHardwareCameraPreset, brand = '繁梦高定'
): BlenderHardwareAsset =>
  hw(id, nameZh, nameEn, sku, categoryId, categoryZh, dims, fileSizeKb, finishTags, materialNote, heroAngle, macroAngle, {
    brand,
    urlPrefix: EXTERNAL_BLENDER_PACK_URL_PREFIX,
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
  // Issue #700: 9 款按需外置高精硬件（`/models/blender-pack/*.glb`）
  extHw('smart_entry_door_lock', '旗舰装甲入户门 + 智能门锁', 'Flagship Armored Entry Door & Smart Lock', 'FM-DR-A100 · v1', 'smart_lock', '智能门锁装甲门',
    [1000, 2200, 120], 103, ['炭灰装甲门体', '金属装饰纵线', '一体指静脉门锁', '外置按需 Draco'],
    'Blender 原生 PBR：炭灰金属装甲饰面、拉丝铜线镶嵌、自发光门铃环与 OptiX AO 烘焙',
    angle(-22, 6, 1.08), angle(-16, 4, 0.52)),
  extHw('recessed_anti_glare_spotlight', '深杯防眩嵌入式智能射灯', 'Deep-Cup Anti-Glare Recessed Spotlight', 'FM-LT-SP95 · v1', 'lighting_mep', '无主灯智能照明',
    [95, 68, 95], 110, ['无边框深杯防眩', 'COB 光学杯', 'Ra97 全光谱', '外置按需 Draco'],
    'Blender 原生 PBR：深黑防眩光杯、微弧无边框面环、暖白 COB 发光核心与 OptiX AO',
    angle(26, -42, 1.12), angle(18, -58, 0.62)),
  extHw('magnetic_track_light_kit', '预埋式磁吸轨道灯套装', 'Recessed Magnetic Track Light Kit', 'FM-LT-MT120 · v1', 'lighting_mep', '无主灯智能照明',
    [1200, 65, 45], 86, ['预埋极窄轨道', '格栅泛光+射灯模组', 'DC48V 低压磁吸', '外置按需 Draco'],
    'Blender 原生 PBR：阳极氧化黑预埋轨道、线型泛光条与双头格栅防眩模组（含 Emissive 发光）',
    angle(24, -28, 1.08), angle(32, -38, 0.54)),
  extHw('linear_cove_light_module', '内凹跌级吊顶洗墙灯槽', 'Recessed Ceiling Linear Cove Light Module', 'FM-LT-CV120 · v1', 'lighting_mep', '线性氛围灯槽',
    [1200, 140, 180], 91, ['石膏跌级内凹', '阳极铝散热型材', '3000K 洗墙柔光', '外置按需 Draco'],
    'Blender 原生 PBR：哑光石膏跌级基体、阳极氧化铝槽与乳白柔光扩散罩 Emissive 洗墙光效',
    angle(26, -24, 1.1), angle(30, -34, 0.56)),
  extHw('bathroom_heater_ceiling', '极简超薄蜂窝吊顶风暖浴霸', 'Ultra-Slim Honeycomb Ceiling Bathroom Heater', 'FM-BH-6030 · v1', 'climate_bath', '卫浴吊顶暖通',
    [600, 80, 300], 60, ['4000K 蜂窝柔光大板', '线性风暖摆叶', '黑晶微光数显', '外置按需 Draco'],
    'Blender 原生 PBR：哑白集成大板机身、蜂窝匀光面、黑晶玻璃温度数显与 OptiX AO',
    angle(22, -44, 1.1), angle(16, -56, 0.58)),
  extHw('aqara_fp2_sensor', 'Aqara FP2 60GHz 毫米波人体存在传感器', 'Aqara Presence Sensor FP2 (60GHz mmWave)', 'PS-S02D · v1', 'sensor_hub', '毫米波传感',
    [65, 65, 42], 64, ['60GHz 毫米波雷达', '多区域精确定位', '磁吸球头万向底座', '外置按需 Draco'],
    'Blender 原生 PBR：雪白圆角阻燃 PC 机身、哑光前盖微灯孔与磁吸万向球头底座',
    angle(30, 12, 1.12), angle(40, 8, 0.6), 'Aqara'),
  extHw('vrf_thermostat_s3', '86 盒三合一暖通智控彩屏面板', 'VRF / Floor-Heat / Fresh-Air 3-in-1 Thermostat S3', 'FM-AC-S3 · v1', 'climate_bath', '暖通温控面板',
    [86, 86, 13], 62, ['空调/地暖/新风三合一', '深空灰 CNC 窄框', '2.5D 玻璃彩屏 UI', '外置按需 Draco'],
    'Blender 原生 PBR：深空灰 CNC 铝合金窄框、2.5D 光学玻璃自发光 24°C 暖通交互界面与状态灯',
    angle(-20, 10, 1.08), angle(-32, 7, 0.56)),
  extHw('smart_rail_socket', '1 米极简枪灰阳极铝电力轨道插座', '1m Gunmetal Anodized Aluminum Power Rail Socket', 'FM-PW-R100 · v1', 'power_audio', '电力轨道插座',
    [1000, 86, 22], 77, ['拉丝枪灰阳极铝', '3 只旋转五孔/USB-C 适配器', '冰蓝微光安全环', '外置按需 Draco'],
    'Blender 原生 PBR：拉丝枪灰铝轨道、深色绝缘槽腔、3 只缎面银旋转适配器与冰蓝 LED 环',
    angle(20, 10, 1.08), angle(28, 8, 0.5)),
  extHw('ceiling_bgm_speaker', '无边框磁吸全屋背景音乐吸顶喇叭', 'Frameless Magnetic Ceiling BGM Speaker', 'FM-AU-C200 · v1', 'power_audio', '全屋背景音乐',
    [200, 80, 200], 89, ['超微孔金属磁吸网罩', '窄倒角白环', '隐藏式卡扣背筒', '外置按需 Draco'],
    'Blender 原生 PBR：超微孔金属磁吸面网、镀铬精饰圈、哑白极窄倒角环与隐藏声学背筒',
    angle(24, -46, 1.12), angle(18, -60, 0.6)),
] as const;

export function findBlenderHardwareById(id?: string | null): BlenderHardwareAsset {
  return (id && BLENDER_HARDWARE_GLBS.find((entry) => entry.id === id)) || BLENDER_HARDWARE_GLBS[0];
}
