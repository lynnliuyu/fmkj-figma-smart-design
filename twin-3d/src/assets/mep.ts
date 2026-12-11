import * as THREE from 'three';
import { clamp, mm } from '../core/geometryUtils';
import type { AssetBuildContext, AssetDefinition } from '../core/types';
import { buildEntryDoorWithSmartLockAssembly } from '../core/wallBuilder';
import { buildApplianceFallback, createFallbackHelpers } from './parametricPlaceholder';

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
    case 'strip':
      hlp.box(w, h * 0.5, d, 0, -h * 0.25, 0, 'metal', { edges: false });
      hlp.box(w, h * 0.5, d * 0.72, 0, -h * 0.75, 0, 'lightingDiffuser', { edges: false });
      return g;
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
      hlp.cyl(Math.min(w, d) * 0.45, Math.min(w, d) * 0.45, h, 0, -h * 0.5, 0, 'metal', { segs: 10 });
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

export const MEP_ASSETS: AssetDefinition[] = [
  {
    id: 'switch_single',
    nameZh: '智能单开开关',
    nameEn: '1-Gang Smart Switch',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 86, depth: 24, height: 86 },
    minSize: { width: 70, depth: 16, height: 70 },
    maxSize: { width: 110, depth: 36, height: 110 },
    defaultElevationKey: 'mep.switchHeight',
    defaultElevationMm: 1300,
    ignoreFloorCollision: true,
    tags: ['智能开关', '智能单开', '单开', '86型单联开关', '开关', 'switch'],
    description: '标准86型单开智能开关面板，配微翘大跷板按键、柔光状态指示灯条与远程语音联动控制。',
    build: (ctx) => buildWallSwitch(ctx, 1),
  },
  {
    id: 'switch_double',
    nameZh: '智能双开开关',
    nameEn: '2-Gang Smart Switch',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 86, depth: 24, height: 86 },
    minSize: { width: 70, depth: 16, height: 70 },
    maxSize: { width: 110, depth: 36, height: 110 },
    defaultElevationKey: 'mep.switchHeight',
    defaultElevationMm: 1300,
    ignoreFloorCollision: true,
    tags: ['智能开关', '智能双开', '双开', '86型双联开关', '双联开关', 'switch'],
    description: '标准86型双开智能开关面板，配左右并排双跷板按键与独立状态指示灯条。',
    build: (ctx) => buildWallSwitch(ctx, 2),
  },
  {
    id: 'socket_general',
    nameZh: '86型普通五孔插座',
    nameEn: '5-Pin Wall Socket',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 86, depth: 24, height: 86 },
    minSize: { width: 70, depth: 16, height: 70 },
    maxSize: { width: 110, depth: 36, height: 110 },
    defaultElevationKey: 'mep.generalSocketHeight',
    defaultElevationMm: 300,
    ignoreFloorCollision: true,
    tags: ['插座', '五孔插座', '普通插座', '电源插座', 'socket'],
    description: '标准86型五孔墙面插座，含内凹面板与二三插孔结构。',
    build: (ctx) => buildWallSocket(ctx, 'five_pin'),
  },
  {
    id: 'socket_bedside',
    nameZh: '床头开关+五孔双联面板',
    nameEn: 'Bedside Switch & Socket Combo',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 172, depth: 24, height: 86 },
    minSize: { width: 140, depth: 16, height: 70 },
    maxSize: { width: 200, depth: 36, height: 110 },
    defaultElevationKey: 'mep.bedsideSocketHeight',
    defaultElevationMm: 680,
    ignoreFloorCollision: true,
    tags: ['床头插座', '床头开关', '双联面板', 'bedside socket'],
    description: '172mm横向双联床头面板，左侧照明开关+右侧五孔插座。',
    build: (ctx) => buildWallSocket(ctx, 'bedside'),
  },
  {
    id: 'socket_counter',
    nameZh: '台面带开关插座',
    nameEn: 'Countertop Switched Socket',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 86, depth: 24, height: 86 },
    minSize: { width: 70, depth: 16, height: 70 },
    maxSize: { width: 110, depth: 36, height: 110 },
    defaultElevationKey: 'mep.deskCounterSocketHeight',
    defaultElevationMm: 1150,
    ignoreFloorCollision: true,
    tags: ['台面插座', '带开关插座', '厨房插座', '书桌插座', 'counter socket'],
    description: '86型台面带独立开关五孔插座，适用于厨房备餐台与书桌上方。',
    build: (ctx) => buildWallSocket(ctx, 'counter'),
  },
  {
    id: 'socket_splash',
    nameZh: '厨卫防溅盒插座',
    nameEn: 'Splashproof Wall Socket',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 106, depth: 48, height: 110 },
    minSize: { width: 90, depth: 36, height: 94 },
    maxSize: { width: 130, depth: 64, height: 136 },
    defaultElevationKey: 'mep.vanitySocketHeight',
    defaultElevationMm: 1150,
    ignoreFloorCollision: true,
    tags: ['防溅盒', '防水插座', '厨卫插座', '浴室插座', 'splash socket'],
    description: '加厚上翻式防溅盒保护罩插座，专用于卫生间与厨房湿区。',
    build: (ctx) => buildWallSocket(ctx, 'splash'),
  },
  {
    id: 'socket_ac',
    nameZh: '16A空调专用插座',
    nameEn: '16A AC Wall Socket',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 86, depth: 28, height: 86 },
    minSize: { width: 70, depth: 18, height: 70 },
    maxSize: { width: 110, depth: 40, height: 110 },
    defaultElevationKey: 'mep.acWallSocketHeight',
    defaultElevationMm: 2100,
    ignoreFloorCollision: true,
    tags: ['空调插座', '16A插座', '大三孔插座', 'ac socket'],
    description: '16A 大电流三孔空调专用高位插座面板。',
    build: (ctx) => buildWallSocket(ctx, 'ac_16a'),
  },
  {
    id: 'ac_wall_indoor',
    nameZh: '壁挂式空调室内机',
    nameEn: 'Wall-Mounted AC Indoor Unit',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 900, depth: 220, height: 300 },
    minSize: { width: 740, depth: 180, height: 250 },
    maxSize: { width: 1200, depth: 280, height: 360 },
    defaultElevationKey: 'mep.acIndoorBottomHeight',
    defaultElevationMm: 2150,
    ignoreFloorCollision: true,
    tags: ['壁挂空调', '空调内机', '挂机空调', 'air conditioner', 'ac'],
    description: '极简流线斜面壁挂式空调室内机，含底部出风导风槽与机电饰条。',
    build: (ctx) => buildApplianceFallback(ctx, 'ac_wall_indoor'),
  },
  {
    id: 'distribution_box',
    nameZh: '强电配电箱',
    nameEn: 'Main Distribution Box',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 400, depth: 45, height: 300 },
    minSize: { width: 300, depth: 30, height: 220 },
    maxSize: { width: 560, depth: 70, height: 420 },
    defaultElevationKey: 'mep.distributionBoxBottomHeight',
    defaultElevationMm: 1600,
    ignoreFloorCollision: true,
    tags: ['强电箱', '配电箱', '电表箱', '断路器箱', 'distribution box'],
    description: '嵌入式强电配电箱面板，含外框法兰、倒角箱门与右侧锁扣。',
    build: (ctx) => buildEnclosure(ctx, true),
  },
  {
    id: 'weak_current_box',
    nameZh: '弱电多媒体信息箱',
    nameEn: 'Weak Current / Network Box',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'bottom',
    pivotZ: 'back',
    defaultSize: { width: 360, depth: 40, height: 260 },
    minSize: { width: 280, depth: 28, height: 200 },
    maxSize: { width: 480, depth: 65, height: 360 },
    defaultElevationKey: 'mep.weakCurrentBoxBottomHeight',
    defaultElevationMm: 350,
    ignoreFloorCollision: true,
    tags: ['弱电箱', '信息箱', '光纤箱', '多媒体箱', 'weak current box'],
    description: '嵌入式弱电多媒体信息箱，含散热百叶门板与按扣锁。',
    build: (ctx) => buildEnclosure(ctx, false),
  },
  {
    id: 'ceiling_light',
    nameZh: '极简吸顶灯',
    nameEn: 'Minimalist Ceiling Light',
    category: 'mep',
    mountType: 'ceiling',
    pivotY: 'top',
    pivotZ: 'center',
    defaultSize: { width: 420, depth: 420, height: 70 },
    minSize: { width: 240, depth: 240, height: 40 },
    maxSize: { width: 900, depth: 900, height: 140 },
    ignoreFloorCollision: true,
    tags: ['吸顶灯', '主灯', '顶灯', '照明灯具', 'ceiling light'],
    description: '极简薄型圆形吸顶灯，紧贴吊顶顶面并向下垂落。',
    build: (ctx) => buildLightFixture(ctx, 'ceiling'),
  },
  {
    id: 'pendant_light',
    nameZh: '餐厅吊灯',
    nameEn: 'Linear Dining Pendant Light',
    category: 'mep',
    mountType: 'ceiling',
    pivotY: 'top',
    pivotZ: 'center',
    defaultSize: { width: 1100, depth: 120, height: 780 },
    minSize: { width: 600, depth: 80, height: 400 },
    maxSize: { width: 1800, depth: 240, height: 1200 },
    ignoreFloorCollision: true,
    tags: ['吊灯', '餐厅吊灯', '一字吊灯', '餐吊灯', 'pendant light'],
    description: '一字型极简餐厅吊灯，含吸顶底座、双细吊杆与下垂线性灯体。',
    build: (ctx) => buildApplianceFallback(ctx, 'pendant_light'),
  },
  {
    id: 'switch_triple',
    nameZh: '智能三开开关',
    nameEn: '3-Gang Smart Switch',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 86, depth: 24, height: 86 },
    minSize: { width: 70, depth: 16, height: 70 },
    maxSize: { width: 110, depth: 36, height: 110 },
    defaultElevationKey: 'mep.switchHeight',
    defaultElevationMm: 1300,
    ignoreFloorCollision: true,
    tags: ['智能开关', '智能三开', '三开', '86型三联开关', 'switch'],
    description: '标准86型三开智能开关面板，含三枚独立纤薄按键与三路智能状态指示灯条。',
    build: (ctx) => buildWallSwitch(ctx, 3),
  },
  {
    id: 'switch_quad',
    nameZh: '智能四开开关',
    nameEn: '4-Gang Smart Switch',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 86, depth: 24, height: 86 },
    minSize: { width: 70, depth: 16, height: 70 },
    maxSize: { width: 110, depth: 36, height: 110 },
    defaultElevationKey: 'mep.switchHeight',
    defaultElevationMm: 1300,
    ignoreFloorCollision: true,
    tags: ['智能开关', '智能四开', '四开', '86型四联开关', '场景开关', 'switch'],
    description: '标准86型四开智能情景开关面板，含 2×2 四键矩阵与四路智能背光指示。',
    build: (ctx) => buildWallSwitch(ctx, 4),
  },
  {
    id: 'socket_usb',
    nameZh: 'USB 智能插座面板',
    nameEn: 'USB Smart Wall Socket',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 86, depth: 22, height: 86 },
    minSize: { width: 70, depth: 14, height: 70 },
    maxSize: { width: 110, depth: 34, height: 110 },
    defaultElevationKey: 'mep.socketHeight',
    defaultElevationMm: 350,
    ignoreFloorCollision: true,
    tags: ['USB插座', '快充插座', 'Type-C'],
    description: '86型五孔+双USB快充墙面插座。',
    build: (ctx) => buildWallSocket(ctx, 'usb'),
  },
  {
    id: 'socket_double_panel',
    nameZh: '146型双联插座',
    nameEn: 'Dual-Gang Wall Socket',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 146, depth: 22, height: 86 },
    minSize: { width: 120, depth: 14, height: 70 },
    maxSize: { width: 180, depth: 34, height: 110 },
    defaultElevationKey: 'mep.socketHeight',
    defaultElevationMm: 350,
    ignoreFloorCollision: true,
    tags: ['双插', '双联插座', '146面板'],
    description: '146型双联五孔墙面电源插座。',
    build: (ctx) => buildWallSocket(ctx, 'double_panel'),
  },
  {
    id: 'smart_control_panel',
    nameZh: '智能中控屏',
    nameEn: 'Smart Wall Control Panel',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 118, depth: 22, height: 118 },
    minSize: { width: 86, depth: 14, height: 86 },
    maxSize: { width: 280, depth: 36, height: 210 },
    defaultElevationMm: 1350,
    ignoreFloorCollision: true,
    tags: ['中控屏', '超级面板', '智能触控屏', 'touch-panel'],
    description: '金属倒角边框全面屏壁挂智能中控面板，内置微光UI视窗与语音麦克风开孔。',
    build: (ctx) => buildSmartScreen(ctx, '10in'),
  },
  {
    id: 'smart_panel_10',
    nameZh: '10寸智能中控屏',
    nameEn: '10-Inch Smart Central Control Screen',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 256, depth: 22, height: 172 },
    minSize: { width: 210, depth: 16, height: 140 },
    maxSize: { width: 320, depth: 36, height: 220 },
    defaultElevationMm: 1400,
    ignoreFloorCollision: true,
    tags: ['10寸中控屏', '智能中控屏', '全屋中控', '超级面板', 'touch-panel'],
    description: '10 寸横屏全屋智能中控终端，配 CNC 阳极金属窄边框、多卡片情景 UI 屏显与全向远场阵列麦克风。',
    build: (ctx) => buildSmartScreen(ctx, '10in'),
  },
  {
    id: 'smart_panel_4',
    nameZh: '4寸智能智慧屏',
    nameEn: '4-Inch Smart Touch Panel',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 86, depth: 20, height: 86 },
    minSize: { width: 76, depth: 14, height: 76 },
    maxSize: { width: 116, depth: 32, height: 116 },
    defaultElevationMm: 1350,
    ignoreFloorCollision: true,
    tags: ['4寸智慧屏', '智能智慧屏', '86中控屏', '触控屏', 'touch-panel'],
    description: '86 型 4 寸全贴合高清智慧屏，配倒角金属中框、快捷情景滑块与语音本地中枢交互。',
    build: (ctx) => buildSmartScreen(ctx, '4in'),
  },
  {
    id: 'smart_gateway',
    nameZh: '智能主机网关',
    nameEn: 'Smart Home Zigbee/Matter Hub',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 120, depth: 32, height: 120 },
    minSize: { width: 86, depth: 20, height: 86 },
    maxSize: { width: 180, depth: 50, height: 180 },
    defaultElevationMm: 1250,
    ignoreFloorCollision: true,
    tags: ['网关', '智能网关', '中枢', 'Matter', 'gateway'],
    description: '极简圆角方形多模智能网关主机，配阳极中框与柔和运行指示灯带。',
    build: (ctx) => buildSmartHardware(ctx, 'gateway'),
  },
  {
    id: 'smart_speaker',
    nameZh: '智能音箱',
    nameEn: 'Smart Voice Speaker',
    category: 'mep',
    mountType: 'surface',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 112, depth: 112, height: 168 },
    minSize: { width: 80, depth: 80, height: 90 },
    maxSize: { width: 180, depth: 180, height: 280 },
    defaultElevationMm: 820,
    ignoreFloorCollision: true,
    tags: ['智能音箱', '语音音箱', 'speaker'],
    description: '柱状声学织物网智能语音音箱，带顶部环形交互光圈。',
    build: (ctx) => buildSmartHardware(ctx, 'speaker'),
  },
  {
    id: 'wifi_ac_router',
    nameZh: 'AC 主路由',
    nameEn: 'AC Core Router',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 280, depth: 96, height: 196 },
    minSize: { width: 160, depth: 48, height: 100 },
    maxSize: { width: 340, depth: 180, height: 240 },
    defaultElevationMm: 500,
    ignoreFloorCollision: true,
    tags: ['AC路由', '主路由器', 'Wi-Fi', 'ac-router'],
    description: '旗舰立式多天线全屋主路由主机，带深灰阳极底座、正面状态灯槽与四根高增益立式天线。',
    build: (ctx) => buildSmartHardware(ctx, 'router'),
  },
  {
    id: 'wifi_ceiling_ap',
    nameZh: '吸顶 Wi-Fi AP',
    nameEn: 'Ceiling Wi-Fi Access Point',
    category: 'mep',
    mountType: 'ceiling',
    pivotY: 'top',
    pivotZ: 'center',
    defaultSize: { width: 256, depth: 256, height: 44 },
    minSize: { width: 160, depth: 160, height: 24 },
    maxSize: { width: 320, depth: 320, height: 64 },
    ignoreFloorCollision: true,
    tags: ['吸顶AP', 'Wi-Fi', '无线覆盖', 'ceiling-ap'],
    description: 'UniFi 极简流线飞碟吸顶 Wi-Fi AP，带钛灰安装背环、双层弧面机身与底部光学呼吸灯环。',
    build: (ctx) => buildSmartHardware(ctx, 'ceiling_ap'),
  },
  {
    id: 'wifi_ap_panel',
    nameZh: '86 面板 AP',
    nameEn: 'In-Wall Wi-Fi AP Panel',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 108, depth: 30, height: 108 },
    minSize: { width: 76, depth: 18, height: 76 },
    maxSize: { width: 132, depth: 44, height: 132 },
    defaultElevationKey: 'mep.socketHeight',
    defaultElevationMm: 1120,
    ignoreFloorCollision: true,
    tags: ['AP节点', '面板AP', '无线AP', 'ap-node'],
    description: '86型嵌入式墙面千兆面板 AP，含倒角外框、底部千兆网口槽与顶部光学状态灯条。',
    build: (ctx) => buildSmartHardware(ctx, 'ap_panel'),
  },
  {
    id: 'network_panel',
    nameZh: '千兆信息面板',
    nameEn: 'Gigabit RJ45 Network Panel',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 86, depth: 20, height: 86 },
    minSize: { width: 70, depth: 14, height: 70 },
    maxSize: { width: 110, depth: 32, height: 110 },
    defaultElevationKey: 'mep.socketHeight',
    defaultElevationMm: 350,
    ignoreFloorCollision: true,
    tags: ['网络面板', 'RJ45', '网口', 'network-panel'],
    description: '86型双口超六类屏蔽网线信息插座面板。',
    build: (ctx) => buildSmartHardware(ctx, 'network_panel'),
  },
  {
    id: 'vrf_thermostat',
    nameZh: '中央空调温控器',
    nameEn: 'VRF Smart Thermostat',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 86, depth: 18, height: 86 },
    minSize: { width: 70, depth: 14, height: 70 },
    maxSize: { width: 110, depth: 30, height: 110 },
    defaultElevationMm: 1350,
    ignoreFloorCollision: true,
    tags: ['VRF', '温控器', '中央空调面板', 'vrf-controller'],
    description: '黑曜玻璃镜面中央空调 VRF 温控面板。',
    build: (ctx) => buildSmartHardware(ctx, 'thermostat'),
  },
  {
    id: 'panel_light_fixture',
    nameZh: '嵌入式平板灯',
    nameEn: 'Recessed LED Panel Light',
    category: 'mep',
    mountType: 'ceiling',
    pivotY: 'top',
    pivotZ: 'center',
    defaultSize: { width: 600, depth: 300, height: 28 },
    minSize: { width: 300, depth: 300, height: 18 },
    maxSize: { width: 1200, depth: 600, height: 60 },
    ignoreFloorCollision: true,
    tags: ['面板灯', '平板灯', '铝扣板灯'],
    description: '超薄铝框厨卫集成吊顶平板照明灯。',
    build: (ctx) => buildLightFixture(ctx, 'panel'),
  },
  {
    id: 'downlight_fixture',
    nameZh: '防眩深杯筒灯',
    nameEn: 'Anti-Glare Recessed Downlight',
    category: 'mep',
    mountType: 'ceiling',
    pivotY: 'top',
    pivotZ: 'center',
    defaultSize: { width: 96, depth: 96, height: 55 },
    minSize: { width: 65, depth: 65, height: 30 },
    maxSize: { width: 160, depth: 160, height: 90 },
    ignoreFloorCollision: true,
    tags: ['筒灯', '防眩筒灯', '无主灯', 'downlight'],
    description: '无主灯嵌入式防眩光深杯筒灯，含铝合金面环与内杯光芯。',
    build: (ctx) => buildLightFixture(ctx, 'downlight'),
  },
  {
    id: 'spotlight_fixture',
    nameZh: '明装防眩射灯',
    nameEn: 'Architectural Spotlight',
    category: 'mep',
    mountType: 'ceiling',
    pivotY: 'top',
    pivotZ: 'center',
    defaultSize: { width: 96, depth: 96, height: 92 },
    minSize: { width: 65, depth: 65, height: 55 },
    maxSize: { width: 150, depth: 150, height: 150 },
    ignoreFloorCollision: true,
    tags: ['射灯', '重点照明', 'spotlight'],
    description: '建筑明装铝合金可调角筒射灯灯头。',
    build: (ctx) => buildLightFixture(ctx, 'spotlight'),
  },
  {
    id: 'track_light_bar',
    nameZh: '嵌入式磁吸轨道灯',
    nameEn: 'Magnetic Track Light System',
    category: 'mep',
    mountType: 'ceiling',
    pivotY: 'top',
    pivotZ: 'center',
    defaultSize: { width: 900, depth: 56, height: 78 },
    minSize: { width: 400, depth: 36, height: 48 },
    maxSize: { width: 2000, depth: 90, height: 120 },
    ignoreFloorCollision: true,
    tags: ['轨道灯', '磁吸轨道', '无主灯', 'track-light'],
    description: '超薄铝合金磁吸导轨配双可调聚光射灯模组。',
    build: (ctx) => buildLightFixture(ctx, 'track'),
  },
  {
    id: 'wall_light_fixture',
    nameZh: '建筑氛围壁灯',
    nameEn: 'Architectural Wall Sconce',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 180, depth: 75, height: 68 },
    minSize: { width: 90, depth: 45, height: 45 },
    maxSize: { width: 320, depth: 140, height: 180 },
    defaultElevationMm: 1850,
    ignoreFloorCollision: true,
    tags: ['壁灯', '床头壁灯', '走廊灯', 'wall-light'],
    description: '上下洗墙式极简金属壁灯。',
    build: (ctx) => buildLightFixture(ctx, 'wall'),
  },
  {
    id: 'light_strip_bar',
    nameZh: '线性暗藏灯带',
    nameEn: 'Linear LED Strip Channel',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'center',
    defaultSize: { width: 760, depth: 24, height: 18 },
    minSize: { width: 240, depth: 14, height: 12 },
    maxSize: { width: 2000, depth: 50, height: 40 },
    defaultElevationMm: 2520,
    ignoreFloorCollision: true,
    tags: ['灯带', '线性灯', '灯槽', 'light-strip'],
    description: '嵌入式铝合金线型灯槽与均光 PC 灯罩。',
    build: (ctx) => buildLightFixture(ctx, 'strip'),
  },
  {
    id: 'curtain_motor',
    nameZh: '电动窗帘轨电机',
    nameEn: 'Smart Curtain Track Motor',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'top',
    pivotZ: 'center',
    defaultSize: { width: 220, depth: 64, height: 240 },
    minSize: { width: 120, depth: 42, height: 160 },
    maxSize: { width: 500, depth: 110, height: 360 },
    defaultElevationMm: 2520,
    ignoreFloorCollision: true,
    tags: ['窗帘电轨', '智能窗帘电机', 'curtain-track'],
    description: '静音智能窗帘顶轨短段与立式电驱马达机身。',
    build: (ctx) => buildSensorOrNode(ctx, 'curtain_motor'),
  },
  {
    id: 'smart_camera',
    nameZh: '智能监控摄像头',
    nameEn: 'Smart Security PTZ Camera',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'center',
    defaultSize: { width: 92, depth: 108, height: 118 },
    minSize: { width: 64, depth: 72, height: 80 },
    maxSize: { width: 160, depth: 180, height: 200 },
    defaultElevationMm: 2250,
    ignoreFloorCollision: true,
    tags: ['摄像头', '安防监控', '云台摄像机', 'camera'],
    description: '旗舰双轴云台监控摄像机，含底座云环与黑曜广角镜头模组。',
    build: (ctx) => buildApplianceFallback(ctx, 'smart_camera'),
  },
  {
    id: 'smart_doorbell',
    nameZh: '可视智能门铃',
    nameEn: 'Smart Video Doorbell',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 48, depth: 24, height: 132 },
    minSize: { width: 36, depth: 16, height: 90 },
    maxSize: { width: 80, depth: 40, height: 180 },
    defaultElevationMm: 1450,
    ignoreFloorCollision: true,
    tags: ['门铃', '可视猫眼', 'doorbell'],
    description: '超广角高清可视门铃面板，上嵌广角镜头、下置门铃背光圆键。',
    build: (ctx) => buildSensorOrNode(ctx, 'doorbell'),
  },
  {
    id: 'smart_lock_hardware',
    nameZh: '智能门锁入户门',
    nameEn: 'Smart Entry Door & Biometric Lock',
    category: 'mep',
    mountType: 'opening',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 980, depth: 90, height: 2150 },
    minSize: { width: 780, depth: 60, height: 1950 },
    maxSize: { width: 1200, depth: 180, height: 2450 },
    defaultElevationMm: 0,
    ignoreFloorCollision: true,
    tags: ['智能门锁', '智能门锁入户门', '入户门', '指纹锁', '人脸识别锁', 'smart-lock'],
    description: '全自动推拉式旗舰智能门锁与深胡桃/曜石装甲入户门、极窄建筑门套一体化落地组合资产。',
    build: ({ size, materials, showEdges }) => {
      return buildEntryDoorWithSmartLockAssembly({
        widthMm: size.width,
        heightMm: size.height,
        frameDepthMm: size.depth,
        casingDepthMm: Math.min(68, Math.max(46, size.depth - 22)),
        centerClosedLeafOnZ: true,
        zCenterMm: 0,
        hingeAt: 'start',
        swingSide: 'right',
        openAngleDeg: 0,
        targetOpenAngleDeg: 72,
        showEdges: showEdges !== false,
        materials,
      });
    },
  },
  {
    id: 'sensor_motion',
    nameZh: '人体存在传感器',
    nameEn: 'mmWave Presence Sensor',
    category: 'mep',
    mountType: 'ceiling',
    pivotY: 'top',
    pivotZ: 'center',
    defaultSize: { width: 58, depth: 58, height: 28 },
    minSize: { width: 38, depth: 38, height: 18 },
    maxSize: { width: 100, depth: 100, height: 60 },
    defaultElevationMm: 2480,
    ignoreFloorCollision: true,
    tags: ['人体传感器', '存在传感器', '毫米波', 'motion-sensor'],
    description: '顶装毫米波人体存在感应器模组。',
    build: (ctx) => buildSensorOrNode(ctx, 'ceiling_disc'),
  },
  {
    id: 'sensor_smoke',
    nameZh: '烟雾报警传感器',
    nameEn: 'Optical Smoke Sensor',
    category: 'mep',
    mountType: 'ceiling',
    pivotY: 'top',
    pivotZ: 'center',
    defaultSize: { width: 105, depth: 105, height: 34 },
    minSize: { width: 70, depth: 70, height: 22 },
    maxSize: { width: 150, depth: 150, height: 60 },
    ignoreFloorCollision: true,
    tags: ['烟感', '烟雾传感器', '消防', 'smoke-sensor'],
    description: '吸顶式光电火灾烟雾报警传感器圆盘。',
    build: (ctx) => buildSensorOrNode(ctx, 'ceiling_disc'),
  },
  {
    id: 'sensor_water',
    nameZh: '水浸漏水传感器',
    nameEn: 'Water Leak Sensor',
    category: 'mep',
    mountType: 'surface',
    pivotY: 'bottom',
    pivotZ: 'center',
    defaultSize: { width: 55, depth: 55, height: 18 },
    minSize: { width: 36, depth: 36, height: 12 },
    maxSize: { width: 90, depth: 90, height: 36 },
    defaultElevationMm: 15,
    ignoreFloorCollision: true,
    tags: ['水浸传感器', '漏水报警', 'water-sensor'],
    description: '贴地防水圆饼水浸漏水探测器，带双镀金探针边环。',
    build: (ctx) => buildSensorOrNode(ctx, 'floor_puck'),
  },
  {
    id: 'sensor_climate',
    nameZh: '温湿度传感器',
    nameEn: 'Temperature & Humidity Sensor',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 56, depth: 16, height: 56 },
    minSize: { width: 40, depth: 10, height: 40 },
    maxSize: { width: 90, depth: 28, height: 90 },
    defaultElevationMm: 1450,
    ignoreFloorCollision: true,
    tags: ['温湿度', '空气传感器', 'temp-sensor'],
    description: '极简墨水屏壁挂温湿度监测小方块。',
    build: (ctx) => buildSensorOrNode(ctx, 'wall_tile'),
  },
  {
    id: 'sensor_contact',
    nameZh: '门窗磁传感器',
    nameEn: 'Door/Window Contact Sensor',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 62, depth: 14, height: 22 },
    minSize: { width: 40, depth: 10, height: 14 },
    maxSize: { width: 96, depth: 24, height: 38 },
    defaultElevationMm: 2020,
    ignoreFloorCollision: true,
    tags: ['门磁', '窗磁', '开合传感器', 'contact-sensor'],
    description: '分体式超薄门窗开关状态磁力传感器。',
    build: (ctx) => buildSensorOrNode(ctx, 'contact'),
  },
  {
    id: 'smart_generic_node',
    nameZh: '智能通用设备节点',
    nameEn: 'Generic Smart Device Node',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 76, depth: 22, height: 76 },
    minSize: { width: 50, depth: 14, height: 50 },
    maxSize: { width: 120, depth: 40, height: 120 },
    defaultElevationMm: 1200,
    ignoreFloorCollision: true,
    tags: ['其他设备', '智能设备', 'other'],
    description: '通用标准化智能控制终端节点模型。',
    build: (ctx) => buildSensorOrNode(ctx, 'wall_tile'),
  },
  {
    id: 'ev_charger_wallbox',
    nameZh: '壁挂式 EV 智能充电桩',
    nameEn: 'Smart EV Wallbox Charger',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 260, depth: 120, height: 380 },
    minSize: { width: 200, depth: 90, height: 300 },
    maxSize: { width: 380, depth: 180, height: 520 },
    defaultElevationKey: 'mep.evChargerElevation',
    defaultElevationMm: 1350,
    ignoreFloorCollision: true,
    tags: ['充电桩', '家充', 'EV充电桩', '新能源汽车充电桩', 'wallbox', 'ev-charger', 'evse'],
    description:
      '纤薄壁挂式 7kW/11kW 交流智能充电桩，含曜石白/深灰磨砂主机、侧挂枪座、呼吸状态细光环与精确充电枪口锚点。',
    build: (ctx) => buildEvChargerWallbox(ctx),
  },
  {
    id: 'wall_boiler',
    nameZh: '壁挂采暖锅炉机组',
    nameEn: 'Wall-Mounted Condensing Boiler',
    category: 'mep',
    mountType: 'wall',
    pivotY: 'center',
    pivotZ: 'back',
    defaultSize: { width: 440, depth: 320, height: 740 },
    minSize: { width: 340, depth: 240, height: 580 },
    maxSize: { width: 600, depth: 420, height: 920 },
    defaultElevationMm: 1550,
    ignoreFloorCollision: true,
    tags: ['壁挂锅炉', '壁挂炉', '锅炉', '设备间', '采暖炉', 'wall boiler', 'boiler'],
    description: '独立设备间/锅炉间壁挂式冷凝采暖热水炉，含烤漆箱体、液晶控温窗、顶部同轴烟管与底部采暖分水铜管组。',
    build: (ctx) => buildApplianceFallback(ctx, 'wall_boiler'),
  },
];
