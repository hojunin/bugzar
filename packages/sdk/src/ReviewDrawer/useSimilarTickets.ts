// P4 — similar-ticket lookup (docs/roadmap/p4-similar-ticket-dedup.md). Reference
// only: surfaces existing tickets that look like the same bug so a reporter can
// check before filing a duplicate. NEVER blocks or delays publish -- a failed or
// slow lookup just means the section stays empty.

import { useEffect, useState } from 'react';
import { type SimilarTicket, searchSimilarTickets } from '../oauth/atlassian';
import type { AuthState } from '../oauth/use-atlassian-auth';

export type { SimilarTicket };

interface UseSimilarTicketsArgs {
  oauth: boolean;
  base: string;
  headers: Record<string, string>;
  authState: AuthState;
  /** Project the epic belongs to (e.g. `CBPFE`) -- empty until an epic is chosen. */
  projectKey: string;
  /** Normalized runtime signature from `buildSimilaritySignature` -- empty skips the lookup. */
  signature: string;
}

export interface SimilarTickets {
  tickets: SimilarTicket[];
  loading: boolean;
}

/** Looks up similar tickets once per (projectKey, signature) pair; never throws to the caller. */
export function useSimilarTickets({
  oauth,
  base,
  headers,
  authState,
  projectKey,
  signature,
}: UseSimilarTicketsArgs): SimilarTickets {
  const [tickets, setTickets] = useState<SimilarTicket[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!projectKey || !signature) {
      setTickets([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    (async () => {
      try {
        let results: SimilarTicket[];
        if (oauth) {
          const cloudId = authState.kind === 'authenticated' ? authState.session.site.id : '';
          results = cloudId
            ? await searchSimilarTickets({ base, headers }, cloudId, projectKey, signature)
            : [];
        } else {
          const qs = new URLSearchParams({ project: projectKey, q: signature });
          const res = await fetch(`${base}/jira/similar?${qs}`, { headers });
          const data = (await res.json()) as { tickets?: SimilarTicket[] };
          results = data.tickets ?? [];
        }
        if (!cancelled) setTickets(results);
      } catch {
        if (!cancelled) setTickets([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [oauth, base, headers, authState, projectKey, signature]);

  return { tickets, loading };
}
