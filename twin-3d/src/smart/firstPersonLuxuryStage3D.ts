import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp, mm } from '../core/geometryUtils';
import { buildNonDestructiveMergedBatch } from '../core/meshMerge';
import { facingToRotationY, getOpeningDimensions, getWallGeometry } from '../core/placementSolver';
import { computeVisualProfile } from '../core/wallBuilder';
import type { CompiledFloorPlan, ResolvedItem, RoomType, StudioTheme } from '../core/types';
import { getFirstPersonCeilingHeightAtM } from './firstPersonCeiling3D';
import { getBlueHourTwilightTexture, getContactShadowTexture, getMorandiArtworkTexture, getWalnutFlutedPanelTextures } from './luxuryPbrMaterials';
import { isPointInPolygon2D } from './roomContourClamp';
import type { SmartHomeState } from './smartHomeTypes';

const OUTDOOR_ROOM_TYPES = new Set<RoomType>(['terrace', 'porch', 'pool']);
const CONTACT_AO_ASSET_IDS = new Set([
  'sofa_curved', 'sofa_l_shape', 'sofa_3seat', 'bed_master_king', 'bed_double', 'island_dining_combo',
  'dining_table', 'coffee_table_round_set', 'coffee_table', 'tv_console', 'wardrobe', 'wardrobe_l_corner',
  'armchair', 'nightstand', 'entry_cabinet', 'sideboard', 'art_pedestal', 'desk_study', 'fridge_double',
]);

export interface FirstPersonLuxuryStageController {
  root: THREE.Group; alwaysGroup: THREE.Group; firstPersonOnlyGroup: THREE.Group;
  setFirstPersonActive: (active: boolean) => void;
  updateTheme: (theme: StudioTheme) => void;
  updateSmartState: (state: SmartHomeState) => void;
  dispose: () => void;
}

function normalizeGeo(raw: THREE.BufferGeometry, keepUv: boolean): THREE.BufferGeometry {
  const g = raw.index ? raw.toNonIndexed() : raw.clone();
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  if (keepUv && !g.getAttribute('uv')) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2));
  for (const attr of Object.keys(g.attributes)) if (attr !== 'position' && attr !== 'normal' && !(keepUv && attr === 'uv')) g.deleteAttribute(attr);
  return g;
}

const _m4 = new THREE.Matrix4(), _mT = new THREE.Matrix4(), _mRY = new THREE.Matrix4(), _mRX = new THREE.Matrix4();
function pushTransformed(target: THREE.BufferGeometry[], raw: THREE.BufferGeometry, pos: [number, number, number], rotY = 0, keepUv = false, rotX = 0) {
  _m4.multiplyMatrices(_mT.makeTranslation(pos[0], pos[1], pos[2]), _mRY.makeRotationY(rotY)).multiply(_mRX.makeRotationX(rotX));
  raw.applyMatrix4(_m4);
  target.push(normalizeGeo(raw, keepUv));
  raw.dispose();
}

function buildTailoredSquareCushionGeometry(w: number, h: number, d: number): THREE.BufferGeometry {
  const bevel = Math.min(0.036, w * 0.09, h * 0.09, d * 0.3);
  const iw = Math.max(0.08, w - bevel * 2), ih = Math.max(0.08, h - bevel * 2), r = Math.min(0.042, iw * 0.22, ih * 0.22);
  const hw = iw * 0.5, hh = ih * 0.5, s = new THREE.Shape();
  s.moveTo(-hw + r, -hh); s.lineTo(hw - r, -hh); s.quadraticCurveTo(hw, -hh, hw, -hh + r);
  s.lineTo(hw, hh - r); s.quadraticCurveTo(hw, hh, hw - r, hh);
  s.lineTo(-hw + r, hh); s.quadraticCurveTo(-hw, hh, -hw, hh - r);
  s.lineTo(-hw, -hh + r); s.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  const geo = new THREE.ExtrudeGeometry(s, { depth: Math.max(0.018, d - bevel * 2), bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 5, curveSegments: 8 });
  geo.center();
  const pos = geo.getAttribute('position'), fHw = w * 0.5, fHh = h * 0.5;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    pos.setXYZ(i, x, y, pos.getZ(i) * (1 + 0.34 * Math.cos(clamp(x / fHw, -1, 1) * Math.PI * 0.5) * Math.cos(clamp(y / fHh, -1, 1) * Math.PI * 0.5)));
  }
  geo.computeVertexNormals();
  return geo;
}

