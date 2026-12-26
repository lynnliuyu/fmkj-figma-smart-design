import * as THREE from 'three';
import { mountRoomAirflow, unitOutlet } from '../assets/poweredEffectsClimateFx';
import { createFloorHeatingFxSubsystem } from '../assets/poweredEffectsFloorHeating';
import { createModelSpecialsFxSubsystem } from '../assets/poweredEffectsModelSpecials';
import { createWifiCoverageFxSubsystem } from '../assets/poweredEffectsWifiCoverage';
import { clamp, mm, smoothstep } from '../core/geometryUtils';
import { mergeGroupMeshesByMaterial } from '../core/meshMerge';
import { facingToRotationY, getOpeningDimensions, getWallGeometry, type WallGeometryInfo } from '../core/placementSolver';
import { isSwimmingPoolRoom } from '../core/poolWaterBuilder';
import type { CompiledFloorPlan, OpeningSpec, ResolvedItem, RoomSpec, RoomType, Vec2Mm, WallSpec } from '../core/types';
import { createResidentialCurtainSubsystem } from './curtainDrape3D';
import type { PreparedWallBoxes } from './cameraFovBuffer';
import {
  createBaseboardWashTexture, createCoveBloomTexture,
  createLinearWashTexture, createMoonlightTexture, createRadialGlowTexture,
  createSmartFxAtlasTexture, createSpotPoolTexture, createWallScallopTexture,
} from './fxTextures';
import { buildBlockingWallSegments, buildRoomPolygonIndex, clipWallSpanToRoomContour, resolveWallSideRoomClips } from './roomContourClamp';
import { FIRST_PERSON_NOMAIN_LIGHT_Y_OFFSET_M } from './firstPersonCeiling3D';
import { createArchLightingFxSubsystem } from './smartArchLightingFx3D';
import {
  buildDynamicQuadGeometry, buildRoomClippedFloorPoolGeometry, clearDynamicStaticBatch, collectMeshesFromRoots,
  createDynamicStaticBatch, createScalarEaseTrack, createSmartFxBuilders, createSmartFxUnifiedBatcher,
  CURTAIN_TRANSITION_DURATION_SEC, DOWNLIGHT_BEAM_SPEC, easeInOutCubic, expLerpFactor, findRoomAtProbe,
  freezeStaticSubtree, getRoomCeilingHeightMm, LIGHT_TRANSITION_DURATION_SEC, resolveRoomShadowBudget,
  resolveWallInteriorSide, setQuadPositions, SPOTLIGHT_BEAM_SPEC, stepScalarEaseTrack, syncDynamicStaticBatch,
  type RoomShadowBudget, type RoomShadowQualityTier, type ScalarEaseTrack, type SelectedSmartDevice,
  type SmartEffectsController, type SmartEffectsControllerOptions, type SmartInteractiveKind, type SolarBeamContext,
} from './smartFxShared';
import { kelvinToHex } from './smartHomeEngine';
import type { SmartHomeState } from './smartHomeTypes';
import { createSecurityFxSubsystem } from './smartSecurityFx3D';
import {
  createSunlitFloorPoolMaterial, createVolumetricSunShaftGeometry, createVolumetricSunShaftMaterial, updateVolumetricSunShaftGeometry,
} from './solarLighting';
import { intersectRaySegment2D, prepareWallBoxes } from './visibilityGeometry';

export {
  CURTAIN_TRANSITION_DURATION_SEC, DOWNLIGHT_BEAM_SPEC, easeInOutCubic, LIGHT_TRANSITION_DURATION_SEC,
  resolveRoomShadowBudget, SPOTLIGHT_BEAM_SPEC,
  type RoomShadowBudget, type RoomShadowQualityTier, type SelectedSmartDevice,
  type SmartEffectsController, type SmartEffectsControllerOptions, type SmartInteractiveKind, type SolarBeamContext,
};

