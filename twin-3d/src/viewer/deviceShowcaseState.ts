import { getPoweredFxSpec } from '../assets/poweredEffects';
import type { CompiledFloorPlan, DimensionsMm } from '../core/types';
import type { EeveeCompiledPointMeta } from '../eevee';
import { findLightStripStateForItem, getCanonicalLightStripItemId } from '../eevee/polylineStripCompiler';
import type { EeveeDeviceCommand } from '../smart/eeveeBridge';
import type { SelectedSmartDevice } from '../smart/smartEffects3D';
import type { SmartHomeState } from '../smart/smartHomeTypes';

export type DeviceShowcaseSource =
  | { source: 'item'; itemId: string }
  | { source: 'smart_device'; device: SelectedSmartDevice };

export type DeviceShowcaseFxKind =
  | 'powered_rig' | 'ev_vehicle' | 'ev_charger' | 'garage_door' | 'floor_heating' | 'light_strip';

export type DeviceShowcaseNotifyCategory =
  | 'bathroom' | 'fridge' | 'curtain' | 'garage_door' | 'tv' | 'washer' | 'hood'
  | 'purifier' | 'ac' | 'ev_charger' | 'network' | 'vehicle' | 'lock_door_window' | 'switch_panel';

export interface DeviceShowcaseToggleNotification {
  category: DeviceShowcaseNotifyCategory;
  entityId: string;
  label: string;
  actionText: string;
  active: boolean;
}

export interface DeviceShowcaseTogglePlan {
  commands: EeveeDeviceCommand[];
  notification: DeviceShowcaseToggleNotification;
}

export interface DeviceShowcaseProductSpecChip {
  label: string;
  value: string;
}

export interface DeviceShowcaseProductEntry {
  /** 品类名称（如「全屋网络」「智能照明」「暖通控制」「人车家」等） */
  categoryZh: string;
  /** 产品条目展示名 */
  nameZh: string;
  /** 规格型号/设备形态摘要（源自真实规范或样板定义，不含无关商业假品牌） */
  specSummaryZh: string;
  /** 实体三维尺寸（W×D×H mm，仅具备有效尺寸时提供） */
  dimensionsZh?: string;
  /** 关键硬件规格条目（样板模式下严禁含任何金额或报价文案） */
  specs: DeviceShowcaseProductSpecChip[];
}

export interface DeviceShowcaseSnapshot {
  key: string;
  titleZh: string;
  roomNameZh: string;
  statusBadgeZh: string;
  active: boolean;
  fxMode: 'cool' | 'heat' | 'fan' | 'auto' | 'boost';
  accentHex: string;
  assetId: string;
  sizeMm?: DimensionsMm;
  itemParams?: Record<string, number | string | boolean>;
  fxKind: DeviceShowcaseFxKind;
  toggleActionLabelZh: string;
  canToggle: boolean;
  descriptionZh: string;
  togglePlan: DeviceShowcaseTogglePlan | null;
  /** 舞台下方展示的当前实际产品条目（无 eeveePoint 样板模式与真实项目统一派生） */
  productEntry: DeviceShowcaseProductEntry;
  fxMeta?: {
    pm25?: number;
    openPercent?: number;
    charging?: boolean;
    powerKw?: number;
    headlightsOn?: boolean;
    cabinPrecondition?: 'off' | 'cooling' | 'heating';
    kelvin?: number;
  };
}

const hexNumberToCss = (hex: number): string => `#${hex.toString(16).padStart(6, '0')}`;
const findRoomName = (compiled: CompiledFloorPlan, roomId?: string): string =>
  (roomId ? compiled.spec.rooms.find((r) => r.id === roomId)?.name : undefined) ?? '全屋空间';

function normalizeApplianceLabel(
  _assetId: string,
  rawLabel: string | undefined,
  fallbackNameZh: string,
  realProductName?: string | null,
): string {
  if (realProductName?.trim()) return realProductName.trim();
  if (rawLabel?.trim()) return rawLabel.trim();
  return fallbackNameZh;
}

const makeTogglePlan = (
  commands: EeveeDeviceCommand[],
  category: DeviceShowcaseNotifyCategory,
  entityId: string,
  label: string,
  actionText: string,
  active: boolean,
): DeviceShowcaseTogglePlan => ({ commands, notification: { category, entityId, label, actionText, active } });

interface ApplianceUiMeta {
  category: DeviceShowcaseNotifyCategory;
  badgeOn: string;
  badgeOff: string;
  actionOn: string;
  actionOff: string;
}

const APPLIANCE_UI_META: Record<string, ApplianceUiMeta> = {
  air_purifier: { category: 'purifier', badgeOn: '运行中', badgeOff: '低噪待机', actionOn: '切换低噪待机', actionOff: '开启层流净化' },
  fridge_double: { category: 'fridge', badgeOn: '零度速冷 · 4°C / -18°C', badgeOff: '恒温节能', actionOn: '切至节能恒温', actionOff: '开启零度速冷' },
  washer_dryer: { category: 'washer', badgeOn: '洗烘运转中', badgeOff: '待机就绪', actionOn: '停止洗烘', actionOff: '启动洗烘' },
  range_hood: { category: 'hood', badgeOn: '强力吸排中', badgeOff: '已关闭', actionOn: '关闭烟机', actionOff: '启动烟灶吸排' },
  shower_set: { category: 'bathroom', badgeOn: '恒温淋浴 38°C', badgeOff: '出水关闭', actionOn: '关闭淋浴', actionOff: '开启恒温淋浴' },
  toilet_standard: { category: 'bathroom', badgeOn: '起夜夜灯 · 座温 36°C', badgeOff: '节能待机', actionOn: '关闭夜灯', actionOff: '唤醒感应夜灯' },
};

