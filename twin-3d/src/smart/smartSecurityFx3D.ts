import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildHazardOptics, createRoomCameraFanMaterial } from '../assets/poweredEffectsOptics';
import { mm } from '../core/geometryUtils';
import {
  facingToRotationY,
  getOpeningDimensions,
  type WallGeometryInfo,
} from '../core/placementSolver';
import type { CompiledFloorPlan, OpeningSpec, RoomSpec, Vec2Mm, WallSpec } from '../core/types';
import {
  buildCameraWallDistanceLut,
  createCameraFovDynamicBuffers,
  updateCameraFovBuffersInPlace,
  updateCameraOptics,
  type CameraFovDynamicBuffers,
  type CameraOptics,
  type PreparedWallBoxes,
} from './cameraFovBuffer';
import {
  clearDynamicStaticBatch,
  collectMeshesFromRoots,
  computeRoomInscribedRadiusM,
  createDynamicStaticBatch,
  noRaycast,
  resolveWallInteriorSide,
  syncDynamicStaticBatch,
  type SmartFxBuilders,
  type SmartInteractiveKind,
} from './smartFxShared';
import type {
  DoorWindowSensorState,
  HazardSensorState,
  SecurityCameraState,
  SmartHomeState,
  SmartLockState,
} from './smartHomeTypes';

interface SecurityCameraRig extends CameraOptics {
  id: string; itemId?: string; group: THREE.Group; panGroup: THREE.Group;
  fovBuffers: CameraFovDynamicBuffers; wallDistanceLut: Float32Array;
  lutX: number; lutY: number; lutRange: number;
  fovDeg: number; rangeMm: number;
  sectorY: number; podY: number; lastUpdatedYawRad: number; currentPower: number;
}
interface SecurityLockRig {
  id: string; group: THREE.Group; ringMesh: THREE.Mesh; ringMat: THREE.MeshBasicMaterial;
  outerWaveMesh: THREE.Mesh; outerWaveMat: THREE.MeshBasicMaterial;
  baseX: number; baseZ: number; floorY: number; currentColor: THREE.Color;
  /** 0..1 地坪微光环显现包络：反锁待机时平滑归零并隐藏，解锁/布防/告警时优雅淡入 */
  reveal: number;
}
interface SecurityContactRig {
  id: string; wallId: string; group: THREE.Group; barMat: THREE.MeshBasicMaterial;
  perimeter: THREE.Mesh; perimeterMat: THREE.MeshBasicMaterial;
  warnRingMesh: THREE.Mesh; warnRingMat: THREE.MeshBasicMaterial;
  baseX: number; baseZ: number; fullY: number; currentColor: THREE.Color;
}
type PhasedRingSlot = { mesh: THREE.Mesh; material: THREE.MeshBasicMaterial; phaseOffset: number };
interface SecurityRadarRig { group: THREE.Group; maxRadiusM: number; rings: PhasedRingSlot[]; }
interface SecurityHazardRig {
  id: string; roomId: string; kind: 'smoke' | 'water_leak'; group: THREE.Group;
  dotMat: THREE.MeshBasicMaterial; optics: ReturnType<typeof buildHazardOptics>;
  floorY: number; currentTriggerLevel: number;
}

export interface SecurityFxSubsystemDeps {
  compiled: CompiledFloorPlan;
  builders: SmartFxBuilders;
  wallMap: Map<string, WallSpec>;
  wallGeoMap: Map<string, WallGeometryInfo>;
  roomMap: Map<string, RoomSpec>;
  roomMetricMap: Map<string, CompiledFloorPlan['roomMetrics'][number]>;
  openingMap: Map<string, OpeningSpec>;
  boundsCenter: Vec2Mm;
  getPreparedWallBoxes: () => PreparedWallBoxes;
}

export interface SecurityFxSubsystem {
  securityGroup: THREE.Group;
  update: (
    security: SmartHomeState['security'],
    safeElapsed: number,
    isNight: boolean,
    isSecLightBg: boolean,
    cutWallIds: Set<string>,
    cutHeightMm: number,
    lerpFast: number,
    lerpSmooth: number,
    isFirstFrame: boolean
  ) => void;
  pushInteractivePickables: (out: THREE.Object3D[]) => void;
  getDeviceObject: (kind: SmartInteractiveKind, entityId: string) => THREE.Object3D | null;
  dispose: () => void;
}

