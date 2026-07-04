// Atlassian 3LO OAuth (PKCE) for the in-page SDK — BFF cookie session.
//
// A normal web page has no `chrome.identity`, so we open a popup to Atlassian's
// authorize URL; the Worker's /oauth/callback page postMessages the code back.
//
// Token custody (docs/bff-httponly-cookie-migration-plan.md):
//   • Primary — COOKIE mode (BFF): the code is posted to /oauth/session, which
//     exchanges it server-side and stores the access + refresh tokens in KV. The
//     browser only ever holds an opaque HttpOnly `__Host-bugzar_sid` cookie —
//     tokens NEVER touch JavaScript. Proxy calls authenticate with the cookie
//     (`credentials: 'include'`).
//   • Fallback — HEADER mode: when the partitioned session cookie can't round-trip
//     (Safari ITP / third-party-cookie blocking), we fall back to the legacy
//     /oauth/exchange and keep tokens in tab memory only (never localStorage),
//     forwarding them in `X-Atlassian-Authorization`. This is the PR #11 posture,
//     used only where cookies are unavailable.
// localStorage holds only a NON-SECRET UI cache: { site, profile }.

const SCOPES = [
  // POST /issue
  'read:issue:jira',
  'write:issue:jira',
  'write:comment:jira',
  'write:comment.property:jira',
  'write:attachment:jira',
  // project + epic reads
  'read:project:jira',
  'read:project.property:jira',
  'read:project-category:jira',
  'read:project-version:jira',
  'read:project.component:jira',
  'read:application-role:jira',
  'read:group:jira',
  'read:issue-type-hierarchy:jira',
  'read:avatar:jira',
  'read:user:jira',
  'read:issue-type:jira',
  'read:issue-details:jira',
  'read:issue-meta:jira',
  'read:field-configuration:jira',
  'read:audit-log:jira',
  'read:jql:jira',
  'read:issue-status:jira',
  'read:email-address:jira',
  // refresh token (server-side custody in cookie mode)
  'offline_access',
].join(' ');

export interface Site {
  /** Atlassian cloudId — used in api.atlassian.com/ex/jira/<cloudId>/… */
  id: string;
  /** Site base URL, e.g. https://acme.atlassian.net — for browse links. */
  url: string;
  name: string;
}

export interface AtlassianProfile {
  accountId: string;
  displayName: string;
  email: string | null;
  avatarUrl: string | null;
}

/**
 * The client-visible session. Deliberately holds NO tokens — those live
 * server-side (cookie mode) or in tab memory (header fallback). Only the
 * non-secret site + profile are cached for the UI.
 */
export interface AtlassianSession {
  site: Site;
  profile: AtlassianProfile;
}

export interface WorkerTarget {
  /** Worker base URL (no trailing slash). */
  base: string;
  /** Host-supplied auth headers that ride every Worker request. */
  headers: Record<string, string>;
}

// ─── PKCE helpers (exported for tests) ──────────────────────────────────────

export const base64UrlEncode = (bytes: Uint8Array): string => {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i] ?? 0);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

export const generateCodeVerifier = (): string =>
  base64UrlEncode(crypto.getRandomValues(new Uint8Array(32)));

export const sha256Base64Url = async (input: string): Promise<string> => {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return base64UrlEncode(new Uint8Array(hash));
};

export const buildAuthorizeUrl = (params: {
  clientId: string;
  redirectUri: string;
  challenge: string;
  state: string;
}): string => {
  const q = new URLSearchParams({
    audience: 'api.atlassian.com',
    client_id: params.clientId,
    scope: SCOPES,
    redirect_uri: params.redirectUri,
    response_type: 'code',
    prompt: 'consent',
    state: params.state,
    code_challenge: params.challenge,
    code_challenge_method: 'S256',
  });
  return `https://auth.atlassian.com/authorize?${q.toString()}`;
};

// ─── UI cache (non-secret) ──────────────────────────────────────────────────

const STORAGE_KEY = 'bugzar:atlassian';

