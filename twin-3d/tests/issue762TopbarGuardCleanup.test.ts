import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { enforceIndoorFurnitureSafetyNet, HANDCRAFTED_DEMO_PLAN_IDS } from '../src/core/furniturePlacementGuard';
import { createWhiteModelMaterials } from '../src/core/materials';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import { DEFAULT_RESIDENTIAL_STANDARDS } from '../src/core/standards';
import { COMPACT_PRESET_APT_PLAN } from '../src/demos/compactPresetApt';
import { REFERENCE_RESIDENCE_PLAN } from '../src/demos/referenceResidence';
import { VILLA_GARAGE_180_PLAN } from '../src/demos/villaGarageResidence';
import { getZonePreset } from '../src/presets';
import { computeTopbarClearDeckTopPx } from '../src/viewer/HudOverlay';
import { buildClosedDoorOverridesMap, resolveInitialHeroTranslucentFactor } from '../src/viewer/viewportSceneHelpers';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const COMPILE_CTX = { getAsset: getAssetDefinition, getPreset: getZonePreset };

function countVisibleLayer0Meshes(root: THREE.Object3D): number {
  let count = 0;
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh) || !obj.visible || !obj.layers.isEnabled(0)) return;
    for (let p = obj.parent; p; p = p.parent) if (!p.visible) return;
    count += 1;
  });
  return count;
}

