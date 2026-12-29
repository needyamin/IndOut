const { chromium } = require("playwright-core");
const path = require("path");
const fs = require("fs");
(async () => {
  const root = path.join(__dirname, "..");
  const ext = path.join(root, "dist", "chrome");
  const profile = path.join(root, ".real-profile2");
  fs.rmSync(profile, { recursive: true, force: true });
  const context = await chromium.launchPersistentContext(profile, {
    headless: true, channel: "chromium", viewport: { width: 1440, height: 1000 },
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--no-first-run", "--lang=en-US"]
  });
  let sw = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker", { timeout: 15000 });
  const id = new URL(sw.url()).host;
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  await page.goto("https://www.youtube.com/results?search_query=laptop+review", { waitUntil: "domcontentloaded", timeout: 45000 });
  await page.waitForTimeout(5000);
  const href = await page.evaluate(() => {
    const a = document.querySelector('ytd-video-renderer a[href*="/watch?v="]');
    return a ? a.getAttribute("href") : null;
  });
  console.log("watch href:", href);
  if (!href) { await context.close(); return; }
  await page.goto("https://www.youtube.com" + href, { waitUntil: "domcontentloaded", timeout: 45000 });
  await page.waitForTimeout(9000);
  await page.screenshot({ path: path.join(root, "screenshots", "real-youtube-watch.png"), fullPage: false });
  const info = await page.evaluate(() => ({
    title: document.title,
    compact: document.querySelectorAll("ytd-compact-video-renderer").length,
    lockedup: document.querySelectorAll("ytd-watch-next-secondary-results-renderer ytd-compact-video-renderer").length,
    processed: document.querySelectorAll("[data-ycf-state]").length,
    states: Array.from(document.querySelectorAll("[data-ycf-state]")).slice(0, 12).map((el) => el.dataset.ycfState),
    replaced: document.querySelectorAll(".ycf-replacement").length,
    review: document.querySelectorAll(".ycf-review-badge").length,
    hidden: document.querySelectorAll(".ycf-card-hidden").length,
    mainPlayerTouched: !!document.querySelector("#movie_player .ycf-replacement, #movie_player [data-ycf-state]"),
    tags: Array.from(new Set(Array.from(document.querySelectorAll("[data-ycf-state]")).map((el) => el.tagName.toLowerCase()))),
    sidebarParents: Array.from(new Set(Array.from(document.querySelectorAll("[data-ycf-state]")).slice(0, 6).map((el) => el.parentElement ? el.parentElement.tagName.toLowerCase() : "")))
  }));
  console.log(JSON.stringify(info, null, 2));
  console.log("errors:", errors.slice(0, 5));
  await context.close();
})().catch((e) => { console.error(e); process.exit(1); });
