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

interface WorkbenchesTabProps {
  canMessage: boolean;
  onLaunch: (tool: string, args?: Record<string, unknown>) => void;
  onOpenExternal: (url: string) => void;
}

const WORKBENCHES = [
  {
    tool: 'open_canvas',
    url: 'https://higgsfield.ai/canvas',
    title: 'Canvas 无限画布',
    desc: '节点式 AI 创作流水线，实时同步你的云端画布。',
    icon: Grid2x2,
  },
  {
    tool: 'open_editing_room',
    url: 'https://higgsfield.ai/editing-room',
    title: 'Editing Room 剪辑室',
    desc: '时间轴编辑器，支持打光、运镜、换人与局部重绘。',
    icon: Film,
  },
  {
    tool: 'show_marketing_studio_v2',
    args: { category: 'all' },
    url: 'https://higgsfield.ai/marketing-studio',
    title: 'Marketing Studio 模板库',
    desc: 'UGC、产品图、动效海报与社媒广告一键复刻。',
    icon: LayoutTemplate,
  },
  {
    tool: 'soul_train_wizard',
    url: 'https://higgsfield.ai/soul',
    title: 'Soul 角色训练向导',
    desc: '上传 5–20 张照片训练专属数字身份模型。',
    icon: UserCheck,
  },
  {
    tool: 'show_characters',
    args: { action: 'list' },
    url: 'https://higgsfield.ai/soul',
    title: '我的 Soul 角色',
    desc: '浏览已训练的角色并复制 soul_id。',
    icon: Users,
  },
  {
    tool: 'show_plans_and_credits',
    args: { intent: 'general' },
    url: 'https://higgsfield.ai/pricing',
    title: '套餐与积分充值',
    desc: '查看 Ultra / Plus 方案、额度与积分加购包。',
    icon: CreditCard,
  },
];

export const WorkbenchesTab: React.FC<WorkbenchesTabProps> = ({
  canMessage,
  onLaunch,
  onOpenExternal,
}) => {
  return (
    <div className="wb-page">
      <div className="wb-inner">
        <div className="wb-header">
          <div>
            <h2>官方工作台</h2>
            <p>
              {canMessage
                ? '一键唤起 Higgsfield 官方内置交互组件，与官网数据实时互通。'
                : '当前为左侧全局视图：点击按钮将直接跳转对应 Higgsfield 官网工作台（在对话右侧打开可内嵌唤起）。'}
            </p>
          </div>
          <button
            type="button"
            className="icon-btn bordered"
            onClick={() => onOpenExternal('https://higgsfield.ai')}
          >
            <ExternalLink size={12} /> 官网
          </button>
        </div>

        <div className="wb-grid">
          {WORKBENCHES.map((wb) => {
            const Icon = wb.icon;
            return (
              <div className="wb-card" key={wb.tool}>
                <div>
                  <div className="wb-icon">
                    <Icon size={17} />
                  </div>
                  <h3>{wb.title}</h3>
                  <p>{wb.desc}</p>
                </div>
                <button
                  type="button"
                  className="btn-primary"
                  style={{ height: 32, fontSize: 12 }}
                  onClick={() => (canMessage ? onLaunch(wb.tool, wb.args) : onOpenExternal(wb.url))}
                >
                  {!canMessage && <ExternalLink size={12} />}
                  <span>{canMessage ? '打开' : '前往官网打开'}</span>
                </button>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
