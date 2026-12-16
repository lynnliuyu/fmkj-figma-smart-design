import type * as THREE from 'three';
import type { CyclesLightmapUniforms } from './cyclesLightmapSystem';

export type Vec2Mm = [number, number];

export interface DimensionsMm {
  width: number;
  depth: number;
  height: number;
}

export type AssetCategory =
  | 'architectural' | 'living' | 'dining' | 'bedroom' | 'study'
  | 'kitchen' | 'bathroom' | 'balcony' | 'entry' | 'mep' | 'decor';

export type MountType = 'floor' | 'wall' | 'ceiling' | 'opening' | 'surface';
export type PivotY = 'bottom' | 'center' | 'top';
export type PivotZ = 'back' | 'center';

export interface ClearanceMm {
  front?: number;
  back?: number;
  left?: number;
  right?: number;
}

export type WhiteMaterialRole =
  | 'wall' | 'wallCutCap' | 'floor' | 'floorWood' | 'floorWet' | 'floorGarage' | 'floorDeck' | 'floorPorch'
  | 'plinth' | 'baseboard' | 'windowFrame' | 'windowFrameUtility' | 'doorEntry' | 'doorInterior'
  | 'lightingMetal' | 'lightingDiffuser' | 'sanitaryCeramic' | 'sanitaryMetal'
  | 'fridgeBody' | 'fridgeTrim' | 'applianceMist' | 'applianceGunmetal'
  | 'bedFrame' | 'bedLinens' | 'bedThrowMaster' | 'bedThrowGuest'
  | 'sofaFabric' | 'sofaPillow' | 'rugFabric' | 'stoneCounter' | 'woodLight' | 'woodWalnut'
  | 'cabinet' | 'cabinetKitchen' | 'cabinetWardrobe' | 'cabinetWood' | 'cabinetAccent'
  | 'furniture' | 'furnitureSoft' | 'furnitureAccent' | 'device' | 'deviceAccent'
  | 'glass' | 'metal' | 'mep' | 'mepHighlight' | 'plant';

export interface WhiteModelMaterials {
  get(role: WhiteMaterialRole): THREE.Material;
  edgeLine: THREE.LineBasicMaterial;
  edgeLineSubtle: THREE.LineBasicMaterial;
  mepEdgeLine: THREE.LineBasicMaterial;
  clearanceLine: THREE.LineBasicMaterial;
  selectionMaterial: THREE.MeshStandardMaterial;
  setTheme(theme: StudioTheme): void;
  setMepHighlight(enabled: boolean): void;
  setTranslucentMode(enabled: boolean): void;
  setTranslucentBlend?(factor: number): void;
  cyclesLightmapUniforms?: CyclesLightmapUniforms;
  dispose(): void;
}

export type StudioTheme = 'night' | 'mist' | 'sunny' | 'sunset';
export type WeatherType = 'clear' | 'cloudy' | 'rain' | 'snow';
export type WallDisplayMode = 'cutaway' | 'full' | 'low';
export type CameraPreset = 'iso' | 'perspective' | 'top';
export type CinemaCameraPresetId = 'overview' | 'living_golden' | 'master_mood' | 'kitchen_bath';
export type LightingDesignMode = 'main_light' | 'no_main_light';
export type AcDesignMode = 'central' | 'wall_split';

export interface AssetBuildContext {
  size: DimensionsMm;
  materials: WhiteModelMaterials;
  params?: Record<string, number | string | boolean>;
  showEdges?: boolean;
}

export type PoweredFxCategoryId =
  | 'hvac_ac' | 'air_purifier' | 'range_hood' | 'washer_dryer' | 'fridge' | 'tv_media'
  | 'curtain' | 'lock_door' | 'smart_switch' | 'smart_panel' | 'smart_bath'
  | 'network_sensor_light' | 'ev_vehicle' | 'garage_door' | 'ev_charger' | 'swimming_pool';

export type PoweredFxLifecycleState = 'idle' | 'hover' | 'selected' | 'click' | 'starting' | 'running';

export interface PoweredFxSpec {
  category: PoweredFxCategoryId;
  accentColor: number;
  secondaryColor?: number;
  actionHintZh: string;
  runningLabelZh: string;
  standbyLabelZh: string;
  animated?: boolean;
  defaultActive?: boolean;
}

