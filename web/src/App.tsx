import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App as McpApp } from '@modelcontextprotocol/ext-apps';
import {
  Bookmark,
  Box,
  Film,
  Image as ImageIcon,
  Moon,
  Move,
  RefreshCw,
  Sun,
  Wrench,
  Zap,
} from 'lucide-react';
import type {
  DraftTab,
  GalleryItem,
  RecipeItem,
  StudioSettings,
  StudioState,
  StudioTab,
  TabDraft,
  ThemeMode,
} from './types';
import {
  buildRequestPayload,
  formatTimeAgo,
  hashParams,
  resolveModel,
} from './catalog-helpers';
import { MainCanvas } from './components/MainCanvas';
import { ComposerDock } from './components/ComposerDock';
import { AdvancedDrawer } from './components/AdvancedDrawer';
import { RecipesModal } from './components/RecipesModal';
import { WorkbenchesTab } from './components/WorkbenchesTab';
import officialLogoUrl from './assets/logo.png';

const TABS: Array<{ id: StudioTab; label: string; icon: React.ComponentType<{ size?: number }> }> = [
  { id: 'image', label: '图像', icon: ImageIcon },
  { id: 'video', label: '视频', icon: Film },
  { id: 'motion', label: '动作', icon: Move },
  { id: 'audio3d', label: '音频·3D', icon: Box },
  { id: 'workbenches', label: '工作台', icon: Wrench },
];

