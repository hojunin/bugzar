// Moved to @bugzar/shared (P1 — docs/roadmap/p1-bugzar-mcp.md Phase 2) so the
// MCP server's get_ai_context tool is the SAME curation logic Copy for AI uses,
// not a reimplementation. Re-exported here so existing viewer import sites
// keep working.
export type { Diagnostics } from '@bugzar/shared';
export {
  extractErrorHint,
  formatConsoleErrorForAI,
  formatRequestForAI,
  formatSessionForAI,
} from '@bugzar/shared';
