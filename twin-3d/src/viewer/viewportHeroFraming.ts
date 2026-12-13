import * as THREE from 'three';
import type { SceneInteractionHostTarget } from '../assets/poweredEffects';
import { overviewDirection } from '../core/cinemaCameras';
import { mm } from '../core/geometryUtils';
import type { BuiltThreeFloorPlan } from '../core/sceneCompiler';
import type { CompiledFloorPlan, StudioTheme } from '../core/types';
import { PEDESTAL_DECK_MARGIN_M } from '../smart/sandboxPedestal3D';
import type { SmartHomeState } from '../smart/smartHomeTypes';

export interface SnapshotCaptureResult {
  dataUrl: string;
  width: number;
  height: number;
}

export interface HeroIsoPose {
  pos: THREE.Vector3;
  target: THREE.Vector3;
  fov: number;
}

const HERO_PEDESTAL_MARGIN_M = PEDESTAL_DECK_MARGIN_M;
const HERO_PEDESTAL_BOTTOM_Y = -0.22;
const HERO_PEDESTAL_TOP_Y = -0.052;
const HERO_ISO_FOV_DEG = 32;
/** #468 桌面大视野构图：沙盘外轮廓投影半宽 / 半高占 NDC 的目标比例（1 = 贴满视口边缘） */
export const HERO_ISO_DESKTOP_MAX_HALF_X = 0.91;
export const HERO_ISO_DESKTOP_MAX_HALF_Y = 0.92;

const heroIsoPoseCache = new WeakMap<CompiledFloorPlan, Map<string, HeroIsoPose>>();

/** 收集单件设备或多段折线灯带同 eeveePointId 全部可见段的 3D 容器，供 #488 微光底环与脉冲同步覆盖整条灯带 */
export function collectItemHostTargets(
  built: BuiltThreeFloorPlan | null,
  itemId: string
): SceneInteractionHostTarget {
  if (!built) return null;
  const primary = built.itemGroups.get(itemId);
  if (!primary) return null;
  const ptId = primary.resolved.spec.params?.eeveePointId;
  if (typeof ptId !== 'string' || primary.resolved.asset.id !== 'light_strip_bar') {
    return primary.group;
  }
  const siblings: THREE.Object3D[] = [];
  for (const entry of built.itemGroups.values()) {
    if (
      entry.group.visible &&
      entry.resolved.asset.id === 'light_strip_bar' &&
      entry.resolved.spec.params?.eeveePointId === ptId
    ) {
      siblings.push(entry.group);
    }
  }
  return siblings.length > 1 ? siblings : primary.group;
}

export function detectSoftwareWebGLRenderer(renderer: THREE.WebGLRenderer): boolean {
  try {
    const gl = renderer.getContext();
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (!ext) return false;
    const raw = String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? '');
    return /SwiftShader|llvmpipe|Software|Microsoft Basic Render/i.test(raw);
  } catch {
    return false;
  }
}

/** 组装沙盘底座 8 角 + 全部实墙顶端点（computeHeroIsoPose 与 getHeroBoundsScreenRect 共用唯一真源）。 */
export function collectHeroSilhouettePoints(compiled: CompiledFloorPlan): Array<[number, number, number]> {
  const cx = mm(compiled.boundsMm.centerX);
  const cz = mm(compiled.boundsMm.centerY);
  const houseW = mm(compiled.boundsMm.width);
  const houseD = mm(compiled.boundsMm.depth);
  const defaultWallH = mm(compiled.standards.architecture.ceilingHeight);
  const deckHalfW = (houseW + HERO_PEDESTAL_MARGIN_M) * 0.5;
  const deckHalfD = (houseD + HERO_PEDESTAL_MARGIN_M) * 0.5;
  const pts: Array<[number, number, number]> = [
    [cx - deckHalfW, HERO_PEDESTAL_BOTTOM_Y, cz - deckHalfD],
    [cx + deckHalfW, HERO_PEDESTAL_BOTTOM_Y, cz - deckHalfD],
    [cx - deckHalfW, HERO_PEDESTAL_BOTTOM_Y, cz + deckHalfD],
    [cx + deckHalfW, HERO_PEDESTAL_BOTTOM_Y, cz + deckHalfD],
    [cx - deckHalfW, HERO_PEDESTAL_TOP_Y, cz - deckHalfD],
    [cx + deckHalfW, HERO_PEDESTAL_TOP_Y, cz - deckHalfD],
    [cx - deckHalfW, HERO_PEDESTAL_TOP_Y, cz + deckHalfD],
    [cx + deckHalfW, HERO_PEDESTAL_TOP_Y, cz + deckHalfD],
  ];
  if (compiled.spec.walls.length > 0) {
    for (const w of compiled.spec.walls) {
      const h = mm(w.height ?? compiled.standards.architecture.ceilingHeight);
      pts.push([mm(w.start[0]), h, mm(w.start[1])], [mm(w.end[0]), h, mm(w.end[1])]);
    }
  } else {
    const hw = houseW * 0.5;
    const hd = houseD * 0.5;
    pts.push(
      [cx - hw, defaultWallH, cz - hd],
      [cx + hw, defaultWallH, cz - hd],
      [cx - hw, defaultWallH, cz + hd],
      [cx + hw, defaultWallH, cz + hd]
    );
  }
  return pts;
}

