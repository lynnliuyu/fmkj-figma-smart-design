import * as THREE from 'three';
import { createFallbackHelpers, defineAsset } from './parametricPlaceholder';
import type { AssetBuildContext, AssetDefinition } from '../core/types';

function buildWaterBarIslandFallback(ctx: AssetBuildContext): THREE.Group {
  const g = new THREE.Group(), hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  const { width: w, depth: d, height: h } = ctx.size;
  const bodyH = Math.min(750, h * 0.72), topT = 40;
  hlp.box(w - 50, bodyH - topT, d - 50, 0, (bodyH - topT) * 0.5, 0, 'furnitureAccent', { radiusMm: 6 });
  hlp.box(w, topT, d, 0, bodyH - topT * 0.5, 0, 'stoneCounter', { radiusMm: 4 });
  hlp.box(460, 20, 360, w * 0.18, bodyH + 8, 0, 'metal');
  hlp.box(36, Math.max(120, h - bodyH), 36, w * 0.18, bodyH + Math.max(60, (h - bodyH) * 0.5), -d * 0.24, 'metal');
  return g;
}

function buildLaundrySinkCabinetFallback(ctx: AssetBuildContext): THREE.Group {
  const g = new THREE.Group(), hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  const { width: w, depth: d, height: h } = ctx.size, zMid = d * 0.5;
  const bodyH = Math.min(880, h * 0.76), basinH = 140;
  hlp.box(w - 20, bodyH - basinH, d - 30, 0, (bodyH - basinH) * 0.5, zMid, 'cabinet', { radiusMm: 6 });
  hlp.box(w, basinH, d, 0, bodyH - basinH * 0.5, zMid, 'stoneCounter', { radiusMm: 8 });
  hlp.box(34, Math.max(120, h - bodyH), 34, 0, bodyH + Math.max(60, (h - bodyH) * 0.5), 90, 'metal');
  return g;
}

function buildOvenTallCabinetFallback(ctx: AssetBuildContext): THREE.Group {
  const g = new THREE.Group(), hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  const { width: w, depth: d, height: h } = ctx.size, zMid = d * 0.5;
  hlp.box(w, h, d - 24, 0, h * 0.5, zMid - 12, 'furnitureAccent', { radiusMm: 6 });
  for (const frac of [0.35, 0.58]) {
    hlp.box(w - 60, h * 0.18, 22, 0, h * frac, d - 11, 'glass');
    hlp.box(w - 90, 18, 26, 0, h * (frac + 0.07), d - 6, 'metal');
  }
  return g;
}

function buildCeilingFixtureFallback(ctx: AssetBuildContext, isHeater = false): THREE.Group {
  const g = new THREE.Group(), hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  const { width: w, depth: d, height: h } = ctx.size;
  hlp.box(w, h * 0.72, d, 0, -h * 0.36, 0, isHeater ? 'stoneCounter' : 'metal', { radiusMm: 6 });
  hlp.box(w * 0.82, h * 0.22, d * 0.56, 0, -h * 0.85, 0, 'glass');
  return g;
}

function buildArchDoorWindowFallback(ctx: AssetBuildContext, isWindow: boolean): THREE.Group {
  const g = new THREE.Group(), hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  const { width: w, depth: d, height: h } = ctx.size, f = 44;
  for (const sx of [-1, 1] as const) hlp.box(f, h, d, sx * (w * 0.5 - f * 0.5), h * 0.5, 0, 'metal');
  hlp.box(w, f, d, 0, h - f * 0.5, 0, 'metal');
  if (isWindow) {
    hlp.box(w, f, d, 0, f * 0.5, 0, 'metal');
    hlp.box(w - f * 2, h - f * 2, Math.max(16, d * 0.25), 0, h * 0.5, 0, 'glass');
  } else {
    hlp.box(w - f * 2, h - f, Math.max(42, d * 0.65), 0, (h - f) * 0.5, 0, 'woodWalnut');
  }
  return g;
}

