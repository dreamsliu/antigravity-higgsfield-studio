import type { DraftTab, ModelSchema, TabDraft, DirectorChip } from './types';

export const USE_CASES: Array<{ value: string; label: string }> = [
  { value: 'film_story', label: '电影分镜 / 故事' },
  { value: 'portrait_fashion', label: '时尚人像 / 写真' },
  { value: 'product', label: '产品 / 美食主图' },
  { value: 'ads_social', label: '海报 / 封面 / Logo' },
  { value: 'ugc', label: 'UGC 手机随拍' },
  { value: 'characters', label: '角色设计 / 三视图' },
  { value: 'illustration', label: '插画 / 动漫 / 绘本' },
  { value: 'people_lifestyle', label: '生活方式 / 多人' },
  { value: 'places', label: '建筑 / 室内 / 街景' },
  { value: 'nature_animals', label: '自然风光 / 动物' },
  { value: 'info_ui', label: 'UI / 图表 / 文档' },
  { value: 'other', label: '通用其他' },
];

export const DIRECTOR_CHIPS: DirectorChip[] = [
  { id: 'cam_dolly_in', label: '缓慢推进', token: 'slow cinematic dolly in', group: 'camera' },
  { id: 'cam_orbit', label: '360° 环绕', token: 'smooth 360 orbit tracking shot', group: 'camera' },
  { id: 'cam_handheld', label: '手持呼吸感', token: 'subtle handheld documentary camera motion', group: 'camera' },
  { id: 'cam_crane_up', label: '摇臂拉升', token: 'sweeping crane shot rising upward', group: 'camera' },
  { id: 'cam_whip_pan', label: '甩镜转场', token: 'dynamic whip pan camera transition', group: 'camera' },
  { id: 'cam_static', label: '三脚架锁定', token: 'locked-off tripod static frame', group: 'camera' },
  { id: 'lens_35mm', label: '35mm 胶片', token: 'shot on 35mm Kodak Vision3 film lens', group: 'lens' },
  { id: 'lens_anamorphic', label: '变形宽银幕', token: 'anamorphic widescreen lens, oval bokeh, subtle flare', group: 'lens' },
  { id: 'lens_85mm', label: '85mm 浅景深', token: '85mm f/1.4 portrait lens, creamy shallow depth of field', group: 'lens' },
  { id: 'lens_macro', label: '微距特写', token: 'extreme macro probe lens close-up', group: 'lens' },
  { id: 'light_golden', label: '黄金时刻', token: 'warm golden hour rim lighting, volumetric haze', group: 'lighting' },
  { id: 'light_chiaroscuro', label: '明暗对照', token: 'dramatic chiaroscuro studio lighting, deep shadows', group: 'lighting' },
  { id: 'light_neon', label: '冷暖霓虹', token: 'cyberpunk teal and orange neon reflections', group: 'lighting' },
  { id: 'light_overcast', label: '阴天柔光', token: 'soft diffused overcast daylight, natural skin tones', group: 'lighting' },
  { id: 'style_grain', label: '细腻颗粒', token: 'fine organic film grain, rich tonal latitude', group: 'style' },
  { id: 'style_clean', label: '通透商业', token: 'crisp commercial grade, clean highlight roll-off', group: 'style' },
];

export const MEDIA_ROLE_LABELS: Record<string, string> = {
  image_references: '参考图 (image_references)',
  image: '参考图 (image)',
  start_image: '首帧图 (start_image)',
  end_image: '尾帧图 (end_image)',
  video_references: '参考/驱动视频 (video_references)',
  audio_references: '参考音频 (audio_references)',
  mask: '局部编辑蒙版 (mask)',
};

