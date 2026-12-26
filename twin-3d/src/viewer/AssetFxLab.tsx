import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Eye, Maximize2, MousePointerClick, Power, PowerOff, Target, Zap } from 'lucide-react';
import {
  createPoweredAssetFxRig,
  POWERED_ASSET_FX_MAP,
  POWERED_FX_CATEGORIES,
  type PoweredAssetFxRig,
} from '../assets/poweredEffects';
import { AssetLabGallery } from '../assets/assetLabGallery';
import { createCooktop, mountLabModel } from '../assets/assetLabModel';
import { buildLabSlots, showcaseFrame, studioBackdrop, type LabShowcaseSlot, type ShowcaseEntry } from '../assets/assetLabFraming';
import { createWhiteModelMaterials } from '../core/materials';
import './assetFxLab.css';

const LAB_SHOWCASE_ORDER: ShowcaseEntry[] = [
  { assetId: 'ac_wall_indoor', categoryId: 'hvac_ac', mountY: 1.35, scaleFactor: 1.15 },
  { assetId: 'air_purifier', categoryId: 'air_purifier', mountY: 0.04, scaleFactor: 1.35 },
  { assetId: 'range_hood', categoryId: 'range_hood', mountY: 1.15, scaleFactor: 1.05 },
  { assetId: 'washer_dryer', categoryId: 'washer_dryer', mountY: 0.06, scaleFactor: 1.15 },
  { assetId: 'fridge_double', categoryId: 'fridge', mountY: 0.04, scaleFactor: 0.78 },
  { assetId: 'tv_wall', categoryId: 'tv_media', mountY: 0.52, scaleFactor: 0.92 },
  { assetId: 'curtain_motor', categoryId: 'curtain', mountY: 1.38, scaleFactor: 1.2 },
  { assetId: 'smart_lock_hardware', categoryId: 'lock_door', mountY: 0.06, scaleFactor: 0.74 },
  { assetId: 'switch_quad', categoryId: 'smart_switch', mountY: 0.78, scaleFactor: 2.6 },
  { assetId: 'smart_panel_10', categoryId: 'smart_panel', mountY: 0.78, scaleFactor: 2.1 },
  { assetId: 'smart_panel_4', categoryId: 'smart_panel', mountY: 0.78, scaleFactor: 2.6 },
  { assetId: 'smart_speaker', categoryId: 'smart_panel', mountY: 0.06, scaleFactor: 2.2 },
  { assetId: 'toilet_standard', categoryId: 'smart_bath', mountY: 0.06, scaleFactor: 1.15 },
  { assetId: 'shower_set', categoryId: 'smart_bath', mountY: 0.12, scaleFactor: 0.85 },
  { assetId: 'wifi_ac_router', categoryId: 'network_sensor_light', mountY: 0.26, scaleFactor: 1.9 },
  { assetId: 'spotlight_fixture', categoryId: 'network_sensor_light', mountY: 1.314, scaleFactor: 2.4 },
  { assetId: 'car_sedan', categoryId: 'ev_vehicle', mountY: 0.06, scaleFactor: 0.42, plinthKind: 'wide', focusDistance: 2.85 },
  { assetId: 'garage_door', categoryId: 'garage_door', mountY: 0.06, scaleFactor: 0.52, plinthKind: 'wide', focusDistance: 2.75 },
  { assetId: 'ev_charger_wallbox', categoryId: 'ev_charger', mountY: 0.82, scaleFactor: 2.1, plinthKind: 'round', focusDistance: 2.25 },
  { assetId: 'swimming_pool', categoryId: 'swimming_pool', mountY: 0.06, scaleFactor: 0.48, plinthKind: 'wide', focusDistance: 2.8 },
];

const TOTAL_POWERED_ASSET_COUNT = Object.keys(POWERED_ASSET_FX_MAP).length;
const CYAN_RIM_CATS = new Set(['hvac_ac', 'air_purifier', 'fridge', 'curtain', 'ev_charger', 'ev_vehicle']);

export interface AssetFxLabProps {
  onExitLab: () => void;
}