function buildWallPanelFallback(ctx: AssetBuildContext, role: 'woodWalnut' | 'stoneCounter' | 'metal', centerY = false): THREE.Group {
  const g = new THREE.Group(), hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  const { width: w, depth: d, height: h } = ctx.size;
  hlp.box(w, h, d, 0, centerY ? 0 : h * 0.5, d * 0.5, role, { radiusMm: 3 });
  return g;
}

function buildCurtainPelmetFallback(ctx: AssetBuildContext): THREE.Group {
  const g = new THREE.Group(), hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  const { width: w, depth: d, height: h } = ctx.size;
  hlp.box(w, h, 28, 0, -h * 0.5, d - 14, 'wall');
  hlp.box(w, 26, d, 0, -13, d * 0.5, 'wall');
  for (const oz of [d * 0.35, d * 0.68]) hlp.box(w - 40, 18, 18, 0, -28, oz, 'metal');
  return g;
}

/**
 * Issue #700: 10 款全屋模型总库外置高精 Blender GLB 资产（125 → 135 款），
 * 均指向 Next.js 公共外置按需加载目录 `/models/blender-pack/<id>.glb`，严守 `public/twin-3d <= 8.0 MiB`。
 */
export const BLENDER_PACK_CATALOG_ASSETS: AssetDefinition[] = [
  defineAsset('water_bar_island', '爵士白岩板水吧岛台', 'Jazz-White Sintered Stone Water Bar Island', 'dining',
    [[1600, 900, 1109], [1100, 650, 950], [2600, 1200, 1250]],
    ['水吧岛台', '水吧台', '茶水岛台', '爵士白岩板岛台', '西厨水吧', '净饮水吧台', 'water bar island', 'water bar', 'beverage island', 'tea bar island'],
    '爵士白岩板台面 + 深灰烤漆岛柜 + 枪灰不锈钢小水槽 + 极简抽拉直饮水龙头与台面净饮机（外置按需 Draco GLB）。',
    buildWaterBarIslandFallback, { pivotZ: 'center', clearance: { front: 800, back: 800, left: 600, right: 600 } }),

  defineAsset('laundry_sink_cabinet', '家政间一体陶瓷洗衣盆台柜', 'Integrated Ceramic Laundry Sink Cabinet', 'balcony',
    [[1000, 600, 1198], [700, 480, 1050], [1600, 720, 1300]],
    ['洗衣盆柜', '家政洗衣盆', '陶瓷洗衣盆', '洗衣台柜', '阳台洗衣柜', '搓衣盆柜', '家政台盆', 'laundry sink cabinet', 'laundry basin', 'utility sink cabinet'],
    '一体釉面陶瓷搓衣盆 + 暖灰烤漆双门台下柜 + 哑光黑抽拉龙头与内退踢脚（外置按需 Draco GLB）。',
    buildLaundrySinkCabinetFallback, { pivotZ: 'back', clearance: { front: 750 } }),

  defineAsset('oven_tall_cabinet', '深灰高光嵌入式双联蒸烤箱高柜', 'Built-In Double Steam-Oven Tall Cabinet', 'kitchen',
    [[650, 600, 2300], [580, 560, 2000], [900, 680, 2600]],
    ['蒸烤箱高柜', '烤箱高柜', '嵌入式蒸烤箱', '厨电高柜', '电器高柜', '双联蒸烤箱', '高光肤感高柜', 'oven tall cabinet', 'steam oven cabinet', 'appliance tall cabinet'],
    '深灰高光肤感高柜 + 嵌入式黑晶玻璃双联蒸箱/烤箱 + 微光白光数显与拉丝不锈钢把手（外置按需 Draco GLB）。',
    buildOvenTallCabinetFallback, { pivotZ: 'back', clearance: { front: 850 } }),

  defineAsset('smart_drying_rack', '全隐藏嵌入式极简电动智能晾衣机', 'Recessed Minimalist Smart Drying Rack', 'balcony',
    [[1300, 320, 120], [1000, 260, 90], [2200, 460, 180]],
    ['电动晾衣机', '智能晾衣机', '隐藏晾衣架', '嵌入式晾衣机', '电动晾衣架', '阳台晾衣机', 'smart drying rack', 'electric drying rack', 'ceiling drying rack'],
    '全隐藏嵌入式铝镁合金收拢机身 + 中央长条 LED 照明 + 折叠伸缩晾杆（外置按需 Draco GLB）。',
    (ctx) => buildCeilingFixtureFallback(ctx, false), { mountType: 'ceiling', pivotY: 'top', pivotZ: 'center' }),

  defineAsset('interior_flush_door', '高定通顶隐形室内门', 'Floor-to-Ceiling Flush Interior Door', 'architectural',
    [[900, 80, 2350], [750, 60, 2050], [1100, 140, 2750]],
    ['通顶室内门', '隐形室内门', '极窄木门', '无框隐形门', '平齐木门', 'interior flush door', 'flush door', 'frameless door'],
    '极窄哑黑铝框 + 通顶浅胡桃竖纹木门扇 + 极简静音磁吸执手（外置按需 Draco GLB）。',
    (ctx) => buildArchDoorWindowFallback(ctx, false), { mountType: 'opening', pivotZ: 'center' }),

  defineAsset('panoramic_sliding_window', '极窄三联动落地推拉窗', 'Ultra-Slim Panoramic Triple Sliding Window', 'architectural',
    [[2800, 140, 2400], [1800, 100, 2000], [5400, 220, 2800]],
    ['三联动推拉窗', '全景落地推拉门', '极窄推拉窗', '落地移门', '系统门窗', 'panoramic sliding window', 'sliding glass door', 'panoramic window'],
    '极窄黑钛系统断桥铝框 + 三联动高透 Low-E 钢化中空玻璃与静音地轨（外置按需 Draco GLB）。',
    (ctx) => buildArchDoorWindowFallback(ctx, true), { mountType: 'opening', pivotZ: 'center' }),

  defineAsset('walnut_slat_wall_panel', '高定胡桃木格栅护墙板模块', 'Walnut Fluted Slat Wall Panel Module', 'architectural',
    [[1200, 45, 2600], [600, 30, 2100], [3200, 80, 2900]],
    ['胡桃木格栅', '木格栅护墙板', '护墙板', '格栅背景墙', '实木格栅板', 'walnut slat wall panel', 'slat wall panel', 'wood slat panel'],
    '黑胡桃木竖向密拼格栅 + 哑光黑吸音毛毡底衬 + 顶部暗藏 3000K 洗墙灯槽（外置按需 Draco GLB）。',
    (ctx) => buildWallPanelFallback(ctx, 'woodWalnut'), { mountType: 'wall', pivotZ: 'back', defaultElevationMm: 0 }),

  defineAsset('stone_tv_feature_wall', '悬空岩板电视背景墙模块', 'Floating Sintered-Stone TV Feature Wall', 'architectural',
    [[2800, 160, 2600], [1800, 100, 2200], [4800, 240, 2900]],
    ['岩板电视背景墙', '悬空背景墙', '微水泥背景墙', '岩板背景墙', '电视背景墙', 'stone tv feature wall', 'tv feature wall', 'stone feature wall'],
    '浅暖灰微水泥大板竖向拼缝 + 四向金属嵌条 + 四边 2700K 悬空氛围背光（外置按需 Draco GLB）。',
    (ctx) => buildWallPanelFallback(ctx, 'stoneCounter'), { mountType: 'wall', pivotZ: 'back', defaultElevationMm: 0 }),

  defineAsset('minimal_baseboard_footlight', '极简暗装黑钛踢脚线感应地脚灯', 'Minimalist Recessed Baseboard & Sensor Footlight', 'architectural',
    [[1200, 25, 80], [600, 18, 50], [3600, 40, 120]],
    ['暗装踢脚线', '感应地脚灯', '黑钛踢脚线', '踢脚线地脚灯', '夜灯踢脚线', 'minimal baseboard footlight', 'baseboard footlight', 'recessed baseboard'],
    '拉丝黑钛铝合金嵌墙踢脚线 + 中段防眩斜照 2700K 人体感应夜灯（外置按需 Draco GLB）。',
    (ctx) => buildWallPanelFallback(ctx, 'metal'), { mountType: 'wall', pivotZ: 'back', defaultElevationMm: 0 }),

  defineAsset('recessed_curtain_pelmet', '建筑级预埋双轨电动窗帘盒', 'Architectural Recessed Double-Track Curtain Pelmet', 'architectural',
    [[2400, 220, 160], [1200, 160, 120], [5600, 300, 220]],
    ['电动窗帘盒', '预埋窗帘盒', '双轨窗帘盒', '暗藏窗帘盒', '洗帘灯带窗帘盒', 'recessed curtain pelmet', 'curtain pelmet', 'curtain box'],
    '石膏暗藏内腔 + 双排哑光白静音滑轨 + 隐藏式 3000K 洗帘灯带槽（外置按需 Draco GLB）。',
    buildCurtainPelmetFallback, { mountType: 'ceiling', pivotY: 'top', pivotZ: 'back' }),
];

