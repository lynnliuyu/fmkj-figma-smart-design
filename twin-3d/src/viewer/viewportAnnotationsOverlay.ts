import * as THREE from 'three';
import { mm } from '../core/geometryUtils';
import type { BuiltThreeFloorPlan } from '../core/sceneCompiler';
import type { CompiledFloorPlan } from '../core/types';
import type { BlueprintMorphController } from '../smart/blueprintMorph3D';
import type { SmartHomeState } from '../smart/smartHomeTypes';
import {
  buildMepLayoutCandidates,
  computeAnnotationSafeBounds,
  solveAnnotationCollisions,
  type AnnotationTagKind,
  type LayoutCandidateTag,
  type MepPointProjection,
} from './annotationLayout';

interface PooledLabelNode {
  el: HTMLElement;
  kind: AnnotationTagKind;
  contentKey: string;
  posKey: string;
}
interface PooledSvgNode {
  line: SVGLineElement | null;
  dot: SVGCircleElement;
  posKey: string;
  dotOnly: boolean;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const ROOFTOP_TYPES = new Set(['living', 'living_dining', 'master_bedroom', 'bedroom', 'study', 'dining', 'kitchen']);

export interface AnnotationsOverlayInput {
  svg: SVGSVGElement | null;
  labelRoot: HTMLDivElement | null;
  camera: THREE.PerspectiveCamera;
  target: THREE.Vector3;
  compiled: CompiledFloorPlan;
  smartState: SmartHomeState;
  built: BuiltThreeFloorPlan | null;
  morph: BlueprintMorphController | null;
  viewportW: number;
  viewportH: number;
  showAnnotations: boolean;
  mepHighlight: boolean;
  selectedItemId: string | null;
  activeRoomId?: string;
  hoveredItemId?: string | null;
  topSafeInsetPx?: number;
  bottomSafeInsetPx?: number;
  leftSafeInsetPx?: number;
  rightSafeInsetPx?: number;
  isHeroScrub: boolean;
  isOrbitDragging: boolean;
}

export interface AnnotationsOverlayController {
  update: (input: AnnotationsOverlayInput) => void;
  clear: () => void;
}

export interface MeasuredHudInsets {
  top: number;
  bottom: number;
  right: number;
}

interface QueryableHudDoc {
  querySelector: <T extends Element = HTMLElement>(selector: string) => T | null;
}

export function measureLiveHudInsets(
  viewportW: number,
  viewportH: number,
  doc: QueryableHudDoc | null = typeof document !== 'undefined' ? document : null
): MeasuredHudInsets {
  let top = 64;
  let bottom = 66;
  let right = 24;
  if (!doc) return { top, bottom, right };

  const topBar = doc.querySelector<HTMLElement>('.top-minimal-bar');
  if (topBar) {
    const r = topBar.getBoundingClientRect();
    if (r.height > 4 && r.bottom > 0) {
      if (!topBar.classList.contains('is-design-embed') && r.top < viewportH * 0.45) {
        top = Math.max(top, Math.ceil(r.bottom) + 12);
      } else {
        bottom = Math.max(bottom, Math.ceil(viewportH - r.top) + 12);
      }
    }
  }
  const bottomDock = doc.querySelector<HTMLElement>('.cinema-camera-dock, .cinema-preset-bar, .cinema-dock, .view-preset-dock');
  if (bottomDock) {
    const r = bottomDock.getBoundingClientRect();
    if (r.height > 4 && r.top < viewportH) {
      bottom = Math.max(bottom, Math.ceil(viewportH - r.top) + 12);
    }
  }
  const phoneFrame = doc.querySelector<HTMLElement>('.sh-iphone-frame');
  if (phoneFrame) {
    const r = phoneFrame.getBoundingClientRect();
    if (r.width > 120 && r.left > 0 && r.left < viewportW) {
      const style = typeof window !== 'undefined' ? window.getComputedStyle(phoneFrame) : null;
      if (!style || (style.display !== 'none' && style.visibility !== 'hidden' && Number(style.opacity) > 0.1)) {
        right = Math.max(right, Math.ceil(viewportW - r.left) + 14);
      }
    }
  }
  return { top, bottom, right };
}

export function createAnnotationsOverlayController(): AnnotationsOverlayController {
  const labelPool = new Map<string, PooledLabelNode>();
  const svgPool = new Map<string, PooledSvgNode>();
  const activeLabelIds = new Set<string>();
  const activeSvgIds = new Set<string>();
  const litRooms = new Set<string>();
  const acRooms = new Set<string>();
  const tempVec = new THREE.Vector3();

  let lastOverlayCacheKey = '';
  let lastLabelRootOpacity = '';
  let lastLabelRootDisplay = '';
  let fastW = -1, fastH = -1;
  let fastCx = NaN, fastCy = NaN, fastCz = NaN, fastTx = NaN, fastTy = NaN, fastTz = NaN, fastFov = NaN;
  let fastShowAnn = false, fastMepHi = false;
  let fastSelId: string | null = null, fastHoverId: string | null = null, fastActiveRoom = 'all';
  let fastSmart: SmartHomeState | null = null, fastCompiled: CompiledFloorPlan | null = null;

  let cachedInsets: MeasuredHudInsets = { top: 64, bottom: 66, right: 24 };
  let cachedInsetW = -1, cachedInsetH = -1, cachedInsetSampleAt = 0;

  const resetFastKey = () => { fastW = -1; fastSmart = null; fastCompiled = null; };
  const clear = () => {
    for (const node of labelPool.values()) node.el.remove();
    labelPool.clear();
    for (const node of svgPool.values()) {
      node.line?.remove();
      node.dot.remove();
    }
    svgPool.clear();
    resetFastKey();
  };

  const update = (input: AnnotationsOverlayInput) => {
    const {
      svg, labelRoot, camera, target, compiled: curCompiled, smartState: curSmart, built, morph,
      viewportW: w, viewportH: h, showAnnotations: showAnn, mepHighlight: mepHi,
      selectedItemId: selId, activeRoomId = 'all', hoveredItemId = null,
      isHeroScrub, isOrbitDragging,
    } = input;
    if (!svg || !labelRoot) return;

    const setRootVis = (display: string, opacity?: string) => {
      if (lastLabelRootDisplay !== display) { lastLabelRootDisplay = display; labelRoot.style.display = display; }
      if (opacity !== undefined && lastLabelRootOpacity !== opacity) { lastLabelRootOpacity = opacity; labelRoot.style.opacity = opacity; }
    };

    const morphStatus = morph?.getStatus();
    if (morphStatus && (morphStatus.viewMode === '2d' || ((morphStatus.active || isHeroScrub) && morphStatus.annotationOpacity < 0.05))) {
      if (labelPool.size > 0 || svgPool.size > 0) clear();
      setRootVis('none', '0'); lastOverlayCacheKey = 'hidden'; resetFastKey(); return;
    }
    setRootVis('', morphStatus && (morphStatus.active || isHeroScrub) ? morphStatus.annotationOpacity.toFixed(2) : '1');
    if (!showAnn && !selId && !mepHi) {
      if (labelPool.size > 0 || svgPool.size > 0) clear();
      setRootVis('none'); lastOverlayCacheKey = 'off'; resetFastKey(); return;
    }

    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const sizeChanged = w !== cachedInsetW || h !== cachedInsetH;
    if (sizeChanged || (!isOrbitDragging && nowMs - cachedInsetSampleAt > 500)) {
      cachedInsetW = w;
      cachedInsetH = h;
      cachedInsetSampleAt = nowMs;
      cachedInsets = measureLiveHudInsets(w, h);
    }
    const safeBounds = computeAnnotationSafeBounds({
      viewportW: w,
      viewportH: h,
      topSafeInsetPx: input.topSafeInsetPx ?? cachedInsets.top,
      bottomSafeInsetPx: input.bottomSafeInsetPx ?? cachedInsets.bottom,
      leftSafeInsetPx: input.leftSafeInsetPx,
      rightSafeInsetPx: input.rightSafeInsetPx ?? cachedInsets.right,
    });

    const qCx = Math.round(camera.position.x * 1000), qCy = Math.round(camera.position.y * 1000), qCz = Math.round(camera.position.z * 1000);
    const qTx = Math.round(target.x * 1000), qTy = Math.round(target.y * 1000), qTz = Math.round(target.z * 1000), qFov = Math.round(camera.fov * 100);
    const insetSig = `${Math.round(safeBounds.minY)},${Math.round(safeBounds.maxX)},${Math.round(safeBounds.maxY)}`;
    if (
      w === fastW && h === fastH &&
      qCx === fastCx && qCy === fastCy && qCz === fastCz &&
      qTx === fastTx && qTy === fastTy && qTz === fastTz && qFov === fastFov &&
      showAnn === fastShowAnn && mepHi === fastMepHi &&
      selId === fastSelId && hoveredItemId === fastHoverId && activeRoomId === fastActiveRoom &&
      curSmart === fastSmart && curCompiled === fastCompiled &&
      lastOverlayCacheKey.endsWith(`|${insetSig}`)
    ) return;

    fastW = w; fastH = h; fastCx = qCx; fastCy = qCy; fastCz = qCz;
    fastTx = qTx; fastTy = qTy; fastTz = qTz; fastFov = qFov;
    fastShowAnn = showAnn; fastMepHi = mepHi; fastSelId = selId;
    fastHoverId = hoveredItemId; fastActiveRoom = activeRoomId;
    fastSmart = curSmart; fastCompiled = curCompiled;

    litRooms.clear(); acRooms.clear();
    if (showAnn && !mepHi) {
      for (const l of curSmart.lights) if (l.on) litRooms.add(l.roomId);
      for (const a of curSmart.acs) if (a.on) acRooms.add(a.roomId);
    }

    let smartSig = `${showAnn ? 1 : 0}|${mepHi ? 1 : 0}|${selId ?? ''}|${hoveredItemId ?? ''}|${activeRoomId}|${curSmart.security.activeAlert?.roomId ?? ''}`;
    if (showAnn && !mepHi) {
      for (const r of curCompiled.roomMetrics) {
        const env = curSmart.rooms[r.id];
        smartSig += `|${r.id}:${env ? env.tempC.toFixed(1) : ''}:${litRooms.has(r.id) ? 1 : 0}${acRooms.has(r.id) ? 1 : 0}`;
      }
    }
    const camCacheKey = `${w}x${h}|${qCx},${qCy},${qCz}|${qTx},${qTy},${qTz}|${qFov}|${smartSig}|${insetSig}`;
    if (camCacheKey === lastOverlayCacheKey) return;
    lastOverlayCacheKey = camCacheKey;

    const projectAnchor = (wx: number, wy: number, wz: number) => {
      tempVec.set(wx, wy, wz).project(camera);
      if (tempVec.z < -1 || tempVec.z > 1) return null;
      const sx = (tempVec.x * 0.5 + 0.5) * w;
      const sy = (-tempVec.y * 0.5 + 0.5) * h;
      // Allow anchors slightly above topSafeInset (e.g. near back wall) so the collision solver cleanly nudges their pill below the top toolbar instead of dropping them.
      if (sx < 18 || sx > w - 18 || sy < 24 || sy > h - 24) return null;
      return { anchorX: sx, anchorY: sy };
    };

    const candidates: LayoutCandidateTag[] = [];
    const pinOnlyList: Array<{ id: string; anchorX: number; anchorY: number }> = [];

    if (showAnn && !mepHi) {
      for (const r of curCompiled.roomMetrics) {
        const isAlertRoom = curSmart.security.activeAlert?.roomId === r.id;
        if (!ROOFTOP_TYPES.has(r.type) && !isAlertRoom) continue;
        const p = projectAnchor(mm(r.centroidMm[0]), mm(Math.min(r.ceilingHeightMm, 2500)) + 0.14, mm(r.centroidMm[1]));
        if (!p) continue;
        // Skip rooms whose centroid is hidden directly under the right-hand expanded iPhone panel
        if (p.anchorX > safeBounds.maxX + 26) continue;
        const roomEnv = curSmart.rooms[r.id];
        candidates.push({
          id: `room_${r.id}`,
          kind: 'rooftop',
          roomId: r.id,
          title: r.name,
          tempText: roomEnv ? `${roomEnv.tempC.toFixed(1)}°` : undefined,
          lit: litRooms.has(r.id),
          acActive: acRooms.has(r.id),
          alert: isAlertRoom,
          priority: isAlertRoom ? 2 : 5,
          anchorX: p.anchorX,
          anchorY: p.anchorY,
          labelX: p.anchorX,
          labelY: p.anchorY,
        });
      }
    }

    if (mepHi) {
      const roomNameById = new Map<string, string>(curCompiled.roomMetrics.map((r) => [r.id, r.name]));
      const mepProjections: MepPointProjection[] = [];
      for (const item of curCompiled.resolvedItems) {
        if (
          item.asset.category !== 'mep' ||
          item.asset.mountType === 'ceiling' ||
          Number(item.spec.params?.eeveeStripSegmentIndex ?? 0) > 0 ||
          built?.itemGroups.get(item.spec.id)?.group.visible === false
        ) continue;
        const p = projectAnchor(mm(item.worldCenterMm.x), mm(item.worldCenterMm.y), mm(item.worldCenterMm.z));
        if (!p) continue;
        if (p.anchorX > safeBounds.maxX + 24) continue;
        const roomId = item.spec.roomId ?? 'unassigned';
        mepProjections.push({
          itemId: item.spec.id,
          roomId,
          roomName: roomNameById.get(roomId) ?? '全屋点位',
          title: item.spec.label ?? item.asset.nameZh,
          subtitle: `H=${Math.round(item.elevationMm)}mm`,
          anchorX: p.anchorX,
          anchorY: p.anchorY,
          isSelected: selId === item.spec.id,
          isHovered: hoveredItemId === item.spec.id,
        });
      }

      const cameraDistM = camera.position.distanceTo(target);
      const sceneSpanM = Math.hypot(mm(curCompiled.boundsMm.width), mm(curCompiled.boundsMm.depth));
      const { candidates: mepCandidates, pinOnlyPoints } = buildMepLayoutCandidates(mepProjections, {
        cameraDistM,
        sceneSpanM,
        activeRoomId,
        selectedItemId: selId,
        hoveredItemId,
      });
      for (const c of mepCandidates) candidates.push(c);
      for (const pt of pinOnlyPoints) {
        pinOnlyList.push({ id: `pin_${pt.itemId}`, anchorX: pt.anchorX, anchorY: pt.anchorY });
      }
    }

    if (selId) {
      const sel = curCompiled.resolvedItems.find((i) => i.spec.id === selId);
      const p = sel && projectAnchor(mm(sel.worldCenterMm.x), mm(sel.worldCenterMm.y + sel.size.height * 0.35), mm(sel.worldCenterMm.z));
      const segCount = Number(sel?.spec.params?.eeveeStripSegmentCount ?? 1);
      const totalLenMm = Number(sel?.spec.params?.eeveeStripLengthMm ?? 0);
      const selSub = sel && sel.asset.id === 'light_strip_bar' && totalLenMm > 0
        ? (segCount > 1 ? `${Math.round(totalLenMm)}mm · ${segCount}段` : `${Math.round(totalLenMm)}mm`)
        : sel ? `${sel.size.width}×${sel.size.depth}×${sel.size.height}` : '';
      if (sel && p) {
        // Avoid duplicating a detailed mep pill for the already-selected item
        for (let i = candidates.length - 1; i >= 0; i--) {
          if (candidates[i].id === `mep_${sel.spec.id}`) candidates.splice(i, 1);
        }
        candidates.push({
          id: `sel_${sel.spec.id}`,
          kind: 'selected',
          roomId: sel.spec.roomId,
          title: sel.spec.label ?? sel.asset.nameZh,
          subtitle: selSub,
          priority: 0,
          anchorX: p.anchorX,
          anchorY: p.anchorY,
          labelX: p.anchorX,
          labelY: p.anchorY - 46,
        });
      }
    }

    const placed = solveAnnotationCollisions(candidates, safeBounds);

    activeLabelIds.clear();
    activeSvgIds.clear();
    const mkSpan = (cls?: string) => { const s = document.createElement('span'); if (cls) s.className = cls; return s; };

    const upsertSvgPin = (id: string, axRaw: number, ayRaw: number, lxRaw: number, lyRaw: number, dotOnly: boolean) => {
      activeSvgIds.add(id);
      const ax = Math.round(axRaw * 2) / 2;
      const ay = Math.round(ayRaw * 2) / 2;
      const lx = Math.round(lxRaw * 2) / 2;
      const ly = Math.round(lyRaw * 2) / 2;
      const svgPosKey = dotOnly ? `d:${ax},${ay}` : `l:${ax},${ay},${lx},${ly}`;
      let svgNode = svgPool.get(id);
      if (svgNode && svgNode.dotOnly !== dotOnly) {
        svgNode.line?.remove();
        svgNode.dot.remove();
        svgPool.delete(id);
        svgNode = undefined;
      }
      if (!svgNode) {
        let line: SVGLineElement | null = null;
        if (!dotOnly) {
          line = document.createElementNS(SVG_NS, 'line');
          line.setAttribute('stroke', 'rgba(56, 189, 248, 0.72)');
          line.setAttribute('stroke-width', '1');
          line.setAttribute('stroke-dasharray', '2,2');
          svg.append(line);
        }
        const dot = document.createElementNS(SVG_NS, 'circle');
        dot.setAttribute('r', dotOnly ? '2.6' : '3.2');
        dot.setAttribute('fill', dotOnly ? 'rgba(56, 189, 248, 0.78)' : '#38bdf8');
        if (dotOnly) {
          dot.setAttribute('stroke', 'rgba(10, 18, 30, 0.72)');
          dot.setAttribute('stroke-width', '1');
        }
        svg.append(dot);
        svgNode = { line, dot, posKey: '', dotOnly };
        svgPool.set(id, svgNode);
      }
      if (svgNode.posKey !== svgPosKey) {
        svgNode.posKey = svgPosKey;
        if (svgNode.line) {
          svgNode.line.setAttribute('x1', String(ax));
          svgNode.line.setAttribute('y1', String(ay));
          svgNode.line.setAttribute('x2', String(lx));
          svgNode.line.setAttribute('y2', String(ly));
        }
        svgNode.dot.setAttribute('cx', String(ax));
        svgNode.dot.setAttribute('cy', String(ay));
      }
    };

    for (const p of placed) {
      const t = p.tag;
      if (p.dotOnly) {
        if (t.kind === 'mep') upsertSvgPin(t.id, t.anchorX, t.anchorY, t.anchorX, t.anchorY, true);
        continue;
      }

      activeLabelIds.add(t.id);
      const qx = isOrbitDragging ? Math.round(p.labelX) : Math.round(p.labelX * 2) / 2;
      const qy = isOrbitDragging ? Math.round(p.labelY) : Math.round(p.labelY * 2) / 2;
      const posKey = `${qx},${qy}`;
      const isCentered = t.kind === 'rooftop' || t.kind === 'mep_cluster';

      let pooled = labelPool.get(t.id);
      if (!pooled || pooled.kind !== t.kind) {
        pooled?.el.remove();
        const isButton = t.kind === 'rooftop' || t.kind === 'mep_cluster';
        const el = document.createElement(isButton ? 'button' : 'div');
        if (t.kind === 'rooftop') {
          (el as HTMLButtonElement).type = 'button';
          el.dataset.roomId = t.roomId ?? '';
          el.append(mkSpan(), mkSpan('roof-room'), mkSpan('roof-temp'));
        } else if (t.kind === 'mep_cluster') {
          (el as HTMLButtonElement).type = 'button';
          el.dataset.roomId = t.roomId ?? '';
          el.append(mkSpan('mep-cluster-dot'), mkSpan('callout-title'), mkSpan('callout-sub'));
        } else {
          el.append(mkSpan('callout-title'), mkSpan('callout-sub'));
        }
        labelRoot.appendChild(el);
        pooled = { el, kind: t.kind, contentKey: '', posKey: '' };
        labelPool.set(t.id, pooled);
      }

      const contentKey = t.kind === 'rooftop'
        ? `r|${t.roomId ?? ''}|${t.title}|${t.tempText ?? ''}|${t.alert ? 1 : 0}|${t.acActive ? 1 : 0}|${t.lit ? 1 : 0}`
        : `c|${t.kind}|${t.roomId ?? ''}|${t.title}|${t.subtitle ?? ''}`;
      if (pooled.contentKey !== contentKey) {
        pooled.contentKey = contentKey;
        if (t.kind === 'rooftop') {
          pooled.el.dataset.roomId = t.roomId ?? '';
          const tone = t.alert ? 'alert' : t.acActive ? 'cool' : t.lit ? 'warm' : '';
          pooled.el.className = tone ? `rooftop-temp-pill is-${tone}` : 'rooftop-temp-pill';
          (pooled.el.children[0] as HTMLElement).className = tone ? `roof-dot ${tone}` : 'roof-dot';
          (pooled.el.children[1] as HTMLElement).textContent = t.title;
          const tempSpan = pooled.el.children[2] as HTMLElement;
          tempSpan.textContent = t.tempText ?? '';
          tempSpan.style.display = t.tempText ? '' : 'none';
        } else if (t.kind === 'mep_cluster') {
          pooled.el.dataset.roomId = t.roomId ?? '';
          pooled.el.className = 'callout-pill callout-mep-cluster';
          (pooled.el.children[1] as HTMLElement).textContent = t.title;
          const subSpan = pooled.el.children[2] as HTMLElement;
          subSpan.textContent = t.subtitle ?? '';
          subSpan.style.display = t.subtitle ? '' : 'none';
        } else {
          pooled.el.className = t.kind === 'selected' ? 'callout-pill callout-selected' : 'callout-pill callout-mep';
          (pooled.el.children[0] as HTMLElement).textContent = t.title;
          const subSpan = pooled.el.children[1] as HTMLElement;
          subSpan.textContent = t.subtitle ?? '';
          subSpan.style.display = t.subtitle ? '' : 'none';
        }
      }

      if (pooled.posKey !== posKey) {
        pooled.posKey = posKey;
        pooled.el.style.transform = `translate3d(${qx}px, ${qy}px, 0) translate(-50%, ${isCentered ? '-50%' : '-100%'})`;
      }

      if (t.kind === 'mep' || t.kind === 'selected') {
        upsertSvgPin(t.id, t.anchorX, t.anchorY, qx, qy - 2, false);
      }
    }

    for (const pin of pinOnlyList) {
      upsertSvgPin(pin.id, pin.anchorX, pin.anchorY, pin.anchorX, pin.anchorY, true);
    }

    for (const [id, node] of labelPool.entries()) {
      if (!activeLabelIds.has(id)) {
        node.el.remove();
        labelPool.delete(id);
      }
    }
    for (const [id, node] of svgPool.entries()) {
      if (!activeSvgIds.has(id)) {
        node.line?.remove();
        node.dot.remove();
        svgPool.delete(id);
      }
    }
  };

  return { update, clear };
}
