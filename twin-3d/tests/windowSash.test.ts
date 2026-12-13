import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { createWhiteModelMaterials } from '../src/core/materials';
import { compileFloorPlan } from '../src/core/sceneCompiler';
import type { FloorPlanSpec } from '../src/core/types';
import { buildArchitecture } from '../src/core/wallBuilder';
import { getZonePreset } from '../src/presets';

const walls: FloorPlanSpec['walls'] = [
  { id: 'north', start: [0, 0], end: [5000, 0], type: 'exterior' },
  { id: 'east', start: [5000, 0], end: [5000, 5000], type: 'exterior' },
  { id: 'south', start: [0, 5000], end: [5000, 5000], type: 'exterior' },
  { id: 'west', start: [0, 0], end: [0, 5000], type: 'exterior' },
];

const normals = [
  new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0),
  new THREE.Vector3(0, 0, 1), new THREE.Vector3(-1, 0, 0),
];

describe('Issue #543 outward casement windows', () => {
  it.each([
    ['standard_window', 900, 1],
    ['bay_window', 1900, 2],
    ['floor_window', 3100, 3],
  ] as const)('opens only one framed %s bay on either wall winding', (type, width, panes) => {
    const plan: FloorPlanSpec = {
      meta: { id: 'windows', name: 'Windows', unit: 'mm' },
      walls,
      rooms: [{ id: 'room', name: 'Room', type: 'living', polygon: [[120, 120], [4880, 120], [4880, 4880], [120, 4880]] }],
      items: [],
      openings: walls.map(({ id }) => ({ id, wallId: id, type, width, offsetAlongWall: 2500 })),
    };
    const compiled = compileFloorPlan(plan, { getAsset: getAssetDefinition, getPreset: getZonePreset });
    const materials = createWhiteModelMaterials();
    try {
      const { group } = buildArchitecture(compiled.spec, compiled.standards, compiled.boundsMm, materials, { skipCutGroup: true });
      group.updateMatrixWorld(true);
      for (const [index, { id }] of walls.entries()) {
        const root = group.getObjectByName(`opening_${id}`)!;
        const pivot = root.getObjectByName(`opening_pivot_${id}`)!;
        expect(pivot.userData).toMatchObject({
          openingPivot: true, openingKind: 'window', openingId: id, closedRad: 0, entityId: `contact_${id}`,
        });
        expect(Math.abs(THREE.MathUtils.radToDeg(pivot.userData.openRad))).toBeCloseTo(40);
        expect(pivot.children).toHaveLength(2);
        const fixed = root.getObjectByName(`fixed_glazing_${id}`);
        expect(Boolean(fixed)).toBe(panes > 1);
        const staticBox = fixed && new THREE.Box3().setFromObject(fixed);
        const center = () => new THREE.Box3().setFromObject(pivot).getCenter(new THREE.Vector3());
        const closed = center();
        const outward = normals[index];
        const clearWidth = (width - 32 - 16 * (panes - 1)) / panes;
        const jamb = -width / 2000 + 0.016;
        const mullion = jamb + Math.min(panes === 1 ? width : 820, clearWidth) / 1000;
        const local = new THREE.Vector3();
        const inverse = root.matrixWorld.clone().invert();
        for (let step = 0; step <= 20; step++) {
          pivot.rotation.y = pivot.userData.openRad * step / 20;
          group.updateMatrixWorld(true);
          const sweep = new THREE.Box3();
          for (const part of pivot.children) {
            const vertices = (part as THREE.Mesh).geometry.getAttribute('position');
            const matrix = inverse.clone().multiply(part.matrixWorld);
            for (let vertex = 0; vertex < vertices.count; vertex++) {
              sweep.expandByPoint(local.fromBufferAttribute(vertices, vertex).applyMatrix4(matrix));
            }
          }
          expect(sweep.min.x).toBeGreaterThan(jamb);
          expect(sweep.max.x).toBeLessThan(mullion);
          if (step > 0) expect(center().sub(closed).dot(outward)).toBeGreaterThan(0);
        }
        expect(center().sub(closed).dot(outward)).toBeGreaterThan(0.15);
        const pick = (target: THREE.Vector3) => {
          const ray = new THREE.Raycaster(target.clone().add(outward), outward.clone().negate());
          const hit = ray.intersectObject(pivot, true)[0];
          expect(hit.object.userData.entityId).toBe(`contact_${id}`);
        };
        pick(center());
        if (fixed && staticBox) {
          expect(new THREE.Box3().setFromObject(fixed).equals(staticBox)).toBe(true);
          const glass = fixed.children[0] as THREE.Mesh;
          expect(glass.material).toBe(materials.get('glass'));
          glass.layers.set(2);
          for (let pane = 1; pane < panes; pane++) {
            const point = root.worldToLocal(staticBox.getCenter(new THREE.Vector3()));
            const pitch = (width / 2000 - 0.016 - mullion) / (panes - 1);
            point.x = mullion + (pane - 0.5) * pitch;
            pick(root.localToWorld(point));
          }
        }
      }
    } finally {
      materials.dispose();
    }
  });
});
