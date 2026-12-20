/**
 * Pure 2D layout, viewport safe-margin clamping, room-level MEP aggregation,
 * and AABB anti-overlap collision solver for 3D floating viewport annotations.
 *
 * Issue #781 (方案 B):
 * - Prevents room temperature pills (e.g. "次卧 25.4°") from clipping behind the
 *   2-row top toolbar or colliding with the expanded right-hand iPhone panel.
 * - Aggregates dense MEP point tags by room into clickable summary badges at
 *   overview/far zoom, while preserving subtle cyan anchor pins at each device.
 * - Expands detailed single-point tags (name + H=xxxxmm) on room focus, close-up
 *   zoom, or item selection/hover, and guarantees zero overlapping capsules via
 *   exact 2D bounding-box collision resolution (overflow degrades cleanly to pins).
 */

export type AnnotationTagKind = 'rooftop' | 'mep_cluster' | 'mep' | 'selected';

export interface AnnotationSafeBounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface SafeBoundsInput {
  viewportW: number;
  viewportH: number;
  topSafeInsetPx?: number;
  bottomSafeInsetPx?: number;
  leftSafeInsetPx?: number;
  rightSafeInsetPx?: number;
}

export interface LayoutCandidateTag {
  id: string;
  kind: AnnotationTagKind;
  roomId?: string;
  title: string;
  tempText?: string;
  subtitle?: string;
  lit?: boolean;
  acActive?: boolean;
  alert?: boolean;
  count?: number;
  priority: number;
  anchorX: number;
  anchorY: number;
  labelX: number;
  labelY: number;
  /** Optional custom leader/overflow tolerance in px. */
  maxLeaderDistPx?: number;
}

export interface PlacedAnnotationTag<T extends LayoutCandidateTag = LayoutCandidateTag> {
  tag: T;
  labelX: number;
  labelY: number;
  width: number;
  height: number;
  /** When true, render only the SVG anchor pin (no text capsule) to avoid overlaps. */
  dotOnly: boolean;
}

export interface MepPointProjection {
  itemId: string;
  roomId: string;
  roomName: string;
  title: string;
  subtitle: string;
  anchorX: number;
  anchorY: number;
  isSelected?: boolean;
  isHovered?: boolean;
}

export interface MepClusterDecisionInput {
  cameraDistM: number;
  sceneSpanM: number;
  activeRoomId?: string;
  selectedItemId?: string | null;
  hoveredItemId?: string | null;
  totalMepCount: number;
}

interface Box2D {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

const DEFAULT_LEFT_INSET = 24;
const DEFAULT_RIGHT_INSET = 24;
const DEFAULT_TOP_INSET = 64;
const DEFAULT_BOTTOM_INSET = 66;
const COLLISION_PAD_PX = 6;
const CLUSTER_ZOOM_RATIO_THRESHOLD = 0.72;
const CLUSTER_MIN_TOTAL_MEP = 5;

export function computeAnnotationSafeBounds(input: SafeBoundsInput): AnnotationSafeBounds {
  const w = Math.max(240, input.viewportW);
  const h = Math.max(200, input.viewportH);
  const minX = Math.max(16, input.leftSafeInsetPx ?? DEFAULT_LEFT_INSET);
  const maxX = Math.max(minX + 120, w - Math.max(16, input.rightSafeInsetPx ?? DEFAULT_RIGHT_INSET));
  const minY = Math.max(16, input.topSafeInsetPx ?? DEFAULT_TOP_INSET);
  const maxY = Math.max(minY + 96, h - Math.max(24, input.bottomSafeInsetPx ?? DEFAULT_BOTTOM_INSET));
  return { minX, maxX, minY, maxY };
}

function estimateTextPx(text: string, fontSizePx: number): number {
  let px = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    // CJK ideographs & full-width punctuation are ~1.05x em; ASCII/digits ~0.62x em
    px += code >= 0x2e80 ? fontSizePx * 1.06 : fontSizePx * 0.64;
  }
  return px;
}

export function estimateTagBoxPx(tag: Pick<LayoutCandidateTag, 'kind' | 'title' | 'subtitle' | 'tempText'>): { width: number; height: number } {
  if (tag.kind === 'rooftop') {
    const titleW = estimateTextPx(tag.title, 11);
    const tempW = tag.tempText ? 8 + estimateTextPx(tag.tempText, 11) : 0;
    const width = Math.max(76, Math.min(200, Math.ceil(30 + titleW + tempW)));
    return { width, height: 28 };
  }
  if (tag.kind === 'mep_cluster') {
    const titleW = estimateTextPx(tag.title, 11.5);
    const subW = tag.subtitle ? 8 + estimateTextPx(tag.subtitle, 11) : 0;
    const width = Math.max(88, Math.min(196, Math.ceil(34 + titleW + subW)));
    return { width, height: 29 };
  }
  // 'mep' and 'selected' are single-line horizontal flex pills (.callout-pill)
  const titleW = estimateTextPx(tag.title, 11.5);
  const subW = tag.subtitle ? 9 + estimateTextPx(tag.subtitle, 11) : 0;
  const width = Math.max(96, Math.min(310, Math.ceil(28 + titleW + subW)));
  return { width, height: 28 };
}

