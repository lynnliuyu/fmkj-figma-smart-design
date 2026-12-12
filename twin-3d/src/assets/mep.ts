import * as THREE from 'three';
import { clamp, mm } from '../core/geometryUtils';
import type { AssetBuildContext, AssetDefinition } from '../core/types';
import { buildEntryDoorWithSmartLockAssembly } from '../core/wallBuilder';
import { buildApplianceFallback, createFallbackHelpers, defineAsset, type SizeTuple } from './parametricPlaceholder';

function buildWallSwitch(ctx: AssetBuildContext, gangs: 1 | 2 | 3 | 4): THREE.Group {
  const g = new THREE.Group();
  const { width: w, depth: d, height: h } = ctx.size;
  const hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  const baseD = d * 0.56;
  hlp.box(w, h, baseD, 0, 0, baseD * 0.5, 'mep', { subtleEdges: true });
  const padD = Math.max(2.5, (d - baseD) * 0.65);
  const gap = Math.max(3, w * 0.035);
  const innerW = w * 0.78;
  const rw = (innerW - gap * (gangs - 1)) / gangs;
  for (let i = 0; i < gangs; i++) {
    const rx = -innerW * 0.5 + rw * 0.5 + i * (rw + gap);
    const paddle = hlp.box(rw, h * 0.74, padD, rx, 0, baseD + padD * 0.5, 'mep', { subtleEdges: true });
    paddle.rotation.x = -0.05;
    hlp.box(Math.min(rw * 0.38, 16), 2.2, 1.2, rx, -h * 0.21, baseD + padD + 0.6, 'metal', { edges: false });
  }
  return g;
}

function buildWallSocket(
  ctx: AssetBuildContext,
  kind: 'five_pin' | 'bedside' | 'counter' | 'splash' | 'ac_16a' | 'usb' | 'double_panel'
): THREE.Group {
  const g = new THREE.Group();
  const { width: w, depth: d, height: h } = ctx.size;
  const hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  const baseD = kind === 'splash' ? d * 0.34 : d * 0.66;
  hlp.box(w, h, baseD, 0, 0, baseD * 0.5, 'mep', { subtleEdges: true });
  if (kind === 'splash') {
    hlp.box(w * 0.96, h * 0.92, d - baseD, 0, 0, baseD + (d - baseD) * 0.5, 'glass', { subtleEdges: true });
    hlp.box(w * 0.68, h * 0.64, 4, 0, 0, baseD + 2, 'metal', { edges: false });
  } else if (kind === 'bedside' || kind === 'double_panel') {
    hlp.box(w * 0.42, h * 0.68, d - baseD, -w * 0.23, 0, baseD + (d - baseD) * 0.5, 'mep', { subtleEdges: true });
    hlp.box(w * 0.42, h * 0.68, d - baseD, w * 0.23, 0, baseD + (d - baseD) * 0.5, 'metal', { subtleEdges: true });
  } else {
    hlp.box(w * 0.68, h * 0.64, Math.max(2, d - baseD), 0, 0, baseD + (d - baseD) * 0.5, 'metal', { subtleEdges: true });
    if (kind === 'counter' || kind === 'usb') {
      hlp.box(w * 0.2, h * 0.24, 3, w * 0.24, h * 0.22, d - 1.5, 'deviceAccent', { edges: false });
    }
  }
  return g;
}

function buildSmartScreen(ctx: AssetBuildContext, variant: '10in' | '4in'): THREE.Group {
  const g = new THREE.Group();
  const { width: w, depth: d, height: h } = ctx.size;
  const hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  const bezel = variant === '10in' ? 14 : 9;
  hlp.box(w, h, Math.max(8, d * 0.72), 0, 0, d * 0.36, 'metal', { radiusMm: 4, subtleEdges: true });
  hlp.box(w - bezel, h - bezel, Math.max(4, d * 0.28), 0, 0, d * 0.86, 'device', { edges: false });
  hlp.box(w - bezel * 1.8, h - bezel * 1.8, 2, 0, 0, d + 0.5, 'glass', { edges: false });
  return g;
}

function buildEnclosure(ctx: AssetBuildContext, isPowerBox: boolean): THREE.Group {
  const g = new THREE.Group();
  const { width: w, depth: d, height: h } = ctx.size;
  const hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  hlp.box(w, h, d * 0.72, 0, h * 0.5, d * 0.36, 'mep', { subtleEdges: true });
  hlp.box(w - 18, h - 18, d * 0.28, 0, h * 0.5, d * 0.86, isPowerBox ? 'metal' : 'cabinet', { subtleEdges: true });
  hlp.box(isPowerBox ? 16 : 36, isPowerBox ? 48 : 12, 6, isPowerBox ? w * 0.36 : 0, h * 0.5, d + 2, 'deviceAccent', { edges: false });
  return g;
}

