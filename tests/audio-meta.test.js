const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const ROOT = path.join(__dirname, "..");
const AudioMeta = require("../utils/audio-meta.js");
const Detector = require("../content/country-detector.js");
const Filtering = require("../content/filtering-engine.js");
const Storage = require("../utils/storage.js");

function settings(overrides) {
  return Object.assign(Storage.createDefaultSettings(), overrides || {});
}

function run(meta, api, overrides) {
  const s = settings(overrides);
  const classification = Detector.classify(meta, api);
  const decision = Filtering.evaluate(classification, s, {
    channelKeys: [meta.channelId, meta.channelHandle, meta.channelKey, meta.channelName].filter(Boolean)
  });
  return { classification, decision };
}

function pageHtml(playerResponse) {
  return "<!doctype html><html><body><script>var ytInitialPlayerResponse = " +
    JSON.stringify(playerResponse) + ";</script></body></html>";
}

function dubbedHindiResponse() {
  return {
    videoId: "dub12345678",
    videoDetails: { videoId: "dub12345678", title: "My Best Purchases of 2026 - Tech Edition!", channelId: "UCneutral", author: "Neutral Tech" },
    captions: {
      playerCaptionsTracklistRenderer: {
        captionTracks: [
          { languageCode: "ar", kind: "asr" },
          { languageCode: "bn", kind: "asr" },
          { languageCode: "en", kind: "asr" },
          { languageCode: "hi", kind: "asr" }
        ]
      }
    },
    streamingData: {
      adaptiveFormats: [
        { audioTrack: { displayName: "Arabic", id: "ar.10", audioIsDefault: false, isAutoDubbed: true } },
        { audioTrack: { displayName: "English (US)", id: "en-US.10", audioIsDefault: true, isAutoDubbed: true } },
        { audioTrack: { displayName: "Hindi original", id: "hi.4", audioIsDefault: false } }
      ]
    }
  };
}

test("audio-meta: original Hindi track is detected even when English auto-dub is the default track", () => {
  const meta = AudioMeta.extractFromHtml(pageHtml(dubbedHindiResponse()));
  assert.equal(meta.videoId, "dub12345678");
  assert.deepEqual(meta.originalAudioLanguages, ["hi"]);
  assert.equal(meta.defaultAudioLanguage, "en");
  assert.deepEqual(meta.dubbedLanguages, ["ar", "en"]);
  assert.equal(meta.primarySpokenLanguage, "hi");
  assert.equal(meta.spokenSource, "audio-track");
  assert.equal(meta.spokenAmbiguous, false);
});

test("audio-meta: single-track videos fall back to the auto-caption language", () => {
  const hindi = AudioMeta.extractFromHtml(pageHtml({
    videoId: "asr12345678",
    videoDetails: { videoId: "asr12345678", title: "Xiaomi 18 Unboxing & First Look" },
    captions: { playerCaptionsTracklistRenderer: { captionTracks: [{ languageCode: "en-IN" }, { languageCode: "hi", kind: "asr" }] } }
  }));
  assert.equal(hindi.primarySpokenLanguage, "hi");
  assert.equal(hindi.spokenSource, "asr-captions");
  assert.equal(hindi.regionIndia, true);

  const english = AudioMeta.extractFromHtml(pageHtml({
    videoId: "eng12345678",
    videoDetails: { videoId: "eng12345678", title: "Never Gonna Give You Up" },
    captions: { playerCaptionsTracklistRenderer: { captionTracks: [{ languageCode: "en" }, { languageCode: "en", kind: "asr" }] } }
  }));
  assert.equal(english.primarySpokenLanguage, "en");
  assert.equal(english.spokenSource, "asr-captions");
  assert.equal(english.regionIndia, false);
});

test("audio-meta: manual captions only are treated as a weaker spoken-language hint", () => {
  const meta = AudioMeta.extractFromHtml(pageHtml({
    videoId: "cap12345678",
    videoDetails: { videoId: "cap12345678", title: "Manual Captions Only" },
    captions: { playerCaptionsTracklistRenderer: { captionTracks: [{ languageCode: "hi" }] } }
  }));
  assert.equal(meta.primarySpokenLanguage, "hi");
  assert.equal(meta.spokenSource, "captions");
});

test("audio-meta: caption-side defaultAudioTrackIndex names the original track when streaming formats are absent", () => {
  const response = {
    videoId: "defTrack001",
    videoDetails: { videoId: "defTrack001", title: "Budget Phone Review" },
    captions: {
      playerCaptionsTracklistRenderer: {
        captionTracks: [
          { languageCode: "ar", kind: "asr" },
          { languageCode: "en", kind: "asr" },
          { languageCode: "hi", kind: "asr" }
        ],
        audioTracks: [{ audioTrackId: "hi.4" }, { audioTrackId: "ar.10" }, { audioTrackId: "en-US.10" }],
        defaultAudioTrackIndex: 0
      }
    }
  };
  const meta = AudioMeta.extractFromHtml(pageHtml(response));
  assert.equal(meta.defaultAudioTrackId, "hi.4");
  assert.equal(meta.defaultAudioTrackLanguage, "hi");
  assert.deepEqual(meta.originalAudioLanguages, ["hi"]);
  assert.equal(meta.primarySpokenLanguage, "hi");
  assert.equal(meta.spokenSource, "audio-track");
  assert.equal(meta.spokenAmbiguous, false);

  const result = run({ videoId: "defTrack001", title: "Budget Phone Review", channelName: "Neutral Tech" }, { audioMeta: meta });
  assert.equal(result.decision.decision, "block");
  assert.equal(result.decision.status, "blocked-audio-language");
});

