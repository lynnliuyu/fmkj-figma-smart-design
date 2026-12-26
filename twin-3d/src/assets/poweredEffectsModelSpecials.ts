import * as THREE from 'three';
import { isCeilingFlushItem, resolveCeilingMountElevationMm } from '../core/ceilingFlushSync';
import { mm } from '../core/geometryUtils';
import type { CompiledFloorPlan, ResolvedItem, RoomSpec, StudioTheme } from '../core/types';
import { freezeStaticSubtree } from '../smart/smartFxShared';
import { kelvinToHex } from '../smart/smartHomeEngine';
import type { SmartHomeState } from '../smart/smartHomeTypes';
import { buildPurifier, climateController } from './poweredEffectsClimateFx';
import { buildInteriorFx } from './poweredEffectsInterior';
import { createPoweredFxLifecycleTracker, getLocalBoundsFromSpec } from './poweredEffectsLifecycle';
import { buildOpticalFx } from './poweredEffectsOptics';

const NO_RAYCAST = () => {};
const isWallCutHidden = (wallId: string | undefined, bottomMm: number, cutWallIds: Set<string>, cutHeightMm: number) =>
  Boolean(wallId && cutWallIds.has(wallId)) && bottomMm >= cutHeightMm - 40;

export interface ModelSpecialsFxSubsystem {
  tvGroup: THREE.Group;
  deviceSpecialsGroup: THREE.Group;
  update: (
    state: SmartHomeState, dtSec: number, elapsedSec: number, theme: StudioTheme,
    cutWallIds: Set<string>, cutHeightMm: number, lerpFast: number, lerpSmooth: number, isFirstFrame: boolean
  ) => void;
  setFirstPersonCeilingMode: (active: boolean) => void;
  dispose: () => void;
}

export const MODEL_SPECIAL_GROUPS: Readonly<Record<string, string>> = {
  downlight_fixture: 'aperture', spotlight_fixture: 'aperture', track_light_bar: 'aperture', panel_light_fixture: 'aperture',
  tv_wall: 'tv', fridge_double: 'fridge', air_purifier: 'purifier', washer_dryer: 'washer', range_hood: 'hood',
  shower_set: 'shower', toilet_standard: 'toilet', smart_control_panel: 'screen', smart_panel_10: 'screen', smart_panel_4: 'screen',
  switch_single: 'switch', switch_double: 'switch', switch_triple: 'switch', switch_quad: 'switch',
  distribution_box: 'panel', weak_current_box: 'panel',
};

const SWITCH_BATCH_VERT = `attribute float aInstOpacity;varying vec2 vUv;varying float vOp;void main(){vUv=uv;vOp=aInstOpacity;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.);}`;
const SWITCH_BATCH_FRAG = `varying vec2 vUv;varying float vOp;uniform float uTime;
float line(float d,float w){float aa=max(fwidth(d),.0001);return (1.-smoothstep(max(0.,w-aa*.5),w+aa*.7,abs(d)))*min(1.,w*2./aa);}
void main(){
if(vOp<.002)discard;vec2 p=vUv*2.-1.,q=abs(p)-vec2(.916,.916);
float d=length(max(q,0.))+min(max(q.x,q.y),0.)-.046,led=length(vec2(max(0.,abs(p.x)-.145),p.y+.60));
float halo=.14*exp(-abs(d)*30.)+.32*exp(-led*22.),cut=line(d,.008)*(.18+.36*(1.-vUv.y))+.85*line(led,.016);
float a=clamp((halo+cut*(.94+.06*sin(uTime*1.7)))*vOp,0.,1.);if(a<.001)discard;gl_FragColor=vec4(1.,.805,.546,a);
}`;

