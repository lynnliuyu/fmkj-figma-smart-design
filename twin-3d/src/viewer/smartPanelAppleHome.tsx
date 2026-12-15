import React from 'react';
import {
  Blinds,
  ChevronRight,
  Film,
  Flame,
  Home,
  Layers,
  Lightbulb,
  Lock,
  LogOut,
  Moon,
  Shield,
  SlidersHorizontal,
  Snowflake,
  Sun,
  Unlock,
  Wifi,
  Wind,
} from 'lucide-react';
import {
  AC_MODE_META,
  ARM_MODE_SHORT,
  cycleArmMode,
  deriveEcoSummary,
  EcoDevicesTab,
  EcoLightingTab,
  EcoTempStepper,
  EcoTile,
  type SmartPanelViewModel,
} from './smartPanelShared';

const AH_SCENES = [
  { id: 'home' as const, label: '归家欢迎', icon: Home, primary: true },
  { id: 'bright' as const, label: '亲友会客', icon: Sun, primary: true },
  { id: 'cinema' as const, label: '家庭影院', icon: Film, primary: false },
  { id: 'night' as const, label: '柔和起夜', icon: Moon, primary: false },
  { id: 'away' as const, label: '离家布防', icon: LogOut, primary: false },
];

const AH_TABS = [
  { id: 'overview' as const, label: '家庭', icon: Home },
  { id: 'lighting' as const, label: '灯光', icon: Lightbulb },
  { id: 'devices' as const, label: '设备', icon: SlidersHorizontal },
];

