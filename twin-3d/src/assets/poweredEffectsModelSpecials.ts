import * as THREE from 'three';
import { clamp, mm } from '../core/geometryUtils';
import type { CompiledFloorPlan, ResolvedItem, RoomSpec, StudioTheme } from '../core/types';
import { createShowerMistTexture, createTvCinemaTexture } from '../smart/fxTextures';
import type { SmartHomeState } from '../smart/smartHomeTypes';
import tvBlockbusterWallpaperUrl from './tv-blockbuster.jpg';

const NO_RAYCAST = () => {};

const isWallCutHidden = (
  hostWallId: string | undefined,
  bottomMm: number,
  cutWallIds: Set<string>,
  cutHeightMm: number
): boolean => Boolean(hostWallId && cutWallIds.has(hostWallId)) && bottomMm >= cutHeightMm - 40;

type PhasedSlot = { mesh: THREE.Mesh; material: THREE.MeshBasicMaterial; phaseOffset: number };
type RangeHoodWispSlot = PhasedSlot & { baseX: number };
type AirPurifierStreamSlot = PhasedSlot & { angleOffset: number };

interface TvRig {
  itemId: string;
  hostWallId?: string;
  bottomMm: number;
  group: THREE.Group;
  screenMesh: THREE.Mesh;
  screenMat: THREE.MeshBasicMaterial;
  cinemaLight: THREE.PointLight;
  floorBounceMesh: THREE.Mesh | null;
  floorBounceMat: THREE.MeshBasicMaterial | null;
  currentPower: number;
}

type DeviceSpecialRig =
  | {
      kind: 'fridge_double';
      group: THREE.Group;
      seamMat: THREE.MeshBasicMaterial;
      freshBarMat: THREE.MeshBasicMaterial;
      floorGlowMesh: THREE.Mesh | null;
      floorGlowMat: THREE.MeshBasicMaterial | null;
    }
  | {
      kind: 'washer_dryer';
      itemId: string;
      group: THREE.Group;
      haloMat: THREE.MeshBasicMaterial;
      arcMesh: THREE.Mesh;
      arcMat: THREE.MeshBasicMaterial;
      phaseOffset: number;
      powerLevel: number;
    }
  | {
      kind: 'range_hood';
      itemId: string;
      group: THREE.Group;
      hostWallId?: string;
      bottomMm: number;
      ledMat: THREE.MeshBasicMaterial;
      frontLipMat: THREE.MeshBasicMaterial;
      cooktopGlowMesh: THREE.Mesh | null;
      cooktopGlowMat: THREE.MeshBasicMaterial | null;
      wisps: RangeHoodWispSlot[];
      travelH: number;
      powerLevel: number;
    }
  | {
      kind: 'air_purifier';
      itemId: string;
      group: THREE.Group;
      aqiRingMat: THREE.MeshBasicMaterial;
      oledDotMat: THREE.MeshBasicMaterial;
      topGlowMat: THREE.MeshBasicMaterial | null;
      streams: AirPurifierStreamSlot[];
      topY: number;
      radiusM: number;
      phaseOffset: number;
      powerLevel: number;
    }
  | {
      kind: 'toilet_standard';
      group: THREE.Group;
      roomId: string;
      floorHaloMesh: THREE.Mesh | null;
      floorHaloMat: THREE.MeshBasicMaterial | null;
      seatDotMat: THREE.MeshBasicMaterial;
      phaseOffset: number;
    }
  | {
      kind: 'shower_set';
      group: THREE.Group;
      hostWallId?: string;
      bottomMm: number;
      mistConeMat: THREE.MeshBasicMaterial;
      shimmerRings: PhasedSlot[];
      discBottomY: number;
      fallHeight: number;
      valveRingMat: THREE.MeshBasicMaterial;
      phaseOffset: number;
    }
  | {
      kind: 'panel_box';
      group: THREE.Group;
      hostWallId?: string;
      bottomMm: number;
      ledMats: THREE.MeshBasicMaterial[];
      rippleMesh: THREE.Mesh;
      rippleMat: THREE.MeshBasicMaterial;
      phaseOffset: number;
    }
  | {
      kind: 'switch';
      group: THREE.Group;
      roomId: string;
      hostWallId?: string;
      bottomMm: number;
      ledMat: THREE.MeshBasicMaterial;
      currentOnLevel: number;
      currentColor: THREE.Color;
    }
  | {
      kind: 'smart_screen';
      group: THREE.Group;
      roomId: string;
      hostWallId?: string;
      bottomMm: number;
      screenMat: THREE.MeshBasicMaterial;
      accentMat: THREE.MeshBasicMaterial;
      phaseOffset: number;
    };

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

const SWITCH_LAYOUTS: Record<string, { barWidthRatio: number; points: Array<[number, number]> }> = {
  switch_single: { barWidthRatio: 0.42, points: [[0, -0.24]] },
  switch_double: { barWidthRatio: 0.24, points: [[-0.195, -0.24], [0.195, -0.24]] },
  switch_triple: { barWidthRatio: 0.16, points: [[-0.27, -0.24], [0, -0.24], [0.27, -0.24]] },
  switch_quad: {
    barWidthRatio: 0.18,
    points: [[-0.2, 0.105], [0.2, 0.105], [-0.2, -0.295], [0.2, -0.295]],
  },
};

