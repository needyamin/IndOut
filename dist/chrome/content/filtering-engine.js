/*
 * Filtering engine: turns a classification into a user-policy decision.
 * Modes:
 *   strict   — combines channel, language, script and keyword evidence.
 *   channel  — blocks channels identified as blocked-country; language alone
 *              is never enough in this mode.
 *   language — blocks selected languages independently of channel country.
 */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.YCF = root.YCF || {};
    root.YCF.FilteringEngine = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  const MIN_OVERALL_CONFIDENCE = 0.45;
  const MIN_CHANNEL_CONFIDENCE = 0.45;
  const LANGUAGE_BLOCK_CONFIDENCE = 0.55;
  const LANGUAGE_REVIEW_CONFIDENCE = 0.35;
  const CHANNEL_GROUPS = new Set([
    "channelCountry", "channelName", "channelScript", "channelDescription", "channelLinks", "channelTopic",
    "channelFlag", "channelLocation"
  ]);

  function normalizeKey(value) {
    return String(value == null ? "" : value).trim().toLowerCase().replace(/^@/, "");
  }

  function toSet(value) {
    if (!value) return new Set();
    if (value instanceof Set) {
      const out = new Set();
      value.forEach(function (v) { const k = normalizeKey(v); if (k) out.add(k); });
      return out;
    }
    const out = new Set();
    (Array.isArray(value) ? value : [value]).forEach(function (v) { const k = normalizeKey(v); if (k) out.add(k); });
    return out;
  }

  function percent(value) {
    return Math.round(Math.max(0, Math.min(1, Number(value) || 0)) * 100) + "%";
  }

  function policyDecision(policy, prefix) {
    if (policy === "hide") {
      return { decision: "block", review: false, reason: prefix + " Hidden by your policy." };
    }
    if (policy === "review") {
      return { decision: "review", review: true, reason: prefix + " Flagged for review by your policy." };
    }
    return { decision: "allow", review: false, reason: prefix + " Allowed by your policy." };
  }

  function uncertainDecision(settings, reason) {
    const policy = settings.uncertainPolicy || "hide";
    if (policy === "hide") return { decision: "block", review: false, reason: reason + " Hidden because it falls in the uncertain band." };
    if (policy === "allow") return { decision: "allow", review: false, reason: reason + " Allowed because it is below the blocking threshold." };
    return { decision: "review", review: true, reason: reason + " Flagged for review." };
  }

  function hasIndiaChannelEvidence(classification) {
    return (classification.allEvidence || []).some(function (signal) {
      return signal.direction === "india" && CHANNEL_GROUPS.has(signal.group) && signal.group !== "channelLocation";
    });
  }

  function hasIndianScriptEvidence(classification) {
    return (classification.allEvidence || []).some(function (signal) {
      return signal.direction === "india" && (signal.id === "title-script" || signal.id === "channel-script");
    });
  }

  function hasStrongTitleEvidence(classification) {
    return (classification.allEvidence || []).some(function (signal) {
      if (signal.direction !== "india") return false;
      if (signal.id === "title-terms") return signal.weight >= 0.55;
      if (signal.id === "title-flag") return true;
      if (signal.id === "language-name") return signal.weight >= 0.55;
      if (signal.id === "hinglish-title") return signal.weight >= 0.6;
      return false;
    });
  }

  function hasIndiaEvidence(classification) {
    return (classification.allEvidence || []).some(function (signal) {
      return signal.direction === "india" && signal.weight > 0;
    });
  }

  // The video's original audio track (or its spoken-language auto-captions)
  // is in an Indian language. This is direct evidence of the content language
  // and is independent of the title, so it is allowed to block on its own in
  // strict mode.
  function hasIndianAudioEvidence(classification) {
    return (classification.allEvidence || []).some(function (signal) {
      return signal.direction === "india" && signal.id === "audio-track-language" && signal.weight >= 2;
    });
  }

  function countryAllowed(code, settings) {
    const cc = String(code || "").toUpperCase();
    const allowed = (settings.allowedCountries || []).map(function (c) { return String(c).toUpperCase(); });
    const blocked = (settings.blockedCountries || []).map(function (c) { return String(c).toUpperCase(); });
    if (!cc) return { allowed: false, reason: "unknown" };
    if (blocked.indexOf(cc) >= 0) return { allowed: false, reason: "blocked" };
    if (allowed.indexOf(cc) >= 0) return { allowed: true, reason: "allowed" };
    if (settings.allowOtherCountries) return { allowed: true, reason: "other" };
    return { allowed: false, reason: "not-allowed" };
  }

  function evaluateStrict(classification, settings) {
    const c = classification;
    const threshold = settings.confidenceThreshold;
    const reviewLower = Math.max(0.35, threshold - 0.25);
    const groups = c.independentGroups || [];
    const channelCountry = c.channelCountry || { code: null, confidence: 0, source: null };
    const countryBlocked = (settings.blockedCountries || []).map(function (x) { return String(x).toUpperCase(); });

    // Authoritative self-reported channel country in the blocklist.
    if (channelCountry.code && countryBlocked.indexOf(String(channelCountry.code).toUpperCase()) >= 0 && channelCountry.confidence >= 0.72) {
      return {
        decision: "block", review: false, status: "blocked-country",
        matchedCountry: channelCountry.code,
        reason: "Channel country is " + channelCountry.code + " (" + percent(channelCountry.confidence) + " channel-country confidence)."
      };
    }

    const indiaBlocked = countryBlocked.indexOf("IN") >= 0;
    if (indiaBlocked) {
      const authoritative = c.apiCountryKnown && c.apiCountry === "IN" && c.channelCountryConfidence >= 0.9;
      const audioBlock = hasIndianAudioEvidence(c);
      const strongCombo = authoritative || c.channelSelfId || audioBlock || hasIndiaChannelEvidence(c) || hasIndianScriptEvidence(c) || hasStrongTitleEvidence(c) || c.totalWeight >= 2.2;
      const canBlock = c.indiaProbability >= threshold &&
        c.confidence >= MIN_OVERALL_CONFIDENCE &&
        (authoritative || c.channelSelfId || audioBlock || (groups.length >= 2 && strongCombo));

      if (canBlock) {
        if (audioBlock && !authoritative && !c.channelSelfId) {
          const audio = c.audioLanguage || {};
          return {
            decision: "block", review: false, status: "blocked-audio-language",
            matchedCountry: "IN", matchedLanguage: audio.spoken || c.primaryLanguage || "",
            reason: "Spoken audio is an Indian language (" + (audio.spoken || "unknown") + " via " + (audio.source || "audio") + "); the title language does not matter."
          };
        }
        return {
          decision: "block", review: false, status: "blocked-country",
          matchedCountry: "IN",
          reason: "Likely India-origin (" + percent(c.indiaProbability) + " India signal, " + percent(c.confidence) + " confidence; " + groups.length + " signal groups)."
        };
      }

      if (c.indiaProbability >= threshold) {
        const r = uncertainDecision(settings, "India signal " + percent(c.indiaProbability) + " is above the threshold, but supporting evidence is not strong enough (" + percent(c.confidence) + " confidence).");
        return Object.assign({ status: "uncertain", matchedCountry: "IN" }, r);
      }
      if (c.indiaProbability >= reviewLower && c.confidence >= 0.2) {
        const r = uncertainDecision(settings, "Moderate India signal (" + percent(c.indiaProbability) + ", " + percent(c.confidence) + " confidence).");
        return Object.assign({ status: "uncertain", matchedCountry: "IN" }, r);
      }
    }

    // Known non-India country.
    if (c.detectedCountry && c.detectedCountry.code && String(c.detectedCountry.code).toUpperCase() !== "IN") {
      const decision = countryAllowed(c.detectedCountry.code, settings);
      if (decision.allowed) {
        return {
          decision: "allow", review: false, status: "allowed-country",
          matchedCountry: c.detectedCountry.code,
          reason: "Detected country " + c.detectedCountry.code + " is allowed (" + percent(c.detectedCountry.confidence) + " confidence)."
        };
      }
      if (decision.reason === "blocked") {
        return {
          decision: "block", review: false, status: "blocked-country",
          matchedCountry: c.detectedCountry.code,
          reason: "Detected country " + c.detectedCountry.code + " is in your blocked list."
        };
      }
      if (decision.reason === "not-allowed") {
        return {
          decision: "block", review: false, status: "not-allowed-country",
          matchedCountry: c.detectedCountry.code,
          reason: "Detected country " + c.detectedCountry.code + " is not in your allowlist and 'Other countries' is disabled."
        };
      }
    }

    // Any positive India signal below the confidence floor is still more
    // likely Indian than not: route it through the uncertain policy instead of
    // treating it as an unclassified (and therefore usually allowed) video.
    if (indiaBlocked && c.indiaProbability > 0.5 && hasIndiaEvidence(c)) {
      const r = uncertainDecision(settings, "Weak India signals (" + percent(c.indiaProbability) + " India signal, " + percent(c.confidence) + " confidence).");
      return Object.assign({ status: "uncertain", matchedCountry: "IN" }, r);
    }

    if (c.confidence < 0.2) {
      const r = policyDecision(settings.unknownPolicy || "allow", "Unclassified: not enough reliable country evidence.");
      return Object.assign({ status: "unclassified", matchedCountry: null }, r);
    }

    // Below the review band the video is not India-leaning enough to hide.
    // Using reviewLower here (instead of a hard 0.35) closes the gap where a
    // weak India signal slightly outweighed by non-India evidence (for
    // example an explicit English original audio track) still fell through
    // to "mixed signals" and was hidden.
    if (c.indiaProbability < reviewLower) {
      if (settings.allowOtherCountries) {
        return {
          decision: "allow", review: false, status: "allowed-country", matchedCountry: null,
          reason: "No meaningful India-origin signal (" + percent(c.indiaProbability) + "); country unverified, treated as other."
        };
      }
      const r = policyDecision(settings.unknownPolicy || "allow", "Country could not be identified.");
      return Object.assign({ status: "unknown", matchedCountry: null }, r);
    }

    const r = uncertainDecision(settings, "Mixed signals (" + percent(c.indiaProbability) + " India signal, " + percent(c.confidence) + " confidence).");
    return Object.assign({ status: "uncertain", matchedCountry: "IN" }, r);
  }

  function evaluateChannel(classification, settings) {
    const c = classification;
    const threshold = settings.confidenceThreshold;
    const reviewLower = Math.max(0.35, threshold - 0.25);
    const channelCountry = c.channelCountry || { code: null, confidence: 0, source: null };
    const countryBlocked = (settings.blockedCountries || []).map(function (x) { return String(x).toUpperCase(); });

    if (channelCountry.code) {
      const code = String(channelCountry.code).toUpperCase();
      if (countryBlocked.indexOf(code) >= 0 && channelCountry.confidence >= 0.72) {
        return {
          decision: "block", review: false, status: "blocked-country", matchedCountry: code,
          reason: "Channel identified as " + code + " (" + percent(channelCountry.confidence) + " channel confidence, source: " + (channelCountry.source || "channel signals") + ")."
        };
      }
      if (code !== "IN" && channelCountry.confidence >= 0.72) {
        const allowed = countryAllowed(code, settings);
        if (allowed.allowed) {
          return {
            decision: "allow", review: false, status: "allowed-country", matchedCountry: code,
            reason: "Channel country " + code + " is allowed (" + percent(channelCountry.confidence) + " confidence)."
          };
        }
        if (allowed.reason === "not-allowed") {
          return {
            decision: "block", review: false, status: "not-allowed-country", matchedCountry: code,
            reason: "Channel country " + code + " is not in your allowlist and 'Other countries' is disabled."
          };
        }
      }
    }

    const channelGroups = c.channelGroups || [];
    if (c.channelIndiaProbability >= threshold) {
      if (c.channelConfidence >= MIN_CHANNEL_CONFIDENCE && (c.channelSelfId || channelGroups.length >= 2)) {
        return {
          decision: "block", review: false, status: "blocked-channel", matchedCountry: "IN",
          reason: "Channel identified as India-origin (" + percent(c.channelIndiaProbability) + " channel signal, " + percent(c.channelConfidence) + " channel confidence). Video language alone is not used in channel mode."
        };
      }
      const r = uncertainDecision(settings, "Channel India signal " + percent(c.channelIndiaProbability) + " with " + percent(c.channelConfidence) + " channel confidence.");
      return Object.assign({ status: "uncertain", matchedCountry: "IN" }, r);
    }

    if (c.channelIndiaProbability >= reviewLower && c.channelConfidence >= 0.2) {
      const r = uncertainDecision(settings, "Moderate channel-level India signal (" + percent(c.channelIndiaProbability) + ", " + percent(c.channelConfidence) + " confidence).");
      return Object.assign({ status: "uncertain", matchedCountry: "IN" }, r);
    }

    const r = policyDecision(settings.unknownPolicy || "allow", "Channel country unknown; language-only signals are ignored in channel mode.");
    return Object.assign({ status: "unknown", matchedCountry: null }, r);
  }

  function evaluateLanguage(classification, settings) {
    const c = classification;
    const blocked = new Set((settings.blockedLanguages || []).map(function (l) { return String(l).toLowerCase(); }));
    if (!blocked.size) {
      return { decision: "allow", review: false, status: "allowed-language", matchedLanguage: null, reason: "No languages are selected in the language blacklist." };
    }

    const languages = c.detectedLanguages || [];
    const blockedMatches = languages.filter(function (lang) { return blocked.has(lang.code); });
    const strong = blockedMatches.filter(function (lang) { return lang.confidence >= LANGUAGE_BLOCK_CONFIDENCE; });
    if (strong.length) {
      const top = strong[0];
      return {
        decision: "block", review: false, status: "blocked-language", matchedLanguage: top.code,
        reason: "Detected blocked language: " + top.name + " (" + percent(top.confidence) + " language confidence)."
      };
    }
    const weak = blockedMatches.filter(function (lang) { return lang.confidence >= LANGUAGE_REVIEW_CONFIDENCE; });
    if (weak.length) {
      const r = uncertainDecision(settings, "Possible blocked language: " + weak[0].name + " (" + percent(weak[0].confidence) + " language confidence).");
      return Object.assign({ status: "uncertain", matchedLanguage: weak[0].code }, r);
    }
    if (!languages.length || c.languageConfidence < 0.3) {
      const r = policyDecision(settings.unknownPolicy || "allow", "Language could not be determined.");
      return Object.assign({ status: "unknown", matchedLanguage: null }, r);
    }
    return {
      decision: "allow", review: false, status: "allowed-language", matchedLanguage: null,
      reason: "Detected language" + (c.primaryLanguage ? " (" + c.primaryLanguage + ")" : "") + " is not in your language blacklist."
    };
  }

  /**
   * @param {object} classification output of CountryDetector.classify
   * @param {object} settings sanitized settings
   * @param {{channelKeys?: string[]}} [options]
   */
  function evaluate(classification, settings, options) {
    const opts = options || {};
    const s = settings;
    if (!s || s.enabled === false || s.paused === true) {
      return { decision: "allow", review: false, status: "paused", reason: "Filtering is paused or disabled.", replacementEligible: false, mode: s ? s.mode : null };
    }
    const mode = s.mode || "strict";
    const blockedChannels = toSet(s.blockedChannels);
    const trustedChannels = toSet(s.trustedChannels);
    const keys = (opts.channelKeys || []).map(normalizeKey).filter(Boolean);
    const isBlockedChannel = keys.some(function (k) { return blockedChannels.has(k); });
    const isTrustedChannel = keys.some(function (k) { return trustedChannels.has(k); });

    // Channels previously detected as originating from a currently blocked
    // country are hidden automatically, even when this particular video does
    // not carry enough evidence on its own.
    let detectedCountry = "";
    const detectedChannels = opts.detectedChannels && typeof opts.detectedChannels === "object" ? opts.detectedChannels : null;
    if (mode !== "language" && detectedChannels) {
      const blockedCountries = (s.blockedCountries || []).map(function (c) { return String(c).toUpperCase(); });
      for (let i = 0; i < keys.length; i += 1) {
        const entry = detectedChannels[keys[i]];
        const code = entry && (typeof entry === "string" ? entry : entry.country);
        const upper = code ? String(code).toUpperCase() : "";
        if (upper && blockedCountries.indexOf(upper) >= 0) { detectedCountry = upper; break; }
      }
    }

    let result;
    if (mode === "language") {
      // Language mode is intentionally independent of country and channel
      // overrides so that "block selected languages" remains predictable.
      result = evaluateLanguage(classification, s);
    } else if (isBlockedChannel) {
      result = { decision: "block", review: false, status: "user-blocked-channel", reason: "Channel is in your blocked list." };
    } else if (isTrustedChannel) {
      result = { decision: "allow", review: false, status: "trusted-channel", reason: "Channel is in your trusted list." };
    } else if (detectedCountry) {
      result = {
        decision: "block", review: false, status: "blocked-channel", matchedCountry: detectedCountry,
        reason: "Channel was previously detected as " + detectedCountry + " (blocked country); hidden automatically."
      };
    } else if (mode === "channel") {
      result = evaluateChannel(classification, s);
    } else {
      result = evaluateStrict(classification, s);
    }

    result.mode = mode;
    result.threshold = s.confidenceThreshold;
    result.replacementEligible = result.decision === "block" && !!s.replacementEnabled && (s.maxReplacementsPerPage || 0) > 0;
    return result;
  }

  return {
    evaluate: evaluate,
    evaluateStrict: evaluateStrict,
    evaluateChannel: evaluateChannel,
    evaluateLanguage: evaluateLanguage,
    hasIndianAudioEvidence: hasIndianAudioEvidence,
    countryAllowed: countryAllowed,
    MIN_OVERALL_CONFIDENCE: MIN_OVERALL_CONFIDENCE,
    MIN_CHANNEL_CONFIDENCE: MIN_CHANNEL_CONFIDENCE,
    LANGUAGE_BLOCK_CONFIDENCE: LANGUAGE_BLOCK_CONFIDENCE,
    LANGUAGE_REVIEW_CONFIDENCE: LANGUAGE_REVIEW_CONFIDENCE
  };
});
