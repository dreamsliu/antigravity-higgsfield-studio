[English](./README.md) | **简体中文**

# Higgsfield Studio for Antigravity

一个**同时支持 Windows 与 macOS 的通用单包** **Higgsfield 独立可视化工作台插件（MCP App）**——直接复用你已登录的官方 `higgsfield_mcp` 会话，**零 API Key**、**自适应宿主/系统深浅主题**、内置 **简体中文 / English 一键切换**。

---

## 核心功能

### 1. 全模态创作工作台
- **图像 / 视频 / 动作迁移 / 3D**：通过 `models_explore` 动态同步最新模型与参数 Schema，无需写死模型列表。
- **独立视频控制舱**：支持文生视频、视频编辑、首尾帧控制，内置 **Viral / Genjutsu / Isekai** 官方特效浏览。
- **独立 Audio Studio**：覆盖多语种 TTS（`Seed Audio 1.5`、`Qwen 3.0`、`ElevenLabs v4`、`Music v2.5`）、视频变声、多语言译制、Mirelo SFX 文生音效、Epidemic Sound 音效库检索试听下载，以及 **84 根对称波形条列表**。
- **官方工作台直达**：一键唤起 Canvas 画布、Editing Room 剪辑室、Marketing Studio、Soul 角色训练与套餐管理。

### 2. 零 API Key 与防误扣保护
- **免 Key 复用登录态**：直接调用本机已登录的官方 Higgsfield MCP，无需申请 API Key 或二次授权。
- **首次打开自动同步**：启动后自动同步余额、最新模型库、音色与云端历史；若未登录官方插件，顶部显示清晰可关闭的引导横幅。
- **切换即估价 + 权益护栏**：切换模型或参数自动触发实时估价（`estimate_*_cost`）；显式开启 `Unlimited` / `Free Gens` 权益后，若无资格直接报错拒绝，**绝不静默改扣付费积分**；任务提交云端前支持 **0 扣费一键撤销**。

### 3. 桌面级体验（Windows & macOS 原生适配）
- **主题自适应**：默认跟随 **Antigravity 宿主与系统深浅色自动切换**，也可在顶栏手动锁定深色或浅色模式。
- **中英双语（`EN / 中`）**：首次运行自动识别系统语言，顶栏右上角一键切换，英文术语全面对齐 Higgsfield 官网。
- **Windows & macOS 原生系统集成**：
  - **Windows**：PowerShell 原生文件/文件夹弹窗、系统代理自动识别、`explorer.exe` 定位文件。
  - **macOS**：`osascript` 置前原生弹窗（支持 `public.image` / `public.movie` / `public.audio` 类型过滤）、`scutil --proxy` 代理自动检测、自动识别 Apple Silicon Homebrew `ffmpeg` / `agy` 路径、Finder 定位文件（`open -R`）。
  - **媒体工作流**：参考媒体三步静默上传（`media_upload → PUT → media_confirm`）、云端 + 本地双保存（默认 `~/Higgsfield`）、**`ffmpeg` 视频首帧封面秒开**、灯箱预览与系统播放器直开。

### 4. 极致轻量通用单包
- 前端（`vite-plugin-singlefile`）与服务端（`esbuild`）均为单文件打包。
- **Windows & macOS 通用同一个安装包**：**< 400 KB**，**零 `node_modules`、免 `npm install`**。

---

## 安装方式（3 选 1，推荐方式 A）

### 前提条件
1. 已安装 **Antigravity** 桌面客户端（含本机 `agy` CLI）。
2. 已在 Antigravity 插件市场（**Plugins Manager**）安装官方 **Higgsfield** 插件并完成一次 OAuth 登录。
3. *（可选）* 系统已安装 **`ffmpeg`**（macOS 自动识别 `/opt/homebrew/bin/ffmpeg`）：启用画廊视频首帧封面秒开缓存；未安装会自动平滑降级，不影响正常使用。

### 方式 A：发一句话给 Antigravity AI 自动安装（推荐 · 最省事）
直接复制下面这句话发进 **Antigravity 对话框**即可（Windows / macOS 自动适配）：

```text
请帮我从 https://github.com/dreamsliu/antigravity-higgsfield-studio 安装 Higgsfield Studio 插件（下载最新 Release 压缩包，解压 higgsfield-studio 文件夹到 ~/.gemini/config/plugins/higgsfield-studio，如已有 .data 目录请保留，并用 agy plugin validate 校验）。
```

### 方式 B：终端一条命令一键安装

**macOS / Linux：**
```bash
curl -fsSL https://raw.githubusercontent.com/dreamsliu/antigravity-higgsfield-studio/main/install.sh | bash
```

**Windows (PowerShell)：**
```powershell
irm https://raw.githubusercontent.com/dreamsliu/antigravity-higgsfield-studio/main/install.ps1 | iex
```

<details>
<summary><b>方式 C：手动下载压缩包解压（备用）</b></summary>

1. 前往 **Releases** 页面下载 **`higgsfield-studio-v1.0.0.zip`**。
2. 解压后将 `higgsfield-studio` 文件夹放到：`~/.gemini/config/plugins/higgsfield-studio`。
3. 刷新或重启 Antigravity。

</details>

安装完成后，刷新或重启 Antigravity，在对话右侧栏点击 **`+` → `Higgsfield Studio`**（或左侧全局入口）即可打开；首次打开会自动同步你的账号余额、最新模型库、音色与云端作品。

> **可选环境变量**：如需指定后台桥接使用的模型档位，可设置 `HIGGSFIELD_STUDIO_BRIDGE_MODEL`；默认留空以自动使用你本机 Antigravity 的默认可用模型（`--effort low`）。

---

## 技术架构

![Higgsfield Studio — Zero API Key Headless Bridge Architecture](./docs/arch_dual_mcp.jpg)

| 层级 | 技术栈 | 职责 |
| :--- | :--- | :--- |
| **Studio UI** | React 19 + TypeScript + Vite (`vite-plugin-singlefile`) | 单文件自适应主题工作台（跟随宿主深浅色，内置 `EN / 中` 双语，`ui://higgsfield-studio/app.html`） |
| **Local MCP Server** | Node.js `stdio` (`@modelcontextprotocol/sdk`, 26 tools) | 本地 `state.json` 持久化、Windows / macOS 原生弹窗、自动下载落盘、任务队列 |
| **Local Media Proxy** | Node.js HTTP (`127.0.0.1`, Token Auth + HTTP Range) | 本地分片流媒体代理、磁盘缓存与可选 `ffmpeg` 视频首帧封面缓存 |
| **Headless AgyBridge** | Dual `agy` CLI (`stream-json`, `--effort low`) | 后台无打扰桥接官方 `higgsfield_mcp`（零聊天刷屏、提交前可撤回） |

---

## 开发者从源码构建

```bash
npm install
npm run typecheck
npm run build:ui
node scripts/build-release.mjs
```

---

## 免责声明

本项目为**非官方社区开源插件**，与 **Higgsfield.ai** 官方无隶属或背书关系。所有云端模型调用、积分计费与账户权益均由用户自行登录的官方 Higgsfield MCP 服务处理。

`assets/logo.png` 与 `web/src/assets/logo.png` 仅用于标识其对接的服务，相关商标及品牌权益归 Higgsfield.ai 所有。

## 开源协议

[MIT](./LICENSE)
