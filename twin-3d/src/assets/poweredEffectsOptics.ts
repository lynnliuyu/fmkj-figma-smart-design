import * as THREE from 'three';
import type { ModelLocalBounds } from './poweredEffectsLifecycle';
import { panelFace } from './poweredEffectsPanel';

const vertex = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vPos, vEye, vNormal;
  void main(){
    vUv=uv;
    vPos=position;
    vEye=(inverse(modelViewMatrix)*vec4(0.,0.,0.,1.)).xyz;
    vNormal=normal;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
  }
`;

// Inputs are display-referred colors, as in the original optical layer.
// Pixel filtering prevents thin lines from blinking as the camera retreats.
export function makeOpticalMaterial(kind: string, body: string, declarations = '') {
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 1 },
      uIntensity: { value: 1 },
      uColorA: { value: new THREE.Color(0xffe4bc) },
    },
    vertexShader: vertex,
    fragmentShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vPos, vEye, vNormal;
      uniform float uTime, uOpacity, uIntensity;
      uniform vec3 uColorA;
      ${declarations}
      float line(float distanceToLine, float width){
        float aa=max(fwidth(distanceToLine),.0001);
        return (1.-smoothstep(max(0.,width-aa*.5),width+aa*.7,abs(distanceToLine)))*min(1.,width*2./aa);
      }
      void emit(vec3 rgb,float a) {
        float alpha=clamp(a*uOpacity*uIntensity,0.,1.);
        if(alpha<.001)discard;
        gl_FragColor=vec4(rgb,alpha);
      }
      void main(){
        vec2 p=vUv*2.-1.;
        vec3 viewDir=normalize(vEye-vPos);
        float fresnel=pow(1.-clamp(abs(dot(normalize(vNormal),viewDir)),0.,1.),2.);
        ${body}
      }`,
  });
  mat.userData.fxShaderKind = kind;
  mat.forceSinglePass = true;
  return mat;
}

export const welcomeRing = /* glsl */ `
  float r=length(p);
  float d=abs(r-.195);
  float wave=abs(r-.2-.78*uWaveProgress);
  emit(mix(uColorA,vec3(1.),.27), .85*line(d,.012)+.32*exp(-30.*d)
    +uWaveOpacity*(.84*line(wave,.011)+.24*exp(-22.*wave)));
`;

const switchEdge = /* glsl */ `
  vec2 q=abs(p)-vec2(.916,.916);
  float d=length(max(q,0.))+min(max(q.x,q.y),0.)-.046;
  float led=length(vec2(max(0.,abs(p.x)-.145),p.y+.60));
  float halo=.14*exp(-abs(d)*30.)+.32*exp(-led*22.);
  float cut=line(d,.008)*(.18+.36*(1.-vUv.y))+.85*line(led,.016);
  emit(vec3(1.,.805,.546),halo+cut*(.94+.06*sin(uTime*1.7)));
`;

// Wi-Fi（uAcoustic=0）按设备为圆心向外辐射完整同心圆，并在圆心叠加发射原点微光核与小脉冲（#552）；
// 音箱（uAcoustic=1）保持原有的声波形变。
const field = /* glsl */ `
  float a=atan(p.y,p.x);
  float r=length(p);
  float sound=uAcoustic;
  float phase=uTime*mix(.26,.39,sound);
  float offset=phase+sound*(.023*sin(5.*a+uTime*2.)+.012*cos(8.*a-uTime*3.));
  float dist=fract(r*mix(4.5,3.5,sound)-offset+.5)-.5;
  float stroke=line(dist,.013)+.14*exp(-abs(dist)*21.);
  float lobe=mix(1.,.82+.18*sin(4.*a+uTime),sound);
  float env=smoothstep(mix(.1,.16,sound),mix(.22,.31,sound),r)*(1.-smoothstep(mix(.6,.66,sound),.99,r));
  vec3 tint=mix(vec3(.75,.88,.92),vec3(.97,.83,.65),sound);
  float beat=fract(uTime*.85);
  float pr=mix(.02,.2,beat);
  float origin=(1.-sound)*(exp(-r*r*900.)*.95+.3*exp(-r*22.)*(.82+.18*sin(uTime*2.3))
    +(line(r-pr,.006)*.7+.2*exp(-abs(r-pr)*60.))*(1.-beat)*smoothstep(0.,.12,beat));
  float rings=env*lobe*mix(.84,1.,sound)*(stroke*(.54+.43*fresnel)+.028*fresnel);
  emit(mix(tint,vec3(.95,.99,1.),clamp(origin,0.,1.)),rings+origin);
`;

