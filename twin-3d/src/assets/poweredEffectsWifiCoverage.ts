import * as THREE from 'three';
import { clamp, mm } from '../core/geometryUtils';
import type { CompiledFloorPlan, RoomSpec, StudioTheme, Vec2Mm } from '../core/types';
import type { SmartApplianceState } from '../smart/smartHomeTypes';
import { createArcTipFadeTexture, createWifiVeilFieldTexture } from '../smart/fxTextures';
import { intersectRaySegment2D } from '../smart/visibilityGeometry';

const NO_RAYCAST = () => {};

interface ExteriorSeg2DMm {
  ax: number;
  ay: number;
  bx: number;
  by: number;
}

interface WifiWaveArcSlot {
  node: THREE.Object3D;
  materials: THREE.MeshBasicMaterial[];
  phaseOffset: number;
  minRadiusM: number;
  maxRadiusM: number;
  capDropM?: number;
}

interface WifiCoverageRig {
  itemId: string;
  group: THREE.Group;
  deviceKind: 'wifi_ac_router' | 'wifi_ceiling_ap' | 'wifi_ap_panel';
  waveArcs: WifiWaveArcSlot[];
  fieldMat: THREE.MeshBasicMaterial | null;
  hardware: THREE.Group;
  halo: THREE.Group;
}

const signalRanges = {
  wifi_ceiling_ap: { min: 2.2, max: 8, fallback: 3.6 },
  wifi_ac_router: { min: 2.1, max: 8.2, fallback: 3.45 },
  wifi_ap_panel: { min: 1.8, max: 6.2, fallback: 2.85 },
};

export const WIFI_PANEL_HALF_ANGLE = THREE.MathUtils.degToRad(89);

export function wifiRadiusM(item: CompiledFloorPlan['resolvedItems'][number]): number {
  const limits = signalRanges[item.asset.id as WifiCoverageRig['deviceKind']] ?? signalRanges.wifi_ap_panel;
  const configured = item.spec.params?.eeveeCoverageRadiusMm;
  const range = typeof configured === 'number' && configured >= 800 ? mm(configured) : limits.fallback;
  return clamp(item.spec.params?.eeveePointId ? range : range * 1.3, limits.min, limits.max);
}

function makeIndexedGeo(
  positions: Float32Array | number[],
  uvs: Float32Array | number[],
  indices: number[]
): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute(
    'position',
    positions instanceof Float32Array ? new THREE.BufferAttribute(positions, 3) : new THREE.Float32BufferAttribute(positions, 3)
  );
  geo.setAttribute(
    'uv',
    uvs instanceof Float32Array ? new THREE.BufferAttribute(uvs, 2) : new THREE.Float32BufferAttribute(uvs, 2)
  );
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function computeExteriorRayLimitM(
  originMm: Vec2Mm,
  worldDirX: number,
  worldDirZ: number,
  maxRadiusM: number,
  segments: readonly ExteriorSeg2DMm[],
  insetMm = 95
): number {
  const len = Math.hypot(worldDirX, worldDirZ);
  if (len < 1e-6) return maxRadiusM;
  const dx = worldDirX / len;
  const dy = worldDirZ / len;
  let minHit = Infinity;
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    const t = intersectRaySegment2D(originMm[0], originMm[1], dx, dy, s.ax, s.ay, s.bx, s.by, 1);
    if (t < minHit) minHit = t;
  }
  return Number.isFinite(minHit) ? Math.max(0.16, Math.min(maxRadiusM, (minHit - insetMm) / 1000)) : maxRadiusM;
}