export function buildDarkMorphState(curSmart: SmartHomeState): SmartHomeState {
  return {
    ...curSmart,
    lights: curSmart.lights.map((l) => ({ ...l, on: false })),
    lightStrips: curSmart.lightStrips.map((s) => ({ ...s, on: false })),
    baseboardStrip: { ...curSmart.baseboardStrip, on: false, brightness: 0 },
    acs: curSmart.acs.map((a) => ({ ...a, on: false })),
    floorHeating: curSmart.floorHeating.map((fh) => ({ ...fh, on: false })),
    floorHeatingPipeVisible: false,
    tvs: curSmart.tvs.map((t) => ({ ...t, on: false })),
  };
}

export function projectPointToViewport(
  pt: THREE.Vector3,
  camera: THREE.PerspectiveCamera,
  w: number,
  h: number
) {
  const projected = pt.project(camera);
  const x = Number(((projected.x + 1) * 0.5 * w).toFixed(1));
  const y = Number(((1 - projected.y) * 0.5 * h).toFixed(1));
  const inViewport =
    projected.z >= -1 && projected.z <= 1 && x >= 0 && x <= w && y >= 0 && y <= h;
  return { x, y, inViewport };
}

/** 官网首页 embedHero 默认全景相机纯函数（animate 与 cameraPreset === 'iso' 共用唯一真源）。 */
export function computeHeroIsoPose(
  compiled: CompiledFloorPlan,
  rawViewportAspect: number,
  options?: { centerOffsetX?: number }
): HeroIsoPose {
  const viewportAspect = Math.max(0.38, Number.isFinite(rawViewportAspect) ? rawViewportAspect : 1.6);
  const centerOffsetX =
    typeof options?.centerOffsetX === 'number' && Number.isFinite(options.centerOffsetX)
      ? Math.max(-0.25, Math.min(0.25, options.centerOffsetX))
      : 0;
  const cacheKey = `${Math.round(viewportAspect * 1000)}:${Math.round(centerOffsetX * 1000)}`;
  let byAspect = heroIsoPoseCache.get(compiled);
  const cached = byAspect?.get(cacheKey);
  if (cached) return cached;

  const cx = mm(compiled.boundsMm.centerX);
  const cz = mm(compiled.boundsMm.centerY);
  const span = Math.max(mm(compiled.boundsMm.width), mm(compiled.boundsMm.depth), 6);
  const defaultWallH = mm(compiled.standards.architecture.ceilingHeight);
  const isPortrait = viewportAspect < 0.92;
  const isWideDesktop = viewportAspect >= 1.15;

  const dir = overviewDirection(compiled, isPortrait);
  const forward = dir.clone().negate();
  const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3().crossVectors(right, forward).normalize();
  const samplePts = collectHeroSilhouettePoints(compiled);

  // Issue #527: 自适应居中构图 —— 面板收起态严格水平居中（desiredCenterX = 0），绝不向左硬偏
  const desiredCenterX = centerOffsetX;
  const maxHalfX = isWideDesktop ? HERO_ISO_DESKTOP_MAX_HALF_X : isPortrait ? 0.95 : 0.78;
  const desiredCenterY = isPortrait ? 0.095 : 0.008;
  const maxHalfY = isPortrait ? 0.68 : HERO_ISO_DESKTOP_MAX_HALF_Y;

  const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(HERO_ISO_FOV_DEG * 0.5));
  const target = new THREE.Vector3(cx, defaultWallH * 0.34, cz);
  let dist = span * (isPortrait ? 4.6 : 1.78);
  const camPos = new THREE.Vector3();
  const rel = new THREE.Vector3();

  for (let iter = 0; iter < 5; iter++) {
    camPos.copy(target).addScaledVector(dir, dist);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    let wallMinX = Infinity, wallMaxX = -Infinity;

    for (let i = 0; i < samplePts.length; i++) {
      const p = samplePts[i];
      rel.set(p[0] - camPos.x, p[1] - camPos.y, p[2] - camPos.z);
      const zCam = Math.max(0.5, rel.dot(forward));
      const ndcX = rel.dot(right) / (zCam * tanHalfFov * viewportAspect);
      const ndcY = rel.dot(up) / (zCam * tanHalfFov);
      if (ndcX < minX) minX = ndcX;
      if (ndcX > maxX) maxX = ndcX;
      if (ndcY < minY) minY = ndcY;
      if (ndcY > maxY) maxY = ndcY;
      if (i >= 8) {
        if (ndcX < wallMinX) wallMinX = ndcX;
        if (ndcX > wallMaxX) wallMaxX = ndcX;
      }
    }

    const centerOnWalls = isWideDesktop && Number.isFinite(wallMinX);
    const curCenterX = centerOnWalls ? (wallMinX + wallMaxX) * 0.5 : (minX + maxX) * 0.5;
    const curCenterY = (minY + maxY) * 0.5;
    const curHalfX = Math.max(0.05, Math.max(maxX - curCenterX, curCenterX - minX));
    const curHalfY = Math.max(0.05, (maxY - minY) * 0.5);

    target.addScaledVector(right, (curCenterX - desiredCenterX) * dist * tanHalfFov * viewportAspect);
    target.addScaledVector(up, (curCenterY - desiredCenterY) * dist * tanHalfFov);

    const scale = Math.max(curHalfX / maxHalfX, curHalfY / maxHalfY);
    dist = Math.max(span * 0.9, Math.min(span * 7.5, dist * scale));
  }

  const pose: HeroIsoPose = {
    pos: target.clone().addScaledVector(dir, dist),
    target: target.clone(),
    fov: HERO_ISO_FOV_DEG,
  };
  if (!byAspect) {
    byAspect = new Map();
    heroIsoPoseCache.set(compiled, byAspect);
  }
  if (byAspect.size > 32) byAspect.clear();
  byAspect.set(cacheKey, pose);
  return pose;
}