function buildLightFixture(
  ctx: AssetBuildContext,
  kind: 'ceiling' | 'panel' | 'downlight' | 'spotlight' | 'track' | 'wall' | 'strip'
): THREE.Group {
  const g = new THREE.Group();
  const { width: w, depth: d, height: h } = ctx.size;
  const hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  switch (kind) {
    case 'ceiling': {
      const r = Math.min(w, d) * 0.5;
      hlp.cyl(r, r, h * 0.36, 0, -h * 0.18, 0, 'lightingMetal', { segs: 14 });
      hlp.cyl(r * 0.9, r * 0.9, h * 0.64, 0, -h * 0.68, 0, 'lightingDiffuser', { segs: 14, edges: false });
      return g;
    }
    case 'panel':
      hlp.box(w, h * 0.65, d, 0, -h * 0.325, 0, 'metal', { subtleEdges: true });
      hlp.box(w * 0.9, h * 0.35, d * 0.9, 0, -h * 0.82, 0, 'mep', { edges: false });
      return g;
    case 'downlight':
    case 'spotlight': {
      const r = w * 0.47;
      hlp.cyl(r, r * 0.95, h * 0.24, 0, -h * 0.12, 0, 'metal', { segs: 12 });
      hlp.cyl(r * 0.74, r * 0.62, h * 0.72, 0, -h * 0.58, 0, 'mep', { segs: 12, edges: kind === 'spotlight' });
      return g;
    }
    case 'track':
      hlp.box(w, h * 0.28, d * 0.62, 0, -h * 0.14, 0, 'metal', { subtleEdges: true });
      for (const sx of [-w * 0.26, w * 0.26]) {
        hlp.cyl(d * 0.36, d * 0.34, h * 0.68, sx, -h * 0.62, 0, 'device', { segs: 10 });
      }
      return g;
    case 'wall':
      hlp.box(w, h, d * 0.45, 0, 0, d * 0.225, 'metal', { subtleEdges: true });
      hlp.box(w * 0.76, h * 0.86, d * 0.55, 0, 0, d * 0.725, 'lightingDiffuser', { edges: false });
      return g;
    case 'strip': {
      const channel = hlp.box(w, h * 0.5, d, 0, -h * 0.25, 0, 'metal', { edges: false });
      channel.userData.isEmbeddedLightHousing = true;
      const diffuser = hlp.box(w, h * 0.5, d * 0.72, 0, -h * 0.75, 0, 'lightingDiffuser', { edges: false });
      diffuser.userData.isLightStripDiffuser = true;
      diffuser.userData.isDynamicPart = true;
      return g;
    }
  }
}

function buildSmartHardware(
  ctx: AssetBuildContext,
  kind: 'gateway' | 'speaker' | 'router' | 'ceiling_ap' | 'ap_panel' | 'network_panel' | 'thermostat'
): THREE.Group {
  const g = new THREE.Group();
  const { width: w, depth: d, height: h } = ctx.size;
  const hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  switch (kind) {
    case 'gateway':
      hlp.box(w, h, d, 0, 0, d * 0.5, 'device', { radiusMm: 6, subtleEdges: true });
      hlp.box(w * 0.36, 3, 4, 0, h * 0.05, d + 1, 'deviceAccent', { edges: false });
      return g;
    case 'speaker':
      hlp.cyl(w * 0.46, w * 0.49, h, 0, h * 0.5, 0, 'device', { segs: 14 });
      hlp.cyl(w * 0.4, w * 0.4, 4, 0, h + 1, 0, 'deviceAccent', { segs: 14, edges: false });
      return g;
    case 'router':
      hlp.box(w, h * 0.36, d, 0, -h * 0.32, d * 0.5, 'device', { radiusMm: 4, subtleEdges: true });
      for (const sx of [-w * 0.34, 0, w * 0.34]) {
        hlp.cyl(4.5, 5.5, h * 0.72, sx, h * 0.14, d * 0.22, 'metal', { segs: 8, edges: false });
      }
      return g;
    case 'ceiling_ap': {
      const r = Math.min(w, d) * 0.5;
      hlp.cyl(r * 0.92, r, h, 0, -h * 0.5, 0, 'mep', { segs: 14 });
      hlp.cyl(r * 0.24, r * 0.24, 3, 0, -h - 1, 0, 'deviceAccent', { segs: 10, edges: false });
      return g;
    }
    case 'ap_panel':
    case 'network_panel':
    case 'thermostat':
      hlp.box(w, h, d * 0.7, 0, 0, d * 0.35, 'mep', { subtleEdges: true });
      hlp.box(w * 0.74, h * 0.58, d * 0.3, 0, kind === 'thermostat' ? h * 0.08 : 0, d * 0.85, kind === 'thermostat' ? 'device' : 'metal', { edges: false });
      return g;
  }
}

