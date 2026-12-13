import * as THREE from 'three';
import { clamp, makeBoxPart, mm } from '../core/geometryUtils';
import { mergeGroupMeshesByMaterial } from '../core/meshMerge';
import type { AssetBuildContext, AssetDefinition, WhiteModelMaterials } from '../core/types';
import {
  buildPlantFallback,
  buildSofaFallback,
  buildTableFallback,
  createFallbackHelpers,
  defineAsset,
} from './parametricPlaceholder';
import {
  buildOutdoorArmchair,
  buildOutdoorDiningTable,
  buildSectionalGarageDoor,
  buildSwimmingPoolAsset,
} from './villaOutdoorBuilders';
import {
  buildArchColumn,
  buildOutdoorGardenLight,
  buildPatioUmbrella,
  buildRaisedGardenBed,
  buildSteppingStones,
} from './villaCourtyardBuilders';

interface EntryStepsPalette {
  tread: THREE.MeshStandardMaterial;
  riser: THREE.MeshStandardMaterial;
  cheek: THREE.MeshStandardMaterial;
  bronze: THREE.MeshStandardMaterial;
  stepLedWarm: THREE.MeshStandardMaterial;
  stepLedOff: THREE.MeshStandardMaterial;
  stoneTex: THREE.DataTexture;
}

const entryStepsPalettes = new WeakMap<WhiteModelMaterials, EntryStepsPalette>();

