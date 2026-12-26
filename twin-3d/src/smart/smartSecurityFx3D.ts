import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildHazardOptics, createRoomCameraFanMaterial } from '../assets/poweredEffectsOptics';
import { resolveCeilingMountElevationMm, resolveRoomWallTopElevationMm } from '../core/ceilingFlushSync';
import { mm } from '../core/geometryUtils';
import { GLB_ASSET_OVERRIDES, loadCachedRawGlbPrototype } from '../core/glbAdapter';
import { buildNonDestructiveMergedBatch } from '../core/meshMerge';
import { facingToRotationY, getOpeningDimensions, type WallGeometryInfo } from '../core/placementSolver';
import type { CompiledFloorPlan, OpeningSpec, RoomSpec, Vec2Mm, WallSpec } from '../core/types';
import {
  buildCameraWallDistanceLut, createCameraFovDynamicBuffers, updateCameraFovBuffersInPlace, updateCameraOptics,
  type CameraFovDynamicBuffers, type CameraOptics, type PreparedWallBoxes,
} from './cameraFovBuffer';
import {
  clearDynamicStaticBatch, collectMeshesFromRoots, computeRoomInscribedRadiusM, createDynamicStaticBatch,
  freezeStaticSubtree, noRaycast, resolveWallInteriorSide, syncDynamicStaticBatch,
  type SmartFxBuilders, type SmartInteractiveKind,
} from './smartFxShared';
import type {
  DoorWindowSensorState, HazardSensorState, SecurityCameraState, SmartHomeState, SmartLockState,
} from './smartHomeTypes';

interface SecurityCameraRig extends CameraOptics {
  id: string; itemId?: string; roomId: string; posMm: [number, number];
  group: THREE.Group; panGroup: THREE.Group; podMount?: THREE.Group;
  hitMesh: THREE.Mesh; ledMesh: THREE.Mesh;
  fovBuffers: CameraFovDynamicBuffers; wallDistanceLut: Float32Array;
  lutX: number; lutY: number; lutRange: number; fovDeg: number; rangeMm: number;
  sectorY: number; podY: number; lastUpdatedYawRad: number; currentPower: number;
}
interface SecurityLockRig {
  id: string; group: THREE.Group; ringMesh: THREE.Mesh; ringMat: THREE.MeshBasicMaterial;
  outerWaveMesh: THREE.Mesh; outerWaveMat: THREE.MeshBasicMaterial;
  baseX: number; baseZ: number; floorY: number; currentColor: THREE.Color; reveal: number;
}
interface SecurityContactRig {
  id: string; wallId: string; group: THREE.Group;
  ledMat: THREE.MeshBasicMaterial; perimMesh: THREE.Mesh; perimMat: THREE.MeshBasicMaterial;
  baseX: number; baseZ: number; fullY: number; rotY: number; currentColor: THREE.Color;
}
type PhasedRingSlot = { mesh: THREE.Mesh; material: THREE.MeshBasicMaterial; phaseOffset: number };
interface SecurityRadarRig { group: THREE.Group; maxRadiusM: number; rings: PhasedRingSlot[]; }
interface SecurityHazardRig {
  id: string; roomId: string; kind: 'smoke' | 'water_leak'; group: THREE.Group;
  dotMat: THREE.MeshBasicMaterial;
  optics: ReturnType<typeof buildHazardOptics>; floorY: number; dotLocalY: number; currentTriggerLevel: number;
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
  setFirstPersonCeilingMode: (active: boolean) => void;
  dispose: () => void;
}

const MAX_SEC_INST = 48;

/** Issue #730: v3 超薄吸顶半球摄像头（104×104×64mm，pivotY='top'）Optical_Lens_Glass 实测中心垂降与 12 点状态指示灯位 */
export const SMART_CAMERA_LENS_DROP_M = 0.0404;
export const SMART_CAMERA_LED_DROP_M = 0.0266;
export const SMART_CAMERA_LED_Z_M = 0.0295;

