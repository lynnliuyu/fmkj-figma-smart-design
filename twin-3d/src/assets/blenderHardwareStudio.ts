import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { getSharedGlbLoader } from '../core/glbAdapter';
import type { BlenderHardwareAsset, BlenderHardwareCameraPreset } from './blenderHardwareCatalog';

export type HardwareStudioStatus = 'loading' | 'ready' | 'error';
export type HardwareCameraViewKey = 'hero' | 'front' | 'macro';

export interface HardwareStudioTelemetry {
  modelId: string;
  glbUrl: string;
  status: HardwareStudioStatus;
  meshes: number;
  triangles: number;
  materials: number;
  drawCalls: number;
  loadMs: number;
  errorMessage?: string;
}

function framingDistance(camera: THREE.PerspectiveCamera, bounds: THREE.Box3, fillFactor = 0.78): number {
  const center = bounds.getCenter(new THREE.Vector3());
  const inverse = camera.quaternion.clone().invert();
  const tanY = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) * fillFactor;
  const tanX = tanY * Math.max(0.2, camera.aspect);
  let distance = 0;
  for (const x of [bounds.min.x, bounds.max.x]) {
    for (const y of [bounds.min.y, bounds.max.y]) {
      for (const z of [bounds.min.z, bounds.max.z]) {
        const p = new THREE.Vector3(x, y, z).sub(center).applyQuaternion(inverse);
        distance = Math.max(distance, p.z + Math.max(Math.abs(p.x) / tanX, Math.abs(p.y) / tanY));
      }
    }
  }
  return Math.max(0.05, distance);
}

function disposeObject3D(root: THREE.Object3D): void {
  const geos = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  const texs = new Set<THREE.Texture>();
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (obj.geometry) geos.add(obj.geometry);
    const list = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const mat of list) {
      if (!mat) continue;
      mats.add(mat);
      const record = mat as unknown as Record<string, unknown>;
      for (const val of Object.values(record)) {
        if (val instanceof THREE.Texture) texs.add(val);
      }
    }
  });
  for (const t of texs) t.dispose();
  for (const m of mats) m.dispose();
  for (const g of geos) g.dispose();
}

/**
 * Apple 级影棚柔光箱转台控制器（专用于 Blender 原生 Draco GLB 智能硬件精模展示）：
 * - 直接复用 `getSharedGlbLoader()`（绑定本地 `./draco/` 离线解码器 + Meshopt，严格 0 CDN）；
 * - 100% 保留 Blender 导出原生 PBR 材质（Clearcoat / Transmission / Emissive / AG 蚀刻金属），
 *   绝不覆盖白模或陶土色槽；
 * - 配置中性柔光箱 PMREM + 三点影棚布光（暖中性主柔光、冷灰侧补光、CNC 钻切轮廓背光）。
 */
