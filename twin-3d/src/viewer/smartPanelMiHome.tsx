import React from 'react';
import {
  AirVent,
  Blinds,
  ChevronDown,
  ChevronRight,
  CloudSun,
  Droplets,
  Film,
  Flame,
  Home,
  Layers,
  Lightbulb,
  LightbulbOff,
  Lock,
  LogOut,
  Minus,
  Moon,
  Plus,
  Power,
  SlidersHorizontal,
  Sparkles,
  Sun,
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
  buildTopRoomLightClusters,
  formatLightDisplayName,
  handleCardKeyDown,
  LightFinetuneStrip,
  stopEvent,
  STRIP_ZONE_SHORT,
  type SmartPanelViewModel,
} from './smartPanelShared';

/** ① 真·米家（澎湃智联 1:1 对标 mihome-hd-1.jpg） */
export const MiHomeAppView: React.FC<{ vm: SmartPanelViewModel }> = ({ vm }) => {
  const {
    smartState,
    activeTab,
    onChangeTab,
    roomMetricById,
    litTotalUnits,
    totalLightUnits,
    litRoomsCount,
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
    avgHumidityPct,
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
  const anyLightOn = litTotalUnits > 0;
  const anyCurtainOpen = smartState.curtains.some((c) => c.openPercent > 0);
  const anyFloorHeatOn = activeFloorHeatingCount > 0;
  const roomClusters = buildTopRoomLightClusters(smartState, roomMetricById);
  const armMode = smartState.security.armMode;
  const hasExtraDevices =
    smartState.garageDoors.length > 0 || smartState.evChargers.length > 0 || smartState.tvs.length > 0;

  const setRoomLights = (lights: SmartHomeStateLights, targetOn: boolean, patch?: { brightness?: number; kelvin?: number }) => {
    for (const l of lights) {
      if (patch) {
        onChangeLight(l.id, patch);
      } else if (l.on !== targetOn) {
        onToggleLight(l.id);
      }
    }
  };

  return (
    <div className="sh-mi-shell">
      {/* 顶行：我的家 ▾ + ⛅ 24° */}
      <div className="sh-mi-titlebar">
        <button type="button" className="sh-mi-home-title" onClick={() => onChangeTab('overview')}>
          <span>我的家</span>
          <ChevronDown size={13} aria-hidden="true" />
        </button>
        <div className="sh-mi-weather-chip" aria-label={`室内 ${Math.round(avgIndoorTempC)} 度`}>
          <CloudSun size={15} className="sh-mi-weather-ico" aria-hidden="true" />
          <span>{Math.round(avgIndoorTempC)}°</span>
        </div>
      </div>

      {/* 极细短下划线导航行：场景 | 灯光 | 设备 */}
      <div className="sh-mi-nav" role="tablist" aria-label="米家视图">
        {[
          { id: 'overview' as const, label: '场景' },
          { id: 'lighting' as const, label: '灯光' },
          { id: 'devices' as const, label: '设备' },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            data-tab={item.id}
            aria-selected={activeTab === item.id}
            className={`sh-mi-nav-item ${activeTab === item.id ? 'is-active' : ''}`}
            onClick={() => onChangeTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="sh-tab-scroll sh-mi-scroll">
        {activeTab === 'overview' && (
          <div className="sh-mi-body" data-panel-tab="overview">
            {/* 4×2 半透明深雾蓝状态小胶囊矩阵 */}
            <div className="sh-mi-stat-grid" role="group" aria-label="全屋实时状态">
              <button
                type="button"
                data-device-kind="ac"
                aria-pressed={primaryAc?.on ?? false}
                className={`sh-mi-stat-pill ${primaryAc?.on ? 'has-dot' : ''}`}
                onClick={() => primaryAc && onToggleAc(primaryAc.id)}
                title="点击开关空调"
              >
                <Thermometer size={13} />
                <span>{avgIndoorTempC.toFixed(1)}°</span>
              </button>

              <button
                type="button"
                className="sh-mi-stat-pill has-dot"
                onClick={() => onChangeTab('devices')}
                title="室内相对湿度"
              >
                <Droplets size={13} />
                <span>{avgHumidityPct}%</span>
              </button>

              <button
                type="button"
                data-device-kind="air-purifier"
                aria-pressed={primaryPurifier?.on ?? false}
                className={`sh-mi-stat-pill ${primaryPurifier?.on ? 'has-dot' : ''}`}
                onClick={() => primaryPurifier && onToggleAppliance?.(primaryPurifier.id)}
                title="点击切换新风净化"
              >
                <Wind size={13} />
                <span>{primaryPurifier?.on ? `PM ${primaryPurifier.pm25 ?? 12}` : '净化关'}</span>
              </button>

              <button
                type="button"
                data-device-kind="wifi"
                aria-pressed={wifiCoverageVisible}
                className={`sh-mi-stat-pill ${wifiCoverageVisible ? 'has-dot' : ''}`}
                onClick={() => onToggleWifiCoverage?.()}
                title="点击切换 Wi-Fi 7 覆盖"
              >
                <Wifi size={13} />
                <span>{wifiCoverageVisible ? 'Wi-Fi 7' : '已隐藏'}</span>
              </button>

              <button
                type="button"
                data-device-kind="light"
                aria-pressed={anyLightOn}
                className={`sh-mi-stat-pill ${anyLightOn ? 'has-dot' : ''}`}
                onClick={() => onToggleAllLights(!anyLightOn)}
                title="点击全屋开关灯"
              >
                <Lightbulb size={13} />
                <span>
                  {litTotalUnits}/{totalLightUnits} 亮
                </span>
              </button>

              <button
                type="button"
                data-device-kind="curtain"
                aria-pressed={anyCurtainOpen}
                className={`sh-mi-stat-pill ${anyCurtainOpen ? 'has-dot' : ''}`}
                onClick={() => onToggleAllCurtains(anyCurtainOpen ? 0 : 100)}
                title="点击开关全屋窗帘"
              >
                <Blinds size={13} />
                <span>{anyCurtainOpen ? `窗帘${primaryCurtain?.openPercent ?? 100}%` : '窗帘关'}</span>
              </button>

              <button
                type="button"
                data-device-kind="floor-heating"
                aria-pressed={anyFloorHeatOn}
                className={`sh-mi-stat-pill ${anyFloorHeatOn ? 'has-dot' : ''}`}
                onClick={() => onToggleAllFloorHeating(!anyFloorHeatOn)}
                title="点击开关全屋水地暖"
              >
                <Flame size={13} />
                <span>{anyFloorHeatOn ? '地暖开' : '地暖关'}</span>
              </button>

              <button
                type="button"
                data-device-kind="wall-translucent"
                aria-pressed={translucentMode}
                className={`sh-mi-stat-pill ${translucentMode ? 'has-dot' : ''}`}
                onClick={() => onToggleTranslucent?.()}
                title="切换透明玻璃墙 / 实体建筑墙"
              >
                <Layers size={13} />
                <span>{translucentMode ? '玻璃墙' : '实体墙'}</span>
              </button>
            </div>

            {/* 5 套全屋核心情景：上排两枚超大柔和雾白卡（离家 ｜ 回家），下排三枚常用场景（影院 ｜ 会客 ｜ 起夜） */}
            {onApplyScene && (
              <div className="sh-mi-scene-grid" role="group" aria-label="米家快捷情景">
                <button
                  type="button"
                  data-scene-id="away"
                  aria-pressed={smartState.activeScene === 'away'}
                  className={`sh-mi-scene-card sh-mi-scene-primary ${smartState.activeScene === 'away' ? 'is-active' : ''}`}
                  onClick={() => onApplyScene('away')}
                >
                  <LogOut size={18} className="sh-mi-scene-ico" />
                  <span>离家</span>
                </button>
                <button
                  type="button"
                  data-scene-id="home"
                  aria-pressed={smartState.activeScene === 'home'}
                  className={`sh-mi-scene-card sh-mi-scene-primary ${smartState.activeScene === 'home' ? 'is-active' : ''}`}
                  onClick={() => onApplyScene('home')}
                >
                  <Home size={18} className="sh-mi-scene-ico" />
                  <span>回家</span>
                </button>
                <button
                  type="button"
                  data-scene-id="cinema"
                  aria-pressed={smartState.activeScene === 'cinema'}
                  className={`sh-mi-scene-card sh-mi-scene-sub ${smartState.activeScene === 'cinema' ? 'is-active' : ''}`}
                  onClick={() => onApplyScene('cinema')}
                >
                  <Film size={15} className="sh-mi-scene-ico" />
                  <span>影院</span>
                </button>
                <button
                  type="button"
                  data-scene-id="bright"
                  aria-pressed={smartState.activeScene === 'bright'}
                  className={`sh-mi-scene-card sh-mi-scene-sub ${smartState.activeScene === 'bright' ? 'is-active' : ''}`}
                  onClick={() => onApplyScene('bright')}
                >
                  <Sun size={15} className="sh-mi-scene-ico" />
                  <span>会客</span>
                </button>
                <button
                  type="button"
                  data-scene-id="night"
                  aria-pressed={smartState.activeScene === 'night'}
                  className={`sh-mi-scene-card sh-mi-scene-sub ${smartState.activeScene === 'night' ? 'is-active' : ''}`}
                  onClick={() => onApplyScene('night')}
                >
                  <Moon size={15} className="sh-mi-scene-ico" />
                  <span>起夜</span>
                </button>
              </div>
            )}

            {/* 照明 > + 右侧圆形一键全灭按钮 */}
            <div className="sh-mi-sec-head">
              <button type="button" className="sh-mi-sec-link" onClick={() => onChangeTab('lighting')}>
                <span className="sh-mi-sec-title">
                  照明 <ChevronRight size={13} aria-hidden="true" />
                </span>
                <span className="sh-mi-sec-sub">
                  {litRoomsCount > 0 ? `${litRoomsCount} 个房间 · ${litTotalUnits} 盏灯亮` : '全屋灯已关'}
                </span>
              </button>
              <button
                type="button"
                className="sh-mi-alloff-btn"
                aria-label={anyLightOn ? '一键全灭灯光' : '一键全开灯光'}
                title={anyLightOn ? '一键关闭全部灯光' : '一键开启全部灯光'}
                onClick={() => onToggleAllLights(!anyLightOn)}
              >
                {anyLightOn ? <LightbulbOff size={14} /> : <Lightbulb size={14} />}
              </button>
            </div>

            {/* 双列纯白柔和房间灯光大卡（客厅 / 主卧，内含垂直条形键） */}
            <div className="sh-mi-room-grid">
              {roomClusters.map((cluster) => (
                <div
                  key={cluster.roomId}
                  className={`sh-mi-room-card ${cluster.litCount > 0 ? 'is-lit' : ''}`}
                >
                  <div className="sh-mi-room-head">
                    <span className="sh-mi-room-name">{cluster.roomName}</span>
                    <span className="sh-mi-room-sub">
                      {cluster.litCount > 0 ? `${cluster.litCount} 盏灯开` : '灯全关着'}
                    </span>
                  </div>
                  <div className="sh-mi-room-actions">
                    <button
                      type="button"
                      className="sh-mi-room-btn"
                      onClick={() => {
                        if (cluster.isLiving && onApplyScene) {
                          onApplyScene('cinema');
                        } else {
                          setRoomLights(cluster.lights, true, { brightness: 35, kelvin: 2700 });
                        }
                      }}
                    >
                      {cluster.isLiving ? (
                        <Film size={12} className="sh-mi-scene-ico" />
                      ) : (
                        <Moon size={12} className="sh-mi-scene-ico" />
                      )}
                      <span>{cluster.isLiving ? '观影光' : '睡前光'}</span>
                    </button>
                    <button
                      type="button"
                      className="sh-mi-room-btn"
                      onClick={() => setRoomLights(cluster.lights, true)}
                    >
                      <Lightbulb size={12} className="sh-mi-scene-ico" />
                      <span>全开</span>
                    </button>
                    <button
                      type="button"
                      className="sh-mi-room-btn"
                      onClick={() => setRoomLights(cluster.lights, false)}
                    >
                      <LightbulbOff size={12} className="sh-mi-scene-ico is-muted" />
                      <span>全关</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'lighting' && (
          <div className="sh-mi-body" data-panel-tab="lighting">
            <div className="sh-mi-sec-head">
              <div className="sh-mi-sec-link">
                <span className="sh-mi-sec-title">
                  全屋照明 · {litTotalUnits}/{totalLightUnits}
                </span>
              </div>
              <div className="sh-mi-inline-pills">
                <button
                  type="button"
                  className={`sh-mi-glass-pill ${allLightsOn ? 'is-active' : ''}`}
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
                  className={`sh-mi-glass-pill ${allLightsOff ? 'is-active' : ''}`}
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

            <div className="sh-mi-dev-grid">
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
                    className={`sh-mi-dev-card ${light.on ? 'is-on' : ''}`}
                    onClick={toggle}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      onSelectRoom(light.roomId);
                    }}
                    onKeyDown={(e) => handleCardKeyDown(e, toggle)}
                  >
                    <div className="sh-mi-dev-top">
                      <Lightbulb size={16} className={light.on ? 'sh-mi-ico-amber' : 'sh-mi-ico-off'} />
                      <div className="sh-mi-dev-actions">
                        {light.on && (
                          <button
                            type="button"
                            className={`sh-mi-mini-circle ${isFocused ? 'is-on' : ''}`}
                            aria-label={`调光${name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setFocusedStripId(null);
                              setFocusedLightId(isFocused ? null : light.id);
                            }}
                            onPointerDown={stopEvent}
                            onKeyDown={stopEvent}
                          >
                            <SlidersHorizontal size={11} />
                          </button>
                        )}
                        <span className={`sh-mi-pwr ${light.on ? 'is-on is-amber' : ''}`} aria-hidden="true">
                          <Power size={11} />
                        </span>
                      </div>
                    </div>
                    <div className="sh-mi-dev-text">
                      <span className="sh-mi-dev-name">{name}</span>
                      <span className="sh-mi-dev-sub">
                        {light.on ? `${light.brightness}% · ${light.kelvin}K` : '已关'}
                      </span>
                    </div>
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
                <div className="sh-mi-sec-head">
                  <span className="sh-mi-sec-title">
                    氛围灯带 · {litStripsCount}/{smartState.lightStrips.length}
                  </span>
                </div>
                <div className="sh-mi-dev-grid">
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
                        className={`sh-mi-dev-card ${strip.on ? 'is-on' : ''}`}
                        onClick={toggle}
                        onKeyDown={(e) => handleCardKeyDown(e, toggle)}
                      >
                        <div className="sh-mi-dev-top">
                          <Sparkles size={15} className={strip.on ? 'sh-mi-ico-amber' : 'sh-mi-ico-off'} />
                          <div className="sh-mi-dev-actions">
                            {strip.on && (
                              <button
                                type="button"
                                className={`sh-mi-mini-circle ${isFocused ? 'is-on' : ''}`}
                                aria-label={`调光${label}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setFocusedLightId(null);
                                  setFocusedStripId(isFocused ? null : strip.id);
                                }}
                                onPointerDown={stopEvent}
                                onKeyDown={stopEvent}
                              >
                                <SlidersHorizontal size={11} />
                              </button>
                            )}
                            <span className={`sh-mi-pwr ${strip.on ? 'is-on is-amber' : ''}`} aria-hidden="true">
                              <Power size={11} />
                            </span>
                          </div>
                        </div>
                        <div className="sh-mi-dev-text">
                          <span className="sh-mi-dev-name">{label}</span>
                          <span className="sh-mi-dev-sub">{strip.on ? `${strip.brightness}%` : '已关'}</span>
                        </div>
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
          <div className="sh-mi-body" data-panel-tab="devices">
            {smartState.acs.length > 0 && (
              <>
                <div className="sh-mi-sec-head">
                  <span className="sh-mi-sec-title">空调温控</span>
                </div>
                <div className="sh-mi-stack">
                  {smartState.acs.map((ac) => (
                    <div
                      key={ac.id}
                      role="button"
                      tabIndex={0}
                      aria-pressed={ac.on}
                      data-device-kind="ac"
                      className={`sh-mi-dev-card sh-mi-dev-wide ${ac.on ? 'is-on' : ''}`}
                      onClick={() => onToggleAc(ac.id)}
                      onKeyDown={(e) => handleCardKeyDown(e, () => onToggleAc(ac.id))}
                    >
                      <div className="sh-mi-dev-top">
                        <div className="sh-mi-wide-left">
                          <AirVent size={16} className={ac.on ? 'sh-mi-ico-blue' : 'sh-mi-ico-off'} />
                          <div className="sh-mi-dev-text">
                            <span className="sh-mi-dev-name">{ac.name}</span>
                            <span className="sh-mi-dev-sub">
                              {ac.on ? `${AC_MODE_META[ac.mode].label} · ${ac.targetTemp}°C` : '已关闭'}
                            </span>
                          </div>
                        </div>
                        <span className={`sh-mi-pwr ${ac.on ? 'is-on' : ''}`} aria-hidden="true">
                          <Power size={11} />
                        </span>
                      </div>
                      {ac.on && (
                        <div
                          className="sh-mi-climate-bar"
                          onClick={stopEvent}
                          onPointerDown={stopEvent}
                          onKeyDown={stopEvent}
                        >
                          <div className="sh-mi-stepper">
                            <button
                              type="button"
                              className="sh-mi-step-btn"
                              disabled={ac.targetTemp <= 16}
                              aria-label="降低温度"
                              onClick={() => onChangeAc(ac.id, { targetTemp: clamp(ac.targetTemp - 1, 16, 30) })}
                            >
                              <Minus size={11} />
                            </button>
                            <span className="sh-mi-temp-val">{ac.targetTemp}°C</span>
                            <button
                              type="button"
                              className="sh-mi-step-btn"
                              disabled={ac.targetTemp >= 30}
                              aria-label="升高温度"
                              onClick={() => onChangeAc(ac.id, { targetTemp: clamp(ac.targetTemp + 1, 16, 30) })}
                            >
                              <Plus size={11} />
                            </button>
                          </div>
                          <div className="sh-mi-mode-row">
                            {AC_MODE_ORDER.map((mode) => (
                              <button
                                key={mode}
                                type="button"
                                aria-pressed={ac.mode === mode}
                                className={`sh-mi-mode-chip ${ac.mode === mode ? 'active' : ''}`}
                                onClick={() => onChangeAc(ac.id, { mode })}
                              >
                                {AC_MODE_META[mode].label}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}

            {smartState.floorHeating.length > 0 && (
              <>
                <div className="sh-mi-sec-head">
                  <span className="sh-mi-sec-title">水地暖</span>
                  <div className="sh-mi-inline-pills">
                    <button
                      type="button"
                      className={`sh-mi-glass-pill ${allFloorHeatingOn ? 'is-active' : ''}`}
                      onClick={() => onToggleAllFloorHeating(true)}
                    >
                      全开
                    </button>
                    <button
                      type="button"
                      className={`sh-mi-glass-pill ${activeFloorHeatingCount === 0 ? 'is-active' : ''}`}
                      onClick={() => onToggleAllFloorHeating(false)}
                    >
                      全关
                    </button>
                  </div>
                </div>
                <div className="sh-mi-stack">
                  {smartState.floorHeating.map((fh) => (
                    <div
                      key={fh.id}
                      role="button"
                      tabIndex={0}
                      aria-pressed={fh.on}
                      data-device-kind="floor-heating"
                      className={`sh-mi-dev-card sh-mi-dev-wide ${fh.on ? 'is-on' : ''}`}
                      onClick={() => onToggleFloorHeating(fh.id)}
                      onKeyDown={(e) => handleCardKeyDown(e, () => onToggleFloorHeating(fh.id))}
                    >
                      <div className="sh-mi-dev-top">
                        <div className="sh-mi-wide-left">
                          <Flame size={15} className={fh.on ? 'sh-mi-ico-amber' : 'sh-mi-ico-off'} />
                          <div className="sh-mi-dev-text">
                            <span className="sh-mi-dev-name">{fh.name}</span>
                            <span className="sh-mi-dev-sub">{fh.on ? `采暖 ${fh.targetTemp}°C` : '已关闭'}</span>
                          </div>
                        </div>
                        {fh.on ? (
                          <div className="sh-mi-stepper" onClick={stopEvent} onPointerDown={stopEvent} onKeyDown={stopEvent}>
                            <button
                              type="button"
                              className="sh-mi-step-btn"
                              disabled={fh.targetTemp <= 16}
                              aria-label={`降低${fh.name}温度`}
                              onClick={() => onChangeFloorHeatingTemp(fh.id, fh.targetTemp - 1)}
                            >
                              <Minus size={11} />
                            </button>
                            <span className="sh-mi-temp-val">{fh.targetTemp}°</span>
                            <button
                              type="button"
                              className="sh-mi-step-btn"
                              disabled={fh.targetTemp >= 30}
                              aria-label={`升高${fh.name}温度`}
                              onClick={() => onChangeFloorHeatingTemp(fh.id, fh.targetTemp + 1)}
                            >
                              <Plus size={11} />
                            </button>
                          </div>
                        ) : (
                          <span className="sh-mi-pwr" aria-hidden="true">
                            <Power size={11} />
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}

            {smartState.curtains.length > 0 && (
              <>
                <div className="sh-mi-sec-head">
                  <span className="sh-mi-sec-title">电动窗帘</span>
                  <div className="sh-mi-inline-pills">
                    <button
                      type="button"
                      className={`sh-mi-glass-pill ${allCurtainsOpen ? 'is-active' : ''}`}
                      onClick={() => onToggleAllCurtains(100)}
                    >
                      全开
                    </button>
                    <button
                      type="button"
                      className={`sh-mi-glass-pill ${allCurtainsClosed ? 'is-active' : ''}`}
                      onClick={() => onToggleAllCurtains(0)}
                    >
                      全关
                    </button>
                  </div>
                </div>
                <div className="sh-mi-dev-grid">
                  {smartState.curtains.map((curtain) => {
                    const isOpen = curtain.openPercent > 0;
                    return (
                      <div
                        key={curtain.id}
                        role="button"
                        tabIndex={0}
                        aria-pressed={isOpen}
                        data-device-kind="curtain"
                        className={`sh-mi-dev-card ${isOpen ? 'is-on' : ''}`}
                        onClick={() => onChangeCurtain(curtain.id, isOpen ? 0 : 100)}
                        onKeyDown={(e) => handleCardKeyDown(e, () => onChangeCurtain(curtain.id, isOpen ? 0 : 100))}
                      >
                        <div className="sh-mi-dev-top">
                          <Blinds size={15} className={isOpen ? 'sh-mi-ico-blue' : 'sh-mi-ico-off'} />
                          <span className={`sh-mi-pwr ${isOpen ? 'is-on' : ''}`} aria-hidden="true">
                            <Power size={11} />
                          </span>
                        </div>
                        <div className="sh-mi-dev-text">
                          <span className="sh-mi-dev-name">{curtain.name}</span>
                          <span className="sh-mi-dev-sub">{isOpen ? `开度 ${curtain.openPercent}%` : '已闭合'}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}

            <div className="sh-mi-sec-head">
              <span className="sh-mi-sec-title">安防 · 门锁</span>
              <div className="sh-mi-inline-pills" role="group" aria-label="布防模式">
                {ARM_MODE_OPTIONS.map((opt) => (
                  <button
                    key={opt.mode}
                    type="button"
                    aria-pressed={armMode === opt.mode}
                    className={`sh-mi-glass-pill ${armMode === opt.mode ? 'is-active' : ''}`}
                    onClick={() => onSetArmMode(opt.mode)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="sh-mi-dev-grid">
              {smartState.security.locks.map((lock) => (
                <div
                  key={lock.id}
                  role="button"
                  tabIndex={0}
                  aria-pressed={lock.locked}
                  data-device-kind="lock"
                  className="sh-mi-dev-card is-on"
                  onClick={() => onToggleLock(lock.id)}
                  onKeyDown={(e) => handleCardKeyDown(e, () => onToggleLock(lock.id))}
                >
                  <div className="sh-mi-dev-top">
                    {lock.locked ? (
                      <Lock size={15} className="sh-mi-ico-blue" />
                    ) : (
                      <Unlock size={15} className="sh-mi-ico-amber" />
                    )}
                    <span className={`sh-mi-pwr ${lock.locked ? 'is-on' : ''}`} aria-hidden="true">
                      <Power size={11} />
                    </span>
                  </div>
                  <div className="sh-mi-dev-text">
                    <span className="sh-mi-dev-name">{lock.name}</span>
                    <span className="sh-mi-dev-sub">{lock.locked ? '已反锁' : '未上锁'}</span>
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
                  className={`sh-mi-dev-card ${cam.on ? 'is-on' : ''}`}
                  onClick={() => onToggleCamera(cam.id)}
                  onKeyDown={(e) => handleCardKeyDown(e, () => onToggleCamera(cam.id))}
                >
                  <div className="sh-mi-dev-top">
                    <Video size={15} className={cam.on ? 'sh-mi-ico-blue' : 'sh-mi-ico-off'} />
                    <span className={`sh-mi-pwr ${cam.on ? 'is-on' : ''}`} aria-hidden="true">
                      <Power size={11} />
                    </span>
                  </div>
                  <div className="sh-mi-dev-text">
                    <span className="sh-mi-dev-name">{cam.name}</span>
                    <span className="sh-mi-dev-sub">{cam.on ? '巡航中' : '休眠'}</span>
                  </div>
                </div>
              ))}
            </div>

            {hasExtraDevices && (
              <>
                <div className="sh-mi-sec-head">
                  <span className="sh-mi-sec-title">设施 · 影音</span>
                </div>
                <div className="sh-mi-dev-grid">
                  {smartState.garageDoors.map((gd) => {
                    const isOpen = gd.openPercent > 50;
                    return (
                      <div
                        key={gd.id}
                        role="button"
                        tabIndex={0}
                        aria-pressed={isOpen}
                        data-device-kind="garage-door"
                        className={`sh-mi-dev-card ${isOpen ? 'is-on' : ''}`}
                        onClick={() => onChangeGarageDoor?.(gd.id, isOpen ? 0 : 100)}
                        onKeyDown={(e) => handleCardKeyDown(e, () => onChangeGarageDoor?.(gd.id, isOpen ? 0 : 100))}
                      >
                        <div className="sh-mi-dev-top">
                          <Warehouse size={15} className={isOpen ? 'sh-mi-ico-blue' : 'sh-mi-ico-off'} />
                          <span className={`sh-mi-pwr ${isOpen ? 'is-on' : ''}`} aria-hidden="true">
                            <Power size={11} />
                          </span>
                        </div>
                        <div className="sh-mi-dev-text">
                          <span className="sh-mi-dev-name">{gd.name || '车库门'}</span>
                          <span className="sh-mi-dev-sub">{isOpen ? '已开启' : '已关闭'}</span>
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
                      className={`sh-mi-dev-card ${ch.charging ? 'is-on' : ''}`}
                      onClick={() => onToggleEvCharger?.(ch.id, ch.ratedKw || 11)}
                      onKeyDown={(e) => handleCardKeyDown(e, () => onToggleEvCharger?.(ch.id, ch.ratedKw || 11))}
                    >
                      <div className="sh-mi-dev-top">
                        <Zap size={15} className={ch.charging ? 'sh-mi-ico-blue' : 'sh-mi-ico-off'} />
                        <span className={`sh-mi-pwr ${ch.charging ? 'is-on' : ''}`} aria-hidden="true">
                          <Power size={11} />
                        </span>
                      </div>
                      <div className="sh-mi-dev-text">
                        <span className="sh-mi-dev-name">{ch.name || '充电桩'}</span>
                        <span className="sh-mi-dev-sub">
                          {ch.charging ? `${ch.powerKw || ch.ratedKw || 11}kW` : `待机 ${ch.socPct}%`}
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
                      className={`sh-mi-dev-card ${tv.on ? 'is-on' : ''}`}
                      onClick={() => onToggleTv(tv.id)}
                      onKeyDown={(e) => handleCardKeyDown(e, () => onToggleTv(tv.id))}
                    >
                      <div className="sh-mi-dev-top">
                        <Tv size={15} className={tv.on ? 'sh-mi-ico-blue' : 'sh-mi-ico-off'} />
                        <span className={`sh-mi-pwr ${tv.on ? 'is-on' : ''}`} aria-hidden="true">
                          <Power size={11} />
                        </span>
                      </div>
                      <div className="sh-mi-dev-text">
                        <span className="sh-mi-dev-name">{tv.name}</span>
                        <span className="sh-mi-dev-sub">{tv.on ? '已开启' : '待机'}</span>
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

type SmartHomeStateLights = SmartPanelViewModel['smartState']['lights'];
