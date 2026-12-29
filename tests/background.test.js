const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");
const SCRIPTS = [
  "utils/logger.js",
  "utils/scoring.js",
  "data/countries.js",
  "data/language-map.js",
  "utils/storage.js",
  "utils/replacement.js",
  "background/service-worker.js"
];

const VIDEO_DB = {
  vidUS1: {
    id: "vidUS1", snippet: { title: "Best Laptop Review 2026", description: "A detailed laptop review from our Austin studio.", tags: ["laptop", "review"], categoryId: "28", defaultAudioLanguage: "en", publishedAt: "2026-01-01T00:00:00Z", channelId: "UCus", channelTitle: "US Tech" }, contentDetails: { duration: "PT10M" }, topicDetails: { topicCategories: ["https://en.wikipedia.org/wiki/Technology"] }, statistics: { viewCount: "1000" }
  },
  vidIN1: {
    id: "vidIN1", snippet: { title: "Hindi Laptop Review", description: "Laptop review in Hindi.", tags: ["laptop"], categoryId: "28", defaultAudioLanguage: "hi", publishedAt: "2026-01-01T00:00:00Z", channelId: "UCin", channelTitle: "Hindi Tech" }, contentDetails: { duration: "PT8M" }, topicDetails: { topicCategories: [] }, statistics: { viewCount: "9000" }
  },
  candUS1: {
    id: "candUS1", snippet: { title: "Best Laptop Review 2026", description: "Laptop review from a US channel.", tags: ["laptop", "review"], categoryId: "28", defaultAudioLanguage: "en", publishedAt: "2026-02-01T00:00:00Z", channelId: "UCcandUS", channelTitle: "American Tech" }, contentDetails: { duration: "PT9M" }, topicDetails: { topicCategories: [] }, statistics: { viewCount: "500" }
  },
  candIN1: {
    id: "candIN1", snippet: { title: "Laptop Review in Hindi", description: "Laptop review.", tags: ["laptop"], categoryId: "28", defaultAudioLanguage: "hi", publishedAt: "2026-02-01T00:00:00Z", channelId: "UCcandIN", channelTitle: "Bharat Tech" }, contentDetails: { duration: "PT9M" }, topicDetails: { topicCategories: [] }, statistics: { viewCount: "50000" }
  },
  candUnknown1: {
    id: "candUnknown1", snippet: { title: "Laptop Review Mystery", description: "Laptop review with no country metadata.", tags: ["laptop", "review"], categoryId: "28", defaultAudioLanguage: "en", publishedAt: "2026-02-01T00:00:00Z", channelId: "UCcandUnknown", channelTitle: "Mystery Tech" }, contentDetails: { duration: "PT7M" }, topicDetails: { topicCategories: [] }, statistics: { viewCount: "100" }
  }
};

const CHANNEL_DB = {
  UCus: { id: "UCus", snippet: { title: "US Tech", description: "Tech tutorials based in Austin, Texas.", country: "US", customUrl: "@ustech" }, brandingSettings: { channel: { country: "US" } }, topicDetails: { topicCategories: [] } },
  UCin: { id: "UCin", snippet: { title: "Hindi Tech", description: "Indian tech channel based in Mumbai.", country: "IN", customUrl: "@hinditech" }, brandingSettings: { channel: { country: "IN" } }, topicDetails: { topicCategories: [] } },
  UCcandUS: { id: "UCcandUS", snippet: { title: "American Tech", description: "Laptop reviews from Chicago.", country: "US", customUrl: "@americantech" }, brandingSettings: { channel: { country: "US" } }, topicDetails: { topicCategories: [] } },
  UCcandIN: { id: "UCcandIN", snippet: { title: "Bharat Tech", description: "Indian tech channel based in Delhi.", country: "IN", customUrl: "@bharattechnology" }, brandingSettings: { channel: { country: "IN" } }, topicDetails: { topicCategories: [] } },
  UCcandUnknown: { id: "UCcandUnknown", snippet: { title: "Mystery Tech", description: "We make laptop videos.", customUrl: "@mysterytech" }, brandingSettings: { channel: {} }, topicDetails: { topicCategories: [] } }
};

