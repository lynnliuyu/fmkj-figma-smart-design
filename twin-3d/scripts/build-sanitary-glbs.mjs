import { log } from 'node:console';
import { writeFile } from 'node:fs/promises';
import { URL } from 'node:url';
import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

globalThis.FileReader ??= class {
  async readAsArrayBuffer(blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend();
  }
};

function finish(name, color, roughness, metalness = 0, extra = {}) {
  return new THREE.MeshStandardMaterial({ name, color, roughness, metalness, ...extra });
}

const ceramic = finish('Bath_Ceramic', 0xf3f0ea, 0.22, 0.02);
const stone = finish('Bath_StoneCounter', 0xd7d1c7, 0.56, 0.03);
const oak = finish('Bath_SmokedOak', 0x7e6b58, 0.58, 0.02);
const bronze = finish('Bath_BronzeFrame', 0x35312d, 0.34, 0.72);
const metal = finish('Bath_BrushedMetal', 0x8e8a83, 0.24, 0.86);
const drain = finish('Bath_DrainChrome', 0xb8bcc2, 0.16, 0.92);
const mirror = finish('Bath_MirrorGlass', 0xdce5ee, 0.04, 0.92);
const warmLed = finish('Bath_WarmLed', 0xffe6bf, 0.3, 0, { emissive: 0xffc67c, emissiveIntensity: 1.25 });
const water = finish('Bath_Water', 0x7ad0df, 0.08, 0.04, { transparent: true, opacity: 0.44 });

function createBuilder(widthMm, depthMm) {
  const parts = new Map();
  function add(material, geometry, cx, cy, cz) {
    if (geometry.attributes.uv) geometry.deleteAttribute('uv');
    geometry.translate(cx, cy, cz);
    const indexed = geometry.index ? geometry : mergeVertices(geometry);
    if (!parts.has(material)) parts.set(material, []);
    parts.get(material).push(indexed);
  }
  function box(material, w, h, d, cx, cy, cz, bevel = 0) {
    const geo = bevel > 0 ? new RoundedBoxGeometry(w, h, d, 1, bevel) : new THREE.BoxGeometry(w, h, d);
    add(material, geo, cx, cy, cz);
  }
  function cyl(material, rTop, rBot, h, cx, cy, cz, segs = 16, rotX = 0, rotZ = 0) {
    const geo = new THREE.CylinderGeometry(rTop, rBot, h, segs);
    if (rotX) geo.rotateX(rotX);
    if (rotZ) geo.rotateZ(rotZ);
    add(material, geo, cx, cy, cz);
  }
  function finalize(prefix) {
    const group = new THREE.Group();
    for (const [material, geometries] of parts) {
      const merged = mergeGeometries(geometries, false);
      merged.translate(0, 0, -depthMm / 2).scale(0.001, 0.001, 0.001);
      merged.computeVertexNormals();
      const mesh = new THREE.Mesh(merged, material);
      mesh.name = `${prefix}_${material.name}`;
      if (material === water) mesh.name = 'bathWaterSurface';
      group.add(mesh);
    }
    return group;
  }
  return { add, box, cyl, finalize, widthMm, depthMm };
}

/** 构造平滑椭圆环形挤出壳体（用于独立式现代雕塑浴缸外墙与内凹盆腔） */
function makeOvalRingShape(outerRx, outerRz, innerRx, innerRz, segs = 48) {
  const outer = new THREE.Shape();
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    const x = Math.cos(a) * outerRx;
    const y = Math.sin(a) * outerRz;
    if (i === 0) outer.moveTo(x, y);
    else outer.lineTo(x, y);
  }
  if (innerRx > 0 && innerRz > 0) {
    const hole = new THREE.Path();
    for (let i = 0; i <= segs; i++) {
      const a = -(i / segs) * Math.PI * 2;
      const x = Math.cos(a) * innerRx;
      const y = Math.sin(a) * innerRz;
      if (i === 0) hole.moveTo(x, y);
      else hole.lineTo(x, y);
    }
    outer.holes.push(hole);
  }
  return outer;
}

