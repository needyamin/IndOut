/*
 * Pure scoring helpers shared by the content scripts, service worker and tests.
 * Evidence is combined in log-odds space: each signal contributes a weight for
 * "India-origin" or "non-India-origin". No single keyword is ever decisive.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.YCF = root.YCF || {};
    root.YCF.Scoring = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const CONFIDENCE_DIVISOR = 2.2;

  const STOPWORDS = new Set([
    "the", "and", "for", "with", "this", "that", "from", "your", "you", "are", "was", "were", "have", "has", "had",
    "will", "would", "can", "could", "should", "how", "what", "why", "when", "where", "which", "who", "into", "onto",
    "about", "after", "before", "over", "under", "between", "through", "during", "without", "within", "also", "just",
    "very", "more", "most", "some", "any", "all", "not", "but", "out", "off", "too", "own", "our", "his", "her",
    "their", "them", "they", "its", "it's", "is", "of", "to", "in", "on", "at", "by", "or", "be", "as", "an", "a",
    "video", "videos", "shorts", "short", "full", "movie", "official", "new", "latest", "best", "top", "vs", "fullhd",
    "hd", "4k", "1080p", "720p", "ep", "episode", "part", "live", "subscribe", "like", "share", "comment", "channel",
    "youtube", "watch", "watch?v", "http", "https", "www", "com", "amp", "feat", "ft", "remix", "cover", "lyrics",
    "status", "whatsapp", "download", "free", "online", "today", "update", "news", "video", "clip", "trending",
    // Romanized Hindi function words and origin terms. Removing these keeps
    // replacement searches focused on the topic rather than on the origin.
    "kaise", "kya", "kyun", "kyon", "kaun", "kab", "kahan", "kidhar", "kitna", "kitne", "kitni", "nahi", "nahin",
    "karo", "karna", "karte", "karta", "karti", "dekho", "dekhein", "dekha", "suno", "batao", "chahiye", "sakte",
    "sakta", "sakti", "hoga", "hogi", "honge", "raha", "rahi", "rahe", "gaya", "gayi", "gaye", "liye", "bina",
    "saath", "liya", "diya", "kiya", "kijiye", "kripya", "doston", "bhai", "bhaiyo", "bhaiyon", "aap", "aapka",
    "aapki", "aapke", "hamara", "hamari", "hamare", "mera", "meri", "mere", "tera", "teri", "tere", "iska", "iski",
    "iske", "uske", "uski", "uska", "inke", "unke", "yeh", "woh", "yah", "vah", "kuch", "sab", "sabhi", "log",
    "logon", "hai", "hain", "aur", "mein", "ke", "ki", "ko", "se", "par", "tha", "thi", "the", "hota", "hoti",
    "hote", "wala", "wali", "wale", "bhi", "toh", "phir", "abhi", "jab", "tab", "agar", "lekin", "magar", "isliye",
    "india", "indian", "bharat", "bharatiya", "hindustan", "hindi", "bollywood", "desi", "hindustani", "bhojpuri",
    "india's", "indias"
  ]);

  const CATEGORY_WORDS = new Set([
    "song", "songs", "music", "movie", "movies", "film", "films", "trailer", "teaser", "scene", "scenes", "serial",
    "drama", "comedy", "funny", "prank", "vlog", "vlogs", "gameplay", "game", "gaming", "reaction", "review", "unboxing",
    "tutorial", "recipe", "cooking", "news", "sports", "cricket", "football", "tech", "technology", "coding", "programming",
    "python", "javascript", "excel", "ai", "android", "iphone", "laptop", "mobile", "fitness", "workout", "yoga",
    "study", "exam", "maths", "science", "history", "story", "stories", "kahani", "bhajan", "devotional", "shayari"
  ]);

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function sigmoid(x) {
    if (x >= 0) {
      const z = Math.exp(-x);
      return 1 / (1 + z);
    }
    const z = Math.exp(x);
    return z / (1 + z);
  }

  function logit(p) {
    const q = clamp(p, 0.0001, 0.9999);
    return Math.log(q / (1 - q));
  }

  function round(value, places) {
    const factor = Math.pow(10, places == null ? 2 : places);
    return Math.round(value * factor) / factor;
  }

  /**
   * Combine evidence signals.
   * @param {Array<{id:string, group:string, direction:"india"|"non-india"|"neutral", weight:number, label?:string, detail?:string}>} signals
   * @param {{divisor?:number}} [options]
   */
  function combineEvidence(signals, options) {
    const opts = options || {};
    const divisor = opts.divisor || CONFIDENCE_DIVISOR;
    let indiaWeight = 0;
    let nonIndiaWeight = 0;
    const groups = new Set();
    const clean = [];

    (signals || []).forEach(function (signal) {
      if (!signal || !signal.direction || signal.direction === "neutral") return;
      const weight = Math.abs(Number(signal.weight) || 0);
      if (weight <= 0) return;
      if (signal.direction === "india") indiaWeight += weight;
      else nonIndiaWeight += weight;
      if (signal.group) groups.add(signal.group);
      clean.push(signal);
    });

    const llr = indiaWeight - nonIndiaWeight;
    const totalWeight = indiaWeight + nonIndiaWeight;
    const indiaProbability = sigmoid(llr);
    const confidence = totalWeight > 0 ? 1 - Math.exp(-totalWeight / divisor) : 0;

    return {
      indiaProbability: indiaProbability,
      otherCountryProbability: 1 - indiaProbability,
      confidence: confidence,
      llr: llr,
      indiaWeight: indiaWeight,
      nonIndiaWeight: nonIndiaWeight,
      totalWeight: totalWeight,
      independentGroups: Array.from(groups),
      signals: clean
    };
  }

  function tokenize(text) {
    if (!text) return [];
    try {
      return String(text).toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
    } catch (_) {
      return String(text).toLowerCase().match(/[a-z0-9]+/g) || [];
    }
  }

  /**
   * Extract topic keywords for replacement searches. Origin terms and generic
   * YouTube boilerplate are removed so the query describes the subject, not
   * the blocked origin.
   */
  function extractKeywords(text, options) {
    const opts = options || {};
    const limit = opts.limit || 6;
    const tokens = tokenize(text);
    const result = [];
    const seen = new Set();
    for (let i = 0; i < tokens.length; i += 1) {
      const token = tokens[i];
      if (token.length < 3 && !/[\u0900-\u0DFF]/.test(token)) continue;
      if (/^\d+$/.test(token)) continue;
      if (!opts.keepStopwords && STOPWORDS.has(token)) continue;
      if (seen.has(token)) continue;
      seen.add(token);
      result.push(token);
      if (result.length >= limit) break;
    }
    if (opts.preferTopics) {
      const topicTokens = result.filter(function (t) { return CATEGORY_WORDS.has(t); });
      const rest = result.filter(function (t) { return !CATEGORY_WORDS.has(t); });
      return topicTokens.concat(rest).slice(0, limit);
    }
    return result;
  }

  function hashString(input) {
    let hash = 2166136261;
    const str = String(input == null ? "" : input);
    for (let i = 0; i < str.length; i += 1) {
      hash ^= str.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(36);
  }

  function formatPercent(value) {
    const n = Number(value) || 0;
    return Math.round(clamp(n, 0, 1) * 100) + "%";
  }

  return {
    STOPWORDS: STOPWORDS,
    CATEGORY_WORDS: CATEGORY_WORDS,
    CONFIDENCE_DIVISOR: CONFIDENCE_DIVISOR,
    clamp: clamp,
    sigmoid: sigmoid,
    logit: logit,
    round: round,
    combineEvidence: combineEvidence,
    tokenize: tokenize,
    extractKeywords: extractKeywords,
    hashString: hashString,
    formatPercent: formatPercent
  };
});
