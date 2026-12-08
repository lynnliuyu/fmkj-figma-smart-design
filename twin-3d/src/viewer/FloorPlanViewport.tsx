import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { disposeObjectGeometries, mm } from '../core/geometryUtils';
import { createWhiteModelMaterials } from '../core/materials';
import { buildThreeFloorPlan, type BuiltThreeFloorPlan } from '../core/sceneCompiler';
import type {
  CameraPreset,
  CompiledFloorPlan,
  ResolvedItem,
  StudioTheme,
  WallDisplayMode,
  WeatherType,
} from '../core/types';
import {
  createBlueprintMorphController,
  type BlueprintMorphController,
  type BlueprintMorphStageId,
  type ViewDimensionMode,
} from '../smart/blueprintMorph3D';
import {
  createSandboxPedestal,
  type SandboxPedestalController,
} from '../smart/sandboxPedestal3D';
import {
  createSmartEffectsController,
  type SelectedSmartDevice,
  type SmartEffectsController,
  type SmartInteractiveKind,
  type SolarBeamContext,
} from '../smart/smartEffects3D';
import type { SmartHomeState } from '../smart/smartHomeTypes';
import {
  computePhysicalSolarLighting,
  defaultSolarHourForTheme,
} from '../smart/solarLighting';
import {
  createWeatherSystem,
  type WeatherSystemController,
} from '../smart/weatherSystem3D';

export type RenderQualityProfile = 'auto' | 'high' | 'balanced' | 'lite';

export interface SnapshotCaptureResult {
  dataUrl: string;
  width: number;
  height: number;
}

interface ResolvedQualityConfig {
  tier: 'high' | 'balanced' | 'lite';
  maxDpr: number;
  shadowMapSize: number;
  idleFps: number;
  overlaySkipFrames: number;
}

function resolveRenderQuality(profile: RenderQualityProfile): ResolvedQualityConfig {
  const effective: 'high' | 'balanced' | 'lite' = (() => {
    if (profile !== 'auto') return profile;
    if (typeof window === 'undefined') return 'balanced';
    const narrow = window.innerWidth <= 900;
    const cores = typeof navigator !== 'undefined' ? (navigator.hardwareConcurrency ?? 8) : 8;
    const touch =
      typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    if (narrow || touch || cores <= 4) return 'lite';
    return 'balanced';
  })();

  if (effective === 'high') {
    return { tier: 'high', maxDpr: 2, shadowMapSize: 2048, idleFps: 60, overlaySkipFrames: 1 };
  }
  if (effective === 'lite') {
    return { tier: 'lite', maxDpr: 1.25, shadowMapSize: 1024, idleFps: 24, overlaySkipFrames: 2 };
  }
  return { tier: 'balanced', maxDpr: 1.75, shadowMapSize: 1024, idleFps: 36, overlaySkipFrames: 1 };
}

export interface FocusTargetMm {
  x: number;
  y: number;
  z: number;
  closeUp?: boolean;
  rotationRad?: number;
}

export interface FloorPlanViewportProps {
  compiled: CompiledFloorPlan;
  smartState: SmartHomeState;
  theme: StudioTheme;
  weather?: WeatherType;
  solarHour?: number;
  translucentMode: boolean;
  wallMode: WallDisplayMode;
  cameraPreset: CameraPreset;
  cameraTrigger: number;
  showEdges: boolean;
  showAnnotations: boolean;
  mepHighlight: boolean;
  showWifiCoverage?: boolean;
  qualityProfile?: RenderQualityProfile;
  layers: {
    architecture: boolean;
    furniture: boolean;
    mep: boolean;
  };
  selectedItemId: string | null;
  selectedSmartDevice?: SelectedSmartDevice | null;
  itemColorOverrides?: Record<string, string>;
  focusPointMm?: FocusTargetMm | null;
  onSelectItem: (item: ResolvedItem | null) => void;
  onSelectSmartDevice?: (device: SelectedSmartDevice | null) => void;
  onSelectRoom?: (roomId: string) => void;
  /** 当前展示维度：'2d' 建筑平面图纸模式 | '3d' 智控空间模式（双向球坐标平滑过渡） */
  viewDimension?: ViewDimensionMode;
  /** 视口内快捷切换 2D / 3D 维度时的回调 */
  onViewDimensionChange?: (mode: ViewDimensionMode) => void;
  /** 递增该序号即可随时重播「2D 平面图 → 3D 智控空间」转换动画 */
  morphTrigger?: number;
  /** 可选自定义转换动画时长（秒），默认进入 1.95s / 退出 1.38s */
  morphDurationSec?: number;
  /** 首次进入或切换户型时自动播放 2D→3D 转换动画（默认 true） */
  autoPlayMorph?: boolean;
  /** 注册高清渲染出图回调（合成天空幕布 + 无 UI 纯净 2K 3D 渲染 PNG） */
  onRegisterExportPng?: (exporter: (() => void) | null) => void;
  /** 注册供 Eevee 宿主调用的无 UI 高清截图捕获函数（直接返回 PNG dataURL，供插入横版方案 PDF） */
  onRegisterCaptureSnapshot?: (
    capturer: ((maxWidth?: number) => SnapshotCaptureResult | null) | null
  ) => void;
  /** 官网首页展厅模式：隐藏底部过渡胶囊、禁用滚轮缩放拦截，允许自由拖拽旋转 3D */
  embedHero?: boolean;
  /** 展厅模式下将未拦截的页面滚轮事件回传宿主实现无缝滚动 */
  onHeroWheel?: (deltaY: number) => void;
}

interface ProjectedTag {
  id: string;
  kind: 'rooftop' | 'mep' | 'selected';
  roomId?: string;
  title: string;
  tempText?: string;
  subtitle?: string;
  lit?: boolean;
  acActive?: boolean;
  alert?: boolean;
  anchorX: number;
  anchorY: number;
  labelX: number;
  labelY: number;
}

interface PooledLabelNode {
  el: HTMLElement;
  kind: ProjectedTag['kind'];
  contentKey: string;
  posKey: string;
}

