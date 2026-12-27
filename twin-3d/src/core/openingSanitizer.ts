import type { OpeningSpec, OpeningType } from './types';

export interface ClippedWallOpening {
  opening: OpeningSpec;
  dim: { width: number; height: number; sillHeight: number };
  s0: number;
  s1: number;
  y0: number;
  y1: number;
}

const OPENING_OVERLAP_PRIORITY: Readonly<Record<OpeningType, number>> = {
  garage_door: 80,
  entry_door: 70,
  sliding_door: 60,
  interior_door: 50,
  bay_window: 40,
  floor_window: 35,
  standard_window: 30,
  archway: 20,
};

const MIN_OPENING_SPAN_MM = 180;
const PIER_GAP_MM = 12;

/**
 * 清洗单面墙体上经端点裁切后的门窗洞口集合：
 * 1. 按建筑优先级去重/消解同墙水平重叠（防止重复门套穿模与自交墙体挤出失败）；
 * 2. 将每个洞口的有效宽高严格收敛到真实墙洞范围 [s0, s1] × [y0, fullHeightMm]，
 *    防止靠墙角/窄墙的门框与异步 GLB 门扇越界穿出转角墙体或戳破墙顶。
 */
export function sanitizeClippedWallOpenings(
  raw: ReadonlyArray<ClippedWallOpening>,
  fullHeightMm: number
): ClippedWallOpening[] {
  if (raw.length === 0) return [];

  const ranked = raw
    .map((item, idx) => ({ item, idx, prio: OPENING_OVERLAP_PRIORITY[item.opening.type] ?? 10 }))
    .sort((a, b) => {
      if (b.prio !== a.prio) return b.prio - a.prio;
      const wDiff = (b.item.s1 - b.item.s0) - (a.item.s1 - a.item.s0);
      if (Math.abs(wDiff) > 1) return wDiff;
      return a.idx - b.idx;
    });

  const accepted: ClippedWallOpening[] = [];
  for (const { item } of ranked) {
    let s0 = item.s0;
    let s1 = item.s1;
    let drop = false;
    for (const kept of accepted) {
      const overlapStart = Math.max(s0, kept.s0);
      const overlapEnd = Math.min(s1, kept.s1);
      const overlap = overlapEnd - overlapStart;
      if (overlap <= 0) continue;

      const minWidth = Math.min(s1 - s0, kept.s1 - kept.s0);
      const contained = s0 >= kept.s0 - 8 && s1 <= kept.s1 + 8;
      // 实质性重叠（重影门/重复门洞）直接丢弃低优先级洞口；微小边缘贴靠则保留 12mm 墙垛安全退让
      if (contained || overlap > 80 || overlap > minWidth * 0.3) {
        drop = true;
        break;
      }
      if (s0 < kept.s0 && s1 <= kept.s1) {
        s1 = kept.s0 - PIER_GAP_MM;
      } else if (s0 >= kept.s0 && s1 > kept.s1) {
        s0 = kept.s1 + PIER_GAP_MM;
      } else {
        drop = true;
        break;
      }
    }
    if (drop || s1 - s0 < MIN_OPENING_SPAN_MM) continue;

    const effectiveWidth = Math.max(120, Math.min(item.dim.width, Math.round(s1 - s0)));
    const maxAvailHeight = Math.max(200, Math.round(fullHeightMm - item.y0));
    const effectiveHeight = Math.max(200, Math.min(item.dim.height, maxAvailHeight));
    accepted.push({
      opening: item.opening,
      dim: { width: effectiveWidth, height: effectiveHeight, sillHeight: item.dim.sillHeight },
      s0,
      s1,
      y0: item.y0,
      y1: item.y0 + effectiveHeight,
    });
  }

  return accepted.sort((a, b) => a.s0 - b.s0);
}
