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
  { name: 'softbox_overhead_main', size: [15, 11], position: [0, 14, 0], lookAt: [0, 0, 0], color: 0xfff6ea, intensity: 2.55 },
  { name: 'softbox_overhead_skirt', size: [26, 20], position: [0, 14.5, 0], lookAt: [0, 0, 0], color: 0xded9d0, intensity: 0.62 },
  { name: 'softbox_cool_sky_reflector', size: [20, 10], position: [-14, 5.8, 13], lookAt: [0, 1.4, 0], color: 0xc4d8f4, intensity: 1.92 },
  { name: 'softbox_champagne_rim_strip', size: [19, 2.0], position: [14, 6.6, -11], lookAt: [0, 1.2, 0], color: 0xffd79a, intensity: 3.45 },
  { name: 'softbox_warm_front_kick', size: [15, 6.5], position: [13, 4.8, 14], lookAt: [0, 1.2, 0], color: 0xf4e4cc, intensity: 1.46 },
  { name: 'softbox_north_clerestory', size: [22, 3.2], position: [-6, 8.2, -16], lookAt: [0, 1, 0], color: 0xbdd6ff, intensity: 2.65 },
  // Architectural linear highlight ribbons for crisp marble / walnut / chrome / smoked-glass reflections
  { name: 'softbox_linear_cove_west', size: [18, 1.35], position: [-15.5, 4.4, -4], lookAt: [0, 1.0, 0], color: 0xffe4bc, intensity: 3.15 },
  { name: 'softbox_linear_cove_south', size: [16, 1.2], position: [2, 3.8, 16], lookAt: [0, 0.9, 0], color: 0xffecd2, intensity: 2.45 },
  { name: 'softbox_window_portal_east', size: [9, 6.5], position: [16, 4.2, 4], lookAt: [0, 1.0, 0], color: 0xdbe8f8, intensity: 1.75 },
  { name: 'softbox_warm_floor_bounce', size: [16, 14], position: [0, -7.2, 0], lookAt: [0, 0, 0], color: 0x6e563f, intensity: 0.42 },
];

export function buildArchitecturalStudioSoftboxScene(): { scene: THREE.Scene; dispose: () => void } {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x05060a);
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  const enclosureGeo = new THREE.BoxGeometry(36, 28, 36);
  const enclosureMat = new THREE.MeshBasicMaterial({ color: 0x1e222c, side: THREE.BackSide });
  geos.push(enclosureGeo); mats.push(enclosureMat);
  const enclosure = new THREE.Mesh(enclosureGeo, enclosureMat);
  enclosure.name = 'softbox_dark_enclosure';
  enclosure.position.set(0, 6, 0);
  scene.add(enclosure);

  const darkFloorGeo = new THREE.PlaneGeometry(36, 36);
  const darkFloorMat = new THREE.MeshBasicMaterial({ color: 0x26201a });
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
  const renderTarget = pmremGenerator.fromScene(studio.scene, 0.022);
  studio.dispose();
  pmremGenerator.dispose();
  return { renderTarget, texture: renderTarget.texture, dispose: () => renderTarget.dispose() };
}

const STUDIO_ENV_MIN_INTENSITY: Record<StudioTheme, number> = { night: 0.315, sunset: 0.39, mist: 0.56, sunny: 0.63 };

export function resolveStudioEnvIntensity(theme: StudioTheme, solarEnvIntensity: number): number {
  return Math.max(solarEnvIntensity, STUDIO_ENV_MIN_INTENSITY[theme] ?? 0.6);
}
