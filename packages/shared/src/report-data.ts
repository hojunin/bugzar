/**
 * P1 — report HTML → ReportData extraction (docs/roadmap/p1-bugzar-mcp.md).
 *
 * The self-contained report embeds its data as
 * `<script type="application/json" id="bugzar-data" data-encoding="gzip|identity">`
 * holding base64(±gzip) JSON — see sdk/src/export.ts `buildHtml`. This module is
 * the inverse: it is the foundation the `@bugzar/mcp` server reads reports through.
 *
 * Anchors on the `id="bugzar-data"` tag with a narrow regex (attribute order
 * matches `buildHtml`'s literal template) rather than a full HTML parser — the
 * report is Bugzar's own output, not arbitrary third-party markup.
 */

const DATA_BLOCK_RE =
  /<script type="application\/json" id="bugzar-data" data-encoding="(gzip|identity)">([^<]*)<\/script>/;

const base64ToBytes = (b64: string): Uint8Array => {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
};

const gunzip = async (bytes: Uint8Array): Promise<Uint8Array> => {
  const ds = new DecompressionStream('gzip');
  const writer = ds.writable.getWriter();
  // Truncated/corrupt input can reject write() or close() independently of the
  // read side below. Both must be observed together (Promise.all) — firing
  // them with a bare `void` leaves an orphaned rejection that bypasses this
  // module's try/catch entirely and crashes a long-lived host process (e.g.
  // @bugzar/mcp's stdio server) via Node's unhandledRejection.
  const [, buf] = await Promise.all([
    (async () => {
      await writer.write(bytes);
      await writer.close();
    })(),
    new Response(ds.readable).arrayBuffer(),
  ]);
  return new Uint8Array(buf);
};

/**
 * Parse a self-contained report HTML string back into its embedded ReportData.
 * Returns `null` for anything that is not a valid Bugzar report (missing data
 * block, corrupt base64/gzip, invalid JSON) — callers turn that into a user
 * message, never a crash.
 */
export async function extractReportData(html: string): Promise<unknown | null> {
  const match = html.match(DATA_BLOCK_RE);
  if (!match) return null;
  const [, encoding, b64] = match;

  let bytes: Uint8Array;
  try {
    bytes = base64ToBytes(b64 ?? '');
  } catch {
    return null;
  }

  if (encoding === 'gzip') {
    try {
      bytes = await gunzip(bytes);
    } catch {
      return null;
    }
  }

  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return null;
  }
}