function clampWifiGeometryToBuilding(
  geo: THREE.BufferGeometry,
  emitterWorldOriginMm: Vec2Mm,
  emitterWorldYM: number,
  rotYRad: number,
  maxRadiusM: number,
  floorYM: number,
  ceilYM: number,
  segments: readonly ExteriorSeg2DMm[],
  insetMm = 75,
  scaleYWithRadius = true
): THREE.BufferGeometry {
  const pos = geo.getAttribute('position');
  if (!pos) return geo;
  const cosR = Math.cos(rotYRad);
  const sinR = Math.sin(rotYRad);
  const minDeltaY = floorYM - emitterWorldYM;
  const maxDeltaY = ceilYM - emitterWorldYM;
  for (let i = 0; i < pos.count; i++) {
    let lx = pos.getX(i);
    let ly = pos.getY(i);
    let lz = pos.getZ(i);
    const dxM = (lx * cosR + lz * sinR) * maxRadiusM;
    const dzM = (-lx * sinR + lz * cosR) * maxRadiusM;
    const horizDistM = Math.hypot(dxM, dzM);
    if (horizDistM > 1e-5) {
      const limitM = computeExteriorRayLimitM(emitterWorldOriginMm, dxM / horizDistM, dzM / horizDistM, Infinity, segments, insetMm);
      if (horizDistM > limitM) {
        const shrink = limitM / horizDistM;
        lx *= shrink;
        lz *= shrink;
      }
    }
    const yLo = scaleYWithRadius ? minDeltaY / maxRadiusM : minDeltaY;
    const yHi = scaleYWithRadius ? maxDeltaY / maxRadiusM : maxDeltaY;
    ly = clamp(ly, yLo, yHi);
    pos.setXYZ(i, lx, ly, lz);
  }
  pos.needsUpdate = true;
  geo.computeBoundingSphere();
  return geo;
}

function buildClippedWifiCoverageFieldGeometry(
  emitterWorldOriginMm: Vec2Mm,
  fieldWorldYM: number,
  emitterWorldYM: number,
  rotYRad: number,
  maxRadiusM: number,
  halfAngleRad: number | null,
  floorYM: number,
  ceilYM: number,
  segments: readonly ExteriorSeg2DMm[]
): THREE.BufferGeometry {
  const cosR = Math.cos(rotYRad);
  const sinR = Math.sin(rotYRad);
  const localY = fieldWorldYM - emitterWorldYM;
  const isFullCircle = halfAngleRad === null;
  const angularSteps = isFullCircle ? 40 : 24;
  const radialRings = 3;
  const positions: number[] = [0, localY, 0];
  const uvs: number[] = [0, 0.5];
  const indices: number[] = [];
  const ringCount = angularSteps + 1;
  for (let ri = 1; ri <= radialRings; ri++) {
    const radialFrac = ri / radialRings;
    for (let ai = 0; ai <= angularSteps; ai++) {
      const t = ai / angularSteps;
      const a = isFullCircle ? t * Math.PI * 2 : THREE.MathUtils.lerp(-halfAngleRad, halfAngleRad, t);
      const lx = isFullCircle ? Math.cos(a) : Math.sin(a);
      const lz = isFullCircle ? Math.sin(a) : Math.cos(a);
      const rM = computeExteriorRayLimitM(emitterWorldOriginMm, lx * cosR + lz * sinR, -lx * sinR + lz * cosR, maxRadiusM, segments, 95) * radialFrac;
      positions.push(lx * rM, localY, lz * rM);
      uvs.push(radialFrac, t);
    }
  }
  for (let ai = 0; ai < angularSteps; ai++) indices.push(0, 1 + ai, 2 + ai);
  for (let ri = 1; ri < radialRings; ri++) {
    const baseA = 1 + (ri - 1) * ringCount;
    const baseB = 1 + ri * ringCount;
    for (let ai = 0; ai < angularSteps; ai++) {
      const a0 = baseA + ai;
      const a1 = a0 + 1;
      const b0 = baseB + ai;
      const b1 = b0 + 1;
      indices.push(a0, b0, b1, a0, b1, a1);
    }
  }
  return clampWifiGeometryToBuilding(makeIndexedGeo(positions, uvs, indices), emitterWorldOriginMm, emitterWorldYM, rotYRad, 1, floorYM, ceilYM, segments, 75, false);
}

function buildHorizontalWaveRibbonGeometry(points: THREE.Vector3[], halfWidth: number, closed: boolean): THREE.BufferGeometry {
  const n = points.length;
  const segCount = closed ? n : Math.max(1, n - 1);
  const vertRows = closed ? n + 1 : n;
  const positions = new Float32Array(vertRows * 6);
  const uvs = new Float32Array(vertRows * 4);
  const indices: number[] = [];
  for (let i = 0; i < vertRows; i++) {
    const idx = closed ? i % n : i;
    const p = points[idx];
    const prev = points[closed ? (idx - 1 + n) % n : Math.max(0, idx - 1)];
    const next = points[closed ? (idx + 1) % n : Math.min(n - 1, idx + 1)];
    const tx = next.x - prev.x;
    const tz = next.z - prev.z;
    const tLen = Math.hypot(tx, tz) || 1;
    const nx = (-tz / tLen) * halfWidth;
    const nz = (tx / tLen) * halfWidth;
    const vi = i * 2;
    positions.set([p.x - nx, p.y, p.z - nz, p.x + nx, p.y, p.z + nz], vi * 3);
    const u = i / segCount;
    uvs.set([u, 0, u, 1], vi * 2);
    if (i < vertRows - 1) indices.push(vi, vi + 2, vi + 1, vi + 1, vi + 2, vi + 3);
  }
  return makeIndexedGeo(positions, uvs, indices);
}

