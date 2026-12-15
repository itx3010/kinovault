export type SkipAction = 'skip' | 'blur';

export interface SkipRange {
  start: number;
  end: number;
  action: SkipAction;
}

export type SkipMap = Record<string, SkipRange[]>;

export const SKIPS_STORAGE_KEY = 'kinovault:skips';
export const SCAN_HIT_PADDING_SECONDS = 2;
const MIN_RANGE_SECONDS = 0.5;

function isRange(value: unknown): value is SkipRange {
  if (!value || typeof value !== 'object') return false;
  const range = value as Record<string, unknown>;
  return (
    typeof range.start === 'number' &&
    typeof range.end === 'number' &&
    Number.isFinite(range.start) &&
    Number.isFinite(range.end) &&
    range.end - range.start >= MIN_RANGE_SECONDS &&
    (range.action === 'skip' || range.action === 'blur')
  );
}

export function sanitizeSkipMap(value: unknown): SkipMap {
  const result: SkipMap = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return result;
  for (const [key, list] of Object.entries(value as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue;
    const ranges = list.filter(isRange).map((r) => ({
      start: Math.max(0, r.start),
      end: r.end,
      action: r.action
    }));
    if (ranges.length) result[key] = normalizeRanges(ranges);
  }
  return result;
}

export function normalizeRanges(ranges: SkipRange[]): SkipRange[] {
  const out: SkipRange[] = [];
  for (const action of ['skip', 'blur'] as const) {
    const sorted = ranges.filter((r) => r.action === action).sort((a, b) => a.start - b.start);
    for (const range of sorted) {
      const last = out.length && out[out.length - 1].action === action ? out[out.length - 1] : null;
      if (last && range.start <= last.end) last.end = Math.max(last.end, range.end);
      else out.push({ ...range });
    }
  }
  return out.sort((a, b) => a.start - b.start || a.action.localeCompare(b.action));
}

export function mergeSkipMaps(...maps: SkipMap[]): SkipMap {
  const combined: SkipMap = {};
  for (const map of maps) {
    for (const [key, ranges] of Object.entries(map)) {
      combined[key] = [...(combined[key] || []), ...ranges];
    }
  }
  for (const key of Object.keys(combined)) combined[key] = normalizeRanges(combined[key]);
  return combined;
}

export function groupScanHits(hitTimes: number[], duration: number, padding = SCAN_HIT_PADDING_SECONDS): SkipRange[] {
  const ranges = hitTimes.map((t) => ({
    start: Math.max(0, t - padding),
    end: duration > 0 ? Math.min(duration, t + padding) : t + padding,
    action: 'blur' as const
  }));
  return normalizeRanges(ranges);
}

export function rangeAt(ranges: SkipRange[], time: number, action: SkipAction): SkipRange | null {
  return ranges.find((r) => r.action === action && time >= r.start && time < r.end) || null;
}

export function loadLocalSkips(): SkipMap {
  try {
    return sanitizeSkipMap(JSON.parse(localStorage.getItem(SKIPS_STORAGE_KEY) || '{}'));
  } catch {
    return {};
  }
}

export function saveLocalSkips(map: SkipMap): void {
  try {
    localStorage.setItem(SKIPS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    return;
  }
}

export async function fetchSharedSkips(): Promise<SkipMap> {
  try {
    const response = await fetch('./skips.json', { cache: 'no-cache' });
    if (!response.ok) return {};
    return sanitizeSkipMap(await response.json());
  } catch {
    return {};
  }
}
