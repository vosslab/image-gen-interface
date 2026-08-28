import assert from "node:assert/strict";
import test from "node:test";

import { buildGenerationRequest } from "../src/prompt_form.ts";

const completeValues = {
  prompt: "A skateboard-riding dragon",
  negativePrompt: "blurry text",
  aspectRatio: "16:9",
  outputCount: "3",
  preset: "creative",
};

test("buildGenerationRequest makes a validated request from form values", () => {
  const request = buildGenerationRequest("2026-08-03_dragon-art", completeValues, undefined);
  assert.deepEqual(request, {
    sessionName: "2026-08-03_dragon-art",
    prompt: "A skateboard-riding dragon",
    negativePrompt: "blurry text",
    aspectRatio: "16:9",
    resolution: "1K",
    outputCount: 3,
    preset: "creative",
    reference: undefined,
  });
});

test("buildGenerationRequest starts a session automatically and guides missing prompts", () => {
  const automaticRequest = buildGenerationRequest(undefined, completeValues, undefined);
  assert.equal(typeof automaticRequest, "object");
  assert.match(
    automaticRequest.sessionName,
    /^\d{4}-\d{2}-\d{2}_a-skateboard-riding-dragon-at-\d{6}$/,
  );
  assert.match(
    buildGenerationRequest("2026-08-03_dragon-art", { ...completeValues, prompt: "  " }, undefined),
    /Prompt box/,
  );
});

test("buildGenerationRequest rejects unsupported settings through the shared contract", () => {
  assert.match(
    buildGenerationRequest(
      "2026-08-03_dragon-art",
      { ...completeValues, outputCount: "5" },
      undefined,
    ),
    /between 1 and 4/,
  );
  assert.match(
    buildGenerationRequest(
      "2026-08-03_dragon-art",
      { ...completeValues, aspectRatio: "2:3" },
      undefined,
    ),
    /listed image shapes/,
  );
  assert.match(
    buildGenerationRequest(
      "2026-08-03_dragon-art",
      { ...completeValues, aspectRatio: "3:4" },
      undefined,
    ),
    /listed image shapes/,
  );
  assert.match(
    buildGenerationRequest(
      "2026-08-03_dragon-art",
      { ...completeValues, preset: "wild" },
      undefined,
    ),
    /Creative, Balanced, or Precise/,
  );
});
