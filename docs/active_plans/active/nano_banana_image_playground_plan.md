# Plan: Teen LAN image playground with filesystem sessions

## Context

Build a small TypeScript image-generation playground for a teenager, not a production media platform. The application provides straightforward prompting, understandable settings, reusable images, and session history without accounts, databases, workflow graphs, or exposed credentials.

Development is mock-first so the complete interface can be exercised locally. The same plan includes the real adapter and live validation; connecting the backend is required work owned by the Nous integration agent, not a future placeholder.

## Objectives

- Deliver a polished prompt-to-gallery workflow that works with both deterministic mock data and the real Nano Banana endpoint.
- Preserve sessions through server folders, JSON directory indexes, and per-image sidecars.
- Let a user reopen an old session, reuse prompts, and use an existing result as a reference.
- Keep credentials, endpoint selection, and provider details entirely server-side.
- Pass the repository's TypeScript, browser, hygiene, and live integration gates.

## Design philosophy

Use "polish over expansion" and "fix the design, not the symptom." Keep UI modules independent of the backend through two small interfaces, while avoiding production-scale abstractions that do not benefit a single-user LAN playground.

Reviewers should accept the intended scale. Stale-listing reconciliation, resumable batches, elaborate session identity, capability negotiation, and broad distributed-system failure handling are not requirements unless the live backend demonstrates a concrete need.

- Evidence strategy: build the user experience against a deterministic adapter, then have the Nous integration agent map the proven frontend contract to the actual endpoint and demonstrate complete live workflows.

## Scope

- Build the TypeScript application shell, responsive styling, and accessible controls.
- Add mock and live implementations of image generation and session listing.
- Expose prompt, negative prompt, aspect ratio, output count, quality preset, and
  reference-image controls.
- Implement server-backed named sessions and gallery history.
- Add full-size PhotoSwipe viewing, downloads, prompt reuse, clipboard copy, and reference reuse.
- Complete the real backend connection and verify it through the UI.
- Add unit, Playwright, live E2E, documentation, and changelog coverage.
- Repair scaffold issues encountered by the application, including the broken clean alias and CSS dependency bundling.

## Non-goals

- Add accounts, chat, workflow nodes, plugins, model selection, queue administration, or API-key screens.
- Add SQL, IndexedDB, localStorage, or another durable client-side index; filesystem data remains authoritative.
- Add an image-delete control because retention and pruning remain direct filesystem operations.
- Implement systemd, container, reverse-proxy, password, or port-8083 deployment configuration in this frontend repository; the existing LAN service owns those boundaries.
- Add enterprise availability, audit, recovery, batching, or multi-user coordination machinery; the intended deployment does not require it.
- Deploy publicly through GitHub Pages; the build artifact is consumed by the LAN service.

## Current state summary

- The repository contains TypeScript build, lint, formatting, pytest hygiene, and Playwright scaffolding but no `src/`, lockfile, dependencies, build output, or application tests.
- `./check_codebase.sh` currently stops because `node_modules/` is absent.
- `tsconfig.lint.json` needs a real TypeScript test file before its include pattern has an input.
- The `package.json` clean alias points to a nonexistent root script instead of the tracked developer cleanup script.
- The existing Nano Banana endpoint works but its exact wire format must be mapped by the Nous integration agent.
- PhotoSwipe 5.4.4 is an MIT-licensed ESM package with no runtime dependencies.

## User-facing contract

### Defaults

- Session: user-supplied display name converted to `<YYYY-MM-DD>_<ascii-slug>`.
- Aspect ratio: `1:1`, with `9:16` and `16:9` alternatives (only what the pipeline
  delivers; `3:4`/`4:3` remain readable in legacy sidecars but are not offered).
- Resolution: fixed `1K`, no alternatives offered (the FAL tier enum is `1K`/`2K`/`4K`,
  but generation stays pinned to `1K`; legacy sidecars with any tier still parse).
- Output count: `1`, selectable from 1 through 4.
- Preset: `balanced`, with `creative` and `precise` alternatives.
- Reference: either a local upload or an existing gallery image.
- Sound, chat, model picker, endpoint field, and credential field: absent.

### Frontend interfaces

Create stable contracts in `src/image_api.ts`:

```typescript
type AspectRatio = "1:1" | "9:16" | "16:9";
type Resolution = "1K";
type GenerationPreset = "creative" | "balanced" | "precise";

interface GenerationRequest {
  sessionName: string;
  prompt: string;
  negativePrompt: string;
  aspectRatio: AspectRatio;
  resolution: Resolution;
  outputCount: number;
  preset: GenerationPreset;
  reference: File | ImageRecord | undefined;
}

interface ImageRecord {
  imageUrl: string;
  sidecarUrl: string | undefined;
  prompt: string | undefined;
  negativePrompt: string | undefined;
  settings: GenerationSettings | undefined;
  createdAt: string;
  backendId: string | undefined;
  sourceImageUrl: string | undefined;
}

interface ImageApi {
  generate(request: GenerationRequest): Promise<ImageRecord[]>;
}

interface SessionStore {
  listSessions(): Promise<SessionRef[]>;
  listImages(sessionName: string): Promise<ImageRecord[]>;
}
```