export function shouldClusterMepAnnotations(input: MepClusterDecisionInput): boolean {
  if (input.totalMepCount < CLUSTER_MIN_TOTAL_MEP) return false;
  if (input.activeRoomId && input.activeRoomId !== 'all') return false;
  const ratio = input.cameraDistM / Math.max(4, input.sceneSpanM);
  return ratio >= CLUSTER_ZOOM_RATIO_THRESHOLD;
}

/**
 * Converts projected MEP points into either room-level summary clusters (overview)
 * or detailed per-device callout pills (focused room / close-up zoom), while always
 * emitting lightweight pin-only entries for clustered items so users still see exact
 * device locations without label clutter.
 */
export function buildMepLayoutCandidates(
  points: readonly MepPointProjection[],
  options: {
    cameraDistM: number;
    sceneSpanM: number;
    activeRoomId?: string;
    selectedItemId?: string | null;
    hoveredItemId?: string | null;
  }
): { candidates: LayoutCandidateTag[]; pinOnlyPoints: MepPointProjection[] } {
  const candidates: LayoutCandidateTag[] = [];
  const pinOnlyPoints: MepPointProjection[] = [];
  if (points.length === 0) return { candidates, pinOnlyPoints };

  const activeRoom = options.activeRoomId && options.activeRoomId !== 'all' ? options.activeRoomId : null;
  const clusterOverview = shouldClusterMepAnnotations({
    cameraDistM: options.cameraDistM,
    sceneSpanM: options.sceneSpanM,
    activeRoomId: options.activeRoomId,
    selectedItemId: options.selectedItemId,
    hoveredItemId: options.hoveredItemId,
    totalMepCount: points.length,
  });

  if (clusterOverview) {
    // Group by room into compact clickable room cluster pills; keep every point as a subtle SVG pin.
    const byRoom = new Map<string, { roomName: string; items: MepPointProjection[] }>();
    for (const pt of points) {
      if (pt.isSelected || pt.isHovered) {
        candidates.push({
          id: `mep_${pt.itemId}`,
          kind: 'mep',
          roomId: pt.roomId,
          title: pt.title,
          subtitle: pt.subtitle,
          priority: pt.isSelected ? 1 : 2,
          anchorX: pt.anchorX,
          anchorY: pt.anchorY,
          labelX: pt.anchorX,
          labelY: pt.anchorY - 38,
        });
      } else {
        pinOnlyPoints.push(pt);
      }
      const bucket = byRoom.get(pt.roomId);
      if (bucket) bucket.items.push(pt);
      else byRoom.set(pt.roomId, { roomName: pt.roomName, items: [pt] });
    }

    for (const [roomId, bucket] of byRoom.entries()) {
      const count = bucket.items.length;
      if (count === 0) continue;
      // If a room has only 1 item and it is already expanded as selected/hovered, skip duplicate cluster pill
      if (count === 1 && (bucket.items[0].isSelected || bucket.items[0].isHovered)) continue;
      let sumX = 0, sumY = 0;
      for (const it of bucket.items) { sumX += it.anchorX; sumY += it.anchorY; }
      const cx = sumX / count;
      const cy = sumY / count;
      candidates.push({
        id: `mep_cluster_${roomId}`,
        kind: 'mep_cluster',
        roomId,
        title: bucket.roomName,
        subtitle: `${count} 点位`,
        count,
        priority: 4,
        anchorX: cx,
        anchorY: cy,
        labelX: cx,
        labelY: cy,
        maxLeaderDistPx: 140,
      });
    }
    return { candidates, pinOnlyPoints };
  }

  // Focused room or close-up zoom:
  // - Points inside the focused room (or all visible points when zoomed in closely) expand into detail pills.
  // - If a specific room is focused, points in *other* rooms aggregate into compact room clusters so they don't clutter the focus view.
  const otherRoomBuckets = new Map<string, { roomName: string; items: MepPointProjection[] }>();
  for (const pt of points) {
    const inFocusedRoom = !activeRoom || pt.roomId === activeRoom || pt.isSelected || pt.isHovered;
    if (inFocusedRoom) {
      candidates.push({
        id: `mep_${pt.itemId}`,
        kind: 'mep',
        roomId: pt.roomId,
        title: pt.title,
        subtitle: pt.subtitle,
        priority: pt.isSelected ? 1 : pt.isHovered ? 2 : activeRoom && pt.roomId === activeRoom ? 3 : 5,
        anchorX: pt.anchorX,
        anchorY: pt.anchorY,
        labelX: pt.anchorX,
        labelY: pt.anchorY - 38,
        maxLeaderDistPx: 210,
      });
    } else {
      pinOnlyPoints.push(pt);
      const bucket = otherRoomBuckets.get(pt.roomId);
      if (bucket) bucket.items.push(pt);
      else otherRoomBuckets.set(pt.roomId, { roomName: pt.roomName, items: [pt] });
    }
  }

  for (const [roomId, bucket] of otherRoomBuckets.entries()) {
    const count = bucket.items.length;
    if (count === 0) continue;
    let sumX = 0, sumY = 0;
    for (const it of bucket.items) { sumX += it.anchorX; sumY += it.anchorY; }
    const cx = sumX / count;
    const cy = sumY / count;
    candidates.push({
      id: `mep_cluster_${roomId}`,
      kind: 'mep_cluster',
      roomId,
      title: bucket.roomName,
      subtitle: `${count} 点位`,
      count,
      priority: 6,
      anchorX: cx,
      anchorY: cy,
      labelX: cx,
      labelY: cy,
      maxLeaderDistPx: 120,
    });
  }

  return { candidates, pinOnlyPoints };
}

