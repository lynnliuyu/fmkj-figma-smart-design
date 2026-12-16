import * as THREE from 'three';
import { addEmbeddedLedChannel, addFourLegs, clamp, makeBoxPart, makeCylinderPart, mm, type EmbeddedStripZone } from '../core/geometryUtils';
import { mergeGroupMeshesByMaterial } from '../core/meshMerge';
import type { AssetBuildContext, AssetCategory, AssetDefinition, DimensionsMm, MountType, PivotY, PivotZ, WhiteMaterialRole, WhiteModelMaterials } from '../core/types';
import { createCachedPalette, createMaterialPartBuilder, makeNamedStdMat, makeProceduralDataTex } from './builderPrimitives';

export type SizeTuple = readonly [number, number, number];
const toSize = ([width, depth, height]: SizeTuple): DimensionsMm => ({ width, depth, height });

export function defineAsset(
  id: string, nameZh: string, nameEn: string, category: AssetCategory,
  sizes: [SizeTuple, SizeTuple, SizeTuple], tags: string[], description: string, build: AssetDefinition['build'],
  opts: Partial<Pick<AssetDefinition, 'mountType' | 'pivotY' | 'pivotZ' | 'defaultElevationKey' | 'defaultElevationMm' | 'clearance' | 'ignoreFloorCollision'>> = {}
): AssetDefinition {
  const mountType: MountType = opts.mountType ?? 'floor';
  const pivotY: PivotY = opts.pivotY ?? (mountType === 'ceiling' ? 'top' : mountType === 'wall' ? 'center' : 'bottom');
  const pivotZ: PivotZ = opts.pivotZ ?? (mountType === 'ceiling' ? 'center' : 'back');
  return {
    id, nameZh, nameEn, category, mountType, pivotY, pivotZ,
    defaultSize: toSize(sizes[0]), minSize: toSize(sizes[1]), maxSize: toSize(sizes[2]),
    ...(opts.defaultElevationKey ? { defaultElevationKey: opts.defaultElevationKey } : {}),
    ...(opts.defaultElevationMm !== undefined ? { defaultElevationMm: opts.defaultElevationMm } : {}),
    ...(opts.clearance ? { clearance: opts.clearance } : {}),
    ...(opts.ignoreFloorCollision ? { ignoreFloorCollision: true } : {}),
    tags, description, build,
  };
}

export interface GlbFallbackHelpers {
  box: (w: number, h: number, d: number, x: number, y: number, z: number, role?: WhiteMaterialRole, opts?: { radiusMm?: number; subtleEdges?: boolean; edges?: boolean; exact?: boolean }) => THREE.Mesh;
  cyl: (rTop: number, rBot: number, h: number, x: number, y: number, z: number, role?: WhiteMaterialRole, opts?: { segs?: number; rotX?: number; rotY?: number; rotZ?: number; edges?: boolean; subtleEdges?: boolean; exact?: boolean }) => THREE.Mesh;
  led: (length: number, x: number, y: number, z: number, facing: 'down' | 'up' | 'front' | 'back', zone: EmbeddedStripZone, opts?: { channelWidthMm?: number; channelDepthMm?: number; vertical?: boolean; rotY?: number }) => void;
}

export function createFallbackHelpers(group: THREE.Group, materials: WhiteModelMaterials, showEdges?: boolean): GlbFallbackHelpers {
  const edges = showEdges !== false;
  return {
    box(w, h, d, x, y, z, role = 'furniture', opts) {
      const m = makeBoxPart({
        w: opts?.exact ? w : Math.max(4, w), h: opts?.exact ? h : Math.max(4, h), d: opts?.exact ? d : Math.max(4, d),
        x, y, z, role, materials, edges: opts?.edges ?? edges, subtleEdges: opts?.subtleEdges, radiusMm: opts?.radiusMm,
      });
      group.add(m);
      return m;
    },
    cyl(rTop, rBot, h, x, y, z, role = 'furniture', opts) {
      const m = makeCylinderPart({
        radiusTop: opts?.exact ? rTop : Math.max(2, rTop), radiusBottom: opts?.exact ? rBot : Math.max(2, rBot), height: opts?.exact ? h : Math.max(4, h),
        radialSegments: opts?.segs ?? 10, x, y, z, rotX: opts?.rotX, rotY: opts?.rotY, rotZ: opts?.rotZ, role, materials,
        edges: opts?.edges ?? edges, subtleEdges: opts?.subtleEdges,
      });
      group.add(m);
      return m;
    },
    led(length, x, y, z, facing, zone, opts) {
      addEmbeddedLedChannel(group, {
        length: Math.max(120, length), x, y, z, facing, vertical: opts?.vertical, rotY: opts?.rotY,
        channelWidthMm: opts?.channelWidthMm ?? 14, channelDepthMm: opts?.channelDepthMm ?? 8, zone, materials,
      });
    },
  };
}

