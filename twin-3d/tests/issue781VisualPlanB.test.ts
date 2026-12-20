import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { createWhiteModelMaterials } from '../src/core/materials';
import { getWallGeometry } from '../src/core/placementSolver';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import type { FloorPlanSpec } from '../src/core/types';
import { computeVisualProfile } from '../src/core/wallBuilder';
import { REFERENCE_RESIDENCE_PLAN } from '../src/demos/referenceResidence';
import { VILLA_GARAGE_180_PLAN } from '../src/demos/villaGarageResidence';
import { getZonePreset } from '../src/presets';
import { createFirstPersonCeilingController } from '../src/smart/firstPersonCeiling3D';
import { applySmartScene, deriveSmartHomeState } from '../src/smart/smartHomeEngine';
import {
  buildMepLayoutCandidates,
  computeAnnotationSafeBounds,
  estimateTagBoxPx,
  shouldClusterMepAnnotations,
  solveAnnotationCollisions,
  type LayoutCandidateTag,
  type MepPointProjection,
} from '../src/viewer/annotationLayout';
import { measureLiveHudInsets } from '../src/viewer/viewportAnnotationsOverlay';

const COMPILE_CTX = { getAsset: getAssetDefinition, getPreset: getZonePreset };

function boxOfPlaced(p: { tag: { kind: string }; labelX: number; labelY: number; width: number; height: number }) {
  const hw = p.width * 0.5;
  if (p.tag.kind === 'rooftop' || p.tag.kind === 'mep_cluster') {
    const hh = p.height * 0.5;
    return { left: p.labelX - hw, top: p.labelY - hh, right: p.labelX + hw, bottom: p.labelY + hh };
  }
  return { left: p.labelX - hw, top: p.labelY - p.height, right: p.labelX + hw, bottom: p.labelY };
}

