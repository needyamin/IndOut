/*
 * Resilient YouTube DOM metadata extraction.
 * Selectors are ordered with fallbacks because YouTube changes its markup
 * frequently. Pure URL/page helpers are exported for unit tests.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  } else {
    root.YCF = root.YCF || {};
    root.YCF.VideoDetector = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const CARD_SELECTOR = [
    "ytd-rich-item-renderer",
    "ytd-video-renderer",
    "ytd-compact-video-renderer",
    "ytd-grid-video-renderer",
    "ytd-reel-item-renderer",
    "ytd-reel-video-renderer",
    // Playlist panel beside the watch player and other playlist / mix cards.
    "ytd-playlist-panel-video-renderer",
    "ytd-playlist-video-renderer",
    "ytd-playlist-renderer",
    "ytd-compact-playlist-renderer",
    "ytd-radio-renderer",
    "ytd-compact-radio-renderer",
    // Newer YouTube view-model components (2025+ redesign).
    "ytm-shorts-lockup-view-model",
    "ytm-shorts-lockup-view-model-v2",
    "yt-lockup-view-model"
  ].join(",");

  const SKIP_TAGS = new Set([
    "ytd-ad-slot-renderer", "ytd-in-feed-ad-layout-renderer", "ytd-display-ad-renderer",
    "ytd-promoted-sparkles-web-renderer", "ytd-companion-slot-renderer", "ytd-action-companion-ad-renderer",
    "ytd-banner-promo-renderer", "ytd-statement-banner-renderer", "ytd-brand-video-shelf-renderer"
  ]);

  const AD_DESCENDANT_SELECTOR = [
    "ytd-ad-slot-renderer", "ytd-in-feed-ad-layout-renderer", "ytd-display-ad-renderer",
    "ytd-promoted-sparkles-web-renderer", "ytd-companion-slot-renderer", "ytd-action-companion-ad-renderer"
  ].join(",");

  const TITLE_SELECTORS = [
    "#video-title-link", "a#video-title", "yt-formatted-string#video-title", "#video-title",
    // 2026 Shorts player view-model header.
    "yt-shorts-video-title-view-model h1", "yt-shorts-video-title-view-model",
    "ytd-reel-player-header-renderer #title", "ytd-reel-player-header-renderer h2", "h3 a", "h3",
    "a[title][href*='/watch?v=']", "a[title][href*='/shorts/']", "a[title]"
  ];

  const CHANNEL_SELECTORS = [
    "ytd-channel-name #text", "ytd-channel-name a", "#channel-name #text", "#channel-name a",
    "#owner #text", "#owner a", "#owner", "#byline",
    // 2026 Shorts player channel bar view-model.
    "yt-reel-channel-bar-view-model a[href^='/@']", "yt-reel-channel-bar-view-model a[href^='/channel/']",
    "yt-reel-channel-bar-view-model .ytReelChannelBarViewModelChannelName",
    "ytd-reel-player-header-renderer ytd-channel-name",
    "a[href^='/@']", "a[href^='/channel/']", "a[href^='/c/']", "a[href^='/user/']"
  ];

  const CHANNEL_LINK_SELECTORS = [
    "ytd-channel-name a[href]", "#channel-name a[href]", "#owner a[href]",
    "a.yt-simple-endpoint[href^='/@']", "a.yt-simple-endpoint[href^='/channel/']",
    "a.yt-simple-endpoint[href^='/c/']", "a.yt-simple-endpoint[href^='/user/']",
    "a[href^='/@']", "a[href^='/channel/']", "a[href^='/c/']", "a[href^='/user/']"
  ];

  const DESCRIPTION_SELECTORS = ["#description-text", "#snippet-text", "ytd-expander #description", "#description"];

  const VIDEO_LINK_SELECTOR = "a[href*='/watch?v='], a[href*='/shorts/']";

  const LOCKUP_METADATA_ROW_SELECTOR = ".ytContentMetadataViewModelMetadataRow";

  function collapse(value) {
    return String(value == null ? "" : value).replace(/\s+/g, " ").trim();
  }

  function detectPageTypeFromPath(pathname, search) {
    const path = String(pathname || "/");
    if (path === "/" || path === "/index" || path === "") return "home";
    if (path.indexOf("/watch") === 0) return "watch";
    if (path.indexOf("/shorts") === 0) return "shorts";
    if (path.indexOf("/results") === 0) return "search";
    if (path.indexOf("/feed/subscriptions") === 0) return "subscriptions";
    if (path.indexOf("/feed/") === 0) return "other";
    return "other";
  }

  function parseVideoIdFromUrl(url) {
    const raw = String(url || "").trim();
    if (!raw) return null;
    try {
      const parsed = new URL(raw, "https://www.youtube.com");
      const host = parsed.hostname.replace(/^www\./, "");
      if (host === "youtu.be") {
        const id = parsed.pathname.split("/").filter(Boolean)[0];
        return id && /^[A-Za-z0-9_-]{6,20}$/.test(id) ? id : null;
      }
      if (parsed.pathname === "/watch") {
        const v = parsed.searchParams.get("v");
        return v && /^[A-Za-z0-9_-]{6,20}$/.test(v) ? v : null;
      }
      const match = parsed.pathname.match(/^\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{6,20})/);
      return match ? match[1] : null;
    } catch (_) {
      return null;
    }
  }

  function extractChannelInfoFromHref(href) {
    const raw = String(href || "").trim();
    const result = { channelId: "", channelHandle: "", channelKey: "" };
    if (!raw) return result;
    let path = raw;
    try {
      const parsed = new URL(raw, "https://www.youtube.com");
      path = parsed.pathname;
    } catch (_) {
      // keep raw
    }
    const idMatch = path.match(/^\/channel\/(UC[A-Za-z0-9_-]{10,})/);
    if (idMatch) {
      result.channelId = idMatch[1];
      result.channelKey = idMatch[1];
      return result;
    }
    const handleMatch = path.match(/^\/(@[^/?#]+)/);
    if (handleMatch) {
      let handle = handleMatch[1];
      try { handle = decodeURIComponent(handle); } catch (_) {}
      result.channelHandle = handle;
      result.channelKey = handle.replace(/^@/, "").toLowerCase();
      return result;
    }
    const customMatch = path.match(/^\/(c|user)\/([^/?#]+)/);
    if (customMatch) {
      let name = customMatch[2];
      try { name = decodeURIComponent(name); } catch (_) {}
      result.channelHandle = customMatch[1] === "c" ? name : "@" + name;
      result.channelKey = customMatch[1] + ":" + name.toLowerCase();
      return result;
    }
    return result;
  }

  function normalizeChannelNameKey(name) {
    // Strip emoji/punctuation noise so "KHUSHMIT BHATT MUSIC 🎶🎹" and
    // "Khushmit Bhatt Music" resolve to the same channel-memory key.
    return String(name || "").trim().toLowerCase().replace(/^@/, "")
      .replace(/[^\p{L}\p{N}\-]+/gu, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function firstElement(root, selectors) {
    if (!root || typeof root.querySelector !== "function") return null;
    for (let i = 0; i < selectors.length; i += 1) {
      try {
        const el = root.querySelector(selectors[i]);
        if (el) return el;
      } catch (_) {}
    }
    return null;
  }

  function firstText(root, selectors) {
    const el = firstElement(root, selectors);
    if (!el) return "";
    const text = collapse(el.textContent);
    if (text) return text;
    return collapse(el.getAttribute && (el.getAttribute("title") || el.getAttribute("aria-label")));
  }

  function getAttributeFromFirst(root, selectors, attr) {
    const el = firstElement(root, selectors);
    return el ? (el.getAttribute(attr) || "") : "";
  }

  function isStatsRow(text) {
    const value = collapse(text);
    if (!value) return true;
    if (/\b(?:views?|watching|subscribers?|playlists?)\b/i.test(value) && /\d/.test(value)) return true;
    if (/\bago\b/i.test(value) && /\d/.test(value)) return true;
    // Only a bare playlist label is a stats row; a line such as
    // "Vivek, Dhanush, Mammootty, and more Playlist" is the artist/channel row.
    if (/^(?:view full playlist|playlist|mix)$/i.test(value)) return true;
    return false;
  }

  // Newer YouTube lockup cards (yt-lockup-view-model) render the channel name
  // as plain text inside the first metadata row instead of a channel link.
  // Fall back to reading that row so channel signals and channel memory keep
  // working on the watch sidebar, home feed and Shorts shelves.
  function extractChannelFromLockup(card) {
    if (!card || typeof card.querySelectorAll !== "function") return null;
    let rows = [];
    try {
      rows = card.querySelectorAll(LOCKUP_METADATA_ROW_SELECTOR);
    } catch (_) {
      rows = [];
    }
    for (let i = 0; i < rows.length && i < 3; i += 1) {
      const row = rows[i];
      if (!row || typeof row.querySelector !== "function") continue;
      const link = row.querySelector("a[href^='/@'], a[href^='/channel/'], a[href^='/c/'], a[href^='/user/']");
      if (link) {
        const linkedName = collapse(link.textContent);
        if (linkedName) return { name: linkedName, href: link.getAttribute("href") || "" };
      }
      const text = collapse(row.textContent);
      if (!text || isStatsRow(text)) continue;
      return { name: text, href: "" };
    }
    return null;
  }

  function isCardElement(node) {
    if (!node || node.nodeType !== 1) return false;
    const tag = String(node.tagName || "").toLowerCase();
    return CARD_SELECTOR.split(",").map(function (s) { return s.trim(); }).indexOf(tag) >= 0;
  }

  function isAdCard(card) {
    const tag = String(card.tagName || "").toLowerCase();
    if (SKIP_TAGS.has(tag)) return true;
    if (typeof card.querySelector === "function" && card.querySelector(AD_DESCENDANT_SELECTOR)) return true;
    const badge = firstText(card, ["#badge", "ytd-badge-supported-renderer .badge", ".badge"]);
    if (/^(ad|sponsored|promoted)$/i.test(badge)) return true;
    return false;
  }

  function extractCard(card, pageType) {
    if (!card || card.nodeType !== 1) return null;
    if (isAdCard(card)) return null;
    const tag = String(card.tagName || "").toLowerCase();
    const page = pageType || "other";
    const isReelPlayer = tag === "ytd-reel-video-renderer";

    let videoHref = "";
    let videoId = "";
    const linkEl = firstElement(card, [
      "a#thumbnail[href*='/watch?v=']", "a#thumbnail[href*='/shorts/']",
      "a[href*='/shorts/']", "a[href*='/watch?v=']"
    ]);
    if (linkEl) {
      videoHref = linkEl.getAttribute("href") || "";
      videoId = parseVideoIdFromUrl(videoHref) || "";
    }
    if (!videoId) {
      const anyLink = firstElement(card, [VIDEO_LINK_SELECTOR]);
      if (anyLink) {
        videoHref = anyLink.getAttribute("href") || "";
        videoId = parseVideoIdFromUrl(videoHref) || "";
      }
    }
    if (!videoId && isReelPlayer) {
      // The active Shorts renderer may not contain a /shorts/ link and the
      // 2026 layout does not mark it with an is-active attribute. Use the page
      // URL for the active/playing/visible renderer; non-visible renderers
      // without a link are skipped rather than mislabelled as the current one.
      const isActive = card.hasAttribute("is-active") || card.classList.contains("is-active");
      let isPlaying = false;
      if (!isActive && page === "shorts" && typeof card.querySelector === "function") {
        const videos = card.querySelectorAll("video");
        for (let vi = 0; vi < videos.length; vi += 1) {
          try { if (!videos[vi].paused) { isPlaying = true; break; } } catch (_) {}
        }
      }
      let isInView = false;
      if (!isActive && !isPlaying && page === "shorts") {
        try {
          const rect = card.getBoundingClientRect();
          const vh = (typeof window !== "undefined" && window.innerHeight) || (document.documentElement && document.documentElement.clientHeight) || 0;
          isInView = rect.width > 0 && rect.height > 0 && rect.bottom > 0 && rect.top < vh;
        } catch (_) {}
      }
      if (isActive || isPlaying || isInView) {
        videoId = parseVideoIdFromUrl(typeof location !== "undefined" ? location.href : "") || "";
      }
    }
    if (!videoId) {
      const attr = card.getAttribute("data-video-id") || "";
      if (/^[A-Za-z0-9_-]{6,20}$/.test(attr)) videoId = attr;
    }
    if (!videoId) return null;

    const isShort = isReelPlayer || tag === "ytd-reel-item-renderer" || tag.indexOf("shorts-lockup") >= 0 || /\/shorts\//.test(videoHref) || (page === "shorts" && isReelPlayer);
    let layout = "grid";
    if (isReelPlayer) layout = "shortPlayer";
    else if (isShort) layout = "shortGrid";
    else if (tag === "ytd-compact-video-renderer") layout = "compact";
    else if (tag === "ytd-playlist-panel-video-renderer" || tag === "ytd-playlist-video-renderer" ||
      tag === "ytd-radio-renderer" || tag === "ytd-compact-radio-renderer" ||
      tag === "ytd-playlist-renderer" || tag === "ytd-compact-playlist-renderer") layout = "compact";
    else if (tag === "ytd-video-renderer") layout = "list";
    else if (tag === "ytd-grid-video-renderer") layout = "grid";

    const titleEl = firstElement(card, TITLE_SELECTORS);
    let title = firstText(card, TITLE_SELECTORS);
    if (!title && titleEl) title = collapse(titleEl.getAttribute("title") || titleEl.getAttribute("aria-label"));
    if (!title) {
      const thumbLink = firstElement(card, ["a#thumbnail[title]", "a[title]"]); // last resort
      if (thumbLink) title = collapse(thumbLink.getAttribute("title"));
    }

    let channelName = firstText(card, CHANNEL_SELECTORS);
    let channelHref = getAttributeFromFirst(card, CHANNEL_LINK_SELECTORS, "href");
    if (!channelName || !channelHref) {
      const lockupChannel = extractChannelFromLockup(card);
      if (lockupChannel) {
        if (!channelName) channelName = lockupChannel.name;
        if (!channelHref) channelHref = lockupChannel.href;
      }
    }
    const channelInfo = extractChannelInfoFromHref(channelHref);
    let channelKey = channelInfo.channelKey;
    if (!channelKey && channelName) channelKey = "name:" + normalizeChannelNameKey(channelName);

    const description = firstText(card, DESCRIPTION_SELECTORS);

    return {
      videoId: videoId,
      title: title,
      channelName: channelName,
      channelId: channelInfo.channelId,
      channelHandle: channelInfo.channelHandle,
      channelKey: channelKey,
      channelHref: channelHref,
      description: description,
      descriptionSnippet: description,
      thumbnail: "https://i.ytimg.com/vi/" + videoId + "/hqdefault.jpg",
      isShort: isShort,
      layout: layout,
      pageType: page,
      cardTag: tag,
      isLive: /\blive\b/i.test(firstText(card, ["#time-status", "ytd-thumbnail-overlay-time-status-renderer"]))
    };
  }

  return {
    CARD_SELECTOR: CARD_SELECTOR,
    detectPageTypeFromPath: detectPageTypeFromPath,
    parseVideoIdFromUrl: parseVideoIdFromUrl,
    extractChannelInfoFromHref: extractChannelInfoFromHref,
    normalizeChannelNameKey: normalizeChannelNameKey,
    isCardElement: isCardElement,
    isAdCard: isAdCard,
    extractCard: extractCard
  };
});
