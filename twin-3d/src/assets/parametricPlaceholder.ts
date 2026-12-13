import * as THREE from 'three';
import {
  addEmbeddedLedChannel,
  addFourLegs,
  makeBoxPart,
  makeCylinderPart,
  mm,
  type EmbeddedStripZone,
} from '../core/geometryUtils';
import type {
  AssetBuildContext,
  AssetCategory,
  AssetDefinition,
  DimensionsMm,
  MountType,
  PivotY,
  PivotZ,
  WhiteMaterialRole,
  WhiteModelMaterials,
} from '../core/types';

export type SizeTuple = readonly [number, number, number];
const toSize = ([width, depth, height]: SizeTuple): DimensionsMm => ({ width, depth, height });

export function defineAsset(
  id: string,
  nameZh: string,
  nameEn: string,
  category: AssetCategory,
  sizes: [SizeTuple, SizeTuple, SizeTuple],
  tags: string[],
  description: string,
  build: AssetDefinition['build'],
  opts: Partial<
    Pick<
      AssetDefinition,
      'mountType' | 'pivotY' | 'pivotZ' | 'defaultElevationKey' | 'defaultElevationMm' | 'clearance' | 'ignoreFloorCollision'
    >
  > = {}
): AssetDefinition {
  const mountType: MountType = opts.mountType ?? 'floor';
  const pivotY: PivotY = opts.pivotY ?? (mountType === 'ceiling' ? 'top' : mountType === 'wall' ? 'center' : 'bottom');
  const pivotZ: PivotZ = opts.pivotZ ?? (mountType === 'ceiling' ? 'center' : 'back');
  return {
    id, nameZh, nameEn, category, mountType, pivotY, pivotZ,
    defaultSize: toSize(sizes[0]),
    minSize: toSize(sizes[1]),
    maxSize: toSize(sizes[2]),
    ...(opts.defaultElevationKey ? { defaultElevationKey: opts.defaultElevationKey } : {}),
    ...(opts.defaultElevationMm !== undefined ? { defaultElevationMm: opts.defaultElevationMm } : {}),
    ...(opts.clearance ? { clearance: opts.clearance } : {}),
    ...(opts.ignoreFloorCollision ? { ignoreFloorCollision: true } : {}),
    tags, description, build,
  };
}

export interface GlbFallbackHelpers {
  box: (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    role?: WhiteMaterialRole,
    opts?: { radiusMm?: number; subtleEdges?: boolean; edges?: boolean; exact?: boolean }
  ) => THREE.Mesh;
  cyl: (
    rTop: number,
    rBot: number,
    h: number,
    x: number,
    y: number,
    z: number,
    role?: WhiteMaterialRole,
    opts?: { segs?: number; rotX?: number; rotY?: number; rotZ?: number; edges?: boolean; subtleEdges?: boolean; exact?: boolean }
  ) => THREE.Mesh;
  led: (
    length: number,
    x: number,
    y: number,
    z: number,
    facing: 'down' | 'up' | 'front' | 'back',
    zone: EmbeddedStripZone,
    opts?: { channelWidthMm?: number; channelDepthMm?: number; vertical?: boolean; rotY?: number }
  ) => void;
}

export function createFallbackHelpers(
  group: THREE.Group,
  materials: WhiteModelMaterials,
  showEdges?: boolean
): GlbFallbackHelpers {
  const edges = showEdges !== false;
  return {
    box(w, h, d, x, y, z, role = 'furniture', opts) {
      const m = makeBoxPart({
        w: opts?.exact ? w : Math.max(4, w),
        h: opts?.exact ? h : Math.max(4, h),
        d: opts?.exact ? d : Math.max(4, d),
        x, y, z, role, materials,
        edges: opts?.edges ?? edges,
        subtleEdges: opts?.subtleEdges,
        radiusMm: opts?.radiusMm,
      });
      group.add(m);
      return m;
    },
    cyl(rTop, rBot, h, x, y, z, role = 'furniture', opts) {
      const m = makeCylinderPart({
        radiusTop: opts?.exact ? rTop : Math.max(2, rTop),
        radiusBottom: opts?.exact ? rBot : Math.max(2, rBot),
        height: opts?.exact ? h : Math.max(4, h),
        radialSegments: opts?.segs ?? 10,
        x, y, z, rotX: opts?.rotX, rotY: opts?.rotY, rotZ: opts?.rotZ, role, materials,
        edges: opts?.edges ?? edges,
        subtleEdges: opts?.subtleEdges,
      });
      group.add(m);
      return m;
    },
    led(length, x, y, z, facing, zone, opts) {
      addEmbeddedLedChannel(group, {
        length: Math.max(120, length),
        x,
        y,
        z,
        facing,
        vertical: opts?.vertical,
        rotY: opts?.rotY,
        channelWidthMm: opts?.channelWidthMm ?? 14,
        channelDepthMm: opts?.channelDepthMm ?? 8,
        zone,
        materials,
      });
    },
  };
}