export const AssetFxLab: React.FC<AssetFxLabProps> = ({ onExitLab }) => {
  const slots = useMemo(() => buildLabSlots(LAB_SHOWCASE_ORDER), []);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const hoverTipRef = useRef<HTMLDivElement | null>(null);

  const [selectedSlotId, setSelectedSlotId] = useState<string>(slots[0]?.slotId ?? '');
  const [selectedFxSlotId, setSelectedFxSlotId] = useState<string | null>(null);
  const [activeMap, setActiveMap] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(slots.map((s) => [s.slotId, true])),
  );
  const [acMode, setAcMode] = useState<'cool' | 'heat' | 'fan'>('cool');
  const [purifierMode, setPurifierMode] = useState<'auto' | 'boost'>('auto');
  const [lockedHoverSlotId, setLockedHoverSlotId] = useState<string | null>(null);
  const [toastText, setToastText] = useState(
    `资产库 ${POWERED_FX_CATEGORIES.length} 大类 / ${TOTAL_POWERED_ASSET_COUNT} 款智控模型五态展台就绪 · 悬停 / 选中 / 点击脉冲 / 0.4s 渐进启动 / 待机`,
  );

  const focusedCell = useRef<string | null>(null);
  const rigsRef = useRef<Map<string, PoweredAssetFxRig>>(new Map());
  const camFlyRef = useRef({
    active: false,
    startPos: new THREE.Vector3(),
    startTarget: new THREE.Vector3(),
    endPos: new THREE.Vector3(),
    endTarget: new THREE.Vector3(),
    startMs: 0,
    durationMs: 680,
  });
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const activeMapRef = useRef(activeMap);
  activeMapRef.current = activeMap;
  const lockedHoverRef = useRef(lockedHoverSlotId);
  lockedHoverRef.current = lockedHoverSlotId;
  const selectedFxRef = useRef(selectedFxSlotId);
  selectedFxRef.current = selectedFxSlotId;

  const flyCameraTo = useCallback((pos: THREE.Vector3, target: THREE.Vector3, durationMs = 680) => {
    const [cam, ctrl] = [cameraRef.current, controlsRef.current];
    if (!cam || !ctrl) return;
    camFlyRef.current = {
      active: true,
      startPos: cam.position.clone(),
      startTarget: ctrl.target.clone(),
      endPos: pos.clone(),
      endTarget: target.clone(),
      startMs: performance.now(),
      durationMs,
    };
  }, []);

  const syncSelectedOverlay = useCallback((slotId: string | null) => {
    setSelectedFxSlotId(slotId);
    for (const [id, rig] of rigsRef.current.entries()) rig.setSelected(id === slotId);
  }, []);

  const handleOverview = useCallback(() => {
    focusedCell.current = null;
    setLockedHoverSlotId(null);
    for (const rig of rigsRef.current.values()) rig.setHovered(false);
    syncSelectedOverlay(null);
    flyCameraTo(new THREE.Vector3(0, 12.6, 18.2), new THREE.Vector3(0, 0.2, 1.35), 720);
    setToastText(`全景俯瞰 · 展示全部 ${POWERED_FX_CATEGORIES.length} 大类 ${slots.length} 件核心智控展位`);
  }, [flyCameraTo, slots.length, syncSelectedOverlay]);

  const handleFocusSlot = useCallback(
    (slot: LabShowcaseSlot, triggerPulse = false) => {
      setSelectedSlotId(slot.slotId);
      syncSelectedOverlay(slot.slotId);
      setToastText(`${slot.asset.nameZh} · 拖动旋转 · 滚轮或双指缩放`);
      focusedCell.current = slot.slotId;
      const { position, target } = showcaseFrame(slot, cameraRef.current?.aspect ?? 1);
      flyCameraTo(position, target, 640);
      if (triggerPulse) rigsRef.current.get(slot.slotId)?.triggerClickPulse();
    },
    [flyCameraTo, syncSelectedOverlay],
  );

  const handleSetSlotRunning = useCallback(
    (slotId: string, next: boolean) => {
      const slot = slots.find((s) => s.slotId === slotId);
      if (!slot) return;
      setActiveMap((prev) => ({ ...prev, [slotId]: next }));
      const rig = rigsRef.current.get(slotId);
      if (rig) {
        if (next) rig.triggerClickPulse();
        rig.setActive(next);
      }
      const spec = slot.asset.poweredFx;
      setToastText(
        `${slot.asset.nameZh}：${next ? `0.4s 渐进启动 → ${spec?.runningLabelZh ?? '运行中'}` : `平滑衰减 → ${spec?.standbyLabelZh ?? '已待机'}`}`,
      );
    },
    [slots],
  );

  const handleToggleSlotActive = useCallback(
    (slotId: string) => handleSetSlotRunning(slotId, !activeMapRef.current[slotId]),
    [handleSetSlotRunning],
  );

  const handleSetSlotIdle = useCallback(
    (slotId: string) => {
      const slot = slots.find((s) => s.slotId === slotId);
      if (!slot) return;
      if (lockedHoverRef.current === slotId) setLockedHoverSlotId(null);
      if (selectedFxRef.current === slotId) setSelectedFxSlotId(null);
      setActiveMap((prev) => ({ ...prev, [slotId]: false }));
      const rig = rigsRef.current.get(slotId);
      if (rig) {
        rig.setHovered(false);
        rig.setSelected(false);
        rig.setActive(false);
      }
      setToastText(`${slot.asset.nameZh} · 已切回待机（平滑衰减归零、零残留）`);
    },
    [slots],
  );

  const handleTriggerClickFx = useCallback(
    (slotId: string) => {
      const slot = slots.find((s) => s.slotId === slotId);
      if (!slot) return;
      rigsRef.current.get(slotId)?.triggerClickPulse();
      setToastText(`${slot.asset.nameZh} · 点击反馈脉冲波纹 + 模型物理响应`);
    },
    [slots],
  );

  const handleToggleHoverLock = useCallback(
    (slotId: string) => {
      const slot = slots.find((s) => s.slotId === slotId);
      if (!slot) return;
      const next = lockedHoverRef.current === slotId ? null : slotId;
      lockedHoverRef.current = next;
      setLockedHoverSlotId(next);
      for (const [id, rig] of rigsRef.current.entries()) rig.setHovered(id === next);
      setToastText(next ? `${slot.asset.nameZh} · 悬停贴合模型底座轻泛光已锁定预览` : `${slot.asset.nameZh} · 悬停预览已关闭（零残留）`);
    },
    [slots],
  );

  const handleToggleSelectedLock = useCallback(
    (slotId: string) => {
      const slot = slots.find((s) => s.slotId === slotId);
      if (!slot) return;
      const next = selectedFxRef.current === slotId ? null : slotId;
      syncSelectedOverlay(next);
      setToastText(next ? `${slot.asset.nameZh} · 选中精雕微光底环 + 锚点聚焦呼吸环已激活` : `${slot.asset.nameZh} · 选中底环已关闭`);
    },
    [slots, syncSelectedOverlay],
  );

  const handleSetAllActive = useCallback(
    (on: boolean) => {
      const next: Record<string, boolean> = {};
      for (const s of slots) {
        next[s.slotId] = on;
        const rig = rigsRef.current.get(s.slotId);
        if (rig) {
          rig.setActive(on);
          if (on) rig.triggerClickPulse();
        }
      }
      setActiveMap(next);
      setToastText(
        on
          ? `已一键启动全部 ${POWERED_FX_CATEGORIES.length} 大类智控资产（0.4s 渐进拉起）`
          : `已切换全部 ${POWERED_FX_CATEGORIES.length} 大类资产为待机（平滑衰减归零）`,
      );
    },
    [slots],
  );

  useEffect(() => {
    for (const s of slots) {
      if (s.categoryId === 'hvac_ac' || s.categoryId === 'air_purifier') {
        rigsRef.current.get(s.slotId)?.setActive(Boolean(activeMapRef.current[s.slotId]), {
          mode: s.categoryId === 'hvac_ac' ? acMode : purifierMode,
        });
      }
    }
  }, [acMode, purifierMode, slots]);

  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    const scene = new THREE.Scene();
    const overviewBackground = new THREE.Color(0x070a12);
    scene.background = overviewBackground;
    const backdrop = studioBackdrop();

    const [width, height] = [host.clientWidth || 1200, host.clientHeight || 800];
    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 140);
    camera.position.set(0, 12.6, 18.2);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    host.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRt = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envRt.texture;
    scene.environmentIntensity = 0.48;
    roomEnv.dispose();
    pmrem.dispose();

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.2, 1.35);
    Object.assign(controls, { enableDamping: true, dampingFactor: 0.08, maxPolarAngle: Math.PI * 0.48, minDistance: 0.16, maxDistance: 30 });
    controls.update();
    controlsRef.current = controls;

    const keyLight = new THREE.DirectionalLight(0xf8fafc, 1.4);
    keyLight.position.set(8.5, 14.5, 10.0);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    Object.assign(keyLight.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11 });
    keyLight.shadow.bias = -0.0005;
    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.68);
    rimLight.position.set(-9.5, 6.5, -8.5);
    scene.add(new THREE.HemisphereLight(0xdbeafe, 0x0f172a, 0.56), keyLight, rimLight);

    const floorGeo = new THREE.PlaneGeometry(42, 42).rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshStandardMaterial({ color: 0x0c101b, roughness: 0.68, metalness: 0.18 });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.receiveShadow = true;
    const grid = new THREE.GridHelper(36, 36, 0x1e293b, 0x131a29);
    grid.position.y = 0.003;
    scene.add(floorMesh, grid);

    const materials = createWhiteModelMaterials('night');
    materials.setTranslucentMode(false);
    const unmountModels: (() => void)[] = [];
    const pickables: THREE.Object3D[] = [];
    const exhibits = new Map<string, THREE.Group>();
    const pedestalGeo = new THREE.CylinderGeometry(0.88, 0.94, 0.06, 36);
    const pedestalRimGeo = new THREE.TorusGeometry(0.91, 0.009, 8, 40).rotateX(Math.PI / 2);
    const widePedestalGeo = new THREE.BoxGeometry(2.35, 0.06, 2.35);
    const wideRimSrcGeo = new THREE.BoxGeometry(2.37, 0.012, 2.37);
    const wideRimGeo = new THREE.EdgesGeometry(wideRimSrcGeo);
    wideRimSrcGeo.dispose();
    const backWallGeo = new THREE.BoxGeometry(1.52, 1.85, 0.05);
    const trackedGeos: THREE.BufferGeometry[] = [floorGeo, pedestalGeo, pedestalRimGeo, widePedestalGeo, wideRimGeo, backWallGeo];
    const sharedHitMat = new THREE.MeshBasicMaterial({ visible: false });
    const pedestalMat = new THREE.MeshStandardMaterial({ color: 0x151b2a, roughness: 0.42, metalness: 0.35 });
    const backWallMat = new THREE.MeshStandardMaterial({ color: 0x182032, roughness: 0.72, metalness: 0.12, transparent: true, opacity: 0.52 });
    const trackedMats: THREE.Material[] = [floorMat, sharedHitMat, pedestalMat, backWallMat];
    const rigs = new Map<string, PoweredAssetFxRig>();

    for (const slot of slots) {
      const cellGroup = new THREE.Group();
      cellGroup.position.set(slot.worldX, 0, slot.worldZ);
      cellGroup.userData = { labSlotId: slot.slotId };
      scene.add(cellGroup);
      exhibits.set(slot.slotId, cellGroup);
      if (slot.asset.id === 'range_hood') {
        const slab = createCooktop();
        trackedGeos.push(slab.geometry);
        trackedMats.push(slab.material);
        cellGroup.add(slab);
      }

      const accentHex = slot.asset.poweredFx?.accentColor ?? 0x38bdf8;
      const ped = new THREE.Mesh(slot.plinthKind === 'wide' ? widePedestalGeo : pedestalGeo, pedestalMat);
      ped.position.y = 0.03;
      ped.receiveShadow = ped.castShadow = true;
      cellGroup.add(ped);
      if (slot.plinthKind === 'wide') {
        const wideRimMat = new THREE.LineBasicMaterial({
          color: slot.asset.id === 'car_sedan' ? 0x8da4ba : accentHex,
          transparent: true,
          opacity: slot.asset.id === 'car_sedan' ? 0.24 : 0.42,
        });
        trackedMats.push(wideRimMat);
        const wideRim = new THREE.LineSegments(wideRimGeo, wideRimMat);
        wideRim.position.y = 0.064;
        cellGroup.add(wideRim);
      } else {
        const rimMat = new THREE.MeshBasicMaterial({ color: accentHex, transparent: true, opacity: 0.55 });
        trackedMats.push(rimMat);
        const rim = new THREE.Mesh(pedestalRimGeo, rimMat);
        rim.position.y = 0.062;
        cellGroup.add(rim);
      }

      if (slot.asset.mountType === 'wall' || slot.asset.mountType === 'ceiling') {
        const wall = new THREE.Mesh(backWallGeo, backWallMat);
        wall.position.set(0, 0.96, -0.32);
        wall.receiveShadow = true;
        cellGroup.add(wall);
      }

      const mountGroup = new THREE.Group();
      mountGroup.position.set(0, slot.mountY, slot.asset.mountType === 'wall' ? -0.28 : 0);
      mountGroup.scale.setScalar(slot.scaleFactor);
      mountGroup.userData = { labSlotId: slot.slotId };
      cellGroup.add(mountGroup);

      const modelHost = new THREE.Group();
      modelHost.userData = { labSlotId: slot.slotId };
      mountGroup.add(modelHost);
      unmountModels.push(mountLabModel(modelHost, slot.asset, materials));

      modelHost.updateWorldMatrix(true, true);
      const hitBox = new THREE.Box3().setFromObject(modelHost);
      const hitSize = hitBox.getSize(new THREE.Vector3());
      const hitCenter = hitBox.getCenter(new THREE.Vector3());
      const hitGeo = new THREE.BoxGeometry(
        Math.max(0.28, hitSize.x / slot.scaleFactor + 0.08),
        Math.max(0.28, hitSize.y / slot.scaleFactor + 0.08),
        Math.max(0.24, hitSize.z / slot.scaleFactor + 0.08),
      );
      trackedGeos.push(hitGeo);
      const hitMesh = new THREE.Mesh(hitGeo, sharedHitMat);
      hitMesh.position.copy(mountGroup.worldToLocal(hitCenter.clone()));
      hitMesh.userData = { labSlotId: slot.slotId };
      mountGroup.add(hitMesh);
      pickables.push(mountGroup);

      const rig = createPoweredAssetFxRig(slot.asset, slot.asset.defaultSize, {
        bounceTarget: modelHost,
        showcaseContext: slot.asset.id !== 'smart_lock_hardware',
        receiverY: slot.categoryId === 'smart_bath' ? (0.06 - slot.mountY) / slot.scaleFactor : undefined,
      });
      rig.setActive(Boolean(activeMapRef.current[slot.slotId]), { mode: slot.categoryId === 'hvac_ac' ? 'cool' : 'auto', immediate: true });
      mountGroup.add(rig.root);
      rigs.set(slot.slotId, rig);
    }
    rigsRef.current = rigs;

    const raycaster = new THREE.Raycaster();
    const downPos = new THREE.Vector2();
    const pointerNdc = new THREE.Vector2();
    let dragging = false;
    let hoveredSlotId: string | null = null;

    const findSlotId = (clientX: number, clientY: number): string | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      pointerNdc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(pointerNdc, camera);
      for (const h of raycaster.intersectObjects(pickables.filter((i) => i.parent?.visible), true)) {
        for (let cur: THREE.Object3D | null = h.object; cur; cur = cur.parent) {
          if (typeof cur.userData?.labSlotId === 'string') return cur.userData.labSlotId as string;
        }
      }
      return null;
    };

    const hideTip = () => {
      if (hoverTipRef.current) Object.assign(hoverTipRef.current.style, { opacity: '0', visibility: 'hidden' });
    };

    const showTip = (clientX: number, clientY: number, slot: LabShowcaseSlot) => {
      const tip = hoverTipRef.current;
      if (!tip) return;
      const rect = host.getBoundingClientRect();
      const x = Math.max(12, Math.min(rect.width - 220, clientX - rect.left + 16));
      const y = Math.max(12, Math.min(rect.height - 64, clientY - rect.top - 48));
      const tNode = tip.querySelector('[data-role="title"]');
      const hNode = tip.querySelector('[data-role="hint"]');
      if (tNode) tNode.textContent = `${slot.asset.nameZh} · ${slot.categoryTitle}`;
      if (hNode) hNode.textContent = slot.asset.poweredFx?.actionHintZh ?? '点击触发五态特效与切换运行';
      Object.assign(tip.style, { transform: `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`, visibility: 'visible', opacity: '1' });
    };

    const onPointerDown = (e: PointerEvent) => { downPos.set(e.clientX, e.clientY); dragging = true; camFlyRef.current.active = false; hideTip(); };
    const onPointerMove = (e: PointerEvent) => {
      if (dragging) { renderer.domElement.style.cursor = 'grabbing'; return; }
      const nextId = findSlotId(e.clientX, e.clientY);
      renderer.domElement.style.cursor = nextId ? 'pointer' : 'grab';
      if (nextId !== hoveredSlotId) {
        if (hoveredSlotId && hoveredSlotId !== lockedHoverRef.current) rigs.get(hoveredSlotId)?.setHovered(false);
        hoveredSlotId = nextId;
        if (hoveredSlotId) rigs.get(hoveredSlotId)?.setHovered(true);
      }
      const slot = hoveredSlotId ? slots.find((s) => s.slotId === hoveredSlotId) : null;
      if (slot) showTip(e.clientX, e.clientY, slot);
      else hideTip();
    };
    const onPointerLeave = () => {
      if (hoveredSlotId && hoveredSlotId !== lockedHoverRef.current) rigs.get(hoveredSlotId)?.setHovered(false);
      hoveredSlotId = null;
      hideTip();
    };
    const onPointerUp = (e: PointerEvent) => {
      dragging = false;
      renderer.domElement.style.cursor = 'grab';
      if (e.button !== 0 || Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 6) return;
      const hitId = findSlotId(e.clientX, e.clientY);
      const slot = hitId ? slots.find((s) => s.slotId === hitId) : null;
      if (!slot) return;
      setSelectedSlotId(slot.slotId);
      syncSelectedOverlay(slot.slotId);
      handleToggleSlotActive(slot.slotId);
    };

    renderer.domElement.style.cursor = 'grab';
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);

    const resizeObs = new ResizeObserver(() => {
      const [w, h] = [host.clientWidth, host.clientHeight];
      if (w <= 0 || h <= 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObs.observe(host);

    if (typeof window !== 'undefined') {
      const byAsset = (assetId: string) => slots.find((s) => s.asset.id === assetId);
      (window as unknown as Record<string, unknown>).__ASSET_FX_LAB__ = {
        slotCount: slots.length,
        categoryCount: POWERED_FX_CATEGORIES.length,
        totalAssetCount: TOTAL_POWERED_ASSET_COUNT,
        overview: () => handleOverview(),
        focusByAssetId: (assetId: string) => { const f = byAsset(assetId); if (f) handleFocusSlot(f, false); return Boolean(f); },
        setHoverByAssetId: (assetId: string | null) => {
          const f = assetId ? byAsset(assetId) : null;
          setLockedHoverSlotId(f?.slotId ?? null);
          for (const [id, rig] of rigs.entries()) rig.setHovered(Boolean(f && id === f.slotId));
        },
        setSelectedByAssetId: (assetId: string | null) => {
          const f = assetId ? byAsset(assetId) : null;
          syncSelectedOverlay(f?.slotId ?? null);
          if (f) setSelectedSlotId(f.slotId);
          return Boolean(f);
        },
        setActiveByAssetId: (assetId: string, active: boolean, mode?: 'cool' | 'heat' | 'fan' | 'auto' | 'boost') => {
          const f = byAsset(assetId);
          if (!f) return false;
          setActiveMap((prev) => ({ ...prev, [f.slotId]: active }));
          rigs.get(f.slotId)?.setActive(active, { mode });
          return true;
        },
        triggerClickByAssetId: (assetId: string) => { const f = byAsset(assetId); if (f) rigs.get(f.slotId)?.triggerClickPulse(); return Boolean(f); },
        getRigStateByAssetId: (assetId: string) => { const f = byAsset(assetId); return f ? (rigs.get(f.slotId)?.getState() ?? null) : null; },
        getRendererInfo: () => ({
          drawCalls: renderer.info.render.calls,
          triangles: renderer.info.render.triangles,
          geometries: renderer.info.memory.geometries,
          textures: renderer.info.memory.textures,
        }),
      };
    }

    let rafId = 0;
    const startMs = performance.now();
    let prevMs = startMs;
    let isolated: string | null = null;

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      if (!host.clientWidth || document.hidden) return;
      const now = performance.now();
      const dt = Math.max(0.001, (now - prevMs) / 1000);
      const elapsed = (now - startMs) / 1000;
      prevMs = now;

      if (camFlyRef.current.active) {
        const fly = camFlyRef.current;
        const rawT = Math.min(1, (now - fly.startMs) / Math.max(120, fly.durationMs));
        const eased = rawT < 0.5 ? 4 * rawT * rawT * rawT : 1 - Math.pow(-2 * rawT + 2, 3) / 2;
        camera.position.lerpVectors(fly.startPos, fly.endPos, eased);
        controls.target.lerpVectors(fly.startTarget, fly.endTarget, eased);
        if (rawT >= 1) fly.active = false;
      }
      controls.update();

      const focus = focusedCell.current;
      if (isolated !== focus) {
        isolated = focus;
        for (const [id, cell] of exhibits) cell.visible = !focus || id === focus;
        scene.background = focus ? backdrop : overviewBackground;
        floorMesh.visible = grid.visible = !focus;
        backWallMat.visible = !focus;
        const neutralRim = focus && !CYAN_RIM_CATS.has(rigs.get(focus)?.spec.category ?? '');
        rimLight.color.setHex(neutralRim ? 0xb7c4dc : 0x38bdf8);
        rimLight.intensity = neutralRim ? 0.38 : 0.68;
      }
      for (const rig of rigs.values()) rig.update(dt, elapsed);
      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      resizeObs.disconnect();
      if (typeof window !== 'undefined') delete (window as unknown as Record<string, unknown>).__ASSET_FX_LAB__;
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      controls.dispose();
      controlsRef.current = null;
      cameraRef.current = null;
      rigs.forEach((r) => r.dispose());
      rigs.clear();
      rigsRef.current = new Map();
      trackedGeos.forEach((g) => g.dispose());
      trackedMats.forEach((m) => m.dispose());
      unmountModels.forEach((fn) => fn());
      grid.dispose();
      backdrop.dispose();
      keyLight.shadow.dispose();
      envRt.dispose();
      materials.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === host) host.removeChild(renderer.domElement);
    };
  }, [handleFocusSlot, handleOverview, handleToggleSlotActive, slots, syncSelectedOverlay]);

  const selectedSlot = slots.find((s) => s.slotId === selectedSlotId) ?? slots[0];
  const selectedActive = selectedSlot ? Boolean(activeMap[selectedSlot.slotId]) : false;
  const selectedHoverLocked = selectedSlot ? lockedHoverSlotId === selectedSlot.slotId : false;
  const selectedRingActive = selectedSlot ? selectedFxSlotId === selectedSlot.slotId : false;
  const isSlotIdle = !selectedActive && !selectedHoverLocked && !selectedRingActive;
  const activeCount = Object.values(activeMap).filter(Boolean).length;

  return (
    <AssetLabGallery onExitLab={onExitLab} slotCount={slots.length}>
      <aside className="asset-lab-sidebar" aria-label="16 大类智控模型资产列表">
        <div className="asset-lab-header">
          <h1 className="asset-lab-title">资产库五态交互特效展台</h1>
          <p className="asset-lab-subtitle">
            {POWERED_FX_CATEGORIES.length} 大类 · {TOTAL_POWERED_ASSET_COUNT} 款资产 · 运行中 {activeCount}/{slots.length}
          </p>
          <div className="asset-lab-bulk-row">
            <button type="button" data-action="lab-all-on" className="asset-lab-btn primary" onClick={() => handleSetAllActive(true)}>
              <Power size={13} /><span>一键全开</span>
            </button>
            <button type="button" data-action="lab-all-off" className="asset-lab-btn" onClick={() => handleSetAllActive(false)}>
              <PowerOff size={13} /><span>全部待机</span>
            </button>
            <button type="button" data-action="lab-overview" className="asset-lab-btn" onClick={handleOverview} title="回到全景俯瞰">
              <Maximize2 size={13} /><span>全景</span>
            </button>
          </div>
        </div>

        <div className="asset-lab-list">
          {POWERED_FX_CATEGORIES.map((cat) => (
            <div key={cat.id} className="asset-lab-group">
              <div className="asset-lab-group-title">
                <span className="asset-lab-group-num">{String(cat.order).padStart(2, '0')}</span>
                <span>{cat.titleZh}</span>
              </div>
              <div className="asset-lab-group-items">
                {slots.filter((s) => s.categoryId === cat.id).map((slot) => {
                  const isOn = Boolean(activeMap[slot.slotId]);
                  return (
                    <button
                      key={slot.slotId}
                      type="button"
                      data-lab-asset={slot.asset.id}
                      className={`asset-lab-item ${slot.slotId === selectedSlotId ? 'selected' : ''}`}
                      onClick={() => handleFocusSlot(slot, true)}
                    >
                      <span className={`asset-lab-dot ${isOn ? 'on' : 'off'}`} />
                      <span className="asset-lab-item-name">{slot.asset.nameZh}</span>
                      <span className="asset-lab-item-state">{isOn ? '运行' : '待机'}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </aside>

      <main className="asset-lab-stage">
        <div ref={canvasHostRef} className="asset-lab-canvas" />
        <div ref={hoverTipRef} className="powered-hover-tip" role="tooltip" style={{ opacity: 0, visibility: 'hidden' }}>
          <span data-role="title" className="powered-hover-tip-title" />
          <span data-role="hint" className="powered-hover-tip-hint" />
        </div>
        <div className="asset-lab-toast" data-slot="lab-toast" role="status" aria-live="polite">
          <Zap size={13} /><span>{toastText}</span>
        </div>

        {selectedSlot && (
          <div className="asset-lab-inspector" data-slot="lab-inspector">
            <div className="asset-lab-inspector-info">
              <div className="asset-lab-inspector-head">
                <span className="asset-lab-inspector-cat">{selectedSlot.categoryTitle}</span>
                <strong>{selectedSlot.asset.nameZh}</strong>
              </div>
              <p className="asset-lab-inspector-desc">
                {selectedActive
                  ? (selectedSlot.asset.poweredFx?.runningLabelZh ?? '运行中')
                  : (selectedSlot.asset.poweredFx?.standbyLabelZh ?? '待机中')}
              </p>
            </div>

            <div className="asset-lab-inspector-actions" role="group" aria-label="模型五态一键点验">
              <button type="button" data-action="lab-test-hover" data-state-btn="hover" className={`asset-lab-btn ${selectedHoverLocked ? 'active' : ''}`} onClick={() => handleToggleHoverLock(selectedSlot.slotId)}>
                <Eye size={13} /><span>悬停</span>
              </button>
              <button type="button" data-action="lab-test-selected" data-state-btn="selected" className={`asset-lab-btn ${selectedRingActive ? 'active' : ''}`} onClick={() => handleToggleSelectedLock(selectedSlot.slotId)}>
                <Target size={13} /><span>选中</span>
              </button>
              <button type="button" data-action="lab-test-click" data-state-btn="click" className="asset-lab-btn" onClick={() => handleTriggerClickFx(selectedSlot.slotId)}>
                <MousePointerClick size={13} /><span>点击脉冲</span>
              </button>
              <button type="button" data-action="lab-toggle-active" data-state-btn="running" className={`asset-lab-btn ${selectedActive ? 'primary' : ''}`} onClick={() => handleSetSlotRunning(selectedSlot.slotId, true)}>
                <Power size={13} /><span>启动运行</span>
              </button>
              <button type="button" data-action="lab-state-idle" data-state-btn="idle" className={`asset-lab-btn ${isSlotIdle ? 'active' : ''}`} onClick={() => handleSetSlotIdle(selectedSlot.slotId)}>
                <PowerOff size={13} /><span>待机</span>
              </button>
              {selectedSlot.categoryId === 'air_purifier' && (
                <button type="button" data-action="lab-toggle-purifier-mode" className="asset-lab-btn" onClick={() => setPurifierMode((m) => (m === 'auto' ? 'boost' : 'auto'))}>
                  {purifierMode === 'auto' ? '切强劲净化' : '切自动净化'}
                </button>
              )}
              {selectedSlot.categoryId === 'hvac_ac' && (
                <button type="button" data-action="lab-toggle-ac-mode" className="asset-lab-btn" onClick={() => setAcMode((m) => (m === 'cool' ? 'heat' : m === 'heat' ? 'fan' : 'cool'))}>
                  <span>{acMode === 'cool' ? '切制热暖风' : acMode === 'heat' ? '切自然送风' : '切制冷蓝风'}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </main>
    </AssetLabGallery>
  );
};
