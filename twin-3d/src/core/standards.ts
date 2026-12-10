import type { ResidentialStandards, StandardsOverride } from './types';

/**
 * 中国住宅室内设计 & 强弱电施工常用规范（全部单位：mm）
 * Single Source of Truth (SSOT)
 */
export const DEFAULT_RESIDENTIAL_STANDARDS: ResidentialStandards = {
  architecture: {
    ceilingHeight: 2800,
    wetAreaCeilingHeight: 2400,
    exteriorWallThickness: 240,
    interiorWallThickness: 120,
    lightPartitionThickness: 100,
    halfWallHeight: 1150,
    baseboardHeight: 80,
    baseboardThickness: 12,
    entryDoorWidth: 1000,
    entryDoorHeight: 2100,
    bedroomDoorWidth: 900,
    bedroomDoorHeight: 2100,
    kitchenBathDoorWidth: 800,
    kitchenBathDoorHeight: 2100,
    garageDoorWidth: 5400,
    garageDoorHeight: 2300,
    garageCeilingHeight: 2800,
    standardWindowSill: 900,
    standardWindowHeight: 1500,
    bayWindowSill: 500,
    bayWindowHeight: 1800,
    floorWindowSill: 100,
    floorWindowHeight: 2300,
    cutawayWallHeight: 420,
    plinthThickness: 240,
    plinthMargin: 320,
  },
  mep: {
    switchHeight: 1300,
    switchDoorOffset: 180,
    generalSocketHeight: 300,
    bedsideSocketHeight: 680,
    deskCounterSocketHeight: 1150,
    tvWallSocketHeight: 1050,
    tvCabinetSocketHeight: 380,
    acWallSocketHeight: 2100,
    acIndoorBottomHeight: 2150,
    fridgeSocketHeight: 500,
    washerSocketHeight: 1200,
    vanitySocketHeight: 1150,
    toiletSocketHeight: 400,
    distributionBoxBottomHeight: 1600,
    weakCurrentBoxBottomHeight: 350,
    rangeHoodBottomHeight: 1550,
    evChargerElevation: 1350,
  },
  ergonomics: {
    kitchenCounterHeight: 850,
    kitchenCounterDepth: 600,
    kitchenWallCabinetBottom: 1550,
    kitchenWallCabinetDepth: 350,
    diningTableHeight: 750,
    chairSeatHeight: 450,
    deskHeight: 750,
    sofaSeatHeight: 420,
    coffeeTableGap: 420,
    tvCenterHeight: 1050,
    vanityHeight: 830,
    mirrorCabinetBottom: 1320,
    showerValveHeight: 1050,
    showerHeadHeight: 2150,
    artworkCenterHeight: 1500,
    mainWalkwayMinWidth: 900,
    secondaryWalkwayMinWidth: 550,
    doorSwingClearance: 100,
  },
};

/** 标准键名的中文说明，用于 UI 追溯与 AI 字典输出 */
export const STANDARD_LABELS: Record<string, string> = {
  'architecture.ceilingHeight': '标准层高（净高）',
  'architecture.wetAreaCeilingHeight': '厨卫吊顶净高',
  'architecture.garageDoorWidth': '双车位电动卷帘车库门宽',
  'architecture.garageDoorHeight': '电动卷帘车库门净高',
  'architecture.garageCeilingHeight': '车库净高',
  'architecture.exteriorWallThickness': '外墙/承重墙厚',
  'architecture.interiorWallThickness': '室内隔墙厚',
  'architecture.standardWindowSill': '标准窗台高度',
  'architecture.bayWindowSill': '飘窗台面高度',
  'architecture.floorWindowSill': '落地窗门槛高度',
  'mep.switchHeight': '照明开关中心离地',
  'mep.switchDoorOffset': '开关距门洞锁侧净距',
  'mep.generalSocketHeight': '普通五孔插座中心离地',
  'mep.bedsideSocketHeight': '床头开关/插座中心离地',
  'mep.deskCounterSocketHeight': '书桌/厨房台面插座中心离地',
  'mep.tvWallSocketHeight': '电视壁挂插座中心离地',
  'mep.tvCabinetSocketHeight': '电视柜隐蔽插座中心离地',
  'mep.acWallSocketHeight': '挂机空调插座中心离地',
  'mep.acIndoorBottomHeight': '挂机空调内机下沿离地',
  'mep.fridgeSocketHeight': '冰箱插座中心离地',
  'mep.washerSocketHeight': '洗衣机防溅插座中心离地',
  'mep.vanitySocketHeight': '浴室柜防溅插座中心离地',
  'mep.toiletSocketHeight': '智能马桶防溅插座中心离地',
  'mep.distributionBoxBottomHeight': '强电配电箱下沿离地',
  'mep.weakCurrentBoxBottomHeight': '弱电信息箱下沿离地',
  'mep.rangeHoodBottomHeight': '抽油烟机下沿离地',
  'mep.evChargerElevation': '壁挂 EV 充电桩中心离地',
  'ergonomics.kitchenCounterHeight': '橱柜台面高度',
  'ergonomics.kitchenWallCabinetBottom': '厨房吊柜下沿离地',
  'ergonomics.tvCenterHeight': '挂壁电视中心视线高',
  'ergonomics.vanityHeight': '浴室柜台面高度',
  'ergonomics.mirrorCabinetBottom': '浴室镜柜下沿离地',
  'ergonomics.showerValveHeight': '花洒混水阀中心离地',
  'ergonomics.artworkCenterHeight': '装饰画中心视线高',
};

/** 合并户型级覆写参数，产出完整标准表 */
export function resolveStandards(override?: StandardsOverride): ResidentialStandards {
  if (!override) {
    return {
      architecture: { ...DEFAULT_RESIDENTIAL_STANDARDS.architecture },
      mep: { ...DEFAULT_RESIDENTIAL_STANDARDS.mep },
      ergonomics: { ...DEFAULT_RESIDENTIAL_STANDARDS.ergonomics },
    };
  }
  return {
    architecture: {
      ...DEFAULT_RESIDENTIAL_STANDARDS.architecture,
      ...(override.architecture ?? {}),
    },
    mep: {
      ...DEFAULT_RESIDENTIAL_STANDARDS.mep,
      ...(override.mep ?? {}),
    },
    ergonomics: {
      ...DEFAULT_RESIDENTIAL_STANDARDS.ergonomics,
      ...(override.ergonomics ?? {}),
    },
  };
}

/** 按路径（如 'mep.switchHeight'）查询标准数值 */
export function lookupStandardValue(
  standards: ResidentialStandards,
  key?: string
): { value: number; label: string } | null {
  if (!key) return null;
  const [group, field] = key.split('.') as [keyof ResidentialStandards, string];
  const bucket = standards[group] as Record<string, number> | undefined;
  if (!bucket || typeof bucket[field] !== 'number') return null;
  return {
    value: bucket[field],
    label: STANDARD_LABELS[key] ?? key,
  };
}
