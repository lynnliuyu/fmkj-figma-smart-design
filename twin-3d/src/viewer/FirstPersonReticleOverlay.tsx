import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import './firstPersonInteraction.css';

export interface FirstPersonReticleTargetView { key: string; category: string; promptText: string; compactPromptText: string; }
export interface FirstPersonReticleHandle { setTarget: (target: FirstPersonReticleTargetView | null) => void; showFeedback: (text: string, durationMs?: number) => void; clear: () => void; }
export interface FirstPersonReticleOverlayProps { visible: boolean; }

export const FirstPersonReticleOverlay = forwardRef<FirstPersonReticleHandle, FirstPersonReticleOverlayProps>(function FirstPersonReticleOverlay({ visible }, ref) {
  const dotRef = useRef<HTMLDivElement | null>(null);
  const promptRef = useRef<HTMLDivElement | null>(null);
  const promptDesktopRef = useRef<HTMLSpanElement | null>(null);
  const promptCompactRef = useRef<HTMLSpanElement | null>(null);
  const feedbackRef = useRef<HTMLDivElement | null>(null);
  const feedbackTextRef = useRef<HTMLSpanElement | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);
  const lastPromptSigRef = useRef<string>('');

  const clearFeedbackTimer = () => { if (feedbackTimerRef.current !== null) { window.clearTimeout(feedbackTimerRef.current); feedbackTimerRef.current = null; } };
  useEffect(() => { if (!visible) { clearFeedbackTimer(); lastPromptSigRef.current = ''; } return () => clearFeedbackTimer(); }, [visible]);

  useImperativeHandle(ref, () => ({
    setTarget(target) {
      const sig = target ? `${target.key}|${target.promptText}` : '';
      if (sig === lastPromptSigRef.current) return;
      lastPromptSigRef.current = sig;
      const dot = dotRef.current, prompt = promptRef.current;
      if (dot) { dot.classList.toggle('is-armed', Boolean(target)); dot.dataset.targetCategory = target?.category ?? ''; }
      if (prompt) {
        if (target) {
          if (promptDesktopRef.current) promptDesktopRef.current.textContent = target.promptText;
          if (promptCompactRef.current) promptCompactRef.current.textContent = target.compactPromptText;
          prompt.dataset.targetKey = target.key; prompt.classList.add('is-visible');
        } else { prompt.classList.remove('is-visible'); delete prompt.dataset.targetKey; }
      }
    },
    showFeedback(text, durationMs = 1800) {
      clearFeedbackTimer();
      const fb = feedbackRef.current;
      if (!fb) return;
      if (feedbackTextRef.current) feedbackTextRef.current.textContent = text;
      fb.classList.add('is-visible');
      feedbackTimerRef.current = window.setTimeout(() => { feedbackRef.current?.classList.remove('is-visible'); feedbackTimerRef.current = null; }, durationMs);
    },
    clear() {
      clearFeedbackTimer(); lastPromptSigRef.current = '';
      dotRef.current?.classList.remove('is-armed'); promptRef.current?.classList.remove('is-visible'); feedbackRef.current?.classList.remove('is-visible');
    },
  }), []);

  if (!visible) return null;
  return (
    <div className="fp-reticle-layer" data-slot="fp-reticle-overlay" aria-hidden="true">
      <div ref={dotRef} className="fp-reticle-dot" data-slot="fp-reticle-dot" />
      <div ref={promptRef} className="fp-interact-prompt" data-slot="fp-interact-prompt" role="status">
        <span className="fp-interact-prompt-dot" />
        <span ref={promptDesktopRef} className="fp-interact-prompt-text" />
        <span ref={promptCompactRef} className="fp-interact-prompt-compact" />
      </div>
      <div ref={feedbackRef} className="fp-interact-feedback" data-slot="fp-interact-feedback" role="status">
        <span className="fp-interact-feedback-dot" />
        <span ref={feedbackTextRef} />
      </div>
    </div>
  );
});
