/**
 * P4 — useSimilarTickets contract (docs/roadmap/p4-similar-ticket-dedup.md).
 * Reference only: success shows the list, failure/no-Worker/no-signature all
 * degrade to an empty list — NEVER an error state, NEVER a blocked publish.
 */

import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mocks } = vi.hoisted(() => ({
  mocks: { searchSimilarTickets: vi.fn() },
}));

vi.mock('../oauth/atlassian', () => ({ searchSimilarTickets: mocks.searchSimilarTickets }));

import type { AuthState } from '../oauth/use-atlassian-auth';
import { useSimilarTickets } from '../ReviewDrawer/useSimilarTickets';

const HEADERS: Record<string, string> = {};
const AUTHED: AuthState = {
  kind: 'authenticated',
  session: {
    site: { id: 'cloud-1', url: 'https://acme.atlassian.net', name: 'acme' },
    profile: { accountId: 'acc', displayName: '홍길동', email: null, avatarUrl: null },
  },
};
const NOT_CONNECTED: AuthState = { kind: 'not-connected' };

const TICKET = {
  key: 'CBPFE-42',
  summary: 'Checkout crashes on submit',
  status: 'Open',
  updated: '2026-07-01',
  url: 'https://acme.atlassian.net/browse/CBPFE-42',
};

function Harness({
  oauth = true,
  authState = AUTHED,
  projectKey = 'CBPFE',
  signature = 'post /api/checkout | typeerror',
}: {
  oauth?: boolean;
  authState?: AuthState;
  projectKey?: string;
  signature?: string;
}) {
  const s = useSimilarTickets({
    oauth,
    base: 'https://w.dev',
    headers: HEADERS,
    authState,
    projectKey,
    signature,
  });
  return (
    <div>
      <span data-testid="loading">{String(s.loading)}</span>
      <ul>
        {s.tickets.map((t) => (
          <li key={t.key}>{t.key}</li>
        ))}
      </ul>
    </div>
  );
}

beforeEach(() => {
  mocks.searchSimilarTickets.mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('useSimilarTickets — success', () => {
  it('shows the tickets the Worker returns (OAuth route)', async () => {
    mocks.searchSimilarTickets.mockResolvedValue([TICKET]);
    render(<Harness />);
    await waitFor(() => expect(screen.getByText('CBPFE-42')).toBeTruthy());
    expect(mocks.searchSimilarTickets).toHaveBeenCalledWith(
      { base: 'https://w.dev', headers: HEADERS },
      'cloud-1',
      'CBPFE',
      'post /api/checkout | typeerror',
    );
    await waitFor(() => expect(screen.getByTestId('loading').textContent).toBe('false'));
  });

  it('uses the legacy service-account route when oauth is off', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue({ json: () => Promise.resolve({ tickets: [TICKET] }) });
    vi.stubGlobal('fetch', fetchMock);
    render(<Harness oauth={false} />);
    await waitFor(() => expect(screen.getByText('CBPFE-42')).toBeTruthy());
    expect(fetchMock).toHaveBeenCalledWith(
      'https://w.dev/jira/similar?project=CBPFE&q=post+%2Fapi%2Fcheckout+%7C+typeerror',
      { headers: HEADERS },
    );
    expect(mocks.searchSimilarTickets).not.toHaveBeenCalled();
  });
});

describe('useSimilarTickets — degrades to empty, never an error state', () => {
  it('degrades a rejected search to an empty list', async () => {
    mocks.searchSimilarTickets.mockRejectedValue(new Error('worker 500'));
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('loading').textContent).toBe('false'));
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
  });

  it('never calls the Worker without a signature (no captured runtime signal)', () => {
    render(<Harness signature="" />);
    expect(mocks.searchSimilarTickets).not.toHaveBeenCalled();
  });

  it('never calls the Worker without a project (no epic chosen yet)', () => {
    render(<Harness projectKey="" />);
    expect(mocks.searchSimilarTickets).not.toHaveBeenCalled();
  });

  it('OAuth mode without an authenticated site never calls the Worker', () => {
    render(<Harness authState={NOT_CONNECTED} />);
    expect(mocks.searchSimilarTickets).not.toHaveBeenCalled();
  });
});
