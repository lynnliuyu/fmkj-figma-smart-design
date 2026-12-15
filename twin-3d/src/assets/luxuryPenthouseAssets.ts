import * as THREE from 'three';
import { clamp, mm } from '../core/geometryUtils';
import { mergeGroupMeshesByMaterial } from '../core/meshMerge';
import type { AssetBuildContext, AssetDefinition } from '../core/types';
import { createCachedPalette, createMaterialPartBuilder, finalizeMergedSubgroup, makeNamedStdMat, makeProceduralDataTex } from './builderPrimitives';
import { defineAsset } from './parametricPlaceholder';

const getLuxuryPenthousePalette = createCachedPalette('stoneCounter', () => {
  const steelTex = makeProceduralDataTex(96, 96, 2, 2, (x, y, u, v) => {
    const l = clamp(Math.round(230 + Math.sin(u * 23 + ((x * 17) % 7) * 0.25) * 4.5 + (((x * 41 + y * 3) % 13) - 6) * 0.85 + Math.cos(v * 2) * 3), 206, 248);
    return [l, clamp(l + 1, 0, 255), clamp(l + 3, 0, 255)];
  });
  const oakTex = makeProceduralDataTex(96, 96, 2, 2, (x, y, u, v) => {
    const g = Math.sin(v * 11 + Math.sin(u * 2) * 0.6) * 7.5 + Math.cos(v * 24 + u * 2) * 3.2 + (((x * 13 + y * 31) % 9) - 4) * 0.9;
    return [clamp(Math.round(224 + g), 188, 246), clamp(Math.round(213 + g * 0.9), 178, 236), clamp(Math.round(196 + g * 0.78), 162, 222)];
  });
  const cashmereTex = makeProceduralDataTex(64, 64, 3, 3, (x, y) => {
    const l = clamp(Math.round(236 + (((x * 29 + y * 53) % 11) - 5) * 0.9), 222, 248);
    return [l, Math.round(l * 0.99), Math.round(l * 0.97)];
  });
  const showcaseGlass = new THREE.MeshPhysicalMaterial({
    color: 0xe4eef4, metalness: 0.06, roughness: 0.06, clearcoat: 1.0, clearcoatRoughness: 0.04, transparent: true, opacity: 0.28, depthWrite: false,
  });
  showcaseGlass.name = 'LuxuryPenthouse_ShowcaseGlass';
  return {
    brushedSteel: makeNamedStdMat('LuxuryPenthouse_BrushedSteel', { color: 0xcbd0d7, metalness: 0.84, roughness: 0.28, map: steelTex, bumpMap: steelTex, bumpScale: 0.0008 }),
    satinSteelLeaf: makeNamedStdMat('LuxuryPenthouse_SatinSteelLeaf', { color: 0xdbe0e6, metalness: 0.8, roughness: 0.24, map: steelTex, bumpMap: steelTex, bumpScale: 0.0006 }),
    darkTitanium: makeNamedStdMat('LuxuryPenthouse_DarkTitanium', { color: 0x2b2f36, metalness: 0.68, roughness: 0.36 }),
    champagneBronze: makeNamedStdMat('LuxuryPenthouse_ChampagneBronze', { color: 0xbba380, metalness: 0.76, roughness: 0.3 }),
    indicatorGlow: makeNamedStdMat('LuxuryPenthouse_IndicatorGlow', { color: 0xfff1d6, emissive: 0xffcb7d, emissiveIntensity: 1.5, roughness: 0.18, metalness: 0.05 }),
    cashmereBody: makeNamedStdMat('LuxuryPenthouse_CashmereBody', { color: 0xe3ded5, roughness: 0.62, metalness: 0.02, map: cashmereTex }),
    lightOak: makeNamedStdMat('LuxuryPenthouse_LightOak', { color: 0xcab69c, roughness: 0.56, metalness: 0.03, map: oakTex, bumpMap: oakTex, bumpScale: 0.0012 }),
    velvetTaupe: makeNamedStdMat('LuxuryPenthouse_VelvetTaupe', { color: 0x958a7e, roughness: 0.92, metalness: 0.01 }),
    jewelryAccent: makeNamedStdMat('LuxuryPenthouse_JewelryAccent', { color: 0xede7de, roughness: 0.44, metalness: 0.1 }),
    showcaseGlass,
    textures: [steelTex, oakTex, cashmereTex],
  };
});

