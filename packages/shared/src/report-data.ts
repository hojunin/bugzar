/**
 * P1 — report HTML → ReportData extraction (docs/roadmap/p1-bugzar-mcp.md).
 *
 * The self-contained report embeds its data as
 * `<script type="application/json" id="bugzar-data" data-encoding="gzip|identity">`
 * holding base64(±gzip) JSON — see sdk/src/export.ts `buildHtml`. This module is
 * the inverse: it is the foundation the `@bugzar/mcp` server reads reports through.
 *
 * SHELL today (returns null for every input) — the behavioral contract is pinned
 * in report-data.test.ts; assertions stay `it.todo` until the P1 implement pass.
 */

/**
 * Parse a self-contained report HTML string back into its embedded ReportData.
 * Returns `null` for anything that is not a valid Bugzar report (missing data
 * block, corrupt base64/gzip, invalid JSON) — callers turn that into a user
 * message, never a crash.
 */
export async function extractReportData(_html: string): Promise<unknown | null> {
  return null;
}