export const App: React.FC = () => {
  const appRef = useRef<McpApp | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [state, setState] = useState<StudioState | null>(null);
  const [audio3dSub, setAudio3dSub] = useState<'audio' | 'threeD'>('audio');
  const [canMessage, setCanMessage] = useState(false);
  const [toast, setToast] = useState<{ level: 'info' | 'success' | 'warning' | 'error'; text: string } | null>(null);
  const [connecting, setConnecting] = useState(true);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [recipesOpen, setRecipesOpen] = useState(false);

  const showToast = useCallback((level: 'info' | 'success' | 'warning' | 'error', text: string) => {
    setToast({ level, text });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4200);
  }, []);

  const applyTheme = useCallback((mode: ThemeMode) => {
    const resolved: ThemeMode = mode === 'studio_light' ? 'studio_light' : 'studio_dark';
    document.documentElement.setAttribute('data-theme', resolved);
    document.documentElement.style.colorScheme = resolved === 'studio_light' ? 'light' : 'dark';
  }, []);

  useEffect(() => {
    let disposed = false;
    const mcpApp = new McpApp({ name: 'Higgsfield Studio', version: '1.0.0' }, {});
    appRef.current = mcpApp;

    mcpApp.ontoolinput = () => {};

    mcpApp.ontoolresult = (result) => {
      const sc = result?.structuredContent as unknown as StudioState | undefined;
      if (!disposed && sc && sc.catalog && sc.ui) {
        setState(sc);
        applyTheme(sc.ui.themeMode);
        setConnecting(false);
        if (sc.statusBanner?.text && sc.statusBanner.level !== 'info') {
          showToast(sc.statusBanner.level, sc.statusBanner.text);
        }
      }
    };

    mcpApp.onhostcontextchanged = () => {
      // Keep the user's explicit studio_dark / studio_light selection intact
    };

    (async () => {
      try {
        await mcpApp.connect();
        if (disposed) return;
        const caps = mcpApp.getHostCapabilities();
        setCanMessage(Boolean(caps?.message));
        applyTheme('studio_dark');

        const res = await mcpApp.callServerTool({ name: 'app_get_state', arguments: {} });
        const sc = res?.structuredContent as unknown as StudioState | undefined;
        if (!disposed && sc && sc.catalog && sc.ui) {
          setState(sc);
          applyTheme(sc.ui.themeMode);
        }
      } catch (err) {
        if (!disposed) {
          showToast('error', `连接本地服务失败：${String(err)}`);
        }
      } finally {
        if (!disposed) setConnecting(false);
      }
    })();

    return () => {
      disposed = true;
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, [applyTheme, showToast]);

  const persistDraft = useCallback(
    (payload: { activeTab?: StudioTab; themeMode?: ThemeMode; tab?: DraftTab; draft?: Partial<TabDraft> }) => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = window.setTimeout(() => {
        appRef.current?.callServerTool({
          name: 'app_save_draft',
          arguments: payload,
        }).catch(() => {});
      }, 220);
    },
    [],
  );

  const sendStudioAction = useCallback(
    async (actionPayload: Record<string, unknown>, label: string) => {
      const app = appRef.current;
      if (!app || !canMessage) {
        showToast('warning', '全局视图不支持云端调用，请从对话右侧 + → Higgsfield Studio 打开。');
        return;
      }
      try {
        showToast('info', `正在执行：${label}...`);
        await app.sendMessage({
          role: 'user',
          content: [
            {
              type: 'text',
              text: `[HIGGSFIELD_STUDIO_ACTION] ${JSON.stringify(actionPayload)}`,
            },
          ],
        });
      } catch (err) {
        showToast('error', `派发失败：${String(err)}`);
      }
    },
    [canMessage, showToast],
  );

  const handleTabChange = (tab: StudioTab) => {
    setState((prev) => (prev ? { ...prev, ui: { ...prev.ui, activeTab: tab } } : prev));
    persistDraft({ activeTab: tab });
  };

  const handleToggleTheme = () => {
    if (!state) return;
    const next: ThemeMode = state.ui.themeMode === 'studio_dark' ? 'studio_light' : 'studio_dark';
    applyTheme(next);
    setState({ ...state, ui: { ...state.ui, themeMode: next } });
    persistDraft({ themeMode: next });
    showToast('info', next === 'studio_light' ? '已切换至浅色极简主题' : '已切换至暗黑影棚主题');
  };

  // Gracefully map legacy 'gallery' tab from persisted state to 'image'
  const effectiveUiTab: StudioTab = state?.ui.activeTab === 'gallery' ? 'image' : (state?.ui.activeTab || 'image');

  const activeDraftTab: DraftTab =
    effectiveUiTab === 'audio3d'
      ? audio3dSub
      : effectiveUiTab === 'video'
        ? 'video'
        : effectiveUiTab === 'motion'
          ? 'motion'
          : 'image';

  const currentModels = useMemo(() => {
    if (!state) return [];
    return state.catalog[activeDraftTab] || [];
  }, [state, activeDraftTab]);

  const currentDraft = state?.ui.drafts[activeDraftTab];
  const selectedModel = useMemo(
    () => (currentDraft ? resolveModel(currentModels, currentDraft) : null),
    [currentModels, currentDraft],
  );
  const requestPayload = useMemo(
    () => (currentDraft && selectedModel ? buildRequestPayload(activeDraftTab, selectedModel, currentDraft) : {}),
    [activeDraftTab, selectedModel, currentDraft],
  );

  const hasAdvancedActive = Boolean(
    currentDraft &&
      (currentDraft.directorTokens.length > 0 ||
        currentDraft.showSafeZone ||
        currentDraft.benefits.useUnlim ||
        currentDraft.benefits.useFreeGens ||
        currentDraft.benefits.useFreeUpscale ||
        currentDraft.count > 1),
  );

  const updateDraft = (tab: DraftTab, patch: Partial<TabDraft>) => {
    setState((prev) => {
      if (!prev) return prev;
      const merged: TabDraft = { ...prev.ui.drafts[tab], ...patch };
      persistDraft({ tab, draft: merged });
      return {
        ...prev,
        ui: {
          ...prev.ui,
          drafts: { ...prev.ui.drafts, [tab]: merged },
        },
      };
    });
  };

  const updateParam = (tab: DraftTab, key: string, value: unknown) => {
    setState((prev) => {
      if (!prev) return prev;
      const cur = prev.ui.drafts[tab];
      const nextParams = { ...cur.params };
      if (value === undefined || value === null || value === '') {
        delete nextParams[key];
      } else {
        nextParams[key] = value;
      }
      const merged: TabDraft = { ...cur, params: nextParams };
      persistDraft({ tab, draft: merged });
      return {
        ...prev,
        ui: {
          ...prev.ui,
          drafts: { ...prev.ui.drafts, [tab]: merged },
        },
      };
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
      const res = await appRef.current?.callServerTool({
        name: 'app_manage_recipe',
        arguments: { action: 'delete', id },
      });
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
    const targetTab: StudioTab = recipe.tab === 'audio' || recipe.tab === 'threeD' ? 'audio3d' : recipe.tab;
    if (recipe.tab === 'audio' || recipe.tab === 'threeD') setAudio3dSub(recipe.tab);
    updateDraft(recipe.tab, {
      model: recipe.model,
      customModelId: '',
      prompt: recipe.prompt,
      aspectRatio: recipe.aspectRatio,
      useCase: recipe.useCase || 'film_story',
      params: { ...(recipe.params || {}) },
      directorTokens: [],
    });
    handleTabChange(targetTab);
    showToast('success', `已套用模板「${recipe.name}」`);
  };

  const handleReuseGalleryItem = (item: GalleryItem) => {
    const targetDraftTab: DraftTab =
      item.type === 'video' ? 'video' : item.type === 'audio' ? 'audio' : item.type === '3d' ? 'threeD' : 'image';
    const targetUiTab: StudioTab = targetDraftTab === 'audio' || targetDraftTab === 'threeD' ? 'audio3d' : targetDraftTab;
    if (targetDraftTab === 'audio' || targetDraftTab === 'threeD') setAudio3dSub(targetDraftTab);
    updateDraft(targetDraftTab, {
      model: item.model || 'auto',
      prompt: item.prompt || '',
      aspectRatio: item.aspectRatio || '16:9',
      params: { ...(item.params || {}) },
    });
    handleTabChange(targetUiTab);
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
      return {
        ...prev,
        ui: {
          ...prev.ui,
          activeTab: 'video',
          drafts: { ...prev.ui.drafts, video: merged },
        },
      };
    });
    showToast('success', '已送入视频首帧');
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
      medias: [...cur.medias, { id: `ref-${Date.now()}`, role, value: item.id, label: item.model, previewUrl: item.previewUrl }],
    });
    showToast('success', `已加入参考 (${role})`);
  };

  const handleDeleteGalleryItem = async (id: string) => {
    const res = await appRef.current?.callServerTool({
      name: 'app_delete_gallery_item',
      arguments: { id },
    });
    const nextGallery = (res?.structuredContent as { gallery?: GalleryItem[] } | undefined)?.gallery;
    if (nextGallery) {
      setState((prev) => (prev ? { ...prev, gallery: nextGallery } : prev));
    }
  };

  const handleClearQuote = async () => {
    await appRef.current?.callServerTool({ name: 'app_clear_quote', arguments: {} }).catch(() => {});
    setState((prev) => (prev ? { ...prev, quote: null } : prev));
  };

  const handleGlobalFallbackAction = useCallback(
    async (kind: 'estimate' | 'generate') => {
      if (!selectedModel) return;
      const actionObj =
        kind === 'estimate'
          ? {
              action: 'estimate',
              outputType: activeDraftTab,
              hash: hashParams(activeDraftTab, requestPayload),
              params: requestPayload,
            }
          : {
              action: 'generate',
              outputType: activeDraftTab,
              useQuoteRef: false,
              params: requestPayload,
            };
      const directive = `[HIGGSFIELD_STUDIO_ACTION] ${JSON.stringify(actionObj)}`;
      try {
        await navigator.clipboard.writeText(directive);
        showToast(
          'success',
          `已复制${kind === 'estimate' ? '估价' : '生成'}指令！粘贴到任意对话即可运行，或从对话右侧 + → Higgsfield Studio 打开直连生成。`,
        );
      } catch {
        setAdvancedOpen(true);
        showToast('warning', '当前全局视图无法直连对话，已为你展开高级设置，请复制 JSON 或在对话右侧侧栏打开。');
      }
    },
    [activeDraftTab, requestPayload, selectedModel, showToast],
  );

  const handleRefreshLocal = useCallback(async () => {
    try {
      const res = await appRef.current?.callServerTool({ name: 'app_get_state', arguments: {} });
      const sc = res?.structuredContent as unknown as StudioState | undefined;
      if (sc && sc.catalog && sc.ui) {
        setState(sc);
        applyTheme(sc.ui.themeMode);
      }
      showToast(
        'info',
        canMessage
          ? '已刷新本地缓存。'
          : '已刷新本地数据。如需同步官网最新余额与作品，请在聊天右侧侧栏点 + 打开 Higgsfield Studio。',
      );
    } catch (err) {
      showToast('error', `刷新失败：${String(err)}`);
    }
  }, [applyTheme, canMessage, showToast]);

  const handleUpdateSettings = useCallback(
    async (patch: Partial<StudioSettings>) => {
      try {
        const res = await appRef.current?.callServerTool({
          name: 'app_update_settings',
          arguments: patch,
        });
        const nextSettings = (res?.structuredContent as { settings?: StudioSettings } | undefined)?.settings;
        if (nextSettings) {
          setState((prev) => (prev ? { ...prev, settings: nextSettings } : prev));
          showToast('success', '已更新本地保存设置');
        }
      } catch (err) {
        showToast('error', `保存设置失败：${String(err)}`);
      }
    },
    [showToast],
  );

  const handlePickSaveDir = useCallback(async () => {
    try {
      const res = await appRef.current?.callServerTool({
        name: 'app_pick_save_dir',
        arguments: {},
      });
      const sc = res?.structuredContent as { cancelled?: boolean; settings?: StudioSettings } | undefined;
      if (sc?.settings) {
        setState((prev) => (prev ? { ...prev, settings: sc.settings! } : prev));
        if (!sc.cancelled) showToast('success', `已切换保存目录：${sc.settings.localSaveDir}`);
      }
    } catch (err) {
      showToast('error', `打开文件夹选择器失败：${String(err)}`);
    }
  }, [showToast]);

  const handleDownloadMedia = useCallback(
    async (item: GalleryItem) => {
      try {
        const res = await appRef.current?.callServerTool({
          name: 'app_download_media',
          arguments: {
            id: item.id,
            previewUrl: item.previewUrl,
            model: item.model,
            type: item.type,
          },
        });
        const sc = res?.structuredContent as { ok?: boolean; localPath?: string; fileName?: string; gallery?: GalleryItem[] } | undefined;
        if (sc?.gallery) {
          setState((prev) => (prev ? { ...prev, gallery: sc.gallery! } : prev));
        }
        if (sc?.ok) {
          showToast('success', `已保存到本地：${sc.fileName || sc.localPath}`);
        }
      } catch (err) {
        showToast('error', `下载失败：${String(err)}`);
      }
    },
    [showToast],
  );

  const handleOpenFolder = useCallback(
    async (targetPath?: string, selectFile = false) => {
      try {
        await appRef.current?.callServerTool({
          name: 'app_open_folder',
          arguments: { path: targetPath, selectFile },
        });
      } catch (err) {
        showToast('error', `打开文件夹失败：${String(err)}`);
      }
    },
    [showToast],
  );

  const handlePickLocalMedia = useCallback(
    async (role: string) => {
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
            return {
              ...prev,
              ui: {
                ...prev.ui,
                drafts: { ...prev.ui.drafts, [activeDraftTab]: merged },
              },
            };
          });
          showToast('success', `已添加 ${added.length} 个本地参考文件（生成时自动静默上传）`);
        }
      } catch (err) {
        showToast('error', `打开文件选择器失败：${String(err)}`);
      }
    },
    [activeDraftTab, persistDraft, showToast],
  );

  const handleOpenExternal = (url: string) => {
    appRef.current?.openLink({ url }).catch(() => {});
  };

  if (connecting || !state || !currentDraft || !selectedModel) {
    return (
      <div className="studio-shell" style={{ display: 'grid', placeItems: 'center' }}>
        <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', gap: 12, alignItems: 'center' }}>
          <img src={officialLogoUrl} alt="Higgsfield" style={{ width: 38, height: 38, objectFit: 'contain' }} />
          <div style={{ fontWeight: 600, fontSize: 13.5, color: 'var(--text-secondary)' }}>正在打开 Higgsfield Studio...</div>
        </div>
      </div>
    );
  }

  return (
    <div className="studio-shell">
      {/* Minimal Topbar */}
      <header className="topbar">
        <div className="topbar-left">
          <button
            type="button"
            className="brand-logo-btn"
            onClick={() => handleTabChange('image')}
            title="Higgsfield Studio"
            aria-label="Higgsfield Studio 首页"
          >
            <img src={officialLogoUrl} alt="Higgsfield" className="brand-logo-img" />
          </button>

          <nav className="tab-strip" aria-label="Studio 模块">
            {TABS.map((t) => {
              const Icon = t.icon;
              return (
                <button
                  type="button"
                  key={t.id}
                  className={`tab-btn ${effectiveUiTab === t.id ? 'active' : ''}`}
                  onClick={() => handleTabChange(t.id)}
                >
                  <Icon size={13} />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="topbar-right">
          <div
            className="credits-pill tabular"
            title={`最近同步：${formatTimeAgo(state.account.syncedAt)}`}
          >
            <Zap size={11} color="var(--accent)" />
            <span>{state.account.credits !== null ? state.account.credits.toFixed(2) : '—'}</span>
            {state.account.plan && <span className="plan-tag">{state.account.plan}</span>}
          </div>

          <button
            type="button"
            className="icon-btn square"
            onClick={() =>
              canMessage
                ? sendStudioAction({ action: 'sync_account' }, '同步账号与模型')
                : handleRefreshLocal()
            }
            title={canMessage ? '同步账号余额与最新模型库' : '刷新本地缓存数据'}
          >
            <RefreshCw size={14} />
          </button>

          <button
            type="button"
            className="icon-btn square"
            onClick={() => setRecipesOpen(true)}
            title="打开模板库"
          >
            <Bookmark size={14} />
          </button>

          <button
            type="button"
            className="icon-btn square"
            onClick={handleToggleTheme}
            title={state.ui.themeMode === 'studio_dark' ? '切换浅色模式' : '切换暗黑影棚模式'}
          >
            {state.ui.themeMode === 'studio_dark' ? <Sun size={14} /> : <Moon size={14} />}
          </button>
        </div>
      </header>

      {/* Transient Floating Toast */}
      {toast && (
        <div className={`floating-toast ${toast.level}`}>
          <span>{toast.text}</span>
          <button type="button" className="toast-close" onClick={() => setToast(null)}>×</button>
        </div>
      )}

      {/* Main Content */}
      {effectiveUiTab === 'workbenches' ? (
        <WorkbenchesTab
          canMessage={canMessage}
          onLaunch={(tool, args) =>
            sendStudioAction({ action: 'launch_official', tool, args: args || {} }, `打开 ${tool}`)
          }
          onOpenExternal={handleOpenExternal}
        />
      ) : (
        <>
          <MainCanvas
            tab={activeDraftTab}
            modelName={selectedModel.name}
            showSafeZone={currentDraft.showSafeZone}
            gallery={state.gallery}
            recipes={state.recipes}
            onSyncAccount={() => sendStudioAction({ action: 'sync_account' }, '同步账号与最新模型库')}
            onApplyRecipe={handleApplyRecipe}
            onReuseGalleryItem={handleReuseGalleryItem}
            onRelayToVideoStartFrame={handleRelayToVideoStartFrame}
            onAddGalleryAsReference={handleAddGalleryAsReference}
            onDeleteGalleryItem={handleDeleteGalleryItem}
            onDownloadMedia={handleDownloadMedia}
            onOpenFolder={handleOpenFolder}
            onOpenExternal={handleOpenExternal}
          />
          <ComposerDock
            tab={activeDraftTab}
            audio3dSubTab={effectiveUiTab === 'audio3d' ? audio3dSub : undefined}
            onAudio3dSubTabChange={effectiveUiTab === 'audio3d' ? setAudio3dSub : undefined}
            models={currentModels}
            selectedModel={selectedModel}
            draft={currentDraft}
            payload={requestPayload}
            quote={state.quote}
            gallery={state.gallery}
            canMessage={canMessage}
            hasAdvancedActive={hasAdvancedActive}
            onDraftChange={(patch) => updateDraft(activeDraftTab, patch)}
            onParamChange={(key, value) => updateParam(activeDraftTab, key, value)}
            onSyncModels={() =>
              sendStudioAction({ action: 'sync_models', outputType: activeDraftTab }, `同步 ${activeDraftTab} 模型库`)
            }
            onRefreshLocal={handleRefreshLocal}
            onPickLocalMedia={handlePickLocalMedia}
            onOpenAdvanced={() => setAdvancedOpen(true)}
            onEstimate={() =>
              sendStudioAction(
                {
                  action: 'estimate',
                  outputType: activeDraftTab,
                  hash: hashParams(activeDraftTab, requestPayload),
                  params: requestPayload,
                },
                `估算 ${selectedModel.name} 积分`,
              )
            }
            onGenerate={(useQuoteRef) =>
              sendStudioAction(
                {
                  action: 'generate',
                  outputType: activeDraftTab,
                  useQuoteRef,
                  quoteRef: useQuoteRef ? state.quote?.quoteRef : undefined,
                  params: requestPayload,
                },
                `生成 ${selectedModel.name}`,
              )
            }
            onGlobalFallbackAction={handleGlobalFallbackAction}
            onClearQuote={handleClearQuote}
          />
        </>
      )}

      {/* Slide-over Advanced Settings Drawer */}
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
      />

      {/* Recipes Modal */}
      <RecipesModal
        open={recipesOpen}
        recipes={state.recipes}
        onClose={() => setRecipesOpen(false)}
        onApply={handleApplyRecipe}
        onDelete={handleDeleteRecipe}
      />
    </div>
  );
};