function makeRoundedPlanExtrusion(widthMm: number, depthMm: number, thicknessMm: number, cornerRadiusMm: number, bevelMm = 0): THREE.BufferGeometry {
  const b = clamp(bevelMm, 0, Math.min(thicknessMm * 0.22, cornerRadiusMm * 0.35));
  const hw = Math.max(12, widthMm * 0.5 - b), hd = Math.max(12, depthMm * 0.5 - b);
  const r = clamp(cornerRadiusMm - b, 2, Math.min(hw - 1, hd - 1)), coreDepth = Math.max(2, thicknessMm - b * 2);
  const s = new THREE.Shape();
  s.moveTo(-mm(hw - r), -mm(hd)); s.lineTo(mm(hw - r), -mm(hd));
  s.absarc(mm(hw - r), -mm(hd - r), mm(r), -Math.PI * 0.5, 0, false);
  s.lineTo(mm(hw), mm(hd - r));
  s.absarc(mm(hw - r), mm(hd - r), mm(r), 0, Math.PI * 0.5, false);
  s.lineTo(-mm(hw - r), mm(hd));
  s.absarc(-mm(hw - r), mm(hd - r), mm(r), Math.PI * 0.5, Math.PI, false);
  s.lineTo(-mm(hw), -mm(hd - r));
  s.absarc(-mm(hw - r), -mm(hd - r), mm(r), Math.PI, Math.PI * 1.5, false);
  s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: mm(coreDepth), curveSegments: 14, bevelEnabled: b >= 1.5, bevelThickness: mm(b), bevelSize: mm(b), bevelSegments: 2 });
  geo.rotateX(-Math.PI * 0.5); geo.translate(0, -mm(coreDepth * 0.5), 0); geo.computeVertexNormals();
  return geo;
}

