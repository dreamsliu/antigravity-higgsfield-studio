import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { StudioStateStore } from './state.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(__dirname, '..');
const APP_URI = 'ui://higgsfield-studio/app.html';
const APP_MIME = 'text/html;profile=mcp-app';

function parseArgs(argv) {
  let dataDir = path.join(PLUGIN_ROOT, '.data');
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--data-dir' && argv[i + 1]) {
      dataDir = argv[i + 1];
      i++;
    } else if (argv[i].startsWith('--data-dir=')) {
      dataDir = argv[i].slice('--data-dir='.length);
    }
  }
  return { dataDir };
}

const { dataDir } = parseArgs(process.argv.slice(2));
const store = new StudioStateStore(dataDir);

function getHtmlPath() {
  return process.env.HIGGSFIELD_STUDIO_HTML || path.join(PLUGIN_ROOT, 'dist', 'index.html');
}

const server = new McpServer({
  name: 'higgsfield-studio',
  version: '1.0.0',
});

const RESOURCE_META = {
  ui: {
    prefersBorder: false,
    csp: {
      resourceDomains: [
        'https://d8j0ntlcm91z4.cloudfront.net',
        'https://*.cloudfront.net',
        'https://*.higgsfield.ai',
        'https://*.amazonaws.com',
        'https://*.r2.dev',
        'https://*.googleapis.com',
        'https://*.googleusercontent.com',
        'https://*.fal.media',
        'https://*.klingai.com',
        'https://*.byteintl.com',
      ],
    },
  },
};

// UI Resource serving single-file bundled React MCP App
server.registerResource(
  'higgsfield-studio-app',
  APP_URI,
  {
    title: 'Higgsfield Studio UI',
    description: 'Dark cinema studio workbench for Higgsfield MCP',
    mimeType: APP_MIME,
    _meta: RESOURCE_META,
  },
  async () => {
    const htmlPath = getHtmlPath();
    let html;
    try {
      html = await fs.readFile(htmlPath, 'utf8');
    } catch (err) {
      html = `<!doctype html><html><body style="background:#09090B;color:#FAFAFA;font-family:system-ui;padding:24px"><h2>Higgsfield Studio UI 未找到</h2><p>无法读取 ${htmlPath}</p><pre>${String(err)}</pre></body></html>`;
    }
    return {
      contents: [
        {
          uri: APP_URI,
          mimeType: APP_MIME,
          text: html,
          _meta: RESOURCE_META,
        },
      ],
    };
  },
);

const paramSchemaZ = z.object({
  name: z.string(),
  type: z.string().optional().default('string'),
  required: z.string().optional(),
  description: z.string().optional(),
  options: z.array(z.union([z.string(), z.number()])).optional(),
  default: z.any().optional(),
  min: z.number().optional(),
  max: z.number().optional(),
  nullable: z.boolean().optional(),
});

const modelSchemaZ = z.object({
  id: z.string(),
  name: z.string(),
  provider: z.string().optional().default('Higgsfield'),
  outputType: z.string().optional().default('image'),
  description: z.string().optional().default(''),
  aspectRatios: z.array(z.string()).optional().default([]),
  parameters: z.array(paramSchemaZ).optional().default([]),
  mediaRoles: z.array(z.string()).optional().default([]),
  mediaDescription: z.string().optional().default(''),
  tags: z.array(z.string()).optional().default([]),
  supportsUnlim: z.boolean().optional().default(false),
  supportsFreeGens: z.boolean().optional().default(false),
  purpose: z.string().optional().default(''),
});

const galleryItemZ = z.object({
  id: z.string(),
  type: z.enum(['image', 'video', 'audio', '3d']).optional().default('image'),
  model: z.string().optional().default('auto'),
  status: z.string().optional().default('completed'),
  prompt: z.string().optional().default(''),
  previewUrl: z.string().optional().default(''),
  aspectRatio: z.string().optional().default(''),
  createdAt: z.string().optional().default(''),
  params: z.record(z.any()).optional().default({}),
  localPath: z.string().optional(),
  source: z.string().optional().default('antigravity'),
});