function localToWorldXZ(item: ResolvedItem, rightM: number, forwardM: number): [number, number] {
  const cos = Math.cos(item.rotationRad), sin = Math.sin(item.rotationRad);
  return [mm(item.worldCenterMm.x) + rightM * cos + forwardM * sin, mm(item.worldCenterMm.z) - rightM * sin + forwardM * cos];
}

let cachedCombinedArtAtlas: THREE.CanvasTexture | null | undefined;
function createCombinedArtAtlas(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  if (cachedCombinedArtAtlas !== undefined) return cachedCombinedArtAtlas;
  const a0 = getMorandiArtworkTexture(0), a1 = getMorandiArtworkTexture(1);
  if (!a0 || !a1) return null;
  const c = document.createElement('canvas'); c.width = 768; c.height = 512;
  const ctx = c.getContext('2d'); if (!ctx) return null;
  ctx.drawImage(a0.image as HTMLCanvasElement, 0, 0, 384, 512);
  ctx.drawImage(a1.image as HTMLCanvasElement, 384, 0, 384, 512);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; tex.needsUpdate = true;
  return (cachedCombinedArtAtlas = tex);
}

interface ArtPlacement { pos: [number, number, number]; rotY: number; widthM: number; heightM: number; atlasSlot: 0 | 1; }
function resolveCuratedArtPlacements(compiled: CompiledFloorPlan): ArtPlacement[] {
  const id = compiled.spec.meta.id;
  if (id === 'reference_residence_110') return [
    { pos: [8.22, 1.56, 3.69], rotY: 0, widthM: 0.96, heightM: 1.24, atlasSlot: 0 },
    { pos: [6.86, 1.54, 8.22], rotY: -Math.PI / 2, widthM: 0.78, heightM: 1.04, atlasSlot: 1 },
  ];
  if (id === 'villa_garage_180') return [
    { pos: [14.94, 1.56, 12.6], rotY: -Math.PI / 2, widthM: 1.12, heightM: 1.44, atlasSlot: 0 },
    { pos: [7.31, 1.54, 9.25], rotY: Math.PI / 2, widthM: 0.92, heightM: 1.18, atlasSlot: 1 },
  ];
  return [];
}

