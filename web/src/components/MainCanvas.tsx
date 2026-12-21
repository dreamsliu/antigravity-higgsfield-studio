import React, { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  Film,
  FolderOpen,
  ImagePlus,
  Maximize2,
  Music,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { DraftTab, GalleryItem, RecipeItem } from '../types';
import { AudioTrackList } from './AudioTrackList';
import officialLogoUrl from '../assets/logo.png';

interface MainCanvasProps {
  tab: DraftTab;
  modelName: string;
  showSafeZone: boolean;
  gallery: GalleryItem[];
  recipes: RecipeItem[];
  onSyncAccount: () => void;
  onApplyRecipe: (recipe: RecipeItem) => void;
  onReuseGalleryItem: (item: GalleryItem) => void;
  onRelayToVideoStartFrame: (item: GalleryItem) => void;
  onAddGalleryAsReference: (item: GalleryItem) => void;
  onDeleteGalleryItem: (id: string) => void;
  onDownloadMedia: (item: GalleryItem) => Promise<void>;
  onOpenFolder: (path?: string, selectFile?: boolean) => void;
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
  showSafeZone,
  gallery,
  recipes,
  onSyncAccount,
  onApplyRecipe,
  onReuseGalleryItem,
  onRelayToVideoStartFrame,
  onAddGalleryAsReference,
  onDeleteGalleryItem,
  onDownloadMedia,
  onOpenFolder,
  onOpenExternal,
}) => {
  const [scope, setScope] = useState<'current' | 'all'>('current');
  const [failedMedia, setFailedMedia] = useState<Record<string, boolean>>({});
  const [downloadingIds, setDownloadingIds] = useState<Record<string, boolean>>({});
  const [lightboxId, setLightboxId] = useState<string | null>(null);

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
        setLightboxId(viewableItems[nextIdx].id);
      } else if (e.key === 'ArrowRight' && viewableItems.length > 1) {
        const nextIdx = (lightboxIndex + 1) % viewableItems.length;
        setLightboxId(viewableItems[nextIdx].id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxItem, lightboxIndex, viewableItems]);

  const starterRecipes = recipes.filter((r) => r.tab === tab).slice(0, 3);
  const fallbackStarters = starterRecipes.length > 0 ? starterRecipes : recipes.slice(0, 3);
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

  const renderMediaContent = (item: GalleryItem) => {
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
          <span>{item.previewUrl ? '预览受限，请点下方打开' : `${item.status || 'completed'} · ${item.id.slice(0, 8)}`}</span>
          {item.previewUrl && (
            <button
              type="button"
              className="mini-action-btn"
              onClick={() => onOpenExternal(item.previewUrl)}
            >
              <ExternalLink size={10} /> 在浏览器查看
            </button>
          )}
        </div>
      );
    }

    if (item.type === 'video') {
      return (
        <video
          src={item.previewUrl}
          controls
          controlsList="nofullscreen"
          muted
          playsInline
          preload="metadata"
          onError={() => markFailed(item.id)}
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
            src={item.previewUrl}
            controls
            preload="metadata"
            style={{ width: '100%', height: 32 }}
            onError={() => markFailed(item.id)}
          />
        </div>
      );
    }

    return (
      <img
        src={item.previewUrl}
        alt={item.model}
        loading="lazy"
        style={{ cursor: 'zoom-in' }}
        onClick={() => setLightboxId(item.id)}
        onError={() => markFailed(item.id)}
      />
    );
  };

  return (
    <main className="canvas-stage">
      <div className="canvas-inner">
        {gallery.length > 0 && (
          <div className="canvas-header">
            <div className="filter-pills">
              <button
                type="button"
                className={`filter-pill ${scope === 'current' ? 'active' : ''}`}
                onClick={() => setScope('current')}
              >
                当前分类
              </button>
              <button
                type="button"
                className={`filter-pill ${scope === 'all' ? 'active' : ''}`}
                onClick={() => setScope('all')}
              >
                全部作品 ({gallery.length})
              </button>
            </div>
            <div style={{ display: 'flex', gap: 4 }}>
              <button
                type="button"
                className="icon-btn"
                onClick={() => onOpenFolder()}
                title="打开本地保存文件夹"
              >
                <FolderOpen size={12} />
                <span>本地目录</span>
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={onSyncAccount}
              >
                <RefreshCw size={12} />
                <span>同步</span>
              </button>
            </div>
          </div>
        )}

        {showSafeZone && items.length === 0 && (
          <div className="safe-zone-preview-stage">
            <div className="safe-zone-phone">
              <div className="safe-zone-phone-safe">
                主视觉安全区<br />避开底部与右侧 UI
              </div>
              <div className="safe-zone-phone-right" />
              <div className="safe-zone-ui-bottom">遮挡区</div>
            </div>
          </div>
        )}

        {items.length > 0 ? (
          items.every((i) => i.type === 'audio') ? (
            <AudioTrackList
              items={items}
              downloadingIds={downloadingIds}
              onReuseItem={onReuseGalleryItem}
              onAddAsReference={onAddGalleryAsReference}
              onDownloadMedia={onDownloadMedia}
              onOpenFolder={onOpenFolder}
              onOpenExternal={onOpenExternal}
              onDeleteItem={onDeleteGalleryItem}
            />
          ) : (
            <div className="gallery-grid">
            {items.map((item) => {
              const canExpand = (item.type === 'image' || item.type === 'video') && item.previewUrl && !failedMedia[item.id];
              return (
                <article className="gallery-card" key={item.id}>
                  <div className="gallery-media">
                    {renderMediaContent(item)}
                    <div className="gallery-overlay-top">
                      <span className="overlay-pill">{item.model}</span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        {item.aspectRatio && <span className="overlay-pill tabular">{item.aspectRatio}</span>}
                        {canExpand && (
                          <button
                            type="button"
                            className="overlay-expand-btn"
                            onClick={() => setLightboxId(item.id)}
                            title="全屏放大预览"
                            aria-label="全屏放大预览"
                          >
                            <Maximize2 size={12} />
                          </button>
                        )}
                      </div>
                    </div>
                    {showSafeZone && (
                      <div className="safe-zone-overlay">
                        <div className="safe-zone-box">
                          <div className="safe-zone-ui-bottom">9:16 遮挡区</div>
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
                        <RefreshCw size={10} /> 复用
                      </button>
                      {item.type === 'image' && (
                        <button type="button" className="mini-action-btn" onClick={() => onRelayToVideoStartFrame(item)}>
                          <Film size={10} /> 首帧
                        </button>
                      )}
                      <button type="button" className="mini-action-btn" onClick={() => onAddGalleryAsReference(item)}>
                        <ImagePlus size={10} /> 参考
                      </button>
                      {item.previewUrl && (
                        item.localPath ? (
                          <button
                            type="button"
                            className="mini-action-btn"
                            style={{ marginLeft: 'auto', color: 'var(--success)' }}
                            onClick={() => onOpenFolder(item.localPath, true)}
                            title={`已保存：${item.localPath}`}
                          >
                            <FolderOpen size={10} /> 已存
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="mini-action-btn"
                            style={{ marginLeft: 'auto' }}
                            disabled={Boolean(downloadingIds[item.id])}
                            onClick={() => triggerDownload(item)}
                            title="下载保存到本地文件夹"
                          >
                            <Download size={10} /> {downloadingIds[item.id] ? '保存中' : '保存'}
                          </button>
                        )
                      )}
                      {item.previewUrl && (
                        <button
                          type="button"
                          className="mini-action-btn"
                          style={{ padding: '0 6px' }}
                          onClick={() => onOpenExternal(item.previewUrl)}
                          title="在浏览器打开"
                        >
                          <ExternalLink size={10} />
                        </button>
                      )}
                      <button
                        type="button"
                        className="mini-action-btn"
                        style={{ padding: '0 6px', marginLeft: item.previewUrl ? 0 : 'auto' }}
                        onClick={() => onDeleteGalleryItem(item.id)}
                        title="从本地列表移除"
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
            <h1 className="empty-hero-title">{meta.title}</h1>
            <p className="empty-hero-sub">
              当前模型：<strong>{modelName}</strong> · {meta.hint}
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
      </div>

      {/* Full-Viewport Cinema Lightbox (works inside sandboxed iframe without allowfullscreen) */}
      {lightboxItem && (
        <div className="lightbox-backdrop" onClick={() => setLightboxId(null)}>
          <div className="lightbox-topbar" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
              <span className="overlay-pill">{lightboxItem.model}</span>
              <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.72)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {lightboxItem.prompt || (lightboxItem.createdAt ? lightboxItem.createdAt.slice(0, 10) : lightboxItem.id.slice(0, 8))}
              </span>
              {viewableItems.length > 1 && (
                <span className="overlay-pill tabular">
                  {lightboxIndex + 1} / {viewableItems.length}
                </span>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
              {lightboxItem.localPath ? (
                <button
                  type="button"
                  className="mini-action-btn"
                  style={{ height: 28, padding: '0 10px', color: '#34d399', background: 'rgba(24,24,28,0.85)', borderColor: 'rgba(52,211,153,0.4)' }}
                  onClick={() => onOpenFolder(lightboxItem.localPath, true)}
                >
                  <FolderOpen size={12} /> 已存 · 打开
                </button>
              ) : (
                <button
                  type="button"
                  className="mini-action-btn"
                  style={{ height: 28, padding: '0 10px', color: '#fafafa', background: 'rgba(24,24,28,0.85)', borderColor: 'rgba(255,255,255,0.2)' }}
                  disabled={Boolean(downloadingIds[lightboxItem.id])}
                  onClick={() => triggerDownload(lightboxItem)}
                >
                  <Download size={12} /> {downloadingIds[lightboxItem.id] ? '保存中...' : '保存本地'}
                </button>
              )}
              <button
                type="button"
                className="mini-action-btn"
                style={{ height: 28, padding: '0 10px', color: '#fafafa', background: 'rgba(24,24,28,0.85)', borderColor: 'rgba(255,255,255,0.2)' }}
                onClick={() => onOpenExternal(lightboxItem.previewUrl)}
              >
                <ExternalLink size={12} /> 浏览器打开
              </button>
              <button
                type="button"
                className="overlay-expand-btn"
                style={{ width: 30, height: 30 }}
                onClick={() => setLightboxId(null)}
                title="退出全屏 (Esc)"
                aria-label="关闭全屏预览"
              >
                <X size={16} />
              </button>
            </div>
          </div>

          <div className="lightbox-stage" onClick={(e) => e.stopPropagation()}>
            {viewableItems.length > 1 && (
              <button
                type="button"
                className="lightbox-nav-btn left"
                onClick={() => setLightboxId(viewableItems[(lightboxIndex - 1 + viewableItems.length) % viewableItems.length].id)}
                title="上一项 (←)"
                aria-label="上一项"
              >
                <ChevronLeft size={22} />
              </button>
            )}

            {lightboxItem.type === 'video' ? (
              <video
                key={lightboxItem.id}
                src={lightboxItem.previewUrl}
                className="lightbox-media"
                controls
                controlsList="nofullscreen"
                autoPlay
                playsInline
              />
            ) : (
              <img
                key={lightboxItem.id}
                src={lightboxItem.previewUrl}
                alt={lightboxItem.model}
                className="lightbox-media"
              />
            )}

            {viewableItems.length > 1 && (
              <button
                type="button"
                className="lightbox-nav-btn right"
                onClick={() => setLightboxId(viewableItems[(lightboxIndex + 1) % viewableItems.length].id)}
                title="下一项 (→)"
                aria-label="下一项"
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
