import * as THREE from 'three';
import { clamp, disposeObjectGeometries, mm } from '../core/geometryUtils';
import type { AssetBuildContext, AssetDefinition } from '../core/types';
import { buildEntryDoorWithSmartLockAssembly } from '../core/wallBuilder';
import { buildApplianceFallback, createFallbackHelpers, defineAsset, type SizeTuple } from './parametricPlaceholder';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { industrialParts, type Profile } from './industrialParts';

function buildWallSwitch(ctx: AssetBuildContext, gangs: 1 | 2 | 3 | 4): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  const { box, complete } = industrialParts(ctx);
  const cols = gangs === 4 ? 2 : gangs, rows = gangs === 4 ? 2 : 1;
  const pitchX = w * 0.9 / cols, pitchY = h * 0.9 / rows;
  const gap = Math.min(w, h) * 0.009;
  box(w * 0.95, h * 0.95, d * 0.35, 0, 0, d * 0.175, 'titanium', 1.5);
  box(w, h, d * 0.53, 0, 0, d * 0.52, 'champagne', 1.6);
  box(w * 0.974, h * 0.974, d * 0.43, 0, 0, d * 0.61, 'porcelain', 1.35);
  box(w * 0.913, h * 0.913, d * 0.09, 0, 0, d * 0.81, 'titanium', 0.3);
  for (let i = 0; i < gangs; i++) {
    const x = (i % cols - (cols - 1) / 2) * pitchX;
    const y = ((rows - 1) / 2 - Math.floor(i / cols)) * pitchY;
    box(pitchX - gap, pitchY - gap, d * 0.25, x, y, d * 0.865, 'porcelain', 0.78);
    const led = pitchX * 0.15;
    box(led + 0.5, 0.98, 0.24, x, y - pitchY * 0.30, d * 0.99, 'titanium', 0.12);
    box(led, 0.56, 0.2, x, y - pitchY * 0.30, d * 0.99 + 0.12, 'pilot', 0.1);
  }
  return complete();
}

function buildWallSocket(
  ctx: AssetBuildContext,
  kind: 'five_pin' | 'bedside' | 'counter' | 'splash' | 'ac_16a' | 'usb' | 'double_panel'
): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  const { box, complete } = industrialParts(ctx);
  const dual = kind === 'bedside' || kind === 'double_panel';
  const hood = kind === 'splash';
  const face = d * (hood ? 0.48 : 0.98);
  const pitch = w / (dual ? 2 : 1);
  box(w, h, face * 0.86, 0, 0, face * 0.43, 'champagne', 2.6);
  for (let i = 0; i < (dual ? 2 : 1); i++) {
    const x = dual ? (i - 0.5) * pitch : 0;
    box(pitch * 0.96, h * 0.94, face * 0.16, x, 0, face * 0.92, 'porcelain', 1.6);
    if (kind === 'bedside' && i === 0) {
      box(pitch * 0.2, 1.2, 0.4, x, -h * 0.28, face, 'pilot');
      continue;
    }
    const offset = kind === 'counter' ? -pitch * 0.125 : 0;
    const large = kind === 'ac_16a';
    const scale = Math.min(h, pitch) * (large ? 1.25 : 1);
    const plugY = large ? 0 : kind === 'usb' ? -h * 0.04 : -h * 0.13;
    function pin(px: number, py: number, angle = 0) {
      box(scale * 0.033, scale * 0.107, 0.55, x + offset + px * scale, py, face, 'slot', 0.23).rotation.z = angle;
    }
    pin(0, plugY + scale * 0.10);
    for (const s of [-1, 1]) {
      pin(s * 0.139, plugY - scale * 0.10, s * 0.52);
      if (!large) pin(s * 0.082, h * (kind === 'usb' ? 0.29 : 0.21));
      if (kind === 'usb') {
        box(w * 0.16, h * 0.056, 0.65, s * w * 0.14, -h * 0.33, face, 'slot', 0.3);
      }
    }
  }
  if (hood) {
    box(w * 0.96, h * 0.94, d - face, 0, 0, (d + face) / 2, 'glass', 6);
    box(w * 0.88, 6, d * 0.36, 0, h * 0.43, face * 1.42, 'champagne', 2);
  } else if (kind === 'counter') {
    box(w * 0.21, h * 0.75, 1.4, w * 0.31, 0, face, 'pearl', 0.65);
  }
  return complete();
}

function buildSmartScreen(ctx: AssetBuildContext, variant: '10in' | '4in' | 'thermostat'): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  const parts = industrialParts(ctx);
  const { box, disc, complete } = parts;
  const r = variant === '10in' ? 5 : 3;
  box(w * 0.94, h * 0.94, d * 0.5, 0, 0, d * 0.25, 'titanium', r);
  box(w, h, d * 0.64, 0, 0, d * 0.62, 'champagne', r);
  box(w - 1.8, h - 1.8, d * 0.42, 0, 0, d * 0.76, 'pearl', r * 0.6);
  box(w - 3.5, h - 3.5, d * 0.39, 0, 0, d * 0.805, 'display', r * 0.45);
  parts.readout(w * 0.924, h * 0.9, 0, d, variant === 'thermostat' ? 'thermostat' : 'standby');
  if (parts.studio && variant !== 'thermostat') {
    for (let i = -2; i <= 2; i++) {
      disc(0.41, 0.24, i * 3.2, h * 0.466, d, 'slot').rotation.x = Math.PI / 2;
    }
  }
  return complete();
}

function buildEnclosure(ctx: AssetBuildContext, isPowerBox: boolean): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  const { box, complete } = industrialParts(ctx);
  box(w, h, d * 0.82, 0, h / 2, d * 0.41, 'metal', 4);
  box(w - 14, h - 14, d * 0.1, 0, h / 2, d * 0.84, 'deviceAccent', 1);
  box(w - 18, h - 18, d * 0.14, 0, h / 2, d * 0.91, 'sanitaryCeramic', 2);
  box(isPowerBox ? 16 : 36, isPowerBox ? 48 : 12, d * 0.04, isPowerBox ? w * 0.36 : 0, h * 0.5, d * 0.98, 'applianceGunmetal', 1);
  for (const s of [-1, 1]) {
    if (isPowerBox) box(6, h * 0.12, 3, -w * 0.5 + 8, h * (0.5 + s * 0.28), d * 0.94, 'metal', 1);
    else for (let i = -2; i <= 2; i++) box(w * 0.5, 3, 0.8, 0, h * (0.5 + s * 0.29) + i * 9, d * 0.98, 'deviceAccent', 0.35);
  }
  return complete();
}