/** 1. 独立式现代雕塑椭圆浴缸（严格水平平放于 y=0，1650 × 780 × 580 mm） */
function buildBathtubGlb() {
  const W = 1650;
  const D = 780;
  const H = 580;
  const tubH = 528;
  const b = createBuilder(W, D);
  const cz = D / 2;

  // 底部略微内收的现代雕塑陶瓷托底（坐实 y = 0..84 mm）
  const plinthShape = makeOvalRingShape(W * 0.44, D * 0.43, 0, 0, 36);
  const plinthGeo = new THREE.ExtrudeGeometry(plinthShape, { depth: 78, bevelEnabled: true, bevelThickness: 6, bevelSize: 6, bevelSegments: 1 });
  plinthGeo.rotateX(-Math.PI / 2);
  b.add(ceramic, plinthGeo, 0, 6, cz);

  // 下半厚壁微张弧形缸壁（y = 76..290 mm）
  const lowerRing = makeOvalRingShape(W * 0.482, D * 0.476, W * 0.395, D * 0.365, 36);
  const lowerGeo = new THREE.ExtrudeGeometry(lowerRing, { depth: 210, bevelEnabled: true, bevelThickness: 8, bevelSize: 6, bevelSegments: 1 });
  lowerGeo.rotateX(-Math.PI / 2);
  b.add(ceramic, lowerGeo, 0, 76, cz);

  // 上半饱满厚壁椭圆缸体 + 圆润收口缸沿（y = 278..528 mm）
  const upperRing = makeOvalRingShape(W * 0.494, D * 0.492, W * 0.422, D * 0.392, 40);
  const upperGeo = new THREE.ExtrudeGeometry(upperRing, { depth: 236, bevelEnabled: true, bevelThickness: 12, bevelSize: 8, bevelSegments: 2 });
  upperGeo.rotateX(-Math.PI / 2);
  b.add(ceramic, upperGeo, 0, 280, cz);

  // 缸底洁白内盆底板（y = 78..108 mm）
  const floorShape = makeOvalRingShape(W * 0.425, D * 0.395, 0, 0, 32);
  const floorGeo = new THREE.ExtrudeGeometry(floorShape, { depth: 30, bevelEnabled: false });
  floorGeo.rotateX(-Math.PI / 2);
  b.add(ceramic, floorGeo, 0, 78, cz);

  // 缸底偏心镀铬弹跳下水口 + 侧壁长条溢水口
  b.cyl(drain, 36, 36, 8, W * 0.24, 111, cz, 16);
  b.cyl(bronze, 26, 26, 4, W * 0.24, 114, cz, 14);
  b.box(drain, 10, 14, 72, W * 0.424, 430, cz, 3);

  // 清澈柔和微光水面（水平内切于缸腔，y = 438 mm）
  const waterShape = makeOvalRingShape(W * 0.418, D * 0.386, 0, 0, 32);
  const waterGeo = new THREE.ShapeGeometry(waterShape);
  waterGeo.rotateX(-Math.PI / 2);
  b.add(water, waterGeo, 0, 438, cz);

  // 缸沿一端极简拉丝金属瀑布出水龙头 + 恒温旋钮（顶高精准落于 H = 580 mm，绝不拉扁缸身）
  const faucetX = W * 0.456;
  b.box(metal, 64, 12, 168, faucetX, tubH + 4, cz, 4);
  b.cyl(metal, 16, 18, 46, faucetX, tubH + 28, cz, 18);
  // 扁平现代瀑布出水嘴伸向缸腔内
  b.box(metal, 135, 16, 44, faucetX - 58, H - 14, cz, 4);
  // 侧边极简圆柱控温阀
  b.cyl(metal, 18, 18, 36, faucetX, tubH + 22, cz - 58, 18);
  b.cyl(metal, 14, 14, 28, faucetX, tubH + 18, cz + 58, 16);

  return b.finalize('Bathtub');
}

