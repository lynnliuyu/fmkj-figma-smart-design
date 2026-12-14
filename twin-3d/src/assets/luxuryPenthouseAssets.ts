import * as THREE from 'three';
import { clamp, mm } from '../core/geometryUtils';
import { mergeGroupMeshesByMaterial } from '../core/meshMerge';
import type { AssetBuildContext, AssetDefinition, WhiteModelMaterials } from '../core/types';
import { createFallbackHelpers, defineAsset } from './parametricPlaceholder';

interface LuxuryPenthousePalette {
  brushedSteel: THREE.MeshStandardMaterial;
  satinSteelLeaf: THREE.MeshStandardMaterial;
  darkTitanium: THREE.MeshStandardMaterial;
  champagneBronze: THREE.MeshStandardMaterial;
  indicatorGlow: THREE.MeshStandardMaterial;
  cashmereBody: THREE.MeshStandardMaterial;
  lightOak: THREE.MeshStandardMaterial;
  velvetTaupe: THREE.MeshStandardMaterial;
  jewelryAccent: THREE.MeshStandardMaterial;
  showcaseGlass: THREE.MeshPhysicalMaterial;
  textures: THREE.DataTexture[];
}

const luxuryPalettes = new WeakMap<WhiteModelMaterials, LuxuryPenthousePalette>();

