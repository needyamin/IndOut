const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { JSDOM } = require("jsdom");

const ROOT = path.join(__dirname, "..");
const AudioMeta = require(path.join(ROOT, "utils/audio-meta.js"));
const SCRIPTS = [
  "utils/logger.js",
  "utils/scoring.js",
  "utils/storage.js",
  "data/countries.js",
  "data/language-map.js",
  "utils/replacement.js",
  "utils/audio-meta.js",
  "content/video-detector.js",
  "content/country-detector.js",
  "content/filtering-engine.js",
  "content/replacement-engine.js",
  "content/dom-scanner.js",
  "content/content.js"
];

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

// Watch-page player responses: an English auto-dub is the default track while
// the original (non-dubbed) audio track is Hindi.
function hindiResponse(videoId) {
  return {
    videoId: videoId,
    videoDetails: { videoId: videoId, title: "Best Laptop Review 2026 - Worth It?" },
    streamingData: {
      adaptiveFormats: [
        { itag: 140, audioTrack: { id: "en.4", displayName: "English", audioIsDefault: true, isAutoDubbed: true } },
        { itag: 140, audioTrack: { id: "hi.4", displayName: "Hindi original", audioIsDefault: false } }
      ]
    },
    captions: { playerCaptionsTracklistRenderer: { captionTracks: [{ languageCode: "hi", kind: "asr" }, { languageCode: "en", kind: "asr" }] } }
  };
}

function englishResponse(videoId) {
  return {
    videoId: videoId,
    videoDetails: { videoId: videoId, title: "How to make pasta at home" },
    streamingData: {
      adaptiveFormats: [{ itag: 140, audioTrack: { id: "en.4", displayName: "English original", audioIsDefault: true } }]
    },
    captions: { playerCaptionsTracklistRenderer: { captionTracks: [{ languageCode: "en", kind: "asr" }] } }
  };
}

function pageHtml(response) {
  return `<!doctype html><html><head><script>var ytInitialPlayerResponse = ${JSON.stringify(response)};</script></head><body></body></html>`;
}