function buildElevatorDoor(ctx: AssetBuildContext): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size, pal = getLuxuryPenthousePalette(ctx.materials);
  const g = new THREE.Group(); g.name = 'elevator_door_root';
  const { addBox, addCyl } = createMaterialPartBuilder(g, ctx.materials, 'metal', { minDim: 1.5 });
  const casingD = Math.max(88, d - 8), jambW = clamp(w * 0.105, 95, 165), headerH = clamp(h * 0.088, 160, 230), sillH = 14;
  const clearW = Math.max(540, w - jambW * 2), clearH = Math.max(1700, h - headerH - sillH), jambH = h - sillH;

  addBox(w, sillH, casingD, 0, sillH * 0.5, casingD * 0.5, pal.darkTitanium);
  for (const frac of [0.4, 0.52]) addBox(clearW + 16, 3, 6, 0, sillH + 1.5, casingD * frac, pal.brushedSteel);
  addBox(w - 14, h - sillH - 8, 12, 0, sillH + (h - sillH - 8) * 0.5, 6, pal.darkTitanium);
  for (const sx of [-1, 1] as const) {
    addBox(jambW, jambH, casingD, sx * (w - jambW) * 0.5, sillH + jambH * 0.5, casingD * 0.5, pal.brushedSteel, 3);
    addBox(8, clearH, casingD * 0.56, sx * (clearW * 0.5 + 4), sillH + clearH * 0.5, casingD * 0.68, pal.darkTitanium);
  }
  addBox(clearW, headerH, casingD, 0, h - headerH * 0.5, casingD * 0.5, pal.brushedSteel, 3);
  addBox(clearW + jambW * 0.3, 6, 8, 0, sillH + clearH + 3, casingD - 2, pal.champagneBronze);

  const leafGap = 8, leafW = Math.max(240, (clearW - leafGap - 4) * 0.5), leafH = Math.max(1680, clearH - 4), leafD = 32;
  const leafZ = casingD * 0.56, leafY = sillH + 2 + leafH * 0.5;
  for (const sx of [-1, 1] as const) {
    addBox(leafW, leafH, leafD, sx * (leafGap + leafW) * 0.5, leafY, leafZ, pal.satinSteelLeaf, 2.5);
    addBox(4, leafH - 12, 4, sx * (leafGap * 0.5 + 3), leafY, leafZ + leafD * 0.5 + 1, pal.champagneBronze);
  }
  addBox(leafGap - 1, leafH - 6, leafD - 8, 0, leafY, leafZ - 2, pal.darkTitanium);

  const signW = clamp(clearW * 0.28, 220, 310), signH = clamp(headerH * 0.39, 58, 82), signY = h - headerH * 0.5;
  addBox(signW + 10, signH + 10, 6, 0, signY, casingD + 2, pal.champagneBronze, 2);
  addBox(signW, signH, 6, 0, signY, casingD + 4, pal.darkTitanium, 1.5);

  const glowGroup = new THREE.Group();
  const { addBox: addGlowBox } = createMaterialPartBuilder(glowGroup, ctx.materials, 'mep', { minDim: 1 });
  const glow = (bw: number, bh: number, bd: number, x: number, y: number, z: number, rz = 0) => {
    const m = addGlowBox(bw, bh, bd, x, y, z, pal.indicatorGlow);
    if (m) { m.rotation.z = rz; m.castShadow = m.receiveShadow = false; }
  };
  const glowZ = casingD + 7.2, ax = -signW * 0.25, d2x = signW * 0.24;
  glow(16, 4.5, 1.6, ax - 5, signY + 3, glowZ, Math.PI * 0.25);
  glow(16, 4.5, 1.6, ax + 5, signY + 3, glowZ, -Math.PI * 0.25);
  glow(4.5, 18, 1.6, ax, signY - 3, glowZ);
  glow(2.5, signH * 0.44, 1.4, -signW * 0.05, signY, glowZ);
  glow(5, 28, 1.6, signW * 0.09, signY, glowZ);
  for (const dy of [12, 0, -12]) glow(18, 4.5, 1.6, d2x, signY + dy, glowZ);
  for (const dx of [-7.5, 7.5]) glow(4.5, 28, 1.6, d2x + dx, signY, glowZ);

  const callX = w * 0.5 - jambW * 0.5, callY = clamp(h * 0.46, 980, 1140), callW = clamp(jambW * 0.46, 52, 74);
  addBox(callW + 6, 210, 5, callX, callY, casingD + 1.5, pal.champagneBronze, 2);
  addBox(callW, 204, 5, callX, callY, casingD + 3.5, pal.darkTitanium, 1.5);
  for (const [dy, ringMat] of [[34, pal.indicatorGlow], [-34, pal.champagneBronze]] as const) {
    addCyl(14.5, 14.5, 2.2, callX, callY + dy, casingD + 6.4, ringMat, { rotX: Math.PI * 0.5 });
    addCyl(10.5, 10.5, 3.2, callX, callY + dy, casingD + 6.9, pal.satinSteelLeaf, { rotX: Math.PI * 0.5 });
  }
  mergeGroupMeshesByMaterial(g);
  finalizeMergedSubgroup(g, glowGroup, 'elevator_floor_indicator_glow', { noShadows: true });
  return g;
}

