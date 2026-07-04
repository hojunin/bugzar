/**
 * Publish state machine: edit → publishing → done on success, back to edit
 * with the error flag on failure. Pins both routes — OAuth (publishIssue via
 * the Worker proxy, filing as the user) and the legacy service-account fetch —
 * plus the last-epic persistence rules (never for stubbed publishes).
 */

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { mocks } = vi.hoisted(() => ({
  mocks: {
    publishIssue: vi.fn(),
    saveLastEpic: vi.fn(),
  },
}));

vi.mock('../oauth/atlassian', () => ({ publishIssue: mocks.publishIssue }));
vi.mock('../ReviewDrawer/last-epic', () => ({ saveLastEpic: mocks.saveLastEpic }));

import type { AuthState } from '../oauth/use-atlassian-auth';
import type { PublishResult } from '../public-types';
import { usePublish } from '../ReviewDrawer/usePublish';

const HEADERS: Record<string, string> = {};
const AUTHED: AuthState = {
  kind: 'authenticated',
  session: {
    site: { id: 'cloud-1', url: 'https://acme.atlassian.net', name: 'acme' },
    profile: { accountId: 'acc', displayName: '홍길동', email: null, avatarUrl: null },
  },
};
const NOT_CONNECTED: AuthState = { kind: 'not-connected' };

interface HarnessProps {
  oauth?: boolean;
  mode?: 'bug' | 'design';
  authState?: AuthState;
  epicKey?: string;
  onPublished?: (result: PublishResult) => void;
}

function Harness({
  oauth = true,
  mode = 'bug',
  authState = AUTHED,
  epicKey = 'CBPFE-3991',
  onPublished,
}: HarnessProps) {
  const p = usePublish({
    oauth,
    base: 'https://w.dev',
    headers: HEADERS,
    mode,
    authState,
    title: '  Login breaks  ',
    description: 'steps to reproduce',
    epicKey,
    epicQuery: 'Login epic',
    getDescAdf: () => null,
    onPublished,
  });
  return (
    <div>
      <span data-testid="phase">{p.phase}</span>
      <span data-testid="error">{String(p.error)}</span>
      <span data-testid="issue">{p.published?.issueKey ?? ''}</span>
      <button type="button" onClick={() => void p.publish()}>
        publish
      </button>
    </div>
  );
}

const clickPublish = () => fireEvent.click(screen.getByText('publish'));
const phase = () => screen.getByTestId('phase').textContent;

beforeEach(() => {
  mocks.publishIssue.mockResolvedValue({
    issueKey: 'CBPFE-4002',
    issueUrl: 'https://acme.atlassian.net/browse/CBPFE-4002',
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe('usePublish — OAuth route', () => {
  it('publishes as the user: trimmed title, project from the epic key', async () => {
    const onPublished = vi.fn();
    render(<Harness onPublished={onPublished} />);
    expect(phase()).toBe('edit');

    clickPublish();
    await waitFor(() => expect(phase()).toBe('done'));

    expect(mocks.publishIssue).toHaveBeenCalledWith(
      { base: 'https://w.dev', headers: HEADERS },
      expect.objectContaining({
        cloudId: 'cloud-1',
        siteUrl: 'https://acme.atlassian.net',
        projectKey: 'CBPFE',
        title: 'Login breaks',
        issueType: 'Bug',
        epicKey: 'CBPFE-3991',
      }),
    );
    expect(screen.getByTestId('issue').textContent).toBe('CBPFE-4002');
    expect(mocks.saveLastEpic).toHaveBeenCalledWith('CBPFE-3991', 'Login epic');
    expect(onPublished).toHaveBeenCalledWith(
      expect.objectContaining({ issueKey: 'CBPFE-4002', stubbed: false }),
    );
  });

  it('files design-mode reports as Task', async () => {
    render(<Harness mode="design" />);
    clickPublish();
    await waitFor(() => expect(phase()).toBe('done'));
    expect(mocks.publishIssue).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ issueType: 'Task' }),
    );
  });

  it('falls back to edit with the error flag when not connected', async () => {
    render(<Harness authState={NOT_CONNECTED} />);
    clickPublish();
    await waitFor(() => expect(screen.getByTestId('error').textContent).toBe('true'));
    expect(phase()).toBe('edit');
    expect(mocks.publishIssue).not.toHaveBeenCalled();
    expect(mocks.saveLastEpic).not.toHaveBeenCalled();
  });

  it('surfaces a rejected publish as error + edit, keeping nothing published', async () => {
    mocks.publishIssue.mockRejectedValue(new Error('worker 502'));
    render(<Harness />);
    clickPublish();
    await waitFor(() => expect(screen.getByTestId('error').textContent).toBe('true'));
    expect(phase()).toBe('edit');
    expect(screen.getByTestId('issue').textContent).toBe('');
  });
});

describe('usePublish — legacy service-account route', () => {
  const stubFetch = (response: { ok: boolean; status?: number; body?: unknown }) => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: response.ok,
      status: response.status ?? 200,
      json: () => Promise.resolve(response.body ?? {}),
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };

  it('POSTs to /jira/publish and remembers the epic on a real publish', async () => {
    const fetchMock = stubFetch({
      ok: true,
      body: { issueKey: 'CBPFE-5', issueUrl: 'https://j/browse/CBPFE-5', stubbed: false },
    });
    render(<Harness oauth={false} />);
    clickPublish();
    await waitFor(() => expect(phase()).toBe('done'));

    const [url, init] = fetchMock.mock.calls[0] ?? [];
    expect(url).toBe('https://w.dev/jira/publish');
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual(
      expect.objectContaining({
        title: 'Login breaks',
        projectKey: 'CBPFE',
        epicKey: 'CBPFE-3991',
        description: 'steps to reproduce',
      }),
    );
    expect(mocks.saveLastEpic).toHaveBeenCalledWith('CBPFE-3991', 'Login epic');
  });

  it('does NOT remember the epic for a stubbed publish', async () => {
    stubFetch({ ok: true, body: { issueKey: 'STUB-1', issueUrl: '', stubbed: true } });
    render(<Harness oauth={false} />);
    clickPublish();
    await waitFor(() => expect(phase()).toBe('done'));
    expect(screen.getByTestId('issue').textContent).toBe('STUB-1');
    expect(mocks.saveLastEpic).not.toHaveBeenCalled();
  });

  it('treats a non-2xx response as a failed publish', async () => {
    stubFetch({ ok: false, status: 500 });
    render(<Harness oauth={false} />);
    clickPublish();
    await waitFor(() => expect(screen.getByTestId('error').textContent).toBe('true'));
    expect(phase()).toBe('edit');
    expect(mocks.saveLastEpic).not.toHaveBeenCalled();
  });
});