// The background worker is cache-only: YCF_GET_AUDIO_META reads what earlier
// page loads stored through YCF_SAVE_AUDIO_META.
function createChrome(store, audioCache, counters) {
  return {
    runtime: {
      lastError: null,
      onMessage: { addListener() {} },
      sendMessage(message, cb) {
        setTimeout(() => {
          const payload = message.payload || {};
          if (message.type === "YCF_GET_AUDIO_META") {
            const items = {};
            (payload.items || []).forEach((item) => {
              items[item.videoId] = Object.prototype.hasOwnProperty.call(audioCache, item.videoId) ? audioCache[item.videoId] : null;
            });
            cb({ ok: true, data: { items } });
            return;
          }
          if (message.type === "YCF_SAVE_AUDIO_META") {
            const items = payload.items || {};
            Object.keys(items).forEach((id) => { audioCache[id] = items[id]; counters.saved += 1; });
            cb({ ok: true, data: { saved: Object.keys(items).length } });
            return;
          }
          cb({ ok: true, data: {} });
        }, 0);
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
}

// Each scenario runs in its own VM context so timers/pollers from one test
// never touch another test's DOM.
function setupEnv(html, url, options) {
  const opts = options || {};
  const dom = new JSDOM(html, { url: url, pretendToBeVisual: true });
  const store = {};
  const audioCache = opts.cache || {};
  const counters = { saved: 0 };
  const fetched = [];
  const pages = opts.responses || {};
  const stream = { cancelled: 0 };
  const fetchMock = async (input) => {
    const target = String(input);
    fetched.push(target);
    if (opts.delayMs) await sleep(opts.delayMs);
    const match = /[?&]v=([^&]+)/.exec(target);
    const id = match ? decodeURIComponent(match[1]) : "";
    const response = pages[id];
    if (response === "error") return { ok: false, status: 500, url: "https://www.youtube.com" + target, text: async () => "" };
    if (!response) return { ok: false, status: 404, url: "https://www.youtube.com" + target, text: async () => "" };
    const html = pageHtml(response);
    if (opts.streaming) {
      const chunkSize = Math.max(1, Math.ceil(html.length / 3));
      const chunks = [];
      for (let i = 0; i < html.length; i += chunkSize) chunks.push(html.slice(i, i + chunkSize));
      let index = 0;
      return {
        ok: true,
        status: 200,
        url: "https://www.youtube.com/watch?v=" + id,
        body: {
          getReader() {
            return {
              async read() {
                if (index >= chunks.length) return { done: true, value: undefined };
                return { done: false, value: new TextEncoder().encode(chunks[index++]) };
              },
              async cancel() { stream.cancelled += 1; }
            };
          }
        },
        text: async () => html
      };
    }
    return { ok: true, status: 200, url: "https://www.youtube.com/watch?v=" + id, text: async () => html };
  };
  const sandbox = {
    chrome: createChrome(store, audioCache, counters),
    window: dom.window,
    document: dom.window.document,
    location: dom.window.location,
    navigator: dom.window.navigator,
    MutationObserver: dom.window.MutationObserver,
    HTMLElement: dom.window.HTMLElement,
    Element: dom.window.Element,
    Node: dom.window.Node,
    Event: dom.window.Event,
    CustomEvent: dom.window.CustomEvent,
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
    requestAnimationFrame: (fn) => setTimeout(fn, 16),
    cancelAnimationFrame: (id) => clearTimeout(id),
    fetch: fetchMock,
    URL,
    AbortController,
    TextDecoder,
    TextEncoder,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    queueMicrotask,
    console: { debug() {}, info() {}, warn() {}, error() {}, log() {} }
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  SCRIPTS.forEach((file) => {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), "utf8"), sandbox, { filename: file });
  });
  const Storage = sandbox.YCF.Storage;
  const baseSettings = Storage.createDefaultSettings();
  store[Storage.SETTINGS_KEY] = Object.assign({}, baseSettings, opts.settings || {});
  return { dom, sandbox, store, audioCache, counters, fetched, stream, document: dom.window.document };
}

test("audio parser identifies Hindi original audio behind an English auto-dub", () => {
  const meta = AudioMeta.extractAudioMeta(hindiResponse("hindiAudio01"));
  assert.deepEqual(meta.originalAudioLanguages, ["hi"]);
  assert.equal(meta.primarySpokenLanguage, "hi");
  assert.equal(meta.spokenSource, "audio-track");
  assert.equal(meta.spokenAmbiguous, false);
});

test("a neutral-looking card with Hindi original audio is hidden after the audio probe", async () => {
  const env = setupEnv(`<!doctype html><body>
    <ytd-video-renderer id="neutral-card">
      <a id="thumbnail" href="/watch?v=hindiAudio01"><img src="x.jpg" alt=""></a>
      <a id="video-title-link" href="/watch?v=hindiAudio01"><yt-formatted-string id="video-title">Best Laptop Review 2026 - Worth It?</yt-formatted-string></a>
      <ytd-channel-name><a href="/@neutraltech">Neutral Tech</a></ytd-channel-name>
    </ytd-video-renderer>
  </body>`, "https://www.youtube.com/results?search_query=laptop", { responses: { hindiAudio01: hindiResponse("hindiAudio01") } });

  await sleep(1500);
  const card = env.document.getElementById("neutral-card");
  assert.equal(card.dataset.ycfState, "blocked", "card with Hindi audio should be hidden even with an English title");
  assert.equal(card.style.display, "none");
  assert.equal(card.classList.contains("ycf-pending"), false);
  assert.ok(env.fetched.some((url) => url.includes("/watch?v=hindiAudio01")), "content script fetches the watch page same-origin");
  assert.ok(env.audioCache.hindiAudio01 && env.audioCache.hindiAudio01.primarySpokenLanguage === "hi", "probe result is persisted through the background cache");
});

test("a card stays invisible until its audio probe resolves, then appears if allowed", async () => {
  const env = setupEnv(`<!doctype html><body>
    <ytd-video-renderer id="english-card">
      <a id="thumbnail" href="/watch?v=engAudio0001"><img src="x.jpg" alt=""></a>
      <a id="video-title-link" href="/watch?v=engAudio0001"><yt-formatted-string id="video-title">How to make pasta at home</yt-formatted-string></a>
      <ytd-channel-name><a href="/@homekitchen">Home Kitchen</a></ytd-channel-name>
    </ytd-video-renderer>
  </body>`, "https://www.youtube.com/results?search_query=pasta", { responses: { engAudio0001: englishResponse("engAudio0001") } });

  await sleep(1200);
  const card = env.document.getElementById("english-card");
  assert.equal(card.dataset.ycfState, "allowed");
  assert.equal(card.classList.contains("ycf-pending"), false, "allowed card should be revealed once audio is known");
});

test("cached audio results are reused without fetching the watch page again", async () => {
  const env = setupEnv(`<!doctype html><body>
    <ytd-video-renderer id="cached-card">
      <a id="thumbnail" href="/watch?v=cachedHi0001"><img src="x.jpg" alt=""></a>
      <a id="video-title-link" href="/watch?v=cachedHi0001"><yt-formatted-string id="video-title">Top 10 Gadgets 2026</yt-formatted-string></a>
      <ytd-channel-name><a href="/@gadgetzone">Gadget Zone</a></ytd-channel-name>
    </ytd-video-renderer>
  </body>`, "https://www.youtube.com/results?search_query=gadgets", {
    cache: { cachedHi0001: AudioMeta.extractAudioMeta(hindiResponse("cachedHi0001")) }
  });

  await sleep(1200);
  const card = env.document.getElementById("cached-card");
  assert.equal(card.dataset.ycfState, "blocked");
  assert.equal(card.style.display, "none");
  assert.equal(env.fetched.length, 0, "a cached result must not trigger a watch-page fetch");
});

test("direct watch-page URL plays normally while sidebar suggestions with Hindi audio are hidden", async () => {
  const env = setupEnv(`<!doctype html><body>
    <ytd-watch-metadata>
      <h1><yt-formatted-string>Best Laptop Review 2026 - Worth It?</yt-formatted-string></h1>
      <ytd-channel-name><a href="/@neutraltech">Neutral Tech</a></ytd-channel-name>
    </ytd-watch-metadata>
    <a class="ytp-next-button" id="next-btn" href="/watch?v=nextVideo123">Next</a>
    <div id="secondary">
      <ytd-compact-video-renderer id="side-indian">
        <a id="thumbnail" href="/watch?v=sideHindi001"><img src="x.jpg" alt=""></a>
        <a id="video-title" href="/watch?v=sideHindi001">Top 10 Gadgets 2026</a>
        <ytd-channel-name><a href="/@gadgetzone">Gadget Zone</a></ytd-channel-name>
      </ytd-compact-video-renderer>
      <ytd-compact-video-renderer id="side-us">
        <a id="thumbnail" href="/watch?v=sideEng0001"><img src="y.jpg" alt=""></a>
        <a id="video-title" href="/watch?v=sideEng0001">Best Laptop Review 2026</a>
        <ytd-channel-name><a href="/@ustech">US Tech</a></ytd-channel-name>
      </ytd-compact-video-renderer>
    </div>
  </body>`, "https://www.youtube.com/watch?v=wvid1234567", {
    responses: {
      sideHindi001: hindiResponse("sideHindi001"),
      sideEng0001: englishResponse("sideEng0001")
    }
  });

  let nextClicked = false;
  env.document.getElementById("next-btn").addEventListener("click", (event) => {
    event.preventDefault();
    nextClicked = true;
  });

  await sleep(1800);
  assert.equal(nextClicked, false, "a video opened by direct URL must keep playing");
  const sideIndian = env.document.getElementById("side-indian");
  const sideUs = env.document.getElementById("side-us");
  assert.equal(sideIndian.dataset.ycfState, "blocked", "Hindi-audio sidebar suggestion should be hidden");
  assert.equal(sideIndian.style.display, "none");
  assert.equal(sideUs.dataset.ycfState, "allowed");
  assert.equal(sideUs.style.display, "");
  assert.equal(sideUs.classList.contains("ycf-pending"), false);
});

test("audio probing has no per-page cap: the 27th card is still probed and blocked", async () => {
  let html = "<!doctype html><body>";
  const responses = {};
  for (let i = 0; i < 27; i += 1) {
    const id = "bulk" + String(i).padStart(7, "0");
    html += `<ytd-video-renderer id="card-${i}">
      <a id="thumbnail" href="/watch?v=${id}"><img src="x.jpg" alt=""></a>
      <a id="video-title-link" href="/watch?v=${id}"><yt-formatted-string id="video-title">Everyday Video Number ${i}</yt-formatted-string></a>
      <ytd-channel-name><a href="/@neutral${i}">Neutral Channel ${i}</a></ytd-channel-name>
    </ytd-video-renderer>`;
    responses[id] = i === 26 ? hindiResponse(id) : englishResponse(id);
  }
  html += "</body>";
  const env = setupEnv(html, "https://www.youtube.com/", { responses: responses });

  await sleep(2500);
  const last = env.document.getElementById("card-26");
  assert.equal(last.dataset.ycfState, "blocked", "cards beyond the old 24-lookup cap must still be probed");
  assert.equal(last.style.display, "none");
  assert.equal(env.document.getElementById("card-0").dataset.ycfState, "allowed");
});

test("pending cards show a loading placeholder instead of a blank hole", () => {
  const css = fs.readFileSync(path.join(ROOT, "content/content.css"), "utf8");
  assert.match(css, /\.ycf-pending\s*\{[^}]*position:\s*relative/, "placeholder overlay needs a positioning context");
  assert.match(css, /\.ycf-pending > \*\s*\{[^}]*visibility:\s*hidden/, "card content stays hidden while the probe runs");
  assert.match(css, /\.ycf-pending::before\s*\{[^}]*content:[^}]*background-image:\s*linear-gradient/, "skeleton overlay is drawn over the card");
  assert.match(css, /\.ycf-pending::after\s*\{[^}]*border-radius:\s*50%[^}]*border-top-color/, "spinner icon is drawn over the skeleton");
  assert.match(css, /@keyframes ycf-spin/, "spinner is animated");
  assert.doesNotMatch(css, /\.ycf-pending\s*\{[^}]*visibility:\s*hidden/, "the card itself must stay visible so the loading icon can render");
});

