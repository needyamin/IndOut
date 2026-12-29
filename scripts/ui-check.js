/* Loads dist/chrome in real Chrome and captures UI screenshots. */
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
  const outDir = path.join(root, "screenshots");
  fs.mkdirSync(outDir, { recursive: true });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
  await page.goto(`chrome-extension://${id}/options/options.html`, { waitUntil: "load" });
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(outDir, "options-dashboard.png"), fullPage: true });
  for (const tab of ["countries", "filtering", "recommendations", "review", "advanced"]) {
    await page.click(`.nav-btn[data-tab="${tab}"]`);
    await page.waitForTimeout(250);
    await page.screenshot({ path: path.join(outDir, `options-${tab}.png`), fullPage: true });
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
