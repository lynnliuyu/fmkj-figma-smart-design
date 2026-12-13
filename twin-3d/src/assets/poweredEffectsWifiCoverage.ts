import * as THREE from 'three';
import { clamp, mm } from '../core/geometryUtils';
import type { CompiledFloorPlan, RoomSpec, StudioTheme, Vec2Mm } from '../core/types';
import type { SmartApplianceState } from '../smart/smartHomeTypes';
import { intersectRaySegment2D } from '../smart/visibilityGeometry';

const NO_RAYCAST = () => {};

interface ExteriorSeg2DMm {
  ax: number;
  ay: number;
  bx: number;
  by: number;
}

interface WifiCoverageRig {
  itemId: string;
  group: THREE.Group;
  deviceKind: 'wifi_ac_router' | 'wifi_ceiling_ap' | 'wifi_ap_panel';
  /** 单网格以设备发射点为圆心的同心圆波纹 + 原点脉冲核 + 柔和覆盖场（懒创建，关闭覆盖即释放） */
  waveMat: THREE.ShaderMaterial | null;
  hardware: THREE.Group;
  halo: THREE.Group;
}

const signalRanges = {
  wifi_ceiling_ap: { min: 2.2, max: 8, fallback: 3.6 },
  wifi_ac_router: { min: 2.1, max: 8.2, fallback: 3.45 },
  wifi_ap_panel: { min: 1.8, max: 6.2, fallback: 2.85 },
};

/** 面板 AP 主瓣半角：主瓣内满强度，墙后半圆衰减到约 0.4 倍（波纹仍为完整同心圆） */
export const WIFI_PANEL_HALF_ANGLE = THREE.MathUtils.degToRad(89);

/** 每台 AP / 路由同心圆波纹的发射周期（秒/圈，调慢至 2.5 秒 1 圈，从容优雅） */
export const WIFI_WAVE_EMIT_PERIOD_SEC = 2.5;
/** 单台 AP 同时循环的同心圆波纹槽位数（配合柔和淡出，画面中常驻仅 1–2 圈，稀朗不急促） */
export const WIFI_WAVE_RING_COUNT = 3;
/** 单圈波纹自圆心滑行至覆盖外缘淡出的总行程周期（秒，2.5 × 3 = 7.5 秒平滑滑行淡出）= 槽位数 × 发射周期 */
export const WIFI_WAVE_CYCLE_SEC = WIFI_WAVE_EMIT_PERIOD_SEC * WIFI_WAVE_RING_COUNT;
/** 硬件 LED 与原点核的柔和微呼吸周期（秒，为 2.5 秒波纹发射周期的 2 倍整数谐振节律） */
export const WIFI_LED_BREATH_PERIOD_SEC = 5.0;
/** 底层覆盖光幕的超慢呼吸周期（秒，与 7.5 秒波纹总行程周期同步谐振） */
export const WIFI_FIELD_BREATH_PERIOD_SEC = 7.5;

const WIFI_WAVE_CYCLE_HZ = 1 / WIFI_WAVE_CYCLE_SEC;
const WIFI_WAVE_EMIT_HZ = 1 / WIFI_WAVE_EMIT_PERIOD_SEC;
const WIFI_LED_BREATH_RAD_PER_SEC = (Math.PI * 2) / WIFI_LED_BREATH_PERIOD_SEC;
const WIFI_FIELD_BREATH_RAD_PER_SEC = (Math.PI * 2) / WIFI_FIELD_BREATH_PERIOD_SEC;

const fract = (v: number): number => v - Math.floor(v);

