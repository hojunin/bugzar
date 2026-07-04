/**
 * Epic search combobox machine: prefill, debounced (250ms) search through the
 * OAuth Worker proxy or the legacy service-account route, and selection.
 * searchEpics / last-epic are mocked; the epic-input normalizers run for real
 * so the "bare number → qualified key" path is pinned end to end.
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mocks } = vi.hoisted(() => ({
  mocks: {
    searchEpics: vi.fn(),
    loadLastEpic: vi.fn(),
  },
}));

vi.mock('../oauth/atlassian', () => ({ searchEpics: mocks.searchEpics }));
vi.mock('../ReviewDrawer/last-epic', () => ({ loadLastEpic: mocks.loadLastEpic }));

import type { AuthState } from '../oauth/use-atlassian-auth';
import { useEpicSearch } from '../ReviewDrawer/useEpicSearch';

// Stable references — the hook's search effect depends on these.
const HEADERS: Record<string, string> = {};
const AUTHED: AuthState = {
  kind: 'authenticated',
  session: {
    site: { id: 'cloud-1', url: 'https://acme.atlassian.net', name: 'acme' },
    profile: { accountId: 'acc', displayName: '홍길동', email: null, avatarUrl: null },
  },
};
const NOT_CONNECTED: AuthState = { kind: 'not-connected' };

function Harness({
  defaultEpicKey,
  oauth = true,
  authState = AUTHED,
}: {
  defaultEpicKey?: string;
  oauth?: boolean;
  authState?: AuthState;
}) {
  const s = useEpicSearch({
    defaultEpicKey,
    base: 'https://w.dev',
    headers: HEADERS,
    oauth,
    authState,
  });
  return (
    <div>
      <input
        data-testid="query"
        value={s.query}
        onChange={(e) => s.onQueryChange(e.target.value)}
        onFocus={s.onFocus}
      />
      <span data-testid="key">{s.key}</span>
      <span data-testid="open">{String(s.open)}</span>
      <span data-testid="loading">{String(s.loading)}</span>
      <ul>
        {s.results.map((r) => (
          <li key={r.key}>
            <button type="button" onClick={() => s.select(r)}>
              {r.key}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

const type = (value: string) =>
  fireEvent.change(screen.getByTestId('query'), { target: { value } });

beforeEach(() => {
  mocks.loadLastEpic.mockReturnValue(null);
  mocks.searchEpics.mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('useEpicSearch', () => {
  it('prefills from defaultEpicKey, closed and idle', () => {
    render(<Harness defaultEpicKey="CBPFE-3991" />);
    expect((screen.getByTestId('query') as HTMLInputElement).value).toBe('CBPFE-3991');
    expect(screen.getByTestId('key').textContent).toBe('CBPFE-3991');
    expect(screen.getByTestId('open').textContent).toBe('false');
    expect(mocks.searchEpics).not.toHaveBeenCalled();
  });

  it('prefills from the last-published epic when no default is given', () => {
    mocks.loadLastEpic.mockReturnValue({ key: 'CBPFE-1', summary: 'Login epic' });
    render(<Harness />);
    expect((screen.getByTestId('query') as HTMLInputElement).value).toBe('Login epic');
    expect(screen.getByTestId('key').textContent).toBe('CBPFE-1');
  });

  it('debounces typing into a proxy search and shows the results', async () => {
    mocks.searchEpics.mockResolvedValue([{ key: 'CBPFE-2', summary: 'Checkout epic' }]);
    render(<Harness />);

    type('checkout');
    // Instant feedback: dropdown opens in a loading state before the debounce.
    expect(screen.getByTestId('open').textContent).toBe('true');
    expect(screen.getByTestId('loading').textContent).toBe('true');

    await waitFor(() => expect(screen.getByText('CBPFE-2')).toBeTruthy());
    expect(mocks.searchEpics).toHaveBeenCalledWith(
      { base: 'https://w.dev', headers: HEADERS },
      'cloud-1',
      'checkout',
    );
    expect(screen.getByTestId('loading').textContent).toBe('false');
  });

  it('qualifies a bare issue number with the prefilled project prefix', async () => {
    render(<Harness defaultEpicKey="CBPFE-3991" />);
    type('4001');
    await waitFor(() => expect(mocks.searchEpics).toHaveBeenCalled());
    expect(mocks.searchEpics).toHaveBeenCalledWith(expect.anything(), 'cloud-1', 'CBPFE-4001');
  });

  it('searches nothing in OAuth mode without an authenticated site', async () => {
    render(<Harness authState={NOT_CONNECTED} />);
    type('checkout');
    await waitFor(() => expect(screen.getByTestId('loading').textContent).toBe('false'));
    expect(mocks.searchEpics).not.toHaveBeenCalled();
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
  });

  it('uses the legacy service-account route when oauth is off', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      json: () => Promise.resolve({ epics: [{ key: 'LEG-1', summary: 'Legacy epic' }] }),
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      render(<Harness oauth={false} />);
      type('legacy');
      await waitFor(() => expect(screen.getByText('LEG-1')).toBeTruthy());
      expect(fetchMock).toHaveBeenCalledWith('https://w.dev/jira/epics?q=legacy', {
        headers: HEADERS,
      });
      expect(mocks.searchEpics).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('degrades a failed search to an empty, open dropdown', async () => {
    mocks.searchEpics.mockRejectedValue(new Error('network down'));
    render(<Harness />);
    type('checkout');
    await waitFor(() => expect(screen.getByTestId('loading').textContent).toBe('false'));
    expect(screen.getByTestId('open').textContent).toBe('true');
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
  });

  it('select() commits the epic and closes the dropdown', async () => {
    mocks.searchEpics.mockResolvedValue([{ key: 'CBPFE-2', summary: 'Checkout epic' }]);
    render(<Harness />);
    type('checkout');
    await waitFor(() => expect(screen.getByText('CBPFE-2')).toBeTruthy());

    fireEvent.click(screen.getByText('CBPFE-2'));
    expect((screen.getByTestId('query') as HTMLInputElement).value).toBe('Checkout epic');
    expect(screen.getByTestId('key').textContent).toBe('CBPFE-2');
    expect(screen.getByTestId('open').textContent).toBe('false');
  });

  it('clearing the input closes the dropdown and drops the key', () => {
    render(<Harness />);
    type('checkout');
    type('');
    expect(screen.getByTestId('open').textContent).toBe('false');
    expect(screen.getByTestId('loading').textContent).toBe('false');
    expect(screen.getByTestId('key').textContent).toBe('');
  });
});
