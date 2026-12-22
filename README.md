# Higgsfield Studio for Antigravity

> 一个长在 **Antigravity** 侧边栏里的暗黑影院风 **Higgsfield 独立工作台插件**——**零 API Key、免二次登录、中英双语（自动识别 + 一键切换）**，直接复用你已登录的官方 `higgsfield_mcp` 会话。
>
> *A dark cinema MCP App workbench for Antigravity — zero API key, bilingual UI (`EN / 中`), headless dual-channel bridge, and local HTTP Range media proxy, reusing your authenticated official `higgsfield_mcp` session.*

---

## 核心特性 / Features

- **零 API Key · 双通道无头桥接（`AgyBridge`）**：后端静默拉起双 `agy` CLI `stream-json` 通道，直接复用你已登录的官方 `higgsfield_mcp`，不刷屏聊天窗，并支持**云端提交前 0 扣费一键撤回**。
- **首次打开自动同步 + 登录引导**：打开后若账号尚未同步会自动尝试同步余额、最新模型库、音色与云端画廊；若未检测到官方 `Higgsfield` MCP 登录态，会弹出清晰的中英双语引导横幅。
- **本地 `127.0.0.1` 流媒体代理（`media-server.mjs`）**：Token 鉴权 + 磁盘缓存 + HTTP Range 分片传输，解决沙箱 `<iframe>` 视频卡顿与无法拖进度条问题。
- **中英双语全球通用单包（`EN / 中`）**：默认根据系统语言自动切换，顶栏右上角一键在简体中文与 English 间切换并持久化保存。
- **全套创作工作流**：
  - **图像 & 视频**：实时动态模型与参数 Schema、`estimate_*_cost` 事前估价、`Unlim / Free Gens` 防误扣保护、导演控制台、`Viral / Genjutsu / Isekai` 特效浏览；
  - **独立 Audio Studio**：多语种 TTS（Seed Audio 1.5 / Qwen 3.0 / ElevenLabs v4 / Music v2.5）、视频变声、多语言译制、Mirelo SFX 文生音效、Epidemic Sound 音效检索试听下载，以及 **84 根对称波形条列表**；
  - **原生系统集成**：Windows / macOS 原生文件与文件夹选择框、参考媒体三步静默上传（`media_upload → PUT → media_confirm`）、云端 + 本地双保存（默认 `~/Higgsfield`）、影院级灯箱预览（规避 SEP-1865 `allowfullscreen` 沙箱限制）。
- **极致轻量分发包**：前端 `vite-plugin-singlefile` + 服务端 `esbuild` 单文件打包，Release 安装包 **< 1 MB、零 `node_modules`、免 `npm install`**。

---

## 架构一览 / Architecture

![Higgsfield Studio — Zero API Key Headless Bridge Architecture](./docs/arch_dual_mcp.jpg)

| 层级 | 技术栈 | 职责 |
| :--- | :--- | :--- |
| **Studio UI** | React 19 + TypeScript + Vite (`vite-plugin-singlefile`) | 单文件暗黑影院工作台（`ui://higgsfield-studio/app.html`，内置 `EN / 中` 双语） |
| **Local MCP Server** | Node.js `stdio` (`@modelcontextprotocol/sdk`, 26 tools) | 本地 `state.json` 持久化、原生文件/文件夹弹窗、自动下载落盘、任务队列 |
| **Local Media Proxy** | Node.js HTTP (`127.0.0.1`, Token Auth + Range) | 本地缓存与分片流媒体代理，解决沙箱 iframe 视频/音频流畅播放与拖拽 |
| **Headless AgyBridge** | Dual `agy` CLI (`stream-json`, `--effort low`) | 后台无打扰直连已登录的官方 `higgsfield_mcp`，免填 API Key、免二次登录 |

---

## 别人装完怎么用？（2 步零 Key 上手）

### 前提条件 / Prerequisites
1. 已安装 **Antigravity** 桌面客户端（需包含本机 `agy` CLI）。
2. 在 Antigravity 插件市场（**Plugins Manager**）安装官方 **Higgsfield** 插件并完成一次 OAuth 登录。

### 安装步骤 / Install
1. 前往本仓库 **Releases** 页面，下载最新的 **`higgsfield-studio-v1.0.0.zip`**（**< 1 MB，免 `npm install`**）。
2. 解压后，将 `higgsfield-studio` 文件夹放进本地插件目录：
   - Windows / macOS：`~/.gemini/config/plugins/higgsfield-studio`
3. 刷新或重启 Antigravity，打开 **`Higgsfield Studio`**（对话右侧栏 `+` → `Higgsfield Studio`，或左侧全局导航）：
   - **首次打开会自动同步**你的余额、模型库、音色与云端作品（完全复用你的官方登录态，不会带入任何他人数据）；
   - 如尚未登录官方插件，顶部会出现引导横幅，登录完点 **「重试同步 / Retry Sync」** 即可。

> **环境变量（可选）**：如需覆盖后台桥接使用的模型档位，可设置 `HIGGSFIELD_STUDIO_BRIDGE_MODEL`；默认留空以自动使用你本机 Antigravity 的可用默认模型（`--effort low`）。

---

## 开发者从源码构建 / Build from Source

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

`assets/logo.png` 与 `web/src/assets/logo.png` 仅用于标识其对接的服务，相关商标及品牌权益归 Higgsfield.ai 所有。

## License

[MIT](./LICENSE)
