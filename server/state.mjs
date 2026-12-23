import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  DEFAULT_CATALOG,
  DEFAULT_RECIPES,
  DEFAULT_DRAFT_BY_TAB,
} from './default-catalog.mjs';

const MAX_GALLERY_ITEMS = 60;
const MAX_RECIPES = 80;
const MAX_QUOTE_CACHE = 250;
const MAX_ACTIVE_JOBS = 10;
const MAX_HIDDEN_IDS = 500;

function nowIso() {
  return new Date().toISOString();
}

export function getDefaultSaveDir() {
  return path.join(os.homedir(), 'Higgsfield');
}

export function createInitialState() {
  return {
    version: 1,
    account: {
      credits: null,
      plan: '',
      unlimAvailable: false,
      unlimRemaining: null,
      unlimExpiresAt: null,
      freeGens: [],
      workspaceName: '',
      syncedAt: null,
    },
    catalog: {
      image: DEFAULT_CATALOG.image,
      video: DEFAULT_CATALOG.video,
      motion: DEFAULT_CATALOG.motion,
      audio: DEFAULT_CATALOG.audio,
      threeD: DEFAULT_CATALOG.threeD,
      syncedAt: null,
    },
    ui: {
      activeTab: 'image',
      themeMode: 'auto',
      language: 'auto',
      drafts: structuredClone(DEFAULT_DRAFT_BY_TAB),
    },
    settings: {
      localSaveDir: getDefaultSaveDir(),
      autoDownloadLocal: true,
    },
    quote: null,
    quoteCache: {},
    voices: [],
    favoriteIds: [],
    hiddenIds: [],
    activeJobs: [],
    gallery: [],
    recipes: structuredClone(DEFAULT_RECIPES),
    statusBanner: {
      level: 'info',
      text: '首次使用请点右上角刷新图标同步你的 Higgsfield 账号余额、模型与历史作品。',
      updatedAt: nowIso(),
    },
  };
}

function mergeCatalogList(savedList, defaultList) {
  if (!Array.isArray(savedList) || savedList.length === 0) return defaultList;
  const byId = new Set(savedList.map((m) => m?.id).filter(Boolean));
  const merged = [...savedList];
  for (const d of defaultList || []) {
    if (d?.id && !byId.has(d.id)) {
      merged.push(d);
      byId.add(d.id);
    }
  }
  return merged;
}

function mergeRecipesList(savedList, defaultList) {
  if (!Array.isArray(savedList) || savedList.length === 0) return defaultList;
  const byId = new Set(savedList.map((r) => r?.id).filter(Boolean));
  const merged = [...savedList];
  for (const d of defaultList || []) {
    if (d?.id && !byId.has(d.id)) {
      merged.push(d);
      byId.add(d.id);
    }
  }
  return merged.slice(0, MAX_RECIPES);
}

function normalizeGalleryLocalPath(item) {
  if (!item || typeof item !== 'object') return item;
  if (process.platform === 'win32' && typeof item.localPath === 'string' && item.localPath.includes('\\\\')) {
    return { ...item, localPath: item.localPath.replace(/(?!^)\\\\+/g, '\\') };
  }
  return item;
}

