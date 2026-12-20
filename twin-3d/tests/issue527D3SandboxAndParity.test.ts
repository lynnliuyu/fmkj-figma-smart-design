import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getAssetDefinition } from '../src/assets/registry';
import { mm } from '../src/core/geometryUtils';
import { compileFloorPlan } from '../src/core/sceneCompiler';
import { REFERENCE_RESIDENCE_PLAN } from '../src/demos/referenceResidence';
import { VILLA_GARAGE_180_PLAN } from '../src/demos/villaGarageResidence';
import { MockLocalTransport, type EeveeCompiledPointMeta } from '../src/eevee';
import { getZonePreset } from '../src/presets';
import { FloorPlanStudioEngine } from '../src/sdk/FloorPlanStudioEngine';
import { createBlueprintMorphController } from '../src/smart/blueprintMorph3D';
import {
  isSandboxZeroWritebackMode,
  resolveEngineSyncMode,
  resolveShareViewMode,
  shouldCollapseSmartPanelByDefault,
  shouldHideWifiCoverageByDefault,
} from '../src/viewer/client3dBootPolicy';
import { resolveDeviceShowcaseSnapshot } from '../src/viewer/deviceShowcaseState';
import { computeHeroIsoPose } from '../src/viewer/viewportHeroFraming';
import { resolveRenderQuality } from '../src/viewer/viewportPerfPolicy';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

