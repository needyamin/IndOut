<p align="center">
  <img src="icons/icon128.png" width="80" alt="IndOut">
</p>

<h1 align="center">IndOut</h1>

<p align="center">
  <strong>Filter YouTube recommendations by creator country and spoken language.</strong>
</p>

<p align="center">
  <a href="manifest.json"><img src="https://img.shields.io/badge/version-1.1.4-blue?style=flat-square" alt="Version"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green?style=flat-square" alt="License"></a>
  <img src="https://img.shields.io/badge/manifest-v3-orange?style=flat-square" alt="Manifest V3">
  <img src="https://img.shields.io/badge/tests-105%20passing-brightgreen?style=flat-square" alt="Tests">
  <img src="https://img.shields.io/badge/Chrome%20%7C%20Firefox-blue?style=flat-square" alt="Browsers">
</p>

---

## About IndOut

IndOut (formerly YouTube Country Filter) is a local Manifest V3 extension for Chrome and Firefox. It hides YouTube recommendations from blocked countries and languages — including English-titled videos with Hindi audio — and can optionally replace blocked slots with allowed-country videos.

Classification runs entirely in your browser. No accounts, analytics, telemetry, or third-party servers.

![Dashboard](docs/screenshots/dashboard.png)

| Popup | Filtering | Review queue |
| --- | --- | --- |
| ![Popup](docs/screenshots/popup.png) | ![Filtering](docs/screenshots/filtering.png) | ![Review queue](docs/screenshots/review.png) |

---

## Features

- **Audio-language inspection** — reads the original audio track and auto-captions from same-origin watch-page metadata; catches Hindi audio behind an English auto-dub.
- **Country & language rules** — Strict, Channel, and Language modes with adjustable confidence threshold and per-country Block / Neutral / Allow controls.
- **No flash of blocked content** — cards show a loading placeholder until verified, then appear or disappear cleanly.
- **Optional replacement** — fills blocked slots with allowed-country videos; off by default.
- **Everywhere on YouTube** — homepage, sidebar, Shorts, search, subscriptions, and channel pages; direct video URLs keep playing normally.
- **Local-first** — settings, stats and caches stay in extension-local storage; optional YouTube Data API v3 key is user-supplied.

---

## Installation

1. Download `dist/indout-chrome-v1.1.4.zip` (Chrome) or `dist/indout-firefox-v1.1.4.zip` (Firefox), or use `dist/chrome` / `dist/firefox`.
2. Chrome: `chrome://extensions` → **Developer mode** → **Load unpacked** → `dist/chrome`.
   Firefox: `about:debugging#/runtime/this-firefox` → **Load Temporary Add-on…** → `dist/firefox/manifest.json`.
3. Open or refresh `https://www.youtube.com/`.

Requires Chrome 110+ or Firefox 142+.

---

## Documentation

- [Full guide, signals, troubleshooting & limitations](docs/DOCUMENTATION.md)
- [Privacy policy (web)](https://needyamin.github.io/IndOut/privacy_policy.html) · [PRIVACY.md](PRIVACY.md)
- [Chrome & Firefox packages](dist/)

---

## Testing

```bash
npm test          # 105 tests
npm run package   # build both targets + create zips
```

---

## Contributing

Fork, branch from `main`, keep the code bundler-free, run `npm test` and `npm run package`, then open a pull request.

Releases: bump the version in `package.json`, `manifest.json`, `manifest.firefox.json` and `scripts/package.py`, then push a `v*` tag — GitHub Actions builds and publishes Chrome and Firefox zips.

---

## Security

Never commit an API key. Report security issues via a [private security advisory](https://github.com/needyamin/IndOut/security/advisories/new).

---

## License

MIT — see [LICENSE](LICENSE). Not affiliated with or endorsed by YouTube or Google.