export const saveSession = (session: AtlassianSession): void => {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch {
    // private mode / storage disabled — connection just won't be remembered
  }
};

export const loadSession = (): AtlassianSession | null => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as AtlassianSession;
    return v?.site?.id && v?.profile ? { site: v.site, profile: v.profile } : null;
  } catch {
    return null;
  }
};

export const clearSession = (): void => {
  memTokens = null; // drop the header-mode fallback custody too
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore
  }
};

// ─── Auth mode + header-fallback token custody (in-memory only) ─────────────

interface Tokens {
  accessToken: string;
  refreshToken: string | null;
  /** Absolute epoch ms when the access token expires. */
  expiresAt: number;
}

type AuthMode = 'cookie' | 'header';
// Chosen per connect by the cookie-capability probe; defaults to cookie so a
// post-reload connection check uses /oauth/me (the cookie path).
let authMode: AuthMode = 'cookie';
// Header-fallback tokens — tab-lifetime memory only, NEVER localStorage (#2).
let memTokens: Tokens | null = null;

interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
}

const toTokens = (data: TokenResponse, prevRefresh?: string | null): Tokens => ({
  accessToken: data.access_token,
  refreshToken: data.refresh_token ?? prevRefresh ?? null,
  expiresAt: Date.now() + data.expires_in * 1000,
});

// ─── Worker transport ───────────────────────────────────────────────────────

/**
 * A Worker request that carries the BFF session. Always sends the cookie
 * (`credentials: 'include'`); in header-fallback mode it also refreshes and
 * attaches the in-memory access token. Callers never touch tokens.
 */
const jiraFetch = async (
  target: WorkerTarget,
  path: string,
  init: RequestInit = {},
): Promise<Response> => {
  const headers: Record<string, string> = {
    ...target.headers,
    ...(init.headers as Record<string, string> | undefined),
  };
  if (authMode === 'header') {
    const token = await freshHeaderToken(target);
    if (token) headers['X-Atlassian-Authorization'] = `Bearer ${token}`;
  }
  return fetch(`${target.base}${path}`, { ...init, credentials: 'include', headers });
};

/** Header-mode only: a still-valid in-memory access token, refreshing near expiry. */
const freshHeaderToken = async (target: WorkerTarget): Promise<string | null> => {
  if (!memTokens) return null;
  if (Date.now() < memTokens.expiresAt - 60_000) return memTokens.accessToken;
  if (!memTokens.refreshToken) return null;
  try {
    const res = await fetch(`${target.base}/oauth/exchange`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...target.headers },
      body: JSON.stringify({ grant_type: 'refresh_token', refresh_token: memTokens.refreshToken }),
    });
    if (!res.ok) return null;
    const wrapped = (await res.json()) as { ok?: boolean; tokens?: TokenResponse };
    if (!wrapped.ok || !wrapped.tokens) return null;
    memTokens = toTokens(wrapped.tokens, memTokens.refreshToken);
    return memTokens.accessToken;
  } catch {
    return null;
  }
};

// ─── Worker-proxied Jira calls (self-authenticating) ────────────────────────

export const fetchSites = async (target: WorkerTarget): Promise<Site[]> => {
  const res = await jiraFetch(target, '/jira/oauth/resources');
  if (!res.ok) throw new Error(`resources ${res.status}`);
  const { sites } = (await res.json()) as { sites: Site[] };
  return sites ?? [];
};

export const fetchMyself = async (
  target: WorkerTarget,
  cloudId: string,
): Promise<AtlassianProfile> => {
  const res = await jiraFetch(target, `/jira/oauth/myself?cloudId=${encodeURIComponent(cloudId)}`);
  if (!res.ok) throw new Error(`myself ${res.status}`);
  return (await res.json()) as AtlassianProfile;
};

