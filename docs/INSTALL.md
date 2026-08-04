# Install

Image Studio is a browser frontend. Installing this repository prepares the local build,
checks, and deterministic mock playground; it does not install a Hermes or FAL backend.

## Requirements

- Node.js and npm on `PATH`.
- Bash and Python 3 for the repository scripts.
- Optional: Playwright browsers for browser tests.

## Install steps

From the repository root, install the pinned Node dependencies:

```bash
./devel/setup_typescript.sh
```

Install browser-test engines only when you will run the Playwright suite:

```bash
./devel/setup_playwright.sh
```

## Verify install

Run the repository check gate:

```bash
./check_codebase.sh
```

It type-checks, lints, format-checks, and runs the fast Node tests. For the browser suite,
run `./run_playwright_tests.sh` after the optional Playwright setup.

## Live backend boundary

The default UI adapter expects a same-origin image service. This frontend repository does not
provide that service, Hermes configuration, provider credentials, or gallery persistence. The
browser never receives Hermes, Nous, or FAL credentials, and it has no provider URL setting.

For a paid Nous setup, the integration host configures Hermes separately:

```bash
hermes setup --portal
hermes tools
```

In `hermes tools`, select the Nous Subscription image backend and
`fal-ai/nano-banana-pro`. The external integration must keep the Hermes bearer key server-side,
call Hermes, save each returned temporary image into the gallery, write its sidecar and indexes,
then return the normalized response described in [USAGE.md](USAGE.md).

## Known gaps

- TODO: The Nous integration agent must capture and validate the real same-origin proxy against
  the configured Hermes account before calling live mode complete.
- TODO: Verify the configured Hermes version and gateway expose `fal-ai/nano-banana-pro` for the
  selected subscription.
