// Programmatic entry — for tests and for embedding the server elsewhere.

export { type OpenReportInput, type ReportHandle, ReportStore } from './reports';
export { createServer, SERVER_NAME, SERVER_VERSION } from './server';
export { createToolDefinitions, type ToolContent, type ToolDefinition } from './tool-definitions';