/** 程序化生成哑光洞石/石灰岩微孔石材肌理 DataTexture（Node/浏览器通用） */
function createLimestoneGrainTexture(): THREE.DataTexture {
  const size = 96;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = (y / size) * Math.PI * 2;
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const vein = Math.sin(u * 2 + Math.sin(v * 3) * 0.45) * 6 + Math.cos(v * 6 + u) * 4;
      const pore = ((x * 53 + y * 97) % 29 === 0) ? -14 : (((x * 19 + y * 31) % 7) - 3) * 1.4;
      const luma = clamp(Math.round(230 + vein + pore), 192, 248);
      const offset = (y * size + x) * 4;
      data[offset] = luma;
      data[offset + 1] = Math.round(luma * 0.99);
      data[offset + 2] = Math.round(luma * 0.96);
      data[offset + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.repeat.set(3, 2);
  tex.needsUpdate = true;
  return tex;
}

function getEntryStepsPalette(materials: WhiteModelMaterials): EntryStepsPalette {
  const cached = entryStepsPalettes.get(materials);
  if (cached) return cached;
  const stoneTex = createLimestoneGrainTexture();
  const makeNamed = (
    name: string,
    params: THREE.MeshStandardMaterialParameters
  ): THREE.MeshStandardMaterial => {
    const mat = new THREE.MeshStandardMaterial(params);
    mat.name = name;
    return mat;
  };
  const palette: EntryStepsPalette = {
    tread: makeNamed('EntrySteps_LimestoneTread', {
      color: 0xd6d0c7,
      roughness: 0.64,
      metalness: 0.02,
      map: stoneTex,
      bumpMap: stoneTex,
      bumpScale: 0.0014,
    }),
    riser: makeNamed('EntrySteps_ShadowRiser', {
      color: 0x575652,
      roughness: 0.78,
      metalness: 0.04,
    }),
    cheek: makeNamed('EntrySteps_CheekWall', {
      color: 0xbdb7ad,
      roughness: 0.68,
      metalness: 0.02,
      map: stoneTex,
      bumpMap: stoneTex,
      bumpScale: 0.001,
    }),
    bronze: makeNamed('EntrySteps_BronzeTrim', {
      color: 0x3c3834,
      roughness: 0.36,
      metalness: 0.68,
    }),
    stepLedWarm: makeNamed('EntrySteps_StepLedWarm', {
      color: 0xffe4b8,
      emissive: 0xffb85c,
      emissiveIntensity: 1.45,
      roughness: 0.22,
      metalness: 0.02,
    }),
    stepLedOff: makeNamed('EntrySteps_StepLedOff', {
      color: 0xc8c4bc,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.34,
      metalness: 0.04,
    }),
    stoneTex,
  };
  entryStepsPalettes.set(materials, palette);
  materials.get('stoneCounter').addEventListener('dispose', () => {
    palette.tread.dispose();
    palette.riser.dispose();
    palette.cheek.dispose();
    palette.bronze.dispose();
    palette.stepLedWarm.dispose();
    palette.stepLedOff.dispose();
    palette.stoneTex.dispose();
    entryStepsPalettes.delete(materials);
  });
  return palette;
}

/**
 * 独栋室外入户台阶（`entry_steps`）：
 * 建筑级雕塑感 4–5 级微倒角石灰岩悬浮踏步 + 深暖灰阴角踢脚基座 + 两侧低矮石材收边挡墙 + 暗青铜防滑嵌条 + 踏步挑檐下极细暗藏暖光灯带；
 * 严格遵循 `pivotY='bottom'`, `pivotZ='center'`（`x ∈ [-w/2, w/2]`, `y ∈ [0, h]`, `z ∈ [-d/2, d/2]`），贴地零浮空零穿模，共享命名材质合并低 DrawCalls。
 */
function buildEntrySteps(ctx: AssetBuildContext): THREE.Group {
  const g = new THREE.Group();
  g.name = 'entry_steps_root';
  const { width: w, depth: d, height: h } = ctx.size;
  const pal = getEntryStepsPalette(ctx.materials);
  const studio = ctx.params?.assetLabDetail === true;
  const nightGlow = ctx.params?.nightGlow === false ? false : studio || ctx.params?.nightGlow === true;
  const hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);

  const ledHousingGroup = new THREE.Group();
  const ledDiffuserGroup = new THREE.Group();
  const housingHlp = createFallbackHelpers(ledHousingGroup, ctx.materials, false);
  const diffuserHlp = createFallbackHelpers(ledDiffuserGroup, ctx.materials, false);

  const addStoneBox = (
    bw: number,
    bh: number,
    bd: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    radiusMm = 0
  ) => {
    if (bw < 2 || bh < 2 || bd < 2) return null;
    const mesh = hlp.box(bw, bh, bd, x, y, z, 'stoneCounter', {
      edges: false,
      exact: true,
      radiusMm: studio || radiusMm >= 3 ? radiusMm : 0,
    });
    mesh.material = mat;
    return mesh;
  };

  // 1. 台阶级数与建筑比例（默认 720mm 高为 5 级 144mm 舒缓别墅踏步，640mm 为 4 级）
  const stepCount = clamp(Math.round(h / 155), 3, 6);
  const stepH = h / stepCount;
  const treadT = clamp(stepH * 0.3, 34, 46);
  const toeH = clamp(stepH * 0.19, 22, 30);
  const cheekW = clamp(w * 0.048, 68, 112);
  const stairW = Math.max(400, w - cheekW * 2);
  const topLandingWeight = 1.32;
  const unitStepD = d / (stepCount - 1 + topLandingWeight);
  const overhang = clamp(unitStepD * 0.1, 20, 30);
  const slabCols = stairW >= 1800 ? 3 : stairW >= 1100 ? 2 : 1;
  const jointGap = 4;
  const slabW = (stairW - jointGap * (slabCols - 1)) / slabCols;

  // 2. 贴地阴角基座（底面精准落于 y = 0，前侧与外侧微退 22mm 形成悬浮阴影踢脚线）
  const baseInset = 22;
  addStoneBox(w - baseInset * 2, toeH, d - baseInset, 0, toeH * 0.5, -baseInset * 0.5, pal.riser);

  // 3. 逐级构筑：高踏面位于 z = -d/2（靠门廊阈值），逐级向 z = +d/2 柔和跌落
  let zCursor = -d * 0.5;
  for (let i = 0; i < stepCount; i++) {
    const runD = i === 0 ? unitStepD * topLandingWeight : unitStepD;
    const zBack = zCursor;
    const zFront = i === stepCount - 1 ? d * 0.5 : zCursor + runD;
    const actualRunD = zFront - zBack;
    const topY = h - i * stepH;
    const riserTopY = topY - treadT;
    const riserBottomY = toeH;
    const riserH = Math.max(16, riserTopY - riserBottomY);

    // 实心阴角内退踢面与承托石基（前缘内退 overhang，无中空缝隙）
    const riserFrontZ = zFront - overhang;
    const riserD = Math.max(40, riserFrontZ - zBack);
    addStoneBox(stairW + 12, riserH, riserD, 0, riserBottomY + riserH * 0.5, zBack + riserD * 0.5, pal.riser);

    // 顶面微倒角浅石灰岩踏板（宽幅自动留 4mm 建筑对缝）
    const treadOverlapBack = i === 0 ? 0 : overhang + 6;
    const treadStartZ = Math.max(-d * 0.5, zBack - treadOverlapBack);
    const treadFullD = zFront - treadStartZ;
    for (let c = 0; c < slabCols; c++) {
      const sx = -stairW * 0.5 + slabW * 0.5 + c * (slabW + jointGap);
      addStoneBox(slabW, treadT, treadFullD, sx, topY - treadT * 0.5, treadStartZ + treadFullD * 0.5, pal.tread, 4.5);
    }

    // 踏面前缘极细暗青铜防滑嵌条
    const stripW = Math.max(120, stairW - 44);
    addStoneBox(stripW, 2, 7, 0, topY + 0.4, zFront - 34, pal.bronze);

    // 踏步悬挑底沿极细暗藏暖光灯槽（全级合并为 1 壳体 + 1 漫射体，联动场景夜间灯光，45° 俯视角下清晰可见柔和微光）
    const ledLen = Math.max(160, stairW - 28);
    const housingZ = zFront - Math.min(10, overhang * 0.36);
    const housingY = riserTopY - 6;
    const housingMesh = housingHlp.box(ledLen, 12, 14, 0, housingY, housingZ, 'metal', { edges: false, exact: true });
    housingMesh.material = pal.bronze;
    housingMesh.castShadow = housingMesh.receiveShadow = false;

    const diffuserD = 9;
    const diffuserZ = zFront - diffuserD * 0.5 - 2;
    const diffuserMesh = diffuserHlp.box(Math.max(120, ledLen - 10), 8.5, diffuserD, 0, riserTopY - 7.5, diffuserZ, 'mep', {
      edges: false,
      exact: true,
    });
    diffuserMesh.material = nightGlow ? pal.stepLedWarm : pal.stepLedOff;
    diffuserMesh.castShadow = diffuserMesh.receiveShadow = false;

    // 4. 两侧阶梯式低矮雕塑收边挡墙（侧翼压顶不超总高 h，严控在 [-w/2, w/2] 包络内）
    const cheekCapT = 26;
    const cheekTopY = i === 0 ? h : Math.min(h, topY + clamp(stepH * 0.24, 22, 34));
    const cheekBodyH = Math.max(20, cheekTopY - cheekCapT - toeH);
    const cheekCenterZ = zBack + actualRunD * 0.5;
    for (const sx of [-1, 1] as const) {
      const cx = sx * (w * 0.5 - cheekW * 0.5);
      addStoneBox(cheekW - 4, cheekBodyH, actualRunD - 1, cx, toeH + cheekBodyH * 0.5, cheekCenterZ, pal.cheek);
      addStoneBox(cheekW, cheekCapT, actualRunD - 2, cx, cheekTopY - cheekCapT * 0.5, cheekCenterZ, pal.tread, 3.5);
    }

    zCursor = zFront;
  }

  // 合并全部踏步灯槽铝壳与漫射条（各为 1 DrawCall，且漫射条绑定至 cabinet_under 夜间智能灯带）
  mergeGroupMeshesByMaterial(ledHousingGroup);
  ledHousingGroup.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.name = 'entry_steps_led_housing';
      obj.castShadow = obj.receiveShadow = false;
      obj.renderOrder = 3;
      obj.userData.isEmbeddedLightHousing = true;
      obj.userData.embeddedStripZone = 'cabinet_under';
    }
  });
  mergeGroupMeshesByMaterial(ledDiffuserGroup);
  ledDiffuserGroup.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.name = 'entry_steps_led_diffuser';
      obj.castShadow = obj.receiveShadow = false;
      obj.renderOrder = 3;
      obj.userData.isEmbeddedLightStrip = true;
      obj.userData.embeddedStripZone = 'cabinet_under';
    }
  });

  // 合并石材与青铜静态网格（4 共享材质合为 4 DrawCalls）
  mergeGroupMeshesByMaterial(g);
  g.add(ledHousingGroup, ledDiffuserGroup);
  return g;
}

