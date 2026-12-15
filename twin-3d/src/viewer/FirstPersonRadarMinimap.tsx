import React, { useImperativeHandle, useMemo, useRef } from 'react';
import type { CompiledFloorPlan } from '../core/types';
import type { FirstPersonRoomJumpId, FirstPersonRoomJumpTarget } from './firstPersonFreeWalk';

export interface FirstPersonRadarHandle {
  /** 在 60fps rAF 回调中直接更新 SVG 节点（零 React 重绘） */
  updatePose: (xM: number, zM: number, yawRad: number, fovDeg?: number) => void;
}

interface FirstPersonRadarMinimapProps {
  compiled: CompiledFloorPlan;
  visible: boolean;
  roomJumps: readonly FirstPersonRoomJumpTarget[];
  onSelectRoom?: (roomId: FirstPersonRoomJumpId) => void;
}

const SVG_SIZE = 160;
const PAD = 24;

/**
 * 第一人称右上角圆形 2D 户型雷达小地图（对标参考 1 frame-03/04/05/07）：
 * - 实时渲染当前户型的房间轮廓、深色建筑实墙与柔和家具剪影；
 * - 实时绿色定位圆点 + 柔和绿色视线扇形随相机移动与旋转即时同步；
 * - 全程通过 ref 直接更新 SVG 属性，0 React 帧级重绘，严格锁定 60 FPS。
 */
export const FirstPersonRadarMinimap = React.forwardRef<
  FirstPersonRadarHandle,
  FirstPersonRadarMinimapProps
