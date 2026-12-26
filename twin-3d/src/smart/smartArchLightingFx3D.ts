import * as THREE from 'three';
import { clamp, mm } from '../core/geometryUtils';
import { createArchStripLightingBatcher, createNoMainLightingBatcher, type WallScallopEntryLike } from '../core/archLightingBatch';
import { buildNonDestructiveMergedBatch, mergeGroupMeshesByMaterial } from '../core/meshMerge';
import { facingToRotationY, type WallGeometryInfo } from '../core/placementSolver';
import { isSwimmingPoolRoom } from '../core/poolWaterBuilder';
import { computeVisualProfile } from '../core/wallBuilder';
import { groupLightStripItems } from '../eevee/polylineStripCompiler';
import type { CompiledFloorPlan, ResolvedItem, RoomSpec, RoomType, StudioTheme, Vec2Mm } from '../core/types';
import {
  buildRoomPolygonIndex, clampLinearFixtureToRoomContour, computePolygonBounds2D, fitCoveInset,
  isPointInPolygon2D, resolveWallSideRoomClips, type BlockingWallSegment,
} from './roomContourClamp';
import { createRecessedLightLocatorsSubsystem } from './recessedLightLocators3D';
import { kelvinToHex } from './smartHomeEngine';
import type { SmartHomeState, SmartLightStripZone } from './smartHomeTypes';
import {
  clearDynamicStaticBatch, collectMeshesFromRoots, createDynamicStaticBatch, createScalarEaseTrack,
  DOWNLIGHT_BEAM_SPEC, freezeStaticSubtree, getRoomCeilingHeightMm, isWallCutHidden,
  LIGHT_TRANSITION_DURATION_SEC, SPOTLIGHT_BEAM_SPEC, stepScalarEaseTrack, syncDynamicStaticBatch,
  type ScalarEaseTrack, type SmartFxBuilders, type SmartInteractiveKind,
} from './smartFxShared';

interface TvHaloRef { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; }
interface ArchLightStripSegment {
  group: THREE.Group; wallId?: string; elevMm: number;
  noMainOnly?: boolean; hideWhenCentralAcRoomId?: string; tvHalos?: TvHaloRef[];
}
interface ArchLightStripAccentLight { roomId: string | null; baseIntensity: number; segGroup: THREE.Group; }
export interface RoomStripBounce { intensity: number; color: THREE.Color; }

interface ArchLightStripRig {
  id: string; zone: SmartLightStripZone; group: THREE.Group;
  diffuserMat: THREE.MeshStandardMaterial; bloomMat: THREE.MeshBasicMaterial | null; washMat: THREE.MeshBasicMaterial | null;
  segments: ArchLightStripSegment[]; accentLights: ArchLightStripAccentLight[];
  levelTrack: ScalarEaseTrack; currentLevel: number; currentColor: THREE.Color;
}
interface NoMainRoomRig {
  roomId: string; group: THREE.Group;
  lensMat: THREE.MeshStandardMaterial; slotMat: THREE.MeshStandardMaterial;
  beamMat: THREE.MeshBasicMaterial | null; spotPoolMat: THREE.MeshBasicMaterial | null;
  beamMeshes: THREE.Mesh[]; poolMeshes: THREE.Mesh[];
  scallopEntries: WallScallopEntryLike[];
  levelTrack: ScalarEaseTrack; currentLevel: number; currentColor: THREE.Color;
}

export interface ArchLightingFxSubsystemDeps {
  compiled: CompiledFloorPlan;
  heroMode: boolean;
  builders: SmartFxBuilders;
  wallGeoMap: Map<string, WallGeometryInfo>;
  roomMap: Map<string, RoomSpec>;
  roomPolygonIndex: ReturnType<typeof buildRoomPolygonIndex>;
  blockingWallSegments: BlockingWallSegment[];
  boundsCenter: Vec2Mm;
  centralAcBlockedByWall: Map<string, Array<{ roomId: string; s0: number; s1: number }>>;
  radialGlowTex: THREE.Texture | null;
  linearWashTex: THREE.Texture | null;
  coveBloomTex: THREE.Texture | null;
  spotPoolTex?: THREE.Texture | null;
  wallScallopTex?: THREE.Texture | null;
}

export interface ArchLightingFxSubsystem {
  archStripsGroup: THREE.Group;
  accentLightsGroup: THREE.Group;
  noMainLightingGroup: THREE.Group;
  wallScallopsGroup: THREE.Group;
  recessedLocatorsGroup: THREE.Group;
  setFirstPersonMode: (active: boolean) => void;
  mergeStaticMeshes: () => void;
  getRoomStripBounce: (roomId: string) => RoomStripBounce | undefined;
  update: (params: {
    state: SmartHomeState; dtSec: number; elapsedSec?: number; theme: StudioTheme; cutWallIds: Set<string>;
    cutHeightMm: number; lerpSmooth: number; isFirstFrame: boolean; isNoMainMode: boolean;
    isCentralAc: boolean; roomAcStateMap: Map<string, SmartHomeState['acs'][number]>;
    roomLightStats: Map<string, { count: number; sumB: number; sumK: number }>;
    cyclesLightmapBlend?: number;
    mepHighlight?: boolean;
    selectedItemId?: string | null;
    mepLayerVisible?: boolean;
  }) => void;
  pushInteractivePickables: (out: THREE.Object3D[]) => void;
  getDeviceObject: (kind: SmartInteractiveKind, entityId: string, segmentName?: string) => THREE.Object3D | null;
  dispose: () => void;
}

const BED_ASSET_IDS = new Set(['bed_double', 'bed_single', 'bed_master_king', 'bed_guest_minimal']);
const COVE_PRIMARY_TYPES = new Set<RoomType>(['living', 'living_dining', 'dining', 'master_bedroom']);
const COVE_NOMAIN_TYPES = new Set<RoomType>(['bedroom', 'study', 'entry']);
const SCALLOP_ROOM_TYPES = new Set<RoomType>(['living', 'living_dining', 'dining', 'master_bedroom', 'bedroom', 'study', 'entry', 'hallway']);

