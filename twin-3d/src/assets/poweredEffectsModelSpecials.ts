import * as THREE from 'three';
import { buildPurifier, climateController } from './poweredEffectsClimateFx';
import { mm } from '../core/geometryUtils';
import type { CompiledFloorPlan, ResolvedItem, RoomSpec, StudioTheme } from '../core/types';
import { buildInteriorFx } from './poweredEffectsInterior';
import { buildOpticalFx } from './poweredEffectsOptics';
import { createPoweredFxLifecycleTracker, getLocalBoundsFromSpec } from './poweredEffectsLifecycle';
import { kelvinToHex } from '../smart/smartHomeEngine';
import type { SmartHomeState } from '../smart/smartHomeTypes';

const NO_RAYCAST = () => {};

const isWallCutHidden = (
  hostWallId: string | undefined,
  bottomMm: number,
  cutWallIds: Set<string>,
  cutHeightMm: number
): boolean => Boolean(hostWallId && cutWallIds.has(hostWallId)) && bottomMm >= cutHeightMm - 40;

export interface ModelSpecialsFxSubsystem {
  tvGroup: THREE.Group;
  deviceSpecialsGroup: THREE.Group;
  update: (
    state: SmartHomeState,
    dtSec: number,
    elapsedSec: number,
    theme: StudioTheme,
    cutWallIds: Set<string>,
    cutHeightMm: number,
    lerpFast: number,
    lerpSmooth: number,
    isFirstFrame: boolean
  ) => void;
  dispose: () => void;
}

export const MODEL_SPECIAL_GROUPS: Readonly<Record<string, string>> = {
  downlight_fixture: 'aperture',
  spotlight_fixture: 'aperture',
  track_light_bar: 'aperture',
  panel_light_fixture: 'aperture',
  tv_wall: 'tv',
  fridge_double: 'fridge',
  air_purifier: 'purifier',
  washer_dryer: 'washer',
  range_hood: 'hood',
  shower_set: 'shower',
  toilet_standard: 'toilet',
  smart_control_panel: 'screen',
  smart_panel_10: 'screen',
  smart_panel_4: 'screen',
  switch_single: 'switch',
  switch_double: 'switch',
  switch_triple: 'switch',
  switch_quad: 'switch',
  distribution_box: 'panel',
  weak_current_box: 'panel',
};

/** The studio and the asset lab share optics and timing. Only the room projection,
 * film light and the sources of power (device, scene, circuit) are specific to the house. */
