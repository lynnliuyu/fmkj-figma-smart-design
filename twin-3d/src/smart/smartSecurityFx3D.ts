import * as THREE from 'three';
import { createRoomCameraFanMaterial } from '../assets/poweredEffectsOptics';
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
  id: string; wallId: string; group: THREE.Group; ringMesh: THREE.Mesh; ringMat: THREE.MeshBasicMaterial;
  outerWaveMesh: THREE.Mesh; outerWaveMat: THREE.MeshBasicMaterial; dotMat: THREE.MeshBasicMaterial;
  baseX: number; baseZ: number; floorY: number; currentColor: THREE.Color;
}
interface SecurityContactRig {
  id: string; wallId: string; group: THREE.Group; barMat: THREE.MeshBasicMaterial;
  perimeterGroup: THREE.Group; perimeterMat: THREE.MeshBasicMaterial;
  warnRingMesh: THREE.Mesh; warnRingMat: THREE.MeshBasicMaterial;
  baseX: number; baseZ: number; fullY: number; currentColor: THREE.Color;
}
type PhasedRingSlot = { mesh: THREE.Mesh; material: THREE.MeshBasicMaterial; phaseOffset: number };
interface SecurityRadarRig { group: THREE.Group; maxRadiusM: number; rings: PhasedRingSlot[]; }
interface SecurityHazardRig {
  id: string; roomId: string; kind: 'smoke' | 'water_leak'; group: THREE.Group;
  dotMesh: THREE.Mesh; dotMat: THREE.MeshBasicMaterial; columnMesh: THREE.Mesh; columnMat: THREE.MeshBasicMaterial;
  alarmRings: PhasedRingSlot[]; alarmLight: THREE.PointLight; floorY: number; currentTriggerLevel: number;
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
  hazardColumnTex: THREE.Texture | null;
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
    hazardColumnTex,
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

