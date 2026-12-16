import * as THREE from 'three';
import { mm } from '../core/geometryUtils';
import type { AssetDefinition, DimensionsMm, PoweredFxLifecycleState } from '../core/types';
import {
  buildHoloCornerBracketsGeometry, createFootprintContourGlowShaderMaterial,
  createHoloHudRingShaderMaterial, OPTICAL_PALETTES,
} from './poweredFxShaders';

export const FX_STARTING_DURATION_SEC = 0.4;
export const FX_STOPPING_DURATION_SEC = 0.35;
export const FX_CLICK_PULSE_DURATION_SEC = 0.52;

const NO_RAYCAST = () => {};
const disableRaycast = <T extends THREE.Object3D>(obj: T): T => ((obj.raycast = NO_RAYCAST), obj);
const REFINED_CHAMPAGNE = new THREE.Color(0xd8c39a);
const REFINED_ICE = new THREE.Color(0xa9d6de);
const REFINED_WHITE = new THREE.Color(0xffffff);
const scratchHsl = { h: 0, s: 0, l: 0 };

export function deriveRefinedInteractionColors(accentHex: number): { core: THREE.Color; halo: THREE.Color } {
  const accent = new THREE.Color(accentHex);
  accent.getHSL(scratchHsl);
  const warm = scratchHsl.h > 0.02 && scratchHsl.h < 0.2;
  const halo = accent.clone().lerp(warm ? REFINED_CHAMPAGNE : REFINED_ICE, 0.6);
  return { core: halo.clone().lerp(REFINED_WHITE, 0.62), halo };
}

export function easeOutCubic(t: number): number {
  const inv = 1 - Math.max(0, Math.min(1, t));
  return 1 - inv * inv * inv;
}

export function easeInOutQuad(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) * 0.5;
}

export interface PoweredAssetFxStateSnapshot {
  hovered: boolean; selected: boolean; active: boolean; pulseActive: boolean;
  powerLevel: number; lifecycleState: PoweredFxLifecycleState;
}
export interface ModelLocalBounds {
  w: number; h: number; d: number; minY: number; maxY: number; centerY: number; minZ: number; maxZ: number; centerZ: number;
}
export function getLocalBoundsFromSpec(asset: AssetDefinition, sizeMm: DimensionsMm): ModelLocalBounds {
  const w = mm(sizeMm.width), h = mm(sizeMm.height), d = mm(sizeMm.depth);
  const minY = asset.pivotY === 'center' ? -h * 0.5 : asset.pivotY === 'top' ? -h : 0, maxY = minY + h;
  const minZ = asset.pivotZ === 'back' ? 0 : -d * 0.5, maxZ = minZ + d;
  return { w, h, d, minY, maxY, centerY: (minY + maxY) * 0.5, minZ, maxZ, centerZ: (minZ + maxZ) * 0.5 };
}

export interface PoweredFxLifecycleStepResult {
  powerLevel: number; clickResponse: number; pulseProgress: number; pulseActive: boolean; pulseJustFinished: boolean; ramping: boolean;
}
export interface PoweredFxLifecycleTracker {
  setHovered: (hovered: boolean) => void;
  setSelected: (selected: boolean) => void;
  triggerClick: () => void;
  setActive: (active: boolean, immediate?: boolean) => boolean;
  step: (dtSec: number) => PoweredFxLifecycleStepResult;
  getSnapshot: () => PoweredAssetFxStateSnapshot;
  isPowerVisible: () => boolean;
}