/** 2. 主卫双盆浴室洗手台 + 极薄高反光背光镜（1500 × 560 × 1850 mm，正面 +Z，后背 z=0 贴墙） */
function buildDoubleVanityGlbClean() {
  const W = 1500;
  const D = 560;
  const H = 1850;
  const b = createBuilder(W, D);

  const counterTopY = 840;
  const counterT = 36;
  const cabBottomY = 270;
  const cabH = counterTopY - counterT - cabBottomY;
  const cabD = D - 18;

  // 1. 暗青铜落地细腿（精确落于 y=0）
  for (const sx of [-1, 1]) {
    for (const sz of [54, cabD - 44]) {
      b.cyl(bronze, 12, 11, cabBottomY, sx * (W * 0.5 - 56), cabBottomY * 0.5, sz, 14);
      b.cyl(metal, 17, 17, 10, sx * (W * 0.5 - 56), 5, sz, 14);
    }
    b.box(bronze, 18, 18, cabD - 98, sx * (W * 0.5 - 56), 110, (54 + cabD - 44) * 0.5, 2);
  }

  // 2. 烟熏橡木悬浮双抽主柜（顶部内腔为双台下盆留空，杜绝柜体顶面穿入盆腔）
  const basinClearTopY = counterTopY - 134;
  const lowerCarcassH = Math.max(120, basinClearTopY - cabBottomY);
  b.box(oak, W - 8, lowerCarcassH, cabD - 28, 0, cabBottomY + lowerCarcassH * 0.5, (cabD - 28) * 0.5, 3);
  const upperWallH = Math.max(60, counterTopY - counterT - basinClearTopY);
  const upperWallY = basinClearTopY + upperWallH * 0.5;
  // 上部柜体仅保留左右侧板与背板（中空承托白瓷台下盆）
  for (const sx of [-1, 1]) {
    b.box(oak, 22, upperWallH, cabD - 28, sx * (W * 0.5 - 15), upperWallY, (cabD - 28) * 0.5, 2);
  }
  b.box(oak, W - 12, upperWallH, 22, 0, upperWallY, 11, 2);
  const drawerW = (W - 24) * 0.5;
  const upperDrawerH = cabH * 0.43;
  const lowerDrawerH = cabH * 0.47;
  for (const sx of [-1, 1]) {
    const dx = sx * (drawerW * 0.5 + 4);
    b.box(oak, drawerW, lowerDrawerH, 24, dx, cabBottomY + lowerDrawerH * 0.5 + 4, cabD - 14, 3);
    b.box(oak, drawerW, upperDrawerH, 24, dx, counterTopY - counterT - upperDrawerH * 0.5 - 8, cabD - 14, 3);
    b.box(bronze, drawerW - 32, 10, 10, dx, cabBottomY + lowerDrawerH + 12, cabD - 18, 2);
    b.box(bronze, drawerW - 32, 10, 10, dx, counterTopY - counterT - 5, cabD - 18, 2);
  }
  b.box(warmLed, W - 180, 8, 14, 0, cabBottomY - 4, cabD * 0.52, 1);

  // 3. 暖灰岩板台面 + 双下沉陶瓷盆 + 双拉丝金属龙头
  const basinW = 468;
  const basinD = 324;
  const basinOffsetX = 368;
  const basinZ = D * 0.56;
  const backStripD = Math.max(80, basinZ - basinD * 0.5);
  const frontStripD = Math.max(55, D - (basinZ + basinD * 0.5));
  const midStripW = Math.max(80, basinOffsetX * 2 - basinW);
  const sideStripW = Math.max(60, W * 0.5 - basinOffsetX - basinW * 0.5);
  const counterY = counterTopY - counterT * 0.5;

  b.box(stone, W, counterT, backStripD, 0, counterY, backStripD * 0.5, 3);
  b.box(stone, W, counterT, frontStripD, 0, counterY, D - frontStripD * 0.5, 3);
  b.box(stone, midStripW, counterT, basinD, 0, counterY, basinZ, 2);
  for (const sx of [-1, 1]) {
    b.box(stone, sideStripW, counterT, basinD, sx * (W * 0.5 - sideStripW * 0.5), counterY, basinZ, 2);
  }
  b.box(stone, W, 64, 18, 0, counterTopY + 32, 9, 2);

  for (const sx of [-1, 1]) {
    addBasinAndFaucetClean(b, sx * basinOffsetX, counterTopY, D, basinW, basinD);
  }

  // 4. 纤薄高反光双联金属框浴室镜（总厚仅 28mm，含柔和背光暖光带）
  const mirrorBotY = 1130;
  const mirrorH = H - mirrorBotY; // 720 mm
  const mirrorW = W - 64; // 1436 mm
  const mirrorMidY = mirrorBotY + mirrorH * 0.5;
  const bezel = 12;

  // 隐形贴墙铝背框（z = 0..13）
  b.box(bronze, mirrorW - 44, mirrorH - 44, 12, 0, mirrorMidY, 6, 2);
  // 四周柔和背光暖光灯带（z = 4..13，微微贴墙透出氛围暖光）
  b.box(warmLed, mirrorW - 18, 12, 9, 0, mirrorBotY + 16, 8, 2);
  b.box(warmLed, mirrorW - 18, 12, 9, 0, H - 16, 8, 2);
  b.box(warmLed, 12, mirrorH - 40, 9, -mirrorW * 0.5 + 16, mirrorMidY, 8, 2);
  b.box(warmLed, 12, mirrorH - 40, 9, mirrorW * 0.5 - 16, mirrorMidY, 8, 2);

  // 极细暗青铜外边框 + 中分细筋（z = 12..28）
  b.box(bronze, mirrorW, bezel, 16, 0, H - bezel * 0.5, 20, 2);
  b.box(bronze, mirrorW, bezel, 16, 0, mirrorBotY + bezel * 0.5, 20, 2);
  b.box(bronze, bezel, mirrorH - bezel * 2, 16, -mirrorW * 0.5 + bezel * 0.5, mirrorMidY, 20, 2);
  b.box(bronze, bezel, mirrorH - bezel * 2, 16, mirrorW * 0.5 - bezel * 0.5, mirrorMidY, 20, 2);
  b.box(bronze, 6, mirrorH - bezel * 2, 16, 0, mirrorMidY, 20, 1);

  // 双块高反光银镜玻璃（z = 21..27，正面朝向 +Z）
  const paneW = (mirrorW - bezel * 2 - 6) * 0.5;
  for (const sx of [-1, 1]) {
    b.box(mirror, paneW, mirrorH - bezel * 2, 6, sx * (paneW * 0.5 + 3), mirrorMidY, 24, 1);
  }

  return b.finalize('DoubleVanity');
}

