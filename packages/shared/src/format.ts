/**
 * Display formatters shared by the viewer panels and the SDK toolbar.
 * Each one pins the exact output previously duplicated at the call sites.
 * Callers own any ms→seconds conversion for the clock: the player rounds
 * while the scrubber preview floors, and that difference must stay visible
 * at the call site.
 */

/** `M:SS` playback clock from seconds (floors both minute and second parts). */
export const formatClock = (totalSeconds: number): string =>
  `${Math.floor(totalSeconds / 60)}:${String(Math.floor(totalSeconds % 60)).padStart(2, '0')}`;

/** `123 ms`, rounded; `—` when the duration is unknown. */
export const formatDurationMs = (ms: number | null): string =>
  ms != null ? `${Math.round(ms)} ms` : '—';

/** `12.3 KB` from bytes; `—` for zero/unknown sizes. */
export const formatKilobytes = (bytes: number): string =>
  bytes > 0 ? `${(bytes / 1024).toFixed(1)} KB` : '—';

const pad = (n: number): string => String(n).padStart(2, '0');

/** Local `YYYY-MM-DD HH:MM:SS` — captured-at timestamp shown in system info. */
export function formatCapturedAt(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
