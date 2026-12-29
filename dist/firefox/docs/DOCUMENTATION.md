<p align="center">
  <img src="../icons/icon128.png" width="96" alt="IndOut logo">
</p>

<h1 align="center">IndOut</h1>

<p align="center">
  <strong>Keep YouTube useful to you — filter out recommendations by creator country and spoken language.</strong>
</p>

<p align="center">
  <a href="manifest.json"><img src="https://img.shields.io/badge/version-1.1.4-blue?style=flat-square" alt="Version 1.1.4"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green?style=flat-square" alt="License MIT"></a>
  <a href="manifest.json"><img src="https://img.shields.io/badge/manifest-v3-orange?style=flat-square" alt="Manifest V3"></a>
  <a href="package.json"><img src="https://img.shields.io/badge/tests-105%20passing-brightgreen?style=flat-square" alt="105 tests passing"></a>
  <img src="https://img.shields.io/badge/platform-Chrome%20%7C%20Firefox-blue?style=flat-square" alt="Chrome and Firefox">
  <img src="https://img.shields.io/badge/PRs-welcome-brightgreen?style=flat-square" alt="PRs welcome">
</p>

---

## About IndOut

**IndOut** (formerly YouTube Country Filter) is a production-ready **Manifest V3 browser extension for Chrome and Firefox**. It filters YouTube recommendations by the creator's likely country of origin and spoken language, and can replace blocked slots with relevant videos from allowed countries.

It is built for one simple goal: keep your YouTube feed useful to **you** by removing recommendations you do not want, without breaking normal playback, navigation, or your account.

