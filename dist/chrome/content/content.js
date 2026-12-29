/*
 * Content controller: connects DOM scanning, classification, policy evaluation,
 * replacement rendering and stats. Designed for YouTube's single-page app.
 */
(function () {
  "use strict";

  const YCF = globalThis.YCF || {};
  const Storage = YCF.Storage;
  const Logger = YCF.Logger;
  const VideoDetector = YCF.VideoDetector;
  const CountryDetector = YCF.CountryDetector;
  const FilteringEngine = YCF.FilteringEngine;
  const ReplacementEngineModule = YCF.ReplacementEngine;
  const DomScannerModule = YCF.DomScanner;
  const ReplacementEngine = ReplacementEngineModule && ReplacementEngineModule.ReplacementEngine;
  const DomScanner = DomScannerModule && DomScannerModule.DomScanner;
  const AudioMeta = YCF.AudioMeta || null;

  if (!Storage || !Logger || !VideoDetector || !CountryDetector || !FilteringEngine || !ReplacementEngine || !DomScanner) {
    return;
  }

  const log = Logger.create("content");
  const BEHAVIOR_KEYS = [
    "enabled", "paused", "mode", "confidenceThreshold", "unknownPolicy", "uncertainPolicy",
    "blockedCountries", "allowedCountries", "allowOtherCountries", "blockedLanguages",
    "trustedChannels", "blockedChannels", "filterHomepage", "filterSidebar", "filterShorts",
    "filterSearch", "filterSubscriptions", "filterOtherPages", "audioProbeEnabled",
    "replacementEnabled", "topicMatchedReplacement",
    "showReplacementBadge", "maxReplacementsPerPage", "apiEnabled"
  ];

  let settings = Storage.createDefaultSettings();
  let pageType = VideoDetector.detectPageTypeFromPath(location.pathname, location.search);
  let lastHref = location.href;
  let pageChannel = null;
  let pageToken = 0;
  let active = false;
  let processed = new Map();
  let pendingCards = new Map();
  let metadataCache = new Map();
  let classificationCache = new Map();
  let classificationCacheTimer = null;
  let statsRecorded = new Set();
  let decisionState = new Map();
  let reviewSent = new Set();
  let detectedChannels = {};
  let detectedChannelsTimer = null;
  let detectedChannelsDirty = false;
  let poolQueue = [];
  let poolTimer = null;
  let poolQueuedIds = new Set();
  let statsQueue = [];
  let statsTimer = null;
  let statsFlushing = false;
  let scanTimer = null;
  let scanForcePending = false;
  let pendingFlushTimer = null;
  let metadataFlushInFlight = false;
  let oembedCache = new Map();
  let oembedQueue = [];
  let oembedWaiting = new Map();
  let oembedInFlight = 0;
  let oembedLookups = 0;
  // Audio-language probe queue (original audio track / spoken language).
  const audioCache = new Map();
  const audioQueue = [];
  const audioWaiters = new Map();
  const audioRequested = new Set();
  const audioAttempts = new Map();
  const audioRetryTimers = new Map();
  let audioTimer = null;
  let audioInFlight = false;
  let audioThrottleUntil = 0;
  let audioConcurrency = 6;
  let audioSuccessStreak = 0;
  let badgeTimer = null;
  let settingsApplyTimer = null;
  let apiCooldownUntil = 0;
  let apiErrorLogged = false;
  let scanner = null;
  let engine = null;
  let sweepTimer = null;
  let pollTimer = null;
  let pageStats = { scanned: 0, allowed: 0, blocked: 0, replaced: 0, reviewed: 0 };

  function emptyPageStats() {
    return { scanned: 0, allowed: 0, blocked: 0, replaced: 0, reviewed: 0 };
  }

  function behaviorSignature(value) {
    return JSON.stringify(BEHAVIOR_KEYS.map(function (k) { return value[k]; })) + "|" +
      (value.apiConfigured ? "api" : "noapi");
  }

  function canUseApi() {
    return settings.apiEnabled !== false && !!settings.apiConfigured && Date.now() >= apiCooldownUntil;
  }

  function isPageActive() {
    if (!settings.enabled || settings.paused) return false;
    if (pageType === "home") return !!settings.filterHomepage || !!settings.filterShorts;
    if (pageType === "watch") return !!settings.filterSidebar;
    if (pageType === "shorts") return !!settings.filterShorts;
    if (pageType === "search") return !!settings.filterSearch;
    if (pageType === "subscriptions") return !!settings.filterSubscriptions;
    return !!settings.filterOtherPages;
  }

  function isCardEnabled(meta) {
    if (meta.isShort) return !!settings.filterShorts;
    if (pageType === "home") return !!settings.filterHomepage;
    if (pageType === "watch") return !!settings.filterSidebar;
    if (pageType === "search") return !!settings.filterSearch;
    if (pageType === "subscriptions") return !!settings.filterSubscriptions;
    return !!settings.filterOtherPages;
  }

  // On a channel page (e.g. /@tseries/videos, /channel/UC...) the cards do
  // not always show the channel name because every video belongs to the page
  // owner. Derive the channel identity from the URL so channel signals and
  // channel memory still apply to every card on that page.
  function detectPageChannel() {
    const path = String(location.pathname || "");
    let match = path.match(/^\/channel\/(UC[A-Za-z0-9_-]{10,})/);
    if (match) {
      return { channelId: match[1], channelHandle: "", channelName: "", channelKey: match[1], channelHref: "/channel/" + match[1] };
    }
    match = path.match(/^\/(@[^/?#]+)/);
    if (match) {
      let handle = match[1];
      try { handle = decodeURIComponent(handle); } catch (_) {}
      const info = VideoDetector.extractChannelInfoFromHref("/" + handle);
      return {
        channelId: "",
        channelHandle: info.channelHandle || handle,
        channelName: handle.replace(/^@/, "").replace(/[-_.]+/g, " "),
        channelKey: info.channelKey,
        channelHref: "/" + handle
      };
    }
    match = path.match(/^\/(c|user)\/([^/?#]+)/);
    if (match) {
      let name = match[2];
      try { name = decodeURIComponent(name); } catch (_) {}
      const info = VideoDetector.extractChannelInfoFromHref("/" + match[1] + "/" + encodeURIComponent(name));
      return {
        channelId: "",
        channelHandle: info.channelHandle || "",
        channelName: name.replace(/[-_.]+/g, " "),
        channelKey: info.channelKey,
        channelHref: "/" + match[1] + "/" + encodeURIComponent(name)
      };
    }
    return null;
  }

  function getVisibleIds() {
    const ids = [];
    processed.forEach(function (entry, card) {
      if (!card.isConnected) return;
      if (entry.meta && entry.meta.videoId) ids.push(entry.meta.videoId);
      if (entry.replacementId) ids.push(entry.replacementId);
    });
    pendingCards.forEach(function (pending, card) {
      if (card.isConnected && pending.meta && pending.meta.videoId) ids.push(pending.meta.videoId);
    });
    return ids;
  }

  // ---------------------------------------------------------------------------
  // Eligible replacement pool (allowed videos discovered on YouTube pages)
  // ---------------------------------------------------------------------------

  function flushPoolQueue() {
    if (poolTimer) {
      clearTimeout(poolTimer);
      poolTimer = null;
    }
    if (!poolQueue.length) return;
    const items = poolQueue.splice(0, poolQueue.length);
    Storage.request("YCF_ADD_TO_POOL", { items: items }).catch(function () {});
  }

  function queuePoolCandidate(meta, classification) {
    if (!meta || !meta.videoId || !meta.title) return;
    const key = meta.videoId + "|" + (meta.channelKey || meta.channelName || "");
    if (poolQueuedIds.has(key)) return;
    poolQueuedIds.add(key);
    let country = "";
    const detected = classification && classification.detectedCountry;
    if (detected && detected.code && detected.code !== "IN" && detected.confidence >= 0.72) country = detected.code;
    const channelCountry = classification && classification.channelCountry;
    if (!country && channelCountry && channelCountry.code && channelCountry.code !== "IN" && channelCountry.confidence >= 0.72) {
      country = channelCountry.code;
    }
    poolQueue.push({
      videoId: meta.videoId,
      title: meta.title,
      channelTitle: meta.channelName || "",
      channelId: meta.channelId || "",
      channelHandle: meta.channelHandle || "",
      channelCountry: country,
      language: (classification && classification.primaryLanguage) || "",
      description: meta.description || "",
      categoryId: meta.categoryId || "",
      thumbnail: meta.thumbnail || "",
      source: "dom"
    });
    if (poolQueue.length >= 20) flushPoolQueue();
    else if (!poolTimer) {
      poolTimer = setTimeout(function () {
        poolTimer = null;
        flushPoolQueue();
      }, 450);
    }
  }

  // ---------------------------------------------------------------------------
  // Stats + badge
  // ---------------------------------------------------------------------------

  function flushStats() {
    if (statsTimer) {
      clearTimeout(statsTimer);
      statsTimer = null;
    }
    if (statsFlushing || !statsQueue.length) return;
    statsFlushing = true;
    const events = statsQueue.splice(0, statsQueue.length);
    Storage.request("YCF_STATS_EVENT", { events: events }).catch(function () {
      // Put events back (bounded) for a later retry.
      if (statsQueue.length < 80) statsQueue = events.concat(statsQueue);
    }).then(function () {
      statsFlushing = false;
      if (statsQueue.length) scheduleStatsFlush();
    });
  }

  function scheduleStatsFlush() {
    if (statsTimer) return;
    statsTimer = setTimeout(function () {
      statsTimer = null;
      flushStats();
    }, 550);
  }

  function queueStat(event) {
    statsQueue.push(event);
    if (statsQueue.length >= 14) flushStats();
    else scheduleStatsFlush();
  }

  function scheduleBadge() {
    if (badgeTimer) return;
    badgeTimer = setTimeout(function () {
      badgeTimer = null;
      Storage.request("YCF_BADGE_UPDATE", { count: pageStats.blocked, replaced: pageStats.replaced }).catch(function () {});
    }, 250);
  }

  function decisionKey(meta) {
    return (meta.videoId || meta.channelKey || meta.title) + "|" + (meta.channelKey || meta.channelName || "");
  }

  function recordDecisionStat(meta, type, decision, classification) {
    const key = decisionKey(meta);
    if (!statsRecorded.has(key)) {
      statsRecorded.add(key);
      queueStat({ type: "scan" });
    }
    const info = { type: type, country: "", language: "" };
    if (type === "block") {
      const country = decision.matchedCountry ||
        (classification.channelCountry && classification.channelCountry.code) ||
        (classification.detectedCountry && classification.detectedCountry.code) || "";
      const language = decision.matchedLanguage || classification.primaryLanguage || "";
      if (country) info.country = String(country).toUpperCase();
      if (language) info.language = String(language).toLowerCase();
    }
    const previous = decisionState.get(key);
    if (!previous) {
      decisionState.set(key, { type: info.type, country: info.country, language: info.language, replaced: false });
      queueStat(info);
      return;
    }
    const changed = previous.type !== info.type || previous.country !== info.country || previous.language !== info.language;
    if (!changed) return;
    queueStat({
      type: "correct",
      from: { type: previous.type, country: previous.country, language: previous.language },
      to: info
    });
    if (previous.replaced && info.type !== "block") {
      queueStat({ type: "correct", from: { type: "replace" }, to: null });
      previous.replaced = false;
    }
    previous.type = info.type;
    previous.country = info.country;
    previous.language = info.language;
  }

  function addReviewItem(meta, classification, decision) {
    const key = meta.videoId + "|" + (meta.channelKey || meta.channelName || "");
    if (reviewSent.has(key)) return;
    reviewSent.add(key);
    const item = {
      videoId: meta.videoId,
      title: meta.title || "Untitled video",
      channelName: meta.channelName || "",
      channelId: meta.channelId || "",
      channelHandle: meta.channelHandle || "",
      channelKey: meta.channelId || meta.channelHandle || meta.channelKey || meta.channelName || "",
      thumbnail: meta.thumbnail || "",
      indiaProbability: classification.indiaProbability,
      confidence: classification.confidence,
      reason: decision.reason || "",
      evidence: (classification.evidence || []).map(function (e) {
        return { label: e.label, direction: e.direction, weight: Math.round(e.weight * 100) / 100 };
      }),
      mode: settings.mode
    };
    Storage.request("YCF_ADD_REVIEW", { item: item }).catch(function () {});
  }

  // ---------------------------------------------------------------------------
  // Detected blocked-country channels (persisted across pages/sessions)
  // ---------------------------------------------------------------------------

  const DETECTED_CHANNELS_MAX = 500;

  function normalizeChannelKey(value) {
    return String(value == null ? "" : value).trim().toLowerCase().replace(/^@/, "");
  }

  function channelNameKeys(meta) {
    if (!meta) return [];
    const name = normalizeChannelKey(meta.channelName);
    if (!name) return [];
    return ["name:" + name, name];
  }

  function detectedChannelKeys(meta) {
    if (!meta) return [];
    const keys = [meta.channelId, meta.channelHandle, meta.channelKey]
      .concat(channelNameKeys(meta))
      .map(normalizeChannelKey).filter(Boolean);
    return keys.filter(function (key, index) { return keys.indexOf(key) === index; });
  }

  function mergeDetectedChannels(stored) {
    if (!stored || typeof stored !== "object") return;
    Object.keys(stored).forEach(function (key) {
      const entry = stored[key];
      const code = entry && (typeof entry === "string" ? entry : entry.country);
      if (!code) return;
      const norm = normalizeChannelKey(key);
      if (!norm) return;
      detectedChannels[norm] = { country: String(code).toUpperCase(), ts: (entry && entry.ts) || 0 };
    });
  }

  function scheduleDetectedChannelsSave() {
    if (detectedChannelsTimer) return;
    detectedChannelsTimer = setTimeout(function () {
      detectedChannelsTimer = null;
      flushDetectedChannels();
    }, 600);
  }

  function flushDetectedChannels() {
    if (detectedChannelsTimer) {
      clearTimeout(detectedChannelsTimer);
      detectedChannelsTimer = null;
    }
    if (!detectedChannelsDirty) return;
    detectedChannelsDirty = false;
    const entries = {};
    Object.keys(detectedChannels)
      .map(function (key) { return [key, detectedChannels[key]]; })
      .sort(function (a, b) { return (b[1].ts || 0) - (a[1].ts || 0); })
      .slice(0, DETECTED_CHANNELS_MAX)
      .forEach(function (pair) { entries[pair[0]] = pair[1]; });
    Storage.storageSet({ [Storage.DETECTED_CHANNELS_KEY]: entries }).catch(function () {});
  }

  async function loadDetectedChannels() {
    try {
      const items = await Storage.storageGet(Storage.DETECTED_CHANNELS_KEY);
      mergeDetectedChannels(items[Storage.DETECTED_CHANNELS_KEY]);
    } catch (_) { /* optional memory */ }
  }

  // Remember channels that were blocked because they were detected as coming
  // from a blocked country, so every other video from that channel is hidden
  // automatically as well (not just the individual detected video).
  function rememberBlockedChannel(meta, decision) {
    if (!decision || decision.decision !== "block") return false;
    if (decision.status === "user-blocked-channel" || decision.status === "blocked-language") return false;
    const code = String(decision.matchedCountry || "").toUpperCase();
    if (!code) return false;
    const blocked = (settings.blockedCountries || []).map(function (c) { return String(c).toUpperCase(); });
    if (blocked.indexOf(code) < 0) return false;
    const keys = detectedChannelKeys(meta);
    if (!keys.length) return false;
    const now = Date.now();
    let changed = false;
    keys.forEach(function (key) {
      if (!detectedChannels[key] || detectedChannels[key].country !== code) {
        detectedChannels[key] = { country: code, ts: now };
        changed = true;
      }
    });
    if (changed) {
      detectedChannelsDirty = true;
      scheduleDetectedChannelsSave();
    }
    return changed;
  }

  // ---------------------------------------------------------------------------
  // Classification cache (persisted across pages/sessions)
  // ---------------------------------------------------------------------------

  const CLASSIFICATION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  const CLASSIFICATION_CACHE_MAX = 800;
  // Bump when detector scoring changes so previously cached classifications
  // are recomputed instead of reusing stale decisions.
  const DETECTOR_VERSION = "4";

  function classificationSignature(meta, apiMeta) {
    const a = apiMeta || {};
    const audio = a.audioMeta || null;
    return YCF.Scoring.hashString([
      "v" + DETECTOR_VERSION,
      meta.videoId || "",
      meta.title || "",
      meta.channelName || "",
      meta.channelId || "",
      meta.description || "",
      meta.channelHandle || "",
      a.channelCountry || "",
      a.channelDescription || "",
      a.defaultAudioLanguage || "",
      a.defaultLanguage || "",
      audio ? [audio.primarySpokenLanguage || "", audio.spokenSource || "", audio.spokenAmbiguous ? "1" : "0", (audio.originalAudioLanguages || []).join(","), audio.regionIndia ? "1" : "0"].join(":") : "",
      Array.isArray(a.tags) ? a.tags.join(",") : "",
      Array.isArray(a.topicCategories) ? a.topicCategories.join(",") : "",
      Array.isArray(a.channelTopicCategories) ? a.channelTopicCategories.join(",") : ""
    ].join("|"));
  }

  function classificationCacheKey(meta, apiMeta) {
    return (meta.videoId || meta.channelKey || meta.title) + "|" + classificationSignature(meta, apiMeta);
  }

  function pruneClassificationCache() {
    if (classificationCache.size <= CLASSIFICATION_CACHE_MAX) return;
    const entries = Array.from(classificationCache.entries()).sort(function (a, b) {
      return (a[1].ts || 0) - (b[1].ts || 0);
    });
    const remove = entries.length - CLASSIFICATION_CACHE_MAX;
    for (let i = 0; i < remove; i += 1) classificationCache.delete(entries[i][0]);
  }

  function scheduleClassificationSave() {
    if (classificationCacheTimer) return;
    classificationCacheTimer = setTimeout(function () {
      classificationCacheTimer = null;
      flushClassificationCache();
    }, 800);
  }

  function flushClassificationCache() {
    if (classificationCacheTimer) {
      clearTimeout(classificationCacheTimer);
      classificationCacheTimer = null;
    }
    if (!classificationCache.size) return;
    const entries = {};
    classificationCache.forEach(function (entry, key) { entries[key] = entry; });
    Storage.storageSet({ [Storage.CLASSIFICATION_CACHE_KEY]: { entries: entries, updatedAt: Date.now() } }).catch(function () {});
  }

  async function loadClassificationCache() {
    try {
      const items = await Storage.storageGet(Storage.CLASSIFICATION_CACHE_KEY);
      const stored = items[Storage.CLASSIFICATION_CACHE_KEY];
      if (!stored || !stored.entries || typeof stored.entries !== "object") return;
      const nowTs = Date.now();
      Object.keys(stored.entries).forEach(function (key) {
        const entry = stored.entries[key];
        if (entry && entry.result && nowTs - (entry.ts || 0) < CLASSIFICATION_TTL_MS) {
          classificationCache.set(key, entry);
        }
      });
      pruneClassificationCache();
    } catch (_) { /* cache is optional */ }
  }

  function getCachedClassification(meta, apiMeta) {
    const key = classificationCacheKey(meta, apiMeta);
    const entry = classificationCache.get(key);
    if (!entry || Date.now() - (entry.ts || 0) >= CLASSIFICATION_TTL_MS) return null;
    return entry.result;
  }

  function setCachedClassification(meta, apiMeta, result) {
    const key = classificationCacheKey(meta, apiMeta);
    classificationCache.set(key, { result: result, ts: Date.now() });
    pruneClassificationCache();
    scheduleClassificationSave();
  }

  // Advance past a blocked Short in the player without showing any extension
  // UI. Uses the next reel when present, otherwise simulates YouTube's own
  // "next" shortcut (ArrowDown) so the blocked Short is skipped silently.
  function scrollShortsForward(card) {
    try {
      const scroller = card && typeof card.closest === "function" ? card.closest("#shorts-container") : null;
      if (scroller && typeof scroller.scrollBy === "function") {
        const step = scroller.clientHeight || (typeof window !== "undefined" ? window.innerHeight : 0);
        if (step > 0) {
          // Instant scrolling is required: YouTube's snap points can cancel a
          // smooth scroll before it crosses to the next Short.
          scroller.scrollBy({ top: step, behavior: "auto" });
          return true;
        }
      }
      const target = (card && typeof card.closest === "function" && card.closest("ytd-shorts")) || document.body || document.documentElement;
      if (target && typeof target.dispatchEvent === "function" && typeof KeyboardEvent === "function") {
        const init = { key: "ArrowDown", code: "ArrowDown", keyCode: 40, which: 40, bubbles: true, cancelable: true };
        target.dispatchEvent(new KeyboardEvent("keydown", init));
        return true;
      }
    } catch (_) {}
    return false;
  }

  function clickShortsNext() {
    try {
      const buttons = document.querySelectorAll("button[aria-label='Next video'], #navigation-button-down button, ytd-shorts #navigation-button-down button");
      for (let i = 0; i < buttons.length; i += 1) {
        const btn = buttons[i];
        if (btn && typeof btn.click === "function" && typeof btn.getClientRects === "function" && btn.getClientRects().length > 0) {
          btn.click();
          return true;
        }
      }
    } catch (_) {}
    return false;
  }

  function advanceToNextShort(card) {
    if (!card) return false;
    const startHref = location.href;
    try {
      const next = card.nextElementSibling;
      if (next && typeof next.matches === "function" && next.matches("ytd-reel-video-renderer") && typeof next.scrollIntoView === "function") {
        next.scrollIntoView({ behavior: "auto", block: "start" });
        return true;
      }
    } catch (_) {}
    const moved = scrollShortsForward(card);
    // Retry: while the Shorts page hydrates, YouTube can reset the feed scroll
    // position and cancel the first skip. Stop as soon as the URL changes (the
    // next Short was reached) so a blocked next Short is not skipped twice.
    const retry = function () {
      try {
        if (!card.isConnected) return;
        if (location.href !== startHref) return;
        if (card.dataset && card.dataset.ycfState !== "blocked") return;
        if (clickShortsNext()) return;
        scrollShortsForward(card);
      } catch (_) {}
    };
    setTimeout(retry, 800);
    setTimeout(function () {
      try {
        if (!card.isConnected || location.href !== startHref) return;
        if (card.dataset && card.dataset.ycfState !== "blocked") return;
        scrollShortsForward(card);
      } catch (_) {}
    }, 1800);
    return moved;
  }

  // ---------------------------------------------------------------------------
  // oEmbed channel enrichment
  // Shorts shelves and some compact cards carry no channel name in the DOM.
  // For cards that stay unclassified, ask YouTube's public oEmbed endpoint for
  // the author name/handle (same-origin, no API key) and re-evaluate.
  // ---------------------------------------------------------------------------

  const OEMBED_CONCURRENCY = 2;
  const OEMBED_MAX_LOOKUPS = 80;

  function resetOembedQueue() {
    oembedQueue.length = 0;
    oembedWaiting.clear();
  }

  async function fetchOembedChannel(videoId) {
    if (!videoId || typeof fetch !== "function") return null;
    if (oembedCache.has(videoId)) return oembedCache.get(videoId);
    const targets = [
      "https://www.youtube.com/shorts/" + encodeURIComponent(videoId),
      "https://www.youtube.com/watch?v=" + encodeURIComponent(videoId)
    ];
    for (let i = 0; i < targets.length; i += 1) {
      try {
        const res = await fetch("https://www.youtube.com/oembed?url=" + encodeURIComponent(targets[i]) + "&format=json", { credentials: "omit" });
        if (!res || !res.ok) continue;
        const data = await res.json();
        const name = collapseText(data && data.author_name ? data.author_name : "");
        if (!name) continue;
        let handle = "";
        const m = /youtube\.com\/(@[^/?#]+)/.exec(String(data.author_url || ""));
        if (m) handle = "@" + m[1].replace(/^@/, "");
        const out = { channelName: name, channelHandle: handle };
        oembedCache.set(videoId, out);
        return out;
      } catch (_) { /* try the next URL form */ }
    }
    oembedCache.set(videoId, null);
    return null;
  }

  function enqueueOembedRefine(card, meta, entry) {
    if (!active || !card || !meta || !meta.videoId) return;
    if (meta.channelName || meta.channelHandle || meta.channelId) return;
    if (oembedWaiting.has(card)) return;
    if (oembedLookups + oembedQueue.length >= OEMBED_MAX_LOOKUPS) return;
    oembedWaiting.set(card, { meta: meta, entry: entry, token: pageToken });
    oembedQueue.push(card);
    pumpOembedQueue();
  }

  function pumpOembedQueue() {
    while (oembedInFlight < OEMBED_CONCURRENCY && oembedQueue.length) {
      const card = oembedQueue.shift();
      const waiting = oembedWaiting.get(card);
      if (!waiting) continue;
      if (waiting.token !== pageToken || !card.isConnected || processed.get(card) !== waiting.entry) {
        oembedWaiting.delete(card);
        continue;
      }
      oembedLookups += 1;
      oembedInFlight += 1;
      fetchOembedChannel(waiting.meta.videoId).then(function (channel) {
        applyOembedRefine(card, waiting, channel);
      }).catch(function () {}).then(function () {
        oembedInFlight -= 1;
        pumpOembedQueue();
      });
    }
  }

  function applyOembedRefine(card, waiting, channel) {
    oembedWaiting.delete(card);
    if (!channel || !active) return;
    if (waiting.token !== pageToken || !card.isConnected) return;
    const entry = processed.get(card);
    if (!entry || entry !== waiting.entry || entry.state !== "allowed") return;
    const meta = Object.assign({}, waiting.meta, {
      channelName: channel.channelName || waiting.meta.channelName || "",
      channelHandle: channel.channelHandle || waiting.meta.channelHandle || ""
    });
    restoreOne(card);
    processCardNow(card, meta, null, { skipPool: true });
  }

  // ---------------------------------------------------------------------------
  // Audio-language probe
  // The player's original audio track / spoken language is what catches
  // English-titled videos with Hindi audio. The background worker only stores
  // the parsed result; the watch page itself is fetched same-origin from this
  // content script with the user's real YouTube session. That is far more
  // reliable than an anonymous background fetch (which YouTube rate-limits
  // with HTTP 429 once a feed has a few dozen cards).
  // ---------------------------------------------------------------------------

  const AUDIO_BATCH_SIZE = 24;
  const AUDIO_FETCH_CONCURRENCY = 6;
  const AUDIO_MAX_CONCURRENCY = 8;
  const AUDIO_MIN_CONCURRENCY = 2;
  const AUDIO_FETCH_TIMEOUT_MS = 12000;
  const AUDIO_MAX_ATTEMPTS = 2;
  const AUDIO_THROTTLE_BACKOFF_MS = 15000;
  const AUDIO_MAX_HTML_BYTES = 3 * 1024 * 1024;

  // The probe is only useful when the active mode can act on audio language:
  // channel mode ignores it, and strict mode only blocks Indian audio while
  // India is a blocked country. Skipping it saves a watch-page fetch per card.
  function audioProbeActive() {
    if (settings.audioProbeEnabled === false) return false;
    if (!AudioMeta || typeof AudioMeta.extractFromHtml !== "function") return false;
    if (settings.mode === "channel") return false;
    if (settings.mode === "strict") {
      const blocked = (settings.blockedCountries || []).map(function (c) { return String(c).toUpperCase(); });
      if (blocked.indexOf("IN") < 0) return false;
    }
    return true;
  }

  // A card shows a loading placeholder (skeleton + spinner, layout preserved)
  // until its audio language is known, so a blocked-language video is never
  // shown even briefly and the page keeps its shape while cards verify.
  function setCardPending(card, pending) {
    if (!card || !card.classList) return;
    try {
      if (pending) card.classList.add("ycf-pending");
      else card.classList.remove("ycf-pending");
    } catch (_) {}
  }

  function clearAllPending() {
    try {
      const nodes = document.querySelectorAll(".ycf-pending");
      for (let i = 0; i < nodes.length; i += 1) nodes[i].classList.remove("ycf-pending");
    } catch (_) {}
  }

  function resetAudioQueue() {
    audioQueue.length = 0;
    audioWaiters.clear();
    audioRequested.clear();
    audioAttempts.clear();
    audioRetryTimers.forEach(function (timer) { clearTimeout(timer); });
    audioRetryTimers.clear();
    if (audioTimer) {
      clearTimeout(audioTimer);
      audioTimer = null;
    }
  }

  function withAudioMeta(apiMeta, videoId) {
    if (!videoId || !audioCache.has(videoId)) return apiMeta || null;
    const base = apiMeta ? Object.assign({}, apiMeta) : {};
    base.audioMeta = audioCache.get(videoId) || null;
    return base;
  }

  function enqueueAudioLookup(videoId, waiter) {
    if (!videoId || !audioProbeActive()) return;
    if (audioCache.has(videoId)) return;
    if (audioRequested.has(videoId)) {
      if (waiter) {
        const list = audioWaiters.get(videoId) || [];
        list.push(waiter);
        audioWaiters.set(videoId, list);
      }
      return;
    }
    audioRequested.add(videoId);
    audioQueue.push(videoId);
    if (waiter) audioWaiters.set(videoId, [waiter]);
    scheduleAudioFlush();
  }

  function scheduleAudioFlush(delayMs) {
    if (audioTimer || audioInFlight) return;
    audioTimer = setTimeout(function () {
      audioTimer = null;
      flushAudioQueue();
    }, typeof delayMs === "number" ? delayMs : 120);
  }

  function scheduleAudioRetry(videoId, delayMs) {
    if (audioRetryTimers.has(videoId)) return;
    const timer = setTimeout(function () {
      audioRetryTimers.delete(videoId);
      if (!audioRequested.has(videoId) || audioCache.has(videoId)) return;
      audioQueue.push(videoId);
      scheduleAudioFlush();
    }, Math.max(500, delayMs));
    audioRetryTimers.set(videoId, timer);
  }

  function finishAudio(videoId, data) {
    audioCache.set(videoId, data);
    const waiters = audioWaiters.get(videoId) || [];
    audioWaiters.delete(videoId);
    applyAudioResult(videoId, data, waiters);
  }

  function handleAudioFailure(videoId, result) {
    const info = result || {};
    const attempts = (audioAttempts.get(videoId) || 0) + 1;
    audioAttempts.set(videoId, attempts);
    if (info.retryable !== false && attempts < AUDIO_MAX_ATTEMPTS) {
      const delay = info.throttled
        ? Math.max(2000, (info.throttledUntil || Date.now() + AUDIO_THROTTLE_BACKOFF_MS) - Date.now() + Math.floor(Math.random() * 3000))
        : 1000 * attempts + Math.floor(Math.random() * 500);
      scheduleAudioRetry(videoId, delay);
      return;
    }
    // Give up: reveal the card as allowed rather than leaving it hidden.
    audioAttempts.delete(videoId);
    finishAudio(videoId, null);
  }

  function parsePlayerResponseText(text, videoId) {
    if (!text || !AudioMeta || typeof AudioMeta.extractFromHtml !== "function") return null;
    const meta = AudioMeta.extractFromHtml(text);
    if (!meta) return null;
    meta.videoId = videoId;
    return meta;
  }

  // The watch page is 1.7-3.5 MB, but ytInitialPlayerResponse is complete
  // around the 0.9 MB mark. Reading the body as a stream and cancelling as
  // soon as the player response is complete avoids downloading and decoding
  // the rest of the page (roughly half the bytes, and a faster, steadier
  // resolve time on slow feeds).
  async function readAudioMetaFromResponse(response, videoId) {
    const body = response && response.body;
    if (body && typeof body.getReader === "function" && typeof TextDecoder === "function" && typeof AudioMeta.findPlayerResponseEnd === "function") {
      let reader = null;
      try {
        reader = body.getReader();
      } catch (_) {
        reader = null;
      }
      if (reader) {
        const decoder = new TextDecoder("utf-8");
        let text = "";
        try {
          while (true) {
            const chunk = await reader.read();
            if (!chunk || chunk.done) break;
            if (chunk.value && chunk.value.byteLength) {
              text += decoder.decode(chunk.value, { stream: true });
            }
            if (text.length > AUDIO_MAX_HTML_BYTES) {
              try { await reader.cancel(); } catch (_) {}
              break;
            }
            if (text.indexOf("ytInitialPlayerResponse") >= 0) {
              const end = AudioMeta.findPlayerResponseEnd(text);
              if (end > 0) {
                const slice = text.slice(0, end + 1);
                try { await reader.cancel(); } catch (_) {}
                return parsePlayerResponseText(slice, videoId);
              }
            }
          }
        } catch (_) {
          // Fall through to whatever was buffered before the stream broke.
        }
        text += decoder.decode();
        return parsePlayerResponseText(text, videoId);
      }
    }
    const html = await response.text();
    return parsePlayerResponseText(html, videoId);
  }

  async function fetchWatchAudioMeta(videoId) {
    if (typeof fetch !== "function" || !AudioMeta || typeof AudioMeta.extractFromHtml !== "function") {
      return { ok: false, retryable: false };
    }
    const controller = typeof AbortController === "function" ? new AbortController() : null;
    const timer = controller ? setTimeout(function () { try { controller.abort(); } catch (_) {} }, AUDIO_FETCH_TIMEOUT_MS) : null;
    try {
      const response = await fetch("/watch?v=" + encodeURIComponent(videoId) + "&hl=en&persist_hl=1", {
        method: "GET",
        credentials: "include",
        redirect: "follow",
        cache: "no-store",
        headers: { Accept: "text/html,application/xhtml+xml" },
        signal: controller ? controller.signal : undefined
      });
      if (!response) return { ok: false };
      const finalUrl = String(response.url || "");
      if (response.status === 429 || /\/sorry\//.test(finalUrl) || /consent\./.test(finalUrl)) {
        return { ok: false, throttled: true };
      }
      if (response.status === 404 || response.status === 410) return { ok: false, retryable: false };
      if (!response.ok) return { ok: false, retryable: response.status >= 500 || response.status === 408 || response.status === 0 };
      const meta = await readAudioMetaFromResponse(response, videoId);
      if (!meta) return { ok: false };
      return { ok: true, data: meta };
    } catch (_) {
      return { ok: false };
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function audioWorker(queue, saveItems) {
    while (queue.length) {
      const id = queue.shift();
      if (Date.now() < audioThrottleUntil) {
        handleAudioFailure(id, { throttled: true, throttledUntil: audioThrottleUntil });
        continue;
      }
      const result = await fetchWatchAudioMeta(id);
      if (result && result.ok) {
        audioAttempts.delete(id);
        saveItems[id] = result.data;
        finishAudio(id, result.data);
        // Slowly ramp concurrency back up after a clean streak; a throttle
        // event halves it again.
        audioSuccessStreak += 1;
        if (audioSuccessStreak >= 8 && audioConcurrency < AUDIO_MAX_CONCURRENCY) {
          audioConcurrency += 1;
          audioSuccessStreak = 0;
        }
        continue;
      }
      audioSuccessStreak = 0;
      if (result && result.throttled) {
        audioThrottleUntil = Date.now() + AUDIO_THROTTLE_BACKOFF_MS;
        result.throttledUntil = audioThrottleUntil;
        audioConcurrency = Math.max(AUDIO_MIN_CONCURRENCY, Math.floor(audioConcurrency / 2));
      }
      handleAudioFailure(id, result);
    }
  }

  async function probeAudioBatch(ids) {
    const queue = ids.slice();
    const saveItems = {};
    const workers = [];
    const count = Math.min(audioConcurrency, queue.length);
    for (let i = 0; i < count; i += 1) workers.push(audioWorker(queue, saveItems));
    await Promise.all(workers);
    if (Object.keys(saveItems).length) {
      try {
        await Storage.request("YCF_SAVE_AUDIO_META", { items: saveItems });
      } catch (_) {}
    }
  }

  async function flushAudioQueue() {
    if (audioInFlight || !audioQueue.length) return;
    audioInFlight = true;
    const ids = audioQueue.splice(0, AUDIO_BATCH_SIZE);
    try {
      // 1. Reuse results stored by earlier page loads.
      let cached = null;
      try {
        cached = await Storage.request("YCF_GET_AUDIO_META", { items: ids.map(function (id) { return { videoId: id }; }) });
      } catch (_) {
        cached = null;
      }
      const cachedMap = cached && cached.items && typeof cached.items === "object" ? cached.items : {};
      const remaining = [];
      ids.forEach(function (id) {
        const data = Object.prototype.hasOwnProperty.call(cachedMap, id) ? cachedMap[id] : null;
        if (data) {
          finishAudio(id, data);
        } else {
          remaining.push(id);
        }
      });
      // 2. Fetch whatever is still unknown from the real YouTube session.
      if (remaining.length) await probeAudioBatch(remaining);
    } finally {
      audioInFlight = false;
    }
    if (audioQueue.length) scheduleAudioFlush();
  }

  function applyAudioResult(videoId, data, waiters) {
    const handled = new Set();
    (waiters || []).forEach(function (waiter) {
      if (!waiter || waiter.kind !== "card" || !waiter.card || !waiter.card.isConnected) return;
      if (waiter.token !== pageToken) return;
      const card = waiter.card;
      if (handled.has(card)) return;
      handled.add(card);
      const entry = processed.get(card);
      if (!entry || entry.state !== "allowed" || entry.meta.videoId !== videoId) {
        // Not processed (or already blocked/replaced): make sure the pending
        // veil is not left behind on a visible card.
        setCardPending(card, false);
        return;
      }
      const meta = entry.meta;
      const apiMeta = entry.apiMeta || null;
      restoreOne(card);
      processCardNow(card, meta, apiMeta, { skipPool: true, reevaluating: true });
    });
  }

  // ---------------------------------------------------------------------------
  // Processing
  // ---------------------------------------------------------------------------

  function processCardNow(card, meta, apiMeta, options) {
    if (!active || !card.isConnected || processed.has(card)) return;
    const reevaluating = !!(options && options.reevaluating);
    apiMeta = withAudioMeta(apiMeta, meta && meta.videoId);
    let classification = getCachedClassification(meta, apiMeta);
    if (!classification) {
      try {
        classification = CountryDetector.classify(meta, apiMeta);
        setCachedClassification(meta, apiMeta, classification);
      } catch (error) {
        log.warn("Classification failed", error && error.message);
        return;
      }
    }
    let decision;
    try {
      decision = FilteringEngine.evaluate(classification, settings, {
        channelKeys: [meta.channelId, meta.channelHandle, meta.channelKey, meta.channelName].concat(channelNameKeys(meta)).filter(Boolean),
        detectedChannels: detectedChannels
      });
    } catch (error) {
      log.warn("Filtering evaluation failed", error && error.message);
      return;
    }

    const entry = {
      meta: meta,
      apiMeta: apiMeta || null,
      classification: classification,
      decision: decision,
      state: "allowed",
      pageToken: pageToken,
      replacementId: null
    };
    pageStats.scanned += 1;
    if (reevaluating) {
      // The card was already counted as allowed before this re-evaluation.
      pageStats.allowed = Math.max(0, pageStats.allowed - 1);
      pageStats.scanned = Math.max(0, pageStats.scanned - 1);
    }

    if (decision.decision === "block") {
      entry.state = "blocked";
      setCardPending(card, false);
      const learnedChannel = rememberBlockedChannel(meta, decision);
      processed.set(card, entry);
      engine.hideCard(card, { layout: meta.layout, reason: decision.reason });
      if (meta.layout === "shortPlayer") advanceToNextShort(card);
      pageStats.blocked += 1;
      recordDecisionStat(meta, "block", decision, classification);
      scheduleBadge();
      // A newly learned blocked channel can apply to other cards already on
      // the page (for example cards that passed before the audio probe came back).
      if (learnedChannel && !(options && options.noRescan)) setTimeout(reevaluateAllowedCards, 0);

      if (decision.replacementEligible) {
        if (poolQueue.length) flushPoolQueue();
        const jobToken = pageToken;
        engine.enqueueReplacement({
          meta: meta,
          classification: classification,
          context: { card: card, layout: meta.layout, reason: decision.reason },
          isValid: function () {
            return active && pageToken === jobToken && card.isConnected &&
              processed.get(card) === entry && entry.state === "blocked";
          }
        }).catch(function (error) {
          log.debug("Replacement job error", error && error.message);
        });
      }
      return;
    }

    if (decision.decision === "review") {
      entry.state = "review";
      setCardPending(card, false);
      processed.set(card, entry);
      engine.addReviewBadge(card, { reason: decision.reason });
      pageStats.reviewed += 1;
      const statType = decision.status === "unclassified" || decision.status === "unknown" ? "unknown" : "uncertain";
      recordDecisionStat(meta, statType, decision, classification);
      addReviewItem(meta, classification, decision);
      return;
    }

    processed.set(card, entry);
    card.dataset.ycfState = "allowed";
    pageStats.allowed += 1;
    recordDecisionStat(meta, "allow", decision, classification);
    if (decision.status === "unclassified" || decision.status === "unknown") {
      enqueueOembedRefine(card, meta, entry);
    }
    if (!(options && options.skipPool)) queuePoolCandidate(meta, classification);
    // Videos that look allowed on DOM signals alone are probed for their real
    // audio language (catches English-titled videos with Hindi audio). Until
    // the probe resolves the card shows a loading placeholder instead of its
    // content, so a blocked-language video is never shown even for a moment.
    const awaitingAudio = audioProbeActive() && decision.status !== "trusted-channel" && !!meta.videoId && !audioCache.has(meta.videoId);
    if (awaitingAudio) {
      setCardPending(card, true);
      enqueueAudioLookup(meta.videoId, { kind: "card", card: card, entry: entry, token: pageToken });
    } else {
      setCardPending(card, false);
    }
  }

  function reevaluateAllowedCards() {
    if (!active) return;
    const pending = [];
    processed.forEach(function (entry, card) {
      if (entry && entry.state === "allowed" && card.isConnected) pending.push([card, entry]);
    });
    pending.forEach(function (pair) {
      const card = pair[0];
      const entry = pair[1];
      if (processed.get(card) !== entry) return;
      const meta = entry.meta;
      const apiMeta = entry.apiMeta || null;
      restoreOne(card);
      processCardNow(card, meta, apiMeta, { skipPool: true, reevaluating: true });
    });
  }

  function schedulePendingFlush() {    if (pendingFlushTimer || metadataFlushInFlight) return;
    const delay = pendingCards.size >= 20 ? 0 : 110;
    pendingFlushTimer = setTimeout(function () {
      pendingFlushTimer = null;
      flushPendingMetadata();
    }, delay);
  }

  function handleApiError(error) {
    const code = error && error.code ? error.code : "API_ERROR";
    if (code === "API_KEY_INVALID") apiCooldownUntil = Date.now() + 15 * 60 * 1000;
    else if (code === "API_QUOTA_EXCEEDED" || code === "SEARCH_RATE_LIMITED") apiCooldownUntil = Date.now() + 10 * 60 * 1000;
    else apiCooldownUntil = Date.now() + 60 * 1000;
    if (!apiErrorLogged) {
      apiErrorLogged = true;
      log.warn("YouTube Data API unavailable; continuing with on-page signals only (" + code + ").");
    }
  }

  async function flushPendingMetadata() {
    if (metadataFlushInFlight || !pendingCards.size) return;
    metadataFlushInFlight = true;
    try {
      const batch = [];
      pendingCards.forEach(function (pending, card) {
        if (batch.length < 40) batch.push([card, pending]);
      });
      batch.forEach(function (pair) { pendingCards.delete(pair[0]); });
      if (!batch.length) return;
      const requestToken = pageToken;
      const items = batch.map(function (pair) {
        const pending = pair[1];
        return {
          key: pending.key,
          videoId: pending.meta.videoId,
          channelId: pending.meta.channelId,
          channelHandle: pending.meta.channelHandle,
          channelName: pending.meta.channelName,
          title: pending.meta.title
        };
      });
      let response = null;
      let failed = false;
      try {
        response = await Storage.request("YCF_GET_METADATA", { items: items });
      } catch (error) {
        failed = true;
        handleApiError(error);
      }
      if (response) {
        if (response.error) {
          handleApiError(response.error);
          failed = true;
        }
        const map = response.items || {};
        batch.forEach(function (pair) {
          const pending = pair[1];
          if (Object.prototype.hasOwnProperty.call(map, pending.key)) {
            metadataCache.set(pending.key, map[pending.key]);
          } else if (!failed) {
            metadataCache.set(pending.key, null);
          }
        });
      }
      if (requestToken !== pageToken) return;
      batch.forEach(function (pair) {
        const card = pair[0];
        const pending = pair[1];
        if (!card.isConnected) return;
        const apiMeta = metadataCache.has(pending.key) ? metadataCache.get(pending.key) : null;
        const existing = processed.get(card);
        if (existing) {
          // Already evaluated with on-page signals. Refine with API metadata
          // only when the API actually returned data for this video.
          if (!apiMeta || pending.token !== pageToken) return;
          const meta = existing.meta || pending.meta;
          let refinedClassification;
          let refinedDecision;
          try {
            refinedClassification = CountryDetector.classify(meta, apiMeta);
            refinedDecision = FilteringEngine.evaluate(refinedClassification, settings, {
              channelKeys: [meta.channelId, meta.channelHandle, meta.channelKey, meta.channelName].concat(channelNameKeys(meta)).filter(Boolean),
              detectedChannels: detectedChannels
            });
          } catch (_) { return; }
          if (existing.state === "allowed" && refinedDecision.decision === "allow") {
            queuePoolCandidate(meta, refinedClassification);
          }
          const previous = existing.decision || {};
          if (refinedDecision.decision === previous.decision && refinedDecision.status === previous.status && refinedDecision.matchedCountry === previous.matchedCountry) return;
          restoreOne(card);
          processCardNow(card, meta, apiMeta);
          return;
        }
        pendingCards.delete(card);
        processCardNow(card, pending.meta, apiMeta);
      });
    } finally {
      metadataFlushInFlight = false;
      if (pendingCards.size) schedulePendingFlush();
    }
  }

  function restoreOne(card) {
    if (!card) return;
    engine.restoreCard(card);
    setCardPending(card, false);
    if (card.dataset && card.dataset.ycfState === "allowed") delete card.dataset.ycfState;
    processed.delete(card);
    pendingCards.delete(card);
  }

  function restoreAllProcessed() {
    const cards = Array.from(processed.keys());
    cards.forEach(function (card) {
      try {
        engine.restoreCard(card);
        // Cards still on screen show the loading placeholder until they are
        // re-evaluated for the new page, so blocked content never flashes
        // during SPA navigation.
        setCardPending(card, card.isConnected);
        if (card.dataset && card.dataset.ycfState === "allowed") delete card.dataset.ycfState;
      } catch (_) {}
    });
    processed.clear();
    pendingCards.clear();
    resetOembedQueue();
    resetAudioQueue();
    if (pendingFlushTimer) {
      clearTimeout(pendingFlushTimer);
      pendingFlushTimer = null;
    }
    pageStats = emptyPageStats();
  }

  function scanCards(cards, force) {
    if (!active) return;
    const list = Array.from(new Set(cards || []));
    for (let i = 0; i < list.length; i += 1) {
      const card = list[i];
      if (!card || !card.isConnected) continue;
      const existingBefore = processed.get(card);
      if (existingBefore && !force && (existingBefore.state === "replaced" || existingBefore.state === "blocked")) {
        const stillOwned = card.style.display === "none" || !!card.querySelector(".ycf-replacement, .ycf-short-overlay");
        if (stillOwned) continue;
        // YouTube recycled the card and removed our node: drop the old state
        // and evaluate the newly rendered content.
        restoreOne(card);
      }
      const meta = VideoDetector.extractCard(card, pageType);
      if (!meta) continue;
      if (pageChannel && !meta.channelId && !meta.channelHandle && !meta.channelName) {
        meta.channelId = pageChannel.channelId || "";
        meta.channelHandle = pageChannel.channelHandle || "";
        meta.channelName = pageChannel.channelName || "";
        meta.channelKey = pageChannel.channelKey || meta.channelKey;
        meta.channelHref = pageChannel.channelHref || "";
      }
      const existingAfterExtract = processed.get(card);
      if (existingAfterExtract && !force && existingAfterExtract.meta.videoId !== meta.videoId) {
        // YouTube reused this renderer node for a different video: drop the
        // old state (hidden/replaced/allowed) and evaluate the new content.
        restoreOne(card);
      }
      const existing = processed.get(card);
      if (existing) {
        if (!force && existing.meta.videoId === meta.videoId) {
          const wasIncomplete = !existing.meta.title || !existing.meta.channelName;
          const nowMoreComplete = !!meta.title && (!!meta.channelName || !!existing.meta.channelName);
          if (!(wasIncomplete && nowMoreComplete)) continue;
        }
        restoreOne(card);
      }
      if (!isCardEnabled(meta)) {
        setCardPending(card, false);
        continue;
      }
      if (pendingCards.has(card)) {
        const pending = pendingCards.get(card);
        if (!force && pending.meta.videoId === meta.videoId && pending.token === pageToken) continue;
        pendingCards.delete(card);
      }
      const key = meta.videoId || ("ch:" + (meta.channelKey || meta.channelName || meta.title));
      if (canUseApi() && key && !metadataCache.has(key)) {
        pendingCards.set(card, { meta: meta, key: key, token: pageToken });
        schedulePendingFlush();
        // Evaluate immediately with on-page signals so blocked cards are
        // hidden without waiting for the API round-trip; the API response
        // later refines the decision in flushPendingMetadata.
        processCardNow(card, meta, null, { skipPool: true });
        continue;
      }
      const apiMeta = metadataCache.get(key) || null;
      processCardNow(card, meta, apiMeta);
    }
  }

  function scheduleScan(force) {
    if (force) scanForcePending = true;
    if (scanTimer) return;
    scanTimer = setTimeout(function () {
      scanTimer = null;
      const shouldForce = scanForcePending;
      scanForcePending = false;
      if (!active || !scanner) return;
      scanCards(scanner.findCards(document), shouldForce);
    }, 180);
  }

  function cleanupDisconnected() {
    processed.forEach(function (entry, card) {
      if (!card.isConnected) {
        processed.delete(card);
        pendingCards.delete(card);
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Player end-screen suggestions (rendered inside #movie_player, not cards)
  // ---------------------------------------------------------------------------

  const PLAYER_SUGGESTION_SELECTOR = ".ytp-videowall-still, .ytp-ce-video, .ytp-ce-playlist";

  function collapseText(value) {
    return String(value == null ? "" : value).replace(/\s+/g, " ").trim();
  }

  function playerSuggestionInfo(el) {
    if (!el || typeof el.querySelector !== "function") return null;
    let title = "";
    const titleEl = el.querySelector(".ytp-videowall-still-info-title, .ytp-ce-video-title, .ytp-ce-playlist-title");
    if (titleEl) title = collapseText(titleEl.textContent);
    const aria = el.getAttribute ? (el.getAttribute("aria-label") || "") : "";
    let channelName = "";
    if (aria) {
      const parts = aria.split(/\s+by\s+/i);
      if (!title) title = collapseText(parts[0]);
      if (parts.length > 1) channelName = collapseText(parts[parts.length - 1]);
    }
    if (!title) return null;
    return { title: title, channelName: channelName };
  }

  function scanPlayerSuggestions() {
    if (!active || pageType !== "watch") return;
    const nodes = document.querySelectorAll(PLAYER_SUGGESTION_SELECTOR);
    for (let i = 0; i < nodes.length; i += 1) {
      const el = nodes[i];
      const info = playerSuggestionInfo(el);
      if (!info) continue;
      const marker = info.title + "|" + info.channelName;
      if (el.dataset && el.dataset.ycfPlayerMarker === marker) continue;
      const meta = {
        videoId: (el.dataset && el.dataset.videoId) || ("player:" + info.title),
        title: info.title,
        channelName: info.channelName,
        channelId: "",
        channelHandle: "",
        channelKey: "",
        description: ""
      };
      let decision;
      try {
        const classification = CountryDetector.classify(meta);
        decision = FilteringEngine.evaluate(classification, settings, {
          channelKeys: info.channelName ? channelNameKeys(meta) : [],
          detectedChannels: detectedChannels
        });
      } catch (_) { continue; }
      if (el.dataset) {
        el.dataset.ycfPlayerMarker = marker;
        el.dataset.ycfPlayerState = decision.decision === "block" ? "blocked" : "allowed";
      }
      el.style.display = decision.decision === "block" ? "none" : "";
    }
  }

  function restorePlayerSuggestions() {
    const nodes = document.querySelectorAll(PLAYER_SUGGESTION_SELECTOR);
    for (let i = 0; i < nodes.length; i += 1) {
      const el = nodes[i];
      if (el.dataset && el.dataset.ycfPlayerState) {
        el.style.display = "";
        delete el.dataset.ycfPlayerState;
        delete el.dataset.ycfPlayerMarker;
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Navigation + settings lifecycle
  // ---------------------------------------------------------------------------

  function resetForNewPage() {
    pageToken += 1;
    flushPoolQueue();
    poolQueuedIds.clear();
    restoreAllProcessed();
    restorePlayerSuggestions();
    engine.resetFeed();
    statsRecorded.clear();
    decisionState.clear();
    reviewSent.clear();
    pageStats = emptyPageStats();
    pageType = VideoDetector.detectPageTypeFromPath(location.pathname, location.search);
    pageChannel = detectPageChannel();
    active = isPageActive();
    if (active) scanner.start();
    else { scanner.stop(); clearAllPending(); }
    scheduleBadge();
    if (active) {
      scheduleScan(true);
      if (pageType === "watch") scanPlayerSuggestions();
      setTimeout(function () {
        if (active && scanner) scanCards(scanner.findCards(document), false);
      }, 700);
    }
  }

  function handleNavigation() {
    if (location.href === lastHref) return;
    const oldPageType = pageType;
    const newPageType = VideoDetector.detectPageTypeFromPath(location.pathname, location.search);
    lastHref = location.href;
    // Scrolling through Shorts changes the URL but keeps the same feed.
    if (oldPageType === "shorts" && newPageType === "shorts") {
      pageType = newPageType;
      if (active) {
        // YouTube may reuse the same renderer node for the next Short: clear
        // the previous Short's state so the new one is evaluated on its own.
        Array.from(processed.keys()).forEach(function (card) {
          const entry = processed.get(card);
          if (entry && entry.meta && entry.meta.layout === "shortPlayer") restoreOne(card);
        });
        scheduleScan(false);
      }
      return;
    }
    resetForNewPage();
  }

  function applySettingsNow() {
    pageToken += 1;
    restoreAllProcessed();
    restorePlayerSuggestions();
    engine.resetFeed();
    active = isPageActive();
    if (active) scanner.start();
    else { scanner.stop(); clearAllPending(); }
    scheduleBadge();
    if (active) {
      scheduleScan(true);
      if (pageType === "watch") scanPlayerSuggestions();
    }
  }

  function handleSettingsChange(nextSettings) {
    const oldSignature = behaviorSignature(settings);
    if (settings.apiConfigured !== nextSettings.apiConfigured || settings.apiEnabled !== nextSettings.apiEnabled) {
      apiCooldownUntil = 0;
      apiErrorLogged = false;
    }
    settings = nextSettings;
    Logger.setDebug(!!settings.debugLogging);
    if (behaviorSignature(settings) === oldSignature) return;
    if (settingsApplyTimer) clearTimeout(settingsApplyTimer);
    settingsApplyTimer = setTimeout(function () {
      settingsApplyTimer = null;
      applySettingsNow();
    }, 140);
  }

  function attachRuntimeListener() {
    const ext = Storage.getExt();
    if (!ext || !ext.runtime || !ext.runtime.onMessage) return;
    ext.runtime.onMessage.addListener(function (message, sender, sendResponse) {
      if (message && message.type === "YCF_GET_PAGE_STATS") {
        sendResponse({
          ok: true,
          data: {
            pageType: pageType,
            active: active,
            blocked: pageStats.blocked,
            replaced: pageStats.replaced,
            scanned: pageStats.scanned,
            allowed: pageStats.allowed,
            reviewed: pageStats.reviewed
          }
        });
        return false;
      }
      return false;
    });
  }

  async function init() {
    try {
      settings = await Storage.loadSettings();
    } catch (error) {
      log.warn("Could not load settings; using defaults.", error && error.message);
      settings = Storage.createDefaultSettings();
    }
    Logger.setDebug(!!settings.debugLogging);
    pageType = VideoDetector.detectPageTypeFromPath(location.pathname, location.search);
    pageChannel = detectPageChannel();
    lastHref = location.href;
    await loadClassificationCache();
    await loadDetectedChannels();

    engine = new ReplacementEngine({
      getSettings: function () { return settings; },
      getVisibleIds: getVisibleIds,
      logger: log,
      onReplaced: function (card, candidate) {
        const entry = processed.get(card);
        if (entry) {
          entry.state = "replaced";
          entry.replacementId = candidate.videoId;
          const state = decisionState.get(decisionKey(entry.meta));
          if (state && !state.replaced) {
            state.replaced = true;
            queueStat({ type: "replace" });
          }
        }
        pageStats.replaced += 1;
        scheduleBadge();
      }
    });

    scanner = new DomScanner({
      onCards: function (cards) {
        if (active) scanCards(cards, false);
      },
      debounceMs: 180
    });

    active = isPageActive();
    if (active) scanner.start();

    Storage.onStorageChanged(function (changes, areaName) {
      if (areaName !== "local") return;
      if (changes[Storage.CLASSIFICATION_CACHE_KEY] && !changes[Storage.CLASSIFICATION_CACHE_KEY].newValue) {
        classificationCache.clear();
      }
      if (changes[Storage.DETECTED_CHANNELS_KEY]) {
        detectedChannels = {};
        mergeDetectedChannels(changes[Storage.DETECTED_CHANNELS_KEY].newValue);
      }
      if (!changes[Storage.SETTINGS_KEY]) return;
      const next = Storage.sanitizeSettings(changes[Storage.SETTINGS_KEY].newValue || {});
      handleSettingsChange(next);
    });

    const onNav = function () { setTimeout(handleNavigation, 60); };
    window.addEventListener("yt-navigate-finish", onNav);
    document.addEventListener("yt-navigate-finish", onNav);
    window.addEventListener("yt-page-data-updated", onNav);
    window.addEventListener("popstate", onNav);

    pollTimer = setInterval(function () {
      handleNavigation();
      if (!active || document.hidden) return;
      if (pageType === "watch") scanPlayerSuggestions();
    }, 1200);
    if (pollTimer && typeof pollTimer.unref === "function") pollTimer.unref();
    sweepTimer = setInterval(function () {
      if (!active || document.hidden || !scanner) return;
      cleanupDisconnected();
      scanCards(scanner.findCards(document), false);
      if (pageType === "watch") scanPlayerSuggestions();
    }, 3600);
    if (sweepTimer && typeof sweepTimer.unref === "function") sweepTimer.unref();

    document.addEventListener("visibilitychange", function () {
      if (document.hidden) { flushStats(); flushClassificationCache(); }
      else if (active) scheduleScan(false);
    });
    window.addEventListener("pagehide", function () { flushStats(); flushClassificationCache(); flushDetectedChannels(); flushPoolQueue(); });

    attachRuntimeListener();
    scheduleBadge();
    if (active) scheduleScan(true);

    log.info("Content controller ready", { pageType: pageType, active: active, mode: settings.mode });
  }

  init().catch(function (error) {
    log.error("Initialization failed", error && error.message);
  });
})();