export function createPoweredFxLifecycleTracker(stoppingDuration?: number): PoweredFxLifecycleTracker {
  let hovered = false, selected = false, active = false, powerLevel = 0, rampFrom = 0, rampTo = 0;
  let rampElapsed = 0, rampDuration = FX_STARTING_DURATION_SEC, ramping = false, pulseAge = -1, clickResponse = 0;
  const stepResult: PoweredFxLifecycleStepResult = { powerLevel: 0, clickResponse: 0, pulseProgress: -1, pulseActive: false, pulseJustFinished: false, ramping: false };
  const computeLifecycleState = (): PoweredFxLifecycleState =>
    pulseAge >= 0 ? 'click' : active ? (powerLevel < 0.995 ? 'starting' : 'running') : powerLevel > 0.005 ? 'starting' : selected ? 'selected' : hovered ? 'hover' : 'idle';

  return {
    setHovered(next) { hovered = next; },
    setSelected(next) { selected = next; },
    triggerClick() { pulseAge = 0; clickResponse = 1; },
    setActive(next, immediate = false) {
      const changed = active !== next, target = next ? 1 : 0;
      active = next;
      if (immediate) { powerLevel = rampFrom = rampTo = target; rampElapsed = rampDuration; ramping = false; return changed; }
      if (ramping && rampTo === target) return changed;
      if (Math.abs(powerLevel - target) > 1e-4) {
        rampFrom = powerLevel; rampTo = target; rampElapsed = 0;
        rampDuration = next ? FX_STARTING_DURATION_SEC : stoppingDuration ?? FX_STOPPING_DURATION_SEC;
        ramping = true;
      } else { powerLevel = target; ramping = false; }
      return changed;
    },
    step(dtSec) {
      const safeDt = Number.isFinite(dtSec) && dtSec > 0 ? Math.min(dtSec, 0.1) : 0.016;
      if (ramping) {
        rampElapsed = Math.min(rampDuration, rampElapsed + (!active && Number.isFinite(dtSec) ? Math.max(safeDt, dtSec) : safeDt));
        const rawT = rampDuration > 1e-5 ? rampElapsed / rampDuration : 1;
        powerLevel = rawT >= 1 ? ((ramping = false), rampTo) : rampFrom + (rampTo - rampFrom) * (rampTo > rampFrom ? easeOutCubic(rawT) : easeInOutQuad(rawT));
      }
      let pulseJustFinished = false, pulseProgress = -1;
      if (pulseAge >= 0) {
        pulseAge += safeDt;
        const t = pulseAge / FX_CLICK_PULSE_DURATION_SEC;
        if (t >= 1) { pulseAge = -1; clickResponse = 0; pulseJustFinished = true; }
        else { pulseProgress = t; clickResponse = Math.pow(1 - t, 1.85); }
      } else clickResponse = 0;
      stepResult.powerLevel = powerLevel; stepResult.clickResponse = clickResponse; stepResult.pulseProgress = pulseProgress;
      stepResult.pulseActive = pulseAge >= 0; stepResult.pulseJustFinished = pulseJustFinished; stepResult.ramping = ramping;
      return stepResult;
    },
    getSnapshot: () => ({ hovered, selected, active, pulseActive: pulseAge >= 0, powerLevel, lifecycleState: computeLifecycleState() }),
    isPowerVisible: () => active || powerLevel > 0,
  };
}

const withPolyOffset = <T extends THREE.Material>(mat: T, f: number): T => {
  mat.polygonOffset = true; mat.polygonOffsetFactor = mat.polygonOffsetUnits = f; return mat;
};
const makeLineMat = (color: THREE.Color | number, opacity: number, depthTest: boolean, vertexColors = false) =>
  new THREE.LineBasicMaterial({ color, vertexColors, transparent: true, opacity, depthTest, depthWrite: false, blending: THREE.AdditiveBlending });
const makeHiddenGroup = (name: string) => { const g = new THREE.Group(); g.name = name; g.visible = false; return g; };

export interface ModelInteractionLayers {
  hoverGroup: THREE.Group; selectedGroup: THREE.Group; pulseGroup: THREE.Group;
  setHoverVisible: (v: boolean) => void; setSelectedVisible: (v: boolean) => void;
  triggerClickVisual: (overrideColor?: number) => void;
  updateHover: (elapsedSec: number) => void; updateSelected: (elapsedSec: number) => void;
  updatePulse: (progress: number, elapsedSec: number) => void; hidePulse: () => void;
}

