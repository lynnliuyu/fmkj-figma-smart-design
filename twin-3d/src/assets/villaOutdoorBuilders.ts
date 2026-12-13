import * as THREE from 'three';
import { clamp, mm } from '../core/geometryUtils';
import { mergeGroupMeshesByMaterial } from '../core/meshMerge';
import { buildSwimmingPoolAssembly } from '../core/poolWaterBuilder';
import type { AssetBuildContext } from '../core/types';
import { applyGarageDoorOpenFraction, type GarageDoorKinematics } from '../core/wallBuilder';
import { createFallbackHelpers } from './parametricPlaceholder';
import { getVillaOutdoorPalette } from './villaOutdoorPalette';

/**
 * 现代矩形泳池（`swimming_pool`）：
 * 清澈蓝绿水体微光面 + 浅灰石灰岩池壁与池畔压顶甲板 + 三级入水石材踏步 + 夜景水下内檐柔和漫反射灯带；
 * 严格支持按房间/任意宽高比例缩放不变形，保留 `poolWaterRig` 与 Asset Lab 特效 100% 兼容。
 */
export function buildSwimmingPoolAsset(ctx: AssetBuildContext): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  const { materials, params } = ctx;
  const pal = getVillaOutdoorPalette(materials);
  const studio = params?.assetLabDetail === true;
  const nightGlow = params?.nightGlow !== false;
  void studio;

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
    // Assembly: 55 mm foundation + 40 mm upstand; leave 30 mm for eased limestone coping slabs.
    floorElevationMm: h - 125,
  });

  if (poolRig) {
    poolRig.group.position.y = 0.055;
    g.add(poolRig.group);

    const tiles = new THREE.Group();
    const hlp = createFallbackHelpers(tiles, materials, false);
    const rim = clamp(Math.round(Math.min(w, d) * 0.1), 110, 240);
    const copingH = 30;
    const addCopingBox = (
      bw: number,
      bh: number,
      bd: number,
      x: number,
      y: number,
      z: number,
      mat: THREE.Material,
      radiusMm = 3.5
    ) => {
      if (bw < 2 || bh < 2 || bd < 2) return;
      const m = hlp.box(bw, bh, bd, x, y, z, 'stoneCounter', { edges: false, exact: true, radiusMm });
      m.material = mat;
    };

    // 浅灰石灰岩微倒角池畔压顶石板（4 mm 建筑对缝，任意尺寸等距排布不变形）
    const nx = Math.max(3, Math.round(w / 590));
    const nz = Math.max(2, Math.round(Math.max(200, d - 2 * rim) / 590));
    const pitchX = w / nx;
    const pitchZ = Math.max(120, d - 2 * rim) / nz;
    for (const side of [-1, 1] as const) {
      for (let i = 0; i < nx; i++) {
        addCopingBox(
          pitchX - 4,
          copingH,
          rim,
          -hw + (i + 0.5) * pitchX,
          h - copingH * 0.5,
          side * (hd - rim * 0.5),
          pal.limestone,
          4
        );
      }
      for (let i = 0; i < nz; i++) {
        addCopingBox(
          rim,
          copingH,
          pitchZ - 4,
          side * (hw - rim * 0.5),
          h - copingH * 0.5,
          -hd + rim + (i + 0.5) * pitchZ,
          pal.limestone,
          4
        );
      }
    }

    // 池畔外沿暗青铜收边踢脚压条（强化现代建筑池体轮廓）
    const trimH = Math.min(14, Math.max(8, h * 0.08));
    for (const side of [-1, 1] as const) {
      addCopingBox(w - 6, trimH, 6, 0, trimH * 0.5 + 1, side * (hd - 3), pal.bronzeTrim, 0);
      addCopingBox(6, trimH, Math.max(60, d - 14), side * (hw - 3), trimH * 0.5 + 1, 0, pal.bronzeTrim, 0);
    }

    // 入水三级石材防滑踏步面层
    const steps = poolRig.group.children.find((child) => child.userData.poolPart === 'entry_steps');
    if (steps) {
      const bounds = new THREE.Box3().setFromObject(steps);
      const runX = w >= d;
      const tread = ((runX ? bounds.max.x - bounds.min.x : bounds.max.z - bounds.min.z) * 1000) / 3;
      const width = (runX ? bounds.max.z - bounds.min.z : bounds.max.x - bounds.min.x) * 1000;
      const sx = bounds.min.x * 1000;
      const sz = bounds.min.z * 1000;
      for (let i = 0; i < 3; i++) {
        const top = h - 70 + [25, 5, -14][i];
        const offset = (i + 0.5) * tread;
        addCopingBox(
          runX ? tread - 5 : width,
          8,
          runX ? width : tread - 5,
          sx + (runX ? offset : width / 2),
          top + 3,
          sz + (runX ? width / 2 : offset),
          pal.limestone,
          3
        );
      }
    }

    mergeGroupMeshesByMaterial(tiles);
    tiles.name = 'pool_limestone_coping_and_treads';
    g.add(tiles);

    // 夜景水下内檐柔和漫反射灯带（沿内池四壁压顶挑檐下方合批为 1 DrawCall，接入 cabinet_under 夜景联动）
    const innerW = Math.max(240, w - rim * 2 - 14);
    const innerD = Math.max(240, d - rim * 2 - 14);
    const ledGroup = new THREE.Group();
    const ledHlp = createFallbackHelpers(ledGroup, materials, false);
    const stripY = Math.max(24, h - copingH - 12);
    const stripH = 10;
    const stripT = 10;
    const ledMat = nightGlow ? pal.poolLedAqua : pal.poolLedOff;
    for (const side of [-1, 1] as const) {
      const barX = ledHlp.box(innerW, stripH, stripT, 0, stripY, side * (innerD * 0.5 - stripT * 0.5), 'mep', {
        edges: false,
        exact: true,
      });
      barX.material = ledMat;
      const barZ = ledHlp.box(
        stripT,
        stripH,
        Math.max(60, innerD - stripT * 2),
        side * (innerW * 0.5 - stripT * 0.5),
        stripY,
        0,
        'mep',
        { edges: false, exact: true }
      );
      barZ.material = ledMat;
    }
    mergeGroupMeshesByMaterial(ledGroup);
    ledGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.name = 'pool_underwater_led_strip';
        obj.castShadow = obj.receiveShadow = false;
        obj.renderOrder = 3;
        obj.userData.isEmbeddedLightStrip = true;
        obj.userData.embeddedStripZone = 'cabinet_under';
      }
    });
    g.add(ledGroup);

    poolRig.copingMat.color.setHex(0x8a867e);
    poolRig.waterMat.color.setHex(0x46b3c2);
    poolRig.waterMat.opacity = 0.52;
    poolRig.basinFloorMat.color.setHex(0x6ec3c8);
    poolRig.basinWallMat.color.setHex(0x348f9a);
    g.userData.poolWaterRig = poolRig;
    g.userData.ownedMaterials = poolRig.ownedMaterials;
    g.userData.ownedTextures = poolRig.ownedTextures;
  }

  return g;
}