export interface AssetDefinition {
  id: string;
  nameZh: string;
  nameEn: string;
  category: AssetCategory;
  mountType: MountType;
  pivotY: PivotY;
  pivotZ: PivotZ;
  defaultSize: DimensionsMm;
  minSize?: Partial<DimensionsMm>;
  maxSize?: Partial<DimensionsMm>;
  defaultElevationKey?: string;
  defaultElevationMm?: number;
  clearance?: ClearanceMm;
  tags: string[];
  description: string;
  ignoreFloorCollision?: boolean;
  poweredFx?: PoweredFxSpec;
  build: (ctx: AssetBuildContext) => THREE.Group;
}

export type WallType = 'exterior' | 'interior' | 'partition' | 'half';

export interface WallSpec {
  id: string;
  start: Vec2Mm;
  end: Vec2Mm;
  type?: WallType;
  thickness?: number;
  height?: number;
  cutawayPriority?: 'auto' | 'always_cut' | 'never_cut';
}

export type OpeningType =
  | 'entry_door' | 'interior_door' | 'sliding_door' | 'garage_door'
  | 'archway' | 'standard_window' | 'bay_window' | 'floor_window';

export interface OpeningSpec {
  id: string;
  wallId: string;
  type: OpeningType;
  offsetAlongWall: number;
  width?: number;
  height?: number;
  sillHeight?: number;
  swingSide?: 'left' | 'right';
  hingeAt?: 'start' | 'end';
  openAngleDeg?: number;
}

export type RoomType =
  | 'living' | 'dining' | 'living_dining' | 'bedroom' | 'master_bedroom' | 'study'
  | 'kitchen' | 'bathroom' | 'entry' | 'balcony' | 'hallway' | 'garage'
  | 'terrace' | 'porch' | 'laundry' | 'utility' | 'closet' | 'pool';

export interface RoomSpec {
  id: string;
  name: string;
  type: RoomType;
  polygon: Vec2Mm[];
  ceilingHeight?: number;
  floorElevationMm?: number;
  isWetArea?: boolean;
}

export type PlacementSpec =
  | {
      mode: 'wall_attach';
      wallId: string;
      side?: 'left' | 'right';
      roomId?: string;
      anchor?: 'start' | 'end' | 'center' | 'opening_latch' | 'opening_hinge' | 'opening_center';
      openingId?: string;
      offsetAlongWall?: number;
      wallGap?: number;
      elevation?: number;
      extraRotationDeg?: number;
    }
  | {
      mode: 'corner_attach';
      wallAId: string;
      wallBId: string;
      primaryWall?: 'A' | 'B';
      roomId?: string;
      offsetAlongPrimary?: number;
      offsetFromSecondary?: number;
      elevation?: number;
    }
  | {
      mode: 'relative_to';
      targetItemId: string;
      relation: 'front' | 'back' | 'left' | 'right' | 'above' | 'on_top' | 'center_above';
      gap?: number;
      lateralOffset?: number;
      rotationOffsetDeg?: number;
      elevation?: number;
    }
  | {
      mode: 'world';
      position: Vec2Mm;
      rotationDeg?: number;
      elevation?: number;
    };

export interface ItemSpec {
  id: string;
  assetId: string;
  label?: string;
  roomId?: string;
  placement: PlacementSpec;
  size?: Partial<DimensionsMm>;
  params?: Record<string, number | string | boolean>;
  sourceZoneId?: string;
}

export interface ZonePresetInvocation {
  id: string;
  presetId: string;
  roomId: string;
  primaryWallId: string;
  secondaryWallId?: string;
  oppositeWallId?: string;
  offsetAlongWall?: number;
  mirror?: boolean;
  options?: Record<string, number | string | boolean>;
}

export interface StandardsOverride {
  architecture?: Partial<ResidentialStandards['architecture']>;
  mep?: Partial<ResidentialStandards['mep']>;
  ergonomics?: Partial<ResidentialStandards['ergonomics']>;
}