test("audio-meta: track language falls back to the display name when the id is missing", () => {
  const meta = AudioMeta.extractFromHtml(pageHtml({
    videoId: "nameOnly001",
    videoDetails: { videoId: "nameOnly001", title: "Neutral Title" },
    streamingData: {
      adaptiveFormats: [
        { audioTrack: { displayName: "English (US) original", audioIsDefault: true } },
        { audioTrack: { displayName: "Hindi original" } }
      ]
    }
  }));
  assert.deepEqual(meta.originalAudioLanguages, ["en", "hi"]);
  assert.equal(meta.primarySpokenLanguage, "en", "default track is preferred among original tracks");
  assert.equal(meta.spokenAmbiguous, true);
  assert.equal(AudioMeta.languageFromDisplayName("हिन्दी"), "hi");
  assert.equal(AudioMeta.languageFromDisplayName("Bangla"), "bn");
  assert.equal(AudioMeta.languageFromId("hi.4"), "hi");
  assert.equal(AudioMeta.languageFromId("und.4"), "");
});

test("audio-meta: a dub without the isAutoDubbed flag does not override the track labelled original", () => {
  const response = {
    videoId: "flagless001",
    videoDetails: { videoId: "flagless001", title: "Best Laptop Review 2026 - Worth It?", channelId: "UCneutral", author: "Neutral Tech" },
    streamingData: {
      adaptiveFormats: [
        { audioTrack: { id: "en-US.4", displayName: "English (US) original", audioIsDefault: true } },
        { audioTrack: { id: "hi.10", displayName: "Hindi", audioIsDefault: false } }
      ]
    },
    captions: { playerCaptionsTracklistRenderer: { captionTracks: [{ languageCode: "hi", kind: "asr" }, { languageCode: "en", kind: "asr" }] } }
  };
  const meta = AudioMeta.extractFromHtml(pageHtml(response));
  assert.deepEqual(meta.originalAudioLanguages, ["en"]);
  assert.deepEqual(meta.dubbedLanguages, ["hi"]);
  assert.equal(meta.primarySpokenLanguage, "en");
  assert.equal(meta.spokenSource, "audio-track");

  const result = run({ videoId: "flagless001", title: "Best Laptop Review 2026 - Worth It?", channelName: "Neutral Tech" }, { audioMeta: meta });
  assert.equal(result.decision.decision, "allow", "a Hindi auto-dub must not block an English-original video");
});

test("audio-meta: findPlayerResponseEnd reports completeness for streamed parsing", () => {
  const html = pageHtml(dubbedHindiResponse());
  const end = AudioMeta.findPlayerResponseEnd(html);
  assert.ok(end > 0 && end < html.length);
  assert.equal(AudioMeta.findPlayerResponseEnd(html.slice(0, end)), -1, "an incomplete object returns -1");
  assert.equal(AudioMeta.findPlayerResponseEnd("<html>nothing yet</html>"), -1);
});

test("audio-meta: extraction handles braces and quotes inside JSON strings", () => {
  const html = pageHtml({
    videoId: "esc12345678",
    videoDetails: { videoId: "esc12345678", title: 'Weird } title with "quotes" and {braces}' },
    captions: { playerCaptionsTracklistRenderer: { captionTracks: [{ languageCode: "hi", kind: "asr" }] } }
  });
  const meta = AudioMeta.extractFromHtml(html);
  assert.equal(meta.videoId, "esc12345678");
  assert.equal(meta.primarySpokenLanguage, "hi");
  assert.equal(AudioMeta.extractFromHtml("<html>no player response here</html>"), null);
});

test("English-titled video with Hindi audio is blocked even with neutral title and channel", () => {
  const meta = {
    videoId: "dub12345678",
    title: "My Best Purchases of 2026 - Tech Edition!",
    channelName: "Neutral Tech",
    channelId: "UCneutral"
  };
  const apiMeta = { audioMeta: AudioMeta.extractAudioMeta(dubbedHindiResponse()) };
  const result = run(meta, apiMeta);
  assert.equal(result.decision.decision, "block");
  assert.equal(result.decision.status, "blocked-audio-language");
  assert.equal(result.decision.matchedCountry, "IN");
  assert.equal(result.decision.matchedLanguage, "hi");
  assert.ok(result.classification.allEvidence.some((s) => s.id === "audio-track-language" && s.group === "audioLanguage"));
});