/** ② 真·Apple Home（1:1 对标 apple_us_homeapp Bento 大小混排瓦片 + 磨砂底栏） */
export const AppleHomeAppView: React.FC<{ vm: SmartPanelViewModel }> = ({ vm }) => {
  const {
    smartState,
    activeTab,
    onChangeTab,
    litTotalUnits,
    avgIndoorTempC,
    wifiCoverageVisible,
    translucentMode,
    onApplyScene,
    onToggleAllLights,
    onToggleAllCurtains,
    onToggleAc,
    onChangeAc,
    onToggleAllFloorHeating,
    onToggleAppliance,
    onToggleWifiCoverage,
    onToggleTranslucent,
    onSetArmMode,
    onToggleLock,
  } = vm;
  const {
    primaryAc,
    primaryCurtain,
    primaryPurifier,
    primaryLock,
    anyLightOn,
    anyCurtainOpen,
    anyFloorHeatOn,
    avgBrightness,
    armMode,
  } = deriveEcoSummary(vm);

  const facilityTiles = [
    smartState.floorHeating.length > 0 && {
      kind: 'floor-heating',
      active: anyFloorHeatOn,
      orb: anyFloorHeatOn ? 'is-red' : 'is-off-red',
      icon: <Flame size={14} />,
      name: '水地暖',
      status: anyFloorHeatOn ? '采暖中' : '关闭',
      onToggle: () => onToggleAllFloorHeating(!anyFloorHeatOn),
    },
    primaryPurifier &&
      onToggleAppliance && {
        kind: 'air-purifier',
        active: primaryPurifier.on,
        orb: primaryPurifier.on ? 'is-cyan' : 'is-off-cyan',
        icon: <Wind size={14} />,
        name: '新风净化',
        status: primaryPurifier.on ? `PM ${primaryPurifier.pm25 ?? 12}` : '关闭',
        onToggle: () => onToggleAppliance(primaryPurifier.id),
      },
    onToggleTranslucent && {
      kind: 'wall-translucent',
      active: translucentMode,
      orb: translucentMode ? 'is-indigo' : 'is-off-blue',
      icon: <Layers size={14} />,
      name: '建筑墙体',
      status: translucentMode ? '玻璃墙' : '实体墙',
      onToggle: onToggleTranslucent,
    },
    primaryLock && {
      kind: 'lock',
      active: primaryLock.locked,
      orb: primaryLock.locked ? 'is-teal' : 'is-off-yellow',
      icon: primaryLock.locked ? <Lock size={14} /> : <Unlock size={14} />,
      name: primaryLock.name,
      status: primaryLock.locked ? '已反锁' : '未上锁',
      onToggle: () => onToggleLock(primaryLock.id),
    },
  ].filter(Boolean) as Array<{
    kind: string;
    active: boolean;
    orb: string;
    icon: React.ReactNode;
    name: string;
    status: string;
    onToggle: () => void;
  }>;

  return (
    <div className="sh-ah-shell">
      <div className="sh-tab-scroll sh-ah-scroll">
        <div className="sh-ah-header">
          <span className="sh-ah-brand">我的家</span>
          <span className="sh-ah-header-meta">{litTotalUnits > 0 ? `${litTotalUnits} 盏灯亮` : '静谧待机'}</span>
        </div>

        <div className="sh-ah-cat-strip" role="group" aria-label="家庭分类摘要">
          <button type="button" className="sh-ah-cat-pill" onClick={() => onChangeTab('devices')}>
            <Snowflake size={13} className="sh-ah-cat-ico is-ice" />
            <span className="sh-ah-cat-text">
              <strong>气候</strong>
              <small>{Math.round(avgIndoorTempC)}°</small>
            </span>
          </button>
          <button type="button" className="sh-ah-cat-pill" onClick={() => onChangeTab('lighting')}>
            <Lightbulb size={13} className="sh-ah-cat-ico is-yellow" />
            <span className="sh-ah-cat-text">
              <strong>灯光</strong>
              <small>{litTotalUnits} 盏开</small>
            </span>
          </button>
          <button type="button" className="sh-ah-cat-pill" onClick={() => onSetArmMode(cycleArmMode(armMode))}>
            <Shield size={13} className="sh-ah-cat-ico is-teal" />
            <span className="sh-ah-cat-text">
              <strong>安防</strong>
              <small>{ARM_MODE_SHORT[armMode]}</small>
            </span>
          </button>
          {onToggleWifiCoverage && (
            <button
              type="button"
              data-device-kind="wifi"
              aria-pressed={wifiCoverageVisible}
              className="sh-ah-cat-pill"
              onClick={onToggleWifiCoverage}
            >
              <Wifi size={13} className="sh-ah-cat-ico is-blue" />
              <span className="sh-ah-cat-text">
                <strong>网络</strong>
                <small>{wifiCoverageVisible ? 'Wi-Fi 7' : '已隐藏'}</small>
              </span>
            </button>
          )}
        </div>

        {activeTab === 'overview' && (
          <div className="sh-ah-body" data-panel-tab="overview">
            {onApplyScene && (
              <>
                <div className="sh-ah-sec-title">
                  <span>场景</span>
                  <ChevronRight size={14} aria-hidden="true" />
                </div>
                <div className="sh-ah-scene-grid" role="group" aria-label="家庭场景">
                  {AH_SCENES.map((sc) => {
                    const Icon = sc.icon;
                    const active = smartState.activeScene === sc.id;
                    return (
                      <button
                        key={sc.id}
                        type="button"
                        data-scene-id={sc.id}
                        aria-pressed={active}
                        className={`sh-ah-scene-bar ${sc.primary ? 'is-primary' : 'is-compact'} ${active ? 'is-active' : ''}`}
                        onClick={() => onApplyScene(sc.id)}
                      >
                        <Icon size={sc.primary ? 16 : 14} className={`sh-ah-scene-ico ${active ? 'is-warm' : ''}`} />
                        <span>{sc.label}</span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}

            <div className="sh-ah-sec-title">
              <span>客厅</span>
              <ChevronRight size={13} aria-hidden="true" />
            </div>

            <div className="sh-ah-bento">
              {primaryAc && (
                <EcoTile
                  pressed={primaryAc.on}
                  kind="ac"
                  className={`sh-ah-tile sh-ah-bento-big ${primaryAc.on ? 'is-active' : ''}`}
                  onToggle={() => onToggleAc(primaryAc.id)}
                >
                  <div className="sh-ah-big-top">
                    <span
                      className={`sh-ah-big-temp ${primaryAc.on ? (primaryAc.mode === 'heat' ? 'is-heat' : 'is-cool') : ''}`}
                    >
                      {primaryAc.targetTemp}°
                    </span>
                    {primaryAc.on && (
                      <EcoTempStepper
                        skin="applehome"
                        temp={primaryAc.targetTemp}
                        onStep={(targetTemp) => onChangeAc(primaryAc.id, { targetTemp })}
                      />
                    )}
                  </div>
                  <div className="sh-ah-tile-text">
                    <span className="sh-ah-tile-name">{primaryAc.name}</span>
                    <span className="sh-ah-tile-status">
                      {primaryAc.on ? `${AC_MODE_META[primaryAc.mode].label}至 ${primaryAc.targetTemp}°` : '已关闭'}
                    </span>
                  </div>
                </EcoTile>
              )}

              <EcoTile
                pressed={anyLightOn}
                kind="light"
                className={`sh-ah-tile sh-ah-tile-row ${anyLightOn ? 'is-active' : ''}`}
                onToggle={() => onToggleAllLights(!anyLightOn)}
              >
                <span className={`sh-ah-orb ${anyLightOn ? 'is-yellow' : 'is-off-yellow'}`}>
                  <Lightbulb size={15} />
                </span>
                <div className="sh-ah-tile-text">
                  <span className="sh-ah-tile-name">吸顶主灯</span>
                  <span className="sh-ah-tile-status">{anyLightOn ? `${avgBrightness}%` : '关闭'}</span>
                </div>
              </EcoTile>

              {primaryCurtain && (
                <EcoTile
                  pressed={anyCurtainOpen}
                  kind="curtain"
                  className={`sh-ah-tile sh-ah-tile-row ${anyCurtainOpen ? 'is-active' : ''}`}
                  onToggle={() => onToggleAllCurtains(anyCurtainOpen ? 0 : 100)}
                >
                  <span className={`sh-ah-orb ${anyCurtainOpen ? 'is-green' : 'is-off-green'}`}>
                    <Blinds size={15} />
                  </span>
                  <div className="sh-ah-tile-text">
                    <span className="sh-ah-tile-name">电动窗帘</span>
                    <span className="sh-ah-tile-status">
                      {anyCurtainOpen ? `开 ${primaryCurtain.openPercent}%` : '关闭'}
                    </span>
                  </div>
                </EcoTile>
              )}
            </div>

            <div className="sh-ah-grid-2">
              {facilityTiles.map((t) => (
                <EcoTile
                  key={t.kind}
                  pressed={t.active}
                  kind={t.kind}
                  className={`sh-ah-tile sh-ah-tile-row ${t.active ? 'is-active' : ''}`}
                  onToggle={t.onToggle}
                >
                  <span className={`sh-ah-orb ${t.orb}`}>{t.icon}</span>
                  <div className="sh-ah-tile-text">
                    <span className="sh-ah-tile-name">{t.name}</span>
                    <span className="sh-ah-tile-status">{t.status}</span>
                  </div>
                </EcoTile>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'lighting' && <EcoLightingTab skin="applehome" vm={vm} />}
        {activeTab === 'devices' && <EcoDevicesTab skin="applehome" vm={vm} />}
      </div>

      <nav className="sh-ah-tabbar" role="tablist" aria-label="苹果家庭底栏">
        {AH_TABS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              data-tab={item.id}
              aria-selected={active}
              className={`sh-ah-tabbar-btn ${active ? 'is-active' : ''}`}
              onClick={() => onChangeTab(item.id)}
            >
              <Icon size={15} />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