export function createArchLightingFxSubsystem(deps: ArchLightingFxSubsystemDeps): ArchLightingFxSubsystem {
  const {
    compiled, heroMode, builders, wallGeoMap, roomMap, roomPolygonIndex, blockingWallSegments,
    boundsCenter, centralAcBlockedByWall, radialGlowTex, linearWashTex, coveBloomTex,
    spotPoolTex, wallScallopTex,
  } = deps;
  const { trackGeo, trackMat, fxBasicMat, fxStdMat, invisibleHitMat, makeSmartGroup, fxMesh, computeWallFreeSpans, replaceWithMergedMeshes } = builders;

  const archStripsGroup = new THREE.Group();
  archStripsGroup.name = 'fx_arch_light_strips';
  const accentLightsGroup = new THREE.Group();
  accentLightsGroup.name = 'fx_arch_accent_lights';

  const archStripRigs = new Map<string, ArchLightStripRig>();
  const archChannelMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x353941, roughness: 0.42, metalness: 0.58 }));

  const ensureArchStripRig = (id: string, zone: SmartLightStripZone, defaultKelvin: number): ArchLightStripRig => {
    const existing = archStripRigs.get(id);
    if (existing) return existing;
    const group = makeSmartGroup(`fx_${id}`, 'light_strip', id);
    archStripsGroup.add(group);
    const initHex = kelvinToHex(defaultKelvin);
    const rig: ArchLightStripRig = {
      id, zone, group,
      diffuserMat: fxStdMat(0xfcf9f2, 0.24, 0.04, { emissive: new THREE.Color(initHex), emissiveIntensity: 0 }),
      bloomMat: coveBloomTex ? fxBasicMat(initHex, 0, { map: coveBloomTex, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }) : null,
      washMat: linearWashTex ? fxBasicMat(initHex, 0, { map: linearWashTex, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, poly: -2 }) : null,
      segments: [], accentLights: [],
      levelTrack: createScalarEaseTrack(0, LIGHT_TRANSITION_DURATION_SEC), currentLevel: 0, currentColor: new THREE.Color(initHex),
    };
    archStripRigs.set(id, rig);
    return rig;
  };

  const resolveRoomIdAtMm = (xMm: number, zMm: number): string | null => {
    for (const room of compiled.spec.rooms) if (isPointInPolygon2D(xMm, zMm, room.polygon)) return room.id;
    let bestId: string | null = null, bestD2 = Infinity;
    for (const rm of compiled.roomMetrics) {
      const dx = rm.centroidMm[0] - xMm, dz = rm.centroidMm[1] - zMm, d2 = dx * dx + dz * dz;
      if (d2 < bestD2) { bestD2 = d2; bestId = rm.id; }
    }
    return bestId;
  };

  // Issue #689: 汇总各灯带柔和漫反射到 roomStripBounce，交由固定 7 槽 PointLight 池统一输出
  const addStripAccentLight = (parent: THREE.Group, rig: ArchLightStripRig, pos: [number, number, number], baseIntensity: number): void => {
    if (heroMode) return;
    parent.updateMatrix();
    const wp = new THREE.Vector3(pos[0], pos[1], pos[2]).applyMatrix4(parent.matrix);
    rig.accentLights.push({ roomId: resolveRoomIdAtMm(wp.x * 1000, wp.z * 1000), baseIntensity, segGroup: parent });
  };

  const addLinearBar = (
    parent: THREE.Group, rig: ArchLightStripRig, lenM: number, pos: [number, number, number],
    opts?: {
      vertical?: boolean; rotY?: number; washDir?: 'down' | 'up' | 'floor_out' | 'back_halo';
      washDepthM?: number; bloomWidthM?: number; hitPadM?: number;
      embeddedGeometry?: boolean; exactLength?: boolean; skipHitBox?: boolean;
    }
  ): void => {
    if (lenM < 0.12) return;
    const holder = new THREE.Group();
    holder.position.set(pos[0], pos[1], pos[2]);
    if (opts?.rotY) holder.rotation.y = opts.rotY;

    const isVert = Boolean(opts?.vertical);
    if (!opts?.embeddedGeometry) {
      fxMesh(holder, isVert ? new THREE.BoxGeometry(0.018, lenM, 0.016) : new THREE.BoxGeometry(lenM, 0.016, 0.018), archChannelMat, 0);
      const dLen = Math.max(0.1, lenM - 0.01);
      fxMesh(holder, isVert ? new THREE.BoxGeometry(0.014, dLen, 0.013) : new THREE.BoxGeometry(dLen, 0.014, 0.013), rig.diffuserMat, 0, [0, 0, 0.005]);
    }
    if (rig.bloomMat) {
      const bloomLen = opts?.exactLength || opts?.embeddedGeometry ? lenM : lenM + 0.04;
      const bloomGeo = trackGeo(new THREE.PlaneGeometry(bloomLen, opts?.bloomWidthM ?? (opts?.embeddedGeometry ? 0.095 : 0.115)));
      const bz = opts?.embeddedGeometry ? 0.004 : 0.013;
      fxMesh(holder, bloomGeo, rig.bloomMat, 3, [0, 0, bz], { rotZ: isVert ? Math.PI / 2 : 0, skipRaycast: true, untrackGeo: true });
      if (!isVert && !opts?.exactLength) fxMesh(holder, bloomGeo, rig.bloomMat, 3, [0, 0, bz], { rotX: Math.PI / 2, skipRaycast: true, untrackGeo: true });
    }
    if (!opts?.skipHitBox) {
      const pad = opts?.hitPadM ?? 0.11;
      fxMesh(holder, isVert ? new THREE.BoxGeometry(pad, lenM + 0.04, pad) : new THREE.BoxGeometry(lenM + 0.04, pad, pad), invisibleHitMat, 0);
    }
    if (rig.washMat && opts?.washDir) {
      const depth = opts.washDepthM ?? 0.48, wDir = opts.washDir;
      const wPos: [number, number, number] =
        wDir === 'down' ? [0, -depth * 0.5 - 0.004, opts?.exactLength ? 0 : 0.011]
          : wDir === 'up' ? [0, depth * 0.5 + 0.004, 0.011]
            : wDir === 'floor_out' ? [0, -0.022, depth * 0.5] : [0, 0, -0.006];
      const washLen = opts?.exactLength ? lenM : Math.min(lenM * 1.06, lenM + 0.14);
      fxMesh(holder, new THREE.PlaneGeometry(washLen, depth), rig.washMat, 2, wPos, {
        rotX: wDir === 'floor_out' ? -Math.PI / 2 : 0,
        rotZ: wDir === 'up' ? Math.PI : wDir === 'back_halo' && isVert ? Math.PI / 2 : 0,
        skipRaycast: true,
      });
    }
    parent.add(holder);
  };

  const registerStripSeg = (rig: ArchLightStripRig, segGroup: THREE.Group, meta: Omit<ArchLightStripSegment, 'group'>, tagSegment = true) => {
    rig.group.add(segGroup);
    if (tagSegment) {
      segGroup.name = `${rig.id}_seg_${rig.segments.length}`;
      segGroup.userData = { selectableType: 'smart_device', deviceKind: 'light_strip' as SmartInteractiveKind, entityId: rig.id, segmentName: segGroup.name };
    }
    rig.segments.push({ group: segGroup, ...meta });
  };
  const makeItemStripSeg = (item: ResolvedItem): THREE.Group => {
    const g = new THREE.Group();
    g.position.set(mm(item.xMm), mm(item.elevationMm), mm(item.yMm));
    g.rotation.y = item.rotationRad;
    return g;
  };

  // 12.1 吊顶回型暗藏灯槽 (strip_ceiling_cove)
  const coveRig = ensureArchStripRig('strip_ceiling_cove', 'ceiling_cove', 3400);
  for (const wall of compiled.spec.walls) {
    if (wall.id === 'W_TV_DIV') continue;
    const geo = wallGeoMap.get(wall.id);
    if (!geo || geo.length < 1100) continue;
    const freeSpans = computeWallFreeSpans(
      wall.id, geo.length, 180, 120,
      (o, dim) => o.type !== 'interior_door' && o.type !== 'entry_door' && dim.sillHeight + dim.height > 2150
    );
    for (const [s0, s1] of freeSpans) {
      if (s1 - s0 < 900) continue;
      const insetOutMm = geo.thickness / 2 + 28;
      const clippedRooms = resolveWallSideRoomClips(
        geo, s0, s1, insetOutMm, roomPolygonIndex, boundsCenter,
        (room) => COVE_PRIMARY_TYPES.has(room.type) || COVE_NOMAIN_TYPES.has(room.type),
        { endClearanceMm: 140, minLengthMm: 480, deepProbeExtraMm: 85, blockingWalls: blockingWallSegments, excludeWallId: wall.id, wallCrossingPadMm: 28 }
      );
      for (const clip of clippedRooms) {
        const { room, normal, spans: roomSpans } = clip;
        const isPrimary = COVE_PRIMARY_TYPES.has(room.type);
        const coveYmm = Math.min(getRoomCeilingHeightMm(room, compiled) - 150, (wall.height ?? Math.min(geo.height, 2680)) - 90);
        const { visualThickMm, zCenterMm } = computeVisualProfile(geo);
        const side = normal[0] * geo.normalRight[0] + normal[1] * geo.normalRight[1];
        const channelOffset = fitCoveInset(geo, clip, visualThickMm / 2 + zCenterMm * side + 4, insetOutMm, blockingWallSegments);

        for (const [rs0, rs1] of roomSpans) {
          const acBlocks = (centralAcBlockedByWall.get(wall.id) ?? []).filter((b) => b.roomId === room.id && b.s1 > rs0 && b.s0 < rs1);
          const subSpans: Array<{ a: number; b: number; hideWhenCentralAc: boolean }> = [];
          if (acBlocks.length === 0) {
            subSpans.push({ a: rs0, b: rs1, hideWhenCentralAc: false });
          } else {
            let cursorS = rs0;
            for (const blk of [...acBlocks].sort((x, y) => x.s0 - y.s0)) {
              const ov0 = Math.max(cursorS, blk.s0), ov1 = Math.min(rs1, blk.s1);
              if (ov0 - cursorS >= 420) subSpans.push({ a: cursorS, b: ov0, hideWhenCentralAc: false });
              if (ov1 - ov0 >= 300) subSpans.push({ a: ov0, b: ov1, hideWhenCentralAc: true });
              cursorS = Math.max(cursorS, ov1);
            }
            if (rs1 - cursorS >= 420) subSpans.push({ a: cursorS, b: rs1, hideWhenCentralAc: false });
          }
          for (const sub of subSpans) {
            const subLen = sub.b - sub.a, subMidS = (sub.a + sub.b) / 2;
            const segGroup = new THREE.Group();
            segGroup.position.set(mm(wall.start[0] + geo.tx * subMidS + normal[0] * channelOffset), mm(coveYmm), mm(wall.start[1] + geo.ty * subMidS + normal[1] * channelOffset));
            segGroup.rotation.y = facingToRotationY(normal[0], normal[1]);
            fxMesh(segGroup, new THREE.BoxGeometry(mm(subLen), 0.009, 0.006), archChannelMat, 0, [0, 0.012, 0.001]);
            addLinearBar(segGroup, coveRig, mm(subLen), [0, 0, 0], { washDir: 'down', washDepthM: 1.06, bloomWidthM: 0.24, embeddedGeometry: true, exactLength: true, hitPadM: 0.14 });
            if (isPrimary && subLen >= 1350 && !sub.hideWhenCentralAc) addStripAccentLight(segGroup, coveRig, [0, -0.22, 0.32], 2.1);
            registerStripSeg(coveRig, segGroup, { wallId: wall.id, elevMm: coveYmm, noMainOnly: !isPrimary, hideWhenCentralAcRoomId: sub.hideWhenCentralAc ? room.id : undefined });
            segGroup.userData.roomId = room.id;
            segGroup.userData.spanLenMm = subLen;
          }
        }
      }
    }
  }

  // 12.2 家具/背景墙暗藏灯带
  const hasKitchenWallCab = compiled.resolvedItems.some((i) => i.asset.id === 'kitchen_wall_cabinet');
  for (const item of compiled.resolvedItems) {
    const assetId = item.asset.id;
    const hostWallId = item.spec.placement.mode === 'wall_attach' ? item.spec.placement.wallId : undefined;
    const wM = mm(item.size.width), dM = mm(item.size.depth), hM = mm(item.size.height);
    const backZ = item.asset.pivotZ === 'back' ? 0 : -dM / 2;
    const frontZ = item.asset.pivotZ === 'back' ? dM : dM / 2;
    const bottomY = item.asset.pivotY === 'center' ? -hM / 2 : 0;
    const topY = item.asset.pivotY === 'center' ? hM / 2 : hM;

    if (assetId === 'tv_wall') {
      const rig = ensureArchStripRig('strip_tv_backdrop', 'tv_backdrop', 3000);
      const segGroup = makeItemStripSeg(item), centerY = (bottomY + topY) / 2;
      fxMesh(segGroup, new THREE.BoxGeometry(wM + 0.16, hM + 0.16, 0.012), invisibleHitMat, 0, [0, centerY, backZ]);
      addStripAccentLight(segGroup, rig, [0, centerY, backZ + 0.32], 2.25);
      let tvHalos: TvHaloRef[] | undefined;
      if (radialGlowTex && rig.washMat) {
        const haloMat = fxBasicMat(rig.currentColor.getHex(), 0, { map: radialGlowTex, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
        const haloMesh = fxMesh(segGroup, new THREE.PlaneGeometry(wM * 2.05, hM * 2.34), haloMat, 2, [0, centerY, backZ + 0.008], { skipRaycast: true });
        haloMesh.userData.__tvHaloMat = haloMat;
        tvHalos = [{ mesh: haloMesh, mat: haloMat }];
      }
      registerStripSeg(rig, segGroup, { wallId: hostWallId, elevMm: item.elevationMm, tvHalos }, false);
    } else if (assetId === 'tv_console') {
      const rig = ensureArchStripRig('strip_tv_backdrop', 'tv_backdrop', 3000), segGroup = makeItemStripSeg(item);
      const legHM = clamp(hM * 0.27, 0.06, 0.13), topTM = clamp(Math.max(0.14, hM - legHM) * 0.075, 0.016, 0.024);
      const centerWM = clamp(Math.max(0.2, wM - 0.04) * 0.34, 0.24, 0.76);
      addLinearBar(segGroup, rig, Math.max(0.18, centerWM - 0.044), [0, topY - topTM - 0.005, backZ + dM * 0.44], { washDir: 'down', washDepthM: 0.18, bloomWidthM: 0.07, hitPadM: 0.1, embeddedGeometry: true });
      addLinearBar(segGroup, rig, Math.max(0.24, wM - 0.1), [0, bottomY + legHM - 0.006, frontZ - 0.046], { washDir: 'floor_out', washDepthM: 0.48, bloomWidthM: 0.095, hitPadM: 0.12, embeddedGeometry: true });
      registerStripSeg(rig, segGroup, { wallId: hostWallId, elevMm: item.elevationMm + 45 });
    } else if (BED_ASSET_IDS.has(assetId)) {
      const rig = ensureArchStripRig('strip_bed_headboard', 'bed_headboard', 2800), segGroup = makeItemStripSeg(item);
      const legHM = assetId === 'bed_single' ? clamp(hM * 0.078, 0.062, 0.085) : clamp(hM * 0.058, 0.048, 0.066);
      const headboardDM = clamp(dM * 0.082, 0.125, 0.175), frameDM = dM - headboardDM + 0.016;
      const frameCenterZ = backZ + headboardDM - 0.016 + frameDM * 0.5, headStripY = topY - 0.018, underLedY = Math.max(0.022, legHM - 0.01);
      const isMaster = assetId === 'bed_master_king';
      addLinearBar(segGroup, rig, Math.max(0.36, wM - 0.16), [0, headStripY, backZ + 0.012], { washDir: 'up', washDepthM: 0.62, bloomWidthM: 0.115, hitPadM: 0.14, embeddedGeometry: true });
      addStripAccentLight(segGroup, rig, [0, headStripY + 0.22, backZ + 0.44], 1.45);
      addLinearBar(segGroup, rig, Math.max(0.32, wM - 0.14), [0, underLedY, frontZ - 0.052], { washDir: 'floor_out', washDepthM: isMaster ? 0.52 : 0.36, bloomWidthM: isMaster ? 0.12 : 0.088, hitPadM: 0.09, embeddedGeometry: true });
      for (const s of [-1, 1] as const) {
        addLinearBar(segGroup, rig, Math.max(0.42, frameDM - 0.16), [s * (wM * 0.5 - 0.052), underLedY, frameCenterZ], { rotY: s * (Math.PI / 2), washDir: 'floor_out', washDepthM: isMaster ? 0.46 : 0.32, bloomWidthM: isMaster ? 0.11 : 0.082, hitPadM: 0.09, embeddedGeometry: true });
      }
      if (isMaster) addStripAccentLight(segGroup, rig, [0, 0.16, frontZ + 0.22], 1.15);
      registerStripSeg(rig, segGroup, { wallId: hostWallId, elevMm: item.elevationMm + 100 });
    } else if (assetId === 'wardrobe' || assetId === 'bookshelf') {
      if (assetId !== 'bookshelf' && item.spec.params?.showcase !== true) continue;
      const rig = ensureArchStripRig('strip_cabinet_under', 'cabinet_under', 3200), segGroup = makeItemStripSeg(item);
      if (assetId === 'wardrobe') {
        const toeHM = Math.min(0.08, hM * 0.045), sideTM = 0.018, doorCount = Math.max(2, Math.round(item.size.width / 500));
        const scCount = doorCount >= 6 ? 3 : doorCount >= 4 ? 2 : 1;
        const scStartIdx = Math.floor((doorCount - scCount) / 2), scEndIdx = scStartIdx + scCount;
        const bayUnitM = (wM - sideTM * 2) / doorCount;
        const scStartX = -wM * 0.5 + sideTM + scStartIdx * bayUnitM + (scStartIdx > 0 ? sideTM : 0);
        const scEndX = -wM * 0.5 + sideTM + scEndIdx * bayUnitM - (scEndIdx < doorCount ? sideTM : 0);
        const scCenterX = (scStartX + scEndX) * 0.5, scLen = Math.max(0.24, scEndX - scStartX - 0.03);
        const spanHM = hM - toeHM - 0.018, innerDM = Math.max(0.12, dM - 0.044);
        const ledZ = backZ + 0.02 + Math.min(innerDM - 0.036, Math.max(0.044, innerDM * 0.34));
        for (const frac of [0.28, 0.54, 0.78, 0.995]) {
          addLinearBar(segGroup, rig, scLen, [scCenterX, bottomY + toeHM + spanHM * frac - 0.012, ledZ], { washDir: 'down', washDepthM: 0.36, bloomWidthM: 0.075, hitPadM: 0.14, embeddedGeometry: true });
        }
        addStripAccentLight(segGroup, rig, [scCenterX, bottomY + hM * 0.54, backZ + 0.02 + innerDM * 0.55], 2.6);
      } else {
        const innerW = Math.max(0.32, wM - 0.076), ledZ = backZ + 0.012 + (dM - 0.012) * 0.34;
        for (const frac of [0.42, 0.62, 0.82, 0.96]) {
          addLinearBar(segGroup, rig, innerW, [0, bottomY + hM * frac, ledZ], { washDir: 'down', washDepthM: 0.32, bloomWidthM: 0.075, hitPadM: 0.12, embeddedGeometry: true });
        }
        addStripAccentLight(segGroup, rig, [0, bottomY + hM * 0.55, frontZ + 0.16], 1.7);
      }
      registerStripSeg(rig, segGroup, { wallId: hostWallId, elevMm: item.elevationMm + 300 });
    } else if (assetId === 'wardrobe_l_corner') {
      if (item.spec.params?.showcase !== true) continue;
      const rig = ensureArchStripRig('strip_cabinet_under', 'cabinet_under', 3200), segGroup = makeItemStripSeg(item);
      const wingSide = item.spec.params?.wingSide === 'right' ? 'right' : 'left', sideSign = wingSide === 'left' ? -1 : 1;
      const armDM = Math.min(0.6, wM * 0.55, dM * 0.55), toeHM = Math.min(0.08, hM * 0.045), spanHM = hM - toeHM - 0.018;
      const shelfIn = 0.02 + Math.max(0.06, (armDM - 0.044) * 0.34);
      const backStart = wingSide === 'left' ? -wM * 0.5 + armDM + 0.024 : -wM * 0.5 + 0.02;
      const backEnd = wingSide === 'left' ? wM * 0.5 - 0.02 : wM * 0.5 - armDM - 0.024;
      if (backEnd - backStart > 0.22) {
        const bx = (backStart + backEnd) * 0.5, len = Math.max(0.18, backEnd - backStart - 0.03);
        for (const frac of [0.54, 0.78]) addLinearBar(segGroup, rig, len, [bx, bottomY + toeHM + spanHM * frac - 0.01, backZ + shelfIn], { washDir: 'down', washDepthM: 0.34, bloomWidthM: 0.075, hitPadM: 0.14, embeddedGeometry: true });
      }
      const sideStartZ = backZ + armDM + 0.026, sideEndZ = frontZ - 0.02;
      if (sideEndZ - sideStartZ > 0.22) {
        const sz = (sideStartZ + sideEndZ) * 0.5, sx = sideSign * (wM * 0.5 - shelfIn), len = Math.max(0.18, sideEndZ - sideStartZ - 0.03);
        const rotY = -sideSign > 0 ? Math.PI / 2 : -Math.PI / 2;
        for (const frac of [0.54, 0.78]) addLinearBar(segGroup, rig, len, [sx, bottomY + toeHM + spanHM * frac - 0.01, sz], { rotY, washDir: 'down', washDepthM: 0.34, bloomWidthM: 0.075, hitPadM: 0.14, embeddedGeometry: true });
      }
      addStripAccentLight(segGroup, rig, [0, bottomY + hM * 0.56, backZ + armDM + 0.18], 1.75);
      registerStripSeg(rig, segGroup, { wallId: hostWallId, elevMm: item.elevationMm + 300 });
    } else if (assetId === 'sideboard') {
      const rig = ensureArchStripRig('strip_cabinet_under', 'cabinet_under', 3200), segGroup = makeItemStripSeg(item);
      const kickHM = clamp(hM * 0.095, 0.05, 0.085), topTM = clamp(hM * 0.03, 0.018, 0.026);
      addLinearBar(segGroup, rig, Math.max(0.24, wM - 0.036), [0, topY - topTM - 0.004, frontZ - 0.012], { washDir: 'down', washDepthM: 0.32, bloomWidthM: 0.085, hitPadM: 0.12, embeddedGeometry: true });
      addLinearBar(segGroup, rig, Math.max(0.24, wM - 0.048), [0, bottomY + kickHM - 0.004, frontZ - 0.02], { washDir: 'floor_out', washDepthM: 0.36, bloomWidthM: 0.085, hitPadM: 0.12, embeddedGeometry: true });
      addStripAccentLight(segGroup, rig, [0, topY + 0.1, frontZ + 0.18], 1.7);
      registerStripSeg(rig, segGroup, { wallId: hostWallId, elevMm: item.elevationMm + 60 });
    } else if (assetId === 'art_pedestal') {
      const rig = ensureArchStripRig('strip_cabinet_under', 'cabinet_under', 3000), segGroup = makeItemStripSeg(item);
      const pedHM = clamp(hM * 0.72, 0.46, hM - 0.12);
      const ringY = bottomY + pedHM - clamp(pedHM * 0.04, 0.018, 0.03) - 0.004;
      addLinearBar(segGroup, rig, Math.max(0.22, wM * 0.86), [0, ringY, dM * 0.44], { washDir: 'down', washDepthM: 0.38, bloomWidthM: 0.08, hitPadM: 0.12, embeddedGeometry: true });
      addLinearBar(segGroup, rig, Math.max(0.22, wM * 0.86), [0, ringY, -dM * 0.44], { rotY: Math.PI, washDir: 'down', washDepthM: 0.38, bloomWidthM: 0.08, hitPadM: 0.12, embeddedGeometry: true });
      addStripAccentLight(segGroup, rig, [0, bottomY + pedHM + 0.18, 0], 1.65);
      registerStripSeg(rig, segGroup, { wallId: hostWallId, elevMm: item.elevationMm + 100 });
    } else if (assetId === 'kitchen_wall_cabinet' || assetId === 'kitchen_tall_cabinet' || (!hasKitchenWallCab && (assetId === 'kitchen_base_cabinet' || assetId === 'kitchen_sink_cabinet'))) {
      const rig = ensureArchStripRig('strip_cabinet_under', 'cabinet_under', 3200), segGroup = makeItemStripSeg(item);
      const isWallCab = assetId === 'kitchen_wall_cabinet', isTall = assetId === 'kitchen_tall_cabinet';
      const barY = isWallCab ? bottomY + 0.012 : isTall ? bottomY + Math.min(hM - 0.36, hM * 0.7) - 0.013 : topY + 0.48;
      const barZ = isWallCab ? backZ + Math.min(Math.max(0.12, dM - 0.02) - 0.028, Math.max(0.046, (dM - 0.02) * 0.36)) : isTall ? frontZ - 0.022 : backZ + 0.02;
      addLinearBar(segGroup, rig, Math.max(0.18, wM - 0.048), [0, barY, barZ], { washDir: 'down', washDepthM: isTall ? 0.36 : 0.52, bloomWidthM: 0.09, hitPadM: 0.12, embeddedGeometry: isWallCab || isTall });
      if (isWallCab) addStripAccentLight(segGroup, rig, [0, barY - 0.16, barZ + 0.18], 2.0);
      registerStripSeg(rig, segGroup, { wallId: hostWallId, elevMm: item.elevationMm + Math.round(barY * 1000) });
    } else if (assetId === 'entry_cabinet') {
      const rig = ensureArchStripRig('strip_cabinet_under', 'cabinet_under', 3200), segGroup = makeItemStripSeg(item);
      const kickHM = clamp(hM * 0.055, 0.095, 0.145), nicheBot = clamp(hM * (950 / 2400), kickHM + 0.35, hM * 0.48);
      const nicheTop = clamp(hM * (1350 / 2400), nicheBot + 0.24, hM - 0.38), kickDM = Math.max(0.08, dM * 0.62);
      addLinearBar(segGroup, rig, Math.max(0.2, wM - 0.072), [0, bottomY + nicheTop - 0.026, backZ + 0.02 + (dM - 0.02) * 0.38], { washDir: 'down', washDepthM: 0.38, bloomWidthM: 0.09, hitPadM: 0.13, embeddedGeometry: true });
      addLinearBar(segGroup, rig, Math.max(0.2, wM - 0.064), [0, bottomY + kickHM - 0.004, backZ + kickDM + (dM - kickDM) * 0.48], { washDir: 'floor_out', washDepthM: 0.38, bloomWidthM: 0.085, hitPadM: 0.12, embeddedGeometry: true });
      addStripAccentLight(segGroup, rig, [0, bottomY + (nicheBot + nicheTop) * 0.5, frontZ + 0.16], 2.0);
      registerStripSeg(rig, segGroup, { wallId: hostWallId, elevMm: item.elevationMm + 80 });
    } else if (assetId === 'mirror_cabinet') {
      const rig = ensureArchStripRig('strip_cabinet_under', 'cabinet_under', 3200), segGroup = makeItemStripSeg(item);
      const boxDM = Math.max(0.06, dM - 0.02);
      addLinearBar(segGroup, rig, Math.max(0.18, wM - 0.028), [0, topY - 0.005, backZ + 0.016], { washDir: 'up', washDepthM: 0.32, bloomWidthM: 0.085, hitPadM: 0.1, embeddedGeometry: true });
      addLinearBar(segGroup, rig, Math.max(0.18, wM - 0.028), [0, bottomY + 0.012, backZ + Math.min(0.044, boxDM * 0.42)], { washDir: 'down', washDepthM: 0.36, bloomWidthM: 0.085, hitPadM: 0.1, embeddedGeometry: true });
      registerStripSeg(rig, segGroup, { wallId: hostWallId, elevMm: item.elevationMm });
    }
  }

  // 12.3 Eevee 点位线性/折线暗藏灯带 (strip_point_*)
  for (const stripGroup of groupLightStripItems(compiled.resolvedItems)) {
    const rig = ensureArchStripRig(stripGroup.stripId, 'ceiling_cove', 3000);
    const longestItem = stripGroup.items.reduce((best, cur) => (cur.size.width > best.size.width ? cur : best), stripGroup.items[0]);
    for (const segItem of stripGroup.items) {
      const segGroup = makeItemStripSeg(segItem);
      segGroup.position.y -= mm(segItem.size.height) * 0.72;
      addLinearBar(segGroup, rig, mm(segItem.size.width), [0, 0, 0], { washDir: 'down', washDepthM: 0.62, bloomWidthM: 0.095, embeddedGeometry: true, exactLength: true, skipHitBox: true });
      if (segItem === longestItem && segItem.size.width >= 900) addStripAccentLight(segGroup, rig, [0, -0.24, 0], 1.85);
      registerStripSeg(rig, segGroup, { elevMm: segItem.elevationMm }, false);
      segGroup.userData.roomId = segItem.spec.roomId;
      segGroup.userData.spanLenMm = segItem.size.width;
      if (stripGroup.eeveePointId) segGroup.userData.eeveePointId = stripGroup.eeveePointId;
    }
  }

  // 13. 无主灯照明系统层 (fx_no_main_lighting) + 建筑洗墙小山丘层 (fx_wall_scallops)
  const noMainLightingGroup = new THREE.Group();
  noMainLightingGroup.name = 'fx_no_main_lighting';
  noMainLightingGroup.visible = false;

  const wallScallopsGroup = new THREE.Group();
  wallScallopsGroup.name = 'fx_wall_scallops';
  wallScallopsGroup.visible = false;

  const noMainLightRigs = new Map<string, NoMainRoomRig>();
  const effectivePoolTex = spotPoolTex ?? radialGlowTex;
  const scallopSrcMat = wallScallopTex ? fxBasicMat(0xffd79e, 0, { map: wallScallopTex, blending: THREE.AdditiveBlending, side: THREE.FrontSide, poly: -3 }) : null;
  const trackRailMat = fxStdMat(0x3b4048, 0.48, 0.32, { transparent: true, opacity: 0.3, depthWrite: false });
  const downlightTrimMat = fxStdMat(0xb8bcc4, 0.56, 0.1, { transparent: true, opacity: 0.28, depthWrite: false });
  const downlightBaffleMat = fxStdMat(0x2c3038, 0.62, 0.2, { transparent: true, opacity: 0.26, depthWrite: false });

  const downlightBezelGeo = trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 0.005, 10));
  const downlightCupGeo = trackGeo(new THREE.CylinderGeometry(0.016, 0.013, 0.01, 8));
  const downlightLensGeo = trackGeo(new THREE.CircleGeometry(0.013, 8));
  downlightLensGeo.rotateX(Math.PI / 2);
  const trackHeadBodyGeo = trackGeo(new THREE.CylinderGeometry(0.012, 0.014, 0.038, 8));
  const trackHeadStemGeo = trackGeo(new THREE.BoxGeometry(0.009, 0.012, 0.014));
  const downlightHitGeo = trackGeo(new THREE.BoxGeometry(0.22, 0.1, 0.22));

  for (const rm of compiled.roomMetrics) {
    const roomSpec = roomMap.get(rm.id);
    if (!roomSpec || isSwimmingPoolRoom(roomSpec)) continue;
    const { minX: rMinX, maxX: rMaxX, minY: rMinY, maxY: rMaxY } = computePolygonBounds2D(roomSpec.polygon);
    const spanXmm = Math.max(800, rMaxX - rMinX), spanYmm = Math.max(800, rMaxY - rMinY);
    const ceilY = mm(rm.ceilingHeightMm) - 0.016, floorY = mm(roomSpec.floorElevationMm ?? 0) + 0.022;

    const roomGrp = makeSmartGroup(`no_main_${rm.id}`, 'no_main_light', rm.id);
    noMainLightingGroup.add(roomGrp);

    const lensMat = fxStdMat(0xf7f2e8, 0.32, 0.04, { emissive: new THREE.Color(0xffdfa8), emissiveIntensity: 0, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide });
    const slotMat = fxStdMat(0xe6e0d4, 0.42, 0.05, { emissive: new THREE.Color(0xffdfa8), emissiveIntensity: 0, transparent: true, opacity: 0.12, depthWrite: false });
    // Issue #733: Eliminate foggy mid-air laser cone meshes (beamMat = null, beamMeshes = []) — real anti-glare recessed cups emit no foggy stage cones in clean indoor air.
    const beamMat: THREE.MeshBasicMaterial | null = null;
    const spotPoolMat = effectivePoolTex ? fxBasicMat(0xffd79e, 0, { map: effectivePoolTex, blending: THREE.AdditiveBlending, poly: -4 }) : null;
    const beamMeshes: THREE.Mesh[] = [], poolMeshes: THREE.Mesh[] = [], scallopEntries: WallScallopEntryLike[] = [];

    const addFloorFocalPool = (
      beamKind: 'downlight' | 'spotlight',
      poolPos: [number, number, number],
      poolRadiusM: number
    ) => {
      if (spotPoolMat) {
        // Tighter, restrained focal diameter avoids adjacent pools stacking into fried-egg white blotches
        const visualRadiusM = poolRadiusM * 0.84;
        poolMeshes.push(fxMesh(roomGrp, new THREE.PlaneGeometry(visualRadiusM * 2, visualRadiusM * 2), spotPoolMat, 4, poolPos, {
          rotX: -Math.PI / 2, skipRaycast: true, visible: false, userData: { poolKind: beamKind, poolRadiusM },
        }));
      }
    };

    const addDownlight = (xMm: number, yMm: number) => {
      if (roomSpec.polygon.length >= 3 && !isPointInPolygon2D(xMm, yMm, roomSpec.polygon)) return;
      const x = mm(xMm), z = mm(yMm), dropH = Math.max(1.1, ceilY - floorY - 0.12);
      const topR = DOWNLIGHT_BEAM_SPEC.apertureTopRadiusM;
      const beamRadiusM = clamp(topR + Math.tan(DOWNLIGHT_BEAM_SPEC.halfAngleRad) * dropH, 0.34, 0.64);
      const poolRadiusM = beamRadiusM * DOWNLIGHT_BEAM_SPEC.poolRadiusFactor;
      const unit = new THREE.Group();
      unit.position.set(x, ceilY, z);
      unit.rotation.set(DOWNLIGHT_BEAM_SPEC.tiltRad, 0, 0);
      unit.userData = { fixtureKind: 'downlight', beamKind: 'downlight', tiltRad: DOWNLIGHT_BEAM_SPEC.tiltRad, halfAngleRad: DOWNLIGHT_BEAM_SPEC.halfAngleRad, penumbra: DOWNLIGHT_BEAM_SPEC.penumbra, beamRadiusM, poolRadiusM };
      // 方案 A：俯视开顶模式彻底隐藏浮空程序化筒灯黑杯/面环/小光芯，100% 保留暖光地面光池与墙面 IES 洗墙小山丘
      fxMesh(unit, downlightBezelGeo, downlightTrimMat, 0, undefined, { untrackGeo: true, visible: false, userData: { recessedOverviewHidden: true } });
      fxMesh(unit, downlightCupGeo, downlightBaffleMat, 0, [0, -0.0025, 0], { untrackGeo: true, visible: false, userData: { recessedOverviewHidden: true } });
      fxMesh(unit, downlightLensGeo, lensMat, 0, [0, -0.006, 0], { untrackGeo: true, visible: false, userData: { recessedOverviewHidden: true } });
      fxMesh(unit, downlightHitGeo, invisibleHitMat, 0, undefined, { untrackGeo: true });
      roomGrp.add(unit);
      addFloorFocalPool('downlight', [x, floorY, z], poolRadiusM);
    };

    const addMagneticTrack = (cxMm: number, cyMm: number, lengthMm: number, axis: 'x' | 'z', spotCount: number, poolElevM = floorY) => {
      let clampedCx = cxMm, clampedCy = cyMm, clampedLen = clamp(lengthMm, 900, 3200);
      if (roomSpec.polygon.length >= 3) {
        const clamped = clampLinearFixtureToRoomContour(cxMm, cyMm, clampedLen, axis === 'z' ? Math.PI / 2 : 0, roomSpec.polygon, { endClearanceMm: 160, minLengthMm: 450 });
        if (!clamped.inside) return;
        clampedCx = clamped.cxMm; clampedCy = clamped.cyMm; clampedLen = clamped.lengthMm;
      }
      const lenM = mm(clampedLen), trackGrp = new THREE.Group();
      trackGrp.position.set(mm(clampedCx), ceilY - 0.008, mm(clampedCy));
      if (axis === 'z') trackGrp.rotation.y = Math.PI / 2;
      fxMesh(trackGrp, new THREE.BoxGeometry(lenM, 0.01, 0.014), trackRailMat, 0);
      fxMesh(trackGrp, new THREE.BoxGeometry(Math.min(lenM * 0.34, 0.44), 0.004, 0.007), slotMat, 0, [0, -0.0055, 0]);
      fxMesh(trackGrp, new THREE.BoxGeometry(lenM + 0.08, 0.14, 0.18), invisibleHitMat, 0);

      const dropH = Math.max(0.95, ceilY - poolElevM - 0.12), topR = SPOTLIGHT_BEAM_SPEC.apertureTopRadiusM;
      const bottomR = clamp(topR + Math.tan(SPOTLIGHT_BEAM_SPEC.halfAngleRad) * dropH, 0.28, 0.54);
      const poolR = bottomR * SPOTLIGHT_BEAM_SPEC.poolRadiusFactor;
      for (let i = 0; i < spotCount; i++) {
        const localX = (spotCount === 1 ? 0 : -0.38 + (0.76 * i) / (spotCount - 1)) * lenM;
        const holder = new THREE.Group();
        holder.position.set(localX, -0.01, 0);
        fxMesh(holder, trackHeadStemGeo, trackRailMat, 0, undefined, { untrackGeo: true });
        const tilt = new THREE.Group();
        tilt.position.y = -0.018;
        tilt.rotation.x = SPOTLIGHT_BEAM_SPEC.tiltRad;
        tilt.userData = { beamKind: 'spotlight', tiltRad: SPOTLIGHT_BEAM_SPEC.tiltRad, halfAngleRad: SPOTLIGHT_BEAM_SPEC.halfAngleRad, penumbra: SPOTLIGHT_BEAM_SPEC.penumbra, beamRadiusM: bottomR, poolRadiusM: poolR };
        fxMesh(tilt, trackHeadBodyGeo, trackRailMat, 0, undefined, { untrackGeo: true });
        fxMesh(tilt, downlightLensGeo, lensMat, 0, [0, -0.0195, 0], { untrackGeo: true });
        addFloorFocalPool('spotlight', [mm(clampedCx) + (axis === 'x' ? localX : 0), poolElevM, mm(clampedCy) + (axis === 'z' ? localX : 0)], poolR);
        holder.add(tilt);
        trackGrp.add(holder);
      }
      roomGrp.add(trackGrp);
    };

    const [cxMm, cyMm] = rm.centroidMm, alongX = spanXmm >= spanYmm;
    if (rm.type === 'living' || rm.type === 'living_dining') {
      const trackLen = Math.min(2600, (alongX ? spanXmm : spanYmm) * 0.56);
      const offsetMm = Math.min(820, (alongX ? spanYmm : spanXmm) * 0.22);
      if (alongX) {
        addMagneticTrack(cxMm, cyMm - offsetMm, trackLen, 'x', 2); addMagneticTrack(cxMm, cyMm + offsetMm, trackLen, 'x', 2);
        addDownlight(cxMm - trackLen * 0.48, cyMm); addDownlight(cxMm + trackLen * 0.48, cyMm);
      } else {
        addMagneticTrack(cxMm - offsetMm, cyMm, trackLen, 'z', 2); addMagneticTrack(cxMm + offsetMm, cyMm, trackLen, 'z', 2);
        addDownlight(cxMm, cyMm - trackLen * 0.48); addDownlight(cxMm, cyMm + trackLen * 0.48);
      }
    } else if (rm.type === 'dining') {
      const diningItem = compiled.resolvedItems.find((i) => i.spec.roomId === rm.id && (i.asset.id === 'dining_table' || i.asset.id === 'island_dining_combo'));
      addMagneticTrack(diningItem ? diningItem.worldCenterMm.x : cxMm, diningItem ? diningItem.worldCenterMm.z : cyMm, 1750, diningItem && Math.abs(Math.sin(diningItem.rotationRad)) > 0.7 ? 'z' : 'x', 3, floorY);
    } else if (rm.type === 'master_bedroom' || rm.type === 'bedroom') {
      const bed = compiled.resolvedItems.find((i) => i.spec.roomId === rm.id && BED_ASSET_IDS.has(i.asset.id));
      if (bed) {
        const sinR = Math.sin(bed.rotationRad), cosR = Math.cos(bed.rotationRad), footShift = bed.size.depth * 0.52;
        addMagneticTrack(bed.xMm + sinR * footShift, bed.yMm + cosR * footShift, Math.min(2050, bed.size.width * 1.05), Math.abs(sinR) > 0.7 ? 'z' : 'x', 2);
        const sideHalf = bed.size.width * 0.44, headDepth = 360;
        addDownlight(bed.xMm + sinR * headDepth - cosR * sideHalf, bed.yMm + cosR * headDepth + sinR * sideHalf);
        addDownlight(bed.xMm + sinR * headDepth + cosR * sideHalf, bed.yMm + cosR * headDepth - sinR * sideHalf);
      } else {
        addMagneticTrack(cxMm, cyMm, Math.min(1800, spanXmm * 0.55), alongX ? 'x' : 'z', 2);
      }
    } else if (rm.type === 'study') {
      addMagneticTrack(cxMm, cyMm, Math.min(1650, (alongX ? spanXmm : spanYmm) * 0.52), alongX ? 'x' : 'z', 2);
      addDownlight(cxMm + (alongX ? 0 : 480), cyMm + (alongX ? 480 : 0));
    } else {
      const dx = Math.min(580, spanXmm * 0.24), dy = Math.min(580, spanYmm * 0.24);
      if (rm.areaSqm >= 4.2) {
        for (const sx of [-1, 1]) for (const sy of [-1, 1]) addDownlight(cxMm + sx * dx, cyMm + sy * dy);
      } else {
        addDownlight(cxMm - (alongX ? dx : 0), cyMm - (alongX ? 0 : dy));
        addDownlight(cxMm + (alongX ? dx : 0), cyMm + (alongX ? 0 : dy));
      }
    }

    noMainLightRigs.set(rm.id, {
      roomId: rm.id, group: roomGrp, lensMat, slotMat, beamMat, spotPoolMat, beamMeshes, poolMeshes, scallopEntries,
      levelTrack: createScalarEaseTrack(0, LIGHT_TRANSITION_DURATION_SEC), currentLevel: 0, currentColor: new THREE.Color(0xffdba8),
    });
  }

  // 13.5 建筑级无主灯洗墙小山丘（IES 32°/36° 抛物线圆拱洗墙光斑，自动避开门窗、电视屏幕与通顶高柜，切墙实时隐藏）
  if (scallopSrcMat) {
    const blockedByWall = new Map<string, Array<{ roomId?: string; s0: number; s1: number }>>();
    for (const item of compiled.resolvedItems) {
      if (item.spec.placement.mode !== 'wall_attach') continue;
      const isTallOrScreen = item.asset.id === 'tv_wall' || item.size.height >= 1650;
      if (!isTallOrScreen) continue;
      const wallId = item.spec.placement.wallId;
      const geo = wallGeoMap.get(wallId);
      if (!geo) continue;
      const wall = compiled.spec.walls.find((w) => w.id === wallId);
      if (!wall) continue;
      const projS = (item.worldCenterMm.x - wall.start[0]) * geo.tx + (item.worldCenterMm.z - wall.start[1]) * geo.ty;
      const halfW = item.size.width * 0.5 + 110;
      const arr = blockedByWall.get(wall.id) ?? blockedByWall.set(wall.id, []).get(wall.id)!;
      arr.push({ roomId: item.spec.roomId, s0: projS - halfW, s1: projS + halfW });
    }
    for (const wall of compiled.spec.walls) {
      if (wall.type === 'half') continue;
      const geo = wallGeoMap.get(wall.id);
      if (!geo || geo.length < 1000) continue;
      const freeSpans = computeWallFreeSpans(wall.id, geo.length, 180, 140, (_o, dim) => dim.sillHeight + dim.height > 1850);
      for (const [s0, s1] of freeSpans) {
        if (s1 - s0 < 760) continue;
        const clips = resolveWallSideRoomClips(
          geo, s0, s1, geo.thickness / 2 + 28, roomPolygonIndex, boundsCenter,
          (room) => SCALLOP_ROOM_TYPES.has(room.type),
          { endClearanceMm: 140, minLengthMm: 680, deepProbeExtraMm: 85, blockingWalls: blockingWallSegments, excludeWallId: wall.id, wallCrossingPadMm: 28 }
        );
        for (const clip of clips) {
          const rig = noMainLightRigs.get(clip.room.id);
          if (!rig) continue;
          const ceilMm = Math.min(getRoomCeilingHeightMm(clip.room, compiled), wall.height ?? Math.min(geo.height, 2680));
          const floorMm = clip.room.floorElevationMm ?? 0;
          const dropM = clamp(mm(ceilMm - floorMm) - 0.24, 1.5, 2.2);
          const centerYM = mm(ceilMm) - 0.08 - dropM * 0.5;
          const { visualThickMm, zCenterMm } = computeVisualProfile(geo);
          const side = clip.normal[0] * geo.normalRight[0] + clip.normal[1] * geo.normalRight[1];
          const surfaceOffsetMm = visualThickMm / 2 + zCenterMm * side + 14;
          const wallBlocks = (blockedByWall.get(wall.id) ?? []).filter((b) => !b.roomId || b.roomId === clip.room.id).sort((a, b) => a.s0 - b.s0);

          for (const [rs0, rs1] of clip.spans) {
            const clearSpans: Array<[number, number]> = [];
            let cur = rs0;
            for (const blk of wallBlocks) {
              if (blk.s1 <= cur || blk.s0 >= rs1) continue;
              if (blk.s0 - cur >= 680) clearSpans.push([cur, blk.s0]);
              cur = Math.max(cur, blk.s1);
            }
            if (rs1 - cur >= 680) clearSpans.push([cur, rs1]);

            for (const [a, b] of clearSpans) {
              const spanMm = b - a;
              const count = clamp(Math.round(spanMm / 950), 1, 5);
              const stepMm = spanMm / count;
              const widthM = clamp(mm(stepMm) * 1.24, 0.78, 1.18);
              const rotY = facingToRotationY(clip.normal[0], clip.normal[1]);
              for (let idx = 0; idx < count; idx++) {
                const sm = a + (idx + 0.5) * stepMm;
                const wx = mm(wall.start[0] + geo.tx * sm + clip.normal[0] * surfaceOffsetMm);
                const wz = mm(wall.start[1] + geo.ty * sm + clip.normal[1] * surfaceOffsetMm);
                const mesh = fxMesh(wallScallopsGroup, new THREE.PlaneGeometry(widthM, dropM), scallopSrcMat, 2, [wx, centerYM, wz], {
                  rotY, skipRaycast: true, visible: false, userData: { scallopWallId: wall.id, roomId: clip.room.id },
                });
                rig.scallopEntries.push({ wallId: wall.id, mesh });
              }
            }
          }
        }
      }
    }
  }

  const collectArchStaticMeshes = (segs: ArchLightStripSegment[]): THREE.Mesh[] => {
    const out: THREE.Mesh[] = [];
    for (const seg of segs) seg.group.traverse((o) => { if (o instanceof THREE.Mesh && o.material !== invisibleHitMat && !o.userData?.__tvHaloMat) out.push(o); });
    return out;
  };

  const mkVertexAdditive = (map: THREE.Texture | null, opts?: { side?: THREE.Side; poly?: number }) => {
    if (!map) return null;
    const mat = fxBasicMat(0xffffff, 1, { map, blending: THREE.AdditiveBlending, ...opts });
    mat.vertexColors = true;
    return mat;
  };
  const noMainBatcher = createNoMainLightingBatcher({
    parentGroup: noMainLightingGroup,
    scallopParentGroup: wallScallopsGroup,
    lensMat: trackMat(new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, transparent: true, opacity: 1, depthWrite: false, side: THREE.DoubleSide })),
    slotMat: trackMat(new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, transparent: true, opacity: 1, depthWrite: false })),
    beamMat: null,
    poolMat: mkVertexAdditive(effectivePoolTex, { poly: -4 }),
    scallopMat: mkVertexAdditive(wallScallopTex ?? null, { side: THREE.FrontSide, poly: -3 }),
  });
  const archStripBatcher = createArchStripLightingBatcher({
    parentGroup: archStripsGroup,
    diffuserMat: trackMat(new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true })),
    bloomMat: mkVertexAdditive(coveBloomTex, { side: THREE.DoubleSide }),
    washMat: mkVertexAdditive(linearWashTex, { side: THREE.DoubleSide, poly: -2 }),
  });

  const archStripsFullStaticBatch = createDynamicStaticBatch();
  const recessedLocators = createRecessedLightLocatorsSubsystem({ compiled, radialGlowTex });
  const stripStateById = new Map<string, SmartHomeState['lightStrips'][number]>();
  const roomStripBounce = new Map<string, RoomStripBounce>();
  const tmpColorA = new THREE.Color();
  let lastArchLightBg: boolean | null = null, lastNoMainNight: boolean | null = null, firstPersonMode = false;

  const mergeStaticMeshes = () => {
    const keepTvHalo = (m: THREE.Mesh) => Boolean(m.userData?.__tvHaloMat);
    for (const rig of archStripRigs.values()) {
      if (heroMode) {
        replaceWithMergedMeshes(collectArchStaticMeshes(rig.segments.filter((s) => !s.noMainOnly && !s.hideWhenCentralAcRoomId)), rig.group);
        for (const seg of rig.segments) {
          if (seg.noMainOnly || seg.hideWhenCentralAcRoomId) mergeGroupMeshesByMaterial(seg.group, { keepPredicate: keepTvHalo, disposeOriginals: false, onCreatedGeometry: trackGeo });
        }
      } else {
        const segBuckets = new Map<string, ArchLightStripSegment[]>();
        for (const seg of rig.segments) {
          const k = `${seg.wallId ?? '__free__'}|${Math.round(seg.elevMm / 50)}|${seg.noMainOnly ? 1 : 0}|${seg.hideWhenCentralAcRoomId ?? ''}`;
          (segBuckets.get(k) ?? segBuckets.set(k, []).get(k)!).push(seg);
        }
        for (const list of segBuckets.values()) {
          if (list.length < 2) mergeGroupMeshesByMaterial(list[0].group, { keepPredicate: keepTvHalo, disposeOriginals: false, onCreatedGeometry: trackGeo });
          else replaceWithMergedMeshes(collectArchStaticMeshes(list), list[0].group);
        }
      }
    }
    for (const rig of noMainLightRigs.values()) {
      mergeGroupMeshesByMaterial(rig.group, { keepPredicate: (m) => m.material === rig.beamMat || m.material === rig.spotPoolMat, disposeOriginals: false, onCreatedGeometry: trackGeo });
      const mergedBeams = replaceWithMergedMeshes(rig.beamMeshes, rig.group, { hideMerged: true });
      if (mergedBeams) rig.beamMeshes.splice(0, rig.beamMeshes.length, ...mergedBeams);
      const mergedPools = replaceWithMergedMeshes(rig.poolMeshes, rig.group, { hideMerged: true });
      if (mergedPools) rig.poolMeshes.splice(0, rig.poolMeshes.length, ...mergedPools);
    }
    const noMainStaticMats = new Set<THREE.Material>([trackRailMat, downlightTrimMat, downlightBaffleMat]);
    const noMainStaticMeshes = collectMeshesFromRoots(
      Array.from(noMainLightRigs.values(), (r) => r.group),
      (m) => m.userData?.recessedOverviewHidden !== true && !Array.isArray(m.material) && noMainStaticMats.has(m.material)
    );
    if (noMainStaticMeshes.length >= 2) {
      const batch = buildNonDestructiveMergedBatch(noMainStaticMeshes, noMainLightingGroup);
      for (const g of batch.createdGeometries) trackGeo(g);
      for (const m of batch.batchedSources) m.layers.set(2);
      noMainLightingGroup.add(batch.group);
    }
    noMainBatcher.build(noMainLightRigs.values());
    freezeStaticSubtree(archStripsGroup);
    freezeStaticSubtree(noMainLightingGroup);
    freezeStaticSubtree(wallScallopsGroup);
    noMainLightingGroup.matrixAutoUpdate = true;
    wallScallopsGroup.matrixAutoUpdate = true;
  };

  const resetRoomStripBounce = () => {
    for (const b of roomStripBounce.values()) { b.intensity = 0; b.color.setRGB(0, 0, 0); }
  };

  const update: ArchLightingFxSubsystem['update'] = ({
    state, dtSec, elapsedSec = 0, theme, cutWallIds, cutHeightMm, lerpSmooth, isFirstFrame, isNoMainMode, isCentralAc, roomAcStateMap, roomLightStats, cyclesLightmapBlend = 0,
    mepHighlight = false, selectedItemId = null, mepLayerVisible = true,
  }) => {
    const isNight = theme === 'night', isMist = theme === 'mist', isSunset = theme === 'sunset';
    const isLightBg = theme === 'sunny' || isMist;
    const lmBlend = clamp(cyclesLightmapBlend, 0, 1);

    if (lastArchLightBg !== isLightBg) {
      lastArchLightBg = isLightBg;
      archChannelMat.color.setHex(isLightBg ? 0xd6d2ca : 0x3c414a);
      archChannelMat.metalness = isLightBg ? 0.16 : 0.48;
      archChannelMat.roughness = isLightBg ? 0.54 : 0.42;
    }

    stripStateById.clear();
    for (const s of state.lightStrips) stripStateById.set(s.id, s);
    // Issue #778: 轻量 60fps 暖色柔和光学辉光（离家全关灯时 effectiveLevel === 0 严格零发光）
    const stripEmissiveGain = isNight ? 2.75 : isSunset ? 2.05 : isMist ? 0.78 : 0.42;
    const stripBloomGain = (isNight ? 0.44 : isSunset ? 0.32 : isMist ? 0.12 : 0.06) * (1 - lmBlend * 0.24);
    const stripWashGain = (isNight ? 0.36 : isSunset ? 0.26 : isMist ? 0.12 : 0.07) * (1 - lmBlend * 0.58);
    const stripLightGain = (isNight ? 1.32 : isSunset ? 0.66 : isMist ? 0.16 : 0.08) * (1 - lmBlend * 0.26);
    const tvHaloThemeGain = (isNight ? 0.52 : isSunset ? 0.34 : isMist ? 0.1 : 0.05) * (1 - lmBlend * 0.18);

    resetRoomStripBounce();

    for (const rig of archStripRigs.values()) {
      const st = stripStateById.get(rig.id);
      const targetLevel = st && st.on ? clamp(st.brightness / 100, 0.08, 1) : 0;
      rig.currentLevel = stepScalarEaseTrack(rig.levelTrack, targetLevel, dtSec, LIGHT_TRANSITION_DURATION_SEC, isFirstFrame);
      tmpColorA.setHex(kelvinToHex(st?.kelvin ?? 2850));
      if (isFirstFrame) rig.currentColor.copy(tmpColorA);
      else rig.currentColor.lerp(tmpColorA, lerpSmooth);

      const effectiveLevel = clamp(rig.currentLevel * (rig.zone === 'ceiling_cove' && isNoMainMode ? 1.24 : 1.05), 0, 1.3);
      rig.diffuserMat.emissive.copy(rig.currentColor);
      rig.diffuserMat.emissiveIntensity = effectiveLevel * stripEmissiveGain;
      rig.diffuserMat.color.setHex(effectiveLevel > 0.03 ? 0xfffdf8 : 0xc8c3ba);
      if (rig.bloomMat) { rig.bloomMat.color.copy(rig.currentColor); rig.bloomMat.opacity = clamp(effectiveLevel * stripBloomGain, 0, 0.92); }
      if (rig.washMat) { rig.washMat.color.copy(rig.currentColor); rig.washMat.opacity = clamp(effectiveLevel * stripWashGain, 0, 0.94); }

      let anySegVisible = false;
      for (const seg of rig.segments) {
        if ((seg.noMainOnly && !isNoMainMode) || (seg.hideWhenCentralAcRoomId && isCentralAc && roomAcStateMap.has(seg.hideWhenCentralAcRoomId))) {
          seg.group.visible = false;
          continue;
        }
        const vis = !isWallCutHidden(seg.wallId, seg.elevMm, cutWallIds, cutHeightMm);
        seg.group.visible = vis;
        if (vis) {
          anySegVisible = true;
          if (seg.tvHalos) {
            const haloOp = clamp(effectiveLevel * tvHaloThemeGain, 0, 0.56);
            for (const h of seg.tvHalos) { h.mat.color.copy(rig.currentColor); h.mat.opacity = haloOp; h.mesh.visible = haloOp > 0.005; }
          }
        }
      }

      for (const acc of rig.accentLights) {
        if (!acc.roomId || !anySegVisible || !acc.segGroup.visible || (targetLevel <= 0 && effectiveLevel <= 0.02)) continue;
        const addI = acc.baseIntensity * effectiveLevel * stripLightGain;
        if (addI <= 0.005) continue;
        let entry = roomStripBounce.get(acc.roomId);
        if (!entry) { entry = { intensity: 0, color: new THREE.Color(0, 0, 0) }; roomStripBounce.set(acc.roomId, entry); }
        entry.color.r += rig.currentColor.r * addI;
        entry.color.g += rig.currentColor.g * addI;
        entry.color.b += rig.currentColor.b * addI;
        entry.intensity += addI;
      }
      rig.group.visible = anySegVisible;
    }

    for (const b of roomStripBounce.values()) if (b.intensity > 0.001) b.color.multiplyScalar(1 / b.intensity);

    let visSegCount = 0;
    let archVisHash = 2166136261;
    let segOrd = 0;
    for (const rig of archStripRigs.values()) {
      for (const seg of rig.segments) {
        segOrd += 1;
        if (rig.group.visible && seg.group.visible) {
          visSegCount += 1;
          archVisHash = Math.imul(archVisHash ^ segOrd, 16777619);
        }
      }
    }
    const archSig = (((archVisHash >>> 0) ^ (isNoMainMode ? 0x10001 : 0) ^ (isCentralAc ? 0x20003 : 0) ^ (isLightBg ? 0x40007 : 0)) >>> 0) || 1;
    const archFullBatchActive = visSegCount > 0;
    syncDynamicStaticBatch(
      archStripsFullStaticBatch, archStripsGroup, archFullBatchActive, archSig,
      () => collectMeshesFromRoots(Array.from(archStripRigs.values(), (r) => r.group), (m, rigGrp) => {
        if (m.material !== archChannelMat) return false;
        for (let p = m.parent; p && p !== rigGrp; p = p.parent) if (!p.visible) return false;
        return true;
      })
    );
    archStripBatcher.sync(archFullBatchActive, archSig, archStripRigs.values(), {
      isNoMainMode, emissiveGain: stripEmissiveGain, bloomGain: stripBloomGain, washGain: stripWashGain,
    });

    const showNoMainCeilingVisuals = isNoMainMode && !firstPersonMode;
    noMainLightingGroup.visible = showNoMainCeilingVisuals;
    wallScallopsGroup.visible = isNoMainMode;
    if (isNoMainMode) {
      if (showNoMainCeilingVisuals && lastNoMainNight !== isNight) {
        lastNoMainNight = isNight;
        trackRailMat.color.setHex(isNight ? 0x3b4048 : 0x8b9099); trackRailMat.opacity = isNight ? 0.28 : 0.34;
        downlightTrimMat.color.setHex(isNight ? 0x9aa0a8 : 0xc6cacf); downlightTrimMat.opacity = isNight ? 0.26 : 0.34;
        downlightBaffleMat.opacity = isNight ? 0.24 : 0.3;
      }
      const lensGain = isNight ? 1.72 : isSunset ? 0.96 : isMist ? 0.38 : 0.22;
      const slotGain = isNight ? 0.56 : isSunset ? 0.34 : isMist ? 0.14 : 0.08;
      // Zero foggy mid-air beam cones (Issue #733)
      const beamGain = 0;
      // Restrained non-burnout floor pools on unbaked plans; fades completely out when Cycles Lightmap drives the floor & rugs!
      const rawPool = isNight ? 0.20 : isSunset ? 0.12 : isMist ? 0.03 : 0.012;
      const poolGain = showNoMainCeilingVisuals ? rawPool * Math.max(0, 1 - lmBlend * 1.05) : 0;
      // Architectural IES parabolic wall-wash scallops: full strength on unbaked plans (180㎡/160㎡/customer), yields cleanly to Cycles baked scallops on baked plans
      const rawScallop = isNight ? 0.56 : isSunset ? 0.34 : isMist ? 0.09 : 0.035;
      const scallopGain = rawScallop * Math.max(0, 1 - lmBlend * 0.94);

      for (const rig of noMainLightRigs.values()) {
        const stats = roomLightStats.get(rig.roomId);
        const targetLevel = stats && stats.count > 0 ? stats.sumB / stats.count / 100 : 0;
        const targetHex = stats && stats.count > 0 ? kelvinToHex(stats.sumK / stats.count) : 0xffdba8;
        rig.currentLevel = stepScalarEaseTrack(rig.levelTrack, targetLevel, dtSec, LIGHT_TRANSITION_DURATION_SEC, isFirstFrame);
        tmpColorA.setHex(targetHex);
        if (isFirstFrame) rig.currentColor.copy(tmpColorA);
        else rig.currentColor.lerp(tmpColorA, lerpSmooth);

        if (showNoMainCeilingVisuals) {
          rig.lensMat.emissive.copy(rig.currentColor);
          rig.lensMat.emissiveIntensity = rig.currentLevel * lensGain;
          rig.lensMat.color.setHex(rig.currentLevel > 0.03 ? 0xfff8ea : 0x62666e);
          rig.lensMat.opacity = 0.24 + rig.currentLevel * 0.44;
          rig.slotMat.emissive.copy(rig.currentColor);
          rig.slotMat.emissiveIntensity = rig.currentLevel * slotGain;
          rig.slotMat.opacity = 0.08 + rig.currentLevel * 0.22;

          for (const bm of rig.beamMeshes) bm.visible = false;
          const poolOp = rig.currentLevel * poolGain;
          if (rig.spotPoolMat) { rig.spotPoolMat.color.copy(rig.currentColor); rig.spotPoolMat.opacity = poolOp; }
          for (const pm of rig.poolMeshes) pm.visible = poolOp > 0.004;
        }
      }
      noMainBatcher.sync(
        noMainLightRigs.values(),
        { lens: lensGain, slot: slotGain, beam: beamGain, pool: poolGain, scallop: scallopGain },
        cutWallIds,
        showNoMainCeilingVisuals
      );
    }

    recessedLocators.update({
      elapsedSec, theme, firstPersonMode, mepHighlight, selectedItemId, mepLayerVisible,
    });
  };

  const pushInteractivePickables = (out: THREE.Object3D[]) => {
    for (const rig of archStripRigs.values()) if (rig.group.visible) out.push(rig.group);
    if (noMainLightingGroup.visible) for (const rig of noMainLightRigs.values()) if (rig.group.visible) out.push(rig.group);
  };

  const getDeviceObject = (kind: SmartInteractiveKind, entityId: string, segmentName?: string): THREE.Object3D | null => {
    if (kind === 'light_strip') {
      const rig = archStripRigs.get(entityId);
      if (!rig) return null;
      return (segmentName && rig.segments.find((s) => s.group.name === segmentName)?.group) || rig.group;
    }
    return kind === 'no_main_light' ? (noMainLightRigs.get(entityId)?.group ?? null) : null;
  };

  const dispose = () => {
    clearDynamicStaticBatch(archStripsFullStaticBatch, archStripsGroup);
    archStripBatcher.dispose(); noMainBatcher.dispose(); recessedLocators.dispose();
    archStripRigs.clear(); noMainLightRigs.clear(); stripStateById.clear();
    archStripsGroup.clear(); accentLightsGroup.clear(); noMainLightingGroup.clear(); wallScallopsGroup.clear();
  };

  return {
    archStripsGroup, accentLightsGroup, noMainLightingGroup, wallScallopsGroup,
    recessedLocatorsGroup: recessedLocators.root,
    setFirstPersonMode: (active: boolean) => { firstPersonMode = active; },
    mergeStaticMeshes,
    getRoomStripBounce: (roomId: string) => roomStripBounce.get(roomId),
    update, pushInteractivePickables, getDeviceObject, dispose,
  };
}
