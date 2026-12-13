import * as THREE from 'three';
import { clamp, mm } from '../core/geometryUtils';
import { mergeGroupMeshesByMaterial } from '../core/meshMerge';
import type { AssetBuildContext } from '../core/types';
import { createFallbackHelpers } from './parametricPlaceholder';
import { getVillaOutdoorPalette } from './villaOutdoorPalette';

/**
 * 泳池/露台悬臂大遮阳太阳伞（`patio_umbrella`）：
 * 配重青石四分体基座 + 哑光深炭侧置立柱与悬臂斜拉杆 + 8 瓣八角双层透气建筑遮阳伞冠与内侧伞骨；
 * 严格遵循 `x ∈ [-w/2, w/2]`, `y ∈ [0, h]`, `z ∈ [-d/2, d/2]`，合批 <= 4 DrawCalls。
 */
export function buildPatioUmbrella(ctx: AssetBuildContext): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  const pal = getVillaOutdoorPalette(ctx.materials);
  const g = new THREE.Group();
  g.name = 'patio_umbrella_root';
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
    mat: THREE.Material,
    segs = 8
  ) => {
    if (rTop < 1 || rBot < 1 || ch < 2) return null;
    const m = hlp.cyl(rTop, rBot, ch, x, y, z, 'metal', { segs, edges: false, exact: true });
    m.material = mat;
    return m;
  };

  const canopyR = Math.min(w, d) * 0.49;
  const baseSize = clamp(Math.min(w, d) * 0.27, 560, 840);
  const baseH = clamp(h * 0.032, 68, 96);
  const mastZ = -clamp(d * 0.34, baseSize * 0.5 + 12, d * 0.5 - baseSize * 0.5 - 12);
  const baseCenterZ = Math.max(-d * 0.5 + baseSize * 0.5 + 6, mastZ);

  // 1. 四分体青石配重基座 + 十字金属压框（严贴 y = 0，零浮空）
  const quadW = (baseSize - 38) * 0.5;
  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      addBox(
        quadW,
        baseH,
        quadW,
        sx * (quadW * 0.5 + 18),
        baseH * 0.5,
        baseCenterZ + sz * (quadW * 0.5 + 18),
        pal.bluestone,
        8
      );
    }
  }
  addBox(baseSize + 8, 22, 34, 0, 11, baseCenterZ, pal.charcoalMetal, 2);
  addBox(34, 22, baseSize + 8, 0, 11, baseCenterZ, pal.charcoalMetal, 2);
  addCyl(46, 54, baseH + 46, 0, (baseH + 46) * 0.5, baseCenterZ, pal.charcoalMetal, 12);

  // 2. 侧置立柱 + 旋转手柄 + 悬臂斜撑臂（严格低于伞檐 eaveY，绝不穿透伞面）
  const eaveY = h * 0.77;
  const peakY = h * 0.955;
  const mainConeH = Math.max(180, peakY - eaveY);
  const mastTopY = eaveY - 45;
  const mastH = Math.max(1000, mastTopY - baseH);
  addBox(64, mastH, 76, 0, baseH + mastH * 0.5, baseCenterZ, pal.charcoalMetal, 6);
  // 摇柄滑块与暗青铜曲柄
  const sliderY = h * 0.48;
  addBox(86, 130, 96, 0, sliderY, baseCenterZ, pal.bronzeTrim, 6);
  addBox(46, 20, 20, 62, sliderY, baseCenterZ + 12, pal.bronzeTrim, 3);

  // 主悬臂斜梁（从滑块升至伞帽中心下方伞毂）与上部撑杆（严格藏于伞布下方，绝不穿透伞面）
  const runnerY = eaveY + mainConeH * 0.16;
  const addTiltedStrut = (y0: number, z0: number, y1: number, z1: number, thick: number) => {
    const dy = y1 - y0;
    const dz = z1 - z0;
    const len = Math.hypot(dy, dz);
    if (len < 20) return;
    const bar = addBox(thick, thick, len, 0, (y0 + y1) * 0.5, (z0 + z1) * 0.5, pal.charcoalMetal, 3);
    if (bar) bar.rotation.x = -Math.atan2(dy, dz);
  };
  addTiltedStrut(sliderY + 25, baseCenterZ + 28, runnerY - 24, 0, 40);
  addTiltedStrut(mastTopY - 24, baseCenterZ + 22, runnerY + 12, 0, 28);

  // 3. 八角建筑遮阳伞冠（主伞面 + 顶部错层透气防风小伞帽 + 内侧 8 根放射金属伞骨）
  const mainCanopyGeo = new THREE.ConeGeometry(mm(canopyR), mm(mainConeH), 8, 1, true);
  mainCanopyGeo.rotateY(Math.PI / 8);
  const mainCanopy = new THREE.Mesh(mainCanopyGeo, pal.canopyFabric);
  mainCanopy.position.set(0, mm(eaveY + mainConeH * 0.5), 0);
  mainCanopy.castShadow = true;
  mainCanopy.receiveShadow = true;
  g.add(mainCanopy);

  // 垂边极简收口裙边（8 边形薄环）
  const valanceH = clamp(h * 0.036, 75, 115);
  const valanceGeo = new THREE.CylinderGeometry(mm(canopyR), mm(canopyR), mm(valanceH), 8, 1, true);
  valanceGeo.rotateY(Math.PI / 8);
  const valance = new THREE.Mesh(valanceGeo, pal.canopyFabric);
  valance.position.set(0, mm(eaveY - valanceH * 0.5 + 6), 0);
  valance.castShadow = true;
  g.add(valance);

  // 顶部透气防风小伞帽（精准顶到 y = h）
  const ventR = canopyR * 0.28;
  const ventH = Math.max(70, h - peakY + 45);
  const ventGeo = new THREE.ConeGeometry(mm(ventR), mm(ventH), 8, 1, false);
  ventGeo.rotateY(Math.PI / 8);
  const ventCap = new THREE.Mesh(ventGeo, pal.canopyFabric);
  ventCap.position.set(0, mm(h - ventH * 0.5), 0);
  ventCap.castShadow = true;
  g.add(ventCap);

  // 伞顶中心金属毂 + 8 根严格藏于伞面内侧的放射伞骨（绝不穿出伞面顶部）
  addCyl(40, 44, 88, 0, runnerY, 0, pal.bronzeTrim, 10);
  const ribSpanR = canopyR * 0.86;
  const ribTopY = peakY - 68;
  const ribBotY = eaveY - 12;
  const ribDrop = Math.max(40, ribTopY - ribBotY);
  const ribLen = Math.hypot(ribSpanR, ribDrop);
  const ribPitch = Math.atan2(ribDrop, ribSpanR);
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4 + Math.PI / 8;
    const rib = new THREE.Mesh(
      new THREE.BoxGeometry(mm(14), mm(14), mm(ribLen)),
      pal.charcoalMetal
    );
    const midR = ribSpanR * 0.5;
    rib.position.set(Math.sin(angle) * mm(midR), mm((ribTopY + ribBotY) * 0.5), Math.cos(angle) * mm(midR));
    rib.rotation.order = 'YXZ';
    rib.rotation.y = angle;
    rib.rotation.x = ribPitch;
    rib.castShadow = false;
    g.add(rib);
  }

  mergeGroupMeshesByMaterial(g);
  return g;
}

