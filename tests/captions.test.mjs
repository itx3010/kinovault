import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { activeCueText, formatClock, formatTimeLeft, parseCaptions } from '../src/captions.ts';

const SRT = `1
00:00:01,000 --> 00:00:03,500
Hello <i>there</i>

2
00:00:04,000 --> 00:00:06,000
Second line
continues
`;

const VTT = `WEBVTT

00:01.000 --> 00:02.000 align:center
{\\an8}Short form
`;

describe('caption parsing', () => {
  it('parses srt cues with comma milliseconds and strips markup', () => {
    const cues = parseCaptions(SRT);
    assert.equal(cues.length, 2);
    assert.deepEqual(cues[0], { start: 1, end: 3.5, text: 'Hello there' });
    assert.equal(cues[1].text, 'Second line\ncontinues');
  });

  it('parses vtt cues with short timestamps and cue settings', () => {
    const cues = parseCaptions(VTT);
    assert.deepEqual(cues, [{ start: 1, end: 2, text: 'Short form' }]);
  });

  it('returns the active cue text for a time', () => {
    const cues = parseCaptions(SRT);
    assert.equal(activeCueText(cues, 2), 'Hello there');
    assert.equal(activeCueText(cues, 3.8), '');
  });

  it('formats clocks and time left', () => {
    assert.equal(formatClock(65), '1:05');
    assert.equal(formatClock(3725), '1:02:05');
    assert.equal(formatTimeLeft(20), 'Less than 1m left');
    assert.equal(formatTimeLeft(47 * 60), '47m left');
    assert.equal(formatTimeLeft(90 * 60), '1h 30m left');
  });
});
