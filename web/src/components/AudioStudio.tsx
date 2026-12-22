import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  BookOpen,
  ChevronRight,
  Download,
  Filter,
  FolderOpen,
  HelpCircle,
  Loader2,
  Mic,
  Minus,
  Music,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  Video,
  X,
} from 'lucide-react';
import type {
  AccountInfo,
  ActiveJob,
  GalleryItem,
  ModelSchema,
  QuoteCacheEntry,
  SfxSearchItem,
  TabDraft,
  VoiceItem,
} from '../types';
import { AudioTrackList } from './AudioTrackList';
import { displayModelName, formatCreditNumber, formatParamOption } from '../catalog-helpers';
import { useI18n } from '../i18n';

function formatSfxDuration(seconds?: number | null): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return '';
  const total = Math.max(0, Math.round(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

type AudioSubMode = 'tts' | 'voice_change' | 'translate' | 'sfx';

const TARGET_LANGUAGES: Array<{ code: string; label: string }> = [
  { code: 'zh', label: '中文 (zh)' },
  { code: 'en', label: '英语 (en)' },
  { code: 'ja', label: '日语 (ja)' },
  { code: 'ko', label: '韩语 (ko)' },
  { code: 'fr', label: '法语 (fr)' },
  { code: 'de', label: '德语 (de)' },
  { code: 'es-ES', label: '西班牙语 (es-ES)' },
  { code: 'es-MX', label: '西班牙语-墨西哥 (es-MX)' },
  { code: 'pt-BR', label: '葡萄牙语-巴西 (pt-BR)' },
  { code: 'pt-PT', label: '葡萄牙语 (pt-PT)' },
  { code: 'it', label: '意大利语 (it)' },
  { code: 'ru', label: '俄语 (ru)' },
  { code: 'ar', label: '阿拉伯语 (ar)' },
  { code: 'hi', label: '印地语 (hi)' },
  { code: 'th', label: '泰语 (th)' },
  { code: 'vi', label: '越南语 (vi)' },
  { code: 'id', label: '印尼语 (id)' },
  { code: 'ms', label: '马来语 (ms)' },
  { code: 'nl', label: '荷兰语 (nl)' },
  { code: 'pl', label: '波兰语 (pl)' },
  { code: 'tr', label: '土耳其语 (tr)' },
  { code: 'sv', label: '瑞典语 (sv)' },
];

interface AudioStudioProps {
  models: ModelSchema[];
  allModels?: ModelSchema[];
  account?: AccountInfo;
  selectedModel: ModelSchema;
  draft: TabDraft;
  voices: VoiceItem[];
  favoriteIds: string[];
  gallery: GalleryItem[];
  activeJobs: ActiveJob[];
  mediaBaseUrl?: string;
  mediaToken?: string;
  quoteEntry: QuoteCacheEntry | null;
  estimating: boolean;
  submitting: boolean;
  onDraftChange: (patch: Partial<TabDraft>) => void;
  onParamChange: (key: string, value: unknown) => void;
  onSyncAccount: () => void;
  onSyncModels: () => void;
  onRefreshVoices: () => Promise<void>;
  onPickLocalMedia: (role: string) => void;
  onPickSingleFile: (kind: 'video' | 'audio' | 'auto') => Promise<{ path: string; name: string } | null>;
  onOpenAdvanced: () => void;
  onEstimate: (force?: boolean) => void;
  onGenerate: (overrideParams?: Record<string, unknown>, batchCount?: number, label?: string) => void;
  onVoiceChange: (videoId: string, voiceId: string, voiceType: 'preset' | 'element') => void;
  onSearchSfx: (query: string) => Promise<SfxSearchItem[]>;
  onPreviewSfx: (id: string) => Promise<string>;
  onDownloadSfx: (item: SfxSearchItem) => Promise<void>;
  onToggleFavorite: (id: string) => void;
  onCancelJob?: (jobId: string) => void;
  onReuseGalleryItem: (item: GalleryItem) => void;
  onAddGalleryAsReference: (item: GalleryItem) => void;
  onSendToVideoRef?: (item: GalleryItem) => void;
  onDownloadMedia: (item: GalleryItem) => Promise<void>;
  onOpenFolder: (path?: string, selectFile?: boolean) => void;
  onOpenExternal: (url: string) => void;
  onDeleteGalleryItem: (id: string) => void;
}

export const AudioStudio: React.FC<AudioStudioProps> = ({
  models,
  allModels,
  account,
  selectedModel,
  draft,
  voices,
  favoriteIds,
  gallery,
  activeJobs,
  mediaBaseUrl,
  mediaToken,
  quoteEntry,
  estimating,
  submitting,
  onDraftChange,
  onParamChange,
  onSyncAccount,
  onSyncModels,
  onRefreshVoices,
  onPickLocalMedia,
  onPickSingleFile,
  onOpenAdvanced,
  onEstimate,
  onGenerate,
  onVoiceChange,
  onSearchSfx,
  onPreviewSfx,
  onDownloadSfx,
  onToggleFavorite,
  onCancelJob,
  onReuseGalleryItem,
  onAddGalleryAsReference,
  onSendToVideoRef,
  onDownloadMedia,
  onOpenFolder,
  onOpenExternal,
  onDeleteGalleryItem,
}) => {
  const { t } = useI18n();
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const [subMode, setSubMode] = useState<AudioSubMode>('tts');
  const [rightView, setRightView] = useState<'history' | 'guide'>('history');
  const [modelModalOpen, setModelModalOpen] = useState(false);
  const [voiceModalOpen, setVoiceModalOpen] = useState(false);
  const [voiceSearch, setVoiceSearch] = useState('');
  const [loadingVoices, setLoadingVoices] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [filterKind, setFilterKind] = useState<'all' | 'favorite' | 'local'>('all');
  const [filterModel, setFilterModel] = useState('');
  const [downloadingIds, setDownloadingIds] = useState<Record<string, boolean>>({});

  // Voice Change state
  const [vcVideo, setVcVideo] = useState<{ value: string; label: string } | null>(null);
  const [vcVoiceId, setVcVoiceId] = useState('');
  const [vcVoiceType, setVcVoiceType] = useState<'preset' | 'element'>('preset');

  // Translation state
  const [trEngine, setTrEngine] = useState<'seed_audio_1_5' | 'audio_dubbing'>('seed_audio_1_5');
  const [trMedia, setTrMedia] = useState<{ value: string; label: string } | null>(null);
  const [trTargetLang, setTrTargetLang] = useState('zh');
  const [trEnhance, setTrEnhance] = useState<'off' | 'low' | 'medium' | 'high'>('off');

  // SFX state
  const [sfxMode, setSfxMode] = useState<'generate' | 'search'>('generate');
  const [sfxPrompt, setSfxPrompt] = useState('');
  const [sfxDuration, setSfxDuration] = useState(5);
  const [sfxQuery, setSfxQuery] = useState('');
  const [sfxResults, setSfxResults] = useState<SfxSearchItem[]>([]);
  const [sfxSearching, setSfxSearching] = useState(false);
  const [previewingId, setPreviewingId] = useState<string | null>(null);
  const [sfxDownloadingId, setSfxDownloadingId] = useState<string | null>(null);

  useEffect(() => {
    if ((subMode === 'voice_change' || voiceModalOpen) && voices.length === 0 && !loadingVoices) {
      setLoadingVoices(true);
      onRefreshVoices().finally(() => setLoadingVoices(false));
    }
  }, [subMode, voiceModalOpen, voices.length, loadingVoices, onRefreshVoices]);

  useEffect(() => {
    if (!vcVoiceId && voices.length > 0) {
      setVcVoiceId(voices[0].voice_id);
      setVcVoiceType(voices[0].voice_type);
    }
  }, [voices, vcVoiceId]);

  const audioItems = useMemo(() => {
    return gallery.filter((g) => {
      if (g.type !== 'audio') return false;
      if (filterKind === 'favorite' && !favoriteIds.includes(g.id)) return false;
      if (filterKind === 'local' && !g.localPath) return false;
      if (filterModel && g.model !== filterModel) return false;
      return true;
    });
  }, [gallery, favoriteIds, filterKind, filterModel]);

  const audioModelOptions = useMemo(() => {
    const s = new Set<string>();
    for (const g of gallery) {
      if (g.type === 'audio' && g.model) s.add(g.model);
    }
    return Array.from(s);
  }, [gallery]);

  const audioJobs = useMemo(
    () =>
      activeJobs.filter(
        (j) =>
          (j.kind === 'audio' || j.kind === 'voice_change' || j.model === 'voice_change') &&
          j.status !== 'completed' &&
          j.status !== 'failed' &&
          j.status !== 'cancelled',
      ),
    [activeJobs],
  );

  const filteredVoices = useMemo(() => {
    const q = voiceSearch.trim().toLowerCase();
    if (!q) return voices;
    return voices.filter((v) => v.name.toLowerCase().includes(q) || v.voice_id.toLowerCase().includes(q));
  }, [voices, voiceSearch]);

  const batchCount = Number(draft.params.batch_size ?? draft.count ?? 1);
  const setBatchCount = (n: number) => {
    const clamped = Math.max(1, Math.min(4, n));
    onDraftChange({ count: clamped, params: { ...draft.params, batch_size: clamped } });
  };

  const handleInsertTimestamp = () => {
    const cur = draft.prompt || '';
    const matches = Array.from(cur.matchAll(/\[(\d{2}):(\d{2})\]/g));
    let nextSec = 0;
    if (matches.length > 0) {
      const last = matches[matches.length - 1];
      nextSec = Number(last[1]) * 60 + Number(last[2]) + 3;
    }
    const mm = String(Math.floor(nextSec / 60)).padStart(2, '0');
    const ss = String(nextSec % 60).padStart(2, '0');
    const stamp = `[${mm}:${ss}] `;
    const el = promptRef.current;
    if (el && typeof el.selectionStart === 'number') {
      const s = el.selectionStart;
      const e = el.selectionEnd;
      const next = cur.slice(0, s) + stamp + cur.slice(e);
      onDraftChange({ prompt: next });
      requestAnimationFrame(() => {
        el.focus();
        el.setSelectionRange(s + stamp.length, s + stamp.length);
      });
    } else {
      onDraftChange({ prompt: `${cur}${cur && !cur.endsWith('\n') ? '\n' : ''}${stamp}` });
    }
  };

  const handleSelectModel = (m: ModelSchema) => {
    const nextParams: Record<string, unknown> = {};
    for (const p of m.parameters) {
      if (p.default !== undefined) nextParams[p.name] = p.default;
    }
    onDraftChange({ model: m.id, customModelId: '', params: nextParams });
    setModelModalOpen(false);
  };

  const handleDownloadClick = async (item: GalleryItem) => {
    setDownloadingIds((p) => ({ ...p, [item.id]: true }));
    try {
      await onDownloadMedia(item);
    } finally {
      setDownloadingIds((p) => ({ ...p, [item.id]: false }));
    }
  };

  const handleSfxSearchSubmit = async () => {
    if (!sfxQuery.trim() || sfxSearching) return;
    setSfxSearching(true);
    try {
      const items = await onSearchSfx(sfxQuery.trim());
      setSfxResults(items);
    } finally {
      setSfxSearching(false);
    }
  };

  const handlePlaySfxPreview = async (id: string) => {
    const audio = previewAudioRef.current;
    if (!audio) return;
    if (previewingId === id) {
      audio.pause();
      setPreviewingId(null);
      return;
    }
    const url = await onPreviewSfx(id);
    if (!url) return;
    audio.src = url;
    audio
      .play()
      .then(() => setPreviewingId(id))
      .catch(() => setPreviewingId(null));
  };

  const handleDownloadSfxClick = async (s: SfxSearchItem) => {
    setSfxDownloadingId(s.id);
    try {
      await onDownloadSfx(s);
    } finally {
      setSfxDownloadingId(null);
    }
  };

  const numericCost = quoteEntry?.numericCost;
  const costText =
    estimating && !quoteEntry
      ? t('估算中')
      : numericCost !== null && numericCost !== undefined
        ? formatCreditNumber(numericCost)
        : quoteEntry?.costText
          ? quoteEntry.costText.replace(/\s*积分$/, '')
          : '';

  const selectedVoiceObj = voices.find((v) => v.voice_id === draft.params.voice_id);
  const videoGallery = gallery.filter((g) => g.type === 'video');
  const audioRefCount = draft.medias.filter((m) => m.role.includes('audio')).length;
  const videoRefCount = draft.medias.filter((m) => m.role.includes('video')).length;

  return (
    <div className="audio-studio-shell">
      {/* LEFT CONTROL SIDEBAR (matches official Higgsfield Audio Studio) */}
      <aside className="audio-sidebar">
        {/* 4 Official Mode Tabs */}
        <div className="audio-mode-tabs">
          <button
            type="button"
            className={`audio-mode-tab ${subMode === 'tts' ? 'active' : ''}`}
            onClick={() => setSubMode('tts')}
          >
            {t('文本转语音')}
          </button>
          <button
            type="button"
            className={`audio-mode-tab ${subMode === 'voice_change' ? 'active' : ''}`}
            onClick={() => setSubMode('voice_change')}
          >
            {t('变声')}
          </button>
          <button
            type="button"
            className={`audio-mode-tab ${subMode === 'translate' ? 'active' : ''}`}
            onClick={() => setSubMode('translate')}
          >
            {t('翻译')}
          </button>
          <button
            type="button"
            className={`audio-mode-tab ${subMode === 'sfx' ? 'active' : ''}`}
            onClick={() => setSubMode('sfx')}
          >
            <span>{t('音效')}</span>
            <span className="audio-new-badge">{t('新')}</span>
          </button>
        </div>

        <div className={`audio-sidebar-body ${subMode === 'sfx' && sfxMode === 'search' ? 'compact' : ''}`}>
          {/* TAB 1: Text-to-Speech (1:1 Official Layout) */}
          {subMode === 'tts' && (
            <>
              {/* Reference upload dropzone */}
              <div
                className="audio-dropzone"
                onClick={() => onPickLocalMedia(selectedModel.mediaRoles[0] || 'audio_references')}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onPickLocalMedia(selectedModel.mediaRoles[0] || 'audio_references');
                  }
                }}
              >
                <span className="audio-optional-tag">{t('可选')}</span>
                <div className="audio-drop-icons">
                  <span><AudioLines size={14} /></span>
                  <span><Music size={14} /></span>
                  <span><Video size={14} /></span>
                </div>
                <div className="audio-drop-title">{t('添加音频或视频参考')}</div>
                <div className="audio-drop-sub">{t('最多 6 个语音或音频文件和 1 个视频')}</div>
                {(audioRefCount > 0 || videoRefCount > 0) && (
                  <div className="audio-drop-chips" onClick={(e) => e.stopPropagation()}>
                    {draft.medias.map((m) => (
                      <span className="attach-chip lime" key={m.id}>
                        <span>{m.label || m.value.slice(0, 8)}</span>
                        <button
                          type="button"
                          onClick={() => onDraftChange({ medias: draft.medias.filter((x) => x.id !== m.id) })}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Instruction / Prompt card */}
              <div className="audio-card-box">
                <div className="audio-card-head">
                  <span>{t('指令')}</span>
                  <span title={t('支持角色名、情绪括号说明及 [00:00] 时间戳控制节奏')}>
                    <HelpCircle size={13} color="var(--text-tertiary)" />
                  </span>
                </div>
                <textarea
                  ref={promptRef}
                  className="audio-instruction-textarea"
                  rows={4}
                  value={draft.prompt}
                  onChange={(e) => onDraftChange({ prompt: e.target.value })}
                  placeholder={t('大狸（嘴硬心软、宠溺轻哼）：「行吧，就这一次吧，嘿嘿」')}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && draft.prompt.trim() && !submitting) {
                      e.preventDefault();
                      onGenerate(undefined, batchCount);
                    }
                  }}
                />
                <div className="audio-card-foot">
                  <button type="button" className="audio-stamp-btn" onClick={handleInsertTimestamp}>
                    <Plus size={11} /> {t('添加时间戳')}
                  </button>
                </div>
              </div>

              {/* Model Card */}
              <button
                type="button"
                className="audio-select-card"
                onClick={() => setModelModalOpen(true)}
              >
                <div>
                  <div className="audio-select-label">{t('模型')}</div>
                  <div className="audio-select-value">
                    <span>{selectedModel.name}</span>
                    <AudioLines size={13} className="hf-model-wave" />
                  </div>
                </div>
                <ChevronRight size={15} color="var(--text-tertiary)" />
              </button>

              {/* Voice selector (when supported by selected model) */}
              {selectedModel.parameters.some((p) => p.name === 'voice_id') && (
                <button
                  type="button"
                  className="audio-select-card"
                  onClick={() => setVoiceModalOpen(true)}
                >
                  <div>
                    <div className="audio-select-label">{t('音色（可选）')}</div>
                    <div className="audio-select-value">
                      <Mic size={13} color="var(--text-secondary)" />
                      <span>{selectedVoiceObj ? selectedVoiceObj.name : (draft.params.voice_id ? String(draft.params.voice_id).slice(0, 12) : t('默认 / 自动音色'))}</span>
                    </div>
                  </div>
                  <ChevronRight size={15} color="var(--text-tertiary)" />
                </button>
              )}

              {/* Batch Size Row */}
              <div className="audio-inline-row">
                <span className="audio-inline-label">{t('批量大小')}</span>
                <div className="hf-stepper tabular">
                  <button type="button" aria-label={t('减少批量')} disabled={batchCount <= 1} onClick={() => setBatchCount(batchCount - 1)}>
                    <Minus size={12} />
                  </button>
                  <span><strong>{batchCount}</strong>/4</span>
                  <button type="button" aria-label={t('增加批量')} disabled={batchCount >= 4} onClick={() => setBatchCount(batchCount + 1)}>
                    <Plus size={12} />
                  </button>
                </div>
              </div>

              {/* Advanced Settings Trigger */}
              <button type="button" className="audio-adv-row" onClick={onOpenAdvanced}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 7 }}>
                  <SlidersHorizontal size={13} />
                  <span>{t('高级设置')}</span>
                </span>
                <ChevronRight size={14} color="var(--text-tertiary)" />
              </button>
            </>
          )}

          {/* TAB 2: Voice Change (real higgsfield_mcp voice_change) */}
          {subMode === 'voice_change' && (
            <>
              <button
                type="button"
                className="audio-dropzone"
                onClick={async () => {
                  const picked = await onPickSingleFile('video');
                  if (picked) setVcVideo({ value: `local:${picked.path}`, label: picked.name });
                }}
              >
                <div className="audio-drop-icons">
                  <span><Video size={15} /></span>
                </div>
                <div className="audio-drop-title">{vcVideo ? vcVideo.label : t('选择需要变声的源视频')}</div>
                <div className="audio-drop-sub">{t('保留原始画面与口型节奏，仅替换人声音色')}</div>
              </button>

              {videoGallery.length > 0 && (
                <div className="audio-card-box">
                  <div className="audio-card-head"><span>{t('或从画廊视频快选')}</span></div>
                  <div className="pill-grid">
                    {videoGallery.slice(0, 4).map((v) => {
                      const lbl = `${displayModelName(v.model, allModels)} (${v.id.slice(0, 6)})`;
                      return (
                        <button
                          type="button"
                          key={v.id}
                          className={`director-chip ${vcVideo?.value === v.id ? 'active' : ''}`}
                          onClick={() => setVcVideo({ value: v.id, label: lbl })}
                        >
                          {lbl}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="audio-card-box">
                <div className="audio-card-head">
                  <span>{t(`目标音色 (${voices.length})`)}</span>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label={t('刷新音色库')}
                    title={t('刷新音色库')}
                    style={{ height: 22, padding: '0 6px', fontSize: 11 }}
                    onClick={() => {
                      setLoadingVoices(true);
                      onRefreshVoices().finally(() => setLoadingVoices(false));
                    }}
                  >
                    <RefreshCw size={11} className={loadingVoices ? 'spin' : ''} />
                  </button>
                </div>
                <div className="audio-voice-scroll">
                  {filteredVoices.length === 0 && (
                    <div className="helper-note">{loadingVoices ? '正在加载音色库...' : t('点击右上角刷新加载官方音色')}</div>
                  )}
                  {filteredVoices.map((v) => (
                    <button
                      type="button"
                      key={v.voice_id}
                      className={`model-row-btn ${vcVoiceId === v.voice_id ? 'selected' : ''}`}
                      onClick={() => {
                        setVcVoiceId(v.voice_id);
                        setVcVoiceType(v.voice_type);
                      }}
                    >
                      <span>{v.name}</span>
                      <span className="mini-badge">{v.voice_type === 'element' ? '克隆' : t('内置')}</span>
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* TAB 3: Video / Audio Translation (real seed_audio_1_5 video_translation / audio_dubbing) */}
          {subMode === 'translate' && (
            <>
              <div className="hf-sub-segment" style={{ width: '100%' }}>
                <button
                  type="button"
                  style={{ flex: 1 }}
                  className={trEngine === 'seed_audio_1_5' ? 'active' : ''}
                  onClick={() => setTrEngine('seed_audio_1_5')}
                >
                  {t('Seed 1.5 翻译')}
                </button>
                <button
                  type="button"
                  style={{ flex: 1 }}
                  className={trEngine === 'audio_dubbing' ? 'active' : ''}
                  onClick={() => setTrEngine('audio_dubbing')}
                >
                  {t('ElevenLabs 配音')}
                </button>
              </div>

              <button
                type="button"
                className="audio-dropzone"
                onClick={async () => {
                  const picked = await onPickSingleFile(trEngine === 'seed_audio_1_5' ? 'video' : 'auto');
                  if (picked) setTrMedia({ value: `local:${picked.path}`, label: picked.name });
                }}
              >
                <div className="audio-drop-icons">
                  <span>{trEngine === 'seed_audio_1_5' ? <Video size={15} /> : <AudioLines size={15} />}</span>
                </div>
                <div className="audio-drop-title">{trMedia ? trMedia.label : t('上传待翻译视频或音频')}</div>
                <div className="audio-drop-sub">{t('自动保留背景声并输出目标语言音轨')}</div>
              </button>

              <div className="audio-card-box">
                <div className="field-group">
                  <span className="audio-select-label">{t('目标语言')}</span>
                  <select
                    className="select-input"
                    value={trTargetLang}
                    onChange={(e) => setTrTargetLang(e.target.value)}
                  >
                    {TARGET_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>{t(l.label)}</option>
                    ))}
                  </select>
                </div>
                {trEngine === 'seed_audio_1_5' && (
                  <div className="field-group" style={{ marginTop: 8 }}>
                    <span className="audio-select-label">{t('对白增强')}</span>
                    <div className="pill-grid">
                      {(['off', 'low', 'medium', 'high'] as const).map((lv) => (
                        <button
                          type="button"
                          key={lv}
                          className={`seg-pill ${trEnhance === lv ? 'active' : ''}`}
                          onClick={() => setTrEnhance(lv)}
                        >
                          {t(formatParamOption('dialogue_enhancement', lv))}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {/* TAB 4: Sound Effects (Mirelo AI + Epidemic Sound Search) */}
          {subMode === 'sfx' && (
            <>
              <div className="hf-sub-segment" style={{ width: '100%' }}>
                <button
                  type="button"
                  style={{ flex: 1 }}
                  className={sfxMode === 'generate' ? 'active' : ''}
                  onClick={() => setSfxMode('generate')}
                >
                  {t('AI 生成音效')}
                </button>
                <button
                  type="button"
                  style={{ flex: 1 }}
                  className={sfxMode === 'search' ? 'active' : ''}
                  onClick={() => setSfxMode('search')}
                >
                  {t('音效库搜索')}
                </button>
              </div>

              {sfxMode === 'generate' ? (
                <>
                  <div className="audio-card-box">
                    <div className="audio-card-head"><span>{t('音效描述 (Mirelo SFX)')}</span></div>
                    <textarea
                      className="audio-instruction-textarea"
                      rows={4}
                      value={sfxPrompt}
                      onChange={(e) => setSfxPrompt(e.target.value)}
                      placeholder={t('例如：Rain hitting a glass window at night with distant soft thunder')}
                    />
                  </div>
                  <div className="audio-card-box">
                    <div className="audio-card-head">
                      <span>{t('音效时长')}</span>
                      <span className="tabular" style={{ fontWeight: 700 }}>{sfxDuration}s</span>
                    </div>
                    <input
                      type="range"
                      className="range-input"
                      min={1}
                      max={30}
                      step={1}
                      value={sfxDuration}
                      onChange={(e) => setSfxDuration(Number(e.target.value))}
                    />
                  </div>
                </>
              ) : (
                <div className="audio-card-box">
                  <div className="audio-card-head"><span>{t('搜索 Epidemic Sound 音效库')}</span></div>
                  <div style={{ position: 'relative' }}>
                    <Search size={13} style={{ position: 'absolute', left: 9, top: 9, color: 'var(--text-tertiary)' }} />
                    <input
                      className="text-input"
                      style={{ paddingLeft: 28 }}
                      value={sfxQuery}
                      onChange={(e) => setSfxQuery(e.target.value)}
                      placeholder={t('输入英文或中文关键词，如 rain / footsteps')}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleSfxSearchSubmit();
                      }}
                    />
                  </div>
                  <div className="helper-note" style={{ marginTop: 6 }}>
                    {t('支持在线试听（128kbps）与一键下载保存到本地目录。')}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Sticky Bottom Full-Width Official Lime CTA */}
        <div className={`audio-sidebar-footer ${subMode === 'sfx' && sfxMode === 'search' ? 'inline' : ''}`}>
          {subMode === 'tts' && (
            <button
              type="button"
              className="hf-generate-cta full-width"
              disabled={!draft.prompt.trim() || submitting}
              onClick={() => onGenerate(undefined, batchCount)}
              onContextMenu={(e) => {
                e.preventDefault();
                onEstimate(true);
              }}
              title={
                selectedModel.id === 'seed_audio_1_5'
                  ? `${quoteEntry?.costText ? `预计消耗：${quoteEntry.costText} · ` : ''}按实际输出时长计费（约 0.08 积分/秒，右键重估）`
                  : quoteEntry?.costText
                    ? `预计消耗：${quoteEntry.costText}（右键重估）`
                    : '生成音频'
              }
            >
              <span className="hf-cta-title">
                {submitting && <Loader2 size={15} className="spin" />}
                <span>{submitting ? '生成中' : t('生成')}</span>
                <Sparkles size={13} />
                <span className="tabular">{costText || t('估价')}</span>
              </span>
            </button>
          )}

          {subMode === 'voice_change' && (
            <button
              type="button"
              className="hf-generate-cta full-width"
              disabled={!vcVideo || !vcVoiceId || submitting}
              onClick={() => onVoiceChange(vcVideo!.value, vcVoiceId, vcVoiceType)}
            >
              <span className="hf-cta-title">
                {submitting && <Loader2 size={15} className="spin" />}
                <span>{submitting ? '处理中' : t('开始变声')}</span>
              </span>
            </button>
          )}

          {subMode === 'translate' && (
            <button
              type="button"
              className="hf-generate-cta full-width"
              disabled={!trMedia || submitting}
              onClick={() => {
                if (!trMedia) return;
                const role = trEngine === 'seed_audio_1_5' ? 'video_references' : 'audio';
                const p: Record<string, unknown> = {
                  model: trEngine,
                  prompt: `Translate to ${trTargetLang}`,
                  target_language: trTargetLang,
                  medias: [{ role, value: trMedia.value }],
                };
                if (trEngine === 'seed_audio_1_5') {
                  p.mode = 'video_translation';
                  p.dialogue_enhancement = trEnhance;
                }
                onGenerate(p, 1, `翻译至 ${trTargetLang}`);
              }}
            >
              <span className="hf-cta-title">
                {submitting && <Loader2 size={15} className="spin" />}
                <span>{submitting ? '翻译中' : t('开始翻译')}</span>
              </span>
            </button>
          )}

          {subMode === 'sfx' && sfxMode === 'generate' && (
            <button
              type="button"
              className="hf-generate-cta full-width"
              disabled={!sfxPrompt.trim() || submitting}
              onClick={() =>
                onGenerate(
                  { model: 'mirelo_text_to_audio', prompt: sfxPrompt.trim(), duration: sfxDuration },
                  1,
                  `生成音效 ${sfxDuration}s`,
                )
              }
            >
              <span className="hf-cta-title">
                {submitting && <Loader2 size={15} className="spin" />}
                <span>{submitting ? '生成中' : t('生成音效')}</span>
              </span>
            </button>
          )}

          {subMode === 'sfx' && sfxMode === 'search' && (
            <button
              type="button"
              className="hf-generate-cta full-width"
              disabled={!sfxQuery.trim() || sfxSearching}
              onClick={handleSfxSearchSubmit}
            >
              <span className="hf-cta-title">
                {sfxSearching ? <Loader2 size={15} className="spin" /> : <Search size={14} />}
                <span>{sfxSearching ? '搜索中...' : t('搜索音效')}</span>
              </span>
            </button>
          )}
        </div>
      </aside>

      {/* RIGHT MAIN AREA (matches official History / How it works + date-grouped waveform rows) */}
      <section className="audio-main-area">
        <div className="audio-main-topbar">
          {subMode === 'sfx' && sfxMode === 'search' && rightView === 'history' ? (
            <div className="audio-view-switch">
              <span className="audio-pill-btn active" style={{ cursor: 'default' }}>
                <Search size={13} />
                <span>音效库搜索结果 ({sfxResults.length})</span>
              </span>
              <button
                type="button"
                className="audio-pill-btn"
                onClick={() => setRightView('guide')}
              >
                <BookOpen size={13} />
                <span>{t('工作原理')}</span>
              </button>
            </div>
          ) : (
            <div className="audio-view-switch">
              <button
                type="button"
                className={`audio-pill-btn ${rightView === 'history' ? 'active' : ''}`}
                onClick={() => setRightView('history')}
              >
                <FolderOpen size={13} />
                <span>{t('历史记录')}</span>
              </button>
              <button
                type="button"
                className={`audio-pill-btn ${rightView === 'guide' ? 'active' : ''}`}
                onClick={() => setRightView('guide')}
              >
                <BookOpen size={13} />
                <span>{t('工作原理')}</span>
              </button>
            </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: 6, position: 'relative' }}>
            {!(subMode === 'sfx' && sfxMode === 'search' && rightView === 'history') && (
              <>
                <button
                  type="button"
                  className={`icon-btn bordered ${filterOpen || filterKind !== 'all' || filterModel ? 'accent-outline' : ''}`}
                  style={{ height: 28, fontSize: 12 }}
                  onClick={() => setFilterOpen((v) => !v)}
                >
                  <Filter size={12} />
                  <span>{t('筛选')}</span>
                </button>
                {filterOpen && (
                  <div className="audio-filter-popover">
                    <div className="popover-header">{t('筛选音频记录')}</div>
                    <div className="pill-grid">
                      {([
                        ['all', '全部'],
                        ['favorite', '仅收藏'],
                        ['local', '已存本地'],
                      ] as const).map(([k, lbl]) => (
                        <button
                          type="button"
                          key={k}
                          className={`seg-pill ${filterKind === k ? 'active' : ''}`}
                          onClick={() => setFilterKind(k)}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                    {audioModelOptions.length > 0 && (
                      <select
                        className="select-input"
                        value={filterModel}
                        onChange={(e) => setFilterModel(e.target.value)}
                      >
                        <option value="">{t('全部模型')}</option>
                        {audioModelOptions.map((m) => (
                          <option key={m} value={m}>{displayModelName(m, allModels)}</option>
                        ))}
                      </select>
                    )}
                  </div>
                )}
              </>
            )}
            <button type="button" className="icon-btn" style={{ height: 28 }} onClick={() => onOpenFolder()} title={t('打开本地保存目录')}>
              <FolderOpen size={13} />
            </button>
            <button type="button" className="icon-btn" style={{ height: 28 }} onClick={onSyncAccount} title={t('同步最新音频记录与余额')}>
              <RefreshCw size={13} />
            </button>
          </div>
        </div>

        {/* Active Audio Jobs Banner */}
        {audioJobs.length > 0 && (
          <div className="active-jobs-strip">
            {audioJobs.map((j) => {
              const canSafeCancel = j.status === 'countdown' || j.status === 'queued' || j.status === 'uploading';
              return (
                <div className="active-job-card" key={j.jobId}>
                  <Loader2 size={14} className="spin" color="var(--accent)" />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="active-job-title">{j.label}</div>
                    <div className="active-job-msg">{j.message}</div>
                  </div>
                  <span className="mini-badge lime">{j.status === 'countdown' ? '待提交' : j.status}</span>
                  {onCancelJob && (
                    <button
                      type="button"
                      className={`job-cancel-btn ${canSafeCancel ? 'safe' : ''}`}
                      onClick={() => onCancelJob(j.jobId)}
                      title={
                        canSafeCancel
                          ? '尚未提交云端，点击可立即撤销并避免扣费'
                          : t('仅停止本地等待/下载并释放队列；云端已提交任务无法撤回或退还积分')
                      }
                    >
                      <X size={11} />
                      <span>{canSafeCancel ? '撤销 (0扣费)' : t('停止等待')}</span>
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* SFX Search Results view when in sfx/search mode and results exist */}
        {subMode === 'sfx' && sfxMode === 'search' && rightView === 'history' ? (
          <div className="sfx-results-wrap">
            {sfxResults.length === 0 ? (
              <div className="empty-hero" style={{ minHeight: 260 }}>
                <div className="wb-icon" style={{ width: 44, height: 44 }}><Search size={18} /></div>
                <div className="empty-hero-title" style={{ fontSize: 17 }}>{t('搜索 Epidemic Sound 音效库')}</div>
                <div className="empty-hero-sub">{t('在左侧输入关键词（如 rain / door slam / cinematic boom）并点击「搜索音效」。')}</div>
              </div>
            ) : (
              <div className="audio-rows">
                {sfxResults.map((s) => {
                  const isPrev = previewingId === s.id;
                  const isDl = sfxDownloadingId === s.id;
                  return (
                    <div className={`audio-row sfx-row ${isPrev ? 'playing' : ''}`} key={s.id}>
                      <button
                        type="button"
                        className={`audio-play-box ${isPrev ? 'playing' : ''}`}
                        onClick={() => handlePlaySfxPreview(s.id)}
                        title={isPrev ? '暂停试听' : t('在线试听')}
                      >
                        {isPrev ? <Pause size={16} /> : <Play size={16} fill="currentColor" />}
                      </button>
                      <div className="audio-meta" style={{ gridColumn: '2 / 4' }}>
                        <div className="audio-title">{s.title}</div>
                        <div className="audio-subtitle tabular">
                          {[formatSfxDuration(s.duration), s.description].filter(Boolean).join(' · ') || t('Epidemic Sound 音效')}
                        </div>
                      </div>
                      <div className="audio-right-cluster">
                        <button
                          type="button"
                          className="mini-action-btn"
                          disabled={isDl}
                          onClick={() => handleDownloadSfxClick(s)}
                        >
                          {isDl ? <Loader2 size={11} className="spin" /> : <Download size={11} />}
                          <span>{isDl ? '下载中' : t('保存到本地')}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : rightView === 'guide' ? (
          <div className="audio-guide-grid">
            <div className="wb-card">
              <div className="wb-icon"><Mic size={16} /></div>
              <h3>{t('文本转语音 (TTS)')}</h3>
              <p>{t('默认使用 Seed Audio 1.5，支持最多 6 个音频参考和 1 个视频参考；使用')} <code>[00:00]</code> {t('时间戳控制停顿与对话节奏，亦可切换 Qwen 3.0 / ElevenLabs v4 / Music v2.5。')}</p>
            </div>
            <div className="wb-card">
              <div className="wb-icon"><AudioLines size={16} /></div>
              <h3>{t('变声 (Voice Change)')}</h3>
              <p>{t('上传源视频或从画廊选择视频，匹配官方预设或克隆音色，原样保留画面、时长与说话节奏并重新合成人声。')}</p>
            </div>
            <div className="wb-card">
              <div className="wb-icon"><Video size={16} /></div>
              <h3>{t('视频 / 音频翻译')}</h3>
              <p>{t('支持 Seed Audio 1.5（30 种语言 + 对白增强）与 ElevenLabs Audio Dubbing，一键输出多语言译制音轨。')}</p>
            </div>
            <div className="wb-card">
              <div className="wb-icon"><Sparkles size={16} /></div>
              <h3>音效生成 &amp; 音效库</h3>
              <p>{t('既可通过 Mirelo SFX 文生 1–30 秒环境拟音，也可直接检索 Epidemic Sound 正版音效库并试听下载到本地文件夹。')}</p>
            </div>
          </div>
        ) : audioItems.length > 0 ? (
          <AudioTrackList
            items={audioItems}
            favoriteIds={favoriteIds}
            mediaBaseUrl={mediaBaseUrl}
            mediaToken={mediaToken}
            downloadingIds={downloadingIds}
            onToggleFavorite={onToggleFavorite}
            onReuseItem={onReuseGalleryItem}
            onAddAsReference={onAddGalleryAsReference}
            onSendToVideoRef={onSendToVideoRef}
            onDownloadMedia={handleDownloadClick}
            onOpenFolder={onOpenFolder}
            onOpenExternal={onOpenExternal}
            onDeleteItem={onDeleteGalleryItem}
          />
        ) : (
          <div className="empty-hero" style={{ minHeight: 280 }}>
            <div className="wb-icon" style={{ width: 44, height: 44 }}><AudioLines size={18} /></div>
            <div className="empty-hero-title" style={{ fontSize: 17 }}>{t('还没有音频记录')}</div>
            <div className="empty-hero-sub">{t('在左侧输入台词或音效描述直接生成，或点右上角刷新按钮同步官网历史音频。')}</div>
          </div>
        )}
      </section>

      {/* Model Picker Modal */}
      {modelModalOpen && (
        <div className="modal-backdrop" onClick={() => setModelModalOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 480 }}>
            <div className="modal-header">
              <h3>选择音频模型 ({models.length})</h3>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className="icon-btn bordered" onClick={() => { onSyncModels(); setModelModalOpen(false); }}>
                  <RefreshCw size={12} /> 同步
                </button>
                <button type="button" className="icon-btn square" onClick={() => setModelModalOpen(false)}>
                  <X size={15} />
                </button>
              </div>
            </div>
            <div className="modal-body" style={{ maxHeight: 420, overflowY: 'auto' }}>
              {models.map((m) => (
                <button
                  type="button"
                  key={m.id}
                  className={`model-row-btn ${selectedModel.id === m.id ? 'selected' : ''}`}
                  style={{ width: '100%', padding: '10px 12px', textAlign: 'left' }}
                  onClick={() => handleSelectModel(m)}
                >
                  <div style={{ minWidth: 0 }}>
                    <div className="model-row-name">{m.name}</div>
                    <div className="model-row-meta">{m.provider} · {m.description.slice(0, 48)}</div>
                  </div>
                  {m.supportsUnlim && account?.unlimAvailable && <span className="mini-badge lime">UNLIM</span>}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Voice Picker Modal */}
      {voiceModalOpen && (
        <div className="modal-backdrop" onClick={() => setVoiceModalOpen(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 460 }}>
            <div className="modal-header">
              <h3>选择音色 ({voices.length})</h3>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="icon-btn bordered"
                  onClick={() => {
                    setLoadingVoices(true);
                    onRefreshVoices().finally(() => setLoadingVoices(false));
                  }}
                >
                  <RefreshCw size={12} className={loadingVoices ? 'spin' : ''} /> 刷新
                </button>
                <button type="button" className="icon-btn square" onClick={() => setVoiceModalOpen(false)}>
                  <X size={15} />
                </button>
              </div>
            </div>
            <div className="modal-body">
              <input
                className="text-input"
                value={voiceSearch}
                onChange={(e) => setVoiceSearch(e.target.value)}
                placeholder={t('搜索音色名称或 ID...')}
              />
              <button
                type="button"
                className={`model-row-btn ${!draft.params.voice_id ? 'selected' : ''}`}
                style={{ width: '100%', marginTop: 6 }}
                onClick={() => {
                  onParamChange('voice_id', '');
                  onParamChange('voice_type', '');
                  setVoiceModalOpen(false);
                }}
              >
                <span>{t('默认 / 自动选择音色')}</span>
              </button>
              <div style={{ maxHeight: 340, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4, marginTop: 6 }}>
                {filteredVoices.map((v) => (
                  <button
                    type="button"
                    key={v.voice_id}
                    className={`model-row-btn ${draft.params.voice_id === v.voice_id ? 'selected' : ''}`}
                    style={{ width: '100%' }}
                    onClick={() => {
                      onDraftChange({
                        params: { ...draft.params, voice_id: v.voice_id, voice_type: v.voice_type },
                      });
                      setVoiceModalOpen(false);
                    }}
                  >
                    <span>{v.name}</span>
                    <span className="mini-badge">{v.voice_type === 'element' ? '克隆' : t('内置')}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
      <audio
        ref={previewAudioRef}
        style={{ display: 'none' }}
        onPause={() => setPreviewingId(null)}
        onEnded={() => setPreviewingId(null)}
      />
    </div>
  );
};
