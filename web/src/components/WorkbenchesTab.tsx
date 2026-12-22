import React from 'react';
import {
  CreditCard,
  ExternalLink,
  Film,
  Grid2x2,
  LayoutTemplate,
  UserCheck,
  Users,
} from 'lucide-react';
import { useI18n } from '../i18n';

interface WorkbenchesTabProps {
  canMessage: boolean;
  onLaunch: (tool: string, args?: Record<string, unknown>) => void;
  onOpenExternal: (url: string) => void;
}

const WORKBENCHES = [
  {
    tool: 'open_canvas',
    url: 'https://higgsfield.ai/canvas',
    titleZh: 'Canvas 无限画布',
    titleEn: 'Canvas Workspace',
    ctaZh: '打开画布',
    ctaEn: 'Open Canvas',
    descZh: '节点式 AI 创作流水线，实时同步你的云端画布。',
    descEn: 'Node-based AI creative pipeline synced live with your cloud canvases.',
    icon: Grid2x2,
  },
  {
    tool: 'open_editing_room',
    url: 'https://higgsfield.ai/editing-room',
    titleZh: 'Editing Room 剪辑室',
    titleEn: 'Editing Room',
    ctaZh: '打开剪辑室',
    ctaEn: 'Open Editing Room',
    descZh: '时间轴编辑器，支持打光、运镜、换人与局部重绘。',
    descEn: 'Timeline editor with relighting, camera motion, swaps, and inpainting.',
    icon: Film,
  },
  {
    tool: 'show_marketing_studio_v2',
    args: { category: 'all' },
    url: 'https://higgsfield.ai/marketing-studio',
    titleZh: 'Marketing Studio 模板库',
    titleEn: 'Marketing Studio',
    ctaZh: '浏览模板库',
    ctaEn: 'Browse Studio',
    descZh: 'UGC、产品图、动效海报与社媒广告一键复刻。',
    descEn: 'One-click UGC, product shots, motion posters, and social ads.',
    icon: LayoutTemplate,
  },
  {
    tool: 'soul_train_wizard',
    url: 'https://higgsfield.ai/soul',
    titleZh: 'Soul 角色训练向导',
    titleEn: 'Soul Train Wizard',
    ctaZh: '开始训练',
    ctaEn: 'Start Training',
    descZh: '上传 5–20 张照片训练专属数字身份模型。',
    descEn: 'Upload 5–20 photos to train a consistent Soul identity model.',
    icon: UserCheck,
  },
  {
    tool: 'show_characters',
    args: { action: 'list' },
    url: 'https://higgsfield.ai/soul',
    titleZh: '我的 Soul 角色',
    titleEn: 'My Soul Characters',
    ctaZh: '管理角色',
    ctaEn: 'Manage Characters',
    descZh: '管理已训练角色并一键复用角色身份。',
    descEn: 'Manage trained characters and reuse their identities in one click.',
    icon: Users,
  },
  {
    tool: 'show_plans_and_credits',
    args: { intent: 'general' },
    url: 'https://higgsfield.ai/pricing',
    titleZh: '套餐与积分充值',
    titleEn: 'Plans & Credits',
    ctaZh: '查看套餐',
    ctaEn: 'View Plans',
    descZh: '查看 Ultra / Plus 方案、额度与积分加购包。',
    descEn: 'Check Ultra / Plus plans, quotas, and credit top-up packs.',
    icon: CreditCard,
  },
];

export const WorkbenchesTab: React.FC<WorkbenchesTabProps> = ({
  canMessage,
  onLaunch,
  onOpenExternal,
}) => {
  const { tr } = useI18n();
  return (
    <div className="wb-page">
      <div className="wb-inner">
        <div className="wb-header">
          <div>
            <h2>{tr('官方工作台', 'Official Workbenches')}</h2>
            <p>
              {canMessage
                ? tr(
                    '一键唤起 Higgsfield 官方内置交互组件，与官网数据实时互通。',
                    'Launch Higgsfield official interactive widgets directly, synced live with the web app.',
                  )
                : tr(
                    '当前为左侧全局视图：点击按钮将直接跳转对应 Higgsfield 官网工作台（在对话右侧打开可内嵌唤起）。',
                    'Global view mode: buttons open Higgsfield web workbenches directly (open in the chat side pane for embedded widgets).',
                  )}
            </p>
          </div>
          <button
            type="button"
            className="icon-btn bordered"
            onClick={() => onOpenExternal('https://higgsfield.ai')}
          >
            <ExternalLink size={12} /> {tr('官网', 'Web')}
          </button>
        </div>

        <div className="wb-grid">
          {WORKBENCHES.map((wb) => {
            const Icon = wb.icon;
            const cta = tr(wb.ctaZh, wb.ctaEn);
            return (
              <div className="wb-card" key={wb.tool}>
                <div>
                  <div className="wb-icon">
                    <Icon size={17} />
                  </div>
                  <h3>{tr(wb.titleZh, wb.titleEn)}</h3>
                  <p>{tr(wb.descZh, wb.descEn)}</p>
                </div>
                <button
                  type="button"
                  className="btn-primary"
                  style={{ height: 32, fontSize: 12 }}
                  onClick={() => (canMessage ? onLaunch(wb.tool, wb.args) : onOpenExternal(wb.url))}
                >
                  {!canMessage && <ExternalLink size={12} />}
                  <span>{canMessage ? cta : `${cta} · ${tr('官网', 'Web')}`}</span>
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
