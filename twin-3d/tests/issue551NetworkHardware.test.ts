import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { disposeObjectGeometries } from '../src/core/geometryUtils';
import { createWhiteModelMaterials } from '../src/core/materials';

// #551 rebuilt network hardware: ceiling AP, 86 panel AP, AC router and gateway.
const ids = ['wifi_ceiling_ap', 'wifi_ap_panel', 'wifi_ac_router', 'smart_gateway'] as const;
const cleanups: Array<() => void> = [];

function build(id: string, studio: boolean) {
  const asset = getAssetDefinition(id)!;
  const materials = createWhiteModelMaterials('sunny');
  const group = asset.build({
    size: asset.defaultSize, materials, showEdges: false,
    ...(studio ? { params: { assetLabDetail: true } } : {}),
  });
  cleanups.push(() => {
    disposeObjectGeometries(group);
    for (const m of group.userData.ownedMaterials ?? []) m.dispose();
    for (const t of group.userData.ownedTextures ?? []) t.dispose();
    materials.dispose();
  });
  return { asset, group, materials, size: asset.defaultSize };
}

const boundsMm = (object: THREE.Object3D) => {
  const box = new THREE.Box3().setFromObject(object);
  return { min: box.min.multiplyScalar(1000), max: box.max.multiplyScalar(1000) };
};

function meshes(group: THREE.Object3D) {
  const list: THREE.Mesh[] = [];
  group.traverse((o) => { if (o instanceof THREE.Mesh) list.push(o); });
  return list;
}

const lit = (group: THREE.Object3D, hex: number) => meshes(group).filter((m) =>
  (m.material as THREE.MeshStandardMaterial).emissive?.getHex() === hex);
const PILOT = 0xffd893, OPAL = 0xfff4db;

afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
});

describe('#551 network hardware models', () => {
  it.each(ids.flatMap((id) => [[id, false], [id, true]] as const))(
    '%s (studio=%s) keeps its catalogue envelope and mounting face', (id, studio) => {
      const { asset, group, size } = build(id, studio);
      const { min, max } = boundsMm(group);
      const tol = 0.6;
      expect(min.x).toBeGreaterThan(-size.width / 2 - tol);
      expect(max.x).toBeLessThan(size.width / 2 + tol);
      if (asset.mountType === 'ceiling') {
        expect(max.y).toBeLessThan(tol);
        expect(max.y).toBeGreaterThan(-tol); // flush with the ceiling
        expect(min.y).toBeCloseTo(-size.height, 0);
        expect(Math.max(-min.z, max.z)).toBeLessThan(size.depth / 2 + tol);
      } else {
        expect(min.y).toBeGreaterThan(-size.height / 2 - tol);
        expect(max.y).toBeLessThan(size.height / 2 + tol);
        expect(min.z).toBeGreaterThan(-tol);
        expect(min.z).toBeLessThan(tol); // back flush with the wall
        expect(max.z).toBeLessThan(size.depth + tol);
        expect(max.z).toBeGreaterThan(size.depth - tol);
      }
      if (id === 'wifi_ac_router') expect(min.y).toBeCloseTo(-size.height / 2, 0); // rests on the counter
    });

  it.each(ids)('%s batches into the shared hardware atlas in room views', (id) => {
    const { group, materials } = build(id, false);
    const parts = meshes(group);
    const names = parts.map((m) => (m.material as THREE.Material).name);
    // The router's dark chassis reuses the house-wide gunmetal appliance finish.
    expect(names.filter((n) => n === 'architectural_hardware')).toHaveLength(1);
    expect(parts).toHaveLength(id === 'wifi_ac_router' ? 2 : 1);
    if (id === 'wifi_ac_router') {
      const dark = parts.find((m) => (m.material as THREE.Material).name !== 'architectural_hardware')!;
      expect(dark.material).toBe(materials.get('applianceGunmetal'));
    }
    let triangles = 0;
    for (const { geometry: geo, material } of parts) {
      if ((material as THREE.Material).name === 'architectural_hardware') {
        expect(geo.getAttribute('uv').count).toBe(geo.getAttribute('position').count);
      }
      triangles += (geo.index?.count ?? geo.getAttribute('position').count) / 3;
    }
    expect(triangles).toBeLessThan(9000);
  });

  it('turns the ceiling AP shell smoothly and lines the light groove up with the LED overlay', () => {
    for (const [studio, minSegments] of [[false, 48], [true, 96]] as const) {
      const { group, size } = build('wifi_ceiling_ap', studio);
      const r = Math.min(size.width, size.depth) / 2;
      const angles = new Set<number>();
      for (const mesh of meshes(group)) {
        const pos = mesh.geometry.getAttribute('position');
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i) * 1000, z = pos.getZ(i) * 1000;
          if (Math.abs(Math.hypot(x, z) - r) < 0.4) angles.add(Math.round(Math.atan2(z, x) * 1e4));
        }
      }
      expect(angles.size).toBeGreaterThanOrEqual(minSegments);
    }
    const { group, size } = build('wifi_ceiling_ap', true);
    const [ring] = lit(group, OPAL);
    const { min, max } = boundsMm(ring);
    const side = Math.min(size.width, size.depth);
    // poweredEffectsWifiCoverage draws its LED ring at 0.145–0.155 of the AP width.
    expect(-min.x).toBeGreaterThan(side * 0.155);
    expect(max.x).toBeGreaterThan(side * 0.155);
    const pos = ring.geometry.getAttribute('position');
    let inner = Infinity;
    for (let i = 0; i < pos.count; i++) inner = Math.min(inner, Math.hypot(pos.getX(i), pos.getZ(i)) * 1000);
    expect(inner).toBeLessThan(side * 0.145);
    expect(max.y).toBeLessThan(-size.height * 0.9); // recessed in the underside, not on the rim
  });

  it('keeps router and panel indicator slits where the Wi-Fi LED overlays draw', () => {
    const router = build('wifi_ac_router', true);
    const [slit] = lit(router.group, PILOT);
    const r = boundsMm(slit);
    expect((r.min.y + r.max.y) / 2).toBeCloseTo(-router.size.height / 3, 0);
    expect(r.max.z).toBeGreaterThan(router.size.depth);

    const panel = build('wifi_ap_panel', true);
    const pos = lit(panel.group, PILOT)[0].geometry.getAttribute('position');
    let top = -Infinity;
    for (let i = 0; i < pos.count; i++) top = Math.max(top, pos.getY(i) * 1000);
    expect(top).toBeGreaterThan(panel.size.height * 0.28);
    expect(top).toBeLessThan(panel.size.height * 0.28 + 1);
  });

  it('gives the router four bladed antennas rising from the rear hinges', () => {
    const { group, size } = build('wifi_ac_router', false);
    const columns = new Set<number>();
    let zMin = Infinity, zMax = -Infinity;
    for (const mesh of meshes(group)) for (let i = 0, pos = mesh.geometry.getAttribute('position'); i < pos.count; i++) {
      if (pos.getY(i) * 1000 < size.height * 0.2) continue;
      columns.add(Math.floor((pos.getX(i) * 1000) / (size.width * 0.26)));
      zMin = Math.min(zMin, pos.getZ(i) * 1000);
      zMax = Math.max(zMax, pos.getZ(i) * 1000);
    }
    expect([...columns].sort((a, b) => a - b)).toEqual([-2, -1, 0, 1]);
    // Flat blades: thin front to back and behind the body's midline.
    expect(zMin).toBeGreaterThanOrEqual(0);
    expect(zMax).toBeLessThan(size.depth * 0.4);
  });
});