export function buildModelInteractionLayers(
  b: ModelLocalBounds, accentColor: number,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T, trackMat: <T extends THREE.Material>(m: T) => T
): ModelInteractionLayers {
  const footprintR = Math.hypot(b.w, b.d) * 0.54, footW = b.w, footD = Math.max(0.25 * b.w, b.d);
  const aspect = THREE.MathUtils.clamp(footW / footD, 0.25, 4.2), cornerRadius = aspect > 1.8 || aspect < 0.55 ? 0.16 : 0.28;
  const specOptical = deriveRefinedInteractionColors(accentColor), coreHex = specOptical.core.getHex(), haloHex = specOptical.halo.getHex();
  const pad = Math.min(0.04, Math.max(0.003, Math.min(b.w, b.h, b.d) * 0.09));
  const baseY = b.minY === 0 ? 0.003 : b.minY - Math.min(0.012, b.h * 0.045), isLarge = Math.max(footW, footD) > 2.2;

  const makeBrackets = (padMult: number, frac: number, color: THREE.Color | number, opacity: number, ro: number, parent: THREE.Group) => {
    const geo = trackGeo(buildHoloCornerBracketsGeometry(b.w + pad * padMult, b.h + pad * padMult, b.d + pad * padMult, frac));
    const mat = trackMat(makeLineMat(color, opacity, true));
    const segs = disableRaycast(new THREE.LineSegments(geo, mat));
    segs.position.set(0, b.centerY, b.centerZ); segs.renderOrder = ro; parent.add(segs);
    return { mat, segs };
  };
  const makeFloorPlane = (w: number, d: number, mat: THREE.Material, ro: number, y: number, parent: THREE.Group, name: string) => {
    const mesh = disableRaycast(new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2)), trackMat(mat)));
    mesh.position.set(0, y, b.centerZ); mesh.renderOrder = ro; mesh.name = name; parent.add(mesh);
    return mesh;
  };

  const hoverGroup = makeHiddenGroup('fx_hover_layer');
  const hoverContourMat = createFootprintContourGlowShaderMaterial({ coreColor: coreHex, haloColor: haloHex, opacity: isLarge ? 0.35 : 0.78, aspect, cornerRadius, mode: 0, intensity: isLarge ? 0.52 : 0.85 });
  makeFloorPlane(footW * (isLarge ? 1.2 : 1.38), footD * (isLarge ? 1.18 : 1.38), hoverContourMat, 22, baseY, hoverGroup, 'fx_hover_contour_glow');
  const hoverBracket = makeBrackets(1.8, 0.22, specOptical.core, isLarge ? 0.28 : 0.62, 24, hoverGroup);

  const selectedGroup = makeHiddenGroup('fx_selected_layer');
  const selectedContourMat = createFootprintContourGlowShaderMaterial({ coreColor: coreHex, haloColor: haloHex, opacity: isLarge ? 0.42 : 0.94, aspect, cornerRadius, mode: 1, intensity: isLarge ? 0.55 : 0.92 });
  makeFloorPlane(footW * (isLarge ? 1.22 : 1.44), footD * (isLarge ? 1.2 : 1.44), selectedContourMat, 24, baseY, selectedGroup, 'fx_selected_base_ring');
  const anchorRingSize = Math.min(Math.min(footW, footD) * 0.92, footprintR * 1.45);
  const selectedAnchorMat = withPolyOffset(createHoloHudRingShaderMaterial({
    coreColor: coreHex, haloColor: haloHex, opacity: 0.8, radius1: 0.8, thickness1: 0.0045, radius2: 0.6, thickness2: 0.0034,
    tickCount: 60, tickDuty: 0.24, rotSpeed1: -0.12, rotSpeed2: 0.42, sweepArc: 0, sweepFill: 0, centerDot: 0, expandMode: 0, intensity: 0.65,
  }), -4);
  const selectedAnchorMesh = makeFloorPlane(anchorRingSize, anchorRingSize, selectedAnchorMat, 25, baseY, selectedGroup, 'fx_selected_anchor_ring');
  const selectedBracket = makeBrackets(2.1, 0.2, specOptical.core, 0.56, 26, selectedGroup);

  const pulseGroup = makeHiddenGroup('fx_click_pulse_layer');
  const pulseWaveMat = withPolyOffset(createHoloHudRingShaderMaterial({ coreColor: coreHex, haloColor: haloHex, opacity: 0.72, thickness1: 0.0052, thickness2: 0.0038, expandMode: 2, intensity: 1.05 }), -5);
  makeFloorPlane(footprintR * 3.4, footprintR * 3.4, pulseWaveMat, 27, baseY, pulseGroup, 'fx_click_pulse_wave');
  const pulseFlash = makeBrackets(2.5, 0.26, 0xffffff, 0, 28, pulseGroup);

  return {
    hoverGroup, selectedGroup, pulseGroup,
    setHoverVisible(v) { hoverGroup.visible = v; },
    setSelectedVisible(v) { selectedGroup.visible = v; },
    triggerClickVisual(overrideColor) {
      pulseGroup.visible = true;
      const pal = deriveRefinedInteractionColors(overrideColor ?? accentColor);
      pulseWaveMat.uniforms.uCoreColor.value.copy(pal.core);
      pulseWaveMat.uniforms.uHaloColor.value.copy(pal.halo);
      pulseWaveMat.uniforms.uProgress.value = 0; pulseWaveMat.uniforms.uOpacity.value = 0.72;
      pulseFlash.mat.color.copy(pal.core); pulseFlash.mat.opacity = 0; pulseFlash.segs.scale.setScalar(1.0);
    },
    updateHover(t) {
      const breath = 0.5 + 0.5 * Math.sin(t * 1.8);
      hoverBracket.mat.opacity = 0.2 + 0.1 * breath;
      hoverContourMat.uniforms.uTime.value = t; hoverContourMat.uniforms.uOpacity.value = 0.32 + 0.08 * breath;
    },
    updateSelected(t) {
      const breath = 0.5 + 0.5 * Math.sin(t * 1.6);
      selectedContourMat.uniforms.uTime.value = t; selectedContourMat.uniforms.uOpacity.value = 0.36 + 0.08 * breath;
      selectedAnchorMat.uniforms.uTime.value = t; selectedAnchorMat.uniforms.uOpacity.value = 0.32 + 0.1 * breath;
      selectedAnchorMesh.scale.setScalar(0.985 + 0.025 * breath);
      selectedBracket.mat.opacity = 0.18 + 0.1 * breath;
    },
    updatePulse(p, t) {
      pulseWaveMat.uniforms.uProgress.value = p; pulseWaveMat.uniforms.uTime.value = t;
      pulseFlash.mat.opacity = 0.4 * THREE.MathUtils.smoothstep(p, 0, 0.14) * Math.pow(1 - p, 1.6);
      pulseFlash.segs.scale.setScalar(1 + easeOutCubic(p) * 0.05);
    },
    hidePulse() { pulseGroup.visible = false; },
  };
}

