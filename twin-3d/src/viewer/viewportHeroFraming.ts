import * as THREE from 'three';
import type { SceneInteractionHostTarget } from '../assets/poweredEffects';
import { overviewDirection } from '../core/cinemaCameras';
import { mm } from '../core/geometryUtils';
import type { BuiltThreeFloorPlan } from '../core/sceneCompiler';
import type { CompiledFloorPlan, StudioTheme } from '../core/types';
import { PEDESTAL_DECK_MARGIN_M } from '../smart/sandboxPedestal3D';
import type { SmartHomeState } from '../smart/smartHomeTypes';

export interface SnapshotCaptureResult { dataUrl: string; width: number; height: number; }
export interface HeroIsoPose { pos: THREE.Vector3; target: THREE.Vector3; fov: number; }

const HERO_PEDESTAL_MARGIN_M = PEDESTAL_DECK_MARGIN_M, HERO_PEDESTAL_BOTTOM_Y = -0.22, HERO_PEDESTAL_TOP_Y = -0.052, HERO_ISO_FOV_DEG = 32;
export const HERO_ISO_DESKTOP_MAX_HALF_X = 0.91;
export const HERO_ISO_DESKTOP_MAX_HALF_Y = 0.92;
const heroIsoPoseCache = new WeakMap<CompiledFloorPlan, Map<string, HeroIsoPose>>();

export function collectItemHostTargets(built: BuiltThreeFloorPlan | null, itemId: string): SceneInteractionHostTarget {
  if (!built) return null;
  const primary = built.itemGroups.get(itemId);
  if (!primary) return null;
  const ptId = primary.resolved.spec.params?.eeveePointId;
  if (typeof ptId !== 'string' || primary.resolved.asset.id !== 'light_strip_bar') return primary.group;
  const siblings: THREE.Object3D[] = [];
  for (const entry of built.itemGroups.values()) {
    if (entry.group.visible && entry.resolved.asset.id === 'light_strip_bar' && entry.resolved.spec.params?.eeveePointId === ptId) siblings.push(entry.group);
  }
  return siblings.length > 1 ? siblings : primary.group;
}

export function detectSoftwareWebGLRenderer(renderer: THREE.WebGLRenderer): boolean {
  try {
    const gl = renderer.getContext(), ext = gl.getExtension('WEBGL_debug_renderer_info');
    if (!ext) return false;
    return /SwiftShader|llvmpipe|Software|Microsoft Basic Render/i.test(String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) ?? ''));
  } catch { return false; }
}

export function collectHeroSilhouettePoints(compiled: CompiledFloorPlan): Array<[number, number, number]> {
  const cx = mm(compiled.boundsMm.centerX), cz = mm(compiled.boundsMm.centerY);
  const houseW = mm(compiled.boundsMm.width), houseD = mm(compiled.boundsMm.depth);
  const defaultWallH = mm(compiled.standards.architecture.ceilingHeight);
  const dx = (houseW + HERO_PEDESTAL_MARGIN_M) * 0.5, dz = (houseD + HERO_PEDESTAL_MARGIN_M) * 0.5;
  const pts: Array<[number, number, number]> = [
    [cx - dx, HERO_PEDESTAL_BOTTOM_Y, cz - dz], [cx + dx, HERO_PEDESTAL_BOTTOM_Y, cz - dz], [cx - dx, HERO_PEDESTAL_BOTTOM_Y, cz + dz], [cx + dx, HERO_PEDESTAL_BOTTOM_Y, cz + dz],
    [cx - dx, HERO_PEDESTAL_TOP_Y, cz - dz], [cx + dx, HERO_PEDESTAL_TOP_Y, cz - dz], [cx - dx, HERO_PEDESTAL_TOP_Y, cz + dz], [cx + dx, HERO_PEDESTAL_TOP_Y, cz + dz],
  ];
  if (compiled.spec.walls.length > 0) {
    for (const w of compiled.spec.walls) {
      const h = mm(w.height ?? compiled.standards.architecture.ceilingHeight);
      pts.push([mm(w.start[0]), h, mm(w.start[1])], [mm(w.end[0]), h, mm(w.end[1])]);
    }
  } else {
    const hw = houseW * 0.5, hd = houseD * 0.5;
    pts.push([cx - hw, defaultWallH, cz - hd], [cx + hw, defaultWallH, cz - hd], [cx - hw, defaultWallH, cz + hd], [cx + hw, defaultWallH, cz + hd]);
  }
  return pts;
}

