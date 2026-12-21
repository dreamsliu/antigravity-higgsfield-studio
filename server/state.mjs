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
      themeMode: 'studio_dark',
      drafts: structuredClone(DEFAULT_DRAFT_BY_TAB),
    },
    settings: {
      localSaveDir: getDefaultSaveDir(),
      autoDownloadLocal: true,
    },
    quote: null,
    gallery: [],
    recipes: structuredClone(DEFAULT_RECIPES),
    statusBanner: {
      level: 'info',
      text: '首次使用请点右上角刷新图标同步你的 Higgsfield 账号余额与最新模型库。',
      updatedAt: nowIso(),
    },
  };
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
      image: Array.isArray(parsed.catalog?.image) && parsed.catalog.image.length ? parsed.catalog.image : base.catalog.image,
      video: Array.isArray(parsed.catalog?.video) && parsed.catalog.video.length ? parsed.catalog.video : base.catalog.video,
      motion: Array.isArray(parsed.catalog?.motion) && parsed.catalog.motion.length ? parsed.catalog.motion : base.catalog.motion,
      audio: Array.isArray(parsed.catalog?.audio) && parsed.catalog.audio.length ? parsed.catalog.audio : base.catalog.audio,
      threeD: Array.isArray(parsed.catalog?.threeD) && parsed.catalog.threeD.length ? parsed.catalog.threeD : base.catalog.threeD,
      syncedAt: parsed.catalog?.syncedAt ?? null,
    },
    ui: {
      activeTab: parsed.ui?.activeTab || base.ui.activeTab,
      themeMode: parsed.ui?.themeMode === 'studio_light' ? 'studio_light' : 'studio_dark',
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
    gallery: Array.isArray(parsed.gallery) ? parsed.gallery.slice(0, MAX_GALLERY_ITEMS) : [],
    recipes: Array.isArray(parsed.recipes) && parsed.recipes.length ? parsed.recipes.slice(0, MAX_RECIPES) : base.recipes,
    statusBanner: parsed.statusBanner || base.statusBanner,
  };
}

export class StudioStateStore {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.statePath = path.join(dataDir, 'state.json');
    this.state = null;
  }

  async load() {
    if (this.state) return this.state;
    try {
      await fs.mkdir(this.dataDir, { recursive: true });
      const raw = await fs.readFile(this.statePath, 'utf8');
      this.state = mergeWithDefaults(JSON.parse(raw));
    } catch {
      this.state = createInitialState();
    }
    return this.state;
  }

  async save() {
    await fs.mkdir(this.dataDir, { recursive: true });
    const payload = JSON.stringify(this.state, null, 2);
    const tmpPath = `${this.statePath}.tmp-${process.pid}-${Date.now()}`;
    try {
      await fs.writeFile(tmpPath, payload, 'utf8');
      await fs.rename(tmpPath, this.statePath);
    } catch {
      await fs.writeFile(this.statePath, payload, 'utf8');
      await fs.rm(tmpPath, { force: true }).catch(() => {});
    }
    return this.state;
  }

  getSnapshot() {
    return this.state;
  }

  async updateDraft({ activeTab, themeMode, tab, draft }) {
    await this.load();
    if (activeTab) this.state.ui.activeTab = activeTab;
    if (themeMode === 'studio_dark' || themeMode === 'studio_light') {
      this.state.ui.themeMode = themeMode;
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
      const seen = new Set();
      const merged = [];
      for (const item of [...galleryItems, ...this.state.gallery]) {
        if (!item?.id || seen.has(item.id)) continue;
        seen.add(item.id);
        merged.push(item);
        if (merged.length >= MAX_GALLERY_ITEMS) break;
      }
      this.state.gallery = merged;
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
