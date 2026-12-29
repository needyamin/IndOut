const { chromium } = require("playwright-core");
const path = require("path");
const fs = require("fs");
(async () => {
  const root = path.join(__dirname, "..");
  const ext = path.join(root, "dist", "chrome");
  const profile = path.join(root, ".real-profile");
  fs.rmSync(profile, { recursive: true, force: true });
  const context = await chromium.launchPersistentContext(profile, {
    headless: true, channel: "chromium", viewport: { width: 1440, height: 1000 },
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--no-first-run", "--lang=en-US"]
  });
  let sw = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker", { timeout: 15000 });
  const id = new URL(sw.url()).host;
  console.log("extension:", id);
  const options = await context.newPage();
  await options.goto(`chrome-extension://${id}/options/options.html`);
  await options.waitForTimeout(500);
  await options.evaluate(() => new Promise((resolve) => chrome.runtime.sendMessage({ type: "YCF_UPDATE_SETTINGS", payload: { patch: { filterSearch: true, filterSidebar: true } } }, resolve)));

  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push("console: " + m.text()); });
  await page.goto("https://www.youtube.com/results?search_query=laptop+review", { waitUntil: "domcontentloaded", timeout: 45000 });
  await page.waitForTimeout(9000);
  await page.screenshot({ path: path.join(root, "screenshots", "real-youtube-search.png"), fullPage: false });
  const info = await page.evaluate(() => ({
    title: document.title,
    url: location.href,
    videoRenderers: document.querySelectorAll("ytd-video-renderer").length,
    replaced: document.querySelectorAll(".ycf-replacement").length,
    hidden: document.querySelectorAll(".ycf-card-hidden").length,
    reviewBadges: document.querySelectorAll(".ycf-review-badge").length,
    processed: document.querySelectorAll("[data-ycf-state]").length,
    states: Array.from(document.querySelectorAll("[data-ycf-state]")).slice(0, 12).map((el) => el.dataset.ycfState),
    reviewSamples: Array.from(document.querySelectorAll('[data-ycf-state="review"]')).slice(0, 8).map((el) => ({
      tag: el.tagName.toLowerCase(),
      text: (el.innerText || "").replace(/\s+/g, " ").slice(0, 160),
      badgeTitle: el.querySelector(".ycf-review-badge") ? el.querySelector(".ycf-review-badge").title : ""
    }))
  }));
  console.log(JSON.stringify(info, null, 2));
  const stats = await options.evaluate(() => new Promise((resolve) => chrome.runtime.sendMessage({ type: "YCF_GET_STATS" }, resolve)));
  console.log("stats:", JSON.stringify(stats.data));
  console.log("errors:", errors.slice(0, 10));
  await context.close();
})().catch((error) => { console.error(error); process.exit(1); });
