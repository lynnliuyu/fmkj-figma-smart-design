import * as THREE from 'three';
import { createArchitecturalPolishController, type ArchitecturalPolishController } from './architecturalPolish';
import {
  GLB_ASSET_OVERRIDES, isGlbUrlCached, loadCachedRawGlbPrototype, loadNormalizedGlbAsset,
  type GlbAssetMapping, type GlbLoadingProgressSnapshot,
} from './glbAdapter';
import {
  createMepGlbInstancer, MEP_GLB_ASSET_OVERRIDES,
  type MepGlbAssetMapping, type MepGlbInstancerController, type MepGlbInstancingStats, type PendingMepGlbInstance,
} from './mepGlbInstancer';
import { isRecessedCeilingLightAsset, syncBuiltCeilingItemsY } from './ceilingFlushSync';
import { disposeObjectGeometries, mm, type EmbeddedStripZone } from './geometryUtils';
import {
  applyFixtureDiffuserStates, rebindGlbWarmGlowDiffusers,
  type FixtureDiffuserEntry, type FixtureSyncSnapshot,
} from './fixtureLightingSync';
import { buildNonDestructiveMergedBatch, mergeGroupMeshesByMaterial } from './meshMerge';
import { cancelPendingOpeningBatchRefresh } from './openingGlbAssembler';
export { enforceIndoorFurnitureSafetyNet } from './furniturePlacementGuard';
import { enhanceGarageDoubleBayItems } from './garageAutoBay';
import { disposePoolWaterRigs, updatePoolWaterRigs } from './poolWaterBuilder';
import { getPolygonAreaSqm, getPolygonCentroid, getWallGeometry, solvePlacements } from './placementSolver';
import { resolveStandards } from './standards';
import { getLightStripEntityIdForSpec } from '../eevee/polylineStripCompiler';
import { validateFloorPlan } from './validator';
import {
  applyGarageDoorOpenFraction, buildArchitecture, computeGarageDoorClearanceFraction,
  computeGarageDoorClearanceVolumeBox3, resolveGarageDoorOrientation,
  type ArchitectureBuildResult, type GarageDoorKinematics,
} from './wallBuilder';
import type {
  AcDesignMode, AssetDefinition, CompiledFloorPlan, FloorPlanSpec, ItemSpec,
  LightingDesignMode, ResolvedItem, StudioTheme, WhiteModelMaterials, ZonePresetDefinition,
} from './types';

export interface SceneBuildContext {
  getAsset: (assetId: string) => AssetDefinition | undefined;
  getPreset: (presetId: string) => ZonePresetDefinition | undefined;
}

export function compileFloorPlan(spec: FloorPlanSpec, ctx: SceneBuildContext): CompiledFloorPlan {
  const standards = resolveStandards(spec.meta.standards);
  const mergedMap = new Map<string, ItemSpec>();
  for (const zone of spec.zones ?? []) {
    const preset = ctx.getPreset(zone.presetId);
    if (!preset) continue;
    for (const item of preset.expand(zone, spec, standards)) {
      mergedMap.set(item.id, { ...item, sourceZoneId: zone.id, roomId: item.roomId ?? zone.roomId });
    }
  }
  for (const item of spec.items) mergedMap.set(item.id, item);

  const allItems = enhanceGarageDoubleBayItems(spec, Array.from(mergedMap.values()), standards);
  const { resolved, missingAssetItems } = solvePlacements(spec, allItems, standards, ctx.getAsset);
  const issues = validateFloorPlan(spec, resolved, missingAssetItems, standards);

  const roomMetrics = spec.rooms.map((r) => ({
    id: r.id, name: r.name, type: r.type,
    areaSqm: Number(getPolygonAreaSqm(r.polygon).toFixed(1)),
    centroidMm: getPolygonCentroid(r.polygon),
    ceilingHeightMm: r.ceilingHeight ?? (r.isWetArea || r.type === 'kitchen' || r.type === 'bathroom'
      ? standards.architecture.wetAreaCeilingHeight : standards.architecture.ceilingHeight),
  }));

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  const expand = (x: number, y: number) => {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  };
  for (const w of spec.walls) { expand(w.start[0], w.start[1]); expand(w.end[0], w.end[1]); }
  for (const r of spec.rooms) for (const [px, py] of r.polygon) expand(px, py);
  if (!Number.isFinite(minX)) { minX = 0; maxX = 6000; minY = 0; maxY = 6000; }

  return {
    spec, standards, resolvedItems: resolved, issues, roomMetrics,
    boundsMm: { minX, maxX, minY, maxY, width: maxX - minX, depth: maxY - minY, centerX: (minX + maxX) / 2, centerY: (minY + maxY) / 2 },
  };
}

export interface FixtureLightStateSample { roomId: string; on: boolean; brightness: number; kelvin: number; }
export interface EmbeddedLightStripStateSample { id?: string; zone: EmbeddedStripZone | string; on: boolean; brightness: number; kelvin: number; }

export interface VehiclePhysicalDoorwayStatus {
  itemId: string; openingId: string | null; inDoorway: boolean; waitingForDoor: boolean;
  driveProgress: number; clearedOutside?: boolean; settledHome: boolean; settledAway: boolean;
}

export function computeVehicleOpacityFromDriveProgress(
  driveProgress: number,
  waitOutsideProgress: number,
  presence: 'parked_home' | 'arriving' | 'departing' | 'away'
): { opacity: number; visible: boolean } {
  const p = Math.max(0, Math.min(1, Number.isFinite(driveProgress) ? driveProgress : 0));
  if (presence === 'away' && p >= 0.99) return { opacity: 0, visible: false };
  const fadeStart = Math.max(0.5, Math.min(0.92, waitOutsideProgress + 0.02));
  if (p <= fadeStart) return { opacity: 1, visible: true };
  const t = Math.max(0, Math.min(1, (p - fadeStart) / Math.max(0.05, 1 - fadeStart)));
  const opacity = Math.max(0, Math.min(1, (1 - t) * (1 - t)));
  if (opacity <= 0.008 && (presence === 'away' || presence === 'departing')) return { opacity: 0, visible: false };
  return { opacity, visible: true };
}

function applyVehicleGroupOpacity(carModel: THREE.Object3D, itemId: string, opacity: number): void {
  const isOpaque = opacity >= 0.995;
  const ownedList: THREE.Material[] = Array.isArray(carModel.userData.ownedMaterials) ? (carModel.userData.ownedMaterials as THREE.Material[]) : [];
  const ownedSet = new Set<THREE.Material>(ownedList);
  let ownedModified = false;

  const ensureOwnedInstance = (mat: THREE.Material): THREE.Material => {
    if (ownedSet.has(mat) || mat.userData.__vehicleInstanceClonedFor === itemId) return mat;
    const cloned = mat.clone();
    cloned.userData = { ...cloned.userData, __vehicleInstanceClonedFor: itemId };
    ownedList.push(cloned); ownedSet.add(cloned); ownedModified = true;
    return cloned;
  };

  const applyOne = (mat: THREE.Material): THREE.Material => {
    const targetMat = isOpaque && mat.userData.__origTransparent === undefined ? mat : ensureOwnedInstance(mat);
    if (targetMat.userData.__origTransparent === undefined) {
      targetMat.userData.__origTransparent = targetMat.transparent;
      targetMat.userData.__origDepthWrite = targetMat.depthWrite;
      targetMat.userData.__origOpacity = targetMat.opacity;
    }
    const origTrans = Boolean(targetMat.userData.__origTransparent);
    const origDW = targetMat.userData.__origDepthWrite !== undefined ? Boolean(targetMat.userData.__origDepthWrite) : true;
    const origOp = typeof targetMat.userData.__origOpacity === 'number' ? (targetMat.userData.__origOpacity as number) : 1;

    if (isOpaque) {
      if (targetMat.transparent !== origTrans || targetMat.depthWrite !== origDW || Math.abs(targetMat.opacity - origOp) > 1e-4) {
        targetMat.transparent = origTrans; targetMat.depthWrite = origDW; targetMat.opacity = origOp; targetMat.needsUpdate = true;
      }
    } else {
      const changedMode = !targetMat.transparent || targetMat.depthWrite;
      targetMat.transparent = true; targetMat.depthWrite = false; targetMat.opacity = Math.max(0, Math.min(1, origOp * opacity));
      if (changedMode) targetMat.needsUpdate = true;
    }
    return targetMat;
  };

  carModel.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (obj.userData?.isShadowProxy === true) { obj.castShadow = opacity > 0.35; return; }
    if (Array.isArray(obj.material)) obj.material = obj.material.map(applyOne);
    else if (obj.material) obj.material = applyOne(obj.material);
  });
  if (ownedModified) carModel.userData.ownedMaterials = ownedList;
}

export interface BuiltThreeFloorPlan {
  root: THREE.Group;
  architecture: ArchitectureBuildResult;
  architecturalPolish: ArchitecturalPolishController;
  itemGroups: Map<string, { group: THREE.Group; resolved: ResolvedItem }>;
  syncCutawayWallAttachments: (cutWallIds: Set<string>, cutHeightMm: number) => void;
  setLayerVisibility: (layers: { architecture: boolean; furniture: boolean; mep: boolean; edges: boolean }) => void;
  setLightingDesignMode: (mode: LightingDesignMode) => void;
  setAcDesignMode: (mode: AcDesignMode) => void;
  syncFixtureLights: (lights: FixtureLightStateSample[], theme: StudioTheme, mepHighlight: boolean) => void;
  syncEmbeddedLightStrips: (strips: EmbeddedLightStripStateSample[], theme: StudioTheme) => void;
  setItemColorOverride: (itemId: string, colorHex: string | null) => void;
  getOpeningPickables: () => THREE.Object3D[];
  getGarageDoorActualOpenFraction: (openingId?: string) => number;
  getVehicleDoorwayStatuses: () => VehiclePhysicalDoorwayStatus[];
  syncOpeningStates: (openByOpeningId: ReadonlyMap<string, boolean | number>, lerpFactor?: number) => boolean;
  syncVehicleStates: (
    vehicles: ReadonlyArray<{
      itemId: string; presence: 'parked_home' | 'arriving' | 'departing' | 'away';
      headlightsOn: boolean; cabinPrecondition: 'off' | 'cooling' | 'heating'; drivewayOffsetM?: number;
    }>,
    dtSec?: number,
    snapImmediate?: boolean
  ) => boolean;
  syncEvChargerStates: (
    chargers: ReadonlyArray<{ itemId: string; connected: boolean; charging: boolean; powerKw: number }>,
    elapsedSec?: number
  ) => void;
  hasSwimmingPool?: boolean;
  syncPoolWater?: (elapsedSec: number, theme: StudioTheme, lights?: readonly FixtureLightStateSample[]) => void;
  setSettledBatchEnabled?: (enabled: boolean) => void;
  prewarmSettledBatch?: () => void;
  getSettledBatchGroup?: () => THREE.Group | null;
  invalidateSettledBatch?: () => void;
  getSettledBatchStats?: () => { active: boolean; toggleCount: number };
  getMepInstancingStats?: () => MepGlbInstancingStats;
  syncMepInstancing?: () => void;
  setFirstPersonCeilingMode?: (active: boolean) => void;
  getLoadedGlbCount: () => number;
  glbReadyPromise: Promise<GlbLoadingProgressSnapshot>;
  disposeDynamicMaterials: () => void;
}

