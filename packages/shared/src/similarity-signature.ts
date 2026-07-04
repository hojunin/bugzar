/**
 * P4 — similarity signature (docs/roadmap/p4-similar-ticket-dedup.md Phase 1).
 *
 * A normalized string built from a captured session's runtime signals (the
 * lead console error + the failing endpoint), used to query Jira for
 * existing tickets that look like the same bug. Bugzar has no report
 * storage of its own, so Jira itself is the corpus — this signature is the
 * search term, not a stored fingerprint.
 *
 * Normalization collapses volatile per-occurrence values (numeric ids,
 * UUIDs, hashes, query strings) to `#` so two captures of the SAME bug with
 * DIFFERENT order ids / request ids / timestamps converge to one signature.
 */

const UUID_RE = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
/** A long hex run not already caught by UUID_RE — hashes, object ids, etc. */
const HEX_HASH_RE = /\b[0-9a-f]{12,}\b/gi;
const DIGIT_RUN_RE = /\d+/g;

const MAX_LEN = 128;

function normalize(s: string): string {
  return s
    .replace(UUID_RE, '#')
    .replace(HEX_HASH_RE, '#')
    .replace(DIGIT_RUN_RE, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/** Path only (query/fragment stripped) — a query string is almost always volatile. */
function normalizePath(url: string): string {
  const path = url.split(/[?#]/)[0] ?? url;
  return normalize(path);
}

export interface SimilaritySignatureInput {
  /** The lead console error's message (first line is enough). */
  consoleMessage?: string;
  /** Top stack frame's function/location — narrows the signature to one call site. */
  topFrame?: string;
  /** The failing request correlated with the symptom. */
  failedRequest?: { method: string; url: string };
  /** Reporter's title — included last since it's the least stable of the four. */
  title?: string;
}

/**
 * Build a normalized signature string from a session's runtime signals.
 * Deterministic; empty input yields an empty string (callers should skip the
 * similar-tickets search rather than query on nothing).
 */
export function buildSimilaritySignature(input: SimilaritySignatureInput): string {
  const parts: string[] = [];
  if (input.failedRequest) {
    parts.push(
      `${input.failedRequest.method.toUpperCase()} ${normalizePath(input.failedRequest.url)}`,
    );
  }
  if (input.consoleMessage) parts.push(normalize(input.consoleMessage));
  if (input.topFrame) parts.push(normalize(input.topFrame));
  if (input.title) parts.push(normalize(input.title));
  if (parts.length === 0) return '';

  // Cap each part BEFORE joining, split evenly across however many parts are
  // present. Capping the joined string instead would let one long part (e.g.
  // failedRequest's path) silently swallow the whole budget and drop topFrame/
  // title entirely -- exactly the fields that disambiguate two unrelated bugs
  // hitting the same endpoint with the same generic error message.
  const perPartCap = Math.floor(MAX_LEN / parts.length);
  return parts
    .map((p) => p.slice(0, perPartCap))
    .join(' | ')
    .slice(0, MAX_LEN);
}
