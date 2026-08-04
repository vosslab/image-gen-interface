# Plan: Nano Banana image studio frontend with session folders

## Context

`image-gen-interface` is a freshly reset `REPO_TYPE=typescript` template: no `src/`, empty
`docs/CHANGELOG.md`, and the full check/build/test scaffolding already in place. The concept doc
`docs/active_plans/base_idea.txt` sketches a purpose-built image studio (prompt, optional negative
prompt, settings, gallery) as the right answer instead of forking OPENLLMPIX or exposing ComfyUI
to a 13-year-old.

User constraints narrow that sketch sharply:

- A Nano Banana image API endpoint already exists and works, but is not reachable from this
  planning session, so its exact request and response shape is unverified.
- Generated images are stored on the web server and served as URLs. The browser never owns files.
- No SQL database. The user prunes images by date or folder size directly on the filesystem, so any
  separate index would go stale the moment a folder is deleted.
- The interface is session based, and the user must be able to reopen a session from last week and
  keep working.

Those last two only coexist if the filesystem is the index. The design therefore is: one named
folder per work session, one sidecar JSON per image, and a server directory listing returned as
JSON. Deleting a folder deletes that history atomically, with nothing left to reconcile. The
browser stores nothing durable at all.

## Objectives

- Ship a working prompt, negative prompt, settings, and gallery interface driven by a mock adapter,
  so the UI is complete and reviewable before the real endpoint is wired.
- Let the user name a session, generate into it, leave, and reopen it days later with prompts and
  settings intact.
- Confine every backend assumption to adapter modules, so swapping mock for real is an isolated
  change with no UI edits.
- Reuse PhotoSwipe (MIT, ESM, zero dependencies) for full-size viewing instead of hand-rolling a
  lightbox.
- Keep the filesystem the single source of truth: no client index, and clean degradation when the
  user deletes images or whole session folders out from under the UI.
- Land the app on the repo's existing gate (`./check_codebase.sh`) plus Playwright smoke coverage.

## Design philosophy

Central trade-off: build the entire interface against a fake generator and a fake directory tree
first, accepting two throwaway-capable modules, in exchange for unblocking all UI work while the
backend contract is unverified. This is "fix the design, not the symptom" from
`docs/REPO_STYLE.md` applied to integration risk: the adapter boundary is the design, and a mock
behind it is the cheapest proof the boundary holds.

Rejected alternative: wire the real endpoint first and build the UI against live responses. It
blocks every UI work package on one contract nobody in this session can read, and produces no
reviewable artifact until the last day.

Second trade-off, on state: the client persists nothing. The obvious alternative, a localStorage or
IndexedDB record of past generations, is rejected because the user prunes server folders by date
and size, so a client index degrades into a list of dead URLs and demands reconciliation logic
nobody asked for. Reading the server's own directory listing cannot go stale, and a sidecar JSON
dies with the image it describes.

- Evidence strategy for uncertain methods: the live contract is the one execution-blocking unknown.
  Adapter interfaces are written from the mock's needs first. The real shapes are captured from one
  live generate call and one live listing call that the user runs, then pasted back. If a live
  shape contradicts an interface, the adapter absorbs the difference and the UI does not change.

## Scope

