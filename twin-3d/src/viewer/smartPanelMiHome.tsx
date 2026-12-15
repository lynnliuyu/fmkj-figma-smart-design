import React from 'react';
import {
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
  LogOut,
  Moon,
  Sun,
  Thermometer,
  Wifi,
  Wind,
} from 'lucide-react';
import {
  buildTopRoomLightClusters,
  deriveEcoSummary,
  EcoDevicesTab,
  EcoLightingTab,
  type SmartPanelViewModel,
} from './smartPanelShared';

const MI_NAV = [
  { id: 'overview' as const, label: '场景' },
  { id: 'lighting' as const, label: '灯光' },
  { id: 'devices' as const, label: '设备' },
];

const MI_SCENES = [
  { id: 'away' as const, label: '离家', icon: LogOut, primary: true },
  { id: 'home' as const, label: '回家', icon: Home, primary: true },
  { id: 'cinema' as const, label: '影院', icon: Film, primary: false },
  { id: 'bright' as const, label: '会客', icon: Sun, primary: false },
  { id: 'night' as const, label: '起夜', icon: Moon, primary: false },
];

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
    avgIndoorTempC,
    avgHumidityPct,
    wifiCoverageVisible,
    translucentMode,
    onApplyScene,
    onToggleAllLights,
    onToggleLight,
    onChangeLight,
    onToggleAllCurtains,
    onToggleAc,
    onToggleAllFloorHeating,
    onToggleAppliance,
    onToggleWifiCoverage,
    onToggleTranslucent,
  } = vm;
  const { primaryAc, primaryCurtain, primaryPurifier, anyLightOn, anyCurtainOpen, anyFloorHeatOn } = deriveEcoSummary(vm);
  const roomClusters = buildTopRoomLightClusters(smartState, roomMetricById);

  const setRoomLights = (
    lights: SmartPanelViewModel['smartState']['lights'],
    targetOn: boolean,
    patch?: { brightness?: number; kelvin?: number }
  ) => {
    for (const l of lights) {
      if (patch) onChangeLight(l.id, patch);
      else if (l.on !== targetOn) onToggleLight(l.id);
    }
  };

  const statPills = [
    {
      kind: 'ac',
      pressed: primaryAc?.on ?? false,
      dot: Boolean(primaryAc?.on),
      title: '点击开关空调',
      onClick: () => primaryAc && onToggleAc(primaryAc.id),
      icon: <Thermometer size={13} />,
      text: `${avgIndoorTempC.toFixed(1)}°`,
    },
    {
      kind: undefined,
      pressed: undefined,
      dot: true,
      title: '室内相对湿度',
      onClick: () => onChangeTab('devices'),
      icon: <Droplets size={13} />,
      text: `${avgHumidityPct}%`,
    },
    {
      kind: 'air-purifier',
      pressed: primaryPurifier?.on ?? false,
      dot: Boolean(primaryPurifier?.on),
      title: '点击切换新风净化',
      onClick: () => primaryPurifier && onToggleAppliance?.(primaryPurifier.id),
      icon: <Wind size={13} />,
      text: primaryPurifier?.on ? `PM ${primaryPurifier.pm25 ?? 12}` : '净化关',
    },
    {
      kind: 'wifi',
      pressed: wifiCoverageVisible,
      dot: wifiCoverageVisible,
      title: '点击切换 Wi-Fi 7 覆盖',
      onClick: () => onToggleWifiCoverage?.(),
      icon: <Wifi size={13} />,
      text: wifiCoverageVisible ? 'Wi-Fi 7' : '已隐藏',
    },
    {
      kind: 'light',
      pressed: anyLightOn,
      dot: anyLightOn,
      title: '点击全屋开关灯',
      onClick: () => onToggleAllLights(!anyLightOn),
      icon: <Lightbulb size={13} />,
      text: `${litTotalUnits}/${totalLightUnits} 亮`,
    },
    {
      kind: 'curtain',
      pressed: anyCurtainOpen,
      dot: anyCurtainOpen,
      title: '点击开关全屋窗帘',
      onClick: () => onToggleAllCurtains(anyCurtainOpen ? 0 : 100),
      icon: <Blinds size={13} />,
      text: anyCurtainOpen ? `窗帘${primaryCurtain?.openPercent ?? 100}%` : '窗帘关',
    },
    {
      kind: 'floor-heating',
      pressed: anyFloorHeatOn,
      dot: anyFloorHeatOn,
      title: '点击开关全屋水地暖',
      onClick: () => onToggleAllFloorHeating(!anyFloorHeatOn),
      icon: <Flame size={13} />,
      text: anyFloorHeatOn ? '地暖开' : '地暖关',
    },
    {
      kind: 'wall-translucent',
      pressed: translucentMode,
      dot: translucentMode,
      title: '切换透明玻璃墙 / 实体建筑墙',
      onClick: () => onToggleTranslucent?.(),
      icon: <Layers size={13} />,
      text: translucentMode ? '玻璃墙' : '实体墙',
    },
  ];

  return (
    <div className="sh-mi-shell">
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

      <div className="sh-mi-nav" role="tablist" aria-label="米家视图">
        {MI_NAV.map((item) => (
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
            <div className="sh-mi-stat-grid" role="group" aria-label="全屋实时状态">
              {statPills.map((p, idx) => (
                <button
                  key={p.kind ?? `stat-${idx}`}
                  type="button"
                  data-device-kind={p.kind}
                  aria-pressed={p.pressed}
                  className={`sh-mi-stat-pill ${p.dot ? 'has-dot' : ''}`}
                  onClick={p.onClick}
                  title={p.title}
                >
                  {p.icon}
                  <span>{p.text}</span>
                </button>
              ))}
            </div>

            {onApplyScene && (
              <div className="sh-mi-scene-grid" role="group" aria-label="米家快捷情景">
                {MI_SCENES.map((sc) => {
                  const Icon = sc.icon;
                  const active = smartState.activeScene === sc.id;
                  return (
                    <button
                      key={sc.id}
                      type="button"
                      data-scene-id={sc.id}
                      aria-pressed={active}
                      className={`sh-mi-scene-card ${sc.primary ? 'sh-mi-scene-primary' : 'sh-mi-scene-sub'} ${active ? 'is-active' : ''}`}
                      onClick={() => onApplyScene(sc.id)}
                    >
                      <Icon size={sc.primary ? 18 : 15} className="sh-mi-scene-ico" />
                      <span>{sc.label}</span>
                    </button>
                  );
                })}
              </div>
            )}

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

            <div className="sh-mi-room-grid">
              {roomClusters.map((cluster) => (
                <div key={cluster.roomId} className={`sh-mi-room-card ${cluster.litCount > 0 ? 'is-lit' : ''}`}>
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
                      onClick={() =>
                        cluster.isLiving && onApplyScene
                          ? onApplyScene('cinema')
                          : setRoomLights(cluster.lights, true, { brightness: 35, kelvin: 2700 })
                      }
                    >
                      {cluster.isLiving ? (
                        <Film size={12} className="sh-mi-scene-ico" />
                      ) : (
                        <Moon size={12} className="sh-mi-scene-ico" />
                      )}
                      <span>{cluster.isLiving ? '观影光' : '睡前光'}</span>
                    </button>
                    <button type="button" className="sh-mi-room-btn" onClick={() => setRoomLights(cluster.lights, true)}>
                      <Lightbulb size={12} className="sh-mi-scene-ico" />
                      <span>全开</span>
                    </button>
                    <button type="button" className="sh-mi-room-btn" onClick={() => setRoomLights(cluster.lights, false)}>
                      <LightbulbOff size={12} className="sh-mi-scene-ico is-muted" />
                      <span>全关</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeTab === 'lighting' && <EcoLightingTab skin="mihome" vm={vm} />}
        {activeTab === 'devices' && <EcoDevicesTab skin="mihome" vm={vm} />}
      </div>
    </div>
  );
};