function createHarness() {
  const store = {};
  let messageListener = null;
  const calls = { videos: 0, channels: 0, search: 0, total: 0 };
  const chrome = {
    runtime: {
      lastError: null,
      onMessage: { addListener(fn) { messageListener = fn; } },
      onInstalled: { addListener() {} },
      onStartup: { addListener() {} },
      getURL(p) { return "chrome-extension://test/" + p; },
      sendMessage() { throw new Error("not used in background"); }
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
    action: {
      setBadgeText() { return Promise.resolve(); },
      setBadgeBackgroundColor() { return Promise.resolve(); },
      setTitle() { return Promise.resolve(); }
    },
    tabs: { create() { return Promise.resolve(); } }
  };

  function jsonResponse(obj, ok = true, status = 200) {
    return { ok, status, json: async () => obj };
  }

  async function mockFetch(input) {
    calls.total += 1;
    const url = new URL(String(input));
    const params = url.searchParams;
    if (url.pathname.endsWith("/videos")) {
      if (params.get("part") === "id" && params.get("id") === "dQw4w9WgXcQ") {
        return jsonResponse({ items: [{ id: "dQw4w9WgXcQ" }] });
      }
      calls.videos += 1;
      const ids = (params.get("id") || "").split(",").filter(Boolean);
      return jsonResponse({ items: ids.map((id) => VIDEO_DB[id]).filter(Boolean) });
    }
    if (url.pathname.endsWith("/channels")) {
      calls.channels += 1;
      const forHandle = params.get("forHandle");
      if (forHandle) {
        const found = Object.values(CHANNEL_DB).find((c) => c.snippet.customUrl && c.snippet.customUrl.toLowerCase() === forHandle.toLowerCase());
        return jsonResponse({ items: found ? [found] : [] });
      }
      const ids = (params.get("id") || "").split(",").filter(Boolean);
      return jsonResponse({ items: ids.map((id) => CHANNEL_DB[id]).filter(Boolean) });
    }
    if (url.pathname.endsWith("/search")) {
      calls.search += 1;
      return jsonResponse({
        items: [
          { id: { videoId: "candUS1" }, snippet: { title: "Best Laptop Review 2026", channelId: "UCcandUS" } },
          { id: { videoId: "candIN1" }, snippet: { title: "Laptop Review in Hindi", channelId: "UCcandIN" } },
          { id: { videoId: "candUnknown1" }, snippet: { title: "Laptop Review Mystery", channelId: "UCcandUnknown" } }
        ]
      });
    }
    return jsonResponse({ error: { message: "not found" } }, false, 404);
  }

  const sandbox = {
    chrome,
    fetch: mockFetch,
    URL,
    AbortController,
    setTimeout,
    clearTimeout,
    console: { debug() {}, info() {}, warn() {}, error() {}, log() {} }
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  SCRIPTS.forEach((file) => {
    const code = fs.readFileSync(path.join(ROOT, file), "utf8");
    vm.runInContext(code, sandbox, { filename: file });
  });

  function send(type, payload) {
    return new Promise((resolve, reject) => {
      if (!messageListener) { reject(new Error("No message listener registered")); return; }
      const returned = messageListener({ type, payload: payload || {} }, { tab: { id: 7 } }, (response) => {
        if (response && response.ok) resolve(response.data);
        else { const err = new Error((response && response.error) || "Message failed"); err.code = response && response.code; reject(err); }
      });
      if (returned !== true) { /* synchronous handler still resolves via callback */ }
    });
  }

  return { send, store, calls, chrome };
}

test("background service worker: settings, stats, review, API, metadata and replacement search", async () => {
  const h = createHarness();

  const defaults = await h.send("YCF_GET_SETTINGS");
  assert.equal(defaults.mode, "strict");
  assert.deepEqual(Array.from(defaults.blockedCountries), ["IN"]);
  assert.ok(defaults.allowedCountries.includes("US"));

  const updated = await h.send("YCF_UPDATE_SETTINGS", { patch: { mode: "channel", confidenceThreshold: 0.7 } });
  assert.equal(updated.mode, "channel");
  assert.equal(updated.confidenceThreshold, 0.7);

  await h.send("YCF_STATS_EVENT", { events: [
    { type: "scan" }, { type: "block", country: "IN", language: "hi" }, { type: "replace" },
    { type: "allow" }, { type: "scan" }, { type: "block", country: "", language: "hi" },
    { type: "uncertain" }, { type: "unknown" }
  ] });
  const stats = await h.send("YCF_GET_STATS");
  assert.equal(stats.scanned, 2);
  assert.equal(stats.blocked, 2);
  assert.equal(stats.replaced, 1);
  assert.equal(stats.allowed, 1);
  assert.equal(stats.uncertain, 1);
  assert.equal(stats.unknown, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(stats.blockedByCountry)), { IN: 1 });
  assert.deepEqual(JSON.parse(JSON.stringify(stats.blockedByLanguage)), { hi: 2 });

  await h.send("YCF_ADD_REVIEW", { item: { videoId: "rev1", title: "Maybe Indian", channelName: "Maybe Channel", channelKey: "UCreview", indiaProbability: 0.55, confidence: 0.4, reason: "Mixed signals", evidence: [{ label: "Language: Hindi" }] } });
  let queue = await h.send("YCF_GET_REVIEW_QUEUE");
  assert.equal(queue.length, 1);
  let action = await h.send("YCF_REVIEW_ACTION", { videoId: "rev1", action: "trust", channelKey: "UCreview" });
  assert.ok(action.settings.trustedChannels.includes("ucreview"));
  assert.equal(action.queue.length, 0);
  await h.send("YCF_ADD_REVIEW", { item: { videoId: "rev2", title: "Bad Channel Video", channelName: "Bad Channel", channelKey: "UCbad" } });
  action = await h.send("YCF_REVIEW_ACTION", { videoId: "rev2", action: "block", channelKey: "UCbad" });
  assert.ok(action.settings.blockedChannels.includes("ucbad"));
  assert.equal(action.queue.length, 0);

  const validation = await h.send("YCF_VALIDATE_API_KEY", { apiKey: "test-api-key" });
  assert.equal(validation.valid, true);
  const withKey = await h.send("YCF_GET_SETTINGS");
  assert.equal(withKey.apiKey, undefined);
  assert.equal(withKey.apiConfigured, true);
  assert.equal(h.store["ycf_api_key"], "test-api-key");

  const meta = await h.send("YCF_GET_METADATA", { items: [
    { key: "vidUS1", videoId: "vidUS1" },
    { key: "vidIN1", videoId: "vidIN1" }
  ] });
  assert.equal(meta.error, null);
  assert.equal(meta.items.vidUS1.channelCountry, "US");
  assert.equal(meta.items.vidUS1.channelDescription, "Tech tutorials based in Austin, Texas.");
  assert.equal(meta.items.vidUS1.defaultAudioLanguage, "en");
  assert.equal(meta.items.vidIN1.channelCountry, "IN");
  assert.equal(meta.items.vidIN1.channelHandle, "@hinditech");

  const callsAfterFirst = h.calls.videos;
  const metaCached = await h.send("YCF_GET_METADATA", { items: [{ key: "vidUS1", videoId: "vidUS1" }, { key: "vidIN1", videoId: "vidIN1" }] });
  assert.equal(metaCached.items.vidUS1.channelCountry, "US");
  assert.equal(h.calls.videos, callsAfterFirst, "second metadata request should be served from cache");

  await h.send("YCF_UPDATE_SETTINGS", { patch: { mode: "strict", topicMatchedReplacement: true } });
  const replacements = await h.send("YCF_GET_REPLACEMENTS", {
    title: "Best Laptop Review 2026",
    keywords: ["laptop", "review"],
    categoryId: "28",
    excludeIds: ["vidUS1"],
    excludeChannelId: "UCus",
    allowNetwork: true
  });
  assert.equal(replacements.error, null);
  assert.equal(replacements.apiUsed, true);
  const ids = replacements.candidates.map((c) => c.videoId);
  assert.ok(ids.includes("candUS1"));
  assert.ok(!ids.includes("candIN1"), "blocked-country candidate must be filtered out");
  assert.ok(ids.includes("candUnknown1"));
  assert.equal(replacements.candidates[0].videoId, "candUS1");
  assert.equal(replacements.candidates[0].verified, true);
  const unknown = replacements.candidates.find((c) => c.videoId === "candUnknown1");
  assert.equal(unknown.verified, false);
  assert.ok(h.calls.search >= 1);

  const second = await h.send("YCF_GET_REPLACEMENTS", {
    title: "Best Laptop Review 2026",
    keywords: ["laptop", "review"],
    categoryId: "28",
    excludeIds: ["vidUS1", "candUS1"],
    excludeChannelId: "UCus",
    allowNetwork: true
  });
  assert.ok(!second.candidates.some((c) => c.videoId === "candUS1"), "used replacement must not be returned again");
  assert.ok(second.candidates.some((c) => c.videoId === "candUnknown1"));

  await h.send("YCF_UPDATE_SETTINGS", { patch: { unknownPolicy: "hide" } });
  const third = await h.send("YCF_GET_REPLACEMENTS", {
    title: "Best Laptop Review 2026",
    keywords: ["laptop", "review"],
    categoryId: "28",
    excludeIds: ["vidUS1", "candUS1"],
    excludeChannelId: "UCus",
    allowNetwork: true
  });
  assert.ok(!third.candidates.some((c) => c.videoId === "candUnknown1"), "unverified candidate must be rejected when unknown policy is hide");

  const resetStats = await h.send("YCF_RESET_STATS");
  assert.equal(resetStats.blocked, 0);
  assert.equal(resetStats.scanned, 0);

  const cleared = await h.send("YCF_CLEAR_CACHES");
  assert.equal(cleared, true);
  const metaAfterClear = await h.send("YCF_GET_METADATA", { items: [{ key: "vidUS1", videoId: "vidUS1" }] });
  assert.equal(metaAfterClear.items.vidUS1.channelCountry, "US");

  // API key can be removed without touching local settings.
  const removedKey = await h.send("YCF_REMOVE_API_KEY");
  assert.equal(removedKey.apiConfigured, false);
  assert.equal(h.store["ycf_api_key"], undefined);
  const callsBefore = h.calls.total;
  const noKeyMeta = await h.send("YCF_GET_METADATA", { items: [{ key: "vidUS1", videoId: "vidUS1" }] });
  assert.equal(noKeyMeta.items.vidUS1.channelCountry, "US", "cached metadata remains usable after removing the key");
  assert.equal(h.calls.total, callsBefore, "no API calls are made after removing the key");
});

test("background service worker rejects unknown message types and invalid review actions", async () => {
  const h = createHarness();
  await assert.rejects(() => h.send("YCF_DOES_NOT_EXIST"), /Unknown message type/);
  await assert.rejects(() => h.send("YCF_REVIEW_ACTION", { videoId: "x", action: "nonsense" }), /Unknown review action/);
});