export const searchEpics = async (
  target: WorkerTarget,
  cloudId: string,
  q: string,
): Promise<Array<{ key: string; summary: string }>> => {
  // No projectKey — search Epics across all accessible projects.
  const qs = new URLSearchParams({ cloudId, q });
  const res = await jiraFetch(target, `/jira/oauth/epics?${qs}`);
  if (!res.ok) throw new Error(`epics ${res.status}`);
  const { epics } = (await res.json()) as { epics: Array<{ key: string; summary: string }> };
  return epics ?? [];
};

export interface SimilarTicket {
  key: string;
  summary: string;
  status: string;
  updated: string;
  /** Full browse URL — built server-side, so callers never construct it. */
  url: string;
}

/**
 * Existing Jira tickets whose text looks like `signature` (P4 — a normalized
 * runtime-signal string from `@bugzar/shared`'s `buildSimilaritySignature`).
 * Reference only: never blocks or gates publishing. Any failure surfaces as an
 * empty list (see `useSimilarTickets`), not a thrown error to the drawer.
 */
export const searchSimilarTickets = async (
  target: WorkerTarget,
  cloudId: string,
  projectKey: string,
  signature: string,
): Promise<SimilarTicket[]> => {
  const qs = new URLSearchParams({ cloudId, project: projectKey, q: signature });
  const res = await jiraFetch(target, `/jira/oauth/similar?${qs}`);
  if (!res.ok) throw new Error(`similar ${res.status}`);
  const { tickets } = (await res.json()) as { tickets: SimilarTicket[] };
  return tickets ?? [];
};

export interface PublishInput {
  cloudId: string;
  siteUrl: string;
  projectKey: string;
  title: string;
  description?: string;
  descriptionAdf?: unknown;
  epicKey?: string;
  issueType?: string;
}

export const publishIssue = async (
  target: WorkerTarget,
  input: PublishInput,
): Promise<{ issueKey: string; issueUrl: string }> => {
  const res = await jiraFetch(target, '/jira/oauth/publish', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    const t = await res.text().catch(() => '');
    throw new Error(`publish ${res.status}${t ? `: ${t.slice(0, 160)}` : ''}`);
  }
  return (await res.json()) as { issueKey: string; issueUrl: string };
};

/** Is the browser's cookie a live BFF session? (cookie mode; header mode → false after reload). */
export const checkConnected = async (target: WorkerTarget): Promise<boolean> => {
  try {
    const res = await fetch(`${target.base}/oauth/me`, {
      credentials: 'include',
      headers: target.headers,
    });
    if (!res.ok) return false;
    const { connected } = (await res.json()) as { connected?: boolean };
    return !!connected;
  } catch {
    return false;
  }
};

/** Drop the server-side session (cookie mode) and any in-memory fallback custody. */
export const logout = async (target: WorkerTarget): Promise<void> => {
  clearSession();
  try {
    await fetch(`${target.base}/oauth/logout`, {
      method: 'POST',
      credentials: 'include',
      headers: target.headers,
    });
  } catch {
    // best-effort; the KV entry self-expires regardless
  }
};

// ─── Popup OAuth flow ───────────────────────────────────────────────────────

const awaitCallback = (
  state: string,
  popup: Window | null,
  workerOrigin: string,
): Promise<{ code?: string; error?: string }> =>
  new Promise((resolve) => {
    let done = false;
    const finish = (r: { code?: string; error?: string }): void => {
      if (done) return;
      done = true;
      window.removeEventListener('message', onMsg);
      clearInterval(poll);
      clearTimeout(timer);
      resolve(r);
    };
    const onMsg = (e: MessageEvent): void => {
      if (e.origin !== workerOrigin) return;
      const d = e.data as { source?: string; code?: string; state?: string; error?: string } | null;
      if (!d || d.source !== 'bugzar-oauth' || d.state !== state) return;
      finish({ ...(d.code ? { code: d.code } : {}), ...(d.error ? { error: d.error } : {}) });
    };
    window.addEventListener('message', onMsg);
    const poll = setInterval(() => {
      if (popup?.closed) finish({ error: 'popup-closed' });
    }, 500);
    const timer = setTimeout(() => finish({ error: 'timeout' }), 180_000);
  });