function buildClosetIsland(ctx: AssetBuildContext): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size, pal = getLuxuryPenthousePalette(ctx.materials);
  const g = new THREE.Group(); g.name = 'closet_island_root';
  const { addBox, addCyl } = createMaterialPartBuilder(g, ctx.materials, 'cabinet', { minDim: 1.5 });
  const plinthH = clamp(h * 0.084, 58, 80), showcaseH = clamp(h * 0.175, 130, 168);
  const bodyH = Math.max(360, h - plinthH - showcaseH), bodyTopY = plinthH + bodyH, frameT = 14, cornerW = 28;

  addBox(w - 72, plinthH, d - 72, 0, plinthH * 0.5, 0, pal.darkTitanium);
  addBox(w - 30, bodyH, d - 30, 0, plinthH + bodyH * 0.5, 0, pal.darkTitanium);
  for (const sx of [-1, 1] as const) for (const sz of [-1, 1] as const) {
    addBox(cornerW, bodyH, cornerW, sx * (w - cornerW) * 0.5, plinthH + bodyH * 0.5, sz * (d - cornerW) * 0.5, pal.cashmereBody, 2.5);
  }
  const sideSpanZ = Math.max(120, d - cornerW * 2 - 8), slatCount = clamp(Math.round(sideSpanZ / 42), 6, 16), slatPitch = sideSpanZ / slatCount;
  for (const sx of [-1, 1] as const) {
    addBox(12, bodyH - 6, sideSpanZ + 6, sx * (w * 0.5 - 18), plinthH + bodyH * 0.5, 0, pal.darkTitanium);
    for (let i = 0; i < slatCount; i++) addBox(14, bodyH - 8, slatPitch * 0.58, sx * (w * 0.5 - 7), plinthH + bodyH * 0.5, -sideSpanZ * 0.5 + (i + 0.5) * slatPitch, pal.lightOak, 2.5);
  }
  const frontSpanW = Math.max(240, w - cornerW * 2 - 10), cols = w >= 1220 ? 2 : 1, gap = 5;
  const drawerW = (frontSpanW - gap * (cols - 1)) / cols, drawerH = (bodyH - 12 - gap * 2) / 3, pullW = clamp(drawerW * 0.34, 120, 260);
  for (const sz of [-1, 1] as const) for (let c = 0; c < cols; c++) {
    const dx = -frontSpanW * 0.5 + drawerW * 0.5 + c * (drawerW + gap);
    for (let r = 0; r < 3; r++) {
      const dy = plinthH + 6 + drawerH * 0.5 + r * (drawerH + gap);
      addBox(drawerW, drawerH, 18, dx, dy, sz * (d * 0.5 - 9), pal.cashmereBody, 2.5);
      addBox(pullW, 9, 12, dx, dy + drawerH * 0.24, sz * (d * 0.5 + 2), pal.champagneBronze, 2);
    }
  }
  const deckH = 22, trayW = Math.max(300, w - frameT * 2 - 26), trayD = Math.max(220, d - frameT * 2 - 26);
  const divH = clamp(showcaseH * 0.36, 42, 58), divT = 12, divY = bodyTopY + deckH + divH * 0.5, trayCols = w >= 1200 ? 4 : 3;
  addBox(w - 22, deckH, d - 22, 0, bodyTopY + deckH * 0.5, 0, pal.velvetTaupe);
  for (const sz of [-1, 1] as const) addBox(trayW, divH, divT, 0, divY, sz * (trayD - divT) * 0.5, pal.lightOak, 1.5);
  for (const sx of [-1, 1] as const) addBox(divT, divH, trayD - divT * 2, sx * (trayW - divT) * 0.5, divY, 0, pal.lightOak, 1.5);
  addBox(trayW - divT * 2, divH - 4, divT, 0, divY - 2, 0, pal.lightOak, 1.5);
  for (let i = 1; i < trayCols; i++) addBox(divT, divH - 4, trayD - divT * 2, -trayW * 0.5 + (trayW * i) / trayCols, divY - 2, 0, pal.lightOak, 1.5);

  const cellW = trayW / trayCols, cellD = trayD * 0.5, baseY = bodyTopY + deckH, watchX = -trayW * 0.5 + cellW * 0.5, ringX = watchX + cellW;
  for (let i = -1; i <= 1; i++) {
    const wx = watchX + i * Math.min(72, cellW * 0.26);
    addCyl(18, 18, Math.min(54, cellW * 0.2), wx, baseY + 18, cellD * 0.5, pal.velvetTaupe, { rotZ: Math.PI * 0.5 });
    addBox(26, 38, 12, wx, baseY + 20, cellD * 0.5, pal.champagneBronze, 3);
  }
  for (let i = -1.5; i <= 1.5; i += 1) addBox(cellW * 0.72, 22, 26, ringX, baseY + 11, cellD * 0.5 + i * cellD * 0.16, pal.velvetTaupe, 8);
  addCyl(Math.min(72, cellD * 0.28), Math.min(72, cellD * 0.28), 14, watchX, baseY + 7, -cellD * 0.5, pal.jewelryAccent);
  addBox(cellW * 0.62, 16, cellD * 0.42, ringX, baseY + 8, -cellD * 0.5, pal.jewelryAccent, 4);
  if (trayCols >= 3) {
    addBox(cellW * 0.64, 18, cellD * 0.44, watchX + cellW * 2, baseY + 9, cellD * 0.5, pal.jewelryAccent, 4);
    addCyl(Math.min(56, cellD * 0.22), Math.min(56, cellD * 0.22), 16, watchX + cellW * 2, baseY + 8, -cellD * 0.5, pal.champagneBronze);
  }

  for (const sx of [-1, 1] as const) for (const sz of [-1, 1] as const) addBox(frameT, showcaseH, frameT, sx * (w - frameT) * 0.5, bodyTopY + showcaseH * 0.5, sz * (d - frameT) * 0.5, pal.champagneBronze, 1.5);
  for (const sz of [-1, 1] as const) {
    addBox(w - frameT * 2, frameT, frameT, 0, h - frameT * 0.5, sz * (d - frameT) * 0.5, pal.champagneBronze, 1.5);
    addBox(w - frameT * 2, 10, frameT, 0, bodyTopY + 5, sz * (d - frameT) * 0.5, pal.champagneBronze);
  }
  for (const sx of [-1, 1] as const) {
    addBox(frameT, frameT, d - frameT * 2, sx * (w - frameT) * 0.5, h - frameT * 0.5, 0, pal.champagneBronze, 1.5);
    addBox(frameT, 10, d - frameT * 2, sx * (w - frameT) * 0.5, bodyTopY + 5, 0, pal.champagneBronze);
  }
  mergeGroupMeshesByMaterial(g);

  const ledGroup = new THREE.Group(), ledB = createMaterialPartBuilder(ledGroup, ctx.materials, 'mep', { minDim: 1 });
  for (const sz of [-1, 1] as const) ledB.addBox(Math.max(200, w - frameT * 4), 6, 7, 0, h - frameT - 3, sz * (d * 0.5 - frameT - 4), pal.indicatorGlow);
  finalizeMergedSubgroup(g, ledGroup, 'closet_island_showcase_led', { noShadows: true, renderOrder: 3, userData: { isEmbeddedLightStrip: true, embeddedStripZone: 'cabinet_under' } });

  const glassGroup = new THREE.Group(), glassB = createMaterialPartBuilder(glassGroup, ctx.materials, 'glass', { minDim: 1 });
  const sideGlassH = Math.max(40, showcaseH - frameT - 10), sideGlassY = bodyTopY + 10 + sideGlassH * 0.5;
  glassB.addBox(w - frameT * 2, 8, d - frameT * 2, 0, h - 5, 0, pal.showcaseGlass);
  for (const sz of [-1, 1] as const) glassB.addBox(w - frameT * 2, sideGlassH, 5, 0, sideGlassY, sz * (d - frameT) * 0.5, pal.showcaseGlass);
  for (const sx of [-1, 1] as const) glassB.addBox(5, sideGlassH, d - frameT * 2, sx * (w - frameT) * 0.5, sideGlassY, 0, pal.showcaseGlass);
  finalizeMergedSubgroup(g, glassGroup, 'closet_island_glass_enclosure', { noShadows: true, renderOrder: 4 });
  return g;
}

