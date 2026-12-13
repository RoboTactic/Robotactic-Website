import { useCallback, useEffect, useRef } from 'react';

/*
  The belt's step clock for timed levels. Each step lasts `durationMs`; when it runs out, onElapse
  is called once (the screen moves the belt on). Pausing keeps the time left, so pause, settings or
  a hidden tab never cost the player time. A new `stepKey` starts a fresh step. One timeout at a
  time, cleared whenever the step, the pause state or the screen changes; nothing runs per frame.
  progress() says how far through the current step we are (0–1), for the early-fit bonus.
*/
export function useStepTimer({ durationMs, running, stepKey, onElapse }) {
  const remaining = useRef(durationMs ?? 0);
  const startedAt = useRef(null);
  const callback = useRef(onElapse);
  useEffect(() => { callback.current = onElapse; }, [onElapse]);

  // A new step (or a new duration) starts with its full time.
  useEffect(() => { remaining.current = durationMs ?? 0; }, [stepKey, durationMs]);

  useEffect(() => {
    if (!running || durationMs == null) return undefined;
    startedAt.current = performance.now();
    const timer = window.setTimeout(() => {
      remaining.current = 0;
      startedAt.current = null;
      callback.current();
    }, remaining.current);
    return () => {
      window.clearTimeout(timer);
      if (startedAt.current !== null) remaining.current = Math.max(0, remaining.current - (performance.now() - startedAt.current));
      startedAt.current = null;
    };
  }, [running, stepKey, durationMs]);

  const progress = useCallback(() => {
    if (!durationMs) return 0;
    const running = startedAt.current !== null ? performance.now() - startedAt.current : 0;
    return Math.min(1, Math.max(0, (durationMs - remaining.current + running) / durationMs));
  }, [durationMs]);

  return { progress };
}
