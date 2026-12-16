import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { getSharedGlbLoader } from '../core/glbAdapter';
import type { BlenderHardwareAsset, BlenderHardwareCameraPreset } from './blenderHardwareCatalog';
import { framingDistance } from './builderPrimitives';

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

function disposeObject3D(root: THREE.Object3D): void {
  const geos = new Set<THREE.BufferGeometry>(), mats = new Set<THREE.Material>(), texs = new Set<THREE.Texture>();
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (obj.geometry) geos.add(obj.geometry);
    for (const mat of Array.isArray(obj.material) ? obj.material : [obj.material]) {
      if (!mat) continue;
      mats.add(mat);
      for (const val of Object.values(mat as unknown as Record<string, unknown>)) {
        if (val instanceof THREE.Texture) texs.add(val);
      }
    }
  });
  for (const t of texs) t.dispose();
  for (const m of mats) m.dispose();
  for (const g of geos) g.dispose();
}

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
  const pmrem = new THREE.PMREMGenerator(renderer), roomEnv = new RoomEnvironment();
  const envRt = pmrem.fromScene(roomEnv, 0.04);
  roomEnv.dispose();
  pmrem.dispose();
  scene.environment = envRt.texture;
  scene.environmentIntensity = 0.88;

  const keyLight = new THREE.DirectionalLight(0xfff7ee, 2.05);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.bias = -0.0003;
  keyLight.shadow.radius = 4;
  const fillLight = new THREE.DirectionalLight(0xdcebff, 0.95);
  const rimLight = new THREE.DirectionalLight(0xeef6ff, 2.25);
  const hemiLight = new THREE.HemisphereLight(0xf3f7ff, 0x3b404c, 0.58);

  const shadowGeo = new THREE.PlaneGeometry(1, 1), shadowMat = new THREE.ShadowMaterial({ opacity: 0.28 });
  const shadowFloor = new THREE.Mesh(shadowGeo, shadowMat);
  shadowFloor.rotation.x = -Math.PI / 2;
  shadowFloor.receiveShadow = true;

  const ringGeo = new THREE.RingGeometry(0.47, 0.5, 64);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false });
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
  let loadSerial = 0, rafId = 0, lastMs = performance.now(), disposed = false;

  const scheduleRender = () => { if (!disposed && !rafId) rafId = requestAnimationFrame(renderFrame); };
  const renderFrame = (now: number) => {
    rafId = 0;
    if (disposed) return;
    const dt = Math.min(0.08, Math.max(0, (now - lastMs) / 1000));
    lastMs = now;
    const moved = controls.update(dt);
    renderer.render(scene, camera);
    if (moved || controls.autoRotate) scheduleRender();
  };
  controls.addEventListener('change', scheduleRender);

  const applyCameraPreset = (presetKey: HardwareCameraViewKey) => {
    activePreset = presetKey;
    if (!activeAsset || !activeBounds || activeBounds.isEmpty()) return;
    const preset: BlenderHardwareCameraPreset = presetKey === 'front'
      ? { azimuthDeg: 0, elevationDeg: 2, distanceScale: 1.04 }
      : presetKey === 'macro' ? activeAsset.macroAngle : activeAsset.heroAngle;

    const center = activeBounds.getCenter(new THREE.Vector3());
    const size = activeBounds.getSize(new THREE.Vector3());
    const maxSpan = Math.max(size.x, size.y, size.z, 0.05);
    const az = THREE.MathUtils.degToRad(preset.azimuthDeg), el = THREE.MathUtils.degToRad(preset.elevationDeg);
    const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).normalize();

    controls.target.copy(center);
    camera.position.copy(center).add(dir);
    camera.lookAt(center);
    const dist = framingDistance(camera, activeBounds, 0.78) * preset.distanceScale;
    camera.position.copy(center).addScaledVector(dir, dist);
    camera.near = Math.max(0.001, maxSpan * 0.01);
    camera.far = Math.max(10, dist * 14);
    camera.updateProjectionMatrix();
    controls.minDistance = maxSpan * 0.42;
    controls.maxDistance = Math.max(maxSpan * 5.5, dist * 2.8);
    controls.update();

    const lookingUp = preset.elevationDeg < 0;
    const floorY = activeBounds.min.y - maxSpan * 0.14;
    shadowFloor.visible = !lookingUp;
    studioRing.visible = !lookingUp;
    shadowFloor.position.set(center.x, floorY, center.z);
    shadowFloor.scale.setScalar(maxSpan * 6);
    studioRing.position.set(center.x, floorY + 0.0005, center.z);
    studioRing.scale.setScalar(maxSpan * 1.38);

    keyLight.target.position.copy(center);
    keyLight.position.set(-1.35, lookingUp ? -1.55 : 1.85, 2.25).multiplyScalar(maxSpan).add(center);
    fillLight.position.set(2.15, lookingUp ? -0.85 : 0.75, 1.55).multiplyScalar(maxSpan).add(center);
    rimLight.position.set(0.45, lookingUp ? -1.85 : 2.1, -2.35).multiplyScalar(maxSpan).add(center);
    Object.assign(keyLight.shadow.camera, {
      left: -maxSpan * 1.4, right: maxSpan * 1.4, top: maxSpan * 1.4, bottom: -maxSpan * 1.4, near: maxSpan * 0.2, far: maxSpan * 8,
    });
    keyLight.shadow.normalBias = maxSpan * 0.004;
    keyLight.shadow.camera.updateProjectionMatrix();
    renderer.render(scene, camera);
    scheduleRender();
  };

  const clearCurrentModel = () => {
    for (const child of [...modelRoot.children]) { modelRoot.remove(child); disposeObject3D(child); }
    activeBounds = null;
  };

  const resize = () => {
    if (disposed || !host.clientWidth || !host.clientHeight) return;
    renderer.setSize(host.clientWidth, host.clientHeight);
    camera.aspect = host.clientWidth / host.clientHeight;
    camera.updateProjectionMatrix();
    if (activeBounds) applyCameraPreset(activePreset);
    else renderer.render(scene, camera);
  };
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(host);
  resize();

  const makeTelemetry = (asset: BlenderHardwareAsset, status: HardwareStudioStatus, extra?: Partial<HardwareStudioTelemetry>): HardwareStudioTelemetry => ({
    modelId: asset.id, glbUrl: asset.glbUrl, status, meshes: 0, triangles: 0, materials: 0, drawCalls: 0, loadMs: 0, ...extra,
  });

  return {
    async select(asset: BlenderHardwareAsset, onTelemetry: (telemetry: HardwareStudioTelemetry) => void) {
      const serial = ++loadSerial;
      activeAsset = asset;
      clearCurrentModel();
      const startMs = performance.now();
      onTelemetry(makeTelemetry(asset, 'loading'));

      try {
        const gltf = await getSharedGlbLoader().loadAsync(asset.glbUrl);
        if (disposed || serial !== loadSerial) { disposeObject3D(gltf.scene); return; }

        const rootObj = gltf.scene;
        let meshes = 0, triangles = 0;
        const matSet = new Set<THREE.Material>();
        rootObj.traverse((node) => {
          if (!(node instanceof THREE.Mesh)) return;
          meshes += 1;
          node.castShadow = node.receiveShadow = true;
          const geo = node.geometry as THREE.BufferGeometry | undefined;
          if (geo) {
            const count = geo.index ? geo.index.count : (geo.getAttribute('position')?.count ?? 0);
            triangles += Math.round(count / 3);
          }
          for (const mat of Array.isArray(node.material) ? node.material : [node.material]) {
            if (!mat) continue;
            matSet.add(mat);
            if (mat instanceof THREE.MeshStandardMaterial) {
              if (mat.envMapIntensity === undefined || mat.envMapIntensity <= 0) mat.envMapIntensity = 1.0;
              mat.needsUpdate = true;
            }
          }
        });

        rootObj.updateMatrixWorld(true);
        const rawCenter = new THREE.Box3().setFromObject(rootObj).getCenter(new THREE.Vector3());
        rootObj.position.sub(rawCenter);
        modelRoot.add(rootObj);
        modelRoot.updateMatrixWorld(true);
        activeBounds = new THREE.Box3().setFromObject(modelRoot);
        applyCameraPreset('hero');

        onTelemetry(makeTelemetry(asset, 'ready', {
          meshes, triangles, materials: matSet.size, drawCalls: renderer.info.render.calls, loadMs: Math.round(performance.now() - startMs),
        }));
      } catch (err) {
        if (disposed || serial !== loadSerial) return;
        onTelemetry(makeTelemetry(asset, 'error', {
          loadMs: Math.round(performance.now() - startMs), errorMessage: err instanceof Error ? err.message : String(err),
        }));
      }
    },
    setPreset(preset: HardwareCameraViewKey) { controls.autoRotate = false; applyCameraPreset(preset); },
    setAutoRotate(on: boolean) { controls.autoRotate = on; controls.autoRotateSpeed = 1.65; scheduleRender(); },
    reset() { controls.autoRotate = false; applyCameraPreset('hero'); },
    dispose() {
      disposed = true;
      loadSerial += 1;
      resizeObserver.disconnect();
      controls.removeEventListener('change', scheduleRender);
      controls.dispose();
      if (rafId) cancelAnimationFrame(rafId);
      clearCurrentModel();
      shadowGeo.dispose(); shadowMat.dispose(); ringGeo.dispose(); ringMat.dispose();
      envRt.dispose(); renderer.dispose(); renderer.domElement.remove();
    },
  };
}
