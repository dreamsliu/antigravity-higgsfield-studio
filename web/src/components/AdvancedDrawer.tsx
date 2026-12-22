import React, { useEffect, useState } from 'react';
import {
  BookmarkPlus,
  Check,
  Copy,
  FolderOpen,
  Plus,
  ShieldAlert,
  X,
} from 'lucide-react';
import type { AccountInfo, DraftTab, ModelParam, ModelSchema, StudioSettings, TabDraft } from '../types';
import { DIRECTOR_CHIPS, USE_CASES, formatParamOption, paramLabel } from '../catalog-helpers';
import { useI18n } from '../i18n';

interface AdvancedDrawerProps {
  open: boolean;
  tab: DraftTab;
  model: ModelSchema;
  draft: TabDraft;
  account: AccountInfo;
  settings: StudioSettings;
  payload: Record<string, unknown>;
  onClose: () => void;
  onDraftChange: (patch: Partial<TabDraft>) => void;
  onParamChange: (key: string, value: unknown) => void;
  onSaveRecipe: (name: string, description: string) => void;
  onUpdateSettings: (patch: Partial<StudioSettings>) => void;
  onPickSaveDir: () => void;
  onOpenFolder: (path?: string) => void;
  onCopyText?: (text: string) => Promise<boolean>;
  hiddenCount?: number;
  onRestoreHiddenGallery?: () => void;
}