/**
 * 现代独栋露台建筑支撑方柱（`arch_column`）：
 * 台阶式青石/石灰岩基座 + 暗青铜上下阴角收边槽 + 清水混凝土/石材分节精雕方柱身 + 顶托柱帽；
 * 严格遵循 `x ∈ [-w/2, w/2]`, `y ∈ [0, h]`, `z ∈ [-d/2, d/2]`，合批 <= 3 DrawCalls。
 */
export function buildArchColumn(ctx: AssetBuildContext): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  const pal = getVillaOutdoorPalette(ctx.materials);
  const g = new THREE.Group();
  g.name = 'arch_column_root';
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
    const m = hlp.box(bw, bh, bd, x, y, z, 'stoneCounter', { edges: false, exact: true, radiusMm });
    m.material = mat;
    return m;
  };

  const plinthH = clamp(h * 0.055, 110, 180);
  const collarH = clamp(h * 0.012, 24, 38);
  const capH = clamp(h * 0.032, 72, 110);
  const shaftBottomY = plinthH + collarH;
  const shaftTopY = h - capH - collarH;
  const shaftH = Math.max(400, shaftTopY - shaftBottomY);
  const shaftW = w * 0.88;
  const shaftD = d * 0.88;

  // 1. 底部实心石材柱础（双层阶梯收分，精确落于 y = 0）
  addBox(w, plinthH * 0.58, d, 0, plinthH * 0.29, 0, pal.limestone, 4);
  addBox(w * 0.94, plinthH * 0.42, d * 0.94, 0, plinthH * 0.79, 0, pal.limestone, 3.5);
  // 底部暗青铜阴角收边槽
  addBox(shaftW * 0.94, collarH, shaftD * 0.94, 0, plinthH + collarH * 0.5, 0, pal.bronzeTrim, 1.5);

  // 2. 清水混凝土建筑方柱主身（4 段微倒角模板分缝肌理，避免单调盒子）
  const segCount = clamp(Math.round(shaftH / 640), 3, 6);
  const revealH = 10;
  const segH = (shaftH - revealH * (segCount - 1)) / segCount;
  for (let i = 0; i < segCount; i++) {
    const segBottom = shaftBottomY + i * (segH + revealH);
    addBox(shaftW, segH, shaftD, 0, segBottom + segH * 0.5, 0, pal.concrete, 5);
    if (i < segCount - 1) {
      addBox(shaftW - 14, revealH, shaftD - 14, 0, segBottom + segH + revealH * 0.5, 0, pal.bronzeTrim, 0);
    }
  }

  // 3. 顶部暗青铜收口颈环 + 石材柱头承托板（顶面精准落于 y = h）
  addBox(shaftW * 0.94, collarH, shaftD * 0.94, 0, shaftTopY + collarH * 0.5, 0, pal.bronzeTrim, 1.5);
  addBox(w * 0.96, capH * 0.45, d * 0.96, 0, h - capH + capH * 0.225, 0, pal.limestone, 3);
  addBox(w, capH * 0.55, d, 0, h - capH * 0.275, 0, pal.limestone, 4);

  mergeGroupMeshesByMaterial(g);
  return g;
}

