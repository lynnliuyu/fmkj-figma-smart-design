import * as THREE from 'three';

export type PoweredFxShaderKind =
  | 'laser_stream' | 'holo_hud_ring' | 'micro_stardust' | 'soft_volumetric_cone'
  | 'holo_screen_scan' | 'wifi_signal_arc' | 'camera_fov_scan' | 'smart_lock_icon'
  | 'music_eq_bars' | 'screen_luminous' | 'thermal_convection' | 'footprint_contour_glow' | 'pool_caustics';

export interface OpticalPalette { core: number; halo: number }

export const OPTICAL_PALETTES = {
  cool: { core: 0xe8f8ff, halo: 0x38d9ff },
  eco: { core: 0xe6fff5, halo: 0x22e5a8 },
  warm: { core: 0xfff7e6, halo: 0xf5c77e },
  media: { core: 0xedf2ff, halo: 0x60a5fa },
  alert: { core: 0xfff1f2, halo: 0xfb7185 },
} as const satisfies Record<string, OpticalPalette>;

const STD_UV_VERT = `varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`;
const LEGACY_STUB_FRAG = `varying vec2 vUv;uniform float uTime,uOpacity,uIntensity;uniform vec3 uCoreColor,uHaloColor;void main(){float r=length(vUv*2.0-1.0);float a=exp(-r*r*4.0)*uOpacity;if(a<0.004)discard;gl_FragColor=vec4(mix(uHaloColor,uCoreColor,exp(-r*4.0))*uIntensity,a);}`;
const col = (hex: number) => ({ value: new THREE.Color(hex) });
const val = (v: number) => ({ value: v });

function makeFxShaderMat(
  kind: PoweredFxShaderKind,
  uniforms: Record<string, THREE.IUniform>,
  vertexShader: string,
  fragmentShader: string,
  doubleSide = true
): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    uniforms, vertexShader, fragmentShader,
    transparent: true, depthWrite: false,
    ...(doubleSide ? { side: THREE.DoubleSide } : {}),
    blending: THREE.AdditiveBlending, toneMapped: false,
  });
  mat.userData.fxShaderKind = kind;
  return mat;
}

function makeLegacyStubMat(
  kind: PoweredFxShaderKind,
  coreColor: number = OPTICAL_PALETTES.cool.core,
  haloColor: number = OPTICAL_PALETTES.cool.halo,
  opacity = 0.9,
  intensity = 1.4,
  doubleSide = true
): THREE.ShaderMaterial {
  return makeFxShaderMat(
    kind,
    { uTime: val(0), uCoreColor: col(coreColor), uHaloColor: col(haloColor), uOpacity: val(opacity), uIntensity: val(intensity) },
    STD_UV_VERT,
    LEGACY_STUB_FRAG,
    doubleSide
  );
}