/** 通用沙发/扶手椅/露台躺椅参数化占位体（覆盖 6 件 GLB 精模兜底） */
export function buildSofaFallback(
  ctx: AssetBuildContext,
  opts: {
    pivotZ?: 'back' | 'center';
    style?: 'linear' | 'l_shape' | 'armchair' | 'lounge';
    fabricRole?: WhiteMaterialRole;
    legRole?: WhiteMaterialRole;
  } = {}
): THREE.Group {
  const g = new THREE.Group();
  const { width: w, depth: d, height: h } = ctx.size;
  const hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  const z0 = opts.pivotZ === 'center' ? -d / 2 : 0;
  const fabric = opts.fabricRole ?? 'sofaFabric';
  const legRole = opts.legRole ?? 'metal';
  const style = opts.style ?? 'linear';
  const legH = style === 'lounge' ? Math.min(180, h * 0.24) : Math.min(130, h * 0.16);
  const seatTop = Math.min(h * 0.56, Math.max(legH + 160, 420));
  const seatH = seatTop - legH;
  const backD = Math.min(200, d * 0.22);
  const armW = style === 'lounge' ? Math.min(60, w * 0.08) : Math.min(160, w * 0.14);

  if (style === 'l_shape') {
    const chaiseSide = ctx.params?.chaiseSide === 'left' ? -1 : 1;
    const chaiseW = Math.max(700, Math.min(w * 0.42, 1050));
    const mainD = Math.max(760, d * 0.55);
    const mainW = w - chaiseW;
    const mainX = -chaiseSide * (chaiseW * 0.5);
    const chaiseX = chaiseSide * (w * 0.5 - chaiseW * 0.5);
    hlp.box(w, legH, mainD - 60, 0, legH * 0.5, z0 + mainD * 0.5, legRole, { subtleEdges: true });
    hlp.box(mainW, seatH, mainD, mainX, legH + seatH * 0.5, z0 + mainD * 0.5, fabric);
    hlp.box(chaiseW, seatH, d, chaiseX, legH + seatH * 0.5, z0 + d * 0.5, fabric);
    hlp.box(w, h - seatTop, backD, 0, seatTop + (h - seatTop) * 0.5, z0 + backD * 0.5, fabric);
    hlp.box(armW, h * 0.72 - legH, mainD, -w * 0.5 + armW * 0.5, legH + (h * 0.72 - legH) * 0.5, z0 + mainD * 0.5, fabric);
    hlp.box(armW, h * 0.72 - legH, mainD, w * 0.5 - armW * 0.5, legH + (h * 0.72 - legH) * 0.5, z0 + mainD * 0.5, fabric);
    return g;
  }

  const zOrigin = opts.pivotZ === 'center' ? 'center' : 'back';
  addFourLegs(g, w, d, legH, 28, Math.min(70, w * 0.1), ctx.materials, { zOrigin, role: legRole, round: true });
  hlp.box(w, seatH, d, 0, legH + seatH * 0.5, z0 + d * 0.5, fabric);
  const backH = Math.max(120, h - seatTop);
  hlp.box(w, backH, backD, 0, seatTop + backH * 0.5, z0 + backD * 0.5, fabric);
  if (style !== 'lounge') {
    const armH = Math.max(80, h * 0.74 - seatTop);
    hlp.box(armW, armH, d - 20, -w * 0.5 + armW * 0.5, seatTop + armH * 0.5, z0 + d * 0.5, fabric);
    hlp.box(armW, armH, d - 20, w * 0.5 - armW * 0.5, seatTop + armH * 0.5, z0 + d * 0.5, fabric);
  }
  const pillowCount = style === 'armchair' || style === 'lounge' ? 1 : Math.max(2, Math.min(4, Math.round(w / 680)));
  const pw = Math.min(440, (w - armW * 2 - 40) / pillowCount);
  for (let i = 0; i < pillowCount; i++) {
    const px = pillowCount === 1 ? 0 : -((pillowCount - 1) * pw) * 0.5 + i * pw;
    hlp.box(pw * 0.86, Math.min(backH * 0.85, 340), 110, px, seatTop + Math.min(backH * 0.44, 170), z0 + backD + 62, 'sofaPillow');
  }
  return g;
}