export type AssetMaterialGroup = 'device' | 'cabinet' | 'furniture';

const INTERACTIVE_SMART_APPLIANCE_IDS = new Set([
  'tv_wall', 'fridge_double', 'washer_dryer', 'range_hood', 'air_purifier', 'toilet_standard', 'shower_set', 'ev_charger_wallbox',
]);
const DEVICE_ASSET_IDS = new Set([...INTERACTIVE_SMART_APPLIANCE_IDS, 'shower_enclosure', 'car_sedan']);
export const isInteractiveDeviceAsset = (asset: AssetDefinition): boolean =>
  asset.category === 'mep' || INTERACTIVE_SMART_APPLIANCE_IDS.has(asset.id);

const LIGHTING_ASSET_IDS = new Set(['ceiling_light', 'pendant_light']);
const SANITARY_ASSET_IDS = new Set(['toilet_standard', 'shower_set', 'shower_enclosure']);
const BED_ASSET_IDS = new Set(['bed_double', 'bed_single', 'bed_master_king', 'bed_guest_minimal']);
const SOFA_ASSET_IDS = new Set(['sofa_curved', 'sofa_3seat', 'sofa_l_shape', 'armchair', 'bed_bench', 'patio_lounge_chair', 'shoe_bench']);
const RUG_ASSET_IDS = new Set(['rug_rect', 'rug_round']);
const TABLE_STONE_ASSET_IDS = new Set(['dining_table', 'dining_table_round', 'island_dining_combo', 'kitchen_island', 'coffee_table_round_set', 'coffee_table_rect', 'side_table_round', 'outdoor_table_round']);
const WOOD_CASE_ASSET_IDS = new Set(['desk_study', 'nightstand', 'tea_table', 'dressing_table']);
const PLANT_ASSET_IDS = new Set(['indoor_planter', 'potted_plant', 'courtyard_tree']);
const KITCHEN_CABINET_IDS = new Set(['kitchen_tall_cabinet', 'kitchen_wall_cabinet', 'kitchen_base_cabinet', 'kitchen_sink_cabinet', 'kitchen_stove_cabinet']);
const WARDROBE_CABINET_IDS = new Set(['wardrobe', 'wardrobe_l_corner']);
const WOOD_CABINET_IDS = new Set(['tv_console', 'bathroom_vanity', 'double_vanity', 'sideboard']);
const CABINET_ASSET_IDS = new Set([...KITCHEN_CABINET_IDS, ...WARDROBE_CABINET_IDS, ...WOOD_CABINET_IDS, 'entry_cabinet', 'bookshelf', 'mirror_cabinet']);

const embeddedStripKelvinToHex = (k: number) => (k <= 2850 ? 0xffb866 : k <= 3350 ? 0xffcb82 : k <= 4000 ? 0xffe1b4 : 0xf1f5f9);

export function classifyAssetMaterialGroup(asset: AssetDefinition): AssetMaterialGroup {
  if (asset.category === 'mep' || DEVICE_ASSET_IDS.has(asset.id)) return 'device';
  return CABINET_ASSET_IDS.has(asset.id) ? 'cabinet' : 'furniture';
}

interface EmbeddedLightStripEntry { itemId: string; zone: EmbeddedStripZone | 'ceiling_cove'; stripId?: string; material: THREE.MeshStandardMaterial; }
interface EmbeddedHardwareMats { housing: THREE.MeshStandardMaterial; showcaseFrame: THREE.MeshStandardMaterial; }

const isProtectedEmbeddedMesh = (obj: THREE.Mesh): boolean => Boolean(
  obj.userData?.isEmbeddedLightStrip || obj.userData?.isEmbeddedLightHousing || obj.userData?.isShowcaseFrame || obj.userData?.isDynamicPart
);

function createDynamicStripMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: 0x454a54, emissive: 0xffd79b, emissiveIntensity: 0, roughness: 0.22, metalness: 0.04 });
  mat.userData.dynamicEmissive = true;
  return mat;
}

function bindEmbeddedStripMeshes(
  root: THREE.Object3D, resolved: ResolvedItem, embeddedStrips: EmbeddedLightStripEntry[],
  hardwareMats: EmbeddedHardwareMats, sharedZoneMats: Map<EmbeddedStripZone, THREE.MeshStandardMaterial>,
  sharedPointStripMats: Map<string, THREE.MeshStandardMaterial>
): void {
  const itemId = resolved.spec.id;
  const assignOverlay = (obj: THREE.Mesh, mat: THREE.Material) => {
    obj.material = mat; obj.castShadow = obj.receiveShadow = false; obj.renderOrder = 3;
  };
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (obj.userData?.isLightStripDiffuser) {
      const stripId = getLightStripEntityIdForSpec(resolved.spec);
      let stripMat = sharedPointStripMats.get(stripId);
      if (!stripMat) {
        stripMat = createDynamicStripMaterial();
        sharedPointStripMats.set(stripId, stripMat);
        embeddedStrips.push({ itemId, zone: 'ceiling_cove', stripId, material: stripMat });
      }
      assignOverlay(obj, stripMat);
    } else if (obj.userData?.isEmbeddedLightStrip) {
      const zone = (obj.userData.embeddedStripZone as EmbeddedStripZone | undefined) ?? 'cabinet_under';
      let stripMat = sharedZoneMats.get(zone);
      if (!stripMat) {
        stripMat = createDynamicStripMaterial();
        sharedZoneMats.set(zone, stripMat);
        embeddedStrips.push({ itemId, zone, material: stripMat });
      }
      assignOverlay(obj, stripMat);
    } else if (obj.userData?.isEmbeddedLightHousing) assignOverlay(obj, hardwareMats.housing);
    else if (obj.userData?.isShowcaseFrame) assignOverlay(obj, hardwareMats.showcaseFrame);
  });
}