- Create the canonical app shell: `src/main.ts`, `src/index.html`, `src/style.css`.
- Define contract types plus two adapter interfaces: `ImageApi` (generate) and `SessionStore`
  (list sessions, list a session's images and metadata).
- Implement mock adapters over an in-memory fake directory tree, with realistic latency and a
  reproducible failure mode.
- Build session controls: name and start a new session, or reopen an existing one from the server
  listing.
- Build the prompt form: prompt textarea, optional negative prompt, Generate button, busy and error
  states.
- Build the settings panel: aspect ratio, resolution, output count, optional reference image,
  quality preset, endpoint base URL.
- Compose the negative prompt into the structured instruction the backend expects
  (`Create: ... / Avoid including: ...`) inside the adapter, not the UI.
- Build the gallery: newest-first grid of the open session's images with per-image Download, Copy
  prompt, Reuse prompt, and Use as reference actions.
- Build the history browser: list sessions from the server, open one, and load its images and
  sidecar metadata into the gallery.
- Integrate PhotoSwipe for full-size viewing.
- Tolerate deletion: a missing image marks its tile; a missing sidecar renders the image with
  metadata unavailable; a vanished session disappears on next listing.
- Write the sidecar and listing contract the backend must satisfy into `docs/USAGE.md`.
- Add Node unit tests for prompt composition, sidecar parsing, and gallery state, plus a Playwright
  smoke spec covering generate-then-view and reopen-a-session on the mocks.
- Write the real adapters once the user supplies the live contracts.
- Write `README.md` first paragraph, `docs/USAGE.md`, and `docs/CHANGELOG.md` entries.

## Non-goals

- Build any server, proxy, or API in this repo.
- Write the backend's sidecar-writing or directory-listing endpoints (the plan specifies them; the
  user owns the server).
- Store an image index in SQL, IndexedDB, or localStorage.
- Persist prompts, settings, or gallery contents in the browser across reloads.
- Commit an API key, endpoint hostname, or any credential to the repository.
- Add accounts, login, chat, node editor, model picker, plugins, or queue controls.
- Manage the server's image retention, pruning, or disk budget.
- Deploy to GitHub Pages as a public site (the app targets a LAN host beside its API).

## Current state summary

- Repo tracks 68 files, all scaffolding: front-door scripts, ESLint/Prettier/tsconfig canon, pytest
  hygiene tier, Playwright config, and the `tests/playwright/repo_root.mjs` anchor.
- No `src/` exists, so `./build_github_pages.sh` has nothing to bundle and
  `npx tsc -p tsconfig.lint.json` will hit `TS18003` until a `.ts` file lands under `tests/` or
  `tools/` (documented in `tests/TESTS_TYPESCRIPT_README.md`).
- `package.json` declares no runtime dependencies. PhotoSwipe will be the first, added with a `>=`
  floor per `docs/TYPESCRIPT_STYLE.md`.
- `package.json` `clean` alias points at `./dist_clean.sh` while the tracked script is
  `devel/dist_clean.sh`; confirm during M1 and fix if broken.
- `docs/CHANGELOG.md` is empty, so the first entry creates the `## YYYY-MM-DD` day block.

## User-facing contract

The server-side layout the frontend assumes. This is the contract the backend must satisfy; the
frontend never writes it.

```text
<images_root>/
+-- 2026-08-03_dragon-art/
|   +-- 001_dragon_on_bike.png
|   +-- 001_dragon_on_bike.json
|   +-- 002_dragon_on_bike.png
|   +-- 002_dragon_on_bike.json
+-- 2026-07-28_lab-safety-icons/
    +-- 001_gloves.png
    +-- 001_gloves.json
```

- Session folder name: `<YYYY-MM-DD>_<slug>`, created when the user names a session. The date
  prefix keeps date-based pruning and lexicographic sort aligned.
- Sidecar JSON, written by the backend beside each image at generation time, carrying at minimum:
  prompt, negative prompt, settings used, created-at timestamp, model or backend id, and the source
  image path when the generation was an edit.
- Listing endpoint: returns folders and files as JSON. Exact shape is captured from the live server
  at M7; the frontend normalizes it in one adapter function so a different shape costs one edit.
- Deletion is always legal. Any folder, image, or sidecar may vanish between two requests, and the
  UI treats that as normal.

## Architecture boundaries and ownership

Modules under `src/`, snake_case per repo naming rules:

- `image_api.ts` -- contract types (`GenerationRequest`, `GenerationResult`, `ImageRecord`,
  `SessionRef`), the `ImageApi` and `SessionStore` interfaces, the prompt-composition helper, and
  the sidecar parser. Pure: no DOM, no network.
- `mock_image_api.ts` -- `ImageApi` plus `SessionStore` over an in-memory fake tree, including
  pre-seeded older sessions so the history view has something to open on day one.
