import * as THREE from 'three';

/**
 * 构造建筑设计院手工模型风纤细树干 + 零额外 Draw Call 软落地接触阴影盘（合并于同一几何，aIsShadow 区分）：
 * 树干高度比例收敛至 0.54 承托低垂舒展的东方伞冠，底盘 y=0.015 烘焙柔和落地投影消除树影漂浮感！
 */
export function createModelTreeTrunkGeometry(): THREE.BufferGeometry {
  const stem = new THREE.CylinderGeometry(0.02, 0.04, 0.56, 7);
  stem.translate(0, 0.28, 0);
  const branchA = new THREE.CylinderGeometry(0.011, 0.02, 0.24, 6);
  branchA.rotateZ(0.56);
  branchA.translate(-0.07, 0.46, 0.02);
  const branchB = new THREE.CylinderGeometry(0.011, 0.018, 0.22, 6);
  branchB.rotateZ(-0.52);
  branchB.rotateY(1.3);
  branchB.translate(0.06, 0.44, -0.04);

  // 紧贴地面 y=0.015 的柔和圆盘接触影（半径 0.46 匹配舒展伞冠，零额外 Draw Call！）
  const shadowDisc = new THREE.CircleGeometry(0.46, 14);
  shadowDisc.rotateX(-Math.PI / 2);
  shadowDisc.translate(0, 0.015, 0);

  const subParts: Array<{ geo: THREE.BufferGeometry; isShadow: number }> = [
    { geo: stem, isShadow: 0 },
    { geo: branchA, isShadow: 0 },
    { geo: branchB, isShadow: 0 },
    { geo: shadowDisc, isShadow: 1 },
  ];

  let totalVerts = 0;
  const unpacked: Array<{ pos: Float32Array; norm: Float32Array; isShadow: number; count: number }> = [];
  for (const part of subParts) {
    const ni = part.geo.index ? part.geo.toNonIndexed() : part.geo;
    ni.computeVertexNormals();
    const pos = ni.getAttribute('position') as THREE.BufferAttribute;
    const norm = ni.getAttribute('normal') as THREE.BufferAttribute;
    unpacked.push({
      pos: new Float32Array(pos.array as Float32Array),
      norm: new Float32Array(norm.array as Float32Array),
      isShadow: part.isShadow,
      count: pos.count,
    });
    totalVerts += pos.count;
    if (ni !== part.geo) ni.dispose();
    part.geo.dispose();
  }
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const shadowFlags = new Float32Array(totalVerts);
  let off = 0;
  for (const u of unpacked) {
    positions.set(u.pos, off * 3);
    normals.set(u.norm, off * 3);
    shadowFlags.fill(u.isShadow, off, off + u.count);
    off += u.count;
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  merged.setAttribute('aIsShadow', new THREE.BufferAttribute(shadowFlags, 1));
  return merged;
}

/**
 * 构造建筑事务所模型风 7 瓣宽舒伞冠雕塑树冠（低垂扁舒的现代庭院造型树/日本枫轮廓，彻底告别圆滚滚棉花棒糖感！）。
 */
export function createModelTreeCanopyGeometry(): THREE.BufferGeometry {
  const lobes: Array<[number, number, number, number, number]> = [
    [0.0, 0.68, 0.0, 0.34, 0.62],
    [-0.24, 0.6, 0.14, 0.26, 0.6],
    [0.26, 0.62, -0.1, 0.27, 0.58],
    [0.06, 0.58, -0.24, 0.24, 0.62],
    [-0.14, 0.62, -0.18, 0.22, 0.64],
    [0.16, 0.64, 0.2, 0.21, 0.6],
    [-0.04, 0.8, -0.02, 0.23, 0.62],
  ];

  const unpacked: Array<{ pos: Float32Array; norm: Float32Array; count: number }> = [];
  let totalVerts = 0;
  for (const [lx, ly, lz, lr, sy] of lobes) {
    const sphere = new THREE.IcosahedronGeometry(lr, 1);
    sphere.scale(1.16, sy, 1.12);
    sphere.translate(lx, ly, lz);
    const ni = sphere.index ? sphere.toNonIndexed() : sphere;
    const posAttr = ni.getAttribute('position') as THREE.BufferAttribute;
    const pos = new Float32Array(posAttr.array as Float32Array);
    const norm = new Float32Array(pos.length);
    const v = new THREE.Vector3();
    for (let i = 0; i < posAttr.count; i++) {
      v.set(pos[i * 3], (pos[i * 3 + 1] - 0.64) * 1.45, pos[i * 3 + 2]).normalize();
      norm[i * 3] = v.x;
      norm[i * 3 + 1] = v.y;
      norm[i * 3 + 2] = v.z;
    }
    unpacked.push({ pos, norm, count: posAttr.count });
    totalVerts += posAttr.count;
    if (ni !== sphere) ni.dispose();
    sphere.dispose();
  }

  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  let off = 0;
  for (const u of unpacked) {
    positions.set(u.pos, off * 3);
    normals.set(u.norm, off * 3);
    off += u.count;
  }
  const merged = new THREE.BufferGeometry();
  merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  return merged;
}

/** 构造精致建筑庭院柱状地灯几何体（底面 y=0，总高 0.52m，顶部为 3000K 柔和发光灯头） */
export function createCourtyardBollardGeometry(): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(0.052, 0.058, 0.52, 10, 2);
  geo.translate(0, 0.26, 0);
  return geo;
}
