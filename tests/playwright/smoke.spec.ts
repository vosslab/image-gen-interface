/*
 * Selector contract:
 * - src/index.html provides the secondary Sessions and gallery landmarks.
 * - src/prompt_form.ts provides the primary Prompt and Generate image controls.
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
  const createHeading = page.getByRole("heading", { name: "Create an image" });
  const sessionsHeading = page.getByRole("heading", { name: "Sessions", exact: true });
  await expect(createHeading).toBeVisible();
  await expect(sessionsHeading).toBeVisible();
  const createBox = await createHeading.boundingBox();
  const sessionsBox = await sessionsHeading.boundingBox();
  expect(createBox?.y).toBeLessThan(sessionsBox?.y ?? 0);
  await expect(page.getByRole("textbox", { name: "Prompt" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Generate image" })).toBeVisible();
  await page.getByText("Image settings", { exact: true }).click();
  await expect(page.getByLabel("Aspect ratio")).toHaveValue("1:1");
  await expect(page.getByRole("heading", { name: "Your gallery" })).toBeVisible();
  await expect(page.getByText("Your first image will appear here.")).toBeVisible();
  await expect(
    page.getByText("Write a prompt and generate; a session will start automatically."),
  ).toBeVisible();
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

  await expect(page.getByRole("heading", { name: "Sessions", exact: true })).toBeVisible();
  await expect(page.getByText("No past sessions yet.")).toBeVisible();
  expect(sessionIndexRequested).toBe(true);
});
