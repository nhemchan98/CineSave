<div align="center">
  <img src="public/logo.png" alt="Film Download" width="96" height="96" />
  <h1>Film Download</h1>
  <p>A fast Windows desktop app to browse, watch, and download movies, TV series, documentaries, and anime — built with Tauri v2, React 19, TypeScript, and Rust.</p>
  <p>
    <a href="https://github.com/nhemchan98/FilmDownload/releases/latest"><strong>Download Latest Release (Windows x64)</strong></a>
  </p>
</div>

---

## Features

- **TMDB Catalog & Discovery** — Browse Trending, Movies, TV Series, Documentaries, Documentary Series, Anime, Top Rated, Coming Soon, and 18 genres with multi-region filters (`EN`, `KO`, `JA`, `ZH`, `TH`, `KM`).
- **Hero Carousel with Title Logos** — Full-bleed featured backdrop carousel with TMDB transparent title logos (automatic text fallback) and instant reload caching (`fd_home_cache`).
- **Web & Direct Video Player** — Fast Web Player embed by default, plus a custom Direct / Downloaded `<video>` player with seek/buffer bar, playback speed (`1x`–`2x`), subtitles, Picture-in-Picture, Fullscreen, and **`Fit / Fill / Zoom`** scaling to crop black borders.
- **Unified Downloads Manager** — Active download queue with live speed (`MB/s`), ETA, configurable concurrency (`1–3`), Cancel / Cancel All, Retry / Retry All, toast notifications, and automatic series subfolders.
- **Downloaded Files Management** — Filter (`All / Movies / Series`), Sort (`Largest / Smallest / A–Z`), Refresh, Show in Explorer, two-click Delete confirmation, and watched progress bars.
- **Universal Watch Link Paste** — Paste links containing `/movie/{id}`, `/tv/{id}`, or `1tube.org/watch/...` (including `vidy.st`, `themoviedb.org`, `meowtv.ru`, and `movy.sx`) directly into the search bar to open the title inside the app.
- **Continue Watching, Watchlist & Recommendations** — Stored locally on your device (`localStorage`), with **Export / Import Backup (`.json`)**.
- **Bilingual UI (i18n)** — Switch instantaneously between **English** and **ខ្មែរ (Khmer)** in `Settings → Appearance`.
- **Customizable Appearance & Windowing** — 4 accent themes (`Crimson`, `Ocean`, `Emerald`, `Amber`), poster card density (`Compact`, `Standard`, `Large`), floating bottom pill dock (`Icons` / `Labels`), Hero Auto-Play toggle, and native Windows 11 dark titlebar with Snap Layouts.
- **Optional Discord Rich Presence** — Pure-Rust Windows named pipe IPC client (`Settings → Discord`); works with your own free Discord Application Client ID from the Discord Developer Portal.
- **Remote Config & Auto-Updates** — Reads endpoint configuration from [`sources.json`](sources.json) with caching and local fallback, and checks GitHub Releases for app updates.

## Keyboard Shortcuts

Press `?` anywhere inside the app (outside text inputs) to view shortcuts:

| Key | Action |
| --- | --- |
| `/` | Focus search bar |
| `Ctrl + K` | Quick search / paste link |
| `Space` / `K` | Play / Pause video |
| `F` | Toggle fullscreen (Direct player) |
| `M` | Mute / Unmute audio |
| `←` / `→` | Seek backward / forward 10s |
| `Esc` | Close modal, menu, or player |
| `?` | Show keyboard shortcuts |

## Tech Stack

- **Desktop Shell**: [Tauri v2](https://v2.tauri.app/) (Rust)
- **Frontend**: React 19, TypeScript, Vite, Lucide Icons, `hls.js`
- **Media Helper**: Node.js (`scraper/index.mjs`), `playwright-core`, and bundled `ffmpeg.exe`
- **CI / Releases**: GitHub Actions (`.github/workflows/release.yml`)

## Project Structure

```text
Film Download/
├── public/logo.png              # App icon & branding
├── scraper/                     # Node.js catalog, proxy & extractor CLI
│   └── index.mjs
├── sources.json                 # Remote endpoint configuration
├── src/
│   ├── App.tsx                  # Main shell, routing, Downloads & shortcuts
│   ├── App.css                  # Themes, layout, responsive styles
│   ├── i18n.ts                  # English / Khmer UI translations
│   ├── types.ts                 # Shared TypeScript interfaces
│   └── components/
│       ├── DetailModal.tsx
│       ├── HeroCarousel.tsx
│       ├── SettingsModal.tsx
│       └── VideoPlayer.tsx
└── src-tauri/
    ├── src/
    │   ├── discord.rs           # Optional Windows Discord IPC Rich Presence
    │   ├── lib.rs               # Tauri commands & background process manager
    │   └── main.rs
    └── tauri.conf.json
```

## Local Development

### Prerequisites

- **Node.js** 20+ (22 recommended)
- **Rust** toolchain (`stable`) + Windows MSVC Build Tools
- **WebView2 Runtime** (pre-installed on Windows 11)
- Bundled binaries placed under `src-tauri/bin/`: `node.exe` and `ffmpeg.exe`

### Run in Development

```powershell
npm install
npm --prefix scraper install
npm run tauri dev
```

### Verify Build

```powershell
node --check scraper/index.mjs
npm run build
cargo check --manifest-path src-tauri/Cargo.toml
```

## Release Workflow

Push a version tag matching `v*` after updating the version in `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, and `src-tauri/Cargo.lock`:

```powershell
git tag v0.1.9
git push origin main --tags
```

GitHub Actions builds the signed Windows NSIS installer (`Film.Download_<version>_x64-setup.exe`) and updater manifest (`latest.json`) automatically.