interface FloorPoolSlice { startVert: number; vertCount: number; lastR: number; lastG: number; lastB: number; }
interface RoomLightRig {
  roomId: string; areaSqm: number; isPool: boolean;
  lightPos: [number, number, number]; lightDistance: number;
  floorPoolSlice: FloorPoolSlice | null;
  ceilingHaloIndex: number; haloPos: [number, number, number]; haloDiameter: number;
  lastHaloR: number; lastHaloG: number; lastHaloB: number; lastHaloActive: boolean;
  targetFactor: number; levelTrack: ScalarEaseTrack;
  currentIntensity: number; combinedIntensity: number;
  currentPoolOpacity: number; currentHaloOpacity: number;
  currentColor: THREE.Color; combinedColor: THREE.Color;
}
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
  const boundsCenter: Vec2Mm = [compiled.boundsMm.centerX, compiled.boundsMm.centerY];

  const wallMap = new Map<string, WallSpec>();
  const wallGeoMap = new Map<string, WallGeometryInfo>();
  for (const wall of compiled.spec.walls) {
    wallMap.set(wall.id, wall);
    wallGeoMap.set(wall.id, getWallGeometry(wall, standards));
  }
  const roomMap = new Map<string, RoomSpec>(compiled.spec.rooms.map((r) => [r.id, r]));
  const roomPolygonIndex = buildRoomPolygonIndex(compiled.spec.rooms);
  const blockingWallSegments = buildBlockingWallSegments(wallGeoMap.values());
  const roomMetricMap = new Map(compiled.roomMetrics.map((rm) => [rm.id, rm]));
  const openingMap = new Map<string, OpeningSpec>();
  const openingsByWall = new Map<string, OpeningSpec[]>();
  for (const opening of compiled.spec.openings) {
    openingMap.set(opening.id, opening);
    (openingsByWall.get(opening.wallId) ?? openingsByWall.set(opening.wallId, []).get(opening.wallId)!).push(opening);
  }

  const builders = createSmartFxBuilders(openingsByWall, standards);
  const { trackGeo, trackMat, trackTex, fxBasicMat, fxStdMat, invisibleHitMat, makeSmartGroup, fxMesh, computeWallFreeSpans, replaceWithMergedMeshes, disposeTracked } = builders;

  let preparedWallBoxes: PreparedWallBoxes | null = null;
  const getPreparedWallBoxes = (): PreparedWallBoxes => (preparedWallBoxes ??= prepareWallBoxes(compiled.spec.walls, compiled.standards));

  // 共享程序化贴图 + 2×4 柔光图集（含 Issue #733 高次柔光地斑与 IES 抛物线洗墙小山丘）
  const radialGlowTex = trackTex(createRadialGlowTexture());
  const baseboardWashTex = heroMode ? null : trackTex(createBaseboardWashTexture());
  const moonlightTex = trackTex(createMoonlightTexture());
  const linearWashTex = trackTex(createLinearWashTexture());
  const coveBloomTex = trackTex(createCoveBloomTexture());
  const spotPoolTex = trackTex(createSpotPoolTexture());
  const wallScallopTex = trackTex(createWallScallopTexture());
  const smartFxAtlasTex = trackTex(createSmartFxAtlasTexture([
    radialGlowTex, baseboardWashTex, moonlightTex, linearWashTex, coveBloomTex, wallScallopTex, spotPoolTex,
  ]));

  // 4. 全屋踢脚线暖琥珀色 LED 灯带
  const baseboardGroup = makeSmartGroup('fx_baseboard_leds', 'light_strip', 'baseboard_strip');
  const baseboardSegments: BaseboardSegment[] = [];
  const baseboardMat = fxBasicMat(0xffc685, 0);
  const baseboardWashMat = baseboardWashTex ? fxBasicMat(0xffb870, 0, { map: baseboardWashTex, blending: THREE.AdditiveBlending, poly: -2 }) : null;

  for (const wall of compiled.spec.walls) {
    const geo = wallGeoMap.get(wall.id);
    if (!geo) continue;
    for (const [segStart, segEnd] of computeWallFreeSpans(wall.id, geo.length, 14, 14, (_o, dim) => dim.sillHeight < 60)) {
      if (segEnd - segStart < 60) continue;
      const stripOutMm = geo.thickness / 2 + 5;
      const clippedSides: Array<{ normal: Vec2Mm; floorElevMm: number; spans: Array<[number, number]> }> = [];
      if (roomPolygonIndex.length > 0) {
        const roomClips = resolveWallSideRoomClips(
          geo, segStart, segEnd, stripOutMm, roomPolygonIndex, boundsCenter, (r) => !isSwimmingPoolRoom(r),
          { endClearanceMm: 35, minLengthMm: 60, deepProbeExtraMm: 55, blockingWalls: blockingWallSegments, excludeWallId: wall.id, wallCrossingPadMm: 16 }
        );
        for (const clip of roomClips) clippedSides.push({ normal: clip.normal, floorElevMm: clip.room.floorElevationMm ?? 0, spans: clip.spans });
      } else {
        const midS = (segStart + segEnd) / 2, midX = wall.start[0] + geo.tx * midS, midY = wall.start[1] + geo.ty * midS;
        if (wall.type === 'exterior') {
          const dotR = (boundsCenter[0] - midX) * geo.normalRight[0] + (boundsCenter[1] - midY) * geo.normalRight[1];
          clippedSides.push({ normal: dotR >= 0 ? geo.normalRight : geo.normalLeft, floorElevMm: 0, spans: [[segStart, segEnd]] });
        } else {
          clippedSides.push({ normal: geo.normalRight, floorElevMm: 0, spans: [[segStart, segEnd]] }, { normal: geo.normalLeft, floorElevMm: 0, spans: [[segStart, segEnd]] });
        }
      }
      for (const sideInfo of clippedSides) {
        for (const [subStart, subEnd] of sideInfo.spans) {
          const subLen = subEnd - subStart;
          if (subLen < 60) continue;
          const midS = (subStart + subEnd) / 2, midX = wall.start[0] + geo.tx * midS, midY = wall.start[1] + geo.ty * midS;
          const stripGeo = trackGeo(new THREE.BoxGeometry(mm(subLen), mm(18), mm(8)));
          const washGeo = baseboardWashTex ? trackGeo(new THREE.PlaneGeometry(mm(subLen), 0.14)) : null;
          const stripCenterYmm = sideInfo.floorElevMm + 26;
          const stripMesh = fxMesh(baseboardGroup, stripGeo, baseboardMat, 2, [mm(midX + sideInfo.normal[0] * stripOutMm), mm(stripCenterYmm), mm(midY + sideInfo.normal[1] * stripOutMm)], { rotY: geo.rotationY, untrackGeo: true });
          let washMesh: THREE.Mesh | null = null;
          if (washGeo && baseboardWashMat) {
            const washOutMm = geo.thickness / 2 + 72, holder = new THREE.Group();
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

  // 5. 分房间实时智能光效组（固定 ≤7 槽 PointLight 池 + 1-DC 地面光池 + 1-DC Instanced 顶灯晕环）
  const roomLightsGroup = new THREE.Group();
  roomLightsGroup.name = 'fx_room_lights';
  const roomLightRigs: RoomLightRig[] = [];

  const poolSize = Math.min(compiled.roomMetrics.length, heroMode ? 6 : 7);
  const roomLightPool: THREE.PointLight[] = [];
  for (let i = 0; i < poolSize; i++) {
    const pl = new THREE.PointLight(0xffcf94, 0, 5.2, 1.65);
    pl.name = `room_light_pool_${i}`;
    pl.userData = { slotIndex: i, roomId: '', areaSqm: 0, isPoolLight: false };
    pl.castShadow = i === 0 && !heroMode && activeShadowBudget.maxShadowLights > 0;
    pl.shadow.mapSize.set(activeShadowBudget.shadowMapSize, activeShadowBudget.shadowMapSize);
    pl.shadow.camera.near = 0.15; pl.shadow.camera.far = 5.2;
    pl.shadow.bias = -0.0015; pl.shadow.normalBias = 0.018; pl.shadow.radius = 2;
    pl.shadow.autoUpdate = false; pl.shadow.needsUpdate = false;
    pl.visible = true;
    roomLightsGroup.add(pl);
    roomLightPool.push(pl);
  }

  const floorPoolPosParts: number[] = [], floorPoolUvParts: number[] = [], floorPoolIdxParts: number[] = [];
  let floorPoolVertCursor = 0;
  const haloConfigs: Array<{ pos: [number, number, number]; diameter: number }> = [];

  for (const rm of compiled.roomMetrics) {
    const roomSpec = roomMap.get(rm.id);
    const isPool = Boolean(roomSpec && isSwimmingPoolRoom(roomSpec));
    const floorElevMm = roomSpec?.floorElevationMm ?? 0;
    const lightDistance = clamp(Math.sqrt(rm.areaSqm) * 1.62, 3.8, 6.2);
    const lightPos: [number, number, number] = [mm(rm.centroidMm[0]), isPool ? mm(floorElevMm) + 0.36 : mm(Math.min(2300, rm.ceilingHeightMm - 350)), mm(rm.centroidMm[1])];

    let floorPoolSlice: FloorPoolSlice | null = null;
    if (radialGlowTex && !isPool) {
      const srcGeo = buildRoomClippedFloorPoolGeometry(roomSpec?.polygon, rm.centroidMm, Math.max(1.3, Math.sqrt(rm.areaSqm) * 0.72));
      const posAttr = srcGeo.getAttribute('position'), uvAttr = srcGeo.getAttribute('uv'), idxAttr = srcGeo.getIndex();
      const cxM = mm(rm.centroidMm[0]), cyM = mm(floorElevMm) + 0.02, czM = mm(rm.centroidMm[1]);
      const startVert = floorPoolVertCursor, vertCount = posAttr.count;
      for (let vi = 0; vi < vertCount; vi++) {
        floorPoolPosParts.push(cxM + posAttr.getX(vi), cyM + posAttr.getZ(vi), czM - posAttr.getY(vi));
        floorPoolUvParts.push(uvAttr ? uvAttr.getX(vi) : 0.5, uvAttr ? uvAttr.getY(vi) : 0.5);
      }
      if (idxAttr) for (let ii = 0; ii < idxAttr.count; ii++) floorPoolIdxParts.push(startVert + idxAttr.getX(ii));
      else for (let ii = 0; ii < vertCount; ii++) floorPoolIdxParts.push(startVert + ii);
      floorPoolVertCursor += vertCount;
      srcGeo.dispose();
      floorPoolSlice = { startVert, vertCount, lastR: -1, lastG: -1, lastB: -1 };
    }

    const boundFixture = compiled.resolvedItems.find((i) => i.spec.roomId === rm.id && (i.asset.id === 'ceiling_light' || i.asset.id === 'pendant_light'));
    let ceilingHaloIndex = -1, haloDiameter = 0;
    let haloPos: [number, number, number] = [0, 0, 0];
    if (boundFixture && radialGlowTex) {
      const isPendant = boundFixture.asset.id === 'pendant_light';
      const haloYmm = isPendant ? Math.max(1850, boundFixture.elevationMm - boundFixture.size.height - 20) : rm.ceilingHeightMm - 120;
      haloPos = [mm(boundFixture.worldCenterMm.x), mm(haloYmm), mm(boundFixture.worldCenterMm.z)];
      haloDiameter = (isPendant ? 0.54 : 0.44) * 2;
      ceilingHaloIndex = haloConfigs.length;
      haloConfigs.push({ pos: haloPos, diameter: haloDiameter });
    }

    const initHex = isPool ? 0x22b8eb : 0xffcf94;
    roomLightRigs.push({
      roomId: rm.id, areaSqm: rm.areaSqm, isPool, lightPos, lightDistance, floorPoolSlice,
      ceilingHaloIndex, haloPos, haloDiameter, lastHaloR: -1, lastHaloG: -1, lastHaloB: -1, lastHaloActive: false,
      targetFactor: 0, levelTrack: createScalarEaseTrack(0, LIGHT_TRANSITION_DURATION_SEC),
      currentIntensity: 0, combinedIntensity: 0, currentPoolOpacity: 0, currentHaloOpacity: 0,
      currentColor: new THREE.Color(initHex), combinedColor: new THREE.Color(initHex),
    });
  }

  let floorPoolBatchMesh: THREE.Mesh | null = null;
  let floorPoolColorAttr: THREE.BufferAttribute | null = null;
  if (radialGlowTex && floorPoolVertCursor > 0) {
    const mergedGeo = trackGeo(new THREE.BufferGeometry());
    mergedGeo.setAttribute('position', new THREE.Float32BufferAttribute(floorPoolPosParts, 3));
    mergedGeo.setAttribute('uv', new THREE.Float32BufferAttribute(floorPoolUvParts, 2));
    floorPoolColorAttr = new THREE.BufferAttribute(new Float32Array(floorPoolVertCursor * 3), 3);
    mergedGeo.setAttribute('color', floorPoolColorAttr);
    mergedGeo.setIndex(floorPoolIdxParts);
    const mergedMat = fxBasicMat(0xffffff, 1, { map: radialGlowTex, blending: THREE.AdditiveBlending, poly: -3 });
    mergedMat.vertexColors = true;
    floorPoolBatchMesh = new THREE.Mesh(mergedGeo, mergedMat);
    floorPoolBatchMesh.name = 'fx_room_floor_pools';
    floorPoolBatchMesh.renderOrder = 4; floorPoolBatchMesh.visible = false; floorPoolBatchMesh.matrixAutoUpdate = false;
    roomLightsGroup.add(floorPoolBatchMesh);
  }

  let ceilingHaloBatchMesh: THREE.Mesh | null = null;
  let ceilingHaloColorAttr: THREE.BufferAttribute | null = null;
  if (radialGlowTex && haloConfigs.length > 0) {
    const n = haloConfigs.length;
    const pos = new Float32Array(n * 12), uvs = new Float32Array(n * 8), cols = new Float32Array(n * 12), idx: number[] = [];
    for (let i = 0; i < n; i++) {
      const cfg = haloConfigs[i], hr = cfg.diameter * 0.5, [cx, cy, cz] = cfg.pos, o = i * 12, b = i * 4;
      pos.set([cx - hr, cy, cz - hr, cx + hr, cy, cz - hr, cx - hr, cy, cz + hr, cx + hr, cy, cz + hr], o);
      uvs.set([0, 1, 1, 1, 0, 0, 1, 0], i * 8);
      idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
    }
    const haloGeo = trackGeo(new THREE.BufferGeometry());
    haloGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    haloGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    ceilingHaloColorAttr = new THREE.BufferAttribute(cols, 3);
    haloGeo.setAttribute('color', ceilingHaloColorAttr);
    haloGeo.setIndex(idx);
    const haloMat = fxBasicMat(0xffffff, 1, { map: radialGlowTex, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    haloMat.vertexColors = true;
    ceilingHaloBatchMesh = new THREE.Mesh(haloGeo, haloMat);
    ceilingHaloBatchMesh.name = 'fx_room_ceiling_halos';
    ceilingHaloBatchMesh.renderOrder = 3; ceilingHaloBatchMesh.frustumCulled = false;
    ceilingHaloBatchMesh.visible = false; ceilingHaloBatchMesh.matrixAutoUpdate = false;
    ceilingHaloBatchMesh.userData.dynamicTransform = true;
    roomLightsGroup.add(ceilingHaloBatchMesh);
  }

  const initSortedRigs = [...roomLightRigs].sort((a, b) => (a.isPool ? 1 : 0) - (b.isPool ? 1 : 0) || b.areaSqm - a.areaSqm || a.roomId.localeCompare(b.roomId));
  for (let i = 0; i < roomLightPool.length && i < initSortedRigs.length; i++) {
    const rig = initSortedRigs[i], pl = roomLightPool[i];
    pl.position.set(rig.lightPos[0], rig.lightPos[1], rig.lightPos[2]);
    pl.distance = rig.lightDistance;
    pl.shadow.camera.far = rig.lightDistance;
    pl.userData.roomId = rig.roomId; pl.userData.areaSqm = rig.areaSqm; pl.userData.isPoolLight = rig.isPool;
  }
  root.add(roomLightsGroup);

  // 6. 3D 电动开合高定双层蛇形窗帘子系统
  const curtainSubsystem = createResidentialCurtainSubsystem({
    compiled, wallMap, wallGeoMap, boundsCenter, moonlightTex,
    curtainTransitionDurationSec: CURTAIN_TRANSITION_DURATION_SEC, resolveWallInteriorSide, getRoomCeilingHeightMm,
    makeSmartGroup: (name, kind, entityId, pos, rotY, extraUserData) => makeSmartGroup(name, kind, entityId, pos, rotY, extraUserData),
  });
  const { curtainsGroup, curtainRigs, curtainRigByOpeningId } = curtainSubsystem;
  root.add(curtainsGroup);

  // 7. 3D 空调硬件与送风系统
  const acGroup = new THREE.Group();
  acGroup.name = 'fx_ac_airflow';
  const acRigsByItemId = new Map<string, AcRig>();
  const centralAcRigsByRoomId = new Map<string, AcRig>();
  const splitFallbackAcRigsByRoomId = new Map<string, AcRig>();
  const acSoffitMat = fxStdMat(0x262a33, 0.36, 0.48), acVentSlotMat = fxStdMat(0x0e1116, 0.42, 0.38);
  const acSplitBodyMat = fxStdMat(0xf4f2ed, 0.28, 0.06), acSplitTrimMat = fxStdMat(0xb2b8c0, 0.28, 0.72);
  const centralAcBlockedByWall = new Map<string, Array<{ roomId: string; s0: number; s1: number }>>();

  const findBestAcWallMount = (roomId: string, centroidMm: Vec2Mm): {
    wallId: string; mountSMm: number; xMm: number; yMm: number; normal: Vec2Mm; rotationY: number; usableLenMm: number;
  } | null => {
    const existingWallAc = compiled.resolvedItems.find((i) => i.asset.id === 'ac_wall_indoor' && i.spec.roomId === roomId && i.spec.placement.mode === 'wall_attach');
    if (existingWallAc && existingWallAc.spec.placement.mode === 'wall_attach') {
      const wId = existingWallAc.spec.placement.wallId, wall = wallMap.get(wId), wg = wallGeoMap.get(wId);
      if (wall && wg) {
        return {
          wallId: wId, mountSMm: clamp((existingWallAc.xMm - wall.start[0]) * wg.tx + (existingWallAc.yMm - wall.start[1]) * wg.ty, 420, wg.length - 420),
          xMm: existingWallAc.xMm, yMm: existingWallAc.yMm,
          normal: [Math.sin(existingWallAc.rotationRad), Math.cos(existingWallAc.rotationRad)],
          rotationY: existingWallAc.rotationRad, usableLenMm: Math.min(wg.length - 360, 1450),
        };
      }
    }
    let best: { score: number; wallId: string; mountSMm: number; xMm: number; yMm: number; normal: Vec2Mm; rotationY: number; usableLenMm: number } | null = null;
    const targetRoom = roomMap.get(roomId);
    for (const wall of compiled.spec.walls) {
      if (wall.type === 'half') continue;
      const geo = wallGeoMap.get(wall.id);
      if (!geo || geo.length < 1300) continue;
      for (const [rawS0, rawS1] of computeWallFreeSpans(wall.id, geo.length, 220, 150)) {
        if (rawS1 - rawS0 < 1100) continue;
        const candidatePairs: Array<{ s0: number; s1: number; normal: Vec2Mm }> = [];
        if (targetRoom && targetRoom.polygon.length >= 3) {
          for (const normal of [geo.normalRight, geo.normalLeft] as const) {
            for (const [cs0, cs1] of clipWallSpanToRoomContour(
              wall.start, [geo.tx, geo.ty], normal, rawS0, rawS1, geo.thickness / 2 + 24, targetRoom.polygon,
              { endClearanceMm: 140, minLengthMm: 900, deepProbeExtraMm: 85, blockingWalls: blockingWallSegments, excludeWallId: wall.id, wallCrossingPadMm: 28 }
            )) candidatePairs.push({ s0: cs0, s1: cs1, normal });
          }
        } else {
          const ms = clamp((centroidMm[0] - wall.start[0]) * geo.tx + (centroidMm[1] - wall.start[1]) * geo.ty, rawS0 + 520, rawS1 - 520);
          const mpx = wall.start[0] + geo.tx * ms, mpy = wall.start[1] + geo.ty * ms;
          const mn = findRoomAtProbe(mpx, mpy, geo.normalRight, geo.thickness, compiled.spec.rooms)?.id === roomId ? geo.normalRight
            : findRoomAtProbe(mpx, mpy, geo.normalLeft, geo.thickness, compiled.spec.rooms)?.id === roomId ? geo.normalLeft : null;
          if (mn) candidatePairs.push({ s0: rawS0, s1: rawS1, normal: mn });
        }
        for (const { s0, s1, normal } of candidatePairs) {
          const spanLen = s1 - s0;
          if (spanLen < 900) continue;
          const halfMargin = Math.min(520, spanLen * 0.45);
          const mountS = clamp((centroidMm[0] - wall.start[0]) * geo.tx + (centroidMm[1] - wall.start[1]) * geo.ty, s0 + halfMargin, s1 - halfMargin);
          const mx = wall.start[0] + geo.tx * mountS, my = wall.start[1] + geo.ty * mountS;
          const score = (wall.type === 'interior' ? 1200 : wall.type === 'partition' ? 700 : 0)
            + normal[0] * 360 + normal[1] * 420 + Math.min(spanLen, 2600) * 0.35 - Math.hypot(mx - centroidMm[0], my - centroidMm[1]) * 0.4;
          if (!best || score > best.score) {
            best = {
              score, wallId: wall.id, mountSMm: mountS,
              xMm: mx + normal[0] * (geo.thickness / 2), yMm: my + normal[1] * (geo.thickness / 2),
              normal, rotationY: facingToRotationY(normal[0], normal[1]), usableLenMm: spanLen,
            };
          }
        }
      }
    }
    return best;
  };

  const mountAc = (host: THREE.Group, roomId: string, outlet: ReturnType<typeof unitOutlet>, wallId?: string) => {
    acGroup.add(host);
    const rig = mountRoomAirflow({ host, polygon: roomMap.get(roomId)?.polygon, walls: getPreparedWallBoxes() }, { trackGeo, trackMat }, outlet, wallId);
    rig.airflowGroup.getObjectByName('fx_ac_slot')?.layers.set(2);
    return rig;
  };

  const createAcRigForWallUnit = (resolved: ResolvedItem): AcRig => {
    const g = new THREE.Group();
    g.position.set(mm(resolved.xMm), mm(resolved.elevationMm), mm(resolved.yMm));
    g.rotation.y = resolved.rotationRad;
    const hostWallId = resolved.spec.placement.mode === 'wall_attach' ? resolved.spec.placement.wallId : undefined;
    const { width, height, depth } = resolved.size;
    return mountAc(g, resolved.spec.roomId ?? '', unitOutlet(mm(width), mm(height), mm(depth)), hostWallId);
  };

  const createCentralAcRig = (roomId: string, roomType: RoomType, centroidMm: Vec2Mm, ceilingHeightMm: number): AcRig | null => {
    const mount = findBestAcWallMount(roomId, centroidMm);
    if (!mount) return null;
    const g = makeSmartGroup(`ac_central_${roomId}`, 'ac_unit', roomId, [mm(mount.xMm), mm(ceilingHeightMm - 150), mm(mount.yMm)], mount.rotationY);
    const frameH = 0.076, frameD = 0.034, ventH = 0.048;
    const targetLenM = roomType === 'living' || roomType === 'living_dining'
      ? clamp(mm(mount.usableLenMm * 0.44), 1.08, 1.32) : clamp(mm(mount.usableLenMm * 0.44), 0.78, 1.02);
    const halfReserveMm = Math.round(targetLenM * 500) + 150;
    (centralAcBlockedByWall.get(mount.wallId) ?? centralAcBlockedByWall.set(mount.wallId, []).get(mount.wallId)!)
      .push({ roomId, s0: mount.mountSMm - halfReserveMm, s1: mount.mountSMm + halfReserveMm });

    const bezelMesh = fxMesh(g, new THREE.BoxGeometry(targetLenM + 0.048, frameH, frameD), acSoffitMat, 0, [0, 0, frameD * 0.5]);
    bezelMesh.castShadow = false; bezelMesh.receiveShadow = true;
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
    shape.moveTo(0, 0); shape.lineTo(0, hM); shape.lineTo(dM * 0.8, hM); shape.lineTo(dM * 0.95, hM * 0.76);
    shape.lineTo(dM * 0.98, hM * 0.24); shape.lineTo(dM * 0.88, hM * 0.13); shape.lineTo(dM * 0.72, hM * 0.13); shape.lineTo(dM * 0.72, 0);
    shape.closePath();
    const bodyGeo = trackGeo(new THREE.ExtrudeGeometry(shape, { depth: wM, bevelEnabled: false }));
    bodyGeo.translate(0, 0, -wM / 2); bodyGeo.rotateY(-Math.PI / 2);
    const bodyMesh = new THREE.Mesh(bodyGeo, acSplitBodyMat);
    bodyMesh.castShadow = true; bodyMesh.receiveShadow = true;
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
  }
  let splitFallbackBuilt = false;
  const ensureSplitFallbackAcBuilt = () => {
    if (splitFallbackBuilt) return;
    splitFallbackBuilt = true;
    for (const rm of compiled.roomMetrics) {
      if (roomsWithJsonWallAc.has(rm.id)) continue;
      const splitRig = createFallbackWallSplitAcRig(rm.id, rm.centroidMm);
      if (splitRig) {
        splitRig.group.traverse((o) => { if (o instanceof THREE.Mesh && o.material === invisibleHitMat) o.layers.set(2); });
        splitFallbackAcRigsByRoomId.set(rm.id, splitRig);
      }
    }
  };
  root.add(acGroup);

  // 8, 9, 10. 电视影音 + 安防全息 + 智能家电特效子系统
  const modelSpecialsFx = createModelSpecialsFxSubsystem({ compiled, roomMap, heroMode, radialGlowTex });
  root.add(modelSpecialsFx.tvGroup);
  const securityFx = createSecurityFxSubsystem({ compiled, builders, wallMap, wallGeoMap, roomMap, roomMetricMap, openingMap, boundsCenter, getPreparedWallBoxes });
  root.add(securityFx.securityGroup);
  root.add(modelSpecialsFx.deviceSpecialsGroup);

  // 11. 物理方向感太阳光/月光束层（按需延迟构建）
  const solarBeamsGroup = new THREE.Group();
  solarBeamsGroup.name = 'fx_solar_beams';
  solarBeamsGroup.visible = false;
  root.add(solarBeamsGroup);

  const solarBeamRigs: SolarBeamRig[] = [];
  let solarBeamsBuilt = false;
  const ensureSolarBeamsBuilt = (): void => {
    if (solarBeamsBuilt) return;
    solarBeamsBuilt = true;
    for (const opening of compiled.spec.openings) {
      if (opening.type !== 'standard_window' && opening.type !== 'bay_window' && opening.type !== 'floor_window') continue;
      const wall = wallMap.get(opening.wallId), wallGeo = wallGeoMap.get(opening.wallId);
      if (!wall || !wallGeo) continue;
      const dim = getOpeningDimensions(opening, standards);
      const wx = wall.start[0] + wallGeo.tx * opening.offsetAlongWall, wy = wall.start[1] + wallGeo.ty * opening.offsetAlongWall;
      const { inwardNormal, interiorRoom } = resolveWallInteriorSide(wallGeo, wx, wy, compiled.spec.rooms, boundsCenter);
      const floorElevMm = interiorRoom?.floorElevationMm ?? 0;

      const rootGroup = new THREE.Group();
      rootGroup.name = `solar_beam_${opening.id}`;
      rootGroup.position.set(mm(wx), 0, mm(wy));
      rootGroup.rotation.y = facingToRotationY(inwardNormal[0], inwardNormal[1]);
      rootGroup.visible = false; rootGroup.matrixAutoUpdate = false; rootGroup.updateMatrix();

      const winWidthM = mm(dim.width), paneCount = winWidthM >= 2.2 ? 3 : winWidthM >= 1.25 ? 2 : 1;
      const floorPatchGeo = buildDynamicQuadGeometry();
      const floorPatchMat = trackMat(createSunlitFloorPoolMaterial(paneCount, opening.type === 'floor_window' || dim.height >= 1900));
      const floorPatchMesh = fxMesh(rootGroup, floorPatchGeo, floorPatchMat, 5, undefined, { frustumCulled: false });
      floorPatchMesh.name = 'solar_floor_pool'; floorPatchMesh.matrixAutoUpdate = false;
      const shaftGeo = createVolumetricSunShaftGeometry();
      const shaftMat = trackMat(createVolumetricSunShaftMaterial(paneCount));
      const shaftMesh = fxMesh(rootGroup, shaftGeo, shaftMat, 6, undefined, { frustumCulled: false });
      shaftMesh.name = 'solar_volumetric_shaft'; shaftMesh.matrixAutoUpdate = false;

      solarBeamsGroup.add(rootGroup);
      solarBeamRigs.push({
        openingId: opening.id, wallId: opening.wallId, wxMm: wx, wyMm: wy, inwardNormal,
        wallHalfThickMm: wallGeo.thickness * 0.5, sillHeightMm: dim.sillHeight, floorY: mm(floorElevMm), winWidthM,
        sillAboveFloorM: mm(Math.max(0, dim.sillHeight - floorElevMm)),
        windowTopAboveFloorM: mm(Math.max(300, dim.sillHeight + dim.height - floorElevMm)),
        rootGroup, floorPatchMesh, floorPatchGeo, floorPatchMat, shaftMesh, shaftGeo, shaftMat,
        currentStrength: 0, currentColor: new THREE.Color(0xffcf88), hasSolarState: false,
        lastSunX: Number.NaN, lastSunZ: Number.NaN, lastElev: Number.NaN, lastOpen: Number.NaN, lastWallCut: -1,
      });
    }
  };

  // 12–15. 建筑灯带/无主灯 + 地暖 + Wi-Fi 覆盖子系统
  const archLightingFx = createArchLightingFxSubsystem({
    compiled, heroMode, builders, wallGeoMap, roomMap, roomPolygonIndex, blockingWallSegments,
    boundsCenter, centralAcBlockedByWall, radialGlowTex, linearWashTex, coveBloomTex,
    spotPoolTex, wallScallopTex,
  });
  root.add(archLightingFx.archStripsGroup, archLightingFx.accentLightsGroup, archLightingFx.noMainLightingGroup, archLightingFx.wallScallopsGroup, archLightingFx.recessedLocatorsGroup);

  const floorHeatingFx = createFloorHeatingFxSubsystem({ compiled, roomMap, invisibleHitMat, manifoldBodyMat: acSplitBodyMat, findBestWallMount: findBestAcWallMount });
  root.add(floorHeatingFx.root);

  const wifiCoverageFx = createWifiCoverageFxSubsystem({ compiled, roomMap, radialGlowTex });
  root.add(wifiCoverageFx.hardwareLedGroup, wifiCoverageFx.hardwareHaloGroup, wifiCoverageFx.coverageGroup, wifiCoverageFx.batchedRenderGroup);

  // 静态特效硬件合批 + 隐形点击热区移至 Layer 2
  root.updateMatrixWorld(true);
  for (const curtain of curtainRigs) mergeGroupMeshesByMaterial(curtain.rodGroup, { disposeOriginals: false, onCreatedGeometry: trackGeo });
  for (const rig of centralAcRigsByRoomId.values()) {
    mergeGroupMeshesByMaterial(rig.group, { keepPredicate: (m) => m.parent === rig.airflowGroup, disposeOriginals: false, onCreatedGeometry: trackGeo });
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
  root.traverse((o) => { if (o instanceof THREE.Mesh && o.material === invisibleHitMat) o.layers.set(2); });
  freezeStaticSubtree(baseboardGroup);
  freezeStaticSubtree(archLightingFx.accentLightsGroup);
  freezeStaticSubtree(acGroup);
  for (const rig of centralAcRigsByRoomId.values()) rig.airflowGroup.matrixAutoUpdate = true;

  const centralAcStaticBatch = createDynamicStaticBatch();
  const curtainRodStaticBatch = createDynamicStaticBatch();
  const baseboardFullStaticBatch = createDynamicStaticBatch();
  const smartUnifiedBatcher = createSmartFxUnifiedBatcher(root, smartFxAtlasTex);
  const centralAcStaticMats = new Set<THREE.Material>([acSoffitMat, acVentSlotMat, acSplitTrimMat]);

  const tmpColorA = new THREE.Color();
  const poolRankBuffer: RoomLightRig[] = [];
  let poolRankInitialized = false;
  let lastShadowSlotRoomId = '', lastShadowSlotLit = false, shadowSlotDirty = false;
  const curtainStateByOpeningId = new Map<string, SmartHomeState['curtains'][number]>();
  const roomAcStateMap = new Map<string, SmartHomeState['acs'][number]>();
  const activeWallAcIds = new Set<string>();
  const roomLightStats = new Map<string, { count: number; sumB: number; sumK: number }>();

  let initialized = false, lastAcLightBg: boolean | null = null, wasHoldDark = false, wasPointShadowsFrozen = false, isFirstPersonMode = false;
  const baseboardTrack = createScalarEaseTrack(0, LIGHT_TRANSITION_DURATION_SEC);
  const visualOnlyGroups: THREE.Object3D[] = [
    baseboardGroup, curtainsGroup, acGroup, securityFx.securityGroup, modelSpecialsFx.deviceSpecialsGroup,
    solarBeamsGroup, archLightingFx.archStripsGroup, archLightingFx.noMainLightingGroup, archLightingFx.wallScallopsGroup, archLightingFx.recessedLocatorsGroup, floorHeatingFx.root,
    wifiCoverageFx.hardwareLedGroup, wifiCoverageFx.hardwareHaloGroup, wifiCoverageFx.coverageGroup,
    wifiCoverageFx.batchedRenderGroup, smartUnifiedBatcher.root,
  ];

  const update: SmartEffectsController['update'] = (
    state, dtSec, elapsedSec, theme, cutWallIds, solar, wifiCoverageVisible = true, qualityTier, morphOpts
  ) => {
    const holdDark = Boolean(morphOpts?.holdDark), freezePointLightShadows = Boolean(morphOpts?.freezePointLightShadows);
    if (holdDark) {
      wasHoldDark = true;
      for (const grp of visualOnlyGroups) grp.visible = false;
      for (const pl of roomLightPool) {
        pl.intensity = 0;
        if (pl.castShadow && freezePointLightShadows) { pl.shadow.autoUpdate = false; pl.shadow.needsUpdate = false; wasPointShadowsFrozen = true; }
      }
      if (floorPoolBatchMesh) floorPoolBatchMesh.visible = false;
      if (ceilingHaloBatchMesh) ceilingHaloBatchMesh.visible = false;
      for (const child of modelSpecialsFx.tvGroup.children) {
        let hasPointLight = false;
        for (const sub of child.children) if (sub instanceof THREE.PointLight) { sub.intensity = 0; hasPointLight = true; }
        if (!hasPointLight) child.visible = false;
      }
      return;
    }
    if (wasHoldDark) {
      wasHoldDark = false;
      for (const grp of visualOnlyGroups) grp.visible = true;
    }
    if (!heroMode && qualityTier !== undefined) {
      const nextBudget = resolveRoomShadowBudget(qualityTier);
      if (nextBudget.maxShadowLights !== activeShadowBudget.maxShadowLights || nextBudget.shadowMapSize !== activeShadowBudget.shadowMapSize) {
        const sizeChanged = nextBudget.shadowMapSize !== activeShadowBudget.shadowMapSize;
        activeShadowBudget = nextBudget;
        if (sizeChanged) {
          for (const pl of roomLightPool) {
            pl.shadow.mapSize.set(activeShadowBudget.shadowMapSize, activeShadowBudget.shadowMapSize);
            pl.shadow.map?.dispose(); pl.shadow.map = null;
          }
          lastShadowSlotLit = false;
        }
      }
    }

    const isFirstFrame = !initialized;
    const safeElapsed = Number.isFinite(elapsedSec) ? elapsedSec : 0;
    const lerpFast = initialized ? expLerpFactor(4.5, dtSec) : 1;
    const lerpSmooth = initialized ? expLerpFactor(2.4, dtSec) : 1;
    initialized = true;

    const isNight = theme === 'night', isMist = theme === 'mist', isSunny = theme === 'sunny', isSunset = theme === 'sunset';
    const isDark = isNight || isSunset, isLightBg = isSunny || isMist, isCinema = state.activeScene === 'cinema';
    const cutHeightMm = standards.architecture.cutawayWallHeight;

    // 4. 踢脚线微光
    let cutWallHash = 2166136261;
    if (cutWallIds.size > 0) {
      for (const wall of compiled.spec.walls) {
        if (cutWallIds.has(wall.id)) {
          for (let ci = 0; ci < wall.id.length; ci++) cutWallHash = Math.imul(cutWallHash ^ wall.id.charCodeAt(ci), 16777619);
        }
      }
    }
    const cutWallSig = cutWallIds.size === 0 ? 0 : ((cutWallHash >>> 0) || 1);

    const curBaseboard = stepScalarEaseTrack(baseboardTrack, state.baseboardStrip.on && isDark ? clamp(state.baseboardStrip.brightness / 100, 0, 1) : 0, dtSec, LIGHT_TRANSITION_DURATION_SEC, isFirstFrame);
    const baseboardVisible = curBaseboard > 0.008;
    baseboardGroup.visible = baseboardVisible;
    let bbVisCount = 0, bbVisHash = 2166136261;
    if (baseboardVisible) {
      baseboardMat.opacity = clamp(curBaseboard * (isNight ? (isCinema ? 0.44 : 0.34) : 0.2), 0, 0.48);
      if (baseboardWashMat) baseboardWashMat.opacity = clamp(curBaseboard * (isNight ? (isCinema ? 0.24 : 0.16) : 0.09), 0, 0.28);
      for (let bi = 0; bi < baseboardSegments.length; bi++) {
        const seg = baseboardSegments[bi];
        const vis = !(cutWallIds.has(seg.wallId) && seg.stripTopMm > cutHeightMm);
        seg.stripMesh.visible = vis;
        if (seg.washMesh) seg.washMesh.visible = vis;
        if (vis) { bbVisCount += 1; bbVisHash = Math.imul(bbVisHash ^ (bi + 1), 16777619); }
      }
    }
    if (!heroMode && baseboardSegments.length >= 2) {
      syncDynamicStaticBatch(baseboardFullStaticBatch, baseboardGroup, baseboardVisible && bbVisCount >= 2, (bbVisHash >>> 0) * 64 + bbVisCount, () => {
        const out: THREE.Mesh[] = [];
        for (const seg of baseboardSegments) {
          if (seg.stripMesh.visible) out.push(seg.stripMesh);
          if (seg.washMesh?.visible) out.push(seg.washMesh);
        }
        return out;
      });
    }

    // 5. 分房间实时照明与柔光晕
    for (const acc of roomLightStats.values()) { acc.count = 0; acc.sumB = 0; acc.sumK = 0; }
    for (const l of state.lights) {
      if (!l.on) continue;
      let acc = roomLightStats.get(l.roomId);
      if (!acc) { acc = { count: 0, sumB: 0, sumK: 0 }; roomLightStats.set(l.roomId, acc); }
      acc.count += 1; acc.sumB += clamp(l.brightness, 10, 100); acc.sumK += l.kelvin;
    }

    const isNoMainMode = state.lightingDesignMode === 'no_main_light', isCentralAc = state.acDesignMode === 'central';
    roomAcStateMap.clear();
    for (const ac of state.acs) {
      const prev = roomAcStateMap.get(ac.roomId);
      if (!prev || (!prev.on && ac.on)) roomAcStateMap.set(ac.roomId, ac);
    }

    const cyclesLmBlend = clamp(morphOpts?.cyclesLightmapBlend ?? 0, 0, 1);
    archLightingFx.update({
      state, dtSec, elapsedSec: safeElapsed, theme, cutWallIds, cutHeightMm, lerpSmooth, isFirstFrame, isNoMainMode,
      isCentralAc, roomAcStateMap, roomLightStats, cyclesLightmapBlend: cyclesLmBlend,
      mepHighlight: Boolean(morphOpts?.mepHighlight), selectedItemId: morphOpts?.selectedItemId ?? null, mepLayerVisible: morphOpts?.mepLayerVisible ?? true,
    });

    const lightThemeFactor = (isNight ? 2.48 : isSunset ? 1.08 : isMist ? 0.34 : 0.18) * (1 - cyclesLmBlend * 0.28);
    // Issue #733: Restrain flat room-center floor disks on unbaked plans (zero fried-egg burnout), and suppress completely once Cycles Lightmap takes over
    const poolThemeFactor = (isNight ? 0.15 : isSunset ? 0.095 : isMist ? 0.035 : 0.018) * (isNoMainMode ? 0.42 : 0.85) * Math.max(0, 1 - cyclesLmBlend * 1.05);
    const haloThemeFactor = isNoMainMode ? 0 : isNight ? 0.72 : isSunset ? 0.38 : 0.18;
    let anyPoolVisible = false, floorPoolDirty = false, anyHaloVisible = false, haloColorDirty = false;
    let poolRankDirty = !poolRankInitialized;

    for (const rig of roomLightRigs) {
      const stats = roomLightStats.get(rig.roomId);
      const targetFactor = stats && stats.count > 0 ? stats.sumB / stats.count / 100 : 0;
      const targetHex = rig.isPool ? 0x24b8ec : stats && stats.count > 0 ? kelvinToHex(stats.sumK / stats.count) : 0xffdba8;
      const prevCombinedIntensity = rig.combinedIntensity;
      const prevTargetFactor = rig.targetFactor;
      const smoothedFactor = stepScalarEaseTrack(rig.levelTrack, targetFactor, dtSec, LIGHT_TRANSITION_DURATION_SEC, isFirstFrame);
      rig.currentIntensity = 2.65 * smoothedFactor * lightThemeFactor;
      rig.currentPoolOpacity = smoothedFactor * poolThemeFactor;
      rig.currentHaloOpacity = smoothedFactor * haloThemeFactor;
      tmpColorA.setHex(targetHex);
      if (isFirstFrame) rig.currentColor.copy(tmpColorA);
      else rig.currentColor.lerp(tmpColorA, lerpSmooth);
      rig.targetFactor = targetFactor;

      const stripBounce = archLightingFx.getRoomStripBounce(rig.roomId);
      const stripI = stripBounce && stripBounce.intensity > 0.01 ? Math.min(2.2, stripBounce.intensity * 0.48) : 0;
      const addStripI = stripI * (rig.currentIntensity > 0.5 ? 0.35 : 0.85);
      rig.combinedIntensity = Math.min(8.5, rig.currentIntensity + addStripI);
      if (Math.abs(rig.combinedIntensity - prevCombinedIntensity) > 0.005 || Math.abs(rig.targetFactor - prevTargetFactor) > 0.005) {
        poolRankDirty = true;
      }
      if (addStripI > 0.01 && stripBounce) {
        const total = rig.currentIntensity + addStripI, wMain = rig.currentIntensity / total, wStrip = addStripI / total;
        rig.combinedColor.setRGB(
          rig.currentColor.r * wMain + stripBounce.color.r * wStrip,
          rig.currentColor.g * wMain + stripBounce.color.g * wStrip,
          rig.currentColor.b * wMain + stripBounce.color.b * wStrip
        );
      } else {
        rig.combinedColor.copy(rig.currentColor);
      }

      if (rig.floorPoolSlice && floorPoolColorAttr) {
        const op = rig.currentPoolOpacity > 0.004 ? rig.currentPoolOpacity : 0;
        if (op > 0) anyPoolVisible = true;
        const r = rig.currentColor.r * op, g = rig.currentColor.g * op, b = rig.currentColor.b * op, sl = rig.floorPoolSlice;
        if (Math.abs(r - sl.lastR) + Math.abs(g - sl.lastG) + Math.abs(b - sl.lastB) > 0.0012) {
          sl.lastR = r; sl.lastG = g; sl.lastB = b;
          const arr = floorPoolColorAttr.array as Float32Array, end = (sl.startVert + sl.vertCount) * 3;
          for (let off = sl.startVert * 3; off < end; off += 3) { arr[off] = r; arr[off + 1] = g; arr[off + 2] = b; }
          floorPoolDirty = true;
        }
      }
      if (rig.ceilingHaloIndex >= 0 && ceilingHaloColorAttr) {
        const active = rig.currentHaloOpacity > 0.004;
        if (active) anyHaloVisible = true;
        const hr = active ? rig.currentColor.r * rig.currentHaloOpacity : 0;
        const hg = active ? rig.currentColor.g * rig.currentHaloOpacity : 0;
        const hb = active ? rig.currentColor.b * rig.currentHaloOpacity : 0;
        if (active !== rig.lastHaloActive || Math.abs(hr - rig.lastHaloR) + Math.abs(hg - rig.lastHaloG) + Math.abs(hb - rig.lastHaloB) > 0.0012) {
          rig.lastHaloActive = active; rig.lastHaloR = hr; rig.lastHaloG = hg; rig.lastHaloB = hb;
          const arr = ceilingHaloColorAttr.array as Float32Array, base = rig.ceilingHaloIndex * 12;
          for (let v = 0; v < 4; v++) { arr[base + v * 3] = hr; arr[base + v * 3 + 1] = hg; arr[base + v * 3 + 2] = hb; }
          haloColorDirty = true;
        }
      }
    }

    if (floorPoolBatchMesh) {
      floorPoolBatchMesh.visible = anyPoolVisible;
      if (floorPoolDirty && floorPoolColorAttr) floorPoolColorAttr.needsUpdate = true;
    }
    if (ceilingHaloBatchMesh) {
      ceilingHaloBatchMesh.visible = anyHaloVisible;
      if (haloColorDirty && ceilingHaloColorAttr) ceilingHaloColorAttr.needsUpdate = true;
    }

    // 分配固定 PointLight 池（绝不修改 .visible 或 .castShadow；稳态免重排）
    if (poolRankDirty) {
      poolRankInitialized = true;
      poolRankBuffer.length = 0;
      for (const rig of roomLightRigs) poolRankBuffer.push(rig);
      poolRankBuffer.sort((a, b) => {
        const litDiff = (b.targetFactor > 0 || b.combinedIntensity > 0.02 ? 1 : 0) - (a.targetFactor > 0 || a.combinedIntensity > 0.02 ? 1 : 0);
        if (litDiff !== 0) return litDiff;
        const poolDiff = (a.isPool ? 1 : 0) - (b.isPool ? 1 : 0);
        if (poolDiff !== 0) return poolDiff;
        if (Math.abs(b.areaSqm - a.areaSqm) > 0.01) return b.areaSqm - a.areaSqm;
        if (Math.abs(b.combinedIntensity - a.combinedIntensity) > 0.01) return b.combinedIntensity - a.combinedIntensity;
        return a.roomId.localeCompare(b.roomId);
      });
    }

    for (let i = 0; i < roomLightPool.length; i++) {
      const pl = roomLightPool[i], rig = poolRankBuffer[i];
      if (!rig) { pl.intensity = 0; continue; }
      pl.position.set(rig.lightPos[0], rig.lightPos[1], rig.lightPos[2]);
      pl.distance = rig.lightDistance;
      pl.color.copy(rig.combinedColor);
      pl.intensity = rig.combinedIntensity > 0.01 ? rig.combinedIntensity : 0;
      pl.userData.roomId = rig.roomId; pl.userData.areaSqm = rig.areaSqm; pl.userData.isPoolLight = rig.isPool;
      if (i === 0 && pl.castShadow) {
        if (freezePointLightShadows) {
          wasPointShadowsFrozen = true; pl.shadow.autoUpdate = false; pl.shadow.needsUpdate = false;
        } else if (isDark && pl.intensity > 0.05) {
          pl.shadow.autoUpdate = true;
          if (lastShadowSlotRoomId !== rig.roomId || !lastShadowSlotLit || wasPointShadowsFrozen) {
            if (Math.abs(pl.shadow.camera.far - rig.lightDistance) > 0.05) {
              pl.shadow.camera.far = rig.lightDistance;
              pl.shadow.camera.updateProjectionMatrix();
            }
            pl.shadow.needsUpdate = true; lastShadowSlotRoomId = rig.roomId; lastShadowSlotLit = true; shadowSlotDirty = true;
          }
          wasPointShadowsFrozen = false;
        } else {
          pl.shadow.autoUpdate = false; pl.shadow.needsUpdate = false; lastShadowSlotLit = false; wasPointShadowsFrozen = false;
        }
      }
    }

    // 6. 窗帘
    curtainStateByOpeningId.clear();
    for (const c of state.curtains) curtainStateByOpeningId.set(c.openingId, c);
    curtainSubsystem.update({
      state, dtSec, elapsedSec, theme, cutWallIds, cutHeightMm, lerpSmooth, isFirstFrame,
      hasActiveSolarBeam: Boolean(solar && solar.elevationDeg > 0.5 && solar.intensity > 0.05),
      curtainTransitionDurationSec: CURTAIN_TRANSITION_DURATION_SEC, stepTrack: stepScalarEaseTrack,
    });
    let visRodCount = 0, rodHash = 2166136261;
    for (let ci = 0; ci < curtainRigs.length; ci++) {
      const cr = curtainRigs[ci];
      if (cr.rootGroup.visible && cr.rodGroup.visible) {
        visRodCount += 1;
        rodHash = Math.imul(rodHash ^ (ci + 1), 16777619);
      }
    }
    syncDynamicStaticBatch(
      curtainRodStaticBatch, curtainsGroup, visRodCount >= 2, (rodHash >>> 0) * 64 + visRodCount,
      () => collectMeshesFromRoots(curtainRigs.filter((c) => c.rootGroup.visible && c.rodGroup.visible).map((c) => c.rodGroup), (m) => m.material === curtainSubsystem.trackMat || m.material === curtainSubsystem.motorMat)
    );

    // 7. 空调系统
    if (!isCentralAc) ensureSplitFallbackAcBuilt();
    if (lastAcLightBg !== isLightBg) {
      lastAcLightBg = isLightBg;
      acSoffitMat.color.setHex(isLightBg ? 0xd8d4cc : 0x262a33);
      acSoffitMat.metalness = isLightBg ? 0.22 : 0.5;
      acSoffitMat.roughness = isLightBg ? 0.48 : 0.36;
    }
    activeWallAcIds.clear();
    for (const ac of state.acs) {
      if (!isCentralAc && ac.itemId && acRigsByItemId.has(ac.itemId)) {
        activeWallAcIds.add(ac.itemId);
        acRigsByItemId.get(ac.itemId)!.update(true, ac.on, ac.mode, safeElapsed, dtSec, isFirstFrame, cutWallIds);
      }
    }
    for (const [itemId, rig] of acRigsByItemId) if (!activeWallAcIds.has(itemId)) rig.update(false, false, 'cool', safeElapsed, dtSec, isFirstFrame, cutWallIds);
    for (const [roomId, rig] of centralAcRigsByRoomId) {
      const ac = roomAcStateMap.get(roomId);
      rig.update(isCentralAc && Boolean(ac), Boolean(ac?.on), ac?.mode ?? 'cool', safeElapsed, dtSec, isFirstFrame, cutWallIds);
    }
    let centralVisCount = 0, centralHash = 2166136261;
    if (isCentralAc) {
      let idx = 0;
      for (const rig of centralAcRigsByRoomId.values()) {
        idx += 1;
        if (rig.group.visible) { centralVisCount += 1; centralHash = Math.imul(centralHash ^ idx, 16777619); }
      }
    }
    syncDynamicStaticBatch(
      centralAcStaticBatch, acGroup, isCentralAc && centralVisCount >= 2, (centralHash >>> 0) * 64 + centralVisCount,
      () => collectMeshesFromRoots(Array.from(centralAcRigsByRoomId.values(), (r) => r.group), (m) => !Array.isArray(m.material) && centralAcStaticMats.has(m.material))
    );
    for (const [roomId, rig] of splitFallbackAcRigsByRoomId) {
      const ac = roomAcStateMap.get(roomId);
      rig.update(!isCentralAc && Boolean(ac), Boolean(ac?.on), ac?.mode ?? 'cool', safeElapsed, dtSec, isFirstFrame, cutWallIds);
    }

    // 8–10. 电视/家电 + 安防 + Wi-Fi
    modelSpecialsFx.update(state, dtSec, safeElapsed, theme, cutWallIds, cutHeightMm, lerpFast, lerpSmooth, isFirstFrame);
    securityFx.update(state.security, safeElapsed, isNight, isLightBg, cutWallIds, cutHeightMm, lerpFast, lerpSmooth, isFirstFrame);
    wifiCoverageFx.update(safeElapsed, theme, wifiCoverageVisible, state.appliances);

    // 11. 物理方向感体积阳光光柱与地板日光光斑层
    if (!solar || isNight || solar.intensity <= 0.01) {
      solarBeamsGroup.visible = false;
      for (const beam of solarBeamRigs) { beam.currentStrength = 0; beam.hasSolarState = false; beam.rootGroup.visible = false; }
    } else {
      ensureSolarBeamsBuilt();
      const sunX = Number.isFinite(solar.sunDir.x) ? solar.sunDir.x : 0;
      const sunY = Number.isFinite(solar.sunDir.y) ? solar.sunDir.y : 0;
      const sunZ = Number.isFinite(solar.sunDir.z) ? solar.sunDir.z : 0;
      const horizLen = Math.hypot(sunX, sunZ), horizSunX = horizLen > 1e-4 ? sunX / horizLen : 0, horizSunZ = horizLen > 1e-4 ? sunZ / horizLen : 0;
      const elevDeg = Number.isFinite(solar.elevationDeg) ? solar.elevationDeg : 0;
      const baseIntensity = Number.isFinite(solar.intensity) ? clamp(solar.intensity, 0, 1.5) : 0;
      const weatherAtten = Number.isFinite(solar.weatherFactor) ? clamp(solar.weatherFactor, 0, 1.5) : 1;
      const elevFade = elevDeg <= 0 || sunY < -0.02 ? 0 : smoothstep(0, 5, elevDeg);
      const tanElev = Math.tan(THREE.MathUtils.degToRad(clamp(elevDeg, 10, 72)));
      const qSunX = Math.round(sunX * 10000), qSunZ = Math.round(sunZ * 10000), qElev = Math.round(elevDeg * 100);
      const dayBoost = isSunny ? 1 : isMist ? 0.65 : 0.15, warmShift = isSunset ? 1 : isMist ? 0.45 : 0.18;

      solarBeamsGroup.visible = true;
      tmpColorA.setHex(solar.colorHex);
      for (const beam of solarBeamRigs) {
        const horizInwardDot = -(horizSunX * beam.inwardNormal[0] + horizSunZ * beam.inwardNormal[1]);
        const cState = curtainStateByOpeningId.get(beam.openingId), curtainRig = curtainRigByOpeningId.get(beam.openingId);
        const openFrac = clamp((cState ? (curtainRig ? curtainRig.currentOpenPercent : clamp(cState.openPercent, 0, 100)) : 100) / 100, 0, 1);
        const targetStrength = smoothstep(0.08, 0.42, horizInwardDot) * elevFade * (0.14 + 0.86 * openFrac) * baseIntensity * weatherAtten;
        const beamAlpha = beam.hasSolarState ? lerpSmooth : 1;
        beam.hasSolarState = true;
        beam.currentStrength = THREE.MathUtils.lerp(beam.currentStrength, targetStrength, beamAlpha);
        beam.currentColor.lerp(tmpColorA, beamAlpha);
        if (beam.currentStrength < 0.006) { beam.rootGroup.visible = false; continue; }
        beam.rootGroup.visible = true;

        const isWallCut = cutWallIds.has(beam.wallId), qOpen = Math.round(openFrac * 1000), qCut = isWallCut ? 1 : 0;
        if (beam.lastSunX !== qSunX || beam.lastSunZ !== qSunZ || beam.lastElev !== qElev || beam.lastOpen !== qOpen || beam.lastWallCut !== qCut) {
          beam.lastSunX = qSunX; beam.lastSunZ = qSunZ; beam.lastElev = qElev; beam.lastOpen = qOpen; beam.lastWallCut = qCut;
          const localXx = beam.inwardNormal[1], localXz = -beam.inwardNormal[0];
          const latSlope = clamp(-(horizSunX * localXx + horizSunZ * localXz) / Math.max(0.22, horizInwardDot), -1.15, 1.15);
          const slopeHypot = Math.hypot(latSlope, 1);
          const rayWorldX = (localXx * latSlope + beam.inwardNormal[0]) / slopeHypot;
          const rayWorldZ = (localXz * latSlope + beam.inwardNormal[1]) / slopeHypot;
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
          const minReachM = isSunset || isMist ? 2.45 : beam.windowTopAboveFloorM >= 2.0 ? 2.95 : 2.2;
          const reachM = Math.min(clamp(beam.windowTopAboveFloorM / (tanElev * 0.68), minReachM, 5.4), Math.max(0.65, maxWallReachM));
          const zReachM = reachM / slopeHypot, xShiftM = zReachM * latSlope, wallInnerZ = mm(beam.wallHalfThickMm);
          const halfOpenW = cState ? beam.winWidthM * 0.5 * (0.22 + 0.78 * openFrac) : beam.winWidthM * 0.48, farHalfW = halfOpenW * 1.12;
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
            updateVolumetricSunShaftGeometry(beam.shaftGeo, {
              halfOpenW, farHalfW, sillY: beam.floorY + beam.sillAboveFloorM,
              topY: isWallCut ? Math.max(beam.floorY + 0.26, Math.min(fullTopY, mm(cutHeightMm) - 0.02)) : fullTopY,
              floorY: beam.floorY, wallInnerZ, nearZOffset, farZOffset: Math.max(nearZOffset + 0.24, zReachM * 0.96), latSlope,
            });
          }
        }
        beam.floorPatchMat.uniforms.uColor.value.copy(beam.currentColor);
        beam.floorPatchMat.uniforms.uDayBoost.value = dayBoost;
        beam.floorPatchMat.uniforms.uOpacity.value = clamp(beam.currentStrength * (isSunset ? 0.72 : isMist ? 0.66 : 0.76), 0, 0.86);
        if (isWallCut && beam.sillHeightMm >= cutHeightMm - 30) {
          beam.shaftMesh.visible = false;
        } else {
          beam.shaftMesh.visible = true;
          beam.shaftMat.uniforms.uColor.value.copy(beam.currentColor);
          beam.shaftMat.uniforms.uTime.value = safeElapsed;
          beam.shaftMat.uniforms.uWarmShift.value = warmShift;
          beam.shaftMat.uniforms.uOpacity.value = clamp(beam.currentStrength * (isSunset ? 0.4 : isMist ? 0.34 : 0.38) * (isWallCut ? 0.45 : 1), 0, 0.48);
        }
      }
    }

    // 14–15: 水地暖 + 顶层跨子系统统一非破坏合批（同时覆盖全墙与俯视切墙模式，按拓扑/子批次签名稳态零遍历）
    floorHeatingFx.update(state, safeElapsed, theme, cutWallIds, cutHeightMm, lerpSmooth);
    let topoChildHash = 2166136261;
    const mixGroupChildren = (grp: THREE.Object3D) => {
      topoChildHash = Math.imul(topoChildHash ^ ((grp.visible ? 1 : 0) | (grp.children.length << 1)), 16777619);
      for (let i = 0; i < grp.children.length; i++) topoChildHash = Math.imul(topoChildHash ^ grp.children[i].id, 16777619);
    };
    mixGroupChildren(baseboardGroup);
    mixGroupChildren(curtainsGroup);
    mixGroupChildren(acGroup);
    mixGroupChildren(securityFx.securityGroup);
    mixGroupChildren(modelSpecialsFx.deviceSpecialsGroup);
    mixGroupChildren(archLightingFx.archStripsGroup);
    mixGroupChildren(archLightingFx.noMainLightingGroup);
    mixGroupChildren(archLightingFx.wallScallopsGroup);
    const unifiedTopoKey = `${cutWallSig}|${+isNoMainMode}|${+isCentralAc}|${+isFirstPersonMode}|${topoChildHash >>> 0}`;
    smartUnifiedBatcher.sync(true, unifiedTopoKey);
  };

  const dispose = (): void => {
    smartUnifiedBatcher.dispose();
    for (const pl of roomLightPool) { pl.shadow.map?.dispose(); pl.shadow.map = null; }
    modelSpecialsFx.dispose(); curtainSubsystem.dispose(); securityFx.dispose();
    archLightingFx.dispose(); floorHeatingFx.dispose(); wifiCoverageFx.dispose();
    clearDynamicStaticBatch(centralAcStaticBatch, acGroup);
    clearDynamicStaticBatch(curtainRodStaticBatch, curtainsGroup);
    clearDynamicStaticBatch(baseboardFullStaticBatch, baseboardGroup);
    disposeTracked();
    acRigsByItemId.clear(); centralAcRigsByRoomId.clear(); splitFallbackAcRigsByRoomId.clear();
    curtainRigByOpeningId.clear(); curtainStateByOpeningId.clear(); roomAcStateMap.clear();
    activeWallAcIds.clear(); roomLightStats.clear();
    poolRankBuffer.length = 0; roomLightPool.length = 0; solarBeamRigs.length = 0; baseboardSegments.length = 0;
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
    if (kind === 'curtain') return curtainRigByOpeningId.get(entityId)?.rootGroup ?? curtainRigByOpeningId.get(entityId.replace(/^curtain_/, ''))?.rootGroup ?? null;
    if (kind === 'light_strip' && entityId === 'baseboard_strip') return baseboardGroup;
    const archObj = archLightingFx.getDeviceObject(kind, entityId, segmentName);
    if (archObj) return archObj;
    if (kind === 'ac_unit') {
      const central = centralAcRigsByRoomId.get(entityId), split = splitFallbackAcRigsByRoomId.get(entityId);
      if (central?.group.visible) return central.group;
      if (split?.group.visible) return split.group;
      return central?.group ?? split?.group ?? null;
    }
    return kind === 'floor_heating' ? floorHeatingFx.getDeviceObject(entityId) : null;
  };

  const setFirstPersonCeilingMode = (active: boolean): void => {
    isFirstPersonMode = active;
    archLightingFx.noMainLightingGroup.position.y = active ? FIRST_PERSON_NOMAIN_LIGHT_Y_OFFSET_M : 0;
    archLightingFx.setFirstPersonMode(active);
    curtainSubsystem.setFirstPersonMode(active);
    modelSpecialsFx.setFirstPersonCeilingMode(active);
    securityFx.setFirstPersonCeilingMode(active);
  };

  const consumeShadowDirty = (): boolean => {
    if (!shadowSlotDirty) return false;
    shadowSlotDirty = false;
    return true;
  };

  return { root, update, getInteractivePickables, getDeviceObject, setFirstPersonCeilingMode, consumeShadowDirty, getCameraGeoRebuildCount: () => 0, dispose };
}