- `http_image_api.ts` -- real `ImageApi` and `SessionStore` against the live server. Written last.
- `session_bar.ts` -- name or pick a session, show the open session, list past sessions.
- `prompt_form.ts` -- prompt, negative prompt, settings panel, submit flow, busy and error states.
  Emits a `GenerationRequest`; knows nothing about the gallery.
- `gallery.ts` -- image list for the open session, tile rendering, per-tile actions, PhotoSwipe
  wiring, missing-image and missing-sidecar handling. Consumes `ImageRecord`; never calls an API.

`main.ts` is the only wiring point: it picks the adapters, constructs the session bar, form, and
gallery, and connects them. No other module imports an adapter.

### Mapping (milestones / workstreams -> components / patches)

| Milestone / Workstream | Component | Review boundary |
| --- | --- | --- |
| M1 | `src/index.html`, `src/style.css`, `src/main.ts`, `package.json` | Patch 1: scaffold builds and passes the gate |
| M2 | `src/image_api.ts`, `src/mock_image_api.ts`, `tests/test_image_api.mjs` | Patch 2: contracts plus mocks, unit tested |
| M3 / WS-form | `src/prompt_form.ts` | Patch 3: form and settings panel |
| M4 / WS-gallery | `src/gallery.ts`, PhotoSwipe dependency | Patch 4: gallery and lightbox |
| M5 / WS-history | `src/session_bar.ts` | Patch 5: session bar and history browser |
| M6 | `src/main.ts`, `tests/playwright/smoke.spec.ts` | Patch 6: wiring and smoke coverage |
| M7 | `src/http_image_api.ts`, `README.md`, `docs/USAGE.md`, `docs/CHANGELOG.md` | Patch 7: real backend plus docs |

## Milestone plan

| M | Title | Summary | Goal |
| --- | --- | --- | --- |
| M1 | Scaffold the app shell | Minimal `src/` that bundles and passes the gate | `./check_codebase.sh` green, page renders |
| M2 | Define contracts and mocks | Types, prompt composition, sidecar parser, fake tree | Mocks serve generate and listing, unit tests pass |
| M3 | Build prompt and settings | Form UI emitting a valid request | Generate produces a request object |
| M4 | Build the gallery | Grid, actions, PhotoSwipe, missing-file handling | Records render and open full size |
| M5 | Build session and history | Name, open, and resume sessions from the listing | Last week's session reopens with prompts intact |
| M6 | Integrate and smoke test | Wire the three surfaces, Playwright specs | Generate-then-view and reopen pass headless |
| M7 | Wire real backend and docs | Real adapters from live contracts, docs | A real image generates into a real session folder |

### Milestone: M1 scaffold the app shell

- Depends on: none.
- Deliverables: `src/index.html`, `src/style.css`, `src/main.ts` rendering a static header and the
  three empty layout regions; verified `./build_github_pages.sh` and `./check_codebase.sh`.
- Workstreams: single lane.
- Entry criteria: none.
- Exit criteria: `./check_codebase.sh` exits 0; `./run_web_server.sh` serves a page with session
  bar, prompt, and gallery regions visible; `TS18003` and the `clean` alias path are resolved or
  confirmed fine.
- Parallel-plan ready: no. One small serial scaffold; splitting costs more than it saves.

### Milestone: M2 define contracts and mocks

- Depends on: M1, because the modules need a bundling entry point to be exercised.
- Deliverables: `src/image_api.ts` with the types, both interfaces, `compose_prompt`, and
  `parse_sidecar`; `src/mock_image_api.ts` with a seeded fake tree; `tests/test_image_api.mjs`.
- Workstreams: single lane.
- Entry criteria: M1 exit criteria met.
- Exit criteria: unit tests cover prompt composition with and without a negative prompt, and
  sidecar parsing including a malformed and an absent sidecar; the mock lists at least two seeded
  past sessions, resolves placeholder URLs after a simulated delay, and rejects on a reserved
  trigger phrase.
- Parallel-plan ready: no. One small file every later lane depends on.

### Milestone: M3 build prompt and settings

- Depends on: M2, for the request type it emits.
- Deliverables: `src/prompt_form.ts` with prompt textarea, optional negative prompt, settings
  panel, Generate button, busy state, and inline error display.