/**
 * 户外防雨庭院草坪柱灯（`outdoor_garden_light`）：
 * 贴地石材基座 + 深炭阳极铝柱身 + 四棱防眩遮光栅栏灯头 + 乳白磨砂暖光漫射芯（日间克制、夜景柔和暖光）；
 * 严格遵循 `x ∈ [-w/2, w/2]`, `y ∈ [0, h]`, `z ∈ [-d/2, d/2]`，合批 <= 4 DrawCalls。
 */
export function buildOutdoorGardenLight(ctx: AssetBuildContext): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  const pal = getVillaOutdoorPalette(ctx.materials);
  const studio = ctx.params?.assetLabDetail === true;
  const nightGlow = ctx.params?.nightGlow === false ? false : studio || ctx.params?.nightGlow === true;

  const g = new THREE.Group();
  g.name = 'outdoor_garden_light_root';
  const bodyGroup = new THREE.Group();
  const diffuserGroup = new THREE.Group();
  const bhlp = createFallbackHelpers(bodyGroup, ctx.materials, false);
  const dhlp = createFallbackHelpers(diffuserGroup, ctx.materials, false);

  const addCyl = (
    helper: ReturnType<typeof createFallbackHelpers>,
    rTop: number,
    rBot: number,
    ch: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    segs = 14
  ) => {
    const m = helper.cyl(rTop, rBot, ch, x, y, z, 'metal', { segs, edges: false, exact: true });
    m.material = mat;
    return m;
  };
  const addBox = (
    helper: ReturnType<typeof createFallbackHelpers>,
    bw: number,
    bh: number,
    bd: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    radiusMm = 0
  ) => {
    const m = helper.box(bw, bh, bd, x, y, z, 'metal', { edges: false, exact: true, radiusMm });
    m.material = mat;
    return m;
  };

  const maxR = Math.min(w, d) * 0.5;
  const footingH = clamp(h * 0.045, 22, 36);
  const flangeH = clamp(h * 0.032, 16, 26);
  const capH = clamp(h * 0.068, 34, 52);
  const headH = clamp(h * 0.25, 110, 210);
  const shaftH = Math.max(120, h - footingH - flangeH - headH - capH);
  const shaftR = clamp(maxR * 0.56, 30, 62);
  const headOuterR = clamp(maxR * 0.78, shaftR + 8, maxR * 0.88);
  const diffuserR = shaftR * 0.78;

  // 1. 贴地青石安装基垫 + 深炭法兰底座（精确落于 y = 0）
  addCyl(bhlp, maxR * 0.96, maxR, footingH, 0, footingH * 0.5, 0, pal.bluestone, 12);
  addCyl(bhlp, shaftR * 1.24, shaftR * 1.32, flangeH, 0, footingH + flangeH * 0.5, 0, pal.charcoalMetal, 14);

  // 2. 防雨哑光深炭立柱主身 + 顶托过渡环
  const shaftBottomY = footingH + flangeH;
  addCyl(bhlp, shaftR, shaftR * 1.03, shaftH, 0, shaftBottomY + shaftH * 0.5, 0, pal.charcoalMetal, 16);
  const headBottomY = shaftBottomY + shaftH;
  addCyl(bhlp, headOuterR * 0.96, shaftR, 14, 0, headBottomY + 7, 0, pal.bronzeTrim, 16);

  // 3. 四棱细框光学护栏 + 双层防眩光格栅环 + 防雨斜檐顶帽（精准顶到 y = h）
  const postOffset = headOuterR * 0.82;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    addBox(
      bhlp,
      10,
      headH,
      10,
      Math.cos(a) * postOffset,
      headBottomY + headH * 0.5,
      Math.sin(a) * postOffset,
      pal.charcoalMetal,
      1.5
    );
  }
  for (const frac of [0.34, 0.66]) {
    addCyl(
      bhlp,
      headOuterR * 0.92,
      headOuterR * 0.92,
      8,
      0,
      headBottomY + headH * frac,
      0,
      pal.bronzeTrim,
      16
    );
  }
  const capBottomY = headBottomY + headH;
  addCyl(bhlp, headOuterR * 0.92, headOuterR * 1.04, capH * 0.62, 0, capBottomY + capH * 0.31, 0, pal.charcoalMetal, 16);
  addCyl(bhlp, headOuterR * 0.78, headOuterR * 0.92, capH * 0.38, 0, h - capH * 0.19, 0, pal.charcoalMetal, 16);

  // 4. 乳白磨砂暖光漫射芯（独立节点支持日/夜自动切换微光，默认日间克制、夜景暖光）
  const diffMesh = addCyl(
    dhlp,
    diffuserR,
    diffuserR,
    Math.max(40, headH - 22),
    0,
    headBottomY + headH * 0.5,
    0,
    nightGlow ? pal.gardenGlowWarm : pal.gardenGlowOff,
    14
  );
  diffMesh.castShadow = diffMesh.receiveShadow = false;

  mergeGroupMeshesByMaterial(bodyGroup);
  mergeGroupMeshesByMaterial(diffuserGroup);
  diffuserGroup.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.name = 'outdoor_garden_light_diffuser';
      obj.castShadow = obj.receiveShadow = false;
      obj.renderOrder = 3;
      obj.userData.isEmbeddedLightStrip = true;
      obj.userData.embeddedStripZone = 'cabinet_under';
    }
  });

  g.add(bodyGroup, diffuserGroup);
  return g;
}