const LIGHT_ASSET_IDS = new Set([
  'ceiling_light', 'pendant_light', 'panel_light_fixture', 'downlight_fixture',
  'spotlight_fixture', 'track_light_bar', 'wall_light_fixture',
]);
const SWITCH_PANEL_ASSET_IDS = new Set([
  'switch_single', 'switch_double', 'switch_triple', 'switch_quad',
  'smart_panel_10', 'smart_panel_4', 'smart_control_panel',
]);
const SCREEN_PANEL_IDS = new Set(['smart_panel_10', 'smart_panel_4', 'smart_control_panel']);
const NETWORK_ASSET_IDS = new Set(['wifi_ac_router', 'wifi_ceiling_ap', 'wifi_ap_panel', 'smart_gateway', 'network_panel']);

const acModeZh = (mode?: string): string => (mode === 'heat' ? '制热' : mode === 'fan' ? '送风' : '制冷');

function formatDimensionsMm(sizeMm?: DimensionsMm): string | undefined {
  if (!sizeMm) return undefined;
  const w = Math.round(sizeMm.width);
  const d = Math.round(sizeMm.depth);
  const h = Math.round(sizeMm.height);
  if (w <= 0 || d <= 0 || h <= 0) return undefined;
  return `${w}×${d}×${h} mm`;
}

