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

test("content controller hides and auto-skips a blocked Short in the 2026 Shorts player DOM", async () => {
  const html = `<!doctype html><body>
    <ytd-shorts>
      <div id="shorts-container">
        <div id="shorts-inner-container">
          <div class="reel-video-in-sequence-new" id="0">
            <ytd-reel-video-renderer is-active>
              <div id="short-video-container"><video></video></div>
              <yt-shorts-video-title-view-model>
                <h1 aria-label="ভারতের নতুন সংসদ ভবন উদ্বোধন #shorts"><span>ভারতের নতুন সংসদ ভবন উদ্বোধন #shorts</span></h1>
              </yt-shorts-video-title-view-model>
              <yt-reel-channel-bar-view-model>
                <span class="ytReelChannelBarViewModelChannelName"><a href="/@kolkataNews/shorts">@kolkataNews</a></span>
              </yt-reel-channel-bar-view-model>
            </ytd-reel-video-renderer>
          </div>
        </div>
      </div>
    </ytd-shorts>
  </body>`;
  const dom = new JSDOM(html, { url: "https://www.youtube.com/shorts/abcdefghijk", pretendToBeVisual: true });
  const scrollCalls = [];
  dom.window.HTMLElement.prototype.scrollBy = function (options) {
    scrollCalls.push(options && options.top);
  };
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
      sendMessage(message, cb) {
        setTimeout(() => cb({ ok: true, data: {} }), 0);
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
      onChanged: { addListener() {}, removeListener() {} }
    },
    action: { setBadgeText() { return Promise.resolve(); }, setBadgeBackgroundColor() { return Promise.resolve(); }, setTitle() { return Promise.resolve(); } }
  };
  global.chrome = chrome;

  SCRIPTS.forEach((file) => {
    const code = fs.readFileSync(path.join(ROOT, file), "utf8");
    vm.runInThisContext(code, { filename: file });
  });
  const Storage = globalThis.YCF.Storage;
  store[Storage.SETTINGS_KEY] = Storage.createDefaultSettings();

  await sleep(900);
  const reel = document.querySelector("ytd-reel-video-renderer");
  assert.equal(reel.dataset.ycfState, "blocked");
  assert.ok(reel.querySelector(".ycf-short-overlay"), "blocked Short should get the plain dark cover");
  assert.ok(scrollCalls.length >= 1, "blocked Short should trigger a forward scroll to the next Short");
});