export function buildSofaFallback(
  ctx: AssetBuildContext,
  opts: { pivotZ?: 'back' | 'center'; style?: 'linear' | 'l_shape' | 'armchair' | 'lounge'; fabricRole?: WhiteMaterialRole; legRole?: WhiteMaterialRole } = {}
): THREE.Group {
  const g = new THREE.Group(), { width: w, depth: d, height: h } = ctx.size;
  const hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  const z0 = opts.pivotZ === 'center' ? -d / 2 : 0, fabric = opts.fabricRole ?? 'sofaFabric', legRole = opts.legRole ?? 'metal';
  const style = opts.style ?? 'linear', legH = style === 'lounge' ? Math.min(180, h * 0.24) : Math.min(130, h * 0.16);
  const seatTop = Math.min(h * 0.56, Math.max(legH + 160, 420)), seatH = seatTop - legH;
  const backD = Math.min(200, d * 0.22), armW = style === 'lounge' ? Math.min(60, w * 0.08) : Math.min(160, w * 0.14);

  if (style === 'l_shape') {
    const side = ctx.params?.chaiseSide === 'left' ? -1 : 1, chaiseW = Math.max(700, Math.min(w * 0.42, 1050)), mainD = Math.max(760, d * 0.55);
    hlp.box(w, legH, mainD - 60, 0, legH * 0.5, z0 + mainD * 0.5, legRole, { subtleEdges: true });
    hlp.box(w - chaiseW, seatH, mainD, -side * chaiseW * 0.5, legH + seatH * 0.5, z0 + mainD * 0.5, fabric);
    hlp.box(chaiseW, seatH, d, side * (w - chaiseW) * 0.5, legH + seatH * 0.5, z0 + d * 0.5, fabric);
    hlp.box(w, h - seatTop, backD, 0, seatTop + (h - seatTop) * 0.5, z0 + backD * 0.5, fabric);
    for (const s of [-1, 1]) hlp.box(armW, h * 0.72 - legH, mainD, s * (w - armW) * 0.5, legH + (h * 0.72 - legH) * 0.5, z0 + mainD * 0.5, fabric);
    return g;
  }

  addFourLegs(g, w, d, legH, 28, Math.min(70, w * 0.1), ctx.materials, { zOrigin: opts.pivotZ === 'center' ? 'center' : 'back', role: legRole, round: true });
  hlp.box(w, seatH, d, 0, legH + seatH * 0.5, z0 + d * 0.5, fabric);
  const backH = Math.max(120, h - seatTop);
  hlp.box(w, backH, backD, 0, seatTop + backH * 0.5, z0 + backD * 0.5, fabric);
  if (style !== 'lounge') {
    const armH = Math.max(80, h * 0.74 - seatTop);
    for (const s of [-1, 1]) hlp.box(armW, armH, d - 20, s * (w - armW) * 0.5, seatTop + armH * 0.5, z0 + d * 0.5, fabric);
  }
  const n = style === 'armchair' || style === 'lounge' ? 1 : Math.max(2, Math.min(4, Math.round(w / 680)));
  const pw = Math.min(440, (w - armW * 2 - 40) / n);
  for (let i = 0; i < n; i++) {
    hlp.box(pw * 0.86, Math.min(backH * 0.85, 340), 110, (i - (n - 1) * 0.5) * pw, seatTop + Math.min(backH * 0.44, 170), z0 + backD + 62, 'sofaPillow');
  }
  return g;
}

export function buildBedFallback(ctx: AssetBuildContext, kind: 'double' | 'single'): THREE.Group {
  const g = new THREE.Group(), { width: w, depth: d, height: h } = ctx.size;
  const hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  const legH = 110, frameH = 190, mattH = 220, hbD = Math.min(180, d * 0.09), sleepD = d - hbD;
  addFourLegs(g, w, d, legH, 36, 95, ctx.materials, { zOrigin: 'back', role: 'woodWalnut', round: true });
  hlp.box(w, frameH, d, 0, legH + frameH * 0.5, d * 0.5, 'bedFrame');
  hlp.box(w, h - legH, hbD, 0, legH + (h - legH) * 0.5, hbD * 0.5, 'bedFrame', { radiusMm: 45 });
  hlp.box(w - 50, mattH, sleepD - 30, 0, legH + frameH + mattH * 0.5, hbD + sleepD * 0.5, 'bedLinens', { radiusMm: 42 });
  hlp.box(w - 40, 34, sleepD * 0.58, 0, legH + frameH + mattH + 17, d - sleepD * 0.29 - 15, kind === 'double' ? 'bedThrowMaster' : 'bedThrowGuest', { radiusMm: 14 });
  const pw = kind === 'double' ? Math.min(640, (w - 220) * 0.46) : Math.min(680, w - 260);
  for (const px of kind === 'double' ? [-pw * 0.54, pw * 0.54] : [0]) {
    hlp.box(pw, 120, 340, px, legH + frameH + mattH + 60, hbD + 210, 'sofaPillow', { radiusMm: 54 }).rotation.x = 0.12;
  }
  hlp.led(w - 140, 0, h - 18, 22, 'up', 'bed_headboard', { channelWidthMm: 16, channelDepthMm: 9 });
  for (const s of [-1, 1]) hlp.led(Math.max(320, h - legH - 120), s * (w * 0.5 - 28), legH + (h - legH) * 0.5, 22, 'front', 'bed_headboard', { vertical: true });
  hlp.led(w - 220, 0, legH - 4, d - 120, 'down', 'bed_headboard', { channelWidthMm: 16, channelDepthMm: 9 });
  return g;
}

