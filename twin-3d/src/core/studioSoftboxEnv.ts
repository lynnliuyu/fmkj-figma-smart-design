import * as THREE from 'three';
import type { StudioTheme } from './types';

export interface ArchitecturalStudioEnvHandle {
  renderTarget: THREE.WebGLRenderTarget;
  texture: THREE.Texture;
  dispose: () => void;
}

interface SoftboxPanelSpec {
  name: string;
  size: [number, number];
  position: [number, number, number];
  lookAt: [number, number, number];
  color: number;
  intensity: number;
}

export const STUDIO_SOFTBOX_PANELS: readonly SoftboxPanelSpec[] = [
  { name: 'softbox_overhead_main', size: [16, 12], position: [0, 14, 0], lookAt: [0, 0, 0], color: 0xfff5e8, intensity: 2.35 },
  { name: 'softbox_overhead_skirt', size: [28, 22], position: [0, 14.4, 0], lookAt: [0, 0, 0], color: 0xe6e2da, intensity: 0.82 },
  { name: 'softbox_cool_sky_reflector', size: [22, 11], position: [-14, 5.5, 13], lookAt: [0, 1.4, 0], color: 0xcbdaf0, intensity: 1.85 },
  { name: 'softbox_champagne_rim_strip', size: [18, 2.8], position: [14, 6.8, -11], lookAt: [0, 1.2, 0], color: 0xffd9a0, intensity: 2.95 },
  { name: 'softbox_warm_front_kick', size: [17, 8], position: [13, 5.0, 14], lookAt: [0, 1.2, 0], color: 0xf2e4cf, intensity: 1.38 },
  { name: 'softbox_north_clerestory', size: [24, 4.2], position: [-6, 8, -16], lookAt: [0, 1, 0], color: 0xc3d9ff, intensity: 2.4 },
];

export function buildArchitecturalStudioSoftboxScene(): { scene: THREE.Scene; dispose: () => void } {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x07080b);
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  const enclosureGeo = new THREE.BoxGeometry(36, 28, 36);
  const enclosureMat = new THREE.MeshBasicMaterial({ color: 0x393e49, side: THREE.BackSide });
  geos.push(enclosureGeo); mats.push(enclosureMat);
  const enclosure = new THREE.Mesh(enclosureGeo, enclosureMat);
  enclosure.name = 'softbox_dark_enclosure';
  enclosure.position.set(0, 6, 0);
  scene.add(enclosure);

  const darkFloorGeo = new THREE.PlaneGeometry(36, 36);
  const darkFloorMat = new THREE.MeshBasicMaterial({ color: 0x241e1b });
  geos.push(darkFloorGeo); mats.push(darkFloorMat);
  const darkFloor = new THREE.Mesh(darkFloorGeo, darkFloorMat);
  darkFloor.name = 'softbox_light_absorbing_floor';
  darkFloor.rotation.x = -Math.PI * 0.5;
  darkFloor.position.y = -7.8;
  scene.add(darkFloor);

  const panelGeo = new THREE.PlaneGeometry(1, 1);
  geos.push(panelGeo);
  for (const spec of STUDIO_SOFTBOX_PANELS) {
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(spec.color).multiplyScalar(spec.intensity),
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    mats.push(mat);
    const mesh = new THREE.Mesh(panelGeo, mat);
    mesh.name = spec.name;
    mesh.scale.set(spec.size[0], spec.size[1], 1);
    mesh.position.set(...spec.position);
    mesh.lookAt(...spec.lookAt);
    scene.add(mesh);
  }

  return {
    scene,
    dispose() {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      scene.clear();
    },
  };
}

export function createArchitecturalStudioEnvironment(renderer: THREE.WebGLRenderer): ArchitecturalStudioEnvHandle {
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const studio = buildArchitecturalStudioSoftboxScene();
  const renderTarget = pmremGenerator.fromScene(studio.scene, 0.032);
  studio.dispose();
  pmremGenerator.dispose();
  return { renderTarget, texture: renderTarget.texture, dispose: () => renderTarget.dispose() };
}

const STUDIO_ENV_MIN_INTENSITY: Record<StudioTheme, number> = { night: 0.31, sunset: 0.36, mist: 0.54, sunny: 0.6 };

export function resolveStudioEnvIntensity(theme: StudioTheme, solarEnvIntensity: number): number {
  return Math.max(solarEnvIntensity, STUDIO_ENV_MIN_INTENSITY[theme] ?? 0.6);
}
