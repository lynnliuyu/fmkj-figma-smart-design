import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { buildLabSlots, showcaseFrame } from '../src/assets/assetLabFraming';
import { createSceneInteractionFxOverlay } from '../src/assets/poweredEffects';
import { getAssetDefinition } from '../src/assets/registry';
import { resetGlbAdapterForTest, setGlbLoadHandlerForTest } from '../src/core/glbAdapter';
import { createWhiteModelMaterials } from '../src/core/materials';
import { MEP_GLB_ASSET_OVERRIDES } from '../src/core/mepGlbInstancer';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import type { FloorPlanSpec } from '../src/core/types';
import { getZonePreset } from '../src/presets';
import { isStandaloneViewDimensionMorphAllowed, resolveLiveHeroProgress } from '../src/viewer/viewportPerfPolicy';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const COMPILE_CTX = { getAsset: getAssetDefinition, getPreset: getZonePreset };

function buildControlPanelPickingPlan(): FloorPlanSpec {
  return {
    meta: { id: 'issue_737_panel_picking', name: 'Issue 737 Panel Picking Test', unit: 'mm' },
    walls: [
      { id: 'wall_n', start: [0, 0], end: [5000, 0], type: 'exterior', thickness: 200 },
      { id: 'wall_e', start: [5000, 0], end: [5000, 4000], type: 'exterior', thickness: 200 },
      { id: 'wall_s', start: [5000, 4000], end: [0, 4000], type: 'exterior', thickness: 200 },
      { id: 'wall_w', start: [0, 4000], end: [0, 0], type: 'exterior', thickness: 200 },
    ],
    openings: [],
    rooms: [
      {
        id: 'living',
        name: '客厅',
        type: 'living',
        polygon: [
          [200, 200],
          [4800, 200],
          [4800, 3800],
          [200, 3800],
        ],
      },
    ],
    items: [
      {
        id: 'panel_default',
        assetId: 'smart_control_panel',
        label: '客厅智能中控屏（默认尺寸）',
        roomId: 'living',
        placement: {
          mode: 'wall_attach',
          wallId: 'wall_n',
          anchor: 'start',
          offsetAlongWall: 1600,
          side: 'right',
          elevation: 1350,
        },
      },
      {
        id: 'panel_legacy_118',
        assetId: 'smart_control_panel',
        label: '客厅智能中控屏（旧版 118mm 存档尺寸）',
        roomId: 'living',
        size: { width: 118, depth: 12, height: 118 },
        placement: {
          mode: 'wall_attach',
          wallId: 'wall_n',
          anchor: 'start',
          offsetAlongWall: 3400,
          side: 'right',
          elevation: 1350,
        },
      },
    ],
  };
}

function makeMockS1PlusPrototype(): THREE.Group {
  const g = new THREE.Group();
  const geo = new THREE.BoxGeometry(0.22, 0.11, 0.0145);
  const mat = new THREE.MeshStandardMaterial({ color: 0x20242c, roughness: 0.25, metalness: 0.4 });
  g.add(new THREE.Mesh(geo, mat));
  return g;
}

