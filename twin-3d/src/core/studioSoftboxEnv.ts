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

/**
 * 定制建筑摄影棚柔光箱灯位配置（替换默认粗糙 RoomEnvironment）：
 * 1. 顶面宽幅暖白主柔光箱（4400K 丝滑高光，赋予弧面家具、瓷釉、车身引擎盖均匀连续反光）
 * 2. 西南侧冷蓝天光反光板（克制冷暖对撞，勾勒立面转折）
 * 3. 东北侧暖香槟金轮廓灯带（勾出窗框、深钛门框、家具倒角与车身肩线高光）
 * 4. 补光暖雾侧板 + 吸光暗炭棚底（保住暗夜深邃反差，绝不发灰发雾）
 */
export const STUDIO_SOFTBOX_PANELS: readonly SoftboxPanelSpec[] = [
  {
    name: 'softbox_overhead_main',
    size: [16, 12],
    position: [0, 14, 0],
    lookAt: [0, 0, 0],
    color: 0xfff5e8,
    intensity: 2.35,
  },
  {
    name: 'softbox_overhead_skirt',
    size: [28, 22],
    position: [0, 14.4, 0],
    lookAt: [0, 0, 0],
    color: 0xe6e2da,
    intensity: 0.82,
  },
  {
    name: 'softbox_cool_sky_reflector',
    size: [18, 9.5],
    position: [-14, 5.5, 13],
    lookAt: [0, 1.4, 0],
    color: 0xcbdaf0,
    intensity: 1.55,
  },
  {
    name: 'softbox_champagne_rim_strip',
    size: [18, 2.8],
    position: [14, 6.8, -11],
    lookAt: [0, 1.2, 0],
    color: 0xffd9a0,
    intensity: 2.95,
  },
  {
    name: 'softbox_warm_front_kick',
    size: [15, 6.2],
    position: [13, 5.0, 14],
    lookAt: [0, 1.2, 0],
    color: 0xf2e4cf,
    intensity: 1.38,
  },
];

/**
 * 构建程序化建筑摄影棚柔光箱临时场景（供 PMREMGenerator 烘焙及单测结构校验）。
 * 调用方需在使用完毕后调用返回的 `dispose()` 清理全部临时几何与材质。
 */
export function buildArchitecturalStudioSoftboxScene(): {
  scene: THREE.Scene;
  dispose: () => void;
} {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x07080b);

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  // 1. 吸光暗底与柔暗摄影棚围合壳（保留极克制暮灰环棚漫反射，让外墙暗面保有雕塑体积感而非死黑）
  const enclosureGeo = new THREE.BoxGeometry(36, 28, 36);
  geos.push(enclosureGeo);
  const enclosureMat = new THREE.MeshBasicMaterial({
    color: 0x1d2027,
    side: THREE.BackSide,
  });
  mats.push(enclosureMat);
  const enclosure = new THREE.Mesh(enclosureGeo, enclosureMat);
  enclosure.name = 'softbox_dark_enclosure';
  enclosure.position.set(0, 6, 0);
  scene.add(enclosure);

  // 吸光暗炭地面（避免底部朝上泛灰反光）
  const darkFloorGeo = new THREE.PlaneGeometry(36, 36);
  geos.push(darkFloorGeo);
  const darkFloorMat = new THREE.MeshBasicMaterial({
    color: 0x040507,
  });
  mats.push(darkFloorMat);
  const darkFloor = new THREE.Mesh(darkFloorGeo, darkFloorMat);
  darkFloor.name = 'softbox_light_absorbing_floor';
  darkFloor.rotation.x = -Math.PI * 0.5;
  darkFloor.position.y = -7.8;
  scene.add(darkFloor);

  // 2. 五组高动态棚拍柔光箱与反光板（HDR 线性乘数通过 ACES Filmic 输出丝绸感高光）
  const panelGeo = new THREE.PlaneGeometry(1, 1);
  geos.push(panelGeo);

  for (const spec of STUDIO_SOFTBOX_PANELS) {
    const col = new THREE.Color(spec.color).multiplyScalar(spec.intensity);
    const mat = new THREE.MeshBasicMaterial({
      color: col,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    mats.push(mat);
    const mesh = new THREE.Mesh(panelGeo, mat);
    mesh.name = spec.name;
    mesh.scale.set(spec.size[0], spec.size[1], 1);
    mesh.position.set(spec.position[0], spec.position[1], spec.position[2]);
    mesh.lookAt(spec.lookAt[0], spec.lookAt[1], spec.lookAt[2]);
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

/**
 * 烘焙建筑摄影棚柔光箱 PMREM 环境贴图并即刻释放临时棚拍场景与生成器。
 */
export function createArchitecturalStudioEnvironment(
  renderer: THREE.WebGLRenderer
): ArchitecturalStudioEnvHandle {
  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  const studio = buildArchitecturalStudioSoftboxScene();
  const renderTarget = pmremGenerator.fromScene(studio.scene, 0.032);
  studio.dispose();
  pmremGenerator.dispose();

  return {
    renderTarget,
    texture: renderTarget.texture,
    dispose() {
      renderTarget.dispose();
    },
  };
}

/**
 * 校准各主题下的棚拍环境反射强度：
 * - 暗夜（night）从死黑发闷的 0.092 抬升至通透克制的 0.28，令门框、家具倒角与车身腰线泛出丝绸立体高光，
 *   同时完整守住暗夜静谧氛围与 2700K 暖光开灯反差；
 * - 黄昏（sunset）0.34；晨曦（mist）0.52；日间（sunny）0.58。
 */
export function resolveStudioEnvIntensity(theme: StudioTheme, solarEnvIntensity: number): number {
  switch (theme) {
    case 'night':
      return Math.max(solarEnvIntensity, 0.31);
    case 'sunset':
      return Math.max(solarEnvIntensity, 0.36);
    case 'mist':
      return Math.max(solarEnvIntensity, 0.54);
    case 'sunny':
    default:
      return Math.max(solarEnvIntensity, 0.6);
  }
}
