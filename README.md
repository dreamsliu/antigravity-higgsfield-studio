**English** | [简体中文](./README.zh-CN.md)

# Higgsfield Studio for Antigravity

A cross-platform (**Windows & macOS universal**) visual **MCP App workbench** for **Higgsfield** inside **Antigravity** — reusing your signed-in official `higgsfield_mcp` session with **zero API key**, **adaptive host/system theme**, and **English / 简体中文** switching.

---

## Core Features

### 1. Multi-Modal Creation
- **Image, Video, Motion & 3D**: Dynamically syncs the latest model catalog and parameter schemas from `models_explore` — no hardcoded model list.
- **Dedicated Video Composer**: Text-to-video, video editing, start/end frames, and built-in **Viral / Genjutsu / Isekai** effect browsing.
- **Dedicated Audio Studio**: Multilingual TTS (`Seed Audio 1.5`, `Qwen 3.0`, `ElevenLabs v4`, `Music v2.5`), voice change, multi-language dubbing, Mirelo SFX generation, Epidemic Sound library search/preview/download, and an **84-bar interactive waveform track list**.
- **Official Workbenches**: One-click access to Canvas, Editing Room, Marketing Studio, Soul Train Wizard, Characters, and Plans.

### 2. Zero API Key & Billing Safety
- **Zero-Key Auth Reuse**: Runs directly on your authenticated official Higgsfield MCP login — no separate API key or re-login.
- **First-Open Auto-Sync**: Syncs balance, models, voices, and cloud history automatically on first launch, and shows a clear dismissible banner if the official plugin is not signed in yet.
- **Instant Quoting & Guards**: Auto-quotes as you switch models or parameters (`estimate_*_cost`), protects `Unlimited` / `Free Gens` switches (never silently falls back to paid credits), and lets you **cancel jobs for 0 credits before cloud submission**.

### 3. Desktop-Grade Experience (Windows & macOS)
- **Adaptive Theme**: Automatically follows your **Antigravity host & OS light/dark theme**, with manual Dark / Light override in the top bar.
- **Bilingual UI (`EN / 中文`)**: Auto-detects system language with a one-click top-bar toggle aligned with official Higgsfield terminology.
- **Native OS Integration**:
  - **Windows**: PowerShell native file/folder pickers, registry proxy detection, `explorer.exe` reveal.
  - **macOS**: Foreground `osascript` pickers with UTI media filters (`public.image` / `public.movie` / `public.audio`), `scutil --proxy` auto-detection, Apple Silicon Homebrew `ffmpeg` & `agy` discovery, and Finder reveal (`open -R`).
  - **Media workflow**: 3-step silent upload (`media_upload → PUT → media_confirm`), cloud + local dual saving (defaults to `~/Higgsfield`), **instant video first-frame poster thumbnails**, in-app lightbox preview, and OS player launch.

### 4. Universal Single-Package Distribution
- Single-file frontend (`vite-plugin-singlefile`) + single-file MCP server (`esbuild`).
- **One universal package for both Windows & macOS**: **< 400 KB**, **zero `node_modules`**, **no `npm install`**.

---

## Install (Pick Any Option)

### Prerequisites
1. **Antigravity** desktop client installed (with local `agy` CLI).
2. Official **Higgsfield** plugin installed and signed in via **Antigravity Plugins Manager**.
3. *(Optional)* **`ffmpeg`** on `PATH` (or `/opt/homebrew/bin/ffmpeg` on Apple Silicon) — enables instant video first-frame poster thumbnails; gracefully falls back if omitted.

### Option A — One Sentence to Antigravity AI *(Recommended)*
Copy and paste this single message into **Antigravity Chat**:

```text
Please install the Higgsfield Studio plugin from https://github.com/dreamsliu/antigravity-higgsfield-studio (download the latest release zip, extract higgsfield-studio into my ~/.gemini/config/plugins/higgsfield-studio folder while preserving any existing .data folder, and validate it with agy plugin validate).
```

### Option B — One-Line Terminal Command

**macOS / Linux:**
```bash
curl -fsSL https://raw.githubusercontent.com/dreamsliu/antigravity-higgsfield-studio/main/install.sh | bash
```

**Windows (PowerShell):**
```powershell
irm https://raw.githubusercontent.com/dreamsliu/antigravity-higgsfield-studio/main/install.ps1 | iex
```

<details>
<summary><b>Option C — Manual Download & Extract</b></summary>

1. Download **`higgsfield-studio-v1.0.0.zip`** from **Releases**.
2. Extract the `higgsfield-studio` folder into:
   - Windows / macOS: `~/.gemini/config/plugins/higgsfield-studio`
3. Restart or refresh Antigravity.

</details>

After installing, restart/refresh Antigravity and open **`+` → `Higgsfield Studio`** in the chat side pane (or from the left sidebar). Your account balance, models, voices, and history sync automatically on first open.

> **Optional env var**: Set `HIGGSFIELD_STUDIO_BRIDGE_MODEL` to pin a specific model for the background bridge. By default it uses your local Antigravity default model with `--effort low`.

---

## Architecture

![Higgsfield Studio — Zero API Key Headless Bridge Architecture](./docs/arch_dual_mcp.jpg)

| Layer | Stack | Responsibility |
| :--- | :--- | :--- |
| **Studio UI** | React 19 + TypeScript + Vite (`vite-plugin-singlefile`) | Single-file adaptive-theme workbench (`EN / 中文`, `ui://higgsfield-studio/app.html`) |
| **Local MCP Server** | Node.js `stdio` (`@modelcontextprotocol/sdk`, 26 tools) | Local `state.json`, Windows/macOS native dialogs, auto-download, job queue |
| **Local Media Proxy** | Node.js HTTP (`127.0.0.1`, Token Auth + HTTP Range) | Smooth seeking, disk cache, and optional `ffmpeg` first-frame poster cache |
| **Headless AgyBridge** | Dual `agy` CLI (`stream-json`, `--effort low`) | Quiet background bridge to official `higgsfield_mcp` (zero chat noise, pre-cloud cancel) |

---

## Build from Source

```bash
npm install
npm run typecheck
npm run build:ui
node scripts/build-release.mjs
```

---

## Disclaimer

This is an **unofficial community plugin**, not affiliated with or endorsed by **Higgsfield.ai**. All cloud model calls, billing, and account quotas are handled directly by your authenticated official Higgsfield MCP server.

`assets/logo.png` and `web/src/assets/logo.png` are used solely to identify the connected service; all trademarks belong to Higgsfield.ai.

## License

[MIT](./LICENSE)
