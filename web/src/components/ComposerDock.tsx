import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AtSign,
  AudioLines,
  Box,
  ChevronDown,
  ChevronRight,
  Diamond,
  Film,
  Image as ImageIcon,
  Loader2,
  Minus,
  Move,
  Plus,
  RefreshCw,
  Scan,
  Search,
  Settings,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  AccountInfo,
  DraftTab,
  GalleryItem,
  MediaSlotItem,
  ModelParam,
  ModelSchema,
  QuoteCacheEntry,
  TabDraft,
} from '../types';
import {
  MEDIA_ROLE_LABELS,
  USE_CASES,
  buildEffectivePrompt,
  displayModelName,
  formatCreditNumber,
  getAspectBoxSize,
  isImagePreviewUrl,
  paramLabel,
  truncateChipLabel,
} from '../catalog-helpers';
import { useI18n } from '../i18n';

type PopoverId = null | 'model' | 'aspect' | 'quick1' | 'quick2' | 'autoMeta' | 'media' | 'mention';

interface ComposerDockProps {
  tab: DraftTab;
  models: ModelSchema[];
  allModels?: ModelSchema[];
  account?: AccountInfo;
  selectedModel: ModelSchema;
  draft: TabDraft;
  gallery: GalleryItem[];
  mediaBaseUrl?: string;
  mediaToken?: string;
  quoteEntry: QuoteCacheEntry | null;
  pricingHint?: string;
  pricingReason?: string;
  estimating: boolean;
  submitting: boolean;
  hasAdvancedActive: boolean;
  onDraftChange: (patch: Partial<TabDraft>) => void;
  onParamChange: (key: string, value: unknown) => void;
  onSyncModels: () => void;
  onPickLocalMedia: (role: string) => void;
  onOpenAdvanced: () => void;
  onEstimate: (force?: boolean) => void;
  onGenerate: () => void;
}

