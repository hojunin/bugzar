// Moved to @bugzar/shared (P1 — docs/roadmap/p1-bugzar-mcp.md Phase 2) so the
// MCP server can build the same ReportData shape from an extracted report
// without depending on the viewer app. Re-exported here so existing viewer
// import sites keep working.
export type {
  AssetName,
  DesignElement,
  ParamsError,
  ReportData,
  ReportLoad,
  ReportMeta,
  ReportMode,
  ReportParams,
  VersionStatus,
} from '@bugzar/shared';
