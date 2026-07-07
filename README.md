# Bugzar

[![License](https://img.shields.io/badge/license-Apache--2.0-blue.svg)](./LICENSE)
[![npm](https://img.shields.io/npm/v/@bugzar/sdk.svg)](https://www.npmjs.com/package/@bugzar/sdk)

A QA recorder you can drop into any React app.

- **Bug reports** — captures DOM, console (with stacks), fetch/XHR, Web Vitals, Resource Timing, and system info → auto-synthesizes reproduction steps.
- **Design feedback** — pick an element on the page → add a note → get a structured annotation tagged with its selector and component name.

| Recording mode (bug report) | Design mode (feedback pick) |
|---|---|
| <video src="https://github.com/user-attachments/assets/e43532b8-fc36-4233-8698-7ddf5f65d13b"/> | <video src="https://github.com/user-attachments/assets/2b8ffb76-4811-4706-a063-a5849e3498dd"/>|

## Install

```bash
#React project에서 sdk를 설치한다.

npm install @bugzar/sdk
```

**A. Save to a local file**

Just mount it with no props. When a recording or design pick finishes, a self-contained replay HTML downloads straight to a file (double-click to open it offline) and a result chip appears in the toolbar.

```tsx
import { Bugzar } from "@bugzar/sdk";

<Bugzar />;
```

> This auto-download uses the bundled `downloadReplay` as a fallback. Import `downloadReplay` directly only when you want to reuse that same download inside a custom `onExport` (`import { Bugzar, downloadReplay } from "@bugzar/sdk"`).

**B. Host it and share via URL** — upload the same blob to your own storage (S3 · R2 · GitHub Pages …) and return a public URL; that URL is the shareable replay link.

```tsx
import { Bugzar } from "@bugzar/sdk";

<Bugzar
  onExport={async (blob, meta) => {
    const key = `qa/${meta.mode}-${meta.startedAt}.html`;
    await uploadToYourStorage(key, blob); // e.g. S3/R2 presigned PUT
    return publicUrl(key); // ← the returned URL is the share link (also attached to the Jira ticket on publish)
  }}
/>;
```

### Step 2 — Backend + Jira (optional)

You only need a separate backend service **when you want Jira publishing and AI draft polishing** (wired up via the `endpoint` prop). For everything else — capture, replay, sharing — Step 1 is enough. The backend implementation/deployment is not included in this repo.

## Report structure

The self-contained HTML that `onExport` hands you *is* the report — it opens with a double-click, no backend required. It's made up of:

- **Diagnostic bar (top)** — the captured URL, chips counting errors and failed requests (click to jump to that moment), and a **`Copy for AI` button**
- **Replay player** — rrweb screen playback. The playhead stays in sync with the sidebar
- **Data sidebar (tabs)** — `Steps` (auto-synthesized repro steps; click a row to jump to that moment) · `Console` (errors + stacks) · `Network` (requests/responses, with bodies for failed requests) · `Resources` · `System Info` (+ `State` if the host passes `captureState`)

### 🤖 `Copy for AI` — fix it straight away with AI

The **`Copy for AI`** button in the diagnostic bar copies **a prompt for fixing this bug** to the clipboard. Paste it directly into a coding agent like Cursor or Claude Code. It's a single block of symptom-first curated Markdown, fitting the following within a token budget:

1. **Symptom** — what broke (headline + URL)
2. **Failed requests** — request payload + response body (5xx first)
3. **Errors + stacks** — console errors and the top stack frames
4. **Repro steps** — the auto-synthesized sequence of user actions
5. **Where to look** — only *observed* facts, not guesses (failing endpoint · related console errors · last action)
6. **Environment** — URL · session length, etc.

Values are redacted at capture time (Authorization · Cookie · JWT, etc.) and screened once more right before copy. Individual items in the `Console`/`Network` tabs also each have their own `Copy for AI`, so you can peel off a single error or request to paste.

### 🔌 `@bugzar/mcp` — no pasting; let the agent query directly

If you'd rather have a coding agent open and query a report itself, attach the MCP server. **No cloud account needed — it works off a local report file alone** (no network calls unless you explicitly pass a URL), because the self-contained HTML report already holds all the data it needs.

```bash
claude mcp add bugzar -- npx -y @bugzar/mcp
```

```
Open the report at ./bug-report.html and tell me why the checkout request failed.
```

It provides 7 tools: `open_report` → `get_repro_steps` / `get_console_errors` / `get_failed_requests` / `get_network_request` / `get_system_info` / `get_ai_context`. `get_ai_context` reuses exactly the same curation logic as `Copy for AI`. See [packages/mcp/README.md](./packages/mcp/README.md) for details.

## API — `<Bugzar />` props

All optional. Pass just a callback and it works with no backend; add `endpoint` + `jira` to turn on the review drawer and Jira publishing.

| Prop | Type | Required | Default | Description |
|---|---|---|---|---|
| `onExport` | `(blob, meta) => Promise<string \| void>` | Optional | – | Receives the built self-contained replay HTML → upload it to your storage (S3/R2/…) and return a public URL. Fires when a recording stops or a design pick completes (`meta.mode` distinguishes them) |
| `autoHide` | `boolean` | Optional | `false` | Hides the toolbar off the corner — shown only when the cursor enters the corner `hoverZone`, while in use (recording · picking · uploading · drawer), and for 2s afterward. Mouse-hover only |
| `hoverZone` | `{ width?; height? }` | Optional | `{ width: 300, height: 30 }` | Size (px) of the invisible corner region that summons the toolbar when `autoHide` is on. Shrink it if the default region overlaps your own UI |
| `endpoint` | `string \| { url; headers? }` | **Required for Jira** | – | Worker base URL (**Jira backend only**). Set alongside `jira` to enable the review drawer |
| `jira` | `{ enabled?; clientId?; defaultEpicKey? }` | **Required for Jira** | – | Jira publishing config. `enabled` = service account / `clientId` = per-user OAuth. The project is derived automatically from the chosen Epic key (`BUGZAR-123` → `BUGZAR`) |
| `onStart` | `() => void` | Optional | – | Called when recording starts |
| `mask` | `boolean` | Optional | `true` | Mask all text inputs (passwords are always masked) |
| `position` | `'bottom-right' \| 'bottom-left' \| 'top-right' \| 'top-left'` | Optional | `'bottom-right'` | Toolbar position |
| `offset` | `number \| { x?; y? }` | Optional | `20` | Inset (px) from the anchored corner edges. A number applies to both axes; `{ x, y }` sets per-axis (omitted axis defaults to 20). Applies to both the toolbar and the review drawer |
| `theme` | `'light' \| 'dark' \| 'auto'` | Optional | `'auto'` | Color theme |
| `design` | `boolean` | Optional | `true` | Show the "Pick" button for design feedback |
| `onAnnotate` | `(annotations: DesignAnnotation[]) => void` | Optional | – | Called with the annotations when a design pick completes |
| `onPublished` | `(result: PublishResult) => void` | Optional | – | Called after a publish attempt. `stubbed === true` means nothing was actually published |
| `onError` | `(error: Error) => void` | Optional | – | On `onExport` or publish failure |
| `captureState` | `() => unknown` | Optional | – | Capture host app-state into the bundled timeline (serialized + redacted) |
| `redactState` | `(state) => unknown` | Optional | – | Redact each state snapshot (after built-in key/JWT masking) |

> Instead of the floating toolbar, you can build your own buttons with the headless `useBugzar` hook, save to a file without a backend via `downloadReplay`, and trigger a programmatic pick with `startDesignPick` — all exported. For full types and examples, see the [SDK README](./packages/sdk/README.md).

> **You never lose results, even without Jira:** capture results aren't discarded even if you don't enable `jira`/`endpoint` — if `onExport` returns a URL, an "open · copy" chip appears in the toolbar; if there's no `onExport`, the self-contained HTML downloads immediately.

> **Design-picking open components:** when you press the Pick button, an open outside-click component (Select · Modal · Popover · Drawer) doesn't close — it's **captured in the snapshot in its open state**. Note this only guarantees snapshot fidelity — **picking multiple options inside a Select** while it closes live, **Tooltips** (which close on hover/blur), and cases where the host dismisses via a *capture-phase* handler or vanilla synchronous DOM removal are not yet supported (a frozen-overlay backstop is planned). See §6 of the [design doc](./docs/issue-21-preserve-open-component-design.md) for details.

---

**More** — SDK integration · props · privacy: [packages/sdk/README.md](./packages/sdk/README.md) · Contributing: [CONTRIBUTING.md](./CONTRIBUTING.md) · Security: [SECURITY.md](./SECURITY.md)
