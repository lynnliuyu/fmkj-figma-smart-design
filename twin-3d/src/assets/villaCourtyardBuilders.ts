import * as THREE from 'three';
import { clamp, mm } from '../core/geometryUtils';
import { mergeGroupMeshesByMaterial } from '../core/meshMerge';
import type { AssetBuildContext } from '../core/types';
import { createMaterialPartBuilder, finalizeMergedSubgroup } from './builderPrimitives';
import { getVillaOutdoorPalette } from './villaOutdoorPalette';

export function buildPatioUmbrella(ctx: AssetBuildContext): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  const pal = getVillaOutdoorPalette(ctx.materials);
  const g = new THREE.Group();
  g.name = 'patio_umbrella_root';
  const { addBox, addCyl } = createMaterialPartBuilder(g, ctx.materials, 'furniture');

  const canopyR = Math.min(w, d) * 0.49;
  const baseSize = clamp(Math.min(w, d) * 0.27, 560, 840);
  const baseH = clamp(h * 0.032, 68, 96);
  const mastZ = -clamp(d * 0.34, baseSize * 0.5 + 12, d * 0.5 - baseSize * 0.5 - 12);
  const baseCenterZ = Math.max(-d * 0.5 + baseSize * 0.5 + 6, mastZ);
  const quadW = (baseSize - 38) * 0.5;

  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      addBox(quadW, baseH, quadW, sx * (quadW * 0.5 + 18), baseH * 0.5, baseCenterZ + sz * (quadW * 0.5 + 18), pal.bluestone, 8);
    }
  }
  addBox(baseSize + 8, 22, 34, 0, 11, baseCenterZ, pal.charcoalMetal, 2);
  addBox(34, 22, baseSize + 8, 0, 11, baseCenterZ, pal.charcoalMetal, 2);
  addCyl(46, 54, baseH + 46, 0, (baseH + 46) * 0.5, baseCenterZ, pal.charcoalMetal, { segs: 12 });

  const eaveY = h * 0.77, peakY = h * 0.955, mainConeH = Math.max(180, peakY - eaveY);
  const mastTopY = eaveY - 45, mastH = Math.max(1000, mastTopY - baseH), sliderY = h * 0.48;
  addBox(64, mastH, 76, 0, baseH + mastH * 0.5, baseCenterZ, pal.charcoalMetal, 6);
  addBox(86, 130, 96, 0, sliderY, baseCenterZ, pal.bronzeTrim, 6);
  addBox(46, 20, 20, 62, sliderY, baseCenterZ + 12, pal.bronzeTrim, 3);

  const runnerY = eaveY + mainConeH * 0.16;
  const addTiltedStrut = (y0: number, z0: number, y1: number, z1: number, thick: number) => {
    const dy = y1 - y0, dz = z1 - z0, len = Math.hypot(dy, dz);
    if (len < 20) return;
    const bar = addBox(thick, thick, len, 0, (y0 + y1) * 0.5, (z0 + z1) * 0.5, pal.charcoalMetal, 3);
    if (bar) bar.rotation.x = -Math.atan2(dy, dz);
  };
  addTiltedStrut(sliderY + 25, baseCenterZ + 28, runnerY - 24, 0, 40);
  addTiltedStrut(mastTopY - 24, baseCenterZ + 22, runnerY + 12, 0, 28);

  const addCanopyPart = (geo: THREE.BufferGeometry, y: number, receive = false) => {
    geo.rotateY(Math.PI / 8);
    const mesh = new THREE.Mesh(geo, pal.canopyFabric);
    mesh.position.set(0, mm(y), 0);
    mesh.castShadow = true;
    if (receive) mesh.receiveShadow = true;
    g.add(mesh);
  };
  addCanopyPart(new THREE.ConeGeometry(mm(canopyR), mm(mainConeH), 8, 1, true), eaveY + mainConeH * 0.5, true);
  const valanceH = clamp(h * 0.036, 75, 115);
  addCanopyPart(new THREE.CylinderGeometry(mm(canopyR), mm(canopyR), mm(valanceH), 8, 1, true), eaveY - valanceH * 0.5 + 6);
  const ventH = Math.max(70, h - peakY + 45);
  addCanopyPart(new THREE.ConeGeometry(mm(canopyR * 0.28), mm(ventH), 8, 1, false), h - ventH * 0.5);

  addCyl(40, 44, 88, 0, runnerY, 0, pal.bronzeTrim, { segs: 10 });
  const ribSpanR = canopyR * 0.86, ribTopY = peakY - 68, ribBotY = eaveY - 12;
  const ribDrop = Math.max(40, ribTopY - ribBotY), ribLen = Math.hypot(ribSpanR, ribDrop), ribPitch = Math.atan2(ribDrop, ribSpanR);
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4 + Math.PI / 8;
    const rib = new THREE.Mesh(new THREE.BoxGeometry(mm(14), mm(14), mm(ribLen)), pal.charcoalMetal);
    const midR = ribSpanR * 0.5;
    rib.position.set(Math.sin(angle) * mm(midR), mm((ribTopY + ribBotY) * 0.5), Math.cos(angle) * mm(midR));
    rib.rotation.order = 'YXZ';
    rib.rotation.set(ribPitch, angle, 0);
    rib.castShadow = false;
    g.add(rib);
  }

  mergeGroupMeshesByMaterial(g);
  return g;
}

