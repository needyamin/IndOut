const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");

const ROOT = path.join(__dirname, "..");
const SCRIPTS = [
  "utils/logger.js",
  "utils/scoring.js",
  "utils/storage.js",
  "data/countries.js",
  "data/language-map.js",
  "utils/replacement.js",
  "content/video-detector.js",
  "content/country-detector.js",
  "content/filtering-engine.js",
  "content/replacement-engine.js",
  "content/dom-scanner.js",
  "content/content.js"
];

const HOME_HTML = `<!doctype html><body>
  <ytd-rich-item-renderer id="indian-card">
    <a id="thumbnail" href="/watch?v=indian12345"><img src="x.jpg" alt=""></a>
    <a id="video-title-link" href="/watch?v=indian12345"><yt-formatted-string id="video-title">भारत की ताज़ा खबरें</yt-formatted-string></a>
    <ytd-channel-name><a href="/channel/UCindian1234567890">India News</a></ytd-channel-name>
  </ytd-rich-item-renderer>
  <ytd-rich-item-renderer id="allowed-card">
    <a id="thumbnail" href="/watch?v=allowed1234"><img src="y.jpg" alt=""></a>
    <a id="video-title-link" href="/watch?v=allowed1234"><yt-formatted-string id="video-title">Relaxing Piano Music</yt-formatted-string></a>
    <ytd-channel-name><a href="/@ambient">Ambient Sounds</a></ytd-channel-name>
  </ytd-rich-item-renderer>
</body>`;

const REPLACEMENT = {
  videoId: "rep12345678",
  title: "US Replacement Video",
  channelTitle: "US Channel",
  channelId: "UCusrep",
  channelCountry: "US",
  language: "en",
  verified: true,
  topicScore: 0.6,
  matchedKeywords: ["news"],
  source: "test"
};

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

