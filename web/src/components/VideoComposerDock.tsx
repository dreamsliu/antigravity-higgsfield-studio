import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AtSign,
  AudioLines,
  ChevronDown,
  ChevronRight,
  Clock,
  Diamond,
  Film,
  Image as ImageIcon,
  Loader2,
  Minus,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type {
  AccountInfo,
  GalleryItem,
  MediaSlotItem,
  ModelSchema,
  PresetItem,
  QuoteCacheEntry,
  TabDraft,
} from '../types';
import {
  MEDIA_ROLE_LABELS,
  buildEffectivePrompt,
  displayModelName,
  formatCreditNumber,
  getAspectBoxSize,
  isImagePreviewUrl,
  truncateChipLabel,
} from '../catalog-helpers';
import { useI18n } from '../i18n';

export type VideoModeTab = 'create' | 'edit' | 'effects';
type PopoverId = null | 'model' | 'aspect' | 'resolution' | 'duration' | 'media' | 'mention';

interface VideoComposerDockProps {
  videoSubTab: VideoModeTab;
  onVideoSubTabChange: (tab: VideoModeTab) => void;
  models: ModelSchema[];
  allModels?: ModelSchema[];
  account?: AccountInfo;
  selectedModel: ModelSchema;
  draft: TabDraft;
  gallery: GalleryItem[];
  quoteEntry: QuoteCacheEntry | null;
  pricingHint?: string;
  pricingReason?: string;
  estimating: boolean;
  submitting: boolean;
  hasAdvancedActive: boolean;
  selectedPreset: PresetItem | null;
  presetInputs: Record<string, string[]>;
  onPresetInputsChange: (next: Record<string, string[]>) => void;
  onPickPresetMedia: (fieldName: string, kind: 'image' | 'video' | 'auto') => void;
  onExecutePreset: () => void;
  onDraftChange: (patch: Partial<TabDraft>) => void;
  onParamChange: (key: string, value: unknown) => void;
  onSyncModels: () => void;
  onPickLocalMedia: (role: string) => void;
  onOpenAdvanced: () => void;
  onEstimate: (force?: boolean) => void;
  onGenerate: () => void;
}