export function buildArchColumn(ctx: AssetBuildContext): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  const pal = getVillaOutdoorPalette(ctx.materials);
  const g = new THREE.Group();
  g.name = 'arch_column_root';
  const { addBox } = createMaterialPartBuilder(g, ctx.materials, 'stoneCounter');

  const plinthH = clamp(h * 0.055, 110, 180), collarH = clamp(h * 0.012, 24, 38), capH = clamp(h * 0.032, 72, 110);
  const shaftBottomY = plinthH + collarH, shaftTopY = h - capH - collarH;
  const shaftH = Math.max(400, shaftTopY - shaftBottomY), shaftW = w * 0.88, shaftD = d * 0.88;

  addBox(w, plinthH * 0.58, d, 0, plinthH * 0.29, 0, pal.limestone, 4);
  addBox(w * 0.94, plinthH * 0.42, d * 0.94, 0, plinthH * 0.79, 0, pal.limestone, 3.5);
  addBox(shaftW * 0.94, collarH, shaftD * 0.94, 0, plinthH + collarH * 0.5, 0, pal.bronzeTrim, 1.5);

  const segCount = clamp(Math.round(shaftH / 640), 3, 6), revealH = 10;
  const segH = (shaftH - revealH * (segCount - 1)) / segCount;
  for (let i = 0; i < segCount; i++) {
    const segBottom = shaftBottomY + i * (segH + revealH);
    addBox(shaftW, segH, shaftD, 0, segBottom + segH * 0.5, 0, pal.concrete, 5);
    if (i < segCount - 1) addBox(shaftW - 14, revealH, shaftD - 14, 0, segBottom + segH + revealH * 0.5, 0, pal.bronzeTrim);
  }

  addBox(shaftW * 0.94, collarH, shaftD * 0.94, 0, shaftTopY + collarH * 0.5, 0, pal.bronzeTrim, 1.5);
  addBox(w * 0.96, capH * 0.45, d * 0.96, 0, h - capH + capH * 0.225, 0, pal.limestone, 3);
  addBox(w, capH * 0.55, d, 0, h - capH * 0.275, 0, pal.limestone, 4);

  mergeGroupMeshesByMaterial(g);
  return g;
}

