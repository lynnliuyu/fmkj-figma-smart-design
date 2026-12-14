import React from 'react';
import {
  AirVent,
  Blinds,
  Flame,
  Layers,
  Lightbulb,
  Lock,
  Minus,
  Plus,
  Shield,
  SlidersHorizontal,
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
import type { AcMode, SmartAcState } from '../smart/smartHomeTypes';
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
  LightFinetuneStrip,
  QUICK_SCENES,
  SceneGlyph,
  stopEvent,
  STRIP_ZONE_SHORT,
  type SmartPanelViewModel,
} from './smartPanelShared';
import type { SmartPanelEcoStyle } from './smartPanelStyle';

type EcoTone = 'green' | 'amber' | 'blue' | 'cyan' | 'red' | 'indigo' | 'orange';

const MI_BADGE_TONE: Record<EcoTone, string> = {
  green: 'is-green',
  amber: 'is-amber',
  blue: 'is-blue',
  cyan: 'is-green',
  red: 'is-heat',
  orange: 'is-heat',
  indigo: 'is-blue',
};

const MI_TOGGLE_TONE: Record<EcoTone, string> = {
  green: 'is-tone-green',
  amber: 'is-tone-amber',
  blue: 'is-tone-blue',
  cyan: 'is-tone-green',
  red: 'is-tone-heat',
  orange: 'is-tone-heat',
  indigo: 'is-tone-blue',
};

const MI_CARD_TONE: Record<EcoTone, string> = {
  green: 'is-green',
  amber: 'is-warm',
  blue: 'is-blue',
  cyan: 'is-green',
  red: 'is-heat',
  orange: 'is-heat',
  indigo: 'is-blue',
};

const AH_ORB_TONE: Record<EcoTone, string> = {
  green: 'is-green',
  amber: 'is-amber',
  blue: 'is-blue',
  cyan: 'is-cyan',
  red: 'is-red',
  orange: 'is-red',
  indigo: 'is-indigo',
};

const HA_TONE: Record<EcoTone, string> = {
  green: 'is-green',
  amber: 'is-amber',
  blue: 'is-blue',
  cyan: 'is-green',
  red: 'is-orange',
  orange: 'is-orange',
  indigo: 'is-indigo',
};

const MiTogglePill: React.FC<{ checked: boolean; tone: EcoTone }> = ({ checked, tone }) => (
  <span className={`sh-mi-toggle ${checked ? `is-on ${MI_TOGGLE_TONE[tone]}` : ''}`} aria-hidden="true">
    <span className="sh-mi-toggle-thumb" />
  </span>
);

const StepperButtons: React.FC<{
  ecoStyle: SmartPanelEcoStyle;
  value: number;
  min?: number;
  max?: number;
  showValue?: boolean;
  unit?: string;
  decLabel: string;
  incLabel: string;
  onStep: (delta: number) => void;
}> = ({ ecoStyle, value, min = 16, max = 30, showValue = true, unit = '°', decLabel, incLabel, onStep }) => {
  const wrapCls = ecoStyle === 'mihome' ? 'sh-mi-stepper' : ecoStyle === 'applehome' ? 'sh-ah-mini-stepper' : 'sh-ha-stepper';
  const btnCls = ecoStyle === 'mihome' ? 'sh-mi-step-btn' : ecoStyle === 'applehome' ? 'sh-ah-step-btn' : 'sh-ha-step-btn';
  const valCls = ecoStyle === 'mihome' ? 'sh-mi-temp-readout' : 'sh-ha-temp-val';
  const iconSz = ecoStyle === 'applehome' ? 10 : 11;
  return (
    <div className={wrapCls} onClick={stopEvent} onPointerDown={stopEvent} onKeyDown={stopEvent}>
      <button
        type="button"
        className={btnCls}
        disabled={value <= min}
        aria-label={decLabel}
        onClick={(e) => {
          e.stopPropagation();
          onStep(-1);
        }}
      >
        <Minus size={iconSz} />
      </button>
      {showValue && ecoStyle !== 'applehome' && (
        <span className={valCls}>
          {value}
          {unit}
        </span>
      )}
      <button
        type="button"
        className={btnCls}
        disabled={value >= max}
        aria-label={incLabel}
        onClick={(e) => {
          e.stopPropagation();
          onStep(1);
        }}
      >
        <Plus size={iconSz} />
      </button>
    </div>
  );
};

interface EcoCardProps {
  ecoStyle: SmartPanelEcoStyle;
  deviceKind: string;
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  active: boolean;
  tone: EcoTone;
  onClick: () => void;
  onDoubleClick?: (e: React.MouseEvent) => void;
  titleAttr?: string;
  focused?: boolean;
  compactHa?: boolean;
  badgeText?: string;
  trailing?: React.ReactNode;
  slider?: React.ReactNode;
}