export function createSecurityFxSubsystem(deps: SecurityFxSubsystemDeps): SecurityFxSubsystem {
  const {
    compiled,
    builders,
    wallMap,
    wallGeoMap,
    roomMap,
    roomMetricMap,
    openingMap,
    boundsCenter,
    getPreparedWallBoxes,
  } = deps;
  const { trackGeo, trackMat, fxBasicMat, fxStdMat, invisibleHitMat, makeSmartGroup, fxMesh } = builders;
  const standards = compiled.standards;

  const securityGroup = new THREE.Group();
  securityGroup.name = 'fx_security';

  const cameraRigs = new Map<string, SecurityCameraRig>();
  const lockRigs = new Map<string, SecurityLockRig>();
  const contactRigs = new Map<string, SecurityContactRig>();
  const hazardRigs = new Map<string, SecurityHazardRig>();

  const camPodCollarGeo = trackGeo(new THREE.CylinderGeometry(0.062, 0.076, 0.062, 12));
  const camPodLensGeo = trackGeo(new THREE.CylinderGeometry(0.036, 0.046, 0.095, 10));
  camPodLensGeo.rotateX(Math.PI / 2);
  const camPodAccentRingGeo = trackGeo(new THREE.TorusGeometry(0.039, 0.0065, 5, 14));
  const camPodLedGeo = trackGeo(new THREE.SphereGeometry(0.012, 8, 6));
  const camPodBodyMat = fxStdMat(0xf1eee9, 0.24, 0.08);
  const camPodLensMat = fxStdMat(0x1b1d22, 0.14, 0.42);
  const camPodAccentMat = fxStdMat(0xb8bec6, 0.22, 0.84);
  const camHitGeo = trackGeo(new THREE.BoxGeometry(0.38, 0.38, 0.38));

  // 门锁实体与点击热区由 wallBuilder 挂在入户门 pivot 上的 smart_lock_body 承担（随门转动），
  // 这里只保留贴入户门槛内侧地坪的极细解锁/布防/告警微光环（#552 移除原地悬空的黑色锁体与指环）。
  const lockRingGeo = trackGeo(new THREE.RingGeometry(0.118, 0.1245, 48));
  lockRingGeo.rotateX(-Math.PI / 2);
  const lockOuterWaveGeo = trackGeo(new THREE.RingGeometry(0.15, 0.1545, 48));
  lockOuterWaveGeo.rotateX(-Math.PI / 2);

  const contactMainGeo = trackGeo(new THREE.BoxGeometry(0.056, 0.016, 0.014));
  const contactMagGeo = trackGeo(new THREE.BoxGeometry(0.024, 0.013, 0.012));
  const contactLedGeo = trackGeo(new THREE.BoxGeometry(0.018, 0.004, 0.003));
  const perimeterParts = [
    new THREE.BoxGeometry(0.46, 0.014, 0.014),
    new THREE.SphereGeometry(0.018, 6, 5).translate(-0.23, 0, 0),
    new THREE.SphereGeometry(0.018, 6, 5).translate(0.23, 0, 0),
  ];
  const contactPerimeterGeo = trackGeo(mergeGeometries(perimeterParts));
  for (const part of perimeterParts) part.dispose();
  const contactWarnRingGeo = trackGeo(new THREE.RingGeometry(0.118, 0.1255, 40));
  contactWarnRingGeo.rotateX(-Math.PI / 2);
  const contactHitGeo = trackGeo(new THREE.BoxGeometry(0.22, 0.16, 0.14));

  const leakBodyGeo = trackGeo(new THREE.CylinderGeometry(0.048, 0.05, 0.016, 12));
  const leakRingGeo = trackGeo(new THREE.RingGeometry(0.032, 0.039, 14));
  leakRingGeo.rotateX(-Math.PI / 2);
  const smokeBodyGeo = trackGeo(new THREE.CylinderGeometry(0.064, 0.06, 0.026, 12));
  const smokeVentGeo = trackGeo(new THREE.RingGeometry(0.037, 0.046, 14));
  smokeVentGeo.rotateX(-Math.PI / 2);
  const hazardPinLedGeo = trackGeo(new THREE.SphereGeometry(0.006, 6, 5));
  const hazardHitGeo = trackGeo(new THREE.BoxGeometry(0.36, 0.36, 0.36));

  const sensorWhiteMat = fxStdMat(0xefede8, 0.28, 0.06);
  const sensorDarkVentMat = fxStdMat(0x3b3e45, 0.55, 0.25);

  const resolveOpeningPose = (openingId: string) => {
    const opening = openingMap.get(openingId);
    if (!opening) return null;
    const wall = wallMap.get(opening.wallId);
    const wallGeo = wallGeoMap.get(opening.wallId);
    if (!wall || !wallGeo) return null;
    const ox = wall.start[0] + wallGeo.tx * opening.offsetAlongWall;
    const oy = wall.start[1] + wallGeo.ty * opening.offsetAlongWall;
    const { inwardNormal, interiorRoom } = resolveWallInteriorSide(
      wallGeo,
      ox,
      oy,
      compiled.spec.rooms,
      boundsCenter
    );
    const dim = getOpeningDimensions(opening, standards);
    const floorElevMm = interiorRoom?.floorElevationMm ?? 0;
    return {
      opening,
      wall,
      wallGeo,
      ox,
      oy,
      inwardNormal,
      dim,
      floorElevMm,
      rotationY: facingToRotationY(inwardNormal[0], inwardNormal[1]),
    };
  };

  const syncCameraWallLut = (
    rig: Pick<SecurityCameraRig, 'lutX' | 'lutY' | 'lutRange' | 'wallDistanceLut' | 'lastUpdatedYawRad'>,
    cam: SecurityCameraState
  ) => {
    const cx = cam.positionMm[0];
    const cy = cam.positionMm[1];
    if (rig.lutX === cx && rig.lutY === cy && rig.lutRange === cam.rangeMm) return;
    rig.wallDistanceLut = buildCameraWallDistanceLut({
      originMm: cam.positionMm,
      rangeMm: cam.rangeMm,
      walls: compiled.spec.walls,
      standards: compiled.standards,
      preparedBoxes: getPreparedWallBoxes(),
    });
    rig.lutX = cx;
    rig.lutY = cy;
    rig.lutRange = cam.rangeMm;
    rig.lastUpdatedYawRad = Number.NaN;
  };

  const ensureCameraRig = (cam: SecurityCameraState, initialPower: number): SecurityCameraRig => {
    const existing = cameraRigs.get(cam.id);
    const floorY = mm(roomMap.get(cam.roomId)?.floorElevationMm ?? 0);
    const sectorY = floorY + 0.012;
    const podY = cam.itemId ? 2.25 : 2.05;

    if (existing) {
      const rangeGrew = cam.rangeMm > existing.rangeMm;
      syncCameraWallLut(existing, cam);
      if (existing.fovDeg !== cam.fovDeg || existing.rangeMm !== cam.rangeMm || existing.sectorY !== sectorY) {
        existing.fovDeg = cam.fovDeg;
        existing.rangeMm = cam.rangeMm;
        existing.sectorY = sectorY;
        existing.sectorMesh.position.y = sectorY;
        if (rangeGrew) {
          const maxRangeM = Math.max(0.8, mm(cam.rangeMm));
          const sSphere = existing.fovBuffers.sectorGeo.boundingSphere;
          if (sSphere) { sSphere.center.set(0, 0, 0); sSphere.radius = Math.max(maxRangeM, podY) + 0.5; }
          const cSphere = existing.fovBuffers.coneGeo.boundingSphere;
          if (cSphere) { cSphere.center.set(0, existing.podY * 0.5, 0); cSphere.radius = Math.hypot(maxRangeM, existing.podY) + 0.5; }
        }
        existing.lastUpdatedYawRad = Number.NaN;
      }
      return existing;
    }

    const g = makeSmartGroup(
      `sec_cam_${cam.id}`,
      'camera',
      cam.id,
      [mm(cam.positionMm[0]), 0, mm(cam.positionMm[1])],
      undefined,
      cam.itemId ? { itemId: cam.itemId } : undefined
    );
    const panGroup = new THREE.Group();
    panGroup.rotation.y = THREE.MathUtils.degToRad(cam.facingDeg);
    g.add(panGroup);

    if (!cam.itemId) {
      fxMesh(panGroup, camPodCollarGeo, camPodBodyMat, 0, [0, podY + 0.03, 0], { untrackGeo: true });
      fxMesh(panGroup, camPodLensGeo, camPodLensMat, 0, [0, podY, 0.024], { untrackGeo: true });
      fxMesh(panGroup, camPodAccentRingGeo, camPodAccentMat, 0, [0, podY, 0.062], { untrackGeo: true });
    }
    fxMesh(panGroup, camHitGeo, invisibleHitMat, 0, [0, podY, 0.01], { untrackGeo: true, layer: 2 });
    const podMat = fxBasicMat(0xe2e5ea, 0.72, { side: THREE.DoubleSide });
    fxMesh(panGroup, camPodLedGeo, podMat, 8, [0, podY, 0.072], { untrackGeo: true });

    const wallDistanceLut = buildCameraWallDistanceLut({
      originMm: cam.positionMm,
      rangeMm: cam.rangeMm,
      walls: compiled.spec.walls,
      standards: compiled.standards,
      preparedBoxes: getPreparedWallBoxes(),
    });
    const fovBuffers = createCameraFovDynamicBuffers(cam.rangeMm, podY);
    const initialYawRad = THREE.MathUtils.degToRad(cam.facingDeg);
    updateCameraFovBuffersInPlace(fovBuffers, wallDistanceLut, initialYawRad, cam.fovDeg, cam.rangeMm, podY, sectorY);
    const sectorMat = trackMat(createRoomCameraFanMaterial());
    const sectorMesh = fxMesh(g, fovBuffers.sectorGeo, sectorMat, 8, [0, sectorY, 0], {
      visible: false,
      skipRaycast: true,
    });

    const arcMat = trackMat(new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, depthWrite: false }));
    const arc = new THREE.LineSegments(trackGeo(fovBuffers.coneGeo), arcMat);
    arc.renderOrder = 9;
    arc.visible = false;
    arc.raycast = noRaycast;
    g.add(arc);

    securityGroup.add(g);
    const rig: SecurityCameraRig = {
      id: cam.id, itemId: cam.itemId, group: g, panGroup, podMat, sectorMesh, sectorMat, arc, arcMat,
      fovBuffers, wallDistanceLut, lutX: cam.positionMm[0], lutY: cam.positionMm[1], lutRange: cam.rangeMm,
      fovDeg: cam.fovDeg, rangeMm: cam.rangeMm, sectorY, podY,
      lastUpdatedYawRad: initialYawRad, currentPower: initialPower,
    };
    cameraRigs.set(cam.id, rig);
    return rig;
  };

  const ensureLockRig = (lock: SmartLockState): SecurityLockRig | null => {
    const existing = lockRigs.get(lock.id);
    if (existing) return existing;
    const pose = resolveOpeningPose(lock.openingId);
    if (!pose) return null;

    const latchSign = (pose.opening.hingeAt ?? 'start') === 'start' ? 1 : -1;
    const latchAlongMm = latchSign * Math.max(120, pose.dim.width * 0.34);
    const outOffMm = pose.wallGeo.thickness * 0.5 + 36;
    const baseX = mm(pose.ox + pose.wallGeo.tx * latchAlongMm + pose.inwardNormal[0] * outOffMm);
    const baseZ = mm(pose.oy + pose.wallGeo.ty * latchAlongMm + pose.inwardNormal[1] * outOffMm);
    const floorY = mm(pose.floorElevMm);

    const g = makeSmartGroup(`sec_lock_${lock.id}`, 'lock', lock.id, [baseX, floorY, baseZ], pose.rotationY);
    const ringMat = fxBasicMat(0xdde0e5, 0, { side: THREE.DoubleSide, poly: -3 });
    const ringMesh = fxMesh(g, lockRingGeo, ringMat, 9, [0, 0.014, 0.38], {
      skipRaycast: true, untrackGeo: true, visible: false,
    });
    const outerWaveMat = fxBasicMat(0xdde0e5, 0, { side: THREE.DoubleSide, poly: -3 });
    const outerWaveMesh = fxMesh(g, lockOuterWaveGeo, outerWaveMat, 9, [0, 0.012, 0.38], {
      skipRaycast: true, untrackGeo: true, visible: false,
    });

    securityGroup.add(g);
    const rig: SecurityLockRig = {
      id: lock.id, group: g, ringMesh, ringMat, outerWaveMesh, outerWaveMat,
      baseX, baseZ, floorY, currentColor: new THREE.Color(lock.locked ? 0xdde0e5 : 0xe0b25c), reveal: 0,
    };
    lockRigs.set(lock.id, rig);
    return rig;
  };

  const ensureContactRig = (
    contact: DoorWindowSensorState,
    cutWallIds: Set<string>,
    cutHeightMm: number
  ): SecurityContactRig | null => {
    const existing = contactRigs.get(contact.id);
    if (existing) return existing;
    const pose = resolveOpeningPose(contact.openingId);
    if (!pose) return null;

    const outOffMm = pose.wallGeo.thickness * 0.5 + 16;
    const baseX = mm(pose.ox + pose.inwardNormal[0] * outOffMm);
    const baseZ = mm(pose.oy + pose.inwardNormal[1] * outOffMm);
    const floorY = mm(pose.floorElevMm);
    const fullY = Math.max(floorY + 0.5, mm(pose.dim.sillHeight + pose.dim.height) - 0.04);
    const initialY = cutWallIds.has(pose.wall.id) ? Math.min(fullY, mm(cutHeightMm) + 0.04) : fullY;

    const g = makeSmartGroup(`sec_contact_${contact.id}`, 'contact', contact.id, [baseX, initialY, baseZ], pose.rotationY);
    fxMesh(g, contactMainGeo, sensorWhiteMat, 0, [-0.012, 0, 0], { untrackGeo: true });
    fxMesh(g, contactMagGeo, sensorWhiteMat, 0, [0.032, 0, 0], { untrackGeo: true });
    fxMesh(g, contactHitGeo, invisibleHitMat, 0, undefined, { untrackGeo: true }).layers.set(2);

    const barMat = fxBasicMat(0xd4d7dc, 0.35);
    fxMesh(g, contactLedGeo, barMat, 8, [-0.012, 0, 0.008], { untrackGeo: true });

    const perimeterMat = fxBasicMat(0x059669, 0);
    const perimeter = fxMesh(g, contactPerimeterGeo, perimeterMat, 9, [0, 0.028, 0.014], {
      skipRaycast: true, untrackGeo: true, visible: false,
    });

    const warnRingMat = fxBasicMat(0xef4444, 0, { blending: THREE.AdditiveBlending, side: THREE.DoubleSide, poly: -3 });
    const warnRingMesh = fxMesh(g, contactWarnRingGeo, warnRingMat, 8, undefined, {
      skipRaycast: true, untrackGeo: true, visible: false,
    });

    securityGroup.add(g);
    const rig: SecurityContactRig = {
      id: contact.id, wallId: pose.wall.id, group: g, barMat, perimeter, perimeterMat, warnRingMesh, warnRingMat,
      baseX, baseZ, fullY, currentColor: new THREE.Color(contact.open ? 0xef4444 : 0xd4d7dc),
    };
    contactRigs.set(contact.id, rig);
    return rig;
  };

  const ensureHazardRig = (hazard: HazardSensorState, initialTrig: number): SecurityHazardRig | null => {
    const existing = hazardRigs.get(hazard.id);
    if (existing) return existing;
    const rm = roomMetricMap.get(hazard.roomId);
    if (!rm) return null;
    const floorY = mm(roomMap.get(hazard.roomId)?.floorElevationMm ?? 0);
    const isSmoke = hazard.kind === 'smoke';
    const sensorY = isSmoke ? 2.32 : 0.008;

    const g = makeSmartGroup(`sec_hazard_${hazard.id}`, 'hazard', hazard.id, [mm(rm.centroidMm[0]), floorY, mm(rm.centroidMm[1])]);
    const bodyMesh = fxMesh(g, isSmoke ? smokeBodyGeo : leakBodyGeo, sensorWhiteMat, 0, [0, sensorY, 0], { untrackGeo: true });
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    fxMesh(g, isSmoke ? smokeVentGeo : leakRingGeo, isSmoke ? sensorDarkVentMat : camPodAccentMat, 0, [0, isSmoke ? sensorY - 0.011 : sensorY + 0.009, 0], { untrackGeo: true });
    fxMesh(g, hazardHitGeo, invisibleHitMat, 0, [0, isSmoke ? sensorY : 0.04, 0], { untrackGeo: true }).layers.set(2);

    const dotMat = fxBasicMat(0xd8dce0, 0.32);
    fxMesh(g, hazardPinLedGeo, dotMat, 8, [0, isSmoke ? sensorY - 0.014 : sensorY + 0.011, 0], { untrackGeo: true });
    const optics = buildHazardOptics(g, hazard.kind, [0, isSmoke ? sensorY - 0.018 : 0.012, 0], isSmoke ? 0.98 : 0.92, 0.98);

    securityGroup.add(g);
    const rig: SecurityHazardRig = {
      id: hazard.id, roomId: hazard.roomId, kind: hazard.kind, group: g,
      dotMat, optics, floorY, currentTriggerLevel: initialTrig,
    };
    hazardRigs.set(hazard.id, rig);
    return rig;
  };

  // 离家布防玄关/客厅安防极细雷达波纹层 (fx_security_radar)
  const securityRadarGroup = new THREE.Group();
  securityRadarGroup.name = 'fx_security_radar';
  securityRadarGroup.visible = false;
  const securityRadarRigs: SecurityRadarRig[] = [];
  const securityRadarRingGeo = trackGeo(new THREE.RingGeometry(0.955, 1.0, 48));
  securityRadarRingGeo.rotateX(-Math.PI / 2);

  const radarAnchorRooms = compiled.roomMetrics.filter((rm) => {
    const t = roomMap.get(rm.id)?.type;
    return t === 'entry' || t === 'living' || t === 'living_dining';
  });
  for (const rm of radarAnchorRooms.slice(0, 2)) {
    const roomSpec = roomMap.get(rm.id);
    const floorY = mm(roomSpec?.floorElevationMm ?? 0) + 0.04;
    const maxRadiusM = roomSpec ? computeRoomInscribedRadiusM(rm.centroidMm, roomSpec.polygon) : 0.85;
    const rg = new THREE.Group();
    rg.position.set(mm(rm.centroidMm[0]), floorY, mm(rm.centroidMm[1]));
    const rings: PhasedRingSlot[] = [];
    for (let i = 0; i < 2; i++) {
      const mat = fxBasicMat(0x059669, 0.5, { side: THREE.DoubleSide, poly: -4 });
      const mesh = new THREE.Mesh(securityRadarRingGeo, mat);
      mesh.position.y = i * 0.0015;
      mesh.renderOrder = 8;
      mesh.raycast = noRaycast;
      rg.add(mesh);
      rings.push({ mesh, material: mat, phaseOffset: i * 0.5 });
    }
    securityRadarGroup.add(rg);
    securityRadarRigs.push({ group: rg, maxRadiusM, rings });
  }
  securityGroup.add(securityRadarGroup);

  const securityStaticBatch = createDynamicStaticBatch();
  const securityStaticMats = new Set<THREE.Material>([
    sensorWhiteMat,
    sensorDarkVentMat,
    camPodAccentMat,
  ]);
  const tmpColorA = new THREE.Color();
  const tmpColorB = new THREE.Color();
  const seenCamIds = new Set<string>();
  const seenLockIds = new Set<string>();
  const seenContactIds = new Set<string>();
  const seenHazardIds = new Set<string>();
  const hazardsByRoom = new Map<string, HazardSensorState[]>();

  const update: SecurityFxSubsystem['update'] = (
    security,
    safeElapsed,
    _isNight,
    isSecLightBg,
    cutWallIds,
    cutHeightMm,
    lerpFast,
    lerpSmooth,
    isFirstFrame
  ) => {
    const hasSecurityAlert = security.activeAlert?.kind === 'intrusion';

    seenCamIds.clear();
    for (let idx = 0; idx < security.cameras.length; idx++) {
      const cam = security.cameras[idx];
      seenCamIds.add(cam.id);
      const rig = ensureCameraRig(cam, isFirstFrame && cam.on ? 1 : 0);
      rig.group.visible = true;
      rig.group.position.set(mm(cam.positionMm[0]), 0, mm(cam.positionMm[1]));

      rig.currentPower = THREE.MathUtils.lerp(rig.currentPower, cam.on ? 1 : 0, lerpSmooth);
      const panRad = cam.on ? Math.sin(safeElapsed * 0.85 + idx) * 0.36 : 0;
      const worldYawRad = THREE.MathUtils.degToRad(cam.facingDeg) + panRad;
      rig.panGroup.rotation.y = worldYawRad;

      syncCameraWallLut(rig, cam);

      if (Number.isNaN(rig.lastUpdatedYawRad) || Math.abs(worldYawRad - rig.lastUpdatedYawRad) > 1e-5) {
        updateCameraFovBuffersInPlace(
          rig.fovBuffers,
          rig.wallDistanceLut,
          worldYawRad,
          cam.fovDeg,
          cam.rangeMm,
          rig.podY,
          rig.sectorY
        );
        rig.lastUpdatedYawRad = worldYawRad;
      }

      updateCameraOptics(
        rig,
        cam.on ? rig.currentPower : 0,
        hasSecurityAlert || cam.motionDetected,
        isSecLightBg,
        safeElapsed + idx
      );
    }
    for (const [id, rig] of cameraRigs.entries()) if (!seenCamIds.has(id)) rig.group.visible = false;

    const isAwayArmed = security.armMode === 'away_armed';
    seenLockIds.clear();
    for (const lock of security.locks) {
      const rig = ensureLockRig(lock);
      if (!rig) continue;
      seenLockIds.add(lock.id);
      rig.group.visible = true;
      rig.group.position.set(rig.baseX, rig.floorY, rig.baseZ);
      // 克制的门槛地坪微光：反锁待机完全隐藏；解锁琥珀、离家布防冰青、告警柔红，均为慢呼吸 + 极细外扩涟漪
      let targetHex = 0xdde0e5;
      let ringOpacity = 0;
      let ringScale = 1;
      let waveCycle = -1;
      let wavePeak = 0;
      if (hasSecurityAlert) {
        const pulse = 0.5 + 0.5 * Math.sin(safeElapsed * 3.6);
        targetHex = isSecLightBg ? 0xdc5a5a : 0xf08a8a;
        ringScale = 1.0 + 0.06 * pulse; ringOpacity = 0.48 + 0.2 * pulse;
        waveCycle = (safeElapsed * 0.78) % 1; wavePeak = 0.5;
      } else if (lock.locked && isAwayArmed) {
        const breathe = 0.5 + 0.5 * Math.sin(safeElapsed * 1.9);
        targetHex = isSecLightBg ? 0x3f8f86 : 0x9adfd2;
        ringScale = 1.0 + 0.04 * breathe; ringOpacity = 0.28 + 0.12 * breathe;
        waveCycle = (safeElapsed * 0.42) % 1; wavePeak = isSecLightBg ? 0.3 : 0.34;
      } else if (!lock.locked) {
        const breathe = 0.5 + 0.5 * Math.sin(safeElapsed * 2.2);
        targetHex = isSecLightBg ? 0xb98a3c : 0xe6c48a;
        ringScale = 1.0 + 0.05 * breathe; ringOpacity = 0.36 + 0.14 * breathe;
      }
      rig.reveal = THREE.MathUtils.lerp(rig.reveal, ringOpacity > 0 ? 1 : 0, lerpSmooth);
      if (rig.reveal < 0.004) rig.reveal = 0;
      if (ringOpacity > 0) rig.currentColor.lerp(tmpColorA.setHex(targetHex), lerpFast);
      rig.ringMesh.visible = rig.reveal > 0;
      rig.ringMesh.scale.setScalar(ringScale);
      rig.ringMat.opacity = ringOpacity * rig.reveal;
      rig.outerWaveMesh.visible = rig.reveal > 0 && waveCycle >= 0;
      if (waveCycle >= 0) {
        rig.outerWaveMesh.scale.setScalar(THREE.MathUtils.lerp(0.96, 2.0, waveCycle));
        rig.outerWaveMat.opacity = Math.pow(Math.sin(waveCycle * Math.PI), 1.4) * wavePeak * rig.reveal;
      } else {
        rig.outerWaveMat.opacity = 0;
      }
      rig.ringMat.color.copy(rig.currentColor);
      rig.outerWaveMat.color.copy(rig.currentColor);
    }
    for (const [id, rig] of lockRigs.entries()) if (!seenLockIds.has(id)) rig.group.visible = false;

    seenContactIds.clear();
    for (let idx = 0; idx < security.contacts.length; idx++) {
      const contact = security.contacts[idx], rig = ensureContactRig(contact, cutWallIds, cutHeightMm);
      if (!rig) continue;
      seenContactIds.add(contact.id);
      rig.group.visible = true;
      rig.group.position.set(
        rig.baseX,
        cutWallIds.has(rig.wallId) ? Math.min(rig.fullY, mm(cutHeightMm) + 0.04) : rig.fullY,
        rig.baseZ
      );
      if (contact.open && security.armMode !== 'disarmed') {
        // 布防下门窗开启：柔红琥珀慢呼吸 + 极细地面涟漪（#552 去掉 7.5Hz 硬闪与厚重红环）
        const pulse = 0.5 + 0.5 * Math.sin(safeElapsed * 3.2 + idx * 0.7), ringCycle = (safeElapsed * 0.7 + idx * 0.23) % 1;
        rig.currentColor.lerp(tmpColorA.setHex(0xe9a25f).lerp(tmpColorB.setHex(0xf08a8a), 0.35 + 0.65 * pulse), lerpFast);
        rig.barMat.color.copy(rig.currentColor); rig.barMat.opacity = 0.7 + 0.2 * pulse;
        rig.perimeter.visible = true; rig.perimeterMat.color.copy(rig.currentColor);
        rig.perimeterMat.opacity = 0.5 + 0.16 * pulse;
        rig.warnRingMesh.visible = true;
        const sc = THREE.MathUtils.lerp(0.92, 1.9, ringCycle);
        rig.warnRingMesh.scale.set(sc, 1, sc); rig.warnRingMat.opacity = Math.pow(Math.sin(ringCycle * Math.PI), 1.4) * 0.48;
      } else {
        rig.warnRingMesh.visible = false;
        const guardPulse = 0.86 + 0.14 * Math.sin(safeElapsed * 2.6 + idx * 0.65);
        const hex = contact.open ? 0x38bdf8 : isAwayArmed ? (isSecLightBg ? 0x059669 : 0x34d399) : 0xd4d7dc;
        rig.currentColor.lerp(tmpColorA.setHex(hex), lerpFast);
        rig.barMat.color.copy(rig.currentColor);
        rig.barMat.opacity = contact.open ? 0.72 : isAwayArmed ? 0.9 : 0.28;
        rig.perimeter.visible = !contact.open && isAwayArmed;
        if (rig.perimeter.visible) {
          rig.perimeterMat.color.setHex(isSecLightBg ? 0x059669 : 0x6ee7b7);
          rig.perimeterMat.opacity = (isSecLightBg ? 0.78 : 0.84) * guardPulse;
        } else {
          rig.perimeterMat.opacity = 0;
        }
      }
    }
    for (const [id, rig] of contactRigs.entries()) if (!seenContactIds.has(id)) rig.group.visible = false;

    securityRadarGroup.visible = isAwayArmed && securityRadarRigs.length > 0;
    if (securityRadarGroup.visible) {
      const radarHex = isSecLightBg ? 0x059669 : 0x34d399;
      for (let rIdx = 0; rIdx < securityRadarRigs.length; rIdx++) {
        const rr = securityRadarRigs[rIdx];
        for (const ring of rr.rings) {
          const cycle = (safeElapsed * 0.48 + ring.phaseOffset + rIdx * 0.25) % 1;
          const sc = THREE.MathUtils.lerp(0.2 * rr.maxRadiusM, rr.maxRadiusM, cycle);
          ring.mesh.scale.set(sc, 1, sc);
          ring.material.color.setHex(radarHex);
          ring.material.opacity = Math.pow(Math.sin(cycle * Math.PI), 1.35) * (isSecLightBg ? 0.52 : 0.62);
        }
      }
    }

    for (const list of hazardsByRoom.values()) list.length = 0;
    for (const h of security.hazards) (hazardsByRoom.get(h.roomId) ?? hazardsByRoom.set(h.roomId, []).get(h.roomId)!).push(h);
    seenHazardIds.clear();
    for (let idx = 0; idx < security.hazards.length; idx++) {
      const hazard = security.hazards[idx], rig = ensureHazardRig(hazard, isFirstFrame && hazard.triggered ? 1 : 0);
      if (!rig) continue;
      seenHazardIds.add(hazard.id); rig.group.visible = true;
      const rm = roomMetricMap.get(hazard.roomId);
      if (rm) {
        const rh = hazardsByRoom.get(hazard.roomId);
        let offX = 0, offZ = 0;
        if (rh && rh.length === 2) {
          if (hazard.kind === 'smoke') { offX = -0.28; offZ = -0.18; }
          else if (hazard.kind === 'water_leak') { offX = 0.28; offZ = 0.18; }
          else offX = rh.indexOf(hazard) === 0 ? -0.28 : 0.28;
        } else if (rh && rh.length > 2) {
          const angle = (Math.max(0, rh.indexOf(hazard)) / rh.length) * Math.PI * 2;
          offX = Math.cos(angle) * 0.32; offZ = Math.sin(angle) * 0.24;
        }
        rig.group.position.set(mm(rm.centroidMm[0]) + offX, rig.floorY, mm(rm.centroidMm[1]) + offZ);
      }
      rig.currentTriggerLevel = THREE.MathUtils.lerp(rig.currentTriggerLevel, hazard.triggered ? 1 : 0, lerpFast);
      rig.optics.update(safeElapsed + idx, rig.currentTriggerLevel);
      if (rig.currentTriggerLevel < 0.01) {
        rig.dotMat.color.setHex(0xd8dce0);
        rig.dotMat.opacity = 0.28;
      } else {
        rig.dotMat.color.setHex(hazard.kind === 'smoke' ? 0xff986a : 0x99d4e0);
        rig.dotMat.opacity = 0.76 + 0.16 * Math.sin((safeElapsed + idx) * 1.85);
      }
    }
    for (const [id, rig] of hazardRigs.entries()) {
      if (!seenHazardIds.has(id)) {
        rig.group.visible = false;
      }
    }

    let secSig = 0;
    if (cutWallIds.size === 0) {
      let vl = 0, vc = 0, vh = 0;
      for (const r of lockRigs.values()) if (r.group.visible) vl++;
      for (const r of contactRigs.values()) if (r.group.visible) vc++;
      for (const r of hazardRigs.values()) if (r.group.visible) vh++;
      secSig = (vl << 16) | (vc << 8) | vh;
    }
    syncDynamicStaticBatch(
      securityStaticBatch,
      securityGroup,
      cutWallIds.size === 0 && secSig > 0,
      secSig,
      () =>
        collectMeshesFromRoots(
          [...lockRigs.values(), ...contactRigs.values(), ...hazardRigs.values()].map((r) => r.group),
          (m) => !Array.isArray(m.material) && securityStaticMats.has(m.material)
        )
    );
  };

  const pushInteractivePickables = (out: THREE.Object3D[]) => {
    for (const rig of cameraRigs.values()) if (rig.group.visible) out.push(rig.group);
    for (const rig of lockRigs.values()) if (rig.group.visible) out.push(rig.group);
    for (const rig of contactRigs.values()) if (rig.group.visible) out.push(rig.group);
    for (const rig of hazardRigs.values()) if (rig.group.visible) out.push(rig.group);
  };

  const getDeviceObject = (kind: SmartInteractiveKind, entityId: string): THREE.Object3D | null => {
    if (kind === 'camera') return cameraRigs.get(entityId)?.group ?? null;
    if (kind === 'lock') return lockRigs.get(entityId)?.group ?? null;
    if (kind === 'contact') return contactRigs.get(entityId)?.group ?? null;
    if (kind === 'hazard') return hazardRigs.get(entityId)?.group ?? null;
    return null;
  };

  const dispose = () => {
    clearDynamicStaticBatch(securityStaticBatch, securityGroup);
    cameraRigs.clear();
    lockRigs.clear();
    contactRigs.clear();
    for (const rig of hazardRigs.values()) rig.optics.dispose();
    hazardRigs.clear();
    seenCamIds.clear();
    seenLockIds.clear();
    seenContactIds.clear();
    seenHazardIds.clear();
    hazardsByRoom.clear();
    securityRadarRigs.length = 0;
    securityGroup.clear();
  };

  return { securityGroup, update, pushInteractivePickables, getDeviceObject, dispose };
}