>(({ compiled, visible, roomJumps, onSelectRoom }, ref) => {
  const dotRef = useRef<SVGCircleElement | null>(null);
  const pulseRef = useRef<SVGCircleElement | null>(null);
  const coneRef = useRef<SVGPathElement | null>(null);

  const layout = useMemo(() => {
    const b = compiled.boundsMm;
    const spanX = Math.max(1000, b.maxX - b.minX);
    const spanY = Math.max(1000, b.maxY - b.minY);
    const scale = (SVG_SIZE - PAD * 2) / Math.max(spanX, spanY);
    const offsetX = (SVG_SIZE - spanX * scale) * 0.5 - b.minX * scale;
    const offsetY = (SVG_SIZE - spanY * scale) * 0.5 - b.minY * scale;

    const toSvg = (xMm: number, yMm: number): [number, number] => [
      xMm * scale + offsetX,
      yMm * scale + offsetY,
    ];

    const roomPolys = compiled.spec.rooms
      .filter((r) => r.polygon.length >= 3)
      .map((r) => ({
        id: r.id,
        type: r.type,
        points: r.polygon.map(([px, py]) => toSvg(px, py).map((v) => v.toFixed(1)).join(',')).join(' '),
      }));

    const wallLines = compiled.spec.walls.map((w) => {
      const [x1, y1] = toSvg(w.start[0], w.start[1]);
      const [x2, y2] = toSvg(w.end[0], w.end[1]);
      return {
        id: w.id,
        x1: x1.toFixed(1),
        y1: y1.toFixed(1),
        x2: x2.toFixed(1),
        y2: y2.toFixed(1),
        strokeWidth: w.type === 'exterior' ? 2.4 : w.type === 'half' ? 1.2 : 1.7,
      };
    });

    const furnitureRects = compiled.resolvedItems
      .filter((it) => it.elevationMm < 1200 && it.size.width >= 550 && it.size.depth >= 420)
      .map((it) => {
        const [cx, cy] = toSvg(it.worldCenterMm.x, it.worldCenterMm.z);
        const w = it.size.width * scale;
        const h = it.size.depth * scale;
        const deg = (-it.rotationRad * 180) / Math.PI;
        return {
          id: it.spec.id,
          cx: cx.toFixed(1),
          cy: cy.toFixed(1),
          w: w.toFixed(1),
          h: h.toFixed(1),
          deg: deg.toFixed(1),
        };
      });

    const jumpDots = roomJumps.map((j) => {
      const [x, y] = toSvg(j.pos[0] * 1000, j.pos[2] * 1000);
      return { id: j.id, label: j.label, x, y };
    });

    return { scale, offsetX, offsetY, roomPolys, wallLines, furnitureRects, jumpDots };
  }, [compiled, roomJumps]);

  useImperativeHandle(
    ref,
    () => ({
      updatePose(xM: number, zM: number, yawRad: number, fovDeg = 60) {
        const sx = xM * 1000 * layout.scale + layout.offsetX;
        const sy = zM * 1000 * layout.scale + layout.offsetY;
        const sxStr = sx.toFixed(1);
        const syStr = sy.toFixed(1);

        if (dotRef.current) {
          dotRef.current.setAttribute('cx', sxStr);
          dotRef.current.setAttribute('cy', syStr);
        }
        if (pulseRef.current) {
          pulseRef.current.setAttribute('cx', sxStr);
          pulseRef.current.setAttribute('cy', syStr);
        }
        if (coneRef.current) {
          // 2D 视线扇形：yaw=0 朝北 (-Y)，yaw=+PI/2 朝东 (+X)
          const halfFov = ((fovDeg * Math.PI) / 180) * 0.52;
          const r = 44;
          const a0 = yawRad - halfFov;
          const a1 = yawRad + halfFov;
          const x1 = sx + Math.sin(a0) * r;
          const y1 = sy - Math.cos(a0) * r;
          const x2 = sx + Math.sin(a1) * r;
          const y2 = sy - Math.cos(a1) * r;
          coneRef.current.setAttribute(
            'd',
            `M ${sxStr} ${syStr} L ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z`,
          );
        }
      },
    }),
    [layout],
  );

  if (!visible) return null;

  return (
    <aside
      className="fp-radar-minimap"
      data-slot="fp-radar-minimap"
      aria-label="第一人称 2D 户型雷达小地图"
    >
      <svg
        viewBox={`0 0 ${SVG_SIZE} ${SVG_SIZE}`}
        className="fp-radar-svg"
        role="img"
        aria-label="户型平面定位雷达"
      >
        <defs>
          <radialGradient id="fp-radar-cone-grad" cx="50%" cy="50%" r="55%">
            <stop offset="0%" stopColor="#1b8a5a" stopOpacity="0.52" />
            <stop offset="100%" stopColor="#22c55e" stopOpacity="0.06" />
          </radialGradient>
          <clipPath id="fp-radar-circle-clip">
            <circle cx={SVG_SIZE / 2} cy={SVG_SIZE / 2} r={SVG_SIZE / 2 - 2} />
          </clipPath>
        </defs>

        <g clipPath="url(#fp-radar-circle-clip)">
          {/* 温润象牙白纸底（对标参考 1 右上角雷达圆盘） */}
          <rect x="0" y="0" width={SVG_SIZE} height={SVG_SIZE} fill="#f4f2eb" />

          {/* 房间填充 */}
          {layout.roomPolys.map((rp) => (
            <polygon
              key={rp.id}
              points={rp.points}
              fill={
                rp.type === 'terrace' || rp.type === 'porch' || rp.type === 'pool'
                  ? '#e6eadf'
                  : rp.type === 'bathroom' || rp.type === 'kitchen'
                    ? '#eae9e3'
                    : '#f9f8f4'
              }
              stroke="rgba(26, 32, 28, 0.14)"
              strokeWidth="0.6"
            />
          ))}

          {/* 柔和家具平面轮廓 */}
          {layout.furnitureRects.map((fr) => (
            <rect
              key={fr.id}
              x={-Number(fr.w) / 2}
              y={-Number(fr.h) / 2}
              width={fr.w}
              height={fr.h}
              rx="1.4"
              fill="rgba(48, 56, 50, 0.11)"
              stroke="rgba(48, 56, 50, 0.22)"
              strokeWidth="0.55"
              transform={`translate(${fr.cx} ${fr.cy}) rotate(${fr.deg})`}
            />
          ))}

          {/* 深色清晰建筑墙体 */}
          {layout.wallLines.map((wl) => (
            <line
              key={wl.id}
              x1={wl.x1}
              y1={wl.y1}
              x2={wl.x2}
              y2={wl.y2}
              stroke="#242b26"
              strokeWidth={wl.strokeWidth}
              strokeLinecap="round"
            />
          ))}

          {/* 可点击房间快跳微热区 */}
          {onSelectRoom &&
            layout.jumpDots.map((jd) => (
              <circle
                key={jd.id}
                cx={jd.x.toFixed(1)}
                cy={jd.y.toFixed(1)}
                r="8"
                fill="transparent"
                style={{ cursor: 'pointer' }}
                onClick={() => onSelectRoom(jd.id)}
              >
                <title>{`前往${jd.label}`}</title>
              </circle>
            ))}

          {/* 实时柔和绿色视线扇形 */}
          <path ref={coneRef} d="" fill="url(#fp-radar-cone-grad)" />

          {/* 实时绿色定位点外晕 + 核心实心圆点 */}
          <circle ref={pulseRef} cx="-20" cy="-20" r="6.8" fill="rgba(27, 138, 90, 0.22)" />
          <circle
            ref={dotRef}
            cx="-20"
            cy="-20"
            r="3.8"
            fill="#146c43"
            stroke="#ffffff"
            strokeWidth="1.5"
          />
        </g>

        {/* 细腻极简圆环外框 */}
        <circle
          cx={SVG_SIZE / 2}
          cy={SVG_SIZE / 2}
          r={SVG_SIZE / 2 - 1.5}
          fill="none"
          stroke="rgba(24, 34, 28, 0.18)"
          strokeWidth="1.5"
        />
      </svg>
    </aside>
  );
});

FirstPersonRadarMinimap.displayName = 'FirstPersonRadarMinimap';
