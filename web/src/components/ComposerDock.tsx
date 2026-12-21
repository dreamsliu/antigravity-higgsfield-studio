import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calculator,
  ChevronDown,
  Lock,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  Upload,
  Zap,
} from 'lucide-react';
import type {
  DraftTab,
  GalleryItem,
  MediaSlotItem,
  ModelParam,
  ModelSchema,
  QuoteInfo,
  TabDraft,
} from '../types';
import {
  MEDIA_ROLE_LABELS,
  buildEffectivePrompt,
  getAspectBoxSize,
  hashParams,
  paramLabel,
} from '../catalog-helpers';

type PopoverId = null | 'model' | 'aspect' | 'quick1' | 'quick2' | 'media';

interface ComposerDockProps {
  tab: DraftTab;
  audio3dSubTab?: 'audio' | 'threeD';
  onAudio3dSubTabChange?: (sub: 'audio' | 'threeD') => void;
  models: ModelSchema[];
  selectedModel: ModelSchema;
  draft: TabDraft;
  payload: Record<string, unknown>;
  quote: QuoteInfo | null;
  gallery: GalleryItem[];
  canMessage: boolean;
  hasAdvancedActive: boolean;
  onDraftChange: (patch: Partial<TabDraft>) => void;
  onParamChange: (key: string, value: unknown) => void;
  onSyncModels: () => void;
  onRefreshLocal: () => void;
  onPickLocalMedia: (role: string) => void;
  onOpenAdvanced: () => void;
  onEstimate: () => void;
  onGenerate: (useQuoteRef: boolean) => void;
  onGlobalFallbackAction: (kind: 'estimate' | 'generate') => void;
  onClearQuote: () => void;
}

