const { chromium } = require("playwright-core");
const path = require("path");
const fs = require("fs");
(async () => {
  const root = path.join(__dirname, "..");
  const ext = path.join(root, "dist", "chrome");
  const profile = path.join(root, ".shot-profile");
  fs.rmSync(profile, { recursive: true, force: true });
  const context = await chromium.launchPersistentContext(profile, {
    headless: true, channel: "chromium", viewport: { width: 1440, height: 1000 },
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--no-first-run"]
  });
  let sw = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker", { timeout: 15000 });
  const id = new URL(sw.url()).host;
  const page = await context.newPage();
  await page.goto(`chrome-extension://${id}/options/options.html`, { waitUntil: "load" });
  await page.waitForTimeout(600);
  await page.evaluate(async () => {
    const send = (type, payload) => new Promise((resolve) => chrome.runtime.sendMessage({ type, payload }, resolve));
    await send("YCF_RESET_STATS", {});
    const events = [];
    for (let i = 0; i < 128; i += 1) events.push({ type: "scan" });
    for (let i = 0; i < 74; i += 1) events.push({ type: "allow" });
    for (let i = 0; i < 52; i += 1) events.push({ type: "block", country: "IN", language: i % 5 === 0 ? "ta" : (i % 7 === 0 ? "bn" : "hi") });
    for (let i = 0; i < 2; i += 1) events.push({ type: "block", country: "PK", language: "ur" });
    for (let i = 0; i < 31; i += 1) events.push({ type: "replace" });
    for (let i = 0; i < 6; i += 1) events.push({ type: "uncertain" });
    for (let i = 0; i < 3; i += 1) events.push({ type: "unknown" });
    await send("YCF_STATS_EVENT", { events });
  });
  await page.waitForTimeout(700);
  fs.mkdirSync(path.join(root, "docs", "screenshots"), { recursive: true });
  await page.screenshot({ path: path.join(root, "docs", "screenshots", "dashboard.png"), fullPage: true });
  await page.click('.nav-btn[data-tab="review"]');
  await page.waitForTimeout(250);
  await page.evaluate(async () => {
    const send = (type, payload) => new Promise((resolve) => chrome.runtime.sendMessage({ type, payload }, resolve));
    await send("YCF_ADD_REVIEW", { payload: { item: { videoId: "reviewA1234", title: "Indian Street Food Tour in Mumbai", channelName: "Foodie India", channelKey: "UCFoodieIndia123", channelId: "UCFoodieIndia123", thumbnail: "https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg", indiaProbability: 0.58, confidence: 0.41, reason: "Moderate India signal (58%, 41% confidence). Flagged for review.", evidence: [{ label: "Title terms: mumbai, indian" }, { label: "Channel name/handle: india" }], mode: "strict" } } });
    await send("YCF_ADD_REVIEW", { payload: { item: { videoId: "reviewB1234", title: "Bollywood Dance Tutorial", channelName: "Dance With Neha", channelKey: "UCDanceNeha456", channelId: "UCDanceNeha456", thumbnail: "", indiaProbability: 0.66, confidence: 0.48, reason: "India signal 66% is above the threshold, but supporting evidence is not strong enough (48% confidence).", evidence: [{ label: "Title terms: bollywood" }, { label: "Channel name/handle: neha" }], mode: "strict" } } });
  });
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(root, "docs", "screenshots", "review.png"), fullPage: true });
  await context.close();
})().catch((e) => { console.error(e); process.exit(1); });
