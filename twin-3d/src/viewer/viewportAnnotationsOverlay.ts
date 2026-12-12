import * as THREE from 'three';
import { mm } from '../core/geometryUtils';
import type { BuiltThreeFloorPlan } from '../core/sceneCompiler';
import type { CompiledFloorPlan } from '../core/types';
import type { BlueprintMorphController } from '../smart/blueprintMorph3D';
import type { SmartHomeState } from '../smart/smartHomeTypes';

interface ProjectedTag {
  id: string;
  kind: 'rooftop' | 'mep' | 'selected';
  roomId?: string;
  title: string;
  tempText?: string;
  subtitle?: string;
  lit?: boolean;
  acActive?: boolean;
  alert?: boolean;
  anchorX: number;
  anchorY: number;
  labelX: number;
  labelY: number;
}

interface PooledLabelNode {
  el: HTMLElement;
  kind: ProjectedTag['kind'];
  contentKey: string;
  posKey: string;
}

interface PooledSvgNode {
  line: SVGLineElement;
  dot: SVGCircleElement;
  posKey: string;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
const ROOFTOP_TYPES = new Set([
  'living',
  'living_dining',
  'master_bedroom',
  'bedroom',
  'study',
  'dining',
  'kitchen',
]);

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
  isHeroScrub: boolean;
  isOrbitDragging: boolean;
}

export interface AnnotationsOverlayController {
  update: (input: AnnotationsOverlayInput) => void;
  clear: () => void;
}

