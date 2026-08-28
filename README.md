# Image Studio

An open, self-hosted LAN image workspace for the Nano Banana Pro model configured in Hermes.
The interface keeps prompt controls in a compact rail and gives the generated-image gallery most of
the desktop canvas.

**Status:** live on aella at `http://aella.local:8083`. The production service calls the
Hermes `image_generate` tool directly, without starting an agent or chat turn, and stores images
plus JSON sidecars under `~/.local/share/image-studio/gallery/`.

<!-- screenshots:begin (managed by screenshot-docs) -->
![Image Studio workspace with compact controls and a generated-image gallery](docs/screenshots/image_studio_mock_gallery.png)
<!-- screenshots:end -->

## What it does

- Generates one to four images with the configured `fal-ai/nano-banana-pro` backend.
- Supports square, portrait, and landscape framing through the three display ratios the
  pipeline delivers unmodified.
- Accepts an optional local or gallery-image reference.
- Persists each generated image before returning it to the browser.
- Writes prompt, settings, creation time, model, and reference metadata to a JSON sidecar.
- Reopens filesystem-backed sessions after browser or service restarts.
- Keeps provider credentials and the Hermes implementation out of browser JavaScript.
- Provides deterministic `?adapter=mock` mode for development and browser tests.

## Open the deployed service

Open:

```text
http://aella.local:8083
```

No login is required. The production unit binds only to aella's LAN address
`192.168.2.13`, while provider credentials remain inside the server-side Hermes runtime. Anyone
who can reach the service can submit paid generation requests, so do not forward port `8083` or
expose it outside the trusted LAN.

## Local development

Install the lockfile-pinned Node dependencies and start the static mock preview:

```bash
npm ci
./run_web_server.sh
```

Append `?adapter=mock` to the printed URL. Mock mode has seeded sessions and never makes a paid
request. The normal URL expects the trusted-LAN same-origin Python server.

Run the source and build gates:

```bash
npm run check
npm run build
source source_me.sh && python3 -m pytest tests/test_image_studio_server.py
```

Run browser coverage after installing Playwright engines:

```bash
./devel/setup_playwright.sh
./run_playwright_tests.sh --build
```

## Architecture

The live path is intentionally narrow:

```text
browser
  -> open trusted-LAN image_studio_server.py
  -> image_tool_runner.py
  -> Hermes image_generate tool registry entry
  -> fal-ai/nano-banana-pro
```

`image_studio_server.py` validates and bounds multipart requests, serializes paid generation,
downloads only supported HTTPS image results, writes the image and sidecar, and then returns a
same-origin gallery record. `image_tool_runner.py` loads only enough Hermes runtime to dispatch the
registered image tool; it does not invoke the conversational agent loop.

## Operations

The deployment uses the user unit `image-studio.service`:

```bash
systemctl --user status image-studio.service
journalctl --user -u image-studio.service
systemctl --user restart image-studio.service
```

See [docs/INSTALL.md](docs/INSTALL.md) for deployment details and [docs/USAGE.md](docs/USAGE.md)
for the interface, persistence format, and HTTP contract.
