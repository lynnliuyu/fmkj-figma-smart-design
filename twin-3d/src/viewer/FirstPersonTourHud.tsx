import React, { useEffect } from 'react';
import { Compass, Film, Footprints, Pause, Play, RotateCcw, X } from 'lucide-react';
import type { FirstPersonTourHudSnapshot } from '../smart/firstPersonTour';
import type { FirstPersonRoomJumpId } from './firstPersonFreeWalk';
import type { FirstPersonTourMode } from './firstPersonTourController';

export interface FirstPersonTourHudProps {
  hud: FirstPersonTourHudSnapshot;
  isHeroEmbed?: boolean;
  onPauseToggle: () => void;
  onJumpAct: (actIndex: number) => void;
  onReplay: () => void;
  onExit: () => void;
  onSetMode?: (mode: FirstPersonTourMode) => void;
  onJumpRoom?: (roomId: FirstPersonRoomJumpId) => void;
}

/**
 * 第一人称沉浸漫游底部极简控制胶囊（Issue #667 + #671）：
 * - 一键切换「自动 6 幕剧情」↔「自由漫游（WASD / 拖拽环顾 / 房间快跳）」；
 * - 避让官网底部 ICP 备案栏，支持键盘快捷键（Space 暂停、1–6 跳幕、Esc 退出返回俯视）。
 */