function inferExtension(urlStr, contentType, itemType) {
  try {
    const ext = path.extname(new URL(urlStr).pathname).toLowerCase();
    if (ext && /^\.[a-z0-9]{2,5}$/.test(ext)) return ext;
  } catch {}
  const ct = String(contentType || '').toLowerCase();
  if (ct.includes('video/mp4')) return '.mp4';
  if (ct.includes('video/webm')) return '.webm';
  if (ct.includes('image/png')) return '.png';
  if (ct.includes('image/jpeg')) return '.jpg';
  if (ct.includes('image/webp')) return '.webp';
  if (ct.includes('image/gif')) return '.gif';
  if (ct.includes('image/svg')) return '.svg';
  if (ct.includes('audio/mpeg')) return '.mp3';
  if (ct.includes('audio/wav')) return '.wav';
  if (ct.includes('model/gltf-binary')) return '.glb';
  if (itemType === 'video') return '.mp4';
  if (itemType === 'audio') return '.mp3';
  if (itemType === '3d') return '.glb';
  return '.png';
}

function safeSegment(str, fallback = 'hf') {
  const s = String(str || fallback).replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_').slice(0, 32);
  return s || fallback;
}

async function downloadToLocalDir(item, saveDir) {
  const url = item?.previewUrl;
  if (!url || !/^https?:\/\//i.test(url)) {
    throw new Error('该作品没有可下载的 HTTP/HTTPS 链接。');
  }
  await fs.mkdir(saveDir, { recursive: true });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60_000);
  let resp;
  try {
    resp = await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
  if (!resp.ok) {
    throw new Error(`下载失败：HTTP ${resp.status}`);
  }
  const buf = Buffer.from(await resp.arrayBuffer());
  const datePart = (item.createdAt ? item.createdAt.slice(0, 10) : new Date().toISOString().slice(0, 10)).replace(/-/g, '');
  const ext = inferExtension(url, resp.headers.get('content-type'), item.type);
  const fileName = `${datePart}_${safeSegment(item.model, item.type)}_${safeSegment(item.id.slice(0, 8), 'item')}${ext}`;
  const targetPath = path.join(saveDir, fileName);
  const tmpPath = `${targetPath}.tmp-${process.pid}-${Date.now()}`;
  try {
    await fs.writeFile(tmpPath, buf);
    await fs.rename(tmpPath, targetPath);
  } catch {
    await fs.writeFile(targetPath, buf);
    await fs.rm(tmpPath, { force: true }).catch(() => {});
  }
  return { localPath: targetPath, fileName, bytes: buf.length };
}

function runCommandCapture(cmd, args, envExtra = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      env: { ...process.env, ...envExtra },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: false,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d.toString('utf8')));
    child.stderr.on('data', (d) => (stderr += d.toString('utf8')));
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, stdout: stdout.trim(), stderr: stderr.trim() }));
  });
}

async function openNativeFolderPicker(initialDir) {
  if (process.platform === 'win32') {
    const psScript = [
      'Add-Type -AssemblyName System.Windows.Forms',
      '$dlg = New-Object System.Windows.Forms.FolderBrowserDialog',
      '$dlg.Description = "选择 Higgsfield Studio 本地保存文件夹"',
      '$dlg.ShowNewFolderButton = $true',
      'if ($env:HF_INITIAL_DIR -and (Test-Path $env:HF_INITIAL_DIR)) { $dlg.SelectedPath = $env:HF_INITIAL_DIR }',
      '$owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false; Opacity = 0; Width = 1; Height = 1 }',
      '$owner.Show(); $owner.Activate()',
      '$res = $dlg.ShowDialog($owner)',
      '$owner.Dispose()',
      'if ($res -eq [System.Windows.Forms.DialogResult]::OK) { [Console]::Out.Write($dlg.SelectedPath) }',
    ].join('; ');
    const { stdout } = await runCommandCapture(
      'powershell.exe',
      ['-NoProfile', '-STA', '-Command', psScript],
      { HF_INITIAL_DIR: initialDir || '' },
    );
    return stdout || null;
  }
  if (process.platform === 'darwin') {
    const { code, stdout } = await runCommandCapture('osascript', [
      '-e',
      'POSIX path of (choose folder with prompt "选择 Higgsfield Studio 本地保存文件夹")',
    ]);
    return code === 0 && stdout ? stdout.replace(/\/$/, '') : null;
  }
  throw new Error('当前系统暂不支持弹窗选择，请直接输入文件夹路径。');
}