function buildProductEntry(params: {
  assetId: string;
  titleZh: string;
  sizeMm?: DimensionsMm;
  itemParams?: Record<string, number | string | boolean>;
  fxMeta?: DeviceShowcaseSnapshot['fxMeta'];
}): DeviceShowcaseProductEntry {
  const { assetId, titleZh, sizeMm, itemParams, fxMeta } = params;
  const dimensionsZh = formatDimensionsMm(sizeMm);
  const covMm = typeof itemParams?.eeveeCoverageRadiusMm === 'number' ? itemParams.eeveeCoverageRadiusMm : undefined;
  const covLabel = covMm && covMm >= 800 ? `半径 ${(covMm / 1000).toFixed(1)} m` : undefined;
  const dimChip = (label = '尺寸'): DeviceShowcaseProductSpecChip[] => (dimensionsZh ? [{ label, value: dimensionsZh }] : []);

  const entry = (
    categoryZh: string,
    specSummaryZh: string,
    specs: DeviceShowcaseProductSpecChip[],
  ): DeviceShowcaseProductEntry => ({
    categoryZh,
    nameZh: titleZh,
    specSummaryZh,
    ...(dimensionsZh ? { dimensionsZh } : {}),
    specs: specs.slice(0, 3),
  });

  switch (assetId) {
    case 'wifi_ac_router':
      return entry('全屋网络', '双频 Wi-Fi 6 · AC 一体主路由', [
        ...(covLabel ? [{ label: '覆盖', value: covLabel }] : []),
        { label: '协议', value: 'Wi-Fi 6 · 千兆 PoE' },
        ...dimChip(),
      ]);
    case 'wifi_ceiling_ap':
      return entry('全屋网络', titleZh.includes('Wi-Fi 7') ? '吸顶式 Wi-Fi 7 AP' : '吸顶式双频 Wi-Fi 6 AP', [
        ...(covLabel ? [{ label: '覆盖', value: covLabel }] : [{ label: '覆盖', value: '吸顶全向漫游' }]),
        { label: '供电', value: 'PoE 吸顶' },
        ...dimChip(),
      ]);
    case 'wifi_ap_panel':
      return entry('全屋网络', '86 型入墙面板 AP', [
        ...(covLabel ? [{ label: '覆盖', value: covLabel }] : []),
        { label: '安装', value: 'PoE · 86 底盒' },
        ...dimChip(),
      ]);
    case 'smart_gateway':
      return entry('网关中控', '本地多模智能主机网关', [
        { label: '协议', value: 'Zigbee 3.0 · Matter' },
        ...dimChip(),
      ]);
    case 'network_panel':
      return entry('全屋网络', '86 型千兆信息面板', [
        { label: '接口', value: 'RJ45 千兆网口' },
        ...dimChip(),
      ]);
    case 'smart_panel_10':
      return entry('网关中控', '10 寸全屋中控触控屏', [
        { label: '协议', value: 'Zigbee 3.0 · Mesh' },
        { label: '安装', value: '86 暗装' },
        ...dimChip(),
      ]);
    case 'smart_panel_4':
    case 'smart_control_panel':
      return entry('网关中控', assetId === 'smart_panel_4' ? '4 寸墙面智慧中控屏' : '墙面智能中控面板', [
        { label: '协议', value: 'Zigbee 3.0 · Mesh' },
        ...dimChip(),
      ]);
    case 'switch_single':
    case 'switch_double':
    case 'switch_triple':
    case 'switch_quad': {
      const gang =
        assetId === 'switch_single' ? '单开' : assetId === 'switch_double' ? '双开' : assetId === 'switch_triple' ? '三开' : '四开';
      return entry('智能开关', `86 型零火${gang}情景面板`, [
        { label: '协议', value: 'Zigbee 3.0' },
        { label: '回路', value: `${gang}情景联动` },
        ...dimChip(),
      ]);
    }
    case 'light_strip':
    case 'light_strip_bar':
      return entry('智能照明', '暗藏式线性漫反射灯带', [
        { label: '色温', value: '2700K–5000K' },
        { label: '调光', value: '0–100% 无极' },
        ...(fxMeta?.kelvin ? [{ label: '当前', value: `${fxMeta.kelvin}K` }] : dimChip()),
      ]);
    case 'spotlight_fixture':
    case 'downlight_fixture':
    case 'track_light_bar':
    case 'ceiling_light':
    case 'pendant_light':
    case 'panel_light_fixture':
    case 'wall_light_fixture': {
      const fixtureSpec: Record<string, string> = {
        spotlight_fixture: '无主灯防眩深杯射灯',
        downlight_fixture: '深杯防眩智能筒灯',
        track_light_bar: '磁吸轨道线性照明灯',
        ceiling_light: '智能调光调色吸顶灯',
        pendant_light: '餐桌线性调光吊灯',
        panel_light_fixture: '厨卫防潮平板面光源',
        wall_light_fixture: '上下洗墙氛围壁灯',
      };
      return entry('智能照明', fixtureSpec[assetId] ?? '智能调光灯具', [
        { label: '色温', value: '2700K–6000K' },
        { label: '显指', value: 'Ra ≥ 95' },
        ...dimChip(),
      ]);
    }
    case 'ac_wall_indoor':
    case 'vrf_thermostat':
      return entry('暖通控制', assetId === 'vrf_thermostat' ? '中央空调智能温控面板' : '变频壁挂式智能空调', [
        { label: '温控', value: '16–30°C 恒温' },
        { label: '模式', value: '制冷 / 制热 / 送风' },
        ...dimChip(),
      ]);
    case 'floor_heating':
      return entry('暖通控制', '分区水地暖智能温控回路', [
        { label: '采暖', value: '18–28°C 分区恒温' },
        { label: '控制', value: '温湿度闭环联动' },
      ]);
    case 'wall_boiler':
      return entry('暖通控制', '冷凝式采暖壁挂锅炉', [
        { label: '系统', value: '水地暖 + 热水联动' },
        ...dimChip(),
      ]);
    case 'air_purifier':
      return entry('环境电器', '层流 HEPA 智能空气净化器', [
        { label: '滤效', value: 'H13 HEPA · PM2.5' },
        { label: '互联', value: 'Wi-Fi / 情景自动' },
        ...dimChip(),
      ]);
    case 'fridge_double':
      return entry('厨房设备', '变频零度保鲜双门冰箱', [
        { label: '温区', value: '4°C / -18°C' },
        ...dimChip(),
      ]);
    case 'range_hood':
      return entry('厨房设备', '智能变频联动抽油烟机', [
        { label: '联动', value: '烟灶自动启停' },
        ...dimChip(),
      ]);
    case 'washer_dryer':
      return entry('家政设备', '热泵变频洗烘一体机', [
        { label: '程序', value: '静音洗烘联动' },
        ...dimChip(),
      ]);
    case 'tv_wall':
      return entry('影音娱乐', '壁挂 4K 智能影院巨幕', [
        { label: '联动', value: '影院模式 · 背景溢彩' },
        ...dimChip(),
      ]);
    case 'shower_set':
      return entry('智能卫浴', '恒温暗装淋浴花洒套装', [
        { label: '温控', value: '38°C 恒温防烫' },
        ...dimChip(),
      ]);
    case 'toilet_standard':
      return entry('智能卫浴', '感应起夜夜灯智能马桶', [
        { label: '温控', value: '座温 36°C · 夜灯' },
        ...dimChip(),
      ]);
    case 'curtain_motor':
      return entry('窗帘电轨', '静音双轨电动窗帘电机', [
        { label: '驱动', value: '静音直驱 · 手拉启动' },
        { label: '行程', value: '0–100% 精准定位' },
      ]);
    case 'smart_lock_hardware':
      return entry('门锁门禁', '全自动生物识别智能门锁', [
        { label: '识别', value: '人脸 / 指纹 / 密码' },
        { label: '联动', value: '归家迎宾 · 离家布防' },
      ]);
    case 'smart_doorbell':
      return entry('门锁门禁', '广角可视智能门铃', [
        { label: '侦测', value: '广角人形 · 远程对讲' },
        ...dimChip(),
      ]);
    case 'smart_camera':
      return entry('安防监控', '广角 AI 云台安防摄像机', [
        { label: '视角', value: '84° 广角 · 隐私遮蔽' },
        { label: '巡检', value: '离家自动布防' },
      ]);
    case 'sensor_contact':
      return entry('环境传感', '无线门窗开合磁传感器', [
        { label: '协议', value: 'Zigbee 3.0 低功耗' },
        { label: '联动', value: '开门迎宾 / 安防告警' },
      ]);
    case 'sensor_smoke':
      return entry('环境传感', '光电烟雾报警传感器', [
        { label: '协议', value: 'Zigbee 3.0' },
        { label: '守护', value: '24h 声光联动预警' },
      ]);
    case 'sensor_water':
      return entry('环境传感', '贴地水浸漏水传感器', [
        { label: '协议', value: 'Zigbee 3.0 · IP67' },
        { label: '守护', value: '溢水即时告警' },
      ]);
    case 'sensor_motion':
      return entry('环境传感', '毫米波人体存在传感器', [
        { label: '探测', value: '120° · 5 m 存在感应' },
        { label: '协议', value: 'Zigbee 3.0' },
      ]);
    case 'sensor_climate':
      return entry('环境传感', '高精度温湿度传感器', [
        { label: '协议', value: 'Zigbee 3.0' },
        { label: '联动', value: '空调 / 净化器恒定闭环' },
      ]);
    case 'ev_charger_wallbox': {
      const kw = typeof itemParams?.ratedKw === 'number' ? itemParams.ratedKw : fxMeta?.powerKw || 11;
      return entry('人车家', `${kw}kW 智能壁挂交流充电桩`, [
        { label: '功率', value: `${kw} kW 交流充能` },
        { label: '联动', value: '谷电预约 · 车家同步' },
        ...dimChip(),
      ]);
    }
    case 'car_sedan':
      return entry('人车家', '纯电四门轿跑 · 车家互联', [
        ...dimChip(),
        { label: '互联', value: '远程备车 · 充电联动' },
      ]);
    case 'garage_door':
      return entry('人车家', '电动分段式保温卷帘车库门', [
        { label: '安全', value: '红外防夹光束' },
        { label: '联动', value: '车辆入库自动启闭' },
      ]);
    case 'smart_speaker':
      return entry('网关中控', '全屋语音交互智能音箱', [
        { label: '协议', value: '语音中枢 · 蓝牙 Mesh' },
        ...dimChip(),
      ]);
    default:
      return entry('智能设备', titleZh, [
        ...dimChip(),
        { label: '协议', value: '全屋智能联动' },
      ]);
  }
}

