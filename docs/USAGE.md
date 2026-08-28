# Usage

Image Studio is a compact LAN workspace for prompt-based generation and filesystem-backed image
sessions. The normal URL uses the open trusted-LAN same-origin service; `?adapter=mock` selects the
deterministic development adapter.

## Generate an image

1. Describe the subject, composition, setting, lighting, and style in **Prompt**.
2. Optionally add unwanted elements under **Avoid**.
3. Open **Image settings** to choose framing, output count, or a reference image.
4. Select **Generate image** or press `Ctrl+Enter`.

The first generation starts a filesystem session automatically, using a short prompt-derived name
and timestamp. Further generations stay in that session. Use **Past sessions** to load an existing
session and continue working in it; session setup is never a prerequisite for creating an image.

Generation always runs at Nano Banana Pro's fixed `1K` tier (the Hermes tool does not forward a
resolution override). The stored image is the provider's raw output, saved byte-for-byte with no
server-side scaling or cropping. Only the three ratios the pipeline can deliver unmodified are
offered, and each maps to exactly the Hermes shape sent to the model:

| UI ratio | Hermes shape |
| --- | --- |
| `1:1` | `square` |
| `9:16` | `portrait` |
| `16:9` | `landscape` |

Generation is serialized. A second request made while one is running receives `429`, which avoids
overlapping paid calls and sequence-number races.

## Work with the gallery

Each card provides four compact actions:

- **Download** saves the persistent same-origin image.
- **Copy prompt** copies its original prompt.
- **Reuse prompt** moves its prompt back into the composer.
- **Use as reference** selects the image for the next generation.

Select an image to open the full-size lightbox. A session can be reopened after the browser or
service restarts because the gallery is derived from persisted files rather than browser storage.

## Production access

The live service is `http://aella.local:8083` and requires no login. The unit listens only on
aella's LAN address, and the browser bundle contains no provider key, Hermes token, or editable
upstream endpoint. Anyone who can reach the LAN service can submit paid requests; do not expose it
outside the trusted network.

## Persistent storage

Production sessions are stored below:

```text
~/.local/share/image-studio/gallery/
  YYYY-MM-DD_prompt-slug-at-HHMMSS/
    001_prompt-stem.png
    001_prompt-stem.json
```

The server downloads the temporary provider result before returning to the browser. Each sidecar
records the original prompt, optional avoid text, UI settings, UTC creation time, pinned backend ID,
and whether a reference image was used.

## Same-origin HTTP contract

| Request | Response |
| --- | --- |
| `GET /health` | Status and pinned model |
| `GET /gallery/index.json` | Open session directory index |
| `GET /gallery/<session>/index.json` | Open image and sidecar filenames |
| `GET /gallery/<session>/<file>` | Open persistent image or JSON sidecar |
| `POST /api/generate` | Open persisted `ImageRecord` array |

`POST /api/generate` accepts bounded `multipart/form-data` fields:

| Field | Value |
| --- | --- |
| `sessionName` | `YYYY-MM-DD_ascii-slug` |
| `prompt` | Original prompt |
| `negativePrompt` | Optional avoid text |
| `composedPrompt` | Prompt plus selected treatment |
| `aspectRatio` | One of the three generatable ratios (`1:1`, `9:16`, `16:9`) |
| `shape` | `square`, `portrait`, or `landscape` |
| `resolution` | `1K` |
| `outputCount` | `1` through `4` |
| `preset` | `creative`, `balanced`, or `precise` (default `balanced`; the UI sends `balanced`) |

A local upload is sent as `referenceFile`; an existing card is sent as `referenceImageUrl`. The
server accepts at most one, validates type and size, and passes a server-local file path to the
Hermes `image_generate` tool.

## Mock mode

Start the static development server:

```bash
./run_web_server.sh
```

Append `?adapter=mock` to the printed URL. Mock mode has seeded sessions, deterministic generated
records, and a documented failure trigger. It never contacts Hermes or incurs provider usage.

## Service operations

```bash
systemctl --user status image-studio.service
journalctl --user -u image-studio.service
systemctl --user restart image-studio.service
```

The production server verifies at every startup that Hermes registers `image_generate` and selects
`fal-ai/nano-banana-pro`. A mismatched model stops the service instead of silently spending against
a different backend.
