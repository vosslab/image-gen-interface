import assert from "node:assert/strict";
import test from "node:test";

import {
  deriveImageDimensions,
  hasUsableMetadata,
  sortRecordsNewestFirst,
} from "../src/gallery.ts";

function makeRecord(overrides = {}) {
  return {
    imageUrl: "/gallery/example.png",
    sidecarUrl: "/gallery/example.json",
    prompt: "A friendly dragon",
    negativePrompt: undefined,
    settings: {
      aspectRatio: "1:1",
      resolution: "1K",
      outputCount: 1,
      preset: "balanced",
    },
    createdAt: "2026-08-03T12:00:00.000Z",
    backendId: "mock",
    sourceImageUrl: undefined,
    ...overrides,
  };
}

test("sorts records newest first and retains source order for matching timestamps", () => {
  const firstMatching = makeRecord({ imageUrl: "/first.png" });
  const newer = makeRecord({ imageUrl: "/newer.png", createdAt: "2026-08-04T12:00:00.000Z" });
  const secondMatching = makeRecord({ imageUrl: "/second.png" });
  const sorted = sortRecordsNewestFirst([firstMatching, newer, secondMatching]);
  assert.deepEqual(
    sorted.map((record) => record.imageUrl),
    ["/newer.png", "/first.png", "/second.png"],
  );
});

test("derives PhotoSwipe dimensions from aspect ratio and resolution", () => {
  const wide = makeRecord({
    settings: { ...makeRecord().settings, aspectRatio: "16:9", resolution: "2K" },
  });
  const tall = makeRecord({ settings: { ...makeRecord().settings, aspectRatio: "3:4" } });
  assert.deepEqual(deriveImageDimensions(wide), { width: 2048, height: 1152 });
  assert.deepEqual(deriveImageDimensions(tall), { width: 768, height: 1024 });
  assert.deepEqual(deriveImageDimensions(makeRecord({ settings: undefined })), {
    width: 1024,
    height: 1024,
  });
});

test("requires prompt and settings before metadata actions are enabled", () => {
  assert.equal(hasUsableMetadata(makeRecord()), true);
  assert.equal(hasUsableMetadata(makeRecord({ prompt: undefined })), false);
  assert.equal(hasUsableMetadata(makeRecord({ settings: undefined })), false);
});
