/* End-to-end check in real Chromium: extension + fake YouTube page + background pool. */
const { chromium } = require("playwright-core");
const path = require("path");
const fs = require("fs");

const FAKE_YT = `<!doctype html><html><head><meta charset="utf-8"><title>YouTube</title></head><body>
  <ytd-rich-item-renderer id="indian-card">
    <a id="thumbnail" href="/watch?v=indian12345"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt=""></a>
    <a id="video-title-link" href="/watch?v=indian12345"><yt-formatted-string id="video-title">भारत की ताज़ा खबरें</yt-formatted-string></a>
    <ytd-channel-name><a href="/channel/UCindian1234567890">India News</a></ytd-channel-name>
  </ytd-rich-item-renderer>
  <ytd-rich-item-renderer id="allowed-card">
    <a id="thumbnail" href="/watch?v=allowed1234"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt=""></a>
    <a id="video-title-link" href="/watch?v=allowed1234"><yt-formatted-string id="video-title">Relaxing Piano Music</yt-formatted-string></a>
    <ytd-channel-name><a href="/@ambient">Ambient Sounds</a></ytd-channel-name>
  </ytd-rich-item-renderer>
</body></html>`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const root = path.join(__dirname, "..");
  const ext = path.join(root, "dist", "chrome");
  const profile = path.join(root, ".e2e-profile");
  fs.rmSync(profile, { recursive: true, force: true });
  const context = await chromium.launchPersistentContext(profile, {
    headless: true, channel: "chromium", viewport: { width: 1280, height: 900 },
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--no-first-run"]
  });
  let sw = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker", { timeout: 15000 });
  const id = new URL(sw.url()).host;
  console.log("extension:", id);

  await context.route("https://www.youtube.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: FAKE_YT }));

  const options = await context.newPage();
  await options.goto(`chrome-extension://${id}/options/options.html`);
  await options.waitForTimeout(600);

  const seed = await options.evaluate(async () => {
    const send = (msg) => new Promise((resolve) => chrome.runtime.sendMessage(msg, resolve));
    const reset = await send({ type: "YCF_RESET_SETTINGS", payload: { keepApiKey: false } });
    const pool = await send({ type: "YCF_ADD_TO_POOL", payload: { items: [{
      videoId: "dQw4w9WgXcQ", title: "US Laptop Review", channelTitle: "US Tech", channelId: "UCpoolUS",
      channelCountry: "US", language: "en", description: "A laptop review from the United States."
    }] } });
    return { reset, pool };
  });
  console.log("seed pool:", JSON.stringify(seed.pool));

  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (m) => { if (m.text().startsWith("YCFDBG")) console.log("PAGE", m.text()); if (m.type() === "error") errors.push("console: " + m.text()); });
  await page.goto("https://www.youtube.com/", { waitUntil: "load" });
  await page.waitForTimeout(1600);

  const state1 = await page.evaluate(() => {
    const indian = document.getElementById("indian-card");
    const allowed = document.getElementById("allowed-card");
    const rep = indian.querySelector(".ycf-replacement");
    const flag = rep ? rep.querySelector(".ycf-replacement__flag") : null;
    return {
      indianState: indian.dataset.ycfState,
      indianDisplay: indian.style.display,
      replacementTitle: rep ? rep.querySelector(".ycf-replacement__title").textContent : null,
      replacementHref: rep ? rep.querySelector(".ycf-replacement__title").getAttribute("href") : null,
      note: rep ? rep.querySelector(".ycf-replacement__note").textContent : null,
      flagSrc: flag ? flag.src : null,
      flagLoaded: flag ? flag.complete && flag.naturalWidth > 0 : false,
      allowedState: allowed.dataset.ycfState,
      allowedReplacement: !!allowed.querySelector(".ycf-replacement")
    };
  });
  console.log("state after load:", JSON.stringify(state1, null, 2));
  await page.screenshot({ path: path.join(root, "screenshots", "fake-youtube-replaced.png"), fullPage: true });

  const stats = await options.evaluate(() => new Promise((resolve) => chrome.runtime.sendMessage({ type: "YCF_GET_STATS" }, resolve)));
  console.log("stats:", JSON.stringify(stats.data));

  // Disable via options page storage and confirm the original card is restored.
  await options.evaluate(() => new Promise((resolve) => chrome.runtime.sendMessage({ type: "YCF_UPDATE_SETTINGS", payload: { patch: { enabled: false } } }, resolve)));
  await page.waitForTimeout(600);
  const stateDisabled = await page.evaluate(() => {
    const indian = document.getElementById("indian-card");
    return { state: indian.dataset.ycfState || null, hasReplacement: !!indian.querySelector(".ycf-replacement"), hasThumb: !!indian.querySelector("#thumbnail") };
  });
  console.log("state disabled:", JSON.stringify(stateDisabled));

  await options.evaluate(() => new Promise((resolve) => chrome.runtime.sendMessage({ type: "YCF_UPDATE_SETTINGS", payload: { patch: { enabled: true } } }, resolve)));
  await page.waitForTimeout(800);
  const stateEnabled = await page.evaluate(() => {
    const indian = document.getElementById("indian-card");
    return { state: indian.dataset.ycfState || null, hasReplacement: !!indian.querySelector(".ycf-replacement") };
  });
  console.log("state re-enabled:", JSON.stringify(stateEnabled));

  // Infinite scroll / dynamic insertion.
  await page.evaluate(() => {
    const card = document.createElement("ytd-rich-item-renderer");
    card.id = "new-card";
    card.innerHTML = `<a id="thumbnail" href="/watch?v=newindian123"><img alt=""></a>
      <a id="video-title-link" href="/watch?v=newindian123"><yt-formatted-string id="video-title">भारत समाचार</yt-formatted-string></a>
      <ytd-channel-name><a href="/channel/UCindiannews123456">India News</a></ytd-channel-name>`;
    document.body.appendChild(card);
  });
  await page.waitForTimeout(900);
  const stateDynamic = await page.evaluate(() => {
    const card = document.getElementById("new-card");
    return { state: card.dataset.ycfState, display: card.style.display, hasReplacement: !!card.querySelector(".ycf-replacement") };
  });
  console.log("state dynamic:", JSON.stringify(stateDynamic));

  const stats2 = await options.evaluate(() => new Promise((resolve) => chrome.runtime.sendMessage({ type: "YCF_GET_STATS" }, resolve)));
  console.log("stats final:", JSON.stringify(stats2.data));
  console.log("page errors:", errors.length ? errors : "none");
  await context.close();
})().catch((error) => { console.error(error); process.exit(1); });