/** 通用床具参数化占位体（覆盖 4 款分房床型 GLB 兜底，含床头/床底内嵌灯槽） */
export function buildBedFallback(ctx: AssetBuildContext, kind: 'double' | 'single'): THREE.Group {
  const g = new THREE.Group();
  const { width: w, depth: d, height: h } = ctx.size;
  const hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  const legH = 110;
  const frameH = 190;
  const mattH = 220;
  const hbD = Math.min(180, d * 0.09);
  const sleepD = d - hbD;
  const throwRole: WhiteMaterialRole = kind === 'double' ? 'bedThrowMaster' : 'bedThrowGuest';

  addFourLegs(g, w, d, legH, 36, 95, ctx.materials, { zOrigin: 'back', role: 'woodWalnut', round: true });
  hlp.box(w, frameH, d, 0, legH + frameH * 0.5, d * 0.5, 'bedFrame');
  hlp.box(w, h - legH, hbD, 0, legH + (h - legH) * 0.5, hbD * 0.5, 'bedFrame', { radiusMm: 45 });
  hlp.box(w - 50, mattH, sleepD - 30, 0, legH + frameH + mattH * 0.5, hbD + sleepD * 0.5, 'bedLinens', { radiusMm: 42 });
  hlp.box(w - 40, 34, sleepD * 0.58, 0, legH + frameH + mattH + 17, d - sleepD * 0.29 - 15, throwRole, { radiusMm: 14 });
  const pillows = kind === 'double' ? 2 : 1;
  const pw = kind === 'double' ? Math.min(640, (w - 220) * 0.46) : Math.min(680, w - 260);
  for (let i = 0; i < pillows; i++) {
    const px = pillows === 1 ? 0 : (i === 0 ? -1 : 1) * (pw * 0.54);
    hlp.box(pw, 120, 340, px, legH + frameH + mattH + 60, hbD + 210, 'sofaPillow', { radiusMm: 54 }).rotation.x = 0.12;
  }
  hlp.led(w - 140, 0, h - 18, 22, 'up', 'bed_headboard', { channelWidthMm: 16, channelDepthMm: 9 });
  hlp.led(Math.max(320, h - legH - 120), -w * 0.5 + 28, legH + (h - legH) * 0.5, 22, 'front', 'bed_headboard', { vertical: true });
  hlp.led(Math.max(320, h - legH - 120), w * 0.5 - 28, legH + (h - legH) * 0.5, 22, 'front', 'bed_headboard', { vertical: true });
  hlp.led(w - 220, 0, legH - 4, d - 120, 'down', 'bed_headboard', { channelWidthMm: 16, channelDepthMm: 9 });
  return g;
}

