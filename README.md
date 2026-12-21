# Higgsfield Studio for Antigravity

> 一个长在 **Antigravity** 侧边栏里的暗黑影院风 **Higgsfield 独立工作台插件**——**零 API Key、免二次登录**，直接复用你已登录的官方 `higgsfield_mcp` 会话。
>
> *A dark cinema MCP App workbench for Antigravity — zero API key, zero re-login, directly reusing your authenticated official `higgsfield_mcp` session.*

---

## 核心特性

- **零 API Key 跨 MCP 桥接**：通过 `rules/AGENTS.md` 动作协议（`[HIGGSFIELD_STUDIO_ACTION]`）直接调度你已登录的官方 `higgsfield_mcp`，无需额外申请 Key 或二次授权。
- **模型与参数实时同步**：不写死模型列表，点击刷新即可调用 `models_explore` 拉取最新 `Image / Video / Audio / 3D` 模型与参数 Schema，动态渲染控制面板。
- **事前估价 + 免费额度保护**：接入 `estimate_*_cost` 与 `Unlim` / `Free Gens` 权益开关；规则硬约束——**免积分请求被拒时绝不静默改扣付费积分**。
- **云端 + 本地双保存**：生成结果在保留云端副本的同时自动落盘到你的本地目录（默认 `~/Higgsfield`），支持拉起系统原生文件夹选择器（Windows PowerShell / macOS `osascript`）。
- **原生多选文件框 + 三步静默上传**：点击输入框左侧 `+` 直接弹出系统原生文件选择框多选图片/视频/音频；估价或生成前自动静默完成 `media_upload → HTTP PUT → media_confirm` 换取 `media_id`。
- **84 根对称波形条音频页**：按日期分组的横向音频列表，点击波形任意位置拖动跳转进度，单曲互斥播放、播完自动暂停不循环。
- **影院级灯箱预览**：针对 MCP App 沙箱 `<iframe>` 未开放 `allowfullscreen`（SEP-1865）的限制，隐藏灰色死按钮，内置 `⛶` 影院灯箱放大预览 + 一键「浏览器打开 / 本地文件打开」。
- **极简纯净版**：画廊仅展示你在 Antigravity 中新创作的内容，不拉取账号历史云端画廊。
- **极致轻量**：前端由 `vite-plugin-singlefile` 打包成单个 **~608 KB** 的 `dist/index.html`；服务端由 `esbuild` 打包成单文件 `server/bundle.mjs`；Release 安装包 **< 1 MB、零 `node_modules`、免 `npm install`**。

---

## 架构一览

![Higgsfield Studio — Zero API Key Dual-MCP Architecture](./docs/arch_dual_mcp.jpg)

| 层级 | 技术栈 | 职责 |
| :--- | :--- | :--- |
| **Studio UI** | React 19 + TypeScript + Vite (`vite-plugin-singlefile`) | 渲染暗黑影院工作台（`ui://higgsfield-studio/app.html`，`text/html;profile=mcp-app`） |
| **Local MCP Server** | Node.js `stdio` (`@modelcontextprotocol/sdk`) | 本地 `state.json` 持久化、系统原生文件/文件夹弹窗、媒体自动下载 |
| **Action Bridge** | `rules/AGENTS.md` | 解析 `[HIGGSFIELD_STUDIO_ACTION]` 并桥接已登录的官方 `higgsfield_mcp` |

---

## 3 步快速安装（推荐 · 免 `npm install`）

### 前提条件
- 已安装 **Antigravity** 桌面客户端；
- 已安装并登录官方 **Higgsfield** MCP 插件。

### 安装步骤
1. 前往本仓库 **Releases** 页面，下载最新的 `higgsfield-studio-v1.0.0.zip`（**< 1 MB**）。
2. 解压后，将 `higgsfield-studio` 文件夹放入你的 Antigravity 本地插件目录：
   - Windows / macOS：`~/.gemini/config/plugins/higgsfield-studio`
3. 刷新或重启 Antigravity，在任意对话窗口右侧栏点击 **`+` → `Higgsfield Studio`**，点右上角刷新图标同步账号余额与最新模型库即可使用。

> **提示**：Antigravity 的右侧辅助面板（`aux_pane`）绑定了当前对话上下文，支持完整的一键同步 / 估价 / 生成闭环；左侧全局入口（`global`）适合浏览配置、管理本地模板与复制指令。

---

## Quick Start (English)

1. Ensure **Antigravity** is installed and the official **Higgsfield** MCP plugin is signed in.
2. Download `higgsfield-studio-v1.0.0.zip` from **Releases** (zero `node_modules`, no `npm install` needed).
3. Extract the `higgsfield-studio` folder into `~/.gemini/config/plugins/higgsfield-studio`, restart/refresh Antigravity, then open **`+` → `Higgsfield Studio`** in the chat side pane (`aux_pane`) and click the refresh icon.

---

## 开发者从源码构建

```bash
# 1. 安装依赖
npm install

# 2. 类型检查 & 构建单文件前端 UI (dist/index.html)
npm run typecheck
npm run build:ui

# 3. 打包纯净 Release 分发包（生成 release-dist/higgsfield-studio-v1.0.0.zip）
node scripts/build-release.mjs
```

---

## 免责声明 / Disclaimer

本项目为**非官方社区开源插件（Unofficial community plugin）**，与 **Higgsfield.ai** 官方无隶属或背书关系。所有云端模型调用、积分计费与账户权益均由用户自行登录的官方 Higgsfield MCP 服务处理。

`assets/logo.png` 与 `web/src/assets/logo.png` 仅用于直观标识其对接的服务，相关商标及品牌权益归 Higgsfield.ai 所有。

## License

[MIT](./LICENSE)