function buildLightFixture(
  ctx: AssetBuildContext,
  kind: 'ceiling' | 'panel' | 'downlight' | 'spotlight' | 'track' | 'wall' | 'strip' | 'pendant'
): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  const { box, turn, disc, studio, complete } = industrialParts(ctx);
  // Only the ceiling and pendant use the scene compiler’s room-driven diffuser.
  const diffuser = studio ? 'lightingDiffuser' : 'mep';
  function reflector(r: number, top: number, length: number, x: number) {
    const lip = top - length;
    const recess = Math.min(r * 0.44, length * 0.64);
    const seat = lip + recess;
    // The cutaway looks down on the mounting plate. Close the back with a
    // porcelain cap, with the same narrow rolled edge as the visible lip.
    turn([[r * 0.8, lip], [r * 0.964, lip], [r, lip + 0.7], [r, top - 1.2],
      [r * 0.97, top], [0, top]], 'porcelain', x);
    turn([[r * 0.766, lip + 0.45], [r * 0.79, lip - 0.12], [r * 0.853, lip - 0.12],
      [r * 0.867, lip + 0.35]], 'champagne', x);
    turn([[r * 0.42, seat], [r * 0.54, lip + recess * 0.86],
      [r * 0.66, lip + recess * 0.54], [r * 0.78, lip + 0.24]], 'reflector', x);
    turn([[0, seat - 0.9], [r * 0.34, seat - 0.66], [r * 0.46, seat - 0.22]], 'opal', x);
    if (studio) {
      for (const f of [0.18, 0.3]) {
        const radius = r * (0.78 - f * 0.22);
        const y = lip + recess * f;
        turn([[radius, y + 0.48], [radius - 0.34, y], [radius + 0.68, y]], 'champagne', x);
      }
    }
  }
  switch (kind) {
    case 'ceiling': {
      const r = Math.min(w, d) * 0.5;
      disc(r * 0.84, h * 0.27, 0, -h * 0.135, 0, 'applianceGunmetal');
      turn([[0, -h], [r * 0.8, -h * 0.95], [r * 0.92, -h * 0.85], [r * 0.98, -h * 0.59], [r * 0.98, -h * 0.28]], diffuser);
      disc(r, h * 0.17, 0, -h * 0.31, 0, 'metal');
      break;
    }
    case 'panel':
      box(w, h * 0.87, d, 0, -h * 0.435, 0, 'porcelain', 2.8);
      box(w - 9, h * 0.22, d - 9, 0, -h * 0.81, 0, 'champagne', 1);
      box(w - 14, h * 0.18, d - 14, 0, -h * 0.91, 0, 'opal', 1);
      break;
    case 'downlight':
    case 'spotlight': {
      const r = Math.min(w, d) * 0.5;
      const spot = kind === 'spotlight';
      const collar = h * (spot ? 0.26 : 0.12);
      disc(r * 0.86, collar, 0, -collar / 2, 0, 'pearl');
      disc(r * 0.94, collar * 0.28, 0, -collar * 0.88, 0, 'champagne');
      reflector(r, -collar, h - collar, 0);
      break;
    }
    case 'track':
      box(w, h * 0.22, d, 0, -h * 0.11, 0, 'porcelain', 2);
      box(w * 0.99, h * 0.08, d * 0.68, 0, -h * 0.21, 0, 'titanium', 1);
      for (const x of [-w * 0.26, w * 0.26]) {
        disc(d * 0.26, h * 0.18, x, -h * 0.31, 0, 'champagne');
        reflector(d * 0.44, -h * 0.38, h * 0.62, x);
      }
      break;
    case 'wall':
      box(w * 0.78, h * 0.8, d * 0.32, 0, 0, d * 0.16, 'pearl', 4);
      box(w, h, d * 0.72, 0, 0, d * 0.64, 'porcelain', 8);
      for (const side of [-1, 1]) {
        box(w * 0.82, h * 0.02, d * 0.35, 0, side * h * 0.49, d * 0.61, 'titanium');
        box(w * 0.76, h * 0.025, d * 0.27, 0, side * h * 0.49, d * 0.61, 'opal');
      }
      break;
    case 'pendant':
      box(w * 0.44, h * 0.04, d * 0.53, 0, -h * 0.02, 0, 'applianceGunmetal', 5);
      for (const side of [-1, 1]) disc(2.2, h * 0.91, side * w * 0.19, -h * 0.49, 0, 'metal');
      box(w, h * 0.072, d, 0, -h * 0.96, 0, 'lightingMetal', 7);
      box(w - 16, h * 0.02, d * 0.76, 0, -h * 0.99, 0, diffuser, 4);
      break;
    case 'strip': {
      const channel = box(w, h * 0.67, d, 0, -h * 0.335, 0, 'metal', 1.5);
      channel.userData.isEmbeddedLightHousing = true;
      const lens = box(w, h * 0.37, d * 0.72, 0, -h * 0.815, 0, 'lightingDiffuser', 1.3);
      lens.userData.isLightStripDiffuser = true;
      lens.userData.isDynamicPart = true;
      break;
    }
  }
  return complete();
}

function buildSmartHardware(
  ctx: AssetBuildContext,
  kind: 'gateway' | 'speaker' | 'router' | 'ceiling_ap' | 'ap_panel' | 'network_panel' | 'thermostat'
): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  if (kind === 'thermostat') return buildSmartScreen(ctx, 'thermostat');
  if (kind === 'gateway' || kind === 'router' || kind === 'ceiling_ap' || kind === 'ap_panel') {
    return buildNetworkHardware(ctx, kind);
  }
  const { box, turn, disc, studio, complete } = industrialParts(ctx);
  const r = Math.min(w, d) / 2;
  switch (kind) {
    case 'speaker':
      disc(r * 0.81, h * 0.07, 0, h * 0.035, 0, 'deviceAccent');
      turn([[0, h * 0.04], [0.86 * r, h * 0.04], [0.97 * r, h * 0.06], [r, h * 0.08],
        [r, h * 0.138], [0.98 * r, h * 0.15], [0, h * 0.15]], 'lightingMetal');
      turn([[0.95 * r, h * 0.15], [r, h * 0.17], [r, h * 0.24], [r * 0.97, h * 0.79],
        [r * 0.95, h * 0.9], [r * 0.90, h * 0.95], [r * 0.82, h * 0.97]], 'sofaFabric');
      disc(r * 0.85, h * 0.028, 0, h * 0.972, 0, 'lightingMetal');
      disc(r * 0.815, h * 0.022, 0, h * 0.989, 0, 'deviceAccent');
      if (studio) {
        for (const side of [-1, 1]) box(5, 0.2, 0.6, side * r * 0.47, h, 0, 'metal');
        box(0.6, 0.2, 5, r * 0.47, h, 0, 'metal');
        disc(2, 0.2, 0, h, 0, 'metal');
      }
      break;
    case 'network_panel': {
      box(w, h, d * 0.79, 0, 0, d * 0.395, 'champagne', 3);
      box(w - 2.4, h - 2.4, d * 0.55, 0, 0, d * 0.725, 'porcelain', 2.4);
      for (const side of [-1, 1]) {
        const x = side * w * 0.15, y = 0;
        box(w * 0.22, h * 0.19, 0.5, x, y, d, 'titanium', 0.24);
        box(w * 0.16, h * 0.12, 0.6, x, y, d, 'slot');
        box(w * 0.07, h * 0.06, 0.6, x, y - h * 0.06, d, 'slot');
        if (studio) for (let i = 0; i < 8; i++) {
          box(w * 0.007, h * 0.037, 0.24, x + (i - 3.5) * w * 0.016, y + h * 0.032, d + 0.24, 'champagne');
        }
      }
      break;
    }
  }
  return complete();
}

type Tooling = ReturnType<typeof industrialParts>;

// #551 network hardware. Every part uses an architectural hardware finish, so a
// room instance still batches into the single atlas surface (one draw call).
type Trim = 'porcelain' | 'pearl' | 'champagne' | 'titanium' | 'opal' | 'slot' | 'pilot' | 'iris'
  | 'applianceGunmetal' | 'deviceAccent';
const sharedHouseFinish = (role: Trim) => role === 'applianceGunmetal' || role === 'deviceAccent';

/** Replace a placeholder part with a custom geometry authored in millimetres.
 * Room views copy the placeholder's single atlas texel onto every vertex. */
function sculpt(t: Tooling, geo: THREE.BufferGeometry, role: Trim, x = 0, y = 0, z = 0) {
  const mesh = t.box(1, 1, 1, x, y, z, role);
  const texel = mesh.geometry.getAttribute('uv');
  geo.scale(0.001, 0.001, 0.001);
  if (!t.studio && !sharedHouseFinish(role)) {
    const uv = geo.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, texel.getX(0), texel.getY(0));
  }
  mesh.geometry.dispose();
  mesh.geometry = geo;
  return mesh;
}

/** Finely turned shell. Room views use `segments`, the turntable twice as many. */
function lathe(t: Tooling, profile: Profile, role: Trim, segments: number, x = 0, y = 0, z = 0) {
  const points = profile.map(([r, py]) => new THREE.Vector2(r, py));
  return sculpt(t, new THREE.LatheGeometry(points, t.studio ? segments * 2 : segments), role, x, y, z);
}

/** Extrude an elevation outline along +Z with rounded (bevelled) edges and smooth normals. */
function extrude(t: Tooling, shape: THREE.Shape, depth: number, bevel: number, role: Trim, x = 0, y = 0, z = 0) {
  const raw = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(depth - bevel * 2, 0.1),
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: t.studio ? 5 : 2,
    curveSegments: t.studio ? 20 : 8,
  });
  raw.translate(0, 0, bevel);
  // Crease before scaling: the helper hashes vertices at 0.01 unit resolution.
  const geo = toCreasedNormals(raw, Math.PI / 3.2);
  if (geo !== raw) raw.dispose();
  return sculpt(t, geo, role, x, y, z);
}

function roundedOutline(halfBottom: number, halfTop: number, y0: number, y1: number, r: number) {
  const s = new THREE.Shape();
  s.moveTo(-halfBottom + r, y0);
  s.lineTo(halfBottom - r, y0);
  s.quadraticCurveTo(halfBottom, y0, halfBottom + (halfTop - halfBottom) * (r / (y1 - y0)), y0 + r);
  s.lineTo(halfTop - (halfTop - halfBottom) * (r / (y1 - y0)), y1 - r);
  s.quadraticCurveTo(halfTop, y1, halfTop - r, y1);
  s.lineTo(-halfTop + r, y1);
  s.quadraticCurveTo(-halfTop, y1, -halfTop + (halfTop - halfBottom) * (r / (y1 - y0)), y1 - r);
  s.lineTo(-halfBottom - (halfTop - halfBottom) * (r / (y1 - y0)), y0 + r);
  s.quadraticCurveTo(-halfBottom, y0, -halfBottom + r, y0);
  return s;
}

