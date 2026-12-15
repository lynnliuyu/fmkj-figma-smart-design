import React from 'react';
import {
  AirVent,
  Blinds,
  Flame,
  Layers,
  Lightbulb,
  Lock,
  Menu,
  Shield,
  Thermometer,
  Unlock,
  Wifi,
  Wind,
  Zap,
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
  formatLightDisplayName,
  HaThickSlider,
  QUICK_SCENES,
  SceneGlyph,
  STOP_EVENTS,
  type SmartPanelViewModel,
} from './smartPanelShared';

const HA_TABS = [
  { id: 'overview' as const, label: '概览' },
  { id: 'lighting' as const, label: '灯光' },
  { id: 'devices' as const, label: '设备' },
];

/** ③ 真·Home Assistant 仪表盘（HA 蓝顶栏 + 原生 Tile 卡 + 粗圆角内嵌滑条 + 迷你温度曲线卡） */
export const HomeAssistantAppView: React.FC<{ vm: SmartPanelViewModel }> = ({ vm }) => {
  const {
    smartState,
    activeTab,
    onChangeTab,
    roomMetricById,
    litTotalUnits,
    totalLightUnits,
    allLightsOn,
    allLightsOff,
    avgIndoorTempC,
    wifiCoverageVisible,
    translucentMode,
    onApplyScene,
    onToggleAllLights,
    onToggleLight,
    onChangeLight,
    onChangeCurtain,
    onToggleAc,
    onChangeAc,
    onToggleAllFloorHeating,
    onToggleAppliance,
    onToggleWifiCoverage,
    onToggleTranslucent,
    onSetArmMode,
    onToggleLock,
  } = vm;
  const { primaryLight, primaryAc, primaryCurtain, primaryPurifier, primaryLock, anyFloorHeatOn, armMode } =
    deriveEcoSummary(vm);

  const compactTiles = [
    smartState.floorHeating.length > 0 && {
      kind: 'floor-heating',
      pressed: anyFloorHeatOn,
      circle: anyFloorHeatOn ? 'is-orange' : '',
      icon: <Flame size={14} />,
      name: '水地暖',
      sub: anyFloorHeatOn ? '采暖中' : 'Off',
      onToggle: () => onToggleAllFloorHeating(!anyFloorHeatOn),
    },
    primaryPurifier &&
      onToggleAppliance && {
        kind: 'air-purifier',
        pressed: primaryPurifier.on,
        circle: primaryPurifier.on ? 'is-green' : '',
        icon: <Wind size={14} />,
        name: '新风净化',
        sub: primaryPurifier.on ? `PM ${primaryPurifier.pm25 ?? 12}` : 'Off',
        onToggle: () => onToggleAppliance(primaryPurifier.id),
      },
    onToggleTranslucent && {
      kind: 'wall-translucent',
      pressed: translucentMode,
      circle: translucentMode ? 'is-purple' : '',
      icon: <Layers size={14} />,
      name: '透视墙',
      sub: translucentMode ? 'Glass' : 'Solid',
      onToggle: onToggleTranslucent,
    },
    primaryLock && {
      kind: 'lock',
      pressed: primaryLock.locked,
      circle: primaryLock.locked ? 'is-green' : 'is-amber',
      icon: primaryLock.locked ? <Lock size={14} /> : <Unlock size={14} />,
      name: primaryLock.name,
      sub: primaryLock.locked ? 'Locked' : 'Unlocked',
      onToggle: () => onToggleLock(primaryLock.id),
    },
  ].filter(Boolean) as Array<{
    kind: string;
    pressed: boolean;
    circle: string;
    icon: React.ReactNode;
    name: string;
    sub: string;
    onToggle: () => void;
  }>;

  return (
    <div className="sh-ha-shell">
      <div className="sh-ha-appbar">
        <div className="sh-ha-appbar-left">
          <Menu size={14} aria-hidden="true" />
          <span className="sh-ha-appbar-title">Home Assistant</span>
        </div>
        <div className="sh-ha-appbar-tabs" role="tablist" aria-label="HA 仪表盘视图">
          {HA_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              data-tab={t.id}
              aria-selected={activeTab === t.id}
              className={`sh-ha-appbar-tab ${activeTab === t.id ? 'is-active' : ''}`}
              onClick={() => onChangeTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="sh-tab-scroll sh-ha-scroll">
        <div className="sh-ha-badges" data-slot="ha-chips-bar" role="group" aria-label="实体状态徽章">
          <button type="button" className="sh-ha-badge" onClick={() => onChangeTab('lighting')}>
            <Lightbulb size={11} className="sh-ha-c-amber" />
            <span>
              {litTotalUnits}/{totalLightUnits}
            </span>
          </button>
          <button type="button" className="sh-ha-badge" onClick={() => onChangeTab('devices')}>
            <Thermometer size={11} className="sh-ha-c-blue" />
            <span>{avgIndoorTempC.toFixed(1)}°C</span>
          </button>
          {onToggleWifiCoverage && (
            <button
              type="button"
              data-device-kind="wifi"
              aria-pressed={wifiCoverageVisible}
              className={`sh-ha-badge ${wifiCoverageVisible ? 'is-on' : ''}`}
              onClick={onToggleWifiCoverage}
            >
              <Wifi size={11} className={wifiCoverageVisible ? 'sh-ha-c-blue' : 'sh-ha-c-muted'} />
              <span>Wi-Fi</span>
            </button>
          )}
          <button type="button" className="sh-ha-badge" onClick={() => onSetArmMode(cycleArmMode(armMode))}>
            <Shield size={11} className={armMode === 'disarmed' ? 'sh-ha-c-muted' : 'sh-ha-c-green'} />
            <span>{ARM_MODE_SHORT[armMode]}</span>
          </button>
        </div>

        {activeTab === 'overview' && (
          <div className="sh-ha-body" data-panel-tab="overview">
            {onApplyScene && (
              <div className="sh-ha-scene-row" role="group" aria-label="场景实体">
                {QUICK_SCENES.map((sc) => {
                  const active = smartState.activeScene === sc.id;
                  return (
                    <button
                      key={sc.id}
                      type="button"
                      data-scene-id={sc.id}
                      aria-pressed={active}
                      className={`sh-ha-scene-btn ${active ? 'is-active' : ''}`}
                      onClick={() => onApplyScene(sc.id)}
                    >
                      <SceneGlyph id={sc.id} size={11} />
                      <span>{sc.label}</span>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="sh-ha-section-title">照明与窗帘</div>

            {primaryLight && (
              <EcoTile
                pressed={primaryLight.on}
                kind="light"
                className="sh-ha-tile"
                onToggle={() => onToggleLight(primaryLight.id)}
              >
                <div className="sh-ha-tile-head">
                  <span className={`sh-ha-circle ${primaryLight.on ? 'is-amber' : ''}`}>
                    <Lightbulb size={16} />
                  </span>
                  <div className="sh-ha-tile-meta">
                    <span className="sh-ha-tile-name">{formatLightDisplayName(primaryLight, roomMetricById)}主灯</span>
                    <span className="sh-ha-tile-sub">
                      {primaryLight.on ? `${primaryLight.brightness}% · ${primaryLight.kelvin}K` : '已关闭'}
                    </span>
                  </div>
                  <div className="sh-ha-inline-actions" {...STOP_EVENTS}>
                    <button
                      type="button"
                      className={`sh-ha-txt-btn ${allLightsOn ? 'is-active' : ''}`}
                      onClick={() => onToggleAllLights(true)}
                    >
                      全开
                    </button>
                    <button
                      type="button"
                      className={`sh-ha-txt-btn ${allLightsOff ? 'is-active' : ''}`}
                      onClick={() => onToggleAllLights(false)}
                    >
                      全关
                    </button>
                  </div>
                </div>
                {primaryLight.on && (
                  <HaThickSlider
                    color="is-amber"
                    label="主灯亮度"
                    min={10}
                    max={100}
                    value={primaryLight.brightness}
                    onChange={(brightness) => onChangeLight(primaryLight.id, { brightness })}
                  />
                )}
              </EcoTile>
            )}

            {primaryCurtain && (
              <EcoTile
                pressed={primaryCurtain.openPercent > 0}
                kind="curtain"
                className="sh-ha-tile"
                onToggle={() => onChangeCurtain(primaryCurtain.id, primaryCurtain.openPercent > 0 ? 0 : 100)}
              >
                <div className="sh-ha-tile-head">
                  <span className={`sh-ha-circle ${primaryCurtain.openPercent > 0 ? 'is-purple' : ''}`}>
                    <Blinds size={16} />
                  </span>
                  <div className="sh-ha-tile-meta">
                    <span className="sh-ha-tile-name">{primaryCurtain.name}</span>
                    <span className="sh-ha-tile-sub">
                      {primaryCurtain.openPercent > 0 ? `Open · ${primaryCurtain.openPercent}%` : 'Closed · 0%'}
                    </span>
                  </div>
                </div>
                <HaThickSlider
                  color="is-purple"
                  label={`${primaryCurtain.name}开度`}
                  min={0}
                  max={100}
                  step={5}
                  value={primaryCurtain.openPercent}
                  onChange={(v) => onChangeCurtain(primaryCurtain.id, v)}
                />
              </EcoTile>
            )}

            <div className="sh-ha-section-title">
              <Zap size={12} className="sh-ha-c-orange" aria-hidden="true" />
              <span>环境与能耗</span>
            </div>

            <div className="sh-ha-grid-2">
              <div className="sh-ha-tile sh-ha-spark-card" onClick={() => onChangeTab('devices')}>
                <div className="sh-ha-spark-head">
                  <span className="sh-ha-spark-label">室内温度</span>
                  <Thermometer size={12} className="sh-ha-c-blue" />
                </div>
                <div className="sh-ha-spark-val">
                  <strong>{avgIndoorTempC.toFixed(1)}</strong>
                  <small>°C</small>
                </div>
                <svg className="sh-ha-sparkline" viewBox="0 0 120 28" preserveAspectRatio="none" aria-hidden="true">
                  <path
                    d="M0 22 Q 14 14, 24 17 T 48 13 T 74 18 T 98 11 T 120 15 L 120 28 L 0 28 Z"
                    fill="currentColor"
                    opacity="0.14"
                  />
                  <path
                    d="M0 22 Q 14 14, 24 17 T 48 13 T 74 18 T 98 11 T 120 15"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                </svg>
              </div>

              {primaryAc && (
                <EcoTile
                  pressed={primaryAc.on}
                  kind="ac"
                  className="sh-ha-tile sh-ha-ac-mini"
                  onToggle={() => onToggleAc(primaryAc.id)}
                >
                  <div className="sh-ha-tile-head">
                    <span
                      className={`sh-ha-circle is-sm ${primaryAc.on ? (primaryAc.mode === 'heat' ? 'is-orange' : 'is-blue') : ''}`}
                    >
                      <AirVent size={14} />
                    </span>
                    <div className="sh-ha-tile-meta">
                      <span className="sh-ha-tile-name">{primaryAc.name.replace(/中央/, '')}</span>
                      <span className="sh-ha-tile-sub">
                        {primaryAc.on ? `${AC_MODE_META[primaryAc.mode].label} ${primaryAc.targetTemp}°` : 'Off'}
                      </span>
                    </div>
                  </div>
                  {primaryAc.on && (
                    <EcoTempStepper
                      skin="ha"
                      temp={primaryAc.targetTemp}
                      valText={`${primaryAc.targetTemp}°`}
                      onStep={(targetTemp) => onChangeAc(primaryAc.id, { targetTemp })}
                    />
                  )}
                </EcoTile>
              )}
            </div>

            <div className="sh-ha-grid-2">
              {compactTiles.map((t) => (
                <EcoTile
                  key={t.kind}
                  pressed={t.pressed}
                  kind={t.kind}
                  className="sh-ha-tile sh-ha-tile-compact"
                  onToggle={t.onToggle}
                >
                  <span className={`sh-ha-circle is-sm ${t.circle}`}>{t.icon}</span>
                  <div className="sh-ha-tile-meta">
                    <span className="sh-ha-tile-name">{t.name}</span>
                    <span className="sh-ha-tile-sub">{t.sub}</span>
                  </div>
                </EcoTile>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'lighting' && <EcoLightingTab skin="ha" vm={vm} />}
        {activeTab === 'devices' && <EcoDevicesTab skin="ha" vm={vm} />}
      </div>
    </div>
  );
};