function buildClippedWifiWaveGeometry(
  halfAngleRad: number | null,
  emitterWorldOriginMm: Vec2Mm,
  emitterWorldYM: number,
  rotYRad: number,
  maxRadiusM: number,
  floorYM: number,
  ceilYM: number,
  segments: readonly ExteriorSeg2DMm[],
  tubeRadiusM = 0.022
): THREE.BufferGeometry {
  const isFullCircle = halfAngleRad === null;
  const cosR = Math.cos(rotYRad);
  const sinR = Math.sin(rotYRad);
  const steps = isFullCircle ? 72 : 36;
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= (isFullCircle ? steps - 1 : steps); i++) {
    const a = isFullCircle ? (i / steps) * Math.PI * 2 : THREE.MathUtils.lerp(-halfAngleRad, halfAngleRad, i / steps);
    const lx = isFullCircle ? Math.cos(a) : Math.sin(a);
    const lz = isFullCircle ? Math.sin(a) : Math.cos(a);
    const u = Math.max(0.05, computeExteriorRayLimitM(emitterWorldOriginMm, lx * cosR + lz * sinR, -lx * sinR + lz * cosR, maxRadiusM, segments, 95)) / maxRadiusM;
    pts.push(new THREE.Vector3(lx * u, 0, lz * u));
  }
  const geo = buildHorizontalWaveRibbonGeometry(pts, (tubeRadiusM * 1.15) / maxRadiusM, isFullCircle);
  const colors = [];
  for (let index = 0; index <= steps; index++) {
    const reach = pts[index % pts.length].length();
    const alpha = 0.08 + 0.92 * THREE.MathUtils.smoothstep(reach, 0.35, 1);
    colors.push(1, 1, 1, alpha, 1, 1, 1, alpha);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
  return clampWifiGeometryToBuilding(geo, emitterWorldOriginMm, emitterWorldYM, rotYRad, maxRadiusM, floorYM, ceilYM, segments, 75, !isFullCircle);
}

export interface WifiCoverageFxSubsystem {
  hardwareLedGroup: THREE.Group;
  hardwareHaloGroup: THREE.Group;
  coverageGroup: THREE.Group;
  update: (elapsedSec: number, theme: StudioTheme, wifiCoverageVisible: boolean, appliances: readonly SmartApplianceState[]) => void;
  dispose: () => void;
}

/**
 * 全屋建筑外轮廓裁剪 Wi-Fi 空间覆盖 + 硬件呼吸灯子系统（原 smartEffects3D.ts 第 15 节统一收敛至此）：
 * - 懒创建覆盖几何体；关闭覆盖时立即全量释放 GPU 几何、材质与贴图
 * - 严格按建筑外墙线段裁剪（0 越界、0 穿楼板）
 */
