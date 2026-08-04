# Image Studio

A local image-prompt playground for a teenager to turn weird ideas into visual experiments, with
named sessions that make each creative burst easy to revisit.

**Status:** the full mock UI is ready for local play and deterministic testing. Normal mode uses a
same-origin live adapter, but the external proxy, filesystem persistence, and paid Hermes run have
not yet been implemented or verified. This is a LAN project, not a public demo.

<!-- screenshots:begin (managed by screenshot-docs) -->
![Image Studio mock playground showing the Neon dragon ideas session, prompt settings, and two generated gallery images](docs/screenshots/image_studio_mock_gallery.png)
<!-- screenshots:end -->

## Make something weird

Image Studio keeps image generation playful and understandable instead of turning it into a
professional media office. A teenager can name a session, describe an idea, keep the good results,
and return to that collection later without accounts, model pickers, or exposed credentials.

- Creates one to four images from a prompt, optional "things to avoid" note, and a friendly preset.
- Offers five familiar image shapes, `1K`, `2K`, or `4K` resolution, and local or gallery-image
  references.
- Reopens named sessions, then lets users view images full size, download them, copy or reuse a
  prompt, or use a result as the next reference.
- Uses deterministic mock mode for safe local experimenting and browser tests.
- Keeps real provider credentials and endpoint details out of the browser.

## Quick start

Requires Node.js and npm. Use the repository's script front doors:

```bash
./devel/setup_typescript.sh
./run_web_server.sh
```

The server builds the browser artifact and opens (or prints) a local URL on a random port. Append
`?adapter=mock` to that printed address for the deterministic local playground. Mock mode has
seeded sessions, generates gallery images without a paid request, and is the supported demo path
while the live proxy is unfinished.

Run the fast code gate with:

```bash
./check_codebase.sh
```

Install Playwright before running browser tests, then run the canonical browser gate:

```bash
./devel/setup_playwright.sh
./run_playwright_tests.sh --build
```

## A creative session

Try a session that starts with one clear image idea:

```text
Session name: Neon dragon ideas
Prompt: A tiny dragon riding a skateboard through a neon city at sunset.
Avoid: Blurry faces, extra limbs, boring backgrounds.
```

Pick a shape, resolution, output count, and a creative, balanced, or precise preset. Generate the
mock images, open one in the full-size viewer, then use its prompt or image as the starting point
for another idea. If the mock generator fails, the form preserves the inputs and gives a recovery
message.

## Live handoff

The default adapter is `HttpImageApi` and expects a same-origin service. The Nous integration agent
owns the still-unimplemented proxy and persistence boundary: it must call paid Nous Subscription
generation through Hermes with `fal-ai/nano-banana-pro`, convert and store a multipart local
`referenceFile` as Hermes-supported inline image data or a URL/path, copy results into session
folders, write sidecars and JSON indexes, and return the adapter's normalized records. The browser
has no credentials, provider endpoint, or editable endpoint setting.

After that local service is actually running, use the paid live walkthrough:

```bash
./run_playwright_tests.sh --live --base-url http://127.0.0.1:PORT
```

This command makes three browser generation submissions and requests four images total (`1 + 1 +
2`). Provider operations and billing depend on the external backend and model. It is a handoff
check, not evidence of a completed live integration; do not run it against mock mode or before
filesystem persistence is available.

## Documentation

- [docs/INSTALL.md](docs/INSTALL.md) gives the local install steps and separates them from the
  external Hermes integration work.
- [docs/USAGE.md](docs/USAGE.md) documents mock mode, controls, the same-origin adapter contract,
  and the live walkthrough.
- [docs/active_plans/active/nano_banana_image_playground_plan.md](docs/active_plans/active/nano_banana_image_playground_plan.md)
  records the implementation milestones and acceptance gates.
- [docs/active_plans/shimmying-wiggling-anchor.md](docs/active_plans/shimmying-wiggling-anchor.md)
  explains the session-folder and adapter-boundary design.
- [tests/TESTS_TYPESCRIPT_README.md](tests/TESTS_TYPESCRIPT_README.md) explains the build, test,
  and browser-preview scripts.

## Status and limits

The frontend, mock adapter, same-origin adapter, unit tests, browser tests, and live test harness
are implemented and reviewed. The external same-origin proxy, durable image-and-sidecar writing,
directory indexes, and paid Hermes validation remain unverified work for the Nous integration
agent. Local mock mode is complete enough for UI play and repeatable testing; it is not proof that
the paid service is connected.
