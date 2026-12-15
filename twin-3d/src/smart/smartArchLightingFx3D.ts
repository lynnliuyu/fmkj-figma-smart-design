import * as THREE from 'three';
import { clamp, mm } from '../core/geometryUtils';
import {
  createArchStripLightingBatcher,
  createNoMainLightingBatcher,
} from '../core/archLightingBatch';
import { buildNonDestructiveMergedBatch, mergeGroupMeshesByMaterial } from '../core/meshMerge';
import { facingToRotationY, type WallGeometryInfo } from '../core/placementSolver';
import { isSwimmingPoolRoom } from '../core/poolWaterBuilder';
import { computeVisualProfile } from '../core/wallBuilder';
import { groupLightStripItems } from '../eevee/polylineStripCompiler';
import type { CompiledFloorPlan, ResolvedItem, RoomSpec, RoomType, StudioTheme, Vec2Mm } from '../core/types';
import { softenBeamSilhouette } from './fxTextures';
import {
  buildRoomPolygonIndex,
  clampLinearFixtureToRoomContour,
  computePolygonBounds2D,
  fitCoveInset,
  isPointInPolygon2D,
  resolveWallSideRoomClips,
  type BlockingWallSegment,
} from './roomContourClamp';
import { kelvinToHex } from './smartHomeEngine';
import type { SmartHomeState, SmartLightStripZone } from './smartHomeTypes';
import {
  clearDynamicStaticBatch,
  collectMeshesFromRoots,
  createDynamicStaticBatch,
  createScalarEaseTrack,
  DOWNLIGHT_BEAM_SPEC,
  isWallCutHidden,
  LIGHT_TRANSITION_DURATION_SEC,
  SPOTLIGHT_BEAM_SPEC,
  stepScalarEaseTrack,
  syncDynamicStaticBatch,
  getRoomCeilingHeightMm,
  type ScalarEaseTrack,
  type SmartFxBuilders,
  type SmartInteractiveKind,
} from './smartFxShared';

interface TvHaloRef {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
}

interface ArchLightStripSegment {
  group: THREE.Group;
  wallId?: string;
  elevMm: number;
  noMainOnly?: boolean;
  hideWhenCentralAcRoomId?: string;
  tvHalos?: TvHaloRef[];
}

interface ArchLightStripAccentLight {
  light: THREE.PointLight;
  baseIntensity: number;
  segGroup: THREE.Group;
}

interface ArchLightStripRig {
  id: string;
  zone: SmartLightStripZone;
  group: THREE.Group;
  diffuserMat: THREE.MeshStandardMaterial;
  bloomMat: THREE.MeshBasicMaterial | null;
  washMat: THREE.MeshBasicMaterial | null;
  segments: ArchLightStripSegment[];
  accentLights: ArchLightStripAccentLight[];
  levelTrack: ScalarEaseTrack;
  currentLevel: number;
  currentColor: THREE.Color;
}

interface NoMainRoomRig {
  roomId: string;
  group: THREE.Group;
  lensMat: THREE.MeshStandardMaterial;
  slotMat: THREE.MeshStandardMaterial;
  beamMat: THREE.MeshBasicMaterial | null;
  spotPoolMat: THREE.MeshBasicMaterial | null;
  beamMeshes: THREE.Mesh[];
  poolMeshes: THREE.Mesh[];
  levelTrack: ScalarEaseTrack;
  currentLevel: number;
  currentColor: THREE.Color;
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
  downlightBeamTex: THREE.Texture | null;
}

export interface ArchLightingFxSubsystem {
  archStripsGroup: THREE.Group;
  accentLightsGroup: THREE.Group;
  noMainLightingGroup: THREE.Group;
  setFirstPersonMode: (active: boolean) => void;
  mergeStaticMeshes: () => void;
  update: (params: {
    state: SmartHomeState;
    dtSec: number;
    theme: StudioTheme;
    cutWallIds: Set<string>;
    cutHeightMm: number;
    lerpSmooth: number;
    isFirstFrame: boolean;
    isNoMainMode: boolean;
    isCentralAc: boolean;
    roomAcStateMap: Map<string, SmartHomeState['acs'][number]>;
    roomLightStats: Map<string, { count: number; sumB: number; sumK: number }>;
  }) => void;
  pushInteractivePickables: (out: THREE.Object3D[]) => void;
  getDeviceObject: (kind: SmartInteractiveKind, entityId: string, segmentName?: string) => THREE.Object3D | null;
  dispose: () => void;
}