export const ComposerDock: React.FC<ComposerDockProps> = ({
  tab,
  models,
  allModels = [],
  account,
  selectedModel,
  draft,
  gallery,
  mediaBaseUrl,
  mediaToken,
  quoteEntry,
  pricingHint,
  pricingReason,
  estimating,
  submitting,
  hasAdvancedActive,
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
  const [showCustomId, setShowCustomId] = useState(Boolean(draft.customModelId));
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

  const filteredModels = useMemo(() => {
    const q = modelSearch.trim().toLowerCase();
    if (!q) return models;
    return models.filter(
      (m) =>
        m.name.toLowerCase().includes(q) ||
        m.id.toLowerCase().includes(q) ||
        m.provider.toLowerCase().includes(q) ||
        (m.tags || []).some((t) => t.toLowerCase().includes(q)),
    );
  }, [models, modelSearch]);

  const handleSelectModel = (m: ModelSchema) => {
    const nextParams: Record<string, unknown> = {};
    for (const p of m.parameters) {
      if (p.default !== undefined) nextParams[p.name] = p.default;
    }
    const nextAr =
      m.aspectRatios.length > 0
        ? m.aspectRatios.includes(draft.aspectRatio)
          ? draft.aspectRatio
          : m.aspectRatios[0]
        : 'auto';
    onDraftChange({
      model: m.id,
      customModelId: '',
      aspectRatio: nextAr,
      params: nextParams,
    });
    setOpenPopover(null);
  };

  const quickParams = useMemo(() => {
    const find = (names: string[]) =>
      names
        .map((n) => selectedModel.parameters.find((p) => p.name === n))
        .find((x): x is ModelParam => Boolean(x));
    const list: ModelParam[] = [];
    if (tab === 'image') {
      const p = find(['resolution', 'quality']);
      if (p) list.push(p);
    } else if (tab === 'motion') {
      const r = find(['resolution']);
      if (r) list.push(r);
    } else if (tab === 'threeD') {
      const p = find(['mode', 'tier', 'texture_quality']);
      if (p) list.push(p);
    }
    return list.slice(0, 2);
  }, [tab, selectedModel]);

  const formatParam = selectedModel.parameters.find((p) => p.name === 'output_format');
  const bgParam = selectedModel.parameters.find((p) => p.name === 'background');

  const renderQuickPillValue = (p: ModelParam) => {
    const val = draft.params[p.name] !== undefined ? draft.params[p.name] : p.default;
    if (val === undefined || val === null || val === '') return t('默认');
    return String(val).toUpperCase();
  };

  const renderQuickPopoverBody = (p: ModelParam) => {
    const current = draft.params[p.name] !== undefined ? draft.params[p.name] : p.default;
    if (Array.isArray(p.options) && p.options.length > 0) {
      return (
        <div className="pill-grid">
          {p.options.map((opt) => (
            <button
              type="button"
              key={String(opt)}
              className={`seg-pill tabular ${String(current ?? '') === String(opt) ? 'active' : ''}`}
              onClick={() => {
                onParamChange(p.name, opt);
                setOpenPopover(null);
              }}
            >
              {String(opt).toUpperCase()}
            </button>
          ))}
        </div>
      );
    }
    return null;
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

  const effectivePrompt = buildEffectivePrompt(draft);
  const hasContent = Boolean(effectivePrompt) || draft.medias.length > 0;
  const hasVideoMedia = draft.medias.some((m) => m.role.includes('video'));
  const hasImageMedia = draft.medias.some((m) => m.role.includes('image'));
  const needsMotionImage =
    tab === 'motion' &&
    selectedModel.mediaRoles.some((r) => r.includes('image')) &&
    !selectedModel.id.includes('cameo');
  const motionMissingMedia =
    tab === 'motion' && (!hasVideoMedia || (needsMotionImage && !hasImageMedia));
  const canSubmit = hasContent && !motionMissingMedia && !submitting;
  const buttonDisabled =
    tab === 'motion' ? motionMissingMedia || !hasContent || submitting : submitting;
  const ModelIcon = tab === 'image' ? ImageIcon : tab === 'motion' ? Move : tab === 'threeD' ? Box : AudioLines;
  const numericCost = quoteEntry?.numericCost;
  const rawCostText = quoteEntry?.costText ? quoteEntry.costText.replace(/\s*积分$/, '') : '';
  const safeShortCost = rawCostText && rawCostText.length <= 14 ? rawCostText : '';
  const costDisplay =
    tab === 'threeD'
      ? ''
      : pricingHint
        ? pricingHint
        : estimating && !quoteEntry
          ? t('估算中')
          : numericCost !== null && numericCost !== undefined
            ? formatCreditNumber(numericCost)
            : safeShortCost || t('估价');

  const autoLabel =
    draft.params.background === 'transparent'
      ? t('透明')
      : draft.params.output_format && draft.params.output_format !== 'png'
        ? String(draft.params.output_format).toUpperCase()
        : draft.useCase && draft.useCase !== 'film_story'
          ? (t(USE_CASES.find((u) => u.value === draft.useCase)?.label.split('/')[0].trim() || '自动') || t('自动'))
          : t('自动');

  const aspectBox = getAspectBoxSize(draft.aspectRatio || '16:9');
  const placeholderText =
    tab === 'image'
      ? t('描述你想象中的场景')
      : tab === 'motion'
        ? t('可选：补充动作迁移或物体替换说明...')
        : t('描述你想生成的 3D 资产...');

  return (
    <div className="composer-dock-wrap">
      <div className="hf-composer-card" ref={dockRef}>
        <div className="hf-composer-left">
          {/* Attached chips (compact, only when present) */}
          {(draft.medias.length > 0 || draft.directorTokens.length > 0) && (
            <div className="composer-attachments">
              {draft.medias.map((m, idx) => {
                const isLocal = m.value.startsWith('local:');
                const isVideo = m.role.includes('video');
                const isAudio = m.role.includes('audio');
                const showImg = isImagePreviewUrl(m.previewUrl, m.role);
                const rawLabel = m.label || m.value.slice(0, 8);
                const shortLabel = isLocal ? truncateChipLabel(rawLabel, 20) : displayModelName(rawLabel, allModels);
                return (
                  <span className={`attach-chip ${isLocal ? 'lime' : ''}`} key={m.id} title={isLocal ? t(`本地文件（生成时自动上传）：${m.value.slice(6)}`) : m.value}>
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
                    <span>@{idx + 1} {shortLabel}{isLocal ? ` ${t('· 本地')}` : ''}</span>
                    <button type="button" onClick={() => removeMedia(m.id)} aria-label={t('移除参考')}>×</button>
                  </span>
                );
              })}
              {draft.directorTokens.map((tok) => (
                <span className="attach-chip lime" key={tok}>
                  <span>{tok}</span>
                  <button
                    type="button"
                    onClick={() => onDraftChange({ directorTokens: draft.directorTokens.filter((x) => x !== tok) })}
                    aria-label={t('移除导演词')}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          )}

          {/* Prompt area */}
          <textarea
            ref={textareaRef}
            className="hf-composer-textarea"
            rows={2}
            value={draft.prompt}
            onChange={(e) => onDraftChange({ prompt: e.target.value })}
            placeholder={placeholderText}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && hasContent && !submitting) {
                e.preventDefault();
                onGenerate();
              }
            }}
          />

          {/* Official-style bottom pill row */}
          <div className="hf-pill-row">
            {/* [ + | @ ] split pill */}
            <div className="hf-split-pill">
              <div className="popover-anchor">
                <button
                  type="button"
                  className={`hf-split-half ${openPopover === 'media' ? 'active' : ''}`}
                  disabled={selectedModel.mediaRoles.length === 0}
                  onClick={() => togglePopover('media')}
                  title={selectedModel.mediaRoles.length > 0 ? t('上传本地参考图 / 视频') : t('当前模型不支持参考媒体')}
                >
                  <Plus size={14} />
                </button>
                {openPopover === 'media' && (
                  <div className="popover-panel wide">
                    <div className="popover-header">
                      <span>{t('参考媒体')}</span>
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
                    {selectedModel.mediaDescription && (
                      <div className="helper-note">{selectedModel.mediaDescription}</div>
                    )}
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
                        {t('添加')}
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
                    {gallery.length > 0 && (() => {
                      const wantType = mediaRole.includes('video')
                        ? 'video'
                        : mediaRole.includes('audio')
                          ? 'audio'
                          : mediaRole.includes('image') || mediaRole.includes('mask')
                            ? 'image'
                            : null;
                      const matched = (wantType ? gallery.filter((g) => g.type === wantType) : gallery).slice(0, 12);
                      if (matched.length === 0) return null;
                      return (
                        <div>
                          <div className="chip-group-label">{t('从画廊快选')}</div>
                          {wantType === 'audio' ? (
                            <div className="ref-picker-audio-list">
                              {matched.map((g) => (
                                <button
                                  type="button"
                                  key={g.id}
                                  className="ref-picker-audio-row"
                                  onClick={() => addMediaValue(g.id, displayModelName(g.model, allModels))}
                                >
                                  <div className="ref-picker-audio-meta">
                                    <span className="ref-picker-audio-model">{displayModelName(g.model, allModels)}</span>
                                    <span className="ref-picker-audio-prompt">{g.prompt || g.id.slice(0, 10)}</span>
                                  </div>
                                </button>
                              ))}
                            </div>
                          ) : (
                            <div className="ref-picker-grid">
                              {matched.map((g) => {
                                const thumb =
                                  g.type === 'image'
                                    ? g.previewUrl
                                    : g.type === 'video' && mediaBaseUrl && mediaToken
                                      ? `${mediaBaseUrl}/poster?id=${encodeURIComponent(g.id)}&t=${encodeURIComponent(mediaToken)}`
                                      : '';
                                return (
                                  <button
                                    type="button"
                                    key={g.id}
                                    className="ref-picker-tile"
                                    title={g.prompt || displayModelName(g.model, allModels)}
                                    onClick={() => addMediaValue(g.id, displayModelName(g.model, allModels), g.type === 'image' ? g.previewUrl : undefined)}
                                  >
                                    {thumb ? (
                                      <img src={thumb} alt="" className="ref-picker-thumb" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                                    ) : (
                                      <div className="ref-picker-tile-fallback">{g.model.slice(0, 2).toUpperCase()}</div>
                                    )}
                                    <span className="ref-picker-tile-label">{displayModelName(g.model, allModels)}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                )}
              </div>
              <span className="hf-split-divider" />
              <div className="popover-anchor">
                <button
                  type="button"
                  className={`hf-split-half ${openPopover === 'mention' ? 'active' : ''}`}
                  onClick={() => togglePopover('mention')}
                  title={t('快速 @ 引用已附加素材或画廊作品')}
                >
                  <AtSign size={13} />
                </button>
                {openPopover === 'mention' && (
                  <div className="popover-panel" style={{ minWidth: 220 }}>
                    <div className="popover-header">{t('@ 引用参考素材')}</div>
                    {draft.medias.length === 0 && gallery.length === 0 && (
                      <div className="helper-note">{t('暂无素材，请先点 + 上传参考文件。')}</div>
                    )}
                    {draft.medias.map((m, idx) => (
                      <button
                        type="button"
                        key={m.id}
                        className="model-row-btn"
                        onClick={() => insertMention(`@Image${idx + 1}`)}
                      >
                        <span>@Image{idx + 1} · {m.label || m.value.slice(0, 10)}</span>
                      </button>
                    ))}
                    {gallery.slice(0, 4).map((g) => (
                      <button
                        type="button"
                        key={g.id}
                        className="model-row-btn"
                        onClick={() => {
                          addMediaValue(g.id, displayModelName(g.model, allModels), g.type === 'image' ? g.previewUrl : undefined);
                          insertMention(`@Image${draft.medias.length + 1}`);
                        }}
                      >
                        <span>{t(`+ 引用 ${displayModelName(g.model, allModels)} (${g.id.slice(0, 6)})`)}</span>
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
                <ModelIcon size={13} className="hf-model-wave" />
                <strong>{selectedModel.name.replace(/\s*\(智能路由\)/, '')}</strong>
                <ChevronRight size={13} className="hf-pill-chevron" />
              </button>
              {openPopover === 'model' && (
                <div className="popover-panel wide">
                  <div className="popover-header">
                    <span>{t(`选择模型 (${filteredModels.length})`)}</span>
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
                      placeholder={t('搜索模型或厂商...')}
                      autoFocus
                    />
                  </div>
                  <div className="model-list-compact">
                    {filteredModels.map((m) => {
                      const sel = !draft.customModelId && selectedModel.id === m.id;
                      return (
                        <button
                          type="button"
                          key={m.id}
                          className={`model-row-btn ${sel ? 'selected' : ''}`}
                          onClick={() => handleSelectModel(m)}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div className="model-row-name">{m.name}</div>
                            <div className="model-row-meta">{m.provider}</div>
                          </div>
                          <div style={{ display: 'flex', gap: 3, flexShrink: 0 }}>
                            {m.supportsUnlim && account?.unlimAvailable && <span className="mini-badge lime">UNLIM</span>}
                            {m.supportsFreeGens && (account?.freeGens?.length || 0) > 0 && <span className="mini-badge green">FREE</span>}
                            {m.tags?.includes('8k') && <span className="mini-badge blue">8K</span>}
                            {m.tags?.includes('4k') && !m.tags?.includes('8k') && <span className="mini-badge blue">4K</span>}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    className="icon-btn bordered"
                    style={{ height: 26, fontSize: 11, justifyContent: 'space-between' }}
                    onClick={() => setShowCustomId((v) => !v)}
                  >
                    <span>{t('手动输入 Model ID')}</span>
                    <ChevronDown size={11} />
                  </button>
                  {showCustomId && (
                    <input
                      className="text-input"
                      style={{ fontFamily: 'var(--font-mono)', fontSize: 11 }}
                      value={draft.customModelId}
                      onChange={(e) => onDraftChange({ customModelId: e.target.value })}
                      placeholder={t('如 kling_4_0')}
                    />
                  )}
                </div>
              )}
            </div>

            {/* Quality / Resolution Pill */}
            {quickParams.map((p, idx) => {
              const pid: PopoverId = idx === 0 ? 'quick1' : 'quick2';
              return (
                <div className="popover-anchor" key={p.name}>
                  <button
                    type="button"
                    className={`hf-pill tabular ${openPopover === pid ? 'active' : ''}`}
                    onClick={() => togglePopover(pid)}
                  >
                    <Diamond size={12} />
                    <span>{renderQuickPillValue(p)}</span>
                  </button>
                  {openPopover === pid && (
                    <div className="popover-panel" style={{ minWidth: 210 }}>
                      <div className="popover-header">{t(paramLabel(p.name))}</div>
                      {renderQuickPopoverBody(p)}
                    </div>
                  )}
                </div>
              );
            })}

            {/* Aspect Ratio Pill */}
            {selectedModel.aspectRatios.length > 0 && (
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
                  <div className="popover-panel" style={{ minWidth: 260 }}>
                    <div className="popover-header">{t('画幅比例')}</div>
                    <div className="aspect-grid">
                      {selectedModel.aspectRatios.slice(0, 12).map((r) => {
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

            {/* Auto / Use Case / Format / Background Pill (Image mode) */}
            {tab === 'image' && (
              <div className="popover-anchor">
                <button
                  type="button"
                  className={`hf-pill ${openPopover === 'autoMeta' ? 'active' : ''}`}
                  onClick={() => togglePopover('autoMeta')}
                  title={t('切换场景、输出格式与透明背景')}
                >
                  <Scan size={12} />
                  <span>{autoLabel}</span>
                </button>
                {openPopover === 'autoMeta' && (
                  <div className="popover-panel wide" style={{ minWidth: 260 }}>
                    <div className="popover-header">{t('场景与输出设置')}</div>
                    <div className="field-group">
                      <span className="chip-group-label">{t('场景路由')}</span>
                      <select
                        className="select-input"
                        value={draft.useCase}
                        onChange={(e) => onDraftChange({ useCase: e.target.value })}
                      >
                        {USE_CASES.map((u) => (
                          <option key={u.value} value={u.value}>
                            {t(u.label)}
                          </option>
                        ))}
                      </select>
                    </div>
                    {formatParam?.options && (
                      <div className="field-group">
                        <span className="chip-group-label">{t('输出格式')}</span>
                        <div className="pill-grid">
                          {formatParam.options.map((opt) => (
                            <button
                              type="button"
                              key={String(opt)}
                              className={`seg-pill tabular ${String(draft.params.output_format ?? formatParam.default ?? '') === String(opt) ? 'active' : ''}`}
                              onClick={() => onParamChange('output_format', opt)}
                            >
                              {String(opt).toUpperCase()}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                    {bgParam?.options && (
                      <div className="field-group">
                        <span className="chip-group-label">{t('背景')}</span>
                        <div className="pill-grid">
                          {bgParam.options.map((opt) => (
                            <button
                              type="button"
                              key={String(opt)}
                              className={`seg-pill ${String(draft.params.background ?? bgParam.default ?? '') === String(opt) ? 'active' : ''}`}
                              onClick={() => onParamChange('background', opt)}
                            >
                              {opt === 'transparent' ? '透明底' : opt === 'opaque' ? '不透明' : t('自动')}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Batch Stepper (- 1/4 +) */}
            {tab === 'image' && (
              <div className="hf-stepper tabular" title={t('单次生成变体数量')}>
                <button
                  type="button"
                  disabled={draft.count <= 1}
                  onClick={() => onDraftChange({ count: Math.max(1, draft.count - 1) })}
                  aria-label={t('减少数量')}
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
                  aria-label={t('增加数量')}
                >
                  <Plus size={12} />
                </button>
              </div>
            )}

            {/* Compact Advanced Trigger */}
            <button
              type="button"
              className={`hf-pill-icon ${hasAdvancedActive ? 'active' : ''}`}
              onClick={onOpenAdvanced}
              title={t('高级设置（完整参数 / 导演词 / 权益开关 / 本地保存 / 模板）')}
            >
              <Settings size={14} />
            </button>
          </div>
        </div>

        {/* Right Full-Height Official Acid-Lime Generate CTA with integrated credit cost */}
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
          title={
            motionMissingMedia
              ? needsMotionImage
                ? '请先添加主体参考图与驱动视频'
                : '请先添加驱动视频'
              : tab === 'threeD'
                ? '提交 3D 资产生成任务'
                : pricingReason
                  ? pricingReason
                  : quoteEntry?.costText
                    ? `预计消耗：${quoteEntry.costText}（右键可重估）`
                    : '直接提交生成任务'
          }
          onContextMenu={(e) => {
            if (tab !== 'threeD') {
              e.preventDefault();
              onEstimate(true);
            }
          }}
        >
          <span className="hf-cta-title">
            {submitting ? <Loader2 size={15} className="spin" /> : null}
            <span>{submitting ? '生成中' : t('生成')}</span>
          </span>
          {tab !== 'threeD' && (
            <span className="hf-cta-cost tabular">
              {estimating ? <Loader2 size={10} className="spin" /> : <Sparkles size={11} />}
              <span>{costDisplay}</span>
            </span>
          )}
        </button>
      </div>
    </div>
  );
};
