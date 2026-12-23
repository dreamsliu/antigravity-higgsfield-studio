[English](./README.md) | **简体中文**

![Higgsfield Studio](./docs/hero_banner_zh.png)

# Higgsfield Studio for Antigravity

一个**同时支持 Windows 与 macOS 的通用单包** **Higgsfield 独立工作台插件**——直接复用你已登录的官方 `higgsfield_mcp` 会话，**零 API Key**、**自适应宿主/系统深浅主题**、内置 **简体中文 / English 一键切换**。

---

## 为什么做这个插件？

| 对比维度 | Higgsfield 官网网页版 | 纯对话调用 MCP | **Higgsfield Studio 插件** |
| :--- | :--- | :--- | :--- |
| **操作直观度** | 元素堆叠、功能繁杂 | 换模型/比例/传图都要打字反复确认 | **可视化直调，点几下就出** |
| **流畅与轻量** | 浏览器挂久了容易发卡 | 无独立界面，历史作品不好浏览 | **单包仅 ~360 KB，轻快无负担** |
| **桌面体验** | 无官方桌面客户端 | 无法预览波形、难看视频首帧 | **常驻侧边栏 + 系统原生弹窗** |
| **组合自由度** | 页面之间来回跳 | 参数难以微调组合 | **画廊一键送首帧、双保存、自由切主题与语言** |

尤其适合 **设计师、需要精细调参、追求单条高质感（非批量跑量）** 的创作场景。

---

## 核心功能

### 1. 全模态图像创作与防误扣估价
动态同步官方最新模型与参数（绝不写死模型列表），默认模型报价会在后台**并行批量预热并持久化缓存**，切换模型或生成数量即可**秒出预估积分**（未缓存参数组合自动实时估价）；开启 `Unlimited` / `Free Gens` 权益后，若无资格直接报错拒绝，**绝不静默改扣付费积分**；任务提交云端前支持 **0 扣费一键撤销**。

![图像工作台](./docs/screenshots/01-image-studio.png)

### 2. 独立视频控制舱 & 特效浏览
文生视频、视频编辑、首尾帧参考与 **Viral / Genjutsu / Isekai** 官方特效收进同一条工作流；点击 `图片 / 视频 / 音频` 即可弹出**跨页画廊快选浮层**（图片支持切换参考图 / 首帧 / 尾帧，并保留 `本地上传`），不用来回切页即可直接引用历史图片、视频和音频；配合本地流媒体代理与可选 `ffmpeg` **首帧封面秒开**，预览更流畅。

![视频控制舱](./docs/screenshots/02-video-studio.png)

### 3. 独立 Audio Studio（84 根交互波形条）
覆盖多语种 TTS（`Seed Audio 1.5`、`Qwen 3.0`、`ElevenLabs v4`、`Music v2.5`）、视频变声、多语言译制、Mirelo SFX 文生音效与 Epidemic Sound 音效库检索试听。历史列表带 **84 根对称波形条**，点波形任意位置拖进度、播完自动暂停不循环，更多菜单支持一键**「送入视频参考」**。

![Audio Studio 音频工作台](./docs/screenshots/03-audio-studio.png)

### 4. 自适应深浅主题、双语切换 & 原生系统体验
- **主题自适应**：默认跟随 **Antigravity 宿主与系统深浅色自动切换**，也可在顶栏手动锁定浅色或深色。
- **中英双语（`EN / 中`）**：首次运行自动识别系统语言，顶栏一键切换，英文术语对齐 Higgsfield 官网。
- **Windows & macOS 原生集成**：原生文件/文件夹弹窗（参考媒体三步静默上传）、系统代理自动识别、云端 + 本地双保存（默认 `~/Higgsfield`）、灯箱放大预览与系统播放器直开。
- **画廊安全删除与默认隐藏**：在插件画廊中删除作品仅在本地隐藏，**不会删除或影响 Higgsfield 官网画廊的历史记录**；之后手动点击「同步」也会默认保持隐藏，不会重新同步回来；如需找回，可打开 **高级设置（底栏 `⚙` / 音频页「高级设置 >」）→ 本地保存**，点击 **「恢复已隐藏的 N 条画廊记录」** 一键取消隐藏。

![自适应浅色主题与英文界面](./docs/screenshots/04-adaptive-light-en.png)

---

## 安装方式（3 选 1，推荐方式 A）

### 前提条件
1. 已安装 **Antigravity** 桌面客户端（含本机 `agy` CLI）。
2. 已在 **Plugins Manager** 安装官方 **Higgsfield** 插件并完成一次登录。
3. *（可选）* 安装 **`ffmpeg`** 可启用画廊视频首帧封面秒开（未安装会自动降级，不影响使用）。

### 方式 A：发一句话给 Antigravity AI 自动安装（推荐）
直接复制发进 **Antigravity 对话框**：

```text
请帮我从 https://github.com/dreamsliu/antigravity-higgsfield-studio 安装 Higgsfield Studio 插件（下载最新 Release 压缩包，解压 higgsfield-studio 文件夹到 ~/.gemini/config/plugins/higgsfield-studio，如已有 .data 目录请保留，并用 agy plugin validate 校验）。
```

### 方式 B：终端一条命令安装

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

1. 前往 **Releases** 下载 **`higgsfield-studio-v1.0.0.zip`**。
2. 解压后将 `higgsfield-studio` 文件夹放到 `~/.gemini/config/plugins/higgsfield-studio`。
3. 刷新或重启 Antigravity。

</details>

装完重启 Antigravity，打开 **`+` → `Higgsfield Studio`**（首次打开自动同步余额、模型库、音色与云端历史）。

> 如需指定后台桥接使用的模型档位，可设置可选环境变量 `HIGGSFIELD_STUDIO_BRIDGE_MODEL`（默认自动使用本机默认模型 + `--effort low`）。

---

## 架构简览

![Higgsfield Studio — Zero API Key Headless Bridge Architecture](./docs/arch_dual_mcp.jpg)

| 层级 | 技术栈 | 职责 |
| :--- | :--- | :--- |
| **Studio UI** | React 19 + TypeScript + Vite | 单文件自适应主题工作台（内置 `EN / 中` 双语） |
| **Local MCP Server** | Node.js `stdio`（26 个工具） | 本地状态持久化、Win/macOS 原生弹窗、双保存与任务队列 |
| **Local Media Proxy** | HTTP `127.0.0.1`（Token + Range） | 分片流畅拖动、磁盘缓存与可选 `ffmpeg` 视频首帧封面 |
| **Headless AgyBridge** | Dual `agy` CLI（`stream-json`） | 后台静默桥接官方 `higgsfield_mcp`（零聊天刷屏、提交前可撤回） |

<details>
<summary><b>开发者从源码构建</b></summary>

```bash
npm install
npm run typecheck
npm run build:ui
node scripts/build-release.mjs
```

</details>

---

## 免责声明与协议

本项目为**非官方社区开源插件**，与 **Higgsfield.ai** 官方无隶属或背书关系。所有云端调用、计费与权益均由用户自行登录的官方 Higgsfield MCP 处理；`logo.png` 仅用于标识对接服务，相关商标权益归 Higgsfield.ai 所有。

开源协议：[MIT](./LICENSE)
