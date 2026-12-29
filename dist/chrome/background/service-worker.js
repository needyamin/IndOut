/*
 * IndOut — background service worker (Chrome) / event page (Firefox).
 *
 * Responsibilities:
 *  - central settings, stats, review queue and cache storage
 *  - optional YouTube Data API v3 enrichment (metadata + replacement search)
 *  - rate limiting / backoff so a missing or exhausted quota never breaks YouTube
 *
 * The API key is stored under its own storage key and is read only by the
 * background worker. Content scripts and the popup never receive it.
 */
if (typeof importScripts === "function") {
  importScripts(
    "../utils/logger.js",
    "../utils/scoring.js",
    "../data/countries.js",
    "../data/language-map.js",
    "../utils/storage.js",
    "../utils/replacement.js"
  );
}

(function () {
  "use strict";

  const YCF = globalThis.YCF || {};
  const Storage = YCF.Storage;
  const Replacement = YCF.Replacement;
  const LoggerModule = YCF.Logger;
  const Logger = LoggerModule.create("background");
  const API_BASE = "https://www.googleapis.com/youtube/v3";
  const META_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  const SEARCH_TTL_MS = 6 * 60 * 60 * 1000;
  const MAX_VIDEO_CACHE = 600;
  const MAX_CHANNEL_CACHE = 300;
  const MAX_SEARCH_CACHE = 40;
  const MAX_POOL = 240;
  const SEARCH_WINDOW_MS = 10 * 60 * 1000;
  const SEARCH_LIMIT_PER_WINDOW = 20;
  const API_TIMEOUT_MS = 12000;
  const AUDIO_TTL_MS = 7 * 24 * 60 * 60 * 1000;
  const MAX_AUDIO_CACHE = 800;

  const ext = Storage.getExt();
  const runtime = ext && ext.runtime;
  const action = ext && (ext.action || ext.browserAction);

  let initPromise = null;
  let metaCacheMem = null;
  let searchCacheMem = null;
  let poolMem = null;
  let apiStateMem = null;
  let statsMem = null;
  let audioCacheMem = null;

  function now() { return Date.now(); }

  function errorWithCode(message, code) {
    const err = new Error(message);
    err.code = code || "ERROR";
    return err;
  }

  function safeMessage(message) {
    return String(message || "Unknown error").replace(/key=[^&\s]+/gi, "key=[redacted]").slice(0, 300);
  }

  async function ensureInitialized() {
    if (!initPromise) {
      initPromise = (async function () {
        let settings = await Storage.loadSettings();
        const storedKey = await Storage.loadApiKey();
        if (!!storedKey !== !!settings.apiConfigured) {
          settings = await Storage.updateSettings({ apiConfigured: !!storedKey });
        }
        LoggerModule.setDebug(!!settings.debugLogging);
        const stats = await Storage.loadStats();
        if (!stats.since) {
          stats.since = now();
          stats.updatedAt = now();
          await Storage.saveStats(stats);
        }
        statsMem = stats;
      })().catch(function (error) {
        initPromise = null;
        throw error;
      });
    }
    return initPromise;
  }

  // ---------------------------------------------------------------------------
  // Caches (persisted, bounded)
  // ---------------------------------------------------------------------------

  function pruneMap(map, maxEntries) {
    const keys = Object.keys(map);
    if (keys.length <= maxEntries) return;
    keys.sort(function (a, b) { return (map[a].ts || 0) - (map[b].ts || 0); });
    const remove = keys.length - maxEntries;
    for (let i = 0; i < remove; i += 1) delete map[keys[i]];
  }

  async function loadMetaCache() {
    if (metaCacheMem) return metaCacheMem;
    const items = await Storage.storageGet(Storage.META_CACHE_KEY);
    const stored = items[Storage.META_CACHE_KEY];
    metaCacheMem = {
      videos: stored && stored.videos && typeof stored.videos === "object" ? stored.videos : {},
      channels: stored && stored.channels && typeof stored.channels === "object" ? stored.channels : {}
    };
    return metaCacheMem;
  }

  async function saveMetaCache() {
    if (!metaCacheMem) return;
    pruneMap(metaCacheMem.videos, MAX_VIDEO_CACHE);
    pruneMap(metaCacheMem.channels, MAX_CHANNEL_CACHE);
    await Storage.storageSet({ [Storage.META_CACHE_KEY]: metaCacheMem });
  }

  async function loadSearchCache() {
    if (searchCacheMem) return searchCacheMem;
    const items = await Storage.storageGet(Storage.SEARCH_CACHE_KEY);
    const stored = items[Storage.SEARCH_CACHE_KEY];
    searchCacheMem = stored && stored.queries && typeof stored.queries === "object" ? stored : { queries: {} };
    return searchCacheMem;
  }

  async function saveSearchCache() {
    if (!searchCacheMem) return;
    pruneMap(searchCacheMem.queries, MAX_SEARCH_CACHE);
    await Storage.storageSet({ [Storage.SEARCH_CACHE_KEY]: searchCacheMem });
  }

  // ---------------------------------------------------------------------------
  // Audio-language cache (watch-page player metadata)
  // The content script fetches the watch page same-origin with the user's
  // session (far less likely to be rate-limited than an anonymous background
  // fetch) and stores the parsed result here so it survives page loads.
  // ---------------------------------------------------------------------------

  async function loadAudioCache() {
    if (audioCacheMem) return audioCacheMem;
    const items = await Storage.storageGet(Storage.AUDIO_CACHE_KEY);
    const stored = items[Storage.AUDIO_CACHE_KEY];
    audioCacheMem = stored && stored.items && typeof stored.items === "object" ? stored : { items: {} };
    return audioCacheMem;
  }

  async function saveAudioCache() {
    if (!audioCacheMem) return;
    pruneMap(audioCacheMem.items, MAX_AUDIO_CACHE);
    await Storage.storageSet({ [Storage.AUDIO_CACHE_KEY]: audioCacheMem });
  }

  function normalizeAudioCacheEntry(data) {
    if (!data || typeof data !== "object") return null;
    const strings = function (value) {
      return (Array.isArray(value) ? value : []).map(function (v) { return String(v || "").toLowerCase().slice(0, 16); }).filter(Boolean).slice(0, 12);
    };
    const spoken = String(data.primarySpokenLanguage || "").toLowerCase().slice(0, 16);
    const source = String(data.spokenSource || "none").slice(0, 24);
    return {
      videoId: String(data.videoId || "").slice(0, 32),
      originalAudioLanguages: strings(data.originalAudioLanguages),
      defaultAudioLanguage: String(data.defaultAudioLanguage || "").toLowerCase().slice(0, 16),
      asrLanguages: strings(data.asrLanguages),
      captionLanguages: strings(data.captionLanguages),
      primarySpokenLanguage: spoken,
      spokenSource: source,
      spokenAmbiguous: !!data.spokenAmbiguous,
      regionIndia: !!data.regionIndia
    };
  }

  async function getAudioMeta(payload) {
    await ensureInitialized();
    const items = Array.isArray(payload.items) ? payload.items.slice(0, 60) : [];
    const ids = Array.from(new Set(items.map(function (i) { return i && i.videoId; }).filter(Boolean)));
    const result = {};
    if (!ids.length) return { items: result };
    const cache = await loadAudioCache();
    ids.forEach(function (id) {
      const entry = cache.items[id];
      if (entry && entry.data && now() - entry.ts < AUDIO_TTL_MS) result[id] = entry.data;
    });
    return { items: result };
  }

  async function saveAudioMeta(payload) {
    await ensureInitialized();
    const items = payload && payload.items && typeof payload.items === "object" ? payload.items : {};
    const ids = Object.keys(items).slice(0, 60);
    if (!ids.length) return { saved: 0 };
    const cache = await loadAudioCache();
    let saved = 0;
    ids.forEach(function (id) {
      const clean = normalizeAudioCacheEntry(items[id]);
      if (!clean) return;
      cache.items[id] = { data: clean, ts: now() };
      saved += 1;
    });
    if (saved) await saveAudioCache();
    return { saved: saved };
  }

  async function loadPool() {
    if (poolMem) return poolMem;
    const items = await Storage.storageGet(Storage.POOL_KEY);
    const stored = items[Storage.POOL_KEY];
    poolMem = stored && Array.isArray(stored.items) ? stored : { items: [], updatedAt: 0 };
    return poolMem;
  }

  async function savePool() {
    if (!poolMem) return;
    const seen = new Set();
    const deduped = [];
    (poolMem.items || []).forEach(function (item) {
      if (!item || !item.videoId || seen.has(item.videoId)) return;
      seen.add(item.videoId);
      deduped.push(item);
    });
    poolMem.items = deduped.slice(0, MAX_POOL);
    poolMem.updatedAt = now();
    await Storage.storageSet({ [Storage.POOL_KEY]: poolMem });
  }

  let poolWriteChain = Promise.resolve();

  async function addToPoolInternal(candidates) {
    const pool = await loadPool();
    const byId = new Map();
    (pool.items || []).forEach(function (item) { if (item && item.videoId) byId.set(item.videoId, item); });
    (candidates || []).forEach(function (raw) {
      const c = Replacement.normalizeCandidate(raw);
      if (!c) return;
      const existing = byId.get(c.videoId);
      byId.set(c.videoId, Object.assign({}, existing || {}, c, {
        channelCountry: c.channelCountry || (existing && existing.channelCountry) || "",
        language: c.language || (existing && existing.language) || "",
        addedAt: existing && existing.addedAt ? existing.addedAt : now()
      }));
    });
    pool.items = Array.from(byId.values()).sort(function (a, b) { return (b.addedAt || 0) - (a.addedAt || 0); }).slice(0, MAX_POOL);
    pool.updatedAt = now();
    await savePool();
    return pool.items.length;
  }

  function addToPool(candidates) {
    const run = poolWriteChain.then(function () { return addToPoolInternal(candidates); });
    poolWriteChain = run.catch(function () {});
    return run;
  }

  async function loadApiState() {
    if (apiStateMem) return apiStateMem;
    const items = await Storage.storageGet(Storage.API_STATE_KEY);
    const stored = items[Storage.API_STATE_KEY] || {};
    apiStateMem = {
      backoffUntil: Number(stored.backoffUntil) || 0,
      reason: stored.reason || "",
      lastErrorAt: Number(stored.lastErrorAt) || 0,
      searchWindowStart: Number(stored.searchWindowStart) || 0,
      searchCount: Number(stored.searchCount) || 0
    };
    return apiStateMem;
  }

  async function saveApiState() {
    if (apiStateMem) await Storage.storageSet({ [Storage.API_STATE_KEY]: apiStateMem });
  }

  async function resetApiState() {
    apiStateMem = { backoffUntil: 0, reason: "", lastErrorAt: 0, searchWindowStart: 0, searchCount: 0 };
    await saveApiState();
  }

  function isBackedOff(state) {
    return state.backoffUntil > now();
  }

  // ---------------------------------------------------------------------------
  // YouTube Data API v3 helpers
  // ---------------------------------------------------------------------------

  async function apiFetch(path, params, apiKey) {
    const url = new URL(API_BASE + "/" + path);
    Object.keys(params || {}).forEach(function (key) {
      const value = params[key];
      if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
    });
    url.searchParams.set("key", apiKey);
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = controller ? setTimeout(function () { controller.abort(); }, API_TIMEOUT_MS) : null;
    let response;
    try {
      response = await fetch(url.toString(), {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: controller ? controller.signal : undefined
      });
    } catch (error) {
      if (timer) clearTimeout(timer);
      const e = errorWithCode(error && error.name === "AbortError" ? "YouTube API request timed out." : "YouTube API network request failed.", "API_NETWORK");
      throw e;
    }
    if (timer) clearTimeout(timer);
    let json = null;
    try { json = await response.json(); } catch (_) { json = null; }
    if (!response.ok) {
      const apiError = json && json.error ? json.error : {};
      const first = apiError.errors && apiError.errors[0] ? apiError.errors[0] : {};
      const reason = String(first.reason || apiError.status || "http_" + response.status);
      let code = "API_ERROR";
      if (reason === "keyInvalid" || reason === "badRequest" || response.status === 400 || response.status === 401 || response.status === 403) {
        code = /quota|limit/i.test(reason) ? "API_QUOTA_EXCEEDED" : "API_KEY_INVALID";
      }
      if (response.status === 429 || /quota|limit|dailyLimit/i.test(reason)) code = "API_QUOTA_EXCEEDED";
      const e = errorWithCode(safeMessage(apiError.message || "YouTube API error (" + response.status + ")."), code);
      e.status = response.status;
      e.reason = reason;
      throw e;
    }
    return json || {};
  }

  async function noteApiFailure(error) {
    const state = await loadApiState();
    state.lastErrorAt = now();
    state.reason = error.code || "API_ERROR";
    if (error.code === "API_QUOTA_EXCEEDED") state.backoffUntil = now() + 60 * 60 * 1000;
    else if (error.code === "API_KEY_INVALID") state.backoffUntil = now() + 30 * 60 * 1000;
    else state.backoffUntil = now() + 60 * 1000;
    await saveApiState();
    Logger.warn("API backoff:", state.reason, "until", new Date(state.backoffUntil).toISOString());
  }

  async function consumeSearchBudget() {
    const state = await loadApiState();
    const t = now();
    if (!state.searchWindowStart || t - state.searchWindowStart > SEARCH_WINDOW_MS) {
      state.searchWindowStart = t;
      state.searchCount = 0;
    }
    if (state.searchCount >= SEARCH_LIMIT_PER_WINDOW) return false;
    state.searchCount += 1;
    await saveApiState();
    return true;
  }

  async function fetchVideos(ids, apiKey, cache) {
    const unique = Array.from(new Set((ids || []).filter(Boolean)));
    const out = {};
    const missing = [];
    unique.forEach(function (id) {
      const entry = cache.videos[id];
      if (entry && now() - entry.ts < META_TTL_MS) out[id] = entry.data;
      else missing.push(id);
    });
    for (let i = 0; i < missing.length; i += 50) {
      const chunk = missing.slice(i, i + 50);
      const json = await apiFetch("videos", {
        part: "snippet,contentDetails,topicDetails,statistics",
        id: chunk.join(","),
        maxResults: 50
      }, apiKey);
      const byId = {};
      (json.items || []).forEach(function (item) { if (item && item.id) byId[item.id] = item; });
      chunk.forEach(function (id) {
        const item = byId[id] || null;
        cache.videos[id] = { data: item, ts: now() };
        if (item) out[id] = item;
      });
    }
    return out;
  }

  function channelHandleKey(handle) {
    return "handle:" + String(handle || "").trim().toLowerCase().replace(/^@/, "");
  }

  function channelIdKey(id) {
    return "id:" + String(id || "").trim();
  }

  function channelCacheGet(cache, channelId, handle) {
    if (channelId) {
      const entry = cache.channels[channelIdKey(channelId)];
      if (entry && now() - entry.ts < META_TTL_MS) return entry.data;
    }
    if (handle) {
      const entry = cache.channels[channelHandleKey(handle)];
      if (entry && now() - entry.ts < META_TTL_MS) return entry.data;
    }
    return null;
  }

  function storeChannel(cache, item) {
    if (!item || !item.id) return;
    const entry = { data: item, ts: now() };
    cache.channels[channelIdKey(item.id)] = entry;
    const custom = item.snippet && item.snippet.customUrl;
    if (custom) cache.channels[channelHandleKey(custom)] = entry;
  }

  async function fetchChannels(ids, apiKey, cache) {
    const unique = Array.from(new Set((ids || []).filter(Boolean)));
    const out = {};
    const missing = [];
    unique.forEach(function (id) {
      const entry = cache.channels[channelIdKey(id)];
      if (entry && now() - entry.ts < META_TTL_MS) out[id] = entry.data;
      else missing.push(id);
    });
    for (let i = 0; i < missing.length; i += 50) {
      const chunk = missing.slice(i, i + 50);
      const json = await apiFetch("channels", {
        part: "snippet,brandingSettings,topicDetails",
        id: chunk.join(","),
        maxResults: 50
      }, apiKey);
      const byId = {};
      (json.items || []).forEach(function (item) { if (item && item.id) byId[item.id] = item; storeChannel(cache, item); });
      chunk.forEach(function (id) {
        const item = byId[id] || null;
        if (!item) cache.channels[channelIdKey(id)] = { data: null, ts: now() };
        else out[id] = item;
      });
    }
    return out;
  }

  async function resolveChannelByHandle(handle, apiKey, cache) {
    const clean = String(handle || "").trim();
    if (!clean) return null;
    const cached = channelCacheGet(cache, null, clean);
    if (cached) return cached;
    const forHandle = clean.charAt(0) === "@" ? clean : "@" + clean;
    const json = await apiFetch("channels", {
      part: "snippet,brandingSettings,topicDetails",
      forHandle: forHandle
    }, apiKey);
    const item = json.items && json.items[0] ? json.items[0] : null;
    if (item) storeChannel(cache, item);
    else cache.channels[channelHandleKey(clean)] = { data: null, ts: now() };
    return item;
  }

  function flattenMetadata(videoItem, channelItem, item) {
    if (!videoItem && !channelItem) return null;
    const vs = (videoItem && videoItem.snippet) || {};
    const vd = (videoItem && videoItem.contentDetails) || {};
    const vt = (videoItem && videoItem.topicDetails) || {};
    const vsx = (videoItem && videoItem.statistics) || {};
    const cs = (channelItem && channelItem.snippet) || {};
    const cb = (channelItem && channelItem.brandingSettings && channelItem.brandingSettings.channel) || {};
    return {
      videoId: (videoItem && videoItem.id) || item.videoId || "",
      title: vs.title || item.title || "",
      description: vs.description || "",
      tags: Array.isArray(vs.tags) ? vs.tags : [],
      categoryId: vs.categoryId || "",
      defaultAudioLanguage: vs.defaultAudioLanguage || "",
      defaultLanguage: vs.defaultLanguage || "",
      publishedAt: vs.publishedAt || "",
      channelId: vs.channelId || (channelItem && channelItem.id) || item.channelId || "",
      channelTitle: vs.channelTitle || cs.title || item.channelName || "",
      channelHandle: cs.customUrl || item.channelHandle || "",
      channelCountry: String(cs.country || cb.country || "").toUpperCase(),
      channelDescription: cs.description || "",
      channelTopicCategories: (channelItem && channelItem.topicDetails && channelItem.topicDetails.topicCategories) || [],
      topicCategories: vt.topicCategories || [],
      viewCount: vsx.viewCount || "",
      duration: vd.duration || "",
      source: "api"
    };
  }

  async function getMetadata(payload) {
    await ensureInitialized();
    const metaSettings = await Storage.loadSettings();
    const apiKey = metaSettings.apiEnabled !== false ? await Storage.loadApiKey() : "";
    const state = await loadApiState();
    const items = Array.isArray(payload.items) ? payload.items.slice(0, 80) : [];
    const result = {};
    const cache = await loadMetaCache();
    let cacheChanged = false;
    let apiError = null;

    const canUseApi = !!apiKey && !isBackedOff(state);
    const videoIds = items.map(function (i) { return i.videoId; }).filter(Boolean);
    const channelIds = items.map(function (i) { return i.channelId; }).filter(Boolean);
    const handles = items.map(function (i) { return i.channelHandle; }).filter(Boolean);

    let videoMap = {};
    let channelMap = {};

    if (canUseApi) {
      try {
        if (videoIds.length) {
          const before = JSON.stringify(videoIds.map(function (id) { return cache.videos[id] ? cache.videos[id].ts : 0; }));
          videoMap = await fetchVideos(videoIds, apiKey, cache);
          const after = JSON.stringify(videoIds.map(function (id) { return cache.videos[id] ? cache.videos[id].ts : 0; }));
          if (before !== after) cacheChanged = true;
          // Collect channel IDs from video snippets as well.
          Object.keys(videoMap).forEach(function (vid) {
            const ch = videoMap[vid] && videoMap[vid].snippet && videoMap[vid].snippet.channelId;
            if (ch) channelIds.push(ch);
          });
        }
        const uniqueChannelIds = Array.from(new Set(channelIds.filter(Boolean)));
        if (uniqueChannelIds.length) {
          const before = JSON.stringify(uniqueChannelIds.map(function (id) { return cache.channels[channelIdKey(id)] ? cache.channels[channelIdKey(id)].ts : 0; }));
          channelMap = await fetchChannels(uniqueChannelIds, apiKey, cache);
          const after = JSON.stringify(uniqueChannelIds.map(function (id) { return cache.channels[channelIdKey(id)] ? cache.channels[channelIdKey(id)].ts : 0; }));
          if (before !== after) cacheChanged = true;
        }
        // Resolve handles only for items without a video/channel ID.
        const handleItems = items.filter(function (i) { return !i.videoId && !i.channelId && i.channelHandle; });
        for (let i = 0; i < Math.min(handleItems.length, 4); i += 1) {
          const h = handleItems[i].channelHandle;
          try {
            const ch = await resolveChannelByHandle(h, apiKey, cache);
            if (ch) { channelMap[ch.id] = ch; cacheChanged = true; }
          } catch (e) {
            apiError = e;
            break;
          }
        }
      } catch (error) {
        apiError = error;
        await noteApiFailure(error);
      }
    }

    if (cacheChanged) await saveMetaCache();

    items.forEach(function (item) {
      const key = item.key || item.videoId || item.channelHandle || item.channelName;
      if (!key) return;
      const videoItem = item.videoId ? (videoMap[item.videoId] || (cache.videos[item.videoId] && now() - cache.videos[item.videoId].ts < META_TTL_MS ? cache.videos[item.videoId].data : null)) : null;
      let channelItem = null;
      if (videoItem && videoItem.snippet && videoItem.snippet.channelId) {
        channelItem = channelMap[videoItem.snippet.channelId] || channelCacheGet(cache, videoItem.snippet.channelId, null);
      }
      if (!channelItem && item.channelId) {
        channelItem = channelMap[item.channelId] || channelCacheGet(cache, item.channelId, null);
      }
      if (!channelItem && item.channelHandle) {
        channelItem = channelCacheGet(cache, null, item.channelHandle);
      }
      const flat = flattenMetadata(videoItem, channelItem, item);
      if (flat) result[key] = flat;
    });

    return {
      items: result,
      error: apiError ? { code: apiError.code || "API_ERROR", message: safeMessage(apiError.message) } : null
    };
  }

  async function enrichCandidates(searchItems) {
    const apiKey = await Storage.loadApiKey();
    if (!apiKey) return [];
    const cache = await loadMetaCache();
    const ids = (searchItems || []).map(function (item) { return item && item.id && item.id.videoId; }).filter(Boolean).slice(0, 25);
    if (!ids.length) return [];
    let videoMap;
    try {
      videoMap = await fetchVideos(ids, apiKey, cache);
    } catch (error) {
      await noteApiFailure(error);
      throw error;
    }
    const channelIds = [];
    Object.keys(videoMap).forEach(function (vid) {
      const ch = videoMap[vid] && videoMap[vid].snippet && videoMap[vid].snippet.channelId;
      if (ch) channelIds.push(ch);
    });
    let channelMap = {};
    if (channelIds.length) {
      try {
        channelMap = await fetchChannels(Array.from(new Set(channelIds)), apiKey, cache);
      } catch (error) {
        await noteApiFailure(error);
        throw error;
      }
    }
    await saveMetaCache();

    const candidates = [];
    ids.forEach(function (id) {
      const videoItem = videoMap[id];
      if (!videoItem) return;
      const vs = videoItem.snippet || {};
      const channelItem = channelMap[vs.channelId] || channelCacheGet(cache, vs.channelId, null);
      const flat = flattenMetadata(videoItem, channelItem, { videoId: id });
      const thumb = vs.thumbnails && (vs.thumbnails.medium || vs.thumbnails.high || vs.thumbnails.default);
      candidates.push(Replacement.normalizeCandidate({
        videoId: id,
        title: flat.title,
        channelTitle: flat.channelTitle,
        channelId: flat.channelId,
        channelHandle: flat.channelHandle,
        channelCountry: flat.channelCountry,
        language: flat.defaultAudioLanguage,
        description: flat.description,
        tags: flat.tags,
        categoryId: flat.categoryId,
        thumbnail: thumb ? thumb.url : undefined,
        viewCount: flat.viewCount,
        publishedAt: flat.publishedAt,
        source: "api"
      }));
    });
    return candidates;
  }

  async function searchVideos(query, settings, apiKey) {
    const allowed = (settings.allowedCountries || []).map(function (c) { return String(c).toUpperCase(); });
    const region = allowed.indexOf("US") >= 0 ? "US" : (allowed[0] || "US");
    const json = await apiFetch("search", {
      part: "snippet",
      q: query,
      type: "video",
      maxResults: 15,
      order: "relevance",
      videoEmbeddable: true,
      safeSearch: "moderate",
      regionCode: region
    }, apiKey);
    const items = (json.items || []).filter(function (item) { return item && item.id && item.id.videoId; });
    const candidates = await enrichCandidates(items);
    return candidates;
  }

  async function poolCandidates(payload, settings) {
    const pool = await loadPool();
    const keywords = Array.isArray(payload.keywords) ? payload.keywords : [];
    return Replacement.rankCandidates(pool.items || [], {
      keywords: keywords,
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
    });
  }

  async function getReplacements(payload) {
    await ensureInitialized();
    await poolWriteChain;
    const settings = await Storage.loadSettings();
    const apiKey = settings.apiEnabled !== false ? await Storage.loadApiKey() : "";
    const state = await loadApiState();
    const keywords = Array.isArray(payload.keywords) ? payload.keywords : [];
    const queries = Replacement.buildSearchQueries({
      title: payload.title || "",
      keywords: keywords,
      categoryId: payload.categoryId || "",
      topicMatched: settings.topicMatchedReplacement !== false
    }, { maxQueries: 2 });

    const baseRankOptions = {
      keywords: keywords,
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

    const canNetwork = payload.allowNetwork !== false && !!apiKey && !isBackedOff(state);
    const searchCache = await loadSearchCache();
    const freshCandidates = [];
    let apiUsed = false;
    let cacheUsed = false;
    let apiError = null;

    for (let qIndex = 0; qIndex < queries.length; qIndex += 1) {
      const query = queries[qIndex];
      const key = YCF.Scoring.hashString(query.toLowerCase());
      const cached = searchCache.queries[key];
      let candidates = null;

      if (cached && now() - cached.ts < SEARCH_TTL_MS) {
        candidates = cached.candidates || [];
        cacheUsed = true;
      } else if (canNetwork && !apiError) {
        const budget = await consumeSearchBudget();
        if (!budget) {
          apiError = errorWithCode("Replacement search rate limit reached. Cached results will be used.", "SEARCH_RATE_LIMITED");
          break;
        }
        try {
          candidates = await searchVideos(query, settings, apiKey);
          apiUsed = true;
          searchCache.queries[key] = { ts: now(), query: query, candidates: candidates };
          await saveSearchCache();
          await addToPool(candidates);
        } catch (error) {
          apiError = error;
          candidates = [];
        }
      } else {
        candidates = [];
      }

      (candidates || []).forEach(function (c) { freshCandidates.push(c); });

      const rankedNow = Replacement.rankCandidates(freshCandidates, baseRankOptions);
      if (rankedNow.length >= 4) break;
    }

    // Merge ranked results from fresh candidates, then pool.
    const seen = new Set();
    let ranked = [];
    Replacement.rankCandidates(freshCandidates, Object.assign({}, baseRankOptions, { limit: 24 })).forEach(function (c) {
      if (seen.has(c.videoId)) return;
      seen.add(c.videoId);
      ranked.push(c);
    });
    if (ranked.length < 6) {
      const fromPool = await poolCandidates(payload, settings);
      fromPool.forEach(function (c) {
        if (seen.has(c.videoId)) return;
        seen.add(c.videoId);
        ranked.push(c);
      });
    }
    ranked = ranked.slice(0, 12);

    let source = "none";
    if (apiUsed) source = "api";
    else if (cacheUsed) source = "cache";
    else if (ranked.length) source = "pool";

    return {
      candidates: ranked,
      source: source,
      queries: queries,
      apiUsed: apiUsed,
      error: apiError ? { code: apiError.code || "API_ERROR", message: safeMessage(apiError.message) } : null
    };
  }

  async function validateApiKey(payload) {
    await ensureInitialized();
    const provided = payload && typeof payload.apiKey === "string" ? payload.apiKey.trim() : "";
    const key = provided || await Storage.loadApiKey();
    if (!key) {
      return { valid: false, message: "Enter a YouTube Data API v3 key first." };
    }
    try {
      await apiFetch("videos", { part: "id", id: "dQw4w9WgXcQ" }, key);
      await Storage.saveApiKey(key);
      await Storage.updateSettings({ apiConfigured: true, apiEnabled: true });
      await resetApiState();
      return { valid: true, message: "API key verified. Metadata and replacement search are now available." };
    } catch (error) {
      const message = error.code === "API_KEY_INVALID"
        ? "Google rejected this key. Check that the YouTube Data API v3 is enabled and the key has no website/IP restrictions."
        : safeMessage(error.message);
      return { valid: false, message: message, code: error.code || "API_ERROR" };
    }
  }

  async function removeApiKey() {
    await ensureInitialized();
    await Storage.removeApiKey();
    const settings = await Storage.updateSettings({ apiConfigured: false });
    await resetApiState();
    return settings;
  }

  // ---------------------------------------------------------------------------
  // Stats, review queue, settings
  // ---------------------------------------------------------------------------

  function adjustMap(map, key, delta) {
    if (!key) return;
    const next = Math.max(0, (Number(map[key]) || 0) + delta);
    if (next > 0) map[key] = next;
    else delete map[key];
  }

  function applyStatEvent(stats, ev, delta) {
    if (!ev || typeof ev !== "object") return;
    const type = ev.type;
    if (type === "scan") {
      stats.scanned = Math.max(0, stats.scanned + delta);
    } else if (type === "allow") {
      stats.allowed = Math.max(0, stats.allowed + delta);
    } else if (type === "block") {
      stats.blocked = Math.max(0, stats.blocked + delta);
      const country = ev.country ? String(ev.country).toUpperCase() : "";
      if (country && country !== "UNKNOWN") adjustMap(stats.blockedByCountry, country, delta);
      const language = ev.language ? String(ev.language).toLowerCase() : "";
      if (language && language !== "UNKNOWN") adjustMap(stats.blockedByLanguage, language, delta);
    } else if (type === "replace") {
      stats.replaced = Math.max(0, stats.replaced + delta);
    } else if (type === "uncertain") {
      stats.uncertain = Math.max(0, stats.uncertain + delta);
    } else if (type === "unknown") {
      stats.unknown = Math.max(0, stats.unknown + delta);
    }
  }

  async function recordStats(payload) {
    await ensureInitialized();
    const events = Array.isArray(payload.events) ? payload.events : (payload.event ? [payload.event] : []);
    const stats = statsMem || await Storage.loadStats();
    events.forEach(function (ev) {
      if (!ev || typeof ev !== "object") return;
      if (ev.type === "correct") {
        // Re-evaluation after a settings change: remove the old decision and
        // add the new one so the dashboard reflects the current policy.
        applyStatEvent(stats, ev.from, -1);
        applyStatEvent(stats, ev.to, 1);
      } else {
        applyStatEvent(stats, ev, 1);
      }
    });
    stats.updatedAt = now();
    if (!stats.since) stats.since = now();
    statsMem = Storage.sanitizeStats(stats);
    await Storage.saveStats(statsMem);
    return statsMem;
  }

  async function addReviewItem(item) {
    if (!item || !item.videoId) return 0;
    const queue = await Storage.loadReviewQueue();
    const clean = {
      videoId: String(item.videoId).slice(0, 64),
      title: String(item.title || "Untitled video").slice(0, 300),
      channelName: String(item.channelName || "Unknown channel").slice(0, 200),
      channelId: String(item.channelId || "").slice(0, 200),
      channelHandle: String(item.channelHandle || "").slice(0, 200),
      channelKey: String(item.channelKey || "").slice(0, 200),
      thumbnail: String(item.thumbnail || "").slice(0, 500),
      indiaProbability: Number(item.indiaProbability) || 0,
      confidence: Number(item.confidence) || 0,
      reason: String(item.reason || "").slice(0, 400),
      evidence: Array.isArray(item.evidence) ? item.evidence.slice(0, 5) : [],
      mode: String(item.mode || "").slice(0, 20),
      ts: now()
    };
    const filtered = queue.filter(function (q) { return q.videoId !== clean.videoId; });
    filtered.unshift(clean);
    const next = filtered.slice(0, 60);
    await Storage.saveReviewQueue(next);
    return next.length;
  }

  async function reviewAction(payload) {
    const actionName = payload.action;
    if (["block", "trust", "dismiss"].indexOf(actionName) < 0) throw errorWithCode("Unknown review action", "BAD_REQUEST");
    const current = await Storage.loadSettings();
    let queue = await Storage.loadReviewQueue();
    const item = queue.find(function (q) { return q.videoId === payload.videoId; });
    const key = String(payload.channelKey || (item && (item.channelId || item.channelHandle || item.channelKey)) || "").trim().toLowerCase().replace(/^@/, "");
    let patch = {};
    if (actionName === "block" && key) {
      patch = {
        blockedChannels: current.blockedChannels.concat([key]),
        trustedChannels: current.trustedChannels.filter(function (c) { return c !== key; })
      };
    } else if (actionName === "trust" && key) {
      patch = {
        trustedChannels: current.trustedChannels.concat([key]),
        blockedChannels: current.blockedChannels.filter(function (c) { return c !== key; })
      };
    }
    let settings = current;
    if (Object.keys(patch).length) settings = await Storage.updateSettings(patch);
    if (payload.videoId) queue = queue.filter(function (q) { return q.videoId !== payload.videoId; });
    await Storage.saveReviewQueue(queue);
    return { settings: settings, queue: queue };
  }

  async function updateSettingsFromMessage(payload) {
    await ensureInitialized();
    const patch = payload && payload.patch && typeof payload.patch === "object" ? payload.patch : {};
    // Secrets are never accepted through the generic settings patch path.
    if (Object.prototype.hasOwnProperty.call(patch, "apiKey")) delete patch.apiKey;
    const next = await Storage.updateSettings(patch);
    LoggerModule.setDebug(!!next.debugLogging);
    return next;
  }

  async function resetAllSettings(payload) {
    await ensureInitialized();
    const keepKey = !payload || payload.keepApiKey !== false;
    if (!keepKey) await Storage.removeApiKey();
    const next = await Storage.resetSettings({ keepApiKey: keepKey });
    if (!keepKey) await resetApiState();
    LoggerModule.setDebug(!!next.debugLogging);
    return next;
  }

  async function resetStats() {
    await ensureInitialized();
    const fresh = Storage.emptyStats();
    fresh.since = now();
    fresh.updatedAt = now();
    statsMem = fresh;
    await Storage.saveStats(fresh);
    return fresh;
  }

  async function clearCaches() {
    await Storage.storageRemove([Storage.META_CACHE_KEY, Storage.SEARCH_CACHE_KEY, Storage.POOL_KEY, Storage.API_STATE_KEY, Storage.CLASSIFICATION_CACHE_KEY, Storage.AUDIO_CACHE_KEY]);
    metaCacheMem = null;
    searchCacheMem = null;
    poolMem = null;
    apiStateMem = null;
    audioCacheMem = null;
    return true;
  }

  async function setBadge(tabId, payload) {
    if (!action || typeof tabId !== "number") return false;
    const count = Math.max(0, Math.round(Number(payload.count) || 0));
    const replaced = Math.max(0, Math.round(Number(payload.replaced) || 0));
    try {
      const p1 = action.setBadgeText({ tabId: tabId, text: count > 0 ? String(count) : "" });
      if (p1 && typeof p1.catch === "function") p1.catch(function () {});
      const p2 = action.setBadgeBackgroundColor({ tabId: tabId, color: "#e5484d" });
      if (p2 && typeof p2.catch === "function") p2.catch(function () {});
      const p3 = action.setTitle({ tabId: tabId, title: count > 0 ? "IndOut — " + count + " blocked, " + replaced + " replaced on this page" : "IndOut" });
      if (p3 && typeof p3.catch === "function") p3.catch(function () {});
    } catch (_) { /* badge is optional */ }
    return true;
  }

  async function openOptions(payload) {
    const hash = payload && typeof payload.hash === "string" && /^#[a-z0-9_-]+$/i.test(payload.hash) ? payload.hash : "";
    const url = runtime.getURL("options/options.html") + hash;
    if (ext.tabs && typeof ext.tabs.create === "function") {
      await ext.tabs.create({ url: url });
      return true;
    }
    if (runtime.openOptionsPage) {
      await runtime.openOptionsPage();
      return true;
    }
    return false;
  }

  async function handleMessage(message, sender) {
    if (!message || typeof message.type !== "string") throw errorWithCode("Invalid message", "BAD_REQUEST");
    const payload = message.payload || {};
    switch (message.type) {
      case "YCF_GET_SETTINGS":
        await ensureInitialized();
        return Storage.loadSettings();
      case "YCF_UPDATE_SETTINGS":
        return updateSettingsFromMessage(payload);
      case "YCF_RESET_SETTINGS":
        return resetAllSettings(payload);
      case "YCF_GET_STATS":
        await ensureInitialized();
        return Storage.loadStats();
      case "YCF_RESET_STATS":
        return resetStats();
      case "YCF_STATS_EVENT":
        return recordStats(payload);
      case "YCF_GET_REVIEW_QUEUE":
        return Storage.loadReviewQueue();
      case "YCF_ADD_REVIEW":
        return { count: await addReviewItem(payload.item) };
      case "YCF_REVIEW_ACTION":
        return reviewAction(payload);
      case "YCF_GET_METADATA":
        return getMetadata(payload);
      case "YCF_GET_AUDIO_META":
        return getAudioMeta(payload);
      case "YCF_SAVE_AUDIO_META":
        return saveAudioMeta(payload);
      case "YCF_GET_REPLACEMENTS":
        return getReplacements(payload);
      case "YCF_ADD_TO_POOL":
        return { count: await addToPool(payload.items || []) };
      case "YCF_VALIDATE_API_KEY":
        return validateApiKey(payload);
      case "YCF_REMOVE_API_KEY":
        return removeApiKey();
      case "YCF_CLEAR_CACHES":
        return clearCaches();
      case "YCF_BADGE_UPDATE":
        return setBadge(sender && sender.tab ? sender.tab.id : null, payload);
      case "YCF_OPEN_OPTIONS":
        return openOptions(payload);
      default:
        throw errorWithCode("Unknown message type: " + message.type, "UNKNOWN_MESSAGE");
    }
  }

  if (runtime && runtime.onMessage) {
    runtime.onMessage.addListener(function (message, sender, sendResponse) {
      handleMessage(message, sender).then(function (data) {
        sendResponse({ ok: true, data: data });
      }).catch(function (error) {
        Logger.warn("Message failed:", message && message.type, error && error.message);
        sendResponse({ ok: false, error: safeMessage(error && error.message), code: error && error.code });
      });
      return true;
    });
  }

  if (runtime && runtime.onInstalled) {
    runtime.onInstalled.addListener(function () {
      ensureInitialized().catch(function (error) { Logger.warn("Init failed", error); });
    });
  }
  if (runtime && runtime.onStartup) {
    runtime.onStartup.addListener(function () {
      initPromise = null;
      ensureInitialized().catch(function (error) { Logger.warn("Init failed", error); });
    });
  }
})();