/** 沿两点在 XZ 平面与 Y 轴上构建一段倾斜栏杆或斜梁 */
function makeSlopedBeamPart(opts: {
  start: [number, number, number]; end: [number, number, number]; w: number; h: number;
  role: 'furniture' | 'furnitureAccent' | 'woodLight' | 'metal';
  materials: AssetBuildContext['materials']; edges: boolean; subtleEdges?: boolean; radiusMm?: number;
}): THREE.Mesh {
  const dx = opts.end[0] - opts.start[0], dy = opts.end[1] - opts.start[1], dz = opts.end[2] - opts.start[2];
  const holder = makeBoxPart({
    w: opts.w, h: opts.h, d: Math.max(20, Math.hypot(dx, dy, dz)),
    x: (opts.start[0] + opts.end[0]) * 0.5, y: (opts.start[1] + opts.end[1]) * 0.5, z: (opts.start[2] + opts.end[2]) * 0.5,
    role: opts.role, materials: opts.materials, edges: opts.edges, subtleEdges: opts.subtleEdges, radiusMm: opts.radiusMm,
  });
  holder.rotation.order = 'YXZ';
  holder.rotation.y = Math.atan2(dx, dz);
  holder.rotation.x = -Math.atan2(dy, Math.max(1e-3, Math.hypot(dx, dz)));
  return holder;
}

/** 构造单段直跑楼梯踏步与两侧斜梁/栏杆（底部落在 y=minY，从 zStart 升向 zEnd） */
function addStairFlight(
  group: THREE.Group,
  opts: {
    widthMm: number; xCenter: number; zStart: number; zEnd: number; yStart: number; yEnd: number; stepCount: number;
    materials: AssetBuildContext['materials']; edges: boolean; addLeftRail?: boolean; addRightRail?: boolean; railHeightMm?: number; maxTopYMm?: number;
  }
): void {
  const { widthMm, xCenter, zStart, zEnd, yStart, yEnd, stepCount, materials, edges } = opts;
  const hlp = createFallbackHelpers(group, materials, edges);
  const totalRise = yEnd - yStart, totalRun = zEnd - zStart, dirZ = totalRun >= 0 ? 1 : -1;
  const stepH = totalRise / stepCount, stepD = Math.abs(totalRun) / stepCount;
  const treadT = clamp(stepH * 0.22, 24, 42), nosing = clamp(stepD * 0.08, 12, 22), bodyW = Math.max(180, widthMm - 44);

  for (let i = 0; i < stepCount; i++) {
    const riserBottom = yStart + i * stepH, riserTop = yStart + (i + 1) * stepH, zCenter = zStart + dirZ * (i + 0.5) * stepD;
    const supportBottom = i === 0 ? yStart : Math.max(yStart, riserBottom - stepH * 0.55);
    const bodyH = Math.max(18, riserTop - treadT - supportBottom);
    hlp.box(bodyW, bodyH, stepD, xCenter, supportBottom + bodyH * 0.5, zCenter, 'furniture', { subtleEdges: true, exact: true });
    hlp.box(widthMm - 16, treadT, stepD + nosing, xCenter, riserTop - treadT * 0.5, zCenter - dirZ * (nosing * 0.35), 'woodLight', { radiusMm: 6, exact: true });
  }

  const railBeamH = 28, railH = opts.railHeightMm ?? clamp(totalRise * 0.29, 560, 720);
  const railCapY = opts.maxTopYMm !== undefined ? opts.maxTopYMm - railBeamH * 0.6 : Number.POSITIVE_INFINITY;
  const sides = [...(opts.addLeftRail !== false ? [-1] : []), ...(opts.addRightRail !== false ? [1] : [])];
  for (const sx of sides) {
    const rx = xCenter + sx * (widthMm * 0.5 - 24);
    for (const idx of [0, Math.floor(stepCount * 0.5), stepCount - 1]) {
      const pyBottom = yStart + (idx + 0.85) * stepH, postH = Math.max(80, Math.min(pyBottom + railH, railCapY) - pyBottom);
      hlp.cyl(12, 12, postH, rx, pyBottom + postH * 0.5, zStart + dirZ * (idx + 0.5) * stepD, 'metal', { segs: 10, subtleEdges: true, exact: true });
    }
    for (const railFraction of [0.38, 0.68]) {
      group.add(makeSlopedBeamPart({
        start: [rx, yStart + stepH * 0.85 + railH * railFraction, zStart + dirZ * stepD * 0.5],
        end: [rx, yEnd - stepH * 0.15 + railH * railFraction, zEnd - dirZ * stepD * 0.5],
        w: 8, h: 8, role: 'metal', materials, edges: false,
      }));
    }
    group.add(makeSlopedBeamPart({
      start: [rx, Math.min(yStart + stepH * 0.85 + railH, railCapY), zStart + dirZ * stepD * 0.5],
      end: [rx, Math.min(yEnd - stepH * 0.15 + railH, railCapY), zEnd - dirZ * stepD * 0.5],
      w: 34, h: railBeamH, role: 'metal', materials, edges, subtleEdges: true, radiusMm: 8,
    }));
  }
}