function mergeWithDefaults(parsed) {
  const base = createInitialState();
  if (!parsed || typeof parsed !== 'object') return base;
  const mergedDrafts = { ...base.ui.drafts };
  if (parsed.ui?.drafts && typeof parsed.ui.drafts === 'object') {
    for (const key of Object.keys(mergedDrafts)) {
      if (parsed.ui.drafts[key] && typeof parsed.ui.drafts[key] === 'object') {
        mergedDrafts[key] = { ...mergedDrafts[key], ...parsed.ui.drafts[key] };
      }
    }
  }
  return {
    ...base,
    account: { ...base.account, ...(parsed.account || {}) },
    catalog: {
      image: mergeCatalogList(parsed.catalog?.image, base.catalog.image),
      video: mergeCatalogList(parsed.catalog?.video, base.catalog.video),
      motion: mergeCatalogList(parsed.catalog?.motion, base.catalog.motion),
      audio: mergeCatalogList(parsed.catalog?.audio, base.catalog.audio),
      threeD: mergeCatalogList(parsed.catalog?.threeD, base.catalog.threeD),
      syncedAt: parsed.catalog?.syncedAt ?? null,
    },
    ui: {
      activeTab: parsed.ui?.activeTab || base.ui.activeTab,
      themeMode:
        parsed.ui?.themeMode === 'studio_light' ||
        parsed.ui?.themeMode === 'studio_dark' ||
        parsed.ui?.themeMode === 'auto'
          ? parsed.ui.themeMode
          : 'auto',
      language:
        parsed.ui?.language === 'zh' ||
        parsed.ui?.language === 'en' ||
        parsed.ui?.language === 'auto'
          ? parsed.ui.language
          : 'auto',
      drafts: mergedDrafts,
    },
    settings: {
      localSaveDir:
        typeof parsed.settings?.localSaveDir === 'string' && parsed.settings.localSaveDir.trim()
          ? parsed.settings.localSaveDir.trim()
          : base.settings.localSaveDir,
      autoDownloadLocal:
        typeof parsed.settings?.autoDownloadLocal === 'boolean'
          ? parsed.settings.autoDownloadLocal
          : base.settings.autoDownloadLocal,
    },
    quote: parsed.quote || null,
    quoteCache: parsed.quoteCache && typeof parsed.quoteCache === 'object' ? parsed.quoteCache : {},
    voices: Array.isArray(parsed.voices) ? parsed.voices : [],
    favoriteIds: Array.isArray(parsed.favoriteIds) ? parsed.favoriteIds.filter((x) => typeof x === 'string') : [],
    hiddenIds: Array.isArray(parsed.hiddenIds) ? parsed.hiddenIds.filter((x) => typeof x === 'string').slice(0, MAX_HIDDEN_IDS) : [],
    activeJobs: Array.isArray(parsed.activeJobs) ? parsed.activeJobs.slice(0, MAX_ACTIVE_JOBS) : [],
    gallery: Array.isArray(parsed.gallery)
      ? parsed.gallery.slice(0, MAX_GALLERY_ITEMS).map(normalizeGalleryLocalPath)
      : [],
    recipes: mergeRecipesList(parsed.recipes, base.recipes),
    statusBanner: parsed.statusBanner || base.statusBanner,
  };
}