export function createAnnotationsOverlayController(): AnnotationsOverlayController {
  const labelPool = new Map<string, PooledLabelNode>();
  const svgPool = new Map<string, PooledSvgNode>();
  const activeLabelIds = new Set<string>();
  const activeSvgIds = new Set<string>();
  const litRooms = new Set<string>();
  const acRooms = new Set<string>();
  const tagsBuf: ProjectedTag[] = [];
  const tempVec = new THREE.Vector3();

  let lastOverlayCacheKey = '';
  let lastLabelRootOpacity = '';
  let lastLabelRootDisplay = '';
  // 快速路径缓存：相机/尺寸/状态引用未变时零字符串分配直接跳过
  let fastW = -1, fastH = -1, fastCx = NaN, fastCy = NaN, fastCz = NaN;
  let fastTx = NaN, fastTy = NaN, fastTz = NaN, fastFov = NaN;
  let fastShowAnn = false, fastMepHi = false, fastSelId: string | null = null;
  let fastSmart: SmartHomeState | null = null, fastCompiled: CompiledFloorPlan | null = null;

  const resetFastKey = () => {
    fastW = -1;
    fastSmart = null;
    fastCompiled = null;
  };

  const clear = () => {
    for (const node of labelPool.values()) node.el.remove();
    labelPool.clear();
    for (const node of svgPool.values()) {
      node.line.remove();
      node.dot.remove();
    }
    svgPool.clear();
    resetFastKey();
  };

  const update = (input: AnnotationsOverlayInput) => {
    const {
      svg, labelRoot, camera, target, compiled: curCompiled, smartState: curSmart, built,
      morph, viewportW: w, viewportH: h, showAnnotations: showAnn, mepHighlight: mepHi,
      selectedItemId: selId, isHeroScrub, isOrbitDragging,
    } = input;
    if (!svg || !labelRoot) return;

    const setRootVis = (display: string, opacity?: string) => {
      if (lastLabelRootDisplay !== display) {
        lastLabelRootDisplay = display;
        labelRoot.style.display = display;
      }
      if (opacity !== undefined && lastLabelRootOpacity !== opacity) {
        lastLabelRootOpacity = opacity;
        labelRoot.style.opacity = opacity;
      }
    };

    const morphStatus = morph?.getStatus();
    if (morphStatus && (morphStatus.viewMode === '2d' || ((morphStatus.active || isHeroScrub) && morphStatus.annotationOpacity < 0.05))) {
      if (labelPool.size > 0 || svgPool.size > 0) clear();
      setRootVis('none', '0');
      lastOverlayCacheKey = 'hidden';
      resetFastKey();
      return;
    }
    setRootVis('', morphStatus && (morphStatus.active || isHeroScrub) ? morphStatus.annotationOpacity.toFixed(2) : '1');
    if (!showAnn && !selId && !mepHi) {
      if (labelPool.size > 0 || svgPool.size > 0) clear();
      setRootVis('none');
      lastOverlayCacheKey = 'off';
      resetFastKey();
      return;
    }

    const qCx = Math.round(camera.position.x * 1000);
    const qCy = Math.round(camera.position.y * 1000);
    const qCz = Math.round(camera.position.z * 1000);
    const qTx = Math.round(target.x * 1000);
    const qTy = Math.round(target.y * 1000);
    const qTz = Math.round(target.z * 1000);
    const qFov = Math.round(camera.fov * 100);
    if (
      w === fastW && h === fastH &&
      qCx === fastCx && qCy === fastCy && qCz === fastCz &&
      qTx === fastTx && qTy === fastTy && qTz === fastTz &&
      qFov === fastFov &&
      showAnn === fastShowAnn && mepHi === fastMepHi && selId === fastSelId &&
      curSmart === fastSmart && curCompiled === fastCompiled
    ) {
      return;
    }
    fastW = w; fastH = h;
    fastCx = qCx; fastCy = qCy; fastCz = qCz;
    fastTx = qTx; fastTy = qTy; fastTz = qTz; fastFov = qFov;
    fastShowAnn = showAnn; fastMepHi = mepHi; fastSelId = selId;
    fastSmart = curSmart; fastCompiled = curCompiled;

    litRooms.clear();
    acRooms.clear();
    if (showAnn && !mepHi) {
      for (const l of curSmart.lights) if (l.on) litRooms.add(l.roomId);
      for (const a of curSmart.acs) if (a.on) acRooms.add(a.roomId);
    }

    let smartSig = `${showAnn ? 1 : 0}|${mepHi ? 1 : 0}|${selId ?? ''}|${curSmart.security.activeAlert?.roomId ?? ''}`;
    if (showAnn && !mepHi) {
      for (const r of curCompiled.roomMetrics) {
        const env = curSmart.rooms[r.id];
        smartSig += `|${r.id}:${env ? env.tempC.toFixed(1) : ''}:${litRooms.has(r.id) ? 1 : 0}${acRooms.has(r.id) ? 1 : 0}`;
      }
    }
    const camCacheKey = `${w}x${h}|${qCx},${qCy},${qCz}|${qTx},${qTy},${qTz}|${qFov}|${smartSig}`;
    if (camCacheKey === lastOverlayCacheKey) return;
    lastOverlayCacheKey = camCacheKey;

    const tags = tagsBuf;
    tags.length = 0;

    const projectPoint = (wx: number, wy: number, wz: number, liftPx: number) => {
      tempVec.set(wx, wy, wz).project(camera);
      if (tempVec.z < -1 || tempVec.z > 1) return null;
      const sx = (tempVec.x * 0.5 + 0.5) * w, sy = (-tempVec.y * 0.5 + 0.5) * h;
      return sx < 36 || sx > w - 36 || sy < 56 || sy > h - 48
        ? null
        : { anchorX: sx, anchorY: sy, labelX: sx, labelY: Math.max(66, sy - liftPx) };
    };

    if (showAnn && !mepHi) {
      for (const r of curCompiled.roomMetrics) {
        const isAlertRoom = curSmart.security.activeAlert?.roomId === r.id;
        if (!ROOFTOP_TYPES.has(r.type) && !isAlertRoom) continue;
        const p = projectPoint(mm(r.centroidMm[0]), mm(Math.min(r.ceilingHeightMm, 2500)) + 0.14, mm(r.centroidMm[1]), 0);
        if (!p) continue;
        const roomEnv = curSmart.rooms[r.id];
        tags.push({
          id: `room_${r.id}`, kind: 'rooftop', roomId: r.id, title: r.name,
          tempText: roomEnv ? `${roomEnv.tempC.toFixed(1)}°` : undefined,
          lit: litRooms.has(r.id), acActive: acRooms.has(r.id), alert: isAlertRoom, ...p,
        });
      }
    }
    if (mepHi) {
      for (const item of curCompiled.resolvedItems) {
        if (item.asset.category !== 'mep' || item.asset.mountType === 'ceiling') continue;
        if (Number(item.spec.params?.eeveeStripSegmentIndex ?? 0) > 0) continue;
        if (built?.itemGroups.get(item.spec.id)?.group.visible === false) continue;
        const p = projectPoint(mm(item.worldCenterMm.x), mm(item.worldCenterMm.y), mm(item.worldCenterMm.z), 44);
        if (p) tags.push({ id: `mep_${item.spec.id}`, kind: 'mep', title: item.spec.label ?? item.asset.nameZh, subtitle: `H=${Math.round(item.elevationMm)}mm`, ...p });
      }
    }
    if (selId) {
      const sel = curCompiled.resolvedItems.find((i) => i.spec.id === selId);
      const p = sel && projectPoint(mm(sel.worldCenterMm.x), mm(sel.worldCenterMm.y + sel.size.height * 0.35), mm(sel.worldCenterMm.z), 52);
      const segCount = Number(sel?.spec.params?.eeveeStripSegmentCount ?? 1);
      const totalLenMm = Number(sel?.spec.params?.eeveeStripLengthMm ?? 0);
      const selSub =
        sel && sel.asset.id === 'light_strip_bar' && totalLenMm > 0
          ? segCount > 1 ? `${Math.round(totalLenMm)}mm · ${segCount}段` : `${Math.round(totalLenMm)}mm`
          : sel ? `${sel.size.width}×${sel.size.depth}×${sel.size.height}` : '';
      if (sel && p) tags.push({ id: `sel_${sel.spec.id}`, kind: 'selected', title: sel.spec.label ?? sel.asset.nameZh, subtitle: selSub, ...p });
    }

    tags.sort((a, b) => a.labelX - b.labelX);
    for (let i = 1; i < tags.length; i++) {
      for (let j = Math.max(0, i - 3); j < i; j++) {
        if (Math.abs(tags[i].labelX - tags[j].labelX) < 96 && Math.abs(tags[i].labelY - tags[j].labelY) < 34) {
          tags[i].labelY = Math.max(64, tags[j].labelY - 36);
        }
      }
    }

    activeLabelIds.clear();
    activeSvgIds.clear();
    const mkSpan = (cls?: string) => { const s = document.createElement('span'); if (cls) s.className = cls; return s; };
    for (const t of tags) {
      activeLabelIds.add(t.id);
      const qx = isOrbitDragging ? Math.round(t.labelX) : Math.round(t.labelX * 2) / 2;
      const qy = isOrbitDragging ? Math.round(t.labelY) : Math.round(t.labelY * 2) / 2;
      const posKey = `${qx},${qy}`;
      let pooled = labelPool.get(t.id);
      if (!pooled || pooled.kind !== t.kind) {
        pooled?.el.remove();
        const el = document.createElement(t.kind === 'rooftop' ? 'button' : 'div');
        if (t.kind === 'rooftop') {
          (el as HTMLButtonElement).type = 'button';
          el.dataset.roomId = t.roomId ?? '';
          el.append(mkSpan(), mkSpan('roof-room'), mkSpan('roof-temp'));
        } else {
          el.append(mkSpan('callout-title'), mkSpan('callout-sub'));
        }
        labelRoot.appendChild(el);
        pooled = { el, kind: t.kind, contentKey: '', posKey: '' };
        labelPool.set(t.id, pooled);
      }
      const contentKey = t.kind === 'rooftop'
        ? `r|${t.roomId ?? ''}|${t.title}|${t.tempText ?? ''}|${t.alert ? 1 : 0}|${t.acActive ? 1 : 0}|${t.lit ? 1 : 0}`
        : `c|${t.kind}|${t.title}|${t.subtitle ?? ''}`;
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
        pooled.el.style.transform = `translate3d(${qx}px, ${qy}px, 0) translate(-50%, ${t.kind === 'rooftop' ? '-50%' : '-100%'})`;
      }
      if (t.kind !== 'rooftop') {
        activeSvgIds.add(t.id);
        const ax = Math.round(t.anchorX * 2) / 2, ay = Math.round(t.anchorY * 2) / 2;
        const svgPosKey = `${ax},${ay},${qx},${qy}`;
        let svgNode = svgPool.get(t.id);
        if (!svgNode) {
          const line = document.createElementNS(SVG_NS, 'line');
          line.setAttribute('stroke', 'rgba(56, 189, 248, 0.85)');
          line.setAttribute('stroke-width', '1');
          line.setAttribute('stroke-dasharray', '2,2');
          const dot = document.createElementNS(SVG_NS, 'circle');
          dot.setAttribute('r', '3.2');
          dot.setAttribute('fill', '#38bdf8');
          svg.append(line, dot);
          svgNode = { line, dot, posKey: '' };
          svgPool.set(t.id, svgNode);
        }
        if (svgNode.posKey !== svgPosKey) {
          svgNode.posKey = svgPosKey;
          svgNode.line.setAttribute('x1', String(ax)); svgNode.line.setAttribute('y1', String(ay));
          svgNode.line.setAttribute('x2', String(qx)); svgNode.line.setAttribute('y2', String(qy + 12));
          svgNode.dot.setAttribute('cx', String(ax)); svgNode.dot.setAttribute('cy', String(ay));
        }
      }
    }
    for (const [id, node] of labelPool.entries()) {
      if (!activeLabelIds.has(id)) { node.el.remove(); labelPool.delete(id); }
    }
    for (const [id, node] of svgPool.entries()) {
      if (!activeSvgIds.has(id)) { node.line.remove(); node.dot.remove(); svgPool.delete(id); }
    }
  };

  return { update, clear };
}
