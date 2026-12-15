import * as THREE from 'three';
import { mountRoomAirflow, unitOutlet } from '../assets/poweredEffectsClimateFx';
import { createFloorHeatingFxSubsystem } from '../assets/poweredEffectsFloorHeating';
import { createModelSpecialsFxSubsystem } from '../assets/poweredEffectsModelSpecials';
import { createWifiCoverageFxSubsystem } from '../assets/poweredEffectsWifiCoverage';
import { clamp, mm, smoothstep } from '../core/geometryUtils';
import { mergeGroupMeshesByMaterial } from '../core/meshMerge';
import {
  facingToRotationY,
  getOpeningDimensions,
  getWallGeometry,
  type WallGeometryInfo,
} from '../core/placementSolver';
import { isSwimmingPoolRoom } from '../core/poolWaterBuilder';
import type {
  CompiledFloorPlan,
  OpeningSpec,
  ResolvedItem,
  RoomSpec,
  RoomType,
  Vec2Mm,
  WallSpec,
} from '../core/types';
import {
  createResidentialCurtainSubsystem,
  type ResidentialCurtainRig,
} from './curtainDrape3D';
import type { PreparedWallBoxes } from './cameraFovBuffer';
import {
  createBaseboardWashTexture,
  createCoveBloomTexture,
  createDownlightBeamTexture,
  createLinearWashTexture,
  createMoonlightTexture,
  createRadialGlowTexture,
} from './fxTextures';
import {
  buildBlockingWallSegments,
  buildRoomPolygonIndex,
  clipWallSpanToRoomContour,
  resolveWallSideRoomClips,
} from './roomContourClamp';
import { FIRST_PERSON_NOMAIN_LIGHT_Y_OFFSET_M } from './firstPersonCeiling3D';
import { createArchLightingFxSubsystem } from './smartArchLightingFx3D';
import {
  buildDynamicQuadGeometry,
  buildRoomClippedFloorPoolGeometry,
  clearDynamicStaticBatch,
  collectMeshesFromRoots,
  createDynamicStaticBatch,
  createScalarEaseTrack,
  createSmartFxBuilders,
  CURTAIN_TRANSITION_DURATION_SEC,
  DOWNLIGHT_BEAM_SPEC,
  easeInOutCubic,
  expLerpFactor,
  findRoomAtProbe,
  getRoomCeilingHeightMm,
  LIGHT_TRANSITION_DURATION_SEC,
  resolveRoomShadowBudget,
  resolveWallInteriorSide,
  setQuadPositions,
  SPOTLIGHT_BEAM_SPEC,
  stepScalarEaseTrack,
  syncDynamicStaticBatch,
  type RoomShadowBudget,
  type RoomShadowQualityTier,
  type ScalarEaseTrack,
  type SelectedSmartDevice,
  type SmartEffectsController,
  type SmartEffectsControllerOptions,
  type SmartInteractiveKind,
  type SolarBeamContext,
} from './smartFxShared';
import { kelvinToHex } from './smartHomeEngine';
import type { SmartHomeState } from './smartHomeTypes';
import { createSecurityFxSubsystem } from './smartSecurityFx3D';
import {
  createSunlitFloorPoolMaterial,
  createVolumetricSunShaftGeometry,
  createVolumetricSunShaftMaterial,
  updateVolumetricSunShaftGeometry,
} from './solarLighting';
import { intersectRaySegment2D, prepareWallBoxes } from './visibilityGeometry';

export {
  CURTAIN_TRANSITION_DURATION_SEC,
  DOWNLIGHT_BEAM_SPEC,
  easeInOutCubic,
  LIGHT_TRANSITION_DURATION_SEC,
  resolveRoomShadowBudget,
  SPOTLIGHT_BEAM_SPEC,
  type RoomShadowBudget,
  type RoomShadowQualityTier,
  type SelectedSmartDevice,
  type SmartEffectsController,
  type SmartEffectsControllerOptions,
  type SmartInteractiveKind,
  type SolarBeamContext,
};

interface RoomLightRig {
  roomId: string; areaSqm: number; pointLight: THREE.PointLight | null;
  floorPoolMesh: THREE.Mesh | null; floorPoolMat: THREE.MeshBasicMaterial | null;
  ceilingHaloMesh: THREE.Mesh | null; ceilingHaloMat: THREE.MeshBasicMaterial | null;
  targetFactor: number; levelTrack: ScalarEaseTrack;
  currentIntensity: number; currentPoolOpacity: number; currentHaloOpacity: number; currentColor: THREE.Color;
}
type CurtainRig = ResidentialCurtainRig;
type AcRig = ReturnType<typeof mountRoomAirflow>;
interface BaseboardSegment { wallId: string; stripTopMm: number; stripMesh: THREE.Mesh; washMesh: THREE.Mesh | null; }
interface SolarBeamRig {
  openingId: string; wallId: string; wxMm: number; wyMm: number; inwardNormal: Vec2Mm;
  wallHalfThickMm: number; sillHeightMm: number; floorY: number; winWidthM: number;
  sillAboveFloorM: number; windowTopAboveFloorM: number; rootGroup: THREE.Group;
  floorPatchMesh: THREE.Mesh; floorPatchGeo: THREE.BufferGeometry; floorPatchMat: THREE.ShaderMaterial;
  shaftMesh: THREE.Mesh; shaftGeo: THREE.BufferGeometry; shaftMat: THREE.ShaderMaterial;
  currentStrength: number; currentColor: THREE.Color; hasSolarState: boolean;
  lastSunX: number; lastSunZ: number; lastElev: number; lastOpen: number; lastWallCut: number;
}

