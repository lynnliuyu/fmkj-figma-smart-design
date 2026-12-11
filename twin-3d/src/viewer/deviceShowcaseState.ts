import { getPoweredFxSpec } from '../assets/poweredEffects';
import type { CompiledFloorPlan, DimensionsMm } from '../core/types';
import type { EeveeDeviceCommand } from '../smart/eeveeBridge';
import type { SelectedSmartDevice } from '../smart/smartEffects3D';
import type { SmartHomeState } from '../smart/smartHomeTypes';

export type DeviceShowcaseSource =
  | { source: 'item'; itemId: string }
  | { source: 'smart_device'; device: SelectedSmartDevice };

export type DeviceShowcaseFxKind =
  | 'powered_rig'
  | 'ev_vehicle'
  | 'ev_charger'
  | 'garage_door'
  | 'floor_heating'
  | 'light_strip';

export type DeviceShowcaseNotifyCategory =
  | 'bathroom'
  | 'fridge'
  | 'curtain'
  | 'garage_door'
  | 'tv'
  | 'washer'
  | 'hood'
  | 'purifier'
  | 'ac'
  | 'ev_charger'
  | 'network'
  | 'vehicle'
  | 'lock_door_window'
  | 'switch_panel';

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

export interface DeviceShowcaseSnapshot {
  /** 稳定标识：用于判断连续点击不同设备时原地平滑切换 */
  key: string;
  /** 设备中文主名称 */
  titleZh: string;
  /** 所在房间/分区中文标签 */
  roomNameZh: string;
  /** 实时运行状态短文案（展示于头部状态徽章） */
  statusBadgeZh: string;
  /** 当前是否处于运行/开启/解锁/充电等活跃状态 */
  active: boolean;
  /** 3D 动效子模式 */
  fxMode: 'cool' | 'heat' | 'auto' | 'boost';
  /** 主强调色（用于状态点、徽章与微边） */
  accentHex: string;
  /** 对应资产库 3D 模型 ID（用于复用 glbAdapter / 程序化模型与 poweredEffects） */
  assetId: string;
  /** 可选覆盖尺寸（mm） */
  sizeMm?: DimensionsMm;
  /** 可选实例参数（例如车身漆面 color、充电口位置等） */
  itemParams?: Record<string, number | string | boolean>;
  /** 特写画布选用的物理语义动效类型 */
  fxKind: DeviceShowcaseFxKind;
  /** 底部主切换按钮的语境化中文文案 */
  toggleActionLabelZh: string;
  /** 是否允许执行双向控制（只读分享模式下为 false） */
  canToggle: boolean;
  /** 底部一行交互与联动说明 */
  descriptionZh: string;
  /** 点击底部开关按钮时生成的标准指令与联动回执 */
  togglePlan: DeviceShowcaseTogglePlan | null;
  /** 额外动态展示元数据（如车库门开合百分比、EV 充电功率等） */
  fxMeta?: {
    openPercent?: number;
    charging?: boolean;
    powerKw?: number;
    headlightsOn?: boolean;
    cabinPrecondition?: 'off' | 'cooling' | 'heating';
    kelvin?: number;
  };
}

function hexNumberToCss(hex: number): string {
  return `#${hex.toString(16).padStart(6, '0')}`;
}

function findRoomName(compiled: CompiledFloorPlan, roomId?: string): string {
  if (!roomId) return '全屋空间';
  return compiled.spec.rooms.find((r) => r.id === roomId)?.name ?? '全屋空间';
}

function normalizeApplianceLabel(
  assetId: string,
  rawLabel: string | undefined,
  fallbackNameZh: string
): string {
  if (rawLabel && rawLabel.trim().length > 0) {
    if (assetId === 'air_purifier' && rawLabel.includes('空气净化器') && !rawLabel.includes('巴慕达')) {
      return '巴慕达空气净化器';
    }
    return rawLabel.trim();
  }
  if (assetId === 'air_purifier') return '巴慕达空气净化器';
  return fallbackNameZh;
}

const LIGHT_ASSET_IDS = new Set([
  'ceiling_light',
  'pendant_light',
  'panel_light_fixture',
  'downlight_fixture',
  'spotlight_fixture',
  'track_light_bar',
  'wall_light_fixture',
]);

const SWITCH_PANEL_ASSET_IDS = new Set([
  'switch_single',
  'switch_double',
  'switch_triple',
  'switch_quad',
  'smart_panel_10',
  'smart_panel_4',
  'smart_control_panel',
]);

const NETWORK_ASSET_IDS = new Set([
  'wifi_ac_router',
  'wifi_ceiling_ap',
  'wifi_ap_panel',
  'smart_gateway',
  'network_panel',
]);

/**
 * 根据用户手动点击的 3D 设备来源 + 当前全屋实时状态，解析出「设备 3D 特写橱窗」完整快照。
 * 纯函数设计：零 DOM / WebGL 依赖，供 React 组件与 Vitest 单测复用。
 */
