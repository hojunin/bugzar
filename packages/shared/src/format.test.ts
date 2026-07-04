import { describe, expect, it } from 'vitest';
import { formatCapturedAt, formatClock, formatDurationMs, formatKilobytes } from './format';

describe('formatClock', () => {
  it('formats seconds as M:SS', () => {
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(5)).toBe('0:05');
    expect(formatClock(65)).toBe('1:05');
    expect(formatClock(3600)).toBe('60:00');
  });

  it('floors fractional seconds (scrubber-preview path)', () => {
    expect(formatClock(59.5)).toBe('0:59');
    expect(formatClock(125.9)).toBe('2:05');
  });

  it('preserves the player round vs preview floor difference at call sites', () => {
    const ms = 59500;
    // player Controls: rounds ms to whole seconds before formatting
    expect(formatClock(Math.max(0, Math.round(ms / 1000)))).toBe('1:00');
    // ScrubberPreview: passes fractional seconds, floored inside
    expect(formatClock(Math.max(0, ms) / 1000)).toBe('0:59');
  });
});

describe('formatDurationMs', () => {
  it('rounds to whole milliseconds with unit', () => {
    expect(formatDurationMs(0)).toBe('0 ms');
    expect(formatDurationMs(12.4)).toBe('12 ms');
    expect(formatDurationMs(12.6)).toBe('13 ms');
  });

  it('renders an em dash for unknown durations', () => {
    expect(formatDurationMs(null)).toBe('—');
  });
});

describe('formatKilobytes', () => {
  it('formats bytes as KB with one decimal', () => {
    expect(formatKilobytes(1024)).toBe('1.0 KB');
    expect(formatKilobytes(1536)).toBe('1.5 KB');
  });

  it('renders an em dash for zero or unknown sizes', () => {
    expect(formatKilobytes(0)).toBe('—');
    expect(formatKilobytes(-1)).toBe('—');
  });
});

describe('formatCapturedAt', () => {
  it('formats a local timestamp as YYYY-MM-DD HH:MM:SS with zero padding', () => {
    const ts = new Date(2026, 0, 5, 9, 7, 3).getTime();
    expect(formatCapturedAt(ts)).toBe('2026-01-05 09:07:03');
  });
});
