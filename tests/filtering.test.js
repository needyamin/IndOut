const test = require("node:test");
const assert = require("node:assert/strict");
const Detector = require("../content/country-detector.js");
const Filtering = require("../content/filtering-engine.js");
const Storage = require("../utils/storage.js");

function settings(overrides) {
  return Object.assign(Storage.createDefaultSettings(), overrides || {});
}

function run(meta, api, overrides, extra) {
  const s = settings(overrides);
  const classification = Detector.classify(meta, api);
  const decision = Filtering.evaluate(classification, s, Object.assign({
    channelKeys: [meta.channelId, meta.channelHandle, meta.channelKey, meta.channelName].filter(Boolean)
  }, extra || {}));
  return { classification, decision };
}

const US_TRAVEL = {
  videoId: "travel1",
  title: "Indian Street Food in Mumbai",
  channelName: "Travel With Mark",
  channelId: "UCtravel",
  description: "Exploring Mumbai street food."
};

test("API channel country India is authoritative and blocks in strict and channel modes", () => {
  const strict = run({ videoId: "v1", title: "Morning Routine", channelName: "Daily Life", channelId: "UCin" }, {
    channelCountry: "IN", channelDescription: "We post weekly videos.", defaultAudioLanguage: "en"
  });
  assert.equal(strict.classification.detectedCountry.code, "IN");
  assert.equal(strict.classification.channelCountryConfidence, 0.95);
  assert.equal(strict.decision.decision, "block");
  assert.equal(strict.decision.status, "blocked-country");

  const channel = run({ videoId: "v1", title: "Morning Routine", channelName: "Daily Life", channelId: "UCin" }, {
    channelCountry: "IN"
  }, { mode: "channel" });
  assert.equal(channel.decision.decision, "block");
  assert.equal(channel.decision.status, "blocked-country");
});

test("API channel country US allows a video that merely talks about India", () => {
  const result = run({
    videoId: "v2", title: "How to earn money online in India", channelName: "Tech With Raj", channelId: "UCus",
    description: "In this video we talk about earning money online in India."
  }, {
    channelCountry: "US", channelDescription: "Tech tutorials based in Austin, Texas.", defaultAudioLanguage: "en"
  });
  assert.equal(result.classification.detectedCountry.code, "US");
  assert.equal(result.decision.decision, "allow");
  assert.equal(result.decision.status, "allowed-country");
});

test("language alone is never a confident country block, but is hidden by default", () => {
  const meta = { videoId: "v3", title: "Morning News Update", channelName: "Daily Updates", channelId: "UCgeneric" };
  const api = { defaultAudioLanguage: "hi" };
  const strict = run(meta, api);
  assert.ok(strict.classification.indiaProbability >= 0.65);
  assert.ok(strict.classification.confidence < 0.45);
  // Default uncertain policy is "hide": the video is hidden as uncertain
  // (not as a confident blocked-country match).
  assert.equal(strict.decision.decision, "block");
  assert.equal(strict.decision.status, "uncertain");
  assert.equal(strict.decision.matchedCountry, "IN");

  const review = run(meta, api, { uncertainPolicy: "review" });
  assert.equal(review.decision.decision, "review");
  assert.equal(review.decision.status, "uncertain");

  const channel = run(meta, api, { mode: "channel" });
  assert.equal(channel.decision.decision, "allow");
  assert.equal(channel.decision.status, "unknown");

  const language = run(meta, api, { mode: "language" });
  assert.equal(language.decision.decision, "block");
  assert.equal(language.decision.status, "blocked-language");
  assert.equal(language.decision.matchedLanguage, "hi");
});

test("Indian script plus language evidence blocks in strict mode but language is ignored in channel mode", () => {
  const meta = { videoId: "v4", title: "भारत की ताज़ा खबरें", channelName: "News Daily", channelId: "UCnews" };
  const api = { defaultAudioLanguage: "hi" };
  const strict = run(meta, api);
  assert.equal(strict.decision.decision, "block");
  assert.ok(strict.classification.independentGroups.includes("script"));
  assert.ok(strict.classification.independentGroups.includes("language"));

  const channel = run(meta, api, { mode: "channel" });
  assert.equal(channel.decision.decision, "allow");
  assert.equal(channel.decision.status, "unknown");
});