export function buildOutdoorGardenLight(ctx: AssetBuildContext): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  const pal = getVillaOutdoorPalette(ctx.materials);
  const studio = ctx.params?.assetLabDetail === true;
  const nightGlow = ctx.params?.nightGlow === false ? false : studio || ctx.params?.nightGlow === true;

  const g = new THREE.Group();
  g.name = 'outdoor_garden_light_root';
  const bodyGroup = new THREE.Group(), diffuserGroup = new THREE.Group();
  const body = createMaterialPartBuilder(bodyGroup, ctx.materials, 'metal');
  const diff = createMaterialPartBuilder(diffuserGroup, ctx.materials, 'metal');

  const maxR = Math.min(w, d) * 0.5;
  const footingH = clamp(h * 0.045, 22, 36), flangeH = clamp(h * 0.032, 16, 26);
  const capH = clamp(h * 0.068, 34, 52), headH = clamp(h * 0.25, 110, 210);
  const shaftH = Math.max(120, h - footingH - flangeH - headH - capH);
  const shaftR = clamp(maxR * 0.56, 30, 62), headOuterR = clamp(maxR * 0.78, shaftR + 8, maxR * 0.88);
  const shaftBottomY = footingH + flangeH, headBottomY = shaftBottomY + shaftH, capBottomY = headBottomY + headH;

  body.addCyl(maxR * 0.96, maxR, footingH, 0, footingH * 0.5, 0, pal.bluestone, { segs: 12 });
  body.addCyl(shaftR * 1.24, shaftR * 1.32, flangeH, 0, footingH + flangeH * 0.5, 0, pal.charcoalMetal, { segs: 14 });
  body.addCyl(shaftR, shaftR * 1.03, shaftH, 0, shaftBottomY + shaftH * 0.5, 0, pal.charcoalMetal, { segs: 16 });
  body.addCyl(headOuterR * 0.96, shaftR, 14, 0, headBottomY + 7, 0, pal.bronzeTrim, { segs: 16 });

  const postOffset = headOuterR * 0.82;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    body.addBox(10, headH, 10, Math.cos(a) * postOffset, headBottomY + headH * 0.5, Math.sin(a) * postOffset, pal.charcoalMetal, 1.5);
  }
  for (const frac of [0.34, 0.66]) {
    body.addCyl(headOuterR * 0.92, headOuterR * 0.92, 8, 0, headBottomY + headH * frac, 0, pal.bronzeTrim, { segs: 16 });
  }
  body.addCyl(headOuterR * 0.92, headOuterR * 1.04, capH * 0.62, 0, capBottomY + capH * 0.31, 0, pal.charcoalMetal, { segs: 16 });
  body.addCyl(headOuterR * 0.78, headOuterR * 0.92, capH * 0.38, 0, h - capH * 0.19, 0, pal.charcoalMetal, { segs: 16 });

  const diffuserR = shaftR * 0.78;
  diff.addCyl(diffuserR, diffuserR, Math.max(40, headH - 22), 0, headBottomY + headH * 0.5, 0, nightGlow ? pal.gardenGlowWarm : pal.gardenGlowOff, { segs: 14 });

  mergeGroupMeshesByMaterial(bodyGroup);
  g.add(bodyGroup);
  finalizeMergedSubgroup(g, diffuserGroup, 'outdoor_garden_light_diffuser', {
    noShadows: true, renderOrder: 3, userData: { isEmbeddedLightStrip: true, embeddedStripZone: 'cabinet_under' },
  });
  return g;
}

export function buildRaisedGardenBed(ctx: AssetBuildContext): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  const pal = getVillaOutdoorPalette(ctx.materials);
  const g = new THREE.Group();
  g.name = 'raised_garden_bed_root';
  const { addBox } = createMaterialPartBuilder(g, ctx.materials, 'furniture');

  const boxH = clamp(h * 0.66, 220, 440), plinthH = clamp(boxH * 0.14, 34, 58), rimH = clamp(boxH * 0.12, 32, 48);
  const rimW = clamp(Math.min(w, d) * 0.085, 58, 92), cornerW = clamp(rimW * 1.15, 72, 110);
  const wallH = Math.max(80, boxH - plinthH - rimH);

  addBox(w - 24, plinthH, d - 24, 0, plinthH * 0.5, 0, pal.limestone, 2);
  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      addBox(cornerW, wallH, cornerW, sx * (w * 0.5 - cornerW * 0.5 - 6), plinthH + wallH * 0.5, sz * (d * 0.5 - cornerW * 0.5 - 6), pal.limestone, 3);
    }
  }

  const plankCount = clamp(Math.round(wallH / 76), 3, 5), plankGap = 5;
  const plankH = (wallH - plankGap * (plankCount - 1)) / plankCount;
  const spanX = Math.max(100, w - cornerW * 2 - 10), spanZ = Math.max(100, d - cornerW * 2 - 10);
  for (let i = 0; i < plankCount; i++) {
    const py = plinthH + plankH * 0.5 + i * (plankH + plankGap);
    for (const s of [-1, 1] as const) {
      addBox(spanX, plankH, 32, 0, py, s * (d * 0.5 - 28), pal.teak, 2.5);
      addBox(32, plankH, spanZ, s * (w * 0.5 - 28), py, 0, pal.teak, 2.5);
    }
  }

  const rimY = boxH - rimH * 0.5;
  for (const s of [-1, 1] as const) {
    addBox(w, rimH, rimW, 0, rimY, s * (d * 0.5 - rimW * 0.5), pal.limestone, 4);
    addBox(rimW, rimH, Math.max(60, d - rimW * 2), s * (w * 0.5 - rimW * 0.5), rimY, 0, pal.limestone, 4);
  }
  const innerW = Math.max(120, w - rimW * 2 + 8), innerD = Math.max(120, d - rimW * 2 + 8), soilTopY = boxH - rimH * 0.65;
  addBox(innerW, Math.max(40, soilTopY - plinthH), innerD, 0, plinthH + (soilTopY - plinthH) * 0.5, 0, pal.soil);

  const availPlantH = Math.max(80, h - soilTopY);
  const cols = clamp(Math.round(innerW / 320), 2, 7), rows = clamp(Math.round(innerD / 320), 1, 4);
  const cellW = innerW / cols, cellD = innerD / rows;
  const addFoliage = (rMm: number, hMm: number, sx: number, sz: number, pos: [number, number, number], rot: [number, number, number], mat: THREE.Material, receive: boolean) => {
    const geo = new THREE.IcosahedronGeometry(mm(rMm), 0);
    geo.scale(sx, hMm / Math.max(1, rMm * 2), sz);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(mm(pos[0]), mm(pos[1]), mm(pos[2]));
    m.rotation.set(rot[0], rot[1], rot[2]);
    m.castShadow = true;
    m.receiveShadow = receive;
    g.add(m);
  };

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const seed = (r * 13 + c * 29 + 7) % 17;
      const cx = -innerW * 0.5 + (c + 0.5) * cellW + ((seed % 5) - 2) * cellW * 0.08;
      const cz = -innerD * 0.5 + (r + 0.5) * cellD + (((seed * 3) % 5) - 2) * cellD * 0.08;
      const maxR = Math.min(cellW * 0.42, cellD * 0.42, availPlantH * 0.68, 175);
      const baseR = clamp(maxR * (0.76 + (seed % 4) * 0.07), 44, maxR);
      const puffH = Math.min(availPlantH, baseR * (1.28 + (seed % 3) * 0.14));
      const even = (r + c) % 2 === 0;
      addFoliage(baseR, puffH, 1.06, 1.0, [cx, soilTopY + puffH * 0.46, cz], [0.18 * (seed % 3), (seed * 0.7) % Math.PI, 0.12 * ((seed + 1) % 3)], even ? pal.foliageDeep : pal.foliageLight, true);

      const subR = baseR * 0.58, subH = Math.min(availPlantH * 0.72, subR * 1.45);
      const offsetDir = (seed % 2 === 0 ? 1 : -1) * baseR * 0.42;
      addFoliage(
        subR, subH, 1.1, 0.95,
        [clamp(cx + offsetDir, -innerW * 0.5 + subR, innerW * 0.5 - subR), soilTopY + subH * 0.42, clamp(cz - offsetDir * 0.5, -innerD * 0.5 + subR, innerD * 0.5 - subR)],
        [0, seed * 1.1, 0], even ? pal.foliageLight : pal.foliageDeep, false
      );
    }
  }

  mergeGroupMeshesByMaterial(g);
  return g;
}