const EcoDeviceCard: React.FC<EcoCardProps> = ({
  ecoStyle,
  deviceKind,
  icon,
  title,
  subtitle,
  active,
  tone,
  onClick,
  onDoubleClick,
  titleAttr,
  focused,
  compactHa = true,
  badgeText,
  trailing,
  slider,
}) => {
  if (ecoStyle === 'mihome') {
    return (
      <div
        role="button"
        tabIndex={0}
        aria-pressed={active}
        data-device-kind={deviceKind}
        className={`sh-mi-card ${active ? `is-on ${MI_CARD_TONE[tone]}` : ''} ${focused ? 'is-focused' : ''}`}
        onClick={onClick}
        onDoubleClick={onDoubleClick}
        onKeyDown={(e) => handleCardKeyDown(e, onClick)}
        title={titleAttr}
      >
        <div className="sh-mi-card-top">
          <span className={`sh-mi-badge ${active ? MI_BADGE_TONE[tone] : ''}`}>{icon}</span>
          <div className="sh-mi-card-top-right">
            {trailing}
            <MiTogglePill checked={active} tone={tone} />
          </div>
        </div>
        <div className="sh-mi-card-body">
          <span className="sh-mi-card-title" title={titleAttr ?? title}>
            {title}
          </span>
          <span className="sh-mi-card-sub">{subtitle}</span>
        </div>
      </div>
    );
  }

  if (ecoStyle === 'applehome') {
    return (
      <div
        role="button"
        tabIndex={0}
        aria-pressed={active}
        data-device-kind={deviceKind}
        className={`sh-ah-tile ${active ? 'is-active' : ''} ${focused ? 'is-focused' : ''}`}
        onClick={onClick}
        onDoubleClick={onDoubleClick}
        onKeyDown={(e) => handleCardKeyDown(e, onClick)}
        title={titleAttr}
      >
        <div className="sh-ah-tile-top">
          <span className={`sh-ah-orb ${active ? AH_ORB_TONE[tone] : ''}`}>{icon}</span>
          {trailing ?? (active && badgeText ? <span className="sh-ah-pill-badge">{badgeText}</span> : null)}
        </div>
        <div className="sh-ah-tile-text">
          <span className="sh-ah-tile-name" title={titleAttr ?? title}>
            {title}
          </span>
          <span className="sh-ah-tile-status">{subtitle}</span>
        </div>
      </div>
    );
  }

  // Home Assistant Mushroom Entity Tile
  const haTone = HA_TONE[tone];
  const isCompact = compactHa && !slider && !trailing;
  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={active}
      data-device-kind={deviceKind}
      className={`sh-ha-tile ${isCompact ? 'sh-ha-tile-compact' : ''} ${active ? `is-on ${haTone}` : ''}`}
      onClick={onClick}
      onDoubleClick={onDoubleClick}
      onKeyDown={(e) => handleCardKeyDown(e, onClick)}
      title={titleAttr}
    >
      {isCompact ? (
        <>
          <span className={`sh-ha-icon ${active ? haTone : ''}`}>
            {icon}
            <span className={`sh-ha-state-dot ${active ? haTone : ''}`} />
          </span>
          <div className="sh-ha-tile-meta">
            <span className="sh-ha-tile-name" title={titleAttr ?? title}>
              {title}
            </span>
            <span className="sh-ha-tile-sub">{subtitle}</span>
          </div>
        </>
      ) : (
        <>
          <div className="sh-ha-tile-head">
            <span className={`sh-ha-icon ${active ? haTone : ''}`}>
              {icon}
              <span className={`sh-ha-state-dot ${active ? haTone : ''}`} />
            </span>
            <div className="sh-ha-tile-meta">
              <span className="sh-ha-tile-name" title={titleAttr ?? title}>
                {title}
              </span>
              <span className="sh-ha-tile-sub">{subtitle}</span>
            </div>
            {trailing}
          </div>
          {slider}
        </>
      )}
    </div>
  );
};