/** 采样单台 AP 在时刻 t 的同心圆波纹进度与发射节拍（与片元着色器同源，供单测与时序验收） */
export function sampleWifiWaveCadence(elapsedSec: number, phase = 0): {
  emitPeriodSec: number;
  cycleSec: number;
  ringCount: number;
  ledBreathPeriodSec: number;
  emitPhase: number;
  ringProgress: number[];
} {
  const ringProgress: number[] = [];
  for (let i = 0; i < WIFI_WAVE_RING_COUNT; i++) {
    ringProgress.push(fract(elapsedSec * WIFI_WAVE_CYCLE_HZ + phase + i / WIFI_WAVE_RING_COUNT));
  }
  return {
    emitPeriodSec: WIFI_WAVE_EMIT_PERIOD_SEC,
    cycleSec: WIFI_WAVE_CYCLE_SEC,
    ringCount: WIFI_WAVE_RING_COUNT,
    ledBreathPeriodSec: WIFI_LED_BREATH_PERIOD_SEC,
    emitPhase: fract(elapsedSec * WIFI_WAVE_EMIT_HZ + phase * WIFI_WAVE_RING_COUNT),
    ringProgress,
  };
}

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
  // 贴外墙安装的面板 AP 墙后方向几乎没有余量：允许收缩到毫米级，保证圆盘 0 越出外墙
  return Number.isFinite(minHit) ? Math.max(0.004, Math.min(maxRadiusM, (minHit - insetMm) / 1000)) : maxRadiusM;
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

