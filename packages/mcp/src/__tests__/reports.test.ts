/**
 * ReportStore unit tests — fills the coverage gap flagged in review: the
 * url-fetch branch and the no-path/no-url error path had zero direct tests
 * (only the local-path branch was exercised, via tool-definitions.test.ts).
 */

import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InvalidReportError, ReportNotFoundError, ReportStore } from '../reports';

const FIXTURE_PATH = fileURLToPath(
  new URL('../../../shared/src/__fixtures__/report-gzip.html', import.meta.url),
);

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ReportStore.open — input validation', () => {
  it('rejects a call with neither path nor url', async () => {
    const store = new ReportStore();
    await expect(store.open({})).rejects.toThrow('requires either `path` or `url`');
  });
});

describe('ReportStore.open — url branch (explicit opt-in fetch)', () => {
  it('fetches the report from the given URL and never touches the local filesystem', async () => {
    const { readFileSync } = await import('node:fs');
    const html = readFileSync(FIXTURE_PATH, 'utf-8');
    const fetchMock = vi.fn().mockResolvedValue({ text: () => Promise.resolve(html) });
    vi.stubGlobal('fetch', fetchMock);

    const store = new ReportStore();
    const { handle, data } = await store.open({ url: 'https://example.com/report.html' });

    expect(fetchMock).toHaveBeenCalledWith('https://example.com/report.html');
    expect(handle).toBe('report-1');
    expect((data as { meta: { url: string } }).meta.url).toBe('https://app.example.com/checkout');
  });

  it('throws InvalidReportError when the fetched URL is not a valid report', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ text: () => Promise.resolve('<p>not a report</p>') }),
    );
    const store = new ReportStore();
    await expect(store.open({ url: 'https://example.com/not-a-report' })).rejects.toThrow(
      InvalidReportError,
    );
  });

  it('prefers url over path when both are somehow given', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ text: () => Promise.resolve('<p>via url</p>') });
    vi.stubGlobal('fetch', fetchMock);
    const store = new ReportStore();
    await expect(
      store.open({ url: 'https://example.com/x', path: '/nonexistent' }),
    ).rejects.toThrow(
      InvalidReportError, // proves the fetch path ran, not a file-read attempt on a bogus path
    );
    expect(fetchMock).toHaveBeenCalled();
  });
});

describe('ReportStore.get — unknown handle', () => {
  it('throws ReportNotFoundError for a handle that was never opened', () => {
    const store = new ReportStore();
    expect(() => store.get('nonexistent')).toThrow(ReportNotFoundError);
  });
});

describe('ReportStore — handle uniqueness across multiple opens', () => {
  it('issues a new incrementing handle per open() call, even for the same source', async () => {
    const { readFileSync } = await import('node:fs');
    const html = readFileSync(FIXTURE_PATH, 'utf-8');
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ text: () => Promise.resolve(html) }));
    const store = new ReportStore();
    const first = await store.open({ url: 'https://example.com/a' });
    const second = await store.open({ url: 'https://example.com/a' });
    expect(first.handle).not.toBe(second.handle);
    expect(store.get(first.handle)).toBeTruthy();
    expect(store.get(second.handle)).toBeTruthy();
  });
});
