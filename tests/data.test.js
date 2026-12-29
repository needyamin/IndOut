const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Countries = require("../data/countries.js");
const LanguageMap = require("../data/language-map.js");

test("country codes are unique and defaults match the product spec", () => {
  const codes = Countries.COUNTRIES.map((c) => c.code);
  assert.equal(new Set(codes).size, codes.length);
  assert.deepEqual(Countries.DEFAULT_BLOCKED, ["IN"]);
  for (const code of ["US", "GB", "JP", "KR", "DE", "FR", "CA", "AU"]) {
    assert.ok(Countries.DEFAULT_ALLOWED.includes(code), "missing default allowed country " + code);
  }
  assert.equal(Countries.flag("IN"), "🇮🇳");
  assert.equal(Countries.name("JP"), "Japan");
  assert.equal(Countries.flag("ZZ"), "🇿🇿");
});

test("language codes are unique and default blacklist is populated", () => {
  const codes = LanguageMap.LANGUAGES.map((l) => l.code);
  assert.equal(new Set(codes).size, codes.length);
  assert.ok(LanguageMap.DEFAULT_BLOCKED_LANGUAGES.includes("hi"));
  assert.ok(LanguageMap.DEFAULT_BLOCKED_LANGUAGES.includes("ta"));
  assert.ok(!LanguageMap.DEFAULT_BLOCKED_LANGUAGES.includes("en"));
  assert.equal(LanguageMap.name("hi"), "Hindi");
  assert.equal(LanguageMap.isIndianLanguage("ta"), true);
  assert.equal(LanguageMap.isIndianLanguage("ja"), false);
});

test("JSON mirrors match the runtime data modules", () => {
  const countriesJson = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "countries.json"), "utf8"));
  const languagesJson = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "data", "language-map.json"), "utf8"));
  assert.equal(countriesJson.countries.length, Countries.COUNTRIES.length);
  assert.deepEqual(countriesJson.defaultBlocked, Countries.DEFAULT_BLOCKED);
  assert.deepEqual(countriesJson.defaultAllowed, Countries.DEFAULT_ALLOWED);
  assert.equal(languagesJson.languages.length, LanguageMap.LANGUAGES.length);
  assert.deepEqual(languagesJson.defaultBlocked, LanguageMap.DEFAULT_BLOCKED_LANGUAGES);
});