export const AdvancedDrawer: React.FC<AdvancedDrawerProps> = ({
  open,
  tab,
  model,
  draft,
  account,
  settings,
  payload,
  onClose,
  onDraftChange,
  onParamChange,
  onSaveRecipe,
  onUpdateSettings,
  onPickSaveDir,
  onOpenFolder,
  onCopyText,
  hiddenCount = 0,
  onRestoreHiddenGallery,
}) => {
  const { tr, t } = useI18n();
  const [hexDraft, setHexDraft] = useState('#D1FE17');
  const [recipeName, setRecipeName] = useState('');
  const [recipeDesc, setRecipeDesc] = useState('');
  const [dirInput, setDirInput] = useState(settings.localSaveDir);
  const [showJson, setShowJson] = useState(false);
  const [copied, setCopied] = useState(false);
  const copyTimerRef = React.useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setDirInput(settings.localSaveDir);
  }, [settings.localSaveDir]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const toggleDirectorToken = (token: string) => {
    const cur = draft.directorTokens || [];
    const next = cur.includes(token) ? cur.filter((t) => t !== token) : [...cur, token];
    onDraftChange({ directorTokens: next });
  };

  const toggleBenefit = (key: 'useUnlim' | 'useFreeGens' | 'useFreeUpscale') => {
    const next = { ...draft.benefits };
    next[key] = !next[key];
    if (key === 'useUnlim' && next.useUnlim) next.useFreeGens = false;
    if (key === 'useFreeGens' && next.useFreeGens) next.useUnlim = false;
    onDraftChange({ benefits: next });
  };

  const markCopied = () => {
    setCopied(true);
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => setCopied(false), 1600);
  };

  const handleCopyJson = async () => {
    const text = JSON.stringify(payload, null, 2);
    if (onCopyText) {
      const ok = await onCopyText(text);
      if (ok) {
        markCopied();
        return;
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      markCopied();
    } catch {
      setShowJson(true);
    }
  };

  const renderParam = (p: ModelParam) => {
    if ((p.name === 'frame_count' || p.name === 'frame_duration_ms') && draft.params.output_format !== 'gif') {
      return null;
    }
    if (p.name === 'extension_mode' && draft.params.mode !== 'video_extension') {
      return null;
    }
    const current = draft.params[p.name] !== undefined ? draft.params[p.name] : p.default;

    if (p.type === 'string_array' && p.name === 'colors') {
      const list = Array.isArray(current) ? (current as string[]) : [];
      return (
        <div className="field-group" key={p.name}>
          <div className="field-label-row">
            <span>{t(paramLabel(p.name))}</span>
            <span className="field-label-val">{list.length}/10</span>
          </div>
          <div className="palette-swatches">
            {list.map((hex) => (
              <span className="swatch-chip" key={hex}>
                <span className="swatch-dot" style={{ background: hex }} />
                {hex}
                <button
                  type="button"
                  className="swatch-del"
                  onClick={() => onParamChange(p.name, list.filter((x) => x !== hex))}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
          {list.length < 10 && (
            <div className="media-slot-row">
              <input
                type="color"
                value={/^#[0-9a-fA-F]{6}$/.test(hexDraft) ? hexDraft : '#D1FE17'}
                onChange={(e) => setHexDraft(e.target.value.toUpperCase())}
                style={{ width: 30, height: 26, padding: 0, border: 'none', background: 'transparent', cursor: 'pointer' }}
              />
              <input
                className="text-input tabular"
                value={hexDraft}
                onChange={(e) => setHexDraft(e.target.value.toUpperCase())}
                placeholder="#RRGGBB"
              />
              <button
                type="button"
                className="icon-btn bordered"
                onClick={() => {
                  if (/^#[0-9a-fA-F]{6}$/.test(hexDraft) && !list.includes(hexDraft)) {
                    onParamChange(p.name, [...list, hexDraft]);
                  }
                }}
              >
                <Plus size={12} />
              </button>
            </div>
          )}
        </div>
      );
    }

    if (p.name === 'background_color') {
      const val = typeof current === 'string' ? current : '';
      return (
        <div className="field-group" key={p.name}>
          <div className="field-label-row">
            <span>{t(paramLabel(p.name))}</span>
          </div>
          <div className="media-slot-row">
            <input
              type="color"
              value={/^#[0-9a-fA-F]{6}$/.test(val) ? val : '#09090B'}
              onChange={(e) => onParamChange(p.name, e.target.value.toUpperCase())}
              style={{ width: 30, height: 26, padding: 0, border: 'none', background: 'transparent', cursor: 'pointer' }}
            />
            <input
              className="text-input tabular"
              value={val}
              onChange={(e) => onParamChange(p.name, e.target.value.toUpperCase())}
              placeholder={t('留空为自动背景')}
            />
            {val && (
              <button type="button" className="icon-btn" onClick={() => onParamChange(p.name, '')}>
                清除
              </button>
            )}
          </div>
        </div>
      );
    }

    if (p.type === 'bool') {
      const checked = Boolean(current);
      return (
        <button type="button" className="toggle-row" key={p.name} onClick={() => onParamChange(p.name, !checked)}>
          <span>{t(paramLabel(p.name))}</span>
          <span className={`toggle-track ${checked ? 'on' : ''}`}>
            <span className="toggle-thumb" />
          </span>
        </button>
      );
    }

    if (Array.isArray(p.options) && p.options.length > 0) {
      if (p.options.length <= 6) {
        return (
          <div className="field-group" key={p.name}>
            <div className="field-label-row">
              <span>{t(paramLabel(p.name))}</span>
            </div>
            <div className="pill-grid">
              {p.options.map((opt) => (
                <button
                  type="button"
                  key={String(opt)}
                  className={`seg-pill tabular ${String(current ?? '') === String(opt) ? 'active' : ''}`}
                  onClick={() => onParamChange(p.name, opt)}
                >
                  {String(opt) === 'default' ? opt : t(formatParamOption(p.name, opt))}
                </button>
              ))}
            </div>
          </div>
        );
      }
      return (
        <div className="field-group" key={p.name}>
          <div className="field-label-row">
            <span>{t(paramLabel(p.name))}</span>
          </div>
          <select
            className="select-input"
            value={String(current ?? '')}
            onChange={(e) => {
              const raw = e.target.value;
              const match = p.options?.find((o) => String(o) === raw);
              onParamChange(p.name, match !== undefined ? match : raw);
            }}
          >
            <option value="">{t('默认 / 不指定')}</option>
            {p.options.map((opt) => (
              <option key={String(opt)} value={String(opt)}>
                {t(formatParamOption(p.name, opt))}
              </option>
            ))}
          </select>
        </div>
      );
    }

    if (p.type === 'number') {
      const hasRange = typeof p.min === 'number' && typeof p.max === 'number' && p.max - p.min <= 10000;
      const numVal = typeof current === 'number' ? current : (typeof p.default === 'number' ? p.default : p.min ?? 0);
      const step = p.max !== undefined && p.max <= 2 ? 0.05 : 1;
      return (
        <div className="field-group" key={p.name}>
          <div className="field-label-row">
            <span>{t(paramLabel(p.name))}</span>
            <span className="field-label-val tabular">{current === undefined || current === '' ? t('默认') : String(current)}</span>
          </div>
          {hasRange ? (
            <div className="range-row">
              <input
                type="range"
                className="range-input"
                min={p.min}
                max={p.max}
                step={step}
                value={numVal}
                onChange={(e) => onParamChange(p.name, Number(e.target.value))}
              />
              <input
                type="number"
                className="num-input tabular"
                min={p.min}
                max={p.max}
                step={step}
                value={current === undefined || current === null ? '' : String(current)}
                onChange={(e) => onParamChange(p.name, e.target.value === '' ? undefined : Number(e.target.value))}
              />
            </div>
          ) : (
            <input
              type="number"
              className="text-input tabular"
              value={current === undefined || current === null ? '' : String(current)}
              placeholder={p.description || t('可选')}
              onChange={(e) => onParamChange(p.name, e.target.value === '' ? undefined : Number(e.target.value))}
            />
          )}
        </div>
      );
    }

    return (
      <div className="field-group" key={p.name}>
        <div className="field-label-row">
          <span>{t(paramLabel(p.name))}</span>
        </div>
        <input
          type="text"
          className="text-input"
          value={typeof current === 'string' ? current : ''}
          placeholder={p.description || t('可选参数')}
          onChange={(e) => onParamChange(p.name, e.target.value)}
        />
      </div>
    );
  };

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <div className="drawer-panel" onClick={(e) => e.stopPropagation()}>
        <div className="drawer-header">
          <h3>{tr(`高级设置 · ${model.name}`, `Advanced · ${model.name}`)}</h3>
          <button type="button" className="icon-btn square" onClick={onClose} aria-label={tr('关闭', 'Close')}>
            <X size={16} />
          </button>
        </div>

        <div className="drawer-body">
          {/* Local Save Settings */}
          <section className="drawer-section">
            <div className="drawer-section-title">{tr('本地保存', 'Local Save')}</div>
            <button
              type="button"
              className="toggle-row"
              onClick={() => onUpdateSettings({ autoDownloadLocal: !settings.autoDownloadLocal })}
            >
              <span>{tr('生成后自动保存到本地', 'Auto-save new outputs locally')}</span>
              <span className={`toggle-track ${settings.autoDownloadLocal ? 'on' : ''}`}>
                <span className="toggle-thumb" />
              </span>
            </button>
            <div className="field-group">
              <div className="field-label-row">
                <span>{tr('保存文件夹', 'Save Folder')}</span>
              </div>
              <input
                className="text-input"
                style={{ fontFamily: 'var(--font-mono)', fontSize: 11 }}
                value={dirInput}
                onChange={(e) => setDirInput(e.target.value)}
                onBlur={() => {
                  const trimmed = dirInput.trim();
                  if (trimmed && trimmed !== settings.localSaveDir) {
                    onUpdateSettings({ localSaveDir: trimmed });
                  }
                }}
                placeholder={tr('如 ~/Higgsfield', 'e.g. ~/Higgsfield')}
              />
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="icon-btn bordered"
                onClick={onPickSaveDir}
              >
                <FolderOpen size={12} /> {tr('选择文件夹', 'Choose Folder')}
              </button>
              <button
                type="button"
                className="icon-btn bordered"
                onClick={() => onOpenFolder()}
              >
                {tr('打开目录', 'Open Folder')}
              </button>
              {dirInput.trim() && dirInput.trim() !== settings.localSaveDir && (
                <button
                  type="button"
                  className="btn-primary"
                  style={{ height: 30, fontSize: 11.5 }}
                  onClick={() => onUpdateSettings({ localSaveDir: dirInput.trim() })}
                >
                  {tr('保存路径', 'Save Path')}
                </button>
              )}
            </div>
            <div className="helper-note">
              {tr(
                '新生成作品会在保留云端官网副本的同时，自动下载原文件到此文件夹；也可在画廊卡片上点「保存」单独下载历史作品。',
                'New outputs keep their cloud copy and auto-download here. You can also click Save on any gallery card.',
              )}
            </div>
            {hiddenCount > 0 && onRestoreHiddenGallery && (
              <button
                type="button"
                className="icon-btn bordered"
                style={{ width: '100%', justifyContent: 'center', marginTop: 4 }}
                onClick={onRestoreHiddenGallery}
              >
                {tr(`恢复已隐藏的 ${hiddenCount} 条画廊记录`, `Restore ${hiddenCount} hidden gallery item(s)`)}
              </button>
            )}
          </section>

          {/* Complete Model Parameters */}
          <section className="drawer-section">
            <div className="drawer-section-title">{tr('完整模型参数', 'Model Parameters')}</div>

            {tab === 'image' && (
              <>
                <div className="field-group">
                  <div className="field-label-row">
                    <span>{tr('场景路由', 'Use Case')}</span>
                  </div>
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
                <div className="field-group">
                  <div className="field-label-row">
                    <span>{tr('变体数', 'Variants')}</span>
                    <span className="field-label-val tabular">{draft.count}</span>
                  </div>
                  <div className="pill-grid">
                    {[1, 2, 3, 4].map((n) => (
                      <button
                        type="button"
                        key={n}
                        className={`seg-pill tabular ${draft.count === n ? 'active' : ''}`}
                        onClick={() => onDraftChange({ count: n })}
                      >
                        {tr(`${n} 张`, `${n}`)}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {tab === 'video' && (
              <div className="field-group">
                <div className="field-label-row">
                  <span>{tr('生成条数', 'Batch Count')}</span>
                  <span className="field-label-val tabular">{draft.count}</span>
                </div>
                <div className="pill-grid">
                  {[1, 2, 3, 4].map((n) => (
                    <button
                      type="button"
                      key={n}
                      className={`seg-pill tabular ${draft.count === n ? 'active' : ''}`}
                      onClick={() => onDraftChange({ count: n })}
                    >
                      {tr(`${n} 条`, `${n}`)}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {model.parameters.map(renderParam)}
            {model.parameters.length === 0 && (
              <div className="helper-note">{tr('该模型暂无额外参数。', 'No extra parameters for this model.')}</div>
            )}
          </section>

          {/* Director / Photography Console */}
          {(tab === 'video' || tab === 'image') && (
            <section className="drawer-section">
              <div className="drawer-section-title">
                {tab === 'video' ? tr('导演控制台', 'Director Console') : tr('摄影与布光词', 'Camera & Lighting')}
              </div>
              {tab === 'video' && (
                <button
                  type="button"
                  className="toggle-row"
                  onClick={() => onDraftChange({ showSafeZone: !draft.showSafeZone })}
                >
                  <span>{tr('9:16 社媒安全区参考线', '9:16 social safe-zone overlay')}</span>
                  <span className={`toggle-track ${draft.showSafeZone ? 'on' : ''}`}>
                    <span className="toggle-thumb" />
                  </span>
                </button>
              )}

              {(tab === 'video' ? (['camera', 'lens', 'lighting', 'style'] as const) : (['lens', 'lighting', 'style'] as const)).map((group) => {
                const label =
                  group === 'camera'
                    ? tr('运镜', 'Camera')
                    : group === 'lens'
                      ? tr('虚拟镜头', 'Lens')
                      : group === 'lighting'
                        ? tr('布光', 'Lighting')
                        : tr('胶片影调', 'Film Style');
                return (
                  <div key={group}>
                    <div className="chip-group-label">{label}</div>
                    <div className="pill-grid">
                      {DIRECTOR_CHIPS.filter((c) => c.group === group).map((c) => (
                        <button
                          type="button"
                          key={c.id}
                          className={`director-chip ${draft.directorTokens.includes(c.token) ? 'active' : ''}`}
                          onClick={() => toggleDirectorToken(c.token)}
                          title={c.token}
                        >
                          {tr(c.label, c.token)}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}

              {draft.directorTokens.length > 0 && (
                <button
                  type="button"
                  className="icon-btn bordered"
                  onClick={() => onDraftChange({ directorTokens: [] })}
                >
                  {tr('清空已选导演词', 'Clear selected chips')}
                </button>
              )}
            </section>
          )}

          {/* Benefit Toggles */}
          <section className="drawer-section">
            <div className="drawer-section-title">{tr('权益与防误扣', 'Benefits & Billing Guard')}</div>
            <button type="button" className="toggle-row" onClick={() => toggleBenefit('useUnlim')}>
              <span>{tr('优先 Unlimited 额度', 'Prefer Unlimited quota')}</span>
              <span className={`toggle-track ${draft.benefits.useUnlim ? 'on' : ''}`}>
                <span className="toggle-thumb" />
              </span>
            </button>
            <button type="button" className="toggle-row" onClick={() => toggleBenefit('useFreeGens')}>
              <span>{tr('使用免费生成次数', 'Use free generations')}</span>
              <span className={`toggle-track ${draft.benefits.useFreeGens ? 'on' : ''}`}>
                <span className="toggle-thumb" />
              </span>
            </button>
            {tab === 'video' && (
              <button type="button" className="toggle-row" onClick={() => toggleBenefit('useFreeUpscale')}>
                <span>{tr('免费 1080p 放大', 'Free 1080p upscale')}</span>
                <span className={`toggle-track ${draft.benefits.useFreeUpscale ? 'on' : ''}`}>
                  <span className="toggle-thumb" />
                </span>
              </button>
            )}
            <div className="helper-note" style={{ display: 'flex', gap: 6, alignItems: 'flex-start' }}>
              {!account.unlimAvailable && <ShieldAlert size={13} color="var(--warning)" style={{ flexShrink: 0, marginTop: 1 }} />}
              <span>
                {account.unlimAvailable
                  ? tr('当前 MCP 账号检测到可用 Unlimited 额度。', 'Unlimited quota detected on your official MCP account.')
                  : tr(
                      '当前 MCP 账号暂未检测到 Unlimited / 免费额度；开启权益后若无资格官方会直接拒绝，不会误扣积分。',
                      'No Unlimited / free quota detected. If enabled without eligibility, the call fails safely without charging credits.',
                    )}
              </span>
            </div>
          </section>

          {/* Save Recipe & JSON */}
          <section className="drawer-section">
            <div className="drawer-section-title">{tr('模板与调试', 'Templates & Debug')}</div>
            <input
              className="text-input"
              value={recipeName}
              onChange={(e) => setRecipeName(e.target.value)}
              placeholder={tr('输入模板名称（如：爆款美食 4K）', 'Template name (e.g. Product Hero 4K)')}
            />
            <input
              className="text-input"
              value={recipeDesc}
              onChange={(e) => setRecipeDesc(e.target.value)}
              placeholder={tr('备注说明（可选）', 'Notes (optional)')}
            />
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn-primary"
                style={{ height: 30, fontSize: 11.5 }}
                disabled={!recipeName.trim()}
                onClick={() => {
                  onSaveRecipe(recipeName.trim(), recipeDesc.trim());
                  setRecipeName('');
                  setRecipeDesc('');
                }}
              >
                <BookmarkPlus size={12} /> {tr('存为模板', 'Save Template')}
              </button>
              <button type="button" className="icon-btn bordered" onClick={() => setShowJson((v) => !v)}>
                {showJson ? tr('隐藏 JSON', 'Hide JSON') : tr('查看 JSON', 'View JSON')}
              </button>
              <button type="button" className="icon-btn bordered" onClick={handleCopyJson}>
                {copied ? <Check size={12} /> : <Copy size={12} />}
                {copied ? t('已复制') : t('复制')}
              </button>
            </div>
            {showJson && (
              <pre className="json-preview">{JSON.stringify(payload, null, 2)}</pre>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
