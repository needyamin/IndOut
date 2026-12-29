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

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

test("unclassified cards without a channel name are refined through oEmbed and hidden when the author is Indian", async () => {
  const html = `<!doctype html><body>
    <ytd-video-renderer id="indian-card">
      <a id="thumbnail" href="/watch?v=oembedIN123"><img src="x.jpg" alt=""></a>
      <a id="video-title-link" href="/watch?v=oembedIN123"><yt-formatted-string id="video-title">Must Watch New Special Comedy Video 2025</yt-formatted-string></a>
    </ytd-video-renderer>
    <ytd-video-renderer id="neutral-card">
      <a id="thumbnail" href="/watch?v=oembedUS123"><img src="y.jpg" alt=""></a>
      <a id="video-title-link" href="/watch?v=oembedUS123"><yt-formatted-string id="video-title">Relaxing Piano Music</yt-formatted-string></a>
    </ytd-video-renderer>
  </body>`;
  const dom = new JSDOM(html, { url: "https://www.youtube.com/results?search_query=trending", pretendToBeVisual: true });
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
  const chrome = {
    runtime: {
      lastError: null,
      onMessage: { addListener() {} },
      sendMessage(message, cb) { setTimeout(() => cb({ ok: true, data: {} }), 0); }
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
      onChanged: { addListener() {}, removeListener() {} }
    },
    action: { setBadgeText() { return Promise.resolve(); }, setBadgeBackgroundColor() { return Promise.resolve(); }, setTitle() { return Promise.resolve(); } }
  };
  global.chrome = chrome;

  const fetchCalls = [];
  global.fetch = async (url) => {
    fetchCalls.push(String(url));
    const href = decodeURIComponent(String(url));
    if (href.includes("oembedIN123")) {
      return { ok: true, json: async () => ({ author_name: "T-Series", author_url: "https://www.youtube.com/@tseries" }) };
    }
    if (href.includes("oembedUS123")) {
      return { ok: true, json: async () => ({ author_name: "Ambient Sounds", author_url: "https://www.youtube.com/@ambient" }) };
    }
    return { ok: false, json: async () => ({}) };
  };

  SCRIPTS.forEach((file) => {
    vm.runInThisContext(fs.readFileSync(path.join(ROOT, file), "utf8"), { filename: file });
  });
  const Storage = globalThis.YCF.Storage;
  store[Storage.SETTINGS_KEY] = Storage.createDefaultSettings();

  await sleep(1400);
  const indianCard = document.getElementById("indian-card");
  const neutralCard = document.getElementById("neutral-card");
  assert.equal(indianCard.dataset.ycfState, "blocked", "oEmbed author T-Series should get the card hidden");
  assert.equal(indianCard.style.display, "none");
  assert.notEqual(neutralCard.style.display, "none", "neutral author should stay visible");
  assert.equal(neutralCard.dataset.ycfState, "allowed");
  assert.ok(fetchCalls.some((u) => u.includes("youtube.com/oembed")), "oEmbed endpoint should be queried for unclassified cards without a channel");
});