async function openNativeMediaPicker(kind = 'auto', multiple = true) {
  if (process.platform === 'win32') {
    const filterMap = {
      image: '图片文件|*.png;*.jpg;*.jpeg;*.webp;*.gif;*.bmp|所有文件|*.*',
      video: '视频文件|*.mp4;*.mov;*.webm;*.mkv;*.avi|所有文件|*.*',
      audio: '音频文件|*.mp3;*.wav;*.m4a;*.ogg;*.flac;*.aac|所有文件|*.*',
      auto: '媒体文件|*.png;*.jpg;*.jpeg;*.webp;*.gif;*.mp4;*.mov;*.webm;*.mp3;*.wav;*.m4a;*.ogg;*.flac|图片|*.png;*.jpg;*.jpeg;*.webp;*.gif|视频|*.mp4;*.mov;*.webm|音频|*.mp3;*.wav;*.m4a;*.ogg|所有文件|*.*',
    };
    const filter = filterMap[kind] || filterMap.auto;
    const psScript = [
      'Add-Type -AssemblyName System.Windows.Forms',
      '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
      '$dlg = New-Object System.Windows.Forms.OpenFileDialog',
      '$dlg.Title = "选择本地参考媒体（生成时将自动上传）"',
      '$dlg.Filter = $env:HF_FILE_FILTER',
      `$dlg.Multiselect = $${multiple ? 'true' : 'false'}`,
      '$owner = New-Object System.Windows.Forms.Form -Property @{ TopMost = $true; ShowInTaskbar = $false; Opacity = 0; Width = 1; Height = 1 }',
      '$owner.Show(); $owner.Activate()',
      '$res = $dlg.ShowDialog($owner)',
      '$owner.Dispose()',
      'if ($res -eq [System.Windows.Forms.DialogResult]::OK) { $dlg.FileNames | ForEach-Object { [Console]::Out.WriteLine($_) } }',
    ].join('; ');
    const { stdout } = await runCommandCapture(
      'powershell.exe',
      ['-NoProfile', '-STA', '-Command', psScript],
      { HF_FILE_FILTER: filter },
    );
    return stdout
      ? stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
      : [];
  }
  if (process.platform === 'darwin') {
    const script = multiple
      ? 'set fs to choose file with prompt "选择本地参考媒体" with multiple selections allowed\nset out to ""\nrepeat with f in fs\nset out to out & POSIX path of f & linefeed\nend repeat\nreturn out'
      : 'return POSIX path of (choose file with prompt "选择本地参考媒体")';
    const { code, stdout } = await runCommandCapture('osascript', ['-e', script]);
    return code === 0 && stdout
      ? stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
      : [];
  }
  throw new Error('当前系统暂不支持原生文件选择器。');
}

async function openInFileExplorer(targetPath, selectFile = false) {
  if (process.platform === 'win32') {
    const args = selectFile ? [`/select,${targetPath}`] : [targetPath];
    const child = spawn('explorer.exe', args, { detached: true, stdio: 'ignore' });
    child.unref();
    return;
  }
  if (process.platform === 'darwin') {
    const args = selectFile ? ['-R', targetPath] : [targetPath];
    const child = spawn('open', args, { detached: true, stdio: 'ignore' });
    child.unref();
    return;
  }
  const child = spawn('xdg-open', [selectFile ? path.dirname(targetPath) : targetPath], {
    detached: true,
    stdio: 'ignore',
  });
  child.unref();
}

