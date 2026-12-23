import { spawn } from 'node:child_process';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';

const BRIDGE_MODEL = (process.env.HIGGSFIELD_STUDIO_BRIDGE_MODEL || '').trim();
const MAX_TURNS_BEFORE_RECYCLE = 24;
const IDLE_SHUTDOWN_MS = 30 * 60 * 1000;

export const ALLOWED_MEDIA_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.svg',
  '.mp4', '.webm', '.mov', '.mkv', '.avi',
  '.mp3', '.wav', '.m4a', '.ogg', '.flac', '.aac',
  '.glb', '.gltf', '.obj', '.fbx', '.usdz',
]);

export function assertSafeHttpUrl(rawUrl, { httpsOnly = false } = {}) {
  const s = String(rawUrl || '').trim();
  if (!s || s.startsWith('-')) {
    throw new Error('Blocked unsafe URL');
  }
  let parsed;
  try {
    parsed = new URL(s);
  } catch {
    throw new Error('Invalid URL');
  }
  const proto = parsed.protocol.toLowerCase();
  if (httpsOnly ? proto !== 'https:' : proto !== 'https:' && proto !== 'http:') {
    throw new Error(`Disallowed URL scheme: ${proto}`);
  }
  if (parsed.username || parsed.password) {
    throw new Error('Disallowed URL credentials');
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.startsWith('127.') ||
    host.startsWith('10.') ||
    host.startsWith('169.254.') ||
    host.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    host.startsWith('fe80:') ||
    host.startsWith('fc') ||
    host.startsWith('fd')
  ) {
    throw new Error(`Disallowed private/loopback host: ${host}`);
  }
  return parsed.toString();
}

export function isAllowedMediaFile(filePath, saveDir) {
  if (!filePath || typeof filePath !== 'string') return false;
  const resolved = path.resolve(filePath);
  const ext = path.extname(resolved).toLowerCase();
  if (!ALLOWED_MEDIA_EXTS.has(ext)) return false;
  if (saveDir && typeof saveDir === 'string') {
    const base = path.resolve(saveDir);
    const rel = path.relative(base, resolved);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return false;
  }
  return true;
}

let cachedProxyUrl = null;
let cachedProxyAt = 0;

function runCaptureQuiet(cmd, args, timeoutMs = 15_000, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('CANCELLED'));
      return;
    }
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    const outDec = new StringDecoder('utf8');
    const errDec = new StringDecoder('utf8');
    let stdout = '';
    let stderr = '';
    const onAbort = () => {
      try { child.kill('SIGTERM'); } catch {}
      reject(new Error('CANCELLED'));
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    const cleanup = () => {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
    };
    const timer = setTimeout(() => {
      cleanup();
      try { child.kill('SIGTERM'); } catch {}
      reject(new Error(`${cmd} timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    timer.unref?.();
    child.stdout.on('data', (d) => (stdout += outDec.write(d)));
    child.stderr.on('data', (d) => (stderr += errDec.write(d)));
    child.on('error', (err) => {
      cleanup();
      reject(err);
    });
    child.on('close', (code) => {
      cleanup();
      stdout += outDec.end();
      stderr += errDec.end();
      if (signal?.aborted) reject(new Error('CANCELLED'));
      else resolve({ code, stdout: stdout.trim(), stderr: stderr.trim() });
    });
  });
}

export async function detectSystemProxy() {
  const envProxy = process.env.HTTPS_PROXY || process.env.HTTP_PROXY || process.env.ALL_PROXY || '';
  if (envProxy.trim()) return envProxy.trim();
  if (Date.now() - cachedProxyAt < 60_000) return cachedProxyUrl;
  cachedProxyAt = Date.now();
  if (process.platform === 'win32') {
    try {
      const { code, stdout } = await runCaptureQuiet(
        'reg.exe',
        ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'],
        5000,
      );
      if (code === 0 && stdout) {
        const enMatch = stdout.match(/ProxyEnable\s+REG_DWORD\s+0x([0-9a-fA-F]+)/i);
        const srvMatch = stdout.match(/ProxyServer\s+REG_SZ\s+(.+)/i);
        if (enMatch && parseInt(enMatch[1], 16) === 1 && srvMatch) {
          let raw = srvMatch[1].trim();
          if (raw.includes('=')) {
            const httpsPart = raw.split(';').find((p) => /^https=/i.test(p.trim()));
            const httpPart = raw.split(';').find((p) => /^http=/i.test(p.trim()));
            raw = (httpsPart || httpPart || '').split('=').slice(1).join('=').trim();
          }
          if (raw && !/^[a-z]+:\/\//i.test(raw)) {
            raw = `http://${raw}`;
          }
          cachedProxyUrl = raw || null;
          return cachedProxyUrl;
        }
      }
    } catch {}
  } else if (process.platform === 'darwin') {
    try {
      const { code, stdout } = await runCaptureQuiet('scutil', ['--proxy'], 5000);
      if (code === 0 && stdout) {
        const kv = {};
        for (const line of stdout.split(/\r?\n/)) {
          const m = line.match(/^\s*([A-Za-z0-9_]+)\s*:\s*(.+?)\s*$/);
          if (m) kv[m[1]] = m[2];
        }
        let detected = null;
        if (kv.HTTPSEnable === '1' && kv.HTTPSProxy && kv.HTTPSPort) {
          detected = `http://${kv.HTTPSProxy}:${kv.HTTPSPort}`;
        } else if (kv.HTTPEnable === '1' && kv.HTTPProxy && kv.HTTPPort) {
          detected = `http://${kv.HTTPProxy}:${kv.HTTPPort}`;
        } else if (kv.SOCKSEnable === '1' && kv.SOCKSProxy && kv.SOCKSPort) {
          detected = `socks5://${kv.SOCKSProxy}:${kv.SOCKSPort}`;
        }
        if (detected) {
          cachedProxyUrl = detected;
          return cachedProxyUrl;
        }
      }
    } catch {}
  }
  cachedProxyUrl = null;
  return null;
}