function applyCategoryMaterialTheme(
  root: THREE.Object3D, resolved: ResolvedItem, materials: WhiteModelMaterials,
  fixtureDiffusers: FixtureDiffuserEntry[], embeddedStrips: EmbeddedLightStripEntry[],
  hardwareMats: EmbeddedHardwareMats, sharedZoneMats: Map<EmbeddedStripZone, THREE.MeshStandardMaterial>,
  sharedPointStripMats: Map<string, THREE.MeshStandardMaterial>
): AssetMaterialGroup {
  const asset = resolved.asset;
  const group = classifyAssetMaterialGroup(asset);
  bindEmbeddedStripMeshes(root, resolved, embeddedStrips, hardwareMats, sharedZoneMats, sharedPointStripMats);

  const glassMat = materials.get('glass'), mepMat = materials.get('mep'), mepHiMat = materials.get('mepHighlight');
  const metalMat = materials.get('metal'), furnMat = materials.get('furniture'), furnSoftMat = materials.get('furnitureSoft');
  const furnAccentMat = materials.get('furnitureAccent'), woodLightMat = materials.get('woodLight'), plantMat = materials.get('plant');
  const accentSrc = new Set<THREE.Material>([furnAccentMat, metalMat]);

  const walkMeshes = (fn: (obj: THREE.Mesh, cur: THREE.Material) => void, skipEmbedded = true) => {
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || (skipEmbedded && isProtectedEmbeddedMesh(obj))) return;
      fn(obj, obj.material as THREE.Material);
    });
  };

  if (group === 'furniture') {
    if (BED_ASSET_IDS.has(asset.id)) {
      const rl = (resolved.spec.roomId ?? '').toLowerCase();
      const isMaster = asset.id === 'bed_master_king' || asset.id === 'bed_double' || rl.includes('master') || rl.includes('主卧');
      const frameMat = materials.get('bedFrame'), linensMat = materials.get('bedLinens'), throwMat = materials.get(isMaster ? 'bedThrowMaster' : 'bedThrowGuest');
      walkMeshes((obj, cur) => {
        if (cur === woodLightMat) return;
        if (cur === furnAccentMat) obj.material = throwMat;
        else if (cur === furnSoftMat) obj.material = linensMat;
        else if (cur === furnMat) obj.material = frameMat;
      });
    } else if (SOFA_ASSET_IDS.has(asset.id)) {
      const sofaMat = materials.get('sofaFabric'), pillowMat = materials.get('sofaPillow');
      walkMeshes((obj, cur) => {
        if (cur === woodLightMat || cur === metalMat) return;
        if (cur === furnAccentMat) obj.material = pillowMat;
        else if (cur === furnSoftMat || cur === furnMat) obj.material = sofaMat;
      });
    } else if (RUG_ASSET_IDS.has(asset.id)) {
      const rugMat = materials.get('rugFabric');
      walkMeshes((obj) => { obj.material = rugMat; });
    } else if (TABLE_STONE_ASSET_IDS.has(asset.id)) {
      const stoneMat = materials.get('stoneCounter'), walnutMat = materials.get('woodWalnut'), chromeMat = materials.get('sanitaryMetal');
      const isIsland = asset.id === 'island_dining_combo' || asset.id === 'kitchen_island';
      const isRound = asset.id === 'coffee_table_round_set' || asset.id === 'side_table_round' || asset.id === 'dining_table_round' || asset.id === 'outdoor_table_round';
      walkMeshes((obj, cur) => {
        if (cur === glassMat) return;
        if (cur === metalMat) obj.material = chromeMat;
        else if (isIsland && cur === furnAccentMat) obj.material = stoneMat;
        else if (isRound && (cur === furnAccentMat || cur === woodLightMat)) obj.material = walnutMat;
        else if (cur === furnMat) obj.material = isIsland ? materials.get('cabinetKitchen') : stoneMat;
      });
    } else if (WOOD_CASE_ASSET_IDS.has(asset.id)) {
      const walnutMat = materials.get('woodWalnut'), chromeMat = materials.get('sanitaryMetal');
      walkMeshes((obj, cur) => {
        if (cur === metalMat) obj.material = chromeMat;
        else if (cur === furnAccentMat || cur === furnMat) obj.material = walnutMat;
      });
    } else if (asset.id === 'office_chair' || asset.id === 'dining_chair' || asset.id === 'bar_stool') {
      const fabricMat = materials.get('sofaFabric'), walnutMat = materials.get('woodWalnut'), chromeMat = materials.get('sanitaryMetal');
      walkMeshes((obj, cur) => {
        if (cur === metalMat) obj.material = chromeMat;
        else if (cur === furnSoftMat) obj.material = fabricMat;
        else if (cur === furnAccentMat) obj.material = walnutMat;
      });
    } else if (PLANT_ASSET_IDS.has(asset.id)) {
      const potStoneMat = materials.get('stoneCounter'), soilWalnutMat = materials.get('woodWalnut');
      walkMeshes((obj, cur) => {
        if (cur === plantMat) return;
        if (cur === furnAccentMat) obj.material = soilWalnutMat;
        else if (cur === furnMat || cur === furnSoftMat) obj.material = potStoneMat;
      });
    } else if (asset.id === 'bathtub') {
      const ceramicMat = materials.get('sanitaryCeramic'), chromeMat = materials.get('sanitaryMetal');
      walkMeshes((obj, cur) => {
        if (cur === chromeMat || cur === furnSoftMat || cur.name.startsWith('Bath_') || obj.name === 'bathWaterSurface') return;
        obj.material = accentSrc.has(cur) ? chromeMat : ceramicMat;
      });
    } else if (asset.id === 'floor_lamp') {
      const stoneMat = materials.get('stoneCounter'), lampMetalMat = materials.get('lightingMetal'), diffuserMat = materials.get('lightingDiffuser');
      walkMeshes((obj, cur) => {
        if (cur === metalMat) obj.material = lampMetalMat;
        else if (cur === furnMat) obj.material = stoneMat;
        else if (cur === furnSoftMat) obj.material = diffuserMat;
      });
    }
    return group;
  }

  if (group === 'cabinet') {
    if (KITCHEN_CABINET_IDS.has(asset.id)) {
      const kitchenCabMat = materials.get('cabinetKitchen'), sanitaryMetalMat = materials.get('sanitaryMetal'), frameDarkMat = materials.get('windowFrame');
      const preserved = new Set<THREE.Material>([kitchenCabMat, materials.get('stoneCounter'), materials.get('applianceGunmetal'), sanitaryMetalMat, frameDarkMat, glassMat]);
      walkMeshes((obj, cur) => {
        if (!preserved.has(cur)) obj.material = cur === metalMat ? sanitaryMetalMat : accentSrc.has(cur) ? frameDarkMat : kitchenCabMat;
        obj.castShadow = obj.receiveShadow = true;
      });
      return group;
    }
    const cabMat = materials.get(WARDROBE_CABINET_IDS.has(asset.id) ? 'cabinetWardrobe' : WOOD_CABINET_IDS.has(asset.id) ? 'cabinetWood' : 'cabinet');
    const cabAccentMat = materials.get('cabinetAccent'), sanitaryMetalMat = materials.get('sanitaryMetal'), sanitaryCeramicMat = materials.get('sanitaryCeramic');
    const isBathVanity = asset.id === 'bathroom_vanity' || asset.id === 'double_vanity';
    walkMeshes((obj, cur) => {
      if (cur === glassMat || cur.name.startsWith('Bath_') || cur.name.startsWith('VillaOutdoor_')) return;
      if (isBathVanity && (cur === metalMat || cur === furnSoftMat)) {
        obj.material = cur === metalMat ? sanitaryMetalMat : sanitaryCeramicMat;
        obj.castShadow = obj.receiveShadow = true;
        return;
      }
      obj.material = accentSrc.has(cur) ? cabAccentMat : cabMat;
      obj.castShadow = false; obj.receiveShadow = true; obj.renderOrder = 2;
    });
    return group;
  }

  if (asset.id === 'car_sedan' || asset.id === 'ev_charger_wallbox' || asset.id === 'wall_boiler' || asset.id === 'light_strip_bar') return group;

  if (LIGHTING_ASSET_IDS.has(asset.id)) {
    const lightMetal = asset.id === 'pendant_light' ? materials.get('lightingMetal') : metalMat;
    const instanceDiffuser = (materials.get('lightingDiffuser') as THREE.MeshStandardMaterial).clone();
    instanceDiffuser.transparent = true; instanceDiffuser.opacity = 0.45; instanceDiffuser.depthWrite = false;
    fixtureDiffusers.push({ itemId: resolved.spec.id, roomId: resolved.spec.roomId ?? '', material: instanceDiffuser });
    walkMeshes((obj, cur) => {
      if (cur === glassMat || cur === mepHiMat) return;
      obj.material = cur === mepMat ? instanceDiffuser : lightMetal;
      obj.castShadow = obj.receiveShadow = false;
    }, false);
    return group;
  }

  const applyDevicePair = (
    body: THREE.Material, trim: THREE.Material, castShadow: boolean,
    opts?: { skipMepHi?: boolean; skipMep?: boolean; matchMetalOnly?: boolean; preserveBody?: THREE.Material }
  ) => {
    walkMeshes((obj, cur) => {
      if (cur === glassMat || (opts?.skipMepHi && cur === mepHiMat) || (opts?.skipMep && cur === mepMat)) return;
      obj.material = opts?.preserveBody ? (cur === opts.preserveBody ? opts.preserveBody : body) : (opts?.matchMetalOnly ? cur === metalMat : accentSrc.has(cur)) ? trim : body;
      obj.castShadow = castShadow; obj.receiveShadow = true;
    }, false);
  };

  if (asset.id === 'shower_enclosure') {
    const frameDark = materials.get('windowFrame');
    const stoneCurb = materials.get('stoneCounter');
    const brushedMetal = materials.get('sanitaryMetal');
    const preserved = new Set<THREE.Material>([frameDark, stoneCurb, brushedMetal, glassMat]);
    walkMeshes((obj, cur) => {
      if (cur.name.startsWith('Bath_') || preserved.has(cur)) return;
      obj.material = accentSrc.has(cur) ? frameDark : stoneCurb;
      obj.castShadow = true; obj.receiveShadow = true;
    }, false);
    return group;
  }

  if (SANITARY_ASSET_IDS.has(asset.id)) applyDevicePair(materials.get('sanitaryCeramic'), materials.get('sanitaryMetal'), true);
  else if (asset.id === 'fridge_double') applyDevicePair(materials.get('fridgeBody'), materials.get('fridgeTrim'), true);
  else if (asset.id === 'washer_dryer') applyDevicePair(materials.get('applianceMist'), materials.get('applianceGunmetal'), true);
  else if (asset.id === 'range_hood') applyDevicePair(materials.get('applianceGunmetal'), materials.get('sanitaryMetal'), false);
  else if (asset.id === 'tv_wall') applyDevicePair(materials.get('deviceAccent'), materials.get('applianceGunmetal'), false, { matchMetalOnly: true });
  else if (asset.id === 'ac_wall_indoor') applyDevicePair(materials.get('device'), metalMat, false, { skipMepHi: true });
  else if (asset.id === 'wifi_ac_router' || asset.id === 'wifi_ceiling_ap' || asset.id === 'wifi_ap_panel') {
    const gunmetal = materials.get('applianceGunmetal');
    applyDevicePair(materials.get('device'), gunmetal, false, { skipMepHi: true, preserveBody: gunmetal });
  } else applyDevicePair(materials.get('device'), metalMat, false, { skipMepHi: true, skipMep: true });
  return group;
}

export interface BuildThreeFloorPlanOptions {
  skipEdges?: boolean;
  skipCutGroup?: boolean;
  skipOpeningGlbs?: boolean;
  glbOverrides?: Record<string, GlbAssetMapping>;
  mepGlbOverrides?: Record<string, MepGlbAssetMapping>;
  onGlbProgress?: (snapshot: GlbLoadingProgressSnapshot) => void;
  onGlbAssetSwapped?: (info: { itemId: string; assetId: string; group: THREE.Group; glbGroup: THREE.Group; fromCache: boolean }) => void;
}

export function resolveVehicleInwardNormal2D(
  compiled: CompiledFloorPlan, itemXMm: number, itemYMm: number, fallbackRotationRad: number
): [number, number] {
  const wallById = new Map(compiled.spec.walls.map((w) => [w.id, w]));
  let bestNormal: [number, number] | null = null, bestDistSq = Number.POSITIVE_INFINITY;
  for (const opening of compiled.spec.openings) {
    if (opening.type !== 'garage_door') continue;
    const hostWall = wallById.get(opening.wallId);
    if (!hostWall) continue;
    const orient = resolveGarageDoorOrientation(opening, getWallGeometry(hostWall, compiled.standards), compiled.spec.rooms, compiled.boundsMm);
    const dSq = (itemXMm - orient.openingCenterMm[0]) ** 2 + (itemYMm - orient.openingCenterMm[1]) ** 2;
    if (dSq < bestDistSq) { bestDistSq = dSq; bestNormal = orient.inwardNormal2D; }
  }
  return bestNormal ?? [Math.sin(fallbackRotationRad), Math.cos(fallbackRotationRad)];
}

interface SubBatchSlot {
  group: THREE.Group | null;
  sources: THREE.Mesh[];
  geos: THREE.BufferGeometry[];
  dirty: boolean;
}

function clearSubBatchSlot(root: THREE.Group, slot: SubBatchSlot): void {
  for (const m of slot.sources) { if (!m.userData?.mepInstancedPickProxy) m.layers.set(0); }
  if (slot.group) { root.remove(slot.group); slot.group = null; }
  for (const g of slot.geos) g.dispose();
  slot.geos = []; slot.sources = []; slot.dirty = true;
}

function syncSubBatchSlot(
  root: THREE.Group,
  slot: SubBatchSlot,
  enabled: boolean,
  name: string,
  minBatchedSources: number,
  collect: () => THREE.Mesh[]
): void {
  if (!enabled) {
    if (slot.group) { for (const m of slot.sources) { if (!m.userData?.mepInstancedPickProxy) m.layers.set(0); } slot.group.visible = false; }
    return;
  }
  if (!slot.dirty && slot.group) {
    for (const m of slot.sources) m.layers.set(2);
    slot.group.visible = true;
    return;
  }
  clearSubBatchSlot(root, slot);
  const candidates = collect();
  if (candidates.length >= 2) {
    const built = buildNonDestructiveMergedBatch(candidates, root, { enableOpaquePbrUberBatch: true, unifyOpaqueReceiveShadow: true });
    if (built.batchedSources.length >= minBatchedSources) {
      slot.group = built.group;
      slot.group.name = name;
      slot.sources = built.batchedSources;
      slot.geos = built.createdGeometries;
      root.add(slot.group);
      slot.group.updateMatrixWorld(true);
      slot.group.traverse((o) => { o.matrixAutoUpdate = false; });
      for (const m of slot.sources) m.layers.set(2);
      slot.group.visible = true;
    } else {
      for (const g of built.createdGeometries) g.dispose();
    }
  }
  slot.dirty = false;
}