const tabEnum = z.enum(['image', 'video', 'motion', 'audio3d', 'workbenches', 'gallery']);

// Primary entrypoint tool (opens in aux_pane with hidden floating composer, or global sidebar)
server.registerTool(
  'open_studio',
  {
    title: 'Higgsfield Studio',
    description: 'Open or refresh the Higgsfield Studio dark cinema workbench in the side pane or sidebar.',
    inputSchema: {
      tab: tabEnum.optional().describe('Optional initial tab to display.'),
      notice: z.string().optional().describe('Optional short status banner message to display.'),
    },
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          {
            type: 'aux_pane',
            title: 'Higgsfield Studio',
            hideFloatingComposer: true,
          },
          {
            type: 'global',
            title: 'Higgsfield Studio',
          },
        ],
      },
    },
  },
  async ({ tab, notice }) => {
    await store.load();
    if (tab) {
      await store.updateDraft({ activeTab: tab });
    }
    if (notice) {
      await store.setBanner('info', notice);
    }
    const state = store.getSnapshot();
    const counts = {
      image: state.catalog.image.length,
      video: state.catalog.video.length,
      motion: state.catalog.motion.length,
      audio: state.catalog.audio.length,
      threeD: state.catalog.threeD.length,
    };
    return {
      content: [
        {
          type: 'text',
          text: `Higgsfield Studio 已打开（当前标签：${state.ui.activeTab}，账户余额：${state.account.credits ?? '未同步'}，套餐：${state.account.plan || '未知'}，模型数：Image ${counts.image} / Video ${counts.video} / Motion ${counts.motion} / Audio ${counts.audio} / 3D ${counts.threeD}）。`,
        },
      ],
      structuredContent: state,
    };
  },
);

// Model + App tool for pushing synced account, catalog, quote, and gallery updates
server.registerTool(
  'sync_studio_state',
  {
    title: 'Sync Higgsfield Studio State',
    description: 'Push live account balance, synced models_explore catalog, cost quotes, or generation results into Higgsfield Studio state. Call open_studio afterwards to refresh the open pane.',
    inputSchema: {
      account: z.object({
        credits: z.number().nullable().optional(),
        plan: z.string().optional(),
        unlimAvailable: z.boolean().optional(),
        unlimRemaining: z.number().nullable().optional(),
        unlimExpiresAt: z.string().nullable().optional(),
        freeGens: z.array(z.any()).optional(),
        workspaceName: z.string().optional(),
      }).optional(),
      catalogUpdates: z.array(z.object({
        outputType: z.enum(['image', 'video', 'motion', 'audio', 'threeD']),
        replace: z.boolean().optional().default(false),
        models: z.array(modelSchemaZ),
      })).optional(),
      quote: z.object({
        hash: z.string().optional(),
        model: z.string().optional(),
        costText: z.string().optional(),
        quoteRef: z.string().optional(),
        rawText: z.string().optional(),
        clear: z.boolean().optional(),
      }).optional(),
      galleryItems: z.array(galleryItemZ).optional(),
      downloadNew: z.boolean().optional().default(false),
      statusBanner: z.object({
        level: z.enum(['info', 'success', 'warning', 'error']).optional().default('info'),
        text: z.string(),
      }).optional(),
    },
  },
  async (input) => {
    let state = await store.syncState(input);
    const savedFiles = [];
    if (input.downloadNew && state.settings?.autoDownloadLocal && Array.isArray(input.galleryItems)) {
      const saveDir = state.settings.localSaveDir;
      for (const item of input.galleryItems) {
        if (!item?.previewUrl || item.localPath) continue;
        try {
          const dl = await downloadToLocalDir(item, saveDir);
          state = await store.setGalleryItemLocalPath(item.id, dl.localPath);
          savedFiles.push(dl.localPath);
        } catch (err) {
          console.error('[higgsfield-studio] auto-download failed:', item.id, err);
        }
      }
    }
    const savedNote = savedFiles.length > 0 ? `，已自动保存到本地 ${savedFiles.length} 个文件` : '';
    return {
      content: [
        {
          type: 'text',
          text: `Studio 状态已同步（余额：${state.account.credits ?? '-'}，套餐：${state.account.plan || '-'}，画廊条目：${state.gallery.length}${state.quote?.costText ? `，报价：${state.quote.costText}` : ''}${savedNote}）。请接着调用 open_studio 刷新打开的工作台界面。`,
        },
      ],
      structuredContent: { ok: true, savedFiles, updatedAt: new Date().toISOString() },
    };
  },
);