export const ComposerDock: React.FC<ComposerDockProps> = ({
  tab,
  audio3dSubTab,
  onAudio3dSubTabChange,
  models,
  selectedModel,
  draft,
  payload,
  quote,
  gallery,
  canMessage,
  hasAdvancedActive,
  onDraftChange,
  onParamChange,
  onSyncModels,
  onRefreshLocal,
  onPickLocalMedia,
  onOpenAdvanced,
  onEstimate,
  onGenerate,
  onGlobalFallbackAction,
  onClearQuote,
}) => {
  const dockRef = useRef<HTMLDivElement>(null);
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

  // Pick 1-2 everyday quick params per mode
  const quickParams = useMemo(() => {
    const find = (names: string[]) =>
      names
        .map((n) => selectedModel.parameters.find((p) => p.name === n))
        .find((x): x is ModelParam => Boolean(x));
    const list: ModelParam[] = [];
    if (tab === 'image') {
      const p = find(['resolution', 'quality']);
      if (p) list.push(p);
    } else if (tab === 'video') {
      const d = find(['duration']);
      const r = find(['resolution']);
      if (d) list.push(d);
      if (r) list.push(r);
    } else if (tab === 'motion') {
      const r = find(['resolution']);
      if (r) list.push(r);
    } else {
      const p = find(['duration', 'format', 'mode', 'tier']);
      if (p) list.push(p);
    }
    return list.slice(0, 2);
  }, [tab, selectedModel]);

  const renderQuickPillValue = (p: ModelParam) => {
    const val = draft.params[p.name] !== undefined ? draft.params[p.name] : p.default;
    if (val === undefined || val === null || val === '') return '默认';
    if (p.name === 'duration') return `${val}s`;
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
              {String(opt)}
            </button>
          ))}
        </div>
      );
    }
    if (p.type === 'number') {
      const min = p.min ?? 1;
      const max = p.max ?? 30;
      const numVal = typeof current === 'number' ? current : (typeof p.default === 'number' ? p.default : min);
      const presets = p.name === 'duration' ? [4, 5, 8, 10, 15, 30].filter((n) => n >= min && n <= max) : [];
      return (
        <>
          <div className="range-row">
            <input
              type="range"
              className="range-input"
              min={min}
              max={max}
              step={1}
              value={numVal}
              onChange={(e) => onParamChange(p.name, Number(e.target.value))}
            />
            <input
              type="number"
              className="num-input tabular"
              min={min}
              max={max}
              value={numVal}
              onChange={(e) => onParamChange(p.name, Number(e.target.value))}
            />
          </div>
          {presets.length > 0 && (
            <div className="pill-grid">
              {presets.map((n) => (
                <button
                  type="button"
                  key={n}
                  className={`seg-pill tabular ${numVal === n ? 'active' : ''}`}
                  onClick={() => {
                    onParamChange(p.name, n);
                    setOpenPopover(null);
                  }}
                >
                  {n}s
                </button>
              ))}
            </div>
          )}
        </>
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

  const effectivePrompt = buildEffectivePrompt(draft);
  const hasContent = Boolean(effectivePrompt) || draft.medias.length > 0;
  const currentHash = hashParams(tab, payload);
  const quoteMatches = Boolean(quote && quote.hash === currentHash);

  const handlePrimaryGenerate = () => {
    if (!hasContent) return;
    if (canMessage) {
      onGenerate(false);
    } else {
      onGlobalFallbackAction('generate');
    }
  };

  const handleEstimateClick = () => {
    if (canMessage) {
      onEstimate();
    } else {
      onGlobalFallbackAction('estimate');
    }
  };

  const placeholderText =
    tab === 'image'
      ? '描述你想生成的画面... (Ctrl+Enter 生成)'
      : tab === 'video'
        ? '描述镜头与动作... (Ctrl+Enter 生成)'
        : tab === 'motion'
          ? '可选：补充动作迁移或物体替换说明...'
          : tab === 'audio'
            ? '输入配音台词、音乐风格或音效描述...'
            : '描述你想生成的 3D 资产...';

  return (
    <div className="composer-dock-wrap">
      <div className="composer-card" ref={dockRef}>
        {/* Optional Quote Strip (only when quote exists) */}
        {quote && (
          <div className="quote-inline">
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <Lock size={12} color="var(--accent)" />
              <strong className="tabular">{quote.costText || '已获取报价'}</strong>
              <span style={{ color: 'var(--text-secondary)' }}>
                {quoteMatches ? '· 与当前参数一致' : '· 参数已变动，建议重估'}
              </span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              {quoteMatches && quote.quoteRef && canMessage && (
                <button
                  type="button"
                  className="btn-primary"
                  style={{ height: 24, padding: '0 10px', fontSize: 11 }}
                  onClick={() => onGenerate(true)}
                >
                  <Zap size={11} /> 按报价生成
                </button>
              )}
              <button
                type="button"
                className="toast-close"
                onClick={onClearQuote}
                title="清除报价"
              >
                ×
              </button>
            </div>
          </div>
        )}

        {/* Attached Media / Director Tokens (only shown when present) */}
        {(draft.medias.length > 0 || draft.directorTokens.length > 0) && (
          <div className="composer-attachments">
            {draft.medias.map((m) => {
              const isLocal = m.value.startsWith('local:');
              return (
                <span className={`attach-chip ${isLocal ? 'lime' : ''}`} key={m.id} title={isLocal ? `本地文件（生成时自动上传）：${m.value.slice(6)}` : m.value}>
                  <span>{m.role.replace('_references', '')}: {m.label || m.value.slice(0, 8)}{isLocal ? ' (本地)' : ''}</span>
                  <button type="button" onClick={() => removeMedia(m.id)} aria-label="移除参考">
                    ×
                  </button>
                </span>
              );
            })}
            {draft.directorTokens.map((t) => (
              <span className="attach-chip lime" key={t}>
                <span>{t}</span>
                <button
                  type="button"
                  onClick={() => onDraftChange({ directorTokens: draft.directorTokens.filter((x) => x !== t) })}
                  aria-label="移除导演词"
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}

        {/* Main Row: + | Textarea | Estimate | Generate */}
        <div className="composer-main-row">
          <div className="popover-anchor">
            <button
              type="button"
              className={`plus-btn ${openPopover === 'media' ? 'active' : ''}`}
              disabled={selectedModel.mediaRoles.length === 0}
              onClick={() => togglePopover('media')}
              title={
                selectedModel.mediaRoles.length > 0
                  ? '添加参考图 / 首尾帧 / 驱动视频'
                  : '当前模型不支持参考媒体'
              }
            >
              <Plus size={16} />
            </button>

            {openPopover === 'media' && (
              <div className="popover-panel wide">
                <div className="popover-header">
                  <span>参考媒体</span>
                  <button
                    type="button"
                    className="icon-btn accent-outline"
                    style={{ height: 24, padding: '0 8px', fontSize: 11 }}
                    onClick={() => {
                      onPickLocalMedia(mediaRole);
                      setOpenPopover(null);
                    }}
                  >
                    <Upload size={11} /> 本地上传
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
                      {MEDIA_ROLE_LABELS[r] || r}
                    </option>
                  ))}
                </select>
                <div className="media-slot-row">
                  <input
                    className="text-input"
                    style={{ fontFamily: 'var(--font-mono)', fontSize: 11 }}
                    value={mediaInput}
                    onChange={(e) => setMediaInput(e.target.value)}
                    placeholder="粘贴 media_id 或 job_id"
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
                    <div className="chip-group-label">从画廊快选</div>
                    <div className="pill-grid">
                      {gallery.slice(0, 4).map((g) => (
                        <button
                          type="button"
                          key={g.id}
                          className="director-chip"
                          onClick={() => addMediaValue(g.id, g.model, g.previewUrl)}
                        >
                          + {g.model} ({g.id.slice(0, 6)})
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <textarea
            className="composer-textarea"
            rows={1}
            value={draft.prompt}
            onChange={(e) => onDraftChange({ prompt: e.target.value })}
            placeholder={placeholderText}
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && hasContent) {
                e.preventDefault();
                handlePrimaryGenerate();
              }
            }}
          />

          <div className="composer-submit-group">
            {tab !== 'threeD' && (
              <button
                type="button"
                className="icon-btn bordered"
                style={{ height: 34 }}
                onClick={handleEstimateClick}
                title={canMessage ? '0 消耗估算精确积分' : '复制估价指令（或在对话右侧打开直连估算）'}
              >
                <Calculator size={13} />
                <span>估价</span>
              </button>
            )}
            <button
              type="button"
              className="btn-primary"
              disabled={!hasContent}
              onClick={handlePrimaryGenerate}
              title={canMessage ? '提交生成任务' : '复制生成指令（粘贴到任意对话即可运行，或在右侧侧栏打开一键直出）'}
            >
              <Zap size={13} />
              <span>生成</span>
            </button>
          </div>
        </div>

        {/* Bottom Compact Pill Row (4–5 everyday items only) */}
        <div className="composer-pills-row">
          <div className="pill-cluster">
            {audio3dSubTab && onAudio3dSubTabChange && (
              <button
                type="button"
                className="param-pill"
                onClick={() => onAudio3dSubTabChange(audio3dSubTab === 'audio' ? 'threeD' : 'audio')}
                title="切换音频 / 3D"
              >
                <strong>{audio3dSubTab === 'audio' ? '音频' : '3D'}</strong>
                <ChevronDown size={11} />
              </button>
            )}

            {/* Model Pill */}
            <div className="popover-anchor">
              <button
                type="button"
                className={`param-pill ${openPopover === 'model' ? 'active' : ''}`}
                onClick={() => togglePopover('model')}
              >
                <strong>{selectedModel.name}</strong>
                {selectedModel.supportsUnlim && <span className="mini-badge lime">UNLIM</span>}
                <ChevronDown size={11} />
              </button>

              {openPopover === 'model' && (
                <div className="popover-panel wide">
                  <div className="popover-header">
                    <span>选择模型 ({models.length})</span>
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ height: 24, fontSize: 11 }}
                      onClick={() => {
                        if (canMessage) onSyncModels();
                        else onRefreshLocal();
                        setOpenPopover(null);
                      }}
                    >
                      <RefreshCw size={11} /> {canMessage ? '同步' : '刷新'}
                    </button>
                  </div>
                  <div style={{ position: 'relative' }}>
                    <Search size={12} style={{ position: 'absolute', left: 9, top: 9, color: 'var(--text-tertiary)' }} />
                    <input
                      className="text-input"
                      style={{ paddingLeft: 26 }}
                      value={modelSearch}
                      onChange={(e) => setModelSearch(e.target.value)}
                      placeholder="搜索模型或厂商..."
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
                            {m.supportsUnlim && <span className="mini-badge lime">UNLIM</span>}
                            {m.supportsFreeGens && <span className="mini-badge green">FREE</span>}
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
                    <span>手动输入 Model ID</span>
                    <ChevronDown size={11} />
                  </button>
                  {showCustomId && (
                    <input
                      className="text-input"
                      style={{ fontFamily: 'var(--font-mono)', fontSize: 11 }}
                      value={draft.customModelId}
                      onChange={(e) => onDraftChange({ customModelId: e.target.value })}
                      placeholder="如 kling_4_0"
                    />
                  )}
                </div>
              )}
            </div>

            {/* Aspect Ratio Pill */}
            {selectedModel.aspectRatios.length > 0 && (
              <div className="popover-anchor">
                <button
                  type="button"
                  className={`param-pill tabular ${openPopover === 'aspect' ? 'active' : ''}`}
                  onClick={() => togglePopover('aspect')}
                >
                  <strong>{draft.aspectRatio}</strong>
                  <ChevronDown size={11} />
                </button>
                {openPopover === 'aspect' && (
                  <div className="popover-panel" style={{ minWidth: 260 }}>
                    <div className="popover-header">画幅比例</div>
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

            {/* 1–2 Quick Param Pills */}
            {quickParams.map((p, idx) => {
              const pid: PopoverId = idx === 0 ? 'quick1' : 'quick2';
              return (
                <div className="popover-anchor" key={p.name}>
                  <button
                    type="button"
                    className={`param-pill tabular ${openPopover === pid ? 'active' : ''}`}
                    onClick={() => togglePopover(pid)}
                  >
                    <strong>{renderQuickPillValue(p)}</strong>
                    <ChevronDown size={11} />
                  </button>
                  {openPopover === pid && (
                    <div className="popover-panel" style={{ minWidth: 220 }}>
                      <div className="popover-header">{paramLabel(p.name)}</div>
                      {renderQuickPopoverBody(p)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Right side: Advanced Settings trigger */}
          <button
            type="button"
            className="param-pill"
            onClick={onOpenAdvanced}
            title="打开完整参数、导演词、权益开关与模板保存"
          >
            <SlidersHorizontal size={12} />
            <span>高级</span>
            {hasAdvancedActive && <span className="dot-indicator" />}
          </button>
        </div>
      </div>
    </div>
  );
};
