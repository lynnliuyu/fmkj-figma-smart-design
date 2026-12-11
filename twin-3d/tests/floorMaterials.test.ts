import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { createWhiteModelMaterials } from '../src/core/materials';
import { compileFloorPlan } from '../src/core/sceneCompiler';
import type { RoomSpec, StudioTheme } from '../src/core/types';
import {
  buildArchitecture,
  resolveRoomFloorRole,
  type FloorMaterialRole,
} from '../src/core/wallBuilder';
import { REFERENCE_RESIDENCE_PLAN } from '../src/demos/referenceResidence';
import { getZonePreset } from '../src/presets';

function srgbLuminance(color: THREE.Color): number {
  return color.r * 0.2126 + color.g * 0.7152 + color.b * 0.0722;
}

function createMockCanvasContext(): CanvasRenderingContext2D {
  const noopGrad = { addColorStop: vi.fn() };
  return {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    rect: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    stroke: vi.fn(),
    clip: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    createLinearGradient: vi.fn(() => noopGrad),
    createRadialGradient: vi.fn(() => noopGrad),
  } as unknown as CanvasRenderingContext2D;
}

describe('Issue #409: 100% solid opaque three-zone realistic PBR floor materials', () => {
  const FLOOR_ROLES: FloorMaterialRole[] = ['floor', 'floorWood', 'floorWet'];
  const ALL_THEMES: StudioTheme[] = ['night', 'sunny', 'mist', 'sunset'];

  it('strictly preserves transparent=false, opacity=1, depthWrite=true across all 4 themes and translucent blends', () => {
    const materials = createWhiteModelMaterials('night');
    const blends = [0, 0.25, 0.5, 0.75, 1];
    try {
      for (const theme of ALL_THEMES) {
        materials.setTheme(theme);

        // Verify continuous translucent blend 0..1 never makes any floor translucent
        for (const blend of blends) {
          materials.setTranslucentBlend?.(blend);
          for (const role of FLOOR_ROLES) {
            const mat = materials.get(role) as THREE.MeshStandardMaterial;
            expect(mat.transparent, `${theme} blend=${blend} ${role} transparent`).toBe(false);
            expect(mat.opacity, `${theme} blend=${blend} ${role} opacity`).toBe(1);
            expect(mat.depthWrite, `${theme} blend=${blend} ${role} depthWrite`).toBe(true);
          }
        }

        // Verify discrete toggle API also preserves floor solidity while walls become glass
        materials.setTranslucentMode(true);
        const wallMat = materials.get('wall') as THREE.MeshPhysicalMaterial;
        expect(wallMat.transparent, `${theme} glass wall stays translucent`).toBe(true);
        for (const role of FLOOR_ROLES) {
          const mat = materials.get(role) as THREE.MeshStandardMaterial;
          expect(mat.transparent, `${theme} translucentMode=true ${role}`).toBe(false);
          expect(mat.opacity, `${theme} translucentMode=true ${role}`).toBe(1);
          expect(mat.depthWrite, `${theme} translucentMode=true ${role}`).toBe(true);
        }

        materials.setTranslucentMode(false);
        for (const role of FLOOR_ROLES) {
          const mat = materials.get(role) as THREE.MeshStandardMaterial;
          expect(mat.transparent, `${theme} translucentMode=false ${role}`).toBe(false);
          expect(mat.opacity, `${theme} translucentMode=false ${role}`).toBe(1);
          expect(mat.depthWrite, `${theme} translucentMode=false ${role}`).toBe(true);
        }
      }
    } finally {
      materials.dispose();
    }
  });

  it('assigns referenceResidence rooms to floor / floorWood / floorWet on actual built 3D geometry', () => {
    const compiled = compileFloorPlan(REFERENCE_RESIDENCE_PLAN, {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    const materials = createWhiteModelMaterials('night');
    try {
      const arch = buildArchitecture(
        compiled.spec,
        compiled.standards,
        compiled.boundsMm,
        materials
      );
      arch.group.updateMatrixWorld(true);

      const expectedByRoomId: Record<string, FloorMaterialRole> = {
        living_room: 'floor',
        dining_room: 'floor',
        entrance_art: 'floor',
        master_bedroom: 'floorWood',
        bedroom_2: 'floorWood',
        multifunction_room: 'floorWood',
        kitchen: 'floorWet',
        public_bath: 'floorWet',
        master_bath: 'floorWet',
        homemaking_cloak: 'floorWet',
      };

      const floorGroup = arch.group.getObjectByName('room_floors');
      expect(floorGroup).toBeDefined();
      const recordedRoles = floorGroup!.userData.roomFloorRoles as Record<
        string,
        FloorMaterialRole
      >;
      expect(Object.keys(recordedRoles).sort()).toEqual(Object.keys(expectedByRoomId).sort());

      // Guaranteed interior probe points (mm) for all 10 rooms including L-shaped rooms
      const probePointsMm: Record<string, [number, number]> = {
        living_room: [8600, 5400],
        dining_room: [4800, 5400],
        entrance_art: [5200, 8100],
        master_bedroom: [8700, 1800],
        bedroom_2: [1600, 1800],
        multifunction_room: [8800, 8900],
        kitchen: [1600, 5200],
        public_bath: [4000, 1300],
        master_bath: [5750, 1100],
        homemaking_cloak: [800, 7900],
      };

      const raycaster = new THREE.Raycaster();
      const downDir = new THREE.Vector3(0, -1, 0);

      for (const room of REFERENCE_RESIDENCE_PLAN.rooms) {
        const expectedRole = expectedByRoomId[room.id];
        expect(resolveRoomFloorRole(room), `resolveRoomFloorRole(${room.id})`).toBe(expectedRole);
        expect(recordedRoles[room.id], `roomFloorRoles[${room.id}]`).toBe(expectedRole);

        // Raycast vertically onto the merged 3D floor geometry to verify rendered material binding
        const [pxMm, pyMm] = probePointsMm[room.id];
        raycaster.set(new THREE.Vector3(pxMm / 1000, 1.5, pyMm / 1000), downDir);
        const hits = raycaster.intersectObject(floorGroup!, true);
        expect(hits.length, `raycast hit for ${room.id}`).toBeGreaterThan(0);
        const hitMesh = hits[0].object as THREE.Mesh;
        expect(hitMesh.material, `actual 3D floor material at ${room.id}`).toBe(
          materials.get(expectedRole)
        );
      }

      // Edge-case verification: dry cloakroom -> floorWood, wet cloakroom -> floorWet
      const dryCloak: RoomSpec = {
        id: 'walkin_cloak',
        name: '衣帽间',
        type: 'hallway',
        polygon: [
          [0, 0],
          [2000, 0],
          [2000, 2000],
          [0, 2000],
        ],
      };
      expect(resolveRoomFloorRole(dryCloak)).toBe('floorWood');
      expect(resolveRoomFloorRole({ ...dryCloak, isWetArea: true })).toBe('floorWet');
    } finally {
      materials.dispose();
    }
  });

  it('lifts night floor luminance far above legacy dead-black baseline and disposes cleanly', () => {
    const materials = createWhiteModelMaterials('night');
    const legacyNightDryLum = srgbLuminance(new THREE.Color(0x2d2c2b));
    const legacyNightWetLum = srgbLuminance(new THREE.Color(0x262a30));

    const floorMat = materials.get('floor') as THREE.MeshStandardMaterial;
    const floorWoodMat = materials.get('floorWood') as THREE.MeshStandardMaterial;
    const floorWetMat = materials.get('floorWet') as THREE.MeshStandardMaterial;

    const nightDryLum = srgbLuminance(floorMat.color);
    const nightWoodLum = srgbLuminance(floorWoodMat.color);
    const nightWetLum = srgbLuminance(floorWetMat.color);

    // Significantly brighter than legacy crushed-black floor (linear luminance >= 3x baseline)
    expect(nightDryLum).toBeGreaterThan(legacyNightDryLum * 3);
    expect(nightWoodLum).toBeGreaterThan(legacyNightDryLum * 3);
    expect(nightWetLum).toBeGreaterThan(legacyNightWetLum * 3);

    // Issue #433: Architectural Maquette warm-limestone monochrome family (no orange oak clash, wet stays subtly cooler)
    expect(floorWoodMat.color.r).toBeGreaterThanOrEqual(floorWoodMat.color.b);
    expect(floorWoodMat.color.r).toBeLessThan(floorWoodMat.color.b * 1.25);
    expect(floorWetMat.color.b).toBeGreaterThan(floorWetMat.color.r);

    // Distinct PBR roughness targets for velvet stone / satin oak / matte anti-slip wet tile
    expect(floorMat.roughness).toBeCloseTo(0.48, 3);
    expect(floorWoodMat.roughness).toBeCloseTo(0.56, 3);
    expect(floorWetMat.roughness).toBeCloseTo(0.66, 3);

    expect(() => materials.dispose()).not.toThrow();
  });

  it('generates and disposes all 9 procedural floor PBR textures (SRGB albedo + linear roughness/bump, anisotropy=8) when document exists', () => {
    const mockCtx = createMockCanvasContext();
    const origDocument = globalThis.document;
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      writable: true,
      value: {
        createElement: vi.fn(() => ({
          width: 0,
          height: 0,
          getContext: () => mockCtx,
        })),
      },
    });

    try {
      const materials = createWhiteModelMaterials('night');
      const disposeSpies: Array<ReturnType<typeof vi.spyOn>> = [];

      for (const role of FLOOR_ROLES) {
        const mat = materials.get(role) as THREE.MeshStandardMaterial;
        expect(mat.map, `${role}.map`).toBeInstanceOf(THREE.CanvasTexture);
        expect(mat.roughnessMap, `${role}.roughnessMap`).toBeInstanceOf(THREE.CanvasTexture);
        expect(mat.bumpMap, `${role}.bumpMap`).toBeInstanceOf(THREE.CanvasTexture);

        expect(mat.map!.colorSpace).toBe(THREE.SRGBColorSpace);
        expect(mat.roughnessMap!.colorSpace).toBe(THREE.NoColorSpace);
        expect(mat.bumpMap!.colorSpace).toBe(THREE.NoColorSpace);

        for (const tex of [mat.map!, mat.roughnessMap!, mat.bumpMap!]) {
          expect(tex.wrapS).toBe(THREE.RepeatWrapping);
          expect(tex.wrapT).toBe(THREE.RepeatWrapping);
          expect(tex.anisotropy).toBe(8);
          disposeSpies.push(vi.spyOn(tex, 'dispose'));
        }
      }

      expect(disposeSpies).toHaveLength(9);
      materials.dispose();
      for (const spy of disposeSpies) {
        expect(spy).toHaveBeenCalledTimes(1);
      }
    } finally {
      Object.defineProperty(globalThis, 'document', {
        configurable: true,
        writable: true,
        value: origDocument,
      });
    }
  });
});