/** 根据手动点击的 3D 设备来源与实时状态解析「设备 3D 特写橱窗」完整快照（纯函数） */
export function resolveDeviceShowcaseSnapshot(
  source: DeviceShowcaseSource,
  compiled: CompiledFloorPlan,
  smartState: SmartHomeState,
  options?: { readOnly?: boolean; eeveePoint?: EeveeCompiledPointMeta | null },
): DeviceShowcaseSnapshot | null {
  const canToggleBase = !options?.readOnly;
  const realProductName = options?.eeveePoint?.productName?.trim() || null;
  const snap = (
    fields: Omit<DeviceShowcaseSnapshot, 'canToggle' | 'fxMode' | 'fxKind' | 'productEntry'> &
      Partial<Pick<DeviceShowcaseSnapshot, 'fxMode' | 'fxKind' | 'productEntry'>>,
  ): DeviceShowcaseSnapshot => {
    const resolvedTitle = realProductName ?? fields.titleZh;
    return {
      fxMode: 'auto',
      fxKind: 'powered_rig',
      ...fields,
      titleZh: resolvedTitle,
      canToggle: canToggleBase && fields.togglePlan !== null,
      productEntry:
        fields.productEntry ??
        buildProductEntry({
          assetId: fields.assetId,
          titleZh: resolvedTitle,
          sizeMm: fields.sizeMm,
          itemParams: fields.itemParams,
          fxMeta: fields.fxMeta,
        }),
    };
  };

  if (source.source === 'item') {
    const item = compiled.resolvedItems.find((i) => i.spec.id === source.itemId);
    if (!item) return null;

    const aid = item.asset.id;
    const roomNameZh = findRoomName(compiled, item.spec.roomId);
    const fxSpec = item.asset.poweredFx ?? getPoweredFxSpec(aid);
    const defaultAccent = hexNumberToCss(fxSpec?.accentColor ?? 0x38d9ff);
    const key = `item:${item.spec.id}`;
    const base = { key, roomNameZh, assetId: aid, sizeMm: item.size, itemParams: item.spec.params };

    if (aid === 'car_sedan') {
      const vehicle = smartState.vehicles.find((v) => v.itemId === item.spec.id) ?? smartState.vehicles[0];
      const pairedCharger = vehicle ? smartState.evChargers.find((c) => c.bayIndex === vehicle.bayIndex) : smartState.evChargers[0];
      const bayTag = vehicle ? `车位 0${vehicle.bayIndex}` : roomNameZh;
      const isCharging = Boolean(pairedCharger?.charging);
      const isPrecond = Boolean(vehicle && vehicle.cabinPrecondition !== 'off');
      const statusBadgeZh = isCharging
        ? `充电中 ${pairedCharger?.powerKw || pairedCharger?.ratedKw || 11}kW`
        : isPrecond
          ? vehicle?.cabinPrecondition === 'heating' ? `远程暖舱 ${vehicle.targetCabinTempC}°C` : `远程凉舱 ${vehicle?.targetCabinTempC ?? 22}°C`
          : vehicle?.headlightsOn ? '迎宾车灯点亮' : '车位已停放';

      let togglePlan: DeviceShowcaseTogglePlan | null = null;
      let toggleActionLabelZh = '启动充电';
      if (pairedCharger) {
        const nextCharging = !pairedCharger.charging;
        const kw = pairedCharger.ratedKw || 11;
        toggleActionLabelZh = nextCharging ? `启动 ${kw}kW 充电` : '停止充电';
        togglePlan = makeTogglePlan(
          [{ type: 'ev_charger', id: pairedCharger.id, charging: nextCharging, powerKw: nextCharging ? kw : 0 }],
          'ev_charger', pairedCharger.id, vehicle?.name ?? '新能源轿车',
          nextCharging ? `${bayTag}新能源轿车开始 ${kw}kW 充能 · 能量光流已接入` : `${bayTag}新能源轿车已停止充电`,
          nextCharging,
        );
      } else if (vehicle) {
        const nextMode = vehicle.cabinPrecondition === 'off' ? 'cooling' : 'off';
        toggleActionLabelZh = nextMode !== 'off' ? '启动远程备车' : '停止远程备车';
        togglePlan = makeTogglePlan(
          [{ type: 'vehicle.precondition', id: vehicle.id, mode: nextMode, targetTempC: 22 }],
          'vehicle', vehicle.id, vehicle.name,
          nextMode !== 'off' ? `${vehicle.name}已启动远程备车` : `${vehicle.name}已停止备车`,
          nextMode !== 'off',
        );
      }

      return snap({
        ...base,
        titleZh: vehicle ? '新能源轿车' : (item.spec.label ?? item.asset.nameZh),
        roomNameZh: bayTag,
        statusBadgeZh,
        active: isCharging || isPrecond || Boolean(vehicle?.headlightsOn),
        fxMode: vehicle?.cabinPrecondition === 'heating' ? 'heat' : isCharging ? 'boost' : 'cool',
        accentHex: isCharging ? '#22e5a8' : vehicle?.cabinPrecondition === 'heating' ? '#fb923c' : '#38d9ff',
        itemParams: item.spec.params,
        fxKind: 'ev_vehicle',
        toggleActionLabelZh,
        descriptionZh: '360° 拖拽检视车身比例与能量流 · 同步主场景人车家充能联动',
        togglePlan,
        fxMeta: { charging: isCharging, powerKw: pairedCharger?.powerKw ?? 0, headlightsOn: Boolean(vehicle?.headlightsOn || isCharging), cabinPrecondition: vehicle?.cabinPrecondition ?? 'off' },
      });
    }

    if (aid === 'ev_charger_wallbox') {
      const charger = smartState.evChargers.find((c) => c.itemId === item.spec.id) ?? smartState.evChargers[0];
      const kw = charger?.ratedKw || 11;
      const isCharging = Boolean(charger?.charging);
      return snap({
        ...base,
        titleZh: charger?.name ?? item.spec.label ?? item.asset.nameZh,
        roomNameZh: charger ? `车位 0${charger.bayIndex}` : roomNameZh,
        statusBadgeZh: isCharging ? `充电中 ${charger?.powerKw || kw}kW` : '待机就绪',
        active: isCharging,
        fxMode: isCharging ? 'boost' : 'auto',
        accentHex: '#22e5a8',
        fxKind: 'ev_charger',
        toggleActionLabelZh: isCharging ? '停止充电' : '启动充电',
        descriptionZh: `实时展示 ${kw}kW 翡翠激光充能光流 · 同步联动车位充电状态`,
        togglePlan: charger
          ? makeTogglePlan(
              [{ type: 'ev_charger', id: charger.id, charging: !isCharging, powerKw: !isCharging ? kw : 0 }],
              'ev_charger', charger.id, charger.name,
              !isCharging ? `${charger.name}开始 ${kw}kW 充电` : `${charger.name}已停止充电`, !isCharging,
            )
          : null,
        fxMeta: { charging: isCharging, powerKw: charger?.powerKw ?? 0 },
      });
    }

    if (aid === 'ac_wall_indoor' || aid === 'vrf_thermostat') {
      const ac = smartState.acs.find((a) => a.itemId === item.spec.id) ?? smartState.acs.find((a) => a.roomId === item.spec.roomId) ?? smartState.acs[0];
      const active = Boolean(ac?.on);
      const modeZh = acModeZh(ac?.mode);
      return snap({
        ...base,
        titleZh: ac?.name ?? item.spec.label ?? item.asset.nameZh,
        statusBadgeZh: active ? `${modeZh} ${ac?.targetTemp ?? 24}°C` : '待机中',
        active,
        fxMode: ac?.mode ?? 'cool',
        accentHex: ac?.mode === 'heat' ? '#fb923c' : '#38d9ff',
        toggleActionLabelZh: active ? '关闭空调' : '开启送风',
        descriptionZh: '近距离展示弧面层流风幕 · 双向同步主场景送风态',
        togglePlan: ac
          ? makeTogglePlan([{ type: 'ac', id: ac.id, on: !active }], 'ac', ac.id, ac.name, !active ? `${ac.name}已开启 · ${modeZh} ${ac.targetTemp}°C` : `${ac.name}已关闭`, !active)
          : null,
      });
    }

    if (aid === 'tv_wall') {
      const tv = smartState.tvs.find((t) => t.itemId === item.spec.id) ?? smartState.tvs.find((t) => t.roomId === item.spec.roomId) ?? smartState.tvs[0];
      const active = Boolean(tv?.on);
      return snap({
        ...base,
        titleZh: tv?.name ?? item.spec.label ?? item.asset.nameZh,
        statusBadgeZh: active ? '观影运行中' : '息屏待机',
        active,
        accentHex: '#60a5fa',
        toggleActionLabelZh: active ? '息屏待机' : '点亮屏幕',
        descriptionZh: '纯屏幕自发光零外晕质感 · 同步控制客厅影院模式屏幕态',
        togglePlan: tv
          ? makeTogglePlan([{ type: 'tv', id: tv.id, on: !active }], 'tv', tv.id, tv.name, !active ? `${tv.name}已开机 · 智慧屏画面与背景溢彩点亮` : `${tv.name}已息屏待机`, !active)
          : null,
      });
    }

    const matchedApp = smartState.appliances.find((a) => a.itemId === item.spec.id);
    const appMeta = APPLIANCE_UI_META[aid];
    if (matchedApp || appMeta || NETWORK_ASSET_IDS.has(aid)) {
      const active = matchedApp ? matchedApp.on : Boolean(fxSpec?.defaultActive);
      const titleZh = normalizeApplianceLabel(aid, matchedApp?.name ?? item.spec.label, item.asset.nameZh, realProductName);
      const isNetwork = NETWORK_ASSET_IDS.has(aid);
      const nextOn = !active;
      const nextMode = aid === 'fridge_double' || isNetwork ? (nextOn ? 'boost' : 'quiet') : undefined;
      return snap({
        ...base,
        titleZh,
        statusBadgeZh: aid === 'air_purifier' ? (active ? `运行中 · PM2.5 ${matchedApp?.pm25 ?? 12}` : '低噪待机') : appMeta ? (active ? appMeta.badgeOn : appMeta.badgeOff) : isNetwork ? (active ? '满格发射中' : '稳态在线') : active ? '运行中' : '待机中',
        active,
        fxMode: (isNetwork && active) || (aid === 'air_purifier' && matchedApp?.mode === 'boost') ? 'boost' : 'auto',
        fxMeta: aid === 'air_purifier' ? { pm25: matchedApp?.pm25 } : undefined,
        accentHex: defaultAccent,
        toggleActionLabelZh: appMeta ? (active ? appMeta.actionOn : appMeta.actionOff) : isNetwork ? (active ? '切回稳态在线' : '触发信号自检') : active ? '关闭设备' : '开启设备',
        descriptionZh: fxSpec?.runningLabelZh ? `${fxSpec.runningLabelZh} · 支持 360° 检视与双向同步` : '支持 360° 拖拽检视 · 底部开关实时同步主场景设备状态',
        togglePlan: matchedApp
          ? makeTogglePlan(
              [{ type: 'appliance', id: matchedApp.id, on: nextOn, ...(nextMode ? { mode: nextMode } : {}) }],
              appMeta?.category ?? 'network', matchedApp.id, titleZh,
              nextOn ? `${titleZh}已开启 · 实时物理运行动效已联动` : `${titleZh}已切换至待机状态`, nextOn,
            )
          : null,
      });
    }

    if (aid === 'smart_camera') {
      const cam = smartState.security.cameras.find((c) => c.itemId === item.spec.id) ?? smartState.security.cameras.find((c) => c.roomId === item.spec.roomId) ?? smartState.security.cameras[0];
      const active = Boolean(cam?.on);
      return snap({
        ...base,
        titleZh: cam?.name ?? item.spec.label ?? item.asset.nameZh,
        statusBadgeZh: active ? '巡检扫描中' : '隐私休眠',
        active,
        accentHex: '#22e5a8',
        toggleActionLabelZh: active ? '隐私休眠' : '开启巡检',
        descriptionZh: '实时演绎镜头前向扇形 FOV 巡检光幕 · 双向同步安防布防态',
        togglePlan: cam
          ? makeTogglePlan([{ type: 'security.camera', id: cam.id, on: !active }], 'lock_door_window', cam.id, cam.name, !active ? `${cam.name}已开启巡检扫描` : `${cam.name}已切至隐私休眠`, !active)
          : null,
      });
    }

    if (aid === 'light_strip_bar') {
      const strip = findLightStripStateForItem(item, smartState.lightStrips);
      const active = Boolean(strip?.on);
      const kelvin = strip?.kelvin ?? 3000;
      const label = strip?.name ?? item.spec.label ?? item.asset.nameZh;
      return snap({
        ...base,
        key: `item:${getCanonicalLightStripItemId(item.spec)}`,
        titleZh: label,
        statusBadgeZh: active ? `已点亮 · ${kelvin}K` : '已关闭',
        active,
        fxMode: kelvin >= 4800 ? 'cool' : 'auto',
        accentHex: '#f6d39c',
        assetId: 'light_strip',
        fxKind: 'light_strip',
        toggleActionLabelZh: active ? '关闭灯带' : '点亮灯带',
        descriptionZh: '纯净暗藏线性漫反射光感 · 多段折线灯带全段同步联动开关与场景色温',
        togglePlan: strip ? makeTogglePlan([{ type: 'light_strip', id: strip.id, on: !active }], 'switch_panel', strip.id, label, `${label}${!active ? '已点亮' : '已关闭'}`, !active) : null,
        fxMeta: { kelvin },
      });
    }

    if (LIGHT_ASSET_IDS.has(aid) || SWITCH_PANEL_ASSET_IDS.has(aid)) {
      const roomLights = smartState.lights.filter((l) => !item.spec.roomId || l.roomId === item.spec.roomId);
      const matchedLight = smartState.lights.find((l) => l.itemId === item.spec.id) ?? roomLights[0];
      const targetLights = SWITCH_PANEL_ASSET_IDS.has(aid) ? roomLights : matchedLight ? [matchedLight] : roomLights;
      const active = targetLights.some((l) => l.on);
      const nextOn = !active;
      const label = item.spec.label ?? matchedLight?.name ?? item.asset.nameZh;
      const isScreen = SCREEN_PANEL_IDS.has(aid);
      const kelvin = matchedLight?.kelvin ?? 3000;
      return snap({
        ...base,
        titleZh: label,
        statusBadgeZh: active ? (isScreen ? '中控屏在线' : `${kelvin}K 已点亮`) : isScreen ? '中控屏息屏' : '已关闭',
        active,
        fxMode: kelvin >= 4800 ? 'cool' : 'auto',
        accentHex: isScreen ? '#38d9ff' : '#f6d39c',
        toggleActionLabelZh: active ? (isScreen ? '关闭本区照明' : '关闭照明') : isScreen ? '点亮本区情景' : '点亮照明',
        descriptionZh: isScreen ? '纯屏幕自发光零外晕 · 点击同步联动所在空间照明回路' : '纯粹光学色温切换无多余环 · 点击同步主场景真实光感',
        togglePlan: targetLights.length > 0
          ? makeTogglePlan(
              targetLights.map((l) => ({ type: 'light', id: l.id, on: nextOn, brightness: nextOn ? Math.max(l.brightness, 84) : undefined, kelvin: nextOn ? (l.kelvin || 3000) : undefined })),
              'switch_panel', item.spec.id, label, `${label}已联动 · ${roomNameZh}照明${nextOn ? '点亮' : '关闭'}`, nextOn,
            )
          : null,
        fxMeta: { kelvin },
      });
    }

    // 兜底：智能音箱 / 其它机电设备
    const speakerLights = smartState.lights.filter((l) => l.roomId === item.spec.roomId);
    const isSpeaker = aid === 'smart_speaker';
    const active = isSpeaker ? true : speakerLights.some((l) => l.on);
    const label = item.spec.label ?? item.asset.nameZh;
    const nextSpeakerOn = !speakerLights.some((x) => x.on);
    return snap({
      ...base,
      titleZh: label,
      statusBadgeZh: isSpeaker ? '语音音乐律动中' : active ? '在线运行中' : '待机中',
      active,
      accentHex: defaultAccent,
      toggleActionLabelZh: isSpeaker ? '语音联动本区灯光' : active ? '切换待机' : '开启设备',
      descriptionZh: isSpeaker ? '近距离观赏 7 柱 3D 音乐 EQ 律动条 · 支持 360° 自由检视' : `${fxSpec?.runningLabelZh ?? '智能硬件实时联动中'} · 支持 360° 拖拽检视`,
      togglePlan: isSpeaker && speakerLights.length > 0
        ? makeTogglePlan(
            speakerLights.map((l) => ({ type: 'light', id: l.id, on: nextSpeakerOn, brightness: 82 })),
            'switch_panel', item.spec.id, label, `${label}语音指令已联动 ${roomNameZh} 情景灯光`, nextSpeakerOn,
          )
        : null,
    });
  }

  // SmartInteractiveDevice 来源
  const { device } = source;
  const key = `smart:${device.kind}:${device.entityId}`;

  switch (device.kind) {
    case 'lock': {
      const lock = smartState.security.locks.find((l) => l.id === device.entityId) ?? smartState.security.locks[0];
      if (!lock) return null;
      const isUnlocked = !lock.locked;
      const nextLocked = !lock.locked;
      return snap({
        key, titleZh: lock.name, roomNameZh: findRoomName(compiled, lock.roomId),
        statusBadgeZh: isUnlocked ? '已开锁 · 门体开启' : `已反锁 · 电量 ${lock.batteryPct}%`,
        active: isUnlocked, accentHex: isUnlocked ? '#22e5a8' : '#f6d39c', assetId: 'smart_lock_hardware',
        toggleActionLabelZh: lock.locked ? '开锁演示' : '立即反锁',
        descriptionZh: '展示全息锁形图标与解锁动效 · 点击底部按钮同步主场景门体开合',
        togglePlan: makeTogglePlan(
          [{ type: 'security.lock', id: lock.id, locked: nextLocked }], 'lock_door_window', lock.id, lock.name,
          nextLocked ? '入户智能门锁已反锁 · 入户门关闭' : '入户智能门锁已开锁 · 入户门开启 · 玄关迎宾灯亮起', !nextLocked,
        ),
      });
    }
    case 'camera': {
      const cam = smartState.security.cameras.find((c) => c.id === device.entityId || (device.itemId && c.itemId === device.itemId)) ?? smartState.security.cameras[0];
      if (!cam) return null;
      const nextOn = !cam.on;
      return snap({
        key, titleZh: cam.name, roomNameZh: findRoomName(compiled, cam.roomId),
        statusBadgeZh: cam.on ? '巡检扫描中' : '隐私休眠', active: cam.on, accentHex: '#22e5a8', assetId: 'smart_camera',
        toggleActionLabelZh: cam.on ? '暂停巡检' : '开启巡检',
        descriptionZh: '近距离查看广角扇形 FOV 扫描光幕 · 双向同步主场景安防状态',
        togglePlan: makeTogglePlan([{ type: 'security.camera', id: cam.id, on: nextOn }], 'lock_door_window', cam.id, cam.name, nextOn ? `${cam.name}已开启扇形巡检扫描` : `${cam.name}已切至隐私休眠`, nextOn),
      });
    }
    case 'curtain': {
      const c = smartState.curtains.find((x) => x.id === device.entityId || x.openingId === device.entityId) ?? smartState.curtains[0];
      if (!c) return null;
      const isOpen = c.openPercent > 50;
      const nextPct = isOpen ? 0 : 100;
      return snap({
        key, titleZh: c.name, roomNameZh: findRoomName(compiled, c.roomId),
        statusBadgeZh: isOpen ? `已拉开 ${Math.round(c.openPercent)}%` : '已静音合拢', active: isOpen, accentHex: '#f6d39c', assetId: 'curtain_motor',
        toggleActionLabelZh: isOpen ? '静音合拢' : '平滑拉开',
        descriptionZh: '演绎静音导轨滑行微光点与帘幅开合 · 同步主场景窗帘姿态',
        togglePlan: makeTogglePlan([{ type: 'curtain', id: c.id, openPercent: nextPct }], 'curtain', c.id, c.name, `${c.name}${nextPct > 50 ? '已平滑拉开' : '已静音合拢'}`, nextPct > 50),
        fxMeta: { openPercent: c.openPercent },
      });
    }
    case 'garage_door': {
      const door = smartState.garageDoors.find((d) => d.id === device.entityId || d.openingId === device.entityId) ?? smartState.garageDoors[0];
      if (!door) return null;
      const isOpen = door.openPercent > 50;
      const nextPct = isOpen ? 0 : 100;
      return snap({
        key, titleZh: door.name, roomNameZh: findRoomName(compiled, door.roomId),
        statusBadgeZh: isOpen ? `已升起 ${Math.round(door.openPercent)}%` : '已闭合锁定', active: isOpen, accentHex: '#22e5a8', assetId: 'garage_door', fxKind: 'garage_door',
        toggleActionLabelZh: isOpen ? '关闭车库门' : '升起车库门',
        descriptionZh: '分段式深钛电动卷帘门与激光泊车导引 · 同步主场景防夹互锁开合',
        togglePlan: makeTogglePlan([{ type: 'garage_door', id: door.id, openPercent: nextPct }], 'garage_door', door.id, door.name, `${door.name}${nextPct > 50 ? '已升起开启' : '已安全关闭'}`, nextPct > 50),
        fxMeta: { openPercent: door.openPercent },
      });
    }
    case 'ac_unit': {
      const ac = smartState.acs.find((a) => a.id === device.entityId || a.roomId === device.entityId) ?? smartState.acs[0];
      if (!ac) return null;
      const nextOn = !ac.on;
      const modeZh = acModeZh(ac.mode);
      return snap({
        key, titleZh: ac.name, roomNameZh: findRoomName(compiled, ac.roomId),
        statusBadgeZh: ac.on ? `${modeZh} ${ac.targetTemp}°C` : '已关闭', active: ac.on, fxMode: ac.mode, accentHex: ac.mode === 'heat' ? '#fb923c' : '#38d9ff', assetId: 'ac_wall_indoor',
        toggleActionLabelZh: ac.on ? '关闭空调' : '开启送风',
        descriptionZh: '实时呈现冷暖与自然送风风幕 · 同步主场景出风状态',
        togglePlan: makeTogglePlan([{ type: 'ac', id: ac.id, on: nextOn }], 'ac', ac.id, ac.name, nextOn ? `${ac.name}已开启 · ${modeZh} ${ac.targetTemp}°C` : `${ac.name}已关闭`, nextOn),
      });
    }
    case 'floor_heating': {
      const z = smartState.floorHeating.find((f) => f.id === device.entityId || f.roomId === device.entityId) ?? smartState.floorHeating[0];
      if (!z) return null;
      const nextOn = !z.on;
      return snap({
        key, titleZh: z.name, roomNameZh: findRoomName(compiled, z.roomId),
        statusBadgeZh: z.on ? `采暖中 · 室温 ${z.targetTemp}°C` : '已关闭', active: z.on, fxMode: 'heat', accentHex: '#fb923c', assetId: 'floor_heating', fxKind: 'floor_heating',
        toggleActionLabelZh: z.on ? '关闭地暖' : '开启地暖',
        descriptionZh: '透视水地暖盘管与柔和暖气升腾微流 · 双向同步分区地暖温控',
        togglePlan: makeTogglePlan([{ type: 'floor_heating', id: z.id, on: nextOn }], 'ac', z.id, z.name, nextOn ? `${z.name}已开启 · 暖流升腾中` : `${z.name}已关闭`, nextOn),
      });
    }
    case 'light_strip': {
      const s = smartState.lightStrips.find((x) => x.id === device.entityId) ?? smartState.lightStrips[0];
      if (!s) return null;
      const nextOn = !s.on;
      return snap({
        key, titleZh: s.name, roomNameZh: findRoomName(compiled, s.roomId),
        statusBadgeZh: s.on ? `已点亮 · ${s.kelvin}K` : '已关闭', active: s.on, fxMode: s.kelvin >= 4800 ? 'cool' : 'auto', accentHex: '#f6d39c', assetId: 'light_strip', fxKind: 'light_strip',
        toggleActionLabelZh: s.on ? '关闭灯带' : '点亮灯带',
        descriptionZh: '纯净暗藏线性漫反射光感（零多余环）· 双向同步氛围灯带',
        togglePlan: makeTogglePlan([{ type: 'light_strip', id: s.id, on: nextOn }], 'switch_panel', s.id, s.name, `${s.name}${nextOn ? '已点亮' : '已关闭'}`, nextOn),
        fxMeta: { kelvin: s.kelvin },
      });
    }
    case 'no_main_light': {
      const matched = smartState.lights.filter((l) => l.roomId === device.entityId || l.id === device.entityId);
      const first = matched[0] ?? smartState.lights[0];
      if (!first) return null;
      const targets = matched.length > 0 ? matched : [first];
      const active = targets.some((l) => l.on);
      const nextOn = !active;
      return snap({
        key, titleZh: first.name, roomNameZh: findRoomName(compiled, first.roomId),
        statusBadgeZh: active ? `已点亮 · ${first.kelvin}K` : '已关闭', active, fxMode: first.kelvin >= 4800 ? 'cool' : 'auto', accentHex: '#f6d39c', assetId: 'spotlight_fixture',
        toggleActionLabelZh: active ? '关闭灯光' : '点亮灯光',
        descriptionZh: '防眩深杯射灯真实光色切换 · 同步控制所在空间无主灯组',
        togglePlan: makeTogglePlan(targets.map((l) => ({ type: 'light', id: l.id, on: nextOn, brightness: nextOn ? 84 : undefined })), 'switch_panel', device.entityId, first.name, `${first.name}${nextOn ? '已点亮' : '已关闭'}`, nextOn),
        fxMeta: { kelvin: first.kelvin },
      });
    }
    case 'contact': {
      const c = smartState.security.contacts.find((x) => x.id === device.entityId || x.openingId === device.entityId) ?? smartState.security.contacts[0];
      if (!c) return null;
      const nextOpen = !c.open;
      return snap({
        key, titleZh: c.name, roomNameZh: findRoomName(compiled, c.roomId),
        statusBadgeZh: c.open ? '已开启' : '闭合守护', active: c.open, accentHex: '#22e5a8', assetId: 'sensor_contact',
        toggleActionLabelZh: c.open ? '关闭门窗' : '模拟开启',
        descriptionZh: '门窗磁实时感知开合态 · 双向同步主场景门窗联动',
        togglePlan: makeTogglePlan([{ type: 'security.contact', id: c.id, open: nextOpen }], 'lock_door_window', c.id, c.name, `${c.name}${nextOpen ? '已平滑开启' : '已关闭合拢'}`, nextOpen),
      });
    }
    case 'hazard': {
      const h = smartState.security.hazards.find((x) => x.id === device.entityId) ?? smartState.security.hazards[0];
      if (!h) return null;
      const nextTrig = !h.triggered;
      return snap({
        key, titleZh: h.name, roomNameZh: findRoomName(compiled, h.roomId),
        statusBadgeZh: h.triggered ? '告警触发中' : '安全守护中', active: h.triggered, accentHex: h.triggered ? '#fb7185' : '#22e5a8',
        assetId: h.kind === 'smoke' ? 'sensor_smoke' : 'sensor_water',
        toggleActionLabelZh: h.triggered ? '解除告警' : '自检测试',
        descriptionZh: '环境安全传感器雷达自检 · 双向同步告警状态',
        togglePlan: makeTogglePlan([{ type: 'security.hazard', id: h.id, triggered: nextTrig }], 'lock_door_window', h.id, h.name, nextTrig ? `${h.name}已触发自检告警` : `${h.name}已恢复安全守护`, nextTrig),
      });
    }
    default:
      return null;
  }
}