function addBasinAndFaucetClean(b, cx, counterTopY, counterD, basinW, basinD, stemH = 148) {
  const basinZ = counterD * 0.56;
  const bowlH = 124;
  const wallT = 18;
  const bottomY = counterTopY - bowlH;

  // 白色光滑陶瓷台下盆腔与微收口外唇
  b.box(ceramic, basinW + 16, 10, 16, cx, counterTopY + 3, basinZ - basinD * 0.5, 3);
  b.box(ceramic, basinW + 16, 10, 16, cx, counterTopY + 3, basinZ + basinD * 0.5, 3);
  b.box(ceramic, 16, 10, basinD, cx - basinW * 0.5, counterTopY + 3, basinZ, 3);
  b.box(ceramic, 16, 10, basinD, cx + basinW * 0.5, counterTopY + 3, basinZ, 3);
  b.box(ceramic, basinW, 18, basinD, cx, bottomY + 9, basinZ, 4);
  b.box(ceramic, basinW, bowlH, wallT, cx, bottomY + bowlH * 0.5, basinZ - basinD * 0.5 + wallT * 0.5, 2);
  b.box(ceramic, basinW, bowlH, wallT, cx, bottomY + bowlH * 0.5, basinZ + basinD * 0.5 - wallT * 0.5, 2);
  b.box(ceramic, wallT, bowlH, basinD - wallT * 2, cx - basinW * 0.5 + wallT * 0.5, bottomY + bowlH * 0.5, basinZ, 2);
  b.box(ceramic, wallT, bowlH, basinD - wallT * 2, cx + basinW * 0.5 - wallT * 0.5, bottomY + bowlH * 0.5, basinZ, 2);
  b.cyl(drain, 25, 25, 8, cx, bottomY + 20, basinZ, 20);

  // 拉丝金属极简水龙头（朝 +Z 伸入盆内）
  const faucetZ = Math.max(54, basinZ - basinD * 0.5 - 42);
  b.cyl(metal, 19, 21, 10, cx, counterTopY + 5, faucetZ, 18);
  b.cyl(metal, 13, 14, stemH, cx, counterTopY + stemH * 0.5, faucetZ, 18);
  b.box(metal, 20, 14, 126, cx, counterTopY + stemH - 12, faucetZ + 56, 4);
  b.box(metal, 12, 9, 54, cx + 18, counterTopY + stemH + 5, faucetZ + 10, 3);
}

