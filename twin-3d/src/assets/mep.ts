import * as THREE from 'three';
import { clamp, mm } from '../core/geometryUtils';
import type { AssetBuildContext, AssetDefinition } from '../core/types';
import { buildEntryDoorWithSmartLockAssembly } from '../core/wallBuilder';
import { buildApplianceFallback, createFallbackHelpers, defineAsset, type SizeTuple } from './parametricPlaceholder';
import { industrialParts, type Profile } from './industrialParts';

function buildWallSwitch(ctx: AssetBuildContext, gangs: 1 | 2 | 3 | 4): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  const { box, complete } = industrialParts(ctx);
  const cols = gangs === 4 ? 2 : gangs, rows = gangs === 4 ? 2 : 1;
  const pitchX = w * 0.9 / cols, pitchY = h * 0.9 / rows;
  const gap = Math.min(w, h) * 0.012;
  box(w, h, d * 0.8, 0, 0, d * 0.4, 'applianceGunmetal', 4);
  box(w * 0.985, h * 0.985, d * 0.08, 0, 0, d * 0.81, 'metal', 0.75);
  box(w * 0.96, h * 0.96, d * 0.08, 0, 0, d * 0.83, 'deviceAccent', 0.65);
  for (let i = 0; i < gangs; i++) {
    const x = (i % cols - (cols - 1) / 2) * pitchX;
    const y = ((rows - 1) / 2 - Math.floor(i / cols)) * pitchY;
    box(pitchX - gap, pitchY - gap, d * 0.15, x, y, d * 0.92, 'mep', 1.1);
    box(Math.min(pitchX * 0.34, w * 0.18), h * 0.009, d * 0.01, x, y - pitchY * 0.30, d * 0.995, 'metal');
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
  box(w, h, face * 0.86, 0, 0, face * 0.43, 'applianceGunmetal', 5);
  for (let i = 0; i < (dual ? 2 : 1); i++) {
    const x = dual ? (i - 0.5) * pitch : 0;
    box(pitch * 0.96, h * 0.94, face * 0.16, x, 0, face * 0.92, 'sanitaryCeramic', 1.8);
    if (kind === 'bedside' && i === 0) {
      box(pitch * 0.2, 1.2, 0.4, x, -h * 0.28, face, 'metal');
      continue;
    }
    const offset = kind === 'counter' ? -pitch * 0.125 : 0;
    const large = kind === 'ac_16a';
    const scale = Math.min(h, pitch) * (large ? 1.25 : 1);
    const plugY = large ? 0 : kind === 'usb' ? -h * 0.04 : -h * 0.13;
    function pin(px: number, py: number, angle = 0) {
      box(scale * 0.033, scale * 0.107, 0.55, x + offset + px * scale, py, face, 'deviceAccent', 0.23).rotation.z = angle;
    }
    pin(0, plugY + scale * 0.10);
    for (const s of [-1, 1]) {
      pin(s * 0.139, plugY - scale * 0.10, s * 0.52);
      if (!large) pin(s * 0.082, h * (kind === 'usb' ? 0.29 : 0.21));
      if (kind === 'usb') {
        box(w * 0.16, h * 0.056, 0.65, s * w * 0.14, -h * 0.33, face, 'deviceAccent', 0.3);
      }
    }
  }
  if (hood) {
    box(w * 0.96, h * 0.94, d - face, 0, 0, (d + face) / 2, 'glass', 6);
    box(w * 0.88, 6, d * 0.36, 0, h * 0.43, face * 1.42, 'metal', 2);
  } else if (kind === 'counter') {
    box(w * 0.21, h * 0.75, 1.4, w * 0.31, 0, face, 'applianceGunmetal', 0.65);
  }
  return complete();
}

