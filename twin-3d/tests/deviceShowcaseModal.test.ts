import fs from 'node:fs';
import path from 'node:path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { FloorPlanStudioEngine, type EeveeCompiledPointMeta } from '../src/eevee';
import { DeviceShowcaseStageController } from '../src/viewer/deviceShowcaseController';
import {
  clampShowcaseDragPosition,
  DeviceShowcaseModal,
  resolveShowcaseHoloPalette,
} from '../src/viewer/DeviceShowcaseModal';
import {
  resolveDeviceShowcaseSnapshot,
  type DeviceShowcaseSnapshot,
} from '../src/viewer/deviceShowcaseState';
import { createShowcaseHoloPedestal, HOLO_PALETTES } from '../src/viewer/showcaseHoloPedestal';

const REFERENCE_RESIDENCE_PLAN = DEMO_FLOOR_PLANS.find(
  (p) => p.meta.id === 'reference_residence_110'
)!;
const VILLA_GARAGE_RESIDENCE_PLAN = DEMO_FLOOR_PLANS.find(
  (p) => p.meta.id === 'villa_garage_180'
)!;

function createMockHostAndRenderer() {
  const children: Array<{ remove: ReturnType<typeof vi.fn>; style: Record<string, string> }> = [];
  const domElement = {
    style: {} as Record<string, string>,
    remove: vi.fn(() => {
      const idx = children.indexOf(domElement);
      if (idx >= 0) children.splice(idx, 1);
    }),
  };
  const host = {
    clientWidth: 400,
    clientHeight: 268,
    appendChild: vi.fn((el: typeof domElement) => {
      children.push(el);
      return el;
    }),
  } as unknown as HTMLElement;

  const mockRenderer = {
    domElement,
    shadowMap: { enabled: false, type: THREE.PCFSoftShadowMap },
    toneMapping: THREE.NoToneMapping,
    toneMappingExposure: 1,
    setPixelRatio: vi.fn(),
    setSize: vi.fn(),
    setClearColor: vi.fn(),
    render: vi.fn(),
    dispose: vi.fn(),
    forceContextLoss: vi.fn(),
  };

  return { host, domElement, mockRenderer, children };
}

