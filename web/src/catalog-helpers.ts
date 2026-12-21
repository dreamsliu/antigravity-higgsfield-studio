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

export function paramLabel(name: string): string {
  const map: Record<string, string> = {
    resolution: '分辨率 (Resolution)',
    quality: '渲染画质 (Quality)',
    output_format: '输出格式 (Format)',
    background: '背景透明度 (Background)',
    thinking_level: '推理强度 (Thinking)',
    enable_web_search: '联网检索',
    enable_image_search: '图片检索',
    batch_size: '单次出图数 (Batch)',
    size: '自定义尺寸 (WxH)',
    frame_count: 'GIF 帧数',
    frame_duration_ms: 'GIF 每帧毫秒',
    style_id: 'Soul 风格 ID',
    soul_id: 'Soul 角色 ID',
    model_type: 'Recraft 引擎类型',
    colors: '品牌 HEX 配色盘',
    background_color: '纯色背景 HEX',
    mode: '生成模式 (Mode)',
    duration: '视频时长 (秒)',
    generate_audio: '生成原生音频',
    bitrate_mode: '视频码率',
    extension_mode: '续写方向',
    draft: '草稿模式 (480p Draft)',
    draft_job_id: 'Draft 任务 ID',
    prompt_mode: '提示词模式',
    enhance_prompt: '自动润色提示词',
    seed: '随机种子 (Seed)',
    sound: '保留音轨',
    fps: '手绘帧率 (FPS)',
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
    style: '风格提示',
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
