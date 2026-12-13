import * as THREE from 'three';
import { clamp, makeBoxPart, mm } from '../core/geometryUtils';
import { mergeGroupMeshesByMaterial } from '../core/meshMerge';
import { buildSwimmingPoolAssembly } from '../core/poolWaterBuilder';
import type { AssetBuildContext, AssetDefinition, WhiteModelMaterials } from '../core/types';
import { applyGarageDoorOpenFraction, type GarageDoorKinematics } from '../core/wallBuilder';
import {
  buildPlantFallback,
  buildSofaFallback,
  buildTableFallback,
  createFallbackHelpers,
  defineAsset,
} from './parametricPlaceholder';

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
    [[2000, 960, 750], [1400, 800, 700], [2800, 1200, 800]],
    ['户外餐桌', '露台餐桌', '庭院餐桌', '防腐木餐桌', '餐桌', '桌子', 'outdoor dining table'],
    '户外 6 人防腐柚木条纹桌面与哑光深炭铝脚长餐桌，自带排水拼缝与纤薄围裙骨架。',
    (ctx) => buildTableFallback(ctx, { pivotZ: 'center', shape: 'rect', topRole: 'woodWalnut', legRole: 'metal' }),
    { pivotZ: 'center', clearance: { front: 750, back: 750, left: 650, right: 650 } }),

  defineAsset('outdoor_armchair', '户外休闲扶手椅', 'Outdoor Lounge Armchair', 'balcony',
    [[760, 760, 760], [620, 620, 660], [960, 960, 880]],
    ['户外椅', '户外扶手椅', '露台休闲椅', '椅子', 'outdoor armchair', 'patio chair'],
    '现代别墅露台编藤弧背休闲扶手椅，含实木高脚框架、半包格栅弧背与饱满防水软垫。',
    (ctx) => buildSofaFallback(ctx, { pivotZ: 'center', style: 'armchair', fabricRole: 'sofaFabric', legRole: 'woodWalnut' }),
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
    ['车库门', '卷帘门', '智能车库门', '电动卷帘门', '车库卷帘门', 'garage door', 'roller door'],
    '现代暗装门头收卷盒电动卷帘车库门，含深炭阳极门框、暗装门头收卷箱、6 段带加强肋与顶部磨砂采光窗的静音卷帘门叶，支持 0–100% 垂直顺滑升降与顶部安全光束联动。',
    ({ size: { width: w, depth: d, height: h }, materials, showEdges }) => {
      const g = new THREE.Group();
      g.name = 'garage_door_asset_root';
      const edges = showEdges !== false;
      const hlp = createFallbackHelpers(g, materials, edges);
      const jambW = 54;
      const headerH = 60;
      const casingD = clamp(d * 0.46, 96, 185);
      const doorClearHMm = Math.max(1200, h - headerH - 22);
      const sectionCount = 6;
      const sectionPitchMm = (doorClearHMm - 14) / sectionCount;
      const panelVisualH = Math.max(120, sectionPitchMm - 4);
      const panelD = 26;
      const railX = Math.max(240, w * 0.5 - jambW - 14);
      const trackBaseZMm = -(casingD * 0.5 + panelD * 0.5 + 10);
      const rollerBoxH = 68;
      const rollerBoxD = d - casingD - 2;

      // 外框立柱、顶梁、侧导轨与暗装收卷盒
      for (const side of [-1, 1] as const) {
        hlp.box(jambW, h, casingD, side * (w * 0.5 - jambW * 0.5), h * 0.5, 0, 'windowFrame', { exact: true });
        hlp.box(22, doorClearHMm, 38, side * railX, doorClearHMm * 0.5, trackBaseZMm, 'metal', { radiusMm: 3, exact: true });
        hlp.box(38, doorClearHMm, 6, side * (railX - 10), doorClearHMm * 0.5, trackBaseZMm + 19, 'applianceGunmetal', { edges: false });
        hlp.box(7, doorClearHMm, 9, side * (railX - 23), doorClearHMm * 0.5, trackBaseZMm + 23, 'metal', { edges: false });
        for (const y of [155, h - 135]) {
          hlp.box(40, 54, 44, side * w * 0.472, y, casingD * 0.5 - 20, 'applianceGunmetal', { radiusMm: 5, edges: false });
          hlp.cyl(9, 9, 9, side * w * 0.472, y, casingD * 0.5, 'deviceAccent', { rotX: Math.PI / 2, edges: false });
        }
      }
      hlp.box(Math.max(400, w - jambW * 2), headerH, casingD, 0, h - headerH * 0.5, 0, 'windowFrame', { exact: true });
      hlp.box(
        Math.max(400, w - jambW * 2),
        rollerBoxH,
        rollerBoxD,
        0,
        doorClearHMm + 14 + rollerBoxH * 0.5,
        -(casingD * 0.5 + rollerBoxD * 0.5 + 2),
        'applianceGunmetal',
        { radiusMm: 6, exact: true }
      );

      // 6 段可垂直顺滑收卷入盒的卷帘门叶（顶段带采光磨砂条窗）
      const panelW = Math.max(800, 2 * (railX - 12));
      const pivot = new THREE.Group();
      pivot.name = 'garage_door_asset_pivot';
      const sections: THREE.Group[] = [];
      for (let i = 0; i < sectionCount; i++) {
        const sec = new THREE.Group();
        sec.name = `garage_asset_section_${i}`;
        const sh = createFallbackHelpers(sec, materials, edges);
        // A folded sheet with narrow shadow reveals, carried by its section pivot.
        sh.box(panelW, panelVisualH, panelD - 8, 0, 0, 0, 'windowFrame', { radiusMm: 3, edges: false, exact: true });
        const ribCount = i === sectionCount - 1 ? 1 : 3;
        const pitch = panelVisualH / ribCount;
        for (let k = 0; k < ribCount; k++) {
          const y = (k - (ribCount - 1) * 0.5) * pitch;
          sh.box(panelW - 6, pitch - 5, panelD, 0, y, 0, 'fridgeBody', { radiusMm: 5, edges: false, exact: true });
        }
        if (!i) sh.box(panelW, 12, panelD + 3, 0, -panelVisualH * 0.5 + 6, 0, 'deviceAccent', { edges: false });
        if (i === sectionCount - 1) {
          const winCount = w >= 4200 ? 4 : 2;
          const winW = Math.min(620, (panelW - 360) / winCount - 60);
          const winH = Math.min(105, panelVisualH * 0.36);
          const pitch = (panelW - 260) / winCount;
          for (let k = 0; k < winCount; k++) {
            const x = -(panelW - 260) * 0.5 + (k + 0.5) * pitch;
            sh.box(winW + 20, winH + 20, panelD + 2, x, 10, 0, 'windowFrame', { edges: false, radiusMm: 8, exact: true });
            sh.box(winW, winH, panelD + 4, x, 10, 0, 'glass', { edges: false, radiusMm: 5, exact: true });
          }
        }
        mergeGroupMeshesByMaterial(sec);
        for (const child of sec.children) child.userData.isDynamicPart = true;
        sections.push(sec);
        pivot.add(sec);
      }

      const kinematics: GarageDoorKinematics = {
        inwardSign: -1,
        inwardNormal2D: [0, -1],
        openingCenterMm: [0, 0],
        trackBaseZM: mm(trackBaseZMm),
        doorClearHeightM: mm(doorClearHMm),
        sectionHeightM: mm(sectionPitchMm),
        panelVisualHeightM: mm(panelVisualH),
        doorwayClearWidthM: mm(w),
        doorwayClearHeightM: mm(h),
        doorwayVolumeInwardM: mm(Math.abs(trackBaseZMm) + panelD * 0.5),
        doorwayVolumeOutwardM: mm(casingD * 0.5),
        sectionCount,
        travelM: mm(doorClearHMm + 180),
      };
      pivot.userData = {
        openingPivot: true,
        openingKind: 'garage_door',
        openFraction: 0,
        garageKinematics: kinematics,
        garageSections: sections,
      };
      applyGarageDoorOpenFraction(pivot, 0);
      g.add(pivot);
      g.userData.garagePivot = pivot;
      g.userData.garageSections = sections;
      g.userData.garageKinematics = kinematics;
      return g;
    }, { mountType: 'opening', pivotY: 'bottom', pivotZ: 'center', ignoreFloorCollision: true }),

  defineAsset('swimming_pool', '泳池水体与池底灯', 'Smart Architectural Swimming Pool', 'balcony',
    [[4200, 2600, 180], [2200, 1600, 120], [9000, 5200, 320]],
    ['泳池', '游泳池', '泳池水体', '水下灯', '池底灯', '景观泳池', 'pool', 'swimming pool', 'piscina'],
    '度假别墅级下沉式 3D 泳池水体与智能池底灯系统，含浅色石材压顶池沿、湛蓝焦散马赛克池床、浅石三级入水台阶与 clearcoat 清漆反光微涟漪水面。',
    ({ size: { width: w, depth: d, height: h }, materials }) => {
      const g = new THREE.Group();
      g.name = 'swimming_pool_asset_root';
      const hw = w * 0.5;
      const hd = d * 0.5;
      const poolRig = buildSwimmingPoolAssembly({
        id: 'asset_pool',
        name: '智能景观泳池',
        type: 'pool',
        polygon: [
          [-hw, -hd],
          [hw, -hd],
          [hw, hd],
          [-hw, hd],
        ],
        // Assembly: 55 mm foundation + 40 mm upstand. Allow 30 mm for coping.
        floorElevationMm: h - 125,
      });
      if (poolRig) {
        poolRig.group.position.y = 0.055;
        g.add(poolRig.group);
        const tiles = new THREE.Group();
        const hlp = createFallbackHelpers(tiles, materials, false);
        const rim = clamp(Math.round(Math.min(w, d) * 0.1), 110, 240);
        // Independent eased limestone slabs meet at a true 4 mm open joint.
        for (const side of [-1, 1]) {
          const nx = Math.max(3, Math.round(w / 590));
          const nz = Math.max(2, Math.round((d - 2 * rim) / 590));
          const pitchX = w / nx, pitchZ = (d - 2 * rim) / nz;
          for (let i = 0; i < nx; i++) {
            hlp.box(pitchX - 4, 30, rim, -hw + (i + 0.5) * pitchX, h - 15, side * (hd - rim * 0.5), 'stoneCounter', { radiusMm: 4 });
          }
          for (let i = 0; i < nz; i++) {
            hlp.box(rim, 30, pitchZ - 4, side * (hw - rim * 0.5), h - 15, -hd + rim + (i + 0.5) * pitchZ, 'stoneCounter', { radiusMm: 4 });
          }
        }
        const steps = poolRig.group.children.find(child => child.userData.poolPart === 'entry_steps');
        if (steps) {
          const bounds = new THREE.Box3().setFromObject(steps);
          const runX = w >= d;
          const tread = (runX ? bounds.max.x - bounds.min.x : bounds.max.z - bounds.min.z) * 1000 / 3;
          const width = (runX ? bounds.max.z - bounds.min.z : bounds.max.x - bounds.min.x) * 1000;
          const sx = bounds.min.x * 1000, sz = bounds.min.z * 1000;
          for (let i = 0; i < 3; i++) {
            const top = h - 70 + [25, 5, -14][i];
            const offset = (i + 0.5) * tread;
            hlp.box(runX ? tread - 5 : width, 8, runX ? width : tread - 5, sx + (runX ? offset : width / 2),
              top + 3, sz + (runX ? width / 2 : offset), 'stoneCounter', { radiusMm: 3 });
          }
        }
        mergeGroupMeshesByMaterial(tiles);
        tiles.name = 'pool_limestone_coping_and_treads';
        g.add(tiles);
        poolRig.copingMat.color.setHex(0x736f67);
        poolRig.waterMat.color.setHex(0x56adba);
        poolRig.waterMat.opacity = 0.48;
        poolRig.basinFloorMat.color.setHex(0x7cc6c8);
        poolRig.basinWallMat.color.setHex(0x3d949d);
        g.userData.poolWaterRig = poolRig;
        g.userData.ownedMaterials = poolRig.ownedMaterials;
        g.userData.ownedTextures = poolRig.ownedTextures;
      }
      return g;
    }, { mountType: 'floor', pivotY: 'bottom', pivotZ: 'center', ignoreFloorCollision: true }),

  defineAsset('entry_steps', '独栋室外入户台阶', 'Exterior Villa Entry Steps', 'architectural',
    [[2200, 1680, 720], [1000, 900, 320], [5600, 3600, 1400]],
    ['入户台阶', '室外台阶', '玄关踏步', '门廊台阶', '别墅台阶', '室外踏步', '台阶', 'entry steps', 'porch steps', 'exterior steps', 'entrance steps', 'villa steps'],
    '建筑级雕塑感多级石灰岩室外入户踏步，含 4–5 级微倒角悬浮踏面、柔和阴角内退踢脚、两侧石材收边挡墙、暗青铜防滑嵌条及夜间柔和点亮的踏步暗藏暖光灯带，支持贴地精准落位零穿模零浮空。',
    buildEntrySteps, { mountType: 'floor', pivotY: 'bottom', pivotZ: 'center', ignoreFloorCollision: true }),
];