describe('Issue #527 · D3 3D 沙盒零回写 + 真实项目 6s 零回滚 + 精卡真报价 + 桌面画质与构图对齐', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('defaults embed=design and embed=share to optimistic sync so real project toggles never roll back after 6s', () => {
    expect(
      resolveEngineSyncMode({
        syncParam: null,
        embedMode: 'design',
        wsUrl: null,
        shareMode: 'none',
      })
    ).toBe('optimistic');

    expect(
      resolveEngineSyncMode({
        syncParam: null,
        embedMode: 'share',
        wsUrl: null,
        shareMode: 'sandbox',
      })
    ).toBe('optimistic');

    expect(
      resolveEngineSyncMode({
        syncParam: null,
        embedMode: 'live',
        wsUrl: null,
        shareMode: 'none',
      })
    ).toBe('optimistic_confirmed');

    expect(
      resolveEngineSyncMode({
        syncParam: null,
        embedMode: 'design',
        wsUrl: 'wss://gateway.example.com/ws',
        shareMode: 'none',
      })
    ).toBe('optimistic_confirmed');

    expect(
      resolveEngineSyncMode({
        syncParam: 'authoritative',
        embedMode: 'design',
        wsUrl: null,
        shareMode: 'none',
      })
    ).toBe('authoritative');

    // Fake-timer 6.5s endurance check: no ack arrives, optimistic mode keeps every toggle persisted
    vi.useFakeTimers();
    const transport = new MockLocalTransport(); // autoAckDelayMs intentionally unset (simulating design iframe host without HA ack)
    const engine = new FloorPlanStudioEngine({
      initialPlan: VILLA_GARAGE_180_PLAN,
      initialScene: 'home',
      syncMode: 'optimistic',
      ackTimeoutMs: 5000,
    });
    engine.connectTransport(transport);

    const before = engine.getSnapshot().smartState;
    const light0 = before.lights[0]!;
    const curtain0 = before.curtains[0]!;
    const ac0 = before.acs[0]!;
    const gd0 = before.garageDoors[0]!;

    const nextLightOn = !light0.on;
    const nextCurtainPct = curtain0.openPercent > 50 ? 0 : 100;
    const nextAcOn = !ac0.on;
    const nextGdPct = gd0.openPercent > 50 ? 0 : 100;

    engine.dispatchUserIntent({ type: 'light', id: light0.id, on: nextLightOn });
    engine.dispatchUserIntent({ type: 'curtain', id: curtain0.id, openPercent: nextCurtainPct });
    engine.dispatchUserIntent({ type: 'ac', id: ac0.id, on: nextAcOn });
    engine.dispatchUserIntent({ type: 'garage_door', id: gd0.id, openPercent: nextGdPct });

    vi.advanceTimersByTime(6500);

    const after = engine.getSnapshot();
    expect(after.pendingCount).toBe(0);
    expect(after.lastCommandNotice).toBeNull();
    expect(after.smartState.lights.find((l) => l.id === light0.id)?.on).toBe(nextLightOn);
    expect(after.smartState.curtains.find((c) => c.id === curtain0.id)?.openPercent).toBe(nextCurtainPct);
    expect(after.smartState.acs.find((a) => a.id === ac0.id)?.on).toBe(nextAcOn);
    expect(after.smartState.garageDoors.find((g) => g.id === gd0.id)?.openPercent).toBe(nextGdPct);

    // Contrast: live mode with optimistic_confirmed still rolls back if hardware never acks
    const liveEngine = new FloorPlanStudioEngine({
      initialPlan: VILLA_GARAGE_180_PLAN,
      initialScene: 'home',
      syncMode: 'optimistic_confirmed',
      ackTimeoutMs: 5000,
    });
    const liveLight0 = liveEngine.getSnapshot().smartState.lights[0]!;
    liveEngine.dispatchUserIntent({ type: 'light', id: liveLight0.id, on: !liveLight0.on });
    expect(liveEngine.getSnapshot().pendingCount).toBe(1);
    vi.advanceTimersByTime(5100);
    expect(liveEngine.getSnapshot().smartState.lights.find((l) => l.id === liveLight0.id)?.on).toBe(liveLight0.on);
    expect(liveEngine.getSnapshot().lastCommandNotice?.type).toBe('rollback');

    engine.dispose();
    liveEngine.dispose();
  });

  it('enables D3 sandbox playability on share links with strict zero write-back while preserving perm=view/readonly=1', () => {
    expect(resolveShareViewMode(new URLSearchParams('perm=sandbox'), 'standalone')).toBe('sandbox');
    expect(resolveShareViewMode(new URLSearchParams('share=1'), 'standalone')).toBe('sandbox');
    expect(resolveShareViewMode(new URLSearchParams('embed=share'), 'share')).toBe('sandbox');
    expect(resolveShareViewMode(new URLSearchParams('share=1&perm=view'), 'share')).toBe('view');
    expect(resolveShareViewMode(new URLSearchParams('share=1&readonly=1'), 'share')).toBe('view');
    expect(resolveShareViewMode(new URLSearchParams('perm=view'), 'design')).toBe('view');
    expect(
      resolveShareViewMode(new URLSearchParams('share=1&perm=control&ws=wss://ha.example/ws'), 'share')
    ).toBe('control');

    expect(isSandboxZeroWritebackMode({ embedMode: 'share', shareMode: 'sandbox', wsUrl: null })).toBe(true);
    expect(isSandboxZeroWritebackMode({ embedMode: 'share', shareMode: 'view', wsUrl: null })).toBe(true);
    expect(isSandboxZeroWritebackMode({ embedMode: 'design', shareMode: 'none', wsUrl: null })).toBe(false);
    expect(isSandboxZeroWritebackMode({ embedMode: 'live', shareMode: 'none', wsUrl: 'wss://ha' })).toBe(false);

    // Real engine sandbox execution: 5 scenes + lights + curtains + garage door all react locally with ZERO twin:device_intent
    const transport = new MockLocalTransport();
    const sandboxEngine = new FloorPlanStudioEngine({
      initialPlan: VILLA_GARAGE_180_PLAN,
      initialScene: 'home',
      syncMode: 'optimistic',
      sandboxMode: true,
    });
    sandboxEngine.connectTransport(transport);
    transport.clearSentMessages();

    const scenes = ['home', 'warm_vibe', 'cinema', 'bright', 'away'] as const;
    for (const sceneId of scenes) {
      sandboxEngine.dispatchUserIntent({ type: 'scene', sceneId });
      expect(sandboxEngine.getSnapshot().smartState.activeScene).toBe(sceneId);
    }

    const s0 = sandboxEngine.getSnapshot().smartState;
    sandboxEngine.dispatchUserIntent({ type: 'light', id: s0.lights[0]!.id, on: !s0.lights[0]!.on });
    sandboxEngine.dispatchUserIntent({ type: 'curtain', id: s0.curtains[0]!.id, openPercent: 100 });
    sandboxEngine.dispatchUserIntent({ type: 'garage_door', id: s0.garageDoors[0]!.id, openPercent: 100 });

    const intents = transport.sentMessages.filter((m) => m.kind === 'twin:device_intent');
    expect(intents).toHaveLength(0);
    expect(sandboxEngine.getSnapshot().smartState.curtains[0]!.openPercent).toBe(100);
    expect(sandboxEngine.getSnapshot().smartState.garageDoors[0]!.openPercent).toBe(100);
    expect(sandboxEngine.getSnapshot().pendingCount).toBe(0);

    // #430 safety gate still works in sandbox mode: preconditioning while garage door is open must reject safely
    const gd0 = sandboxEngine.getSnapshot().smartState.garageDoors[0]!;
    const veh0 = sandboxEngine.getSnapshot().smartState.vehicles[0]!;
    sandboxEngine.reportGarageDoorPhysicalOpenPercent(gd0.openingId, 100);
    const rejId = sandboxEngine.dispatchUserIntent({
      type: 'vehicle.precondition',
      id: veh0.id,
      mode: 'heating',
      targetTempC: 24,
    });
    expect(rejId).toBe('');
    expect(sandboxEngine.getSnapshot().smartState.vehicles[0]!.cabinPrecondition).toBe('off');
    expect(transport.sentMessages.filter((m) => m.kind === 'twin:device_intent')).toHaveLength(0);

    sandboxEngine.dispose();
  });

  it('removes hardcoded brand names and wires real quote metadata + direct quote/2D actions into DeviceShowcaseModal', () => {
    const stateSrc = readFileSync(resolve(__dirname, '../src/viewer/deviceShowcaseState.ts'), 'utf8');
    expect(stateSrc).not.toContain('巴慕达');

    const modalSrc = readFileSync(resolve(__dirname, '../src/viewer/DeviceShowcaseModal.tsx'), 'utf8');
    expect(modalSrc).toContain('在报价单中定位');
    expect(modalSrc).toContain('跳转 2D 点位');
    expect(modalSrc).toContain('待报价');
    expect(modalSrc).toContain('data-action="showcase-open-quote"');
    expect(modalSrc).toContain('data-action="showcase-jump-2d-point"');
    expect(modalSrc).toContain('data-role="showcase-product-thumb"');
    expect(modalSrc).toContain('data-role="showcase-brand"');
    expect(modalSrc).toContain('data-role="showcase-model"');
    expect(modalSrc).toContain('data-role="showcase-qty"');

    const engine = new FloorPlanStudioEngine({ initialPlan: REFERENCE_RESIDENCE_PLAN, initialScene: 'home' });
    const { compiled, smartState } = engine.getSnapshot();

    // Without real product metadata -> generic name, never hardcoded brand
    const genericPurifier = resolveDeviceShowcaseSnapshot(
      { source: 'item', itemId: 'living_air_purifier' },
      compiled,
      smartState
    );
    expect(genericPurifier?.titleZh).toBe('客厅智能空气净化器');
    expect(genericPurifier?.titleZh).not.toContain('巴慕达');

    // With real quote metadata -> real productName takes priority
    const realPoint: EeveeCompiledPointMeta = {
      pointId: 'pt_purifier_1',
      pointCode: 'AP-01',
      deviceType: 'air_purifier',
      deviceLabel: '空气净化器',
      smartKind: 'other',
      productId: 'prod_1',
      productName: '戴森 Big+Quiet 净化器',
      productModel: 'BP04-CN',
      brandName: 'Dyson',
      productImageUrl: 'https://cdn.example.com/bp04.png',
      unitPrice: 6999,
      quoteId: 'q_100',
      quoteItemId: 'qi_1',
      quoteQty: 2,
      itemId: 'living_air_purifier',
      roomId: 'living',
      roomName: '客厅',
      xMm: 2200,
      yMm: 3100,
    };
    const quotedPurifier = resolveDeviceShowcaseSnapshot(
      { source: 'item', itemId: 'living_air_purifier' },
      compiled,
      smartState,
      { eeveePoint: realPoint }
    );
    expect(quotedPurifier?.titleZh).toBe('戴森 Big+Quiet 净化器');
    engine.dispose();
  });

  it('collapses panel on share/design/mobile <= 768px, hides Wi-Fi clutter by default (#778), upgrades desktop design/share quality, and centers framing', () => {
    expect(shouldCollapseSmartPanelByDefault({ embedMode: 'share', shareMode: 'sandbox', viewportWidth: 1280 })).toBe(true);
    expect(shouldCollapseSmartPanelByDefault({ embedMode: 'design', shareMode: 'none', viewportWidth: 1280 })).toBe(true);
    expect(shouldCollapseSmartPanelByDefault({ embedMode: 'standalone', shareMode: 'none', viewportWidth: 390 })).toBe(true);
    expect(shouldCollapseSmartPanelByDefault({ embedMode: 'standalone', shareMode: 'none', viewportWidth: 768 })).toBe(true);
    expect(shouldCollapseSmartPanelByDefault({ embedMode: 'standalone', shareMode: 'none', viewportWidth: 1280 })).toBe(false);

    // Issue #778: 默认首屏隐藏半空白色 Wi-Fi 波纹环，仅在用户手动点击「Wi-Fi 覆盖」/进入网络幕或 ?wifi=1 时展开
    expect(shouldHideWifiCoverageByDefault({ embedMode: 'design', shareMode: 'none' })).toBe(true);
    for (const shareMode of ['sandbox', 'control', 'view'] as const) {
      expect(shouldHideWifiCoverageByDefault({ embedMode: 'share', shareMode })).toBe(true);
    }
    expect(shouldHideWifiCoverageByDefault({ embedMode: 'hero', shareMode: 'none' })).toBe(true);
    expect(shouldHideWifiCoverageByDefault({ embedMode: 'standalone', shareMode: 'none' })).toBe(true);

    // Desktop design & share quality alignment
    for (const embedMode of ['design', 'share'] as const) {
      const desktopQ = resolveRenderQuality('auto', false, {
        embedMode,
        innerWidth: 1280,
        hardwareConcurrency: 8,
        coarsePointer: false,
      });
      expect(desktopQ.shadowMapSize).toBe(2048);
      expect(desktopQ.maxDpr).toBe(2.0);
      expect(desktopQ.interactiveDpr).toBe(2.0);
      expect(desktopQ.idleFps).toBe(0);

      const mobileQ = resolveRenderQuality('auto', false, {
        embedMode,
        innerWidth: 390,
        hardwareConcurrency: 4,
        coarsePointer: true,
      });
      expect(mobileQ.shadowMapSize).toBe(1024);
      expect(mobileQ.maxDpr).toBe(1.5);
      expect(mobileQ.idleFps).toBe(0);
    }

    // Centered framing: 2D blueprint morph target has ZERO hardcoded -0.155 left bias
    const compiled = compileFloorPlan(VILLA_GARAGE_180_PLAN, {
      getAsset: getAssetDefinition,
      getPreset: getZonePreset,
    });
    const morph = createBlueprintMorphController(compiled);
    const planPose = morph.getPlanCameraPose();
    expect(Math.abs(planPose.target.x - mm(compiled.boundsMm.centerX))).toBeLessThan(0.001);
    morph.dispose();

    // 1280x800 desktop overview framing strictly centered (|leftMargin - rightMargin| < 0.06 NDC)
    const aspect = 1280 / 800;
    const isoPose = computeHeroIsoPose(compiled, aspect);
    const cam = new THREE.PerspectiveCamera(isoPose.fov, aspect, 0.1, 500);
    cam.position.copy(isoPose.pos);
    cam.lookAt(isoPose.target);
    cam.updateMatrixWorld(true);
    cam.updateProjectionMatrix();
    let minX = Infinity;
    let maxX = -Infinity;
    const v = new THREE.Vector3();
    for (const w of compiled.spec.walls) {
      const h = mm(w.height ?? compiled.standards.architecture.ceilingHeight);
      for (const pt of [w.start, w.end]) {
        for (const y of [0, h]) {
          v.set(mm(pt[0]), y, mm(pt[1])).project(cam);
          minX = Math.min(minX, v.x);
          maxX = Math.max(maxX, v.x);
        }
      }
    }
    expect(Math.abs(1 + minX - (1 - maxX))).toBeLessThan(0.06);
  });
});
