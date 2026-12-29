/*
 * MutationObserver-based card discovery. Debounced and filtered so our own
 * replacement nodes never trigger an observer loop.
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.YCF = root.YCF || {};
    root.YCF.DomScanner = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  const OWNED_SELECTOR = ".ycf-replacement, .ycf-short-overlay, .ycf-review-badge, [data-ycf-owned='true']";
  const CARD_SELECTOR = (function () {
    if (root.YCF && root.YCF.VideoDetector) return root.YCF.VideoDetector.CARD_SELECTOR;
    try {
      if (typeof module !== "undefined" && module && typeof module.require === "function") {
        const mod = module.require("./video-detector.js");
        if (mod && mod.CARD_SELECTOR) return mod.CARD_SELECTOR;
      }
    } catch (_) {}
    return "ytd-rich-item-renderer,ytd-video-renderer,ytd-compact-video-renderer,ytd-grid-video-renderer,ytd-reel-item-renderer,ytd-reel-video-renderer,ytd-playlist-panel-video-renderer,ytd-playlist-video-renderer,ytd-playlist-renderer,ytd-compact-playlist-renderer,ytd-radio-renderer,ytd-compact-radio-renderer,ytm-shorts-lockup-view-model,ytm-shorts-lockup-view-model-v2,yt-lockup-view-model";
  })();

  function DomScanner(options) {
    const opts = options || {};
    this.onCards = typeof opts.onCards === "function" ? opts.onCards : function () {};
    this.debounceMs = opts.debounceMs || 180;
    this.observer = null;
    this.timer = null;
    this.pendingNodes = new Set();
    this.pendingAll = false;
    this.started = false;
    this.flushBound = this.flush.bind(this);
  }

  DomScanner.prototype.findCards = function (rootNode) {
    const scope = rootNode || document;
    const found = [];
    if (!scope) return found;
    if (scope.nodeType === 1 && typeof scope.matches === "function" && scope.matches(CARD_SELECTOR)) {
      found.push(scope);
    }
    if (typeof scope.querySelectorAll === "function") {
      const list = scope.querySelectorAll(CARD_SELECTOR);
      for (let i = 0; i < list.length; i += 1) found.push(list[i]);
    }
    // Keep only outermost card containers so a card nested inside a rich item
    // is not processed twice.
    const unique = [];
    const seen = new Set();
    for (let i = 0; i < found.length; i += 1) {
      const card = found[i];
      if (seen.has(card)) continue;
      seen.add(card);
      let parent = card.parentElement;
      let nested = false;
      while (parent && parent !== document.documentElement) {
        if (typeof parent.matches === "function" && parent.matches(CARD_SELECTOR)) {
          nested = true;
          break;
        }
        parent = parent.parentElement;
      }
      if (!nested) unique.push(card);
    }
    return unique;
  };

  DomScanner.prototype.scheduleAll = function () {
    this.pendingAll = true;
    this.arm();
  };

  DomScanner.prototype.scheduleNode = function (node) {
    if (!node || node.nodeType !== 1) return;
    if (typeof node.closest === "function" && node.closest(OWNED_SELECTOR)) return;
    this.pendingNodes.add(node);
    this.arm();
  };

  DomScanner.prototype.arm = function () {
    if (this.timer || !this.started) return;
    const self = this;
    this.timer = setTimeout(function () {
      self.timer = null;
      self.flush();
    }, this.debounceMs);
  };

  DomScanner.prototype.flush = function () {
    if (!this.started) return;
    if (this.pendingAll) {
      this.pendingAll = false;
      this.pendingNodes.clear();
      const all = this.findCards(document);
      if (all.length) this.onCards(all);
      return;
    }
    if (!this.pendingNodes.size) return;
    const nodes = Array.from(this.pendingNodes);
    this.pendingNodes.clear();
    const cards = [];
    const seen = new Set();
    for (let i = 0; i < nodes.length; i += 1) {
      const node = nodes[i];
      if (!node.isConnected) continue;
      let list = [];
      if (typeof node.matches === "function" && node.matches(CARD_SELECTOR)) {
        list = [node];
      } else if (typeof node.querySelectorAll === "function") {
        const found = node.querySelectorAll(CARD_SELECTOR);
        for (let j = 0; j < found.length; j += 1) list.push(found[j]);
      }
      // If the node is inside a card, scan that card too (YouTube often fills
      // card children lazily).
      if (!list.length && typeof node.closest === "function") {
        const parentCard = node.closest(CARD_SELECTOR);
        if (parentCard) list = [parentCard];
      }
      for (let k = 0; k < list.length; k += 1) {
        const card = list[k];
        if (seen.has(card)) continue;
        seen.add(card);
        // Skip nested cards; the outer card handles them.
        let parent = card.parentElement;
        let nested = false;
        while (parent && parent !== document.documentElement) {
          if (typeof parent.matches === "function" && parent.matches(CARD_SELECTOR)) { nested = true; break; }
          parent = parent.parentElement;
        }
        if (!nested) cards.push(card);
      }
    }
    if (cards.length) this.onCards(cards);
  };

  DomScanner.prototype.handleMutations = function (mutations) {
    if (!this.started) return;
    let scheduledAll = false;
    for (let i = 0; i < mutations.length; i += 1) {
      const mutation = mutations[i];
      const target = mutation.target;
      if (target && target.nodeType === 1 && typeof target.closest === "function" && target.closest(OWNED_SELECTOR)) {
        continue;
      }
      if (mutation.type === "childList") {
        const added = mutation.addedNodes;
        let hasUnownedAdded = false;
        for (let j = 0; j < added.length; j += 1) {
          const node = added[j];
          if (node.nodeType !== 1) continue;
          if (typeof node.closest === "function" && node.closest(OWNED_SELECTOR)) continue;
          if (node.hasAttribute && node.hasAttribute("data-ycf-owned")) continue;
          hasUnownedAdded = true;
          if (typeof node.matches === "function" && node.matches(CARD_SELECTOR)) {
            this.pendingNodes.add(node);
          } else if (typeof node.querySelector === "function" && node.querySelector(CARD_SELECTOR)) {
            this.pendingNodes.add(node);
          } else if (typeof node.closest === "function" && node.closest(CARD_SELECTOR)) {
            this.pendingNodes.add(node.closest(CARD_SELECTOR));
          }
        }
        // Our own replacement/badge nodes are marked data-ycf-owned. Do not
        // rescan their parent card when the only added nodes are owned.
        if (!hasUnownedAdded && added.length > 0) {
          continue;
        }
        if (target && target.nodeType === 1 && typeof target.closest === "function" && target.closest(CARD_SELECTOR)) {
          const card = target.closest(CARD_SELECTOR);
          if (card && !(typeof card.matches === "function" && card.matches(OWNED_SELECTOR))) this.pendingNodes.add(card);
        }
        // If a large subtree changed outside cards, schedule a full scan.
        if (target === document.body || target === document.documentElement || (target && target.id === "content")) {
          scheduledAll = true;
        }
      }
    }
    if (scheduledAll) this.scheduleAll();
    else if (this.pendingNodes.size) this.arm();
  };

  DomScanner.prototype.start = function () {
    if (this.started) return;
    this.started = true;
    const self = this;
    this.observer = new MutationObserver(function (mutations) { self.handleMutations(mutations); });
    const target = document.body || document.documentElement;
    this.observer.observe(target, { childList: true, subtree: true });
  };

  DomScanner.prototype.stop = function () {
    this.started = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.pendingNodes.clear();
    this.pendingAll = false;
    if (this.observer) {
      try { this.observer.disconnect(); } catch (_) {}
      this.observer = null;
    }
  };

  return { DomScanner: DomScanner, OWNED_SELECTOR: OWNED_SELECTOR };
});