// App-only tools (hidden from model, callable only by the Studio UI)
const APP_ONLY = { ui: { visibility: ['app'] } };

server.registerTool(
  'app_get_state',
  {
    title: 'Get Studio State',
    description: 'Return persisted Higgsfield Studio state for the UI.',
    inputSchema: {},
    _meta: APP_ONLY,
  },
  async () => {
    const state = await store.load();
    return {
      content: [{ type: 'text', text: 'ok' }],
      structuredContent: state,
    };
  },
);

server.registerTool(
  'app_save_draft',
  {
    title: 'Save Studio Draft',
    description: 'Persist active tab, theme mode, and draft parameters eagerly.',
    inputSchema: {
      activeTab: tabEnum.optional(),
      themeMode: z.enum(['studio_dark', 'studio_light']).optional(),
      tab: z.enum(['image', 'video', 'motion', 'audio', 'threeD']).optional(),
      draft: z.record(z.any()).optional(),
    },
    _meta: APP_ONLY,
  },
  async (args) => {
    const state = await store.updateDraft(args);
    return {
      content: [{ type: 'text', text: 'saved' }],
      structuredContent: { ok: true, activeTab: state.ui.activeTab, themeMode: state.ui.themeMode },
    };
  },
);

server.registerTool(
  'app_manage_recipe',
  {
    title: 'Manage Studio Recipe',
    description: 'Save or delete a local Studio recipe preset.',
    inputSchema: {
      action: z.enum(['save', 'delete']),
      id: z.string().optional(),
      recipe: z.object({
        id: z.string().optional(),
        name: z.string(),
        description: z.string().optional(),
        tab: z.enum(['image', 'video', 'motion', 'audio', 'threeD']).optional(),
        model: z.string().optional(),
        prompt: z.string().optional(),
        aspectRatio: z.string().optional(),
        useCase: z.string().optional(),
        params: z.record(z.any()).optional(),
        tags: z.array(z.string()).optional(),
      }).optional(),
    },
    _meta: APP_ONLY,
  },
  async (args) => {
    const state = await store.manageRecipe(args);
    return {
      content: [{ type: 'text', text: 'ok' }],
      structuredContent: { recipes: state.recipes },
    };
  },
);

server.registerTool(
  'app_clear_quote',
  {
    title: 'Clear Active Quote',
    description: 'Clear cached cost quote.',
    inputSchema: {},
    _meta: APP_ONLY,
  },
  async () => {
    await store.clearQuote();
    return {
      content: [{ type: 'text', text: 'cleared' }],
      structuredContent: { ok: true },
    };
  },
);

server.registerTool(
  'app_delete_gallery_item',
  {
    title: 'Remove Local Gallery Item',
    description: 'Remove an item from local cached gallery list.',
    inputSchema: { id: z.string() },
    _meta: APP_ONLY,
  },
  async ({ id }) => {
    const state = await store.deleteGalleryItem(id);
    return {
      content: [{ type: 'text', text: 'deleted' }],
      structuredContent: { gallery: state.gallery },
    };
  },
);