describe('DeviceShowcaseModal state resolution & 3D studio stage lifecycle (#437)', () => {
  it('resolves Chinese titles, room tags, status badges, and contextual toggle plans for residence devices', () => {
    const engine = new FloorPlanStudioEngine({
      initialPlan: REFERENCE_RESIDENCE_PLAN,
      initialScene: 'home',
    });
    const { compiled, smartState } = engine.getSnapshot();

    // 1. Air purifier
    const purifierSnap = resolveDeviceShowcaseSnapshot(
      { source: 'item', itemId: 'living_air_purifier' },
      compiled,
      smartState
    );
    expect(purifierSnap).not.toBeNull();
    expect(purifierSnap!.titleZh).toBe('客厅智能空气净化器');
    expect(purifierSnap!.titleZh).not.toContain('巴慕达');
    expect(purifierSnap!.roomNameZh).toContain('客');
    expect(purifierSnap!.assetId).toBe('air_purifier');
    expect(purifierSnap!.fxKind).toBe('powered_rig');
    expect(purifierSnap!.canToggle).toBe(true);
    expect(purifierSnap!.togglePlan?.commands[0]?.type).toBe('appliance');

    // 2. Smart entry lock (locked -> 开锁演示, unlocked -> 立即反锁)
    const entryLock = smartState.security.locks[0]!;
    const lockedSnap = resolveDeviceShowcaseSnapshot(
      { source: 'smart_device', device: { kind: 'lock', entityId: entryLock.id } },
      compiled,
      {
        ...smartState,
        security: {
          ...smartState.security,
          locks: [{ ...entryLock, locked: true }],
        },
      }
    );
    expect(lockedSnap!.titleZh).toBe(entryLock.name);
    expect(lockedSnap!.toggleActionLabelZh).toBe('开锁演示');
    expect(lockedSnap!.active).toBe(false);
    expect(lockedSnap!.togglePlan?.commands[0]).toEqual({
      type: 'security.lock',
      id: entryLock.id,
      locked: false,
    });

    const unlockedSnap = resolveDeviceShowcaseSnapshot(
      { source: 'smart_device', device: { kind: 'lock', entityId: entryLock.id } },
      compiled,
      {
        ...smartState,
        security: {
          ...smartState.security,
          locks: [{ ...entryLock, locked: false }],
        },
      }
    );
    expect(unlockedSnap!.toggleActionLabelZh).toBe('立即反锁');
    expect(unlockedSnap!.active).toBe(true);

    // 3. Curtain & AC & Router & Floor heating & Light strip
    const curtain = smartState.curtains[0]!;
    const curtainSnap = resolveDeviceShowcaseSnapshot(
      { source: 'smart_device', device: { kind: 'curtain', entityId: curtain.id } },
      compiled,
      smartState
    );
    expect(curtainSnap!.assetId).toBe('curtain_motor');
    expect(['静音合拢', '平滑拉开']).toContain(curtainSnap!.toggleActionLabelZh);

    const fhZone = smartState.floorHeating[0]!;
    const fhSnap = resolveDeviceShowcaseSnapshot(
      { source: 'smart_device', device: { kind: 'floor_heating', entityId: fhZone.id } },
      compiled,
      smartState
    );
    expect(fhSnap!.fxKind).toBe('floor_heating');
    expect(['开启地暖', '关闭地暖']).toContain(fhSnap!.toggleActionLabelZh);

    const strip = smartState.lightStrips[0]!;
    const stripSnap = resolveDeviceShowcaseSnapshot(
      { source: 'smart_device', device: { kind: 'light_strip', entityId: strip.id } },
      compiled,
      smartState
    );
    expect(stripSnap!.fxKind).toBe('light_strip');

    // 4. Read-only share mode disables toggle while preserving 3D inspection
    const readOnlySnap = resolveDeviceShowcaseSnapshot(
      { source: 'item', itemId: 'living_air_purifier' },
      compiled,
      smartState,
      { readOnly: true }
    );
    expect(readOnlySnap!.canToggle).toBe(false);
  });

  it('resolves 180㎡ villa EV car, EV wallbox charger, garage door, and security camera with contextual labels', () => {
    const engine = new FloorPlanStudioEngine({
      initialPlan: VILLA_GARAGE_RESIDENCE_PLAN,
      initialScene: 'home',
    });
    const { compiled, smartState } = engine.getSnapshot();

    // EV Car bay 1 (charging 11kW in home scene)
    const carSnap = resolveDeviceShowcaseSnapshot(
      { source: 'item', itemId: 'car_bay_1' },
      compiled,
      smartState
    );
    expect(carSnap).not.toBeNull();
    expect(carSnap!.roomNameZh).toBe('车位 01');
    expect(carSnap!.titleZh).toBe('新能源轿车');
    expect(carSnap!.fxKind).toBe('ev_vehicle');
    expect(carSnap!.itemParams?.bodyColor).toBe('#e4e0d8');
    expect(carSnap!.togglePlan?.commands[0]?.type).toBe('ev_charger');

    // EV Charger wallbox
    const chargerSnap = resolveDeviceShowcaseSnapshot(
      { source: 'item', itemId: 'ev_charger_1' },
      compiled,
      smartState
    );
    expect(chargerSnap).not.toBeNull();
    expect(chargerSnap!.fxKind).toBe('ev_charger');
    expect(['启动充电', '停止充电']).toContain(chargerSnap!.toggleActionLabelZh);

    // Garage door
    const garageDoor = smartState.garageDoors[0]!;
    const gdSnap = resolveDeviceShowcaseSnapshot(
      { source: 'smart_device', device: { kind: 'garage_door', entityId: garageDoor.id } },
      compiled,
      smartState
    );
    expect(gdSnap).not.toBeNull();
    expect(gdSnap!.fxKind).toBe('garage_door');
    expect(['升起车库门', '关闭车库门']).toContain(gdSnap!.toggleActionLabelZh);

    // Camera
    const camSnap = resolveDeviceShowcaseSnapshot(
      { source: 'item', itemId: 'garage_cam_1' },
      compiled,
      smartState
    );
    expect(camSnap).not.toBeNull();
    expect(camSnap!.assetId).toBe('smart_camera');
    expect(['暂停巡检', '开启巡检', '隐私休眠']).toContain(camSnap!.toggleActionLabelZh);
  });

  it('reuses a single WebGLRenderer across consecutive device switches and fully disposes GPU + WebGL context on close', () => {
    const engine = new FloorPlanStudioEngine({
      initialPlan: VILLA_GARAGE_RESIDENCE_PLAN,
      initialScene: 'home',
    });
    const { compiled: compiledVilla, smartState: villaState } = engine.getSnapshot();

    const { host, domElement, mockRenderer, children } = createMockHostAndRenderer();
    const createRendererSpy = vi.fn(() => mockRenderer as unknown as THREE.WebGLRenderer);

    const ctrl = new DeviceShowcaseStageController(host, {
      createRenderer: createRendererSpy,
      disableRaf: true,
    });

    const snapshots: DeviceShowcaseSnapshot[] = [
      resolveDeviceShowcaseSnapshot({ source: 'item', itemId: 'living_air_purifier' }, compiledVilla, villaState)!,
      resolveDeviceShowcaseSnapshot(
        { source: 'smart_device', device: { kind: 'lock', entityId: villaState.security.locks[0]!.id } },
        compiledVilla,
        villaState
      )!,
      resolveDeviceShowcaseSnapshot({ source: 'item', itemId: 'car_bay_1' }, compiledVilla, villaState)!,
      resolveDeviceShowcaseSnapshot({ source: 'item', itemId: 'ev_charger_1' }, compiledVilla, villaState)!,
      resolveDeviceShowcaseSnapshot(
        { source: 'smart_device', device: { kind: 'garage_door', entityId: villaState.garageDoors[0]!.id } },
        compiledVilla,
        villaState
      )!,
      resolveDeviceShowcaseSnapshot(
        { source: 'smart_device', device: { kind: 'floor_heating', entityId: villaState.floorHeating[0]!.id } },
        compiledVilla,
        villaState
      )!,
      resolveDeviceShowcaseSnapshot(
        { source: 'smart_device', device: { kind: 'light_strip', entityId: villaState.lightStrips[0]!.id } },
        compiledVilla,
        villaState
      )!,
    ];

    expect(snapshots.every(Boolean)).toBe(true);

    // Mount first device (air purifier)
    ctrl.setTarget(snapshots[0]);
    expect(createRendererSpy).toHaveBeenCalledTimes(1);
    expect(ctrl.getStats().rendererCount).toBe(1);
    expect(ctrl.getStats().switchCount).toBe(1);
    // #550 真透明舞台：零底色清屏 + 无场景背景
    expect(mockRenderer.setClearColor).toHaveBeenCalledWith(0x000000, 0);
    expect((ctrl as unknown as { scene: THREE.Scene }).scene.background).toBeNull();

    // Same-device active state toggle does NOT rebuild or increment switchCount
    ctrl.setTarget({ ...snapshots[0], active: !snapshots[0].active });
    expect(ctrl.getStats().switchCount).toBe(1);

    // Consecutive in-place switches across all remaining device & custom FX kinds
    for (let i = 1; i < snapshots.length; i++) {
      ctrl.setTarget(snapshots[i]);
      ctrl.step(0.016);
      ctrl.replayFx();
      ctrl.step(0.016);
    }

    const midStats = ctrl.getStats();
    expect(createRendererSpy).toHaveBeenCalledTimes(1);
    expect(midStats.rendererCount).toBe(1);
    expect(midStats.switchCount).toBe(snapshots.length);
    expect(midStats.disposedModelGeometries).toBeGreaterThan(0);
    expect(mockRenderer.render.mock.calls.length).toBeGreaterThan(snapshots.length);

    // Close modal -> full disposal including forceContextLoss() & DOM detachment
    ctrl.dispose();
    const afterStats = ctrl.getStats();
    expect(afterStats.disposed).toBe(true);
    expect(afterStats.rendererCount).toBe(0);
    expect(mockRenderer.dispose).toHaveBeenCalledTimes(1);
    expect(mockRenderer.forceContextLoss).toHaveBeenCalledTimes(1);
    expect(domElement.remove).toHaveBeenCalledTimes(1);
    expect(children.length).toBe(0);

    // Second dispose call is safely idempotent
    ctrl.dispose();
    expect(mockRenderer.dispose).toHaveBeenCalledTimes(1);
    expect(mockRenderer.forceContextLoss).toHaveBeenCalledTimes(1);
  });

  it('styles the showcase as a frameless transparent corner hologram with day/night legibility guardrails (#550)', () => {
    const cssPath = path.resolve(process.cwd(), 'src/viewer/deviceShowcase.css');
    const css = fs.readFileSync(cssPath, 'utf8');
    const cardRule = css.slice(css.indexOf('.dsm-card {'), css.indexOf('}', css.indexOf('.dsm-card {')));

    // 容器彻底去卡片：透明底、无描边、无方框阴影，不再整体磨砂成一张玻璃卡
    expect(cardRule).toContain('background: transparent;');
    expect(cardRule).toContain('border: none;');
    expect(cardRule).toContain('box-shadow: none;');
    expect(cardRule).not.toContain('backdrop-filter');
    expect(cardRule).not.toContain('border-radius');
    expect(css).not.toContain('mask-composite: exclude');
    expect(css).not.toContain('saturate(165%)');

    // 靠右下角锚定（避开顶栏与底部控制条），首页 hero 改为右侧边缘，不再停在左上 254/68
    expect(cardRule).toContain('right: var(--dsm-right);');
    expect(cardRule).toContain('bottom: var(--dsm-bottom);');
    expect(cardRule).toContain('--dsm-top-inset: 104px;');
    expect(cardRule).toContain('max-height: calc(100dvh - var(--dsm-top-inset) - var(--dsm-bottom));');
    expect(css).toContain('.embed-hero .dsm-card {\n  --dsm-top-inset: 112px;');
    expect(css).not.toContain('left: 254px;');

    // 画布径向羽化，任何缩放都不露出矩形边界；文字靠字影光晕 + 羽化柔焦保证双主题可读
    expect(css).toMatch(/\.dsm-canvas-host \{[^}]*mask-image: radial-gradient\(closest-side/);
    expect(css).toContain('text-shadow: var(--halo);');
    expect(css).toMatch(/\.dsm-header::before,\n\.dsm-footer::before \{[^}]*mask-image: radial-gradient\(farthest-side/);
    expect(css).toContain('.theme-sunny .dsm-card');
    expect(css).toContain('.theme-mist .dsm-card');
    expect(css).toContain('@supports not ((backdrop-filter: blur(1px))');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');

    // 手机端贴底角落条：零横向溢出，最高 38vh
    expect(css).toContain('max-height: 38vh;');
    expect(css).toContain("grid-template-areas: 'head head' 'foot stage';");
  });

  it('replaces the solid cylinder pedestal with a holographic projection base that follows day/night palettes (#550)', () => {
    const controllerSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/viewer/deviceShowcaseController.ts'), 'utf8');
    expect(controllerSrc).not.toContain('CylinderGeometry');
    expect(controllerSrc).toContain('setClearColor(0x000000, 0)');
    expect(controllerSrc).toContain('this.scene.background = null');

    const { host, mockRenderer } = createMockHostAndRenderer();
    const ctrl = new DeviceShowcaseStageController(host, {
      createRenderer: () => mockRenderer as unknown as THREE.WebGLRenderer,
      disableRaf: true,
      holoPalette: 'day',
    });
    const scene = (ctrl as unknown as { scene: THREE.Scene }).scene;
    const holoRoot = scene.getObjectByName('showcase_holo_pedestal');
    expect(holoRoot).toBeDefined();
    for (const name of ['showcase_holo_disc', 'showcase_holo_beam', 'showcase_holo_scan_ring', 'showcase_holo_contact_shadow']) {
      expect(holoRoot!.getObjectByName(name)).toBeDefined();
    }
    let cylinders = 0;
    scene.traverse((obj) => {
      if ((obj as THREE.Mesh).geometry instanceof THREE.CylinderGeometry) cylinders += 1;
    });
    expect(cylinders).toBe(0);
    expect(ctrl.getStats().holoPalette).toBe('day');
    ctrl.setHoloPalette('night');
    expect(ctrl.getStats().holoPalette).toBe('night');
    ctrl.dispose();
    expect(holoRoot!.children.length).toBe(0);

    // 扫描环：触发后自底向上掠过并淡出，夜间冰青 / 日间暖铜金
    const holo = createShowcaseHoloPedestal('night');
    const ring = holo.root.getObjectByName('showcase_holo_scan_ring') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    holo.scan();
    holo.update(1.2, 1.2);
    expect(ring.position.y).toBeGreaterThan(0.5);
    expect(ring.material.opacity).toBeGreaterThan(0.3);
    expect(ring.material.color.getHex()).toBe(HOLO_PALETTES.night.primary);
    holo.update(1.3, 2.5);
    expect(ring.material.opacity).toBeCloseTo(0, 6);
    holo.setPalette('day');
    expect(ring.material.color.getHex()).toBe(HOLO_PALETTES.day.primary);
    holo.setFootprint(1.1);
    expect(holo.root.scale.x).toBeCloseTo(1.1);
    holo.dispose();
  });

  it('keeps the floating hologram below the top bar while dragging and resolves the palette from the theme (#550)', () => {
    expect(clampShowcaseDragPosition(400, -40, 300, 420, 1440, 900, 10, 104)).toEqual({ x: 400, y: 104 });
    expect(clampShowcaseDragPosition(400, 30, 300, 420, 1440, 900, 10, 112)).toEqual({ x: 400, y: 112 });
    expect(clampShowcaseDragPosition(2000, 2000, 300, 420, 1440, 900, 10, 104)).toEqual({ x: 1130, y: 470 });
    // 视口过矮时仍以顶栏限位为准，关闭按钮永远可见
    expect(clampShowcaseDragPosition(0, 0, 300, 700, 1024, 600, 10, 104)).toEqual({ x: 10, y: 104 });

    expect(resolveShowcaseHoloPalette('app-shell theme-sunny weather-clear')).toBe('day');
    expect(resolveShowcaseHoloPalette('app-shell theme-mist weather-rain embed-hero')).toBe('day');
    expect(resolveShowcaseHoloPalette('app-shell theme-night weather-clear')).toBe('night');
    expect(resolveShowcaseHoloPalette('app-shell theme-sunset weather-clear')).toBe('night');
    expect(resolveShowcaseHoloPalette('')).toBe('night');

    const modalSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/viewer/DeviceShowcaseModal.tsx'), 'utf8');
    expect(modalSrc).toContain('data-slot="device-showcase-modal"');
    expect(modalSrc).toContain('data-role="showcase-stage"');
    expect(modalSrc).toContain('data-surface="hologram"');
    expect(modalSrc).toContain("e.key === 'Escape'");
    expect(modalSrc).toContain('onDoubleClick={() => setDragPos(null)}');

    // #560: 彻底移除开关/重播动效按钮与滑块控制组件
    expect(modalSrc).not.toContain('showcase-toggle');
    expect(modalSrc).not.toContain('showcase-replay');
    expect(modalSrc).not.toContain('重播动效');
    expect(modalSrc).not.toContain('ShowcaseAdjustments');
    expect(modalSrc).not.toContain('dsm-actions');

    const cssSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/viewer/deviceShowcase.css'), 'utf8');
    expect(cssSrc).not.toContain('.dsm-actions');
    expect(cssSrc).not.toContain('.dsm-adjust');
    expect(cssSrc).not.toContain('.dsm-btn-primary');
  });

  it('renders only the actual product item below the hologram stage with zero control buttons in both demo and eeveePoint modes (#560)', () => {
    const engine110 = new FloorPlanStudioEngine({ initialPlan: REFERENCE_RESIDENCE_PLAN, initialScene: 'home' });
    const engine180 = new FloorPlanStudioEngine({ initialPlan: VILLA_GARAGE_RESIDENCE_PLAN, initialScene: 'home' });
    try {
      const { compiled: compiled110, smartState: state110 } = engine110.getSnapshot();
      const { compiled: compiled180, smartState: state180 } = engine180.getSnapshot();

      // 1. 官网样板模式（无 eeveePoint）：仅关闭按钮 + 下方真实产品条目，零开关/重播/滑块，零金额泄露，零假品牌
      const demoTargets = [
        resolveDeviceShowcaseSnapshot({ source: 'item', itemId: 'mep_dining_wifi_ap' }, compiled110, state110)!,
        resolveDeviceShowcaseSnapshot({ source: 'item', itemId: 'living_air_purifier' }, compiled110, state110)!,
        resolveDeviceShowcaseSnapshot({ source: 'item', itemId: 'ev_charger_1' }, compiled180, state180)!,
      ];
      for (const snap of demoTargets) {
        expect(snap.productEntry.categoryZh.length).toBeGreaterThan(0);
        expect(snap.productEntry.specSummaryZh.length).toBeGreaterThan(0);
        expect(snap.productEntry.specs.length).toBeGreaterThan(0);

        const html = renderToStaticMarkup(
          React.createElement(DeviceShowcaseModal, {
            snapshot: snap,
            onClose: () => {},
          })
        );
        expect(html).toContain('data-slot="showcase-product-item"');
        expect(html).toContain('data-product-mode="demo"');
        expect(html).toContain(snap.productEntry.categoryZh);
        expect(html).toContain(snap.productEntry.specSummaryZh);
        // 仅含关闭按钮，无开关/重播/滑块/调节按钮
        expect(html.match(/<button\b/g)).toHaveLength(1);
        expect(html).toContain('data-action="showcase-close"');
        expect(html).not.toContain('showcase-toggle');
        expect(html).not.toContain('showcase-replay');
        expect(html).not.toContain('重播动效');
        expect(html).not.toContain('<input');
        // 首页零金额泄露 & 零假品牌红线
        expect(html).not.toContain('¥');
        expect(html).not.toContain('待报价');
        expect(html).not.toContain('巴慕达');
      }
      // 110㎡ 吸顶 AP 派生真实覆盖半径与 mm 尺寸
      expect(demoTargets[0].productEntry.specs.some((s) => s.value.includes('5.2 m'))).toBe(true);
      expect(demoTargets[0].productEntry.specs.some((s) => s.value.includes('mm'))).toBe(true);
      // 180㎡ 充电桩派生真实 11kW 参数
      expect(demoTargets[2].productEntry.specSummaryZh).toContain('11kW');

      // 2. 真实项目工作台模式（有 eeveePoint + 定位入口）：展示绑定商品条目 + 极细文字行入口，无操控按钮
      const pricedPoint: EeveeCompiledPointMeta = {
        pointId: 'pt_ap_1',
        pointCode: 'AP-01',
        deviceType: 'ceiling-ap',
        deviceLabel: '吸顶 Wi-Fi AP',
        categoryName: '全屋网络',
        roomId: 'dining_room',
        roomName: '餐厅',
        xMm: 6500,
        yMm: 5400,
        itemId: 'mep_dining_wifi_ap',
        smartKind: 'network',
        productId: 'prod_ap_01',
        productName: 'TP-LINK AX5400 吸顶无线 AP',
        productModel: 'TL-XAP5400GC',
        brandName: 'TP-LINK',
        productImageUrl: 'https://cdn.example.com/ap5400.png',
        unitPrice: 899,
        quoteId: 'q_1',
        quoteItemId: 'qi_1',
        quoteQty: 3,
      };
      const eeveeSnap = resolveDeviceShowcaseSnapshot(
        { source: 'item', itemId: 'mep_dining_wifi_ap' },
        compiled110,
        state110,
        { eeveePoint: pricedPoint }
      )!;
      const workbenchHtml = renderToStaticMarkup(
        React.createElement(DeviceShowcaseModal, {
          snapshot: eeveeSnap,
          eeveePoint: pricedPoint,
          onOpenQuoteItem: () => {},
          onJumpTo2dPoint: () => {},
          onClose: () => {},
        })
      );
      expect(workbenchHtml).toContain('data-slot="showcase-eevee-meta"');
      expect(workbenchHtml).toContain('data-product-mode="eevee"');
      expect(workbenchHtml).toContain('TP-LINK');
      expect(workbenchHtml).toContain('TL-XAP5400GC');
      expect(workbenchHtml).toContain('¥899');
      expect(workbenchHtml).toContain('3 件');
      expect(workbenchHtml).toContain('data-action="showcase-open-quote"');
      expect(workbenchHtml).toContain('data-action="showcase-jump-2d-point"');
      expect(workbenchHtml).not.toContain('showcase-toggle');
      expect(workbenchHtml).not.toContain('showcase-replay');
      expect(workbenchHtml).not.toContain('<input');

      // 3. 业主分享只读模式（有 eeveePoint 但不传定位回调）：展示产品条目（含待报价态），不显示跳转入口
      const pendingPoint: EeveeCompiledPointMeta = {
        ...pricedPoint,
        productModel: null,
        unitPrice: null,
        quoteQty: null,
        stripLengthMm: 4600,
      };
      const shareHtml = renderToStaticMarkup(
        React.createElement(DeviceShowcaseModal, {
          snapshot: eeveeSnap,
          eeveePoint: pendingPoint,
          onClose: () => {},
        })
      );
      expect(shareHtml).toContain('data-slot="showcase-eevee-meta"');
      expect(shareHtml).toContain('AP-01');
      expect(shareHtml).toContain('待报价');
      expect(shareHtml).toContain('4.60 m');
      expect(shareHtml).not.toContain('data-action="showcase-open-quote"');
      expect(shareHtml).not.toContain('data-action="showcase-jump-2d-point"');
      expect(shareHtml.match(/<button\b/g)).toHaveLength(1);
    } finally {
      engine110.dispose();
      engine180.dispose();
    }
  });
});
