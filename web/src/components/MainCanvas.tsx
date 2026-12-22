import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Film,
  FolderOpen,
  ImagePlus,
  Loader2,
  Maximize2,
  Music,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { ActiveJob, DraftTab, GalleryItem, ModelSchema, PresetItem, RecipeItem } from '../types';
import { displayModelName } from '../catalog-helpers';
import { AudioTrackList } from './AudioTrackList';
import { useI18n } from '../i18n';
import officialLogoUrl from '../assets/logo.png';

const LazyGalleryVideo: React.FC<{
  src: string;
  posterSrc?: string;
  eager: boolean;
  onError: () => void;
  onExpand?: (resumeAt: number) => void;
}> = ({ src, posterSrc, eager, onError, onExpand }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const { t } = useI18n();
  const [shouldLoad, setShouldLoad] = useState(eager);
  const [inlinePlaying, setInlinePlaying] = useState(false);
  const [posterFailed, setPosterFailed] = useState(!posterSrc);

  useEffect(() => {
    if (posterSrc) setPosterFailed(false);
  }, [posterSrc]);

  useEffect(() => {
    if (eager && !shouldLoad) setShouldLoad(true);
  }, [eager, shouldLoad]);

  useEffect(() => {
    if (shouldLoad || (posterSrc && !posterFailed && !inlinePlaying)) return;
    const el = videoRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setShouldLoad(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setShouldLoad(true);
          observer.disconnect();
        }
      },
      { rootMargin: '320px 0px', threshold: 0.01 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [shouldLoad, posterSrc, posterFailed, inlinePlaying]);

  if (posterSrc && !posterFailed && !inlinePlaying) {
    return (
      <div className="lazy-video-wrap video-poster-wrap">
        <img
          src={posterSrc}
          alt=""
          className="video-poster-img"
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          onClick={() => onExpand?.(0)}
          onError={() => setPosterFailed(true)}
        />
        <div className="video-poster-scrim" />
        <button
          type="button"
          className="video-inline-play-btn"
          title={t('在卡片内播放')}
          aria-label={t('在卡片内播放')}
          onClick={(e) => {
            e.stopPropagation();
            setInlinePlaying(true);
          }}
        >
          <Play size={14} fill="currentColor" />
        </button>
      </div>
    );
  }

  return (
    <div className="lazy-video-wrap">
      <video
        ref={videoRef}
        src={inlinePlaying || shouldLoad ? src : undefined}
        controls
        controlsList="nofullscreen"
        autoPlay={inlinePlaying}
        playsInline
        preload={inlinePlaying || shouldLoad ? 'metadata' : 'none'}
        onMouseEnter={() => {
          if (!shouldLoad) setShouldLoad(true);
        }}
        onError={inlinePlaying || shouldLoad ? onError : undefined}
      />
      {onExpand && (
        <button
          type="button"
          className="video-expand-hitbox"
          title={t('点击视频画面放大查看')}
          aria-label={t('点击视频画面放大查看')}
          onMouseEnter={() => {
            if (!shouldLoad) setShouldLoad(true);
          }}
          onClick={(e) => {
            e.stopPropagation();
            const el = videoRef.current;
            const resumeAt = el?.currentTime || 0;
            if (el && !el.paused) el.pause();
            onExpand(resumeAt);
          }}
        />
      )}
    </div>
  );
};

interface MainCanvasProps {
  tab: DraftTab;
  modelName: string;
  allModels?: ModelSchema[];
  showSafeZone: boolean;
  gallery: GalleryItem[];
  favoriteIds?: string[];
  activeJobs?: ActiveJob[];
  mediaBaseUrl?: string;
  mediaToken?: string;
  recipes: RecipeItem[];
  effectsMode?: boolean;
  presetSource?: 'viral' | 'genjutsu' | 'isekai';
  onPresetSourceChange?: (src: 'viral' | 'genjutsu' | 'isekai') => void;
  presets?: PresetItem[];
  presetsLoading?: boolean;
  selectedPresetId?: string;
  onSearchPresets?: (query: string) => void;
  onSelectPreset?: (preset: PresetItem) => void;
  onToggleFavorite?: (id: string) => void;
  onCancelJob?: (jobId: string) => void;
  onSyncAccount: () => void;
  onOpenOfficialGallery: () => void;
  onApplyRecipe: (recipe: RecipeItem) => void;
  onReuseGalleryItem: (item: GalleryItem) => void;
  onRelayToVideoStartFrame: (item: GalleryItem) => void;
  onAddGalleryAsReference: (item: GalleryItem) => void;
  onDeleteGalleryItem: (id: string) => void;
  onDownloadMedia: (item: GalleryItem) => Promise<void>;
  onOpenFolder: (path?: string, selectFile?: boolean) => void;
  onOpenLocalFile?: (path: string) => void;
  onOpenExternal: (url: string) => void;
}

const MODE_TITLES: Record<DraftTab, { title: string; hint: string }> = {
  image: {
    title: '今天想创作什么画面？',
    hint: '在下方输入提示词，按需切换模型、比例与分辨率。',
  },
  video: {
    title: '开始一段电影级视频',
    hint: '支持文生视频、首尾帧控制与 4–30s 时长调节；运镜布光在「高级」里展开。',
  },
  motion: {
    title: '动作迁移 & 物体替换',
    hint: '点输入框左侧 + 选择本地参考图与驱动视频，生成时自动上传并迁移。',
  },
  audio: {
    title: '配音、音乐与音效',
    hint: '支持多语种 TTS、ElevenLabs 音乐与 Mirelo 环境音效生成。',
  },
  threeD: {
    title: '3D 资产生成',
    hint: '文生或图生 GLB / PBR 3D 模型；生成费用会在官方确认时结算。',
  },
};

export const MainCanvas: React.FC<MainCanvasProps> = ({
  tab,
  modelName,
  allModels = [],
  showSafeZone,
  gallery,
  favoriteIds = [],
  activeJobs = [],
  mediaBaseUrl,
  mediaToken,
  recipes,
  effectsMode = false,
  presetSource = 'viral',
  onPresetSourceChange,
  presets = [],
  presetsLoading = false,
  selectedPresetId,
  onSearchPresets,
  onSelectPreset,
  onToggleFavorite,
  onCancelJob,
  onSyncAccount,
  onOpenOfficialGallery,
  onApplyRecipe,
  onReuseGalleryItem,
  onRelayToVideoStartFrame,
  onAddGalleryAsReference,
  onDeleteGalleryItem,
  onDownloadMedia,
  onOpenFolder,
  onOpenLocalFile,
  onOpenExternal,
}) => {
  const { t } = useI18n();
  const [scope, setScope] = useState<'current' | 'all'>('current');
  const [failedMedia, setFailedMedia] = useState<Record<string, boolean>>({});
  const [localFallback, setLocalFallback] = useState<Record<string, boolean>>({});
  const [downloadingIds, setDownloadingIds] = useState<Record<string, boolean>>({});
  const [lightboxId, setLightboxId] = useState<string | null>(null);
  const [presetQuery, setPresetQuery] = useState('');
  const lightboxResumeTimeRef = useRef<number>(0);

  const openLightbox = (id: string, resumeAt = 0) => {
    lightboxResumeTimeRef.current = Number.isFinite(resumeAt) && resumeAt > 0.15 ? resumeAt : 0;
    setLightboxId(id);
  };

  const resolvePosterSrc = (item: GalleryItem): string => {
    if (mediaBaseUrl && mediaToken && item.type === 'video') {
      return `${mediaBaseUrl}/poster?id=${encodeURIComponent(item.id)}&t=${encodeURIComponent(mediaToken)}`;
    }
    return '';
  };

  const resolveMediaSrc = (item: GalleryItem, forceCache = false): string => {
    if (
      mediaBaseUrl &&
      mediaToken &&
      !localFallback[item.id] &&
      (item.type === 'video' || Boolean(item.localPath))
    ) {
      return `${mediaBaseUrl}/media?id=${encodeURIComponent(item.id)}&t=${encodeURIComponent(mediaToken)}${forceCache ? '&cache=1' : ''}`;
    }
    return item.previewUrl;
  };

  const handleMediaError = (item: GalleryItem) => {
    if (
      mediaBaseUrl &&
      mediaToken &&
      !localFallback[item.id] &&
      (item.type === 'video' || Boolean(item.localPath)) &&
      item.previewUrl
    ) {
      setLocalFallback((prev) => (prev[item.id] ? prev : { ...prev, [item.id]: true }));
      return;
    }
    markFailed(item.id);
  };

  const runningJobs = useMemo(
    () =>
      activeJobs.filter((j) => {
        if (j.status === 'completed' || j.status === 'failed' || j.status === 'cancelled') return false;
        if (tab === 'video' || tab === 'motion') return j.kind === 'video' || j.kind === 'motion';
        if (tab === 'threeD') return j.kind === '3d';
        return j.kind === tab;
      }),
    [activeJobs, tab],
  );

  const items = useMemo(
    () =>
      gallery.filter((item) => {
        if (scope === 'all') return true;
        if (tab === 'image') return item.type === 'image';
        if (tab === 'video' || tab === 'motion') return item.type === 'video';
        if (tab === 'audio') return item.type === 'audio';
        return item.type === '3d';
      }),
    [gallery, scope, tab],
  );

  const viewableItems = useMemo(
    () => items.filter((item) => (item.type === 'image' || item.type === 'video') && item.previewUrl && !failedMedia[item.id]),
    [items, failedMedia],
  );

  const lightboxIndex = lightboxId ? viewableItems.findIndex((i) => i.id === lightboxId) : -1;
  const lightboxItem = lightboxIndex >= 0 ? viewableItems[lightboxIndex] : null;

  useEffect(() => {
    if (!lightboxItem) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setLightboxId(null);
      } else if (e.key === 'ArrowLeft' && viewableItems.length > 1) {
        const nextIdx = (lightboxIndex - 1 + viewableItems.length) % viewableItems.length;
        openLightbox(viewableItems[nextIdx].id, 0);
      } else if (e.key === 'ArrowRight' && viewableItems.length > 1) {
        const nextIdx = (lightboxIndex + 1) % viewableItems.length;
        openLightbox(viewableItems[nextIdx].id, 0);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxItem, lightboxIndex, viewableItems]);

  useEffect(() => {
    if (!lightboxId) return;
    document.querySelectorAll('video, audio').forEach((el) => {
      if (el instanceof HTMLMediaElement && !el.classList.contains('lightbox-media') && !el.paused) {
        el.pause();
      }
    });
  }, [lightboxId]);

  const starterRecipes = recipes.filter((r) => r.tab === tab).slice(0, 3);
  const fallbackStarters =
    starterRecipes.length > 0
      ? starterRecipes
      : tab === 'threeD' || tab === 'motion'
        ? []
        : recipes.slice(0, 3);
  const meta = MODE_TITLES[tab];

  const markFailed = (id: string) => {
    setFailedMedia((prev) => (prev[id] ? prev : { ...prev, [id]: true }));
  };

  const triggerDownload = async (item: GalleryItem) => {
    setDownloadingIds((p) => ({ ...p, [item.id]: true }));
    try {
      await onDownloadMedia(item);
    } finally {
      setDownloadingIds((p) => ({ ...p, [item.id]: false }));
    }
  };

  const renderMediaContent = (item: GalleryItem, idx = 0) => {
    if (!item.previewUrl || failedMedia[item.id]) {
      return (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 8,
            color: 'var(--text-tertiary)',
            fontSize: 11,
            padding: 12,
            textAlign: 'center',
          }}
        >
          <span>{item.previewUrl ? t('预览受限，请点下方打开') : `${item.status || 'completed'} · ${item.id.slice(0, 8)}`}</span>
          {item.previewUrl && (
            <button
              type="button"
              className="mini-action-btn"
              onClick={() => onOpenExternal(item.previewUrl)}
            >
              <ExternalLink size={10} /> {t('在浏览器查看')}
            </button>
          )}
        </div>
      );
    }

    if (item.type === 'video') {
      return (
        <LazyGalleryVideo
          src={resolveMediaSrc(item, false)}
          posterSrc={resolvePosterSrc(item)}
          eager={Boolean(item.localPath) || idx < 6}
          onError={() => handleMediaError(item)}
          onExpand={(resumeAt) => openLightbox(item.id, resumeAt)}
        />
      );
    }

    if (item.type === 'audio') {
      return (
        <div
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
            padding: '12px 14px',
          }}
        >
          <div className="wb-icon" style={{ width: 32, height: 32 }}>
            <Music size={15} />
          </div>
          <audio
            src={resolveMediaSrc(item, false)}
            controls
            preload="metadata"
            style={{ width: '100%', height: 32 }}
            onError={() => handleMediaError(item)}
          />
        </div>
      );
    }

    return (
      <img
        src={resolveMediaSrc(item, false)}
        alt={displayModelName(item.model, allModels)}
        loading="lazy"
        style={{ cursor: 'zoom-in' }}
        onClick={() => openLightbox(item.id)}
        onError={() => handleMediaError(item)}
      />
    );
  };

  return (
    <main className="canvas-stage">
      <div className="canvas-inner">
        {runningJobs.length > 0 && (
          <div className="active-jobs-strip">
            {runningJobs.map((j) => {
              const canSafeCancel = j.status === 'countdown' || j.status === 'queued' || j.status === 'uploading';
              return (
                <div className="active-job-card" key={j.jobId}>
                  <Loader2 size={14} className="spin" color="var(--accent)" />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="active-job-title">{j.label}</div>
                    <div className="active-job-msg">{j.message}</div>
                  </div>
                  <span className="mini-badge lime">{j.status === 'countdown' ? t('待提交') : j.status}</span>
                  {onCancelJob && (
                    <button
                      type="button"
                      className={`job-cancel-btn ${canSafeCancel ? 'safe' : ''}`}
                      onClick={() => onCancelJob(j.jobId)}
                      title={
                        canSafeCancel
                          ? t('尚未提交云端，点击可立即撤销并避免扣费')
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

        {effectsMode ? (
          <div className="effects-browser">
            <div className="canvas-header" style={{ flexWrap: 'wrap', gap: 8 }}>
              <div className="filter-pills">
                {([
                  ['viral', 'Viral 特效'],
                  ['genjutsu', 'Genjutsu 动作'],
                  ['isekai', 'Isekai 换人'],
                ] as const).map(([src, lbl]) => (
                  <button
                    type="button"
                    key={src}
                    className={`filter-pill ${presetSource === src ? 'active' : ''}`}
                    onClick={() => onPresetSourceChange?.(src)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <div style={{ position: 'relative' }}>
                  <Search size={12} style={{ position: 'absolute', left: 9, top: 8, color: 'var(--text-tertiary)' }} />
                  <input
                    className="text-input"
                    style={{ height: 28, paddingLeft: 26, width: 180, fontSize: 12 }}
                    value={presetQuery}
                    onChange={(e) => setPresetQuery(e.target.value)}
                    placeholder={t('搜索特效...')}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') onSearchPresets?.(presetQuery);
                    }}
                  />
                </div>
                <button
                  type="button"
                  className="icon-btn bordered"
                  style={{ height: 28 }}
                  onClick={() => onSearchPresets?.(presetQuery)}
                >
                  <RefreshCw size={12} className={presetsLoading ? 'spin' : ''} />
                  <span>{t('刷新')}</span>
                </button>
              </div>
            </div>

            {presetsLoading && presets.length === 0 ? (
              <div className="empty-hero" style={{ minHeight: 240 }}>
                <Loader2 size={22} className="spin" color="var(--accent)" />
                <div className="empty-hero-sub">{t('正在加载官方特效库...')}</div>
              </div>
            ) : presets.length === 0 ? (
              <div className="empty-hero" style={{ minHeight: 240 }}>
                <div className="empty-hero-title" style={{ fontSize: 16 }}>{t('暂无匹配特效')}</div>
                <div className="empty-hero-sub">{t(`点击右上角「刷新」加载 ${presetSource} 特效列表。`)}</div>
              </div>
            ) : (
              <div className="effects-grid">
                {presets.map((p) => (
                  <button
                    type="button"
                    key={p.id}
                    className={`effect-card ${selectedPresetId === p.id ? 'selected' : ''}`}
                    onClick={() => onSelectPreset?.(p)}
                  >
                    <div className="effect-thumb-wrap">
                      {p.previewUrl ? (
                        /\.(mp4|webm|mov)(\?|$)/i.test(p.previewUrl) ? (
                          <video src={p.previewUrl} muted playsInline preload="metadata" />
                        ) : (
                          <img src={p.previewUrl} alt={p.name} loading="lazy" />
                        )
                      ) : (
                        <Sparkles size={20} color="var(--text-tertiary)" />
                      )}
                    </div>
                    <div className="effect-meta">
                      <div className="effect-name">{p.name}</div>
                      {p.description && <div className="effect-desc">{p.description}</div>}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
        <>
        {gallery.length > 0 && (
          <div className="canvas-header">
            <div className="filter-pills">
              <button
                type="button"
                className={`filter-pill ${scope === 'current' ? 'active' : ''}`}
                onClick={() => setScope('current')}
              >
                {t('当前分类')}
              </button>
              <button
                type="button"
                className={`filter-pill ${scope === 'all' ? 'active' : ''}`}
                onClick={() => setScope('all')}
              >
                {t(`全部作品 (${gallery.length})`)}
              </button>
            </div>
            <div style={{ display: 'flex', gap: 4 }}>
              <button
                type="button"
                className="icon-btn"
                onClick={() => onOpenFolder()}
                title={t('打开本地保存文件夹')}
              >
                <FolderOpen size={12} />
                <span>{t('本地目录')}</span>
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={onOpenOfficialGallery}
              >
                <span>{t('官方画廊')}</span>
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={onSyncAccount}
              >
                <RefreshCw size={12} />
                <span>{t('同步')}</span>
              </button>
            </div>
          </div>
        )}

        {showSafeZone && items.length === 0 && (
          <div className="safe-zone-preview-stage">
            <div className="safe-zone-phone">
              <div className="safe-zone-phone-safe">
                {t('主视觉安全区')}<br />{t('避开底部与右侧 UI')}
              </div>
              <div className="safe-zone-phone-right" />
              <div className="safe-zone-ui-bottom">{t('遮挡区')}</div>
            </div>
          </div>
        )}

        {items.length > 0 ? (
          items.every((i) => i.type === 'audio') ? (
            <AudioTrackList
              items={items}
              favoriteIds={favoriteIds}
              mediaBaseUrl={mediaBaseUrl}
              mediaToken={mediaToken}
              downloadingIds={downloadingIds}
              onToggleFavorite={onToggleFavorite}
              onReuseItem={onReuseGalleryItem}
              onAddAsReference={onAddGalleryAsReference}
              onDownloadMedia={onDownloadMedia}
              onOpenFolder={onOpenFolder}
              onOpenExternal={onOpenExternal}
              onDeleteItem={onDeleteGalleryItem}
            />
          ) : (
            <div className="gallery-grid">
            {items.map((item, idx) => {
              const canExpand = (item.type === 'image' || item.type === 'video') && item.previewUrl && !failedMedia[item.id];
              return (
                <article className="gallery-card" key={item.id}>
                  <div className="gallery-media">
                    {renderMediaContent(item, idx)}
                    <div className="gallery-overlay-top">
                      <span className="overlay-pill">{displayModelName(item.model, allModels)}</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        {item.aspectRatio && <span className="overlay-pill tabular">{item.aspectRatio}</span>}
                        {canExpand && (
                          <button
                            type="button"
                            className="overlay-expand-btn"
                            onClick={() => openLightbox(item.id)}
                            title={t('全屏放大预览')}
                            aria-label={t('全屏放大预览')}
                          >
                            <Maximize2 size={12} />
                          </button>
                        )}
                      </div>
                    </div>
                    {showSafeZone && (
                      <div className="safe-zone-overlay">
                        <div className="safe-zone-box">
                          <div className="safe-zone-ui-bottom">{t('9:16 遮挡区')}</div>
                        </div>
                      </div>
                    )}
                  </div>
                  <div className="gallery-footer">
                    <div className="gallery-prompt tabular">
                      {item.prompt || (item.createdAt ? item.createdAt.slice(0, 10) : item.id.slice(0, 8))}
                    </div>
                    <div className="gallery-actions">
                      <button type="button" className="mini-action-btn" onClick={() => onReuseGalleryItem(item)}>
                        <RefreshCw size={10} /> {t('复用')}
                      </button>
                      {item.type === 'image' && (
                        <button type="button" className="mini-action-btn" onClick={() => onRelayToVideoStartFrame(item)}>
                          <Film size={10} /> {t('首帧')}
                        </button>
                      )}
                      <button type="button" className="mini-action-btn" onClick={() => onAddGalleryAsReference(item)}>
                        <ImagePlus size={10} /> {t('参考')}
                      </button>
                      {item.previewUrl && (
                        item.localPath ? (
                          <>
                            {item.type === 'video' && onOpenLocalFile && (
                              <button
                                type="button"
                                className="mini-action-btn"
                                style={{ marginLeft: 'auto', color: 'var(--accent-text)' }}
                                onClick={() => onOpenLocalFile(item.localPath!)}
                                title={t(`用系统播放器秒播本地原片：${item.localPath}`)}
                              >
                                <Film size={10} /> {t('本地播放')}
                              </button>
                            )}
                            <button
                              type="button"
                              className="mini-action-btn"
                              style={{ marginLeft: item.type === 'video' && onOpenLocalFile ? 0 : 'auto', color: 'var(--success)' }}
                              onClick={() => onOpenFolder(item.localPath, true)}
                              title={t(`已保存：${item.localPath}`)}
                            >
                              <FolderOpen size={10} /> {t('已存')}
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className="mini-action-btn"
                            style={{ marginLeft: 'auto' }}
                            disabled={Boolean(downloadingIds[item.id])}
                            onClick={() => triggerDownload(item)}
                            title={t('下载保存到本地文件夹')}
                          >
                            <Download size={10} /> {downloadingIds[item.id] ? '保存中' : t('保存')}
                          </button>
                        )
                      )}
                      {item.previewUrl && (
                        <button
                          type="button"
                          className="mini-action-btn"
                          style={{ padding: '0 6px' }}
                          onClick={() => onOpenExternal(item.previewUrl)}
                          title={t('在浏览器打开')}
                        >
                          <ExternalLink size={10} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="mini-action-btn"
                        style={{ padding: '0 6px', marginLeft: item.previewUrl ? 0 : 'auto' }}
                        onClick={() => onDeleteGalleryItem(item.id)}
                        title={t('从插件画廊移除并永久隐藏（不影响官网与本地文件）')}
                      >
                        <Trash2 size={10} />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
            </div>
          )
        ) : (
          <div className="empty-hero">
            <img src={officialLogoUrl} alt="Higgsfield" className="empty-hero-logo" />
            <h1 className="empty-hero-title">{t(meta.title)}</h1>
            <p className="empty-hero-sub">
              {t('当前模型：')}<strong>{modelName}</strong> · {t(meta.hint)}
            </p>
            {fallbackStarters.length > 0 && (
              <div className="starter-row">
                {fallbackStarters.map((r) => (
                  <button
                    type="button"
                    key={r.id}
                    className="starter-chip"
                    onClick={() => onApplyRecipe(r)}
                  >
                    <Sparkles size={12} color="var(--accent)" />
                    <span>{r.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        </>
        )}
      </div>

      {/* Full-Viewport Cinema Lightbox (works inside sandboxed iframe without allowfullscreen) */}
      {lightboxItem && (
        <div className="lightbox-backdrop" onClick={() => setLightboxId(null)}>
          <div className="lightbox-topbar">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }} onClick={(e) => e.stopPropagation()}>
              <span className="overlay-pill">{displayModelName(lightboxItem.model, allModels)}</span>
              <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.72)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {lightboxItem.prompt || (lightboxItem.createdAt ? lightboxItem.createdAt.slice(0, 10) : lightboxItem.id.slice(0, 8))}
              </span>
              {viewableItems.length > 1 && (
                <span className="overlay-pill tabular">
                  {lightboxIndex + 1} / {viewableItems.length}
                </span>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
              {lightboxItem.localPath ? (
                <button
                  type="button"
                  className="mini-action-btn"
                  style={{ height: 28, padding: '0 10px', color: '#34d399', background: 'rgba(24,24,28,0.85)', borderColor: 'rgba(52,211,153,0.4)' }}
                  onClick={() => onOpenFolder(lightboxItem.localPath, true)}
                >
                  <FolderOpen size={12} /> {t('已存 · 打开')}
                </button>
              ) : (
                <button
                  type="button"
                  className="mini-action-btn"
                  style={{ height: 28, padding: '0 10px', color: '#fafafa', background: 'rgba(24,24,28,0.85)', borderColor: 'rgba(255,255,255,0.2)' }}
                  disabled={Boolean(downloadingIds[lightboxItem.id])}
                  onClick={() => triggerDownload(lightboxItem)}
                >
                  <Download size={12} /> {downloadingIds[lightboxItem.id] ? '保存中...' : t('保存本地')}
                </button>
              )}
              {lightboxItem.localPath && lightboxItem.type === 'video' && onOpenLocalFile && (
                <button
                  type="button"
                  className="mini-action-btn"
                  style={{ height: 28, padding: '0 10px', color: '#09090b', background: '#d1fe17', borderColor: '#d1fe17', fontWeight: 600 }}
                  onClick={() => onOpenLocalFile(lightboxItem.localPath!)}
                >
                  <Film size={12} /> {t('系统播放器秒播')}
                </button>
              )}
              <button
                type="button"
                className="mini-action-btn"
                style={{ height: 28, padding: '0 10px', color: '#fafafa', background: 'rgba(24,24,28,0.85)', borderColor: 'rgba(255,255,255,0.2)' }}
                onClick={() => onOpenExternal(lightboxItem.previewUrl)}
              >
                <ExternalLink size={12} /> {t('浏览器打开')}
              </button>
              <button
                type="button"
                className="overlay-expand-btn"
                style={{ width: 30, height: 30 }}
                onClick={() => setLightboxId(null)}
                title={t('退出全屏 (Esc)')}
                aria-label={t('关闭全屏预览')}
              >
                <X size={16} />
              </button>
            </div>
          </div>

          <div className="lightbox-stage">
            {viewableItems.length > 1 && (
              <button
                type="button"
                className="lightbox-nav-btn left"
                onClick={(e) => {
                  e.stopPropagation();
                  openLightbox(viewableItems[(lightboxIndex - 1 + viewableItems.length) % viewableItems.length].id, 0);
                }}
                title={t('上一项 (←)')}
                aria-label={t('上一项')}
              >
                <ChevronLeft size={22} />
              </button>
            )}

            {lightboxItem.type === 'video' ? (
              <video
                key={lightboxItem.id}
                src={resolveMediaSrc(lightboxItem, true)}
                className="lightbox-media"
                controls
                controlsList="nofullscreen"
                autoPlay
                preload="auto"
                playsInline
                onClick={(e) => e.stopPropagation()}
                onLoadedMetadata={(e) => {
                  const t = lightboxResumeTimeRef.current;
                  if (t > 0.15 && Number.isFinite(e.currentTarget.duration) && t < e.currentTarget.duration - 0.3) {
                    e.currentTarget.currentTime = t;
                  }
                  lightboxResumeTimeRef.current = 0;
                }}
                onError={() => handleMediaError(lightboxItem)}
              />
            ) : (
              <img
                key={lightboxItem.id}
                src={resolveMediaSrc(lightboxItem, false)}
                alt={displayModelName(lightboxItem.model, allModels)}
                className="lightbox-media"
                onClick={(e) => e.stopPropagation()}
                onError={() => handleMediaError(lightboxItem)}
              />
            )}

            {viewableItems.length > 1 && (
              <button
                type="button"
                className="lightbox-nav-btn right"
                onClick={(e) => {
                  e.stopPropagation();
                  openLightbox(viewableItems[(lightboxIndex + 1) % viewableItems.length].id, 0);
                }}
                title={t('下一项 (→)')}
                aria-label={t('下一项')}
              >
                <ChevronRight size={22} />
              </button>
            )}
          </div>
        </div>
      )}
    </main>
  );
};