export function resolveModel(models: ModelSchema[], draft: TabDraft): ModelSchema {
  if (draft.customModelId.trim()) {
    return {
      id: draft.customModelId.trim(),
      name: draft.customModelId.trim(),
      provider: 'Custom',
      outputType: 'custom',
      description: '手动指定的自定义 Model ID（直接透传至官方 higgsfield_mcp）。',
      aspectRatios: ['auto', '16:9', '9:16', '1:1', '4:3', '3:4', '21:9'],
      parameters: [],
      mediaRoles: ['image_references', 'start_image', 'end_image', 'video_references', 'audio_references'],
      tags: ['custom'],
      supportsUnlim: false,
      supportsFreeGens: false,
    };
  }
  return models.find((m) => m.id === draft.model) || models[0] || {
    id: 'auto',
    name: 'Auto',
    provider: 'Higgsfield',
    outputType: 'image',
    description: '默认自动选择模型',
    aspectRatios: ['auto', '1:1', '16:9', '9:16'],
    parameters: [],
    mediaRoles: ['image_references'],
    tags: [],
    supportsUnlim: false,
    supportsFreeGens: false,
  };
}

export function buildEffectivePrompt(draft: TabDraft): string {
  const base = draft.prompt.trim();
  const tokens = (draft.directorTokens || []).filter((t) => t && !base.toLowerCase().includes(t.toLowerCase()));
  if (!tokens.length) return base;
  return base ? `${base}, ${tokens.join(', ')}` : tokens.join(', ');
}

export function buildRequestPayload(tab: DraftTab, model: ModelSchema, draft: TabDraft): Record<string, unknown> {
  const effectiveModelId = draft.customModelId.trim() || model.id;
  const params: Record<string, unknown> = {
    model: effectiveModelId,
    prompt: buildEffectivePrompt(draft),
  };

  if (tab === 'image') {
    params.use_case = draft.useCase || 'film_story';
    if (draft.count > 1) params.count = draft.count;
  } else if (tab === 'video' && draft.count > 1) {
    params.count = draft.count;
  }

  if (model.aspectRatios.length > 0 && draft.aspectRatio) {
    if (model.aspectRatios.includes(draft.aspectRatio)) {
      params.aspect_ratio = draft.aspectRatio;
    } else {
      params.aspect_ratio = model.aspectRatios[0];
    }
  }

  // Include only declared schema params (plus any non-empty custom overrides)
  const declared = new Set(model.parameters.map((p) => p.name));
  for (const [k, v] of Object.entries(draft.params || {})) {
    if (v === undefined || v === null || v === '') continue;
    if (Array.isArray(v) && v.length === 0) continue;
    if (declared.size > 0 && !declared.has(k)) continue;
    // Skip GIF-only params if format isn't gif
    if ((k === 'frame_count' || k === 'frame_duration_ms') && draft.params.output_format !== 'gif') {
      continue;
    }
    // Skip extension_mode unless mode === 'video_extension'
    if (k === 'extension_mode' && draft.params.mode !== 'video_extension') {
      continue;
    }
    params[k] = v;
  }

  // Reference media slots
  const validMedias = (draft.medias || [])
    .filter((m) => m.value && m.value.trim())
    .map((m) => ({
      role: m.role || model.mediaRoles[0] || 'image_references',
      value: m.value.trim(),
    }));
  if (validMedias.length > 0) {
    params.medias = validMedias;
  }

  // Explicit benefit flags (only send when toggled on by user)
  if (draft.benefits?.useUnlim) params.use_unlim = true;
  if (draft.benefits?.useFreeGens) params.use_free_gens = true;
  if (draft.benefits?.useFreeUpscale && tab === 'video') params.use_free_upscale = true;

  return params;
}

export function hashParams(tab: DraftTab, params: Record<string, unknown>): string {
  const keys = Object.keys(params).sort();
  const normalized: Record<string, unknown> = {};
  for (const k of keys) normalized[k] = params[k];
  return `${tab}:${JSON.stringify(normalized)}`;
}

export function formatCreditNumber(num: number | null | undefined): string {
  if (typeof num !== 'number' || !Number.isFinite(num)) return '';
  if (num === 0) return '0';
  if (Math.abs(num - Math.round(num)) < 0.001) return String(Math.round(num));
  return String(Number(num.toFixed(2)));
}

