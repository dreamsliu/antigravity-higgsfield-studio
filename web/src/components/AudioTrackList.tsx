import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AudioLines,
  Copy,
  Download,
  ExternalLink,
  Film,
  FolderOpen,
  Heart,
  ImagePlus,
  MoreHorizontal,
  Pause,
  Play,
  Trash2,
} from 'lucide-react';
import type { GalleryItem } from '../types';
import { useI18n } from '../i18n';

interface AudioTrackListProps {
  items: GalleryItem[];
  favoriteIds?: string[];
  mediaBaseUrl?: string;
  mediaToken?: string;
  downloadingIds: Record<string, boolean>;
  onToggleFavorite?: (id: string) => void;
  onReuseItem: (item: GalleryItem) => void;
  onAddAsReference: (item: GalleryItem) => void;
  onSendToVideoRef?: (item: GalleryItem) => void;
  onDownloadMedia: (item: GalleryItem) => Promise<void>;
  onOpenFolder: (path?: string, selectFile?: boolean) => void;
  onOpenExternal: (url: string) => void;
  onDeleteItem: (id: string) => void;
}

function formatDateHeading(iso: string): string {
  if (!iso) return '未知日期';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10) || '未知日期';
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}
function formatModelName(id: string): string {
  const MODEL_LABELS: Record<string, string> = {
    seed_audio: 'Seed Audio 1.0',
    seed_audio_1_5: 'Seed Audio 1.5',
    qwen_audio_tts: 'Qwen Audio 3.0 TTS',
    elevenlabs_v4: 'ElevenLabs v4',
    elevenlabs_v4_turbo: 'ElevenLabs v4 Turbo',
    elevenlabs_music_v2_5: 'ElevenLabs Music v2.5',
    elevenlabs_music_v2: 'ElevenLabs Music v2',
    mirelo_text_to_audio: 'Mirelo SFX',
    text2speech_v2: 'Text to Speech V2',
    epidemic_sound: 'Epidemic Sound',
  };
  if (MODEL_LABELS[id]) return MODEL_LABELS[id];
  return id
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function buildWaveformBars(seedStr: string, count = 84): number[] {
  let hash = 2166136261;
  for (let i = 0; i < seedStr.length; i++) {
    hash ^= seedStr.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const nextRand = () => {
    hash = Math.imul(hash ^ (hash >>> 15), 2246822507);
    hash = Math.imul(hash ^ (hash >>> 13), 3266489909);
    hash ^= hash >>> 16;
    return ((hash >>> 0) % 1000) / 1000;
  };
  // Create 3-5 natural speech phrase peaks with soft quiet pauses
  const phraseCount = 3 + Math.floor(nextRand() * 3);
  const centers: Array<{ pos: number; width: number; amp: number }> = [];
  for (let p = 0; p < phraseCount; p++) {
    centers.push({
      pos: 0.14 + (p / Math.max(1, phraseCount - 1)) * 0.72 + (nextRand() - 0.5) * 0.08,
      width: 0.055 + nextRand() * 0.08,
      amp: 0.55 + nextRand() * 0.45,
    });
  }
  const bars: number[] = [];
  for (let i = 0; i < count; i++) {
    const t = i / (count - 1);
    let env = 0.08;
    for (const c of centers) {
      const dist = (t - c.pos) / c.width;
      env = Math.max(env, c.amp * Math.exp(-dist * dist * 1.8));
    }
    const jitter = 0.52 + nextRand() * 0.62;
    const h = Math.max(0.1, Math.min(1, env * jitter));
    bars.push(Number(h.toFixed(3)));
  }
  return bars;
}

export const AudioTrackList: React.FC<AudioTrackListProps> = ({
  items,
  favoriteIds = [],
  mediaBaseUrl,
  mediaToken,
  downloadingIds,
  onToggleFavorite,
  onReuseItem,
  onAddAsReference,
  onSendToVideoRef,
  onDownloadMedia,
  onOpenFolder,
  onOpenExternal,
  onDeleteItem,
}) => {
  const { t: trText } = useI18n();
  const audioRefs = useRef<Record<string, HTMLAudioElement | null>>({});
  const menuContainerRef = useRef<HTMLDivElement | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [times, setTimes] = useState<Record<string, { current: number; duration: number }>>({});
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [audioFallback, setAudioFallback] = useState<Record<string, boolean>>({});

  const resolveAudioSrc = (item: GalleryItem) => {
    if (mediaBaseUrl && mediaToken && item.localPath && !audioFallback[item.id]) {
      return `${mediaBaseUrl}/media?id=${encodeURIComponent(item.id)}&t=${encodeURIComponent(mediaToken)}`;
    }
    return item.previewUrl;
  };

  useEffect(() => {
    if (!openMenuId) return;
    const onDown = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setOpenMenuId(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenMenuId(null);
    };
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [openMenuId]);

  const grouped = useMemo(() => {
    const map = new Map<string, GalleryItem[]>();
    for (const item of items) {
      const key = formatDateHeading(item.createdAt);
      const list = map.get(key) || [];
      list.push(item);
      map.set(key, list);
    }
    return Array.from(map.entries());
  }, [items]);

  const waveMap = useMemo(() => {
    const rec: Record<string, number[]> = {};
    for (const item of items) {
      rec[item.id] = buildWaveformBars(item.id, 84);
    }
    return rec;
  }, [items]);

  const togglePlay = (id: string) => {
    const el = audioRefs.current[id];
    if (!el) return;
    if (playingId === id && !el.paused) {
      el.pause();
      setPlayingId(null);
      return;
    }
    // Pause any other currently playing track
    if (playingId && playingId !== id) {
      const prev = audioRefs.current[playingId];
      if (prev) prev.pause();
    }
    if (el.ended) el.currentTime = 0;
    el.play().then(() => setPlayingId(id)).catch(() => {});
  };

  const handleSeek = (id: string, e: React.MouseEvent<HTMLDivElement>) => {
    const el = audioRefs.current[id];
    if (!el) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : times[id]?.duration || 0;
    if (dur > 0) {
      el.currentTime = ratio * dur;
      setTimes((prev) => ({ ...prev, [id]: { current: ratio * dur, duration: dur } }));
    }
    if (el.paused) {
      if (playingId && playingId !== id) {
        const prev = audioRefs.current[playingId];
        if (prev) prev.pause();
      }
      el.play().then(() => setPlayingId(id)).catch(() => {});
    }
  };

  return (
    <div className="audio-list-root" ref={menuContainerRef}>
      {grouped.map(([dateLabel, tracks]) => (
        <section className="audio-date-group" key={dateLabel}>
          <h3 className="audio-date-heading">{dateLabel}</h3>
          <div className="audio-rows">
            {tracks.map((item) => {
              const isPlaying = playingId === item.id;
              const t = times[item.id] || { current: 0, duration: 0 };
              const progress = t.duration > 0 ? Math.min(1, t.current / t.duration) : 0;
              const bars = waveMap[item.id] || [];
              const modelName = formatModelName(item.model);
              const subtitle = item.prompt?.trim()
                ? t.duration > 0
                  ? `${formatClock(t.duration)} · ${item.prompt.trim()}`
                  : item.prompt.trim()
                : `${t.duration > 0 ? formatClock(t.duration) : '--:--'} · 音频作品`;

              return (
                <article className={`audio-row ${isPlaying ? 'playing' : ''}`} key={item.id}>
                  <audio
                    ref={(node) => {
                      audioRefs.current[item.id] = node;
                    }}
                    src={resolveAudioSrc(item)}
                    preload="metadata"
                    onError={() => {
                      if (mediaBaseUrl && mediaToken && item.localPath && !audioFallback[item.id]) {
                        setAudioFallback((prev) => ({ ...prev, [item.id]: true }));
                      }
                    }}
                    onLoadedMetadata={(e) => {
                      const d = e.currentTarget.duration;
                      if (Number.isFinite(d)) {
                        setTimes((prev) => ({
                          ...prev,
                          [item.id]: { current: prev[item.id]?.current || 0, duration: d },
                        }));
                      }
                    }}
                    onTimeUpdate={(e) => {
                      const cur = e.currentTarget.currentTime;
                      const d = Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : t.duration;
                      setTimes((prev) => ({
                        ...prev,
                        [item.id]: { current: cur, duration: d },
                      }));
                    }}
                    onPause={() => {
                      setPlayingId((cur) => (cur === item.id ? null : cur));
                    }}
                    onEnded={() => {
                      setPlayingId((cur) => (cur === item.id ? null : cur));
                      const el = audioRefs.current[item.id];
                      if (el) el.currentTime = 0;
                      setTimes((prev) => ({
                        ...prev,
                        [item.id]: { current: 0, duration: prev[item.id]?.duration || 0 },
                      }));
                    }}
                  />

                  {/* Left Play Button */}
                  <button
                    type="button"
                    className={`audio-play-box ${isPlaying ? 'playing' : ''}`}
                    onClick={() => togglePlay(item.id)}
                    disabled={!item.previewUrl}
                    title={isPlaying ? '暂停' : '播放'}
                    aria-label={isPlaying ? '暂停' : '播放'}
                  >
                    {isPlaying ? (
                      <Pause size={16} />
                    ) : (
                      <>
                        <span className="audio-idle-glyph">
                          <AudioLines size={16} />
                        </span>
                        <span className="audio-hover-glyph">
                          <Play size={16} fill="currentColor" />
                        </span>
                      </>
                    )}
                  </button>

                  {/* Title & Subtitle */}
                  <div className="audio-meta">
                    <div className="audio-title">{modelName}</div>
                    <div className="audio-subtitle" title={item.prompt || item.id}>
                      {subtitle}
                    </div>
                  </div>

                  {/* Center Interactive Waveform */}
                  <div
                    className="audio-wave-wrap"
                    role="slider"
                    aria-label={trText('播放进度')}
                    aria-valuemin={0}
                    aria-valuemax={Math.round(t.duration || 0)}
                    aria-valuenow={Math.round(t.current || 0)}
                    tabIndex={0}
                    onClick={(e) => handleSeek(item.id, e)}
                    title={trText('点击任意位置跳转播放')}
                  >
                    <div className="audio-wave-bars">
                      {bars.map((amp, idx) => {
                        const barRatio = idx / Math.max(1, bars.length - 1);
                        const played = progress > 0 && barRatio <= progress;
                        return (
                          <span
                            key={idx}
                            className={`audio-wave-bar ${played ? 'played' : ''}`}
                            style={{ height: `${Math.round(amp * 34)}px` }}
                          />
                        );
                      })}
                    </div>
                  </div>

                  {/* Right Cluster */}
                  <div className="audio-right-cluster">
                    <span className="audio-time tabular">
                      {formatClock(t.current)} / {t.duration > 0 ? formatClock(t.duration) : '0:00'}
                    </span>
                    <span className="audio-model-tag">
                      <AudioLines size={13} />
                      <span>{modelName}</span>
                    </span>

                    <div className="audio-icon-actions">
                      {onToggleFavorite && (
                        <button
                          type="button"
                          className={`audio-icon-btn ${favoriteIds.includes(item.id) ? 'favorited' : ''}`}
                          onClick={() => onToggleFavorite(item.id)}
                          title={favoriteIds.includes(item.id) ? trText('取消收藏') : trText('收藏音频')}
                          aria-label={favoriteIds.includes(item.id) ? trText('取消收藏') : trText('收藏音频')}
                        >
                          <Heart size={14} fill={favoriteIds.includes(item.id) ? 'currentColor' : 'none'} />
                        </button>
                      )}

                      <button
                        type="button"
                        className="audio-icon-btn"
                        onClick={() => onReuseItem(item)}
                        title={trText('复用参数')}
                        aria-label={trText('复用参数')}
                      >
                        <Copy size={14} />
                      </button>

                      {item.previewUrl &&
                        (item.localPath ? (
                          <button
                            type="button"
                            className="audio-icon-btn saved"
                            onClick={() => onOpenFolder(item.localPath, true)}
                            title={trText(`已保存：${item.localPath}（点击打开目录）`)}
                            aria-label={trText('打开已保存文件')}
                          >
                            <FolderOpen size={14} />
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="audio-icon-btn"
                            disabled={Boolean(downloadingIds[item.id])}
                            onClick={() => onDownloadMedia(item)}
                            title={trText('下载保存到本地')}
                            aria-label={trText('下载保存到本地')}
                          >
                            <Download size={14} />
                          </button>
                        ))}

                      <div className="popover-anchor">
                        <button
                          type="button"
                          className="audio-icon-btn"
                          onClick={() => setOpenMenuId((cur) => (cur === item.id ? null : item.id))}
                          title={trText('更多操作')}
                          aria-label={trText('更多操作')}
                        >
                          <MoreHorizontal size={15} />
                        </button>
                        {openMenuId === item.id && (
                          <div className="audio-more-menu">
                            {onSendToVideoRef && (
                              <button
                                type="button"
                                className="audio-menu-item"
                                onClick={() => {
                                  onSendToVideoRef(item);
                                  setOpenMenuId(null);
                                }}
                              >
                                <Film size={13} /> {trText('送入视频参考')}
                              </button>
                            )}
                            <button
                              type="button"
                              className="audio-menu-item"
                              onClick={() => {
                                onAddAsReference(item);
                                setOpenMenuId(null);
                              }}
                            >
                              <ImagePlus size={13} /> {trText('加入参考槽位')}
                            </button>
                            {item.previewUrl && (
                              <button
                                type="button"
                                className="audio-menu-item"
                                onClick={() => {
                                  onOpenExternal(item.previewUrl);
                                  setOpenMenuId(null);
                                }}
                              >
                                <ExternalLink size={13} /> {trText('在浏览器打开')}
                              </button>
                            )}
                            <button
                              type="button"
                              className="audio-menu-item danger"
                              onClick={() => {
                                onDeleteItem(item.id);
                                setOpenMenuId(null);
                              }}
                            >
                              <Trash2 size={13} /> {trText('移除并隐藏')}
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
};
