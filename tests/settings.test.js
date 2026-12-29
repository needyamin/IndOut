const test = require("node:test");
const assert = require("node:assert/strict");
const Storage = require("../utils/storage.js");

test("default settings match the product specification", () => {
  const s = Storage.createDefaultSettings();
  assert.equal(s.enabled, true);
  assert.equal(s.paused, false);
  assert.equal(s.mode, "strict");
  assert.equal(s.confidenceThreshold, 0.65);
  assert.deepEqual(s.blockedCountries, ["IN"]);
  for (const code of ["US", "GB", "JP", "KR", "DE", "FR", "CA", "AU"]) assert.ok(s.allowedCountries.includes(code));
  assert.equal(s.allowOtherCountries, true);
  assert.ok(s.blockedLanguages.includes("hi"));
  assert.equal(s.replacementEnabled, false);
  assert.equal(s.filterHomepage, true);
  assert.equal(s.filterSidebar, true);
  assert.equal(s.filterShorts, true);
  assert.equal(s.filterSearch, true);
  assert.equal(s.filterSubscriptions, true);
  assert.equal(s.filterOtherPages, true);
  assert.equal(s.unknownPolicy, "allow");
  assert.equal(s.uncertainPolicy, "hide");
});

test("sanitizeSettings clamps and validates untrusted input", () => {
  const s = Storage.sanitizeSettings({
    mode: "nonsense",
    confidenceThreshold: 4,
    unknownPolicy: "explode",
    uncertainPolicy: "hide",
    blockedCountries: ["in", "in", "ZZ", 42],
    allowedCountries: ["IN", "us", "US"],
    blockedLanguages: ["hi", "HI", "zz", "ta"],
    maxReplacementsPerPage: 999,
    enabled: "yes"
  });
  assert.equal(s.mode, "strict");
  assert.equal(s.confidenceThreshold, 0.95);
  assert.equal(s.unknownPolicy, "allow");
  assert.equal(s.uncertainPolicy, "hide");
  assert.deepEqual(s.blockedCountries, ["IN"]);
  assert.deepEqual(s.allowedCountries, ["US"]);
  assert.deepEqual(s.blockedLanguages.sort(), ["hi", "ta"]);
  assert.equal(s.maxReplacementsPerPage, 50);
  assert.equal(s.enabled, true);
});

test("a country cannot be both blocked and allowed", () => {
  const s = Storage.sanitizeSettings({ blockedCountries: ["IN", "US"], allowedCountries: ["US", "GB"] });
  assert.deepEqual(s.blockedCountries.sort(), ["IN", "US"]);
  assert.deepEqual(s.allowedCountries, ["GB"]);
});

test("channel overrides are normalized and conflicts resolve to block", () => {
  const s = Storage.sanitizeSettings({
    blockedChannels: ["@NewsDaily", "newsdaily"],
    trustedChannels: ["@newsdaily", "TrustedChannel"]
  });
  assert.deepEqual(s.blockedChannels, ["newsdaily"]);
  assert.deepEqual(s.trustedChannels, ["trustedchannel"]);
});

test("export omits secrets and derived API flags, import keeps the current API state", () => {
  const current = Storage.sanitizeSettings({ apiConfigured: true, mode: "channel", blockedCountries: ["IN", "PK"] });
  const exported = Storage.exportSettings(current);
  assert.equal(exported.format, "youtube-country-filter-settings");
  assert.equal(exported.settings.apiKey, undefined);
  assert.equal(exported.settings.apiConfigured, undefined);
  assert.equal(exported.settings.mode, "channel");
  assert.deepEqual(exported.settings.blockedCountries.sort(), ["IN", "PK"]);
  assert.ok(exported.exportedAt);

  const imported = Storage.importSettings(JSON.stringify(exported), current);
  assert.equal(imported.apiKey, undefined);
  assert.equal(imported.apiConfigured, true);
  assert.equal(imported.mode, "channel");
  assert.deepEqual(imported.blockedCountries.sort(), ["IN", "PK"]);
});

test("import rejects malformed or foreign files and ignores injected secrets", () => {
  assert.throws(() => Storage.importSettings("{not json"), /not valid JSON/i);
  assert.throws(() => Storage.importSettings("[]"), /does not contain settings/i);
  assert.throws(() => Storage.importSettings({ format: "something-else", settings: {} }), /not exported by IndOut/i);
  const imported = Storage.importSettings({ settings: { mode: "language", apiKey: "attacker-key", apiConfigured: false } }, { apiConfigured: true });
  assert.equal(imported.mode, "language");
  assert.equal(imported.apiKey, undefined);
  assert.equal(imported.apiConfigured, true);
});

test("generic settings patches cannot set or clear the stored API key", () => {
  const s = Storage.sanitizeSettings({ apiKey: "should-be-ignored", apiConfigured: true });
  assert.equal(s.apiKey, undefined);
  assert.equal(s.apiConfigured, true);
});

test("stats sanitization bounds values and keeps breakdown maps", () => {
  const stats = Storage.sanitizeStats({
    scanned: 12.7, allowed: -4, blocked: "8", replaced: 3, uncertain: 2, unknown: 1,
    blockedByCountry: { IN: 5, US: 0, bad: -1 },
    blockedByLanguage: { hi: 4 },
    since: "100", updatedAt: 200
  });
  assert.equal(stats.scanned, 13);
  assert.equal(stats.allowed, 0);
  assert.equal(stats.blocked, 8);
  assert.equal(stats.replaced, 3);
  assert.deepEqual(stats.blockedByCountry, { IN: 5 });
  assert.deepEqual(stats.blockedByLanguage, { hi: 4 });
  assert.equal(stats.since, 100);
});
