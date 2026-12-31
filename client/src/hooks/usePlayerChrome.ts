import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

const AUTO_HIDE_MS = 3_000;

type UsePlayerChromeOptions = {
  playing: boolean;
  hasError: boolean;
  autoplayBlocked: boolean;
  forceVisible?: boolean;
};

export type PlayerChromeState = {
  visible: boolean;
  reveal: () => void;
  handlePointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
  handlePointerLeave: (event: ReactPointerEvent<HTMLElement>) => void;
  handleFocusCapture: () => void;
  handleBlurCapture: () => void;
  /** Returns true when a touch tap was consumed purely to reveal hidden controls. */
  consumeVideoTap: (pointerType?: string) => boolean;
};

export function usePlayerChrome({
  playing,
  hasError,
  autoplayBlocked,
  forceVisible = false,
}: UsePlayerChromeOptions): PlayerChromeState {
  const [awake, setAwake] = useState(true);
  const [focusedInside, setFocusedInside] = useState(false);
  const hideTimerRef = useRef<number | null>(null);
  const lastPointerTypeRef = useRef<string>('mouse');

  const clearTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const scheduleHide = useCallback(() => {
    clearTimer();
    hideTimerRef.current = window.setTimeout(() => {
      hideTimerRef.current = null;
      setAwake(false);
    }, AUTO_HIDE_MS);
  }, [clearTimer]);

  const reveal = useCallback(() => {
    setAwake(true);
    if (playing && !hasError && !autoplayBlocked && !forceVisible && !focusedInside) {
      scheduleHide();
    } else {
      clearTimer();
    }
  }, [autoplayBlocked, clearTimer, focusedInside, forceVisible, hasError, playing, scheduleHide]);

  // Show immediately when paused, errored, autoplay-blocked, forced, or focused inside controls.
  // Start fade timer when playback begins.
  useEffect(() => {
    if (!playing || hasError || autoplayBlocked || forceVisible || focusedInside) {
      clearTimer();
      setAwake(true);
      return;
    }
    scheduleHide();
    return clearTimer;
  }, [autoplayBlocked, clearTimer, focusedInside, forceVisible, hasError, playing, scheduleHide]);

  useEffect(() => clearTimer, [clearTimer]);

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      lastPointerTypeRef.current = event.pointerType || 'mouse';
      if (event.pointerType !== 'touch') {
        reveal();
      }
    },
    [reveal],
  );

  const handlePointerLeave = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (
        event.pointerType !== 'touch' &&
        playing &&
        !hasError &&
        !autoplayBlocked &&
        !forceVisible &&
        !focusedInside
      ) {
        scheduleHide();
      }
    },
    [autoplayBlocked, focusedInside, forceVisible, hasError, playing, scheduleHide],
  );

  const handleFocusCapture = useCallback(() => {
    setFocusedInside(true);
    clearTimer();
    setAwake(true);
  }, [clearTimer]);

  const handleBlurCapture = useCallback(() => {
    // Wait one tick so focus moving between two buttons inside controls stays awake
    window.setTimeout(() => {
      setFocusedInside(false);
    }, 0);
  }, []);

  const visible = !playing || hasError || autoplayBlocked || forceVisible || focusedInside || awake;

  const consumeVideoTap = useCallback(
    (pointerType?: string) => {
      const effectiveType = pointerType ?? lastPointerTypeRef.current;
      lastPointerTypeRef.current = effectiveType;
      if (effectiveType === 'touch' && !visible) {
        reveal();
        return true;
      }
      reveal();
      return false;
    },
    [reveal, visible],
  );

  return {
    visible,
    reveal,
    handlePointerMove,
    handlePointerLeave,
    handleFocusCapture,
    handleBlurCapture,
    consumeVideoTap,
  };
}