function buildSensorOrNode(
  ctx: AssetBuildContext,
  kind: 'curtain_motor' | 'doorbell' | 'ceiling_disc' | 'floor_puck' | 'wall_tile' | 'contact'
): THREE.Group {
  const g = new THREE.Group();
  const { width: w, depth: d, height: h } = ctx.size;
  const hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  switch (kind) {
    case 'curtain_motor':
      // 现代精装嵌入式极简双轨短段 + 侧置静音立式电驱马达机身（告别原始圆柱杆）
      hlp.box(w * 1.15, 18, Math.max(82, d * 1.15), 0, -9, 0, 'windowFrame', { subtleEdges: true, radiusMm: 3 });
      hlp.box(w * 1.12, 16, 20, 0, -24, 24, 'applianceGunmetal', { edges: false });
      hlp.box(w * 1.12, 16, 18, 0, -24, -24, 'applianceGunmetal', { edges: false });
      hlp.box(46, 32, 48, w * 0.34, -34, 18, 'windowFrame', { edges: false, radiusMm: 4 });
      hlp.cyl(21, 21, Math.max(120, h - 52), w * 0.34, -46 - Math.max(120, h - 52) * 0.5, 18, 'applianceGunmetal', { segs: 16 });
      return g;
    case 'doorbell':
      hlp.box(w, h, d, 0, 0, d * 0.5, 'device', { radiusMm: 4, subtleEdges: true });
      hlp.cyl(w * 0.24, w * 0.24, 4, 0, h * 0.2, d + 1, 'glass', { rotX: Math.PI / 2, segs: 10, edges: false });
      return g;
    case 'ceiling_disc':
      hlp.cyl(w * 0.48, w * 0.44, h, 0, -h * 0.5, 0, 'mep', { segs: 12 });
      return g;
    case 'floor_puck':
      hlp.cyl(w * 0.48, w * 0.5, h, 0, h * 0.5, 0, 'mep', { segs: 12 });
      return g;
    case 'contact':
      hlp.box(w * 0.58, h, d, -w * 0.2, 0, d * 0.5, 'mep', { subtleEdges: true });
      hlp.box(w * 0.3, h * 0.82, d * 0.88, w * 0.34, 0, d * 0.44, 'metal', { subtleEdges: true });
      return g;
    case 'wall_tile':
      hlp.box(w, h, d, 0, 0, d * 0.5, 'mep', { radiusMm: 4, subtleEdges: true });
      hlp.box(w * 0.62, h * 0.42, 2, 0, 0, d + 0.8, 'device', { edges: false });
      return g;
  }
}

function buildEvChargerWallbox(ctx: AssetBuildContext): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  const g = new THREE.Group();
  g.name = 'ev_charger_wallbox_root';
  const hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  const clampedD = clamp(d, 90, 180);
  hlp.box(w * 0.88, h * 0.92, 18, 0, 0, 9, 'windowFrame', { edges: false, radiusMm: 6 });
  hlp.box(w, h, clampedD - 24, 0, 0, 18 + (clampedD - 24) * 0.5, 'applianceMist', { subtleEdges: true, radiusMm: 18 });
  hlp.box(w * 0.82, h * 0.84, 12, 0, 0, clampedD - 4, 'applianceGunmetal', { edges: false, radiusMm: 12 });

  const statusRingMaterial = new THREE.MeshStandardMaterial({
    color: 0x1e2430,
    emissive: 0x000000,
    emissiveIntensity: 0,
    roughness: 0.36,
    metalness: 0.18,
  });
  const statusRingMesh = new THREE.Mesh(
    new THREE.BoxGeometry(mm(16), mm(h * 0.46), mm(6)),
    statusRingMaterial
  );
  statusRingMesh.name = 'ev_charger_status_ring';
  statusRingMesh.position.set(0, mm(h * 0.06), mm(clampedD + 3));
  statusRingMesh.userData.isDynamicPart = true;
  g.add(statusRingMesh);

  hlp.box(44, 92, 56, w * 0.5 + 18, -h * 0.14, clampedD * 0.55, 'windowFrame', { edges: false, radiusMm: 8 });
  hlp.cyl(18, 15, 98, w * 0.5 + 22, -h * 0.18, clampedD * 0.65, 'sanitaryMetal', { rotX: 0.35, segs: 12, edges: false });

  g.userData.cableAnchorLocal = new THREE.Vector3(mm(w * 0.5 + 22), mm(-h * 0.28), mm(clampedD * 0.72));
  g.userData.statusRingMesh = statusRingMesh;
  g.userData.statusRingMaterial = statusRingMaterial;
  g.userData.ownedMaterials = [statusRingMaterial];
  return g;
}

