import { spawn } from 'node:child_process';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { fileURLToPath } from 'node:url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { StudioStateStore } from './state.mjs';
import { startMediaServer } from './media-server.mjs';
import {
  AgyBridge,
  assertSafeHttpUrl,
  detectSystemProxy,
  extractJsonValue,
  findAllToolOutputs,
  findToolOutput,
  isAllowedMediaFile,
  parseBalanceOutput,
  parseNumericCredit,
  parseVoicesOutput,
} from './agy-bridge.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PLUGIN_ROOT = path.resolve(__dirname, '..');
const APP_URI = 'ui://higgsfield-studio/app.html';
const APP_MIME = 'text/html;profile=mcp-app';

function parseArgs(argv) {
  let dataDir = path.join(PLUGIN_ROOT, '.data');
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--data-dir' && argv[i + 1]) {
      const candidate = argv[i + 1];
      if (!/^\$\{.*\}$/.test(candidate)) dataDir = candidate;
      i++;
    } else if (argv[i].startsWith('--data-dir=')) {
      const candidate = argv[i].slice('--data-dir='.length);
      if (candidate && !/^\$\{.*\}$/.test(candidate)) dataDir = candidate;
    }
  }
  return { dataDir };
}

const { dataDir } = parseArgs(process.argv.slice(2));
const store = new StudioStateStore(dataDir);
const genBridge = new AgyBridge();
const fastBridge = new AgyBridge({ maxTurns: 8 });
let mediaServer = null;
let prewarmingQuotes = false;
const jobControllers = new Map();

const PRICING_KEY_PARAMS = [
  'resolution',
  'quality',
  'output_format',
  'duration',
  'mode',
  'generate_audio',
  'bitrate_mode',
  'draft',
  'model_type',
  'tier',
];

function fmtCreditNum(num) {
  if (typeof num !== 'number' || !Number.isFinite(num)) return '';
  if (num === 0) return '0';
  if (Math.abs(num - Math.round(num)) < 0.001) return String(Math.round(num));
  return String(Number(num.toFixed(2)));
}

function buildServerPricingKey(tab, modelId, params = {}, count = 1) {
  const p = params || {};
  const parts = {
    tab,
    model: String(modelId || 'auto'),
    count: tab === 'image' || tab === 'video' ? Number(count || 1) : Number(p.batch_size || 1),
  };
  for (const key of PRICING_KEY_PARAMS) {
    if (p[key] !== undefined && p[key] !== null && p[key] !== '') {
      parts[key] = p[key];
    }
  }
  if (tab === 'audio') {
    parts.lenBucket = 0;
  }
  return JSON.stringify(parts);
}

function getModelDefaultParams(model) {
  const defaults = {};
  for (const p of model?.parameters || []) {
    if (p && p.name && p.default !== undefined) {
      defaults[p.name] = p.default;
    }
  }
  return defaults;
}

async function prewarmCatalogQuotes() {
  if (prewarmingQuotes || process.env.HIGGSFIELD_STUDIO_BRIDGE_CHILD === '1') return;
  prewarmingQuotes = true;
  try {
    const state = await store.load();
    const existing = state.quoteCache || {};
    const jobs = [];
    const seenKeys = new Set(Object.keys(existing));

    const pushJob = (tab, toolName, modelId, params) => {
      const priceKey = buildServerPricingKey(tab, modelId, params, 1);
      if (seenKeys.has(priceKey)) return;
      seenKeys.add(priceKey);
      jobs.push({ tab, toolName, modelId, params, priceKey });
    };

    // 1. Image models (defaults + resolution variants)
    for (const m of state.catalog?.image || []) {
      if (!m?.id) continue;
      const defaults = getModelDefaultParams(m);
      const base = {
        model: m.id,
        prompt: 'A cinematic minimalist studio scene',
        use_case: 'film_story',
        ...(m.aspectRatios?.[0] ? { aspect_ratio: m.aspectRatios[0] } : {}),
        ...defaults,
      };
      pushJob('image', 'estimate_image_cost', m.id, base);
      const resParam = (m.parameters || []).find((p) => p.name === 'resolution' && Array.isArray(p.options));
      if (resParam) {
        for (const opt of resParam.options) {
          pushJob('image', 'estimate_image_cost', m.id, { ...base, resolution: opt });
        }
      }
    }

    // 2. Video models (defaults, excluding edit/extension models requiring source video)
    for (const m of state.catalog?.video || []) {
      if (!m?.id) continue;
      const defaults = getModelDefaultParams(m);
      if (
        m.id.includes('edit') ||
        defaults.mode === 'video_edit' ||
        defaults.mode === 'video_extension'
      ) {
        continue;
      }
      const base = {
        model: m.id,
        prompt: 'A cinematic minimalist studio scene',
        ...(m.aspectRatios?.[0] ? { aspect_ratio: m.aspectRatios[0] } : {}),
        ...defaults,
      };
      pushJob('video', 'estimate_video_cost', m.id, base);
    }

    // 3. Audio models (defaults, excluding dubbing/translation/separation requiring input media)
    for (const m of state.catalog?.audio || []) {
      if (!m?.id) continue;
      const defaults = getModelDefaultParams(m);
      if (
        m.id.includes('dubbing') ||
        defaults.mode === 'video_translation' ||
        defaults.mode === 'stem_separation'
      ) {
        continue;
      }
      const base = {
        model: m.id,
        prompt: 'Hello, this is a preview voice line.',
        ...defaults,
      };
      pushJob('audio', 'estimate_audio_cost', m.id, base);
    }

    if (jobs.length === 0) {
      fastBridge.prewarm();
      return;
    }

    // Group by toolName and run batches of 6 in parallel within a single turn
    const byTool = new Map();
    for (const j of jobs) {
      if (!byTool.has(j.toolName)) byTool.set(j.toolName, []);
      byTool.get(j.toolName).push(j);
    }

    for (const [toolName, toolJobs] of byTool.entries()) {
      for (let i = 0; i < toolJobs.length; i += 6) {
        const chunk = toolJobs.slice(i, i + 6);
        const prompt = [
          `In ONE single turn, call higgsfield_mcp tool "${toolName}" in PARALLEL for ALL items below (one tool call per item, context: "Batch price prewarm"):`,
          ...chunk.map((item, idx) => `${idx + 1}. params: ${JSON.stringify(item.params)}`),
          'After all tool calls finish, reply ONLY with "DONE".',
        ].join('\n');

        let res;
        try {
          res = await fastBridge.enqueue(prompt, { priority: 'low', timeoutMs: 55_000 });
        } catch {
          continue;
        }
        if (res.status !== 'SUCCESS' || !Array.isArray(res.toolCalls) || res.toolCalls.length === 0) {
          continue;
        }
        const matchedToolCalls = res.toolCalls.filter((t) => t.name && t.name.includes(toolName) && !t.error);
        const usedIndices = new Set();
        const entriesToSave = {};

        for (let tcIdx = 0; tcIdx < matchedToolCalls.length; tcIdx++) {
          const tc = matchedToolCalls[tcIdx];
          const argObj =
            tc.parameters?.params && typeof tc.parameters.params === 'object'
              ? tc.parameters.params
              : tc.parameters || {};
          let targetIdx = chunk.findIndex((item, cIdx) => {
            if (usedIndices.has(cIdx)) return false;
            if (String(argObj.model || '') !== item.modelId) return false;
            for (const k of ['resolution', 'quality', 'duration', 'mode', 'model_type']) {
              if (item.params[k] !== undefined && argObj[k] !== undefined && String(argObj[k]) !== String(item.params[k])) {
                return false;
              }
            }
            return true;
          });
          if (targetIdx < 0 && matchedToolCalls.length === chunk.length && !usedIndices.has(tcIdx)) {
            targetIdx = tcIdx;
          }
          if (targetIdx < 0) continue;
          usedIndices.add(targetIdx);
          const item = chunk[targetIdx];
          const raw = typeof tc.output === 'string' ? tc.output : JSON.stringify(tc.output || '');
          const parsed = parseNumericCredit(raw);
          if (parsed.numericCost !== null) {
            entriesToSave[item.priceKey] = {
              costText: parsed.costText,
              numericCost: parsed.numericCost,
              quoteRef: parsed.quoteRef || '',
              model: item.modelId,
              rawText: String(raw).slice(0, 800),
            };
          }
        }

        if (Object.keys(entriesToSave).length > 0) {
          await store.setQuoteCacheEntries(entriesToSave);
        }
      }
    }
  } catch (err) {
    console.error('[higgsfield-studio] quote prewarm error:', err);
  } finally {
    prewarmingQuotes = false;
  }
}