export const VideoComposerDock: React.FC<VideoComposerDockProps> = ({
  videoSubTab,
  onVideoSubTabChange,
  models,
  allModels,
  account,
  selectedModel,
  draft,
  gallery,
  quoteEntry,
  pricingHint,
  pricingReason,
  estimating,
  submitting,
  hasAdvancedActive,
  selectedPreset,
  presetInputs,
  onPresetInputsChange,
  onPickPresetMedia,
  onExecutePreset,
  onDraftChange,
  onParamChange,
  onSyncModels,
  onPickLocalMedia,
  onOpenAdvanced,
  onEstimate,
  onGenerate,
}) => {
  const { t } = useI18n();
  const dockRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [openPopover, setOpenPopover] = useState<PopoverId>(null);
  const [modelSearch, setModelSearch] = useState('');
  const [mediaRole, setMediaRole] = useState(selectedModel.mediaRoles[0] || 'image_references');
  const [mediaInput, setMediaInput] = useState('');

  useEffect(() => {
    if (selectedModel.mediaRoles.length > 0 && !selectedModel.mediaRoles.includes(mediaRole)) {
      setMediaRole(selectedModel.mediaRoles[0]);
    }
  }, [selectedModel, mediaRole]);

  useEffect(() => {
    if (!openPopover) return;
    const onPointerDown = (e: MouseEvent) => {
      if (dockRef.current && !dockRef.current.contains(e.target as Node)) {
        setOpenPopover(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenPopover(null);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [openPopover]);

  const togglePopover = (id: PopoverId) => {
    setOpenPopover((cur) => (cur === id ? null : id));
  };

  const modeParam = selectedModel.parameters.find((p) => p.name === 'mode');
  const resParam = selectedModel.parameters.find((p) => p.name === 'resolution');
  const durParam = selectedModel.parameters.find((p) => p.name === 'duration');
  const audioParam = selectedModel.parameters.find((p) => p.name === 'generate_audio' || p.name === 'sound');

  const supportsExtend = Boolean(
    modeParam?.options?.some((o) => String(o) === 'video_extension' || String(o) === 'video_extend'),
  );
  const supportsEdit = Boolean(
    modeParam?.options?.some((o) => String(o) === 'video_edit') || selectedModel.id.includes('edit'),
  );
  const isExtendMode =
    draft.params.mode === 'video_extension' || draft.params.mode === 'video_extend';
  const isEditMode = videoSubTab === 'edit' || draft.params.mode === 'video_edit';

  const handleModeTabClick = (nextTab: VideoModeTab) => {
    onVideoSubTabChange(nextTab);
    if (nextTab === 'edit') {
      if (modeParam?.options?.includes('video_edit')) {
        onParamChange('mode', 'video_edit');
      } else {
        const editModel = models.find(
          (m) => m.parameters.some((p) => p.name === 'mode' && p.options?.includes('video_edit')) || m.id.includes('edit'),
        );
        if (editModel) {
          const nextParams: Record<string, unknown> = {};
          for (const p of editModel.parameters) {
            if (p.default !== undefined) nextParams[p.name] = p.default;
          }
          if (editModel.parameters.some((p) => p.name === 'mode' && p.options?.includes('video_edit'))) {
            nextParams.mode = 'video_edit';
          }
          onDraftChange({ model: editModel.id, customModelId: '', params: nextParams });
        }
      }
    } else if (nextTab === 'create' && draft.params.mode === 'video_edit') {
      const defOpt = modeParam?.options?.includes('omni_reference')
        ? 'omni_reference'
        : modeParam?.options?.includes('t2v')
          ? 't2v'
          : modeParam?.options?.[0] || 'generate';
      onParamChange('mode', defOpt);
    }
  };

  const handleToggleExtend = (extend: boolean) => {
    if (!modeParam?.options) return;
    if (extend) {
      const extVal = modeParam.options.includes('video_extension') ? 'video_extension' : 'video_extend';
      const patch: Record<string, unknown> = { ...draft.params, mode: extVal };
      if (selectedModel.parameters.some((p) => p.name === 'extension_mode') && !patch.extension_mode) {
        patch.extension_mode = 'forward';
      }
      onDraftChange({ params: patch });
    } else {
      const normVal = draft.medias.length > 0 && modeParam.options.includes('omni_reference')
        ? 'omni_reference'
        : modeParam.options.includes('t2v')
          ? 't2v'
          : modeParam.options[0];
      const patch: Record<string, unknown> = { ...draft.params, mode: normVal };
      delete patch.extension_mode;
      onDraftChange({ params: patch });
    }
  };

  const filteredModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    const base =
      videoSubTab === 'edit'
        ? models.filter(
            (m) =>
              m.parameters.some((p) => p.name === 'mode' && p.options?.includes('video_edit')) ||
              m.id.includes('edit'),
          )
        : models;
    const list = base.length > 0 ? base : models;
    if (!q) return list;
    return list.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q) ||
        m.provider.toLowerCase().includes(q),
    );
  }, [models, modelSearch, videoSubTab]);

  const handleSelectModel = (m: ModelSchema) => {
    const nextParams: Record<string, unknown> = {};
    for (const p of m.parameters) {
      if (p.default !== undefined) nextParams[p.name] = p.default;
    }
    if (videoSubTab === 'edit' && m.parameters.some((p) => p.name === 'mode' && p.options?.includes('video_edit'))) {
      nextParams.mode = 'video_edit';
    }
    const nextAr =
      m.aspectRatios.length > 0
        ? m.aspectRatios.includes(draft.aspectRatio)
          ? draft.aspectRatio
          : m.aspectRatios[0]
        : 'auto';
    onDraftChange({ model: m.id, customModelId: '', aspectRatio: nextAr, params: nextParams });
    setOpenPopover(null);
  };

  const addMediaValue = (value: string, label?: string, previewUrl?: string) => {
    const clean = value.trim();
    if (!clean) return;
    const item: MediaSlotItem = {
      id: `m-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      role: mediaRole || selectedModel.mediaRoles[0] || 'image_references',
      value: clean,
      label,
      previewUrl,
    };
    onDraftChange({ medias: [...(draft.medias || []), item] });
    setMediaInput('');
  };

  const removeMedia = (id: string) => {
    onDraftChange({ medias: (draft.medias || []).filter((m) => m.id !== id) });
  };

  const insertMention = (token: string) => {
    const cur = draft.prompt || '';
    const next = cur ? `${cur.trimEnd()} ${token} ` : `${token} `;
    onDraftChange({ prompt: next });
    setOpenPopover(null);
    textareaRef.current?.focus();
  };

  const quickUploadByKind = (kind: 'image' | 'video' | 'audio') => {
    const roles = selectedModel.mediaRoles;
    let role = roles[0] || 'image_references';
    if (kind === 'image') {
      role = roles.find((r) => r === 'image_references' || r === 'start_image' || r === 'image') || role;
    } else if (kind === 'video') {
      role = roles.find((r) => r.includes('video')) || role;
    } else if (kind === 'audio') {
      role = roles.find((r) => r.includes('audio')) || role;
    }
    onPickLocalMedia(role);
  };

  const effectivePrompt = buildEffectivePrompt(draft);
  const hasContent = Boolean(effectivePrompt) || draft.medias.length > 0;
  const needsSourceVideo = isEditMode || isExtendMode;
  const hasSourceVideo = draft.medias.some((m) => m.role.includes('video'));
  const canSubmit = hasContent && (!needsSourceVideo || hasSourceVideo);
  const buttonDisabled = (needsSourceVideo && !hasSourceVideo) || submitting;
  const aspectBox = getAspectBoxSize(draft.aspectRatio || '16:9');
  const numericCost = quoteEntry?.numericCost;
  const rawCostText = quoteEntry?.costText ? quoteEntry.costText.replace(/\s*积分$/, '') : '';
  const safeShortCost = rawCostText && rawCostText.length <= 14 ? rawCostText : '';
  const costDisplay =
    pricingHint
      ? pricingHint
      : estimating && !quoteEntry
        ? t('估算中')
        : numericCost !== null && numericCost !== undefined
          ? formatCreditNumber(numericCost)
          : safeShortCost || t('估价');

  const curDuration = durParam
    ? Number(draft.params.duration ?? durParam.default ?? durParam.min ?? 5)
    : null;
  const curRes = resParam
    ? String(draft.params.resolution ?? resParam.default ?? '').toUpperCase()
    : '';
  const curAudioOn = audioParam
    ? audioParam.type === 'bool'
      ? Boolean(draft.params[audioParam.name] ?? audioParam.default)
      : draft.params[audioParam.name] !== 'off'
    : false;

  const durationPresets = useMemo(() => {
    if (!durParam) return [];
    const min = durParam.min ?? 3;
    const max = durParam.max ?? 30;
    return [4, 5, 8, 10, 15, 20, 30].filter((n) => n >= min && n <= max);
  }, [durParam]);

  return (
    <div className="composer-dock-wrap">
      <div className="hf-video-dock" ref={dockRef}>
        {/* Top horizontal mode strip (matches official video modes) */}
        <div className="hf-video-top-strip">
          <div className="hf-mode-tabs">
            <button
              type="button"
              className={`hf-mode-tab ${videoSubTab === 'create' ? 'active' : ''}`}
              onClick={() => handleModeTabClick('create')}
            >
              {t('创建视频')}
            </button>
            <button
              type="button"
              className={`hf-mode-tab ${videoSubTab === 'edit' ? 'active' : ''}`}
              onClick={() => handleModeTabClick('edit')}
            >
              {t('编辑视频')}
            </button>
            <button
              type="button"
              className={`hf-mode-tab ${videoSubTab === 'effects' ? 'active' : ''}`}
              onClick={() => handleModeTabClick('effects')}
            >
              {t('特效')}
            </button>
          </div>

          {videoSubTab === 'create' && supportsExtend && (
            <div className="hf-sub-segment">
              <button
                type="button"
                className={!isExtendMode ? 'active' : ''}
                onClick={() => handleToggleExtend(false)}
              >
                {t('全能参考')}
              </button>
              <button
                type="button"
                className={isExtendMode ? 'active' : ''}
                onClick={() => handleToggleExtend(true)}
              >
                {t('延长视频')}
              </button>
            </div>
          )}

          {videoSubTab === 'create' && isExtendMode && selectedModel.parameters.some((p) => p.name === 'extension_mode') && (
            <div className="hf-sub-segment">
              <button
                type="button"
                className={draft.params.extension_mode !== 'backward' ? 'active' : ''}
                onClick={() => onParamChange('extension_mode', 'forward')}
              >
                {t('向后续写')}
              </button>
              <button
                type="button"
                className={draft.params.extension_mode === 'backward' ? 'active' : ''}
                onClick={() => onParamChange('extension_mode', 'backward')}
              >
                {t('向前续写')}
              </button>
            </div>
          )}

          {videoSubTab === 'edit' && !supportsEdit && (
            <span className="hf-inline-hint">{t('当前模型不支持视频编辑，请从下方切换 Seedance 2.6 或 FLUX 3 Video Edit')}</span>
          )}
        </div>

        {/* Effects Mode Dock */}
        {videoSubTab === 'effects' ? (
          <div className="hf-composer-card hf-effects-dock">
            <div className="hf-composer-left">
              {selectedPreset ? (
                <>
                  <div className="hf-preset-selected-row">
                    {selectedPreset.previewUrl && (
                      <img src={selectedPreset.previewUrl} alt="" className="hf-preset-mini-thumb" />
                    )}
                    <div style={{ minWidth: 0 }}>
                      <div className="hf-preset-selected-name">{selectedPreset.name}</div>
                      <div className="hf-preset-selected-desc">
                        {selectedPreset.description || t('上传对应素材后点击生成即可套用该特效')}
                      </div>
                    </div>
                  </div>
                  <div className="hf-preset-slots-row">
                    <button
                      type="button"
                      className="hf-pill"
                      onClick={() => onPickPresetMedia('image', 'image')}
                    >
                      <ImageIcon size={12} />
                      <span>{t(`上传图片 (${(presetInputs.image || []).length})`)}</span>
                    </button>
                    <button
                      type="button"
                      className="hf-pill"
                      onClick={() => onPickPresetMedia('video', 'video')}
                    >
                      <Film size={12} />
                      <span>{t(`上传视频 (${(presetInputs.video || []).length})`)}</span>
                    </button>
                    {Object.entries(presetInputs).map(([k, vals]) =>
                      vals.map((v, i) => (
                        <span className="attach-chip lime" key={`${k}-${i}`}>
                          <span>{k}: {v.startsWith('local:') ? truncateChipLabel(v.slice(6).split(/[\\/]/).pop() || v, 20) : v.slice(0, 8)}</span>
                          <button
                            type="button"
                            onClick={() => {
                              const next = { ...presetInputs, [k]: vals.filter((_, idx) => idx !== i) };
                              onPresetInputsChange(next);
                            }}
                          >
                            ×
                          </button>
                        </span>
                      )),
                    )}
                  </div>
                </>
              ) : (
                <div className="hf-preset-empty-note">
                  请在上方特效网格中点击任意 Viral / Genjutsu / Isekai 特效卡片开始创作。
                </div>
              )}
            </div>
            <button
              type="button"
              className="hf-generate-cta"
              disabled={!selectedPreset || submitting}
              onClick={onExecutePreset}
            >
              <span className="hf-cta-title">
                {submitting && <Loader2 size={15} className="spin" />}
                <span>{submitting ? '执行中' : '生成特效'}</span>
              </span>
              {selectedPreset?.costText && (
                <span className="hf-cta-cost tabular">
                  <Sparkles size={11} />
                  <span>{selectedPreset.costText}</span>
                </span>
              )}
            </button>
          </div>
        ) : (
          /* Horizontal Video Composer Card (Create / Edit) */
          <div className="hf-composer-card">
            <div className="hf-composer-left">
              {/* Compact Horizontal Omni-Reference Drop Bar + Attached Chips */}
              <div className="hf-video-ref-strip">
                <div className="hf-ref-trigger-group">
                  {selectedModel.mediaRoles.some((r) => r.includes('image')) && (
                    <button
                      type="button"
                      className="hf-ref-icon-btn"
                      onClick={() => quickUploadByKind('image')}
                      title={t('上传参考图片 / 首尾帧')}
                    >
                      <ImageIcon size={12} />
                      <span>{t('图片')}</span>
                    </button>
                  )}
                  {selectedModel.mediaRoles.some((r) => r.includes('video')) && (
                    <button
                      type="button"
                      className="hf-ref-icon-btn"
                      onClick={() => quickUploadByKind('video')}
                      title={t('上传源视频 / 参考视频')}
                    >
                      <Film size={12} />
                      <span>{t('视频')}</span>
                    </button>
                  )}
                  {selectedModel.mediaRoles.some((r) => r.includes('audio')) && (
                    <button
                      type="button"
                      className="hf-ref-icon-btn"
                      onClick={() => quickUploadByKind('audio')}
                      title={t('上传参考音频')}
                    >
                      <AudioLines size={12} />
                      <span>{t('音频')}</span>
                    </button>
                  )}
                </div>

                {draft.medias.map((m, idx) => {
                  const isLocal = m.value.startsWith('local:');
                  const isVideo = m.role.includes('video');
                  const isAudio = m.role.includes('audio');
                  const showImg = isImagePreviewUrl(m.previewUrl, m.role);
                  const rawLabel = m.label || m.value.slice(0, 8);
                  const shortLabel = isLocal ? truncateChipLabel(rawLabel, 20) : displayModelName(rawLabel, allModels);
                  return (
                    <span className={`attach-chip ${isLocal ? 'lime' : ''}`} key={m.id} title={isLocal ? m.value.slice(6) : m.value}>
                      {showImg ? (
                        <img
                          src={m.previewUrl}
                          alt=""
                          className="attach-thumb"
                          onError={(e) => { e.currentTarget.style.display = 'none'; }}
                        />
                      ) : isVideo ? (
                        <Film size={11} />
                      ) : isAudio ? (
                        <AudioLines size={11} />
                      ) : (
                        <ImageIcon size={11} />
                      )}
                      <span>@{idx + 1} {shortLabel}</span>
                      <button type="button" onClick={() => removeMedia(m.id)} aria-label={t('移除')}>×</button>
                    </span>
                  );
                })}
              </div>

              <textarea
                ref={textareaRef}
                className="hf-composer-textarea"
                rows={2}
                value={draft.prompt}
                onChange={(e) => onDraftChange({ prompt: e.target.value })}
                placeholder={
                  isEditMode
                    ? '描述你要对源视频做的修改... (Ctrl+Enter 生成)'
                    : '用自然语言描述场景。使用 @ 提及参考内容'
                }
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && canSubmit && !submitting) {
                    e.preventDefault();
                    onGenerate();
                  }
                }}
              />

              {/* Bottom Pill Row */}
              <div className="hf-pill-row">
                {/* [ + | @ ] split pill */}
                <div className="hf-split-pill">
                  <div className="popover-anchor">
                    <button
                      type="button"
                      className={`hf-split-half ${openPopover === 'media' ? 'active' : ''}`}
                      onClick={() => togglePopover('media')}
                      title={t('添加首尾帧或粘贴 media_id')}
                    >
                      <Plus size={14} />
                    </button>
                    {openPopover === 'media' && (
                      <div className="popover-panel wide">
                        <div className="popover-header">
                          <span>{t('参考媒体 / 首尾帧')}</span>
                          <button
                            type="button"
                            className="icon-btn accent-outline"
                            style={{ height: 24, padding: '0 8px', fontSize: 11 }}
                            onClick={() => {
                              onPickLocalMedia(mediaRole);
                              setOpenPopover(null);
                            }}
                          >
                            <Upload size={11} /> {t('本地上传')}
                          </button>
                        </div>
                        <select
                          className="select-input"
                          value={mediaRole}
                          onChange={(e) => setMediaRole(e.target.value)}
                        >
                          {selectedModel.mediaRoles.map((r) => (
                            <option key={r} value={r}>
                              {t(MEDIA_ROLE_LABELS[r] || r)}
                            </option>
                          ))}
                        </select>
                        <div className="media-slot-row">
                          <input
                            className="text-input"
                            style={{ fontFamily: 'var(--font-mono)', fontSize: 11 }}
                            value={mediaInput}
                            onChange={(e) => setMediaInput(e.target.value)}
                            placeholder={t('粘贴 media_id 或 job_id')}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && mediaInput.trim()) {
                                e.preventDefault();
                                addMediaValue(mediaInput);
                              }
                            }}
                          />
                          <button
                            type="button"
                            className="icon-btn bordered"
                            style={{ height: 30 }}
                            disabled={!mediaInput.trim()}
                            onClick={() => addMediaValue(mediaInput)}
                          >
                            添加
                          </button>
                        </div>
                        {draft.medias.length > 0 && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            {draft.medias.map((m) => (
                              <div className="media-slot-row" key={m.id} style={{ justifyContent: 'space-between', fontSize: 11 }}>
                                <span style={{ color: 'var(--text-secondary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {m.role} · {m.label || m.value}
                                </span>
                                <button type="button" className="icon-btn square" style={{ height: 22, width: 22 }} onClick={() => removeMedia(m.id)}>
                                  <Trash2 size={11} />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                        {gallery.length > 0 && (
                          <div>
                            <div className="chip-group-label">{t('从画廊快选')}</div>
                            <div className="pill-grid">
                              {gallery.slice(0, 6).map((g) => (
                                <button
                                  type="button"
                                  key={g.id}
                                  className="director-chip"
                                  onClick={() => addMediaValue(g.id, g.model, g.previewUrl)}
                                >
                                  + {displayModelName(g.model, allModels)} ({g.id.slice(0, 5)})
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  <span className="hf-split-divider" />
                  <div className="popover-anchor">
                    <button
                      type="button"
                      className={`hf-split-half ${openPopover === 'mention' ? 'active' : ''}`}
                      onClick={() => togglePopover('mention')}
                      title={t('@ 提及参考内容')}
                    >
                      <AtSign size={13} />
                    </button>
                    {openPopover === 'mention' && (
                      <div className="popover-panel" style={{ minWidth: 220 }}>
                        <div className="popover-header">{t('@ 提及参考内容')}</div>
                        {draft.medias.length === 0 && (
                          <div className="helper-note">{t('请先上传图片 / 视频 / 音频素材。')}</div>
                        )}
                        {draft.medias.map((m, idx) => (
                          <button
                            type="button"
                            key={m.id}
                            className="model-row-btn"
                            onClick={() => insertMention(`@${m.role.includes('video') ? 'Video' : m.role.includes('audio') ? 'Audio' : 'Image'}${idx + 1}`)}
                          >
                            <span>@{m.role.includes('video') ? 'Video' : m.role.includes('audio') ? 'Audio' : 'Image'}{idx + 1} · {truncateChipLabel(m.label || m.value.slice(0, 10), 20)}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Model Pill */}
                <div className="popover-anchor">
                  <button
                    type="button"
                    className={`hf-pill hf-pill-model ${openPopover === 'model' ? 'active' : ''}`}
                    onClick={() => togglePopover('model')}
                  >
                    <Film size={13} className="hf-model-wave" />
                    <strong>{draft.customModelId.trim() || displayModelName(selectedModel.id, allModels)}</strong>
                    <ChevronRight size={13} className="hf-pill-chevron" />
                  </button>
                  {openPopover === 'model' && (
                    <div className="popover-panel wide">
                      <div className="popover-header">
                        <span>视频模型 ({filteredModels.length})</span>
                        <button
                          type="button"
                          className="icon-btn"
                          style={{ height: 24, fontSize: 11 }}
                          onClick={() => {
                            onSyncModels();
                            setOpenPopover(null);
                          }}
                        >
                          <RefreshCw size={11} /> {t('同步')}
                        </button>
                      </div>
                      <div style={{ position: 'relative' }}>
                        <Search size={12} style={{ position: 'absolute', left: 9, top: 9, color: 'var(--text-tertiary)' }} />
                        <input
                          className="text-input"
                          style={{ paddingLeft: 26 }}
                          value={modelSearch}
                          onChange={(e) => setModelSearch(e.target.value)}
                          placeholder={t('搜索视频模型...')}
                          autoFocus
                        />
                      </div>
                      <div className="model-list-compact">
                        {filteredModels.map((m) => (
                          <button
                            type="button"
                            key={m.id}
                            className={`model-row-btn ${!draft.customModelId && selectedModel.id === m.id ? 'selected' : ''}`}
                            onClick={() => handleSelectModel(m)}
                          >
                            <div style={{ minWidth: 0 }}>
                              <div className="model-row-name">{m.name}</div>
                              <div className="model-row-meta">{m.provider}</div>
                            </div>
                            <div style={{ display: 'flex', gap: 3 }}>
                              {m.supportsUnlim && account?.unlimAvailable && <span className="mini-badge lime">UNLIM</span>}
                              {m.supportsFreeGens && Boolean(account?.freeGens?.length) && <span className="mini-badge green">FREE</span>}
                              {m.tags?.includes('4k') && <span className="mini-badge blue">4K</span>}
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Resolution Pill */}
                {resParam?.options && (
                  <div className="popover-anchor">
                    <button
                      type="button"
                      className={`hf-pill tabular ${openPopover === 'resolution' ? 'active' : ''}`}
                      onClick={() => togglePopover('resolution')}
                    >
                      <Diamond size={12} />
                      <span>{curRes || t('默认')}</span>
                    </button>
                    {openPopover === 'resolution' && (
                      <div className="popover-panel" style={{ minWidth: 200 }}>
                        <div className="popover-header">{t('清晰度')}</div>
                        <div className="pill-grid">
                          {resParam.options.map((opt) => (
                            <button
                              type="button"
                              key={String(opt)}
                              className={`seg-pill tabular ${String(draft.params.resolution ?? resParam.default ?? '') === String(opt) ? 'active' : ''}`}
                              onClick={() => {
                                onParamChange('resolution', opt);
                                setOpenPopover(null);
                              }}
                            >
                              {String(opt).toUpperCase()}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Duration Pill */}
                {durParam && !isEditMode && (
                  <div className="popover-anchor">
                    <button
                      type="button"
                      className={`hf-pill tabular ${openPopover === 'duration' ? 'active' : ''}`}
                      onClick={() => togglePopover('duration')}
                    >
                      <Clock size={12} />
                      <span>{curDuration}s</span>
                    </button>
                    {openPopover === 'duration' && (
                      <div className="popover-panel" style={{ minWidth: 230 }}>
                        <div className="popover-header">{t('视频时长（秒）')}</div>
                        <div className="range-row">
                          <input
                            type="range"
                            className="range-input"
                            min={durParam.min ?? 3}
                            max={durParam.max ?? 30}
                            step={1}
                            value={curDuration ?? 5}
                            onChange={(e) => onParamChange('duration', Number(e.target.value))}
                          />
                          <input
                            type="number"
                            className="num-input tabular"
                            min={durParam.min ?? 3}
                            max={durParam.max ?? 30}
                            value={curDuration ?? 5}
                            onChange={(e) => onParamChange('duration', Number(e.target.value))}
                          />
                        </div>
                        {durationPresets.length > 0 && (
                          <div className="pill-grid">
                            {durationPresets.map((n) => (
                              <button
                                type="button"
                                key={n}
                                className={`seg-pill tabular ${curDuration === n ? 'active' : ''}`}
                                onClick={() => {
                                  onParamChange('duration', n);
                                  setOpenPopover(null);
                                }}
                              >
                                {n}s
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Aspect Ratio Pill */}
                {selectedModel.aspectRatios.length > 0 && !isEditMode && !isExtendMode && (
                  <div className="popover-anchor">
                    <button
                      type="button"
                      className={`hf-pill tabular ${openPopover === 'aspect' ? 'active' : ''}`}
                      onClick={() => togglePopover('aspect')}
                    >
                      <span
                        className="hf-aspect-mini"
                        style={{
                          width: Math.max(8, Math.round(aspectBox.w * 0.65)),
                          height: Math.max(6, Math.round(aspectBox.h * 0.65)),
                        }}
                      />
                      <span>{draft.aspectRatio}</span>
                    </button>
                    {openPopover === 'aspect' && (
                      <div className="popover-panel" style={{ minWidth: 250 }}>
                        <div className="popover-header">{t('画幅比例')}</div>
                        <div className="aspect-grid">
                          {selectedModel.aspectRatios.map((r) => {
                            const box = getAspectBoxSize(r);
                            return (
                              <button
                                type="button"
                                key={r}
                                className={`aspect-btn tabular ${draft.aspectRatio === r ? 'active' : ''}`}
                                onClick={() => {
                                  onDraftChange({ aspectRatio: r });
                                  setOpenPopover(null);
                                }}
                              >
                                <span className="aspect-rect" style={{ width: box.w, height: box.h }} />
                                <span>{r}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Native Audio Toggle */}
                {audioParam && (
                  <button
                    type="button"
                    className={`hf-pill ${curAudioOn ? 'active' : ''}`}
                    onClick={() => {
                      if (audioParam.type === 'bool') {
                        onParamChange(audioParam.name, !curAudioOn);
                      } else {
                        onParamChange(audioParam.name, curAudioOn ? 'off' : 'on');
                      }
                    }}
                    title={t('切换是否生成原生音频')}
                  >
                    {curAudioOn ? <Volume2 size={12} /> : <VolumeX size={12} />}
                    <span>{curAudioOn ? '有声' : '静音'}</span>
                  </button>
                )}

                {/* Batch Stepper */}
                <div className="hf-stepper tabular" title={t('生成条数')}>
                  <button
                    type="button"
                    disabled={draft.count <= 1}
                    onClick={() => onDraftChange({ count: Math.max(1, draft.count - 1) })}
                  >
                    <Minus size={12} />
                  </button>
                  <span>
                    <strong>{draft.count}</strong>/4
                  </span>
                  <button
                    type="button"
                    disabled={draft.count >= 4}
                    onClick={() => onDraftChange({ count: Math.min(4, draft.count + 1) })}
                  >
                    <Plus size={12} />
                  </button>
                </div>

                {/* Advanced Drawer */}
                <button
                  type="button"
                  className={`hf-pill-icon ${hasAdvancedActive ? 'active' : ''}`}
                  onClick={onOpenAdvanced}
                  title={t('导演控制台 / 完整参数 / 权益开关')}
                >
                  <Settings size={14} />
                </button>
              </div>
            </div>

            {/* Official Full-Height Lime CTA */}
            <button
              type="button"
              className="hf-generate-cta"
              disabled={buttonDisabled}
              onClick={() => {
                if (buttonDisabled) return;
                if (!hasContent) {
                  textareaRef.current?.focus();
                  return;
                }
                onGenerate();
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                onEstimate(true);
              }}
              title={
                needsSourceVideo && !hasSourceVideo
                  ? '编辑/延长视频模式请先上传或选择源视频'
                  : pricingReason || (quoteEntry?.costText ? `预计消耗：${quoteEntry.costText}（右键重估）` : '直接提交视频生成')
              }
            >
              <span className="hf-cta-title">
                {submitting && <Loader2 size={15} className="spin" />}
                <span>{submitting ? '生成中' : t('生成')}</span>
              </span>
              <span className="hf-cta-cost tabular">
                {estimating ? <Loader2 size={10} className="spin" /> : <Sparkles size={11} />}
                <span>{costDisplay}</span>
              </span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