/** 程序化生成细腻竖向拉丝不锈钢微纹理（Node / 浏览器无 Canvas 依赖通用） */
function createBrushedSteelTexture(): THREE.DataTexture {
  const size = 96;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = (y / size) * Math.PI * 2;
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      // 竖向细腻拉丝条纹 + 极微弱水平金属光泽梯度
      const verticalHairline =
        Math.sin(u * 23 + ((x * 17) % 7) * 0.25) * 4.5 +
        (((x * 41 + y * 3) % 13) - 6) * 0.85;
      const sheen = Math.cos(v * 2) * 3.0;
      const luma = clamp(Math.round(230 + verticalHairline + sheen), 206, 248);
      const offset = (y * size + x) * 4;
      data[offset] = luma;
      data[offset + 1] = clamp(luma + 1, 0, 255);
      data[offset + 2] = clamp(luma + 3, 0, 255);
      data[offset + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.repeat.set(2, 2);
  tex.needsUpdate = true;
  return tex;
}

/** 程序化生成低饱和浅白橡木细纹纹理（契合建筑沙盘美学，拒绝偏黄发红） */
function createWarmOakTexture(): THREE.DataTexture {
  const size = 96;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    const v = (y / size) * Math.PI * 2;
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const grain =
        Math.sin(v * 11 + Math.sin(u * 2) * 0.6) * 7.5 +
        Math.cos(v * 24 + u * 2) * 3.2 +
        (((x * 13 + y * 31) % 9) - 4) * 0.9;
      const r = clamp(Math.round(224 + grain), 188, 246);
      const g = clamp(Math.round(213 + grain * 0.9), 178, 236);
      const b = clamp(Math.round(196 + grain * 0.78), 162, 222);
      const offset = (y * size + x) * 4;
      data[offset] = r;
      data[offset + 1] = g;
      data[offset + 2] = b;
      data[offset + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.repeat.set(2, 2);
  tex.needsUpdate = true;
  return tex;
}

/** 程序化生成哑光羊绒微肌理（消除大面积纯色塑料感） */
function createCashmereGrainTexture(): THREE.DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const micro = (((x * 29 + y * 53) % 11) - 5) * 0.9;
      const luma = clamp(Math.round(236 + micro), 222, 248);
      const offset = (y * size + x) * 4;
      data[offset] = luma;
      data[offset + 1] = Math.round(luma * 0.99);
      data[offset + 2] = Math.round(luma * 0.97);
      data[offset + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.repeat.set(3, 3);
  tex.needsUpdate = true;
  return tex;
}

function getLuxuryPenthousePalette(materials: WhiteModelMaterials): LuxuryPenthousePalette {
  const cached = luxuryPalettes.get(materials);
  if (cached) return cached;

  const steelTex = createBrushedSteelTexture();
  const oakTex = createWarmOakTexture();
  const cashmereTex = createCashmereGrainTexture();

  const makeStd = (
    name: string,
    params: THREE.MeshStandardMaterialParameters
  ): THREE.MeshStandardMaterial => {
    const mat = new THREE.MeshStandardMaterial(params);
    mat.name = name;
    return mat;
  };

  const showcaseGlass = new THREE.MeshPhysicalMaterial({
    color: 0xe4eef4,
    metalness: 0.06,
    roughness: 0.06,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
  });
  showcaseGlass.name = 'LuxuryPenthouse_ShowcaseGlass';

  const palette: LuxuryPenthousePalette = {
    brushedSteel: makeStd('LuxuryPenthouse_BrushedSteel', {
      color: 0xcbd0d7,
      metalness: 0.84,
      roughness: 0.28,
      map: steelTex,
      bumpMap: steelTex,
      bumpScale: 0.0008,
    }),
    satinSteelLeaf: makeStd('LuxuryPenthouse_SatinSteelLeaf', {
      color: 0xdbe0e6,
      metalness: 0.8,
      roughness: 0.24,
      map: steelTex,
      bumpMap: steelTex,
      bumpScale: 0.0006,
    }),
    darkTitanium: makeStd('LuxuryPenthouse_DarkTitanium', {
      color: 0x2b2f36,
      metalness: 0.68,
      roughness: 0.36,
    }),
    champagneBronze: makeStd('LuxuryPenthouse_ChampagneBronze', {
      color: 0xbba380,
      metalness: 0.76,
      roughness: 0.3,
    }),
    indicatorGlow: makeStd('LuxuryPenthouse_IndicatorGlow', {
      color: 0xfff1d6,
      emissive: 0xffcb7d,
      emissiveIntensity: 1.5,
      roughness: 0.18,
      metalness: 0.05,
    }),
    cashmereBody: makeStd('LuxuryPenthouse_CashmereBody', {
      color: 0xe3ded5,
      roughness: 0.62,
      metalness: 0.02,
      map: cashmereTex,
    }),
    lightOak: makeStd('LuxuryPenthouse_LightOak', {
      color: 0xcab69c,
      roughness: 0.56,
      metalness: 0.03,
      map: oakTex,
      bumpMap: oakTex,
      bumpScale: 0.0012,
    }),
    velvetTaupe: makeStd('LuxuryPenthouse_VelvetTaupe', {
      color: 0x958a7e,
      roughness: 0.92,
      metalness: 0.01,
    }),
    jewelryAccent: makeStd('LuxuryPenthouse_JewelryAccent', {
      color: 0xede7de,
      roughness: 0.44,
      metalness: 0.1,
    }),
    showcaseGlass,
    textures: [steelTex, oakTex, cashmereTex],
  };

  luxuryPalettes.set(materials, palette);
  materials.get('stoneCounter').addEventListener('dispose', () => {
    palette.brushedSteel.dispose();
    palette.satinSteelLeaf.dispose();
    palette.darkTitanium.dispose();
    palette.champagneBronze.dispose();
    palette.indicatorGlow.dispose();
    palette.cashmereBody.dispose();
    palette.lightOak.dispose();
    palette.velvetTaupe.dispose();
    palette.jewelryAccent.dispose();
    palette.showcaseGlass.dispose();
    for (const tex of palette.textures) tex.dispose();
    luxuryPalettes.delete(materials);
  });

  return palette;
}

/** 创建 XZ 平面圆角矩形 / 跑道形挤压几何体（垂直方向居中于 local Y ∈ [-thick/2, thick/2]） */
function makeRoundedPlanExtrusion(
  widthMm: number,
  depthMm: number,
  thicknessMm: number,
  cornerRadiusMm: number,
  bevelMm = 0
): THREE.BufferGeometry {
  const safeBevel = clamp(bevelMm, 0, Math.min(thicknessMm * 0.22, cornerRadiusMm * 0.35));
  const hw = Math.max(12, widthMm * 0.5 - safeBevel);
  const hd = Math.max(12, depthMm * 0.5 - safeBevel);
  const r = clamp(cornerRadiusMm - safeBevel, 2, Math.min(hw - 1, hd - 1));

  const shape = new THREE.Shape();
  shape.moveTo(-mm(hw - r), -mm(hd));
  shape.lineTo(mm(hw - r), -mm(hd));
  shape.absarc(mm(hw - r), -mm(hd - r), mm(r), -Math.PI * 0.5, 0, false);
  shape.lineTo(mm(hw), mm(hd - r));
  shape.absarc(mm(hw - r), mm(hd - r), mm(r), 0, Math.PI * 0.5, false);
  shape.lineTo(-mm(hw - r), mm(hd));
  shape.absarc(-mm(hw - r), mm(hd - r), mm(r), Math.PI * 0.5, Math.PI, false);
  shape.lineTo(-mm(hw), -mm(hd - r));
  shape.absarc(-mm(hw - r), -mm(hd - r), mm(r), Math.PI, Math.PI * 1.5, false);
  shape.closePath();

  const coreDepth = Math.max(2, thicknessMm - safeBevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: mm(coreDepth),
    curveSegments: 14,
    bevelEnabled: safeBevel >= 1.5,
    bevelThickness: mm(safeBevel),
    bevelSize: mm(safeBevel),
    bevelSegments: 2,
  });
  // 将默认沿 +Z 挤压的几何体旋转至沿 +Y，且沿 Y 轴对称居中
  geo.rotateX(-Math.PI * 0.5);
  geo.translate(0, -mm(coreDepth * 0.5), 0);
  geo.computeVertexNormals();
  return geo;
}

/**
 * 私梯入户不锈钢双开电梯门（`elevator_door`）：
 * 建筑级拉丝不锈钢门套与深钛阴角收边 + 对开拉丝双扇滑动门叶 + 地坎导轨 +
 * 门头曜石玻璃微光楼层指示牌 + 右侧立柱拉丝呼梯面板（合批 <= 5 DrawCalls）。
 * 严格遵循 `pivotY = 'bottom'`, `pivotZ = 'back'`（`x ∈ [-w/2, w/2]`, `y ∈ [0, h]`, `z ∈ [0, d]`）。
 */
function buildElevatorDoor(ctx: AssetBuildContext): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  const pal = getLuxuryPenthousePalette(ctx.materials);
  const g = new THREE.Group();
  g.name = 'elevator_door_root';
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
    if (bw < 1.5 || bh < 1.5 || bd < 1.5) return null;
    const m = hlp.box(bw, bh, bd, x, y, z, 'metal', { edges: false, exact: true, radiusMm });
    m.material = mat;
    return m;
  };
  const addCyl = (
    r: number,
    ch: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    rotX = 0
  ) => {
    const m = hlp.cyl(r, r, ch, x, y, z, 'metal', { segs: 12, rotX, edges: false, exact: true });
    m.material = mat;
    return m;
  };

  const plaqueProtrude = 8;
  const casingD = Math.max(88, d - plaqueProtrude);
  const jambW = clamp(w * 0.105, 95, 165);
  const headerH = clamp(h * 0.088, 160, 230);
  const sillH = 14;
  const clearW = Math.max(540, w - jambW * 2);
  const clearH = Math.max(1700, h - headerH - sillH);

  // 1. 贴地深钛地坎踏板与双道滑动门导轨（精确落于 y = 0）
  addBox(w, sillH, casingD, 0, sillH * 0.5, casingD * 0.5, pal.darkTitanium, 0);
  for (const frac of [0.4, 0.52]) {
    addBox(clearW + 16, 3, 6, 0, sillH + 1.5, casingD * frac, pal.brushedSteel, 0);
  }

  // 2. 完整背封井道板（独立展台或贴墙均不漏空透底）
  addBox(w - 14, h - sillH - 8, 12, 0, sillH + (h - sillH - 8) * 0.5, 6, pal.darkTitanium, 0);

  // 3. 拉丝不锈钢门套外框（左右立柱 + 顶部加厚门头过梁 + 内斜收口）
  const jambH = h - sillH;
  for (const sx of [-1, 1] as const) {
    const jx = sx * (w * 0.5 - jambW * 0.5);
    addBox(jambW, jambH, casingD, jx, sillH + jambH * 0.5, casingD * 0.5, pal.brushedSteel, 3);
    // 内侧门洞深钛阴角收边条（勾勒建筑立体进深）
    const innerEdgeX = sx * (clearW * 0.5 + 4);
    addBox(8, clearH, casingD * 0.56, innerEdgeX, sillH + clearH * 0.5, casingD * 0.68, pal.darkTitanium, 0);
  }
  addBox(clearW, headerH, casingD, 0, h - headerH * 0.5, casingD * 0.5, pal.brushedSteel, 3);
  // 门头下沿香槟金极细建筑压线
  addBox(clearW + jambW * 0.3, 6, 8, 0, sillH + clearH + 3, casingD - 2, pal.champagneBronze, 0);

  // 4. 对开拉丝不锈钢双扇门叶 + 中缝深钛防夹密封胶条
  const leafGap = 8;
  const leafW = Math.max(240, (clearW - leafGap - 4) * 0.5);
  const leafH = Math.max(1680, clearH - 4);
  const leafD = 32;
  const leafZ = casingD * 0.56;
  const leafY = sillH + 2 + leafH * 0.5;
  for (const sx of [-1, 1] as const) {
    const lx = sx * (leafGap * 0.5 + leafW * 0.5);
    addBox(leafW, leafH, leafD, lx, leafY, leafZ, pal.satinSteelLeaf, 2.5);
    // 门叶靠中缝侧极细香槟金防撞立面镶边
    addBox(4, leafH - 12, 4, sx * (leafGap * 0.5 + 3), leafY, leafZ + leafD * 0.5 + 1, pal.champagneBronze, 0);
  }
  addBox(leafGap - 1, leafH - 6, leafD - 8, 0, leafY, leafZ - 2, pal.darkTitanium, 0);

  // 5. 门头居中微光楼层指示灯牌（曜石玻璃 + 香槟金细框 + 暖白微光箭头与楼层刻度）
  const signW = clamp(clearW * 0.28, 220, 310);
  const signH = clamp(headerH * 0.39, 58, 82);
  const signY = h - headerH * 0.5;
  addBox(signW + 10, signH + 10, 6, 0, signY, casingD + 2, pal.champagneBronze, 2);
  addBox(signW, signH, 6, 0, signY, casingD + 4, pal.darkTitanium, 1.5);

  const glowGroup = new THREE.Group();
  const ghlp = createFallbackHelpers(glowGroup, ctx.materials, false);
  const addGlowBox = (bw: number, bh: number, bd: number, x: number, y: number, z: number) => {
    const m = ghlp.box(bw, bh, bd, x, y, z, 'mep', { edges: false, exact: true });
    m.material = pal.indicatorGlow;
    m.castShadow = m.receiveShadow = false;
    return m;
  };
  const glowZ = casingD + 7.2;
  // 左侧上行微光指示箭头（极简两段折线）+ 右侧「18」建筑几何楼层数码段
  const arrowX = -signW * 0.25;
  const arrowL = addGlowBox(16, 4.5, 1.6, arrowX - 5, signY + 3, glowZ);
  arrowL.rotation.z = Math.PI * 0.25;
  const arrowR = addGlowBox(16, 4.5, 1.6, arrowX + 5, signY + 3, glowZ);
  arrowR.rotation.z = -Math.PI * 0.25;
  addGlowBox(4.5, 18, 1.6, arrowX, signY - 3, glowZ);
  // 竖分隔微光细线
  addGlowBox(2.5, signH * 0.44, 1.4, -signW * 0.05, signY, glowZ);
  // 极简数码「1」「8」微光笔画
  const d1x = signW * 0.09;
  addGlowBox(5, 28, 1.6, d1x, signY, glowZ);
  const d2x = signW * 0.24;
  addGlowBox(18, 4.5, 1.6, d2x, signY + 12, glowZ);
  addGlowBox(18, 4.5, 1.6, d2x, signY, glowZ);
  addGlowBox(18, 4.5, 1.6, d2x, signY - 12, glowZ);
  addGlowBox(4.5, 28, 1.6, d2x - 7.5, signY, glowZ);
  addGlowBox(4.5, 28, 1.6, d2x + 7.5, signY, glowZ);

  // 6. 右侧门套立柱精致呼梯控制面板（高度 1080mm，符合无障碍人体工学）
  const callX = w * 0.5 - jambW * 0.5;
  const callY = clamp(h * 0.46, 980, 1140);
  const callW = clamp(jambW * 0.46, 52, 74);
  const callH = 204;
  addBox(callW + 6, callH + 6, 5, callX, callY, casingD + 1.5, pal.champagneBronze, 2);
  addBox(callW, callH, 5, callX, callY, casingD + 3.5, pal.darkTitanium, 1.5);
  // 上/下呼梯按键（上方点亮暖微光环，下方哑光金属环）
  addCyl(14.5, 2.2, callX, callY + 34, casingD + 6.4, pal.indicatorGlow, Math.PI * 0.5);
  addCyl(10.5, 3.2, callX, callY + 34, casingD + 6.9, pal.satinSteelLeaf, Math.PI * 0.5);
  addCyl(14.5, 2.2, callX, callY - 34, casingD + 6.4, pal.champagneBronze, Math.PI * 0.5);
  addCyl(10.5, 3.2, callX, callY - 34, casingD + 6.9, pal.satinSteelLeaf, Math.PI * 0.5);

  mergeGroupMeshesByMaterial(g);
  mergeGroupMeshesByMaterial(glowGroup);
  glowGroup.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.name = 'elevator_floor_indicator_glow';
      obj.castShadow = obj.receiveShadow = false;
    }
  });
  g.add(glowGroup);
  return g;
}