/**
 * 庭院菜园/花池木石种植箱（`raised_garden_bed`）：
 * 石灰岩内退基座与四角石材壁柱 + 防腐柚木横条板箱体 + 宽边石材压顶 + 深色培养土床 + 多层次低模鼠尾草/香草绿植；
 * 严格遵循 `x ∈ [-w/2, w/2]`, `y ∈ [0, h]`, `z ∈ [-d/2, d/2]`，合批 <= 6 DrawCalls。
 */
export function buildRaisedGardenBed(ctx: AssetBuildContext): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  const pal = getVillaOutdoorPalette(ctx.materials);
  const g = new THREE.Group();
  g.name = 'raised_garden_bed_root';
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

  const boxH = clamp(h * 0.66, 220, 440);
  const plinthH = clamp(boxH * 0.14, 34, 58);
  const rimH = clamp(boxH * 0.12, 32, 48);
  const rimW = clamp(Math.min(w, d) * 0.085, 58, 92);
  const cornerW = clamp(rimW * 1.15, 72, 110);
  const wallH = Math.max(80, boxH - plinthH - rimH);

  // 1. 贴地石材基座（精准落于 y = 0）+ 四角石灰岩立柱
  addBox(w - 24, plinthH, d - 24, 0, plinthH * 0.5, 0, pal.limestone, 2);
  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      addBox(
        cornerW,
        wallH,
        cornerW,
        sx * (w * 0.5 - cornerW * 0.5 - 6),
        plinthH + wallH * 0.5,
        sz * (d * 0.5 - cornerW * 0.5 - 6),
        pal.limestone,
        3
      );
    }
  }

  // 2. 四侧水平防腐柚木条板墙（带 5mm 阴缝）
  const plankCount = clamp(Math.round(wallH / 76), 3, 5);
  const plankGap = 5;
  const plankH = (wallH - plankGap * (plankCount - 1)) / plankCount;
  const spanX = Math.max(100, w - cornerW * 2 - 10);
  const spanZ = Math.max(100, d - cornerW * 2 - 10);
  for (let i = 0; i < plankCount; i++) {
    const py = plinthH + plankH * 0.5 + i * (plankH + plankGap);
    for (const sz of [-1, 1] as const) {
      addBox(spanX, plankH, 32, 0, py, sz * (d * 0.5 - 28), pal.teak, 2.5);
    }
    for (const sx of [-1, 1] as const) {
      addBox(32, plankH, spanZ, sx * (w * 0.5 - 28), py, 0, pal.teak, 2.5);
    }
  }

  // 3. 顶部宽边石材压顶框 + 暗青铜内衬边条 + 深色培养土床
  const rimY = boxH - rimH * 0.5;
  for (const sz of [-1, 1] as const) {
    addBox(w, rimH, rimW, 0, rimY, sz * (d * 0.5 - rimW * 0.5), pal.limestone, 4);
  }
  for (const sx of [-1, 1] as const) {
    addBox(rimW, rimH, Math.max(60, d - rimW * 2), sx * (w * 0.5 - rimW * 0.5), rimY, 0, pal.limestone, 4);
  }
  const innerW = Math.max(120, w - rimW * 2 + 8);
  const innerD = Math.max(120, d - rimW * 2 + 8);
  const soilTopY = boxH - rimH * 0.65;
  addBox(innerW, Math.max(40, soilTopY - plinthH), innerD, 0, plinthH + (soilTopY - plinthH) * 0.5, 0, pal.soil);

  // 4. 柔和低模建筑绿植/香草层次（严格在箱体水平内缩包络与 [soilTopY, h] 高度内，随长宽自适应排布）
  const availPlantH = Math.max(80, h - soilTopY);
  const cols = clamp(Math.round(innerW / 320), 2, 7);
  const rows = clamp(Math.round(innerD / 320), 1, 4);
  const cellW = innerW / cols;
  const cellD = innerD / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const seed = (r * 13 + c * 29 + 7) % 17;
      const jitterX = ((seed % 5) - 2) * cellW * 0.08;
      const jitterZ = (((seed * 3) % 5) - 2) * cellD * 0.08;
      const cx = -innerW * 0.5 + (c + 0.5) * cellW + jitterX;
      const cz = -innerD * 0.5 + (r + 0.5) * cellD + jitterZ;

      const maxR = Math.min(cellW * 0.42, cellD * 0.42, availPlantH * 0.68, 175);
      const baseR = clamp(maxR * (0.76 + (seed % 4) * 0.07), 44, maxR);
      const puffH = Math.min(availPlantH, baseR * (1.28 + (seed % 3) * 0.14));

      // 主低模绿植冠团（Icosahedron detail=0 -> 20 面雕塑感低模，合批后零负担）
      const primaryGeo = new THREE.IcosahedronGeometry(mm(baseR), 0);
      primaryGeo.scale(1.06, puffH / Math.max(1, baseR * 2), 1.0);
      const primary = new THREE.Mesh(primaryGeo, (r + c) % 2 === 0 ? pal.foliageDeep : pal.foliageLight);
      primary.position.set(mm(cx), mm(soilTopY + puffH * 0.46), mm(cz));
      primary.rotation.set(0.18 * (seed % 3), (seed * 0.7) % Math.PI, 0.12 * ((seed + 1) % 3));
      primary.castShadow = true;
      primary.receiveShadow = true;
      g.add(primary);

      // 次级小叶簇点缀（确保顶高不超 h）
      const subR = baseR * 0.58;
      const subH = Math.min(availPlantH * 0.72, subR * 1.45);
      const subGeo = new THREE.IcosahedronGeometry(mm(subR), 0);
      subGeo.scale(1.1, subH / Math.max(1, subR * 2), 0.95);
      const sub = new THREE.Mesh(subGeo, (r + c) % 2 === 0 ? pal.foliageLight : pal.foliageDeep);
      const offsetDir = (seed % 2 === 0 ? 1 : -1) * baseR * 0.42;
      const subX = clamp(cx + offsetDir, -innerW * 0.5 + subR, innerW * 0.5 - subR);
      const subZ = clamp(cz - offsetDir * 0.5, -innerD * 0.5 + subR, innerD * 0.5 - subR);
      sub.position.set(mm(subX), mm(soilTopY + subH * 0.42), mm(subZ));
      sub.rotation.y = seed * 1.1;
      sub.castShadow = true;
      g.add(sub);
    }
  }

  mergeGroupMeshesByMaterial(g);
  return g;
}