export function buildThreeFloorPlan(
  compiled: CompiledFloorPlan,
  materials: WhiteModelMaterials,
  options?: BuildThreeFloorPlanOptions
): BuiltThreeFloorPlan {
  const root = new THREE.Group();
  root.name = `floorplan_${compiled.spec.meta.id}`;

  const architecture = buildArchitecture(compiled.spec, compiled.standards, compiled.boundsMm, materials, {
    skipCutGroup: options?.skipCutGroup,
    skipOpeningGlbs: options?.skipOpeningGlbs,
  });
  root.add(architecture.group);

  const itemsRoot = new THREE.Group();
  itemsRoot.name = 'items_root';
  const itemGroups = new Map<string, { group: THREE.Group; resolved: ResolvedItem }>();
  const fixtureDiffusers: FixtureDiffuserEntry[] = [];
  const embeddedStrips: EmbeddedLightStripEntry[] = [];
  const sharedEmbeddedZoneMats = new Map<EmbeddedStripZone, THREE.MeshStandardMaterial>();
  const sharedPointStripMats = new Map<string, THREE.MeshStandardMaterial>();
  const stripHitProxyGeos: THREE.BufferGeometry[] = [];
  const stripHitProxyMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false });
  const embeddedHardwareMats: EmbeddedHardwareMats = {
    housing: new THREE.MeshStandardMaterial({ color: 0x343942, roughness: 0.44, metalness: 0.56 }),
    showcaseFrame: new THREE.MeshStandardMaterial({ color: 0x3b4049, roughness: 0.34, metalness: 0.68 }),
  };
  const itemOverrideMaterials = new Map<string, THREE.Material[]>();
  const glassMat = materials.get('glass'), sanitaryMetalMat = materials.get('sanitaryMetal'), woodLightMat = materials.get('woodLight');

  const openingPivots: THREE.Object3D[] = [];
  const garageDoorPivots = new Map<string, { pivot: THREE.Object3D; kin: GarageDoorKinematics }>();
  architecture.group.traverse((obj) => {
    if (obj.userData?.openingPivot !== true) return;
    openingPivots.push(obj);
    if (obj.userData?.openingKind === 'garage_door') {
      const openingId = obj.userData.openingId as string | undefined;
      const kin = obj.userData.garageKinematics as GarageDoorKinematics | undefined;
      if (openingId && kin) garageDoorPivots.set(openingId, { pivot: obj, kin });
    }
  });
  const tmpCarBox = new THREE.Box3();
  const doorwayBoxScratch = new THREE.Box3();
  const vehicleDoorStatuses = new Map<string, VehiclePhysicalDoorwayStatus>();

  const findNearestGarageDoorPivot = (itemXMm: number, itemYMm: number) => {
    let best: { openingId: string; pivot: THREE.Object3D; kin: GarageDoorKinematics } | null = null;
    let bestDistSq = Number.POSITIVE_INFINITY;
    for (const [openingId, entry] of garageDoorPivots.entries()) {
      const dSq = (itemXMm - entry.kin.openingCenterMm[0]) ** 2 + (itemYMm - entry.kin.openingCenterMm[1]) ** 2;
      if (dSq < bestDistSq) { bestDistSq = dSq; best = { openingId, pivot: entry.pivot, kin: entry.kin }; }
    }
    return best;
  };

  const computeCarBodyWorldBox = (holder: THREE.Group, targetBox = tmpCarBox): THREE.Box3 => {
    holder.updateMatrixWorld(true);
    return targetBox.setFromObject(holder.children[0] ?? holder);
  };

  const inspectOpeningDoorwayOccupancy = (openingId: string): { occupied: boolean; requiredOpenFrac: number } => {
    const doorEntry = garageDoorPivots.get(openingId);
    if (!doorEntry) return { occupied: false, requiredOpenFrac: 0 };
    const doorwayBox = computeGarageDoorClearanceVolumeBox3(doorEntry.pivot, 0.02);
    if (doorwayBox.isEmpty()) return { occupied: false, requiredOpenFrac: 0 };
    let occupied = false, requiredOpenFrac = 0;
    for (const entry of itemGroups.values()) {
      if (entry.resolved.asset.id !== 'car_sedan') continue;
      const carBox = computeCarBodyWorldBox(entry.group);
      if (!carBox.isEmpty() && carBox.intersectsBox(doorwayBox)) {
        occupied = true;
        requiredOpenFrac = Math.max(requiredOpenFrac, computeGarageDoorClearanceFraction(doorEntry.kin, carBox.max.y, 0.08));
      }
    }
    return { occupied, requiredOpenFrac };
  };

  const applyItemColorOverrideInternal = (itemId: string, colorHex: string | null) => {
    const entry = itemGroups.get(itemId);
    if (!entry) return;
    itemOverrideMaterials.get(itemId)?.forEach((m) => m.dispose());
    itemOverrideMaterials.delete(itemId);

    if (!colorHex) {
      entry.group.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh) || isProtectedEmbeddedMesh(obj)) return;
        const base = obj.userData.__baseMaterial as THREE.Material | undefined;
        if (base) obj.material = base;
      });
      return;
    }

    const diffuserSet = new Set<THREE.Material>(fixtureDiffusers.filter((f) => f.itemId === itemId).map((f) => f.material));
    const nextClones: THREE.Material[] = [];
    const targetColor = new THREE.Color(colorHex);
    const isLightFixture = LIGHTING_ASSET_IDS.has(entry.resolved.asset.id);
    const isBed = BED_ASSET_IDS.has(entry.resolved.asset.id);

    entry.group.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || isProtectedEmbeddedMesh(obj)) return;
      if (!obj.userData.__baseMaterial) obj.userData.__baseMaterial = obj.material;
      const base = obj.userData.__baseMaterial as THREE.Material;
      if (base === glassMat || (isLightFixture && diffuserSet.has(base)) || (isBed && base === woodLightMat)) return;
      if (!isLightFixture && base === sanitaryMetalMat && !SANITARY_ASSET_IDS.has(entry.resolved.asset.id)) return;
      if (base instanceof THREE.MeshStandardMaterial) {
        const cloned = base.clone();
        cloned.color.copy(targetColor); cloned.needsUpdate = true;
        obj.material = cloned; nextClones.push(cloned);
      }
    });
    if (nextClones.length > 0) itemOverrideMaterials.set(itemId, nextClones);
  };

  const activeGlbOverrides = options?.glbOverrides ?? GLB_ASSET_OVERRIDES;
  const activeMepGlbOverrides = options?.mepGlbOverrides ?? (options?.glbOverrides === undefined ? MEP_GLB_ASSET_OVERRIDES : {});
  const pendingGlbTasks: Array<{ resolved: ResolvedItem; holder: THREE.Group; proceduralModel: THREE.Group; mapping: GlbAssetMapping }> = [];
  const pendingMepInstances: PendingMepGlbInstance[] = [];

  for (const resolved of compiled.resolvedItems) {
    const holder = new THREE.Group();
    holder.name = `item_${resolved.spec.id}`;
    holder.position.set(mm(resolved.xMm), mm(resolved.elevationMm), mm(resolved.yMm));
    holder.rotation.y = resolved.rotationRad;
    holder.userData = {
      selectableType: 'item', itemId: resolved.spec.id, assetId: resolved.asset.id, category: resolved.asset.category,
      materialGroup: classifyAssetMaterialGroup(resolved.asset), interactiveDevice: isInteractiveDeviceAsset(resolved.asset),
    };

    const proceduralModel = resolved.asset.build({ size: resolved.size, materials, params: resolved.spec.params, showEdges: !options?.skipEdges });
    applyCategoryMaterialTheme(proceduralModel, resolved, materials, fixtureDiffusers, embeddedStrips, embeddedHardwareMats, sharedEmbeddedZoneMats, sharedPointStripMats);
    mergeGroupMeshesByMaterial(proceduralModel, { keepPredicate: isProtectedEmbeddedMesh });
    holder.add(proceduralModel);

    if (resolved.asset.id === 'light_strip_bar') {
      const hitGeo = new THREE.BoxGeometry(Math.max(0.24, mm(resolved.size.width)), 0.12, 0.12);
      stripHitProxyGeos.push(hitGeo);
      const hitMesh = new THREE.Mesh(hitGeo, stripHitProxyMat);
      hitMesh.name = `strip_hit_proxy_${resolved.spec.id}`;
      hitMesh.position.set(0, -mm(resolved.size.height) * 0.5, 0);
      hitMesh.layers.set(2);
      hitMesh.userData.keepUnmerged = true;
      holder.add(hitMesh);
    }

    const mepMapping = activeMepGlbOverrides[resolved.asset.id];
    if (mepMapping) {
      pendingMepInstances.push({ resolved, holder, proceduralModel, mapping: mepMapping });
    } else {
      const glbMapping = activeGlbOverrides[resolved.asset.id];
      if (glbMapping) pendingGlbTasks.push({ resolved, holder, proceduralModel, mapping: glbMapping });
    }

    itemsRoot.add(holder);
    itemGroups.set(resolved.spec.id, { group: holder, resolved });
    const presetHex = resolved.spec.params?.customColor;
    if (typeof presetHex === 'string' && /^#[0-9a-fA-F]{6}$/.test(presetHex)) applyItemColorOverrideInternal(resolved.spec.id, presetHex);
  }
  root.add(itemsRoot);

  const architecturalPolish = createArchitecturalPolishController(compiled, architecture, 'night');
  root.add(architecturalPolish.root);

  const layerState = { architecture: true, furniture: true, mep: true, edges: true };
  let lastCutWalls = new Set<string>();
  let lastCutHeight = compiled.standards.architecture.cutawayWallHeight;
  let lightingDesignMode: LightingDesignMode = compiled.spec.meta.lightingDesignMode ?? 'main_light';
  let acDesignMode: AcDesignMode = compiled.spec.meta.acDesignMode ?? 'central';
  let lastAppliedEdges: boolean | null = null;
  let hasAppliedCutaway = false;
  let morphInteriorVisible = true;
  let firstPersonCeilingActive = false;
  let mepInstancer: MepGlbInstancerController | null = null;

  const baseSetMorphState = architecturalPolish.setMorphState.bind(architecturalPolish);
  architecturalPolish.setMorphState = (wallFactor: number, interiorFactor: number) => {
    baseSetMorphState(wallFactor, interiorFactor);
    morphInteriorVisible = interiorFactor > 0.01;
    mepInstancer?.setMorphVisible(morphInteriorVisible);
  };

  const syncRecessedCanOverviewVisibility = (group: THREE.Group, resolved: ResolvedItem): boolean => {
    if (!isRecessedCeilingLightAsset(resolved.asset.id)) return false;
    const hideCan = !firstPersonCeilingActive;
    const prevHidden = group.userData.hideRecessedCanInOverview === true;
    group.userData.hideRecessedCanInOverview = hideCan;
    group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        if (obj.userData?.mepInstancedPickProxy) return;
        if (hideCan) {
          obj.layers.set(2);
          obj.userData.recessedOverviewDemoted = true;
        } else if (obj.userData?.recessedOverviewDemoted) {
          obj.layers.set(0);
          obj.userData.recessedOverviewDemoted = false;
        }
      } else if (obj.userData?.isEdgeLine && !obj.userData?.mepInstancedPickProxy) {
        obj.visible = !hideCan && layerState.edges;
      }
    });
    return prevHidden !== hideCan && !group.userData?.mepGlbInstanced;
  };

  const applyVisibility = () => {
    architecture.group.visible = layerState.architecture;
    for (const { group, resolved } of itemGroups.values()) {
      let visible = resolved.asset.category === 'mep' ? layerState.mep : layerState.furniture;
      if (visible && lightingDesignMode === 'no_main_light' && LIGHTING_ASSET_IDS.has(resolved.asset.id)) visible = false;
      if (visible && acDesignMode === 'central' && resolved.asset.id === 'ac_wall_indoor') visible = false;
      if (visible && resolved.spec.placement.mode === 'wall_attach' && lastCutWalls.has(resolved.spec.placement.wallId)) {
        const bottomMm = resolved.asset.pivotY === 'center' ? resolved.elevationMm - resolved.size.height / 2 : resolved.elevationMm;
        // Issue #778: 智能前墙半切时，同步隐去贴附在该被切外墙上的高位挂件及通顶高柜（>=1650mm），保留低矮橱柜/沙发/床具，彻底敞开室内视线
        const isTallWallCabinet = resolved.size.height >= 1650 && resolved.asset.category !== 'mep';
        if ((resolved.asset.mountType === 'wall' && bottomMm >= lastCutHeight - 40) || isTallWallCabinet) visible = false;
      }
      group.visible = visible;
      syncRecessedCanOverviewVisibility(group, resolved);
    }
    if (lastAppliedEdges !== layerState.edges) {
      lastAppliedEdges = layerState.edges;
      root.traverse((obj) => {
        if (obj.userData?.isEdgeLine && !obj.userData?.mepInstancedPickProxy) {
          let hiddenRecessed = false;
          for (let p: THREE.Object3D | null = obj.parent; p && p !== root; p = p.parent) {
            if (p.userData?.hideRecessedCanInOverview === true) { hiddenRecessed = true; break; }
          }
          obj.visible = !hiddenRecessed && layerState.edges;
        }
      });
    }
    mepInstancer?.syncVisibility();
  };

  const disposeOwnedResources = (rootObj: THREE.Object3D) => {
    const mats = new Set<THREE.Material>();
    const texs = new Set<THREE.Texture>();
    const geos = new Set<THREE.BufferGeometry>();
    rootObj.traverse((node) => {
      const ud = node.userData;
      if (!ud) return;
      const owned = ud.ownedMaterials as THREE.Material[] | undefined;
      if (owned) {
        for (const m of owned) if (m && !m.userData?.sharedCachedMaterial) mats.add(m);
        ud.ownedMaterials = undefined;
      }
      const ownedTex = ud.ownedTextures as THREE.Texture[] | undefined;
      if (ownedTex) {
        for (const t of ownedTex) if (t && !t.userData?.sharedCachedTexture) texs.add(t);
        ud.ownedTextures = undefined;
      }
      const ownedGeos = ud.ownedGeometries as THREE.BufferGeometry[] | undefined;
      if (ownedGeos) {
        for (const g of ownedGeos) if (g) geos.add(g);
        ud.ownedGeometries = undefined;
      }
      const spMesh = ud.shadowProxyMesh as THREE.Mesh | undefined;
      if (spMesh?.geometry) { geos.add(spMesh.geometry); ud.shadowProxyMesh = undefined; }
      const srMesh = ud.statusRingMesh as THREE.Mesh | undefined;
      if (srMesh?.geometry) { geos.add(srMesh.geometry); ud.statusRingMesh = undefined; }
    });
    for (const m of mats) m.dispose();
    for (const t of texs) t.dispose();
    for (const g of geos) g.dispose();
  };

  let lastFixtureSyncKey = '', lastStripSyncKey = '';
  let lastFixtureSyncArgs: FixtureSyncSnapshot | null = null;
  const fixtureRoomAccum = new Map<string, { count: number; sumB: number; sumK: number }>();
  const stripByZoneCache = new Map<string, EmbeddedLightStripStateSample>();
  const stripByIdCache = new Map<string, EmbeddedLightStripStateSample>();
  const poolLightLevelCache = new Map<string, number>();

  let settledBatchActive = false, settledBatchToggleCount = 0;
  let settledBatchGroup: THREE.Group | null = null;
  let settledBatchedSources: THREE.Mesh[] = [];
  let settledBatchGeos: THREE.BufferGeometry[] = [];

  const openingsSlot: SubBatchSlot = { group: null, sources: [], geos: [], dirty: true };
  const vehiclesSlot: SubBatchSlot = { group: null, sources: [], geos: [], dirty: true };
  const animatedOpeningPivots = new Set<THREE.Object3D>();
  const animatedVehicleIds = new Set<string>();

  const isPathVisible = (obj: THREE.Object3D, stop: THREE.Object3D): boolean => {
    for (let p: THREE.Object3D | null = obj; p && p !== stop; p = p.parent) if (!p.visible) return false;
    return true;
  };

  const syncStationaryOpeningsBatch = (enabled: boolean) =>
    syncSubBatchSlot(root, openingsSlot, enabled && architecture.group.visible, 'stationary_openings_batch', 0, () => {
      const candidates: THREE.Mesh[] = [];
      for (const pivot of openingPivots) {
        if (animatedOpeningPivots.has(pivot) || !isPathVisible(pivot, architecture.group)) continue;
        pivot.traverse((obj) => { if (obj instanceof THREE.Mesh && obj.visible && isPathVisible(obj, pivot)) candidates.push(obj); });
      }
      return candidates;
    });

  const syncStationaryVehiclesBatch = (enabled: boolean) =>
    syncSubBatchSlot(root, vehiclesSlot, enabled, 'stationary_vehicles_batch', 2, () => {
      const candidates: THREE.Mesh[] = [];
      for (const [itemId, { group, resolved }] of itemGroups.entries()) {
        if (resolved.asset.id !== 'car_sedan' || !group.visible || animatedVehicleIds.has(itemId)) continue;
        const carModel = group.children[0];
        const hlMat = carModel?.userData?.headlightMaterial as THREE.MeshStandardMaterial | undefined;
        const tlMat = carModel?.userData?.taillightMaterial as THREE.MeshStandardMaterial | undefined;
        const lightsActive = (hlMat && hlMat.emissiveIntensity > 0.35) || (tlMat && tlMat.emissiveIntensity > 0.35);
        group.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh) || !obj.visible || obj.userData?.isShadowProxy) return;
          if (lightsActive && !Array.isArray(obj.material) && (obj.material === hlMat || obj.material === tlMat)) return;
          if (isPathVisible(obj, group)) candidates.push(obj);
        });
      }
      return candidates;
    });

  const disposeMainSettledBatch = () => {
    for (const m of settledBatchedSources) { if (!m.userData?.mepInstancedPickProxy && !m.userData?.recessedOverviewDemoted) m.layers.set(0); }
    if (settledBatchGroup) { root.remove(settledBatchGroup); settledBatchGroup = null; }
    for (const g of settledBatchGeos) g.dispose();
    settledBatchGeos = []; settledBatchedSources = [];
  };

  const clearSettledBatch = () => {
    clearSubBatchSlot(root, openingsSlot);
    clearSubBatchSlot(root, vehiclesSlot);
    if (settledBatchActive) { settledBatchActive = false; settledBatchToggleCount += 1; }
    disposeMainSettledBatch();
  };

  const setSettledBatchEnabledInternal = (enabled: boolean, silentRebuild = false) => {
    if (enabled === settledBatchActive) {
      if (enabled && openingsSlot.dirty) syncStationaryOpeningsBatch(true);
      if (enabled && vehiclesSlot.dirty) syncStationaryVehiclesBatch(true);
      return;
    }
    if (!enabled) {
      syncStationaryOpeningsBatch(false);
      syncStationaryVehiclesBatch(false);
      for (const m of settledBatchedSources) { if (!m.userData?.mepInstancedPickProxy && !m.userData?.recessedOverviewDemoted) m.layers.set(0); }
      if (settledBatchGroup) settledBatchGroup.visible = false;
      settledBatchActive = false;
      if (!silentRebuild) settledBatchToggleCount += 1;
      return;
    }
    if (!settledBatchGroup) {
      const diffuserMats = new Set<THREE.Material>(fixtureDiffusers.map((f) => f.material));
      const candidates: THREE.Mesh[] = [];
      const collectVisibleMeshes = (objRoot: THREE.Object3D, skipOpeningPivots = false) => {
        objRoot.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh) || !obj.visible) return;
          if (obj.userData?.keepUnmerged === true && obj.userData?.allowSettledBatch !== true) return;
          if (!Array.isArray(obj.material) && diffuserMats.has(obj.material)) return;
          for (let p: THREE.Object3D | null = obj; p && p !== objRoot; p = p.parent) {
            if (!p.visible || (skipOpeningPivots && p.userData?.openingPivot === true)) return;
          }
          candidates.push(obj);
        });
      };
      if (architecture.group.visible) collectVisibleMeshes(architecture.group, true);
      for (const { group, resolved } of itemGroups.values()) {
        if (group.visible && resolved.asset.id !== 'car_sedan' && group.userData?.hideRecessedCanInOverview !== true) {
          collectVisibleMeshes(group, false);
        }
      }
      const builtBatch = buildNonDestructiveMergedBatch(candidates, root, { enableOpaquePbrUberBatch: true, unifyOpaqueReceiveShadow: true });
      settledBatchGroup = builtBatch.group;
      settledBatchedSources = builtBatch.batchedSources;
      settledBatchGeos = builtBatch.createdGeometries;
      root.add(settledBatchGroup);
      settledBatchGroup.updateMatrixWorld(true);
      settledBatchGroup.traverse((o) => { o.matrixAutoUpdate = false; });
    }
    for (const m of settledBatchedSources) m.layers.set(2);
    settledBatchGroup.visible = true;
    settledBatchActive = true;
    if (!silentRebuild) settledBatchToggleCount += 1;
    syncStationaryOpeningsBatch(true);
    syncStationaryVehiclesBatch(true);
  };

  applyVisibility();
  const freezeBuiltStaticSubtree = (target: THREE.Object3D, keepPivotsDynamic = false) => {
    target.updateMatrixWorld(true);
    target.traverse((o) => {
      if (keepPivotsDynamic && (o.userData?.openingPivot === true || o.name.startsWith('garage_section_'))) return;
      o.matrixAutoUpdate = false;
    });
  };
  freezeBuiltStaticSubtree(architecture.group, true);
  for (const { group, resolved } of itemGroups.values()) {
    if (resolved.asset.id !== 'car_sedan') freezeBuiltStaticSubtree(group, false);
  }

  let sceneDisposed = false, swappedGlbCount = 0;
  const mepUniqueUrlCount = new Set(pendingMepInstances.map((i) => i.mapping.url)).size;
  const totalGlbCount = pendingGlbTasks.length + mepUniqueUrlCount;
  let glbReadyPromise: Promise<GlbLoadingProgressSnapshot>;

  if (totalGlbCount === 0) {
    const doneSnapshot: GlbLoadingProgressSnapshot = {
      percent: 100, stage: '正在点亮暗夜无主灯', loadedCount: 0, totalCount: 0, loadedBytes: 0, totalBytes: 0, done: true, failedCount: 0,
    };
    options?.onGlbProgress?.(doneSnapshot);
    glbReadyPromise = Promise.resolve(doneSnapshot);
  } else {
    let completedCount = 0, failedCount = 0, pendingBatchRebuild = false, glbWaveSettled = false;
    const perTaskBytes = new Map<number, { loaded: number; total: number }>();

    const emitGlbProgress = (done = false): GlbLoadingProgressSnapshot => {
      let loadedBytes = 0, totalBytes = 0;
      for (const b of perTaskBytes.values()) { loadedBytes += b.loaded; totalBytes += b.total; }
      const countRatio = completedCount / totalGlbCount;
      const byteRatio = totalBytes > 0 ? Math.min(1, loadedBytes / totalBytes) : countRatio;
      const blended = done ? 1 : Math.min(0.96, countRatio * 0.55 + byteRatio * 0.45);
      const snap: GlbLoadingProgressSnapshot = {
        percent: done ? 100 : Math.max(12, Math.min(96, Math.round(12 + blended * 84))),
        stage: done ? '正在点亮暗夜无主灯' : `正在加载精选家居模型 (${completedCount}/${totalGlbCount})`,
        loadedCount: completedCount, totalCount: totalGlbCount, loadedBytes, totalBytes, done, failedCount,
      };
      if (!sceneDisposed) options?.onGlbProgress?.(snap);
      return snap;
    };
    emitGlbProgress(false);

    const scheduleDebouncedBatchRebuild = () => {
      if (pendingBatchRebuild || sceneDisposed) return;
      pendingBatchRebuild = true;
      queueMicrotask(() => {
        pendingBatchRebuild = false;
        if (!sceneDisposed && settledBatchActive && !settledBatchGroup) {
          settledBatchActive = false;
          setSettledBatchEnabledInternal(true, true);
        }
      });
    };

    if (pendingMepInstances.length > 0) {
      mepInstancer = createMepGlbInstancer(
        pendingMepInstances,
        (url, onProgress) => loadCachedRawGlbPrototype(url, onProgress, { skipProtoMerge: true }),
        {
          initialMorphVisible: morphInteriorVisible,
          isUrlCached: isGlbUrlCached,
          onUrlProgress: (urlIdx, loaded, total) => {
            perTaskBytes.set(pendingGlbTasks.length + urlIdx, { loaded, total });
            emitGlbProgress(false);
          },
          onBatchMounted: ({ mountedCount, firstEntry }) => {
            completedCount += 1;
            if (sceneDisposed) return;
            const wasBatched = settledBatchActive;
            if (settledBatchGroup) { clearSubBatchSlot(root, openingsSlot); disposeMainSettledBatch(); }
            swappedGlbCount += mountedCount;
            if (wasBatched && glbWaveSettled) { settledBatchActive = false; setSettledBatchEnabledInternal(true, true); }
            else if (wasBatched) scheduleDebouncedBatchRebuild();
            // 通知视口按需重绘（传隔离空 Group + fromCache: true，避免 morph 队列误改 mepInstancer.root.visible）
            options?.onGlbAssetSwapped?.({
              itemId: firstEntry.itemId,
              assetId: firstEntry.assetId,
              group: firstEntry.holder,
              glbGroup: new THREE.Group(),
              fromCache: true,
            });
            emitGlbProgress(false);
          },
          onUrlFailed: () => {
            completedCount += 1;
            failedCount += 1;
            emitGlbProgress(false);
          },
        }
      );
      root.add(mepInstancer.root);
    }

    const furniturePromises = pendingGlbTasks.map((task, idx) => {
      const fromCache = isGlbUrlCached(task.mapping.url);
      return loadNormalizedGlbAsset(
        task.mapping, task.resolved.size, task.resolved.asset.pivotY, task.resolved.asset.pivotZ, materials,
        {
          assetId: task.resolved.asset.id, itemParams: task.resolved.spec.params,
          onProgress: (loaded, total) => { perTaskBytes.set(idx, { loaded, total }); emitGlbProgress(false); },
        }
      )
        .then((glbGroup) => {
          completedCount += 1;
          if (sceneDisposed) { disposeOwnedResources(glbGroup); return; }
          if (task.mapping.materialMode === 'white_sculpture') {
            applyCategoryMaterialTheme(glbGroup, task.resolved, materials, fixtureDiffusers, embeddedStrips, embeddedHardwareMats, sharedEmbeddedZoneMats, sharedPointStripMats);
          }
          if (rebindGlbWarmGlowDiffusers(fixtureDiffusers, task.resolved.spec.id, task.resolved.spec.roomId ?? '', glbGroup) && lastFixtureSyncArgs) {
            lastFixtureSyncKey = '';
            applyFixtureDiffuserStates(fixtureDiffusers, fixtureRoomAccum, lastFixtureSyncArgs.lights, lastFixtureSyncArgs.theme, lastFixtureSyncArgs.mepHighlight);
          }
          const wasBatched = settledBatchActive;
          if (settledBatchGroup) { clearSubBatchSlot(root, openingsSlot); disposeMainSettledBatch(); }
          disposeOwnedResources(task.proceduralModel);
          disposeObjectGeometries(task.proceduralModel);
          task.holder.remove(task.proceduralModel);
          task.holder.add(glbGroup);
          task.holder.updateMatrix();
          task.holder.updateMatrixWorld(true);
          if (task.resolved.asset.id !== 'car_sedan') freezeBuiltStaticSubtree(glbGroup, false);
          task.holder.userData.glbSwapped = true;
          task.holder.userData.carPhysicalBounds = undefined;
          task.holder.userData.lastAppliedVehicleOpacity = undefined;
          if (task.resolved.asset.id === 'car_sedan') vehiclesSlot.dirty = true;
          swappedGlbCount += 1;
          if (wasBatched && glbWaveSettled) { settledBatchActive = false; setSettledBatchEnabledInternal(true, true); }
          else if (wasBatched) scheduleDebouncedBatchRebuild();
          options?.onGlbAssetSwapped?.({ itemId: task.resolved.spec.id, assetId: task.resolved.asset.id, group: task.holder, glbGroup, fromCache });
          emitGlbProgress(false);
        })
        .catch(() => { completedCount += 1; failedCount += 1; emitGlbProgress(false); });
    });

    glbReadyPromise = Promise.all([
      ...furniturePromises,
      mepInstancer ? mepInstancer.readyPromise : Promise.resolve(),
    ]).then(() => {
      glbWaveSettled = true;
      mepInstancer?.syncVisibility();
      if (!sceneDisposed && settledBatchActive && !settledBatchGroup) { settledBatchActive = false; setSettledBatchEnabledInternal(true, true); }
      return emitGlbProgress(true);
    });
  }

  return {
    root, architecture, architecturalPolish, itemGroups,
    syncCutawayWallAttachments(cutWallIds, cutHeightMm) {
      if (hasAppliedCutaway && lastCutHeight === cutHeightMm && lastCutWalls.size === cutWallIds.size && [...cutWallIds].every((id) => lastCutWalls.has(id))) return;
      hasAppliedCutaway = true;
      clearSettledBatch();
      lastCutWalls = new Set(cutWallIds); lastCutHeight = cutHeightMm;
      applyVisibility();
    },
    setLayerVisibility(layers) {
      if (layerState.architecture === layers.architecture && layerState.furniture === layers.furniture && layerState.mep === layers.mep && layerState.edges === layers.edges) return;
      clearSettledBatch();
      Object.assign(layerState, layers);
      applyVisibility();
    },
    setLightingDesignMode(mode) { if (lightingDesignMode === mode) return; clearSettledBatch(); lightingDesignMode = mode; applyVisibility(); },
    setAcDesignMode(mode) { if (acDesignMode === mode) return; clearSettledBatch(); acDesignMode = mode; applyVisibility(); },
    syncFixtureLights(lights, theme, mepHighlight) {
      lastFixtureSyncArgs = { lights, theme, mepHighlight };
      let sig = `${theme}|${+mepHighlight}`;
      for (const l of lights) if (l.on) sig += `|${l.roomId}:${l.brightness}:${l.kelvin}`;
      if (sig === lastFixtureSyncKey) return;
      lastFixtureSyncKey = sig;
      applyFixtureDiffuserStates(fixtureDiffusers, fixtureRoomAccum, lights, theme, mepHighlight);
    },
    syncEmbeddedLightStrips(strips, theme) {
      let sig = theme;
      for (const s of strips) if (s.on && s.brightness > 0) sig += `|${s.id ?? s.zone}:${s.brightness}:${s.kelvin}`;
      if (sig === lastStripSyncKey) return;
      lastStripSyncKey = sig;

      const isNight = theme === 'night';
      const themeGain = isNight ? 2.25 : theme === 'sunset' ? 1.42 : theme === 'mist' ? 0.78 : 0.56;
      embeddedHardwareMats.housing.color.setHex(isNight ? 0x2c313a : 0x454b55);
      embeddedHardwareMats.showcaseFrame.color.setHex(isNight ? 0x353b45 : 0x525864);

      stripByZoneCache.clear(); stripByIdCache.clear();
      for (const st of strips) {
        if (st.id) stripByIdCache.set(st.id, st);
        if (!st.id || !st.id.startsWith('strip_point_') || !stripByZoneCache.has(st.zone)) stripByZoneCache.set(st.zone, st);
      }
      for (const entry of embeddedStrips) {
        const mat = entry.material;
        const s = (entry.stripId ? stripByIdCache.get(entry.stripId) : undefined) ?? stripByZoneCache.get(entry.zone);
        if (s && s.on && s.brightness > 0) {
          const factor = Math.max(0.1, Math.min(1, s.brightness / 100)), kHex = embeddedStripKelvinToHex(s.kelvin);
          const zoneBoost = entry.zone === 'cabinet_under' ? 1.18 : entry.zone === 'bed_headboard' ? 1.15 : 1.12;
          mat.color.setHex(kHex); mat.emissive.setHex(kHex); mat.emissiveIntensity = (0.45 + 0.72 * factor) * zoneBoost * themeGain;
        } else {
          mat.color.setHex(isNight ? 0x3a3f48 : 0xc6cad2); mat.emissive.setHex(0x000000); mat.emissiveIntensity = 0;
        }
      }
    },
    setItemColorOverride(itemId, colorHex) { clearSettledBatch(); applyItemColorOverrideInternal(itemId, colorHex); },
    getOpeningPickables: () => openingPivots.filter((p) => p.visible),
    getGarageDoorActualOpenFraction(openingId) {
      if (openingId) {
        const entry = garageDoorPivots.get(openingId);
        return entry && typeof entry.pivot.userData.openFraction === 'number' ? entry.pivot.userData.openFraction : 0;
      }
      let maxFrac = 0;
      for (const entry of garageDoorPivots.values()) {
        const frac = typeof entry.pivot.userData.openFraction === 'number' ? entry.pivot.userData.openFraction : 0;
        if (frac > maxFrac) maxFrac = frac;
      }
      return maxFrac;
    },
    getVehicleDoorwayStatuses() {
      const list: VehiclePhysicalDoorwayStatus[] = [];
      for (const [itemId, entry] of itemGroups.entries()) {
        if (entry.resolved.asset.id !== 'car_sedan') continue;
        const existing = vehicleDoorStatuses.get(itemId);
        if (existing) { list.push(existing); continue; }
        const nearestDoor = findNearestGarageDoorPivot(entry.resolved.xMm, entry.resolved.yMm);
        const inDoorway = nearestDoor ? computeCarBodyWorldBox(entry.group).intersectsBox(computeGarageDoorClearanceVolumeBox3(nearestDoor.pivot, 0.02, doorwayBoxScratch)) : false;
        const prog = typeof entry.group.userData.vehicleDriveProgress === 'number' ? (entry.group.userData.vehicleDriveProgress as number) : 0;
        list.push({
          itemId, openingId: nearestDoor?.openingId ?? null, inDoorway,
          waitingForDoor: Boolean(entry.group.userData.waitingForGarageDoor), driveProgress: prog,
          settledHome: !inDoorway && prog <= 0.005, settledAway: !inDoorway && prog >= 0.995,
        });
      }
      return list;
    },
    syncOpeningStates(openByOpeningId, lerpFactor = 0.16) {
      let moving = false;
      const markAnimated = (obj: THREE.Object3D) => {
        if (!animatedOpeningPivots.has(obj)) { animatedOpeningPivots.add(obj); openingsSlot.dirty = true; }
      };
      const markStationary = (obj: THREE.Object3D) => {
        if (animatedOpeningPivots.has(obj)) {
          obj.updateMatrixWorld(true);
          animatedOpeningPivots.delete(obj);
          openingsSlot.dirty = true;
        }
      };
      for (const obj of openingPivots) {
        const openingId = obj.userData.openingId as string | undefined;
        if (!openingId || !openByOpeningId.has(openingId)) continue;
        const rawVal = openByOpeningId.get(openingId);
        if (obj.userData.openingKind === 'garage_door') {
          const requestedTargetFrac = typeof rawVal === 'number' ? Math.max(0, Math.min(1, rawVal)) : rawVal ? 1 : 0;
          const curFrac = typeof obj.userData.openFraction === 'number' ? obj.userData.openFraction : 0;
          let targetFrac = requestedTargetFrac;
          if (requestedTargetFrac < curFrac) {
            const occ = inspectOpeningDoorwayOccupancy(openingId);
            if (occ.occupied) targetFrac = Math.max(curFrac, occ.requiredOpenFrac);
          }
          const diff = targetFrac - curFrac;
          if (Math.abs(diff) > 0.004) {
            markAnimated(obj);
            applyGarageDoorOpenFraction(obj, curFrac + diff * Math.max(0.04, Math.min(1, lerpFactor)));
            moving = true;
          } else {
            if (curFrac !== targetFrac) {
              markAnimated(obj);
              applyGarageDoorOpenFraction(obj, targetFrac);
            }
            if (targetFrac <= 0.001 && requestedTargetFrac <= 0.001) {
              markStationary(obj);
            }
          }
          if (targetFrac > requestedTargetFrac + 0.001) moving = true;
          continue;
        }
        const closedRad = (obj.userData.closedRad as number) ?? 0;
        const openRad = (obj.userData.openRad as number) ?? 0.6;
        const openFrac = typeof rawVal === 'number' ? Math.max(0, Math.min(1.45, rawVal)) : rawVal ? 1 : 0;
        const targetRad = closedRad + (openRad - closedRad) * openFrac;
        const diff = targetRad - obj.rotation.y;
        if (Math.abs(diff) > 0.004) { markAnimated(obj); obj.rotation.y += diff * lerpFactor; moving = true; }
        else {
          if (obj.rotation.y !== targetRad) { markAnimated(obj); obj.rotation.y = targetRad; }
          if (openFrac <= 0.001 && Math.abs(obj.rotation.y - closedRad) <= 0.001) {
            markStationary(obj);
          }
        }
      }
      if (openingsSlot.dirty && settledBatchActive) syncStationaryOpeningsBatch(true);
      return moving;
    },
    syncVehicleStates(vehicles, dtSec = 0.016, snapImmediate = false) {
      let moving = false;
      const safeDt = Math.max(0.001, Math.min(0.1, Number.isFinite(dtSec) ? dtSec : 0.016));
      for (const v of vehicles) {
        const entry = itemGroups.get(v.itemId);
        if (!entry) continue;
        const holder = entry.group;
        const baseX = mm(entry.resolved.xMm), baseY = mm(entry.resolved.elevationMm), baseZ = mm(entry.resolved.yMm);
        const rot = entry.resolved.rotationRad;
        const cachedNormal = (holder.userData.driveInwardNormal2D as [number, number] | undefined)
          ?? (holder.userData.driveInwardNormal2D = resolveVehicleInwardNormal2D(compiled, entry.resolved.xMm, entry.resolved.yMm, rot));
        const [inwardX, inwardZ] = cachedNormal;
        const fwdX = Math.sin(rot), fwdZ = Math.cos(rot);

        const carModel = holder.children[0];
        let carTopYM = baseY + mm(entry.resolved.size.height);
        let frontOutwardExtentM = Math.abs(inwardX * fwdX + inwardZ * fwdZ) * mm(entry.resolved.size.depth) * 0.5
          + Math.abs(inwardX * fwdZ - inwardZ * fwdX) * mm(entry.resolved.size.width) * 0.5;
        let rearOutwardExtentM = frontOutwardExtentM;
        if (carModel) {
          let cachedBounds = holder.userData.carPhysicalBounds as { topYM: number; outMaxM: number; outMinM: number } | undefined;
          if (!cachedBounds) {
            const savedPos = holder.position.clone();
            holder.position.set(baseX, baseY, baseZ); holder.updateMatrixWorld(true);
            const rawBox = new THREE.Box3().setFromObject(carModel);
            holder.position.copy(savedPos); holder.updateMatrixWorld(true);
            let outMaxM = -Infinity, outMinM = Infinity;
            for (const cx of [rawBox.min.x, rawBox.max.x]) {
              for (const cz of [rawBox.min.z, rawBox.max.z]) {
                const proj = -((cx - baseX) * inwardX + (cz - baseZ) * inwardZ);
                if (proj > outMaxM) outMaxM = proj;
                if (proj < outMinM) outMinM = proj;
              }
            }
            cachedBounds = holder.userData.carPhysicalBounds = {
              topYM: Number.isFinite(rawBox.max.y) ? rawBox.max.y : carTopYM,
              outMaxM: Number.isFinite(outMaxM) ? outMaxM : frontOutwardExtentM,
              outMinM: Number.isFinite(outMinM) ? outMinM : -rearOutwardExtentM,
            };
          }
          carTopYM = cachedBounds.topYM;
          frontOutwardExtentM = Math.max(0.2, cachedBounds.outMaxM);
          rearOutwardExtentM = Math.max(0.2, -cachedBounds.outMinM);
        }

        const nearestDoor = findNearestGarageDoorPivot(entry.resolved.xMm, entry.resolved.yMm);
        let awayOffsetM = v.drivewayOffsetM ?? 6.4, waitInsideProgress = 0, waitOutsideProgress = 1, requiredOpenFrac = 0, actualDoorFrac = 1;
        if (nearestDoor) {
          const { kin, pivot: doorPivot } = nearestDoor;
          actualDoorFrac = typeof doorPivot.userData.openFraction === 'number' ? doorPivot.userData.openFraction : 0;
          requiredOpenFrac = computeGarageDoorClearanceFraction(kin, carTopYM, 0.08);
          const wallCenterOutwardM = (baseX - mm(kin.openingCenterMm[0])) * inwardX + (baseZ - mm(kin.openingCenterMm[1])) * inwardZ;
          const waitInsideShiftM = Math.max(0, wallCenterOutwardM - kin.doorwayVolumeInwardM - frontOutwardExtentM - 0.12);
          const waitOutsideShiftM = Math.max(waitInsideShiftM + 0.5, wallCenterOutwardM + kin.doorwayVolumeOutwardM + rearOutwardExtentM + 0.16);
          awayOffsetM = Math.max(awayOffsetM, waitOutsideShiftM + 2.4);
          waitInsideProgress = waitInsideShiftM / awayOffsetM;
          waitOutsideProgress = waitOutsideShiftM / awayOffsetM;
          holder.userData.doorInterlockRequiredFrac = requiredOpenFrac;
        }

        const targetProgress = v.presence === 'away' || v.presence === 'departing' ? 1 : 0;
        if (typeof holder.userData.vehicleDriveProgress !== 'number') {
          holder.userData.vehicleDriveProgress = v.presence === 'away' || v.presence === 'arriving' ? 1 : 0;
        }
        if (v.presence === 'arriving' && holder.userData.lastVehiclePresence !== 'arriving' && (holder.userData.vehicleDriveProgress as number) < 0.1) {
          holder.userData.vehicleDriveProgress = 1;
        }
        holder.userData.lastVehiclePresence = v.presence;
        const prevProgress = holder.userData.vehicleDriveProgress as number;
        let nextProgress = prevProgress, waitingForDoor = false;

        if (snapImmediate) {
          nextProgress = targetProgress;
        } else {
          let effectiveTarget = targetProgress;
          if (nearestDoor && actualDoorFrac < requiredOpenFrac) {
            if (targetProgress < prevProgress && prevProgress >= waitOutsideProgress - 0.002) {
              effectiveTarget = Math.max(targetProgress, waitOutsideProgress);
              if (effectiveTarget > targetProgress + 0.001) waitingForDoor = true;
            } else if (targetProgress > prevProgress && prevProgress <= waitInsideProgress + 0.002) {
              effectiveTarget = Math.min(targetProgress, waitInsideProgress);
              if (effectiveTarget < targetProgress - 0.001) waitingForDoor = true;
            }
          }
          const diff = effectiveTarget - prevProgress;
          if (Math.abs(diff) > 0.002) {
            const speedPerSec = v.presence === 'away' ? 1.25 : 0.62;
            nextProgress = prevProgress + Math.sign(diff) * Math.min(Math.abs(diff), speedPerSec * safeDt);
            moving = true;
          } else nextProgress = effectiveTarget;
          if (waitingForDoor) moving = true;
        }

        holder.userData.waitingForGarageDoor = waitingForDoor;
        holder.userData.vehicleDriveProgress = nextProgress;
        const prevWorldX = baseX - inwardX * prevProgress * awayOffsetM, prevWorldZ = baseZ - inwardZ * prevProgress * awayOffsetM;
        const nextWorldX = baseX - inwardX * nextProgress * awayOffsetM, nextWorldZ = baseZ - inwardZ * nextProgress * awayOffsetM;
        holder.position.set(nextWorldX, baseY, nextWorldZ);

        const fadeState = computeVehicleOpacityFromDriveProgress(nextProgress, waitOutsideProgress, v.presence);
        holder.visible = fadeState.visible;
        holder.userData.vehicleOpacity = fadeState.opacity;
        if (carModel) {
          const prevOp = holder.userData.lastAppliedVehicleOpacity as number | undefined;
          if (prevOp === undefined || Math.abs(prevOp - fadeState.opacity) > 0.002) {
            applyVehicleGroupOpacity(carModel, v.itemId, fadeState.opacity);
            holder.userData.lastAppliedVehicleOpacity = fadeState.opacity;
          }
        }
        architecturalPolish.syncVehicleShadow(v.itemId, nextWorldX, nextWorldZ, rot, fadeState.visible && fadeState.opacity > 0.06);

        const inDoorway = nearestDoor ? computeCarBodyWorldBox(holder).intersectsBox(computeGarageDoorClearanceVolumeBox3(nearestDoor.pivot, 0.02, doorwayBoxScratch)) : false;
        holder.userData.inDoorwayVolume = inDoorway;
        vehicleDoorStatuses.set(v.itemId, {
          itemId: v.itemId, openingId: nearestDoor?.openingId ?? null, inDoorway, waitingForDoor, driveProgress: nextProgress,
          clearedOutside: !inDoorway && nextProgress >= waitOutsideProgress,
          settledHome: !inDoorway && nextProgress <= 0.005, settledAway: !inDoorway && nextProgress >= 0.995,
        });

        const signedForwardMeters = (nextWorldX - prevWorldX) * fwdX + (nextWorldZ - prevWorldZ) * fwdZ;
        if (carModel) {
          const wheels = carModel.userData.wheelMeshes as THREE.Object3D[] | undefined;
          const wheelR = (carModel.userData.wheelRadiusM as number | undefined) ?? 0.34;
          if (wheels && Math.abs(signedForwardMeters) > 1e-5) {
            const dAngle = signedForwardMeters / Math.max(0.18, wheelR);
            for (const w of wheels) w.rotation.x += dAngle;
          }
          const hlMat = carModel.userData.headlightMaterial as THREE.MeshStandardMaterial | undefined;
          const tlMat = carModel.userData.taillightMaterial as THREE.MeshStandardMaterial | undefined;
          if (hlMat) {
            const hlActive = v.headlightsOn || v.presence === 'arriving' || v.cabinPrecondition !== 'off';
            hlMat.emissiveIntensity = v.headlightsOn || v.presence === 'arriving' ? 2.4 : hlActive ? 1.15 : 0.22;
          }
          if (tlMat) {
            const tlActive = v.presence === 'departing' || v.headlightsOn || v.cabinPrecondition !== 'off';
            tlMat.emissiveIntensity = v.presence === 'departing' ? 2.6 : tlActive ? 1.1 : 0.2;
          }
        }
        const isCarDynamic = moving || nextProgress > 0.002 || !fadeState.visible || fadeState.opacity < 0.995 || Boolean(v.headlightsOn) || v.cabinPrecondition !== 'off';
        if (isCarDynamic && !animatedVehicleIds.has(v.itemId)) { animatedVehicleIds.add(v.itemId); vehiclesSlot.dirty = true; }
        else if (!isCarDynamic && animatedVehicleIds.has(v.itemId)) { animatedVehicleIds.delete(v.itemId); vehiclesSlot.dirty = true; }
      }
      if (vehiclesSlot.dirty && settledBatchActive) syncStationaryVehiclesBatch(true);
      return moving;
    },
    syncEvChargerStates(chargers, elapsedSec = 0) {
      for (const ch of chargers) {
        const ringMat = itemGroups.get(ch.itemId)?.group.children[0]?.userData?.statusRingMaterial as THREE.MeshStandardMaterial | undefined;
        if (!ringMat) continue;
        if (ch.charging && ch.powerKw > 0) {
          ringMat.color.setHex(0x34f5b8); ringMat.emissive.setHex(0x22e5a8);
          ringMat.emissiveIntensity = 1.65 * (0.72 + 0.28 * Math.sin(elapsedSec * 3.4));
        } else {
          ringMat.color.setHex(0x1e2430); ringMat.emissive.setHex(0x000000); ringMat.emissiveIntensity = 0;
        }
      }
    },
    hasSwimmingPool: architecture.poolWaterRigs.length > 0,
    syncPoolWater(elapsedSec, theme, lights) {
      if (architecture.poolWaterRigs.length === 0) return;
      poolLightLevelCache.clear();
      if (lights) for (const l of lights) if (l.on) poolLightLevelCache.set(l.roomId, Math.max(0.25, Math.min(1, l.brightness / 100)));
      updatePoolWaterRigs(architecture.poolWaterRigs, elapsedSec, theme, poolLightLevelCache);
    },
    setSettledBatchEnabled: (enabled) => setSettledBatchEnabledInternal(enabled),
    prewarmSettledBatch() {
      if (settledBatchActive || settledBatchGroup) return;
      setSettledBatchEnabledInternal(true, true);
      setSettledBatchEnabledInternal(false, true);
    },
    getSettledBatchGroup: () => settledBatchGroup,
    invalidateSettledBatch() {
      const wasActive = settledBatchActive;
      clearSubBatchSlot(root, openingsSlot);
      clearSubBatchSlot(root, vehiclesSlot);
      disposeMainSettledBatch();
      settledBatchActive = false;
      if (wasActive) setSettledBatchEnabledInternal(true, true);
    },
    getSettledBatchStats: () => ({ active: settledBatchActive, toggleCount: settledBatchToggleCount }),
    getMepInstancingStats: () => mepInstancer?.getStats() ?? {
      pendingInstances: 0, mountedInstances: 0, uniqueUrlsRequested: 0,
      uniqueUrlsLoaded: 0, failedUrls: 0, instancedMeshCount: 0, activeVisibleInstances: 0,
    },
    syncMepInstancing: () => mepInstancer?.syncVisibility(),
    setFirstPersonCeilingMode(active) {
      if (active === firstPersonCeilingActive) return;
      firstPersonCeilingActive = active;
      let recessedNonInstancedChanged = false;
      let anyRecessedPresent = false;
      for (const { group, resolved } of itemGroups.values()) {
        if (isRecessedCeilingLightAsset(resolved.asset.id)) {
          anyRecessedPresent = true;
          if (syncRecessedCanOverviewVisibility(group, resolved)) recessedNonInstancedChanged = true;
        }
      }
      const { anyChanged, nonInstancedChanged } = syncBuiltCeilingItemsY(compiled, itemGroups, active);
      const rebuildStatic = nonInstancedChanged || recessedNonInstancedChanged;
      if (rebuildStatic && settledBatchActive) {
        clearSettledBatch();
        setSettledBatchEnabledInternal(true, true);
      } else if (rebuildStatic && settledBatchGroup) {
        disposeMainSettledBatch();
      }
      if (anyChanged || anyRecessedPresent) mepInstancer?.syncVisibility();
    },
    getLoadedGlbCount: () => swappedGlbCount,
    glbReadyPromise,
    disposeDynamicMaterials() {
      sceneDisposed = true;
      cancelPendingOpeningBatchRefresh(architecture.group);
      mepInstancer?.dispose();
      mepInstancer = null;
      clearSettledBatch();
      disposePoolWaterRigs(architecture.poolWaterRigs);
      architecturalPolish.dispose();
      for (const entry of fixtureDiffusers) entry.material.dispose();
      fixtureDiffusers.length = 0;
      for (const entry of embeddedStrips) entry.material.dispose();
      embeddedStrips.length = 0;
      sharedEmbeddedZoneMats.clear(); sharedPointStripMats.clear();
      for (const g of stripHitProxyGeos) g.dispose();
      stripHitProxyGeos.length = 0;
      stripHitProxyMat.dispose();
      embeddedHardwareMats.housing.dispose(); embeddedHardwareMats.showcaseFrame.dispose();
      for (const { group } of itemGroups.values()) disposeOwnedResources(group);
      for (const list of itemOverrideMaterials.values()) list.forEach((m) => m.dispose());
      itemOverrideMaterials.clear();
      vehicleDoorStatuses.clear();
      garageDoorPivots.clear();
      openingPivots.length = 0;
      animatedOpeningPivots.clear();
      animatedVehicleIds.clear();
    },
  };
}
