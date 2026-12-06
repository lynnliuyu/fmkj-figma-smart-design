import { ROOM_PRESETS } from './roomPresets';
import type { ZonePresetDefinition } from '../core/types';

export const ALL_ZONE_PRESETS: ZonePresetDefinition[] = [...ROOM_PRESETS];

const presetMap = new Map<string, ZonePresetDefinition>();
for (const preset of ALL_ZONE_PRESETS) {
  presetMap.set(preset.id, preset);
}

export function getZonePreset(presetId: string): ZonePresetDefinition | undefined {
  return presetMap.get(presetId);
}