const ALLOWED_SETTINGS = JSON.stringify({
  permissions: {
    allow: ['mcp(higgsfield_mcp/*)'],
  },
});

export function resolveAgyBinary() {
  const candidates = [];
  if (process.env.AGY_CLI_PATH) candidates.push(process.env.AGY_CLI_PATH);
  if (process.platform === 'win32') {
    const localApp = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
    candidates.push(path.join(localApp, 'agy', 'bin', 'agy.exe'));
  } else if (process.platform === 'darwin') {
    candidates.push(path.join(os.homedir(), '.local', 'bin', 'agy'));
    candidates.push('/opt/homebrew/bin/agy');
    candidates.push('/usr/local/bin/agy');
    candidates.push('/Applications/Antigravity.app/Contents/Resources/app/bin/agy');
    candidates.push('/Applications/Antigravity.app/Contents/MacOS/agy');
  } else {
    candidates.push(path.join(os.homedir(), '.local', 'bin', 'agy'));
    candidates.push('/usr/local/bin/agy');
  }
  for (const p of candidates) {
    try {
      if (p && fsSync.existsSync(p)) return p;
    } catch {}
  }
  return 'agy';
}

export function inferMimeAndMediaType(filePath) {
  const ext = path.extname(filePath || '').toLowerCase();
  const map = {
    '.png': { mime: 'image/png', type: 'image' },
    '.jpg': { mime: 'image/jpeg', type: 'image' },
    '.jpeg': { mime: 'image/jpeg', type: 'image' },
    '.webp': { mime: 'image/webp', type: 'image' },
    '.gif': { mime: 'image/gif', type: 'image' },
    '.bmp': { mime: 'image/bmp', type: 'image' },
    '.mp4': { mime: 'video/mp4', type: 'video' },
    '.mov': { mime: 'video/quicktime', type: 'video' },
    '.webm': { mime: 'video/webm', type: 'video' },
    '.mkv': { mime: 'video/x-matroska', type: 'video' },
    '.avi': { mime: 'video/x-msvideo', type: 'video' },
    '.mp3': { mime: 'audio/mpeg', type: 'audio' },
    '.wav': { mime: 'audio/wav', type: 'audio' },
    '.m4a': { mime: 'audio/mp4', type: 'audio' },
    '.ogg': { mime: 'audio/ogg', type: 'audio' },
    '.flac': { mime: 'audio/flac', type: 'audio' },
    '.aac': { mime: 'audio/aac', type: 'audio' },
  };
  return map[ext] || { mime: 'application/octet-stream', type: 'image' };
}