// 1. Precision geometry builders (crossed ribbon & 8-corner holo brackets)
export function buildCrossedRibbonGeometry(
  curve: THREE.Curve<THREE.Vector3>,
  width: number,
  segments = 44
): THREE.BufferGeometry {
  const segs = Math.max(8, Math.floor(segments));
  const halfW = Math.max(0.0015, width * 0.5);
  const pts = curve.getPoints(segs);
  const tangents = Array.from({ length: segs + 1 }, (_, i) => {
    const t = curve.getTangent(i / segs).normalize();
    return t.lengthSq() < 1e-8 ? new THREE.Vector3(0, 1, 0) : t;
  });
  const initRef = Math.abs(tangents[0].y) < 0.92 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const n0 = new THREE.Vector3().crossVectors(tangents[0], initRef).normalize();
  const normals = [n0];
  const binormals = [new THREE.Vector3().crossVectors(tangents[0], n0).normalize()];
  const axis = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  for (let i = 1; i <= segs; i++) {
    const prevT = tangents[i - 1], curT = tangents[i];
    const nextN = normals[i - 1].clone();
    axis.crossVectors(prevT, curT);
    const sinA = axis.length();
    if (sinA > 1e-6) {
      quat.setFromAxisAngle(axis.normalize(), Math.atan2(sinA, THREE.MathUtils.clamp(prevT.dot(curT), -1, 1)));
      nextN.applyQuaternion(quat).normalize();
    }
    nextN.addScaledVector(curT, -nextN.dot(curT)).normalize();
    normals.push(nextN);
    binormals.push(new THREE.Vector3().crossVectors(curT, nextN).normalize());
  }
  const vertsPerStrip = (segs + 1) * 2;
  const positions = new Float32Array(vertsPerStrip * 2 * 3);
  const uvs = new Float32Array(vertsPerStrip * 2 * 2);
  const indices: number[] = [];
  for (let strip = 0; strip < 2; strip++) {
    const vOffset = strip * vertsPerStrip;
    const dirs = strip === 0 ? normals : binormals;
    for (let i = 0; i <= segs; i++) {
      const p = pts[i], d = dirs[i], u = i / segs, idx0 = vOffset + i * 2, idx1 = idx0 + 1;
      positions.set([p.x - d.x * halfW, p.y - d.y * halfW, p.z - d.z * halfW, p.x + d.x * halfW, p.y + d.y * halfW, p.z + d.z * halfW], idx0 * 3);
      uvs.set([u, 0, u, 1], idx0 * 2);
      if (i < segs) indices.push(idx0, idx1, idx0 + 2, idx1, idx1 + 2, idx0 + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  return geo;
}

export function buildHoloCornerBracketsGeometry(
  width: number,
  height: number,
  depth: number,
  cornerFraction = 0.24
): THREE.BufferGeometry {
  const hx = Math.max(0.02, width * 0.5), hy = Math.max(0.02, height * 0.5), hz = Math.max(0.02, depth * 0.5);
  const lx = Math.min(hx * 0.65, Math.max(0.024, width * cornerFraction));
  const ly = Math.min(hy * 0.65, Math.max(0.024, height * cornerFraction));
  const lz = Math.min(hz * 0.65, Math.max(0.024, depth * cornerFraction));
  const verts: number[] = [];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    const cx = sx * hx, cy = sy * hy, cz = sz * hz;
    verts.push(cx, cy, cz, cx - sx * lx, cy, cz, cx, cy, cz, cx, cy - sy * ly, cz, cx, cy, cz, cx, cy, cz - sz * lz);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.computeBoundingSphere();
  return geo;
}

// 2. Runtime Shaders: Laser Stream, Holo HUD Ring, Soft Volumetric Cone, Smart Lock Icon
export interface LaserStreamShaderOptions {
  coreColor?: number; haloColor?: number; opacity?: number; speed?: number; pulseFreq?: number;
  phase?: number; corePower?: number; haloFalloff?: number; baseVisibility?: number; intensity?: number;
}

const LASER_STREAM_FRAG = `varying vec2 vUv;
uniform float uTime,uOpacity,uSpeed,uPulseFreq,uPhase,uCorePower,uHaloFalloff,uBaseVisibility,uIntensity;
uniform vec3 uCoreColor,uHaloColor;
void main(){
float across=abs(vUv.y*2.0-1.0),edgeMask=smoothstep(1.0,0.72,across);
float core=pow(max(0.0,1.0-across),uCorePower)*edgeMask,halo=exp(-across*uHaloFalloff)*0.48*edgeMask;
float alongFade=smoothstep(0.0,0.14,vUv.x)*smoothstep(1.0,0.82,vUv.x);
float travel=fract(vUv.x*uPulseFreq-uTime*uSpeed+uPhase);
float comet=smoothstep(0.0,0.11,travel)*smoothstep(0.84,0.14,travel);
float spear=pow(max(0.0,1.0-abs(travel-0.13)*7.2),2.8);
float pulse=uBaseVisibility+0.72*comet+0.65*spear;
float shimmer=0.93+0.07*sin(uTime*4.8+vUv.x*16.0+uPhase*6.2831853);
vec3 col=mix(uHaloColor,uCoreColor,clamp(core*1.45+spear*core*0.5,0.0,1.0))*(uIntensity*(1.0+0.55*core+0.42*spear));
float alpha=clamp((core*0.98+halo*0.9)*alongFade*pulse*shimmer*uOpacity,0.0,1.0);
if(alpha<0.004)discard;gl_FragColor=vec4(col,alpha);
}`;

export function createLaserStreamShaderMaterial(o: LaserStreamShaderOptions = {}): THREE.ShaderMaterial {
  return makeFxShaderMat('laser_stream', {
    uTime: val(0), uCoreColor: col(o.coreColor ?? OPTICAL_PALETTES.cool.core), uHaloColor: col(o.haloColor ?? OPTICAL_PALETTES.cool.halo),
    uOpacity: val(o.opacity ?? 0.96), uSpeed: val(o.speed ?? 1.25), uPulseFreq: val(o.pulseFreq ?? 2.2),
    uPhase: val(o.phase ?? 0), uCorePower: val(o.corePower ?? 6.5), uHaloFalloff: val(o.haloFalloff ?? 5.2),
    uBaseVisibility: val(o.baseVisibility ?? 0.34), uIntensity: val(o.intensity ?? 1.42),
  }, STD_UV_VERT, LASER_STREAM_FRAG);
}

export interface HoloHudRingShaderOptions {
  coreColor?: number; haloColor?: number; opacity?: number; radius1?: number; thickness1?: number;
  radius2?: number; thickness2?: number; tickCount?: number; tickDuty?: number; rotSpeed1?: number;
  rotSpeed2?: number; sweepArc?: number; sweepFill?: number; centerDot?: number; expandMode?: 0 | 2; intensity?: number;
}

const HOLO_HUD_RING_FRAG = `varying vec2 vUv;
uniform float uTime,uOpacity,uRadius1,uThickness1,uRadius2,uThickness2,uTickCount,uTickDuty,uRotSpeed1,uRotSpeed2,uSweepArc,uSweepFill,uCenterDot,uExpandMode,uProgress,uIntensity;
uniform vec3 uCoreColor,uHaloColor;
const float PI=3.14159265359,TWO_PI=6.28318530718;
float ringProfile(float r,float targetR,float sigma){float d=abs(r-targetR);return exp(-(d*d)/max(1e-5,2.0*sigma*sigma))+exp(-d/max(1e-4,sigma*2.55))*0.36;}
float ringCoreOnly(float r,float targetR,float sigma){float d=abs(r-targetR);return exp(-(d*d)/max(1e-5,2.0*sigma*sigma));}
void main(){
vec2 p=vUv*2.0-1.0;float r=length(p);if(r>1.0)discard;
float outerClip=smoothstep(1.0,0.91,r),ang=atan(p.y,p.x),totalSignal=0.0,totalCore=0.0;
if(uExpandMode<0.5){
#ifdef CLIMATE_HAIRLINE
float sigma=max(uThickness1,min(.06,fwidth(r)*.52)),coverage=sqrt(uThickness1/sigma);
float p1=ringProfile(r,uRadius1,sigma)*coverage,c1=ringCoreOnly(r,uRadius1,sigma)*coverage;
#else
float p1=ringProfile(r,uRadius1,uThickness1),c1=ringCoreOnly(r,uRadius1,uThickness1);
#endif
float mod1=1.0;
if(uTickCount>0.5){float phase=fract((ang+uTime*uRotSpeed1+PI)/TWO_PI*uTickCount);mod1=0.22+0.92*smoothstep(0.0,0.06,phase)*smoothstep(uTickDuty+0.06,uTickDuty,phase);}
else if(uSweepArc>0.05&&uRadius2<=0.01){float aScan=mod(ang-uTime*uRotSpeed2+TWO_PI*8.0,TWO_PI);mod1=0.45+0.65*smoothstep(uSweepArc,0.0,aScan)+0.65*exp(-aScan*aScan*18.0);}
totalSignal+=p1*mod1;totalCore+=c1*mod1;
if(uRadius2>0.01){
float p2=ringProfile(r,uRadius2,uThickness2),c2=ringCoreOnly(r,uRadius2,uThickness2),mod2=1.0;
if(uSweepArc>0.05){
float a2=mod(ang-uTime*uRotSpeed2+TWO_PI*8.0,TWO_PI),arcTail=smoothstep(uSweepArc,0.0,a2);
mod2=0.22+0.92*pow(arcTail,1.35)+0.85*exp(-a2*a2*22.0);
if(uSweepFill>0.001&&r<uRadius2)totalSignal+=arcTail*smoothstep(uRadius2*0.2,uRadius2,r)*smoothstep(uRadius2+0.01,uRadius2-0.02,r)*uSweepFill;
}
totalSignal+=p2*mod2;totalCore+=c2*mod2;
}
if(uTickCount>0.5&&uTickCount<=8.5){
float crossHair=exp(-abs(sin(ang*2.0))*38.0)*smoothstep(uRadius1-0.12,uRadius1-0.06,r)*smoothstep(uRadius1+0.09,uRadius1+0.03,r);
totalSignal+=crossHair*0.72;totalCore+=crossHair*0.65;
}
}else{
float t=clamp(uProgress,0.0,1.0),rWave1=mix(0.20,0.93,1.0-pow(1.0-t,3.0)),fade1=smoothstep(0.0,0.06,t)*pow(1.0-t,1.45);
totalSignal+=ringProfile(r,rWave1,uThickness1)*fade1*1.35;totalCore+=ringCoreOnly(r,rWave1,uThickness1)*fade1*1.35;
float t2=clamp((t-0.10)/0.90,0.0,1.0);
if(t2>0.0){
float rWave2=mix(0.16,0.84,1.0-pow(1.0-t2,2.6)),fade2=smoothstep(0.0,0.08,t2)*pow(1.0-t2,1.65);
float seg=0.45+0.55*step(0.32,fract((ang+PI)/TWO_PI*24.0));
totalSignal+=ringProfile(r,rWave2,uThickness2)*fade2*seg*0.95;totalCore+=ringCoreOnly(r,rWave2,uThickness2)*fade2*seg*0.95;
}
}
if(uCenterDot>0.002){float dc=r/uCenterDot,dotCore=exp(-dc*dc*3.2),beat=0.82+0.18*sin(uTime*3.2);totalSignal+=(dotCore+exp(-dc*1.35)*0.48)*beat;totalCore+=dotCore*beat;}
vec3 col=mix(uHaloColor,uCoreColor,clamp(totalCore*1.25,0.0,1.0))*(uIntensity*(1.0+0.5*clamp(totalCore,0.0,1.0)));
float alpha=clamp(totalSignal*outerClip*uOpacity,0.0,1.0);if(alpha<0.004)discard;gl_FragColor=vec4(col,alpha);
}`;

export function createHoloHudRingShaderMaterial(o: HoloHudRingShaderOptions = {}): THREE.ShaderMaterial {
  return makeFxShaderMat('holo_hud_ring', {
    uTime: val(0), uCoreColor: col(o.coreColor ?? OPTICAL_PALETTES.cool.core), uHaloColor: col(o.haloColor ?? OPTICAL_PALETTES.cool.halo),
    uOpacity: val(o.opacity ?? 0.95), uRadius1: val(o.radius1 ?? 0.82), uThickness1: val(o.thickness1 ?? 0.015),
    uRadius2: val(o.radius2 ?? 0.62), uThickness2: val(o.thickness2 ?? 0.012), uTickCount: val(o.tickCount ?? 0),
    uTickDuty: val(o.tickDuty ?? 0.44), uRotSpeed1: val(o.rotSpeed1 ?? -0.45), uRotSpeed2: val(o.rotSpeed2 ?? 2.4),
    uSweepArc: val(o.sweepArc ?? 1.75), uSweepFill: val(o.sweepFill ?? 0.14), uCenterDot: val(o.centerDot ?? 0),
    uExpandMode: val(o.expandMode ?? 0), uProgress: val(0), uIntensity: val(o.intensity ?? 1.4),
  }, STD_UV_VERT, HOLO_HUD_RING_FRAG);
}

export type VolumetricShapeMode = 1 | 2;
export interface SoftVolumetricConeShaderOptions {
  colorA?: number; colorB?: number; opacity?: number; shapeMode?: VolumetricShapeMode; falloff?: number; intensity?: number;
}

const SOFT_VOLUMETRIC_FRAG = `varying vec2 vUv;
uniform float uTime,uOpacity,uShapeMode,uFalloff,uIntensity;
uniform vec3 uColorA,uColorB;
void main(){
float mask=0.0,colorMix=0.5+0.5*sin(uTime*0.55+vUv.x*2.2);
if(uShapeMode<1.5){vec2 q=abs(vUv*2.0-1.0);float d=pow(pow(q.x,3.0)+pow(q.y,3.0),1.0/3.0);mask=exp(-d*d*uFalloff)*smoothstep(1.0,0.78,max(q.x,q.y));colorMix=0.5+0.5*sin(uTime*0.6+vUv.x*3.14159-vUv.y*1.8);}
else{float r=length(vUv*2.0-1.0);if(r>1.0)discard;mask=exp(-r*r*uFalloff)*smoothstep(1.0,0.68,r);colorMix=1.0-r;}
vec3 col=mix(uColorA,uColorB,clamp(colorMix,0.0,1.0))*uIntensity;
float alpha=clamp(mask*(0.92+0.08*sin(uTime*1.35))*uOpacity,0.0,1.0);
if(alpha<0.003)discard;gl_FragColor=vec4(col,alpha);
}`;

export function createSoftVolumetricConeShaderMaterial(o: SoftVolumetricConeShaderOptions = {}): THREE.ShaderMaterial {
  return makeFxShaderMat('soft_volumetric_cone', {
    uTime: val(0), uColorA: col(o.colorA ?? OPTICAL_PALETTES.warm.halo), uColorB: col(o.colorB ?? OPTICAL_PALETTES.warm.core),
    uOpacity: val(o.opacity ?? 0.34), uShapeMode: val(o.shapeMode ?? 1), uFalloff: val(o.falloff ?? 3.2), uIntensity: val(o.intensity ?? 1.15),
  }, STD_UV_VERT, SOFT_VOLUMETRIC_FRAG);
}

export interface SmartLockIconShaderOptions {
  lockedCoreColor?: number; lockedHaloColor?: number; unlockedCoreColor?: number; unlockedHaloColor?: number;
  opacity?: number; lineWidth?: number; intensity?: number;
}

const SMART_LOCK_ICON_FRAG = `varying vec2 vUv;
uniform float uTime,uOpacity,uLineWidth,uIntensity,uShackleLift,uShackleAngle,uUnlockColorMix,uWaveProgress,uWaveOpacity;
uniform vec3 uLockedCore,uLockedHalo,uUnlockedCore,uUnlockedHalo;
float sdRoundBox(vec2 p,vec2 b,float r){vec2 q=abs(p)-b+r;return length(max(q,0.0))+min(max(q.x,q.y),0.0)-r;}
float sdSegment(vec2 p,vec2 a,vec2 b){vec2 pa=p-a,ba=b-a;return length(pa-ba*clamp(dot(pa,ba)/max(1e-5,dot(ba,ba)),0.0,1.0));}
float sdShackle(vec2 p){
float R=0.165,archY=0.17;vec2 qa=p-vec2(0.0,archY);
float dArch=qa.y>=0.0?abs(length(qa)-R):min(length(qa-vec2(-R,0.0)),length(qa-vec2(R,0.0)));
return min(dArch,min(sdSegment(p,vec2(-R,0.0),vec2(-R,archY)),sdSegment(p,vec2(R,0.0),vec2(R,archY))));
}
float strokeCore(float d,float w){return exp(-(d*d)/max(1e-5,2.0*w*w));}
float strokeProfile(float d,float w){return strokeCore(d,w)+exp(-d/max(1e-4,w*2.9))*0.44;}
void main(){
vec2 p=(vUv-0.5)*2.0;float rCenter=length(p);if(rCenter>1.0)discard;
float openRise=clamp(uShackleLift,0.0,1.0),rotAng=clamp(uShackleAngle,0.0,1.0),umix=clamp(uUnlockColorMix,0.0,1.0);
vec3 curCore=mix(uLockedCore,uUnlockedCore,umix),curHalo=mix(uLockedHalo,uUnlockedHalo,umix);
float dBodySigned=sdRoundBox(p-vec2(0.0,-0.22),vec2(0.27,0.21),0.055),dBodyOutline=abs(dBodySigned);
float bodyFill=smoothstep(0.015,-0.025,dBodySigned)*0.14;
float dKey=min(abs(length(p-vec2(0.0,-0.18))-0.044),sdSegment(p,vec2(0.0,-0.225),vec2(0.0,-0.315)));
vec2 pivot=vec2(0.165,0.02),rel=p-vec2(0.0,openRise*0.155)-pivot;
float cs=cos(rotAng),sn=sin(rotAng);
float dShackle=sdShackle(vec2(rel.x*cs-rel.y*sn,rel.x*sn+rel.y*cs)+pivot),shackleClip=smoothstep(-0.025,0.008,dBodySigned);
float lw=uLineWidth,sigBody=strokeProfile(dBodyOutline,lw)+bodyFill,coreBody=strokeCore(dBodyOutline,lw);
float sigKey=strokeProfile(dKey,lw*0.82)*0.95,coreKey=strokeCore(dKey,lw*0.82)*0.95;
float sigShackle=strokeProfile(dShackle,lw)*shackleClip,coreShackle=strokeCore(dShackle,lw)*shackleClip;
float sigWave=0.0,coreWave=0.0;
if(uWaveOpacity>0.001){
float waveR=mix(0.36,0.94,1.0-pow(1.0-clamp(uWaveProgress,0.0,1.0),2.2));
float dWave=abs(length(p-vec2(0.0,-0.04))-waveR);
sigWave=strokeProfile(dWave,lw*0.72)*uWaveOpacity*0.95;coreWave=strokeCore(dWave,lw*0.72)*uWaveOpacity*0.92;
}
float totalCore=clamp(coreBody+coreKey+coreShackle+coreWave,0.0,1.3);
vec3 col=mix(curHalo,curCore,clamp(totalCore*1.15,0.0,1.0))*(uIntensity*(1.0+0.45*clamp(totalCore,0.0,1.0)));
float alpha=clamp((sigBody+sigKey+sigShackle+sigWave)*smoothstep(1.0,0.92,rCenter)*uOpacity,0.0,1.0);
if(alpha<0.004)discard;gl_FragColor=vec4(col,alpha);
}`;

export function createSmartLockIconShaderMaterial(o: SmartLockIconShaderOptions = {}): THREE.ShaderMaterial {
  return makeFxShaderMat('smart_lock_icon', {
    uTime: val(0),
    uLockedCore: col(o.lockedCoreColor ?? OPTICAL_PALETTES.warm.core), uLockedHalo: col(o.lockedHaloColor ?? OPTICAL_PALETTES.warm.halo),
    uUnlockedCore: col(o.unlockedCoreColor ?? OPTICAL_PALETTES.eco.core), uUnlockedHalo: col(o.unlockedHaloColor ?? OPTICAL_PALETTES.eco.halo),
    uOpacity: val(o.opacity ?? 0.98), uLineWidth: val(o.lineWidth ?? 0.015), uIntensity: val(o.intensity ?? 1.62),
    uShackleLift: val(0), uShackleAngle: val(0), uUnlockColorMix: val(0), uWaveProgress: val(0), uWaveOpacity: val(0),
  }, STD_UV_VERT, SMART_LOCK_ICON_FRAG);
}

// 3. Legacy test-compat shader & geometry stubs (superseded at runtime by poweredEffectsOptics/Interior/FloorHeating)
export type StardustFlowMode = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export interface MicroStardustShaderOptions { coreColor?: number; haloColor?: number; opacity?: number; sizeScale?: number; speed?: number; flowMode?: StardustFlowMode; intensity?: number; }
export interface HoloScreenScanShaderOptions { coreColor?: number; haloColor?: number; opacity?: number; borderWidth?: number; scanSpeed?: number; scanAxis?: 0 | 1; intensity?: number; }
export interface ScreenLuminousShaderOptions { colorA?: number; colorB?: number; coreColor?: number; opacity?: number; variant?: 0 | 1; intensity?: number; }
export interface WifiSignalArcShaderOptions { coreColor?: number; haloColor?: number; opacity?: number; fanMode?: 0 | 1; halfAngle?: number; waveCount?: number; speed?: number; thickness?: number; intensity?: number; }
export interface CameraFovScanShaderOptions { coreColor?: number; haloColor?: number; opacity?: number; halfFov?: number; sweepSpeed?: number; veilOpacity?: number; intensity?: number; }
export interface MusicEqBarsShaderOptions { coreColor?: number; haloColor?: number; peakColor?: number; opacity?: number; tempo?: number; intensity?: number; }
export interface ThermalConvectionShaderOptions { coreColor?: number; haloColor?: number; opacity?: number; riseSpeed?: number; intensity?: number; }

export const createMicroStardustShaderMaterial = (o: MicroStardustShaderOptions = {}) =>
  makeLegacyStubMat('micro_stardust', o.coreColor, o.haloColor, o.opacity ?? 0.94, o.intensity ?? 1.45, false);
export const createHoloScreenScanShaderMaterial = (o: HoloScreenScanShaderOptions = {}) =>
  makeLegacyStubMat('holo_screen_scan', o.coreColor, o.haloColor, o.opacity ?? 0.88, o.intensity ?? 1.38);
export const createScreenLuminousShaderMaterial = (o: ScreenLuminousShaderOptions = {}) =>
  makeLegacyStubMat('screen_luminous', o.coreColor ?? 0xffffff, o.colorA ?? 0xd8ecff, o.opacity ?? 0.9, o.intensity ?? 1.28);
export const createWifiSignalArcShaderMaterial = (o: WifiSignalArcShaderOptions = {}) =>
  makeLegacyStubMat('wifi_signal_arc', o.coreColor, o.haloColor, o.opacity ?? 0.95, o.intensity ?? 1.58);
export const createCameraFovScanShaderMaterial = (o: CameraFovScanShaderOptions = {}) =>
  makeLegacyStubMat('camera_fov_scan', o.coreColor ?? OPTICAL_PALETTES.eco.core, o.haloColor ?? OPTICAL_PALETTES.eco.halo, o.opacity ?? 0.94, o.intensity ?? 1.52);
export const createMusicEqBarsShaderMaterial = (o: MusicEqBarsShaderOptions = {}) =>
  makeLegacyStubMat('music_eq_bars', o.coreColor ?? OPTICAL_PALETTES.media.core, o.haloColor, o.opacity ?? 0.98, o.intensity ?? 1.66);
export const createThermalConvectionShaderMaterial = (o: ThermalConvectionShaderOptions = {}) =>
  makeLegacyStubMat('thermal_convection', o.coreColor ?? 0xffe6bd, o.haloColor ?? 0xff8534, o.opacity ?? 0.78, o.intensity ?? 1.48);

export function buildMusicEqBarsGeometry(
  barCount = 7, spanWidth = 0.16, maxHeight = 0.15, barWidth = 0.014, arcDepth = 0.022
): THREE.BufferGeometry {
  const count = Math.max(5, Math.min(9, Math.floor(barCount))), halfW = Math.max(0.003, barWidth * 0.5);
  const pos = new Float32Array(count * 24), uv = new Float32Array(count * 16), barIds = new Float32Array(count * 8);
  const idx: number[] = [];
  for (let i = 0; i < count; i++) {
    const frac = count === 1 ? 0.5 : i / (count - 1), u = frac * 2 - 1;
    const cx = u * spanWidth * 0.5, cz = (1 - u * u) * arcDepth - arcDepth * 0.4;
    for (let s = 0; s < 2; s++) {
      const dx = s === 0 ? halfW : 0, dz = s === 1 ? halfW : 0, v0 = i * 8 + s * 4;
      pos.set([cx - dx, 0, cz - dz, cx + dx, 0, cz + dz, cx - dx, maxHeight, cz - dz, cx + dx, maxHeight, cz + dz], v0 * 3);
      uv.set([0, 0, 1, 0, 0, 1, 1, 1], v0 * 2);
      barIds.fill(frac, v0, v0 + 4);
      idx.push(v0, v0 + 1, v0 + 2, v0 + 1, v0 + 3, v0 + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('aBarFrac', new THREE.BufferAttribute(barIds, 1));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  return geo;
}

export function buildRisingThermalWispsGeometry(
  anchors: Array<{ x: number; yBase: number; z: number; height: number; phase: number }>,
  wispWidth = 0.052, verticalSegs = 14
): THREE.BufferGeometry {
  const segs = Math.max(6, Math.floor(verticalSegs)), halfW = Math.max(0.012, wispWidth * 0.5);
  const vStrip = (segs + 1) * 2, vWisp = vStrip * 2, n = anchors.length;
  const pos = new Float32Array(n * vWisp * 3), uv = new Float32Array(n * vWisp * 2), ph = new Float32Array(n * vWisp);
  const idx: number[] = [];
  for (let a = 0; a < n; a++) {
    const anc = anchors[a];
    for (let s = 0; s < 2; s++) {
      const ang = anc.phase * Math.PI * 2 + s * Math.PI * 0.5, sx = Math.cos(ang) * halfW, sz = Math.sin(ang) * halfW;
      for (let i = 0; i <= segs; i++) {
        const v = i / segs, y = anc.yBase + v * anc.height, i0 = a * vWisp + s * vStrip + i * 2;
        pos.set([anc.x - sx, y, anc.z - sz, anc.x + sx, y, anc.z + sz], i0 * 3);
        uv.set([0, v, 1, v], i0 * 2);
        ph[i0] = ph[i0 + 1] = anc.phase;
        if (i < segs) idx.push(i0, i0 + 1, i0 + 2, i0 + 1, i0 + 3, i0 + 2);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(ph, 1));
  geo.setIndex(idx);
  geo.computeBoundingSphere();
  return geo;
}

export {
  createFootprintContourGlowShaderMaterial, createPoolCausticsShaderMaterial,
  type FootprintContourGlowShaderOptions, type PoolCausticsShaderOptions,
} from './poweredFxShadersExtra';
