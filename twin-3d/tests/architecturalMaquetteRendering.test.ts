import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { createArchitecturalPolishController } from '../src/core/architecturalPolish';
import {
  loadNormalizedGlbAsset,
  resetGlbAdapterForTest,
  setGlbLoadHandlerForTest,
} from '../src/core/glbAdapter';
import { createWhiteModelMaterials } from '../src/core/materials';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import {
  buildArchitecturalStudioSoftboxScene,
  resolveStudioEnvIntensity,
  STUDIO_SOFTBOX_PANELS,
} from '../src/core/studioSoftboxEnv';
import type { StudioTheme, WallDisplayMode, WhiteMaterialRole } from '../src/core/types';
import { REFERENCE_RESIDENCE_PLAN } from '../src/demos/referenceResidence';
import { VILLA_GARAGE_180_PLAN } from '../src/demos/villaGarageResidence';
import { getZonePreset } from '../src/presets';
import { createBlueprintMorphController } from '../src/smart/blueprintMorph3D';
import { createLaserScanlineController } from '../src/smart/laserScanline3D';

function chromaSpread(color: THREE.Color): number {
  const maxC = Math.max(color.r, color.g, color.b);
  const minC = Math.min(color.r, color.g, color.b);
  return maxC > 1e-4 ? (maxC - minC) / maxC : 0;
}

