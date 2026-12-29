/* Exercises options + popup interactions in real Chromium with the extension loaded. */
const { chromium } = require("playwright-core");
const path = require("path");
const fs = require("fs");

(async () => {
  const root = path.join(__dirname, "..");
  const ext = path.join(root, "dist", "chrome");
  const profile = path.join(root, ".interact-profile");
  fs.rmSync(profile, { recursive: true, force: true });
  const context = await chromium.launchPersistentContext(profile, {
    headless: true, channel: "chromium", viewport: { width: 1440, height: 1000 }, acceptDownloads: true,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--no-first-run"]
  });
  let sw = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker", { timeout: 15000 });
  const id = new URL(sw.url()).host;
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push("console: " + m.text()); });
  const send = (type, payload) => page.evaluate(([t, p]) => new Promise((resolve) => chrome.runtime.sendMessage({ type: t, payload: p }, resolve)), [type, payload]);
  const getSettings = async () => (await send("YCF_GET_SETTINGS", {})).data;

  await page.goto(`chrome-extension://${id}/options/options.html#countries`);
  await page.waitForTimeout(700);

  // 1. Countries: US -> Neutral -> Allow
  await page.click('.country-row[data-code="US"] button[data-action="neutral"]');
  await page.waitForTimeout(350);
  let s = await getSettings();
  console.log("US neutral -> allowedCountries includes US?", s.allowedCountries.includes("US"), "state:", await page.getAttribute('.country-row[data-code="US"]', "data-state"));
  await page.click('.country-row[data-code="US"] button[data-action="allow"]');
  await page.waitForTimeout(350);
  s = await getSettings();
  console.log("US allow -> includes US?", s.allowedCountries.includes("US"), "state:", await page.getAttribute('.country-row[data-code="US"]', "data-state"));
  await page.fill("#countrySearch", "japan");
  await page.waitForTimeout(200);
  console.log("search japan rows:", await page.locator(".country-row").count(), "first:", await page.locator(".country-row__name").first().textContent());
  await page.fill("#countrySearch", "");
  await page.waitForTimeout(200);

  // 2. Filtering: mode, threshold, language chips
  await page.click('.nav-btn[data-tab="filtering"]');
  await page.waitForTimeout(250);
  await page.click('.mode-card[data-mode="channel"]');
  await page.waitForTimeout(350);
  s = await getSettings();
  console.log("mode channel?", s.mode === "channel");
  await page.locator("#thresholdRange").evaluate((el) => { el.value = "80"; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); });
  await page.waitForTimeout(350);
  s = await getSettings();
  console.log("threshold 0.8?", s.confidenceThreshold === 0.8, "output:", await page.textContent("#thresholdValue"));
  await page.click('.mode-card[data-mode="strict"]');
  await page.waitForTimeout(350);
  await page.locator("#thresholdRange").evaluate((el) => { el.value = "65"; el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true })); });
  await page.waitForTimeout(350);
  // remove Hindi then add it back
  const hiChip = page.locator('.chip:has-text("Hindi") .chip__remove');
  await hiChip.click();
  await page.waitForTimeout(300);
  s = await getSettings();
  console.log("hindi removed?", !s.blockedLanguages.includes("hi"));
  await page.selectOption("#languageAddSelect", "hi");
  await page.click("#addLanguageBtn");
  await page.waitForTimeout(300);
  s = await getSettings();
  console.log("hindi added back?", s.blockedLanguages.includes("hi"));

  // 3. Recommendations toggles
  await page.click('.nav-btn[data-tab="recommendations"]');
  await page.waitForTimeout(250);
  await page.locator('input[data-setting="filterSearch"]').check({ force: true });
  await page.waitForTimeout(300);
  s = await getSettings();
  console.log("filterSearch on?", s.filterSearch === true);
  await page.locator('input[data-setting="filterSearch"]').uncheck({ force: true });
  await page.waitForTimeout(300);

  // 4. Review queue
  const added = await page.evaluate(async () => {
    const send = (msg) => new Promise((resolve) => chrome.runtime.sendMessage(msg, resolve));
    await send({ type: "YCF_ADD_REVIEW", payload: { item: { videoId: "reviewA1234", title: "Indian Street Food Tour in Mumbai", channelName: "Foodie India", channelKey: "UCFoodieIndia123", channelId: "UCFoodieIndia123", thumbnail: "https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg", indiaProbability: 0.58, confidence: 0.41, reason: "Moderate India signal (58%, 41% confidence). Flagged for review.", evidence: [{ label: "Title terms: mumbai, indian" }, { label: "Channel name/handle: india" }], mode: "strict" } } });
    await send({ type: "YCF_ADD_REVIEW", payload: { item: { videoId: "reviewB1234", title: "Bollywood Dance Tutorial", channelName: "Dance With Neha", channelKey: "UCDanceNeha456", channelId: "UCDanceNeha456", thumbnail: "", indiaProbability: 0.66, confidence: 0.48, reason: "India signal 66% is above the threshold, but supporting evidence is not strong enough (48% confidence).", evidence: [{ label: "Title terms: bollywood" }, { label: "Channel name/handle: neha" }], mode: "strict" } } });
    return true;
  });
  await page.click('.nav-btn[data-tab="review"]');
  await page.waitForTimeout(700);
  console.log("review cards:", await page.locator(".review-card").count(), "badge:", await page.textContent("#reviewNavCount"));
  await page.screenshot({ path: path.join(root, "screenshots", "options-review-populated.png"), fullPage: true });
  await page.locator('.review-card:has-text("Indian Street Food Tour") button[data-action="trust"]').click();
  await page.waitForTimeout(500);
  s = await getSettings();
  console.log("trusted channel added?", s.trustedChannels.includes("ucfoodieindia123"), "queue count:", await page.locator(".review-card").count());
  await page.locator('.review-card:has-text("Bollywood Dance Tutorial") button[data-action="block"]').click();
  await page.waitForTimeout(500);
  s = await getSettings();
  console.log("blocked channel added?", s.blockedChannels.includes("ucdanceneha456"), "queue count:", await page.locator(".review-card").count());

  // 5. Export
  await page.click('.nav-btn[data-tab="advanced"]');
  await page.waitForTimeout(300);
  const downloadPromise = page.waitForEvent("download");
  await page.click("#exportBtn");
  const download = await downloadPromise;
  const exportPath = path.join(root, ".export-test.json");
  await download.saveAs(exportPath);
  const exported = JSON.parse(fs.readFileSync(exportPath, "utf8"));
  console.log("export format:", exported.format, "has apiKey?", Object.prototype.hasOwnProperty.call(exported.settings, "apiKey"), "blockedChannels:", exported.settings.blockedChannels);

  // 6. Import
  const importData = { format: "youtube-country-filter-settings", version: 1, settings: { mode: "language", blockedCountries: ["IN", "PK"], blockedLanguages: ["hi", "ja"], allowOtherCountries: false, replacementEnabled: false } };
  await page.setInputFiles("#importFile", { name: "settings.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(importData)) });
  await page.waitForTimeout(600);
  s = await getSettings();
  console.log("import -> mode:", s.mode, "blocked:", s.blockedCountries.join(","), "langs:", s.blockedLanguages.join(","), "other:", s.allowOtherCountries, "replacement:", s.replacementEnabled);

  // 7. Reset settings via modal
  await page.click("#resetSettingsBtn");
  await page.waitForTimeout(200);
  console.log("modal visible?", await page.locator("#confirmModal").isVisible());
  await page.click("#confirmOkBtn");
  await page.waitForTimeout(500);
  s = await getSettings();
  console.log("reset -> mode:", s.mode, "blocked:", s.blockedCountries.join(","), "filterSearch:", s.filterSearch, "replacement:", s.replacementEnabled);

  // 8. Persistence after reload
  await page.reload();
  await page.waitForTimeout(700);
  s = await getSettings();
  console.log("after reload -> mode:", s.mode, "threshold:", s.confidenceThreshold, "allowed US?", s.allowedCountries.includes("US"));

  // 9. Popup interactions
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${id}/popup/popup.html`);
  await popup.waitForTimeout(600);
  await popup.click('.segmented__btn[data-mode="channel"]');
  await popup.waitForTimeout(350);
  s = await getSettings();
  console.log("popup mode channel?", s.mode === "channel");
  await popup.click('.country-pill[data-code="US"]');
  await popup.waitForTimeout(350);
  s = await getSettings();
  console.log("popup US removed from allowed?", !s.allowedCountries.includes("US"));
  await popup.click('.country-pill[data-code="US"]');
  await popup.waitForTimeout(350);
  s = await getSettings();
  console.log("popup US re-allowed?", s.allowedCountries.includes("US"));
  await popup.click("#pauseBtn");
  await popup.waitForTimeout(350);
  s = await getSettings();
  console.log("popup paused?", s.paused === true, "label:", await popup.textContent("#statusLabel"));
  await popup.click("#pauseBtn");
  await popup.waitForTimeout(350);
  await popup.click('.segmented__btn[data-mode="strict"]');
  await popup.waitForTimeout(350);
  s = await getSettings();
  console.log("popup restored -> mode:", s.mode, "paused:", s.paused);

  // reset stats for a clean final state
  await send("YCF_RESET_STATS", {});
  console.log("errors:", errors.length ? errors : "none");
  await context.close();
})().catch((error) => { console.error(error); process.exit(1); });
