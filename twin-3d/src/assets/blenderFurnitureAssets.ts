import * as THREE from 'three';
import { createFallbackHelpers, defineAsset } from './parametricPlaceholder';
import type { AssetBuildContext, AssetDefinition } from '../core/types';

/**
 * 160㎡ 大平层高定精模家具资产定义（Issue #685 · Windows 4080 Blender 5.2.3 产线 5 件套）：
 * - 生产运行态通过 `GLB_ASSET_OVERRIDES` 挂载本地 Draco + Cycles OptiX AO 烘焙 `.glb`（`materialMode: 'preserve'`）；
 * - 此处提供精确物理尺寸、锚点规范、中英检索别名及轻量程序化占位回退几何（确保无网络/离线降级依然具备有限物理包围盒与 PBR 表面）。
 */

function buildScreenPartitionFallback(ctx: AssetBuildContext): THREE.Group {
  const g = new THREE.Group();
  const hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  const { width: w, depth: d, height: h } = ctx.size;
  const baseH = Math.min(180, h * 0.08);
  const frameT = Math.min(36, w * 0.04);
  hlp.box(w, baseH, d, 0, baseH * 0.5, 0, 'stoneCounter', { radiusMm: 4 });
  hlp.box(frameT, h - baseH, d * 0.72, -w * 0.5 + frameT * 0.5, baseH + (h - baseH) * 0.5, 0, 'metal');
  hlp.box(frameT, h - baseH, d * 0.72, w * 0.5 - frameT * 0.5, baseH + (h - baseH) * 0.5, 0, 'metal');
  hlp.box(w, frameT, d * 0.72, 0, h - frameT * 0.5, 0, 'metal');
  hlp.box(w - frameT * 2, h - baseH - frameT, Math.max(18, d * 0.28), 0, baseH + (h - baseH - frameT) * 0.5, 0, 'glass');
  return g;
}

function buildBayWindowSeatFallback(ctx: AssetBuildContext): THREE.Group {
  const g = new THREE.Group();
  const hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  const { width: w, depth: d, height: h } = ctx.size;
  const zMid = d * 0.5;
  const plinthH = Math.min(100, h * 0.18);
  const slabH = Math.max(120, h * 0.56);
  const padH = Math.max(60, h - plinthH - slabH);
  hlp.box(w - 60, plinthH, d - 60, 0, plinthH * 0.5, zMid, 'plinth');
  hlp.box(w, slabH, d, 0, plinthH + slabH * 0.5, zMid, 'stoneCounter', { radiusMm: 6 });
  hlp.box(w - 50, padH, d - 50, 0, plinthH + slabH + padH * 0.5, zMid, 'sofaFabric', { radiusMm: 22 });
  for (const ox of [-w * 0.28, 0, w * 0.28]) {
    hlp.box(380, 120, 320, ox, plinthH + slabH + padH + 55, d * 0.34, 'sofaPillow', { radiusMm: 36 });
  }
  return g;
}

function buildSharedLongDeskFallback(ctx: AssetBuildContext): THREE.Group {
  const g = new THREE.Group();
  const hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  const { width: w, depth: d, height: h } = ctx.size;
  const topH = Math.min(48, h * 0.07);
  const legW = Math.min(70, w * 0.035);
  hlp.box(w, topH, d, 0, h - topH * 0.5, 0, 'woodWalnut', { radiusMm: 6 });
  for (const sx of [-1, 1] as const) {
    hlp.box(legW, h - topH, d * 0.78, sx * (w * 0.5 - Math.min(220, w * 0.12)), (h - topH) * 0.5, 0, 'metal');
  }
  return g;
}

function buildGlassDisplayCabinetFallback(ctx: AssetBuildContext): THREE.Group {
  const g = new THREE.Group();
  const hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  const { width: w, depth: d, height: h } = ctx.size;
  const zMid = d * 0.5;
  const frameT = 26;
  hlp.box(w, h, 24, 0, h * 0.5, 12, 'woodWalnut');
  for (const sx of [-1, 1] as const) {
    hlp.box(frameT, h, d, sx * (w * 0.5 - frameT * 0.5), h * 0.5, zMid, 'metal');
  }
  for (const frac of [0.03, 0.26, 0.5, 0.74, 0.985]) {
    hlp.box(w - frameT * 2, 22, d - 24, 0, h * frac, zMid, 'woodWalnut');
  }
  hlp.box(w - frameT * 2, h - 48, 12, 0, h * 0.5, d - 12, 'glass');
  return g;
}

function buildBalconyPlanterStripFallback(ctx: AssetBuildContext): THREE.Group {
  const g = new THREE.Group();
  const hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  const { width: w, depth: d, height: h } = ctx.size;
  const zMid = d * 0.5;
  const troughH = Math.max(240, h * 0.62);
  hlp.box(w, troughH, d, 0, troughH * 0.5, zMid, 'stoneCounter', { radiusMm: 10 });
  hlp.box(w - 60, 40, d - 60, 0, troughH - 12, zMid, 'furnitureAccent');
  for (const frac of [-0.36, -0.18, 0, 0.18, 0.36]) {
    hlp.box(Math.min(340, w * 0.16), Math.max(180, h - troughH + 80), Math.min(280, d * 0.68), w * frac, troughH + (h - troughH) * 0.45, zMid, 'plant', { radiusMm: 45 });
  }
  return g;
}