- Workstreams: WS-form.
- Entry criteria: `GenerationRequest` is stable.
- Exit criteria: submitting emits a well-formed request; an empty prompt blocks submit with a
  visible message; the form disables during an in-flight request.
- Parallel-plan ready: yes. Runs concurrently with M4 and M5.

### Milestone: M4 build the gallery

- Depends on: M2, for `ImageRecord`.
- Deliverables: `src/gallery.ts`, PhotoSwipe dependency, tile actions, missing-file handling,
  `tests/test_gallery_state.mjs`.
- Workstreams: WS-gallery.
- Entry criteria: `ImageRecord` is stable.
- Exit criteria: records render newest-first; clicking a tile opens PhotoSwipe; an image that 404s
  shows a missing marker rather than a broken icon; a record with no sidecar still renders with
  metadata shown as unavailable; state unit tests pass.
- Parallel-plan ready: yes. Runs concurrently with M3 and M5.

### Milestone: M5 build session and history

- Depends on: M2, for `SessionStore` and `SessionRef`.
- Deliverables: `src/session_bar.ts` with new-session naming, the open-session indicator, and a
  past-sessions list that loads a chosen session's records.
- Workstreams: WS-history.
- Entry criteria: `SessionStore` is stable.
- Exit criteria: naming a session derives a `<YYYY-MM-DD>_<slug>` folder name and rejects unsafe
  characters; the past-session list renders newest-first from the mock listing; choosing one emits
  its records; a session that disappears between listings vanishes without an error dialog.
- Parallel-plan ready: yes. Runs concurrently with M3 and M4.

### Milestone: M6 integrate and smoke test

- Depends on: M3, M4, and M5, because the smoke paths cross all three.
- Deliverables: wiring in `src/main.ts`; `tests/playwright/smoke.spec.ts` and a reopen-session spec,
  each with a documented selector-contract header.
- Workstreams: single lane.
- Entry criteria: all three feature milestones met.
- Exit criteria: `./run_playwright_tests.sh` passes a generate-then-open-lightbox journey and a
  reopen-past-session journey against the mocks; console and `pageerror` listeners report nothing.
- Parallel-plan ready: no. Integration is inherently serial.

### Milestone: M7 wire real backend and docs

- Depends on: M6 for a proven UI, and on the user supplying the live generate and listing shapes.
- Deliverables: `src/http_image_api.ts`; adapter selection in `main.ts`; `README.md` first
  paragraph and live-instance note; `docs/USAGE.md` including the server-side contract; the
  `docs/CHANGELOG.md` day block.
- Workstreams: single lane.
- Entry criteria: both live contracts are recorded in this plan's open-questions section.
- Exit criteria: a real Nano Banana image generates into a real session folder and opens full size;
  reopening that session on a fresh page load shows the image with its prompt; `pytest tests/` and
  `./check_codebase.sh` both pass.
- Parallel-plan ready: no. Blocked on one external input.

## Workstream breakdown

### Workstream: WS-form

- Goal: a prompt and settings surface that emits valid requests and communicates state.
- Owner: one `coder` subagent.
- Work packages: WP-F1, WP-F2, WP-F3.
- Needs: `GenerationRequest` and `ImageApi` from M2.
- Provides: a form module exposing a submit callback and a `set_prompt` entry point that the
  gallery's Reuse action calls.
- Review boundary, when modifying the repository: `src/prompt_form.ts` and its styles only.

### Workstream: WS-gallery

- Goal: a gallery that renders the open session's records, offers per-image actions, and tolerates
  deletion.
- Owner: one `coder` subagent.
- Work packages: WP-G1, WP-G2, WP-G3.
- Needs: `ImageRecord` from M2.
- Provides: `set_records` and `append_records` entry points, plus callbacks for Reuse prompt and
  Use as reference.
- Review boundary, when modifying the repository: `src/gallery.ts`, its styles, and the PhotoSwipe
  dependency line.

### Workstream: WS-history