export function buildPricingKey(tab: DraftTab, model: ModelSchema, draft: TabDraft): string {
  const effectiveModelId = draft.customModelId.trim() || model.id;
  const p = draft.params || {};
  const parts: Record<string, unknown> = {
    tab,
    model: effectiveModelId,
    count: tab === 'image' || tab === 'video' ? draft.count || 1 : (p.batch_size || 1),
  };
  for (const key of [
    'resolution',
    'quality',
    'output_format',
    'duration',
    'mode',
    'generate_audio',
    'bitrate_mode',
    'draft',
    'model_type',
    'tier',
  ]) {
    if (p[key] !== undefined && p[key] !== null && p[key] !== '') {
      parts[key] = p[key];
    }
  }
  if (tab === 'audio') {
    const len = (draft.prompt || '').trim().length;
    parts.lenBucket = len === 0 ? 0 : len <= 60 ? 1 : len <= 200 ? 2 : 3;
  }
  if (draft.benefits?.useUnlim) parts.unlim = true;
  if (draft.benefits?.useFreeGens) parts.free = true;
  if (draft.benefits?.useFreeUpscale) parts.freeUp = true;
  return JSON.stringify(parts);
}

export function buildEstimateParams(tab: DraftTab, model: ModelSchema, draft: TabDraft): Record<string, unknown> {
  const base = buildRequestPayload(tab, model, draft);
  if (!base.prompt || !String(base.prompt).trim()) {
    base.prompt =
      tab === 'audio'
        ? 'Hello, this is a preview voice line.'
        : 'A cinematic minimalist studio scene';
  }
  if (Array.isArray(base.medias)) {
    base.medias = (base.medias as Array<{ role: string; value: string }>).filter(
      (m) => m && typeof m.value === 'string' && !m.value.startsWith('local:'),
    );
    if ((base.medias as unknown[]).length === 0) delete base.medias;
  }
  return base;
}

export function getAspectBoxSize(ratio: string): { w: number; h: number } {
  if (ratio === 'auto') return { w: 18, h: 14 };
  const parts = ratio.split(':').map(Number);
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { w: 16, h: 16 };
  const r = parts[0] / parts[1];
  const max = 20;
  if (r >= 1) {
    return { w: max, h: Math.max(6, Math.round(max / r)) };
  }
  return { w: Math.max(6, Math.round(max * r)), h: max };
}

