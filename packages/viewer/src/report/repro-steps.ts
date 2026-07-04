// Moved to @bugzar/shared (P1 — docs/roadmap/p1-bugzar-mcp.md Phase 2) so the
// MCP server's get_repro_steps tool derives the SAME steps the Steps panel
// shows and Copy for AI embeds, not a reimplementation. Re-exported here so
// existing viewer import sites keep working.
export type { ReproStep } from '@bugzar/shared';
export { extractReproSteps, reproStepText } from '@bugzar/shared';
