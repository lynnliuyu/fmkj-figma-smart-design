import * as THREE from 'three';
import { clamp, mm } from '../core/geometryUtils';
import { mergeGroupMeshesByMaterial } from '../core/meshMerge';
import { buildSwimmingPoolAssembly } from '../core/poolWaterBuilder';
import type { AssetBuildContext } from '../core/types';
import { applyGarageDoorOpenFraction, type GarageDoorKinematics } from '../core/wallBuilder';
import { createMaterialPartBuilder, finalizeMergedSubgroup } from './builderPrimitives';
import { createFallbackHelpers } from './parametricPlaceholder';
import { getVillaOutdoorPalette } from './villaOutdoorPalette';

export function buildSwimmingPoolAsset(ctx: AssetBuildContext): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  const { materials, params } = ctx;
  const pal = getVillaOutdoorPalette(materials);
  const nightGlow = params?.nightGlow !== false;

  const g = new THREE.Group();
  g.name = 'swimming_pool_asset_root';
  const hw = w * 0.5, hd = d * 0.5;
  const poolRig = buildSwimmingPoolAssembly({
    id: 'asset_pool', name: '智能景观泳池', type: 'pool',
    polygon: [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]],
    floorElevationMm: h - 125,
  });

  if (poolRig) {
    poolRig.group.position.y = 0.055;
    g.add(poolRig.group);

    const tiles = new THREE.Group();
    const { addBox: addCoping } = createMaterialPartBuilder(tiles, materials, 'stoneCounter');
    const rim = clamp(Math.round(Math.min(w, d) * 0.1), 110, 240), copingH = 30;
    const nx = Math.max(3, Math.round(w / 590)), nz = Math.max(2, Math.round(Math.max(200, d - 2 * rim) / 590));
    const pitchX = w / nx, pitchZ = Math.max(120, d - 2 * rim) / nz;
    const trimH = Math.min(14, Math.max(8, h * 0.08));

    for (const side of [-1, 1] as const) {
      for (let i = 0; i < nx; i++) addCoping(pitchX - 4, copingH, rim, -hw + (i + 0.5) * pitchX, h - copingH * 0.5, side * (hd - rim * 0.5), pal.limestone, 4);
      for (let i = 0; i < nz; i++) addCoping(rim, copingH, pitchZ - 4, side * (hw - rim * 0.5), h - copingH * 0.5, -hd + rim + (i + 0.5) * pitchZ, pal.limestone, 4);
      addCoping(w - 6, trimH, 6, 0, trimH * 0.5 + 1, side * (hd - 3), pal.bronzeTrim);
      addCoping(6, trimH, Math.max(60, d - 14), side * (hw - 3), trimH * 0.5 + 1, 0, pal.bronzeTrim);
    }

    const steps = poolRig.group.children.find((child) => child.userData.poolPart === 'entry_steps');
    if (steps) {
      const bounds = new THREE.Box3().setFromObject(steps);
      const runX = w >= d;
      const tread = ((runX ? bounds.max.x - bounds.min.x : bounds.max.z - bounds.min.z) * 1000) / 3;
      const width = (runX ? bounds.max.z - bounds.min.z : bounds.max.x - bounds.min.x) * 1000;
      const sx = bounds.min.x * 1000, sz = bounds.min.z * 1000;
      for (let i = 0; i < 3; i++) {
        const offset = (i + 0.5) * tread;
        addCoping(runX ? tread - 5 : width, 8, runX ? width : tread - 5, sx + (runX ? offset : width / 2), h - 67 + [25, 5, -14][i], sz + (runX ? width / 2 : offset), pal.limestone, 3);
      }
    }

    mergeGroupMeshesByMaterial(tiles);
    tiles.name = 'pool_limestone_coping_and_treads';
    g.add(tiles);

    const innerW = Math.max(240, w - rim * 2 - 14), innerD = Math.max(240, d - rim * 2 - 14);
    const ledGroup = new THREE.Group();
    const led = createMaterialPartBuilder(ledGroup, materials, 'mep');
    const stripY = Math.max(24, h - copingH - 12), ledMat = nightGlow ? pal.poolLedAqua : pal.poolLedOff;
    for (const side of [-1, 1] as const) {
      led.addBox(innerW, 10, 10, 0, stripY, side * (innerD * 0.5 - 5), ledMat);
      led.addBox(10, 10, Math.max(60, innerD - 20), side * (innerW * 0.5 - 5), stripY, 0, ledMat);
    }
    finalizeMergedSubgroup(g, ledGroup, 'pool_underwater_led_strip', {
      noShadows: true, renderOrder: 3, userData: { isEmbeddedLightStrip: true, embeddedStripZone: 'cabinet_under' },
    });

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

export function buildSectionalGarageDoor(ctx: AssetBuildContext, opts?: { doubleBay?: boolean }): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  const { materials, showEdges } = ctx;
  const doubleBay = opts?.doubleBay === true || w >= 4200;
  const g = new THREE.Group();
  g.name = doubleBay ? 'garage_door_double_asset_root' : 'garage_door_asset_root';
  const edges = showEdges !== false;

  const jambW = doubleBay ? 62 : 54, headerH = doubleBay ? 68 : 60, casingD = clamp(d * 0.46, 96, 185);
  const doorClearHMm = Math.max(1200, h - headerH - 22), sectionCount = 6;
  const sectionPitchMm = (doorClearHMm - 14) / sectionCount, panelVisualH = Math.max(120, sectionPitchMm - 4), panelD = 26;
  const railX = Math.max(240, w * 0.5 - jambW - 14), trackBaseZMm = -(casingD * 0.5 + panelD * 0.5 + 10);
  const rollerBoxH = doubleBay ? 76 : 68, rollerBoxD = Math.max(40, d - casingD - 2);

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
  const clearSpan = Math.max(400, w - jambW * 2);
  fhlp.box(clearSpan, headerH, casingD, 0, h - headerH * 0.5, 0, 'windowFrame', { exact: true });
  fhlp.box(clearSpan, rollerBoxH, rollerBoxD, 0, doorClearHMm + 14 + rollerBoxH * 0.5, -(casingD * 0.5 + rollerBoxD * 0.5 + 2), 'applianceGunmetal', { radiusMm: 6, exact: true });
  if (doubleBay) fhlp.box(clearSpan, 14, casingD + 16, 0, h - 7, 6, 'applianceGunmetal', { edges: false, exact: true });
  mergeGroupMeshesByMaterial(frameGroup);
  g.add(frameGroup);

  const panelW = Math.max(800, 2 * (railX - 12));
  const pivot = new THREE.Group();
  pivot.name = 'garage_door_asset_pivot';
  const sections: THREE.Group[] = [];
  for (let i = 0; i < sectionCount; i++) {
    const sec = new THREE.Group();
    sec.name = `garage_asset_section_${i}`;
    const sh = createFallbackHelpers(sec, materials, edges);
    sh.box(panelW, panelVisualH, panelD - 8, 0, 0, 0, 'windowFrame', { radiusMm: 3, edges: false, exact: true });
    const ribCount = i === sectionCount - 1 ? 1 : 3, pitch = panelVisualH / ribCount;
    for (let k = 0; k < ribCount; k++) sh.box(panelW - 6, pitch - 5, panelD, 0, (k - (ribCount - 1) * 0.5) * pitch, 0, 'fridgeBody', { radiusMm: 5, edges: false, exact: true });
    if (doubleBay && i < sectionCount - 1) sh.box(10, panelVisualH - 4, panelD + 1.5, 0, 0, 0, 'windowFrame', { edges: false, exact: true });
    if (!i) sh.box(panelW, 12, panelD + 3, 0, -panelVisualH * 0.5 + 6, 0, 'deviceAccent', { edges: false });
    if (i === sectionCount - 1) {
      const winCount = w >= 5600 ? 6 : doubleBay ? 4 : 2;
      const winSpan = Math.max(400, panelW - (doubleBay ? 320 : 260)), winPitch = winSpan / winCount;
      const winW = clamp(winPitch - 72, 220, 760), winH = Math.min(112, panelVisualH * 0.38);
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
    inwardSign: -1, inwardNormal2D: [0, -1], openingCenterMm: [0, 0],
    trackBaseZM: mm(trackBaseZMm), doorClearHeightM: mm(doorClearHMm), sectionHeightM: mm(sectionPitchMm),
    panelVisualHeightM: mm(panelVisualH), doorwayClearWidthM: mm(w), doorwayClearHeightM: mm(h),
    doorwayVolumeInwardM: mm(Math.abs(trackBaseZMm) + panelD * 0.5), doorwayVolumeOutwardM: mm(casingD * 0.5),
    sectionCount, travelM: mm(doorClearHMm + 180),
  };
  pivot.userData = { openingPivot: true, openingKind: 'garage_door', openFraction: 0, garageKinematics: kinematics, garageSections: sections };
  applyGarageDoorOpenFraction(pivot, 0);
  g.add(pivot);
  Object.assign(g.userData, { garagePivot: pivot, garageSections: sections, garageKinematics: kinematics });
  return g;
}

export function buildOutdoorDiningTable(ctx: AssetBuildContext): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  const pal = getVillaOutdoorPalette(ctx.materials);
  const g = new THREE.Group();
  g.name = 'outdoor_dining_table_root';
  const { addBox } = createMaterialPartBuilder(g, ctx.materials, 'furniture');

  const topT = clamp(h * 0.055, 34, 46), apronH = clamp(h * 0.068, 42, 56);
  const legH = Math.max(300, h - topT - apronH * 0.35);
  const frameInsetX = clamp(w * 0.045, 55, 95), frameInsetZ = clamp(d * 0.06, 45, 72);
  const topY = h - topT * 0.5, apronY = h - topT - apronH * 0.5;

  const slateStripD = clamp(d * 0.24, 180, 260), sideBandD = Math.max(120, (d - slateStripD - 16) * 0.5);
  const slatsPerSide = clamp(Math.round(sideBandD / 115), 2, 4), slatGap = 6;
  const slatD = (sideBandD - slatGap * (slatsPerSide - 1)) / slatsPerSide;
  const endRailW = 48, plankLen = Math.max(200, w - endRailW * 2 - 8);

  for (const sx of [-1, 1] as const) addBox(endRailW, topT, d - 6, sx * (w * 0.5 - endRailW * 0.5), topY, 0, pal.teak, 4);
  for (const sz of [-1, 1] as const) {
    for (let i = 0; i < slatsPerSide; i++) addBox(plankLen, topT, slatD, 0, topY, sz * (slateStripD * 0.5 + 8 + slatD * 0.5 + i * (slatD + slatGap)), pal.teak, 3.5);
  }
  addBox(plankLen, topT - 2, slateStripD, 0, topY - 0.5, 0, pal.bluestone, 3);

  const apronW = Math.max(200, w - frameInsetX * 2), apronD = Math.max(160, d - frameInsetZ * 2), railT = 26;
  for (const s of [-1, 1] as const) {
    addBox(apronW, apronH, railT, 0, apronY, s * (apronD * 0.5 - railT * 0.5), pal.charcoalMetal, 2);
    addBox(railT, apronH, Math.max(60, apronD - railT * 2), s * (apronW * 0.5 - railT * 0.5), apronY, 0, pal.charcoalMetal, 2);
  }

  const legW = 48, legD = 48, footH = 18;
  const legX = Math.max(120, apronW * 0.5 - legW * 0.5 - 12), legZ = Math.max(100, apronD * 0.5 - legD * 0.5 - 8);
  const strutY = clamp(h * 0.24, 150, 210);
  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      addBox(legW, legH - footH, legD, sx * legX, footH + (legH - footH) * 0.5, sz * legZ, pal.charcoalMetal, 4);
      addBox(legW + 4, footH, legD + 4, sx * legX, footH * 0.5, sz * legZ, pal.bronzeTrim, 2);
    }
    addBox(28, 28, Math.max(60, legZ * 2 - legD), sx * legX, strutY, 0, pal.charcoalMetal, 2);
  }
  addBox(Math.max(120, legX * 2 - legW), 24, 34, 0, strutY, 0, pal.charcoalMetal, 2);

  mergeGroupMeshesByMaterial(g);
  return g;
}