test("the loading placeholder stays on the card until the audio probe resolves", async () => {
  const env = setupEnv(`<!doctype html><body>
    <ytd-video-renderer id="loading-card">
      <a id="thumbnail" href="/watch?v=delayedVid01"><img src="x.jpg" alt=""></a>
      <a id="video-title-link" href="/watch?v=delayedVid01"><yt-formatted-string id="video-title">How to make pasta at home</yt-formatted-string></a>
      <ytd-channel-name><a href="/@homekitchen">Home Kitchen</a></ytd-channel-name>
    </ytd-video-renderer>
  </body>`, "https://www.youtube.com/results?search_query=pasta", {
    responses: { delayedVid01: englishResponse("delayedVid01") },
    delayMs: 900
  });

  await sleep(500);
  const card = env.document.getElementById("loading-card");
  assert.equal(card.classList.contains("ycf-pending"), true, "card shows the loading placeholder while the probe is in flight");
  assert.equal(card.dataset.ycfState, "allowed");

  await sleep(1300);
  assert.equal(card.classList.contains("ycf-pending"), false, "placeholder is replaced by the video content once verified");
});

test("a probe that keeps failing reveals the card instead of leaving it hidden forever", async () => {
  const env = setupEnv(`<!doctype html><body>
    <ytd-video-renderer id="broken-card">
      <a id="thumbnail" href="/watch?v=brokenVid001"><img src="x.jpg" alt=""></a>
      <a id="video-title-link" href="/watch?v=brokenVid001"><yt-formatted-string id="video-title">How to make pasta at home</yt-formatted-string></a>
      <ytd-channel-name><a href="/@homekitchen">Home Kitchen</a></ytd-channel-name>
    </ytd-video-renderer>
  </body>`, "https://www.youtube.com/results?search_query=pasta", { responses: { brokenVid001: "error" } });

  await sleep(3500);
  const card = env.document.getElementById("broken-card");
  assert.equal(card.dataset.ycfState, "allowed");
  assert.equal(card.classList.contains("ycf-pending"), false, "failed probe must not leave the card invisible");
  assert.equal(env.fetched.length, 2, "the probe is retried once before giving up");
});