- Goal: session naming and resumption driven entirely by the server listing.
- Owner: one `coder` subagent.
- Work packages: WP-H1, WP-H2.
- Needs: `SessionStore` and `SessionRef` from M2.
- Provides: an open-session value and a callback delivering a chosen session's records.
- Review boundary, when modifying the repository: `src/session_bar.ts` and its styles only.

## Work packages

### Work package: WP-F1 build the prompt input pair

- Owner: WS-form coder.
- Touch points: `src/prompt_form.ts`, `src/index.html`, `src/style.css`.
- Depends on: M2 contract types.
- Acceptance criteria: prompt textarea is labeled and focused on load; negative prompt is a separate
  field marked optional; an empty prompt blocks submit with a visible message.
- Evidence or review, when useful: manual pass under `./run_web_server.sh`.
- Obvious follow-ons: Ctrl+Enter submit.

### Work package: WP-F2 build the settings panel

- Owner: WS-form coder.
- Touch points: `src/prompt_form.ts`, `src/style.css`.
- Depends on: WP-F1.
- Acceptance criteria: aspect ratio, resolution, output count, quality preset, reference image
  upload, and endpoint base URL all render with sane defaults and appear in the emitted request;
  collapsing the panel preserves values.
- Obvious follow-ons: none.

### Work package: WP-F3 add busy and error states

- Owner: WS-form coder.
- Touch points: `src/prompt_form.ts`.
- Depends on: WP-F2.
- Acceptance criteria: an in-flight request disables Generate and shows progress; a rejected request
  shows its error text and re-enables the form; the mock's reserved failure phrase reproduces this
  path on demand.
- Obvious follow-ons: none.

### Work package: WP-G1 render the record grid

- Owner: WS-gallery coder.
- Touch points: `src/gallery.ts`, `src/style.css`.
- Depends on: M2 contract types.
- Acceptance criteria: records render newest-first; each tile shows its image and a truncated
  prompt; the empty state reads as intentional; the module holds state in memory only, with no
  storage API calls.
- Obvious follow-ons: none.

### Work package: WP-G2 integrate PhotoSwipe

- Owner: WS-gallery coder.
- Touch points: `src/gallery.ts`, `package.json`, `src/style.css`.
- Depends on: WP-G1.
- Acceptance criteria: PhotoSwipe is added with a `>=` floor and imported as ESM through esbuild with
  no CDN or external URL; clicking a tile opens full size; Escape and arrow keys work; intrinsic
  dimensions come from the record or are measured before opening.
- Evidence or review, when useful: covered by the M6 Playwright journey.
- Obvious follow-ons: caption the open slide with its prompt.

### Work package: WP-G3 add tile actions and missing-file handling

- Owner: WS-gallery coder.
- Touch points: `src/gallery.ts`.
- Depends on: WP-G2.
- Acceptance criteria: Download saves the file; Copy prompt writes to the clipboard with visible
  confirmation; Reuse prompt refills the form; Use as reference sets the reference image from the
  record URL; an image `error` event replaces the tile body with a missing marker while keeping its
  prompt readable; a record whose sidecar failed to parse renders with metadata unavailable rather
  than throwing.
- Obvious follow-ons: a Regenerate action reusing prompt and settings together.

### Work package: WP-H1 build session naming and the open-session indicator

- Owner: WS-history coder.
- Touch points: `src/session_bar.ts`, `src/index.html`, `src/style.css`.
- Depends on: M2 contract types.
- Acceptance criteria: naming a session derives `<YYYY-MM-DD>_<slug>` with a lowercase ASCII slug;
  unsafe characters and path separators are rejected with a visible message; the open session name
  is always visible while generating.
- Obvious follow-ons: none.

### Work package: WP-H2 build the past-session browser

- Owner: WS-history coder.
- Touch points: `src/session_bar.ts`.
- Depends on: WP-H1.
- Acceptance criteria: the list renders sessions newest-first from `SessionStore`, with image count
  per session; choosing one loads its records and switches the gallery to it; a session removed on
  the server disappears on the next listing without an error dialog; the listing is re-fetched on
  open rather than cached.