/** A turned part whose local +Y (the profile height) faces the room along +Z. */
function faceLathe(t: Tooling, profile: Profile, role: Trim, segments: number, x: number, y: number, z: number) {
  lathe(t, profile, role, segments, x, y, z).rotation.x = Math.PI / 2;
}

// Ceiling AP: a softly domed porcelain saucer floats below a recessed brushed
// titanium mount. The light ring groove matches the Wi-Fi LED overlay radius.
function ceilingAccessPoint(t: Tooling, w: number, d: number, h: number) {
  const r = Math.min(w, d) / 2;
  // Authored for the 256 × 44 mm default; [radius, depth below ceiling].
  const p = (pts: Array<[number, number]>): Profile => pts.map(([k, v]) => [r * k / 128, -h * v / 44]);
  lathe(t, p([[0, 9.6], [86, 9.6], [86.8, 9], [86.8, 0.8], [86, 0], [0, 0]]), 'titanium', 40);
  lathe(t, p([[0, 43.94], [20, 43.9], [30, 43.78], [33.8, 43.58], [34.6, 43.34]]), 'pearl', 40);
  lathe(t, p([[34.6, 43.34], [35.3, 42.1], [36.6, 41.55]]), 'titanium', 40);
  lathe(t, p([[36.6, 41.55], [38.4, 41.42], [40.2, 41.55]]), 'opal', 48);
  lathe(t, p([[40.2, 41.55], [41.5, 42.1], [42.2, 43.2]]), 'titanium', 40);
  lathe(t, p([[42.2, 43.2], [44, 43.68], [56, 43.74], [70, 43.36], [86, 42.32], [100, 40.62],
    [111, 38.32], [119, 35.3], [124.3, 31.8], [127.2, 27.8], [128, 23.6], [127.8, 20.6]]), 'porcelain', 48);
  // Concealed micro vent slit, then a champagne hairline parting seam.
  lathe(t, p([[127.8, 20.6], [127, 20.3], [127, 19.3], [127.7, 19]]), 'slot', 48);
  lathe(t, p([[127.7, 19], [127.2, 17.6], [126.4, 17]]), 'porcelain', 48);
  lathe(t, p([[126.4, 17], [125.5, 16.6], [125.5, 15.9], [126, 15.5]]), 'champagne', 48);
  lathe(t, p([[126, 15.5], [124.4, 13.2], [121.4, 11.4], [116, 10.2], [106, 9.7], [88, 9.6], [86.8, 9.6]]), 'porcelain', 48);
  // Centre mark: a fine champagne ring and pin on the pearl badge.
  lathe(t, p([[0, 44], [1.5, 44]]), 'champagne', 16);
  lathe(t, p([[4.4, 44], [6.2, 44]]), 'champagne', 32);
}

// 86-type in-wall AP: frameless porcelain face over a brushed champagne mid frame,
// a hairline status slit, a micro perforated grille and recessed shielded RJ45 ports.
function panelAccessPoint(t: Tooling, w: number, d: number, h: number) {
  const { box, disc, studio } = t;
  const hole: Trim = studio ? 'deviceAccent' : 'slot';
  box(w * 0.92, h * 0.92, d * 0.24, 0, 0, d * 0.12, 'titanium', 2);
  box(w - 0.4, h - 0.4, d * 0.3, 0, 0, d * 0.36, 'champagne', 2.6);
  box(w, h, d * 0.52, 0, 0, d * 0.74, 'porcelain', 3.4);
  // Status slit aligned with the Wi-Fi LED overlay at 0.28 h.
  box(w * 0.16, 1.5, 0.3, 0, h * 0.28, d + 0.05, 'titanium', 0.3);
  box(w * 0.14, 0.56, 0.3, 0, h * 0.28, d + 0.12, 'pilot');
  if (studio) {
    // Micro perforated breathing grille.
    for (let row = 0; row < 4; row++) {
      for (let i = 0; i < 15; i++) {
        const x = (i - 7 + (row % 2) * 0.5) * 1.9;
        if (row % 2 && i === 14) continue;
        disc(0.42, 0.3, x, -h * 0.1 + (row - 1.5) * 1.65, d + 0.02, hole).rotation.x = Math.PI / 2;
      }
    }
  }
  for (const side of [-1, 1]) {
    const x = side * w * 0.115, y = -h * 0.335;
    box(15, 12.6, 0.5, x, y, d + 0.05, 'titanium', 0.8);
    box(13.2, 10.8, 0.5, x, y, d + 0.15, 'slot', 0.4);
    box(11.4, 8.2, 0.5, x, y + 0.7, d + 0.25, hole, 0.2);
    box(5.2, 2.4, 0.5, x, y - 4.2, d + 0.25, hole);
    for (let i = 0; i < 8; i++) box(0.45, 2.4, 0.3, x + (i - 3.5) * 1.2, y + 2.9, d + 0.38, 'champagne');
    box(1.4, 1, 0.3, x + 5.2, y - 4.4, d + 0.3, 'pilot');
  }
}

// AC router: a dark anodised titanium chassis tucked over a shadow plinth, a
// hairline champagne break and an arched porcelain cover. Four flat blade
// antennas pivot on metal damping hinges near the rear edge, where the Wi-Fi
// field originates. Room views add one shared gunmetal surface to the atlas.
function acRouter(t: Tooling, w: number, d: number, h: number) {
  const { box, disc, studio } = t;
  const y0 = -h / 2, dark: Trim = 'applianceGunmetal';
  box(w * 0.84, h * 0.04, d * 0.72, 0, y0 + h * 0.02, d / 2, dark, 3);
  const b = 3.5, cBot = y0 + h * 0.03, cTop = y0 + h * 0.235;
  extrude(t, roundedOutline(w * 0.47 - b, w / 2 - b, cBot + b, cTop - b, 6), d, b, dark);
  const slope = (w * 0.03) / (cTop - cBot - b * 2), flare = Math.atan(slope);
  if (studio) {
    // Lateral heat-sink grooves follow the flared chassis ends.
    for (const side of [-1, 1]) {
      for (let i = 0; i < 7; i++) {
        const y = cBot + 7 + i * (cTop - cBot - 14) / 6;
        const half = w * 0.47 + slope * (y - cBot - b);
        box(1.4, 1.1, d * 0.72, side * (half - 0.35), y, d / 2, 'deviceAccent').rotation.z = side * flare;
      }
    }
  }
  box(w * 0.955, h * 0.03, d * 0.9, 0, cTop + 2.4, d / 2, dark, 1.5);
  box(w * 0.966, 1.1, d * 0.94, 0, cTop + 5.1, d / 2, 'champagne', 0.5);
  // Arched cover: the crown rises a little above the edges at the centre.
  const b2 = 4, coverBot = cTop + 5.6, edge = coverBot + h * 0.082, crown = h * 0.028;
  const hw = w / 2 - b2, rc = 6, ye = edge - b2, hwArc = hw - rc * 1.4, yArc = ye + crown * 0.08;
  const cover = new THREE.Shape();
  cover.moveTo(-hw + rc, coverBot + b2);
  cover.lineTo(hw - rc, coverBot + b2);
  cover.quadraticCurveTo(hw, coverBot + b2, hw, coverBot + b2 + rc);
  cover.lineTo(hw, ye - rc);
  cover.quadraticCurveTo(hw, ye, hwArc, yArc);
  cover.quadraticCurveTo(0, yArc + crown * 2, -hwArc, yArc);
  cover.quadraticCurveTo(-hw, ye, -hw, ye - rc);
  cover.lineTo(-hw, coverBot + b2 + rc);
  cover.quadraticCurveTo(-hw, coverBot + b2, -hw + rc, coverBot + b2);
  extrude(t, cover, d, b2, 'porcelain');
  const topAt = (x: number) => yArc + crown * (1 - Math.min(1, (x / hwArc) ** 2)) + b2;
  if (studio) {
    // Fine top vents across the middle of the cover, following the arch.
    for (let i = -14; i <= 14; i++) {
      const x = i * w * 0.0215, tilt = Math.atan(-2 * crown * x / (hwArc * hwArc));
      box(1.1, 0.6, d * 0.34, x, topAt(x) - 0.12, d * 0.57, 'deviceAccent').rotation.z = tilt;
    }
  }
  // Restrained front indicator slit at h/3 below centre (Wi-Fi LED overlay).
  box(w * 0.262, 2.8, 0.6, 0, -h / 3, d + 0.1, 'titanium', 0.5);
  box(w * 0.238, 0.9, 0.5, 0, -h / 3, d + 0.3, 'pilot');
  // Flat blade antennas with a softly pointed tip.
  const z = d * 0.18;
  const blade = (len: number) => {
    const s = new THREE.Shape(), bw = 8.2, tw = 6.4, tip = 15;
    s.moveTo(-bw, 0);
    s.lineTo(bw, 0);
    s.lineTo(tw, len - tip);
    s.quadraticCurveTo(tw * 1.02, len - tip * 0.06, 0, len);
    s.quadraticCurveTo(-tw * 1.02, len - tip * 0.06, -tw, len - tip);
    s.lineTo(-bw, 0);
    return s;
  };
  for (const k of [-3, -1, 1, 3]) {
    const x = k * w * 0.13, top = topAt(x);
    box(28, 3, 15, x, top + 0.6, z, dark, 1.4);
    const hingeY = top + 6.4;
    disc(5.2, 22, x, hingeY, z, 'titanium').rotation.z = Math.PI / 2;
    for (const s of [-1, 1]) disc(5.5, 1.6, x + s * 11.8, hingeY, z, 'champagne').rotation.z = Math.PI / 2;
    const len = (h / 2 - 1.2 - hingeY) / Math.cos(0.1) - 1.4;
    const tilt = Math.min(0.1, Math.max(0, (z - 4.5) / len));
    const splay = -Math.sign(k) * (Math.abs(k) === 3 ? 0.055 : 0.018);
    const parts: Array<[THREE.Shape, number, number, Trim]> = [
      [blade(len), 2.8, 1.3, 'porcelain'],
      [roundedOutline(8.9, 8.7, 0, 17, 1.2), 4, 1.6, dark],
      [roundedOutline(9.05, 9, 17, 18.3, 0.5), 4.2, 1.6, 'champagne'],
    ];
    for (const [shape, depth, bevel, role] of parts) {
      const mesh = extrude(t, shape, depth, bevel, role, x, hingeY, z);
      mesh.geometry.translate(0, 0, -depth / 2000);
      mesh.rotation.set(-tilt, 0, splay);
    }
  }
}

