/*
 * Replacement discovery helpers. Pure functions are shared by the background
 * worker (API result ranking) and content scripts (local candidate selection).
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.YCF = root.YCF || {};
    root.YCF.Replacement = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  function scoring() {
    if (root.YCF && root.YCF.Scoring) return root.YCF.Scoring;
    try {
      return (typeof module !== "undefined" && module && typeof module.require === "function") ? module.require("./scoring.js") : null;
    } catch (_) { return null; }
  }

  const CATEGORY_QUERIES = {
    "1": "animated short film",
    "2": "car review",
    "10": "music video",
    "15": "pets animals",
    "17": "sports highlights",
    "19": "travel vlog",
    "20": "gameplay",
    "22": "daily vlog",
    "23": "comedy sketch",
    "24": "entertainment",
    "25": "world news",
    "26": "how to tutorial",
    "27": "educational video",
    "28": "technology review",
    "29": "documentary",
    "30": "movie review",
    "31": "show",
    "32": "trailer",
    "33": "short film",
    "34": "vlog",
    "35": "documentary",
    "36": "drama",
    "37": "family",
    "38": "short film",
    "39": "documentary",
    "40": "short film",
    "41": "short film",
    "42": "short film",
    "43": "short film",
    "44": "short film"
  };

  function sanitizeQuery(value, maxLength) {
    return String(value == null ? "" : value)
      .replace(/[\u0000-\u001f\u007f]/g, " ")
      .replace(/["'`<>]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, maxLength || 100);
  }

  function toArray(value) {
    if (!value) return [];
    if (Array.isArray(value)) return value;
    if (typeof value === "string") return value.split(/[,\s]+/).filter(Boolean);
    if (typeof value.has === "function") return Array.from(value);
    return [];
  }

  /**
   * Build up to two search queries for a blocked video. The first tries the
   * topic keywords; the fallback broadens to a category query. When
   * topicMatched is disabled, only the category query is used.
   */
  function buildSearchQueries(input, options) {
    const opts = options || {};
    const maxQueries = opts.maxQueries || 2;
    const S = scoring();
    let keywords = Array.isArray(input.keywords) ? input.keywords.slice() : [];
    if (!keywords.length && S) keywords = S.extractKeywords(input.title || "", { limit: 6 });
    keywords = keywords.map(function (k) { return sanitizeQuery(k, 40); }).filter(Boolean);
    const categoryQuery = sanitizeQuery(CATEGORY_QUERIES[String(input.categoryId || "")] || "", 80);
    const queries = [];
    const topicMatched = opts.topicMatched != null ? opts.topicMatched !== false : input.topicMatched !== false;

    if (topicMatched) {
      const primary = sanitizeQuery(keywords.slice(0, 4).join(" ") || input.title || "", 100);
      if (primary) queries.push(primary);
      if (categoryQuery) {
        const secondary = sanitizeQuery(keywords.slice(0, 2).join(" ") + " " + categoryQuery, 100);
        if (secondary && queries.indexOf(secondary) < 0) queries.push(secondary);
      }
      if (!queries.length && categoryQuery) queries.push(categoryQuery);
    } else if (categoryQuery) {
      queries.push(categoryQuery);
    }

    const unique = [];
    queries.forEach(function (q) {
      if (q && unique.indexOf(q) < 0) unique.push(q);
    });
    return unique.slice(0, maxQueries);
  }

  function candidateTokens(candidate) {
    const S = scoring();
    if (!S) return [];
    const text = [candidate.title, candidate.channelTitle, candidate.description, (candidate.tags || []).join(" ")].filter(Boolean).join(" ");
    return S.tokenize(text);
  }

  function topicScore(candidate, keywords) {
    if (!keywords || !keywords.length) return { score: 0, matched: [] };
    const tokens = new Set(candidateTokens(candidate));
    const matched = [];
    keywords.forEach(function (keyword) {
      const parts = String(keyword || "").toLowerCase().split(/\s+/).filter(Boolean);
      if (!parts.length) return;
      const hit = parts.some(function (part) { return tokens.has(part); });
      if (hit) matched.push(keyword);
    });
    return { score: matched.length / keywords.length, matched: matched };
  }

  function countryDecision(countryCode, policy) {
    const p = policy || {};
    const code = countryCode ? String(countryCode).toUpperCase() : "";
    const blocked = toArray(p.blockedCountries).map(function (c) { return String(c).toUpperCase(); });
    const allowed = toArray(p.allowedCountries).map(function (c) { return String(c).toUpperCase(); });
    if (!code) return { allowed: false, verified: false, reason: "unknown-country" };
    if (blocked.indexOf(code) >= 0) return { allowed: false, verified: true, reason: "blocked-country" };
    if (allowed.indexOf(code) >= 0) return { allowed: true, verified: true, reason: "allowed-country" };
    if (p.allowOtherCountries) return { allowed: true, verified: true, reason: "other-country-allowed" };
    return { allowed: false, verified: true, reason: "not-in-allowlist" };
  }

  function normalizeChannelKey(value) {
    return String(value || "").trim().toLowerCase().replace(/^@/, "");
  }

  function isChannelBlocked(candidate, blockedChannels) {
    const blocked = new Set(toArray(blockedChannels).map(normalizeChannelKey).filter(Boolean));
    if (!blocked.size) return false;
    return [candidate.channelId, candidate.channelHandle, candidate.channelTitle, candidate.channelKey]
      .map(normalizeChannelKey)
      .some(function (key) { return key && blocked.has(key); });
  }

  /**
   * Filter and rank replacement candidates.
   * Used by the service worker on API results and by content scripts on the
   * persisted eligible-video pool.
   */
  function rankCandidates(candidates, options) {
    const opts = options || {};
    const S = scoring();
    const used = new Set(toArray(opts.usedIds));
    const visible = new Set(toArray(opts.visibleIds));
    const blockedLanguages = new Set(toArray(opts.blockedLanguages).map(function (l) { return String(l).toLowerCase(); }));
    const keywords = Array.isArray(opts.keywords) ? opts.keywords.filter(Boolean) : [];
    const excludeChannel = normalizeChannelKey(opts.excludeChannelId || opts.excludeChannelKey || "");
    const languageMode = opts.mode === "language";
    const topicMatched = opts.topicMatched !== false;
    const unknownPolicy = opts.unknownPolicy || "allow";
    const limit = opts.limit || 10;

    const seen = new Set();
    const ranked = [];

    (Array.isArray(candidates) ? candidates : []).forEach(function (candidate) {
      if (!candidate || !candidate.videoId) return;
      const id = String(candidate.videoId);
      if (seen.has(id)) return;
      seen.add(id);
      if (used.has(id) || visible.has(id)) return;
      if (excludeChannel) {
        const keys = [candidate.channelId, candidate.channelHandle, candidate.channelTitle, candidate.channelKey]
          .map(normalizeChannelKey).filter(Boolean);
        if (keys.indexOf(excludeChannel) >= 0) return;
      }
      if (isChannelBlocked(candidate, opts.blockedChannels)) return;

      const country = countryDecision(candidate.channelCountry || candidate.country, opts);
      if (!country.allowed) {
        if (!country.verified && country.reason === "unknown-country" && unknownPolicy === "allow") {
          // Unknown-country candidates are allowed only as a last-resort,
          // clearly labelled fallback (see `verified: false` below).
        } else {
          return;
        }
      }

      const language = String(candidate.language || candidate.defaultAudioLanguage || "").toLowerCase().split("-")[0];
      if (languageMode && language && blockedLanguages.has(language)) return;

      const topic = topicMatched ? topicScore(candidate, keywords) : { score: 0, matched: [] };
      const verified = country.allowed && country.verified;
      const views = Number(candidate.viewCount) || 0;
      ranked.push(Object.assign({}, candidate, {
        verified: verified,
        countryReason: country.reason,
        topicScore: topic.score,
        matchedKeywords: topic.matched,
        viewCount: views
      }));
    });

    ranked.sort(function (a, b) {
      if (a.verified !== b.verified) return a.verified ? -1 : 1;
      if (b.topicScore !== a.topicScore) return b.topicScore - a.topicScore;
      if (b.viewCount !== a.viewCount) return b.viewCount - a.viewCount;
      return String(a.videoId).localeCompare(String(b.videoId));
    });

    return ranked.slice(0, limit);
  }

  function pickCandidate(candidates, options) {
    const ranked = rankCandidates(candidates, Object.assign({}, options || {}, { limit: 1 }));
    return ranked[0] || null;
  }

  function normalizeCandidate(raw) {
    if (!raw || !raw.videoId) return null;
    return {
      videoId: String(raw.videoId),
      title: String(raw.title || "Untitled video"),
      channelTitle: String(raw.channelTitle || raw.channelName || "Unknown channel"),
      channelId: raw.channelId || "",
      channelHandle: raw.channelHandle || "",
      channelCountry: raw.channelCountry ? String(raw.channelCountry).toUpperCase() : "",
      language: raw.language || raw.defaultAudioLanguage || "",
      description: raw.description || "",
      tags: Array.isArray(raw.tags) ? raw.tags.slice(0, 20) : [],
      categoryId: raw.categoryId ? String(raw.categoryId) : "",
      thumbnail: raw.thumbnail || ("https://i.ytimg.com/vi/" + raw.videoId + "/mqdefault.jpg"),
      viewCount: Number(raw.viewCount) || 0,
      publishedAt: raw.publishedAt || "",
      source: raw.source || "api"
    };
  }

  return {
    CATEGORY_QUERIES: CATEGORY_QUERIES,
    sanitizeQuery: sanitizeQuery,
    buildSearchQueries: buildSearchQueries,
    topicScore: topicScore,
    countryDecision: countryDecision,
    isChannelBlocked: isChannelBlocked,
    rankCandidates: rankCandidates,
    pickCandidate: pickCandidate,
    normalizeCandidate: normalizeCandidate,
    normalizeChannelKey: normalizeChannelKey
  };
});