export function createSmartEffectsController(
  compiled: CompiledFloorPlan,
  options?: SmartEffectsControllerOptions
): SmartEffectsController {
  const root = new THREE.Group();
  root.name = 'smart_effects_root';
  const heroMode = Boolean(options?.heroMode);
  let activeShadowBudget = heroMode
    ? { tier: 'lite' as const, maxShadowLights: 0, shadowMapSize: 256 }
    : resolveRoomShadowBudget(options?.qualityTier ?? 'auto');

  const standards = compiled.standards;
  const bounds = compiled.boundsMm;
  const boundsCenter: Vec2Mm = [bounds.centerX, bounds.centerY];

  const wallMap = new Map<string, WallSpec>();
  const wallGeoMap = new Map<string, WallGeometryInfo>();
  for (const wall of compiled.spec.walls) {
    wallMap.set(wall.id, wall);
    wallGeoMap.set(wall.id, getWallGeometry(wall, standards));
  }

  const roomMap = new Map<string, RoomSpec>();
  for (const room of compiled.spec.rooms) roomMap.set(room.id, room);
  const roomPolygonIndex = buildRoomPolygonIndex(compiled.spec.rooms);
  const blockingWallSegments = buildBlockingWallSegments(wallGeoMap.values());

  const roomMetricMap = new Map<string, (typeof compiled.roomMetrics)[number]>();
  for (const rm of compiled.roomMetrics) roomMetricMap.set(rm.id, rm);

  const openingMap = new Map<string, OpeningSpec>();
  const openingsByWall = new Map<string, OpeningSpec[]>();
  for (const opening of compiled.spec.openings) {
    openingMap.set(opening.id, opening);
    const list = openingsByWall.get(opening.wallId) ?? [];
    list.push(opening);
    openingsByWall.set(opening.wallId, list);
  }

  const builders = createSmartFxBuilders(openingsByWall, standards);
  const {
    trackGeo,
    trackMat,
    trackTex,
    fxBasicMat,
    fxStdMat,
    invisibleHitMat,
    makeSmartGroup,
    fxMesh,
    computeWallFreeSpans,
    replaceWithMergedMeshes,
    disposeTracked,
  } = builders;

  let preparedWallBoxes: PreparedWallBoxes | null = null;
  const getPreparedWallBoxes = (): PreparedWallBoxes => {
    if (!preparedWallBoxes) preparedWallBoxes = prepareWallBoxes(compiled.spec.walls, compiled.standards);
    return preparedWallBoxes;
  };
  const cameraGeoRebuilds = 0;

  // 共享程序化贴图
  const radialGlowTex = trackTex(createRadialGlowTexture());
  const baseboardWashTex = heroMode ? null : trackTex(createBaseboardWashTexture());
  const moonlightTex = trackTex(createMoonlightTexture());
  const linearWashTex = trackTex(createLinearWashTexture());
  const coveBloomTex = trackTex(createCoveBloomTexture());
  const downlightBeamTex = trackTex(createDownlightBeamTexture());

  // =========================================================================
  // 4. 全屋踢脚线暖琥珀色 LED 灯带
  // =========================================================================
  const baseboardGroup = makeSmartGroup('fx_baseboard_leds', 'light_strip', 'baseboard_strip');
  const baseboardSegments: BaseboardSegment[] = [];
  const baseboardMat = fxBasicMat(0xffc685, 0);
  const baseboardWashMat = baseboardWashTex
    ? fxBasicMat(0xffb870, 0, { map: baseboardWashTex, blending: THREE.AdditiveBlending, poly: -2 })
    : null;

  for (const wall of compiled.spec.walls) {
    const geo = wallGeoMap.get(wall.id);
    if (!geo) continue;
    const freeIntervals = computeWallFreeSpans(wall.id, geo.length, 14, 14, (_o, dim) => dim.sillHeight < 60);
    for (const [segStart, segEnd] of freeIntervals) {
      if (segEnd - segStart < 60) continue;
      const stripOutMm = geo.thickness / 2 + 5;
      const clippedSides: Array<{ normal: Vec2Mm; floorElevMm: number; spans: Array<[number, number]> }> = [];
      if (roomPolygonIndex.length > 0) {
        const roomClips = resolveWallSideRoomClips(
          geo, segStart, segEnd, stripOutMm, roomPolygonIndex, boundsCenter,
          (room) => !isSwimmingPoolRoom(room),
          {
            endClearanceMm: 35, minLengthMm: 60, deepProbeExtraMm: 55,
            blockingWalls: blockingWallSegments, excludeWallId: wall.id, wallCrossingPadMm: 16,
          }
        );
        for (const clip of roomClips) {
          clippedSides.push({ normal: clip.normal, floorElevMm: clip.room.floorElevationMm ?? 0, spans: clip.spans });
        }
      } else {
        const midS = (segStart + segEnd) / 2;
        const midX = wall.start[0] + geo.tx * midS;
        const midY = wall.start[1] + geo.ty * midS;
        if (wall.type === 'exterior') {
          const dotR = (boundsCenter[0] - midX) * geo.normalRight[0] + (boundsCenter[1] - midY) * geo.normalRight[1];
          clippedSides.push({ normal: dotR >= 0 ? geo.normalRight : geo.normalLeft, floorElevMm: 0, spans: [[segStart, segEnd]] });
        } else {
          clippedSides.push(
            { normal: geo.normalRight, floorElevMm: 0, spans: [[segStart, segEnd]] },
            { normal: geo.normalLeft, floorElevMm: 0, spans: [[segStart, segEnd]] }
          );
        }
      }

      for (const sideInfo of clippedSides) {
        for (const [subStart, subEnd] of sideInfo.spans) {
          const subLen = subEnd - subStart;
          if (subLen < 60) continue;
          const midS = (subStart + subEnd) / 2;
          const midX = wall.start[0] + geo.tx * midS;
          const midY = wall.start[1] + geo.ty * midS;
          const stripGeo = trackGeo(new THREE.BoxGeometry(mm(subLen), mm(18), mm(8)));
          const washGeo = baseboardWashTex ? trackGeo(new THREE.PlaneGeometry(mm(subLen), 0.14)) : null;
          const stripCenterYmm = sideInfo.floorElevMm + 26;
          const stripMesh = fxMesh(
            baseboardGroup, stripGeo, baseboardMat, 2,
            [mm(midX + sideInfo.normal[0] * stripOutMm), mm(stripCenterYmm), mm(midY + sideInfo.normal[1] * stripOutMm)],
            { rotY: geo.rotationY, untrackGeo: true }
          );
          let washMesh: THREE.Mesh | null = null;
          if (washGeo && baseboardWashMat) {
            const washOutMm = geo.thickness / 2 + 72;
            const holder = new THREE.Group();
            holder.position.set(mm(midX + sideInfo.normal[0] * washOutMm), mm(sideInfo.floorElevMm) + 0.012, mm(midY + sideInfo.normal[1] * washOutMm));
            holder.rotation.y = facingToRotationY(sideInfo.normal[0], sideInfo.normal[1]);
            washMesh = fxMesh(holder, washGeo, baseboardWashMat, 1, undefined, { rotX: -Math.PI / 2, skipRaycast: true, untrackGeo: true });
            baseboardGroup.add(holder);
          }
          baseboardSegments.push({ wallId: wall.id, stripTopMm: stripCenterYmm + 9, stripMesh, washMesh });
        }
      }
    }
  }
  root.add(baseboardGroup);

  // =========================================================================
  // 5. 分房间实时智能光效组（PointLight + 地面光晕池 + 顶灯微光晕环）
  // =========================================================================
  const roomLightsGroup = new THREE.Group();
  roomLightsGroup.name = 'fx_room_lights';
  const roomLightRigs: RoomLightRig[] = [];

  const HERO_CORE_PRIORITY_TYPES = new Set<RoomType>([
    'living',
    'living_dining',
    'dining',
    'master_bedroom',
    'entry',
    'hallway',
  ]);
  const heroCoreLightRoomIds = heroMode
    ? (() => {
        const sorted = [...compiled.roomMetrics].sort((a, b) => {
          const aPri = HERO_CORE_PRIORITY_TYPES.has(a.type) ? 1 : 0;
          const bPri = HERO_CORE_PRIORITY_TYPES.has(b.type) ? 1 : 0;
          if (aPri !== bPri) return bPri - aPri;
          return b.areaSqm - a.areaSqm || a.id.localeCompare(b.id);
        });
        const priorityCount = sorted.filter((r) => HERO_CORE_PRIORITY_TYPES.has(r.type)).length;
        const limit = clamp(Math.max(4, priorityCount), 4, 6);
        return new Set(sorted.slice(0, limit).map((r) => r.id));
      })()
    : null;

  for (const rm of compiled.roomMetrics) {
    const roomSpec = roomMap.get(rm.id);
    const isPool = Boolean(roomSpec && isSwimmingPoolRoom(roomSpec));
    const floorElevMm = roomSpec?.floorElevationMm ?? 0;
    const lightDistance = clamp(Math.sqrt(rm.areaSqm) * 1.62, 3.8, 6.2);

    let pointLight: THREE.PointLight | null = null;
    if (!heroCoreLightRoomIds || heroCoreLightRoomIds.has(rm.id)) {
      pointLight = new THREE.PointLight(isPool ? 0x22b8eb : 0xffcf94, 0, lightDistance, 1.65);
      pointLight.name = `room_light_${rm.id}`;
      pointLight.userData = { roomId: rm.id, areaSqm: rm.areaSqm, isPoolLight: isPool };
      pointLight.castShadow = false;
      pointLight.shadow.mapSize.set(activeShadowBudget.shadowMapSize, activeShadowBudget.shadowMapSize);
      pointLight.shadow.camera.near = 0.15;
      pointLight.shadow.camera.far = lightDistance;
      pointLight.shadow.bias = -0.0015;
      pointLight.shadow.normalBias = 0.018;
      pointLight.shadow.radius = 2;
      pointLight.visible = heroMode;
      pointLight.position.set(
        mm(rm.centroidMm[0]),
        isPool ? mm(floorElevMm) + 0.36 : mm(Math.min(2300, rm.ceilingHeightMm - 350)),
        mm(rm.centroidMm[1])
      );
      roomLightsGroup.add(pointLight);
    }

    let floorPoolMesh: THREE.Mesh | null = null;
    let floorPoolMat: THREE.MeshBasicMaterial | null = null;
    if (radialGlowTex && !isPool) {
      const poolRadius = Math.max(1.3, Math.sqrt(rm.areaSqm) * 0.72);
      const poolGeo = trackGeo(buildRoomClippedFloorPoolGeometry(roomSpec?.polygon, rm.centroidMm, poolRadius));
      floorPoolMat = fxBasicMat(0xffcf94, 0, { map: radialGlowTex, blending: THREE.AdditiveBlending, poly: -3 });
      floorPoolMesh = new THREE.Mesh(poolGeo, floorPoolMat);
      floorPoolMesh.rotation.x = -Math.PI / 2;
      floorPoolMesh.position.set(mm(rm.centroidMm[0]), mm(floorElevMm) + 0.020, mm(rm.centroidMm[1]));
      floorPoolMesh.renderOrder = 4;
      floorPoolMesh.visible = false;
      roomLightsGroup.add(floorPoolMesh);
    }

    const boundFixture = compiled.resolvedItems.find(
      (i) => i.spec.roomId === rm.id && (i.asset.id === 'ceiling_light' || i.asset.id === 'pendant_light')
    );
    let ceilingHaloMesh: THREE.Mesh | null = null;
    let ceilingHaloMat: THREE.MeshBasicMaterial | null = null;
    if (boundFixture && radialGlowTex) {
      const haloRadius = boundFixture.asset.id === 'pendant_light' ? 0.54 : 0.44;
      const haloYmm =
        boundFixture.asset.id === 'pendant_light'
          ? Math.max(1850, boundFixture.elevationMm - boundFixture.size.height - 20)
          : rm.ceilingHeightMm - 120;
      const haloGeo = trackGeo(new THREE.PlaneGeometry(haloRadius * 2, haloRadius * 2));
      ceilingHaloMat = fxBasicMat(0xffcf94, 0, { map: radialGlowTex, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
      ceilingHaloMesh = new THREE.Mesh(haloGeo, ceilingHaloMat);
      ceilingHaloMesh.rotation.x = -Math.PI / 2;
      ceilingHaloMesh.position.set(mm(boundFixture.worldCenterMm.x), mm(haloYmm), mm(boundFixture.worldCenterMm.z));
      ceilingHaloMesh.renderOrder = 3;
      ceilingHaloMesh.visible = false;
      roomLightsGroup.add(ceilingHaloMesh);
    }

    roomLightRigs.push({
      roomId: rm.id, areaSqm: rm.areaSqm, pointLight, floorPoolMesh, floorPoolMat, ceilingHaloMesh, ceilingHaloMat,
      targetFactor: 0, levelTrack: createScalarEaseTrack(0, LIGHT_TRANSITION_DURATION_SEC),
      currentIntensity: 0, currentPoolOpacity: 0, currentHaloOpacity: 0, currentColor: new THREE.Color(0xffcf94),
    });
  }
  root.add(roomLightsGroup);

  // =========================================================================
  // 6. 3D 电动开合高定双层蛇形窗帘子系统
  // =========================================================================
  const curtainSubsystem = createResidentialCurtainSubsystem({
    compiled,
    wallMap,
    wallGeoMap,
    boundsCenter,
    moonlightTex,
    curtainTransitionDurationSec: CURTAIN_TRANSITION_DURATION_SEC,
    resolveWallInteriorSide,
    getRoomCeilingHeightMm,
    makeSmartGroup: (name, kind, entityId, pos, rotY, extraUserData) =>
      makeSmartGroup(name, kind, entityId, pos, rotY, extraUserData),
  });
  const curtainsGroup = curtainSubsystem.curtainsGroup;
  const curtainRigs: CurtainRig[] = curtainSubsystem.curtainRigs;
  const curtainRigByOpeningId = curtainSubsystem.curtainRigByOpeningId;
  root.add(curtainsGroup);

  // =========================================================================
  // 7. 3D 空调硬件与送风系统
  // =========================================================================
  const acGroup = new THREE.Group();
  acGroup.name = 'fx_ac_airflow';
  const acRigsByItemId = new Map<string, AcRig>();
  const centralAcRigsByRoomId = new Map<string, AcRig>();
  const splitFallbackAcRigsByRoomId = new Map<string, AcRig>();

  const acSoffitMat = fxStdMat(0x262a33, 0.36, 0.48);
  const acVentSlotMat = fxStdMat(0x0e1116, 0.42, 0.38);
  const acSplitBodyMat = fxStdMat(0xf4f2ed, 0.28, 0.06);
  const acSplitTrimMat = fxStdMat(0xb2b8c0, 0.28, 0.72);
  const centralAcBlockedByWall = new Map<string, Array<{ roomId: string; s0: number; s1: number }>>();

  const findBestAcWallMount = (
    roomId: string,
    centroidMm: Vec2Mm
  ): {
    wallId: string; mountSMm: number; xMm: number; yMm: number;
    normal: Vec2Mm; rotationY: number; usableLenMm: number;
  } | null => {
    const existingWallAc = compiled.resolvedItems.find(
      (i) => i.asset.id === 'ac_wall_indoor' && i.spec.roomId === roomId && i.spec.placement.mode === 'wall_attach'
    );
    if (existingWallAc && existingWallAc.spec.placement.mode === 'wall_attach') {
      const wId = existingWallAc.spec.placement.wallId;
      const wall = wallMap.get(wId);
      const wg = wallGeoMap.get(wId);
      if (wall && wg) {
        const mountSMm = clamp(
          (existingWallAc.xMm - wall.start[0]) * wg.tx + (existingWallAc.yMm - wall.start[1]) * wg.ty,
          420,
          wg.length - 420
        );
        return {
          wallId: wId, mountSMm, xMm: existingWallAc.xMm, yMm: existingWallAc.yMm,
          normal: [Math.sin(existingWallAc.rotationRad), Math.cos(existingWallAc.rotationRad)],
          rotationY: existingWallAc.rotationRad, usableLenMm: Math.min(wg.length - 360, 1450),
        };
      }
    }

    let best: {
      score: number; wallId: string; mountSMm: number; xMm: number; yMm: number;
      normal: Vec2Mm; rotationY: number; usableLenMm: number;
    } | null = null;

    for (const wall of compiled.spec.walls) {
      if (wall.type === 'half') continue;
      const geo = wallGeoMap.get(wall.id);
      if (!geo || geo.length < 1300) continue;

      const spans = computeWallFreeSpans(wall.id, geo.length, 220, 150);
      const targetRoom = roomMap.get(roomId);

      for (const [rawS0, rawS1] of spans) {
        if (rawS1 - rawS0 < 1100) continue;
        const candidatePairs: Array<{ s0: number; s1: number; normal: Vec2Mm }> = [];
        if (targetRoom && targetRoom.polygon.length >= 3) {
          for (const normal of [geo.normalRight, geo.normalLeft] as const) {
            const clipped = clipWallSpanToRoomContour(
              wall.start, [geo.tx, geo.ty], normal, rawS0, rawS1, geo.thickness / 2 + 24, targetRoom.polygon,
              {
                endClearanceMm: 140, minLengthMm: 900, deepProbeExtraMm: 85,
                blockingWalls: blockingWallSegments, excludeWallId: wall.id, wallCrossingPadMm: 28,
              }
            );
            for (const [cs0, cs1] of clipped) candidatePairs.push({ s0: cs0, s1: cs1, normal });
          }
        } else {
          const projS0 = (centroidMm[0] - wall.start[0]) * geo.tx + (centroidMm[1] - wall.start[1]) * geo.ty;
          const ms = clamp(projS0, rawS0 + 520, rawS1 - 520);
          const mpx = wall.start[0] + geo.tx * ms, mpy = wall.start[1] + geo.ty * ms;
          const rr = findRoomAtProbe(mpx, mpy, geo.normalRight, geo.thickness, compiled.spec.rooms);
          const lr = findRoomAtProbe(mpx, mpy, geo.normalLeft, geo.thickness, compiled.spec.rooms);
          const mn = rr?.id === roomId ? geo.normalRight : lr?.id === roomId ? geo.normalLeft : null;
          if (mn) candidatePairs.push({ s0: rawS0, s1: rawS1, normal: mn });
        }

        for (const { s0, s1, normal: matchNormal } of candidatePairs) {
          const spanLen = s1 - s0;
          if (spanLen < 900) continue;
          const halfMargin = Math.min(520, spanLen * 0.45);
          const projS = (centroidMm[0] - wall.start[0]) * geo.tx + (centroidMm[1] - wall.start[1]) * geo.ty;
          const mountS = clamp(projS, s0 + halfMargin, s1 - halfMargin);
          const mx = wall.start[0] + geo.tx * mountS, my = wall.start[1] + geo.ty * mountS;
          const distToCentroid = Math.hypot(mx - centroidMm[0], my - centroidMm[1]);
          const interiorBonus = wall.type === 'interior' ? 1200 : wall.type === 'partition' ? 700 : 0;
          const viewBonus = matchNormal[0] * 360 + matchNormal[1] * 420;
          const score = interiorBonus + viewBonus + Math.min(spanLen, 2600) * 0.35 - distToCentroid * 0.4;

          if (!best || score > best.score) {
            const surfaceOffset = geo.thickness / 2;
            best = {
              score, wallId: wall.id, mountSMm: mountS,
              xMm: mx + matchNormal[0] * surfaceOffset, yMm: my + matchNormal[1] * surfaceOffset,
              normal: matchNormal, rotationY: facingToRotationY(matchNormal[0], matchNormal[1]),
              usableLenMm: spanLen,
            };
          }
        }
      }
    }
    return best;
  };

  const mountAc = (host: THREE.Group, roomId: string, outlet: ReturnType<typeof unitOutlet>, wallId?: string) => {
    acGroup.add(host);
    return mountRoomAirflow(
      { host, polygon: roomMap.get(roomId)?.polygon, walls: getPreparedWallBoxes() },
      { trackGeo, trackMat }, outlet, wallId
    );
  };

  const createAcRigForWallUnit = (resolved: ResolvedItem): AcRig => {
    const g = new THREE.Group();
    g.position.set(mm(resolved.xMm), mm(resolved.elevationMm), mm(resolved.yMm));
    g.rotation.y = resolved.rotationRad;
    const hostWallId = resolved.spec.placement.mode === 'wall_attach' ? resolved.spec.placement.wallId : undefined;
    const { width, height, depth } = resolved.size;
    return mountAc(g, resolved.spec.roomId ?? '', unitOutlet(mm(width), mm(height), mm(depth)), hostWallId);
  };

  const createCentralAcRig = (
    roomId: string, roomType: RoomType, centroidMm: Vec2Mm, ceilingHeightMm: number
  ): AcRig | null => {
    const mount = findBestAcWallMount(roomId, centroidMm);
    if (!mount) return null;
    const g = makeSmartGroup(`ac_central_${roomId}`, 'ac_unit', roomId, [mm(mount.xMm), mm(ceilingHeightMm - 150), mm(mount.yMm)], mount.rotationY);
    const frameH = 0.076, frameD = 0.034;
    const targetLenM =
      roomType === 'living' || roomType === 'living_dining'
        ? clamp(mm(mount.usableLenMm * 0.44), 1.08, 1.32)
        : clamp(mm(mount.usableLenMm * 0.44), 0.78, 1.02);

    const halfReserveMm = Math.round(targetLenM * 1000 * 0.5) + 150;
    const blockedList = centralAcBlockedByWall.get(mount.wallId) ?? [];
    blockedList.push({ roomId, s0: mount.mountSMm - halfReserveMm, s1: mount.mountSMm + halfReserveMm });
    centralAcBlockedByWall.set(mount.wallId, blockedList);

    const bezelMesh = fxMesh(g, new THREE.BoxGeometry(targetLenM + 0.048, frameH, frameD), acSoffitMat, 0, [0, 0, frameD * 0.5]);
    bezelMesh.castShadow = false;
    bezelMesh.receiveShadow = true;

    const ventH = 0.048;
    fxMesh(g, new THREE.BoxGeometry(targetLenM, ventH, 0.012), acVentSlotMat, 0, [0, -0.002, frameD + 0.002]);
    const bladeGeo = trackGeo(new THREE.BoxGeometry(targetLenM - 0.036, 0.0055, 0.014));
    fxMesh(g, bladeGeo, acSplitTrimMat, 0, [0, 0.008, frameD + 0.005], { untrackGeo: true });
    fxMesh(g, bladeGeo, acSplitTrimMat, 0, [0, -0.012, frameD + 0.005], { untrackGeo: true });
    fxMesh(g, new THREE.BoxGeometry(0.007, ventH - 0.006, 0.014), acSoffitMat, 0, [0, -0.002, frameD + 0.005]);
    fxMesh(g, new THREE.BoxGeometry(targetLenM + 0.16, frameH + 0.16, frameD + 0.16), invisibleHitMat, 0, [0, 0, frameD * 0.5 + 0.03]);

    return mountAc(g, roomId, { width: targetLenM * 0.9, y: -0.002, z: frameD + 0.014, reach: 1.54 }, mount.wallId);
  };

  const createFallbackWallSplitAcRig = (roomId: string, centroidMm: Vec2Mm): AcRig | null => {
    const mount = findBestAcWallMount(roomId, centroidMm);
    if (!mount) return null;
    const g = makeSmartGroup(`ac_split_${roomId}`, 'ac_unit', roomId, [mm(mount.xMm), mm(2150), mm(mount.yMm)], mount.rotationY);
    const wM = 0.98, hM = 0.3, dM = 0.23;

    const shape = new THREE.Shape();
    shape.moveTo(0, 0);
    shape.lineTo(0, hM);
    shape.lineTo(dM * 0.8, hM);
    shape.lineTo(dM * 0.95, hM * 0.76);
    shape.lineTo(dM * 0.98, hM * 0.24);
    shape.lineTo(dM * 0.88, hM * 0.13);
    shape.lineTo(dM * 0.72, hM * 0.13);
    shape.lineTo(dM * 0.72, 0);
    shape.closePath();

    const bodyGeo = trackGeo(new THREE.ExtrudeGeometry(shape, { depth: wM, bevelEnabled: false }));
    bodyGeo.translate(0, 0, -wM / 2);
    bodyGeo.rotateY(-Math.PI / 2);
    const bodyMesh = new THREE.Mesh(bodyGeo, acSplitBodyMat);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    g.add(bodyMesh);

    fxMesh(g, new THREE.BoxGeometry(wM * 0.86, 0.01, dM * 0.18), acSplitTrimMat, 0, [0, hM * 0.06, dM * 0.82]);
    fxMesh(g, new THREE.BoxGeometry(wM * 0.92, 0.008, 0.008), acSplitTrimMat, 0, [0, hM * 0.32, dM * 0.975]);
    fxMesh(g, new THREE.BoxGeometry(wM + 0.14, hM + 0.14, dM + 0.14), invisibleHitMat, 0, [0, hM * 0.5, dM * 0.5]);

    return mountAc(g, roomId, { width: wM * 0.86, y: hM * 0.06, z: dM * 0.92, reach: 1.35 }, mount.wallId);
  };

  const roomsWithJsonWallAc = new Set<string>();
  for (const resolved of compiled.resolvedItems) {
    if (resolved.asset.id === 'ac_wall_indoor') {
      acRigsByItemId.set(resolved.spec.id, createAcRigForWallUnit(resolved));
      if (resolved.spec.roomId) roomsWithJsonWallAc.add(resolved.spec.roomId);
    }
  }
  for (const rm of compiled.roomMetrics) {
    const centralRig = createCentralAcRig(rm.id, rm.type, rm.centroidMm, rm.ceilingHeightMm);
    if (centralRig) centralAcRigsByRoomId.set(rm.id, centralRig);
    if (!roomsWithJsonWallAc.has(rm.id)) {
      const splitRig = createFallbackWallSplitAcRig(rm.id, rm.centroidMm);
      if (splitRig) splitFallbackAcRigsByRoomId.set(rm.id, splitRig);
    }
  }
  root.add(acGroup);

  // =========================================================================
  // 8 & 10. 模型级电视影音与智能家电特效子系统
  // =========================================================================
  const modelSpecialsFx = createModelSpecialsFxSubsystem({ compiled, roomMap, heroMode, radialGlowTex });
  root.add(modelSpecialsFx.tvGroup);

  // =========================================================================
  // 9. 智能安防全息态势层 (fx_security)
  // =========================================================================
  const securityFx = createSecurityFxSubsystem({
    compiled,
    builders,
    wallMap,
    wallGeoMap,
    roomMap,
    roomMetricMap,
    openingMap,
    boundsCenter,
    getPreparedWallBoxes,
  });
  root.add(securityFx.securityGroup);
  root.add(modelSpecialsFx.deviceSpecialsGroup);

  // =========================================================================
  // 11. 物理方向感太阳光/月光束层 (fx_solar_beams)
  // =========================================================================
  const solarBeamsGroup = new THREE.Group();
  solarBeamsGroup.name = 'fx_solar_beams';
  solarBeamsGroup.visible = false;
  root.add(solarBeamsGroup);

  const solarBeamRigs: SolarBeamRig[] = [];
  for (const opening of compiled.spec.openings) {
    if (opening.type !== 'standard_window' && opening.type !== 'bay_window' && opening.type !== 'floor_window') continue;
    const wall = wallMap.get(opening.wallId);
    const wallGeo = wallGeoMap.get(opening.wallId);
    if (!wall || !wallGeo) continue;

    const dim = getOpeningDimensions(opening, standards);
    const wx = wall.start[0] + wallGeo.tx * opening.offsetAlongWall;
    const wy = wall.start[1] + wallGeo.ty * opening.offsetAlongWall;
    const { inwardNormal, interiorRoom } = resolveWallInteriorSide(wallGeo, wx, wy, compiled.spec.rooms, boundsCenter);
    const floorElevMm = interiorRoom?.floorElevationMm ?? 0;

    const rootGroup = new THREE.Group();
    rootGroup.name = `solar_beam_${opening.id}`;
    rootGroup.position.set(mm(wx), 0, mm(wy));
    rootGroup.rotation.y = facingToRotationY(inwardNormal[0], inwardNormal[1]);
    rootGroup.visible = false;

    const winWidthM = mm(dim.width);
    const paneCount = winWidthM >= 2.2 ? 3 : winWidthM >= 1.25 ? 2 : 1;
    const hasTransom = opening.type === 'floor_window' || dim.height >= 1900;

    const floorPatchGeo = buildDynamicQuadGeometry();
    const floorPatchMat = trackMat(createSunlitFloorPoolMaterial(paneCount, hasTransom));
    const floorPatchMesh = fxMesh(rootGroup, floorPatchGeo, floorPatchMat, 5, undefined, { frustumCulled: false });
    floorPatchMesh.name = 'solar_floor_pool';
    const shaftGeo = createVolumetricSunShaftGeometry();
    const shaftMat = trackMat(createVolumetricSunShaftMaterial(paneCount));
    const shaftMesh = fxMesh(rootGroup, shaftGeo, shaftMat, 6, undefined, { frustumCulled: false });
    shaftMesh.name = 'solar_volumetric_shaft';

    solarBeamsGroup.add(rootGroup);
    solarBeamRigs.push({
      openingId: opening.id, wallId: opening.wallId, wxMm: wx, wyMm: wy, inwardNormal,
      wallHalfThickMm: wallGeo.thickness * 0.5, sillHeightMm: dim.sillHeight, floorY: mm(floorElevMm),
      winWidthM, sillAboveFloorM: mm(Math.max(0, dim.sillHeight - floorElevMm)),
      windowTopAboveFloorM: mm(Math.max(300, dim.sillHeight + dim.height - floorElevMm)),
      rootGroup, floorPatchMesh, floorPatchGeo, floorPatchMat, shaftMesh, shaftGeo, shaftMat,
      currentStrength: 0, currentColor: new THREE.Color(0xffcf88), hasSolarState: false,
      lastSunX: Number.NaN, lastSunZ: Number.NaN, lastElev: Number.NaN, lastOpen: Number.NaN, lastWallCut: -1,
    });
  }

  // =========================================================================
  // 12 & 13. 建筑级暗藏线性灯带层 + 无主灯照明系统层
  // =========================================================================
  const archLightingFx = createArchLightingFxSubsystem({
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
  });
  root.add(archLightingFx.archStripsGroup);
  root.add(archLightingFx.accentLightsGroup);
  root.add(archLightingFx.noMainLightingGroup);

  // =========================================================================
  // 14 & 15. 全屋水地暖 & Wi-Fi 空间覆盖子系统
  // =========================================================================
  const floorHeatingFx = createFloorHeatingFxSubsystem({
    compiled, roomMap, invisibleHitMat, manifoldBodyMat: acSplitBodyMat, findBestWallMount: findBestAcWallMount,
  });
  root.add(floorHeatingFx.root);

  const wifiCoverageFx = createWifiCoverageFxSubsystem({ compiled, roomMap, radialGlowTex });
  root.add(wifiCoverageFx.hardwareLedGroup);
  root.add(wifiCoverageFx.hardwareHaloGroup);
  root.add(wifiCoverageFx.coverageGroup);

  // =========================================================================
  // 静态特效硬件合批 + 隐形点击热区移至 Layer 2
  // =========================================================================
  root.updateMatrixWorld(true);
  for (const curtain of curtainRigs) {
    mergeGroupMeshesByMaterial(curtain.rodGroup, { disposeOriginals: false, onCreatedGeometry: trackGeo });
  }
  for (const rig of centralAcRigsByRoomId.values()) {
    mergeGroupMeshesByMaterial(rig.group, {
      keepPredicate: (mesh) => mesh.parent === rig.airflowGroup,
      disposeOriginals: false, onCreatedGeometry: trackGeo,
    });
  }
  if (heroMode) {
    mergeGroupMeshesByMaterial(baseboardGroup, { disposeOriginals: false, onCreatedGeometry: trackGeo });
    baseboardSegments.length = 0;
  } else if (baseboardSegments.length >= 2) {
    const bbBuckets = new Map<string, BaseboardSegment[]>();
    for (const seg of baseboardSegments) {
      const k = `${seg.wallId}|${seg.stripTopMm}`;
      (bbBuckets.get(k) ?? bbBuckets.set(k, []).get(k)!).push(seg);
    }
    const mergedBbSegments: BaseboardSegment[] = [];
    for (const list of bbBuckets.values()) {
      const mergedStrip = replaceWithMergedMeshes(list.map((s) => s.stripMesh), baseboardGroup, { singleOnly: true })?.[0];
      if (!mergedStrip) { mergedBbSegments.push(...list); continue; }
      const washes = list.map((s) => s.washMesh).filter((m): m is THREE.Mesh => m !== null);
      const mergedWash = replaceWithMergedMeshes(washes, baseboardGroup, { singleOnly: true })?.[0] ?? list[0].washMesh;
      mergedBbSegments.push({ wallId: list[0].wallId, stripTopMm: list[0].stripTopMm, stripMesh: mergedStrip, washMesh: mergedWash });
    }
    baseboardSegments.splice(0, baseboardSegments.length, ...mergedBbSegments);
  }
  archLightingFx.mergeStaticMeshes();
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.material === invisibleHitMat) obj.layers.set(2);
  });

  const centralAcStaticBatch = createDynamicStaticBatch();
  const curtainRodStaticBatch = createDynamicStaticBatch();
  const baseboardFullStaticBatch = createDynamicStaticBatch();
  const centralAcStaticMats = new Set<THREE.Material>([acSoffitMat, acVentSlotMat]);

  const tmpColorA = new THREE.Color();
  const shadowWinnerIds = new Set<string>();
  const shadowCandidates: RoomLightRig[] = [];
  const curtainStateByOpeningId = new Map<string, SmartHomeState['curtains'][number]>();
  const roomAcStateMap = new Map<string, SmartHomeState['acs'][number]>();
  const activeWallAcIds = new Set<string>();
  const roomLightStats = new Map<string, { count: number; sumB: number; sumK: number }>();

  let initialized = false;
  let lastAcLightBg: boolean | null = null;
  let wasHoldDark = false;
  let wasPointShadowsFrozen = false;
  const baseboardTrack = createScalarEaseTrack(0, LIGHT_TRANSITION_DURATION_SEC);
  const visualOnlyGroups: THREE.Object3D[] = [
    baseboardGroup,
    curtainsGroup,
    acGroup,
    securityFx.securityGroup,
    modelSpecialsFx.deviceSpecialsGroup,
    solarBeamsGroup,
    archLightingFx.archStripsGroup,
    archLightingFx.noMainLightingGroup,
    floorHeatingFx.root,
    wifiCoverageFx.hardwareLedGroup,
    wifiCoverageFx.hardwareHaloGroup,
    wifiCoverageFx.coverageGroup,
  ];

  const update: SmartEffectsController['update'] = (
    state,
    dtSec,
    elapsedSec,
    theme,
    cutWallIds,
    solar,
    wifiCoverageVisible = true,
    qualityTier,
    morphOpts
  ) => {
    const holdDark = Boolean(morphOpts?.holdDark);
    const freezePointLightShadows = Boolean(morphOpts?.freezePointLightShadows);
    if (holdDark) {
      wasHoldDark = true;
      for (const grp of visualOnlyGroups) grp.visible = false;
      for (const rig of roomLightRigs) {
        if (rig.pointLight) {
          rig.pointLight.intensity = 0;
          if (rig.pointLight.castShadow && freezePointLightShadows) {
            rig.pointLight.shadow.autoUpdate = false;
            rig.pointLight.shadow.needsUpdate = false;
            wasPointShadowsFrozen = true;
          }
        }
        if (rig.floorPoolMesh) rig.floorPoolMesh.visible = false;
        if (rig.ceilingHaloMesh) rig.ceilingHaloMesh.visible = false;
      }
      for (const child of archLightingFx.accentLightsGroup.children) {
        if (child instanceof THREE.PointLight) child.intensity = 0;
      }
      for (const child of modelSpecialsFx.tvGroup.children) {
        let hasPointLight = false;
        for (const sub of child.children) {
          if (sub instanceof THREE.PointLight) {
            sub.intensity = 0;
            hasPointLight = true;
          }
        }
        if (!hasPointLight) {
          child.visible = false;
        }
      }
      return;
    }
    if (wasHoldDark) {
      wasHoldDark = false;
      for (const grp of visualOnlyGroups) grp.visible = true;
    }
    if (!heroMode && qualityTier !== undefined) {
      const nextBudget = resolveRoomShadowBudget(qualityTier);
      if (
        nextBudget.maxShadowLights !== activeShadowBudget.maxShadowLights ||
        nextBudget.shadowMapSize !== activeShadowBudget.shadowMapSize
      ) {
        const sizeChanged = nextBudget.shadowMapSize !== activeShadowBudget.shadowMapSize;
        activeShadowBudget = nextBudget;
        if (sizeChanged) {
          for (const rig of roomLightRigs) {
            if (!rig.pointLight) continue;
            rig.pointLight.shadow.mapSize.set(activeShadowBudget.shadowMapSize, activeShadowBudget.shadowMapSize);
            rig.pointLight.shadow.map?.dispose();
            rig.pointLight.shadow.map = null;
          }
        }
      }
    }
    const isFirstFrame = !initialized;
    const safeElapsed = Number.isFinite(elapsedSec) ? elapsedSec : 0;
    const lerpFast = initialized ? expLerpFactor(4.5, dtSec) : 1;
    const lerpSmooth = initialized ? expLerpFactor(2.4, dtSec) : 1;
    initialized = true;

    const isNight = theme === 'night';
    const isMist = theme === 'mist';
    const isSunny = theme === 'sunny';
    const isSunset = theme === 'sunset';
    const isDark = isNight || isSunset;
    const isLightBg = isSunny || isMist;
    const isCinema = state.activeScene === 'cinema';
    const cutHeightMm = standards.architecture.cutawayWallHeight;

    // 4. 踢脚线微光
    const targetBaseboardLevel =
      state.baseboardStrip.on && isDark ? clamp(state.baseboardStrip.brightness / 100, 0, 1) : 0;
    const curBaseboard = stepScalarEaseTrack(baseboardTrack, targetBaseboardLevel, dtSec, LIGHT_TRANSITION_DURATION_SEC, isFirstFrame);
    const baseboardVisible = curBaseboard > 0.008;
    baseboardGroup.visible = baseboardVisible;
    if (baseboardVisible) {
      baseboardMat.opacity = clamp(curBaseboard * (isNight ? (isCinema ? 0.44 : 0.34) : 0.2), 0, 0.48);
      if (baseboardWashMat) {
        baseboardWashMat.opacity = clamp(curBaseboard * (isNight ? (isCinema ? 0.24 : 0.16) : 0.09), 0, 0.28);
      }
      for (const seg of baseboardSegments) {
        const hiddenByCut = cutWallIds.has(seg.wallId) && seg.stripTopMm > cutHeightMm;
        seg.stripMesh.visible = !hiddenByCut;
        if (seg.washMesh) seg.washMesh.visible = !hiddenByCut;
      }
    }
    if (!heroMode && baseboardSegments.length >= 2) {
      syncDynamicStaticBatch(
        baseboardFullStaticBatch, baseboardGroup, baseboardVisible && cutWallIds.size === 0, baseboardSegments.length,
        () => {
          const out: THREE.Mesh[] = [];
          for (const seg of baseboardSegments) {
            if (seg.stripMesh.visible) out.push(seg.stripMesh);
            if (seg.washMesh && seg.washMesh.visible) out.push(seg.washMesh);
          }
          return out;
        }
      );
    }

    // 5. 分房间实时照明与柔光晕
    for (const acc of roomLightStats.values()) { acc.count = 0; acc.sumB = 0; acc.sumK = 0; }
    for (let i = 0; i < state.lights.length; i++) {
      const l = state.lights[i];
      if (!l.on) continue;
      let acc = roomLightStats.get(l.roomId);
      if (!acc) { acc = { count: 0, sumB: 0, sumK: 0 }; roomLightStats.set(l.roomId, acc); }
      acc.count += 1;
      acc.sumB += clamp(l.brightness, 10, 100);
      acc.sumK += l.kelvin;
    }

    const isNoMainMode = state.lightingDesignMode === 'no_main_light';
    const lightThemeFactor = isNight ? 2.85 : isSunset ? 1.15 : isMist ? 0.36 : 0.18;
    const poolThemeFactor = (isNight ? 0.38 : isSunset ? 0.2 : isMist ? 0.08 : 0.04) * (isNoMainMode ? 0.62 : 1);
    const haloThemeFactor = isNoMainMode ? 0 : isNight ? 0.72 : isSunset ? 0.38 : 0.18;

    for (const rig of roomLightRigs) {
      const stats = roomLightStats.get(rig.roomId);
      const isPoolRig = Boolean(rig.pointLight?.userData?.isPoolLight);
      let targetFactor = 0;
      let targetHex = isPoolRig ? 0x24b8ec : 0xffdba8;
      if (stats && stats.count > 0) {
        targetFactor = stats.sumB / stats.count / 100;
        targetHex = isPoolRig ? 0x24b8ec : kelvinToHex(stats.sumK / stats.count);
      }

      const smoothedFactor = stepScalarEaseTrack(rig.levelTrack, targetFactor, dtSec, LIGHT_TRANSITION_DURATION_SEC, isFirstFrame);
      rig.currentIntensity = 2.65 * smoothedFactor * lightThemeFactor;
      rig.currentPoolOpacity = smoothedFactor * poolThemeFactor * (rig.pointLight ? 1 : 1.18);
      rig.currentHaloOpacity = smoothedFactor * haloThemeFactor;

      tmpColorA.setHex(targetHex);
      if (isFirstFrame) rig.currentColor.copy(tmpColorA);
      else rig.currentColor.lerp(tmpColorA, lerpSmooth);

      rig.targetFactor = targetFactor;
      if (rig.pointLight) {
        rig.pointLight.intensity = rig.currentIntensity > 0.01 ? rig.currentIntensity : 0;
        rig.pointLight.color.copy(rig.currentColor);
        rig.pointLight.visible = heroMode || targetFactor > 0 || rig.currentIntensity > 0.01;
      }
      if (rig.floorPoolMesh && rig.floorPoolMat) {
        rig.floorPoolMat.color.copy(rig.currentColor);
        rig.floorPoolMat.opacity = rig.currentPoolOpacity;
        rig.floorPoolMesh.visible = rig.currentPoolOpacity > 0.004;
      }
      if (rig.ceilingHaloMesh && rig.ceilingHaloMat) {
        rig.ceilingHaloMat.color.copy(rig.currentColor);
        rig.ceilingHaloMat.opacity = rig.currentHaloOpacity;
        rig.ceilingHaloMesh.visible = rig.currentHaloOpacity > 0.004;
      }
    }

    if (freezePointLightShadows) {
      // During active 2D<->3D morph: freeze castShadow assignment & pause 6-face cubemap shadow passes
      // so NUM_POINT_LIGHT_SHADOWS stays invariant and no mid-morph 33ms cubemap bake drops occur (#665).
      wasPointShadowsFrozen = true;
      for (const rig of roomLightRigs) {
        if (rig.pointLight && rig.pointLight.castShadow) {
          rig.pointLight.shadow.autoUpdate = false;
          rig.pointLight.shadow.needsUpdate = false;
        }
      }
    } else if (activeShadowBudget.maxShadowLights > 0 && isDark) {
      shadowCandidates.length = 0;
      for (const rig of roomLightRigs) {
        if (rig.pointLight && rig.pointLight.visible && (rig.targetFactor > 0 || rig.currentIntensity > 0.05)) {
          shadowCandidates.push(rig);
        }
      }
      shadowCandidates.sort((a, b) => {
        const activeDiff = (b.targetFactor > 0 ? 1 : 0) - (a.targetFactor > 0 ? 1 : 0);
        if (activeDiff !== 0) return activeDiff;
        if (Math.abs(b.areaSqm - a.areaSqm) > 0.01) return b.areaSqm - a.areaSqm;
        if (Math.abs(b.targetFactor - a.targetFactor) > 0.001) return b.targetFactor - a.targetFactor;
        return a.roomId.localeCompare(b.roomId);
      });
      shadowWinnerIds.clear();
      const limit = Math.min(shadowCandidates.length, activeShadowBudget.maxShadowLights);
      for (let i = 0; i < limit; i++) shadowWinnerIds.add(shadowCandidates[i].roomId);
      for (const rig of roomLightRigs) {
        if (!rig.pointLight) continue;
        const shouldCast = shadowWinnerIds.has(rig.roomId);
        if (rig.pointLight.castShadow !== shouldCast) rig.pointLight.castShadow = shouldCast;
        if (wasPointShadowsFrozen && shouldCast) {
          rig.pointLight.shadow.autoUpdate = true;
          rig.pointLight.shadow.needsUpdate = true;
        }
      }
      wasPointShadowsFrozen = false;
    } else {
      for (const rig of roomLightRigs) {
        if (rig.pointLight) {
          if (rig.pointLight.castShadow) rig.pointLight.castShadow = false;
          if (wasPointShadowsFrozen) rig.pointLight.shadow.autoUpdate = true;
        }
      }
      wasPointShadowsFrozen = false;
    }

    // 6. 窗帘
    curtainStateByOpeningId.clear();
    for (const c of state.curtains) curtainStateByOpeningId.set(c.openingId, c);
    curtainSubsystem.update({
      state, dtSec, elapsedSec, theme, cutWallIds, cutHeightMm, lerpSmooth, isFirstFrame,
      hasActiveSolarBeam: Boolean(solar && solar.elevationDeg > 0.5 && solar.intensity > 0.05),
      curtainTransitionDurationSec: CURTAIN_TRANSITION_DURATION_SEC,
      stepTrack: stepScalarEaseTrack,
    });
    syncDynamicStaticBatch(
      curtainRodStaticBatch, curtainsGroup, cutWallIds.size === 0 && curtainRigs.length >= 2, curtainRigs.length,
      () =>
        collectMeshesFromRoots(
          curtainRigs.filter((c) => c.rootGroup.visible).map((c) => c.rodGroup),
          (m) => m.material === curtainSubsystem.trackMat || m.material === curtainSubsystem.motorMat
        )
    );

    // 7. 空调系统
    const isCentralAc = state.acDesignMode === 'central';
    roomAcStateMap.clear();
    for (const ac of state.acs) {
      const prev = roomAcStateMap.get(ac.roomId);
      if (!prev || (!prev.on && ac.on)) roomAcStateMap.set(ac.roomId, ac);
    }

    if (lastAcLightBg !== isLightBg) {
      lastAcLightBg = isLightBg;
      if (isLightBg) {
        acSoffitMat.color.setHex(0xd8d4cc); acSoffitMat.metalness = 0.22; acSoffitMat.roughness = 0.48;
      } else {
        acSoffitMat.color.setHex(0x262a33); acSoffitMat.metalness = 0.5; acSoffitMat.roughness = 0.36;
      }
    }

    activeWallAcIds.clear();
    for (const ac of state.acs) {
      if (!isCentralAc && ac.itemId && acRigsByItemId.has(ac.itemId)) {
        activeWallAcIds.add(ac.itemId);
        acRigsByItemId.get(ac.itemId)!.update(true, ac.on, ac.mode, safeElapsed, dtSec, isFirstFrame, cutWallIds);
      }
    }
    for (const [itemId, rig] of acRigsByItemId.entries()) {
      if (!activeWallAcIds.has(itemId)) rig.update(false, false, 'cool', safeElapsed, dtSec, isFirstFrame, cutWallIds);
    }

    for (const [roomId, rig] of centralAcRigsByRoomId.entries()) {
      const ac = roomAcStateMap.get(roomId);
      rig.update(isCentralAc && Boolean(ac), Boolean(ac?.on), ac?.mode ?? 'cool', safeElapsed, dtSec, isFirstFrame, cutWallIds);
    }
    let centralVisCount = 0;
    let centralHash = 2166136261;
    if (isCentralAc && cutWallIds.size === 0) {
      let idx = 0;
      for (const rig of centralAcRigsByRoomId.values()) {
        idx += 1;
        if (rig.group.visible) {
          centralVisCount += 1;
          centralHash = Math.imul(centralHash ^ idx, 16777619);
        }
      }
    }
    syncDynamicStaticBatch(
      centralAcStaticBatch, acGroup, isCentralAc && cutWallIds.size === 0 && centralVisCount > 0,
      (centralHash >>> 0) * 64 + centralVisCount,
      () => collectMeshesFromRoots(Array.from(centralAcRigsByRoomId.values(), (r) => r.group), (m) => !Array.isArray(m.material) && centralAcStaticMats.has(m.material))
    );

    for (const [roomId, rig] of splitFallbackAcRigsByRoomId.entries()) {
      const ac = roomAcStateMap.get(roomId);
      rig.update(!isCentralAc && Boolean(ac), Boolean(ac?.on), ac?.mode ?? 'cool', safeElapsed, dtSec, isFirstFrame, cutWallIds);
    }

    // 8, 9, 9.15, 10: 电视/家电 + 安防 + Wi-Fi
    modelSpecialsFx.update(state, dtSec, safeElapsed, theme, cutWallIds, cutHeightMm, lerpFast, lerpSmooth, isFirstFrame);
    securityFx.update(state.security, safeElapsed, isNight, isLightBg, cutWallIds, cutHeightMm, lerpFast, lerpSmooth, isFirstFrame);
    wifiCoverageFx.update(safeElapsed, theme, wifiCoverageVisible, state.appliances);

    // 11. 物理方向感体积阳光光柱与地板日光光斑层
    if (!solar || isNight || solar.intensity <= 0.01) {
      solarBeamsGroup.visible = false;
      for (const beam of solarBeamRigs) {
        beam.currentStrength = 0;
        beam.hasSolarState = false;
        beam.rootGroup.visible = false;
      }
    } else {
      const sunX = Number.isFinite(solar.sunDir.x) ? solar.sunDir.x : 0;
      const sunY = Number.isFinite(solar.sunDir.y) ? solar.sunDir.y : 0;
      const sunZ = Number.isFinite(solar.sunDir.z) ? solar.sunDir.z : 0;
      const horizLen = Math.hypot(sunX, sunZ);
      const horizSunX = horizLen > 1e-4 ? sunX / horizLen : 0;
      const horizSunZ = horizLen > 1e-4 ? sunZ / horizLen : 0;
      const elevDeg = Number.isFinite(solar.elevationDeg) ? solar.elevationDeg : 0;
      const baseIntensity = Number.isFinite(solar.intensity) ? clamp(solar.intensity, 0, 1.5) : 0;
      const weatherAtten = Number.isFinite(solar.weatherFactor) ? clamp(solar.weatherFactor, 0, 1.5) : 1;
      const elevFade = elevDeg <= 0 || sunY < -0.02 ? 0 : smoothstep(0, 5, elevDeg);
      const tanElev = Math.tan(THREE.MathUtils.degToRad(clamp(elevDeg, 10, 72)));
      const qSunX = Math.round(sunX * 10000);
      const qSunZ = Math.round(sunZ * 10000);
      const qElev = Math.round(elevDeg * 100);
      const dayBoost = isSunny ? 1 : isMist ? 0.65 : 0.15;
      const warmShift = isSunset ? 1 : isMist ? 0.45 : 0.18;

      solarBeamsGroup.visible = true;
      tmpColorA.setHex(solar.colorHex);

      for (const beam of solarBeamRigs) {
        // 使用归一化水平太阳向量点积，消除高仰角日间 cos(elev) 双重衰减导致的日照光束隐身
        const horizInwardDot = -(horizSunX * beam.inwardNormal[0] + horizSunZ * beam.inwardNormal[1]);
        const dirFactor = smoothstep(0.08, 0.42, horizInwardDot);
        const cState = curtainStateByOpeningId.get(beam.openingId);
        const curtainRig = curtainRigByOpeningId.get(beam.openingId);
        const openPercent = cState ? (curtainRig ? curtainRig.currentOpenPercent : clamp(cState.openPercent, 0, 100)) : 100;
        const openFrac = clamp(openPercent / 100, 0, 1);
        const targetStrength = dirFactor * elevFade * (0.14 + 0.86 * openFrac) * baseIntensity * weatherAtten;
        const beamAlpha = beam.hasSolarState ? lerpSmooth : 1;
        beam.hasSolarState = true;
        beam.currentStrength = THREE.MathUtils.lerp(beam.currentStrength, targetStrength, beamAlpha);
        beam.currentColor.lerp(tmpColorA, beamAlpha);

        if (beam.currentStrength < 0.006) { beam.rootGroup.visible = false; continue; }
        beam.rootGroup.visible = true;

        const isWallCut = cutWallIds.has(beam.wallId);
        const qOpen = Math.round(openFrac * 1000);
        const qCut = isWallCut ? 1 : 0;
        if (
          beam.lastSunX !== qSunX ||
          beam.lastSunZ !== qSunZ ||
          beam.lastElev !== qElev ||
          beam.lastOpen !== qOpen ||
          beam.lastWallCut !== qCut
        ) {
          beam.lastSunX = qSunX; beam.lastSunZ = qSunZ; beam.lastElev = qElev; beam.lastOpen = qOpen; beam.lastWallCut = qCut;
          const localXx = beam.inwardNormal[1], localXz = -beam.inwardNormal[0];
          const latDot = -(horizSunX * localXx + horizSunZ * localXz);
          const latSlope = clamp(latDot / Math.max(0.22, horizInwardDot), -1.15, 1.15);
          const slopeHypot = Math.hypot(latSlope, 1);
          const rayWorldX = localXx * (latSlope / slopeHypot) + beam.inwardNormal[0] * (1 / slopeHypot);
          const rayWorldZ = localXz * (latSlope / slopeHypot) + beam.inwardNormal[1] * (1 / slopeHypot);
          const rayOriginX = beam.wxMm + beam.inwardNormal[0] * (beam.wallHalfThickMm + 20);
          const rayOriginY = beam.wyMm + beam.inwardNormal[1] * (beam.wallHalfThickMm + 20);

          let maxWallReachM = 5.4;
          for (const w of compiled.spec.walls) {
            if (w.id === beam.wallId) continue;
            const hitRaw = intersectRaySegment2D(rayOriginX, rayOriginY, rayWorldX, rayWorldZ, w.start[0], w.start[1], w.end[0], w.end[1], 220);
            if (Number.isFinite(hitRaw)) {
              const clearM = mm(hitRaw - (wallGeoMap.get(w.id)?.thickness ?? 120) * 0.5 - 60);
              if (clearM < maxWallReachM) maxWallReachM = clearM;
            }
          }

          const minReachM = isSunset || isMist
            ? 2.45
            : beam.windowTopAboveFloorM >= 2.0
              ? 2.95
              : 2.2;
          const reachM = Math.min(clamp(beam.windowTopAboveFloorM / (tanElev * 0.68), minReachM, 5.4), Math.max(0.65, maxWallReachM));
          const zReachM = reachM / slopeHypot, xShiftM = zReachM * latSlope;
          const wallInnerZ = mm(beam.wallHalfThickMm);
          const halfOpenW = cState ? beam.winWidthM * 0.5 * (0.22 + 0.78 * openFrac) : beam.winWidthM * 0.48;
          const farHalfW = halfOpenW * 1.12;
          const nearZOffset = clamp((beam.sillAboveFloorM / tanElev) * 0.14, 0.02, Math.min(0.32, zReachM * 0.24));
          const nearShiftX = nearZOffset * latSlope, floorPatchY = beam.floorY + 0.018;

          setQuadPositions(
            beam.floorPatchGeo,
            -halfOpenW + nearShiftX, floorPatchY, wallInnerZ + nearZOffset,
            halfOpenW + nearShiftX, floorPatchY, wallInnerZ + nearZOffset,
            -farHalfW + xShiftM, floorPatchY, wallInnerZ + zReachM,
            farHalfW + xShiftM, floorPatchY, wallInnerZ + zReachM
          );

          if (!(isWallCut && beam.sillHeightMm >= cutHeightMm - 30)) {
            const fullTopY = beam.floorY + beam.windowTopAboveFloorM - 0.04;
            const shaftTopY = isWallCut ? Math.max(beam.floorY + 0.26, Math.min(fullTopY, mm(cutHeightMm) - 0.02)) : fullTopY;
            const shaftFarZOffset = Math.max(nearZOffset + 0.24, zReachM * 0.96);
            updateVolumetricSunShaftGeometry(beam.shaftGeo, {
              halfOpenW,
              farHalfW,
              sillY: beam.floorY + beam.sillAboveFloorM,
              topY: shaftTopY,
              floorY: beam.floorY,
              wallInnerZ,
              nearZOffset,
              farZOffset: shaftFarZOffset,
              latSlope,
            });
          }
        }
        beam.floorPatchMat.uniforms.uColor.value.copy(beam.currentColor);
        beam.floorPatchMat.uniforms.uDayBoost.value = dayBoost;
        beam.floorPatchMat.uniforms.uOpacity.value = clamp(
          beam.currentStrength * (isSunset ? 0.72 : isMist ? 0.66 : 0.76),
          0,
          0.86
        );
        if (isWallCut && beam.sillHeightMm >= cutHeightMm - 30) {
          beam.shaftMesh.visible = false;
        } else {
          beam.shaftMesh.visible = true;
          beam.shaftMat.uniforms.uColor.value.copy(beam.currentColor);
          beam.shaftMat.uniforms.uTime.value = safeElapsed;
          beam.shaftMat.uniforms.uWarmShift.value = warmShift;
          beam.shaftMat.uniforms.uOpacity.value = clamp(
            beam.currentStrength * (isSunset ? 0.4 : isMist ? 0.34 : 0.38) * (isWallCut ? 0.45 : 1),
            0,
            0.48
          );
        }
      }
    }

    // 12, 13, 14: 暗藏灯带 + 无主灯 + 水地暖
    archLightingFx.update({
      state, dtSec, theme, cutWallIds, cutHeightMm, lerpSmooth, isFirstFrame,
      isNoMainMode, isCentralAc, roomAcStateMap, roomLightStats,
    });
    floorHeatingFx.update(state, safeElapsed, theme, cutWallIds, cutHeightMm, lerpSmooth);
  };

  const dispose = (): void => {
    for (const rig of roomLightRigs) {
      if (rig.pointLight) { rig.pointLight.shadow.map?.dispose(); rig.pointLight.shadow.map = null; }
    }
    modelSpecialsFx.dispose();
    curtainSubsystem.dispose();
    securityFx.dispose();
    archLightingFx.dispose();
    floorHeatingFx.dispose();
    wifiCoverageFx.dispose();
    clearDynamicStaticBatch(centralAcStaticBatch, acGroup);
    clearDynamicStaticBatch(curtainRodStaticBatch, curtainsGroup);
    clearDynamicStaticBatch(baseboardFullStaticBatch, baseboardGroup);
    disposeTracked();
    acRigsByItemId.clear();
    centralAcRigsByRoomId.clear();
    splitFallbackAcRigsByRoomId.clear();
    curtainRigByOpeningId.clear();
    curtainStateByOpeningId.clear();
    roomAcStateMap.clear();
    activeWallAcIds.clear();
    roomLightStats.clear();
    shadowWinnerIds.clear();
    shadowCandidates.length = 0;
    solarBeamRigs.length = 0;
    baseboardSegments.length = 0;
    root.clear();
  };

  const getInteractivePickables = (): THREE.Object3D[] => {
    const out: THREE.Object3D[] = [];
    securityFx.pushInteractivePickables(out);
    for (const rig of curtainRigs) if (rig.rootGroup.visible) out.push(rig.rootGroup);
    archLightingFx.pushInteractivePickables(out);
    for (const rig of centralAcRigsByRoomId.values()) if (rig.group.visible) out.push(rig.group);
    for (const rig of splitFallbackAcRigsByRoomId.values()) if (rig.group.visible) out.push(rig.group);
    out.push(...floorHeatingFx.getInteractivePickables());
    return out;
  };

  const getDeviceObject: SmartEffectsController['getDeviceObject'] = (kind, entityId, segmentName) => {
    const secObj = securityFx.getDeviceObject(kind, entityId);
    if (secObj) return secObj;
    if (kind === 'curtain') {
      return (
        curtainRigByOpeningId.get(entityId)?.rootGroup ??
        curtainRigByOpeningId.get(entityId.replace(/^curtain_/, ''))?.rootGroup ??
        null
      );
    }
    if (kind === 'light_strip' && entityId === 'baseboard_strip') return baseboardGroup;
    const archObj = archLightingFx.getDeviceObject(kind, entityId, segmentName);
    if (archObj) return archObj;
    if (kind === 'ac_unit') {
      const central = centralAcRigsByRoomId.get(entityId);
      if (central?.group.visible) return central.group;
      const split = splitFallbackAcRigsByRoomId.get(entityId);
      if (split?.group.visible) return split.group;
      return central?.group ?? split?.group ?? null;
    }
    if (kind === 'floor_heating') return floorHeatingFx.getDeviceObject(entityId);
    return null;
  };

  const setFirstPersonCeilingMode = (active: boolean): void => {
    archLightingFx.noMainLightingGroup.position.y = active ? FIRST_PERSON_NOMAIN_LIGHT_Y_OFFSET_M : 0;
    archLightingFx.setFirstPersonMode(active);
    curtainSubsystem.setFirstPersonMode(active);
  };

  return {
    root,
    update,
    getInteractivePickables,
    getDeviceObject,
    setFirstPersonCeilingMode,
    getCameraGeoRebuildCount: () => cameraGeoRebuilds,
    dispose,
  };
}