export class StudioStateStore {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.statePath = path.join(dataDir, 'state.json');
    this.state = null;
    this.lastMtimeMs = 0;
    this._seq = 0;
    this._writeQueue = Promise.resolve();
  }

  async load(force = false) {
    await fs.mkdir(this.dataDir, { recursive: true });
    let diskMtime = 0;
    try {
      const st = await fs.stat(this.statePath);
      diskMtime = st.mtimeMs;
    } catch {
      diskMtime = 0;
    }

    if (!force && this.state && diskMtime === this.lastMtimeMs) {
      return this.state;
    }

    if (diskMtime > 0) {
      try {
        const raw = await fs.readFile(this.statePath, 'utf8');
        this.state = mergeWithDefaults(JSON.parse(raw));
        this.lastMtimeMs = diskMtime;
        // Auto-recover stale activeJobs and purge invalid non-numeric quoteCache entries
        let dirty = false;
        const nowMs = Date.now();
        if (Array.isArray(this.state.activeJobs)) {
          for (const j of this.state.activeJobs) {
            if (['countdown', 'queued', 'uploading', 'running', 'downloading'].includes(j.status)) {
              const updatedMs = Date.parse(j.updatedAt || j.startedAt || '');
              if (!Number.isFinite(updatedMs) || nowMs - updatedMs > 8 * 60 * 1000) {
                j.status = 'failed';
                j.message = '上次任务已超时或中断，请重试或手动点击「保存」';
                j.updatedAt = nowIso();
                dirty = true;
              }
            }
          }
        }
        if (this.state.quoteCache && typeof this.state.quoteCache === 'object') {
          for (const [k, v] of Object.entries(this.state.quoteCache)) {
            if (v && v.numericCost === null && String(v.costText || '').length > 16) {
              delete this.state.quoteCache[k];
              dirty = true;
            }
          }
        }
        if (dirty) {
          await this.save();
        }
        return this.state;
      } catch {
        if (this.state) return this.state;
      }
    }

    this.state = createInitialState();
    this.lastMtimeMs = 0;
    return this.state;
  }

  async _writeDisk() {
    await fs.mkdir(this.dataDir, { recursive: true });
    const payload = JSON.stringify(this.state, null, 2);
    const tmpPath = `${this.statePath}.tmp-${process.pid}-${Date.now()}-${++this._seq}`;
    try {
      await fs.writeFile(tmpPath, payload, 'utf8');
      await fs.rename(tmpPath, this.statePath);
    } catch {
      await fs.writeFile(this.statePath, payload, 'utf8');
      await fs.rm(tmpPath, { force: true }).catch(() => {});
    }
    try {
      const st = await fs.stat(this.statePath);
      this.lastMtimeMs = st.mtimeMs;
    } catch {
      this.lastMtimeMs = Date.now();
    }
    return this.state;
  }

  save() {
    const run = () => this._writeDisk();
    this._writeQueue = this._writeQueue.then(run, run);
    return this._writeQueue;
  }

  getSnapshot() {
    return this.state;
  }

  async updateDraft({ activeTab, themeMode, language, tab, draft }) {
    await this.load();
    if (activeTab) this.state.ui.activeTab = activeTab;
    if (themeMode === 'auto' || themeMode === 'studio_dark' || themeMode === 'studio_light') {
      this.state.ui.themeMode = themeMode;
    }
    if (language === 'auto' || language === 'zh' || language === 'en') {
      this.state.ui.language = language;
    }
    if (tab && draft && typeof draft === 'object' && this.state.ui.drafts[tab]) {
      this.state.ui.drafts[tab] = {
        ...this.state.ui.drafts[tab],
        ...draft,
      };
    }
    return this.save();
  }

  async setBanner(level, text) {
    await this.load();
    this.state.statusBanner = { level, text, updatedAt: nowIso() };
    return this.save();
  }

  async syncState({ account, catalogUpdates, quote, galleryItems, statusBanner }) {
    await this.load();
    if (account && typeof account === 'object') {
      this.state.account = {
        ...this.state.account,
        ...Object.fromEntries(Object.entries(account).filter(([, v]) => v !== undefined)),
        syncedAt: nowIso(),
      };
    }
    if (Array.isArray(catalogUpdates)) {
      for (const upd of catalogUpdates) {
        if (!upd || !upd.outputType || !Array.isArray(upd.models)) continue;
        const key = upd.outputType;
        if (!['image', 'video', 'motion', 'audio', 'threeD'].includes(key)) continue;
        if (upd.replace) {
          this.state.catalog[key] = upd.models;
        } else {
          const byId = new Map();
          for (const existing of this.state.catalog[key] || []) {
            byId.set(existing.id, existing);
          }
          for (const incoming of upd.models) {
            if (incoming?.id) byId.set(incoming.id, incoming);
          }
          this.state.catalog[key] = Array.from(byId.values());
        }
        this.state.catalog.syncedAt = nowIso();
      }
    }
    if (quote && typeof quote === 'object') {
      if (quote.clear) {
        this.state.quote = null;
      } else {
        this.state.quote = {
          hash: quote.hash || '',
          model: quote.model || '',
          costText: quote.costText || '',
          quoteRef: quote.quoteRef || '',
          rawText: quote.rawText || '',
          createdAt: nowIso(),
        };
      }
    }
    if (Array.isArray(galleryItems) && galleryItems.length > 0) {
      const hidden = new Set(Array.isArray(this.state.hiddenIds) ? this.state.hiddenIds : []);
      const byId = new Map();
      for (const existing of this.state.gallery || []) {
        if (existing?.id) byId.set(existing.id, { ...existing });
      }
      for (const incoming of galleryItems) {
        if (!incoming?.id || hidden.has(incoming.id)) continue;
        const prev = byId.get(incoming.id);
        if (prev) {
          byId.set(incoming.id, {
            ...prev,
            type: incoming.type || prev.type,
            model: incoming.model && incoming.model !== 'auto' ? incoming.model : prev.model || incoming.model || 'auto',
            status: incoming.status || prev.status || 'completed',
            prompt: incoming.prompt && incoming.prompt.trim() ? incoming.prompt : (prev.prompt || ''),
            previewUrl: incoming.previewUrl || prev.previewUrl || '',
            aspectRatio: incoming.aspectRatio || prev.aspectRatio || '',
            createdAt: incoming.createdAt || prev.createdAt || '',
            params: incoming.params && Object.keys(incoming.params).length > 0 ? { ...(prev.params || {}), ...incoming.params } : (prev.params || {}),
            localPath: incoming.localPath || prev.localPath,
            source: prev.source || incoming.source || 'official',
          });
        } else {
          byId.set(incoming.id, { ...incoming });
        }
      }
      const merged = Array.from(byId.values());
      merged.sort((a, b) => {
        const ta = Date.parse(a.createdAt || '') || 0;
        const tb = Date.parse(b.createdAt || '') || 0;
        return tb - ta;
      });
      this.state.gallery = merged.slice(0, MAX_GALLERY_ITEMS);
    }
    if (statusBanner?.text) {
      this.state.statusBanner = {
        level: statusBanner.level || 'info',
        text: statusBanner.text,
        updatedAt: nowIso(),
      };
    }
    return this.save();
  }

  async clearQuote() {
    await this.load();
    this.state.quote = null;
    return this.save();
  }

  async setQuoteCacheEntry(key, entry) {
    return this.setQuoteCacheEntries({ [key]: entry });
  }

  async setQuoteCacheEntries(mapObj) {
    if (!mapObj || typeof mapObj !== 'object') return this.load();
    await this.load();
    if (!this.state.quoteCache || typeof this.state.quoteCache !== 'object') {
      this.state.quoteCache = {};
    }
    const ts = nowIso();
    let changed = false;
    for (const [key, entry] of Object.entries(mapObj)) {
      if (!key || !entry || typeof entry !== 'object') continue;
      this.state.quoteCache[key] = {
        costText: entry.costText || '',
        numericCost: typeof entry.numericCost === 'number' && Number.isFinite(entry.numericCost) ? entry.numericCost : null,
        quoteRef: entry.quoteRef || '',
        model: entry.model || '',
        rawText: entry.rawText || '',
        updatedAt: ts,
      };
      changed = true;
    }
    if (!changed) return this.state;
    const entries = Object.entries(this.state.quoteCache);
    if (entries.length > MAX_QUOTE_CACHE) {
      entries.sort((a, b) => String(b[1]?.updatedAt || '').localeCompare(String(a[1]?.updatedAt || '')));
      this.state.quoteCache = Object.fromEntries(entries.slice(0, MAX_QUOTE_CACHE));
    }
    return this.save();
  }

  async setVoices(voices) {
    await this.load();
    if (Array.isArray(voices)) {
      this.state.voices = voices;
    }
    return this.save();
  }

  async toggleFavorite(id) {
    await this.load();
    const cur = new Set(Array.isArray(this.state.favoriteIds) ? this.state.favoriteIds : []);
    if (cur.has(id)) cur.delete(id);
    else cur.add(id);
    this.state.favoriteIds = Array.from(cur);
    return this.save();
  }

  async upsertActiveJob(job) {
    await this.load();
    const list = Array.isArray(this.state.activeJobs) ? [...this.state.activeJobs] : [];
    const idx = list.findIndex((j) => j.jobId === job.jobId);
    const updated = {
      ...(idx >= 0 ? list[idx] : {}),
      ...job,
      updatedAt: nowIso(),
    };
    if (idx >= 0) {
      list[idx] = updated;
    } else {
      list.unshift(updated);
    }
    this.state.activeJobs = list.slice(0, MAX_ACTIVE_JOBS);
    return this.save();
  }

  async pruneFinishedJobs() {
    await this.load();
    const list = Array.isArray(this.state.activeJobs) ? this.state.activeJobs : [];
    this.state.activeJobs = list.filter(
      (j) => j.status !== 'completed' && j.status !== 'failed' && j.status !== 'cancelled',
    );
    return this.save();
  }

  async updateSettings({ localSaveDir, autoDownloadLocal }) {
    await this.load();
    if (typeof localSaveDir === 'string' && localSaveDir.trim()) {
      this.state.settings.localSaveDir = localSaveDir.trim();
    }
    if (typeof autoDownloadLocal === 'boolean') {
      this.state.settings.autoDownloadLocal = autoDownloadLocal;
    }
    return this.save();
  }

  async setGalleryItemLocalPath(id, localPath) {
    await this.load();
    const idx = this.state.gallery.findIndex((item) => item.id === id);
    if (idx >= 0) {
      this.state.gallery[idx] = { ...this.state.gallery[idx], localPath };
      return this.save();
    }
    return this.state;
  }

  async deleteGalleryItem(id) {
    await this.load();
    this.state.gallery = this.state.gallery.filter((item) => item.id !== id);
    const hidden = new Set(Array.isArray(this.state.hiddenIds) ? this.state.hiddenIds : []);
    if (id) hidden.add(id);
    this.state.hiddenIds = Array.from(hidden).slice(-MAX_HIDDEN_IDS);
    return this.save();
  }

  async restoreHiddenItems() {
    await this.load();
    this.state.hiddenIds = [];
    return this.save();
  }

  async manageRecipe({ action, recipe, id }) {
    await this.load();
    if (action === 'save' && recipe && recipe.name) {
      const newRecipe = {
        id: recipe.id || `recipe-${Date.now()}`,
        name: String(recipe.name).slice(0, 60),
        description: String(recipe.description || '').slice(0, 140),
        tab: recipe.tab || 'image',
        model: recipe.model || 'auto',
        prompt: String(recipe.prompt || ''),
        aspectRatio: recipe.aspectRatio || '16:9',
        useCase: recipe.useCase || 'film_story',
        params: recipe.params && typeof recipe.params === 'object' ? recipe.params : {},
        tags: Array.isArray(recipe.tags) ? recipe.tags.slice(0, 6) : [],
        isBuiltIn: false,
        createdAt: nowIso(),
      };
      const existingIdx = this.state.recipes.findIndex((r) => r.id === newRecipe.id);
      if (existingIdx >= 0) {
        this.state.recipes[existingIdx] = newRecipe;
      } else {
        this.state.recipes = [newRecipe, ...this.state.recipes].slice(0, MAX_RECIPES);
      }
    } else if (action === 'delete' && id) {
      this.state.recipes = this.state.recipes.filter((r) => r.id !== id);
    }
    return this.save();
  }
}