export const buildDarkMorphState = (curSmart: SmartHomeState): SmartHomeState => ({
  ...curSmart,
  lights: curSmart.lights.map((l) => ({ ...l, on: false })),
  lightStrips: curSmart.lightStrips.map((s) => ({ ...s, on: false })),
  baseboardStrip: { ...curSmart.baseboardStrip, on: false, brightness: 0 },
  acs: curSmart.acs.map((a) => ({ ...a, on: false })),
  floorHeating: curSmart.floorHeating.map((fh) => ({ ...fh, on: false })),
  floorHeatingPipeVisible: false,
  tvs: curSmart.tvs.map((t) => ({ ...t, on: false })),
});

export function projectPointToViewport(pt: THREE.Vector3, camera: THREE.PerspectiveCamera, w: number, h: number) {
  const projected = pt.project(camera);
  const x = Number(((projected.x + 1) * 0.5 * w).toFixed(1)), y = Number(((1 - projected.y) * 0.5 * h).toFixed(1));
  return { x, y, inViewport: projected.z >= -1 && projected.z <= 1 && x >= 0 && x <= w && y >= 0 && y <= h };
}

export function computeHeroIsoPose(compiled: CompiledFloorPlan, rawViewportAspect: number, options?: { centerOffsetX?: number }): HeroIsoPose {
  const viewportAspect = Math.max(0.38, Number.isFinite(rawViewportAspect) ? rawViewportAspect : 1.6);
  const centerOffsetX = typeof options?.centerOffsetX === 'number' && Number.isFinite(options.centerOffsetX) ? Math.max(-0.25, Math.min(0.25, options.centerOffsetX)) : 0;
  const cacheKey = `${Math.round(viewportAspect * 1000)}:${Math.round(centerOffsetX * 1000)}`;
  let byAspect = heroIsoPoseCache.get(compiled);
  const cached = byAspect?.get(cacheKey);
  if (cached) return cached;

  const cx = mm(compiled.boundsMm.centerX), cz = mm(compiled.boundsMm.centerY);
  const span = Math.max(mm(compiled.boundsMm.width), mm(compiled.boundsMm.depth), 6);
  const defaultWallH = mm(compiled.standards.architecture.ceilingHeight);
  const isPortrait = viewportAspect < 0.92, isWideDesktop = viewportAspect >= 1.15;

  const dir = overviewDirection(compiled, isPortrait), forward = dir.clone().negate();
  const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3().crossVectors(right, forward).normalize();
  const samplePts = collectHeroSilhouettePoints(compiled);

  const desiredCenterX = centerOffsetX, maxHalfX = isWideDesktop ? HERO_ISO_DESKTOP_MAX_HALF_X : isPortrait ? 0.95 : 0.78;
  const desiredCenterY = isPortrait ? 0.095 : 0.008, maxHalfY = isPortrait ? 0.68 : HERO_ISO_DESKTOP_MAX_HALF_Y;
  const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(HERO_ISO_FOV_DEG * 0.5));
  const target = new THREE.Vector3(cx, defaultWallH * 0.34, cz);
  let dist = span * (isPortrait ? 4.6 : 1.78);
  const camPos = new THREE.Vector3(), rel = new THREE.Vector3();

  for (let iter = 0; iter < 5; iter++) {
    camPos.copy(target).addScaledVector(dir, dist);
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, wallMinX = Infinity, wallMaxX = -Infinity;
    for (let i = 0; i < samplePts.length; i++) {
      const p = samplePts[i];
      rel.set(p[0] - camPos.x, p[1] - camPos.y, p[2] - camPos.z);
      const zCam = Math.max(0.5, rel.dot(forward));
      const ndcX = rel.dot(right) / (zCam * tanHalfFov * viewportAspect), ndcY = rel.dot(up) / (zCam * tanHalfFov);
      if (ndcX < minX) minX = ndcX;
      if (ndcX > maxX) maxX = ndcX;
      if (ndcY < minY) minY = ndcY;
      if (ndcY > maxY) maxY = ndcY;
      if (i >= 8) { if (ndcX < wallMinX) wallMinX = ndcX; if (ndcX > wallMaxX) wallMaxX = ndcX; }
    }
    const curCenterX = isWideDesktop && Number.isFinite(wallMinX) ? (wallMinX + wallMaxX) * 0.5 : (minX + maxX) * 0.5;
    const curCenterY = (minY + maxY) * 0.5;
    const curHalfX = Math.max(0.05, Math.max(maxX - curCenterX, curCenterX - minX)), curHalfY = Math.max(0.05, (maxY - minY) * 0.5);
    target.addScaledVector(right, (curCenterX - desiredCenterX) * dist * tanHalfFov * viewportAspect);
    target.addScaledVector(up, (curCenterY - desiredCenterY) * dist * tanHalfFov);
    dist = Math.max(span * 0.9, Math.min(span * 7.5, dist * Math.max(curHalfX / maxHalfX, curHalfY / maxHalfY)));
  }

  const pose: HeroIsoPose = { pos: target.clone().addScaledVector(dir, dist), target: target.clone(), fov: HERO_ISO_FOV_DEG };
  if (!byAspect) { byAspect = new Map(); heroIsoPoseCache.set(compiled, byAspect); }
  if (byAspect.size > 32) byAspect.clear();
  byAspect.set(cacheKey, pose);
  return pose;
}