// Arcs live on a bowed surface, giving parallax in profile and an angle-dependent
// reflection. Audio radiates around the cabinet, APs emit along their mount normal.
function waveFront(radius: number, rise: number) {
  const geo = new THREE.PlaneGeometry(2, 2, 40, 40);
  const positions = geo.getAttribute('position');
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i),
      y = positions.getY(i);
    const r = Math.hypot(x, y);
    positions.setXYZ(i, x * radius, y * radius, rise * (1 - Math.sqrt(Math.max(0.025, 1 - 0.97 * r * r))));
  }
  geo.computeVertexNormals();
  return geo;
}

const scanProfile = /* glsl */ `
  float x=abs(p.x), z=vUv.y;
  float edge=(1.-smoothstep(.79,1.,x))*(1.-smoothstep(.69,1.,z))*smoothstep(0.,.08,z);
  float waist=abs(p.x-.37*sin(uTime*.95));
  float grain=.08+.16*exp(-waist*6.)+.22*line(waist,.008);
`;

const scan = `${scanProfile}emit(vec3(.62,.86,.83),edge*grain*(1.-.56*z));`;

export function createRoomCameraFanMaterial() {
  return makeOpticalMaterial('camera_fov_scan', `
    p.x /= max(vUv.y, .001);
    ${scanProfile}
    emit(uColorA,edge*grain*(1.-.56*z));
  `);
}

function cameraFan() {
  const geo = new THREE.PlaneGeometry(1, 1, 44, 9);
  const pos = geo.getAttribute('position'),
    uv = geo.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) {
    const a = (uv.getX(i) - 0.5) * 1.25,
      t = uv.getY(i);
    pos.setXYZ(i, Math.sin(a) * 1.02 * t, -t * (0.22 + 0.08 * a * a), Math.cos(a) * 1.02 * t);
  }
  geo.computeVertexNormals();
  return geo;
}

// Integrate light through the frustum along the camera ray. The entry/exit
// interval is the local metering box, with a soft, non-uniform photometric lobe.
const beam = /* glsl */ `
  vec3 rd=-viewDir;
  vec3 safe=mix(vec3(.00001),rd,greaterThan(abs(rd),vec3(.00001)));
  vec3 t0=(-uExtent-vPos)/safe, t1=(uExtent-vPos)/safe;
  vec3 farT=max(t0,t1);
  float depth=max(0.,min(farT.x,min(farT.y,farT.z)));
  float flux=0.;
  for(int i=0;i<16;i++){
    vec3 samplePoint=vPos+rd*(float(i)+.5)*depth/16.;
    float t=.5-.5*samplePoint.y/uExtent.y;
    if(uWall>.5)t=abs(2.*t-1.);
    vec2 width=mix(uAperture,uExtent.xz-vec2(uOffset,0.),t);
    vec2 d=vec2(abs(samplePoint.x)-uOffset,samplePoint.z)/width;
    float rho=dot(d,d);
    float lobe=(.85*exp(-3.8*rho)+.15*exp(-1.9*rho))*(1.-smoothstep(.66,1.,rho));
    flux+=lobe*(1.-smoothstep(.64,1.,t))/(.24+t*t);
  }
  emit(sqrt(uColorA), .32*flux*depth/(16.*uExtent.y));
`;

type Position = [number, number, number];