const MODEL_DISPLAY_MAP: Record<string, string> = {
  auto: 'Auto',
  nano_banana_3: 'Nano Banana 3',
  nano_banana_2_1: 'Nano Banana 2.1',
  nano_banana_2: 'Nano Banana 2',
  nano_banana_pro: 'Nano Banana Pro',
  nano_banana: 'Nano Banana',
  gpt_image_2_6: 'GPT Image 2.6',
  gpt_image_2_5: 'GPT Image 2.5',
  gpt_image_2: 'GPT Image 2',
  soul_2: 'Soul 2.0',
  soul_v2: 'Soul 2.0',
  soul_cinematic: 'Soul Cinema',
  cinematic_studio_2_5: 'Cinema Studio Image 2.5',
  cinematic_studio_video_4_0: 'Cinema Studio 4.0',
  cinematic_studio_3_0: 'Cinema Studio Video 3.0',
  seedream_5_5: 'Seedream 5.5',
  seedream_v5_pro: 'Seedream 5.0 Pro',
  recraft_v4_1: 'Recraft V4.1',
  z_image: 'Z Image',
  marketing_studio_image: 'Marketing Studio Image',
  seedance_2_6: 'Seedance 2.6',
  seedance_2_6_flash: 'Seedance 2.6 Flash',
  seedance_2_5: 'Seedance 2.5',
  seedance_2_5_flash: 'Seedance 2.5 Flash',
  seedance_2_0: 'Seedance 2.0',
  kling_4_5_preview: 'Kling 4.5 Preview',
  magi_2: 'MAGI-2',
  muse_video_2_0: 'Muse Video 2.0',
  animation_studio_video: 'Anime Studio',
  flux_3_video: 'FLUX 3 Video',
  flux_3_video_edit: 'FLUX 3 Video Edit',
  grok_video_v15: 'Grok Video 1.5',
  grok_video_v15_lite: 'Grok Video 1.5 Lite',
  hf_mult_motion_control: 'Genjutsu 动作迁移',
  hf_mult_motion_control_flash: 'Genjutsu Lite',
  hf_mult_replace_object: 'Genjutsu 物体替换',
  hf_mult_replace_object_flash: 'Genjutsu Lite 替换',
  videoshop_genjutsu: 'Editing Room Genjutsu',
  cameo: 'Higgsfield Isekai',
  seed_audio: 'Seed Audio 1.0',
  seed_audio_1_5: 'Seed Audio 1.5',
  qwen_audio_tts: 'Qwen Audio 3.0 TTS',
  elevenlabs_v4: 'ElevenLabs v4',
  elevenlabs_v4_turbo: 'ElevenLabs v4 Turbo',
  elevenlabs_music_v2_5: 'ElevenLabs Music v2.5',
  elevenlabs_music_v2: 'ElevenLabs Music v2',
  mirelo_text_to_audio: 'Mirelo SFX',
  text2speech_v2: 'Text to Speech V2',
  audio_dubbing: 'ElevenLabs 配音',
  epidemic_sound: 'Epidemic Sound',
  hunyuan3d_v3_1_text_to_3d: 'Hunyuan 3D v3.1',
  meshy_v6_text_to_3d: 'Meshy 6',
  sam_3_3d: 'SAM 3 3D Objects',
};

