// React wrapper around the Atlassian BFF session: tracks connection state and
// drives the popup connect. Tokens are never client-side — proxy calls
// self-authenticate (cookie session, or the in-memory header fallback), so the
// drawer no longer plumbs a token around.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type Endpoint, resolveEndpoint } from '../upload';
import {
  type AtlassianSession,
  checkConnected,
  connectAtlassian,
  loadSession,
  logout,
  type WorkerTarget,
} from './atlassian';

export type AuthState =
  | { kind: 'loading' }
  | { kind: 'not-connected' }
  | { kind: 'authenticated'; session: AtlassianSession };

export interface UseAtlassianAuth {
  state: AuthState;
  connecting: boolean;
  error: string | null;
  connect: () => Promise<void>;
  disconnect: () => void;
}

export function useAtlassianAuth(
  endpoint: Endpoint | undefined,
  clientId: string | undefined,
): UseAtlassianAuth {
  const [state, setState] = useState<AuthState>({ kind: 'loading' });
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const mounted = useRef(true);

  const target = useMemo<WorkerTarget | null>(
    () => (endpoint ? resolveEndpoint(endpoint) : null),
    [endpoint],
  );

  // On mount, trust the cached identity only if the server-side cookie session
  // is still live (cookie mode). A header-fallback session doesn't survive a
  // reload — its in-memory tokens are gone — so checkConnected correctly yields
  // not-connected there too.
  useEffect(() => {
    mounted.current = true;
    const cached = loadSession();
    if (!cached || !target) {
      setState({ kind: 'not-connected' });
      return () => {
        mounted.current = false;
      };
    }
    void checkConnected(target).then((live) => {
      if (!mounted.current) return;
      setState(live ? { kind: 'authenticated', session: cached } : { kind: 'not-connected' });
    });
    return () => {
      mounted.current = false;
    };
  }, [target]);

  const connect = useCallback(async () => {
    if (!target || !clientId || connecting) return;
    setConnecting(true);
    setError(null);
    const r = await connectAtlassian(target, clientId);
    if (!mounted.current) return;
    setConnecting(false);
    if (r.ok) setState({ kind: 'authenticated', session: r.session });
    else setError(r.error);
  }, [target, clientId, connecting]);

  const disconnect = useCallback(() => {
    if (target) void logout(target);
    setError(null);
    setState({ kind: 'not-connected' });
  }, [target]);

  return { state, connecting, error, connect, disconnect };
}