test("a streamed watch page is parsed as soon as the player response arrives and the download is cancelled", async () => {
  const env = setupEnv(`<!doctype html><body>
    <ytd-video-renderer id="stream-card">
      <a id="thumbnail" href="/watch?v=streamHi0001"><img src="x.jpg" alt=""></a>
      <a id="video-title-link" href="/watch?v=streamHi0001"><yt-formatted-string id="video-title">Best Laptop Review 2026 - Worth It?</yt-formatted-string></a>
      <ytd-channel-name><a href="/@neutraltech">Neutral Tech</a></ytd-channel-name>
    </ytd-video-renderer>
  </body>`, "https://www.youtube.com/results?search_query=laptop", {
    responses: { streamHi0001: hindiResponse("streamHi0001") },
    streaming: true
  });

  await sleep(1500);
  const card = env.document.getElementById("stream-card");
  assert.equal(card.dataset.ycfState, "blocked", "streamed HTML is parsed into the same audio decision");
  assert.equal(card.style.display, "none");
  assert.ok(env.stream.cancelled >= 1, "the rest of the watch page download is cancelled once the player response is complete");
});

test("the audio probe is skipped when audio language cannot change the decision", async () => {
  const html = `<!doctype html><body>
    <ytd-video-renderer id="neutral-card">
      <a id="thumbnail" href="/watch?v=skipMode0001"><img src="x.jpg" alt=""></a>
      <a id="video-title-link" href="/watch?v=skipMode0001"><yt-formatted-string id="video-title">Best Laptop Review 2026 - Worth It?</yt-formatted-string></a>
      <ytd-channel-name><a href="/@neutraltech">Neutral Tech</a></ytd-channel-name>
    </ytd-video-renderer>
  </body>`;
  const responses = { skipMode0001: hindiResponse("skipMode0001") };

  // Channel mode ignores audio language entirely.
  const channelEnv = setupEnv(html, "https://www.youtube.com/results?search_query=laptop", { responses, settings: { mode: "channel" } });
  await sleep(900);
  assert.equal(channelEnv.document.getElementById("neutral-card").dataset.ycfState, "allowed");
  assert.equal(channelEnv.fetched.length, 0, "channel mode must not fetch watch pages");

  // Strict mode with India not blocked cannot act on Indian audio.
  const strictEnv = setupEnv(html, "https://www.youtube.com/results?search_query=laptop", {
    responses,
    settings: { mode: "strict", blockedCountries: ["CN", "PK"] }
  });
  await sleep(900);
  assert.equal(strictEnv.document.getElementById("neutral-card").dataset.ycfState, "allowed");
  assert.equal(strictEnv.fetched.length, 0, "strict mode without India blocked must not fetch watch pages");
});

test("a trusted channel is allowed without probing its audio", async () => {
  const env = setupEnv(`<!doctype html><body>
    <ytd-video-renderer id="trusted-card">
      <a id="thumbnail" href="/watch?v=trusted00001"><img src="x.jpg" alt=""></a>
      <a id="video-title-link" href="/watch?v=trusted00001"><yt-formatted-string id="video-title">Best Laptop Review 2026 - Worth It?</yt-formatted-string></a>
      <ytd-channel-name><a href="/@neutraltech">Neutral Tech</a></ytd-channel-name>
    </ytd-video-renderer>
  </body>`, "https://www.youtube.com/results?search_query=laptop", {
    responses: { trusted00001: hindiResponse("trusted00001") },
    settings: { trustedChannels: ["@neutraltech"] }
  });

  await sleep(900);
  const card = env.document.getElementById("trusted-card");
  assert.equal(card.dataset.ycfState, "allowed");
  assert.equal(card.classList.contains("ycf-pending"), false);
  assert.equal(env.fetched.length, 0, "trusted channels are never probed");
});