export function buildTableFallback(
  ctx: AssetBuildContext,
  opts: { pivotZ?: 'back' | 'center'; shape?: 'rect' | 'round' | 'round_set' | 'island' | 'dressing'; topRole?: WhiteMaterialRole; legRole?: WhiteMaterialRole } = {}
): THREE.Group {
  const g = new THREE.Group(), { width: w, depth: d, height: h } = ctx.size;
  const hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  const z0 = opts.pivotZ === 'center' ? 0 : d * 0.5, topRole = opts.topRole ?? 'woodLight', legRole = opts.legRole ?? 'metal', shape = opts.shape ?? 'rect';

  if (shape === 'round' || shape === 'round_set') {
    const r = Math.min(w, d) * 0.5, topH = Math.min(46, Math.max(24, h * 0.08));
    const tables: Array<[number, number, number, number, WhiteMaterialRole, number]> = shape === 'round_set'
      ? [[r * 0.72, h, -w * 0.14, z0 - d * 0.06, topRole, 0.36], [r * 0.5, h * 0.78, w * 0.24, z0 + d * 0.16, 'stoneCounter', 0.36]]
      : [[r, h, 0, z0, topRole, 0.28]];
    for (const [rad, th, tx, tz, tr, lf] of tables) {
      hlp.cyl(rad, rad, topH, tx, th - topH * 0.5, tz, tr, { segs: 14 });
      hlp.cyl(rad * lf, rad * (lf + 0.08), th - topH, tx, (th - topH) * 0.5, tz, legRole);
    }
    return g;
  }
  if (shape === 'island') {
    const kickH = 95, topH = 42;
    hlp.box(w - 50, kickH, d - 60, 0, kickH * 0.5, z0, 'plinth');
    hlp.box(w - 20, h - kickH - topH, d - 40, 0, kickH + (h - kickH - topH) * 0.5, z0, 'cabinetKitchen');
    hlp.box(w, topH, d, 0, h - topH * 0.5, z0, 'stoneCounter');
    return g;
  }
  if (shape === 'dressing') {
    const deskH = Math.min(760, h * 0.62), apronH = 120, mirR = Math.min(250, (h - deskH) * 0.48);
    addFourLegs(g, w, d, deskH - apronH, 28, 45, ctx.materials, { zOrigin: opts.pivotZ ?? 'back', role: legRole, round: true });
    hlp.box(w, apronH, d, 0, deskH - apronH * 0.5, z0, topRole);
    hlp.cyl(mirR, mirR, 28, 0, deskH + mirR + 24, z0 - d * 0.38, 'glass', { segs: 14, rotX: Math.PI / 2 });
    return g;
  }
  const topH = Math.min(54, Math.max(28, h * 0.08));
  addFourLegs(g, w, d, h - topH, 32, Math.min(75, w * 0.1), ctx.materials, { zOrigin: opts.pivotZ ?? 'back', role: legRole, round: true });
  hlp.box(w, topH, d, 0, h - topH * 0.5, z0, topRole);
  return g;
}

export function buildChairFallback(
  ctx: AssetBuildContext,
  opts: { style: 'dining' | 'office' | 'stool' | 'bench'; pivotZ?: 'back' | 'center'; seatRole?: WhiteMaterialRole; legRole?: WhiteMaterialRole }
): THREE.Group {
  const g = new THREE.Group(), { width: w, depth: d, height: h } = ctx.size;
  const hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  const zOrigin = opts.pivotZ === 'back' ? 'back' : 'center', zCenter = zOrigin === 'back' ? d * 0.5 : 0;
  const seatRole = opts.seatRole ?? 'furnitureSoft', legRole = opts.legRole ?? 'metal';
  if (opts.style === 'bench') {
    const seatH = Math.min(120, h * 0.32);
    addFourLegs(g, w, d, h - seatH, 28, 50, ctx.materials, { zOrigin, role: legRole, round: true });
    hlp.box(w, seatH, d, 0, h - seatH * 0.5, zCenter, seatRole);
    return g;
  }
  const seatY = opts.style === 'stool' ? h * 0.8 : Math.min(460, h * 0.52), seatH = 56;
  if (opts.style === 'office') {
    hlp.cyl(Math.min(w, d) * 0.46, Math.min(w, d) * 0.46, 44, 0, 22, zCenter, legRole);
    hlp.cyl(24, 28, seatY - 44, 0, 44 + (seatY - 44) * 0.5, zCenter, legRole);
  } else addFourLegs(g, w * 0.9, d * 0.9, seatY - seatH * 0.5, 24, 34, ctx.materials, { zOrigin, role: legRole, round: true });
  hlp.box(w * 0.92, seatH, d * 0.88, 0, seatY, zCenter, seatRole);
  const backH = Math.max(80, h - seatY - seatH * 0.5);
  hlp.box(w * 0.88, backH, 48, 0, seatY + seatH * 0.5 + backH * 0.5, zCenter - d * 0.4, seatRole);
  return g;
}