describe('Issue #762 · 独立 3D 顶栏避让、compact_preset_1br 守卫、FloorPlanViewport/downlight 清理与门扇归零回批', () => {
  it('独立 /twin-3d 顶栏避让动态计算在 1440px/1280px 折行态零重叠，且严格隔离 .embed-hero / .hud-frameless / .embed-design', () => {
    // 单行宽屏（bottom=52）保底 68px；1440px 双行（bottom=96）避让至 108px；1280px 紧凑双行（bottom=84）避让至 96px；3 行（bottom=121）避让至 133px
    expect(computeTopbarClearDeckTopPx(52)).toBe(68);
    expect(computeTopbarClearDeckTopPx(96)).toBe(108);
    expect(computeTopbarClearDeckTopPx(84)).toBe(96);
    expect(computeTopbarClearDeckTopPx(120.2)).toBe(133);

    const smartControlCss = fs.readFileSync(path.resolve(HERE, '../src/viewer/smartControl.css'), 'utf8');
    // 首页 .embed-hero 与客户端 .hud-frameless 专属块保持完好不动
    expect(smartControlCss).toMatch(/\.embed-hero \.sh-control-deck,\s*\n\.hud-frameless \.sh-control-deck\s*\{/);
    // 顶栏避让严格限定于非 embed-hero / 非 hud-frameless / 非 embed-design 的独立视图
    expect(smartControlCss).toContain('.app-shell:not(.embed-hero):not(.hud-frameless):not(.embed-design) .sh-control-deck');
    expect(smartControlCss).toContain('var(--twin3d-topbar-clear-top, 108px)');
    expect(smartControlCss).toContain('.app-shell:not(.embed-hero):not(.hud-frameless):not(.embed-design) .sh-control-deck.is-collapsed');

    const hudSource = fs.readFileSync(path.resolve(HERE, '../src/viewer/HudOverlay.tsx'), 'utf8');
    expect(hudSource).toContain('--twin3d-topbar-clear-top');
    expect(hudSource).toContain('ResizeObserver');
    expect(hudSource).toContain('if (isDesignEmbed)');

    // 移动端 390px 顶栏左侧隐藏方案快捷切换胶囊（已收纳于「更多」），杜绝顶栏左右簇叠字
    const indexCss = fs.readFileSync(path.resolve(HERE, '../src/index.css'), 'utf8');
    expect(indexCss).toContain(".top-left-cluster [data-slot='twin3d-plan-switcher'] { display: none; }");
  });

  it('HANDCRAFTED_DEMO_PLAN_IDS 正式纳入 compact_preset_1br（并兼容 compact_preset_apt），完整保留示范户型手工摆位', () => {
    expect(COMPACT_PRESET_APT_PLAN.meta.id).toBe('compact_preset_1br');
    expect(HANDCRAFTED_DEMO_PLAN_IDS.has('compact_preset_1br')).toBe(true);
    expect(HANDCRAFTED_DEMO_PLAN_IDS.has('compact_preset_apt')).toBe(true);
    expect(HANDCRAFTED_DEMO_PLAN_IDS.has('reference_residence_110')).toBe(true);
    expect(HANDCRAFTED_DEMO_PLAN_IDS.has('villa_garage_180')).toBe(true);

    const compiled = compileFloorPlan(COMPACT_PRESET_APT_PLAN, COMPILE_CTX);
    expect(compiled.resolvedItems.length).toBeGreaterThan(0);
    // 命中手工示范户型快路径，直接原样返回，不被家具防穿墙守卫改写坐标/摘要
    const guarded = enforceIndoorFurnitureSafetyNet(
      COMPACT_PRESET_APT_PLAN,
      compiled.resolvedItems,
      DEFAULT_RESIDENTIAL_STANDARDS,
    );
    expect(guarded).toBe(compiled.resolvedItems);
    expect(compiled.resolvedItems.some((it) => it.placementSummary.includes('已防穿墙贴合'))).toBe(false);
  });

  it('FloorPlanViewport.tsx 彻底收口手写 heroExternalProgressRef 判空，且纯辅助函数行为精确', () => {
    const vpSource = fs.readFileSync(path.resolve(HERE, '../src/viewer/FloorPlanViewport.tsx'), 'utf8');
    expect(vpSource).not.toContain('heroExternalProgressRef.current?.current ??');
    expect(vpSource).not.toContain('heroProgressRef?.current ??');
    expect(vpSource).toContain('resolveLiveHeroProgress(');

    expect(resolveInitialHeroTranslucentFactor(true, 0.1, true)).toBe(0);
    expect(resolveInitialHeroTranslucentFactor(true, 0.5, true)).toBe(1);
    expect(resolveInitialHeroTranslucentFactor(true, null, true)).toBe(1);
    expect(resolveInitialHeroTranslucentFactor(false, 0.1, true)).toBe(1);
    expect(resolveInitialHeroTranslucentFactor(false, null, false)).toBe(0);

    const closedMap = buildClosedDoorOverridesMap(
      new Map([['D_ENTRY', 1.1], ['D_MASTER', 0.9]]),
      new Map([['D_ENTRY', 0], ['D_STUDY', 0]]),
    );
    expect(Object.fromEntries(closedMap.entries())).toEqual({ D_ENTRY: 0, D_MASTER: 0, D_STUDY: 0 });
  });

  it('彻底清除已废弃的 downlightBeamTex / createDownlightBeamTexture 死代码', () => {
    const archLightingSrc = fs.readFileSync(path.resolve(HERE, '../src/smart/smartArchLightingFx3D.ts'), 'utf8');
    const smartEffectsSrc = fs.readFileSync(path.resolve(HERE, '../src/smart/smartEffects3D.ts'), 'utf8');
    const fxTexturesSrc = fs.readFileSync(path.resolve(HERE, '../src/smart/fxTextures.ts'), 'utf8');

    expect(archLightingSrc).not.toContain('downlightBeamTex');
    expect(smartEffectsSrc).not.toContain('downlightBeamTex');
    expect(smartEffectsSrc).not.toContain('createDownlightBeamTexture');
    expect(fxTexturesSrc).not.toContain('createDownlightBeamTexture');
  });

  it('门扇与车库门归零静止后自动安全回批 stationary_openings_batch，退出漫游零 Draw Call 残留且可再次平滑打开', () => {
    for (const [plan, openingIds] of [
      [REFERENCE_RESIDENCE_PLAN, ['D_ENTRY', 'D_MASTER']],
      [VILLA_GARAGE_180_PLAN, ['D_ENTRY', 'OP_GARAGE']],
    ] as const) {
      const compiled = compileFloorPlan(plan, COMPILE_CTX);
      const materials = createWhiteModelMaterials('night');
      const built = buildThreeFloorPlan(compiled, materials, { glbOverrides: {} });
      try {
        built.setSettledBatchEnabled?.(true);
        const baselineLayer0 = countVisibleLayer0Meshes(built.root);
        const togglesBefore = built.getSettledBatchStats?.().toggleCount ?? 0;

        // 1. 打开门扇与车库门 -> 从静态批拆出至 Layer 0 动态渲染
        const openMap = new Map<string, number>(openingIds.map((id) => [id, 1]));
        for (let i = 0; i < 30; i++) built.syncOpeningStates(openMap, 0.35);
        const openLayer0 = countVisibleLayer0Meshes(built.root);
        expect(openLayer0, `${plan.meta.id} open doors must unbatch to Layer 0`).toBeGreaterThan(baselineLayer0);

        // 2. 全部归零闭合 -> 自动回批进 stationary_openings_batch，Layer 0 精确回落至基线（0 残留 DC）
        const closeMap = new Map<string, number>(openingIds.map((id) => [id, 0]));
        let steps = 0;
        while (built.syncOpeningStates(closeMap, 0.45) && steps < 60) steps += 1;
        built.syncOpeningStates(closeMap, 1);

        const rebatchedLayer0 = countVisibleLayer0Meshes(built.root);
        expect(rebatchedLayer0, `${plan.meta.id} closed doors must re-batch back to baseline`).toBe(baselineLayer0);
        expect(built.root.getObjectByName('stationary_openings_batch')).toBeInstanceOf(THREE.Group);
        expect((built.getSettledBatchStats?.().toggleCount ?? 0) - togglesBefore).toBe(0);

        // 3. 回批后再次开门仍可正常拆批运动，零冻结卡死
        const movedAgain = built.syncOpeningStates(openMap, 0.5);
        expect(movedAgain).toBe(true);
        expect(countVisibleLayer0Meshes(built.root)).toBeGreaterThan(baselineLayer0);
      } finally {
        built.disposeDynamicMaterials();
        materials.dispose();
      }
    }
  });
});