// Wall gateway hub: rounded porcelain shell, champagne anodised mid frame, a soft
// recessed light ring, status pips and a USB-C service port under the frame.
function smartGateway(t: Tooling, w: number, d: number, h: number) {
  const { box, disc } = t;
  box(w * 0.88, h * 0.88, d * 0.16, 0, 0, d * 0.08, 'titanium', 4);
  box(w - 1, h - 1, d * 0.22, 0, 0, d * 0.24, 'champagne', 5);
  box(w, h, d * 0.68, 0, 0, d * 0.645, 'porcelain', 10);
  const face = d * 0.985, s = Math.min(w, h) / 120, y = h * 0.07;
  const ring = (pts: Array<[number, number]>): Profile => pts.map(([k, v]) => [k * s, v]);
  faceLathe(t, ring([[22.4, 0], [22, 0.42], [20.8, 0.42], [20.6, 0.2]]), 'titanium', 48, 0, y, face);
  faceLathe(t, ring([[20.6, 0.2], [17.4, 0.2]]), 'opal', 48, 0, y, face);
  faceLathe(t, ring([[17.4, 0.2], [17.2, 0.42], [16.2, 0.42], [15.9, 0.3]]), 'titanium', 48, 0, y, face);
  faceLathe(t, ring([[15.9, 0.3], [10, 0.44], [0, 0.48]]), 'pearl', 48, 0, y, face);
  faceLathe(t, ring([[2.4, 0.5], [1.6, 0.5]]), 'champagne', 24, 0, y, face);
  for (const k of [-1, 0, 1]) {
    disc(k ? 0.8 : 1.1, 0.3, k * 6 * s, -h * 0.25, face + 0.1, k ? 'titanium' : 'pilot').rotation.x = Math.PI / 2;
  }
  box(w * 0.14, 0.6, 0.3, 0, -h * 0.33, face + 0.05, 'champagne');
  if (t.studio) {
    // Service port and reset pin on the underside of the champagne frame.
    const yb = -h / 2 + 0.55;
    box(9, 0.5, 3, -w * 0.08, yb, d * 0.24, 'deviceAccent', 1.4);
    disc(0.8, 0.5, w * 0.06, yb, d * 0.24, 'deviceAccent');
  }
}

function buildNetworkHardware(ctx: AssetBuildContext, kind: 'gateway' | 'router' | 'ceiling_ap' | 'ap_panel'): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  const tooling = industrialParts(ctx);
  if (kind === 'ceiling_ap') ceilingAccessPoint(tooling, w, d, h);
  else if (kind === 'ap_panel') panelAccessPoint(tooling, w, d, h);
  else if (kind === 'router') acRouter(tooling, w, d, h);
  else smartGateway(tooling, w, d, h);
  return tooling.complete();
}

// A turned bezel, recessed iris and convex front element shared by both cameras.
// The lens faces local +Z, the same axis used by the scanning fan.
function objective({ disc, turn, studio }: Tooling, radius: number, y: number, z: number) {
  const forward = (mesh: THREE.Mesh) => { mesh.rotation.x = Math.PI / 2; };
  const r = radius;
  forward(turn([[r * 0.98, -r * 0.26], [r, 0], [r * 0.94, r * 0.11],
    [r * 0.84, r * 0.13], [r * 0.79, r * 0.08], [0, r * 0.08]], 'titanium', 0, y, z));
  forward(disc(r * 0.82, r * 0.06, 0, y, z + r * 0.105, 'champagne'));
  forward(turn([[r * 0.76, r * 0.13], [r * 0.69, r * 0.175],
    [r * 0.51, r * 0.19], [0, r * 0.19]], 'sapphire', 0, y, z));
  forward(turn([[r * 0.47, r * 0.19], [r * 0.34, r * 0.23],
    [r * 0.21, r * 0.25], [0, r * 0.26]], 'iris', 0, y, z));
  if (studio) {
    forward(turn([[r * 0.59, r * 0.184], [r * 0.58, r * 0.19],
      [r * 0.558, r * 0.19]], 'display', 0, y, z));
    forward(disc(r * 0.056, 0.15, -r * 0.21, y + r * 0.22, z + r * 0.244, 'opal'));
  }
}

function buildCamera(ctx: AssetBuildContext) {
  const { width, height, depth } = ctx.size;
  // Normalized camera GLB has a 140 × 117 mm shell and a single finish.
  // Keep the original mesh and its cache intact. Fit the rings in its
  // local coordinates so the lab and the installed model share one lens.
  const scale = Math.min(width / 140, depth / 140, height / 117);
  const body = industrialParts(ctx);
  body.disc(69, 17, 0, 50, 0, 'porcelain');
  body.turn([[0, -58], [18, -54], [33, -42], [44, -17], [44, 4],
    [53, 19], [55, 39], [0, 39]], 'pearl');
  function hardware(parts: Tooling) {
    parts.disc(70.1, 2.4, 0, 44, 0, 'champagne');
    parts.disc(56.5, 4.2, 0, 37, 0, 'titanium');
    for (const s of [-1, 1]) {
      parts.disc(10, 5, s * 44, -14, 0, 'champagne').rotation.z = Math.PI / 2;
      parts.disc(7, 6, s * 44, -14, 0, 'pearl').rotation.z = Math.PI / 2;
    }
    objective(parts, 27, -14, 44);
    parts.disc(1.6, 2, 0, 27, 54, 'pilot').rotation.x = Math.PI / 2;
    const result = parts.complete();
    result.scale.setScalar(scale);
    return result;
  }
  const fallback = hardware(body);
  // 吸顶倒装锚点在 y=0（pivotY='top'），程序化占位向下垂挂至 -height
  fallback.position.y = -mm(height) * 0.5;
  // Both the house and the turntable replace the procedural child with the
  // loaded GLB synchronously. Listen only for that replacement on this host.
  const mounted = () => {
    fallback.removeEventListener('added', mounted);
    const host = fallback.parent!;
    const onSwap = ({ child }: { child: THREE.Object3D }) => {
      host.removeEventListener('childadded', onSwap);
      if (!child.userData.isGlbAsset || child.userData.glbMaterialMode === 'preserve' || !child.userData.glbUrl?.endsWith('/smart_camera.glb')) return;
      const shell = new THREE.MeshStandardMaterial({ color: 0xeeeae2, metalness: 0.08, roughness: 0.41 });
      child.traverse((node) => {
        if (node instanceof THREE.Mesh) node.material = shell;
      });
      const trim = hardware(industrialParts(ctx));
      trim.name = 'camera_optics';
      trim.position.y = -mm(height) * 0.5;
      child.add(trim);
      child.userData.ownedMaterials.push(shell, ...(trim.userData.ownedMaterials ?? []));
      child.userData.ownedTextures = [...(child.userData.ownedTextures ?? []), ...(trim.userData.ownedTextures ?? [])];
      // GLB teardown skips cached geometries. Only this instance owns the trim.
      shell.addEventListener('dispose', () => disposeObjectGeometries(trim));
    };
    const onRemoved = () => {
      fallback.removeEventListener('removed', onRemoved);
      host.addEventListener('childadded', onSwap);
      queueMicrotask(() => host.removeEventListener('childadded', onSwap));
    };
    fallback.addEventListener('removed', onRemoved);
  };
  fallback.addEventListener('added', mounted);
  return fallback;
}