export function buildHazardOptics(
  parent: THREE.Group, kind: 'smoke' | 'water_leak', origin: Position, radius: number, plumeHeight = 0
) {
  const smoke = kind === 'smoke';
  const surface = makeOpticalMaterial(smoke ? 'amber_breath' : 'water_film', smoke ? `
    float radius=length(p);
    float pulse=.5+.5*sin(uTime*1.85);
    float distanceToRim=abs(radius-.76-.015*pulse);
    float glow=exp(-distanceToRim*15.);
    emit(mix(vec3(1.,.46,.29),vec3(1.,.76,.46),pulse),
      (.52+.25*pulse)*(line(distanceToRim,.012)+.28*glow));
  ` : `
    float angle=atan(p.y,p.x);
    float radius=length(p);
    float edge=.86+.038*cos(3.*angle)+.025*sin(5.*angle+uTime*.45);
    float film=1.-smoothstep(edge-.05,edge+.04,radius);
    float wave=fract(radius*3.6-uTime*.36+.5)-.5;
    float ripple=line(wave,.022)+.22*exp(-abs(wave)*15.);
    float reflection=pow(abs(cos(angle+.6)),5.);
    float glint=(.15+.85*reflection)*line(radius-edge,.009);
    float envelope=smoothstep(.08,.32,radius)*(1.-smoothstep(.56,.9,radius));
    emit(mix(vec3(.46,.73,.8),vec3(.91,.98,1.),reflection),
      film*(.085+.075*fresnel)+.42*glint+envelope*ripple*(.22+.32*reflection));
  `);
  const disk = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), surface);
  disk.name = smoke ? 'fx_smoke_warning' : 'fx_water_film';
  disk.position.set(...origin);
  disk.rotation.x = -Math.PI / 2;
  const meshes: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[] = [disk];
  if (smoke) {
    const mist = makeOpticalMaterial('smoke_wisps', `
      float height=vUv.y;
      float angle=vUv.x*6.2831853;
      float drift=height*6.-uTime*1.1;
      float bend=.58*sin(drift)+.23*sin(drift*1.9+angle);
      float strand=sin(1.5*(angle+bend)+height*1.6);
      float softness=exp(-strand*strand*15.)+.25*exp(-strand*strand*3.);
      float veil=smoothstep(0.,.4,height)*(1.-smoothstep(.72,1.,height));
      emit(vec3(.93,.88,.81),veil*softness*(.105+.045*cos(drift+angle*2.))*(1.-fresnel));
    `);
    const wisps = new THREE.Mesh(
      new THREE.CylinderGeometry(plumeHeight * 0.18, plumeHeight * 0.07, plumeHeight, 32, 1, true), mist
    );
    wisps.name = 'fx_smoke_wisps';
    wisps.position.set(origin[0], origin[1] - plumeHeight / 2, origin[2]);
    meshes.push(wisps);
  }
  for (const mesh of meshes) {
    mesh.raycast = () => {};
    mesh.renderOrder = 20;
    mesh.visible = false;
    parent.add(mesh);
  }
  return {
    update(time: number, power: number) {
      for (const mesh of meshes) {
        mesh.visible = power >= 0.01;
        mesh.material.uniforms.uTime.value = time;
        mesh.material.uniforms.uOpacity.value = power;
      }
    },
    dispose() {
      for (const mesh of meshes) {
        mesh.geometry.dispose();
        mesh.material.dispose();
        mesh.removeFromParent();
      }
    },
  };
}