- Evidence or review, when useful: covered by the M6 reopen journey.
- Obvious follow-ons: filter the session list by name.

### Work package: WP-I1 wire adapters, session bar, form, and gallery

- Owner: one `coder` subagent.
- Touch points: `src/main.ts`.
- Depends on: WP-F3, WP-G3, WP-H2.
- Acceptance criteria: `main.ts` selects adapters in one place; a submitted request carries the open
  session and its results reach the gallery; choosing a past session replaces the gallery contents;
  no module besides `main.ts` imports an adapter.
- Obvious follow-ons: none.

### Work package: WP-I2 write the Playwright journeys

- Owner: one `tester` subagent.
- Touch points: `tests/playwright/smoke.spec.ts`, `tests/playwright/reopen_session.spec.ts`.
- Depends on: WP-I1.
- Acceptance criteria: the smoke spec names a session, types a prompt, generates, waits for a tile
  with a web-first assertion, opens the lightbox, and closes it; the reopen spec picks a seeded past
  session and asserts its prompt is visible; each file's header comment records every selector with
  its source `file:line`; no fixed `waitForTimeout` sleeps appear.
- Evidence or review, when useful: `./run_playwright_tests.sh` output.
- Obvious follow-ons: a spec covering the error path.

### Work package: WP-B1 implement the real adapters

- Owner: one `expert_coder` subagent.
- Touch points: `src/http_image_api.ts`, `src/main.ts`.
- Depends on: WP-I2, plus the recorded live contracts.
- Acceptance criteria: the module satisfies `ImageApi` and `SessionStore` unchanged; request
  composition including the negative-prompt instruction happens here; listing normalization happens
  in one named function; a real generated image renders in the gallery and its session reopens after
  a page reload; no credential or hostname is hardcoded in a tracked file.
- Evidence or review, when useful: a `reviewer` subagent confirms the UI modules were untouched and
  no secret was committed.
- Obvious follow-ons: retry with backoff on transient failures.

### Work package: WP-D1 write user documentation

- Owner: one `coder` subagent.
- Touch points: `README.md`, `docs/USAGE.md`, `docs/CHANGELOG.md`.
- Depends on: WP-B1.
- Acceptance criteria: the README first paragraph is pure prose under 250 characters and passes
  `tests/test_readme_first_paragraph.py`; `docs/USAGE.md` documents the front-door scripts, the
  settings, the session-folder and sidecar contract, and the no-database rationale; the changelog
  day block uses the canonical subsection order; `pytest tests/test_markdown_links.py` passes.
- Obvious follow-ons: screenshots via the `screenshot-docs` skill.

## Acceptance criteria and gates

- Per-patch gate: `./check_codebase.sh` exits 0 (typecheck, ESLint at `--max-warnings 0`, Prettier
  check, Node unit tests).
- Integration gate: `./run_playwright_tests.sh` passes, and `pytest tests/` passes for the
  cross-ecosystem hygiene tier.
- Independent review gate, when useful: a `reviewer` subagent audits WP-B1 for adapter-boundary
  leakage, for any credential or hostname in a tracked file, and for any client-side persistence
  call that would contradict the no-index design.

## Test and verification strategy

- Node unit tests (`tests/test_*.mjs`, run by `./check_codebase.sh`): prompt composition with and
  without a negative prompt; sidecar parsing for valid, malformed, and absent sidecars; session slug
  derivation and rejection; gallery append and missing-file state transitions. Inputs inline per the
  fixture policy in `docs/PYTEST_STYLE.md`.
- Playwright (`tests/playwright/`, run by `./run_playwright_tests.sh`): the generate-then-view
  journey, the reopen-past-session journey, and the error path, over HTTP against built `dist/`,
  using accessible selectors and web-first assertions per `docs/PLAYWRIGHT_TEST_STYLE.md`.
- pytest hygiene (`pytest tests/`): ASCII, whitespace, markdown links, naming, README first
  paragraph. Unchanged vendored tier; must stay green.
- Manual at M7: one real generation into a real session folder, then a page reload and reopen. That
  round trip is the only evidence the contracts are right.