const EcoAcCard: React.FC<{
  ecoStyle: SmartPanelEcoStyle;
  ac: SmartAcState;
  onToggleAc: (id: string) => void;
  onChangeAc: (id: string, patch: { targetTemp?: number; mode?: AcMode }) => void;
}> = ({ ecoStyle, ac, onToggleAc, onChangeAc }) => {
  const tone: EcoTone = ac.mode === 'heat' ? 'orange' : ac.mode === 'fan' ? 'green' : 'blue';
  const statusText = ac.on ? `${AC_MODE_META[ac.mode].label} · ${ac.targetTemp}°C` : '已关闭';
  const modeButtons = (btnCls: string) =>
    AC_MODE_ORDER.map((mode) => (
      <button
        key={mode}
        type="button"
        aria-pressed={ac.mode === mode}
        className={`${btnCls} ${ac.mode === mode ? 'active' : ''}`}
        onClick={(e) => {
          e.stopPropagation();
          onChangeAc(ac.id, { mode });
        }}
      >
        {AC_MODE_META[mode].label}
      </button>
    ));

  if (ecoStyle === 'mihome') {
    return (
      <div
        role="button"
        tabIndex={0}
        aria-pressed={ac.on}
        data-device-kind="ac"
        className={`sh-mi-climate-card ${ac.on ? 'is-on' : ''}`}
        onClick={() => onToggleAc(ac.id)}
        onKeyDown={(e) => handleCardKeyDown(e, () => onToggleAc(ac.id))}
      >
        <div className="sh-mi-climate-head">
          <div className="sh-mi-climate-left">
            <span className={`sh-mi-badge ${ac.on ? MI_BADGE_TONE[tone] : ''}`}>
              <AirVent size={15} />
            </span>
            <div className="sh-mi-card-body">
              <span className="sh-mi-card-title">{ac.name}</span>
              <span className="sh-mi-card-sub">{statusText}</span>
            </div>
          </div>
          <MiTogglePill checked={ac.on} tone={tone} />
        </div>
        {ac.on && (
          <div className="sh-mi-climate-controls" onClick={stopEvent} onPointerDown={stopEvent} onKeyDown={stopEvent}>
            <StepperButtons
              ecoStyle="mihome"
              value={ac.targetTemp}
              unit="°C"
              decLabel="降低温度"
              incLabel="升高温度"
              onStep={(d) => onChangeAc(ac.id, { targetTemp: clamp(ac.targetTemp + d, 16, 30) })}
            />
            <div className="sh-mi-mode-pills" role="group" aria-label="空调模式">
              {modeButtons('sh-mi-mode-pill')}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (ecoStyle === 'applehome') {
    return (
      <div
        role="button"
        tabIndex={0}
        aria-pressed={ac.on}
        data-device-kind="ac"
        className={`sh-ah-tile sh-ah-tile-wide ${ac.on ? 'is-active' : ''}`}
        onClick={() => onToggleAc(ac.id)}
        onKeyDown={(e) => handleCardKeyDown(e, () => onToggleAc(ac.id))}
      >
        <div className="sh-ah-wide-head">
          <span className={`sh-ah-orb ${ac.on ? AH_ORB_TONE[tone] : ''}`}>
            <AirVent size={16} />
          </span>
          <div className="sh-ah-tile-text">
            <span className="sh-ah-tile-name">{ac.name}</span>
            <span className="sh-ah-tile-status">{statusText}</span>
          </div>
          {ac.on && (
            <StepperButtons
              ecoStyle="applehome"
              value={ac.targetTemp}
              showValue={false}
              decLabel="降低温度"
              incLabel="升高温度"
              onStep={(d) => onChangeAc(ac.id, { targetTemp: clamp(ac.targetTemp + d, 16, 30) })}
            />
          )}
        </div>
        {ac.on && (
          <div className="sh-ah-mode-row" onClick={stopEvent} onPointerDown={stopEvent} onKeyDown={stopEvent}>
            {modeButtons('sh-ah-mode-pill')}
          </div>
        )}
      </div>
    );
  }

  const haTone = HA_TONE[tone];
  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={ac.on}
      data-device-kind="ac"
      className={`sh-ha-tile ${ac.on ? `is-on ${haTone}` : ''}`}
      onClick={() => onToggleAc(ac.id)}
      onKeyDown={(e) => handleCardKeyDown(e, () => onToggleAc(ac.id))}
    >
      <div className="sh-ha-tile-head">
        <span className={`sh-ha-icon ${ac.on ? haTone : ''}`}>
          <AirVent size={15} />
          <span className={`sh-ha-state-dot ${ac.on ? haTone : ''}`} />
        </span>
        <div className="sh-ha-tile-meta">
          <span className="sh-ha-tile-name">{ac.name}</span>
          <span className="sh-ha-tile-sub">{statusText}</span>
        </div>
        {ac.on && (
          <StepperButtons
            ecoStyle="ha"
            value={ac.targetTemp}
            decLabel="降低温度"
            incLabel="升高温度"
            onStep={(d) => onChangeAc(ac.id, { targetTemp: clamp(ac.targetTemp + d, 16, 30) })}
          />
        )}
      </div>
      {ac.on && (
        <div className="sh-ha-mode-bar" onClick={stopEvent} onPointerDown={stopEvent} onKeyDown={stopEvent}>
          {modeButtons('sh-ha-mode-btn')}
        </div>
      )}
    </div>
  );
};

export const SmartPanelEcoBody: React.FC<{ ecoStyle: SmartPanelEcoStyle; vm: SmartPanelViewModel }> = ({
  ecoStyle,
  vm,
}) => {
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

  const isHa = ecoStyle === 'ha';
  const gridCls = ecoStyle === 'mihome' ? 'sh-mi-grid' : ecoStyle === 'applehome' ? 'sh-ah-grid' : 'sh-ha-grid-2';
  const stackCls = ecoStyle === 'mihome' ? 'sh-mi-stack' : ecoStyle === 'applehome' ? 'sh-ah-stack' : 'sh-ha-stack';
  const paneCls = ecoStyle === 'mihome' ? 'sh-mi-pane' : ecoStyle === 'applehome' ? 'sh-ah-pane' : 'sh-ha-pane';
  const primaryLight =
    smartState.lights.find((l) => l.on && l.roomId.includes('living')) ??
    smartState.lights.find((l) => l.on) ??
    smartState.lights[0] ??
    null;
  const primaryAc =
    smartState.acs.find((a) => a.on && a.roomId.includes('living')) ??
    smartState.acs.find((a) => a.on) ??
    smartState.acs.find((a) => a.roomId.includes('living')) ??
    smartState.acs[0] ??
    null;
  const primaryCurtain =
    smartState.curtains.find((c) => c.roomId.includes('living')) ?? smartState.curtains[0] ?? null;
  const primaryPurifier = airPurifiers[0] ?? null;
  const primaryLock = smartState.security.locks[0] ?? null;
  const armMode = smartState.security.armMode;
  const hasExtraDevices =
    smartState.garageDoors.length > 0 || smartState.evChargers.length > 0 || smartState.tvs.length > 0;

  // HA 标志性顶部高密度 Mushroom Chips 状态条
  const haChipsBar = isHa ? (
    <div className="sh-ha-chips" data-slot="ha-chips-bar" role="group" aria-label="状态摘要">
      <button
        type="button"
        className={`sh-ha-chip ${litTotalUnits > 0 ? 'is-amber' : ''}`}
        onClick={() => onChangeTab('lighting')}
      >
        <Lightbulb size={11} />
        <span>
          {litTotalUnits}/{totalLightUnits}
        </span>
      </button>
      <button type="button" className="sh-ha-chip is-blue" onClick={() => onChangeTab('devices')}>
        <Thermometer size={11} />
        <span>{avgIndoorTempC.toFixed(1)}°</span>
      </button>
      {onToggleWifiCoverage && (
        <button
          type="button"
          data-device-kind="wifi"
          aria-pressed={wifiCoverageVisible}
          className={`sh-ha-chip ${wifiCoverageVisible ? 'is-blue' : ''}`}
          onClick={onToggleWifiCoverage}
        >
          <Wifi size={11} />
          <span>Wi-Fi</span>
        </button>
      )}
      <button
        type="button"
        className={`sh-ha-chip ${armMode === 'disarmed' ? '' : 'is-green'}`}
        onClick={() => onSetArmMode(cycleArmMode(armMode))}
      >
        <Shield size={11} />
        <span>{ARM_MODE_SHORT[armMode]}</span>
      </button>
    </div>
  ) : null;

  const sceneStrip = onApplyScene ? (
    <div
      className={ecoStyle === 'mihome' ? 'sh-mi-scenes' : ecoStyle === 'applehome' ? 'sh-ah-scenes' : 'sh-ha-scenes'}
      role="group"
      aria-label="快捷场景"
    >
      {QUICK_SCENES.map((sc) => {
        const active = smartState.activeScene === sc.id;
        return (
          <button
            key={sc.id}
            type="button"
            data-scene-id={sc.id}
            aria-pressed={active}
            className={`${ecoStyle === 'mihome' ? 'sh-mi-scene-pill' : ecoStyle === 'applehome' ? 'sh-ah-scene-chip' : 'sh-ha-scene-chip'} ${active ? 'is-active' : ''}`}
            onClick={() => onApplyScene(sc.id)}
          >
            {ecoStyle === 'applehome' ? (
              <span className={`sh-ah-scene-orb is-${sc.accent}`}>
                <SceneGlyph id={sc.id} size={11} />
              </span>
            ) : (
              <SceneGlyph id={sc.id} size={11} />
            )}
            <span>{sc.label}</span>
          </button>
        );
      })}
    </div>
  ) : null;

  if (activeTab === 'overview') {
    const anyLightOn = litTotalUnits > 0;
    const anyCurtainOpen = smartState.curtains.some((c) => c.openPercent > 0);
    const anyFloorHeatOn = activeFloorHeatingCount > 0;
    const activeFhTemp =
      smartState.floorHeating.find((f) => f.on)?.targetTemp ?? smartState.floorHeating[0]?.targetTemp ?? 24;
    const avgBrightness = anyLightOn
      ? Math.round(
          smartState.lights.filter((l) => l.on).reduce((s, l) => s + l.brightness, 0) /
            Math.max(1, smartState.lights.filter((l) => l.on).length)
        )
      : 0;

    if (isHa) {
      return (
        <div className={`sh-tab-pane ${paneCls}`} data-panel-tab="overview">
          {haChipsBar}
          {sceneStrip}
          <div className="sh-ha-stack">
            {primaryLight && (
              <EcoDeviceCard
                ecoStyle="ha"
                deviceKind="light"
                icon={<Lightbulb size={15} />}
                title={`${formatLightDisplayName(primaryLight, roomMetricById)}主照明`}
                subtitle={
                  primaryLight.on
                    ? `${primaryLight.brightness}% · ${primaryLight.kelvin}K · 全屋 ${litTotalUnits}/${totalLightUnits}`
                    : `已关闭 · 全屋 ${litTotalUnits}/${totalLightUnits}`
                }
                active={primaryLight.on}
                tone="amber"
                compactHa={false}
                onClick={() => onToggleLight(primaryLight.id)}
                trailing={
                  <div className="sh-ha-inline-actions" onClick={stopEvent} onPointerDown={stopEvent} onKeyDown={stopEvent}>
                    <button
                      type="button"
                      className={`sh-ha-mini-pill ${allLightsOn ? 'is-active' : ''}`}
                      onClick={() => onToggleAllLights(true)}
                    >
                      全开
                    </button>
                    <button
                      type="button"
                      className={`sh-ha-mini-pill ${allLightsOff ? 'is-active' : ''}`}
                      onClick={() => onToggleAllLights(false)}
                    >
                      全关
                    </button>
                  </div>
                }
                slider={
                  primaryLight.on ? (
                    <div className="sh-ha-slider-wrap" onClick={stopEvent} onPointerDown={stopEvent} onKeyDown={stopEvent}>
                      <input
                        type="range"
                        className="sh-ha-bar-slider is-amber"
                        aria-label="主照明亮度"
                        min={10}
                        max={100}
                        value={primaryLight.brightness}
                        style={{ '--sh-pct': `${((primaryLight.brightness - 10) / 90) * 100}%` } as React.CSSProperties}
                        onChange={(e) => onChangeLight(primaryLight.id, { brightness: Number(e.target.value) })}
                      />
                    </div>
                  ) : null
                }
              />
            )}

            {primaryAc && <EcoAcCard ecoStyle="ha" ac={primaryAc} onToggleAc={onToggleAc} onChangeAc={onChangeAc} />}

            {primaryCurtain && (
              <EcoDeviceCard
                ecoStyle="ha"
                deviceKind="curtain"
                icon={<Blinds size={15} />}
                title={primaryCurtain.name}
                subtitle={primaryCurtain.openPercent > 0 ? `开度 ${primaryCurtain.openPercent}%` : '已闭合 · 0%'}
                active={primaryCurtain.openPercent > 0}
                tone="green"
                compactHa={false}
                onClick={() => onChangeCurtain(primaryCurtain.id, primaryCurtain.openPercent > 0 ? 0 : 100)}
                slider={
                  <div className="sh-ha-slider-wrap" onClick={stopEvent} onPointerDown={stopEvent} onKeyDown={stopEvent}>
                    <input
                      type="range"
                      className="sh-ha-bar-slider is-green"
                      aria-label={`${primaryCurtain.name}开度`}
                      min={0}
                      max={100}
                      step={5}
                      value={primaryCurtain.openPercent}
                      style={{ '--sh-pct': `${primaryCurtain.openPercent}%` } as React.CSSProperties}
                      onChange={(e) => onChangeCurtain(primaryCurtain.id, Number(e.target.value))}
                    />
                  </div>
                }
              />
            )}

            <div className="sh-ha-grid-2">
              {smartState.floorHeating.length > 0 && (
                <EcoDeviceCard
                  ecoStyle="ha"
                  deviceKind="floor-heating"
                  icon={<Flame size={15} />}
                  title="水地暖"
                  subtitle={anyFloorHeatOn ? `${activeFhTemp}°C` : '关闭'}
                  active={anyFloorHeatOn}
                  tone="orange"
                  onClick={() => onToggleAllFloorHeating(!anyFloorHeatOn)}
                />
              )}
              {primaryPurifier && onToggleAppliance && (
                <EcoDeviceCard
                  ecoStyle="ha"
                  deviceKind="air-purifier"
                  icon={<Wind size={15} />}
                  title="新风净化"
                  subtitle={primaryPurifier.on ? `PM ${primaryPurifier.pm25 ?? 12}` : '待机'}
                  active={primaryPurifier.on}
                  tone="green"
                  onClick={() => onToggleAppliance(primaryPurifier.id)}
                />
              )}
              {onToggleWifiCoverage && (
                <EcoDeviceCard
                  ecoStyle="ha"
                  deviceKind="wifi"
                  icon={<Wifi size={15} />}
                  title="Wi-Fi 7"
                  subtitle={wifiCoverageVisible ? '覆盖开' : '隐藏'}
                  active={wifiCoverageVisible}
                  tone="blue"
                  onClick={onToggleWifiCoverage}
                />
              )}
              {onToggleTranslucent && (
                <EcoDeviceCard
                  ecoStyle="ha"
                  deviceKind="wall-translucent"
                  icon={<Layers size={15} />}
                  title="透视墙"
                  subtitle={translucentMode ? '玻璃墙' : '实体墙'}
                  active={translucentMode}
                  tone="indigo"
                  onClick={onToggleTranslucent}
                />
              )}
            </div>
          </div>
        </div>
      );
    }

    // Mi Home & Apple Home Overview
    return (
      <div className={`sh-tab-pane ${paneCls}`} data-panel-tab="overview">
        {sceneStrip}
        <div className={gridCls}>
          {primaryLight && (
            <EcoDeviceCard
              ecoStyle={ecoStyle}
              deviceKind="light"
              icon={<Lightbulb size={15} />}
              title={ecoStyle === 'applehome' ? '全屋灯光' : '全屋照明'}
              subtitle={
                anyLightOn
                  ? ecoStyle === 'applehome'
                    ? `开启 · ${avgBrightness}%`
                    : `已开 ${litTotalUnits}/${totalLightUnits} 路`
                  : '关闭'
              }
              active={anyLightOn}
              tone="amber"
              badgeText={`${litTotalUnits}/${totalLightUnits}`}
              onClick={() => onToggleAllLights(!anyLightOn)}
            />
          )}

          {ecoStyle === 'applehome' && primaryAc && (
            <EcoDeviceCard
              ecoStyle="applehome"
              deviceKind="ac"
              icon={<AirVent size={16} />}
              title={primaryAc.name.replace(/中央/, '')}
              subtitle={primaryAc.on ? `${AC_MODE_META[primaryAc.mode].label} · ${primaryAc.targetTemp}°C` : '关闭'}
              active={primaryAc.on}
              tone={primaryAc.mode === 'heat' ? 'red' : 'blue'}
              onClick={() => onToggleAc(primaryAc.id)}
              trailing={
                primaryAc.on ? (
                  <StepperButtons
                    ecoStyle="applehome"
                    value={primaryAc.targetTemp}
                    showValue={false}
                    decLabel="降低温度"
                    incLabel="升高温度"
                    onStep={(d) => onChangeAc(primaryAc.id, { targetTemp: clamp(primaryAc.targetTemp + d, 16, 30) })}
                  />
                ) : null
              }
            />
          )}

          {primaryCurtain && (
            <EcoDeviceCard
              ecoStyle={ecoStyle}
              deviceKind="curtain"
              icon={<Blinds size={15} />}
              title={ecoStyle === 'applehome' ? '电动窗帘' : '智能窗帘'}
              subtitle={anyCurtainOpen ? `已开启 · ${primaryCurtain.openPercent}%` : '已闭合'}
              active={anyCurtainOpen}
              tone="green"
              onClick={() => onToggleAllCurtains(anyCurtainOpen ? 0 : 100)}
            />
          )}

          {smartState.floorHeating.length > 0 && (
            <EcoDeviceCard
              ecoStyle={ecoStyle}
              deviceKind="floor-heating"
              icon={<Flame size={15} />}
              title={ecoStyle === 'applehome' ? '水地暖' : '全屋地暖'}
              subtitle={anyFloorHeatOn ? `采暖 · ${activeFhTemp}°C` : '关闭'}
              active={anyFloorHeatOn}
              tone="red"
              onClick={() => onToggleAllFloorHeating(!anyFloorHeatOn)}
            />
          )}

          {primaryPurifier && onToggleAppliance && (
            <EcoDeviceCard
              ecoStyle={ecoStyle}
              deviceKind="air-purifier"
              icon={<Wind size={15} />}
              title="新风净化"
              subtitle={primaryPurifier.on ? `PM2.5 ${primaryPurifier.pm25 ?? 12}` : '待机'}
              active={primaryPurifier.on}
              tone="cyan"
              onClick={() => onToggleAppliance(primaryPurifier.id)}
            />
          )}

          {onToggleWifiCoverage && (
            <EcoDeviceCard
              ecoStyle={ecoStyle}
              deviceKind="wifi"
              icon={<Wifi size={15} />}
              title="Wi-Fi 7"
              subtitle={wifiCoverageVisible ? '覆盖已开' : '已隐藏'}
              active={wifiCoverageVisible}
              tone={ecoStyle === 'mihome' ? 'green' : 'blue'}
              onClick={onToggleWifiCoverage}
            />
          )}

          {onToggleTranslucent && (
            <EcoDeviceCard
              ecoStyle={ecoStyle}
              deviceKind="wall-translucent"
              icon={<Layers size={15} />}
              title={ecoStyle === 'applehome' ? '建筑墙体' : '透视墙体'}
              subtitle={translucentMode ? '透明玻璃墙' : '实体建筑墙'}
              active={translucentMode}
              tone={ecoStyle === 'applehome' ? 'indigo' : 'blue'}
              onClick={onToggleTranslucent}
            />
          )}

          {ecoStyle === 'applehome' && primaryLock && (
            <EcoDeviceCard
              ecoStyle="applehome"
              deviceKind="lock"
              icon={primaryLock.locked ? <Lock size={15} /> : <Unlock size={15} />}
              title={primaryLock.name}
              subtitle={primaryLock.locked ? '已反锁' : '未上锁'}
              active={primaryLock.locked}
              tone={primaryLock.locked ? 'green' : 'amber'}
              onClick={() => onToggleLock(primaryLock.id)}
            />
          )}
        </div>

        {ecoStyle === 'mihome' && primaryAc && (
          <EcoAcCard ecoStyle="mihome" ac={primaryAc} onToggleAc={onToggleAc} onChangeAc={onChangeAc} />
        )}

        {ecoStyle === 'mihome' && primaryLock && (
          <div
            role="button"
            tabIndex={0}
            aria-pressed={primaryLock.locked}
            data-device-kind="lock"
            className="sh-mi-wide-row is-on"
            onClick={() => onToggleLock(primaryLock.id)}
            onKeyDown={(e) => handleCardKeyDown(e, () => onToggleLock(primaryLock.id))}
          >
            <div className="sh-mi-climate-left">
              <span className={`sh-mi-badge ${primaryLock.locked ? 'is-green' : 'is-amber'}`}>
                {primaryLock.locked ? <Lock size={14} /> : <Unlock size={14} />}
              </span>
              <div className="sh-mi-card-body">
                <span className="sh-mi-card-title">{primaryLock.name}</span>
                <span className="sh-mi-card-sub">
                  {primaryLock.locked ? '安全已反锁' : '未上锁'} · 电量 {primaryLock.batteryPct}%
                </span>
              </div>
            </div>
            <MiTogglePill checked={primaryLock.locked} tone="green" />
          </div>
        )}
      </div>
    );
  }

  if (activeTab === 'lighting') {
    const focusedLight = !isHa && focusedLightId ? smartState.lights.find((l) => l.id === focusedLightId && l.on) ?? null : null;
    const focusedStrip = !isHa && focusedStripId ? smartState.lightStrips.find((s) => s.id === focusedStripId && s.on) ?? null : null;

    return (
      <div className={`sh-tab-pane ${paneCls}`} data-panel-tab="lighting">
        {haChipsBar}
        <div className="sh-group">
          <div className="sh-section-bar">
            <span className="sh-section-title">
              照明 · {litTotalUnits}/{totalLightUnits}
            </span>
            <div className="sh-quick-actions">
              <button
                type="button"
                className={`sh-mini-action ${allLightsOn ? 'is-active' : ''}`}
                onClick={() => {
                  setFocusedLightId(null);
                  setFocusedStripId(null);
                  onToggleAllLights(true);
                }}
              >
                全开
              </button>
              <span className="sh-action-sep" aria-hidden="true">·</span>
              <button
                type="button"
                className={`sh-mini-action ${allLightsOff ? 'is-active' : ''}`}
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

          <div className={isHa ? stackCls : gridCls}>
            {smartState.lights.map((light) => {
              const displayName = formatLightDisplayName(light, roomMetricById);
              const isFocused = focusedLight?.id === light.id;
              const toggle = () => {
                onToggleLight(light.id);
                setFocusedStripId(null);
                setFocusedLightId(light.on ? null : light.id);
              };
              return (
                <EcoDeviceCard
                  key={light.id}
                  ecoStyle={ecoStyle}
                  deviceKind="light"
                  icon={<Lightbulb size={15} />}
                  title={displayName}
                  subtitle={light.on ? `${light.brightness}% · ${light.kelvin}K` : '已关'}
                  active={light.on}
                  tone="amber"
                  focused={isFocused}
                  compactHa={false}
                  titleAttr={`${light.name}（单击开关）`}
                  onClick={toggle}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    onSelectRoom(light.roomId);
                  }}
                  trailing={
                    light.on ? (
                      isHa ? (
                        <div className="sh-ha-kelvin-mini" onClick={stopEvent} onPointerDown={stopEvent} onKeyDown={stopEvent}>
                          {KELVIN_PRESETS.map((preset) => (
                            <button
                              key={preset.kelvin}
                              type="button"
                              aria-label={`${preset.label} ${preset.kelvin}K`}
                              aria-pressed={getClosestKelvinPreset(light.kelvin) === preset.kelvin}
                              className={`sh-ha-mini-pill ${getClosestKelvinPreset(light.kelvin) === preset.kelvin ? 'is-active' : ''}`}
                              onClick={() => onChangeLight(light.id, { kelvin: preset.kelvin })}
                            >
                              {preset.label}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <button
                          type="button"
                          className={`${ecoStyle === 'applehome' ? 'sh-ah-tune-btn' : 'sh-micro-icon-btn'} ${isFocused ? 'is-active' : ''}`}
                          aria-label={`调光${displayName}`}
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
                      )
                    ) : null
                  }
                  slider={
                    isHa && light.on ? (
                      <div className="sh-ha-slider-wrap" onClick={stopEvent} onPointerDown={stopEvent} onKeyDown={stopEvent}>
                        <input
                          type="range"
                          className="sh-ha-bar-slider is-amber"
                          aria-label={`${displayName}亮度`}
                          min={10}
                          max={100}
                          value={light.brightness}
                          style={{ '--sh-pct': `${((light.brightness - 10) / 90) * 100}%` } as React.CSSProperties}
                          onChange={(e) => onChangeLight(light.id, { brightness: Number(e.target.value) })}
                        />
                      </div>
                    ) : null
                  }
                />
              );
            })}
          </div>

          {focusedLight && (
            <LightFinetuneStrip
              name={formatLightDisplayName(focusedLight, roomMetricById)}
              kelvinGroupLabel="快捷色温"
              brightness={focusedLight.brightness}
              kelvin={focusedLight.kelvin}
              onChange={(patch) => onChangeLight(focusedLight.id, patch)}
            />
          )}
        </div>

        {smartState.lightStrips.length > 0 && (
          <div className="sh-group">
            <div className="sh-section-bar">
              <span className="sh-section-title">
                氛围灯带 · {litStripsCount}/{smartState.lightStrips.length}
              </span>
            </div>
            <div className={isHa ? stackCls : gridCls}>
              {smartState.lightStrips.map((strip) => {
                const label = strip.eeveePointId ? strip.name : (STRIP_ZONE_SHORT[strip.zone] ?? '展柜灯带');
                const isFocused = focusedStrip?.id === strip.id;
                const toggle = () => {
                  onToggleLightStrip(strip.id);
                  setFocusedLightId(null);
                  setFocusedStripId(strip.on ? null : strip.id);
                };
                return (
                  <EcoDeviceCard
                    key={strip.id}
                    ecoStyle={ecoStyle}
                    deviceKind="light-strip"
                    icon={<Sparkles size={14} />}
                    title={label}
                    subtitle={strip.on ? `${strip.brightness}% · ${strip.kelvin}K` : '已关'}
                    active={strip.on}
                    tone="amber"
                    focused={isFocused}
                    compactHa={false}
                    onClick={toggle}
                    trailing={
                      !isHa && strip.on ? (
                        <button
                          type="button"
                          className={`${ecoStyle === 'applehome' ? 'sh-ah-tune-btn' : 'sh-micro-icon-btn'} ${isFocused ? 'is-active' : ''}`}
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
                      ) : null
                    }
                    slider={
                      isHa && strip.on ? (
                        <div className="sh-ha-slider-wrap" onClick={stopEvent} onPointerDown={stopEvent} onKeyDown={stopEvent}>
                          <input
                            type="range"
                            className="sh-ha-bar-slider is-amber"
                            aria-label={`${label}亮度`}
                            min={10}
                            max={100}
                            value={strip.brightness}
                            style={{ '--sh-pct': `${((strip.brightness - 10) / 90) * 100}%` } as React.CSSProperties}
                            onChange={(e) => onChangeLightStrip(strip.id, { brightness: Number(e.target.value) })}
                          />
                        </div>
                      ) : null
                    }
                  />
                );
              })}
            </div>
            {focusedStrip && (
              <LightFinetuneStrip
                name={focusedStrip.eeveePointId ? focusedStrip.name : (STRIP_ZONE_SHORT[focusedStrip.zone] ?? '灯带')}
                kelvinGroupLabel="灯带色温"
                brightness={focusedStrip.brightness}
                kelvin={focusedStrip.kelvin}
                onChange={(patch) => onChangeLightStrip(focusedStrip.id, patch)}
              />
            )}
          </div>
        )}
      </div>
    );
  }

  // Devices Tab
  const armPillCls = ecoStyle === 'mihome' ? 'sh-mi-mode-pill' : ecoStyle === 'applehome' ? 'sh-ah-seg-pill' : 'sh-ha-mini-pill';
  const armWrapCls = ecoStyle === 'mihome' ? 'sh-mi-mode-pills' : ecoStyle === 'applehome' ? 'sh-ah-seg-group' : 'sh-ha-inline-actions';
  const armActiveCls = ecoStyle === 'ha' ? 'is-active' : 'active';

  return (
    <div className={`sh-tab-pane ${paneCls}`} data-panel-tab="devices">
      {haChipsBar}

      {smartState.acs.length > 0 && (
        <div className="sh-group">
          <div className="sh-section-bar">
            <span className="sh-section-title">{isHa ? 'Climate · 空调' : '空调温控'}</span>
          </div>
          <div className={stackCls}>
            {smartState.acs.map((ac) => (
              <EcoAcCard key={ac.id} ecoStyle={ecoStyle} ac={ac} onToggleAc={onToggleAc} onChangeAc={onChangeAc} />
            ))}
          </div>
        </div>
      )}

      {smartState.floorHeating.length > 0 && (
        <div className="sh-group">
          <div className="sh-section-bar">
            <span className="sh-section-title">{isHa ? 'Heating · 水地暖' : '水地暖'}</span>
            <div className="sh-quick-actions">
              <button
                type="button"
                className={`sh-mini-action ${allFloorHeatingOn ? 'is-active' : ''}`}
                onClick={() => onToggleAllFloorHeating(true)}
              >
                全开
              </button>
              <span className="sh-action-sep" aria-hidden="true">·</span>
              <button
                type="button"
                className={`sh-mini-action ${activeFloorHeatingCount === 0 ? 'is-active' : ''}`}
                onClick={() => onToggleAllFloorHeating(false)}
              >
                全关
              </button>
            </div>
          </div>
          <div className={ecoStyle === 'applehome' ? gridCls : stackCls}>
            {smartState.floorHeating.map((fh) => (
              <EcoDeviceCard
                key={fh.id}
                ecoStyle={ecoStyle}
                deviceKind="floor-heating"
                icon={<Flame size={15} />}
                title={`${fh.name.replace(/地暖$/, '')}地暖`}
                subtitle={fh.on ? `采暖 · ${fh.targetTemp}°C` : '已关'}
                active={fh.on}
                tone="red"
                compactHa={false}
                onClick={() => onToggleFloorHeating(fh.id)}
                trailing={
                  fh.on ? (
                    <StepperButtons
                      ecoStyle={ecoStyle}
                      value={fh.targetTemp}
                      decLabel={`降低${fh.name}温度`}
                      incLabel={`升高${fh.name}温度`}
                      onStep={(d) => onChangeFloorHeatingTemp(fh.id, fh.targetTemp + d)}
                    />
                  ) : null
                }
              />
            ))}
          </div>
        </div>
      )}

      {smartState.curtains.length > 0 && (
        <div className="sh-group">
          <div className="sh-section-bar">
            <span className="sh-section-title">{isHa ? 'Cover · 窗帘' : '电动窗帘'}</span>
            <div className="sh-quick-actions">
              <button
                type="button"
                className={`sh-mini-action ${allCurtainsOpen ? 'is-active-cool' : ''}`}
                onClick={() => onToggleAllCurtains(100)}
              >
                全开
              </button>
              <span className="sh-action-sep" aria-hidden="true">·</span>
              <button
                type="button"
                className={`sh-mini-action ${allCurtainsClosed ? 'is-active' : ''}`}
                onClick={() => onToggleAllCurtains(0)}
              >
                全关
              </button>
            </div>
          </div>
          <div className={isHa ? stackCls : gridCls}>
            {smartState.curtains.map((curtain) => {
              const isOpen = curtain.openPercent > 0;
              return (
                <EcoDeviceCard
                  key={curtain.id}
                  ecoStyle={ecoStyle}
                  deviceKind="curtain"
                  icon={<Blinds size={15} />}
                  title={curtain.name}
                  subtitle={isOpen ? `开度 ${curtain.openPercent}%` : '已闭合'}
                  active={isOpen}
                  tone="green"
                  compactHa={false}
                  onClick={() => onChangeCurtain(curtain.id, isOpen ? 0 : 100)}
                  slider={
                    isHa ? (
                      <div className="sh-ha-slider-wrap" onClick={stopEvent} onPointerDown={stopEvent} onKeyDown={stopEvent}>
                        <input
                          type="range"
                          className="sh-ha-bar-slider is-green"
                          aria-label={`${curtain.name}开度`}
                          min={0}
                          max={100}
                          step={5}
                          value={curtain.openPercent}
                          style={{ '--sh-pct': `${curtain.openPercent}%` } as React.CSSProperties}
                          onChange={(e) => onChangeCurtain(curtain.id, Number(e.target.value))}
                        />
                      </div>
                    ) : null
                  }
                />
              );
            })}
          </div>
        </div>
      )}

      {(airPurifiers.length > 0 || onToggleWifiCoverage || onToggleTranslucent) && (
        <div className="sh-group">
          <div className="sh-section-bar">
            <span className="sh-section-title">{isHa ? 'Environment · 空气与网络' : '空气 · 网络 · 透视'}</span>
          </div>
          <div className={gridCls}>
            {airPurifiers.map((ap) => (
              <EcoDeviceCard
                key={ap.id}
                ecoStyle={ecoStyle}
                deviceKind="air-purifier"
                icon={<Wind size={15} />}
                title="新风净化"
                subtitle={ap.on ? `PM2.5 ${ap.pm25 ?? 12}` : '待机'}
                active={ap.on}
                tone="cyan"
                onClick={() => onToggleAppliance?.(ap.id)}
              />
            ))}
            {onToggleWifiCoverage && (
              <EcoDeviceCard
                ecoStyle={ecoStyle}
                deviceKind="wifi"
                icon={<Wifi size={15} />}
                title="Wi-Fi 7"
                subtitle={wifiCoverageVisible ? '覆盖已开' : '已隐藏'}
                active={wifiCoverageVisible}
                tone={ecoStyle === 'mihome' ? 'green' : 'blue'}
                onClick={onToggleWifiCoverage}
              />
            )}
            {onToggleTranslucent && (
              <EcoDeviceCard
                ecoStyle={ecoStyle}
                deviceKind="wall-translucent"
                icon={<Layers size={15} />}
                title="透视墙体"
                subtitle={translucentMode ? '玻璃墙' : '实体墙'}
                active={translucentMode}
                tone={ecoStyle === 'mihome' ? 'blue' : 'indigo'}
                onClick={onToggleTranslucent}
              />
            )}
          </div>
        </div>
      )}

      <div className="sh-group">
        <div className="sh-section-bar">
          <span className="sh-section-title">{isHa ? 'Security · 安防' : '门锁 · 安防'}</span>
          <div className={armWrapCls} role="group" aria-label="布防模式">
            {ARM_MODE_OPTIONS.map((opt) => (
              <button
                key={opt.mode}
                type="button"
                aria-pressed={armMode === opt.mode}
                className={`${armPillCls} ${armMode === opt.mode ? armActiveCls : ''}`}
                onClick={() => onSetArmMode(opt.mode)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
        <div className={gridCls}>
          {smartState.security.locks.map((lock) => (
            <EcoDeviceCard
              key={lock.id}
              ecoStyle={ecoStyle}
              deviceKind="lock"
              icon={lock.locked ? <Lock size={14} /> : <Unlock size={14} />}
              title={lock.name}
              subtitle={lock.locked ? '已反锁' : '未上锁'}
              active={lock.locked}
              tone={lock.locked ? 'green' : 'amber'}
              onClick={() => onToggleLock(lock.id)}
            />
          ))}
          {smartState.security.cameras.map((cam) => (
            <EcoDeviceCard
              key={cam.id}
              ecoStyle={ecoStyle}
              deviceKind="camera"
              icon={<Video size={14} />}
              title={cam.name}
              subtitle={cam.on ? '巡航中' : '休眠'}
              active={cam.on}
              tone={ecoStyle === 'mihome' ? 'blue' : 'indigo'}
              onClick={() => onToggleCamera(cam.id)}
            />
          ))}
        </div>
      </div>

      {hasExtraDevices && (
        <div className="sh-group">
          <div className="sh-section-bar">
            <span className="sh-section-title">{isHa ? 'Entities · 设施' : '设施 · 影音'}</span>
          </div>
          <div className={gridCls}>
            {smartState.garageDoors.map((gd) => {
              const isOpen = gd.openPercent > 50;
              return (
                <EcoDeviceCard
                  key={gd.id}
                  ecoStyle={ecoStyle}
                  deviceKind="garage-door"
                  icon={<Warehouse size={14} />}
                  title={gd.name || '车库门'}
                  subtitle={isOpen ? '已开启' : '已关闭'}
                  active={isOpen}
                  tone={isHa ? 'indigo' : 'amber'}
                  onClick={() => onChangeGarageDoor?.(gd.id, isOpen ? 0 : 100)}
                />
              );
            })}
            {smartState.evChargers.map((ch) => (
              <EcoDeviceCard
                key={ch.id}
                ecoStyle={ecoStyle}
                deviceKind="ev-charger"
                icon={<Zap size={14} />}
                title={ch.name || '充电桩'}
                subtitle={ch.charging ? `${ch.powerKw || ch.ratedKw || 11}kW` : `待机 ${ch.socPct}%`}
                active={ch.charging}
                tone="green"
                onClick={() => onToggleEvCharger?.(ch.id, ch.ratedKw || 11)}
              />
            ))}
            {smartState.tvs.map((tv) => (
              <EcoDeviceCard
                key={tv.id}
                ecoStyle={ecoStyle}
                deviceKind="tv"
                icon={<Tv size={14} />}
                title={tv.name}
                subtitle={tv.on ? '已开启' : '待机'}
                active={tv.on}
                tone={ecoStyle === 'applehome' ? 'indigo' : 'amber'}
                onClick={() => onToggleTv(tv.id)}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
