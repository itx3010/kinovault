import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';

const DRAG_THRESHOLD_PX = 6;

export function useHorizontalDragScroll<T extends HTMLElement>(scrollerRef: RefObject<T | null>) {
  const [dragging, setDragging] = useState(false);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [isScrollable, setIsScrollable] = useState(false);
  const dragStateRef = useRef({
    active: false,
    moved: false,
    startX: 0,
    startScrollLeft: 0,
    pointerId: -1
  });
  const suppressClickUntilRef = useRef(0);

  const syncMetrics = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    if (maxScroll <= 16) {
      setIsScrollable(false);
      setScrollProgress(0);
    } else {
      setIsScrollable(true);
      setScrollProgress(Math.max(0, Math.min(1, el.scrollLeft / maxScroll)));
    }
  }, [scrollerRef]);

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<T>) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      const el = scrollerRef.current;
      if (!el || el.scrollWidth <= el.clientWidth + 16) return;
      dragStateRef.current = {
        active: true,
        moved: false,
        startX: e.clientX,
        startScrollLeft: el.scrollLeft,
        pointerId: e.pointerId
      };
    },
    [scrollerRef]
  );

  const onPointerMove = useCallback(
    (e: ReactPointerEvent<T>) => {
      const state = dragStateRef.current;
      if (!state.active) return;
      const el = scrollerRef.current;
      if (!el) return;

      const deltaX = e.clientX - state.startX;
      if (!state.moved && Math.abs(deltaX) >= DRAG_THRESHOLD_PX) {
        state.moved = true;
        setDragging(true);
        try {
          el.setPointerCapture(state.pointerId);
        } catch {
          undefined;
        }
      }
      if (state.moved) {
        el.scrollLeft = state.startScrollLeft - deltaX;
      }
    },
    [scrollerRef]
  );

  const endDrag = useCallback(
    (e: ReactPointerEvent<T>) => {
      const state = dragStateRef.current;
      if (!state.active) return;
      const el = scrollerRef.current;
      if (state.moved) {
        suppressClickUntilRef.current = Date.now() + 180;
        if (el && el.hasPointerCapture?.(e.pointerId)) {
          try {
            el.releasePointerCapture(e.pointerId);
          } catch {
            undefined;
          }
        }
      }
      state.active = false;
      state.moved = false;
      state.pointerId = -1;
      setDragging(false);
    },
    [scrollerRef]
  );

  const onClickCapture = useCallback((e: React.MouseEvent<T>) => {
    if (Date.now() < suppressClickUntilRef.current) {
      e.preventDefault();
      e.stopPropagation();
    }
  }, []);

  return {
    dragging,
    isScrollable,
    scrollProgress,
    syncMetrics,
    dragHandlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: endDrag,
      onPointerCancel: endDrag,
      onClickCapture
    }
  };
}

export function useInViewReveal<T extends HTMLElement>(ref: RefObject<T | null>) {
  const [revealed, setRevealed] = useState(() => {
    if (typeof window === 'undefined') return true;
    if (typeof IntersectionObserver === 'undefined') return true;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return true;
    return false;
  });

  useEffect(() => {
    if (revealed) return;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setRevealed(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setRevealed(true);
          observer.disconnect();
        }
      },
      { rootMargin: '80px 0px', threshold: 0.04 }
    );

    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, revealed]);

  return revealed;
}

export function applyCardTilt(e: ReactPointerEvent<HTMLElement>, maxDeg = 4.5) {
  if (e.pointerType !== 'mouse') return;
  const el = e.currentTarget;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return;

  const px = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
  const py = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
  const tiltY = ((px - 0.5) * 2 * maxDeg).toFixed(2);
  const tiltX = ((0.5 - py) * 2 * maxDeg).toFixed(2);

  el.style.setProperty('--tilt-x', `${tiltX}deg`);
  el.style.setProperty('--tilt-y', `${tiltY}deg`);
  el.style.setProperty('--spot-x', `${Math.round(px * 100)}%`);
  el.style.setProperty('--spot-y', `${Math.round(py * 100)}%`);
}

export function resetCardTilt(e: ReactPointerEvent<HTMLElement>) {
  const el = e.currentTarget;
  el.style.setProperty('--tilt-x', '0deg');
  el.style.setProperty('--tilt-y', '0deg');
  el.style.setProperty('--spot-x', '50%');
  el.style.setProperty('--spot-y', '50%');
}
