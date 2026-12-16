import * as THREE from 'three';
import type { AssetDefinition, PoweredFxCategoryId } from '../core/types';
import { getAssetDefinition } from './registry';
import { POWERED_FX_CATEGORIES } from './poweredEffects';

export interface LabShowcaseSlot {
  slotId: string;
  asset: AssetDefinition;
  categoryId: PoweredFxCategoryId;
  categoryOrder: number;
  categoryTitle: string;
  gridCol: number;
  gridRow: number;
  worldX: number;
  worldZ: number;
  mountY: number;
  scaleFactor: number;
  plinthKind: 'round' | 'wide';
  focusDistance: number;
}

export interface ShowcaseEntry {
  assetId: string;
  categoryId: PoweredFxCategoryId;
  mountY: number;
  scaleFactor?: number;
  plinthKind?: 'round' | 'wide';
  focusDistance?: number;
}

const GRID_COLS = 4, CELL_SPACING_X = 3.05, CELL_SPACING_Z = 3.1;

export function buildLabSlots(entries: ShowcaseEntry[]): LabShowcaseSlot[] {
  const catMap = new Map(POWERED_FX_CATEGORIES.map((c) => [c.id, c]));
  const totalRows = Math.ceil(entries.length / GRID_COLS);
  const slots: LabShowcaseSlot[] = [];
  entries.forEach((entry, idx) => {
    const asset = getAssetDefinition(entry.assetId), cat = catMap.get(entry.categoryId);
    if (!asset || !cat) return;
    const col = idx % GRID_COLS, row = Math.floor(idx / GRID_COLS);
    slots.push({
      slotId: `${entry.categoryId}_${entry.assetId}`, asset, categoryId: entry.categoryId,
      categoryOrder: cat.order, categoryTitle: cat.titleZh, gridCol: col, gridRow: row,
      worldX: (col - (GRID_COLS - 1) * 0.5) * CELL_SPACING_X,
      worldZ: (row - (totalRows - 1) * 0.5) * CELL_SPACING_Z,
      mountY: entry.mountY, scaleFactor: entry.scaleFactor ?? 1,
      plinthKind: entry.plinthKind ?? 'round', focusDistance: entry.focusDistance ?? 2.45,
    });
  });
  return slots;
}

const details: Record<string, [THREE.Vector3Tuple, THREE.Vector3Tuple]> = {
  ac_wall_indoor: [[0, 1.2, 0.48], [1.64, 1.04, 2.73]],
  air_purifier: [[0, 0.82, 0], [1.04, 0.86, 2.98]],
  fridge_double: [[0, 0.74, 0.18], [1.24, 0.55, 2.94]],
  curtain_motor: [[0, 0.72, -0.19], [0.9, 0.47, 2.97]],
  ev_charger_wallbox: [[0.08, 0.68, -0.12], [0.79, 0.42, 2.17]],
  range_hood: [[0, 0.86, 0], [0.92, 0.65, 2.22]],
  washer_dryer: [[0, 0.86, 0.30], [1.18, 0.56, 2.75]],
  tv_wall: [[0, 0.55, -0.22], [0.69, 0.23, 2.05]],
  smart_lock_hardware: [[0.272, 0.88, 0.055], [0.22, 0.05, 0.65]],
  switch_quad: [[0, 0.78, -0.23], [0.13, 0.07, 0.55]],
  smart_panel_10: [[0, 0.78, -0.23], [0.24, 0.1, 0.98]],
  smart_panel_4: [[0, 0.78, -0.23], [0.13, 0.07, 0.55]],
  smart_speaker: [[0, 0.3, 0], [0.58, 0.44, 1.26]],
  wifi_ac_router: [[0, 0.43, -0.19], [0.74, 1.12, 1.89]],
  spotlight_fixture: [[0, 0.66, 0], [1.02, 0.35, 2.69]],
  smart_camera: [[0, -0.032, 0.012], [0.16, -0.10, 0.28]],
  toilet_standard: [[0, 0.44, 0.36], [1.32, 0.72, 1.94]],
  shower_set: [[0, 0.56, -0.08], [0.95, 0.2, 2.1]],
  pantry_shelving: [[0, 1.08, 0.21], [1.38, 0.52, 2.65]],
  entry_steps: [[0, 0.34, 0.04], [1.65, 1.08, 2.52]],
  garage_door_double: [[0, 1.15, -0.05], [2.25, 0.78, 5.2]],
  outdoor_dining_table: [[0, 0.38, 0], [1.68, 1.02, 2.3]],
  outdoor_armchair: [[0, 0.4, 0], [0.92, 0.56, 1.28]],
  outdoor_table_round: [[0, 0.24, 0], [0.82, 0.48, 1.12]],
  patio_lounge_chair: [[0, 0.42, 0], [1.55, 0.92, 2.15]],
  courtyard_tree: [[0, 1.55, 0], [2.45, 1.45, 3.65]],
  patio_umbrella: [[0, 1.38, 0], [2.5, 1.45, 3.65]],
  arch_column: [[0, 1.4, 0], [1.45, 0.78, 2.75]],
  outdoor_garden_light: [[0, 0.38, 0], [0.58, 0.44, 0.96]],
  raised_garden_bed: [[0, 0.28, 0], [1.42, 1.08, 2.02]],
  stepping_stones: [[0, 0.04, 0], [1.55, 1.52, 2.25]],
  bathtub: [[0, 0.3, 0], [1.32, 0.96, 1.85]],
  double_vanity: [[0, 0.96, 0.22], [1.25, 0.54, 2.48]],
  bathroom_vanity: [[0, 0.46, 0.22], [0.95, 0.52, 1.45]],
  mirror_cabinet: [[0, 0.38, 0.08], [0.64, 0.24, 1.38]],
  elevator_door: [[0, 1.16, 0.09], [0.95, 0.36, 2.75]],
  closet_island: [[0, 0.44, 0], [1.32, 0.92, 1.88]],
  activity_table: [[0, 0.38, 0], [1.75, 1.05, 2.45]],
};

export function showcaseFrame(slot: LabShowcaseSlot, aspect: number) {
  const { worldX, worldZ, asset, focusDistance: d } = slot;
  const detail = details[asset.id];
  const pool = asset.id === 'swimming_pool', car = asset.id === 'car_sedan';
  const target = new THREE.Vector3(worldX, 0, worldZ), offset = new THREE.Vector3();
  if (detail) {
    target.add(new THREE.Vector3(...detail[0]));
    offset.set(...detail[1]);
  } else {
    target.y = pool ? 0.24 : car ? 0.38 : Math.max(0.48, slot.mountY + 0.35);
    offset.set(d * 0.64, pool ? 1.55 : car ? 1.02 : 1.15, d);
  }
  const width = asset.id === 'smart_lock_hardware'
    ? 0.19
    : asset.id === 'curtain_motor' ? 1.48 * slot.scaleFactor : (asset.defaultSize.width * slot.scaleFactor) / 1000;
  const minDistance = width / (Math.max(aspect, 0.1) * 0.52);
  if (offset.length() < minDistance) offset.setLength(minDistance);
  return { position: offset.add(target), target };
}

export function studioBackdrop() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createRadialGradient(256, 230, 0, 256, 230, 359);
  gradient.addColorStop(0, '#232b38');
  gradient.addColorStop(0.6, '#111721');
  gradient.addColorStop(1, '#080b12');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 512, 512);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