export function createModelSpecialsFxSubsystem(opts: {
  compiled: CompiledFloorPlan;
  roomMap: ReadonlyMap<string, RoomSpec>;
  heroMode: boolean;
  radialGlowTex: THREE.Texture | null;
}): ModelSpecialsFxSubsystem {
  const { compiled, roomMap, heroMode, radialGlowTex } = opts;
  const standards = compiled.standards;

  const trackedGeos: THREE.BufferGeometry[] = [];
  const trackedMats: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => (trackedGeos.push(g), g);
  const trackMat = <T extends THREE.Material>(m: T): T => (trackedMats.push(m), m);
  const makeItemGroup = (prefix: string, item: ResolvedItem): THREE.Group => {
    const g = new THREE.Group();
    g.name = `${prefix}_${item.spec.id}`;
    g.position.set(mm(item.xMm), mm(item.elevationMm), mm(item.yMm));
    g.rotation.y = item.rotationRad;
    return g;
  };

  const fxBasicMat = (
    color: number,
    opacity: number,
    extra?: {
      map?: THREE.Texture;
      blending?: THREE.Blending;
      poly?: number;
    }
  ) =>
    trackMat(
      new THREE.MeshBasicMaterial({
        color,
        opacity,
        transparent: true,
        depthWrite: false,
        map: extra?.map ?? null,
        blending: extra?.blending ?? THREE.NormalBlending,
        polygonOffset: Boolean(extra?.poly),
        polygonOffsetFactor: extra?.poly ?? 0,
        polygonOffsetUnits: extra?.poly ?? 0,
      })
    );

  const fxMesh = (
    parent: THREE.Group,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    order: number,
    at: [number, number, number],
    opts?: { rotX?: number }
  ) => {
    const mesh = new THREE.Mesh(trackGeo(geo), mat);
    mesh.position.set(...at);
    mesh.rotation.x = opts?.rotX ?? 0;
    mesh.renderOrder = order;
    mesh.raycast = NO_RAYCAST;
    parent.add(mesh);
    return mesh;
  };

  const tvGroup = new THREE.Group();
  tvGroup.name = 'fx_tv_cinema';
  const deviceSpecialsGroup = new THREE.Group();
  deviceSpecialsGroup.name = 'fx_device_specials';
  const updates: Array<ModelSpecialsFxSubsystem['update']> = [];
  const disposers: Array<() => void> = [];
  const lightsByRoom = new Map<string, SmartHomeState['lights'][number]>();
  const applianceByItemId = new Map<string, SmartHomeState['appliances'][number]>();
  const activeTvIds = new Set<string>();
  const dusk = new THREE.Color(0xffb56b),
    sky = new THREE.Color(0x6fa7bd);

  for (const resolved of compiled.resolvedItems) {
    const assetId = resolved.asset.id;
    const kind = MODEL_SPECIAL_GROUPS[assetId];
    if (!kind || (heroMode && kind !== 'tv')) continue;
    const itemId = resolved.spec.id;
    const roomId = resolved.spec.roomId ?? '';
    const bounds = getLocalBoundsFromSpec(resolved.asset, resolved.size);
    const g = makeItemGroup('fx_' + kind, resolved);
    (kind === 'tv' ? tvGroup : deviceSpecialsGroup).add(g);

    if (kind === 'aperture') {
      // The architectural fixtures share a room circuit. Only light the
      // aperture, never the cap seen from the roofless overview.
      const track = assetId === 'track_light_bar';
      const panel = assetId === 'panel_light_fixture';
      const { w, d, minY } = bounds;
      const mat = fxBasicMat(0xffe8cb, 0, { blending: THREE.AdditiveBlending });
      for (const x of track ? [-w * 0.26, w * 0.26] : [0]) {
        const geo = panel
          ? new THREE.PlaneGeometry(w - 0.014, d - 0.014)
          : new THREE.CircleGeometry(Math.min(w, d) * (track ? 0.31 : 0.355), 24);
        fxMesh(g, geo, mat, 4, [x, minY - 0.0002, 0], { rotX: Math.PI / 2 });
      }
      const lifecycle = createPoweredFxLifecycleTracker();
      g.visible = false;
      updates.push((_state, dt, _elapsed, _theme, _cut, _height, _fast, _smooth, first) => {
        const light = lightsByRoom.get(roomId);
        lifecycle.setActive(Boolean(light?.on), first);
        const { powerLevel } = lifecycle.step(dt);
        g.visible = powerLevel > 0;
        if (light && g.visible) {
          mat.color.setHex(kelvinToHex(light.kelvin));
          mat.opacity = 0.58 * powerLevel * light.brightness / 100;
        }
      });
      continue;
    }

    if (assetId === 'fridge_double') {
      // Issue #501: 卡萨帝/博世顶奢极简克制冷感（发丝中缝微光 + 极简温控细条 + 贴地极淡无颗粒冰雾）
      const { w: wM, h: hM, maxZ: frontZ } = bounds;
      const seamMat = fxBasicMat(0xdce8f0, 0.22);
      fxMesh(g, new THREE.BoxGeometry(0.0045, hM * 0.76, 0.003), seamMat, 4, [0, hM * 0.5, frontZ + 0.003]);
      const freshBarMat = fxBasicMat(0xe8f2f8, 0.24);
      fxMesh(g, new THREE.BoxGeometry(wM * 0.22, 0.0045, 0.003), freshBarMat, 4, [
        wM * 0.24,
        hM * 0.72,
        frontZ + 0.003,
      ]);
      const floorGlowMat = radialGlowTex
        ? fxBasicMat(0xb8d4e3, 0.045, { map: radialGlowTex, blending: THREE.AdditiveBlending, poly: -3 })
        : null;
      const floorGlowMesh = floorGlowMat
        ? fxMesh(g, new THREE.PlaneGeometry(wM * 1.18, 0.52), floorGlowMat, 3, [0, 0.012, frontZ + 0.16], {
            rotX: -Math.PI / 2,
          })
        : null;

      const lifecycle = createPoweredFxLifecycleTracker();
      updates.push((_state, dt, elapsedSec, theme, _cut, _height, _fast, _smooth, first) => {
        const appliance = applianceByItemId.get(itemId);
        lifecycle.setActive(Boolean(appliance?.on), first);
        const { powerLevel } = lifecycle.step(dt);
        g.visible = powerLevel > 0;
        if (powerLevel <= 0) return;
        const isNight = theme === 'night',
          isDark = isNight || theme === 'sunset';
        const boost = appliance?.mode === 'boost';
        const breath = 0.5 + 0.5 * Math.sin(elapsedSec * (boost ? 1.95 : 1.45));
        const level = powerLevel * (boost ? 1.32 : 1);
        seamMat.opacity = level * ((isNight ? 0.2 : isDark ? 0.16 : 0.12) + 0.05 * breath);
        freshBarMat.opacity = level * ((isNight ? 0.24 : isDark ? 0.18 : 0.14) + 0.06 * breath);
        if (floorGlowMesh && floorGlowMat)
          floorGlowMat.opacity = level * ((isNight ? 0.045 : isDark ? 0.032 : 0.02) + 0.015 * breath);
      });
      continue;
    }

    if (assetId === 'air_purifier') {
      const fx = buildPurifier(g, { trackGeo, trackMat }, bounds, itemId);
      const step = climateController(g, fx);
      updates.push((_state, dt, elapsed, _theme, _cut, _height, _fast, _smooth, first) => {
        const app = applianceByItemId.get(itemId);
        step(Boolean(app?.on), app?.mode ?? 'auto', dt, elapsed, first, app?.pm25);
      });
      continue;
    }

    const hostWallId =
      resolved.spec.placement.mode === 'wall_attach' ? resolved.spec.placement.wallId : undefined;
    const bottomMm = resolved.elevationMm + bounds.minY * 1000;
    const roomFloor = roomMap.get(roomId)?.floorElevationMm ?? 0;
    const receiverY = mm(
      roomFloor - resolved.elevationMm + (kind === 'hood' ? standards.ergonomics.kitchenCounterHeight : 8)
    );
    const effect =
      kind === 'screen' || kind === 'panel' || kind === 'switch'
        ? buildOpticalFx(assetId, g, bounds)
        : buildInteriorFx(assetId, g, bounds, { itemId, receiverY });
    disposers.push(effect.dispose);

    // Stay in the light pool at zero intensity so toggling the screen never
    // changes NUM_POINT_LIGHTS (and never recompiles every PBR shader).
    let cinema: THREE.PointLight | undefined;
    let bounce: THREE.MeshBasicMaterial | undefined;
    if (kind === 'tv') {
      const lighting = makeItemGroup('fx_cinema_light', resolved);
      cinema = new THREE.PointLight(0xffb56b, 0, 5.6, 1.65);
      cinema.position.set(0, 0, bounds.maxZ + 0.52);
      lighting.add(cinema);
      tvGroup.add(lighting);
      if (radialGlowTex) {
        bounce = fxBasicMat(0x6cb8e6, 0, { map: radialGlowTex, poly: -2 });
        fxMesh(g, new THREE.PlaneGeometry(2.5, 2.2), bounce, 3, [0, receiverY + 0.014, bounds.maxZ + 1.15], {
          rotX: -Math.PI / 2,
        });
      }
    }

    // The tiny status window sits inside the metal bezel, independent of
    // the brightness of the micro UI. It switches off with the same envelope.
    let status: THREE.MeshBasicMaterial | undefined;
    if (kind === 'screen') {
      status = fxBasicMat(0xebd9b5, 0);
      const sensor = fxMesh(g, new THREE.CircleGeometry(0.0007, 12), status, 21, [
        bounds.w * 0.34,
        bounds.h * 0.455,
        bounds.maxZ + 0.001,
      ]);
      sensor.name = 'fx_panel_status_window';
    }

    const lifecycle = createPoweredFxLifecycleTracker();
    g.visible = false;
    updates.push((state, dt, elapsed, theme, cut, cutHeight, _fast, _smooth, first) => {
      const hidden = isWallCutHidden(hostWallId, bottomMm, cut, cutHeight);
      const app = applianceByItemId.get(itemId);
      let on: boolean;
      switch (kind) {
        case 'tv':
          on = activeTvIds.has(itemId);
          break;
        case 'switch':
          on = Boolean(lightsByRoom.get(roomId)?.on);
          break;
        case 'panel':
          on = true;
          break;
        case 'screen':
          on = state.activeScene !== 'away';
          break;
        default:
          on = Boolean(app?.on);
      }
      lifecycle.setActive(on && !hidden, first || hidden);
      const { powerLevel } = lifecycle.step(kind === 'tv' && on ? dt * 2.2 : dt);
      if (powerLevel === 0 && !g.visible) return;
      g.visible = powerLevel > 0;
      effect.update(elapsed, powerLevel, app?.mode);
      if (status) status.opacity = 0.65 * powerLevel;
      if (cinema) {
        const night = theme === 'night',
          sunset = theme === 'sunset';
        const movie = state.activeScene === 'cinema';
        const light = powerLevel * (0.94 + 0.035 * Math.sin(elapsed * 2.1) + 0.025 * Math.sin(elapsed * 4.1));
        cinema.color.copy(dusk).lerp(sky, 0.5 + 0.5 * Math.sin(elapsed * 0.9));
        cinema.intensity = light * (night ? (movie ? 5.3 : 4.4) : sunset ? 2.6 : 1.35);
        if (bounce) {
          bounce.color.copy(cinema.color);
          bounce.opacity = light * (night ? (movie ? 0.31 : 0.24) : sunset ? 0.18 : 0.09);
        }
      }
    });
  }

  const update: ModelSpecialsFxSubsystem['update'] = (
    state,
    dt,
    elapsed,
    theme,
    cut,
    height,
    fast,
    smooth,
    first
  ) => {
    activeTvIds.clear();
    for (const tv of state.tvs) if (tv.on) activeTvIds.add(tv.itemId);
    lightsByRoom.clear();
    for (const light of state.lights) lightsByRoom.set(light.roomId, light);
    applianceByItemId.clear();
    if (state.appliances)
      for (const app of state.appliances) if (app.itemId) applianceByItemId.set(app.itemId, app);
    for (const step of updates) step(state, dt, elapsed, theme, cut, height, fast, smooth, first);
  };

  const dispose = () => {
    for (const release of disposers) release();
    for (const geometry of trackedGeos) geometry.dispose();
    for (const material of trackedMats) material.dispose();
    updates.length = disposers.length = trackedGeos.length = trackedMats.length = 0;
    activeTvIds.clear();
    lightsByRoom.clear();
    applianceByItemId.clear();
    tvGroup.clear();
    deviceSpecialsGroup.clear();
  };

  return { tvGroup, deviceSpecialsGroup, update, dispose };
}