/** 通用桌类/中岛/书桌/梳妆台参数化占位体（覆盖 11 件 GLB 精模兜底） */
export function buildTableFallback(
  ctx: AssetBuildContext,
  opts: {
    pivotZ?: 'back' | 'center';
    shape?: 'rect' | 'round' | 'round_set' | 'island' | 'dressing';
    topRole?: WhiteMaterialRole;
    legRole?: WhiteMaterialRole;
  } = {}
): THREE.Group {
  const g = new THREE.Group();
  const { width: w, depth: d, height: h } = ctx.size;
  const hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  const z0 = opts.pivotZ === 'center' ? 0 : d * 0.5;
  const topRole = opts.topRole ?? 'woodLight';
  const legRole = opts.legRole ?? 'metal';
  const shape = opts.shape ?? 'rect';

  if (shape === 'round' || shape === 'round_set') {
    const r = Math.min(w, d) * 0.5;
    const topH = Math.min(46, Math.max(24, h * 0.08));
    if (shape === 'round_set') {
      const r1 = r * 0.72;
      const r2 = r * 0.5;
      hlp.cyl(r1, r1, topH, -w * 0.14, h - topH * 0.5, z0 - d * 0.06, topRole, { segs: 14 });
      hlp.cyl(r1 * 0.36, r1 * 0.44, h - topH, -w * 0.14, (h - topH) * 0.5, z0 - d * 0.06, legRole);
      const h2 = h * 0.78;
      hlp.cyl(r2, r2, topH, w * 0.24, h2 - topH * 0.5, z0 + d * 0.16, 'stoneCounter', { segs: 14 });
      hlp.cyl(r2 * 0.36, r2 * 0.44, h2 - topH, w * 0.24, (h2 - topH) * 0.5, z0 + d * 0.16, legRole);
    } else {
      hlp.cyl(r, r, topH, 0, h - topH * 0.5, z0, topRole, { segs: 14 });
      hlp.cyl(r * 0.28, r * 0.36, h - topH, 0, (h - topH) * 0.5, z0, legRole);
    }
    return g;
  }

  if (shape === 'island') {
    const kickH = 95;
    const topH = 42;
    hlp.box(w - 50, kickH, d - 60, 0, kickH * 0.5, z0, 'plinth');
    hlp.box(w - 20, h - kickH - topH, d - 40, 0, kickH + (h - kickH - topH) * 0.5, z0, 'cabinetKitchen');
    hlp.box(w, topH, d, 0, h - topH * 0.5, z0, 'stoneCounter');
    return g;
  }

  if (shape === 'dressing') {
    const deskH = Math.min(760, h * 0.62);
    const apronH = 120;
    addFourLegs(g, w, d, deskH - apronH, 28, 45, ctx.materials, { zOrigin: opts.pivotZ ?? 'back', role: legRole, round: true });
    hlp.box(w, apronH, d, 0, deskH - apronH * 0.5, z0, topRole);
    const mirR = Math.min(250, (h - deskH) * 0.48);
    hlp.cyl(mirR, mirR, 28, 0, deskH + mirR + 24, z0 - d * 0.38, 'glass', { segs: 14, rotX: Math.PI / 2 });
    return g;
  }

  const topH = Math.min(54, Math.max(28, h * 0.08));
  addFourLegs(g, w, d, h - topH, 32, Math.min(75, w * 0.1), ctx.materials, { zOrigin: opts.pivotZ ?? 'back', role: legRole, round: true });
  hlp.box(w, topH, d, 0, h - topH * 0.5, z0, topRole);
  return g;
}

/** 通用座椅/吧凳/床尾凳/换鞋凳参数化占位体（覆盖 5 件 GLB 精模兜底） */
export function buildChairFallback(
  ctx: AssetBuildContext,
  opts: {
    style: 'dining' | 'office' | 'stool' | 'bench';
    pivotZ?: 'back' | 'center';
    seatRole?: WhiteMaterialRole;
    legRole?: WhiteMaterialRole;
  }
): THREE.Group {
  const g = new THREE.Group();
  const { width: w, depth: d, height: h } = ctx.size;
  const hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  const zCenter = opts.pivotZ === 'back' ? d * 0.5 : 0;
  const seatRole = opts.seatRole ?? 'furnitureSoft';
  const legRole = opts.legRole ?? 'metal';

  const zOrigin = opts.pivotZ === 'back' ? 'back' : 'center';
  if (opts.style === 'bench') {
    const seatH = Math.min(120, h * 0.32);
    addFourLegs(g, w, d, h - seatH, 28, 50, ctx.materials, { zOrigin, role: legRole, round: true });
    hlp.box(w, seatH, d, 0, h - seatH * 0.5, zCenter, seatRole);
    return g;
  }

  const seatY = opts.style === 'stool' ? h * 0.8 : Math.min(460, h * 0.52);
  const seatH = 56;
  if (opts.style === 'office') {
    hlp.cyl(Math.min(w, d) * 0.46, Math.min(w, d) * 0.46, 44, 0, 22, zCenter, legRole);
    hlp.cyl(24, 28, seatY - 44, 0, 44 + (seatY - 44) * 0.5, zCenter, legRole);
  } else {
    addFourLegs(g, w * 0.9, d * 0.9, seatY - seatH * 0.5, 24, 34, ctx.materials, { zOrigin, role: legRole, round: true });
  }
  hlp.box(w * 0.92, seatH, d * 0.88, 0, seatY, zCenter, seatRole);
  const backH = Math.max(80, h - seatY - seatH * 0.5);
  hlp.box(w * 0.88, backH, 48, 0, seatY + seatH * 0.5 + backH * 0.5, zCenter - d * 0.4, seatRole);
  return g;
}

