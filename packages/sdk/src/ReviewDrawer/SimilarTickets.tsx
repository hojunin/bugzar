// P4 — collapsible "similar tickets" section (docs/roadmap/p4-similar-ticket-dedup.md).
// Reference only: never rendered as a blocker, never prevents publish. Renders
// nothing while loading or when nothing was found -- no empty-state noise.

import { isSafeUrl } from '@bugzar/shared';
import { getStrings } from '../i18n';
import type { SimilarTicket } from './useSimilarTickets';

export function SimilarTickets({ tickets }: { tickets: SimilarTicket[] }) {
  if (tickets.length === 0) return null;
  const t = getStrings();

  return (
    <details className="bugzar-similar">
      <summary className="bugzar-similar-summary">
        {t.similarTickets} ({tickets.length})
      </summary>
      <ul className="bugzar-similar-list">
        {tickets.map((ticket) => (
          <li key={ticket.key} className="bugzar-similar-item">
            <span className="bugzar-similar-key">{ticket.key}</span>
            <span className="bugzar-similar-title">{ticket.summary}</span>
            {isSafeUrl(ticket.url) ? (
              <a className="bugzar-similar-link" href={ticket.url} target="_blank" rel="noreferrer">
                {t.jiraOpenInJira}
              </a>
            ) : null}
          </li>
        ))}
      </ul>
    </details>
  );
}