function mergeWorldMeshes(meshes: THREE.Mesh[], fallbackUv = 0): THREE.BufferGeometry | null {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], v = new THREE.Vector3();
  let cursor = 0;
  for (const m of meshes) {
    m.updateWorldMatrix(true, false);
    const pAttr = m.geometry.getAttribute('position'), uAttr = m.geometry.getAttribute('uv'), iAttr = m.geometry.getIndex();
    if (!pAttr) continue;
    for (let i = 0; i < pAttr.count; i++) {
      v.fromBufferAttribute(pAttr, i).applyMatrix4(m.matrixWorld);
      pos.push(v.x, v.y, v.z);
      uv.push(uAttr ? uAttr.getX(i) : fallbackUv, uAttr ? uAttr.getY(i) : fallbackUv);
    }
    if (iAttr) for (let i = 0; i < iAttr.count; i++) idx.push(cursor + iAttr.getX(i));
    else for (let i = 0; i < pAttr.count; i++) idx.push(cursor + i);
    cursor += pAttr.count;
    m.layers.set(2);
  }
  if (cursor === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

export function createModelSpecialsFxSubsystem(opts: {
  compiled: CompiledFloorPlan; roomMap: ReadonlyMap<string, RoomSpec>; heroMode: boolean; radialGlowTex: THREE.Texture | null;
}): ModelSpecialsFxSubsystem {
  const { compiled, roomMap, heroMode, radialGlowTex } = opts;
  const standards = compiled.standards;
  const trackedGeos: THREE.BufferGeometry[] = [], trackedMats: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => (trackedGeos.push(g), g);
  const trackMat = <T extends THREE.Material>(m: T): T => (trackedMats.push(m), m);
  const makeItemGroup = (prefix: string, item: ResolvedItem): THREE.Group => {
    const g = new THREE.Group();
    g.name = `${prefix}_${item.spec.id}`;
    g.position.set(mm(item.xMm), mm(item.elevationMm), mm(item.yMm));
    g.rotation.y = item.rotationRad;
    return g;
  };
  const fxBasicMat = (color: number, opacity: number, extra?: { map?: THREE.Texture; blending?: THREE.Blending; poly?: number }) =>
    trackMat(new THREE.MeshBasicMaterial({
      color, opacity, transparent: true, depthWrite: false, map: extra?.map ?? null,
      blending: extra?.blending ?? THREE.NormalBlending, polygonOffset: Boolean(extra?.poly),
      polygonOffsetFactor: extra?.poly ?? 0, polygonOffsetUnits: extra?.poly ?? 0,
    }));
  const fxMesh = (parent: THREE.Group, geo: THREE.BufferGeometry, mat: THREE.Material, order: number, at: [number, number, number], opts?: { rotX?: number; untrackGeo?: boolean }) => {
    const mesh = new THREE.Mesh(opts?.untrackGeo ? geo : trackGeo(geo), mat);
    mesh.position.set(...at); mesh.rotation.x = opts?.rotX ?? 0; mesh.renderOrder = order; mesh.raycast = NO_RAYCAST;
    parent.add(mesh);
    return mesh;
  };

  const tvGroup = new THREE.Group(); tvGroup.name = 'fx_tv_cinema';
  const deviceSpecialsGroup = new THREE.Group(); deviceSpecialsGroup.name = 'fx_device_specials';
  const updates: Array<ModelSpecialsFxSubsystem['update']> = [], disposers: Array<() => void> = [];
  const ceilingFxEntries: Array<{ group: THREE.Group; resolved: ResolvedItem }> = [];
  const lightsByRoom = new Map<string, SmartHomeState['lights'][number]>();
  const applianceByItemId = new Map<string, SmartHomeState['appliances'][number]>();
  const activeTvIds = new Set<string>(), apertureMatByRoom = new Map<string, THREE.MeshBasicMaterial>();
  const apertureHaloMatByRoom = new Map<string, THREE.MeshBasicMaterial>();
  let sharedRecessedApertureGeo: THREE.CircleGeometry | null = null;
  let sharedRecessedHaloGeo: THREE.PlaneGeometry | null = null;
  let firstPersonCeilingActive = false;
  const batchedSwitchEntries: Array<{ group: THREE.Group; slotIndices: number[]; matrices: THREE.Matrix4[]; lastOp: number }> = [];
  const switchZeroMat = new THREE.Matrix4().makeScale(0, 0, 0), switchKeyMatrices: THREE.Matrix4[] = [];
  const dusk = new THREE.Color(0xffb56b), sky = new THREE.Color(0x6fa7bd);

  for (const resolved of compiled.resolvedItems) {
    const assetId = resolved.asset.id, kind = MODEL_SPECIAL_GROUPS[assetId];
    if (!kind || (heroMode && kind !== 'tv')) continue;
    const itemId = resolved.spec.id, roomId = resolved.spec.roomId ?? '';
    const bounds = getLocalBoundsFromSpec(resolved.asset, resolved.size), g = makeItemGroup('fx_' + kind, resolved);
    if (isCeilingFlushItem(resolved)) ceilingFxEntries.push({ group: g, resolved });
    (kind === 'tv' ? tvGroup : deviceSpecialsGroup).add(g);

    if (kind === 'aperture') {
      const track = assetId === 'track_light_bar', panel = assetId === 'panel_light_fixture', { w, d, minY } = bounds;
      const isRecessedSpot = assetId === 'downlight_fixture' || assetId === 'spotlight_fixture';
      // 嵌入式防眩深杯筒/射灯：辉光核心内缩到防眩深杯内部 COB 处（+22mm，r=17mm），绝不在吊顶下方盖成惨白大圆饼遮挡深黑防眩内杯
      const apertureY = isRecessedSpot ? 0.022 : minY - 0.0002;
      let mat = apertureMatByRoom.get(roomId);
      const isRoomLead = !mat;
      if (!mat) { mat = fxBasicMat(0xffe8cb, 0, { blending: THREE.AdditiveBlending }); apertureMatByRoom.set(roomId, mat); }
      let haloMat = isRecessedSpot && radialGlowTex ? apertureHaloMatByRoom.get(roomId) : undefined;
      if (isRecessedSpot && radialGlowTex && !haloMat) {
        haloMat = fxBasicMat(0xffd699, 0, { map: radialGlowTex, blending: THREE.AdditiveBlending });
        apertureHaloMatByRoom.set(roomId, haloMat);
      }
      for (const x of track ? [-w * 0.26, w * 0.26] : [0]) {
        if (isRecessedSpot && !panel) {
          sharedRecessedApertureGeo ??= trackGeo(new THREE.CircleGeometry(0.017, 24));
          fxMesh(g, sharedRecessedApertureGeo, mat, 4, [x, apertureY, 0], { rotX: Math.PI / 2, untrackGeo: true });
        } else {
          const geo = panel
            ? new THREE.PlaneGeometry(w - 0.014, d - 0.014)
            : new THREE.CircleGeometry(Math.min(w, d) * (track ? 0.31 : 0.355), 24);
          fxMesh(g, geo, mat, 4, [x, apertureY, 0], { rotX: Math.PI / 2 });
        }
        if (haloMat) {
          // Issue #778: 防眩深杯筒射灯口极柔暖光晕（仅第一人称亮灯态显示，关灯严格 0 发光）
          sharedRecessedHaloGeo ??= trackGeo(new THREE.PlaneGeometry(0.15, 0.15));
          fxMesh(g, sharedRecessedHaloGeo, haloMat, 5, [x, -0.0025, 0], { rotX: Math.PI / 2, untrackGeo: true });
        }
      }
      const lifecycle = createPoweredFxLifecycleTracker(), sharedMat = mat, sharedHaloMat = haloMat;
      g.visible = false;
      updates.push((_s, dt, _e, theme, _c, _h, _f, _sm, first) => {
        const light = lightsByRoom.get(roomId);
        lifecycle.setActive(Boolean(light?.on), first);
        const { powerLevel } = lifecycle.step(dt);
        if (isRoomLead) {
          if (light && powerLevel > 0) {
            const hex = kelvinToHex(light.kelvin);
            const lvl = powerLevel * light.brightness / 100;
            sharedMat.color.setHex(hex);
            sharedMat.opacity = 0.58 * lvl;
            if (sharedHaloMat) {
              sharedHaloMat.color.setHex(hex);
              sharedHaloMat.opacity = (theme === 'night' ? 0.34 : theme === 'sunset' ? 0.22 : 0.08) * lvl;
            }
          } else {
            sharedMat.opacity = 0;
            if (sharedHaloMat) sharedHaloMat.opacity = 0;
          }
        }
        g.visible = powerLevel > 0 && (!isRecessedSpot || firstPersonCeilingActive);
      });
      continue;
    }

    if (assetId === 'fridge_double') {
      const { w: wM, h: hM, maxZ: frontZ } = bounds, seamMat = fxBasicMat(0xe2eef5, 0.22);
      const sGeo = new THREE.BoxGeometry(0.0045, hM * 0.76, 0.003).translate(0, hM * 0.5, frontZ + 0.003);
      const bGeo = new THREE.BoxGeometry(wM * 0.22, 0.0045, 0.003).translate(wM * 0.24, hM * 0.72, frontZ + 0.003);
      const sPos = sGeo.getAttribute('position').array as Float32Array, bPos = bGeo.getAttribute('position').array as Float32Array;
      const posArr = new Float32Array(sPos.length + bPos.length); posArr.set(sPos, 0); posArr.set(bPos, sPos.length);
      const vOff = sPos.length / 3, idxArr = [...sGeo.getIndex()!.array, ...[...bGeo.getIndex()!.array].map((i) => i + vOff)];
      sGeo.dispose(); bGeo.dispose();
      const mergedBars = new THREE.BufferGeometry();
      mergedBars.setAttribute('position', new THREE.BufferAttribute(posArr, 3)); mergedBars.setIndex(idxArr);
      fxMesh(g, mergedBars, seamMat, 4, [0, 0, 0]);
      const floorGlowMat = radialGlowTex ? fxBasicMat(0xb8d4e3, 0.045, { map: radialGlowTex, blending: THREE.AdditiveBlending, poly: -3 }) : null;
      if (floorGlowMat) fxMesh(g, new THREE.PlaneGeometry(wM * 1.18, 0.52), floorGlowMat, 3, [0, 0.012, frontZ + 0.16], { rotX: -Math.PI / 2 });
      const lifecycle = createPoweredFxLifecycleTracker();
      updates.push((_s, dt, elapsedSec, theme, _c, _h, _f, _sm, first) => {
        const app = applianceByItemId.get(itemId);
        lifecycle.setActive(Boolean(app?.on), first);
        const { powerLevel } = lifecycle.step(dt);
        g.visible = powerLevel > 0;
        if (powerLevel <= 0) return;
        const isNight = theme === 'night', isDark = isNight || theme === 'sunset', boost = app?.mode === 'boost';
        const breath = 0.5 + 0.5 * Math.sin(elapsedSec * (boost ? 1.95 : 1.45)), level = powerLevel * (boost ? 1.32 : 1);
        seamMat.opacity = level * ((isNight ? 0.22 : isDark ? 0.17 : 0.13) + 0.055 * breath);
        if (floorGlowMat) floorGlowMat.opacity = level * ((isNight ? 0.045 : isDark ? 0.032 : 0.02) + 0.015 * breath);
      });
      continue;
    }

    if (assetId === 'air_purifier') {
      const fx = buildPurifier(g, { trackGeo, trackMat }, bounds, itemId);
      g.getObjectByName('fx_purifier_status')?.layers.set(2);
      const step = climateController(g, fx);
      updates.push((_s, dt, elapsed, _t, _c, _h, _f, _sm, first) => {
        const app = applianceByItemId.get(itemId);
        step(Boolean(app?.on), app?.mode ?? 'auto', dt, elapsed, first, app?.pm25);
      });
      continue;
    }

    const hostWallId = resolved.spec.placement.mode === 'wall_attach' ? resolved.spec.placement.wallId : undefined;
    const bottomMm = resolved.elevationMm + bounds.minY * 1000;
    const receiverY = mm((roomMap.get(roomId)?.floorElevationMm ?? 0) - resolved.elevationMm + (kind === 'hood' ? standards.ergonomics.kitchenCounterHeight : 8));
    const effect = kind === 'screen' || kind === 'panel' || kind === 'switch'
      ? buildOpticalFx(assetId, g, bounds)
      : buildInteriorFx(assetId, g, bounds, { itemId, receiverY });
    disposers.push(effect.dispose);

    let cinema: THREE.PointLight | undefined, bounce: THREE.MeshBasicMaterial | undefined;
    if (kind === 'tv') {
      const lighting = makeItemGroup('fx_cinema_light', resolved);
      cinema = new THREE.PointLight(0xffb56b, 0, 5.6, 1.65);
      cinema.position.set(0, 0, bounds.maxZ + 0.52);
      lighting.add(cinema); tvGroup.add(lighting);
      if (radialGlowTex) {
        bounce = fxBasicMat(0x6cb8e6, 0, { map: radialGlowTex, blending: THREE.AdditiveBlending, poly: -2 });
        fxMesh(g, new THREE.PlaneGeometry(2.5, 2.2), bounce, 3, [0, receiverY + 0.014, bounds.maxZ + 1.15], { rotX: -Math.PI / 2 });
      }
    }

    let switchEntry: (typeof batchedSwitchEntries)[number] | undefined;
    if (kind === 'switch') {
      g.updateMatrixWorld(true);
      const slotIndices: number[] = [], matrices: THREE.Matrix4[] = [], tmpSz = new THREE.Vector3();
      for (const ch of g.children) {
        if (!(ch instanceof THREE.Mesh)) continue;
        ch.layers.set(2); ch.geometry.computeBoundingBox(); ch.geometry.boundingBox!.getSize(tmpSz);
        const wm = ch.matrixWorld.clone().multiply(new THREE.Matrix4().makeScale(tmpSz.x || 0.02, tmpSz.y || 0.06, 1));
        slotIndices.push(switchKeyMatrices.length); switchKeyMatrices.push(wm); matrices.push(wm);
      }
      switchEntry = { group: g, slotIndices, matrices, lastOp: -1 };
      batchedSwitchEntries.push(switchEntry);
    }

    let statusDotMat: THREE.MeshBasicMaterial | undefined;
    if (kind === 'screen') {
      statusDotMat = fxBasicMat(0xebd9b5, 0);
      const sensor = fxMesh(g, new THREE.CircleGeometry(0.0007, 12), statusDotMat, 21, [bounds.w * 0.34, bounds.h * 0.455, bounds.maxZ + 0.001]);
      sensor.name = 'fx_panel_status_window';
    }

    const lifecycle = createPoweredFxLifecycleTracker();
    g.visible = false;
    updates.push((state, dt, elapsed, theme, cut, cutHeight, _f, _sm, first) => {
      const hidden = isWallCutHidden(hostWallId, bottomMm, cut, cutHeight), app = applianceByItemId.get(itemId);
      const on = kind === 'tv' ? activeTvIds.has(itemId) : kind === 'switch' ? Boolean(lightsByRoom.get(roomId)?.on)
        : kind === 'panel' ? true : kind === 'screen' ? state.activeScene !== 'away' : Boolean(app?.on);
      lifecycle.setActive(on && !hidden, first || hidden);
      const { powerLevel } = lifecycle.step(kind === 'tv' && on ? dt * 2.2 : dt);
      if (powerLevel === 0 && !g.visible) return;
      g.visible = powerLevel > 0;
      if (switchEntry) switchEntry.lastOp = powerLevel; else effect.update(elapsed, powerLevel, app?.mode);
      if (statusDotMat) statusDotMat.opacity = 0.65 * powerLevel;
      if (cinema) {
        const night = theme === 'night', sunset = theme === 'sunset', movie = state.activeScene === 'cinema';
        const light = powerLevel * (0.94 + 0.035 * Math.sin(elapsed * 2.1) + 0.025 * Math.sin(elapsed * 4.1));
        cinema.color.copy(dusk).lerp(sky, 0.5 + 0.5 * Math.sin(elapsed * 0.9));
        cinema.intensity = light * (night ? (movie ? 5.3 : 4.4) : sunset ? 2.6 : 1.35);
        if (bounce) { bounce.color.copy(cinema.color); bounce.opacity = light * (night ? (movie ? 0.31 : 0.24) : sunset ? 0.18 : 0.09); }
      }
    });
  }

  let switchKeysInstanced: THREE.InstancedMesh | null = null, switchKeysMat: THREE.ShaderMaterial | null = null, switchOpacityAttr: THREE.InstancedBufferAttribute | null = null;
  const makeInstanced = (geo: THREE.BufferGeometry, mat: THREE.Material, count: number, name: string, ro: number) => {
    const inst = new THREE.InstancedMesh(geo, mat, count);
    inst.name = name; inst.renderOrder = ro; inst.frustumCulled = false; inst.raycast = NO_RAYCAST;
    for (let i = 0; i < count; i++) inst.setMatrixAt(i, switchZeroMat);
    inst.instanceMatrix.needsUpdate = true;
    deviceSpecialsGroup.add(inst);
    return inst;
  };
  if (switchKeyMatrices.length > 0) {
    const unitKeyGeo = trackGeo(new THREE.PlaneGeometry(1, 1));
    switchOpacityAttr = new THREE.InstancedBufferAttribute(new Float32Array(switchKeyMatrices.length), 1);
    unitKeyGeo.setAttribute('aInstOpacity', switchOpacityAttr);
    switchKeysMat = trackMat(new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, forceSinglePass: true,
      uniforms: { uTime: { value: 0 } }, vertexShader: SWITCH_BATCH_VERT, fragmentShader: SWITCH_BATCH_FRAG,
    }));
    switchKeysInstanced = makeInstanced(unitKeyGeo, switchKeysMat, switchKeyMatrices.length, 'fx_switch_keys_batch', 20);
  }

  const mergedShaderGroups: Array<{ mesh: THREE.Mesh; sources: THREE.Mesh[] }> = [];
  const mergeNamedShaderMeshes = (targetName: string, mergedName: string) => {
    const found: THREE.Mesh[] = [];
    deviceSpecialsGroup.updateMatrixWorld(true);
    deviceSpecialsGroup.traverse((o) => { if (o instanceof THREE.Mesh && o.name === targetName && o.material instanceof THREE.ShaderMaterial) found.push(o); });
    if (found.length === 1 && targetName === 'fx_panel_luminous_screen') { (found[0].material as THREE.ShaderMaterial).side = THREE.DoubleSide; return; }
    if (found.length < 2) return;
    const mergedGeo = mergeWorldMeshes(found, 0);
    if (!mergedGeo) return;
    trackGeo(mergedGeo);
    const mergedMat = found[0].material as THREE.ShaderMaterial;
    if (targetName === 'fx_panel_luminous_screen') mergedMat.side = THREE.DoubleSide;
    const mergedMesh = new THREE.Mesh(mergedGeo, mergedMat);
    mergedMesh.name = mergedName; mergedMesh.renderOrder = found[0].renderOrder; mergedMesh.frustumCulled = false; mergedMesh.raycast = NO_RAYCAST;
    deviceSpecialsGroup.add(mergedMesh);
    mergedShaderGroups.push({ mesh: mergedMesh, sources: found });
  };
  mergeNamedShaderMeshes('fx_panel_luminous_screen', 'fx_panel_luminous_screens_batch');

  let sensorGlowMat: THREE.MeshBasicMaterial | null = null, sensorGlowMesh: THREE.Mesh | null = null;
  const sensorSources: THREE.Mesh[] = [];
  if (radialGlowTex) {
    deviceSpecialsGroup.updateMatrixWorld(true);
    deviceSpecialsGroup.traverse((o) => { if (o instanceof THREE.Mesh && o.name === 'fx_sensor_halo') sensorSources.push(o); });
    const sGeo = sensorSources.length > 0 ? mergeWorldMeshes(sensorSources, 0.5) : null;
    if (sGeo) {
      trackGeo(sGeo);
      sensorGlowMat = fxBasicMat(0x52e5c4, 0.32, { map: radialGlowTex, blending: THREE.AdditiveBlending });
      sensorGlowMat.side = THREE.DoubleSide;
      sensorGlowMesh = new THREE.Mesh(sGeo, sensorGlowMat);
      sensorGlowMesh.name = 'fx_sensor_halos_batch'; sensorGlowMesh.renderOrder = 20; sensorGlowMesh.frustumCulled = false; sensorGlowMesh.raycast = NO_RAYCAST;
      deviceSpecialsGroup.add(sensorGlowMesh);
    }
  } else mergeNamedShaderMeshes('fx_sensor_halo', 'fx_sensor_halos_batch');

  let lastSwitchVisMask = '';
  freezeStaticSubtree(tvGroup);
  freezeStaticSubtree(deviceSpecialsGroup);
  const hasVisibleSource = (srcs: THREE.Mesh[]) => srcs.some((s) => s.visible && (!s.parent || s.parent.visible));

  const update: ModelSpecialsFxSubsystem['update'] = (state, dt, elapsed, theme, cut, height, fast, smooth, first) => {
    activeTvIds.clear(); for (const tv of state.tvs) if (tv.on) activeTvIds.add(tv.itemId);
    lightsByRoom.clear(); for (const light of state.lights) lightsByRoom.set(light.roomId, light);
    applianceByItemId.clear(); if (state.appliances) for (const app of state.appliances) if (app.itemId) applianceByItemId.set(app.itemId, app);
    for (const step of updates) step(state, dt, elapsed, theme, cut, height, fast, smooth, first);
    for (const mg of mergedShaderGroups) mg.mesh.visible = hasVisibleSource(mg.sources);
    if (sensorGlowMesh && sensorGlowMat) {
      const anyVis = hasVisibleSource(sensorSources);
      sensorGlowMesh.visible = anyVis;
      if (anyVis) sensorGlowMat.opacity = 0.24 + 0.14 * (0.5 + 0.5 * Math.sin(elapsed * 2.1));
    }
    if (switchKeysInstanced && switchKeysMat && switchOpacityAttr) {
      switchKeysMat.uniforms.uTime.value = elapsed;
      let anySw = false, swMask = '', opDirty = false;
      const opArr = switchOpacityAttr.array as Float32Array;
      for (const e of batchedSwitchEntries) {
        const active = e.group.visible && e.lastOp > 0.002, targetOp = active ? e.lastOp : 0;
        swMask += active ? '1' : '0'; if (active) anySw = true;
        for (const idx of e.slotIndices) if (Math.abs(opArr[idx] - targetOp) > 1e-4) { opArr[idx] = targetOp; opDirty = true; }
      }
      if (swMask !== lastSwitchVisMask) {
        lastSwitchVisMask = swMask;
        for (const e of batchedSwitchEntries) {
          const active = e.group.visible && e.lastOp > 0.002;
          for (let k = 0; k < e.slotIndices.length; k++) switchKeysInstanced.setMatrixAt(e.slotIndices[k], active ? e.matrices[k] : switchZeroMat);
        }
        switchKeysInstanced.instanceMatrix.needsUpdate = true;
      }
      switchKeysInstanced.visible = anySw;
      if (anySw && opDirty) switchOpacityAttr.needsUpdate = true;
    }
  };

  const setFirstPersonCeilingMode = (active: boolean): void => {
    firstPersonCeilingActive = active;
    for (const entry of ceilingFxEntries) {
      const nextYM = mm(resolveCeilingMountElevationMm(compiled, entry.resolved, active));
      if (Math.abs(entry.group.position.y - nextYM) <= 1e-4) continue;
      entry.group.position.y = nextYM;
      entry.group.updateMatrix();
      entry.group.updateMatrixWorld(true);
    }
  };

  return {
    tvGroup, deviceSpecialsGroup, update, setFirstPersonCeilingMode,
    dispose() {
      if (switchKeysInstanced) {
        switchKeysInstanced.dispose();
        switchKeysInstanced = null;
      }
      switchKeysMat = null;
      switchOpacityAttr = null;
      for (const release of disposers) release();
      for (const g of trackedGeos) g.dispose();
      for (const m of trackedMats) m.dispose();
      updates.length = disposers.length = trackedGeos.length = trackedMats.length = 0;
      batchedSwitchEntries.length = switchKeyMatrices.length = mergedShaderGroups.length = sensorSources.length = ceilingFxEntries.length = 0;
      apertureMatByRoom.clear(); apertureHaloMatByRoom.clear();
      activeTvIds.clear(); lightsByRoom.clear(); applianceByItemId.clear(); tvGroup.clear(); deviceSpecialsGroup.clear();
    },
  };
}
