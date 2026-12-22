export type StudioTab = 'image' | 'video' | 'motion' | 'audio' | 'threeD' | 'audio3d' | 'workbenches' | 'gallery';
export type DraftTab = 'image' | 'video' | 'motion' | 'audio' | 'threeD';
export type ThemeMode = 'auto' | 'studio_dark' | 'studio_light';
export type LanguageMode = 'auto' | 'zh' | 'en';
export type ResolvedLang = 'zh' | 'en';

export interface ModelParam {
  name: string;
  type: 'string' | 'number' | 'bool' | 'string_array' | 'object' | 'object_array' | string;
  required?: string;
  description?: string;
  options?: Array<string | number>;
  default?: unknown;
  min?: number;
  max?: number;
  nullable?: boolean;
}

export interface ModelSchema {
  id: string;
  name: string;
  provider: string;
  outputType: string;
  description: string;
  aspectRatios: string[];
  parameters: ModelParam[];
  mediaRoles: string[];
  mediaDescription?: string;
  tags: string[];
  supportsUnlim: boolean;
  supportsFreeGens: boolean;
  purpose?: string;
}

export interface MediaSlotItem {
  id: string;
  role: string;
  value: string;
  label?: string;
  previewUrl?: string;
}

export interface BenefitFlags {
  useUnlim: boolean;
  useFreeGens: boolean;
  useFreeUpscale: boolean;
}

export interface TabDraft {
  model: string;
  customModelId: string;
  prompt: string;
  aspectRatio: string;
  useCase: string;
  count: number;
  params: Record<string, unknown>;
  medias: MediaSlotItem[];
  benefits: BenefitFlags;
  directorTokens: string[];
  showSafeZone: boolean;
}

export interface AccountInfo {
  credits: number | null;
  plan: string;
  unlimAvailable: boolean;
  unlimRemaining: number | null;
  unlimExpiresAt: string | null;
  freeGens: unknown[];
  workspaceName: string;
  syncedAt: string | null;
}

export interface QuoteInfo {
  hash: string;
  model: string;
  costText: string;
  quoteRef: string;
  rawText: string;
  createdAt: string;
}

export interface QuoteCacheEntry {
  costText: string;
  numericCost: number | null;
  quoteRef: string;
  model: string;
  rawText: string;
  updatedAt: string;
}

export interface VoiceItem {
  voice_id: string;
  voice_type: 'preset' | 'element';
  name: string;
  preview_url?: string;
}

export interface ActiveJob {
  jobId: string;
  kind: string;
  label: string;
  model: string;
  status: 'countdown' | 'queued' | 'uploading' | 'running' | 'downloading' | 'completed' | 'failed' | 'cancelled';
  submittedToCloud?: boolean;
  message: string;
  startedAt: string;
  updatedAt: string;
  resultIds?: string[];
}

export interface SfxSearchItem {
  id: string;
  title: string;
  duration: number | null;
  description: string;
}

export interface PresetItem {
  id: string;
  name: string;
  description: string;
  previewUrl: string;
  source: 'viral' | 'genjutsu' | 'isekai';
  inputSchema?: Record<string, unknown> | null;
  costText?: string;
}

export interface GalleryItem {
  id: string;
  type: 'image' | 'video' | 'audio' | '3d';
  model: string;
  status: string;
  prompt: string;
  previewUrl: string;
  aspectRatio: string;
  createdAt: string;
  params: Record<string, unknown>;
  localPath?: string;
}

export interface StudioSettings {
  localSaveDir: string;
  autoDownloadLocal: boolean;
}

export interface RecipeItem {
  id: string;
  name: string;
  description: string;
  tab: DraftTab;
  model: string;
  prompt: string;
  aspectRatio: string;
  useCase: string;
  params: Record<string, unknown>;
  tags: string[];
  isBuiltIn?: boolean;
  createdAt?: string;
}

export interface StatusBanner {
  level: 'info' | 'success' | 'warning' | 'error';
  text: string;
  updatedAt: string;
}

export interface StudioState {
  version: number;
  account: AccountInfo;
  catalog: {
    image: ModelSchema[];
    video: ModelSchema[];
    motion: ModelSchema[];
    audio: ModelSchema[];
    threeD: ModelSchema[];
    syncedAt: string | null;
  };
  ui: {
    activeTab: StudioTab;
    themeMode: ThemeMode;
    language?: LanguageMode;
    drafts: Record<DraftTab, TabDraft>;
  };
  settings: StudioSettings;
  quote: QuoteInfo | null;
  quoteCache?: Record<string, QuoteCacheEntry>;
  voices?: VoiceItem[];
  favoriteIds?: string[];
  hiddenIds?: string[];
  activeJobs?: ActiveJob[];
  mediaBaseUrl?: string;
  mediaToken?: string;
  gallery: GalleryItem[];
  recipes: RecipeItem[];
  statusBanner: StatusBanner;
}

export interface DirectorChip {
  id: string;
  label: string;
  token: string;
  group: 'camera' | 'lens' | 'lighting' | 'style';
}