function buildActivityTable(ctx: AssetBuildContext): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size, pal = getLuxuryPenthousePalette(ctx.materials);
  const g = new THREE.Group(); g.name = 'activity_table_root';
  const { addBox } = createMaterialPartBuilder(g, ctx.materials, 'woodLight', { minDim: 1.5 });
  const addExtrude = (ew: number, ed: number, et: number, er: number, bevel: number, x: number, y: number, mat: THREE.Material) => {
    const m = new THREE.Mesh(makeRoundedPlanExtrusion(ew, ed, et, er, bevel), mat);
    m.position.set(mm(x), mm(y), 0); m.castShadow = m.receiveShadow = true; g.add(m);
  };
  const topT = clamp(h * 0.06, 38, 48), apronH = 30, glideH = 16, cornerR = clamp(d * 0.25, 110, 230);
  addExtrude(w, d, topT, cornerR, 7, 0, h - topT * 0.5, pal.lightOak);
  const grommetW = clamp(w * 0.17, 240, 420);
  addBox(grommetW, 3, 66, 0, h - 0.8, 0, pal.champagneBronze, 1.5);
  addBox(grommetW - 18, 3.6, 44, 0, h - 0.5, 0, pal.darkTitanium, 1);
  addExtrude(Math.max(400, w - 220), Math.max(260, d - 200), apronH, Math.max(40, cornerR - 80), 2, 0, h - topT - apronH * 0.5, pal.darkTitanium);

  const legW = clamp(w * 0.072, 130, 180), legD = clamp(d * 0.62, 420, 620), legOffX = w * 0.305, collarH = 14;
  const legBodyH = Math.max(320, Math.max(360, h - topT - glideH) - collarH), legCY = glideH + collarH + legBodyH * 0.5;
  const ribSpanZ = Math.max(120, legD - legW * 0.95);
  for (const sx of [-1, 1] as const) {
    const lx = sx * legOffX;
    addExtrude(legW - 12, legD - 16, glideH, (legW - 12) * 0.48, 0, lx, glideH * 0.5, pal.darkTitanium);
    addExtrude(legW - 4, legD - 6, collarH, (legW - 4) * 0.48, 0, lx, glideH + collarH * 0.5, pal.champagneBronze);
    addExtrude(legW, legD, legBodyH, legW * 0.48, 3, lx, legCY, pal.lightOak);
    for (const face of [-1, 1] as const) for (let i = 0; i < 5; i++) addBox(10, legBodyH - 12, 20, lx + face * (legW * 0.5 + 2), legCY, -ribSpanZ * 0.5 + (ribSpanZ * i) / 4, pal.lightOak, 3);
  }
  const beamY = clamp(h * 0.28, 185, 225);
  addBox(Math.max(400, legOffX * 2 - legW * 0.4), 54, 72, 0, beamY, 0, pal.lightOak, 6);
  for (const sx of [-1, 1] as const) addBox(14, 60, 78, sx * (legOffX - legW * 0.5 - 10), beamY, 0, pal.champagneBronze, 2);
  mergeGroupMeshesByMaterial(g);
  return g;
}