export function buildOutdoorArmchair(ctx: AssetBuildContext): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  const pal = getVillaOutdoorPalette(ctx.materials);
  const g = new THREE.Group();
  g.name = 'outdoor_armchair_root';
  const { addBox, addCyl } = createMaterialPartBuilder(g, ctx.materials, 'furniture');

  const seatBaseY = clamp(h * 0.46, 330, 410), armTopY = clamp(h * 0.81, 560, 680);
  const frameT = 26, legR = 14, footH = 14, insetX = w * 0.5 - 24, insetZ = d * 0.5 - 24;

  for (const sx of [-1, 1] as const) {
    const frontLegH = armTopY - 22 - footH, backLegH = h - 24 - footH;
    addCyl(legR * 0.92, legR, frontLegH, sx * insetX, footH + frontLegH * 0.5, insetZ, pal.charcoalMetal, { segs: 10 });
    addCyl(legR + 2, legR + 2, footH, sx * insetX, footH * 0.5, insetZ, pal.bronzeTrim, { segs: 10 });
    addCyl(legR * 0.92, legR, backLegH, sx * insetX, footH + backLegH * 0.5, -insetZ, pal.charcoalMetal, { segs: 10 });
    addCyl(legR + 2, legR + 2, footH, sx * insetX, footH * 0.5, -insetZ, pal.bronzeTrim, { segs: 10 });
    addBox(frameT, frameT, d - 26, sx * insetX, armTopY - frameT * 0.5, 0, pal.charcoalMetal, 4);
    addBox(frameT + 8, 14, d - 34, sx * insetX, armTopY + 5, 4, pal.teak, 4);
  }
  addBox(w - 28, frameT, d - 28, 0, seatBaseY, 0, pal.charcoalMetal, 4);
  addBox(w - 24, frameT, frameT, 0, h - frameT * 0.5, -insetZ, pal.charcoalMetal, 5);

  const backSlatH = Math.max(120, h - seatBaseY - frameT * 1.4), backSlatY = seatBaseY + frameT * 0.5 + backSlatH * 0.5;
  const backSpanW = Math.max(200, w - 72), backCount = clamp(Math.round(backSpanW / 54), 6, 12);
  for (let i = 0; i < backCount; i++) {
    addBox(12, backSlatH, 10, (backCount === 1 ? 0 : i / (backCount - 1) - 0.5) * backSpanW, backSlatY, -insetZ, pal.rattanWeave, 2);
  }
  const sideSlatH = Math.max(80, armTopY - seatBaseY - frameT * 1.4), sideSlatY = seatBaseY + frameT * 0.5 + sideSlatH * 0.5;
  const sideSpanD = Math.max(140, d - 88), sideCount = clamp(Math.round(sideSpanD / 60), 4, 8);
  for (const sx of [-1, 1] as const) {
    for (let i = 0; i < sideCount; i++) {
      addBox(10, sideSlatH, 12, sx * insetX, sideSlatY, (sideCount === 1 ? 0 : i / (sideCount - 1) - 0.5) * sideSpanD, pal.rattanWeave, 2);
    }
  }

  const cushionT = clamp(h * 0.125, 76, 108), cushionW = Math.max(220, w - 88), cushionD = Math.max(220, d - 76);
  addBox(cushionW, cushionT, cushionD, 0, seatBaseY + frameT * 0.5 + cushionT * 0.5, 10, pal.cushionFabric, 16);
  const backCushionH = Math.max(140, h - (seatBaseY + cushionT) - 42), backCushionT = clamp(d * 0.16, 85, 125);
  const backPillow = addBox(cushionW - 14, backCushionH, backCushionT, 0, seatBaseY + frameT * 0.5 + cushionT + backCushionH * 0.48, -insetZ + backCushionT * 0.5 + 16, pal.cushionFabric, 18);
  if (backPillow) backPillow.rotation.x = -0.14;

  mergeGroupMeshesByMaterial(g);
  return g;
}
