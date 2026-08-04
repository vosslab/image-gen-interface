/*
 * Live selector contract:
 * - src/index.html:29 provides Session name and line 38 Start session.
 * - src/prompt_form.ts:278-289 provides Prompt, settings, and Generate image.
 * - src/gallery.ts:140-180 provides Download and Use as reference actions.
 * - src/session_bar.ts:162 provides Open past session <name> controls.
 *
 * Submission contract: this walkthrough sends three browser generation
 * submissions requesting four images total: one text prompt, one
 * gallery-reference edit, and one two-image request. Provider billing depends
 * on the configured backend and model.
 */
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";

import { chromium } from "playwright";

import { REPO_ROOT } from "../repo_root.mjs";

const GENERATION_SUBMISSIONS = 3;
const MULTI_OUTPUT_COUNT = "2";
const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

function usage() {
  const message = `Usage: node tests/playwright/e2e/live_image_studio.mjs --base-url URL

Runs the live Image Studio walkthrough against URL. This uses the default live
adapter and requires an already-running localhost service. It makes ${GENERATION_SUBMISSIONS} browser generation submissions requesting 4 images total. Provider billing depends on the backend and model. It never accepts or stores credentials.`;
  return message;
}

function parseBaseUrl(argumentsList) {
  if (argumentsList.length === 1 && argumentsList[0] === "--help") {
    console.log(usage());
    process.exit(0);
  }
  if (argumentsList.length !== 2 || argumentsList[0] !== "--base-url") {
    throw new Error(usage());
  }

  const baseUrl = new URL(argumentsList[1]);
  if (baseUrl.protocol !== "http:" && baseUrl.protocol !== "https:") {
    throw new Error("--base-url must use http or https.");
  }
  if (baseUrl.username.length > 0 || baseUrl.password.length > 0) {
    throw new Error("--base-url must not include a username or password.");
  }
  if (!LOOPBACK_HOSTNAMES.has(baseUrl.hostname.toLowerCase())) {
    throw new Error("--base-url must target localhost, 127.0.0.1, or [::1].");
  }
  baseUrl.search = "";
  baseUrl.hash = "";
  return baseUrl;
}

function sessionNames(date) {
  const timestamp = date.toISOString().replace(/[:.]/g, "-");
  const displayName = `Live Nano Banana ${timestamp}`;
  const slug = displayName
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  const year = String(date.getFullYear()).padStart(4, "0");
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const folderName = `${year}-${month}-${day}_${slug}`;
  const reopenedDisplayName = folderName.slice(11).replace(/-/g, " ");
  return { displayName, reopenedDisplayName };
}

async function generateAndWait(page, expectedCardCount) {
  await page.getByRole("button", { name: "Generate image" }).click();
  await page.waitForFunction(
    (count) => document.querySelectorAll(".gallery-card").length === count,
    expectedCardCount,
  );
  const actualCardCount = await page.locator(".gallery-card").count();
  if (actualCardCount !== expectedCardCount) {
    throw new Error(`Expected ${expectedCardCount} gallery cards, received ${actualCardCount}.`);
  }
}

async function main() {
  const baseUrl = parseBaseUrl(process.argv.slice(2));
  const names = sessionNames(new Date());
  const artifactDirectory = resolve(REPO_ROOT, "test-results", "live_image_studio");
  await mkdir(artifactDirectory, { recursive: true });

  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  const generationRequests = [];
  page.on("pageerror", (error) => pageErrors.push(error));
  page.on("console", (message) => {
    if (message.type() === "error") {
      consoleErrors.push(message.text());
    }
  });
  page.on("request", (request) => {
    const requestUrl = new URL(request.url());
    if (request.method() === "POST" && requestUrl.pathname.endsWith("/api/generate")) {
      generationRequests.push(requestUrl.href);
    }
  });

  try {
    await page.goto(baseUrl.href, { waitUntil: "domcontentloaded" });
    await page.getByLabel("Session name").fill(names.displayName);
    await page.getByRole("button", { name: "Start session" }).click();
    await page
      .getByRole("heading", { name: `Current session: ${names.displayName}` })
      .waitFor({ state: "visible" });

    await page.getByLabel("Prompt").fill("A bright tiny robot exploring a mossy forest");
    await generateAndWait(page, 1);

    const firstCard = page.locator(".gallery-card").first();
    await firstCard.getByRole("button", { name: "Use as reference" }).click();
    await page.getByText("Using gallery reference:").waitFor({ state: "visible" });
    await page.getByLabel("Prompt").fill("Turn the tiny robot into a hand-painted storybook scene");
    await generateAndWait(page, 2);

    await page.getByText("Image settings", { exact: true }).click();
    await page.getByLabel("How many images").selectOption(MULTI_OUTPUT_COUNT);
    await page.getByLabel("Prompt").fill("A spectacular rainbow skate park floating over Chicago");
    await generateAndWait(page, 4);

    const downloadLink = page
      .locator(".gallery-card")
      .first()
      .getByRole("link", { name: "Download" });
    await downloadLink.waitFor({ state: "visible" });
    const downloadPromise = page.waitForEvent("download");
    await downloadLink.click();
    const download = await downloadPromise;
    if (download.suggestedFilename().trim().length === 0) {
      throw new Error("The first generated image did not provide a downloadable filename.");
    }
    if (generationRequests.length !== GENERATION_SUBMISSIONS) {
      throw new Error(
        `Expected exactly ${GENERATION_SUBMISSIONS} browser generation submissions, received ${generationRequests.length}.`,
      );
    }
    await page.screenshot({
      path: resolve(artifactDirectory, "01_live_results.png"),
      fullPage: true,
    });

    await page.reload({ waitUntil: "domcontentloaded" });
    await page
      .getByRole("button", { name: `Open past session ${names.reopenedDisplayName}` })
      .waitFor({ state: "visible" });
    await page
      .getByRole("button", { name: `Open past session ${names.reopenedDisplayName}` })
      .click();
    await page
      .getByRole("heading", { name: `Current session: ${names.reopenedDisplayName}` })
      .waitFor({ state: "visible" });
    await page.waitForFunction(() => document.querySelectorAll(".gallery-card").length === 4);
    const reopenedCardCount = await page.locator(".gallery-card").count();
    if (reopenedCardCount !== 4) {
      throw new Error(`Expected 4 gallery cards after reopening, received ${reopenedCardCount}.`);
    }
    await page.screenshot({
      path: resolve(artifactDirectory, "02_live_session_reopened.png"),
      fullPage: true,
    });

    if (pageErrors.length > 0) {
      throw new Error(`Browser page errors: ${pageErrors.map(String).join(" | ")}`);
    }
    if (consoleErrors.length > 0) {
      throw new Error(`Browser console errors: ${consoleErrors.join(" | ")}`);
    }
    console.log(
      `PASS: live walkthrough completed with ${GENERATION_SUBMISSIONS} browser generation submissions requesting 4 images total for ${names.displayName}. Provider billing depends on the backend and model.`,
    );
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`FAIL: live walkthrough failed. ${message}`);
  process.exitCode = 1;
});
