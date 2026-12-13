import type { SmartHomeState } from '../smart/smartHomeTypes';
import type { DeviceShowcaseSnapshot } from './deviceShowcaseState';
import type { DirectDeviceControls } from './HudOverlay';

export interface ShowcaseAdjustmentsProps {
  snapshot: DeviceShowcaseSnapshot;
  smartState: SmartHomeState;
  controls?: Pick<DirectDeviceControls, 'onChangeAc' | 'onChangeLight' | 'onChangeLightStrip'>;
}

export function ShowcaseAdjustments({ snapshot, smartState, controls }: ShowcaseAdjustmentsProps) {
  if (!controls || !snapshot.canToggle || !snapshot.togglePlan) return null;
  const { commands } = snapshot.togglePlan;
  const first = commands[0];
  if (first?.type === 'ac') {
    const unit = smartState.acs.find((entry) => entry.id === first.id);
    if (!unit) return null;
    return (
      <section className="dsm-adjust" aria-label="空调调节">
        <section className="dsm-modes" aria-label="运行模式">
          {([['cool', '制冷'], ['heat', '制热'], ['fan', '送风']] as const).map(([mode, label]) => (
            <button key={mode} type="button" aria-pressed={unit.mode === mode}
              onClick={() => controls.onChangeAc(unit.id, { mode })}>{label}</button>
          ))}
        </section>
        {unit.mode !== 'fan' && (
          <label>温度
            <input type="range" aria-label="温度" min={16} max={30} value={unit.targetTemp}
              onChange={(event) => controls.onChangeAc(unit.id, { targetTemp: event.target.valueAsNumber })} />
            <output>{unit.targetTemp}°C</output>
          </label>
        )}
      </section>
    );
  }
  if (!snapshot.fxMeta?.kelvin || (first?.type !== 'light' && first?.type !== 'light_strip')) return null;
  const strip = first.type === 'light_strip';
  const light = (strip ? smartState.lightStrips : smartState.lights).find((entry) => entry.id === first.id);
  if (!light) return null;
  function adjust(patch: { brightness?: number; kelvin?: number }) {
    for (const command of commands) {
      if (command.type === 'light') controls?.onChangeLight(command.id, patch);
      if (command.type === 'light_strip') controls?.onChangeLightStrip(command.id, patch);
    }
  }
  return (
    <section className="dsm-adjust" aria-label="照明调节">
      <label>亮度
        <input type="range" aria-label="亮度" min={0} max={100} value={light.on ? light.brightness : 0}
          onChange={(event) => adjust({ brightness: event.target.valueAsNumber })} />
        <output>{light.on ? light.brightness : 0}%</output>
      </label>
      <label>色温
        <input className="dsm-spectrum" type="range" aria-label="色温" min={2700} max={strip ? 5000 : 6000} step={100} value={light.kelvin}
          onChange={(event) => adjust({ kelvin: event.target.valueAsNumber })} />
        <output>{light.kelvin} K</output>
      </label>
    </section>
  );
}