function buildSensorOrNode(
  ctx: AssetBuildContext,
  kind: 'doorbell' | 'ceiling_disc' | 'smoke' | 'floor_puck' | 'wall_tile' | 'contact'
): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  const parts = industrialParts(ctx);
  const { box, turn, disc, studio, complete } = parts;
  const r = Math.min(w, d) / 2;
  switch (kind) {
    case 'doorbell':
      box(w, h, d * 0.7, 0, 0, d * 0.35, 'champagne', 7);
      box(w - 1.8, h - 1.8, d * 0.63, 0, 0, d * 0.535, 'porcelain', 6);
      objective(parts, Math.min(w * 0.294, d * 0.58), h * 0.2, d * 0.862);
      disc(w * 0.3, d * 0.13, 0, -h * 0.22, d * 0.91, 'champagne').rotation.x = Math.PI / 2;
      disc(w * 0.267, d * 0.09, 0, -h * 0.22, d * 0.94, 'pilot').rotation.x = Math.PI / 2;
      disc(w * 0.243, d * 0.09, 0, -h * 0.22, d * 0.955, 'pearl').rotation.x = Math.PI / 2;
      if (studio) for (let i = -3; i <= 3; i++) {
        disc(0.5, 0.3, i * 2.5, -h * 0.018, d * 0.85, 'slot').rotation.x = Math.PI / 2;
      }
      break;
    case 'smoke':
    case 'ceiling_disc':
    case 'floor_puck': {
      const floor = kind === 'floor_puck', smoke = kind === 'smoke';
      const height = floor ? h : -h;
      const profile: Profile = [[0, height], [r * 0.53, height], [r * 0.76, height * 0.97],
        [r * 0.9, height * 0.88], [r * 0.96, height * 0.73], [r, height * 0.38],
        [r * 0.96, height * 0.22], [0, height * 0.22]];
      turn(floor ? profile.reverse() : profile, 'porcelain');
      disc(r * 0.969, h * 0.068, 0, height * 0.213, 0, 'champagne');
      disc(r * 0.92, h * 0.2, 0, height * 0.1, 0, 'pearl');
      const bezel = r * (smoke ? 0.28 : 0.43);
      disc(bezel, h * 0.047, 0, height * 0.984, 0, 'champagne');
      if (smoke || floor) {
        disc(bezel * 0.92, h * 0.06, 0, height * 0.986, 0, 'pearl');
      } else {
        turn([[0, -h * 1.085], [bezel * 0.42, -h * 1.073], [bezel * 0.78, -h * 1.046],
          [bezel * 0.94, -h * 1.005]], 'opal');
      }
      disc(0.86, 0.9, 0, height * 0.977, r * 0.68, 'pilot');
      if (smoke && studio) {
        for (let i = 0; i < 48; i++) {
          const a = Math.PI * 2 * i / 48;
          box(1.68, 1.6, r * 0.21, Math.sin(a) * r * 0.51, height * 0.987, Math.cos(a) * r * 0.51, 'slot', 0.65).rotation.y = a;
        }
      } else if (floor) {
        for (const side of [-1, 1]) disc(2.5, h * 0.06, side * r * 0.59, h * 0.035, 0, 'champagne');
      }
      break;
    }
    case 'contact':
      for (const side of [-1, 1]) {
        const width = w * (side < 0 ? 0.62 : 0.32), x = side * (w - width) / 2;
        box(width - 0.7, h - 0.7, d * 0.37, x, 0, d * 0.185, 'champagne', 2.1);
        box(width, h, d * 0.79, x, 0, d * 0.605, 'porcelain', 4);
        box(w * 0.066, h * 0.04, 0.22, w * (0.15 + side * 0.11), 0, d, 'titanium');
      }
      disc(0.77, 0.2, -w * 0.21, 0, d, 'pilot').rotation.x = Math.PI / 2;
      break;
    case 'wall_tile':
      box(w - 1, h - 1, d * 0.44, 0, 0, d * 0.22, 'champagne', 3);
      box(w, h, d * 0.75, 0, 0, d * 0.575, 'porcelain', 6);
      box(w * 0.764, h * 0.602, d * 0.14, 0, h * 0.04, d * 0.93, 'titanium', 1);
      box(w * 0.74, h * 0.58, d * 0.14, 0, h * 0.04, d * 0.936, 'pearl', 0.8);
      parts.readout(w * 0.732, h * 0.572, h * 0.04, d * 1.006, 'climate');
      for (let i = -2; i <= 2; i++) box(w * 0.035, 0.62, 0.3, i * w * 0.07, -h * 0.35, d * 0.95, i ? 'titanium' : 'pilot', 0.14);
      break;
  }
  return complete();
}

function buildCurtainMotor(ctx: AssetBuildContext) {
  const { width: w, depth: d, height: h } = ctx.size;
  const { box, disc, complete } = industrialParts(ctx);
  box(w, 18, d, 0, -9, 0, 'porcelain', 3);
  for (const side of [-1, 1]) {
    box(w * 0.98, 16, d * 0.33, 0, -24, side * d * 0.24, 'pearl', 3);
    box(w * 0.93, 2, d * 0.13, 0, -32, side * d * 0.24, 'titanium');
  }
  const motorX = w * 0.30;
  const r = Math.min(21, d * 0.40);
  box(2.2 * r, 32, 2.2 * r, motorX, -34, 0, 'pearl', 4);
  disc(r, h - 52, motorX, -46 - (h - 52) * 0.5, 0, 'porcelain');
  disc(r * 0.94, 7, motorX, -h + 3.5, 0, 'champagne');
  return complete();
}

function buildCompactSmartDoorLock(ctx: AssetBuildContext): THREE.Group {
  if (ctx.params?.eeveeBoundToEntryDoor === true) {
    const proxy = new THREE.Group();
    proxy.name = 'smart_door_lock_entry_proxy';
    proxy.userData.boundToEntryDoor = true;
    return proxy;
  }
  const { width: w, depth: d, height: h } = ctx.size;
  const { box, disc, complete } = industrialParts(ctx);
  // pivotY = 'center', pivotZ = 'back' -> 几何严格位于 z ∈ [0, d]（贴合门套/墙内面朝室侧伸出，绝不穿背墙）
  const plateD = Math.max(6, d * 0.22);
  const fasciaD = Math.max(8, d * 0.34);
  const handleD = Math.max(8, d * 0.28);
  // 香槟金阳极外框背板
  box(w, h, plateD, 0, 0, plateD * 0.5, 'champagne', 4);
  // 曜石深灰玻璃前面板
  box(Math.max(24, w - 6), Math.max(120, h - 6), fasciaD, 0, 0, plateD + fasciaD * 0.42, 'slot', 3.5);
  // 顶部生物识别指纹/人脸识别光环
  const faceZ = plateD + fasciaD * 0.92;
  const ringR = Math.min(w * 0.24, 17);
  const ringY = h * 0.31;
  disc(ringR, 2.2, 0, ringY, faceZ + 1.1, 'champagne').rotation.x = Math.PI / 2;
  disc(ringR * 0.84, 1.4, 0, ringY, faceZ + 1.9, 'pilot').rotation.x = Math.PI / 2;
  disc(ringR * 0.64, 1.4, 0, ringY, faceZ + 2.4, 'slot').rotation.x = Math.PI / 2;
  // 推拉把手连接桥 + 竖向香槟金推拉执手
  const gripY = -h * 0.1;
  const gripH = h * 0.46;
  const gripW = Math.max(18, w * 0.36);
  const bridgeD = Math.max(8, d - faceZ - handleD);
  for (const by of [gripY + gripH * 0.34, gripY - gripH * 0.34]) {
    box(gripW * 0.78, 12, bridgeD, 0, by, faceZ + bridgeD * 0.5, 'titanium', 2);
  }
  box(gripW, gripH, handleD, 0, gripY, faceZ + bridgeD + handleD * 0.5, 'champagne', 4);
  // 底部密码区微光提示条
  box(w * 0.26, 2.4, 1.2, 0, -h * 0.4, faceZ + 0.6, 'pilot');
  return complete();
}