export interface ResidentialStandards {
  architecture: {
    ceilingHeight: number;
    wetAreaCeilingHeight: number;
    exteriorWallThickness: number;
    interiorWallThickness: number;
    lightPartitionThickness: number;
    halfWallHeight: number;
    baseboardHeight: number;
    baseboardThickness: number;
    entryDoorWidth: number;
    entryDoorHeight: number;
    bedroomDoorWidth: number;
    bedroomDoorHeight: number;
    kitchenBathDoorWidth: number;
    kitchenBathDoorHeight: number;
    garageDoorWidth: number;
    garageDoorHeight: number;
    garageCeilingHeight: number;
    standardWindowSill: number;
    standardWindowHeight: number;
    bayWindowSill: number;
    bayWindowHeight: number;
    floorWindowSill: number;
    floorWindowHeight: number;
    cutawayWallHeight: number;
    plinthThickness: number;
    plinthMargin: number;
  };
  mep: {
    switchHeight: number;
    switchDoorOffset: number;
    generalSocketHeight: number;
    bedsideSocketHeight: number;
    deskCounterSocketHeight: number;
    tvWallSocketHeight: number;
    tvCabinetSocketHeight: number;
    acWallSocketHeight: number;
    acIndoorBottomHeight: number;
    fridgeSocketHeight: number;
    washerSocketHeight: number;
    vanitySocketHeight: number;
    toiletSocketHeight: number;
    distributionBoxBottomHeight: number;
    weakCurrentBoxBottomHeight: number;
    rangeHoodBottomHeight: number;
    evChargerElevation: number;
  };
  ergonomics: {
    kitchenCounterHeight: number;
    kitchenCounterDepth: number;
    kitchenWallCabinetBottom: number;
    kitchenWallCabinetDepth: number;
    diningTableHeight: number;
    chairSeatHeight: number;
    deskHeight: number;
    sofaSeatHeight: number;
    coffeeTableGap: number;
    tvCenterHeight: number;
    vanityHeight: number;
    mirrorCabinetBottom: number;
    showerValveHeight: number;
    showerHeadHeight: number;
    artworkCenterHeight: number;
    mainWalkwayMinWidth: number;
    secondaryWalkwayMinWidth: number;
    doorSwingClearance: number;
  };
}

export interface Backdrop2dCalibration {
  imageUrl: string;
  sourceWidth: number;
  sourceHeight: number;
  cropPx?: { left: number; top: number; right: number; bottom: number };
  wallBoundsPx?: { west: number; east: number; north: number; south: number };
  wallBoundsMm?: { minX: number; maxX: number; minY: number; maxY: number };
}

export interface FloorPlanSpec {
  meta: {
    id: string;
    name: string;
    description?: string;
    unit: 'mm';
    lightingDesignMode?: LightingDesignMode;
    acDesignMode?: AcDesignMode;
    backdrop2d?: Backdrop2dCalibration;
    standards?: StandardsOverride;
  };
  walls: WallSpec[];
  openings: OpeningSpec[];
  rooms: RoomSpec[];
  zones?: ZonePresetInvocation[];
  items: ItemSpec[];
}

export interface ResolvedItem {
  spec: ItemSpec;
  asset: AssetDefinition;
  xMm: number;
  yMm: number;
  elevationMm: number;
  rotationRad: number;
  size: DimensionsMm;
  footprintCornersMm: Vec2Mm[];
  worldCenterMm: { x: number; y: number; z: number };
  placementSummary: string;
  elevationSource: string;
  warning?: string;
}

export type ValidationSeverity = 'error' | 'warning' | 'info';

export interface ValidationIssue {
  id: string;
  severity: ValidationSeverity;
  code:
    | 'ITEM_COLLISION' | 'DOOR_SWING_BLOCKED' | 'SWITCH_ON_HINGE_SIDE'
    | 'OUT_OF_WALL_BOUNDS' | 'UNKNOWN_ASSET' | 'PLACEMENT_FALLBACK' | 'CLEARANCE_TIGHT';
  message: string;
  itemIds: string[];
  positionMm?: { x: number; y: number; z: number };
}

export interface CompiledFloorPlan {
  spec: FloorPlanSpec;
  standards: ResidentialStandards;
  resolvedItems: ResolvedItem[];
  issues: ValidationIssue[];
  roomMetrics: Array<{
    id: string;
    name: string;
    type: RoomType;
    areaSqm: number;
    centroidMm: Vec2Mm;
    ceilingHeightMm: number;
  }>;
  boundsMm: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    width: number;
    depth: number;
    centerX: number;
    centerY: number;
  };
}

export interface ZonePresetDefinition {
  id: string;
  nameZh: string;
  nameEn: string;
  roomTypes: RoomType[];
  description: string;
  defaultOptions?: Record<string, number | string | boolean>;
  expand: (invocation: ZonePresetInvocation, plan: FloorPlanSpec, standards: ResidentialStandards) => ItemSpec[];
}