describe('Issue #781 (方案 B) · 悬浮标签防压字智能聚合 + 硬装质感统一翻新 + 第一人称光影层次', () => {
  it('总览远景自动按房间聚合点位徽章并保留锚点，聚焦或拉近展开标高明细，且 2D 碰撞求解保证 0 重叠 & 0 顶栏裁切', () => {
    const mepPoints: MepPointProjection[] = [
      { itemId: 'sw1', roomId: 'living', roomName: '客厅', title: '客厅智能四开情景开关', subtitle: 'H=1300mm', anchorX: 620, anchorY: 320 },
      { itemId: 'sw2', roomId: 'living', roomName: '客厅', title: '客餐厅 10 寸全屋智能中控屏', subtitle: 'H=1400mm', anchorX: 635, anchorY: 325 },
      { itemId: 'sw3', roomId: 'living', roomName: '客厅', title: '客厅旗舰 AC 主路由 / 网关', subtitle: 'H=1680mm', anchorX: 642, anchorY: 318 },
      { itemId: 'sw4', roomId: 'bedroom_2', roomName: '次卧', title: '次卧床头智能单开开关', subtitle: 'H=1300mm', anchorX: 520, anchorY: 82 },
      { itemId: 'sw5', roomId: 'bedroom_2', roomName: '次卧', title: '次卧门口智能双开开关', subtitle: 'H=1300mm', anchorX: 530, anchorY: 96 },
      { itemId: 'sw6', roomId: 'master', roomName: '主卧', title: '主卧 4 寸智能智慧屏', subtitle: 'H=1350mm', anchorX: 860, anchorY: 240 },
      { itemId: 'sw7', roomId: 'master', roomName: '主卧', title: '主卧入口智能三开开关', subtitle: 'H=1300mm', anchorX: 870, anchorY: 248 },
    ];

    // 1. Overview distance clusters into room summary badges + lightweight SVG-only pins
    expect(shouldClusterMepAnnotations({ cameraDistM: 14, sceneSpanM: 13.5, activeRoomId: 'all', totalMepCount: mepPoints.length })).toBe(true);
    const overviewRes = buildMepLayoutCandidates(mepPoints, { cameraDistM: 14, sceneSpanM: 13.5, activeRoomId: 'all' });
    expect(overviewRes.candidates.every((c) => c.kind === 'mep_cluster')).toBe(true);
    expect(overviewRes.candidates.map((c) => `${c.title}:${c.subtitle}`).sort()).toEqual([
      '主卧:2 点位',
      '客厅:3 点位',
      '次卧:2 点位',
    ]);
    expect(overviewRes.pinOnlyPoints).toHaveLength(mepPoints.length);

    // 2. Focused room expands that room's individual H=xxxxmm callouts while keeping other rooms clustered
    const focusedRes = buildMepLayoutCandidates(mepPoints, { cameraDistM: 14, sceneSpanM: 13.5, activeRoomId: 'living' });
    const expandedMep = focusedRes.candidates.filter((c) => c.kind === 'mep');
    const otherClusters = focusedRes.candidates.filter((c) => c.kind === 'mep_cluster');
    expect(expandedMep).toHaveLength(3);
    expect(expandedMep.every((c) => c.subtitle?.startsWith('H='))).toBe(true);
    expect(otherClusters).toHaveLength(2);

    // 3. Collision solver enforces zero overlap & strict top-bar safe inset (e.g. 次卧 25.4° at sy=78 never clipped behind 112px top bar!)
    const safeBounds = computeAnnotationSafeBounds({ viewportW: 1440, viewportH: 900, topSafeInsetPx: 112, rightSafeInsetPx: 396, bottomSafeInsetPx: 72 });
    const crowdedCandidates: LayoutCandidateTag[] = [
      { id: 'room_bed2', kind: 'rooftop', roomId: 'bedroom_2', title: '次卧', tempText: '25.4°', priority: 5, anchorX: 520, anchorY: 78, labelX: 520, labelY: 78 },
      ...focusedRes.candidates,
    ];
    const placed = solveAnnotationCollisions(crowdedCandidates, safeBounds);
    const visible = placed.filter((p) => !p.dotOnly);
    expect(visible.length).toBeGreaterThanOrEqual(4);

    for (const p of visible) {
      const box = boxOfPlaced(p);
      expect(box.top).toBeGreaterThanOrEqual(safeBounds.minY - 0.5);
      expect(box.bottom).toBeLessThanOrEqual(safeBounds.maxY + 0.5);
      expect(box.left).toBeGreaterThanOrEqual(safeBounds.minX - 0.5);
      expect(box.right).toBeLessThanOrEqual(safeBounds.maxX + 0.5);
    }

    // Zero pairwise AABB overlaps across all visible labels
    for (let i = 0; i < visible.length; i++) {
      const a = boxOfPlaced(visible[i]);
      for (let j = i + 1; j < visible.length; j++) {
        const b = boxOfPlaced(visible[j]);
        const overlapX = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const overlapY = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        expect(overlapX > 0 && overlapY > 0, `overlap between ${visible[i].tag.id} and ${visible[j].tag.id}`).toBe(false);
      }
    }

    // CJK width estimation accurately reflects wide horizontal callout pills
    const widePill = estimateTagBoxPx({ kind: 'mep', title: '多功能房 86 面板全屋 Wi-Fi AP', subtitle: 'H=1150mm' });
    expect(widePill.width).toBeGreaterThan(200);
  });

  it('?embed=design 沉底 .top-minimal-bar.is-design-embed 与 .cinema-camera-dock 仅计入底部安全边距，不把顶栏安全线撑爆', () => {
    const mockEl = (classes: string[], rect: { top: number; bottom: number; left: number; width: number; height: number }) => ({
      classList: { contains: (cls: string) => classes.includes(cls) },
      getBoundingClientRect: () => rect,
    });

    // 1. ?embed=design: .top-minimal-bar.is-design-embed sits at viewport bottom (top=846, bottom=882) alongside .cinema-camera-dock (top=816, bottom=850)
    const designEmbedDoc = {
      querySelector: <T extends Element = HTMLElement>(selector: string): T | null => {
        if (selector === '.top-minimal-bar') {
          return mockEl(['top-minimal-bar', 'is-design-embed'], { top: 846, bottom: 882, left: 20, width: 1200, height: 36 }) as unknown as T;
        }
        if (selector.includes('.cinema-camera-dock')) {
          return mockEl(['cinema-camera-dock'], { top: 816, bottom: 850, left: 520, width: 400, height: 34 }) as unknown as T;
        }
        return null;
      },
    };
    const designInsets = measureLiveHudInsets(1440, 900, designEmbedDoc);
    expect(designInsets.top).toBeLessThan(100);
    expect(designInsets.top).toBe(64);
    // Clears both .top-minimal-bar.is-design-embed (900-846+12=66) and .cinema-camera-dock (900-816+12=96)
    expect(designInsets.bottom).toBe(96);

    const safeBounds = computeAnnotationSafeBounds({
      viewportW: 1440,
      viewportH: 900,
      topSafeInsetPx: designInsets.top,
      bottomSafeInsetPx: designInsets.bottom,
      rightSafeInsetPx: designInsets.right,
    });
    expect(safeBounds.minY).toBe(64);
    expect(safeBounds.maxY).toBe(804);

    const tags: LayoutCandidateTag[] = [
      { id: 'room_bed2', kind: 'rooftop', roomId: 'bedroom_2', title: '次卧', tempText: '25.4°', priority: 5, anchorX: 520, anchorY: 180, labelX: 520, labelY: 180 },
      { id: 'room_living', kind: 'rooftop', roomId: 'living', title: '客厅', tempText: '24.4°', priority: 5, anchorX: 780, anchorY: 460, labelX: 780, labelY: 460 },
      { id: 'room_multi', kind: 'rooftop', roomId: 'multi', title: '多功能房', tempText: '25.4°', priority: 5, anchorX: 760, anchorY: 820, labelX: 760, labelY: 820 },
    ];
    const placed = solveAnnotationCollisions(tags, safeBounds);
    expect(placed.every((p) => !p.dotOnly)).toBe(true);
    for (const p of placed) {
      const box = boxOfPlaced(p);
      expect(box.top).toBeGreaterThanOrEqual(safeBounds.minY - 0.5);
      expect(box.bottom).toBeLessThanOrEqual(safeBounds.maxY + 0.5);
    }

    // 2. Standalone HUD: .top-minimal-bar anchored at top (top=16, bottom=96) still contributes to top safe inset (108px)
    const standaloneDoc = {
      querySelector: <T extends Element = HTMLElement>(selector: string): T | null => {
        if (selector === '.top-minimal-bar') {
          return mockEl(['top-minimal-bar'], { top: 16, bottom: 96, left: 20, width: 1400, height: 80 }) as unknown as T;
        }
        return null;
      },
    };
    const standaloneInsets = measureLiveHudInsets(1440, 900, standaloneDoc);
    expect(standaloneInsets.top).toBe(108);
  });

  it('厨房橱柜材质升级为哑光漆面物理材质、台面与湿区瓷砖解耦、淋浴房升级哑黑铝框+高透反射钢化玻璃', () => {
    const materials = createWhiteModelMaterials('night');
    try {
      const cabKit = materials.get('cabinetKitchen') as THREE.MeshPhysicalMaterial;
      expect(cabKit).toBeInstanceOf(THREE.MeshPhysicalMaterial);
      expect(cabKit.roughness).toBeLessThanOrEqual(0.4);
      expect(cabKit.clearcoat).toBeGreaterThanOrEqual(0.25);

      const showerDef = getAssetDefinition('shower_enclosure')!;
      const showerGroup = showerDef.build({
        size: { width: 1000, depth: 1000, height: 2100 },
        materials,
        showEdges: false,
      });
      const ownedMats = (showerGroup.userData.ownedMaterials ?? []) as THREE.Material[];
      const glassMat = ownedMats.find((m) => m.name === 'Bath_ShowerTemperedGlass') as THREE.MeshPhysicalMaterial | undefined;
      expect(glassMat).toBeDefined();
      expect(glassMat!.clearcoat).toBeGreaterThanOrEqual(0.95);
      expect(glassMat!.envMapIntensity).toBeGreaterThanOrEqual(1.5);
      expect(glassMat!.transparent).toBe(true);
      ownedMats.forEach((m) => m.dispose());

      // Verify buildThreeFloorPlan preserves Bath_ShowerTemperedGlass (not overwritten by SANITARY_ASSET_IDS sanitaryCeramic!)
      const compiled110 = compileFloorPlan(REFERENCE_RESIDENCE_PLAN, COMPILE_CTX);
      const built110 = buildThreeFloorPlan(compiled110, materials);
      try {
        const showerEntry = built110.itemGroups.get('mbath_shower_box');
        expect(showerEntry).toBeDefined();
        let hasTemperedGlass = false;
        let hasDarkFrame = false;
        showerEntry!.group.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          const m = obj.material as THREE.Material;
          if (m.name === 'Bath_ShowerTemperedGlass' && m.transparent) hasTemperedGlass = true;
          if (m === materials.get('windowFrame')) hasDarkFrame = true;
        });
        expect(hasTemperedGlass).toBe(true);
        expect(hasDarkFrame).toBe(true);
      } finally {
        built110.disposeDynamicMaterials();
      }
    } finally {
      materials.dispose();
    }
  });

  it('160㎡ 主卫去重双镜柜背后冗余 mirror_cabinet、保留淋浴花洒于淋浴房内并确保淋浴房与台盆安全净距，且 110㎡ 单台盆镜柜零回归', () => {
    const fixturePath = path.resolve(__dirname, 'fixtures/issue697-160sqm-shell.json');
    const raw = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
    const plan160: FloorPlanSpec = {
      meta: { id: 'eevee_160sqm_plan_b_test', name: '160㎡ Test', unit: 'mm' },
      walls: raw.shell.walls,
      openings: raw.shell.openings,
      rooms: raw.shell.rooms,
      items: raw.shell.furniture,
    };
    const compiled160 = compileFloorPlan(plan160, COMPILE_CTX);
    const bathItems = compiled160.resolvedItems.filter((it) => it.spec.roomId === '4juq6kkf0r85');

    // Redundant mirror_cabinet (F_8) stacked directly behind double_vanity (F_7) is deduplicated
    expect(bathItems.some((it) => it.asset.id === 'double_vanity')).toBe(true);
    expect(bathItems.some((it) => it.asset.id === 'mirror_cabinet')).toBe(false);

    // Shower head (F_10) stays physically INSIDE shower_enclosure (F_9) rather than being evicted into the walkway
    const showerBox = bathItems.find((it) => it.asset.id === 'shower_enclosure')!;
    const showerSet = bathItems.find((it) => it.asset.id === 'shower_set')!;
    const vanity = bathItems.find((it) => it.asset.id === 'double_vanity')!;
    expect(showerBox).toBeDefined();
    expect(showerSet).toBeDefined();
    expect(vanity).toBeDefined();

    const sXs = showerBox.footprintCornersMm.map((c) => c[0]);
    const sYs = showerBox.footprintCornersMm.map((c) => c[1]);
    expect(showerSet.worldCenterMm.x).toBeGreaterThanOrEqual(Math.min(...sXs) - 30);
    expect(showerSet.worldCenterMm.x).toBeLessThanOrEqual(Math.max(...sXs) + 30);
    expect(showerSet.worldCenterMm.z).toBeGreaterThanOrEqual(Math.min(...sYs) - 30);
    expect(showerSet.worldCenterMm.z).toBeLessThanOrEqual(Math.max(...sYs) + 30);

    // Clear horizontal walkway clearance (>= 160mm) between double_vanity and shower_enclosure
    const vMaxX = Math.max(...vanity.footprintCornersMm.map((c) => c[0]));
    const sMinX = Math.min(...sXs);
    expect(sMinX - vMaxX).toBeGreaterThanOrEqual(160);

    // 110㎡ uses single bathroom_vanity + mirror_cabinet: both mirrors stay 100% intact
    const compiled110 = compileFloorPlan(REFERENCE_RESIDENCE_PLAN, COMPILE_CTX);
    const mirrors110 = compiled110.resolvedItems.filter((it) => it.asset.id === 'mirror_cabinet');
    expect(mirrors110).toHaveLength(2);
  });

  it('隔墙加厚至建筑实体感（>=96mm 内墙、>=118mm 外墙内面锁定）且 110㎡/180㎡ Cycles 光照图集零错位', () => {
    const compiled110 = compileFloorPlan(REFERENCE_RESIDENCE_PLAN, COMPILE_CTX);
    const compiled180 = compileFloorPlan(VILLA_GARAGE_180_PLAN, COMPILE_CTX);

    for (const wall of compiled110.spec.walls) {
      const geo = getWallGeometry(wall, compiled110.standards);
      const profile = computeVisualProfile(geo);
      expect(profile.visualThickMm).toBeLessThanOrEqual(geo.thickness);
      if (wall.type === 'exterior') {
        expect(profile.visualThickMm).toBeGreaterThanOrEqual(Math.min(geo.thickness, 118));
        // Inner wall face remains strictly locked to origHalfMm
        expect(profile.zCenterMm + profile.visualThickMm / 2).toBeCloseTo(profile.origHalfMm, 4);
      } else {
        expect(profile.visualThickMm).toBeGreaterThanOrEqual(Math.min(geo.thickness, 96));
      }
    }

    const materials = createWhiteModelMaterials('night');
    try {
      const built110 = buildThreeFloorPlan(compiled110, materials);
      expect(built110.architecture.wallLightmapAtlas?.rects).toHaveLength(compiled110.spec.walls.length * 2);
      expect(built110.architecture.wallLightmapAtlas?.pxPerMeter).toBeGreaterThanOrEqual(60);

      const built180 = buildThreeFloorPlan(compiled180, materials);
      expect(built180.architecture.wallLightmapAtlas?.rects).toHaveLength(compiled180.spec.walls.length * 2);
      expect(built180.architecture.wallLightmapAtlas?.pxPerMeter).toBeGreaterThanOrEqual(60);
      built110.disposeDynamicMaterials();
      built180.disposeDynamicMaterials();
    } finally {
      materials.dispose();
    }
  });

  it('第一人称吊顶保持 <=6 子节点预算，回家模式点亮柔和灯槽洗顶与筒射灯杯缘光晕，离家模式严格零余光', () => {
    const compiled110 = compileFloorPlan(REFERENCE_RESIDENCE_PLAN, COMPILE_CTX);
    const ceiling = createFirstPersonCeilingController(compiled110);
    try {
      expect(ceiling.root.children.length).toBeLessThanOrEqual(6);
      const publicGlow = ceiling.root.getObjectByName('first_person_tray_cove_glow') as THREE.Mesh;
      const publicCoffer = ceiling.root.getObjectByName('first_person_coffer_public') as THREE.Mesh;
      const publicHalos = publicGlow.getObjectByName('first_person_public_cup_halos') as THREE.Mesh;
      expect(publicGlow).toBeInstanceOf(THREE.Mesh);
      expect(publicHalos).toBeInstanceOf(THREE.Mesh);

      const baseState = deriveSmartHomeState(compiled110);
      ceiling.updateTheme('night');

      // Home scene: warm cove wash + soft spotlight cup halos active
      const homeState = applySmartScene(baseState, 'home', compiled110);
      ceiling.updateSmartState(homeState);
      const cofferMat = publicCoffer.material as THREE.MeshStandardMaterial;
      const haloMat = publicHalos.material as THREE.MeshBasicMaterial;
      expect(publicGlow.visible).toBe(true);
      expect(publicHalos.visible).toBe(true);
      expect(haloMat.opacity).toBeGreaterThan(0.3);
      expect(cofferMat.emissiveIntensity).toBeGreaterThan(0.5);

      // Away scene: strictly zero glow / genuinely dark
      const awayState = applySmartScene(baseState, 'away', compiled110);
      ceiling.updateSmartState(awayState);
      expect(publicGlow.visible).toBe(false);
      expect(publicHalos.visible).toBe(false);
      expect(haloMat.opacity).toBe(0);
      expect(cofferMat.emissiveIntensity).toBeLessThanOrEqual(0.02);
    } finally {
      ceiling.dispose();
    }
  });
});
