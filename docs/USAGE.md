# Usage

Image Studio is a teenager-friendly LAN image playground with prompt controls and a gallery, built
around filesystem-backed sessions that a same-origin service supplies. The built UI defaults to the
same-origin live adapter, which is not yet verified against a running service; `?adapter=mock`
selects the deterministic local playground instead.

## Start the app

Serve the built site from the repository root:

```bash
./run_web_server.sh
```

The script builds `dist/` and prints the local address. To use the mock without a backend, open
that printed address with `?adapter=mock`. To choose a predictable port first:

```bash
PORT=8123 ./run_web_server.sh
```

The mock has seeded sessions and produces deterministic gallery records. It is the supported
local UI/demo mode and does not make a paid request.

## Generate and browse

- Enter a prompt, optional negative prompt, and a session name.
- Choose one of five display ratios, `1K`, `2K`, or `4K`, one to four outputs, and a preset.
- Add a local reference image or reuse an existing gallery image as a reference.
- Select a past session to reopen its gallery. Use a card's reuse action to put its prompt back
  into the composer, or open the image in the lightbox.
- If generation fails, the composer keeps its input and exposes recovery feedback. In mock mode,
  its documented simulated failure flow is safe to use.

The external service receives the three Hermes shapes below. The frontend keeps five choices so
the teenager can choose a familiar framing while Hermes handles its native model mapping.

| UI ratio | `shape` field |
| --- | --- |
| `1:1` | `square` |
| `3:4`, `9:16` | `portrait` |
| `4:3`, `16:9` | `landscape` |

## Live adapter contract

In normal mode the frontend uses `HttpImageApi` and sends no authorization header, provider URL,
or credential. Its same-origin service must implement the following normalized contract.

| Request | Required response |
| --- | --- |
| `GET /gallery/index.json` | `{ "entries": ["YYYY-MM-DD_ascii-slug", ...] }` |
| `GET /gallery/<session>/index.json` | `{ "entries": ["image.png", "image.json", ...] }` |
| `GET /gallery/<session>/<image>.json` | Optional: a `200` sidecar object when the file exists |
| `POST /api/generate` | `{ "images": [ImageRecord, ...] }` after images are saved |

Session names must match `YYYY-MM-DD_ascii-slug`. Each session index lists filenames only.
Image filenames may be `.png`, `.jpg`, `.jpeg`, or `.webp`; a same-basename `.json` is its
optional sidecar. The UI lists images even when a sidecar is missing.

`POST /api/generate` is `multipart/form-data` with these text fields:

| Field | Value |
| --- | --- |
| `sessionName` | Session folder name |
| `prompt` | Original prompt text |
| `negativePrompt` | Original negative prompt text, possibly empty |
| `composedPrompt` | Prompt plus the selected preset instruction |
| `shape` | `square`, `portrait`, or `landscape` |
| `resolution` | `1K`, `2K`, or `4K` |
| `outputCount` | `1` through `4`, serialized as text |
| `preset` | `creative`, `balanced`, or `precise` |

For a local upload, add the file as `referenceFile`. For an existing gallery card, send its URL
as `referenceImageUrl`. Send at most one of those reference fields. The proxy converts and stores
`referenceFile` as a `data:image/...` URL or a server-accessible HTTP/local path that Hermes
supports, then passes that value through Hermes `image_url` or `reference_image_urls`; it must not
forward the browser multipart upload directly to the Hermes API. The backend maps this normalized
request to Hermes without proxying browser credentials or exposing its upstream URL.

Every `ImageRecord` in the POST response has non-empty `imageUrl` and `createdAt`. It may also
include `sidecarUrl`, `prompt`, `negativePrompt`, `settings`, `backendId`, and `sourceImageUrl`.
When present, `settings` is `{ "aspectRatio", "resolution", "outputCount", "preset" }` using
the UI values above. The sidecar uses `prompt`, `createdAt`, and `settings` as required fields;
`negativePrompt`, `backendId`, and `sourceImageUrl` are optional. Persist the copied image and
sidecar before returning: Hermes provider URLs are temporary and are not durable gallery URLs.

## Live walkthrough

After the external proxy and persistence layer are running on the same computer, execute the
paid browser check through the single Playwright front door:

```bash
./run_playwright_tests.sh --live --base-url http://127.0.0.1:PORT
```

The `--live` mode accepts only a loopback URL. It uses the default live adapter and makes three
browser generation submissions; the third asks for two outputs, for four requested images total.
Provider operations and billing depend on the external adapter and selected model. Do not run it
before the backend can save images, sidecars, and indexes.

## Known gaps

- TODO: The user's Nous integration agent must validate the actual Hermes tool response and map
  it to this normalized contract without inventing an unverified provider response shape.
- TODO: Capture live evidence for reference-image editing with the selected
  `fal-ai/nano-banana-pro` configuration.
