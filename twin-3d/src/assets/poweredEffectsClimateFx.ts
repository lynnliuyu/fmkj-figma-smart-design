import * as THREE from 'three';
import type { Vec2Mm } from '../core/types';
import { isPointInPolygon2D } from '../smart/roomContourClamp';
import type { prepareWallBoxes } from '../smart/visibilityGeometry';
import { createPoweredFxLifecycleTracker } from './poweredEffectsLifecycle';
import { createHoloHudRingShaderMaterial, OPTICAL_PALETTES } from './poweredFxShaders';

export const CLIMATE_STOP_SEC = 0.35;

interface Resources {
  trackGeo: <T extends THREE.BufferGeometry>(geo: T) => T;
  trackMat: <T extends THREE.Material>(mat: T) => T;
}

export interface AirflowRoom {
  host: THREE.Group;
  polygon?: Vec2Mm[];
  walls: ReturnType<typeof prepareWallBoxes>;
}

export interface ClimateFx {
  update: (elapsed: number, mode: string, power: number, dt: number, pm25?: number) => void;
}

/** Smart rigs share the asset lab's reversible power envelope, including a cold first frame. */
export function climateController(group: THREE.Group, fx: ClimateFx) {
  const lifecycle = createPoweredFxLifecycleTracker(CLIMATE_STOP_SEC);
  group.visible = false;
  return (on: boolean, mode: string, dt: number, elapsed: number, snap: boolean, pm25?: number) => {
    lifecycle.setActive(on, snap);
    const { powerLevel } = lifecycle.step(dt);
    const visible = powerLevel > 0;
    if (visible || group.visible) fx.update(elapsed, mode, powerLevel, dt, pm25);
    group.visible = visible;
  };
}

const vertex = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vNormalView;
  varying vec3 vEye;
  void main() {
    vUv = uv;
    vec4 mv = modelViewMatrix * vec4(position, 1.);
    vNormalView = normalMatrix * normal;
    vEye = -mv.xyz;
    gl_Position = projectionMatrix * mv;
  }
`;

const optics = /* glsl */ `
  uniform float uTime, uOpacity;
  uniform vec3 uCoreColor, uHaloColor;
  varying vec2 vUv;
  varying vec3 vNormalView, vEye;
  float fresnel() {
    float incidence = abs(dot(normalize(vNormalView), normalize(vEye)));
    return pow(1. - min(1., incidence), 2.5);
  }
  float bell(float x) { return exp(-x*x); }
  // Suppress line contrast when the period is smaller than two screen pixels.
  float silk(float phase) {
    float contrast = 1. - smoothstep(1.1, 3.14, fwidth(phase));
    return mix(.19, pow(.5 + .5*cos(phase), 7.), contrast);
  }
`;

const curtain = /* glsl */ `
  void main() {
    float x = cos(vUv.x * 6.2831853);
    float t = vUv.y;
    float rim = fresnel();
    float wave = t * 12. - uTime * 2.45 + x*x*1.4;
    float front = pow(.5 + .5*cos(wave), 3.);
    float drift = x + .012*sin(wave*.55 + 3.*x)*t;
    float flow = silk(32.*drift + .8*sin(7.*x + t*2.)) + .42*silk(81.*drift);
    float edge = 1. - smoothstep(.78, 1., abs(x));
    float fade = smoothstep(0., .055, t) * (1. - smoothstep(.18, .99, t));
    float density = (.079 + .075*flow + .068*rim) * (.65 + .59*front);
    vec3 tint = mix(uHaloColor, uCoreColor, .24 + .16*front + .12*rim);
    gl_FragColor = vec4(tint, uOpacity * density * fade * edge);
  }
`;

const plume = /* glsl */ `
  void main() {
    float t = vUv.y;
    float angle = 6.2831853*vUv.x;
    float rim = fresnel();
    float helix = angle - t*(4.75 - t*1.2) + uTime*.64;
    float fold = helix + .11*sin(helix*2. + t*5.) + .08*sin(t*7. - uTime);
    float bands = silk(fold*4.) + .38*silk(fold*11. + 2.*t);
    float soft = .5 + .5*cos(helix*3. - t*4.);
    float envelope = smoothstep(.0, .105, t) * (1. - smoothstep(.14, .99, t));
    // Fade tangencies before the silhouette. The far face is quieter, so the
    // rising folds read as one vortex even in a straight-on view.
    float grazing = 1. - smoothstep(.14, .92, rim);
    float density = (.019 + .028*soft + .123*bands + .042*rim) * grazing;
    density *= gl_FrontFacing ? .48 : 1.;
    vec3 tint = mix(uHaloColor, uCoreColor, .34 + .30*soft + .18*rim);
    gl_FragColor = vec4(tint, uOpacity * density * envelope);
  }
`;

const indicator = /* glsl */ `
  void main() {
    vec2 p = vUv*2. - 1.;
    #ifdef BODY_DOT
      float d = length(p);
      float coverage = 1. - smoothstep(.44, .54 + fwidth(d), d);
    #else
      float aa = max(.13, min(.6, fwidth(p.y)*.56));
      float coverage = (.74*bell(p.y/aa) + .21*bell(p.y/.45))
                     * (1. - smoothstep(.83, 1., abs(p.x)));
    #endif
    gl_FragColor = vec4(mix(uHaloColor,uCoreColor,.28), uOpacity*coverage);
  }