function buildEntryLock(ctx: AssetBuildContext) {
  const { size, materials, showEdges } = ctx;
  const door = buildEntryDoorWithSmartLockAssembly({
    widthMm: size.width, heightMm: size.height, frameDepthMm: size.depth,
    casingDepthMm: Math.min(68, Math.max(46, size.depth - 22)), centerClosedLeafOnZ: true,
    zCenterMm: 0, hingeAt: 'start', swingSide: 'right', openAngleDeg: 0, targetOpenAngleDeg: 72,
    showEdges: showEdges !== false, materials,
  });
  const lock = door.getObjectByName('smart_lock_body');
  if (lock && ctx.params?.assetLabDetail) {
    const { box, disc, complete } = industrialParts(ctx);
    for (const side of [-1, 1]) {
      const faceZ = side > 0 ? 0 : -40;
      box(56, 79, 2, 0, 121, faceZ + side * 11, 'deviceAccent', 1);
      disc(7.5, 1, 0, 122, faceZ + side * 15.4, 'deviceAccent').rotation.x = Math.PI / 2;
      box(23, 175, 9, 0, -34, faceZ + side * 20, 'lightingMetal', 4);
      box(15, 142, 0.5, 0, -34, faceZ + side * 25, 'deviceAccent', 0.2);
    }
    const inlay = complete();
    lock.add(inlay);
    door.userData.ownedMaterials = inlay.userData.ownedMaterials;
    door.userData.ownedTextures = inlay.userData.ownedTextures;
  }
  return door;
}

function buildEvChargerWallbox(ctx: AssetBuildContext): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  const g = new THREE.Group();
  g.name = 'ev_charger_wallbox_root';
  const hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  const clampedD = clamp(d, 90, 180);
  hlp.box(w * 0.88, h * 0.92, 18, 0, 0, 9, 'windowFrame', { edges: false, radiusMm: 6 });
  hlp.box(w, h, clampedD - 24, 0, 0, 18 + (clampedD - 24) * 0.5, 'applianceMist', { subtleEdges: true, radiusMm: 18 });
  hlp.box(w * 0.82, h * 0.84, 12, 0, 0, clampedD - 4, 'applianceGunmetal', { edges: false, radiusMm: 12 });

  const statusRingMaterial = new THREE.MeshStandardMaterial({
    color: 0x1e2430,
    emissive: 0x000000,
    emissiveIntensity: 0,
    roughness: 0.36,
    metalness: 0.18,
  });
  const statusRingMesh = new THREE.Mesh(
    new THREE.BoxGeometry(mm(16), mm(h * 0.46), mm(6)),
    statusRingMaterial
  );
  statusRingMesh.name = 'ev_charger_status_ring';
  statusRingMesh.position.set(0, mm(h * 0.06), mm(clampedD + 3));
  statusRingMesh.userData.isDynamicPart = true;
  g.add(statusRingMesh);

  hlp.box(44, 92, 56, w * 0.5 + 18, -h * 0.14, clampedD * 0.55, 'windowFrame', { edges: false, radiusMm: 8 });
  hlp.cyl(18, 15, 98, w * 0.5 + 22, -h * 0.18, clampedD * 0.65, 'sanitaryMetal', { rotX: 0.35, segs: 12, edges: false });

  g.userData.cableAnchorLocal = new THREE.Vector3(mm(w * 0.5 + 22), mm(-h * 0.28), mm(clampedD * 0.72));
  g.userData.statusRingMesh = statusRingMesh;
  g.userData.statusRingMaterial = statusRingMaterial;
  g.userData.ownedMaterials = [statusRingMaterial];
  return g;
}

const S86: [SizeTuple, SizeTuple, SizeTuple] = [[86, 9, 86], [70, 6, 70], [110, 36, 110]];
const S86_SLIM: [SizeTuple, SizeTuple, SizeTuple] = [[86, 10, 86], [70, 7, 70], [110, 34, 110]];

const mep = (
  id: string, nameZh: string, nameEn: string,
  sizes: [SizeTuple, SizeTuple, SizeTuple],
  tags: string[], description: string, build: AssetDefinition['build'],
  opts: Parameters<typeof defineAsset>[8] = {}
): AssetDefinition =>
  defineAsset(id, nameZh, nameEn, 'mep', sizes, tags, description, build, {
    mountType: 'wall', ignoreFloorCollision: true, ...opts,
  });

