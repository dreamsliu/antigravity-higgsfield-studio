import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { assertSafeHttpUrl, detectSystemProxy, isAllowedMediaFile } from './agy-bridge.mjs';

const MAX_CACHE_BYTES = 500 * 1024 * 1024; // 500 MB
const METADATA_PROBE_CAP = 262_144; // 256 KB (enough for ftyp + moov + first keyframe)
const MAX_REMOTE_CONCURRENCY = 5;
const MAX_META_CACHE = 200;
const MAX_PROBE_CHUNK_CACHE = 40;

function createSemaphore(max) {
  let active = 0;
  const waiters = [];
  return async function run(fn) {
    if (active >= max) {
      await new Promise((r) => waiters.push(r));
    }
    active++;
    try {
      return await fn();
    } finally {
      active--;
      const next = waiters.shift();
      if (next) next();
    }
  };
}

function timingSafeTokenEqual(provided, expected) {
  const a = Buffer.from(String(provided || ''), 'utf8');
  const b = Buffer.from(String(expected || ''), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function isLoopbackUrl(urlStr) {
  try {
    const h = new URL(urlStr).hostname.toLowerCase();
    return h === '127.0.0.1' || h === 'localhost' || h === '::1' || h === '[::1]';
  } catch {
    return false;
  }
}

function safeId(id) {
  return String(id || 'media').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'media';
}

function inferExtAndMime(urlStr, itemType, localPath) {
  let ext = '';
  if (localPath) ext = path.extname(localPath).toLowerCase();
  if (!ext && urlStr) {
    try {
      ext = path.extname(new URL(urlStr).pathname).toLowerCase();
    } catch {}
  }
  const mimeMap = {
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
    '.mkv': 'video/x-matroska',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.m4a': 'audio/mp4',
    '.ogg': 'audio/ogg',
    '.flac': 'audio/flac',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
  };
  if (!ext) {
    ext = itemType === 'video' ? '.mp4' : itemType === 'audio' ? '.mp3' : '.png';
  }
  const contentType =
    mimeMap[ext] ||
    (itemType === 'video' ? 'video/mp4' : itemType === 'audio' ? 'audio/mpeg' : 'application/octet-stream');
  return { ext, contentType };
}

function parseRangeHeader(rangeHeader, totalSize) {
  if (!rangeHeader || !/^bytes=/i.test(rangeHeader)) return null;
  const spec = rangeHeader.replace(/^bytes=/i, '').split(',')[0].trim();
  const [startStr, endStr] = spec.split('-');
  if (startStr === '' && endStr === '') return null;
  let start;
  let end;
  if (startStr === '') {
    const suffix = Number(endStr);
    if (!Number.isFinite(suffix) || suffix <= 0) return null;
    start = Math.max(0, totalSize - suffix);
    end = totalSize - 1;
  } else {
    start = Number(startStr);
    if (!Number.isFinite(start) || start < 0) return null;
    if (endStr === '' || endStr === undefined) {
      end = totalSize - 1;
    } else {
      end = Math.min(totalSize - 1, Number(endStr));
    }
  }
  if (!Number.isFinite(end) || start > end || start >= totalSize) return { invalid: true };
  return { start, end, openEnded: endStr === '' || endStr === undefined };
}

async function evictCacheIfNeeded(cacheDir, maxBytes = MAX_CACHE_BYTES) {
  try {
    const entries = await fs.readdir(cacheDir, { withFileTypes: true });
    const files = [];
    let total = 0;
    for (const ent of entries) {
      if (!ent.isFile() || ent.name.includes('.part')) continue;
      const full = path.join(cacheDir, ent.name);
      try {
        const st = await fs.stat(full);
        files.push({ full, size: st.size, mtimeMs: st.mtimeMs });
        total += st.size;
      } catch {}
    }
    if (total <= maxBytes) return;
    files.sort((a, b) => a.mtimeMs - b.mtimeMs);
    for (const f of files) {
      if (total <= maxBytes * 0.8) break;
      await fs.rm(f.full, { force: true }).catch(() => {});
      total -= f.size;
    }
  } catch {}
}

function resolveFfmpegBinary() {
  if (process.env.FFMPEG_PATH && fsSync.existsSync(process.env.FFMPEG_PATH)) {
    return process.env.FFMPEG_PATH;
  }
  if (process.platform === 'win32') return 'ffmpeg.exe';
  const candidates =
    process.platform === 'darwin'
      ? ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg']
      : ['/usr/bin/ffmpeg', '/usr/local/bin/ffmpeg'];
  for (const p of candidates) {
    try {
      if (fsSync.existsSync(p)) return p;
    } catch {}
  }
  return 'ffmpeg';
}

export async function startMediaServer({ store, dataDir }) {
  const token = crypto.randomBytes(24).toString('hex');
  const cacheDir = path.join(dataDir, 'media_cache');
  const posterDir = path.join(dataDir, 'poster_cache');
  await fs.mkdir(cacheDir, { recursive: true });
  await fs.mkdir(posterDir, { recursive: true });
  // Purge orphaned temp/part files older than 1 hour from prior crashes
  const staleCutoff = Date.now() - 60 * 60 * 1000;
  for (const dir of [cacheDir, posterDir]) {
    try {
      for (const ent of await fs.readdir(dir, { withFileTypes: true })) {
        if (!ent.isFile() || (!ent.name.includes('.part') && !ent.name.includes('.tmp-'))) continue;
        const full = path.join(dir, ent.name);
        const st = await fs.stat(full).catch(() => null);
        if (st && st.mtimeMs < staleCutoff) await fs.rm(full, { force: true }).catch(() => {});
      }
    } catch {}
  }

  const curlBin = process.platform === 'win32' ? 'curl.exe' : 'curl';
  const ffmpegBin = resolveFfmpegBinary();
  const metaCache = new Map();
  const probeChunkCache = new Map();
  const probeInFlight = new Map();
  const posterInFlight = new Map();
  const downloads = new Map();
  const withRemoteSlot = createSemaphore(MAX_REMOTE_CONCURRENCY);
  const withPosterSlot = createSemaphore(2);

  async function ensurePoster(item, ext) {
    if (!item || item.type !== 'video') return null;
    const posterPath = path.join(posterDir, `${safeId(item.id)}.jpg`);
    if (fsSync.existsSync(posterPath)) return posterPath;

    const inflight = posterInFlight.get(item.id);
    if (inflight) return inflight;

    const task = withPosterSlot(async () => {
      if (fsSync.existsSync(posterPath)) return posterPath;
      const cachedPath = path.join(cacheDir, `${safeId(item.id)}${ext}`);
      let inputSrc = '';
      let isRemote = false;
      const saveDir = store.getSnapshot()?.settings?.localSaveDir || '';
      if (item.localPath && isAllowedMediaFile(item.localPath, saveDir) && fsSync.existsSync(item.localPath)) {
        inputSrc = item.localPath;
      } else if (fsSync.existsSync(cachedPath)) {
        inputSrc = cachedPath;
      } else if (item.previewUrl && /^https?:\/\//i.test(item.previewUrl)) {
        try {
          inputSrc = assertSafeHttpUrl(item.previewUrl);
          isRemote = true;
        } catch {
          return null;
        }
      }
      if (!inputSrc) return null;

      const tmpPath = `${posterPath}.tmp-${process.pid}-${Date.now()}.jpg`;
      const env = { ...process.env };
      if (isRemote && !isLoopbackUrl(inputSrc)) {
        const proxyUrl = await detectSystemProxy();
        if (proxyUrl) {
          env.HTTP_PROXY = proxyUrl;
          env.HTTPS_PROXY = proxyUrl;
          env.http_proxy = proxyUrl;
          env.https_proxy = proxyUrl;
        }
      }

      const args = [
        '-y',
        '-hide_banner',
        '-loglevel', 'error',
        '-ss', '0',
        '-i', inputSrc,
        '-frames:v', '1',
        '-vf', "scale='min(640,iw)':-2",
        '-q:v', '4',
        tmpPath,
      ];

      const exitCode = await new Promise((resolve) => {
        const child = spawn(ffmpegBin, args, {
          stdio: ['ignore', 'ignore', 'ignore'],
          windowsHide: true,
          env,
        });
        const timer = setTimeout(() => {
          try { child.kill('SIGTERM'); } catch {}
          resolve(-1);
        }, 15_000);
        timer.unref?.();
        child.on('error', () => { clearTimeout(timer); resolve(-1); });
        child.on('close', (code) => { clearTimeout(timer); resolve(code ?? -1); });
      });

      if (exitCode === 0) {
        try {
          const st = await fs.stat(tmpPath);
          if (st.size > 0) {
            try {
              await fs.rename(tmpPath, posterPath);
            } catch {
              await fs.copyFile(tmpPath, posterPath);
              await fs.rm(tmpPath, { force: true }).catch(() => {});
            }
            return posterPath;
          }
        } catch {}
      }
      await fs.rm(tmpPath, { force: true }).catch(() => {});
      return null;
    }).finally(() => {
      posterInFlight.delete(item.id);
    });

    posterInFlight.set(item.id, task);
    return task;
  }

  async function probeRemoteMeta(url) {
    const cached = metaCache.get(url);
    if (cached && Date.now() - cached.at < 30 * 60_000) return cached;
    const inflight = probeInFlight.get(url);
    if (inflight) return inflight;

    const task = withRemoteSlot(async () => {
      let safeUrl;
      try { safeUrl = assertSafeHttpUrl(url); } catch { return { size: 0, contentType: '', at: Date.now() }; }
      const proxyUrl = await detectSystemProxy();
      const args = ['-fsI', '-L', '--proto', '=https,http', '--proto-redir', '=https', '--connect-timeout', '10', '--max-time', '15'];
      if (proxyUrl && !isLoopbackUrl(safeUrl)) args.push('--proxy', proxyUrl);
      args.push('--', safeUrl);
      const { code, out } = await new Promise((resolve) => {
        const child = spawn(curlBin, args, { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
        const dec = new StringDecoder('utf8');
        let buf = '';
        const timer = setTimeout(() => { try { child.kill('SIGTERM'); } catch {} resolve({ code: -1, out: buf }); }, 18_000);
        timer.unref?.();
        child.stdout.on('data', (d) => (buf += dec.write(d)));
        child.on('error', () => { clearTimeout(timer); resolve({ code: -1, out: '' }); });
        child.on('close', (exitCode) => {
          clearTimeout(timer);
          buf += dec.end();
          resolve({ code: exitCode, out: buf });
        });
      });
      if (code !== 0) return { size: 0, contentType: '', at: Date.now() };
      const clMatches = Array.from(out.matchAll(/^Content-Length:\s*(\d+)/gim));
      const ctMatches = Array.from(out.matchAll(/^Content-Type:\s*([^\r\n;]+)/gim));
      const size = clMatches.length ? Number(clMatches[clMatches.length - 1][1]) : 0;
      const contentType = ctMatches.length ? ctMatches[ctMatches.length - 1][1].trim() : '';
      if (/^text\/html/i.test(contentType)) return { size: 0, contentType: '', at: Date.now() };
      const info = { size, contentType, at: Date.now() };
      if (size > 0) {
        if (metaCache.size >= MAX_META_CACHE) {
          const oldest = metaCache.keys().next().value;
          if (oldest !== undefined) metaCache.delete(oldest);
        }
        metaCache.set(url, info);
      }
      return info;
    }).finally(() => {
      probeInFlight.delete(url);
    });

    probeInFlight.set(url, task);
    return task;
  }

  function setCorsHeaders(res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Range, Content-Length, Accept-Ranges');
    res.setHeader('X-Content-Type-Options', 'nosniff');
  }

  async function serveDiskFile(filePath, contentType, req, res) {
    const st = await fs.stat(filePath);
    const totalSize = st.size;
    setCorsHeaders(res);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=3600');

    const range = parseRangeHeader(req.headers.range, totalSize);
    if (range?.invalid) {
      res.statusCode = 416;
      res.setHeader('Content-Range', `bytes */${totalSize}`);
      res.end();
      return;
    }

    if (range) {
      res.statusCode = 206;
      res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${totalSize}`);
      res.setHeader('Content-Length', String(range.end - range.start + 1));
      if (req.method === 'HEAD') { res.end(); return; }
      const stream = fsSync.createReadStream(filePath, { start: range.start, end: range.end });
      stream.on('error', () => { if (!res.headersSent) res.statusCode = 500; res.end(); });
      res.on('close', () => { if (!res.writableEnded) stream.destroy(); });
      stream.pipe(res);
      return;
    }

    res.statusCode = 200;
    res.setHeader('Content-Length', String(totalSize));
    if (req.method === 'HEAD') { res.end(); return; }
    const stream = fsSync.createReadStream(filePath);
    stream.on('error', () => { if (!res.headersSent) res.statusCode = 500; res.end(); });
    res.on('close', () => { if (!res.writableEnded) stream.destroy(); });
    stream.pipe(res);
  }

  async function proxySmallRange(url, start, end, totalSize, contentType, req, res) {
    if (req.method === 'HEAD') {
      setCorsHeaders(res);
      res.statusCode = 206;
      res.setHeader('Content-Type', contentType);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
      res.setHeader('Content-Length', String(end - start + 1));
      res.end();
      return;
    }

    const cacheKey = `${url}|${start}-${end}`;
    const cachedBuf = probeChunkCache.get(cacheKey);
    if (cachedBuf) {
      probeChunkCache.delete(cacheKey);
      probeChunkCache.set(cacheKey, cachedBuf);
      setCorsHeaders(res);
      res.statusCode = 206;
      res.setHeader('Content-Type', contentType);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
      res.setHeader('Content-Length', String(cachedBuf.length));
      res.end(cachedBuf);
      return;
    }

    await withRemoteSlot(async () => {
      let safeUrl;
      try { safeUrl = assertSafeHttpUrl(url); } catch { res.statusCode = 400; res.end('unsafe url'); return; }
      const proxyUrl = await detectSystemProxy();
      const args = ['-fsSL', '--proto', '=https,http', '--proto-redir', '=https', '--connect-timeout', '10', '--max-time', '25', '-r', `${start}-${end}`];
      if (proxyUrl && !isLoopbackUrl(safeUrl)) args.push('--proxy', proxyUrl);
      args.push('--', safeUrl);

      await new Promise((resolve) => {
        const child = spawn(curlBin, args, { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true });
        let started = false;
        let finished = false;
        let aborted = false;
        let totalBytes = 0;
        const maxCacheBytes = METADATA_PROBE_CAP + 4096;
        const chunks = [];
        const done = () => {
          if (finished) return;
          finished = true;
          resolve();
        };
        res.on('close', () => {
          if (!res.writableEnded) {
            aborted = true;
            try { child.kill('SIGTERM'); } catch {}
            done();
          }
        });
        child.stdout.on('data', (chunk) => {
          if (!started) {
            started = true;
            setCorsHeaders(res);
            res.statusCode = 206;
            res.setHeader('Content-Type', contentType);
            res.setHeader('Accept-Ranges', 'bytes');
            res.setHeader('Cache-Control', 'private, max-age=3600');
            res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
            res.setHeader('Content-Length', String(end - start + 1));
          }
          totalBytes += chunk.length;
          if (totalBytes <= maxCacheBytes) {
            chunks.push(chunk);
          }
          if (!res.writableEnded) {
            const ok = res.write(chunk);
            if (!ok) {
              child.stdout.pause();
              res.once('drain', () => child.stdout.resume());
            }
          }
        });
        child.on('error', () => {
          if (!res.headersSent) {
            res.statusCode = 502;
            res.end('upstream error');
          } else if (!res.writableEnded) {
            res.end();
          }
          done();
        });
        child.on('close', (code) => {
          if (code === 0 && started && !aborted && totalBytes > 0 && totalBytes <= maxCacheBytes) {
            if (probeChunkCache.size >= MAX_PROBE_CHUNK_CACHE) {
              const oldest = probeChunkCache.keys().next().value;
              if (oldest !== undefined) probeChunkCache.delete(oldest);
            }
            probeChunkCache.set(cacheKey, Buffer.concat(chunks));
          }
          if (!started && !res.headersSent) {
            res.statusCode = 502;
            res.end(`upstream failed (${code})`);
          } else if (!res.writableEnded) {
            res.end();
          }
          done();
        });
      });
    });
  }

  async function ensureProgressiveDownload(item, ext, totalSize, contentType) {
    const existing = downloads.get(item.id);
    if (existing) return existing;

    const finalPath = path.join(cacheDir, `${safeId(item.id)}${ext}`);
    const partPath = `${finalPath}.part-${process.pid}-${Date.now()}`;
    const dl = {
      id: item.id,
      partPath,
      finalPath,
      totalSize,
      contentType,
      bytesWritten: 0,
      done: false,
      error: null,
      waiters: new Set(),
      child: null,
    };
    downloads.set(item.id, dl);

    const notify = () => {
      for (const fn of Array.from(dl.waiters)) {
        dl.waiters.delete(fn);
        fn();
      }
    };

    let safeDlUrl;
    try { safeDlUrl = assertSafeHttpUrl(item.previewUrl); } catch (e) { throw new Error('unsafe preview url'); }
    const proxyUrl = await detectSystemProxy();
    const args = ['-fsSL', '--proto', '=https,http', '--proto-redir', '=https', '--connect-timeout', '15', '--max-time', '240', '--retry', '2'];
    if (proxyUrl && !isLoopbackUrl(safeDlUrl)) args.push('--proxy', proxyUrl);
    args.push('--', safeDlUrl);

    const writeStream = fsSync.createWriteStream(partPath);
    const child = spawn(curlBin, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    dl.child = child;
    const errDec = new StringDecoder('utf8');
    let stderrTail = '';
    let failed = false;

    const failDownload = (err) => {
      if (failed) return;
      failed = true;
      dl.error = err;
      dl.done = true;
      downloads.delete(item.id);
      try { child.kill('SIGTERM'); } catch {}
      try { writeStream.destroy(); } catch {}
      fs.rm(partPath, { force: true }).catch(() => {});
      notify();
    };

    writeStream.on('error', (err) => {
      failDownload(err);
    });

    child.stdout.on('data', (chunk) => {
      if (failed) return;
      writeStream.write(chunk, (wErr) => {
        if (wErr) {
          failDownload(wErr);
          return;
        }
        dl.bytesWritten += chunk.length;
        notify();
      });
    });
    child.stderr.on('data', (d) => {
      stderrTail = (stderrTail + errDec.write(d)).slice(-400);
    });
    child.on('error', (err) => {
      failDownload(err);
    });
    child.on('close', (code) => {
      if (failed) return;
      stderrTail += errDec.end();
      writeStream.end(async () => {
        if (failed) return;
        if (code === 0 && dl.bytesWritten > 0) {
          if (dl.totalSize <= 0) dl.totalSize = dl.bytesWritten;
          let moved = false;
          let lastErr = null;
          for (let attempt = 0; attempt < 3; attempt++) {
            try {
              await fs.rename(partPath, finalPath);
              moved = true;
              break;
            } catch (renErr) {
              lastErr = renErr;
              await new Promise((r) => setTimeout(r, 150));
            }
          }
          if (!moved) {
            try {
              await fs.copyFile(partPath, finalPath);
              await fs.rm(partPath, { force: true }).catch(() => {});
              moved = true;
            } catch (cpErr) {
              lastErr = cpErr;
            }
          }
          if (moved) {
            dl.done = true;
            notify();
            setTimeout(() => downloads.delete(item.id), 15_000).unref?.();
            evictCacheIfNeeded(cacheDir).catch(() => {});
            return;
          }
          dl.error = lastErr;
        } else {
          dl.error = new Error(stderrTail.trim() || `curl exit ${code}`);
        }
        dl.done = true;
        downloads.delete(item.id);
        fs.rm(partPath, { force: true }).catch(() => {});
        notify();
      });
    });

    return dl;
  }

  async function serveProgressiveRange(dl, req, res, start, end, isRange = true) {
    setCorsHeaders(res);
    res.statusCode = isRange ? 206 : 200;
    res.setHeader('Content-Type', dl.contentType);
    res.setHeader('Accept-Ranges', 'bytes');
    if (isRange) {
      res.setHeader('Content-Range', `bytes ${start}-${end}/${dl.totalSize}`);
    }
    res.setHeader('Content-Length', String(end - start + 1));
    if (req.method === 'HEAD') { res.end(); return; }

    let closed = false;
    res.on('close', () => {
      if (!res.writableEnded) closed = true;
    });

    let cursor = start;
    const chunkBuf = Buffer.alloc(64 * 1024);

    while (cursor <= end && !closed) {
      if (dl.bytesWritten > cursor) {
        const availableEnd = Math.min(end, dl.bytesWritten - 1);
        const readLen = Math.min(chunkBuf.length, availableEnd - cursor + 1);
        const fileToRead = dl.done && fsSync.existsSync(dl.finalPath) ? dl.finalPath : dl.partPath;
        let bytesRead = 0;
        try {
          const fh = await fs.open(fileToRead, 'r');
          try {
            const out = await fh.read(chunkBuf, 0, readLen, cursor);
            bytesRead = out.bytesRead;
          } finally {
            await fh.close();
          }
        } catch {
          if (dl.done && fsSync.existsSync(dl.finalPath)) continue;
          break;
        }
        if (bytesRead <= 0) {
          if (dl.done) break;
          await new Promise((r) => {
            const wake = () => { clearTimeout(t); r(); };
            const t = setTimeout(() => { dl.waiters.delete(wake); r(); }, 150);
            dl.waiters.add(wake);
          });
          continue;
        }
        cursor += bytesRead;
        const ok = res.write(chunkBuf.subarray(0, bytesRead));
        if (!ok && !closed) {
          await new Promise((r) => {
            const done = () => {
              res.removeListener('drain', done);
              res.removeListener('close', done);
              r();
            };
            res.once('drain', done);
            res.once('close', done);
          });
        }
      } else if (dl.done) {
        break;
      } else {
        await new Promise((r) => {
          const wake = () => { clearTimeout(t); r(); };
          const t = setTimeout(() => { dl.waiters.delete(wake); r(); }, 300);
          dl.waiters.add(wake);
        });
      }
    }
    if (!closed && !res.writableEnded) res.end();
  }

  const server = http.createServer(async (req, res) => {
    try {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      const hostHeader = String(req.headers.host || '');
      if (hostHeader && !/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(hostHeader)) {
        res.statusCode = 403;
        res.end('forbidden');
        return;
      }
      if (req.method === 'OPTIONS') {
        setCorsHeaders(res);
        res.statusCode = 204;
        res.end();
        return;
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.statusCode = 405;
        res.end();
        return;
      }

      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
      if (!timingSafeTokenEqual(reqUrl.searchParams.get('t'), token)) {
        res.statusCode = 403;
        res.end('forbidden');
        return;
      }

      const id = reqUrl.searchParams.get('id') || '';
      const forceCache = reqUrl.searchParams.get('cache') === '1';
      if (!id) {
        res.statusCode = 400;
        res.end('missing id');
        return;
      }

      const state = await store.load();
      const item = (state.gallery || []).find((g) => g.id === id);
      if (!item) {
        res.statusCode = 404;
        res.end('not found');
        return;
      }

      const { ext, contentType: inferredMime } = inferExtAndMime(item.previewUrl, item.type, item.localPath);

      // 0. Static disk-cached JPEG poster thumbnail (instant 0ms, zero video decoder spinners)
      if (reqUrl.pathname === '/poster') {
        const posterPath = await ensurePoster(item, ext);
        if (!posterPath) {
          res.statusCode = 404;
          res.end('no poster');
          return;
        }
        const st = await fs.stat(posterPath);
        setCorsHeaders(res);
        res.statusCode = 200;
        res.setHeader('Content-Type', 'image/jpeg');
        res.setHeader('Cache-Control', 'private, max-age=86400');
        res.setHeader('Content-Length', String(st.size));
        if (req.method === 'HEAD') { res.end(); return; }
        const stream = fsSync.createReadStream(posterPath);
        stream.on('error', () => { if (!res.headersSent) res.statusCode = 500; res.end(); });
        res.on('close', () => { if (!res.writableEnded) stream.destroy(); });
        stream.pipe(res);
        return;
      }

      // 1. User's permanently saved local file (contained in localSaveDir & safe media extension)
      const saveDir = state.settings?.localSaveDir || '';
      if (item.localPath && isAllowedMediaFile(item.localPath, saveDir) && fsSync.existsSync(item.localPath)) {
        await serveDiskFile(item.localPath, inferredMime, req, res);
        return;
      }

      // 2. Previously cached stream file
      const cachedPath = path.join(cacheDir, `${safeId(item.id)}${ext}`);
      if (fsSync.existsSync(cachedPath)) {
        await serveDiskFile(cachedPath, inferredMime, req, res);
        return;
      }

      if (!item.previewUrl || !/^https?:\/\//i.test(item.previewUrl)) {
        res.statusCode = 404;
        res.end('no previewUrl');
        return;
      }

      // Prefetch endpoint (non-blocking warm cache)
      if (reqUrl.pathname === '/prefetch') {
        const meta = await probeRemoteMeta(item.previewUrl);
        if (meta.size > 0) {
          ensureProgressiveDownload(item, ext, meta.size, meta.contentType || inferredMime).catch(() => {});
        }
        setCorsHeaders(res);
        res.statusCode = 202;
        res.end('accepted');
        return;
      }

      const meta = await probeRemoteMeta(item.previewUrl);
      const totalSize = meta.size;
      const contentType = meta.contentType || inferredMime;
      if (totalSize <= 0) {
        // Cannot determine length safely; redirect back to original URL without leaking token
        setCorsHeaders(res);
        res.setHeader('Referrer-Policy', 'no-referrer');
        res.statusCode = 302;
        res.setHeader('Location', item.previewUrl);
        res.end();
        return;
      }

      if (req.method === 'HEAD') {
        setCorsHeaders(res);
        res.statusCode = 200;
        res.setHeader('Content-Type', contentType);
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Content-Length', String(totalSize));
        res.end();
        return;
      }

      const range = parseRangeHeader(req.headers.range, totalSize);
      if (range?.invalid) {
        res.statusCode = 416;
        res.setHeader('Content-Range', `bytes */${totalSize}`);
        res.end();
        return;
      }

      const activeDl = downloads.get(item.id);
      const reqStart = range ? range.start : 0;
      const reqEnd = range ? range.end : totalSize - 1;

      // For initial preload="metadata" probes on audio/video (explicit Range starting at 0),
      // cap to first 256 KB so cards render fast without pulling whole videos.
      // Never truncate images or non-Range requests.
      if (range && item.type !== 'image' && !forceCache && !activeDl && reqStart === 0 && totalSize > METADATA_PROBE_CAP) {
        const probeEnd = Math.min(reqEnd, METADATA_PROBE_CAP - 1);
        await proxySmallRange(item.previewUrl, 0, probeEnd, totalSize, contentType, req, res);
        return;
      }

      // Playback started, explicit ?cache=1, or non-Range full image/file request
      const dl = await ensureProgressiveDownload(item, ext, totalSize, contentType);
      await serveProgressiveRange(dl, req, res, reqStart, reqEnd, Boolean(range));
    } catch {
      if (!res.headersSent) {
        res.statusCode = 500;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end('internal error');
      } else {
        res.end();
      }
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve();
    });
  });

  const addr = server.address();
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  server.unref();

  // Background pre-warm posters for all video items already on local disk / media_cache
  (async () => {
    const st = await store.load();
    const gallery = Array.isArray(st?.gallery) ? st.gallery : [];
    for (const item of gallery) {
      if (!item || item.type !== 'video') continue;
      const { ext } = inferExtAndMime(item.previewUrl, item.type, item.localPath);
      const cachedPath = path.join(cacheDir, `${safeId(item.id)}${ext}`);
      const hasLocal = (item.localPath && fsSync.existsSync(item.localPath)) || fsSync.existsSync(cachedPath);
      if (hasLocal) {
        await ensurePoster(item, ext).catch(() => {});
      }
    }
  })().catch(() => {});

  return {
    baseUrl,
    port: addr.port,
    token,
    close() {
      for (const dl of downloads.values()) {
        try { dl.child?.kill('SIGTERM'); } catch {}
        fs.rm(dl.partPath, { force: true }).catch(() => {});
      }
      downloads.clear();
      try { server.close(); } catch {}
    },
  };
}