function withMediaInfo(stateObj) {
  return {
    ...stateObj,
    mediaBaseUrl: mediaServer?.baseUrl || '',
    mediaToken: mediaServer?.token || '',
  };
}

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
    description: 'Adaptive-theme visual workbench for Higgsfield MCP',
    mimeType: APP_MIME,
    _meta: RESOURCE_META,
  },
  async () => {
    const htmlPath = getHtmlPath();
    let html;
    try {
      html = await fs.readFile(htmlPath, 'utf8');
    } catch (err) {
      const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      html = `<!doctype html><html><body style="background:#09090B;color:#FAFAFA;font-family:system-ui;padding:24px"><h2>Higgsfield Studio UI 未找到</h2><p>无法读取 ${esc(htmlPath)}</p><pre>${esc(err)}</pre></body></html>`;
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

async function downloadToLocalDir(item, saveDir, signal) {
  const url = assertSafeHttpUrl(item?.previewUrl);
  if (signal?.aborted) throw new Error('DOWNLOAD_CANCELLED');
  await fs.mkdir(saveDir, { recursive: true });
  const datePart = (item.createdAt ? item.createdAt.slice(0, 10) : new Date().toISOString().slice(0, 10)).replace(/[^0-9]/g, '').slice(0, 8) || new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const ext = inferExtension(url, '', item.type);
  const rawId = String(item.id || 'item');
  const idCore = rawId.includes(':') ? rawId.split(':').pop() || rawId : rawId;
  const fileName = `${datePart}_${safeSegment(item.model, item.type)}_${safeSegment(idCore.slice(0, 10), 'item')}${ext}`;
  const targetPath = path.join(saveDir, fileName);
  const tmpPath = `${targetPath}.tmp-${process.pid}-${Date.now()}`;

  const curlBin = process.platform === 'win32' ? 'curl.exe' : 'curl';
  const proxyUrl = await detectSystemProxy();
  let downloaded = false;

  try {
    const args = ['-fsSL', '--proto', '=https,http', '--proto-redir', '=https', '--connect-timeout', '15', '--max-time', '180', '--retry', '2'];
    if (proxyUrl) args.push('--proxy', proxyUrl);
    args.push('-o', tmpPath, '--', url);
    await new Promise((resolve, reject) => {
      const child = spawn(curlBin, args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
      const errDec = new StringDecoder('utf8');
      let stderr = '';
      const onAbort = () => {
        try { child.kill('SIGTERM'); } catch {}
        reject(new Error('DOWNLOAD_CANCELLED'));
      };
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
      const cleanup = () => {
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onAbort);
      };
      const timer = setTimeout(() => {
        cleanup();
        try { child.kill('SIGTERM'); } catch {}
        reject(new Error('curl download timed out'));
      }, 190_000);
      timer.unref?.();
      child.stderr.on('data', (d) => (stderr += errDec.write(d)));
      child.on('error', (err) => {
        cleanup();
        reject(err);
      });
      child.on('close', (code) => {
        cleanup();
        stderr += errDec.end();
        if (signal?.aborted) reject(new Error('DOWNLOAD_CANCELLED'));
        else if (code === 0) resolve();
        else reject(new Error(stderr.trim() || `curl exit ${code}`));
      });
    });
    const st = await fs.stat(tmpPath);
    if (st.size > 0) downloaded = true;
  } catch (curlErr) {
    await fs.rm(tmpPath, { force: true }).catch(() => {});
    if (curlErr?.message === 'DOWNLOAD_CANCELLED' || signal?.aborted) {
      throw new Error('DOWNLOAD_CANCELLED');
    }
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => controller.abort(), 180_000);
    try {
      const resp = await fetch(url, { signal: controller.signal });
      if (!resp.ok) throw new Error(`下载失败：HTTP ${resp.status}`);
      const buf = Buffer.from(await resp.arrayBuffer());
      if (buf.length === 0) throw new Error('下载内容为空');
      await fs.writeFile(tmpPath, buf);
      downloaded = true;
    } catch (fetchErr) {
      await fs.rm(tmpPath, { force: true }).catch(() => {});
      if (signal?.aborted) throw new Error('DOWNLOAD_CANCELLED');
      throw new Error(`下载失败：${curlErr?.message || ''} / ${fetchErr?.message || fetchErr}`);
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
    }
  }

  if (!downloaded) {
    await fs.rm(tmpPath, { force: true }).catch(() => {});
    throw new Error('下载失败：未写入有效文件');
  }

  try {
    await fs.rename(tmpPath, targetPath);
  } catch {
    await fs.copyFile(tmpPath, targetPath);
    await fs.rm(tmpPath, { force: true }).catch(() => {});
  }
  const finalStat = await fs.stat(targetPath);
  return { localPath: targetPath, fileName, bytes: finalStat.size };
}

function runCommandCapture(cmd, args, envExtra = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      env: { ...process.env, ...envExtra },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: false,
    });
    const outDec = new StringDecoder('utf8');
    const errDec = new StringDecoder('utf8');
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += outDec.write(d)));
    child.stderr.on('data', (d) => (stderr += errDec.write(d)));
    child.on('error', reject);
    child.on('close', (code) => {
      stdout += outDec.end();
      stderr += errDec.end();
      resolve({ code, stdout: stdout.trim(), stderr: stderr.trim() });
    });
  });
}

