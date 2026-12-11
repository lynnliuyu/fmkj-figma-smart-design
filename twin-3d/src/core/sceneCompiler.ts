import * as THREE from 'three';
import {
  createArchitecturalPolishController,
  type ArchitecturalPolishController,
} from './architecturalPolish';
import {
  GLB_ASSET_OVERRIDES,
  isGlbUrlCached,
  loadNormalizedGlbAsset,
  type GlbAssetMapping,
  type GlbLoadingProgressSnapshot,
} from './glbAdapter';
import { mm, type EmbeddedStripZone } from './geometryUtils';
import { buildNonDestructiveMergedBatch, mergeGroupMeshesByMaterial } from './meshMerge';
import {
  getPolygonAreaSqm,
  getPolygonCentroid,
  getWallGeometry,
  solvePlacements,
} from './placementSolver';
import { resolveStandards } from './standards';
import { validateFloorPlan } from './validator';
import {
  applyGarageDoorOpenFraction,
  buildArchitecture,
  computeGarageDoorClearanceFraction,
  computeGarageDoorClearanceVolumeBox3,
  resolveGarageDoorOrientation,
  type ArchitectureBuildResult,
  type GarageDoorKinematics,
} from './wallBuilder';
import type {
  AcDesignMode,
  AssetDefinition,
  CompiledFloorPlan,
  FloorPlanSpec,
  ItemSpec,
  LightingDesignMode,
  ResolvedItem,
  StudioTheme,
  WhiteModelMaterials,
  ZonePresetDefinition,
} from './types';

export interface SceneBuildContext {
  getAsset: (assetId: string) => AssetDefinition | undefined;
  getPreset: (presetId: string) => ZonePresetDefinition | undefined;
}

/** 第一阶段（纯数据）：合并规范 -> 展开场景套组 -> 锚点求解 -> 规范校验 -> 计算统计边界 */
export function compileFloorPlan(
  spec: FloorPlanSpec,
  ctx: SceneBuildContext
): CompiledFloorPlan {
  const standards = resolveStandards(spec.meta.standards);

  // 展开所有 Zone 组合场景套组
  const expandedItems: ItemSpec[] = [];
  for (const zone of spec.zones ?? []) {
    const preset = ctx.getPreset(zone.presetId);
    if (!preset) continue;
    const generated = preset.expand(zone, spec, standards).map((item) => ({
      ...item,
      sourceZoneId: zone.id,
      roomId: item.roomId ?? zone.roomId,
    }));
    expandedItems.push(...generated);
  }

  // 合并套组生成的物品与显式单体物品（显式同 ID 覆盖套组项）
  const mergedMap = new Map<string, ItemSpec>();
  for (const item of expandedItems) mergedMap.set(item.id, item);
  for (const item of spec.items) mergedMap.set(item.id, item);
  const allItems = Array.from(mergedMap.values());

  const { resolved, missingAssetItems } = solvePlacements(
    spec,
    allItems,
    standards,
    ctx.getAsset
  );
  const issues = validateFloorPlan(spec, resolved, missingAssetItems, standards);

  // 计算房间面积与质心
  const roomMetrics = spec.rooms.map((r) => ({
    id: r.id,
    name: r.name,
    type: r.type,
    areaSqm: Number(getPolygonAreaSqm(r.polygon).toFixed(1)),
    centroidMm: getPolygonCentroid(r.polygon),
    ceilingHeightMm:
      r.ceilingHeight ??
      (r.isWetArea || r.type === 'kitchen' || r.type === 'bathroom'
        ? standards.architecture.wetAreaCeilingHeight
        : standards.architecture.ceilingHeight),
  }));

  // 计算总体包围盒
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const w of spec.walls) {
    minX = Math.min(minX, w.start[0], w.end[0]);
    maxX = Math.max(maxX, w.start[0], w.end[0]);
    minY = Math.min(minY, w.start[1], w.end[1]);
    maxY = Math.max(maxY, w.start[1], w.end[1]);
  }
  for (const r of spec.rooms) {
    for (const [px, py] of r.polygon) {
      minX = Math.min(minX, px);
      maxX = Math.max(maxX, px);
      minY = Math.min(minY, py);
      maxY = Math.max(maxY, py);
    }
  }
  if (!Number.isFinite(minX)) {
    minX = 0;
    maxX = 6000;
    minY = 0;
    maxY = 6000;
  }

  return {
    spec,
    standards,
    resolvedItems: resolved,
    issues,
    roomMetrics,
    boundsMm: {
      minX,
      maxX,
      minY,
      maxY,
      width: maxX - minX,
      depth: maxY - minY,
      centerX: (minX + maxX) / 2,
      centerY: (minY + maxY) / 2,
    },
  };
}

export interface FixtureLightStateSample {
  roomId: string;
  on: boolean;
  brightness: number;
  kelvin: number;
}

export interface EmbeddedLightStripStateSample {
  zone: EmbeddedStripZone | string;
  on: boolean;
  brightness: number;
  kelvin: number;
}

export interface VehiclePhysicalDoorwayStatus {
  itemId: string;
  openingId: string | null;
  /** 车身 3D 包围盒是否与门洞净空占用体积（含完整墙厚）相交 */
  inDoorway: boolean;
  /** 车辆是否正在门外/门内等候车库门抬升至安全净空 */
  waitingForDoor: boolean;
  /** 0 = 停稳在车位，1 = 停至库外待命位 */
  driveProgress: number;
  /** 离家出库时车身是否已完全驶出到门洞外安全线以远（可安全触发车库门闭合） */
  clearedOutside?: boolean;
  /** 车身已完全离开门洞占用体积且停稳在车位 */
  settledHome: boolean;
  /** 车身已完全离开门洞占用体积且到达库外待命位 */
  settledAway: boolean;
}

/**
 * 纯函数：根据车辆行进进度 driveProgress (0=库内车位 .. 1=库外终点)、门外安全线 waitOutsideProgress
 * 与 presence 状态计算平滑淡出/淡入透明度与可见性：
 * - 出库清空门洞（> waitOutsideProgress）后平滑淡出（1 → 0），到达终点设 visible=false 彻底消失，门外不留僵硬死车；
 * - 回家（arriving）自库外显现（visible=true）并平滑淡入（0 → 1），穿门入库全程保持 opacity=1 实体不透明态。
 */
export function computeVehicleOpacityFromDriveProgress(
  driveProgress: number,
  waitOutsideProgress: number,
  presence: 'parked_home' | 'arriving' | 'departing' | 'away'
): { opacity: number; visible: boolean } {
  const p = Math.max(0, Math.min(1, Number.isFinite(driveProgress) ? driveProgress : 0));
  if (presence === 'away' && p >= 0.99) {
    return { opacity: 0, visible: false };
  }
  const fadeStart = Math.max(0.5, Math.min(0.92, waitOutsideProgress + 0.02));
  if (p <= fadeStart) {
    return { opacity: 1, visible: true };
  }
  const t = Math.max(0, Math.min(1, (p - fadeStart) / Math.max(0.05, 1 - fadeStart)));
  const opacity = Math.max(0, Math.min(1, (1 - t) * (1 - t)));
  if (opacity <= 0.008 && (presence === 'away' || presence === 'departing')) {
    return { opacity: 0, visible: false };
  }
  return { opacity, visible: true };
}

/**
 * 将车辆透明度安全施加到单台车实例材质上（不污染同场景其他车辆或共享建筑材质）：
 * - opacity < 0.995 时进入平滑淡出/淡入半透明态（transparent=true, depthWrite=false）；
 * - opacity >= 0.995 时完整恢复原生不透明态（transparent/depthWrite 还原、opacity=1），避免半透明深度排序瑕疵。
 */
function applyVehicleGroupOpacity(
  carModel: THREE.Object3D,
  itemId: string,
  opacity: number
): void {
  const isOpaque = opacity >= 0.995;
  const ownedList: THREE.Material[] = Array.isArray(carModel.userData.ownedMaterials)
    ? (carModel.userData.ownedMaterials as THREE.Material[])
    : [];
  const ownedSet = new Set<THREE.Material>(ownedList);
  let ownedModified = false;

  const ensureOwnedInstance = (mat: THREE.Material): THREE.Material => {
    if (ownedSet.has(mat) || mat.userData.__vehicleInstanceClonedFor === itemId) {
      return mat;
    }
    const cloned = mat.clone();
    cloned.userData = { ...cloned.userData, __vehicleInstanceClonedFor: itemId };
    ownedList.push(cloned);
    ownedSet.add(cloned);
    ownedModified = true;
    return cloned;
  };

  const applyOne = (mat: THREE.Material): THREE.Material => {
    const targetMat = isOpaque && mat.userData.__origTransparent === undefined
      ? mat
      : ensureOwnedInstance(mat);
    if (targetMat.userData.__origTransparent === undefined) {
      targetMat.userData.__origTransparent = targetMat.transparent;
      targetMat.userData.__origDepthWrite = targetMat.depthWrite;
      targetMat.userData.__origOpacity = targetMat.opacity;
    }
    const origTransparent = Boolean(targetMat.userData.__origTransparent);
    const origDepthWrite =
      targetMat.userData.__origDepthWrite !== undefined
        ? Boolean(targetMat.userData.__origDepthWrite)
        : true;
    const origOpacity =
      typeof targetMat.userData.__origOpacity === 'number'
        ? (targetMat.userData.__origOpacity as number)
        : 1;

    if (isOpaque) {
      const nextTrans = origTransparent;
      const nextDepthWrite = origDepthWrite;
      const nextOpacity = origOpacity;
      if (
        targetMat.transparent !== nextTrans ||
        targetMat.depthWrite !== nextDepthWrite ||
        Math.abs(targetMat.opacity - nextOpacity) > 1e-4
      ) {
        targetMat.transparent = nextTrans;
        targetMat.depthWrite = nextDepthWrite;
        targetMat.opacity = nextOpacity;
        targetMat.needsUpdate = true;
      }
    } else {
      const nextOpacity = Math.max(0, Math.min(1, origOpacity * opacity));
      const changedMode = !targetMat.transparent || targetMat.depthWrite;
      targetMat.transparent = true;
      targetMat.depthWrite = false;
      targetMat.opacity = nextOpacity;
      if (changedMode) {
        targetMat.needsUpdate = true;
      }
    }
    return targetMat;
  };

  carModel.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (obj.userData?.isShadowProxy === true) {
      obj.castShadow = opacity > 0.35;
      return;
    }
    if (Array.isArray(obj.material)) {
      obj.material = obj.material.map((m) => applyOne(m));
    } else if (obj.material) {
      obj.material = applyOne(obj.material);
    }
  });

  if (ownedModified) {
    carModel.userData.ownedMaterials = ownedList;
  }
}

