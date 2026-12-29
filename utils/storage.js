/*
 * Settings schema, validation and cross-browser storage helpers.
 * Uses callback-style chrome.* APIs wrapped in Promises, which works in both
 * Chrome MV3 and Firefox MV3 (chrome.* namespace is available in Firefox).
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.YCF = root.YCF || {};
    root.YCF.Storage = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  const SETTINGS_KEY = "ycf_settings";
  const STATS_KEY = "ycf_stats";
  const REVIEW_KEY = "ycf_review_queue";
  const META_CACHE_KEY = "ycf_meta_cache";
  const SEARCH_CACHE_KEY = "ycf_search_cache";
  const POOL_KEY = "ycf_replacement_pool";
  const API_STATE_KEY = "ycf_api_state";
  const API_KEY_KEY = "ycf_api_key";
  const CLASSIFICATION_CACHE_KEY = "ycf_classification_cache";
  const DETECTED_CHANNELS_KEY = "ycf_detected_channels";
  const AUDIO_CACHE_KEY = "ycf_audio_cache";
  const SETTINGS_VERSION = 9;

  function getCountriesModule() {
    if (root.YCF && root.YCF.Countries) return root.YCF.Countries;
    try {
      return (typeof module !== "undefined" && module && typeof module.require === "function") ? module.require("../data/countries.js") : null;
    } catch (_) { return null; }
  }

  function getLanguageModule() {
    if (root.YCF && root.YCF.LanguageMap) return root.YCF.LanguageMap;
    try {
      return (typeof module !== "undefined" && module && typeof module.require === "function") ? module.require("../data/language-map.js") : null;
    } catch (_) { return null; }
  }

  function getExt() {
    if (typeof root.browser !== "undefined" && root.browser && root.browser.runtime) return root.browser;
    if (typeof root.chrome !== "undefined" && root.chrome && root.chrome.runtime) return root.chrome;
    return null;
  }

  function getStorageArea() {
    const ext = getExt();
    if (!ext || !ext.storage || !ext.storage.local) {
      throw new Error("Extension storage API is unavailable in this context");
    }
    return ext.storage.local;
  }

  function lastError() {
    const ext = getExt();
    return ext && ext.runtime && ext.runtime.lastError ? ext.runtime.lastError : null;
  }

  function storageGet(keys) {
    return new Promise(function (resolve, reject) {
      const area = getStorageArea();
      area.get(keys, function (items) {
        const err = lastError();
        if (err) reject(new Error(err.message || "storage.get failed"));
        else resolve(items || {});
      });
    });
  }

  function storageSet(items) {
    return new Promise(function (resolve, reject) {
      const area = getStorageArea();
      area.set(items, function () {
        const err = lastError();
        if (err) reject(new Error(err.message || "storage.set failed"));
        else resolve(true);
      });
    });
  }

  function storageRemove(keys) {
    return new Promise(function (resolve, reject) {
      const area = getStorageArea();
      area.remove(keys, function () {
        const err = lastError();
        if (err) reject(new Error(err.message || "storage.remove failed"));
        else resolve(true);
      });
    });
  }

  function sendMessageRaw(message) {
    return new Promise(function (resolve, reject) {
      const ext = getExt();
      if (!ext || !ext.runtime || typeof ext.runtime.sendMessage !== "function") {
        reject(new Error("Extension runtime is unavailable"));
        return;
      }
      try {
        ext.runtime.sendMessage(message, function (response) {
          const err = lastError();
          if (err) reject(new Error(err.message || "Message failed"));
          else resolve(response);
        });
      } catch (error) {
        reject(error);
      }
    });
  }

  function request(type, payload) {
    return sendMessageRaw({ type: type, payload: payload || {} }).then(function (response) {
      if (!response || response.ok !== true) {
        const error = new Error((response && response.error) || "Request failed: " + type);
        error.code = response && response.code;
        throw error;
      }
      return response.data;
    });
  }

  function onStorageChanged(callback) {
    const ext = getExt();
    if (!ext || !ext.storage || !ext.storage.onChanged) return function () {};
    const listener = function (changes, areaName) {
      callback(changes, areaName);
    };
    ext.storage.onChanged.addListener(listener);
    return function () {
      try { ext.storage.onChanged.removeListener(listener); } catch (_) {}
    };
  }

  function deepClone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function uniqueStrings(list) {
    const seen = new Set();
    const out = [];
    (Array.isArray(list) ? list : []).forEach(function (item) {
      if (typeof item !== "string") return;
      const trimmed = item.trim();
      if (!trimmed || seen.has(trimmed)) return;
      seen.add(trimmed);
      out.push(trimmed);
    });
    return out;
  }

  function bool(value, fallback) {
    if (typeof value === "boolean") return value;
    return fallback;
  }

  function oneOf(value, allowed, fallback) {
    return allowed.indexOf(value) >= 0 ? value : fallback;
  }

  function defaultBlockedCountries() {
    const countries = getCountriesModule();
    return countries ? countries.DEFAULT_BLOCKED.slice() : ["IN"];
  }

  function defaultAllowedCountries() {
    const countries = getCountriesModule();
    return countries ? countries.DEFAULT_ALLOWED.slice() : ["US", "GB", "CA", "AU", "JP", "KR", "DE", "FR"];
  }

  function defaultBlockedLanguages() {
    const languages = getLanguageModule();
    return languages ? languages.DEFAULT_BLOCKED_LANGUAGES.slice() : ["hi", "bn", "ta", "te", "mr", "gu", "kn", "ml", "pa", "or", "as", "bho"];
  }

  function createDefaultSettings() {
    return {
      version: SETTINGS_VERSION,
      enabled: true,
      paused: false,
      mode: "strict",
      confidenceThreshold: 0.65,
      unknownPolicy: "allow",
      uncertainPolicy: "hide",
      blockedCountries: defaultBlockedCountries(),
      allowedCountries: defaultAllowedCountries(),
      allowOtherCountries: true,
      blockedLanguages: defaultBlockedLanguages(),
      trustedChannels: [],
      blockedChannels: [],
      filterHomepage: true,
      filterSidebar: true,
      filterShorts: true,
      filterSearch: true,
      filterSubscriptions: true,
      filterOtherPages: true,
      audioProbeEnabled: true,
      replacementEnabled: false,
      topicMatchedReplacement: true,
      showReplacementBadge: true,
      debugLogging: false,
      apiConfigured: false,
      apiEnabled: true,
      maxReplacementsPerPage: 24
    };
  }

  const DEFAULT_SETTINGS = createDefaultSettings();

  function emptyStats() {
    return {
      scanned: 0,
      allowed: 0,
      blocked: 0,
      replaced: 0,
      uncertain: 0,
      unknown: 0,
      blockedByCountry: {},
      blockedByLanguage: {},
      since: 0,
      updatedAt: 0
    };
  }

  const DEFAULT_STATS = emptyStats();

  /**
   * Validate and normalize a settings object. Unknown keys are dropped.
   * Arrays are restricted to known country/language codes so a malformed
   * import cannot inject arbitrary data into the UI or detector.
   */
  function sanitizeSettings(input, base) {
    const countries = getCountriesModule();
    const languages = getLanguageModule();
    const fallback = base ? sanitizeSettings(base) : createDefaultSettings();
    const source = input && typeof input === "object" ? input : {};

    const out = {
      version: SETTINGS_VERSION,
      enabled: bool(source.enabled, fallback.enabled),
      paused: bool(source.paused, fallback.paused),
      mode: oneOf(source.mode, ["strict", "channel", "language"], fallback.mode),
      confidenceThreshold: Math.round(Math.min(0.95, Math.max(0.5, Number(source.confidenceThreshold) || fallback.confidenceThreshold)) * 100) / 100,
      unknownPolicy: oneOf(source.unknownPolicy, ["allow", "review", "hide"], fallback.unknownPolicy),
      uncertainPolicy: oneOf(source.uncertainPolicy, ["allow", "review", "hide"], fallback.uncertainPolicy),
      blockedCountries: fallback.blockedCountries.slice(),
      allowedCountries: fallback.allowedCountries.slice(),
      allowOtherCountries: bool(source.allowOtherCountries, fallback.allowOtherCountries),
      blockedLanguages: fallback.blockedLanguages.slice(),
      trustedChannels: fallback.trustedChannels.slice(),
      blockedChannels: fallback.blockedChannels.slice(),
      filterHomepage: bool(source.filterHomepage, fallback.filterHomepage),
      filterSidebar: bool(source.filterSidebar, fallback.filterSidebar),
      filterShorts: bool(source.filterShorts, fallback.filterShorts),
      filterSearch: bool(source.filterSearch, fallback.filterSearch),
      filterSubscriptions: bool(source.filterSubscriptions, fallback.filterSubscriptions),
      filterOtherPages: bool(source.filterOtherPages, fallback.filterOtherPages),
      audioProbeEnabled: bool(source.audioProbeEnabled, fallback.audioProbeEnabled),
      replacementEnabled: bool(source.replacementEnabled, fallback.replacementEnabled),
      topicMatchedReplacement: bool(source.topicMatchedReplacement, fallback.topicMatchedReplacement),
      showReplacementBadge: bool(source.showReplacementBadge, fallback.showReplacementBadge),
      debugLogging: bool(source.debugLogging, fallback.debugLogging),
      apiConfigured: bool(source.apiConfigured, fallback.apiConfigured),
      apiEnabled: bool(source.apiEnabled, fallback.apiEnabled),
      maxReplacementsPerPage: Math.round(Math.min(50, Math.max(0, Number(source.maxReplacementsPerPage) || fallback.maxReplacementsPerPage)))
    };

    if (Array.isArray(source.blockedCountries)) {
      out.blockedCountries = uniqueStrings(source.blockedCountries.map(function (c) { return String(c).toUpperCase(); }))
        .filter(function (c) { return !countries || countries.isKnown(c); });
    }
    if (Array.isArray(source.allowedCountries)) {
      out.allowedCountries = uniqueStrings(source.allowedCountries.map(function (c) { return String(c).toUpperCase(); }))
        .filter(function (c) { return !countries || countries.isKnown(c); });
    }
    // A country cannot be both blocked and allowed. Blocklist wins.
    out.allowedCountries = out.allowedCountries.filter(function (c) { return out.blockedCountries.indexOf(c) < 0; });

    if (Array.isArray(source.blockedLanguages)) {
      out.blockedLanguages = uniqueStrings(source.blockedLanguages.map(function (l) { return String(l).toLowerCase(); }))
        .filter(function (l) { return !languages || !!languages.get(l); });
    }

    if (Array.isArray(source.trustedChannels)) {
      out.trustedChannels = uniqueStrings(source.trustedChannels.map(function (c) { return String(c).trim().toLowerCase().replace(/^@/, "").slice(0, 200); }))
        .filter(Boolean).slice(0, 500);
    }
    if (Array.isArray(source.blockedChannels)) {
      out.blockedChannels = uniqueStrings(source.blockedChannels.map(function (c) { return String(c).trim().toLowerCase().replace(/^@/, "").slice(0, 200); }))
        .filter(Boolean).slice(0, 500);
    }
    // A channel cannot be both trusted and blocked. The blocklist wins.
    out.trustedChannels = out.trustedChannels.filter(function (c) { return out.blockedChannels.indexOf(c) < 0; });

    return out;
  }

  function mergeSettings(base, patch) {
    return sanitizeSettings(Object.assign({}, sanitizeSettings(base), patch || {}), base || DEFAULT_SETTINGS);
  }

  function exportSettings(settings) {
    const clean = sanitizeSettings(settings);
    delete clean.apiKey;
    delete clean.apiConfigured;
    return {
      format: "youtube-country-filter-settings",
      version: 1,
      exportedAt: new Date().toISOString(),
      settings: clean
    };
  }

  function importSettings(input, current) {
    let data = input;
    if (typeof input === "string") {
      try { data = JSON.parse(input); } catch (_) { throw new Error("The selected file is not valid JSON."); }
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw new Error("The selected file does not contain settings.");
    }
    const payload = data.settings && typeof data.settings === "object" && !Array.isArray(data.settings) ? data.settings : data;
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      throw new Error("The selected file does not contain a settings object.");
    }
    if (data.format && data.format !== "youtube-country-filter-settings") {
      throw new Error("This file was not exported by IndOut.");
    }
    const base = current ? sanitizeSettings(current) : createDefaultSettings();
    const cleanPayload = Object.assign({}, payload);
    // Secrets and derived flags are never imported from a file.
    delete cleanPayload.apiKey;
    delete cleanPayload.apiConfigured;
    const merged = sanitizeSettings(Object.assign({}, base, cleanPayload, { apiConfigured: base.apiConfigured }), base);
    return merged;
  }

  function sanitizeStats(input) {
    const source = input && typeof input === "object" ? input : {};
    const out = emptyStats();
    ["scanned", "allowed", "blocked", "replaced", "uncertain", "unknown"].forEach(function (key) {
      out[key] = Math.max(0, Math.round(Number(source[key]) || 0));
    });
    ["blockedByCountry", "blockedByLanguage"].forEach(function (key) {
      const map = source[key] && typeof source[key] === "object" ? source[key] : {};
      Object.keys(map).slice(0, 100).forEach(function (k) {
        const n = Math.max(0, Math.round(Number(map[k]) || 0));
        if (n > 0) out[key][k] = n;
      });
    });
    out.since = Math.max(0, Number(source.since) || 0);
    out.updatedAt = Math.max(0, Number(source.updatedAt) || 0);
    return out;
  }

  function statsFor(settings) {
    const s = sanitizeSettings(settings);
    const st = emptyStats();
    st.since = Date.now();
    st.updatedAt = Date.now();
    return st;
  }

  async function loadSettings() {
    const items = await storageGet(SETTINGS_KEY);
    const stored = items[SETTINGS_KEY];
    const source = stored && typeof stored === "object" ? Object.assign({}, stored) : {};
    // v6: clean, trace-free filtering is the default. Blocked and uncertain
    // matches are hidden outright (never shown with a "Possible match · Review"
    // badge) and blocked slots are left empty instead of being replaced by a
    // "Replaced" card. Any install created before v6 that still carries the old
    // "review" / replacement defaults is migrated automatically.
    if (stored && (Number(stored.version) || 0) < 6) {
      if (source.uncertainPolicy === "review") source.uncertainPolicy = "hide";
      if (source.replacementEnabled === true) source.replacementEnabled = false;
    }
    // v7: filter search results and subscriptions by default so blocked-country
    // content cannot leak through those surfaces.
    if (stored && (Number(stored.version) || 0) < 7) {
      source.filterSearch = true;
      source.filterSubscriptions = true;
    }
    // v8: filter channel pages, playlists, hashtags, trending and other feeds.
    if (stored && (Number(stored.version) || 0) < 8) {
      source.filterOtherPages = true;
    }
    // v9: inspect the original audio track / spoken language of videos so
    // English-titled videos with Hindi audio are caught as well.
    if (stored && (Number(stored.version) || 0) < 9) {
      source.audioProbeEnabled = true;
    }
    const settings = sanitizeSettings(source);
    if (!stored || stored.version !== SETTINGS_VERSION || settings.uncertainPolicy !== stored.uncertainPolicy || settings.replacementEnabled !== stored.replacementEnabled) {
      await storageSet({ [SETTINGS_KEY]: settings });
    }
    return settings;
  }

  async function saveSettings(settings) {
    const clean = sanitizeSettings(settings);
    await storageSet({ [SETTINGS_KEY]: clean });
    return clean;
  }

  async function updateSettings(patch) {
    const current = await loadSettings();
    const next = mergeSettings(current, patch);
    await saveSettings(next);
    return next;
  }

  async function loadApiKey() {
    const items = await storageGet(API_KEY_KEY);
    return typeof items[API_KEY_KEY] === "string" ? items[API_KEY_KEY] : "";
  }

  async function saveApiKey(key) {
    const clean = String(key || "").trim().slice(0, 128);
    if (!clean) throw new Error("API key cannot be empty");
    await storageSet({ [API_KEY_KEY]: clean });
    return clean;
  }

  async function removeApiKey() {
    await storageRemove(API_KEY_KEY);
    return true;
  }

  async function resetSettings(options) {
    const opts = options || {};
    const next = createDefaultSettings();
    if (opts.keepApiKey !== false) {
      const key = await loadApiKey();
      next.apiConfigured = !!key;
    }
    await saveSettings(next);
    return next;
  }

  async function loadStats() {
    const items = await storageGet(STATS_KEY);
    return sanitizeStats(items[STATS_KEY]);
  }

  async function saveStats(stats) {
    const clean = sanitizeStats(stats);
    await storageSet({ [STATS_KEY]: clean });
    return clean;
  }

  async function loadReviewQueue() {
    const items = await storageGet(REVIEW_KEY);
    const queue = Array.isArray(items[REVIEW_KEY]) ? items[REVIEW_KEY] : [];
    return queue.filter(function (item) { return item && typeof item === "object" && item.videoId; }).slice(0, 60);
  }

  async function saveReviewQueue(queue) {
    const clean = (Array.isArray(queue) ? queue : []).slice(0, 60);
    await storageSet({ [REVIEW_KEY]: clean });
    return clean;
  }

  return {
    SETTINGS_KEY: SETTINGS_KEY,
    STATS_KEY: STATS_KEY,
    REVIEW_KEY: REVIEW_KEY,
    META_CACHE_KEY: META_CACHE_KEY,
    SEARCH_CACHE_KEY: SEARCH_CACHE_KEY,
    POOL_KEY: POOL_KEY,
    API_STATE_KEY: API_STATE_KEY,
    API_KEY_KEY: API_KEY_KEY,
    CLASSIFICATION_CACHE_KEY: CLASSIFICATION_CACHE_KEY,
    DETECTED_CHANNELS_KEY: DETECTED_CHANNELS_KEY,
    AUDIO_CACHE_KEY: AUDIO_CACHE_KEY,
    SETTINGS_VERSION: SETTINGS_VERSION,
    DEFAULT_SETTINGS: DEFAULT_SETTINGS,
    DEFAULT_STATS: DEFAULT_STATS,
    getExt: getExt,
    storageGet: storageGet,
    storageSet: storageSet,
    storageRemove: storageRemove,
    sendMessageRaw: sendMessageRaw,
    request: request,
    onStorageChanged: onStorageChanged,
    deepClone: deepClone,
    createDefaultSettings: createDefaultSettings,
    emptyStats: emptyStats,
    sanitizeSettings: sanitizeSettings,
    mergeSettings: mergeSettings,
    exportSettings: exportSettings,
    importSettings: importSettings,
    sanitizeStats: sanitizeStats,
    statsFor: statsFor,
    loadSettings: loadSettings,
    saveSettings: saveSettings,
    updateSettings: updateSettings,
    resetSettings: resetSettings,
    loadApiKey: loadApiKey,
    saveApiKey: saveApiKey,
    removeApiKey: removeApiKey,
    loadStats: loadStats,
    saveStats: saveStats,
    loadReviewQueue: loadReviewQueue,
    saveReviewQueue: saveReviewQueue
  };
});