/** 3. 单盆现代悬浮浴室洗手台柜（900 × 500 × 830 mm，正面 +Z，后背 z=0 贴墙） */
function buildBathroomVanityGlb() {
  const W = 900;
  const D = 500;
  const H = 830;
  const b = createBuilder(W, D);

  const counterTopY = 742;
  const counterT = 34;
  const cabBottomY = 230;
  const cabH = counterTopY - counterT - cabBottomY;
  const cabD = D - 18;

  // 细暗青铜落地支撑腿（y=0..230）
  for (const sx of [-1, 1]) {
    for (const sz of [50, cabD - 42]) {
      b.cyl(bronze, 11, 10, cabBottomY, sx * (W * 0.5 - 46), cabBottomY * 0.5, sz, 14);
      b.cyl(metal, 16, 16, 10, sx * (W * 0.5 - 46), 5, sz, 14);
    }
    b.box(bronze, 16, 16, cabD - 92, sx * (W * 0.5 - 46), 95, (50 + cabD - 42) * 0.5, 2);
  }

  // 烟熏橡木双层悬浮抽屉柜（顶部中空留给台下陶瓷盆，杜绝柜顶穿透盆底）
  const basinClearTopY = counterTopY - 134;
  const lowerCarcassH = Math.max(120, basinClearTopY - cabBottomY);
  b.box(oak, W - 8, lowerCarcassH, cabD - 26, 0, cabBottomY + lowerCarcassH * 0.5, (cabD - 26) * 0.5, 3);
  const upperWallH = Math.max(60, counterTopY - counterT - basinClearTopY);
  const upperWallY = basinClearTopY + upperWallH * 0.5;
  for (const sx of [-1, 1]) {
    b.box(oak, 22, upperWallH, cabD - 26, sx * (W * 0.5 - 15), upperWallY, (cabD - 26) * 0.5, 2);
  }
  b.box(oak, W - 12, upperWallH, 22, 0, upperWallY, 11, 2);
  const drawerW = W - 16;
  const lowerH = cabH * 0.48;
  const upperH = cabH * 0.42;
  b.box(oak, drawerW, lowerH, 24, 0, cabBottomY + lowerH * 0.5 + 4, cabD - 13, 3);
  b.box(oak, drawerW, upperH, 24, 0, counterTopY - counterT - upperH * 0.5 - 6, cabD - 13, 3);
  b.box(bronze, drawerW - 36, 10, 10, 0, cabBottomY + lowerH + 12, cabD - 17, 2);
  b.box(bronze, drawerW - 36, 10, 10, 0, counterTopY - counterT - 5, cabD - 17, 2);
  b.box(warmLed, W - 140, 8, 12, 0, cabBottomY - 4, cabD * 0.52, 1);

  // 浅暖岩板台面 + 中央单下沉白瓷盆 + 矮身极简龙头（龙头顶精确落于 H = 830 mm）
  const basinW = 490;
  const basinD = 308;
  const basinZ = D * 0.56;
  const backStripD = Math.max(76, basinZ - basinD * 0.5);
  const frontStripD = Math.max(50, D - (basinZ + basinD * 0.5));
  const sideStripW = Math.max(60, (W - basinW) * 0.5);
  const counterY = counterTopY - counterT * 0.5;

  b.box(stone, W, counterT, backStripD, 0, counterY, backStripD * 0.5, 3);
  b.box(stone, W, counterT, frontStripD, 0, counterY, D - frontStripD * 0.5, 3);
  for (const sx of [-1, 1]) {
    b.box(stone, sideStripW, counterT, basinD, sx * (W * 0.5 - sideStripW * 0.5), counterY, basinZ, 2);
  }
  b.box(stone, W, 54, 16, 0, counterTopY + 27, 8, 2);

  addBasinAndFaucetClean(b, 0, counterTopY, D, basinW, basinD, H - counterTopY - 12);
  return b.finalize('BathroomVanity');
}