const SNAPSHOT_BG_STOPS: Record<StudioTheme, [string, string, string]> = {
  night: ['#1b1a1e', '#0e0e11', '#050507'],
  mist: ['#8fa3bc', '#6f849f', '#536882'],
  sunny: ['#b4bec8', '#8e9ba8', '#6a7886'],
  sunset: ['#c9804b', '#7c4c34', '#1f1b26'],
};

export function captureViewportSnapshot(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  container: HTMLElement,
  theme: StudioTheme,
  maxWidth = 2560
): SnapshotCaptureResult {
  const origW = container.clientWidth || 1280;
  const origH = container.clientHeight || 800;
  const origDpr = renderer.getPixelRatio();
  const safeMaxW = Math.max(640, Math.min(3840, maxWidth));
  const scale = Math.min(2, safeMaxW / Math.max(origW, 1));
  const targetW = Math.round(origW * scale);
  const targetH = Math.round(origH * scale);

  renderer.setPixelRatio(1);
  renderer.setSize(targetW, targetH, false);
  renderer.shadowMap.needsUpdate = true;
  renderer.render(scene, camera);

  const outCanvas = document.createElement('canvas');
  outCanvas.width = targetW;
  outCanvas.height = targetH;
  const ctx = outCanvas.getContext('2d');
  if (ctx) {
    const [c0, c1, c2] = SNAPSHOT_BG_STOPS[theme];
    const grad = ctx.createRadialGradient(
      targetW * 0.52, targetH * 0.44, targetW * 0.04,
      targetW * 0.52, targetH * 0.48, targetW * 0.78
    );
    grad.addColorStop(0, c0);
    grad.addColorStop(0.55, c1);
    grad.addColorStop(1, c2);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(renderer.domElement, 0, 0, targetW, targetH);
  }

  renderer.setPixelRatio(origDpr);
  renderer.setSize(origW, origH, false);
  renderer.render(scene, camera);
  return { dataUrl: outCanvas.toDataURL('image/png'), width: targetW, height: targetH };
}

export function hasStaticSmartFxActive(smartState: SmartHomeState, showWifiCoverage: boolean): boolean {
  if (showWifiCoverage || smartState.floorHeatingPipeVisible || smartState.security.armMode === 'away_armed') {
    return true;
  }
  if (smartState.acs.some((a) => a.on)) return true;
  if (smartState.appliances?.some((a) => a.on)) return true;
  if (smartState.evChargers?.some((ch) => ch.charging && ch.powerKw > 0)) return true;
  if (smartState.garageDoors?.some((gd) => gd.openPercent > 5)) return true;
  if (
    smartState.vehicles?.some(
      (v) => v.presence === 'arriving' || v.presence === 'departing' || v.cabinPrecondition !== 'off' || v.headlightsOn
    )
  ) {
    return true;
  }
  if (smartState.floorHeating.some((f) => f.on)) return true;
  if (smartState.tvs.some((t) => t.on)) return true;
  return false;
}