interface PooledSvgNode {
  line: SVGLineElement;
  dot: SVGCircleElement;
  posKey: string;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const ROOFTOP_TYPES = new Set([
  'living',
  'living_dining',
  'master_bedroom',
  'bedroom',
  'study',
  'dining',
  'kitchen',
]);

export const FloorPlanViewport: React.FC<FloorPlanViewportProps> = ({
  compiled,
  smartState,
  theme,
  weather = 'clear',
  solarHour,
  translucentMode,
  wallMode,
  cameraPreset,
  cameraTrigger,
  showEdges,
  showAnnotations,
  mepHighlight,
  showWifiCoverage = true,
  qualityProfile = 'auto',
  layers,
  selectedItemId,
  selectedSmartDevice = null,
  itemColorOverrides,
  focusPointMm,
  onSelectItem,
  onSelectSmartDevice,
  onSelectRoom,
  viewDimension = '3d',
  onViewDimensionChange,
  morphTrigger = 0,
  morphDurationSec,
  autoPlayMorph = true,
  onRegisterExportPng,
  onRegisterCaptureSnapshot,
  embedHero = false,
  onHeroWheel,
}) => {
  const effectiveSolarHour = solarHour ?? defaultSolarHourForTheme(theme);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgOverlayRef = useRef<SVGSVGElement | null>(null);
  const labelsContainerRef = useRef<HTMLDivElement | null>(null);
  const morphBarRef = useRef<HTMLDivElement | null>(null);

  const [morphHud, setMorphHud] = useState<{
    active: boolean;
    viewMode: ViewDimensionMode;
    direction: 'to_3d' | 'to_2d';
    stageId: BlueprintMorphStageId;
    stageIndex: 1 | 2 | 3 | 4;
    stageLabel: string;
  }>({
    active: false,
    viewMode: viewDimension,
    direction: 'to_3d',
    stageId: viewDimension === '2d' ? 'plan_2d' : 'complete',
    stageIndex: 4,
    stageLabel: '',
  });
  const lastMorphHudKeyRef = useRef<string>(`false:${viewDimension}:complete`);

  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const materialsRef = useRef<ReturnType<typeof createWhiteModelMaterials> | null>(null);
  const builtRef = useRef<BuiltThreeFloorPlan | null>(null);
  const smartEffectsRef = useRef<SmartEffectsController | null>(null);
  const blueprintMorphRef = useRef<BlueprintMorphController | null>(null);
  const darkMorphSmartStateRef = useRef<SmartHomeState | null>(null);
  const pedestalRef = useRef<SandboxPedestalController | null>(null);
  const weatherRef = useRef<WeatherSystemController | null>(null);
  const autoPlayMorphRef = useRef<boolean>(autoPlayMorph);
  autoPlayMorphRef.current = autoPlayMorph;
  const viewDimensionRef = useRef<ViewDimensionMode>(viewDimension);
  const prevViewDimensionRef = useRef<ViewDimensionMode>(viewDimension);
  viewDimensionRef.current = viewDimension;
  const morphDurationRef = useRef<number | undefined>(morphDurationSec);
  morphDurationRef.current = morphDurationSec;
  const lastCamPresetTriggerRef = useRef<{ preset: CameraPreset; trigger: number }>({
    preset: cameraPreset,
    trigger: cameraTrigger,
  });
  const cutWallIdsRef = useRef<Set<string>>(new Set());
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const selectionBoxRef = useRef<THREE.LineSegments | null>(null);
  const groundPlaneRef = useRef<THREE.Mesh | null>(null);

  const hemiLightRef = useRef<THREE.HemisphereLight | null>(null);
  const keyLightRef = useRef<THREE.DirectionalLight | null>(null);
  const fillLightRef = useRef<THREE.DirectionalLight | null>(null);
  const rimLightRef = useRef<THREE.DirectionalLight | null>(null);

  const curSolarHourRef = useRef<number>(effectiveSolarHour);
  const qualityCfgRef = useRef<ResolvedQualityConfig>(resolveRenderQuality(qualityProfile));
  const activeBurstUntilRef = useRef<number>(
    typeof performance !== 'undefined' ? performance.now() + 2500 : 0
  );

  const bumpActivity = (durationMs = 2400) => {
    if (typeof performance !== 'undefined') {
      activeBurstUntilRef.current = Math.max(
        activeBurstUntilRef.current,
        performance.now() + durationMs
      );
    }
  };

  const stateRef = useRef({
    compiled,
    smartState,
    theme,
    weather,
    solarHour: effectiveSolarHour,
    translucentMode,
    wallMode,
    showEdges,
    showAnnotations,
    mepHighlight,
    showWifiCoverage,
    layers,
    selectedItemId,
    selectedSmartDevice,
    onSelectItem,
    onSelectSmartDevice,
    onSelectRoom,
    onViewDimensionChange,
  });
  stateRef.current = {
    compiled,
    smartState,
    theme,
    weather,
    solarHour: effectiveSolarHour,
    translucentMode,
    wallMode,
    showEdges,
    showAnnotations,
    mepHighlight,
    showWifiCoverage,
    layers,
    selectedItemId,
    selectedSmartDevice,
    onSelectItem,
    onSelectSmartDevice,
    onSelectRoom,
    onViewDimensionChange,
  };

  const camAnimRef = useRef<{
    active: boolean;
    pos: THREE.Vector3;
    target: THREE.Vector3;
    fov: number;
  }>({
    active: false,
    pos: new THREE.Vector3(),
    target: new THREE.Vector3(),
    fov: 32,
  });

  // 1. 初始化 Three.js 场景与真实物理日照/天气自适应渲染循环
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const quality = qualityCfgRef.current;
    const scene = new THREE.Scene();
    sceneRef.current = scene;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const camera = new THREE.PerspectiveCamera(32, width / height, 0.4, 96);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality.maxDpr));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.06;
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    // 轻量级中性棚拍环境反射贴图（PMREM）
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.34;
    roomEnv.dispose();
    pmremGenerator.dispose();

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI / 2 - 0.05;
    controls.minPolarAngle = 0.08;
    controls.minDistance = 0.75;
    controls.maxDistance = 42;
    controlsRef.current = controls;

    const stopAnim = () => {
      camAnimRef.current.active = false;
      const morph = blueprintMorphRef.current;
      if (morph?.isActive()) {
        morph.skip(builtRef.current, morph.getViewMode());
      }
      bumpActivity(2400);
    };
    const onControlChange = () => {
      bumpActivity(1400);
    };
    controls.addEventListener('start', stopAnim);
    controls.addEventListener('change', onControlChange);

    const hemi = new THREE.HemisphereLight(0xb4b8c0, 0x16171a, 0.56);
    hemi.position.set(0, 24, 0);
    scene.add(hemi);
    hemiLightRef.current = hemi;

    const keyLight = new THREE.DirectionalLight(0xfafbfc, 0.62);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(quality.shadowMapSize, quality.shadowMapSize);
    keyLight.shadow.bias = -0.00045;
    keyLight.shadow.normalBias = 0.032;
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 68;
    scene.add(keyLight);
    scene.add(keyLight.target);
    keyLightRef.current = keyLight;

    const fillLight = new THREE.DirectionalLight(0xc9d1dc, 0.22);
    fillLight.position.set(-14, 10, -10);
    scene.add(fillLight);
    fillLightRef.current = fillLight;

    const rimLight = new THREE.DirectionalLight(0xffffff, 0.28);
    rimLight.position.set(0, 9, -18);
    scene.add(rimLight);
    rimLightRef.current = rimLight;

    const groundGeo = new THREE.CircleGeometry(34, 48);
    const groundMat = new THREE.ShadowMaterial({ opacity: 0.5 });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.36;
    ground.receiveShadow = true;
    scene.add(ground);
    groundPlaneRef.current = ground;

    const materials = createWhiteModelMaterials(stateRef.current.theme);
    materials.setTranslucentMode(stateRef.current.translucentMode);
    materialsRef.current = materials;

    const selBoxGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
    const selBoxMat = new THREE.LineBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.95,
    });
    const selBox = new THREE.LineSegments(selBoxGeo, selBoxMat);
    selBox.visible = false;
    selBox.renderOrder = 10;
    scene.add(selBox);
    selectionBoxRef.current = selBox;

    const raycaster = new THREE.Raycaster();
    // 禁用默认 1m 的 Line 射线容差，防止物体轮廓 LineSegments 在 1 米外误吸点击
    raycaster.params.Line.threshold = 0.01;
    const pointerDownPos = new THREE.Vector2();
    let isPointerDragging = false;
    let lastHoverCheckMs = 0;

    const collectPickables = (): THREE.Object3D[] => {
      const pickables: THREE.Object3D[] = [];
      const smartFx = smartEffectsRef.current;
      if (smartFx) {
        pickables.push(...smartFx.getInteractivePickables());
      }
      const built = builtRef.current;
      if (built) {
        // 仅允许智能设备/照明/暖通/安防/家电/强弱电点位被射线拾取，家具软装（床/桌/椅/沙发/柜子/摆件）不可点击
        for (const { group } of built.itemGroups.values()) {
          if (group.visible && group.userData?.interactiveDevice === true) {
            pickables.push(group);
          }
        }
      }
      return pickables;
    };

    const resolveRaycastTarget = (clientX: number, clientY: number) => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const ndc = new THREE.Vector2(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1
      );
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObjects(collectPickables(), true);
      const built = builtRef.current;

      for (const hit of hits) {
        // 仅允许命中真实 Mesh（实体或设备隐形热区），严格过滤边缘线 LineSegments
        if (!(hit.object instanceof THREE.Mesh)) continue;
        let cur: THREE.Object3D | null = hit.object;
        while (cur) {
          if (cur.userData?.selectableType === 'smart_device' && cur.userData.entityId) {
            return {
              kind: 'smart_device' as const,
              device: {
                kind: cur.userData.deviceKind as SmartInteractiveKind,
                entityId: cur.userData.entityId as string,
                segmentName: cur.userData.segmentName as string | undefined,
                itemId: cur.userData.itemId as string | undefined,
              },
            };
          }
          if (
            cur.userData?.selectableType === 'item' &&
            cur.userData.interactiveDevice === true &&
            cur.userData.itemId &&
            built
          ) {
            const entry = built.itemGroups.get(cur.userData.itemId as string);
            if (entry) {
              return { kind: 'item' as const, resolved: entry.resolved };
            }
          }
          cur = cur.parent;
        }
      }
      return null;
    };

    const onPointerDown = (e: PointerEvent) => {
      pointerDownPos.set(e.clientX, e.clientY);
      isPointerDragging = true;
      bumpActivity(2000);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (isPointerDragging) {
        renderer.domElement.style.cursor = 'grabbing';
        return;
      }
      const now = performance.now();
      if (now - lastHoverCheckMs < 75) return;
      lastHoverCheckMs = now;
      const target = resolveRaycastTarget(e.clientX, e.clientY);
      renderer.domElement.style.cursor = target ? 'pointer' : 'grab';
    };
    const onPointerUp = (e: PointerEvent) => {
      isPointerDragging = false;
      renderer.domElement.style.cursor = 'grab';
      if (e.button !== 0) return;
      const dist = Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y);
      if (dist > 6) return;

      const hit = resolveRaycastTarget(e.clientX, e.clientY);
      if (!hit) {
        stateRef.current.onSelectItem(null);
        stateRef.current.onSelectSmartDevice?.(null);
        return;
      }
      if (hit.kind === 'smart_device') {
        stateRef.current.onSelectItem(null);
        stateRef.current.onSelectSmartDevice?.(hit.device);
        return;
      }
      stateRef.current.onSelectSmartDevice?.(null);
      stateRef.current.onSelectItem(hit.resolved);
    };
    renderer.domElement.style.cursor = 'grab';
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const resizeObserver = new ResizeObserver(() => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w <= 0 || h <= 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, qualityCfgRef.current.maxDpr));
      renderer.setSize(w, h);
      bumpActivity(1200);
    });
    resizeObserver.observe(container);

    // 持久化 DOM 对象池（消除每帧 innerHTML 销毁重建）
    const labelPool = new Map<string, PooledLabelNode>();
    const svgPool = new Map<string, PooledSvgNode>();

    const clearOverlayPools = () => {
      for (const node of labelPool.values()) node.el.remove();
      labelPool.clear();
      for (const node of svgPool.values()) {
        node.line.remove();
        node.dot.remove();
      }
      svgPool.clear();
    };

    const tempVec = new THREE.Vector3();

    const updateAnnotationsOverlay = () => {
      const svg = svgOverlayRef.current;
      const labelRoot = labelsContainerRef.current;
      if (!svg || !labelRoot) return;

      const {
        compiled: curCompiled,
        smartState: curSmart,
        showAnnotations: showAnn,
        mepHighlight: mepHi,
        selectedItemId: selId,
      } = stateRef.current;

      const morph = blueprintMorphRef.current;
      const morphStatus = morph?.getStatus();
      if (
        morphStatus &&
        (morphStatus.viewMode === '2d' || (morphStatus.active && morphStatus.annotationOpacity < 0.05))
      ) {
        if (labelPool.size > 0 || svgPool.size > 0) clearOverlayPools();
        labelRoot.style.opacity = '0';
        return;
      }
      labelRoot.style.opacity =
        morphStatus && morphStatus.active ? String(morphStatus.annotationOpacity) : '1';

      if (!showAnn && !selId && !mepHi) {
        if (labelPool.size > 0 || svgPool.size > 0) clearOverlayPools();
        return;
      }

      const w = container.clientWidth;
      const h = container.clientHeight;
      const tags: ProjectedTag[] = [];

      const projectPoint = (wx: number, wy: number, wz: number, liftPx: number) => {
        tempVec.set(wx, wy, wz).project(camera);
        if (tempVec.z < -1 || tempVec.z > 1) return null;
        const sx = (tempVec.x * 0.5 + 0.5) * w;
        const sy = (-tempVec.y * 0.5 + 0.5) * h;
        if (sx < 36 || sx > w - 36 || sy < 56 || sy > h - 48) return null;
        return { anchorX: sx, anchorY: sy, labelX: sx, labelY: Math.max(66, sy - liftPx) };
      };

      if (showAnn && !mepHi) {
        for (const r of curCompiled.roomMetrics) {
          const isAlertRoom = curSmart.security.activeAlert?.roomId === r.id;
          if (!ROOFTOP_TYPES.has(r.type) && !isAlertRoom) continue;
          const roofHeightM = mm(Math.min(r.ceilingHeightMm, 2500)) + 0.14;
          const p = projectPoint(mm(r.centroidMm[0]), roofHeightM, mm(r.centroidMm[1]), 0);
          if (!p) continue;
          const roomEnv = curSmart.rooms[r.id];
          const lightOn = curSmart.lights.some((l) => l.roomId === r.id && l.on);
          const acActive = curSmart.acs.some((a) => a.roomId === r.id && a.on);
          tags.push({
            id: `room_${r.id}`,
            kind: 'rooftop',
            roomId: r.id,
            title: r.name,
            tempText: roomEnv ? `${roomEnv.tempC.toFixed(1)}°` : undefined,
            lit: lightOn,
            acActive,
            alert: isAlertRoom,
            ...p,
          });
        }
      }

      if (mepHi) {
        const built = builtRef.current;
        for (const item of curCompiled.resolvedItems) {
          if (item.asset.category !== 'mep') continue;
          if (item.asset.mountType === 'ceiling') continue;
          const entry = built?.itemGroups.get(item.spec.id);
          if (entry && !entry.group.visible) continue;
          const p = projectPoint(
            mm(item.worldCenterMm.x),
            mm(item.worldCenterMm.y),
            mm(item.worldCenterMm.z),
            44
          );
          if (!p) continue;
          tags.push({
            id: `mep_${item.spec.id}`,
            kind: 'mep',
            title: item.spec.label ?? item.asset.nameZh,
            subtitle: `H=${Math.round(item.elevationMm)}mm`,
            ...p,
          });
        }
      }

      if (selId) {
        const sel = curCompiled.resolvedItems.find((i) => i.spec.id === selId);
        if (sel) {
          const p = projectPoint(
            mm(sel.worldCenterMm.x),
            mm(sel.worldCenterMm.y + sel.size.height * 0.35),
            mm(sel.worldCenterMm.z),
            52
          );
          if (p) {
            tags.push({
              id: `sel_${sel.spec.id}`,
              kind: 'selected',
              title: sel.spec.label ?? sel.asset.nameZh,
              subtitle: `${sel.size.width}×${sel.size.depth}×${sel.size.height}`,
              ...p,
            });
          }
        }
      }

      tags.sort((a, b) => a.labelX - b.labelX);
      for (let i = 1; i < tags.length; i++) {
        for (let j = Math.max(0, i - 3); j < i; j++) {
          if (
            Math.abs(tags[i].labelX - tags[j].labelX) < 96 &&
            Math.abs(tags[i].labelY - tags[j].labelY) < 34
          ) {
            tags[i].labelY = Math.max(64, tags[j].labelY - 36);
          }
        }
      }

      const activeLabelIds = new Set<string>();
      const activeSvgIds = new Set<string>();

      for (const t of tags) {
        activeLabelIds.add(t.id);
        const qx = Math.round(t.labelX * 2) / 2;
        const qy = Math.round(t.labelY * 2) / 2;
        const posKey = `${qx},${qy}`;

        let pooled = labelPool.get(t.id);
        if (!pooled || pooled.kind !== t.kind) {
          if (pooled) pooled.el.remove();
          const el =
            t.kind === 'rooftop'
              ? document.createElement('button')
              : document.createElement('div');
          if (t.kind === 'rooftop') {
            (el as HTMLButtonElement).type = 'button';
            el.dataset.roomId = t.roomId ?? '';
            const dot = document.createElement('span');
            const roomSpan = document.createElement('span');
            roomSpan.className = 'roof-room';
            const tempSpan = document.createElement('span');
            tempSpan.className = 'roof-temp';
            el.append(dot, roomSpan, tempSpan);
          } else {
            const titleSpan = document.createElement('span');
            titleSpan.className = 'callout-title';
            const subSpan = document.createElement('span');
            subSpan.className = 'callout-sub';
            el.append(titleSpan, subSpan);
          }
          labelRoot.appendChild(el);
          pooled = { el, kind: t.kind, contentKey: '', posKey: '' };
          labelPool.set(t.id, pooled);
        }

        const contentKey =
          t.kind === 'rooftop'
            ? `r|${t.roomId ?? ''}|${t.title}|${t.tempText ?? ''}|${t.alert ? 1 : 0}|${t.acActive ? 1 : 0}|${t.lit ? 1 : 0}`
            : `c|${t.kind}|${t.title}|${t.subtitle ?? ''}`;

        if (pooled.contentKey !== contentKey) {
          pooled.contentKey = contentKey;
          if (t.kind === 'rooftop') {
            pooled.el.dataset.roomId = t.roomId ?? '';
            const stateCls = t.alert
              ? 'is-alert'
              : t.acActive
                ? 'is-cool'
                : t.lit
                  ? 'is-warm'
                  : '';
            pooled.el.className = stateCls ? `rooftop-temp-pill ${stateCls}` : 'rooftop-temp-pill';
            const dot = pooled.el.children[0] as HTMLElement;
            const roomSpan = pooled.el.children[1] as HTMLElement;
            const tempSpan = pooled.el.children[2] as HTMLElement;
            dot.className = t.alert
              ? 'roof-dot alert'
              : t.acActive
                ? 'roof-dot cool'
                : t.lit
                  ? 'roof-dot warm'
                  : 'roof-dot';
            roomSpan.textContent = t.title;
            tempSpan.textContent = t.tempText ?? '';
            tempSpan.style.display = t.tempText ? '' : 'none';
          } else {
            pooled.el.className =
              t.kind === 'selected'
                ? 'callout-pill callout-selected'
                : 'callout-pill callout-mep';
            const titleSpan = pooled.el.children[0] as HTMLElement;
            const subSpan = pooled.el.children[1] as HTMLElement;
            titleSpan.textContent = t.title;
            subSpan.textContent = t.subtitle ?? '';
            subSpan.style.display = t.subtitle ? '' : 'none';
          }
        }

        if (pooled.posKey !== posKey) {
          pooled.posKey = posKey;
          pooled.el.style.transform =
            t.kind === 'rooftop'
              ? `translate3d(${qx}px, ${qy}px, 0) translate(-50%, -50%)`
              : `translate3d(${qx}px, ${qy}px, 0) translate(-50%, -100%)`;
        }

        if (t.kind !== 'rooftop') {
          activeSvgIds.add(t.id);
          const ax = Math.round(t.anchorX * 2) / 2;
          const ay = Math.round(t.anchorY * 2) / 2;
          const svgPosKey = `${ax},${ay},${qx},${qy}`;
          let svgNode = svgPool.get(t.id);
          if (!svgNode) {
            const line = document.createElementNS(SVG_NS, 'line');
            line.setAttribute('stroke', 'rgba(56, 189, 248, 0.85)');
            line.setAttribute('stroke-width', '1');
            line.setAttribute('stroke-dasharray', '2,2');
            const dot = document.createElementNS(SVG_NS, 'circle');
            dot.setAttribute('r', '3.2');
            dot.setAttribute('fill', '#38bdf8');
            svg.append(line, dot);
            svgNode = { line, dot, posKey: '' };
            svgPool.set(t.id, svgNode);
          }
          if (svgNode.posKey !== svgPosKey) {
            svgNode.posKey = svgPosKey;
            svgNode.line.setAttribute('x1', String(ax));
            svgNode.line.setAttribute('y1', String(ay));
            svgNode.line.setAttribute('x2', String(qx));
            svgNode.line.setAttribute('y2', String(qy + 12));
            svgNode.dot.setAttribute('cx', String(ax));
            svgNode.dot.setAttribute('cy', String(ay));
          }
        }
      }

      for (const [id, node] of labelPool.entries()) {
        if (!activeLabelIds.has(id)) {
          node.el.remove();
          labelPool.delete(id);
        }
      }
      for (const [id, node] of svgPool.entries()) {
        if (!activeSvgIds.has(id)) {
          node.line.remove();
          node.dot.remove();
          svgPool.delete(id);
        }
      }
    };

    let rafId = 0;
    let disposed = false;
    let lastCamPosKey = '';
    let frameCounter = 0;
    const startMs = performance.now();
    let prevRenderMs = startMs;

    const finalIsoPosVec = new THREE.Vector3();
    const finalIsoTargetVec = new THREE.Vector3();

    const animate = () => {
      if (disposed || document.hidden) {
        rafId = 0;
        return;
      }
      rafId = requestAnimationFrame(animate);

      const now = performance.now();
      const q = qualityCfgRef.current;
      const curState = stateRef.current;
      const morph = blueprintMorphRef.current;
      const morphActiveNow = Boolean(morph?.isActive());
      const solarMoving = Math.abs(curSolarHourRef.current - curState.solarHour) > 0.015;
      const weatherAnimating = curState.weather !== 'clear';
      const isBurstActive =
        morphActiveNow ||
        camAnimRef.current.active ||
        solarMoving ||
        weatherAnimating ||
        now < activeBurstUntilRef.current ||
        Boolean(curState.smartState.security.activeAlert);

      if (!isBurstActive && q.idleFps < 60) {
        const minIntervalMs = 1000 / q.idleFps;
        if (now - prevRenderMs < minIntervalMs) {
          return;
        }
      }

      const dt = Math.min(0.08, Math.max(0.001, (now - prevRenderMs) / 1000));
      const elapsed = (now - startMs) / 1000;
      prevRenderMs = now;
      frameCounter += 1;

      const built = builtRef.current;
      const cx = mm(curState.compiled.boundsMm.centerX);
      const cz = mm(curState.compiled.boundsMm.centerY);
      const span = Math.max(
        mm(curState.compiled.boundsMm.width),
        mm(curState.compiled.boundsMm.depth),
        6
      );
      const isoDist = span * 1.66;
      finalIsoPosVec.set(cx + isoDist * 0.64, isoDist * 0.78, cz + isoDist * 0.74);
      finalIsoTargetVec.set(cx - span * 0.14, 0.12, cz + span * 0.05);

      let morphSmartIgnition = 1;
      let isMorphRunning = false;
      let activeViewMode: ViewDimensionMode = '3d';
      if (morph) {
        const mStatus = morph.update(
          dt,
          curState.theme,
          built,
          camera,
          controls.target,
          finalIsoPosVec,
          finalIsoTargetVec,
          32
        );
        isMorphRunning = mStatus.active;
        activeViewMode = mStatus.viewMode;
        morphSmartIgnition = mStatus.smartIgnition;
        if (morphBarRef.current) {
          morphBarRef.current.style.width = `${Math.round(mStatus.progress * 100)}%`;
        }
        const hudKey = `${mStatus.active}:${mStatus.viewMode}:${mStatus.direction}:${mStatus.stageId}`;
        if (hudKey !== lastMorphHudKeyRef.current) {
          lastMorphHudKeyRef.current = hudKey;
          setMorphHud({
            active: mStatus.active,
            viewMode: mStatus.viewMode,
            direction: mStatus.direction,
            stageId: mStatus.stageId,
            stageIndex: mStatus.stageIndex,
            stageLabel: mStatus.stageLabel,
          });
        }
      }

      // 2D 平面图静态模式下禁用旋转、左键改为图纸平移，还原真正 CAD 平面交互；3D 模式恢复自由旋转
      const isStatic2D = !isMorphRunning && activeViewMode === '2d';
      if (controls.enableRotate === isStatic2D) {
        controls.enableRotate = !isStatic2D;
        controls.mouseButtons.LEFT = isStatic2D ? THREE.MOUSE.PAN : THREE.MOUSE.ROTATE;
      }

      if (!isMorphRunning && camAnimRef.current.active) {
        camera.position.lerp(camAnimRef.current.pos, 0.12);
        controls.target.lerp(camAnimRef.current.target, 0.12);
        if (Math.abs(camera.fov - camAnimRef.current.fov) > 0.1) {
          camera.fov += (camAnimRef.current.fov - camera.fov) * 0.14;
          camera.updateProjectionMatrix();
        }
        if (
          camera.position.distanceTo(camAnimRef.current.pos) < 0.03 &&
          controls.target.distanceTo(camAnimRef.current.target) < 0.03
        ) {
          camAnimRef.current.active = false;
        }
      }

      controls.update();

      if (built && curState.wallMode === 'cutaway') {
        const key = `${Math.round(camera.position.x * 2)},${Math.round(camera.position.z * 2)}`;
        if (key !== lastCamPosKey) {
          lastCamPosKey = key;
          const cutWalls = built.architecture.setWallDisplayMode('cutaway', camera.position);
          cutWallIdsRef.current = cutWalls;
          built.syncCutawayWallAttachments(
            cutWalls,
            curState.compiled.standards.architecture.cutawayWallHeight
          );
        }
      }

      // 物理太阳/月亮轨迹平滑过渡 + 实时天气光学调制
      const hourDiff = curState.solarHour - curSolarHourRef.current;
      if (Math.abs(hourDiff) > 0.004) {
        curSolarHourRef.current += hourDiff * Math.min(1, dt * 5.2);
      } else {
        curSolarHourRef.current = curState.solarHour;
      }

      const weatherOut = weatherRef.current?.update(
        curState.weather,
        curState.theme,
        dt,
        elapsed,
        scene
      );
      const lightningFlash = weatherOut?.lightningFlash ?? 0;

      const solar = computePhysicalSolarLighting(curSolarHourRef.current, curState.weather);
      const sunDist = span * 1.95;

      // 动态更新太阳/月亮平行光空间位置与真实长短投影
      keyLight.position.set(
        cx + solar.sunDir.x * sunDist,
        Math.max(2.1, solar.sunDir.y * sunDist),
        cz + solar.sunDir.z * sunDist
      );
      keyLight.target.position.set(cx, 0, cz);
      keyLight.color.copy(solar.keyColor);
      keyLight.intensity = solar.keyIntensity + lightningFlash * 1.9;

      hemi.color.copy(solar.hemiSkyColor);
      hemi.groundColor.copy(solar.hemiGroundColor);
      hemi.intensity = solar.hemiIntensity + lightningFlash * 0.48;

      fillLight.color.copy(solar.fillColor);
      fillLight.intensity = solar.fillIntensity;
      fillLight.position.set(
        cx - solar.sunDir.x * span * 1.4,
        span * 0.9,
        cz - solar.sunDir.z * span * 1.4
      );

      rimLight.color.copy(solar.rimColor);
      rimLight.intensity = solar.rimIntensity;
      rimLight.position.set(
        cx - solar.sunDir.x * span * 1.1,
        span * 0.65,
        cz - solar.sunDir.z * span * 1.5
      );

      (ground.material as THREE.ShadowMaterial).opacity = solar.shadowOpacity;
      renderer.toneMappingExposure = solar.exposure;
      scene.environmentIntensity = solar.envIntensity;

      pedestalRef.current?.update(curState.theme, curState.weather, elapsed);

      const solarBeamCtx: SolarBeamContext = {
        sunDir: solar.sunDir,
        elevationDeg: solar.elevationDeg,
        colorHex: solar.beamColorHex,
        intensity: solar.beamIntensity,
        weatherFactor: solar.weatherFactor,
      };

      const smartFx = smartEffectsRef.current;
      if (smartFx) {
        const holdDark =
          activeViewMode === '2d' || (isMorphRunning && morphSmartIgnition < 0.02);
        smartFx.root.visible = !holdDark;
        const effectiveSmartState =
          holdDark && darkMorphSmartStateRef.current
            ? darkMorphSmartStateRef.current
            : curState.smartState;
        smartFx.update(
          effectiveSmartState,
          dt,
          elapsed,
          curState.theme,
          cutWallIdsRef.current,
          solarBeamCtx,
          curState.showWifiCoverage
        );

        // 按各房间真实开关状态与色温同步每盏吸顶灯 / 餐厅吊灯灯罩，以及家具/展柜模型本体自带的嵌入式灯槽
        built?.syncFixtureLights(
          effectiveSmartState.lights,
          curState.theme,
          curState.mepHighlight
        );
        built?.syncEmbeddedLightStrips(effectiveSmartState.lightStrips, curState.theme);
      } else {
        built?.syncFixtureLights(
          curState.smartState.lights,
          curState.theme,
          curState.mepHighlight
        );
        built?.syncEmbeddedLightStrips(curState.smartState.lightStrips, curState.theme);
      }

      renderer.render(scene, camera);

      if (isBurstActive || frameCounter % q.overlaySkipFrames === 0) {
        updateAnnotationsOverlay();
      }
    };

    const onVisibilityChange = () => {
      if (disposed) return;
      if (document.hidden) {
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = 0;
        }
      } else {
        prevRenderMs = performance.now();
        bumpActivity(1500);
        if (!rafId) animate();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    animate();

    return () => {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.removeEventListener('start', stopAnim);
      controls.removeEventListener('change', onControlChange);
      controls.dispose();
      clearOverlayPools();
      if (builtRef.current) {
        builtRef.current.disposeDynamicMaterials();
        disposeObjectGeometries(builtRef.current.root);
      }
      smartEffectsRef.current?.dispose();
      blueprintMorphRef.current?.dispose();
      pedestalRef.current?.dispose();
      weatherRef.current?.dispose();
      groundGeo.dispose();
      groundMat.dispose();
      selBoxGeo.dispose();
      selBoxMat.dispose();
      envRT.dispose();
      scene.environment = null;
      scene.fog = null;
      materials.dispose();
      renderer.dispose();
      rendererRef.current = null;
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  // 动态响应画质档位切换
  useEffect(() => {
    const nextQ = resolveRenderQuality(qualityProfile);
    qualityCfgRef.current = nextQ;
    const renderer = rendererRef.current;
    const keyLight = keyLightRef.current;
    if (renderer) {
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, nextQ.maxDpr));
    }
    if (keyLight && keyLight.shadow.mapSize.x !== nextQ.shadowMapSize) {
      keyLight.shadow.mapSize.set(nextQ.shadowMapSize, nextQ.shadowMapSize);
      keyLight.shadow.map?.dispose();
      keyLight.shadow.map = null;
    }
    bumpActivity(1800);
  }, [qualityProfile]);

  useEffect(() => {
    const controls = controlsRef.current;
    if (!controls) return;
    controls.enableZoom = !embedHero;
    controls.enablePan = !embedHero;
  }, [embedHero]);

  useEffect(() => {
    bumpActivity(2600);
  }, [smartState, weather, effectiveSolarHour]);

  // 2. 重建户型几何体 + 沙盘底座 + 3D 天气 + 智能设备特效层
  useEffect(() => {
    const scene = sceneRef.current;
    const materials = materialsRef.current;
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    const keyLight = keyLightRef.current;
    const ground = groundPlaneRef.current;
    if (!scene || !materials || !camera || !controls || !keyLight) return;

    if (builtRef.current) {
      scene.remove(builtRef.current.root);
      builtRef.current.disposeDynamicMaterials();
      disposeObjectGeometries(builtRef.current.root);
      builtRef.current = null;
    }
    if (smartEffectsRef.current) {
      scene.remove(smartEffectsRef.current.root);
      smartEffectsRef.current.dispose();
      smartEffectsRef.current = null;
    }
    if (blueprintMorphRef.current) {
      scene.remove(blueprintMorphRef.current.root);
      blueprintMorphRef.current.dispose();
      blueprintMorphRef.current = null;
    }
    if (pedestalRef.current) {
      scene.remove(pedestalRef.current.root);
      pedestalRef.current.dispose();
      pedestalRef.current = null;
    }
    if (weatherRef.current) {
      scene.remove(weatherRef.current.root);
      weatherRef.current.dispose();
      weatherRef.current = null;
    }

    const built = buildThreeFloorPlan(compiled, materials);
    scene.add(built.root);
    builtRef.current = built;

    const pedestal = createSandboxPedestal(compiled);
    scene.add(pedestal.root);
    pedestalRef.current = pedestal;

    const smartFx = createSmartEffectsController(compiled);
    scene.add(smartFx.root);
    smartEffectsRef.current = smartFx;

    const blueprintMorph = createBlueprintMorphController(compiled);
    scene.add(blueprintMorph.root);
    blueprintMorphRef.current = blueprintMorph;

    // 预构建全关暗态快照，供 2D 平面图扫描拉升阶段暂缓点亮全屋灯光，待收尾阶段再平滑渐亮
    const curSmart = stateRef.current.smartState;
    darkMorphSmartStateRef.current = {
      ...curSmart,
      lights: curSmart.lights.map((l) => ({ ...l, on: false })),
      lightStrips: curSmart.lightStrips.map((s) => ({ ...s, on: false })),
      baseboardStrip: { ...curSmart.baseboardStrip, on: false, brightness: 0 },
      acs: curSmart.acs.map((a) => ({ ...a, on: false })),
      floorHeating: curSmart.floorHeating.map((fh) => ({ ...fh, on: false })),
      floorHeatingPipeVisible: false,
      tvs: curSmart.tvs.map((t) => ({ ...t, on: false })),
    };

    const weatherSys = createWeatherSystem(compiled);
    scene.add(weatherSys.root);
    weatherRef.current = weatherSys;

    const cx = mm(compiled.boundsMm.centerX);
    const cz = mm(compiled.boundsMm.centerY);
    const span = Math.max(mm(compiled.boundsMm.width), mm(compiled.boundsMm.depth), 6);
    // 扩大阴影视锥以完整容纳黄昏低斜阳投射在整块沙盘底座上的长投影
    const halfFrustum = span * 1.18;

    keyLight.target.position.set(cx, 0, cz);
    keyLight.shadow.camera.left = -halfFrustum;
    keyLight.shadow.camera.right = halfFrustum;
    keyLight.shadow.camera.top = halfFrustum;
    keyLight.shadow.camera.bottom = -halfFrustum;
    keyLight.shadow.camera.updateProjectionMatrix();

    if (ground) {
      ground.position.set(cx, pedestal.pedestalBottomY - 0.002, cz);
    }

    const dist = span * 1.66;
    const planPose = blueprintMorph.getPlanCameraPose();
    if (viewDimensionRef.current === '2d') {
      camera.position.copy(planPose.pos);
      controls.target.copy(planPose.target);
      camera.fov = planPose.fov;
      camAnimRef.current.active = false;
      blueprintMorph.skip(built, '2d');
      controls.enableRotate = false;
      controls.mouseButtons.LEFT = THREE.MOUSE.PAN;
    } else if (autoPlayMorphRef.current) {
      camera.position.copy(planPose.pos);
      controls.target.copy(planPose.target);
      camera.fov = planPose.fov;
      camAnimRef.current.active = false;
      controls.enableRotate = true;
      controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
      blueprintMorph.enter3D(stateRef.current.theme, {
        durationSec: morphDurationRef.current,
        holdPlanSec: 0.55,
      });
    } else {
      camera.position.set(cx + dist * 0.64, dist * 0.78, cz + dist * 0.74);
      controls.target.set(cx - span * 0.14, 0.12, cz + span * 0.05);
      camera.fov = 32;
      controls.enableRotate = true;
      controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
    }
    camera.updateProjectionMatrix();
    controls.update();

    const cutWalls = built.architecture.setWallDisplayMode(stateRef.current.wallMode, camera.position);
    cutWallIdsRef.current = cutWalls;
    built.syncCutawayWallAttachments(cutWalls, compiled.standards.architecture.cutawayWallHeight);
    built.setLightingDesignMode(stateRef.current.smartState.lightingDesignMode);
    built.setAcDesignMode(stateRef.current.smartState.acDesignMode);
    built.setLayerVisibility({ ...stateRef.current.layers, edges: stateRef.current.showEdges });
    built.syncFixtureLights(stateRef.current.smartState.lights, stateRef.current.theme, stateRef.current.mepHighlight);
    built.syncEmbeddedLightStrips(stateRef.current.smartState.lightStrips, stateRef.current.theme);
    bumpActivity(autoPlayMorphRef.current ? 3200 : 2500);
  }, [compiled]);

  const refreshDarkMorphState = () => {
    const curSmart = stateRef.current.smartState;
    darkMorphSmartStateRef.current = {
      ...curSmart,
      lights: curSmart.lights.map((l) => ({ ...l, on: false })),
      lightStrips: curSmart.lightStrips.map((s) => ({ ...s, on: false })),
      baseboardStrip: { ...curSmart.baseboardStrip, on: false, brightness: 0 },
      acs: curSmart.acs.map((a) => ({ ...a, on: false })),
      floorHeating: curSmart.floorHeating.map((fh) => ({ ...fh, on: false })),
      floorHeatingPipeVisible: false,
      tvs: curSmart.tvs.map((t) => ({ ...t, on: false })),
    };
  };

  // 2a. 双向「2D 建筑平面图 ⇄ 3D 智控空间」实时切换（借鉴 wy51ai/floorplan-3d 球坐标平滑进出动画）
  useEffect(() => {
    if (prevViewDimensionRef.current === viewDimension) return;
    prevViewDimensionRef.current = viewDimension;

    const morph = blueprintMorphRef.current;
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!morph || !camera || !controls) return;

    refreshDarkMorphState();
    camAnimRef.current.active = false;

    if (viewDimension === '2d') {
      morph.exitTo2D(stateRef.current.theme, camera.position, controls.target, camera.fov, {
        durationSec: morphDurationRef.current,
      });
      bumpActivity(Math.round((morphDurationRef.current ?? 1.4) * 1000) + 600);
    } else {
      controls.enableRotate = true;
      controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
      morph.enter3D(stateRef.current.theme, {
        durationSec: morphDurationRef.current,
        holdPlanSec: 0.08,
      });
      bumpActivity(Math.round((morphDurationRef.current ?? 1.95) * 1000) + 900);
    }
  }, [viewDimension]);

  // 2b. 随时手动重播「2D 建筑平面图 → 3D 智控空间」完整演示动画
  useEffect(() => {
    if (morphTrigger <= 0) return;
    const morph = blueprintMorphRef.current;
    const controls = controlsRef.current;
    if (!morph) return;
    refreshDarkMorphState();
    camAnimRef.current.active = false;
    if (controls) {
      controls.enableRotate = true;
      controls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
    }
    morph.enter3D(stateRef.current.theme, {
      durationSec: morphDurationRef.current,
      holdPlanSec: 0.45,
    });
    bumpActivity(Math.round((morphDurationRef.current ?? 2.4) * 1000) + 900);
  }, [morphTrigger]);

  // 2b. 同步单件资产自定义配色覆写
  const appliedOverridesRef = useRef<Record<string, string>>({});
  useEffect(() => {
    const built = builtRef.current;
    if (!built) return;
    const nextMap = itemColorOverrides ?? {};
    const prevMap = appliedOverridesRef.current;

    for (const prevId of Object.keys(prevMap)) {
      if (!(prevId in nextMap)) {
        built.setItemColorOverride(prevId, null);
      }
    }
    for (const [id, hex] of Object.entries(nextMap)) {
      built.setItemColorOverride(id, hex);
    }
    appliedOverridesRef.current = { ...nextMap };
    bumpActivity(800);
  }, [itemColorOverrides, compiled]);

  // 3. 同步材质主题（物理太阳光照已在 animate 中按 solarHour 与 weather 连续驱动）
  useEffect(() => {
    materialsRef.current?.setTheme(theme);
    bumpActivity(2400);
  }, [theme]);

  useEffect(() => {
    materialsRef.current?.setTranslucentMode(translucentMode);
    bumpActivity(1200);
  }, [translucentMode]);

  useEffect(() => {
    materialsRef.current?.setMepHighlight(mepHighlight);
    bumpActivity(1200);
  }, [mepHighlight]);

  useEffect(() => {
    const built = builtRef.current;
    const camera = cameraRef.current;
    if (!built || !camera) return;
    const cutWalls = built.architecture.setWallDisplayMode(wallMode, camera.position);
    cutWallIdsRef.current = cutWalls;
    built.syncCutawayWallAttachments(cutWalls, compiled.standards.architecture.cutawayWallHeight);
    bumpActivity(1200);
  }, [wallMode, compiled]);

  useEffect(() => {
    builtRef.current?.setLayerVisibility({ ...layers, edges: showEdges });
    bumpActivity(800);
  }, [layers, showEdges]);

  useEffect(() => {
    builtRef.current?.setLightingDesignMode(smartState.lightingDesignMode);
    bumpActivity(1600);
  }, [smartState.lightingDesignMode, compiled]);

  useEffect(() => {
    builtRef.current?.setAcDesignMode(smartState.acDesignMode);
    bumpActivity(1600);
  }, [smartState.acDesignMode, compiled]);

  // 4. 相机预设切换（仅当用户主动点击视角按钮时打断 2D→3D 转换动画）
  useEffect(() => {
    const prev = lastCamPresetTriggerRef.current;
    const userTriggered = prev.preset !== cameraPreset || prev.trigger !== cameraTrigger;
    lastCamPresetTriggerRef.current = { preset: cameraPreset, trigger: cameraTrigger };

    if (!userTriggered && (blueprintMorphRef.current?.isActive() || viewDimensionRef.current === '2d')) {
      return;
    }
    if (userTriggered && (blueprintMorphRef.current?.isActive() || viewDimensionRef.current === '2d')) {
      blueprintMorphRef.current?.skip(builtRef.current, '3d');
      stateRef.current.onViewDimensionChange?.('3d');
    }

    const cx = mm(compiled.boundsMm.centerX);
    const cz = mm(compiled.boundsMm.centerY);
    const span = Math.max(mm(compiled.boundsMm.width), mm(compiled.boundsMm.depth), 6);

    if (cameraPreset === 'iso') {
      const dist = span * 1.66;
      camAnimRef.current = {
        active: true,
        pos: new THREE.Vector3(cx + dist * 0.64, dist * 0.78, cz + dist * 0.74),
        target: new THREE.Vector3(cx - span * 0.14, 0.12, cz + span * 0.05),
        fov: 32,
      };
    } else if (cameraPreset === 'perspective') {
      const dist = span * 1.05;
      camAnimRef.current = {
        active: true,
        pos: new THREE.Vector3(cx + dist * 0.76, dist * 0.44, cz + dist * 0.84),
        target: new THREE.Vector3(cx, 0.55, cz),
        fov: 46,
      };
    } else {
      const dist = span * 2.68;
      camAnimRef.current = {
        active: true,
        pos: new THREE.Vector3(cx, dist, cz + 0.08),
        target: new THREE.Vector3(cx, 0, cz),
        fov: 22,
      };
    }
    bumpActivity(2400);
  }, [cameraPreset, cameraTrigger, compiled]);

  // 5. 平滑聚焦
  useEffect(() => {
    if (!focusPointMm || !cameraRef.current) return;
    if (blueprintMorphRef.current?.isActive() || viewDimensionRef.current === '2d') {
      blueprintMorphRef.current?.skip(builtRef.current, '3d');
      stateRef.current.onViewDimensionChange?.('3d');
    }
    const tx = mm(focusPointMm.x);
    const ty = mm(focusPointMm.y);
    const tz = mm(focusPointMm.z);
    if (focusPointMm.closeUp) {
      const rot = focusPointMm.rotationRad;
      const dx = rot !== undefined ? Math.sin(rot) * 1.15 + Math.cos(rot) * 0.55 : 0.95;
      const dz = rot !== undefined ? Math.cos(rot) * 1.15 - Math.sin(rot) * 0.55 : 1.05;
      camAnimRef.current = {
        active: true,
        pos: new THREE.Vector3(tx + dx, Math.max(1.05, ty + 0.98), tz + dz),
        target: new THREE.Vector3(tx, ty, tz),
        fov: 28,
      };
    } else {
      camAnimRef.current = {
        active: true,
        pos: new THREE.Vector3(tx + 3.6, Math.max(3.0, ty + 3.2), tz + 3.8),
        target: new THREE.Vector3(tx, ty, tz),
        fov: 34,
      };
    }
    bumpActivity(2400);
  }, [focusPointMm]);

  // 6. 选中框（同时支持所有标准资产 + 智能窗帘/摄像头/门锁/门窗磁/烟感水浸）
  useEffect(() => {
    const selBox = selectionBoxRef.current;
    const built = builtRef.current;
    if (!selBox || !built) return;

    let targetObj: THREE.Object3D | null = null;
    if (selectedItemId) {
      targetObj = built.itemGroups.get(selectedItemId)?.group ?? null;
    } else if (selectedSmartDevice && smartEffectsRef.current) {
      targetObj = smartEffectsRef.current.getDeviceObject(
        selectedSmartDevice.kind,
        selectedSmartDevice.entityId,
        selectedSmartDevice.segmentName
      );
    }

    if (!targetObj) {
      selBox.visible = false;
      bumpActivity(600);
      return;
    }

    // 仅统计可见且具实体色彩的网格，排除隐形点击热区与视锥特效线，确保选中框精准贴合硬件本体
    targetObj.updateWorldMatrix(true, true);
    const box = new THREE.Box3();
    const tmpBox = new THREE.Box3();
    targetObj.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !obj.visible) return;
      const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      if (!mat || mat.colorWrite === false) return;
      if (obj.raycast !== THREE.Mesh.prototype.raycast) return;
      tmpBox.setFromObject(obj);
      if (!tmpBox.isEmpty()) box.union(tmpBox);
    });
    if (box.isEmpty()) {
      box.setFromObject(targetObj);
    }
    if (box.isEmpty()) {
      selBox.visible = false;
      return;
    }

    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);
    selBox.position.copy(center);
    selBox.scale.set(
      Math.max(0.12, size.x + 0.05),
      Math.max(0.12, size.y + 0.05),
      Math.max(0.12, size.z + 0.05)
    );
    selBox.visible = true;
    bumpActivity(1200);
  }, [selectedItemId, selectedSmartDevice, compiled]);

  // 7. 注册高清无 UI 渲染出图（本地下载 PNG + 供 Eevee 宿主通过 postMessage 抓图插入方案 PDF）
  useEffect(() => {
    if (!onRegisterExportPng && !onRegisterCaptureSnapshot) return;

    const captureSnapshot = (maxWidth = 2560): SnapshotCaptureResult | null => {
      const renderer = rendererRef.current;
      const scene = sceneRef.current;
      const camera = cameraRef.current;
      const container = containerRef.current;
      if (!renderer || !scene || !camera || !container) return null;

      const cur = stateRef.current;
      const origW = container.clientWidth || 1280;
      const origH = container.clientHeight || 800;
      const origDpr = renderer.getPixelRatio();

      const safeMaxW = Math.max(640, Math.min(3840, maxWidth));
      const scale = Math.min(2, safeMaxW / Math.max(origW, 1));
      const targetW = Math.round(origW * scale);
      const targetH = Math.round(origH * scale);

      renderer.setPixelRatio(1);
      renderer.setSize(targetW, targetH, false);
      renderer.render(scene, camera);

      const outCanvas = document.createElement('canvas');
      outCanvas.width = targetW;
      outCanvas.height = targetH;
      const ctx = outCanvas.getContext('2d');
      if (ctx) {
        const bgStops: Record<StudioTheme, [string, string, string]> = {
          night: ['#1b1a1e', '#0e0e11', '#050507'],
          mist: ['#8fa3bc', '#6f849f', '#536882'],
          sunny: ['#b4bec8', '#8e9ba8', '#6a7886'],
          sunset: ['#c9804b', '#7c4c34', '#1f1b26'],
        };
        const [c0, c1, c2] = bgStops[cur.theme];
        const grad = ctx.createRadialGradient(
          targetW * 0.52,
          targetH * 0.44,
          targetW * 0.04,
          targetW * 0.52,
          targetH * 0.48,
          targetW * 0.78
        );
        grad.addColorStop(0, c0);
        grad.addColorStop(0.55, c1);
        grad.addColorStop(1, c2);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(renderer.domElement, 0, 0, targetW, targetH);
      }

      // 立即恢复实时视口尺寸与 DPR
      renderer.setPixelRatio(origDpr);
      renderer.setSize(origW, origH, false);
      renderer.render(scene, camera);

      return {
        dataUrl: outCanvas.toDataURL('image/png'),
        width: targetW,
        height: targetH,
      };
    };

    const exportPng = () => {
      const result = captureSnapshot(2560);
      if (!result) return;
      const cur = stateRef.current;
      const a = document.createElement('a');
      a.href = result.dataUrl;
      a.download = `eevee-3d-${cur.theme}-${cur.weather}-${Math.round(cur.solarHour)}h.png`;
      a.click();
    };

    onRegisterExportPng?.(exportPng);
    onRegisterCaptureSnapshot?.(captureSnapshot);
    return () => {
      onRegisterExportPng?.(null);
      onRegisterCaptureSnapshot?.(null);
    };
  }, [onRegisterExportPng, onRegisterCaptureSnapshot]);

  const handleOverlayClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-room-id]');
    const roomId = btn?.dataset.roomId;
    if (roomId && onSelectRoom) {
      onSelectRoom(roomId);
    }
  };

  const handleSkipMorph = () => {
    const morph = blueprintMorphRef.current;
    if (!morph?.isActive()) return;
    const targetMode = morph.getViewMode();
    morph.skip(builtRef.current, targetMode);
    if (targetMode === '2d') {
      const planPose = morph.getPlanCameraPose();
      camAnimRef.current = {
        active: true,
        pos: planPose.pos,
        target: planPose.target,
        fov: planPose.fov,
      };
    } else {
      const cx = mm(compiled.boundsMm.centerX);
      const cz = mm(compiled.boundsMm.centerY);
      const span = Math.max(mm(compiled.boundsMm.width), mm(compiled.boundsMm.depth), 6);
      const dist = span * 1.66;
      camAnimRef.current = {
        active: true,
        pos: new THREE.Vector3(cx + dist * 0.64, dist * 0.78, cz + dist * 0.74),
        target: new THREE.Vector3(cx - span * 0.14, 0.12, cz + span * 0.05),
        fov: 32,
      };
    }
    const nextStage = targetMode === '2d' ? 'plan_2d' : 'complete';
    lastMorphHudKeyRef.current = `false:${targetMode}:${morph.getStatus().direction}:${nextStage}`;
    setMorphHud({
      active: false,
      viewMode: targetMode,
      direction: morph.getStatus().direction,
      stageId: nextStage,
      stageIndex: targetMode === '2d' ? 1 : 4,
      stageLabel: '',
    });
    bumpActivity(1800);
  };

  return (
    <div
      className="viewport-root"
      onWheel={
        embedHero && onHeroWheel
          ? (e) => {
              onHeroWheel(e.deltaY);
            }
          : undefined
      }
    >
      <div ref={containerRef} className="viewport-canvas" />
      <svg ref={svgOverlayRef} className="callout-svg" />
      <div ref={labelsContainerRef} className="callout-layer" onClick={handleOverlayClick} />
      {!embedHero && morphHud.active && (
        <div className="morph-stage-hud glass-pill" role="status" aria-live="polite">
          <span className="morph-stage-dot" />
          <span className="morph-stage-badge">
            {morphHud.direction === 'to_2d' ? '3D → 2D' : '2D → 3D'}
          </span>
          <span className="morph-stage-label">{morphHud.stageLabel}</span>
          <div className="morph-progress-track">
            <div ref={morphBarRef} className="morph-progress-fill" />
          </div>
          <button
            type="button"
            className="morph-skip-btn"
            onClick={handleSkipMorph}
            title="跳过过渡动画"
          >
            跳过
          </button>
        </div>
      )}
      {!embedHero && !morphHud.active && morphHud.viewMode === '2d' && (
        <div className="morph-stage-hud morph-2d-bar glass-pill">
          <span className="morph-stage-badge">2D 建筑平面图</span>
          <span className="morph-stage-hint">拖动平移 · 滚轮缩放 · 快捷键 T</span>
          <button
            type="button"
            className="morph-enter-3d-btn"
            onClick={() => onViewDimensionChange?.('3d')}
          >
            升维进入 3D →
          </button>
        </div>
      )}
    </div>
  );
};
