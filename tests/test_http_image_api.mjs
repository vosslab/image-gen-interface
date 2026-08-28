import assert from "node:assert/strict";
import test from "node:test";

import {
  GENERATE_URL,
  GALLERY_INDEX_URL,
  HttpImageApi,
  createGenerationFormData,
  mapAspectRatioToHermesShape,
} from "../src/http_image_api.ts";
import { composePrompt } from "../src/image_api.ts";

function makeRequest(overrides = {}) {
  return {
    sessionName: "2026-08-03_dragon-art",
    prompt: "A dragon riding a bike",
    negativePrompt: "blurry text",
    aspectRatio: "1:1",
    resolution: "1K",
    outputCount: 2,
    preset: "balanced",
    reference: undefined,
    ...overrides,
  };
}

function savedImage(overrides = {}) {
  return {
    imageUrl: "/gallery/2026-08-03_dragon-art/001.png",
    sidecarUrl: "/gallery/2026-08-03_dragon-art/001.json",
    prompt: "A dragon riding a bike",
    negativePrompt: "blurry text",
    settings: {
      aspectRatio: "1:1",
      resolution: "1K",
      outputCount: 2,
      preset: "balanced",
    },
    createdAt: "2026-08-03T12:00:00.000Z",
    backendId: "fal-ai/nano-banana-pro",
    sourceImageUrl: undefined,
    ...overrides,
  };
}

function jsonResponse(value, status = 200, statusText = "OK") {
  return new Response(JSON.stringify(value), {
    status,
    statusText,
    headers: { "content-type": "application/json" },
  });
}

test("maps every accepted aspect ratio to a Hermes image shape", () => {
  assert.equal(mapAspectRatioToHermesShape("1:1"), "square");
  assert.equal(mapAspectRatioToHermesShape("3:4"), "portrait");
  assert.equal(mapAspectRatioToHermesShape("9:16"), "portrait");
  assert.equal(mapAspectRatioToHermesShape("4:3"), "landscape");
  assert.equal(mapAspectRatioToHermesShape("16:9"), "landscape");
});

test("posts a normalized multipart request and returns saved image records", async () => {
  const calls = [];
  const adapter = new HttpImageApi({
    fetch: async function captureFetch(url, init) {
      calls.push({ url, init });
      return jsonResponse({ images: [savedImage()] });
    },
  });

  const images = await adapter.generate(makeRequest());

  assert.equal(images.length, 1);
  assert.equal(images[0].backendId, "fal-ai/nano-banana-pro");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, GENERATE_URL);
  assert.equal(calls[0].init.method, "POST");
  assert.ok(calls[0].init.body instanceof FormData);
  const formData = calls[0].init.body;
  assert.equal(formData.get("shape"), "square");
  assert.equal(formData.get("aspectRatio"), "1:1");
  assert.equal(formData.get("resolution"), "1K");
  assert.equal(formData.get("outputCount"), "2");
  // The adapter's job is to carry composePrompt's output, not to restate its wording.
  assert.equal(formData.get("composedPrompt"), composePrompt(makeRequest()));
});

test("normalizes null optional metadata from an empty negative prompt", async () => {
  const adapter = new HttpImageApi({
    fetch: async function emptyOptionalMetadataFetch() {
      return jsonResponse({
        images: [
          savedImage({
            sidecarUrl: null,
            prompt: null,
            negativePrompt: null,
            backendId: null,
            sourceImageUrl: null,
          }),
        ],
      });
    },
  });

  const [image] = await adapter.generate(makeRequest({ negativePrompt: "" }));

  assert.equal(image.sidecarUrl, undefined);
  assert.equal(image.prompt, undefined);
  assert.equal(image.negativePrompt, undefined);
  assert.equal(image.backendId, undefined);
  assert.equal(image.sourceImageUrl, undefined);
});

test("keeps local files and gallery images distinct in multipart reference fields", () => {
  const localFile = new File(["pixel data"], "reference.png", { type: "image/png" });
  const fileForm = createGenerationFormData(makeRequest({ reference: localFile }));
  assert.equal(fileForm.get("referenceFile").name, "reference.png");
  assert.equal(fileForm.get("referenceImageUrl"), null);

  const imageForm = createGenerationFormData(makeRequest({ reference: savedImage() }));
  assert.equal(imageForm.get("referenceImageUrl"), "/gallery/2026-08-03_dragon-art/001.png");
  assert.equal(imageForm.get("referenceFile"), null);
});

test("reads filesystem indexes, pairs sidecars, and safely encodes the session path", async () => {
  const calledUrls = [];
  const adapter = new HttpImageApi({
    fetch: async function galleryFetch(url) {
      calledUrls.push(url);
      if (url === GALLERY_INDEX_URL) {
        return jsonResponse({ entries: ["2026-08-01_past-art", "2026-08-03_dragon-art"] });
      }
      if (url === "/gallery/2026-08-03_dragon-art/index.json") {
        return jsonResponse({ entries: ["002.webp", "001.png", "001.json", "notes.txt"] });
      }
      if (url === "/gallery/2026-08-03_dragon-art/001.json") {
        return jsonResponse({
          prompt: "A dragon riding a bike",
          settings: {
            aspectRatio: "1:1",
            resolution: "2K",
            size: 512,
            outputCount: 1,
            preset: "balanced",
          },
          createdAt: "2026-08-03T12:00:00.000Z",
        });
      }
      throw new Error(`Unexpected URL: ${url}`);
    },
  });

  const sessions = await adapter.listSessions();
  const images = await adapter.listImages("2026-08-03_dragon-art");

  assert.deepEqual(
    sessions.map((session) => session.name),
    ["2026-08-03_dragon-art", "2026-08-01_past-art"],
  );
  assert.equal(images.length, 2);
  assert.equal(images[0].imageUrl, "/gallery/2026-08-03_dragon-art/001.png");
  assert.equal(images[0].prompt, "A dragon riding a bike");
  // Legacy sidecar: a pre-change 2K + size fixture must still parse so the
  // card keeps its metadata and actions.
  assert.deepEqual(images[0].settings, {
    aspectRatio: "1:1",
    resolution: "2K",
    outputCount: 1,
    preset: "balanced",
  });
  assert.equal(images[1].sidecarUrl, undefined);
  assert.ok(calledUrls.includes("/gallery/2026-08-03_dragon-art/index.json"));
});

test("rejects malformed backend JSON and includes HTTP status details", async () => {
  const malformedAdapter = new HttpImageApi({
    fetch: async function malformedFetch() {
      return jsonResponse({ images: [{ imageUrl: "/only-url.png" }] });
    },
  });
  await assert.rejects(
    malformedAdapter.generate(makeRequest()),
    /createdAt must be a non-empty string/,
  );

  const failedAdapter = new HttpImageApi({
    fetch: async function failedFetch() {
      return jsonResponse({ error: "Hermes tool unavailable" }, 503, "Service Unavailable");
    },
  });
  await assert.rejects(failedAdapter.listSessions(), /503.*Hermes tool unavailable/);

  const badIndexAdapter = new HttpImageApi({
    fetch: async function badIndexFetch() {
      return jsonResponse({ folders: [] });
    },
  });
  await assert.rejects(badIndexAdapter.listSessions(), /entries string array/);
});