  const lockBodyGeo = trackGeo(new THREE.BoxGeometry(0.044, 0.25, 0.026));
  const lockFpRingGeo = trackGeo(new THREE.RingGeometry(0.011, 0.0155, 14));
  const lockLedSlitGeo = trackGeo(new THREE.BoxGeometry(0.022, 0.005, 0.004));
  const lockRingGeo = trackGeo(new THREE.RingGeometry(0.115, 0.132, 24));
  lockRingGeo.rotateX(-Math.PI / 2);
  const lockOuterWaveGeo = trackGeo(new THREE.RingGeometry(0.145, 0.16, 24));
  lockOuterWaveGeo.rotateX(-Math.PI / 2);
  const lockHitGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.34, 0.16));

  const contactMainGeo = trackGeo(new THREE.BoxGeometry(0.056, 0.016, 0.014));
  const contactMagGeo = trackGeo(new THREE.BoxGeometry(0.024, 0.013, 0.012));
  const contactLedGeo = trackGeo(new THREE.BoxGeometry(0.018, 0.004, 0.003));
  const contactPerimeterGeo = trackGeo(new THREE.BoxGeometry(0.46, 0.014, 0.014));
  const contactBeadGeo = trackGeo(new THREE.SphereGeometry(0.018, 6, 5));
  const contactWarnRingGeo = trackGeo(new THREE.RingGeometry(0.11, 0.14, 18));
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
  const hazardColumnGeo = trackGeo(new THREE.CylinderGeometry(0.22, 0.34, 2.2, 14, 1, true));
  const hazardRingGeo = trackGeo(new THREE.RingGeometry(0.88, 1.0, 28));
  hazardRingGeo.rotateX(-Math.PI / 2);

  const sensorWhiteMat = fxStdMat(0xefede8, 0.28, 0.06);
  const lockEscutcheonMat = fxStdMat(0x262930, 0.24, 0.52);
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

  const ensureLockRig = (lock: SmartLockState, cutWallIds: Set<string>): SecurityLockRig | null => {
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
    const initialY = floorY + (cutWallIds.has(pose.wall.id) ? 0.5 : 1.04);

    const g = makeSmartGroup(`sec_lock_${lock.id}`, 'lock', lock.id, [baseX, initialY, baseZ], pose.rotationY);
    const bodyMesh = fxMesh(g, lockBodyGeo, lockEscutcheonMat, 0, undefined, { untrackGeo: true });
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    fxMesh(g, lockFpRingGeo, camPodAccentMat, 0, [0, 0.036, 0.014], { untrackGeo: true });
    fxMesh(g, lockHitGeo, invisibleHitMat, 0, undefined, { untrackGeo: true }).layers.set(2);

    const ringMat = fxBasicMat(0x059669, 0, { side: THREE.DoubleSide, poly: -3 });
    const ringMesh = fxMesh(g, lockRingGeo, ringMat, 9, [0, floorY - initialY + 0.036, 0.38], {
      skipRaycast: true, untrackGeo: true, visible: false,
    });
    const outerWaveMat = fxBasicMat(0x059669, 0, { side: THREE.DoubleSide, poly: -3 });
    const outerWaveMesh = fxMesh(g, lockOuterWaveGeo, outerWaveMat, 9, [0, floorY - initialY + 0.034, 0.38], {
      skipRaycast: true, untrackGeo: true, visible: false,
    });
    const dotMat = fxBasicMat(lock.locked ? 0xdde0e5 : 0xf59e0b, lock.locked ? 0.62 : 0.92);
    fxMesh(g, lockLedSlitGeo, dotMat, 8, [0, 0.095, 0.014], { untrackGeo: true });

    securityGroup.add(g);
    const rig: SecurityLockRig = {
      id: lock.id, wallId: pose.wall.id, group: g, ringMesh, ringMat, outerWaveMesh, outerWaveMat, dotMat,
      baseX, baseZ, floorY, currentColor: new THREE.Color(lock.locked ? 0xdde0e5 : 0xf59e0b),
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
    const perimeterGroup = new THREE.Group();
    perimeterGroup.position.set(0, 0.028, 0.014);
    perimeterGroup.visible = false;
    fxMesh(perimeterGroup, contactPerimeterGeo, perimeterMat, 9, undefined, { skipRaycast: true, untrackGeo: true });
    fxMesh(perimeterGroup, contactBeadGeo, perimeterMat, 9, [-0.23, 0, 0], { skipRaycast: true, untrackGeo: true });
    fxMesh(perimeterGroup, contactBeadGeo, perimeterMat, 9, [0.23, 0, 0], { skipRaycast: true, untrackGeo: true });
    g.add(perimeterGroup);

    const warnRingMat = fxBasicMat(0xef4444, 0, { blending: THREE.AdditiveBlending, side: THREE.DoubleSide, poly: -3 });
    const warnRingMesh = fxMesh(g, contactWarnRingGeo, warnRingMat, 8, undefined, {
      skipRaycast: true, untrackGeo: true, visible: false,
    });

    securityGroup.add(g);
    const rig: SecurityContactRig = {
      id: contact.id, wallId: pose.wall.id, group: g, barMat, perimeterGroup, perimeterMat, warnRingMesh, warnRingMat,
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
    const dotMesh = fxMesh(g, hazardPinLedGeo, dotMat, 8, [0, isSmoke ? sensorY - 0.014 : sensorY + 0.011, 0], { untrackGeo: true });
    const columnMat = fxBasicMat(0xef4444, 0, { map: hazardColumnTex, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const columnMesh = fxMesh(g, hazardColumnGeo, columnMat, 9, [0, 1.12, 0], {
      skipRaycast: true, untrackGeo: true, visible: false,
    });
    const alarmRings: PhasedRingSlot[] = [0, 1].map((k) => {
      const mat = fxBasicMat(0xef4444, 0, { blending: THREE.AdditiveBlending, side: THREE.DoubleSide, poly: -4 });
      const mesh = fxMesh(g, hazardRingGeo, mat, 8, [0, 0.032 + k * 0.001, 0], {
        skipRaycast: true, untrackGeo: true, visible: false,
      });
      return { mesh, material: mat, phaseOffset: k * 0.5 };
    });

    const alarmLight = new THREE.PointLight(0xef4444, 0, 5.8, 1.6);
    alarmLight.castShadow = false;
    alarmLight.position.set(0, 1.25, 0);
    alarmLight.visible = false;
    g.add(alarmLight);

    securityGroup.add(g);
    const rig: SecurityHazardRig = {
      id: hazard.id, roomId: hazard.roomId, kind: hazard.kind, group: g,
      dotMesh, dotMat, columnMesh, columnMat, alarmRings, alarmLight, floorY, currentTriggerLevel: initialTrig,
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
    lockEscutcheonMat,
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
    isNight,
    isSecLightBg,
    cutWallIds,
    cutHeightMm,
    lerpFast,
    lerpSmooth,
    isFirstFrame
  ) => {
    const hasSecurityAlert = Boolean(security.activeAlert);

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
      const rig = ensureLockRig(lock, cutWallIds);
      if (!rig) continue;
      seenLockIds.add(lock.id);
      rig.group.visible = true;
      const targetY = rig.floorY + (cutWallIds.has(rig.wallId) ? 0.5 : 1.04);
      rig.group.position.set(rig.baseX, targetY, rig.baseZ);
      const floorLocalY = rig.floorY - targetY + 0.036;
      rig.ringMesh.position.y = floorLocalY;
      rig.outerWaveMesh.position.y = floorLocalY - 0.002;
      if (hasSecurityAlert) {
        const pulse = 0.5 + 0.5 * Math.sin(safeElapsed * 8.5), wCycle = (safeElapsed * 1.3) % 1;
        rig.currentColor.lerp(tmpColorA.setHex(0xef4444), lerpFast);
        rig.ringMesh.visible = rig.outerWaveMesh.visible = true;
        rig.ringMesh.scale.setScalar(1.08 + 0.22 * pulse); rig.ringMat.opacity = 0.62 + 0.3 * pulse;
        rig.outerWaveMesh.scale.setScalar(THREE.MathUtils.lerp(0.95, 2.25, wCycle));
        rig.outerWaveMat.opacity = Math.sin(wCycle * Math.PI) * 0.78;
        rig.dotMat.opacity = 0.85 + 0.15 * pulse;
      } else if (lock.locked && isAwayArmed) {
        const breathe = 0.5 + 0.5 * Math.sin(safeElapsed * 2.8), wCycle = (safeElapsed * 0.62) % 1;
        rig.currentColor.lerp(tmpColorA.setHex(isSecLightBg ? 0x059669 : 0x34d399), lerpFast);
        rig.ringMesh.visible = rig.outerWaveMesh.visible = true;
        rig.ringMesh.scale.setScalar(1.0 + 0.09 * breathe); rig.ringMat.opacity = 0.48 + 0.22 * breathe;
        rig.outerWaveMesh.scale.setScalar(THREE.MathUtils.lerp(0.92, 2.2, wCycle));
        rig.outerWaveMat.opacity = Math.pow(Math.sin(wCycle * Math.PI), 1.3) * (isSecLightBg ? 0.56 : 0.66);
        rig.dotMat.opacity = 0.94;
      } else if (lock.locked) {
        rig.currentColor.lerp(tmpColorA.setHex(0xdde0e5), lerpFast);
        rig.ringMesh.visible = rig.outerWaveMesh.visible = false;
        rig.ringMat.opacity = rig.outerWaveMat.opacity = 0;
        rig.dotMat.opacity = isNight ? 0.62 : 0.45;
      } else {
        const breathe = 0.5 + 0.5 * Math.sin(safeElapsed * 4.0);
        rig.currentColor.lerp(tmpColorA.setHex(0xf59e0b), lerpFast);
        rig.ringMesh.visible = true; rig.outerWaveMesh.visible = false; rig.outerWaveMat.opacity = 0;
        rig.ringMesh.scale.setScalar(1.0 + 0.12 * breathe); rig.ringMat.opacity = 0.5 + 0.22 * breathe;
        rig.dotMat.opacity = 0.95;
      }
      rig.ringMat.color.copy(rig.currentColor);
      rig.outerWaveMat.color.copy(rig.currentColor);
      rig.dotMat.color.copy(rig.currentColor);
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
        const pulse = 0.5 + 0.5 * Math.sin(safeElapsed * 7.5 + idx * 0.7), ringCycle = (safeElapsed * 1.1 + idx * 0.23) % 1;
        rig.currentColor.lerp(tmpColorA.setHex(0xf59e0b).lerp(tmpColorB.setHex(0xef4444), 0.35 + 0.65 * pulse), lerpFast);
        rig.barMat.color.copy(rig.currentColor); rig.barMat.opacity = 0.85 + 0.15 * pulse;
        rig.perimeterGroup.visible = true; rig.perimeterMat.color.copy(rig.currentColor);
        rig.perimeterMat.opacity = 0.78 + 0.18 * pulse;
        rig.warnRingMesh.visible = true;
        const sc = THREE.MathUtils.lerp(0.9, 2.2, ringCycle);
        rig.warnRingMesh.scale.set(sc, 1, sc); rig.warnRingMat.opacity = Math.sin(ringCycle * Math.PI) * 0.82;
      } else {
        rig.warnRingMesh.visible = false;
        const guardPulse = 0.86 + 0.14 * Math.sin(safeElapsed * 2.6 + idx * 0.65);
        const hex = contact.open ? 0x38bdf8 : isAwayArmed ? (isSecLightBg ? 0x059669 : 0x34d399) : 0xd4d7dc;
        rig.currentColor.lerp(tmpColorA.setHex(hex), lerpFast);
        rig.barMat.color.copy(rig.currentColor);
        rig.barMat.opacity = contact.open ? 0.72 : isAwayArmed ? 0.9 : 0.28;
        rig.perimeterGroup.visible = !contact.open && isAwayArmed;
        if (rig.perimeterGroup.visible) {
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
      if (rig.currentTriggerLevel < 0.01) {
        rig.dotMat.color.setHex(0xd8dce0); rig.dotMat.opacity = 0.28; rig.dotMesh.scale.setScalar(1);
        rig.columnMesh.visible = rig.alarmLight.visible = false; rig.alarmLight.intensity = 0;
        for (const slot of rig.alarmRings) slot.mesh.visible = false;
      } else {
        const pulse = 0.5 + 0.5 * Math.sin(safeElapsed * 7.5 + idx);
        rig.dotMat.color.setHex(0xef4444); rig.dotMat.opacity = 0.8 + 0.2 * pulse; rig.dotMesh.scale.setScalar(1.0 + 0.28 * pulse);
        rig.columnMesh.visible = true; rig.columnMat.opacity = rig.currentTriggerLevel * (0.52 + 0.38 * pulse);
        rig.columnMesh.scale.set(1.0 + 0.22 * pulse, 1, 1.0 + 0.22 * pulse);
        for (const slot of rig.alarmRings) {
          slot.mesh.visible = true;
          const cycle = (safeElapsed * 1.35 + slot.phaseOffset) % 1, rScale = THREE.MathUtils.lerp(0.22, 1.85, cycle);
          slot.mesh.scale.set(rScale, 1, rScale);
          slot.material.opacity = rig.currentTriggerLevel * Math.sin(cycle * Math.PI) * 0.95;
        }
        rig.alarmLight.visible = true; rig.alarmLight.intensity = rig.currentTriggerLevel * (3.8 + 3.2 * pulse);
      }
    }
    for (const [id, rig] of hazardRigs.entries()) {
      if (!seenHazardIds.has(id)) {
        rig.group.visible = rig.alarmLight.visible = false;
        rig.alarmLight.intensity = 0;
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
