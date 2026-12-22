**English** | [简体中文](./README.zh-CN.md)

# Higgsfield Studio for Antigravity

A standalone visual **MCP App workbench** for **Higgsfield** inside **Antigravity** — reusing your signed-in official `higgsfield_mcp` session with **zero API key**, **adaptive host/system theme**, and a built-in **English / 简体中文** toggle.

---

## Core Features

### 1. Multi-Modal Creation
- **Image, Video, Motion & 3D**: Dynamically syncs the latest model catalog and parameter schemas from `models_explore` — no hardcoded model list to maintain.
- **Dedicated Video Composer**: Text-to-video, video editing, start/end frames, and built-in **Viral / Genjutsu / Isekai** effect browsing.
- **Dedicated Audio Studio**: Multilingual TTS (`Seed Audio 1.5`, `Qwen 3.0`, `ElevenLabs v4`, `Music v2.5`), voice change, multi-language dubbing, Mirelo SFX generation, Epidemic Sound library search/preview/download, and an **84-bar interactive waveform track list**.
- **Official Workbench Launchers**: One-click access to Canvas, Editing Room, Marketing Studio, Soul Train Wizard, Characters, and Plans.

### 2. Zero API Key & Billing Safety
- **Zero-Key Auth Reuse**: Runs directly on top of your existing official Higgsfield MCP OAuth login — no separate API key or re-login required.
- **First-Open Auto-Sync**: Automatically syncs balance, models, voices, and cloud history on first launch, and shows a clear dismissible setup banner if the official plugin is not signed in yet.
- **Instant Cost Quoting & Guards**: Quotes update automatically as you switch models or parameters (`estimate_*_cost`), preserves `Unlimited` / `Free Gens` switches (never silently falls back to paid credits), and lets you **cancel jobs for 0 credits before cloud submission**.

### 3. Desktop-Grade Experience
- **Adaptive Theme**: Automatically follows your **Antigravity host & OS light/dark theme**, with manual override for Dark or Light mode in the top bar.
- **Bilingual UI (`EN / 中文`)**: Auto-detects system language on first run, with a one-click top-bar language switch persisted locally.
- **Native Media Workflow**: Windows/macOS native file & folder pickers, 3-step silent reference upload (`media_upload → HTTP PUT → media_confirm`), cloud + local dual saving (defaults to `~/Higgsfield`), **instant video first-frame poster thumbnails**, in-app lightbox preview, and OS player launch.

### 4. Lightweight Single-Package Distribution
- Single-file frontend (`vite-plugin-singlefile`) + single-file MCP server (`esbuild`).
- Release zip is **< 400 KB**, **zero `node_modules`**, and requires **no `npm install`**.

---

## 2-Step Quick Start

### Prerequisites
1. **Antigravity** desktop client installed (with local `agy` CLI available).
2. Official **Higgsfield** plugin installed and signed in via **Antigravity Plugins Manager**.
3. *(Optional)* **`ffmpeg`** available on `PATH` — enables instant local first-frame poster thumbnails for gallery videos (gracefully falls back to standard video loading if not installed).

### Install
1. Download **`higgsfield-studio-v1.0.0.zip`** from **Releases** (zero dependencies, no `npm install`).
2. Extract the `higgsfield-studio` folder into:
   - Windows / macOS: `~/.gemini/config/plugins/higgsfield-studio`
3. Restart or refresh Antigravity and open **`Higgsfield Studio`** (`+` → `Higgsfield Studio` in the chat side pane, or from the left sidebar). Your account balance, latest models, voices, and history sync automatically on first open.

> **Optional environment variable**: Set `HIGGSFIELD_STUDIO_BRIDGE_MODEL` if you want to pin a specific model for the background bridge. By default it uses your local Antigravity default model with `--effort low`.

---

## Architecture

![Higgsfield Studio — Zero API Key Headless Bridge Architecture](./docs/arch_dual_mcp.jpg)

| Layer | Stack | Responsibility |
| :--- | :--- | :--- |
| **Studio UI** | React 19 + TypeScript + Vite (`vite-plugin-singlefile`) | Single-file adaptive-theme workbench (`EN / 中文`, `ui://higgsfield-studio/app.html`) |
| **Local MCP Server** | Node.js `stdio` (`@modelcontextprotocol/sdk`, 26 tools) | Local `state.json` persistence, native OS dialogs, auto-download, job queue |
| **Local Media Proxy** | Node.js HTTP (`127.0.0.1`, Token Auth + HTTP Range) | Smooth video/audio seeking, disk cache, and `ffmpeg` first-frame poster cache |
| **Headless AgyBridge** | Dual `agy` CLI (`stream-json`, `--effort low`) | Quiet background bridge to official `higgsfield_mcp` (zero chat noise, pre-cloud cancel) |

---

## Build from Source

```bash
# 1. Install dependencies
npm install

# 2. Type-check and build the single-file UI (dist/index.html)
npm run typecheck
npm run build:ui

# 3. Package the zero-dependency release zip (release-dist/higgsfield-studio-v1.0.0.zip)
node scripts/build-release.mjs
```

---

## Disclaimer

This is an **unofficial community plugin**, not affiliated with or endorsed by **Higgsfield.ai**. All cloud model execution, billing, and account quotas are handled directly by your authenticated official Higgsfield MCP server.

`assets/logo.png` and `web/src/assets/logo.png` are used solely to identify the connected service; all trademarks belong to Higgsfield.ai.

## License

[MIT](./LICENSE)