const getWardrobePalette = createCachedPalette('cabinetWardrobe', () => ({
  oak: new THREE.MeshStandardMaterial({ color: 0x98826d, roughness: 0.56, emissive: 0x3b3025 }),
  cashmere: new THREE.MeshStandardMaterial({ color: 0xe3dbce, roughness: 0.63, emissive: 0x6d6861 }),
}));

export function buildCabinetFallback(
  ctx: AssetBuildContext,
  opts: {
    pivotZ?: 'back' | 'center'; bodyRole?: WhiteMaterialRole; front?: 'wardrobe' | 'drawers' | 'shelves';
    topRole?: WhiteMaterialRole; kickH?: number; lCorner?: boolean; showcaseOnlyLeds?: boolean;
    leds?: Array<{ zone: EmbeddedStripZone; facing: 'down' | 'up' | 'front' | 'back'; yFrac: number; zFrac: number; xFrac?: number; vertical?: boolean }>;
  } = {}
): THREE.Group {
  const g = new THREE.Group(), { width: w, depth: d, height: h } = ctx.size;
  const hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  const isCenteredZ = opts.pivotZ === 'center', zCenter = isCenteredZ ? 0 : d * 0.5, bodyRole = opts.bodyRole ?? 'cabinet';
  const kickH = Math.min(opts.kickH ?? 90, h * 0.2), topH = opts.topRole ? Math.min(36, h * 0.08) : 0;
  const bodyH = Math.max(40, h - kickH - topH), isShowcase = Boolean(ctx.params?.showcase);

  if (opts.front === 'wardrobe') {
    const { oak, cashmere } = getWardrobePalette(ctx.materials);
    const side = opts.lCorner && ctx.params?.wingSide === 'left' ? -1 : 1;
    const returnWidth = opts.lCorner ? (w * 552) / 1400 : 0, front = opts.lCorner ? (d * 552) / 1400 : d;
    const height = bodyH - 30, middle = kickH + height / 2;
    const displayWidth = opts.lCorner ? w * 0.28 : w * 0.22;
    const displayX = opts.lCorner ? (side * (displayWidth - w)) / 2 : (w - displayWidth) / 2;
    const part = (mesh: THREE.Mesh, mat: THREE.Material) => { mesh.material = mat; mesh.userData.isDynamicPart = true; };
    part(hlp.box(w - 40, kickH, front - 60, 0, kickH / 2, front / 2 - 20), ctx.materials.get('plinth'));
    part(hlp.box(w, bodyH, front - 24, 0, kickH + bodyH / 2, (front - 24) / 2), oak);
    part(hlp.box(displayWidth - 4, height, 18, displayX, middle, front - 12), ctx.materials.get('glass'));
    const doors = (wing: boolean, count: number, span: number) => {
      const pitch = span / count;
      for (let i = 0; i < count; i++) {
        const off = (i + 0.5) * pitch, cx = wing ? w / 2 - returnWidth : -w / 2 + (opts.lCorner ? displayWidth : 0) + off;
        const cz = wing ? front + off : front, grip = (count > 1 && i % 2 === 0 ? 1 : -1) * (pitch / 2 - 25);
        part(hlp.box(wing ? 20 : pitch - 4, height, wing ? pitch - 4 : 20, side * (cx + (wing ? 14 : 0)), middle, cz - (wing ? 0 : 14)), cashmere);
        part(hlp.box(wing ? 4 : 10, height * 0.49, wing ? 10 : 4, side * (cx + (wing ? 2 : grip)), kickH + height * 0.43, cz + (wing ? grip : -2), 'lightingMetal', { edges: false }), ctx.materials.get('lightingMetal'));
      }
    };
    doors(false, opts.lCorner ? 1 : 4, w - returnWidth - displayWidth);
    if (opts.lCorner) {
      const wc = (side * (w - returnWidth)) / 2, wd = d - front;
      part(hlp.box(returnWidth - 60, kickH, wd, wc, kickH / 2, front + wd / 2), ctx.materials.get('plinth'));
      part(hlp.box(returnWidth - 24, bodyH, wd, wc + side * 12, kickH + bodyH / 2, front + wd / 2), oak);
      doors(true, 2, wd);
    }
  } else {
    if (kickH > 0) hlp.box(w - 32, kickH, Math.max(20, d - 28), 0, kickH * 0.5, zCenter, 'plinth');
    const inset = opts.front === 'shelves' ? d - 16 : opts.front ? 18 : 0, front = zCenter + d / 2;
    const bodyMesh = hlp.box(w, bodyH, d - inset, 0, kickH + bodyH * 0.5, zCenter - inset / 2, bodyRole);
    if (opts.front === 'shelves') {
      for (const x of [-1, 1]) hlp.box(18, bodyH, inset, x * (w / 2 - 9), kickH + bodyH / 2, front - inset / 2, bodyRole);
      for (let i = 0; i <= 5; i++) hlp.box(w - 36, 20, inset, 0, kickH + 10 + (i * (bodyH - 20)) / 5, front - inset / 2, bodyRole);
    } else if (opts.front === 'drawers') {
      for (const dy of [0.25, 0.75]) {
        const y = kickH + dy * bodyH;
        hlp.box(w - 10, bodyH / 2 - 6, inset, 0, y, front - inset / 2, bodyRole, { radiusMm: 7 });
        hlp.box(w * 0.25, 8, 7, 0, y + bodyH * 0.14, front, 'lightingMetal', { radiusMm: 3, edges: false });
      }
    }
    if (isShowcase) bodyMesh.userData.isShowcaseFrame = true;
    if (opts.topRole && topH > 0) hlp.box(w, topH, d, 0, h - topH * 0.5, zCenter, opts.topRole);
  }
  if (!opts.showcaseOnlyLeds || isShowcase) {
    for (const l of opts.leds ?? []) {
      hlp.led(l.vertical ? Math.max(200, h - kickH - 120) : Math.max(140, w - 48), (l.xFrac ?? 0) * w, Math.max(10, Math.min(h - 6, h * l.yFrac)), isCenteredZ ? (l.zFrac - 0.5) * d : d * l.zFrac, l.facing, l.zone, { vertical: l.vertical });
    }
  }
  return g;
}

