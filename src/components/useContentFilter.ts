import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { BROWSER_FILTER_STATUS, electronBridge } from '../electron';
import type { CaptureRect, FilterStatus } from '../electron';
import {
  fetchSharedSkips,
  groupScanHits,
  loadLocalSkips,
  mergeSkipMaps,
  normalizeRanges,
  rangeAt,
  saveLocalSkips
} from '../skips';
import type { SkipMap, SkipRange } from '../skips';

const LIVE_SCAN_INTERVAL_MS = 400;
const LIVE_BLUR_HOLD_MS = 2000;
const PRE_SCAN_STEP_SECONDS = 2;
const SEEK_SETTLE_TIMEOUT_MS = 5000;
const CAPTURE_VERTICAL_INSET = 0.12;
const MIN_MARKED_RANGE_SECONDS = 0.5;

export interface PreScanState {
  running: boolean;
  progress: number;
  message: string | null;
}

interface UseContentFilterOptions {
  videoRef: RefObject<HTMLVideoElement | null>;
  contentKey: string;
  currentTime: number;
  playing: boolean;
  seekTo: (time: number) => void;
}

function captureRectFor(video: HTMLVideoElement): CaptureRect | null {
  const rect = video.getBoundingClientRect();
  if (rect.width < 8 || rect.height < 8) return null;
  const inset = rect.height * CAPTURE_VERTICAL_INSET;
  return { x: rect.left, y: rect.top + inset, width: rect.width, height: rect.height - inset * 2 };
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
}

function seekAndSettle(video: HTMLVideoElement, time: number): Promise<void> {
  return new Promise((resolve) => {
    const finish = () => {
      window.clearTimeout(timer);
      video.removeEventListener('seeked', finish);
      nextFrame().then(resolve);
    };
    const timer = window.setTimeout(finish, SEEK_SETTLE_TIMEOUT_MS);
    video.addEventListener('seeked', finish);
    video.currentTime = time;
  });
}

