/*
 * Selector contract:
 * - src/index.html:25 provides the session landmark heading.
 * - src/prompt_form.ts:278 provides the Prompt textbox label.
 * - src/prompt_form.ts:289 provides the Generate image button.
 * - src/index.html:49 provides the gallery landmark heading.
 */
import { expect, test } from "@playwright/test";

test("smoke: image studio opens with its three working areas", async ({ page }, testInfo) => {
  const pageErrors: Error[] = [];
  const consoleErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error));
  page.on("console", (message) => {
    if (message.type() === "error") {
      consoleErrors.push(message.text());
    }
  });

  await page.goto("/?adapter=mock");
  await expect(page.getByRole("heading", { name: "Start a session" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Prompt" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Generate image" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Your gallery" })).toBeVisible();
  await expect(page.getByText("Your first image will land here.")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("00_initial.png"), fullPage: true });
  expect(pageErrors).toHaveLength(0);
  expect(consoleErrors).toHaveLength(0);
});

test("live mode: the default app requests the same-origin session index", async ({ page }) => {
  let sessionIndexRequested = false;
  await page.route("**/gallery/index.json", async (route) => {
    sessionIndexRequested = true;
    await route.fulfill({ json: { entries: [] } });
  });

  await page.goto("/");

  await expect(page.getByRole("heading", { name: "Start a session" })).toBeVisible();
  await expect(page.getByText("No past sessions yet.")).toBeVisible();
  expect(sessionIndexRequested).toBe(true);
});
