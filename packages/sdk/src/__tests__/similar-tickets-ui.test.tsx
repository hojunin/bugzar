/**
 * P4 — DrawerForm renders the similar-tickets section without gating publish
 * (docs/roadmap/p4-similar-ticket-dedup.md). Component-level test: the drawer
 * form's `canPublish` logic depends only on title/epic/publishing phase, never
 * on similarTickets — verified directly rather than through the full
 * <Bugzar/> capture->upload->drawer mount (review-drawer.test.tsx covers that
 * heavier path for the publish flow itself).
 */

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { AuthState } from '../oauth/use-atlassian-auth';
import { DrawerForm } from '../ReviewDrawer/DrawerForm';
import type { AiPolish } from '../ReviewDrawer/useAiPolish';
import type { EpicSearch } from '../ReviewDrawer/useEpicSearch';
import type { Publish } from '../ReviewDrawer/usePublish';
import type { SimilarTicket } from '../ReviewDrawer/useSimilarTickets';

const AUTH: AuthState = { kind: 'not-connected' };
const AI: AiPolish = {
  busy: false,
  error: false,
  stubbed: false,
  polish: async () => {},
  getDescAdf: () => null,
};
const EPIC: EpicSearch = {
  query: '',
  key: 'CBPFE-1',
  results: [],
  open: false,
  loading: false,
  onQueryChange: () => {},
  onFocus: () => {},
  select: () => {},
};
const PUB: Publish = { phase: 'edit', published: null, error: false, publish: async () => {} };

const TICKET: SimilarTicket = {
  key: 'CBPFE-42',
  summary: 'Checkout crashes on submit',
  status: 'Open',
  updated: '2026-07-01',
  url: 'https://acme.atlassian.net/browse/CBPFE-42',
};

function renderForm(similarTickets: SimilarTicket[]) {
  return render(
    <DrawerForm
      mode="bug"
      oauth={false}
      authState={AUTH}
      disconnect={() => {}}
      uploadedLink={null}
      annotations={undefined}
      title="Checkout crashes"
      description=""
      setTitle={() => {}}
      setDescription={() => {}}
      ai={AI}
      epic={EPIC}
      pub={PUB}
      similarTickets={similarTickets}
      onClose={() => {}}
    />,
  );
}

afterEach(cleanup);

describe('similar-tickets UI', () => {
  it('renders nothing when no similar tickets were found', () => {
    renderForm([]);
    expect(screen.queryByText(/similar tickets/i)).toBeNull();
  });

  it('renders a collapsible section with a link to each ticket when found', () => {
    renderForm([TICKET]);
    expect(screen.getByText(/similar tickets/i)).toBeTruthy();
    expect(screen.getByText('CBPFE-42')).toBeTruthy();
    const link = screen.getByRole('link', { name: /open in jira/i });
    expect(link.getAttribute('href')).toBe('https://acme.atlassian.net/browse/CBPFE-42');
  });

  it('does not affect the publish button — enabled purely by title + epic + phase', () => {
    const { rerender } = renderForm([]);
    const publishBtn = () => screen.getByRole('button', { name: /publish/i }) as HTMLButtonElement;
    expect(publishBtn().disabled).toBe(false);

    rerender(
      <DrawerForm
        mode="bug"
        oauth={false}
        authState={AUTH}
        disconnect={() => {}}
        uploadedLink={null}
        annotations={undefined}
        title="Checkout crashes"
        description=""
        setTitle={() => {}}
        setDescription={() => {}}
        ai={AI}
        epic={EPIC}
        pub={PUB}
        similarTickets={[TICKET]}
        onClose={() => {}}
      />,
    );
    expect(publishBtn().disabled).toBe(false);
  });
});