interface PopupCode {
  code: string;
  verifier: string;
  redirectUri: string;
}

/** Run the interactive popup and return the authorization code (no exchange yet). */
const runPopupOAuth = async (
  target: WorkerTarget,
  clientId: string,
): Promise<{ ok: true; got: PopupCode } | { ok: false; error: string }> => {
  if (!clientId) return { ok: false, error: 'missing clientId' };
  const redirectUri = `${target.base}/oauth/callback`;
  try {
    const verifier = generateCodeVerifier();
    const challenge = await sha256Base64Url(verifier);
    const state = generateCodeVerifier();
    const authUrl = buildAuthorizeUrl({ clientId, redirectUri, challenge, state });
    const popup = window.open(
      authUrl,
      'bugzar-atlassian-oauth',
      'width=520,height=720,menubar=no,toolbar=no',
    );
    if (!popup) return { ok: false, error: 'popup-blocked' };
    const workerOrigin = new URL(target.base).origin;
    const cb = await awaitCallback(state, popup, workerOrigin);
    try {
      popup.close();
    } catch {
      // already closed
    }
    if (cb.error) return { ok: false, error: cb.error };
    if (!cb.code) return { ok: false, error: 'no-code' };
    return { ok: true, got: { code: cb.code, verifier, redirectUri } };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
};

/**
 * Probe whether the partitioned session cookie round-trips (two tiny requests:
 * the first primes the cookie, the second checks it came back). Uses the SAME
 * attributes as the real session cookie, so it accurately predicts cookie mode
 * vs the header fallback before we spend the one-time authorization code.
 */
const probeCookies = async (target: WorkerTarget): Promise<boolean> => {
  try {
    await fetch(`${target.base}/oauth/probe`, { credentials: 'include', headers: target.headers });
    const res = await fetch(`${target.base}/oauth/probe`, {
      credentials: 'include',
      headers: target.headers,
    });
    if (!res.ok) return false;
    const { cookies } = (await res.json()) as { cookies?: boolean };
    return !!cookies;
  } catch {
    return false;
  }
};

/**
 * Full connect: probe cookie support → popup OAuth → establish the session
 * (server-side in cookie mode, in-memory in header fallback) → load site +
 * profile → cache the non-secret UI session.
 */
export const connectAtlassian = async (
  target: WorkerTarget,
  clientId: string,
): Promise<{ ok: true; session: AtlassianSession } | { ok: false; error: string }> => {
  authMode = (await probeCookies(target)) ? 'cookie' : 'header';
  const popup = await runPopupOAuth(target, clientId);
  if (!popup.ok) return popup;
  const { code, verifier, redirectUri } = popup.got;

  try {
    if (authMode === 'cookie') {
      // BFF: the Worker exchanges the code and keeps the tokens — none reach JS.
      const res = await fetch(`${target.base}/oauth/session`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'content-type': 'application/json', ...target.headers },
        body: JSON.stringify({ code, code_verifier: verifier, redirect_uri: redirectUri }),
      });
      if (!res.ok) return { ok: false, error: `session ${res.status}` };
    } else {
      // Header fallback: exchange via the Worker, keep tokens in memory only.
      const res = await fetch(`${target.base}/oauth/exchange`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...target.headers },
        body: JSON.stringify({
          grant_type: 'authorization_code',
          code,
          code_verifier: verifier,
          redirect_uri: redirectUri,
        }),
      });
      if (!res.ok) return { ok: false, error: `exchange ${res.status}` };
      const wrapped = (await res.json()) as { ok?: boolean; tokens?: TokenResponse };
      if (!wrapped.ok || !wrapped.tokens) return { ok: false, error: 'exchange failed' };
      memTokens = toTokens(wrapped.tokens);
    }

    const sites = await fetchSites(target);
    const site = sites[0];
    if (!site) return { ok: false, error: 'no-accessible-site' };
    const profile = await fetchMyself(target, site.id);
    const session: AtlassianSession = { site, profile };
    saveSession(session);
    return { ok: true, session };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
};
