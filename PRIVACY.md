# Privacy Policy — IndOut

**Effective date:** December 30, 2026

IndOut (“the extension”, “we”, “us”) is a local browser extension for Chrome and Firefox. This policy explains what data the extension processes, where it is stored, and what (if anything) leaves your browser.

## Short version

- **No accounts, no analytics, no telemetry, no advertising, no tracking.**
- **No personal information or browsing history is collected or transmitted.**
- Classification and filtering run **locally in your browser**.
- Outbound network requests are limited to YouTube itself and are made from your browser with your own session: the content script reads watch-page player metadata for the audio-language check (and cancels the download once the player response is complete), calls YouTube's public oEmbed endpoint for channel names on cards that lack one, and — only if you add a key — the background worker calls the optional YouTube Data API v3. Nothing is sent to any server operated by the extension authors.
- Settings, statistics, review items and caches are stored in **extension-local storage** on your device.

## What the extension processes

On `youtube.com` pages where the extension is active, content scripts read information already rendered in the page for recommendation cards, such as:

- video IDs, titles, channel names, channel links/handles, and visible description snippets;
- page type (homepage, watch page, Shorts, search results, subscriptions);
- card layout and element state needed to hide or replace a card;
- when **Inspect audio language** is enabled (default on), the same-origin watch-page player metadata (audio track names/languages, auto-caption languages) for videos that still look allowed, and YouTube's public oEmbed endpoint to obtain an author name for cards that show no channel name.

This information is used to classify the likely origin of a recommendation, decide whether to allow, hide, replace, or flag it for review, and to build a replacement card. The watch-page response is read as a stream and cancelled as soon as the player metadata is complete; it is never uploaded anywhere.

The extension does **not** access or modify your YouTube account data, cookies, login state, passwords, payment information, or private messages. It does not read pages outside `youtube.com` (except that the optional background worker calls `www.googleapis.com` when you configure an API key).

## What is stored locally

Using the browser's `storage.local` API, the extension stores on your device:

| Storage key | Purpose |
| --- | --- |
| `ycf_settings` | Your settings: modes, country lists, language blacklist, policies, toggles, thresholds, and an `apiConfigured` flag (not the key itself). |
| `ycf_stats` | Local counters: scanned, allowed, blocked, replaced, uncertain, unknown, and breakdown counts by country/language. |
| `ycf_review_queue` | Up to 60 uncertain items (title, channel, thumbnail URL, scores, reason, evidence) awaiting your review. |
| `ycf_classification_cache` | Up to 800 recent local classification results (scores and evidence, 7-day TTL) to avoid re-processing the same videos. |
| `ycf_audio_cache` | Up to 800 parsed audio-language results (7-day TTL) from same-origin watch-page reads, so each video is probed only once. |
| `ycf_detected_channels` | Channels identified as belonging to a blocked country, so their other videos can be hidden automatically. |
| `ycf_meta_cache` | Up to 600 video and 300 channel metadata entries from the optional YouTube Data API (7-day TTL). |
| `ycf_search_cache` | Up to 40 replacement search result sets (6-hour TTL). |
| `ycf_replacement_pool` | Up to 240 eligible replacement candidates previously discovered. |
| `ycf_api_state` | API backoff and rate-limit counters. |
| `ycf_api_key` | Your optional YouTube Data API v3 key. Stored separately and read only by the background worker. |

You can clear caches, reset statistics, reset settings, and remove the API key from **API & advanced**. Removing the extension or clearing the browser's extension data removes all stored data.

## Optional YouTube Data API v3

If you add a YouTube Data API v3 key in **API & advanced**, the extension's background worker sends requests directly to Google at `https://www.googleapis.com/youtube/v3` to:

- validate the key;
- fetch public video and channel metadata (including the channel's self-reported country when available);
- search for public videos using topic keywords to find replacement candidates.

These requests include the search query/keywords derived from a blocked video's title, video/channel IDs, and your API key. They are subject to Google's Privacy Policy and YouTube API Services Terms. The extension does not operate a proxy or send these requests to any server controlled by the extension's authors. No API requests are made if you do not add a key.

## API key handling

- The key is stored under a separate `ycf_api_key` storage key and is read only by the background worker.
- It is not included in content scripts, the popup, exported settings files, or the page's JavaScript context.
- It is excluded from import files; importing settings never overwrites or injects a key.
- It is never hard-coded in source code or public repositories.
- It is transmitted only to Google's YouTube Data API endpoint as the `key` parameter.
- You can remove it at any time with **Remove key**.

## Permissions

| Permission | Why it is needed |
| --- | --- |
| `storage` | Save settings, statistics, review items, caches and the optional API key locally. |
| Host access to `https://www.youtube.com/*` (and `https://youtube.com/*`) | Read and filter recommendation cards on YouTube and inject the replacement styles. |
| Host access to `https://www.googleapis.com/*` | Optional YouTube Data API calls, only when you configure a key. |

The extension does not request `tabs`, `history`, `cookies`, `webRequest`, `downloads`, or access to all websites. In Firefox MV3, host permissions are optional and may need to be granted by you (the popup provides a **Grant access** button).

## Data sharing and third parties

- **We do not sell, rent, share, or transfer your data.** There is no server backend and no analytics provider.
- No data is shared with third parties except the optional requests to Google's YouTube Data API described above, initiated by you configuring a key.
- Country flag images are bundled locally; the extension does not request remote images or fonts from third parties. Replacement thumbnails are loaded from `i.ytimg.com`, YouTube's normal image host, just like YouTube's own thumbnails.

## Children's privacy

The extension is a general-purpose content-filtering tool and is not directed at children. It does not knowingly collect personal information from anyone.

## Changes to this policy

If this policy changes, the updated version will be included with the extension and the effective date above will be revised.

## Contact

This is a self-contained, local browser extension with no server operator. For questions about the code or data handling, open an issue in the project repository where you obtained it.