export function createFirstPersonLuxuryStageController(compiled: CompiledFloorPlan): FirstPersonLuxuryStageController {
  const root = new THREE.Group(); root.name = 'luxury_hotel_stage_root';
  const alwaysGroup = new THREE.Group(); alwaysGroup.name = 'luxury_stage_always';
  const firstPersonOnlyGroup = new THREE.Group(); firstPersonOnlyGroup.name = 'luxury_stage_first_person'; firstPersonOnlyGroup.visible = false;
  root.add(alwaysGroup, firstPersonOnlyGroup);

  const ownedGeos: THREE.BufferGeometry[] = [], ownedMats: THREE.Material[] = [], ownedTexs: THREE.Texture[] = [];
  const indoorRooms = compiled.spec.rooms.filter((r) => !OUTDOOR_ROOM_TYPES.has(r.type) && r.polygon.length >= 3);
  const isIndoorPt = (xMm: number, yMm: number) => indoorRooms.some((r) => isPointInPolygon2D(xMm, yMm, r.polygon));

  const addMerged = (parent: THREE.Group, parts: THREE.BufferGeometry[], mat: THREE.Material, name: string, opts?: { renderOrder?: number; receiveShadow?: boolean }) => {
    if (parts.length === 0) return null;
    const merged = mergeGeometries(parts, false);
    for (const p of parts) p.dispose();
    if (!merged) return null;
    ownedGeos.push(merged);
    const mesh = new THREE.Mesh(merged, mat);
    mesh.name = name; mesh.castShadow = false; mesh.receiveShadow = opts?.receiveShadow ?? true;
    if (opts?.renderOrder !== undefined) mesh.renderOrder = opts.renderOrder;
    mesh.raycast = () => {}; parent.add(mesh);
    return mesh;
  };

  // 1. Contact AO shadows
  const contactParts: THREE.BufferGeometry[] = [];
  for (const it of compiled.resolvedItems) {
    if (!CONTACT_AO_ASSET_IDS.has(it.asset.id) || it.elevationMm > 200) continue;
    const pad = it.asset.id.startsWith('sofa') || it.asset.id.startsWith('bed') ? 1.18 : 1.15;
    pushTransformed(contactParts, new THREE.PlaneGeometry(Math.max(0.32, mm(it.size.width) * pad), Math.max(0.32, mm(it.size.depth) * pad)),
      [mm(it.worldCenterMm.x), mm(it.elevationMm) + 0.004, mm(it.worldCenterMm.z)], it.rotationRad, true, -Math.PI / 2);
  }
  const contactTex = getContactShadowTexture();
  const contactMat = new THREE.MeshBasicMaterial({
    color: 0x0c0907, ...(contactTex ? { map: contactTex } : {}), transparent: true, opacity: 0.62, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  ownedMats.push(contactMat);
  addMerged(alwaysGroup, contactParts, contactMat, 'luxury_contact_ao_shadows', { renderOrder: 1, receiveShadow: false });

  // 2. Interior baseboard trim
  const baseboardParts: THREE.BufferGeometry[] = [];
  const openingsByWall = new Map<string, typeof compiled.spec.openings>();
  for (const o of compiled.spec.openings) {
    const arr = openingsByWall.get(o.wallId) ?? []; arr.push(o); openingsByWall.set(o.wallId, arr);
  }
  for (const wall of compiled.spec.walls) {
    if (wall.type === 'half') continue;
    const geo = getWallGeometry(wall, compiled.standards);
    if (geo.length < 320) continue;
    const cuts = (openingsByWall.get(wall.id) ?? []).map((o) => {
      const dim = getOpeningDimensions(o, compiled.standards);
      return dim.sillHeight > 80 ? null : [o.offsetAlongWall - dim.width * 0.5 - 35, o.offsetAlongWall + dim.width * 0.5 + 35] as [number, number];
    }).filter((c): c is [number, number] => c !== null).sort((a, b) => a[0] - b[0]);
    const spans: Array<[number, number]> = [];
    let cur = 25;
    for (const [s0, s1] of cuts) { if (s0 > cur + 140) spans.push([cur, Math.min(geo.length - 25, s0)]); cur = Math.max(cur, s1); }
    if (geo.length - 25 > cur + 140) spans.push([cur, geo.length - 25]);
    const profile = computeVisualProfile(geo);
    const probe = geo.thickness * 0.5 + 190;
    for (const [s0, s1] of spans) {
      const midS = (s0 + s1) * 0.5, bx = wall.start[0] + geo.tx * midS, by = wall.start[1] + geo.ty * midS;
      for (const [n, sideSign] of [[geo.normalRight, 1], [geo.normalLeft, -1]] as const) {
        if (!isIndoorPt(bx + n[0] * probe, by + n[1] * probe)) continue;
        // Issue #781: Snap minimalist baseboard 100% flush onto the actual rendered wall face (zero floating gap!)
        const outOff = profile.visualThickMm * 0.5 + profile.zCenterMm * sideSign + 4.5;
        pushTransformed(baseboardParts, new THREE.BoxGeometry(mm(s1 - s0), 0.068, 0.011), [mm(bx + n[0] * outOff), 0.034, mm(by + n[1] * outOff)], geo.rotationY, false);
      }
    }
  }
  const baseboardMat = new THREE.MeshStandardMaterial({ color: 0x332922, roughness: 0.54, metalness: 0.1 });
  ownedMats.push(baseboardMat);
  const baseboardMesh = addMerged(alwaysGroup, baseboardParts, baseboardMat, 'luxury_baseboard_trim');

  // 3-5. Walnut fluted panels, soft styling, artworks, props & FP fixtures
  const flutedParts: THREE.BufferGeometry[] = [], brassFixtureParts: THREE.BufferGeometry[] = [], globeFixtureParts: THREE.BufferGeometry[] = [];
  const propsDarkParts: THREE.BufferGeometry[] = [], bedStyleParts: THREE.BufferGeometry[] = [], artCanvasParts: THREE.BufferGeometry[] = [];

  const pushFlutedBox = (w: number, h: number, d: number, uvScaleX: number, pos: [number, number, number], rotY: number) => {
    const b = new THREE.BoxGeometry(w, h, d), uv = b.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * uvScaleX, uv.getY(i));
    pushTransformed(flutedParts, b, pos, rotY, true);
  };

  const masterBed = compiled.resolvedItems.find((it) => it.asset.id === 'bed_master_king');
  if (masterBed) {
    const bedW = mm(masterBed.size.width), bedD = mm(masterBed.size.depth), panelW = clamp(bedW + 1.4, 2.8, 3.6);
    const [fx, fz] = localToWorldXZ(masterBed, 0, -bedD * 0.5 + 0.018);
    pushFlutedBox(panelW, 2.66, 0.036, panelW * 1.15, [fx, 1.33, fz], masterBed.rotationRad);

    const throwW = Math.max(1.2, bedW - 0.16), throwD = bedD * 0.24;
    const [tx, tz] = localToWorldXZ(masterBed, 0, bedD * 0.24);
    pushTransformed(bedStyleParts, new THREE.BoxGeometry(throwW, 0.016, throwD), [tx, 0.625, tz], masterBed.rotationRad);
    for (const ez of [-throwD * 0.5, throwD * 0.5]) {
      const [rx, rz] = localToWorldXZ(masterBed, 0, bedD * 0.24 + ez);
      pushTransformed(bedStyleParts, new THREE.CylinderGeometry(0.011, 0.011, throwW, 10).rotateZ(Math.PI / 2), [rx, 0.623, rz], masterBed.rotationRad);
    }
    for (const px of [-0.36, 0.36]) {
      const [cx, cz] = localToWorldXZ(masterBed, px, -bedD * 0.23);
      pushTransformed(bedStyleParts, buildTailoredSquareCushionGeometry(0.43, 0.38, 0.13), [cx, 0.76, cz], masterBed.rotationRad + (px < 0 ? 0.14 : -0.14), false, -0.25);
    }
    for (const side of [-1, 1] as const) {
      const [px, pz] = localToWorldXZ(masterBed, side * (bedW * 0.5 + 0.31), -bedD * 0.5 + 0.34);
      const ceilY = getFirstPersonCeilingHeightAtM(compiled, px, pz);
      const rodLen = Math.max(0.2, ceilY + 0.004 - 1.592);
      pushTransformed(brassFixtureParts, new THREE.CylinderGeometry(0.048, 0.048, 0.018, 14), [px, ceilY - 0.008, pz]);
      pushTransformed(brassFixtureParts, new THREE.CylinderGeometry(0.0045, 0.0045, rodLen, 8), [px, 1.592 + rodLen * 0.5, pz]);
      pushTransformed(brassFixtureParts, new THREE.TorusGeometry(0.115, 0.0055, 8, 22), [px, 1.48, pz], masterBed.rotationRad);
      pushTransformed(globeFixtureParts, new THREE.SphereGeometry(0.068, 14, 12), [px, 1.545, pz]);
      pushTransformed(globeFixtureParts, new THREE.SphereGeometry(0.064, 14, 12), [px, 1.415, pz]);
    }
  }

  if (compiled.spec.meta.id === 'reference_residence_110') pushFlutedBox(0.88, 2.64, 0.016, 1.1, [3.26, 1.32, 3.92], Math.PI / 2);
  else if (compiled.spec.meta.id === 'villa_garage_180') pushFlutedBox(1.15, 2.64, 0.016, 1.35, [14.95, 1.32, 11.15], -Math.PI / 2);

  const livingSofa = compiled.resolvedItems.find((it) => it.asset.id === 'sofa_curved' || it.asset.id === 'sofa_3seat' || it.asset.id === 'sofa_l_shape');
  if (livingSofa) {
    const sw = mm(livingSofa.size.width), sd = mm(livingSofa.size.depth), sy = mm(livingSofa.elevationMm) + 0.54;
    for (const side of [-1, 1] as const) {
      const [sx, sz] = localToWorldXZ(livingSofa, side * Math.min(0.72, sw * 0.28), -sd * 0.22);
      pushTransformed(bedStyleParts, buildTailoredSquareCushionGeometry(0.42, 0.4, 0.13), [sx, sy, sz], livingSofa.rotationRad + side * -0.22, false, -0.18);
    }
  }

  const flutedTex = getWalnutFlutedPanelTextures();
  const flutedMat = new THREE.MeshStandardMaterial({
    color: flutedTex ? 0xffffff : 0x6b4b34,
    ...(flutedTex ? { map: flutedTex.map, roughnessMap: flutedTex.roughnessMap, bumpMap: flutedTex.bumpMap, bumpScale: 0.011 } : {}),
    roughness: 0.94, metalness: 0.01, envMapIntensity: 0.22,
  });
  ownedMats.push(flutedMat);
  addMerged(alwaysGroup, flutedParts, flutedMat, 'luxury_walnut_fluted_panels');

  for (const art of resolveCuratedArtPlacements(compiled)) {
    const plane = new THREE.PlaneGeometry(art.widthM - 0.04, art.heightM - 0.04), uv = plane.getAttribute('uv');
    const u0 = art.atlasSlot === 0 ? 0 : 0.5, u1 = art.atlasSlot === 0 ? 0.5 : 1;
    for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) < 0.5 ? u0 : u1);
    const cos = Math.cos(art.rotY), sin = Math.sin(art.rotY), lampW = Math.min(0.42, art.widthM * 0.48);
    pushTransformed(artCanvasParts, plane, [art.pos[0] + sin * 0.022, art.pos[1], art.pos[2] + cos * 0.022], art.rotY, true);
    pushTransformed(propsDarkParts, new THREE.BoxGeometry(art.widthM, art.heightM, 0.024), [art.pos[0] + sin * 0.008, art.pos[1], art.pos[2] + cos * 0.008], art.rotY);
    pushTransformed(brassFixtureParts, new THREE.CylinderGeometry(0.009, 0.009, lampW, 8).rotateZ(Math.PI / 2), [art.pos[0] + sin * 0.11, art.pos[1] + art.heightM * 0.5 + 0.08, art.pos[2] + cos * 0.11], art.rotY);
    pushTransformed(globeFixtureParts, new THREE.BoxGeometry(lampW * 0.9, 0.006, 0.012), [art.pos[0] + sin * 0.11, art.pos[1] + art.heightM * 0.5 + 0.072, art.pos[2] + cos * 0.11], art.rotY);
  }
  const artAtlas = createCombinedArtAtlas();
  const artMat = new THREE.MeshStandardMaterial({ color: 0xffffff, ...(artAtlas ? { map: artAtlas } : {}), roughness: 0.72, metalness: 0.02 });
  ownedMats.push(artMat);
  addMerged(alwaysGroup, artCanvasParts, artMat, 'luxury_morandi_artworks');

  const coffeeTable = compiled.resolvedItems.find((it) => it.asset.id.startsWith('coffee_table'));
  if (coffeeTable) {
    const topY = mm(coffeeTable.elevationMm + coffeeTable.size.height), [bx, bz] = localToWorldXZ(coffeeTable, -0.14, 0.04);
    pushTransformed(propsDarkParts, new THREE.BoxGeometry(0.26, 0.024, 0.19), [bx, topY + 0.012, bz], coffeeTable.rotationRad + 0.14);
    pushTransformed(propsDarkParts, new THREE.BoxGeometry(0.22, 0.018, 0.16), [bx + 0.01, topY + 0.033, bz - 0.01], coffeeTable.rotationRad - 0.09);
  }

  const diningAnchor = compiled.resolvedItems.find((it) => it.asset.id === 'island_dining_combo' || it.asset.id === 'dining_table');
  if (diningAnchor) {
    const [dx, dz] = localToWorldXZ(diningAnchor, diningAnchor.asset.id === 'island_dining_combo' ? 0.52 : 0, 0);
    const pendantY = 2.1, ceilY = getFirstPersonCeilingHeightAtM(compiled, dx, dz), rodH = Math.max(0.24, ceilY + 0.004 - (pendantY + 0.072));
    pushTransformed(brassFixtureParts, new THREE.CylinderGeometry(0.052, 0.052, 0.018, 14), [dx, ceilY - 0.008, dz]);
    pushTransformed(brassFixtureParts, new THREE.CylinderGeometry(0.0045, 0.0045, rodH, 8), [dx, pendantY + 0.072 + rodH * 0.5, dz]);
    pushTransformed(brassFixtureParts, new THREE.ConeGeometry(0.24, 0.058, 24, 1, true), [dx, pendantY + 0.042, dz]);
    pushTransformed(brassFixtureParts, new THREE.CylinderGeometry(0.032, 0.044, 0.024, 14), [dx, pendantY + 0.072, dz]);
    pushTransformed(globeFixtureParts, new THREE.SphereGeometry(0.074, 14, 12), [dx, pendantY - 0.004, dz]);
  }

  const tvItem = compiled.resolvedItems.find((it) => it.asset.id === 'tv_wall');
  if (tvItem) {
    const sconceX = mm(tvItem.size.width) * 0.5 + 0.34, sconceY = Math.min(1.24, mm(tvItem.elevationMm + tvItem.size.height * 0.48));
    for (const side of [-1, 1] as const) {
      const [sx, sz] = localToWorldXZ(tvItem, side * sconceX, 0.035);
      pushTransformed(brassFixtureParts, new THREE.CylinderGeometry(0.0055, 0.0055, 0.3, 8), [sx, sconceY, sz]);
      pushTransformed(brassFixtureParts, new THREE.CylinderGeometry(0.034, 0.034, 0.012, 14), [sx, sconceY, sz], tvItem.rotationRad, false, Math.PI / 2);
      pushTransformed(globeFixtureParts, new THREE.SphereGeometry(0.031, 12, 10), [sx, sconceY + 0.082, sz]);
      pushTransformed(globeFixtureParts, new THREE.SphereGeometry(0.031, 12, 10), [sx, sconceY - 0.082, sz]);
    }
  }

  const propsDarkMat = new THREE.MeshStandardMaterial({ color: 0x665e56, roughness: 0.78, metalness: 0.04 });
  const bedStyleMat = new THREE.MeshStandardMaterial({ color: 0x9e7556, roughness: 0.94, metalness: 0.01, envMapIntensity: 0.32 });
  ownedMats.push(propsDarkMat, bedStyleMat);
  const propsMesh = addMerged(alwaysGroup, propsDarkParts, propsDarkMat, 'luxury_editorial_props');
  const bedStyleMesh = addMerged(alwaysGroup, bedStyleParts, bedStyleMat, 'luxury_bed_styling');

  // Non-destructive Uber PBR batch directly on root (sibling of alwaysGroup, keeping <= 6 children on alwaysGroup)
  const alwaysOpaquePbr: THREE.Mesh[] = ([baseboardMesh, propsMesh, bedStyleMesh] as Array<THREE.Mesh | null>).filter((m): m is THREE.Mesh => m !== null);
  if (alwaysOpaquePbr.length >= 2) {
    const batch = buildNonDestructiveMergedBatch(alwaysOpaquePbr, alwaysGroup, { enableOpaquePbrUberBatch: true, unifyOpaqueReceiveShadow: true });
    if (batch.batchedSources.length >= 2) {
      ownedGeos.push(...batch.createdGeometries);
      for (const s of batch.batchedSources) s.layers.set(2);
      batch.group.name = 'luxury_always_pbr_batch';
      root.add(batch.group);
    } else for (const g of batch.createdGeometries) g.dispose();
  }

  // 6. FP-only brass fixtures & globes
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xd8bd8d, emissive: new THREE.Color(0x6e4f24), emissiveIntensity: 0.32, roughness: 0.28, metalness: 0.82, envMapIntensity: 0.95, side: THREE.DoubleSide });
  const globeMat = new THREE.MeshStandardMaterial({ color: 0xfff3dc, emissive: new THREE.Color(0xffca7a), emissiveIntensity: 1.65, roughness: 0.26, metalness: 0, toneMapped: false });
  ownedMats.push(brassMat, globeMat);
  addMerged(firstPersonOnlyGroup, brassFixtureParts, brassMat, 'fp_luxury_brass_fixtures');
  const globesMesh = addMerged(firstPersonOnlyGroup, globeFixtureParts, globeMat, 'fp_luxury_fixture_globes', { receiveShadow: false });

  // 7. Twilight exterior window backdrop
  const skyParts: THREE.BufferGeometry[] = [];
  const wallMap = new Map(compiled.spec.walls.map((w) => [w.id, w]));
  for (const op of compiled.spec.openings) {
    if (op.type !== 'standard_window' && op.type !== 'bay_window' && op.type !== 'floor_window') continue;
    const wall = wallMap.get(op.wallId);
    if (!wall || wall.type !== 'exterior') continue;
    const wg = getWallGeometry(wall, compiled.standards), dim = getOpeningDimensions(op, compiled.standards);
    const cxMm = wall.start[0] + wg.tx * op.offsetAlongWall, cyMm = wall.start[1] + wg.ty * op.offsetAlongWall;
    const dotR = (compiled.boundsMm.centerX - cxMm) * wg.normalRight[0] + (compiled.boundsMm.centerY - cyMm) * wg.normalRight[1];
    const outN = dotR >= 0 ? wg.normalLeft : wg.normalRight, inN = dotR >= 0 ? wg.normalRight : wg.normalLeft;
    const distOut = wg.thickness * 0.5 + 28;
    pushTransformed(skyParts, new THREE.PlaneGeometry(mm(dim.width) + 0.06, mm(dim.height) + 0.06),
      [mm(cxMm + outN[0] * distOut), mm(dim.sillHeight + dim.height * 0.5), mm(cyMm + outN[1] * distOut)], facingToRotationY(inN[0], inN[1]), true);
  }
  const skyTex = getBlueHourTwilightTexture();
  const twilightMat = new THREE.MeshBasicMaterial({ color: skyTex ? 0xffffff : 0x26446e, ...(skyTex ? { map: skyTex } : {}), side: THREE.FrontSide, depthWrite: true, fog: false });
  ownedMats.push(twilightMat);
  const twilightMesh = addMerged(firstPersonOnlyGroup, skyParts, twilightMat, 'fp_twilight_window_sky', { receiveShadow: false });

  let currentTheme: StudioTheme = 'night', fpActive = false, lastThemeApplied: StudioTheme | null = null, lastSmartRef: SmartHomeState | null = null;
  root.updateMatrixWorld(true);
  root.traverse((o) => { o.matrixAutoUpdate = false; });

  const syncSkyVisibility = () => {
    if (!twilightMesh) return;
    twilightMesh.visible = fpActive && (currentTheme === 'night' || currentTheme === 'sunset');
    if (twilightMesh.visible) twilightMat.color.setHex(currentTheme === 'sunset' ? 0xd9c2b8 : 0xffffff);
  };

  return {
    root, alwaysGroup, firstPersonOnlyGroup,
    setFirstPersonActive(active) { fpActive = active; firstPersonOnlyGroup.visible = active; syncSkyVisibility(); },
    updateTheme(theme) {
      if (theme === lastThemeApplied) return;
      lastThemeApplied = theme; currentTheme = theme;
      contactMat.opacity = theme === 'night' ? 0.64 : theme === 'sunset' ? 0.54 : 0.44;
      syncSkyVisibility();
    },
    updateSmartState(state) {
      if (!globesMesh || state === lastSmartRef) return;
      lastSmartRef = state;
      const anyMainLit = state.lights.some((l) => l.on && l.brightness > 15);
      const anyStripLit = state.lightStrips.some((s) => s.on && s.brightness > 20);
      const maxBright = state.lights.reduce((acc, l) => (l.on ? Math.max(acc, l.brightness) : acc), 0);
      if (anyMainLit) {
        globeMat.emissive.setHex(0xffc978); globeMat.emissiveIntensity = 0.75 + clamp(maxBright / 100, 0.25, 1) * 1.15; globeMat.color.setHex(0xfff4de);
      } else if (anyStripLit) {
        globeMat.emissive.setHex(0xf4a850); globeMat.emissiveIntensity = 0.32; globeMat.color.setHex(0xe8d4b8);
      } else {
        globeMat.emissive.setHex(0x000000); globeMat.emissiveIntensity = 0; globeMat.color.setHex(0x8a8780);
      }
    },
    dispose() {
      for (const g of ownedGeos) g.dispose();
      for (const m of ownedMats) m.dispose();
      for (const t of ownedTexs) t.dispose();
      root.clear();
    },
  };
}
