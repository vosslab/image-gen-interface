# Install

Image Studio has two modes:

- A static deterministic mock for development and browser tests.
- An open trusted-LAN production server that calls Hermes directly and persists results.

## Requirements

- Node.js 22 or newer and npm on `PATH`.
- The checked-out repository and its lockfile.
- Python 3.12 for repository checks, invoked with `source source_me.sh && python3`.
- An installed Hermes checkout with its virtual environment.
- Hermes image generation configured to `fal-ai/nano-banana-pro`.
- Optional: Playwright browser engines for browser tests.

## Install dependencies and build

From the repository root:

```bash
npm ci
npm run check
npm run build
```

The build creates `dist/`. The production Python server serves that directory; do not point a
separate static server at it in live mode because the browser requires same-origin gallery and
generation routes.

## LAN access boundary

The deployed application has no login. The unit binds to aella's LAN address
`192.168.2.13`, not `0.0.0.0`, so it does not listen on loopback or unrelated host interfaces.
Provider credentials stay server-side and never enter the JavaScript bundle. Because any LAN user
can spend hosted image-generation credits, do not forward port `8083` or expose it publicly.

## Production command

The service command is equivalent to:

```bash
~/.hermes/hermes-agent/venv/bin/python image_studio_server.py \
  --host 192.168.2.13 \
  --port 8083 \
  --static-root ./dist \
  --gallery-root ~/.local/share/image-studio/gallery \
  --hermes-python ~/.hermes/hermes-agent/venv/bin/python \
  --hermes-root ~/.hermes/hermes-agent \
  --runner ./image_tool_runner.py
```

Startup fails closed when the static build, runner, or Hermes Python is missing, the image tool is
not registered, or the active model is not exactly `fal-ai/nano-banana-pro`.

## systemd user deployment

The aella deployment is installed as:

```text
~/.config/systemd/user/image-studio.service
```

It binds `192.168.2.13:8083`, restarts on failure, preserves the Hermes virtualenv executable, and
writes only to the configured gallery and Hermes state paths. Manage it with:

```bash
systemctl --user daemon-reload
systemctl --user enable --now image-studio.service
systemctl --user status image-studio.service
```

## Verify deployment

The health route should identify the pinned model:

```bash
curl http://192.168.2.13:8083/health
```

The workspace, history, and generation routes require no authorization header:

```bash
curl -o /dev/null -w '%{http_code}\n' http://192.168.2.13:8083/
curl -o /dev/null -w '%{http_code}\n' http://192.168.2.13:8083/gallery/index.json
```

Both expected status codes are `200`. Generated sessions should appear below
`~/.local/share/image-studio/gallery/` as image/JSON pairs and remain after a service restart.

## Logs and troubleshooting

The service writes everything to stderr, which systemd captures in the user journal. Request
lines show the method, path, and status; failed requests also write a structured error line:

```bash
journalctl --user -u image-studio.service -n 100 --no-pager          # recent activity
journalctl --user -u image-studio.service --since today --no-pager   # today's activity
journalctl --user -u image-studio.service --grep 'failed:'          # only errors
```

Error lines look like `[image-studio] POST /api/generate failed: RuntimeError: <detail>` and
include the exception type plus the exact message the browser saw, so a reported
`Could not generate images: ...` failure can be traced without a paid retry.

## Mock preview

For frontend work without paid generation:

```bash
./run_web_server.sh
```

Open the printed URL with `?adapter=mock`. This path is static, unauthenticated, deterministic, and
does not exercise the production server.
