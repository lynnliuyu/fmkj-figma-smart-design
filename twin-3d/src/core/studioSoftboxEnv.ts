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
  { name: 'softbox_overhead_main', size: [16, 12], position: [0, 14, 0], lookAt: [0, 0, 0], color: 0xfff6ea, intensity: 2.65 },
  { name: 'softbox_overhead_skirt', size: [28, 22], position: [0, 14.5, 0], lookAt: [0, 0, 0], color: 0xe6dfd4, intensity: 0.92 },
  { name: 'softbox_cool_sky_reflector', size: [20, 10], position: [-14, 5.8, 13], lookAt: [0, 1.4, 0], color: 0xc8daf4, intensity: 1.96 },
  { name: 'softbox_champagne_rim_strip', size: [19, 2.2], position: [14, 6.6, -11], lookAt: [0, 1.2, 0], color: 0xffd79a, intensity: 3.45 },
  { name: 'softbox_warm_front_kick', size: [15, 6.8], position: [13, 4.8, 14], lookAt: [0, 1.2, 0], color: 0xf6e6ce, intensity: 1.62 },
  { name: 'softbox_north_clerestory', size: [22, 3.6], position: [-6, 8.2, -16], lookAt: [0, 1, 0], color: 0xd4e2f6, intensity: 2.55 },
  // Architectural linear highlight ribbons for crisp marble / walnut / chrome / smoked-glass reflections
  { name: 'softbox_linear_cove_west', size: [20, 1.6], position: [-15.5, 4.4, -4], lookAt: [0, 1.0, 0], color: 0xffe4bc, intensity: 3.25 },
  { name: 'softbox_linear_cove_south', size: [18, 1.5], position: [2, 3.8, 16], lookAt: [0, 0.9, 0], color: 0xffecd2, intensity: 2.65 },
  { name: 'softbox_window_portal_east', size: [11, 7.2], position: [16, 4.2, 4], lookAt: [0, 1.0, 0], color: 0xe4ecf6, intensity: 1.95 },
  { name: 'softbox_warm_floor_bounce', size: [26, 26], position: [0, -7.2, 0], lookAt: [0, 0, 0], color: 0x9c8266, intensity: 0.96 },
  // Issue #778: 360° 建筑室内反射穹（石材墙面 + 顶部暖光灯槽 + 错位落地柔光窗洞 + 暗胡桃木护墙下沿），
  // 让卫浴椭圆镜与五金在任意朝向都呈现出真实的室内空间层次、明暗渐变与玻璃高光，而非死黑铁片或平板纯色
  { name: 'softbox_interior_wall_north', size: [34, 12.5], position: [0, 0.4, -16.8], lookAt: [0, 0.4, 0], color: 0xb6aca0, intensity: 0.96 },
  { name: 'softbox_interior_wall_south', size: [34, 12.5], position: [0, 0.4, 16.8], lookAt: [0, 0.4, 0], color: 0xb0a69a, intensity: 0.92 },
  { name: 'softbox_interior_wall_east', size: [34, 12.5], position: [16.8, 0.4, 0], lookAt: [0, 0.4, 0], color: 0xb4aaa0, intensity: 0.94 },
  { name: 'softbox_interior_wall_west', size: [34, 12.5], position: [-16.8, 0.4, 0], lookAt: [0, 0.4, 0], color: 0xb2a89c, intensity: 0.94 },
  { name: 'softbox_interior_cove_north', size: [28, 1.85], position: [0, 4.4, -16.1], lookAt: [0, 1.0, 0], color: 0xffe4bc, intensity: 3.45 },
  { name: 'softbox_interior_cove_east', size: [26, 1.85], position: [16.1, 4.2, -2], lookAt: [0, 1.0, 0], color: 0xffe4bc, intensity: 3.15 },
  // Architectural interior reflection depth: bright frosted bathroom/shower glass portals + slender dark bronze frame lines + warm walnut dado base
  { name: 'softbox_interior_portal_north_l', size: [7.6, 8.8], position: [-6.8, 1.2, -16.3], lookAt: [-6.8, 1.2, 0], color: 0xf4eee6, intensity: 2.05 },
  { name: 'softbox_interior_portal_north_r', size: [5.4, 8.4], position: [8.4, 1.4, -16.3], lookAt: [8.4, 1.4, 0], color: 0xeae5de, intensity: 1.78 },
  { name: 'softbox_interior_mullion_north', size: [2.4, 11.5], position: [0.8, 0.2, -16.2], lookAt: [0.8, 0.2, 0], color: 0x3b332c, intensity: 0.72 },
  { name: 'softbox_interior_dado_north', size: [34, 5.2], position: [0, -4.6, -16.25], lookAt: [0, -4.6, 0], color: 0x52453a, intensity: 0.85 },
  { name: 'softbox_interior_portal_south', size: [7.2, 8.6], position: [5.5, 1.2, 16.3], lookAt: [5.5, 1.2, 0], color: 0xf2ece4, intensity: 1.92 },
  { name: 'softbox_interior_mullion_south', size: [2.4, 11.5], position: [-2.2, 0.2, 16.2], lookAt: [-2.2, 0.2, 0], color: 0x3b332c, intensity: 0.72 },
  { name: 'softbox_interior_dado_south', size: [34, 5.2], position: [0, -4.6, 16.25], lookAt: [0, -4.6, 0], color: 0x52453a, intensity: 0.85 },
  { name: 'softbox_interior_portal_west', size: [7.4, 8.6], position: [-16.3, 1.2, 4.8], lookAt: [0, 1.2, 4.8], color: 0xf0eae2, intensity: 1.88 },
  { name: 'softbox_interior_mullion_west', size: [2.4, 11.5], position: [-16.2, 0.2, -3.5], lookAt: [0, 0.2, -3.5], color: 0x3b332c, intensity: 0.72 },
  { name: 'softbox_interior_dado_west', size: [34, 5.2], position: [-16.25, -4.6, 0], lookAt: [0, -4.6, 0], color: 0x52453a, intensity: 0.85 },
  { name: 'softbox_interior_mullion_east', size: [2.4, 11.5], position: [16.2, 0.2, -5.2], lookAt: [0, 0.2, -5.2], color: 0x3b332c, intensity: 0.72 },
  { name: 'softbox_interior_dado_east', size: [34, 5.2], position: [16.25, -4.6, 0], lookAt: [0, -4.6, 0], color: 0x52453a, intensity: 0.85 },
];

export function buildArchitecturalStudioSoftboxScene(): { scene: THREE.Scene; dispose: () => void } {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x3a342e);
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  const enclosureGeo = new THREE.BoxGeometry(36, 28, 36);
  const enclosureMat = new THREE.MeshBasicMaterial({ color: 0x6a6056, side: THREE.BackSide });
  geos.push(enclosureGeo); mats.push(enclosureMat);
  const enclosure = new THREE.Mesh(enclosureGeo, enclosureMat);
  enclosure.name = 'softbox_dark_enclosure';
  enclosure.position.set(0, 6, 0);
  scene.add(enclosure);

  const darkFloorGeo = new THREE.PlaneGeometry(36, 36);
  const darkFloorMat = new THREE.MeshBasicMaterial({ color: 0x625344 });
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

const STUDIO_ENV_MIN_INTENSITY: Record<StudioTheme, number> = { night: 0.318, sunset: 0.42, mist: 0.58, sunny: 0.66 };

export function resolveStudioEnvIntensity(theme: StudioTheme, solarEnvIntensity: number): number {
  return Math.max(solarEnvIntensity, STUDIO_ENV_MIN_INTENSITY[theme] ?? 0.6);
}