export interface BuiltThreeFloorPlan {
  root: THREE.Group;
  architecture: ArchitectureBuildResult;
  /** 全屋建筑渲染质变层：墙脚地面微 AO + 家具/车辆合批接触阴影（+1 drawCall）+ 墙顶极细剖切轮廓线（+1 drawCall） */
  architecturalPolish: ArchitecturalPolishController;
  itemGroups: Map<string, { group: THREE.Group; resolved: ResolvedItem }>;
  /** 根据当前被剖切的墙体集合，自动隐藏高处墙面件避免空中悬浮 */
  syncCutawayWallAttachments: (cutWallIds: Set<string>, cutHeightMm: number) => void;
  /** 按层过滤可见性 */
  setLayerVisibility: (layers: {
    architecture: boolean;
    furniture: boolean;
    mep: boolean;
    edges: boolean;
  }) => void;
  /** 切换有主灯 / 无主灯方案：无主灯模式下自动隐藏传统吸顶主灯与主吊灯 */
  setLightingDesignMode: (mode: LightingDesignMode) => void;
  /** 切换中央空调 / 挂机空调方案：中央空调模式下自动隐藏壁挂分体空调内机 */
  setAcDesignMode: (mode: AcDesignMode) => void;
  /** 按各房间真实灯光开关/亮度/色温，实时驱动每盏吸顶灯与吊灯的独立发光灯罩 */
  syncFixtureLights: (
    lights: FixtureLightStateSample[],
    theme: StudioTheme,
    mepHighlight: boolean
  ) => void;
  /** 按智能灯带分区开关/亮度/色温，实时驱动床体、展柜、玄关柜、镜柜、电视柜等模型自带的嵌入式灯槽发光 */
  syncEmbeddedLightStrips: (
    strips: EmbeddedLightStripStateSample[],
    theme: StudioTheme
  ) => void;
  /** 单件资产配色覆写（传入 null 恢复该品类默认材质） */
  setItemColorOverride: (itemId: string, colorHex: string | null) => void;
  /** 可交互门窗枢轴列表（供射线拾取与开合动画） */
  getOpeningPickables: () => THREE.Object3D[];
  /** 读取车库门 3D 门板当前真实物理开度（0..1，用于引擎侧备车预温安全硬门禁） */
  getGarageDoorActualOpenFraction: (openingId?: string) => number;
  /** 读取全部车库车辆的 3D 门洞体积占用与到位状态（供引擎侧防早闭与防早报 parked_home） */
  getVehicleDoorwayStatuses: () => VehiclePhysicalDoorwayStatus[];
  /** 按门窗开合状态平滑驱动 3D 门扇/窗扇旋转与车库门沿顶轨垂直升降（返回是否仍在动画过渡中） */
  syncOpeningStates: (
    openByOpeningId: ReadonlyMap<string, boolean | number>,
    lerpFactor?: number
  ) => boolean;
  /** 平滑驱动车库车辆进出库位、车轮随位移同步旋转与迎宾大灯/尾灯发光状态（返回是否仍在行驶动画中） */
  syncVehicleStates: (
    vehicles: ReadonlyArray<{
      itemId: string;
      presence: 'parked_home' | 'arriving' | 'departing' | 'away';
      headlightsOn: boolean;
      cabinPrecondition: 'off' | 'cooling' | 'heating';
      drivewayOffsetM?: number;
    }>,
    dtSec?: number,
    snapImmediate?: boolean
  ) => boolean;
  /** 同步壁挂式 EV 充电桩状态呼吸光环颜色与强度 */
  syncEvChargerStates: (
    chargers: ReadonlyArray<{
      itemId: string;
      connected: boolean;
      charging: boolean;
      powerKw: number;
    }>,
    elapsedSec?: number
  ) => void;
  /** 3D 落定静态合批开关：在 p >= 0.96 全屋成型态按材质跨件合批为 ~15 个 Draw Calls，滚回演进态即时恢复单件动画 */
  setSettledBatchEnabled?: (enabled: boolean) => void;
  /** 返回当前静态合批状态与状态切换次数（供性能回归探针监测切场景/切机位零拆散） */
  getSettledBatchStats?: () => { active: boolean; toggleCount: number };
  /** 返回当前场景中已成功热替换为外部 GLB 的实体数 */
  getLoadedGlbCount: () => number;
  /** 全部待加载 GLB 完成（含失败静默回退）后的最终进度快照 Promise */
  glbReadyPromise: Promise<GlbLoadingProgressSnapshot>;
  /** 释放每盏灯独立克隆灯罩、家具嵌入式灯带材质与单件换色克隆材质 */
  disposeDynamicMaterials: () => void;
}

export type AssetMaterialGroup = 'device' | 'cabinet' | 'furniture';

const DEVICE_ASSET_IDS = new Set([
  'tv_wall',
  'fridge_double',
  'washer_dryer',
  'range_hood',
  'air_purifier',
  'toilet_standard',
  'shower_set',
  'shower_enclosure',
  'ev_charger_wallbox',
  'car_sedan',
]);

const INTERACTIVE_SMART_APPLIANCE_IDS = new Set([
  'tv_wall',
  'fridge_double',
  'washer_dryer',
  'range_hood',
  'air_purifier',
  'toilet_standard',
  'shower_set',
  'ev_charger_wallbox',
]);

/** 仅允许真正有状态/可控制的智能硬件与机电设备在 3D 视口可点击，家具床桌柜子等软装不可点击 */
export function isInteractiveDeviceAsset(asset: AssetDefinition): boolean {
  return asset.category === 'mep' || INTERACTIVE_SMART_APPLIANCE_IDS.has(asset.id);
}

const LIGHTING_ASSET_IDS = new Set(['ceiling_light', 'pendant_light']);
const SANITARY_ASSET_IDS = new Set(['toilet_standard', 'shower_set', 'shower_enclosure']);
const BED_ASSET_IDS = new Set(['bed_double', 'bed_single', 'bed_master_king', 'bed_guest_minimal']);
const SOFA_ASSET_IDS = new Set([
  'sofa_curved',
  'sofa_3seat',
  'sofa_l_shape',
  'armchair',
  'bed_bench',
  'patio_lounge_chair',
  'shoe_bench',
]);
const RUG_ASSET_IDS = new Set(['rug_rect', 'rug_round']);
const TABLE_STONE_ASSET_IDS = new Set([
  'dining_table',
  'dining_table_round',
  'island_dining_combo',
  'kitchen_island',
  'coffee_table_round_set',
  'coffee_table_rect',
  'side_table_round',
  'outdoor_table_round',
]);
const WOOD_CASE_ASSET_IDS = new Set(['desk_study', 'nightstand', 'tea_table', 'dressing_table']);
const PLANT_ASSET_IDS = new Set(['indoor_planter', 'potted_plant', 'courtyard_tree']);

const KITCHEN_CABINET_IDS = new Set([
  'kitchen_tall_cabinet',
  'kitchen_wall_cabinet',
  'kitchen_base_cabinet',
  'kitchen_sink_cabinet',
  'kitchen_stove_cabinet',
]);
const WARDROBE_CABINET_IDS = new Set(['wardrobe', 'wardrobe_l_corner']);
const WOOD_CABINET_IDS = new Set(['tv_console', 'bathroom_vanity', 'double_vanity', 'sideboard']);

const CABINET_ASSET_IDS = new Set([
  ...KITCHEN_CABINET_IDS,
  ...WARDROBE_CABINET_IDS,
  ...WOOD_CABINET_IDS,
  'entry_cabinet',
  'bookshelf',
  'mirror_cabinet',
]);

function fixtureKelvinToHex(kelvin: number): number {
  if (kelvin <= 2900) return 0xffcf92;
  if (kelvin <= 3900) return 0xffe6c2;
  return 0xf7f6f2;
}

function embeddedStripKelvinToHex(kelvin: number): number {
  if (kelvin <= 2850) return 0xffb866;
  if (kelvin <= 3350) return 0xffcb82;
  if (kelvin <= 4000) return 0xffe1b4;
  return 0xf1f5f9;
}

/** 按品类将全量资产归入三大材质体系：设备/卫浴/灯具(分品类专属质感) / 柜体(分区高通透) / 软装家居(分品类独立材质) */
export function classifyAssetMaterialGroup(asset: AssetDefinition): AssetMaterialGroup {
  if (asset.category === 'mep' || DEVICE_ASSET_IDS.has(asset.id)) {
    return 'device';
  }
  if (CABINET_ASSET_IDS.has(asset.id)) {
    return 'cabinet';
  }
  return 'furniture';
}

interface FixtureDiffuserEntry {
  itemId: string;
  roomId: string;
  material: THREE.MeshStandardMaterial;
}

interface EmbeddedLightStripEntry {
  itemId: string;
  zone: EmbeddedStripZone;
  material: THREE.MeshStandardMaterial;
}

interface EmbeddedHardwareMats {
  housing: THREE.MeshStandardMaterial;
  showcaseFrame: THREE.MeshStandardMaterial;
}

function isProtectedEmbeddedMesh(obj: THREE.Mesh): boolean {
  return Boolean(
    obj.userData?.isEmbeddedLightStrip ||
      obj.userData?.isEmbeddedLightHousing ||
      obj.userData?.isShowcaseFrame ||
      obj.userData?.isDynamicPart
  );
}

function bindEmbeddedStripMeshes(
  root: THREE.Object3D,
  itemId: string,
  embeddedStrips: EmbeddedLightStripEntry[],
  hardwareMats: EmbeddedHardwareMats,
  sharedZoneMats: Map<EmbeddedStripZone, THREE.MeshStandardMaterial>
): void {
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (obj.userData?.isEmbeddedLightStrip) {
      const zone = (obj.userData.embeddedStripZone as EmbeddedStripZone | undefined) ?? 'cabinet_under';
      let stripMat = sharedZoneMats.get(zone);
      if (!stripMat) {
        stripMat = new THREE.MeshStandardMaterial({
          color: 0x454a54,
          emissive: 0xffd79b,
          emissiveIntensity: 0,
          roughness: 0.22,
          metalness: 0.04,
        });
        sharedZoneMats.set(zone, stripMat);
        embeddedStrips.push({ itemId, zone, material: stripMat });
      }
      obj.material = stripMat;
      obj.castShadow = false;
      obj.receiveShadow = false;
      obj.renderOrder = 3;
    } else if (obj.userData?.isEmbeddedLightHousing) {
      obj.material = hardwareMats.housing;
      obj.castShadow = false;
      obj.receiveShadow = false;
      obj.renderOrder = 3;
    } else if (obj.userData?.isShowcaseFrame) {
      obj.material = hardwareMats.showcaseFrame;
      obj.castShadow = false;
      obj.receiveShadow = false;
      obj.renderOrder = 3;
    }
  });
}