test("travel vlog about India is not blocked when the channel is based in the US", () => {
  const us = run(US_TRAVEL, {
    channelCountry: "US", channelDescription: "Travel videos. Based in New York, USA.", defaultAudioLanguage: "en"
  });
  assert.equal(us.decision.decision, "allow");
  assert.equal(us.classification.detectedCountry.code, "US");

  const unknown = run(US_TRAVEL, {
    channelDescription: "Travel videos. Based in New York, USA.", defaultAudioLanguage: "en"
  });
  assert.equal(unknown.decision.status, "uncertain");
  assert.equal(unknown.decision.decision, "block");
  const unknownReview = run(US_TRAVEL, {
    channelDescription: "Travel videos. Based in New York, USA.", defaultAudioLanguage: "en"
  }, { uncertainPolicy: "review" });
  assert.equal(unknownReview.decision.decision, "review");
  assert.notEqual(unknownReview.decision.decision, "block");
});

test("uncertain policy allow / review / hide is respected", () => {
  const allow = run(US_TRAVEL, { channelDescription: "Travel videos. Based in New York, USA.", defaultAudioLanguage: "en" }, { uncertainPolicy: "allow" });
  assert.equal(allow.decision.decision, "allow");
  assert.equal(allow.decision.review, false);
  const review = run(US_TRAVEL, { channelDescription: "Travel videos. Based in New York, USA.", defaultAudioLanguage: "en" }, { uncertainPolicy: "review" });
  assert.equal(review.decision.decision, "review");
  assert.equal(review.decision.review, true);
  const hide = run(US_TRAVEL, { channelDescription: "Travel videos. Based in New York, USA.", defaultAudioLanguage: "en" }, { uncertainPolicy: "hide" });
  assert.equal(hide.decision.decision, "block");
});

test("channel mode does not confidently block a generic channel just because its name and video use Hindi", () => {
  const meta = { videoId: "v5", title: "Best Budget Phone Review", channelName: "Hindi Tech", channelId: "UChindi" };
  const api = { defaultAudioLanguage: "hi" };
  const channel = run(meta, api, { mode: "channel" });
  // A single medium channel-name term only reaches the uncertain band; it is
  // never a confident country block.
  assert.notEqual(channel.decision.status, "blocked-country");
  assert.notEqual(channel.decision.status, "blocked-channel");
  assert.equal(channel.classification.channelIndiaProbability < 0.65 || channel.classification.channelConfidence < 0.45, true);
  const review = run(meta, api, { mode: "channel", uncertainPolicy: "review" });
  assert.equal(review.decision.decision, "review");
});

test("channel mode blocks a channel that self-identifies as Indian", () => {
  const meta = { videoId: "v6", title: "My Morning Routine", channelName: "Life With Priya", channelId: "UCpriya" };
  const api = { channelDescription: "Namaste doston! I am an Indian YouTuber based in Mumbai. New videos every week." };
  const channel = run(meta, api, { mode: "channel" });
  assert.equal(channel.classification.channelSelfId, true);
  assert.equal(channel.decision.decision, "block");
  const strict = run(meta, api);
  assert.equal(strict.decision.decision, "block");
});

test("channel mode leaves a weak channel-description-only signal for review", () => {
  const meta = { videoId: "v7", title: "Easy Dinner Ideas", channelName: "Home Kitchen", channelId: "UCkitchen" };
  const api = { channelDescription: "Indian food recipes and kitchen tips for busy people." };
  const channel = run(meta, api, { mode: "channel", uncertainPolicy: "review" });
  assert.notEqual(channel.decision.decision, "block");
  assert.ok(["review", "allow"].includes(channel.decision.decision));
});

test("language mode blocks independently of country and ignores trusted channel overrides", () => {
  const meta = { videoId: "v8", title: "Tech Review", channelName: "Global Tech", channelId: "UCglobal" };
  const api = { channelCountry: "US", defaultAudioLanguage: "hi" };
  const result = run(meta, api, { mode: "language", trustedChannels: ["ucglobal"], allowedCountries: ["US"] });
  assert.equal(result.decision.decision, "block");
  assert.equal(result.decision.status, "blocked-language");
});

test("language mode respects a customized language blacklist", () => {
  const meta = { videoId: "v9", title: "Tokyo Ramen Guide", channelName: "Tokyo Eats", channelId: "UCtokyo" };
  const api = { defaultAudioLanguage: "ja", channelCountry: "JP" };
  const blocked = run(meta, api, { mode: "language", blockedLanguages: ["ja"] });
  assert.equal(blocked.decision.decision, "block");
  const allowed = run(meta, api, { mode: "language", blockedLanguages: ["hi"] });
  assert.equal(allowed.decision.decision, "allow");
  assert.equal(allowed.decision.status, "allowed-language");
});