- Failure semantics: a red per-patch gate blocks the patch. A red integration gate blocks M6 and M7
  exit. A failed real round trip blocks M7 and reopens the contract question rather than triggering
  UI changes.

## Risk register

| Risk | Impact | Trigger | Owner | Mitigation |
| --- | --- | --- | --- | --- |
| Backend does not write sidecar JSON | High | M7 shows images with no recoverable prompts | User plus WP-B1 owner | Contract is specified in `docs/USAGE.md` before M7; until it exists, history shows images with metadata unavailable, which is degraded but functional |
| Live listing shape differs from the assumed shape | Medium | First real listing call at M7 | WP-B1 owner | One named normalization function absorbs it; `SessionStore` and the UI stay fixed |
| Live generate shape differs from the assumed shape | Medium | First real generate call at M7 | WP-B1 owner | Absorbed inside the adapter; `ImageApi` and the UI stay fixed |
| Backend serves images from another origin | Medium | Images 404 or CORS-block in the browser | WP-B1 owner | Serve the app from the same host as the images; otherwise require CORS headers on the image directory |
| Backend has no negative-prompt field | Low | Contract review at M7 | WP-B1 owner | Compose `Create: ... / Avoid including: ...` in the adapter, as the concept doc anticipates |
| PhotoSwipe bundling friction under esbuild | Low | M4 build error or missing styles | WS-gallery coder | Import the ESM entry and its CSS through the bundler; if the CSS resists, inline the needed rules into `style.css` |
| Scope creep back toward a database or client index | Medium | Any work package proposing an index, cache, or DB | Manager | Non-goals list it explicitly; reject at review |

## Rollout and release checklist

- [ ] `./check_codebase.sh` green on the final patch.
- [ ] `./run_playwright_tests.sh` green.
- [ ] `pytest tests/` green.
- [ ] One real image generated into a real session folder and viewed full size.
- [ ] That session reopened after a full page reload with its prompt visible.
- [ ] A hand-deleted image and a hand-deleted session folder both degrade cleanly.
- [ ] No credential, key, or endpoint hostname in any tracked file (`git diff` reviewed).
- [ ] `docs/CHANGELOG.md` day block written.
- [ ] Human runs the commit; agents do not commit.

## Documentation close-out requirements

- Active plan / progress tracker: copy this plan to
  `docs/active_plans/active/nano_banana_frontend_plan.md` at execution start, converting the
  backticked paths above into repo-relative Markdown links so `tests/test_markdown_links.py` has
  clickable targets; `git mv` it to `docs/archive/` when closed.
- `docs/CHANGELOG.md` entry: one day block per working day in the canonical subsection order,
  recording the no-database and session-folder decisions under Decisions and Failures.
- Archive / closure notes: keep the server-side contract in `docs/USAGE.md` so it survives the
  plan's archival.

## Patch plan and reporting format

- Patch 1: M1 scaffold.
- Patch 2: M2 contracts and mocks.
- Patch 3: M3 form and settings.
- Patch 4: M4 gallery and PhotoSwipe.
- Patch 5: M5 session bar and history browser.
- Patch 6: M6 wiring and Playwright journeys.
- Patch 7: M7 real adapters and documentation.

## Open questions and decisions needed

- Manager/subagent decision procedure:
  - Decision owner or dedicated class: user for contract capture; `expert_coder` for the adapters
    that consume it.
  - Evidence and decision rule: the user runs one real generation and one real directory listing,
    then pastes the request URL, method, headers minus secrets, body, and response JSON for each.
    Those recorded shapes decide `http_image_api.ts` outright. Until they exist, M1 through M6
    proceed on the mocks, unaffected.
- Non-blocking follow-up: whether the backend already writes sidecar JSON, or whether that is new
  server work. Either way the frontend ships; only history richness differs.
- Non-blocking follow-up: how the endpoint authenticates, if at all. If the browser must present a
  key, it belongs in the settings panel in memory for the session only, never in a tracked file.
  Confirm at M7.
- Non-blocking follow-up: whether output count above one is supported. The UI ships the control; the
  adapter clamps to one if the endpoint refuses batches.
