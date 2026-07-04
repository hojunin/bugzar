// Moved to @bugzar/shared (P1 — docs/roadmap/p1-bugzar-mcp.md Phase 2) so the
// MCP server's get_ai_context tool can derive the same diagnostic headline
// from an extracted report without depending on the viewer app. Re-exported
// here so existing viewer import sites keep working.
export type { Diagnostics } from '@bugzar/shared';
export {
  deriveDiagnostics,
  envLine,
  isFailedRequest,
  requestHeadline,
  shortPath,
} from '@bugzar/shared';