async function openNativeFolderPicker(initialDir) {
  if (process.platform === 'win32') {
    const psScript = [
      'Add-Type -AssemblyName System.Windows.Forms',
      '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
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
    const startDir =
      initialDir && typeof initialDir === 'string' && fsSync.existsSync(initialDir)
        ? initialDir
        : os.homedir();
    const { code, stdout } = await runCommandCapture('osascript', [
      '-e', 'on run argv',
      '-e', 'activate',
      '-e', 'POSIX path of (choose folder with prompt "Select Higgsfield Studio local save folder" default location (POSIX file (item 1 of argv)))',
      '-e', 'end run',
      '--',
      startDir,
    ]);
    if (code !== 0 || !stdout) return null;
    return stdout.length > 1 ? stdout.replace(/\/$/, '') : stdout;
  }
  throw new Error('当前系统暂不支持弹窗选择，请直接输入文件夹路径。');
}

async function openNativeMediaPicker(kind = 'auto', multiple = true) {
  if (process.platform === 'win32') {
    const filterMap = {
      image: '图片文件|*.png;*.jpg;*.jpeg;*.webp;*.gif;*.bmp|所有文件|*.*',
      video: '视频文件|*.mp4;*.mov;*.webm;*.mkv;*.avi|所有文件|*.*',
      audio: '音频文件|*.mp3;*.wav;*.m4a;*.ogg;*.flac;*.aac|所有文件|*.*',
      auto: '媒体文件|*.png;*.jpg;*.jpeg;*.webp;*.gif;*.bmp;*.mp4;*.mov;*.webm;*.mkv;*.avi;*.mp3;*.wav;*.m4a;*.ogg;*.flac;*.aac|图片|*.png;*.jpg;*.jpeg;*.webp;*.gif;*.bmp|视频|*.mp4;*.mov;*.webm;*.mkv;*.avi|音频|*.mp3;*.wav;*.m4a;*.ogg;*.flac;*.aac|所有文件|*.*',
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
    const utiMap = {
      image: '{"public.image"}',
      video: '{"public.movie"}',
      audio: '{"public.audio"}',
      auto: '{"public.image", "public.movie", "public.audio"}',
    };
    const utiClause = `of type ${utiMap[kind] || utiMap.auto}`;
    const script = multiple
      ? `activate\nset fs to choose file with prompt "Select local reference media" ${utiClause} with multiple selections allowed\nset out to ""\nrepeat with f in fs\nset out to out & POSIX path of f & linefeed\nend repeat\nreturn out`
      : `activate\nreturn POSIX path of (choose file with prompt "Select local reference media" ${utiClause})`;
    const { code, stdout } = await runCommandCapture('osascript', ['-e', script]);
    return code === 0 && stdout
      ? stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
      : [];
  }
  throw new Error('当前系统暂不支持原生文件选择器。');
}

async function openInFileExplorer(targetPath, selectFile = false) {
  if (process.platform === 'win32') {
    const winPath = path.win32.resolve(targetPath).replace(/"/g, '');
    const child = selectFile
      ? spawn('explorer.exe', [`/select,"${winPath}"`], {
          detached: true,
          stdio: 'ignore',
          windowsVerbatimArguments: true,
        })
      : spawn('explorer.exe', [winPath], { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
    return;
  }
  if (process.platform === 'darwin') {
    const args = selectFile ? ['-R', targetPath] : [targetPath];
    const child = spawn('open', args, { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
    return;
  }
  const child = spawn('xdg-open', [selectFile ? path.dirname(targetPath) : targetPath], {
    detached: true,
    stdio: 'ignore',
  });
  child.on('error', () => {});
  child.unref();
}

const tabEnum = z.enum(['image', 'video', 'motion', 'audio', 'threeD', 'audio3d', 'workbenches', 'gallery']);

// Primary entrypoint tool (opens in aux_pane with hidden floating composer, or global sidebar)
server.registerTool(
  'open_studio',
  {
    title: 'Higgsfield Studio',
    description: 'Open or refresh the Higgsfield Studio adaptive-theme workbench in the side pane or sidebar.',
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
        structuredContent: withMediaInfo(state),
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
    const sanitizedInput = {
      ...input,
      galleryItems: Array.isArray(input.galleryItems)
        ? input.galleryItems.map(({ localPath: _drop, ...rest }) => rest)
        : undefined,
    };
    let state = await store.syncState(sanitizedInput);
    const savedFiles = [];
    if (input.downloadNew && state.settings?.autoDownloadLocal && Array.isArray(sanitizedInput.galleryItems)) {
      const saveDir = state.settings.localSaveDir;
      for (const item of sanitizedInput.galleryItems) {
        if (!item?.previewUrl) continue;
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
    if (process.env.HIGGSFIELD_STUDIO_BRIDGE_CHILD !== '1') {
      fastBridge.prewarm();
    }
    return {
      content: [{ type: 'text', text: 'ok' }],
      structuredContent: {
        ...withMediaInfo(state),
        prewarmingQuotes,
        bridgeStatus: { fast: fastBridge.getStatus(), gen: genBridge.getStatus() },
      },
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
      themeMode: z.enum(['auto', 'studio_dark', 'studio_light']).optional(),
      language: z.enum(['auto', 'zh', 'en']).optional(),
      tab: z.enum(['image', 'video', 'motion', 'audio', 'threeD']).optional(),
      draft: z.record(z.any()).optional(),
    },
    _meta: APP_ONLY,
  },
  async (args) => {
    const state = await store.updateDraft(args);
    return {
      content: [{ type: 'text', text: 'saved' }],
      structuredContent: { ok: true, activeTab: state.ui.activeTab, themeMode: state.ui.themeMode, language: state.ui.language },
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
      structuredContent: { gallery: state.gallery, hiddenIds: state.hiddenIds },
    };
  },
);

server.registerTool(
  'app_restore_hidden_gallery',
  {
    title: 'Restore Hidden Gallery Items',
    description: 'Clear local hidden gallery IDs so previously removed cloud items can be synced again.',
    inputSchema: {},
    _meta: APP_ONLY,
  },
  async () => {
    const state = await store.restoreHiddenItems();
    return {
      content: [{ type: 'text', text: 'restored' }],
      structuredContent: { ok: true, hiddenIds: state.hiddenIds },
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
    const cleaned = {
      ...args,
      localSaveDir: typeof args.localSaveDir === 'string' ? args.localSaveDir.trim() : args.localSaveDir,
    };
    if (cleaned.localSaveDir) {
      await fs.mkdir(cleaned.localSaveDir, { recursive: true });
    }
    const state = await store.updateSettings(cleaned);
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

// Helper: copy text to OS clipboard reliably (bypasses iframe clipboard restrictions)
async function copyToOsClipboard(text) {
  const str = String(text ?? '');
  if (process.platform === 'win32') {
    return new Promise((resolve, reject) => {
      const child = spawn('powershell.exe', ['-NoProfile', '-STA', '-Command', '[Console]::InputEncoding = [System.Text.Encoding]::UTF8; $t = [Console]::In.ReadToEnd(); Set-Clipboard -Value $t'], {
        stdio: ['pipe', 'ignore', 'pipe'],
        windowsHide: true,
      });
      let stderr = '';
      child.stderr.on('data', (d) => (stderr += d.toString('utf8')));
      child.on('error', reject);
      child.on('close', (code) => {
        if (code === 0) resolve();
        else reject(new Error(stderr.trim() || `clipboard exit ${code}`));
      });
      child.stdin.write(str, 'utf8');
      child.stdin.end();
    });
  }
  const cmd = process.platform === 'darwin' ? 'pbcopy' : 'xclip';
  const args = process.platform === 'darwin' ? [] : ['-selection', 'clipboard'];
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { stdio: ['pipe', 'ignore', 'ignore'] });
    child.on('error', reject);
    child.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`clipboard exit ${code}`))));
    child.stdin.write(str, 'utf8');
    child.stdin.end();
  });
}

// Helper: normalize models_explore JSON items
function normalizeCatalogItems(rawItems, defaultOutputType) {
  if (!Array.isArray(rawItems)) return [];
  return rawItems
    .filter((m) => m && typeof m.id === 'string')
    .map((m) => ({
      id: m.id,
      name: String(m.name || m.id),
      provider: String(m.provider_name || m.provider || 'Higgsfield'),
      outputType: String(m.output_type || m.outputType || defaultOutputType),
      description: String(m.description || ''),
      aspectRatios: Array.isArray(m.aspect_ratios) ? m.aspect_ratios : Array.isArray(m.aspectRatios) ? m.aspectRatios : [],
      parameters: Array.isArray(m.parameters)
        ? m.parameters.map((p) => ({
            name: String(p.name || ''),
            type: String(p.type || 'string'),
            required: p.required ? String(p.required) : undefined,
            description: p.description ? String(p.description) : undefined,
            options: Array.isArray(p.options) ? p.options : undefined,
            default: p.default,
            min: typeof p.min === 'number' ? p.min : undefined,
            max: typeof p.max === 'number' ? p.max : undefined,
            nullable: typeof p.nullable === 'boolean' ? p.nullable : undefined,
          }))
        : [],
      mediaRoles: Array.isArray(m.mediaRoles)
        ? m.mediaRoles
        : Array.isArray(m.medias)
          ? Array.from(new Set(m.medias.flatMap((md) => (Array.isArray(md.roles) ? md.roles : []))))
          : [],
      mediaDescription: Array.isArray(m.medias)
        ? m.medias.map((md) => md.description).filter(Boolean).join(' ')
        : m.mediaDescription || '',
      tags: Array.isArray(m.tags) ? m.tags : [],
      supportsUnlim: Boolean(m.supports_unlim || m.supportsUnlim),
      supportsFreeGens: Boolean(m.supports_free_gens || m.supportsFreeGens),
      purpose: String(m.purpose || ''),
    }));
}

function parseCsvLine(line) {
  const fields = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      fields.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  fields.push(cur);
  return fields;
}

function normalizeTimestampToIso(val) {
  if (val === undefined || val === null || val === '') return new Date().toISOString();
  if (typeof val === 'number' && Number.isFinite(val)) {
    const ms = val > 1e12 ? val : val * 1000;
    return new Date(ms).toISOString();
  }
  const s = String(val).trim();
  if (/^\d+(?:\.\d+)?$/.test(s)) {
    const n = Number(s);
    if (Number.isFinite(n) && n > 1e8) {
      const ms = n > 1e12 ? n : n * 1000;
      return new Date(ms).toISOString();
    }
  }
  return s;
}

function parseToonItemsTable(rawText) {
  const text = String(rawText || '');
  const match = text.match(/items\[\d+\]\{([^}]+)\}:\s*\r?\n([\s\S]*)/);
  if (!match) return [];
  const cols = match[1].split(',').map((c) => c.trim()).filter(Boolean);
  const lines = match[2].split(/\r?\n/);
  const rows = [];
  for (const line of lines) {
    if (!line.trim()) break;
    if (!/^\s+/.test(line)) break; // Stop at next_cursor: or non-indented metadata
    const vals = parseCsvLine(line.trim());
    if (vals.length < 2) continue;
    const obj = {};
    cols.forEach((col, idx) => {
      obj[col] = vals[idx] !== undefined ? vals[idx].trim() : '';
    });
    rows.push(obj);
  }
  return rows;
}

function normalizeGenerationItems(rawText, fallbackType = 'image', fallbackModel = 'auto', fallbackPrompt = '') {
  const toonRows = parseToonItemsTable(rawText);
  const parsed = toonRows.length > 0 ? toonRows : extractJsonValue(rawText);
  const items = [];
  const pushCandidate = (c) => {
    if (!c || typeof c !== 'object') return;
    const id = String(c.id || c.job_id || c.jobId || '');
    const url = String(
      c.previewUrl ||
        c.preview_url ||
        c.result_url ||
        c.url ||
        c.video_url ||
        c.audio_url ||
        c.image_url ||
        (Array.isArray(c.results) && c.results[0]?.url) ||
        (Array.isArray(c.outputs) && (c.outputs[0]?.url || c.outputs[0])) ||
        (c.result && typeof c.result === 'object' ? c.result.url : '') ||
        '',
    );
    if (!id && !url) return;
    const tRaw = String(c.type || c.output_type || c.media_type || fallbackType).toLowerCase();
    const inferredType =
      tRaw.includes('video') || /\.(mp4|webm|mov)(\?|$)/i.test(url)
        ? 'video'
        : tRaw.includes('audio') || /\.(mp3|wav|m4a|ogg|flac)(\?|$)/i.test(url)
          ? 'audio'
          : tRaw.includes('3d') || /\.(glb|gltf|obj)(\?|$)/i.test(url)
            ? '3d'
            : 'image';
    items.push({
      id: id || `hf-${Date.now()}-${items.length}`,
      type: inferredType,
      model: String(c.model || c.model_id || fallbackModel || 'auto'),
      status: String(c.status || 'completed'),
      prompt: String(c.prompt || fallbackPrompt || ''),
      previewUrl: /^https?:\/\//i.test(url) ? url : '',
      aspectRatio: String(c.aspect_ratio || c.aspectRatio || ''),
      createdAt: normalizeTimestampToIso(c.created_at || c.createdAt),
      params: c.params && typeof c.params === 'object' ? c.params : {},
      source: 'antigravity',
    });
  };

  if (Array.isArray(parsed)) {
    parsed.forEach(pushCandidate);
  } else if (parsed && typeof parsed === 'object') {
    for (const k of ['items', 'jobs', 'generations', 'results', 'outputs', 'data']) {
      if (Array.isArray(parsed[k])) {
        parsed[k].forEach(pushCandidate);
      }
    }
    if (items.length === 0) pushCandidate(parsed);
  }

  // Fallback regex for CloudFront/HTTP media URLs in plain text output
  if (items.length === 0 && typeof rawText === 'string') {
    const urls = Array.from(new Set(rawText.match(/https:\/\/[^\s"'<>)]+\.(?:png|jpg|jpeg|webp|gif|mp4|webm|mov|mp3|wav|m4a|ogg|glb)(?:\?[^\s"'<>)]*)?/gi) || []));
    const uuid = (rawText.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i) || [])[0];
    urls.forEach((url, idx) => {
      const inferredType = /\.(mp4|webm|mov)(\?|$)/i.test(url)
        ? 'video'
        : /\.(mp3|wav|m4a|ogg)(\?|$)/i.test(url)
          ? 'audio'
          : /\.(glb)(\?|$)/i.test(url)
            ? '3d'
            : 'image';
      items.push({
        id: uuid ? (urls.length > 1 ? `${uuid}-${idx}` : uuid) : `hf-${Date.now()}-${idx}`,
        type: inferredType,
        model: fallbackModel || 'auto',
        status: 'completed',
        prompt: fallbackPrompt || '',
        previewUrl: url,
        aspectRatio: '',
        createdAt: new Date().toISOString(),
        params: {},
        source: 'antigravity',
      });
    });
  }
  return items;
}

async function resolveLocalMediasInParams(params, onStage, opts = {}) {
  if (!params || !Array.isArray(params.medias) || params.medias.length === 0) {
    return params;
  }
  const hasLocal = params.medias.some((m) => typeof m?.value === 'string' && m.value.startsWith('local:'));
  if (!hasLocal) return params;
  if (onStage) await onStage('uploading', '正在静默上传本地参考文件...');
  const nextMedias = [];
  for (const m of params.medias) {
    if (opts.signal?.aborted) throw new Error('JOB_CANCELLED_LOCAL');
    if (typeof m?.value === 'string' && m.value.startsWith('local:')) {
      const localPath = m.value.slice(6);
      const mediaId = await fastBridge.uploadLocalFile(localPath, opts);
      nextMedias.push({ role: m.role, value: mediaId });
    } else {
      nextMedias.push(m);
    }
  }
  return { ...params, medias: nextMedias };
}

server.registerTool(
  'app_estimate_cost',
  {
    title: 'Estimate Credit Cost (Direct)',
    description: 'Directly estimate credit cost via official higgsfield_mcp through local agy CLI bridge.',
    inputSchema: {
      outputType: z.enum(['image', 'video', 'motion', 'audio']),
      hash: z.string().optional().default(''),
      priceKey: z.string().optional().default(''),
      params: z.record(z.any()),
      force: z.boolean().optional().default(false),
      priority: z.enum(['high', 'low']).optional().default('low'),
      allowLocalUpload: z.boolean().optional().default(false),
    },
    _meta: APP_ONLY,
  },
  async ({ outputType, hash, priceKey, params, force, priority, allowLocalUpload }) => {
    const state = await store.load();
    if (!force && priceKey && state.quoteCache?.[priceKey]) {
      const cached = state.quoteCache[priceKey];
      return {
        content: [{ type: 'text', text: cached.costText || 'cached' }],
        structuredContent: { ok: true, cached: true, entry: cached, priceKey },
      };
    }

    const toolName =
      outputType === 'image'
        ? 'estimate_image_cost'
        : outputType === 'audio'
          ? 'estimate_audio_cost'
          : 'estimate_video_cost';

    let resolvedParams = { ...params };
    if (Array.isArray(resolvedParams.medias)) {
      const hasLocal = resolvedParams.medias.some((m) => typeof m?.value === 'string' && m.value.startsWith('local:'));
      if (hasLocal) {
        if (allowLocalUpload) {
          resolvedParams = await resolveLocalMediasInParams(resolvedParams);
        } else {
          // Skip unuploaded local files during silent background quoting
          resolvedParams.medias = resolvedParams.medias.filter(
            (m) => !(typeof m?.value === 'string' && m.value.startsWith('local:')),
          );
          if (resolvedParams.medias.length === 0) delete resolvedParams.medias;
        }
      }
    }

    const prompt = [
      `Call higgsfield_mcp tool "${toolName}" ONCE with context: "Estimate credit cost" and params: ${JSON.stringify(resolvedParams)}.`,
      `After calling the tool, reply ONLY with "OK".`,
    ].join('\n');

    const res = await fastBridge.enqueue(prompt, { priority, timeoutMs: 42_000 });
    if (res.status === 'SKIPPED') {
      return {
        content: [{ type: 'text', text: 'skipped' }],
        structuredContent: { ok: false, skipped: true },
      };
    }
    const quoteTc = (res.toolCalls || []).find((t) => t.name && t.name.includes(toolName));
    if (res.status !== 'SUCCESS' || quoteTc?.error) {
      const errMsg = String(quoteTc?.error || res.error || res.response || '估价请求失败').slice(0, 220);
      return {
        content: [{ type: 'text', text: '按实际计费' }],
        structuredContent: {
          ok: true,
          cached: false,
          unquotable: true,
          costText: '按实际计费',
          reason: errMsg,
          priceKey,
          entry: null,
          numericCost: null,
        },
      };
    }
    const raw = findToolOutput(res.toolCalls, toolName) || res.response || '';
    if (!raw) {
      throw new Error('估价请求返回为空');
    }
    const parsed = parseNumericCredit(raw);
    const modelId = String(resolvedParams.model || 'auto');

    if (parsed.numericCost !== null && priceKey) {
      const batchSave = {
        [priceKey]: {
          costText: parsed.costText,
          numericCost: parsed.numericCost,
          quoteRef: parsed.quoteRef,
          model: modelId,
          rawText: String(raw).slice(0, 800),
        },
      };
      if (outputType === 'image' || outputType === 'video') {
        try {
          const parsedKey = JSON.parse(priceKey);
          const cnt = Number(parsedKey?.count || 1);
          if (Number.isFinite(cnt) && cnt > 1) {
            const unitKey = JSON.stringify({ ...parsedKey, count: 1 });
            if (!state.quoteCache?.[unitKey]) {
              const unitCost = Number((parsed.numericCost / cnt).toFixed(4));
              batchSave[unitKey] = {
                costText: `${fmtCreditNum(unitCost)} 积分`,
                numericCost: unitCost,
                quoteRef: '',
                model: modelId,
                rawText: String(raw).slice(0, 800),
              };
            }
          }
        } catch {}
      }
      await store.setQuoteCacheEntries(batchSave);
    }
    if (parsed.numericCost !== null) {
      await store.syncState({
        quote: {
          hash: hash || '',
          model: modelId,
          costText: parsed.costText,
          quoteRef: parsed.quoteRef,
          rawText: String(raw).slice(0, 800),
        },
      });
    }
    const latest = await store.load();
    return {
      content: [{ type: 'text', text: parsed.costText }],
      structuredContent: {
        ok: true,
        cached: false,
        unquotable: Boolean(parsed.unquotable),
        costText: parsed.costText,
        reason: parsed.reason || '',
        priceKey,
        entry: parsed.numericCost !== null && priceKey ? latest.quoteCache?.[priceKey] : null,
        quote: latest.quote,
        numericCost: parsed.numericCost,
      },
    };
  },
);

server.registerTool(
  'app_submit_action',
  {
    title: 'Submit Direct Generation / Action',
    description: 'Submit image/video/motion/audio/3D generation, voice_change, or execute_preset directly in background via agy CLI.',
    inputSchema: {
      kind: z.enum(['generate', 'voice_change', 'execute_preset']),
      outputType: z.enum(['image', 'video', 'motion', 'audio', 'threeD', '3d']).optional(),
      params: z.record(z.any()).optional().default({}),
      label: z.string().optional().default(''),
      presetSource: z.enum(['viral', 'marketing_studio', 'genjutsu', 'isekai']).optional(),
      presetId: z.string().optional(),
      inputs: z.record(z.any()).optional(),
      batchCount: z.number().int().min(1).max(4).optional().default(1),
    },
    _meta: APP_ONLY,
  },
  async ({ kind, outputType, params, label, presetSource, presetId, inputs, batchCount }) => {
    const jobId = `job-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const modelId = String(params?.model || (kind === 'voice_change' ? 'voice_change' : presetId || 'auto'));
    const jobLabel = label || (kind === 'voice_change' ? '变声处理' : kind === 'execute_preset' ? `特效 ${presetId}` : `生成 ${modelId}`);
    const normalizedType = outputType === 'threeD' ? '3d' : outputType || 'image';

    const ctrl = {
      cancelled: false,
      submittedToCloud: false,
      phase: 'countdown',
      abortController: new AbortController(),
    };
    jobControllers.set(jobId, ctrl);

    await store.upsertActiveJob({
      jobId,
      kind: normalizedType,
      label: jobLabel,
      model: modelId,
      status: 'countdown',
      submittedToCloud: false,
      message: '3 秒后提交云端（点「撤销」可取消，0 扣费）',
      startedAt: new Date().toISOString(),
    });

    // Run asynchronously so UI stays completely responsive during long video renders
    (async () => {
      try {
        // Stage 1: 3-second undo grace period before uploading or sending to cloud
        await new Promise((resolve) => {
          const t = setTimeout(resolve, 3000);
          ctrl.abortController.signal.addEventListener(
            'abort',
            () => {
              clearTimeout(t);
              resolve();
            },
            { once: true },
          );
        });
        if (ctrl.cancelled) {
          await store.upsertActiveJob({
            jobId,
            status: 'cancelled',
            submittedToCloud: false,
            message: '已撤销，未提交云端（0 扣费）',
          });
          return;
        }

        // Stage 2: Upload any local reference media (still cancellable with 0 credits spent)
        ctrl.phase = 'uploading';
        let resolvedParams = await resolveLocalMediasInParams(
          params || {},
          async (st, msg) => {
            if (ctrl.cancelled) throw new Error('JOB_CANCELLED_LOCAL');
            await store.upsertActiveJob({ jobId, status: st, submittedToCloud: false, message: msg });
          },
          { signal: ctrl.abortController.signal, taskId: jobId },
        );
        if (ctrl.cancelled) throw new Error('JOB_CANCELLED_LOCAL');

        let resolvedInputs = inputs ? { ...inputs } : undefined;
        if (kind === 'execute_preset' && resolvedInputs) {
          for (const [k, v] of Object.entries(resolvedInputs)) {
            if (Array.isArray(v)) {
              const outArr = [];
              for (const entry of v) {
                if (ctrl.cancelled) throw new Error('JOB_CANCELLED_LOCAL');
                if (typeof entry === 'string' && entry.startsWith('local:')) {
                  await store.upsertActiveJob({ jobId, status: 'uploading', submittedToCloud: false, message: '正在静默上传特效素材...' });
                  outArr.push(await fastBridge.uploadLocalFile(entry.slice(6), { signal: ctrl.abortController.signal, taskId: jobId }));
                } else {
                  outArr.push(entry);
                }
              }
              resolvedInputs[k] = outArr;
            }
          }
        }

        // For voice_change, allow local video path auto-upload via params.video_id
        if (kind === 'voice_change' && typeof resolvedParams.video_id === 'string' && resolvedParams.video_id.startsWith('local:')) {
          await store.upsertActiveJob({ jobId, status: 'uploading', submittedToCloud: false, message: '正在上传源视频...' });
          resolvedParams.video_id = await fastBridge.uploadLocalFile(resolvedParams.video_id.slice(6), { signal: ctrl.abortController.signal, taskId: jobId });
        }

        if (ctrl.cancelled) throw new Error('JOB_CANCELLED_LOCAL');

        // Stage 3: Queue for dedicated generation bridge lane (only mark submittedToCloud right before stdin write)
        ctrl.phase = 'queued';
        ctrl.submittedToCloud = false;
        await store.upsertActiveJob({
          jobId,
          status: 'queued',
          submittedToCloud: false,
          message: '排队等待提交云端（此刻取消 0 扣费）...',
        });

        let prompt;
        let expectedToolRe = /generate_/i;
        if (kind === 'voice_change') {
          expectedToolRe = /voice_change/i;
          prompt = [
            `Call higgsfield_mcp tool "voice_change" with params: ${JSON.stringify(resolvedParams)}.`,
            `If it returns pending job ID(s), call "jobs_wait" until completed.`,
            `Then call "balance".`,
            `Finally reply with ONLY a JSON object: ${JSON.stringify({ items: [{ id: '...', type: 'video', model: 'voice_change', status: 'completed', previewUrl: 'https://...', prompt: '' }], credits: 0, plan: '', message: '' })} (replace placeholders with actual values; use null for unknown credits).`,
            `If any error or rejection occurs, reply with ONLY JSON: {"error":"<exact message>"}.`,
          ].join('\n');
        } else if (kind === 'execute_preset') {
          expectedToolRe = /execute_preset/i;
          prompt = [
            `Call higgsfield_mcp tool "execute_preset" with:`,
            JSON.stringify({ source: presetSource, preset_id: presetId, inputs: resolvedInputs || {} }),
            `If it returns pending job ID(s), call "jobs_wait" until completed.`,
            `Then call "balance".`,
            `Finally reply with ONLY a JSON object: {"items":[{"id":"...","type":"video","model":${JSON.stringify(String(presetId || 'preset'))},"status":"completed","previewUrl":"https://...","prompt":""}],"credits":<number|null>,"plan":"<string>","message":"<short summary>"}.`,
            `If any error or rejection occurs, reply with ONLY JSON: {"error":"<exact message>"}.`,
          ].join('\n');
        } else if (normalizedType === 'audio' && batchCount > 1) {
          expectedToolRe = /generate_audio_batch/i;
          const reqs = Array.from({ length: batchCount }, (_, i) => ({
            index: i,
            params: { ...resolvedParams, count: 1 },
          }));
          prompt = [
            `Call higgsfield_mcp tool "generate_audio_batch" with:`,
            `context: "Generate audio variations from Higgsfield Studio UI"`,
            `requests: ${JSON.stringify(reqs)}`,
            `IMPORTANT: If the user opted into use_unlim/use_free_gens and it is rejected, DO NOT retry on paid credits — return {"error":"<rejection reason>"}.`,
            `After submitting, call "jobs_wait" for the returned job IDs until terminal.`,
            `Then call "balance".`,
            `Finally reply with ONLY a JSON object: {"items":[{"id":"...","type":"audio","model":${JSON.stringify(modelId)},"status":"completed","previewUrl":"https://...","prompt":${JSON.stringify(String(resolvedParams.prompt || ''))}}],"credits":<number|null>,"plan":"<string>","message":"<short summary>"}.`,
          ].join('\n');
        } else {
          const genTool =
            normalizedType === 'image'
              ? 'generate_image'
              : normalizedType === 'audio'
                ? 'generate_audio'
                : normalizedType === '3d'
                  ? 'generate_3d'
                  : 'generate_video';
          expectedToolRe = new RegExp(genTool, 'i');
          const cleanParams = { ...resolvedParams };
          if (normalizedType === 'audio') delete cleanParams.count;
          prompt = [
            `Call higgsfield_mcp tool "${genTool}" with:`,
            `context: "Generate media from Higgsfield Studio UI"`,
            `params: ${JSON.stringify(cleanParams)}`,
            `IMPORTANT: Respect explicit use_unlim / use_free_gens / use_free_upscale flags. If rejected, DO NOT retry on paid credits — return {"error":"<exact rejection reason>"}.`,
            `If the tool returns pending job ID(s), call "jobs_wait" until terminal (completed or failed) and fetch final output URL(s).`,
            `Then call "balance".`,
            `Finally reply with ONLY a JSON object: {"items":[{"id":"...","type":${JSON.stringify(normalizedType === 'motion' ? 'video' : normalizedType)},"model":${JSON.stringify(modelId)},"status":"completed","previewUrl":"https://...","aspectRatio":${JSON.stringify(String(cleanParams.aspect_ratio || ''))},"prompt":${JSON.stringify(String(cleanParams.prompt || ''))}}],"credits":<number|null>,"plan":"<string>","message":"<short summary>"}.`,
            `If any error occurs, reply with ONLY JSON: {"error":"<exact message>"}.`,
          ].join('\n');
        }

        const hasBenefitFlag = Boolean(
          resolvedParams?.use_unlim === true ||
          resolvedParams?.use_free_gens === true ||
          resolvedParams?.use_free_upscale === true,
        );
        const benefitGuard = hasBenefitFlag
          ? {
              active: true,
              flags: {
                use_unlim: resolvedParams?.use_unlim === true,
                use_free_gens: resolvedParams?.use_free_gens === true,
                use_free_upscale: resolvedParams?.use_free_upscale === true,
              },
            }
          : null;
        const res = await genBridge.enqueue(prompt, {
          priority: 'high',
          timeoutMs: 360_000,
          taskId: jobId,
          benefitGuard,
          onSend: () => {
            ctrl.phase = 'running';
            ctrl.submittedToCloud = true;
            store.upsertActiveJob({
              jobId,
              status: 'running',
              submittedToCloud: true,
              message: '正在调用 Higgsfield 云端生成...',
            }).catch(() => {});
          },
        });
        if (res.status === 'CANCELLED' || ctrl.cancelled) {
          const beforeCloud = Boolean(res.beforeSend || !ctrl.submittedToCloud);
          await store.upsertActiveJob({
            jobId,
            status: 'cancelled',
            submittedToCloud: !beforeCloud,
            message: beforeCloud
              ? '已取消，未提交云端（0 扣费）'
              : '已停止本地等待并释放队列（云端已提交，无法撤回扣费）',
          });
          return;
        }
        const summaryObj = extractJsonValue(res.response);
        if (summaryObj?.error) {
          throw new Error(String(summaryObj.error));
        }

        // Balance update
        const balRaw = findToolOutput(res.toolCalls, /balance/i);
        const bal = balRaw ? parseBalanceOutput(balRaw) : { credits: null, plan: '' };
        const accountPatch = {};
        if (typeof summaryObj?.credits === 'number') accountPatch.credits = summaryObj.credits;
        else if (bal.credits !== null) accountPatch.credits = bal.credits;
        if (summaryObj?.plan) accountPatch.plan = String(summaryObj.plan).toLowerCase();
        else if (bal.plan) accountPatch.plan = bal.plan;

        // Extract generated items from summary JSON or raw tool output
        const fallbackType = normalizedType === 'motion' ? 'video' : normalizedType;
        let items = Array.isArray(summaryObj?.items) && summaryObj.items.length > 0
          ? normalizeGenerationItems(JSON.stringify(summaryObj.items), fallbackType, modelId, String(resolvedParams.prompt || ''))
          : [];
        if (items.length === 0) {
          const waitRaw = findToolOutput(res.toolCalls, /jobs_wait/i) || findToolOutput(res.toolCalls, expectedToolRe) || res.response;
          items = normalizeGenerationItems(waitRaw, fallbackType, modelId, String(resolvedParams.prompt || ''));
        }

        // Preserve request parameters so "复用" restores resolution/quality/duration/mode
        const savedParams = {};
        for (const [k, v] of Object.entries(resolvedParams || {})) {
          if (['prompt', 'model', 'medias', 'aspect_ratio', 'use_unlim', 'use_free_gens', 'use_free_upscale', 'count'].includes(k)) continue;
          if (v !== undefined && v !== null && v !== '') savedParams[k] = v;
        }
        items = items.map((it) => ({
          ...it,
          aspectRatio: it.aspectRatio || String(resolvedParams?.aspect_ratio || ''),
          params: { ...savedParams, ...(it.params || {}) },
        }));

        if (items.length > 0) {
          let state = await store.syncState({
            account: Object.keys(accountPatch).length > 0 ? accountPatch : undefined,
            galleryItems: items,
            statusBanner: { level: 'success', text: `${jobLabel} 完成（${items.length} 个作品）` },
          });
          let dlFailedCount = 0;
          let dlCancelled = false;
          if (state.settings?.autoDownloadLocal) {
            ctrl.phase = 'downloading';
            await store.upsertActiveJob({ jobId, status: 'downloading', message: '正在自动保存到本地文件夹...' });
            for (const item of items) {
              if (!item.previewUrl) continue;
              if (ctrl.cancelled) { dlCancelled = true; break; }
              try {
                const dl = await downloadToLocalDir(item, state.settings.localSaveDir, ctrl.abortController.signal);
                state = await store.setGalleryItemLocalPath(item.id, dl.localPath);
              } catch (dlErr) {
                if (dlErr?.message === 'DOWNLOAD_CANCELLED' || ctrl.cancelled) {
                  dlCancelled = true;
                  break;
                }
                dlFailedCount++;
                console.error('[higgsfield-studio] auto-download failed:', dlErr);
              }
            }
          }
          await store.upsertActiveJob({
            jobId,
            status: 'completed',
            message: dlCancelled
              ? `${jobLabel} 已停止自动下载（作品已在画廊中，可随时点「保存」）`
              : dlFailedCount > 0
                ? `${jobLabel} 已生成（${items.length} 项）；自动下载失败 ${dlFailedCount} 个，可点卡片「保存」重试`
                : `${jobLabel} 已完成（${items.length} 项）`,
            resultIds: items.map((i) => i.id),
          });
        } else {
          if (Object.keys(accountPatch).length > 0) {
            await store.syncState({ account: accountPatch });
          }
          const errText = res.error || (typeof res.response === 'string' && res.response.trim()) || '未获取到生成结果，请查看官网画廊或重试。';
          await store.upsertActiveJob({
            jobId,
            status: 'failed',
            message: errText.slice(0, 180),
          });
        }
      } catch (err) {
        if (ctrl.cancelled || err?.message === 'JOB_CANCELLED_LOCAL') {
          await store.upsertActiveJob({
            jobId,
            status: 'cancelled',
            submittedToCloud: false,
            message: '已取消，未提交云端（0 扣费）',
          });
        } else {
          await store.upsertActiveJob({
            jobId,
            status: 'failed',
            message: String(err?.message || err).slice(0, 220),
          });
        }
      } finally {
        jobControllers.delete(jobId);
      }
    })();

    const latest = await store.load();
    return {
      content: [{ type: 'text', text: `已启动：${jobLabel}` }],
      structuredContent: { ok: true, jobId, state: withMediaInfo(latest) },
    };
  },
);

server.registerTool(
  'app_sync_account',
  {
    title: 'Sync Account, Models, Voices & History',
    description: 'Sync balance, model catalog, voices, and recent cloud history directly via local agy CLI bridge.',
    inputSchema: {
      includeModels: z.boolean().optional().default(true),
      includeHistory: z.boolean().optional().default(true),
      includeVoices: z.boolean().optional().default(true),
      historySize: z.number().int().min(1).max(100).optional().default(40),
    },
    _meta: APP_ONLY,
  },
  async ({ includeModels, includeHistory, includeVoices, historySize }) => {
    const tasks = ['1. Call higgsfield_mcp tool "balance".'];
    if (includeModels) {
      tasks.push('2. Call higgsfield_mcp tool "models_explore" with action="list" for type="image", type="video", type="audio", and type="3d".');
    }
    if (includeHistory) {
      tasks.push(`3. Call higgsfield_mcp tool "show_generations" with size=${historySize}, AND also call "show_generations" with type="image", size=16 (so recent images are always included).`);
    }
    if (includeVoices) {
      tasks.push('4. Call higgsfield_mcp tool "list_voices" with size=50.');
    }
    tasks.push('Reply with ONLY the word DONE after all calls complete.');

    let res;
    try {
      res = await fastBridge.enqueue(tasks.join('\n'), { priority: 'high', timeoutMs: 120_000 });
    } catch (err) {
      const errMsg = String(err?.message || err || '');
      const cur = await store.load();
      const needsAuth = /higgsfield|auth|login|unauth|not connected|not found|enoent|sign.?in|401|403/i.test(errMsg);
      return {
        content: [{ type: 'text', text: errMsg || 'sync failed' }],
        structuredContent: {
          ok: false,
          needsAuth,
          error: errMsg,
          message: needsAuth
            ? '未检测到已登录的官方 Higgsfield MCP，请先在 Antigravity 插件市场安装并登录官方 Higgsfield 插件，再点击刷新同步。'
            : `同步失败：${errMsg}`,
          state: withMediaInfo(cur),
        },
      };
    }

    const combinedDiag = [
      String(res.error || ''),
      String(res.response || ''),
      ...(res.toolCalls || []).map((tc) => `${tc.name || ''} ${tc.error || ''} ${typeof tc.output === 'string' ? tc.output : ''}`),
    ].join('\n');
    const authHintHit = /unauthorized|not authenticated|sign.?in|login required|oauth|not connected|not installed|unknown tool|server .* not found|no such tool|mcp_higgsfield|higgsfield_mcp.*not/i.test(combinedDiag);

    const balRaw = findToolOutput(res.toolCalls, /balance/i);
    const bal = balRaw ? parseBalanceOutput(balRaw) : { credits: null, plan: '' };

    const catalogUpdates = [];
    let unlimAvailable;
    let unlimRemaining;
    let unlimExpiresAt;
    let freeGens;

    if (includeModels) {
      for (const tc of res.toolCalls || []) {
        if (!/models_explore/i.test(tc.name || '')) continue;
        const raw = typeof tc.output === 'string' ? tc.output : JSON.stringify(tc.output || '');
        const parsed = extractJsonValue(raw);
        if (!parsed || !Array.isArray(parsed.items)) continue;
        if (parsed.unlim && typeof parsed.unlim === 'object') {
          if (typeof parsed.unlim.available === 'boolean') unlimAvailable = parsed.unlim.available;
          if (parsed.unlim.remaining !== undefined) unlimRemaining = parsed.unlim.remaining;
          if (parsed.unlim.expires_at !== undefined) unlimExpiresAt = parsed.unlim.expires_at;
        }
        if (Array.isArray(parsed.free_gens)) freeGens = parsed.free_gens;

        const reqType = String(tc.parameters?.type || '').toLowerCase();
        if (reqType === 'image') {
          catalogUpdates.push({ outputType: 'image', replace: false, models: normalizeCatalogItems(parsed.items, 'image') });
        } else if (reqType === 'audio') {
          catalogUpdates.push({ outputType: 'audio', replace: false, models: normalizeCatalogItems(parsed.items, 'audio') });
        } else if (reqType === '3d') {
          catalogUpdates.push({ outputType: 'threeD', replace: false, models: normalizeCatalogItems(parsed.items, '3d') });
        } else if (reqType === 'video') {
          const allVideo = normalizeCatalogItems(parsed.items, 'video');
          const motionItems = allVideo.filter((m) => /motion_control|replace_object|genjutsu|cameo/i.test(m.id));
          catalogUpdates.push({ outputType: 'video', replace: false, models: allVideo });
          if (motionItems.length > 0) {
            catalogUpdates.push({ outputType: 'motion', replace: false, models: motionItems });
          }
        }
      }
    }

    let galleryItems = [];
    if (includeHistory) {
      const histOutputs = findAllToolOutputs(res.toolCalls, /show_generations/i);
      const seenHist = new Set();
      for (const ho of histOutputs) {
        const parsedBatch = normalizeGenerationItems(ho.output, 'image', 'auto', '');
        for (const g of parsedBatch) {
          if (!g.id || seenHist.has(g.id)) continue;
          seenHist.add(g.id);
          galleryItems.push({ ...g, source: 'official' });
        }
      }
    }

    if (includeVoices) {
      const voicesRaw = findToolOutput(res.toolCalls, /list_voices/i);
      if (voicesRaw) {
        const parsedVoices = parseVoicesOutput(voicesRaw);
        if (parsedVoices.length > 0) {
          await store.setVoices(parsedVoices);
        }
      }
    }

    const gotAnyOfficialData =
      bal.credits !== null ||
      Boolean(bal.plan) ||
      catalogUpdates.length > 0 ||
      galleryItems.length > 0;

    if (!gotAnyOfficialData) {
      const cur = await store.load();
      return {
        content: [{ type: 'text', text: 'official higgsfield_mcp unavailable or not signed in' }],
        structuredContent: {
          ok: false,
          needsAuth: true,
          message: authHintHit
            ? '未检测到已登录的官方 Higgsfield MCP，请先在 Antigravity 插件市场安装并登录官方 Higgsfield 插件，再点击刷新同步。'
            : '暂时无法读取你的 Higgsfield 账号数据，请确认已安装并登录官方 Higgsfield 插件后重试。',
          state: withMediaInfo(cur),
        },
      };
    }

    const accountPatch = {};
    if (bal.credits !== null) accountPatch.credits = bal.credits;
    if (bal.plan) accountPatch.plan = bal.plan;
    if (typeof unlimAvailable === 'boolean') accountPatch.unlimAvailable = unlimAvailable;
    if (unlimRemaining !== undefined) accountPatch.unlimRemaining = unlimRemaining;
    if (unlimExpiresAt !== undefined) accountPatch.unlimExpiresAt = unlimExpiresAt;
    if (freeGens !== undefined) accountPatch.freeGens = freeGens;

    const latest = await store.syncState({
      account: Object.keys(accountPatch).length > 0 ? accountPatch : undefined,
      catalogUpdates: catalogUpdates.length > 0 ? catalogUpdates : undefined,
      galleryItems: galleryItems.length > 0 ? galleryItems : undefined,
      statusBanner: {
        level: 'success',
        text: `已同步账号（余额：${accountPatch.credits ?? '—'}${galleryItems.length ? `，历史：${galleryItems.length} 条` : ''}）`,
      },
    });
    return {
      content: [{ type: 'text', text: `synced (${galleryItems.length} history items)` }],
      structuredContent: {
        ok: true,
        syncedGalleryCount: galleryItems.length,
        state: withMediaInfo(latest),
      },
    };
  },
);

server.registerTool(
  'app_sync_models',
  {
    title: 'Sync Models For Category',
    description: 'Sync latest model list for a specific category directly via agy CLI bridge.',
    inputSchema: {
      outputType: z.enum(['image', 'video', 'motion', 'audio', 'threeD']),
    },
    _meta: APP_ONLY,
  },
  async ({ outputType }) => {
    const apiType = outputType === 'threeD' ? '3d' : outputType === 'motion' ? 'video' : outputType;
    const prompt =
      outputType === 'motion'
        ? `Call higgsfield_mcp tool "models_explore" with action="search", type="video", query="motion control", then query="replace object", then query="genjutsu", then query="cameo". Reply DONE.`
        : `Call higgsfield_mcp tool "models_explore" with action="list", type="${apiType}". Reply DONE.`;
    const res = await fastBridge.enqueue(prompt, { priority: 'high', timeoutMs: 90_000 });
    const collected = [];
    const seenIds = new Set();
    for (const tc of res.toolCalls || []) {
      if (!/models_explore/i.test(tc.name || '') || tc.error) continue;
      const parsed = extractJsonValue(typeof tc.output === 'string' ? tc.output : JSON.stringify(tc.output || ''));
      if (parsed && Array.isArray(parsed.items)) {
        for (const m of normalizeCatalogItems(parsed.items, apiType)) {
          if (m?.id && !seenIds.has(m.id)) {
            seenIds.add(m.id);
            collected.push(m);
          }
        }
      }
    }
    const latest = await store.syncState({
      catalogUpdates: collected.length > 0 ? [{ outputType, replace: false, models: collected }] : undefined,
      statusBanner: {
        level: collected.length > 0 ? 'success' : 'warning',
        text: collected.length > 0 ? `已同步 ${collected.length} 个 ${outputType} 模型` : `未获取到新的 ${outputType} 模型（${res.status}）`,
      },
    });
    return {
      content: [{ type: 'text', text: `synced ${collected.length}` }],
      structuredContent: { ok: collected.length > 0, count: collected.length, state: withMediaInfo(latest) },
    };
  },
);

server.registerTool(
  'app_list_voices',
  {
    title: 'List Available Voices',
    description: 'Fetch built-in preset and custom cloned voices from official higgsfield_mcp.',
    inputSchema: {
      size: z.number().int().min(1).max(100).optional().default(50),
    },
    _meta: APP_ONLY,
  },
  async ({ size }) => {
    const res = await fastBridge.enqueue(
      `Call higgsfield_mcp tool "list_voices" with size=${size}. Return ONLY its exact raw text output.`,
      { priority: 'high', timeoutMs: 60_000 },
    );
    const raw = findToolOutput(res.toolCalls, /list_voices/i) || res.response;
    const voices = parseVoicesOutput(raw);
    if (voices.length > 0) {
      await store.setVoices(voices);
    }
    const latest = await store.load();
    return {
      content: [{ type: 'text', text: `${voices.length} voices` }],
      structuredContent: { ok: true, voices: latest.voices },
    };
  },
);

server.registerTool(
  'app_search_sfx',
  {
    title: 'Search Sound Effects (Epidemic Sound)',
    description: 'Search Epidemic Sound catalog via higgsfield_mcp search_sound_effects.',
    inputSchema: {
      query: z.string().min(1).max(300),
      limit: z.number().int().min(1).max(40).optional().default(20),
      offset: z.number().int().min(0).optional().default(0),
    },
    _meta: APP_ONLY,
  },
  async ({ query, limit, offset }) => {
    const prompt = [
      `Call higgsfield_mcp tool "search_sound_effects" with ${JSON.stringify({ query, limit, offset })}.`,
      `Return ONLY its exact raw output.`,
    ].join('\n');
    const res = await fastBridge.enqueue(prompt, { priority: 'high', timeoutMs: 60_000 });
    const raw = findToolOutput(res.toolCalls, /search_sound_effects/i) || res.response;
    const parsed = extractJsonValue(raw);
    let items = [];
    let nextOffset = null;
    if (parsed && typeof parsed === 'object') {
      const list = Array.isArray(parsed.results)
        ? parsed.results
        : Array.isArray(parsed.items)
          ? parsed.items
          : Array.isArray(parsed.sounds)
            ? parsed.sounds
            : [];
      items = list
        .map((s) => ({
          id: String(s.id || s.sound_effect_id || ''),
          title: String(s.title || s.name || s.id || ''),
          duration: typeof s.duration === 'number' ? s.duration : typeof s.duration_seconds === 'number' ? s.duration_seconds : null,
          description: String(s.description || s.mood || s.category || ''),
        }))
        .filter((s) => s.id);
      if (parsed.next_offset !== undefined) nextOffset = parsed.next_offset;
    } else if (typeof raw === 'string') {
      const idMatches = Array.from(new Set(raw.match(/epidemic_sound:[0-9a-f-]+/gi) || []));
      const lines = raw.split(/\r?\n/);
      items = idMatches.map((id) => {
        const line = lines.find((l) => l.includes(id)) || id;
        const dur = line.match(/([0-9]+(?:\.[0-9]+)?)\s*s\b/i);
        return {
          id,
          title: line.replace(id, '').replace(/[()[\]|]/g, ' ').trim().slice(0, 80) || id,
          duration: dur ? Number(dur[1]) : null,
          description: '',
        };
      });
    }
    return {
      content: [{ type: 'text', text: `${items.length} results` }],
      structuredContent: { ok: true, items, nextOffset, raw: items.length === 0 ? String(raw).slice(0, 400) : undefined },
    };
  },
);

server.registerTool(
  'app_preview_sfx',
  {
    title: 'Preview Sound Effect',
    description: 'Get temporary MP3 preview URL from Epidemic Sound via higgsfield_mcp.',
    inputSchema: { soundEffectId: z.string().min(1) },
    _meta: APP_ONLY,
  },
  async ({ soundEffectId }) => {
    const res = await fastBridge.enqueue(
      `Call higgsfield_mcp tool "preview_sound_effect" with ${JSON.stringify({ sound_effect_id: soundEffectId })}. Return ONLY its exact raw output.`,
      { priority: 'high', timeoutMs: 45_000 },
    );
    const raw = findToolOutput(res.toolCalls, /preview_sound_effect/i) || res.response;
    const parsed = extractJsonValue(raw);
    const url =
      parsed?.url ||
      parsed?.preview_url ||
      parsed?.audio_url ||
      (String(raw || '').match(/https:\/\/[^\s"'<>)]+/) || [])[0] ||
      '';
    if (!url) throw new Error(`未获取到试听链接：${String(raw).slice(0, 200)}`);
    return {
      content: [{ type: 'text', text: url }],
      structuredContent: { ok: true, url },
    };
  },
);

server.registerTool(
  'app_download_sfx',
  {
    title: 'Download Sound Effect Locally',
    description: 'Get signed download URL for a sound effect and save it into the local folder.',
    inputSchema: {
      soundEffectId: z.string().min(1),
      title: z.string().optional().default('sfx'),
      quality: z.enum(['normal', 'high']).optional().default('normal'),
    },
    _meta: APP_ONLY,
  },
  async ({ soundEffectId, title, quality }) => {
    const res = await fastBridge.enqueue(
      `Call higgsfield_mcp tool "download_sound_effect" with ${JSON.stringify({ sound_effect_id: soundEffectId, quality })}. Return ONLY its exact raw output.`,
      { priority: 'high', timeoutMs: 45_000 },
    );
    const raw = findToolOutput(res.toolCalls, /download_sound_effect/i) || res.response;
    const parsed = extractJsonValue(raw);
    const url =
      parsed?.url ||
      parsed?.download_url ||
      (String(raw || '').match(/https:\/\/[^\s"'<>)]+/) || [])[0] ||
      '';
    if (!url) throw new Error(`未获取到下载链接：${String(raw).slice(0, 200)}`);
    const state = await store.load();
    const item = {
      id: soundEffectId,
      type: 'audio',
      model: 'epidemic_sound',
      status: 'completed',
      prompt: title || soundEffectId,
      previewUrl: url,
      aspectRatio: '',
      createdAt: new Date().toISOString(),
      params: { quality },
      source: 'antigravity',
    };
    const dl = await downloadToLocalDir(item, state.settings.localSaveDir);
    await store.syncState({ galleryItems: [{ ...item, localPath: dl.localPath }] });
    const latest = await store.load();
    return {
      content: [{ type: 'text', text: dl.localPath }],
      structuredContent: { ok: true, localPath: dl.localPath, fileName: dl.fileName, previewUrl: url, state: withMediaInfo(latest) },
    };
  },
);

server.registerTool(
  'app_browse_presets',
  {
    title: 'Browse Effects / Presets',
    description: 'Browse Viral, Genjutsu, or Isekai presets directly via higgsfield_mcp get_presets.',
    inputSchema: {
      source: z.enum(['viral', 'genjutsu', 'isekai']).default('viral'),
      query: z.string().optional(),
      category: z.string().optional(),
      limit: z.number().int().min(1).max(36).optional().default(18),
    },
    _meta: APP_ONLY,
  },
  async ({ source, query, category, limit }) => {
    const args = { source, limit };
    if (query && query.trim()) args.query = query.trim();
    if (category && category.trim()) args.category = category.trim();
    const res = await fastBridge.enqueue(
      `Call higgsfield_mcp tool "get_presets" with ${JSON.stringify(args)}. Return ONLY its exact raw JSON output.`,
      { priority: 'high', timeoutMs: 60_000 },
    );
    const raw = findToolOutput(res.toolCalls, /get_presets/i) || res.response;
    const parsed = extractJsonValue(raw);
    const list = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.items)
        ? parsed.items
        : Array.isArray(parsed?.presets)
          ? parsed.presets
          : [];
    const items = list
      .map((p) => ({
        id: String(p.id || p.preset_id || p.slug || ''),
        name: String(p.name || p.title || p.id || ''),
        description: String(p.description || ''),
        previewUrl: String(p.preview_url || p.thumbnail_url || p.cover_url || p.image_url || p.media_url || ''),
        source,
        inputSchema: p.execution?.input_schema || p.input_schema || null,
        costText: p.cost ? String(p.cost) : '',
      }))
      .filter((p) => p.id);
    return {
      content: [{ type: 'text', text: `${items.length} presets` }],
      structuredContent: { ok: true, items },
    };
  },
);

server.registerTool(
  'app_toggle_favorite',
  {
    title: 'Toggle Favorite Item',
    description: 'Toggle local favorite status for a gallery item.',
    inputSchema: { id: z.string() },
    _meta: APP_ONLY,
  },
  async ({ id }) => {
    const state = await store.toggleFavorite(id);
    return {
      content: [{ type: 'text', text: 'ok' }],
      structuredContent: { ok: true, favoriteIds: state.favoriteIds },
    };
  },
);

server.registerTool(
  'app_copy_text',
  {
    title: 'Copy Text via OS Clipboard',
    description: 'Copy text directly to the system clipboard (bypasses iframe sandbox).',
    inputSchema: { text: z.string() },
    _meta: APP_ONLY,
  },
  async ({ text }) => {
    await copyToOsClipboard(text);
    return {
      content: [{ type: 'text', text: 'copied' }],
      structuredContent: { ok: true },
    };
  },
);

server.registerTool(
  'app_cancel_job',
  {
    title: 'Cancel or Stop Waiting for Active Job',
    description: 'Cancel a queued/countdown/uploading job before cloud submission (0 credits), or stop waiting/downloading an already-submitted cloud job.',
    inputSchema: { jobId: z.string().min(1) },
    _meta: APP_ONLY,
  },
  async ({ jobId }) => {
    const ctrl = jobControllers.get(jobId);
    if (!ctrl) {
      const curState = await store.load();
      const existing = (curState.activeJobs || []).find((j) => j.jobId === jobId);
      if (existing && ['completed', 'failed', 'cancelled'].includes(existing.status)) {
        return {
          content: [{ type: 'text', text: '该任务已结束' }],
          structuredContent: {
            ok: false,
            beforeCloud: false,
            message: '该任务已结束，无需取消',
            state: withMediaInfo(curState),
          },
        };
      }
      return {
        content: [{ type: 'text', text: '未找到运行中的任务' }],
        structuredContent: {
          ok: false,
          beforeCloud: false,
          message: '未找到运行中的任务',
          state: withMediaInfo(curState),
        },
      };
    }

    ctrl.cancelled = true;
    ctrl.abortController.abort();
    const cancelGen = genBridge.cancelTask(jobId);
    const cancelUpInit = fastBridge.cancelTask(`${jobId}-up-init`);
    const cancelUpConfirm = fastBridge.cancelTask(`${jobId}-up-confirm`);
    const beforeCloud = !ctrl.submittedToCloud || Boolean(cancelGen.beforeSend) || Boolean(cancelUpInit.cancelled || cancelUpConfirm.cancelled);
    const msg = beforeCloud
      ? '已撤销/取消，未提交云端（0 扣费）'
      : '已停止本地等待并释放队列（云端已提交，无法撤回扣费）';
    await store.upsertActiveJob({
      jobId,
      status: 'cancelled',
      submittedToCloud: !beforeCloud,
      message: msg,
    });
    const latest = await store.load();
    return {
      content: [{ type: 'text', text: msg }],
      structuredContent: {
        ok: true,
        beforeCloud,
        message: msg,
        state: withMediaInfo(latest),
      },
    };
  },
);

server.registerTool(
  'app_open_file',
  {
    title: 'Open Local Media File',
    description: 'Open a downloaded local video/audio/image file with the OS default player.',
    inputSchema: { path: z.string().min(1) },
    _meta: APP_ONLY,
  },
  async ({ path: filePath }) => {
    const abs = path.resolve(filePath);
    const cur = await store.load();
    const saveDir = cur?.settings?.localSaveDir || '';
    const inGallery = (cur?.gallery || []).some(
      (g) => g?.localPath && path.resolve(g.localPath) === abs,
    );
    if (!isAllowedMediaFile(abs, inGallery ? undefined : saveDir)) {
      throw new Error('仅允许打开保存目录内的媒体文件。');
    }
    await fs.stat(abs);
    if (process.platform === 'win32') {
      const child = spawn(
        'powershell.exe',
        ['-NoProfile', '-Command', 'Start-Process -LiteralPath $env:HF_OPEN_PATH'],
        {
          env: { ...process.env, HF_OPEN_PATH: abs },
          detached: true,
          stdio: 'ignore',
          windowsHide: true,
        },
      );
      child.on('error', () => {});
      child.unref();
    } else if (process.platform === 'darwin') {
      const child = spawn('open', [abs], { detached: true, stdio: 'ignore' });
      child.on('error', () => {});
      child.unref();
    } else {
      const child = spawn('xdg-open', [abs], { detached: true, stdio: 'ignore' });
      child.on('error', () => {});
      child.unref();
    }
    return {
      content: [{ type: 'text', text: abs }],
      structuredContent: { ok: true, path: abs },
    };
  },
);

async function main() {
  await store.load();
  const isBridgeChild = process.env.HIGGSFIELD_STUDIO_BRIDGE_CHILD === '1';
  if (!isBridgeChild) {
    try {
      mediaServer = await startMediaServer({ store, dataDir });
      if (mediaServer?.baseUrl && !RESOURCE_META.ui.csp.resourceDomains.includes(mediaServer.baseUrl)) {
        RESOURCE_META.ui.csp.resourceDomains.push(mediaServer.baseUrl);
      }
      const closeMedia = () => {
        try { mediaServer?.close(); } catch {}
      };
      process.once('exit', closeMedia);
      process.once('SIGINT', closeMedia);
      process.once('SIGTERM', closeMedia);
      if (process.stdin && typeof process.stdin.on === 'function') {
        process.stdin.on('end', closeMedia);
      }
    } catch (err) {
      console.error('[higgsfield-studio] media server start failed:', err);
    }
    setTimeout(() => {
      prewarmCatalogQuotes().catch(() => {});
    }, 1500).unref?.();
  }
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error('[higgsfield-studio] fatal:', err);
  process.exit(1);
});