export type SceneInteractionHostTarget = THREE.Object3D | ReadonlyArray<THREE.Object3D> | null;
export interface SceneInteractionFxOverlay {
  root: THREE.Group;
  setHoverTarget: (hostObj: SceneInteractionHostTarget, accentColor?: number) => void;
  setSelectedTarget: (hostObj: SceneInteractionHostTarget, accentColor?: number) => void;
  triggerClickPulse: (hostObj: SceneInteractionHostTarget, accentColor?: number) => void;
  update: (dtSec: number, elapsedSec: number) => boolean;
  getHoverActive: () => boolean; getSelectedActive: () => boolean; getActivePulseCount: () => number;
  dispose: () => void;
}

interface ActiveClickPulse {
  group: THREE.Group; waveMat: THREE.ShaderMaterial; flashBrackets: THREE.LineSegments; flashMat: THREE.LineBasicMaterial;
  baseBracketScale: THREE.Vector3; bounceTarget: THREE.Object3D | null; origScale: THREE.Vector3; age: number; duration: number;
}

const isHostArray = (t: SceneInteractionHostTarget): t is readonly THREE.Object3D[] => Array.isArray(t);
function computeSolidObjectBounds(hostTarget: THREE.Object3D | ReadonlyArray<THREE.Object3D>, targetBox: THREE.Box3, scratchBox: THREE.Box3): boolean {
  const hosts = isHostArray(hostTarget) ? hostTarget : [hostTarget];
  targetBox.makeEmpty();
  for (const hostObj of hosts) {
    hostObj.updateWorldMatrix(true, true);
    const mepLocalBox =
      hostObj.userData?.mepGlbInstanced === true &&
      hostObj.userData?.mepGlbLocalBox instanceof THREE.Box3 &&
      !hostObj.userData.mepGlbLocalBox.isEmpty()
        ? (hostObj.userData.mepGlbLocalBox as THREE.Box3)
        : null;
    if (mepLocalBox) {
      scratchBox.copy(mepLocalBox).applyMatrix4(hostObj.matrixWorld);
      if (!scratchBox.isEmpty()) targetBox.union(scratchBox);
      continue;
    }
    hostObj.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || !obj.visible || obj.raycast !== THREE.Mesh.prototype.raycast) return;
      const mat = Array.isArray(obj.material) ? obj.material[0] : obj.material;
      if (!mat || mat.colorWrite === false) return;
      scratchBox.setFromObject(obj);
      if (!scratchBox.isEmpty()) targetBox.union(scratchBox);
    });
  }
  if (targetBox.isEmpty()) for (const h of hosts) { scratchBox.setFromObject(h); if (!scratchBox.isEmpty()) targetBox.union(scratchBox); }
  return !targetBox.isEmpty();
}