/**
 * 分段式现代电动卷帘车库门（同时服务 `garage_door` 与双车位宽幅 `garage_door_double`）：
 * 完整门框、暗装门头收卷箱、6 段带加强肋与顶段磨砂采光窗门叶、双车位中分建筑肌理沟槽与完整升降运动学。
 */
export function buildSectionalGarageDoor(
  ctx: AssetBuildContext,
  opts?: { doubleBay?: boolean }
): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  const { materials, showEdges } = ctx;
  const doubleBay = opts?.doubleBay === true || w >= 4200;
  const g = new THREE.Group();
  g.name = doubleBay ? 'garage_door_double_asset_root' : 'garage_door_asset_root';
  const edges = showEdges !== false;
  const hlp = createFallbackHelpers(g, materials, edges);

  const jambW = doubleBay ? 62 : 54;
  const headerH = doubleBay ? 68 : 60;
  const casingD = clamp(d * 0.46, 96, 185);
  const doorClearHMm = Math.max(1200, h - headerH - 22);
  const sectionCount = 6;
  const sectionPitchMm = (doorClearHMm - 14) / sectionCount;
  const panelVisualH = Math.max(120, sectionPitchMm - 4);
  const panelD = 26;
  const railX = Math.max(240, w * 0.5 - jambW - 14);
  const trackBaseZMm = -(casingD * 0.5 + panelD * 0.5 + 10);
  const rollerBoxH = doubleBay ? 76 : 68;
  const rollerBoxD = Math.max(40, d - casingD - 2);

  // 静态门框、双侧重型导轨、红外对射光眼与暗装门头收卷盒（最后合批）
  const frameGroup = new THREE.Group();
  const fhlp = createFallbackHelpers(frameGroup, materials, edges);
  for (const side of [-1, 1] as const) {
    fhlp.box(jambW, h, casingD, side * (w * 0.5 - jambW * 0.5), h * 0.5, 0, 'windowFrame', { exact: true });
    fhlp.box(22, doorClearHMm, 38, side * railX, doorClearHMm * 0.5, trackBaseZMm, 'metal', { radiusMm: 3, exact: true });
    fhlp.box(38, doorClearHMm, 6, side * (railX - 10), doorClearHMm * 0.5, trackBaseZMm + 19, 'applianceGunmetal', { edges: false });
    fhlp.box(7, doorClearHMm, 9, side * (railX - 23), doorClearHMm * 0.5, trackBaseZMm + 23, 'metal', { edges: false });
    for (const y of [155, h - 135]) {
      fhlp.box(40, 54, 44, side * w * 0.472, y, casingD * 0.5 - 20, 'applianceGunmetal', { radiusMm: 5, edges: false });
      fhlp.cyl(9, 9, 9, side * w * 0.472, y, casingD * 0.5, 'deviceAccent', { rotX: Math.PI / 2, edges: false });
    }
  }
  fhlp.box(Math.max(400, w - jambW * 2), headerH, casingD, 0, h - headerH * 0.5, 0, 'windowFrame', { exact: true });
  fhlp.box(
    Math.max(400, w - jambW * 2),
    rollerBoxH,
    rollerBoxD,
    0,
    doorClearHMm + 14 + rollerBoxH * 0.5,
    -(casingD * 0.5 + rollerBoxD * 0.5 + 2),
    'applianceGunmetal',
    { radiusMm: 6, exact: true }
  );
  if (doubleBay) {
    // 双车位宽幅门头顶部水平加强筋与防雨滴水挑檐（居中对称，绝不偏置）
    fhlp.box(Math.max(400, w - jambW * 2), 14, casingD + 16, 0, h - 7, 6, 'applianceGunmetal', { edges: false, exact: true });
  }
  mergeGroupMeshesByMaterial(frameGroup);
  g.add(frameGroup);

  // 6 段可垂直顺滑收卷入盒的卷帘门叶（宽幅双车位居中对称 4/6 扇顶段磨砂采光条窗 + 中缝阴影线）
  const panelW = Math.max(800, 2 * (railX - 12));
  const pivot = new THREE.Group();
  pivot.name = 'garage_door_asset_pivot';
  const sections: THREE.Group[] = [];
  for (let i = 0; i < sectionCount; i++) {
    const sec = new THREE.Group();
    sec.name = `garage_asset_section_${i}`;
    const sh = createFallbackHelpers(sec, materials, edges);
    sh.box(panelW, panelVisualH, panelD - 8, 0, 0, 0, 'windowFrame', { radiusMm: 3, edges: false, exact: true });
    const ribCount = i === sectionCount - 1 ? 1 : 3;
    const pitch = panelVisualH / ribCount;
    for (let k = 0; k < ribCount; k++) {
      const y = (k - (ribCount - 1) * 0.5) * pitch;
      sh.box(panelW - 6, pitch - 5, panelD, 0, y, 0, 'fridgeBody', { radiusMm: 5, edges: false, exact: true });
    }
    if (doubleBay && i < sectionCount - 1) {
      // 双车位竖向对称装饰阴缝（居中 x=0，强调 2-car 建筑对称比例）
      sh.box(10, panelVisualH - 4, panelD + 1.5, 0, 0, 0, 'windowFrame', { edges: false, exact: true });
    }
    if (!i) {
      sh.box(panelW, 12, panelD + 3, 0, -panelVisualH * 0.5 + 6, 0, 'deviceAccent', { edges: false });
    }
    if (i === sectionCount - 1) {
      const winCount = w >= 5600 ? 6 : doubleBay ? 4 : 2;
      const marginX = doubleBay ? 320 : 260;
      const winSpan = Math.max(400, panelW - marginX);
      const winPitch = winSpan / winCount;
      const winW = clamp(winPitch - 72, 220, 760);
      const winH = Math.min(112, panelVisualH * 0.38);
      for (let k = 0; k < winCount; k++) {
        const x = -winSpan * 0.5 + (k + 0.5) * winPitch;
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
  void hlp;
  return g;
}

/**
 * 户外长方形柚木/岩板大餐桌（`outdoor_dining_table`）：
 * 防腐柚木条纹拼板 + 中轴微嵌青石岩板条 + 哑光深炭铝框围裙 + 4 支外倾建筑梯形金属桌腿与暗青铜地脚；
 * 严格遵循 `x ∈ [-w/2, w/2]`, `y ∈ [0, h]`, `z ∈ [-d/2, d/2]`，共享命名材质合批 <= 4 DrawCalls。
 */
export function buildOutdoorDiningTable(ctx: AssetBuildContext): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  const pal = getVillaOutdoorPalette(ctx.materials);
  const g = new THREE.Group();
  g.name = 'outdoor_dining_table_root';
  const hlp = createFallbackHelpers(g, ctx.materials, false);

  const addBox = (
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
    const m = hlp.box(bw, bh, bd, x, y, z, 'furniture', { edges: false, exact: true, radiusMm });
    m.material = mat;
    return m;
  };

  const topT = clamp(h * 0.055, 34, 46);
  const apronH = clamp(h * 0.068, 42, 56);
  const legH = Math.max(300, h - topT - apronH * 0.35);
  const frameInsetX = clamp(w * 0.045, 55, 95);
  const frameInsetZ = clamp(d * 0.06, 45, 72);
  const topY = h - topT * 0.5;
  const apronY = h - topT - apronH * 0.5;

  // 1. 柚木条纹拼板桌面 + 居中微嵌青石岩板装饰条（8 条左右自然拼缝）
  const slateStripD = clamp(d * 0.24, 180, 260);
  const sideBandD = Math.max(120, (d - slateStripD - 16) * 0.5);
  const slatsPerSide = clamp(Math.round(sideBandD / 115), 2, 4);
  const slatGap = 6;
  const slatD = (sideBandD - slatGap * (slatsPerSide - 1)) / slatsPerSide;
  const endRailW = 48;
  const plankLen = Math.max(200, w - endRailW * 2 - 8);

  // 左右端头柚木封边横档
  for (const sx of [-1, 1] as const) {
    addBox(endRailW, topT, d - 6, sx * (w * 0.5 - endRailW * 0.5), topY, 0, pal.teak, 4);
  }
  // 两侧防腐柚木纵条板
  for (const sz of [-1, 1] as const) {
    const bandStart = slateStripD * 0.5 + 8;
    for (let i = 0; i < slatsPerSide; i++) {
      const zc = sz * (bandStart + slatD * 0.5 + i * (slatD + slatGap));
      addBox(plankLen, topT, slatD, 0, topY, zc, pal.teak, 3.5);
    }
  }
  // 居中深青石岩板长条（与柚木平齐微收 1mm 凸显材料对比）
  addBox(plankLen, topT - 2, slateStripD, 0, topY - 0.5, 0, pal.bluestone, 3);

  // 2. 哑光深炭铝框围裙骨架
  const apronW = Math.max(200, w - frameInsetX * 2);
  const apronD = Math.max(160, d - frameInsetZ * 2);
  const railT = 26;
  for (const sz of [-1, 1] as const) {
    addBox(apronW, apronH, railT, 0, apronY, sz * (apronD * 0.5 - railT * 0.5), pal.charcoalMetal, 2);
  }
  for (const sx of [-1, 1] as const) {
    addBox(railT, apronH, Math.max(60, apronD - railT * 2), sx * (apronW * 0.5 - railT * 0.5), apronY, 0, pal.charcoalMetal, 2);
  }

  // 3. 四条外张建筑金属梯形腿 + 横拉杆 + 暗青铜防滑地脚（精准落于 y = 0）
  const legW = 48;
  const legD = 48;
  const footH = 18;
  const legX = Math.max(120, apronW * 0.5 - legW * 0.5 - 12);
  const legZ = Math.max(100, apronD * 0.5 - legD * 0.5 - 8);
  const strutY = clamp(h * 0.24, 150, 210);
  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      addBox(legW, legH - footH, legD, sx * legX, footH + (legH - footH) * 0.5, sz * legZ, pal.charcoalMetal, 4);
      addBox(legW + 4, footH, legD + 4, sx * legX, footH * 0.5, sz * legZ, pal.bronzeTrim, 2);
    }
    // 两端横向稳固拉梁
    addBox(28, 28, Math.max(60, legZ * 2 - legD), sx * legX, strutY, 0, pal.charcoalMetal, 2);
  }
  // 中央纵向隐蔽承重拉梁
  addBox(Math.max(120, legX * 2 - legW), 24, 34, 0, strutY, 0, pal.charcoalMetal, 2);

  mergeGroupMeshesByMaterial(g);
  return g;
}