function downloadJson(json: string, filename: string) {
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function useContentFilter({ videoRef, contentKey, currentTime, playing, seekTo }: UseContentFilterOptions) {
  const bridge = useMemo(() => electronBridge(), []);
  const [status, setStatus] = useState<FilterStatus>(
    bridge ? { available: false, state: 'missing', message: 'Checking content filter...' } : BROWSER_FILTER_STATUS
  );
  const [localMap, setLocalMap] = useState<SkipMap>(() => loadLocalSkips());
  const [sharedMap, setSharedMap] = useState<SkipMap>({});
  const [pendingStart, setPendingStart] = useState<number | null>(null);
  const [autoBlur, setAutoBlur] = useState(false);
  const [liveFlagged, setLiveFlagged] = useState(false);
  const [preScan, setPreScan] = useState<PreScanState>({ running: false, progress: 0, message: null });
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const cancelScanRef = useRef(false);
  const liveInflightRef = useRef(false);
  const lastLiveHitRef = useRef(0);

  useEffect(() => {
    let alive = true;
    fetchSharedSkips().then((map) => alive && setSharedMap(map));
    if (bridge) {
      bridge
        .filterStatus()
        .then((next) => alive && setStatus(next))
        .catch((err: Error) => alive && setStatus({ available: false, state: 'error', message: err.message }));
    }
    return () => {
      alive = false;
      cancelScanRef.current = true;
    };
  }, [bridge]);

  const localRanges = useMemo(() => localMap[contentKey] || [], [localMap, contentKey]);
  const sharedRanges = useMemo(() => sharedMap[contentKey] || [], [sharedMap, contentKey]);
  const ranges = useMemo(() => normalizeRanges([...sharedRanges, ...localRanges]), [sharedRanges, localRanges]);

  const updateLocalRanges = useCallback(
    (updater: (prev: SkipRange[]) => SkipRange[]) => {
      setLocalMap((prev) => {
        const nextRanges = normalizeRanges(updater(prev[contentKey] || []));
        const next = { ...prev };
        if (nextRanges.length) next[contentKey] = nextRanges;
        else delete next[contentKey];
        saveLocalSkips(next);
        return next;
      });
    },
    [contentKey]
  );

  useEffect(() => {
    if (preScan.running) return;
    const skip = rangeAt(ranges, currentTime, 'skip');
    if (skip) seekTo(skip.end);
  }, [currentTime, preScan.running, ranges, seekTo]);

  const liveActive = autoBlur && status.available && playing && !preScan.running;

  useEffect(() => {
    if (!liveActive || !bridge) {
      setLiveFlagged(false);
      return;
    }
    const timer = window.setInterval(async () => {
      const video = videoRef.current;
      if (!video || liveInflightRef.current) return;
      const rect = captureRectFor(video);
      if (!rect) return;
      liveInflightRef.current = true;
      try {
        const result = await bridge.scanRect(rect);
        const now = Date.now();
        if (result.flagged) {
          lastLiveHitRef.current = now;
          setLiveFlagged(true);
        } else if (now - lastLiveHitRef.current > LIVE_BLUR_HOLD_MS) {
          setLiveFlagged(false);
        }
      } catch (err) {
        setAutoBlur(false);
        setStatus({ available: false, state: 'error', message: (err as Error).message });
      } finally {
        liveInflightRef.current = false;
      }
    }, LIVE_SCAN_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [bridge, liveActive, videoRef]);

  const startPreScan = useCallback(async () => {
    const video = videoRef.current;
    if (!bridge || !video || !status.available || preScan.running) return;
    const total = video.duration;
    if (!Number.isFinite(total) || total <= 0) {
      setPreScan({ running: false, progress: 0, message: 'Wait for the video to load before scanning.' });
      return;
    }
    cancelScanRef.current = false;
    const wasPlaying = !video.paused;
    const origin = video.currentTime;
    video.pause();
    setPreScan({ running: true, progress: 0, message: null });
    const hits: number[] = [];
    let failure: string | null = null;
    for (let t = 0; t < total; t += PRE_SCAN_STEP_SECONDS) {
      if (cancelScanRef.current) break;
      await seekAndSettle(video, t);
      const rect = captureRectFor(video);
      if (!rect) continue;
      try {
        const result = await bridge.scanRect(rect);
        if (result.flagged) hits.push(t);
      } catch (err) {
        failure = (err as Error).message;
        break;
      }
      setPreScan({ running: true, progress: Math.min(1, (t + PRE_SCAN_STEP_SECONDS) / total), message: null });
    }
    const cancelled = cancelScanRef.current;
    const found = groupScanHits(hits, total);
    if (found.length) updateLocalRanges((prev) => [...prev, ...found]);
    if (videoRef.current === video) {
      await seekAndSettle(video, origin);
      if (wasPlaying) video.play().catch(() => undefined);
    }
    const summary = failure
      ? `Scan stopped: ${failure}`
      : `${cancelled ? 'Scan cancelled' : 'Scan complete'}: ${found.length} blur range${found.length === 1 ? '' : 's'} added.`;
    setPreScan({ running: false, progress: cancelled ? 0 : 1, message: summary });
  }, [bridge, preScan.running, status.available, updateLocalRanges, videoRef]);

  const cancelPreScan = useCallback(() => {
    cancelScanRef.current = true;
  }, []);

  const markStart = useCallback(() => setPendingStart(currentTime), [currentTime]);

  const markEnd = useCallback(() => {
    if (pendingStart === null) return;
    const start = Math.min(pendingStart, currentTime);
    const end = Math.max(pendingStart, currentTime);
    setPendingStart(null);
    if (end - start < MIN_MARKED_RANGE_SECONDS) return;
    updateLocalRanges((prev) => [...prev, { start, end, action: 'skip' }]);
  }, [currentTime, pendingStart, updateLocalRanges]);

  const removeRange = useCallback(
    (target: SkipRange) => {
      updateLocalRanges((prev) =>
        prev.filter((r) => !(r.start === target.start && r.end === target.end && r.action === target.action))
      );
    },
    [updateLocalRanges]
  );

  const exportSkips = useCallback(async () => {
    const json = JSON.stringify(mergeSkipMaps(sharedMap, localMap), null, 2);
    try {
      if (bridge) {
        const result = await bridge.saveSkips(json);
        setExportMessage(result.saved ? `Saved to ${result.filePath}` : null);
      } else {
        downloadJson(json, 'skips.json');
        setExportMessage('Downloaded skips.json');
      }
    } catch (err) {
      setExportMessage(`Export failed: ${(err as Error).message}`);
    }
  }, [bridge, localMap, sharedMap]);

  const inBlurRange = !preScan.running && rangeAt(ranges, currentTime, 'blur') !== null;

  return {
    isDesktop: Boolean(bridge),
    status,
    localRanges,
    sharedRanges,
    pendingStart,
    autoBlur,
    setAutoBlur,
    preScan,
    exportMessage,
    shouldBlur: !preScan.running && (liveFlagged || inBlurRange),
    startPreScan,
    cancelPreScan,
    markStart,
    markEnd,
    removeRange,
    exportSkips
  };
}