export const BLENDER_FURNITURE_ASSETS: AssetDefinition[] = [
  defineAsset(
    'screen_partition',
    '玄关长虹玻璃艺术屏风',
    'Fluted Glass Art Screen Partition',
    'entry',
    [
      [1200, 140, 2400],
      [800, 80, 1900],
      [2400, 280, 2800],
    ],
    [
      '长虹玻璃屏风',
      '玄关艺术屏风',
      '玄关屏风',
      '玻璃隔断',
      '长虹玻璃隔断',
      '艺术隔断',
      '透光屏风',
      'screen partition',
      'fluted glass screen',
      'entry screen',
      'art screen',
      'room divider',
    ],
    '哑光黑钛极窄边框 + 竖向长虹压花半透磨砂玻璃 + 暖灰石材基座与暗槽（Blender Cycles AO 烘焙精模）。',
    buildScreenPartitionFallback,
    { pivotZ: 'center', clearance: { front: 600, back: 600 } }
  ),

  defineAsset(
    'bay_window_seat',
    '深飘窗大理石软垫台',
    'Deep Bay Window Marble Seat & Cushions',
    'bedroom',
    [
      [2200, 900, 560],
      [1200, 520, 420],
      [3600, 1250, 720],
    ],
    [
      '深飘窗',
      '飘窗台',
      '飘窗软垫',
      '飘窗卡座',
      '嵌入式飘窗',
      '大理石飘窗',
      '飘窗垫',
      'bay window seat',
      'window bench',
      'window seat',
      'window nook',
    ],
    '爵士白微纹大理石飘窗台面 + 暖灰亚麻高回弹坐垫 + 焦糖/米白抱枕组 + 内退收口踢脚（Blender Cycles AO 烘焙精模）。',
    buildBayWindowSeatFallback,
    { pivotZ: 'back', clearance: { front: 600 } }
  ),

  defineAsset(
    'shared_long_desk',
    '沙发背共享学习长桌',
    '2.6m Shared Study Long Desk',
    'living',
    [
      [2600, 720, 750],
      [1800, 580, 680],
      [3800, 1000, 820],
    ],
    [
      '共享学习长桌',
      '沙发背长桌',
      '沙发背学习桌',
      '多人书桌',
      '双人长书桌',
      '共享书桌',
      '大横厅学习长桌',
      'shared long desk',
      'sofa back desk',
      'long study desk',
      'shared desk',
    ],
    '大横厅沙发背 2.6m 黑胡桃木斜切倒角实木桌面 + 中央隐形翻转走线盒 + 黑钢折板双支撑腿（Blender Cycles AO 烘焙精模）。',
    buildSharedLongDeskFallback,
    { pivotZ: 'center', clearance: { front: 750, back: 750 } }
  ),

  defineAsset(
    'glass_display_cabinet',
    '铝框黑玻发光展示高柜',
    'Illuminated Black-Glass Display Cabinet',
    'living',
    [
      [1200, 420, 2350],
      [750, 320, 1800],
      [2400, 620, 2750],
    ],
    [
      '手办展示柜',
      '发光玻璃展示柜',
      '发光玻璃酒柜',
      '黑玻展示高柜',
      '玻璃展示柜',
      '展示高柜',
      '高定酒柜',
      '玻璃酒柜',
      'display cabinet',
      'glass display cabinet',
      'showcase cabinet',
      'wine display cabinet',
      'figurine cabinet',
    ],
    '拉丝深灰铝窄框 + 双开茶黑玻璃门 + 胡桃木背板 + 4 层 3000K 隐藏线性灯带与艺术摆件（Blender Cycles AO 烘焙精模）。',
    buildGlassDisplayCabinetFallback,
    { pivotZ: 'back', clearance: { front: 800 } }
  ),

  defineAsset(
    'balcony_planter_strip',
    '阳台连续石材绿植花池',
    'Linear Stone Balcony Planter Strip',
    'balcony',
    [
      [3200, 450, 520],
      [1200, 320, 360],
      [6000, 750, 850],
    ],
    [
      '阳台花池',
      '阳台绿植花池',
      '阳台整排绿植花池',
      '阳台花槽',
      '石材花池',
      '连续花池',
      '绿植花槽',
      '南向阳台花池',
      'balcony planter strip',
      'balcony planter',
      'linear planter',
      'planter trough',
    ],
    '3.2m 南向阳台微水泥暖灰石材连续花槽 + 鹅卵石营养土 + 龟背竹/琴叶榕/垂吊绿萝（Blender Cycles AO 烘焙精模）。',
    buildBalconyPlanterStripFallback,
    { pivotZ: 'back', clearance: { front: 500 } }
  ),
];