const wardrobePalettes = new WeakMap<WhiteModelMaterials, {
  oak: THREE.MeshStandardMaterial;
  cashmere: THREE.MeshStandardMaterial;
}>();

function wardrobePalette(materials: WhiteModelMaterials) {
  const cached = wardrobePalettes.get(materials);
  if (cached) return cached;
  const palette = {
    oak: new THREE.MeshStandardMaterial({ color: 0x98826d, roughness: 0.56, emissive: 0x3b3025 }),
    cashmere: new THREE.MeshStandardMaterial({ color: 0xe3dbce, roughness: 0.63, emissive: 0x6d6861 }),
  };
  wardrobePalettes.set(materials, palette);
  materials.get('cabinetWardrobe').addEventListener('dispose', () => {
    palette.oak.dispose();
    palette.cashmere.dispose();
    wardrobePalettes.delete(materials);
  });
  return palette;
}

/** 通用柜体/衣柜/电视柜/浴室柜/镜柜/书柜/展台参数化占位体（覆盖 11 件 GLB 精模兜底，保留内嵌灯带） */
export function buildCabinetFallback(
  ctx: AssetBuildContext,
  opts: {
    pivotZ?: 'back' | 'center';
    bodyRole?: WhiteMaterialRole;
    front?: 'wardrobe' | 'drawers' | 'shelves';
    topRole?: WhiteMaterialRole;
    kickH?: number;
    lCorner?: boolean;
    showcaseOnlyLeds?: boolean;
    leds?: Array<{
      zone: EmbeddedStripZone;
      facing: 'down' | 'up' | 'front' | 'back';
      yFrac: number;
      zFrac: number;
      xFrac?: number;
      vertical?: boolean;
    }>;
  } = {}
): THREE.Group {
  const g = new THREE.Group();
  const { width: w, depth: d, height: h } = ctx.size;
  const hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  const isCenteredZ = opts.pivotZ === 'center';
  const zCenter = isCenteredZ ? 0 : d * 0.5;
  const bodyRole = opts.bodyRole ?? 'cabinet';
  const kickH = Math.min(opts.kickH ?? 90, h * 0.2);
  const topH = opts.topRole ? Math.min(36, h * 0.08) : 0;
  const bodyH = Math.max(40, h - kickH - topH);
  const isShowcase = Boolean(ctx.params?.showcase);

  if (opts.front === 'wardrobe') {
    const { oak, cashmere } = wardrobePalette(ctx.materials);
    const side = opts.lCorner && ctx.params?.wingSide === 'left' ? -1 : 1;
    const returnWidth = opts.lCorner ? w * 552 / 1400 : 0;
    const front = opts.lCorner ? d * 552 / 1400 : d;
    const height = bodyH - 30;
    const middle = kickH + height / 2;
    const displayWidth = opts.lCorner ? w * 0.28 : w * 0.22;
    const displayX = opts.lCorner ? side * (displayWidth - w) / 2 : (w - displayWidth) / 2;
    const part = (mesh: THREE.Mesh, material: THREE.Material) => {
      mesh.material = material;
      mesh.userData.isDynamicPart = true;
    };
    part(hlp.box(w - 40, kickH, front - 60, 0, kickH / 2, front / 2 - 20), ctx.materials.get('plinth'));
    part(hlp.box(w, bodyH, front - 24, 0, kickH + bodyH / 2, (front - 24) / 2), oak);
    part(hlp.box(displayWidth - 4, height, 18, displayX, middle, front - 12), ctx.materials.get('glass'));
    const doors = (wing: boolean, count: number, span: number) => {
      const pitch = span / count;
      for (let index = 0; index < count; index++) {
        const offset = (index + 0.5) * pitch;
        const centerX = wing ? w / 2 - returnWidth : -w / 2 + (opts.lCorner ? displayWidth : 0) + offset;
        const centerZ = wing ? front + offset : front;
        const grip = (count > 1 && index % 2 === 0 ? 1 : -1) * (pitch / 2 - 25);
        part(hlp.box(wing ? 20 : pitch - 4, height, wing ? pitch - 4 : 20,
          side * (centerX + (wing ? 14 : 0)), middle, centerZ - (wing ? 0 : 14)), cashmere);
        part(hlp.box(wing ? 4 : 10, height * 0.49, wing ? 10 : 4,
          side * (centerX + (wing ? 2 : grip)), kickH + height * 0.43,
          centerZ + (wing ? grip : -2), 'lightingMetal', { edges: false }), ctx.materials.get('lightingMetal'));
      }
    };
    doors(false, opts.lCorner ? 1 : 4, w - returnWidth - displayWidth);
    if (opts.lCorner) {
      const wingCenter = side * (w - returnWidth) / 2;
      const wingDepth = d - front;
      part(hlp.box(returnWidth - 60, kickH, wingDepth, wingCenter, kickH / 2, front + wingDepth / 2), ctx.materials.get('plinth'));
      part(hlp.box(returnWidth - 24, bodyH, wingDepth, wingCenter + side * 12, kickH + bodyH / 2, front + wingDepth / 2), oak);
      doors(true, 2, wingDepth);
    }
  } else {
    if (kickH > 0) {
      hlp.box(w - 32, kickH, Math.max(20, d - 28), 0, kickH * 0.5, zCenter, 'plinth');
    }
    const inset = opts.front === 'shelves' ? d - 16 : opts.front ? 18 : 0;
    const front = zCenter + d / 2;
    const bodyMesh = hlp.box(w, bodyH, d - inset, 0, kickH + bodyH * 0.5, zCenter - inset / 2, bodyRole);
    if (opts.front === 'shelves') {
      for (const x of [-1, 1]) hlp.box(18, bodyH, inset, x * (w / 2 - 9), kickH + bodyH / 2, front - inset / 2, bodyRole);
      for (let i = 0; i <= 5; i++) hlp.box(w - 36, 20, inset, 0, kickH + 10 + i * (bodyH - 20) / 5, front - inset / 2, bodyRole);
    } else if (opts.front === 'drawers') {
      for (const dy of [0.25, 0.75]) {
        const y = kickH + dy * bodyH;
        hlp.box(w - 10, bodyH / 2 - 6, inset, 0, y, front - inset / 2, bodyRole, { radiusMm: 7 });
        hlp.box(w * 0.25, 8, 7, 0, y + bodyH * 0.14, front, 'lightingMetal', { radiusMm: 3, edges: false });
      }
    }
    if (isShowcase) {
      bodyMesh.userData.isShowcaseFrame = true;
    }
    if (opts.topRole && topH > 0) {
      hlp.box(w, topH, d, 0, h - topH * 0.5, zCenter, opts.topRole);
    }
  }

  if (!opts.showcaseOnlyLeds || isShowcase) {
    for (const l of opts.leds ?? []) {
      hlp.led(
        l.vertical ? Math.max(200, h - kickH - 120) : Math.max(140, w - 48),
        (l.xFrac ?? 0) * w,
        Math.max(10, Math.min(h - 6, h * l.yFrac)),
        isCenteredZ ? (l.zFrac - 0.5) * d : d * l.zFrac,
        l.facing,
        l.zone,
        { vertical: l.vertical }
      );
    }
  }
  return g;
}