/**
 * 衣帽间透明玻璃顶首饰抽屉中岛柜（`closet_island`）：
 * 内退深钛踢脚线 + 温润羊绒米白双面抽屉立面 + 浅白橡木竖向格栅侧翼 + 香槟金纤细拉手与展柜顶框 +
 * 暖灰绒面首饰格网（含手表枕/戒指槽/陶盘白模细节）+ 通透物理玻璃顶板与暗藏展柜微光灯槽（合批 <= 6 DrawCalls）。
 * 严格遵循 `pivotY = 'bottom'`, `pivotZ = 'center'`（`x ∈ [-w/2, w/2]`, `y ∈ [0, h]`, `z ∈ [-d/2, d/2]`）。
 */
function buildClosetIsland(ctx: AssetBuildContext): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  const pal = getLuxuryPenthousePalette(ctx.materials);
  const g = new THREE.Group();
  g.name = 'closet_island_root';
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
    if (bw < 1.5 || bh < 1.5 || bd < 1.5) return null;
    const m = hlp.box(bw, bh, bd, x, y, z, 'cabinet', { edges: false, exact: true, radiusMm });
    m.material = mat;
    return m;
  };
  const addCyl = (
    r: number,
    ch: number,
    x: number,
    y: number,
    z: number,
    mat: THREE.Material,
    rotZ = 0
  ) => {
    const m = hlp.cyl(r, r, ch, x, y, z, 'furniture', { segs: 12, rotZ, edges: false, exact: true });
    m.material = mat;
    return m;
  };

  const plinthH = clamp(h * 0.084, 58, 80);
  const showcaseH = clamp(h * 0.175, 130, 168);
  const bodyH = Math.max(360, h - plinthH - showcaseH);
  const bodyBotY = plinthH;
  const bodyTopY = plinthH + bodyH;
  const frameT = 14;
  const cornerW = 28;

  // 1. 内退深钛踢脚基座（精确落于 y = 0）
  addBox(w - 72, plinthH, d - 72, 0, plinthH * 0.5, 0, pal.darkTitanium, 0);

  // 2. 下部主柜芯体（深钛内退底芯，让每条抽屉缝呈现真实建筑阴影沟槽）
  addBox(w - 30, bodyH, d - 30, 0, bodyBotY + bodyH * 0.5, 0, pal.darkTitanium, 0);
  // 四角竖向羊绒白立柱收口
  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      addBox(
        cornerW,
        bodyH,
        cornerW,
        sx * (w * 0.5 - cornerW * 0.5),
        bodyBotY + bodyH * 0.5,
        sz * (d * 0.5 - cornerW * 0.5),
        pal.cashmereBody,
        2.5
      );
    }
  }

  // 3. 左右两侧（±X）浅白橡木竖向雕塑格栅护墙板
  const sideSpanZ = Math.max(120, d - cornerW * 2 - 8);
  const slatCount = clamp(Math.round(sideSpanZ / 42), 6, 16);
  const slatPitch = sideSpanZ / slatCount;
  const slatW = slatPitch * 0.58;
  for (const sx of [-1, 1] as const) {
    // 内衬浅木底板
    addBox(12, bodyH - 6, sideSpanZ + 6, sx * (w * 0.5 - 18), bodyBotY + bodyH * 0.5, 0, pal.darkTitanium, 0);
    for (let i = 0; i < slatCount; i++) {
      const sz = -sideSpanZ * 0.5 + (i + 0.5) * slatPitch;
      addBox(14, bodyH - 8, slatW, sx * (w * 0.5 - 7), bodyBotY + bodyH * 0.5, sz, pal.lightOak, 2.5);
    }
  }

  // 4. 前后双面（±Z）三层抽屉立面 + 香槟金细长嵌入式拉手
  const frontSpanW = Math.max(240, w - cornerW * 2 - 10);
  const cols = w >= 1220 ? 2 : 1;
  const rows = 3;
  const gap = 5;
  const drawerW = (frontSpanW - gap * (cols - 1)) / cols;
  const drawerH = (bodyH - 12 - gap * (rows - 1)) / rows;
  const drawerD = 18;
  const pullW = clamp(drawerW * 0.34, 120, 260);

  for (const sz of [-1, 1] as const) {
    for (let c = 0; c < cols; c++) {
      const dx = -frontSpanW * 0.5 + drawerW * 0.5 + c * (drawerW + gap);
      for (let r = 0; r < rows; r++) {
        const dy = bodyBotY + 6 + drawerH * 0.5 + r * (drawerH + gap);
        addBox(drawerW, drawerH, drawerD, dx, dy, sz * (d * 0.5 - drawerD * 0.5), pal.cashmereBody, 2.5);
        addBox(
          pullW,
          9,
          12,
          dx,
          dy + drawerH * 0.24,
          sz * (d * 0.5 + 2),
          pal.champagneBronze,
          2
        );
      }
    }
  }

  // 5. 上部透明首饰展示层：绒面底盘 + 浅橡木 4×2 精致分格 + 极简腕表/戒指/饰品白模细节
  const deckH = 22;
  const deckY = bodyTopY + deckH * 0.5;
  addBox(w - 22, deckH, d - 22, 0, deckY, 0, pal.velvetTaupe, 0);

  const trayInnerW = Math.max(300, w - frameT * 2 - 26);
  const trayInnerD = Math.max(220, d - frameT * 2 - 26);
  const divH = clamp(showcaseH * 0.36, 42, 58);
  const divT = 12;
  const divY = bodyTopY + deckH + divH * 0.5;
  // 托盘外围木质内衬边
  for (const sz of [-1, 1] as const) {
    addBox(trayInnerW, divH, divT, 0, divY, sz * (trayInnerD * 0.5 - divT * 0.5), pal.lightOak, 1.5);
  }
  for (const sx of [-1, 1] as const) {
    addBox(divT, divH, trayInnerD - divT * 2, sx * (trayInnerW * 0.5 - divT * 0.5), divY, 0, pal.lightOak, 1.5);
  }
  // 纵向中隔 + 3 道横向分格（形成 4×2 首饰格网）
  const trayCols = w >= 1200 ? 4 : 3;
  addBox(trayInnerW - divT * 2, divH - 4, divT, 0, divY - 2, 0, pal.lightOak, 1.5);
  for (let i = 1; i < trayCols; i++) {
    const xPos = -trayInnerW * 0.5 + (trayInnerW * i) / trayCols;
    addBox(divT, divH - 4, trayInnerD - divT * 2, xPos, divY - 2, 0, pal.lightOak, 1.5);
  }

  // 精致首饰格内微型陈列细节（腕表枕、戒指绒槽、圆形饰品瓷盘）
  const cellW = trayInnerW / trayCols;
  const cellD = trayInnerD * 0.5;
  const itemBaseY = bodyTopY + deckH;
  // 左前格：3 枚横向圆柱手表枕 + 香槟金表圈剪影
  const watchCellX = -trayInnerW * 0.5 + cellW * 0.5;
  const frontCellZ = cellD * 0.5;
  const backCellZ = -cellD * 0.5;
  for (let i = -1; i <= 1; i++) {
    const wx = watchCellX + i * Math.min(72, cellW * 0.26);
    addCyl(18, Math.min(54, cellW * 0.2), wx, itemBaseY + 18, frontCellZ, pal.velvetTaupe, Math.PI * 0.5);
    addBox(26, 38, 12, wx, itemBaseY + 20, frontCellZ, pal.champagneBronze, 3);
  }
  // 第二格：4 条平行戒指绒面插槽
  const ringCellX = -trayInnerW * 0.5 + cellW * 1.5;
  for (let i = -1.5; i <= 1.5; i += 1) {
    addBox(cellW * 0.72, 22, 26, ringCellX, itemBaseY + 11, frontCellZ + i * (cellD * 0.16), pal.velvetTaupe, 8);
  }
  // 后排首饰陶盘与眼镜托
  addCyl(Math.min(72, cellD * 0.28), 14, watchCellX, itemBaseY + 7, backCellZ, pal.jewelryAccent, 0);
  addBox(cellW * 0.62, 16, cellD * 0.42, ringCellX, itemBaseY + 8, backCellZ, pal.jewelryAccent, 4);
  if (trayCols >= 3) {
    const thirdX = -trayInnerW * 0.5 + cellW * 2.5;
    addBox(cellW * 0.64, 18, cellD * 0.44, thirdX, itemBaseY + 9, frontCellZ, pal.jewelryAccent, 4);
    addCyl(Math.min(56, cellD * 0.22), 16, thirdX, itemBaseY + 8, backCellZ, pal.champagneBronze, 0);
  }

  // 6. 上部香槟金纤细展柜金属框（四根角立柱 + 顶部四周收口压框，精准顶至 y = h）
  const glassTopY = h - frameT * 0.5;
  for (const sx of [-1, 1] as const) {
    for (const sz of [-1, 1] as const) {
      addBox(
        frameT,
        showcaseH,
        frameT,
        sx * (w * 0.5 - frameT * 0.5),
        bodyTopY + showcaseH * 0.5,
        sz * (d * 0.5 - frameT * 0.5),
        pal.champagneBronze,
        1.5
      );
    }
  }
  for (const sz of [-1, 1] as const) {
    addBox(w - frameT * 2, frameT, frameT, 0, glassTopY, sz * (d * 0.5 - frameT * 0.5), pal.champagneBronze, 1.5);
    addBox(w - frameT * 2, 10, frameT, 0, bodyTopY + 5, sz * (d * 0.5 - frameT * 0.5), pal.champagneBronze, 0);
  }
  for (const sx of [-1, 1] as const) {
    addBox(frameT, frameT, d - frameT * 2, sx * (w * 0.5 - frameT * 0.5), glassTopY, 0, pal.champagneBronze, 1.5);
    addBox(frameT, 10, d - frameT * 2, sx * (w * 0.5 - frameT * 0.5), bodyTopY + 5, 0, pal.champagneBronze, 0);
  }

  // 合并全部不透明静态建筑构件
  mergeGroupMeshesByMaterial(g);

  // 7. 展柜顶部内侧暗藏暖光首饰洗光灯条（单独保留以联动夜间智能灯带）
  const ledGroup = new THREE.Group();
  const lhlp = createFallbackHelpers(ledGroup, ctx.materials, false);
  for (const sz of [-1, 1] as const) {
    const strip = lhlp.box(
      Math.max(200, w - frameT * 4),
      6,
      7,
      0,
      h - frameT - 3,
      sz * (d * 0.5 - frameT - 4),
      'mep',
      { edges: false, exact: true }
    );
    strip.material = pal.indicatorGlow;
    strip.castShadow = strip.receiveShadow = false;
  }
  mergeGroupMeshesByMaterial(ledGroup);
  ledGroup.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.name = 'closet_island_showcase_led';
      obj.castShadow = obj.receiveShadow = false;
      obj.renderOrder = 3;
      obj.userData.isEmbeddedLightStrip = true;
      obj.userData.embeddedStripZone = 'cabinet_under';
    }
  });
  g.add(ledGroup);

  // 8. 独立透明物理玻璃顶板与四周展柜围玻（清晰透见内部分层首饰格）
  const glassGroup = new THREE.Group();
  const glassHlp = createFallbackHelpers(glassGroup, ctx.materials, false);
  const addGlass = (bw: number, bh: number, bd: number, x: number, y: number, z: number) => {
    const m = glassHlp.box(bw, bh, bd, x, y, z, 'glass', { edges: false, exact: true });
    m.material = pal.showcaseGlass;
    m.castShadow = false;
    m.receiveShadow = false;
    m.renderOrder = 4;
    return m;
  };
  const sideGlassH = Math.max(40, showcaseH - frameT - 10);
  const sideGlassY = bodyTopY + 10 + sideGlassH * 0.5;
  // 顶面通透玻璃盖板
  addGlass(w - frameT * 2, 8, d - frameT * 2, 0, h - 5, 0);
  // 四周展柜玻璃立面
  for (const sz of [-1, 1] as const) {
    addGlass(w - frameT * 2, sideGlassH, 5, 0, sideGlassY, sz * (d * 0.5 - frameT * 0.5));
  }
  for (const sx of [-1, 1] as const) {
    addGlass(5, sideGlassH, d - frameT * 2, sx * (w * 0.5 - frameT * 0.5), sideGlassY, 0);
  }
  mergeGroupMeshesByMaterial(glassGroup);
  glassGroup.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.name = 'closet_island_glass_enclosure';
      obj.castShadow = false;
      obj.receiveShadow = false;
      obj.renderOrder = 4;
    }
  });
  g.add(glassGroup);

  return g;
}