describe('Issue #737 · 夜间高频体验小毛病清仓回归保护', () => {
  afterEach(() => {
    resetGlbAdapterForTest();
  });

  it('非 Hero 模式未传 heroProgressRef (undefined) 时不阻断运行期 3D↔2D 切换，同时完整保留 Hero 外部进度驱动', () => {
    // 非 Hero（standalone / design / share）：heroProgressRef 未传 -> externalRefValue 为 undefined，heroProgress 为 null
    expect(resolveLiveHeroProgress(undefined, null)).toBeNull();
    expect(isStandaloneViewDimensionMorphAllowed(undefined, null)).toBe(true);
    expect(resolveLiveHeroProgress(null, null)).toBeNull();
    expect(isStandaloneViewDimensionMorphAllowed(null, null)).toBe(true);
    expect(resolveLiveHeroProgress(undefined, undefined)).toBeNull();
    expect(isStandaloneViewDimensionMorphAllowed(undefined, undefined)).toBe(true);
    expect(resolveLiveHeroProgress(Number.NaN, null)).toBeNull();
    expect(isStandaloneViewDimensionMorphAllowed(Number.NaN, null)).toBe(true);

    // Hero 滚动驱动模式：ref 或 prop 提供有限数值进度时，由 Hero 接管（不触发独立 2D/3D morph 抢控）
    expect(resolveLiveHeroProgress(0, null)).toBe(0);
    expect(isStandaloneViewDimensionMorphAllowed(0, null)).toBe(false);
    expect(resolveLiveHeroProgress(0.62, null)).toBe(0.62);
    expect(isStandaloneViewDimensionMorphAllowed(0.62, null)).toBe(false);
    expect(resolveLiveHeroProgress(undefined, 0.35)).toBe(0.35);
    expect(isStandaloneViewDimensionMorphAllowed(undefined, 0.35)).toBe(false);
    expect(resolveLiveHeroProgress(0.8, 0.2)).toBe(0.8);
    expect(isStandaloneViewDimensionMorphAllowed(0.8, 0.2)).toBe(false);

    // 静态防回退：FloorPlanViewport.tsx 不得再出现 `heroExternalProgressRef.current?.current !== null` / `=== null`
    const vpSource = fs.readFileSync(path.resolve(HERE, '../src/viewer/FloorPlanViewport.tsx'), 'utf8');
    expect(vpSource).not.toContain('heroExternalProgressRef.current?.current !== null');
    expect(vpSource).not.toContain('heroExternalProgressRef.current?.current === null');
    expect(vpSource).toContain('isStandaloneViewDimensionMorphAllowed(');
  });

  it('smart_control_panel 220mm 宽屏左右翼 3D 拾取热区 100% 命中且悬停/选中高亮框与 S1 Plus 实模严丝合缝', async () => {
    const def = getAssetDefinition('smart_control_panel')!;
    expect(def.defaultSize).toEqual({ width: 220, depth: 12, height: 110 });
    // 防穿模护栏：程序化发光屏面 (depth + 0.65mm) 必须严格藏在 S1 Plus GLB 实模前沿 (14.5mm) 之后，杜绝双层文字重影
    expect(def.defaultSize.depth + 0.65).toBeLessThan(MEP_GLB_ASSET_OVERRIDES.smart_control_panel.fixedSizeMm!.depth!);

    setGlbLoadHandlerForTest(async () => makeMockS1PlusPrototype());

    const compiled = compileFloorPlan(buildControlPanelPickingPlan(), COMPILE_CTX);
    const materials = createWhiteModelMaterials('night');
    const built = buildThreeFloorPlan(compiled, materials);
    const scene = new THREE.Scene();
    scene.add(built.root);
    const interactionFx = createSceneInteractionFxOverlay(scene);

    try {
      await built.glbReadyPromise;
      scene.updateMatrixWorld(true);

      const raycaster = new THREE.Raycaster();
      raycaster.layers.enable(2);

      for (const panelId of ['panel_default', 'panel_legacy_118'] as const) {
        const entry = built.itemGroups.get(panelId)!;
        expect(entry).toBeDefined();
        const holder = entry.group;
        expect(holder.userData.mepGlbInstanced).toBe(true);

        // 本地坐标发射垂直射线检测中心、左翼 (-95mm)、右翼 (+95mm) 以及外缘之外 (±130mm)
        const testLocalX = (localX: number): boolean => {
          const origin = new THREE.Vector3(localX, 0, 0.45).applyMatrix4(holder.matrixWorld);
          const target = new THREE.Vector3(localX, 0, 0.005).applyMatrix4(holder.matrixWorld);
          const dir = target.sub(origin).normalize();
          raycaster.set(origin, dir);
          const hits = raycaster.intersectObject(holder, true);
          return hits.some((h) => h.object instanceof THREE.Mesh);
        };

        expect(testLocalX(0), `${panelId} center should hit`).toBe(true);
        expect(testLocalX(-0.095), `${panelId} left wing (-95mm) should hit`).toBe(true);
        expect(testLocalX(0.095), `${panelId} right wing (+95mm) should hit`).toBe(true);
        expect(testLocalX(-0.13), `${panelId} outside left edge (-130mm) should miss`).toBe(false);
        expect(testLocalX(0.13), `${panelId} outside right edge (+130mm) should miss`).toBe(false);

        // 悬停与选中高亮框必须紧贴 220×110mm S1 Plus 实模（而非旧 118mm 方框）
        interactionFx.setHoverTarget(holder, 0x38d9ff);
        interactionFx.setSelectedTarget(holder, 0x38d9ff);
        const hoverOutline = interactionFx.root.getObjectByName('scene_hover_highlight')!.children[0];
        const selectedBrackets = interactionFx.root.getObjectByName('scene_selected_brackets')!;
        expect(hoverOutline.scale.x).toBeGreaterThan(0.23);
        expect(hoverOutline.scale.x).toBeLessThan(0.27);
        expect(hoverOutline.scale.y).toBeGreaterThan(0.12);
        expect(hoverOutline.scale.y).toBeLessThan(0.16);
        expect(selectedBrackets.scale.x).toBeGreaterThan(0.24);
        expect(selectedBrackets.scale.x).toBeLessThan(0.28);
        expect(selectedBrackets.scale.y).toBeGreaterThan(0.13);
        expect(selectedBrackets.scale.y).toBeLessThan(0.165);
      }
    } finally {
      interactionFx.dispose();
      built.disposeDynamicMaterials();
      materials.dispose();
    }
  });

  it('Asset Lab showcaseFrame(smart_camera) 保持正世界 Y 机位与目标点，不坠入地面以下且兼容 OrbitControls 俯角约束', () => {
    const slots = buildLabSlots([
      { assetId: 'smart_camera', categoryId: 'network_sensor_light', mountY: 1.314, scaleFactor: 2.4 },
      { assetId: 'spotlight_fixture', categoryId: 'network_sensor_light', mountY: 1.314, scaleFactor: 2.4 },
      { assetId: 'smart_panel_10', categoryId: 'smart_panel', mountY: 0.78, scaleFactor: 2.1 },
    ]);
    const camSlot = slots.find((s) => s.asset.id === 'smart_camera')!;
    expect(camSlot).toBeDefined();

    const framed = showcaseFrame(camSlot, 16 / 9);
    expect(framed.target.y).toBeGreaterThan(0.4);
    expect(framed.position.y).toBeGreaterThan(0.5);
    expect(framed.position.y).toBeGreaterThan(framed.target.y);
  });

  it('390px 窄屏第一人称漫游标题具备防裁切省略与紧凑按钮样式，并保留完整 title 提示', () => {
    const css = fs.readFileSync(path.resolve(HERE, '../src/index.css'), 'utf8');
    const narrow560Start = css.indexOf('@media (max-width: 560px)');
    const narrow480Start = css.indexOf('@media (max-width: 480px)');
    expect(narrow560Start).toBeGreaterThan(-1);
    expect(narrow480Start).toBeGreaterThan(narrow560Start);

    const block560 = css.slice(narrow560Start, narrow480Start);
    expect(block560).toContain('.fp-tour-title');
    expect(block560).toContain('flex-shrink: 1');
    expect(block560).toContain('text-overflow: ellipsis');

    const block480 = css.slice(narrow480Start);
    expect(block480).toContain('.fp-tour-hud:not(.is-freewalk) .fp-tour-btn span { display: none; }');

    const hudTsx = fs.readFileSync(path.resolve(HERE, '../src/viewer/FirstPersonTourHud.tsx'), 'utf8');
    expect(hudTsx).toContain('className="fp-tour-title" title={hud.actTitle}');
  });
});
