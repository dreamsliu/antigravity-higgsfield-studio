export type StudioTab = 'image' | 'video' | 'motion' | 'audio3d' | 'workbenches' | 'gallery';
export type DraftTab = 'image' | 'video' | 'motion' | 'audio' | 'threeD';
export type ThemeMode = 'studio_dark' | 'studio_light';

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
    drafts: Record<DraftTab, TabDraft>;
  };
  settings: StudioSettings;
  quote: QuoteInfo | null;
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