export function buildPlantFallback(ctx: AssetBuildContext, potRole: WhiteMaterialRole = 'sanitaryCeramic'): THREE.Group {
  const g = new THREE.Group(), { width: w, depth: d, height: h } = ctx.size;
  const hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  const r = Math.min(w, d) * 0.5, potH = Math.min(h * 0.34, 420), trunkH = h * 0.32, canopyR = Math.max(60, Math.min(r * 0.85, (h - potH) * 0.42));
  hlp.cyl(r * 0.52, r * 0.38, potH, 0, potH * 0.5, 0, potRole);
  hlp.cyl(r * 0.08, r * 0.11, trunkH, 0, potH + trunkH * 0.45, 0, 'woodWalnut');
  const canopy = new THREE.Mesh(new THREE.DodecahedronGeometry(mm(canopyR), 1), ctx.materials.get('plant'));
  canopy.position.set(0, mm(h - canopyR), 0); canopy.scale.set(1, 0.92, 1); canopy.castShadow = canopy.receiveShadow = true;
  g.add(canopy);
  return g;
}

export function buildApplianceFallback(
  ctx: AssetBuildContext,
  kind: 'tv_wall' | 'washer_dryer' | 'air_purifier' | 'range_hood' | 'fridge_double' | 'toilet_standard' | 'shower_set' | 'floor_lamp' | 'ac_wall_indoor' | 'smart_camera' | 'wall_boiler'
): THREE.Group {
  const g = new THREE.Group(), { width: w, depth: d, height: h } = ctx.size, hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  switch (kind) {
    case 'tv_wall':
      hlp.box(w, h, Math.max(18, d * 0.65), 0, 0, d * 0.5, 'device'); hlp.box(w - 24, h - 24, 4, 0, 0, d - 5, 'deviceAccent', { edges: false }); break;
    case 'washer_dryer':
      hlp.box(w, h, d, 0, h * 0.5, d * 0.5, 'applianceMist'); hlp.cyl(Math.min(w, h) * 0.3, Math.min(w, h) * 0.3, 28, 0, h * 0.54, d - 6, 'glass', { rotX: Math.PI / 2, segs: 14 }); break;
    case 'air_purifier':
      hlp.cyl(w * 0.48, w * 0.5, h, 0, h * 0.5, 0, 'applianceMist', { segs: 14 }); hlp.cyl(w * 0.44, w * 0.44, 14, 0, h - 7, 0, 'metal', { segs: 14 }); break;
    case 'range_hood':
      hlp.box(w, h * 0.42, d, 0, h * 0.21, d * 0.5, 'applianceGunmetal'); hlp.box(w * 0.42, h * 0.58, d * 0.55, 0, h * 0.71, d * 0.28, 'applianceGunmetal'); break;
    case 'fridge_double':
      hlp.box(w, h, d - 28, 0, h * 0.5, (d - 28) * 0.5, 'fridgeBody');
      for (const s of [-1, 1]) hlp.box(w * 0.49, h - 18, 24, s * w * 0.252, h * 0.5, d - 12, 'fridgeBody');
      hlp.box(12, h * 0.52, 10, 0, h * 0.52, d - 2, 'fridgeTrim', { edges: false }); break;
    case 'toilet_standard':
      hlp.box(w * 0.92, h * 0.95, d * 0.3, 0, h * 0.475, d * 0.15, 'sanitaryCeramic'); hlp.cyl(w * 0.44, w * 0.36, h * 0.54, 0, h * 0.27, d * 0.62, 'sanitaryCeramic', { segs: 12 }); break;
    case 'shower_set':
      hlp.cyl(14, 14, h * 0.92, 0, h * 0.46, 55, 'sanitaryMetal'); hlp.box(w * 0.62, 42, 65, 0, h * 0.32, 42, 'sanitaryMetal'); hlp.cyl(w * 0.36, w * 0.36, 18, 0, h - 14, d * 0.62, 'sanitaryMetal', { segs: 12 }); break;
    case 'floor_lamp': {
      const r = Math.min(w, d) * 0.5;
      hlp.cyl(r * 0.65, r * 0.7, 26, 0, 13, 0, 'lightingMetal', { segs: 12 });
      hlp.cyl(12, 12, h - 260, 0, (h - 260) * 0.5 + 26, 0, 'lightingMetal');
      hlp.cyl(r * 0.62, r * 0.95, 240, 0, h - 120, 0, 'lightingDiffuser', { segs: 14 }); break;
    }
    case 'ac_wall_indoor':
      hlp.box(w, h, d, 0, h * 0.5, d * 0.5, 'applianceMist', { radiusMm: 14 }); hlp.box(w - 60, 22, 10, 0, h * 0.16, d - 5, 'applianceGunmetal', { edges: false }); break;
    case 'smart_camera':
      hlp.cyl(w * 0.4, w * 0.46, h * 0.35, 0, -h * 0.175, d * 0.5, 'mep', { segs: 10 }); hlp.cyl(w * 0.34, w * 0.34, h * 0.55, 0, -h * 0.62, d * 0.5, 'device', { segs: 10 }); break;
    case 'wall_boiler':
      hlp.box(w, h, d, 0, 0, d * 0.5, 'applianceMist', { radiusMm: 10 }); hlp.box(w * 0.34, h * 0.12, 8, 0, -h * 0.24, d - 4, 'deviceAccent', { edges: false }); break;
  }
  return g;
}

