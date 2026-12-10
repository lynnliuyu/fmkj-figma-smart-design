import { COMPACT_PRESET_APT_PLAN } from './compactPresetApt';
import { REFERENCE_RESIDENCE_PLAN } from './referenceResidence';
import { VILLA_GARAGE_180_PLAN } from './villaGarageResidence';
import type { FloorPlanSpec } from '../core/types';

export const DEMO_FLOOR_PLANS: FloorPlanSpec[] = [
  REFERENCE_RESIDENCE_PLAN,
  COMPACT_PRESET_APT_PLAN,
  VILLA_GARAGE_180_PLAN,
];
