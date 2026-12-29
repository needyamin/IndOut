const test = require("node:test");
const assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");

function setupDom() {
  const dom = new JSDOM("<!doctype html><body></body>", { url: "https://www.youtube.com/" });
  global.window = dom.window;
  global.document = dom.window.document;
  global.MutationObserver = dom.window.MutationObserver;
  return dom;
}

function makeEngine(overrides) {
  delete require.cache[require.resolve("../content/replacement-engine.js")];
  const { ReplacementEngine } = require("../content/replacement-engine.js");
  const settings = Object.assign({ showReplacementBadge: true, replacementEnabled: true, maxReplacementsPerPage: 24 }, overrides || {});
  return new ReplacementEngine({
    getSettings: () => settings,
    getVisibleIds: () => [],
    logger: { warn() {}, debug() {}, info() {} }
  });
}

function makeCard() {
  const card = document.createElement("ytd-rich-item-renderer");
  card.innerHTML = `<div id="original"><a id="thumbnail" href="/watch?v=orig1234567">Original video</a><span id="video-title">Original title</span></div>`;
  document.body.appendChild(card);
  return card;
}

const CANDIDATE = {
  videoId: "new12345678",
  title: "Replacement Video",
  channelTitle: "Allowed Channel",
  channelCountry: "US",
  verified: true,
  topicScore: 0.5
};

test("hideCard hides the slot without destroying YouTube content, and restoreCard brings it back", () => {
  setupDom();
  const engine = makeEngine();
  const card = makeCard();
  assert.equal(engine.hideCard(card, { layout: "grid", reason: "test" }), true);
  assert.equal(card.style.display, "none");
  assert.ok(card.querySelector("#original"));
  assert.equal(card.dataset.ycfState, "blocked");
  assert.equal(engine.restoreCard(card), true);
  assert.equal(card.style.display, "");
  assert.ok(card.querySelector("#original"));
  assert.equal(card.dataset.ycfState, undefined);
  assert.equal(card.classList.contains("ycf-card-hidden"), false);
});

test("applyReplacement replaces the card in-slot and restoreCard restores original nodes", () => {
  setupDom();
  const engine = makeEngine();
  const card = makeCard();
  const originalNode = card.querySelector("#original");

  assert.equal(engine.applyReplacement(card, CANDIDATE, { layout: "grid", reason: "Likely India-origin" }), true);
  assert.equal(card.dataset.ycfState, "replaced");
  assert.equal(card.dataset.ycfReplacementId, "new12345678");
  assert.equal(card.querySelector("#original"), null);
  const replacement = card.querySelector(".ycf-replacement");
  assert.ok(replacement);
  assert.equal(replacement.getAttribute("data-ycf-owned"), "true");
  const link = replacement.querySelector(".ycf-replacement__title");
  assert.equal(link.getAttribute("href"), "/watch?v=new12345678");
  assert.equal(link.textContent, "Replacement Video");
  assert.match(replacement.querySelector(".ycf-replacement__note").textContent, /Topic matched/);
  assert.match(replacement.querySelector(".ycf-replacement__note").textContent, /United States/);
  assert.equal(replacement.querySelector("video"), null);
  assert.equal(replacement.querySelector("[autoplay]"), null);
  assert.ok(replacement.querySelector("img").src.includes("i.ytimg.com/vi/new12345678/"));

  assert.equal(engine.restoreCard(card), true);
  assert.equal(card.querySelector(".ycf-replacement"), null);
  assert.ok(card.querySelector("#original"));
  assert.equal(card.querySelector("#original"), originalNode);
  assert.equal(card.dataset.ycfState, undefined);
});

test("a hidden card can be upgraded to a replacement without leaving display:none", () => {
  setupDom();
  const engine = makeEngine();
  const card = makeCard();
  engine.hideCard(card, { layout: "grid" });
  assert.equal(card.style.display, "none");
  engine.applyReplacement(card, CANDIDATE, { layout: "grid" });
  assert.equal(card.style.display, "");
  assert.ok(card.querySelector(".ycf-replacement"));
});

test("unknown-country replacements are labelled as unverified", () => {
  setupDom();
  const engine = makeEngine();
  const card = makeCard();
  engine.applyReplacement(card, Object.assign({}, CANDIDATE, { verified: false, channelCountry: "" }), { layout: "compact" });
  assert.match(card.querySelector(".ycf-replacement__note").textContent, /Country not verified/);
  assert.ok(card.querySelector(".ycf-replacement--compact"));
});

test("replacement badge can be disabled in settings", () => {
  setupDom();
  const engine = makeEngine({ showReplacementBadge: false });
  const card = makeCard();
  engine.applyReplacement(card, CANDIDATE, { layout: "grid" });
  assert.equal(card.querySelector(".ycf-replacement__badge"), null);
});

test("review badge is added and removed cleanly", () => {
  setupDom();
  const engine = makeEngine();
  const card = makeCard();
  assert.equal(engine.addReviewBadge(card, { reason: "Uncertain" }), true);
  assert.ok(card.querySelector(".ycf-review-badge"));
  assert.equal(card.dataset.ycfState, "review");
  assert.ok(card.classList.contains("ycf-card-review"));
  engine.restoreCard(card);
  assert.equal(card.querySelector(".ycf-review-badge"), null);
  assert.equal(card.dataset.ycfState, undefined);
  assert.ok(card.querySelector("#original"));
});

test("Shorts player uses an overlay and does not replace the renderer children", () => {
  setupDom();
  const engine = makeEngine();
  const card = document.createElement("ytd-reel-video-renderer");
  card.innerHTML = `<div id="player-container">Player</div>`;
  document.body.appendChild(card);
  assert.equal(engine.applyReplacement(card, CANDIDATE, { layout: "shortPlayer", reason: "test" }), true);
  assert.equal(card.style.position, "relative");
  const overlay = card.querySelector(".ycf-short-overlay");
  assert.ok(overlay);
  assert.ok(overlay.classList.contains("ycf-replacement--short"));
  assert.ok(card.querySelector("#player-container"));
  assert.ok(card.classList.contains("ycf-card-replaced--short"));
  engine.restoreCard(card);
  assert.equal(card.querySelector(".ycf-short-overlay"), null);
  assert.equal(card.style.position, "");
  assert.ok(card.querySelector("#player-container"));
});
