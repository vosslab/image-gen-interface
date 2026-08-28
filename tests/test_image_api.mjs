import assert from "node:assert/strict";
import test from "node:test";

import {
  composePrompt,
  deriveAutomaticSession,
  deriveSessionName,
  pairDirectoryEntries,
  parseSidecar,
  validateGenerationRequest,
} from "../src/image_api.ts";
import { MOCK_FAILURE_TRIGGER, MockImageApi } from "../src/mock_image_api.ts";

function makeRequest(overrides = {}) {
  return {
    sessionName: "2026-08-03_dragon-art",
    prompt: "A dragon riding a bike",
    negativePrompt: "blurry text",
    aspectRatio: "1:1",
    resolution: "1K",
    outputCount: 1,
    preset: "balanced",
    reference: undefined,
    ...overrides,
  };
}

test("derives an ASCII session folder name", () => {
  const sessionName = deriveSessionName(" Dragon Art: Cafe ", new Date(2026, 7, 3));
  assert.equal(sessionName, "2026-08-03_dragon-art-cafe");
  assert.throws(() => deriveSessionName("!!!", new Date(2026, 7, 3)), /letters or numbers/);
});

test("derives a clean automatic session from the first prompt", () => {
  const session = deriveAutomaticSession(
    "A tiny dragon riding a skateboard through a neon city",
    new Date(2026, 7, 3, 14, 5, 9),
  );
  assert.deepEqual(session, {
    name: "2026-08-03_a-tiny-dragon-riding-a-skateboard-at-140509",
    displayName: "a tiny dragon riding a skateboard",
    createdAt: "2026-08-03",
  });
  assert.equal(
    deriveAutomaticSession("空を飛ぶ猫", new Date(2026, 7, 3, 14, 5, 9)).displayName,
    "image session",
  );
});

test("composes the prompt with preset and optional negative instruction", () => {
  const withNegative = composePrompt(makeRequest());
  assert.match(withNegative, /^Create: A dragon riding a bike/m);
  assert.match(withNegative, /^Approach: Use a clear, appealing composition/m);
  assert.match(withNegative, /^Avoid including: blurry text/m);

  const withoutNegative = composePrompt(makeRequest({ negativePrompt: "  " }));
  assert.doesNotMatch(withoutNegative, /Avoid including:/);
});

test("validates supported output counts", () => {
  assert.doesNotThrow(() => validateGenerationRequest(makeRequest({ outputCount: 4 })));
  assert.throws(
    () => validateGenerationRequest(makeRequest({ outputCount: 0 })),
    /between 1 and 4/,
  );
  assert.throws(
    () => validateGenerationRequest(makeRequest({ outputCount: 5 })),
    /between 1 and 4/,
  );
});

test("parses complete sidecars and declines malformed sidecars", () => {
  const sidecar = {
    prompt: "A friendly robot",
    negativePrompt: "weapons",
    settings: {
      aspectRatio: "16:9",
      resolution: "1K",
      outputCount: 2,
      preset: "creative",
    },
    createdAt: "2026-08-03T12:00:00.000Z",
    backendId: "nano-banana",
    sourceImageUrl: "/gallery/reference.png",
  };
  const parsed = parseSidecar(sidecar);
  assert.deepEqual(parsed, sidecar);
  assert.equal(
    parseSidecar({ ...sidecar, settings: { ...sidecar.settings, outputCount: 7 } }),
    undefined,
  );
  assert.equal(parseSidecar(null), undefined);
});

test("normalizes null optional sidecar metadata", () => {
  const parsed = parseSidecar({
    prompt: "A friendly robot",
    negativePrompt: null,
    settings: {
      aspectRatio: "1:1",
      resolution: "1K",
      outputCount: 1,
      preset: "balanced",
    },
    createdAt: "2026-08-03T12:00:00.000Z",
    backendId: null,
    sourceImageUrl: null,
  });
  assert.deepEqual(parsed, {
    prompt: "A friendly robot",
    negativePrompt: undefined,
    settings: {
      aspectRatio: "1:1",
      resolution: "1K",
      outputCount: 1,
      preset: "balanced",
    },
    createdAt: "2026-08-03T12:00:00.000Z",
    backendId: undefined,
    sourceImageUrl: undefined,
  });
});

test("parses legacy sidecars with non-generatable ratios and 2K resolution", () => {
  const legacy = {
    prompt: "A friendly robot",
    negativePrompt: null,
    settings: {
      aspectRatio: "3:4",
      resolution: "2K",
      size: 512,
      outputCount: 1,
      preset: "balanced",
    },
    createdAt: "2026-08-03T12:00:00.000Z",
    backendId: "nano-banana",
    sourceImageUrl: null,
  };
  assert.deepEqual(parseSidecar(legacy), {
    prompt: "A friendly robot",
    negativePrompt: undefined,
    settings: { aspectRatio: "3:4", resolution: "2K", outputCount: 1, preset: "balanced" },
    createdAt: "2026-08-03T12:00:00.000Z",
    backendId: "nano-banana",
    sourceImageUrl: undefined,
  });
});

test("pairs images with matching optional JSON sidecars", () => {
  const pairs = pairDirectoryEntries(["002.webp", "001.png", "001.json", "notes.txt"]);
  assert.deepEqual(pairs, [
    { imageName: "001.png", sidecarName: "001.json" },
    { imageName: "002.webp", sidecarName: undefined },
  ]);
});

test("mock adapter lists seeded sessions and generates deterministic image records", async () => {
  const adapter = new MockImageApi(0);
  const sessions = await adapter.listSessions();
  assert.deepEqual(
    sessions.map((session) => session.name),
    ["2026-07-28_lab-safety-icons", "2026-07-21_space-cats"],
  );

  const generated = await adapter.generate(makeRequest({ outputCount: 2 }));
  assert.equal(generated.length, 2);
  assert.match(generated[0].imageUrl, /^data:image\/svg\+xml/);
  assert.equal(generated[0].settings.outputCount, 2);

  const stored = await adapter.listImages("2026-08-03_dragon-art");
  assert.equal(stored.length, 2);
  assert.equal(stored[0].prompt, "A dragon riding a bike");
});

test("mock adapter exposes one deterministic failure trigger", async () => {
  const adapter = new MockImageApi(0);
  const request = makeRequest({ prompt: `please cause a ${MOCK_FAILURE_TRIGGER}` });
  await assert.rejects(adapter.generate(request), /Mock generator failed/);
});
