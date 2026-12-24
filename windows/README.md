# NewTube for Windows

Custom open-source Windows desktop client for YouTube featuring a **Liquid Glass** interface, real-time **WebGL2/GLSL** refraction and continuous **Huygens V-wake** drag ripples, **all 120 exact Android NewTube vector icons**, safe **Google TV-code sign-in**, native HTML5 `1080p` video & Shorts playback, **SponsorBlock**, single-line glass captions, **word-by-word karaoke lyrics**, **Sleep timer**, multi-format local downloads via `yt-dlp`, and an auto-switching **left rail ↔ bottom pill** navigation bar.

## Features
- **Frameless Liquid Glass Shell:** Custom glass title bar, 9 color themes, System Light/Dark, 5 animation styles, Liquid Glassiness slider, and YouTube Identical Look mode.
- **Native Playback:** `1080p` H.264/AAC playback with live SponsorBlock timeline segments, color-changing scrubber dot, rounded glass Skip button, single-line captions, and 60fps karaoke lyrics in Music Mode.
- **Shorts Theater:** Centered 9:16 vertical player with blurred ambient backdrop, scroll-wheel swipe, double-click heart burst, Auto-scroll, and comments drawer.
- **Downloads:** Right-click any video or click **Download** to save Video (`MP4`/`WebM`) or Audio (`MP3`/`M4A`/`Opus`/`WAV`) directly into `Downloads\NewTube\`.
- **Desktop Extras:** Global media keys, Windows SMTC overlay, System Tray background playback, hardware tier auto-scaling, and wide two-pane Settings with Sound Studio.

## Code Signing Policy
Free code signing provided by [SignPath.io](https://signpath.io/), certificate by [SignPath Foundation](https://signpath.org/).

- **License:** MIT (open-source, publicly auditable).
- **Authors & Approvers:** Project maintainer (`@bananamanoficcialchild-sys`).
- **Build & Signing:** All signed Windows releases are built reproducibly on GitHub-hosted `windows-latest` runners directly from this repository via [`.github/workflows/release-windows.yml`](.github/workflows/release-windows.yml).
- **Privacy Policy:** NewTube does not collect, sell, or transmit telemetry or personal analytics to any third party. Optional Google sign-in tokens are stored locally using Windows DPAPI (`safeStorage`). External API calls are made solely to user-requested services (YouTube/InnerTube, SponsorBlock, Return YouTube Dislike, LRCLIB, and GitHub Releases for update checks).

## Local Development
```bash
npm install
npm run build:renderer
npm start
```
