import React from 'react';
import {
  AirVent,
  Blinds,
  ChevronRight,
  Film,
  Flame,
  Home,
  Layers,
  Lightbulb,
  Lock,
  LogOut,
  Minus,
  Moon,
  Plus,
  Shield,
  SlidersHorizontal,
  Snowflake,
  Sparkles,
  Sun,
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
  handleCardKeyDown,
  LightFinetuneStrip,
  stopEvent,
  STRIP_ZONE_SHORT,
  type SmartPanelViewModel,
} from './smartPanelShared';

/** ② 真·Apple Home（1:1 对标 apple_us_homeapp_startframe & endframe Bento 大小混排瓦片 + 磨砂底栏） */
export const AppleHomeAppView: React.FC<{ vm: SmartPanelViewModel }> = ({ vm }) => {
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
    focusedLightId,
    focusedStripId,
    setFocusedLightId,
    setFocusedStripId,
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

  const primaryAc =
    smartState.acs.find((a) => a.on && a.roomId.includes('living')) ??
    smartState.acs.find((a) => a.on) ??
    smartState.acs[0] ??
    null;
  const primaryCurtain =
    smartState.curtains.find((c) => c.roomId.includes('living')) ?? smartState.curtains[0] ?? null;
  const primaryPurifier = airPurifiers[0] ?? null;
  const primaryLock = smartState.security.locks[0] ?? null;
  const anyLightOn = litTotalUnits > 0;
  const anyCurtainOpen = smartState.curtains.some((c) => c.openPercent > 0);
  const anyFloorHeatOn = activeFloorHeatingCount > 0;
  const avgBrightness = anyLightOn
    ? Math.round(
        smartState.lights.filter((l) => l.on).reduce((s, l) => s + l.brightness, 0) /
          Math.max(1, smartState.lights.filter((l) => l.on).length)
      )
    : 0;
  const armMode = smartState.security.armMode;
  const hasExtraDevices =
    smartState.garageDoors.length > 0 || smartState.evChargers.length > 0 || smartState.tvs.length > 0;

  return (
    <div className="sh-ah-shell">
      <div className="sh-tab-scroll sh-ah-scroll">
        {/* 顶行大白粗体：我的家 */}
        <div className="sh-ah-header">
          <span className="sh-ah-brand">我的家</span>
          <span className="sh-ah-header-meta">
            {litTotalUnits > 0 ? `${litTotalUnits} 盏灯亮` : '静谧待机'}
          </span>
        </div>

        {/* 顶部分类椭圆半透暗玻璃胶囊横排（气候 / 灯光 / 安防 / 网络） */}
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

          <button
            type="button"
            className="sh-ah-cat-pill"
            onClick={() => onSetArmMode(cycleArmMode(armMode))}
          >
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
            {/* 场景 > ：5 套全屋核心场景柔和圆角玻璃卡（上 2 下 3 均衡排布，手机全权控全屋） */}
            {onApplyScene && (
              <>
                <div className="sh-ah-sec-title">
                  <span>场景</span>
                  <ChevronRight size={14} aria-hidden="true" />
                </div>
                <div className="sh-ah-scene-grid" role="group" aria-label="家庭场景">
                  {[
                    { id: 'home' as const, label: '归家欢迎', icon: Home, primary: true },
                    { id: 'bright' as const, label: '亲友会客', icon: Sun, primary: true },
                    { id: 'cinema' as const, label: '家庭影院', icon: Film, primary: false },
                    { id: 'night' as const, label: '柔和起夜', icon: Moon, primary: false },
                    { id: 'away' as const, label: '离家布防', icon: LogOut, primary: false },
                  ].map((sc) => {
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

            {/* 客厅 > ：标志性 Apple Home Bento 大小混排瓦片（左 2×2 空调大温控 + 右上下两张 2×1 扁长条） */}
            <div className="sh-ah-sec-title">
              <span>客厅</span>
              <ChevronRight size={13} aria-hidden="true" />
            </div>

            <div className="sh-ah-bento">
              {primaryAc && (
                <div
                  role="button"
                  tabIndex={0}
                  aria-pressed={primaryAc.on}
                  data-device-kind="ac"
                  className={`sh-ah-tile sh-ah-bento-big ${primaryAc.on ? 'is-active' : ''}`}
                  onClick={() => onToggleAc(primaryAc.id)}
                  onKeyDown={(e) => handleCardKeyDown(e, () => onToggleAc(primaryAc.id))}
                >
                  <div className="sh-ah-big-top">
                    <span
                      className={`sh-ah-big-temp ${primaryAc.on ? (primaryAc.mode === 'heat' ? 'is-heat' : 'is-cool') : ''}`}
                    >
                      {primaryAc.targetTemp}°
                    </span>
                    {primaryAc.on && (
                      <div
                        className="sh-ah-mini-stepper"
                        onClick={stopEvent}
                        onPointerDown={stopEvent}
                        onKeyDown={stopEvent}
                      >
                        <button
                          type="button"
                          className="sh-ah-step-btn"
                          disabled={primaryAc.targetTemp <= 16}
                          aria-label="降低温度"
                          onClick={(e) => {
                            e.stopPropagation();
                            onChangeAc(primaryAc.id, { targetTemp: clamp(primaryAc.targetTemp - 1, 16, 30) });
                          }}
                        >
                          <Minus size={10} />
                        </button>
                        <button
                          type="button"
                          className="sh-ah-step-btn"
                          disabled={primaryAc.targetTemp >= 30}
                          aria-label="升高温度"
                          onClick={(e) => {
                            e.stopPropagation();
                            onChangeAc(primaryAc.id, { targetTemp: clamp(primaryAc.targetTemp + 1, 16, 30) });
                          }}
                        >
                          <Plus size={10} />
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="sh-ah-tile-text">
                    <span className="sh-ah-tile-name">{primaryAc.name}</span>
                    <span className="sh-ah-tile-status">
                      {primaryAc.on
                        ? `${AC_MODE_META[primaryAc.mode].label}至 ${primaryAc.targetTemp}°`
                        : '已关闭'}
                    </span>
                  </div>
                </div>
              )}

              {/* 右上 2×1 扁长条：吸顶主灯（亮黄 #FFD60A 实心圆标） */}
              <div
                role="button"
                tabIndex={0}
                aria-pressed={anyLightOn}
                data-device-kind="light"
                className={`sh-ah-tile sh-ah-tile-row ${anyLightOn ? 'is-active' : ''}`}
                onClick={() => onToggleAllLights(!anyLightOn)}
                onKeyDown={(e) => handleCardKeyDown(e, () => onToggleAllLights(!anyLightOn))}
              >
                <span className={`sh-ah-orb ${anyLightOn ? 'is-yellow' : 'is-off-yellow'}`}>
                  <Lightbulb size={15} />
                </span>
                <div className="sh-ah-tile-text">
                  <span className="sh-ah-tile-name">吸顶主灯</span>
                  <span className="sh-ah-tile-status">{anyLightOn ? `${avgBrightness}%` : '关闭'}</span>
                </div>
              </div>

              {/* 右下 2×1 扁长条：电动窗帘（青绿 #30D158 圆标） */}
              {primaryCurtain && (
                <div
                  role="button"
                  tabIndex={0}
                  aria-pressed={anyCurtainOpen}
                  data-device-kind="curtain"
                  className={`sh-ah-tile sh-ah-tile-row ${anyCurtainOpen ? 'is-active' : ''}`}
                  onClick={() => onToggleAllCurtains(anyCurtainOpen ? 0 : 100)}
                  onKeyDown={(e) => handleCardKeyDown(e, () => onToggleAllCurtains(anyCurtainOpen ? 0 : 100))}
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
                </div>
              )}
            </div>

            {/* 空间设施 2×1 瓦片组（关闭态半透暗玻璃 + 半透暗圆标内彩色小图标） */}
            <div className="sh-ah-grid-2">
              {smartState.floorHeating.length > 0 && (
                <div
                  role="button"
                  tabIndex={0}
                  aria-pressed={anyFloorHeatOn}
                  data-device-kind="floor-heating"
                  className={`sh-ah-tile sh-ah-tile-row ${anyFloorHeatOn ? 'is-active' : ''}`}
                  onClick={() => onToggleAllFloorHeating(!anyFloorHeatOn)}
                  onKeyDown={(e) => handleCardKeyDown(e, () => onToggleAllFloorHeating(!anyFloorHeatOn))}
                >
                  <span className={`sh-ah-orb ${anyFloorHeatOn ? 'is-red' : 'is-off-red'}`}>
                    <Flame size={14} />
                  </span>
                  <div className="sh-ah-tile-text">
                    <span className="sh-ah-tile-name">水地暖</span>
                    <span className="sh-ah-tile-status">{anyFloorHeatOn ? '采暖中' : '关闭'}</span>
                  </div>
                </div>
              )}

              {primaryPurifier && onToggleAppliance && (
                <div
                  role="button"
                  tabIndex={0}
                  aria-pressed={primaryPurifier.on}
                  data-device-kind="air-purifier"
                  className={`sh-ah-tile sh-ah-tile-row ${primaryPurifier.on ? 'is-active' : ''}`}
                  onClick={() => onToggleAppliance(primaryPurifier.id)}
                  onKeyDown={(e) => handleCardKeyDown(e, () => onToggleAppliance(primaryPurifier.id))}
                >
                  <span className={`sh-ah-orb ${primaryPurifier.on ? 'is-cyan' : 'is-off-cyan'}`}>
                    <Wind size={14} />
                  </span>
                  <div className="sh-ah-tile-text">
                    <span className="sh-ah-tile-name">新风净化</span>
                    <span className="sh-ah-tile-status">
                      {primaryPurifier.on ? `PM ${primaryPurifier.pm25 ?? 12}` : '关闭'}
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
                  className={`sh-ah-tile sh-ah-tile-row ${translucentMode ? 'is-active' : ''}`}
                  onClick={onToggleTranslucent}
                  onKeyDown={(e) => handleCardKeyDown(e, onToggleTranslucent)}
                >
                  <span className={`sh-ah-orb ${translucentMode ? 'is-indigo' : 'is-off-blue'}`}>
                    <Layers size={14} />
                  </span>
                  <div className="sh-ah-tile-text">
                    <span className="sh-ah-tile-name">建筑墙体</span>
                    <span className="sh-ah-tile-status">{translucentMode ? '玻璃墙' : '实体墙'}</span>
                  </div>
                </div>
              )}

              {primaryLock && (
                <div
                  role="button"
                  tabIndex={0}
                  aria-pressed={primaryLock.locked}
                  data-device-kind="lock"
                  className={`sh-ah-tile sh-ah-tile-row ${primaryLock.locked ? 'is-active' : ''}`}
                  onClick={() => onToggleLock(primaryLock.id)}
                  onKeyDown={(e) => handleCardKeyDown(e, () => onToggleLock(primaryLock.id))}
                >
                  <span className={`sh-ah-orb ${primaryLock.locked ? 'is-teal' : 'is-off-yellow'}`}>
                    {primaryLock.locked ? <Lock size={14} /> : <Unlock size={14} />}
                  </span>
                  <div className="sh-ah-tile-text">
                    <span className="sh-ah-tile-name">{primaryLock.name}</span>
                    <span className="sh-ah-tile-status">{primaryLock.locked ? '已反锁' : '未上锁'}</span>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'lighting' && (
          <div className="sh-ah-body" data-panel-tab="lighting">
            <div className="sh-ah-sec-bar">
              <span className="sh-ah-sec-title">
                照明 · {litTotalUnits}/{totalLightUnits}
              </span>
              <div className="sh-ah-inline-actions">
                <button
                  type="button"
                  className={`sh-ah-seg-pill ${allLightsOn ? 'active' : ''}`}
                  onClick={() => {
                    setFocusedLightId(null);
                    setFocusedStripId(null);
                    onToggleAllLights(true);
                  }}
                >
                  全开
                </button>
                <button
                  type="button"
                  className={`sh-ah-seg-pill ${allLightsOff ? 'active' : ''}`}
                  onClick={() => {
                    setFocusedLightId(null);
                    setFocusedStripId(null);
                    onToggleAllLights(false);
                  }}
                >
                  全关
                </button>
              </div>
            </div>

            <div className="sh-ah-grid-2">
              {smartState.lights.map((light) => {
                const name = formatLightDisplayName(light, roomMetricById);
                const isFocused = focusedLightId === light.id && light.on;
                const toggle = () => {
                  onToggleLight(light.id);
                  setFocusedStripId(null);
                  setFocusedLightId(light.on ? null : light.id);
                };
                return (
                  <div
                    key={light.id}
                    role="button"
                    tabIndex={0}
                    aria-pressed={light.on}
                    data-device-kind="light"
                    className={`sh-ah-tile sh-ah-tile-row ${light.on ? 'is-active' : ''}`}
                    onClick={toggle}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      onSelectRoom(light.roomId);
                    }}
                    onKeyDown={(e) => handleCardKeyDown(e, toggle)}
                  >
                    <span className={`sh-ah-orb ${light.on ? 'is-yellow' : 'is-off-yellow'}`}>
                      <Lightbulb size={14} />
                    </span>
                    <div className="sh-ah-tile-text">
                      <span className="sh-ah-tile-name">{name}</span>
                      <span className="sh-ah-tile-status">{light.on ? `${light.brightness}%` : '关闭'}</span>
                    </div>
                    {light.on && (
                      <button
                        type="button"
                        className={`sh-ah-tune-btn ${isFocused ? 'is-active' : ''}`}
                        aria-label={`调光${name}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setFocusedStripId(null);
                          setFocusedLightId(isFocused ? null : light.id);
                        }}
                        onPointerDown={stopEvent}
                        onKeyDown={stopEvent}
                      >
                        <SlidersHorizontal size={10} />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {focusedLightId && (() => {
              const target = smartState.lights.find((l) => l.id === focusedLightId && l.on);
              if (!target) return null;
              return (
                <LightFinetuneStrip
                  name={formatLightDisplayName(target, roomMetricById)}
                  kelvinGroupLabel="快捷色温"
                  brightness={target.brightness}
                  kelvin={target.kelvin}
                  onChange={(patch) => onChangeLight(target.id, patch)}
                />
              );
            })()}

            {smartState.lightStrips.length > 0 && (
              <>
                <div className="sh-ah-sec-title">
                  <span>
                    氛围灯带 · {litStripsCount}/{smartState.lightStrips.length}
                  </span>
                </div>
                <div className="sh-ah-grid-2">
                  {smartState.lightStrips.map((strip) => {
                    const label = strip.eeveePointId ? strip.name : (STRIP_ZONE_SHORT[strip.zone] ?? '展柜灯带');
                    const isFocused = focusedStripId === strip.id && strip.on;
                    const toggle = () => {
                      onToggleLightStrip(strip.id);
                      setFocusedLightId(null);
                      setFocusedStripId(strip.on ? null : strip.id);
                    };
                    return (
                      <div
                        key={strip.id}
                        role="button"
                        tabIndex={0}
                        aria-pressed={strip.on}
                        data-device-kind="light-strip"
                        className={`sh-ah-tile sh-ah-tile-row ${strip.on ? 'is-active' : ''}`}
                        onClick={toggle}
                        onKeyDown={(e) => handleCardKeyDown(e, toggle)}
                      >
                        <span className={`sh-ah-orb ${strip.on ? 'is-yellow' : 'is-off-yellow'}`}>
                          <Sparkles size={14} />
                        </span>
                        <div className="sh-ah-tile-text">
                          <span className="sh-ah-tile-name">{label}</span>
                          <span className="sh-ah-tile-status">{strip.on ? `${strip.brightness}%` : '关闭'}</span>
                        </div>
                        {strip.on && (
                          <button
                            type="button"
                            className={`sh-ah-tune-btn ${isFocused ? 'is-active' : ''}`}
                            aria-label={`调光${label}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setFocusedLightId(null);
                              setFocusedStripId(isFocused ? null : strip.id);
                            }}
                            onPointerDown={stopEvent}
                            onKeyDown={stopEvent}
                          >
                            <SlidersHorizontal size={10} />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
                {focusedStripId && (() => {
                  const target = smartState.lightStrips.find((s) => s.id === focusedStripId && s.on);
                  if (!target) return null;
                  return (
                    <LightFinetuneStrip
                      name={target.eeveePointId ? target.name : (STRIP_ZONE_SHORT[target.zone] ?? '灯带')}
                      kelvinGroupLabel="灯带色温"
                      brightness={target.brightness}
                      kelvin={target.kelvin}
                      onChange={(patch) => onChangeLightStrip(target.id, patch)}
                    />
                  );
                })()}
              </>
            )}
          </div>
        )}

        {activeTab === 'devices' && (
          <div className="sh-ah-body" data-panel-tab="devices">
            {smartState.acs.length > 0 && (
              <>
                <div className="sh-ah-sec-title">气候 · 空调</div>
                <div className="sh-ah-stack">
                  {smartState.acs.map((ac) => (
                    <div
                      key={ac.id}
                      role="button"
                      tabIndex={0}
                      aria-pressed={ac.on}
                      data-device-kind="ac"
                      className={`sh-ah-tile sh-ah-tile-wide ${ac.on ? 'is-active' : ''}`}
                      onClick={() => onToggleAc(ac.id)}
                      onKeyDown={(e) => handleCardKeyDown(e, () => onToggleAc(ac.id))}
                    >
                      <div className="sh-ah-wide-head">
                        <span className={`sh-ah-orb ${ac.on ? (ac.mode === 'heat' ? 'is-red' : 'is-blue') : 'is-off-blue'}`}>
                          <AirVent size={14} />
                        </span>
                        <div className="sh-ah-tile-text">
                          <span className="sh-ah-tile-name">{ac.name}</span>
                          <span className="sh-ah-tile-status">
                            {ac.on ? `${AC_MODE_META[ac.mode].label}至 ${ac.targetTemp}°` : '关闭'}
                          </span>
                        </div>
                        {ac.on && (
                          <div className="sh-ah-mini-stepper" onClick={stopEvent} onPointerDown={stopEvent} onKeyDown={stopEvent}>
                            <button
                              type="button"
                              className="sh-ah-step-btn"
                              disabled={ac.targetTemp <= 16}
                              aria-label="降低温度"
                              onClick={() => onChangeAc(ac.id, { targetTemp: clamp(ac.targetTemp - 1, 16, 30) })}
                            >
                              <Minus size={10} />
                            </button>
                            <button
                              type="button"
                              className="sh-ah-step-btn"
                              disabled={ac.targetTemp >= 30}
                              aria-label="升高温度"
                              onClick={() => onChangeAc(ac.id, { targetTemp: clamp(ac.targetTemp + 1, 16, 30) })}
                            >
                              <Plus size={10} />
                            </button>
                          </div>
                        )}
                      </div>
                      {ac.on && (
                        <div className="sh-ah-mode-row" onClick={stopEvent} onPointerDown={stopEvent} onKeyDown={stopEvent}>
                          {AC_MODE_ORDER.map((mode) => (
                            <button
                              key={mode}
                              type="button"
                              aria-pressed={ac.mode === mode}
                              className={`sh-ah-mode-pill ${ac.mode === mode ? 'active' : ''}`}
                              onClick={() => onChangeAc(ac.id, { mode })}
                            >
                              {AC_MODE_META[mode].label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}

            {smartState.floorHeating.length > 0 && (
              <>
                <div className="sh-ah-sec-bar">
                  <span className="sh-ah-sec-title">水地暖</span>
                  <div className="sh-ah-inline-actions">
                    <button
                      type="button"
                      className={`sh-ah-seg-pill ${allFloorHeatingOn ? 'active' : ''}`}
                      onClick={() => onToggleAllFloorHeating(true)}
                    >
                      全开
                    </button>
                    <button
                      type="button"
                      className={`sh-ah-seg-pill ${activeFloorHeatingCount === 0 ? 'active' : ''}`}
                      onClick={() => onToggleAllFloorHeating(false)}
                    >
                      全关
                    </button>
                  </div>
                </div>
                <div className="sh-ah-grid-2">
                  {smartState.floorHeating.map((fh) => (
                    <div
                      key={fh.id}
                      role="button"
                      tabIndex={0}
                      aria-pressed={fh.on}
                      data-device-kind="floor-heating"
                      className={`sh-ah-tile sh-ah-tile-row ${fh.on ? 'is-active' : ''}`}
                      onClick={() => onToggleFloorHeating(fh.id)}
                      onKeyDown={(e) => handleCardKeyDown(e, () => onToggleFloorHeating(fh.id))}
                    >
                      <span className={`sh-ah-orb ${fh.on ? 'is-red' : 'is-off-red'}`}>
                        <Flame size={14} />
                      </span>
                      <div className="sh-ah-tile-text">
                        <span className="sh-ah-tile-name">{fh.name.replace(/地暖$/, '')}地暖</span>
                        <span className="sh-ah-tile-status">{fh.on ? `${fh.targetTemp}°` : '关闭'}</span>
                      </div>
                      {fh.on && (
                        <div className="sh-ah-mini-stepper" onClick={stopEvent} onPointerDown={stopEvent} onKeyDown={stopEvent}>
                          <button
                            type="button"
                            className="sh-ah-step-btn"
                            disabled={fh.targetTemp <= 16}
                            aria-label={`降低${fh.name}温度`}
                            onClick={() => onChangeFloorHeatingTemp(fh.id, fh.targetTemp - 1)}
                          >
                            <Minus size={10} />
                          </button>
                          <button
                            type="button"
                            className="sh-ah-step-btn"
                            disabled={fh.targetTemp >= 30}
                            aria-label={`升高${fh.name}温度`}
                            onClick={() => onChangeFloorHeatingTemp(fh.id, fh.targetTemp + 1)}
                          >
                            <Plus size={10} />
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}

            {smartState.curtains.length > 0 && (
              <>
                <div className="sh-ah-sec-bar">
                  <span className="sh-ah-sec-title">遮阳 · 窗帘</span>
                  <div className="sh-ah-inline-actions">
                    <button
                      type="button"
                      className={`sh-ah-seg-pill ${allCurtainsOpen ? 'active' : ''}`}
                      onClick={() => onToggleAllCurtains(100)}
                    >
                      全开
                    </button>
                    <button
                      type="button"
                      className={`sh-ah-seg-pill ${allCurtainsClosed ? 'active' : ''}`}
                      onClick={() => onToggleAllCurtains(0)}
                    >
                      全关
                    </button>
                  </div>
                </div>
                <div className="sh-ah-grid-2">
                  {smartState.curtains.map((curtain) => {
                    const isOpen = curtain.openPercent > 0;
                    return (
                      <div
                        key={curtain.id}
                        role="button"
                        tabIndex={0}
                        aria-pressed={isOpen}
                        data-device-kind="curtain"
                        className={`sh-ah-tile sh-ah-tile-row ${isOpen ? 'is-active' : ''}`}
                        onClick={() => onChangeCurtain(curtain.id, isOpen ? 0 : 100)}
                        onKeyDown={(e) => handleCardKeyDown(e, () => onChangeCurtain(curtain.id, isOpen ? 0 : 100))}
                      >
                        <span className={`sh-ah-orb ${isOpen ? 'is-green' : 'is-off-green'}`}>
                          <Blinds size={14} />
                        </span>
                        <div className="sh-ah-tile-text">
                          <span className="sh-ah-tile-name">{curtain.name}</span>
                          <span className="sh-ah-tile-status">{isOpen ? `${curtain.openPercent}%` : '闭合'}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            <div className="sh-ah-sec-bar">
              <span className="sh-ah-sec-title">安防 · 门锁</span>
              <div className="sh-ah-inline-actions" role="group" aria-label="布防模式">
                {ARM_MODE_OPTIONS.map((opt) => (
                  <button
                    key={opt.mode}
                    type="button"
                    aria-pressed={armMode === opt.mode}
                    className={`sh-ah-seg-pill ${armMode === opt.mode ? 'active' : ''}`}
                    onClick={() => onSetArmMode(opt.mode)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="sh-ah-grid-2">
              {smartState.security.locks.map((lock) => (
                <div
                  key={lock.id}
                  role="button"
                  tabIndex={0}
                  aria-pressed={lock.locked}
                  data-device-kind="lock"
                  className={`sh-ah-tile sh-ah-tile-row ${lock.locked ? 'is-active' : ''}`}
                  onClick={() => onToggleLock(lock.id)}
                  onKeyDown={(e) => handleCardKeyDown(e, () => onToggleLock(lock.id))}
                >
                  <span className={`sh-ah-orb ${lock.locked ? 'is-teal' : 'is-off-yellow'}`}>
                    {lock.locked ? <Lock size={14} /> : <Unlock size={14} />}
                  </span>
                  <div className="sh-ah-tile-text">
                    <span className="sh-ah-tile-name">{lock.name}</span>
                    <span className="sh-ah-tile-status">{lock.locked ? '已反锁' : '未上锁'}</span>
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
                  className={`sh-ah-tile sh-ah-tile-row ${cam.on ? 'is-active' : ''}`}
                  onClick={() => onToggleCamera(cam.id)}
                  onKeyDown={(e) => handleCardKeyDown(e, () => onToggleCamera(cam.id))}
                >
                  <span className={`sh-ah-orb ${cam.on ? 'is-indigo' : 'is-off-blue'}`}>
                    <Video size={14} />
                  </span>
                  <div className="sh-ah-tile-text">
                    <span className="sh-ah-tile-name">{cam.name}</span>
                    <span className="sh-ah-tile-status">{cam.on ? '巡航中' : '休眠'}</span>
                  </div>
                </div>
              ))}
            </div>

            {hasExtraDevices && (
              <>
                <div className="sh-ah-sec-title">设施 · 影音</div>
                <div className="sh-ah-grid-2">
                  {smartState.garageDoors.map((gd) => {
                    const isOpen = gd.openPercent > 50;
                    return (
                      <div
                        key={gd.id}
                        role="button"
                        tabIndex={0}
                        aria-pressed={isOpen}
                        data-device-kind="garage-door"
                        className={`sh-ah-tile sh-ah-tile-row ${isOpen ? 'is-active' : ''}`}
                        onClick={() => onChangeGarageDoor?.(gd.id, isOpen ? 0 : 100)}
                        onKeyDown={(e) => handleCardKeyDown(e, () => onChangeGarageDoor?.(gd.id, isOpen ? 0 : 100))}
                      >
                        <span className={`sh-ah-orb ${isOpen ? 'is-yellow' : 'is-off-yellow'}`}>
                          <Warehouse size={14} />
                        </span>
                        <div className="sh-ah-tile-text">
                          <span className="sh-ah-tile-name">{gd.name || '车库门'}</span>
                          <span className="sh-ah-tile-status">{isOpen ? '已开启' : '已关闭'}</span>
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
                      className={`sh-ah-tile sh-ah-tile-row ${ch.charging ? 'is-active' : ''}`}
                      onClick={() => onToggleEvCharger?.(ch.id, ch.ratedKw || 11)}
                      onKeyDown={(e) => handleCardKeyDown(e, () => onToggleEvCharger?.(ch.id, ch.ratedKw || 11))}
                    >
                      <span className={`sh-ah-orb ${ch.charging ? 'is-green' : 'is-off-green'}`}>
                        <Zap size={14} />
                      </span>
                      <div className="sh-ah-tile-text">
                        <span className="sh-ah-tile-name">{ch.name || '充电桩'}</span>
                        <span className="sh-ah-tile-status">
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
                      className={`sh-ah-tile sh-ah-tile-row ${tv.on ? 'is-active' : ''}`}
                      onClick={() => onToggleTv(tv.id)}
                      onKeyDown={(e) => handleCardKeyDown(e, () => onToggleTv(tv.id))}
                    >
                      <span className={`sh-ah-orb ${tv.on ? 'is-indigo' : 'is-off-blue'}`}>
                        <Tv size={14} />
                      </span>
                      <div className="sh-ah-tile-text">
                        <span className="sh-ah-tile-name">{tv.name}</span>
                        <span className="sh-ah-tile-status">{tv.on ? '已开启' : '待机'}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* 底部 Apple Home 标志性磨砂半透三图标底栏 */}
      <nav className="sh-ah-tabbar" role="tablist" aria-label="苹果家庭底栏">
        {[
          { id: 'overview' as const, label: '家庭', icon: Home },
          { id: 'lighting' as const, label: '灯光', icon: Lightbulb },
          { id: 'devices' as const, label: '设备', icon: SlidersHorizontal },
        ].map((item) => {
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