/**
 * 多功能房 / 家庭活动室大尺寸圆弧长桌（`activity_table`）：
 * 优雅大圆角跑道形实木厚桌面（带底部倒角收边与居中隐形香槟金走线槽）+ 内退深钛结构框 +
 * 双雕塑感圆弧竖棱柱墩底座与实木拉结横梁（合批 <= 4 DrawCalls）。
 * 严格遵循 `pivotY = 'bottom'`, `pivotZ = 'center'`（`x ∈ [-w/2, w/2]`, `y ∈ [0, h]`, `z ∈ [-d/2, d/2]`）。
 */
function buildActivityTable(ctx: AssetBuildContext): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  const pal = getLuxuryPenthousePalette(ctx.materials);
  const g = new THREE.Group();
  g.name = 'activity_table_root';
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
    if (bw < 1.5 || bh < 1.5 || bd < 1.5) return null;
    const m = hlp.box(bw, bh, bd, x, y, z, 'woodLight', { edges: false, exact: true, radiusMm });
    m.material = mat;
    return m;
  };

  const topT = clamp(h * 0.06, 38, 48);
  const apronH = 30;
  const glideH = 16;
  const cornerR = clamp(d * 0.25, 110, 230);

  // 1. 雕塑感大圆弧实木厚桌面（顶面精准落于 y = h）
  const topGeo = makeRoundedPlanExtrusion(w, d, topT, cornerR, 7);
  const topMesh = new THREE.Mesh(topGeo, pal.lightOak);
  topMesh.position.set(0, mm(h - topT * 0.5), 0);
  topMesh.castShadow = true;
  topMesh.receiveShadow = true;
  g.add(topMesh);

  // 居中嵌入式极简香槟金桌面电源/走线盖板（凸显多功能房工作/活动长桌属性，区别于矮茶几）
  const grommetW = clamp(w * 0.17, 240, 420);
  addBox(grommetW, 3, 66, 0, h - 0.8, 0, pal.champagneBronze, 1.5);
  addBox(grommetW - 18, 3.6, 44, 0, h - 0.5, 0, pal.darkTitanium, 1);

  // 2. 桌面下内退深钛结构围裙框
  const apronGeo = makeRoundedPlanExtrusion(
    Math.max(400, w - 220),
    Math.max(260, d - 200),
    apronH,
    Math.max(40, cornerR - 80),
    2
  );
  const apronMesh = new THREE.Mesh(apronGeo, pal.darkTitanium);
  apronMesh.position.set(0, mm(h - topT - apronH * 0.5), 0);
  apronMesh.castShadow = true;
  apronMesh.receiveShadow = true;
  g.add(apronMesh);

  // 3. 左右对称双圆弧雕塑柱墩底座（跑道形截面 + 建筑竖向格栅浮棱 + 底部香槟金收口环与深钛地脚）
  const legW = clamp(w * 0.072, 130, 180);
  const legD = clamp(d * 0.62, 420, 620);
  const legOffsetX = w * 0.305;
  const legH = Math.max(360, h - topT - glideH);
  const collarH = 14;
  const legBodyH = Math.max(320, legH - collarH);
  const legCenterY = glideH + collarH + legBodyH * 0.5;
  const ribSpanZ = Math.max(120, legD - legW * 0.95);
  const ribCount = 5;

  for (const sx of [-1, 1] as const) {
    const lx = sx * legOffsetX;
    // 贴地深钛防潮底座垫（精确落于 y = 0）
    const glideGeo = makeRoundedPlanExtrusion(legW - 12, legD - 16, glideH, (legW - 12) * 0.48, 0);
    const glideMesh = new THREE.Mesh(glideGeo, pal.darkTitanium);
    glideMesh.position.set(mm(lx), mm(glideH * 0.5), 0);
    glideMesh.castShadow = true;
    glideMesh.receiveShadow = true;
    g.add(glideMesh);

    // 底部香槟金建筑收口颈环
    const collarGeo = makeRoundedPlanExtrusion(legW - 4, legD - 6, collarH, (legW - 4) * 0.48, 0);
    const collarMesh = new THREE.Mesh(collarGeo, pal.champagneBronze);
    collarMesh.position.set(mm(lx), mm(glideH + collarH * 0.5), 0);
    collarMesh.castShadow = true;
    collarMesh.receiveShadow = true;
    g.add(collarMesh);

    // 实木圆弧柱墩主体
    const legGeo = makeRoundedPlanExtrusion(legW, legD, legBodyH, legW * 0.48, 3);
    const legMesh = new THREE.Mesh(legGeo, pal.lightOak);
    legMesh.position.set(mm(lx), mm(legCenterY), 0);
    legMesh.castShadow = true;
    legMesh.receiveShadow = true;
    g.add(legMesh);

    // 柱墩内外侧面精致竖向建筑浮棱
    for (const faceSign of [-1, 1] as const) {
      for (let i = 0; i < ribCount; i++) {
        const rz = -ribSpanZ * 0.5 + (ribSpanZ * i) / (ribCount - 1);
        addBox(
          10,
          legBodyH - 12,
          20,
          lx + faceSign * (legW * 0.5 + 2),
          legCenterY,
          rz,
          pal.lightOak,
          3
        );
      }
    }
  }

  // 4. 下部贯穿两座柱墩的实木结构拉结横梁 + 端部香槟金抱箍细节
  const beamSpan = Math.max(400, legOffsetX * 2 - legW * 0.4);
  const beamY = clamp(h * 0.28, 185, 225);
  addBox(beamSpan, 54, 72, 0, beamY, 0, pal.lightOak, 6);
  for (const sx of [-1, 1] as const) {
    addBox(14, 60, 78, sx * (legOffsetX - legW * 0.5 - 10), beamY, 0, pal.champagneBronze, 2);
  }

  mergeGroupMeshesByMaterial(g);
  return g;
}

