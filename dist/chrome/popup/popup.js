(function () {
  "use strict";

  const YCF = globalThis.YCF || {};
  const Storage = YCF.Storage;
  const Countries = YCF.Countries;
  if (!Storage || !Countries) return;

  const QUICK_COUNTRIES = ["IN", "US", "GB", "JP", "KR", "DE", "FR", "CA", "AU"];
  const MODE_LABELS = { strict: "Strict", channel: "Channel", language: "Language" };
  const MODE_HINTS = {
    strict: "Combines channel, language, script and keyword signals. Uncertain matches are flagged for review.",
    channel: "Blocks channels identified as blocked-country. Indian languages alone never trigger a block in this mode.",
    language: "Blocks your selected languages regardless of channel country. Country lists and channel overrides are ignored."
  };
  const PAGE_LABELS = {
    home: "the homepage",
    watch: "watch sidebars",
    shorts: "Shorts",
    search: "search results",
    subscriptions: "subscriptions",
    other: "this page"
  };

  const $ = function (id) { return document.getElementById(id); };

  let settings = null;
  let stats = { blocked: 0, replaced: 0, allowed: 0 };
  let pageStats = null;
  let activeTab = null;
  let hasYouTubePermission = true;
  let toastTimer = null;
  let pageRetryTimer = null;
  let loading = false;

  function getExt() {
    return Storage.getExt();
  }

  function queryActiveTab() {
    return new Promise(function (resolve) {
      const ext = getExt();
      if (!ext || !ext.tabs || !ext.tabs.query) { resolve(null); return; }
      try {
        ext.tabs.query({ active: true, currentWindow: true }, function (tabs) {
          const err = ext.runtime.lastError;
          resolve(!err && tabs && tabs[0] ? tabs[0] : null);
        });
      } catch (_) { resolve(null); }
    });
  }

  function sendTabMessage(tabId, message) {
    return new Promise(function (resolve) {
      const ext = getExt();
      if (!ext || !ext.tabs || !ext.tabs.sendMessage || tabId == null) { resolve(null); return; }
      try {
        ext.tabs.sendMessage(tabId, message, function (response) {
          const err = ext.runtime.lastError;
          resolve(!err ? (response || null) : null);
        });
      } catch (_) { resolve(null); }
    });
  }

  function permissionsContains(origins) {
    return new Promise(function (resolve) {
      const ext = getExt();
      if (!ext || !ext.permissions || !ext.permissions.contains) { resolve(true); return; }
      try {
        ext.permissions.contains({ origins: origins }, function (result) {
          const err = ext.runtime.lastError;
          resolve(err ? true : !!result);
        });
      } catch (_) { resolve(true); }
    });
  }

  function permissionsRequest(origins) {
    return new Promise(function (resolve) {
      const ext = getExt();
      if (!ext || !ext.permissions || !ext.permissions.request) { resolve(false); return; }
      try {
        ext.permissions.request({ origins: origins }, function (result) {
          const err = ext.runtime.lastError;
          resolve(!err && !!result);
        });
      } catch (_) { resolve(false); }
    });
  }

  function reloadTab(tabId) {
    const ext = getExt();
    if (!ext || !ext.tabs || typeof ext.tabs.reload !== "function" || tabId == null) return;
    try { ext.tabs.reload(tabId, function () { void ext.runtime.lastError; }); } catch (_) {}
  }

  function isYouTubeUrl(url) {
    if (typeof url !== "string") return false;
    try {
      const parsed = new URL(url);
      return parsed.protocol === "https:" && (parsed.hostname === "youtube.com" || parsed.hostname === "www.youtube.com");
    } catch (_) { return false; }
  }

  function showToast(message) {
    const el = $("toast");
    if (!el) return;
    el.textContent = message;
    el.classList.add("is-visible");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      el.classList.remove("is-visible");
    }, 1900);
  }

  async function refresh() {
    if (loading) return;
    loading = true;
    try {
      const [nextSettings, nextStats, tab, permission] = await Promise.all([
        Storage.request("YCF_GET_SETTINGS"),
        Storage.request("YCF_GET_STATS"),
        queryActiveTab(),
        permissionsContains(["https://www.youtube.com/*"])
      ]);
      settings = nextSettings;
      stats = nextStats || stats;
      activeTab = tab;
      hasYouTubePermission = permission;
      pageStats = null;
      if (activeTab && activeTab.id != null && isYouTubeUrl(activeTab.url)) {
        const response = await sendTabMessage(activeTab.id, { type: "YCF_GET_PAGE_STATS" });
        if (response && response.ok) pageStats = response.data;
      }
      render();
      if (isYouTubeUrl(activeTab && activeTab.url) && !pageStats && settings.enabled && !settings.paused && hasYouTubePermission) {
        if (pageRetryTimer) clearTimeout(pageRetryTimer);
        pageRetryTimer = setTimeout(async function () {
          pageRetryTimer = null;
          if (!activeTab || activeTab.id == null) return;
          const response = await sendTabMessage(activeTab.id, { type: "YCF_GET_PAGE_STATS" });
          if (response && response.ok) {
            pageStats = response.data;
            render();
          }
        }, 800);
      }
    } catch (error) {
      showToast("Could not load extension settings.");
    } finally {
      loading = false;
    }
  }

  function renderQuickCountries() {
    const container = $("quickCountries");
    if (!container || !settings) return;
    const fragment = document.createDocumentFragment();
    QUICK_COUNTRIES.concat(["OTHER"]).forEach(function (code) {
      const info = code === "OTHER" ? Countries.OTHER : Countries.get(code);
      if (!info) return;
      const blocked = code !== "OTHER" && settings.blockedCountries.indexOf(code) >= 0;
      const allowed = code === "OTHER" ? !!settings.allowOtherCountries : settings.allowedCountries.indexOf(code) >= 0;
      const state = blocked ? "blocked" : allowed ? "allowed" : "neutral";
      const button = document.createElement("button");
      button.type = "button";
      button.className = "country-pill country-pill--" + state;
      button.dataset.code = code;
      button.setAttribute("aria-pressed", allowed ? "true" : "false");
      button.title = blocked
        ? info.name + " is a blocked origin. Manage blocked countries in full settings."
        : allowed
          ? info.name + " is allowed. Click to remove it from quick selection."
          : info.name + " is neutral. Click to allow it.";
      const flag = document.createElement("img");
      flag.className = "country-pill__flag";
      flag.alt = "";
      flag.src = "../assets/flags/" + (code === "OTHER" ? "other" : code.toLowerCase()) + ".svg";
      const name = document.createElement("span");
      name.className = "country-pill__name";
      name.textContent = info.name;
      const mark = document.createElement("span");
      mark.className = "country-pill__state";
      mark.textContent = blocked ? "⛔" : allowed ? "✓" : "+";
      button.appendChild(flag);
      button.appendChild(name);
      button.appendChild(mark);
      fragment.appendChild(button);
    });
    container.replaceChildren(fragment);
  }

  function render() {
    if (!settings) return;
    const app = $("app");
    app.classList.toggle("is-off", !settings.enabled);
    $("masterToggle").checked = !!settings.enabled;
    $("statBlocked").textContent = Number(stats.blocked || 0).toLocaleString();
    $("statReplaced").textContent = Number(stats.replaced || 0).toLocaleString();
    $("statAllowed").textContent = Number(stats.allowed || 0).toLocaleString();

    let label = "Protection active";
    let dot = "is-active";
    let pageText = "Scanning this page…";
    const modeLabel = MODE_LABELS[settings.mode] || "Strict";

    if (!settings.enabled) {
      label = "Filtering disabled";
      dot = "is-off";
      pageText = "Turn the switch on to resume filtering YouTube recommendations.";
    } else if (settings.paused) {
      label = "Filtering paused";
      dot = "is-paused";
      pageText = "Your feed is untouched while paused. Resume whenever you are ready.";
    } else if (!hasYouTubePermission) {
      label = "Access needed";
      dot = "is-waiting";
      pageText = "Grant YouTube access so the extension can run on youtube.com.";
    } else if (!isYouTubeUrl(activeTab && activeTab.url)) {
      label = "Ready for YouTube";
      dot = "is-waiting";
      pageText = "Open youtube.com to start filtering recommendations.";
    } else if (pageStats && pageStats.active) {
      label = "Protection active";
      dot = "is-active";
      if (pageStats.scanned > 0) {
        pageText = "On this page: " + pageStats.blocked + " blocked · " + pageStats.replaced + " replaced · " + pageStats.allowed + " allowed";
      } else {
        pageText = "Scanning recommendations on this page…";
      }
    } else if (pageStats && !pageStats.active) {
      label = "Standby on this page";
      dot = "is-waiting";
      pageText = "Filtering is turned off for " + (PAGE_LABELS[pageStats.pageType] || "this page") + ". Enable it in settings.";
    } else {
      label = "Protection active";
      dot = "is-active";
      pageText = "Scanning recommendations on this page…";
    }

    $("statusLabel").textContent = label;
    $("statusDot").className = "status-dot " + dot;
    $("statusMode").textContent = settings.enabled ? (modeLabel + " mode") : "Off";
    $("pageStatus").textContent = pageText;

    document.querySelectorAll(".segmented__btn").forEach(function (button) {
      const isActive = button.dataset.mode === settings.mode;
      button.classList.toggle("is-active", isActive);
      button.setAttribute("aria-checked", isActive ? "true" : "false");
    });
    $("modeHint").textContent = MODE_HINTS[settings.mode] || MODE_HINTS.strict;

    const pauseBtn = $("pauseBtn");
    pauseBtn.textContent = settings.paused ? "Resume" : "Pause";
    pauseBtn.classList.toggle("is-paused", !!settings.paused);
    pauseBtn.disabled = !settings.enabled;
    pauseBtn.title = settings.paused ? "Resume filtering" : "Pause filtering without changing your settings";

    $("permissionBanner").classList.toggle("hidden", hasYouTubePermission);
    renderQuickCountries();
  }

  async function applyPatch(patch, successMessage) {
    try {
      const next = await Storage.request("YCF_UPDATE_SETTINGS", { patch: patch });
      settings = next;
      render();
      if (successMessage) showToast(successMessage);
    } catch (error) {
      showToast("Could not save that change. Try again.");
      await refresh();
    }
  }

  function openOptions(hash) {
    Storage.request("YCF_OPEN_OPTIONS", { hash: hash || "#dashboard" }).then(function () {
      window.close();
    }).catch(function () {
      showToast("Could not open settings.");
    });
  }

  function bindEvents() {
    $("masterToggle").addEventListener("change", function (event) {
      const enabled = event.target.checked;
      applyPatch(enabled ? { enabled: true, paused: false } : { enabled: false }, enabled ? "Filtering enabled" : "Filtering disabled");
    });

    document.querySelectorAll(".segmented__btn").forEach(function (button) {
      button.addEventListener("click", function () {
        const mode = button.dataset.mode;
        if (!mode || mode === settings.mode) return;
        applyPatch({ mode: mode }, (MODE_LABELS[mode] || mode) + " mode selected");
      });
    });

    $("pauseBtn").addEventListener("click", function () {
      if (!settings.enabled) return;
      const paused = !settings.paused;
      applyPatch({ paused: paused }, paused ? "Filtering paused" : "Filtering resumed");
    });

    $("quickCountries").addEventListener("click", function (event) {
      const button = event.target.closest(".country-pill");
      if (!button || !settings) return;
      const code = button.dataset.code;
      if (!code) return;
      if (code === "OTHER") {
        applyPatch({ allowOtherCountries: !settings.allowOtherCountries }, settings.allowOtherCountries ? "Other countries disabled" : "Other countries allowed");
        return;
      }
      if (settings.blockedCountries.indexOf(code) >= 0) {
        openOptions("#countries");
        return;
      }
      const allowed = settings.allowedCountries.slice();
      const index = allowed.indexOf(code);
      if (index >= 0) allowed.splice(index, 1);
      else allowed.push(code);
      applyPatch({ allowedCountries: allowed }, Countries.name(code) + (index >= 0 ? " removed from allowed" : " allowed"));
    });

    $("openOptionsBtn").addEventListener("click", function () { openOptions("#dashboard"); });
    $("openFilteringBtn").addEventListener("click", function () { openOptions("#filtering"); });
    $("openCountriesBtn").addEventListener("click", function () { openOptions("#countries"); });

    $("grantAccessBtn").addEventListener("click", async function () {
      const granted = await permissionsRequest(["https://www.youtube.com/*", "https://www.googleapis.com/*"]);
      hasYouTubePermission = granted;
      if (granted) {
        showToast("Access granted. Reloading YouTube…");
        if (activeTab && activeTab.id != null) reloadTab(activeTab.id);
        setTimeout(refresh, 900);
      } else {
        showToast("Permission was not granted.");
      }
      render();
    });

    Storage.onStorageChanged(function (changes, areaName) {
      if (areaName !== "local") return;
      if (changes[Storage.SETTINGS_KEY]) {
        settings = Storage.sanitizeSettings(changes[Storage.SETTINGS_KEY].newValue || {});
        render();
      }
      if (changes[Storage.STATS_KEY]) {
        stats = Storage.sanitizeStats(changes[Storage.STATS_KEY].newValue || {});
        render();
      }
    });
  }

  bindEvents();
  refresh();
})();
