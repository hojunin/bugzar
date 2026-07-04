// Report handle store — Phase 3 (docs/roadmap/p1-bugzar-mcp.md).
//
// Local-first: `openReport` reads a local file by default. It only performs a
// network fetch when the caller explicitly passes `url` — never inferred, never
// automatic, so the "local file only" guarantee holds unless the user opts in.

import { readFile } from 'node:fs/promises';
import { extractReportData, type ReportData } from '@bugzar/shared';

export interface OpenReportInput {
  /** Path to a local self-contained report HTML file. */
  path?: string;
  /** Explicit opt-in: fetch a report from this URL instead of a local file. */
  url?: string;
}

export interface ReportHandle {
  handle: string;
  data: ReportData;
}

export class ReportNotFoundError extends Error {
  constructor(handle: string) {
    super(`No open report for handle "${handle}". Call open_report first.`);
    this.name = 'ReportNotFoundError';
  }
}

export class InvalidReportError extends Error {
  constructor(source: string) {
    super(`"${source}" is not a valid Bugzar report (missing or corrupt bugzar-data block).`);
    this.name = 'InvalidReportError';
  }
}

/** In-memory handle -> report data. One process = one session's worth of reports. */
export class ReportStore {
  private reports = new Map<string, ReportData>();
  private nextId = 1;

  async open(input: OpenReportInput): Promise<ReportHandle> {
    const source = input.url ?? input.path;
    if (!source) throw new Error('open_report requires either `path` or `url`.');

    const html = input.url
      ? await (await fetch(input.url)).text()
      : await readFile(input.path as string, 'utf-8');

    const data = (await extractReportData(html)) as ReportData | null;
    if (!data) throw new InvalidReportError(source);

    const handle = `report-${this.nextId++}`;
    this.reports.set(handle, data);
    return { handle, data };
  }

  get(handle: string): ReportData {
    const data = this.reports.get(handle);
    if (!data) throw new ReportNotFoundError(handle);
    return data;
  }
}