export function createWifiCoverageFxSubsystem(opts: {
  compiled: CompiledFloorPlan;
  roomMap: ReadonlyMap<string, RoomSpec>;
  radialGlowTex: THREE.Texture | null;
}): WifiCoverageFxSubsystem {
  const { compiled, roomMap, radialGlowTex } = opts;

  const ownedGeos: THREE.BufferGeometry[] = [];
  const ownedMats: THREE.Material[] = [];
  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => (ownedGeos.push(g), g);
  const trackMat = <T extends THREE.Material>(m: T): T => (ownedMats.push(m), m);

  const fxBasicMat = (color: number, opacity: number, map?: THREE.Texture | null, side?: THREE.Side) =>
    trackMat(
      new THREE.MeshBasicMaterial({
        ...(map ? { map } : {}),
        color,
        transparent: true,
        opacity,
        depthWrite: false,
        ...(side !== undefined ? { side } : {}),
      })
    );

  const addMesh = (
    parent: THREE.Object3D,
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    renderOrder: number,
    pos?: [number, number, number]
  ) => {
    const mesh = new THREE.Mesh(geo, mat);
    if (pos) mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.renderOrder = renderOrder;
    mesh.raycast = NO_RAYCAST;
    parent.add(mesh);
    return mesh;
  };

  const coverageGroup = new THREE.Group();
  coverageGroup.name = 'fx_wifi_coverage';
  coverageGroup.visible = false;
  const hardwareLedGroup = new THREE.Group();
  hardwareLedGroup.name = 'fx_wifi_hardware_leds';
  const hardwareHaloGroup = new THREE.Group();
  hardwareHaloGroup.name = 'fx_wifi_hardware_halos';
  hardwareHaloGroup.visible = false;

  const sharedWifiLedMats: [THREE.MeshBasicMaterial, THREE.MeshBasicMaterial] = [
    fxBasicMat(0x38bdf8, 0.85),
    fxBasicMat(0x38bdf8, 0.85),
  ];
  const sharedWifiHaloMats: [THREE.MeshBasicMaterial, THREE.MeshBasicMaterial] | null = radialGlowTex
    ? [
        fxBasicMat(0x0ea5e9, 0, radialGlowTex, THREE.DoubleSide),
        fxBasicMat(0x0ea5e9, 0, radialGlowTex, THREE.DoubleSide),
      ]
    : null;

  const wifiRigs: WifiCoverageRig[] = [];
  const wifiCoverageBuilders: Array<() => void> = [];
  const wifiCoverageGeos: THREE.BufferGeometry[] = [];
  const wifiCoverageMats: THREE.Material[] = [];
  const trackWifiGeo = <T extends THREE.BufferGeometry>(g: T): T => (wifiCoverageGeos.push(g), g);
  const trackWifiMat = <T extends THREE.Material>(m: T): T => (wifiCoverageMats.push(m), m);

  let wifiCoverageBuilt = false;
  let wifiVeilFieldTex: THREE.CanvasTexture | null = null;
  let arcTipFadeTex: THREE.CanvasTexture | null = null;

  const ensureWifiCoverageBuilt = () => {
    if (wifiCoverageBuilt) return;
    wifiCoverageBuilt = true;
    wifiVeilFieldTex = createWifiVeilFieldTexture();
    arcTipFadeTex = createArcTipFadeTexture();
    for (const buildNodeCoverage of wifiCoverageBuilders) buildNodeCoverage();
  };

  const disposeWifiCoverage = () => {
    if (!wifiCoverageBuilt) return;
    wifiCoverageBuilt = false;
    for (const wr of wifiRigs) {
      wr.group.clear();
      wr.waveArcs.length = 0;
      wr.fieldMat = null;
    }
    coverageGroup.clear();
    for (const g of wifiCoverageGeos) g.dispose();
    wifiCoverageGeos.length = 0;
    for (const m of wifiCoverageMats) m.dispose();
    wifiCoverageMats.length = 0;
    if (wifiVeilFieldTex) {
      wifiVeilFieldTex.dispose();
      wifiVeilFieldTex = null;
    }
    if (arcTipFadeTex) {
      arcTipFadeTex.dispose();
      arcTipFadeTex = null;
    }
  };

  const exteriorWallSegmentsMm: ExteriorSeg2DMm[] = compiled.spec.walls
    .filter((w) => w.type === 'exterior')
    .map((w) => ({ ax: w.start[0], ay: w.start[1], bx: w.end[0], by: w.end[1] }));
  const wifiBoundarySegmentsMm: ExteriorSeg2DMm[] =
    exteriorWallSegmentsMm.length > 0
      ? exteriorWallSegmentsMm
      : compiled.spec.walls.map((w) => ({ ax: w.start[0], ay: w.start[1], bx: w.end[0], by: w.end[1] }));
  const defaultCeilingHeightM = mm(compiled.standards.architecture.ceilingHeight);

  const ceilingLedRingGeo = trackGeo(new THREE.RingGeometry(0.145, 0.155, 64));
  ceilingLedRingGeo.rotateX(Math.PI / 2);
  const hardwareMicroHaloGeo = trackGeo(new THREE.PlaneGeometry(0.28, 0.28));
  hardwareMicroHaloGeo.rotateX(-Math.PI / 2);
  const panelMicroHaloGeo = trackGeo(new THREE.PlaneGeometry(0.22, 0.22));
  const routerLedBarGeo = trackGeo(new THREE.BoxGeometry(0.24, 0.0014, 0.0006));
  const panelLedBarGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.0012, 0.0006));

  for (const item of compiled.resolvedItems) {
    const isWifi =
      item.asset.id === 'wifi_ac_router' ||
      item.asset.id === 'wifi_ceiling_ap' ||
      item.asset.id === 'wifi_ap_panel' ||
      Boolean(item.spec.params?.eeveeWifiSource);
    if (!isWifi) continue;

    const deviceKind: WifiCoverageRig['deviceKind'] =
      item.asset.id === 'wifi_ac_router'
        ? 'wifi_ac_router'
        : item.asset.id === 'wifi_ceiling_ap'
          ? 'wifi_ceiling_ap'
          : 'wifi_ap_panel';

    const originMm: Vec2Mm = [item.xMm, item.yMm];
    const deviceWorldY = mm(item.elevationMm);
    const wM = mm(item.size.width);
    const dM = mm(item.size.depth);
    const hM = mm(item.size.height);
    const hostRoomSpec = item.spec.roomId ? roomMap.get(item.spec.roomId) : undefined;
    const nodeFloorYM = mm(hostRoomSpec?.floorElevationMm ?? 0) + 0.055;
    const nodeCeilYM = Math.max(nodeFloorYM + 1.2, defaultCeilingHeightM - 0.06);

    const hwGroup = new THREE.Group();
    hwGroup.position.set(mm(originMm[0]), deviceWorldY, mm(originMm[1]));
    hwGroup.rotation.y = item.rotationRad;
    const hwHaloGroup = new THREE.Group();
    hwHaloGroup.position.set(mm(originMm[0]), deviceWorldY, mm(originMm[1]));
    hwHaloGroup.rotation.y = item.rotationRad;
    const wg = new THREE.Group();
    wg.position.set(mm(originMm[0]), deviceWorldY, mm(originMm[1]));
    wg.rotation.y = item.rotationRad;

    const wifiPhaseIdx = wifiRigs.length % 2;
    const hardwareLedMat = sharedWifiLedMats[wifiPhaseIdx];
    const hardwareHaloMat = sharedWifiHaloMats ? sharedWifiHaloMats[wifiPhaseIdx] : null;
    const waveArcs: WifiWaveArcSlot[] = [];
    const maxRadiusM = wifiRadiusM(item);

    const wifiRig: WifiCoverageRig = {
      itemId: item.spec.id,
      group: wg,
      deviceKind,
      waveArcs,
      fieldMat: null,
      hardware: hwGroup,
      halo: hwHaloGroup,
    };

    const scheduleWifiCoverage = (cfg: {
      emitterPos: [number, number, number];
      emitOriginMm: Vec2Mm;
      emitWorldYM: number;
      fieldFloorOffsetM: number;
      maxRadiusM: number;
      minRadiusM: number;
      fanHalfAngleRad: number | null;
      ringThicknessM: number;
      capDropM?: number;
      useArcTipTex?: boolean;
    }) => {
      wifiCoverageBuilders.push(() => {
        const fieldMat = trackWifiMat(
          new THREE.MeshBasicMaterial({
            ...(wifiVeilFieldTex ? { map: wifiVeilFieldTex } : {}),
            color: 0x38bdf8,
            transparent: true,
            opacity: 0.16,
            blending: THREE.NormalBlending,
            depthWrite: false,
            side: THREE.DoubleSide,
          })
        );
        wifiRig.fieldMat = fieldMat;
        fieldMat.forceSinglePass = true;
        coverageGroup.add(wg);
        const emitterRoot = new THREE.Group();
        emitterRoot.position.set(cfg.emitterPos[0], cfg.emitterPos[1], cfg.emitterPos[2]);
        wg.add(emitterRoot);

        const fieldGeo = trackWifiGeo(
          buildClippedWifiCoverageFieldGeometry(
            cfg.emitOriginMm, nodeFloorYM + cfg.fieldFloorOffsetM, cfg.emitWorldYM,
            item.rotationRad, cfg.maxRadiusM, cfg.fanHalfAngleRad, nodeFloorYM, nodeCeilYM, wifiBoundarySegmentsMm
          )
        );
        addMesh(emitterRoot, fieldGeo, fieldMat, 6);

        const ringGeo = trackWifiGeo(
          buildClippedWifiWaveGeometry(
            cfg.fanHalfAngleRad, cfg.emitOriginMm, cfg.emitWorldYM, item.rotationRad,
            cfg.maxRadiusM, nodeFloorYM, nodeCeilYM, wifiBoundarySegmentsMm, cfg.ringThicknessM
          )
        );
        for (let i = 0; i < 2; i++) {
          const mat = trackWifiMat(
            new THREE.MeshBasicMaterial({
              ...(cfg.useArcTipTex && arcTipFadeTex ? { map: arcTipFadeTex } : {}),
              vertexColors: true,
              color: 0x38bdf8,
              transparent: true,
              opacity: 0,
              blending: THREE.NormalBlending,
              depthWrite: false,
              side: THREE.DoubleSide,
            })
          );
          mat.forceSinglePass = true;
          const mesh = addMesh(emitterRoot, ringGeo, mat, 8);
          waveArcs.push({
            node: mesh,
            materials: [mat],
            phaseOffset: i / 2,
            minRadiusM: cfg.minRadiusM,
            maxRadiusM: cfg.maxRadiusM,
            ...(cfg.capDropM !== undefined ? { capDropM: cfg.capDropM } : {}),
          });
        }
      });
    };

    if (deviceKind === 'wifi_ceiling_ap') {
      const emitY = -hM - 0.006;
      addMesh(hwGroup, ceilingLedRingGeo, hardwareLedMat, 9, [0, -hM - 0.0006, 0]).scale.setScalar(Math.min(wM, dM));
      if (hardwareHaloMat) addMesh(hwHaloGroup, hardwareMicroHaloGeo, hardwareHaloMat, 8, [0, emitY - 0.002, 0]);
      scheduleWifiCoverage({ emitterPos: [0, emitY, 0], emitOriginMm: originMm, emitWorldYM: deviceWorldY + emitY, fieldFloorOffsetM: 0.02, maxRadiusM, minRadiusM: 0.28, fanHalfAngleRad: null, ringThicknessM: 0.024, capDropM: 1.02 });
    } else if (deviceKind === 'wifi_ac_router') {
      const antCenterY = hM * 0.5;
      const antCenterZ = dM * 0.18;
      const emitOriginMm: Vec2Mm = [originMm[0] + Math.sin(item.rotationRad) * antCenterZ * 1000, originMm[1] + Math.cos(item.rotationRad) * antCenterZ * 1000];
      addMesh(hwGroup, routerLedBarGeo, hardwareLedMat, 9, [0, -hM * 0.333, dM + 0.0006]).scale.x = wM;
      if (hardwareHaloMat) addMesh(hwHaloGroup, hardwareMicroHaloGeo, hardwareHaloMat, 8, [0, -hM * 0.5, dM * 0.5]);
      scheduleWifiCoverage({ emitterPos: [0, antCenterY, antCenterZ], emitOriginMm, emitWorldYM: deviceWorldY + antCenterY, fieldFloorOffsetM: 0.025, maxRadiusM, minRadiusM: 0.24, fanHalfAngleRad: null, ringThicknessM: 0.022 });
    } else {
      const emitZ = dM + 0.008;
      const emitOriginMm: Vec2Mm = [originMm[0] + Math.sin(item.rotationRad) * emitZ * 1000, originMm[1] + Math.cos(item.rotationRad) * emitZ * 1000];
      addMesh(hwGroup, panelLedBarGeo, hardwareLedMat, 9, [0, hM * 0.28, dM * 0.99 + 0.0006]).scale.x = wM;
      if (hardwareHaloMat) addMesh(hwHaloGroup, panelMicroHaloGeo, hardwareHaloMat, 8, [0, 0, dM + 0.005]);
      scheduleWifiCoverage({ emitterPos: [0, 0, emitZ], emitOriginMm, emitWorldYM: deviceWorldY, fieldFloorOffsetM: 0.015, maxRadiusM, minRadiusM: 0.2, fanHalfAngleRad: WIFI_PANEL_HALF_ANGLE, ringThicknessM: 0.02, useArcTipTex: true });
    }

    hardwareLedGroup.add(hwGroup);
    if (hwHaloGroup.children.length > 0) hardwareHaloGroup.add(hwHaloGroup);
    wifiRigs.push(wifiRig);
  }

  const offline = new Set<string>();
  const update = (elapsedSec: number, theme: StudioTheme, wifiCoverageVisible: boolean, appliances: readonly SmartApplianceState[]) => {
    const isLightBg = theme === 'sunny' || theme === 'mist';
    const showWifiField = wifiCoverageVisible && wifiRigs.length > 0;
    if (showWifiField && !wifiCoverageBuilt) ensureWifiCoverageBuilt();
    else if (!showWifiField && wifiCoverageBuilt) disposeWifiCoverage();

    coverageGroup.visible = wifiCoverageVisible;
    hardwareLedGroup.visible = hardwareHaloGroup.visible = showWifiField;
    if (!showWifiField) return;

    offline.clear();
    for (const appliance of appliances) {
      if (appliance.kind === 'network_node' && !appliance.on) offline.add(appliance.itemId);
    }
    const primaryHex = isLightBg ? 0x597e8c : 0xb7d8df;
    const fieldHex = isLightBg ? 0x85a7ad : 0xa8c6ce;
    const peakArcOpacity = isLightBg ? 0.44 : 0.49;
    const baseFieldOpacity = isLightBg ? 0.1 : 0.12;

    for (let phaseIdx = 0; phaseIdx < 2; phaseIdx++) {
      const ledPulse = 0.5 + 0.5 * Math.sin(elapsedSec * 2.5 + phaseIdx * 1.65);
      const ledMat = sharedWifiLedMats[phaseIdx];
      ledMat.color.setHex(primaryHex);
      ledMat.opacity = 0.84 + 0.08 * ledPulse;
      if (sharedWifiHaloMats) {
        const haloMat = sharedWifiHaloMats[phaseIdx];
        haloMat.color.setHex(fieldHex);
        haloMat.opacity = (isLightBg ? 0.11 : 0.15) + 0.04 * ledPulse;
      }
    }

    for (let wIdx = 0; wIdx < wifiRigs.length; wIdx++) {
      const wr = wifiRigs[wIdx];
      wr.group.visible = wr.hardware.visible = wr.halo.visible = !offline.has(wr.itemId);
      if (!wr.group.visible) continue;
      if (wr.fieldMat) {
        wr.fieldMat.color.setHex(fieldHex);
        wr.fieldMat.opacity = baseFieldOpacity * (0.88 + 0.12 * Math.sin(elapsedSec * 1.4 + wIdx * 0.9));
      }
      for (let aIdx = 0; aIdx < wr.waveArcs.length; aIdx++) {
        const arc = wr.waveArcs[aIdx];
        const cycle = (elapsedSec * 0.27 + arc.phaseOffset + wIdx * 0.17) % 1;
        const env = Math.sin(cycle * Math.PI) * (1 - THREE.MathUtils.smoothstep(cycle, 0.68, 1));
        const arcOpacity = env * peakArcOpacity;
        if (wr.deviceKind === 'wifi_ceiling_ap') {
          const phi = THREE.MathUtils.lerp(0.16, 1.04, cycle);
          const r = THREE.MathUtils.lerp(arc.minRadiusM, arc.maxRadiusM, Math.sin(phi) / Math.sin(1.04));
          const drop = (arc.capDropM ?? 1.02) * ((1 - Math.cos(phi)) / (1 - Math.cos(1.04)));
          arc.node.position.y = -drop;
          arc.node.scale.set(r, 1, r);
        } else if (wr.deviceKind === 'wifi_ac_router') {
          const r = THREE.MathUtils.lerp(arc.minRadiusM, arc.maxRadiusM, cycle);
          arc.node.scale.set(r, 1, r);
        } else {
          arc.node.scale.setScalar(THREE.MathUtils.lerp(arc.minRadiusM, arc.maxRadiusM, cycle));
        }
        for (let mi = 0; mi < arc.materials.length; mi++) {
          arc.materials[mi].color.setHex(primaryHex);
          arc.materials[mi].opacity = arcOpacity;
        }
      }
    }
  };

  const dispose = () => {
    disposeWifiCoverage();
    for (const g of ownedGeos) g.dispose();
    for (const m of ownedMats) m.dispose();
    ownedGeos.length = 0;
    ownedMats.length = 0;
    wifiCoverageBuilders.length = 0;
    wifiRigs.length = 0;
    hardwareLedGroup.clear();
    hardwareHaloGroup.clear();
    coverageGroup.clear();
  };

  return { hardwareLedGroup, hardwareHaloGroup, coverageGroup, update, dispose };
}