test("unknown and unclassified videos follow the configured policy", () => {
  const meta = { videoId: "v10", title: "Relaxing Piano Music", channelName: "Ambient Sounds", channelId: "UCambient" };
  const allow = run(meta, {}, { unknownPolicy: "allow" });
  assert.equal(allow.decision.decision, "allow");
  assert.equal(allow.decision.status, "unclassified");
  const review = run(meta, {}, { unknownPolicy: "review" });
  assert.equal(review.decision.decision, "review");
  const hide = run(meta, {}, { unknownPolicy: "hide" });
  assert.equal(hide.decision.decision, "block");
});

test("raising the threshold turns a borderline block into an uncertain match (hidden by default)", () => {
  const meta = { videoId: "v11", title: "भारत की ताज़ा खबरें", channelName: "News Daily", channelId: "UCnews" };
  const api = { defaultAudioLanguage: "hi" };
  const low = run(meta, api, { confidenceThreshold: 0.65 });
  assert.equal(low.decision.decision, "block");
  const high = run(meta, api, { confidenceThreshold: 0.95, uncertainPolicy: "review" });
  assert.equal(high.decision.decision, "review");
  const highDefault = run(meta, api, { confidenceThreshold: 0.95 });
  assert.equal(highDefault.decision.decision, "block");
  assert.equal(highDefault.decision.status, "uncertain");
});

test("allowlist enforcement: other countries off blocks known but non-allowed countries", () => {
  const meta = { videoId: "v12", title: "Tokyo Ramen Guide", channelName: "Tokyo Eats", channelId: "UCtokyo" };
  const api = { channelCountry: "JP", channelDescription: "We are based in Tokyo, Japan.", defaultAudioLanguage: "ja" };
  const allowed = run(meta, api, { allowOtherCountries: true, allowedCountries: ["US"] });
  assert.equal(allowed.decision.decision, "allow");
  const blocked = run(meta, api, { allowOtherCountries: false, allowedCountries: ["US"] });
  assert.equal(blocked.decision.decision, "block");
  assert.equal(blocked.decision.status, "not-allowed-country");
});

test("Japanese script and location are detected as Japan without falsely blocking", () => {
  const meta = { videoId: "v13", title: "東京で人気のラーメン店5選", channelName: "Tokyo Food Guide", channelId: "UCjapan" };
  const api = { channelDescription: "We are based in Tokyo, Japan.", defaultAudioLanguage: "ja" };
  const result = run(meta, api);
  assert.equal(result.classification.detectedCountry.code, "JP");
  assert.equal(result.decision.decision, "allow");
});

test("Tamil regional-language content is blocked in strict mode when evidence supports Indian origin", () => {
  const meta = { videoId: "v14", title: "சிறந்த தமிழ் பாடல் தொகுப்பு", channelName: "Tamil Music", channelId: "UCtamil" };
  const api = { defaultAudioLanguage: "ta" };
  const result = run(meta, api);
  assert.equal(result.classification.primaryLanguage, "ta");
  assert.equal(result.decision.decision, "block");
});

test("Hinglish alone without channel evidence is uncertain and hidden by default, reviewable on request", () => {
  const meta = {
    videoId: "v15", title: "Mobile se paise kaise kamaye | Full guide", channelName: "Tech With Raj", channelId: "UCraj",
    description: "Aaj hum jaanenge ki mobile se paise kaise kamaye ja sakte hain."
  };
  const result = run(meta, {}, { uncertainPolicy: "review" });
  assert.equal(result.decision.decision, "review");
  assert.notEqual(result.decision.decision, "block");
  const defaultResult = run(meta, {});
  assert.equal(defaultResult.decision.decision, "block");
  assert.equal(defaultResult.decision.status, "uncertain");
});

test("a channel detected as a blocked country is blocked for all its videos in every country mode", () => {
  const detectedChannels = { ucindianchannel: { country: "IN", ts: 1 } };
  const meta = { videoId: "v19", title: "Relaxing Piano Music", channelName: "Some Channel", channelId: "UCindianChannel" };
  for (const mode of ["strict", "channel"]) {
    const blocked = run(meta, {}, { mode }, { detectedChannels });
    assert.equal(blocked.decision.decision, "block");
    assert.equal(blocked.decision.status, "blocked-channel");
    assert.equal(blocked.decision.matchedCountry, "IN");
  }

  // Trusted channels still win over the automatic memory.
  const trusted = run(meta, {}, { trustedChannels: ["ucindianchannel"] }, { detectedChannels });
  assert.equal(trusted.decision.decision, "allow");
  assert.equal(trusted.decision.status, "trusted-channel");

  // Language mode ignores country/channel memory.
  const language = run(meta, {}, { mode: "language" }, { detectedChannels });
  assert.notEqual(language.decision.status, "blocked-channel");

  // Once the country is no longer blocked, the remembered channel passes again.
  const unblocked = run(meta, {}, { blockedCountries: [] }, { detectedChannels });
  assert.equal(unblocked.decision.decision, "allow");
});