export const LUXURY_PENTHOUSE_ASSETS: AssetDefinition[] = [
  defineAsset('elevator_door', '私梯入户电梯门', 'Private Lift Stainless Steel Door', 'entry',
    [[1360, 180, 2320], [950, 110, 2000], [2200, 320, 2800]],
    ['电梯门', '私梯入户', '入户电梯', '电梯厅', '双开电梯门', '不锈钢电梯门', 'elevator door', 'private lift', 'lift door', 'elevator'],
    '大平层私梯入户拉丝不锈钢双开电梯门套，含深钛阴角收边与地坎导轨、门头曜石玻璃微光楼层指示牌及立柱呼梯面板。',
    buildElevatorDoor, { clearance: { front: 1000 } }),
  defineAsset('closet_island', '衣帽间玻璃中岛柜', 'Walk-In Closet Glass-Top Jewelry Island', 'bedroom',
    [[1650, 820, 860], [950, 580, 760], [2800, 1250, 960]],
    ['衣帽间中岛', '中岛柜', '首饰中岛', '首饰柜', '玻璃中岛柜', '衣帽间岛台', 'closet island', 'wardrobe island', 'jewelry island', 'dressing island'],
    '豪宅主卧衣帽间透明玻璃顶首饰抽屉中岛柜，含内退深钛踢脚、羊绒白双面抽屉、浅橡木格栅侧板、4×2 绒面首饰格与暗藏微光灯槽。',
    buildClosetIsland, { pivotZ: 'center', clearance: { front: 800, back: 800, left: 750, right: 750 } }),
  defineAsset('activity_table', '多功能房圆弧长桌', 'Multi-Purpose Curved Architectural Long Table', 'study',
    [[2200, 960, 750], [1500, 720, 680], [3600, 1300, 820]],
    ['多功能桌', '圆弧长桌', '活动桌', '长桌', '工作台', '家庭活动桌', '手工桌', 'activity table', 'long table', 'workbench', 'multi-purpose table', 'studio table'],
    '多功能房与家庭活动室专用大尺寸跑道圆弧实木长桌，含倒角厚桌面、嵌入式香槟金走线盖板与双雕塑感圆弧格栅柱墩底座。',
    buildActivityTable, { pivotZ: 'center', clearance: { front: 750, back: 750, left: 650, right: 650 } }),
];
