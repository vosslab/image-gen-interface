/*
 * Selector contract:
 * - src/index.html provides the session history landmark.
 * - src/prompt_form.ts provides the Prompt textbox and Generate image button.
 * - src/gallery.ts:125 provides Open image full size; lines 140-180 provide gallery actions.
 * - src/session_bar.ts:162 provides Open past session <name> buttons.
 */
import { expect, test, type Page } from "@playwright/test";

function captureConsoleErrors(page: Page): string[] {
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") {
      consoleErrors.push(message.text());
    }
  });
  return consoleErrors;
}

test("journey: generate two images and inspect one full size", async ({ page }, testInfo) => {
  const pageErrors: Error[] = [];
  const consoleErrors = captureConsoleErrors(page);
  page.on("pageerror", (error) => pageErrors.push(error));

  await page.goto("/?adapter=mock");
  await expect(page.getByRole("button", { name: "Start session" })).toHaveCount(0);
  await page.getByLabel("Prompt").fill("A tiny dragon riding a skateboard through a neon city");
  await page.getByText("Image settings", { exact: true }).click();
  await page.getByLabel("Outputs").selectOption("2");
  await page.getByRole("button", { name: "Generate image" }).click();
  await expect(page.locator(".gallery-card")).toHaveCount(2);
  await expect(page.locator("#session-state")).toContainText("Current session:");
  await expect(
    page.getByRole("button", { name: /Open past session a tiny dragon riding/ }),
  ).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("01_two_images.png"), fullPage: true });

  await page.getByRole("button", { name: "Copy prompt" }).first().click();
  await expect(page.locator(".gallery-feedback")).toContainText("Prompt copied.");

  await page.getByRole("link", { name: "Open image full size" }).first().click();
  await expect(page.locator(".pswp")).toBeVisible();
  const activePhotoSwipeImage = page.locator(
    '.pswp__item[aria-hidden="false"] img.pswp__img:not(.pswp__img--placeholder)',
  );
  await expect(activePhotoSwipeImage).toBeVisible();
  await expect
    .poll(() =>
      activePhotoSwipeImage.evaluate((image) => {
        return image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0;
      }),
    )
    .toBe(true);
  await page.screenshot({ path: testInfo.outputPath("02_lightbox.png"), fullPage: true });
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.locator(".pswp")).toBeHidden();
  expect(pageErrors).toHaveLength(0);
  expect(consoleErrors).toHaveLength(0);
});

test("journey: copy prompt falls back when the clipboard API is blocked", async ({
  page,
}, testInfo) => {
  const pageErrors: Error[] = [];
  const consoleErrors = captureConsoleErrors(page);
  page.on("pageerror", (error) => pageErrors.push(error));

  await page.goto("/?adapter=mock");
  await page.getByLabel("Prompt").fill("A tiny dragon riding a skateboard through a neon city");
  await page.getByRole("button", { name: "Generate image" }).click();
  await expect(page.locator(".gallery-card")).toHaveCount(1);

  // Simulate the plain-HTTP origin case where the Clipboard API rejects.
  await page.evaluate((): void => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: () => Promise.reject(new DOMException("denied", "NotAllowedError")) },
    });
    document.execCommand = (): boolean => false;
  });
  await page.getByRole("button", { name: "Copy prompt" }).first().click();
  await expect(page.locator(".gallery-feedback")).toContainText(
    "Your browser did not allow copying. Use Reuse prompt to place it in the prompt box.",
  );

  await page.getByRole("button", { name: "Reuse prompt" }).first().click();
  await expect(page.getByLabel("Prompt")).toHaveValue(/A tiny dragon riding a skateboard/);
  await page.screenshot({ path: testInfo.outputPath("04_copy_fallback.png"), fullPage: true });
  expect(pageErrors).toHaveLength(0);
  expect(consoleErrors).toHaveLength(0);
});

test("journey: reopen a seed session, reuse its prompt, and choose a reference", async ({
  page,
}, testInfo) => {
  const pageErrors: Error[] = [];
  const consoleErrors = captureConsoleErrors(page);
  page.on("pageerror", (error) => pageErrors.push(error));

  await page.goto("/?adapter=mock");
  await page.getByRole("button", { name: "Open past session Lab safety icons" }).click();
  await expect(page.locator("#session-state")).toContainText(
    "Lab safety icons is open with 2 images.",
  );
  await expect(page.locator(".gallery-card")).toHaveCount(2);

  await page.getByRole("button", { name: "Reuse prompt" }).first().click();
  await expect(page.getByLabel("Prompt")).toHaveValue(/Put on safety goggles/);
  await page.getByRole("button", { name: "Use as reference" }).first().click();
  await expect(page.locator("#reference-summary")).toContainText("Using gallery reference:");
  await page.screenshot({ path: testInfo.outputPath("03_reused_reference.png"), fullPage: true });
  expect(pageErrors).toHaveLength(0);
  expect(consoleErrors).toHaveLength(0);
});

test("journey: a mock error preserves the prompt and the next try recovers", async ({
  page,
}, testInfo) => {
  const pageErrors: Error[] = [];
  const consoleErrors = captureConsoleErrors(page);
  page.on("pageerror", (error) => pageErrors.push(error));

  await page.goto("/?adapter=mock");
  const prompt = page.getByLabel("Prompt");
  await prompt.fill("mock failure spaceship");
  await page.getByRole("button", { name: "Generate image" }).click();
  await expect(page.getByRole("alert")).toContainText("Mock generator failed");
  await expect(prompt).toHaveValue("mock failure spaceship");
  await page.screenshot({ path: testInfo.outputPath("04_error_preserved.png"), fullPage: true });

  await prompt.fill("A friendly spaceship made of jellybeans");
  await page.getByRole("button", { name: "Generate image" }).click();
  await expect(page.locator(".gallery-card")).toHaveCount(1);
  await expect(page.locator("#generation-status")).toContainText(
    "Your image is ready in the gallery.",
  );
  expect(pageErrors).toHaveLength(0);
  expect(consoleErrors).toHaveLength(0);
});

test("responsive: every target width keeps the main controls visible and within the viewport", async ({
  browser,
}, testInfo) => {
  const viewports = [
    { width: 320, colorScheme: "dark" as const },
    { width: 480, colorScheme: "light" as const },
    { width: 768, colorScheme: "dark" as const },
    { width: 1920, colorScheme: "light" as const },
  ];

  for (const viewport of viewports) {
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: 720 },
      colorScheme: viewport.colorScheme,
    });
    const page = await context.newPage();
    const consoleErrors = captureConsoleErrors(page);
    await page.goto("/?adapter=mock");
    await expect(page.getByRole("heading", { name: "Sessions", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Generate image" })).toBeVisible();
    const hasHorizontalOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(hasHorizontalOverflow).toBe(false);
    await page.screenshot({
      path: testInfo.outputPath(`05_${viewport.colorScheme}_${viewport.width}.png`),
      fullPage: true,
    });
    expect(consoleErrors).toHaveLength(0);
    await context.close();
  }
});