export function buildOpticalFx(id: string, parent: THREE.Group, b: ModelLocalBounds) {
  if (id === 'sensor_smoke' || id === 'smoke_sensor' || id === 'gas_sensor') {
    return buildHazardOptics(parent, 'smoke', [0, b.minY - 0.001, b.centerZ], b.w * 0.41, b.w * 0.5);
  }
  if (id === 'sensor_water' || id === 'water_leak_sensor') {
    return buildHazardOptics(parent, 'water_leak', [0, b.minY + 0.0005, b.centerZ], b.w * 0.93);
  }
  const meshes: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[] = [];
  const add = (
    name: string,
    geo: THREE.BufferGeometry,
    mat: THREE.ShaderMaterial,
    pos: Position,
    host = parent
  ) => {
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = name;
    mesh.position.set(...pos);
    mesh.raycast = () => {};
    mesh.renderOrder = 20;
    host.add(mesh);
    meshes.push(mesh);
    return mesh;
  };
  const plane = (w: number, h = w) => new THREE.PlaneGeometry(w, h);
  const face = b.maxZ + 0.00065;
  const isLight = id.includes('light');
  const warm = new THREE.Color(0xffce96),
    neutral = new THREE.Color(0xf3f6ff);
  let faceMap: THREE.Texture | null = null;
  let pan: THREE.Group | undefined;
  if (id.startsWith('switch_')) {
    const n = id === 'switch_quad' ? 4 : id === 'switch_triple' ? 3 : id === 'switch_double' ? 2 : 1;
    const cols = n === 4 ? 2 : n,
      rows = n / cols;
    const w = (b.w * 0.9) / cols,
      h = (b.h * 0.9) / rows;
    for (let i = 0; i < n; i++) {
      const x = ((i % cols) - (cols - 1) / 2) * w,
        y = b.centerY + ((rows - 1) / 2 - Math.floor(i / cols)) * h;
      add('fx_key_' + i, plane(w, h), makeOpticalMaterial('key_backlight', switchEdge), [x, y, face]);
    }
  } else if (id.startsWith('smart_panel') || id === 'smart_control_panel') {
    const wide = id === 'smart_panel_10';
    faceMap = panelFace(wide);
    const glass = makeOpticalMaterial(
      'screen_luminous',
      `
      vec2 corner=max(abs(p)-vec2(.944),0.);
      float trim=1.-smoothstep(.047,.056,length(corner));
      float glaze=.038*exp(-pow(abs(p.x-.56*p.y+.25+viewDir.x)*2.,2.));
      vec3 image=texture2D(uDisplay,vUv).rgb;
      emit(max(image-vec3(.21,.26,.29),0.)+vec3(.73,.84,1.)*(glaze+.065*fresnel),.86*trim);
    `,
      'uniform sampler2D uDisplay;'
    );
    glass.uniforms.uDisplay = { value: faceMap };
    glass.side = THREE.FrontSide;
    add('fx_panel_luminous_screen', plane(b.w * 0.924, b.h * 0.9), glass, [0, b.centerY, face]);
  } else if (
    id === 'smart_speaker' ||
    id.startsWith('wifi_') ||
    id === 'smart_gateway' ||
    id === 'network_panel'
  ) {
    const audio = id === 'smart_speaker',
      down = id === 'wifi_ceiling_ap',
      router = id === 'wifi_ac_router';
    const horizontal = audio || router || down;
    const radius = b.w * (audio ? 1.85 : 1.76);
    const spread = makeOpticalMaterial(
      audio ? 'acoustic_field' : 'wifi_signal_arc',
      field,
      'uniform float uAcoustic;'
    );
    spread.uniforms.uAcoustic = { value: audio ? 1 : 0 };
    const y = audio ? b.centerY : down ? b.minY - 0.006 : router ? b.centerY + b.h * 0.19 : b.centerY;
    const wave = add(
      audio ? 'fx_speaker_soundwave' : 'fx_wifi_signal_arcs',
      // Wi-Fi 波前几乎平铺，让同心圆紧贴设备所在平面，而不是大碗状曲面上的漂浮长弧
      waveFront(radius, radius * (audio ? 0.39 : 0.14)),
      spread,
      [0, y, horizontal ? b.centerZ : face]
    );
    if (horizontal) wave.rotation.x = down ? Math.PI / 2 : -Math.PI / 2;
    const rim = makeOpticalMaterial(
      audio ? 'acoustic_rim' : 'network_indicator',
      `
      float a=atan(p.y,p.x);
      float beat=.6+.22*sin(uTime*3.2+a*2.)+.14*sin(uTime*4.9-a*3.);
      float d=abs(length(p)-.81);
      emit(mix(vec3(.74,.84,.88),vec3(1.,.84,.61),uAudio),beat*(.91*line(d,.017)+.36*exp(-d*29.)));
    `,
      'uniform float uAudio;'
    );
    rim.uniforms.uAudio = { value: audio ? 1 : 0 };
    const diameter = audio ? b.w * 0.96 : down ? b.w * 0.37 : b.w * 0.045;
    const led = add(audio ? 'fx_speaker_rim' : 'fx_network_indicator', plane(diameter), rim, [
      0,
      audio ? b.maxY + 0.0008 : down ? b.minY - 0.0008 : b.centerY - (router ? 0.333 : 0.25) * b.h,
      audio || down ? b.centerZ : face,
    ]);
    if (audio || down) led.rotation.x = -Math.PI / 2;
  } else if (id === 'smart_camera') {
    pan = new THREE.Group();
    pan.name = 'fx_camera_fov_pan_pivot';
    pan.position.set(0, b.centerY + b.h * 0.08, b.maxZ - 0.006);
    parent.add(pan);
    add('fx_camera_fov_sheet', cameraFan(), makeOpticalMaterial('camera_fov_scan', scan), [0, 0, 0], pan);
  } else if (id === 'outdoor_garden_light') {
    const headY = b.maxY - b.h * 0.16;
    const lanternHalo = makeOpticalMaterial(
      'soft_volumetric_cone',
      `
      float r=length(p);
      float glow=.76*exp(-3.4*r*r)*(1.-smoothstep(.65,1.,r));
      emit(sqrt(uColorA),glow);
    `
    );
    const lanternR = Math.max(b.w, b.d) * 1.45;
    add('fx_garden_lantern_glow_x', plane(lanternR, b.h * 0.34), lanternHalo, [0, headY, b.centerZ]);
    add('fx_garden_lantern_glow_z', plane(lanternR, b.h * 0.34), lanternHalo.clone(), [0, headY, b.centerZ]).rotation.y =
      Math.PI / 2;
    const groundWash = makeOpticalMaterial(
      'soft_volumetric_cone',
      `
      float d=dot(p,p);
      emit(sqrt(uColorA),.48*exp(-3.6*d)*(1.-smoothstep(.68,1.,d)));
    `
    );
    const poolDia = Math.max(0.95, b.h * 1.55);
    add('fx_garden_ground_pool', plane(poolDia, poolDia), groundWash, [
      0,
      b.minY + 0.004,
      b.centerZ,
    ]).rotation.x = -Math.PI / 2;
  } else if (isLight) {
    const wall = id === 'wall_light_fixture',
      track = id === 'track_light_bar',
      spot = id === 'spotlight_fixture' || track,
      cup = spot || id === 'downlight_fixture';
    const height = cup
      ? 0.43
      : wall
        ? 0.48
        : id === 'pendant_light'
          ? Math.min(0.81, Math.max(0.16, b.h * 1.5))
          : 0.81;
    const z = b.centerZ;
    // Fold X around each reflector in the same volume pass. Keep the two
    // lenses aligned with the physical heads at ±26% of the track width.
    const offset = track ? b.w * 0.26 : 0;
    const rx = (track ? b.d : b.w) * (cup ? 0.31 : 0.44),
      rz = b.d * (cup ? 0.31 : 0.42);
    const spill = height * (spot ? 0.45 : wall ? 0.35 : 0.62);
    const extent = new THREE.Vector3(offset + rx + spill, height / 2, rz + spill);
    const volume = makeOpticalMaterial(
      'soft_volumetric_cone',
      beam,
      'uniform vec3 uExtent; uniform vec2 uAperture; uniform float uWall, uOffset;'
    );
    volume.uniforms.uExtent = { value: extent };
    volume.uniforms.uOffset = { value: offset };
    volume.uniforms.uAperture = { value: new THREE.Vector2(rx, rz) };
    volume.uniforms.uWall = { value: wall ? 1 : 0 };
    volume.side = THREE.FrontSide;
    add('fx_photometric_lobe', new THREE.BoxGeometry(extent.x * 2, height, extent.z * 2), volume, [
      0,
      wall ? b.centerY : b.minY - height * 0.5,
      z,
    ]);
    const lens = makeOpticalMaterial(
      'soft_volumetric_cone',
      `
      float r=length(vec2((abs(vPos.x)-uOffset)/uRadius,p.y));
      emit(sqrt(uColorA),.8*(1.-smoothstep(.38,.59,r))+.2*exp(-3.*r*r));
    `,
      'uniform float uOffset, uRadius;'
    );
    lens.uniforms.uOffset = { value: offset };
    lens.uniforms.uRadius = { value: rx * 1.55 };
    add('fx_recessed_lens', plane(offset * 2 + rx * 3.1, rz * 3.1), lens, [
      0,
      b.minY - 0.0004,
      z,
    ]).rotation.x = -Math.PI / 2;
    const pool = makeOpticalMaterial(
      'soft_volumetric_cone',
      `
      vec2 q=vec2((abs(vPos.x)-uOffset)/uRadius,p.y);
      float d=dot(q,q);
      emit(sqrt(uColorA),.51*exp(-4.1*d)*(1.-smoothstep(.66,1.,d)));
    `,
      'uniform float uOffset, uRadius;'
    );
    pool.uniforms.uOffset = { value: offset };
    pool.uniforms.uRadius = { value: rx + spill };
    const receiver = add('fx_illuminance', plane(extent.x * 2, wall ? height : extent.z * 2), pool, [
      0,
      wall ? b.centerY : b.minY - height,
      wall ? b.minZ + 0.001 : z,
    ]);
    if (!wall) receiver.rotation.x = -Math.PI / 2;
  } else {
    const bell = id === 'smart_doorbell',
      contact = id === 'sensor_contact';
    const ceiling = id === 'sensor_motion';
    const diameter = bell
      ? b.w * 0.7
      : contact
        ? b.h * 0.58
        : Math.min(b.w, ceiling ? b.d : b.h) * 0.86;
    const material = makeOpticalMaterial(
      'sensor_breath',
      `
      float d=abs(length(p)-.74);
      float pulse=.66+.28*sin(2.35*uTime);
      emit(sqrt(uColorA),pulse*(line(d,.021)+.35*exp(-d*17.)));
    `
    );
    material.uniforms.uColorA.value.setHex(bell ? 0xffdbad : 0x99d4c6);
    const ring = add('fx_sensor_halo', plane(diameter), material, [
      contact ? -b.w * 0.2 : 0,
      ceiling ? b.minY - 0.0008 : b.centerY - (bell ? b.h * 0.22 : 0),
      ceiling ? b.centerZ : face,
    ]);
    if (ceiling) ring.rotation.x = -Math.PI / 2;
  }

  return {
    update(t: number, power: number, mode = 'auto') {
      if (pan) pan.rotation.y = 0.32 * Math.sin(t * 0.69);
      for (const mesh of meshes) {
        const u = mesh.material.uniforms;
        u.uTime.value = t * (mode === 'boost' ? 1.32 : 1);
        u.uOpacity.value = power;
        u.uIntensity.value = mode === 'boost' ? 1.8 : 1;
        if (isLight) u.uColorA.value.lerpColors(warm, neutral, 0.5 - 0.5 * Math.cos(t * 0.35));
      }
    },
    dispose() {
      for (const mesh of meshes) {
        mesh.geometry.dispose();
        mesh.material.dispose();
        mesh.removeFromParent();
      }
      meshes.length = 0;
      pan?.removeFromParent();
      faceMap?.dispose();
      faceMap = null;
    },
  };
}