/** 以发射点为圆心、与发射点同高的水平圆盘（米制局部坐标），逐射线裁到建筑外墙内侧；uv.x 为沿射线到裁剪边界的归一化距离 */
function buildClippedWifiOriginDiscGeometry(
  emitterWorldOriginMm: Vec2Mm,
  emitterWorldYM: number,
  rotYRad: number,
  maxRadiusM: number,
  floorYM: number,
  ceilYM: number,
  segments: readonly ExteriorSeg2DMm[]
): THREE.BufferGeometry {
  const cosR = Math.cos(rotYRad);
  const sinR = Math.sin(rotYRad);
  const localY = 0;
  const angularSteps = 64;
  const radialRings = 4;
  const positions: number[] = [0, localY, 0];
  const uvs: number[] = [0, 0.5];
  const indices: number[] = [];
  const ringCount = angularSteps + 1;
  for (let ri = 1; ri <= radialRings; ri++) {
    const radialFrac = ri / radialRings;
    for (let ai = 0; ai <= angularSteps; ai++) {
      const t = ai / angularSteps;
      const a = t * Math.PI * 2;
      const lx = Math.cos(a);
      const lz = Math.sin(a);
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

/**
 * 圆心锁定在设备发射点的同心圆 Wi-Fi 波纹（#552）：
 * - 波纹在片元里按到发射点的真实距离绘制，任何角度都是完整正圆，不再是漂浮断续的长弧；
 * - 发射点叠加清澈的微光核与小脉冲，一眼看出信号来自哪台设备；
 * - 承载网格是按建筑外墙裁剪的圆盘，越出外墙的部分在几何上就不存在，靠近外墙时柔和淡出。
 */
const WIFI_WAVE_VERT = /* glsl */ `
  varying vec2 vLocal;
  varying float vEdge;
  void main(){
    vLocal=position.xz;
    vEdge=uv.x;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
  }
`;

const WIFI_WAVE_FRAG = /* glsl */ `
  varying vec2 vLocal;
  varying float vEdge;
  uniform float uTime, uPhase, uRadius, uOpacity, uWaveOpacity, uFieldOpacity, uCoreOpacity, uPanel, uPanelCos;
  uniform vec3 uColor, uFieldColor, uCoreColor;
  float line(float d, float w){
    float aa=max(fwidth(d),.0001);
    return (1.-smoothstep(max(0.,w-aa*.5),w+aa*.7,abs(d)))*min(1.,w*2./aa);
  }
  void main(){
    float r=length(vLocal);
    float n=r/uRadius;
    float fwd=r>1e-4?vLocal.y/r:1.;
    float lobe=mix(1.,mix(.4,1.,smoothstep(uPanelCos-.32,uPanelCos+.18,fwd)),uPanel);
    float edge=1.-smoothstep(.8,1.,vEdge);
    float waves=0.;
    for(int i=0;i<${WIFI_WAVE_RING_COUNT};i++){
      float c=fract(uTime*${WIFI_WAVE_CYCLE_HZ.toFixed(6)}+uPhase+float(i)/${WIFI_WAVE_RING_COUNT}.);
      float rad=mix(.06,uRadius,c);
      float d=r-rad;
      float env=smoothstep(0.,.12,c)*(1.-smoothstep(.46,.88,c));
      float trail=d<0.?exp(d*4.5)*.09:0.;
      waves+=(line(d,.011)+.2*exp(-abs(d)*18.)+trail)*env;
    }
    float veil=.55*(1.-smoothstep(0.,1.,n))+.45*exp(-n*n*10.);
    float emitBeat=fract(uTime*${WIFI_WAVE_EMIT_HZ.toFixed(6)}+uPhase*${WIFI_WAVE_RING_COUNT}.);
    float originSwell=.88+.12*cos(emitBeat*6.283185);
    float breath=.86+.14*sin(uTime*${WIFI_LED_BREATH_RAD_PER_SEC.toFixed(6)}+uPhase*6.283185);
    float core=exp(-r*r*240.)*originSwell+.52*exp(-r*7.5)*breath;
    float waveA=waves*uWaveOpacity*lobe*edge;
    float fieldA=veil*uFieldOpacity*lobe*edge;
    float coreA=core*uCoreOpacity;
    float total=waveA+fieldA+coreA;
    float a=clamp(total*uOpacity,0.,1.);
    if(a<.002)discard;
    vec3 rgb=mix(uFieldColor,uColor,clamp(waveA/max(total,1e-4)+.25,0.,1.));
    rgb=mix(rgb,uCoreColor,clamp(coreA/max(total,1e-4),0.,1.));
    gl_FragColor=vec4(rgb,a);
    #include <colorspace_fragment>
  }
`;

function createWifiOriginWaveMaterial(maxRadiusM: number, phase: number, isPanel: boolean): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0 },
      uPhase: { value: phase },
      uRadius: { value: maxRadiusM },
      uOpacity: { value: 1 },
      uWaveOpacity: { value: 0.5 },
      uFieldOpacity: { value: 0.1 },
      uCoreOpacity: { value: 0.85 },
      uPanel: { value: isPanel ? 1 : 0 },
      uPanelCos: { value: Math.cos(WIFI_PANEL_HALF_ANGLE) },
      uColor: { value: new THREE.Color(0xb7d8df) },
      uFieldColor: { value: new THREE.Color(0xa8c6ce) },
      uCoreColor: { value: new THREE.Color(0xeefbff) },
    },
    vertexShader: WIFI_WAVE_VERT,
    fragmentShader: WIFI_WAVE_FRAG,
  });
  mat.userData.fxShaderKind = 'wifi_origin_wave';
  mat.forceSinglePass = true;
  return mat;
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
  hardwareLedGroup.visible = false;
  const hardwareHaloGroup = new THREE.Group();
  hardwareHaloGroup.name = 'fx_wifi_hardware_halos';
  hardwareHaloGroup.visible = false;

  const wifiRigs: WifiCoverageRig[] = [];
  const wifiCoverageGeos: THREE.BufferGeometry[] = [];
  const wifiCoverageMats: THREE.Material[] = [];
  const trackWifiGeo = <T extends THREE.BufferGeometry>(g: T): T => (wifiCoverageGeos.push(g), g);
  const trackWifiMat = <T extends THREE.Material>(m: T): T => (wifiCoverageMats.push(m), m);

  const fxWifiBasicMat = (color: number, opacity: number, map?: THREE.Texture | null, side?: THREE.Side) =>
    trackWifiMat(
      new THREE.MeshBasicMaterial({
        ...(map ? { map } : {}),
        color,
        transparent: true,
        opacity,
        depthWrite: false,
        ...(side !== undefined ? { side } : {}),
      })
    );

  interface WifiNodeDesc {
    itemId: string;
    deviceKind: WifiCoverageRig['deviceKind'];
    originMm: Vec2Mm;
    deviceWorldY: number;
    rotationRad: number;
    wM: number;
    dM: number;
    hM: number;
    nodeFloorYM: number;
    nodeCeilYM: number;
    wifiPhaseIdx: 0 | 1;
    maxRadiusM: number;
    phase: number;
    emitterPos: [number, number, number];
    emitOriginMm: Vec2Mm;
    emitWorldYM: number;
  }

  const exteriorWallSegmentsMm: ExteriorSeg2DMm[] = compiled.spec.walls
    .filter((w) => w.type === 'exterior')
    .map((w) => ({ ax: w.start[0], ay: w.start[1], bx: w.end[0], by: w.end[1] }));
  const wifiBoundarySegmentsMm: ExteriorSeg2DMm[] =
    exteriorWallSegmentsMm.length > 0
      ? exteriorWallSegmentsMm
      : compiled.spec.walls.map((w) => ({ ax: w.start[0], ay: w.start[1], bx: w.end[0], by: w.end[1] }));
  const defaultCeilingHeightM = mm(compiled.standards.architecture.ceilingHeight);

  const wifiNodeDescs: WifiNodeDesc[] = [];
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
    const idx = wifiNodeDescs.length;
    const wifiPhaseIdx = (idx % 2) as 0 | 1;
    const maxRadiusM = wifiRadiusM(item);
    const phase = (idx * 0.37) % 1;

    // 波纹圆盘与设备发射点同高、同圆心：路由取天线根部顶面，吸顶 AP 取面罩下沿，面板 AP 取面板正前方。
    let emitterPos: [number, number, number];
    let emitOriginMm: Vec2Mm;
    let emitWorldYM: number;
    if (deviceKind === 'wifi_ceiling_ap') {
      const emitY = -hM - 0.006;
      emitterPos = [0, emitY, 0];
      emitOriginMm = originMm;
      emitWorldYM = deviceWorldY + emitY;
    } else if (deviceKind === 'wifi_ac_router') {
      const antCenterY = hM * 0.5;
      const antCenterZ = dM * 0.18;
      emitterPos = [0, antCenterY + 0.004, antCenterZ];
      emitOriginMm = [
        originMm[0] + Math.sin(item.rotationRad) * antCenterZ * 1000,
        originMm[1] + Math.cos(item.rotationRad) * antCenterZ * 1000,
      ];
      emitWorldYM = deviceWorldY + antCenterY + 0.004;
    } else {
      const emitZ = dM + 0.008;
      emitterPos = [0, 0, emitZ];
      emitOriginMm = [
        originMm[0] + Math.sin(item.rotationRad) * emitZ * 1000,
        originMm[1] + Math.cos(item.rotationRad) * emitZ * 1000,
      ];
      emitWorldYM = deviceWorldY;
    }

    wifiNodeDescs.push({
      itemId: item.spec.id,
      deviceKind,
      originMm,
      deviceWorldY,
      rotationRad: item.rotationRad,
      wM,
      dM,
      hM,
      nodeFloorYM,
      nodeCeilYM,
      wifiPhaseIdx,
      maxRadiusM,
      phase,
      emitterPos,
      emitOriginMm,
      emitWorldYM,
    });
  }

  let wifiCoverageBuilt = false;
  let sharedWifiLedMats: [THREE.MeshBasicMaterial, THREE.MeshBasicMaterial] | null = null;
  let sharedWifiHaloMats: [THREE.MeshBasicMaterial, THREE.MeshBasicMaterial] | null = null;

  /**
   * 懒创建全部 Wi-Fi 图层（覆盖波纹圆盘 + 硬件 LED + 硬件微光晕，#429）：
   * 仅在开启 Wi-Fi 覆盖时分配几何与材质，关闭时经 disposeWifiCoverage() 100% 释放，保证显存几何归零（0 残留）。
   */
  const ensureWifiCoverageBuilt = () => {
    if (wifiCoverageBuilt || wifiNodeDescs.length === 0) return;
    wifiCoverageBuilt = true;

    sharedWifiLedMats = [fxWifiBasicMat(0x38bdf8, 0.85), fxWifiBasicMat(0x38bdf8, 0.85)];
    sharedWifiHaloMats = radialGlowTex
      ? [
          fxWifiBasicMat(0x0ea5e9, 0, radialGlowTex, THREE.DoubleSide),
          fxWifiBasicMat(0x0ea5e9, 0, radialGlowTex, THREE.DoubleSide),
        ]
      : null;

    let ceilingLedRingGeo: THREE.RingGeometry | null = null;
    let hardwareMicroHaloGeo: THREE.PlaneGeometry | null = null;
    let panelMicroHaloGeo: THREE.PlaneGeometry | null = null;
    let routerLedBarGeo: THREE.BoxGeometry | null = null;
    let panelLedBarGeo: THREE.BoxGeometry | null = null;

    const getCeilingLedRingGeo = () => {
      if (!ceilingLedRingGeo) {
        ceilingLedRingGeo = trackWifiGeo(new THREE.RingGeometry(0.145, 0.155, 64));
        ceilingLedRingGeo.rotateX(Math.PI / 2);
      }
      return ceilingLedRingGeo;
    };
    const getHardwareMicroHaloGeo = () => {
      if (!hardwareMicroHaloGeo) {
        hardwareMicroHaloGeo = trackWifiGeo(new THREE.PlaneGeometry(0.28, 0.28));
        hardwareMicroHaloGeo.rotateX(-Math.PI / 2);
      }
      return hardwareMicroHaloGeo;
    };
    const getPanelMicroHaloGeo = () => {
      if (!panelMicroHaloGeo) {
        panelMicroHaloGeo = trackWifiGeo(new THREE.PlaneGeometry(0.22, 0.22));
      }
      return panelMicroHaloGeo;
    };
    const getRouterLedBarGeo = () => {
      if (!routerLedBarGeo) {
        routerLedBarGeo = trackWifiGeo(new THREE.BoxGeometry(0.24, 0.0014, 0.0006));
      }
      return routerLedBarGeo;
    };
    const getPanelLedBarGeo = () => {
      if (!panelLedBarGeo) {
        panelLedBarGeo = trackWifiGeo(new THREE.BoxGeometry(0.14, 0.0012, 0.0006));
      }
      return panelLedBarGeo;
    };

    for (const desc of wifiNodeDescs) {
      const hwGroup = new THREE.Group();
      hwGroup.position.set(mm(desc.originMm[0]), desc.deviceWorldY, mm(desc.originMm[1]));
      hwGroup.rotation.y = desc.rotationRad;
      const hwHaloGroup = new THREE.Group();
      hwHaloGroup.position.set(mm(desc.originMm[0]), desc.deviceWorldY, mm(desc.originMm[1]));
      hwHaloGroup.rotation.y = desc.rotationRad;
      const wg = new THREE.Group();
      wg.position.set(mm(desc.originMm[0]), desc.deviceWorldY, mm(desc.originMm[1]));
      wg.rotation.y = desc.rotationRad;

      const hardwareLedMat = sharedWifiLedMats[desc.wifiPhaseIdx];
      const hardwareHaloMat = sharedWifiHaloMats ? sharedWifiHaloMats[desc.wifiPhaseIdx] : null;
      const waveMat = trackWifiMat(
        createWifiOriginWaveMaterial(desc.maxRadiusM, desc.phase, desc.deviceKind === 'wifi_ap_panel')
      );

      coverageGroup.add(wg);
      const emitterRoot = new THREE.Group();
      emitterRoot.name = 'fx_wifi_emitter_origin';
      emitterRoot.position.set(desc.emitterPos[0], desc.emitterPos[1], desc.emitterPos[2]);
      wg.add(emitterRoot);
      const discGeo = trackWifiGeo(
        buildClippedWifiOriginDiscGeometry(
          desc.emitOriginMm,
          desc.emitWorldYM,
          desc.rotationRad,
          desc.maxRadiusM,
          desc.nodeFloorYM,
          desc.nodeCeilYM,
          wifiBoundarySegmentsMm
        )
      );
      addMesh(emitterRoot, discGeo, waveMat, 8).name = 'fx_wifi_origin_waves';

      if (desc.deviceKind === 'wifi_ceiling_ap') {
        const emitY = -desc.hM - 0.006;
        addMesh(hwGroup, getCeilingLedRingGeo(), hardwareLedMat, 9, [0, -desc.hM - 0.0006, 0]).scale.setScalar(
          Math.min(desc.wM, desc.dM)
        );
        if (hardwareHaloMat) {
          addMesh(hwHaloGroup, getHardwareMicroHaloGeo(), hardwareHaloMat, 8, [0, emitY - 0.002, 0]);
        }
      } else if (desc.deviceKind === 'wifi_ac_router') {
        addMesh(hwGroup, getRouterLedBarGeo(), hardwareLedMat, 9, [0, -desc.hM * 0.333, desc.dM + 0.0006]).scale.x =
          desc.wM;
        if (hardwareHaloMat) {
          addMesh(hwHaloGroup, getHardwareMicroHaloGeo(), hardwareHaloMat, 8, [0, -desc.hM * 0.5, desc.dM * 0.5]);
        }
      } else {
        addMesh(hwGroup, getPanelLedBarGeo(), hardwareLedMat, 9, [0, desc.hM * 0.28, desc.dM * 0.99 + 0.0006]).scale.x =
          desc.wM;
        if (hardwareHaloMat) {
          addMesh(hwHaloGroup, getPanelMicroHaloGeo(), hardwareHaloMat, 8, [0, 0, desc.dM + 0.005]);
        }
      }

      hardwareLedGroup.add(hwGroup);
      if (hwHaloGroup.children.length > 0) hardwareHaloGroup.add(hwHaloGroup);
      wifiRigs.push({
        itemId: desc.itemId,
        group: wg,
        deviceKind: desc.deviceKind,
        waveMat,
        hardware: hwGroup,
        halo: hwHaloGroup,
      });
    }
  };

  const disposeWifiCoverage = () => {
    if (!wifiCoverageBuilt) return;
    wifiCoverageBuilt = false;
    for (const wr of wifiRigs) {
      wr.group.clear();
      wr.hardware.clear();
      wr.halo.clear();
      wr.waveMat = null;
    }
    wifiRigs.length = 0;
    coverageGroup.clear();
    hardwareLedGroup.clear();
    hardwareHaloGroup.clear();
    for (const g of wifiCoverageGeos) g.dispose();
    wifiCoverageGeos.length = 0;
    for (const m of wifiCoverageMats) m.dispose();
    wifiCoverageMats.length = 0;
    sharedWifiLedMats = null;
    sharedWifiHaloMats = null;
  };

  const offline = new Set<string>();
  const update = (elapsedSec: number, theme: StudioTheme, wifiCoverageVisible: boolean, appliances: readonly SmartApplianceState[]) => {
    const isLightBg = theme === 'sunny' || theme === 'mist';
    const showWifiField = wifiCoverageVisible && wifiNodeDescs.length > 0;
    if (showWifiField && !wifiCoverageBuilt) ensureWifiCoverageBuilt();
    else if (!showWifiField && wifiCoverageBuilt) disposeWifiCoverage();

    coverageGroup.visible = wifiCoverageVisible;
    hardwareLedGroup.visible = hardwareHaloGroup.visible = showWifiField;
    if (!showWifiField || !sharedWifiLedMats) return;

    offline.clear();
    for (const appliance of appliances) {
      if (appliance.kind === 'network_node' && !appliance.on) offline.add(appliance.itemId);
    }
    const primaryHex = isLightBg ? 0x4f7884 : 0xbfe3ea;
    const fieldHex = isLightBg ? 0x85a7ad : 0xa8c6ce;
    const coreHex = isLightBg ? 0x2f6573 : 0xf1fcff;
    const peakWaveOpacity = isLightBg ? 0.5 : 0.56;
    const baseFieldOpacity = isLightBg ? 0.075 : 0.085;
    const coreOpacity = isLightBg ? 0.78 : 0.92;

    for (let phaseIdx = 0; phaseIdx < 2; phaseIdx++) {
      const ledPulse = 0.5 + 0.5 * Math.sin(elapsedSec * WIFI_LED_BREATH_RAD_PER_SEC + phaseIdx * 1.65);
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
      const mat = wr.waveMat;
      if (!mat) continue;
      const u = mat.uniforms;
      u.uTime.value = elapsedSec;
      u.uColor.value.setHex(primaryHex);
      u.uFieldColor.value.setHex(fieldHex);
      u.uCoreColor.value.setHex(coreHex);
      u.uWaveOpacity.value = peakWaveOpacity;
      u.uFieldOpacity.value = baseFieldOpacity * (0.9 + 0.1 * Math.sin(elapsedSec * WIFI_FIELD_BREATH_RAD_PER_SEC + wIdx * 0.9));
      u.uCoreOpacity.value = coreOpacity;
    }
  };

  const dispose = () => {
    disposeWifiCoverage();
    wifiNodeDescs.length = 0;
    hardwareLedGroup.clear();
    hardwareHaloGroup.clear();
    coverageGroup.clear();
  };

  return { hardwareLedGroup, hardwareHaloGroup, coverageGroup, update, dispose };
}