/**
 * 硬件精模展台已收录、同时需被真实项目 MEP / AI 3D 识图场景直接实例化的设备定义（通过 registry.ts `getAssetDefinition` 可查询，
 * 不重复计入「全屋模型总库 (135)」，确保硬件 14 款与总库 135 款精准对应）。
 */
export const BLENDER_PACK_SCENE_HARDWARE_ASSETS: AssetDefinition[] = [
  defineAsset('bathroom_heater_ceiling', '极简超薄蜂窝吊顶风暖浴霸', 'Ultra-Slim Honeycomb Ceiling Bathroom Heater', 'bathroom',
    [[600, 300, 80], [450, 260, 60], [800, 400, 120]],
    ['风暖浴霸', '吊顶浴霸', '蜂窝浴霸', '智能浴霸', '卫生间浴霸', '浴室取暖器', 'bathroom heater ceiling', 'bathroom heater', 'ceiling heater'],
    '4000K 蜂窝大板柔光面 + 线性风暖摆叶 + 黑晶玻璃微光温度数显（外置按需 Draco GLB）。',
    (ctx) => buildCeilingFixtureFallback(ctx, true), { mountType: 'ceiling', pivotY: 'top', pivotZ: 'center' }),

  defineAsset('smart_rail_socket', '1 米极简枪灰阳极铝电力轨道插座', '1m Gunmetal Anodized Aluminum Power Rail Socket', 'mep',
    [[1000, 22, 86], [500, 18, 76], [1600, 32, 100]],
    ['轨道插座', '电力轨道', '厨房轨道插座', '智能轨道插座', 'smart rail socket', 'rail socket', 'power track'],
    '拉丝枪灰阳极铝轨道 + 3 只旋转五孔/USB-C 适配器与冰蓝安全环（外置按需 Draco GLB）。',
    (ctx) => buildWallPanelFallback(ctx, 'metal', true), { mountType: 'wall', pivotY: 'center', pivotZ: 'back', defaultElevationMm: 1150, ignoreFloorCollision: true }),

  defineAsset('ceiling_bgm_speaker', '无边框磁吸全屋背景音乐吸顶喇叭', 'Frameless Magnetic Ceiling BGM Speaker', 'mep',
    [[200, 200, 80], [150, 150, 60], [260, 260, 110]],
    ['吸顶喇叭', '背景音乐喇叭', '吸顶音响', '全屋BGM', 'ceiling bgm speaker', 'ceiling speaker', 'bgm speaker'],
    '超微孔金属磁吸面网 + 窄倒角白环 + 隐藏式声学背筒（外置按需 Draco GLB）。',
    (ctx) => buildCeilingFixtureFallback(ctx, false), { mountType: 'ceiling', pivotY: 'top', pivotZ: 'center', ignoreFloorCollision: true }),
];
