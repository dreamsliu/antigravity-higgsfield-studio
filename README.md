**English** | [简体中文](./README.zh-CN.md)

![Higgsfield Studio](./docs/hero_banner_en.png)

# Higgsfield Studio for Antigravity

A universal **Windows & macOS** visual **Higgsfield workbench plugin** inside **Antigravity** — reusing your signed-in official `higgsfield_mcp` session with **zero API key**, **adaptive host/system theme**, and **English / 简体中文** switching.

---

## Why Build This?

| | Higgsfield Web App | Pure Chat MCP | **Higgsfield Studio** |
| :--- | :--- | :--- | :--- |
| **Intuitiveness** | Cluttered with dense elements | Typing prompts to tweak every param | **Direct visual controls in a few clicks** |
| **Speed & Weight** | Heavy in browser, lags over time | No gallery or waveform preview | **Single ~360 KB package, fast & light** |
| **Desktop Experience** | No official desktop client | No native file picker | **Side-pane workbench + native OS dialogs** |
| **Workflow Freedom** | Jumping across web pages | Hard to fine-tune combinations | **One-click start frame, dual save, theme & i18n** |

Built for **designers, fine-tuning, and single high-craft creations** rather than bulk batch runs.

---

## Core Features

### 1. Multi-Modal Image Studio & Billing Guard
Dynamically syncs the latest models and parameter schemas (no hardcoded model list). Default model quotes are **prewarmed in parallel batches in the background and cached persistently**, so switching models or batch counts shows **instant cost quoting** (with live fallback quoting for non-cached combinations). Opt-in `Unlimited` / `Free Gens` flags **never silently fall back to paid credits**, and queued jobs can be **cancelled for 0 credits before cloud submission**.

![Image Studio](./docs/screenshots/01-image-studio.png)

### 2. Dedicated Video Composer & Effects
Combines text-to-video, video editing, start/end frames, and **Viral / Genjutsu / Isekai** effect browsing in one flow. Clicking **`Image / Video / Audio`** opens a **cross-tab gallery picker + local upload popover** (with Ref / Start / End frame tabs for images) so you can pull existing images, videos, and audio directly without switching tabs, backed by a local Range proxy and optional **`ffmpeg` instant first-frame thumbnails**.

![Video Studio](./docs/screenshots/02-video-studio.png)

### 3. Dedicated Audio Studio (84-Bar Waveform)
Multilingual TTS (`Seed Audio 1.5`, `Qwen 3.0`, `ElevenLabs v4`, `Music v2.5`), voice change, dubbing, Mirelo SFX generation, and Epidemic Sound search/preview/download — paired with an **84-bar interactive waveform track list** and one-click **Send to Video Ref**.

![Audio Studio](./docs/screenshots/03-audio-studio.png)

### 4. Adaptive Theme, Bilingual UI & Native OS Integration
- **Adaptive Theme**: Automatically follows your **Antigravity host & OS light/dark theme**, with manual Dark / Light override.
- **Bilingual (`EN / 中文`)**: Auto-detects system language and switches in one click using official Higgsfield terminology.
- **Native Windows & macOS**: Native file/folder pickers (3-step silent reference upload), auto proxy detection, cloud + local dual saving (`~/Higgsfield`), lightbox viewer, and OS player launch.
- **Safe Local Gallery Deletion & Unhide**: Deleting an item in the plugin gallery only hides it locally and **never deletes or affects your official Higgsfield web gallery history**. Manually clicking **Sync** keeps deleted items hidden by default; to bring them back anytime, open **Advanced Settings (`⚙` in the dock / `Advanced Settings >` in Audio Studio) → Local Save** and click **`Restore N hidden gallery item(s)`**.

![Adaptive Light Theme & English UI](./docs/screenshots/04-adaptive-light-en.png)

---

## Install (Pick One — Option A Recommended)

### Prerequisites
1. **Antigravity** desktop client installed (with local `agy` CLI).
2. Official **Higgsfield** plugin installed and signed in via **Plugins Manager**.
3. *(Optional)* **`ffmpeg`** for instant video first-frame thumbnails (gracefully falls back if omitted).

### Option A — One Sentence to Antigravity AI *(Recommended)*
Copy and paste into **Antigravity Chat**:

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
2. Extract `higgsfield-studio` into `~/.gemini/config/plugins/higgsfield-studio`.
3. Restart or refresh Antigravity.

</details>

Restart/refresh Antigravity and open **`+` → `Higgsfield Studio`**. Your balance, models, voices, and history sync automatically on first launch.

> Optional env var: set `HIGGSFIELD_STUDIO_BRIDGE_MODEL` to pin a model for the background bridge (defaults to your local Antigravity default model with `--effort low`).

---

## Architecture

![Higgsfield Studio — Zero API Key Headless Bridge Architecture](./docs/arch_dual_mcp.jpg)

| Layer | Stack | Responsibility |
| :--- | :--- | :--- |
| **Studio UI** | React 19 + TypeScript + Vite | Single-file adaptive-theme workbench (`EN / 中文`) |
| **Local MCP Server** | Node.js `stdio` (26 tools) | Local state, Win/macOS native pickers, dual save, job queue |
| **Local Media Proxy** | HTTP `127.0.0.1` (Token + Range) | Smooth seeking, disk cache, optional `ffmpeg` video posters |
| **Headless AgyBridge** | Dual `agy` CLI (`stream-json`) | Quiet background bridge to official `higgsfield_mcp` (pre-cloud cancel) |

<details>
<summary><b>Build from Source</b></summary>

```bash
npm install
npm run typecheck
npm run build:ui
node scripts/build-release.mjs
```

</details>

---

## Disclaimer & License

This is an **unofficial community plugin**, not affiliated with or endorsed by **Higgsfield.ai**. All cloud calls, billing, and quotas are handled directly by your signed-in official Higgsfield MCP server. `logo.png` is used solely to identify the connected service; all trademarks belong to Higgsfield.ai.

License: [MIT](./LICENSE)