function applyCategoryMaterialTheme(
  root: THREE.Object3D,
  resolved: ResolvedItem,
  materials: WhiteModelMaterials,
  fixtureDiffusers: FixtureDiffuserEntry[],
  embeddedStrips: EmbeddedLightStripEntry[],
  hardwareMats: EmbeddedHardwareMats,
  sharedZoneMats: Map<EmbeddedStripZone, THREE.MeshStandardMaterial>
): AssetMaterialGroup {
  const asset = resolved.asset;
  const group = classifyAssetMaterialGroup(asset);

  // 先行绑定家具/展柜模型本体自带的嵌入式 LED 灯芯、阳极铝槽与极窄玻璃展柜铝框，避免被品类材质覆写
  bindEmbeddedStripMeshes(root, resolved.spec.id, embeddedStrips, hardwareMats, sharedZoneMats);

  const glassMat = materials.get('glass');
  const mepMat = materials.get('mep');
  const mepHiMat = materials.get('mepHighlight');
  const metalMat = materials.get('metal');
  const furnMat = materials.get('furniture');
  const furnSoftMat = materials.get('furnitureSoft');
  const furnAccentMat = materials.get('furnitureAccent');
  const woodLightMat = materials.get('woodLight');
  const plantMat = materials.get('plant');
  const accentSrc = new Set<THREE.Material>([furnAccentMat, metalMat]);

  // =========================================================================
  // A. 软装家居品类（彻底拆开床品 / 沙发 / 地毯 / 岩板台面 / 原木 / 绿植，拒绝一池复用）
  // =========================================================================
  if (group === 'furniture') {
    if (BED_ASSET_IDS.has(asset.id)) {
      const roomIdLower = (resolved.spec.roomId ?? '').toLowerCase();
      const isMasterBed =
        asset.id === 'bed_master_king' ||
        asset.id === 'bed_double' ||
        roomIdLower.includes('master') ||
        roomIdLower.includes('主卧');
      const frameMat = materials.get('bedFrame');
      const linensMat = materials.get('bedLinens');
      const throwMat = materials.get(isMasterBed ? 'bedThrowMaster' : 'bedThrowGuest');
      root.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh) || isProtectedEmbeddedMesh(obj)) return;
        if (obj.material === woodLightMat) return; // 保留温润白橡木圆脚
        if (obj.material === furnAccentMat) {
          obj.material = throwMat;
        } else if (obj.material === furnSoftMat) {
          obj.material = linensMat;
        } else if (obj.material === furnMat) {
          obj.material = frameMat;
        }
      });
      return group;
    }

    if (SOFA_ASSET_IDS.has(asset.id)) {
      const sofaMat = materials.get('sofaFabric');
      const pillowMat = materials.get('sofaPillow');
      root.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh) || isProtectedEmbeddedMesh(obj)) return;
        if (obj.material === woodLightMat || obj.material === metalMat) return;
        if (obj.material === furnAccentMat) {
          obj.material = pillowMat;
        } else if (obj.material === furnSoftMat || obj.material === furnMat) {
          obj.material = sofaMat;
        }
      });
      return group;
    }

    if (RUG_ASSET_IDS.has(asset.id)) {
      const rugMat = materials.get('rugFabric');
      root.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh) || isProtectedEmbeddedMesh(obj)) return;
        obj.material = rugMat;
      });
      return group;
    }

    if (TABLE_STONE_ASSET_IDS.has(asset.id)) {
      const stoneMat = materials.get('stoneCounter');
      const walnutMat = materials.get('woodWalnut');
      const chromeMat = materials.get('sanitaryMetal');
      const isIsland = asset.id === 'island_dining_combo' || asset.id === 'kitchen_island';
      const isRoundTable =
        asset.id === 'coffee_table_round_set' ||
        asset.id === 'side_table_round' ||
        asset.id === 'dining_table_round' ||
        asset.id === 'outdoor_table_round';
      root.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh) || isProtectedEmbeddedMesh(obj)) return;
        if (obj.material === glassMat) return;
        if (obj.material === metalMat) {
          obj.material = chromeMat;
        } else if (isIsland && obj.material === furnAccentMat) {
          // 岛台石材包框台面 -> 哑光雪花白岩板
          obj.material = stoneMat;
        } else if (isRoundTable && obj.material === furnAccentMat) {
          // 圆形茶几撞色层 -> 浅胡桃实木
          obj.material = walnutMat;
        } else if (obj.material === furnMat) {
          obj.material = isIsland ? materials.get('cabinetKitchen') : stoneMat;
        } else if (isRoundTable && obj.material === woodLightMat) {
          obj.material = walnutMat;
        }
      });
      return group;
    }

    if (WOOD_CASE_ASSET_IDS.has(asset.id)) {
      const walnutMat = materials.get('woodWalnut');
      const chromeMat = materials.get('sanitaryMetal');
      root.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh) || isProtectedEmbeddedMesh(obj)) return;
        if (obj.material === metalMat) {
          obj.material = chromeMat;
        } else if (obj.material === furnAccentMat || obj.material === furnMat) {
          obj.material = walnutMat;
        }
      });
      return group;
    }

    if (asset.id === 'office_chair' || asset.id === 'dining_chair' || asset.id === 'bar_stool') {
      const fabricMat = materials.get('sofaFabric');
      const walnutMat = materials.get('woodWalnut');
      const chromeMat = materials.get('sanitaryMetal');
      root.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh) || isProtectedEmbeddedMesh(obj)) return;
        if (obj.material === metalMat) {
          obj.material = chromeMat;
        } else if (obj.material === furnSoftMat) {
          obj.material = fabricMat;
        } else if (obj.material === furnAccentMat) {
          obj.material = walnutMat;
        }
      });
      return group;
    }

    if (PLANT_ASSET_IDS.has(asset.id)) {
      const potStoneMat = materials.get('stoneCounter');
      const soilWalnutMat = materials.get('woodWalnut');
      root.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh) || isProtectedEmbeddedMesh(obj)) return;
        if (obj.material === plantMat) return; // 保留莫兰迪灰鼠尾草绿叶
        if (obj.material === furnAccentMat) {
          obj.material = soilWalnutMat;
        } else if (obj.material === furnMat || obj.material === furnSoftMat) {
          obj.material = potStoneMat;
        }
      });
      return group;
    }

    if (asset.id === 'bathtub') {
      const ceramicMat = materials.get('sanitaryCeramic');
      const chromeMat = materials.get('sanitaryMetal');
      root.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh) || isProtectedEmbeddedMesh(obj)) return;
        if (obj.material === chromeMat || obj.material === furnSoftMat) return;
        obj.material = accentSrc.has(obj.material as THREE.Material) ? chromeMat : ceramicMat;
      });
      return group;
    }

    if (asset.id === 'floor_lamp') {
      const stoneMat = materials.get('stoneCounter');
      const lampMetalMat = materials.get('lightingMetal');
      const diffuserMat = materials.get('lightingDiffuser');
      root.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh) || isProtectedEmbeddedMesh(obj)) return;
        if (obj.material === metalMat) {
          obj.material = lampMetalMat;
        } else if (obj.material === furnMat) {
          obj.material = stoneMat;
        } else if (obj.material === furnSoftMat) {
          obj.material = diffuserMat;
        }
      });
      return group;
    }

    return group;
  }

  // =========================================================================
  // B. 柜体品类（整体厨房保留无缝石材台面/曜石微晶灶/深钛踢脚线/拉丝五金，其余柜体按空间微区分）
  // =========================================================================
  if (group === 'cabinet') {
    if (KITCHEN_CABINET_IDS.has(asset.id)) {
      const kitchenCabMat = materials.get('cabinetKitchen');
      const stoneMat = materials.get('stoneCounter');
      const gunmetalMat = materials.get('applianceGunmetal');
      const sanitaryMetalMat = materials.get('sanitaryMetal');
      const frameDarkMat = materials.get('windowFrame');
      const preservedKitchenMats = new Set<THREE.Material>([
        kitchenCabMat,
        stoneMat,
        gunmetalMat,
        sanitaryMetalMat,
        frameDarkMat,
        glassMat,
      ]);
      root.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh) || isProtectedEmbeddedMesh(obj)) return;
        const curMat = obj.material as THREE.Material;
        if (!preservedKitchenMats.has(curMat)) {
          if (curMat === metalMat) {
            obj.material = sanitaryMetalMat;
          } else if (accentSrc.has(curMat)) {
            obj.material = frameDarkMat;
          } else {
            obj.material = kitchenCabMat;
          }
        }
        obj.castShadow = true;
        obj.receiveShadow = true;
      });
      return group;
    }

    const cabMat = WARDROBE_CABINET_IDS.has(asset.id)
      ? materials.get('cabinetWardrobe')
      : WOOD_CABINET_IDS.has(asset.id)
        ? materials.get('cabinetWood')
        : materials.get('cabinet');
    const cabAccentMat = materials.get('cabinetAccent');
    const sanitaryMetalMat = materials.get('sanitaryMetal');
    const sanitaryCeramicMat = materials.get('sanitaryCeramic');
    const isBathVanity = asset.id === 'bathroom_vanity' || asset.id === 'double_vanity';
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || isProtectedEmbeddedMesh(obj)) return;
      if (obj.material === glassMat) return;
      if (isBathVanity && obj.material === metalMat) {
        obj.material = sanitaryMetalMat;
        obj.castShadow = true;
        obj.receiveShadow = true;
        return;
      }
      if (isBathVanity && obj.material === furnSoftMat) {
        obj.material = sanitaryCeramicMat;
        obj.castShadow = true;
        obj.receiveShadow = true;
        return;
      }
      obj.material = accentSrc.has(obj.material as THREE.Material) ? cabAccentMat : cabMat;
      // 高通透柜体不投厚重实影，并延后渲染顺序确保背后床/灯光/地毯清晰可见
      obj.castShadow = false;
      obj.receiveShadow = true;
      obj.renderOrder = 2;
    });
    return group;
  }

  // =========================================================================
  // C. 设备/灯具/卫浴品类（按具体产品品类分配完全独立材质；灯具灯罩按房间克隆独立发光实例）
  // =========================================================================
  if (
    asset.id === 'car_sedan' ||
    asset.id === 'ev_charger_wallbox' ||
    asset.id === 'wall_boiler'
  ) {
    return group;
  }
  if (LIGHTING_ASSET_IDS.has(asset.id)) {
    // 顶面主灯轻量化微透处理：避免在无顶板鸟瞰剖切视角下过于抢眼或投下硬影
    const lightMetal =
      asset.id === 'pendant_light' ? materials.get('lightingMetal') : materials.get('metal');
    const baseDiffuser = materials.get('lightingDiffuser') as THREE.MeshStandardMaterial;
    const instanceDiffuser = baseDiffuser.clone();
    instanceDiffuser.transparent = true;
    instanceDiffuser.opacity = 0.45;
    instanceDiffuser.depthWrite = false;
    fixtureDiffusers.push({
      itemId: resolved.spec.id,
      roomId: resolved.spec.roomId ?? '',
      material: instanceDiffuser,
    });
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      if (obj.material === glassMat || obj.material === mepHiMat) return;
      obj.material = obj.material === mepMat ? instanceDiffuser : lightMetal;
      obj.castShadow = false;
      obj.receiveShadow = false;
    });
    return group;
  }

  if (SANITARY_ASSET_IDS.has(asset.id)) {
    const ceramicMat = materials.get('sanitaryCeramic');
    const chromeMat = materials.get('sanitaryMetal');
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      if (obj.material === glassMat) return;
      obj.material = accentSrc.has(obj.material as THREE.Material) ? chromeMat : ceramicMat;
      obj.castShadow = true;
      obj.receiveShadow = true;
    });
    return group;
  }

  if (asset.id === 'fridge_double') {
    const fridgeBody = materials.get('fridgeBody');
    const fridgeTrim = materials.get('fridgeTrim');
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      if (obj.material === glassMat) return;
      obj.material = accentSrc.has(obj.material as THREE.Material) ? fridgeTrim : fridgeBody;
      obj.castShadow = true;
      obj.receiveShadow = true;
    });
    return group;
  }

  if (asset.id === 'washer_dryer') {
    const mistMat = materials.get('applianceMist');
    const gunmetalMat = materials.get('applianceGunmetal');
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      if (obj.material === glassMat) return;
      obj.material = accentSrc.has(obj.material as THREE.Material) ? gunmetalMat : mistMat;
      obj.castShadow = true;
      obj.receiveShadow = true;
    });
    return group;
  }

  if (asset.id === 'range_hood') {
    const gunmetalMat = materials.get('applianceGunmetal');
    const chromeMat = materials.get('sanitaryMetal');
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      if (obj.material === glassMat) return;
      obj.material = accentSrc.has(obj.material as THREE.Material) ? chromeMat : gunmetalMat;
      obj.castShadow = false;
      obj.receiveShadow = true;
    });
    return group;
  }

  if (asset.id === 'tv_wall') {
    const screenMat = materials.get('deviceAccent');
    const frameMat = materials.get('applianceGunmetal');
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      if (obj.material === glassMat) return;
      obj.material = obj.material === metalMat ? frameMat : screenMat;
      obj.castShadow = false;
      obj.receiveShadow = true;
    });
    return group;
  }

  if (asset.id === 'ac_wall_indoor') {
    const devMat = materials.get('device');
    const trimMat = materials.get('metal');
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      if (obj.material === glassMat || obj.material === mepHiMat) return;
      obj.material = accentSrc.has(obj.material as THREE.Material) ? trimMat : devMat;
      obj.castShadow = false;
      obj.receiveShadow = true;
    });
    return group;
  }

  if (
    asset.id === 'wifi_ac_router' ||
    asset.id === 'wifi_ceiling_ap' ||
    asset.id === 'wifi_ap_panel'
  ) {
    // Wi-Fi 硬件实体：高对比珠光陶瓷白外壳 + 深钛灰阳极天线/接口饰件，俯视与透视墙下清晰可辨
    const devMat = materials.get('device');
    const gunmetalMat = materials.get('applianceGunmetal');
    root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      if (obj.material === glassMat || obj.material === mepHiMat) return;
      obj.material = obj.material === gunmetalMat ? gunmetalMat : devMat;
      obj.castShadow = false;
      obj.receiveShadow = true;
    });
    return group;
  }

  // 其余机电面板（开关/插座/配电箱）：哑光白面板 + 拉丝银灰细微饰件（不投阴影，节省 Shadow Pass Draw Calls）
  const devMat = materials.get('device');
  const trimMat = materials.get('metal');
  root.traverse((obj) => {
    if (!(obj instanceof THREE.Mesh)) return;
    if (obj.material === glassMat || obj.material === mepMat || obj.material === mepHiMat) {
      return;
    }
    obj.material = accentSrc.has(obj.material as THREE.Material) ? trimMat : devMat;
    obj.castShadow = false;
    obj.receiveShadow = true;
  });
  return group;
}

