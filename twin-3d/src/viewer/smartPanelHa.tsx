import React from 'react';
import {
  AirVent,
  Blinds,
  Flame,
  Layers,
  Lightbulb,
  Lock,
  Menu,
  Minus,
  Plus,
  Shield,
  Sparkles,
  Thermometer,
  Tv,
  Unlock,
  Video,
  Warehouse,
  Wifi,
  Wind,
  Zap,
} from 'lucide-react';
import { clamp } from '../core/geometryUtils';
import {
  AC_MODE_META,
  AC_MODE_ORDER,
  ARM_MODE_OPTIONS,
  ARM_MODE_SHORT,
  cycleArmMode,
  formatLightDisplayName,
  getClosestKelvinPreset,
  handleCardKeyDown,
  KELVIN_PRESETS,
  QUICK_SCENES,
  SceneGlyph,
  stopEvent,
  STRIP_ZONE_SHORT,
  type SmartPanelViewModel,
} from './smartPanelShared';

/** ③ 真·Home Assistant 仪表盘（1:1 对标 ha-hd-1.jpg：HA 蓝顶栏 + 原生 Tile 卡 + 粗圆角内嵌滑条 + 迷你温度曲线卡） */
export const HomeAssistantAppView: React.FC<{ vm: SmartPanelViewModel }> = ({ vm }) => {
  const {
    smartState,
    activeTab,
    onChangeTab,
    roomMetricById,
    litTotalUnits,
    totalLightUnits,
    litStripsCount,
    allLightsOn,
    allLightsOff,
    activeFloorHeatingCount,
    allFloorHeatingOn,
    allCurtainsOpen,
    allCurtainsClosed,
    avgIndoorTempC,
    airPurifiers,
    wifiCoverageVisible,
    translucentMode,
    onSelectRoom,
    onApplyScene,
    onToggleLightStrip,
    onChangeLightStrip,
    onToggleAllLights,
    onToggleLight,
    onChangeLight,
    onChangeCurtain,
    onToggleAllCurtains,
    onToggleAc,
    onChangeAc,
    onToggleFloorHeating,
    onChangeFloorHeatingTemp,
    onToggleAllFloorHeating,
    onToggleAppliance,
    onToggleWifiCoverage,
    onToggleTranslucent,
    onToggleTv,
    onSetArmMode,
    onToggleLock,
    onToggleCamera,
    onChangeGarageDoor,
    onToggleEvCharger,
  } = vm;

  const primaryLight =
    smartState.lights.find((l) => l.on && l.roomId.includes('living')) ??
    smartState.lights.find((l) => l.on) ??
    smartState.lights[0] ??
    null;
  const primaryAc =
    smartState.acs.find((a) => a.on && a.roomId.includes('living')) ??
    smartState.acs.find((a) => a.on) ??
    smartState.acs[0] ??
    null;
  const primaryCurtain =
    smartState.curtains.find((c) => c.roomId.includes('living')) ?? smartState.curtains[0] ?? null;
  const primaryPurifier = airPurifiers[0] ?? null;
  const primaryLock = smartState.security.locks[0] ?? null;
  const anyFloorHeatOn = activeFloorHeatingCount > 0;
  const armMode = smartState.security.armMode;
  const hasExtraDevices =
    smartState.garageDoors.length > 0 || smartState.evChargers.length > 0 || smartState.tvs.length > 0;

  return (
    <div className="sh-ha-shell">
      {/* 顶部清爽 HA 蓝标题条 + 原生视图切换 */}
      <div className="sh-ha-appbar">
        <div className="sh-ha-appbar-left">
          <Menu size={14} aria-hidden="true" />
          <span className="sh-ha-appbar-title">Home Assistant</span>
        </div>
        <div className="sh-ha-appbar-tabs" role="tablist" aria-label="HA 仪表盘视图">
          {[
            { id: 'overview' as const, label: '概览' },
            { id: 'lighting' as const, label: '灯光' },
            { id: 'devices' as const, label: '设备' },
          ].map((t) => (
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
        {/* 原生 HA Badges 状态条 */}
        <div className="sh-ha-badges" data-slot="ha-chips-bar" role="group" aria-label="实体状态徽章">
          <button
            type="button"
            className="sh-ha-badge"
            onClick={() => onChangeTab('lighting')}
          >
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
          <button
            type="button"
            className="sh-ha-badge"
            onClick={() => onSetArmMode(cycleArmMode(armMode))}
          >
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

            {/* Section 1: 照明与窗帘（原生 HA Tile Card + 粗圆角 32px 滑条 + 白竖条手柄） */}
            <div className="sh-ha-section-title">照明与窗帘</div>

            {primaryLight && (
              <div
                role="button"
                tabIndex={0}
                aria-pressed={primaryLight.on}
                data-device-kind="light"
                className="sh-ha-tile"
                onClick={() => onToggleLight(primaryLight.id)}
                onKeyDown={(e) => handleCardKeyDown(e, () => onToggleLight(primaryLight.id))}
              >
                <div className="sh-ha-tile-head">
                  <span className={`sh-ha-circle ${primaryLight.on ? 'is-amber' : ''}`}>
                    <Lightbulb size={16} />
                  </span>
                  <div className="sh-ha-tile-meta">
                    <span className="sh-ha-tile-name">
                      {formatLightDisplayName(primaryLight, roomMetricById)}主灯
                    </span>
                    <span className="sh-ha-tile-sub">
                      {primaryLight.on
                        ? `${primaryLight.brightness}% · ${primaryLight.kelvin}K`
                        : '已关闭'}
                    </span>
                  </div>
                  <div
                    className="sh-ha-inline-actions"
                    onClick={stopEvent}
                    onPointerDown={stopEvent}
                    onKeyDown={stopEvent}
                  >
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
                  <div
                    className="sh-ha-thick-slider-wrap"
                    onClick={stopEvent}
                    onPointerDown={stopEvent}
                    onKeyDown={stopEvent}
                  >
                    <input
                      type="range"
                      className="sh-ha-thick-slider is-amber"
                      aria-label="主灯亮度"
                      min={10}
                      max={100}
                      value={primaryLight.brightness}
                      style={{ '--sh-pct': `${((primaryLight.brightness - 10) / 90) * 100}%` } as React.CSSProperties}
                      onChange={(e) => onChangeLight(primaryLight.id, { brightness: Number(e.target.value) })}
                    />
                  </div>
                )}
              </div>
            )}

            {primaryCurtain && (
              <div
                role="button"
                tabIndex={0}
                aria-pressed={primaryCurtain.openPercent > 0}
                data-device-kind="curtain"
                className="sh-ha-tile"
                onClick={() => onChangeCurtain(primaryCurtain.id, primaryCurtain.openPercent > 0 ? 0 : 100)}
                onKeyDown={(e) =>
                  handleCardKeyDown(e, () =>
                    onChangeCurtain(primaryCurtain.id, primaryCurtain.openPercent > 0 ? 0 : 100)
                  )
                }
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
                <div
                  className="sh-ha-thick-slider-wrap"
                  onClick={stopEvent}
                  onPointerDown={stopEvent}
                  onKeyDown={stopEvent}
                >
                  <input
                    type="range"
                    className="sh-ha-thick-slider is-purple"
                    aria-label={`${primaryCurtain.name}开度`}
                    min={0}
                    max={100}
                    step={5}
                    value={primaryCurtain.openPercent}
                    style={{ '--sh-pct': `${primaryCurtain.openPercent}%` } as React.CSSProperties}
                    onChange={(e) => onChangeCurtain(primaryCurtain.id, Number(e.target.value))}
                  />
                </div>
              </div>
            )}

            {/* Section 2: ⚡ 环境与能耗（迷你橙色曲线卡 + 空调 + 2 列原生实体 Tile） */}
            <div className="sh-ha-section-title">
              <Zap size={12} className="sh-ha-c-orange" aria-hidden="true" />
              <span>环境与能耗</span>
            </div>

            {/* 迷你橙色折线温度趋势卡 + 空调并排 */}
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
                <svg
                  className="sh-ha-sparkline"
                  viewBox="0 0 120 28"
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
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
                <div
                  role="button"
                  tabIndex={0}
                  aria-pressed={primaryAc.on}
                  data-device-kind="ac"
                  className="sh-ha-tile sh-ha-ac-mini"
                  onClick={() => onToggleAc(primaryAc.id)}
                  onKeyDown={(e) => handleCardKeyDown(e, () => onToggleAc(primaryAc.id))}
                >
                  <div className="sh-ha-tile-head">
                    <span className={`sh-ha-circle is-sm ${primaryAc.on ? (primaryAc.mode === 'heat' ? 'is-orange' : 'is-blue') : ''}`}>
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
                    <div className="sh-ha-stepper" onClick={stopEvent} onPointerDown={stopEvent} onKeyDown={stopEvent}>
                      <button
                        type="button"
                        className="sh-ha-step-btn"
                        disabled={primaryAc.targetTemp <= 16}
                        aria-label="降低温度"
                        onClick={() => onChangeAc(primaryAc.id, { targetTemp: clamp(primaryAc.targetTemp - 1, 16, 30) })}
                      >
                        <Minus size={11} />
                      </button>
                      <span className="sh-ha-temp-val">{primaryAc.targetTemp}°</span>
                      <button
                        type="button"
                        className="sh-ha-step-btn"
                        disabled={primaryAc.targetTemp >= 30}
                        aria-label="升高温度"
                        onClick={() => onChangeAc(primaryAc.id, { targetTemp: clamp(primaryAc.targetTemp + 1, 16, 30) })}
                      >
                        <Plus size={11} />
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="sh-ha-grid-2">
              {smartState.floorHeating.length > 0 && (
                <div
                  role="button"
                  tabIndex={0}
                  aria-pressed={anyFloorHeatOn}
                  data-device-kind="floor-heating"
                  className="sh-ha-tile sh-ha-tile-compact"
                  onClick={() => onToggleAllFloorHeating(!anyFloorHeatOn)}
                  onKeyDown={(e) => handleCardKeyDown(e, () => onToggleAllFloorHeating(!anyFloorHeatOn))}
                >
                  <span className={`sh-ha-circle is-sm ${anyFloorHeatOn ? 'is-orange' : ''}`}>
                    <Flame size={14} />
                  </span>
                  <div className="sh-ha-tile-meta">
                    <span className="sh-ha-tile-name">水地暖</span>
                    <span className="sh-ha-tile-sub">{anyFloorHeatOn ? '采暖中' : 'Off'}</span>
                  </div>
                </div>
              )}

              {primaryPurifier && onToggleAppliance && (
                <div
                  role="button"
                  tabIndex={0}
                  aria-pressed={primaryPurifier.on}
                  data-device-kind="air-purifier"
                  className="sh-ha-tile sh-ha-tile-compact"
                  onClick={() => onToggleAppliance(primaryPurifier.id)}
                  onKeyDown={(e) => handleCardKeyDown(e, () => onToggleAppliance(primaryPurifier.id))}
                >
                  <span className={`sh-ha-circle is-sm ${primaryPurifier.on ? 'is-green' : ''}`}>
                    <Wind size={14} />
                  </span>
                  <div className="sh-ha-tile-meta">
                    <span className="sh-ha-tile-name">新风净化</span>
                    <span className="sh-ha-tile-sub">
                      {primaryPurifier.on ? `PM ${primaryPurifier.pm25 ?? 12}` : 'Off'}
                    </span>
                  </div>
                </div>
              )}

              {onToggleTranslucent && (
                <div
                  role="button"
                  tabIndex={0}
                  aria-pressed={translucentMode}
                  data-device-kind="wall-translucent"
                  className="sh-ha-tile sh-ha-tile-compact"
                  onClick={onToggleTranslucent}
                  onKeyDown={(e) => handleCardKeyDown(e, onToggleTranslucent)}
                >
                  <span className={`sh-ha-circle is-sm ${translucentMode ? 'is-purple' : ''}`}>
                    <Layers size={14} />
                  </span>
                  <div className="sh-ha-tile-meta">
                    <span className="sh-ha-tile-name">透视墙</span>
                    <span className="sh-ha-tile-sub">{translucentMode ? 'Glass' : 'Solid'}</span>
                  </div>
                </div>
              )}

              {primaryLock && (
                <div
                  role="button"
                  tabIndex={0}
                  aria-pressed={primaryLock.locked}
                  data-device-kind="lock"
                  className="sh-ha-tile sh-ha-tile-compact"
                  onClick={() => onToggleLock(primaryLock.id)}
                  onKeyDown={(e) => handleCardKeyDown(e, () => onToggleLock(primaryLock.id))}
                >
                  <span className={`sh-ha-circle is-sm ${primaryLock.locked ? 'is-green' : 'is-amber'}`}>
                    {primaryLock.locked ? <Lock size={14} /> : <Unlock size={14} />}
                  </span>
                  <div className="sh-ha-tile-meta">
                    <span className="sh-ha-tile-name">{primaryLock.name}</span>
                    <span className="sh-ha-tile-sub">{primaryLock.locked ? 'Locked' : 'Unlocked'}</span>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'lighting' && (
          <div className="sh-ha-body" data-panel-tab="lighting">
            <div className="sh-ha-sec-bar">
              <span className="sh-ha-section-title">
                照明实体 · {litTotalUnits}/{totalLightUnits}
              </span>
              <div className="sh-ha-inline-actions">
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

            {smartState.lights.map((light) => {
              const name = formatLightDisplayName(light, roomMetricById);
              return (
                <div
                  key={light.id}
                  role="button"
                  tabIndex={0}
                  aria-pressed={light.on}
                  data-device-kind="light"
                  className="sh-ha-tile"
                  onClick={() => onToggleLight(light.id)}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    onSelectRoom(light.roomId);
                  }}
                  onKeyDown={(e) => handleCardKeyDown(e, () => onToggleLight(light.id))}
                >
                  <div className="sh-ha-tile-head">
                    <span className={`sh-ha-circle ${light.on ? 'is-amber' : ''}`}>
                      <Lightbulb size={15} />
                    </span>
                    <div className="sh-ha-tile-meta">
                      <span className="sh-ha-tile-name">{name}</span>
                      <span className="sh-ha-tile-sub">
                        {light.on ? `${light.brightness}% · ${light.kelvin}K` : 'Off'}
                      </span>
                    </div>
                    {light.on && (
                      <div className="sh-ha-inline-actions" onClick={stopEvent} onPointerDown={stopEvent} onKeyDown={stopEvent}>
                        {KELVIN_PRESETS.map((p) => (
                          <button
                            key={p.kelvin}
                            type="button"
                            aria-label={`${p.label} ${p.kelvin}K`}
                            aria-pressed={getClosestKelvinPreset(light.kelvin) === p.kelvin}
                            className={`sh-ha-txt-btn ${getClosestKelvinPreset(light.kelvin) === p.kelvin ? 'is-active' : ''}`}
                            onClick={() => onChangeLight(light.id, { kelvin: p.kelvin })}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                  {light.on && (
                    <div className="sh-ha-thick-slider-wrap" onClick={stopEvent} onPointerDown={stopEvent} onKeyDown={stopEvent}>
                      <input
                        type="range"
                        className="sh-ha-thick-slider is-amber"
                        aria-label={`${name}亮度`}
                        min={10}
                        max={100}
                        value={light.brightness}
                        style={{ '--sh-pct': `${((light.brightness - 10) / 90) * 100}%` } as React.CSSProperties}
                        onChange={(e) => onChangeLight(light.id, { brightness: Number(e.target.value) })}
                      />
                    </div>
                  )}
                </div>
              );
            })}

            {smartState.lightStrips.length > 0 && (
              <>
                <div className="sh-ha-section-title">
                  氛围灯带 · {litStripsCount}/{smartState.lightStrips.length}
                </div>
                {smartState.lightStrips.map((strip) => {
                  const label = strip.eeveePointId ? strip.name : (STRIP_ZONE_SHORT[strip.zone] ?? '展柜灯带');
                  return (
                    <div
                      key={strip.id}
                      role="button"
                      tabIndex={0}
                      aria-pressed={strip.on}
                      data-device-kind="light-strip"
                      className="sh-ha-tile"
                      onClick={() => onToggleLightStrip(strip.id)}
                      onKeyDown={(e) => handleCardKeyDown(e, () => onToggleLightStrip(strip.id))}
                    >
                      <div className="sh-ha-tile-head">
                        <span className={`sh-ha-circle ${strip.on ? 'is-amber' : ''}`}>
                          <Sparkles size={15} />
                        </span>
                        <div className="sh-ha-tile-meta">
                          <span className="sh-ha-tile-name">{label}</span>
                          <span className="sh-ha-tile-sub">{strip.on ? `${strip.brightness}%` : 'Off'}</span>
                        </div>
                      </div>
                      {strip.on && (
                        <div className="sh-ha-thick-slider-wrap" onClick={stopEvent} onPointerDown={stopEvent} onKeyDown={stopEvent}>
                          <input
                            type="range"
                            className="sh-ha-thick-slider is-amber"
                            aria-label={`${label}亮度`}
                            min={10}
                            max={100}
                            value={strip.brightness}
                            style={{ '--sh-pct': `${((strip.brightness - 10) / 90) * 100}%` } as React.CSSProperties}
                            onChange={(e) => onChangeLightStrip(strip.id, { brightness: Number(e.target.value) })}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </>
            )}
          </div>
        )}

        {activeTab === 'devices' && (
          <div className="sh-ha-body" data-panel-tab="devices">
            {smartState.acs.length > 0 && (
              <>
                <div className="sh-ha-section-title">Climate · 空调</div>
                {smartState.acs.map((ac) => (
                  <div
                    key={ac.id}
                    role="button"
                    tabIndex={0}
                    aria-pressed={ac.on}
                    data-device-kind="ac"
                    className="sh-ha-tile"
                    onClick={() => onToggleAc(ac.id)}
                    onKeyDown={(e) => handleCardKeyDown(e, () => onToggleAc(ac.id))}
                  >
                    <div className="sh-ha-tile-head">
                      <span className={`sh-ha-circle ${ac.on ? (ac.mode === 'heat' ? 'is-orange' : 'is-blue') : ''}`}>
                        <AirVent size={15} />
                      </span>
                      <div className="sh-ha-tile-meta">
                        <span className="sh-ha-tile-name">{ac.name}</span>
                        <span className="sh-ha-tile-sub">
                          {ac.on ? `${AC_MODE_META[ac.mode].label} · ${ac.targetTemp}°C` : 'Off'}
                        </span>
                      </div>
                      {ac.on && (
                        <div className="sh-ha-stepper" onClick={stopEvent} onPointerDown={stopEvent} onKeyDown={stopEvent}>
                          <button
                            type="button"
                            className="sh-ha-step-btn"
                            disabled={ac.targetTemp <= 16}
                            aria-label="降低温度"
                            onClick={() => onChangeAc(ac.id, { targetTemp: clamp(ac.targetTemp - 1, 16, 30) })}
                          >
                            <Minus size={11} />
                          </button>
                          <span className="sh-ha-temp-val">{ac.targetTemp}°</span>
                          <button
                            type="button"
                            className="sh-ha-step-btn"
                            disabled={ac.targetTemp >= 30}
                            aria-label="升高温度"
                            onClick={() => onChangeAc(ac.id, { targetTemp: clamp(ac.targetTemp + 1, 16, 30) })}
                          >
                            <Plus size={11} />
                          </button>
                        </div>
                      )}
                    </div>
                    {ac.on && (
                      <div className="sh-ha-mode-bar" onClick={stopEvent} onPointerDown={stopEvent} onKeyDown={stopEvent}>
                        {AC_MODE_ORDER.map((mode) => (
                          <button
                            key={mode}
                            type="button"
                            aria-pressed={ac.mode === mode}
                            className={`sh-ha-mode-btn ${ac.mode === mode ? 'active' : ''}`}
                            onClick={() => onChangeAc(ac.id, { mode })}
                          >
                            {AC_MODE_META[mode].label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </>
            )}

            {smartState.floorHeating.length > 0 && (
              <>
                <div className="sh-ha-sec-bar">
                  <span className="sh-ha-section-title">Heating · 水地暖</span>
                  <div className="sh-ha-inline-actions">
                    <button
                      type="button"
                      className={`sh-ha-txt-btn ${allFloorHeatingOn ? 'is-active' : ''}`}
                      onClick={() => onToggleAllFloorHeating(true)}
                    >
                      全开
                    </button>
                    <button
                      type="button"
                      className={`sh-ha-txt-btn ${activeFloorHeatingCount === 0 ? 'is-active' : ''}`}
                      onClick={() => onToggleAllFloorHeating(false)}
                    >
                      全关
                    </button>
                  </div>
                </div>
                {smartState.floorHeating.map((fh) => (
                  <div
                    key={fh.id}
                    role="button"
                    tabIndex={0}
                    aria-pressed={fh.on}
                    data-device-kind="floor-heating"
                    className="sh-ha-tile"
                    onClick={() => onToggleFloorHeating(fh.id)}
                    onKeyDown={(e) => handleCardKeyDown(e, () => onToggleFloorHeating(fh.id))}
                  >
                    <div className="sh-ha-tile-head">
                      <span className={`sh-ha-circle ${fh.on ? 'is-orange' : ''}`}>
                        <Flame size={15} />
                      </span>
                      <div className="sh-ha-tile-meta">
                        <span className="sh-ha-tile-name">{fh.name}</span>
                        <span className="sh-ha-tile-sub">{fh.on ? `${fh.targetTemp}°C` : 'Off'}</span>
                      </div>
                      {fh.on && (
                        <div className="sh-ha-stepper" onClick={stopEvent} onPointerDown={stopEvent} onKeyDown={stopEvent}>
                          <button
                            type="button"
                            className="sh-ha-step-btn"
                            disabled={fh.targetTemp <= 16}
                            aria-label={`降低${fh.name}温度`}
                            onClick={() => onChangeFloorHeatingTemp(fh.id, fh.targetTemp - 1)}
                          >
                            <Minus size={11} />
                          </button>
                          <span className="sh-ha-temp-val">{fh.targetTemp}°</span>
                          <button
                            type="button"
                            className="sh-ha-step-btn"
                            disabled={fh.targetTemp >= 30}
                            aria-label={`升高${fh.name}温度`}
                            onClick={() => onChangeFloorHeatingTemp(fh.id, fh.targetTemp + 1)}
                          >
                            <Plus size={11} />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </>
            )}

            {smartState.curtains.length > 0 && (
              <>
                <div className="sh-ha-sec-bar">
                  <span className="sh-ha-section-title">Cover · 窗帘</span>
                  <div className="sh-ha-inline-actions">
                    <button
                      type="button"
                      className={`sh-ha-txt-btn ${allCurtainsOpen ? 'is-active' : ''}`}
                      onClick={() => onToggleAllCurtains(100)}
                    >
                      全开
                    </button>
                    <button
                      type="button"
                      className={`sh-ha-txt-btn ${allCurtainsClosed ? 'is-active' : ''}`}
                      onClick={() => onToggleAllCurtains(0)}
                    >
                      全关
                    </button>
                  </div>
                </div>
                {smartState.curtains.map((curtain) => {
                  const isOpen = curtain.openPercent > 0;
                  return (
                    <div
                      key={curtain.id}
                      role="button"
                      tabIndex={0}
                      aria-pressed={isOpen}
                      data-device-kind="curtain"
                      className="sh-ha-tile"
                      onClick={() => onChangeCurtain(curtain.id, isOpen ? 0 : 100)}
                      onKeyDown={(e) => handleCardKeyDown(e, () => onChangeCurtain(curtain.id, isOpen ? 0 : 100))}
                    >
                      <div className="sh-ha-tile-head">
                        <span className={`sh-ha-circle ${isOpen ? 'is-purple' : ''}`}>
                          <Blinds size={15} />
                        </span>
                        <div className="sh-ha-tile-meta">
                          <span className="sh-ha-tile-name">{curtain.name}</span>
                          <span className="sh-ha-tile-sub">{isOpen ? `Open · ${curtain.openPercent}%` : 'Closed'}</span>
                        </div>
                      </div>
                      <div className="sh-ha-thick-slider-wrap" onClick={stopEvent} onPointerDown={stopEvent} onKeyDown={stopEvent}>
                        <input
                          type="range"
                          className="sh-ha-thick-slider is-purple"
                          aria-label={`${curtain.name}开度`}
                          min={0}
                          max={100}
                          step={5}
                          value={curtain.openPercent}
                          style={{ '--sh-pct': `${curtain.openPercent}%` } as React.CSSProperties}
                          onChange={(e) => onChangeCurtain(curtain.id, Number(e.target.value))}
                        />
                      </div>
                    </div>
                  );
                })}
              </>
            )}

            <div className="sh-ha-sec-bar">
              <span className="sh-ha-section-title">Security · 安防</span>
              <div className="sh-ha-inline-actions" role="group" aria-label="布防模式">
                {ARM_MODE_OPTIONS.map((opt) => (
                  <button
                    key={opt.mode}
                    type="button"
                    aria-pressed={armMode === opt.mode}
                    className={`sh-ha-txt-btn ${armMode === opt.mode ? 'is-active' : ''}`}
                    onClick={() => onSetArmMode(opt.mode)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="sh-ha-grid-2">
              {smartState.security.locks.map((lock) => (
                <div
                  key={lock.id}
                  role="button"
                  tabIndex={0}
                  aria-pressed={lock.locked}
                  data-device-kind="lock"
                  className="sh-ha-tile sh-ha-tile-compact"
                  onClick={() => onToggleLock(lock.id)}
                  onKeyDown={(e) => handleCardKeyDown(e, () => onToggleLock(lock.id))}
                >
                  <span className={`sh-ha-circle is-sm ${lock.locked ? 'is-green' : 'is-amber'}`}>
                    {lock.locked ? <Lock size={14} /> : <Unlock size={14} />}
                  </span>
                  <div className="sh-ha-tile-meta">
                    <span className="sh-ha-tile-name">{lock.name}</span>
                    <span className="sh-ha-tile-sub">{lock.locked ? 'Locked' : 'Unlocked'}</span>
                  </div>
                </div>
              ))}
              {smartState.security.cameras.map((cam) => (
                <div
                  key={cam.id}
                  role="button"
                  tabIndex={0}
                  aria-pressed={cam.on}
                  data-device-kind="camera"
                  className="sh-ha-tile sh-ha-tile-compact"
                  onClick={() => onToggleCamera(cam.id)}
                  onKeyDown={(e) => handleCardKeyDown(e, () => onToggleCamera(cam.id))}
                >
                  <span className={`sh-ha-circle is-sm ${cam.on ? 'is-blue' : ''}`}>
                    <Video size={14} />
                  </span>
                  <div className="sh-ha-tile-meta">
                    <span className="sh-ha-tile-name">{cam.name}</span>
                    <span className="sh-ha-tile-sub">{cam.on ? 'Recording' : 'Idle'}</span>
                  </div>
                </div>
              ))}
            </div>

            {hasExtraDevices && (
              <>
                <div className="sh-ha-section-title">Entities · 设施</div>
                <div className="sh-ha-grid-2">
                  {smartState.garageDoors.map((gd) => {
                    const isOpen = gd.openPercent > 50;
                    return (
                      <div
                        key={gd.id}
                        role="button"
                        tabIndex={0}
                        aria-pressed={isOpen}
                        data-device-kind="garage-door"
                        className="sh-ha-tile sh-ha-tile-compact"
                        onClick={() => onChangeGarageDoor?.(gd.id, isOpen ? 0 : 100)}
                        onKeyDown={(e) => handleCardKeyDown(e, () => onChangeGarageDoor?.(gd.id, isOpen ? 0 : 100))}
                      >
                        <span className={`sh-ha-circle is-sm ${isOpen ? 'is-purple' : ''}`}>
                          <Warehouse size={14} />
                        </span>
                        <div className="sh-ha-tile-meta">
                          <span className="sh-ha-tile-name">{gd.name || '车库门'}</span>
                          <span className="sh-ha-tile-sub">{isOpen ? 'Open' : 'Closed'}</span>
                        </div>
                      </div>
                    );
                  })}
                  {smartState.evChargers.map((ch) => (
                    <div
                      key={ch.id}
                      role="button"
                      tabIndex={0}
                      aria-pressed={ch.charging}
                      data-device-kind="ev-charger"
                      className="sh-ha-tile sh-ha-tile-compact"
                      onClick={() => onToggleEvCharger?.(ch.id, ch.ratedKw || 11)}
                      onKeyDown={(e) => handleCardKeyDown(e, () => onToggleEvCharger?.(ch.id, ch.ratedKw || 11))}
                    >
                      <span className={`sh-ha-circle is-sm ${ch.charging ? 'is-green' : ''}`}>
                        <Zap size={14} />
                      </span>
                      <div className="sh-ha-tile-meta">
                        <span className="sh-ha-tile-name">{ch.name || '充电桩'}</span>
                        <span className="sh-ha-tile-sub">
                          {ch.charging ? `${ch.powerKw || ch.ratedKw || 11}kW` : `${ch.socPct}%`}
                        </span>
                      </div>
                    </div>
                  ))}
                  {smartState.tvs.map((tv) => (
                    <div
                      key={tv.id}
                      role="button"
                      tabIndex={0}
                      aria-pressed={tv.on}
                      data-device-kind="tv"
                      className="sh-ha-tile sh-ha-tile-compact"
                      onClick={() => onToggleTv(tv.id)}
                      onKeyDown={(e) => handleCardKeyDown(e, () => onToggleTv(tv.id))}
                    >
                      <span className={`sh-ha-circle is-sm ${tv.on ? 'is-amber' : ''}`}>
                        <Tv size={14} />
                      </span>
                      <div className="sh-ha-tile-meta">
                        <span className="sh-ha-tile-name">{tv.name}</span>
                        <span className="sh-ha-tile-sub">{tv.on ? 'On' : 'Standby'}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