/**
 * 庭院石板汀步组（`stepping_stones`）：
 * 贴地隐蔽砾石阴影垫层 + 错落排布的微倒角青石与浅石灰岩汀步石板组；
 * 严格遵循 `x ∈ [-w/2, w/2]`, `y ∈ [0, h]`, `z ∈ [-d/2, d/2]`，贴地零漂浮零 Z-fighting，合批 <= 3 DrawCalls。
 */
export function buildSteppingStones(ctx: AssetBuildContext): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  const pal = getVillaOutdoorPalette(ctx.materials);
  const g = new THREE.Group();
  g.name = 'stepping_stones_root';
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
    const m = hlp.box(bw, bh, bd, x, y, z, 'stoneCounter', { edges: false, exact: true, radiusMm });
    m.material = mat;
    return m;
  };

  const alongX = w >= d;
  const longSpan = alongX ? w : d;
  const shortSpan = alongX ? d : w;
  const bedH = clamp(h * 0.16, 6, 12);
  const stoneH = Math.max(16, h - bedH);

  // 1. 极薄砾石暗阴影垫底（y ∈ [0, bedH]，使每块汀步稳妥坐实地面）
  addBox(w - 16, bedH, d - 16, 0, bedH * 0.5, 0, pal.soil);

  // 2. 沿主行进轴错落排布的微倒角景观汀步石板（自然交替青石与暖石灰岩微差）
  const count = clamp(Math.round(longSpan / 480), 3, 10);
  const pitch = longSpan / count;
  const gapLong = clamp(pitch * 0.24, 65, 145);
  const baseSlabLong = Math.max(160, pitch - gapLong);
  const baseSlabShort = clamp(shortSpan * 0.68, 220, shortSpan - 40);

  for (let i = 0; i < count; i++) {
    const tLong = -longSpan * 0.5 + (i + 0.5) * pitch;
    const sideSign = i % 2 === 0 ? -1 : 1;
    const maxLatShift = Math.max(0, (shortSpan - baseSlabShort) * 0.44);
    const latOffset = sideSign * maxLatShift * (0.72 + ((i * 7) % 3) * 0.12);
    const slabLong = Math.min(pitch - 32, baseSlabLong * (0.94 + ((i * 5) % 3) * 0.04));
    const slabShort = Math.min(shortSpan - 12, baseSlabShort * (0.95 + ((i * 3) % 3) * 0.035));
    const mat = i % 3 === 1 ? pal.limestone : pal.bluestone;

    const bw = alongX ? slabLong : slabShort;
    const bd = alongX ? slabShort : slabLong;
    const cx = alongX ? tLong : latOffset;
    const cz = alongX ? latOffset : tLong;
    const mesh = addBox(bw, stoneH, bd, cx, bedH + stoneH * 0.5, cz, mat, clamp(stoneH * 0.16, 4, 9));
    if (mesh) {
      // 极轻自然微摆（<= 1.4°），保持包络不越界且充满手工艺景观感
      mesh.rotation.y = sideSign * 0.018 * ((i % 2) + 0.5);
    }
  }

  mergeGroupMeshesByMaterial(g);
  return g;
}