/**
 * 住宅模型级家电与影音特效子系统（原 smartEffects3D.ts 第 8 / 10 节统一收敛至此）：
 * - 电视智慧屏环境影院光晕（含高清壁纸热载、客厅地毯反光与零重编译常驻点光源）
 * - 12 大类住宅微硬件运行指示（冰箱 / 洗烘 / 净化器 / 油烟机 / 马桶 / 花洒 / 强弱电箱 / 中控屏 / 智能开关）
 * - 接入 ~0.40s 平滑渐进启停包络，告别家电切换瞬闪
 */
export function createModelSpecialsFxSubsystem(opts: {
  compiled: CompiledFloorPlan;
  roomMap: ReadonlyMap<string, RoomSpec>;
  heroMode: boolean;
  radialGlowTex: THREE.Texture | null;
  verticalWispTex: THREE.Texture | null;
}): ModelSpecialsFxSubsystem {
  const { compiled, roomMap, heroMode, radialGlowTex, verticalWispTex } = opts;
  const standards = compiled.standards;

  const trackedGeos: THREE.BufferGeometry[] = [];
  const trackedMats: THREE.Material[] = [];
  const trackedTexs: THREE.Texture[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => (trackedGeos.push(g), g);
  const trackMat = <T extends THREE.Material>(m: T): T => (trackedMats.push(m), m);
  const trackTex = <T extends THREE.Texture | null>(t: T): T => {
    if (t) trackedTexs.push(t);
    return t;
  };

  const fxBasicMat = (
    color: number,
    opacity: number,
    cfg?: {
      map?: THREE.Texture | null;
      blending?: THREE.Blending;
      side?: THREE.Side;
      poly?: number;
      toneMapped?: boolean;
    }
  ): THREE.MeshBasicMaterial =>
    trackMat(
      new THREE.MeshBasicMaterial({
        ...(cfg?.map ? { map: cfg.map } : {}),
        color,
        transparent: true,
        opacity,
        depthWrite: false,
        ...(cfg?.blending !== undefined ? { blending: cfg.blending } : {}),
        ...(cfg?.side !== undefined ? { side: cfg.side } : {}),
        ...(cfg?.toneMapped !== undefined ? { toneMapped: cfg.toneMapped } : {}),
        ...(cfg?.poly !== undefined
          ? { polygonOffset: true, polygonOffsetFactor: cfg.poly, polygonOffsetUnits: cfg.poly }
          : {}),
      })
    );

  const makeItemGroup = (prefix: string, item: ResolvedItem): THREE.Group => {
    const g = new THREE.Group();
    g.name = `${prefix}_${item.spec.id}`;
    g.position.set(mm(item.xMm), mm(item.elevationMm), mm(item.yMm));
    g.rotation.y = item.rotationRad;
    return g;
  };

  const fxMesh = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    renderOrder: number,
    pos?: [number, number, number],
    cfg?: { rotX?: number; rotY?: number; name?: string; untrackGeo?: boolean }
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(cfg?.untrackGeo ? geo : trackGeo(geo), mat);
    if (pos) mesh.position.set(pos[0], pos[1], pos[2]);
    if (cfg?.rotX) mesh.rotation.x = cfg.rotX;
    if (cfg?.rotY) mesh.rotation.y = cfg.rotY;
    if (cfg?.name) mesh.name = cfg.name;
    mesh.renderOrder = renderOrder;
    parent.add(mesh);
    return mesh;
  };

  let isDisposed = false;
  const tvCinemaTex = trackTex(createTvCinemaTexture());
  const showerMistTex = trackTex(createShowerMistTexture());
  let tvBlockbusterImg: HTMLImageElement | null = null;

  // ---- A. 电视智慧屏环境影院光晕 (fx_tv_cinema) ----
  const tvGroup = new THREE.Group();
  tvGroup.name = 'fx_tv_cinema';
  const tvRigsByItemId = new Map<string, TvRig>();

  for (const resolved of compiled.resolvedItems) {
    if (resolved.asset.id !== 'tv_wall') continue;
    const g = new THREE.Group();
    g.position.set(mm(resolved.xMm), mm(resolved.elevationMm), mm(resolved.yMm));
    g.rotation.y = resolved.rotationRad;

    const bezel = clamp(Math.min(resolved.size.width, resolved.size.height) * 0.015, 8, 16);
    const innerW = Math.max(40, resolved.size.width - 2 * bezel);
    const innerH = Math.max(40, resolved.size.height - 2 * bezel);

    const screenMat = fxBasicMat(0xffffff, 0, { map: tvCinemaTex, toneMapped: false });
    const screenMesh = fxMesh(g, new THREE.PlaneGeometry(mm(innerW), mm(innerH)), screenMat, 3, [0, 0, mm(resolved.size.depth) + 0.003]);

    const cinemaLight = new THREE.PointLight(0xffb56b, 0, 5.6, 1.65);
    cinemaLight.castShadow = false;
    cinemaLight.position.set(0, 0, mm(resolved.size.depth) + 0.52);
    g.add(cinemaLight);

    let floorBounceMesh: THREE.Mesh | null = null;
    let floorBounceMat: THREE.MeshBasicMaterial | null = null;
    if (radialGlowTex) {
      const bounceGeo = new THREE.PlaneGeometry(2.5, 2.2);
      bounceGeo.rotateX(-Math.PI / 2);
      floorBounceMat = fxBasicMat(0x6cb8e6, 0, { map: radialGlowTex, side: THREE.DoubleSide, poly: -2 });
      floorBounceMesh = fxMesh(g, bounceGeo, floorBounceMat, 3, [0, -mm(resolved.elevationMm) + 0.022, mm(resolved.size.depth) + 1.15]);
      floorBounceMesh.raycast = NO_RAYCAST;
    }

    screenMesh.visible = false;
    if (floorBounceMesh) floorBounceMesh.visible = false;
    g.visible = true;
    tvGroup.add(g);

    tvRigsByItemId.set(resolved.spec.id, {
      itemId: resolved.spec.id,
      hostWallId: resolved.spec.placement.mode === 'wall_attach' ? resolved.spec.placement.wallId : undefined,
      bottomMm: resolved.elevationMm - resolved.size.height / 2,
      group: g,
      screenMesh,
      screenMat,
      cinemaLight,
      floorBounceMesh,
      floorBounceMat,
      currentPower: 0,
    });
  }

  if (tvRigsByItemId.size > 0 && typeof window !== 'undefined' && typeof Image !== 'undefined' && tvBlockbusterWallpaperUrl) {
    tvBlockbusterImg = new Image();
    tvBlockbusterImg.crossOrigin = 'anonymous';
    tvBlockbusterImg.onload = () => {
      if (isDisposed || !tvBlockbusterImg) return;
      const hiResTex = trackTex(new THREE.Texture(tvBlockbusterImg));
      if (!hiResTex) return;
      hiResTex.colorSpace = THREE.SRGBColorSpace;
      hiResTex.minFilter = THREE.LinearMipmapLinearFilter;
      hiResTex.magFilter = THREE.LinearFilter;
      hiResTex.anisotropy = 4;
      hiResTex.needsUpdate = true;
      for (const rig of tvRigsByItemId.values()) {
        rig.screenMat.map = hiResTex;
        rig.screenMat.needsUpdate = true;
      }
    };
    tvBlockbusterImg.src = tvBlockbusterWallpaperUrl;
  }

  // ---- B. 智能家电与机电设备 3D 特效层 (fx_device_specials) ----
  const deviceSpecialsGroup = new THREE.Group();
  deviceSpecialsGroup.name = 'fx_device_specials';
  const deviceSpecialRigs: DeviceSpecialRig[] = [];

  const sharedPanelLedGeo = trackGeo(new THREE.BoxGeometry(0.022, 0.007, 0.004));
  const sharedPanelRippleGeo = trackGeo(new THREE.RingGeometry(0.018, 0.026, 16));
  const sharedToiletDotGeo = trackGeo(new THREE.SphereGeometry(0.011, 6, 5));
  const sharedShowerValveRingGeo = trackGeo(new THREE.RingGeometry(0.014, 0.022, 14));
  const sharedWispGeo = trackGeo(new THREE.PlaneGeometry(0.085, 0.28));

  for (let idx = 0; !heroMode && idx < compiled.resolvedItems.length; idx++) {
    const resolved = compiled.resolvedItems[idx];
    const assetId = resolved.asset.id;
    const wM = mm(resolved.size.width);
    const dM = mm(resolved.size.depth);
    const hM = mm(resolved.size.height);
    const frontZ = resolved.asset.pivotZ === 'back' ? dM : dM * 0.5;
    const hostWallId = resolved.spec.placement.mode === 'wall_attach' ? resolved.spec.placement.wallId : undefined;
    const roomFloorElevMm = (resolved.spec.roomId ? roomMap.get(resolved.spec.roomId)?.floorElevationMm : undefined) ?? 0;
    const bottomMm =
      resolved.asset.pivotY === 'center'
        ? resolved.elevationMm - resolved.size.height * 0.5
        : resolved.asset.pivotY === 'top'
          ? resolved.elevationMm - resolved.size.height
          : resolved.elevationMm;

    if (assetId === 'fridge_double') {
      // Issue #501: 卡萨帝/博世顶奢极简克制冷感（发丝中缝微光 + 极简温控细条 + 贴地极淡无颗粒冰雾）
      const g = makeItemGroup('fx_fridge', resolved);
      const seamMat = fxBasicMat(0xdce8f0, 0.22);
      fxMesh(g, new THREE.BoxGeometry(0.0045, hM * 0.76, 0.003), seamMat, 4, [0, hM * 0.5, frontZ + 0.003]);
      const freshBarMat = fxBasicMat(0xe8f2f8, 0.24);
      fxMesh(g, new THREE.BoxGeometry(wM * 0.22, 0.0045, 0.003), freshBarMat, 4, [wM * 0.24, hM * 0.72, frontZ + 0.003]);
      const floorGlowMat = radialGlowTex ? fxBasicMat(0xb8d4e3, 0.045, { map: radialGlowTex, blending: THREE.AdditiveBlending, poly: -3 }) : null;
      const floorGlowMesh = floorGlowMat ? fxMesh(g, new THREE.PlaneGeometry(wM * 1.18, 0.52), floorGlowMat, 3, [0, 0.012, frontZ + 0.16], { rotX: -Math.PI / 2 }) : null;
      deviceSpecialsGroup.add(g);
      deviceSpecialRigs.push({ kind: 'fridge_double', group: g, seamMat, freshBarMat, floorGlowMesh, floorGlowMat });
      continue;
    }

    if (assetId === 'washer_dryer') {
      const g = makeItemGroup('fx_washer', resolved);
      const drumY = hM * 0.5438;
      const drumR = Math.min(wM, hM) * 0.285;
      const haloMat = fxBasicMat(0xe8dfd0, 0.3, { blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      fxMesh(g, new THREE.RingGeometry(drumR * 0.89, drumR * 0.93, 48), haloMat, 4, [0, drumY, frontZ + 0.004], { name: `fx_washer_halo_${resolved.spec.id}` });
      const arcMat = fxBasicMat(0xe2e6ec, 0.52, { blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      const arcMesh = fxMesh(g, new THREE.RingGeometry(drumR * 0.88, drumR * 0.94, 32, 1, 0, Math.PI * 0.58), arcMat, 5, [0, drumY, frontZ + 0.006], { name: `fx_washer_arc_${resolved.spec.id}` });
      deviceSpecialsGroup.add(g);
      deviceSpecialRigs.push({ kind: 'washer_dryer', itemId: resolved.spec.id, group: g, haloMat, arcMesh, arcMat, phaseOffset: idx * 0.41, powerLevel: 0 });
      continue;
    }

    if (assetId === 'air_purifier') {
      const g = makeItemGroup('fx_purifier', resolved);
      const bodyHalfM = Math.min(wM * 0.5, dM * 0.5, hM * 0.1845);
      const grilleR = Math.min(bodyHalfM * 0.86, hM * 0.159);
      const topY = hM - 0.0003;
      const aqiRingGeo = new THREE.RingGeometry(grilleR * 0.93, grilleR * 1.02, 32);
      aqiRingGeo.rotateX(-Math.PI / 2);
      const aqiRingMat = fxBasicMat(0x10b981, 0.9, { side: THREE.DoubleSide });
      fxMesh(g, aqiRingGeo, aqiRingMat, 6, [0, topY, 0], { name: `fx_purifier_aqi_ring_${resolved.spec.id}` });
      const oledDotMat = fxBasicMat(0x38bdf8, 0.85);
      fxMesh(g, new THREE.CircleGeometry(bodyHalfM * 0.14, 12), oledDotMat, 6, [0, hM * 0.78, bodyHalfM + 0.002]);
      let topGlowMat: THREE.MeshBasicMaterial | null = null;
      if (radialGlowTex) {
        topGlowMat = fxBasicMat(0x34d399, 0.22, { map: radialGlowTex, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
        const topGlowGeo = new THREE.PlaneGeometry(bodyHalfM * 1.92, bodyHalfM * 1.92);
        topGlowGeo.rotateX(-Math.PI / 2);
        fxMesh(g, topGlowGeo, topGlowMat, 5, [0, topY + 0.001, 0]);
      }
      const streams: AirPurifierStreamSlot[] = Array.from({ length: 4 }, (_, sIdx) => {
        const material = fxBasicMat(0x67e8f9, 0, { map: verticalWispTex, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
        const mesh = fxMesh(g, sharedWispGeo, material, 6, [0, topY + 0.08, 0], { untrackGeo: true });
        return { mesh, material, angleOffset: (sIdx * Math.PI) / 2, phaseOffset: sIdx * 0.25 };
      });
      deviceSpecialsGroup.add(g);
      deviceSpecialRigs.push({ kind: 'air_purifier', itemId: resolved.spec.id, group: g, aqiRingMat, oledDotMat, topGlowMat, streams, topY, radiusM: grilleR, phaseOffset: idx * 0.37, powerLevel: 1 });
      continue;
    }

    if (assetId === 'range_hood') {
      const g = makeItemGroup('fx_hood', resolved);
      const ledMat = fxBasicMat(0xfef3c7, 0.8);
      fxMesh(g, new THREE.BoxGeometry(wM * 0.72, 0.006, 0.028), ledMat, 4, [0, -0.003, dM * 0.24]);
      const frontLipMat = fxBasicMat(0xfde68a, 0.65);
      fxMesh(g, new THREE.BoxGeometry(wM * 0.44, 0.006, 0.004), frontLipMat, 4, [0, 0.01, frontZ + 0.003]);
      const travelH = clamp(-mm(roomFloorElevMm + standards.ergonomics.kitchenCounterHeight - resolved.elevationMm), 0.28, 0.92);
      const cooktopGlowMat = radialGlowTex ? fxBasicMat(0xfde68a, 0.16, { map: radialGlowTex, blending: THREE.AdditiveBlending, poly: -3 }) : null;
      const cooktopGlowMesh = cooktopGlowMat ? fxMesh(g, new THREE.PlaneGeometry(wM * 0.85, dM * 0.9), cooktopGlowMat, 4, [0, -travelH + 0.016, dM * 0.54], { rotX: -Math.PI / 2 }) : null;
      const wisps: RangeHoodWispSlot[] = [-0.21, -0.07, 0.07, 0.21].map((xf, wIdx) => {
        const material = fxBasicMat(0xe2e8f0, 0, { map: verticalWispTex, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
        const baseX = wM * xf;
        const mesh = fxMesh(g, sharedWispGeo, material, 5, [baseX, -travelH * 0.5, dM * 0.52], { rotY: [-0.46, -0.15, 0.15, 0.46][wIdx], untrackGeo: true });
        return { mesh, material, baseX, phaseOffset: wIdx * 0.25 };
      });
      deviceSpecialsGroup.add(g);
      deviceSpecialRigs.push({ kind: 'range_hood', itemId: resolved.spec.id, group: g, hostWallId, bottomMm, ledMat, frontLipMat, cooktopGlowMesh, cooktopGlowMat, wisps, travelH, powerLevel: 0 });
      continue;
    }

    if (assetId === 'toilet_standard') {
      const g = makeItemGroup('fx_toilet', resolved);
      const tankD = Math.min(180, resolved.size.depth * 0.27);
      const seatH = Math.min(410, resolved.size.height * 0.56);
      const floorHaloMat = radialGlowTex ? fxBasicMat(0xfde68a, 0.2, { map: radialGlowTex, blending: THREE.AdditiveBlending, poly: -3 }) : null;
      const floorHaloMesh = floorHaloMat ? fxMesh(g, new THREE.PlaneGeometry(wM * 1.65, dM * 1.15), floorHaloMat, 3, [0, 0.015, dM * 0.56], { rotX: -Math.PI / 2 }) : null;
      const seatDotMat = fxBasicMat(0xe8eae6, 0.68);
      fxMesh(g, sharedToiletDotGeo, seatDotMat, 4, [mm(resolved.size.width * 0.44) + 0.006, mm(seatH - 12), mm(tankD + 55)], { untrackGeo: true });
      deviceSpecialsGroup.add(g);
      deviceSpecialRigs.push({ kind: 'toilet_standard', group: g, roomId: resolved.spec.roomId ?? '', floorHaloMesh, floorHaloMat, seatDotMat, phaseOffset: idx * 0.53 });
      continue;
    }

    if (assetId === 'shower_set') {
      const g = makeItemGroup('fx_shower', resolved);
      const escX = Math.min(75, Math.min(resolved.size.width, 250) * 0.34);
      const showerR = Math.min(resolved.size.width * 0.4, resolved.size.depth * 0.31, 108);
      const showerZ = Math.min(resolved.size.depth - showerR, Math.max(54 + showerR + 30, 240));
      const discBottomY = mm(resolved.size.height - 74);
      const fallHeight = Math.max(0.65, discBottomY - (mm(roomFloorElevMm - resolved.elevationMm) + 0.08));
      const mistConeMat = fxBasicMat(0xf3efe8, 0.11, { map: showerMistTex, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      fxMesh(g, new THREE.CylinderGeometry(mm(showerR * 0.84), mm(showerR * 1.56), fallHeight, 24, 1, true), mistConeMat, 5, [0, discBottomY - fallHeight * 0.5, mm(showerZ)]);
      const shimmerRingGeo = trackGeo(new THREE.RingGeometry(mm(showerR * 0.58), mm(showerR * 1.05), 24));
      shimmerRingGeo.rotateX(-Math.PI / 2);
      const shimmerRings: PhasedSlot[] = [0, 0.5].map((phaseOffset) => {
        const material = fxBasicMat(0xf3efe8, 0.1, { blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
        const mesh = fxMesh(g, shimmerRingGeo, material, 5, [0, discBottomY - fallHeight * 0.4, mm(showerZ)], { untrackGeo: true });
        return { mesh, material, phaseOffset };
      });
      const valveRingMat = fxBasicMat(0xe4e8ec, 0.58, { side: THREE.DoubleSide });
      fxMesh(g, sharedShowerValveRingGeo, valveRingMat, 4, [mm(escX), 0.025, 0.073], { untrackGeo: true });
      deviceSpecialsGroup.add(g);
      deviceSpecialRigs.push({ kind: 'shower_set', group: g, hostWallId, bottomMm, mistConeMat, shimmerRings, discBottomY, fallHeight, valveRingMat, phaseOffset: idx * 0.37 });
      continue;
    }

    if (assetId === 'distribution_box' || assetId === 'weak_current_box') {
      const isWeak = assetId === 'weak_current_box';
      const g = makeItemGroup('fx_panel', resolved);
      const ledY = isWeak ? hM * 0.8 : hM * 0.56;
      const ledMats = [0xdde0e5, 0xeae8e2, 0xdde0e5].map((hex, b) => {
        const m = fxBasicMat(hex, 0.45);
        fxMesh(g, sharedPanelLedGeo, m, 4, [[-0.036, 0, 0.036][b], ledY, frontZ + 0.004], { untrackGeo: true });
        return m;
      });
      const rippleMat = fxBasicMat(0xe2e5ea, 0.14, { blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      const rippleMesh = fxMesh(g, sharedPanelRippleGeo, rippleMat, 5, [0, isWeak ? hM * 0.46 : hM * 0.34, frontZ + 0.005], { untrackGeo: true });
      deviceSpecialsGroup.add(g);
      deviceSpecialRigs.push({ kind: 'panel_box', group: g, hostWallId, bottomMm, ledMats, rippleMesh, rippleMat, phaseOffset: idx * 0.31 });
      continue;
    }

    if (assetId === 'smart_control_panel' || assetId === 'smart_panel_10' || assetId === 'smart_panel_4') {
      const g = makeItemGroup('fx_screen', resolved);
      const isTenInch = assetId === 'smart_panel_10';
      const screenW = wM * (isTenInch ? 0.84 : 0.78);
      const screenH = hM * (isTenInch ? 0.8 : 0.74);
      const screenMat = fxBasicMat(0x38bdf8, 0.24, { side: THREE.DoubleSide });
      fxMesh(g, new THREE.PlaneGeometry(screenW, screenH), screenMat, 5, [0, hM * (isTenInch ? 0.015 : 0.02), frontZ + 0.0038]);
      const accentMat = fxBasicMat(0xe0f2fe, 0.56);
      fxMesh(g, new THREE.BoxGeometry(screenW * (isTenInch ? 0.42 : 0.54), 0.0055, 0.0025), accentMat, 6, [-screenW * 0.14, screenH * 0.28, frontZ + 0.0046]);
      deviceSpecialsGroup.add(g);
      deviceSpecialRigs.push({ kind: 'smart_screen', group: g, roomId: resolved.spec.roomId ?? '', hostWallId, bottomMm, screenMat, accentMat, phaseOffset: idx * 0.29 });
      continue;
    }

    const switchLayout = SWITCH_LAYOUTS[assetId];
    if (switchLayout) {
      const g = makeItemGroup('fx_switch', resolved);
      const ledMat = fxBasicMat(0xd4d0c8, 0.24);
      const barGeo = trackGeo(new THREE.BoxGeometry(wM * switchLayout.barWidthRatio, 0.0055, 0.003));
      for (const [rx, ry] of switchLayout.points) {
        fxMesh(g, barGeo, ledMat, 4, [wM * rx, hM * ry, frontZ + 0.003], { untrackGeo: true });
      }
      deviceSpecialsGroup.add(g);
      deviceSpecialRigs.push({ kind: 'switch', group: g, roomId: resolved.spec.roomId ?? '', hostWallId, bottomMm, ledMat, currentOnLevel: 0, currentColor: new THREE.Color(0xd4d0c8) });
    }
  }

  // 零分配复用对象
  const tmpColor = new THREE.Color();
  const tvColorBlue = new THREE.Color(0xffb56b);
  const tvColorIndigo = new THREE.Color(0x52a8d8);
  const switchOnColor = new THREE.Color(0xf6d89c);
  const switchOffColor = new THREE.Color(0xd4d0c8);
  const washerCyanColor = new THREE.Color(0xdce2ea);
  const washerVioletColor = new THREE.Color(0xedf0f4);
  const toiletWarmColor = new THREE.Color(0xf7dfa8);
  const toiletAquaColor = new THREE.Color(0xf0e4cf);
  const activeTvIds = new Set<string>();
  const litRoomIds = new Set<string>();
  const applianceByItemId = new Map<string, SmartHomeState['appliances'][number]>();

  const stepPowerRamp = (current: number, target: number, dtSec: number, snap: boolean): number => {
    if (snap) return target;
    const speed = target > current ? 1 / 0.4 : 1 / 0.36;
    const delta = clamp(dtSec, 0, 0.1) * speed;
    return target > current ? Math.min(target, current + delta) : Math.max(target, current - delta);
  };

  const updateSingleTvRig = (
    rig: TvRig,
    on: boolean,
    elapsed: number,
    alpha: number,
    isNight: boolean,
    isSunset: boolean,
    isCinema: boolean,
    cutWallIds: Set<string>,
    cutHeightMm: number
  ) => {
    const isHiddenByCut = isWallCutHidden(rig.hostWallId, rig.bottomMm, cutWallIds, cutHeightMm);
    const targetPower = on && !isHiddenByCut ? 1 : 0;
    rig.currentPower = THREE.MathUtils.lerp(rig.currentPower, targetPower, alpha);
    if (rig.currentPower < 0.01 || isHiddenByCut) {
      rig.screenMesh.visible = false;
      rig.cinemaLight.intensity = 0;
      if (rig.floorBounceMesh) rig.floorBounceMesh.visible = false;
      return;
    }
    rig.screenMesh.visible = true;
    const flicker = 0.92 + 0.05 * Math.sin(elapsed * 3.1) + 0.03 * Math.sin(elapsed * 6.4);
    const colorMix = 0.5 + 0.5 * Math.sin(elapsed * 0.9);
    rig.cinemaLight.color.copy(tvColorBlue).lerp(tvColorIndigo, colorMix);
    rig.cinemaLight.intensity = rig.currentPower * (isNight ? (isCinema ? 5.3 : 4.4) : isSunset ? 2.6 : 1.35) * flicker;
    if (rig.floorBounceMesh && rig.floorBounceMat) {
      rig.floorBounceMesh.visible = true;
      rig.floorBounceMat.color.copy(rig.cinemaLight.color);
      rig.floorBounceMat.opacity = rig.currentPower * (isNight ? (isCinema ? 0.31 : 0.24) : isSunset ? 0.18 : 0.09) * flicker;
    }
    rig.screenMat.opacity = rig.currentPower * (isNight ? (isCinema ? 0.99 : 0.97) : 0.91);
  };

  const update = (
    state: SmartHomeState,
    dtSec: number,
    elapsedSec: number,
    theme: StudioTheme,
    cutWallIds: Set<string>,
    cutHeightMm: number,
    lerpFast: number,
    lerpSmooth: number,
    isFirstFrame: boolean
  ) => {
    const isNight = theme === 'night';
    const isSunset = theme === 'sunset';
    const isDark = isNight || isSunset;
    const isCinema = state.activeScene === 'cinema';

    // 电视影院光晕更新
    activeTvIds.clear();
    for (const tv of state.tvs) {
      const rig = tvRigsByItemId.get(tv.itemId);
      if (!rig) continue;
      activeTvIds.add(tv.itemId);
      updateSingleTvRig(rig, tv.on, elapsedSec, lerpSmooth, isNight, isSunset, isCinema, cutWallIds, cutHeightMm);
    }
    for (const [itemId, rig] of tvRigsByItemId.entries()) {
      if (!activeTvIds.has(itemId)) {
        updateSingleTvRig(rig, false, elapsedSec, lerpSmooth, isNight, isSunset, isCinema, cutWallIds, cutHeightMm);
      }
    }

    // 家电与机电微件特效更新
    litRoomIds.clear();
    for (const light of state.lights) if (light.on) litRoomIds.add(light.roomId);
    applianceByItemId.clear();
    if (state.appliances) for (const app of state.appliances) if (app.itemId) applianceByItemId.set(app.itemId, app);

    for (const rig of deviceSpecialRigs) {
      if ('bottomMm' in rig) {
        const hidden = isWallCutHidden(rig.hostWallId, rig.bottomMm, cutWallIds, cutHeightMm);
        rig.group.visible = !hidden;
        if (hidden) continue;
      }
      if (rig.kind === 'fridge_double') {
        const breath = 0.5 + 0.5 * Math.sin(elapsedSec * 1.45);
        rig.seamMat.opacity = (isNight ? 0.2 : isDark ? 0.16 : 0.12) + 0.05 * breath;
        rig.freshBarMat.opacity = (isNight ? 0.24 : isDark ? 0.18 : 0.14) + 0.06 * breath;
        if (rig.floorGlowMesh && rig.floorGlowMat) rig.floorGlowMat.opacity = (isNight ? 0.045 : isDark ? 0.032 : 0.02) + 0.015 * breath;
      } else if (rig.kind === 'washer_dryer') {
        const isRunning = Boolean(applianceByItemId.get(rig.itemId)?.on);
        rig.powerLevel = stepPowerRamp(rig.powerLevel, isRunning ? 1 : 0, dtSec, isFirstFrame);
        const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * 3.0 + rig.phaseOffset);
        rig.haloMat.color.setHex(rig.powerLevel > 0.05 ? 0x38bdf8 : 0x64748b);
        rig.haloMat.opacity = THREE.MathUtils.lerp(
          isNight ? 0.2 : 0.12,
          (isNight ? 0.72 : isDark ? 0.56 : 0.4) + 0.18 * pulse,
          rig.powerLevel
        );
        rig.arcMesh.visible = rig.powerLevel > 0.01;
        if (rig.arcMesh.visible) {
          rig.arcMesh.rotation.z = -elapsedSec * 3.4 - rig.phaseOffset;
          rig.arcMat.color.copy(washerCyanColor).lerp(washerVioletColor, 0.35 + 0.45 * pulse);
          rig.arcMat.opacity = ((isNight ? 0.94 : isDark ? 0.82 : 0.68) + 0.06 * pulse) * rig.powerLevel;
        }
      } else if (rig.kind === 'air_purifier') {
        const appState = applianceByItemId.get(rig.itemId);
        const isRunning = appState ? appState.on : true;
        const isBoost = appState?.mode === 'boost';
        rig.powerLevel = stepPowerRamp(rig.powerLevel, isRunning ? 1 : 0, dtSec, isFirstFrame);
        const pulse = 0.5 + 0.5 * Math.sin(elapsedSec * (isBoost ? 3.8 : 2.2) + rig.phaseOffset);
        rig.aqiRingMat.color.setHex(rig.powerLevel > 0.05 ? (isBoost ? 0x38bdf8 : 0x10b981) : 0xf59e0b);
        rig.aqiRingMat.opacity = THREE.MathUtils.lerp(
          (isNight ? 0.56 : 0.42) + 0.1 * pulse,
          (isNight ? 0.96 : 0.86) + 0.04 * pulse,
          rig.powerLevel
        );
        rig.oledDotMat.color.setHex(rig.powerLevel > 0.05 ? 0x34d399 : 0xfbbf24);
        rig.oledDotMat.opacity = THREE.MathUtils.lerp(0.52, 0.9 + 0.1 * pulse, rig.powerLevel);
        if (rig.topGlowMat) {
          if (rig.powerLevel > 0.05) rig.topGlowMat.color.setHex(isBoost ? 0x38bdf8 : 0x34d399);
          rig.topGlowMat.opacity = THREE.MathUtils.lerp(0.04, (isNight ? 0.55 : isDark ? 0.4 : 0.28) + 0.12 * pulse, rig.powerLevel);
        }
        const speed = isBoost ? 0.88 : 0.58;
        const streamBaseOp = (isNight ? 0.68 : isDark ? 0.52 : 0.4) * rig.powerLevel;
        for (const slot of rig.streams) {
          slot.mesh.visible = rig.powerLevel > 0.01;
          if (!slot.mesh.visible) {
            slot.material.opacity = 0;
            continue;
          }
          const cycle = (elapsedSec * speed + slot.phaseOffset) % 1;
          const fade = Math.sin(cycle * Math.PI);
          const ang = slot.angleOffset + cycle * Math.PI * 1.45;
          const r = rig.radiusM * (0.28 + 0.65 * cycle);
          slot.mesh.position.set(Math.cos(ang) * r, rig.topY + 0.04 + cycle * 0.78, Math.sin(ang) * r);
          slot.mesh.rotation.y = -ang;
          slot.mesh.scale.set(0.65 + 0.45 * fade, 0.95 + 0.55 * fade, 1);
          slot.material.color.setHex(isBoost ? 0x7dd3fc : 0x6ee7b7);
          slot.material.opacity = streamBaseOp * fade;
        }
      } else if (rig.kind === 'range_hood') {
        const isRunning = Boolean(applianceByItemId.get(rig.itemId)?.on);
        rig.powerLevel = stepPowerRamp(rig.powerLevel, isRunning ? 1 : 0, dtSec, isFirstFrame);
        const glowBreath = 0.88 + 0.12 * Math.sin(elapsedSec * 2.1);
        rig.ledMat.opacity = THREE.MathUtils.lerp(isNight ? 0.16 : 0.08, (isNight ? 0.96 : isDark ? 0.88 : 0.76) * glowBreath, rig.powerLevel);
        rig.frontLipMat.opacity = THREE.MathUtils.lerp(isNight ? 0.24 : 0.14, (isNight ? 0.9 : isDark ? 0.76 : 0.64) * glowBreath, rig.powerLevel);
        if (rig.cooktopGlowMesh && rig.cooktopGlowMat) {
          rig.cooktopGlowMesh.visible = rig.powerLevel > 0.01;
          rig.cooktopGlowMat.opacity = (isNight ? 0.56 : isDark ? 0.38 : 0.24) * glowBreath * rig.powerLevel;
        }
        const wispBaseOp = (isNight ? 0.62 : isDark ? 0.46 : 0.34) * rig.powerLevel;
        for (let wIdx = 0; wIdx < rig.wisps.length; wIdx++) {
          const slot = rig.wisps[wIdx];
          slot.mesh.visible = rig.powerLevel > 0.01;
          if (!slot.mesh.visible) {
            slot.material.opacity = 0;
            continue;
          }
          const cycle = (elapsedSec * 0.72 + slot.phaseOffset) % 1;
          const fade = Math.sin(cycle * Math.PI);
          slot.mesh.position.x = slot.baseX + Math.sin(elapsedSec * 2.8 + wIdx * 1.7) * 0.022;
          slot.mesh.position.y = THREE.MathUtils.lerp(-rig.travelH + 0.08, -0.02, cycle);
          slot.mesh.scale.set(1.18 - 0.48 * cycle, 0.88 + 0.42 * fade, 1);
          slot.material.opacity = wispBaseOp * fade;
        }
      } else if (rig.kind === 'toilet_standard') {
        const breath = 0.5 + 0.5 * Math.sin(elapsedSec * 1.8 + rig.phaseOffset);
        if (rig.floorHaloMesh && rig.floorHaloMat) {
          const roomLit = Boolean(rig.roomId && litRoomIds.has(rig.roomId));
          rig.floorHaloMat.color.copy(toiletWarmColor).lerp(toiletAquaColor, isNight ? 0.18 : 0.45);
          rig.floorHaloMat.opacity = (isNight ? (roomLit ? 0.34 : 0.44) : isSunset ? 0.22 : 0.11) + 0.06 * breath;
        }
        rig.seatDotMat.opacity = (isNight ? 0.88 : 0.68) + 0.12 * breath;
      } else if (rig.kind === 'shower_set') {
        const shimmer = 0.5 + 0.5 * Math.sin(elapsedSec * 3.4 + rig.phaseOffset);
        rig.mistConeMat.opacity = (isNight ? 0.11 : isDark ? 0.09 : 0.08) + 0.04 * shimmer;
        for (const ring of rig.shimmerRings) {
          const cycle = (elapsedSec * 0.68 + rig.phaseOffset + ring.phaseOffset) % 1;
          const rScale = THREE.MathUtils.lerp(0.76, 1.38, cycle);
          ring.mesh.position.y = THREE.MathUtils.lerp(rig.discBottomY - 0.06, rig.discBottomY - rig.fallHeight + 0.08, cycle);
          ring.mesh.scale.set(rScale, 1, rScale);
          ring.material.opacity = Math.sin(cycle * Math.PI) * (isNight ? 0.12 : 0.09);
        }
        rig.valveRingMat.opacity = (isNight ? 0.65 : 0.5) + 0.12 * shimmer;
      } else if (rig.kind === 'panel_box') {
        for (let b = 0; b < rig.ledMats.length; b++) {
          rig.ledMats[b].opacity = (isNight ? 0.58 : 0.44) + 0.38 * (0.5 + 0.5 * Math.sin(elapsedSec * (2.6 + b * 0.9) + rig.phaseOffset + b * 1.4));
        }
        const rc = (elapsedSec * 0.55 + rig.phaseOffset) % 1;
        const rs = THREE.MathUtils.lerp(0.72, 1.95, rc);
        rig.rippleMesh.scale.set(rs, rs, 1);
        rig.rippleMat.opacity = Math.sin(rc * Math.PI) * (isNight ? 0.44 : isDark ? 0.34 : 0.24);
      } else if (rig.kind === 'smart_screen') {
        const isRoomLit = Boolean(rig.roomId && litRoomIds.has(rig.roomId));
        const breathe = 0.5 + 0.5 * Math.sin(elapsedSec * 2.1 + rig.phaseOffset);
        rig.screenMat.color.setHex(isNight ? 0x38bdf8 : isRoomLit ? 0x0ea5e9 : 0x60a5fa);
        rig.screenMat.opacity = (isNight ? 0.48 : isDark ? 0.36 : 0.28) + (isRoomLit ? 0.12 : 0.04) + 0.05 * breathe;
        rig.accentMat.opacity = (isNight ? 0.88 : isDark ? 0.72 : 0.56) + 0.12 * breathe;
      } else if (rig.kind === 'switch') {
        const isRoomLit = Boolean(rig.roomId && litRoomIds.has(rig.roomId));
        rig.currentOnLevel = THREE.MathUtils.lerp(rig.currentOnLevel, isRoomLit ? 1 : 0, lerpFast);
        rig.currentColor.lerp(tmpColor.copy(switchOffColor).lerp(switchOnColor, rig.currentOnLevel), lerpFast);
        rig.ledMat.color.copy(rig.currentColor);
        rig.ledMat.opacity = THREE.MathUtils.lerp(isNight ? 0.52 : 0.32, isNight ? 0.98 : isDark ? 0.86 : 0.74, rig.currentOnLevel);
      }
    }
  };

  const dispose = () => {
    isDisposed = true;
    if (tvBlockbusterImg) {
      tvBlockbusterImg.onload = null;
      tvBlockbusterImg = null;
    }
    for (const g of trackedGeos) g.dispose();
    for (const m of trackedMats) m.dispose();
    for (const t of trackedTexs) t.dispose();
    trackedGeos.length = 0;
    trackedMats.length = 0;
    trackedTexs.length = 0;
    tvRigsByItemId.clear();
    deviceSpecialRigs.length = 0;
    tvGroup.clear();
    deviceSpecialsGroup.clear();
  };

  return { tvGroup, deviceSpecialsGroup, update, dispose };
}