`;

function shader(fragment: string) {
  return new THREE.ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: optics + fragment,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uCoreColor: { value: new THREE.Color() },
      uHaloColor: { value: new THREE.Color() },
    },
  });
}

function mount(
  parent: THREE.Group,
  resources: Resources,
  name: string,
  geometry: THREE.BufferGeometry,
  material: THREE.ShaderMaterial,
  y: number,
  z: number
) {
  const mesh = new THREE.Mesh(resources.trackGeo(geometry), resources.trackMat(material));
  mesh.name = name;
  mesh.position.set(0, y, z);
  mesh.renderOrder = 20;
  mesh.raycast = () => {};
  parent.add(mesh);
  return material.uniforms;
}

// One indexed, open-ended skin. Wrap the seam normals so grazing highlights remain continuous.
function skin(sample: (angle: number, t: number) => [number, number, number]) {
  const sides = 64,
    rows = 32;
  const geo = new THREE.CylinderGeometry(1, 1, 1, sides, rows, true);
  const pos = geo.attributes.position,
    uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    pos.setXYZ(i, ...sample(uv.getX(i) * Math.PI * 2, uv.getY(i)));
  }
  geo.computeVertexNormals();
  const n = geo.attributes.normal;
  const normal = new THREE.Vector3(),
    other = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += sides + 1) {
    normal
      .fromBufferAttribute(n, i)
      .add(other.fromBufferAttribute(n, i + sides))
      .normalize();
    n.setXYZ(i, normal.x, normal.y, normal.z);
    n.setXYZ(i + sides, normal.x, normal.y, normal.z);
  }
  return geo;
}

const spread = 0.155;

/** Clip the entire widening footprint, including corners between streamlines.
 * In outlet coordinates its sides are |x| <= halfWidth + spread*z.
 * Clip each room/wall edge to these half planes and stop before the nearest contact.
 */
export function airflowReach(room: AirflowRoom, outletZ: number, width: number, reach: number) {
  const { host, polygon, walls } = room;
  const s = Math.sin(host.rotation.y),
    c = Math.cos(host.rotation.y);
  const ox = (host.position.x + s * outletZ) * 1000;
  const oz = (host.position.z + c * outletZ) * 1000;
  let limit = reach * 1000;
  const half = width * 500;
  function clip(ax: number, az: number, bx: number, bz: number) {
    const x = (ax - ox) * c - (az - oz) * s,
      z = (ax - ox) * s + (az - oz) * c;
    const dx = (bx - ax) * c - (bz - az) * s,
      dz = (bx - ax) * s + (bz - az) * c;
    let lo = 0,
      hi = 1;
    // Keep parameters where a + b*u >= 0.
    function keep(a: number, b: number) {
      if (Math.abs(b) < 1e-9) return a >= 0;
      if (b > 0) lo = Math.max(lo, -a / b);
      else hi = Math.min(hi, -a / b);
      return lo <= hi;
    }
    if (
      keep(z, dz) &&
      keep(half + spread * z - x, spread * dz - dx) &&
      keep(half + spread * z + x, spread * dz + dx)
    ) {
      limit = Math.min(limit, z + dz * (dz < 0 ? hi : lo) - 12);
    }
  }
  if (polygon && polygon.length >= 3) {
    if (!isPointInPolygon2D(ox, oz, polygon)) return 0;
    polygon.forEach(([x, z], i) => clip(x, z, ...polygon[(i + 1) % polygon.length]));
  }
  for (const box of walls) {
    const x = ox - box.ax,
      z = oz - box.ay;
    const along = x * box.tx + z * box.ty;
    if (along >= 0 && along <= box.len && Math.abs(x * box.nx + z * box.ny) <= box.halfT) return 0;
    for (const edge of box.edges) clip(...edge);
  }
  return Math.max(0, limit / 1000);
}

export function unitOutlet(width: number, height: number, frontZ: number, bottom = 0) {
  const tower = height > width * 1.5;
  return {
    width: width * (tower ? 0.68 : 0.81),
    y: bottom + height * (tower ? 0.83 : 0.16),
    z: frontZ + 0.002,
    reach: THREE.MathUtils.clamp(width * (tower ? 2.3 : 1.42), 0.35, 1.42),
  };
}

const fan = { core: 0xf7f9ff, halo: 0xc8d2df };

export function buildAirflow(
  parent: THREE.Group,
  resources: Resources,
  outlet: ReturnType<typeof unitOutlet>,
  room?: AirflowRoom
): ClimateFx {
  const { width, y, z } = outlet;
  const length = room ? airflowReach(room, z, width, outlet.reach) : outlet.reach;
  const slot = mount(
    parent,
    resources,
    'fx_ac_slot',
    new THREE.PlaneGeometry(width, 0.014),
    shader(indicator),
    y,
    z
  );
  const air =
    length > 0.02
      ? mount(
          parent,
          resources,
          'fx_ac_laminar',
          skin((a, t) => {
            const travel = length * t;
            const x = Math.cos(a);
            const thickness = 0.004 + travel * (0.064 + 0.026 * t);
            const fall = travel * (0.12 + 0.35 * t + 0.044 * x * x);
            return [x * (width * 0.5 + travel * spread), Math.sin(a) * thickness - fall, travel];
          }),
          shader(curtain),
          y,
          z
        )
      : null;
  const uniforms = air ? [slot, air] : [slot];
  return {
    update(elapsed, mode, power) {
      const palette = mode === 'heat' ? OPTICAL_PALETTES.warm : mode === 'fan' ? fan : OPTICAL_PALETTES.cool;
      for (const u of uniforms) {
        u.uCoreColor.value.setHex(palette.core);
        u.uHaloColor.value.setHex(palette.halo);
        u.uTime.value = elapsed;
        u.uOpacity.value =
          power * (u === slot ? 0.61 + 0.09 * Math.sin(elapsed * 1.7) : mode === 'fan' ? 0.59 : 1);
      }
    },
  };
}

export function buildPurifier(
  parent: THREE.Group,
  resources: Resources,
  b: { w: number; h: number; d: number; maxY: number; centerZ: number },
  itemId?: string
): ClimateFx {
  const half = Math.min(b.w * 0.5, b.d * 0.5, b.h * 0.1845);
  const y = b.maxY - 0.0003;
  const radius = half * 0.975;
  const ringMat = createHoloHudRingShaderMaterial({
    coreColor: 0x22bb85,
    haloColor: 0x0b9468,
    radius1: 0.863,
    thickness1: 0.006,
    radius2: 0,
    tickCount: 0,
    sweepArc: 0,
    intensity: 0.82,
    opacity: 0,
  });
  ringMat.defines.CLIMATE_HAIRLINE = 1;
  ringMat.forceSinglePass = true;
  const ring = mount(
    parent,
    resources,
    itemId ? `fx_purifier_aqi_ring_${itemId}` : 'fx_purifier_top_ring',
    new THREE.CircleGeometry(radius, 80).rotateX(-Math.PI / 2),
    ringMat,
    y,
    b.centerZ
  );
  const dotMat = shader(indicator);
  dotMat.defines.BODY_DOT = 1;
  const dot = mount(
    parent,
    resources,
    'fx_purifier_status',
    new THREE.PlaneGeometry(0.011, 0.011),
    dotMat,
    b.maxY - b.h * 0.14,
    b.centerZ + half + 0.00035
  );
  const air = mount(
    parent,
    resources,
    'fx_purifier_plume',
    skin((a, t) => {
      const r = half * (0.63 + 0.31 * t + 0.19 * t * t + 0.075 * Math.sin(3 * a - 5 * t));
      const drift = half * t * t;
      return [r * Math.cos(a) + 0.46 * drift, b.h * 0.89 * t, r * Math.sin(a) + 0.13 * drift];
    }),
    shader(plume),
    y,
    b.centerZ
  );
  air.uCoreColor.value.setHex(0xe2fff8);
  air.uHaloColor.value.setHex(0x57bd9e);
  dot.uCoreColor.value.setHex(0x83d3b2);
  let phase = 0;
  return {
    update(elapsed, mode, power, dt, pm25 = 12) {
      const boost = mode === 'boost';
      if (Number.isFinite(dt) && dt > 0) phase += dt * (boost ? 1.85 : 1);
      const breath = 0.88 + 0.12 * Math.sin(phase * 1.78);
      // Same boundary as the smart control panel’s 优 grade.
      const caution = pm25 > 35;
      ring.uTime.value = dot.uTime.value = elapsed;
      ring.uCoreColor.value.setHex(caution ? 0xd59042 : 0x22bb85);
      ring.uHaloColor.value.setHex(caution ? 0x9b602b : 0x0b9468);
      dot.uHaloColor.value.copy(ring.uHaloColor.value);
      ring.uOpacity.value = power * breath * 0.83;
      dot.uOpacity.value = power * breath * 0.44;
      air.uTime.value = phase;
      air.uOpacity.value = power * (boost ? 1.35 : 1);
    },
  };
}

/** Mount after the hardware pose is resolved. Hardware and hit areas stay available when off. */
export function mountRoomAirflow(
  room: AirflowRoom,
  resources: Resources,
  outlet: ReturnType<typeof unitOutlet>,
  hostWallId?: string
) {
  const group = room.host;
  const airflowGroup = new THREE.Group();
  const drive = climateController(airflowGroup, buildAirflow(airflowGroup, resources, outlet, room));
  group.add(airflowGroup);
  group.visible = false;
  return {
    group,
    airflowGroup,
    update(
      show: boolean,
      on: boolean,
      mode: string,
      elapsed: number,
      dt: number,
      first: boolean,
      cut: Set<string>
    ) {
      group.visible = show && !(hostWallId && cut.has(hostWallId));
      drive(group.visible && on, mode, dt, elapsed, first || !group.visible);
    },
  };
}