export interface BuildThreeFloorPlanOptions {
  /** 跳过生成装饰描边线 LineSegments（官网首页默认关闭描边时直接省掉数百个 EdgesGeometry） */
  skipEdges?: boolean;
  /** 跳过剖切低墙壳（官网展厅仅展示完整墙体，省 50% 墙体构建耗时与显存） */
  skipCutGroup?: boolean;
  /** 可选外部 GLB 覆写表（默认读取全局 GLB_ASSET_OVERRIDES） */
  glbOverrides?: Record<string, GlbAssetMapping>;
  /** GLB 异步热替换实时进度回调 */
  onGlbProgress?: (snapshot: GlbLoadingProgressSnapshot) => void;
  /** 单个 GLB 资产完成热替换时回调（供视口刷新阴影、平滑淡入与用电设备三态特效对齐） */
  onGlbAssetSwapped?: (info: {
    itemId: string;
    assetId: string;
    group: THREE.Group;
    glbGroup: THREE.Group;
    fromCache: boolean;
  }) => void;
}

/**
 * 严格按最近车库门洞的室内法向推导车辆入库方向（世界 2D 单位向量 [nx, nz]：门洞 → 车库室内）。
 * 离家出库方向恒为 -inwardNormal2D（车库室内 → 穿过门洞驶向库外车道），与车身车头朝内或朝外无关。
 */
export function resolveVehicleInwardNormal2D(
  compiled: CompiledFloorPlan,
  itemXMm: number,
  itemYMm: number,
  fallbackRotationRad: number
): [number, number] {
  const wallById = new Map(compiled.spec.walls.map((w) => [w.id, w]));
  let bestNormal: [number, number] | null = null;
  let bestDistSq = Number.POSITIVE_INFINITY;

  for (const opening of compiled.spec.openings) {
    if (opening.type !== 'garage_door') continue;
    const hostWall = wallById.get(opening.wallId);
    if (!hostWall) continue;
    const wallGeo = getWallGeometry(hostWall, compiled.standards);
    const orient = resolveGarageDoorOrientation(
      opening,
      wallGeo,
      compiled.spec.rooms,
      compiled.boundsMm
    );
    const dx = itemXMm - orient.openingCenterMm[0];
    const dy = itemYMm - orient.openingCenterMm[1];
    const dSq = dx * dx + dy * dy;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      bestNormal = orient.inwardNormal2D;
    }
  }

  if (bestNormal) return bestNormal;
  return [Math.sin(fallbackRotationRad), Math.cos(fallbackRotationRad)];
}