/** 4. 轻薄高反光浴室收纳镜柜（900 × 160 × 750 mm，正面 +Z 高反光银镜 + 极细金属框 + 上下柔和背光灯带） */
function buildMirrorCabinetGlb() {
  const W = 900;
  const D = 160;
  const H = 750;
  const b = createBuilder(W, D);

  const carcassD = 122;
  const carcassW = W - 18;
  const carcassH = H - 22;
  const midY = H * 0.5;

  // 1. 隐蔽微退暗木收纳柜箱（z = 0..122）
  b.box(oak, carcassW, carcassH, carcassD, 0, midY, carcassD * 0.5, 2);
  // 底部与顶部纤细暗藏暖光洗台/洗墙灯条（z = 18..52）
  b.box(warmLed, W - 76, 10, 22, 0, 8, 46, 2);
  b.box(warmLed, W - 76, 10, 20, 0, H - 8, 32, 2);

  // 2. 前置极细暗青铜金属外框与双门分缝（z = 122..154）
  const bezel = 10;
  b.box(bronze, W, bezel, 32, 0, H - bezel * 0.5, 138, 2);
  b.box(bronze, W, bezel, 32, 0, bezel * 0.5, 138, 2);
  b.box(bronze, bezel, H - bezel * 2, 32, -W * 0.5 + bezel * 0.5, midY, 138, 2);
  b.box(bronze, bezel, H - bezel * 2, 32, W * 0.5 - bezel * 0.5, midY, 138, 2);
  // 双门中间 5mm 阴影分缝与底部极细指纹暗拉手槽
  b.box(bronze, 5, H - bezel * 2, 32, 0, midY, 138, 1);

  // 3. 双扇高反光物理银镜玻璃门面（z = 152..160，正面严格朝向 +Z）
  const paneW = (W - bezel * 2 - 5) * 0.5;
  for (const sx of [-1, 1]) {
    b.box(mirror, paneW, H - bezel * 2, 8, sx * (paneW * 0.5 + 2.5), midY, 156, 1.5);
  }

  return b.finalize('MirrorCabinet');
}

const specs = [
  ['bathtub', buildBathtubGlb()],
  ['double_vanity', buildDoubleVanityGlbClean()],
  ['bathroom_vanity', buildBathroomVanityGlb()],
  ['mirror_cabinet', buildMirrorCabinetGlb()],
];

for (const [name, model] of specs) {
  const bytes = await new GLTFExporter().parseAsync(model, { binary: true });
  await writeFile(new URL(`../public/models/${name}.glb`, import.meta.url), new Uint8Array(bytes));
  const box = new THREE.Box3().setFromObject(model);
  const size = box.getSize(new THREE.Vector3());
  log(name, `${bytes.byteLength} bytes`, 'size(m)=', size.toArray().map((n) => +n.toFixed(3)), 'minY=', +box.min.y.toFixed(4));
}