/**
 * 户外金属/编藤扶手餐椅（`outdoor_armchair`）：
 * 哑光深炭铝管椅架 + 柚木扶手面条 + 环抱式编藤竖向栅格靠背 + 饱满防水软垫与腰枕；
 * 严格遵循 `x ∈ [-w/2, w/2]`, `y ∈ [0, h]`, `z ∈ [-d/2, d/2]`，共享命名材质合批 <= 5 DrawCalls。
 */
export function buildOutdoorArmchair(ctx: AssetBuildContext): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  const pal = getVillaOutdoorPalette(ctx.materials);
  const g = new THREE.Group();
  g.name = 'outdoor_armchair_root';
  const hlp = createFallbackHelpers(g, ctx.materials, false);

  const addBox = (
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
    const m = hlp.box(bw, bh, bd, x, y, z, 'furniture', { edges: false, exact: true, radiusMm });
    m.material = mat;
    return m;
  };
  const addCyl = (
    rTop: number,
    rBot: number,
    ch: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material
  ) => {
    if (rTop < 1 || rBot < 1 || ch < 2) return null;
    const m = hlp.cyl(rTop, rBot, ch, x, y, z, 'metal', { segs: 10, edges: false, exact: true });
    m.material = mat;
    return m;
  };

  const seatBaseY = clamp(h * 0.46, 330, 410);
  const armTopY = clamp(h * 0.81, 560, 680);
  const frameT = 26;
  const legR = 14;
  const footH = 14;
  const insetX = w * 0.5 - 24;
  const insetZ = d * 0.5 - 24;

  // 1. 四支纤细深炭铝管落地腿 + 暗青铜脚垫（精确落于 y = 0）
  for (const sx of [-1, 1] as const) {
    // 前腿直抵扶手
    const frontLegH = armTopY - 22 - footH;
    addCyl(legR * 0.92, legR, frontLegH, sx * insetX, footH + frontLegH * 0.5, insetZ, pal.charcoalMetal);
    addCyl(legR + 2, legR + 2, footH, sx * insetX, footH * 0.5, insetZ, pal.bronzeTrim);
    // 后腿直抵靠背顶框
    const backLegH = h - 24 - footH;
    addCyl(legR * 0.92, legR, backLegH, sx * insetX, footH + backLegH * 0.5, -insetZ, pal.charcoalMetal);
    addCyl(legR + 2, legR + 2, footH, sx * insetX, footH * 0.5, -insetZ, pal.bronzeTrim);
  }

  // 2. 坐框围边 + 扶手框架 + 暖柚木扶手触感嵌条
  addBox(w - 28, frameT, d - 28, 0, seatBaseY, 0, pal.charcoalMetal, 4);
  for (const sx of [-1, 1] as const) {
    addBox(frameT, frameT, d - 26, sx * insetX, armTopY - frameT * 0.5, 0, pal.charcoalMetal, 4);
    addBox(frameT + 8, 14, d - 34, sx * insetX, armTopY + 5, 4, pal.teak, 4);
  }
  // 靠背顶横梁
  addBox(w - 24, frameT, frameT, 0, h - frameT * 0.5, -insetZ, pal.charcoalMetal, 5);

  // 3. 环抱式编藤竖向格栅（背面 + 两侧扶手下方）
  const backSlatH = Math.max(120, h - seatBaseY - frameT * 1.4);
  const backSlatY = seatBaseY + frameT * 0.5 + backSlatH * 0.5;
  const backSpanW = Math.max(200, w - 72);
  const backCount = clamp(Math.round(backSpanW / 54), 6, 12);
  for (let i = 0; i < backCount; i++) {
    const t = backCount === 1 ? 0 : i / (backCount - 1) - 0.5;
    addBox(12, backSlatH, 10, t * backSpanW, backSlatY, -insetZ, pal.rattanWeave, 2);
  }
  const sideSlatH = Math.max(80, armTopY - seatBaseY - frameT * 1.4);
  const sideSlatY = seatBaseY + frameT * 0.5 + sideSlatH * 0.5;
  const sideSpanD = Math.max(140, d - 88);
  const sideCount = clamp(Math.round(sideSpanD / 60), 4, 8);
  for (const sx of [-1, 1] as const) {
    for (let i = 0; i < sideCount; i++) {
      const t = sideCount === 1 ? 0 : i / (sideCount - 1) - 0.5;
      addBox(10, sideSlatH, 12, sx * insetX, sideSlatY, t * sideSpanD, pal.rattanWeave, 2);
    }
  }

  // 4. 防水坐垫 + 斜靠软背枕（饱满倒角，严控在框架内零穿模）
  const cushionT = clamp(h * 0.125, 76, 108);
  const cushionW = Math.max(220, w - 88);
  const cushionD = Math.max(220, d - 76);
  addBox(cushionW, cushionT, cushionD, 0, seatBaseY + frameT * 0.5 + cushionT * 0.5, 10, pal.cushionFabric, 16);

  const backCushionH = Math.max(140, h - (seatBaseY + cushionT) - 42);
  const backCushionT = clamp(d * 0.16, 85, 125);
  const backPillow = addBox(
    cushionW - 14,
    backCushionH,
    backCushionT,
    0,
    seatBaseY + frameT * 0.5 + cushionT + backCushionH * 0.48,
    -insetZ + backCushionT * 0.5 + 16,
    pal.cushionFabric,
    18
  );
  if (backPillow) backPillow.rotation.x = -0.14;

  mergeGroupMeshesByMaterial(g);
  return g;
}

