import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  ArrowLeft,
  Eye,
  Maximize2,
  MousePointerClick,
  Power,
  PowerOff,
  Sparkles,
  Target,
  Zap,
} from 'lucide-react';
import {
  createPoweredAssetFxRig,
  POWERED_ASSET_FX_MAP,
  POWERED_FX_CATEGORIES,
  type PoweredAssetFxRig,
} from '../assets/poweredEffects';
import { getAssetDefinition } from '../assets/registry';
import { GLB_ASSET_OVERRIDES, loadNormalizedGlbAsset } from '../core/glbAdapter';
import { createWhiteModelMaterials } from '../core/materials';
import type { AssetDefinition, PoweredFxCategoryId } from '../core/types';
import './assetFxLab.css';

interface LabShowcaseSlot {
  slotId: string;
  asset: AssetDefinition;
  categoryId: PoweredFxCategoryId;
  categoryOrder: number;
  categoryTitle: string;
  gridCol: number;
  gridRow: number;
  worldX: number;
  worldZ: number;
  mountY: number;
  scaleFactor: number;
  plinthKind: 'round' | 'wide';
  focusDistance: number;
}

const LAB_SHOWCASE_ORDER: Array<{
  assetId: string;
  categoryId: PoweredFxCategoryId;
  mountY: number;
  scaleFactor?: number;
  plinthKind?: 'round' | 'wide';
  focusDistance?: number;
}> = [
  // Row 0: 暖通与环境家电
  { assetId: 'ac_wall_indoor', categoryId: 'hvac_ac', mountY: 1.35, scaleFactor: 1.15 },
  { assetId: 'air_purifier', categoryId: 'air_purifier', mountY: 0.04, scaleFactor: 1.35 },
  { assetId: 'range_hood', categoryId: 'range_hood', mountY: 1.15, scaleFactor: 1.05 },
  { assetId: 'washer_dryer', categoryId: 'washer_dryer', mountY: 0.04, scaleFactor: 1.15 },
  // Row 1: 厨房影音与遮阳安防
  { assetId: 'fridge_double', categoryId: 'fridge', mountY: 0.04, scaleFactor: 0.78 },
  { assetId: 'tv_wall', categoryId: 'tv_media', mountY: 0.52, scaleFactor: 0.92 },
  { assetId: 'curtain_motor', categoryId: 'curtain', mountY: 1.38, scaleFactor: 1.2 },
  { assetId: 'smart_lock_hardware', categoryId: 'lock_door', mountY: 0.06, scaleFactor: 0.74 },
  // Row 2: 开关面板与语音中枢
  { assetId: 'switch_quad', categoryId: 'smart_switch', mountY: 0.78, scaleFactor: 2.6 },
  { assetId: 'smart_panel_10', categoryId: 'smart_panel', mountY: 0.78, scaleFactor: 2.1 },
  { assetId: 'smart_panel_4', categoryId: 'smart_panel', mountY: 0.78, scaleFactor: 2.6 },
  { assetId: 'smart_speaker', categoryId: 'smart_panel', mountY: 0.04, scaleFactor: 2.2 },
  // Row 3: 卫浴与网络传感照明
  { assetId: 'toilet_standard', categoryId: 'smart_bath', mountY: 0.04, scaleFactor: 1.15 },
  { assetId: 'shower_set', categoryId: 'smart_bath', mountY: 0.12, scaleFactor: 0.85 },
  { assetId: 'wifi_ac_router', categoryId: 'network_sensor_light', mountY: 0.04, scaleFactor: 1.9 },
  { assetId: 'spotlight_fixture', categoryId: 'network_sensor_light', mountY: 1.32, scaleFactor: 2.4 },
  // Row 4: 车家互联与景观泳池重头资产（13–16 大类）
  { assetId: 'car_sedan', categoryId: 'ev_vehicle', mountY: 0.06, scaleFactor: 0.42, plinthKind: 'wide', focusDistance: 2.85 },
  { assetId: 'garage_door', categoryId: 'garage_door', mountY: 0.06, scaleFactor: 0.52, plinthKind: 'wide', focusDistance: 2.75 },
  { assetId: 'ev_charger_wallbox', categoryId: 'ev_charger', mountY: 0.82, scaleFactor: 2.1, plinthKind: 'round', focusDistance: 2.25 },
  { assetId: 'swimming_pool', categoryId: 'swimming_pool', mountY: 0.06, scaleFactor: 0.48, plinthKind: 'wide', focusDistance: 2.8 },
];

