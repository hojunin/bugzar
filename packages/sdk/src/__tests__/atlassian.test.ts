import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type AtlassianSession,
  base64UrlEncode,
  buildAuthorizeUrl,
  checkConnected,
  clearSession,
  fetchSites,
  loadSession,
  publishIssue,
  saveSession,
} from '../oauth/atlassian';

const target = { base: 'https://w.dev', headers: {} };
const uiSession = (): AtlassianSession => ({
  site: { id: 'cloud-1', url: 'https://acme.atlassian.net', name: 'acme' },
  profile: { accountId: 'acc', displayName: '홍길동', email: null, avatarUrl: null },
});

beforeEach(() => {
  // happy-dom's localStorage is a no-op in this runner; use an in-memory stub.
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, String(v)),
    removeItem: (k: string) => void store.delete(k),
    clear: () => store.clear(),
  });
});
afterEach(() => vi.restoreAllMocks());

describe('PKCE + authorize URL', () => {
  it('base64UrlEncode is URL-safe and unpadded', () => {
    expect(base64UrlEncode(new Uint8Array([1, 2, 3]))).toBe('AQID');
    expect(base64UrlEncode(new Uint8Array([255, 255, 255]))).toBe('____');
  });

  it('builds an authorize URL with PKCE + required scopes', () => {
    const url = new URL(
      buildAuthorizeUrl({
        clientId: 'cid',
        redirectUri: 'https://w.dev/oauth/callback',
        challenge: 'chal',
        state: 'st',
      }),
    );
    expect(url.origin + url.pathname).toBe('https://auth.atlassian.com/authorize');
    expect(url.searchParams.get('client_id')).toBe('cid');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('redirect_uri')).toBe('https://w.dev/oauth/callback');
    expect(url.searchParams.get('scope')).toContain('write:issue:jira');
    expect(url.searchParams.get('scope')).toContain('offline_access');
  });
});

// The client cache holds ONLY the non-secret { site, profile } — tokens live
// server-side (cookie mode) or in tab memory (header fallback), never here.
describe('UI session cache (no tokens)', () => {
  it('round-trips { site, profile } and clears', () => {
    expect(loadSession()).toBeNull();
    saveSession(uiSession());
    expect(loadSession()?.site.id).toBe('cloud-1');
    clearSession();
    expect(loadSession()).toBeNull();
  });

  it('persists only site + profile keys — never a token field', () => {
    saveSession(uiSession());
    const raw = localStorage.getItem('bugzar:atlassian') as string;
    expect(Object.keys(JSON.parse(raw)).sort()).toEqual(['profile', 'site']);
    expect(raw.toLowerCase()).not.toContain('token');
  });
});

// Proxy calls carry the BFF session cookie (credentials:'include') and — in the
// default cookie mode — attach NO Atlassian token, because the browser has none.
describe('worker-proxied Jira calls self-authenticate', () => {
  it('publishIssue sends credentials:include and no token header (cookie mode)', async () => {
    let creds: RequestCredentials | undefined;
    let authHeader: string | null = null;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_u: string | URL, init?: RequestInit) => {
        creds = init?.credentials;
        authHeader = new Headers(init?.headers).get('X-Atlassian-Authorization');
        return new Response(
          JSON.stringify({
            issueKey: 'BUGZAR-9',
            issueUrl: 'https://acme.atlassian.net/browse/BUGZAR-9',
          }),
          { status: 200 },
        );
      }),
    );
    const r = await publishIssue(target, {
      cloudId: 'cloud-1',
      siteUrl: 'https://acme.atlassian.net',
      projectKey: 'BUGZAR',
      title: 'x',
    });
    expect(creds).toBe('include');
    expect(authHeader).toBeNull(); // no token in the browser
    expect(r.issueKey).toBe('BUGZAR-9');
  });

  it('fetchSites maps the proxy response and sends the cookie', async () => {
    let creds: RequestCredentials | undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_u: string | URL, init?: RequestInit) => {
        creds = init?.credentials;
        return new Response(
          JSON.stringify({ sites: [{ id: 'c1', url: 'https://x.atlassian.net', name: 'x' }] }),
          { status: 200 },
        );
      }),
    );
    const sites = await fetchSites(target);
    expect(creds).toBe('include');
    expect(sites[0]?.id).toBe('c1');
  });
});

describe('checkConnected (/oauth/me)', () => {
  it('true when the server reports a live session', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ connected: true }), { status: 200 })),
    );
    expect(await checkConnected(target)).toBe(true);
  });

  it('false on connected:false or a network error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ connected: false }), { status: 200 })),
    );
    expect(await checkConnected(target)).toBe(false);
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline');
      }),
    );
    expect(await checkConnected(target)).toBe(false);
  });
});
