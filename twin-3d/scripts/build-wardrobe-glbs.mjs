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

const lacquer = finish('Cashmere', 0xe3dbce, 0.63, 0, { emissive: 0x6d6861 });
const wood = finish('SmokedOak', 0x98826d, 0.56, 0, { emissive: 0x3b3025 });
const bronze = finish('ShadowBronze', 0x423a33, 0.52, 0.38);
const gold = finish('Champagne', 0xe4c593, 0.28, 0.78, { emissive: 0x50402c });
const glass = finish('SmokeGlass', 0x423f3e, 0.10, 0.32, { transparent: true, opacity: 0.36 });
const strip = finish('ShelfLight', 0xffe7c4, 0.42, 0, { emissive: 0xffdaab });

function wardrobe(corner) {
  const width = corner ? 1400 : 2000;
  const depth = corner ? 1400 : 600;
  const front = corner ? 552 : depth;
  const span = corner ? width - front : width;
  const parts = new Map();
  const transform = new THREE.Matrix4();

  function add(material, geometry, centerX, centerY, centerZ) {
    geometry.deleteAttribute('uv');
    geometry.translate(centerX, centerY, centerZ).applyMatrix4(transform);
    if (!parts.has(material)) parts.set(material, []);
    parts.get(material).push(geometry.index ? geometry : mergeVertices(geometry));
  }

  function panel(material, left, right, bottom, top, back, face, bevel = 0) {
    const size = [right - left, top - bottom, face - back];
    const geometry = bevel ? new RoundedBoxGeometry(...size, 1, bevel) : new THREE.BoxGeometry(...size);
    add(material, geometry, (left + right) / 2, (bottom + top) / 2, (back + face) / 2);
  }

  function veneer(length, height, centerX, centerY, centerZ, rotation) {
    const surface = new THREE.PlaneGeometry(length, height, 52);
    const normals = surface.attributes.normal;
    for (let index = 0; index < normals.count; index++) {
      const column = index % 53;
      const slope = 0.085 * Math.sin(column * 2.4) + 0.035 * Math.cos(column * 0.61);
      normals.setXYZ(index, slope, 0, Math.sqrt(1 - slope ** 2));
    }
    add(wood, surface.rotateY(rotation), centerX, centerY, centerZ);
  }

  function doors(start, end, count) {
    const pitch = (end - start) / count;
    panel(wood, start, end, 80, 2374, 0, front - 34);
    panel(bronze, start, end, 82, 2374, front - 34, front - 26);
    for (let index = 0; index < count; index++) {
      const left = start + index * pitch + 2;
      const right = left + pitch - 4;
      const pullRight = count > 1 && index % 2 === 0;
      const grip = pullRight ? right - 25 : left + 25;
      const slab = new THREE.Shape();
      slab.moveTo(left + 1.5, 87.5);
      slab.lineTo(left + 1.5, 2366.5);
      slab.lineTo(right - 1.5, 2366.5);
      slab.lineTo(right - 1.5, 87.5);
      slab.closePath();
      const slot = new THREE.Path();
      slot.moveTo(grip - 11.5, 508.5);
      slot.lineTo(grip + 11.5, 508.5);
      slot.lineTo(grip + 11.5, 1631.5);
      slot.lineTo(grip - 11.5, 1631.5);
      slot.closePath();
      slab.holes.push(slot);
      add(lacquer, new THREE.ExtrudeGeometry(slab, {
        depth: 23, bevelThickness: 1.5, bevelSize: 1.5, bevelSegments: 1,
      }), 0, 0, front - 24.5);
      const lip = grip + (pullRight ? 5 : -5);
      panel(gold, lip - 5, lip + 5, 510, 1630, front - 26, front, 1.6);
      if (index > 0) panel(bronze, left - 4, left, 86, 2368, front - 26, front - 2);
    }
  }

  function display(left, right) {
    const center = (left + right) / 2;
    const half = (right - left) / 2;
    panel(wood, left, right, 80, 2374, 0, 21);
    veneer(right - left, 2294, center, 1227, 22, 0);
    for (const jamb of [left, right - 16]) {
      panel(wood, jamb, jamb + 16, 80, 2374, 22, front - 24);
      panel(bronze, jamb, jamb + 16, 82, 2374, front - 24, front);
    }
    for (const base of [82, 2358]) {
      panel(bronze, left + 16, right - 16, base, base + 16, front - 24, front);
    }
    add(glass, new THREE.PlaneGeometry(right - left - 32, 2260), center, 1228, front - 7);
    for (const level of [80, 390, 720, 1060, 2010, 2350]) {
      panel(wood, left + 16, right - 16, level, level + 22, 22, front - 38);
      if (level > 80) panel(strip, left + 22, right - 22, level - 6, level, front - 58, front - 38);
    }
    const rail = new THREE.CylinderGeometry(10, 10, half * 2 - 32, 12).rotateZ(Math.PI / 2);
    add(gold, rail, center, 1940, front - 220);
    for (const offset of [-46, 38]) {
      const hanger = new THREE.CatmullRomCurve3([
        [16, 1940], [0, 1956], [-16, 1940], [0, 1909], [0, 1880],
        [-121, 1826], [-132, 1806], [132, 1806], [121, 1826], [0, 1880],
      ].map(([horizontal, height]) => new THREE.Vector3(horizontal, height, 0)));
      add(gold, new THREE.TubeGeometry(hanger, 24, 4, 5), center + offset, 0, front - 220);
    }
    for (const [level, layers] of [[412, 3], [742, 2], [2032, 3]]) {
      for (let layer = 0; layer < layers; layer++) {
        const middle = center + (layer % 2 ? 7 : -4);
        const base = level + 55 * layer;
        const radius = half * (layer % 2 ? 0.65 : 0.70);
        panel(layer === 1 ? wood : lacquer, middle - radius, middle + radius,
          base, base + 55, front - 390, front - 80 - layer * 6, 24);
      }
    }
    for (const [level, material] of [[102, bronze], [1082, wood]]) {
      const face = front - 96;
      const radius = half * 0.69;
      panel(material, center - radius, center + radius, level, level + 186, face - 152, face, 16);
      panel(material, center - radius + 6, center + radius - 6, level + 104, level + 183, face, face + 9, 4);
      panel(gold, center - 19, center + 19, level + 90, level + 116, face + 9, face + 14);
      add(material, new THREE.TorusGeometry(60, 7, 6, 14, Math.PI), center, level + 185, face - 70);
    }
  }

  panel(bronze, 20, width - 20, 0, 80, 12, front - 52);
  panel(wood, 1, 18, 80, 2400, 0, front);
  panel(wood, width - 18, width - 1, 80, 2400, 0, front);
  veneer(front, 2320, 0, 1240, front / 2, -Math.PI / 2);
  veneer(front, 2320, width, 1240, front / 2, Math.PI / 2);
  panel(wood, 18, width - 18, 2374, 2400, 0, front - 4);
  if (corner) {
    display(18, 410);
    doors(410, span, 1);
    panel(wood, span, width - 18, 80, 2374, 0, front);
    transform.makeRotationY(-Math.PI / 2).setPosition(width, 0, front);
    panel(bronze, -52, span - 20, 0, 80, 20, front - 52);
    panel(wood, span - 18, span - 1, 80, 2400, 0, front);
    veneer(front, 2320, span, 1240, front / 2, Math.PI / 2);
    panel(wood, 0, span - 18, 2374, 2400, 0, front - 4);
    doors(0, span - 18, 2);
  } else {
    doors(18, 1540, 4);
    display(1542, width - 18);
  }

  const group = new THREE.Group();
  for (const [material, geometries] of parts) {
    const geometry = mergeGeometries(geometries);
    geometry.translate(-width / 2, 0, -depth / 2).scale(0.001, 0.001, 0.001);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `Wardrobe_${material.name}`;
    group.add(mesh);
  }
  return group;
}

for (const name of ['wardrobe', 'wardrobe_l_corner']) {
  const model = wardrobe(name === 'wardrobe_l_corner');
  const bytes = await new GLTFExporter().parseAsync(model, { binary: true });
  await writeFile(new URL(`../public/models/${name}.glb`, import.meta.url), new Uint8Array(bytes));
  log(name, bytes.byteLength);
}
