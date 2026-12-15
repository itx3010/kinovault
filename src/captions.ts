export interface CaptionCue {
  start: number;
  end: number;
  text: string;
}

function parseTimestamp(value: string): number {
  const parts = value.trim().replace(',', '.').split(':');
  let seconds = 0;
  for (const part of parts) {
    seconds = seconds * 60 + (Number.parseFloat(part) || 0);
  }
  return seconds;
}

export function parseCaptions(source: string): CaptionCue[] {
  const blocks = source.replace(/^\uFEFF/, '').replace(/\r/g, '').split(/\n{2,}/);
  const cues: CaptionCue[] = [];
  for (const block of blocks) {
    const lines = block.split('\n');
    const timingIndex = lines.findIndex((line) => line.includes('-->'));
    if (timingIndex === -1) continue;
    const [rawStart, rawEnd = ''] = lines[timingIndex].split('-->');
    const start = parseTimestamp(rawStart);
    const end = parseTimestamp(rawEnd.trim().split(/\s+/)[0] || '');
    const text = lines
      .slice(timingIndex + 1)
      .join('\n')
      .replace(/<[^>]+>/g, '')
      .replace(/\{\\[^}]+\}/g, '')
      .trim();
    if (text && end > start) cues.push({ start, end, text });
  }
  return cues.sort((a, b) => a.start - b.start);
}

export function activeCueText(cues: CaptionCue[], time: number): string {
  return cues
    .filter((cue) => time >= cue.start && time <= cue.end)
    .map((cue) => cue.text)
    .join('\n');
}

export function formatClock(seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export function formatTimeLeft(seconds: number): string {
  const totalMinutes = Math.max(0, Math.round(seconds / 60));
  if (totalMinutes < 1) return 'Less than 1m left';
  const hrs = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hrs > 0) return mins > 0 ? `${hrs}h ${mins}m left` : `${hrs}h left`;
  return `${mins}m left`;
}