The adapter composes convenience instructions before sending them:

```text
Create: <prompt>
Approach: <creative, balanced, or precise instruction>
Avoid including: <negative prompt, when supplied>
```

If the backend produces one image per call, the live adapter performs the requested 1-4 calls and returns one result array. No resumable-batch system is added.

### Filesystem and HTTP contract

The live adapter uses same-origin relative URLs. The browser never receives credentials or an editable endpoint.

```text
GET  /gallery/index.json
GET  /gallery/<session>/index.json
POST /api/generate
```

The root index lists session directories. A session index lists image and JSON files. Files are paired by basename:

```text
gallery/
+-- 2026-08-03_dragon-art/
|   +-- 001_dragon_on_bike.png
|   +-- 001_dragon_on_bike.json
```

Each sidecar records the original prompt, negative prompt, settings, creation timestamp, backend identifier, and optional source-image URL. A missing sidecar leaves the image viewable with "Metadata unavailable." A missing image produces a simple unavailable tile.

The Nous integration agent may normalize different existing route or response shapes inside `http_image_api.ts`; UI modules and public interfaces remain unchanged.

## Architecture boundaries and ownership

- `image_api.ts`: stable types, session slugging, prompt composition, sidecar parsing, and interfaces.
- `mock_image_api.ts`: deterministic generated records, seeded older sessions, latency, and one explicit failure phrase.
- `http_image_api.ts`: all live request, response, directory-index, and sidecar normalization.
- `prompt_form.ts`: form validation, settings, reference selection, busy state, and inline errors.
- `session_bar.ts`: new-session naming, current-session display, refresh, and past-session selection.
- `gallery.ts`: newest-first rendering, PhotoSwipe, download/copy/reuse/reference actions, and unavailable-file presentation.
- `main.ts`: the only composition point. Live mode is the default after integration; `?adapter=mock` remains available for local demonstration and deterministic Playwright tests.

### Mapping (milestones / workstreams -> components / patches)

| Milestone / Workstream | Component | Review boundary |
| --- | --- | --- |
| M1 / WS-foundation | Build shell and dependency setup | Runnable application foundation |
| M1 / WS-contract | Contracts and mock adapter | Backend-independent behavior |
| M2 / WS-form | Prompt and settings | Request creation |
| M2 / WS-gallery | Gallery and PhotoSwipe | Image interaction |
| M2 / WS-session | Session history | Filesystem-backed navigation |
| M3 | Integrated mock application | Complete browser workflow |
| M4 | Live adapter and documentation | Real backend-to-UI workflow |

## Milestone plan

| M | Title | Summary | Goal |
| --- | --- | --- | --- |
| M1 | Establish the foundation | Install dependencies, repair scaffolding, define contracts, and add mock data | A real app shell builds and runs |
| M2 | Build the interface | Implement form, gallery, and sessions in parallel | Every user-facing feature works against mocks |
| M3 | Integrate and validate | Wire modules and automate complete browser journeys | The mock-backed application is polished and deterministic |
| M4 | Connect the live service | Map the real backend, validate it, and close documentation | Backend and frontend demonstrably work together |

### Milestone M1: Establish the foundation

- Depends on: none.
- Workstreams: WS-foundation and WS-contract.
- Deliverables:
  - Canonical `src/main.ts`, `src/index.html`, and `src/style.css`.
  - PhotoSwipe pinned with the repository's `>=` dependency policy and a committed lockfile.
  - CSS bundling that includes PhotoSwipe without CDN assets.
  - Correct `package.json` clean alias.
  - Stable interfaces, pure helpers, seeded mock adapter, and meaningful TypeScript tests.
- Exit criteria:
  - `./build_github_pages.sh` produces a working `dist/`.
  - `./check_codebase.sh` passes without TS18003 or placeholder files.
  - A real shell smoke test verifies the session, prompt, and gallery regions.
- Parallel-plan ready: yes - maximum 2 doers because build scaffolding and pure contracts have separate touch points.

### Milestone M2: Build the interface

- Depends on: M1.
- Workstreams: WS-form, WS-gallery, and WS-session.
- Deliverables:
  - Prompt/settings form with validation, Ctrl+Enter submission, busy state, and preserved input after errors.
  - Responsive gallery with PhotoSwipe and all image actions.
  - Session creation, current-session indicator, history refresh, and session reopening.
- Exit criteria:
  - A user can create a session, generate 1-4 mock images, view them full size, reuse a prompt, and use a result as a reference.
  - Seeded sessions can be reopened without browser persistence.
  - Desktop and mobile layouts keep the Generate action and feedback visible.
- Parallel-plan ready: yes - maximum 3 doers with stable M1 interfaces and separate module ownership.

### Milestone M3: Integrate and validate

- Depends on: M2.
- Workstreams: one integration lane.
- Deliverables:
  - `main.ts` wiring and mock/live adapter selection.
  - Node behavior tests and Playwright journeys.
  - Mock error and missing-sidecar presentation.
  - Desktop/mobile visual review.