const GRID_COLS = 4;
const CELL_SPACING_X = 3.05;
const CELL_SPACING_Z = 3.1;
const TOTAL_POWERED_ASSET_COUNT = Object.keys(POWERED_ASSET_FX_MAP).length;

function buildLabSlots(): LabShowcaseSlot[] {
  const catMap = new Map(POWERED_FX_CATEGORIES.map((c) => [c.id, c]));
  const totalRows = Math.ceil(LAB_SHOWCASE_ORDER.length / GRID_COLS);
  const slots: LabShowcaseSlot[] = [];

  LAB_SHOWCASE_ORDER.forEach((entry, idx) => {
    const asset = getAssetDefinition(entry.assetId);
    const cat = catMap.get(entry.categoryId);
    if (!asset || !cat) return;
    const col = idx % GRID_COLS;
    const row = Math.floor(idx / GRID_COLS);
    const worldX = (col - (GRID_COLS - 1) * 0.5) * CELL_SPACING_X;
    const worldZ = (row - (totalRows - 1) * 0.5) * CELL_SPACING_Z;
    slots.push({
      slotId: `${entry.categoryId}_${entry.assetId}`,
      asset,
      categoryId: entry.categoryId,
      categoryOrder: cat.order,
      categoryTitle: cat.titleZh,
      gridCol: col,
      gridRow: row,
      worldX,
      worldZ,
      mountY: entry.mountY,
      scaleFactor: entry.scaleFactor ?? 1,
      plinthKind: entry.plinthKind ?? 'round',
      focusDistance: entry.focusDistance ?? 2.45,
    });
  });

  return slots;
}

export interface AssetFxLabProps {
  onExitLab: () => void;
}

