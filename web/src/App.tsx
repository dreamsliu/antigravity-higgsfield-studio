import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App as McpApp, applyHostFonts, applyHostStyleVariables } from '@modelcontextprotocol/ext-apps';
import {
  AudioLines,
  Bookmark,
  Box,
  Film,
  Image as ImageIcon,
  Languages,
  Monitor,
  Moon,
  Move,
  RefreshCw,
  Sun,
  Wrench,
  Zap,
} from 'lucide-react';
import type {
  ActiveJob,
  DraftTab,
  GalleryItem,
  LanguageMode,
  PresetItem,
  QuoteCacheEntry,
  RecipeItem,
  SfxSearchItem,
  StudioSettings,
  StudioState,
  StudioTab,
  TabDraft,
  ThemeMode,
  VoiceItem,
} from './types';
import { I18nProvider, resolveLang, translateText } from './i18n';
import {
  buildEstimateParams,
  buildPricingKey,
  buildRequestPayload,
  displayModelName,
  formatCreditNumber,
  formatTimeAgo,
  hashParams,
  resolveModel,
} from './catalog-helpers';
import { MainCanvas } from './components/MainCanvas';
import { ComposerDock } from './components/ComposerDock';
import { VideoComposerDock, type VideoModeTab } from './components/VideoComposerDock';
import { AudioStudio } from './components/AudioStudio';
import { AdvancedDrawer } from './components/AdvancedDrawer';
import { RecipesModal } from './components/RecipesModal';
import { WorkbenchesTab } from './components/WorkbenchesTab';
import officialLogoUrl from './assets/logo.png';

const TABS: Array<{ id: StudioTab; label: string; icon: React.ComponentType<{ size?: number }> }> = [
  { id: 'image', label: '图像', icon: ImageIcon },
  { id: 'video', label: '视频', icon: Film },
  { id: 'motion', label: '动作', icon: Move },
  { id: 'audio', label: '音频', icon: AudioLines },
  { id: 'threeD', label: '3D', icon: Box },
  { id: 'workbenches', label: '工作台', icon: Wrench },
];