- Exit criteria:
  - Generate-then-view, reopen-session, reuse-prompt, use-as-reference, and inline-error journeys pass through visible controls.
  - No console or page errors occur.
  - Mock mode is complete and useful, not a stub or empty demonstration.
- Parallel-plan ready: no - final UI integration shares one composition point.

### Milestone M4: Connect the live service

- Depends on: M3.
- Workstreams: one Nous integration lane.
- Owner: Nous integration agent.
- Deliverables:
  - Complete `http_image_api.ts`.
  - Any required existing-backend adjustments to expose generation and dynamic directory-index JSON.
  - Live default selection in `main.ts`.
  - User documentation and changelog.
- Required implementation sequence:
  1. Record one real generation request/response and both directory-index responses with secrets removed.
  2. Map those shapes inside the live adapter without changing UI contracts.
  3. Confirm the server writes the image and matching sidecar into the requested session.
  4. Run one live text generation, one reference-image edit, and one multi-output request.
  5. Reload the page and reopen the generated session from the JSON directory index.
- Exit criteria:
  - Backend and frontend complete every live workflow above.
  - No credential, token, provider endpoint, or configurable key exists in browser code or tracked configuration.
  - Mock mode remains usable for deterministic testing.
  - All repository and live gates pass.
- Parallel-plan ready: no - the user explicitly assigns the single endpoint-to-UI connection to the Nous agent.

## Acceptance criteria and gates

- Per-patch gate: `./check_codebase.sh` and `./build_github_pages.sh` exit successfully.
- Browser gate: `./run_playwright_tests.sh --build` passes against `?adapter=mock` using visible actions and web-first assertions.
- Hygiene gate: `source source_me.sh && python3 -m pytest tests/` passes.
- Live gate: the explicit live walkthrough generates, displays, downloads, and reopens server-hosted images.
- Security gate: tracked-file and browser-storage review finds no credentials, endpoint settings, localStorage, IndexedDB, or SQL index.
- Independent review gate: a reviewer checks correctness and usability at the intended teenager/LAN scale and does not request enterprise hardening without an observed failure.

## Test and verification strategy

- Node tests use inline inputs for prompt composition, preset mapping, session slugging, index pairing, sidecar parsing, newest-first ordering, and output-count validation.
- Playwright mock tests cover:
  - New session and successful generation.
  - Multiple outputs.
  - PhotoSwipe open/close and keyboard navigation.
  - Copy and reuse prompt.
  - Upload and gallery-image references.
  - Reopening an older session.
  - Visible generation failure and recovery.
- A separate bare Playwright live walkthrough accepts `--base-url`, targets the deployed LAN app, and performs the M4 live gate without storing credentials.
- Visual QA covers desktop and narrow mobile viewports in light and dark schemes.
- Fixed sleeps, pixel-perfect comparisons, mock-only completion claims, and generated empty fixtures are not accepted.

## Risk register

| Risk | Impact | Trigger | Owner | Mitigation |
| --- | --- | --- | --- | --- |
| Existing response shapes differ from the frontend contract | Medium | First Nous capture | Nous integration agent | Normalize only in `http_image_api.ts` |
| Backend lacks dynamic JSON directory indexes or sidecars | High | M4 capture cannot reopen a session | Nous integration agent | Add those two concrete backend outputs before declaring M4 complete |
| PhotoSwipe CSS is absent from the artifact | Medium | Lightbox opens unstyled | Foundation owner | Bundle `src/style.css` and dependency imports through esbuild |
| Live generation incurs cost or latency | Low | Live walkthrough runs | Integrator | Keep the live gate to the three required requests; use mocks for repeated browser checks |
| Review expands toward production-office concerns | Medium | Findings lack observed LAN-playground failures | Reviewer | Apply the stated scale rule and reject speculative enterprise requirements |

## Documentation close-out requirements

- Replace the starter README with a concise purpose statement, quick start, and LAN-use explanation.
- Add `docs/USAGE.md` covering sessions, settings, gallery actions, mock mode, the directory/sidecar contract, and the live validation command.
- Add dated `docs/CHANGELOG.md` entries for the app, filesystem-session decision, live adapter, tests, and known external deployment boundary.
- Store this plan at `docs/active_plans/active/nano_banana_image_playground_plan.md` during execution and move it with `git mv` to `docs/archive/` only after every live gate passes.

## Resolved decisions

- Mock-first development is intentional; mock-only delivery is not acceptable.
- The existing backend connection is completed in this plan by the Nous integration agent.
- The frontend is the repository deliverable, while the live backend remains an external service dependency.
- Credentials and endpoint choice remain server-only.
- Full proposed settings ship in v1 with fixed, understandable options.
- Gallery history comes from dynamic JSON directory listings and sidecars, not a database or browser index.
- Direct filesystem pruning replaces an in-app delete feature.
- LAN deployment engineering and enterprise reliability mechanisms are unnecessary for this version.