describe('Issue #433: Architectural Maquette materials, Studio Softbox PMREM, Micro-AO/Contact Shadows, Hairline Rim & Laser Morph', () => {
  afterEach(() => {
    resetGlbAdapterForTest();
  });

  it('unifies all 6 floor materials into a low-chroma warm-limestone/charcoal monochrome family with strict opacity & obsidian/titanium doors', () => {
    const ALL_THEMES: StudioTheme[] = ['night', 'mist', 'sunny', 'sunset'];
    const ALL_FLOORS: WhiteMaterialRole[] = [
      'floor',
      'floorWood',
      'floorWet',
      'floorGarage',
      'floorDeck',
      'floorPorch',
    ];
    const materials = createWhiteModelMaterials('night');
    try {
      for (const theme of ALL_THEMES) {
        materials.setTheme(theme);
        for (const role of ALL_FLOORS) {
          const mat = materials.get(role) as THREE.MeshStandardMaterial;
          // 告别土黄鱼骨木纹与红棕柚木：6 类地坪全收束在低彩度暖石灰/深钛炭灰单色族内
          expect(chromaSpread(mat.color), `${theme} ${role} low chroma`).toBeLessThan(0.28);
          expect(mat.transparent, `${theme} ${role} opaque`).toBe(false);
          expect(mat.opacity, `${theme} ${role} opacity=1`).toBe(1);
          expect(mat.depthWrite, `${theme} ${role} depthWrite=true`).toBe(true);
        }

        // 门体告别棕色木门：doorEntry 曜石深钛灰 + doorInterior 同色族哑光中深暖钛灰（低彩度、不透明且与墙分离）
        const doorEntry = materials.get('doorEntry') as THREE.MeshPhysicalMaterial;
        const doorInterior = materials.get('doorInterior') as THREE.MeshStandardMaterial;
        const wall = materials.get('wall') as THREE.MeshPhysicalMaterial;
        expect(chromaSpread(doorEntry.color), `${theme} doorEntry low chroma`).toBeLessThan(0.28);
        expect(chromaSpread(doorInterior.color), `${theme} doorInterior low chroma`).toBeLessThan(0.24);
        expect(doorEntry.transparent).toBe(false);
        expect(doorInterior.transparent).toBe(false);
        expect(doorEntry.color.getHex()).not.toBe(wall.color.getHex());
        expect(doorInterior.color.getHex()).not.toBe(wall.color.getHex());
      }

      // 墙体材质已注入 0–220mm 墙脚垂直微 AO 着色器
      const wallMat = materials.get('wall') as THREE.MeshPhysicalMaterial;
      expect(wallMat.userData.wallFootAoUniforms).toBeDefined();
      expect(wallMat.userData.wallFootAoUniforms.uWallFootAoHeight.value).toBeCloseTo(0.22, 3);
    } finally {
      materials.dispose();
    }
  });

  it('harmonizes textured foreign GLB materials into the maquette palette while preserving emissive screens untouched', async () => {
    const materials = createWhiteModelMaterials('night');
    try {
      setGlbLoadHandlerForTest(async () => {
        const g = new THREE.Group();
        const tex = new THREE.DataTexture(new Uint8Array([220, 140, 40, 255]), 1, 1);
        tex.needsUpdate = true;
        const woodMesh = new THREE.Mesh(
          new THREE.BoxGeometry(1, 0.5, 1),
          new THREE.MeshStandardMaterial({ color: 0xd9822b, map: tex, roughness: 0.2, metalness: 0.05 })
        );
        const screenTex = new THREE.DataTexture(new Uint8Array([80, 180, 255, 255]), 1, 1);
        screenTex.needsUpdate = true;
        const screenMesh = new THREE.Mesh(
          new THREE.PlaneGeometry(0.8, 0.45),
          new THREE.MeshStandardMaterial({
            color: 0xffffff,
            map: screenTex,
            emissive: 0xffffff,
            emissiveMap: screenTex,
            emissiveIntensity: 1.1,
          })
        );
        g.add(woodMesh, screenMesh);
        return g;
      });

      const loaded = await loadNormalizedGlbAsset(
        { url: './models/mock_harmonize.glb' },
        { width: 1000, depth: 800, height: 500 },
        'bottom',
        'center',
        materials,
        { assetId: 'coffee_table_round_set' }
      );

      let harmonizedCount = 0;
      let screenUntouchedCount = 0;
      loaded.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh) || !(obj.material instanceof THREE.MeshStandardMaterial)) return;
        if (obj.material.emissiveMap) {
          expect(obj.material.userData.glbMaquetteHarmonized).toBeUndefined();
          screenUntouchedCount += 1;
        } else {
          expect(obj.material.userData.glbMaquetteHarmonized).toBe(true);
          expect(obj.material.userData.glbPreservedPbr).toBe(true);
          expect(obj.material.roughness).toBeGreaterThanOrEqual(0.42);
          // 原高饱和橙色 0xd9822b 经调和后彩度显著收敛
          expect(chromaSpread(obj.material.color)).toBeLessThan(0.32);
          harmonizedCount += 1;
        }
      });
      expect(harmonizedCount).toBe(1);
      expect(screenUntouchedCount).toBe(1);
    } finally {
      materials.dispose();
    }
  });

  it('builds Custom Architectural Studio Softbox scene with calibrated night envMapIntensity (0.24-0.32) and clean dispose()', () => {
    const studio = buildArchitecturalStudioSoftboxScene();
    try {
      expect(STUDIO_SOFTBOX_PANELS.length).toBeGreaterThanOrEqual(4);
      expect(studio.scene.getObjectByName('softbox_overhead_main')).toBeInstanceOf(THREE.Mesh);
      expect(studio.scene.getObjectByName('softbox_cool_sky_reflector')).toBeInstanceOf(THREE.Mesh);
      expect(studio.scene.getObjectByName('softbox_champagne_rim_strip')).toBeInstanceOf(THREE.Mesh);
      expect(studio.scene.getObjectByName('softbox_light_absorbing_floor')).toBeInstanceOf(THREE.Mesh);

      const nightEnv = resolveStudioEnvIntensity('night', 0.048);
      expect(nightEnv).toBeGreaterThanOrEqual(0.24);
      expect(nightEnv).toBeLessThanOrEqual(0.32);
      expect(resolveStudioEnvIntensity('sunny', 0.35)).toBeGreaterThan(nightEnv);
    } finally {
      studio.dispose();
      expect(studio.scene.children).toHaveLength(0);
    }
  });

  it('batches static wall-foot AO + furniture contact shadows into 1 Mesh (+1 drawCall), disables wall-top hairline rim lines across all 4 themes & wall modes (#453), syncs vehicle shadows, and disposes cleanly', () => {
    const compiled180 = compileFloorPlan(VILLA_GARAGE_180_PLAN, {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    const materials = createWhiteModelMaterials('night');
    try {
      const built = buildThreeFloorPlan(compiled180, materials);
      const polish = built.architecturalPolish;
      const stats = polish.getStats();

      // 保留 1 个静态接触阴影合批网格，彻底移除墙顶轮廓线（0 drawCall、0 线段、未挂入场景）
      expect(stats.staticContactMeshCount).toBe(1);
      expect(stats.hairlineRimLineCount).toBe(0);
      expect(stats.hairlineRimSegmentCount).toBe(0);
      expect(stats.wallFootAoStripCount).toBeGreaterThan(15);
      expect(stats.furnitureContactShadowCount).toBeGreaterThan(15);
      expect(stats.vehicleContactShadowCount).toBe(2);
      expect(polish.vehicleShadowMesh).toBeInstanceOf(THREE.InstancedMesh);
      expect(polish.root.getObjectByName('wall_section_hairline_rim')).toBeUndefined();

      // 全 4 套主题 + 实墙/剖切/低墙模式下墙顶轮廓线均保持隐藏且 opacity === 0
      const rimMat = polish.hairlineRimLines.material as THREE.LineBasicMaterial;
      const allThemes: StudioTheme[] = ['night', 'mist', 'sunny', 'sunset'];
      const allWallModes: WallDisplayMode[] = ['full', 'cutaway', 'low'];
      for (const theme of allThemes) {
        polish.updateTheme(theme);
        for (const mode of allWallModes) {
          polish.setWallMode(mode);
          expect(polish.hairlineRimLines.visible).toBe(false);
          expect(rimMat.opacity).toBe(0);
        }
      }
      polish.setWallMode('full');
      polish.updateTheme('night');

      // 车辆移动时动态接触阴影矩阵同步更新，且不污染 carHolder 包围盒
      const mBefore = new THREE.Matrix4();
      const mAfter = new THREE.Matrix4();
      polish.vehicleShadowMesh!.getMatrixAt(0, mBefore);
      built.syncVehicleStates(
        [{ itemId: 'car_bay_1', presence: 'away', headlightsOn: false, cabinPrecondition: 'off' }],
        0.016,
        true
      );
      polish.vehicleShadowMesh!.getMatrixAt(0, mAfter);
      const posBefore = new THREE.Vector3().setFromMatrixPosition(mBefore);
      const posAfter = new THREE.Vector3().setFromMatrixPosition(mAfter);
      expect(posBefore.distanceTo(posAfter)).toBeGreaterThan(3.0);

      // 完整 dispose() 释放全部几何体与材质
      const geoSpy = vi.spyOn(polish.contactShadowMesh.geometry, 'dispose');
      const rimGeoSpy = vi.spyOn(polish.hairlineRimLines.geometry, 'dispose');
      const matSpy = vi.spyOn(polish.contactShadowMesh.material as THREE.Material, 'dispose');
      const rimMatSpy = vi.spyOn(rimMat, 'dispose');
      built.disposeDynamicMaterials();
      expect(geoSpy).toHaveBeenCalledTimes(1);
      expect(rimGeoSpy).toHaveBeenCalledTimes(1);
      expect(matSpy).toHaveBeenCalledTimes(1);
      expect(rimMatSpy).toHaveBeenCalledTimes(1);
    } finally {
      materials.dispose();
    }

    // 额外校验独立构建控制器（110㎡ 无车时 0 vehicleShadowMesh，且墙顶轮廓线为 0）
    const compiled110 = compileFloorPlan(REFERENCE_RESIDENCE_PLAN, {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    const mats110 = createWhiteModelMaterials('night');
    try {
      const built110 = buildThreeFloorPlan(compiled110, mats110);
      const ctrl = createArchitecturalPolishController(compiled110, built110.architecture, 'night');
      expect(ctrl.vehicleShadowMesh).toBeNull();
      expect(ctrl.getStats().staticContactMeshCount).toBe(1);
      expect(ctrl.getStats().hairlineRimLineCount).toBe(0);
      expect(ctrl.getStats().hairlineRimSegmentCount).toBe(0);
      expect(ctrl.hairlineRimLines.visible).toBe(false);
      ctrl.dispose();
      built110.disposeDynamicMaterials();
    } finally {
      mats110.dispose();
    }
  });

  it('drives Laser Scanline Blueprint Morph smoothly along heroProgress and leaves zero residue at 100% and skip(3d)', () => {
    const compiled = compileFloorPlan(REFERENCE_RESIDENCE_PLAN, {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    const materials = createWhiteModelMaterials('night');
    const built = buildThreeFloorPlan(compiled, materials);
    const morph = createBlueprintMorphController(compiled, { paperStyle: 'apple' });
    const camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.1, 120);
    const target = new THREE.Vector3();
    const finalCamPos = new THREE.Vector3(12, 10, 14);
    const finalTarget = new THREE.Vector3(5, 0.2, 5);

    try {
      // p = 0: 纯 2D 阶段激光隐藏
      morph.applyHeroProgress(0, 'night', built, camera, target, finalCamPos, finalTarget, 32);
      expect(morph.getLaserScanlineState().visible).toBe(false);
      expect(morph.getLaserScanlineState().intensity).toBe(0);

      // 中段扫升（p = 0.28 与 p = 0.50）：激光光带激活且高度随建筑前沿推进
      morph.applyHeroProgress(0.28, 'night', built, camera, target, finalCamPos, finalTarget, 32);
      const s28 = morph.getLaserScanlineState();
      expect(s28.visible).toBe(true);
      expect(s28.intensity).toBeGreaterThan(0.5);
      expect(s28.scanYM).toBeGreaterThan(0.5);

      morph.applyHeroProgress(0.37, 'night', built, camera, target, finalCamPos, finalTarget, 32);
      const s37 = morph.getLaserScanlineState();
      expect(s37.visible).toBe(true);
      expect(s37.scanYM).toBeGreaterThan(s28.scanYM);

      // p = 0.90 与 100% 建成后：激光与建筑墨线均平滑消隐、墙顶零线条残留（#453）
      for (const settledP of [0.9, 1.0]) {
        morph.applyHeroProgress(settledP, 'night', built, camera, target, finalCamPos, finalTarget, 32);
        morph.root.traverse((obj) => {
          if (obj instanceof THREE.LineSegments) {
            expect(obj.visible).toBe(false);
            expect((obj.material as THREE.LineBasicMaterial).opacity).toBe(0);
          }
        });
      }
      const s100 = morph.getLaserScanlineState();
      expect(s100.visible).toBe(false);
      expect(s100.intensity).toBe(0);

      // skip('3d') 同样零残留
      morph.applyHeroProgress(0.32, 'night', built, camera, target, finalCamPos, finalTarget, 32);
      expect(morph.getLaserScanlineState().visible).toBe(true);
      morph.skip(built, '3d');
      expect(morph.getLaserScanlineState().visible).toBe(false);
      expect(morph.getLaserScanlineState().intensity).toBe(0);
      morph.root.traverse((obj) => {
        if (obj instanceof THREE.LineSegments) {
          expect(obj.visible).toBe(false);
          expect((obj.material as THREE.LineBasicMaterial).opacity).toBe(0);
        }
      });

      // 独立 LaserScanlineController dispose() 验证
      const standalone = createLaserScanlineController(compiled.boundsMm, 2680);
      standalone.update(0.35, 'sunny', 1.2);
      expect(standalone.getState().visible).toBe(true);
      standalone.dispose();
      expect(standalone.root.children).toHaveLength(0);
    } finally {
      morph.dispose();
      built.disposeDynamicMaterials();
      materials.dispose();
    }
  });
});
