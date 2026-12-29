/*
 * Audio-language metadata extraction from a YouTube watch page.
 *
 * The watch page embeds the player response (ytInitialPlayerResponse) which
 * contains the real audio tracks (streamingData.adaptiveFormats[].audioTrack),
 * the caption tracks (captions.playerCaptionsTracklistRenderer.captionTracks)
 * and the caption-side audio track list (…audioTracks +
 * defaultAudioTrackIndex). All of these are independent of the video title,
 * so an English-titled video with Hindi audio is still identified correctly.
 *
 * Important nuances:
 *  - YouTube auto-dubbing can mark an English (auto-dubbed) track as the
 *    default while the original track is still labelled "Hindi original"
 *    (audioIsDefault: false, no isAutoDubbed flag). The original (non-dubbed)
 *    track is therefore what identifies the source language.
 *  - Auto-dubbed tracks are flagged isAutoDubbed: true, but the flag can be
 *    missing in some player responses. The display name ("Hindi original",
 *    "English (US) original") and the caption-side defaultAudioTrackIndex
 *    (which points at the original track) are used as corroborating evidence.
 *  - Many multi-audio videos ship no audioTrack data in streamingData (the
 *    formats list is trimmed for anonymous requests). The caption-side
 *    audioTracks[defaultAudioTrackIndex].audioTrackId (e.g. "hi.4") still
 *    names the original audio track, so it is used as a fallback.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.YCF = root.YCF || {};
    root.YCF.AudioMeta = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function normalizeRaw(value) {
    return String(value == null ? "" : value).trim().toLowerCase();
  }

  function baseLanguage(value) {
    const raw = normalizeRaw(value);
    if (!raw) return "";
    return raw.split(/[-_]/)[0];
  }

  function addUnique(list, value) {
    if (value && list.indexOf(value) < 0) list.push(value);
  }

  // Display names YouTube uses for audio tracks, mapped to language codes.
  // Used when a track has no usable language code in its id.
  const LANGUAGE_NAME_CODES = {
    english: "en", hindi: "hi", bengali: "bn", bangla: "bn", tamil: "ta", telugu: "te",
    marathi: "mr", gujarati: "gu", kannada: "kn", malayalam: "ml", punjabi: "pa", panjabi: "pa",
    odia: "or", oriya: "or", assamese: "as", bhojpuri: "bho", sanskrit: "sa", maithili: "mai",
    urdu: "ur", nepali: "ne", sindhi: "sd", kashmiri: "ks", konkani: "kok", dogri: "doi",
    manipuri: "mni", meitei: "mni", santali: "sat",
    spanish: "es", portuguese: "pt", french: "fr", german: "de", italian: "it", russian: "ru",
    ukrainian: "uk", japanese: "ja", korean: "ko", chinese: "zh", mandarin: "zh", cantonese: "yue",
    arabic: "ar", turkish: "tr", indonesian: "id", malay: "ms", thai: "th", vietnamese: "vi",
    filipino: "fil", tagalog: "fil", dutch: "nl", polish: "pl", hebrew: "he", persian: "fa",
    farsi: "fa", swahili: "sw", romanian: "ro", hungarian: "hu", greek: "el", czech: "cs",
    swedish: "sv", norwegian: "no", danish: "da", finnish: "fi", sinhala: "si", khmer: "km",
    burmese: "my", lao: "lo", pashto: "ps", kurdish: "ku", somali: "so"
  };

  // Native-script language names that can appear as audio track labels.
  const NATIVE_LANGUAGE_NAMES = {
    "हिन्दी": "hi", "हिंदी": "hi", "বাংলা": "bn", "தமிழ்": "ta", "తెలుగు": "te", "मराठी": "mr",
    "ગુજરાતી": "gu", "ಕನ್ನಡ": "kn", "മലയാളം": "ml", "ਪੰਜਾਬੀ": "pa", "ଓଡ଼ିଆ": "or", "অসমীয়া": "as",
    "भोजपुरी": "bho", "संस्कृतम्": "sa", "اردو": "ur", "नेपाली": "ne", "日本語": "ja", "한국어": "ko",
    "中文": "zh", "Español": "es", "Français": "fr", "Deutsch": "de", "Português": "pt",
    "Русский": "ru", "العربية": "ar", "Türkçe": "tr", "Bahasa Indonesia": "id", "Tiếng Việt": "vi"
  };

  function languageFromDisplayName(displayName) {
    const raw = normalizeRaw(displayName);
    if (!raw) return "";
    // Native names contain non-Latin characters, check them before stripping.
    const nativeKeys = Object.keys(NATIVE_LANGUAGE_NAMES);
    for (let i = 0; i < nativeKeys.length; i += 1) {
      if (raw.indexOf(nativeKeys[i].toLowerCase()) >= 0) return NATIVE_LANGUAGE_NAMES[nativeKeys[i]];
    }
    const cleaned = raw
      .replace(/\([^)]*\)/g, " ")
      .replace(/\b(?:original|auto[\s-]?dubbed|dubbed|audio|track|version|stereo|surround)\b/g, " ")
      .replace(/[^a-z\s]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!cleaned) return "";
    if (LANGUAGE_NAME_CODES[cleaned]) return LANGUAGE_NAME_CODES[cleaned];
    const words = cleaned.split(" ");
    for (let i = 0; i < words.length; i += 1) {
      if (LANGUAGE_NAME_CODES[words[i]]) return LANGUAGE_NAME_CODES[words[i]];
    }
    return "";
  }

  const IGNORED_LANGUAGE_CODES = { und: true, zxx: true, mul: true, mis: true };

  function languageFromId(id) {
    const prefix = normalizeRaw(String(id || "").split(".")[0] || "");
    if (!prefix) return "";
    const base = baseLanguage(prefix);
    if (!/^[a-z]{2,3}$/.test(base)) return "";
    if (IGNORED_LANGUAGE_CODES[base]) return "";
    // Legacy ISO-639 codes YouTube still uses in some tracks.
    if (base === "iw") return "he";
    if (base === "in") return "id";
    if (base === "ji") return "yi";
    return base;
  }

  /**
   * Extract a balanced JSON object that follows `marker` inside `text`.
   * String literals and escapes are respected so braces inside strings do not
   * terminate the object early.
   */
  function extractJsonAfter(text, marker) {
    const source = String(text || "");
    const markerIndex = source.indexOf(marker);
    if (markerIndex < 0) return null;
    const start = source.indexOf("{", markerIndex + marker.length);
    if (start < 0) return null;
    const end = findJsonObjectEnd(source, start);
    if (end < 0) return null;
    try {
      return JSON.parse(source.slice(start, end + 1));
    } catch (_) {
      return null;
    }
  }

  /**
   * Return the index of the closing brace of the JSON object starting at
   * `start`, or -1 when the object is not complete yet (for example while a
   * streamed response is still arriving).
   */
  function findJsonObjectEnd(source, start) {
    if (!source || start < 0 || source.charAt(start) !== "{") return -1;
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < source.length; i += 1) {
      const ch = source.charAt(i);
      if (inString) {
        if (escaped) { escaped = false; continue; }
        if (ch === "\\") { escaped = true; continue; }
        if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') { inString = true; continue; }
      if (ch === "{") depth += 1;
      else if (ch === "}") {
        depth -= 1;
        if (depth === 0) return i;
      }
    }
    return -1;
  }

  /**
   * Locate the end of the ytInitialPlayerResponse object inside (possibly
   * partial) watch-page HTML. Returns -1 when it is not complete yet.
   */
  function findPlayerResponseEnd(text) {
    const source = String(text || "");
    const markerIndex = source.indexOf("ytInitialPlayerResponse");
    if (markerIndex < 0) return -1;
    const start = source.indexOf("{", markerIndex + "ytInitialPlayerResponse".length);
    if (start < 0) return -1;
    return findJsonObjectEnd(source, start);
  }

  function extractPlayerResponse(html) {
    return extractJsonAfter(html, "ytInitialPlayerResponse");
  }

  function normalizeTrack(track, context) {
    if (!track || typeof track !== "object") return null;
    const id = String(track.id || "");
    const displayName = String(track.displayName || "");
    const idLang = languageFromId(id);
    const nameLang = languageFromDisplayName(displayName);
    const language = idLang || nameLang;
    if (!language) return null;
    const ctx = context || {};
    const explicitOriginal = /\boriginal\b/i.test(displayName);
    const explicitDub = track.isAutoDubbed === true;
    let isAutoDubbed = explicitDub;
    if (!explicitDub && track.isAutoDubbed !== false) {
      // No flag: if another track is explicitly labelled "original", a track
      // without that label is a dub (YouTube sometimes omits isAutoDubbed).
      if (ctx.someTrackExplicitOriginal && !explicitOriginal) isAutoDubbed = true;
    }
    return {
      key: id || (displayName || language),
      id: id,
      rawLanguage: normalizeRaw(id ? id.split(".")[0] : "") || language,
      language: language,
      languageSource: idLang ? "id" : "display-name",
      displayName: displayName,
      explicitOriginal: explicitOriginal,
      explicitDub: explicitDub,
      isDefault: track.audioIsDefault === true,
      isAutoDubbed: isAutoDubbed
    };
  }

  function publicTrack(track) {
    return {
      key: track.key,
      id: track.id,
      rawLanguage: track.rawLanguage,
      language: track.language,
      displayName: track.displayName,
      isDefault: track.isDefault,
      isAutoDubbed: track.isAutoDubbed
    };
  }

  function extractAudioMeta(playerResponse) {
    const pr = playerResponse && typeof playerResponse === "object" ? playerResponse : {};
    const vd = pr.videoDetails || {};
    const renderer = pr.captions && pr.captions.playerCaptionsTracklistRenderer;
    const rawCaptions = renderer && Array.isArray(renderer.captionTracks) ? renderer.captionTracks : [];

    const captionLanguages = [];
    const asrLanguages = [];
    const manualLanguages = [];
    let regionIndia = false;
    rawCaptions.forEach(function (track) {
      if (!track) return;
      const raw = normalizeRaw(track.languageCode);
      if (!raw) return;
      addUnique(captionLanguages, raw);
      const base = baseLanguage(raw);
      if (track.kind === "asr") addUnique(asrLanguages, base);
      else addUnique(manualLanguages, base);
      if (/(?:^|[-_])in$/.test(raw)) regionIndia = true;
    });

    // Caption-side audio track list. defaultAudioTrackIndex points at the
    // original (default) audio track even when streaming formats are absent.
    const captionAudioTracks = renderer && Array.isArray(renderer.audioTracks) ? renderer.audioTracks : [];
    let defaultAudioTrackId = "";
    if (renderer && typeof renderer.defaultAudioTrackIndex === "number" && renderer.defaultAudioTrackIndex >= 0) {
      const entry = captionAudioTracks[renderer.defaultAudioTrackIndex];
      if (entry && entry.audioTrackId) defaultAudioTrackId = String(entry.audioTrackId);
    }
    const defaultAudioTrackLanguage = languageFromId(defaultAudioTrackId);
    if (defaultAudioTrackId && /(?:^|[-_.])in(?:\.|$)/i.test(defaultAudioTrackId)) regionIndia = true;

    const streaming = pr.streamingData || {};
    const formats = []
      .concat(Array.isArray(streaming.formats) ? streaming.formats : [])
      .concat(Array.isArray(streaming.adaptiveFormats) ? streaming.adaptiveFormats : []);

    const rawTracks = [];
    const seenRaw = new Set();
    formats.forEach(function (format) {
      if (!format || !format.audioTrack) return;
      const raw = format.audioTrack;
      const key = String(raw.id || raw.displayName || "");
      if (!key || seenRaw.has(key)) return;
      seenRaw.add(key);
      rawTracks.push(raw);
    });

    const someTrackExplicitOriginal = rawTracks.some(function (t) {
      return /\boriginal\b/i.test(String(t.displayName || ""));
    });
    const audioTracks = [];
    const seenTrack = new Set();
    rawTracks.forEach(function (raw) {
      const track = normalizeTrack(raw, { someTrackExplicitOriginal: someTrackExplicitOriginal });
      if (!track || seenTrack.has(track.key)) return;
      seenTrack.add(track.key);
      audioTracks.push(track);
    });

    // The caption-side default audio track id is the original track: use it
    // to correct a missing or misleading auto-dub flag.
    if (defaultAudioTrackId) {
      audioTracks.forEach(function (track) {
        if (track.id && track.id === defaultAudioTrackId && !track.explicitDub) {
          track.isAutoDubbed = false;
        }
      });
    }

    const originalTracks = audioTracks.filter(function (t) { return !t.isAutoDubbed; });
    const dubbedTracks = audioTracks.filter(function (t) { return t.isAutoDubbed; });
    const defaultTrack = audioTracks.find(function (t) { return t.isDefault; }) || null;

    // Among original (non-dubbed) tracks, the one YouTube marks as the default
    // audio track is the best guess for the source language when a video
    // ships several uploaded audio tracks (e.g. a Hindi original plus an
    // English upload).
    function originalRank(track) {
      let rank = 0;
      if (defaultAudioTrackId && track.id === defaultAudioTrackId) rank += 4;
      if (track.isDefault) rank += 2;
      if (track.explicitOriginal) rank += 1;
      return rank;
    }
    const orderedOriginal = originalTracks.slice().sort(function (a, b) {
      return originalRank(b) - originalRank(a);
    });

    const originalAudioLanguages = [];
    orderedOriginal.forEach(function (t) { addUnique(originalAudioLanguages, t.language); });
    if (!originalAudioLanguages.length && defaultAudioTrackLanguage) {
      addUnique(originalAudioLanguages, defaultAudioTrackLanguage);
    }
    const dubbedLanguages = [];
    dubbedTracks.forEach(function (t) { addUnique(dubbedLanguages, t.language); });

    let defaultAudioLanguage = defaultTrack ? defaultTrack.language : "";
    if (!defaultAudioLanguage && originalAudioLanguages.length) defaultAudioLanguage = originalAudioLanguages[0];
    if (!defaultAudioLanguage && defaultAudioTrackLanguage) defaultAudioLanguage = defaultAudioTrackLanguage;

    // The original (non-dubbed) audio track is the strongest source. When the
    // page exposes no audio-track metadata at all (single-track videos), fall
    // back to the spoken-language auto-captions, then to a single manual
    // caption track.
    let primarySpokenLanguage = "";
    let spokenSource = "none";
    let spokenAmbiguous = false;
    let spokenConfidence = 0;

    if (originalAudioLanguages.length) {
      primarySpokenLanguage = originalAudioLanguages[0];
      spokenSource = "audio-track";
      spokenConfidence = originalAudioLanguages.length > 1 ? 0.85 : 1;
      if (originalAudioLanguages.length > 1) spokenAmbiguous = true;
    } else if (audioTracks.length && defaultAudioLanguage) {
      // Every listed track is auto-dubbed: use the default track's language.
      primarySpokenLanguage = defaultAudioLanguage;
      spokenSource = "audio-track";
      spokenConfidence = 0.8;
    } else if (asrLanguages.length) {
      const preferred = defaultAudioLanguage && asrLanguages.indexOf(defaultAudioLanguage) >= 0
        ? defaultAudioLanguage
        : asrLanguages[0];
      primarySpokenLanguage = preferred;
      spokenSource = "asr-captions";
      spokenConfidence = asrLanguages.length > 1 ? 0.65 : 0.88;
      if (asrLanguages.length > 1) spokenAmbiguous = true;
    } else if (manualLanguages.length === 1) {
      // A single manual caption track usually matches the spoken language.
      primarySpokenLanguage = manualLanguages[0];
      spokenSource = "captions";
      spokenConfidence = 0.5;
    } else if (manualLanguages.length > 1) {
      // Several manual caption tracks are usually translations (original plus
      // translations), so they do not reliably identify the spoken language.
      spokenSource = "none";
      spokenAmbiguous = true;
    }

    audioTracks.forEach(function (t) {
      if (/(?:^|[-_])in$/.test(t.rawLanguage)) regionIndia = true;
    });
    captionAudioTracks.forEach(function (t) {
      const id = normalizeRaw(t && t.audioTrackId);
      if (id && /(?:^|[-_.])in(?:\.|$)/.test(id)) regionIndia = true;
    });

    return {
      videoId: String(vd.videoId || ""),
      title: String(vd.title || ""),
      channelId: String(vd.channelId || ""),
      author: String(vd.author || ""),
      audioTracks: audioTracks.map(publicTrack),
      originalAudioLanguages: originalAudioLanguages,
      defaultAudioLanguage: defaultAudioLanguage,
      defaultAudioTrackId: defaultAudioTrackId,
      defaultAudioTrackLanguage: defaultAudioTrackLanguage,
      audioTrackCount: audioTracks.length || captionAudioTracks.length,
      dubbedLanguages: dubbedLanguages,
      asrLanguages: asrLanguages,
      manualCaptionLanguages: manualLanguages,
      captionLanguages: captionLanguages,
      primarySpokenLanguage: primarySpokenLanguage,
      spokenSource: spokenSource,
      spokenConfidence: spokenConfidence,
      spokenAmbiguous: spokenAmbiguous,
      regionIndia: regionIndia
    };
  }

  function extractFromHtml(html) {
    const playerResponse = extractPlayerResponse(html);
    if (!playerResponse) return null;
    const meta = extractAudioMeta(playerResponse);
    if (!meta.videoId && !meta.primarySpokenLanguage && !meta.captionLanguages.length) return null;
    return meta;
  }

  return {
    extractJsonAfter: extractJsonAfter,
    findJsonObjectEnd: findJsonObjectEnd,
    findPlayerResponseEnd: findPlayerResponseEnd,
    extractPlayerResponse: extractPlayerResponse,
    extractAudioMeta: extractAudioMeta,
    extractFromHtml: extractFromHtml,
    languageFromDisplayName: languageFromDisplayName,
    languageFromId: languageFromId,
    baseLanguage: baseLanguage
  };
});