> Country origin is rarely available as a hard fact on YouTube. IndOut is deliberately **evidence-based and probabilistic**. It never claims certainty from a single keyword, language, or script, and it labels unverified replacements honestly. See [Limitations](#limitations) and [PRIVACY.md](../PRIVACY.md).

> **Upgrading from YouTube Country Filter?** Internal `ycf_` storage keys, the settings format and the Firefox add-on ID are unchanged, so existing settings, caches and stats keep working after the rename.

### Screenshots

![Dashboard](screenshots/dashboard.png)

| Popup | Filtering | Review queue |
| --- | --- | --- |
| ![Popup](screenshots/popup.png) | ![Filtering](screenshots/filtering.png) | ![Review queue](screenshots/review.png) |

---

## Table of Contents

- [What's new in 1.1.4](#whats-new-in-114)
- [Features](#features)
- [Requirements](#requirements)
- [Installation](#installation)
- [Usage](#usage)
- [How it works](#how-it-works)
- [Replacement engine](#replacement-engine)
- [YouTube Data API v3 (optional)](#youtube-data-api-v3-optional)
- [Architecture](#architecture)
- [Testing](#testing)
- [Troubleshooting](#troubleshooting)
- [Limitations](#limitations)
- [Contributing](#contributing)
- [Security](#security)
- [Privacy](#privacy)
- [Credits](#credits)
- [License](#license)

---

## What's new in 1.1.4

- **Renamed to IndOut.** Display name, popup, options, tooltips and packages now use IndOut; internal keys and the Firefox add-on ID are unchanged so existing installs and settings keep working.
- **More accurate audio detection.** The watch-page parser now also reads the caption-side `audioTracks` + `defaultAudioTrackIndex` (available even when streaming formats are missing), maps track display names (`hi.4`, “Hindi original”, native names) to languages, and recognises auto-dubs even when the `isAutoDubbed` flag is absent. Non-India audio (English original track, other languages) now counts against an India block, which reduces false positives on English-audio videos.
- **Faster probing.** The watch page is read as a stream and the download is cancelled as soon as `ytInitialPlayerResponse` is complete (about half the bytes of the full page); concurrency is adaptive (starts at 6, ramps to 8 on a clean streak, halves and backs off on HTTP 429). Probes are skipped when audio language cannot change the decision (channel mode, strict mode without India blocked, trusted channels).
- **Loading placeholder.** Cards awaiting their audio check show a shimmering skeleton and spinner in place of their content until verified, then are revealed or hidden — no layout shift, and blocked-language videos are never painted on the homepage, in the sidebar or in search.

---

## Features

- **Country-aware recommendation filtering** on the homepage, watch-page sidebar (including the playlist panel beside the player), Shorts, search results, subscriptions feed, channel pages and the player end-screen suggestions.
- **Three filtering modes**
  - **Strict** — combines channel country, language, script, channel description and title/description signals.
  - **Channel** — blocks channels identified as belonging to a blocked country; Indian languages alone never trigger a block in this mode.
  - **Language** — blocks a customizable language blacklist independently of channel country.
- **Configurable country rules** — blocked countries, allowed countries, a neutral state, and an “Other countries” switch. Defaults: India blocked; United States, United Kingdom, Canada, Australia, Japan, South Korea, Germany, France and other countries allowed.
- **Confidence scoring** — India probability, other-country probability, language confidence, channel-country confidence, and overall confidence. The threshold is adjustable from 50% to 95%.
- **Unknown / uncertain handling** — choose Allow, Flag for review, or Hide for unknown/unclassified videos and for uncertain matches in the review band.
- **Review queue** — only used when the uncertain policy is set to “Flag for review”: uncertain cards stay visible with a small badge; one click can **Block channel**, **Trust channel**, or **Dismiss**.
- **Automatic replacement engine (optional, off by default)** — blocked cards are completely hidden from the feed; when replacement is enabled, blocked slots are filled with a native-looking replacement card. Replacements are never autoplayed and never repeated in the same feed session.
- **Replacement discovery** — previously discovered eligible videos (local pool), optional YouTube Data API v3 topic search, and topic/category matching.
- **Shorts support** — filters Shorts cards and the Shorts player; a blocked Short in the player gets only a plain unlabelled dark cover and is skipped to the next Short (instant scroll and the Next-video control), with no extension name, text or buttons.
- **Channel & other pages** — channel video lists, playlists, feeds and other non-home pages are filtered by default (`filterOtherPages: true`); cards on a channel page inherit the page's channel identity when YouTube omits it from the card.
- **oEmbed channel enrichment** — Shorts shelves and compact cards often show no channel name. Unclassified cards without a channel are refined through YouTube's public same-origin oEmbed endpoint (author name/handle, no API key) and re-evaluated.
- **Audio-language inspection (no API key needed)** — every card that still looks allowed is checked against its watch-page player metadata: the original audio track (including the “Hindi original” track behind an English auto-dub) and the spoken-language auto-captions. The parser reads the streamed player response from the watch page and cancels the download as soon as `ytInitialPlayerResponse` is complete (about half the bytes of the full page), and resolves the original track from `streamingData` audio tracks, the caption-side `audioTracks` + `defaultAudioTrackIndex` (available even when streaming formats are missing), and the track display names (`hi.4`, “Hindi original”, native names, auto-dub flags). The watch page is fetched same-origin from the content script with the user's real YouTube session, with adaptive concurrency (starts at 6, ramps to 8 on a clean streak, halves and backs off on HTTP 429); the background worker only stores the parsed result in a 7-day cache. Probes are skipped when audio language cannot change the decision (channel mode, strict mode without India blocked, trusted channels). English-titled videos with Hindi (or any blocked-language) audio are blocked and their channel is remembered as Indian. Until a card's audio language is known it shows a loading placeholder (shimmering skeleton + spinner, same card size) in place of its content, then is revealed once verified or hidden/replaced if blocked — so a blocked-language video is never painted on the homepage, in the watch-page sidebar or in search results, and the page keeps its normal layout while cards load. There is no per-page lookup cap, so infinite-scroll cards are covered too. A video opened by direct URL keeps playing normally — only the surrounding recommendations are filtered. Toggle: **Recommendations → Inspect audio language** (`audioProbeEnabled`, on by default).
- **Title parsing** — hashtag-compounded terms (`#hindicomedy`, `#bholenathbhajan`) and camel-case channel names (`musicMastiZone`, `SonyMusicSouthVEVO`) are matched against the term lists.
- **Single-page-app aware** — `MutationObserver`, debounced scanning, navigation hooks, infinite-scroll handling, duplicate prevention, and a light periodic sweep.
- **Modern dark UI** — popup and a full dashboard with countries, filtering, recommendations, review queue, API setup, export/import, reset and stats.
- **Local-first privacy** — all classification runs locally. No analytics, no tracking, no third-party servers.
- **Optional YouTube Data API v3** — adds channel-country metadata and topic-matched replacement search. Works without it using local signals and cached eligible videos.

---

## Requirements

| Component | Version |
| --- | --- |
| Chrome | 110 or newer (`minimum_chrome_version` in `manifest.json`) |
| Firefox | 142 or newer (MV3 + `data_collection_permissions`) |
| Node.js (development) | 20+ (tested on Node 22) |
| Python 3 (development) | Only for icon generation and zip packaging |

---

## Installation

### Option A — Load the built Chrome folder

1. Run `npm install` and `npm run build` (or use the included `dist/chrome` folder).
2. Open `chrome://extensions`.
3. Enable **Developer mode**.
4. Click **Load unpacked** and select `dist/chrome`.
5. Open or refresh `https://www.youtube.com/`. Pin the extension from the puzzle-piece menu if desired.

### Option B — Load the built Firefox folder

1. Run `npm install` and `npm run build` (or use the included `dist/firefox` folder).
2. Open `about:debugging#/runtime/this-firefox`.
3. Click **Load Temporary Add-on…** and select `dist/firefox/manifest.json`.
4. If the popup shows **“Firefox needs permission to run on YouTube pages”**, click **Grant access**. You can also enable it under `about:addons` → IndOut → **Permissions** → “Access your data for youtube.com”.
5. Open or refresh `https://www.youtube.com/`.

Temporary add-ons are removed when Firefox restarts. For a permanent install, sign the package through [addons.mozilla.org](https://addons.mozilla.org/developers/) or use a Firefox build that permits unsigned add-ons.

> The Firefox manifest uses `background.scripts` (MV3 event page), while Chrome uses `background.service_worker`. The build script produces both variants from the same source.

### Option C — Install from the packaged archives

After `npm run package`:

- `dist/indout-chrome-v1.1.4.zip` — Chrome Web Store upload or unzip + **Load unpacked**.
- `dist/indout-firefox-v1.1.4.zip` — AMO signing/upload (or unzip and load `manifest.json` temporarily).

### Build from source

```bash
npm install
npm run build      # copies dist/chrome and dist/firefox, validates manifests/assets
npm test           # 105 automated tests
npm run package    # build + creates both zip archives
```

The root `manifest.json` is the Chrome manifest. `manifest.firefox.json` is the Firefox variant. `dist/` contains ready-to-load folders.

---

## Usage

### Popup

- Master ON/OFF switch.
- Current status (active / paused / disabled / ready for YouTube / standby on this page).
- Page-level counts (blocked · replaced · allowed) plus all-time totals.
- Filtering mode selector.
- Quick country pills: tap a neutral country to allow it, an allowed country to remove it; blocked origins open the country manager.
- Pause / Resume and **Open full settings**.

### Dashboard tabs

| Tab | What you can do |
| --- | --- |
| **Dashboard** | Scanned, blocked, replaced, allowed, flagged, current mode, effectiveness gauge, breakdown by origin and language, and a short explanation of the pipeline. |
| **Countries** | Set each country to **Block**, **Neutral** or **Allow**; toggle **Allow other countries**; search the country list. |
| **Filtering** | Choose Strict / Channel / Language mode, adjust the confidence threshold, set unknown and uncertain policies, and edit the language blacklist. |
| **Recommendations** | Toggle automatic replacement, topic matching, replacement badge, and which YouTube surfaces are filtered; set the per-page replacement limit; see API status. |
| **Review queue** | Review uncertain items with evidence, probability and confidence bars; block/trust the channel or dismiss. |
| **API & advanced** | Add/validate/remove a YouTube Data API v3 key, clear caches, reset stats, export/import settings, reset settings, check YouTube host permission, read limitations. |

Settings are stored with `chrome.storage.local` / `browser.storage.local` and persist across browser restarts.

---

## How it works

Every card is turned into a set of **evidence signals**, combined in log-odds space. The result is:

- `indiaProbability` — probability-like score for India-origin content.
- `otherCountryProbability` — `1 - indiaProbability`.
- `confidence` — how much evidence exists overall (0 when there is no evidence).
- `languageConfidence` — best language-detection confidence.
- `channelCountryConfidence` — confidence in the channel's country (API country 0.95, explicit channel self-description 0.75, location hint 0.72).
- `channelIndiaProbability` / `channelConfidence` — channel-only evidence used by **Channel mode**.

### Signals

| Signal | Examples | Max weight |
| --- | --- | --- |
| API channel country | `channels.list` `snippet.country` = `IN` (+3.2) or another country (−3.2) | 3.2 |
| Channel description | “I am an Indian YouTuber based in Mumbai”, multiple India terms, Hinglish, `.in` domain, `+91` | 1.55 (+ links 0.85) |
| Channel name / handle | “India News”, “T-Series”, “Hindi Tech” (language/region terms are medium weight) | 1.15 |
| Channel name script | Devanagari/Indian script in the channel name | 0.75 |
| Video title script | Devanagari, Tamil, Telugu, Bengali, etc. | 1.0 |
| Title terms | India-specific terms, Indian-language media phrasing (“Hindi Song”, “Bangla Song”, “Bollywood”), popular Indian film/song titles and artists, native-script markers, cities | 1.05 |
| Language name | Explicit Indian language names in title/description (Hindi, Bengali, Tamil, …) | 0.85 |
| Video description | India-specific terms, cities, links, `+91` | 1.0 (+ links 0.65) |
| Language | API `defaultAudioLanguage`, script analysis, Hinglish markers | up to ~0.8 |
| Audio track / spoken language | Original audio track (`hi.4` “Hindi original”, even when an English auto-dub track is the default) or auto-caption language | 3.0 (original track) / 2.4 (ASR captions) / 0.55 (manual captions only) |
| Audio track — non-India | English original audio track (or English ASR captions) counts against an India block; other non-India languages count more | −0.45 (English track) / −0.6…−1.2 (other languages) |
| Indian English metadata | `en-IN` audio/caption regional variant | 0.45 |
| Romanized Hindi | Distinctive Hinglish tokens in title and description (separate field-level signals) | 0.75 + 0.6 |
| Tags / topics | API tags and topic categories referencing India/Bollywood/etc. | 0.75 / 0.7 |
| Flag emoji | 🇮🇳 in title | 0.8 |
| Non-India location | “Based in New York”, “London, UK”, etc. in channel description | −0.9 |
| Non-India script / language | Kana, Hangul, Cyrillic, etc. | −0.8 / −0.35 |
| English | Very weak non-India signal only | −0.05 |

Weights are intentionally capped per field and combined. Neutral videos (no India signals) stay unclassified and are allowed by default. A single weak India signal (for example a Hinglish word or an Indian city) is not enough to reach a confident block, but it is routed to the **uncertain** band — hidden by default — rather than being treated as unclassified. Stronger evidence (an Indian-script title, explicit Indian-language media terms, a recognised Indian music label / artist, or multiple independent groups) reaches a full **block**.

### Decision rules (summary)

- **Strict mode**
  - Blocks when `indiaProbability >= threshold`, overall `confidence >= 0.45`, and there is supporting evidence: authoritative API country, channel self-identification, an Indian audio track / spoken-language auto-caption, an Indian script/channel signal, a strong title/language-name signal, or a strong multi-signal combination (2+ groups and sufficient total weight). An Indian original audio track (or its spoken-language auto-captions) blocks on its own with status `blocked-audio-language`, regardless of the title language.
  - Below that, a moderate signal (`indiaProbability >= max(0.35, threshold − 0.25)` with confidence ≥ 0.2) becomes **uncertain** and follows the uncertain policy (hidden by default).
  - Any positive India evidence below the confidence floor (`indiaProbability > 0.5`) also becomes **uncertain** instead of falling through to unclassified/allowed.
  - Unclassified/unknown videos (no India signal) follow the unknown policy.
  - Detected non-India countries are checked against the blocklist/allowlist; “Other countries” controls whether non-listed countries pass.
- **Channel mode**
  - Uses channel-level evidence only. Video language, title script, and title/description keywords are not used to block a channel.
  - Blocks when the channel country is in the blocklist with enough confidence, or the channel-only score is above threshold with channel confidence ≥ 0.45 and either self-identification or two channel-level signal groups.
  - A channel using Hindi in its videos, but with no Indian channel evidence, is not blocked automatically.
- **Language mode**
  - Ignores country lists and channel overrides.
  - Blocks when a language in the blacklist is detected with confidence ≥ 0.55; lower-confidence matches (0.35–0.55) are uncertain; no language detection follows the unknown policy.

The default threshold is **65%**. Lower values filter more aggressively; higher values reduce false positives. The review band is relative to the threshold.

### Unknown vs unclassified vs uncertain

- **Blocked / allowed country** — a specific country was identified.
- **Unknown** — there is no reliable country evidence (or no language in Language mode).
- **Unclassified** — evidence is insufficient to classify at all.
- **Uncertain** — evidence exists but is below the blocking bar or lacks supporting confidence.

Each has a visible policy control. By default, **Uncertain matches (review band)** are **hidden** (`uncertainPolicy: "hide"`), so any detected blocked-country signal removes the video from the feed; choosing “Flag for review” instead keeps the card visible with a **Possible match · Review** badge and adds it to the review queue.

### Detected blocked-country channels

When a video is blocked because its channel was detected as originating from a currently blocked country, the channel's stable keys (channel ID, handle, channel key and normalized channel name) are remembered in `ycf_detected_channels`. Every other video from that channel is then hidden automatically on any page, even if that particular video does not carry enough evidence on its own. Newer `yt-lockup-view-model` cards (watch sidebar, feed, Shorts shelves) render the channel name as plain text without a channel link, so the detector reads it from the metadata row to keep both channel signals and channel memory working. For Mix/playlist lockups the artist row ("… and more Playlist") is used instead of the first track row. Cards that stay unclassified and carry no channel name (Shorts shelves, some compact cards) are refined through YouTube's public oEmbed endpoint for the author name/handle and re-evaluated. The memory is ignored for trusted channels, in Language mode, and for countries that are no longer blocked.

---

## Replacement engine

By default replacement is **off** (`replacementEnabled: false`): blocked cards are hidden (`display: none`) and take no space, so the feed simply closes up with no replacement card. Turn on **Options → Recommendations → Enable automatic replacement** to fill blocked slots instead.

When replacement is enabled, the blocked card is hidden immediately and the extension then tries to fill the same slot:

1. **Local eligible pool** — videos previously seen as allowed are cached (bounded, with a TTL) and reused when they are no longer visible.
2. **YouTube Data API search (optional)** — topic keywords from the original title are searched; each candidate video is enriched with `videos.list` and its channel's self-reported country is checked with `channels.list`.
3. **Topic matching** — candidate titles/descriptions/tags are scored against keywords extracted from the original title (origin terms and boilerplate are removed first). Category queries are used as a fallback.
4. **Filtering** — candidates must not be from a blocked country/channel, must not already be visible or used, and must respect the current mode (Language mode rejects candidates whose known language is blocked).
5. **Verification** — candidates with a known allowed country are ranked first and labelled with the country's flag and name. Unknown-country candidates are only used when the unknown policy allows them and are labelled **“Country not verified”**.
6. **Rendering** — the replacement card uses the existing slot, keeps YouTube's outer card element, shows the thumbnail, title, channel, a **Replaced** pill (optional) and a note with verification status. Clicking navigates normally to `/watch?v=…`. No autoplay is used.
7. **Fallback** — if no replacement can be found, the card stays hidden. In the Shorts player a blocked Short gets a plain unlabelled dark cover and the feed advances to the next Short silently — no extension branding, text or buttons are shown.
8. **No repeats** — a replacement is reserved and then marked used per feed session; it cannot be returned twice. Visible and already-used IDs are excluded from future requests.

**Without an API key:** replacements rely on the cached eligible pool. On a fresh install the pool is empty, so blocked cards are hidden gracefully until eligible videos are discovered/cached. **With an API key:** topic-matched search across allowed countries becomes available, subject to Google's quota and the extension's caching/rate limits (3 network searches per page, 20 searches per 10-minute window, 6-hour search cache).

---

## YouTube Data API v3 (optional)

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create or select a project.
2. Go to **APIs & Services → Library**, search for **YouTube Data API v3**, and enable it.
3. Go to **APIs & Services → Credentials → Create credentials → API key**.
4. Restrict the key to **YouTube Data API v3** (and optionally the extension's ID).
5. Open the extension → **API & advanced**, paste the key, and click **Save & validate key**.

**Quota:** `search.list` costs 100 units per call; the default daily quota is 10,000 units. Metadata calls cost 1 unit each. The extension batches metadata requests, caches results for 7 days, caches search results for 6 hours, limits searches per page and per 10-minute window, and backs off automatically on quota or key errors.

### API limitations you should know

- **Channel country is optional.** YouTube only returns `snippet.country` when the creator has set it. Many channels leave it blank, so the detector relies on channel description, language, script and topic signals as well.
- **Search is not a country oracle.** YouTube search cannot filter by creator country. `regionCode` only influences availability; the extension verifies each candidate channel's self-reported country when available and labels unverified candidates.
- **Language is not nationality.** Hindi, Tamil, Bengali and other languages are spoken by creators outside India, and Indian creators publish in many languages. That is why language alone is never treated as proof.
- **Never put an API key in front-end code or a public repository.** In this extension your key is stored under a separate `ycf_api_key` key in `storage.local`, read only by the background worker, excluded from exports and content scripts, and sent only to `https://www.googleapis.com/youtube/v3`. See [PRIVACY.md](../PRIVACY.md).

---

## Architecture

```text
indout/
├── manifest.json                 # Chrome MV3 manifest (service_worker)
├── manifest.firefox.json         # Firefox MV3 manifest (background scripts)
├── popup/                        # popup.html, popup.css, popup.js
├── options/                      # options.html, options.css, options.js
├── content/
│   ├── content.js                # SPA controller, lifecycle, stats, badge
│   ├── dom-scanner.js            # debounced MutationObserver + outermost card discovery
│   ├── video-detector.js         # resilient YouTube card metadata extraction
│   ├── country-detector.js       # scoring-based country/language classification
│   ├── filtering-engine.js       # strict / channel / language policy decisions
│   ├── replacement-engine.js     # slot replacement, review badges, Shorts overlay
│   └── content.css               # injected styles (scoped .ycf-* classes)
├── background/
│   └── service-worker.js         # settings, stats, review queue, API, caches
├── data/
│   ├── countries.js / .json      # 84 countries + Other, aliases, cities, flags
│   └── language-map.js / .json   # 96 languages, scripts, India affinity
├── utils/
│   ├── storage.js                # settings schema, validation, import/export, storage
│   ├── scoring.js                # log-odds evidence combination + keyword extraction
│   ├── replacement.js            # query building, candidate ranking, country policy
│   ├── audio-meta.js             # watch-page player metadata: audio tracks + caption languages
│   └── logger.js
├── assets/flags/                 # local SVG flags (flag-icons, MIT) + other.svg
├── icons/                        # generated 16/32/48/128 PNGs
├── tests/                        # node:test + jsdom automated tests
├── scripts/                      # build, validation, packaging, data/icons, browser checks
├── docs/screenshots/             # README screenshots
├── dist/                         # built load-unpacked folders and zip archives
├── README.md
├── PRIVACY.md
├── LICENSE
└── package.json
```

### Technical notes

- **Manifest V3**, cross-browser: one source tree, two manifests. Chrome uses `background.service_worker` with `importScripts`; Firefox uses `background.scripts` (event page) and the same service-worker file.
- **No bundler required** for runtime code. Modules are classic scripts attached to a `YCF` namespace, so they work in content scripts, popup, options, Firefox background pages and Node tests. Node-only fallbacks use `module.require` and never run in the browser.
- **Storage:** settings (`ycf_settings`), stats (`ycf_stats`), review queue (`ycf_review_queue`), classification cache (`ycf_classification_cache`), detected blocked-country channels (`ycf_detected_channels`), metadata cache (`ycf_meta_cache`), search cache (`ycf_search_cache`), eligible pool (`ycf_replacement_pool`), API state (`ycf_api_state`), audio-language cache (`ycf_audio_cache`, written via the content script's same-origin probe), API key (`ycf_api_key`, background-only).
- **Performance:** scans are debounced, processed cards are skipped, mutation handling ignores owned nodes, classification results are cached locally (7-day TTL, up to 800 entries), and all caches are bounded (600 videos, 300 channels, 40 searches, 240 pool items, 60 review items); stats are batched.
- **Resilience:** selectors cover classic `ytd-*` renderers and the 2025+ `ytm-shorts-lockup-view-model` / `yt-lockup-view-model` components; card detection deduplicates to the outermost container.
- **No account/auth changes:** the extension never modifies YouTube account data, cookies or login state. It only reads recommendation cards already rendered in the page.

---

## Testing

```bash
npm test
```

105 automated tests across 14 files:

| Test file | Covers |
| --- | --- |
| `tests/scoring.test.js` | evidence combination, keyword extraction, hashing |
| `tests/data.test.js` | country/language data integrity and JSON mirrors |
| `tests/filtering.test.js` | strict/channel/language decisions, thresholds, policies, overrides, regional-language cases, false-positive guard for a US creator talking about India |
| `tests/settings.test.js` | defaults, sanitization, country overlap rules, channel overrides, export/import, secret handling, stats sanitization |
| `tests/replacement.test.js` | query building, candidate ranking, dedupe, allowlist/unknown/language filtering, topic relevance |
| `tests/video-detector.test.js` | URL/page parsing, rich/compact/Shorts cards, 2025 view-model cards, ad skipping (jsdom) |
| `tests/dom-scanner.test.js` | outermost card discovery, MutationObserver discovery, ignoring owned replacement nodes |
| `tests/replacement-engine.test.js` | hide/restore, in-slot replacement, unverified labels, review badge, Shorts overlay (jsdom) |
| `tests/background.test.js` | service worker messages, stats + corrections, review actions, API key lifecycle, metadata caching, replacement search and rate policy (mocked Chrome + mocked API) |
| `tests/content-integration.test.js` | content controller end-to-end in jsdom: filter, replace, disable/restore, re-enable, infinite-scroll insertion, no repeated replacement |
| `tests/shorts-integration.test.js` | 2026 Shorts player DOM: blocked Short cover + automatic forward skip |
| `tests/audio-meta.test.js` | Watch-page player-response parsing (audio tracks, caption-side `defaultAudioTrackIndex`, display-name language fallback, flagless auto-dub, streamed-response end detection), Hindi-audio detection, background audio cache (store/read only, no background fetch) |
| `tests/audio-probe-integration.test.js` | Pending veil, same-origin watch-page probe, streamed early cancel, probe skipping when audio cannot change the decision, cache reuse, retry/reveal on failure, sidebar hiding on direct watch URLs, no per-page lookup cap (jsdom) |
| `tests/oembed-enrichment.test.js` | unclassified cards without a channel are refined via oEmbed and hidden when the author is Indian |

Optional browser checks (require Playwright Chromium: `npx playwright-core install chromium`):

- `node scripts/ui-check.js` — loads `dist/chrome` in Chromium and captures UI screenshots.
- `node scripts/ui-interactions.js` — exercises country/mode/threshold/language/review/export/import/reset/popup interactions.
- `node scripts/e2e-check.js` — loads the extension with a fake YouTube page and verifies filtering, replacement, restore, and dynamic cards against the real background worker.
- `node scripts/real-youtube-check.js` / `scripts/real-watch-check.js` — live YouTube search/watch checks (depend on network and YouTube's current DOM).

Firefox checks performed during development:

```bash
npx web-ext lint --source-dir dist/firefox --output json   # 0 errors, 0 warnings
npx web-ext run --source-dir dist/firefox --firefox "<path-to-firefox>" --no-reload --arg=-headless
# -> Installed dist/firefox as a temporary add-on
```

---

## Troubleshooting

### Nothing is being filtered

1. Open the popup: is the master switch ON and filtering not paused?
2. Check **Standby on this page**: search results, subscriptions, channel pages and other pages are now **filtered by default**; you can disable them under **Recommendations → Where filtering runs**.
3. In **Filtering**, confirm the mode and threshold. Strict mode is conservative on pages without API metadata; lower the threshold or use the review queue.
4. In **Countries**, confirm India (or the country you want blocked) is marked **Block** and not Neutral/Allow.
5. Refresh the YouTube tab after installing or updating the extension.
6. For deeper logs, enable `debugLogging` in settings storage (or check the extension's service worker console); content logs are prefixed `[YCF]`.

### Firefox shows “Access needed” / content script does not run

Firefox MV3 treats host permissions as optional. Click **Grant access** in the popup, or enable “Access your data for youtube.com” under `about:addons` → IndOut → **Permissions**, then reload YouTube. Also confirm Firefox is version 142+.

### Blocked cards are hidden but never replaced

- Without an API key, replacements come only from the local eligible pool. A fresh profile has an empty pool, so cards are hidden until eligible videos are cached. Add an API key for topic search.
- If **Allow other countries** is off and no explicitly allowed country is detected, candidates may be rejected.
- If the unknown policy is **Hide**, unverified-country candidates are rejected.
- The **per-page replacement limit** may have been reached (default 24).
- Check **API & advanced** for a quota/key error; the worker backs off for a while after errors.

### A replacement says “Country not verified”

The candidate's channel did not report a country and the unknown policy allowed it as a fallback. This is intentional honesty — the extension does not claim a country it cannot verify. Set the unknown policy to Hide/review or add an API key to prefer verified channels.

### False positives (allowed videos get blocked)

- Raise the confidence threshold (e.g., 75–85%).
- Switch to **Channel mode** if you only want channel-level blocking.
- Use the review queue: **Trust channel** exempts a channel from country modes.
- Add an API key so channel-country metadata can override title/description guesses.
- Use **Allow** for a country you want to keep.

### False negatives (Indian-origin videos remain)

- Make sure **Recommendations → Inspect audio language** is on (default). It reads the original audio track and spoken-language auto-captions from the video's watch page — no API key required — so English-titled videos with Hindi audio are blocked even when the channel name, title and description look neutral. The probe runs inside the page with your YouTube session, so a large feed does not hit the anonymous rate limit that used to make cards slip through; a failed probe is retried once and then reveals the card rather than leaving a hole. The result is cached for 7 days and the channel is remembered as Indian, so its other videos are hidden immediately. Cards show a loading placeholder until this check finishes, so blocked-language videos are never shown on the homepage or in the sidebar and the page keeps its layout, including after in-app (SPA) navigation without a page reload.
- Lower the threshold or use **Language mode** with the relevant languages blacklisted.
- Add an API key; self-reported channel country is the strongest signal.
- In the review queue, **Block channel** for channels the detector was unsure about; the override applies immediately.
- Add the channel's handle/channel ID to blocked channels (via review) if needed.

### YouTube layout changed and some cards are missed

Card selectors live in `content/video-detector.js` (`CARD_SELECTOR`, title/channel selectors). The extension already supports classic `ytd-*` cards and 2025+ `ytm-shorts-lockup-view-model` / `yt-lockup-view-model`. If YouTube ships a new element, add it to `CARD_SELECTOR` and ensure the title/channel fallbacks still match. The periodic sweep and `MutationObserver` will then pick it up automatically.

### API key errors

- **Invalid key:** enable YouTube Data API v3 in the Google Cloud project; remove website/IP restrictions that block extension requests; re-save the key.
- **Quota exceeded:** wait for the daily quota reset or request more quota. Search calls are cached and rate-limited; metadata calls are batched.
- **Backoff:** after errors the worker pauses API calls for 30–60 minutes. **Clear caches** clears cached metadata/search/pool data and resets API backoff without removing your key; re-validating a key also resets backoff.
- Removing the key keeps local detection and cached metadata working; no further API calls are made.

### Stats look unexpected

Stats count unique cards per page session. Changing settings re-evaluates cards and sends **corrections** so the dashboard reflects the new decisions; replacement counts are deduplicated per card. Use **Reset stats** for a clean baseline. Stats are stored locally only.

### A blocked Short appears covered or is skipped

Blocked Shorts in the player are covered with a plain dark cover and the feed automatically scrolls to the next Short; no extension name, message or button is rendered. If the Shorts feed cannot be advanced (for example the next Short is not loaded yet), the cover stays until the feed moves on.

### Export / import

- Export downloads JSON **without** the API key or derived API flag.
- Import accepts files exported by this extension; malformed or foreign files are rejected with a message. Your current API key is kept.
- Reset settings restores defaults but keeps the API key; remove the key separately under **API & advanced**.

---

## Limitations

- **No method can know a creator's country with certainty** unless the creator reports it. This extension exposes probabilities, confidence, evidence and review tools rather than pretending to be an oracle.
- **YouTube channel country is optional** and self-reported; many channels leave it empty.
- **Language and script are not nationality.** The detector is tuned to avoid blocking creators solely because they use an Indian language; this means some Indian-origin videos will be flagged for review rather than blocked outright.
- **Replacement search is constrained by the API.** Search results are not filtered by creator country; verification depends on each channel's self-reported country.
- **YouTube DOM changes.** Selectors are resilient with fallbacks, but a major redesign may require an update.
- **Shorts player internals** vary by region/experiment; blocked Shorts fall back to a plain dark cover (and a silent skip attempt) when they cannot be replaced in-slot.
- **Firefox temporary add-ons** disappear on restart; permanent installation requires signing.
- **Country list scope.** The bundled list covers 84 countries plus an “Other countries” catch-all. Unlisted countries are treated as Other (or unknown policy if “Other countries” is off).
- **Statistics are local and approximate by design.** They are not telemetry.
- **YouTube only.** IndOut currently targets YouTube surfaces only; Facebook and Instagram are not filtered.

---

## Contributing

Contributions are welcome — bug reports, selector fixes for new YouTube layouts, language/term improvements and documentation updates.

1. Fork the repository and create a branch from `main`.
2. Install dependencies with `npm install`.
3. Make your change, and keep the runtime code bundler-free (classic scripts on the `YCF` namespace, no new build step).
4. Run `npm test` and `npm run build` — all tests must pass and both `dist/chrome` and `dist/firefox` must validate.
5. If you add a detection signal, include tests for both a positive case (blocked) and a false-positive guard (allowed).
6. Open a pull request describing what changed and why.

Please follow the existing code style: two-space indentation, double quotes, semicolons, and no runtime dependencies.

### Release workflow

GitHub Actions runs `npm test`, builds both browser targets, validates the manifests and packages the zips on every push to `main` and pull request (`.github/workflows/ci.yml`).

To publish a release for both browsers:

```bash
# 1. Bump version in package.json, manifest.json, manifest.firefox.json and scripts/package.py
# 2. Commit and push to main
git tag v1.1.4
git push origin v1.1.4
```

Pushing a `v*` tag triggers `.github/workflows/release.yml`, which verifies the tag matches both manifest versions and attaches `indout-chrome-vX.Y.Z.zip` and `indout-firefox-vX.Y.Z.zip` to a GitHub Release. Upload the Chrome zip to the Chrome Web Store and the Firefox zip to addons.mozilla.org (AMO).

---

## Security

IndOut handles no accounts, no passwords and no personal data, but two rules matter:

- **Never commit an API key.** Keys live only in `storage.local` under `ycf_api_key`, are excluded from settings exports and content scripts, and are read only by the background worker. If you believe a key has been exposed, revoke it in the Google Cloud Console and save a new one.
- **Report vulnerabilities privately.** If you find a security or privacy issue, please open a [private security advisory](https://github.com/needyamin/IndOut/security/advisories/new) on GitHub rather than a public issue, and include reproduction steps. You can expect an acknowledgement within a few days.

The extension never modifies YouTube account state, cookies or login sessions, and makes no requests to servers operated by its authors. See [PRIVACY.md](../PRIVACY.md) for the full data-handling policy.

---

## Privacy

See [PRIVACY.md](../PRIVACY.md) or the standalone web page [privacy_policy.html](../privacy_policy.html) for the full policy. Summary:

- All classification, filtering and replacement rendering happens locally in your browser.
- No personal information, browsing history, analytics or telemetry is collected or transmitted.
- Settings, stats, review items and caches live in extension-local storage.
- The only outbound requests are: same-origin requests to YouTube made by the content script (watch-page player metadata for the audio check, and the public oEmbed endpoint for channel names), and optional YouTube Data API v3 requests to Google when you add an API key. Nothing is sent to any server operated by the extension authors.
- The API key is stored separately, read only by the background worker, excluded from exports and content scripts.

---

## Credits

- Country flag SVGs from [flag-icons](https://github.com/lipis/flag-icons) (MIT) — see `assets/flags/LICENSE.flag-icons.txt`.
- Built with Node.js, [jsdom](https://github.com/jsdom/jsdom) and `node:test`; browser checks use [Playwright](https://playwright.dev/).

---

## License

MIT — see [LICENSE](../LICENSE).

YouTube is a trademark of Google LLC; this project is not affiliated with or endorsed by YouTube or Google.