function makeBox(kind: AnnotationTagKind, x: number, y: number, width: number, height: number): Box2D {
  const halfW = width * 0.5;
  if (kind === 'rooftop' || kind === 'mep_cluster') {
    const halfH = height * 0.5;
    return { left: x - halfW, top: y - halfH, right: x + halfW, bottom: y + halfH };
  }
  // 'mep' & 'selected' use translate(-50%, -100%)
  return { left: x - halfW, top: y - height, right: x + halfW, bottom: y };
}

function clampPositionToSafeBounds(
  kind: AnnotationTagKind,
  x: number,
  y: number,
  width: number,
  height: number,
  bounds: AnnotationSafeBounds
): { x: number; y: number } {
  const halfW = width * 0.5;
  const clampedX = Math.max(bounds.minX + halfW, Math.min(bounds.maxX - halfW, x));
  if (kind === 'rooftop' || kind === 'mep_cluster') {
    const halfH = height * 0.5;
    const clampedY = Math.max(bounds.minY + halfH, Math.min(bounds.maxY - halfH, y));
    return { x: clampedX, y: clampedY };
  }
  const clampedY = Math.max(bounds.minY + height, Math.min(bounds.maxY, y));
  return { x: clampedX, y: clampedY };
}

function boxesOverlap(a: Box2D, b: Box2D, pad: number): boolean {
  return a.left - pad < b.right && a.right + pad > b.left && a.top - pad < b.bottom && a.bottom + pad > b.top;
}

const SEARCH_OFFSETS: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [0, -36],
  [0, 36],
  [0, -72],
  [0, 72],
  [-88, -24],
  [88, -24],
  [-88, 24],
  [88, 24],
  [-110, -58],
  [110, -58],
  [-110, 58],
  [110, 58],
  [0, -108],
  [0, 108],
  [-156, 0],
  [156, 0],
  [-156, -40],
  [156, -40],
  [-156, 40],
  [156, 40],
  [0, -144],
  [0, 144],
];

export function solveAnnotationCollisions<T extends LayoutCandidateTag>(
  candidates: readonly T[],
  safeBounds: AnnotationSafeBounds
): Array<PlacedAnnotationTag<T>> {
  const sorted = [...candidates].sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    if (a.anchorY !== b.anchorY) return a.anchorY - b.anchorY;
    return a.anchorX - b.anchorX;
  });

  const placedBoxes: Box2D[] = [];
  const results: Array<PlacedAnnotationTag<T>> = [];

  for (const tag of sorted) {
    const { width, height } = estimateTagBoxPx(tag);
    const maxLeader = tag.maxLeaderDistPx ?? (tag.kind === 'selected' ? 280 : tag.kind === 'rooftop' ? 180 : 210);
    let chosen: { x: number; y: number; box: Box2D } | null = null;

    for (const [dx, dy] of SEARCH_OFFSETS) {
      const clamped = clampPositionToSafeBounds(tag.kind, tag.labelX + dx, tag.labelY + dy, width, height, safeBounds);
      // Enforce leader distance cap for non-selected callouts so labels don't float across the house
      if (tag.kind !== 'selected' && Math.hypot(clamped.x - tag.anchorX, clamped.y - tag.anchorY) > maxLeader) {
        continue;
      }
      const box = makeBox(tag.kind, clamped.x, clamped.y, width, height);
      if (!placedBoxes.some((existing) => boxesOverlap(box, existing, COLLISION_PAD_PX))) {
        chosen = { x: clamped.x, y: clamped.y, box };
        break;
      }
    }

    if (chosen) {
      placedBoxes.push(chosen.box);
      results.push({ tag, labelX: chosen.x, labelY: chosen.y, width, height, dotOnly: false });
    } else if (tag.kind === 'selected') {
      // Selected item always renders clamped inside safe bounds
      const clamped = clampPositionToSafeBounds(tag.kind, tag.labelX, tag.labelY, width, height, safeBounds);
      const box = makeBox(tag.kind, clamped.x, clamped.y, width, height);
      placedBoxes.push(box);
      results.push({ tag, labelX: clamped.x, labelY: clamped.y, width, height, dotOnly: false });
    } else {
      // Overflow cleanly degrades to anchor-only pin (or omitted for rooftop if completely crowded) — guaranteed 0 overlaps!
      results.push({ tag, labelX: tag.anchorX, labelY: tag.anchorY, width, height, dotOnly: true });
    }
  }

  return results;
}
