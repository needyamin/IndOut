/*
 * Replacement engine: hides blocked cards and renders a native-looking
 * replacement card in the same slot. Replacements are never autoplayed and
 * are never repeated within the same feed session.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.YCF = root.YCF || {};
    root.YCF.ReplacementEngine = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function dep(name, fallbackPath) {
    if (globalThis.YCF && globalThis.YCF[name]) return globalThis.YCF[name];
    try {
      return (typeof module !== "undefined" && module && typeof module.require === "function") ? module.require(fallbackPath) : null;
    } catch (_) { return null; }
  }

  const Storage = dep("Storage", "../utils/storage.js");
  const Scoring = dep("Scoring", "../utils/scoring.js");
  const Countries = dep("Countries", "../data/countries.js");
  const Replacement = dep("Replacement", "../utils/replacement.js");

  function ReplacementEngine(options) {
    const opts = options || {};
    this.getSettings = typeof opts.getSettings === "function" ? opts.getSettings : function () { return Storage.DEFAULT_SETTINGS; };
    this.getVisibleIds = typeof opts.getVisibleIds === "function" ? opts.getVisibleIds : function () { return []; };
    this.onReplaced = typeof opts.onReplaced === "function" ? opts.onReplaced : function () {};
    this.logger = opts.logger || { warn: function () {}, debug: function () {}, info: function () {} };
    this.maxConcurrent = opts.maxConcurrent || 2;
    this.maxNetworkSearchesPerPage = opts.maxNetworkSearchesPerPage || 3;
    this.originals = new WeakMap();
    this.usedReplacementIds = new Set();
    this.reservedIds = new Set();
    this.queue = [];
    this.active = 0;
    this.appliedCount = 0;
    this.apiNetworkCalls = 0;
    this.feedToken = 0;
  }

  ReplacementEngine.prototype.resetFeed = function () {
    this.feedToken += 1;
    this.usedReplacementIds.clear();
    this.reservedIds.clear();
    this.appliedCount = 0;
    this.apiNetworkCalls = 0;
    const pending = this.queue.splice(0, this.queue.length);
    pending.forEach(function (job) { job.resolve(null); });
  };

  ReplacementEngine.prototype.getExcludedIds = function () {
    const ids = new Set();
    this.usedReplacementIds.forEach(function (id) { ids.add(id); });
    this.reservedIds.forEach(function (id) { ids.add(id); });
    (this.getVisibleIds() || []).forEach(function (id) { if (id) ids.add(id); });
    return Array.from(ids);
  };

  ReplacementEngine.prototype.countryLabel = function (candidate) {
    const code = candidate.channelCountry || candidate.country || "";
    if (candidate.verified && code) {
      return Countries ? Countries.name(code) : code;
    }
    return "Country not verified";
  };

  ReplacementEngine.prototype.flagUrl = function (code) {
    try {
      const ext = Storage.getExt();
      if (ext && ext.runtime && typeof ext.runtime.getURL === "function") {
        return ext.runtime.getURL("assets/flags/" + String(code).toLowerCase() + ".svg");
      }
    } catch (_) {}
    return "";
  };

  ReplacementEngine.prototype.createReplacementElement = function (candidate, layout, settings, reason) {
    const showBadge = !settings || settings.showReplacementBadge !== false;
    const href = "/watch?v=" + encodeURIComponent(candidate.videoId);
    const wrapper = document.createElement("div");
    wrapper.className = "ycf-replacement ycf-replacement--" + layout;
    wrapper.setAttribute("data-ycf-owned", "true");

    const thumbWrap = document.createElement("div");
    thumbWrap.className = "ycf-replacement__thumb-wrap";
    const thumbLink = document.createElement("a");
    thumbLink.className = "ycf-replacement__thumb";
    thumbLink.href = href;
    thumbLink.setAttribute("aria-label", candidate.title || "Replacement video");
    const img = document.createElement("img");
    img.src = "https://i.ytimg.com/vi/" + encodeURIComponent(candidate.videoId) + "/hqdefault.jpg";
    img.alt = "";
    img.loading = "lazy";
    img.decoding = "async";
    img.addEventListener("error", function () {
      if (img.dataset.fallback === "1") return;
      img.dataset.fallback = "1";
      img.src = "https://i.ytimg.com/vi/" + encodeURIComponent(candidate.videoId) + "/mqdefault.jpg";
    });
    thumbLink.appendChild(img);
    if (showBadge) {
      const badge = document.createElement("span");
      badge.className = "ycf-replacement__badge";
      badge.textContent = "Replaced";
      thumbLink.appendChild(badge);
    }
    thumbWrap.appendChild(thumbLink);

    const meta = document.createElement("div");
    meta.className = "ycf-replacement__meta";
    const titleLink = document.createElement("a");
    titleLink.className = "ycf-replacement__title";
    titleLink.href = href;
    titleLink.textContent = candidate.title || "Replacement video";
    titleLink.title = candidate.title || "";
    const channel = document.createElement("div");
    channel.className = "ycf-replacement__channel";
    channel.textContent = candidate.channelTitle || "YouTube";
    const note = document.createElement("div");
    note.className = "ycf-replacement__note";
    const parts = [];
    if (candidate.topicScore > 0) parts.push("Topic matched");
    parts.push(this.countryLabel(candidate));
    const countryCode = candidate.channelCountry || candidate.country || "";
    if (candidate.verified && countryCode) {
      const flagUrl = this.flagUrl(countryCode);
      if (flagUrl) {
        const flagImg = document.createElement("img");
        flagImg.className = "ycf-replacement__flag";
        flagImg.alt = "";
        flagImg.src = flagUrl;
        note.appendChild(flagImg);
      }
    }
    note.appendChild(document.createTextNode(parts.join(" · ")));
    if (reason) note.title = "Replaced: " + reason;
    meta.appendChild(titleLink);
    meta.appendChild(channel);
    meta.appendChild(note);

    wrapper.appendChild(thumbWrap);
    wrapper.appendChild(meta);
    return wrapper;
  };

  ReplacementEngine.prototype.pauseVideos = function (card) {
    const paused = [];
    if (!card || typeof card.querySelectorAll !== "function") return paused;
    const videos = card.querySelectorAll("video");
    for (let i = 0; i < videos.length; i += 1) {
      try {
        if (!videos[i].paused) {
          videos[i].pause();
          paused.push(videos[i]);
        }
      } catch (_) {}
    }
    return paused;
  };

  ReplacementEngine.prototype.applyReplacement = function (card, candidate, context) {
    if (!card || !card.isConnected || !candidate || !candidate.videoId) return false;
    if (this.originals.has(card)) this.restoreCard(card);
    const ctx = context || {};
    const settings = this.getSettings();
    const layout = ctx.layout || "grid";

    if (layout === "shortPlayer") {
      const previousPosition = card.style.position;
      card.style.position = "relative";
      const overlay = this.createReplacementElement(candidate, "short", settings, ctx.reason);
      overlay.classList.add("ycf-short-overlay");
      overlay.setAttribute("data-ycf-replacement-id", candidate.videoId);
      const paused = this.pauseVideos(card);
      card.appendChild(overlay);
      card.classList.add("ycf-card-replaced", "ycf-card-replaced--short");
      card.dataset.ycfState = "replaced";
      card.dataset.ycfReplacementId = candidate.videoId;
      this.originals.set(card, { type: "overlay", ownedNode: overlay, previousPosition: previousPosition, paused: paused });
      return true;
    }

    const replacement = this.createReplacementElement(candidate, layout, settings, ctx.reason);
    replacement.setAttribute("data-ycf-replacement-id", candidate.videoId);
    const fragment = document.createDocumentFragment();
    while (card.firstChild) fragment.appendChild(card.firstChild);
    card.appendChild(replacement);
    card.classList.add("ycf-card-replaced");
    card.dataset.ycfState = "replaced";
    card.dataset.ycfReplacementId = candidate.videoId;
    this.originals.set(card, { type: "replace", fragment: fragment, ownedNode: replacement });
    return true;
  };

  // Blocked Shorts in the player are covered with a plain, unlabelled dark
  // cover: no extension name, no reason text, no buttons — nothing that hints
  // at filtering or at the extension. The content controller advances to the
  // next Short right after this so the viewer never sees a placeholder.
  ReplacementEngine.prototype.showBlockedOverlay = function (card) {
    const previousPosition = card.style.position;
    card.style.position = "relative";
    const overlay = document.createElement("div");
    overlay.className = "ycf-short-overlay ycf-short-overlay--blocked";
    overlay.setAttribute("data-ycf-owned", "true");
    overlay.setAttribute("aria-hidden", "true");
    const paused = this.pauseVideos(card);
    card.appendChild(overlay);
    card.classList.add("ycf-card-blocked");
    card.dataset.ycfState = "blocked";
    this.originals.set(card, { type: "overlay", ownedNode: overlay, previousPosition: previousPosition, paused: paused });
    return true;
  };

  ReplacementEngine.prototype.hideCard = function (card, context) {
    if (!card || !card.isConnected) return false;
    if (this.originals.has(card)) this.restoreCard(card);
    const ctx = context || {};
    if (ctx.layout === "shortPlayer") {
      return this.showBlockedOverlay(card);
    }
    const previousDisplay = card.style.display;
    card.style.display = "none";
    card.classList.add("ycf-card-hidden");
    card.dataset.ycfState = "blocked";
    this.originals.set(card, { type: "hide", previousDisplay: previousDisplay });
    return true;
  };

  ReplacementEngine.prototype.addReviewBadge = function (card, context) {
    if (!card || !card.isConnected) return false;
    if (this.originals.has(card)) {
      const existing = this.originals.get(card);
      if (existing.type === "review") return true;
      this.restoreCard(card);
    }
    const ctx = context || {};
    const badge = document.createElement("button");
    badge.type = "button";
    badge.className = "ycf-review-badge";
    badge.setAttribute("data-ycf-owned", "true");
    badge.textContent = "Possible match · Review";
    const title = ctx.reason || "Uncertain classification. Open the review queue for details.";
    badge.title = title;
    badge.addEventListener("click", function (event) {
      event.preventDefault();
      event.stopPropagation();
      try {
        Storage.request("YCF_OPEN_OPTIONS", { hash: "#review" }).catch(function () {});
      } catch (_) {}
    });
    card.classList.add("ycf-card-review");
    card.appendChild(badge);
    card.dataset.ycfState = "review";
    this.originals.set(card, { type: "review", ownedNode: badge });
    return true;
  };

  ReplacementEngine.prototype.restoreCard = function (card) {
    if (!card) return false;
    const state = this.originals.get(card);
    if (!state) return false;
    try {
      if (state.ownedNode && state.ownedNode.parentNode) state.ownedNode.parentNode.removeChild(state.ownedNode);
      if (state.type === "replace" && state.fragment) {
        while (card.firstChild) card.removeChild(card.firstChild);
        card.appendChild(state.fragment);
      } else if (state.type === "hide") {
        card.style.display = state.previousDisplay || "";
      } else if (state.type === "overlay") {
        card.style.position = state.previousPosition || "";
      }
    } catch (error) {
      this.logger.warn("restoreCard failed", error && error.message);
    }
    card.classList.remove("ycf-card-replaced", "ycf-card-replaced--short", "ycf-card-hidden", "ycf-card-blocked", "ycf-card-review");
    delete card.dataset.ycfState;
    delete card.dataset.ycfReplacementId;
    this.originals.delete(card);
    return true;
  };

  ReplacementEngine.prototype.rankLocal = function (candidates, payload, settings) {
    const options = {
      keywords: payload.keywords || [],
      usedIds: payload.excludeIds || [],
      visibleIds: [],
      blockedChannels: settings.blockedChannels || [],
      excludeChannelId: payload.excludeChannelId || "",
      mode: settings.mode,
      blockedLanguages: settings.blockedLanguages || [],
      allowedCountries: settings.allowedCountries || [],
      blockedCountries: settings.blockedCountries || [],
      allowOtherCountries: settings.allowOtherCountries,
      unknownPolicy: settings.unknownPolicy,
      topicMatched: settings.topicMatchedReplacement !== false,
      limit: 12
    };
    return Replacement ? Replacement.rankCandidates(candidates, options) : [];
  };

  ReplacementEngine.prototype.requestCandidate = async function (meta, classification, settings, token) {
    const keywords = Scoring ? Scoring.extractKeywords([meta.title, meta.description].filter(Boolean).join(" "), { limit: 6 }) : [];
    const excludeIds = this.getExcludedIds();
    if (meta.videoId) excludeIds.push(meta.videoId);
    const allowNetwork = this.apiNetworkCalls < this.maxNetworkSearchesPerPage;
    const payload = {
      title: meta.title || "",
      keywords: keywords,
      categoryId: meta.categoryId || "",
      excludeIds: excludeIds,
      excludeChannelId: meta.channelId || meta.channelKey || "",
      allowNetwork: allowNetwork
    };
    let response;
    try {
      response = await Storage.request("YCF_GET_REPLACEMENTS", payload);
    } catch (error) {
      this.logger.debug("Replacement request failed", error && error.message);
      return null;
    }
    if (token !== this.feedToken) return null;
    if (response && response.apiUsed) this.apiNetworkCalls += 1;
    const ranked = this.rankLocal((response && response.candidates) || [], payload, settings);
    if (!ranked.length) return null;
    const pick = ranked.find(function (c) { return !this.usedReplacementIds.has(c.videoId) && !this.reservedIds.has(c.videoId); }, this);
    if (pick) this.reservedIds.add(pick.videoId);
    return pick || null;
  };

  ReplacementEngine.prototype.enqueueReplacement = function (job) {
    const settings = this.getSettings();
    const max = settings.maxReplacementsPerPage == null ? 24 : Number(settings.maxReplacementsPerPage);
    if (this.appliedCount + this.active + this.queue.length >= max) return Promise.resolve(null);
    const self = this;
    return new Promise(function (resolve) {
      self.queue.push({
        meta: job.meta,
        classification: job.classification,
        context: job.context || {},
        isValid: job.isValid || function () { return true; },
        resolve: resolve,
        token: self.feedToken
      });
      self.drain();
    });
  };

  ReplacementEngine.prototype.drain = function () {
    const self = this;
    while (this.active < this.maxConcurrent && this.queue.length) {
      const job = this.queue.shift();
      this.active += 1;
      this.runJob(job).catch(function (error) {
        self.logger.warn("Replacement job failed", error && error.message);
        job.resolve(null);
      }).then(function () {
        self.active = Math.max(0, self.active - 1);
        self.drain();
      });
    }
  };

  ReplacementEngine.prototype.runJob = async function (job) {
    if (job.token !== this.feedToken) { job.resolve(null); return; }
    const settings = this.getSettings();
    const candidate = await this.requestCandidate(job.meta, job.classification, settings, job.token);
    if (!candidate) { job.resolve(null); return; }
    try {
      if (job.token !== this.feedToken || !job.isValid()) { job.resolve(null); return; }
      const applied = this.applyReplacement(job.context.card, candidate, job.context);
      if (applied) {
        this.reservedIds.delete(candidate.videoId);
        this.usedReplacementIds.add(candidate.videoId);
        this.appliedCount += 1;
        this.onReplaced(job.context.card, candidate, job.context);
        job.resolve(candidate);
      } else {
        job.resolve(null);
      }
    } finally {
      this.reservedIds.delete(candidate.videoId);
    }
  };

  return { ReplacementEngine: ReplacementEngine };
});