export const SNAPSHOT_BG_STOPS: Record<StudioTheme, [string, string, string]> = {
  night: ['#1b1a1e', '#0e0e11', '#050507'], mist: ['#8fa3bc', '#6f849f', '#536882'],
  sunny: ['#b4bec8', '#8e9ba8', '#6a7886'], sunset: ['#c9804b', '#7c4c34', '#1f1b26'],
};

export function captureViewportSnapshot(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, container: HTMLElement, theme: StudioTheme, maxWidth = 2560): SnapshotCaptureResult {
  const origW = container.clientWidth || 1280, origH = container.clientHeight || 800, origDpr = renderer.getPixelRatio();
  const scale = Math.min(2, Math.max(640, Math.min(3840, maxWidth)) / Math.max(origW, 1));
  const targetW = Math.round(origW * scale), targetH = Math.round(origH * scale);
  renderer.setPixelRatio(1); renderer.setSize(targetW, targetH, false); renderer.shadowMap.needsUpdate = true; renderer.render(scene, camera);
  const outCanvas = document.createElement('canvas');
  outCanvas.width = targetW; outCanvas.height = targetH;
  const ctx = outCanvas.getContext('2d');
  if (ctx) {
    const [c0, c1, c2] = SNAPSHOT_BG_STOPS[theme];
    const grad = ctx.createRadialGradient(targetW * 0.52, targetH * 0.44, targetW * 0.04, targetW * 0.52, targetH * 0.48, targetW * 0.78);
    grad.addColorStop(0, c0); grad.addColorStop(0.55, c1); grad.addColorStop(1, c2);
    ctx.fillStyle = grad; ctx.fillRect(0, 0, targetW, targetH); ctx.drawImage(renderer.domElement, 0, 0, targetW, targetH);
  }
  renderer.setPixelRatio(origDpr); renderer.setSize(origW, origH, false); renderer.render(scene, camera);
  return { dataUrl: outCanvas.toDataURL('image/png'), width: targetW, height: targetH };
}

export function hasStaticSmartFxActive(smartState: SmartHomeState, showWifiCoverage: boolean): boolean {
  return showWifiCoverage || smartState.floorHeatingPipeVisible || smartState.security.armMode === 'away_armed' ||
    smartState.acs.some((a) => a.on) || Boolean(smartState.appliances?.some((a) => a.on)) ||
    Boolean(smartState.evChargers?.some((ch) => ch.charging && ch.powerKw > 0)) ||
    Boolean(smartState.garageDoors?.some((gd) => gd.openPercent > 5)) ||
    Boolean(smartState.vehicles?.some((v) => v.presence === 'arriving' || v.presence === 'departing' || v.cabinPrecondition !== 'off' || v.headlightsOn)) ||
    smartState.floorHeating.some((f) => f.on) || smartState.tvs.some((t) => t.on);
}