export function createSceneInteractionFxOverlay(scene: THREE.Scene): SceneInteractionFxOverlay {
  const root = new THREE.Group();
  root.name = 'powered_scene_interaction_fx';
  scene.add(root);

  const tmpBox = new THREE.Box3(), scratchBox = new THREE.Box3(), tmpCenter = new THREE.Vector3(), tmpSize = new THREE.Vector3();
  const unitBracketsGeo = buildHoloCornerBracketsGeometry(1, 1, 1, 0.22);
  const bVerts = unitBracketsGeo.getAttribute('position').count;
  const bColors = new Float32Array(bVerts * 4);
  bColors.fill(1);
  unitBracketsGeo.setAttribute('color', new THREE.BufferAttribute(bColors, 4));
  const unitPlaneGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const { cool } = OPTICAL_PALETTES;

  const hoverGroup = makeHiddenGroup('scene_hover_highlight');
  const hoverBracketMat = makeLineMat(cool.core, 0.32, false, true);
  const hoverOutline = disableRaycast(new THREE.LineSegments(unitBracketsGeo, hoverBracketMat));
  hoverOutline.renderOrder = 25;
  const hoverContourMat = createFootprintContourGlowShaderMaterial({ coreColor: cool.core, haloColor: cool.halo, opacity: 0.5, mode: 0, intensity: 0.62 });
  const hoverContour = disableRaycast(new THREE.Mesh(unitPlaneGeo, hoverContourMat));
  hoverContour.name = 'scene_hover_contour_glow'; hoverContour.renderOrder = 23;
  hoverGroup.add(hoverOutline, hoverContour);
  root.add(hoverGroup);

  const selectedGroup = makeHiddenGroup('scene_selected_highlight');
  const selectedContourMat = createFootprintContourGlowShaderMaterial({ coreColor: cool.core, haloColor: cool.halo, opacity: 0.62, mode: 1, intensity: 0.66 });
  const selectedContour = disableRaycast(new THREE.Mesh(unitPlaneGeo, selectedContourMat));
  selectedContour.name = 'scene_selected_base_ring'; selectedContour.renderOrder = 24;
  const selectedAnchorMat = withPolyOffset(createHoloHudRingShaderMaterial({
    coreColor: cool.core, haloColor: cool.halo, opacity: 0.72, radius1: 0.8, thickness1: 0.0042, radius2: 0.6, thickness2: 0.0032,
    tickCount: 60, tickDuty: 0.24, rotSpeed1: -0.12, rotSpeed2: 0.42, sweepArc: 0.9, sweepFill: 0, centerDot: 0.016, expandMode: 0, intensity: 1.0,
  }), -4);
  const selectedAnchor = disableRaycast(new THREE.Mesh(unitPlaneGeo, selectedAnchorMat));
  selectedAnchor.name = 'scene_selected_anchor_ring'; selectedAnchor.renderOrder = 25;
  const selectedBracketMat = makeLineMat(cool.core, 0.3, false, true);
  const selectedBrackets = disableRaycast(new THREE.LineSegments(unitBracketsGeo, selectedBracketMat));
  selectedBrackets.name = 'scene_selected_brackets'; selectedBrackets.renderOrder = 26;
  selectedGroup.add(selectedContour, selectedAnchor, selectedBrackets);
  root.add(selectedGroup);

  let hoveredHost: SceneInteractionHostTarget = null, selectedHost: SceneInteractionHostTarget = null, selectedAnchorBaseScale = 0.5;
  const activePulses: ActiveClickPulse[] = [];

  const resolveHostBounds = (hostObj: SceneInteractionHostTarget) =>
    Boolean(hostObj && !(isHostArray(hostObj) && hostObj.length === 0) && computeSolidObjectBounds(hostObj, tmpBox, scratchBox));

  const syncFittedContour = (
    mesh: THREE.Mesh, mat: THREE.ShaderMaterial, center: THREE.Vector3, size: THREE.Vector3,
    minY: number, yLift: number, expandMult: number, pal: { core: THREE.Color; halo: THREE.Color }, baseIntensity: number
  ) => {
    const fw = Math.max(0.24, size.x), fd = Math.max(0.24, size.z), isRoom = Math.max(fw, fd) > 1.8;
    const expand = isRoom ? Math.min(expandMult, 1.38) : expandMult, aspect = THREE.MathUtils.clamp(fw / fd, 0.25, 4.2);
    mesh.position.set(center.x, Math.max(0.02, minY + yLift), center.z);
    mesh.scale.set(fw * expand, 1, fd * expand);
    mat.uniforms.uAspect.value = aspect;
    mat.uniforms.uCornerRadius.value = isRoom ? 0.08 : aspect > 1.8 || aspect < 0.55 ? 0.16 : 0.28;
    mat.uniforms.uCoreColor.value.copy(pal.core); mat.uniforms.uHaloColor.value.copy(pal.halo);
    mat.uniforms.uIntensity.value = isRoom ? baseIntensity * 0.6 : baseIntensity;
  };
  const setBracketBox = (obj: THREE.Object3D, padMin: number, padFrac: number) => {
    obj.position.copy(tmpCenter);
    obj.scale.set(Math.max(0.12, tmpSize.x + Math.max(padMin, tmpSize.x * padFrac)), Math.max(0.12, tmpSize.y + Math.max(padMin, tmpSize.y * padFrac)), Math.max(0.12, tmpSize.z + Math.max(padMin, tmpSize.z * padFrac)));
  };
  const cleanupPulse = (p: ActiveClickPulse) => {
    if (p.bounceTarget) { p.bounceTarget.scale.copy(p.origScale); p.bounceTarget.updateMatrix(); }
    p.waveMat.dispose(); p.flashMat.dispose(); root.remove(p.group);
  };

  return {
    root,
    setHoverTarget(hostObj, accentColor = 0x38d9ff) {
      hoveredHost = hostObj;
      if (!resolveHostBounds(hostObj)) { hoverGroup.visible = false; return; }
      tmpBox.getCenter(tmpCenter); tmpBox.getSize(tmpSize);
      const pal = deriveRefinedInteractionColors(accentColor);
      setBracketBox(hoverOutline, 0.024, 0.05);
      hoverBracketMat.color.copy(pal.core);
      syncFittedContour(hoverContour, hoverContourMat, tmpCenter, tmpSize, tmpBox.min.y, 0.016, 1.28, pal, 0.62);
      hoverGroup.visible = true;
    },
    setSelectedTarget(hostObj, accentColor = 0x38d9ff) {
      selectedHost = hostObj;
      if (!resolveHostBounds(hostObj)) { selectedGroup.visible = false; return; }
      tmpBox.getCenter(tmpCenter); tmpBox.getSize(tmpSize);
      const pal = deriveRefinedInteractionColors(accentColor);
      syncFittedContour(selectedContour, selectedContourMat, tmpCenter, tmpSize, tmpBox.min.y, 0.02, 1.34, pal, 0.66);
      selectedAnchorBaseScale = Math.max(0.4, Math.min(Math.hypot(tmpSize.x, tmpSize.z) * 1.3, 2.2));
      selectedAnchor.position.set(tmpCenter.x, Math.max(0.024, tmpBox.min.y + 0.024), tmpCenter.z);
      selectedAnchor.scale.set(selectedAnchorBaseScale, 1, selectedAnchorBaseScale);
      selectedAnchorMat.uniforms.uCoreColor.value.copy(pal.core); selectedAnchorMat.uniforms.uHaloColor.value.copy(pal.halo);
      setBracketBox(selectedBrackets, 0.03, 0.06);
      selectedBracketMat.color.copy(pal.core);
      selectedGroup.visible = true;
    },
    triggerClickPulse(hostObj, accentColor = 0x38d9ff) {
      if (!resolveHostBounds(hostObj)) return;
      tmpBox.getCenter(tmpCenter); tmpBox.getSize(tmpSize);
      const pal = deriveRefinedInteractionColors(accentColor), pulseGrp = new THREE.Group();
      const baseR = Math.max(0.2, Math.min(1.65, Math.hypot(tmpSize.x, tmpSize.z) * 0.52));
      const waveMat = withPolyOffset(createHoloHudRingShaderMaterial({ coreColor: pal.core.getHex(), haloColor: pal.halo.getHex(), opacity: 0.7, thickness1: 0.0052, thickness2: 0.0038, expandMode: 2, intensity: 1.05 }), -5);
      const waveMesh = disableRaycast(new THREE.Mesh(unitPlaneGeo, waveMat));
      waveMesh.position.set(tmpCenter.x, Math.max(0.03, tmpBox.min.y + 0.026), tmpCenter.z);
      waveMesh.scale.set(baseR * 3.4, 1, baseR * 3.4); waveMesh.renderOrder = 27;
      const flashMat = makeLineMat(pal.core, 0, false, true);
      const flashBrackets = disableRaycast(new THREE.LineSegments(unitBracketsGeo, flashMat));
      flashBrackets.position.copy(tmpCenter);
      const baseBracketScale = new THREE.Vector3(Math.max(0.12, tmpSize.x + 0.028), Math.max(0.12, tmpSize.y + 0.028), Math.max(0.12, tmpSize.z + 0.028));
      flashBrackets.scale.copy(baseBracketScale); flashBrackets.renderOrder = 28;
      pulseGrp.add(waveMesh, flashBrackets); root.add(pulseGrp);
      const singleHost = isHostArray(hostObj) ? null : hostObj;
      const canBounce = singleHost !== null && singleHost.userData?.selectableType === 'item' && !activePulses.some((p) => p.bounceTarget === singleHost);
      activePulses.push({
        group: pulseGrp, waveMat, flashBrackets, flashMat, baseBracketScale,
        bounceTarget: canBounce ? singleHost : null, origScale: singleHost ? singleHost.scale.clone() : new THREE.Vector3(1, 1, 1),
        age: 0, duration: FX_CLICK_PULSE_DURATION_SEC,
      });
    },
    update(dtSec, elapsedSec) {
      const safeDt = Number.isFinite(dtSec) && dtSec > 0 ? Math.min(dtSec, 0.1) : 0.016;
      const safeElapsed = Number.isFinite(elapsedSec) ? elapsedSec : 0;
      let needsRender = false;
      if (hoverGroup.visible && hoveredHost) {
        needsRender = true;
        const breath = 0.5 + 0.5 * Math.sin(safeElapsed * 1.8);
        hoverBracketMat.opacity = 0.24 + 0.12 * breath;
        hoverContourMat.uniforms.uTime.value = safeElapsed; hoverContourMat.uniforms.uOpacity.value = 0.38 + 0.08 * breath;
      }
      if (selectedGroup.visible && selectedHost) {
        needsRender = true;
        const breath = 0.5 + 0.5 * Math.sin(safeElapsed * 1.6);
        selectedContourMat.uniforms.uTime.value = safeElapsed; selectedContourMat.uniforms.uOpacity.value = 0.44 + 0.08 * breath;
        selectedAnchorMat.uniforms.uTime.value = safeElapsed; selectedAnchorMat.uniforms.uOpacity.value = 0.62 + 0.14 * breath;
        const s = selectedAnchorBaseScale * (0.985 + 0.025 * breath);
        selectedAnchor.scale.set(s, 1, s); selectedBracketMat.opacity = 0.22 + 0.1 * breath;
      }
      for (let i = activePulses.length - 1; i >= 0; i--) {
        const p = activePulses[i];
        p.age += safeDt;
        const t = p.age / p.duration;
        if (t >= 1) { cleanupPulse(p); activePulses.splice(i, 1); continue; }
        needsRender = true;
        p.waveMat.uniforms.uProgress.value = t; p.waveMat.uniforms.uTime.value = safeElapsed;
        p.flashMat.opacity = 0.4 * THREE.MathUtils.smoothstep(t, 0, 0.14) * Math.pow(1 - t, 1.6);
        p.flashBrackets.scale.copy(p.baseBracketScale).multiplyScalar(1 + easeOutCubic(t) * 0.05);
        if (p.bounceTarget) {
          p.bounceTarget.scale.copy(p.origScale).multiplyScalar(1 + Math.sin(t * Math.PI * 1.85) * Math.exp(-t * 4.4) * 0.014);
          p.bounceTarget.updateMatrix();
        }
      }
      return needsRender;
    },
    getHoverActive: () => hoverGroup.visible,
    getSelectedActive: () => selectedGroup.visible,
    getActivePulseCount: () => activePulses.length,
    dispose() {
      for (const p of activePulses) cleanupPulse(p);
      activePulses.length = 0;
      for (const r of [unitBracketsGeo, unitPlaneGeo, hoverBracketMat, hoverContourMat, selectedContourMat, selectedAnchorMat, selectedBracketMat]) r.dispose();
      scene.remove(root);
    },
  };
}