const getPantryPalette = createCachedPalette('cabinet', () => {
  const oakTex = makeProceduralDataTex(128, 64, 2, 1, (col, row, u, v) => {
    const band = Math.sin(v * 5) * 9 + Math.sin(v * 13 + 0.8) * 5;
    const wave = Math.sin(u * 2 + Math.sin(v * 3) * 0.65) * 6 + Math.cos(u * 7 + v * 2) * 3;
    const luma = clamp(Math.round(224 + band + wave + (((row * 37 + col * 17) % 11) - 5) * 0.65), 188, 250);
    return [luma, Math.round(luma * 0.96), Math.round(luma * 0.9)];
  });
  return {
    charcoal: makeNamedStdMat('Pantry_MatteCharcoal', { color: 0x262a31, roughness: 0.42, metalness: 0.56 }),
    oak: makeNamedStdMat('Pantry_WarmOak', { color: 0xc2a17b, roughness: 0.52, metalness: 0.02, map: oakTex, bumpMap: oakTex, bumpScale: 0.0012 }),
    door: makeNamedStdMat('Pantry_CashmereDoor', { color: 0xdad3c7, roughness: 0.56, metalness: 0.02 }),
    bin: makeNamedStdMat('Pantry_WovenBin', { color: 0x8f877b, roughness: 0.78, metalness: 0.02 }),
    jar: makeNamedStdMat('Pantry_CeramicJar', { color: 0xd2cdc3, roughness: 0.24, metalness: 0.08 }),
    brass: makeNamedStdMat('Pantry_BrassAccent', { color: 0xc4ab84, roughness: 0.3, metalness: 0.76 }),
    oakTex,
  };
});