export function displayModelName(id: string | undefined | null, models?: ModelSchema[]): string {
  const raw = String(id || '').trim();
  if (!raw) return '未知模型';
  if (models && models.length > 0) {
    const found = models.find((m) => m.id === raw);
    if (found?.name) return found.name.replace(/\s*\(智能路由\)/, '').replace(/^Auto\s*\((.+)\)$/, '$1');
  }
  if (MODEL_DISPLAY_MAP[raw]) return MODEL_DISPLAY_MAP[raw];
  return raw
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function isImagePreviewUrl(url?: string, role?: string): boolean {
  if (!url || !/^https?:\/\//i.test(url)) return false;
  if (role && (role.includes('video') || role.includes('audio'))) return false;
  if (/\.(mp4|webm|mov|mkv|avi|mp3|wav|m4a|ogg|flac|aac)(\?|$)/i.test(url)) return false;
  return true;
}

export function truncateChipLabel(label: string, maxLen = 22): string {
  const s = String(label || '').trim();
  if (s.length <= maxLen) return s;
  const dot = s.lastIndexOf('.');
  if (dot > 0 && s.length - dot <= 5) {
    const ext = s.slice(dot);
    return `${s.slice(0, maxLen - ext.length - 1)}…${ext}`;
  }
  return `${s.slice(0, maxLen - 1)}…`;
}

export function formatParamOption(paramName: string, opt: unknown): string {
  const s = String(opt ?? '');
  const lower = s.toLowerCase();
  if (paramName === 'resolution' || paramName === 'quality') {
    if (lower === 'low') return '低';
    if (lower === 'medium') return '中';
    if (lower === 'high') return '高';
    if (lower === 'xhigh') return '极高';
    if (lower === 'max') return '最高';
    if (lower === 'auto') return '自动';
    if (/^\d+(?:\.\d+)?k$/i.test(s) || /^\d+p$/i.test(s)) return s.toUpperCase();
  }
  const common: Record<string, string> = {
    auto: '自动',
    off: '关闭',
    on: '开启',
    low: '低',
    medium: '中',
    high: '高',
    minimal: '精简',
    std: '标准',
    standard: '标准',
    fast: '极速',
    pro: '专业',
    full: '完整',
    preview: '预览',
    opaque: '不透明',
    transparent: '透明底',
    t2v: '文生视频',
    omni_reference: '全能参考',
    video_edit: '视频编辑',
    video_extension: '延长视频',
    video_extend: '延长视频',
    generate: '生成',
    video_translation: '视频翻译',
    stem_separation: '人声分离',
    forward: '向后续写',
    backward: '向前续写',
    director: '导演模式',
    precision: '精准模式',
    triangle: '三角面',
    quad: '四边面',
    vector: '矢量',
    utility: '实用产品',
    utility_vector: '实用矢量',
    preset: '内置',
    element: '克隆',
    png: 'PNG',
    jpg: 'JPG',
    jpeg: 'JPEG',
    webp: 'WebP',
    gif: 'GIF',
    svg: 'SVG',
    wav: 'WAV',
    mp3: 'MP3',
    pcm: 'PCM',
    ogg_opus: 'Opus',
  };
  return common[lower] || s;
}

export function paramLabel(name: string): string {
  const map: Record<string, string> = {
    resolution: '分辨率',
    quality: '渲染画质',
    output_format: '输出格式',
    background: '背景透明度',
    thinking_level: '推理强度',
    enable_web_search: '联网检索',
    enable_image_search: '图片检索',
    batch_size: '单次出图数',
    size: '自定义尺寸',
    frame_count: 'GIF 帧数',
    frame_duration_ms: 'GIF 每帧毫秒',
    style_id: 'Soul 风格 ID',
    soul_id: 'Soul 角色 ID',
    model_type: 'Recraft 引擎类型',
    colors: '品牌 HEX 配色盘',
    background_color: '纯色背景 HEX',
    mode: '生成模式',
    duration: '视频时长 (秒)',
    generate_audio: '生成原生音频',
    bitrate_mode: '视频码率',
    extension_mode: '续写方向',
    draft: '草稿模式 (480P)',
    draft_job_id: '草稿任务 ID',
    prompt_mode: '提示词模式',
    enhance_prompt: '自动润色提示词',
    seed: '随机种子',
    sound: '保留音轨',
    fps: '手绘帧率',
    tempo: '剪辑节奏',
    direction: '场景类型',
    language: '对白语言',
    format: '音频格式',
    sample_rate: '采样率 (Hz)',
    speech_rate: '语速调整',
    loudness_rate: '响度调整',
    pitch_rate: '音调调整',
    voice_type: '音色来源',
    voice_id: '音色 ID',
    variant: 'TTS 引擎',
    instrumental: '纯音乐 (无人声)',
    force_instrumental: '纯音乐 (无人声)',
    lyrics: '自定义歌词',
    style: '风格提示',
    voice_style: '音色风格指令',
    target_language: '目标语言',
    source_language: '源语言',
    dialogue_enhancement: '对白增强',
    instruction: '情绪/语气指令',
    volume: '音量',
    stability: '语音稳定性',
    similarity_boost: '音色相似度',
    genre: '电影类型',
    cfg_scale: '提示词贴合度',
    slow_motion: '慢动作',
    speedramp: '变速曲线',
    multi_shots: '多镜头拆分',
    topology: '网格拓扑',
    target_polycount: '目标面数',
    enable_pbr: 'PBR 材质贴图',
    enable_rigging: '自动骨骼绑定',
    face_count: '面数上限',
    generate_type: '生成类型',
    detection_threshold: '识别阈值',
    export_textured_glb: '导出带贴图 GLB',
  };
  return map[name] || name;
}

export function formatTimeAgo(iso: string | null): string {
  if (!iso) return '未同步';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '未同步';
  const diffSec = Math.floor((Date.now() - d.getTime()) / 1000);
  if (diffSec < 60) return '刚刚';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
  return d.toLocaleDateString('zh-CN');
}