export function parseNumericCredit(rawText) {
  const text = String(rawText || '');
  const quoteMatch = text.match(/\b(quote:[A-Za-z0-9_.:-]+)\b/);
  const quoteRef = quoteMatch ? quoteMatch[1] : '';

  // Try structured JSON first
  try {
    const obj = JSON.parse(text);
    const num =
      typeof obj.credits === 'number'
        ? obj.credits
        : typeof obj.cost === 'number'
          ? obj.cost
          : typeof obj.estimated_cost === 'number'
            ? obj.estimated_cost
            : typeof obj.credit_cost === 'number'
              ? obj.credit_cost
              : typeof obj.total_credits === 'number'
                ? obj.total_credits
                : null;
    if (num !== null && Number.isFinite(num)) {
      return {
        numericCost: num,
        costText: `${formatCredit(num)} 积分`,
        quoteRef: obj.quote_ref || quoteRef,
      };
    }
  } catch {}

  // Extract authoritative Cost preflight quote BEFORE checking generic words like "balance"
  // (official quotes routinely append "Workspace balance: 100.00 credits.").
  const preflightMatch = text.match(/cost\s+preflight[^:\n]*:\s*([0-9]+(?:\.[0-9]+)?)\s*credits?/i);
  if (preflightMatch) {
    const val = Number(preflightMatch[1]);
    if (Number.isFinite(val)) {
      return {
        numericCost: val,
        unquotable: false,
        costText: `${formatCredit(val)} 积分`,
        reason: '',
        quoteRef,
      };
    }
  }

  // Reject obvious error / refusal / unquotable responses BEFORE any numeric or free matching
  if (/cannot be quoted without|duration|source video|driving video|upload.*video/i.test(text) && !/(?:exact|credits?\s*\(|total_credits|credit_cost)/i.test(text)) {
    return {
      numericCost: null,
      unquotable: true,
      costText: '传视频后计费',
      reason: text.trim().slice(0, 220),
      quoteRef: '',
    };
  }
  if (/\b(error|failed|denied|invalid|unavailable|not available|shortfall|insufficient|unauthorized|forbidden|http\s*[45]\d\d|cannot be quoted|cannot be estimated|you have\b.*\bcredits?|credits?\s+remaining)\b/i.test(text)) {
    return {
      numericCost: null,
      unquotable: true,
      costText: '按实际计费',
      reason: text.trim().slice(0, 220),
      quoteRef: '',
    };
  }
  if (/^\s*(?:workspace\s+)?balance\b/i.test(text)) {
    return {
      numericCost: null,
      unquotable: true,
      costText: '按实际计费',
      reason: text.trim().slice(0, 220),
      quoteRef: '',
    };
  }

  const patterns = [
    /(?:credit_cost|estimated_cost|total_credits|total_cost|cost|price|credits?)["']?\s*[:=]\s*([0-9]+(?:\.[0-9]+)?)/i,
    /(?:cost\s+preflight[^:]*:\s*|total[^0-9]{0,12})([0-9]+(?:\.[0-9]+)?)\s*(?:credits?|积分)/i,
    /([0-9]+(?:\.[0-9]+)?)\s*(?:credits?|积分)/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m) {
      const val = Number(m[1]);
      if (Number.isFinite(val)) {
        return {
          numericCost: val,
          costText: `${formatCredit(val)} 积分`,
          quoteRef,
        };
      }
    }
  }
  if (/^\s*(?:0(?:\.0+)?\s*credits?|free(?:\s+generation)?|免费)\s*$/i.test(text) || /:\s*0(?:\.0+)?\s*credits?\s*\(0\s*exact\)/i.test(text)) {
    return { numericCost: 0, unquotable: false, costText: '免费 (0)', reason: '', quoteRef };
  }
  return {
    numericCost: null,
    unquotable: true,
    costText: '按实际计费',
    reason: text.trim().slice(0, 220),
    quoteRef: '',
  };
}

export function formatCredit(num) {
  if (typeof num !== 'number' || !Number.isFinite(num)) return '';
  if (num === 0) return '0';
  if (Math.abs(num - Math.round(num)) < 0.001) return String(Math.round(num));
  return String(Number(num.toFixed(2)));
}

export function parseBalanceOutput(rawText) {
  const text = String(rawText || '');
  let credits = null;
  let plan = '';
  const cMatch = text.match(/Credits?\s*[:=]\s*([0-9]+(?:\.[0-9]+)?)/i);
  if (cMatch) credits = Number(cMatch[1]);
  const pMatch = text.match(/Plan\s*[:=]\s*([A-Za-z0-9_-]+)/i);
  if (pMatch) plan = pMatch[1].toLowerCase();
  if (credits === null) {
    try {
      const obj = JSON.parse(text);
      if (typeof obj.credits === 'number') credits = obj.credits;
      if (typeof obj.balance === 'number') credits = obj.balance;
      if (typeof obj.plan === 'string') plan = obj.plan.toLowerCase();
    } catch {}
  }
  return { credits, plan };
}

export function parseVoicesOutput(rawText) {
  const text = String(rawText || '');
  // Try JSON
  try {
    const obj = JSON.parse(text);
    const list = Array.isArray(obj) ? obj : Array.isArray(obj.voices) ? obj.voices : Array.isArray(obj.items) ? obj.items : null;
    if (list) {
      return list
        .map((v) => ({
          voice_id: String(v.voice_id || v.id || ''),
          voice_type: v.voice_type === 'element' ? 'element' : 'preset',
          name: String(v.name || v.label || v.voice_id || ''),
          preview_url: v.preview_url ? String(v.preview_url) : undefined,
        }))
        .filter((v) => v.voice_id);
    }
  } catch {}

  const voices = [];
  const lineRe = /^-\s*(.+?)\s*\(([^)]+)\)/gm;
  let m;
  while ((m = lineRe.exec(text)) !== null) {
    const name = m[1].trim();
    const meta = m[2];
    const idMatch = meta.match(/voice_id\s*=\s*([^,\s)]+)/i);
    if (!idMatch) continue;
    const typeMatch = meta.match(/voice_type\s*=\s*(preset|element)/i);
    const urlMatch = meta.match(/preview_url\s*=\s*(https?:\/\/[^,\s)]+)/i);
    voices.push({
      voice_id: idMatch[1].trim(),
      voice_type: typeMatch && typeMatch[1].toLowerCase() === 'element' ? 'element' : 'preset',
      name: name || idMatch[1].trim(),
      preview_url: urlMatch ? urlMatch[1].trim() : undefined,
    });
  }
  return voices;
}