export function buildSteppingStones(ctx: AssetBuildContext): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  const pal = getVillaOutdoorPalette(ctx.materials);
  const g = new THREE.Group();
  g.name = 'stepping_stones_root';
  const { addBox } = createMaterialPartBuilder(g, ctx.materials, 'stoneCounter');

  const alongX = w >= d, longSpan = alongX ? w : d, shortSpan = alongX ? d : w;
  const bedH = clamp(h * 0.16, 6, 12), stoneH = Math.max(16, h - bedH);
  addBox(w - 16, bedH, d - 16, 0, bedH * 0.5, 0, pal.soil);

  const count = clamp(Math.round(longSpan / 480), 3, 10), pitch = longSpan / count;
  const baseSlabLong = Math.max(160, pitch - clamp(pitch * 0.24, 65, 145));
  const baseSlabShort = clamp(shortSpan * 0.68, 220, shortSpan - 40);

  for (let i = 0; i < count; i++) {
    const tLong = -longSpan * 0.5 + (i + 0.5) * pitch;
    const sideSign = i % 2 === 0 ? -1 : 1;
    const latOffset = sideSign * Math.max(0, (shortSpan - baseSlabShort) * 0.44) * (0.72 + ((i * 7) % 3) * 0.12);
    const slabLong = Math.min(pitch - 32, baseSlabLong * (0.94 + ((i * 5) % 3) * 0.04));
    const slabShort = Math.min(shortSpan - 12, baseSlabShort * (0.95 + ((i * 3) % 3) * 0.035));
    const mesh = addBox(
      alongX ? slabLong : slabShort, stoneH, alongX ? slabShort : slabLong,
      alongX ? tLong : latOffset, bedH + stoneH * 0.5, alongX ? latOffset : tLong,
      i % 3 === 1 ? pal.limestone : pal.bluestone, clamp(stoneH * 0.16, 4, 9)
    );
    if (mesh) mesh.rotation.y = sideSign * 0.018 * ((i % 2) + 0.5);
  }

  mergeGroupMeshesByMaterial(g);
  return g;
}