export const AssetFxLab: React.FC<AssetFxLabProps> = ({ onExitLab }) => {
  const slots = useMemo(() => buildLabSlots(), []);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const hoverTipRef = useRef<HTMLDivElement | null>(null);

  const [selectedSlotId, setSelectedSlotId] = useState<string>(slots[0]?.slotId ?? '');
  const [selectedFxSlotId, setSelectedFxSlotId] = useState<string | null>(null);
  const [activeMap, setActiveMap] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    for (const s of slots) init[s.slotId] = true;
    return init;
  });
  const [acMode, setAcMode] = useState<'cool' | 'heat' | 'fan'>('cool');
  const [purifierMode, setPurifierMode] = useState<'auto' | 'boost'>('auto');
  const [lockedHoverSlotId, setLockedHoverSlotId] = useState<string | null>(null);
  const [toastText, setToastText] = useState<string>(
    `资产库 ${POWERED_FX_CATEGORIES.length} 大类 / ${TOTAL_POWERED_ASSET_COUNT} 款智控模型五态展台就绪 · 悬停 / 选中 / 点击脉冲 / 0.4s 渐进启动 / 待机`
  );

  const rigsRef = useRef<Map<string, PoweredAssetFxRig>>(new Map());
  const camFlyRef = useRef<{
    active: boolean;
    startPos: THREE.Vector3;
    startTarget: THREE.Vector3;
    endPos: THREE.Vector3;
    endTarget: THREE.Vector3;
    startMs: number;
    durationMs: number;
  }>({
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

  const showToast = useCallback((msg: string) => {
    setToastText(msg);
  }, []);

  const flyCameraTo = useCallback((pos: THREE.Vector3, target: THREE.Vector3, durationMs = 680) => {
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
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
    for (const [id, rig] of rigsRef.current.entries()) {
      rig.setSelected(id === slotId);
    }
  }, []);

  const handleOverview = useCallback(() => {
    setLockedHoverSlotId(null);
    for (const rig of rigsRef.current.values()) {
      rig.setHovered(false);
    }
    syncSelectedOverlay(null);
    flyCameraTo(new THREE.Vector3(0, 12.6, 18.2), new THREE.Vector3(0, 0.2, 1.35), 720);
    showToast(`全景俯瞰 · 展示全部 ${POWERED_FX_CATEGORIES.length} 大类 ${slots.length} 件核心智控展位`);
  }, [flyCameraTo, showToast, slots.length, syncSelectedOverlay]);

  const handleFocusSlot = useCallback(
    (slot: LabShowcaseSlot, triggerPulse = false) => {
      setSelectedSlotId(slot.slotId);
      syncSelectedOverlay(slot.slotId);
      const isPool = slot.asset.id === 'swimming_pool';
      const isCar = slot.asset.id === 'car_sedan';
      const focusY =
        slot.asset.id === 'smart_lock_hardware'
          ? 0.85
          : isPool
            ? 0.24
            : isCar
              ? 0.38
              : Math.max(0.48, slot.mountY + 0.35);
      const dist = slot.focusDistance;
      flyCameraTo(
        new THREE.Vector3(
          slot.worldX + dist * 0.64,
          focusY + (isPool ? 1.55 : isCar ? 1.02 : 1.15),
          slot.worldZ + dist
        ),
        new THREE.Vector3(slot.worldX, focusY, slot.worldZ),
        640
      );
      if (triggerPulse) {
        rigsRef.current.get(slot.slotId)?.triggerClickPulse();
      }
    },
    [flyCameraTo, syncSelectedOverlay]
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
      showToast(
        `${slot.asset.nameZh}：${next ? `0.4s 渐进启动 → ${spec?.runningLabelZh ?? '运行中'}` : `平滑衰减 → ${spec?.standbyLabelZh ?? '已待机'}`}`
      );
    },
    [showToast, slots]
  );

  const handleToggleSlotActive = useCallback(
    (slotId: string) => {
      handleSetSlotRunning(slotId, !activeMapRef.current[slotId]);
    },
    [handleSetSlotRunning]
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
      showToast(`${slot.asset.nameZh} · 已切回待机（平滑衰减归零、零残留）`);
    },
    [showToast, slots]
  );

  const handleTriggerClickFx = useCallback(
    (slotId: string) => {
      const slot = slots.find((s) => s.slotId === slotId);
      if (!slot) return;
      rigsRef.current.get(slotId)?.triggerClickPulse();
      showToast(`${slot.asset.nameZh} · 点击反馈脉冲波纹 + 模型物理响应`);
    },
    [showToast, slots]
  );

  const handleToggleHoverLock = useCallback(
    (slotId: string) => {
      const slot = slots.find((s) => s.slotId === slotId);
      if (!slot) return;
      setLockedHoverSlotId((prev) => {
        const next = prev === slotId ? null : slotId;
        for (const [id, rig] of rigsRef.current.entries()) {
          rig.setHovered(id === next);
        }
        showToast(
          next
            ? `${slot.asset.nameZh} · 悬停贴合模型底座轻泛光已锁定预览`
            : `${slot.asset.nameZh} · 悬停预览已关闭（零残留）`
        );
        return next;
      });
    },
    [showToast, slots]
  );

  const handleToggleSelectedLock = useCallback(
    (slotId: string) => {
      const slot = slots.find((s) => s.slotId === slotId);
      if (!slot) return;
      const next = selectedFxRef.current === slotId ? null : slotId;
      syncSelectedOverlay(next);
      showToast(
        next
          ? `${slot.asset.nameZh} · 选中精雕微光底环 + 锚点聚焦呼吸环已激活`
          : `${slot.asset.nameZh} · 选中底环已关闭`
      );
    },
    [showToast, slots, syncSelectedOverlay]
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
      showToast(
        on
          ? `已一键启动全部 ${POWERED_FX_CATEGORIES.length} 大类智控资产（0.4s 渐进拉起）`
          : `已切换全部 ${POWERED_FX_CATEGORIES.length} 大类资产为待机（平滑衰减归零）`
      );
    },
    [showToast, slots]
  );

  // Preserve each mode across standby and bulk power changes.
  useEffect(() => {
    for (const s of slots) {
      if (s.categoryId === 'hvac_ac' || s.categoryId === 'air_purifier') {
        const rig = rigsRef.current.get(s.slotId);
        rig?.setActive(Boolean(activeMapRef.current[s.slotId]), { mode: s.categoryId === 'hvac_ac' ? acMode : purifierMode });
      }
    }
  }, [acMode, purifierMode, slots]);

  // Mount Three.js Dark Gallery Lab Scene
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x070a12);

    const width = host.clientWidth || 1200;
    const height = host.clientHeight || 800;
    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 140);
    camera.position.set(0, 12.6, 18.2);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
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
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.minDistance = 1.6;
    controls.maxDistance = 30;
    controls.update();
    controlsRef.current = controls;

    // 3-Point Dark Gallery Lighting
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x0f172a, 0.56);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xf8fafc, 1.4);
    keyLight.position.set(8.5, 14.5, 10.0);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.left = -11;
    keyLight.shadow.camera.right = 11;
    keyLight.shadow.camera.top = 11;
    keyLight.shadow.camera.bottom = -11;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.68);
    rimLight.position.set(-9.5, 6.5, -8.5);
    scene.add(rimLight);

    // Gallery Floor + Architectural Grid
    const floorGeo = new THREE.PlaneGeometry(42, 42);
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x0c101b,
      roughness: 0.68,
      metalness: 0.18,
    });
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.receiveShadow = true;
    scene.add(floorMesh);

    const grid = new THREE.GridHelper(36, 36, 0x1e293b, 0x131a29);
    grid.position.y = 0.003;
    scene.add(grid);

    // Build all 20 Showcase Pedestals (16 Categories) + Powered Assets + Unified 5-State FX Rigs
    const materials = createWhiteModelMaterials('night');
    const pickables: THREE.Object3D[] = [];
    const trackedGeos: THREE.BufferGeometry[] = [floorGeo];
    const trackedMats: THREE.Material[] = [floorMat];
    const trackedTexs: THREE.Texture[] = [];
    const pedestalGeo = new THREE.CylinderGeometry(0.88, 0.94, 0.06, 36);
    const pedestalRimGeo = new THREE.TorusGeometry(0.91, 0.009, 8, 40);
    pedestalRimGeo.rotateX(Math.PI / 2);
    const widePedestalGeo = new THREE.BoxGeometry(2.35, 0.06, 2.35);
    const wideRimGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(2.37, 0.012, 2.37));
    const backWallGeo = new THREE.BoxGeometry(1.52, 1.85, 0.05);
    trackedGeos.push(pedestalGeo, pedestalRimGeo, widePedestalGeo, wideRimGeo, backWallGeo);

    const pedestalMat = new THREE.MeshStandardMaterial({
      color: 0x151b2a,
      roughness: 0.42,
      metalness: 0.35,
    });
    const backWallMat = new THREE.MeshStandardMaterial({
      color: 0x182032,
      roughness: 0.72,
      metalness: 0.12,
      transparent: true,
      opacity: 0.52,
    });
    trackedMats.push(pedestalMat, backWallMat);

    const rigs = new Map<string, PoweredAssetFxRig>();

    for (const slot of slots) {
      const cellGroup = new THREE.Group();
      cellGroup.position.set(slot.worldX, 0, slot.worldZ);
      cellGroup.userData = { labSlotId: slot.slotId };
      scene.add(cellGroup);

      const accentHex = slot.asset.poweredFx?.accentColor ?? 0x38bdf8;
      if (slot.plinthKind === 'wide') {
        const ped = new THREE.Mesh(widePedestalGeo, pedestalMat);
        ped.position.y = 0.03;
        ped.receiveShadow = true;
        ped.castShadow = true;
        cellGroup.add(ped);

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
        const ped = new THREE.Mesh(pedestalGeo, pedestalMat);
        ped.position.y = 0.03;
        ped.receiveShadow = true;
        ped.castShadow = true;
        cellGroup.add(ped);

        const rimMat = new THREE.MeshBasicMaterial({
          color: accentHex,
          transparent: true,
          opacity: 0.55,
        });
        trackedMats.push(rimMat);
        const rim = new THREE.Mesh(pedestalRimGeo, rimMat);
        rim.position.y = 0.062;
        cellGroup.add(rim);
      }

      // Wall-mounted devices receive a subtle translucent architectural gallery backing panel
      if (slot.asset.mountType === 'wall' || slot.asset.mountType === 'ceiling') {
        const wall = new THREE.Mesh(backWallGeo, backWallMat);
        wall.position.set(0, 0.96, -0.32);
        wall.receiveShadow = true;
        cellGroup.add(wall);
      }

      // Mount container for asset + unified 5-state FX rig
      const mountGroup = new THREE.Group();
      const mountZ = slot.asset.mountType === 'wall' ? -0.28 : 0;
      mountGroup.position.set(0, slot.mountY, mountZ);
      mountGroup.scale.setScalar(slot.scaleFactor);
      mountGroup.userData = { labSlotId: slot.slotId };
      cellGroup.add(mountGroup);

      const modelHost = new THREE.Group();
      modelHost.userData = { labSlotId: slot.slotId };
      mountGroup.add(modelHost);

      const modelGroup = slot.asset.build({
        size: slot.asset.defaultSize,
        materials,
        showEdges: slot.asset.id !== 'swimming_pool' && slot.asset.id !== 'car_sedan',
      });
      modelGroup.userData = { ...modelGroup.userData, labSlotId: slot.slotId };
      modelHost.add(modelGroup);

      const ownedMats = modelGroup.userData.ownedMaterials as THREE.Material[] | undefined;
      if (ownedMats) trackedMats.push(...ownedMats);
      const ownedTexs = modelGroup.userData.ownedTextures as THREE.Texture[] | undefined;
      if (ownedTexs) trackedTexs.push(...ownedTexs);

      // 若该资产配置了外部 .glb（含特斯拉 Model 3 / 充电桩 / 家电），异步热替换并 100% 保留五态模型特效
      const glbMapping = GLB_ASSET_OVERRIDES[slot.asset.id];
      if (glbMapping) {
        loadNormalizedGlbAsset(
          glbMapping,
          slot.asset.defaultSize,
          slot.asset.pivotY,
          slot.asset.pivotZ,
          materials,
          {
            assetId: slot.asset.id,
            itemParams: slot.asset.id === 'car_sedan' ? { bodyColor: '#e4e0d8', chargePortSide: 'left' } : undefined,
          }
        )
          .then((glbGroup) => {
            glbGroup.userData = { ...glbGroup.userData, labSlotId: slot.slotId };
            modelHost.remove(modelGroup);
            modelHost.add(glbGroup);
          })
          .catch(() => {
            // 静默保留程序化占位体
          });
      }

      // Invisible generous pick-box so small switches/locks/pools are effortless to hover & click
      const hitBox = new THREE.Box3().setFromObject(modelHost);
      const hitSize = new THREE.Vector3();
      const hitCenter = new THREE.Vector3();
      hitBox.getSize(hitSize);
      hitBox.getCenter(hitCenter);
      const localCenter = mountGroup.worldToLocal(hitCenter.clone());
      const hitGeo = new THREE.BoxGeometry(
        Math.max(0.28, hitSize.x / slot.scaleFactor + 0.08),
        Math.max(0.28, hitSize.y / slot.scaleFactor + 0.08),
        Math.max(0.24, hitSize.z / slot.scaleFactor + 0.08)
      );
      trackedGeos.push(hitGeo);
      const hitMat = new THREE.MeshBasicMaterial({ visible: false });
      trackedMats.push(hitMat);
      const hitMesh = new THREE.Mesh(hitGeo, hitMat);
      hitMesh.position.copy(localCenter);
      hitMesh.userData = { labSlotId: slot.slotId };
      mountGroup.add(hitMesh);
      pickables.push(mountGroup);

      const rig = createPoweredAssetFxRig(slot.asset, slot.asset.defaultSize, {
        bounceTarget: modelHost,
        showcaseContext: slot.asset.id !== 'smart_lock_hardware',
      });
      rig.setActive(Boolean(activeMapRef.current[slot.slotId]), {
        mode: slot.categoryId === 'hvac_ac' ? 'cool' : 'auto',
        immediate: true,
      });
      mountGroup.add(rig.root);
      rigs.set(slot.slotId, rig);
    }

    rigsRef.current = rigs;

    // Raycast Hover & Click
    const raycaster = new THREE.Raycaster();
    const downPos = new THREE.Vector2();
    let dragging = false;
    let hoveredSlotId: string | null = null;

    const findSlotId = (clientX: number, clientY: number): string | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const ndc = new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1
      );
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObjects(pickables, true);
      for (const h of hits) {
        let cur: THREE.Object3D | null = h.object;
        while (cur) {
          if (typeof cur.userData?.labSlotId === 'string') {
            return cur.userData.labSlotId as string;
          }
          cur = cur.parent;
        }
      }
      return null;
    };

    const hideTip = () => {
      if (hoverTipRef.current) {
        hoverTipRef.current.style.opacity = '0';
        hoverTipRef.current.style.visibility = 'hidden';
      }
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
      tip.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
      tip.style.visibility = 'visible';
      tip.style.opacity = '1';
    };

    const onPointerDown = (e: PointerEvent) => {
      downPos.set(e.clientX, e.clientY);
      dragging = true;
      camFlyRef.current.active = false;
      hideTip();
    };

    const onPointerMove = (e: PointerEvent) => {
      if (dragging) {
        renderer.domElement.style.cursor = 'grabbing';
        return;
      }
      const nextId = findSlotId(e.clientX, e.clientY);
      renderer.domElement.style.cursor = nextId ? 'pointer' : 'grab';
      if (nextId !== hoveredSlotId) {
        if (hoveredSlotId && hoveredSlotId !== lockedHoverRef.current) {
          rigs.get(hoveredSlotId)?.setHovered(false);
        }
        hoveredSlotId = nextId;
        if (hoveredSlotId) {
          rigs.get(hoveredSlotId)?.setHovered(true);
        }
      }
      if (hoveredSlotId) {
        const slot = slots.find((s) => s.slotId === hoveredSlotId);
        if (slot) showTip(e.clientX, e.clientY, slot);
      } else {
        hideTip();
      }
    };

    const onPointerLeave = () => {
      if (hoveredSlotId && hoveredSlotId !== lockedHoverRef.current) {
        rigs.get(hoveredSlotId)?.setHovered(false);
      }
      hoveredSlotId = null;
      hideTip();
    };

    const onPointerUp = (e: PointerEvent) => {
      dragging = false;
      renderer.domElement.style.cursor = 'grab';
      if (e.button !== 0) return;
      if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 6) return;
      const hitId = findSlotId(e.clientX, e.clientY);
      if (!hitId) return;
      const slot = slots.find((s) => s.slotId === hitId);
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
      const w = host.clientWidth;
      const h = host.clientHeight;
      if (w <= 0 || h <= 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObs.observe(host);

    // Expose read-only lab helper for Playwright verification
    if (typeof window !== 'undefined') {
      (window as unknown as Record<string, unknown>).__ASSET_FX_LAB__ = {
        slotCount: slots.length,
        categoryCount: POWERED_FX_CATEGORIES.length,
        totalAssetCount: TOTAL_POWERED_ASSET_COUNT,
        overview: () => handleOverview(),
        focusByAssetId: (assetId: string) => {
          const found = slots.find((s) => s.asset.id === assetId);
          if (found) handleFocusSlot(found, false);
          return Boolean(found);
        },
        setHoverByAssetId: (assetId: string | null) => {
          const found = assetId ? slots.find((s) => s.asset.id === assetId) : null;
          setLockedHoverSlotId(found?.slotId ?? null);
          for (const [id, rig] of rigs.entries()) {
            rig.setHovered(Boolean(found && id === found.slotId));
          }
        },
        setSelectedByAssetId: (assetId: string | null) => {
          const found = assetId ? slots.find((s) => s.asset.id === assetId) : null;
          syncSelectedOverlay(found?.slotId ?? null);
          if (found) setSelectedSlotId(found.slotId);
          return Boolean(found);
        },
        setActiveByAssetId: (
          assetId: string,
          active: boolean,
          mode?: 'cool' | 'heat' | 'fan' | 'auto' | 'boost'
        ) => {
          const found = slots.find((s) => s.asset.id === assetId);
          if (!found) return false;
          setActiveMap((prev) => ({ ...prev, [found.slotId]: active }));
          rigs.get(found.slotId)?.setActive(active, { mode });
          return true;
        },
        triggerClickByAssetId: (assetId: string) => {
          const found = slots.find((s) => s.asset.id === assetId);
          if (found) rigs.get(found.slotId)?.triggerClickPulse();
          return Boolean(found);
        },
        getRigStateByAssetId: (assetId: string) => {
          const found = slots.find((s) => s.asset.id === assetId);
          return found ? (rigs.get(found.slotId)?.getState() ?? null) : null;
        },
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

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const now = performance.now();
      const dt = Math.min(0.08, Math.max(0.001, (now - prevMs) / 1000));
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

      for (const rig of rigs.values()) {
        rig.update(dt, elapsed);
      }

      renderer.render(scene, camera);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      resizeObs.disconnect();
      if (typeof window !== 'undefined') {
        delete (window as unknown as Record<string, unknown>).__ASSET_FX_LAB__;
      }
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);
      controls.dispose();
      for (const rig of rigs.values()) rig.dispose();
      rigs.clear();
      for (const g of trackedGeos) g.dispose();
      for (const m of trackedMats) m.dispose();
      for (const t of trackedTexs) t.dispose();
      envRt.dispose();
      materials.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, [handleFocusSlot, handleOverview, handleToggleSlotActive, slots, syncSelectedOverlay]);

  const selectedSlot = slots.find((s) => s.slotId === selectedSlotId) ?? slots[0];
  const selectedActive = selectedSlot ? Boolean(activeMap[selectedSlot.slotId]) : false;
  const selectedHoverLocked = selectedSlot ? lockedHoverSlotId === selectedSlot.slotId : false;
  const selectedRingActive = selectedSlot ? selectedFxSlotId === selectedSlot.slotId : false;
  const isSlotIdle = !selectedActive && !selectedHoverLocked && !selectedRingActive;
  const activeCount = Object.values(activeMap).filter(Boolean).length;

  return (
    <div className="asset-lab-shell" data-slot="asset-fx-lab">
      {/* Left Apple Dark-Glass Asset Sidebar */}
      <aside className="asset-lab-sidebar" aria-label="16 大类智控模型资产列表">
        <div className="asset-lab-header">
          <div className="asset-lab-header-top">
            <span className="asset-lab-badge">
              <Sparkles size={12} />
              <span>ASSET FX LAB</span>
            </span>
            <button
              type="button"
              className="asset-lab-exit-btn"
              onClick={onExitLab}
              title="返回 3D 户型空间"
            >
              <ArrowLeft size={13} />
              <span>返回空间</span>
            </button>
          </div>
          <h1 className="asset-lab-title">资产库五态交互特效展台</h1>
          <p className="asset-lab-subtitle">
            {POWERED_FX_CATEGORIES.length} 大类 · {TOTAL_POWERED_ASSET_COUNT} 款资产 · 运行中 {activeCount}/{slots.length}
          </p>

          <div className="asset-lab-bulk-row">
            <button
              type="button"
              data-action="lab-all-on"
              className="asset-lab-btn primary"
              onClick={() => handleSetAllActive(true)}
            >
              <Power size={13} />
              <span>一键全开</span>
            </button>
            <button
              type="button"
              data-action="lab-all-off"
              className="asset-lab-btn"
              onClick={() => handleSetAllActive(false)}
            >
              <PowerOff size={13} />
              <span>全部待机</span>
            </button>
            <button
              type="button"
              data-action="lab-overview"
              className="asset-lab-btn"
              onClick={handleOverview}
              title="回到全景俯瞰"
            >
              <Maximize2 size={13} />
              <span>全景</span>
            </button>
          </div>
        </div>

        <div className="asset-lab-list">
          {POWERED_FX_CATEGORIES.map((cat) => {
            const catSlots = slots.filter((s) => s.categoryId === cat.id);
            return (
              <div key={cat.id} className="asset-lab-group">
                <div className="asset-lab-group-title">
                  <span className="asset-lab-group-num">{String(cat.order).padStart(2, '0')}</span>
                  <span>{cat.titleZh}</span>
                </div>
                <div className="asset-lab-group-items">
                  {catSlots.map((slot) => {
                    const isSel = slot.slotId === selectedSlotId;
                    const isOn = Boolean(activeMap[slot.slotId]);
                    return (
                      <button
                        key={slot.slotId}
                        type="button"
                        data-lab-asset={slot.asset.id}
                        className={`asset-lab-item ${isSel ? 'selected' : ''}`}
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
            );
          })}
        </div>
      </aside>

      {/* Main 3D Gallery Stage */}
      <main className="asset-lab-stage">
        <div ref={canvasHostRef} className="asset-lab-canvas" />

        <div
          ref={hoverTipRef}
          className="powered-hover-tip"
          role="tooltip"
          style={{ opacity: 0, visibility: 'hidden' }}
        >
          <span data-role="title" className="powered-hover-tip-title" />
          <span data-role="hint" className="powered-hover-tip-hint" />
        </div>

        {/* Top Floating Status Toast */}
        <div className="asset-lab-toast" data-slot="lab-toast" role="status" aria-live="polite">
          <Zap size={13} />
          <span>{toastText}</span>
        </div>

        {/* Bottom Focused Device 5-State Inspector Bar */}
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
              <button
                type="button"
                data-action="lab-test-hover"
                data-state-btn="hover"
                className={`asset-lab-btn ${selectedHoverLocked ? 'active' : ''}`}
                onClick={() => handleToggleHoverLock(selectedSlot.slotId)}
              >
                <Eye size={13} />
                <span>悬停</span>
              </button>

              <button
                type="button"
                data-action="lab-test-selected"
                data-state-btn="selected"
                className={`asset-lab-btn ${selectedRingActive ? 'active' : ''}`}
                onClick={() => handleToggleSelectedLock(selectedSlot.slotId)}
              >
                <Target size={13} />
                <span>选中</span>
              </button>

              <button
                type="button"
                data-action="lab-test-click"
                data-state-btn="click"
                className="asset-lab-btn"
                onClick={() => handleTriggerClickFx(selectedSlot.slotId)}
              >
                <MousePointerClick size={13} />
                <span>点击脉冲</span>
              </button>

              <button
                type="button"
                data-action="lab-toggle-active"
                data-state-btn="running"
                className={`asset-lab-btn ${selectedActive ? 'primary' : ''}`}
                onClick={() => handleSetSlotRunning(selectedSlot.slotId, true)}
              >
                <Power size={13} />
                <span>启动运行</span>
              </button>

              <button
                type="button"
                data-action="lab-state-idle"
                data-state-btn="idle"
                className={`asset-lab-btn ${isSlotIdle ? 'active' : ''}`}
                onClick={() => handleSetSlotIdle(selectedSlot.slotId)}
              >
                <PowerOff size={13} />
                <span>待机</span>
              </button>

              {selectedSlot.categoryId === 'air_purifier' && (
                <button
                  type="button"
                  data-action="lab-toggle-purifier-mode"
                  className="asset-lab-btn"
                  onClick={() => setPurifierMode(m => m === 'auto' ? 'boost' : 'auto')}
                >
                  {purifierMode === 'auto' ? '切强劲净化' : '切自动净化'}
                </button>
              )}
              {selectedSlot.categoryId === 'hvac_ac' && (
                <button
                  type="button"
                  data-action="lab-toggle-ac-mode"
                  className="asset-lab-btn"
                  onClick={() => setAcMode((m) => (m === 'cool' ? 'heat' : m === 'heat' ? 'fan' : 'cool'))}
                >
                  <span>{acMode === 'cool' ? '切制热暖风' : acMode === 'heat' ? '切自然送风' : '切制冷蓝风'}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