export function buildPantryShelving(ctx: AssetBuildContext): THREE.Group {
  const g = new THREE.Group(); g.name = 'pantry_shelving_root';
  const { width: w, depth: d, height: h } = ctx.size, pal = getPantryPalette(ctx.materials), studio = ctx.params?.assetLabDetail === true;
  const hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  const { addBox, addCyl } = createMaterialPartBuilder(g, ctx.materials, 'cabinet', { studio });
  const cyl = (rt: number, rb: number, ch: number, x: number, y: number, z: number, mat: THREE.Material, segs = studio ? 16 : 10) => addCyl(rt, rb, ch, x, y, z, mat, { segs });

  const postT = clamp(Math.min(w, d) * 0.036, 20, 26), bays = w >= 1680 ? 3 : w >= 920 ? 2 : 1, footH = 12;
  const toeH = clamp(h * 0.036, 52, 82), counterT = clamp(h * 0.012, 22, 28), lowerTopY = clamp(h * 0.31, 440, 740);
  const upperBotY = Math.max(lowerTopY + 520, h - clamp(h * 0.195, 290, 450)), actualUpperH = Math.max(180, h - upperBotY);
  const innerW = Math.max(120, w - postT * 2), baySpan = (w - postT) / bays, backT = 10, backZ = 6;

  for (let i = 0; i <= bays; i++) {
    const px = -w * 0.5 + postT * 0.5 + i * baySpan;
    for (const pz of [postT * 0.5, d - postT * 0.5]) {
      cyl(postT * 0.44, postT * 0.48, footH, px, footH * 0.5, pz, pal.charcoal, 10);
      addBox(postT, h - footH, postT, px, footH + (h - footH) * 0.5, pz, pal.charcoal, 2);
    }
    for (const ty of [toeH - 10, lowerTopY - counterT - 8, upperBotY + 10, h - postT * 0.5]) addBox(postT * 0.72, 16, Math.max(20, d - postT * 2), px, ty, d * 0.5, pal.charcoal);
  }
  const plinthD = Math.max(80, d - 52);
  addBox(innerW - 8, Math.max(20, toeH - footH), plinthD, 0, footH + (toeH - footH) * 0.5, plinthD * 0.5 + 10, pal.charcoal);
  for (const bz of [postT * 0.5, d - postT * 0.5]) addBox(innerW, postT * 0.78, postT * 0.78, 0, h - postT * 0.39, bz, pal.charcoal);

  const lowerCarcassH = Math.max(160, lowerTopY - counterT - toeH), doorT = 18, lowerCarcassD = Math.max(120, d - doorT - 12);
  addBox(innerW, lowerCarcassH, lowerCarcassD, 0, toeH + lowerCarcassH * 0.5, lowerCarcassD * 0.5 + 4, pal.charcoal);
  const doorCount = w >= 1680 ? 4 : w >= 720 ? 2 : 1, doorGap = 4, totalDoorsW = innerW - 6;
  const singleDoorW = (totalDoorsW - doorGap * (doorCount - 1)) / doorCount, lowerDoorH = Math.max(120, lowerCarcassH - 24), doorFrontZ = d - doorT * 0.5 - 3;
  const upperCarcassH = Math.max(140, actualUpperH - postT), upperCarcassD = Math.max(120, d - doorT - 10), upperDoorH = Math.max(120, upperCarcassH - 10);
  addBox(innerW, upperCarcassH, upperCarcassD, 0, upperBotY + upperCarcassH * 0.5, upperCarcassD * 0.5 + 4, pal.charcoal);
  for (let i = 0; i < doorCount; i++) {
    const dx = -totalDoorsW * 0.5 + singleDoorW * 0.5 + i * (singleDoorW + doorGap);
    addBox(singleDoorW, lowerDoorH, doorT, dx, toeH + 2 + lowerDoorH * 0.5, doorFrontZ, pal.door, 2.5);
    addBox(clamp(singleDoorW * 0.32, 70, 145), 7, 10, dx, toeH + lowerDoorH - 18, d - 4, pal.brass, 2);
    addBox(singleDoorW, upperDoorH, doorT, dx, upperBotY + 6 + upperDoorH * 0.5, doorFrontZ, pal.door, 2.5);
    addBox(clamp(singleDoorW * 0.28, 60, 130), 6, 8, dx, upperBotY + 24, d - 4, pal.brass, 2);
  }
  const counterD = Math.max(120, d - 12);
  addBox(innerW, counterT, counterD, 0, lowerTopY - counterT * 0.5, counterD * 0.5 + 8, pal.oak, 2.5);
  if (innerW >= 240) hlp.led(Math.max(160, innerW - 44), 0, upperBotY - 3, Math.min(d - 42, d * 0.45), 'down', 'cabinet_under');

  const openH = Math.max(360, upperBotY - lowerTopY);
  addBox(innerW, openH + 10, backT, 0, lowerTopY + openH * 0.5, backZ, pal.oak);
  for (let i = 1; i < bays; i++) addBox(postT * 0.72, openH, 14, -w * 0.5 + postT * 0.5 + i * baySpan, lowerTopY + openH * 0.5, backZ + 6, pal.charcoal);

  const shelfLevels = openH >= 860 ? 3 : 2, shelfT = clamp(h * 0.011, 20, 24), tierPitch = openH / (shelfLevels + 1);
  const shelfD = Math.max(120, d - postT - 18), shelfZ = backZ + backT * 0.5 + shelfD * 0.5 + 2, shelfTopYs = [lowerTopY];
  for (let s = 1; s <= shelfLevels; s++) {
    const sy = lowerTopY + s * tierPitch, railY = sy - shelfT * 0.5 - 7;
    for (const rz of [postT * 0.5 + 8, d - postT * 0.5 - 8]) addBox(innerW, 14, 14, 0, railY, rz, pal.charcoal);
    for (let i = 0; i <= bays; i++) addBox(postT * 0.65, 14, Math.max(20, d - postT * 2), -w * 0.5 + postT * 0.5 + i * baySpan, railY, d * 0.5, pal.charcoal);
    addBox(innerW, shelfT, shelfD, 0, sy, shelfZ, pal.oak, 2.5);
    shelfTopYs.push(sy + shelfT * 0.5);
  }

  const clearTierH = Math.max(140, tierPitch - shelfT - 26), propD = Math.max(90, Math.min(shelfD - 42, d * 0.68)), propZ = shelfZ + 6;
  const addBin = (cx: number, baseY: number, bw: number, bh: number, bd: number) => {
    if (bw < 90 || bh < 65 || bd < 80) return;
    addBox(bw, bh, bd, cx, baseY + bh * 0.5, propZ, pal.bin, 6);
    addBox(bw - 12, 6, bd - 12, cx, baseY + bh + 2, propZ, pal.oak, 2);
    addBox(clamp(bw * 0.34, 34, 72), 14, 6, cx, baseY + bh * 0.66, propZ + bd * 0.5 - 1, pal.charcoal, 2);
  };
  const addCanisters = (cx: number, baseY: number, spanW: number, maxH: number) => {
    if (spanW < 110 || maxH < 100) return;
    const rL = clamp(Math.min(spanW * 0.14, propD * 0.22), 26, 46), hL = clamp(maxH * 0.64, 110, 210);
    const rM = rL * 0.82, hM = hL * 0.74, rS = rL * 0.66, hS = hL * 0.54, stepX = Math.min(spanW * 0.29, rL * 2.35);
    cyl(rL, rL * 0.96, hL, cx - stepX * 0.85, baseY + hL * 0.5, propZ - 14, pal.jar);
    cyl(rL * 0.92, rL * 0.95, 16, cx - stepX * 0.85, baseY + hL + 8, propZ - 14, pal.oak);
    cyl(rM * 0.92, rM, hM * 0.78, cx + stepX * 0.1, baseY + hM * 0.39, propZ + 12, pal.jar);
    cyl(rM * 0.42, rM * 0.52, hM * 0.22, cx + stepX * 0.1, baseY + hM * 0.89, propZ + 12, pal.brass);
    if (spanW >= 220) {
      cyl(rS, rS, hS, cx + stepX * 0.98, baseY + hS * 0.5, propZ - 6, pal.jar);
      cyl(rS * 0.94, rS * 0.94, 12, cx + stepX * 0.98, baseY + hS + 6, propZ - 6, pal.oak);
    }
  };
  const bayInnerW = baySpan - postT - 28;
  shelfTopYs.forEach((baseY, tierIdx) => {
    for (let b = 0; b < bays; b++) {
      const cx = -w * 0.5 + postT * 0.5 + (b + 0.5) * baySpan, pat = (tierIdx + b) % 3;
      if (pat === 0) {
        const cnt = bayInnerW >= 420 ? 2 : 1, bw = Math.min(280, (bayInnerW - 24 * (cnt - 1)) / cnt), bh = clamp(clearTierH * 0.56, 110, 185);
        for (let k = 0; k < cnt; k++) addBin(cnt === 1 ? cx : cx + (k === 0 ? -1 : 1) * (bw * 0.5 + 12), baseY, bw, bh, propD * 0.9);
      } else if (pat === 1) addCanisters(cx, baseY, bayInnerW * 0.86, clearTierH);
      else if (bayInnerW >= 360) {
        addBin(cx - bayInnerW * 0.24, baseY, Math.min(230, bayInnerW * 0.46), clamp(clearTierH * 0.48, 95, 165), propD * 0.86);
        addCanisters(cx + bayInnerW * 0.23, baseY, bayInnerW * 0.44, clearTierH);
      } else addBin(cx, baseY, Math.min(240, bayInnerW * 0.82), clamp(clearTierH * 0.5, 95, 165), propD * 0.86);
    }
  });

  mergeGroupMeshesByMaterial(g, { keepPredicate: (m) => Boolean(m.userData.isEmbeddedLightStrip || m.userData.isEmbeddedLightHousing) });
  return g;
}
