import assert from "node:assert/strict";
import test from "node:test";

import { sortSessionsNewestFirst } from "../src/session_bar.ts";

test("sorts session references newest first without changing the source array", () => {
  const sessions = [
    { name: "2026-07-21_space-cats", displayName: "Space cats", createdAt: "2026-07-21" },
    {
      name: "2026-07-28_lab-safety-icons",
      displayName: "Lab safety icons",
      createdAt: "2026-07-28",
    },
  ];

  const sorted = sortSessionsNewestFirst(sessions);

  assert.deepEqual(
    sorted.map((session) => session.name),
    ["2026-07-28_lab-safety-icons", "2026-07-21_space-cats"],
  );
  assert.deepEqual(
    sessions.map((session) => session.name),
    ["2026-07-21_space-cats", "2026-07-28_lab-safety-icons"],
  );
});