export const OUTDOOR_ARCH_ASSETS: AssetDefinition[] = [
  defineAsset('staircase_straight', '直跑楼梯', 'Straight Staircase', 'architectural',
    [[1050, 3200, 2800], [750, 1800, 1400], [1800, 5500, 4200]],
    ['楼梯', '直跑楼梯', '单跑楼梯', '楼梯间', 'staircase', 'stairs', 'straight stairs'],
    '建筑展览级直跑白模楼梯，含斜承托阶梯结构、原木微挑踏步板及双侧极简金属栏杆扶手。',
    ({ size: { width: w, depth: d, height: h }, materials, showEdges }) => {
      const g = new THREE.Group(), railH = clamp(h * 0.24, 480, 680), stairTopY = Math.max(h * 0.62, h - railH - 28);
      addStairFlight(g, {
        widthMm: w, xCenter: 0, zStart: -d * 0.5, zEnd: d * 0.5, yStart: 0, yEnd: stairTopY,
        stepCount: clamp(Math.round(stairTopY / 175), 8, 18), materials, edges: showEdges !== false, railHeightMm: railH, maxTopYMm: h,
      });
      return g;
    }, { pivotZ: 'center' }),

  defineAsset('staircase_u_shape', 'U型双跑楼梯', 'U-Shaped Staircase', 'architectural',
    [[2200, 3000, 2800], [1600, 2000, 1600], [3600, 4800, 4200]],
    ['U型楼梯', '双跑楼梯', '折返楼梯', '楼梯间', 'u-shaped stairs', 'staircase'],
    '标准双跑折返白模楼梯，含上下两跑对称原木踏步、半层转折休息平台、中分楼梯井隔墙与极简扶手。',
    ({ size: { width: w, depth: d, height: h }, materials, showEdges }) => {
      const g = new THREE.Group(), edges = showEdges !== false, hlp = createFallbackHelpers(g, materials, edges);
      const railH = clamp(h * 0.24, 480, 680), stairTopY = Math.max(h * 0.62, h - railH - 28);
      const wellGap = clamp(w * 0.08, 90, 220), flightW = Math.max(420, (w - wellGap) * 0.5);
      const landingD = clamp(d * 0.34, 720, 1200), landingY = stairTopY * 0.5, landingSlabH = clamp(stairTopY * 0.065, 100, 150);
      const flightZEnd = d * 0.5 - landingD, flightZStart = -d * 0.5, flightX = wellGap * 0.5 + flightW * 0.5;
      const perFlightSteps = clamp(Math.round(landingY / 175), 5, 11);

      hlp.box(w, landingSlabH, landingD, 0, landingY - landingSlabH * 0.5, d * 0.5 - landingD * 0.5, 'furniture', { exact: true });
      hlp.box(w * 0.88, 16, landingD - 24, 0, landingY + 8, d * 0.5 - landingD * 0.5, 'woodLight', { subtleEdges: true, exact: true });
      for (const sx of [-1, 1] as const) {
        hlp.box(110, Math.max(100, landingY - landingSlabH), 110, sx * (w * 0.5 - 65), (landingY - landingSlabH) * 0.5, d * 0.5 - 65, 'furnitureAccent', { subtleEdges: true, exact: true });
      }
      addStairFlight(g, { widthMm: flightW, xCenter: -flightX, zStart: flightZStart, zEnd: flightZEnd, yStart: 0, yEnd: landingY, stepCount: perFlightSteps, materials, edges, railHeightMm: railH, maxTopYMm: h });
      addStairFlight(g, { widthMm: flightW, xCenter: flightX, zStart: flightZEnd, zEnd: flightZStart, yStart: landingY, yEnd: stairTopY, stepCount: perFlightSteps, materials, edges, railHeightMm: railH, maxTopYMm: h });
      const wellWallH = Math.min(h - 40, landingY + railH);
      hlp.box(Math.max(40, wellGap - 24), wellWallH, Math.max(200, flightZEnd - flightZStart - 80), 0, wellWallH * 0.5, (flightZStart + flightZEnd) * 0.5, 'furnitureAccent', { subtleEdges: true, exact: true });
      const backRailTop = Math.min(landingY + railH, h - 20), backRailH = Math.max(120, backRailTop - landingY), backZ = d * 0.5 - 24;
      for (const px of [-w * 0.45, 0, w * 0.45]) hlp.cyl(12, 12, backRailH, px, landingY + backRailH * 0.5, backZ, 'metal', { segs: 10, subtleEdges: true, exact: true });
      hlp.box(w - 40, 28, 34, 0, backRailTop, backZ, 'metal', { subtleEdges: true, radiusMm: 8, exact: true });
      return g;
    }, { pivotZ: 'center' }),

  defineAsset('pergola_slatted', '庭院格栅廊架', 'Slatted Courtyard Pergola', 'balcony',
    [[3400, 2800, 2550], [1800, 1600, 2100], [6500, 5500, 3400]],
    ['廊架', '凉亭', '花架', '葡萄架', '庭院棚架', '户外遮阳', 'pergola', 'gazebo', 'trellis'],
    '现代极简庭院格栅凉亭廊架，四根哑光金属立柱配外框大梁与顶部木质格栅遮阳椽条（不阻碍下方摆放户外桌椅）。',
    ({ size: { width: w, depth: d, height: h }, materials, showEdges }) => {
      const g = new THREE.Group(), hlp = createFallbackHelpers(g, materials, showEdges);
      const colSize = clamp(Math.min(w, d) * 0.036, 80, 120), beamH = clamp(h * 0.06, 120, 165);
      const colH = Math.max(1200, h - beamH), inset = colSize * 0.5 + 22, beamY = h - beamH * 0.5;
      for (const sx of [-1, 1] as const) {
        for (const sz of [-1, 1] as const) {
          const cx = sx * (w * 0.5 - inset), cz = sz * (d * 0.5 - inset);
          hlp.box(colSize + 44, 18, colSize + 44, cx, 9, cz, 'furnitureAccent', { subtleEdges: true, exact: true });
          hlp.box(colSize, colH, colSize, cx, colH * 0.5, cz, 'metal', { radiusMm: 4, exact: true });
          hlp.box(colSize + 9, 60, colSize + 9, cx, 48, cz, 'windowFrame', { radiusMm: 3, exact: true });
          hlp.box(colSize + 4, 12, colSize + 4, cx, colH - 25, cz, 'windowFrame', { exact: true });
        }
      }
      for (const sz of [-1, 1] as const) hlp.box(w, beamH, colSize * 0.9, 0, beamY, sz * (d * 0.5 - inset), 'furnitureAccent', { exact: true });
      for (const sx of [-1, 1] as const) hlp.box(colSize * 0.9, beamH, Math.max(100, d - inset * 2), sx * (w * 0.5 - inset), beamY, 0, 'furnitureAccent', { exact: true });
      const innerW = Math.max(200, w - inset * 2 - colSize * 0.5), innerD = Math.max(200, d - inset * 2 - colSize);
      const slatCount = clamp(Math.floor(innerD / 240), 5, 22), stepZ = innerD / (slatCount + 1);
      for (let i = 1; i <= slatCount; i++) {
        hlp.box(innerW, clamp(beamH * 0.62, 56, 95), 36, 0, beamY + 12, -innerD * 0.5 + i * stepZ, 'woodLight', { radiusMm: 4, subtleEdges: true, exact: true }).rotation.x = Math.PI / 8;
      }
      return g;
    }, { pivotZ: 'center', ignoreFloorCollision: true }),

  defineAsset('courtyard_tree', '庭院景观树', 'Courtyard Landscape Tree', 'balcony',
    [[1800, 1800, 2600], [900, 900, 1400], [4000, 4000, 4800]],
    ['庭院树', '景观树', '乔木', '大树', '庭院绿植', 'garden tree', 'courtyard tree', 'tree'],
    '雕塑感庭院白模乔木，含石材树池边框、多分支自然弯曲主干与舒展云团式鼠尾草绿叶冠。',
    (ctx) => buildPlantFallback(ctx, 'stoneCounter'), { pivotZ: 'center' }),

  defineAsset('outdoor_table_round', '庭院休闲圆桌', 'Outdoor Round Patio Table', 'balcony',
    [[1100, 1100, 730], [700, 700, 550], [1600, 1600, 820]],
    ['户外圆桌', '庭院圆桌', '户外餐桌', '休闲圆桌', '阳台桌', 'outdoor table', 'patio table'],
    '极简户外庭院石材与柚木拼配休闲圆桌，含微斜边圆形桌面、4 条外倾实木桌腿与金属底部拉结圈。',
    (ctx) => buildTableFallback(ctx, { pivotZ: 'center', shape: 'round', topRole: 'stoneCounter', legRole: 'woodWalnut' }),
    { pivotZ: 'center', clearance: { front: 600, back: 600, left: 600, right: 600 } }),

  defineAsset('patio_lounge_chair', '户外休闲躺椅', 'Patio Lounge Chair', 'balcony',
    [[760, 1650, 780], [620, 1100, 650], [1000, 2100, 950]],
    ['户外躺椅', '休闲躺椅', '庭院椅', '沙滩椅', '晒太阳椅', 'lounge chair', 'patio chair', 'sun lounger'],
    '庭院度假感户外柚木休闲躺椅，含落地支脚框、厚软防水布艺坐垫、斜靠椅背垫及头枕靠包。',
    (ctx) => buildSofaFallback(ctx, { pivotZ: 'center', style: 'lounge', fabricRole: 'sofaFabric', legRole: 'woodWalnut' }),
    { pivotZ: 'center', clearance: { front: 500, left: 400, right: 400 } }),

  defineAsset('outdoor_dining_table', '户外防腐木餐桌', 'Outdoor Teak Dining Table', 'balcony',
    [[2100, 980, 750], [1400, 800, 700], [3000, 1250, 820]],
    ['户外餐桌', '户外大餐桌', '露台餐桌', '庭院餐桌', '防腐木餐桌', '柚木餐桌', '岩板餐桌', '餐桌', '桌子', 'outdoor dining table', 'patio dining table', 'teak dining table', 'mesa exterior', 'mesa comedor exterior'],
    '户外 6–8 人长方形防腐柚木与中轴青石岩板拼配大餐桌，带哑光深炭铝框围裙、排水拼缝与四支建筑外倾金属桌腿。',
    buildOutdoorDiningTable,
    { pivotZ: 'center', clearance: { front: 750, back: 750, left: 650, right: 650 } }),

  defineAsset('outdoor_armchair', '户外编藤扶手餐椅', 'Outdoor Woven Armchair', 'balcony',
    [[720, 720, 780], [580, 580, 660], [960, 960, 900]],
    ['户外椅', '户外扶手椅', '户外餐椅', '编藤扶手椅', '编藤椅', '露台休闲椅', '露台餐椅', '椅子', 'outdoor armchair', 'outdoor dining chair', 'patio armchair', 'patio chair', 'sillon exterior', 'silla exterior'],
    '现代别墅露台哑光铝架与环抱式编藤扶手餐椅，含防腐柚木扶手嵌条、细密编藤竖向栅格靠背与防水饱满软垫。',
    buildOutdoorArmchair,
    { pivotZ: 'center', clearance: { front: 500 } }),

  defineAsset('car_sedan', '新能源智能轿跑', 'Smart Electric Fastback Coupe', 'architectural',
    [[1920, 4860, 1440], [1650, 3800, 1280], [2200, 5400, 1850]],
    ['汽车', '轿车', '电车', '新能源车', '轿跑', '小汽车', '车辆', '家用车', '车库汽车', 'car', 'sedan', 'ev', 'suv', 'vehicle', 'automobile'],
    '现代新能源流线轿跑，含低趴俯冲流线曲面车身、倾斜前风挡与全景黑化天幕、前后贯穿式 LED 发光灯组、四独立轮拱可旋转轮毂与侧翼子板充电口锚点。',
    ({ size: { width: w, depth: d, height: h }, materials, params }) => {
      const g = new THREE.Group();
      g.name = 'car_sedan_root';
      const wM = mm(w), dM = mm(d), hM = mm(h);
      const bodyHex = typeof params?.bodyColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(params.bodyColor)
        ? Number.parseInt(params.bodyColor.slice(1), 16) : 0xe3dfd6;
      const bodyPaintMat = new THREE.MeshPhysicalMaterial({ color: bodyHex, roughness: 0.24, metalness: 0.38, clearcoat: 0.9, clearcoatRoughness: 0.1, envMapIntensity: 1.32 });
      const darkTrimMat = new THREE.MeshStandardMaterial({ color: 0x1a1c21, roughness: 0.42, metalness: 0.26 });
      const canopyGlassMat = new THREE.MeshPhysicalMaterial({ color: 0x0e1117, roughness: 0.06, metalness: 0.2, clearcoat: 0.96, clearcoatRoughness: 0.05 });
      const tireMat = new THREE.MeshStandardMaterial({ color: 0x18191d, roughness: 0.78, metalness: 0.06 });
      const rimMat = new THREE.MeshStandardMaterial({ color: 0xc8c5be, roughness: 0.2, metalness: 0.88 });
      const headlightMaterial = new THREE.MeshStandardMaterial({ color: 0xeaf6ff, emissive: 0xdff6ff, emissiveIntensity: 0.25, roughness: 0.12, metalness: 0.1 });
      const taillightMaterial = new THREE.MeshStandardMaterial({ color: 0x991b1b, emissive: 0xf43f5e, emissiveIntensity: 0.22, roughness: 0.16, metalness: 0.12 });

      const wheelR = mm(clamp(h * 0.235, 290, 365)), tireW = mm(clamp(w * 0.128, 215, 265));
      const axleZ = dM * 0.302, wheelX = wM * 0.5 - tireW * 0.5 - 0.018, groundClear = Math.max(0.125, wheelR * 0.42);
      const beltY = hM * 0.58, halfL = dM * 0.5, bodyHalfW = wM * 0.465, cabinBaseY = beltY * 0.92, cabinWidth = wM * 0.76;
      const addDyn = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, name?: string) => {
        const m = new THREE.Mesh(geo, mat);
        if (name) m.name = name;
        m.position.set(x, y, z);
        m.castShadow = m.receiveShadow = true;
        m.userData.isDynamicPart = true;
        g.add(m);
        return m;
      };
      addDyn(new THREE.BoxGeometry(bodyHalfW * 2, beltY - groundClear, dM - 0.06), bodyPaintMat, 0, groundClear + (beltY - groundClear) * 0.5, 0, 'car_body_shell');
      addDyn(new THREE.BoxGeometry(cabinWidth, hM - cabinBaseY, dM * 0.52), canopyGlassMat, 0, cabinBaseY + (hM - cabinBaseY) * 0.5, -dM * 0.06, 'car_canopy_glass');
      const headlightMesh = addDyn(new THREE.BoxGeometry(wM * 0.8, 0.042, 0.036), headlightMaterial, 0, hM * 0.44, halfL - 0.015, 'car_headlight_bar');
      const taillightMesh = addDyn(new THREE.BoxGeometry(wM * 0.82, 0.038, 0.034), taillightMaterial, 0, hM * 0.52, -halfL + 0.012, 'car_taillight_bar');
      const wheelMeshes: THREE.Group[] = [];
      for (const sx of [-1, 1] as const) {
        for (const sz of [-1, 1] as const) {
          const wp = new THREE.Group();
          wp.name = `car_wheel_${sx > 0 ? 'L' : 'R'}_${sz > 0 ? 'F' : 'R'}`;
          wp.position.set(sx * wheelX, wheelR, sz * axleZ);
          const tire = new THREE.Mesh(new THREE.CylinderGeometry(wheelR, wheelR, tireW, 14), tireMat);
          const rim = new THREE.Mesh(new THREE.CylinderGeometry(wheelR * 0.64, wheelR * 0.64, tireW + 0.014, 12), rimMat);
          tire.rotation.z = rim.rotation.z = Math.PI * 0.5;
          tire.castShadow = tire.userData.isDynamicPart = rim.userData.isDynamicPart = true;
          wp.add(tire, rim);
          g.add(wp);
          wheelMeshes.push(wp);
        }
      }
      const chargePortLocal = new THREE.Vector3((params?.chargePortSide === 'right' ? -1 : 1) * (bodyHalfW + 0.012), beltY * 0.86, -dM * 0.27);
      addDyn(new THREE.BoxGeometry(0.014, 0.12, 0.14), darkTrimMat, chargePortLocal.x, chargePortLocal.y, chargePortLocal.z, 'car_charge_port_flap');
      Object.assign(g.userData, {
        wheelMeshes, wheelRadiusM: wheelR, headlightMesh, taillightMesh, headlightMaterial, taillightMaterial, canopyGlassMaterial: canopyGlassMat, chargePortLocal,
        cabinCenterLocal: new THREE.Vector3(0, (cabinBaseY + hM) * 0.5, -dM * 0.08),
        cabinSizeM: { w: cabinWidth, h: hM - cabinBaseY, d: dM * 0.52 },
        ownedMaterials: [bodyPaintMat, darkTrimMat, canopyGlassMat, tireMat, rimMat, headlightMaterial, taillightMaterial],
      });
      void materials;
      return g;
    }, { pivotZ: 'center' }),

  defineAsset('garage_door', '智能车库卷帘门', 'Smart Sectional Roller Garage Door', 'architectural',
    [[3200, 280, 2200], [2200, 200, 1800], [6000, 420, 2800]],
    ['车库门', '卷帘门', '智能车库门', '电动卷帘门', '车库卷帘门', 'garage door', 'roller door', 'puerta garaje'],
    '现代暗装门头收卷盒电动卷帘车库门，含深炭阳极门框、暗装门头收卷箱、6 段带加强肋与顶部磨砂采光窗的静音卷帘门叶，支持 0–100% 垂直顺滑升降与顶部安全光束联动。',
    (ctx) => buildSectionalGarageDoor(ctx, { doubleBay: false }),
    { mountType: 'opening', pivotY: 'bottom', pivotZ: 'center', ignoreFloorCollision: true }),

  defineAsset('garage_door_double', '双车位宽幅电动卷帘车库门', 'Double-Bay Sectional Roller Garage Door', 'architectural',
    [[5000, 280, 2300], [3800, 200, 1900], [6800, 420, 2900]],
    ['双车库门', '双车位车库门', '宽幅车库门', '电动卷帘车库门', '智能双车库门', '车库门', '卷帘门', 'double garage door', 'two-car garage door', 'wide garage door', 'sectional garage door', 'puerta garaje doble', 'porton doble'],
    '独栋双车位宽幅（~5000mm）分段式现代电动卷帘车库门，居中对称双车位建筑比例、4–6 扇顶段磨砂采光条窗、暗装门头收卷箱与完整垂直升降运动学兼容。',
    (ctx) => buildSectionalGarageDoor(ctx, { doubleBay: true }),
    { mountType: 'opening', pivotY: 'bottom', pivotZ: 'center', ignoreFloorCollision: true }),

  defineAsset('swimming_pool', '泳池水体与池底灯', 'Smart Architectural Swimming Pool', 'balcony',
    [[4200, 2600, 180], [2200, 1600, 120], [12000, 6500, 400]],
    ['泳池', '游泳池', '现代泳池', '后院泳池', '泳池水体', '水下灯', '池底灯', '景观泳池', 'pool', 'swimming pool', 'backyard pool', 'piscina', 'alberca'],
    '度假别墅级现代矩形 3D 泳池，含浅灰石灰岩微倒角池沿与池畔压顶、清澈蓝绿微光清漆水面、焦散马赛克池床、三级入水踏步与夜景水下内檐柔和漫反射灯带，任意宽高比例缩放不变形。',
    buildSwimmingPoolAsset, { mountType: 'floor', pivotY: 'bottom', pivotZ: 'center', ignoreFloorCollision: true }),

  defineAsset('patio_umbrella', '悬臂户外遮阳太阳伞', 'Cantilever Patio Sun Umbrella', 'balcony',
    [[3000, 3000, 2650], [2000, 2000, 2100], [4200, 4200, 3200]],
    ['遮阳伞', '太阳伞', '户外遮阳伞', '泳池遮阳伞', '露台遮阳伞', '悬臂伞', '罗马伞', '庭院伞', 'patio umbrella', 'cantilever umbrella', 'sun umbrella', 'pool umbrella', 'parasol', 'sombrilla'],
    '度假泳池与露台悬臂式大遮阳太阳伞，含四分体青石配重底座、侧置哑光深炭铝立柱与悬臂斜梁、八角双层透气建筑伞冠及内侧放射伞骨（不阻碍下方桌椅摆放）。',
    buildPatioUmbrella, { mountType: 'floor', pivotY: 'bottom', pivotZ: 'center', ignoreFloorCollision: true }),

  defineAsset('arch_column', '现代建筑支撑方柱', 'Architectural Structural Column', 'architectural',
    [[420, 420, 2800], [240, 240, 1800], [900, 900, 4500]],
    ['建筑方柱', '支撑方柱', '结构柱', '露台柱', '石材柱', '清水混凝土柱', '立柱', '方柱', '柱子', 'arch column', 'architectural column', 'structural column', 'pillar', 'square column', 'columna', 'pilar'],
    '现代独栋露台实心石材与清水混凝土建筑支撑方柱，含双层石灰岩柱础、暗青铜上下阴角收边槽、分节微倒角清水混凝土柱身及承托柱头。',
    buildArchColumn, { mountType: 'floor', pivotY: 'bottom', pivotZ: 'center' }),

  defineAsset('outdoor_garden_light', '户外防雨庭院草坪柱灯', 'Weatherproof Garden Bollard Light', 'balcony',
    [[180, 180, 720], [120, 120, 380], [320, 320, 1400]],
    ['庭院灯', '草坪灯', '草坪柱灯', '户外柱灯', '防雨庭院灯', '景观灯', '花园灯', '步道灯', 'garden light', 'outdoor garden light', 'bollard light', 'lawn lamp', 'pathway light', 'farola jardin', 'baliza exterior'],
    'IP65 户外防雨建筑庭院草坪柱灯，含青石基垫、哑光深炭铝柱身、四棱防眩遮光栅栏与磨砂暖光漫射芯（日间克制、夜景柔和暖光微晕）。',
    buildOutdoorGardenLight, { mountType: 'floor', pivotY: 'bottom', pivotZ: 'center' }),

  defineAsset('raised_garden_bed', '庭院木石菜园种植箱', 'Raised Timber & Stone Garden Bed', 'balcony',
    [[1800, 900, 560], [900, 500, 320], [4200, 1800, 900]],
    ['种植箱', '菜园种植箱', '花池', '庭院花池', '庭院菜园', '木石花箱', '抬高花床', '花箱', 'raised garden bed', 'planter box', 'garden bed', 'vegetable bed', 'jardinera', 'huerto elevado'],
    '现代庭院菜园与花池木石组合种植箱，含石灰岩基座与四角石柱、水平防腐柚木条板围壁、宽边压顶、深色种植土床及柔和低模多层次绿植。',
    buildRaisedGardenBed, { mountType: 'floor', pivotY: 'bottom', pivotZ: 'center' }),

  defineAsset('stepping_stones', '庭院石板汀步组', 'Courtyard Stepping Stones', 'balcony',
    [[2400, 900, 60], [1000, 450, 30], [6000, 2200, 120]],
    ['汀步', '石板汀步', '汀步石', '庭院汀步', '景观石板', '步道石板', '石板路', '踏步石', 'stepping stones', 'garden pavers', 'stone path', 'walkway stones', 'piedras paso', 'losas jardin'],
    '庭院景观石板汀步组，含贴地砾石阴影垫底与错落交替排布的微倒角青石/浅石灰岩步道汀步石板，贴地零漂浮零穿模。',
    buildSteppingStones, { mountType: 'floor', pivotY: 'bottom', pivotZ: 'center', ignoreFloorCollision: true }),

  defineAsset('entry_steps', '独栋室外入户台阶', 'Exterior Villa Entry Steps', 'architectural',
    [[2200, 1680, 720], [1000, 900, 320], [5600, 3600, 1400]],
    ['入户台阶', '室外台阶', '玄关踏步', '门廊台阶', '别墅台阶', '室外踏步', '台阶', 'entry steps', 'porch steps', 'exterior steps', 'entrance steps', 'villa steps'],
    '建筑级雕塑感多级石灰岩室外入户踏步，含 4–5 级微倒角悬浮踏面、柔和阴角内退踢脚、两侧石材收边挡墙、暗青铜防滑嵌条及夜间柔和点亮的踏步暗藏暖光灯带，支持贴地精准落位零穿模零浮空。',
    buildEntrySteps, { mountType: 'floor', pivotY: 'bottom', pivotZ: 'center', ignoreFloorCollision: true }),
];
