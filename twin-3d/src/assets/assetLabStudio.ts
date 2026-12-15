import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { createWhiteModelMaterials } from '../core/materials';
import type { AssetDefinition } from '../core/types';
import { mountLabModel, type ModelSource } from './assetLabModel';
import { createPoweredAssetFxRig, type PoweredAssetFxRig } from './poweredEffects';

// Fit the eight corners in the camera's local basis. A bounding sphere leaves long
// sofas tiny on wide screens and can crop tall wardrobes in a portrait viewport.
function framingDistance(camera: THREE.PerspectiveCamera, bounds: THREE.Box3) {
  const center = bounds.getCenter(new THREE.Vector3());
  const inverse = camera.quaternion.clone().invert();
  const tanY = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5)) * 0.8;
  const tanX = tanY * camera.aspect;
  let distance = 0;
  for (const x of [bounds.min.x, bounds.max.x]) {
    for (const y of [bounds.min.y, bounds.max.y]) {
      for (const z of [bounds.min.z, bounds.max.z]) {
        const p = new THREE.Vector3(x, y, z).sub(center).applyQuaternion(inverse);
        distance = Math.max(distance, p.z + Math.max(Math.abs(p.x) / tanX, Math.abs(p.y) / tanY));
      }
    }
  }
  return distance;
}

