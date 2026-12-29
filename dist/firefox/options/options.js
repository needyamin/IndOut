(function () {
  "use strict";

  const YCF = globalThis.YCF || {};
  const Storage = YCF.Storage;
  const Countries = YCF.Countries;
  const LanguageMap = YCF.LanguageMap;
  if (!Storage || !Countries || !LanguageMap) return;

  const $ = function (id) { return document.getElementById(id); };

  const NAV_META = {
    dashboard: { title: "Dashboard", subtitle: "Your filtering activity at a glance." },
    countries: { title: "Countries", subtitle: "Blocked origins, allowed destinations and everything in between." },
    filtering: { title: "Filtering", subtitle: "Modes, confidence threshold, policies and language blacklist." },
    recommendations: { title: "Recommendations", subtitle: "Replacement discovery and where filtering runs." },
    review: { title: "Review queue", subtitle: "Review uncertain classifications and teach the filter." },
    advanced: { title: "API & advanced", subtitle: "Optional YouTube Data API setup, data controls and limitations." }
  };

  const MODE_LABELS = { strict: "Strict", channel: "Channel", language: "Language" };
  const MODE_DESCRIPTIONS = {
    strict: "Blocked-origin recommendations are removed and replaced with relevant videos from your allowed countries. Channel, language, script and keyword signals are scored together.",
    channel: "Videos from channels identified as belonging to a blocked country are removed. Indian languages alone never trigger a block in this mode.",
    language: "Selected languages are blocked regardless of channel country. Customize the language blacklist in Filtering."
  };
  const TOGGLE_LABELS = {
    replacementEnabled: "Automatic replacement",
    topicMatchedReplacement: "Topic-matched replacements",
    showReplacementBadge: "Replacement badge",
    filterHomepage: "Homepage filtering",
    filterSidebar: "Watch sidebar filtering",
    filterShorts: "Shorts filtering",
    filterSearch: "Search results filtering",
    filterSubscriptions: "Subscriptions filtering",
    filterOtherPages: "Channel and other pages filtering",
    audioProbeEnabled: "Audio-language inspection"
  };

  let settings = null;
  let stats = Storage.emptyStats();
  let reviewQueue = [];
  let hasPermission = true;
  let activeTab = "dashboard";
  let apiKeyVisible = false;
  let toastTimer = null;
  let confirmResolver = null;
  let searchTimer = null;

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  function create(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text !== undefined && text !== null) el.textContent = text;
    return el;
  }

  function formatNumber(value) {
    return Number(value || 0).toLocaleString();
  }

  function formatDate(timestamp) {
    if (!timestamp) return "";
    try {
      return new Date(timestamp).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
    } catch (_) { return ""; }
  }

  function showToast(message) {
    const el = $("toast");
    if (!el) return;
    el.textContent = message;
    el.classList.add("is-visible");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("is-visible"); }, 2400);
  }

  function getExt() {
    return Storage.getExt();
  }

  function checkPermission() {
    return new Promise(function (resolve) {
      const ext = getExt();
      if (!ext || !ext.permissions || !ext.permissions.contains) { resolve(true); return; }
      try {
        ext.permissions.contains({ origins: ["https://www.youtube.com/*"] }, function (result) {
          const err = ext.runtime.lastError;
          resolve(err ? true : !!result);
        });
      } catch (_) { resolve(true); }
    });
  }

  function requestPermission() {
    return new Promise(function (resolve) {
      const ext = getExt();
      if (!ext || !ext.permissions || !ext.permissions.request) { resolve(false); return; }
      try {
        ext.permissions.request({ origins: ["https://www.youtube.com/*", "https://www.googleapis.com/*"] }, function (result) {
          const err = ext.runtime.lastError;
          resolve(!err && !!result);
        });
      } catch (_) { resolve(false); }
    });
  }

  // -------------------------------------------------------------------------
  // Data + saving
  // -------------------------------------------------------------------------

  async function refreshFromStorage() {
    try {
      const results = await Promise.all([
        Storage.loadSettings(),
        Storage.loadStats(),
        Storage.loadReviewQueue(),
        checkPermission()
      ]);
      settings = results[0];
      stats = results[1];
      reviewQueue = results[2];
      hasPermission = results[3];
      renderAll();
    } catch (error) {
      showToast("Could not load settings: " + (error && error.message ? error.message : "unknown error"));
    }
  }

  async function applyPatch(patch, message) {
    try {
      const next = await Storage.request("YCF_UPDATE_SETTINGS", { patch: patch });
      settings = next;
      renderAll();
      if (message) showToast(message);
    } catch (error) {
      showToast("Could not save that change. " + (error && error.message ? error.message : ""));
      await refreshFromStorage();
    }
  }

  // -------------------------------------------------------------------------
  // Navigation
  // -------------------------------------------------------------------------

  function setTab(tab, updateHash) {
    if (!NAV_META[tab]) tab = "dashboard";
    activeTab = tab;
    document.querySelectorAll(".nav-btn").forEach(function (button) {
      button.classList.toggle("is-active", button.dataset.tab === tab);
    });
    document.querySelectorAll(".tab-panel").forEach(function (panel) {
      panel.classList.toggle("is-active", panel.dataset.panel === tab);
    });
    $("pageTitle").textContent = NAV_META[tab].title;
    $("pageSubtitle").textContent = NAV_META[tab].subtitle;
    if (updateHash !== false && location.hash !== "#" + tab) {
      try { history.replaceState(null, "", "#" + tab); } catch (_) { location.hash = tab; }
    }
    window.scrollTo(0, 0);
  }

  // -------------------------------------------------------------------------
  // Topbar + sidebar status
  // -------------------------------------------------------------------------

  function renderTopbar() {
    const enabled = !!settings.enabled;
    const paused = !!settings.paused;
    const statusText = !enabled ? "Disabled" : paused ? "Paused" : "Protection active";
    const dotClass = !enabled ? "is-off" : paused ? "is-paused" : "is-active";
    $("topStatusDot").className = "status-dot " + dotClass;
    $("topStatusText").textContent = statusText;
    $("topPauseBtn").textContent = paused ? "Resume" : "Pause";
    $("topPauseBtn").disabled = !enabled;
    $("topEnabledToggle").checked = enabled;
    $("sidebarStatusDot").className = "status-dot " + dotClass;
    $("sidebarStatusText").textContent = statusText;
    $("sidebarMode").textContent = enabled ? ((MODE_LABELS[settings.mode] || "Strict") + " mode") : "Filtering off";
  }

  // -------------------------------------------------------------------------
  // Dashboard
  // -------------------------------------------------------------------------

  function renderBreakdown(container, map, type) {
    container.replaceChildren();
    const entries = Object.keys(map || {}).map(function (key) {
      return [key, Number(map[key]) || 0];
    }).filter(function (pair) { return pair[1] > 0; }).sort(function (a, b) { return b[1] - a[1]; });
    if (!entries.length) {
      container.appendChild(create("div", "breakdown-empty", type === "country"
        ? "No blocked videos yet. Blocked origins will appear here once the filter removes a recommendation."
        : "No language-based blocks yet. Language mode blocks appear here."));
      return;
    }
    const max = entries[0][1];
    entries.slice(0, 10).forEach(function (pair) {
      const code = pair[0];
      const count = pair[1];
      const row = create("div", "breakdown-row");
      let flag;
      if (type === "country") {
        flag = document.createElement("img");
        flag.className = "breakdown-row__flag";
        flag.alt = "";
        flag.src = "../assets/flags/" + String(code).toLowerCase() + ".svg";
      } else {
        flag = create("span", "breakdown-row__lang", String(code).toUpperCase().slice(0, 3));
      }
      const body = create("div", "breakdown-row__body");
      const top = create("div", "breakdown-row__top");
      top.appendChild(create("span", "breakdown-row__name", type === "country" ? Countries.name(code) : LanguageMap.name(code)));
      top.appendChild(create("span", "breakdown-row__count", formatNumber(count) + (count === 1 ? " video" : " videos")));
      const bar = create("div", "breakdown-bar");
      const fill = create("span");
      fill.style.width = Math.max(6, Math.round((count / max) * 100)) + "%";
      bar.appendChild(fill);
      body.appendChild(top);
      body.appendChild(bar);
      row.appendChild(flag);
      row.appendChild(body);
      container.appendChild(row);
    });
  }

  function renderDashboard() {
    $("dashScanned").textContent = formatNumber(stats.scanned);
    $("dashBlocked").textContent = formatNumber(stats.blocked);
    $("dashReplaced").textContent = formatNumber(stats.replaced);
    $("dashAllowed").textContent = formatNumber(stats.allowed);
    $("dashUncertain").textContent = formatNumber(stats.uncertain);
    $("dashUnknownPill").textContent = formatNumber(stats.unknown) + " unclassified";

    const decisive = (Number(stats.blocked) || 0) + (Number(stats.allowed) || 0);
    const effectiveness = decisive > 0 ? Math.round((Number(stats.blocked) / decisive) * 100) : 0;
    $("dashEffectiveness").textContent = effectiveness + "%";
    $("dashEffectivenessRing").style.setProperty("--pct", String(effectiveness));

    $("dashMode").textContent = MODE_LABELS[settings.mode] || "Strict";
    $("dashModeHint").textContent = "Confidence threshold " + Math.round(settings.confidenceThreshold * 100) + "%";
    $("heroMode").textContent = (MODE_LABELS[settings.mode] || "Strict") + " mode";

    let heroStatus = "Protection active";
    let dotClass = "is-active";
    let heroDesc = MODE_DESCRIPTIONS[settings.mode] || MODE_DESCRIPTIONS.strict;
    if (!settings.enabled) {
      heroStatus = "Filtering disabled";
      dotClass = "is-off";
      heroDesc = "Filtering is turned off. No recommendations are being removed or replaced until you enable it again.";
    } else if (settings.paused) {
      heroStatus = "Filtering paused";
      dotClass = "is-paused";
      heroDesc = "Filtering is paused. Your YouTube feed is untouched while paused; resume whenever you are ready.";
    }
    $("heroStatus").textContent = heroStatus;
    $("heroStatusDot").className = "status-dot " + dotClass;
    $("heroDesc").textContent = heroDesc;
    $("heroSince").textContent = stats.since ? "Tracking since " + formatDate(stats.since) : "";

    renderBreakdown($("countryBreakdown"), stats.blockedByCountry, "country");
    renderBreakdown($("languageBreakdown"), stats.blockedByLanguage, "language");
  }

  // -------------------------------------------------------------------------
  // Countries
  // -------------------------------------------------------------------------

  function renderCountries() {
    const blocked = new Set(settings.blockedCountries || []);
    const allowed = new Set(settings.allowedCountries || []);
    $("blockedCount").textContent = formatNumber(blocked.size);
    $("allowedCount").textContent = formatNumber(allowed.size);
    $("neutralCount").textContent = formatNumber(Math.max(0, Countries.COUNTRIES.length - blocked.size - allowed.size));
    $("otherCountriesToggle").checked = !!settings.allowOtherCountries;
    $("otherCountriesHint").textContent = settings.allowOtherCountries
      ? "On — any country that is not explicitly blocked is treated as allowed. This is the default, so only blocked origins are removed."
      : "Off — only countries marked “Allow” are accepted. Videos from other identified countries and unverified countries follow your unknown-country policy.";

    const query = String($("countrySearch").value || "").trim().toLowerCase();
    const list = $("countryList");
    const scrollTop = list.scrollTop;
    list.replaceChildren();
    let shown = 0;
    Countries.COUNTRIES.forEach(function (country) {
      const haystack = (country.name + " " + country.code + " " + country.region + " " + country.aliases.join(" ")).toLowerCase();
      if (query && haystack.indexOf(query) < 0) return;
      shown += 1;
      const state = blocked.has(country.code) ? "block" : allowed.has(country.code) ? "allow" : "neutral";
      const row = create("div", "country-row");
      row.dataset.code = country.code;
      row.dataset.state = state === "block" ? "blocked" : state === "allow" ? "allowed" : "neutral";
      row.setAttribute("role", "listitem");
      const flagImg = document.createElement("img");
      flagImg.className = "country-row__flag";
      flagImg.alt = "";
      flagImg.loading = "lazy";
      flagImg.src = "../assets/flags/" + country.code.toLowerCase() + ".svg";
      row.appendChild(flagImg);
      const info = create("div", "country-row__info");
      info.appendChild(create("span", "country-row__name", country.name));
      info.appendChild(create("span", "country-row__region", country.region + " · " + country.code));
      row.appendChild(info);
      const seg = create("div", "country-seg");
      [["block", "Block"], ["neutral", "Neutral"], ["allow", "Allow"]].forEach(function (pair) {
        const button = create("button", "country-seg__btn" + (state === pair[0] ? " is-active" : ""), pair[1]);
        button.type = "button";
        button.dataset.action = pair[0];
        button.setAttribute("aria-pressed", state === pair[0] ? "true" : "false");
        button.title = country.name + ": " + pair[1];
        seg.appendChild(button);
      });
      row.appendChild(seg);
      list.appendChild(row);
    });
    $("countryEmpty").classList.toggle("hidden", shown > 0);
    list.classList.toggle("hidden", shown === 0);
    list.scrollTop = scrollTop;
  }

  function setCountryState(code, action) {
    const country = Countries.get(code);
    if (!country) return;
    const blocked = (settings.blockedCountries || []).filter(function (c) { return c !== code; });
    const allowed = (settings.allowedCountries || []).filter(function (c) { return c !== code; });
    if (action === "block") blocked.push(code);
    else if (action === "allow") allowed.push(code);
    const label = action === "block" ? "blocked" : action === "allow" ? "allowed" : "neutral";
    applyPatch({ blockedCountries: blocked, allowedCountries: allowed }, country.flag + " " + country.name + " set to " + label);
  }

  // -------------------------------------------------------------------------
  // Filtering
  // -------------------------------------------------------------------------

  function thresholdHint(value) {
    if (settings.mode === "language") {
      return "Language mode uses language-detection confidence and the language blacklist. This threshold still applies when you switch back to Strict or Channel mode.";
    }
    return "Videos with an India-origin probability of " + value + "% or higher can be blocked when supporting confidence is sufficient. Lower values filter more aggressively; higher values reduce false positives.";
  }

  function updateThresholdUI(value) {
    const pct = Math.max(0, Math.min(100, ((value - 50) / 45) * 100));
    const range = $("thresholdRange");
    range.style.setProperty("--fill", pct + "%");
    $("thresholdValue").textContent = value + "%";
    $("thresholdHint").textContent = thresholdHint(value);
  }

  function renderFiltering() {
    document.querySelectorAll(".mode-card").forEach(function (card) {
      const active = card.dataset.mode === settings.mode;
      card.classList.toggle("is-active", active);
      card.setAttribute("aria-pressed", active ? "true" : "false");
    });

    const thresholdValue = Math.round(settings.confidenceThreshold * 100);
    $("thresholdRange").value = String(thresholdValue);
    updateThresholdUI(thresholdValue);

    $("unknownPolicy").value = settings.unknownPolicy;
    $("uncertainPolicy").value = settings.uncertainPolicy;

    const note = $("languageModeNote");
    note.textContent = settings.mode === "language" ? "Active now" : "Only active in Language mode";
    note.className = "pill " + (settings.mode === "language" ? "pill--green" : "pill--soft");

    const blocked = settings.blockedLanguages || [];
    const chips = $("languageChips");
    chips.replaceChildren();
    if (!blocked.length) {
      chips.appendChild(create("span", "chips-empty", "No languages are blocked. Language mode will allow every detected language."));
    } else {
      blocked.forEach(function (code) {
        const info = LanguageMap.get(code);
        if (!info) return;
        const chip = create("span", "chip");
        chip.appendChild(document.createTextNode(info.name));
        chip.appendChild(create("small", "", info.nativeName));
        const remove = create("button", "chip__remove", "×");
        remove.type = "button";
        remove.dataset.lang = code;
        remove.title = "Remove " + info.name + " from the blacklist";
        remove.setAttribute("aria-label", "Remove " + info.name + " from the language blacklist");
        chip.appendChild(remove);
        chips.appendChild(chip);
      });
    }

    const select = $("languageAddSelect");
    const previous = select.value;
    select.replaceChildren();
    const placeholder = create("option", "", "Add a language…");
    placeholder.value = "";
    select.appendChild(placeholder);
    LanguageMap.LANGUAGES.filter(function (lang) { return blocked.indexOf(lang.code) < 0; })
      .sort(function (a, b) { return a.name.localeCompare(b.name); })
      .forEach(function (lang) {
        const option = create("option", "", lang.name + " — " + lang.nativeName);
        option.value = lang.code;
        select.appendChild(option);
      });
    if (previous && blocked.indexOf(previous) < 0) select.value = previous;
    $("addLanguageBtn").disabled = select.options.length <= 1;
  }

  // -------------------------------------------------------------------------
  // Recommendations
  // -------------------------------------------------------------------------

  function updateMaxReplacementsUI(value) {
    const range = $("maxReplacementsRange");
    range.style.setProperty("--fill", Math.round((value / 50) * 100) + "%");
    $("maxReplacementsValue").textContent = value === 0 ? "Off" : String(value);
  }

  function renderRecommendations() {
    document.querySelectorAll("[data-setting]").forEach(function (input) {
      const key = input.dataset.setting;
      if (Object.prototype.hasOwnProperty.call(settings, key)) input.checked = !!settings[key];
    });
    const max = Number(settings.maxReplacementsPerPage) || 0;
    $("maxReplacementsRange").value = String(max);
    updateMaxReplacementsUI(max);

    const configured = !!settings.apiConfigured && settings.apiEnabled !== false;
    const dot = $("replacementApiDot");
    dot.className = "status-dot " + (configured ? "is-active" : "is-waiting");
    $("replacementApiTitle").textContent = configured ? "YouTube Data API connected" : "No API key configured";
    $("replacementApiHint").textContent = configured
      ? "Channel-country metadata and topic-matched replacement search are available. Results are cached and rate-limited to protect your daily quota."
      : "Replacements rely on eligible videos already discovered in your feed and cached locally. Add an API key for topic-matched search across allowed countries.";
  }

  // -------------------------------------------------------------------------
  // Review queue
  // -------------------------------------------------------------------------

  function renderReview() {
    const count = reviewQueue.length;
    const badge = $("reviewNavCount");
    badge.textContent = String(count);
    badge.classList.toggle("hidden", count === 0);
    $("reviewCountText").textContent = count + (count === 1 ? " item" : " items");
    $("clearReviewBtn").disabled = count === 0;

    const list = $("reviewList");
    list.replaceChildren();
    if (!count) {
      const empty = create("div", "review-empty");
      empty.appendChild(create("strong", "", "You're all caught up"));
      empty.appendChild(create("span", "", "No uncertain classifications are waiting. When a video falls into the review band or your unknown-content policy is set to review, it will appear here with its evidence."));
      list.appendChild(empty);
      return;
    }

    reviewQueue.forEach(function (item) {
      const card = create("article", "review-card");
      const thumb = create("div", "review-card__thumb");
      if (typeof item.thumbnail === "string" && item.thumbnail.indexOf("https://i.ytimg.com/") === 0) {
        const img = document.createElement("img");
        img.src = item.thumbnail;
        img.alt = "";
        img.loading = "lazy";
        img.addEventListener("error", function () {
          thumb.replaceChildren(document.createTextNode("No thumbnail"));
        });
        thumb.appendChild(img);
      } else {
        thumb.textContent = "No thumbnail";
      }
      card.appendChild(thumb);

      const body = create("div", "review-card__body");
      body.appendChild(create("h4", "review-card__title", item.title || "Untitled video"));
      body.appendChild(create("div", "review-card__channel", (item.channelName || "Unknown channel") + (item.mode ? " · " + (MODE_LABELS[item.mode] || item.mode) + " mode" : "")));
      if (item.reason) body.appendChild(create("p", "review-card__reason", item.reason));

      const metrics = create("div", "review-metrics");
      const prob = Math.round((Number(item.indiaProbability) || 0) * 100);
      const conf = Math.round((Number(item.confidence) || 0) * 100);
      [["India-origin signal", prob, ""], ["Overall confidence", conf, "review-metric__bar--confidence"]].forEach(function (entry) {
        const metric = create("div", "review-metric");
        const top = create("div", "review-metric__top");
        top.appendChild(create("span", "", entry[0]));
        top.appendChild(create("strong", "", entry[1] + "%"));
        const bar = create("div", "review-metric__bar " + entry[2]);
        const fill = create("span");
        fill.style.width = Math.max(2, Math.min(100, entry[1])) + "%";
        bar.appendChild(fill);
        metric.appendChild(top);
        metric.appendChild(bar);
        metrics.appendChild(metric);
      });
      body.appendChild(metrics);

      if (Array.isArray(item.evidence) && item.evidence.length) {
        const evidence = create("div", "review-evidence");
        item.evidence.slice(0, 5).forEach(function (ev) {
          const chip = create("span", "evidence-chip", ev && ev.label ? ev.label : "");
          evidence.appendChild(chip);
        });
        body.appendChild(evidence);
      }

      const actions = create("div", "review-actions");
      const channelKey = item.channelKey || item.channelId || item.channelHandle || item.channelName || "";
      const blockBtn = create("button", "btn btn--danger btn--small", "Block channel");
      blockBtn.type = "button";
      blockBtn.dataset.action = "block";
      blockBtn.dataset.videoId = item.videoId;
      blockBtn.dataset.channelKey = channelKey;
      blockBtn.disabled = !channelKey;
      const trustBtn = create("button", "btn btn--ghost btn--small", "Trust channel");
      trustBtn.type = "button";
      trustBtn.dataset.action = "trust";
      trustBtn.dataset.videoId = item.videoId;
      trustBtn.dataset.channelKey = channelKey;
      trustBtn.disabled = !channelKey;
      const dismissBtn = create("button", "btn btn--ghost btn--small", "Dismiss");
      dismissBtn.type = "button";
      dismissBtn.dataset.action = "dismiss";
      dismissBtn.dataset.videoId = item.videoId;
      dismissBtn.dataset.channelKey = channelKey;
      actions.appendChild(blockBtn);
      actions.appendChild(trustBtn);
      actions.appendChild(dismissBtn);
      body.appendChild(actions);

      card.appendChild(body);
      list.appendChild(card);
    });
  }

  async function handleReviewAction(button) {
    const action = button.dataset.action;
    const videoId = button.dataset.videoId;
    const channelKey = button.dataset.channelKey || "";
    if (!action || !videoId) return;
    const previous = Array.from(button.parentElement.querySelectorAll("button")).map(function (b) { return b.disabled; });
    button.parentElement.querySelectorAll("button").forEach(function (b) { b.disabled = true; });
    try {
      const response = await Storage.request("YCF_REVIEW_ACTION", { videoId: videoId, action: action, channelKey: channelKey });
      settings = response.settings;
      reviewQueue = response.queue || [];
      renderAll();
      showToast(action === "block" ? "Channel blocked" : action === "trust" ? "Channel trusted" : "Removed from review queue");
    } catch (error) {
      showToast("Could not update review item. " + (error && error.message ? error.message : ""));
      button.parentElement.querySelectorAll("button").forEach(function (b, i) { b.disabled = previous[i] || false; });
    }
  }

  // -------------------------------------------------------------------------
  // Advanced
  // -------------------------------------------------------------------------

  function showApiMessage(text, type) {
    const el = $("apiValidationMsg");
    if (!text) {
      el.classList.add("hidden");
      el.textContent = "";
      return;
    }
    el.className = "validation-msg " + (type === "success" ? "is-success" : type === "error" ? "is-error" : "is-info");
    el.textContent = text;
  }

  function renderAdvanced() {
    const configured = !!settings.apiConfigured;
    const badge = $("apiStatusBadge");
    badge.textContent = configured ? "Configured" : "Not configured";
    badge.className = "pill " + (configured ? "pill--green" : "pill--soft");

    const input = $("apiKeyInput");
    input.type = apiKeyVisible ? "text" : "password";
    input.placeholder = configured ? "A key is saved. Enter a new key to replace it." : "AIza…";
    $("toggleApiKeyBtn").textContent = apiKeyVisible ? "Hide" : "Show";
    $("removeApiKeyBtn").disabled = !configured;

    $("permissionsStatus").textContent = hasPermission
      ? "Granted — the extension can read and filter YouTube pages. API requests are only made when you add a key."
      : "Not granted. Firefox requires host permission before content scripts can run on YouTube.";
    $("grantPermissionBtn").classList.toggle("hidden", hasPermission);
  }

  async function saveApiKey() {
    const input = $("apiKeyInput");
    const key = input.value.trim();
    if (!key) {
      showApiMessage("Enter a YouTube Data API v3 key first.", "error");
      return;
    }
    const button = $("saveApiKeyBtn");
    const original = button.textContent;
    button.disabled = true;
    button.textContent = "Validating…";
    try {
      const result = await Storage.request("YCF_VALIDATE_API_KEY", { apiKey: key });
      if (result && result.valid) {
        input.value = "";
        settings = await Storage.loadSettings();
        showApiMessage(result.message || "API key verified.", "success");
        renderAll();
        showToast("API key saved and verified");
      } else {
        showApiMessage((result && result.message) || "The key could not be validated.", "error");
      }
    } catch (error) {
      showApiMessage(error && error.message ? error.message : "Could not validate the key.", "error");
    } finally {
      button.disabled = false;
      button.textContent = original;
    }
  }

  async function removeApiKey() {
    try {
      const next = await Storage.request("YCF_REMOVE_API_KEY");
      settings = next;
      $("apiKeyInput").value = "";
      showApiMessage("API key removed. Local detection and cached replacements remain available.", "info");
      renderAll();
      showToast("API key removed");
    } catch (error) {
      showToast("Could not remove the API key.");
    }
  }

  function exportSettings() {
    try {
      const data = Storage.exportSettings(settings);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "indout-settings.json";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
      showToast("Settings exported (API key excluded)");
    } catch (error) {
      showToast("Could not export settings.");
    }
  }

  async function importSettingsFile(file) {
    if (!file) return;
    try {
      const text = await file.text();
      const imported = Storage.importSettings(text, settings);
      const next = await Storage.request("YCF_UPDATE_SETTINGS", { patch: imported });
      settings = next;
      renderAll();
      showToast("Settings imported successfully");
    } catch (error) {
      showToast("Import failed: " + (error && error.message ? error.message : "invalid file"));
    } finally {
      $("importFile").value = "";
    }
  }

  // -------------------------------------------------------------------------
  // Confirm dialog
  // -------------------------------------------------------------------------

  function confirmDialog(options) {
    return new Promise(function (resolve) {
      confirmResolver = resolve;
      $("confirmTitle").textContent = options.title || "Confirm action";
      $("confirmMessage").textContent = options.message || "";
      $("confirmOkBtn").textContent = options.confirmLabel || "Confirm";
      $("confirmOkBtn").className = "btn " + (options.danger === false ? "btn--primary" : "btn--danger");
      $("confirmModal").classList.remove("hidden");
      $("confirmOkBtn").focus();
    });
  }

  function closeConfirm(result) {
    $("confirmModal").classList.add("hidden");
    if (confirmResolver) {
      const resolve = confirmResolver;
      confirmResolver = null;
      resolve(result);
    }
  }

  async function resetStatsWithConfirm() {
    const ok = await confirmDialog({
      title: "Reset statistics?",
      message: "Scanned, blocked, replaced, allowed and breakdown counts will be reset to zero. Your settings, review queue and caches are not affected.",
      confirmLabel: "Reset stats"
    });
    if (!ok) return;
    try {
      stats = await Storage.request("YCF_RESET_STATS");
      renderAll();
      showToast("Statistics reset");
    } catch (error) {
      showToast("Could not reset statistics.");
    }
  }

  async function resetSettingsWithConfirm() {
    const ok = await confirmDialog({
      title: "Reset all settings?",
      message: "Modes, country lists, language blacklist, replacement options and page toggles will return to their defaults. Your API key and review queue are kept; remove the key separately if needed.",
      confirmLabel: "Reset settings"
    });
    if (!ok) return;
    try {
      settings = await Storage.request("YCF_RESET_SETTINGS", { keepApiKey: true });
      renderAll();
      showToast("Settings reset to defaults");
    } catch (error) {
      showToast("Could not reset settings.");
    }
  }

  // -------------------------------------------------------------------------
  // Render all
  // -------------------------------------------------------------------------

  function renderAll() {
    if (!settings) return;
    renderTopbar();
    renderDashboard();
    renderCountries();
    renderFiltering();
    renderRecommendations();
    renderReview();
    renderAdvanced();
  }

  // -------------------------------------------------------------------------
  // Events
  // -------------------------------------------------------------------------

  function bindEvents() {
    document.querySelectorAll(".nav-btn").forEach(function (button) {
      button.addEventListener("click", function () { setTab(button.dataset.tab); });
    });

    $("topEnabledToggle").addEventListener("change", function (event) {
      const enabled = event.target.checked;
      applyPatch(enabled ? { enabled: true, paused: false } : { enabled: false }, enabled ? "Filtering enabled" : "Filtering disabled");
    });
    $("topPauseBtn").addEventListener("click", function () {
      if (!settings.enabled) return;
      const paused = !settings.paused;
      applyPatch({ paused: paused }, paused ? "Filtering paused" : "Filtering resumed");
    });

    $("heroReviewBtn").addEventListener("click", function () { setTab("review"); });
    $("heroResetStatsBtn").addEventListener("click", resetStatsWithConfirm);

    // Countries
    $("otherCountriesToggle").addEventListener("change", function (event) {
      applyPatch({ allowOtherCountries: event.target.checked }, event.target.checked ? "Other countries allowed" : "Only explicitly allowed countries will pass");
    });
    $("countryList").addEventListener("click", function (event) {
      const button = event.target.closest("button[data-action]");
      if (!button) return;
      const row = button.closest(".country-row");
      if (!row) return;
      setCountryState(row.dataset.code, button.dataset.action);
    });
    $("countrySearch").addEventListener("input", function () {
      if (searchTimer) clearTimeout(searchTimer);
      searchTimer = setTimeout(function () {
        searchTimer = null;
        $("countryList").scrollTop = 0;
        renderCountries();
      }, 70);
    });

    // Filtering
    document.querySelectorAll(".mode-card").forEach(function (card) {
      card.addEventListener("click", function () {
        const mode = card.dataset.mode;
        if (!mode || mode === settings.mode) return;
        applyPatch({ mode: mode }, (MODE_LABELS[mode] || mode) + " mode selected");
      });
    });
    $("thresholdRange").addEventListener("input", function (event) {
      updateThresholdUI(Number(event.target.value));
    });
    $("thresholdRange").addEventListener("change", function (event) {
      const value = Number(event.target.value) / 100;
      applyPatch({ confidenceThreshold: value }, "Confidence threshold set to " + event.target.value + "%");
    });
    $("unknownPolicy").addEventListener("change", function (event) {
      applyPatch({ unknownPolicy: event.target.value }, "Unknown-content policy updated");
    });
    $("uncertainPolicy").addEventListener("change", function (event) {
      applyPatch({ uncertainPolicy: event.target.value }, "Uncertain-content policy updated");
    });
    $("languageChips").addEventListener("click", function (event) {
      const button = event.target.closest(".chip__remove");
      if (!button) return;
      const code = button.dataset.lang;
      const next = (settings.blockedLanguages || []).filter(function (l) { return l !== code; });
      applyPatch({ blockedLanguages: next }, LanguageMap.name(code) + " removed from blacklist");
    });
    $("addLanguageBtn").addEventListener("click", function () {
      const select = $("languageAddSelect");
      const code = select.value;
      if (!code) { showToast("Choose a language first"); return; }
      const next = (settings.blockedLanguages || []).concat([code]);
      applyPatch({ blockedLanguages: next }, LanguageMap.name(code) + " added to blacklist");
    });

    // Recommendations
    document.querySelectorAll("[data-setting]").forEach(function (input) {
      input.addEventListener("change", function () {
        const key = input.dataset.setting;
        applyPatch({ [key]: input.checked }, (TOGGLE_LABELS[key] || "Setting") + (input.checked ? " enabled" : " disabled"));
      });
    });
    $("maxReplacementsRange").addEventListener("input", function (event) {
      updateMaxReplacementsUI(Number(event.target.value));
    });
    $("maxReplacementsRange").addEventListener("change", function (event) {
      const value = Number(event.target.value);
      applyPatch({ maxReplacementsPerPage: value }, value === 0 ? "Replacement disabled; blocked slots will be hidden" : "Replacement limit set to " + value);
    });
    $("configureApiBtn").addEventListener("click", function () { setTab("advanced"); });

    // Review
    $("reviewList").addEventListener("click", function (event) {
      const button = event.target.closest("button[data-action]");
      if (!button || button.disabled) return;
      handleReviewAction(button);
    });
    $("clearReviewBtn").addEventListener("click", async function () {
      try {
        await Storage.saveReviewQueue([]);
        reviewQueue = [];
        renderReview();
        showToast("Review queue cleared");
      } catch (error) {
        showToast("Could not clear the review queue.");
      }
    });

    // Advanced
    $("toggleApiKeyBtn").addEventListener("click", function () {
      apiKeyVisible = !apiKeyVisible;
      $("apiKeyInput").type = apiKeyVisible ? "text" : "password";
      $("toggleApiKeyBtn").textContent = apiKeyVisible ? "Hide" : "Show";
    });
    $("saveApiKeyBtn").addEventListener("click", saveApiKey);
    $("removeApiKeyBtn").addEventListener("click", removeApiKey);
    $("clearCachesBtn").addEventListener("click", async function () {
      try {
        await Storage.request("YCF_CLEAR_CACHES");
        showToast("Caches cleared");
      } catch (error) {
        showToast("Could not clear caches.");
      }
    });
    $("resetStatsBtn").addEventListener("click", resetStatsWithConfirm);
    $("exportBtn").addEventListener("click", exportSettings);
    $("importBtn").addEventListener("click", function () { $("importFile").click(); });
    $("importFile").addEventListener("change", function (event) {
      const file = event.target.files && event.target.files[0];
      importSettingsFile(file);
    });
    $("resetSettingsBtn").addEventListener("click", resetSettingsWithConfirm);
    $("grantPermissionBtn").addEventListener("click", async function () {
      const granted = await requestPermission();
      hasPermission = granted || (await checkPermission());
      renderAdvanced();
      showToast(granted ? "YouTube access granted. Reload your YouTube tabs." : "Permission was not granted.");
    });

    // Modal
    $("confirmCancelBtn").addEventListener("click", function () { closeConfirm(false); });
    $("confirmOkBtn").addEventListener("click", function () { closeConfirm(true); });
    $("confirmModal").addEventListener("click", function (event) {
      if (event.target === $("confirmModal")) closeConfirm(false);
    });
    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && !$("confirmModal").classList.contains("hidden")) closeConfirm(false);
    });

    // Hash routing
    window.addEventListener("hashchange", function () {
      const tab = location.hash.replace(/^#/, "");
      if (NAV_META[tab] && tab !== activeTab) setTab(tab, false);
    });

    // Storage updates from other contexts
    Storage.onStorageChanged(function (changes, areaName) {
      if (areaName !== "local") return;
      if (changes[Storage.SETTINGS_KEY]) {
        settings = Storage.sanitizeSettings(changes[Storage.SETTINGS_KEY].newValue || {});
        renderAll();
      }
      if (changes[Storage.STATS_KEY]) {
        stats = Storage.sanitizeStats(changes[Storage.STATS_KEY].newValue || {});
        renderDashboard();
      }
      if (changes[Storage.REVIEW_KEY]) {
        const next = changes[Storage.REVIEW_KEY].newValue;
        reviewQueue = Array.isArray(next) ? next : [];
        renderReview();
      }
    });
  }

  async function init() {
    bindEvents();
    const initialHash = location.hash.replace(/^#/, "");
    activeTab = NAV_META[initialHash] ? initialHash : "dashboard";
    setTab(activeTab, false);
    await refreshFromStorage();
  }

  init();
})();