const S86: [SizeTuple, SizeTuple, SizeTuple] = [[86, 24, 86], [70, 16, 70], [110, 36, 110]];
const S86_SLIM: [SizeTuple, SizeTuple, SizeTuple] = [[86, 22, 86], [70, 14, 70], [110, 34, 110]];

const mep = (
  id: string, nameZh: string, nameEn: string,
  sizes: [SizeTuple, SizeTuple, SizeTuple],
  tags: string[], description: string, build: AssetDefinition['build'],
  opts: Parameters<typeof defineAsset>[8] = {}
): AssetDefinition =>
  defineAsset(id, nameZh, nameEn, 'mep', sizes, tags, description, build, {
    mountType: 'wall', ignoreFloorCollision: true, ...opts,
  });

export const MEP_ASSETS: AssetDefinition[] = [
  mep('switch_single', '智能单开开关', '1-Gang Smart Switch', S86, ['智能开关', '智能单开', '单开', '86型单联开关', '开关', 'switch'],
    '标准86型单开智能开关面板，配微翘大跷板按键、柔光状态指示灯条与远程语音联动控制。', (ctx) => buildWallSwitch(ctx, 1),
    { defaultElevationKey: 'mep.switchHeight', defaultElevationMm: 1300 }),
  mep('switch_double', '智能双开开关', '2-Gang Smart Switch', S86, ['智能开关', '智能双开', '双开', '86型双联开关', '双联开关', 'switch'],
    '标准86型双开智能开关面板，配左右并排双跷板按键与独立状态指示灯条。', (ctx) => buildWallSwitch(ctx, 2),
    { defaultElevationKey: 'mep.switchHeight', defaultElevationMm: 1300 }),
  mep('socket_general', '86型普通五孔插座', '5-Pin Wall Socket', S86, ['插座', '五孔插座', '普通插座', '电源插座', 'socket'],
    '标准86型五孔墙面插座，含内凹面板与二三插孔结构。', (ctx) => buildWallSocket(ctx, 'five_pin'),
    { defaultElevationKey: 'mep.generalSocketHeight', defaultElevationMm: 300 }),
  mep('socket_bedside', '床头开关+五孔双联面板', 'Bedside Switch & Socket Combo', [[172, 24, 86], [140, 16, 70], [200, 36, 110]],
    ['床头插座', '床头开关', '双联面板', 'bedside socket'], '172mm横向双联床头面板，左侧照明开关+右侧五孔插座。',
    (ctx) => buildWallSocket(ctx, 'bedside'), { defaultElevationKey: 'mep.bedsideSocketHeight', defaultElevationMm: 680 }),
  mep('socket_counter', '台面带开关插座', 'Countertop Switched Socket', S86, ['台面插座', '带开关插座', '厨房插座', '书桌插座', 'counter socket'],
    '86型台面带独立开关五孔插座，适用于厨房备餐台与书桌上方。', (ctx) => buildWallSocket(ctx, 'counter'),
    { defaultElevationKey: 'mep.deskCounterSocketHeight', defaultElevationMm: 1150 }),
  mep('socket_splash', '厨卫防溅盒插座', 'Splashproof Wall Socket', [[106, 48, 110], [90, 36, 94], [130, 64, 136]],
    ['防溅盒', '防水插座', '厨卫插座', '浴室插座', 'splash socket'], '加厚上翻式防溅盒保护罩插座，专用于卫生间与厨房湿区。',
    (ctx) => buildWallSocket(ctx, 'splash'), { defaultElevationKey: 'mep.vanitySocketHeight', defaultElevationMm: 1150 }),
  mep('socket_ac', '16A空调专用插座', '16A AC Wall Socket', [[86, 28, 86], [70, 18, 70], [110, 40, 110]],
    ['空调插座', '16A插座', '大三孔插座', 'ac socket'], '16A 大电流三孔空调专用高位插座面板。',
    (ctx) => buildWallSocket(ctx, 'ac_16a'), { defaultElevationKey: 'mep.acWallSocketHeight', defaultElevationMm: 2100 }),
  mep('ac_wall_indoor', '壁挂式空调室内机', 'Wall-Mounted AC Indoor Unit', [[900, 220, 300], [740, 180, 250], [1200, 280, 360]],
    ['壁挂空调', '空调内机', '挂机空调', 'air conditioner', 'ac'], '极简流线斜面壁挂式空调室内机，含底部出风导风槽与机电饰条。',
    (ctx) => buildApplianceFallback(ctx, 'ac_wall_indoor'), { pivotY: 'bottom', defaultElevationKey: 'mep.acIndoorBottomHeight', defaultElevationMm: 2150 }),
  mep('distribution_box', '强电配电箱', 'Main Distribution Box', [[400, 45, 300], [300, 30, 220], [560, 70, 420]],
    ['强电箱', '配电箱', '电表箱', '断路器箱', 'distribution box'], '嵌入式强电配电箱面板，含外框法兰、倒角箱门与右侧锁扣。',
    (ctx) => buildEnclosure(ctx, true), { pivotY: 'bottom', defaultElevationKey: 'mep.distributionBoxBottomHeight', defaultElevationMm: 1600 }),
  mep('weak_current_box', '弱电多媒体信息箱', 'Weak Current / Network Box', [[360, 40, 260], [280, 28, 200], [480, 65, 360]],
    ['弱电箱', '信息箱', '光纤箱', '多媒体箱', 'weak current box'], '嵌入式弱电多媒体信息箱，含散热百叶门板与按扣锁。',
    (ctx) => buildEnclosure(ctx, false), { pivotY: 'bottom', defaultElevationKey: 'mep.weakCurrentBoxBottomHeight', defaultElevationMm: 350 }),
  mep('ceiling_light', '极简吸顶灯', 'Minimalist Ceiling Light', [[420, 420, 70], [240, 240, 40], [900, 900, 140]],
    ['吸顶灯', '主灯', '顶灯', '照明灯具', 'ceiling light'], '极简薄型圆形吸顶灯，紧贴吊顶顶面并向下垂落。',
    (ctx) => buildLightFixture(ctx, 'ceiling'), { mountType: 'ceiling' }),
  mep('pendant_light', '餐厅吊灯', 'Linear Dining Pendant Light', [[1100, 120, 780], [600, 80, 400], [1800, 240, 1200]],
    ['吊灯', '餐厅吊灯', '一字吊灯', '餐吊灯', 'pendant light'], '一字型极简餐厅吊灯，含吸顶底座、双细吊杆与下垂线性灯体。',
    (ctx) => buildApplianceFallback(ctx, 'pendant_light'), { mountType: 'ceiling' }),
  mep('switch_triple', '智能三开开关', '3-Gang Smart Switch', S86, ['智能开关', '智能三开', '三开', '86型三联开关', 'switch'],
    '标准86型三开智能开关面板，含三枚独立纤薄按键与三路智能状态指示灯条。', (ctx) => buildWallSwitch(ctx, 3),
    { defaultElevationKey: 'mep.switchHeight', defaultElevationMm: 1300 }),
  mep('switch_quad', '智能四开开关', '4-Gang Smart Switch', S86, ['智能开关', '智能四开', '四开', '86型四联开关', '场景开关', 'switch'],
    '标准86型四开智能情景开关面板，含 2×2 四键矩阵与四路智能背光指示。', (ctx) => buildWallSwitch(ctx, 4),
    { defaultElevationKey: 'mep.switchHeight', defaultElevationMm: 1300 }),
  mep('socket_usb', 'USB 智能插座面板', 'USB Smart Wall Socket', S86_SLIM, ['USB插座', '快充插座', 'Type-C'],
    '86型五孔+双USB快充墙面插座。', (ctx) => buildWallSocket(ctx, 'usb'),
    { defaultElevationKey: 'mep.socketHeight', defaultElevationMm: 350 }),
  mep('socket_double_panel', '146型双联插座', 'Dual-Gang Wall Socket', [[146, 22, 86], [120, 14, 70], [180, 34, 110]],
    ['双插', '双联插座', '146面板'], '146型双联五孔墙面电源插座。', (ctx) => buildWallSocket(ctx, 'double_panel'),
    { defaultElevationKey: 'mep.socketHeight', defaultElevationMm: 350 }),
  mep('smart_control_panel', '智能中控屏', 'Smart Wall Control Panel', [[118, 22, 118], [86, 14, 86], [280, 36, 210]],
    ['中控屏', '超级面板', '智能触控屏', 'touch-panel'], '金属倒角边框全面屏壁挂智能中控面板，内置微光UI视窗与语音麦克风开孔。',
    (ctx) => buildSmartScreen(ctx, '10in'), { defaultElevationMm: 1350 }),
  mep('smart_panel_10', '10寸智能中控屏', '10-Inch Smart Central Control Screen', [[256, 22, 172], [210, 16, 140], [320, 36, 220]],
    ['10寸中控屏', '智能中控屏', '全屋中控', '超级面板', 'touch-panel'], '10 寸横屏全屋智能中控终端，配 CNC 阳极金属窄边框、多卡片情景 UI 屏显与全向远场阵列麦克风。',
    (ctx) => buildSmartScreen(ctx, '10in'), { defaultElevationMm: 1400 }),
  mep('smart_panel_4', '4寸智能智慧屏', '4-Inch Smart Touch Panel', [[86, 20, 86], [76, 14, 76], [116, 32, 116]],
    ['4寸智慧屏', '智能智慧屏', '86中控屏', '触控屏', 'touch-panel'], '86 型 4 寸全贴合高清智慧屏，配倒角金属中框、快捷情景滑块与语音本地中枢交互。',
    (ctx) => buildSmartScreen(ctx, '4in'), { defaultElevationMm: 1350 }),
  mep('smart_gateway', '智能主机网关', 'Smart Home Zigbee/Matter Hub', [[120, 32, 120], [86, 20, 86], [180, 50, 180]],
    ['网关', '智能网关', '中枢', 'Matter', 'gateway'], '极简圆角方形多模智能网关主机，配阳极中框与柔和运行指示灯带。',
    (ctx) => buildSmartHardware(ctx, 'gateway'), { defaultElevationMm: 1250 }),
  mep('smart_speaker', '智能音箱', 'Smart Voice Speaker', [[112, 112, 168], [80, 80, 90], [180, 180, 280]],
    ['智能音箱', '语音音箱', 'speaker'], '柱状声学织物网智能语音音箱，带顶部环形交互光圈。',
    (ctx) => buildSmartHardware(ctx, 'speaker'), { mountType: 'surface', pivotY: 'bottom', pivotZ: 'center', defaultElevationMm: 820 }),
  mep('wifi_ac_router', 'AC 主路由', 'AC Core Router', [[280, 96, 196], [160, 48, 100], [340, 180, 240]],
    ['AC路由', '主路由器', 'Wi-Fi', 'ac-router'], '旗舰立式多天线全屋主路由主机，带深灰阳极底座、正面状态灯槽与四根高增益立式天线。',
    (ctx) => buildSmartHardware(ctx, 'router'), { defaultElevationMm: 500 }),
  mep('wifi_ceiling_ap', '吸顶 Wi-Fi AP', 'Ceiling Wi-Fi Access Point', [[256, 256, 44], [160, 160, 24], [320, 320, 64]],
    ['吸顶AP', 'Wi-Fi', '无线覆盖', 'ceiling-ap'], 'UniFi 极简流线飞碟吸顶 Wi-Fi AP，带钛灰安装背环、双层弧面机身与底部光学呼吸灯环。',
    (ctx) => buildSmartHardware(ctx, 'ceiling_ap'), { mountType: 'ceiling' }),
  mep('wifi_ap_panel', '86 面板 AP', 'In-Wall Wi-Fi AP Panel', [[108, 30, 108], [76, 18, 76], [132, 44, 132]],
    ['AP节点', '面板AP', '无线AP', 'ap-node'], '86型嵌入式墙面千兆面板 AP，含倒角外框、底部千兆网口槽与顶部光学状态灯条。',
    (ctx) => buildSmartHardware(ctx, 'ap_panel'), { defaultElevationKey: 'mep.socketHeight', defaultElevationMm: 1120 }),
  mep('network_panel', '千兆信息面板', 'Gigabit RJ45 Network Panel', [[86, 20, 86], [70, 14, 70], [110, 32, 110]],
    ['网络面板', 'RJ45', '网口', 'network-panel'], '86型双口超六类屏蔽网线信息插座面板。',
    (ctx) => buildSmartHardware(ctx, 'network_panel'), { defaultElevationKey: 'mep.socketHeight', defaultElevationMm: 350 }),
  mep('vrf_thermostat', '中央空调温控器', 'VRF Smart Thermostat', [[86, 18, 86], [70, 14, 70], [110, 30, 110]],
    ['VRF', '温控器', '中央空调面板', 'vrf-controller'], '黑曜玻璃镜面中央空调 VRF 温控面板。',
    (ctx) => buildSmartHardware(ctx, 'thermostat'), { defaultElevationMm: 1350 }),
  mep('panel_light_fixture', '嵌入式平板灯', 'Recessed LED Panel Light', [[600, 300, 28], [300, 300, 18], [1200, 600, 60]],
    ['面板灯', '平板灯', '铝扣板灯'], '超薄铝框厨卫集成吊顶平板照明灯。',
    (ctx) => buildLightFixture(ctx, 'panel'), { mountType: 'ceiling' }),
  mep('downlight_fixture', '防眩深杯筒灯', 'Anti-Glare Recessed Downlight', [[96, 96, 55], [65, 65, 30], [160, 160, 90]],
    ['筒灯', '防眩筒灯', '无主灯', 'downlight'], '无主灯嵌入式防眩光深杯筒灯，含铝合金面环与内杯光芯。',
    (ctx) => buildLightFixture(ctx, 'downlight'), { mountType: 'ceiling' }),
  mep('spotlight_fixture', '明装防眩射灯', 'Architectural Spotlight', [[96, 96, 92], [65, 65, 55], [150, 150, 150]],
    ['射灯', '重点照明', 'spotlight'], '建筑明装铝合金可调角筒射灯灯头。',
    (ctx) => buildLightFixture(ctx, 'spotlight'), { mountType: 'ceiling' }),
  mep('track_light_bar', '嵌入式磁吸轨道灯', 'Magnetic Track Light System', [[900, 56, 78], [400, 36, 48], [2000, 90, 120]],
    ['轨道灯', '磁吸轨道', '无主灯', 'track-light'], '超薄铝合金磁吸导轨配双可调聚光射灯模组。',
    (ctx) => buildLightFixture(ctx, 'track'), { mountType: 'ceiling' }),
  mep('wall_light_fixture', '建筑氛围壁灯', 'Architectural Wall Sconce', [[180, 75, 68], [90, 45, 45], [320, 140, 180]],
    ['壁灯', '床头壁灯', '走廊灯', 'wall-light'], '上下洗墙式极简金属壁灯。',
    (ctx) => buildLightFixture(ctx, 'wall'), { defaultElevationMm: 1850 }),
  mep('light_strip_bar', '线性暗藏灯带', 'Linear LED Strip Channel', [[760, 24, 18], [120, 14, 12], [12000, 50, 40]],
    ['灯带', '线性灯', '灯槽', 'light-strip'], '嵌入式铝合金线型灯槽与均光 PC 灯罩。',
    (ctx) => buildLightFixture(ctx, 'strip'), { pivotZ: 'center', defaultElevationMm: 2520 }),
  mep('curtain_motor', '电动窗帘轨电机', 'Smart Curtain Track Motor', [[220, 64, 240], [120, 42, 160], [500, 110, 360]],
    ['窗帘电轨', '智能窗帘电机', 'curtain-track'], '静音智能窗帘顶轨短段与立式电驱马达机身。',
    (ctx) => buildSensorOrNode(ctx, 'curtain_motor'), { pivotY: 'top', pivotZ: 'center', defaultElevationMm: 2520 }),
  mep('smart_camera', '智能监控摄像头', 'Smart Security PTZ Camera', [[92, 108, 118], [64, 72, 80], [160, 180, 200]],
    ['摄像头', '安防监控', '云台摄像机', 'camera'], '旗舰双轴云台监控摄像机，含底座云环与黑曜广角镜头模组。',
    (ctx) => buildApplianceFallback(ctx, 'smart_camera'), { pivotZ: 'center', defaultElevationMm: 2250 }),
  mep('smart_doorbell', '可视智能门铃', 'Smart Video Doorbell', [[48, 24, 132], [36, 16, 90], [80, 40, 180]],
    ['门铃', '可视猫眼', 'doorbell'], '超广角高清可视门铃面板，上嵌广角镜头、下置门铃背光圆键。',
    (ctx) => buildSensorOrNode(ctx, 'doorbell'), { defaultElevationMm: 1450 }),
  mep('smart_lock_hardware', '智能门锁入户门', 'Smart Entry Door & Biometric Lock', [[980, 90, 2150], [780, 60, 1950], [1200, 180, 2450]],
    ['智能门锁', '智能门锁入户门', '入户门', '指纹锁', '人脸识别锁', 'smart-lock'],
    '全自动推拉式旗舰智能门锁与深胡桃/曜石装甲入户门、极窄建筑门套一体化落地组合资产。',
    ({ size, materials, showEdges }) => buildEntryDoorWithSmartLockAssembly({
      widthMm: size.width, heightMm: size.height, frameDepthMm: size.depth,
      casingDepthMm: Math.min(68, Math.max(46, size.depth - 22)), centerClosedLeafOnZ: true,
      zCenterMm: 0, hingeAt: 'start', swingSide: 'right', openAngleDeg: 0, targetOpenAngleDeg: 72,
      showEdges: showEdges !== false, materials,
    }), { mountType: 'opening', pivotY: 'bottom', pivotZ: 'center', defaultElevationMm: 0 }),
  mep('sensor_motion', '人体存在传感器', 'mmWave Presence Sensor', [[58, 58, 28], [38, 38, 18], [100, 100, 60]],
    ['人体传感器', '存在传感器', '毫米波', 'motion-sensor'], '顶装毫米波人体存在感应器模组。',
    (ctx) => buildSensorOrNode(ctx, 'ceiling_disc'), { mountType: 'ceiling', defaultElevationMm: 2480 }),
  mep('sensor_smoke', '烟雾报警传感器', 'Optical Smoke Sensor', [[105, 105, 34], [70, 70, 22], [150, 150, 60]],
    ['烟感', '烟雾传感器', '消防', 'smoke-sensor'], '吸顶式光电火灾烟雾报警传感器圆盘。',
    (ctx) => buildSensorOrNode(ctx, 'ceiling_disc'), { mountType: 'ceiling' }),
  mep('sensor_water', '水浸漏水传感器', 'Water Leak Sensor', [[55, 55, 18], [36, 36, 12], [90, 90, 36]],
    ['水浸传感器', '漏水报警', 'water-sensor'], '贴地防水圆饼水浸漏水探测器，带双镀金探针边环。',
    (ctx) => buildSensorOrNode(ctx, 'floor_puck'), { mountType: 'surface', pivotY: 'bottom', pivotZ: 'center', defaultElevationMm: 15 }),
  mep('sensor_climate', '温湿度传感器', 'Temperature & Humidity Sensor', [[56, 16, 56], [40, 10, 40], [90, 28, 90]],
    ['温湿度', '空气传感器', 'temp-sensor'], '极简墨水屏壁挂温湿度监测小方块。',
    (ctx) => buildSensorOrNode(ctx, 'wall_tile'), { defaultElevationMm: 1450 }),
  mep('sensor_contact', '门窗磁传感器', 'Door/Window Contact Sensor', [[62, 14, 22], [40, 10, 14], [96, 24, 38]],
    ['门磁', '窗磁', '开合传感器', 'contact-sensor'], '分体式超薄门窗开关状态磁力传感器。',
    (ctx) => buildSensorOrNode(ctx, 'contact'), { defaultElevationMm: 2020 }),
  mep('smart_generic_node', '智能通用设备节点', 'Generic Smart Device Node', [[76, 22, 76], [50, 14, 50], [120, 40, 120]],
    ['其他设备', '智能设备', 'other'], '通用标准化智能控制终端节点模型。',
    (ctx) => buildSensorOrNode(ctx, 'wall_tile'), { defaultElevationMm: 1200 }),
  mep('ev_charger_wallbox', '壁挂式 EV 智能充电桩', 'Smart EV Wallbox Charger', [[260, 120, 380], [200, 90, 300], [380, 180, 520]],
    ['充电桩', '家充', 'EV充电桩', '新能源汽车充电桩', 'wallbox', 'ev-charger', 'evse'],
    '纤薄壁挂式 7kW/11kW 交流智能充电桩，含曜石白/深灰磨砂主机、侧挂枪座、呼吸状态细光环与精确充电枪口锚点。',
    (ctx) => buildEvChargerWallbox(ctx), { defaultElevationKey: 'mep.evChargerElevation', defaultElevationMm: 1350 }),
  mep('wall_boiler', '壁挂采暖锅炉机组', 'Wall-Mounted Condensing Boiler', [[440, 320, 740], [340, 240, 580], [600, 420, 920]],
    ['壁挂锅炉', '壁挂炉', '锅炉', '设备间', '采暖炉', 'wall boiler', 'boiler'],
    '独立设备间/锅炉间壁挂式冷凝采暖热水炉，含烤漆箱体、液晶控温窗、顶部同轴烟管与底部采暖分水铜管组。',
    (ctx) => buildApplianceFallback(ctx, 'wall_boiler'), { defaultElevationMm: 1550 }),
];