export function resolveDeviceShowcaseSnapshot(
  source: DeviceShowcaseSource,
  compiled: CompiledFloorPlan,
  smartState: SmartHomeState,
  options?: { readOnly?: boolean }
): DeviceShowcaseSnapshot | null {
  const canToggleBase = !options?.readOnly;

  if (source.source === 'item') {
    const item = compiled.resolvedItems.find((i) => i.spec.id === source.itemId);
    if (!item) return null;

    const aid = item.asset.id;
    const roomNameZh = findRoomName(compiled, item.spec.roomId);
    const fxSpec = item.asset.poweredFx ?? getPoweredFxSpec(aid);
    const defaultAccent = hexNumberToCss(fxSpec?.accentColor ?? 0x38d9ff);

    // 1. 新能源智能汽车（车位 01 / 02）
    if (aid === 'car_sedan') {
      const vehicle =
        smartState.vehicles.find((v) => v.itemId === item.spec.id) ?? smartState.vehicles[0];
      const pairedCharger = vehicle
        ? smartState.evChargers.find((c) => c.bayIndex === vehicle.bayIndex)
        : smartState.evChargers[0];
      const bayTag = vehicle ? `车位 0${vehicle.bayIndex}` : roomNameZh;
      const isCharging = Boolean(pairedCharger?.charging);
      const isPrecond = vehicle ? vehicle.cabinPrecondition !== 'off' : false;
      const isActive = isCharging || isPrecond || Boolean(vehicle?.headlightsOn);
      const statusBadgeZh = isCharging
        ? `充电中 ${pairedCharger?.powerKw || pairedCharger?.ratedKw || 11}kW`
        : isPrecond
          ? vehicle?.cabinPrecondition === 'heating'
            ? `远程暖舱 ${vehicle.targetCabinTempC}°C`
            : `远程凉舱 ${vehicle?.targetCabinTempC ?? 22}°C`
          : vehicle?.headlightsOn
            ? '迎宾车灯点亮'
            : '车位已停放';

      let togglePlan: DeviceShowcaseTogglePlan | null = null;
      let toggleActionLabelZh = '启动充电';
      if (pairedCharger) {
        const nextCharging = !pairedCharger.charging;
        const kw = pairedCharger.ratedKw || 11;
        toggleActionLabelZh = nextCharging ? `启动 ${kw}kW 充电` : '停止充电';
        togglePlan = {
          commands: [
            {
              type: 'ev_charger',
              id: pairedCharger.id,
              charging: nextCharging,
              powerKw: nextCharging ? kw : 0,
            },
          ],
          notification: {
            category: 'ev_charger',
            entityId: pairedCharger.id,
            label: vehicle?.name ?? '新能源轿车',
            actionText: nextCharging
              ? `${bayTag}新能源轿车开始 ${kw}kW 充能 · 能量光流已接入`
              : `${bayTag}新能源轿车已停止充电`,
            active: nextCharging,
          },
        };
      } else if (vehicle) {
        const nextMode = vehicle.cabinPrecondition === 'off' ? 'cooling' : 'off';
        toggleActionLabelZh = nextMode !== 'off' ? '启动远程备车' : '停止远程备车';
        togglePlan = {
          commands: [
            {
              type: 'vehicle.precondition',
              id: vehicle.id,
              mode: nextMode,
              targetTempC: 22,
            },
          ],
          notification: {
            category: 'vehicle',
            entityId: vehicle.id,
            label: vehicle.name,
            actionText: nextMode !== 'off' ? `${vehicle.name}已启动远程备车` : `${vehicle.name}已停止备车`,
            active: nextMode !== 'off',
          },
        };
      }

      return {
        key: `item:${item.spec.id}`,
        titleZh: vehicle ? '新能源轿车' : (item.spec.label ?? item.asset.nameZh),
        roomNameZh: bayTag,
        statusBadgeZh,
        active: isActive,
        fxMode: vehicle?.cabinPrecondition === 'heating' ? 'heat' : isCharging ? 'boost' : 'cool',
        accentHex: isCharging ? '#22e5a8' : vehicle?.cabinPrecondition === 'heating' ? '#fb923c' : '#38d9ff',
        assetId: 'car_sedan',
        sizeMm: item.size,
        itemParams: item.spec.params,
        fxKind: 'ev_vehicle',
        toggleActionLabelZh,
        canToggle: canToggleBase && togglePlan !== null,
        descriptionZh: '360° 拖拽检视车身比例与能量流 · 同步主场景人车家充能联动',
        togglePlan,
        fxMeta: {
          charging: isCharging,
          powerKw: pairedCharger?.powerKw ?? 0,
          headlightsOn: Boolean(vehicle?.headlightsOn || isCharging),
          cabinPrecondition: vehicle?.cabinPrecondition ?? 'off',
        },
      };
    }

    // 2. 壁挂式 EV 智能充电桩
    if (aid === 'ev_charger_wallbox') {
      const charger =
        smartState.evChargers.find((c) => c.itemId === item.spec.id) ?? smartState.evChargers[0];
      const kw = charger?.ratedKw || 11;
      const isCharging = Boolean(charger?.charging);
      const bayTag = charger ? `车位 0${charger.bayIndex}` : roomNameZh;
      const togglePlan: DeviceShowcaseTogglePlan | null = charger
        ? {
            commands: [
              {
                type: 'ev_charger',
                id: charger.id,
                charging: !isCharging,
                powerKw: !isCharging ? kw : 0,
              },
            ],
            notification: {
              category: 'ev_charger',
              entityId: charger.id,
              label: charger.name,
              actionText: !isCharging ? `${charger.name}开始 ${kw}kW 充电` : `${charger.name}已停止充电`,
              active: !isCharging,
            },
          }
        : null;

      return {
        key: `item:${item.spec.id}`,
        titleZh: charger?.name ?? item.spec.label ?? item.asset.nameZh,
        roomNameZh: bayTag,
        statusBadgeZh: isCharging ? `充电中 ${charger?.powerKw || kw}kW` : '待机就绪',
        active: isCharging,
        fxMode: isCharging ? 'boost' : 'auto',
        accentHex: '#22e5a8',
        assetId: 'ev_charger_wallbox',
        sizeMm: item.size,
        fxKind: 'ev_charger',
        toggleActionLabelZh: isCharging ? '停止充电' : '启动充电',
        canToggle: canToggleBase && togglePlan !== null,
        descriptionZh: `实时展示 ${kw}kW 翡翠激光充能光流 · 同步联动车位充电状态`,
        togglePlan,
        fxMeta: {
          charging: isCharging,
          powerKw: charger?.powerKw ?? 0,
        },
      };
    }

    // 3. 空调室内机 / 温控器
    if (aid === 'ac_wall_indoor' || aid === 'vrf_thermostat') {
      const ac =
        smartState.acs.find((a) => a.itemId === item.spec.id) ??
        smartState.acs.find((a) => a.roomId === item.spec.roomId) ??
        smartState.acs[0];
      const active = Boolean(ac?.on);
      const modeZh = ac?.mode === 'heat' ? '制热' : ac?.mode === 'fan' ? '送风' : '制冷';
      const togglePlan: DeviceShowcaseTogglePlan | null = ac
        ? {
            commands: [{ type: 'ac', id: ac.id, on: !active }],
            notification: {
              category: 'ac',
              entityId: ac.id,
              label: ac.name,
              actionText: !active
                ? `${ac.name}已开启 · ${ac.mode === 'heat' ? '制热暖流' : '制冷气流'} ${ac.targetTemp}°C`
                : `${ac.name}已关闭`,
              active: !active,
            },
          }
        : null;

      return {
        key: `item:${item.spec.id}`,
        titleZh: ac?.name ?? item.spec.label ?? item.asset.nameZh,
        roomNameZh,
        statusBadgeZh: active ? `${modeZh} ${ac?.targetTemp ?? 24}°C` : '待机中',
        active,
        fxMode: ac?.mode === 'heat' ? 'heat' : 'cool',
        accentHex: ac?.mode === 'heat' ? '#fb923c' : '#38d9ff',
        assetId: aid,
        sizeMm: item.size,
        fxKind: 'powered_rig',
        toggleActionLabelZh: active ? '关闭空调' : '开启送风',
        canToggle: canToggleBase && togglePlan !== null,
        descriptionZh: '近距离展示空气动力学温控气流微丝 · 双向同步主场景送风态',
        togglePlan,
      };
    }

    // 4. 电视影音
    if (aid === 'tv_wall') {
      const tv =
        smartState.tvs.find((t) => t.itemId === item.spec.id) ??
        smartState.tvs.find((t) => t.roomId === item.spec.roomId) ??
        smartState.tvs[0];
      const active = Boolean(tv?.on);
      const togglePlan: DeviceShowcaseTogglePlan | null = tv
        ? {
            commands: [{ type: 'tv', id: tv.id, on: !active }],
            notification: {
              category: 'tv',
              entityId: tv.id,
              label: tv.name,
              actionText: !active ? `${tv.name}已开机 · 智慧屏画面与背景溢彩点亮` : `${tv.name}已息屏待机`,
              active: !active,
            },
          }
        : null;

      return {
        key: `item:${item.spec.id}`,
        titleZh: tv?.name ?? item.spec.label ?? item.asset.nameZh,
        roomNameZh,
        statusBadgeZh: active ? '观影运行中' : '息屏待机',
        active,
        fxMode: 'auto',
        accentHex: '#60a5fa',
        assetId: 'tv_wall',
        sizeMm: item.size,
        fxKind: 'powered_rig',
        toggleActionLabelZh: active ? '息屏待机' : '点亮屏幕',
        canToggle: canToggleBase && togglePlan !== null,
        descriptionZh: '纯屏幕自发光零外晕质感 · 同步控制客厅影院模式屏幕态',
        togglePlan,
      };
    }

    // 5. 空气净化器 / 冰箱 / 洗烘 / 油烟机 / 卫浴 / 网络节点（smartState.appliances）
    const matchedApp = smartState.appliances.find((a) => a.itemId === item.spec.id);
    if (
      matchedApp ||
      aid === 'air_purifier' ||
      aid === 'fridge_double' ||
      aid === 'washer_dryer' ||
      aid === 'range_hood' ||
      aid === 'toilet_standard' ||
      aid === 'shower_set' ||
      NETWORK_ASSET_IDS.has(aid)
    ) {
      const active = matchedApp ? matchedApp.on : Boolean(fxSpec?.defaultActive);
      const titleZh = normalizeApplianceLabel(
        aid,
        matchedApp?.name ?? item.spec.label,
        item.asset.nameZh
      );
      const isNetwork = NETWORK_ASSET_IDS.has(aid);
      const isFridge = aid === 'fridge_double';
      const nextOn = !active;
      const nextMode = isFridge || isNetwork ? (nextOn ? 'boost' : 'quiet') : undefined;

      const statusBadgeZh = (() => {
        if (aid === 'air_purifier') {
          return active ? `运行中 · PM2.5 ${matchedApp?.pm25 ?? 12}` : '低噪待机';
        }
        if (aid === 'fridge_double') {
          return active ? '零度速冷 · 4°C / -18°C' : '恒温节能';
        }
        if (aid === 'washer_dryer') {
          return active ? '洗烘运转中' : '待机就绪';
        }
        if (aid === 'range_hood') {
          return active ? '强力吸排中' : '已关闭';
        }
        if (aid === 'shower_set') {
          return active ? '恒温淋浴 38°C' : '出水关闭';
        }
        if (aid === 'toilet_standard') {
          return active ? '起夜夜灯 · 座温 36°C' : '节能待机';
        }
        if (isNetwork) {
          return active ? '满格发射中' : '稳态在线';
        }
        return active ? '运行中' : '待机中';
      })();

      const toggleActionLabelZh = (() => {
        if (aid === 'air_purifier') return active ? '切换低噪待机' : '开启层流净化';
        if (aid === 'fridge_double') return active ? '切至节能恒温' : '开启零度速冷';
        if (aid === 'washer_dryer') return active ? '停止洗烘' : '启动洗烘';
        if (aid === 'range_hood') return active ? '关闭烟机' : '启动烟灶吸排';
        if (aid === 'shower_set') return active ? '关闭淋浴' : '开启恒温淋浴';
        if (aid === 'toilet_standard') return active ? '关闭夜灯' : '唤醒感应夜灯';
        if (isNetwork) return active ? '切回稳态在线' : '触发信号自检';
        return active ? '关闭设备' : '开启设备';
      })();

      const category =
        aid === 'air_purifier'
          ? 'purifier'
          : aid === 'washer_dryer'
            ? 'washer'
            : aid === 'range_hood'
              ? 'hood'
              : aid === 'fridge_double'
                ? 'fridge'
                : aid === 'shower_set' || aid === 'toilet_standard'
                  ? 'bathroom'
                  : 'network';

      const togglePlan: DeviceShowcaseTogglePlan | null = matchedApp
        ? {
            commands: [
              {
                type: 'appliance',
                id: matchedApp.id,
                on: nextOn,
                ...(nextMode ? { mode: nextMode } : {}),
              },
            ],
            notification: {
              category,
              entityId: matchedApp.id,
              label: titleZh,
              actionText: nextOn
                ? `${titleZh}已开启 · 实时物理运行动效已联动`
                : `${titleZh}已切换至待机状态`,
              active: nextOn,
            },
          }
        : null;

      return {
        key: `item:${item.spec.id}`,
        titleZh,
        roomNameZh,
        statusBadgeZh,
        active,
        fxMode: isNetwork && active ? 'boost' : 'auto',
        accentHex: defaultAccent,
        assetId: aid,
        sizeMm: item.size,
        fxKind: 'powered_rig',
        toggleActionLabelZh,
        canToggle: canToggleBase && togglePlan !== null,
        descriptionZh:
          fxSpec?.runningLabelZh
            ? `${fxSpec.runningLabelZh} · 支持 360° 检视与双向同步`
            : '支持 360° 拖拽检视 · 底部开关实时同步主场景设备状态',
        togglePlan,
      };
    }

    // 6. 智能安防摄像头（点击 Item 命中）
    if (aid === 'smart_camera') {
      const cam =
        smartState.security.cameras.find((c) => c.itemId === item.spec.id) ??
        smartState.security.cameras.find((c) => c.roomId === item.spec.roomId) ??
        smartState.security.cameras[0];
      const active = Boolean(cam?.on);
      const togglePlan: DeviceShowcaseTogglePlan | null = cam
        ? {
            commands: [{ type: 'security.camera', id: cam.id, on: !active }],
            notification: {
              category: 'lock_door_window',
              entityId: cam.id,
              label: cam.name,
              actionText: !active ? `${cam.name}已开启巡检扫描` : `${cam.name}已切至隐私休眠`,
              active: !active,
            },
          }
        : null;

      return {
        key: `item:${item.spec.id}`,
        titleZh: cam?.name ?? item.spec.label ?? item.asset.nameZh,
        roomNameZh,
        statusBadgeZh: active ? '巡检扫描中' : '隐私休眠',
        active,
        fxMode: 'auto',
        accentHex: '#22e5a8',
        assetId: 'smart_camera',
        sizeMm: item.size,
        fxKind: 'powered_rig',
        toggleActionLabelZh: active ? '隐私休眠' : '开启巡检',
        canToggle: canToggleBase && togglePlan !== null,
        descriptionZh: '实时演绎镜头前向扇形 FOV 巡检光幕 · 双向同步安防布防态',
        togglePlan,
      };
    }

    // 7. 照明灯具 / 智能开关 / 中控屏
    if (LIGHT_ASSET_IDS.has(aid) || SWITCH_PANEL_ASSET_IDS.has(aid)) {
      const roomLights = smartState.lights.filter(
        (l) => !item.spec.roomId || l.roomId === item.spec.roomId
      );
      const matchedLight =
        smartState.lights.find((l) => l.itemId === item.spec.id) ?? roomLights[0];
      const targetLights = SWITCH_PANEL_ASSET_IDS.has(aid)
        ? roomLights
        : matchedLight
          ? [matchedLight]
          : roomLights;
      const active = targetLights.some((l) => l.on);
      const nextOn = !active;
      const label = item.spec.label ?? matchedLight?.name ?? item.asset.nameZh;
      const togglePlan: DeviceShowcaseTogglePlan | null =
        targetLights.length > 0
          ? {
              commands: targetLights.map((l) => ({
                type: 'light',
                id: l.id,
                on: nextOn,
                brightness: nextOn ? Math.max(l.brightness, 84) : undefined,
                kelvin: nextOn ? (l.kelvin || 3000) : undefined,
              })),
              notification: {
                category: 'switch_panel',
                entityId: item.spec.id,
                label,
                actionText: `${label}已联动 · ${roomNameZh}照明${nextOn ? '点亮' : '关闭'}`,
                active: nextOn,
              },
            }
          : null;

      const isScreenPanel =
        aid === 'smart_panel_10' || aid === 'smart_panel_4' || aid === 'smart_control_panel';
      return {
        key: `item:${item.spec.id}`,
        titleZh: label,
        roomNameZh,
        statusBadgeZh: active
          ? isScreenPanel
            ? '中控屏在线'
            : `${matchedLight?.kelvin ?? 3000}K 已点亮`
          : isScreenPanel
            ? '中控屏息屏'
            : '已关闭',
        active,
        fxMode: (matchedLight?.kelvin ?? 3000) >= 4800 ? 'cool' : 'auto',
        accentHex: isScreenPanel ? '#38d9ff' : '#f6d39c',
        assetId: aid,
        sizeMm: item.size,
        fxKind: 'powered_rig',
        toggleActionLabelZh: active
          ? isScreenPanel
            ? '关闭本区照明'
            : '关闭照明'
          : isScreenPanel
            ? '点亮本区情景'
            : '点亮照明',
        canToggle: canToggleBase && togglePlan !== null,
        descriptionZh: isScreenPanel
          ? '纯屏幕自发光零外晕 · 点击同步联动所在空间照明回路'
          : '纯粹光学色温切换无多余环 · 点击同步主场景真实光感',
        togglePlan,
        fxMeta: {
          kelvin: matchedLight?.kelvin ?? 3000,
        },
      };
    }

    // 8. 智能音箱 / 其它机电设备通用兜底
    const speakerLights = smartState.lights.filter((l) => l.roomId === item.spec.roomId);
    const active = aid === 'smart_speaker' ? true : speakerLights.some((l) => l.on);
    const label = item.spec.label ?? item.asset.nameZh;
    const togglePlan: DeviceShowcaseTogglePlan | null =
      aid === 'smart_speaker' && speakerLights.length > 0
        ? {
            commands: speakerLights.map((l) => ({
              type: 'light',
              id: l.id,
              on: !speakerLights.some((x) => x.on),
              brightness: 82,
            })),
            notification: {
              category: 'switch_panel',
              entityId: item.spec.id,
              label,
              actionText: `${label}语音指令已联动 ${roomNameZh} 情景灯光`,
              active: !speakerLights.some((x) => x.on),
            },
          }
        : null;

    return {
      key: `item:${item.spec.id}`,
      titleZh: label,
      roomNameZh,
      statusBadgeZh: aid === 'smart_speaker' ? '语音音乐律动中' : active ? '在线运行中' : '待机中',
      active,
      fxMode: 'auto',
      accentHex: defaultAccent,
      assetId: aid,
      sizeMm: item.size,
      fxKind: 'powered_rig',
      toggleActionLabelZh:
        aid === 'smart_speaker' ? '语音联动本区灯光' : active ? '切换待机' : '开启设备',
      canToggle: canToggleBase && togglePlan !== null,
      descriptionZh:
        aid === 'smart_speaker'
          ? '近距离观赏 7 柱 3D 音乐 EQ 律动条 · 支持 360° 自由检视'
          : `${fxSpec?.runningLabelZh ?? '智能硬件实时联动中'} · 支持 360° 拖拽检视`,
      togglePlan,
    };
  }

  // ============================================================================
  // SmartInteractiveDevice 来源（门锁 / 摄像头 / 窗帘 / 车库门 / 空调风口 / 灯带 / 无主灯 / 地暖 / 门窗磁）
  // ============================================================================
  const { device } = source;
  const key = `smart:${device.kind}:${device.entityId}`;

  if (device.kind === 'lock') {
    const lock =
      smartState.security.locks.find((l) => l.id === device.entityId) ??
      smartState.security.locks[0];
    if (!lock) return null;
    const isUnlocked = !lock.locked;
    const nextLocked = !lock.locked;
    return {
      key,
      titleZh: lock.name,
      roomNameZh: findRoomName(compiled, lock.roomId),
      statusBadgeZh: isUnlocked ? '已开锁 · 门体开启' : `已反锁 · 电量 ${lock.batteryPct}%`,
      active: isUnlocked,
      fxMode: 'auto',
      accentHex: isUnlocked ? '#22e5a8' : '#f6d39c',
      assetId: 'smart_lock_hardware',
      fxKind: 'powered_rig',
      toggleActionLabelZh: lock.locked ? '开锁演示' : '立即反锁',
      canToggle: canToggleBase,
      descriptionZh: '展示全息锁形图标与解锁动效 · 点击底部按钮同步主场景门体开合',
      togglePlan: {
        commands: [{ type: 'security.lock', id: lock.id, locked: nextLocked }],
        notification: {
          category: 'lock_door_window',
          entityId: lock.id,
          label: lock.name,
          actionText: nextLocked
            ? '入户智能门锁已反锁 · 入户门关闭'
            : '入户智能门锁已开锁 · 入户门开启 · 玄关迎宾灯亮起',
          active: !nextLocked,
        },
      },
    };
  }

  if (device.kind === 'camera') {
    const cam =
      smartState.security.cameras.find(
        (c) => c.id === device.entityId || (device.itemId && c.itemId === device.itemId)
      ) ?? smartState.security.cameras[0];
    if (!cam) return null;
    const nextOn = !cam.on;
    return {
      key,
      titleZh: cam.name,
      roomNameZh: findRoomName(compiled, cam.roomId),
      statusBadgeZh: cam.on ? '巡检扫描中' : '隐私休眠',
      active: cam.on,
      fxMode: 'auto',
      accentHex: '#22e5a8',
      assetId: 'smart_camera',
      fxKind: 'powered_rig',
      toggleActionLabelZh: cam.on ? '暂停巡检' : '开启巡检',
      canToggle: canToggleBase,
      descriptionZh: '近距离查看广角扇形 FOV 扫描光幕 · 双向同步主场景安防状态',
      togglePlan: {
        commands: [{ type: 'security.camera', id: cam.id, on: nextOn }],
        notification: {
          category: 'lock_door_window',
          entityId: cam.id,
          label: cam.name,
          actionText: nextOn ? `${cam.name}已开启扇形巡检扫描` : `${cam.name}已切至隐私休眠`,
          active: nextOn,
        },
      },
    };
  }

  if (device.kind === 'curtain') {
    const curtain =
      smartState.curtains.find(
        (c) => c.id === device.entityId || c.openingId === device.entityId
      ) ?? smartState.curtains[0];
    if (!curtain) return null;
    const isOpen = curtain.openPercent > 50;
    const nextOpenPct = isOpen ? 0 : 100;
    return {
      key,
      titleZh: curtain.name,
      roomNameZh: findRoomName(compiled, curtain.roomId),
      statusBadgeZh: isOpen ? `已拉开 ${Math.round(curtain.openPercent)}%` : '已静音合拢',
      active: isOpen,
      fxMode: 'auto',
      accentHex: '#f6d39c',
      assetId: 'curtain_motor',
      fxKind: 'powered_rig',
      toggleActionLabelZh: isOpen ? '静音合拢' : '平滑拉开',
      canToggle: canToggleBase,
      descriptionZh: '演绎静音导轨滑行微光点与帘幅开合 · 同步主场景窗帘姿态',
      togglePlan: {
        commands: [{ type: 'curtain', id: curtain.id, openPercent: nextOpenPct }],
        notification: {
          category: 'curtain',
          entityId: curtain.id,
          label: curtain.name,
          actionText: `${curtain.name}${nextOpenPct > 50 ? '已平滑拉开' : '已静音合拢'}`,
          active: nextOpenPct > 50,
        },
      },
      fxMeta: {
        openPercent: curtain.openPercent,
      },
    };
  }

  if (device.kind === 'garage_door') {
    const door =
      smartState.garageDoors.find(
        (d) => d.id === device.entityId || d.openingId === device.entityId
      ) ?? smartState.garageDoors[0];
    if (!door) return null;
    const isOpen = door.openPercent > 50;
    const nextOpenPct = isOpen ? 0 : 100;
    return {
      key,
      titleZh: door.name,
      roomNameZh: findRoomName(compiled, door.roomId),
      statusBadgeZh: isOpen ? `已升起 ${Math.round(door.openPercent)}%` : '已闭合锁定',
      active: isOpen,
      fxMode: 'auto',
      accentHex: '#22e5a8',
      assetId: 'garage_door',
      fxKind: 'garage_door',
      toggleActionLabelZh: isOpen ? '关闭车库门' : '升起车库门',
      canToggle: canToggleBase,
      descriptionZh: '分段式深钛电动卷帘门与激光泊车导引 · 同步主场景防夹互锁开合',
      togglePlan: {
        commands: [{ type: 'garage_door', id: door.id, openPercent: nextOpenPct }],
        notification: {
          category: 'garage_door',
          entityId: door.id,
          label: door.name,
          actionText: `${door.name}${nextOpenPct > 50 ? '已升起开启' : '已安全关闭'}`,
          active: nextOpenPct > 50,
        },
      },
      fxMeta: {
        openPercent: door.openPercent,
      },
    };
  }

  if (device.kind === 'ac_unit') {
    const ac =
      smartState.acs.find((a) => a.id === device.entityId || a.roomId === device.entityId) ??
      smartState.acs[0];
    if (!ac) return null;
    const nextOn = !ac.on;
    const modeZh = ac.mode === 'heat' ? '制热' : ac.mode === 'fan' ? '送风' : '制冷';
    return {
      key,
      titleZh: ac.name,
      roomNameZh: findRoomName(compiled, ac.roomId),
      statusBadgeZh: ac.on ? `${modeZh} ${ac.targetTemp}°C` : '已关闭',
      active: ac.on,
      fxMode: ac.mode === 'heat' ? 'heat' : 'cool',
      accentHex: ac.mode === 'heat' ? '#fb923c' : '#38d9ff',
      assetId: 'ac_wall_indoor',
      fxKind: 'powered_rig',
      toggleActionLabelZh: ac.on ? '关闭空调' : '开启送风',
      canToggle: canToggleBase,
      descriptionZh: '实时呈现冷暖温控气流微丝与顺流星尘 · 同步主场景出风状态',
      togglePlan: {
        commands: [{ type: 'ac', id: ac.id, on: nextOn }],
        notification: {
          category: 'ac',
          entityId: ac.id,
          label: ac.name,
          actionText: nextOn
            ? `${ac.name}已开启 · ${ac.mode === 'heat' ? '暖风气流' : '冷风气流'} ${ac.targetTemp}°C`
            : `${ac.name}已关闭`,
          active: nextOn,
        },
      },
    };
  }

  if (device.kind === 'floor_heating') {
    const zone =
      smartState.floorHeating.find(
        (f) => f.id === device.entityId || f.roomId === device.entityId
      ) ?? smartState.floorHeating[0];
    if (!zone) return null;
    const nextOn = !zone.on;
    return {
      key,
      titleZh: zone.name,
      roomNameZh: findRoomName(compiled, zone.roomId),
      statusBadgeZh: zone.on ? `采暖中 · 室温 ${zone.targetTemp}°C` : '已关闭',
      active: zone.on,
      fxMode: 'heat',
      accentHex: '#fb923c',
      assetId: 'floor_heating',
      fxKind: 'floor_heating',
      toggleActionLabelZh: zone.on ? '关闭地暖' : '开启地暖',
      canToggle: canToggleBase,
      descriptionZh: '透视水地暖盘管与柔和暖气升腾微流 · 双向同步分区地暖温控',
      togglePlan: {
        commands: [{ type: 'floor_heating', id: zone.id, on: nextOn }],
        notification: {
          category: 'ac',
          entityId: zone.id,
          label: zone.name,
          actionText: nextOn ? `${zone.name}已开启 · 暖流升腾中` : `${zone.name}已关闭`,
          active: nextOn,
        },
      },
    };
  }

  if (device.kind === 'light_strip') {
    const strip =
      smartState.lightStrips.find((s) => s.id === device.entityId) ?? smartState.lightStrips[0];
    if (!strip) return null;
    const nextOn = !strip.on;
    return {
      key,
      titleZh: strip.name,
      roomNameZh: findRoomName(compiled, strip.roomId),
      statusBadgeZh: strip.on ? `已点亮 · ${strip.kelvin}K` : '已关闭',
      active: strip.on,
      fxMode: strip.kelvin >= 4800 ? 'cool' : 'auto',
      accentHex: '#f6d39c',
      assetId: 'light_strip',
      fxKind: 'light_strip',
      toggleActionLabelZh: strip.on ? '关闭灯带' : '点亮灯带',
      canToggle: canToggleBase,
      descriptionZh: '纯净暗藏线性漫反射光感（零多余环）· 双向同步氛围灯带',
      togglePlan: {
        commands: [{ type: 'light_strip', id: strip.id, on: nextOn }],
        notification: {
          category: 'switch_panel',
          entityId: strip.id,
          label: strip.name,
          actionText: `${strip.name}${nextOn ? '已点亮' : '已关闭'}`,
          active: nextOn,
        },
      },
      fxMeta: {
        kelvin: strip.kelvin,
      },
    };
  }

  if (device.kind === 'no_main_light') {
    const matchedLights = smartState.lights.filter(
      (l) => l.roomId === device.entityId || l.id === device.entityId
    );
    const first = matchedLights[0] ?? smartState.lights[0];
    if (!first) return null;
    const active = matchedLights.length > 0 ? matchedLights.some((l) => l.on) : first.on;
    const nextOn = !active;
    const targets = matchedLights.length > 0 ? matchedLights : [first];
    return {
      key,
      titleZh: first.name,
      roomNameZh: findRoomName(compiled, first.roomId),
      statusBadgeZh: active ? `已点亮 · ${first.kelvin}K` : '已关闭',
      active,
      fxMode: first.kelvin >= 4800 ? 'cool' : 'auto',
      accentHex: '#f6d39c',
      assetId: 'spotlight_fixture',
      fxKind: 'powered_rig',
      toggleActionLabelZh: active ? '关闭灯光' : '点亮灯光',
      canToggle: canToggleBase,
      descriptionZh: '防眩深杯射灯真实光色切换 · 同步控制所在空间无主灯组',
      togglePlan: {
        commands: targets.map((l) => ({
          type: 'light',
          id: l.id,
          on: nextOn,
          brightness: nextOn ? 84 : undefined,
        })),
        notification: {
          category: 'switch_panel',
          entityId: device.entityId,
          label: first.name,
          actionText: `${first.name}${nextOn ? '已点亮' : '已关闭'}`,
          active: nextOn,
        },
      },
      fxMeta: {
        kelvin: first.kelvin,
      },
    };
  }

  if (device.kind === 'contact') {
    const contact =
      smartState.security.contacts.find(
        (c) => c.id === device.entityId || c.openingId === device.entityId
      ) ?? smartState.security.contacts[0];
    if (!contact) return null;
    const nextOpen = !contact.open;
    return {
      key,
      titleZh: contact.name,
      roomNameZh: findRoomName(compiled, contact.roomId),
      statusBadgeZh: contact.open ? '已开启' : '闭合守护',
      active: contact.open,
      fxMode: 'auto',
      accentHex: '#22e5a8',
      assetId: 'sensor_contact',
      fxKind: 'powered_rig',
      toggleActionLabelZh: contact.open ? '关闭门窗' : '模拟开启',
      canToggle: canToggleBase,
      descriptionZh: '门窗磁实时感知开合态 · 双向同步主场景门窗联动',
      togglePlan: {
        commands: [{ type: 'security.contact', id: contact.id, open: nextOpen }],
        notification: {
          category: 'lock_door_window',
          entityId: contact.id,
          label: contact.name,
          actionText: `${contact.name}${nextOpen ? '已平滑开启' : '已关闭合拢'}`,
          active: nextOpen,
        },
      },
    };
  }

  if (device.kind === 'hazard') {
    const hazard =
      smartState.security.hazards.find((h) => h.id === device.entityId) ??
      smartState.security.hazards[0];
    if (!hazard) return null;
    const nextTriggered = !hazard.triggered;
    return {
      key,
      titleZh: hazard.name,
      roomNameZh: findRoomName(compiled, hazard.roomId),
      statusBadgeZh: hazard.triggered ? '告警触发中' : '安全守护中',
      active: hazard.triggered,
      fxMode: 'auto',
      accentHex: hazard.triggered ? '#fb7185' : '#22e5a8',
      assetId: hazard.kind === 'smoke' ? 'sensor_smoke' : 'sensor_water',
      fxKind: 'powered_rig',
      toggleActionLabelZh: hazard.triggered ? '解除告警' : '自检测试',
      canToggle: canToggleBase,
      descriptionZh: '环境安全传感器雷达自检 · 双向同步告警状态',
      togglePlan: {
        commands: [{ type: 'security.hazard', id: hazard.id, triggered: nextTriggered }],
        notification: {
          category: 'lock_door_window',
          entityId: hazard.id,
          label: hazard.name,
          actionText: nextTriggered ? `${hazard.name}已触发自检告警` : `${hazard.name}已恢复安全守护`,
          active: nextTriggered,
        },
      },
    };
  }

  return null;
}