export function createArchLightingFxSubsystem(deps: ArchLightingFxSubsystemDeps): ArchLightingFxSubsystem {
  const {
    compiled,
    heroMode,
    builders,
    wallGeoMap,
    roomMap,
    roomPolygonIndex,
    blockingWallSegments,
    boundsCenter,
    centralAcBlockedByWall,
    radialGlowTex,
    linearWashTex,
    coveBloomTex,
    downlightBeamTex,
  } = deps;
  const {
    trackGeo,
    trackMat,
    fxBasicMat,
    fxStdMat,
    invisibleHitMat,
    makeSmartGroup,
    fxMesh,
    computeWallFreeSpans,
    replaceWithMergedMeshes,
  } = builders;

  // =========================================================================
  // 12. 建筑级暗藏线性灯带层 (fx_arch_light_strips)
  // =========================================================================
  const archStripsGroup = new THREE.Group();
  archStripsGroup.name = 'fx_arch_light_strips';
  const accentLightsGroup = new THREE.Group();
  accentLightsGroup.name = 'fx_arch_accent_lights';

  const archStripRigs = new Map<string, ArchLightStripRig>();
  const archChannelMat = trackMat(new THREE.MeshStandardMaterial({ color: 0x353941, roughness: 0.42, metalness: 0.58 }));

  const ensureArchStripRig = (id: string, zone: SmartLightStripZone, defaultKelvin: number): ArchLightStripRig => {
    const existing = archStripRigs.get(id);
    if (existing) return existing;
    const grp = makeSmartGroup(`fx_${id}`, 'light_strip', id);
    archStripsGroup.add(grp);
    const initHex = kelvinToHex(defaultKelvin);
    const diffuserMat = fxStdMat(0xfcf9f2, 0.24, 0.04, { emissive: new THREE.Color(initHex), emissiveIntensity: 0 });
    const bloomMat = coveBloomTex ? fxBasicMat(initHex, 0, { map: coveBloomTex, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }) : null;
    const washMat = linearWashTex ? fxBasicMat(initHex, 0, { map: linearWashTex, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, poly: -2 }) : null;
    const rig: ArchLightStripRig = {
      id, zone, group: grp, diffuserMat, bloomMat, washMat, segments: [], accentLights: [],
      levelTrack: createScalarEaseTrack(0, LIGHT_TRANSITION_DURATION_SEC), currentLevel: 0, currentColor: new THREE.Color(initHex),
    };
    archStripRigs.set(id, rig);
    return rig;
  };

  const addStripAccentLight = (
    parent: THREE.Group,
    rig: ArchLightStripRig,
    pos: [number, number, number],
    baseIntensity: number,
    distance = 3.2,
    decay = 1.75
  ): void => {
    if (heroMode) return;
    parent.updateMatrix();
    const worldPos = new THREE.Vector3(pos[0], pos[1], pos[2]).applyMatrix4(parent.matrix);
    const pt = new THREE.PointLight(rig.currentColor.getHex(), 0, distance, decay);
    pt.castShadow = false;
    pt.position.copy(worldPos);
    pt.visible = false;
    accentLightsGroup.add(pt);
    rig.accentLights.push({ light: pt, baseIntensity, segGroup: parent });
  };

  const addLinearBar = (
    parent: THREE.Group,
    rig: ArchLightStripRig,
    lenM: number,
    pos: [number, number, number],
    opts?: {
      vertical?: boolean;
      rotY?: number;
      washDir?: 'down' | 'up' | 'floor_out' | 'back_halo';
      washDepthM?: number;
      bloomWidthM?: number;
      hitPadM?: number;
      embeddedGeometry?: boolean;
      exactLength?: boolean;
      skipHitBox?: boolean;
    }
  ): void => {
    if (lenM < 0.12) return;
    const segHolder = new THREE.Group();
    segHolder.position.set(pos[0], pos[1], pos[2]);
    if (opts?.rotY) segHolder.rotation.y = opts.rotY;

    const isVert = Boolean(opts?.vertical);
    if (!opts?.embeddedGeometry) {
      fxMesh(segHolder, isVert ? new THREE.BoxGeometry(0.018, lenM, 0.016) : new THREE.BoxGeometry(lenM, 0.016, 0.018), archChannelMat, 0);
      fxMesh(segHolder, isVert ? new THREE.BoxGeometry(0.014, Math.max(0.1, lenM - 0.01), 0.013) : new THREE.BoxGeometry(Math.max(0.1, lenM - 0.01), 0.014, 0.013), rig.diffuserMat, 0, [0, 0, 0.005]);
    }
    if (rig.bloomMat) {
      const bloomLen = opts?.exactLength || opts?.embeddedGeometry ? lenM : lenM + 0.04;
      const bloomGeo = trackGeo(new THREE.PlaneGeometry(bloomLen, opts?.bloomWidthM ?? (opts?.embeddedGeometry ? 0.095 : 0.115)));
      const bz = opts?.embeddedGeometry ? 0.004 : 0.013;
      fxMesh(segHolder, bloomGeo, rig.bloomMat, 3, [0, 0, bz], { rotZ: isVert ? Math.PI / 2 : 0, skipRaycast: true, untrackGeo: true });
      if (!isVert && !opts?.exactLength) fxMesh(segHolder, bloomGeo, rig.bloomMat, 3, [0, 0, bz], { rotX: Math.PI / 2, skipRaycast: true, untrackGeo: true });
    }
    if (!opts?.skipHitBox) {
      const hitPad = opts?.hitPadM ?? 0.11;
      fxMesh(segHolder, isVert ? new THREE.BoxGeometry(hitPad, lenM + 0.04, hitPad) : new THREE.BoxGeometry(lenM + 0.04, hitPad, hitPad), invisibleHitMat, 0);
    }
    if (rig.washMat && opts?.washDir) {
      const washDepth = opts.washDepthM ?? 0.48;
      const wDir = opts.washDir;
      const wPos: [number, number, number] =
        wDir === 'down' ? [0, -washDepth * 0.5 - 0.004, opts?.exactLength ? 0 : 0.011]
          : wDir === 'up' ? [0, washDepth * 0.5 + 0.004, 0.011]
            : wDir === 'floor_out' ? [0, -0.022, washDepth * 0.5]
              : [0, 0, -0.006];
      const washLen = opts?.exactLength ? lenM : Math.min(lenM * 1.06, lenM + 0.14);
      fxMesh(segHolder, new THREE.PlaneGeometry(washLen, washDepth), rig.washMat, 2, wPos, {
        rotX: wDir === 'floor_out' ? -Math.PI / 2 : 0,
        rotZ: wDir === 'up' ? Math.PI : wDir === 'back_halo' && isVert ? Math.PI / 2 : 0,
        skipRaycast: true,
      });
    }
    parent.add(segHolder);
  };

  const registerStripSeg = (
    rig: ArchLightStripRig,
    segGroup: THREE.Group,
    meta: Omit<ArchLightStripSegment, 'group'>,
    tagSegment = true
  ) => {
    rig.group.add(segGroup);
    if (tagSegment) {
      segGroup.name = `${rig.id}_seg_${rig.segments.length}`;
      segGroup.userData = {
        selectableType: 'smart_device',
        deviceKind: 'light_strip' as SmartInteractiveKind,
        entityId: rig.id,
        segmentName: segGroup.name,
      };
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
  const covePrimaryRoomTypes = new Set<RoomType>(['living', 'living_dining', 'dining', 'master_bedroom']);
  const coveNoMainExtraRoomTypes = new Set<RoomType>(['bedroom', 'study', 'entry']);

  for (const wall of compiled.spec.walls) {
    // 电视背景独立通顶隔墙不加顶沿黑槽条，保持整面莱姆石背景墙干净纯粹且节省 Draw Call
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
        (room) => covePrimaryRoomTypes.has(room.type) || coveNoMainExtraRoomTypes.has(room.type),
        {
          endClearanceMm: 140,
          minLengthMm: 480,
          deepProbeExtraMm: 85,
          blockingWalls: blockingWallSegments,
          excludeWallId: wall.id,
          wallCrossingPadMm: 28,
        }
      );

      for (const clip of clippedRooms) {
        const { room, normal, spans: roomSpans } = clip;
        const isPrimary = covePrimaryRoomTypes.has(room.type);
        const ceilMm = getRoomCeilingHeightMm(room, compiled);
        const coveYmm = Math.min(ceilMm - 150, (wall.height ?? Math.min(geo.height, 2680)) - 90);
        const { visualThickMm, zCenterMm } = computeVisualProfile(geo);
        const side = normal[0] * geo.normalRight[0] + normal[1] * geo.normalRight[1];
        const channelOffset = fitCoveInset(geo, clip, visualThickMm / 2 + zCenterMm * side + 4, insetOutMm, blockingWallSegments);

        for (const [rs0, rs1] of roomSpans) {
          const acBlocks = (centralAcBlockedByWall.get(wall.id) ?? []).filter(
            (b) => b.roomId === room.id && b.s1 > rs0 && b.s0 < rs1
          );
          const subSpans: Array<{ a: number; b: number; hideWhenCentralAc: boolean }> = [];
          if (acBlocks.length === 0) {
            subSpans.push({ a: rs0, b: rs1, hideWhenCentralAc: false });
          } else {
            const sortedBlocks = [...acBlocks].sort((x, y) => x.s0 - y.s0);
            let cursorS = rs0;
            for (const blk of sortedBlocks) {
              const ov0 = Math.max(cursorS, blk.s0);
              const ov1 = Math.min(rs1, blk.s1);
              if (ov0 - cursorS >= 420) subSpans.push({ a: cursorS, b: ov0, hideWhenCentralAc: false });
              if (ov1 - ov0 >= 300) subSpans.push({ a: ov0, b: ov1, hideWhenCentralAc: true });
              cursorS = Math.max(cursorS, ov1);
            }
            if (rs1 - cursorS >= 420) subSpans.push({ a: cursorS, b: rs1, hideWhenCentralAc: false });
          }

          for (const sub of subSpans) {
            const subLen = sub.b - sub.a;
            const subMidS = (sub.a + sub.b) / 2;
            const cx = wall.start[0] + geo.tx * subMidS + normal[0] * channelOffset;
            const cz = wall.start[1] + geo.ty * subMidS + normal[1] * channelOffset;
            const segGroup = new THREE.Group();
            segGroup.position.set(mm(cx), mm(coveYmm), mm(cz));
            segGroup.rotation.y = facingToRotationY(normal[0], normal[1]);

            fxMesh(segGroup, new THREE.BoxGeometry(mm(subLen), 0.009, 0.006), archChannelMat, 0, [0, 0.012, 0.001]);
            addLinearBar(segGroup, coveRig, mm(subLen), [0, 0, 0], {
              washDir: 'down', washDepthM: 1.06, bloomWidthM: 0.24, embeddedGeometry: true, exactLength: true, hitPadM: 0.14,
            });
            if (isPrimary && subLen >= 1350 && !sub.hideWhenCentralAc) {
              addStripAccentLight(segGroup, coveRig, [0, -0.22, 0.32], 2.1, 4.0, 1.75);
            }

            registerStripSeg(coveRig, segGroup, {
              wallId: wall.id, elevMm: coveYmm, noMainOnly: !isPrimary,
              hideWhenCentralAcRoomId: sub.hideWhenCentralAc ? room.id : undefined,
            });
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
      const segGroup = makeItemStripSeg(item);
      const centerY = (bottomY + topY) / 2;
      fxMesh(segGroup, new THREE.BoxGeometry(wM + 0.16, hM + 0.16, 0.012), invisibleHitMat, 0, [0, centerY, backZ]);
      addStripAccentLight(segGroup, rig, [0, centerY, backZ + 0.32], 2.25, 3.6, 1.75);
      let tvHalos: TvHaloRef[] | undefined;
      if (radialGlowTex && rig.washMat) {
        const haloMat = fxBasicMat(rig.currentColor.getHex(), 0, { map: radialGlowTex, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
        const haloMesh = fxMesh(segGroup, new THREE.PlaneGeometry(wM * 2.05, hM * 2.34), haloMat, 2, [0, centerY, backZ + 0.008], { skipRaycast: true });
        haloMesh.userData.__tvHaloMat = haloMat;
        tvHalos = [{ mesh: haloMesh, mat: haloMat }];
      }
      registerStripSeg(rig, segGroup, { wallId: hostWallId, elevMm: item.elevationMm, tvHalos }, false);
    } else if (assetId === 'tv_console') {
      const rig = ensureArchStripRig('strip_tv_backdrop', 'tv_backdrop', 3000);
      const segGroup = makeItemStripSeg(item);
      const legHM = clamp(hM * 0.27, 0.06, 0.13);
      const topTM = clamp(Math.max(0.14, hM - legHM) * 0.075, 0.016, 0.024);
      const centerWM = clamp(Math.max(0.2, wM - 0.04) * 0.34, 0.24, 0.76);
      addLinearBar(segGroup, rig, Math.max(0.18, centerWM - 0.044), [0, topY - topTM - 0.005, backZ + dM * 0.44], { washDir: 'down', washDepthM: 0.18, bloomWidthM: 0.07, hitPadM: 0.1, embeddedGeometry: true });
      addLinearBar(segGroup, rig, Math.max(0.24, wM - 0.1), [0, bottomY + legHM - 0.006, frontZ - 0.046], { washDir: 'floor_out', washDepthM: 0.48, bloomWidthM: 0.095, hitPadM: 0.12, embeddedGeometry: true });
      registerStripSeg(rig, segGroup, { wallId: hostWallId, elevMm: item.elevationMm + 45 });
    } else if (assetId === 'bed_double' || assetId === 'bed_single' || assetId === 'bed_master_king' || assetId === 'bed_guest_minimal') {
      const rig = ensureArchStripRig('strip_bed_headboard', 'bed_headboard', 2800);
      const segGroup = makeItemStripSeg(item);
      const legHM = assetId === 'bed_single' ? clamp(hM * 0.078, 0.062, 0.085) : clamp(hM * 0.058, 0.048, 0.066);
      const headboardDM = clamp(dM * 0.082, 0.125, 0.175);
      const frameDM = dM - headboardDM + 0.016;
      const frameCenterZ = backZ + headboardDM - 0.016 + frameDM * 0.5;
      const headStripY = topY - 0.018;
      const underLedY = Math.max(0.022, legHM - 0.01);
      addLinearBar(segGroup, rig, Math.max(0.36, wM - 0.16), [0, headStripY, backZ + 0.012], { washDir: 'up', washDepthM: 0.62, bloomWidthM: 0.115, hitPadM: 0.14, embeddedGeometry: true });
      // 调柔床头泛光并略微前移，防止胡桃木格栅过曝；同步强化主卧 2700K 床底环绕地洗与微光落池
      addStripAccentLight(segGroup, rig, [0, headStripY + 0.22, backZ + 0.44], 1.45, 3.1, 1.85);
      const isMasterBed = assetId === 'bed_master_king';
      addLinearBar(segGroup, rig, Math.max(0.32, wM - 0.14), [0, underLedY, frontZ - 0.052], {
        washDir: 'floor_out',
        washDepthM: isMasterBed ? 0.52 : 0.36,
        bloomWidthM: isMasterBed ? 0.12 : 0.088,
        hitPadM: 0.09,
        embeddedGeometry: true,
      });
      for (const s of [-1, 1] as const) {
        addLinearBar(segGroup, rig, Math.max(0.42, frameDM - 0.16), [s * (wM * 0.5 - 0.052), underLedY, frameCenterZ], {
          rotY: s * (Math.PI / 2),
          washDir: 'floor_out',
          washDepthM: isMasterBed ? 0.46 : 0.32,
          bloomWidthM: isMasterBed ? 0.11 : 0.082,
          hitPadM: 0.09,
          embeddedGeometry: true,
        });
      }
      if (isMasterBed) {
        addStripAccentLight(segGroup, rig, [0, 0.16, frontZ + 0.22], 1.15, 2.8, 1.75);
      }
      registerStripSeg(rig, segGroup, { wallId: hostWallId, elevMm: item.elevationMm + 100 });
    } else if (assetId === 'wardrobe' || assetId === 'bookshelf') {
      if (assetId !== 'bookshelf' && item.spec.params?.showcase !== true) continue;
      const rig = ensureArchStripRig('strip_cabinet_under', 'cabinet_under', 3200);
      const segGroup = makeItemStripSeg(item);
      if (assetId === 'wardrobe') {
        const toeHM = Math.min(0.08, hM * 0.045), sideTM = 0.018;
        const doorCount = Math.max(2, Math.round(item.size.width / 500));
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
        addStripAccentLight(segGroup, rig, [scCenterX, bottomY + hM * 0.54, backZ + 0.02 + innerDM * 0.55], 2.6, 2.9, 1.75);
      } else {
        const innerW = Math.max(0.32, wM - 0.076), ledZ = backZ + 0.012 + (dM - 0.012) * 0.34;
        for (const frac of [0.42, 0.62, 0.82, 0.96]) {
          addLinearBar(segGroup, rig, innerW, [0, bottomY + hM * frac, ledZ], { washDir: 'down', washDepthM: 0.32, bloomWidthM: 0.075, hitPadM: 0.12, embeddedGeometry: true });
        }
        addStripAccentLight(segGroup, rig, [0, bottomY + hM * 0.55, frontZ + 0.16], 1.7, 2.4, 1.85);
      }
      registerStripSeg(rig, segGroup, { wallId: hostWallId, elevMm: item.elevationMm + 300 });
    } else if (assetId === 'wardrobe_l_corner') {
      if (item.spec.params?.showcase !== true) continue;
      const rig = ensureArchStripRig('strip_cabinet_under', 'cabinet_under', 3200);
      const segGroup = makeItemStripSeg(item);
      const wingSide = item.spec.params?.wingSide === 'right' ? 'right' : 'left';
      const sideSign = wingSide === 'left' ? -1 : 1;
      const armDM = Math.min(0.6, wM * 0.55, dM * 0.55);
      const toeHM = Math.min(0.08, hM * 0.045), spanHM = hM - toeHM - 0.018;
      const backStart = wingSide === 'left' ? -wM * 0.5 + armDM + 0.024 : -wM * 0.5 + 0.02;
      const backEnd = wingSide === 'left' ? wM * 0.5 - 0.02 : wM * 0.5 - armDM - 0.024;
      if (backEnd - backStart > 0.22) {
        const bx = (backStart + backEnd) * 0.5;
        const bz = backZ + 0.02 + Math.max(0.06, (armDM - 0.044) * 0.34);
        for (const frac of [0.54, 0.78]) {
          addLinearBar(segGroup, rig, Math.max(0.18, backEnd - backStart - 0.03), [bx, bottomY + toeHM + spanHM * frac - 0.01, bz], { washDir: 'down', washDepthM: 0.34, bloomWidthM: 0.075, hitPadM: 0.14, embeddedGeometry: true });
        }
      }
      const sideStartZ = backZ + armDM + 0.026, sideEndZ = frontZ - 0.02;
      if (sideEndZ - sideStartZ > 0.22) {
        const sz = (sideStartZ + sideEndZ) * 0.5;
        const sx = sideSign * (wM * 0.5 - (0.02 + Math.max(0.06, (armDM - 0.044) * 0.34)));
        const rotY = -sideSign > 0 ? Math.PI / 2 : -Math.PI / 2;
        for (const frac of [0.54, 0.78]) {
          addLinearBar(segGroup, rig, Math.max(0.18, sideEndZ - sideStartZ - 0.03), [sx, bottomY + toeHM + spanHM * frac - 0.01, sz], { rotY, washDir: 'down', washDepthM: 0.34, bloomWidthM: 0.075, hitPadM: 0.14, embeddedGeometry: true });
        }
      }
      addStripAccentLight(segGroup, rig, [0, bottomY + hM * 0.56, backZ + armDM + 0.18], 1.75, 2.4, 1.85);
      registerStripSeg(rig, segGroup, { wallId: hostWallId, elevMm: item.elevationMm + 300 });
    } else if (assetId === 'sideboard') {
      const rig = ensureArchStripRig('strip_cabinet_under', 'cabinet_under', 3200);
      const segGroup = makeItemStripSeg(item);
      const kickHM = clamp(hM * 0.095, 0.05, 0.085), topTM = clamp(hM * 0.03, 0.018, 0.026);
      addLinearBar(segGroup, rig, Math.max(0.24, wM - 0.036), [0, topY - topTM - 0.004, frontZ - 0.012], { washDir: 'down', washDepthM: 0.32, bloomWidthM: 0.085, hitPadM: 0.12, embeddedGeometry: true });
      addLinearBar(segGroup, rig, Math.max(0.24, wM - 0.048), [0, bottomY + kickHM - 0.004, frontZ - 0.02], { washDir: 'floor_out', washDepthM: 0.36, bloomWidthM: 0.085, hitPadM: 0.12, embeddedGeometry: true });
      addStripAccentLight(segGroup, rig, [0, topY + 0.1, frontZ + 0.18], 1.7, 2.4, 1.85);
      registerStripSeg(rig, segGroup, { wallId: hostWallId, elevMm: item.elevationMm + 60 });
    } else if (assetId === 'art_pedestal') {
      const rig = ensureArchStripRig('strip_cabinet_under', 'cabinet_under', 3000);
      const segGroup = makeItemStripSeg(item);
      const pedHM = clamp(hM * 0.72, 0.46, hM - 0.12);
      const ringY = bottomY + pedHM - clamp(pedHM * 0.04, 0.018, 0.03) - 0.004;
      addLinearBar(segGroup, rig, Math.max(0.22, wM * 0.86), [0, ringY, dM * 0.44], { washDir: 'down', washDepthM: 0.38, bloomWidthM: 0.08, hitPadM: 0.12, embeddedGeometry: true });
      addLinearBar(segGroup, rig, Math.max(0.22, wM * 0.86), [0, ringY, -dM * 0.44], { rotY: Math.PI, washDir: 'down', washDepthM: 0.38, bloomWidthM: 0.08, hitPadM: 0.12, embeddedGeometry: true });
      addStripAccentLight(segGroup, rig, [0, bottomY + pedHM + 0.18, 0], 1.65, 2.2, 1.85);
      registerStripSeg(rig, segGroup, { wallId: hostWallId, elevMm: item.elevationMm + 100 });
    } else if (assetId === 'kitchen_wall_cabinet' || assetId === 'kitchen_tall_cabinet' || (!hasKitchenWallCab && (assetId === 'kitchen_base_cabinet' || assetId === 'kitchen_sink_cabinet'))) {
      const rig = ensureArchStripRig('strip_cabinet_under', 'cabinet_under', 3200);
      const segGroup = makeItemStripSeg(item);
      const isEmbedded = assetId === 'kitchen_wall_cabinet' || assetId === 'kitchen_tall_cabinet';
      const barY = assetId === 'kitchen_wall_cabinet' ? bottomY + 0.012 : assetId === 'kitchen_tall_cabinet' ? bottomY + Math.min(hM - 0.36, hM * 0.7) - 0.013 : topY + 0.48;
      const barZ = assetId === 'kitchen_wall_cabinet' ? backZ + Math.min(Math.max(0.12, dM - 0.02) - 0.028, Math.max(0.046, (dM - 0.02) * 0.36)) : assetId === 'kitchen_tall_cabinet' ? frontZ - 0.022 : backZ + 0.02;
      addLinearBar(segGroup, rig, Math.max(0.18, wM - 0.048), [0, barY, barZ], { washDir: 'down', washDepthM: assetId === 'kitchen_tall_cabinet' ? 0.36 : 0.52, bloomWidthM: 0.09, hitPadM: 0.12, embeddedGeometry: isEmbedded });
      if (assetId === 'kitchen_wall_cabinet') addStripAccentLight(segGroup, rig, [0, barY - 0.16, barZ + 0.18], 2.0, 2.6, 1.85);
      registerStripSeg(rig, segGroup, { wallId: hostWallId, elevMm: item.elevationMm + Math.round(barY * 1000) });
    } else if (assetId === 'entry_cabinet') {
      const rig = ensureArchStripRig('strip_cabinet_under', 'cabinet_under', 3200);
      const segGroup = makeItemStripSeg(item);
      const kickHM = clamp(hM * 0.055, 0.095, 0.145);
      const nicheBottomM = clamp(hM * (950 / 2400), kickHM + 0.35, hM * 0.48);
      const nicheTopM = clamp(hM * (1350 / 2400), nicheBottomM + 0.24, hM - 0.38);
      const kickDM = Math.max(0.08, dM * 0.62);
      addLinearBar(segGroup, rig, Math.max(0.2, wM - 0.072), [0, bottomY + nicheTopM - 0.026, backZ + 0.02 + (dM - 0.02) * 0.38], { washDir: 'down', washDepthM: 0.38, bloomWidthM: 0.09, hitPadM: 0.13, embeddedGeometry: true });
      addLinearBar(segGroup, rig, Math.max(0.2, wM - 0.064), [0, bottomY + kickHM - 0.004, backZ + kickDM + (dM - kickDM) * 0.48], { washDir: 'floor_out', washDepthM: 0.38, bloomWidthM: 0.085, hitPadM: 0.12, embeddedGeometry: true });
      addStripAccentLight(segGroup, rig, [0, bottomY + (nicheBottomM + nicheTopM) * 0.5, frontZ + 0.16], 2.0, 2.6, 1.85);
      registerStripSeg(rig, segGroup, { wallId: hostWallId, elevMm: item.elevationMm + 80 });
    } else if (assetId === 'mirror_cabinet') {
      const rig = ensureArchStripRig('strip_cabinet_under', 'cabinet_under', 3200);
      const segGroup = makeItemStripSeg(item);
      const boxDM = Math.max(0.06, dM - 0.02);
      addLinearBar(segGroup, rig, Math.max(0.18, wM - 0.028), [0, topY - 0.005, backZ + 0.016], { washDir: 'up', washDepthM: 0.32, bloomWidthM: 0.085, hitPadM: 0.1, embeddedGeometry: true });
      addLinearBar(segGroup, rig, Math.max(0.18, wM - 0.028), [0, bottomY + 0.012, backZ + Math.min(0.044, boxDM * 0.42)], { washDir: 'down', washDepthM: 0.36, bloomWidthM: 0.085, hitPadM: 0.1, embeddedGeometry: true });
      registerStripSeg(rig, segGroup, { wallId: hostWallId, elevMm: item.elevationMm });
    }
  }

  // 12.3 Eevee 点位线性/折线暗藏灯带 (strip_point_*)
  for (const stripGroup of groupLightStripItems(compiled.resolvedItems)) {
    const rig = ensureArchStripRig(stripGroup.stripId, 'ceiling_cove', 3000);
    const longestItem = stripGroup.items.reduce(
      (best, cur) => (cur.size.width > best.size.width ? cur : best),
      stripGroup.items[0]
    );
    for (const segItem of stripGroup.items) {
      const segGroup = makeItemStripSeg(segItem);
      segGroup.position.y -= mm(segItem.size.height) * 0.72;
      addLinearBar(segGroup, rig, mm(segItem.size.width), [0, 0, 0], {
        washDir: 'down', washDepthM: 0.62, bloomWidthM: 0.095, embeddedGeometry: true, exactLength: true, skipHitBox: true,
      });
      if (segItem === longestItem && segItem.size.width >= 900) {
        addStripAccentLight(segGroup, rig, [0, -0.24, 0], 1.85, 3.6, 1.75);
      }
      registerStripSeg(rig, segGroup, { elevMm: segItem.elevationMm }, false);
      segGroup.userData.roomId = segItem.spec.roomId;
      segGroup.userData.spanLenMm = segItem.size.width;
      if (stripGroup.eeveePointId) segGroup.userData.eeveePointId = stripGroup.eeveePointId;
    }
  }

  // =========================================================================
  // 13. 无主灯照明系统层 (fx_no_main_lighting)
  // =========================================================================
  const noMainLightingGroup = new THREE.Group();
  noMainLightingGroup.name = 'fx_no_main_lighting';
  noMainLightingGroup.visible = false;

  const noMainLightRigs = new Map<string, NoMainRoomRig>();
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
    const spanXmm = Math.max(800, rMaxX - rMinX);
    const spanYmm = Math.max(800, rMaxY - rMinY);
    const floorElevMm = roomSpec.floorElevationMm ?? 0;
    const ceilY = mm(rm.ceilingHeightMm) - 0.016;
    const floorY = mm(floorElevMm) + 0.022;

    const roomGrp = makeSmartGroup(`no_main_${rm.id}`, 'no_main_light', rm.id);
    noMainLightingGroup.add(roomGrp);

    const lensMat = fxStdMat(0xf7f2e8, 0.32, 0.04, { emissive: new THREE.Color(0xffdfa8), emissiveIntensity: 0, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide });
    const slotMat = fxStdMat(0xe6e0d4, 0.42, 0.05, { emissive: new THREE.Color(0xffdfa8), emissiveIntensity: 0, transparent: true, opacity: 0.12, depthWrite: false });
    const beamMat = downlightBeamTex ? softenBeamSilhouette(fxBasicMat(0xffdfa8, 0, { map: downlightBeamTex, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })) : null;
    const spotPoolMat = radialGlowTex ? fxBasicMat(0xffdfa8, 0, { map: radialGlowTex, blending: THREE.AdditiveBlending, poly: -4 }) : null;
    const beamMeshes: THREE.Mesh[] = [];
    const poolMeshes: THREE.Mesh[] = [];

    const addBeamAndPool = (
      beamParent: THREE.Object3D, beamKind: 'downlight' | 'spotlight',
      spec: typeof DOWNLIGHT_BEAM_SPEC | typeof SPOTLIGHT_BEAM_SPEC,
      beamPos: [number, number, number], poolPos: [number, number, number],
      topR: number, bottomR: number, dropH: number, poolRadiusM: number
    ) => {
      if (beamMat) {
        beamMeshes.push(fxMesh(beamParent, new THREE.CylinderGeometry(topR, bottomR, dropH, 12, 1, true), beamMat, 3, beamPos, {
          rotX: spec.tiltRad, skipRaycast: true, visible: false,
          userData: { beamKind, tiltRad: spec.tiltRad, halfAngleRad: spec.halfAngleRad, penumbra: spec.penumbra, beamRadiusM: bottomR },
        }));
      }
      if (spotPoolMat) {
        poolMeshes.push(fxMesh(roomGrp, new THREE.PlaneGeometry(poolRadiusM * 2, poolRadiusM * 2), spotPoolMat, 4, poolPos, {
          rotX: -Math.PI / 2, skipRaycast: true, visible: false, userData: { poolKind: beamKind, poolRadiusM },
        }));
      }
    };

    const addDownlight = (xMm: number, yMm: number) => {
      if (roomSpec.polygon.length >= 3 && !isPointInPolygon2D(xMm, yMm, roomSpec.polygon)) return;
      const x = mm(xMm), z = mm(yMm);
      const dropH = Math.max(1.1, ceilY - floorY - 0.12);
      const apertureTopR = DOWNLIGHT_BEAM_SPEC.apertureTopRadiusM;
      const beamRadiusM = clamp(apertureTopR + Math.tan(DOWNLIGHT_BEAM_SPEC.halfAngleRad) * dropH, 0.34, 0.64);
      const poolRadiusM = beamRadiusM * DOWNLIGHT_BEAM_SPEC.poolRadiusFactor;
      const unit = new THREE.Group();
      unit.position.set(x, ceilY, z);
      unit.rotation.set(DOWNLIGHT_BEAM_SPEC.tiltRad, 0, 0);
      unit.userData = {
        fixtureKind: 'downlight', beamKind: 'downlight',
        tiltRad: DOWNLIGHT_BEAM_SPEC.tiltRad, halfAngleRad: DOWNLIGHT_BEAM_SPEC.halfAngleRad,
        penumbra: DOWNLIGHT_BEAM_SPEC.penumbra, beamRadiusM, poolRadiusM,
      };
      fxMesh(unit, downlightBezelGeo, downlightTrimMat, 0, undefined, { untrackGeo: true });
      fxMesh(unit, downlightCupGeo, downlightBaffleMat, 0, [0, -0.0025, 0], { untrackGeo: true });
      fxMesh(unit, downlightLensGeo, lensMat, 0, [0, -0.006, 0], { untrackGeo: true });
      fxMesh(unit, downlightHitGeo, invisibleHitMat, 0, undefined, { untrackGeo: true });
      roomGrp.add(unit);
      addBeamAndPool(roomGrp, 'downlight', DOWNLIGHT_BEAM_SPEC, [x, ceilY - 0.006 - dropH * 0.5, z], [x, floorY, z], apertureTopR, beamRadiusM, dropH, poolRadiusM);
    };

    const addMagneticTrack = (cxMm: number, cyMm: number, lengthMm: number, axis: 'x' | 'z', spotCount: number, poolElevM = floorY) => {
      let clampedCxMm = cxMm, clampedCyMm = cyMm, clampedLenMm = clamp(lengthMm, 900, 3200);
      if (roomSpec.polygon.length >= 3) {
        const clamped = clampLinearFixtureToRoomContour(
          cxMm, cyMm, clampedLenMm, axis === 'z' ? Math.PI / 2 : 0, roomSpec.polygon,
          { endClearanceMm: 160, minLengthMm: 450 }
        );
        if (!clamped.inside) return;
        clampedCxMm = clamped.cxMm; clampedCyMm = clamped.cyMm; clampedLenMm = clamped.lengthMm;
      }
      const lenM = mm(clampedLenMm);
      const trackGrp = new THREE.Group();
      trackGrp.position.set(mm(clampedCxMm), ceilY - 0.008, mm(clampedCyMm));
      if (axis === 'z') trackGrp.rotation.y = Math.PI / 2;
      fxMesh(trackGrp, new THREE.BoxGeometry(lenM, 0.01, 0.014), trackRailMat, 0);
      fxMesh(trackGrp, new THREE.BoxGeometry(Math.min(lenM * 0.34, 0.44), 0.004, 0.007), slotMat, 0, [0, -0.0055, 0]);
      fxMesh(trackGrp, new THREE.BoxGeometry(lenM + 0.08, 0.14, 0.18), invisibleHitMat, 0);

      const headDropH = Math.max(0.95, ceilY - poolElevM - 0.12);
      const spotTopR = SPOTLIGHT_BEAM_SPEC.apertureTopRadiusM;
      const spotBottomR = clamp(spotTopR + Math.tan(SPOTLIGHT_BEAM_SPEC.halfAngleRad) * headDropH, 0.28, 0.54);
      const spotPoolRadiusM = spotBottomR * SPOTLIGHT_BEAM_SPEC.poolRadiusFactor;
      for (let i = 0; i < spotCount; i++) {
        const localX = (spotCount === 1 ? 0 : -0.38 + (0.76 * i) / (spotCount - 1)) * lenM;
        const headHolder = new THREE.Group();
        headHolder.position.set(localX, -0.01, 0);
        fxMesh(headHolder, trackHeadStemGeo, trackRailMat, 0, undefined, { untrackGeo: true });
        const headTilt = new THREE.Group();
        headTilt.position.y = -0.018;
        headTilt.rotation.x = SPOTLIGHT_BEAM_SPEC.tiltRad;
        headTilt.userData = {
          beamKind: 'spotlight', tiltRad: SPOTLIGHT_BEAM_SPEC.tiltRad, halfAngleRad: SPOTLIGHT_BEAM_SPEC.halfAngleRad,
          penumbra: SPOTLIGHT_BEAM_SPEC.penumbra, beamRadiusM: spotBottomR, poolRadiusM: spotPoolRadiusM,
        };
        fxMesh(headTilt, trackHeadBodyGeo, trackRailMat, 0, undefined, { untrackGeo: true });
        fxMesh(headTilt, downlightLensGeo, lensMat, 0, [0, -0.0195, 0], { untrackGeo: true });
        const worldX = mm(clampedCxMm) + (axis === 'x' ? localX : 0);
        const worldZ = mm(clampedCyMm) + (axis === 'z' ? localX : 0);
        addBeamAndPool(headTilt, 'spotlight', SPOTLIGHT_BEAM_SPEC, [0, -0.0195 - headDropH * 0.5, 0], [worldX, poolElevM, worldZ], spotTopR, spotBottomR, headDropH, spotPoolRadiusM);
        headHolder.add(headTilt);
        trackGrp.add(headHolder);
      }
      roomGrp.add(trackGrp);
    };

    const cxMm = rm.centroidMm[0], cyMm = rm.centroidMm[1];
    const alongX = spanXmm >= spanYmm;

    if (rm.type === 'living' || rm.type === 'living_dining') {
      const trackLen = Math.min(2600, (alongX ? spanXmm : spanYmm) * 0.56);
      const offsetMm = Math.min(820, (alongX ? spanYmm : spanXmm) * 0.22);
      if (alongX) {
        addMagneticTrack(cxMm, cyMm - offsetMm, trackLen, 'x', 2);
        addMagneticTrack(cxMm, cyMm + offsetMm, trackLen, 'x', 2);
        addDownlight(cxMm - trackLen * 0.48, cyMm);
        addDownlight(cxMm + trackLen * 0.48, cyMm);
      } else {
        addMagneticTrack(cxMm - offsetMm, cyMm, trackLen, 'z', 2);
        addMagneticTrack(cxMm + offsetMm, cyMm, trackLen, 'z', 2);
        addDownlight(cxMm, cyMm - trackLen * 0.48);
        addDownlight(cxMm, cyMm + trackLen * 0.48);
      }
    } else if (rm.type === 'dining') {
      const diningItem = compiled.resolvedItems.find(
        (i) => i.spec.roomId === rm.id && (i.asset.id === 'dining_table' || i.asset.id === 'island_dining_combo')
      );
      const tx = diningItem ? diningItem.worldCenterMm.x : cxMm;
      const ty = diningItem ? diningItem.worldCenterMm.z : cyMm;
      const dAxis: 'x' | 'z' = diningItem && Math.abs(Math.sin(diningItem.rotationRad)) > 0.7 ? 'z' : 'x';
      addMagneticTrack(tx, ty, 1750, dAxis, 3, floorY);
    } else if (rm.type === 'master_bedroom' || rm.type === 'bedroom') {
      const bed = compiled.resolvedItems.find(
        (i) =>
          i.spec.roomId === rm.id &&
          (i.asset.id === 'bed_double' || i.asset.id === 'bed_single' || i.asset.id === 'bed_master_king' || i.asset.id === 'bed_guest_minimal')
      );
      if (bed) {
        const sinR = Math.sin(bed.rotationRad), cosR = Math.cos(bed.rotationRad);
        const bedAxis: 'x' | 'z' = Math.abs(sinR) > 0.7 ? 'z' : 'x';
        const footShift = bed.size.depth * 0.52;
        addMagneticTrack(bed.xMm + sinR * footShift, bed.yMm + cosR * footShift, Math.min(2050, bed.size.width * 1.05), bedAxis, 2);
        const sideHalf = bed.size.width * 0.44, headDepth = 360;
        const rightVecX = cosR, rightVecY = -sinR;
        addDownlight(bed.xMm + sinR * headDepth - rightVecX * sideHalf, bed.yMm + cosR * headDepth - rightVecY * sideHalf);
        addDownlight(bed.xMm + sinR * headDepth + rightVecX * sideHalf, bed.yMm + cosR * headDepth + rightVecY * sideHalf);
      } else {
        addMagneticTrack(cxMm, cyMm, Math.min(1800, spanXmm * 0.55), alongX ? 'x' : 'z', 2);
      }
    } else if (rm.type === 'study') {
      addMagneticTrack(cxMm, cyMm, Math.min(1650, (alongX ? spanXmm : spanYmm) * 0.52), alongX ? 'x' : 'z', 2);
      addDownlight(cxMm + (alongX ? 0 : 480), cyMm + (alongX ? 480 : 0));
    } else {
      const dx = Math.min(580, spanXmm * 0.24), dy = Math.min(580, spanYmm * 0.24);
      if (rm.areaSqm >= 4.2) {
        addDownlight(cxMm - dx, cyMm - dy);
        addDownlight(cxMm + dx, cyMm - dy);
        addDownlight(cxMm - dx, cyMm + dy);
        addDownlight(cxMm + dx, cyMm + dy);
      } else {
        addDownlight(cxMm - (alongX ? dx : 0), cyMm - (alongX ? 0 : dy));
        addDownlight(cxMm + (alongX ? dx : 0), cyMm + (alongX ? 0 : dy));
      }
    }

    noMainLightRigs.set(rm.id, {
      roomId: rm.id, group: roomGrp, lensMat, slotMat, beamMat, spotPoolMat, beamMeshes, poolMeshes,
      levelTrack: createScalarEaseTrack(0, LIGHT_TRANSITION_DURATION_SEC),
      currentLevel: 0, currentColor: new THREE.Color(0xffdba8),
    });
  }

  const collectArchStaticMeshes = (segs: ArchLightStripSegment[]): THREE.Mesh[] => {
    const out: THREE.Mesh[] = [];
    for (const seg of segs) {
      seg.group.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material !== invisibleHitMat && !obj.userData?.__tvHaloMat) {
          out.push(obj);
        }
      });
    }
    return out;
  };

  const noMainBatchLensMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, transparent: true, opacity: 1, depthWrite: false, side: THREE.DoubleSide }));
  const noMainBatchSlotMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true, transparent: true, opacity: 1, depthWrite: false }));
  const noMainBatchBeamMat = downlightBeamTex ? softenBeamSilhouette(fxBasicMat(0xffffff, 1, { map: downlightBeamTex, blending: THREE.AdditiveBlending, side: THREE.DoubleSide })) : null;
  if (noMainBatchBeamMat) noMainBatchBeamMat.vertexColors = true;
  const noMainBatchPoolMat = radialGlowTex ? fxBasicMat(0xffffff, 1, { map: radialGlowTex, blending: THREE.AdditiveBlending, poly: -4 }) : null;
  if (noMainBatchPoolMat) noMainBatchPoolMat.vertexColors = true;

  const archBatchDiffuserMat = trackMat(new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: true }));
  const archBatchBloomMat = coveBloomTex ? fxBasicMat(0xffffff, 1, { map: coveBloomTex, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }) : null;
  if (archBatchBloomMat) archBatchBloomMat.vertexColors = true;
  const archBatchWashMat = linearWashTex ? fxBasicMat(0xffffff, 1, { map: linearWashTex, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, poly: -2 }) : null;
  if (archBatchWashMat) archBatchWashMat.vertexColors = true;

  const noMainBatcher = createNoMainLightingBatcher({
    parentGroup: noMainLightingGroup,
    lensMat: noMainBatchLensMat,
    slotMat: noMainBatchSlotMat,
    beamMat: noMainBatchBeamMat,
    poolMat: noMainBatchPoolMat,
  });
  const archStripBatcher = createArchStripLightingBatcher({
    parentGroup: archStripsGroup,
    diffuserMat: archBatchDiffuserMat,
    bloomMat: archBatchBloomMat,
    washMat: archBatchWashMat,
  });

  const mergeStaticMeshes = () => {
    for (const rig of archStripRigs.values()) {
      if (heroMode) {
        replaceWithMergedMeshes(collectArchStaticMeshes(rig.segments.filter((s) => !s.noMainOnly && !s.hideWhenCentralAcRoomId)), rig.group);
        for (const seg of rig.segments) {
          if (!seg.noMainOnly && !seg.hideWhenCentralAcRoomId) continue;
          mergeGroupMeshesByMaterial(seg.group, { keepPredicate: (m) => Boolean(m.userData?.__tvHaloMat), disposeOriginals: false, onCreatedGeometry: trackGeo });
        }
      } else {
        const segBuckets = new Map<string, ArchLightStripSegment[]>();
        for (const seg of rig.segments) {
          const k = `${seg.wallId ?? '__free__'}|${Math.round(seg.elevMm / 50)}|${seg.noMainOnly ? 1 : 0}|${seg.hideWhenCentralAcRoomId ?? ''}`;
          (segBuckets.get(k) ?? segBuckets.set(k, []).get(k)!).push(seg);
        }
        for (const list of segBuckets.values()) {
          if (list.length < 2) {
            mergeGroupMeshesByMaterial(list[0].group, { keepPredicate: (m) => Boolean(m.userData?.__tvHaloMat), disposeOriginals: false, onCreatedGeometry: trackGeo });
          } else {
            replaceWithMergedMeshes(collectArchStaticMeshes(list), list[0].group);
          }
        }
      }
    }
    for (const rig of noMainLightRigs.values()) {
      mergeGroupMeshesByMaterial(rig.group, {
        keepPredicate: (mesh) => mesh.material === rig.beamMat || mesh.material === rig.spotPoolMat,
        disposeOriginals: false, onCreatedGeometry: trackGeo,
      });
      const mergedBeams = replaceWithMergedMeshes(rig.beamMeshes, rig.group, { hideMerged: true });
      if (mergedBeams) rig.beamMeshes.splice(0, rig.beamMeshes.length, ...mergedBeams);
      const mergedPools = replaceWithMergedMeshes(rig.poolMeshes, rig.group, { hideMerged: true });
      if (mergedPools) rig.poolMeshes.splice(0, rig.poolMeshes.length, ...mergedPools);
    }
    const noMainStaticMats = new Set<THREE.Material>([trackRailMat, downlightTrimMat, downlightBaffleMat]);
    const noMainStaticMeshes = collectMeshesFromRoots(
      Array.from(noMainLightRigs.values(), (r) => r.group),
      (m) => !Array.isArray(m.material) && noMainStaticMats.has(m.material)
    );
    if (noMainStaticMeshes.length >= 2) {
      const batch = buildNonDestructiveMergedBatch(noMainStaticMeshes, noMainLightingGroup);
      for (const g of batch.createdGeometries) trackGeo(g);
      for (const m of batch.batchedSources) m.layers.set(2);
      noMainLightingGroup.add(batch.group);
    }
    noMainBatcher.build(noMainLightRigs.values());
  };

  const archStripsFullStaticBatch = createDynamicStaticBatch();
  const stripStateById = new Map<string, SmartHomeState['lightStrips'][number]>();
  const tmpColorA = new THREE.Color();
  let lastArchLightBg: boolean | null = null;
  let lastNoMainNight: boolean | null = null;
  let firstPersonMode = false;

  const update: ArchLightingFxSubsystem['update'] = ({
    state,
    dtSec,
    theme,
    cutWallIds,
    cutHeightMm,
    lerpSmooth,
    isFirstFrame,
    isNoMainMode,
    isCentralAc,
    roomAcStateMap,
    roomLightStats,
  }) => {
    const isNight = theme === 'night';
    const isMist = theme === 'mist';
    const isSunny = theme === 'sunny';
    const isSunset = theme === 'sunset';
    const isLightBg = isSunny || isMist;

    if (lastArchLightBg !== isLightBg) {
      lastArchLightBg = isLightBg;
      if (isLightBg) {
        archChannelMat.color.setHex(0xd6d2ca);
        archChannelMat.metalness = 0.16;
        archChannelMat.roughness = 0.54;
      } else {
        archChannelMat.color.setHex(0x3c414a);
        archChannelMat.metalness = 0.48;
        archChannelMat.roughness = 0.42;
      }
    }

    stripStateById.clear();
    for (const s of state.lightStrips) stripStateById.set(s.id, s);
    // Issue #559: 日间克制室内人工泛光避免发灰过曝，黄金日落平滑唤醒，月夜烘托强烈 2700K–3000K 暖金戏剧反差
    const stripEmissiveGain = isNight ? 2.74 : isSunset ? 1.98 : isMist ? 0.78 : 0.42;
    const stripBloomGain = isNight ? 0.46 : isSunset ? 0.36 : isMist ? 0.14 : 0.08;
    const stripWashGain = isNight ? 0.6 : isSunset ? 0.44 : isMist ? 0.16 : 0.09;
    const stripLightGain = isNight ? 1.48 : isSunset ? 0.68 : isMist ? 0.18 : 0.08;
    const tvHaloThemeGain = isNight ? 0.44 : isSunset ? 0.28 : isMist ? 0.1 : 0.06;

    for (const rig of archStripRigs.values()) {
      const stripState = stripStateById.get(rig.id);
      const targetLevel = stripState && stripState.on ? clamp(stripState.brightness / 100, 0.08, 1) : 0;
      const targetHex = kelvinToHex(stripState?.kelvin ?? 2850);
      rig.currentLevel = stepScalarEaseTrack(rig.levelTrack, targetLevel, dtSec, LIGHT_TRANSITION_DURATION_SEC, isFirstFrame);
      tmpColorA.setHex(targetHex);
      if (isFirstFrame) rig.currentColor.copy(tmpColorA);
      else rig.currentColor.lerp(tmpColorA, lerpSmooth);

      const zoneBoost = rig.zone === 'ceiling_cove' && isNoMainMode ? 1.24 : 1.05;
      const effectiveLevel = clamp(rig.currentLevel * zoneBoost, 0, 1.3);

      rig.diffuserMat.emissive.copy(rig.currentColor);
      rig.diffuserMat.emissiveIntensity = effectiveLevel * stripEmissiveGain;
      rig.diffuserMat.color.setHex(effectiveLevel > 0.03 ? 0xfffdf8 : 0xc8c3ba);

      if (rig.bloomMat) {
        rig.bloomMat.color.copy(rig.currentColor);
        rig.bloomMat.opacity = clamp(effectiveLevel * stripBloomGain, 0, 0.92);
      }
      if (rig.washMat) {
        rig.washMat.color.copy(rig.currentColor);
        rig.washMat.opacity = clamp(effectiveLevel * stripWashGain, 0, 0.94);
      }

      let anySegVisible = false;
      for (const seg of rig.segments) {
        if (seg.noMainOnly && !isNoMainMode) { seg.group.visible = false; continue; }
        if (seg.hideWhenCentralAcRoomId && isCentralAc && roomAcStateMap.has(seg.hideWhenCentralAcRoomId)) {
          seg.group.visible = false;
          continue;
        }
        const hiddenByCut = isWallCutHidden(seg.wallId, seg.elevMm, cutWallIds, cutHeightMm);
        seg.group.visible = !hiddenByCut;
        if (!hiddenByCut) {
          anySegVisible = true;
          if (seg.tvHalos) {
            const haloOp = clamp(effectiveLevel * tvHaloThemeGain, 0, 0.56);
            for (const h of seg.tvHalos) {
              h.mat.color.copy(rig.currentColor);
              h.mat.opacity = haloOp;
              h.mesh.visible = haloOp > 0.005;
            }
          }
        }
      }

      for (const acc of rig.accentLights) {
        const active = anySegVisible && acc.segGroup.visible && (targetLevel > 0 || effectiveLevel > 0.02);
        acc.light.visible = active;
        if (active) {
          acc.light.color.copy(rig.currentColor);
          acc.light.intensity = acc.baseIntensity * effectiveLevel * stripLightGain;
        } else {
          acc.light.intensity = 0;
        }
      }

      rig.group.visible = anySegVisible;
    }

    let archSig = 0;
    if (cutWallIds.size === 0) {
      let visSegCount = 0;
      for (const rig of archStripRigs.values()) {
        if (!rig.group.visible) continue;
        for (const seg of rig.segments) if (seg.group.visible) visSegCount += 1;
      }
      archSig = (isNoMainMode ? 1 : 0) | (isCentralAc ? 2 : 0) | (visSegCount << 2);
    }
    const archFullBatchActive = cutWallIds.size === 0 && (archSig >> 2) > 0;
    // 铝槽走静态合批，发光散光条 / 柔光晕 / 洗墙光带走跨分区顶点色动态合批（每类仅 1 Draw Call）
    syncDynamicStaticBatch(
      archStripsFullStaticBatch,
      archStripsGroup,
      archFullBatchActive,
      archSig,
      () =>
        collectMeshesFromRoots(Array.from(archStripRigs.values(), (r) => r.group), (m, rigGrp) => {
          if (m.material !== archChannelMat) return false;
          for (let p = m.parent; p && p !== rigGrp; p = p.parent) if (!p.visible) return false;
          return true;
        })
    );
    archStripBatcher.sync(archFullBatchActive, archSig, archStripRigs.values(), {
      isNoMainMode,
      emissiveGain: stripEmissiveGain,
      bloomGain: stripBloomGain,
      washGain: stripWashGain,
    });

    // 13. 无主灯照明系统实时联动更新（第一人称由建筑级内凹跌级吊顶 + 深杯防眩筒灯接管，隐藏半透俯视 CAD 轨道与锥形光束）
    const showNoMainVisuals = isNoMainMode && !firstPersonMode;
    noMainLightingGroup.visible = showNoMainVisuals;
    if (showNoMainVisuals) {
      if (lastNoMainNight !== isNight) {
        lastNoMainNight = isNight;
        trackRailMat.color.setHex(isNight ? 0x3b4048 : 0x8b9099);
        trackRailMat.opacity = isNight ? 0.28 : 0.34;
        downlightTrimMat.color.setHex(isNight ? 0x9aa0a8 : 0xc6cacf);
        downlightTrimMat.opacity = isNight ? 0.26 : 0.34;
        downlightBaffleMat.opacity = isNight ? 0.24 : 0.3;
      }

      const noMainLensGain = isNight ? (firstPersonMode ? 1.95 : 1.72) : isSunset ? 0.96 : isMist ? 0.38 : 0.22;
      const noMainSlotGain = isNight ? (firstPersonMode ? 0.42 : 0.64) : isSunset ? 0.38 : isMist ? 0.15 : 0.09;
      // 第一人称彻底告别刺眼“舞台/KTV 锥形硬光束”，仅留极柔和建筑漫射光晕 + 精致顶面发光微点（#671）
      const rawBeamGain = isNight ? 0.072 : isSunset ? 0.052 : isMist ? 0.022 : 0.008;
      const noMainBeamGain = firstPersonMode ? rawBeamGain * 0.12 : rawBeamGain;
      const noMainPoolGain = isNight ? (firstPersonMode ? 0.24 : 0.45) : isSunset ? 0.28 : isMist ? 0.055 : 0.02;

      for (const rig of noMainLightRigs.values()) {
        const stats = roomLightStats.get(rig.roomId);
        let targetLevel = 0;
        let targetHex = 0xffdba8;
        if (stats && stats.count > 0) {
          targetLevel = stats.sumB / stats.count / 100;
          targetHex = kelvinToHex(stats.sumK / stats.count);
        }

        rig.currentLevel = stepScalarEaseTrack(rig.levelTrack, targetLevel, dtSec, LIGHT_TRANSITION_DURATION_SEC, isFirstFrame);
        tmpColorA.setHex(targetHex);
        if (isFirstFrame) rig.currentColor.copy(tmpColorA);
        else rig.currentColor.lerp(tmpColorA, lerpSmooth);

        rig.lensMat.emissive.copy(rig.currentColor);
        rig.lensMat.emissiveIntensity = rig.currentLevel * noMainLensGain;
        rig.lensMat.color.setHex(rig.currentLevel > 0.03 ? 0xfff8ea : 0x62666e);
        rig.lensMat.opacity = 0.24 + rig.currentLevel * 0.44;

        rig.slotMat.emissive.copy(rig.currentColor);
        rig.slotMat.emissiveIntensity = rig.currentLevel * noMainSlotGain;
        rig.slotMat.opacity = 0.08 + rig.currentLevel * 0.22;

        const beamOp = rig.currentLevel * noMainBeamGain;
        if (rig.beamMat) {
          rig.beamMat.color.copy(rig.currentColor);
          rig.beamMat.opacity = beamOp;
        }
        for (const bm of rig.beamMeshes) bm.visible = beamOp > 0.004;

        const poolOp = rig.currentLevel * noMainPoolGain;
        if (rig.spotPoolMat) {
          rig.spotPoolMat.color.copy(rig.currentColor);
          rig.spotPoolMat.opacity = poolOp;
        }
        for (const pm of rig.poolMeshes) pm.visible = poolOp > 0.004;
      }

      noMainBatcher.sync(noMainLightRigs.values(), {
        lens: noMainLensGain,
        slot: noMainSlotGain,
        beam: noMainBeamGain,
        pool: noMainPoolGain,
      });
    }
  };

  const pushInteractivePickables = (out: THREE.Object3D[]) => {
    for (const rig of archStripRigs.values()) if (rig.group.visible) out.push(rig.group);
    if (noMainLightingGroup.visible) {
      for (const rig of noMainLightRigs.values()) if (rig.group.visible) out.push(rig.group);
    }
  };

  const getDeviceObject = (kind: SmartInteractiveKind, entityId: string, segmentName?: string): THREE.Object3D | null => {
    if (kind === 'light_strip') {
      const rig = archStripRigs.get(entityId);
      if (!rig) return null;
      if (segmentName) {
        const seg = rig.segments.find((s) => s.group.name === segmentName);
        if (seg) return seg.group;
      }
      return rig.group;
    }
    if (kind === 'no_main_light') return noMainLightRigs.get(entityId)?.group ?? null;
    return null;
  };

  const dispose = () => {
    clearDynamicStaticBatch(archStripsFullStaticBatch, archStripsGroup);
    archStripBatcher.dispose();
    noMainBatcher.dispose();
    archStripRigs.clear();
    noMainLightRigs.clear();
    stripStateById.clear();
    archStripsGroup.clear();
    accentLightsGroup.clear();
    noMainLightingGroup.clear();
  };

  return {
    archStripsGroup,
    accentLightsGroup,
    noMainLightingGroup,
    setFirstPersonMode: (active: boolean) => {
      firstPersonMode = active;
    },
    mergeStaticMeshes,
    update,
    pushInteractivePickables,
    getDeviceObject,
    dispose,
  };
}