export const MEP_ASSETS: AssetDefinition[] = [
  mep('switch_single', '智能单开开关', '1-Gang Smart Switch', S86, ['智能开关', '智能单开', '单开', '86型单联开关', '开关', 'switch'],
    '标准86型单开智能开关面板，配微翘大跷板按键、柔光状态指示灯条与远程语音联动控制。', (ctx) => buildWallSwitch(ctx, 1),
    { defaultElevationKey: 'mep.switchHeight', defaultElevationMm: 1300 }),
  mep('switch_double', '智能双开开关', '2-Gang Smart Switch', S86, ['智能开关', '智能双开', '双开', '86型双联开关', '双联开关', 'switch'],
    '标准86型双开智能开关面板，配左右并排双跷板按键与独立状态指示灯条。', (ctx) => buildWallSwitch(ctx, 2),
    { defaultElevationKey: 'mep.switchHeight', defaultElevationMm: 1300 }),
  mep('socket_general', '86型普通五孔插座', '5-Pin Wall Socket', S86, ['插座', '五孔插座', '普通插座', '电源插座', 'socket'],
    '标准86型五孔墙面插座，含内凹面板与二三插孔结构。', (ctx) => buildWallSocket(ctx, 'five_pin'),
    { defaultElevationKey: 'mep.generalSocketHeight', defaultElevationMm: 300 }),
  mep('socket_bedside', '床头开关+五孔双联面板', 'Bedside Switch & Socket Combo', [[172, 10, 86], [140, 7, 70], [200, 36, 110]],
    ['床头插座', '床头开关', '双联面板', 'bedside socket'], '172mm横向双联床头面板，左侧照明开关+右侧五孔插座。',
    (ctx) => buildWallSocket(ctx, 'bedside'), { defaultElevationKey: 'mep.bedsideSocketHeight', defaultElevationMm: 680 }),
  mep('socket_counter', '台面带开关插座', 'Countertop Switched Socket', S86, ['台面插座', '带开关插座', '厨房插座', '书桌插座', 'counter socket'],
    '86型台面带独立开关五孔插座，适用于厨房备餐台与书桌上方。', (ctx) => buildWallSocket(ctx, 'counter'),
    { defaultElevationKey: 'mep.deskCounterSocketHeight', defaultElevationMm: 1150 }),
  mep('socket_splash', '厨卫防溅盒插座', 'Splashproof Wall Socket', [[106, 48, 110], [90, 36, 94], [130, 64, 136]],
    ['防溅盒', '防水插座', '厨卫插座', '浴室插座', 'splash socket'], '加厚上翻式防溅盒保护罩插座，专用于卫生间与厨房湿区。',
    (ctx) => buildWallSocket(ctx, 'splash'), { defaultElevationKey: 'mep.vanitySocketHeight', defaultElevationMm: 1150 }),
  mep('socket_ac', '16A空调专用插座', '16A AC Wall Socket', [[86, 12, 86], [70, 8, 70], [110, 40, 110]],
    ['空调插座', '16A插座', '大三孔插座', 'ac socket'], '16A 大电流三孔空调专用高位插座面板。',
    (ctx) => buildWallSocket(ctx, 'ac_16a'), { defaultElevationKey: 'mep.acWallSocketHeight', defaultElevationMm: 2100 }),
  mep('ac_wall_indoor', '壁挂式空调室内机', 'Wall-Mounted AC Indoor Unit', [[900, 220, 300], [740, 180, 250], [1200, 280, 360]],
    ['壁挂空调', '空调内机', '挂机空调', 'air conditioner', 'ac'], '极简流线斜面壁挂式空调室内机，含底部出风导风槽与机电饰条。',
    (ctx) => buildApplianceFallback(ctx, 'ac_wall_indoor'), { pivotY: 'bottom', defaultElevationKey: 'mep.acIndoorBottomHeight', defaultElevationMm: 2150 }),
  mep('distribution_box', '强电配电箱', 'Main Distribution Box', [[400, 45, 300], [300, 30, 220], [560, 70, 420]],
    ['强电箱', '配电箱', '电表箱', '断路器箱', 'distribution box'], '嵌入式强电配电箱面板，含外框法兰、倒角箱门与右侧锁扣。',
    (ctx) => buildEnclosure(ctx, true), { pivotY: 'bottom', defaultElevationKey: 'mep.distributionBoxBottomHeight', defaultElevationMm: 1600 }),
  mep('weak_current_box', '弱电多媒体信息箱', 'Weak Current / Network Box', [[360, 40, 260], [280, 28, 200], [480, 65, 360]],
    ['弱电箱', '信息箱', '光纤箱', '多媒体箱', 'weak current box'], '嵌入式弱电多媒体信息箱，含散热百叶门板与按扣锁。',
    (ctx) => buildEnclosure(ctx, false), { pivotY: 'bottom', defaultElevationKey: 'mep.weakCurrentBoxBottomHeight', defaultElevationMm: 350 }),
  mep('ceiling_light', '极简吸顶灯', 'Minimalist Ceiling Light', [[420, 420, 70], [240, 240, 40], [900, 900, 140]],
    ['吸顶灯', '主灯', '顶灯', '照明灯具', 'ceiling light'], '极简薄型圆形吸顶灯，紧贴吊顶顶面并向下垂落。',
    (ctx) => buildLightFixture(ctx, 'ceiling'), { mountType: 'ceiling' }),
  mep('pendant_light', '餐厅吊灯', 'Linear Dining Pendant Light', [[1100, 120, 780], [600, 80, 400], [1800, 240, 1200]],
    ['吊灯', '餐厅吊灯', '一字吊灯', '餐吊灯', 'pendant light'], '一字型极简餐厅吊灯，含吸顶底座、双细吊杆与下垂线性灯体。',
    (ctx) => buildLightFixture(ctx, 'pendant'), { mountType: 'ceiling' }),
  mep('switch_triple', '智能三开开关', '3-Gang Smart Switch', S86, ['智能开关', '智能三开', '三开', '86型三联开关', 'switch'],
    '标准86型三开智能开关面板，含三枚独立纤薄按键与三路智能状态指示灯条。', (ctx) => buildWallSwitch(ctx, 3),
    { defaultElevationKey: 'mep.switchHeight', defaultElevationMm: 1300 }),
  mep('switch_quad', '智能四开开关', '4-Gang Smart Switch', S86, ['智能开关', '智能四开', '四开', '86型四联开关', '场景开关', 'switch'],
    '标准86型四开智能情景开关面板，含 2×2 四键矩阵与四路智能背光指示。', (ctx) => buildWallSwitch(ctx, 4),
    { defaultElevationKey: 'mep.switchHeight', defaultElevationMm: 1300 }),
  mep('socket_usb', 'USB 智能插座面板', 'USB Smart Wall Socket', S86_SLIM, ['USB插座', '快充插座', 'Type-C'],
    '86型五孔+双USB快充墙面插座。', (ctx) => buildWallSocket(ctx, 'usb'),
    { defaultElevationKey: 'mep.socketHeight', defaultElevationMm: 350 }),
  mep('socket_double_panel', '146型双联插座', 'Dual-Gang Wall Socket', [[146, 10, 86], [120, 7, 70], [180, 34, 110]],
    ['双插', '双联插座', '146面板'], '146型双联五孔墙面电源插座。', (ctx) => buildWallSocket(ctx, 'double_panel'),
    { defaultElevationKey: 'mep.socketHeight', defaultElevationMm: 350 }),
  mep('smart_control_panel', '智能中控屏', 'Smart Wall Control Panel', [[220, 12, 110], [86, 8, 86], [280, 36, 210]],
    ['中控屏', '超级面板', '智能触控屏', 'touch-panel'], '金属倒角边框全面屏壁挂智能中控面板，内置微光UI视窗与语音麦克风开孔。',
    (ctx) => buildSmartScreen(ctx, '10in'), { defaultElevationMm: 1350 }),
  mep('smart_panel_10', '10寸智能中控屏', '10-Inch Smart Central Control Screen', [[256, 13, 172], [210, 9, 140], [320, 36, 220]],
    ['10寸中控屏', '智能中控屏', '全屋中控', '超级面板', 'touch-panel'], '10 寸横屏全屋智能中控终端，配 CNC 阳极金属窄边框、多卡片情景 UI 屏显与全向远场阵列麦克风。',
    (ctx) => buildSmartScreen(ctx, '10in'), { defaultElevationMm: 1400 }),
  mep('smart_panel_4', '4寸智能智慧屏', '4-Inch Smart Touch Panel', [[86, 10, 86], [76, 7, 76], [116, 32, 116]],
    ['4寸智慧屏', '智能智慧屏', '86中控屏', '触控屏', 'touch-panel'], '86 型 4 寸全贴合高清智慧屏，配倒角金属中框、快捷情景滑块与语音本地中枢交互。',
    (ctx) => buildSmartScreen(ctx, '4in'), { defaultElevationMm: 1350 }),
  mep('smart_gateway', '智能主机网关', 'Smart Home Zigbee/Matter Hub', [[120, 32, 120], [86, 20, 86], [180, 50, 180]],
    ['网关', '智能网关', '中枢', 'Matter', 'gateway'], '极简圆角方形多模智能网关主机，配阳极中框与柔和运行指示灯带。',
    (ctx) => buildSmartHardware(ctx, 'gateway'), { defaultElevationMm: 1250 }),
  mep('smart_speaker', '智能音箱', 'Smart Voice Speaker', [[112, 112, 168], [80, 80, 90], [180, 180, 280]],
    ['智能音箱', '语音音箱', 'speaker'], '柱状声学织物网智能语音音箱，带顶部环形交互光圈。',
    (ctx) => buildSmartHardware(ctx, 'speaker'), { mountType: 'surface', pivotY: 'bottom', pivotZ: 'center', defaultElevationMm: 820 }),
  mep('wifi_ac_router', 'AC 主路由', 'AC Core Router', [[280, 96, 196], [160, 48, 100], [340, 180, 240]],
    ['AC路由', '主路由器', 'Wi-Fi', 'ac-router'], '旗舰立式多天线全屋主路由主机，带深灰阳极底座、正面状态灯槽与四根高增益立式天线。',
    (ctx) => buildSmartHardware(ctx, 'router'), { defaultElevationMm: 500 }),
  mep('wifi_ceiling_ap', '吸顶 Wi-Fi AP', 'Ceiling Wi-Fi Access Point', [[256, 256, 44], [160, 160, 24], [320, 320, 64]],
    ['吸顶AP', 'Wi-Fi', '无线覆盖', 'ceiling-ap'], 'UniFi 极简流线飞碟吸顶 Wi-Fi AP，带钛灰安装背环、双层弧面机身与底部光学呼吸灯环。',
    (ctx) => buildSmartHardware(ctx, 'ceiling_ap'), { mountType: 'ceiling' }),
  mep('wifi_ap_panel', '86 面板 AP', 'In-Wall Wi-Fi AP Panel', [[108, 14, 108], [76, 9, 76], [132, 44, 132]],
    ['AP节点', '面板AP', '无线AP', 'ap-node'], '86型嵌入式墙面千兆面板 AP，含倒角外框、底部千兆网口槽与顶部光学状态灯条。',
    (ctx) => buildSmartHardware(ctx, 'ap_panel'), { defaultElevationKey: 'mep.socketHeight', defaultElevationMm: 1120 }),
  mep('network_panel', '千兆信息面板', 'Gigabit RJ45 Network Panel', [[86, 10, 86], [70, 7, 70], [110, 32, 110]],
    ['网络面板', 'RJ45', '网口', 'network-panel'], '86型双口超六类屏蔽网线信息插座面板。',
    (ctx) => buildSmartHardware(ctx, 'network_panel'), { defaultElevationKey: 'mep.socketHeight', defaultElevationMm: 350 }),
  mep('vrf_thermostat', '中央空调温控器', 'VRF Smart Thermostat', [[86, 11, 86], [70, 7, 70], [110, 30, 110]],
    ['VRF', '温控器', '中央空调面板', 'vrf-controller'], '雾银玻璃微光中央空调 VRF 温控面板。',
    (ctx) => buildSmartHardware(ctx, 'thermostat'), { defaultElevationMm: 1350 }),
  mep('panel_light_fixture', '嵌入式平板灯', 'Recessed LED Panel Light', [[600, 300, 14], [300, 300, 9], [1200, 600, 60]],
    ['面板灯', '平板灯', '铝扣板灯'], '超薄铝框厨卫集成吊顶平板照明灯。',
    (ctx) => buildLightFixture(ctx, 'panel'), { mountType: 'ceiling' }),
  mep('downlight_fixture', '防眩深杯筒灯', 'Anti-Glare Recessed Downlight', [[96, 96, 18], [65, 65, 12], [160, 160, 90]],
    ['筒灯', '防眩筒灯', '无主灯', 'downlight'], '无主灯嵌入式防眩光深杯筒灯，含铝合金面环与内杯光芯。',
    (ctx) => buildLightFixture(ctx, 'downlight'), { mountType: 'ceiling' }),
  mep('spotlight_fixture', '明装防眩射灯', 'Architectural Spotlight', [[96, 96, 54], [65, 65, 38], [150, 150, 150]],
    ['射灯', '重点照明', 'spotlight'], '建筑明装铝合金可调角筒射灯灯头。',
    (ctx) => buildLightFixture(ctx, 'spotlight'), { mountType: 'ceiling' }),
  mep('track_light_bar', '嵌入式磁吸轨道灯', 'Magnetic Track Light System', [[900, 56, 56], [400, 36, 38], [2000, 90, 120]],
    ['轨道灯', '磁吸轨道', '无主灯', 'track-light'], '超薄铝合金磁吸导轨配双可调聚光射灯模组。',
    (ctx) => buildLightFixture(ctx, 'track'), { mountType: 'ceiling' }),
  mep('wall_light_fixture', '建筑氛围壁灯', 'Architectural Wall Sconce', [[180, 75, 68], [90, 45, 45], [320, 140, 180]],
    ['壁灯', '床头壁灯', '走廊灯', 'wall-light'], '上下洗墙式极简金属壁灯。',
    (ctx) => buildLightFixture(ctx, 'wall'), { defaultElevationMm: 1850 }),
  mep('light_strip_bar', '线性暗藏灯带', 'Linear LED Strip Channel', [[760, 24, 18], [120, 14, 12], [12000, 50, 40]],
    ['灯带', '线性灯', '灯槽', 'light-strip'], '嵌入式铝合金线型灯槽与均光 PC 灯罩。',
    (ctx) => buildLightFixture(ctx, 'strip'), { pivotZ: 'center', defaultElevationMm: 2520 }),
  mep('curtain_motor', '电动窗帘轨电机', 'Smart Curtain Track Motor', [[220, 64, 240], [120, 42, 160], [500, 110, 360]],
    ['窗帘电轨', '智能窗帘电机', 'curtain-track'], '静音智能窗帘顶轨短段与立式电驱马达机身。',
    buildCurtainMotor, { pivotY: 'top', pivotZ: 'center', defaultElevationMm: 2520 }),
  mep('smart_camera', '智能监控摄像头', 'Smart Security PTZ Camera', [[104, 104, 64], [72, 72, 48], [160, 160, 140]],
    ['摄像头', '安防监控', '云台摄像机', 'camera'], '旗舰深空钛灰超薄 CNC 吸顶半球摄像机（Ø104×64mm），配 1.8mm 香槟铜嵌线、6 颗红宝石红外补光与 22° 俯角深蓝紫镀膜广角光学玻璃镜头。',
    buildCamera, { mountType: 'ceiling', pivotY: 'top', pivotZ: 'center' }),
  mep('smart_doorbell', '可视智能门铃', 'Smart Video Doorbell', [[48, 24, 132], [36, 16, 90], [80, 40, 180]],
    ['门铃', '可视猫眼', 'doorbell'], '超广角高清可视门铃面板，上嵌广角镜头、下置门铃背光圆键。',
    (ctx) => buildSensorOrNode(ctx, 'doorbell'), { defaultElevationMm: 1450 }),
  mep('smart_door_lock', '智能门锁', 'Biometric Smart Door Lock', [[76, 42, 360], [52, 24, 240], [120, 90, 460]],
    ['智能门锁', '指纹锁', '人脸识别锁', '门锁机身', 'smart-lock'],
    '极简全自动推拉式生物识别智能门锁机身，贴合入户门/室内门锁舌侧安装，含香槟金边框、曜石玻璃面板与生物识别光环。',
    buildCompactSmartDoorLock, { pivotY: 'center', pivotZ: 'back', defaultElevationMm: 1050 }),
  mep('smart_lock_hardware', '智能门锁入户门', 'Smart Entry Door & Biometric Lock', [[980, 90, 2150], [780, 60, 1950], [1200, 180, 2450]],
    ['智能门锁', '智能门锁入户门', '入户门', '指纹锁', '人脸识别锁', 'smart-lock'],
    '全自动推拉式旗舰智能门锁与深胡桃/曜石装甲入户门、极窄建筑门套一体化落地组合资产。',
    buildEntryLock, { mountType: 'opening', pivotY: 'bottom', pivotZ: 'center', defaultElevationMm: 0 }),
  mep('sensor_motion', '人体存在传感器', 'mmWave Presence Sensor', [[58, 58, 28], [38, 38, 18], [100, 100, 60]],
    ['人体传感器', '存在传感器', '毫米波', 'motion-sensor'], '顶装毫米波人体存在感应器模组。',
    (ctx) => buildSensorOrNode(ctx, 'ceiling_disc'), { mountType: 'ceiling' }),
  mep('sensor_smoke', '烟雾报警传感器', 'Optical Smoke Sensor', [[105, 105, 34], [70, 70, 22], [150, 150, 60]],
    ['烟感', '烟雾传感器', '消防', 'smoke-sensor'], '吸顶式光电火灾烟雾报警传感器圆盘。',
    (ctx) => buildSensorOrNode(ctx, 'smoke'), { mountType: 'ceiling' }),
  mep('sensor_water', '水浸漏水传感器', 'Water Leak Sensor', [[55, 55, 18], [36, 36, 12], [90, 90, 36]],
    ['水浸传感器', '漏水报警', 'water-sensor'], '贴地防水圆饼水浸漏水探测器，带双镀金探针边环。',
    (ctx) => buildSensorOrNode(ctx, 'floor_puck'), { mountType: 'surface', pivotY: 'bottom', pivotZ: 'center', defaultElevationMm: 15 }),
  mep('sensor_climate', '温湿度传感器', 'Temperature & Humidity Sensor', [[56, 16, 56], [40, 10, 40], [90, 28, 90]],
    ['温湿度', '空气传感器', 'temp-sensor'], '极简墨水屏壁挂温湿度监测小方块。',
    (ctx) => buildSensorOrNode(ctx, 'wall_tile'), { defaultElevationMm: 1450 }),
  mep('sensor_contact', '门窗磁传感器', 'Door/Window Contact Sensor', [[62, 14, 22], [40, 10, 14], [96, 24, 38]],
    ['门磁', '窗磁', '开合传感器', 'contact-sensor'], '分体式超薄门窗开关状态磁力传感器。',
    (ctx) => buildSensorOrNode(ctx, 'contact'), { defaultElevationMm: 2020 }),
  mep('smart_generic_node', '智能通用设备节点', 'Generic Smart Device Node', [[76, 22, 76], [50, 14, 50], [120, 40, 120]],
    ['其他设备', '智能设备', 'other'], '通用标准化智能控制终端节点模型。',
    (ctx) => buildSensorOrNode(ctx, 'wall_tile'), { defaultElevationMm: 1200 }),
  mep('ev_charger_wallbox', '壁挂式 EV 智能充电桩', 'Smart EV Wallbox Charger', [[260, 120, 380], [200, 90, 300], [380, 180, 520]],
    ['充电桩', '家充', 'EV充电桩', '新能源汽车充电桩', 'wallbox', 'ev-charger', 'evse'],
    '纤薄壁挂式 7kW/11kW 交流智能充电桩，含曜石白/深灰磨砂主机、侧挂枪座、呼吸状态细光环与精确充电枪口锚点。',
    (ctx) => buildEvChargerWallbox(ctx), { defaultElevationKey: 'mep.evChargerElevation', defaultElevationMm: 1350 }),
  mep('wall_boiler', '壁挂采暖锅炉机组', 'Wall-Mounted Condensing Boiler', [[440, 320, 740], [340, 240, 580], [600, 420, 920]],
    ['壁挂锅炉', '壁挂炉', '锅炉', '设备间', '采暖炉', 'wall boiler', 'boiler'],
    '独立设备间/锅炉间壁挂式冷凝采暖热水炉，含烤漆箱体、液晶控温窗、顶部同轴烟管与底部采暖分水铜管组。',
    (ctx) => buildApplianceFallback(ctx, 'wall_boiler'), { defaultElevationMm: 1550 }),
];
