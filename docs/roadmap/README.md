# Bugzar Enhancement Roadmap (2026 H2)

Execution plan for the roadmap derived from the competitive analysis · QA methodology deep research (2026-07-04).
See the research report for rationale and sources. Each item has its own document with an implementation plan and a **Definition of Done (DoD)**.

| Order | Item | Doc | Status |
|---|---|---|---|
| 1 | P3 — rrweb 2.x migration + bundle diet | [p3-rrweb-2x-migration.md](./p3-rrweb-2x-migration.md) | ✅ Done |
| 2 | P1 — `@bugzar/mcp` local-first MCP server | [p1-bugzar-mcp.md](./p1-bugzar-mcp.md) | ✅ Done (npm publish pending) |
| 3 | P2 — Copy as Test (session → Playwright template) | [p2-copy-as-test.md](./p2-copy-as-test.md) | ✅ Done |
| 4 | P4 — Similar-ticket detection (Jira search dedup) | [p4-similar-ticket-dedup.md](./p4-similar-ticket-dedup.md) | ❌ Removed — the Worker was never deployed, so it was dead in production; the code was cleaned up. Recommend reimplementing after the Worker ships |
| 5 | P5 — Report quality gate + repro-enrichment loop | [p5-quality-gate-loop.md](./p5-quality-gate-loop.md) | 📋 Detailed design complete · code on hold until pilot data is available |

## Working rules (common to all items)

- **Gate**: at the end of each phase, `pnpm -r test` · `pnpm -r typecheck` · `pnpm check` must all exit 0.
  Check exit codes directly, without piping.
- **Behavior preservation**: migration/refactoring phases must pass the existing tests unmodified as a rule.
  If an existing test has to be changed, that change is itself subject to review.
- **Spec tests = done signal**: P1 · P2 have contract tests pre-committed as `it.todo`
  (`packages/shared/src/report-data.test.ts`, `steps-to-playwright.test.ts`).
  During implementation, flip `it.todo` → `it`; **the phase is done when that file has zero todos and everything is green**.
  This follows the pre-written contract-test pattern established in this repo during resource-timing (M5).
- **Independent commit per phase**, independent PR per item. Copy the doc's DoD checklist into the PR body and check it off.