test("content controller filters, replaces, restores on disable and handles dynamic cards", async () => {
  const dom = new JSDOM(HOME_HTML, { url: "https://www.youtube.com/", pretendToBeVisual: true });
  global.window = dom.window;
  global.document = dom.window.document;
  global.location = dom.window.location;
  global.navigator = dom.window.navigator;
  global.MutationObserver = dom.window.MutationObserver;
  global.HTMLElement = dom.window.HTMLElement;
  global.Element = dom.window.Element;
  global.Node = dom.window.Node;
  delete globalThis.YCF;

  const store = {};
  const storageListeners = [];
  let runtimeListener = null;
  const statsEvents = [];
  const reviewItems = [];
  const badgeUpdates = [];
  const replacementRequests = [];
  const poolItems = [];
  let lastSettings = null;

  const chrome = {
    runtime: {
      lastError: null,
      onMessage: { addListener(fn) { runtimeListener = fn; } },
      sendMessage(message, cb) {
        setTimeout(() => {
          const payload = message.payload || {};
          if (message.type === "YCF_STATS_EVENT") {
            statsEvents.push(...(payload.events || []));
            cb({ ok: true, data: {} });
          } else if (message.type === "YCF_ADD_REVIEW") {
            reviewItems.push(payload.item);
            cb({ ok: true, data: { count: reviewItems.length } });
          } else if (message.type === "YCF_BADGE_UPDATE") {
            badgeUpdates.push(payload);
            cb({ ok: true, data: true });
          } else if (message.type === "YCF_GET_REPLACEMENTS") {
            replacementRequests.push(payload);
            cb({ ok: true, data: { candidates: [REPLACEMENT], source: "test", apiUsed: false, error: null } });
          } else if (message.type === "YCF_ADD_TO_POOL") {
            poolItems.push(...(payload.items || []));
            cb({ ok: true, data: { count: poolItems.length } });
          } else if (message.type === "YCF_OPEN_OPTIONS") {
            cb({ ok: true, data: true });
          } else {
            cb({ ok: false, error: "Unhandled message: " + message.type });
          }
        }, 5);
      }
    },
    storage: {
      local: {
        get(keys, cb) {
          setTimeout(() => {
            if (typeof keys === "string") cb({ [keys]: store[keys] });
            else if (Array.isArray(keys)) { const out = {}; keys.forEach((k) => { if (k in store) out[k] = store[k]; }); cb(out); }
            else cb(Object.assign({}, store));
          }, 0);
        },
        set(items, cb) { setTimeout(() => { Object.assign(store, items); cb(); }, 0); },
        remove(keys, cb) { setTimeout(() => { (Array.isArray(keys) ? keys : [keys]).forEach((k) => delete store[k]); cb(); }, 0); }
      },
      onChanged: {
        addListener(fn) { storageListeners.push(fn); },
        removeListener(fn) { const i = storageListeners.indexOf(fn); if (i >= 0) storageListeners.splice(i, 1); }
      }
    },
    action: { setBadgeText() { return Promise.resolve(); }, setBadgeBackgroundColor() { return Promise.resolve(); }, setTitle() { return Promise.resolve(); } }
  };
  global.chrome = chrome;

  SCRIPTS.forEach((file) => {
    const code = fs.readFileSync(path.join(ROOT, file), "utf8");
    vm.runInThisContext(code, { filename: file });
  });

  const Storage = globalThis.YCF.Storage;
  lastSettings = Object.assign(Storage.createDefaultSettings(), { replacementEnabled: true });
  store[Storage.SETTINGS_KEY] = lastSettings;

  // The content controller starts initialising asynchronously after load; the
  // settings must be present before its first storage read resolves, so give
  // it a fresh default write and let it scan.
  // Wait for the initial scan + replacement request + stats flush.
  await sleep(1100);

  const cache = store[Storage.CLASSIFICATION_CACHE_KEY];
  assert.ok(cache && cache.entries && Object.keys(cache.entries).length >= 2, "classification results should be cached");

  const indianCard = document.getElementById("indian-card");
  const allowedCard = document.getElementById("allowed-card");
  assert.equal(indianCard.dataset.ycfState, "replaced");
  assert.ok(indianCard.querySelector(".ycf-replacement"));
  assert.equal(indianCard.querySelector(".ycf-replacement__title").getAttribute("href"), "/watch?v=rep12345678");
  assert.equal(allowedCard.dataset.ycfState, "allowed");
  assert.equal(allowedCard.querySelector(".ycf-replacement"), null);
  assert.ok(replacementRequests.length >= 1);
  assert.ok(poolItems.some((item) => item.videoId === "allowed1234"), "allowed videos should be cached in the replacement pool");
  assert.ok(statsEvents.some((e) => e.type === "scan"));
  assert.ok(statsEvents.some((e) => e.type === "block" && e.country === "IN"));
  assert.ok(statsEvents.some((e) => e.type === "replace"));
  assert.ok(statsEvents.some((e) => e.type === "allow"));

  const pageStats = await new Promise((resolve) => runtimeListener({ type: "YCF_GET_PAGE_STATS" }, {}, resolve));
  assert.equal(pageStats.ok, true);
  assert.equal(pageStats.data.active, true);
  assert.equal(pageStats.data.blocked, 1);
  assert.equal(pageStats.data.replaced, 1);
  assert.equal(pageStats.data.allowed, 1);

  // Disable filtering: original card content must come back.
  const disabled = Object.assign({}, lastSettings, { enabled: false });
  store[Storage.SETTINGS_KEY] = disabled;
  lastSettings = disabled;
  storageListeners.forEach((fn) => fn({ [Storage.SETTINGS_KEY]: { oldValue: undefined, newValue: disabled } }, "local"));
  await sleep(450);
  assert.equal(indianCard.dataset.ycfState, undefined);
  assert.equal(indianCard.querySelector(".ycf-replacement"), null);
  assert.ok(indianCard.querySelector("#thumbnail"));
  assert.equal(indianCard.style.display, "");
  const pageStatsDisabled = await new Promise((resolve) => runtimeListener({ type: "YCF_GET_PAGE_STATS" }, {}, resolve));
  assert.equal(pageStatsDisabled.data.active, false);

  // Re-enable: filtering resumes and the same slot is replaced again.
  const enabled = Object.assign({}, disabled, { enabled: true });
  store[Storage.SETTINGS_KEY] = enabled;
  lastSettings = enabled;
  storageListeners.forEach((fn) => fn({ [Storage.SETTINGS_KEY]: { oldValue: undefined, newValue: enabled } }, "local"));
  await sleep(650);
  assert.equal(indianCard.dataset.ycfState, "replaced");
  assert.ok(indianCard.querySelector(".ycf-replacement"));

  // Infinite scroll: a newly inserted blocked card must be hidden and must
  // not reuse the replacement already shown on the page.
  const newCard = document.createElement("ytd-rich-item-renderer");
  newCard.id = "new-indian-card";
  newCard.innerHTML = `<a id="thumbnail" href="/watch?v=newindian123"><img src="z.jpg" alt=""></a>
    <a id="video-title-link" href="/watch?v=newindian123"><yt-formatted-string id="video-title">भारत समाचार</yt-formatted-string></a>
    <ytd-channel-name><a href="/channel/UCindiannews123456">India News</a></ytd-channel-name>`;
  document.body.appendChild(newCard);
  await sleep(750);
  assert.equal(newCard.dataset.ycfState, "blocked");
  assert.equal(newCard.style.display, "none");
  assert.equal(newCard.querySelector(".ycf-replacement"), null);
  const pageStatsAfter = await new Promise((resolve) => runtimeListener({ type: "YCF_GET_PAGE_STATS" }, {}, resolve));
  assert.equal(pageStatsAfter.data.blocked, 2);
  assert.equal(pageStatsAfter.data.replaced, 1);

  // The blocked Indian channel must be remembered so its other videos are
  // hidden automatically on later scans/pages.
  assert.ok(store[Storage.DETECTED_CHANNELS_KEY], "detected blocked-country channel should be persisted");
  assert.equal(store[Storage.DETECTED_CHANNELS_KEY]["ucindian1234567890"].country, "IN");

  // A later card from the same channel with a neutral title is still hidden.
  const sameChannelCard = document.createElement("ytd-rich-item-renderer");
  sameChannelCard.id = "same-channel-card";
  sameChannelCard.innerHTML = `<a id="thumbnail" href="/watch?v=neutral12345"><img src="n.jpg" alt=""></a>
    <a id="video-title-link" href="/watch?v=neutral12345"><yt-formatted-string id="video-title">Relaxing Piano Music</yt-formatted-string></a>
    <ytd-channel-name><a href="/channel/UCindian1234567890">India News</a></ytd-channel-name>`;
  document.body.appendChild(sameChannelCard);
  await sleep(750);
  assert.equal(sameChannelCard.dataset.ycfState, "blocked");
  assert.equal(sameChannelCard.style.display, "none");
});