/** A single turntable & lighting setup per catalog visit, re-used for every selection. */
export function createCatalogStudio(host: HTMLElement) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.16;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  host.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const env = pmrem.fromScene(room, 0.04);
  room.dispose();
  pmrem.dispose();
  scene.environment = env.texture;
  scene.environmentIntensity = 0.84;
  const key = new THREE.DirectionalLight(0xfff5e8, 2.0);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.bias = -0.0004;
  key.shadow.radius = 4;
  const fill = new THREE.HemisphereLight(0xeef5ff, 0x9c948b, 0.92);
  const rim = new THREE.DirectionalLight(0xe4f0ff, 2.1);
  rim.position.set(1, 2, -3);
  const createTransmissionBackdropTexture = (): THREE.CanvasTexture | null => {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const grad = ctx.createRadialGradient(256, 236, 18, 256, 256, 320);
    grad.addColorStop(0, '#363d4a');
    grad.addColorStop(0.52, '#1f2531');
    grad.addColorStop(1, '#121721');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };
  const transmissionBackdropTex = createTransmissionBackdropTexture();
  const transmissionBackdropFallback = new THREE.Color(0x1f2531);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.24 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  const model = new THREE.Group();
  scene.add(key, key.target, fill, rim, ground, model);
  const materials = createWhiteModelMaterials('night');
  materials.setTranslucentMode(false);
  const camera = new THREE.PerspectiveCamera(32, 1, 0.001, 100);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.11;
  controls.zoomSpeed = 0.75;

  let rig: PoweredAssetFxRig | undefined;
  let selected: AssetDefinition | undefined;
  let disposeModel: (() => void) | undefined;
  let request = 0;
  let last = performance.now();
  const redraw = () => {
    if (!request) request = requestAnimationFrame(render);
  };
  function render(now: number) {
    request = 0;
    const sec = Math.max(0, (now - last) / 1000);
    last = now;
    const moving = controls.update(Math.min(0.08, sec));
    const animating = rig?.update(sec, now / 1000);
    renderer.render(scene, camera);
    if (moving || animating) redraw();
  }
  controls.addEventListener('change', redraw);

  const fit = (reset = false) => {
    if (!selected) return;
    const bounds = new THREE.Box3().setFromObject(model);
    if (bounds.isEmpty()) return;
    const center = bounds.getCenter(new THREE.Vector3());
    const size = bounds.getSize(new THREE.Vector3());
    const scale = Math.max(size.x, size.y, size.z);
    ground.visible = selected.mountType === 'floor' || selected.mountType === 'surface';
    ground.position.set(center.x, bounds.min.y - scale * 0.001, center.z);
    ground.scale.setScalar(scale * 8);
    key.target.position.copy(center);
    key.position.set(-1.1, 3.3, 1.7).multiplyScalar(scale).add(center);
    Object.assign(key.shadow.camera, {
      left: -scale,
      right: scale,
      top: scale,
      bottom: -scale,
      near: scale,
      far: scale * 6,
    });
    key.shadow.normalBias = scale * 0.001;
    key.shadow.camera.updateProjectionMatrix();
    if (rig?.getState().active) {
      const active = rig.root.getObjectByName('fx_active_layer');
      if (active) bounds.expandByObject(active);
    }

    const direction = camera.position.clone().sub(controls.target);
    if (reset) {
      const wall = selected.mountType === 'wall' || selected.mountType === 'opening';
      const elevation =
        selected.mountType === 'ceiling'
          ? -0.6
          : selected.id === 'swimming_pool' || size.y < scale * 0.06
            ? 0.8
            : wall
              ? 0.15
              : 0.38;
      direction.set(wall ? 0.31 : 0.54, elevation, 1);
    }
    direction.normalize();
    bounds.getCenter(controls.target);
    camera.position.copy(controls.target).add(direction);
    camera.lookAt(controls.target);
    const distance = framingDistance(camera, bounds);
    controls.minDistance = scale * 0.1;
    controls.maxDistance = Math.max(scale * 6, distance * 2.5);
    camera.position.copy(controls.target).addScaledVector(direction, distance);
    camera.near = scale * 0.001;
    camera.far = controls.maxDistance * 4;
    camera.updateProjectionMatrix();
    controls.update();
    redraw();
  };

  const resize = () => {
    if (!host.clientWidth || !host.clientHeight) return;
    renderer.setSize(host.clientWidth, host.clientHeight);
    camera.aspect = host.clientWidth / host.clientHeight;
    camera.updateProjectionMatrix();
    fit();
  };
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();

  function clear() {
    if (rig) {
      scene.remove(rig.root);
      rig.dispose();
      rig = undefined;
    }
    disposeModel?.();
    disposeModel = undefined;
    selected = undefined;
  }
  return {
    select(asset: AssetDefinition, report: (source: ModelSource) => void) {
      clear();
      selected = asset;
      disposeModel = mountLabModel(model, asset, materials, (source) => {
        // The pendant GLB preserves its spherical profile inside the linear
        // fixture's catalog envelope. Fit the beam to the actual diffuser.
        if (source === 'glb' && asset.id === 'pendant_light' && rig) {
          const active = rig.getState().active;
          scene.remove(rig.root);
          rig.dispose();
          const box = new THREE.Box3().setFromObject(model);
          const size = box.getSize(new THREE.Vector3()).multiplyScalar(1000);
          rig = createPoweredAssetFxRig(
            asset,
            {
              width: size.x,
              height: size.y,
              depth: size.z,
            },
            { bounceTarget: model }
          );
          rig.root.position.copy(box.getCenter(new THREE.Vector3()));
          rig.root.position.y = box.max.y;
          rig.setActive(active);
          scene.add(rig.root);
        }
        // Three.js MeshPhysicalMaterial transmission refracts scene.background; provide a luminous
        // neutral studio backdrop color whenever a transmissive GLB (e.g. fluted glass screen /
        // smoked glass cabinet) is mounted so transparent alpha canvas never refracts pitch black.
        let hasTransmission = false;
        model.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh)) return;
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (m instanceof THREE.MeshPhysicalMaterial && m.transmission > 0) {
              hasTransmission = true;
            }
          }
        });
        scene.background = hasTransmission
          ? (transmissionBackdropTex ?? transmissionBackdropFallback)
          : null;
        report(source);
        fit(true);
      });
      if (asset.poweredFx) {
        rig = createPoweredAssetFxRig(asset, asset.defaultSize, {
          bounceTarget: model,
          showcaseContext: asset.id !== 'smart_lock_hardware',
        });
        scene.add(rig.root);
      }
      redraw();
    },
    power(on: boolean) {
      rig?.setActive(on);
      if (on) fit();
      redraw();
    },
    reset() {
      fit(true);
    },
    rotate(on: boolean) {
      controls.autoRotate = on;
      controls.autoRotateSpeed = 1.8;
      redraw();
    },
    dispose() {
      observer.disconnect();
      controls.removeEventListener('change', redraw);
      controls.dispose();
      cancelAnimationFrame(request);
      clear();
      ground.geometry.dispose();
      ground.material.dispose();
      key.shadow.dispose();
      materials.dispose();
      transmissionBackdropTex?.dispose();
      env.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