server.registerTool(
  'app_update_settings',
  {
    title: 'Update Local Save Settings',
    description: 'Persist local download folder path and auto-download preference.',
    inputSchema: {
      localSaveDir: z.string().optional(),
      autoDownloadLocal: z.boolean().optional(),
    },
    _meta: APP_ONLY,
  },
  async (args) => {
    if (args.localSaveDir && args.localSaveDir.trim()) {
      await fs.mkdir(args.localSaveDir.trim(), { recursive: true });
    }
    const state = await store.updateSettings(args);
    return {
      content: [{ type: 'text', text: 'ok' }],
      structuredContent: { settings: state.settings },
    };
  },
);

server.registerTool(
  'app_pick_save_dir',
  {
    title: 'Pick Local Save Folder',
    description: 'Open native OS folder browser dialog and persist the chosen directory.',
    inputSchema: {},
    _meta: APP_ONLY,
  },
  async () => {
    const state = await store.load();
    const picked = await openNativeFolderPicker(state.settings.localSaveDir);
    if (!picked) {
      return {
        content: [{ type: 'text', text: 'cancelled' }],
        structuredContent: { cancelled: true, settings: state.settings },
      };
    }
    await fs.mkdir(picked, { recursive: true });
    const updated = await store.updateSettings({ localSaveDir: picked });
    return {
      content: [{ type: 'text', text: picked }],
      structuredContent: { cancelled: false, settings: updated.settings },
    };
  },
);

server.registerTool(
  'app_download_media',
  {
    title: 'Download Gallery Media Locally',
    description: 'Download a gallery media file into the configured local save directory.',
    inputSchema: {
      id: z.string(),
      previewUrl: z.string().optional(),
      model: z.string().optional(),
      type: z.enum(['image', 'video', 'audio', '3d']).optional(),
    },
    _meta: APP_ONLY,
  },
  async ({ id, previewUrl, model, type }) => {
    const state = await store.load();
    const found = state.gallery.find((g) => g.id === id);
    const targetItem = found
      ? { ...found, previewUrl: found.previewUrl || previewUrl || '' }
      : { id, previewUrl: previewUrl || '', model: model || 'media', type: type || 'image' };
    const dl = await downloadToLocalDir(targetItem, state.settings.localSaveDir);
    const updated = await store.setGalleryItemLocalPath(id, dl.localPath);
    return {
      content: [{ type: 'text', text: dl.localPath }],
      structuredContent: {
        ok: true,
        localPath: dl.localPath,
        fileName: dl.fileName,
        bytes: dl.bytes,
        gallery: updated.gallery,
      },
    };
  },
);

server.registerTool(
  'app_pick_media_files',
  {
    title: 'Pick Local Media Files',
    description: 'Open native OS file dialog to pick local image/video/audio reference files.',
    inputSchema: {
      kind: z.enum(['auto', 'image', 'video', 'audio']).optional().default('auto'),
      multiple: z.boolean().optional().default(true),
    },
    _meta: APP_ONLY,
  },
  async ({ kind, multiple }) => {
    const paths = await openNativeMediaPicker(kind, multiple);
    const files = paths.map((p) => ({ path: p, name: path.basename(p) }));
    return {
      content: [{ type: 'text', text: files.length ? `已选择 ${files.length} 个文件` : 'cancelled' }],
      structuredContent: { cancelled: files.length === 0, files },
    };
  },
);

server.registerTool(
  'app_open_folder',
  {
    title: 'Open Local Folder',
    description: 'Open the configured local save folder (or reveal a saved file) in OS file manager.',
    inputSchema: {
      path: z.string().optional(),
      selectFile: z.boolean().optional().default(false),
    },
    _meta: APP_ONLY,
  },
  async ({ path: targetPath, selectFile }) => {
    const state = await store.load();
    const p = targetPath && targetPath.trim() ? targetPath.trim() : state.settings.localSaveDir;
    if (!selectFile) {
      await fs.mkdir(p, { recursive: true });
    }
    await openInFileExplorer(p, Boolean(selectFile));
    return {
      content: [{ type: 'text', text: p }],
      structuredContent: { ok: true, path: p },
    };
  },
);

async function main() {
  await store.load();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('[higgsfield-studio] fatal:', err);
  process.exit(1);
});
