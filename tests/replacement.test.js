const test = require("node:test");
const assert = require("node:assert/strict");
const Replacement = require("../utils/replacement.js");

const BASE_POLICY = {
  keywords: ["laptop", "review"],
  usedIds: [],
  visibleIds: [],
  blockedChannels: [],
  excludeChannelId: "",
  mode: "strict",
  blockedLanguages: ["hi"],
  allowedCountries: ["US", "GB", "JP", "KR", "DE", "FR", "CA", "AU"],
  blockedCountries: ["IN"],
  allowOtherCountries: true,
  unknownPolicy: "allow",
  topicMatched: true,
  limit: 10
};

const CANDIDATES = [
  { videoId: "us1", title: "Best Laptop Review 2026", channelTitle: "Tech Daily", channelId: "UC1", channelCountry: "US", language: "en", viewCount: 100 },
  { videoId: "in1", title: "Laptop review in Hindi", channelTitle: "Hindi Tech", channelId: "UC2", channelCountry: "IN", language: "hi", viewCount: 900 },
  { videoId: "gb1", title: "Budget Laptop Review", channelTitle: "London Tech", channelId: "UC3", channelCountry: "GB", language: "en", viewCount: 50 },
  { videoId: "unknown1", title: "Laptop Review Mystery", channelTitle: "Mystery Tech", channelId: "UC4", channelCountry: "", language: "en", viewCount: 10 },
  { videoId: "au1", title: "Laptop Review Australia", channelTitle: "Aussie Tech", channelId: "UC5", channelCountry: "AU", language: "en", viewCount: 20 },
  { videoId: "other1", title: "Laptop Review Brasil", channelTitle: "Tech Brasil", channelId: "UC6", channelCountry: "BR", language: "pt", viewCount: 20 }
];

test("blocked-country and blocked channels are excluded from replacements", () => {
  const ranked = Replacement.rankCandidates(CANDIDATES, Object.assign({}, BASE_POLICY, { blockedChannels: ["uc5"] }));
  const ids = ranked.map((c) => c.videoId);
  assert.ok(!ids.includes("in1"));
  assert.ok(!ids.includes("au1"));
  assert.ok(ids.includes("us1"));
  assert.ok(ids.includes("gb1"));
});

test("used and visible videos are never recommended again", () => {
  const ranked = Replacement.rankCandidates(CANDIDATES, Object.assign({}, BASE_POLICY, { usedIds: ["us1"], visibleIds: ["gb1"] }));
  const ids = ranked.map((c) => c.videoId);
  assert.ok(!ids.includes("us1"));
  assert.ok(!ids.includes("gb1"));
  assert.ok(ids.includes("au1"));
});

test("the original channel is excluded", () => {
  const ranked = Replacement.rankCandidates(CANDIDATES, Object.assign({}, BASE_POLICY, { excludeChannelId: "UC3" }));
  assert.ok(!ranked.map((c) => c.videoId).includes("gb1"));
});

test("verified allowed-country candidates rank ahead of unknown-country candidates", () => {
  const ranked = Replacement.rankCandidates(CANDIDATES, BASE_POLICY);
  const unknownIndex = ranked.findIndex((c) => c.videoId === "unknown1");
  assert.ok(unknownIndex > 0);
  assert.equal(ranked[unknownIndex].verified, false);
  assert.ok(ranked.slice(0, unknownIndex).every((c) => c.verified === true));
});

test("unknown-country candidates are rejected when the unknown policy is hide", () => {
  const ranked = Replacement.rankCandidates(CANDIDATES, Object.assign({}, BASE_POLICY, { unknownPolicy: "hide" }));
  assert.ok(!ranked.map((c) => c.videoId).includes("unknown1"));
});

test("allowOtherCountries controls whether countries outside the explicit allowlist are accepted", () => {
  const withOther = Replacement.rankCandidates(CANDIDATES, BASE_POLICY);
  assert.ok(withOther.map((c) => c.videoId).includes("other1"));
  const withoutOther = Replacement.rankCandidates(CANDIDATES, Object.assign({}, BASE_POLICY, { allowOtherCountries: false }));
  assert.ok(!withoutOther.map((c) => c.videoId).includes("other1"));
});

test("language mode rejects candidates whose known language is blocked", () => {
  const candidates = [
    { videoId: "en1", title: "Laptop Review English", channelTitle: "Global", channelId: "UCa", channelCountry: "US", language: "en" },
    { videoId: "hi1", title: "Laptop Review Hindi", channelTitle: "Global Hindi", channelId: "UCb", channelCountry: "US", language: "hi" }
  ];
  const ranked = Replacement.rankCandidates(candidates, Object.assign({}, BASE_POLICY, { mode: "language" }));
  assert.deepEqual(ranked.map((c) => c.videoId), ["en1"]);
});

test("topic relevance beats a more popular unrelated video", () => {
  const candidates = [
    { videoId: "unrelated", title: "Cooking Pasta at Home", channelTitle: "Chef", channelId: "UCx", channelCountry: "US", viewCount: 999999 },
    { videoId: "relevant", title: "Laptop Review 2026", channelTitle: "Tech", channelId: "UCy", channelCountry: "US", viewCount: 10 }
  ];
  const ranked = Replacement.rankCandidates(candidates, BASE_POLICY);
  assert.equal(ranked[0].videoId, "relevant");
  assert.ok(ranked[0].topicScore > 0);
  assert.deepEqual(ranked[0].matchedKeywords.sort(), ["laptop", "review"]);
});

test("buildSearchQueries uses topic keywords and falls back to a category query", () => {
  const topic = Replacement.buildSearchQueries({ title: "How to build a PC in 2026", categoryId: "28" }, { topicMatched: true });
  assert.ok(topic.length >= 1);
  assert.ok(topic[0].includes("build"));
  const category = Replacement.buildSearchQueries({ title: "Bollywood Hindi song", categoryId: "10" }, { topicMatched: false });
  assert.deepEqual(category, ["music video"]);
  const empty = Replacement.buildSearchQueries({ title: "", keywords: [], categoryId: "999" }, { topicMatched: true });
  assert.deepEqual(empty, []);
});

test("countryDecision distinguishes blocked, allowed, other and unknown", () => {
  const policy = { blockedCountries: ["IN"], allowedCountries: ["US"], allowOtherCountries: false };
  assert.deepEqual(Replacement.countryDecision("IN", policy), { allowed: false, verified: true, reason: "blocked-country" });
  assert.equal(Replacement.countryDecision("US", policy).allowed, true);
  assert.equal(Replacement.countryDecision("BR", policy).allowed, false);
  assert.equal(Replacement.countryDecision("BR", Object.assign({}, policy, { allowOtherCountries: true })).allowed, true);
  assert.equal(Replacement.countryDecision("", policy).reason, "unknown-country");
});

test("normalizeCandidate fills safe defaults and caps tags", () => {
  const c = Replacement.normalizeCandidate({ videoId: "abc123", title: "Hello", channelTitle: "Chan", tags: new Array(40).fill("x"), channelCountry: "us" });
  assert.equal(c.videoId, "abc123");
  assert.equal(c.channelCountry, "US");
  assert.equal(c.tags.length, 20);
  assert.equal(c.thumbnail, "https://i.ytimg.com/vi/abc123/mqdefault.jpg");
  assert.equal(Replacement.normalizeCandidate({}), null);
});