export function createBlenderHardwareStudio(host: HTMLElement) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const roomEnv = new RoomEnvironment();
  const envRt = pmrem.fromScene(roomEnv, 0.04);
  roomEnv.dispose();
  pmrem.dispose();
  scene.environment = envRt.texture;
  scene.environmentIntensity = 0.88;

  // 影棚三点柔光箱布光：突出 2.5D 玻璃微反光、CNC 钻切高光边与 AG 磨砂细腻颗粒
  const keyLight = new THREE.DirectionalLight(0xfff7ee, 2.05);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.bias = -0.0003;
  keyLight.shadow.radius = 4;

  const fillLight = new THREE.DirectionalLight(0xdcebff, 0.95);
  const rimLight = new THREE.DirectionalLight(0xeef6ff, 2.25);
  const hemiLight = new THREE.HemisphereLight(0xf3f7ff, 0x3b404c, 0.58);

  // 极简悬浮亚光展示阴影承接面（置于硬件下方 26mm 处，提供悬浮空间纵深）
  const shadowGeo = new THREE.PlaneGeometry(1, 1);
  const shadowMat = new THREE.ShadowMaterial({ opacity: 0.28 });
  const shadowFloor = new THREE.Mesh(shadowGeo, shadowMat);
  shadowFloor.rotation.x = -Math.PI / 2;
  shadowFloor.receiveShadow = true;

  // 极简微光底座薄环（哑光石墨金属细环，烘托产品影棚感而不抢主体）
  const ringGeo = new THREE.RingGeometry(0.47, 0.5, 64);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x7dd3fc,
    transparent: true,
    opacity: 0.16,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const studioRing = new THREE.Mesh(ringGeo, ringMat);
  studioRing.rotation.x = -Math.PI / 2;

  const modelRoot = new THREE.Group();
  modelRoot.name = 'blender_hardware_root';

  scene.add(keyLight, keyLight.target, fillLight, rimLight, hemiLight, shadowFloor, studioRing, modelRoot);

  const camera = new THREE.PerspectiveCamera(28, 1, 0.001, 50);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.1;
  controls.zoomSpeed = 0.72;
  controls.rotateSpeed = 0.78;
  controls.enablePan = true;

  let activeAsset: BlenderHardwareAsset | null = null;
  let activeBounds: THREE.Box3 | null = null;
  let activePreset: HardwareCameraViewKey = 'hero';
  let loadSerial = 0;
  let rafId = 0;
  let lastMs = performance.now();
  let disposed = false;

  const scheduleRender = () => {
    if (!disposed && !rafId) {
      rafId = requestAnimationFrame(renderFrame);
    }
  };

  const renderFrame = (now: number) => {
    rafId = 0;
    if (disposed) return;
    const dt = Math.min(0.08, Math.max(0, (now - lastMs) / 1000));
    lastMs = now;
    const moved = controls.update(dt);
    renderer.render(scene, camera);
    if (moved || controls.autoRotate) {
      scheduleRender();
    }
  };

  controls.addEventListener('change', scheduleRender);

  const applyCameraPreset = (presetKey: HardwareCameraViewKey) => {
    activePreset = presetKey;
    if (!activeAsset || !activeBounds || activeBounds.isEmpty()) return;

    const preset: BlenderHardwareCameraPreset =
      presetKey === 'front'
        ? { azimuthDeg: 0, elevationDeg: 2, distanceScale: 1.04 }
        : presetKey === 'macro'
          ? activeAsset.macroAngle
          : activeAsset.heroAngle;

    const center = activeBounds.getCenter(new THREE.Vector3());
    const size = activeBounds.getSize(new THREE.Vector3());
    const maxSpan = Math.max(size.x, size.y, size.z, 0.05);

    const az = THREE.MathUtils.degToRad(preset.azimuthDeg);
    const el = THREE.MathUtils.degToRad(preset.elevationDeg);
    const dir = new THREE.Vector3(
      Math.sin(az) * Math.cos(el),
      Math.sin(el),
      Math.cos(az) * Math.cos(el),
    ).normalize();

    controls.target.copy(center);
    camera.position.copy(center).add(dir);
    camera.lookAt(center);

    const baseDist = framingDistance(camera, activeBounds, 0.78);
    const dist = baseDist * preset.distanceScale;
    camera.position.copy(center).addScaledVector(dir, dist);
    camera.near = Math.max(0.001, maxSpan * 0.01);
    camera.far = Math.max(10, dist * 14);
    camera.updateProjectionMatrix();

    controls.minDistance = maxSpan * 0.42;
    controls.maxDistance = Math.max(maxSpan * 5.5, dist * 2.8);
    controls.update();

    // 随模型尺寸自适应三点柔光灯与阴影平面
    const floorY = activeBounds.min.y - maxSpan * 0.14;
    shadowFloor.position.set(center.x, floorY, center.z);
    shadowFloor.scale.setScalar(maxSpan * 6);
    studioRing.position.set(center.x, floorY + 0.0005, center.z);
    studioRing.scale.setScalar(maxSpan * 1.38);

    keyLight.target.position.copy(center);
    keyLight.position.set(-1.35, 1.85, 2.25).multiplyScalar(maxSpan).add(center);
    fillLight.position.set(2.15, 0.75, 1.55).multiplyScalar(maxSpan).add(center);
    rimLight.position.set(0.45, 2.1, -2.35).multiplyScalar(maxSpan).add(center);

    Object.assign(keyLight.shadow.camera, {
      left: -maxSpan * 1.4,
      right: maxSpan * 1.4,
      top: maxSpan * 1.4,
      bottom: -maxSpan * 1.4,
      near: maxSpan * 0.2,
      far: maxSpan * 8,
    });
    keyLight.shadow.normalBias = maxSpan * 0.004;
    keyLight.shadow.camera.updateProjectionMatrix();

    renderer.render(scene, camera);
    scheduleRender();
  };

  const clearCurrentModel = () => {
    for (const child of [...modelRoot.children]) {
      modelRoot.remove(child);
      disposeObject3D(child);
    }
    activeBounds = null;
  };

  const resize = () => {
    if (disposed || !host.clientWidth || !host.clientHeight) return;
    renderer.setSize(host.clientWidth, host.clientHeight);
    camera.aspect = host.clientWidth / host.clientHeight;
    camera.updateProjectionMatrix();
    if (activeBounds) {
      applyCameraPreset(activePreset);
    } else {
      renderer.render(scene, camera);
    }
  };

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(host);
  resize();

  return {
    async select(asset: BlenderHardwareAsset, onTelemetry: (telemetry: HardwareStudioTelemetry) => void) {
      const serial = ++loadSerial;
      activeAsset = asset;
      clearCurrentModel();
      const startMs = performance.now();

      onTelemetry({
        modelId: asset.id,
        glbUrl: asset.glbUrl,
        status: 'loading',
        meshes: 0,
        triangles: 0,
        materials: 0,
        drawCalls: 0,
        loadMs: 0,
      });

      try {
        const loader = getSharedGlbLoader();
        const gltf = await loader.loadAsync(asset.glbUrl);
        if (disposed || serial !== loadSerial) {
          disposeObject3D(gltf.scene);
          return;
        }

        const rootObj = gltf.scene;
        let meshes = 0;
        let triangles = 0;
        const matSet = new Set<THREE.Material>();

        rootObj.traverse((node) => {
          if (!(node instanceof THREE.Mesh)) return;
          meshes += 1;
          node.castShadow = true;
          node.receiveShadow = true;

          const geo = node.geometry as THREE.BufferGeometry | undefined;
          if (geo) {
            if (geo.index) {
              triangles += Math.round(geo.index.count / 3);
            } else {
              const posAttr = geo.getAttribute('position');
              if (posAttr) triangles += Math.round(posAttr.count / 3);
            }
          }

          const matList = Array.isArray(node.material) ? node.material : [node.material];
          for (const mat of matList) {
            if (!mat) continue;
            matSet.add(mat);
            // 保留 Blender 原生 PBR 属性，仅确保环境贴图增益正常以展现钻切金属与玻璃光泽
            if (mat instanceof THREE.MeshStandardMaterial) {
              if (mat.envMapIntensity === undefined || mat.envMapIntensity <= 0) {
                mat.envMapIntensity = 1.0;
              }
              mat.needsUpdate = true;
            }
          }
        });

        // 居中模型至影棚原点，完整保留真实米制比例与 +Z 正面朝向
        rootObj.updateMatrixWorld(true);
        const rawBounds = new THREE.Box3().setFromObject(rootObj);
        const rawCenter = rawBounds.getCenter(new THREE.Vector3());
        rootObj.position.sub(rawCenter);
        modelRoot.add(rootObj);
        modelRoot.updateMatrixWorld(true);

        activeBounds = new THREE.Box3().setFromObject(modelRoot);
        applyCameraPreset('hero');

        const drawCalls = renderer.info.render.calls;
        onTelemetry({
          modelId: asset.id,
          glbUrl: asset.glbUrl,
          status: 'ready',
          meshes,
          triangles,
          materials: matSet.size,
          drawCalls,
          loadMs: Math.round(performance.now() - startMs),
        });
      } catch (err) {
        if (disposed || serial !== loadSerial) return;
        onTelemetry({
          modelId: asset.id,
          glbUrl: asset.glbUrl,
          status: 'error',
          meshes: 0,
          triangles: 0,
          materials: 0,
          drawCalls: 0,
          loadMs: Math.round(performance.now() - startMs),
          errorMessage: err instanceof Error ? err.message : String(err),
        });
      }
    },
    setPreset(preset: HardwareCameraViewKey) {
      controls.autoRotate = false;
      applyCameraPreset(preset);
    },
    setAutoRotate(on: boolean) {
      controls.autoRotate = on;
      controls.autoRotateSpeed = 1.65;
      scheduleRender();
    },
    reset() {
      controls.autoRotate = false;
      applyCameraPreset('hero');
    },
    dispose() {
      disposed = true;
      loadSerial += 1;
      resizeObserver.disconnect();
      controls.removeEventListener('change', scheduleRender);
      controls.dispose();
      if (rafId) cancelAnimationFrame(rafId);
      clearCurrentModel();
      shadowGeo.dispose();
      shadowMat.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      envRt.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
