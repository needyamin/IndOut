const test = require("node:test");
const assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");

function setupDom(html) {
  const dom = new JSDOM("<!doctype html><body>" + html + "</body>", { url: "https://www.youtube.com/" });
  global.window = dom.window;
  global.document = dom.window.document;
  global.MutationObserver = dom.window.MutationObserver;
  global.Node = dom.window.Node;
  global.Element = dom.window.Element;
  global.HTMLElement = dom.window.HTMLElement;
  return dom;
}

test("findCards returns outermost cards only", () => {
  setupDom(`
    <ytd-rich-item-renderer id="outer">
      <ytd-reel-item-renderer id="inner"><a href="/shorts/abcdefghijk">Short</a></ytd-reel-item-renderer>
    </ytd-rich-item-renderer>
    <ytd-compact-video-renderer id="compact"><a href="/watch?v=abc123def45">Video</a></ytd-compact-video-renderer>
  `);
  delete require.cache[require.resolve("../content/dom-scanner.js")];
  const { DomScanner } = require("../content/dom-scanner.js");
  const scanner = new DomScanner({});
  const cards = scanner.findCards(document);
  assert.deepEqual(cards.map((c) => c.id), ["outer", "compact"]);
});

test("MutationObserver discovers newly inserted cards and ignores owned replacement nodes", async () => {
  setupDom(`<div id="app"></div>`);
  delete require.cache[require.resolve("../content/dom-scanner.js")];
  const { DomScanner } = require("../content/dom-scanner.js");
  const received = [];
  const scanner = new DomScanner({ onCards: (cards) => received.push(...cards), debounceMs: 25 });
  scanner.start();

  const card = document.createElement("ytd-rich-item-renderer");
  card.id = "new-card";
  card.innerHTML = `<a id="thumbnail" href="/watch?v=abc123def45"></a><span id="video-title">New Video</span>`;
  document.getElementById("app").appendChild(card);

  const owned = document.createElement("div");
  owned.className = "ycf-replacement";
  owned.setAttribute("data-ycf-owned", "true");
  document.getElementById("app").appendChild(owned);

  await new Promise((resolve) => setTimeout(resolve, 90));
  assert.equal(received.length, 1);
  assert.equal(received[0].id, "new-card");
  scanner.stop();
});

test("stop disconnects the observer", async () => {
  setupDom(`<div id="app"></div>`);
  delete require.cache[require.resolve("../content/dom-scanner.js")];
  const { DomScanner } = require("../content/dom-scanner.js");
  let calls = 0;
  const scanner = new DomScanner({ onCards: () => { calls += 1; }, debounceMs: 20 });
  scanner.start();
  scanner.stop();
  const card = document.createElement("ytd-rich-item-renderer");
  card.innerHTML = `<a href="/watch?v=abc123def45"></a>`;
  document.getElementById("app").appendChild(card);
  await new Promise((resolve) => setTimeout(resolve, 60));
  assert.equal(calls, 0);
});