function buildSmartScreen(ctx: AssetBuildContext, variant: '10in' | '4in'): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  const { box, disc, complete } = industrialParts(ctx);
  const r = variant === '10in' ? 6 : 4;
  box(w * 0.94, h * 0.94, d * 0.55, 0, 0, d * 0.275, 'device', r);
  box(w, h, d * 0.45, 0, 0, d * 0.72, 'applianceGunmetal', r);
  box(w - 1.5, h - 1.5, d * 0.22, 0, 0, d * 0.845, 'metal', 2);
  box(w - 2.8, h - 2.8, d * 0.27, 0, 0, d * 0.865, 'deviceAccent', 2.5);
  for (let i = -2; i <= 2; i++) {
    disc(0.5, 0.32, i * 3.2, h * 0.5 - 3.6, d, 'applianceGunmetal').rotation.x = Math.PI / 2;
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
  // Scene compiler identifies separately driven lamp diffusers by the mep material.
  const diffuser = studio ? 'lightingDiffuser' : 'mep';
  function reflector(r: number, top: number, length: number, x: number) {
    const lip = top - length;
    turn([[r * 0.72, lip], [r * 0.975, lip], [r, lip + length * 0.035],
      [r, top - length * 0.05], [r * 0.96, top], [0, top]], 'applianceGunmetal', x);
    turn([[r * 0.29, lip + length * 0.48], [r * 0.42, lip + length * 0.43],
      [r * 0.65, lip + length * 0.15], [r * 0.72, lip]], 'deviceAccent', x);
    disc(r * 0.325, length * 0.05, x, lip + length * 0.48, 0, diffuser);
    if (studio) {
      disc(r * 1.003, length * 0.012, x, top - length * 0.12, 0, 'lightingMetal');
      for (let i = 0; i < 3; i++) {
        const ring = r * (0.70 - i * 0.04);
        const y = lip + length * (0.042 + i * 0.08);
        turn([[ring, y + length * 0.04], [ring * 0.95, y], [ring * 1.03, y]], 'applianceGunmetal', x);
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
      box(w, h * 0.89, d, 0, -h * 0.445, 0, 'metal', 3);
      box(w - 16, h * 0.16, d - 16, 0, -h * 0.84, 0, 'deviceAccent', 1);
      box(w - 20, h * 0.2, d - 20, 0, -h * 0.9, 0, diffuser, 2);
      break;
    case 'downlight':
    case 'spotlight': {
      const r = Math.min(w, d) * 0.5;
      const isSpot = kind === 'spotlight';
      disc(r * (isSpot ? 0.85 : 0.72), h * 0.24, 0, -h * 0.12, 0, 'metal');
      reflector(r * (isSpot ? 1 : 0.82), -h * 0.22, h * 0.78, 0);
      if (!isSpot) turn([[0.80 * r, -h], [0.98 * r, -h], [r, -h * 0.98], [r, -h * 0.91], [0.80 * r, -h * 0.90]], 'sanitaryCeramic');
      break;
    }
    case 'track':
      box(w, h * 0.27, d, 0, -h * 0.135, 0, 'applianceGunmetal', 2);
      box(w * 0.99, h * 0.08, d * 0.65, 0, -h * 0.25, 0, 'deviceAccent');
      for (const x of [-w * 0.26, w * 0.26]) reflector(d * 0.42, -h * 0.28, h * 0.72, x);
      break;
    case 'wall':
      box(w * 0.78, h * 0.8, d * 0.32, 0, 0, d * 0.16, 'device', 4);
      box(w, h, d * 0.72, 0, 0, d * 0.64, 'applianceGunmetal', 8);
      for (const side of [-1, 1]) {
        box(w * 0.82, h * 0.02, d * 0.35, 0, side * h * 0.49, d * 0.61, 'deviceAccent');
        box(w * 0.76, h * 0.025, d * 0.27, 0, side * h * 0.49, d * 0.61, diffuser);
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
  const { box, turn, disc, studio, complete } = industrialParts(ctx);
  const r = Math.min(w, d) / 2;
  switch (kind) {
    case 'gateway':
      box(w, h, d * 0.77, 0, 0, d * 0.385, 'applianceGunmetal', 10);
      box(w * 0.985, h * 0.985, d * 0.3, 0, 0, d * 0.845, 'sanitaryCeramic', 5);
      box(w * 0.23, h * 0.015, d * 0.01, 0, -h * 0.29, d * 0.995, 'metal', 0.15);
      break;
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
    case 'router': {
      const base = -h * 0.5;
      box(w * 0.93, h * 0.08, d * 0.84, 0, base + h * 0.04, d / 2, 'deviceAccent', 5);
      box(w, h * 0.22, d, 0, base + h * 0.16, d / 2, 'applianceGunmetal', 10);
      box(w * 0.988, h * 0.05, d * 0.98, 0, base + h * 0.275, d / 2, 'deviceAccent', 3);
      box(w, h * 0.065, d, 0, base + h * 0.32, d / 2, 'metal', 6);
      box(w * 0.25, 1.6, 1, 0, base + h * 0.167, d - 0.4, 'deviceAccent', 0.45);
      for (const s of [-3, -1, 1, 3]) {
        const x = s * w * 0.125;
        disc(w * 0.035, h * 0.055, x, base + h * 0.37, d * 0.18, 'applianceGunmetal');
        box(w * 0.052, h * 0.61, d * 0.09, x, h * 0.195, d * 0.18, 'device', d * 0.044);
      }
      if (studio) {
        for (let i = -16; i <= 16; i++) {
          box(w * 0.006, 0.3, d * 0.29, i * w * 0.025, base + h * 0.3525, d * 0.55, 'deviceAccent');
        }
      }
      break;
    }
    case 'ceiling_ap':
      disc(r * 0.75, h * 0.20, 0, -h * 0.10, 0, 'applianceGunmetal');
      turn([[0, -h], [r * 0.27, -h], [r * 0.32, -h * 0.98], [r * 0.52, -h * 0.95],
        [r * 0.74, -h * 0.83], [r * 0.91, -h * 0.64], [r * 0.98, -h * 0.48],
        [r, -h * 0.36], [r * 0.99, -h * 0.25], [r * 0.94, -h * 0.17], [0, -h * 0.17]], 'sanitaryCeramic');
      turn([[r * 0.28, -h], [r * 0.32, -h * 0.985]], 'applianceGunmetal');
      break;
    case 'ap_panel':
    case 'network_panel':
    case 'thermostat': {
      const screen = kind === 'thermostat';
      box(w, h, d * 0.85, 0, 0, d * 0.425, 'applianceGunmetal', 5);
      box(w * 0.97, h * 0.97, d * 0.2, 0, 0, d * 0.89, screen ? 'deviceAccent' : 'sanitaryCeramic', 2.5);
      if (screen) {
        for (const s of [-1, 0, 1]) disc(1.1, 0.4, w * 0.21 * s, -h * 0.32, d * 0.99, 'metal').rotation.x = Math.PI / 2;
      } else {
        const ap = kind === 'ap_panel';
        if (ap) box(w * 0.14, 1.2, 0.4, 0, h * 0.28, d * 0.99, 'metal');
        for (const side of [-1, 1]) {
          const x = side * w * 0.15, y = ap ? -h * 0.31 : 0;
          box(w * 0.22, h * 0.19, 0.5, x, y, d * 0.99, 'applianceGunmetal');
          box(w * 0.16, h * 0.12, 0.6, x, y, d * 0.99, 'deviceAccent');
          box(w * 0.07, h * 0.06, 0.6, x, y - h * 0.06, d * 0.99, 'deviceAccent');
        }
      }
      break;
    }
  }
  return complete();
}

function buildSensorOrNode(
  ctx: AssetBuildContext,
  kind: 'doorbell' | 'ceiling_disc' | 'smoke' | 'floor_puck' | 'wall_tile' | 'contact'
): THREE.Group {
  const { width: w, depth: d, height: h } = ctx.size;
  const { box, turn, disc, studio, complete } = industrialParts(ctx);
  const r = Math.min(w, d) / 2;
  switch (kind) {
    case 'doorbell':
      box(w, h, d * 0.82, 0, 0, d * 0.41, 'metal', 9);
      box(w * 0.975, h * 0.99, d * 0.4, 0, 0, d * 0.72, 'deviceAccent', 6);
      for (const [y, radius] of [[h * 0.2, w * 0.29], [-h * 0.22, w * 0.305]]) {
        disc(radius, d * 0.08, 0, y, d * 0.95, 'metal').rotation.x = Math.PI / 2;
        disc(radius * 0.90, d * 0.06, 0, y, d * 0.97, y < 0 ? 'applianceGunmetal' : 'deviceAccent').rotation.x = Math.PI / 2;
      }
      disc(w * 0.15, d * 0.02, 0, h * 0.2, d, 'glass').rotation.x = Math.PI / 2;
      if (studio) for (let i = -3; i <= 3; i++) disc(0.56, 0.4, i * 2.5, -h * 0.018, d * 0.92, 'applianceGunmetal').rotation.x = Math.PI / 2;
      break;
    case 'smoke':
    case 'ceiling_disc':
    case 'floor_puck': {
      const floor = kind === 'floor_puck', smoke = kind === 'smoke';
      const height = floor ? h : -h;
      const profile: Profile = [[0, height], [r * 0.53, height], [r * 0.76, height * 0.97],
        [r * 0.9, height * 0.88], [r * 0.96, height * 0.73], [r, height * 0.38],
        [r * 0.96, height * 0.22], [0, height * 0.22]];
      turn(floor ? profile.reverse() : profile, 'sanitaryCeramic');
      disc(r * 0.93, h * 0.14, 0, height * 0.21, 0, 'applianceGunmetal');
      disc(r * 0.9, h * 0.17, 0, height * 0.085, 0, 'metal');
      disc(r * (smoke ? 0.28 : 0.38), h * 0.045, 0, height * 0.982, 0, floor ? 'lightingMetal' : 'applianceMist');
      if (smoke && studio) {
        for (let i = 0; i < 48; i++) {
          const a = Math.PI * 2 * i / 48;
          box(2.5, 2, r * 0.23, Math.sin(a) * r * 0.52, height * 0.974, Math.cos(a) * r * 0.52, 'deviceAccent', 0.65).rotation.y = a;
        }
      } else if (floor) {
        for (const side of [-1, 1]) disc(2.5, h * 0.06, side * r * 0.59, h * 0.035, 0, 'lightingMetal');
      }
      break;
    }
    case 'contact':
      for (const side of [-1, 1]) {
        const width = w * (side < 0 ? 0.62 : 0.32), x = side * (w - width) / 2;
        box(width, h, d * 0.33, x, 0, d * 0.165, 'applianceGunmetal', 2);
        box(width, h, d * 0.78, x, 0, d * 0.61, 'sanitaryCeramic', 4);
        box(w * 0.08, h * 0.045, 0.25, w * (0.15 + side * 0.11), 0, d, 'metal');
      }
      break;
    case 'wall_tile':
      box(w, h, d * 0.93, 0, 0, d * 0.465, 'sanitaryCeramic', 7);
      box(w * 0.77, h * 0.59, d * 0.18, 0, h * 0.04, d * 0.91, 'deviceAccent', 1.5);
      for (let i = -2; i <= 2; i++) box(w * 0.035, 0.7, 0.45, i * w * 0.085, -h * 0.35, d * 0.93, 'metal');
      break;
  }
  return complete();
}

function buildCurtainMotor(ctx: AssetBuildContext) {
  const { width: w, depth: d, height: h } = ctx.size;
  const g = new THREE.Group();
  const hlp = createFallbackHelpers(g, ctx.materials, ctx.showEdges);
  hlp.box(w, 18, d, 0, -9, 0, 'windowFrame', { subtleEdges: true, radiusMm: 3 });
  for (const side of [-1, 1]) {
    hlp.box(w * 0.98, 16, d * 0.33, 0, -24, side * d * 0.24, 'applianceGunmetal', { edges: false, radiusMm: 3 });
    hlp.box(w * 0.93, 2, d * 0.13, 0, -32, side * d * 0.24, 'metal', { edges: false, exact: true });
  }
  const motorX = w * 0.30;
  const r = Math.min(21, d * 0.40);
  hlp.box(2.2 * r, 32, 2.2 * r, motorX, -34, 0, 'windowFrame', { edges: false, radiusMm: 4 });
  hlp.cyl(r, r, h - 52, motorX, -46 - (h - 52) * 0.5, 0, 'applianceGunmetal', { segs: 16 });
  hlp.cyl(r * 0.94, r * 0.92, 7, motorX, -h + 3.5, 0, 'metal');
  return g;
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

const S86: [SizeTuple, SizeTuple, SizeTuple] = [[86, 24, 86], [70, 16, 70], [110, 36, 110]];
const S86_SLIM: [SizeTuple, SizeTuple, SizeTuple] = [[86, 22, 86], [70, 14, 70], [110, 34, 110]];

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
  mep('socket_bedside', '床头开关+五孔双联面板', 'Bedside Switch & Socket Combo', [[172, 24, 86], [140, 16, 70], [200, 36, 110]],
    ['床头插座', '床头开关', '双联面板', 'bedside socket'], '172mm横向双联床头面板，左侧照明开关+右侧五孔插座。',
    (ctx) => buildWallSocket(ctx, 'bedside'), { defaultElevationKey: 'mep.bedsideSocketHeight', defaultElevationMm: 680 }),
  mep('socket_counter', '台面带开关插座', 'Countertop Switched Socket', S86, ['台面插座', '带开关插座', '厨房插座', '书桌插座', 'counter socket'],
    '86型台面带独立开关五孔插座，适用于厨房备餐台与书桌上方。', (ctx) => buildWallSocket(ctx, 'counter'),
    { defaultElevationKey: 'mep.deskCounterSocketHeight', defaultElevationMm: 1150 }),
  mep('socket_splash', '厨卫防溅盒插座', 'Splashproof Wall Socket', [[106, 48, 110], [90, 36, 94], [130, 64, 136]],
    ['防溅盒', '防水插座', '厨卫插座', '浴室插座', 'splash socket'], '加厚上翻式防溅盒保护罩插座，专用于卫生间与厨房湿区。',
    (ctx) => buildWallSocket(ctx, 'splash'), { defaultElevationKey: 'mep.vanitySocketHeight', defaultElevationMm: 1150 }),
  mep('socket_ac', '16A空调专用插座', '16A AC Wall Socket', [[86, 28, 86], [70, 18, 70], [110, 40, 110]],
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
  mep('socket_double_panel', '146型双联插座', 'Dual-Gang Wall Socket', [[146, 22, 86], [120, 14, 70], [180, 34, 110]],
    ['双插', '双联插座', '146面板'], '146型双联五孔墙面电源插座。', (ctx) => buildWallSocket(ctx, 'double_panel'),
    { defaultElevationKey: 'mep.socketHeight', defaultElevationMm: 350 }),
  mep('smart_control_panel', '智能中控屏', 'Smart Wall Control Panel', [[118, 22, 118], [86, 14, 86], [280, 36, 210]],
    ['中控屏', '超级面板', '智能触控屏', 'touch-panel'], '金属倒角边框全面屏壁挂智能中控面板，内置微光UI视窗与语音麦克风开孔。',
    (ctx) => buildSmartScreen(ctx, '10in'), { defaultElevationMm: 1350 }),
  mep('smart_panel_10', '10寸智能中控屏', '10-Inch Smart Central Control Screen', [[256, 22, 172], [210, 16, 140], [320, 36, 220]],
    ['10寸中控屏', '智能中控屏', '全屋中控', '超级面板', 'touch-panel'], '10 寸横屏全屋智能中控终端，配 CNC 阳极金属窄边框、多卡片情景 UI 屏显与全向远场阵列麦克风。',
    (ctx) => buildSmartScreen(ctx, '10in'), { defaultElevationMm: 1400 }),
  mep('smart_panel_4', '4寸智能智慧屏', '4-Inch Smart Touch Panel', [[86, 20, 86], [76, 14, 76], [116, 32, 116]],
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
  mep('wifi_ap_panel', '86 面板 AP', 'In-Wall Wi-Fi AP Panel', [[108, 30, 108], [76, 18, 76], [132, 44, 132]],
    ['AP节点', '面板AP', '无线AP', 'ap-node'], '86型嵌入式墙面千兆面板 AP，含倒角外框、底部千兆网口槽与顶部光学状态灯条。',
    (ctx) => buildSmartHardware(ctx, 'ap_panel'), { defaultElevationKey: 'mep.socketHeight', defaultElevationMm: 1120 }),
  mep('network_panel', '千兆信息面板', 'Gigabit RJ45 Network Panel', [[86, 20, 86], [70, 14, 70], [110, 32, 110]],
    ['网络面板', 'RJ45', '网口', 'network-panel'], '86型双口超六类屏蔽网线信息插座面板。',
    (ctx) => buildSmartHardware(ctx, 'network_panel'), { defaultElevationKey: 'mep.socketHeight', defaultElevationMm: 350 }),
  mep('vrf_thermostat', '中央空调温控器', 'VRF Smart Thermostat', [[86, 18, 86], [70, 14, 70], [110, 30, 110]],
    ['VRF', '温控器', '中央空调面板', 'vrf-controller'], '黑曜玻璃镜面中央空调 VRF 温控面板。',
    (ctx) => buildSmartHardware(ctx, 'thermostat'), { defaultElevationMm: 1350 }),
  mep('panel_light_fixture', '嵌入式平板灯', 'Recessed LED Panel Light', [[600, 300, 28], [300, 300, 18], [1200, 600, 60]],
    ['面板灯', '平板灯', '铝扣板灯'], '超薄铝框厨卫集成吊顶平板照明灯。',
    (ctx) => buildLightFixture(ctx, 'panel'), { mountType: 'ceiling' }),
  mep('downlight_fixture', '防眩深杯筒灯', 'Anti-Glare Recessed Downlight', [[96, 96, 55], [65, 65, 30], [160, 160, 90]],
    ['筒灯', '防眩筒灯', '无主灯', 'downlight'], '无主灯嵌入式防眩光深杯筒灯，含铝合金面环与内杯光芯。',
    (ctx) => buildLightFixture(ctx, 'downlight'), { mountType: 'ceiling' }),
  mep('spotlight_fixture', '明装防眩射灯', 'Architectural Spotlight', [[96, 96, 92], [65, 65, 55], [150, 150, 150]],
    ['射灯', '重点照明', 'spotlight'], '建筑明装铝合金可调角筒射灯灯头。',
    (ctx) => buildLightFixture(ctx, 'spotlight'), { mountType: 'ceiling' }),
  mep('track_light_bar', '嵌入式磁吸轨道灯', 'Magnetic Track Light System', [[900, 56, 78], [400, 36, 48], [2000, 90, 120]],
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
  mep('smart_camera', '智能监控摄像头', 'Smart Security PTZ Camera', [[92, 108, 118], [64, 72, 80], [160, 180, 200]],
    ['摄像头', '安防监控', '云台摄像机', 'camera'], '旗舰双轴云台监控摄像机，含底座云环与黑曜广角镜头模组。',
    (ctx) => buildApplianceFallback(ctx, 'smart_camera'), { pivotZ: 'center', defaultElevationMm: 2250 }),
  mep('smart_doorbell', '可视智能门铃', 'Smart Video Doorbell', [[48, 24, 132], [36, 16, 90], [80, 40, 180]],
    ['门铃', '可视猫眼', 'doorbell'], '超广角高清可视门铃面板，上嵌广角镜头、下置门铃背光圆键。',
    (ctx) => buildSensorOrNode(ctx, 'doorbell'), { defaultElevationMm: 1450 }),
  mep('smart_lock_hardware', '智能门锁入户门', 'Smart Entry Door & Biometric Lock', [[980, 90, 2150], [780, 60, 1950], [1200, 180, 2450]],
    ['智能门锁', '智能门锁入户门', '入户门', '指纹锁', '人脸识别锁', 'smart-lock'],
    '全自动推拉式旗舰智能门锁与深胡桃/曜石装甲入户门、极窄建筑门套一体化落地组合资产。',
    buildEntryLock, { mountType: 'opening', pivotY: 'bottom', pivotZ: 'center', defaultElevationMm: 0 }),
  mep('sensor_motion', '人体存在传感器', 'mmWave Presence Sensor', [[58, 58, 28], [38, 38, 18], [100, 100, 60]],
    ['人体传感器', '存在传感器', '毫米波', 'motion-sensor'], '顶装毫米波人体存在感应器模组。',
    (ctx) => buildSensorOrNode(ctx, 'ceiling_disc'), { mountType: 'ceiling', defaultElevationMm: 2480 }),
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