export const App: React.FC = () => {
  const appRef = useRef<McpApp | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const pendingSaveRef = useRef<{ activeTab?: StudioTab; themeMode?: ThemeMode; language?: LanguageMode; tab?: DraftTab; draft?: Partial<TabDraft>; drafts?: Partial<Record<DraftTab, Partial<TabDraft>>> }>({});
  const toastTimerRef = useRef<number | null>(null);
  const quoteTimerRef = useRef<number | null>(null);
  const seenFinishedJobsRef = useRef<Set<string>>(new Set());
  const autoSyncedRef = useRef(false);
  const hostThemeRef = useRef<'dark' | 'light'>('dark');
  const hostThemeExplicitRef = useRef(false);
  const themeModeRef = useRef<ThemeMode>('auto');

  const [state, setState] = useState<StudioState | null>(null);
  const [canMessage, setCanMessage] = useState(false);
  const [toast, setToast] = useState<{ level: 'info' | 'success' | 'warning' | 'error'; text: string } | null>(null);
  const [needsAuthBanner, setNeedsAuthBanner] = useState(false);
  const [connecting, setConnecting] = useState(true);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [recipesOpen, setRecipesOpen] = useState(false);
  const [estimatingKey, setEstimatingKey] = useState<string | null>(null);
  const [unquotableMap, setUnquotableMap] = useState<Record<string, { label: string; reason: string }>>({});
  const [submitting, setSubmitting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [prewarmingQuotes, setPrewarmingQuotes] = useState(false);

  const languageMode: LanguageMode = state?.ui?.language || 'auto';
  const lang = resolveLang(languageMode);
  const tr = useCallback((zh: string, en: string) => (lang === 'en' ? en : zh), [lang]);
  const t = useCallback((text: string) => translateText(text, lang), [lang]);

  useEffect(() => {
    document.documentElement.lang = lang === 'en' ? 'en' : 'zh-CN';
  }, [lang]);

  // Video sub-tab & effects browser state
  const [videoSubTab, setVideoSubTab] = useState<VideoModeTab>('create');
  const [presetSource, setPresetSource] = useState<'viral' | 'genjutsu' | 'isekai'>('viral');
  const [presets, setPresets] = useState<PresetItem[]>([]);
  const [presetsLoading, setPresetsLoading] = useState(false);
  const [selectedPreset, setSelectedPreset] = useState<PresetItem | null>(null);
  const [presetInputs, setPresetInputs] = useState<Record<string, string[]>>({});

  const showToast = useCallback((level: 'info' | 'success' | 'warning' | 'error', text: string) => {
    setToast({ level, text });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4600);
  }, []);

  const applyTheme = useCallback((mode: ThemeMode) => {
    const normalized: ThemeMode =
      mode === 'studio_light' || mode === 'studio_dark' || mode === 'auto' ? mode : 'auto';
    themeModeRef.current = normalized;
    const effective: 'studio_dark' | 'studio_light' =
      normalized === 'auto'
        ? hostThemeRef.current === 'light'
          ? 'studio_light'
          : 'studio_dark'
        : normalized;
    document.documentElement.setAttribute('data-theme', effective);
    document.documentElement.setAttribute('data-theme-source', normalized === 'auto' ? 'host' : 'manual');
    document.documentElement.style.colorScheme = effective === 'studio_light' ? 'light' : 'dark';
  }, []);

  const hydrateState = useCallback(
    (sc: StudioState | undefined, preserveUi = false) => {
      if (!sc || !sc.catalog || !sc.ui) return;
      setState((prev) => {
        if (preserveUi && prev) {
          return {
            ...prev,
            account: sc.account ?? prev.account,
            catalog: sc.catalog ?? prev.catalog,
            settings: sc.settings ?? prev.settings,
            quote: sc.quote ?? prev.quote,
            quoteCache: sc.quoteCache ? { ...(prev.quoteCache || {}), ...sc.quoteCache } : prev.quoteCache,
            voices: sc.voices ?? prev.voices,
            favoriteIds: sc.favoriteIds ?? prev.favoriteIds,
            hiddenIds: sc.hiddenIds ?? prev.hiddenIds,
            activeJobs: sc.activeJobs ?? prev.activeJobs,
            gallery: sc.gallery ?? prev.gallery,
            recipes: sc.recipes ?? prev.recipes,
            statusBanner: sc.statusBanner ?? prev.statusBanner,
            mediaBaseUrl: sc.mediaBaseUrl || prev.mediaBaseUrl,
            mediaToken: sc.mediaToken || prev.mediaToken,
          };
        }
        return {
          ...sc,
          mediaBaseUrl: sc.mediaBaseUrl || prev?.mediaBaseUrl,
          mediaToken: sc.mediaToken || prev?.mediaToken,
        };
      });
      if (!preserveUi) {
        applyTheme(sc.ui.themeMode);
      }
      // Surface newly completed, failed, or cancelled background jobs as transient toasts
      const jobs = sc.activeJobs || [];
      for (const j of jobs) {
        if ((j.status === 'completed' || j.status === 'failed' || j.status === 'cancelled') && !seenFinishedJobsRef.current.has(j.jobId)) {
          seenFinishedJobsRef.current.add(j.jobId);
          showToast(
            j.status === 'completed' ? 'success' : j.status === 'cancelled' ? 'info' : 'error',
            j.message || j.label,
          );
        }
      }
    },
    [applyTheme, showToast],
  );

  useEffect(() => {
    let disposed = false;
    let initialStateHydrated = false;
    const mcpApp = new McpApp({ name: 'Higgsfield Studio', version: '1.0.0' }, {});
    appRef.current = mcpApp;

    mcpApp.ontoolinput = () => {};

    mcpApp.ontoolresult = (result) => {
      const sc = result?.structuredContent as unknown as StudioState | undefined;
      if (disposed || !sc || !sc.catalog || !sc.ui) return;
      for (const j of sc.activeJobs || []) {
        if (j.status === 'completed' || j.status === 'failed' || j.status === 'cancelled') {
          seenFinishedJobsRef.current.add(j.jobId);
        }
      }
      // Wait for app_get_state (which carries mediaBaseUrl + mediaToken) on initial mount
      // so gallery <video> elements render ONCE with their final local-proxy URLs instead
      // of flipping src between CloudFront and 127.0.0.1 mid-load.
      if (!initialStateHydrated && !sc.mediaBaseUrl) return;
      setState((prev) => ({
        ...sc,
        mediaBaseUrl: sc.mediaBaseUrl || prev?.mediaBaseUrl,
        mediaToken: sc.mediaToken || prev?.mediaToken,
      }));
      applyTheme(sc.ui.themeMode);
      setConnecting(false);
    };

    const syncHostContext = (ctx: ReturnType<McpApp['getHostContext']>) => {
      if (!ctx) return;
      if (ctx.theme === 'light' || ctx.theme === 'dark') {
        hostThemeRef.current = ctx.theme;
        hostThemeExplicitRef.current = true;
      }
      if (ctx.styles?.variables) {
        applyHostStyleVariables(ctx.styles.variables);
      }
      if (ctx.styles?.css?.fonts) {
        applyHostFonts(ctx.styles.css.fonts);
      }
      if (themeModeRef.current === 'auto') {
        applyTheme('auto');
      }
    };

    const mediaQuery = window.matchMedia?.('(prefers-color-scheme: light)');
    if (mediaQuery && !hostThemeExplicitRef.current) {
      hostThemeRef.current = mediaQuery.matches ? 'light' : 'dark';
    }
    const handleOsThemeChange = (e: MediaQueryListEvent) => {
      if (hostThemeExplicitRef.current) return;
      hostThemeRef.current = e.matches ? 'light' : 'dark';
      if (themeModeRef.current === 'auto') {
        applyTheme('auto');
      }
    };
    mediaQuery?.addEventListener?.('change', handleOsThemeChange);

    mcpApp.onhostcontextchanged = (ctx) => {
      if (!disposed) syncHostContext(ctx);
    };

    (async () => {
      try {
        await mcpApp.connect();
        if (disposed) return;
        const caps = mcpApp.getHostCapabilities();
        setCanMessage(Boolean(caps?.message));
        syncHostContext(mcpApp.getHostContext());
        applyTheme(themeModeRef.current);

        const res = await mcpApp.callServerTool({ name: 'app_get_state', arguments: {} });
        const sc = res?.structuredContent as unknown as (StudioState & { prewarmingQuotes?: boolean }) | undefined;
        if (!disposed && sc && sc.catalog && sc.ui) {
          initialStateHydrated = true;
          setPrewarmingQuotes(Boolean(sc.prewarmingQuotes));
          for (const j of sc.activeJobs || []) {
            if (j.status === 'completed' || j.status === 'failed' || j.status === 'cancelled') {
              seenFinishedJobsRef.current.add(j.jobId);
            }
          }
          setState((prev) => ({
            ...sc,
            mediaBaseUrl: sc.mediaBaseUrl || prev?.mediaBaseUrl,
            mediaToken: sc.mediaToken || prev?.mediaToken,
          }));
          applyTheme(sc.ui.themeMode);
        }
      } catch (err) {
        if (!disposed) {
          showToast('error', `连接本地服务失败：${String(err)}`);
        }
      } finally {
        initialStateHydrated = true;
        if (!disposed) setConnecting(false);
      }
    })();

    return () => {
      disposed = true;
      mediaQuery?.removeEventListener?.('change', handleOsThemeChange);
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (quoteTimerRef.current) window.clearTimeout(quoteTimerRef.current);
    };
  }, [applyTheme, showToast]);

  // Poll state while any background job is in progress
  const hasCountdownJob = useMemo(
    () => Boolean(state?.activeJobs?.some((j) => j.status === 'countdown')),
    [state?.activeJobs],
  );
  const hasRunningJobs = useMemo(
    () =>
      Boolean(
        state?.activeJobs?.some(
          (j) =>
            j.status === 'countdown' ||
            j.status === 'queued' ||
            j.status === 'uploading' ||
            j.status === 'running' ||
            j.status === 'downloading',
        ),
      ),
    [state?.activeJobs],
  );

  useEffect(() => {
    if (!hasRunningJobs) return;
    const intervalMs = hasCountdownJob ? 900 : 2200;
    const timer = window.setInterval(() => {
      appRef.current
        ?.callServerTool({ name: 'app_get_state', arguments: {} })
        .then((res) => {
          const sc = res?.structuredContent as unknown as StudioState | undefined;
          hydrateState(sc, true);
        })
        .catch(() => {});
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [hasRunningJobs, hasCountdownJob, hydrateState]);

  // Lightly sync quoteCache while backend parallel batch quote prewarm is running
  useEffect(() => {
    if (!prewarmingQuotes || hasRunningJobs) return;
    let ticks = 0;
    const timer = window.setInterval(() => {
      ticks++;
      if (ticks > 8) {
        setPrewarmingQuotes(false);
        return;
      }
      appRef.current
        ?.callServerTool({ name: 'app_get_state', arguments: {} })
        .then((res) => {
          const sc = res?.structuredContent as unknown as (StudioState & { prewarmingQuotes?: boolean }) | undefined;
          if (sc) hydrateState(sc, true);
          if (!sc?.prewarmingQuotes) setPrewarmingQuotes(false);
        })
        .catch(() => {});
    }, 6000);
    return () => window.clearInterval(timer);
  }, [prewarmingQuotes, hasRunningJobs, hydrateState]);

  // Single-media exclusive playback: starting any <video> or <audio> pauses all others
  useEffect(() => {
    const handleExclusiveMediaPlay = (e: Event) => {
      const target = e.target;
      if (!(target instanceof HTMLMediaElement)) return;
      document.querySelectorAll('video, audio').forEach((el) => {
        if (el !== target && el instanceof HTMLMediaElement && !el.paused) {
          el.pause();
        }
      });
    };
    document.addEventListener('play', handleExclusiveMediaPlay, true);
    return () => document.removeEventListener('play', handleExclusiveMediaPlay, true);
  }, []);

  const persistDraft = useCallback(
    (payload: { activeTab?: StudioTab; themeMode?: ThemeMode; language?: LanguageMode; tab?: DraftTab; draft?: Partial<TabDraft> }) => {
      const pending = pendingSaveRef.current;
      if (payload.activeTab !== undefined) pending.activeTab = payload.activeTab;
      if (payload.themeMode !== undefined) pending.themeMode = payload.themeMode;
      if (payload.language !== undefined) pending.language = payload.language;
      if (payload.tab && payload.draft) {
        pending.tab = payload.tab;
        pending.draft = { ...(pending.draft || {}), ...payload.draft };
      }
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        const flush = pendingSaveRef.current;
        pendingSaveRef.current = {};
        appRef.current?.callServerTool({ name: 'app_save_draft', arguments: flush }).catch(() => {});
      }, 220);
    },
    [],
  );

  const sendStudioAction = useCallback(
    async (actionPayload: Record<string, unknown>, label: string) => {
      const app = appRef.current;
      if (!app || !canMessage) {
        return false;
      }
      try {
        showToast('info', `正在执行：${label}...`);
        await app.sendMessage({
          role: 'user',
          content: [{ type: 'text', text: `[HIGGSFIELD_STUDIO_ACTION] ${JSON.stringify(actionPayload)}` }],
        });
        return true;
      } catch (err) {
        showToast('error', `派发失败：${String(err)}`);
        return false;
      }
    },
    [canMessage, showToast],
  );

  // Map legacy persisted tabs gracefully
  const effectiveUiTab: StudioTab =
    state?.ui.activeTab === 'gallery'
      ? 'image'
      : state?.ui.activeTab === 'audio3d'
        ? 'audio'
        : state?.ui.activeTab || 'image';

  const activeDraftTab: DraftTab =
    effectiveUiTab === 'video'
      ? 'video'
      : effectiveUiTab === 'motion'
        ? 'motion'
        : effectiveUiTab === 'audio'
          ? 'audio'
          : effectiveUiTab === 'threeD'
            ? 'threeD'
            : 'image';

  const currentModels = useMemo(() => {
    if (!state) return [];
    return state.catalog[activeDraftTab] || [];
  }, [state, activeDraftTab]);

  const allModels = useMemo(() => {
    if (!state?.catalog) return [];
    return [
      ...(state.catalog.image || []),
      ...(state.catalog.video || []),
      ...(state.catalog.motion || []),
      ...(state.catalog.audio || []),
      ...(state.catalog.threeD || []),
    ];
  }, [state?.catalog]);

  const currentDraft = state?.ui.drafts[activeDraftTab];
  const selectedModel = useMemo(
    () => (currentDraft ? resolveModel(currentModels, currentDraft) : null),
    [currentModels, currentDraft],
  );
  const requestPayload = useMemo(
    () => (currentDraft && selectedModel ? buildRequestPayload(activeDraftTab, selectedModel, currentDraft) : {}),
    [activeDraftTab, selectedModel, currentDraft],
  );
  const priceKey = useMemo(
    () => (currentDraft && selectedModel ? buildPricingKey(activeDraftTab, selectedModel, currentDraft) : ''),
    [activeDraftTab, selectedModel, currentDraft],
  );
  const priceKeyRef = useRef('');
  priceKeyRef.current = priceKey;
  const inFlightEstimateRef = useRef<Set<string>>(new Set());
  const currentQuoteEntry: QuoteCacheEntry | null = useMemo(() => {
    if (!priceKey) return null;
    const exact = state?.quoteCache?.[priceKey];
    if (exact) return exact;
    if (currentDraft && selectedModel && (activeDraftTab === 'image' || activeDraftTab === 'video')) {
      const targetCount = Math.max(1, Number(currentDraft.count || 1));
      const candidates = [1, 2, 3, 4].filter((c) => c !== targetCount);
      for (const c of candidates) {
        const altKey = buildPricingKey(activeDraftTab, selectedModel, { ...currentDraft, count: c });
        const altEntry = state?.quoteCache?.[altKey];
        if (altEntry && typeof altEntry.numericCost === 'number' && Number.isFinite(altEntry.numericCost)) {
          const scaledNum = Number(((altEntry.numericCost / c) * targetCount).toFixed(4));
          return {
            ...altEntry,
            numericCost: scaledNum,
            costText: `${formatCreditNumber(scaledNum)} 积分`,
            quoteRef: '', // never reuse a quote_ref from a different quantity
          };
        }
      }
    }
    return null;
  }, [priceKey, currentDraft, selectedModel, activeDraftTab, state?.quoteCache]);
  const requiresVideoForPricing = useMemo(() => {
    if (!currentDraft || !selectedModel) return false;
    const hasConfirmedVideo = currentDraft.medias.some(
      (m) => m.role.includes('video') && !m.value.startsWith('local:'),
    );
    if (hasConfirmedVideo) return false;
    if (activeDraftTab === 'motion') return true;
    if (activeDraftTab === 'video') {
      return (
        currentDraft.params.mode === 'video_edit' ||
        currentDraft.params.mode === 'video_extension' ||
        selectedModel.id === 'flux_3_video_edit'
      );
    }
    return false;
  }, [activeDraftTab, currentDraft, selectedModel]);
  const currentUnquotable = priceKey ? unquotableMap[priceKey] || null : null;

  const hasAdvancedActive = Boolean(
    currentDraft &&
      (currentDraft.directorTokens.length > 0 ||
        currentDraft.showSafeZone ||
        currentDraft.benefits.useUnlim ||
        currentDraft.benefits.useFreeGens ||
        currentDraft.benefits.useFreeUpscale ||
        currentDraft.count > 1),
  );

  // Direct backend live cost estimation (works in BOTH global & side-pane views!)
  const runEstimate = useCallback(
    async (force = false, priority: 'high' | 'low' = 'high') => {
      if (!currentDraft || !selectedModel || activeDraftTab === 'threeD') return;
      if (!force && state?.quoteCache?.[priceKey]) return;
      const keySnap = priceKey;
      if (!force && inFlightEstimateRef.current.has(keySnap)) return;
      const estParams = buildEstimateParams(activeDraftTab, selectedModel, currentDraft);
      const reqHash = hashParams(activeDraftTab, requestPayload);
      inFlightEstimateRef.current.add(keySnap);
      setEstimatingKey(keySnap);
      let timeoutHandle: number | undefined;
      try {
        const app = appRef.current;
        if (!app) return;
        const callPromise = app.callServerTool({
          name: 'app_estimate_cost',
          arguments: {
            outputType: activeDraftTab,
            hash: reqHash,
            priceKey: keySnap,
            params: estParams,
            force,
            priority,
            allowLocalUpload: false,
          },
        });
        const timeoutPromise = new Promise<never>((_, reject) => {
          timeoutHandle = window.setTimeout(
            () => reject(new Error(tr('估价请求超时，请右键重试', 'Cost estimate timed out; right-click to retry'))),
            48_000,
          );
        });
        const res = await Promise.race([callPromise, timeoutPromise]);
        const sc = res?.structuredContent as {
          ok?: boolean;
          skipped?: boolean;
          unquotable?: boolean;
          costText?: string;
          reason?: string;
          entry?: QuoteCacheEntry;
          priceKey?: string;
        } | undefined;
        if (sc?.skipped) {
          if (priceKeyRef.current === keySnap && !force) {
            window.setTimeout(() => {
              if (priceKeyRef.current === keySnap) {
                runEstimateRef.current(false, 'low');
              }
            }, 350);
          }
          return;
        }
        if (sc?.ok && sc.unquotable) {
          setUnquotableMap((prev) => ({
            ...prev,
            [keySnap]: { label: sc.costText || '传视频后计费', reason: sc.reason || '' },
          }));
          if (priority === 'high') {
            showToast('info', sc.reason || sc.costText || '上传源视频后再估算精确积分。');
          }
        } else if (sc?.ok && sc.entry && sc.priceKey) {
          setState((prev) =>
            prev
              ? {
                  ...prev,
                  quoteCache: { ...(prev.quoteCache || {}), [sc.priceKey!]: sc.entry! },
                }
              : prev,
          );
          if (priority === 'high') {
            showToast('success', `实时预估：${sc.entry.costText}`);
          }
        }
      } catch (err) {
        if (priority === 'high') {
          showToast('warning', `估价暂不可用：${String(err)}`);
        }
      } finally {
        if (timeoutHandle !== undefined) window.clearTimeout(timeoutHandle);
        inFlightEstimateRef.current.delete(keySnap);
        setEstimatingKey((cur) => (cur === keySnap ? null : cur));
      }
    },
    [activeDraftTab, currentDraft, priceKey, requestPayload, selectedModel, showToast, state?.quoteCache],
  );

  const runEstimateRef = useRef(runEstimate);
  runEstimateRef.current = runEstimate;
  const hasState = Boolean(state);
  const hasCachedQuote = Boolean(currentQuoteEntry);
  const hasUnquotable = Boolean(priceKey && unquotableMap[priceKey]);

  // Automatic debounced silent cost estimation whenever model/params/ratio/count change
  // (independent of prompt typing so quotes appear immediately after picking model & params)
  useEffect(() => {
    if (connecting || !hasState) return;
    if (effectiveUiTab === 'workbenches' || activeDraftTab === 'threeD') return;
    if (effectiveUiTab === 'video' && videoSubTab === 'effects') return;
    if (requiresVideoForPricing) return;
    if (!priceKey || hasCachedQuote || hasUnquotable) return;
    if (quoteTimerRef.current) window.clearTimeout(quoteTimerRef.current);
    quoteTimerRef.current = window.setTimeout(() => {
      runEstimateRef.current(false, 'low');
    }, 350);
    return () => {
      if (quoteTimerRef.current) window.clearTimeout(quoteTimerRef.current);
    };
  }, [connecting, hasState, effectiveUiTab, activeDraftTab, videoSubTab, requiresVideoForPricing, priceKey, hasCachedQuote, hasUnquotable]);

  // Direct generation submission (works identically in global & side-pane!)
  const handleDirectGenerate = useCallback(
    async (overrideParams?: Record<string, unknown>, batchCount?: number, customLabel?: string) => {
      if (!selectedModel || !currentDraft || submitting) return;
      const paramsToSend = overrideParams || requestPayload;
      if (
        !overrideParams &&
        (activeDraftTab === 'image' || activeDraftTab === 'video' || activeDraftTab === 'threeD')
      ) {
        const hasPrompt = Boolean(String(paramsToSend.prompt || '').trim());
        const hasMedias = Array.isArray(paramsToSend.medias) && paramsToSend.medias.length > 0;
        if (!hasPrompt && !hasMedias) {
          showToast('info', '请先输入提示词或添加参考素材后再生成');
          return;
        }
      }
      const count = batchCount || (activeDraftTab === 'audio' ? Number(currentDraft.params.batch_size ?? currentDraft.count ?? 1) : 1);
      const label = customLabel || `生成 ${selectedModel.name}`;
      setSubmitting(true);
      try {
        const res = await appRef.current?.callServerTool({
          name: 'app_submit_action',
          arguments: {
            kind: 'generate',
            outputType: activeDraftTab,
            params: paramsToSend,
            label,
            batchCount: count,
          },
        });
        const sc = res?.structuredContent as { ok?: boolean; state?: StudioState } | undefined;
        if (sc?.state) hydrateState(sc.state, true);
        showToast('info', `已提交「${label}」，完成后自动显示并保存到本地。`);
      } catch (err) {
        showToast('error', `提交失败：${String(err)}`);
      } finally {
        setSubmitting(false);
      }
    },
    [activeDraftTab, currentDraft, hydrateState, requestPayload, selectedModel, showToast, submitting],
  );

  const handleVoiceChange = useCallback(
    async (videoId: string, voiceId: string, voiceType: 'preset' | 'element') => {
      if (submitting) return;
      setSubmitting(true);
      try {
        const res = await appRef.current?.callServerTool({
          name: 'app_submit_action',
          arguments: {
            kind: 'voice_change',
            outputType: 'video',
            params: { video_id: videoId, voice_id: voiceId, voice_type: voiceType },
            label: '视频变声',
          },
        });
        const sc = res?.structuredContent as { state?: StudioState } | undefined;
        if (sc?.state) hydrateState(sc.state, true);
        showToast('info', '已提交视频变声任务，处理完成后自动更新。');
      } catch (err) {
        showToast('error', `变声提交失败：${String(err)}`);
      } finally {
        setSubmitting(false);
      }
    },
    [hydrateState, showToast, submitting],
  );

  const handleSyncAccountDirect = useCallback(async (full = true, opts?: { silent?: boolean }) => {
    if (syncing) return;
    setSyncing(true);
    if (!opts?.silent) {
      showToast(
        'info',
        full
          ? tr('正在同步账号余额、模型库、音色与官网历史作品...', 'Syncing balance, models, voices & cloud history...')
          : tr('正在同步余额与官网画廊...', 'Syncing balance & cloud gallery...'),
      );
    }
    try {
      const res = await appRef.current?.callServerTool({
        name: 'app_sync_account',
        arguments: { includeModels: full, includeHistory: true, includeVoices: full, historySize: 40 },
      });
      const sc = res?.structuredContent as {
        ok?: boolean;
        needsAuth?: boolean;
        message?: string;
        syncedGalleryCount?: number;
        state?: StudioState;
      } | undefined;
      if (sc?.state) hydrateState(sc.state, true);
      if (sc && sc.ok === false) {
        if (sc.needsAuth) setNeedsAuthBanner(true);
        const msg = sc.message ? translateText(sc.message, lang) : tr('同步失败，请稍后重试。', 'Sync failed. Please retry.');
        showToast(sc.needsAuth ? 'warning' : 'error', msg);
        return;
      }
      setNeedsAuthBanner(false);
      const cnt = typeof sc?.syncedGalleryCount === 'number' ? sc.syncedGalleryCount : 0;
      const creditsStr = sc?.state?.account?.credits !== null && sc?.state?.account?.credits !== undefined
        ? sc.state.account.credits.toFixed(2)
        : '—';
      showToast(
        'success',
        cnt > 0
          ? tr(`同步完成（余额 ${creditsStr}，拉取官网作品 ${cnt} 条）`, `Synced (Balance ${creditsStr}, ${cnt} cloud items)`)
          : tr(`同步完成（余额 ${creditsStr}）`, `Synced (Balance ${creditsStr})`),
      );
    } catch (err) {
      showToast('error', tr(`同步失败：${String(err)}`, `Sync failed: ${String(err)}`));
    } finally {
      setSyncing(false);
    }
  }, [hydrateState, lang, showToast, syncing, tr]);

  useEffect(() => {
    if (connecting || !state || autoSyncedRef.current) return;
    if (state.account.syncedAt === null) {
      autoSyncedRef.current = true;
      void handleSyncAccountDirect(true, { silent: true });
    }
  }, [connecting, state, handleSyncAccountDirect]);

  const handleToggleLanguage = useCallback(() => {
    const next: LanguageMode = lang === 'en' ? 'zh' : 'en';
    setState((prev) => (prev ? { ...prev, ui: { ...prev.ui, language: next } } : prev));
    appRef.current?.callServerTool({ name: 'app_save_draft', arguments: { language: next } }).catch(() => {});
    showToast('info', next === 'en' ? 'Language switched to English' : '界面已切换为简体中文');
  }, [lang, showToast]);

  const handleSyncModelsDirect = useCallback(
    async (outputType: DraftTab) => {
      showToast('info', `正在同步 ${outputType} 最新模型...`);
      try {
        const res = await appRef.current?.callServerTool({
          name: 'app_sync_models',
          arguments: { outputType },
        });
        const sc = res?.structuredContent as { count?: number; state?: StudioState } | undefined;
        if (sc?.state) hydrateState(sc.state, true);
        showToast('success', `已同步 ${sc?.count ?? 0} 个模型`);
      } catch (err) {
        showToast('error', `模型同步失败：${String(err)}`);
      }
    },
    [hydrateState, showToast],
  );

  const handleRefreshVoices = useCallback(async () => {
    try {
      const res = await appRef.current?.callServerTool({ name: 'app_list_voices', arguments: { size: 50 } });
      const sc = res?.structuredContent as { voices?: VoiceItem[] } | undefined;
      if (sc?.voices) {
        setState((prev) => (prev ? { ...prev, voices: sc.voices } : prev));
      }
    } catch (err) {
      showToast('warning', `音色列表加载失败：${String(err)}`);
    }
  }, [showToast]);

  const handleSearchSfx = useCallback(
    async (query: string): Promise<SfxSearchItem[]> => {
      try {
        const res = await appRef.current?.callServerTool({
          name: 'app_search_sfx',
          arguments: { query, limit: 20, offset: 0 },
        });
        const sc = res?.structuredContent as { items?: SfxSearchItem[] } | undefined;
        return sc?.items || [];
      } catch (err) {
        showToast('error', `音效搜索失败：${String(err)}`);
        return [];
      }
    },
    [showToast],
  );

  const handlePreviewSfx = useCallback(
    async (soundEffectId: string): Promise<string> => {
      try {
        const res = await appRef.current?.callServerTool({
          name: 'app_preview_sfx',
          arguments: { soundEffectId },
        });
        const sc = res?.structuredContent as { url?: string } | undefined;
        return sc?.url || '';
      } catch (err) {
        showToast('error', `试听链接获取失败：${String(err)}`);
        return '';
      }
    },
    [showToast],
  );

  const handleDownloadSfx = useCallback(
    async (item: SfxSearchItem) => {
      try {
        const res = await appRef.current?.callServerTool({
          name: 'app_download_sfx',
          arguments: { soundEffectId: item.id, title: item.title, quality: 'normal' },
        });
        const sc = res?.structuredContent as { fileName?: string; state?: StudioState } | undefined;
        if (sc?.state) hydrateState(sc.state, true);
        showToast('success', `已保存到本地：${sc?.fileName || item.title}`);
      } catch (err) {
        showToast('error', `音效下载失败：${String(err)}`);
      }
    },
    [hydrateState, showToast],
  );

  const loadPresets = useCallback(
    async (source: 'viral' | 'genjutsu' | 'isekai', query = '') => {
      setPresetsLoading(true);
      try {
        const res = await appRef.current?.callServerTool({
          name: 'app_browse_presets',
          arguments: { source, query: query || undefined, limit: 18 },
        });
        const sc = res?.structuredContent as { items?: PresetItem[] } | undefined;
        setPresets(sc?.items || []);
      } catch (err) {
        showToast('error', `加载特效库失败：${String(err)}`);
      } finally {
        setPresetsLoading(false);
      }
    },
    [showToast],
  );

  useEffect(() => {
    if (effectiveUiTab === 'video' && videoSubTab === 'effects' && presets.length === 0 && !presetsLoading) {
      loadPresets(presetSource);
    }
  }, [effectiveUiTab, videoSubTab, presetSource, presets.length, presetsLoading, loadPresets]);

  const handleExecutePreset = useCallback(async () => {
    if (!selectedPreset || submitting) return;
    setSubmitting(true);
    try {
      const res = await appRef.current?.callServerTool({
        name: 'app_submit_action',
        arguments: {
          kind: 'execute_preset',
          outputType: 'video',
          presetSource: selectedPreset.source,
          presetId: selectedPreset.id,
          inputs: presetInputs,
          label: `特效 ${selectedPreset.name}`,
        },
      });
      const sc = res?.structuredContent as { state?: StudioState } | undefined;
      if (sc?.state) hydrateState(sc.state, true);
      showToast('info', `已提交特效「${selectedPreset.name}」`);
    } catch (err) {
      showToast('error', `特效执行失败：${String(err)}`);
    } finally {
      setSubmitting(false);
    }
  }, [hydrateState, presetInputs, selectedPreset, showToast, submitting]);

  const handleToggleFavorite = useCallback(async (id: string) => {
    try {
      const res = await appRef.current?.callServerTool({ name: 'app_toggle_favorite', arguments: { id } });
      const sc = res?.structuredContent as { favoriteIds?: string[] } | undefined;
      if (sc?.favoriteIds) {
        setState((prev) => (prev ? { ...prev, favoriteIds: sc.favoriteIds } : prev));
      }
    } catch {}
  }, []);

  const handleCopyText = useCallback(async (text: string): Promise<boolean> => {
    try {
      await appRef.current?.callServerTool({ name: 'app_copy_text', arguments: { text } });
      showToast('success', '已复制到系统剪贴板');
      return true;
    } catch {
      return false;
    }
  }, [showToast]);

  const handleTabChange = (tab: StudioTab) => {
    setState((prev) => (prev ? { ...prev, ui: { ...prev.ui, activeTab: tab } } : prev));
    persistDraft({ activeTab: tab });
  };

  const handleToggleTheme = () => {
    if (!state) return;
    const cur = state.ui.themeMode;
    const next: ThemeMode =
      cur === 'auto' ? 'studio_dark' : cur === 'studio_dark' ? 'studio_light' : 'auto';
    applyTheme(next);
    setState({ ...state, ui: { ...state.ui, themeMode: next } });
    persistDraft({ themeMode: next });
    const label =
      next === 'auto'
        ? '主题已切换：跟随 Antigravity（自动）'
        : next === 'studio_dark'
          ? '主题已切换：固定暗黑影棚'
          : '主题已切换：固定浅色模式';
    showToast('info', label);
  };

  const updateDraft = (tab: DraftTab, patch: Partial<TabDraft>) => {
    setState((prev) => {
      if (!prev) return prev;
      const merged: TabDraft = { ...prev.ui.drafts[tab], ...patch };
      persistDraft({ tab, draft: merged });
      return { ...prev, ui: { ...prev.ui, drafts: { ...prev.ui.drafts, [tab]: merged } } };
    });
  };

  const updateParam = (tab: DraftTab, key: string, value: unknown) => {
    setState((prev) => {
      if (!prev) return prev;
      const cur = prev.ui.drafts[tab];
      const nextParams = { ...cur.params };
      if (value === undefined || value === null || value === '') delete nextParams[key];
      else nextParams[key] = value;
      const merged: TabDraft = { ...cur, params: nextParams };
      persistDraft({ tab, draft: merged });
      return { ...prev, ui: { ...prev.ui, drafts: { ...prev.ui.drafts, [tab]: merged } } };
    });
  };

  const handleSaveRecipe = async (name: string, description: string) => {
    if (!currentDraft || !selectedModel) return;
    try {
      const res = await appRef.current?.callServerTool({
        name: 'app_manage_recipe',
        arguments: {
          action: 'save',
          recipe: {
            name,
            description,
            tab: activeDraftTab,
            model: currentDraft.customModelId.trim() || selectedModel.id,
            prompt: currentDraft.prompt,
            aspectRatio: currentDraft.aspectRatio,
            useCase: currentDraft.useCase,
            params: currentDraft.params,
            tags: [activeDraftTab, currentDraft.aspectRatio].filter(Boolean),
          },
        },
      });
      const recipes = (res?.structuredContent as { recipes?: RecipeItem[] } | undefined)?.recipes;
      if (recipes) {
        setState((prev) => (prev ? { ...prev, recipes } : prev));
        showToast('success', `已保存模板「${name}」`);
      }
    } catch (err) {
      showToast('error', `保存模板失败：${String(err)}`);
    }
  };

  const handleDeleteRecipe = async (id: string) => {
    try {
      const res = await appRef.current?.callServerTool({ name: 'app_manage_recipe', arguments: { action: 'delete', id } });
      const recipes = (res?.structuredContent as { recipes?: RecipeItem[] } | undefined)?.recipes;
      if (recipes) {
        setState((prev) => (prev ? { ...prev, recipes } : prev));
        showToast('info', '已删除该模板');
      }
    } catch (err) {
      showToast('error', `删除模板失败：${String(err)}`);
    }
  };

  const handleApplyRecipe = (recipe: RecipeItem) => {
    updateDraft(recipe.tab, {
      model: recipe.model,
      customModelId: '',
      prompt: recipe.prompt,
      aspectRatio: recipe.aspectRatio,
      useCase: recipe.useCase || 'film_story',
      params: { ...(recipe.params || {}) },
      directorTokens: [],
    });
    handleTabChange(recipe.tab);
    showToast('success', `已套用模板「${recipe.name}」`);
  };

  const handleReuseGalleryItem = (item: GalleryItem) => {
    const targetTab: DraftTab =
      item.type === 'video' ? 'video' : item.type === 'audio' ? 'audio' : item.type === '3d' ? 'threeD' : 'image';
    updateDraft(targetTab, {
      model: item.model || 'auto',
      prompt: item.prompt || '',
      aspectRatio: item.aspectRatio || '16:9',
      params: { ...(item.params || {}) },
    });
    handleTabChange(targetTab);
    showToast('success', `已复用 ${item.model} 的参数`);
  };

  const handleRelayToVideoStartFrame = (item: GalleryItem) => {
    setState((prev) => {
      if (!prev) return prev;
      const cur = prev.ui.drafts.video;
      const nextMedias = [
        { id: `relay-${Date.now()}`, role: 'start_image', value: item.id, label: item.model, previewUrl: item.previewUrl },
        ...cur.medias.filter((m) => m.role !== 'start_image'),
      ];
      const merged: TabDraft = {
        ...cur,
        medias: nextMedias,
        params: { ...cur.params, mode: cur.params.mode === 't2v' ? 'omni_reference' : cur.params.mode },
      };
      persistDraft({ activeTab: 'video', tab: 'video', draft: merged });
      return { ...prev, ui: { ...prev.ui, activeTab: 'video', drafts: { ...prev.ui.drafts, video: merged } } };
    });
    showToast('success', '已送入视频首帧');
  };

  const handleSendToVideoReference = (item: GalleryItem) => {
    const role =
      item.type === 'video'
        ? 'video_references'
        : item.type === 'audio'
          ? 'audio_references'
          : 'image_references';
    let alreadyExists = false;
    setState((prev) => {
      if (!prev) return prev;
      const cur = prev.ui.drafts.video;
      if ((cur.medias || []).some((m) => m.value === item.id && m.role === role)) {
        alreadyExists = true;
        return prev;
      }
      const nextMedias = [
        ...(cur.medias || []),
        {
          id: `vref-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          role,
          value: item.id,
          label: item.model || item.id.slice(0, 8),
          previewUrl: item.type === 'image' ? item.previewUrl : undefined,
        },
      ];
      const videoModel = resolveModel(prev.catalog.video, cur);
      const canOmni = videoModel.parameters.some((p) => p.name === 'mode' && p.options?.includes('omni_reference'));
      const nextParams = cur.params.mode === 't2v' && canOmni ? { ...cur.params, mode: 'omni_reference' } : cur.params;
      const merged: TabDraft = { ...cur, medias: nextMedias, params: nextParams };
      persistDraft({ tab: 'video', draft: merged });
      return { ...prev, ui: { ...prev.ui, drafts: { ...prev.ui.drafts, video: merged } } };
    });
    if (alreadyExists) {
      showToast('info', '已在视频参考中');
    } else {
      showToast('success', '已加入视频参考（切到「视频」页即可使用）');
    }
  };

  const handleAddGalleryAsReference = (item: GalleryItem) => {
    if (!state || !selectedModel) return;
    const role = item.type === 'video'
      ? 'video_references'
      : item.type === 'audio'
        ? 'audio_references'
        : selectedModel.mediaRoles.includes('image_references')
          ? 'image_references'
          : selectedModel.mediaRoles[0] || 'image';
    const cur = state.ui.drafts[activeDraftTab];
    updateDraft(activeDraftTab, {
      medias: [
        ...cur.medias,
        {
          id: `ref-${Date.now()}`,
          role,
          value: item.id,
          label: displayModelName(item.model, allModels),
          previewUrl: item.type === 'image' ? item.previewUrl : undefined,
        },
      ],
    });
    showToast('success', `已加入参考 (${role})`);
  };

  const handleDeleteGalleryItem = async (id: string) => {
    const res = await appRef.current?.callServerTool({ name: 'app_delete_gallery_item', arguments: { id } });
    const sc = res?.structuredContent as { gallery?: GalleryItem[]; hiddenIds?: string[] } | undefined;
    if (sc?.gallery) {
      setState((prev) =>
        prev
          ? { ...prev, gallery: sc.gallery!, hiddenIds: sc.hiddenIds ?? prev.hiddenIds }
          : prev,
      );
      showToast('info', '已从插件画廊移除并隐藏（不影响官网与本地文件）');
    }
  };

  const handleRestoreHiddenGallery = useCallback(async () => {
    try {
      const res = await appRef.current?.callServerTool({ name: 'app_restore_hidden_gallery', arguments: {} });
      const sc = res?.structuredContent as { hiddenIds?: string[] } | undefined;
      setState((prev) => (prev ? { ...prev, hiddenIds: sc?.hiddenIds || [] } : prev));
      showToast('success', '已恢复隐藏记录，点击「同步」即可重新拉取官网历史');
    } catch (err) {
      showToast('error', `恢复失败：${String(err)}`);
    }
  }, [showToast]);

  const handleUpdateSettings = useCallback(async (patch: Partial<StudioSettings>) => {
    try {
      const res = await appRef.current?.callServerTool({ name: 'app_update_settings', arguments: patch });
      const nextSettings = (res?.structuredContent as { settings?: StudioSettings } | undefined)?.settings;
      if (nextSettings) {
        setState((prev) => (prev ? { ...prev, settings: nextSettings } : prev));
        showToast('success', '已更新本地保存设置');
      }
    } catch (err) {
      showToast('error', `保存设置失败：${String(err)}`);
    }
  }, [showToast]);

  const handlePickSaveDir = useCallback(async () => {
    try {
      const res = await appRef.current?.callServerTool({ name: 'app_pick_save_dir', arguments: {} });
      const sc = res?.structuredContent as { cancelled?: boolean; settings?: StudioSettings } | undefined;
      if (sc?.settings) {
        setState((prev) => (prev ? { ...prev, settings: sc.settings! } : prev));
        if (!sc.cancelled) showToast('success', `已切换保存目录：${sc.settings.localSaveDir}`);
      }
    } catch (err) {
      showToast('error', `打开文件夹选择器失败：${String(err)}`);
    }
  }, [showToast]);

  const handleDownloadMedia = useCallback(async (item: GalleryItem) => {
    try {
      const res = await appRef.current?.callServerTool({
        name: 'app_download_media',
        arguments: { id: item.id, previewUrl: item.previewUrl, model: item.model, type: item.type },
      });
      const sc = res?.structuredContent as { ok?: boolean; localPath?: string; fileName?: string; gallery?: GalleryItem[] } | undefined;
      if (sc?.gallery) setState((prev) => (prev ? { ...prev, gallery: sc.gallery! } : prev));
      if (sc?.ok) showToast('success', `已保存到本地：${sc.fileName || sc.localPath}`);
    } catch (err) {
      showToast('error', `下载失败：${String(err)}`);
    }
  }, [showToast]);

  const handleOpenFolder = useCallback(async (targetPath?: string, selectFile = false) => {
    try {
      await appRef.current?.callServerTool({ name: 'app_open_folder', arguments: { path: targetPath, selectFile } });
    } catch (err) {
      showToast('error', `打开文件夹失败：${String(err)}`);
    }
  }, [showToast]);

  const handleOpenLocalFile = useCallback(async (localPath: string) => {
    document.querySelectorAll('video, audio').forEach((el) => {
      if (el instanceof HTMLMediaElement && !el.paused) {
        el.pause();
      }
    });
    try {
      await appRef.current?.callServerTool({ name: 'app_open_file', arguments: { path: localPath } });
    } catch (err) {
      showToast('error', `打开本地文件失败：${String(err)}`);
    }
  }, [showToast]);

  const handleCancelJob = useCallback(async (jobId: string) => {
    try {
      const res = await appRef.current?.callServerTool({ name: 'app_cancel_job', arguments: { jobId } });
      const sc = res?.structuredContent as { ok?: boolean; beforeCloud?: boolean; message?: string; state?: StudioState } | undefined;
      if (sc?.state) hydrateState(sc.state, true);
      if (sc?.message) {
        showToast(sc.beforeCloud ? 'success' : 'warning', sc.message);
      }
    } catch (err) {
      showToast('error', `取消失败：${String(err)}`);
    }
  }, [hydrateState, showToast]);

  const handlePickSingleFile = useCallback(async (kind: 'image' | 'video' | 'audio' | 'auto'): Promise<{ path: string; name: string } | null> => {
    try {
      const res = await appRef.current?.callServerTool({
        name: 'app_pick_media_files',
        arguments: { kind, multiple: false },
      });
      const sc = res?.structuredContent as { cancelled?: boolean; files?: Array<{ path: string; name: string }> } | undefined;
      if (!sc?.cancelled && sc?.files && sc.files[0]) return sc.files[0];
    } catch (err) {
      showToast('error', `打开文件选择器失败：${String(err)}`);
    }
    return null;
  }, [showToast]);

  const handlePickLocalMedia = useCallback(async (role: string) => {
    const kind = role.includes('video') ? 'video' : role.includes('audio') ? 'audio' : 'auto';
    try {
      const res = await appRef.current?.callServerTool({
        name: 'app_pick_media_files',
        arguments: { kind, multiple: true },
      });
      const sc = res?.structuredContent as { cancelled?: boolean; files?: Array<{ path: string; name: string }> } | undefined;
      if (!sc?.cancelled && Array.isArray(sc?.files) && sc.files.length > 0) {
        const added = sc.files.map((f, idx) => ({
          id: `local-${Date.now()}-${idx}`,
          role,
          value: `local:${f.path}`,
          label: f.name,
        }));
        setState((prev) => {
          if (!prev) return prev;
          const cur = prev.ui.drafts[activeDraftTab];
          const merged: TabDraft = { ...cur, medias: [...cur.medias, ...added] };
          persistDraft({ tab: activeDraftTab, draft: merged });
          return { ...prev, ui: { ...prev.ui, drafts: { ...prev.ui.drafts, [activeDraftTab]: merged } } };
        });
        showToast('success', `已添加 ${added.length} 个本地参考文件（生成时自动上传）`);
      }
    } catch (err) {
      showToast('error', `打开文件选择器失败：${String(err)}`);
    }
  }, [activeDraftTab, persistDraft, showToast]);

  const handleOpenExternal = (url: string) => {
    appRef.current?.openLink({ url }).catch(() => {});
  };

  if (connecting || !state || !currentDraft || !selectedModel) {
    return (
      <div className="studio-shell" style={{ display: 'grid', placeItems: 'center' }}>
        <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'center' }}>
          <img src={officialLogoUrl} alt="Higgsfield" style={{ width: 38, height: 38, objectFit: 'contain' }} />
          <div style={{ fontWeight: 600, fontSize: 13.5, color: 'var(--text-secondary)' }}>
            {tr('正在打开 Higgsfield Studio...', 'Opening Higgsfield Studio...')}
          </div>
        </div>
      </div>
    );
  }

  return (
    <I18nProvider mode={languageMode}>
    <div className="studio-shell">
      {/* Centered Minimal Topbar (no duplicate logo) */}
      <header className="topbar">
        <div className="topbar-spacer" />

        <nav className="tab-strip" aria-label={tr('Studio 模块', 'Studio sections')}>
          {TABS.map((tItem) => {
            const Icon = tItem.icon;
            return (
              <button
                type="button"
                key={tItem.id}
                className={`tab-btn ${effectiveUiTab === tItem.id ? 'active' : ''}`}
                onClick={() => handleTabChange(tItem.id)}
              >
                <Icon size={13} />
                <span>{t(tItem.label)}</span>
              </button>
            );
          })}
        </nav>

        <div className="topbar-right">
          <div className="credits-pill tabular" title={`${tr('最近同步', 'Last sync')}: ${t(formatTimeAgo(state.account.syncedAt))}`}>
            <Zap size={11} color="var(--accent-text)" />
            <span>{state.account.credits !== null ? state.account.credits.toFixed(2) : '—'}</span>
            {state.account.plan && <span className="plan-tag">{state.account.plan}</span>}
          </div>

          <button
            type="button"
            className="icon-btn square"
            disabled={syncing}
            onClick={() => handleSyncAccountDirect(true)}
            title={tr('同步账号余额、最新模型库、音色与历史作品', 'Sync balance, models, voices & cloud history')}
          >
            <RefreshCw size={14} className={syncing ? 'spin' : ''} />
          </button>

          <button
            type="button"
            className="icon-btn square"
            onClick={() => setRecipesOpen(true)}
            title={tr('打开模板库', 'Open templates')}
          >
            <Bookmark size={14} />
          </button>

          <button
            type="button"
            className="icon-btn square"
            onClick={handleToggleLanguage}
            title={tr('切换语言（当前：中文，点击切换 English）', 'Switch language (Current: English, click for 中文)')}
            aria-label={tr('切换界面语言', 'Switch UI language')}
            style={{ width: 'auto', padding: '0 7px', gap: 3, fontSize: 10.5, fontWeight: 600 }}
          >
            <Languages size={12} />
            <span>{lang === 'en' ? '中' : 'EN'}</span>
          </button>

          <button
            type="button"
            className="icon-btn square"
            onClick={handleToggleTheme}
            title={
              state.ui.themeMode === 'auto'
                ? tr('主题：跟随 Antigravity（点击切换为固定深色）', 'Theme: Follow Antigravity (click for dark)')
                : state.ui.themeMode === 'studio_dark'
                  ? tr('主题：固定暗黑影棚（点击切换为固定浅色）', 'Theme: Dark studio (click for light)')
                  : tr('主题：固定浅色模式（点击恢复跟随 Antigravity）', 'Theme: Light (click to follow Antigravity)')
            }
            aria-label={tr('切换主题模式', 'Toggle theme mode')}
          >
            {state.ui.themeMode === 'auto' ? (
              <Monitor size={14} />
            ) : state.ui.themeMode === 'studio_dark' ? (
              <Moon size={14} />
            ) : (
              <Sun size={14} />
            )}
          </button>
        </div>
      </header>

      {/* First-time official MCP auth guidance banner (dismissible) */}
      {needsAuthBanner && (
        <div
          role="status"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            padding: '8px 14px',
            fontSize: 12,
            background: 'rgba(209, 254, 23, 0.08)',
            borderBottom: '1px solid rgba(209, 254, 23, 0.28)',
            color: 'var(--text-primary)',
          }}
        >
          <span style={{ lineHeight: 1.45 }}>
            {tr(
              '未检测到已登录的官方 Higgsfield MCP：请先在 Antigravity 插件市场（Plugins Manager）安装并登录官方 Higgsfield 插件，再点击右侧「重试同步」即可复用登录态（无需 API Key）。',
              'Official Higgsfield MCP not connected yet: Install & sign in to the official Higgsfield plugin in Antigravity Plugins Manager, then click Retry Sync (zero API key needed).',
            )}
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            <button
              type="button"
              className="mini-action-btn"
              onClick={() => handleSyncAccountDirect(true)}
              disabled={syncing}
              style={{ whiteSpace: 'nowrap' }}
            >
              {tr('重试同步', 'Retry Sync')}
            </button>
            <button
              type="button"
              className="toast-close"
              onClick={() => setNeedsAuthBanner(false)}
              aria-label={tr('关闭', 'Dismiss')}
            >
              ×
            </button>
          </div>
        </div>
      )}

      {/* Transient Floating Toast */}
      {toast && (
        <div className={`floating-toast ${toast.level}`}>
          <span>{t(toast.text)}</span>
          <button type="button" className="toast-close" onClick={() => setToast(null)}>×</button>
        </div>
      )}

      {/* Main Content */}
      {effectiveUiTab === 'workbenches' ? (
        <WorkbenchesTab
          canMessage={canMessage}
          onLaunch={(tool, args) => sendStudioAction({ action: 'launch_official', tool, args: args || {} }, `打开 ${tool}`)}
          onOpenExternal={handleOpenExternal}
        />
      ) : effectiveUiTab === 'audio' ? (
        <AudioStudio
          models={state.catalog.audio}
          allModels={allModels}
          account={state.account}
          selectedModel={resolveModel(state.catalog.audio, state.ui.drafts.audio)}
          draft={state.ui.drafts.audio}
          voices={state.voices || []}
          favoriteIds={state.favoriteIds || []}
          gallery={state.gallery}
          activeJobs={state.activeJobs || []}
          mediaBaseUrl={state.mediaBaseUrl}
          mediaToken={state.mediaToken}
          quoteEntry={currentQuoteEntry}
          estimating={estimatingKey === priceKey}
          submitting={submitting}
          onDraftChange={(patch) => updateDraft('audio', patch)}
          onParamChange={(key, value) => updateParam('audio', key, value)}
          onSyncAccount={() => handleSyncAccountDirect(false)}
          onSyncModels={() => handleSyncModelsDirect('audio')}
          onRefreshVoices={handleRefreshVoices}
          onPickLocalMedia={handlePickLocalMedia}
          onPickSingleFile={handlePickSingleFile}
          onOpenAdvanced={() => setAdvancedOpen(true)}
          onEstimate={(force) => runEstimate(Boolean(force), 'high')}
          onGenerate={(overrideParams, batchCount, label) => handleDirectGenerate(overrideParams, batchCount, label)}
          onVoiceChange={handleVoiceChange}
          onSearchSfx={handleSearchSfx}
          onPreviewSfx={handlePreviewSfx}
          onDownloadSfx={handleDownloadSfx}
          onToggleFavorite={handleToggleFavorite}
          onCancelJob={handleCancelJob}
          onReuseGalleryItem={handleReuseGalleryItem}
          onAddGalleryAsReference={handleAddGalleryAsReference}
          onSendToVideoRef={handleSendToVideoReference}
          onDownloadMedia={handleDownloadMedia}
          onOpenFolder={handleOpenFolder}
          onOpenExternal={handleOpenExternal}
          onDeleteGalleryItem={handleDeleteGalleryItem}
        />
      ) : (
        <>
          <MainCanvas
            tab={activeDraftTab}
            modelName={selectedModel.name}
            allModels={allModels}
            showSafeZone={currentDraft.showSafeZone}
            gallery={state.gallery}
            favoriteIds={state.favoriteIds || []}
            activeJobs={state.activeJobs || []}
            mediaBaseUrl={state.mediaBaseUrl}
            mediaToken={state.mediaToken}
            recipes={state.recipes}
            effectsMode={effectiveUiTab === 'video' && videoSubTab === 'effects'}
            presetSource={presetSource}
            onPresetSourceChange={(src) => {
              setPresetSource(src);
              setSelectedPreset(null);
              loadPresets(src);
            }}
            presets={presets}
            presetsLoading={presetsLoading}
            selectedPresetId={selectedPreset?.id}
            onSearchPresets={(q) => loadPresets(presetSource, q)}
            onSelectPreset={(p) => {
              setSelectedPreset(p);
              setPresetInputs({});
            }}
            onToggleFavorite={handleToggleFavorite}
            onCancelJob={handleCancelJob}
            onSyncAccount={() => handleSyncAccountDirect(false)}
            onOpenOfficialGallery={() =>
              canMessage
                ? sendStudioAction({ action: 'launch_official', tool: 'show_generations', args: { size: 24 } }, '打开官方历史画廊')
                : handleOpenExternal('https://higgsfield.ai/asset/all')
            }
            onApplyRecipe={handleApplyRecipe}
            onReuseGalleryItem={handleReuseGalleryItem}
            onRelayToVideoStartFrame={handleRelayToVideoStartFrame}
            onAddGalleryAsReference={handleAddGalleryAsReference}
            onDeleteGalleryItem={handleDeleteGalleryItem}
            onDownloadMedia={handleDownloadMedia}
            onOpenFolder={handleOpenFolder}
            onOpenLocalFile={handleOpenLocalFile}
            onOpenExternal={handleOpenExternal}
          />
          {effectiveUiTab === 'video' ? (
            <VideoComposerDock
              videoSubTab={videoSubTab}
              onVideoSubTabChange={setVideoSubTab}
              models={currentModels}
              allModels={allModels}
              account={state.account}
              selectedModel={selectedModel}
              draft={currentDraft}
              gallery={state.gallery}
              mediaBaseUrl={state.mediaBaseUrl}
              mediaToken={state.mediaToken}
              quoteEntry={currentQuoteEntry}
              pricingHint={requiresVideoForPricing ? '传视频后计费' : currentUnquotable?.label}
              pricingReason={currentUnquotable?.reason}
              estimating={estimatingKey === priceKey}
              submitting={submitting}
              hasAdvancedActive={hasAdvancedActive}
              selectedPreset={selectedPreset}
              presetInputs={presetInputs}
              onPresetInputsChange={setPresetInputs}
              onPickPresetMedia={async (fieldName, kind) => {
                const picked = await handlePickSingleFile(kind);
                if (picked) {
                  setPresetInputs((prev) => ({
                    ...prev,
                    [fieldName]: [...(prev[fieldName] || []), `local:${picked.path}`],
                  }));
                }
              }}
              onExecutePreset={handleExecutePreset}
              onDraftChange={(patch) => updateDraft('video', patch)}
              onParamChange={(key, value) => updateParam('video', key, value)}
              onSyncModels={() => handleSyncModelsDirect('video')}
              onPickLocalMedia={handlePickLocalMedia}
              onOpenAdvanced={() => setAdvancedOpen(true)}
              onEstimate={(force) => runEstimate(Boolean(force), 'high')}
              onGenerate={() => handleDirectGenerate()}
            />
          ) : (
            <ComposerDock
              tab={activeDraftTab}
              models={currentModels}
              allModels={allModels}
              account={state.account}
              selectedModel={selectedModel}
              draft={currentDraft}
              gallery={state.gallery}
              mediaBaseUrl={state.mediaBaseUrl}
              mediaToken={state.mediaToken}
              quoteEntry={currentQuoteEntry}
              pricingHint={requiresVideoForPricing ? '传视频后计费' : currentUnquotable?.label}
              pricingReason={currentUnquotable?.reason}
              estimating={estimatingKey === priceKey}
              submitting={submitting}
              hasAdvancedActive={hasAdvancedActive}
              onDraftChange={(patch) => updateDraft(activeDraftTab, patch)}
              onParamChange={(key, value) => updateParam(activeDraftTab, key, value)}
              onSyncModels={() => handleSyncModelsDirect(activeDraftTab)}
              onPickLocalMedia={handlePickLocalMedia}
              onOpenAdvanced={() => setAdvancedOpen(true)}
              onEstimate={(force) => runEstimate(Boolean(force), 'high')}
              onGenerate={() => handleDirectGenerate()}
            />
          )}
        </>
      )}

      <AdvancedDrawer
        open={advancedOpen}
        tab={activeDraftTab}
        model={selectedModel}
        draft={currentDraft}
        account={state.account}
        settings={state.settings}
        payload={requestPayload}
        onClose={() => setAdvancedOpen(false)}
        onDraftChange={(patch) => updateDraft(activeDraftTab, patch)}
        onParamChange={(key, value) => updateParam(activeDraftTab, key, value)}
        onSaveRecipe={handleSaveRecipe}
        onUpdateSettings={handleUpdateSettings}
        onPickSaveDir={handlePickSaveDir}
        onOpenFolder={handleOpenFolder}
        onCopyText={handleCopyText}
        hiddenCount={(state.hiddenIds || []).length}
        onRestoreHiddenGallery={handleRestoreHiddenGallery}
      />

      <RecipesModal
        open={recipesOpen}
        recipes={state.recipes}
        allModels={allModels}
        onClose={() => setRecipesOpen(false)}
        onApply={handleApplyRecipe}
        onDelete={handleDeleteRecipe}
      />
    </div>
    </I18nProvider>
  );
};
