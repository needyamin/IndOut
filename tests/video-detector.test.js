const test = require("node:test");
const assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");
const VideoDetector = require("../content/video-detector.js");

function cardFrom(html) {
  const dom = new JSDOM("<!doctype html><body>" + html + "</body>");
  return dom.window.document.querySelector("[data-card]");
}

test("URL and page helpers parse YouTube URLs reliably", () => {
  assert.equal(VideoDetector.detectPageTypeFromPath("/"), "home");
  assert.equal(VideoDetector.detectPageTypeFromPath("/watch"), "watch");
  assert.equal(VideoDetector.detectPageTypeFromPath("/shorts/abc"), "shorts");
  assert.equal(VideoDetector.detectPageTypeFromPath("/results"), "search");
  assert.equal(VideoDetector.detectPageTypeFromPath("/feed/subscriptions"), "subscriptions");
  assert.equal(VideoDetector.detectPageTypeFromPath("/@handle"), "other");
  assert.equal(VideoDetector.parseVideoIdFromUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10"), "dQw4w9WgXcQ");
  assert.equal(VideoDetector.parseVideoIdFromUrl("/watch?v=abc123def45&list=PL123"), "abc123def45");
  assert.equal(VideoDetector.parseVideoIdFromUrl("/shorts/abcdefghijk"), "abcdefghijk");
  assert.equal(VideoDetector.parseVideoIdFromUrl("https://youtu.be/abcdefghijk"), "abcdefghijk");
  assert.equal(VideoDetector.parseVideoIdFromUrl("/playlist?list=PL123"), null);
});

test("channel href extraction supports channel IDs, handles and custom URLs", () => {
  assert.deepEqual(VideoDetector.extractChannelInfoFromHref("/channel/UC1234567890abcdef"), {
    channelId: "UC1234567890abcdef", channelHandle: "", channelKey: "UC1234567890abcdef"
  });
  assert.deepEqual(VideoDetector.extractChannelInfoFromHref("/@MrBeast"), {
    channelId: "", channelHandle: "@MrBeast", channelKey: "mrbeast"
  });
  assert.deepEqual(VideoDetector.extractChannelInfoFromHref("/user/SomeUser"), {
    channelId: "", channelHandle: "@SomeUser", channelKey: "user:someuser"
  });
  assert.equal(VideoDetector.extractChannelInfoFromHref("").channelKey, "");
});

test("extractCard reads a rich grid video card", () => {
  const card = cardFrom(`
    <ytd-rich-item-renderer data-card>
      <div id="content">
        <ytd-rich-grid-media>
          <div id="dismissible">
            <ytd-thumbnail>
              <a id="thumbnail" href="/watch?v=dQw4w9WgXcQ"><img src="thumb.jpg" alt=""></a>
            </ytd-thumbnail>
            <div id="details">
              <a id="video-title-link" href="/watch?v=dQw4w9WgXcQ" title="Best Laptop Review 2026">
                <yt-formatted-string id="video-title">Best Laptop Review 2026</yt-formatted-string>
              </a>
              <ytd-video-meta-block>
                <div id="metadata">
                  <ytd-channel-name><div id="text-container"><yt-formatted-string id="text"><a href="/@TechDaily">Tech Daily</a></yt-formatted-string></div></ytd-channel-name>
                </div>
              </ytd-video-meta-block>
            </div>
          </div>
        </ytd-rich-grid-media>
      </div>
    </ytd-rich-item-renderer>
  `);
  const meta = VideoDetector.extractCard(card, "home");
  assert.equal(meta.videoId, "dQw4w9WgXcQ");
  assert.equal(meta.title, "Best Laptop Review 2026");
  assert.equal(meta.channelName, "Tech Daily");
  assert.equal(meta.channelHandle, "@TechDaily");
  assert.equal(meta.channelKey, "techdaily");
  assert.equal(meta.layout, "grid");
  assert.equal(meta.isShort, false);
  assert.equal(meta.pageType, "home");
});

test("extractCard reads a compact sidebar card", () => {
  const card = cardFrom(`
    <ytd-compact-video-renderer data-card>
      <a id="thumbnail" href="/watch?v=abc123def45">
        <ytd-thumbnail-overlay-time-status-renderer id="time-status"><span>12:34</span></ytd-thumbnail-overlay-time-status-renderer>
      </a>
      <div id="meta">
        <h3><a id="video-title" href="/watch?v=abc123def45">Compact Sidebar Video</a></h3>
        <ytd-channel-name><a href="/@compact">Compact Channel</a></ytd-channel-name>
      </div>
    </ytd-compact-video-renderer>
  `);
  const meta = VideoDetector.extractCard(card, "watch");
  assert.equal(meta.videoId, "abc123def45");
  assert.equal(meta.title, "Compact Sidebar Video");
  assert.equal(meta.channelName, "Compact Channel");
  assert.equal(meta.channelHandle, "@compact");
  assert.equal(meta.layout, "compact");
  assert.equal(meta.pageType, "watch");
});

test("extractCard reads a Shorts card", () => {
  const card = cardFrom(`
    <ytd-reel-item-renderer data-card>
      <a href="/shorts/abcdefghijk"><img src="short.jpg" alt=""></a>
      <h3><a href="/shorts/abcdefghijk">Quick Kitchen Hack</a></h3>
      <ytd-channel-name><a href="/channel/UC1234567890abcdef">Short Creator</a></ytd-channel-name>
    </ytd-reel-item-renderer>
  `);
  const meta = VideoDetector.extractCard(card, "home");
  assert.equal(meta.videoId, "abcdefghijk");
  assert.equal(meta.title, "Quick Kitchen Hack");
  assert.equal(meta.channelId, "UC1234567890abcdef");
  assert.equal(meta.channelName, "Short Creator");
  assert.equal(meta.isShort, true);
  assert.equal(meta.layout, "shortGrid");
});

test("extractCard skips ad cards and non-video cards", () => {
  const ad = cardFrom(`
    <ytd-rich-item-renderer data-card>
      <ytd-ad-slot-renderer><a href="/watch?v=dQw4w9WgXcQ">Ad video</a></ytd-ad-slot-renderer>
    </ytd-rich-item-renderer>
  `);
  assert.equal(VideoDetector.extractCard(ad, "home"), null);

  const sponsored = cardFrom(`
    <ytd-rich-item-renderer data-card>
      <span id="badge">Sponsored</span>
      <a id="thumbnail" href="/watch?v=dQw4w9WgXcQ">Ad</a>
      <span id="video-title">Sponsored video</span>
    </ytd-rich-item-renderer>
  `);
  assert.equal(VideoDetector.extractCard(sponsored, "home"), null);

  const playlist = cardFrom(`<ytd-rich-item-renderer data-card><a href="/playlist?list=PL123">Playlist</a></ytd-rich-item-renderer>`);
  assert.equal(VideoDetector.extractCard(playlist, "home"), null);
});

test("extractCard reads title from the title attribute when text is missing", () => {
  const card = cardFrom(`
    <ytd-rich-item-renderer data-card>
      <a id="thumbnail" href="/watch?v=abc123def45" title="Fallback Title"></a>
      <ytd-channel-name><a href="/@fallback">Fallback Channel</a></ytd-channel-name>
    </ytd-rich-item-renderer>
  `);
  const meta = VideoDetector.extractCard(card, "home");
  assert.equal(meta.videoId, "abc123def45");
  assert.equal(meta.title, "Fallback Title");
  assert.equal(meta.channelName, "Fallback Channel");
});

test("extractCard supports the 2025 view-model Shorts lockup", () => {
  const card = cardFrom(`
    <ytm-shorts-lockup-view-model data-card>
      <a href="/shorts/2j1e4vOYSlA" class="reel-item-endpoint"><div class="thumb"></div></a>
      <div class="metadata">
        <h3><a href="/shorts/2j1e4vOYSlA" title="Unboxing The Microsoft Surface Laptop Ultra"><span>Unboxing The Microsoft Surface Laptop Ultra</span></a></h3>
        <div class="subhead">1.2M views</div>
      </div>
    </ytm-shorts-lockup-view-model>
  `);
  const meta = VideoDetector.extractCard(card, "search");
  assert.equal(meta.videoId, "2j1e4vOYSlA");
  assert.equal(meta.title, "Unboxing The Microsoft Surface Laptop Ultra");
  assert.equal(meta.isShort, true);
  assert.equal(meta.layout, "shortGrid");
  assert.equal(meta.pageType, "search");
});

test("extractCard supports a generic yt-lockup-view-model card", () => {
  const card = cardFrom(`
    <yt-lockup-view-model data-card>
      <a href="/watch?v=lockup12345" title="Lockup Card Title"><img src="x.jpg" alt=""></a>
      <h3><a href="/watch?v=lockup12345">Lockup Card Title</a></h3>
      <a href="/@lockupchannel">Lockup Channel</a>
    </yt-lockup-view-model>
  `);
  const meta = VideoDetector.extractCard(card, "home");
  assert.equal(meta.videoId, "lockup12345");
  assert.equal(meta.title, "Lockup Card Title");
  assert.equal(meta.channelName, "Lockup Channel");
  assert.equal(meta.channelHandle, "@lockupchannel");
  assert.equal(meta.layout, "grid");
});

test("extractCard reads the channel name from 2025 lockup metadata rows without a channel link", () => {
  const card = cardFrom(`
    <yt-lockup-view-model data-card>
      <a class="ytLockupViewModelContentImage" href="/watch?v=jhuEYqXFJfo"><img src="x.jpg" alt=""></a>
      <yt-lockup-metadata-view-model>
        <h3><a class="ytLockupMetadataViewModelTitle" href="/watch?v=jhuEYqXFJfo">Malang Title Track - 8K Video Song</a></h3>
        <yt-content-metadata-view-model>
          <div class="ytContentMetadataViewModelMetadataRow"><span>T-Series</span></div>
          <div class="ytContentMetadataViewModelMetadataRow"><span>7.9M</span><span>2w ago</span></div>
        </yt-content-metadata-view-model>
      </yt-lockup-metadata-view-model>
    </yt-lockup-view-model>
  `);
  const meta = VideoDetector.extractCard(card, "watch");
  assert.equal(meta.videoId, "jhuEYqXFJfo");
  assert.equal(meta.title, "Malang Title Track - 8K Video Song");
  assert.equal(meta.channelName, "T-Series");
  assert.equal(meta.channelKey, "name:t-series");
  assert.equal(meta.channelId, "");
});

test("extractCard skips stats rows and still finds the lockup channel name", () => {
  const card = cardFrom(`
    <yt-lockup-view-model data-card>
      <a href="/watch?v=stats123456"><img src="x.jpg" alt=""></a>
      <h3><a href="/watch?v=stats123456">Lockup Video</a></h3>
      <div class="ytContentMetadataViewModelMetadataRow"><span>1.9M views</span><span>2w ago</span></div>
      <div class="ytContentMetadataViewModelMetadataRow"><span>KHUSHMIT BHATT MUSIC</span></div>
    </yt-lockup-view-model>
  `);
  const meta = VideoDetector.extractCard(card, "watch");
  assert.equal(meta.channelName, "KHUSHMIT BHATT MUSIC");
  assert.equal(meta.channelKey, "name:khushmit bhatt music");
});

test("channel name keys strip emoji noise so the same channel keeps one memory key", () => {
  assert.equal(VideoDetector.normalizeChannelNameKey("KHUSHMIT BHATT MUSIC 🎶🎹"), "khushmit bhatt music");
  assert.equal(VideoDetector.normalizeChannelNameKey("T-Series"), "t-series");
  assert.equal(VideoDetector.normalizeChannelNameKey("@Sony Music India"), "sony music india");
});

test("extractCard reads the 2026 Shorts player view-model header", () => {
  const card = cardFrom(`
    <ytd-reel-video-renderer data-card is-active>
      <div id="short-video-container"><video></video></div>
      <yt-shorts-video-title-view-model>
        <h1 aria-label="স্কুলের ঘণ্টা রোজ ৫ মিনিট দেরিতে বাজত #shorts"><span>স্কুলের ঘণ্টা রোজ ৫ মিনিট দেরিতে বাজত #shorts</span></h1>
      </yt-shorts-video-title-view-model>
      <yt-reel-channel-bar-view-model>
        <span class="ytReelChannelBarViewModelChannelName"><a href="/@aaahmedfarid/shorts">@aaahmedfarid</a></span>
      </yt-reel-channel-bar-view-model>
    </ytd-reel-video-renderer>
  `);
  const previousLocation = global.location;
  global.location = { href: "https://www.youtube.com/shorts/abcdefghijk" };
  try {
    const meta = VideoDetector.extractCard(card, "shorts");
    assert.equal(meta.videoId, "abcdefghijk");
    assert.equal(meta.title, "স্কুলের ঘণ্টা রোজ ৫ মিনিট দেরিতে বাজত #shorts");
    assert.equal(meta.channelHandle, "@aaahmedfarid");
    assert.equal(meta.channelName, "@aaahmedfarid");
    assert.equal(meta.isShort, true);
    assert.equal(meta.layout, "shortPlayer");
  } finally {
    if (previousLocation === undefined) delete global.location;
    else global.location = previousLocation;
  }
});

test("extractCard reads a watch-page playlist panel item", () => {
  const card = cardFrom(`
    <ytd-playlist-panel-video-renderer data-card>
      <a id="thumbnail" href="/watch?v=plpanel1234&list=RDabc"><img src="x.jpg" alt=""></a>
      <a id="video-title" href="/watch?v=plpanel1234&list=RDabc">KK | Dil Ibaadat Kar Raha Hai (Lyrical Video)</a>
      <ytd-channel-name><a href="/@sonymusicindia">Sony Music India</a></ytd-channel-name>
    </ytd-playlist-panel-video-renderer>
  `);
  const meta = VideoDetector.extractCard(card, "watch");
  assert.equal(meta.videoId, "plpanel1234");
  assert.equal(meta.title, "KK | Dil Ibaadat Kar Raha Hai (Lyrical Video)");
  assert.equal(meta.channelName, "Sony Music India");
  assert.equal(meta.channelHandle, "@sonymusicindia");
  assert.equal(meta.isShort, false);
  assert.equal(meta.layout, "compact");
});

test("extractCard reads a mix / radio card", () => {
  const card = cardFrom(`
    <ytd-compact-radio-renderer data-card>
      <a id="thumbnail" href="/watch?v=mixradio123&list=RDmix"><img src="x.jpg" alt=""></a>
      <h3><a id="video-title" href="/watch?v=mixradio123&list=RDmix">Bollywood Mix</a></h3>
      <ytd-channel-name><a href="/@tseries">T-Series</a></ytd-channel-name>
    </ytd-compact-radio-renderer>
  `);
  const meta = VideoDetector.extractCard(card, "watch");
  assert.equal(meta.videoId, "mixradio123");
  assert.equal(meta.title, "Bollywood Mix");
  assert.equal(meta.channelName, "T-Series");
  assert.equal(meta.layout, "compact");
});