test("user channel overrides apply in country modes", () => {
  const indianMeta = { videoId: "v16", title: "भारत की ताज़ा खबरें", channelName: "News Daily", channelId: "UCnews" };
  const trusted = run(indianMeta, { channelCountry: "IN", defaultAudioLanguage: "hi" }, { trustedChannels: ["ucnews"] });
  assert.equal(trusted.decision.decision, "allow");
  assert.equal(trusted.decision.status, "trusted-channel");

  const usMeta = { videoId: "v17", title: "Tech Tips", channelName: "US Tech", channelId: "UCustech" };
  const blocked = run(usMeta, { channelCountry: "US" }, { blockedChannels: ["ucustech"] });
  assert.equal(blocked.decision.decision, "block");
  assert.equal(blocked.decision.status, "user-blocked-channel");
});

test("disabled or paused settings always allow", () => {
  const meta = { videoId: "v18", title: "भारत की ताज़ा खबरें", channelName: "News Daily", channelId: "UCnews" };
  const disabled = run(meta, { channelCountry: "IN" }, { enabled: false });
  assert.equal(disabled.decision.decision, "allow");
  assert.equal(disabled.decision.status, "paused");
  const paused = run(meta, { channelCountry: "IN" }, { paused: true });
  assert.equal(paused.decision.decision, "allow");
});

test("Latin-script Hindi song titles, Bengali script titles and weak India signals are blocked", () => {
  const song = run({ videoId: "h1", title: "New Hindi Song | Dil Tujhko Pukare", channelName: "Music Label" }, {});
  assert.equal(song.decision.decision, "block");
  assert.equal(song.decision.matchedCountry, "IN");

  const bengali = run({ videoId: "h2", title: "ভারতের নতুন সংসদ ভবন উদ্বোধন", channelName: "News Channel" }, {});
  assert.equal(bengali.decision.decision, "block");
  assert.ok(bengali.classification.independentGroups.includes("script"));

  const devanagari = run({ videoId: "h3", title: "चांद सितारे | Short Video", channelName: "Music" }, {});
  assert.equal(devanagari.decision.decision, "block");

  // Low-confidence India evidence used to fall through to "unclassified"
  // (allowed). It must now be hidden (uncertain or stronger), never allowed.
  const weak = run({ videoId: "h4", title: "Mera pehla vlog | Delhi se Mumbai ka safar", channelName: "Rahul Vlogs" }, {});
  assert.equal(weak.decision.decision, "block");
  assert.equal(weak.decision.matchedCountry, "IN");
  assert.ok(["uncertain", "blocked-country"].includes(weak.decision.status));

  // A title-only weak India signal without any channel/name evidence still
  // follows the uncertain policy (hidden by default).
  const titleOnly = run({ videoId: "h4b", title: "Delhi se Mumbai ka safar", channelName: "Travel Diaries" }, {});
  assert.equal(titleOnly.decision.decision, "block");
  assert.equal(titleOnly.decision.status, "uncertain");

  // Neutral English videos still pass as unclassified/allowed.
  const neutral = run({ videoId: "h5", title: "How to make pasta at home", channelName: "Home Kitchen" }, {});
  assert.equal(neutral.decision.decision, "allow");
  assert.equal(neutral.decision.status, "unclassified");
});

test("Indian music label channels block their videos even with a Latin-script title", () => {
  const result = run({
    videoId: "h6", title: "Kesariya Full Video Song | Brahmastra | Ranbir Kapoor, Alia Bhatt",
    channelName: "Sony Music India"
  }, {});
  assert.equal(result.decision.decision, "block");
  assert.equal(result.decision.matchedCountry, "IN");
});

test("hashtag-compounded Hindi terms in Shorts shelf titles are detected without a channel name", () => {
  const indian = run({ videoId: "tag1", title: "Kanjoos Padosan🤣 #shorts #kanjoos #hindicomedy #funnyshorts #comedy #comedyshorts", channelName: "" });
  assert.ok(indian.classification.allEvidence.some((s) => s.id === "title-terms" && /hindi comedy/.test(s.label)));
  assert.equal(indian.decision.decision, "block");
  assert.notEqual(indian.decision.status, "blocked-country");

  const neutral = run({ videoId: "tag2", title: "Nice movies 🤣 #shorts #viral #comedy #funny", channelName: "" });
  assert.equal(neutral.decision.decision, "allow");
  assert.equal(neutral.decision.status, "unclassified");
});
