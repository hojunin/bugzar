import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { mocks } = vi.hoisted(() => ({
  mocks: {
    loadSession: vi.fn(),
    connectAtlassian: vi.fn(),
    checkConnected: vi.fn(),
    logout: vi.fn(),
  },
}));

vi.mock('../oauth/atlassian', () => mocks);

import { useAtlassianAuth } from '../oauth/use-atlassian-auth';

// The client session holds NO tokens — only the non-secret site + profile.
const SESSION = {
  site: { id: 'cloud-1', url: 'https://acme.atlassian.net', name: 'acme' },
  profile: { accountId: 'acc', displayName: '홍길동', email: null, avatarUrl: null },
};

function Harness() {
  const a = useAtlassianAuth('https://w.dev', 'cid');
  return (
    <div>
      <span data-testid="state">{a.state.kind}</span>
      {a.state.kind === 'authenticated' ? (
        <span data-testid="who">{a.state.session.profile.displayName}</span>
      ) : null}
      <button type="button" onClick={() => void a.connect()}>
        connect
      </button>
      <button type="button" onClick={a.disconnect}>
        disconnect
      </button>
    </div>
  );
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('useAtlassianAuth', () => {
  it('starts not-connected when there is no cached session', () => {
    mocks.loadSession.mockReturnValue(null);
    render(<Harness />);
    expect(screen.getByTestId('state').textContent).toBe('not-connected');
    expect(mocks.checkConnected).not.toHaveBeenCalled();
  });

  it('hydrates as authenticated only after the cookie session is confirmed live', async () => {
    mocks.loadSession.mockReturnValue(SESSION);
    mocks.checkConnected.mockResolvedValue(true);
    render(<Harness />);
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('authenticated'));
    expect(screen.getByTestId('who').textContent).toBe('홍길동');
  });

  it('stays not-connected when the cached identity has no live cookie session (e.g. after reload in header mode)', async () => {
    mocks.loadSession.mockReturnValue(SESSION);
    mocks.checkConnected.mockResolvedValue(false);
    render(<Harness />);
    await waitFor(() => expect(mocks.checkConnected).toHaveBeenCalled());
    expect(screen.getByTestId('state').textContent).toBe('not-connected');
  });

  it('connect() runs OAuth and becomes authenticated; disconnect() logs out', async () => {
    mocks.loadSession.mockReturnValue(null);
    mocks.connectAtlassian.mockResolvedValue({ ok: true, session: SESSION });
    render(<Harness />);
    expect(screen.getByTestId('state').textContent).toBe('not-connected');

    fireEvent.click(screen.getByText('connect'));
    await waitFor(() => expect(screen.getByTestId('state').textContent).toBe('authenticated'));
    expect(mocks.connectAtlassian).toHaveBeenCalled();

    fireEvent.click(screen.getByText('disconnect'));
    expect(screen.getByTestId('state').textContent).toBe('not-connected');
    expect(mocks.logout).toHaveBeenCalled();
  });
});