test("ASR-detected Hindi audio blocks, English audio does not", () => {
  const meta = { videoId: "asr12345678", title: "Xiaomi 18 Unboxing & First Look", channelName: "Neutral Tech" };
  const hindiApi = { audioMeta: AudioMeta.extractAudioMeta({
    videoId: "asr12345678",
    videoDetails: { videoId: "asr12345678", title: "Xiaomi 18 Unboxing & First Look" },
    captions: { playerCaptionsTracklistRenderer: { captionTracks: [{ languageCode: "hi", kind: "asr" }] } }
  }) };
  const hindi = run(meta, hindiApi);
  assert.equal(hindi.decision.decision, "block");
  assert.equal(hindi.decision.status, "blocked-audio-language");

  const englishApi = { audioMeta: AudioMeta.extractAudioMeta({
    videoId: "eng12345678",
    videoDetails: { videoId: "eng12345678", title: "How to make pasta at home" },
    captions: { playerCaptionsTracklistRenderer: { captionTracks: [{ languageCode: "en", kind: "asr" }] } }
  }) };
  const english = run({ videoId: "eng12345678", title: "How to make pasta at home", channelName: "Home Kitchen" }, englishApi);
  assert.equal(english.decision.decision, "allow");
});

test("audio language is ignored in channel mode but blocks in language mode", () => {
  const meta = { videoId: "dub12345678", title: "My Best Purchases of 2026", channelName: "Neutral Tech" };
  const apiMeta = { audioMeta: AudioMeta.extractAudioMeta(dubbedHindiResponse()) };
  const channel = run(meta, apiMeta, { mode: "channel" });
  assert.notEqual(channel.decision.decision, "block");
  const language = run(meta, apiMeta, { mode: "language" });
  assert.equal(language.decision.decision, "block");
  assert.equal(language.decision.status, "blocked-language");
  assert.equal(language.decision.matchedLanguage, "hi");
});

test("background audio cache stores parsed metadata and never fetches watch pages itself", async () => {
  const SCRIPTS = [
    "utils/logger.js",
    "utils/scoring.js",
    "data/countries.js",
    "data/language-map.js",
    "utils/storage.js",
    "utils/replacement.js",
    "background/service-worker.js"
  ];
  const store = {};
  let listener = null;
  const calls = { watch: 0 };
  const chrome = {
    runtime: {
      lastError: null,
      onMessage: { addListener(fn) { listener = fn; } },
      onInstalled: { addListener() {} },
      onStartup: { addListener() {} },
      getURL(p) { return "chrome-extension://test/" + p; },
      sendMessage() { throw new Error("not used"); }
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
    action: { setBadgeText() { return Promise.resolve(); }, setBadgeBackgroundColor() { return Promise.resolve(); }, setTitle() { return Promise.resolve(); } },
    tabs: { create() { return Promise.resolve(); } }
  };
  const sandbox = {
    chrome,
    URL,
    AbortController,
    setTimeout,
    clearTimeout,
    console: { debug() {}, info() {}, warn() {}, error() {}, log() {} },
    fetch: async (input) => {
      const url = String(input);
      if (url.includes("/watch?v=dub12345678")) {
        calls.watch += 1;
        return { ok: true, status: 200, text: async () => pageHtml(dubbedHindiResponse()) };
      }
      return { ok: false, status: 404, text: async () => "" };
    }
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  SCRIPTS.forEach((file) => {
    vm.runInContext(fs.readFileSync(path.join(ROOT, file), "utf8"), sandbox, { filename: file });
  });

  function send(type, payload) {
    return new Promise((resolve, reject) => {
      listener({ type, payload: payload || {} }, { tab: { id: 1 } }, (response) => {
        if (response && response.ok) resolve(response.data);
        else reject(new Error((response && response.error) || "Message failed"));
      });
    });
  }

  const first = await send("YCF_GET_AUDIO_META", { items: [{ videoId: "dub12345678" }, { videoId: "missing12345" }] });
  assert.equal(first.items.dub12345678, undefined, "cache starts empty");
  assert.equal(first.items.missing12345, undefined);
  assert.equal(calls.watch, 0, "the background worker must not fetch watch pages (anonymous fetches get rate-limited)");

  const parsed = AudioMeta.extractAudioMeta(dubbedHindiResponse());
  const saved = await send("YCF_SAVE_AUDIO_META", { items: { dub12345678: parsed, bogus: null } });
  assert.equal(saved.saved, 1);
  assert.equal(calls.watch, 0);

  const second = await send("YCF_GET_AUDIO_META", { items: [{ videoId: "dub12345678" }, { videoId: "missing12345" }] });
  assert.equal(second.items.dub12345678.primarySpokenLanguage, "hi");
  assert.equal(second.items.dub12345678.spokenSource, "audio-track");
  assert.deepEqual(second.items.dub12345678.originalAudioLanguages, ["hi"]);
  assert.equal(second.items.dub12345678.defaultAudioLanguage, "en");
  assert.equal(second.items.missing12345, undefined);
  assert.equal(calls.watch, 0, "reading from cache must not trigger a fetch");
});