export function extractJsonValue(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {}
  // Extract fenced JSON block
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) {
    try {
      return JSON.parse(fence[1].trim());
    } catch {}
  }
  // Extract first balanced JSON object/array
  const firstObj = text.indexOf('{');
  const firstArr = text.indexOf('[');
  const start =
    firstObj >= 0 && firstArr >= 0 ? Math.min(firstObj, firstArr) : Math.max(firstObj, firstArr);
  if (start < 0) return null;
  const openCh = text[start];
  const closeCh = openCh === '{' ? '}' : ']';
  let depth = 0;
  let inStr = false;
  let escape = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === openCh) depth++;
    else if (ch === closeCh) {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(text.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

export function findToolOutput(toolCalls, namePattern) {
  if (!Array.isArray(toolCalls)) return null;
  for (let i = toolCalls.length - 1; i >= 0; i--) {
    const tc = toolCalls[i];
    if (!tc?.name) continue;
    const match = typeof namePattern === 'string' ? tc.name.includes(namePattern) : namePattern.test(tc.name);
    if (match && tc.output !== undefined) {
      return typeof tc.output === 'string' ? tc.output : JSON.stringify(tc.output);
    }
  }
  return null;
}

export function findAllToolOutputs(toolCalls, namePattern) {
  if (!Array.isArray(toolCalls)) return [];
  const out = [];
  for (const tc of toolCalls) {
    if (!tc?.name) continue;
    const match = typeof namePattern === 'string' ? tc.name.includes(namePattern) : namePattern.test(tc.name);
    if (match && tc.output !== undefined) {
      out.push({
        name: tc.name,
        parameters: tc.parameters,
        output: typeof tc.output === 'string' ? tc.output : JSON.stringify(tc.output),
        error: tc.error || null,
      });
    }
  }
  return out;
}

export class AgyBridge {
  constructor({ maxTurns = MAX_TURNS_BEFORE_RECYCLE } = {}) {
    this.agyBin = resolveAgyBinary();
    this.maxTurns = maxTurns;
    this.proc = null;
    this.ready = false;
    this.turns = 0;
    this.idleTimer = null;
    this.active = null;
    this.highQueue = [];
    this.lowSlot = null; // Coalesced single low-priority background job
    this.uploadCache = new Map();
    this.shuttingDown = false;
    this.startingPromise = null;
    this.prewarming = false;

    const cleanup = () => this.shutdown();
    process.once('exit', cleanup);
    process.once('SIGINT', cleanup);
    process.once('SIGTERM', cleanup);
    if (process.stdin && typeof process.stdin.on === 'function') {
      process.stdin.on('end', cleanup);
    }
  }

  getStatus() {
    return {
      ready: this.ready,
      running: Boolean(this.proc && !this.proc.killed),
      busy: Boolean(this.active),
      queuedHigh: this.highQueue.length,
      queuedLow: Boolean(this.lowSlot),
      turns: this.turns,
      binary: this.agyBin,
    };
  }

  prewarm() {
    if (this.shuttingDown || this.ready || this.proc || this.prewarming) return;
    this.prewarming = true;
    this.enqueue('Reply with only OK.', { priority: 'low', timeoutMs: 45_000 })
      .catch(() => {})
      .finally(() => {
        this.prewarming = false;
      });
  }

  shutdown() {
    this.shuttingDown = true;
    this._clearIdleTimer();
    const err = new Error('Bridge shutting down');
    while (this.highQueue.length > 0) {
      const q = this.highQueue.shift();
      q.reject(err);
    }
    if (this.lowSlot) {
      const low = this.lowSlot;
      this.lowSlot = null;
      low.reject(err);
    }
    this._killProc(err);
  }

  _clearIdleTimer() {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  _scheduleIdleShutdown() {
    this._clearIdleTimer();
    this.idleTimer = setTimeout(() => {
      if (!this.active && this.highQueue.length === 0 && !this.lowSlot) {
        this._killProc(null);
      }
    }, IDLE_SHUTDOWN_MS);
    if (typeof this.idleTimer.unref === 'function') this.idleTimer.unref();
  }

  _killProc(rejectErr) {
    const p = this.proc;
    this.proc = null;
    this.ready = false;
    this.turns = 0;
    this.startingPromise = null;
    if (this.active) {
      const act = this.active;
      this.active = null;
      if (act.timer) clearTimeout(act.timer);
      if (rejectErr) act.reject(rejectErr);
    }
    if (p) {
      try {
        p.stdout?.removeAllListeners('data');
        p.stderr?.removeAllListeners('data');
      } catch {}
      try {
        p.stdin?.end();
      } catch {}
      try {
        p.kill('SIGTERM');
      } catch {}
      setTimeout(() => {
        try {
          if (p.exitCode === null && p.signalCode === null) {
            if (process.platform === 'win32' && p.pid) {
              spawn('taskkill', ['/PID', String(p.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true }).unref();
            } else {
              p.kill('SIGKILL');
            }
          }
        } catch {}
      }, 1200).unref?.();
    }
  }

  async _ensureProcess() {
    if (this.shuttingDown) throw new Error('Bridge is shutting down');
    if (this.proc && !this.proc.killed && this.proc.stdin && !this.proc.stdin.destroyed) {
      return;
    }
    if (this.startingPromise) {
      return this.startingPromise;
    }

    this.startingPromise = new Promise((resolve, reject) => {
      let settled = false;
      const done = (err) => {
        if (settled) return;
        settled = true;
        this.startingPromise = null;
        if (err) reject(err);
        else resolve();
      };

      let child;
      try {
        const agyArgs = [
          ...(BRIDGE_MODEL ? ['--model', BRIDGE_MODEL] : []),
          '--effort',
          'low',
        ];
        agyArgs.push(
          '--disable-slash-commands',
          '--settings',
          ALLOWED_SETTINGS,
          '--input-format',
          'stream-json',
          '--output-format',
          'stream-json',
        );
        child = spawn(
          this.agyBin,
          agyArgs,
          {
            stdio: ['pipe', 'pipe', 'pipe'],
            windowsHide: true,
            env: {
              ...process.env,
              HIGGSFIELD_STUDIO_BRIDGE_CHILD: '1',
            },
          },
        );
      } catch (err) {
        done(err);
        return;
      }

      this.proc = child;
      this.ready = false;
      this.turns = 0;
      let stdoutBuf = '';
      const stdoutDecoder = new StringDecoder('utf8');
      const stderrDecoder = new StringDecoder('utf8');
      let stderrTail = '';

      const initTimeout = setTimeout(() => {
        // agy may emit `init` only after the first user turn; proceed cleanly once spawned
        done();
      }, 2500);
      initTimeout.unref?.();

      child.stdout.on('data', (chunk) => {
        if (this.proc !== child) return;
        stdoutBuf += stdoutDecoder.write(chunk);
        let idx;
        while ((idx = stdoutBuf.indexOf('\n')) >= 0) {
          const line = stdoutBuf.slice(0, idx).trim();
          stdoutBuf = stdoutBuf.slice(idx + 1);
          if (!line) continue;
          let obj;
          try {
            obj = JSON.parse(line);
          } catch {
            continue;
          }
          if (obj.event === 'init') {
            this.ready = true;
            clearTimeout(initTimeout);
            done();
            continue;
          }
          if (obj.event === 'step_update') {
            const su = obj.step_update;
            if (
              this.active &&
              su &&
              su.step_type === 'tool' &&
              (su.state === 'DONE' || su.state === 'ERROR' || su.state === 'FAILED' || su.tool_info?.error)
            ) {
              const rawName = su.tool_name || su.tool_info?.name || '';
              const rawParams = su.tool_info?.parameters || {};
              const mcpToolName =
                rawName === 'call_mcp_tool' && typeof rawParams.ToolName === 'string'
                  ? rawParams.ToolName
                  : rawName;
              const mcpArgs =
                rawName === 'call_mcp_tool' && rawParams.Arguments && typeof rawParams.Arguments === 'object'
                  ? rawParams.Arguments
                  : rawParams;
              this.active.toolCalls.push({
                name: mcpToolName,
                rawName,
                serverName: rawParams.ServerName || '',
                parameters: mcpArgs,
                output: su.tool_info?.output,
                error: su.tool_info?.error || null,
              });
              // Hard circuit breaker for opted-in free/unlim benefit guards (never allow LLM retry on paid credits)
              const guard = this.active.benefitGuard;
              if (guard?.active && /^generate_(image|video|audio|3d|audio_batch|video_batch|image_batch)$/i.test(mcpToolName)) {
                const callFailed = su.state === 'ERROR' || su.state === 'FAILED' || Boolean(su.tool_info?.error);
                const paramsObj = (mcpArgs && typeof mcpArgs.params === 'object' && mcpArgs.params) ? mcpArgs.params : mcpArgs;
                let flagDropped = false;
                if (guard.flags?.use_unlim && paramsObj?.use_unlim !== true) flagDropped = true;
                if (guard.flags?.use_free_gens && paramsObj?.use_free_gens !== true) flagDropped = true;
                if (guard.flags?.use_free_upscale && paramsObj?.use_free_upscale !== true) flagDropped = true;
                if (callFailed || flagDropped) {
                  const act = this.active;
                  this.active = null;
                  if (act.timer) clearTimeout(act.timer);
                  const reason = callFailed
                    ? String(su.tool_info?.error || 'Benefit/free generation rejected by server — stopped before paid fallback')
                    : 'Benefit guard triggered: opted-in free/unlim flag missing from tool call — aborted before paid fallback';
                  act.resolve({
                    status: 'ERROR',
                    response: '',
                    error: reason,
                    toolCalls: act.toolCalls,
                  });
                  this._killProc(null);
                  this._afterTurn();
                  continue;
                }
              }
            }
            continue;
          }
          if (obj.event === 'result') {
            const res = obj.result || {};
            if (this.active) {
              const act = this.active;
              this.active = null;
              if (act.timer) clearTimeout(act.timer);
              this.turns++;
              act.resolve({
                status: res.status || 'SUCCESS',
                response: typeof res.response === 'string' ? res.response : '',
                error: res.error || '',
                durationSeconds: res.duration_seconds || 0,
                toolCalls: act.toolCalls,
                conversationId: res.conversation_id || '',
              });
            }
            this._afterTurn();
          }
        }
      });

      child.stderr.on('data', (chunk) => {
        if (this.proc !== child) return;
        stderrTail = (stderrTail + stderrDecoder.write(chunk)).slice(-1200);
      });

      child.on('error', (err) => {
        clearTimeout(initTimeout);
        done(err);
        if (this.proc === child) {
          this._killProc(new Error(`无法启动 agy CLI：${err.message}`));
        }
        this._drainQueue();
      });

      child.on('close', (code) => {
        clearTimeout(initTimeout);
        const msg = stderrTail.trim() || `agy CLI exited with code ${code}`;
        if (!settled) done(new Error(msg));
        if (this.proc === child) {
          this.proc = null;
          this.ready = false;
          this.turns = 0;
          if (this.active) {
            const act = this.active;
            this.active = null;
            if (act.timer) clearTimeout(act.timer);
            act.reject(new Error(msg));
          }
        }
        this._drainQueue();
      });

      // Resolve quickly so the first prompt triggers init on stdin
      setTimeout(() => {
        if (!settled && child.pid) done();
      }, 250).unref?.();
    });

    return this.startingPromise;
  }

  _afterTurn() {
    if (this.turns >= this.maxTurns && !this.active) {
      this._killProc(null);
    }
    this._drainQueue();
    if (!this.active && this.highQueue.length === 0 && !this.lowSlot) {
      this._scheduleIdleShutdown();
    }
  }

  enqueue(prompt, { priority = 'high', timeoutMs = 120_000, taskId, onSend, benefitGuard } = {}) {
    if (this.shuttingDown) {
      return Promise.reject(new Error('Bridge is shutting down'));
    }
    this._clearIdleTimer();
    return new Promise((resolve, reject) => {
      const task = {
        taskId: taskId || `t-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        prompt,
        timeoutMs,
        resolve,
        reject,
        onSend,
        benefitGuard: benefitGuard || null,
        toolCalls: [],
        sent: false,
      };
      if (priority === 'low') {
        if (this.lowSlot) {
          this.lowSlot.resolve({ status: 'SKIPPED', response: '', error: 'superseded', toolCalls: [] });
        }
        this.lowSlot = task;
      } else {
        this.highQueue.push(task);
      }
      this._drainQueue();
    });
  }

  cancelTask(taskId) {
    if (!taskId) return { cancelled: false, beforeSend: false };
    const qIdx = this.highQueue.findIndex((t) => t.taskId === taskId);
    if (qIdx >= 0) {
      const [removed] = this.highQueue.splice(qIdx, 1);
      removed.resolve({ status: 'CANCELLED', beforeSend: true, response: '', error: 'cancelled', toolCalls: [] });
      return { cancelled: true, beforeSend: true };
    }
    if (this.active && this.active.taskId === taskId) {
      const act = this.active;
      const beforeSend = !act.sent;
      this.active = null;
      if (act.timer) clearTimeout(act.timer);
      act.resolve({ status: 'CANCELLED', beforeSend, response: '', error: 'cancelled', toolCalls: act.toolCalls });
      this._killProc(null);
      this._drainQueue();
      return { cancelled: true, beforeSend };
    }
    return { cancelled: false, beforeSend: false };
  }

  async _drainQueue() {
    if (this.active || this.shuttingDown) return;
    const next = this.highQueue.shift() || (this.lowSlot ? (() => { const t = this.lowSlot; this.lowSlot = null; return t; })() : null);
    if (!next) {
      this._scheduleIdleShutdown();
      return;
    }

    this.active = next;
    try {
      await this._ensureProcess();
    } catch (err) {
      if (this.active === next) this.active = null;
      next.reject(err);
      this._drainQueue();
      return;
    }

    if (this.active !== next) return;

    next.timer = setTimeout(() => {
      if (this.active === next) {
        this._killProc(new Error(`操作超时（>${Math.round(next.timeoutMs / 1000)}s），请重试。`));
        this._drainQueue();
      }
    }, next.timeoutMs);
    next.timer.unref?.();

    const line = JSON.stringify({
      event: 'user',
      message: { content: next.prompt },
    });
    try {
      next.sent = true;
      try { next.onSend?.(); } catch {}
      this.proc.stdin.write(`${line}\n`);
    } catch (err) {
      this._killProc(err);
      this._drainQueue();
    }
  }

  async uploadLocalFile(localPath, { signal, taskId } = {}) {
    if (signal?.aborted) throw new Error('JOB_CANCELLED_LOCAL');
    const abs = path.resolve(String(localPath || ''));
    const stat = await fs.stat(abs);
    const cacheKey = `${abs}|${stat.size}|${stat.mtimeMs}`;
    if (this.uploadCache.has(cacheKey)) {
      return this.uploadCache.get(cacheKey);
    }

    const { mime, type } = inferMimeAndMediaType(abs);
    const fileName = path.basename(abs);
    const uploadTaskId = taskId ? `${taskId}-up-init` : undefined;

    // Step 1: Request presigned upload URL using official media_upload schema
    const initPrompt = [
      `Call the higgsfield_mcp tool "media_upload" with these exact parameters:`,
      JSON.stringify({ filename: fileName, content_type: mime, method: 'upload_url' }),
      `Return ONLY the raw JSON object containing upload_url and media_id. Do not call any other tool.`,
    ].join('\n');

    const initRes = await this.enqueue(initPrompt, { priority: 'high', timeoutMs: 60_000, taskId: uploadTaskId });
    if (signal?.aborted || initRes.status === 'CANCELLED') throw new Error('JOB_CANCELLED_LOCAL');
    const initTc = (initRes.toolCalls || []).find((t) => /media_upload/i.test(t.name));
    if (initRes.status !== 'SUCCESS' || initTc?.error) {
      throw new Error(`获取上传地址失败：${String(initTc?.error || initRes.error || initRes.response).slice(0, 220)}`);
    }
    const rawInit = findToolOutput(initRes.toolCalls, /media_upload/i) || initRes.response;
    const initObj = extractJsonValue(rawInit) || {};
    const uploadUrl =
      initObj.upload_url ||
      initObj.uploadUrl ||
      initObj.url ||
      (String(rawInit || '').match(/https:\/\/[^\s"'<>]+/) || [])[0];
    const mediaId =
      initObj.media_id ||
      initObj.mediaId ||
      initObj.id ||
      (String(rawInit || '').match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i) || [])[0];

    if (!uploadUrl || !mediaId) {
      throw new Error(`获取上传地址失败：${String(rawInit || initRes.error).slice(0, 220)}`);
    }
    const safeUploadUrl = assertSafeHttpUrl(uploadUrl, { httpsOnly: true });

    // Step 2: HTTP PUT via curl (proxy-aware, streaming -T) with Node fetch fallback
    if (signal?.aborted) throw new Error('JOB_CANCELLED_LOCAL');
    const curlBin = process.platform === 'win32' ? 'curl.exe' : 'curl';
    const proxyUrl = await detectSystemProxy();
    let putOk = false;
    try {
      const curlArgs = [
        '-fsSL',
        '--proto', '=https',
        '--proto-redir', '=https',
        '-X', 'PUT',
        '-H', `Content-Type: ${mime}`,
        '-T', abs,
        '--connect-timeout', '15',
        '--max-time', '180',
      ];
      if (proxyUrl) curlArgs.push('--proxy', proxyUrl);
      curlArgs.push('--', safeUploadUrl);
      const putRes = await runCaptureQuiet(curlBin, curlArgs, 190_000, signal);
      if (putRes.code === 0) putOk = true;
      else throw new Error(putRes.stderr || `curl exit ${putRes.code}`);
    } catch (curlErr) {
      if (signal?.aborted || curlErr?.message === 'CANCELLED') throw new Error('JOB_CANCELLED_LOCAL');
      const fileBuf = await fs.readFile(abs);
      const controller = new AbortController();
      const onAbort = () => controller.abort();
      if (signal) signal.addEventListener('abort', onAbort, { once: true });
      const timer = setTimeout(() => controller.abort(), 180_000);
      try {
        const putResp = await fetch(safeUploadUrl, {
          method: 'PUT',
          headers: { 'Content-Type': mime },
          body: fileBuf,
          signal: controller.signal,
        });
        if (!putResp.ok) {
          throw new Error(`上传文件至云端失败：HTTP ${putResp.status}`);
        }
        putOk = true;
      } catch (fetchErr) {
        if (signal?.aborted) throw new Error('JOB_CANCELLED_LOCAL');
        throw new Error(`上传失败：${curlErr?.message || ''} / ${fetchErr?.message || fetchErr}`);
      } finally {
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', onAbort);
      }
    }
    if (!putOk) throw new Error('上传文件至云端失败。');

    // Step 3: Confirm uploaded media_id with REQUIRED type field
    if (signal?.aborted) throw new Error('JOB_CANCELLED_LOCAL');
    const confirmTaskId = taskId ? `${taskId}-up-confirm` : undefined;
    const confirmPrompt = [
      `Call the higgsfield_mcp tool "media_confirm" with these exact parameters:`,
      JSON.stringify({ media_id: mediaId, type }),
      `Return ONLY the confirmed media_id or raw JSON output. Do not call any other tool.`,
    ].join('\n');
    const confirmRes = await this.enqueue(confirmPrompt, { priority: 'high', timeoutMs: 45_000, taskId: confirmTaskId });
    if (signal?.aborted || confirmRes.status === 'CANCELLED') throw new Error('JOB_CANCELLED_LOCAL');
    const confirmTc = (confirmRes.toolCalls || []).find((t) => /media_confirm/i.test(t.name));
    if (confirmRes.status !== 'SUCCESS' || confirmTc?.error) {
      throw new Error(`确认上传素材失败：${String(confirmTc?.error || confirmRes.error || confirmRes.response).slice(0, 220)}`);
    }
    const rawConfirm = findToolOutput(confirmRes.toolCalls, /media_confirm/i) || confirmRes.response;
    const confirmObj = extractJsonValue(rawConfirm) || {};
    const confirmedId = confirmObj.media_id || confirmObj.id || mediaId;

    if (this.uploadCache.size >= 200) {
      const oldestKey = this.uploadCache.keys().next().value;
      if (oldestKey !== undefined) this.uploadCache.delete(oldestKey);
    }
    this.uploadCache.set(cacheKey, confirmedId);
    return confirmedId;
  }
}