export const FirstPersonTourHud: React.FC<FirstPersonTourHudProps> = ({
  hud,
  isHeroEmbed = false,
  onPauseToggle,
  onJumpAct,
  onReplay,
  onExit,
  onSetMode,
  onJumpRoom,
}) => {
  const mode: FirstPersonTourMode = hud.mode ?? 'story';

  useEffect(() => {
    if (!hud.active) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) {
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onExit();
        return;
      }
      if (mode === 'story') {
        if (e.key === ' ') {
          e.preventDefault();
          onPauseToggle();
          return;
        }
        const num = Number(e.key);
        if (Number.isInteger(num) && num >= 1 && num <= hud.acts.length) {
          e.preventDefault();
          onJumpAct(num - 1);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [hud.active, hud.acts.length, mode, onExit, onJumpAct, onPauseToggle]);

  if (!hud.active) return null;

  const isCompleted = hud.status === 'completed';
  const isPaused = hud.status === 'paused';
  const isFreeWalk = mode === 'freewalk';
  const pct = hud.durationSec > 0 ? Math.min(100, Math.max(0, (hud.elapsedSec / hud.durationSec) * 100)) : 0;
  const roomJumps = hud.roomJumps ?? [
    { id: 'entry' as const, label: '玄关' },
    { id: 'living' as const, label: '客厅' },
    { id: 'dining' as const, label: '餐厅' },
    { id: 'master' as const, label: '主卧' },
  ];

  return (
    <div className={`fp-tour-dock ${isHeroEmbed ? 'is-hero' : ''}`}>
      {isFreeWalk && (
        <div className="fp-freewalk-hint" data-slot="fp-freewalk-hint">
          WASD 移动 · 拖拽环顾 · 点击或按 E 互动
        </div>
      )}

      <aside
        className={`fp-tour-hud ${isHeroEmbed ? 'is-hero' : ''} ${isCompleted && !isFreeWalk ? 'is-completed' : ''} ${isFreeWalk ? 'is-freewalk' : ''}`}
        data-slot="first-person-tour-hud"
        data-tour-status={hud.status}
        data-tour-mode={mode}
        data-tour-act={hud.actIndex + 1}
        aria-label="第一人称智能生活沉浸漫游"
      >
        {!isFreeWalk && (
          <div className="fp-tour-progress-bar" aria-hidden="true">
            <div className="fp-tour-progress-fill" style={{ width: `${pct.toFixed(1)}%` }} />
          </div>
        )}

        {onSetMode && (
          <div className="fp-tour-mode-switch" role="group" aria-label="漫游模式切换">
            <button
              type="button"
              className={`fp-tour-mode-btn ${!isFreeWalk ? 'is-active' : ''}`}
              data-tour-mode-btn="story"
              onClick={() => onSetMode('story')}
            >
              <Film size={12} />
              <span>6幕剧情</span>
            </button>
            <button
              type="button"
              className={`fp-tour-mode-btn ${isFreeWalk ? 'is-active' : ''}`}
              data-tour-mode-btn="freewalk"
              onClick={() => onSetMode('freewalk')}
            >
              <Footprints size={12} />
              <span>自由漫游</span>
            </button>
          </div>
        )}

        {isFreeWalk ? (
          <nav className="fp-tour-room-pills" aria-label="房间一键平滑跳转">
            {roomJumps.map((room) => (
              <button
                key={room.id}
                type="button"
                className={`fp-tour-room-pill ${hud.activeRoomId === room.id ? 'is-active' : ''}`}
                data-tour-room={room.id}
                onClick={() => onJumpRoom?.(room.id)}
              >
                {room.label}
              </button>
            ))}
          </nav>
        ) : (
          <>
            <div className="fp-tour-caption">
              <span className="fp-tour-badge">{hud.actBadge}</span>
              <span className="fp-tour-title">{hud.actTitle}</span>
              <span className="fp-tour-sep" aria-hidden="true">
                ·
              </span>
              <span className="fp-tour-sub">{hud.actSubtitle}</span>
            </div>

            <nav className="fp-tour-dots" aria-label="漫游 6 幕章节跳转">
              {hud.acts.map((act) => {
                const active = act.index === hud.actIndex;
                const passed = act.index < hud.actIndex;
                return (
                  <button
                    key={act.index}
                    type="button"
                    className={`fp-tour-dot ${active ? 'is-active' : ''} ${passed ? 'is-passed' : ''}`}
                    aria-label={`跳至第 ${act.index + 1} 幕：${act.title}`}
                    aria-current={active ? 'step' : undefined}
                    title={`${act.badge} ${act.title}`}
                    data-tour-jump={act.index + 1}
                    onClick={() => onJumpAct(act.index)}
                  />
                );
              })}
            </nav>
          </>
        )}

        <div className="fp-tour-actions">
          {isFreeWalk ? (
            <button
              type="button"
              className="fp-tour-btn"
              data-tour-action="exit"
              aria-label="退出漫游返回俯视"
              title="返回俯视 (Esc)"
              onClick={onExit}
            >
              <Compass size={13} />
              <span>返回俯视</span>
            </button>
          ) : isCompleted ? (
            <>
              <button
                type="button"
                className="fp-tour-btn fp-tour-btn-primary"
                data-tour-action="replay"
                onClick={onReplay}
              >
                <RotateCcw size={13} />
                <span>重播体验</span>
              </button>
              <button
                type="button"
                className="fp-tour-btn"
                data-tour-action="exit"
                onClick={onExit}
              >
                <Compass size={13} />
                <span>返回俯视</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="fp-tour-btn"
                data-tour-action="toggle-pause"
                aria-label={isPaused ? '继续漫游' : '暂停漫游'}
                title={isPaused ? '继续漫游 (Space)' : '暂停漫游 (Space)'}
                onClick={onPauseToggle}
              >
                {isPaused ? <Play size={13} /> : <Pause size={13} />}
                <span>{isPaused ? '继续' : '暂停'}</span>
              </button>
              <button
                type="button"
                className="fp-tour-btn fp-tour-btn-icon"
                data-tour-action="replay"
                aria-label="重播漫游"
                title="重播体验"
                onClick={onReplay}
              >
                <RotateCcw size={13} />
              </button>
              <button
                type="button"
                className="fp-tour-btn"
                data-tour-action="exit"
                aria-label="退出漫游返回俯视"
                title="返回俯视 (Esc)"
                onClick={onExit}
              >
                <X size={13} />
                <span>退出</span>
              </button>
            </>
          )}
        </div>
      </aside>
    </div>
  );
};
