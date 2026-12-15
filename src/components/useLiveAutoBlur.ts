import { useEffect, useMemo, useRef, useState } from 'react';
import { BROWSER_FILTER_STATUS, electronBridge } from '../electron';
import type { CaptureRect, FilterStatus } from '../electron';

const LIVE_SCAN_INTERVAL_MS = 400;
const LIVE_BLUR_HOLD_MS = 2000;
const CAPTURE_VERTICAL_INSET = 0.12;

export function captureRectFor(element: Element): CaptureRect | null {
  const rect = element.getBoundingClientRect();
  if (rect.width < 8 || rect.height < 8) return null;
  const inset = rect.height * CAPTURE_VERTICAL_INSET;
  return { x: rect.left, y: rect.top + inset, width: rect.width, height: rect.height - inset * 2 };
}

export function useFilterStatus() {
  const bridge = useMemo(() => electronBridge(), []);
  const [status, setStatus] = useState<FilterStatus>(
    bridge ? { available: false, state: 'missing', message: 'Checking content filter...' } : BROWSER_FILTER_STATUS
  );

  useEffect(() => {
    if (!bridge) return;
    let alive = true;
    const checkStatus = bridge.getModelStatus || bridge.filterStatus;
    checkStatus()
      .then((next) => alive && setStatus(next))
      .catch((err: Error) => alive && setStatus({ available: false, state: 'error', message: err.message }));
    return () => {
      alive = false;
    };
  }, [bridge]);

  return { bridge, status, setStatus };
}

interface LiveAutoBlurOptions {
  active: boolean;
  getTarget: () => Element | null;
  onError: (message: string) => void;
}

export function useLiveAutoBlur({ active, getTarget, onError }: LiveAutoBlurOptions): boolean {
  const bridge = useMemo(() => electronBridge(), []);
  const [flagged, setFlagged] = useState(false);
  const inflightRef = useRef(false);
  const lastHitRef = useRef(0);
  const getTargetRef = useRef(getTarget);
  const onErrorRef = useRef(onError);
  getTargetRef.current = getTarget;
  onErrorRef.current = onError;

  useEffect(() => {
    if (!active || !bridge) {
      setFlagged(false);
      return;
    }
    const timer = window.setInterval(async () => {
      const target = getTargetRef.current();
      if (!target || inflightRef.current) return;
      const rect = captureRectFor(target);
      if (!rect) return;
      inflightRef.current = true;
      try {
        const scan = bridge.captureAndScan || bridge.scanRect;
        const result = await scan(rect);
        const now = Date.now();
        if (result.flagged) {
          lastHitRef.current = now;
          setFlagged(true);
        } else if (now - lastHitRef.current > LIVE_BLUR_HOLD_MS) {
          setFlagged(false);
        }
      } catch (err) {
        setFlagged(false);
        onErrorRef.current((err as Error).message);
      } finally {
        inflightRef.current = false;
      }
    }, LIVE_SCAN_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [active, bridge]);

  return flagged;
}
