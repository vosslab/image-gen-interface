## 2026-09-06

### Fixes and Maintenance

- Restored Image Studio startup after an invalid native-plugin registration exposed that the
  compatibility probe used availability-filtered tool definitions. Startup now verifies the raw
  `image_generate` registration and pinned model, while temporary provider outages remain
  request-time errors instead of taking port `8083` offline.

### Developer Tests and Notes

- Added a regression test proving that a registered image tool remains startup-compatible when
  its current backend is temporarily unavailable.

## 2026-08-27

### Fixes and Maintenance

- Synchronized shared style guides, tests, and repository support files from the starter template.

## 2026-08-04

### Fixes and Maintenance

- Restored the `aspectRatio` multipart field in the HTTP adapter's generation wire
  (`GenerateRequestWire` / `createGenerationFormData`). The frontend refactor dropped it, so
  every submission failed server-side validation with "Choose a supported aspect ratio." even
  though the UI offered all five ratios. The server keeps its strict cross-validation of
  `shape` vs `aspectRatio`; the unit test now asserts the field is present.
- Legacy sidecars with a `2K`/`4K` resolution (any FAL tier) or a non-generatable ratio
  (`3:4`/`4:3`) still parse on read, so old gallery cards keep their metadata and actions;
  generation itself remains fixed at `1K` with the three deliverable ratios.

### Removals and Deprecations

- Removed the **Size** control (`256`/`512`/`1024` px) and all server-side image
  post-processing. Nano Banana Pro has no pixel-size parameter, so the old control lied about
  what was requested; the server now saves the provider's raw output byte-for-byte, with no
  Pillow resize, crop, or EXIF transpose. Sidecars no longer carry a `size` setting; old
  sidecars that do are still parsed (the field is ignored).
- Trimmed the aspect-ratio choices to the three ratios the pipeline can actually deliver
  unmodified (`1:1`, `9:16`, `16:9`). The FAL endpoint accepts more ratios natively, but the
  Hermes `image_generate` tool maps shapes to exactly these three, so offering `3:4`/`4:3`
  would mislabel the output. Sidecar parsing still accepts all five legacy ratios.
- Gallery cards no longer show a fabricated pixel dimension; metadata now reads
  `aspectRatio | resolution`.

## 2026-08-03

### Additions and New Features

- Added the Image Studio frontend: prompt form, session bar, responsive gallery, lightbox,
  mock image API, and the same-origin HTTP adapter.
- Added filesystem-session contracts for gallery indexes, image sidecars, and saved generated
  image records.
- Added deterministic mock-mode UI and browser coverage, plus a three-submission live Playwright
  harness for an already-running LAN service. Its third submission asks for two outputs.
- Added installation and usage documentation for setup, mock operation, and the normalized
  live-service contract.
- Refreshed the newcomer README and added its captured mock-gallery screenshot under
  `docs/screenshots/`.
- Added a same-origin Python service that validates multipart requests, invokes the
  registered Hermes `image_generate` tool directly, persists hosted results, writes sidecars, and
  serves filesystem gallery indexes.
- Added a narrow Hermes tool runner and Python integration tests for open-LAN HTTP access,
  multipart parsing, pinned-model startup checks, generation persistence, and session indexing.

### Behavior or Interface Changes

- The normal UI adapter calls same-origin gallery and generation routes; `?adapter=mock` selects
  the deterministic local playground.
- The frontend sends no Hermes, Nous, or FAL credentials and exposes no configurable provider URL.
- Consolidated mock and live browser validation under `run_playwright_tests.sh`; `--live` now
  requires an already-running loopback service and an explicit `--base-url`.
- Replaced the playful gradient, oversized headings, pill controls, and nested bubble layout with a
  restrained two-column workspace: compact project/generator rail, full-width gallery, neutral
  surfaces, small radii, tighter spacing, and a responsive single-column fallback.
- The deployed service is open without login on trusted-LAN port `8083`, runs as
  `image-studio.service`, stores sessions under `~/.local/share/image-studio/gallery/`, and is linked
  from the aella landing page.
- The production listener is restricted to `192.168.2.13` rather than all host interfaces; provider
  credentials remain server-side even though workspace, gallery, and generation routes are open.
- Production startup now fails closed unless the selected image model is exactly
  `fal-ai/nano-banana-pro`.
- Made **Create an image** the first and primary workspace panel. The first generation now creates
  a prompt-derived, timestamped session automatically; users can still reopen past sessions and
  continue generating into them.
- Added an **Image settings -> Size** control (`256`, `512`, `1024`; default `512`). Generation
  still runs at Nano Banana Pro's fixed `1K` tier - the Hermes tool exposes no resolution override -
  so Size resizes the saved pixels to the exact long edge rather than changing provider cost.
- Added server-side error logging: failed requests now write a structured
  `[image-studio] METHOD path failed: ErrorType: detail` line to the systemd journal alongside the
  existing access log, so `journalctl --user -u image-studio.service --grep 'failed:'` surfaces the
  exact error message behind any browser-facing generation failure.
- Hardened **Copy prompt** for plain-HTTP origins: when the async Clipboard API is denied, the
  gallery falls back to the legacy textarea/`execCommand` copy path, and the failure message now
  points at **Reuse prompt** instead of dead-ending the user.

### Removals and Deprecations

- Removed the separate `run_live_playwright_test.sh` wrapper and its redundant npm alias.
- Removed the session-name field and **Start session** prerequisite from the generation workflow.

### Fixes and Maintenance

- Normalized JSON `null` to an omitted value for optional generation and sidecar metadata, so an
  empty **Avoid** field no longer causes `negativePrompt must be a string when present` after a
  successful generation or when reopening its session.
- Session-history load failures now surface the underlying error message instead of discarding the
  caught error behind a fixed string.
- Corrected the stale source line numbers in the Playwright selector-contract headers.
- The HTTP adapter test now compares the multipart `composedPrompt` against `composePrompt` output
  instead of pinning the preset's editorial wording.
- `docs/USAGE.md` now describes filesystem sessions as the expected service contract rather than a
  verified running feature.
- Documented why unparsable `createdAt` values sort last and why `optionalSettings` reuses the
  sidecar parser with placeholder fields.
- Preserved the Hermes virtualenv executable path instead of resolving its Python symlink to the
  dependency-free base interpreter.
- Added an explicit `HERMES_ROOT` subprocess environment so the direct runner imports the intended
  Hermes checkout without relying on an interactive shell's `PYTHONPATH`.

### Decisions and Failures

- Application login was removed by operator request because Image Studio is a self-written LAN
  service. Exposure is instead limited to the host's `192.168.2.13` LAN address; do not publish or
  forward the credit-spending endpoint.

### Developer Tests and Notes

- `./check_codebase.sh` is the fast source gate; `./run_playwright_tests.sh` exercises the mock
  browser flow after Playwright setup.
- Verified a real request against `fal-ai/nano-banana-pro`: HTTP `201`, a valid
  generated PNG, a persisted JSON sidecar, and successful gallery recovery after service restart.
