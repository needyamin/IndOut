const test = require("node:test");
const assert = require("node:assert/strict");
const Scoring = require("../utils/scoring.js");

test("sigmoid and combineEvidence are calibrated", () => {
  assert.equal(Scoring.sigmoid(0), 0.5);
  const result = Scoring.combineEvidence([
    { id: "a", group: "channel", direction: "india", weight: 1.5 },
    { id: "b", group: "title", direction: "india", weight: 1.5 },
    { id: "c", group: "language", direction: "non-india", weight: 0.5 }
  ]);
  assert.equal(result.indiaWeight, 3);
  assert.equal(result.nonIndiaWeight, 0.5);
  assert.equal(result.llr, 2.5);
  assert.ok(result.indiaProbability > 0.9 && result.indiaProbability < 0.95);
  assert.ok(result.confidence > 0.7);
  assert.deepEqual(result.independentGroups.sort(), ["channel", "language", "title"]);
});

test("no evidence yields no confidence and neutral probability", () => {
  const result = Scoring.combineEvidence([]);
  assert.equal(result.indiaProbability, 0.5);
  assert.equal(result.confidence, 0);
  assert.equal(result.totalWeight, 0);
  assert.deepEqual(result.independentGroups, []);
});

test("neutral signals are ignored", () => {
  const result = Scoring.combineEvidence([{ id: "x", group: "g", direction: "neutral", weight: 5 }]);
  assert.equal(result.totalWeight, 0);
  assert.equal(result.indiaProbability, 0.5);
});

test("extractKeywords removes origin terms and generic YouTube boilerplate", () => {
  const keywords = Scoring.extractKeywords("Bollywood Hindi song kaise banaye | Music video 2024 official");
  assert.ok(keywords.includes("song"));
  assert.ok(keywords.includes("music"));
  assert.ok(!keywords.includes("bollywood"));
  assert.ok(!keywords.includes("hindi"));
  assert.ok(!keywords.includes("official"));
  assert.ok(!keywords.includes("2024"));
});

test("hashString is deterministic and differs for different input", () => {
  assert.equal(Scoring.hashString("laptop review"), Scoring.hashString("laptop review"));
  assert.notEqual(Scoring.hashString("laptop review"), Scoring.hashString("phone review"));
  assert.equal(typeof Scoring.hashString(""), "string");
});

test("clamp and round behave as expected", () => {
  assert.equal(Scoring.clamp(2, 0, 1), 1);
  assert.equal(Scoring.clamp(-1, 0, 1), 0);
  assert.equal(Scoring.round(0.12345, 3), 0.123);
});
