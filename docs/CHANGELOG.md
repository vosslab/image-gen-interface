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

### Behavior or Interface Changes

- The normal UI adapter calls same-origin gallery and generation routes; `?adapter=mock` selects
  the deterministic local playground.
- The frontend sends no Hermes, Nous, or FAL credentials and exposes no configurable provider URL.
- Consolidated mock and live browser validation under `run_playwright_tests.sh`; `--live` now
  requires an already-running loopback service and an explicit `--base-url`.

### Removals and Deprecations

- Removed the separate `run_live_playwright_test.sh` wrapper and its redundant npm alias.

### Fixes and Maintenance

- Session-history load failures now surface the underlying error message instead of discarding the
  caught error behind a fixed string.
- Corrected the stale source line numbers in the Playwright selector-contract headers.
- The HTTP adapter test now compares the multipart `composedPrompt` against `composePrompt` output
  instead of pinning the preset's editorial wording.
- `docs/USAGE.md` now describes filesystem sessions as the expected service contract rather than a
  verified running feature.
- Documented why unparsable `createdAt` values sort last and why `optionalSettings` reuses the
  sidecar parser with placeholder fields.

### Decisions and Failures

- The external same-origin proxy, Hermes/FAL configuration, durable gallery persistence, and live
  paid validation remain outside this frontend repository for the Nous integration agent.

### Developer Tests and Notes

- `./check_codebase.sh` is the fast source gate; `./run_playwright_tests.sh` exercises the mock
  browser flow after Playwright setup.