export function createSecurityFxSubsystem(deps: SecurityFxSubsystemDeps): SecurityFxSubsystem {
  const { compiled, builders, wallMap, wallGeoMap, roomMap, roomMetricMap, openingMap, boundsCenter, getPreparedWallBoxes } = deps;
  const { trackGeo, trackMat, fxBasicMat, fxStdMat, invisibleHitMat, makeSmartGroup, fxMesh } = builders;
  const standards = compiled.standards;
  const resolvedByItemId = new Map(compiled.resolvedItems.map((r) => [r.spec.id, r]));
  let firstPersonCeilingActive = false;
  let disposed = false;

  const resolveCameraCeilingTopYM = (itemId: string | undefined, roomId: string, posMm: readonly [number, number], fpActive: boolean): number => {
    if (itemId) {
      const item = resolvedByItemId.get(itemId);
      if (item) return mm(resolveCeilingMountElevationMm(compiled, item, fpActive));
    }
    return mm(resolveRoomWallTopElevationMm(compiled, roomId, posMm[0], posMm[1], fpActive));
  };

  const resolveCameraPodYM = (itemId: string | undefined, roomId: string, posMm: readonly [number, number], fpActive: boolean): number => {
    const item = itemId ? resolvedByItemId.get(itemId) : undefined;
    const topYM = resolveCameraCeilingTopYM(itemId, roomId, posMm, fpActive);
    // pivotY='top' 的 v3 超薄吸顶半球摄像头（以及无 itemId 兜底同款超薄顶装外壳）顶盘严丝合缝贴合 topYM，22° 俯角镜头中心在 y = -40.4mm
    return item && item.asset.pivotY !== 'top' ? topYM : topYM - SMART_CAMERA_LENS_DROP_M;
  };

  const resolveCameraLedYM = (itemId: string | undefined, podY: number): number => {
    const matched = itemId ? resolvedByItemId.get(itemId) : undefined;
    return matched && matched.asset.pivotY !== 'top' ? podY : podY + (SMART_CAMERA_LENS_DROP_M - SMART_CAMERA_LED_DROP_M);
  };

  const securityGroup = new THREE.Group();
  securityGroup.name = 'fx_security';

  const cameraRigs = new Map<string, SecurityCameraRig>();
  const lockRigs = new Map<string, SecurityLockRig>();
  const contactRigs = new Map<string, SecurityContactRig>();
  const hazardRigs = new Map<string, SecurityHazardRig>();

  const rotRing = (inner: number, outer: number, segs: number, whiteColors = false) => {
    const g = trackGeo(new THREE.RingGeometry(inner, outer, segs));
    g.rotateX(-Math.PI / 2);
    if (whiteColors) {
      const n = g.getAttribute('position').count;
      const cols = new Float32Array(n * 4);
      cols.fill(1);
      g.setAttribute('color', new THREE.BufferAttribute(cols, 4));
    }
    return g;
  };
  // Issue #746: 彻底废弃旧款白色三圆柱占位；无 itemId 兜底摄像头使用同尺寸 Ø104×64mm 深空钛灰+香槟铜圈超薄吸顶半球（顶盘 y=0）并异步替换为真 v3 GLB
  const camPodFlangeGeo = trackGeo(new THREE.CylinderGeometry(0.052, 0.052, 0.011, 18));
  const camPodDomeGeo = trackGeo(new THREE.CylinderGeometry(0.049, 0.041, 0.052, 18));
  const camPodAccentRingGeo = trackGeo(new THREE.TorusGeometry(0.0505, 0.0018, 6, 20));
  camPodAccentRingGeo.rotateX(Math.PI / 2);
  const camPodLensGeo = trackGeo(new THREE.SphereGeometry(0.0135, 12, 10));
  const camPodLedGeo = trackGeo(new THREE.SphereGeometry(0.0032, 10, 8));
  const camPodBodyMat = fxStdMat(0x2a2e36, 0.34, 0.76);
  const camPodLensMat = fxStdMat(0x0c1b3a, 0.06, 0.72);
  const camPodChampagneMat = fxStdMat(0xc9a87c, 0.24, 0.88);
  const camPodAccentMat = fxStdMat(0xb8bec6, 0.22, 0.84);
  const camHitGeo = trackGeo(new THREE.BoxGeometry(0.38, 0.38, 0.38));

  const lockRingGeo = rotRing(0.118, 0.1245, 48, true);
  const lockOuterWaveGeo = rotRing(0.15, 0.1545, 48, true);

  const contactMainGeo = trackGeo(new THREE.BoxGeometry(0.056, 0.016, 0.014));
  const contactMagGeo = trackGeo(new THREE.BoxGeometry(0.024, 0.013, 0.012));
  const contactLedGeo = trackGeo(new THREE.BoxGeometry(0.018, 0.004, 0.003));
  const perimParts = [
    new THREE.BoxGeometry(0.46, 0.014, 0.014),
    new THREE.SphereGeometry(0.018, 6, 5).translate(-0.23, 0, 0),
    new THREE.SphereGeometry(0.018, 6, 5).translate(0.23, 0, 0),
  ];
  const contactPerimeterGeo = trackGeo(mergeGeometries(perimParts));
  for (const part of perimParts) part.dispose();
  const contactWarnRingGeo = rotRing(0.118, 0.1255, 40);
  const contactHitGeo = trackGeo(new THREE.BoxGeometry(0.22, 0.16, 0.14));

  const leakBodyGeo = trackGeo(new THREE.CylinderGeometry(0.048, 0.05, 0.016, 12));
  const leakRingGeo = rotRing(0.032, 0.039, 14);
  const smokeBodyGeo = trackGeo(new THREE.CylinderGeometry(0.064, 0.06, 0.026, 12));
  const smokeVentGeo = rotRing(0.037, 0.046, 14);
  const hazardPinLedGeo = trackGeo(new THREE.SphereGeometry(0.006, 6, 5));
  const hazardHitGeo = trackGeo(new THREE.BoxGeometry(0.36, 0.36, 0.36));

  const sensorWhiteMat = fxStdMat(0xefede8, 0.28, 0.06);
  const sensorDarkVentMat = fxStdMat(0x3b3e45, 0.55, 0.25);

  const mkInst = (geo: THREE.BufferGeometry, mat: THREE.Material, cap: number, name: string, ro: number) => {
    const im = new THREE.InstancedMesh(geo, mat, cap);
    im.name = name; im.renderOrder = ro; im.frustumCulled = false; im.raycast = noRaycast;
    im.count = 0; im.matrixAutoUpdate = false;
    securityGroup.add(im);
    return im;
  };
  const contactWarnRingInstanced = mkInst(contactWarnRingGeo, fxBasicMat(0xef4444, 0.48, { blending: THREE.AdditiveBlending, side: THREE.DoubleSide, poly: -3 }), MAX_SEC_INST, 'fx_security_contact_warn_rings', 8);
  contactWarnRingInstanced.userData.dynamicTransform = true;

  const instMat = new THREE.Matrix4();
  const instPos = new THREE.Vector3();
  const instQuat = new THREE.Quaternion();
  const instScale = new THREE.Vector3(1, 1, 1);
  const instColor = new THREE.Color();
  const writeInst = (im: THREE.InstancedMesh, idx: number, x: number, y: number, z: number, q: THREE.Quaternion, sx: number, sz: number, col: THREE.Color) => {
    instPos.set(x, y, z);
    instScale.set(sx, 1, sz);
    instMat.compose(instPos, q, instScale);
    im.setMatrixAt(idx, instMat);
    im.setColorAt(idx, col);
  };
  const flushInst = (im: THREE.InstancedMesh, count: number) => {
    im.count = count;
    im.visible = count > 0;
    if (count > 0) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
  };

  const resolveOpeningPose = (openingId: string) => {
    const opening = openingMap.get(openingId);
    if (!opening) return null;
    const wall = wallMap.get(opening.wallId), wallGeo = wallGeoMap.get(opening.wallId);
    if (!wall || !wallGeo) return null;
    const ox = wall.start[0] + wallGeo.tx * opening.offsetAlongWall;
    const oy = wall.start[1] + wallGeo.ty * opening.offsetAlongWall;
    const { inwardNormal, interiorRoom } = resolveWallInteriorSide(wallGeo, ox, oy, compiled.spec.rooms, boundsCenter);
    return {
      opening, wall, wallGeo, ox, oy, inwardNormal,
      dim: getOpeningDimensions(opening, standards),
      floorElevMm: interiorRoom?.floorElevationMm ?? 0,
      rotationY: facingToRotationY(inwardNormal[0], inwardNormal[1]),
    };
  };

  const syncCameraWallLut = (
    rig: Pick<SecurityCameraRig, 'lutX' | 'lutY' | 'lutRange' | 'wallDistanceLut' | 'lastUpdatedYawRad'>,
    cam: SecurityCameraState
  ) => {
    const [cx, cy] = cam.positionMm;
    if (rig.lutX === cx && rig.lutY === cy && rig.lutRange === cam.rangeMm) return;
    rig.wallDistanceLut = buildCameraWallDistanceLut({
      originMm: cam.positionMm, rangeMm: cam.rangeMm, walls: compiled.spec.walls, standards: compiled.standards, preparedBoxes: getPreparedWallBoxes(),
    });
    rig.lutX = cx; rig.lutY = cy; rig.lutRange = cam.rangeMm; rig.lastUpdatedYawRad = Number.NaN;
  };

  const ensureCameraRig = (cam: SecurityCameraState, initialPower: number): SecurityCameraRig => {
    const existing = cameraRigs.get(cam.id);
    const sectorY = mm(roomMap.get(cam.roomId)?.floorElevationMm ?? 0) + 0.012;
    const ceilingTopYM = resolveCameraCeilingTopYM(cam.itemId, cam.roomId, cam.positionMm, firstPersonCeilingActive);
    const podY = resolveCameraPodYM(cam.itemId, cam.roomId, cam.positionMm, firstPersonCeilingActive);
    if (existing) {
      existing.roomId = cam.roomId;
      existing.posMm = [cam.positionMm[0], cam.positionMm[1]];
      const rangeGrew = cam.rangeMm > existing.rangeMm;
      const podYMoved = Math.abs(existing.podY - podY) > 1e-4;
      syncCameraWallLut(existing, cam);
      if (existing.fovDeg !== cam.fovDeg || existing.rangeMm !== cam.rangeMm || existing.sectorY !== sectorY || podYMoved) {
        existing.fovDeg = cam.fovDeg; existing.rangeMm = cam.rangeMm; existing.sectorY = sectorY; existing.podY = podY;
        existing.sectorMesh.position.y = sectorY;
        if (podYMoved) {
          if (existing.podMount) {
            existing.podMount.position.y = ceilingTopYM;
            existing.podMount.updateMatrix();
            existing.podMount.updateMatrixWorld(true);
          }
          existing.hitMesh.position.y = podY; existing.hitMesh.updateMatrix(); existing.hitMesh.updateMatrixWorld(true);
          existing.ledMesh.position.y = resolveCameraLedYM(cam.itemId, podY); existing.ledMesh.updateMatrix(); existing.ledMesh.updateMatrixWorld(true);
        }
        if (rangeGrew || podYMoved) {
          const maxR = Math.max(0.8, mm(cam.rangeMm));
          const sSphere = existing.fovBuffers.sectorGeo.boundingSphere;
          if (sSphere) { sSphere.center.set(0, 0, 0); sSphere.radius = Math.max(maxR, podY) + 0.5; }
          const cSphere = existing.fovBuffers.coneGeo.boundingSphere;
          if (cSphere) { cSphere.center.set(0, existing.podY * 0.5, 0); cSphere.radius = Math.hypot(maxR, existing.podY) + 0.5; }
        }
        existing.lastUpdatedYawRad = Number.NaN;
      }
      return existing;
    }

    const g = makeSmartGroup(
      `sec_cam_${cam.id}`, 'camera', cam.id,
      [mm(cam.positionMm[0]), 0, mm(cam.positionMm[1])], undefined,
      cam.itemId ? { itemId: cam.itemId } : undefined
    );
    const facingRad = THREE.MathUtils.degToRad(cam.facingDeg);
    const panGroup = new THREE.Group();
    panGroup.rotation.y = facingRad;
    g.add(panGroup);

    // 静态外壳固定于 podMount（局部 y ∈ [-0.064, 0]，顶盘严丝合缝贴合 ceilingTopYM）；FOV 扇区单独周期扫掠
    let podMount: THREE.Group | undefined;
    if (!cam.itemId) {
      podMount = new THREE.Group();
      podMount.name = `sec_cam_pod_${cam.id}`;
      // Issue #746 r2: 标记 dynamicTransform，避免 createSmartFxUnifiedBatcher 在俯视首帧把不透明机身死焊进 settled_static_batch 导致进第一人称时机身悬空与镜头分裂
      podMount.userData.dynamicTransform = true;
      podMount.position.set(0, ceilingTopYM, 0);
      podMount.rotation.y = facingRad;
      const podParts = [
        fxMesh(podMount, camPodFlangeGeo, camPodBodyMat, 0, [0, -0.0055, 0], { untrackGeo: true }),
        fxMesh(podMount, camPodAccentRingGeo, camPodChampagneMat, 0, [0, -0.0115, 0], { untrackGeo: true }),
        fxMesh(podMount, camPodDomeGeo, camPodBodyMat, 0, [0, -0.0375, 0], { untrackGeo: true }),
        fxMesh(podMount, camPodLensGeo, camPodLensMat, 0, [0, -SMART_CAMERA_LENS_DROP_M, 0.022], { untrackGeo: true }),
      ];
      const mergedPod = buildNonDestructiveMergedBatch(podParts, podMount, { enableOpaquePbrUberBatch: true });
      for (const geo of mergedPod.createdGeometries) trackGeo(geo);
      for (const src of mergedPod.batchedSources) podMount.remove(src);
      podMount.add(mergedPod.group);
      g.add(podMount);

      // 浏览器环境下异步将无 itemId 兜底摄像头替换为真 v3 smart_camera.glb（Ø104×64mm，顶盘 y=0），零白圆柱残留
      const camMapping = GLB_ASSET_OVERRIDES.smart_camera;
      if (camMapping && typeof Image !== 'undefined') {
        const mountRef = podMount;
        void loadCachedRawGlbPrototype(camMapping.url).then((proto) => {
          if (disposed || !mountRef.parent) return;
          const clone = proto.clone(true);
          clone.updateMatrixWorld(true);
          const rawBox = new THREE.Box3().setFromObject(clone);
          if (!rawBox.isEmpty()) {
            const center = rawBox.getCenter(new THREE.Vector3());
            clone.position.set(-center.x, -rawBox.max.y, -center.z);
          }
          clone.traverse((node) => {
            if (node instanceof THREE.Mesh) {
              node.castShadow = false;
              node.receiveShadow = false;
              node.raycast = noRaycast;
            }
          });
          mountRef.clear();
          mountRef.add(clone);
          freezeStaticSubtree(mountRef);
          mountRef.updateMatrix();
          mountRef.updateMatrixWorld(true);
        }).catch(() => {
          // 离线或无网络时保留已对齐的枪灰香槟铜超薄 v3 半球几何
        });
      }
    }
    const hitMesh = fxMesh(panGroup, camHitGeo, invisibleHitMat, 0, [0, podY, 0.01], { untrackGeo: true, layer: 2 });
    const podMat = fxBasicMat(0xe2e5ea, 0.72, { side: THREE.DoubleSide });
    const ledMount = new THREE.Group();
    ledMount.name = `sec_cam_led_${cam.id}`;
    // 随 setFirstPersonCeilingMode 动态升降，禁止被顶层 untexNormBucket 静态冻结在旧标高
    ledMount.userData.dynamicTransform = true;
    ledMount.rotation.y = facingRad;
    const ledMesh = fxMesh(ledMount, camPodLedGeo, podMat, 8, [0, resolveCameraLedYM(cam.itemId, podY), SMART_CAMERA_LED_Z_M], { untrackGeo: true });
    g.add(ledMount);

    const wallDistanceLut = buildCameraWallDistanceLut({
      originMm: cam.positionMm, rangeMm: cam.rangeMm, walls: compiled.spec.walls, standards: compiled.standards, preparedBoxes: getPreparedWallBoxes(),
    });
    const fovBuffers = createCameraFovDynamicBuffers(cam.rangeMm, podY);
    updateCameraFovBuffersInPlace(fovBuffers, wallDistanceLut, facingRad, cam.fovDeg, cam.rangeMm, podY, sectorY);
    const sectorMat = trackMat(createRoomCameraFanMaterial());
    const sectorMesh = fxMesh(g, fovBuffers.sectorGeo, sectorMat, 8, [0, sectorY, 0], { visible: false, skipRaycast: true, layer: 2 });

    const arcMat = trackMat(new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0, depthWrite: false }));
    const arc = new THREE.LineSegments(trackGeo(fovBuffers.coneGeo), arcMat);
    arc.renderOrder = 9; arc.visible = false; arc.raycast = noRaycast; arc.layers.set(2);
    g.add(arc);
    freezeStaticSubtree(g);
    panGroup.matrixAutoUpdate = true;

    securityGroup.add(g);
    const rig: SecurityCameraRig = {
      id: cam.id, itemId: cam.itemId, roomId: cam.roomId, posMm: [cam.positionMm[0], cam.positionMm[1]],
      group: g, panGroup, podMount, hitMesh, ledMesh, podMat, sectorMesh, sectorMat, arc, arcMat,
      fovBuffers, wallDistanceLut, lutX: cam.positionMm[0], lutY: cam.positionMm[1], lutRange: cam.rangeMm,
      fovDeg: cam.fovDeg, rangeMm: cam.rangeMm, sectorY, podY, lastUpdatedYawRad: facingRad, currentPower: initialPower,
    };
    cameraRigs.set(cam.id, rig);
    return rig;
  };

  const ensureLockRig = (lock: SmartLockState): SecurityLockRig | null => {
    const existing = lockRigs.get(lock.id);
    if (existing) return existing;
    const pose = resolveOpeningPose(lock.openingId);
    if (!pose) return null;
    const latchAlongMm = ((pose.opening.hingeAt ?? 'start') === 'start' ? 1 : -1) * Math.max(120, pose.dim.width * 0.34);
    const outOffMm = pose.wallGeo.thickness * 0.5 + 36;
    const baseX = mm(pose.ox + pose.wallGeo.tx * latchAlongMm + pose.inwardNormal[0] * outOffMm);
    const baseZ = mm(pose.oy + pose.wallGeo.ty * latchAlongMm + pose.inwardNormal[1] * outOffMm);
    const floorY = mm(pose.floorElevMm);

    const g = makeSmartGroup(`sec_lock_${lock.id}`, 'lock', lock.id, [baseX, floorY, baseZ], pose.rotationY);
    const ringMat = fxBasicMat(0xdde0e5, 0, { side: THREE.DoubleSide, poly: -3 });
    ringMat.vertexColors = true;
    const ringMesh = fxMesh(g, lockRingGeo, ringMat, 9, [0, 0.014, 0.38], { skipRaycast: true, untrackGeo: true, visible: false, userData: { dynamicTransform: true } });
    const outerWaveMat = fxBasicMat(0xdde0e5, 0, { side: THREE.DoubleSide, poly: -3 });
    outerWaveMat.vertexColors = true;
    const outerWaveMesh = fxMesh(g, lockOuterWaveGeo, outerWaveMat, 9, [0, 0.012, 0.38], { skipRaycast: true, untrackGeo: true, visible: false, userData: { dynamicTransform: true } });

    securityGroup.add(g);
    const rig: SecurityLockRig = {
      id: lock.id, group: g, ringMesh, ringMat, outerWaveMesh, outerWaveMat,
      baseX, baseZ, floorY, currentColor: new THREE.Color(lock.locked ? 0xdde0e5 : 0xe0b25c), reveal: 0,
    };
    lockRigs.set(lock.id, rig);
    return rig;
  };

  const ensureContactRig = (contact: DoorWindowSensorState, cutWallIds: Set<string>, cutHeightMm: number): SecurityContactRig | null => {
    const existing = contactRigs.get(contact.id);
    if (existing) return existing;
    const pose = resolveOpeningPose(contact.openingId);
    if (!pose) return null;
    const outOffMm = pose.wallGeo.thickness * 0.5 + 16;
    const baseX = mm(pose.ox + pose.inwardNormal[0] * outOffMm);
    const baseZ = mm(pose.oy + pose.inwardNormal[1] * outOffMm);
    const fullY = Math.max(mm(pose.floorElevMm) + 0.5, mm(pose.dim.sillHeight + pose.dim.height) - 0.04);
    const initialY = cutWallIds.has(pose.wall.id) ? Math.min(fullY, mm(cutHeightMm) + 0.04) : fullY;

    const g = makeSmartGroup(`sec_contact_${contact.id}`, 'contact', contact.id, [baseX, initialY, baseZ], pose.rotationY);
    fxMesh(g, contactMainGeo, sensorWhiteMat, 0, [-0.012, 0, 0], { untrackGeo: true });
    fxMesh(g, contactMagGeo, sensorWhiteMat, 0, [0.032, 0, 0], { untrackGeo: true });
    const ledMat = fxBasicMat(0xd4d7dc, 0.24, { blending: THREE.AdditiveBlending });
    fxMesh(g, contactLedGeo, ledMat, 8, [-0.012, 0, 0.008], { skipRaycast: true, untrackGeo: true });
    const perimMat = fxBasicMat(0x6ee7b7, 0, { blending: THREE.AdditiveBlending });
    const perimMesh = fxMesh(g, contactPerimeterGeo, perimMat, 9, [0, 0.028, 0.014], { skipRaycast: true, untrackGeo: true, visible: false });
    fxMesh(g, contactHitGeo, invisibleHitMat, 0, undefined, { untrackGeo: true, layer: 2 });
    freezeStaticSubtree(g);

    securityGroup.add(g);
    const rig: SecurityContactRig = {
      id: contact.id, wallId: pose.wall.id, group: g, ledMat, perimMesh, perimMat, baseX, baseZ, fullY, rotY: pose.rotationY,
      currentColor: new THREE.Color(contact.open ? 0xef4444 : 0xd4d7dc),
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
    bodyMesh.castShadow = false;
    bodyMesh.receiveShadow = false;
    fxMesh(g, isSmoke ? smokeVentGeo : leakRingGeo, isSmoke ? sensorDarkVentMat : camPodAccentMat, 0, [0, isSmoke ? sensorY - 0.011 : sensorY + 0.009, 0], { untrackGeo: true });
    fxMesh(g, hazardHitGeo, invisibleHitMat, 0, [0, isSmoke ? sensorY : 0.04, 0], { untrackGeo: true, layer: 2 });
    const dotLocalY = isSmoke ? sensorY - 0.014 : sensorY + 0.011;
    const dotMat = fxBasicMat(0xd8dce0, 0.25, { blending: THREE.AdditiveBlending });
    fxMesh(g, hazardPinLedGeo, dotMat, 8, [0, dotLocalY, 0], { skipRaycast: true, untrackGeo: true });
    const optics = buildHazardOptics(g, hazard.kind, [0, isSmoke ? sensorY - 0.018 : 0.012, 0], isSmoke ? 0.98 : 0.92, 0.98);
    freezeStaticSubtree(g);

    securityGroup.add(g);
    const rig: SecurityHazardRig = {
      id: hazard.id, roomId: hazard.roomId, kind: hazard.kind, group: g, dotMat, optics,
      floorY, dotLocalY, currentTriggerLevel: initialTrig,
    };
    hazardRigs.set(hazard.id, rig);
    return rig;
  };

  const securityRadarGroup = new THREE.Group();
  securityRadarGroup.name = 'fx_security_radar';
  securityRadarGroup.visible = false;
  securityRadarGroup.userData.dynamicTransform = true;
  const securityRadarRigs: SecurityRadarRig[] = [];
  const securityRadarRingGeo = rotRing(0.955, 1.0, 48, true);
  const radarAnchorRooms = compiled.roomMetrics.filter((rm) => {
    const t = roomMap.get(rm.id)?.type;
    return t === 'entry' || t === 'living' || t === 'living_dining';
  });
  for (const rm of radarAnchorRooms.slice(0, 2)) {
    const roomSpec = roomMap.get(rm.id);
    const rg = new THREE.Group();
    rg.position.set(mm(rm.centroidMm[0]), mm(roomSpec?.floorElevationMm ?? 0) + 0.04, mm(rm.centroidMm[1]));
    const rings: PhasedRingSlot[] = [0, 1].map((i) => {
      const material = fxBasicMat(0x059669, 0.5, { side: THREE.DoubleSide, poly: -4 });
      material.vertexColors = true;
      const mesh = fxMesh(rg, securityRadarRingGeo, material, 8, [0, i * 0.0015, 0], { skipRaycast: true, untrackGeo: true });
      return { mesh, material, phaseOffset: i * 0.5 };
    });
    securityRadarGroup.add(rg);
    securityRadarRigs.push({ group: rg, maxRadiusM: roomSpec ? computeRoomInscribedRadiusM(rm.centroidMm, roomSpec.polygon) : 0.85, rings });
  }
  securityGroup.add(securityRadarGroup);

  const securityStaticBatch = createDynamicStaticBatch();
  const securityStaticMats = new Set<THREE.Material>([sensorWhiteMat, sensorDarkVentMat, camPodAccentMat]);

  // 合并全部摄像头 FOV 扫描扇区为单个 1-DC 动态网格（边界线内置于着色器）
  let camFovBatchMesh: THREE.Mesh | null = null;
  let camFovBatchGeo: THREE.BufferGeometry | null = null;
  let camFovBatchMat: THREE.ShaderMaterial | null = null;
  let camFovBatchPos: THREE.BufferAttribute | null = null;
  let camFovBatchUv: THREE.BufferAttribute | null = null;
  let camFovBatchCap = 0;
  let camFovVertsPerRig = 0;

  const ensureCamFovBatch = (rigCount: number, sampleGeo: THREE.BufferGeometry) => {
    const posAttr = sampleGeo.getAttribute('position'), uvAttr = sampleGeo.getAttribute('uv'), idxAttr = sampleGeo.getIndex();
    if (!posAttr || !uvAttr) return;
    const vPer = posAttr.count;
    if (camFovBatchMesh && camFovBatchCap >= rigCount && camFovVertsPerRig === vPer) return;
    if (camFovBatchMesh) securityGroup.remove(camFovBatchMesh);
    camFovBatchGeo?.dispose();
    const cap = Math.max(rigCount, 4);
    camFovBatchCap = cap; camFovVertsPerRig = vPer;
    const geo = new THREE.BufferGeometry();
    camFovBatchPos = new THREE.BufferAttribute(new Float32Array(cap * vPer * 3), 3);
    camFovBatchPos.setUsage(THREE.DynamicDrawUsage);
    camFovBatchUv = new THREE.BufferAttribute(new Float32Array(cap * vPer * 2), 2);
    geo.setAttribute('position', camFovBatchPos);
    geo.setAttribute('uv', camFovBatchUv);
    const indices: number[] = [];
    for (let c = 0; c < cap; c++) {
      const off = c * vPer;
      if (idxAttr) for (let i = 0; i < idxAttr.count; i++) indices.push(off + idxAttr.getX(i));
      else for (let i = 0; i < vPer; i++) indices.push(off + i);
    }
    geo.setIndex(indices);
    if (!camFovBatchMat) camFovBatchMat = trackMat(createRoomCameraFanMaterial());
    camFovBatchGeo = geo;
    camFovBatchMesh = new THREE.Mesh(geo, camFovBatchMat);
    camFovBatchMesh.name = 'fx_cameras_fov_batch';
    camFovBatchMesh.renderOrder = 8; camFovBatchMesh.frustumCulled = false;
    camFovBatchMesh.raycast = noRaycast; camFovBatchMesh.matrixAutoUpdate = false;
    securityGroup.add(camFovBatchMesh);
  };

  const tmpColorA = new THREE.Color(), tmpColorB = new THREE.Color();
  const seenCamIds = new Set<string>(), seenLockIds = new Set<string>();
  const seenContactIds = new Set<string>(), seenHazardIds = new Set<string>();
  const hazardsByRoom = new Map<string, HazardSensorState[]>();

  const update: SecurityFxSubsystem['update'] = (
    security, safeElapsed, _isNight, isSecLightBg, cutWallIds, cutHeightMm, lerpFast, lerpSmooth, isFirstFrame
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
      const worldYawRad = THREE.MathUtils.degToRad(cam.facingDeg) + (cam.on ? Math.sin(safeElapsed * 0.85 + idx) * 0.36 : 0);
      rig.panGroup.rotation.y = worldYawRad;
      syncCameraWallLut(rig, cam);
      if (Number.isNaN(rig.lastUpdatedYawRad) || Math.abs(worldYawRad - rig.lastUpdatedYawRad) > 1e-5) {
        updateCameraFovBuffersInPlace(rig.fovBuffers, rig.wallDistanceLut, worldYawRad, cam.fovDeg, cam.rangeMm, rig.podY, rig.sectorY);
        rig.lastUpdatedYawRad = worldYawRad;
      }
      updateCameraOptics(rig, cam.on ? rig.currentPower : 0, hasSecurityAlert || cam.motionDetected, isSecLightBg, safeElapsed + idx);
    }
    for (const [id, rig] of cameraRigs) if (!seenCamIds.has(id)) rig.group.visible = false;

    const activeCamRigs: SecurityCameraRig[] = [];
    for (const rig of cameraRigs.values()) if (rig.group.visible && rig.sectorMesh.visible) activeCamRigs.push(rig);
    if (activeCamRigs.length > 0) {
      ensureCamFovBatch(activeCamRigs.length, activeCamRigs[0].fovBuffers.sectorGeo);
      if (camFovBatchMesh && camFovBatchGeo && camFovBatchMat && camFovBatchPos && camFovBatchUv) {
        const dstP = camFovBatchPos.array as Float32Array, dstU = camFovBatchUv.array as Float32Array;
        let maxOp = 0;
        for (let ci = 0; ci < activeCamRigs.length; ci++) {
          const rig = activeCamRigs[ci];
          const srcP = rig.fovBuffers.sectorGeo.getAttribute('position').array as Float32Array;
          const srcU = rig.fovBuffers.sectorGeo.getAttribute('uv').array as Float32Array;
          const gx = rig.group.position.x, gy = rig.sectorY, gz = rig.group.position.z;
          const vBase = ci * camFovVertsPerRig;
          for (let vi = 0; vi < camFovVertsPerRig; vi++) {
            const s3 = vi * 3, d3 = (vBase + vi) * 3, s2 = vi * 2, d2 = (vBase + vi) * 2;
            dstP[d3] = srcP[s3] + gx; dstP[d3 + 1] = srcP[s3 + 1] + gy; dstP[d3 + 2] = srcP[s3 + 2] + gz;
            dstU[d2] = srcU[s2]; dstU[d2 + 1] = srcU[s2 + 1];
          }
          const rigOp = Number(rig.sectorMat.uniforms.uOpacity?.value ?? 0);
          if (rigOp > maxOp) maxOp = rigOp;
        }
        const idxPerCam = activeCamRigs[0].fovBuffers.sectorGeo.getIndex()?.count ?? camFovVertsPerRig;
        camFovBatchGeo.setDrawRange(0, activeCamRigs.length * idxPerCam);
        camFovBatchPos.needsUpdate = true;
        camFovBatchUv.needsUpdate = true;
        const u0 = activeCamRigs[0].sectorMat.uniforms;
        camFovBatchMat.uniforms.uTime.value = safeElapsed;
        camFovBatchMat.uniforms.uOpacity.value = maxOp;
        if (u0.uColorA && camFovBatchMat.uniforms.uColorA) {
          camFovBatchMat.uniforms.uColorA.value.copy(hasSecurityAlert ? tmpColorA.setHex(0xf08a8a) : u0.uColorA.value);
        }
        camFovBatchMesh.visible = maxOp > 0.002;
      }
    } else if (camFovBatchMesh) {
      camFovBatchMesh.visible = false;
    }

    const isAwayArmed = security.armMode === 'away_armed';
    seenLockIds.clear();
    for (const lock of security.locks) {
      const rig = ensureLockRig(lock);
      if (!rig) continue;
      seenLockIds.add(lock.id);
      rig.group.visible = true;
      rig.group.position.set(rig.baseX, rig.floorY, rig.baseZ);
      let targetHex = 0xdde0e5, ringOpacity = 0, ringScale = 1, waveCycle = -1, wavePeak = 0;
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
    for (const [id, rig] of lockRigs) if (!seenLockIds.has(id)) rig.group.visible = false;

    seenContactIds.clear();
    let warnCount = 0;
    for (let idx = 0; idx < security.contacts.length; idx++) {
      const contact = security.contacts[idx], rig = ensureContactRig(contact, cutWallIds, cutHeightMm);
      if (!rig) continue;
      seenContactIds.add(contact.id);
      rig.group.visible = true;
      const nextY = cutWallIds.has(rig.wallId) ? Math.min(rig.fullY, mm(cutHeightMm) + 0.04) : rig.fullY;
      if (Math.abs(rig.group.position.y - nextY) > 1e-4) {
        rig.group.position.set(rig.baseX, nextY, rig.baseZ);
        rig.group.updateMatrix();
      }
      instQuat.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rig.rotY);

      let ledOp = 0.28, showPerim = false;
      if (contact.open && security.armMode !== 'disarmed') {
        const pulse = 0.5 + 0.5 * Math.sin(safeElapsed * 3.2 + idx * 0.7), ringCycle = (safeElapsed * 0.7 + idx * 0.23) % 1;
        rig.currentColor.lerp(tmpColorA.setHex(0xe9a25f).lerp(tmpColorB.setHex(0xf08a8a), 0.35 + 0.65 * pulse), lerpFast);
        ledOp = 0.7 + 0.2 * pulse;
        showPerim = true;
        rig.perimMat.color.copy(rig.currentColor);
        rig.perimMat.opacity = 0.85 * (0.5 + 0.16 * pulse);
        if (warnCount < MAX_SEC_INST) {
          const sc = THREE.MathUtils.lerp(0.92, 1.9, ringCycle);
          writeInst(contactWarnRingInstanced, warnCount++, rig.baseX, nextY, rig.baseZ, instQuat, sc, sc, instColor.setHex(0xef4444).multiplyScalar(Math.pow(Math.sin(ringCycle * Math.PI), 1.4)));
        }
      } else {
        const guardPulse = 0.86 + 0.14 * Math.sin(safeElapsed * 2.6 + idx * 0.65);
        rig.currentColor.lerp(tmpColorA.setHex(contact.open ? 0x38bdf8 : isAwayArmed ? (isSecLightBg ? 0x059669 : 0x34d399) : 0xd4d7dc), lerpFast);
        ledOp = contact.open ? 0.72 : isAwayArmed ? 0.9 : 0.28;
        if (!contact.open && isAwayArmed) {
          showPerim = true;
          rig.perimMat.color.setHex(isSecLightBg ? 0x059669 : 0x6ee7b7);
          rig.perimMat.opacity = 0.85 * (isSecLightBg ? 0.78 : 0.84) * guardPulse;
        }
      }
      rig.perimMesh.visible = showPerim;
      if (!showPerim) rig.perimMat.opacity = 0;
      rig.ledMat.color.copy(rig.currentColor);
      rig.ledMat.opacity = 0.85 * ledOp;
    }
    flushInst(contactWarnRingInstanced, warnCount);
    for (const [id, rig] of contactRigs) if (!seenContactIds.has(id)) rig.group.visible = false;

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
      seenHazardIds.add(hazard.id);
      rig.group.visible = true;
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
        const hx = mm(rm.centroidMm[0]) + offX, hz = mm(rm.centroidMm[1]) + offZ;
        if (Math.abs(rig.group.position.x - hx) > 1e-4 || Math.abs(rig.group.position.z - hz) > 1e-4) {
          rig.group.position.set(hx, rig.floorY, hz);
          rig.group.updateMatrix();
        }
      }
      rig.currentTriggerLevel = THREE.MathUtils.lerp(rig.currentTriggerLevel, hazard.triggered ? 1 : 0, lerpFast);
      rig.optics.update(safeElapsed + idx, rig.currentTriggerLevel);
      if (rig.currentTriggerLevel < 0.01) {
        rig.dotMat.color.setHex(0xd8dce0);
        rig.dotMat.opacity = 0.9 * 0.28;
      } else {
        rig.dotMat.color.setHex(hazard.kind === 'smoke' ? 0xff986a : 0x99d4e0);
        rig.dotMat.opacity = 0.9 * (0.76 + 0.16 * Math.sin((safeElapsed + idx) * 1.85));
      }
    }
    for (const [id, rig] of hazardRigs) if (!seenHazardIds.has(id)) rig.group.visible = false;

    let secSig = 0;
    if (cutWallIds.size === 0) {
      let vl = 0, vc = 0, vh = 0;
      for (const r of lockRigs.values()) if (r.group.visible) vl++;
      for (const r of contactRigs.values()) if (r.group.visible) vc++;
      for (const r of hazardRigs.values()) if (r.group.visible) vh++;
      secSig = (vl << 16) | (vc << 8) | vh;
    }
    syncDynamicStaticBatch(
      securityStaticBatch, securityGroup, cutWallIds.size === 0 && secSig > 0, secSig,
      () => collectMeshesFromRoots(
        [...lockRigs.values(), ...contactRigs.values(), ...hazardRigs.values()].map((r) => r.group),
        (m) => !Array.isArray(m.material) && securityStaticMats.has(m.material)
      )
    );
  };

  const pushInteractivePickables = (out: THREE.Object3D[]) => {
    for (const map of [cameraRigs, lockRigs, contactRigs, hazardRigs]) {
      for (const rig of map.values()) if (rig.group.visible) out.push(rig.group);
    }
  };

  const getDeviceObject = (kind: SmartInteractiveKind, entityId: string): THREE.Object3D | null => {
    if (kind === 'camera') return cameraRigs.get(entityId)?.group ?? null;
    if (kind === 'lock') return lockRigs.get(entityId)?.group ?? null;
    if (kind === 'contact') return contactRigs.get(entityId)?.group ?? null;
    if (kind === 'hazard') return hazardRigs.get(entityId)?.group ?? null;
    return null;
  };

  const dispose = () => {
    disposed = true;
    clearDynamicStaticBatch(securityStaticBatch, securityGroup);
    contactWarnRingInstanced.dispose();
    camFovBatchGeo?.dispose();
    camFovBatchGeo = null; camFovBatchMesh = null; camFovBatchPos = null; camFovBatchUv = null; camFovBatchCap = 0;
    for (const rig of hazardRigs.values()) rig.optics.dispose();
    cameraRigs.clear(); lockRigs.clear(); contactRigs.clear(); hazardRigs.clear();
    seenCamIds.clear(); seenLockIds.clear(); seenContactIds.clear(); seenHazardIds.clear();
    hazardsByRoom.clear(); securityRadarRigs.length = 0; securityGroup.clear();
  };

  const setFirstPersonCeilingMode = (active: boolean): void => {
    if (active === firstPersonCeilingActive) return;
    firstPersonCeilingActive = active;
    for (const rig of cameraRigs.values()) {
      const nextTopYM = resolveCameraCeilingTopYM(rig.itemId, rig.roomId, rig.posMm, active);
      const nextPodY = resolveCameraPodYM(rig.itemId, rig.roomId, rig.posMm, active);
      if (Math.abs(rig.podY - nextPodY) <= 1e-4) continue;
      rig.podY = nextPodY;
      if (rig.podMount) {
        rig.podMount.position.y = nextTopYM;
        rig.podMount.updateMatrix();
        rig.podMount.updateMatrixWorld(true);
      }
      rig.hitMesh.position.y = nextPodY;
      rig.hitMesh.updateMatrix();
      rig.hitMesh.updateMatrixWorld(true);
      rig.ledMesh.position.y = resolveCameraLedYM(rig.itemId, nextPodY);
      rig.ledMesh.updateMatrix();
      rig.ledMesh.updateMatrixWorld(true);
      const maxR = Math.max(0.8, mm(rig.rangeMm));
      const cSphere = rig.fovBuffers.coneGeo.boundingSphere;
      if (cSphere) { cSphere.center.set(0, nextPodY * 0.5, 0); cSphere.radius = Math.hypot(maxR, nextPodY) + 0.5; }
      rig.lastUpdatedYawRad = Number.NaN;
    }
  };

  return { securityGroup, update, pushInteractivePickables, getDeviceObject, setFirstPersonCeilingMode, dispose };
}
