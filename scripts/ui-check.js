/* Loads dist/chrome in real Chromium and refreshes the README screenshots. */
const { chromium } = require("playwright-core");
const path = require("path");
const fs = require("fs");

(async () => {
  const root = path.join(__dirname, "..");
  const ext = path.join(root, "dist", "chrome");
  const userDataDir = path.join(root, ".ui-profile");
  fs.rmSync(userDataDir, { recursive: true, force: true });
  const context = await chromium.launchPersistentContext(userDataDir, {
    headless: true,
    channel: "chromium",
    args: [
      `--disable-extensions-except=${ext}`,
      `--load-extension=${ext}`,
      "--no-first-run",
      "--no-default-browser-check"
    ],
    viewport: { width: 1440, height: 1000 }
  });
  let sw = context.serviceWorkers()[0];
  if (!sw) sw = await context.waitForEvent("serviceworker", { timeout: 15000 });
  const id = new URL(sw.url()).host;
  console.log("extension id:", id);
  const outDir = path.join(root, "docs", "screenshots");
  fs.mkdirSync(outDir, { recursive: true });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
  await page.goto(`chrome-extension://${id}/options/options.html`, { waitUntil: "load" });
  await page.waitForTimeout(500);

  // Seed representative local statistics so the README dashboard screenshot
  // shows the layout with real numbers instead of an empty fresh profile.
  await page.evaluate(async () => {
    const now = Date.now();
    await new Promise((resolve) => chrome.storage.local.set({
      ycf_stats: {
        scanned: 128, allowed: 74, blocked: 54, replaced: 31, uncertain: 6, unknown: 0,
        blockedByCountry: { IN: 52, PK: 2 },
        blockedByLanguage: { hi: 35, ta: 11, bn: 6, ur: 2 },
        since: now, updatedAt: now
      }
    }, resolve));
  });
  await page.reload({ waitUntil: "load" });
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(outDir, "dashboard.png"), fullPage: true });

  for (const [tab, file] of [
    ["countries", "countries.png"],
    ["filtering", "filtering.png"],
    ["recommendations", "recommendations.png"],
    ["review", "review.png"],
    ["advanced", "advanced.png"]
  ]) {
    await page.click(`.nav-btn[data-tab="${tab}"]`);
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(outDir, file), fullPage: true });
  }

  const popup = await context.newPage();
  await popup.setViewportSize({ width: 372, height: 760 });
  popup.on("pageerror", (e) => errors.push("popup pageerror: " + e.message));
  popup.on("console", (m) => { if (m.type() === "error") errors.push("popup console: " + m.text()); });
  await popup.goto(`chrome-extension://${id}/popup/popup.html`, { waitUntil: "load" });
  await popup.waitForTimeout(700);
  await popup.screenshot({ path: path.join(outDir, "popup.png"), fullPage: true });
  console.log("errors:", errors.length ? errors : "none");
  await context.close();
})().catch((error) => { console.error(error); process.exit(1); });