/** 第二阶段（Three.js）：构建完整 3D 白模场景树，并按「设备 / 柜体 / 家居」三类自动分配材质 */
export function buildThreeFloorPlan(
  compiled: CompiledFloorPlan,
  materials: WhiteModelMaterials,
  options?: BuildThreeFloorPlanOptions
): BuiltThreeFloorPlan {
  const root = new THREE.Group();
  root.name = `floorplan_${compiled.spec.meta.id}`;

  const architecture = buildArchitecture(
    compiled.spec,
    compiled.standards,
    compiled.boundsMm,
    materials,
    { skipCutGroup: options?.skipCutGroup }
  );
  root.add(architecture.group);

  const itemsRoot = new THREE.Group();
  itemsRoot.name = 'items_root';
  const itemGroups = new Map<string, { group: THREE.Group; resolved: ResolvedItem }>();
  const fixtureDiffusers: FixtureDiffuserEntry[] = [];
  const embeddedStrips: EmbeddedLightStripEntry[] = [];
  const sharedEmbeddedZoneMats = new Map<EmbeddedStripZone, THREE.MeshStandardMaterial>();
  const embeddedHardwareMats: EmbeddedHardwareMats = {
    housing: new THREE.MeshStandardMaterial({
      color: 0x343942,
      roughness: 0.44,
      metalness: 0.56,
    }),
    showcaseFrame: new THREE.MeshStandardMaterial({
      color: 0x3b4049,
      roughness: 0.34,
      metalness: 0.68,
    }),
  };
  const itemOverrideMaterials = new Map<string, THREE.Material[]>();
  const glassMat = materials.get('glass');

  // 索引全部车库门枢轴与运动学，用于「车等门让开、门等车清空」双向物理互锁
  const garageDoorPivots = new Map<
    string,
    { pivot: THREE.Object3D; kin: GarageDoorKinematics }
  >();
  architecture.group.traverse((obj) => {
    if (obj.userData?.openingPivot === true && obj.userData?.openingKind === 'garage_door') {
      const openingId = obj.userData.openingId as string | undefined;
      const kin = obj.userData.garageKinematics as GarageDoorKinematics | undefined;
      if (openingId && kin) {
        garageDoorPivots.set(openingId, { pivot: obj, kin });
      }
    }
  });
  const vehicleDoorStatuses = new Map<string, VehiclePhysicalDoorwayStatus>();

  const findNearestGarageDoorPivot = (itemXMm: number, itemYMm: number) => {
    let best: { openingId: string; pivot: THREE.Object3D; kin: GarageDoorKinematics } | null = null;
    let bestDistSq = Number.POSITIVE_INFINITY;
    for (const [openingId, entry] of garageDoorPivots.entries()) {
      const dx = itemXMm - entry.kin.openingCenterMm[0];
      const dy = itemYMm - entry.kin.openingCenterMm[1];
      const dSq = dx * dx + dy * dy;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = { openingId, pivot: entry.pivot, kin: entry.kin };
      }
    }
    return best;
  };

  /** 计算车辆本体（不含叠加光效）的实时世界 3D 包围盒 */
  const computeCarBodyWorldBox = (holder: THREE.Group): THREE.Box3 => {
    holder.updateMatrixWorld(true);
    const body = holder.children[0] ?? holder;
    return new THREE.Box3().setFromObject(body);
  };

  /**
   * 实时 3D 体积相交判定：检查是否有任意车辆包围盒与门洞净空体积（完整结构墙厚 × 净宽 × 净高）相交。
   * 绝不使用单平面中线或百分比近似，覆盖车头刚越过外墙 1mm 起的全程区间。
   */
  const inspectOpeningDoorwayOccupancy = (
    openingId: string
  ): { occupied: boolean; requiredOpenFrac: number } => {
    const doorEntry = garageDoorPivots.get(openingId);
    if (!doorEntry) return { occupied: false, requiredOpenFrac: 0 };
    const doorwayBox = computeGarageDoorClearanceVolumeBox3(doorEntry.pivot, 0.02);
    if (doorwayBox.isEmpty()) return { occupied: false, requiredOpenFrac: 0 };

    let occupied = false;
    let requiredOpenFrac = 0;
    for (const [, entry] of itemGroups.entries()) {
      if (entry.resolved.asset.id !== 'car_sedan') continue;
      const carBox = computeCarBodyWorldBox(entry.group);
      if (!carBox.isEmpty() && carBox.intersectsBox(doorwayBox)) {
        occupied = true;
        const req = computeGarageDoorClearanceFraction(doorEntry.kin, carBox.max.y, 0.08);
        if (req > requiredOpenFrac) requiredOpenFrac = req;
      }
    }
    return { occupied, requiredOpenFrac };
  };
  const sanitaryMetalMat = materials.get('sanitaryMetal');
  const woodLightMat = materials.get('woodLight');

  const applyItemColorOverrideInternal = (itemId: string, colorHex: string | null) => {
    const entry = itemGroups.get(itemId);
    if (!entry) return;

    const prevClones = itemOverrideMaterials.get(itemId);
    if (prevClones) {
      prevClones.forEach((m) => m.dispose());
      itemOverrideMaterials.delete(itemId);
    }

    const diffuserSet = new Set<THREE.Material>(
      fixtureDiffusers.filter((f) => f.itemId === itemId).map((f) => f.material)
    );

    if (!colorHex) {
      entry.group.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh) || isProtectedEmbeddedMesh(obj)) return;
        const base = obj.userData.__baseMaterial as THREE.Material | undefined;
        if (base) {
          obj.material = base;
        }
      });
      return;
    }

    const nextClones: THREE.Material[] = [];
    const targetColor = new THREE.Color(colorHex);
    const isLightFixture = LIGHTING_ASSET_IDS.has(entry.resolved.asset.id);
    const isBed = BED_ASSET_IDS.has(entry.resolved.asset.id);

    entry.group.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh) || isProtectedEmbeddedMesh(obj)) return;
      if (!obj.userData.__baseMaterial) {
        obj.userData.__baseMaterial = obj.material;
      }
      const base = obj.userData.__baseMaterial as THREE.Material;
      if (base === glassMat) return;
      // 灯具换色只换灯体金属色，不覆盖实时发光灯罩；床品换色保留白橡木圆脚；通用资产保留铬五金
      if (isLightFixture && diffuserSet.has(base)) return;
      if (isBed && base === woodLightMat) return;
      if (!isLightFixture && base === sanitaryMetalMat && !SANITARY_ASSET_IDS.has(entry.resolved.asset.id)) {
        return;
      }

      if (base instanceof THREE.MeshStandardMaterial) {
        const cloned = base.clone();
        cloned.color.copy(targetColor);
        cloned.needsUpdate = true;
        obj.material = cloned;
        nextClones.push(cloned);
      }
    });

    if (nextClones.length > 0) {
      itemOverrideMaterials.set(itemId, nextClones);
    }
  };

  const activeGlbOverrides = options?.glbOverrides ?? GLB_ASSET_OVERRIDES;
  interface PendingGlbTask {
    resolved: ResolvedItem;
    holder: THREE.Group;
    proceduralModel: THREE.Group;
    mapping: GlbAssetMapping;
  }
  const pendingGlbTasks: PendingGlbTask[] = [];

  for (const resolved of compiled.resolvedItems) {
    const materialGroup = classifyAssetMaterialGroup(resolved.asset);
    const interactiveDevice = isInteractiveDeviceAsset(resolved.asset);
    const holder = new THREE.Group();
    holder.name = `item_${resolved.spec.id}`;
    holder.position.set(mm(resolved.xMm), mm(resolved.elevationMm), mm(resolved.yMm));
    holder.rotation.y = resolved.rotationRad;
    holder.userData = {
      selectableType: 'item',
      itemId: resolved.spec.id,
      assetId: resolved.asset.id,
      category: resolved.asset.category,
      materialGroup,
      interactiveDevice,
    };

    // 先同步构建程序化低多边形白模（保证 0ms 首帧即刻渲染）并按品类赋专属材质
    const proceduralModel = resolved.asset.build({
      size: resolved.size,
      materials,
      params: resolved.spec.params,
      showEdges: !options?.skipEdges,
    });
    applyCategoryMaterialTheme(
      proceduralModel,
      resolved,
      materials,
      fixtureDiffusers,
      embeddedStrips,
      embeddedHardwareMats,
      sharedEmbeddedZoneMats
    );
    // 同件家具/柜体/设备内静态同材质子网格自动合批，单件从 10~40 Draw Calls 压降至 1~2 Draw Calls
    mergeGroupMeshesByMaterial(proceduralModel, {
      keepPredicate: (mesh) => isProtectedEmbeddedMesh(mesh),
    });
    holder.add(proceduralModel);

    // 若在 glbOverrides 中配置了外部 .glb，记录热替换任务（待合批控制器就绪后并发拉取）
    const glbMapping = activeGlbOverrides[resolved.asset.id];
    if (glbMapping) {
      pendingGlbTasks.push({ resolved, holder, proceduralModel, mapping: glbMapping });
    }

    itemsRoot.add(holder);
    itemGroups.set(resolved.spec.id, { group: holder, resolved });

    // 支持 JSON 中按单件 params.customColor 持久化自定义配色
    const presetHex = resolved.spec.params?.customColor;
    if (typeof presetHex === 'string' && /^#[0-9a-fA-F]{6}$/.test(presetHex)) {
      applyItemColorOverrideInternal(resolved.spec.id, presetHex);
    }
  }

  root.add(itemsRoot);

  // 全屋墙脚地面微 AO + 家具/车辆合批接触阴影 + 墙顶极细剖切轮廓线（仅增 +2 静态 Draw Calls）
  const architecturalPolish = createArchitecturalPolishController(compiled, architecture, 'night');
  root.add(architecturalPolish.root);

  const layerState = {
    architecture: true,
    furniture: true,
    mep: true,
    edges: true,
  };
  let lastCutWalls = new Set<string>();
  let lastCutHeight = compiled.standards.architecture.cutawayWallHeight;
  let lightingDesignMode: LightingDesignMode =
    compiled.spec.meta.lightingDesignMode ?? 'main_light';
  let acDesignMode: AcDesignMode = compiled.spec.meta.acDesignMode ?? 'central';

  const applyVisibility = () => {
    architecture.group.visible = layerState.architecture;
    for (const { group, resolved } of itemGroups.values()) {
      const isMep = resolved.asset.category === 'mep';
      let visible = isMep ? layerState.mep : layerState.furniture;

      // 无主灯模式下隐藏传统吸顶主灯与主吊灯，由 3D 防眩筒射灯 + 磁吸轨道 + 线性灯带接管
      if (visible && lightingDesignMode === 'no_main_light' && LIGHTING_ASSET_IDS.has(resolved.asset.id)) {
        visible = false;
      }

      // 中央空调模式下隐藏壁挂分体式空调室内机，由 3D 吊顶嵌入式加长线性出风口接管
      if (visible && acDesignMode === 'central' && resolved.asset.id === 'ac_wall_indoor') {
        visible = false;
      }

      // 若挂接在当前已剖切压低的前墙上且高出剖切线，则隐藏防悬空
      if (
        visible &&
        resolved.asset.mountType === 'wall' &&
        resolved.spec.placement.mode === 'wall_attach' &&
        lastCutWalls.has(resolved.spec.placement.wallId)
      ) {
        const bottomMm =
          resolved.asset.pivotY === 'center'
            ? resolved.elevationMm - resolved.size.height / 2
            : resolved.elevationMm;
        if (bottomMm >= lastCutHeight - 40) {
          visible = false;
        }
      }

      // 顶面灯具在智能剖切/低墙模式下适当隐藏以免遮挡俯视构图（保留餐吊灯低垂感除外，或由图层控制）
      group.visible = visible;
    }

    root.traverse((obj) => {
      if (obj.userData?.isEdgeLine) {
        obj.visible = layerState.edges;
      }
    });
  };

  // 预分配每帧复用缓存与状态签名，避免 syncFixtureLights / syncEmbeddedLightStrips 热循环重复计算与 GC
  let lastFixtureSyncKey = '';
  let lastStripSyncKey = '';
  const fixtureRoomAccum = new Map<string, { count: number; sumB: number; sumK: number }>();
  const stripByZoneCache = new Map<string, EmbeddedLightStripStateSample>();

  // 落定态跨件静态合批缓存（不破坏任何原组结构，仅在 3D 成型落定态切换展示以将架构+家居 Draw Calls 压至 ~15）
  let settledBatchActive = false;
  let settledBatchToggleCount = 0;
  let settledBatchGroup: THREE.Group | null = null;
  let settledBatchedSources: THREE.Mesh[] = [];
  let settledBatchGeos: THREE.BufferGeometry[] = [];

  const clearSettledBatch = () => {
    if (settledBatchActive) {
      for (const m of settledBatchedSources) m.layers.set(0);
      settledBatchActive = false;
      settledBatchToggleCount += 1;
    }
    if (settledBatchGroup) {
      root.remove(settledBatchGroup);
      settledBatchGroup = null;
    }
    for (const g of settledBatchGeos) g.dispose();
    settledBatchGeos = [];
    settledBatchedSources = [];
  };

  const setSettledBatchEnabledInternal = (enabled: boolean) => {
    if (enabled === settledBatchActive) return;
    if (!enabled) {
      for (const m of settledBatchedSources) m.layers.set(0);
      if (settledBatchGroup) settledBatchGroup.visible = false;
      settledBatchActive = false;
      settledBatchToggleCount += 1;
      return;
    }

    if (!settledBatchGroup) {
      const diffuserMats = new Set<THREE.Material>(fixtureDiffusers.map((f) => f.material));
      const candidates: THREE.Mesh[] = [];
      const collectVisibleMeshes = (objRoot: THREE.Object3D, skipOpeningPivots = false) => {
        objRoot.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh) || !obj.visible) return;
          if (!Array.isArray(obj.material) && diffuserMats.has(obj.material)) return;
          // 确认从当前节点到 objRoot 路径全部可见；
          // 跳过独立开合门扇/卷帘车库门枢轴（openingPivot），使场景切换开关门或车库门收折期间静态合批全程零拆散、零重建、零残影
          let p: THREE.Object3D | null = obj;
          while (p && p !== objRoot) {
            if (!p.visible) return;
            if (skipOpeningPivots && p.userData?.openingPivot === true) return;
            p = p.parent;
          }
          candidates.push(obj);
        });
      };

      if (architecture.group.visible) {
        collectVisibleMeshes(architecture.group, true);
      }
      for (const { group, resolved } of itemGroups.values()) {
        if (!group.visible) continue;
        if (resolved.asset.id === 'car_sedan' || resolved.asset.id === 'ev_charger_wallbox') {
          continue;
        }
        // 包含所有可见资产主体网格；源网格切至 Layer 2 跳过 WebGL 绘制同时保持 Raycaster 100% 可点击拾取！
        collectVisibleMeshes(group, false);
      }

      const builtBatch = buildNonDestructiveMergedBatch(candidates, root);
      settledBatchGroup = builtBatch.group;
      settledBatchedSources = builtBatch.batchedSources;
      settledBatchGeos = builtBatch.createdGeometries;
      root.add(settledBatchGroup);
    }

    for (const m of settledBatchedSources) m.layers.set(2);
    settledBatchGroup.visible = true;
    settledBatchActive = true;
    settledBatchToggleCount += 1;
  };

  // 初始化时立即同步一次图层/无主灯/中央空调可见性（避免默认 central 模式下挂机残留可见）
  applyVisibility();

  // 并发执行外部 GLB 热替换队列：实时上报字节与件数进度；失败静默回退程序化白模，永不阻塞首帧
  let sceneDisposed = false;
  let swappedGlbCount = 0;
  const totalGlbCount = pendingGlbTasks.length;

  let glbReadyPromise: Promise<GlbLoadingProgressSnapshot>;
  if (totalGlbCount === 0) {
    const doneSnapshot: GlbLoadingProgressSnapshot = {
      percent: 100,
      stage: '正在点亮暗夜无主灯',
      loadedCount: 0,
      totalCount: 0,
      loadedBytes: 0,
      totalBytes: 0,
      done: true,
      failedCount: 0,
    };
    options?.onGlbProgress?.(doneSnapshot);
    glbReadyPromise = Promise.resolve(doneSnapshot);
  } else {
    let completedCount = 0;
    let failedCount = 0;
    const perTaskBytes = new Map<number, { loaded: number; total: number }>();

    const emitGlbProgress = (done = false): GlbLoadingProgressSnapshot => {
      let loadedBytes = 0;
      let totalBytes = 0;
      for (const b of perTaskBytes.values()) {
        loadedBytes += b.loaded;
        totalBytes += b.total;
      }
      const countRatio = completedCount / totalGlbCount;
      const byteRatio = totalBytes > 0 ? Math.min(1, loadedBytes / totalBytes) : countRatio;
      const blended = done ? 1 : Math.min(0.96, countRatio * 0.55 + byteRatio * 0.45);
      const percent = done ? 100 : Math.max(12, Math.min(96, Math.round(12 + blended * 84)));
      const stage = done
        ? '正在点亮暗夜无主灯'
        : `正在加载精选家居模型 (${completedCount}/${totalGlbCount})`;
      const snap: GlbLoadingProgressSnapshot = {
        percent,
        stage,
        loadedCount: completedCount,
        totalCount: totalGlbCount,
        loadedBytes,
        totalBytes,
        done,
        failedCount,
      };
      if (!sceneDisposed) {
        options?.onGlbProgress?.(snap);
      }
      return snap;
    };

    emitGlbProgress(false);

    glbReadyPromise = Promise.all(
      pendingGlbTasks.map((task, idx) => {
        const fromCache = isGlbUrlCached(task.mapping.url);
        return loadNormalizedGlbAsset(
          task.mapping,
          task.resolved.size,
          task.resolved.asset.pivotY,
          task.resolved.asset.pivotZ,
          materials,
          {
            assetId: task.resolved.asset.id,
            itemParams: task.resolved.spec.params,
            onProgress: (loaded, total) => {
              perTaskBytes.set(idx, { loaded, total });
              emitGlbProgress(false);
            },
          }
        )
          .then((glbGroup) => {
            completedCount += 1;
            if (sceneDisposed) {
              const glbOwned = glbGroup.userData.ownedMaterials as THREE.Material[] | undefined;
              if (glbOwned) for (const m of glbOwned) m.dispose();
              return;
            }
            // 仅在显式 white_sculpture 模式下套用白模品类主题；luxury_dark / preserve 保留源多材质或暗夜轻奢语义槽
            if (task.mapping.materialMode === 'white_sculpture') {
              applyCategoryMaterialTheme(
                glbGroup,
                task.resolved,
                materials,
                fixtureDiffusers,
                embeddedStrips,
                embeddedHardwareMats,
                sharedEmbeddedZoneMats
              );
            }
            const wasBatched = settledBatchActive;
            clearSettledBatch();
            // 释放被热替换掉的程序化占位体自有克隆材质（如 car_sedan / ev_charger_wallbox）
            const oldOwned = task.proceduralModel.userData?.ownedMaterials as THREE.Material[] | undefined;
            if (oldOwned) {
              for (const m of oldOwned) m.dispose();
            }
            task.holder.remove(task.proceduralModel);
            task.holder.add(glbGroup);
            // 保留宿主 userData（interactiveDevice / itemId / assetId），确保 #387 三态悬停/点击/运行特效零失效
            task.holder.userData.glbSwapped = true;
            // 若车辆 GLB 热替换完成，重算物理包围盒并重新同步当前透明度状态
            task.holder.userData.carPhysicalBounds = undefined;
            task.holder.userData.lastAppliedVehicleOpacity = undefined;
            swappedGlbCount += 1;
            if (wasBatched) {
              setSettledBatchEnabledInternal(true);
            }
            options?.onGlbAssetSwapped?.({
              itemId: task.resolved.spec.id,
              assetId: task.resolved.asset.id,
              group: task.holder,
              glbGroup,
              fromCache,
            });
            emitGlbProgress(false);
          })
          .catch(() => {
            // 单个 GLB 加载失败时静默回退保留程序化占位体，绝不阻断整体进度或白屏
            completedCount += 1;
            failedCount += 1;
            emitGlbProgress(false);
          });
      })
    ).then(() => emitGlbProgress(true));
  }

  return {
    root,
    architecture,
    architecturalPolish,
    itemGroups,
    syncCutawayWallAttachments(cutWallIds, cutHeightMm) {
      clearSettledBatch();
      lastCutWalls = cutWallIds;
      lastCutHeight = cutHeightMm;
      applyVisibility();
    },
    setLayerVisibility(layers) {
      if (
        layerState.architecture === layers.architecture &&
        layerState.furniture === layers.furniture &&
        layerState.mep === layers.mep &&
        layerState.edges === layers.edges
      ) {
        return;
      }
      clearSettledBatch();
      layerState.architecture = layers.architecture;
      layerState.furniture = layers.furniture;
      layerState.mep = layers.mep;
      layerState.edges = layers.edges;
      applyVisibility();
    },
    setLightingDesignMode(mode) {
      if (lightingDesignMode === mode) return;
      clearSettledBatch();
      lightingDesignMode = mode;
      applyVisibility();
    },
    setAcDesignMode(mode) {
      if (acDesignMode === mode) return;
      clearSettledBatch();
      acDesignMode = mode;
      applyVisibility();
    },
    syncFixtureLights(lights, theme, mepHighlight) {
      let sig = `${theme}|${mepHighlight ? 1 : 0}`;
      for (let i = 0; i < lights.length; i++) {
        const l = lights[i];
        if (l.on) sig += `|${l.roomId}:${l.brightness}:${l.kelvin}`;
      }
      if (sig === lastFixtureSyncKey) return;
      lastFixtureSyncKey = sig;

      fixtureRoomAccum.clear();
      for (let i = 0; i < lights.length; i++) {
        const l = lights[i];
        if (!l.on) continue;
        let acc = fixtureRoomAccum.get(l.roomId);
        if (!acc) {
          acc = { count: 0, sumB: 0, sumK: 0 };
          fixtureRoomAccum.set(l.roomId, acc);
        }
        acc.count += 1;
        acc.sumB += Math.max(10, Math.min(100, l.brightness));
        acc.sumK += l.kelvin;
      }

      const isNight = theme === 'night';
      const isSunset = theme === 'sunset';
      for (const entry of fixtureDiffusers) {
        const mat = entry.material;
        if (mepHighlight) {
          mat.color.setHex(0x38bdf8);
          mat.emissive.setHex(0x0284c7);
          mat.emissiveIntensity = 0.68;
          mat.opacity = 0.85;
          continue;
        }
        const stats = fixtureRoomAccum.get(entry.roomId);
        if (stats && stats.count > 0) {
          const avgBrightness = stats.sumB / stats.count;
          const avgKelvin = stats.sumK / stats.count;
          const kHex = fixtureKelvinToHex(avgKelvin);
          const factor = avgBrightness / 100;
          const themeGain = isNight ? 0.78 : isSunset ? 0.56 : 0.32;
          mat.color.setHex(kHex);
          mat.emissive.setHex(kHex);
          mat.emissiveIntensity = (0.3 + 0.58 * factor) * themeGain;
          mat.opacity = 0.56 + 0.2 * factor;
        } else {
          mat.color.setHex(isNight ? 0xb4b6bc : 0xdadce0);
          mat.emissive.setHex(0x000000);
          mat.emissiveIntensity = 0;
          mat.opacity = isNight ? 0.34 : 0.42;
        }
      }
    },
    syncEmbeddedLightStrips(strips, theme) {
      let sig = theme;
      for (let i = 0; i < strips.length; i++) {
        const s = strips[i];
        if (s.on && s.brightness > 0) sig += `|${s.zone}:${s.brightness}:${s.kelvin}`;
      }
      if (sig === lastStripSyncKey) return;
      lastStripSyncKey = sig;

      const isNight = theme === 'night';
      const isSunset = theme === 'sunset';
      const isMist = theme === 'mist';
      const themeGain = isNight ? 2.25 : isSunset ? 1.42 : isMist ? 0.78 : 0.56;

      embeddedHardwareMats.housing.color.setHex(isNight ? 0x2c313a : 0x454b55);
      embeddedHardwareMats.showcaseFrame.color.setHex(isNight ? 0x353b45 : 0x525864);

      stripByZoneCache.clear();
      for (let i = 0; i < strips.length; i++) {
        stripByZoneCache.set(strips[i].zone, strips[i]);
      }

      for (const entry of embeddedStrips) {
        const mat = entry.material;
        const s = stripByZoneCache.get(entry.zone);
        if (s && s.on && s.brightness > 0) {
          const factor = Math.max(0.1, Math.min(1, s.brightness / 100));
          const kHex = embeddedStripKelvinToHex(s.kelvin);
          const zoneBoost =
            entry.zone === 'cabinet_under' ? 1.18 : entry.zone === 'bed_headboard' ? 1.15 : 1.12;
          mat.color.setHex(kHex);
          mat.emissive.setHex(kHex);
          mat.emissiveIntensity = (0.45 + 0.72 * factor) * zoneBoost * themeGain;
        } else {
          // 熄灭时呈现深灰铝槽内嵌的微烟熏乳白硅胶条质感，零塑料高亮感
          mat.color.setHex(isNight ? 0x3a3f48 : 0xc6cad2);
          mat.emissive.setHex(0x000000);
          mat.emissiveIntensity = 0;
        }
      }
    },
    setItemColorOverride(itemId, colorHex) {
      clearSettledBatch();
      applyItemColorOverrideInternal(itemId, colorHex);
    },
    getOpeningPickables() {
      const list: THREE.Object3D[] = [];
      architecture.group.traverse((obj) => {
        if (obj.userData?.openingPivot === true && obj.visible) {
          list.push(obj);
        }
      });
      return list;
    },
    getGarageDoorActualOpenFraction(openingId) {
      let maxFrac = 0;
      architecture.group.traverse((obj) => {
        if (obj.userData?.openingPivot !== true || obj.userData?.openingKind !== 'garage_door') {
          return;
        }
        if (openingId && obj.userData.openingId !== openingId) return;
        const frac = typeof obj.userData.openFraction === 'number' ? obj.userData.openFraction : 0;
        if (frac > maxFrac) maxFrac = frac;
      });
      return maxFrac;
    },
    getVehicleDoorwayStatuses() {
      const list: VehiclePhysicalDoorwayStatus[] = [];
      for (const [itemId, entry] of itemGroups.entries()) {
        if (entry.resolved.asset.id !== 'car_sedan') continue;
        const existing = vehicleDoorStatuses.get(itemId);
        if (existing) {
          list.push(existing);
          continue;
        }
        const nearestDoor = findNearestGarageDoorPivot(entry.resolved.xMm, entry.resolved.yMm);
        let inDoorway = false;
        if (nearestDoor) {
          const doorwayBox = computeGarageDoorClearanceVolumeBox3(nearestDoor.pivot, 0.02);
          inDoorway = computeCarBodyWorldBox(entry.group).intersectsBox(doorwayBox);
        }
        const prog =
          typeof entry.group.userData.vehicleDriveProgress === 'number'
            ? (entry.group.userData.vehicleDriveProgress as number)
            : 0;
        list.push({
          itemId,
          openingId: nearestDoor?.openingId ?? null,
          inDoorway,
          waitingForDoor: Boolean(entry.group.userData.waitingForGarageDoor),
          driveProgress: prog,
          settledHome: !inDoorway && prog <= 0.005,
          settledAway: !inDoorway && prog >= 0.995,
        });
      }
      return list;
    },
    syncOpeningStates(openByOpeningId, lerpFactor = 0.16) {
      let moving = false;
      architecture.group.traverse((obj) => {
        if (obj.userData?.openingPivot !== true) return;
        const openingId = obj.userData.openingId as string | undefined;
        if (!openingId || !openByOpeningId.has(openingId)) return;
        const rawVal = openByOpeningId.get(openingId);

        // 分段式电动卷帘车库门：沿顶轨垂直升起并水平后滑收折，严禁绕 Y 轴平开
        // 实时 3D 体积互锁（无下探）：若任意车身 3D 包围盒与门洞净空体积（含完整墙厚）相交，
        // 门板严格保持当前开度（或抬升至安全净空），绝不下探压车、绝不关门夹车。
        if (obj.userData.openingKind === 'garage_door') {
          const requestedTargetFrac =
            typeof rawVal === 'number'
              ? Math.max(0, Math.min(1, rawVal))
              : rawVal
                ? 1
                : 0;
          const curFrac =
            typeof obj.userData.openFraction === 'number' ? obj.userData.openFraction : 0;
          let targetFrac = requestedTargetFrac;
          if (requestedTargetFrac < curFrac) {
            const occ = inspectOpeningDoorwayOccupancy(openingId);
            if (occ.occupied) {
              // 占用时保持当前开度不做下探；若当前开度低于安全净空则立即升回安全净空
              targetFrac = Math.max(curFrac, occ.requiredOpenFrac);
            }
          }
          const diff = targetFrac - curFrac;
          if (Math.abs(diff) > 0.004) {
            const nextFrac = curFrac + diff * Math.max(0.04, Math.min(1, lerpFactor));
            applyGarageDoorOpenFraction(obj, nextFrac);
            moving = true;
          } else if (curFrac !== targetFrac) {
            applyGarageDoorOpenFraction(obj, targetFrac);
          }
          if (targetFrac > requestedTargetFrac + 0.001) {
            // 门正在等待车身完全离开门洞净空体积后再继续闭合
            moving = true;
          }
          return;
        }

        const isOpen = typeof rawVal === 'number' ? rawVal > 0.05 : Boolean(rawVal);
        const closedRad = (obj.userData.closedRad as number) ?? 0;
        const openRad = (obj.userData.openRad as number) ?? 0.6;
        const targetRad = isOpen ? openRad : closedRad;
        const diff = targetRad - obj.rotation.y;
        if (Math.abs(diff) > 0.004) {
          obj.rotation.y += diff * lerpFactor;
          moving = true;
        } else if (obj.rotation.y !== targetRad) {
          obj.rotation.y = targetRad;
        }
      });
      return moving;
    },
    syncVehicleStates(vehicles, dtSec = 0.016, snapImmediate = false) {
      let moving = false;
      const safeDt = Math.max(0.001, Math.min(0.1, Number.isFinite(dtSec) ? dtSec : 0.016));
      for (const v of vehicles) {
        const entry = itemGroups.get(v.itemId);
        if (!entry) continue;
        const holder = entry.group;
        const baseX = mm(entry.resolved.xMm);
        const baseY = mm(entry.resolved.elevationMm);
        const baseZ = mm(entry.resolved.yMm);
        const rot = entry.resolved.rotationRad;
        // 严格按门洞室内法向推导车辆入库方向（+inwardNormal 入库、-inwardNormal 穿门出库至车道），
        // 彻底解耦车身朝向（无论车头朝内或朝外，均与门洞法向和门板收折方向 100% 一致）
        const [inwardX, inwardZ] = resolveVehicleInwardNormal2D(
          compiled,
          entry.resolved.xMm,
          entry.resolved.yMm,
          rot
        );
        holder.userData.driveInwardNormal2D = [inwardX, inwardZ];
        const fwdX = Math.sin(rot);
        const fwdZ = Math.cos(rot);
        // 用车辆本体模型真实包围盒读取物理车顶高度与沿行进轴前后悬伸（兼容任意造型或 GLB 热替换）
        const carModelForBounds = holder.children[0];
        let carTopYM = baseY + mm(entry.resolved.size.height);
        let frontOutwardExtentM =
          Math.abs(inwardX * fwdX + inwardZ * fwdZ) * (mm(entry.resolved.size.depth) * 0.5) +
          Math.abs(inwardX * fwdZ - inwardZ * fwdX) * (mm(entry.resolved.size.width) * 0.5);
        let rearOutwardExtentM = frontOutwardExtentM;
        if (carModelForBounds) {
          let cachedBounds = holder.userData.carPhysicalBounds as
            | { topYM: number; outMaxM: number; outMinM: number }
            | undefined;
          if (!cachedBounds) {
            const savedPos = holder.position.clone();
            holder.position.set(baseX, baseY, baseZ);
            holder.updateMatrixWorld(true);
            const rawBox = new THREE.Box3().setFromObject(carModelForBounds);
            holder.position.copy(savedPos);
            holder.updateMatrixWorld(true);
            // 计算 8 个包围盒顶点相对 (baseX, baseZ) 沿室外方向 (-inwardNormal2D) 的精确投影极值
            let outMaxM = -Number.POSITIVE_INFINITY;
            let outMinM = Number.POSITIVE_INFINITY;
            for (const cx of [rawBox.min.x, rawBox.max.x]) {
              for (const cz of [rawBox.min.z, rawBox.max.z]) {
                const proj = -((cx - baseX) * inwardX + (cz - baseZ) * inwardZ);
                if (proj > outMaxM) outMaxM = proj;
                if (proj < outMinM) outMinM = proj;
              }
            }
            cachedBounds = {
              topYM: Number.isFinite(rawBox.max.y) ? rawBox.max.y : carTopYM,
              outMaxM: Number.isFinite(outMaxM) ? outMaxM : frontOutwardExtentM,
              outMinM: Number.isFinite(outMinM) ? outMinM : -rearOutwardExtentM,
            };
            holder.userData.carPhysicalBounds = cachedBounds;
          }
          carTopYM = cachedBounds.topYM;
          frontOutwardExtentM = Math.max(0.2, cachedBounds.outMaxM);
          rearOutwardExtentM = Math.max(0.2, -cachedBounds.outMinM);
        }

        const nearestDoor = findNearestGarageDoorPivot(entry.resolved.xMm, entry.resolved.yMm);
        let awayOffsetM = v.drivewayOffsetM ?? 6.4;
        let waitInsideProgress = 0;
        let waitOutsideProgress = 1;
        let requiredOpenFrac = 0;
        let actualDoorFrac = 1;

        if (nearestDoor) {
          const { kin, pivot: doorPivot } = nearestDoor;
          actualDoorFrac =
            typeof doorPivot.userData.openFraction === 'number'
              ? doorPivot.userData.openFraction
              : 0;
          // 严格按门板运动学反解：确保门板最底缘 >= 实测车顶 + 80mm 安全余量后才放行穿门
          requiredOpenFrac = computeGarageDoorClearanceFraction(kin, carTopYM, 0.08);
          // 从停稳车位中心沿室外方向 (-inwardNormal2D) 到门洞墙中线的距离 = (openingCenter - base) · (-inwardNormal2D) = (base - openingCenter) · inwardNormal2D
          const wallCenterOutwardM =
            (baseX - mm(kin.openingCenterMm[0])) * inwardX +
            (baseZ - mm(kin.openingCenterMm[1])) * inwardZ;
          // 门洞净空体积沿室内/室外边界严格覆盖完整结构墙厚（如 560mm/240mm）∪ 门框 ∪ 门板
          const doorInnerFaceM = wallCenterOutwardM - kin.doorwayVolumeInwardM;
          const doorOuterFaceM = wallCenterOutwardM + kin.doorwayVolumeOutwardM;
          // 车头/车尾朝门侧距门洞净空区内缘 ≥ 120mm 时为门内等候线；朝内侧距外墙面 ≥ 160mm 时为门外等候线
          const waitInsideShiftM = Math.max(0, doorInnerFaceM - frontOutwardExtentM - 0.12);
          const waitOutsideShiftM = Math.max(
            waitInsideShiftM + 0.5,
            doorOuterFaceM + rearOutwardExtentM + 0.16
          );
          // 保证 progress=1（库外淡出终点）在任意墙厚（含 560mm 厚外墙）下均完整驶离门洞并留足 2.4m 平滑淡出滑行段
          awayOffsetM = Math.max(awayOffsetM, waitOutsideShiftM + 2.4);
          waitInsideProgress = waitInsideShiftM / awayOffsetM;
          waitOutsideProgress = waitOutsideShiftM / awayOffsetM;
          holder.userData.doorInterlockRequiredFrac = requiredOpenFrac;
        }

        // 0 = 停稳在车库车位内；1 = 停至库外车道待命位（沿 -inwardNormal 穿过车库门洞）
        const targetProgress =
          v.presence === 'away' || v.presence === 'departing' ? 1 : 0;
        if (typeof holder.userData.vehicleDriveProgress !== 'number') {
          // 首次同步按真实物理起点初始化：departing 从库内 (0) 起步，arriving 从库外车道 (1) 驶入
          holder.userData.vehicleDriveProgress =
            v.presence === 'away' || v.presence === 'arriving' ? 1 : 0;
        }
        // 当车辆已在库内停稳 (0) 后再次收到 arriving 指令（例如演示「车辆回家」），先平滑置于库外车道起点 (1) 完整演播驶入
        if (
          v.presence === 'arriving' &&
          holder.userData.lastVehiclePresence !== 'arriving' &&
          (holder.userData.vehicleDriveProgress as number) < 0.1
        ) {
          holder.userData.vehicleDriveProgress = 1;
        }
        holder.userData.lastVehiclePresence = v.presence;
        const prevProgress = holder.userData.vehicleDriveProgress as number;
        let nextProgress = prevProgress;
        let waitingForDoor = false;

        if (snapImmediate) {
          nextProgress = targetProgress;
        } else {
          // 正向物理互锁（车等门让开）：门板未抬升至 >= requiredOpenFrac 时，严禁车身跨入门洞危险区
          let effectiveTarget = targetProgress;
          if (nearestDoor && actualDoorFrac < requiredOpenFrac) {
            if (targetProgress < prevProgress && prevProgress >= waitOutsideProgress - 0.002) {
              // 入库：车停在门外 waitOutsideProgress 等候，绝不提前穿门撞板
              effectiveTarget = Math.max(targetProgress, waitOutsideProgress);
              if (effectiveTarget > targetProgress + 0.001) waitingForDoor = true;
            } else if (targetProgress > prevProgress && prevProgress <= waitInsideProgress + 0.002) {
              // 出库：车停在门内 waitInsideProgress 等候，待门让开后再驶出
              effectiveTarget = Math.min(targetProgress, waitInsideProgress);
              if (effectiveTarget < targetProgress - 0.001) waitingForDoor = true;
            }
          }

          const diff = effectiveTarget - prevProgress;
          if (Math.abs(diff) > 0.002) {
            const speedPerSec = v.presence === 'away' ? 1.25 : 0.62;
            const step = Math.sign(diff) * Math.min(Math.abs(diff), speedPerSec * safeDt);
            nextProgress = prevProgress + step;
            moving = true;
          } else {
            nextProgress = effectiveTarget;
          }
          if (waitingForDoor) {
            moving = true;
          }
        }

        holder.userData.waitingForGarageDoor = waitingForDoor;
        holder.userData.vehicleDriveProgress = nextProgress;
        const prevShiftOut = prevProgress * awayOffsetM;
        const nextShiftOut = nextProgress * awayOffsetM;
        const prevWorldX = baseX - inwardX * prevShiftOut;
        const prevWorldZ = baseZ - inwardZ * prevShiftOut;
        const nextWorldX = baseX - inwardX * nextShiftOut;
        const nextWorldZ = baseZ - inwardZ * nextShiftOut;
        holder.position.set(nextWorldX, baseY, nextWorldZ);

        // 离家驶出平滑透明淡出（1 → 0）直至终点隐藏（visible=false），回家显现平滑淡入（0 → 1）并还原标准不透明态
        const fadeState = computeVehicleOpacityFromDriveProgress(
          nextProgress,
          waitOutsideProgress,
          v.presence
        );
        holder.visible = fadeState.visible;
        holder.userData.vehicleOpacity = fadeState.opacity;
        const carModelForFade = holder.children[0];
        if (carModelForFade) {
          const prevOp = holder.userData.lastAppliedVehicleOpacity as number | undefined;
          if (prevOp === undefined || Math.abs(prevOp - fadeState.opacity) > 0.002) {
            applyVehicleGroupOpacity(carModelForFade, v.itemId, fadeState.opacity);
            holder.userData.lastAppliedVehicleOpacity = fadeState.opacity;
          }
        }
        architecturalPolish.syncVehicleShadow(
          v.itemId,
          nextWorldX,
          nextWorldZ,
          rot,
          fadeState.visible && fadeState.opacity > 0.06
        );

        // 更新该车的实时 3D 门洞净空体积占用与到位状态（严格基于 carWorldBox ∩ doorwayVolumeBox）
        let inDoorway = false;
        if (nearestDoor) {
          const doorwayBox = computeGarageDoorClearanceVolumeBox3(nearestDoor.pivot, 0.02);
          inDoorway = computeCarBodyWorldBox(holder).intersectsBox(doorwayBox);
        }
        holder.userData.inDoorwayVolume = inDoorway;
        const clearedOutside = !inDoorway && nextProgress >= waitOutsideProgress;
        vehicleDoorStatuses.set(v.itemId, {
          itemId: v.itemId,
          openingId: nearestDoor?.openingId ?? null,
          inDoorway,
          waitingForDoor,
          driveProgress: nextProgress,
          clearedOutside,
          settledHome: !inDoorway && nextProgress <= 0.005,
          settledAway: !inDoorway && nextProgress >= 0.995,
        });

        // 同步车轮按实际位移沿车身局部前向投影旋转（无论车头朝内或朝外均零滑动、零反向）
        const moveDx = nextWorldX - prevWorldX;
        const moveDz = nextWorldZ - prevWorldZ;
        const signedForwardMeters = moveDx * fwdX + moveDz * fwdZ;
        const carModel = holder.children[0];
        if (carModel) {
          const wheels = carModel.userData.wheelMeshes as THREE.Object3D[] | undefined;
          const wheelR = (carModel.userData.wheelRadiusM as number | undefined) ?? 0.34;
          if (wheels && Math.abs(signedForwardMeters) > 1e-5) {
            const dAngle = signedForwardMeters / Math.max(0.18, wheelR);
            for (const w of wheels) {
              w.rotation.x += dAngle;
            }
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
      }
      return moving;
    },
    syncEvChargerStates(chargers, elapsedSec = 0) {
      for (const ch of chargers) {
        const entry = itemGroups.get(ch.itemId);
        if (!entry) continue;
        const model = entry.group.children[0];
        const ringMat = model?.userData?.statusRingMaterial as THREE.MeshStandardMaterial | undefined;
        if (!ringMat) continue;
        if (ch.charging && ch.powerKw > 0) {
          const pulse = 0.72 + 0.28 * Math.sin(elapsedSec * 3.4);
          ringMat.color.setHex(0x34f5b8);
          ringMat.emissive.setHex(0x22e5a8);
          ringMat.emissiveIntensity = 1.65 * pulse;
        } else {
          // 停充后指示发光完全熄灭（零蓝光/灰光残留），与 ev_charger(false) 断电语义严格一致
          ringMat.color.setHex(0x1e2430);
          ringMat.emissive.setHex(0x000000);
          ringMat.emissiveIntensity = 0;
        }
      }
    },
    setSettledBatchEnabled(enabled) {
      setSettledBatchEnabledInternal(enabled);
    },
    getSettledBatchStats() {
      return {
        active: settledBatchActive,
        toggleCount: settledBatchToggleCount,
      };
    },
    getLoadedGlbCount() {
      return swappedGlbCount;
    },
    glbReadyPromise,
    disposeDynamicMaterials() {
      sceneDisposed = true;
      clearSettledBatch();
      architecturalPolish.dispose();
      for (const entry of fixtureDiffusers) {
        entry.material.dispose();
      }
      fixtureDiffusers.length = 0;
      for (const entry of embeddedStrips) {
        entry.material.dispose();
      }
      embeddedStrips.length = 0;
      embeddedHardwareMats.housing.dispose();
      embeddedHardwareMats.showcaseFrame.dispose();
      for (const { group } of itemGroups.values()) {
        for (const child of group.children) {
          const owned = child.userData?.ownedMaterials as THREE.Material[] | undefined;
          if (owned) {
            for (const m of owned) m.dispose();
          }
          const shadowProxy = child.userData?.shadowProxyMesh as THREE.Mesh | undefined;
          if (shadowProxy?.geometry) {
            shadowProxy.geometry.dispose();
          }
        }
      }
      for (const list of itemOverrideMaterials.values()) {
        list.forEach((m) => m.dispose());
      }
      itemOverrideMaterials.clear();
    },
  };
}
