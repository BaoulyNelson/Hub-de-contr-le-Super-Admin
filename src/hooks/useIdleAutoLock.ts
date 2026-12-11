import { useCallback, useEffect, useRef, useState } from 'react';

const WARNING_WINDOW_SECONDS = 30;
const WARNING_WINDOW_MS = WARNING_WINDOW_SECONDS * 1000;

export function computeIdleTimers(idleTimeoutMinutes: number): {
  totalMs: number;
  warnAfterMs: number;
  warningSeconds: number;
} {
  const safeMinutes = Math.max(1, Math.min(240, idleTimeoutMinutes || 10));
  const totalMs = safeMinutes * 60_000;
  const warnAfterMs = Math.max(5_000, totalMs - WARNING_WINDOW_MS);
  return {
    totalMs,
    warnAfterMs,
    warningSeconds: WARNING_WINDOW_SECONDS,
  };
}

export function useIdleAutoLock({
  enabled,
  idleTimeoutMinutes,
  onAutoLock,
}: {
  enabled: boolean;
  idleTimeoutMinutes: number;
  onAutoLock: () => void;
}) {
  const [warningOpen, setWarningOpen] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(WARNING_WINDOW_SECONDS);

  const onAutoLockRef = useRef(onAutoLock);
  onAutoLockRef.current = onAutoLock;

  const warningOpenRef = useRef(warningOpen);
  warningOpenRef.current = warningOpen;

  const warnTimerRef = useRef<number | null>(null);
  const countdownTimerRef = useRef<number | null>(null);
  const lastActivityRef = useRef<number>(Date.now());

  const clearTimers = useCallback(() => {
    if (warnTimerRef.current !== null) {
      window.clearTimeout(warnTimerRef.current);
      warnTimerRef.current = null;
    }
    if (countdownTimerRef.current !== null) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
  }, []);

  const scheduleIdleTimers = useCallback(() => {
    clearTimers();
    if (!enabled) return;

    const { warnAfterMs, warningSeconds } = computeIdleTimers(idleTimeoutMinutes);
    warnTimerRef.current = window.setTimeout(() => {
      const deadline = Date.now() + warningSeconds * 1000;
      setSecondsLeft(warningSeconds);
      setWarningOpen(true);

      countdownTimerRef.current = window.setInterval(() => {
        const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
        setSecondsLeft(remaining);
        if (remaining <= 0) {
          clearTimers();
          setWarningOpen(false);
          onAutoLockRef.current();
        }
      }, 250);
    }, warnAfterMs);
  }, [clearTimers, enabled, idleTimeoutMinutes]);

  const stayConnected = useCallback(() => {
    lastActivityRef.current = Date.now();
    setWarningOpen(false);
    setSecondsLeft(WARNING_WINDOW_SECONDS);
    scheduleIdleTimers();
  }, [scheduleIdleTimers]);

  useEffect(() => {
    if (!enabled) {
      clearTimers();
      setWarningOpen(false);
      return;
    }

    scheduleIdleTimers();

    const handleActivity = () => {
      if (warningOpenRef.current) return;
      const now = Date.now();
      if (now - lastActivityRef.current < 1000) return;
      lastActivityRef.current = now;
      scheduleIdleTimers();
    };

    const events: Array<keyof WindowEventMap> = [
      'pointerdown',
      'keydown',
      'mousemove',
      'scroll',
      'touchstart',
    ];
    for (const ev of events) {
      window.addEventListener(ev, handleActivity, { passive: true });
    }

    return () => {
      clearTimers();
      for (const ev of events) {
        window.removeEventListener(ev, handleActivity);
      }
    };
  }, [clearTimers, enabled, scheduleIdleTimers]);

  return {
    warningOpen,
    secondsLeft,
    stayConnected,
  };
}