/** 通用绿植/庭院树参数化占位体（覆盖 3 件 GLB 精模兜底） */
export function buildPlantFallback(
  ctx: AssetBuildContext,
  potRole: WhiteMaterialRole = 'sanitaryCeramic'
): THREE.Group {
  const g = new THREE.Group();
  const { width: w, depth: d, height: h } = ctx.size;
  const hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  const r = Math.min(w, d) * 0.5;
  const potH = Math.min(h * 0.34, 420);
  const trunkH = h * 0.32;
  hlp.cyl(r * 0.52, r * 0.38, potH, 0, potH * 0.5, 0, potRole);
  hlp.cyl(r * 0.08, r * 0.11, trunkH, 0, potH + trunkH * 0.45, 0, 'woodWalnut');
  const canopyR = Math.max(60, Math.min(r * 0.85, (h - potH) * 0.42));
  const canopyGeo = new THREE.DodecahedronGeometry(mm(canopyR), 1);
  const canopy = new THREE.Mesh(canopyGeo, ctx.materials.get('plant'));
  canopy.position.set(0, mm(h - canopyR), 0);
  canopy.scale.set(1, 0.92, 1);
  canopy.castShadow = true;
  canopy.receiveShadow = true;
  g.add(canopy);
  return g;
}

/** 通用智能家电/厨卫设备/灯具参数化占位体（覆盖 12 件 GLB 精模兜底） */
export function buildApplianceFallback(
  ctx: AssetBuildContext,
  kind:
    | 'tv_wall'
    | 'washer_dryer'
    | 'air_purifier'
    | 'range_hood'
    | 'fridge_double'
    | 'toilet_standard'
    | 'shower_set'
    | 'floor_lamp'
    | 'ac_wall_indoor'
    | 'smart_camera'
    | 'wall_boiler'
): THREE.Group {
  const g = new THREE.Group();
  const { width: w, depth: d, height: h } = ctx.size;
  const hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);

  switch (kind) {
    case 'tv_wall':
      hlp.box(w, h, Math.max(18, d * 0.65), 0, 0, d * 0.5, 'device');
      hlp.box(w - 24, h - 24, 6, 0, 0, d - 3, 'deviceAccent', { edges: false });
      return g;
    case 'washer_dryer':
      hlp.box(w, h, d, 0, h * 0.5, d * 0.5, 'applianceMist');
      hlp.cyl(Math.min(w, h) * 0.3, Math.min(w, h) * 0.3, 28, 0, h * 0.54, d - 6, 'glass', {
        rotX: Math.PI / 2,
        segs: 14,
      });
      return g;
    case 'air_purifier':
      hlp.cyl(w * 0.48, w * 0.5, h, 0, h * 0.5, 0, 'applianceMist', { segs: 14 });
      hlp.cyl(w * 0.44, w * 0.44, 14, 0, h - 7, 0, 'metal', { segs: 14 });
      return g;
    case 'range_hood':
      hlp.box(w, h * 0.42, d, 0, h * 0.21, d * 0.5, 'applianceGunmetal');
      hlp.box(w * 0.42, h * 0.58, d * 0.55, 0, h * 0.71, d * 0.28, 'applianceGunmetal');
      return g;
    case 'fridge_double':
      hlp.box(w, h, d - 28, 0, h * 0.5, (d - 28) * 0.5, 'fridgeBody');
      hlp.box(w * 0.49, h - 18, 24, -w * 0.252, h * 0.5, d - 12, 'fridgeBody');
      hlp.box(w * 0.49, h - 18, 24, w * 0.252, h * 0.5, d - 12, 'fridgeBody');
      hlp.box(12, h * 0.52, 10, 0, h * 0.52, d - 2, 'fridgeTrim', { edges: false });
      return g;
    case 'toilet_standard':
      hlp.box(w * 0.92, h * 0.95, d * 0.3, 0, h * 0.475, d * 0.15, 'sanitaryCeramic');
      hlp.cyl(w * 0.44, w * 0.36, h * 0.54, 0, h * 0.27, d * 0.62, 'sanitaryCeramic', { segs: 12 });
      return g;
    case 'shower_set':
      hlp.cyl(14, 14, h * 0.92, 0, h * 0.46, 55, 'sanitaryMetal');
      hlp.box(w * 0.62, 42, 65, 0, h * 0.32, 42, 'sanitaryMetal');
      hlp.cyl(w * 0.36, w * 0.36, 18, 0, h - 14, d * 0.62, 'sanitaryMetal', { segs: 12 });
      return g;
    case 'floor_lamp': {
      const r = Math.min(w, d) * 0.5;
      hlp.cyl(r * 0.65, r * 0.7, 26, 0, 13, 0, 'lightingMetal', { segs: 12 });
      hlp.cyl(12, 12, h - 260, 0, (h - 260) * 0.5 + 26, 0, 'lightingMetal');
      hlp.cyl(r * 0.62, r * 0.95, 240, 0, h - 120, 0, 'lightingDiffuser', { segs: 14 });
      return g;
    }
    case 'ac_wall_indoor':
      hlp.box(w, h, d, 0, h * 0.5, d * 0.5, 'applianceMist', { radiusMm: 14 });
      hlp.box(w - 60, 22, 10, 0, h * 0.16, d - 5, 'applianceGunmetal', { edges: false });
      return g;
    case 'smart_camera':
      hlp.cyl(w * 0.4, w * 0.46, h * 0.35, 0, -h * 0.175, d * 0.5, 'mep', { segs: 10 });
      hlp.cyl(w * 0.34, w * 0.34, h * 0.55, 0, -h * 0.62, d * 0.5, 'device', { segs: 10 });
      return g;
    case 'wall_boiler':
      hlp.box(w, h, d, 0, 0, d * 0.5, 'applianceMist', { radiusMm: 10 });
      hlp.box(w * 0.34, h * 0.12, 8, 0, -h * 0.24, d - 4, 'deviceAccent', { edges: false });
      return g;
  }
}