export const LUXURY_PENTHOUSE_ASSETS: AssetDefinition[] = [
  defineAsset(
    'elevator_door',
    '私梯入户电梯门',
    'Private Lift Stainless Steel Door',
    'entry',
    [
      [1360, 180, 2320],
      [950, 110, 2000],
      [2200, 320, 2800],
    ],
    [
      '电梯门',
      '私梯入户',
      '入户电梯',
      '电梯厅',
      '双开电梯门',
      '不锈钢电梯门',
      'elevator door',
      'private lift',
      'lift door',
      'elevator',
    ],
    '大平层私梯入户拉丝不锈钢双开电梯门套，含深钛阴角收边与地坎导轨、门头曜石玻璃微光楼层指示牌及立柱呼梯面板。',
    buildElevatorDoor,
    { clearance: { front: 1000 } }
  ),

  defineAsset(
    'closet_island',
    '衣帽间玻璃中岛柜',
    'Walk-In Closet Glass-Top Jewelry Island',
    'bedroom',
    [
      [1650, 820, 860],
      [950, 580, 760],
      [2800, 1250, 960],
    ],
    [
      '衣帽间中岛',
      '中岛柜',
      '首饰中岛',
      '首饰柜',
      '玻璃中岛柜',
      '衣帽间岛台',
      'closet island',
      'wardrobe island',
      'jewelry island',
      'dressing island',
    ],
    '豪宅主卧衣帽间透明玻璃顶首饰抽屉中岛柜，含内退深钛踢脚、羊绒白双面抽屉、浅橡木格栅侧板、4×2 绒面首饰格与暗藏微光灯槽。',
    buildClosetIsland,
    { pivotZ: 'center', clearance: { front: 800, back: 800, left: 750, right: 750 } }
  ),

  defineAsset(
    'activity_table',
    '多功能房圆弧长桌',
    'Multi-Purpose Curved Architectural Long Table',
    'study',
    [
      [2200, 960, 750],
      [1500, 720, 680],
      [3600, 1300, 820],
    ],
    [
      '多功能桌',
      '圆弧长桌',
      '活动桌',
      '长桌',
      '工作台',
      '家庭活动桌',
      '手工桌',
      'activity table',
      'long table',
      'workbench',
      'multi-purpose table',
      'studio table',
    ],
    '多功能房与家庭活动室专用大尺寸跑道圆弧实木长桌，含倒角厚桌面、嵌入式香槟金走线盖板与双雕塑感圆弧格栅柱墩底座。',
    buildActivityTable,
    { pivotZ: 'center', clearance: { front: 750, back: 750, left: 650, right: 650 } }
  ),
];
